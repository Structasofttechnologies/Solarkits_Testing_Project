const mongoose = require('mongoose');
const EpcAccount = require('../../models/india_solarshop_db/epc_accounts.schema');
const EpcCompany = require('../../models/india_core_db/epc_companies.schema');
const EpcWarehouse = require('../../models/india_solarshop_db/epc_warehouses.schema');
const EpcCompanyGst = require('../../models/india_core_db/epc_company_gst.schema');
const EpcCartApproval = require('../../models/india_solarshop_db/epc_cart_approvals.schema');
const GeoLevel1 = require('../../models/geolocation_db/geo_level_1.schema');
const GeoLevel2 = require('../../models/geolocation_db/geo_level_2.schema');
const EpcNotification = require('../../../admin-panel/models/india_solarshop_db/epc_notifications.schema');
const SolarShopSettings = require('../../../admin-panel/models/india_solarshop_db/solarshop_settings.schema');
const { validateGstStateMatch } = require('../../../../utils/gstStateCodes');
const syncVersion = require('../../../../utils/syncVersion.util');

async function resolveEpcContext(req) {
  const accountId = req.user?.account_id || req.user?.id || req.user?._id;
  if (!accountId) throw new Error('Unauthorized');

  const account = await EpcAccount.findOne({ _id: accountId, deleted_at: null }).lean();
  if (!account) throw new Error('EPC account not found');

  const isSubUser = Boolean(account.parent_account_id);
  const rootAccountId = isSubUser ? account.parent_account_id : account._id;
  const company = account.company_id
    ? await EpcCompany.findOne({ _id: account.company_id, deleted_at: null }).lean()
    : null;

  const isEpcAdmin = !isSubUser || account.role === 'admin' || account.role === 'owner';

  return { account, company, isSubUser, rootAccountId, isEpcAdmin };
}

async function findVerifiedStateGstForEpc({ rootAccountId, companyId, account, stateDoc }) {
  const effectiveAccount = account && String(account._id) === String(rootAccountId)
    ? account
    : await EpcAccount.findById(rootAccountId).lean().catch(() => null);

  if (companyId) {
    const cg = await EpcCompanyGst.findOne({
      company_id: companyId,
      state_id: stateDoc._id,
      deleted_at: null,
      verification_status: { $in: ['verified_automatic', 'verified_admin'] },
      gst_number: { $nin: [null, ''] }
    }).select('gst_number').lean();
    if (cg?.gst_number) return String(cg.gst_number).trim().toUpperCase();
  }

  if (
    effectiveAccount?.gstin &&
    (effectiveAccount.is_gstin_active || ['verified_automatic', 'verified_admin'].includes(effectiveAccount.gst_verification_status))
  ) {
    const check = validateGstStateMatch(stateDoc.name, effectiveAccount.gstin);
    if (check?.isValid) {
      return String(effectiveAccount.gstin).trim().toUpperCase();
    }
  }
  return null;
}

async function findExistingStateGstForEpc({ rootAccountId, companyId, account, stateId, excludeWarehouseId = null }) {
  if (companyId) {
    const cg = await EpcCompanyGst.findOne({
      company_id: companyId,
      state_id: stateId,
      deleted_at: null,
      verification_status: { $ne: 'rejected' },
      gst_number: { $nin: [null, ''] }
    }).select('gst_number').lean();
    if (cg?.gst_number) return String(cg.gst_number).trim().toUpperCase();
  }
  const existingWh = await EpcWarehouse.findOne({
    deleted_at: null,
    state_id: stateId,
    gst_verification_status: { $ne: 'rejected' },
    gstin: { $nin: [null, ''] },
    ...(excludeWarehouseId ? { _id: { $ne: excludeWarehouseId } } : {}),
    $or: [{ account_id: rootAccountId }, ...(companyId ? [{ company_id: companyId }] : [])]
  }).select('gstin').lean();
  if (existingWh?.gstin) return String(existingWh.gstin).trim().toUpperCase();

  if (account?.gstin && account?.states?.[0] && String(account.states[0]) === String(stateId) && account.gst_verification_status !== 'unverified') {
    return String(account.gstin).trim().toUpperCase();
  }
  return null;
}

function getUserAuthorizedStateIds(account) {
  if (!account.parent_account_id || account.role === 'admin' || account.role === 'owner') {
    return null; // full company access
  }
  const ids = (account.states || []).map((s) => String(s));
  return new Set(ids);
}

// ─── GET /api/india/v1/shop/epc/warehouses ───────────────────────────────────
const get_epc_warehouses = async (req, res) => {
  try {
    const { account, company, rootAccountId } = await resolveEpcContext(req);
    const { state_id, status, gst_status } = req.query;

    const filter = {
      deleted_at: null,
      $or: [
        { account_id: rootAccountId },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    };

    const allowedStates = getUserAuthorizedStateIds(account);
    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      if (allowedStates && !allowedStates.has(String(state_id))) {
        return res.status(403).json({
          success: false,
          message: 'You are not authorized to view warehouses in this state.'
        });
      }
      filter.state_id = new mongoose.Types.ObjectId(state_id);
    } else if (allowedStates) {
      filter.state_id = { $in: [...allowedStates].filter(mongoose.Types.ObjectId.isValid).map((id) => new mongoose.Types.ObjectId(id)) };
    }

    // Scope sub-user to their assigned districts / warehouses if configured
    if (allowedStates) {
      const subDistricts = account.assigned_districts?.length ? account.assigned_districts : account.districts;
      if (Array.isArray(subDistricts) && subDistricts.length > 0) {
        const validDistIds = subDistricts.map(String).filter(mongoose.Types.ObjectId.isValid).map((id) => new mongoose.Types.ObjectId(id));
        if (validDistIds.length > 0) {
          filter.$and = filter.$and || [];
          filter.$and.push({ $or: [{ district_id: { $in: validDistIds } }, { district_id: null }] });
        }
      }
      if (Array.isArray(account.assigned_warehouses) && account.assigned_warehouses.length > 0) {
        filter._id = { $in: account.assigned_warehouses };
      }
    }

    if (status) filter.status = status;
    if (gst_status) filter.gst_verification_status = gst_status;

    const warehouses = await EpcWarehouse.find(filter)
      .sort({ is_default: -1, created_at: -1 })
      .lean();

    return res.status(200).json({ success: true, warehouses });
  } catch (err) {
    console.error('get_epc_warehouses error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /api/india/v1/shop/epc/warehouses ──────────────────────────────────
const add_epc_warehouse = async (req, res) => {
  try {
    const { account, company, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    if (!isEpcAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only EPC Admin can add or manage company warehouses.'
      });
    }

    const {
      warehouse_name,
      country = 'India',
      state_id,
      district_id,
      city,
      pincode,
      full_address,
      gstin = '',
      contact_person,
      mobile,
      email = '',
      is_default = false
    } = req.body;

    if (!warehouse_name || !state_id || !city || !pincode || !full_address || !contact_person || !mobile) {
      return res.status(400).json({
        success: false,
        message: 'Warehouse name, state, city, pincode, full address, contact person, and mobile are required.'
      });
    }

    const stateDoc = await GeoLevel1.findById(state_id).lean();
    if (!stateDoc) {
      return res.status(400).json({ success: false, message: 'Invalid state selected.' });
    }

    // Enforce verified State GSTIN prerequisite before allowing warehouse creation
    const verifiedStateGst = await findVerifiedStateGstForEpc({
      rootAccountId,
      companyId: company?._id || account.company_id || null,
      account,
      stateDoc
    });
    if (!verifiedStateGst) {
      return res.status(400).json({
        success: false,
        code: 'STATE_GST_VERIFICATION_REQUIRED',
        message: `To add a warehouse in ${stateDoc.name}, please add and verify your GSTIN for this state first.`
      });
    }

    let districtDoc = null;
    if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
      districtDoc = await GeoLevel2.findById(district_id).lean();
    }

    const cleanGstin = String(gstin || verifiedStateGst || '').trim().toUpperCase();
    let gstRegisteredState = stateDoc.name;
    if (cleanGstin) {
      if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid 15-character GSTIN (e.g. 24AANCR4219C1ZL).'
        });
      }
      const check = validateGstStateMatch(stateDoc.name, cleanGstin);
      if (!check || check.isValid === false) {
        return res.status(400).json({
          success: false,
          message: check?.message || `GSTIN state code does not match selected state (${stateDoc.name}).`
        });
      }
      gstRegisteredState = check?.actualStateName || stateDoc.name;

      if (cleanGstin !== verifiedStateGst) {
        return res.status(400).json({
          success: false,
          message: `Only one verified GSTIN is allowed per state. ${stateDoc.name} uses verified GSTIN ${verifiedStateGst}.`
        });
      }
    }

    if (is_default) {
      await EpcWarehouse.updateMany(
        {
          deleted_at: null,
          $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
        },
        { $set: { is_default: false } }
      );
    }

    const created = await EpcWarehouse.create({
      account_id: rootAccountId,
      company_id: company?._id || account.company_id || null,
      warehouse_name: warehouse_name.trim(),
      country: country.trim(),
      state_id: stateDoc._id,
      state_name: stateDoc.name,
      district_id: districtDoc?._id || null,
      district_name: districtDoc?.name || '',
      city: city.trim(),
      pincode: String(pincode).trim(),
      full_address: full_address.trim(),
      gstin: cleanGstin,
      gst_verification_status: 'pending',
      gst_registered_state: gstRegisteredState,
      gst_verification_history: [{
        status: 'pending',
        gstin_snapshot: cleanGstin,
        registered_state: gstRegisteredState,
        remarks: 'New warehouse submitted with verified State GSTIN — pending Admin approval.',
        verified_by: account.name || account.email || 'EPC Admin',
        verified_at: new Date()
      }],
      contact_person: contact_person.trim(),
      mobile: String(mobile).trim(),
      email: String(email || '').trim().toLowerCase(),
      is_default: Boolean(is_default),
      status: 'pending_approval',
      created_by: account._id
    });

    try {
      const { sendAdminNotification } = require('../../../admin-panel/services/admin.notification.service');
      await sendAdminNotification({
        title: `New Warehouse Verification: ${created.warehouse_name}`,
        message: `${account.name || 'EPC Partner'} added warehouse "${created.warehouse_name}" (${cleanGstin}) in ${stateDoc.name}. Please verify and approve.`,
        type: 'epc_warehouse_verification',
        priority: 'normal',
        meta: {
          warehouse_id: String(created._id),
          account_id: String(rootAccountId),
          state_id: String(stateDoc._id),
          gst_number: cleanGstin
        }
      });
    } catch (notifErr) {
      console.warn('[add_epc_warehouse] Admin notification notice:', notifErr.message);
    }

    syncVersion.bump(['warehouses', 'epcs', 'kyc', 'notifications', 'accounts']);

    return res.status(201).json({
      success: true,
      pending_approval: true,
      message: 'Warehouse submitted for Admin verification. It will become active once approved.',
      warehouse: created
    });
  } catch (err) {
    console.error('add_epc_warehouse error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── PUT /api/india/v1/shop/epc/warehouses/:id ──────────────────────────────
const update_epc_warehouse = async (req, res) => {
  try {
    const { account, company, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    if (!isEpcAdmin) {
      return res.status(403).json({ success: false, message: 'Only EPC Admin can update warehouses.' });
    }

    const wh = await EpcWarehouse.findOne({
      _id: req.params.id,
      deleted_at: null,
      $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
    });
    if (!wh) {
      return res.status(404).json({ success: false, message: 'Warehouse not found.' });
    }

    const updates = req.body || {};
    const detailsChanged =
      (updates.gstin !== undefined && String(updates.gstin).trim().toUpperCase() !== String(wh.gstin || '').trim().toUpperCase()) ||
      (updates.full_address !== undefined && String(updates.full_address).trim() !== String(wh.full_address || '').trim()) ||
      (updates.state_id !== undefined && String(updates.state_id) !== String(wh.state_id || '')) ||
      (updates.district_id !== undefined && String(updates.district_id || '') !== String(wh.district_id || '')) ||
      (updates.pincode !== undefined && String(updates.pincode).trim() !== String(wh.pincode || '').trim()) ||
      (updates.warehouse_name !== undefined && String(updates.warehouse_name).trim() !== String(wh.warehouse_name || '').trim()) ||
      (updates.country !== undefined && String(updates.country).trim() !== String(wh.country || '').trim()) ||
      (updates.city !== undefined && String(updates.city).trim() !== String(wh.city || '').trim()) ||
      (updates.contact_person !== undefined && String(updates.contact_person).trim() !== String(wh.contact_person || '').trim()) ||
      (updates.mobile !== undefined && String(updates.mobile).trim() !== String(wh.mobile || '').trim()) ||
      (updates.email !== undefined && String(updates.email).trim().toLowerCase() !== String(wh.email || '').trim().toLowerCase());
    const needsReverification =
      detailsChanged || ['rejected', 'correction_requested'].includes(wh.gst_verification_status);

    if (updates.state_id && String(updates.state_id) !== String(wh.state_id)) {
      const stateDoc = await GeoLevel1.findById(updates.state_id).lean();
      if (!stateDoc) return res.status(400).json({ success: false, message: 'Invalid state.' });
      wh.state_id = stateDoc._id;
      wh.state_name = stateDoc.name;
    }

    if (updates.district_id !== undefined) {
      if (updates.district_id && mongoose.Types.ObjectId.isValid(updates.district_id)) {
        const d = await GeoLevel2.findById(updates.district_id).lean();
        wh.district_id = d?._id || null;
        wh.district_name = d?.name || '';
      } else {
        wh.district_id = null;
        wh.district_name = '';
      }
    }

    const editableFields = ['warehouse_name', 'country', 'city', 'pincode', 'full_address', 'contact_person', 'mobile', 'email'];
    for (const f of editableFields) {
      if (updates[f] !== undefined) wh[f] = String(updates[f]).trim();
    }
    if (updates.gstin !== undefined || (updates.state_id && String(updates.state_id) !== String(wh.state_id))) {
      const cleanGstin = String(updates.gstin !== undefined ? updates.gstin : wh.gstin || '').trim().toUpperCase();
      if (cleanGstin) {
        if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
          return res.status(400).json({
            success: false,
            message: 'Please enter a valid 15-character GSTIN (e.g. 24AANCR4219C1ZL).'
          });
        }
        const check = validateGstStateMatch(wh.state_name, cleanGstin);
        if (!check || check.isValid === false) {
          return res.status(400).json({
            success: false,
            message: check?.message || `GSTIN state code does not match selected state (${wh.state_name}).`
          });
        }
        wh.gst_registered_state = check?.actualStateName || wh.state_name;

        // Enforce 1 GSTIN per state per EPC
        const existingStateGst = await findExistingStateGstForEpc({
          rootAccountId,
          companyId: company?._id || account.company_id || null,
          account,
          stateId: wh.state_id,
          excludeWarehouseId: wh._id
        });
        if (existingStateGst && existingStateGst !== cleanGstin) {
          return res.status(400).json({
            success: false,
            message: `Only one GSTIN is allowed per state. ${wh.state_name} already has GSTIN ${existingStateGst}.`
          });
        }
      }
      wh.gstin = cleanGstin;
    }

    if (updates.is_default === true) {
      await EpcWarehouse.updateMany(
        {
          deleted_at: null,
          _id: { $ne: wh._id },
          $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
        },
        { $set: { is_default: false } }
      );
      wh.is_default = true;
    } else if (updates.is_default === false) {
      wh.is_default = false;
    }

    if (needsReverification) {
      wh.gst_verification_status = 'pending';
      wh.status = 'pending_approval';
      wh.gst_verification_history.push({
        status: 'pending',
        gstin_snapshot: wh.gstin,
        registered_state: wh.gst_registered_state,
        remarks: 'Warehouse details updated — submitted for Admin re-verification.',
        verified_by: account.name || account.email || 'EPC Admin',
        verified_at: new Date()
      });
    } else if (updates.status && ['active', 'inactive'].includes(updates.status) && wh.gst_verification_status === 'verified') {
      wh.status = updates.status;
    }

    await wh.save();
    if (needsReverification) {
      try {
        const { sendAdminNotification } = require('../../../admin-panel/services/admin.notification.service');
        await sendAdminNotification({
          title: `Warehouse Re-Verification: ${wh.warehouse_name}`,
          message: `${account.name || 'EPC Partner'} updated warehouse "${wh.warehouse_name}" (${wh.gstin}) in ${wh.state_name}. Please review and approve again.`,
          type: 'epc_warehouse_verification',
          priority: 'normal',
          meta: {
            warehouse_id: String(wh._id),
            account_id: String(rootAccountId),
            state_id: String(wh.state_id),
            gst_number: wh.gstin
          }
        });
      } catch (notifErr) {
        console.warn('[update_epc_warehouse] Admin notification notice:', notifErr.message);
      }
    }
    syncVersion.bump(needsReverification ? ['warehouses', 'epcs', 'kyc', 'notifications', 'accounts'] : ['warehouses', 'epcs']);
    return res.status(200).json({
      success: true,
      pending_approval: needsReverification,
      message: needsReverification
        ? 'Warehouse updated and sent for Admin verification.'
        : 'Warehouse updated successfully.',
      warehouse: wh
    });
  } catch (err) {
    console.error('update_epc_warehouse error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── PATCH /api/india/v1/shop/epc/warehouses/:id/set-default ─────────────────
const set_default_epc_warehouse = async (req, res) => {
  try {
    const { company, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    if (!isEpcAdmin) {
      return res.status(403).json({ success: false, message: 'Only EPC Admin can set default warehouse.' });
    }
    const ownershipFilter = {
      deleted_at: null,
      $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
    };
    await EpcWarehouse.updateMany(ownershipFilter, { $set: { is_default: false } });
    const wh = await EpcWarehouse.findOneAndUpdate(
      { ...ownershipFilter, _id: req.params.id },
      { $set: { is_default: true } },
      { new: true }
    );
    if (!wh) return res.status(404).json({ success: false, message: 'Warehouse not found.' });
    syncVersion.bump(['warehouses', 'epcs']);
    return res.status(200).json({ success: true, warehouse: wh });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── DELETE /api/india/v1/shop/epc/warehouses/:id ───────────────────────────
const delete_epc_warehouse = async (req, res) => {
  try {
    const { company, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    if (!isEpcAdmin) {
      return res.status(403).json({ success: false, message: 'Only EPC Admin can delete warehouses.' });
    }
    const wh = await EpcWarehouse.findOneAndUpdate(
      {
        _id: req.params.id,
        deleted_at: null,
        $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
      },
      { $set: { deleted_at: new Date(), is_default: false } },
      { new: true }
    );
    if (!wh) return res.status(404).json({ success: false, message: 'Warehouse not found.' });
    syncVersion.bump(['warehouses', 'epcs']);
    return res.status(200).json({ success: true, message: 'Warehouse removed.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET /api/india/v1/shop/checkout/eligible-warehouses?state_id=... ────────
const get_checkout_eligible_warehouses = async (req, res) => {
  try {
    const { account, company, rootAccountId } = await resolveEpcContext(req);
    const { state_id, require_gst = 'true' } = req.query;

    if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
      return res.status(400).json({ success: false, message: 'Valid delivery state_id is required.' });
    }

    const allowedStates = getUserAuthorizedStateIds(account);
    if (allowedStates && !allowedStates.has(String(state_id))) {
      return res.status(403).json({
        success: false,
        code: 'STATE_NOT_AUTHORIZED',
        message: 'You are not authorized to place orders for this state.'
      });
    }

    const query = {
      deleted_at: null,
      state_id: new mongoose.Types.ObjectId(state_id),
      status: 'active',
      $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
    };

    if (String(require_gst) !== 'false') {
      query.gst_verification_status = 'verified';
    }

    // If sub-user has explicit warehouse_ids restriction, apply it
    if (Array.isArray(account.assigned_warehouses) && account.assigned_warehouses.length > 0 && account.parent_account_id) {
      query._id = { $in: account.assigned_warehouses };
    }

    const warehouses = await EpcWarehouse.find(query).sort({ is_default: -1, warehouse_name: 1 }).lean();
    return res.status(200).json({ success: true, warehouses });
  } catch (err) {
    console.error('get_checkout_eligible_warehouses error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /api/india/v1/shop/checkout/validate-single-state ──────────────────
const validate_single_state_checkout = async (req, res) => {
  try {
    const { account, company, rootAccountId } = await resolveEpcContext(req);
    const { delivery_state_id, warehouse_id, cart_items = [], require_gst = true } = req.body;

    if (!delivery_state_id || !mongoose.Types.ObjectId.isValid(delivery_state_id)) {
      return res.status(400).json({ success: false, message: 'Delivery state is required.' });
    }

    const allowedStates = getUserAuthorizedStateIds(account);
    if (allowedStates && !allowedStates.has(String(delivery_state_id))) {
      return res.status(403).json({
        success: false,
        code: 'STATE_NOT_AUTHORIZED',
        message: 'Your account does not have permission for this delivery state.'
      });
    }

    // Strict Single-State Checkout Rule: ensure all cart items / destinations match delivery_state_id
    const distinctStates = new Set(
      (cart_items || [])
        .map((it) => it.state_id || it.delivery_state_id)
        .filter(Boolean)
        .map(String)
    );
    distinctStates.add(String(delivery_state_id));

    if (distinctStates.size > 1) {
      return res.status(400).json({
        success: false,
        code: 'MULTI_STATE_NOT_ALLOWED',
        separate_checkout_suggested: true,
        message: 'One checkout transaction can contain deliveries for only one state. Please complete separate checkouts per state.'
      });
    }

    if (!warehouse_id || !mongoose.Types.ObjectId.isValid(warehouse_id)) {
      return res.status(400).json({ success: false, message: 'Please select an eligible warehouse in the chosen state.' });
    }

    const wh = await EpcWarehouse.findOne({
      _id: warehouse_id,
      deleted_at: null,
      $or: [{ account_id: rootAccountId }, ...(company?._id ? [{ company_id: company._id }] : [])]
    }).lean();

    if (!wh) {
      return res.status(404).json({ success: false, message: 'Selected warehouse not found.' });
    }
    if (String(wh.state_id) !== String(delivery_state_id)) {
      return res.status(400).json({
        success: false,
        code: 'WAREHOUSE_STATE_MISMATCH',
        message: `Warehouse "${wh.warehouse_name}" belongs to ${wh.state_name}, not the selected delivery state.`
      });
    }
    if (wh.status !== 'active') {
      return res.status(400).json({
        success: false,
        code: 'WAREHOUSE_INACTIVE',
        message: `Warehouse "${wh.warehouse_name}" is currently ${wh.status}.`
      });
    }
    if (require_gst && wh.gst_verification_status !== 'verified') {
      return res.status(400).json({
        success: false,
        code: 'WAREHOUSE_GST_UNVERIFIED',
        message: `Warehouse "${wh.warehouse_name}" is not GST verified (${wh.gst_verification_status}). Unverified warehouses cannot be used for GST checkout.`
      });
    }

    return res.status(200).json({
      success: true,
      requires_epc_admin_approval: Boolean(account.parent_account_id && account.role !== 'admin'),
      snapshot: {
        state_id: wh.state_id,
        state_name: wh.state_name,
        warehouse_id: wh._id,
        warehouse_name: wh.warehouse_name,
        gstin: wh.gstin,
        gst_legal_name: wh.gst_legal_name,
        gst_registered_state: wh.gst_registered_state,
        gst_verification_status: wh.gst_verification_status
      }
    });
  } catch (err) {
    console.error('validate_single_state_checkout error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /api/india/v1/shop/epc/cart-approvals ──────────────────────────────
const submit_cart_for_approval = async (req, res) => {
  try {
    const { account, company, rootAccountId } = await resolveEpcContext(req);
    const { state_id, warehouse_id, cart_snapshot = [], pricing_snapshot = {}, validity_hours = 48 } = req.body;

    if (!state_id || !warehouse_id || !Array.isArray(cart_snapshot) || cart_snapshot.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'State, warehouse, and cart items are required to submit an approval request.'
      });
    }

    const wh = await EpcWarehouse.findOne({
      _id: warehouse_id,
      state_id,
      status: 'active',
      gst_verification_status: 'verified',
      deleted_at: null
    }).lean();

    if (!wh) {
      return res.status(400).json({
        success: false,
        message: 'Selected warehouse must be active, GST-verified, and belong to the selected delivery state.'
      });
    }

    // Prevent duplicate pending approval requests for the same user, state, warehouse & cart items
    const buildCartSignature = (items = []) =>
      (Array.isArray(items) ? items : [])
        .map((it) => {
          const id = String(it.id || it._id || it.kitName || '').trim();
          const qty = Number(it.qty || it.quantity || 1);
          const variant = String(it.variant_id ?? it.variantIndex ?? '').trim();
          const tier = String(it.productTier || it.orderTier || '').trim().toLowerCase();
          return `${id}:${qty}:${variant}:${tier}`;
        })
        .sort()
        .join('|');
    const incomingSig = buildCartSignature(cart_snapshot);
    const existingPendingList = await EpcCartApproval.find({
      parent_epc_id: rootAccountId,
      requested_by_id: account._id,
      state_id: wh.state_id,
      warehouse_id: wh._id,
      status: 'pending',
      deleted_at: null
    }).lean();
    const duplicatePending = existingPendingList.find(
      (doc) => buildCartSignature(doc.cart_snapshot) === incomingSig
    );
    if (duplicatePending) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PENDING_APPROVAL',
        message: 'A pending approval request for this exact cart already exists. Waiting for EPC Admin review.',
        existing_approval: duplicatePending
      });
    }

    const approval = await EpcCartApproval.create({
      company_id: company?._id || account.company_id || null,
      parent_epc_id: rootAccountId,
      requested_by_id: account._id,
      requested_by_name: account.name || account.email,
      state_id: wh.state_id,
      state_name: wh.state_name,
      warehouse_id: wh._id,
      warehouse_name: wh.warehouse_name,
      gst_snapshot: {
        gstin: wh.gstin,
        legal_name: wh.gst_legal_name,
        registered_state: wh.gst_registered_state,
        verification_status: wh.gst_verification_status
      },
      cart_snapshot,
      pricing_snapshot,
      status: 'pending',
      validity_hours: Number(validity_hours) || 48,
      approval_history: [{
        action: 'submitted',
        actor_id: account._id,
        actor_name: account.name || account.email,
        remarks: `Submitted cart for ${wh.state_name} (${wh.warehouse_name})`,
        timestamp: new Date()
      }]
    });

    await EpcNotification.create({
      epc_id: rootAccountId,
      title: `Cart Approval Request (${wh.state_name})`,
      message: `${account.name || 'State User'} submitted a cart for ${wh.warehouse_name} (${wh.state_name}) worth ₹${Number(pricing_snapshot.grand_total || 0).toLocaleString('en-IN')}.`,
      type: 'cart_approval_request',
      category: 'order',
      priority: 'high',
      action_label: 'Review Cart',
      action_path: '/profile?tab=cart_approvals',
      metadata: { approval_id: approval._id, state_id: wh.state_id, warehouse_id: wh._id }
    });

    syncVersion.bump('warehouses');
    syncVersion.bump('epcs');
    syncVersion.bump('notifications');

    return res.status(201).json({
      success: true,
      message: 'Cart submitted to EPC Admin for approval.',
      approval
    });
  } catch (err) {
    console.error('submit_cart_for_approval error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET /api/india/v1/shop/epc/cart-approvals ───────────────────────────────
const get_cart_approvals = async (req, res) => {
  try {
    const { account, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    const { status } = req.query;

    const filter = {
      deleted_at: null,
      parent_epc_id: rootAccountId,
      ...(isEpcAdmin ? {} : { requested_by_id: account._id })
    };
    if (status) filter.status = status;

    const approvals = await EpcCartApproval.find(filter).sort({ created_at: -1 }).lean();
    return res.status(200).json({ success: true, approvals });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /api/india/v1/shop/epc/cart-approvals/:id/review ───────────────────
const review_cart_approval = async (req, res) => {
  try {
    const { account, rootAccountId, isEpcAdmin } = await resolveEpcContext(req);
    if (!isEpcAdmin) {
      return res.status(403).json({ success: false, message: 'Only EPC Admin can approve or reject cart requests.' });
    }

    const { decision, remarks = '', validity_hours } = req.body;
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Decision must be approved or rejected.' });
    }
    if (decision === 'rejected' && !String(remarks).trim()) {
      return res.status(400).json({ success: false, message: 'Remarks are required when rejecting a cart request.' });
    }

    const approval = await EpcCartApproval.findOne({
      _id: req.params.id,
      parent_epc_id: rootAccountId,
      deleted_at: null
    });
    if (!approval) return res.status(404).json({ success: false, message: 'Approval request not found.' });
    if (approval.status === 'converted' || approval.converted_order_id) {
      return res.status(409).json({
        success: false,
        code: 'APPROVAL_ALREADY_PAID',
        message: formatApprovalPaidMessage(approval)
      });
    }

    const shopSettings = await SolarShopSettings.findOne().select('epc_cart_approval_validity_hours').lean().catch(() => null);
    const defaultValidityHours = Number(shopSettings?.epc_cart_approval_validity_hours || 48);
    const hours = Number(validity_hours || approval.validity_hours || defaultValidityHours);
    approval.status = decision;
    approval.admin_remarks = String(remarks).trim();
    approval.reviewed_by_id = account._id;
    approval.reviewed_by_name = account.name || account.email;
    approval.reviewed_at = new Date();
    if (decision === 'approved') {
      approval.validity_hours = hours;
      approval.expires_at = new Date(Date.now() + hours * 3600 * 1000);
    }
    approval.approval_history.push({
      action: decision,
      actor_id: account._id,
      actor_name: account.name || account.email,
      remarks: approval.admin_remarks || `Marked ${decision}`,
      timestamp: new Date()
    });
    await approval.save();

    await EpcNotification.create({
      epc_id: approval.requested_by_id,
      title: `Cart Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
      message: decision === 'approved'
        ? `Your cart for ${approval.warehouse_name} (${approval.state_name}) was approved. Proceed to payment within ${hours}h.`
        : `Your cart for ${approval.warehouse_name} was rejected: ${approval.admin_remarks}`,
      type: 'cart_approval_decision',
      category: 'order',
      priority: 'high',
      action_label: decision === 'approved' ? 'Proceed to Payment' : 'View Cart',
      action_path: decision === 'approved' ? `/checkout?approval_id=${approval._id}` : '/cart',
      metadata: { approval_id: approval._id, decision }
    });

    syncVersion.bump('epcs');
    syncVersion.bump('orders');
    syncVersion.bump('notifications');
    syncVersion.bump('warehouses');

    return res.status(200).json({ success: true, approval });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /api/india/v1/shop/epc/cart-approvals/:id/revalidate ───────────────
const revalidate_approval_for_payment = async (req, res) => {
  try {
    const { rootAccountId } = await resolveEpcContext(req);
    const approval = await EpcCartApproval.findOne({
      _id: req.params.id,
      parent_epc_id: rootAccountId,
      deleted_at: null
    });
    if (!approval) return res.status(404).json({ success: false, message: 'Approval not found.' });

    if (approval.status === 'converted' || approval.converted_order_id) {
      return res.status(409).json({
        success: false,
        code: 'APPROVAL_ALREADY_PAID',
        converted_by_role: approval.converted_by_role || '',
        converted_by_name: approval.converted_by_name || '',
        converted_order_number: approval.converted_order_number || '',
        converted_at: approval.converted_at || null,
        message: formatApprovalPaidMessage(approval)
      });
    }
    if (approval.status !== 'approved') {
      return res.status(400).json({ success: false, message: `Approval is ${approval.status}, cannot proceed to payment.` });
    }
    if (approval.expires_at && new Date(approval.expires_at) < new Date()) {
      approval.status = 'expired';
      approval.approval_history.push({ action: 'expired', actor_name: 'System', remarks: 'Approval validity expired before payment.', timestamp: new Date() });
      await approval.save();
      return res.status(400).json({ success: false, code: 'APPROVAL_EXPIRED', message: 'Cart approval validity has expired. Please re-submit for approval.' });
    }

    const wh = await EpcWarehouse.findOne({ _id: approval.warehouse_id, status: 'active', gst_verification_status: 'verified', deleted_at: null }).lean();
    if (!wh) {
      return res.status(400).json({ success: false, message: 'Warehouse is no longer active or GST verified.' });
    }

    return res.status(200).json({ success: true, approval, warehouse: wh });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── ADMIN: List & Verify EPC Warehouses ─────────────────────────────────────
const admin_list_epc_warehouses = async (req, res) => {
  try {
    const { gst_status, state_id } = req.query;
    const filter = { deleted_at: null };
    if (gst_status) filter.gst_verification_status = gst_status;
    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) filter.state_id = new mongoose.Types.ObjectId(state_id);

    const warehouses = await EpcWarehouse.find(filter)
      .populate('account_id', 'name email company_name whatsapp')
      .sort({ created_at: -1 })
      .lean();
    return res.status(200).json({ success: true, warehouses });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

const admin_verify_epc_warehouse = async (req, res) => {
  try {
    const { decision, gst_legal_name = '', gst_registered_state = '', remarks = '' } = req.body;
    if (!['verified', 'rejected', 'correction_requested'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Invalid verification decision.' });
    }

    const wh = await EpcWarehouse.findOne({ _id: req.params.id, deleted_at: null });
    if (!wh) return res.status(404).json({ success: false, message: 'Warehouse not found.' });

    wh.gst_verification_status = decision;
    wh.gst_legal_name = gst_legal_name.trim() || wh.gst_legal_name;
    wh.gst_registered_state = gst_registered_state.trim() || wh.gst_registered_state || wh.state_name;
    wh.gst_verification_remarks = String(remarks).trim();
    wh.status = decision === 'verified' ? 'active' : 'pending_approval';
    wh.gst_verification_history.push({
      status: decision,
      gstin_snapshot: wh.gstin,
      legal_name: wh.gst_legal_name,
      registered_state: wh.gst_registered_state,
      remarks: wh.gst_verification_remarks,
      verified_by: req.user?.name || req.user?.email || 'SolarKits Admin',
      verified_at: new Date()
    });
    await wh.save();
    syncVersion.bump(['warehouses', 'epcs', 'kyc', 'notifications', 'accounts']);

    return res.status(200).json({ success: true, warehouse: wh });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

function formatApprovalPaidMessage(approval) {
  const actorLabel = approval?.converted_by_role === 'epc_admin' ? 'EPC Admin' : 'Staff';
  const actorName = approval?.converted_by_name ? ` (${approval.converted_by_name})` : '';
  const orderText = approval?.converted_order_number ? ` • Order #${approval.converted_order_number}` : '';
  return `Checkout & payment already completed by ${actorLabel}${actorName}${orderText}.`;
}

async function markCartApprovalConverted({ approvalId, callerAccount, orderId = null, orderNumber = '' }) {
  if (!approvalId || !mongoose.Types.ObjectId.isValid(String(approvalId)) || !callerAccount) return null;

  const isSubUser = Boolean(callerAccount.parent_account_id);
  const rootAccountId = isSubUser ? callerAccount.parent_account_id : callerAccount._id;
  const isEpcAdmin = !isSubUser || callerAccount.role === 'admin' || callerAccount.role === 'owner';
  const actorRole = isEpcAdmin ? 'epc_admin' : 'staff';
  const actorName = callerAccount.name || callerAccount.email || (isEpcAdmin ? 'EPC Admin' : 'Staff');
  const orderNo = String(orderNumber || '').trim();
  const now = new Date();

  const updated = await EpcCartApproval.findOneAndUpdate(
    {
      _id: approvalId,
      parent_epc_id: rootAccountId,
      status: 'approved',
      deleted_at: null
    },
    {
      $set: {
        status: 'converted',
        converted_order_id: orderId || null,
        converted_order_number: orderNo,
        converted_by_id: callerAccount._id,
        converted_by_name: actorName,
        converted_by_role: actorRole,
        converted_at: now
      },
      $push: {
        approval_history: {
          action: 'converted',
          actor_id: callerAccount._id,
          actor_name: actorName,
          remarks: `Checkout & payment completed by ${isEpcAdmin ? 'EPC Admin' : 'Staff'} (${actorName})${orderNo ? ` — Order #${orderNo}` : ''}`,
          timestamp: now
        }
      }
    },
    { new: true }
  );

  if (!updated) return null;

  try {
    if (isEpcAdmin) {
      if (updated.requested_by_id && String(updated.requested_by_id) !== String(callerAccount._id)) {
        await EpcNotification.create({
          epc_id: updated.requested_by_id,
          title: `Payment Completed by EPC Admin`,
          message: `EPC Admin (${actorName}) completed checkout & payment for your approved cart (${updated.warehouse_name}, ${updated.state_name})${orderNo ? ` • Order #${orderNo}` : ''}.`,
          type: 'cart_approval_paid',
          category: 'order',
          priority: 'high',
          action_label: 'View Approvals',
          action_path: '/profile?tab=cart_approvals',
          metadata: { approval_id: updated._id, order_id: orderId || null, order_number: orderNo, paid_by_role: 'epc_admin' }
        });
      }
    } else {
      await EpcNotification.create({
        epc_id: rootAccountId,
        title: `Staff Completed Checkout & Payment`,
        message: `${actorName} completed checkout & payment for ${updated.warehouse_name} (${updated.state_name})${orderNo ? ` • Order #${orderNo}` : ''}.`,
        type: 'cart_approval_paid',
        category: 'order',
        priority: 'high',
        action_label: 'View Approvals',
        action_path: '/profile?tab=cart_approvals',
        metadata: { approval_id: updated._id, order_id: orderId || null, order_number: orderNo, paid_by_role: 'staff' }
      });
    }
  } catch (notifErr) {
    console.warn('markCartApprovalConverted notification warning:', notifErr.message);
  }

  syncVersion.bump('epcs');
  syncVersion.bump('orders');
  syncVersion.bump('notifications');
  syncVersion.bump('warehouses');

  return updated;
}

module.exports = {
  get_epc_warehouses,
  add_epc_warehouse,
  update_epc_warehouse,
  set_default_epc_warehouse,
  delete_epc_warehouse,
  get_checkout_eligible_warehouses,
  validate_single_state_checkout,
  submit_cart_for_approval,
  get_cart_approvals,
  review_cart_approval,
  revalidate_approval_for_payment,
  formatApprovalPaidMessage,
  markCartApprovalConverted,
  admin_list_epc_warehouses,
  admin_verify_epc_warehouse
};
