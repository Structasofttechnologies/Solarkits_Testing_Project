const mongoose = require('mongoose');
const DemandAlertRule = require('../models/management/demand_alert_rules.schema');
const DemandAlert = require('../models/management/demand_alerts.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const OrderTypeEligibility = require('../models/management/order_type_eligibility.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const CompanyWarehouse = require('../models/CompanyWarehouse.schema');

// Existing read-only collections (zero mutation to existing order/stock logic)
const FpoOrder = require('../../admin-panel/models/india_solarshop_db/fpo_orders.schema');
const EpcOrder = require('../../admin-panel/models/india_solarshop_db/epc_orders.schema');
const WarehouseStock = require('../../admin-panel/models/company_warehouse_db/WarehouseStock.schema');

const OPEN_PO_STATUSES = ['pending', 'accepted', 'invoiced', 'paid'];
const OPEN_ORDER_STATUSES = ['PENDING', 'SUBMITTED', 'CONFIRMED', 'PROCESSING', 'VEHICLE_ASSIGNED', 'READY_FOR_DISPATCH', 'pending', 'submitted', 'confirmed', 'processing'];

const toIdStr = (val) => (val ? val.toString() : null);

/**
 * Resolves the most specific active rule for a warehouse & order_type.
 */
const matchRule = (rules, warehouseId, orderType) => {
    const whStr = toIdStr(warehouseId);
    const specific = rules.find(r => toIdStr(r.warehouse_id) === whStr && (r.order_type === orderType || r.order_type === 'all'));
    if (specific) return specific;
    return rules.find(r => !r.warehouse_id && (r.order_type === orderType || r.order_type === 'all')) || null;
};

/**
 * Resolves order-type eligibility (Loose vs Bulk PO → preferred/allowed supplier types).
 */
const resolveEligibility = (eligList, warehouseId, orderType) => {
    const whStr = toIdStr(warehouseId);
    return eligList.find(e => e.order_type === orderType && toIdStr(e.warehouse_id) === whStr)
        || eligList.find(e => e.order_type === orderType && !e.warehouse_id)
        || null;
};

/**
 * Live Demand & Supply Recalculation (Zero Static Data)
 *
 * For every (warehouse_id, item_key, order_type):
 *  - repeat_baseline_qty = last_order_qty
 *  - live_open_qty       = sum of open/unfulfilled order quantities
 *  - period_actual_qty   = sum of orders within rule.lookback_window_days
 *  - effective_demand    = per rule.demand_mode ('baseline_only' | 'live_only' | 'max_of_both')
 *  - net_shortfall_qty   = max(0, effective_demand + safety_buffer - (available_stock + in_transit_po))
 *
 * Triggers:
 *  - repeat_baseline_alert       (stock + in-transit cannot cover baseline repeat order)
 *  - demand_surge_alert          (period actual exceeds repeat baseline beyond surge %)
 *  - no_eligible_supplier_alert  (demand shortfall exists but no active WH-linked supplier matches)
 */
const recalculateDemandAlerts = async ({ warehouseId = null, orderTypeFilter = null } = {}) => {
    const [rules, eligibilityRules, warehouses, whMappings, openPos, stocks] = await Promise.all([
        DemandAlertRule.find({ is_active: true }).lean(),
        OrderTypeEligibility.find({ is_active: true }).lean(),
        CompanyWarehouse.find(warehouseId ? { _id: warehouseId } : {}).select('name state_name state_id').lean(),
        SupplierWarehouseMapping.find({ is_active: true, ...(warehouseId ? { warehouse_id: warehouseId } : {}) }).lean(),
        PurchaseOrder.find({
            status: { $in: OPEN_PO_STATUSES },
            ...(warehouseId ? { warehouse_id: warehouseId } : {})
        }).select('warehouse_id items status order_type').lean(),
        WarehouseStock.find(warehouseId ? { warehouse_id: warehouseId } : {})
            .select('warehouse_id sku_id available_qty quantity stock_qty')
            .lean()
            .catch(() => [])
    ]);

    const warehouseMap = new Map(warehouses.map(w => [toIdStr(w._id), w]));

    // Build live stock lookup: `${whId}::${skuId}` -> qty
    const stockMap = new Map();
    for (const s of stocks) {
        const key = `${toIdStr(s.warehouse_id)}::${toIdStr(s.sku_id)}`;
        const qty = Number(s.available_qty ?? s.stock_qty ?? s.quantity ?? 0) || 0;
        stockMap.set(key, (stockMap.get(key) || 0) + qty);
    }

    // Build in-transit PO lookup: `${whId}::${skuId}` -> qty
    const inTransitMap = new Map();
    for (const po of openPos) {
        for (const it of (po.items || [])) {
            const key = `${toIdStr(po.warehouse_id)}::${toIdStr(it.sku_id)}`;
            inTransitMap.set(key, (inTransitMap.get(key) || 0) + (Number(it.qty) || 0));
        }
    }

    // Fetch live FPO and EPC orders (read-only)
    const fpoQuery = { deleted_at: null };
    const epcQuery = {};
    if (warehouseId && mongoose.Types.ObjectId.isValid(warehouseId)) {
        fpoQuery.warehouse_id = new mongoose.Types.ObjectId(warehouseId);
        epcQuery.warehouse_id = new mongoose.Types.ObjectId(warehouseId);
    }

    const [fpoOrders, epcOrders] = await Promise.all([
        FpoOrder.find(fpoQuery)
            .select('po_number order_type parent_po_id warehouse_id status items created_at createdAt')
            .sort({ created_at: -1, createdAt: -1 })
            .lean()
            .catch(() => []),
        EpcOrder.find(epcQuery)
            .select('order_number warehouse_id status order_status items created_at createdAt')
            .sort({ created_at: -1, createdAt: -1 })
            .lean()
            .catch(() => [])
    ]);

    // Bucket orders by `${whId}::${orderType}::${itemKey}`
    const buckets = new Map();

    const ingestOrder = (order, orderType, orderNumber) => {
        if (orderTypeFilter && orderTypeFilter !== 'all' && orderType !== orderTypeFilter) return;
        const whId = toIdStr(order.warehouse_id);
        if (!whId) return;

        const orderDate = new Date(order.created_at || order.createdAt || Date.now());
        const statusRaw = String(order.status || order.order_status || '');
        const isOpen = OPEN_ORDER_STATUSES.includes(statusRaw);

        for (const it of (order.items || [])) {
            const qty = Number(it.quantity ?? it.qty ?? 0) || 0;
            if (qty <= 0) continue;

            const itemKey = toIdStr(it.sku_id) || toIdStr(it.combo_kit_id) || String(it.item_name || 'unknown').trim().toLowerCase();
            const bucketKey = `${whId}::${orderType}::${itemKey}`;

            let bucket = buckets.get(bucketKey);
            if (!bucket) {
                bucket = {
                    warehouse_id: order.warehouse_id,
                    order_type: orderType,
                    item_key: itemKey,
                    item_name: it.item_name || it.name || it.sku_code || 'Unnamed Item',
                    sku_id: it.sku_id || null,
                    combo_kit_id: it.combo_kit_id || null,
                    brand_id: it.brand_id || null,
                    brand_name: it.brand_name || null,
                    product_category: it.component_type || it.category || null,
                    capacity_kw: Number(it.capacity_kw || 0) || null,
                    orders: []
                };
                buckets.set(bucketKey, bucket);
            }

            bucket.orders.push({
                order_id: order._id,
                order_number: orderNumber || null,
                order_date: orderDate,
                qty,
                is_open: isOpen
            });
        }
    };

    for (const o of fpoOrders) {
        const isLoose = o.parent_po_id != null || o.order_type === 'loose_kit_order' || o.order_type === 'loose_order';
        ingestOrder(o, isLoose ? 'loose' : 'bulk_po', o.po_number);
    }
    for (const o of epcOrders) {
        ingestOrder(o, 'loose', o.order_number);
    }

    const now = Date.now();
    const alertsUpserted = [];

    for (const bucket of buckets.values()) {
        const whStr = toIdStr(bucket.warehouse_id);
        const whInfo = warehouseMap.get(whStr) || {};
        const rule = matchRule(rules, bucket.warehouse_id, bucket.order_type);
        const elig = resolveEligibility(eligibilityRules, bucket.warehouse_id, bucket.order_type);

        // Sort newest first so index 0 is the LAST order in this warehouse & item
        bucket.orders.sort((a, b) => b.order_date - a.order_date);
        const lastOrder = bucket.orders[0];
        const repeatBaselineQty = lastOrder ? lastOrder.qty : 0;

        const lookbackDays = rule ? Number(rule.lookback_window_days) : null;
        const cutoffMs = lookbackDays ? (now - lookbackDays * 86400 * 1000) : 0;

        let liveOpenQty = 0;
        let periodActualQty = 0;
        for (const od of bucket.orders) {
            if (od.is_open) liveOpenQty += od.qty;
            if (!cutoffMs || od.order_date.getTime() >= cutoffMs) {
                periodActualQty += od.qty;
            }
        }

        const demandMode = rule?.demand_mode || 'max_of_both';
        let effectiveDemandQty = Math.max(repeatBaselineQty, liveOpenQty, periodActualQty);
        if (demandMode === 'baseline_only') effectiveDemandQty = repeatBaselineQty;
        if (demandMode === 'live_only') effectiveDemandQty = Math.max(liveOpenQty, periodActualQty);

        const safetyBuffer = Number(rule?.safety_buffer_qty || 0);
        const lookupKey = bucket.sku_id ? `${whStr}::${toIdStr(bucket.sku_id)}` : null;
        const availableStock = lookupKey ? (stockMap.get(lookupKey) || 0) : 0;
        const inTransitQty = lookupKey ? (inTransitMap.get(lookupKey) || 0) : 0;
        const netShortfall = Math.max(0, (effectiveDemandQty + safetyBuffer) - (availableStock + inTransitQty));

        const surgePct = repeatBaselineQty > 0
            ? Math.round(((periodActualQty - repeatBaselineQty) / repeatBaselineQty) * 10000) / 100
            : 0;
        const surgeThreshold = Number(rule?.surge_percent_threshold || 0);

        // Match warehouse-linked suppliers respecting order-type eligibility
        const allowedTypes = elig?.allowed_supplier_types?.length
            ? elig.allowed_supplier_types
            : ['oem_partner', 'supplier', 'both'];

        const matchedMappings = whMappings.filter(m =>
            toIdStr(m.warehouse_id) === whStr
            && (allowedTypes.includes(m.role_in_warehouse) || m.role_in_warehouse === 'both')
            && (!m.allowed_order_types?.length || m.allowed_order_types.includes(bucket.order_type))
        );
        const matchedPartnerIds = matchedMappings.map(m => m.supplier_id);

        const triggeredTypes = [];
        if (netShortfall > 0 && repeatBaselineQty > 0 && (availableStock + inTransitQty) < repeatBaselineQty) {
            triggeredTypes.push('repeat_baseline_alert');
        }
        if (periodActualQty > repeatBaselineQty && surgePct >= surgeThreshold) {
            triggeredTypes.push('demand_surge_alert');
        }
        if ((netShortfall > 0 || liveOpenQty > 0) && matchedPartnerIds.length === 0) {
            triggeredTypes.push('no_eligible_supplier_alert');
        }

        for (const alertType of triggeredTypes) {
            const payload = {
                warehouse_name: whInfo.name || null,
                state_id: whInfo.state_id || null,
                state_name: whInfo.state_name || null,
                item_name: bucket.item_name,
                sku_id: bucket.sku_id,
                combo_kit_id: bucket.combo_kit_id,
                brand_id: bucket.brand_id,
                brand_name: bucket.brand_name,
                product_category: bucket.product_category,
                capacity_kw: bucket.capacity_kw,
                rule_id: rule?._id || null,
                demand_mode_used: demandMode,
                last_order_id: lastOrder?.order_id || null,
                last_order_number: lastOrder?.order_number || null,
                last_order_date: lastOrder?.order_date || null,
                last_order_qty: repeatBaselineQty,
                repeat_baseline_qty: repeatBaselineQty,
                live_open_qty: liveOpenQty,
                period_actual_qty: periodActualQty,
                effective_demand_qty: effectiveDemandQty,
                available_stock_qty: availableStock,
                in_transit_po_qty: inTransitQty,
                net_shortfall_qty: netShortfall,
                surge_percent: surgePct,
                preferred_supplier_type: elig?.preferred_supplier_type || (bucket.order_type === 'bulk_po' ? 'oem_partner' : 'supplier'),
                matched_partner_ids: matchedPartnerIds,
                last_calculated_at: new Date()
            };

            const doc = await DemandAlert.findOneAndUpdate(
                {
                    warehouse_id: bucket.warehouse_id,
                    item_key: bucket.item_key,
                    order_type: bucket.order_type,
                    alert_type: alertType
                },
                {
                    $set: payload,
                    $setOnInsert: { status: 'open' }
                },
                { upsert: true, new: true }
            ).lean();

            alertsUpserted.push(doc);
        }
    }

    return {
        evaluated_buckets: buckets.size,
        alerts_triggered: alertsUpserted.length,
        rules_active: rules.length
    };
};

module.exports = {
    recalculateDemandAlerts
};
