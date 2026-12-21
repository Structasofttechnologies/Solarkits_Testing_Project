/**
 * epc.po.quote.service.js
 *
 * Business logic for EPC / Franchisee / BDE initiated Bulk PO Quote Requests,
 * Admin commercial & dynamic token configuration, token payment verification,
 * audit logging, PDF generation, and automatic handoff to existing FpoOrder workflow.
 */

const PDFDocument = require('pdfkit');
const {
  EpcPoQuoteRequest,
  EpcPoTokenTransaction,
  EpcPoQuoteAuditLog,
  EpcAccount,
  WarehouseComboKit,
  PoSetting,
  FranchiseePlanPoSetting,
  ResellerPlanSubscription,
  Reseller,
  BDEProfile,
  QuoteSettings,
  FpoOrder,
} = require('../models/india_solarshop_db');
const { logAudit } = require('../utils/audit.service');

const ACTIVE_EPC_STATUSES = ['approved', 'active', 'ACTIVE', 'APPROVED'];

/**
 * Generate unique Request ID: SK-PO-YYYY-XXXXX
 */
async function generatePoQuoteRequestId() {
  const year = new Date().getFullYear();
  const prefix = `SK-PO-${year}-`;
  const last = await EpcPoQuoteRequest.findOne({ request_id: { $regex: `^${prefix}` } })
    .sort({ request_id: -1 })
    .select('request_id')
    .lean();
  const seq = last ? parseInt(last.request_id.split('-')[3], 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

/**
 * Write an immutable audit log entry for PO quote requests
 */
async function writePoQuoteAudit({
  po_quote_request_id,
  request_id,
  epc_id = null,
  action,
  old_status = null,
  new_status = null,
  performed_by = null,
  performed_by_role = 'system',
  performed_by_name = null,
  reason = null,
  changes = null,
}) {
  try {
    await EpcPoQuoteAuditLog.create({
      po_quote_request_id,
      request_id,
      epc_id,
      action,
      old_status,
      new_status,
      performed_by,
      performed_by_role,
      performed_by_name,
      reason,
      changes,
    });
  } catch (err) {
    console.warn('[epc.po.quote.service] Audit log error:', err.message);
  }
}

/**
 * Dynamically resolve Admin-configured PO contract & token terms for a kit/franchisee.
 * Zero hardcoded static numbers — reads live DB settings.
 */
async function previewPoTerms({ kit_id, quantity = 0, franchisee_id = null }) {
  const kit = kit_id
    ? await WarehouseComboKit.findOne({ _id: kit_id, deleted_at: null })
        .populate('project_range_id', 'name')
        .lean()
    : null;

  let poSetting = null;
  let planPoSetting = null;

  if (franchisee_id) {
    const activeSub = await ResellerPlanSubscription.findOne({
      reseller_id: franchisee_id,
      status: 'active',
    })
      .sort({ created_at: -1 })
      .lean();
    if (activeSub?.plan_id) {
      planPoSetting = await FranchiseePlanPoSetting.findOne({
        plan_id: activeSub.plan_id,
        is_active: true,
        deleted_at: null,
      }).lean();
    }
  }

  if (!planPoSetting) {
    planPoSetting = await FranchiseePlanPoSetting.findOne({
      is_active: true,
      deleted_at: null,
    })
      .sort({ updated_at: -1, created_at: -1 })
      .lean();
  }

  if (kit?.warehouse_id) {
    poSetting = await PoSetting.findOne({
      warehouse_id: kit.warehouse_id,
      is_active: true,
      deleted_at: null,
    }).lean();
  }
  if (!poSetting) {
    poSetting = await PoSetting.findOne({ is_active: true, deleted_at: null })
      .sort({ created_at: -1 })
      .lean();
  }

  const quoteSettings = await QuoteSettings.findOne().lean();

  // Resolve dynamic validity days (Admin-configured, fallback 90 days = 3 months)
  const validityDays = Number(
    planPoSetting?.po_lock_days ||
      planPoSetting?.po_validity_days ||
      poSetting?.po_validity_days ||
      90
  );

  // Resolve dynamic token configuration
  const tokenEnabled = planPoSetting ? planPoSetting.token_booking_enabled !== false : true;
  const tokenType = planPoSetting?.token_type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED_AMOUNT';
  const tokenValue = planPoSetting?.token_value != null ? Number(planPoSetting.token_value) : 0;
  const tokenSettlementRule =
    poSetting?.token_settlement_rule || planPoSetting?.token_settlement_rule || 'PRO_RATA';

  const standardPriceInr = Number(kit?.selling_price_cached || 0);
  const qtyNum = Number(quantity) || (kit?.order_quantities?.[0] || 0);
  const estimatedTotalInr = standardPriceInr * qtyNum;

  let estimatedTokenInr = 0;
  if (tokenEnabled) {
    if (tokenType === 'PERCENTAGE' && estimatedTotalInr > 0) {
      estimatedTokenInr = Math.round((estimatedTotalInr * tokenValue) / 100);
    } else if (tokenType === 'FIXED_AMOUNT') {
      estimatedTokenInr = tokenValue;
    }
  }

  return {
    kit: kit
      ? {
          _id: kit._id,
          name: kit.name,
          capacity_kw: kit.capacity || 0,
          kit_type: kit.project_range_id?.name || 'Solar ComboKit',
          standard_price_inr: standardPriceInr,
          gst_rate: kit.gst_rate ?? 13.8,
          order_quantities: kit.order_quantities || [],
        }
      : null,
    contract_terms: {
      price_lock_validity_days: validityDays,
      price_lock_validity_months: Math.max(1, Math.round(validityDays / 30)),
      token_booking_enabled: tokenEnabled,
      token_type: tokenType,
      token_value: tokenValue,
      estimated_token_inr: estimatedTokenInr,
      token_settlement_rule: tokenSettlementRule,
      quote_validity_days: quoteSettings?.default_validity_days || 15,
      config_source: planPoSetting ? 'franchisee_plan_po_settings' : poSetting ? 'po_settings' : 'default_policy',
    },
  };
}

/**
 * Step 2/3: Submit a PO Quote Request (from EPC Store, Franchisee Portal, or BDE Portal)
 */
async function submitPoQuoteRequest({
  source_channel = 'epc_store',
  epc_id,
  franchisee_id = null,
  bde_id = null,
  initiator_snapshot = null,
  combo_kit_id,
  expected_quantity,
  project_name,
  project_location = {},
  tender_reference_number = null,
  expected_procurement_date = null,
  required_delivery_timeline = null,
  additional_requirements = null,
  wants_trial_kit = false,
  epc_overrides = {},
  actor_id = null,
  actor_role = 'epc',
  actor_name = 'EPC Buyer',
}) {
  if (!epc_id) throw new Error('EPC account ID is required');
  if (!combo_kit_id) throw new Error('ComboKit selection is required');
  const qty = Number(expected_quantity);
  if (!qty || qty <= 0) throw new Error('Expected quantity must be greater than 0');
  if (!project_name || !String(project_name).trim()) {
    throw new Error('Project name is required');
  }

  const epc = await EpcAccount.findOne({ _id: epc_id, deleted_at: null }).lean();
  if (!epc) throw new Error('EPC account not found');
  if (epc.status && !ACTIVE_EPC_STATUSES.includes(epc.status) && epc.is_active === false) {
    throw new Error('Only active and approved EPC accounts can request a PO quotation');
  }

  const kit = await WarehouseComboKit.findOne({ _id: combo_kit_id, deleted_at: null })
    .populate('project_range_id', 'name')
    .lean();
  if (!kit) throw new Error('Selected ComboKit not found or inactive');

  const request_id = await generatePoQuoteRequestId();
  const capacityKw = Number(kit.capacity || 0);
  const expected_total_kw = Number((capacityKw * qty).toFixed(2));
  const standardPricePaise = Math.round(Number(kit.selling_price_cached || 0) * 100);
  const gstRate = Number(kit.gst_rate ?? 13.8);

  // Resolve dynamic defaults from Admin config
  const termsPreview = await previewPoTerms({
    kit_id: combo_kit_id,
    quantity: qty,
    franchisee_id,
  });

  const doc = await EpcPoQuoteRequest.create({
    request_id,
    source_channel,
    epc_id,
    franchisee_id: franchisee_id || epc.assigned_franchisee_id || null,
    bde_id: bde_id || epc.assigned_bde_id || null,
    epc_snapshot: {
      company_name: epc_overrides.company_name || epc.company_name || epc.name || 'EPC Partner',
      epc_code: epc.epc_code || epc._id.toString().slice(-6).toUpperCase(),
      contact_person: epc_overrides.contact_person || epc.contact_person || epc.name || '',
      mobile: epc_overrides.mobile || epc.mobile || epc.whatsapp || '',
      email: epc_overrides.email || epc.email || '',
      gstin: epc.gst_number || epc.gstin || null,
    },
    initiator_snapshot: initiator_snapshot || {
      role: actor_role,
      name: actor_name,
    },
    combo_kit_id,
    kit_snapshot: {
      kit_name: kit.name,
      kit_type: kit.project_range_id?.name || 'Solar ComboKit',
      kit_capacity_kw: capacityKw,
      standard_kit_price_paise: standardPricePaise,
      gst_rate: gstRate,
    },
    expected_quantity: qty,
    expected_total_kw,
    project_name: String(project_name).trim(),
    project_location: {
      state_id: project_location.state_id || null,
      state_name: project_location.state_name || null,
      district_id: project_location.district_id || null,
      district_name: project_location.district_name || null,
      city: project_location.city || null,
      pincode: project_location.pincode || null,
    },
    tender_reference_number: tender_reference_number ? String(tender_reference_number).trim() : null,
    expected_procurement_date: expected_procurement_date ? new Date(expected_procurement_date) : null,
    required_delivery_timeline: required_delivery_timeline || null,
    additional_requirements: additional_requirements || null,
    wants_trial_kit: Boolean(wants_trial_kit),
    commercial: {
      approved_quantity: qty,
      standard_kit_price_paise: standardPricePaise,
      special_po_kit_price_paise: standardPricePaise,
      price_lock_enabled: true,
      price_lock_validity_days: termsPreview.contract_terms.price_lock_validity_days,
      gst_rate: gstRate,
      other_charges_paise: 0,
    },
    token_settings: {
      token_required: termsPreview.contract_terms.token_booking_enabled,
      token_calculation_type:
        termsPreview.contract_terms.token_type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
      token_percentage:
        termsPreview.contract_terms.token_type === 'PERCENTAGE'
          ? termsPreview.contract_terms.token_value
          : 0,
      token_amount_paise: Math.round(termsPreview.contract_terms.estimated_token_inr * 100),
      token_adjustment: true,
    },
    status: 'PENDING_ADMIN_REVIEW',
  });

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: 'REQUEST_SUBMITTED',
    old_status: null,
    new_status: 'PENDING_ADMIN_REVIEW',
    performed_by: actor_id || epc_id,
    performed_by_role: actor_role,
    performed_by_name: actor_name,
    reason: `PO Quote Request submitted from ${source_channel}`,
    changes: { expected_quantity: qty, project_name: doc.project_name },
  });

  return doc;
}

/**
 * Admin: Configure Commercial Quote, Dynamic Token, Reminder Settings & optionally Share with EPC
 */
async function adminConfigureAndShareQuote({ id, payload, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) throw new Error('PO Quote Request not found');
  if (['PAYMENT_SUBMITTED', 'PAYMENT_UNDER_VERIFICATION', 'TOKEN_RECEIVED', 'PO_INITIATED', 'REQUEST_CANCELLED'].includes(doc.status)) {
    throw new Error(`Cannot modify or re-share quote after token payment is in progress (${doc.status})`);
  }

  const oldStatus = doc.status;
  const approvedQty = Number(payload.approved_quantity ?? doc.commercial?.approved_quantity ?? doc.expected_quantity);
  if (!approvedQty || approvedQty <= 0) throw new Error('Approved quantity must be greater than 0');

  const specialPriceInr = Number(
    payload.special_po_kit_price_inr ??
      (payload.special_po_kit_price_paise != null ? payload.special_po_kit_price_paise / 100 : (doc.commercial?.special_po_kit_price_paise || 0) / 100)
  );
  if (!specialPriceInr || specialPriceInr <= 0) {
    throw new Error('Special PO Kit Price must be greater than 0');
  }
  const specialPricePaise = Math.round(specialPriceInr * 100);

  const gstRate = Number(payload.gst_rate ?? doc.commercial?.gst_rate ?? doc.kit_snapshot?.gst_rate ?? 13.8);
  const otherChargesPaise = Math.round(
    Number(payload.other_charges_inr ?? (doc.commercial?.other_charges_paise || 0) / 100) * 100
  );
  const totalKitValuePaise = approvedQty * specialPricePaise;
  const gstAmountPaise = Math.round(((totalKitValuePaise + otherChargesPaise) * gstRate) / 100);
  const totalQuoteValuePaise = totalKitValuePaise + otherChargesPaise + gstAmountPaise;

  const validityDays = Number(payload.price_lock_validity_days ?? doc.commercial?.price_lock_validity_days ?? 90);
  const validFrom = payload.quote_valid_from ? new Date(payload.quote_valid_from) : new Date();
  const validUntil = payload.quote_valid_until
    ? new Date(payload.quote_valid_until)
    : new Date(validFrom.getTime() + validityDays * 24 * 60 * 60 * 1000);

  // Token calculations
  const tokenRequired = payload.token_required !== undefined ? Boolean(payload.token_required) : true;
  const tokenCalcType = payload.token_calculation_type === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  let tokenAmountPaise = 0;
  let tokenPercentage = 0;

  if (tokenRequired) {
    if (tokenCalcType === 'PERCENTAGE') {
      tokenPercentage = Number(payload.token_percentage ?? doc.token_settings?.token_percentage ?? 5);
      tokenAmountPaise = Math.round((totalQuoteValuePaise * tokenPercentage) / 100);
    } else {
      const fixedInr = Number(payload.token_amount_inr ?? (doc.token_settings?.token_amount_paise || 0) / 100);
      tokenAmountPaise = Math.round(fixedInr * 100);
    }
  }

  const tokenAdjustment = payload.token_adjustment !== undefined ? Boolean(payload.token_adjustment) : true;
  const balanceAmountPaise = tokenRequired && tokenAdjustment
    ? Math.max(0, totalQuoteValuePaise - tokenAmountPaise)
    : totalQuoteValuePaise;

  const isRevision = Boolean(doc.quote_shared_at);
  if (isRevision) {
    doc.revision_number = (doc.revision_number || 1) + 1;
    doc.version_history.push({
      version_number: doc.revision_number,
      approved_quantity: approvedQty,
      special_po_kit_price_paise: specialPricePaise,
      price_lock_validity_days: validityDays,
      gst_rate: gstRate,
      other_charges_paise: otherChargesPaise,
      total_quote_value_paise: totalQuoteValuePaise,
      token_calculation_type: tokenCalcType,
      token_amount_paise: tokenAmountPaise,
      token_percentage: tokenPercentage,
      balance_amount_paise: balanceAmountPaise,
      reason: payload.revision_reason || 'Commercial terms updated by Admin',
      changed_by: actor?.id || null,
      changed_by_name: actor?.name || 'Admin',
    });
  }

  doc.commercial = {
    approved_quantity: approvedQty,
    standard_kit_price_paise: doc.kit_snapshot?.standard_kit_price_paise || 0,
    special_po_kit_price_paise: specialPricePaise,
    price_lock_enabled: payload.price_lock_enabled !== undefined ? Boolean(payload.price_lock_enabled) : true,
    price_lock_validity_days: validityDays,
    quote_valid_from: validFrom,
    quote_valid_until: validUntil,
    total_kit_value_paise: totalKitValuePaise,
    gst_rate: gstRate,
    gst_amount_paise: gstAmountPaise,
    other_charges_paise: otherChargesPaise,
    other_charges_label: payload.other_charges_label || 'Delivery & Handling',
    total_quote_value_paise: totalQuoteValuePaise,
    admin_notes: payload.admin_notes ?? doc.commercial?.admin_notes ?? null,
    terms_and_conditions: payload.terms_and_conditions ?? doc.commercial?.terms_and_conditions ?? null,
  };

  doc.token_settings = {
    token_required: tokenRequired,
    token_calculation_type: tokenCalcType,
    token_amount_paise: tokenAmountPaise,
    token_percentage: tokenPercentage,
    token_due_date: payload.token_due_date
      ? new Date(payload.token_due_date)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    token_payment_mode: payload.token_payment_mode || 'BOTH',
    token_adjustment: tokenAdjustment,
    balance_amount_paise: balanceAmountPaise,
    payment_instructions: payload.payment_instructions || null,
  };

  if (payload.reminder_settings) {
    doc.reminder_settings = {
      ...doc.reminder_settings,
      ...payload.reminder_settings,
    };
  }

  if (payload.assigned_admin_id) doc.assigned_admin_id = payload.assigned_admin_id;
  if (payload.assigned_admin_name) doc.assigned_admin_name = payload.assigned_admin_name;

  if (payload.share_now) {
    doc.status = tokenRequired ? 'TOKEN_PENDING' : 'QUOTE_SHARED';
    doc.quote_shared_at = new Date();
  } else {
    doc.status = payload.status || 'QUOTE_PREPARED';
  }

  await doc.save();

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: payload.share_now ? (isRevision ? 'REVISED_QUOTE_SHARED' : 'QUOTE_SHARED') : 'QUOTE_PREPARED',
    old_status: oldStatus,
    new_status: doc.status,
    performed_by: actor?.id || null,
    performed_by_role: 'admin',
    performed_by_name: actor?.name || 'Admin',
    reason: payload.revision_reason || (payload.share_now ? 'Approved PO quotation shared with EPC' : 'Quotation saved'),
    changes: {
      approved_quantity: approvedQty,
      special_po_kit_price_inr: specialPriceInr,
      total_quote_value_inr: totalQuoteValuePaise / 100,
      token_amount_inr: tokenAmountPaise / 100,
      valid_until: validUntil,
    },
  });

  return doc;
}

/**
 * Admin: Extend quotation validity with audit trail
 */
async function adminExtendValidity({ id, new_valid_until, extend_days, reason, actor }) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) throw new Error('PO Quote Request not found');

  const oldUntil = doc.commercial?.quote_valid_until || new Date();
  const nextUntil = new_valid_until
    ? new Date(new_valid_until)
    : new Date(new Date(oldUntil).getTime() + Number(extend_days || 15) * 24 * 60 * 60 * 1000);

  doc.commercial.quote_valid_until = nextUntil;
  if (doc.status === 'QUOTE_EXPIRED') {
    doc.status = doc.token_settings?.token_required ? 'TOKEN_PENDING' : 'QUOTE_SHARED';
  }
  await doc.save();

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: 'VALIDITY_EXTENDED',
    old_status: doc.status,
    new_status: doc.status,
    performed_by: actor?.id || null,
    performed_by_role: 'admin',
    performed_by_name: actor?.name || 'Admin',
    reason: reason || 'Quotation validity extended by Admin',
    changes: { old_valid_until: oldUntil, new_valid_until: nextUntil },
  });

  return doc;
}

/**
 * Trigger existing FpoOrder workflow once token is verified
 */
async function initiateFpoOrderFromQuote(doc, actor) {
  if (doc.converted_fpo_order_id) {
    return await FpoOrder.findById(doc.converted_fpo_order_id).lean();
  }

  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `FPO-${ym}-`;
  const lastPo = await FpoOrder.findOne({ po_number: { $regex: `^${prefix}` } })
    .sort({ po_number: -1 })
    .select('po_number')
    .lean();
  const seq = lastPo ? parseInt(lastPo.po_number.split('-')[2], 10) + 1 : 1;
  const poNumber = `${prefix}${String(seq).padStart(5, '0')}`;

  const approvedQty = doc.commercial?.approved_quantity || doc.expected_quantity;
  const unitPricePaise = doc.commercial?.special_po_kit_price_paise || 0;
  const gstRate = doc.commercial?.gst_rate ?? 13.8;
  const subtotalPaise = doc.commercial?.total_kit_value_paise || approvedQty * unitPricePaise;
  const taxTotalPaise = doc.commercial?.gst_amount_paise || 0;
  const shippingFeePaise = doc.commercial?.other_charges_paise || 0;
  const grandTotalPaise = doc.commercial?.total_quote_value_paise || subtotalPaise + taxTotalPaise + shippingFeePaise;
  const tokenPaise = doc.token_settings?.token_required ? doc.token_settings?.token_amount_paise || 0 : 0;

  const orderDoc = {
    po_number: poNumber,
    idempotency_key: `poquote-${doc._id}-${Date.now()}`,
    order_type: 'po_order',
    po_category: 'SINGLE_PO',
    destination_type: 'direct',
    epc_id: doc.epc_id,
    franchisee_id: doc.franchisee_id || null,
    bde_id: doc.bde_id || null,
    created_by_role: doc.source_channel === 'franchisee_portal' ? 'FRANCHISEE' : doc.source_channel === 'bde_portal' ? 'BDE' : 'SOLAR_EPC',
    state_id: doc.project_location?.state_id || null,
    district_id: doc.project_location?.district_id || null,
    territory_snapshot: doc.project_location || null,
    target_committed_quantity: approvedQty,
    total_committed_qty: approvedQty,
    remaining_qty: approvedQty,
    items: [
      {
        kit_id: doc.combo_kit_id,
        combo_kit_id: doc.combo_kit_id,
        item_name: doc.kit_snapshot?.kit_name || 'Solar ComboKit',
        quantity: approvedQty,
        unit_price_paise: unitPricePaise,
        gst_rate: gstRate,
        tax_paise: taxTotalPaise,
        total_price_paise: subtotalPaise,
        locked_price_paise: unitPricePaise,
      },
    ],
    subtotal_paise: subtotalPaise,
    tax_total_paise: taxTotalPaise,
    shipping_fee_paise: shippingFeePaise,
    grand_total_paise: grandTotalPaise,
    is_token_booking: Boolean(doc.token_settings?.token_required),
    token_amount_paise: tokenPaise,
    token_paid_paise: tokenPaise,
    token_payment_status: tokenPaise > 0 ? 'PAID' : 'PENDING',
    token_balance_paise: doc.token_settings?.balance_amount_paise ?? Math.max(0, grandTotalPaise - tokenPaise),
    po_validity_days: doc.commercial?.price_lock_validity_days || 90,
    lock_expires_at: doc.commercial?.quote_valid_until || null,
    po_ending_date: doc.commercial?.quote_valid_until || null,
    payment_terms: 'FULL_ADVANCE',
    status: 'PO_STARTED',
    requires_approval: false,
    approved_by: actor?.id || null,
    approved_at: new Date(),
  };

  const fpoOrder = await FpoOrder.create(orderDoc);

  doc.converted_fpo_order_id = fpoOrder._id;
  doc.converted_po_number = fpoOrder.po_number;
  doc.po_initiated_at = new Date();
  doc.status = 'PO_INITIATED';
  await doc.save();

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: 'PO_INITIATED',
    old_status: 'TOKEN_RECEIVED',
    new_status: 'PO_INITIATED',
    performed_by: actor?.id || null,
    performed_by_role: actor?.role || 'system',
    performed_by_name: actor?.name || 'System',
    reason: `Existing PO Order ${fpoOrder.po_number} initiated automatically after token verification`,
    changes: { fpo_order_id: fpoOrder._id, po_number: fpoOrder.po_number },
  });

  await logAudit({
    actor_id: actor?.id || doc.epc_id,
    actor_role: 'ADMIN',
    action: 'PO_INITIATED_FROM_QUOTE',
    entity_type: 'fpo_orders',
    entity_id: fpoOrder._id,
    new_value: { po_number: fpoOrder.po_number, request_id: doc.request_id },
  }).catch(() => {});

  return fpoOrder;
}

/**
 * EPC submits token payment / bank transfer proof
 */
async function submitTokenPayment({
  id,
  epc_id,
  payment_mode,
  amount_paise,
  transaction_reference,
  payment_date,
  bank_name,
  proof_url,
  remarks,
  actor,
}) {
  const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null });
  if (!doc) throw new Error('PO Quote Request not found');
  if (epc_id && doc.epc_id.toString() !== epc_id.toString()) {
    throw new Error('Access denied for this PO quote request');
  }
  if (!['QUOTE_SHARED', 'AWAITING_EPC_ACCEPTANCE', 'TOKEN_PENDING', 'REVISED_QUOTE'].includes(doc.status)) {
    throw new Error(`Token payment cannot be submitted in current status: ${doc.status}`);
  }
  if (doc.commercial?.quote_valid_until && new Date() > new Date(doc.commercial.quote_valid_until)) {
    doc.status = 'QUOTE_EXPIRED';
    await doc.save();
    throw new Error('Quotation validity has expired. Please request Admin to extend validity.');
  }

  const refClean = String(transaction_reference || '').trim().toUpperCase();
  if (!refClean) throw new Error('Transaction reference / UTR number is required');

  const duplicate = await EpcPoTokenTransaction.findOne({
    transaction_reference: refClean,
    verification_status: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] },
  }).lean();
  if (duplicate) {
    throw new Error(`Duplicate transaction reference "${refClean}" already exists.`);
  }

  const expectedPaise = doc.token_settings?.token_amount_paise || 0;
  const finalAmountPaise = Number(amount_paise) || expectedPaise;
  if (finalAmountPaise <= 0) throw new Error('Token payment amount must be greater than 0');

  const tx = await EpcPoTokenTransaction.create({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    payment_mode: payment_mode || 'BANK_TRANSFER',
    amount_paise: finalAmountPaise,
    transaction_reference: refClean,
    payment_date: payment_date ? new Date(payment_date) : new Date(),
    bank_name: bank_name || null,
    proof_url: proof_url || null,
    remarks: remarks || null,
    verification_status: 'PENDING_VERIFICATION',
    submitted_by: actor?.id || doc.epc_id,
    submitted_by_role: actor?.role || 'epc',
  });

  const oldStatus = doc.status;
  doc.status = 'PAYMENT_UNDER_VERIFICATION';
  if (!doc.epc_accepted_at) doc.epc_accepted_at = new Date();
  await doc.save();

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: 'TOKEN_PAYMENT_SUBMITTED',
    old_status: oldStatus,
    new_status: 'PAYMENT_UNDER_VERIFICATION',
    performed_by: actor?.id || doc.epc_id,
    performed_by_role: actor?.role || 'epc',
    performed_by_name: actor?.name || doc.epc_snapshot?.company_name,
    reason: `Token payment submitted (${payment_mode || 'BANK_TRANSFER'} / Ref: ${refClean})`,
    changes: { amount_inr: finalAmountPaise / 100, transaction_reference: refClean },
  });

  return { quote: doc, transaction: tx };
}

/**
 * Admin verifies or rejects uploaded token payment proof
 */
async function verifyTokenPayment({ transaction_id, action, rejection_reason, actor }) {
  const tx = await EpcPoTokenTransaction.findById(transaction_id);
  if (!tx) throw new Error('Token transaction record not found');

  const doc = await EpcPoQuoteRequest.findOne({ _id: tx.po_quote_request_id, deleted_at: null });
  if (!doc) throw new Error('Linked PO Quote Request not found');

  if (action === 'REJECT') {
    tx.verification_status = 'REJECTED';
    tx.rejection_reason = rejection_reason || 'Payment proof could not be verified';
    tx.verified_by = actor?.id || null;
    tx.verified_by_name = actor?.name || 'Admin';
    tx.verified_at = new Date();
    await tx.save();

    const oldStatus = doc.status;
    doc.status = 'TOKEN_PENDING';
    await doc.save();

    await writePoQuoteAudit({
      po_quote_request_id: doc._id,
      request_id: doc.request_id,
      epc_id: doc.epc_id,
      action: 'TOKEN_PAYMENT_REJECTED',
      old_status: oldStatus,
      new_status: 'TOKEN_PENDING',
      performed_by: actor?.id || null,
      performed_by_role: 'admin',
      performed_by_name: actor?.name || 'Admin',
      reason: tx.rejection_reason,
      changes: { transaction_id: tx._id, transaction_reference: tx.transaction_reference },
    });

    return { quote: doc, transaction: tx, fpoOrder: null };
  }

  // APPROVE
  const receiptNumber = `RCPT-PO-${Date.now().toString().slice(-8)}`;
  tx.verification_status = 'VERIFIED';
  tx.verified_by = actor?.id || null;
  tx.verified_by_name = actor?.name || 'Admin';
  tx.verified_at = new Date();
  tx.receipt_number = receiptNumber;
  await tx.save();

  const oldStatus = doc.status;
  doc.status = 'TOKEN_RECEIVED';
  doc.token_received_at = new Date();
  doc.reminder_settings.stopped_reason = 'TOKEN_RECEIVED';
  doc.reminder_settings.stopped_at = new Date();
  await doc.save();

  await writePoQuoteAudit({
    po_quote_request_id: doc._id,
    request_id: doc.request_id,
    epc_id: doc.epc_id,
    action: 'TOKEN_PAYMENT_VERIFIED',
    old_status: oldStatus,
    new_status: 'TOKEN_RECEIVED',
    performed_by: actor?.id || null,
    performed_by_role: 'admin',
    performed_by_name: actor?.name || 'Admin',
    reason: `Token payment verified (Receipt: ${receiptNumber})`,
    changes: { receipt_number: receiptNumber, transaction_reference: tx.transaction_reference },
  });

  // Trigger existing PO Order initiation workflow
  const fpoOrder = await initiateFpoOrderFromQuote(doc, actor);

  return { quote: doc, transaction: tx, fpoOrder };
}

/**
 * Generate Official PO Quotation PDF Buffer
 */
function generatePoQuotePdfBuffer(doc) {
  return new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks = [];
      pdf.on('data', (c) => chunks.push(c));
      pdf.on('end', () => resolve(Buffer.concat(chunks)));
      pdf.on('error', reject);

      const fmtINR = (paise) => `Rs. ${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;
      const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A');

      pdf.fontSize(18).font('Helvetica-Bold').fillColor('#0f172a').text('SOLARKITS — BULK PO QUOTATION', { align: 'left' });
      pdf.fontSize(10).font('Helvetica').fillColor('#475569').text(`Request ID: ${doc.request_id}   |   Revision: v${doc.revision_number || 1}   |   Status: ${doc.status}`);
      pdf.moveDown(1);

      pdf.fontSize(12).font('Helvetica-Bold').fillColor('#1e293b').text('EPC & Project Details');
      pdf.fontSize(10).font('Helvetica').fillColor('#334155');
      pdf.text(`EPC Company: ${doc.epc_snapshot?.company_name || 'N/A'}`);
      pdf.text(`Contact: ${doc.epc_snapshot?.contact_person || 'N/A'} (${doc.epc_snapshot?.mobile || 'N/A'})`);
      pdf.text(`Project: ${doc.project_name || 'N/A'}   |   Tender Ref: ${doc.tender_reference_number || 'N/A'}`);
      pdf.text(`Location: ${doc.project_location?.district_name || ''}, ${doc.project_location?.state_name || ''}`);
      pdf.moveDown(1);

      pdf.fontSize(12).font('Helvetica-Bold').fillColor('#1e293b').text('Approved Commercial Terms');
      pdf.fontSize(10).font('Helvetica').fillColor('#334155');
      pdf.text(`Kit Name: ${doc.kit_snapshot?.kit_name || 'N/A'} (${doc.kit_snapshot?.kit_capacity_kw || 0} kW)`);
      pdf.text(`Approved Quantity: ${doc.commercial?.approved_quantity || doc.expected_quantity} Kits`);
      pdf.text(`Special Locked PO Kit Price: ${fmtINR(doc.commercial?.special_po_kit_price_paise)}`);
      pdf.text(`Total Kit Value: ${fmtINR(doc.commercial?.total_kit_value_paise)}`);
      pdf.text(`GST (${doc.commercial?.gst_rate ?? 13.8}%): ${fmtINR(doc.commercial?.gst_amount_paise)}`);
      pdf.text(`Other Charges: ${fmtINR(doc.commercial?.other_charges_paise)}`);
      pdf.font('Helvetica-Bold').text(`Total Quotation Value: ${fmtINR(doc.commercial?.total_quote_value_paise)}`);
      pdf.font('Helvetica').text(`Price Lock Validity: ${doc.commercial?.price_lock_validity_days || 90} Days (Valid Until: ${fmtDate(doc.commercial?.quote_valid_until)})`);
      pdf.moveDown(1);

      pdf.fontSize(12).font('Helvetica-Bold').fillColor('#1e293b').text('Token Payment Terms');
      pdf.fontSize(10).font('Helvetica').fillColor('#334155');
      pdf.text(`Token Required: ${doc.token_settings?.token_required ? 'Yes' : 'No'}`);
      if (doc.token_settings?.token_required) {
        pdf.text(`Token Amount Payable: ${fmtINR(doc.token_settings?.token_amount_paise)}`);
        pdf.text(`Token Due Date: ${fmtDate(doc.token_settings?.token_due_date)}`);
        pdf.text(`Payment Mode: ${doc.token_settings?.token_payment_mode || 'BOTH'}`);
        pdf.text(`Balance Amount: ${fmtINR(doc.token_settings?.balance_amount_paise)}`);
      }
      if (doc.token_settings?.payment_instructions) {
        pdf.text(`Instructions: ${doc.token_settings.payment_instructions}`);
      }
      if (doc.commercial?.terms_and_conditions) {
        pdf.moveDown(0.5);
        pdf.font('Helvetica-Bold').text('Terms & Conditions:');
        pdf.font('Helvetica').text(doc.commercial.terms_and_conditions);
      }

      pdf.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  previewPoTerms,
  submitPoQuoteRequest,
  adminConfigureAndShareQuote,
  adminExtendValidity,
  initiateFpoOrderFromQuote,
  submitTokenPayment,
  verifyTokenPayment,
  writePoQuoteAudit,
  generatePoQuotePdfBuffer,
};
