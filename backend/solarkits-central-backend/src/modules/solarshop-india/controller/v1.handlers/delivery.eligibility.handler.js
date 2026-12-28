'use strict';

const eligibilitySvc = require('../../../admin-panel/services/deliveryEligibility.service');
const poLockSvc = require('../../../admin-panel/services/poWarehouseLock.service');
const {
  OrderAddressChangeRequest,
  PoDeliveryAmendment,
  FpoOrder,
  EpcOrder,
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
      .populate('epc_id', 'name email whatsapp registered_whatsapp gstin gstin_trade_name gstin_legal_name state_name district_name address pincode')
      .populate('on_behalf_of_epc_id', 'name email whatsapp registered_whatsapp gstin gstin_trade_name gstin_legal_name state_name district_name')
      .populate('fpo_order_id', 'po_number status created_at total_booked_quantity fulfilled_quantity remaining_quantity grand_total_paise customer_details created_by_role creator_name items.item_name items.quantity')
      .sort({ created_at: -1 })
      .limit(100)
      .lean();

    const poIds = [...new Set(items.map((i) => String(i.fpo_order_id?._id || i.fpo_order_id || '')).filter(Boolean))];
    const epcIds = [...new Set(items.map((i) => String(i.epc_id?._id || i.epc_id || '')).filter(Boolean))];

    const [childFpos, epcDirectOrders, epcParentFpos] = await Promise.all([
      poIds.length > 0 && FpoOrder
        ? FpoOrder.find({ parent_po_id: { $in: poIds }, deleted_at: null })
            .select('parent_po_id po_number status total_quantity items.item_name items.quantity grand_total_paise delivery_location.warehouse_name delivery_location.state_name delivery_location.district_name delivery_address.district_name delivery_address.state_name created_at')
            .sort({ created_at: -1 })
            .lean()
        : [],
      epcIds.length > 0 && EpcOrder
        ? EpcOrder.find({ epc_id: { $in: epcIds } })
            .select('epc_id order_number order_type order_status grand_total_paise items.item_name items.quantity delivery_address.district_name delivery_address.state_name created_at')
            .sort({ created_at: -1 })
            .limit(100)
            .lean()
        : [],
      epcIds.length > 0 && FpoOrder
        ? FpoOrder.find({ epc_id: { $in: epcIds }, parent_po_id: null, deleted_at: null })
            .select('epc_id po_number status total_booked_quantity fulfilled_quantity remaining_quantity total_quantity grand_total_paise items.item_name items.quantity delivery_location.district_name delivery_location.state_name delivery_address.district_name delivery_address.state_name created_at')
            .sort({ created_at: -1 })
            .limit(100)
            .lean()
        : [],
    ]);

    const childByPo = new Map();
    childFpos.forEach((c) => {
      const pid = String(c.parent_po_id || '');
      if (!childByPo.has(pid)) childByPo.set(pid, []);
      childByPo.get(pid).push({
        number: c.po_number,
        type_label: 'PO Drawdown',
        status: c.status,
        qty: c.total_quantity || (c.items || []).reduce((s, it) => s + (it.quantity || 0), 0),
        amount_inr: Math.round((c.grand_total_paise || 0) / 100),
        location: [
          c.delivery_location?.district_name || c.delivery_address?.district_name,
          c.delivery_location?.state_name || c.delivery_address?.state_name,
        ].filter(Boolean).join(', '),
        warehouse: c.delivery_location?.warehouse_name || null,
        item_name: c.items?.[0]?.item_name || 'Solar Kit',
        created_at: c.created_at,
      });
    });

    const ordersByEpc = new Map();
    const pushEpcOrder = (epcIdStr, entry) => {
      if (!epcIdStr) return;
      if (!ordersByEpc.has(epcIdStr)) ordersByEpc.set(epcIdStr, []);
      ordersByEpc.get(epcIdStr).push(entry);
    };

    epcDirectOrders.forEach((o) => {
      pushEpcOrder(String(o.epc_id || ''), {
        number: o.order_number,
        type_label: o.order_type === 'loose_order' ? 'Loose Order' : o.order_type === 'trial_order' ? 'Trial Order' : 'Direct Order',
        status: (o.order_status || 'pending').toUpperCase(),
        qty: (o.items || []).reduce((s, it) => s + (it.quantity || 0), 0),
        amount_inr: Math.round((o.grand_total_paise || 0) / 100),
        location: [o.delivery_address?.district_name, o.delivery_address?.state_name].filter(Boolean).join(', '),
        item_name: o.items?.[0]?.item_name || 'Solar Kit',
        created_at: o.created_at,
      });
    });

    epcParentFpos.forEach((p) => {
      pushEpcOrder(String(p.epc_id || ''), {
        number: p.po_number,
        type_label: 'Master PO',
        status: p.status,
        qty: p.total_booked_quantity || p.total_quantity || (p.items || []).reduce((s, it) => s + (it.quantity || 0), 0),
        amount_inr: Math.round((p.grand_total_paise || 0) / 100),
        location: [
          p.delivery_location?.district_name || p.delivery_address?.district_name,
          p.delivery_location?.state_name || p.delivery_address?.state_name,
        ].filter(Boolean).join(', '),
        item_name: p.items?.[0]?.item_name || 'Solar Kit',
        created_at: p.created_at,
      });
    });

    const enriched = items.map((a) => {
      const poObj = typeof a.fpo_order_id === 'object' && a.fpo_order_id ? a.fpo_order_id : null;
      const poIdStr = String(poObj?._id || a.fpo_order_id || '');
      const epcIdStr = String(a.epc_id?._id || a.epc_id || '');
      const drawdowns = childByPo.get(poIdStr) || [];
      const epcHist = (ordersByEpc.get(epcIdStr) || []).filter((h) => h.number !== a.po_number);
      const seen = new Set();
      const previous_orders = [...drawdowns, ...epcHist]
        .filter((entry) => {
          if (!entry.number || seen.has(entry.number)) return false;
          seen.add(entry.number);
          return true;
        })
        .sort((x, y) => new Date(y.created_at || 0) - new Date(x.created_at || 0))
        .slice(0, 8);

      return {
        ...a,
        po_summary: poObj
          ? {
              po_number: poObj.po_number,
              status: poObj.status,
              total_booked_quantity: poObj.total_booked_quantity || 0,
              fulfilled_quantity: poObj.fulfilled_quantity || 0,
              remaining_quantity: poObj.remaining_quantity ?? poObj.total_booked_quantity ?? 0,
              grand_total_inr: Math.round((poObj.grand_total_paise || 0) / 100),
              item_name: poObj.items?.[0]?.item_name || 'Solar Kit',
              created_at: poObj.created_at,
            }
          : null,
        previous_orders,
      };
    });

    return res.json({ success: true, status: 'success', data: enriched });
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
