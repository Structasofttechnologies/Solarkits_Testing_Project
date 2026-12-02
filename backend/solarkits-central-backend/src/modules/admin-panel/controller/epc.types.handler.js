/**
 * epc.types.handler.js
 *
 * Admin controller for EPC Classification Types master management.
 * Defines and tracks EPC types (e.g. Government Contractor, Tender Bidder, New EPC, Experienced EPC).
 */

const mongoose = require('mongoose');
const { EpcType, EpcAccount, EpcSignupRequest, EPCLead, EpcOrder } = require('../models/india_solarshop_db');

const slugify = (str) =>
  (str || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

const buildEpcTypeResolver = (types = []) => {
  const byId = new Map();
  const byCode = new Map();
  const byName = new Map();

  types.forEach((t) => {
    const idStr = String(t._id);
    byId.set(idStr, t);
    if (t.code) byCode.set(slugify(t.code), t);
    if (t.name) {
      byName.set(t.name.trim().toLowerCase(), t);
      byName.set(slugify(t.name), t);
    }
  });

  const matchExplicit = (typeId, typeName, typeCode) => {
    if (typeId && byId.has(String(typeId))) {
      return byId.get(String(typeId));
    }
    const cleanCode = typeCode ? String(typeCode).trim() : '';
    if (cleanCode) {
      const codeSlug = slugify(cleanCode);
      if (byCode.has(codeSlug)) return byCode.get(codeSlug);
      if (byName.has(codeSlug)) return byName.get(codeSlug);
    }
    const cleanName = typeName ? String(typeName).trim() : '';
    if (cleanName) {
      const lower = cleanName.toLowerCase();
      const slug = slugify(cleanName);
      if (byName.has(lower)) return byName.get(lower);
      if (byName.has(slug)) return byName.get(slug);
      if (byCode.has(slug)) return byCode.get(slug);
      // Legacy default 'New EPC' maps to 'Registered EPC' when 'New EPC' type is absent
      if (slug === 'new_epc') {
        return byCode.get('registered_epc') || byName.get('registered_epc') || null;
      }
    }
    return null;
  };

  const deriveAccountFallback = (acc, buyerAccountIds = new Set()) => {
    if (buyerAccountIds.has(String(acc._id))) {
      const buyerType = byCode.get('buyer') || byName.get('buyer_epc');
      if (buyerType) return buyerType;
    }
    const isVerified = Boolean(
      acc.is_gstin_active ||
      ['verified_automatic', 'verified_admin'].includes(acc.gst_verification_status) ||
      (acc.status === 'approved' && acc.gstin && String(acc.gstin).trim().length >= 10 && acc.gstin !== 'Pending')
    );
    if (isVerified) {
      const verifiedType = byCode.get('verified_epc') || byName.get('verified_epc');
      if (verifiedType) return verifiedType;
    }
    return byCode.get('registered_epc') || byName.get('registered_epc') || null;
  };

  return { matchExplicit, deriveAccountFallback };
};

// ─── 1. LIST EPC TYPES (Admin View with Live Usage Counts) ────────────────────
const list_epc_types = async (req, res) => {
  try {
    const { state_id, district_id, reseller_id } = req.query;

    // Resolve state/district names for multi-field geographic matching
    let stateDoc = null;
    let districtDoc = null;
    try {
      if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
        stateDoc = await mongoose.model('geolocation_level_1').findById(state_id).lean();
      }
      if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
        districtDoc = await mongoose.model('geolocation_level_2').findById(district_id).lean();
      }
    } catch (_) {}

    // Build geo conditions for EpcAccount
    const acctGeoConditions = [];
    if (state_id) {
      const sRegex = stateDoc?.name ? new RegExp(`^${stateDoc.name.trim()}$`, 'i') : null;
      const sConds = [
        { states: state_id },
        ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ states: new mongoose.Types.ObjectId(state_id) }] : []),
        ...(sRegex ? [{ state_name: sRegex }] : []),
      ];
      acctGeoConditions.push({ $or: sConds });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${districtDoc.name.trim()}$`, 'i') : null;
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
      const sRegex = stateDoc?.name ? new RegExp(`^${stateDoc.name.trim()}$`, 'i') : null;
      const sConds = [
        { state_id: state_id },
        ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ state_id: new mongoose.Types.ObjectId(state_id) }] : []),
        ...(sRegex ? [{ state_name: sRegex }] : []),
      ];
      leadGeoConditions.push({ $or: sConds });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${districtDoc.name.trim()}$`, 'i') : null;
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
      const sRegex = stateDoc?.name ? new RegExp(`^${stateDoc.name.trim()}$`, 'i') : null;
      reqGeoConditions.push({
        $or: [
          { state_id: state_id },
          ...(mongoose.Types.ObjectId.isValid(state_id) ? [{ state_id: new mongoose.Types.ObjectId(state_id) }] : []),
          ...(sRegex ? [{ state_name: sRegex }] : []),
        ],
      });
    }
    if (district_id) {
      const dRegex = districtDoc?.name ? new RegExp(`^${districtDoc.name.trim()}$`, 'i') : null;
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
          ...(mongoose.Types.ObjectId.isValid(reseller_id) ? [{ reseller_id: new mongoose.Types.ObjectId(reseller_id) }] : []),
        ],
      });
    }

    const types = await EpcType.find({ deleted_at: null })
      .sort({ display_order: 1, created_at: 1 })
      .lean();

    const totalAcctQuery = {
      deleted_at: null,
      is_archived: { $ne: true },
      ...(acctGeoConditions.length > 0 ? { $and: acctGeoConditions } : {}),
    };

    const totalLeadQuery = {
      deleted_at: null,
      ...(leadGeoConditions.length > 0 ? { $and: leadGeoConditions } : {}),
    };

    const totalReqQuery = {
      deleted_at: null,
      ...(reqGeoConditions.length > 0 ? { $and: reqGeoConditions } : {}),
    };

    const [accounts, leads, requests, buyerOrderEpcIds] = await Promise.all([
      EpcAccount.find(
        totalAcctQuery,
        '_id epc_type epc_type_id status is_active gstin is_gstin_active gst_verification_status'
      ).lean(),
      EPCLead.find(
        totalLeadQuery,
        '_id epc_type epc_type_code epc_type_id onboarded_epc_account_id'
      ).lean(),
      EpcSignupRequest.find(
        totalReqQuery,
        '_id account_id epc_type epc_type_id status'
      ).lean(),
      EpcOrder.distinct('epc_id', { order_status: { $ne: 'cancelled' }, deleted_at: null }).catch(() => []),
    ]);

    const buyerAccountIds = new Set((buyerOrderEpcIds || []).map((id) => String(id)));
    const { matchExplicit, deriveAccountFallback } = buildEpcTypeResolver(types);

    // Index signup requests by account_id so accounts inherit explicit type from their request
    const reqByAccountId = new Map();
    requests.forEach((r) => {
      if (r.account_id) {
        const key = String(r.account_id);
        const existing = reqByAccountId.get(key);
        if (!existing || (r.epc_type || r.epc_type_id)) {
          reqByAccountId.set(key, r);
        }
      }
    });

    const acctCounts = {};
    const activeAcctCounts = {};
    const reqCounts = {};
    const leadCounts = {};
    const resolvedAccountTypeById = new Map();
    let totalClassifiedAccounts = 0;
    let totalClassifiedLeads = 0;

    accounts.forEach((acc) => {
      let matched = matchExplicit(acc.epc_type_id, acc.epc_type, null);
      if (!matched) {
        const linkedReq = reqByAccountId.get(String(acc._id));
        if (linkedReq) {
          matched = matchExplicit(linkedReq.epc_type_id, linkedReq.epc_type, null);
        }
      }
      if (!matched) {
        matched = deriveAccountFallback(acc, buyerAccountIds);
      }

      if (matched) {
        const typeId = String(matched._id);
        resolvedAccountTypeById.set(String(acc._id), matched);
        acctCounts[typeId] = (acctCounts[typeId] || 0) + 1;
        if (acc.status === 'approved' && acc.is_active !== false) {
          activeAcctCounts[typeId] = (activeAcctCounts[typeId] || 0) + 1;
        }
        totalClassifiedAccounts += 1;
      }
    });

    requests.forEach((r) => {
      let matched = matchExplicit(r.epc_type_id, r.epc_type, null);
      if (!matched && r.account_id) {
        matched = resolvedAccountTypeById.get(String(r.account_id)) || null;
      }
      if (matched) {
        const typeId = String(matched._id);
        reqCounts[typeId] = (reqCounts[typeId] || 0) + 1;
      }
    });

    leads.forEach((l) => {
      let matched = matchExplicit(l.epc_type_id, l.epc_type, l.epc_type_code);
      if (!matched && l.onboarded_epc_account_id) {
        matched = resolvedAccountTypeById.get(String(l.onboarded_epc_account_id)) || null;
      }
      if (matched) {
        const typeId = String(matched._id);
        leadCounts[typeId] = (leadCounts[typeId] || 0) + 1;
        totalClassifiedLeads += 1;
      }
    });

    const enrichedTypes = types.map((t) => {
      const tid = String(t._id);
      const accountsCount = acctCounts[tid] || 0;
      const activeAccountsCount = activeAcctCounts[tid] || 0;
      const requestsCount = reqCounts[tid] || 0;
      const leadsCount = leadCounts[tid] || 0;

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
        active_accounts_count: activeAccountsCount,
        requests_count: requestsCount,
        leads_count: leadsCount,
        total_associated_epcs: accountsCount + requestsCount,
        created_at: t.created_at,
        updated_at: t.updated_at,
      };
    });

    const totalAccounts = accounts.length;
    const totalLeads = leads.length;

    return res.json({
      status: 'success',
      data: enrichedTypes,
      summary: {
        total_types: enrichedTypes.length,
        active_types: enrichedTypes.filter((t) => t.is_active).length,
        total_accounts: totalAccounts,
        total_leads: totalLeads,
        total_requests: requests.length,
        total_classified_epcs: totalClassifiedAccounts,
        total_unclassified_epcs: Math.max(0, totalAccounts - totalClassifiedAccounts),
        total_classified_leads: totalClassifiedLeads,
        total_unclassified_leads: Math.max(0, totalLeads - totalClassifiedLeads),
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
  add_epc_type,
  update_epc_type,
  toggle_epc_type_status,
  delete_epc_type,
};

