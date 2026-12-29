'use strict';

const mongoose = require('mongoose');
const {
  EpcOrder,
  FpoOrder,
  EpcPoQuoteRequest,
  OrderAddressChangeRequest,
  PoDeliveryAmendment,
} = require('../models/india_solarshop_db');
const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { GeoLevel2 } = require('../models/geolocation_db');
const {
  resolveGeoState,
  getEpcVerifiedGstStates,
  getActiveCompanyWarehouses,
  getWarehouseServiceablePincodes,
} = require('./deliveryEligibility.service');

async function generateSequenceNumber(Model, field, prefix) {
  const year = new Date().getFullYear();
  const fullPrefix = `${prefix}-${year}-`;
  const last = await Model.findOne({ [field]: { $regex: `^${fullPrefix}` } })
    .sort({ [field]: -1 })
    .select(field)
    .lean();
  const lastSeq = last?.[field] ? parseInt(String(last[field]).split('-').pop(), 10) : 0;
  const nextSeq = Number.isFinite(lastSeq) ? lastSeq + 1 : 1;
  return `${fullPrefix}${String(nextSeq).padStart(5, '0')}`;
}

function normalizeActor(actor = {}, fallbackEpcId = null) {
  const roleMap = {
    epc: 'epc',
    bde: 'bde',
    franchisee: 'reseller',
    reseller: 'reseller',
    admin: 'admin',
  };
  const acted_by_type = roleMap[String(actor?.role || 'epc').toLowerCase()] || 'epc';
  return {
    acted_by_type,
    acted_by_id: actor?.id && mongoose.Types.ObjectId.isValid(actor.id) ? actor.id : null,
    acted_by_name: actor?.name || null,
    on_behalf_of_epc_id:
      fallbackEpcId && mongoose.Types.ObjectId.isValid(fallbackEpcId) ? fallbackEpcId : null,
  };
}

/**
 * Quote-time warehouse capture & cross-state computation (identical across EPC, BDE, Reseller portals).
 */
async function resolveAndBuildQuoteDeliveryContext({
  epc_id = null,
  requested_warehouse_id = null,
  delivery_location = {},
  project_location = {},
  actor = {},
} = {}) {
  const gstInfo = await getEpcVerifiedGstStates(epc_id);
  const epc_profile_gst_state_snapshot = {
    primary_state_id: gstInfo.primary_state_id || null,
    primary_state_name: gstInfo.primary_state_name || null,
    primary_gstin: gstInfo.primary_gstin || null,
    registered_states: (gstInfo.registered_states || []).map((s) => ({
      state_id: s.state_id || null,
      state_name: s.state_name || null,
      gstin: s.gstin || null,
    })),
  };

  const mergedInput = {
    ...(project_location || {}),
    ...(delivery_location || {}),
  };

  const whIdCandidate = requested_warehouse_id || mergedInput.warehouse_id || null;
  let whDoc = null;
  if (whIdCandidate && mongoose.Types.ObjectId.isValid(whIdCandidate)) {
    whDoc = await CompanyWarehouse.findOne({ _id: whIdCandidate, deleted_at: null }).lean();
    if (!whDoc) {
      throw Object.assign(new Error('Selected target delivery warehouse was not found.'), { statusCode: 404 });
    }
  }

  let resolvedGeo = await resolveGeoState({
    state_id: mergedInput.state_id || whDoc?.level_1 || null,
    state_name: mergedInput.state_name || null,
    district_id: mergedInput.district_id || whDoc?.level_2 || null,
    district_name: mergedInput.district_name || null,
  });

  // Auto-resolve state warehouse if user entered state without choosing warehouse_id explicitly
  if (!whDoc && (resolvedGeo.state_id || resolvedGeo.state_name)) {
    const stateWhs = await getActiveCompanyWarehouses({
      state_id: resolvedGeo.state_id,
      state_name: resolvedGeo.state_name,
      order_type: 'po',
    });
    if (stateWhs.length > 0) {
      const picked = stateWhs.find((w) => String(w.warehouse_type || '').toLowerCase() === 'master') || stateWhs[0];
      whDoc = {
        _id: picked._id,
        warehouse_code: picked.warehouse_code,
        warehouse_name: picked.warehouse_name,
        level_1: picked.state_id,
        level_2: picked.district_id,
      };
    }
  }

  let distName = mergedInput.district_name ? String(mergedInput.district_name).trim() : null;
  let distId = mergedInput.district_id && mongoose.Types.ObjectId.isValid(mergedInput.district_id)
    ? mergedInput.district_id
    : (!distName ? (whDoc?.level_2 || null) : null);
  if (!distId && distName) {
    const distFilter = {
      name: { $regex: new RegExp(`^${String(distName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    };
    if (resolvedGeo.state_id && mongoose.Types.ObjectId.isValid(resolvedGeo.state_id)) {
      distFilter.level_1 = resolvedGeo.state_id;
    }
    const distDoc = await GeoLevel2.findOne(distFilter).select('_id name').lean().catch(() => null);
    if (distDoc?._id) {
      distId = String(distDoc._id);
      distName = distDoc.name || distName;
    }
  }
  if (!distName && distId && mongoose.Types.ObjectId.isValid(distId)) {
    const distDoc = await GeoLevel2.findById(distId).select('name').lean().catch(() => null);
    if (distDoc?.name) distName = distDoc.name;
  }

  const cleanPin = String(mergedInput.pincode || '').trim() || null;
  if (cleanPin && !/^[1-9][0-9]{5}$/.test(cleanPin)) {
    throw Object.assign(new Error('Please enter a valid 6-digit delivery PIN code.'), { statusCode: 400 });
  }

  // Enforce warehouse serviceable PIN codes ONLY when a specific warehouse_id was explicitly chosen
  if (whIdCandidate && whDoc?._id && cleanPin) {
    const pinData = await getWarehouseServiceablePincodes(whDoc._id, {
      state_id: resolvedGeo.state_id,
      order_type: 'po',
    });
    if (pinData.has_strict_pincodes) {
      const allowedPins = new Set(pinData.pincodes.map((p) => p.pincode));
      if (!allowedPins.has(cleanPin)) {
        throw Object.assign(
          new Error(
            `PIN code ${cleanPin} is outside the serviceable PIN list of warehouse "${whDoc.warehouse_name || whDoc.warehouse_code}".`
          ),
          { statusCode: 400 }
        );
      }
    }
  }

  const normalizedDeliveryLocation = {
    warehouse_id: whDoc?._id || mergedInput.warehouse_id || null,
    warehouse_code: whDoc?.warehouse_code || mergedInput.warehouse_code || null,
    warehouse_name: whDoc?.warehouse_name || mergedInput.warehouse_name || null,
    state_id: resolvedGeo.state_id || null,
    state_name: resolvedGeo.state_name || null,
    district_id: distId && mongoose.Types.ObjectId.isValid(distId) ? distId : null,
    district_name: distName || null,
    city: mergedInput.city || null,
    pincode: cleanPin,
    address: mergedInput.address || null,
    contact_person: mergedInput.contact_person || null,
    contact_phone: mergedInput.contact_phone || null,
    site_type: mergedInput.site_type || 'project_site',
    map_link: mergedInput.map_link || null,
    delivery_instructions: mergedInput.delivery_instructions || null,
    supporting_doc_url: mergedInput.supporting_doc_url || null,
  };

  // Cross-State Detection: compares target delivery state vs EPC registered GST states / primary state
  let is_cross_state_delivery = false;
  if (resolvedGeo.state_id || resolvedGeo.state_name) {
    const registered = epc_profile_gst_state_snapshot.registered_states || [];
    if (registered.length > 0) {
      const inRegistered = registered.some(
        (s) =>
          (resolvedGeo.state_id && s.state_id && String(s.state_id) === String(resolvedGeo.state_id)) ||
          (resolvedGeo.state_name && s.state_name && s.state_name.trim().toLowerCase() === resolvedGeo.state_name.trim().toLowerCase())
      );
      is_cross_state_delivery = !inRegistered;
    } else if (epc_profile_gst_state_snapshot.primary_state_id || epc_profile_gst_state_snapshot.primary_state_name) {
      const matchesPrimary =
        (resolvedGeo.state_id &&
          epc_profile_gst_state_snapshot.primary_state_id &&
          String(resolvedGeo.state_id) === String(epc_profile_gst_state_snapshot.primary_state_id)) ||
        (resolvedGeo.state_name &&
          epc_profile_gst_state_snapshot.primary_state_name &&
          resolvedGeo.state_name.trim().toLowerCase() === epc_profile_gst_state_snapshot.primary_state_name.trim().toLowerCase());
      is_cross_state_delivery = !matchesPrimary;
    }
  }

  const actorAudit = normalizeActor(actor, epc_id);

  return {
    delivery_location: normalizedDeliveryLocation,
    project_location: {
      state_id: normalizedDeliveryLocation.state_id,
      state_name: normalizedDeliveryLocation.state_name,
      district_id: normalizedDeliveryLocation.district_id,
      district_name: normalizedDeliveryLocation.district_name,
      city: normalizedDeliveryLocation.city,
      pincode: normalizedDeliveryLocation.pincode,
    },
    epc_profile_gst_state_snapshot,
    is_cross_state_delivery,
    ...actorAudit,
  };
}

/**
 * Builds immutable warehouse lock payload when a PO Quote converts to an active FpoOrder (PO_STARTED).
 */
function buildPoInitiationLockPayload({ quoteDoc, actor = {} } = {}) {
  const dl = quoteDoc?.delivery_location || quoteDoc?.project_location || {};
  const lockedWarehouseId = dl.warehouse_id || null;
  const now = new Date();
  return {
    warehouse_id: lockedWarehouseId,
    warehouse_code: dl.warehouse_code || null,
    locked_warehouse_id: lockedWarehouseId,
    locked_warehouse_code: dl.warehouse_code || null,
    locked_warehouse_name: dl.warehouse_name || null,
    delivery_location: dl,
    epc_profile_gst_state_snapshot: quoteDoc?.epc_profile_gst_state_snapshot || null,
    is_cross_state_delivery: Boolean(quoteDoc?.is_cross_state_delivery),
    delivery_lock: {
      is_locked: Boolean(lockedWarehouseId || dl.state_id || dl.state_name),
      locked_at: now,
      locked_by: actor?.id && mongoose.Types.ObjectId.isValid(actor.id) ? actor.id : null,
      lock_reason: 'Permanently locked from approved PO Quotation at PO initiation',
    },
    acted_by_type: quoteDoc?.acted_by_type || null,
    acted_by_id: quoteDoc?.acted_by_id || null,
    acted_by_name: quoteDoc?.acted_by_name || null,
    on_behalf_of_epc_id: quoteDoc?.on_behalf_of_epc_id || quoteDoc?.epc_id || null,
  };
}

/**
 * Strictly enforces locked warehouse & serviceable PINs across PO reorders / partial dispatches.
 */
async function enforcePoWarehouseOnReorderOrDispatch({
  parentPoDoc,
  requested_warehouse_id = null,
  delivery_address = {},
} = {}) {
  if (!parentPoDoc) {
    throw Object.assign(new Error('Parent Purchase Order not found.'), { statusCode: 404 });
  }

  const lockedWhId =
    parentPoDoc.locked_warehouse_id ||
    parentPoDoc.delivery_location?.warehouse_id ||
    parentPoDoc.warehouse_id ||
    null;
  const lockedWhName =
    parentPoDoc.locked_warehouse_name ||
    parentPoDoc.delivery_location?.warehouse_name ||
    parentPoDoc.warehouse_code ||
    null;
  const lockedStateId =
    parentPoDoc.delivery_location?.state_id ||
    parentPoDoc.delivery_address?.state_id ||
    parentPoDoc.state_id ||
    null;
  const lockedStateName =
    parentPoDoc.delivery_location?.state_name ||
    parentPoDoc.delivery_address?.state_name ||
    null;

  // 1. Prevent switching warehouse if locked
  if (lockedWhId && requested_warehouse_id && mongoose.Types.ObjectId.isValid(requested_warehouse_id)) {
    if (String(requested_warehouse_id) !== String(lockedWhId)) {
      throw Object.assign(
        new Error(
          `PO ${parentPoDoc.po_number} is permanently locked to warehouse "${lockedWhName || lockedWhId}". Warehouse cannot be changed at checkout or dispatch; submit a formal PO Delivery Amendment if required.`
        ),
        { statusCode: 403, code: 'PO_WAREHOUSE_LOCKED' }
      );
    }
  }

  // 2. Prevent changing delivery state outside locked PO state
  if (lockedStateId && delivery_address?.state_id && mongoose.Types.ObjectId.isValid(delivery_address.state_id)) {
    if (String(delivery_address.state_id) !== String(lockedStateId)) {
      throw Object.assign(
        new Error(
          `PO ${parentPoDoc.po_number} is locked to state ${lockedStateName || lockedStateId}. Cross-state changes require a formal PO Delivery Amendment.`
        ),
        { statusCode: 403, code: 'PO_STATE_LOCKED' }
      );
    }
  } else if (lockedStateName && delivery_address?.state_name) {
    if (String(delivery_address.state_name).trim().toLowerCase() !== String(lockedStateName).trim().toLowerCase()) {
      throw Object.assign(
        new Error(
          `PO ${parentPoDoc.po_number} is locked to state ${lockedStateName}. Delivery state cannot be changed without Admin Amendment approval.`
        ),
        { statusCode: 403, code: 'PO_STATE_LOCKED' }
      );
    }
  }

  // 3. Validate delivery PIN code belongs to locked warehouse's serviceable PIN codes
  const cleanPin = String(delivery_address?.pincode || '').trim();
  if (lockedWhId && cleanPin) {
    const pinData = await getWarehouseServiceablePincodes(lockedWhId, {
      state_id: lockedStateId,
      order_type: 'po',
    });
    if (pinData.has_strict_pincodes) {
      const allowedPins = new Set(pinData.pincodes.map((p) => p.pincode));
      if (!allowedPins.has(cleanPin)) {
        throw Object.assign(
          new Error(
            `PIN code ${cleanPin} is not serviceable by locked warehouse "${lockedWhName || lockedWhId}" for PO ${parentPoDoc.po_number}.`
          ),
          { statusCode: 400, code: 'PINCODE_NOT_IN_LOCKED_WAREHOUSE' }
        );
      }
    }
  }

  return {
    locked_warehouse_id: lockedWhId,
    locked_warehouse_code: parentPoDoc.locked_warehouse_code || parentPoDoc.delivery_location?.warehouse_code || parentPoDoc.warehouse_code || null,
    locked_warehouse_name: lockedWhName,
    locked_state_id: lockedStateId,
    locked_state_name: lockedStateName,
    delivery_location: parentPoDoc.delivery_location || null,
    is_cross_state_delivery: Boolean(parentPoDoc.is_cross_state_delivery),
  };
}

/**
 * Submit a formal post-confirmation Address Change Request for a Loose Order.
 */
async function submitOrderAddressChangeRequest({ orderId, proposed_address, reason, actor = {} }) {
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    throw Object.assign(new Error('Valid order ID is required.'), { statusCode: 400 });
  }
  if (!reason || !String(reason).trim()) {
    throw Object.assign(new Error('Reason is required for an address change request.'), { statusCode: 400 });
  }

  let orderDoc = await EpcOrder.findById(orderId);
  let orderModel = 'EpcOrder';
  if (!orderDoc) {
    orderDoc = await FpoOrder.findOne({ _id: orderId, deleted_at: null });
    orderModel = 'FpoOrder';
  }
  if (!orderDoc) {
    throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
  }

  const epcId = orderDoc.epc_id || actor.id;
  const lockedWhId = orderDoc.locked_warehouse_id || orderDoc.warehouse_id || null;
  if (lockedWhId && proposed_address?.pincode) {
    const pinData = await getWarehouseServiceablePincodes(lockedWhId, { order_type: 'loose' });
    if (pinData.has_strict_pincodes) {
      const allowedPins = new Set(pinData.pincodes.map((p) => p.pincode));
      if (!allowedPins.has(String(proposed_address.pincode).trim())) {
        throw Object.assign(
          new Error(`Proposed PIN ${proposed_address.pincode} is not serviceable by locked warehouse "${orderDoc.locked_warehouse_name || lockedWhId}".`),
          { statusCode: 400 }
        );
      }
    }
  }

  const request_number = await generateSequenceNumber(OrderAddressChangeRequest, 'request_number', 'ADDR-REQ');
  const actorAudit = normalizeActor(actor, epcId);

  const reqDoc = await OrderAddressChangeRequest.create({
    request_number,
    order_id: orderDoc._id,
    order_model: orderModel,
    order_number: orderDoc.order_number || orderDoc.po_number || null,
    epc_id: epcId,
    original_address: orderDoc.delivery_address || {},
    proposed_address,
    locked_warehouse_id: lockedWhId,
    locked_warehouse_name: orderDoc.locked_warehouse_name || null,
    reason: String(reason).trim(),
    ...actorAudit,
    status: 'pending',
  });

  return reqDoc;
}

/**
 * Admin review of a Loose Order Address Change Request.
 */
async function reviewOrderAddressChangeRequest({ requestId, decision, review_remarks = null, adminActor = {} }) {
  const reqDoc = await OrderAddressChangeRequest.findById(requestId);
  if (!reqDoc) {
    throw Object.assign(new Error('Address change request not found.'), { statusCode: 404 });
  }
  if (reqDoc.status !== 'pending') {
    throw Object.assign(new Error(`Request already ${reqDoc.status}.`), { statusCode: 400 });
  }

  const normDecision = String(decision || '').toLowerCase() === 'approved' ? 'approved' : 'rejected';
  reqDoc.status = normDecision;
  reqDoc.reviewed_by = adminActor?.id || null;
  reqDoc.reviewed_by_name = adminActor?.name || 'Admin';
  reqDoc.reviewed_at = new Date();
  reqDoc.review_remarks = review_remarks || null;
  await reqDoc.save();

  if (normDecision === 'approved') {
    const Model = reqDoc.order_model === 'FpoOrder' ? FpoOrder : EpcOrder;
    await Model.updateOne(
      { _id: reqDoc.order_id },
      { $set: { delivery_address: { ...(reqDoc.original_address || {}), ...(reqDoc.proposed_address || {}) } } }
    );
  }

  return reqDoc;
}

/**
 * Submit a formal PO Delivery Amendment request (never silently overwrites locked PO).
 */
async function submitPoDeliveryAmendment({ fpoId, proposed_location = {}, reason, supporting_doc_url = null, actor = {} }) {
  if (!fpoId || !mongoose.Types.ObjectId.isValid(fpoId)) {
    throw Object.assign(new Error('Valid PO Order ID is required.'), { statusCode: 400 });
  }
  if (!reason || !String(reason).trim()) {
    throw Object.assign(new Error('Amendment reason is required.'), { statusCode: 400 });
  }

  const poDoc = await FpoOrder.findOne({ _id: fpoId, deleted_at: null }).lean();
  if (!poDoc) {
    throw Object.assign(new Error('Master PO Order not found.'), { statusCode: 404 });
  }

  const targetContext = await resolveAndBuildQuoteDeliveryContext({
    epc_id: poDoc.epc_id || actor.id,
    requested_warehouse_id: proposed_location.warehouse_id || null,
    delivery_location: {
      ...proposed_location,
      supporting_doc_url: supporting_doc_url || proposed_location.supporting_doc_url || null,
    },
    actor,
  });

  const amendment_number = await generateSequenceNumber(PoDeliveryAmendment, 'amendment_number', 'PO-AMD');
  const epcProfile = poDoc.epc_profile_gst_state_snapshot || targetContext.epc_profile_gst_state_snapshot;
  const tax_type = targetContext.is_cross_state_delivery ? 'IGST' : 'CGST_SGST';

  const original_freight_paise = Number(poDoc.delivery_charges_paise || 0);
  const revised_freight_paise =
    proposed_location.revised_freight_paise != null
      ? Number(proposed_location.revised_freight_paise)
      : original_freight_paise;

  const doc = await PoDeliveryAmendment.create({
    amendment_number,
    fpo_order_id: poDoc._id,
    po_number: poDoc.po_number,
    epc_id: poDoc.epc_id || actor.id,
    original_location_snapshot: poDoc.delivery_location || poDoc.delivery_address || {},
    proposed_location: targetContext.delivery_location,
    epc_profile_gst_state_snapshot: epcProfile,
    is_cross_state_after: targetContext.is_cross_state_delivery,
    reason: String(reason).trim(),
    supporting_doc_url: supporting_doc_url || targetContext.delivery_location.supporting_doc_url || null,
    original_freight_paise,
    revised_freight_paise,
    freight_delta_paise: revised_freight_paise - original_freight_paise,
    tax_review_status: 'pending',
    tax_type,
    acted_by_type: targetContext.acted_by_type,
    acted_by_id: targetContext.acted_by_id,
    acted_by_name: targetContext.acted_by_name,
    on_behalf_of_epc_id: targetContext.on_behalf_of_epc_id,
    status: 'pending',
    amendment_history: [
      {
        action: 'AMENDMENT_REQUESTED',
        actor_type: targetContext.acted_by_type,
        actor_id: targetContext.acted_by_id,
        actor_name: targetContext.acted_by_name,
        note: String(reason).trim(),
        snapshot: targetContext.delivery_location,
      },
    ],
  });

  return doc;
}

/**
 * Admin reviews & approves/rejects a formal PO Delivery Amendment with re-costing & tax review.
 */
async function reviewPoDeliveryAmendment({
  amendmentId,
  decision,
  revised_freight_paise = null,
  tax_review_status = 'verified',
  tax_type = null,
  tax_review_notes = null,
  review_remarks = null,
  adminActor = {},
}) {
  const doc = await PoDeliveryAmendment.findById(amendmentId);
  if (!doc) {
    throw Object.assign(new Error('PO Delivery Amendment not found.'), { statusCode: 404 });
  }
  if (doc.status !== 'pending') {
    throw Object.assign(new Error(`Amendment has already been ${doc.status}.`), { statusCode: 400 });
  }

  const normDecision = String(decision || '').toLowerCase() === 'approved' ? 'approved' : 'rejected';
  if (revised_freight_paise != null && !Number.isNaN(Number(revised_freight_paise))) {
    doc.revised_freight_paise = Math.max(0, Number(revised_freight_paise));
    doc.freight_delta_paise = doc.revised_freight_paise - (doc.original_freight_paise || 0);
  }
  if (tax_review_status) doc.tax_review_status = tax_review_status;
  if (tax_type) doc.tax_type = tax_type;
  if (tax_review_notes !== undefined) doc.tax_review_notes = tax_review_notes;
  doc.status = normDecision;
  doc.reviewed_by = adminActor?.id || null;
  doc.reviewed_by_name = adminActor?.name || 'Admin';
  doc.reviewed_at = new Date();
  doc.review_remarks = review_remarks || null;

  doc.amendment_history.push({
    action: normDecision === 'approved' ? 'AMENDMENT_APPROVED' : 'AMENDMENT_REJECTED',
    actor_type: 'admin',
    actor_id: adminActor?.id || null,
    actor_name: adminActor?.name || 'Admin',
    note: review_remarks || tax_review_notes || `Amendment ${normDecision}`,
    snapshot: {
      proposed_location: doc.proposed_location,
      revised_freight_paise: doc.revised_freight_paise,
      freight_delta_paise: doc.freight_delta_paise,
      tax_type: doc.tax_type,
      tax_review_status: doc.tax_review_status,
    },
  });

  await doc.save();

  if (normDecision === 'approved') {
    const loc = doc.proposed_location || {};
    await FpoOrder.updateOne(
      { _id: doc.fpo_order_id },
      {
        $set: {
          warehouse_id: loc.warehouse_id || null,
          warehouse_code: loc.warehouse_code || null,
          locked_warehouse_id: loc.warehouse_id || null,
          locked_warehouse_code: loc.warehouse_code || null,
          locked_warehouse_name: loc.warehouse_name || null,
          delivery_location: loc,
          destination_address: loc.address || null,
          destination_pincode: loc.pincode || null,
          is_cross_state_delivery: Boolean(doc.is_cross_state_after),
          amendment_reason: doc.reason,
          delivery_address: {
            line: loc.address || null,
            state_id: loc.state_id || null,
            state_name: loc.state_name || null,
            district_id: loc.district_id || null,
            district_name: loc.district_name || null,
            pincode: loc.pincode || null,
            contact_name: loc.contact_person || null,
            contact_phone: loc.contact_phone || null,
          },
          'delivery_lock.is_locked': true,
          'delivery_lock.locked_at': new Date(),
          'delivery_lock.locked_by': adminActor?.id || null,
          'delivery_lock.lock_reason': `Updated via approved amendment ${doc.amendment_number}`,
        },
      }
    );
  }

  return doc;
}

module.exports = {
  normalizeActor,
  resolveAndBuildQuoteDeliveryContext,
  buildPoInitiationLockPayload,
  enforcePoWarehouseOnReorderOrDispatch,
  submitOrderAddressChangeRequest,
  reviewOrderAddressChangeRequest,
  submitPoDeliveryAmendment,
  reviewPoDeliveryAmendment,
};
