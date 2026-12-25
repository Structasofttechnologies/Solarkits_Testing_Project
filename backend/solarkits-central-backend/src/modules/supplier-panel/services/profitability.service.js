/**
 * Admin-ONLY Profitability & Margin Engine (Plan A v3 — Boss Screenshot 5)
 *
 * Rules:
 * - Profit % is strictly ADMIN-ONLY (never exposed to Supplier/OEM logins).
 * - Recoverable ITC GST is EXCLUDED from both revenue and landed cost.
 * - Loose orders: per-order Profit %.
 * - Bulk PO orders (~3-month staggered supply): weighted average landed unit
 *   cost across all supply_batches; labeled 'provisional' while open and
 *   'final' once PO is delivered/completed.
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Computes Profit % for a single PurchaseOrder (Loose or 3-month Bulk PO).
 */
const computeOrderProfitability = (po) => {
    if (!po) return null;

    const netSales = Number(po.net_sales_value_excl_gst || 0);
    const isBulkPo = po.order_type === 'bulk_po';
    const batches = Array.isArray(po.supply_batches) ? po.supply_batches : [];

    let totalQty = 0;
    let totalLandedCost = 0;
    let totalGstItc = 0;

    if (batches.length > 0) {
        for (const b of batches) {
            const qty = Number(b.qty) || 0;
            const unitCost = Number(b.unit_cost_excl_gst) || 0;
            const freight = Number(b.freight_allocated) || 0;
            const other = Number(b.other_cost) || 0;
            const discount = Number(b.discount) || 0;
            totalQty += qty;
            totalLandedCost += (qty * unitCost) + freight + other - discount;
            totalGstItc += Number(b.gst_itc_amount) || 0;
        }
    } else if (Array.isArray(po.items) && po.items.length > 0) {
        for (const it of po.items) {
            const qty = Number(it.qty) || 0;
            const price = Number(it.order_price) || 0;
            totalQty += qty;
            totalLandedCost += qty * price;
        }
        const snap = po.rate_snapshot || {};
        totalLandedCost += (Number(snap.freight_charge) || 0) + (Number(snap.other_charges) || 0) - (Number(snap.discount) || 0);
    }

    const weightedAvgLandedUnitCost = totalQty > 0 ? round2(totalLandedCost / totalQty) : 0;
    const grossMargin = netSales > 0 ? round2(netSales - totalLandedCost) : null;
    const profitPercent = netSales > 0 ? round2(((netSales - totalLandedCost) / netSales) * 100) : null;

    const isCompleted = po.status === 'delivered' || po.tat_status === 'completed';
    const targetQty = Number(po.total_target_qty || 0)
        || (Array.isArray(po.items) ? po.items.reduce((s, it) => s + (Number(it.qty) || 0), 0) : 0);

    let profitStatus = 'pending';
    if (totalQty > 0 && netSales > 0) {
        if (isBulkPo) {
            profitStatus = isCompleted || (targetQty > 0 && totalQty >= targetQty) ? 'final' : 'provisional';
        } else {
            profitStatus = 'final';
        }
    }

    return {
        po_id: po._id || po.id,
        po_number: po.po_number,
        order_type: po.order_type || 'regular',
        status: po.status,
        profit_status: profitStatus,
        is_final: profitStatus === 'final',
        net_sales_value_excl_gst: round2(netSales),
        total_landed_cost_excl_gst: round2(totalLandedCost),
        total_gst_itc_excluded: round2(totalGstItc),
        total_supplied_qty: totalQty,
        total_target_qty: targetQty,
        batch_count: batches.length,
        weighted_avg_landed_unit_cost: weightedAvgLandedUnitCost,
        gross_margin_excl_gst: grossMargin,
        profit_percent: profitPercent
    };
};

/**
 * Strips any admin-only financial/profit fields before sending to Supplier/OEM logins.
 */
const stripProfitFieldsForSupplier = (payload) => {
    if (!payload || typeof payload !== 'object') return payload;
    const copy = Array.isArray(payload) ? payload.map(stripProfitFieldsForSupplier) : { ...payload };
    if (!Array.isArray(copy)) {
        delete copy.net_sales_value_excl_gst;
        delete copy.profit_summary_status;
        delete copy.profit_percent;
        delete copy.gross_margin_excl_gst;
        delete copy.profitability;
        if (copy.rate_snapshot && typeof copy.rate_snapshot === 'object') {
            copy.rate_snapshot = { ...copy.rate_snapshot };
            delete copy.rate_snapshot.benchmark_rate;
            delete copy.rate_snapshot.is_above_benchmark;
            delete copy.rate_snapshot.variance_amount;
            delete copy.rate_snapshot.variance_percent;
        }
    }
    return copy;
};

module.exports = {
    computeOrderProfitability,
    stripProfitFieldsForSupplier
};
