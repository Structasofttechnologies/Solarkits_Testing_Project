const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Dynamic Demand Alert Rules (Phase 0 — zero hardcoded thresholds)
 */
const schema = new mongoose.Schema({
    rule_name: { type: String, required: true, trim: true },
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        default: null,
        index: true
    },
    order_type: {
        type: String,
        enum: ['loose', 'bulk_po', 'all'],
        default: 'loose',
        index: true
    },
    product_category: {
        type: String,
        enum: ['inverter', 'solar_panel', 'battery', 'bos', 'kit', 'all'],
        default: 'all'
    },
    brand_id: { type: mongoose.Schema.Types.ObjectId, ref: 'brands', default: null },
    capacity_kw: { type: Number, default: null },
    demand_mode: {
        type: String,
        enum: ['baseline_only', 'live_only', 'max_of_both'],
        default: 'max_of_both'
    },
    lookback_window_days: { type: Number, required: true, min: 1 },
    surge_percent_threshold: { type: Number, default: 0, min: 0 },
    safety_buffer_qty: { type: Number, default: 0, min: 0 },
    notify_admin: { type: Boolean, default: true },
    notify_oem_partner: { type: Boolean, default: true },
    is_active: { type: Boolean, default: true, index: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null }
}, {
    collection: 'demand_alert_rules',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.demand_alert_rules
    || supplier_db.model('demand_alert_rules', schema);
