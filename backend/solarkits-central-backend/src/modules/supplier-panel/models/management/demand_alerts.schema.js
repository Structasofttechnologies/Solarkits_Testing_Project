const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Live Demand & Supply Alerts (Phase 0)
 * Generated purely from live fpo_orders + epc_orders vs WarehouseStock + open POs.
 */
const schema = new mongoose.Schema({
    alert_type: {
        type: String,
        enum: ['repeat_baseline_alert', 'demand_surge_alert', 'no_eligible_supplier_alert'],
        required: true,
        index: true
    },
    order_type: {
        type: String,
        enum: ['loose', 'bulk_po'],
        required: true,
        index: true
    },
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        required: true,
        index: true
    },
    warehouse_name: { type: String, default: null },
    state_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    state_name: { type: String, default: null },
    item_key: { type: String, required: true, index: true },
    item_name: { type: String, default: null },
    sku_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    combo_kit_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    brand_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    brand_name: { type: String, default: null },
    product_category: { type: String, default: null },
    capacity_kw: { type: Number, default: null },

    // Live calculation snapshots (zero static numbers)
    rule_id: { type: mongoose.Schema.Types.ObjectId, ref: 'demand_alert_rules', default: null },
    demand_mode_used: { type: String, default: 'max_of_both' },
    last_order_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    last_order_number: { type: String, default: null },
    last_order_date: { type: Date, default: null },
    last_order_qty: { type: Number, default: 0 },
    repeat_baseline_qty: { type: Number, default: 0 },
    live_open_qty: { type: Number, default: 0 },
    period_actual_qty: { type: Number, default: 0 },
    effective_demand_qty: { type: Number, default: 0 },
    available_stock_qty: { type: Number, default: 0 },
    in_transit_po_qty: { type: Number, default: 0 },
    net_shortfall_qty: { type: Number, default: 0 },
    surge_percent: { type: Number, default: 0 },

    // Matched warehouse-linked partners
    preferred_supplier_type: { type: String, default: null },
    matched_partner_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'suppliers' }],

    status: {
        type: String,
        enum: ['open', 'acknowledged', 'po_drafted', 'resolved', 'dismissed'],
        default: 'open',
        index: true
    },
    linked_po_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    dismiss_reason: { type: String, default: null },
    last_calculated_at: { type: Date, default: Date.now },
    acknowledged_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    acknowledged_at: { type: Date, default: null }
}, {
    collection: 'demand_alerts',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ warehouse_id: 1, item_key: 1, order_type: 1, alert_type: 1 });

module.exports = supplier_db.models.demand_alerts
    || supplier_db.model('demand_alerts', schema);
