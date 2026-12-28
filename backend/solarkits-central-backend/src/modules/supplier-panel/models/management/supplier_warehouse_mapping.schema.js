const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Warehouse-First Supplier Mapping (Plan A v3 — Boss Screenshot 4)
 * Primary anchor is warehouse_id. Supplier's products are auto-listed from
 * the regional kits configured in that warehouse (warehouse_kit_activations /
 * warehouse_kit_partner_mapping).
 */
const schema = new mongoose.Schema({
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        required: true,
        index: true
    },
    supplier_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'suppliers',
        required: true,
        index: true
    },
    // Admin-ONLY assignment for this warehouse
    role_in_warehouse: {
        type: String,
        enum: ['oem_partner', 'supplier', 'both'],
        required: true
    },
    allowed_order_types: [{
        type: String,
        enum: ['loose', 'bulk_po', 'regular', 'project', 'emergency']
    }],
    priority: {
        type: String,
        enum: ['primary', 'secondary', 'backup'],
        default: 'primary'
    },
    supply_capacity: { type: Number, default: 0, min: 0 },
    lead_time_days:  { type: Number, default: 0, min: 0 },
    allow_cross_region: { type: Boolean, default: false },
    state_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    cluster_ids:  [{ type: mongoose.Schema.Types.ObjectId }],
    district_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    district_names: [{ type: String, trim: true }],
    is_active: { type: Boolean, default: true, index: true },
    notes: { type: String, trim: true, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'supplier_warehouse_mappings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ warehouse_id: 1, supplier_id: 1 }, { unique: true });

module.exports = supplier_db.models.supplier_warehouse_mappings
    || supplier_db.model('supplier_warehouse_mappings', schema);
