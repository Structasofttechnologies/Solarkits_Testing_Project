const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Order-Type Supplier Eligibility Matrix (Boss Screenshot 1, 1:43 pm)
 * Maps each order_type (loose / bulk_po / regular / project) — optionally
 * scoped by warehouse_id — to preferred and allowed supplier types.
 */
const schema = new mongoose.Schema({
    order_type: {
        type: String,
        enum: ['loose', 'bulk_po', 'regular', 'project', 'emergency'],
        required: true,
        index: true
    },
    // null warehouse_id means global default for this order_type
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        default: null,
        index: true
    },
    preferred_supplier_type: {
        type: String,
        enum: ['oem_partner', 'supplier', 'both'],
        required: true
    },
    allowed_supplier_types: [{
        type: String,
        enum: ['oem_partner', 'supplier', 'both']
    }],
    allow_multi_brand: { type: Boolean, default: false },
    is_active: { type: Boolean, default: true },
    notes: { type: String, trim: true, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null }
}, {
    collection: 'order_type_supplier_eligibility',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ order_type: 1, warehouse_id: 1 }, { unique: true });

module.exports = supplier_db.models.order_type_supplier_eligibility
    || supplier_db.model('order_type_supplier_eligibility', schema);
