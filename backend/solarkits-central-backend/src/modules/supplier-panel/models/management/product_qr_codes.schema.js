const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Product QR Code Registry (Plan A — Section 9C)
 * Every supplier inverter requiring front-end service gets a unique QR code
 * linked to serial, supplier, PO, invoice, and warranty dates.
 */
const schema = new mongoose.Schema({
    qr_code: { type: String, required: true, unique: true, index: true },
    serial_number: { type: String, required: true, unique: true, trim: true, index: true },
    supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true, index: true },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null },
    po_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    po_number: { type: String, default: null },
    invoice_no: { type: String, default: null },
    product_category: { type: String, default: 'Inverter', trim: true },
    brand_name: { type: String, required: true, trim: true },
    model_name: { type: String, required: true, trim: true },
    inverter_type: { type: String, default: 'On-grid', trim: true },
    capacity_kw: { type: Number, required: true, min: 0 },
    warranty_start_date: { type: Date, default: null },
    warranty_end_date: { type: Date, default: null },
    installation_location: { type: String, default: null },
    customer_name: { type: String, default: null },
    customer_phone: { type: String, default: null },
    commissioned_at: { type: Date, default: null },
    service_responsibility: {
        type: String,
        enum: ['front_end', 'back_end', 'both', 'internal'],
        default: 'front_end'
    },
    status: {
        type: String,
        enum: ['active', 'under_service', 'replaced', 'retired'],
        default: 'active'
    },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null }
}, {
    collection: 'product_qr_codes',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.product_qr_codes
    || supplier_db.model('product_qr_codes', schema);
