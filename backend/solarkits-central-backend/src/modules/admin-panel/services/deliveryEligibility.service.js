'use strict';

const mongoose = require('mongoose');
const {
  EpcAccount,
  PincodeDeliveryCost,
  LooseOrderSettings,
  WarehouseComboKit,
} = require('../models/india_solarshop_db');
const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { WarehouseClusterMapping } = require('../models/core_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');
const { getStateNameFromGstCode } = require('../../../utils/gstStateCodes');

const VALID_GST_REGEX = /^[0-9]{2}[A-Z0-9]{13}$/;

function isValidGstStr(val) {
  return VALID_GST_REGEX.test(String(val || '').trim().toUpperCase());
}

function escapeRegex(s) {
  return String(s || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveGeoState({ state_id, state_name, district_id, district_name }) {
  let stateId = state_id && mongoose.Types.ObjectId.isValid(state_id) ? String(state_id) : null;
  let stateName = state_name ? String(state_name).trim() : null;

  if (!stateId && district_id && mongoose.Types.ObjectId.isValid(district_id)) {
    const dist = await GeoLevel2.findById(district_id).select('level_1').lean().catch(() => null);
    if (dist?.level_1) stateId = String(dist.level_1);
  }
  if (!stateId && stateName) {
    const st = await GeoLevel1.findOne({
      name: { $regex: new RegExp(`^${escapeRegex(stateName)}$`, 'i') },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    })
      .select('_id name')
      .lean()
      .catch(() => null);
    if (st) {
      stateId = String(st._id);
      stateName = st.name;
    }
  }
  if (stateId && !stateName) {
    const st = await GeoLevel1.findById(stateId).select('name').lean().catch(() => null);
    if (st?.name) stateName = st.name;
  }
  if (!stateId && !stateName && district_name) {
    const dist = await GeoLevel2.findOne({
      name: { $regex: new RegExp(`^${escapeRegex(district_name)}$`, 'i') },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    })
      .select('level_1')
      .lean()
      .catch(() => null);
    if (dist?.level_1) {
      stateId = String(dist.level_1);
      const st = await GeoLevel1.findById(stateId).select('name').lean().catch(() => null);
      if (st?.name) stateName = st.name;
    }
  }
  return { state_id: stateId, state_name: stateName };
}

/**
 * Resolve all verified registered GST states for an EPC account (including multi-state GSTs & EPC warehouses).
 */
async function getEpcVerifiedGstStates(epc_id) {
  if (!epc_id || !mongoose.Types.ObjectId.isValid(epc_id)) {
    return {
      account: null,
      primary_state_id: null,
      primary_state_name: null,
      primary_gstin: null,
      registered_states: [],
    };
  }

  const account = await EpcAccount.findOne({ _id: epc_id, deleted_at: null })
    .populate('states', 'name')
    .lean();
  if (!account) {
    return {
      account: null,
      primary_state_id: null,
      primary_state_name: null,
      primary_gstin: null,
      registered_states: [],
    };
  }

  const rootAccountId = account.parent_account_id ? account.parent_account_id : account._id;
  const rootAccount =
    String(rootAccountId) === String(account._id)
      ? account
      : (await EpcAccount.findById(rootAccountId).populate('states', 'name').lean().catch(() => null)) || account;

  const isRestrictedSubUser = Boolean(
    account.parent_account_id && !['admin', 'owner'].includes(String(account.role || '').toLowerCase())
  );
  const allowedSubStateIds =
    isRestrictedSubUser && Array.isArray(account.states) && account.states.length > 0
      ? new Set(account.states.map((s) => String(s?._id || s)))
      : null;

  const rawDb = mongoose.connection.db;
  const stateMap = new Map();

  const addState = (stateId, stateName, gstin = null, isPrimary = false) => {
    const key = stateId ? String(stateId) : String(stateName || '').trim().toLowerCase();
    if (!key) return;
    if (allowedSubStateIds && stateId && !allowedSubStateIds.has(String(stateId))) return;
    const prev = stateMap.get(key);
    stateMap.set(key, {
      state_id: stateId ? String(stateId) : prev?.state_id || null,
      state_name: stateName || prev?.state_name || null,
      gstin: gstin || prev?.gstin || null,
      is_primary: Boolean(isPrimary || prev?.is_primary),
    });
  };

  // 1. Verified multi-state company GST records
  if (rootAccount.company_id && rawDb) {
    const gsts = await rawDb
      .collection('epc_company_gst')
      .find({
        company_id: rootAccount.company_id,
        deleted_at: null,
        verification_status: { $in: ['verified_automatic', 'verified_admin'] },
      })
      .toArray()
      .catch(() => []);

    for (const g of gsts) {
      if (!isValidGstStr(g.gst_number)) continue;
      let stId = g.state_id ? String(g.state_id) : null;
      let stName = g.state_name || getStateNameFromGstCode(String(g.gst_number).slice(0, 2));
      if (!stId && stName) {
        const resolved = await resolveGeoState({ state_name: stName });
        stId = resolved.state_id;
        stName = resolved.state_name || stName;
      } else if (stId && !stName) {
        const resolved = await resolveGeoState({ state_id: stId });
        stName = resolved.state_name;
      }
      addState(stId, stName, String(g.gst_number).trim().toUpperCase(), Boolean(g.is_primary));
    }
  }

  // 2. Primary verified GSTIN on root EPC account
  const accGst = String(rootAccount.gstin || '').trim().toUpperCase();
  const isAccGstVerified =
    isValidGstStr(accGst) &&
    (Boolean(rootAccount.is_gstin_active) ||
      ['verified_automatic', 'verified_admin'].includes(rootAccount.gst_verification_status));

  let primaryStateId = null;
  let primaryStateName = null;

  if (isAccGstVerified) {
    const gstStateName = getStateNameFromGstCode(accGst.slice(0, 2));
    const resolved = await resolveGeoState({
      state_id: rootAccount.states?.[0]?._id || rootAccount.states?.[0] || null,
      state_name: gstStateName || rootAccount.state_name || rootAccount.states?.[0]?.name || null,
    });
    if (gstStateName && resolved.state_name && gstStateName.toLowerCase() !== resolved.state_name.toLowerCase()) {
      const gstGeo = await resolveGeoState({ state_name: gstStateName });
      if (gstGeo.state_id) {
        primaryStateId = gstGeo.state_id;
        primaryStateName = gstGeo.state_name;
      }
    }
    if (!primaryStateId) {
      primaryStateId = resolved.state_id;
      primaryStateName = resolved.state_name || gstStateName;
    }
    addState(primaryStateId, primaryStateName, accGst, true);
  }

  // 3. Verified active EpcWarehouse GSTs
  if (rawDb) {
    const whOr = [{ account_id: rootAccount._id }];
    if (rootAccount.company_id) whOr.push({ company_id: rootAccount.company_id });
    const epcWhs = await rawDb
      .collection('epc_warehouses')
      .find({
        deleted_at: null,
        status: 'active',
        gst_verification_status: 'verified',
        gstin: { $regex: /^[0-9]{2}[A-Za-z0-9]{13}$/ },
        $or: whOr,
      })
      .toArray()
      .catch(() => []);
    for (const ew of epcWhs) {
      const resolved = await resolveGeoState({ state_id: ew.state_id, state_name: ew.state_name });
      addState(resolved.state_id || ew.state_id, resolved.state_name || ew.state_name, String(ew.gstin).toUpperCase(), false);
    }
  }

  // Fallback snapshot from profile state even before full GST verification
  let fallbackStateId = primaryStateId;
  let fallbackStateName = primaryStateName;
  if (!fallbackStateId && (rootAccount.states?.[0] || rootAccount.state_name)) {
    const resolved = await resolveGeoState({
      state_id: rootAccount.states?.[0]?._id || rootAccount.states?.[0] || null,
      state_name: rootAccount.state_name || rootAccount.states?.[0]?.name || null,
    });
    fallbackStateId = resolved.state_id;
    fallbackStateName = resolved.state_name;
  }

  const registered_states = Array.from(stateMap.values());
  const primaryEntry = registered_states.find((s) => s.is_primary) || registered_states[0] || null;

  return {
    account: rootAccount,
    primary_state_id: primaryEntry?.state_id || fallbackStateId || null,
    primary_state_name: primaryEntry?.state_name || fallbackStateName || null,
    primary_gstin: primaryEntry?.gstin || (accGst || null),
    registered_states,
  };
}

/**
 * Fetch active CompanyWarehouses, optionally scoped by state and order type ('loose' | 'po').
 */
async function getActiveCompanyWarehouses({ state_id = null, state_name = null, order_type = null } = {}) {
  const geo = state_id || state_name ? await resolveGeoState({ state_id, state_name }) : { state_id: null, state_name: null };

  const allWarehouses = await CompanyWarehouse.find({
    deleted_at: null,
    $or: [
      { status_code: 'active' },
      {
        status: { $in: [1, 'active', 'Active', 'approved'] },
        status_code: { $nin: ['suspended', 'inactive', 'draft'] },
      },
    ],
  })
    .sort({ warehouse_type: 1, warehouse_name: 1, warehouse_code: 1 })
    .lean();

  if (allWarehouses.length === 0) return [];

  // Map state names from GeoLevel1
  const stateIds = [...new Set(allWarehouses.map((w) => w.level_1).filter(Boolean).map(String))];
  const statesDocs = stateIds.length > 0 ? await GeoLevel1.find({ _id: { $in: stateIds } }).select('name').lean() : [];
  const stateNameById = Object.fromEntries(statesDocs.map((s) => [String(s._id), s.name]));

  // Check loose order settings per warehouse
  let looseSettingsMap = new Map();
  if (order_type === 'loose') {
    const looseConfigs = await LooseOrderSettings.find({ deleted_at: null, is_active: true }).lean().catch(() => []);
    looseSettingsMap = new Map(looseConfigs.map((cfg) => [String(cfg.warehouse_id), cfg]));
  }

  // Also inspect cluster mappings and pincode mappings for warehouses serving the requested state
  let clusterMatchedCodes = new Set();
  let pincodeMatchedWarehouseIds = new Set();
  let pincodeMatchedWarehouseCodes = new Set();

  if (geo.state_id || geo.state_name) {
    const clusterDocs = await WarehouseClusterMapping.find({ deleted_at: null, status: 'Active' }).lean().catch(() => []);
    for (const cm of clusterDocs) {
      const statesArr = Array.isArray(cm.states) ? cm.states : [];
      const matches = statesArr.some((st) => {
        if (geo.state_id && String(st) === String(geo.state_id)) return true;
        if (geo.state_name && String(st).trim().toLowerCase() === geo.state_name.toLowerCase()) return true;
        return false;
      });
      if (matches && cm.warehouse_code) {
        clusterMatchedCodes.add(String(cm.warehouse_code).trim().toUpperCase());
      }
    }

    const pinQuery = { is_active: true };
    if (geo.state_id && geo.state_name) {
      pinQuery.$or = [
        { state_id: new mongoose.Types.ObjectId(geo.state_id) },
        { state_name: { $regex: new RegExp(`^${escapeRegex(geo.state_name)}$`, 'i') } },
      ];
    } else if (geo.state_id) {
      pinQuery.state_id = new mongoose.Types.ObjectId(geo.state_id);
    } else if (geo.state_name) {
      pinQuery.state_name = { $regex: new RegExp(`^${escapeRegex(geo.state_name)}$`, 'i') };
    }
    const pinDocs = await PincodeDeliveryCost.find(pinQuery).select('warehouse_id warehouse_code').lean().catch(() => []);
    for (const p of pinDocs) {
      if (p.warehouse_id) pincodeMatchedWarehouseIds.add(String(p.warehouse_id));
      if (p.warehouse_code) pincodeMatchedWarehouseCodes.add(String(p.warehouse_code).trim().toUpperCase());
    }
  }

  const enriched = allWarehouses
    .map((w) => {
      const wStateId = w.level_1 ? String(w.level_1) : null;
      const wStateName = (wStateId && stateNameById[wStateId]) || null;
      return {
        _id: w._id,
        id: String(w._id),
        warehouse_id: String(w._id),
        warehouse_code: w.warehouse_code,
        warehouse_name: w.warehouse_name || w.warehouse_code,
        warehouse_type: w.warehouse_type,
        state_id: wStateId,
        state_name: wStateName,
        district_id: w.level_2 ? String(w.level_2) : null,
        address: w.address || '',
        pincode: w.pincode || '',
        serviceable_pincodes: Array.isArray(w.serviceable_pincodes) ? w.serviceable_pincodes : [],
        serviceable_districts: Array.isArray(w.serviceable_districts) ? w.serviceable_districts.map(String) : [],
      };
    })
    .filter((w) => {
      if (order_type === 'loose') {
        const lCfg = looseSettingsMap.get(String(w._id));
        if (lCfg && lCfg.is_loose_order_enabled === false) return false;
      }
      if (!geo.state_id && !geo.state_name) return true;
      const codeUpper = String(w.warehouse_code || '').trim().toUpperCase();
      if (geo.state_id && w.state_id && String(w.state_id) === String(geo.state_id)) return true;
      if (geo.state_name && w.state_name && w.state_name.toLowerCase() === geo.state_name.toLowerCase()) return true;
      if (clusterMatchedCodes.has(codeUpper)) return true;
      if (pincodeMatchedWarehouseIds.has(String(w._id)) || pincodeMatchedWarehouseCodes.has(codeUpper)) return true;
      return false;
    });

  return enriched;
}

/**
 * Resolve all serviceable PIN codes mapped to a specific CompanyWarehouse.
 */
async function getWarehouseServiceablePincodes(warehouseId, { state_id = null, district_id = null, order_type = null } = {}) {
  if (!warehouseId || !mongoose.Types.ObjectId.isValid(warehouseId)) {
    return { warehouse: null, pincodes: [], has_strict_pincodes: false };
  }

  const wh = await CompanyWarehouse.findOne({ _id: warehouseId, deleted_at: null }).lean();
  if (!wh) {
    return { warehouse: null, pincodes: [], has_strict_pincodes: false };
  }

  const pinMap = new Map();
  const upsertPin = (pin, meta = {}) => {
    const clean = String(pin || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(clean)) return;
    const prev = pinMap.get(clean) || {};
    pinMap.set(clean, {
      pincode: clean,
      district_id: meta.district_id || prev.district_id || null,
      district_name: meta.district_name || prev.district_name || '',
      state_id: meta.state_id || prev.state_id || (wh.level_1 ? String(wh.level_1) : null),
      state_name: meta.state_name || prev.state_name || '',
      delivery_cost: meta.delivery_cost ?? prev.delivery_cost ?? null,
      estimated_days_min: meta.estimated_days_min ?? prev.estimated_days_min ?? 3,
      estimated_days_max: meta.estimated_days_max ?? prev.estimated_days_max ?? 7,
    });
  };

  // 1. PincodeDeliveryCost entries linked to this warehouse
  const pinOr = [{ warehouse_id: wh._id }];
  if (wh.warehouse_code) pinOr.push({ warehouse_code: wh.warehouse_code });
  const costQuery = { is_active: true, $or: pinOr };
  if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
    costQuery.state_id = new mongoose.Types.ObjectId(state_id);
  }
  if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
    costQuery.district_id = new mongoose.Types.ObjectId(district_id);
  }
  if (order_type === 'loose') costQuery.is_loose_enabled = { $ne: false };
  if (order_type === 'po') costQuery.is_po_enabled = { $ne: false };

  const costRows = await PincodeDeliveryCost.find(costQuery).lean().catch(() => []);
  for (const r of costRows) {
    upsertPin(r.pincode, {
      district_id: r.district_id ? String(r.district_id) : null,
      district_name: r.district_name || '',
      state_id: r.state_id ? String(r.state_id) : null,
      state_name: r.state_name || '',
      delivery_cost: order_type === 'po' ? (r.po_delivery_cost || r.delivery_cost) : (r.loose_delivery_cost || r.delivery_cost),
      estimated_days_min: r.estimated_days_min,
      estimated_days_max: r.estimated_days_max,
    });
  }

  // 2. Explicit serviceable_pincodes configured on CompanyWarehouse
  if (Array.isArray(wh.serviceable_pincodes)) {
    for (const p of wh.serviceable_pincodes) {
      upsertPin(p);
    }
  }

  // 3. Fallback to serviceable_districts GeoLevel2 pincodes if no explicit warehouse PIN entries exist yet
  if (pinMap.size === 0) {
    const distIds = [
      ...(Array.isArray(wh.serviceable_districts) ? wh.serviceable_districts : []),
      ...(wh.level_2 ? [wh.level_2] : []),
    ]
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    if (distIds.length > 0) {
      const distQuery = { _id: { $in: distIds }, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] };
      if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
        distQuery.level_1 = new mongoose.Types.ObjectId(state_id);
      }
      const distDocs = await GeoLevel2.find(distQuery).select('name level_1 pincodes').lean().catch(() => []);
      for (const d of distDocs) {
        for (const pObj of d.pincodes || []) {
          if (pObj && pObj.pincode && pObj.is_active !== false) {
            upsertPin(pObj.pincode, {
              district_id: String(d._id),
              district_name: d.name,
              state_id: d.level_1 ? String(d.level_1) : null,
            });
          }
        }
      }
    }
  }

  const pincodes = Array.from(pinMap.values()).sort((a, b) => a.pincode.localeCompare(b.pincode));
  return {
    warehouse: {
      _id: wh._id,
      id: String(wh._id),
      warehouse_code: wh.warehouse_code,
      warehouse_name: wh.warehouse_name || wh.warehouse_code,
      state_id: wh.level_1 ? String(wh.level_1) : null,
      district_id: wh.level_2 ? String(wh.level_2) : null,
    },
    pincodes,
    has_strict_pincodes: pincodes.length > 0,
  };
}

/**
 * Shared validation for Loose Quantity Orders:
 * 1. EPC profile must exist, be approved/active
 * 2. Delivery state must match one of the EPC's registered verified GST states
 * 3. Warehouse must be active & authorized for that GST state & loose order type (no warehouse switching)
 * 4. Delivery PIN code must belong to that warehouse's active serviceable PIN codes
 */
async function validateLooseOrderEligibility({
  epc_id,
  delivery_address = {},
  warehouse_id = null,
  items = [],
} = {}) {
  const gstInfo = await getEpcVerifiedGstStates(epc_id);
  const account = gstInfo.account;

  if (!account) {
    throw Object.assign(new Error('EPC account not found or inactive.'), { statusCode: 404, code: 'EPC_NOT_FOUND' });
  }
  if (account.status && !['approved', 'active'].includes(String(account.status).toLowerCase())) {
    throw Object.assign(new Error('Your EPC account must be approved before placing orders.'), {
      statusCode: 403,
      code: 'EPC_NOT_APPROVED',
    });
  }

  const targetGeo = await resolveGeoState({
    state_id: delivery_address?.state_id || null,
    state_name: delivery_address?.state_name || null,
    district_id: delivery_address?.district_id || null,
    district_name: delivery_address?.district_name || null,
  });

  if (!targetGeo.state_id && !targetGeo.state_name) {
    throw Object.assign(new Error('Delivery state is required for Loose Quantity checkout.'), {
      statusCode: 400,
      code: 'STATE_REQUIRED',
    });
  }

  if (gstInfo.registered_states.length === 0) {
    throw Object.assign(
      new Error('No verified GST state is onboarded on your EPC profile. Please onboard and verify your GST state in your Profile first.'),
      { statusCode: 403, code: 'GST_STATE_NOT_ONBOARDED' }
    );
  }

  const matchedGstState = gstInfo.registered_states.find((s) => {
    if (targetGeo.state_id && s.state_id && String(s.state_id) === String(targetGeo.state_id)) return true;
    if (targetGeo.state_name && s.state_name && s.state_name.trim().toLowerCase() === targetGeo.state_name.trim().toLowerCase()) return true;
    return false;
  });

  if (!matchedGstState) {
    const allowedList = gstInfo.registered_states.map((s) => s.state_name).filter(Boolean).join(', ');
    throw Object.assign(
      new Error(
        `Loose Quantity orders are restricted to your registered GST state(s) (${allowedList || 'None'}). To order in ${targetGeo.state_name || 'another state'}, please onboard that state + GSTIN in your EPC Profile first, or request a Bulk PO Quote.`
      ),
      { statusCode: 403, code: 'LOOSE_GST_STATE_MISMATCH' }
    );
  }

  const stateWarehouses = await getActiveCompanyWarehouses({
    state_id: matchedGstState.state_id || targetGeo.state_id,
    state_name: matchedGstState.state_name || targetGeo.state_name,
    order_type: 'loose',
  });

  let lockedWarehouse = null;
  if (stateWarehouses.length > 0) {
    if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) {
      lockedWarehouse = stateWarehouses.find((w) => String(w._id) === String(warehouse_id));
      if (!lockedWarehouse) {
        throw Object.assign(
          new Error('Selected delivery warehouse is not authorized for your registered GST state. Loose orders cannot switch warehouses.'),
          { statusCode: 403, code: 'LOOSE_WAREHOUSE_LOCKED' }
        );
      }
    } else {
      lockedWarehouse =
        stateWarehouses.find((w) => String(w.warehouse_type || '').toLowerCase() === 'master') || stateWarehouses[0];
    }
  }

  let pincodeInfo = { pincodes: [], has_strict_pincodes: false };
  if (lockedWarehouse) {
    pincodeInfo = await getWarehouseServiceablePincodes(lockedWarehouse._id, {
      state_id: matchedGstState.state_id || targetGeo.state_id,
      order_type: 'loose',
    });

    const cleanPin = String(delivery_address?.pincode || '').trim();
    if (cleanPin && pincodeInfo.has_strict_pincodes) {
      const allowedPinSet = new Set(pincodeInfo.pincodes.map((p) => p.pincode));
      if (!allowedPinSet.has(cleanPin)) {
        throw Object.assign(
          new Error(
            `PIN code ${cleanPin} is not in the serviceable PIN list of locked warehouse "${lockedWarehouse.warehouse_name}" (${lockedWarehouse.warehouse_code}).`
          ),
          { statusCode: 400, code: 'PINCODE_NOT_SERVICEABLE_BY_WAREHOUSE' }
        );
      }
    }
  }

  // Optional warehouse-level kit availability check if kits explicitly restrict warehouses
  if (lockedWarehouse && Array.isArray(items) && items.length > 0) {
    const kitIds = items
      .map((it) => it.kit_id || it.combo_kit_id || (!it.product_id ? it.id || it._id : null))
      .filter((id) => id && mongoose.Types.ObjectId.isValid(id));
    if (kitIds.length > 0) {
      const kits = await WarehouseComboKit.find({ _id: { $in: kitIds }, deleted_at: null })
        .select('name warehouse_id')
        .lean()
        .catch(() => []);
      for (const k of kits) {
        if (k.warehouse_id && String(k.warehouse_id) !== String(lockedWarehouse._id)) {
          // Only block when kit explicitly pins a different company warehouse that isn't shared master
          const kitWh = await CompanyWarehouse.findById(k.warehouse_id).select('level_1 warehouse_name').lean().catch(() => null);
          if (kitWh?.level_1 && matchedGstState.state_id && String(kitWh.level_1) !== String(matchedGstState.state_id)) {
            throw Object.assign(
              new Error(`Kit "${k.name}" is allocated to ${kitWh.warehouse_name} and is not configured for ${matchedGstState.state_name} loose delivery.`),
              { statusCode: 400, code: 'KIT_NOT_AVAILABLE_IN_WAREHOUSE' }
            );
          }
        }
      }
    }
  }

  return {
    epc_profile_gst_state_snapshot: {
      primary_state_id: gstInfo.primary_state_id,
      primary_state_name: gstInfo.primary_state_name,
      primary_gstin: gstInfo.primary_gstin,
      registered_states: gstInfo.registered_states.map((s) => ({
        state_id: s.state_id,
        state_name: s.state_name,
        gstin: s.gstin,
      })),
    },
    matched_gst_state: matchedGstState,
    locked_warehouse: lockedWarehouse,
    eligible_warehouses: stateWarehouses,
    serviceable_pincodes: pincodeInfo.pincodes,
  };
}

/**
 * UI payload helper: returns EPC's GST states, locked warehouse(s) for active state, and warehouse PINs.
 */
async function getLooseCheckoutEligibilityPayload({ epc_id, state_id = null, state_name = null } = {}) {
  const gstInfo = await getEpcVerifiedGstStates(epc_id);
  const requestedGeo = state_id || state_name ? await resolveGeoState({ state_id, state_name }) : { state_id: null, state_name: null };

  const selectedGstState =
    (requestedGeo.state_id || requestedGeo.state_name
      ? gstInfo.registered_states.find(
          (s) =>
            (requestedGeo.state_id && s.state_id && String(s.state_id) === String(requestedGeo.state_id)) ||
            (requestedGeo.state_name && s.state_name && s.state_name.toLowerCase() === requestedGeo.state_name.toLowerCase())
        )
      : null) ||
    gstInfo.registered_states.find((s) => s.is_primary) ||
    gstInfo.registered_states[0] ||
    null;

  const isRequestedStateAllowed =
    !requestedGeo.state_id && !requestedGeo.state_name
      ? gstInfo.registered_states.length > 0
      : Boolean(
          gstInfo.registered_states.find(
            (s) =>
              (requestedGeo.state_id && s.state_id && String(s.state_id) === String(requestedGeo.state_id)) ||
              (requestedGeo.state_name && s.state_name && s.state_name.toLowerCase() === requestedGeo.state_name.toLowerCase())
          )
        );

  const activeGstState = isRequestedStateAllowed ? selectedGstState : null;
  const warehouses = activeGstState
    ? await getActiveCompanyWarehouses({
        state_id: activeGstState.state_id,
        state_name: activeGstState.state_name,
        order_type: 'loose',
      })
    : [];

  const lockedWarehouse =
    warehouses.find((w) => String(w.warehouse_type || '').toLowerCase() === 'master') || warehouses[0] || null;

  const pincodeData = lockedWarehouse
    ? await getWarehouseServiceablePincodes(lockedWarehouse._id, {
        state_id: activeGstState?.state_id,
        order_type: 'loose',
      })
    : { pincodes: [], has_strict_pincodes: false };

  return {
    registered_gst_states: gstInfo.registered_states,
    primary_state_id: gstInfo.primary_state_id,
    primary_state_name: gstInfo.primary_state_name,
    primary_gstin: gstInfo.primary_gstin,
    is_requested_state_allowed: isRequestedStateAllowed,
    requested_state_name: requestedGeo.state_name || null,
    active_gst_state: activeGstState,
    locked_warehouse: lockedWarehouse,
    warehouses,
    serviceable_pincodes: pincodeData.pincodes,
    has_strict_pincodes: pincodeData.has_strict_pincodes,
    can_change_warehouse: false,
  };
}

module.exports = {
  resolveGeoState,
  getEpcVerifiedGstStates,
  getActiveCompanyWarehouses,
  getWarehouseServiceablePincodes,
  validateLooseOrderEligibility,
  getLooseCheckoutEligibilityPayload,
};
