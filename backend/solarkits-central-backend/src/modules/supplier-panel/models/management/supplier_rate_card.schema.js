const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Supplier Rate Cards (Plan A v3 — Boss Screenshot 4: Project Type & Product Type)
 * Supports quantity slabs, order-time OEM rates, fixed rates, and live benchmark comparison.
 */
const slabSchema = new mongoose.Schema({
    min_qty:     { type: Number, required: true, min: 1 },
    max_qty:     { type: Number, default: null }, // null = "Above min_qty"
    asking_rate: { type: Number, required: true, min: 0 },
    agreed_rate: { type: Number, default: null, min: 0 }
}, { _id: false });

const schema = new mongoose.Schema({
    supplier_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'suppliers',
        required: true,
        index: true
    },
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        required: true,
        index: true
    },
    sku_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'pc_product_skus', default: null },
    sku_code:     { type: String, trim: true, default: null },
    combo_kit_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    kit_name:     { type: String, trim: true, default: null },
    template_id:  { type: mongoose.Schema.Types.ObjectId, default: null },
    subtype_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    product_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    brand_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'brands', default: null },
    product_name: { type: String, trim: true, default: null },
    supply_capacity: { type: Number, default: 0, min: 0 },
    moq:             { type: Number, default: 0, min: 0 },
    lead_time_days:  { type: Number, default: 0, min: 0 },

    // Boss SS 4 (10:03 am): choose rates under project type and product type
    project_type: { type: String, trim: true, required: true, index: true }, // e.g. residential / commercial / industrial (from master)
    product_type: { type: String, trim: true, required: true, index: true }, // e.g. on_grid / hybrid / off_grid / solar_panel / bos
    industry_type_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    category_id:      { type: mongoose.Schema.Types.ObjectId, default: null },
    subcategory_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    system_type_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    capacity_kw:  { type: Number, default: null },

    rate_mode: {
        type: String,
        enum: ['quantity_slab', 'order_time', 'fixed'],
        default: 'fixed'
    },
    quantity_slabs: [slabSchema],
    asking_rate: { type: Number, required: true, min: 0 },
    agreed_rate: { type: Number, default: null, min: 0 },

    // Admin-ONLY benchmark & comparison fields (strictly stripped from Supplier APIs)
    benchmark_rate:        { type: Number, default: null },
    target_rate:           { type: Number, default: null },
    market_reference_rate: { type: Number, default: null },
    last_purchase_rate:    { type: Number, default: null },
    variance_amount:       { type: Number, default: 0 },
    variance_percent:      { type: Number, default: 0 },
    is_above_benchmark:    { type: Boolean, default: false, index: true },

    gst_percent:         { type: Number, default: null },
    freight_charge:      { type: Number, default: 0 },
    other_charges:       { type: Number, default: 0 },
    delivery_conditions: { type: String, trim: true, default: null },
    valid_from:          { type: Date, default: null },
    valid_to:            { type: Date, default: null },

    submitted_by_type: { type: String, enum: ['admin', 'supplier'], default: 'admin' },
    submitted_by_id:   { type: mongoose.Schema.Types.ObjectId, default: null },

    approval_status: {
        type: String,
        enum: ['draft', 'pending_approval', 'returned', 'approved', 'rejected', 'expired'],
        default: 'pending_approval',
        index: true
    },
    negotiation_notes: [{
        sender_role:   { type: String, enum: ['admin', 'director', 'supplier'], required: true },
        sender_name:   { type: String, default: null },
        proposed_rate: { type: Number, default: null },
        message:       { type: String, required: true, trim: true },
        visibility:    { type: String, enum: ['shared', 'admin_only'], default: 'shared' },
        created_at:    { type: Date, default: Date.now }
    }],
    approval_history: [{
        action:     { type: String, enum: ['submitted', 'revised', 'approved', 'rejected', 'returned', 'director_escalated'] },
        actor_type: { type: String, enum: ['admin', 'director', 'supplier'] },
        actor_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_name: { type: String, default: null },
        old_rate:   { type: Number, default: null },
        new_rate:   { type: Number, default: null },
        remarks:    { type: String, default: null },
        timestamp:  { type: Date, default: Date.now }
    }],
    is_active: { type: Boolean, default: true, index: true }
}, {
    collection: 'supplier_rate_cards',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ is_active: 1, is_above_benchmark: -1, updated_at: -1 });
schema.index({ supplier_id: 1, warehouse_id: 1, is_active: 1 });
schema.index({ industry_type_id: 1, category_id: 1, is_active: 1 });

module.exports = supplier_db.models.supplier_rate_cards
    || supplier_db.model('supplier_rate_cards', schema);
