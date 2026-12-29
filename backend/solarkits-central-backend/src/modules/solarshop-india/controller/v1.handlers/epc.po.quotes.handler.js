'use strict';

const service = require('../../services/epc.po.quote.service');

function resolveActorContext(req) {
  const isAdminRoute = Boolean(
    req.originalUrl?.startsWith('/admin-api') || req.baseUrl?.includes('/admin-api')
  );
  if (req.admin || req.cmsUser || isAdminRoute) {
    const u = req.admin || req.cmsUser || req.user || {};
    return { id: u._id || u.id || null, role: 'admin', name: u.name || u.email || 'Admin' };
  }
  if (req.bde) {
    return { id: req.bde._id || req.bde.id || null, role: 'bde', name: req.bde.name || req.bde.email || 'BDE' };
  }
  if (req.reseller) {
    return {
      id: req.reseller._id || req.reseller.id || null,
      role: 'franchisee',
      name: req.reseller.company_name || req.reseller.name || 'Franchisee',
    };
  }
  if (req.epc || req.user) {
    const u = req.epc || req.user;
    const r = String(u.role || '').toLowerCase();
    if (r === 'admin' || r === 'super_admin' || r === 'superadmin' || u.is_admin) {
      return { id: u._id || u.id || null, role: 'admin', name: u.name || u.email || 'Admin' };
    }
    return {
      id: req.account_id || u.account_id || u._id || u.id || null,
      role: 'epc',
      name: u.company_name || u.name || u.email || 'EPC',
    };
  }
  return { id: null, role: 'epc', name: 'Guest' };
}

function handleError(res, err) {
  const code = err.statusCode || 500;
  return res.status(code).json({
    success: false,
    status: 'error',
    message: err.message || 'Internal server error',
  });
}

const preview_po_terms = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const { kit_id, quantity, franchisee_id, state_id } = req.query;
    const resolvedFranchiseeId = franchisee_id || (actor.role === 'franchisee' ? actor.id : null);
    const data = await service.previewPoTerms({
      kit_id,
      quantity,
      franchisee_id: resolvedFranchiseeId,
      state_id,
    });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleError(res, err);
  }
};

const list_govt_tenders = async (req, res) => {
  try {
    const { state_id, combo_kit_id, capacity_kw } = req.query;
    const data = await service.listGovtTenderSchemes({ state_id, combo_kit_id, capacity_kw });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleError(res, err);
  }
};

const create_po_quote_request = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await service.submitPoQuoteRequest({ payload: req.body, actor });
    return res.status(201).json({
      success: true,
      status: 'success',
      message: `PO Quote Request ${doc.request_id} submitted successfully`,
      data: doc,
    });
  } catch (err) {
    return handleError(res, err);
  }
};

const list_po_quote_requests = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const { page, limit, status, source_channel, search } = req.query;
    const filter = {};

    if (actor.role === 'epc') {
      filter.epc_id = actor.id;
    } else if (actor.role === 'bde' && actor.id) {
      filter.bde_id = actor.id;
    } else if (actor.role === 'franchisee' && actor.id) {
      filter.franchisee_id = actor.id;
    } else if (source_channel && source_channel !== 'all') {
      filter.source_channel = source_channel;
    }

    if (status && status !== 'all') filter.status = status;
    if (search && search.trim()) {
      const s = search.trim();
      filter.$or = [
        { request_id: { $regex: s, $options: 'i' } },
        { company_name: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { kit_name: { $regex: s, $options: 'i' } },
      ];
    }

    const data = await service.listPoQuoteRequests({ filter, page, limit });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleError(res, err);
  }
};

const get_po_quote_request = async (req, res) => {
  try {
    const data = await service.getPoQuoteRequestById({ id: req.params.id });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleError(res, err);
  }
};

const download_po_quote_pdf = async (req, res) => {
  try {
    const data = await service.getPoQuoteRequestById({ id: req.params.id });
    return res.json({
      success: true,
      status: 'success',
      data,
    });
  } catch (err) {
    return handleError(res, err);
  }
};

const configure_po_quote = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await service.adminConfigureAndShareQuote({
      id: req.params.id,
      payload: req.body,
      actor,
    });
    return res.json({
      success: true,
      status: 'success',
      message: req.body.share_now ? 'PO Quote configured and shared' : 'PO Quote draft saved',
      data: doc,
    });
  } catch (err) {
    return handleError(res, err);
  }
};

const update_po_quote_status = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await service.updatePoQuoteStatus({
      id: req.params.id,
      status: req.body.status,
      reason: req.body.reason,
      actor,
    });
    return res.json({ success: true, status: 'success', data: doc });
  } catch (err) {
    return handleError(res, err);
  }
};

const extend_po_quote_validity = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await service.extendPoQuoteValidity({
      id: req.params.id,
      additional_days: req.body.additional_days,
      new_valid_until: req.body.new_valid_until,
      reason: req.body.reason,
      actor,
    });
    return res.json({ success: true, status: 'success', data: doc });
  } catch (err) {
    return handleError(res, err);
  }
};

const accept_po_quote = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const doc = await service.epcAcceptQuote({ id: req.params.id, actor });
    return res.json({ success: true, status: 'success', message: 'Quote accepted', data: doc });
  } catch (err) {
    return handleError(res, err);
  }
};

const submit_po_token_payment = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const proofUrl = req.files?.[0]?.path || req.body.proof_url || null;
    const result = await service.submitTokenPayment({
      id: req.params.id,
      payload: { ...req.body, proof_url: proofUrl },
      actor,
    });
    return res.json({
      success: true,
      status: 'success',
      message: 'Token payment submitted for admin verification',
      data: result,
    });
  } catch (err) {
    return handleError(res, err);
  }
};

const verify_po_token_payment = async (req, res) => {
  try {
    const actor = resolveActorContext(req);
    const result = await service.adminVerifyTokenPayment({
      txId: req.params.txId,
      decision: req.body.decision || req.body.status,
      notes: req.body.notes,
      actor,
    });
    return res.json({
      success: true,
      status: 'success',
      message: result.fpo_order
        ? `Token verified & PO Order ${result.fpo_order.po_number} initiated`
        : 'Token payment decision recorded',
      data: result,
    });
  } catch (err) {
    return handleError(res, err);
  }
};

module.exports = {
  preview_po_terms,
  list_govt_tenders,
  create_po_quote_request,
  list_po_quote_requests,
  get_po_quote_request,
  download_po_quote_pdf,
  configure_po_quote,
  update_po_quote_status,
  extend_po_quote_validity,
  accept_po_quote,
  submit_po_token_payment,
  verify_po_token_payment,
};
