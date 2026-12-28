const mongoose = require('mongoose');
const { company_warehouse_db: cwDb } = require('../config/databases');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const ProductSku = require('../models/core_db/product_skus.schema');
const { emitNotification } = require('./supplierNotification.service');

/**
 * Ensures a Supplier-facing PurchaseOrder exists in `purchase_orders` for a given PurchaseIndent (PI).
 * - Idempotent: keyed by `po_number = pi.pi_number`.
 * - Links `po_id` & `po_number` back onto `purchase_indents` so Supplier "Mark Ready to Dispatch"
 *   syncs cleanly back to Accounts Panel to unlock the 70% Balance Payment request.
 * - Never overwrites supplier's already-accepted / dispatched status.
 */
async function syncSupplierPurchaseOrderFromPi(pi, reqUser = null) {
    if (!pi || !pi.pi_number || !pi.supplier_id || !pi.destination_warehouse_id) {
        return null;
    }

    const poNumber = String(pi.pi_number).trim().toUpperCase();
    const existing = await PurchaseOrder.findOne({ po_number: poNumber }).lean();
    if (existing) {
        // Ensure PurchaseIndent carries the back-reference
        if (!pi.po_id || String(pi.po_id) !== String(existing._id) || pi.po_number !== poNumber) {
            await cwDb.collection('purchase_indents').updateOne(
                { _id: pi._id },
                { $set: { po_id: existing._id, po_number: poNumber } }
            ).catch(() => {});
        }
        return existing;
    }

    // Resolve sku_id for every item (PurchaseOrder.items.sku_id is required ObjectId)
    const rawItems = Array.isArray(pi.items) ? pi.items : [];
    const missingCodes = rawItems
        .filter((it) => !it.sku_id && it.sku_code)
        .map((it) => String(it.sku_code).trim());
    const skuMap = new Map();
    if (missingCodes.length > 0) {
        const foundSkus = await ProductSku.find({
            $or: [
                { sku_code: { $in: missingCodes } },
                { code: { $in: missingCodes } }
            ]
        }).select('_id sku_code code').lean().catch(() => []);
        foundSkus.forEach((s) => {
            if (s.sku_code) skuMap.set(String(s.sku_code).trim(), s._id);
            if (s.code) skuMap.set(String(s.code).trim(), s._id);
        });
    }

    const mappedItems = rawItems.length > 0
        ? rawItems.map((it) => {
            const code = String(it.sku_code || 'SKU-ITEM').trim();
            const resolvedSkuId =
                (it.sku_id && mongoose.Types.ObjectId.isValid(it.sku_id) ? it.sku_id : null) ||
                skuMap.get(code) ||
                pi._id;
            const unitRate = Number(it.unit_rate || 0);
            const qty = Math.max(1, Number(it.quantity || 1));
            return {
                sku_id: resolvedSkuId,
                sku_code: code,
                qty,
                benchmark_price: Number(pi.benchmark_cost || unitRate || 0),
                order_price: unitRate
            };
        })
        : [{
            sku_id: pi._id,
            sku_code: poNumber,
            qty: 1,
            benchmark_price: Number(pi.total_pi_value || 0),
            order_price: Number(pi.total_pi_value || 0)
        }];

    const tatDays = (Number(pi.payment?.production_tat_days) || 5) + (Number(pi.payment?.supply_tat_days) || 3);
    const timeline =
        pi.fulfilment?.expected_dispatch_date ||
        pi.fulfilment?.expected_inward_date ||
        new Date(Date.now() + tatDays * 86400000);

    const createdBy =
        (pi.created_by?.user_id && mongoose.Types.ObjectId.isValid(pi.created_by.user_id) ? pi.created_by.user_id : null) ||
        (reqUser?._id && mongoose.Types.ObjectId.isValid(reqUser._id) ? reqUser._id : null) ||
        pi.supplier_id;

    const advPct = Number(pi.payment?.advance_percentage || 30);
    const balPct = Number(pi.payment?.balance_percentage || (100 - advPct));

    const po = await PurchaseOrder.findOneAndUpdate(
        { po_number: poNumber },
        {
            $setOnInsert: {
                po_number: poNumber,
                warehouse_id: pi.destination_warehouse_id,
                supplier_id: pi.supplier_id,
                items: mappedItems,
                status: 'pending',
                timeline: new Date(timeline),
                supplier_gst: pi.supplier_gst || null,
                created_by: createdBy,
                order_type: pi.order_group_id ? 'bulk_po' : 'loose',
                source_type: 'store_order',
                rate_snapshot: {
                    benchmark_rate: Number(pi.benchmark_cost || 0) || null,
                    is_above_benchmark: Boolean(pi.is_above_benchmark),
                    captured_at: new Date()
                },
                payment_terms_snapshot: {
                    source: 'general',
                    advance_percent: advPct,
                    milestone_splits: [
                        { label: 'Advance', percent: advPct, trigger: 'order_acceptance' },
                        { label: 'Balance', percent: balPct, trigger: 'ready_to_dispatch' }
                    ],
                    captured_at: new Date()
                },
                ready_to_dispatch_at: pi.ready_to_dispatch_at || null,
                tat_status: 'on_track'
            }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    if (po) {
        await cwDb.collection('purchase_indents').updateOne(
            { _id: pi._id },
            { $set: { po_id: po._id, po_number: poNumber } }
        ).catch(() => {});

        emitNotification({
            recipient_type: 'supplier',
            supplier_id: pi.supplier_id,
            event_key: 'po_created',
            title: `New Supply Order: ${poNumber}`,
            message: `Procurement has assigned ${poNumber} to your account. Please review and accept to start production.`,
            meta: { po_id: po._id, po_number: poNumber, pi_id: pi._id }
        }).catch(() => {});
    }

    return po;
}

/**
 * Auto-backfills any approved / active PurchaseIndents belonging to `supplierId`
 * that do not yet have a mirrored PurchaseOrder in `purchase_orders`.
 */
async function syncMissingPosForSupplier(supplierId) {
    if (!supplierId || !mongoose.Types.ObjectId.isValid(supplierId)) return 0;
    const sid = new mongoose.Types.ObjectId(String(supplierId));

    const indents = await cwDb.collection('purchase_indents')
        .find({
            supplier_id: sid,
            pi_status: { $nin: ['Draft', 'Cancelled', 'Pending Admin Price Approval'] }
        })
        .sort({ created_at: -1 })
        .limit(100)
        .toArray()
        .catch(() => []);

    if (indents.length === 0) return 0;

    const piNumbers = indents.map((i) => String(i.pi_number || '').trim().toUpperCase()).filter(Boolean);
    const existingPos = await PurchaseOrder.find({ po_number: { $in: piNumbers } })
        .select('po_number _id')
        .lean()
        .catch(() => []);
    const existingSet = new Set(existingPos.map((p) => String(p.po_number).toUpperCase()));

    let synced = 0;
    for (const pi of indents) {
        const pn = String(pi.pi_number || '').trim().toUpperCase();
        if (!pn || existingSet.has(pn)) continue;
        try {
            await syncSupplierPurchaseOrderFromPi(pi);
            existingSet.add(pn);
            synced += 1;
        } catch (err) {
            console.warn(`[piToPoSync] Failed syncing PI ${pn}:`, err.message);
        }
    }
    return synced;
}

module.exports = {
    syncSupplierPurchaseOrderFromPi,
    syncMissingPosForSupplier
};
