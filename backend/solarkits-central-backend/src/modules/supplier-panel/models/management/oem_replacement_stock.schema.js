const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Dedicated OEM Replacement Inverter Stock (Plan A — Section 9B)
 * STRICT BUSINESS RULE: Maintained as a dedicated service inventory,
 * completely SEPARATE from regular saleable WarehouseStock.
 */
const ledgerEntrySchema = new mongoose.Schema({
    action: {
        type: String,
        enum: ['opening', 'received', 'reserved', 'issued', 'released', 'defective_returned'],
        required: true
    },
    qty: { type: Number, required: true },
    ticket_id: { type: String, default: null },
    old_serial_number: { type: String, default: null },
    replacement_serial_number: { type: String, default: null },
    warranty_verified: { type: Boolean, default: false },
    defective_condition: { type: String, default: null },
    oem_reimbursement_status: {
        type: String,
        enum: ['na', 'pending', 'approved', 'settled'],
        default: 'na'
    },
    remarks: { type: String, default: null },
    actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_name: { type: String, default: null },
    created_at: { type: Date, default: Date.now }
}, { _id: true });

const schema = new mongoose.Schema({
    supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true, index: true },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', required: true, index: true },
    brand_name: { type: String, required: true, trim: true },
    model_name: { type: String, required: true, trim: true },
    inverter_type: { type: String, default: 'On-grid', trim: true },
    capacity_kw: { type: Number, required: true, min: 0 },
    opening_stock: { type: Number, default: 0, min: 0 },
    received_stock: { type: Number, default: 0, min: 0 },
    issued_stock: { type: Number, default: 0, min: 0 },
    reserved_stock: { type: Number, default: 0, min: 0 },
    available_stock: { type: Number, default: 0, min: 0 },
    min_stock_level: { type: Number, default: 2, min: 0 },
    needs_replenishment: { type: Boolean, default: false, index: true },
    ledger: [ledgerEntrySchema],
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'oem_replacement_stocks',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ supplier_id: 1, warehouse_id: 1, model_name: 1 }, { unique: true });

module.exports = supplier_db.models.oem_replacement_stocks
    || supplier_db.model('oem_replacement_stocks', schema);
