/**
 * epc.po.quotes.handler.js
 *
 * Unified HTTP handlers for EPC Store, Franchisee Portal, BDE Portal, and Admin Panel
 * PO Quote Request & Dynamic Token Payment workflow.
 */

const {
  EpcPoQuoteRequest,
  EpcPoTokenTransaction,
  EpcPoQuoteAuditLog,
} = require('../../admin-panel/models/india_solarshop_db');
const poQuoteSvc = require('../../admin-panel/services/epc.po.quote.service');

function resolveActorContext(req) {
  const isAdminUser =
    req.user &&
    (req.user.role || req.user.role_id || req.user.panel_id || typeof req.user.is_super_admin === 'boolean') &&
    !req.account_id &&
    !req.user.account_id &&
    !req.reseller_id &&
    !req.bde_id;

  if (isAdminUser) {
    return {
      role: 'admin',
      id: req.user._id || req.user.id,
      name: req.user.full_name || req.user.name || 'Admin',
    };
  }
  if (req.bde_id || req.bde) {
    return {
      role: 'bde',
      id: req.bde_id || req.bde?._id,
      name: req.bde?.full_name || req.bde?.name || 'BDE Partner',
      mobile: req.bde?.mobile || null,
      email: req.bde?.email || null,
    };
  }
  if (req.reseller_id || req.reseller) {
    return {
      role: 'franchisee',
      id: req.reseller_id || req.reseller?._id,
      name: req.reseller?.business_name || req.reseller?.name || 'Franchisee Partner',
      mobile: req.reseller?.mobile || null,
      email: req.reseller?.email || null,
    };
  }
  return {
    role: 'epc',
    id: req.account_id || req.user?.account_id || req.user?.id || req.user?._id,
    name: req.user?.company_name || req.user?.name || 'EPC Buyer',
    mobile: req.user?.mobile || null,
    email: req.user?.email || null,
  };
}

/** GET /preview-terms?kit_id=...&qty=... */
exports.preview_po_terms = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const { kit_id, qty, quantity, franchisee_id } = req.query;
    const resolvedFranchiseeId =
      franchisee_id || (actor.role === 'franchisee' ? actor.id : null);

    const data = await poQuoteSvc.previewPoTerms({
      kit_id,
      quantity: Number(qty || quantity || 0),
      franchisee_id: resolvedFranchiseeId,
    });

    return res.json({ status: 'success', success: true, data });
  } catch (err) {
    console.error('[epc.po.quotes] preview_po_terms:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** POST /request */
exports.submit_po_quote_request = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    let source_channel = 'epc_store';
    let epc_id = req.body.epc_id;
    let franchisee_id = req.body.franchisee_id || null;
    let bde_id = req.body.bde_id || null;

    if (actor.role === 'epc') {
      source_channel = 'epc_store';
      epc_id = actor.id;
    } else if (actor.role === 'franchisee') {
      source_channel = 'franchisee_portal';
      franchisee_id = actor.id;
    } else if (actor.role === 'bde') {
      source_channel = 'bde_portal';
      bde_id = actor.id;
    }

    const doc = await poQuoteSvc.submitPoQuoteRequest({
      source_channel,
      epc_id,
      franchisee_id,
      bde_id,
      initiator_snapshot: {
        role: actor.role,
        name: actor.name,
        mobile: actor.mobile || null,
        email: actor.email || null,
      },
      combo_kit_id: req.body.combo_kit_id || req.body.kit_id,
      expected_quantity: req.body.expected_quantity || req.body.quantity,
      project_name: req.body.project_name,
      project_location: req.body.project_location || {
        state_id: req.body.state_id || null,
        state_name: req.body.state_name || null,
        district_id: req.body.district_id || null,
        district_name: req.body.district_name || null,
        city: req.body.city || null,
        pincode: req.body.pincode || null,
      },
      tender_reference_number: req.body.tender_reference_number || null,
      expected_procurement_date: req.body.expected_procurement_date || null,
      required_delivery_timeline: req.body.required_delivery_timeline || null,
      additional_requirements: req.body.additional_requirements || null,
      wants_trial_kit: Boolean(req.body.wants_trial_kit),
      epc_overrides: {
        company_name: req.body.epc_company_name,
        contact_person: req.body.contact_person,
        mobile: req.body.mobile,
        email: req.body.email,
      },
      actor_id: actor.id,
      actor_role: actor.role,
      actor_name: actor.name,
    });

    return res.status(201).json({
      status: 'success',
      success: true,
      message:
        'Your bulk PO quotation request has been submitted successfully. Our Admin team will review your requirement and share the special bulk pricing and token payment terms.',
      data: doc,
    });
  } catch (err) {
    console.error('[epc.po.quotes] submit_po_quote_request:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** GET /my-requests (EPC) or GET / (Franchisee / BDE) */
exports.list_my_po_quote_requests = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const filter = { deleted_at: null };

    if (actor.role === 'epc') {
      filter.epc_id = actor.id;
    } else if (actor.role === 'franchisee') {
      filter.franchisee_id = actor.id;
    } else if (actor.role === 'bde') {
      filter.bde_id = actor.id;
    }

    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const rx = new RegExp(req.query.search.trim(), 'i');
      filter.$or = [
        { request_id: rx },
        { project_name: rx },
        { tender_reference_number: rx },
        { 'kit_snapshot.kit_name': rx },
        { 'epc_snapshot.company_name': rx },
      ];
    }

    const items = await EpcPoQuoteRequest.find(filter)
      .sort({ created_at: -1 })
      .limit(150)
      .lean();

    return res.json({ status: 'success', success: true, data: items });
  } catch (err) {
    console.error('[epc.po.quotes] list_my_po_quote_requests:', err.message);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/** GET /:id */
exports.get_po_quote_request_detail = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const { id } = req.params;
    const doc = await EpcPoQuoteRequest.findOne({ _id: id, deleted_at: null }).lean();
    if (!doc) return res.status(404).json({ status: 'error', message: 'PO Quote Request not found' });

    if (actor.role === 'epc' && doc.epc_id.toString() !== actor.id.toString()) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }
    if (actor.role === 'franchisee' && doc.franchisee_id?.toString() !== actor.id.toString()) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }
    if (actor.role === 'bde' && doc.bde_id?.toString() !== actor.id.toString()) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }

    const [transactions, audit_logs] = await Promise.all([
      EpcPoTokenTransaction.find({ po_quote_request_id: doc._id }).sort({ created_at: -1 }).lean(),
      EpcPoQuoteAuditLog.find({ po_quote_request_id: doc._id }).sort({ created_at: -1 }).lean(),
    ]);

    return res.json({
      status: 'success',
      success: true,
      data: { ...doc, transactions, audit_logs },
    });
  } catch (err) {
    console.error('[epc.po.quotes] get_po_quote_request_detail:', err.message);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/** POST /:id/accept (EPC accepts approved/revised quote) */
exports.accept_po_quote = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await EpcPoQuoteRequest.findOne({ _id: req.params.id, deleted_at: null });
    if (!doc) return res.status(404).json({ status: 'error', message: 'PO Quote Request not found' });
    if (actor.role === 'epc' && doc.epc_id.toString() !== actor.id.toString()) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }

    const oldStatus = doc.status;
    doc.epc_accepted_at = new Date();
    if (!doc.token_settings?.token_required) {
      doc.status = 'TOKEN_RECEIVED';
      await doc.save();
      const fpoOrder = await poQuoteSvc.initiateFpoOrderFromQuote(doc, actor);
      return res.json({ status: 'success', success: true, data: doc, fpoOrder });
    }

    doc.status = 'TOKEN_PENDING';
    await doc.save();

    await poQuoteSvc.writePoQuoteAudit({
      po_quote_request_id: doc._id,
      request_id: doc.request_id,
      epc_id: doc.epc_id,
      action: 'QUOTE_ACCEPTED_BY_EPC',
      old_status: oldStatus,
      new_status: doc.status,
      performed_by: actor.id,
      performed_by_role: actor.role,
      performed_by_name: actor.name,
      reason: 'EPC accepted commercial quotation terms',
    });

    return res.json({ status: 'success', success: true, data: doc });
  } catch (err) {
    console.error('[epc.po.quotes] accept_po_quote:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** POST /:id/submit-token */
exports.submit_token_payment = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const result = await poQuoteSvc.submitTokenPayment({
      id: req.params.id,
      epc_id: actor.role === 'epc' ? actor.id : null,
      payment_mode: req.body.payment_mode,
      amount_paise: req.body.amount_paise != null ? Number(req.body.amount_paise) : (req.body.amount_inr ? Math.round(Number(req.body.amount_inr) * 100) : undefined),
      transaction_reference: req.body.transaction_reference,
      payment_date: req.body.payment_date,
      bank_name: req.body.bank_name,
      proof_url: req.body.proof_url,
      remarks: req.body.remarks,
      actor,
    });

    return res.status(201).json({
      status: 'success',
      success: true,
      message: 'Token payment details submitted for verification.',
      data: result,
    });
  } catch (err) {
    console.error('[epc.po.quotes] submit_token_payment:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** GET /:id/pdf */
exports.download_po_quote_pdf = async (req, res) => {
  try {
    const doc = await EpcPoQuoteRequest.findOne({ _id: req.params.id, deleted_at: null }).lean();
    if (!doc) return res.status(404).json({ status: 'error', message: 'PO Quote Request not found' });

    const buffer = await poQuoteSvc.generatePoQuotePdfBuffer(doc);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="SolarKits-PO-Quote-${doc.request_id}.pdf"`);
    return res.send(buffer);
  } catch (err) {
    console.error('[epc.po.quotes] download_po_quote_pdf:', err.message);
    return res.status(500).json({ status: 'error', message: 'Failed to generate PDF' });
  }
};

// ── ADMIN ENDPOINTS ────────────────────────────────────────────────────────────

/** GET /admin-api/quote-settings/po-quotes */
exports.admin_list_po_quote_requests = async (req, res) => {
  try {
    const {
      source_channel,
      status,
      search,
      state_name,
      tender_reference,
      from_date,
      to_date,
      limit = 100,
    } = req.query;

    const baseFilter = { deleted_at: null };
    const filter = { ...baseFilter };

    if (source_channel && ['epc_store', 'bde_portal', 'franchisee_portal'].includes(source_channel)) {
      filter.source_channel = source_channel;
    }
    if (status) filter.status = status;
    if (state_name) filter['project_location.state_name'] = new RegExp(state_name.trim(), 'i');
    if (tender_reference) filter.tender_reference_number = new RegExp(tender_reference.trim(), 'i');
    if (from_date || to_date) {
      filter.created_at = {};
      if (from_date) filter.created_at.$gte = new Date(from_date);
      if (to_date) filter.created_at.$lte = new Date(new Date(to_date).setHours(23, 59, 59, 999));
    }
    if (search) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$or = [
        { request_id: rx },
        { project_name: rx },
        { tender_reference_number: rx },
        { 'epc_snapshot.company_name': rx },
        { 'kit_snapshot.kit_name': rx },
      ];
    }

    const [items, channelAgg, statusAgg] = await Promise.all([
      EpcPoQuoteRequest.find(filter).sort({ created_at: -1 }).limit(Number(limit) || 100).lean(),
      EpcPoQuoteRequest.aggregate([
        { $match: baseFilter },
        {
          $group: {
            _id: '$source_channel',
            total: { $sum: 1 },
            pending: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['REQUEST_SUBMITTED', 'PENDING_ADMIN_REVIEW', 'PAYMENT_UNDER_VERIFICATION']] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      EpcPoQuoteRequest.aggregate([
        { $match: source_channel ? { ...baseFilter, source_channel } : baseFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const channel_counts = {
      all: 0,
      epc_store: { total: 0, pending: 0 },
      bde_portal: { total: 0, pending: 0 },
      franchisee_portal: { total: 0, pending: 0 },
    };
    channelAgg.forEach((c) => {
      channel_counts.all += c.total;
      if (channel_counts[c._id]) {
        channel_counts[c._id] = { total: c.total, pending: c.pending };
      }
    });

    const byStatus = {};
    let totalInTab = 0;
    statusAgg.forEach((s) => {
      byStatus[s._id] = s.count;
      totalInTab += s.count;
    });

    const summary = {
      total: totalInTab,
      pending_review: (byStatus.REQUEST_SUBMITTED || 0) + (byStatus.PENDING_ADMIN_REVIEW || 0),
      under_discussion: byStatus.UNDER_DISCUSSION || 0,
      quote_generated: byStatus.QUOTE_PREPARED || 0,
      awaiting_epc: (byStatus.QUOTE_SHARED || 0) + (byStatus.AWAITING_EPC_ACCEPTANCE || 0) + (byStatus.REVISED_QUOTE || 0),
      token_pending: (byStatus.TOKEN_PENDING || 0) + (byStatus.PAYMENT_SUBMITTED || 0) + (byStatus.PAYMENT_UNDER_VERIFICATION || 0),
      token_received: byStatus.TOKEN_RECEIVED || 0,
      po_initiated: byStatus.PO_INITIATED || 0,
      expired: byStatus.QUOTE_EXPIRED || 0,
      rejected: (byStatus.REQUEST_REJECTED || 0) + (byStatus.REQUEST_CANCELLED || 0),
    };

    return res.json({
      status: 'success',
      success: true,
      data: {
        requests: items,
        channel_counts,
        summary,
      },
    });
  } catch (err) {
    console.error('[epc.po.quotes] admin_list_po_quote_requests:', err.message);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/** POST /admin-api/quote-settings/po-quotes/:id/configure */
exports.admin_configure_and_share_quote = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await poQuoteSvc.adminConfigureAndShareQuote({
      id: req.params.id,
      payload: req.body,
      actor,
    });
    return res.json({
      status: 'success',
      success: true,
      message: req.body.share_now
        ? 'Approved PO Quotation shared with EPC and price locked.'
        : 'PO Quotation draft saved.',
      data: doc,
    });
  } catch (err) {
    console.error('[epc.po.quotes] admin_configure_and_share_quote:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** PUT /admin-api/quote-settings/po-quotes/:id/status */
exports.admin_update_status = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const { status, reason } = req.body;
    const doc = await EpcPoQuoteRequest.findOne({ _id: req.params.id, deleted_at: null });
    if (!doc) return res.status(404).json({ status: 'error', message: 'PO Quote Request not found' });

    const oldStatus = doc.status;
    doc.status = status;
    if (status === 'REQUEST_REJECTED') doc.rejection_reason = reason || 'Rejected by Admin';
    if (status === 'REQUEST_CANCELLED') {
      doc.cancellation_reason = reason || 'Cancelled by Admin';
      doc.reminder_settings.stopped_reason = 'REQUEST_CANCELLED';
      doc.reminder_settings.stopped_at = new Date();
    }
    await doc.save();

    await poQuoteSvc.writePoQuoteAudit({
      po_quote_request_id: doc._id,
      request_id: doc.request_id,
      epc_id: doc.epc_id,
      action: `STATUS_${status}`,
      old_status: oldStatus,
      new_status: status,
      performed_by: actor.id,
      performed_by_role: 'admin',
      performed_by_name: actor.name,
      reason: reason || null,
    });

    return res.json({ status: 'success', success: true, data: doc });
  } catch (err) {
    console.error('[epc.po.quotes] admin_update_status:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** POST /admin-api/quote-settings/po-quotes/:id/extend-validity */
exports.admin_extend_validity = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await poQuoteSvc.adminExtendValidity({
      id: req.params.id,
      new_valid_until: req.body.new_valid_until,
      extend_days: req.body.extend_days,
      reason: req.body.reason,
      actor,
    });
    return res.json({
      status: 'success',
      success: true,
      message: 'Quotation validity extended successfully.',
      data: doc,
    });
  } catch (err) {
    console.error('[epc.po.quotes] admin_extend_validity:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};

/** POST /admin-api/quote-settings/po-quotes/transactions/:txId/verify */
exports.admin_verify_token_payment = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const result = await poQuoteSvc.verifyTokenPayment({
      transaction_id: req.params.txId,
      action: req.body.action === 'REJECT' ? 'REJECT' : 'APPROVE',
      rejection_reason: req.body.rejection_reason,
      actor,
    });
    return res.json({
      status: 'success',
      success: true,
      message:
        req.body.action === 'REJECT'
          ? 'Token payment proof rejected.'
          : `Token verified and PO Order ${result.fpoOrder?.po_number || ''} initiated!`,
      data: result,
    });
  } catch (err) {
    console.error('[epc.po.quotes] admin_verify_token_payment:', err.message);
    return res.status(400).json({ status: 'error', message: err.message });
  }
};
