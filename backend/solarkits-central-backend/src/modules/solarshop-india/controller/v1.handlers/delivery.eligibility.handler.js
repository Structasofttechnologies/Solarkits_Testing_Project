'use strict';

const eligibilitySvc = require('../../../admin-panel/services/deliveryEligibility.service');
const poLockSvc = require('../../../admin-panel/services/poWarehouseLock.service');
const {
  OrderAddressChangeRequest,
  PoDeliveryAmendment,
} = require('../../../admin-panel/models/india_solarshop_db');

function resolveActor(req) {
  const isAdminRoute = Boolean(
    req.originalUrl?.startsWith('/admin-api') || req.baseUrl?.includes('/admin-api')
  );
  if (req.admin || req.cmsUser || isAdminRoute) {
    const u = req.admin || req.cmsUser || req.user || {};
    return { id: u._id || u.id || null, role: 'admin', name: u.full_name || u.name || u.email || 'Admin' };
  }
  if (req.bde || req.bde_id) {
    const u = req.bde || {};
    return { id: req.bde_id || u._id || u.id || null, role: 'bde', name: u.full_name || u.name || u.email || 'BDE' };
  }
  if (req.reseller || req.reseller_id) {
    const u = req.reseller || {};
    return {
      id: req.reseller_id || u._id || u.id || null,
      role: 'franchisee',
      name: u.business_name || u.company_name || u.name || 'Franchisee',
    };
  }
  const u = req.epc || req.user || {};
  return {
    id: req.account_id || u.account_id || u._id || u.id || null,
    role: 'epc',
    name: u.company_name || u.name || u.email || 'EPC Buyer',
  };
}

function handleErr(res, err) {
  return res.status(err.statusCode || 500).json({
    success: false,
    status: 'error',
    code: err.code || undefined,
    message: err.message || 'Internal server error',
  });
}

/**
 * GET /delivery-eligibility/loose
 * Universal endpoint returning EPC's verified GST states, locked GST-state warehouse, and warehouse PINs.
 */
exports.get_loose_eligibility = async (req, res) => {
  try {
    const actor = resolveActor(req);
    const epcId = actor.role === 'epc' ? actor.id : req.query.epc_id;
    const data = await eligibilitySvc.getLooseCheckoutEligibilityPayload({
      epc_id: epcId,
      state_id: req.query.state_id || null,
      state_name: req.query.state_name || null,
    });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleErr(res, err);
  }
};

/**
 * GET /delivery-eligibility/warehouses
 * Returns active delivery warehouses (all states for PO quote cross-state entry, or filtered by state_id)
 * plus EPC's GST state snapshot when epc_id/auth is available.
 */
exports.get_po_warehouses = async (req, res) => {
  try {
    const actor = resolveActor(req);
    const epcId = actor.role === 'epc' ? actor.id : req.query.epc_id || null;
    const [warehouses, gstInfo] = await Promise.all([
      eligibilitySvc.getActiveCompanyWarehouses({
        state_id: req.query.state_id || null,
        state_name: req.query.state_name || null,
        order_type: req.query.order_type || 'po',
      }),
      epcId ? eligibilitySvc.getEpcVerifiedGstStates(epcId) : Promise.resolve(null),
    ]);
    return res.json({
      success: true,
      status: 'success',
      data: {
        warehouses,
        epc_gst_snapshot: gstInfo
          ? {
              primary_state_id: gstInfo.primary_state_id,
              primary_state_name: gstInfo.primary_state_name,
              primary_gstin: gstInfo.primary_gstin,
              registered_states: gstInfo.registered_states,
            }
          : null,
      },
    });
  } catch (err) {
    return handleErr(res, err);
  }
};

/**
 * GET /delivery-eligibility/pincodes?warehouse_id=...&state_id=...&order_type=...
 * Strictly returns serviceable PIN codes of the selected/locked warehouse.
 */
exports.get_warehouse_pincodes = async (req, res) => {
  try {
    const { warehouse_id, state_id, district_id, order_type } = req.query;
    if (!warehouse_id) {
      return res.status(400).json({ success: false, message: 'warehouse_id is required.' });
    }
    const data = await eligibilitySvc.getWarehouseServiceablePincodes(warehouse_id, {
      state_id: state_id || null,
      district_id: district_id || null,
      order_type: order_type || null,
    });
    return res.json({ success: true, status: 'success', data });
  } catch (err) {
    return handleErr(res, err);
  }
};

/** POST /orders/:id/address-change-request (Loose post-confirmation address change request) */
exports.submit_loose_address_change = async (req, res) => {
  try {
    const actor = resolveActor(req);
    const doc = await poLockSvc.submitOrderAddressChangeRequest({
      orderId: req.params.id,
      proposed_address: req.body.proposed_address || req.body,
      reason: req.body.reason,
      actor,
    });
    return res.status(201).json({
      success: true,
      status: 'success',
      message: `Address change request ${doc.request_number} submitted for Admin approval.`,
      data: doc,
    });
  } catch (err) {
    return handleErr(res, err);
  }
};

exports.list_order_address_changes = async (req, res) => {
  try {
    const items = await OrderAddressChangeRequest.find({ order_id: req.params.id })
      .sort({ created_at: -1 })
      .lean();
    return res.json({ success: true, status: 'success', data: items });
  } catch (err) {
    return handleErr(res, err);
  }
};

/** POST /po/:id/delivery-amendment (Formal Bulk/PO Delivery Amendment) */
exports.submit_po_amendment = async (req, res) => {
  try {
    const actor = resolveActor(req);
    const doc = await poLockSvc.submitPoDeliveryAmendment({
      fpoId: req.params.id,
      proposed_location: req.body.proposed_location || req.body,
      reason: req.body.reason,
      supporting_doc_url: req.body.supporting_doc_url || null,
      actor,
    });
    return res.status(201).json({
      success: true,
      status: 'success',
      message: `PO Delivery Amendment ${doc.amendment_number} submitted for Admin review.`,
      data: doc,
    });
  } catch (err) {
    return handleErr(res, err);
  }
};

exports.list_po_amendments = async (req, res) => {
  try {
    const items = await PoDeliveryAmendment.find({ fpo_order_id: req.params.id })
      .sort({ created_at: -1 })
      .lean();
    return res.json({ success: true, status: 'success', data: items });
  } catch (err) {
    return handleErr(res, err);
  }
};

/** Admin: list & review PO Delivery Amendments */
exports.admin_list_po_amendments = async (req, res) => {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
    if (req.query.fpo_order_id) filter.fpo_order_id = req.query.fpo_order_id;
    const items = await PoDeliveryAmendment.find(filter)
      .populate('epc_id', 'name company_name email whatsapp gstin state_name')
      .sort({ created_at: -1 })
      .limit(100)
      .lean();
    return res.json({ success: true, status: 'success', data: items });
  } catch (err) {
    return handleErr(res, err);
  }
};

exports.admin_review_po_amendment = async (req, res) => {
  try {
    const adminActor = resolveActor(req);
    const doc = await poLockSvc.reviewPoDeliveryAmendment({
      amendmentId: req.params.amendmentId,
      decision: req.body.decision || req.body.status,
      revised_freight_paise: req.body.revised_freight_paise,
      tax_review_status: req.body.tax_review_status,
      tax_type: req.body.tax_type,
      tax_review_notes: req.body.tax_review_notes,
      review_remarks: req.body.review_remarks,
      adminActor,
    });
    return res.json({
      success: true,
      status: 'success',
      message: `Amendment ${doc.amendment_number} marked as ${doc.status}.`,
      data: doc,
    });
  } catch (err) {
    return handleErr(res, err);
  }
};

/** Admin: list & review Loose Address Change Requests */
exports.admin_list_address_changes = async (req, res) => {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
    const items = await OrderAddressChangeRequest.find(filter)
      .populate('epc_id', 'name company_name email whatsapp gstin state_name')
      .sort({ created_at: -1 })
      .limit(100)
      .lean();
    return res.json({ success: true, status: 'success', data: items });
  } catch (err) {
    return handleErr(res, err);
  }
};

exports.admin_review_address_change = async (req, res) => {
  try {
    const adminActor = resolveActor(req);
    const doc = await poLockSvc.reviewOrderAddressChangeRequest({
      requestId: req.params.requestId,
      decision: req.body.decision || req.body.status,
      review_remarks: req.body.review_remarks,
      adminActor,
    });
    return res.json({
      success: true,
      status: 'success',
      message: `Address change request ${doc.request_number} marked as ${doc.status}.`,
      data: doc,
    });
  } catch (err) {
    return handleErr(res, err);
  }
};
