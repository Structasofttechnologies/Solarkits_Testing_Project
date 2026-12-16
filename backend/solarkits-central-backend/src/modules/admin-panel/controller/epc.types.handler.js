/**
 * epc.types.handler.js
 *
 * Admin controller for EPC Classification Types master management.
 * Defines and tracks EPC types (e.g. Government Contractor, Tender Bidder, New EPC, Experienced EPC).
 */

const mongoose = require('mongoose');
const { EpcType, EpcAccount, EpcSignupRequest, EPCLead, EpcOrder } = require('../models/india_solarshop_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');

const slugify = (str) =>
  (str || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

const escapeRegex = (text) => (text || '').replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

const isAccountGstVerified = (acct = {}) => Boolean(
  acct.status === 'approved' &&
  acct.is_gstin_active === true &&
  acct.gstin &&
  String(acct.gstin).trim().length >= 10 &&
  String(acct.gstin).trim().toLowerCase() !== 'pending' &&
  String(acct.gst_verification_status || '').trim().toLowerCase() === 'verified_admin'
);

// ─── 1. LIST EPC TYPES (Admin View with Live Usage Counts) ────────────────────
const list_epc_types = async (req, res) => {
  try {
    const { state_id, district_id, reseller_id } = req.query;

    // Resolve state/district names from geolocation_db for multi-field geographic matching
    let stateDoc = null;
    let districtDoc = null;
    try {
      if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
        stateDoc = await GeoLevel1.findById(state_id).lean();
      }
      if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
        districtDoc = await GeoLevel2.findById(district_id).lean();
      }
    } catch (_) {}

    // Build geo conditions for EpcAccount
    const acctGeoConditions = [];
    if (state_id) {
      const sRegex = stateDoc?.name ? new RegExp(`^${escapeRegex(stateDoc.name.trim())}$`, 'i') : null;
      const sConds = [
        { states: state_id },
        ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ states: new mongoose.Types.ObjectId(state_id) }] : []),
        ...(sRegex ? [{ state_name: sRegex }] : []),
      ];
      acctGeoConditions.push({ $or: sConds });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${escapeRegex(districtDoc.name.trim())}$`, 'i') : null;
      const dConds = [
        { districts: district_id },
        ...(mongoose.Types.ObjectId.isValid(district_id) ? [{ districts: new mongoose.Types.ObjectId(district_id) }] : []),
        ...(dRegex ? [{ district_name: dRegex }] : []),
      ];
      acctGeoConditions.push({ $or: dConds });
    }
    if (reseller_id) {
      const rConds = [
        { primary_reseller_id: reseller_id },
        { onboarded_by_reseller_id: reseller_id },
        ...(mongoose.Types.ObjectId.isValid(reseller_id) ? [
          { primary_reseller_id: new mongoose.Types.ObjectId(reseller_id) },
          { onboarded_by_reseller_id: new mongoose.Types.ObjectId(reseller_id) },
        ] : []),
      ];
      acctGeoConditions.push({ $or: rConds });
    }

    // Build geo conditions for EPCLead
    const leadGeoConditions = [];
    if (state_id) {
      const sRegex = stateDoc?.name ? new RegExp(`^${escapeRegex(stateDoc.name.trim())}$`, 'i') : null;
      const sConds = [
        { state_id: state_id },
        ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ state_id: new mongoose.Types.ObjectId(state_id) }] : []),
        ...(sRegex ? [{ state_name: sRegex }] : []),
      ];
      leadGeoConditions.push({ $or: sConds });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${escapeRegex(districtDoc.name.trim())}$`, 'i') : null;
      const dConds = [
        { district_id: district_id },
        ...(mongoose.Types.ObjectId.isValid(district_id) ? [{ district_id: new mongoose.Types.ObjectId(district_id) }] : []),
        ...(dRegex ? [{ district_name: dRegex }] : []),
      ];
      leadGeoConditions.push({ $or: dConds });
    }
    if (reseller_id) {
      const rConds = [
        { assigned_franchisee_id: reseller_id },
        ...(mongoose.Types.ObjectId.isValid(reseller_id) ? [{ assigned_franchisee_id: new mongoose.Types.ObjectId(reseller_id) }] : []),
      ];
      leadGeoConditions.push({ $or: rConds });
    }

    // Build geo conditions for EpcSignupRequest
    const reqGeoConditions = [];
    if (state_id) {
      const sRegex = stateDoc?.name ? new RegExp(`^${escapeRegex(stateDoc.name.trim())}$`, 'i') : null;
      reqGeoConditions.push({
        $or: [
          { state_id: state_id },
          ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ state_id: new mongoose.Types.ObjectId(state_id) }] : []),
          ...(sRegex ? [{ state_name: sRegex }] : []),
        ],
      });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${escapeRegex(districtDoc.name.trim())}$`, 'i') : null;
      reqGeoConditions.push({
        $or: [
          { district_id: district_id },
          ...(mongoose.Types.ObjectId.isValid(district_id) ? [{ district_id: new mongoose.Types.ObjectId(district_id) }] : []),
          ...(dRegex ? [{ district_name: dRegex }] : []),
        ],
      });
    }
    if (reseller_id) {
      reqGeoConditions.push({
        $or: [
          { reseller_id: reseller_id },
          { assigned_reseller_id: reseller_id },
          { onboarded_by_reseller_id: reseller_id },
          ...(mongoose.Types.ObjectId.isValid(reseller_id) ? [
            { reseller_id: new mongoose.Types.ObjectId(reseller_id) },
            { assigned_reseller_id: new mongoose.Types.ObjectId(reseller_id) },
            { onboarded_by_reseller_id: new mongoose.Types.ObjectId(reseller_id) },
          ] : []),
        ],
      });
    }

    const totalAcctQuery = {
      deleted_at: null,
      is_archived: { $ne: true },
      ...(acctGeoConditions.length > 0 ? { $and: acctGeoConditions } : {}),
    };

    const totalReqQuery = {
      deleted_at: null,
      ...(reqGeoConditions.length > 0 ? { $and: reqGeoConditions } : {}),
    };

    const totalLeadQuery = {
      deleted_at: null,
      ...(leadGeoConditions.length > 0 ? { $and: leadGeoConditions } : {}),
    };

    const [types, accounts, requests, leads, buyerOrderEpcIds] = await Promise.all([
      EpcType.find({ deleted_at: null }).sort({ display_order: 1, created_at: 1 }).lean(),
      EpcAccount.find(totalAcctQuery, 'epc_type epc_type_id status gstin is_gstin_active gst_verification_status').lean(),
      EpcSignupRequest.find(totalReqQuery, 'epc_type epc_type_id gstin').lean(),
      EPCLead.find(totalLeadQuery, 'epc_type epc_type_code epc_type_id gst_verified').lean(),
      EpcOrder.distinct('epc_id', { order_status: { $ne: 'cancelled' }, epc_id: { $ne: null } }).catch(() => []),
    ]);

    const buyerOrderIdSet = new Set((buyerOrderEpcIds || []).map((id) => String(id)));

    // Index active & configured EpcTypes for exact + normalized resolution
    const typeById = new Map();
    const typeByCode = new Map();
    const typeByNameLower = new Map();
    types.forEach((t) => {
      typeById.set(String(t._id), t);
      if (t.code) typeByCode.set(slugify(t.code), t);
      if (t.name) {
        typeByNameLower.set(t.name.trim().toLowerCase(), t);
        const nameSlug = slugify(t.name);
        if (nameSlug && !typeByCode.has(nameSlug)) typeByCode.set(nameSlug, t);
      }
    });

    const buyerType = typeByCode.get('buyer') || typeByNameLower.get('buyer epc') || null;
    const verifiedType = typeByCode.get('verified_epc') || typeByNameLower.get('verified epc') || null;
    const registeredType = typeByCode.get('registered_epc') || typeByNameLower.get('registered epc') || null;

    const resolveExplicitType = (doc = {}) => {
      if (doc.epc_type_id && typeById.has(String(doc.epc_type_id))) {
        return typeById.get(String(doc.epc_type_id));
      }
      if (doc.epc_type_code) {
        const byCode = typeByCode.get(slugify(doc.epc_type_code));
        if (byCode) return byCode;
      }
      const rawName = (doc.epc_type || '').trim();
      const lower = rawName.toLowerCase();
      if (lower && lower !== 'new epc') {
        return typeByNameLower.get(lower) || typeByCode.get(slugify(rawName)) || null;
      }
      return null;
    };

    const acctCountByTypeId = new Map();
    const reqCountByTypeId = new Map();
    const leadCountByTypeId = new Map();

    const inc = (map, typeDoc) => {
      if (!typeDoc?._id) return;
      const key = String(typeDoc._id);
      map.set(key, (map.get(key) || 0) + 1);
    };

    // Classify EPC Accounts (explicit tag first, otherwise live EPC Master lifecycle)
    accounts.forEach((acct) => {
      let matched = resolveExplicitType(acct);
      if (!matched) {
        if (buyerOrderIdSet.has(String(acct._id)) && buyerType) {
          matched = buyerType;
        } else if (isAccountGstVerified(acct) && verifiedType) {
          matched = verifiedType;
        } else if (registeredType) {
          matched = registeredType;
        }
      }
      inc(acctCountByTypeId, matched);
    });

    // Classify Signup Requests
    requests.forEach((reqDoc) => {
      let matched = resolveExplicitType(reqDoc);
      if (!matched) {
        const hasGstin = Boolean(reqDoc.gstin && String(reqDoc.gstin).trim().length >= 10);
        matched = (hasGstin && verifiedType) ? verifiedType : registeredType;
      }
      inc(reqCountByTypeId, matched);
    });

    // Classify EPC Leads (default 'New EPC' falls back to Verified EPC / Registered EPC)
    leads.forEach((lead) => {
      let matched = resolveExplicitType(lead);
      if (!matched) {
        matched = (lead.gst_verified && verifiedType) ? verifiedType : registeredType;
      }
      inc(leadCountByTypeId, matched);
    });

    const enrichedTypes = types.map((t) => {
      const idKey = String(t._id);
      const accountsCount = acctCountByTypeId.get(idKey) || 0;
      const requestsCount = reqCountByTypeId.get(idKey) || 0;
      const leadsCount = leadCountByTypeId.get(idKey) || 0;

      return {
        id: t._id,
        _id: t._id,
        name: t.name,
        code: t.code,
        description: t.description || '',
        badge_color: t.badge_color || 'blue',
        display_order: t.display_order || 0,
        is_active: t.is_active,
        accounts_count: accountsCount,
        requests_count: requestsCount,
        leads_count: leadsCount,
        total_associated_epcs: accountsCount + requestsCount,
        created_at: t.created_at,
        updated_at: t.updated_at,
      };
    });

    const totalAccounts = accounts.length;
    const totalLeads = leads.length;
    const totalClassified = enrichedTypes.reduce((acc, curr) => acc + curr.accounts_count, 0);

    return res.json({
      status: 'success',
      data: enrichedTypes,
      summary: {
        total_types: enrichedTypes.length,
        active_types: enrichedTypes.filter((t) => t.is_active).length,
        total_accounts: totalAccounts,
        total_leads: totalLeads,
        total_classified_epcs: totalClassified,
        total_unclassified_epcs: Math.max(0, totalAccounts - totalClassified),
      },
    });
  } catch (error) {
    console.error('[epc.types.handler] list_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch EPC types' });
  }
};

// ─── 2. LIST ACTIVE EPC TYPES (For Dropdowns) ─────────────────────────────────
const list_active_epc_types = async (req, res) => {
  try {
    const types = await EpcType.find({ is_active: true, deleted_at: null })
      .sort({ display_order: 1, created_at: 1 })
      .select('name code description badge_color display_order')
      .lean();

    const data = types.map((t) => ({
      id: t._id,
      _id: t._id,
      name: t.name,
      code: t.code,
      description: t.description,
      badge_color: t.badge_color,
    }));

    return res.json({ status: 'success', data });
  } catch (error) {
    console.error('[epc.types.handler] list_active_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch active EPC types' });
  }
};

const INTERNAL_EPC_TIER_REGEX = /^(buyer epc|verified epc|registered epc|new epc(\s*\(.*\))?|experienced epc(\s*\(.*\))?)$/i;

const list_bde_epc_types = async (req, res) => {
  try {
    let leadTypes = [];
    try {
      const LeadMaster = require('../lead-marketing/models/LeadMaster.schema');
      if (LeadMaster) {
        leadTypes = await LeadMaster.distinct('epc_type', {
          deleted_at: null,
          is_archived: { $ne: true },
          epc_type: { $nin: [null, ''] }
        });
      }
    } catch {}

    const cleanedLeadTypes = Array.from(
      new Set(
        (Array.isArray(leadTypes) ? leadTypes : [])
          .map((t) => String(t || '').trim())
          .filter((t) => t && !INTERNAL_EPC_TIER_REGEX.test(t))
      )
    );

    if (cleanedLeadTypes.length > 0) {
      const data = cleanedLeadTypes.map((name) => ({
        id: name,
        _id: name,
        name,
        code: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        description: '',
        badge_color: 'blue'
      }));
      return res.json({ status: 'success', data });
    }

    const types = await EpcType.find({ is_active: true, deleted_at: null })
      .sort({ display_order: 1, created_at: 1 })
      .select('name code description badge_color display_order')
      .lean();

    const filtered = types.filter((t) => t.name && !INTERNAL_EPC_TIER_REGEX.test(String(t.name).trim()));
    const data = filtered.map((t) => ({
      id: t._id,
      _id: t._id,
      name: t.name,
      code: t.code,
      description: t.description,
      badge_color: t.badge_color,
    }));

    return res.json({ status: 'success', data });
  } catch (error) {
    console.error('[epc.types.handler] list_bde_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch BDE EPC types' });
  }
};

// ─── 3. ADD NEW EPC TYPE ──────────────────────────────────────────────────────
const add_epc_type = async (req, res) => {
  try {
    const { name, code, description, badge_color, display_order, is_active } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ status: 'error', message: 'EPC Type Name is required' });
    }

    const cleanName = name.trim();
    const cleanCode = (code && code.trim()) ? slugify(code) : slugify(cleanName);

    // Duplicate check
    const existing = await EpcType.findOne({
      $or: [
        { name: new RegExp(`^${cleanName}$`, 'i') },
        { code: cleanCode },
      ],
      deleted_at: null,
    });

    if (existing) {
      return res.status(409).json({
        status: 'error',
        message: `An EPC Type with name "${cleanName}" or code "${cleanCode}" already exists.`,
      });
    }

    const maxOrderDoc = await EpcType.findOne({ deleted_at: null }).sort({ display_order: -1 }).lean();
    const nextOrder = (display_order !== undefined && display_order !== null && !isNaN(display_order))
      ? Number(display_order)
      : (maxOrderDoc?.display_order || 0) + 1;

    const created = await EpcType.create({
      name: cleanName,
      code: cleanCode,
      description: description ? description.trim() : '',
      badge_color: badge_color || 'blue',
      display_order: nextOrder,
      is_active: is_active !== false,
    });

    return res.status(201).json({
      status: 'success',
      message: 'EPC Type created successfully',
      data: created,
    });
  } catch (error) {
    console.error('[epc.types.handler] add_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to create EPC Type' });
  }
};

// ─── 4. UPDATE EPC TYPE ───────────────────────────────────────────────────────
const update_epc_type = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, description, badge_color, display_order, is_active } = req.body;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }

    if (name && name.trim()) {
      const cleanName = name.trim();
      // Check collision
      const duplicate = await EpcType.findOne({
        _id: { $ne: id },
        name: new RegExp(`^${cleanName}$`, 'i'),
        deleted_at: null,
      });
      if (duplicate) {
        return res.status(409).json({ status: 'error', message: `EPC Type with name "${cleanName}" already exists.` });
      }
      typeDoc.name = cleanName;
    }

    if (code && code.trim()) {
      const cleanCode = slugify(code);
      const duplicateCode = await EpcType.findOne({
        _id: { $ne: id },
        code: cleanCode,
        deleted_at: null,
      });
      if (duplicateCode) {
        return res.status(409).json({ status: 'error', message: `EPC Type with code "${cleanCode}" already exists.` });
      }
      typeDoc.code = cleanCode;
    }

    if (description !== undefined) typeDoc.description = description ? description.trim() : '';
    if (badge_color !== undefined) typeDoc.badge_color = badge_color;
    if (display_order !== undefined && !isNaN(display_order)) typeDoc.display_order = Number(display_order);
    if (is_active !== undefined) typeDoc.is_active = Boolean(is_active);

    await typeDoc.save();

    return res.json({
      status: 'success',
      message: 'EPC Type updated successfully',
      data: typeDoc,
    });
  } catch (error) {
    console.error('[epc.types.handler] update_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to update EPC Type' });
  }
};

// ─── 5. TOGGLE EPC TYPE STATUS ────────────────────────────────────────────────
const toggle_epc_type_status = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }

    typeDoc.is_active = !typeDoc.is_active;
    await typeDoc.save();

    return res.json({
      status: 'success',
      message: `EPC Type is now ${typeDoc.is_active ? 'Active' : 'Inactive'}`,
      data: typeDoc,
    });
  } catch (error) {
    console.error('[epc.types.handler] toggle_epc_type_status error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to toggle status' });
  }
};

// ─── 6. DELETE EPC TYPE (Soft Delete) ─────────────────────────────────────────
const delete_epc_type = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }

    typeDoc.deleted_at = new Date();
    typeDoc.is_active = false;
    await typeDoc.save();

    return res.json({
      status: 'success',
      message: 'EPC Type deleted successfully',
    });
  } catch (error) {
    console.error('[epc.types.handler] delete_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to delete EPC Type' });
  }
};

module.exports = {
  list_epc_types,
  list_active_epc_types,
  list_bde_epc_types,
  add_epc_type,
  update_epc_type,
  toggle_epc_type_status,
  delete_epc_type,
};

