const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Confirmed Order Production → Supplier Allocation Records
 * Stores dynamic preselection rationale, split supplier allocations,
 * cross-region overrides, emergency reassignments & full audit history.
 */
const componentAllocSchema = new mongoose.Schema({
    component_type:          { type: String, default: 'kit' }, // panel / inverter / bos / kit
    sku_id:                  { type: mongoose.Schema.Types.ObjectId, default: null },
    sku_code:                { type: String, default: null },
    brand_name:              { type: String, default: null },
    qty:                     { type: Number, required: true, min: 1 },
    supplier_id:             { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true },
    supplier_name:           { type: String, default: null },
    supplier_type:           { type: String, default: null },
    priority:                { type: String, enum: ['primary', 'secondary', 'backup'], default: 'primary' },
    rate_card_id:            { type: mongoose.Schema.Types.ObjectId, default: null },
    agreed_rate:             { type: Number, default: 0 },
    is_split:                { type: Boolean, default: false },
    is_override:             { type: Boolean, default: false },
    is_emergency_reassign:   { type: Boolean, default: false },
    po_id:                   { type: mongoose.Schema.Types.ObjectId, default: null },
    po_number:               { type: String, default: null }
}, { _id: false });

const schema = new mongoose.Schema({
    order_id:                { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    order_model:             { type: String, enum: ['EpcOrder', 'FpoOrder'], default: 'EpcOrder' },
    order_number:            { type: String, required: true, trim: true, index: true },
    po_number:               { type: String, default: null, trim: true },
    warehouse_id:            { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null, index: true },
    warehouse_name:          { type: String, default: null },
    delivery_state:          { type: String, default: null },
    delivery_district:       { type: String, default: null },
    combo_kit_id:            { type: mongoose.Schema.Types.ObjectId, default: null },
    kit_name:                { type: String, default: null },
    kit_supplier_type:       { type: String, default: 'multi_brand' },
    order_type:              { type: String, default: 'regular' },
    cross_region_enabled:    { type: Boolean, default: false },
    allocation_status: {
        type: String,
        enum: ['pending', 'confirmed', 'po_created', 'supplied', 'reassigned'],
        default: 'confirmed',
        index: true
    },
    component_allocations:        [componentAllocSchema],
    suggested_suppliers_snapshot: { type: mongoose.Schema.Types.Mixed, default: [] },
    selection_reason:             { type: String, default: null },
    allocated_by:                 { type: mongoose.Schema.Types.ObjectId, default: null },
    allocated_by_name:            { type: String, default: null },
    audit_history: [{
        action:     { type: String, required: true },
        actor_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_name: { type: String, default: null },
        reason:     { type: String, default: null },
        snapshot:   { type: mongoose.Schema.Types.Mixed, default: null },
        created_at: { type: Date, default: Date.now }
    }]
}, {
    collection: 'order_supplier_allocations',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ order_id: 1, order_model: 1 });

module.exports = supplier_db.models.order_supplier_allocations
    || supplier_db.model('order_supplier_allocations', schema);
