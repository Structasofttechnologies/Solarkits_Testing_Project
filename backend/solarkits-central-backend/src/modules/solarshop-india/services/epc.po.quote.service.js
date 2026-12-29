'use strict';

const mongoose = require('mongoose');
const {
  EpcPoQuoteRequest,
  EpcPoTokenTransaction,
  EpcPoQuoteAuditLog,
  EpcAccount,
  WarehouseComboKit,
  ResellerPlanSubscription,
  FranchiseePlanPoSetting,
  PoSetting,
  FpoOrder,
  GovtTenderKit,
} = require('../../admin-panel/models/india_solarshop_db');
const { sendAdminNotification } = require('../../admin-panel/services/admin.notification.service');
const poWarehouseLockSvc = require('../../admin-panel/services/poWarehouseLock.service');

const LOCKED_AFTER_PAYMENT_STATUSES = [
  'PAYMENT_SUBMITTED',
  'PAYMENT_UNDER_VERIFICATION',
  'TOKEN_RECEIVED',
  'PO_INITIATED',
];

async function generateRequestId() {
  const year = new Date().getFullYear();
  const prefix = `SK-PO-${year}-`;
  const latest = await EpcPoQuoteRequest.findOne({ request_id: new RegExp(`^${prefix}`) })
    .sort({ created_at: -1 })
    .select('request_id')
    .lean();
  let seq = 1;
  if (latest?.request_id) {
    const tail = parseInt(String(latest.request_id).replace(prefix, ''), 10);
    if (!Number.isNaN(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

async function generateFpoNumber() {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `FPO-${ym}-`;
  const latest = await FpoOrder.findOne({ po_number: new RegExp(`^${prefix}`) })
    .sort({ created_at: -1 })
    .select('po_number')
    .lean();
  let seq = 1;
  if (latest?.po_number) {
    const tail = parseInt(String(latest.po_number).replace(prefix, ''), 10);
    if (!Number.isNaN(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

async function logAudit({ quote_request_id, action, from_status = null, to_status = null, actor = {}, note = null, metadata = {} }) {
  try {
    await EpcPoQuoteAuditLog.create({
      quote_request_id,
      action,
      from_status,
      to_status,
      actor_id: actor.id || null,
      actor_role: actor.role || 'system',
      actor_name: actor.name || null,
      note,
      metadata,
    });
  } catch (err) {
    console.warn('[epc.po.quote.service] Audit log warning:', err.message);
  }
}

/**
 * Preview live PO terms from active ResellerPlanSubscription -> FranchiseePlanPoSetting -> PoSetting.
 * Never returns static fallback numbers if DB rules exist; returns null/undefined when unconfigured.
 */
async function previewPoTerms({ kit_id, quantity, franchisee_id, state_id }) {
  const kit = kit_id && mongoose.Types.ObjectId.isValid(kit_id)
    ? await WarehouseComboKit.findOne({ _id: kit_id, deleted_at: null }).lean()
    : null;

  let planPoSetting = null;
  if (franchisee_id && mongoose.Types.ObjectId.isValid(franchisee_id)) {
    const sub = await ResellerPlanSubscription.findOne({
      reseller_id: franchisee_id,
      status: { $in: ['active', 'ACTIVE'] },
      deleted_at: null,
    })
      .sort({ created_at: -1 })
      .lean();
    if (sub?.plan_id) {
      planPoSetting = await FranchiseePlanPoSetting.findOne({
        plan_id: sub.plan_id,
        deleted_at: null,
      }).lean();
    }
  }
  if (!planPoSetting) {
    planPoSetting = await FranchiseePlanPoSetting.findOne({
      po_enabled: true,
      deleted_at: null,
    })
      .sort({ updated_at: -1 })
      .lean();
  }

  const poSettingFilter = { is_active: true, deleted_at: null };
  if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
    poSettingFilter.state_id = state_id;
  }
  const poSetting = await PoSetting.findOne(poSettingFilter).sort({ created_at: -1 }).lean();

  return {
    kit: kit
      ? {
          id: kit._id,
          name: kit.kit_name || kit.name || null,
          capacity_kw: kit.capacity_kw || kit.total_kw || null,
        }
      : null,
    quantity: quantity ? Number(quantity) : null,
    po_enabled: planPoSetting?.po_enabled ?? true,
    min_po_quantity: planPoSetting?.min_po_quantity ?? poSetting?.order_size ?? null,
    max_po_quantity: planPoSetting?.max_po_quantity ?? null,
    po_lock_days: planPoSetting?.po_lock_days ?? planPoSetting?.po_validity_days ?? poSetting?.po_validity_days ?? null,
    po_validity_days: planPoSetting?.po_validity_days ?? poSetting?.po_validity_days ?? null,
    token_booking_enabled: planPoSetting?.token_booking_enabled ?? true,
    token_type: planPoSetting?.token_type || null,
    token_value: planPoSetting?.token_value ?? null,
    token_settlement_rule: poSetting?.token_settlement_rule || 'PRO_RATA',
    penalty_type: poSetting?.penalty_type || null,
    penalty_rate: poSetting?.penalty_rate ?? null,
    contract_terms: planPoSetting?.contract_settings || null,
  };
}

/**
 * Fetch active Government Tender / Scheme names from govt_tender_kits for PO Quote dropdown.
 * Strictly scoped to the selected state AND matching combo_kit_id or exact capacity (kW).
 * Never falls back to unrelated kW tenders in the same state.
 */
function parseKwValue(value, fallbackText = '') {
  const num = Number(value);
  if (Number.isFinite(num) && num > 0) return num;
  if (fallbackText) {
    const match = String(fallbackText).match(/(\d+(?:\.\d+)?)\s*k\s*\.?\s*w/i);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

async function listGovtTenderSchemes({ state_id, combo_kit_id, capacity_kw } = {}) {
  // Strictly scope govt tenders to the EPC/storefront's selected state
  if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
    return [];
  }

  const hasValidKitId = Boolean(combo_kit_id && mongoose.Types.ObjectId.isValid(combo_kit_id));
  let targetKw = parseKwValue(capacity_kw);

  if (hasValidKitId && targetKw <= 0) {
    const selectedKit = await WarehouseComboKit.findById(combo_kit_id)
      .select('capacity capacity_kw total_kw name kit_name')
      .lean();
    if (selectedKit) {
      targetKw = parseKwValue(
        selectedKit.capacity ?? selectedKit.capacity_kw ?? selectedKit.total_kw,
        selectedKit.name || selectedKit.kit_name || ''
      );
    }
  }

  // Never dump all state tenders when neither kit ID nor kW capacity is known
  if (!hasValidKitId && targetKw <= 0) {
    return [];
  }

  const docs = await GovtTenderKit.find({
    state_id: new mongoose.Types.ObjectId(state_id),
    is_active: true,
    deleted_at: null,
  })
    .populate({
      path: 'combo_kit_id',
      model: WarehouseComboKit,
      select: 'name kit_name capacity capacity_kw total_kw',
    })
    .sort({ priority: 1, created_at: -1 })
    .select('display_name display_tag secondary_tag state_id state_name combo_kit_id tagline')
    .lean();

  const seen = new Set();
  const schemes = [];
  const requestedKitIdStr = hasValidKitId ? String(combo_kit_id) : null;

  for (const d of docs) {
    const kitDoc = d.combo_kit_id && typeof d.combo_kit_id === 'object' ? d.combo_kit_id : null;
    const tenderKitIdStr = kitDoc?._id ? String(kitDoc._id) : (d.combo_kit_id ? String(d.combo_kit_id) : null);
    const tenderKw = parseKwValue(
      kitDoc?.capacity ?? kitDoc?.capacity_kw ?? kitDoc?.total_kw,
      `${d.display_name || ''} ${kitDoc?.name || kitDoc?.kit_name || ''}`
    );

    const matchesExactKit = Boolean(requestedKitIdStr && tenderKitIdStr && tenderKitIdStr === requestedKitIdStr);
    const matchesExactKw = Boolean(targetKw > 0 && tenderKw > 0 && Math.abs(tenderKw - targetKw) < 0.001);

    // Strictly exclude tenders belonging to a different kW / unrelated kit
    if (!matchesExactKit && !matchesExactKw) continue;

    const label = String(d.display_name || d.display_tag || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    schemes.push({
      id: d._id,
      name: label,
      display_tag: d.display_tag || 'Govt. Tender',
      state_name: d.state_name || null,
      combo_kit_id: tenderKitIdStr,
      capacity_kw: tenderKw || null,
    });
  }
  return schemes;
}

async function submitPoQuoteRequest({ payload, actor }) {
  const {
    combo_kit_id,
    expected_quantity,
    epc_id,
    franchisee_id,
    company_name,
    contact_person,
    mobile,
    email,
    gstin,
    project_name,
    project_location,
    tender_reference,
    expected_procurement_date,
    required_delivery_timeline,
    additional_requirements,
  } = payload;

  if (!combo_kit_id || !mongoose.Types.ObjectId.isValid(combo_kit_id)) {
    throw Object.assign(new Error('Valid combo_kit_id is required'), { statusCode: 400 });
  }
  const qty = Number(expected_quantity);
  if (!qty || qty < 1) {
    throw Object.assign(new Error('Expected quantity must be at least 1'), { statusCode: 400 });
  }

  const kit = await WarehouseComboKit.findOne({ _id: combo_kit_id, deleted_at: null }).lean();
  if (!kit) {
    throw Object.assign(new Error('Combo kit not found'), { statusCode: 404 });
  }

  let source_channel = 'epc_store';
  let resolvedEpcId = epc_id || null;
  let resolvedFranchiseeId = franchisee_id || null;
  let resolvedBdeId = null;

  if (actor.role === 'bde') {
    source_channel = 'bde_portal';
    resolvedBdeId = actor.id;
  } else if (actor.role === 'franchisee') {
    source_channel = 'franchisee_portal';
    resolvedFranchiseeId = actor.id;
  } else {
    source_channel = 'epc_store';
    resolvedEpcId = actor.id || resolvedEpcId;
  }

  let epcDoc = null;
  if (resolvedEpcId && mongoose.Types.ObjectId.isValid(resolvedEpcId)) {
    epcDoc = await EpcAccount.findById(resolvedEpcId)
      .populate('company_id', 'company_name name')
      .populate('states', 'name')
      .populate('districts', 'name')
      .lean();
  } else if (email) {
    epcDoc = await EpcAccount.findOne({ email: String(email).trim().toLowerCase(), deleted_at: null })
      .populate('company_id', 'company_name name')
      .populate('states', 'name')
      .populate('districts', 'name')
      .lean();
    if (epcDoc) resolvedEpcId = epcDoc._id;
  }

  const resolvedCompanyName =
    company_name ||
    epcDoc?.gstin_trade_name ||
    epcDoc?.gstin_legal_name ||
    epcDoc?.company_id?.company_name ||
    epcDoc?.company_id?.name ||
    epcDoc?.company_name ||
    epcDoc?.name ||
    null;
  const resolvedContactPerson = contact_person || epcDoc?.name || null;
  const resolvedMobile = mobile || epcDoc?.whatsapp || epcDoc?.registered_whatsapp || null;
  const resolvedEmail = email || epcDoc?.email || null;

  // Plan B v2: Shared Quote-Time Delivery Warehouse & Cross-State Resolution (Universal EPC + BDE + Franchisee)
  const deliveryCtx = await poWarehouseLockSvc.resolveAndBuildQuoteDeliveryContext({
    epc_id: resolvedEpcId,
    requested_warehouse_id: payload.warehouse_id || payload.delivery_location?.warehouse_id || null,
    delivery_location: payload.delivery_location || {
      warehouse_id: payload.warehouse_id || null,
      state_id: project_location?.state_id || null,
      state_name: project_location?.state_name || null,
      district_id: project_location?.district_id || null,
      district_name: project_location?.district_name || null,
      city: project_location?.city || null,
      pincode: project_location?.pincode || null,
      address: payload.address || null,
      contact_person: resolvedContactPerson,
      contact_phone: resolvedMobile,
      site_type: payload.site_type || 'project_site',
      map_link: payload.map_link || null,
      delivery_instructions: payload.delivery_instructions || null,
    },
    project_location: project_location || {},
    actor,
  });

  const resolvedLocation = {
    state_id: deliveryCtx.project_location?.state_id || epcDoc?.states?.[0]?._id || null,
    state_name: deliveryCtx.project_location?.state_name || epcDoc?.state_name || epcDoc?.states?.[0]?.name || null,
    district_id: deliveryCtx.project_location?.district_id || epcDoc?.districts?.[0]?._id || null,
    district_name: deliveryCtx.project_location?.district_name || epcDoc?.district_name || epcDoc?.districts?.[0]?.name || null,
    city: deliveryCtx.project_location?.city || null,
    pincode: deliveryCtx.project_location?.pincode || epcDoc?.pincode || null,
  };

  const request_id = await generateRequestId();
  const doc = await EpcPoQuoteRequest.create({
    request_id,
    source_channel,
    epc_id: resolvedEpcId,
    franchisee_id: resolvedFranchiseeId,
    bde_id: resolvedBdeId,
    combo_kit_id,
    kit_name: kit.kit_name || kit.name || 'Solar Combo Kit',
    kit_kw: kit.capacity || kit.capacity_kw || kit.total_kw || null,
    company_name: resolvedCompanyName,
    contact_person: resolvedContactPerson,
    mobile: resolvedMobile,
    email: resolvedEmail,
    gstin: gstin || epcDoc?.gstin || null,
    expected_quantity: qty,
    project_name: project_name || null,
    project_location: resolvedLocation,
    delivery_location: deliveryCtx.delivery_location,
    epc_profile_gst_state_snapshot: deliveryCtx.epc_profile_gst_state_snapshot,
    is_cross_state_delivery: deliveryCtx.is_cross_state_delivery,
    acted_by_type: deliveryCtx.acted_by_type,
    acted_by_id: deliveryCtx.acted_by_id,
    acted_by_name: deliveryCtx.acted_by_name,
    on_behalf_of_epc_id: deliveryCtx.on_behalf_of_epc_id,
    tender_reference: tender_reference || null,
    expected_procurement_date: expected_procurement_date ? new Date(expected_procurement_date) : null,
    required_delivery_timeline: required_delivery_timeline || null,
    additional_requirements: additional_requirements || null,
    status: 'REQUESTED',
    created_by: actor.id || null,
    created_by_role: actor.role || 'epc',
  });

  await logAudit({
    quote_request_id: doc._id,
    action: 'REQUEST_CREATED',
    to_status: 'REQUESTED',
    actor,
    note: `PO Quote requested via ${source_channel} for ${qty} kits`,
  });

  try {
    await sendAdminNotification({
      title: `New Bulk PO Quote Request (${request_id})`,
      message: `${doc.company_name || doc.email || 'EPC'} requested a PO quote for ${qty} x ${doc.kit_name}.`,
      category: 'epc',
      priority: 'high',
      action_url: '/admin-panel/solar-shop/quote-settings/po-quotes',
      metadata: {
        quote_request_id: doc._id,
        request_id,
        source_channel,
      },
    });
  } catch (err) {
    console.warn('[submitPoQuoteRequest] Admin notification warning:', err.message);
  }

  return doc;
}

async function listPoQuoteRequests({ filter = {}, page = 1, limit = 20 }) {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const query = { deleted_at: null, ...filter };

  const [total, items, channelCounts] = await Promise.all([
    EpcPoQuoteRequest.countDocuments(query),
    EpcPoQuoteRequest.find(query)
      .populate('epc_id', 'name email whatsapp gstin state_name states')
      .populate('franchisee_id', 'company_name name email mobile')
      .populate('bde_id', 'name full_name email mobile')
      .populate('combo_kit_id', 'kit_name name capacity_kw total_kw')
      .sort({ created_at: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    EpcPoQuoteRequest.aggregate([
      { $match: { deleted_at: null } },
      { $group: { _id: '$source_channel', count: { $sum: 1 } } },
    ]),
  ]);

  const countsByChannel = { epc_store: 0, bde_portal: 0, franchisee_portal: 0 };
  for (const row of channelCounts) {
    if (row._id) countsByChannel[row._id] = row.count;
  }

  return {
    items,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      pages: Math.ceil(total / safeLimit),
    },
    channel_counts: countsByChannel,
  };
}

async function getPoQuoteRequestById({ id }) {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    throw Object.assign(new Error('Valid PO quote request ID is required'), { statusCode: 400 });
  }
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null })
    .populate('epc_id', 'name email whatsapp gstin state_name states')
    .populate('franchisee_id', 'company_name name email mobile')
    .populate('bde_id', 'name full_name email mobile')
    .populate('combo_kit_id', 'kit_name name capacity_kw total_kw')
    .lean();
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }

  const [transactions, auditLogs] = await Promise.all([
    EpcPoTokenTransaction.find({ quote_request_id: doc._id, deleted_at: null }).sort({ created_at: -1 }).lean(),
    EpcPoQuoteAuditLog.find({ quote_request_id: doc._id }).sort({ created_at: -1 }).lean(),
  ]);

  return { ...doc, transactions, audit_logs: auditLogs };
}

async function adminConfigureAndShareQuote({ id, payload, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }

  if (LOCKED_AFTER_PAYMENT_STATUSES.includes(doc.status)) {
    throw Object.assign(
      new Error(`Cannot modify or re-approve quote while status is ${doc.status}. Verify or reject the submitted token payment instead.`),
      { statusCode: 400 }
    );
  }

  const qty = Number(payload.approved_quantity ?? doc.expected_quantity);
  const unitPricePaise = Math.round(Number(payload.special_po_kit_price_paise ?? (Number(payload.special_po_kit_price || 0) * 100)));
  const gstRate = Number(payload.gst_rate ?? doc.commercial?.gst_rate ?? 5);
  const otherChargesPaise = Math.round(Number(payload.other_charges_paise ?? (Number(payload.other_charges || 0) * 100)));
  const lockDays = Number(payload.price_lock_validity_days ?? doc.commercial?.price_lock_validity_days ?? 90);

  if (!qty || qty < 1) {
    throw Object.assign(new Error('Approved quantity must be at least 1'), { statusCode: 400 });
  }
  if (!unitPricePaise || unitPricePaise <= 0) {
    throw Object.assign(new Error('Special PO kit price must be greater than 0'), { statusCode: 400 });
  }

  const subtotalPaise = qty * unitPricePaise;
  const gstAmountPaise = Math.round((subtotalPaise * gstRate) / 100);
  const totalQuoteValuePaise = subtotalPaise + gstAmountPaise + otherChargesPaise;

  const tokenRequired = payload.token_required !== false;
  const tokenCalcType = payload.token_calculation_type === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  let tokenPercentage = Number(payload.token_percentage ?? 0);
  let tokenAmountPaise = 0;
  if (tokenRequired) {
    if (tokenCalcType === 'FIXED') {
      tokenAmountPaise = Math.round(Number(payload.token_amount_paise ?? (Number(payload.token_amount || 0) * 100)));
      if (Number.isNaN(tokenAmountPaise) || tokenAmountPaise <= 0) {
        throw Object.assign(new Error('Token amount must be greater than 0 when Token Required is enabled'), { statusCode: 400 });
      }
      if (tokenAmountPaise > totalQuoteValuePaise) {
        throw Object.assign(new Error('Token amount cannot exceed Total Quote Value'), { statusCode: 400 });
      }
      tokenPercentage = totalQuoteValuePaise > 0
        ? Number(((tokenAmountPaise / totalQuoteValuePaise) * 100).toFixed(2))
        : 0;
    } else {
      if (Number.isNaN(tokenPercentage) || tokenPercentage <= 0 || tokenPercentage > 100) {
        throw Object.assign(new Error('Token percentage must be between 1 and 100 when Token Required is enabled'), { statusCode: 400 });
      }
      tokenAmountPaise = Math.round((totalQuoteValuePaise * tokenPercentage) / 100);
    }
  } else {
    tokenPercentage = 0;
  }

  const validFrom = payload.quote_valid_from ? new Date(payload.quote_valid_from) : new Date();
  const validUntil = payload.quote_valid_until
    ? new Date(payload.quote_valid_until)
    : new Date(validFrom.getTime() + lockDays * 24 * 60 * 60 * 1000);

  const prevStatus = doc.status;
  doc.commercial = {
    approved_quantity: qty,
    special_po_kit_price_paise: unitPricePaise,
    price_lock_enabled: payload.price_lock_enabled !== false,
    price_lock_validity_days: lockDays,
    quote_valid_from: validFrom,
    quote_valid_until: validUntil,
    gst_rate: gstRate,
    other_charges_paise: otherChargesPaise,
    subtotal_paise: subtotalPaise,
    gst_amount_paise: gstAmountPaise,
    total_quote_value_paise: totalQuoteValuePaise,
    admin_notes: payload.admin_notes || doc.commercial?.admin_notes || null,
    terms_and_conditions: payload.terms_and_conditions || doc.commercial?.terms_and_conditions || null,
  };

  doc.token_settings = {
    token_required: tokenRequired,
    token_calculation_type: tokenCalcType,
    token_percentage: tokenPercentage,
    token_amount_paise: tokenAmountPaise,
    token_due_date: payload.token_due_date ? new Date(payload.token_due_date) : validUntil,
    token_payment_mode: payload.token_payment_mode || 'BANK_TRANSFER',
    token_adjustment: payload.token_adjustment || 'PRO_RATA',
    balance_amount_paise: Math.max(0, totalQuoteValuePaise - tokenAmountPaise),
    reminder_enabled: payload.reminder_enabled !== false,
    reminder_days_before: Number(payload.reminder_days_before ?? 2),
  };

  doc.revision_count = (doc.revision_count || 0) + 1;
  doc.revisions.push({
    version: doc.revision_count,
    approved_quantity: qty,
    special_po_kit_price_paise: unitPricePaise,
    gst_rate: gstRate,
    other_charges_paise: otherChargesPaise,
    total_quote_value_paise: totalQuoteValuePaise,
    token_amount_paise: tokenAmountPaise,
    price_lock_validity_days: lockDays,
    quote_valid_until: validUntil,
    notes: payload.admin_notes || null,
    revised_by: actor.id || null,
  });

  if (payload.share_now) {
    doc.status = tokenRequired ? 'TOKEN_PENDING' : 'QUOTE_SHARED';
    doc.shared_at = new Date();
  } else if (doc.status === 'REQUESTED') {
    doc.status = 'UNDER_DISCUSSION';
  }
  doc.updated_by = actor.id || null;
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: payload.share_now ? 'QUOTE_SHARED' : 'QUOTE_DRAFT_SAVED',
    from_status: prevStatus,
    to_status: doc.status,
    actor,
    note: payload.admin_notes || null,
  });

  return doc;
}

async function updatePoQuoteStatus({ id, status, reason, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }
  if (LOCKED_AFTER_PAYMENT_STATUSES.includes(doc.status) && ['TOKEN_PENDING', 'QUOTE_SHARED', 'UNDER_DISCUSSION'].includes(status)) {
    throw Object.assign(
      new Error(`Cannot revert quote status from ${doc.status} back to ${status}`),
      { statusCode: 400 }
    );
  }
  const prevStatus = doc.status;
  doc.status = status;
  if (status === 'REJECTED' && reason) doc.rejection_reason = reason;
  doc.updated_by = actor.id || null;
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: 'STATUS_UPDATED',
    from_status: prevStatus,
    to_status: status,
    actor,
    note: reason || null,
  });

  return doc;
}

async function extendPoQuoteValidity({ id, additional_days, new_valid_until, reason, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }
  const baseDate = doc.commercial?.quote_valid_until ? new Date(doc.commercial.quote_valid_until) : new Date();
  const nextDate = new_valid_until
    ? new Date(new_valid_until)
    : new Date(baseDate.getTime() + (Number(additional_days || 15) * 24 * 60 * 60 * 1000));

  doc.commercial.quote_valid_until = nextDate;
  if (doc.status === 'EXPIRED') {
    doc.status = doc.token_settings?.token_required ? 'TOKEN_PENDING' : 'QUOTE_SHARED';
  }
  doc.updated_by = actor.id || null;
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: 'VALIDITY_EXTENDED',
    to_status: doc.status,
    actor,
    note: reason || `Extended validity to ${nextDate.toISOString()}`,
  });

  return doc;
}

async function epcAcceptQuote({ id, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }
  if (!['TOKEN_PENDING', 'QUOTE_SHARED'].includes(doc.status)) {
    throw Object.assign(new Error(`Quote cannot be accepted in status ${doc.status}`), { statusCode: 400 });
  }
  const prevStatus = doc.status;
  doc.accepted_at = new Date();
  doc.accepted_by = actor.id || null;
  if (!doc.token_settings?.token_required) {
    doc.status = 'QUOTE_ACCEPTED';
  }
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: 'QUOTE_ACCEPTED',
    from_status: prevStatus,
    to_status: doc.status,
    actor,
  });

  try {
    await sendAdminNotification({
      title: `PO Quote Accepted by EPC (${doc.request_id})`,
      message: `${doc.company_name || 'EPC'} accepted PO Quote ${doc.request_id}. Token payment is awaited.`,
      category: 'epc',
      priority: 'normal',
      action_url: '/admin-panel/solar-shop/quote-settings/po-quotes',
      metadata: { quote_request_id: doc._id, request_id: doc.request_id },
    });
  } catch (err) {
    console.warn('[epcAcceptQuote] Admin notification warning:', err.message);
  }

  return doc;
}

async function submitTokenPayment({ id, payload, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('PO quote request not found'), { statusCode: 404 });
  }
  if (!['TOKEN_PENDING', 'QUOTE_SHARED', 'QUOTE_ACCEPTED'].includes(doc.status)) {
    throw Object.assign(new Error(`Token payment cannot be submitted when quote status is ${doc.status}`), { statusCode: 400 });
  }
  if (!doc.accepted_at && doc.status !== 'QUOTE_ACCEPTED') {
    throw Object.assign(new Error('Please accept the quote first before submitting token payment.'), { statusCode: 400 });
  }
  const utr = String(payload.utr_number || '').trim();
  if (!utr) {
    throw Object.assign(new Error('UTR / Transaction reference number is required'), { statusCode: 400 });
  }

  const amountPaise = Math.round(
    Number(payload.amount_paise ?? (payload.amount ? Number(payload.amount) * 100 : doc.token_settings?.token_amount_paise || 0))
  );

  const tx = await EpcPoTokenTransaction.create({
    quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id || actor.id || null,
    amount_paise: amountPaise,
    payment_mode: payload.payment_mode || 'BANK_TRANSFER',
    utr_number: utr,
    bank_name: payload.bank_name || null,
    account_holder: payload.account_holder || null,
    payment_date: payload.payment_date ? new Date(payload.payment_date) : new Date(),
    proof_url: payload.proof_url || null,
    remarks: payload.remarks || null,
    verification_status: 'PENDING',
    submitted_by: actor.id || null,
  });

  const prevStatus = doc.status;
  doc.status = 'PAYMENT_UNDER_VERIFICATION';
  doc.updated_by = actor.id || null;
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: 'TOKEN_PAYMENT_SUBMITTED',
    from_status: prevStatus,
    to_status: doc.status,
    actor,
    note: `UTR: ${utr}`,
    metadata: { transaction_id: tx._id, amount_paise: amountPaise },
  });

  try {
    await sendAdminNotification({
      title: `Token Payment Submitted (${doc.request_id})`,
      message: `${doc.company_name || 'EPC'} submitted token payment UTR ${utr} for verification.`,
      category: 'payments',
      priority: 'high',
      action_url: '/admin-panel/solar-shop/quote-settings/po-quotes',
      metadata: {
        quote_request_id: doc._id,
        request_id: doc.request_id,
        transaction_id: tx._id,
      },
    });
  } catch (err) {
    console.warn('[submitTokenPayment] Admin notification warning:', err.message);
  }

  return { quote: doc, transaction: tx };
}

async function initiateFpoOrderFromQuote(doc, tx, actor) {
  if (doc.converted_fpo_order_id) {
    return await FpoOrder.findById(doc.converted_fpo_order_id);
  }

  const poNumber = await generateFpoNumber();
  const qty = Number(doc.commercial?.approved_quantity || doc.expected_quantity || 1);
  const unitPricePaise = Number(doc.commercial?.special_po_kit_price_paise || 0);
  const subtotalPaise = Number(doc.commercial?.subtotal_paise || qty * unitPricePaise);
  const taxTotalPaise = Number(doc.commercial?.gst_amount_paise || 0);
  const grandTotalPaise = Number(doc.commercial?.total_quote_value_paise || subtotalPaise + taxTotalPaise);
  const tokenPaise = Number(tx?.amount_paise || doc.token_settings?.token_amount_paise || 0);

  const lockDays = Number(doc.commercial?.price_lock_validity_days || 90);
  const lockExpiresAt = doc.commercial?.quote_valid_until
    ? new Date(doc.commercial.quote_valid_until)
    : new Date(Date.now() + lockDays * 24 * 60 * 60 * 1000);

  const createdByRole =
    doc.source_channel === 'bde_portal'
      ? 'BDE'
      : doc.source_channel === 'franchisee_portal'
      ? 'FRANCHISEE'
      : 'SOLAR_EPC';

  const lockPayload = poWarehouseLockSvc.buildPoInitiationLockPayload({ quoteDoc: doc, actor });
  const dl = doc.delivery_location || doc.project_location || {};

  const fpo = await FpoOrder.create({
    po_number: poNumber,
    idempotency_key: `QUOTE-${doc.request_id}-${Date.now()}`,
    order_type: 'po_order',
    po_category: 'SINGLE_PO',
    is_token_booking: true,
    token_amount_paise: tokenPaise,
    token_paid_paise: tokenPaise,
    token_payment_status: 'PAID',
    token_settlement_mode: doc.token_settings?.token_adjustment || 'PRO_RATA',
    token_balance_paise: tokenPaise,
    total_booked_quantity: qty,
    fulfilled_quantity: 0,
    remaining_quantity: qty,
    lock_expires_at: lockExpiresAt,
    po_ending_date: lockExpiresAt,
    po_settings_snapshot: {
      po_validity_days: lockDays,
      po_lock_days: lockDays,
      token_settlement_rule: doc.token_settings?.token_adjustment || 'PRO_RATA',
    },
    customer_details: {
      name: doc.contact_person || doc.company_name || null,
      company_name: doc.company_name || doc.contact_person || null,
      gstin: doc.gstin || null,
      phone: doc.mobile || null,
      email: doc.email || null,
      state: dl.state_name || doc.project_location?.state_name || null,
      district: dl.district_name || doc.project_location?.district_name || null,
    },
    destination_type: 'direct',
    destination_address: dl.address || null,
    destination_pincode: dl.pincode || doc.project_location?.pincode || null,
    delivery_address: {
      line: dl.address || null,
      state_id: dl.state_id || doc.project_location?.state_id || null,
      state_name: dl.state_name || doc.project_location?.state_name || null,
      district_id: dl.district_id || doc.project_location?.district_id || null,
      district_name: dl.district_name || doc.project_location?.district_name || null,
      pincode: dl.pincode || doc.project_location?.pincode || null,
      contact_name: dl.contact_person || doc.contact_person || doc.company_name || null,
      contact_phone: dl.contact_phone || doc.mobile || null,
    },
    ...lockPayload,
    franchisee_id: doc.franchisee_id || null,
    epc_id: doc.epc_id || null,
    system_capacity_kw: doc.kit_kw || null,
    created_by_role: createdByRole,
    creator_name: doc.company_name || doc.contact_person || null,
    items: [
      {
        kit_id: doc.combo_kit_id,
        combo_kit_id: doc.combo_kit_id,
        item_name: doc.kit_name || 'Solar Combo Kit',
        quantity: qty,
        unit_price_paise: unitPricePaise,
        gst_rate: Number(doc.commercial?.gst_rate ?? 5),
        tax_paise: taxTotalPaise,
        total_price_paise: grandTotalPaise,
      },
    ],
    subtotal_paise: subtotalPaise,
    tax_total_paise: taxTotalPaise,
    grand_total_paise: grandTotalPaise,
    status: 'PO_STARTED',
    requires_approval: false,
    status_history: [
      {
        status: 'PO_STARTED',
        changed_by: actor.id || null,
        actor_type: 'admin',
        note: `Auto-initiated from PO Quote ${doc.request_id} after token verification (UTR: ${tx?.utr_number || 'N/A'})`,
      },
    ],
  });

  doc.converted_fpo_order_id = fpo._id;
  doc.converted_po_number = fpo.po_number;
  doc.status = 'PO_INITIATED';
  doc.delivery_lock = lockPayload.delivery_lock;
  await doc.save();

  await logAudit({
    quote_request_id: doc._id,
    action: 'PO_INITIATED',
    from_status: 'TOKEN_RECEIVED',
    to_status: 'PO_INITIATED',
    actor,
    note: `Created FpoOrder ${fpo.po_number}`,
    metadata: { fpo_order_id: fpo._id, po_number: fpo.po_number },
  });

  return fpo;
}

async function adminVerifyTokenPayment({ txId, decision, notes, actor }) {
  if (!txId || !mongoose.Types.ObjectId.isValid(txId)) {
    throw Object.assign(new Error('Valid transaction ID is required'), { statusCode: 400 });
  }
  const tx = await EpcPoTokenTransaction.findOne({ _id: txId, deleted_at: null });
  if (!tx) {
    throw Object.assign(new Error('Token transaction not found'), { statusCode: 404 });
  }
  const doc = await EpcPoQuoteRequest.findOne({ _id: tx.quote_request_id, deleted_at: null });
  if (!doc) {
    throw Object.assign(new Error('Associated PO quote request not found'), { statusCode: 404 });
  }

  const normalized = String(decision || '').toUpperCase();
  const isApprove = normalized === 'VERIFIED' || normalized === 'APPROVE' || normalized === 'APPROVED';

  tx.verification_status = isApprove ? 'VERIFIED' : 'REJECTED';
  tx.verified_by = actor.id || null;
  tx.verified_at = new Date();
  tx.verification_notes = notes || null;
  await tx.save();

  const prevStatus = doc.status;
  if (isApprove) {
    doc.status = 'TOKEN_RECEIVED';
    await doc.save();
    await logAudit({
      quote_request_id: doc._id,
      action: 'TOKEN_VERIFIED',
      from_status: prevStatus,
      to_status: 'TOKEN_RECEIVED',
      actor,
      note: notes || `Verified UTR ${tx.utr_number}`,
    });
    const fpoOrder = await initiateFpoOrderFromQuote(doc, tx, actor);
    return { quote: doc, transaction: tx, fpo_order: fpoOrder };
  }

  doc.status = 'TOKEN_PENDING';
  await doc.save();
  await logAudit({
    quote_request_id: doc._id,
    action: 'TOKEN_REJECTED',
    from_status: prevStatus,
    to_status: 'TOKEN_PENDING',
    actor,
    note: notes || `Rejected UTR ${tx.utr_number}`,
  });

  return { quote: doc, transaction: tx, fpo_order: null };
}

module.exports = {
  LOCKED_AFTER_PAYMENT_STATUSES,
  previewPoTerms,
  listGovtTenderSchemes,
  submitPoQuoteRequest,
  listPoQuoteRequests,
  getPoQuoteRequestById,
  adminConfigureAndShareQuote,
  updatePoQuoteStatus,
  extendPoQuoteValidity,
  epcAcceptQuote,
  submitTokenPayment,
  adminVerifyTokenPayment,
  initiateFpoOrderFromQuote,
};
