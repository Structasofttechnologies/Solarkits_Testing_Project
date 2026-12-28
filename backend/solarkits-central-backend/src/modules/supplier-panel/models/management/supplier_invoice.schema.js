const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Supplier Billing & Accounts Management (Plan A — Section 7)
 * Enforces separate permissions:
 *  - Invoice Verification & Approval (approved_by)
 *  - Payment Release (payment_released_by)
 */
const schema = new mongoose.Schema({
    supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true, index: true },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null },
    po_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    po_number: { type: String, required: true, trim: true },
    invoice_number: { type: String, required: true, trim: true },
    invoice_date: { type: Date, default: Date.now },
    product_details: { type: String, default: null },
    inverter_type: { type: String, default: null },
    capacity_kw: { type: Number, default: null },
    qty_supplied: { type: Number, required: true, min: 0 },
    grn_verified_qty: { type: Number, default: null },
    rate_per_unit: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    taxable_amount: { type: Number, required: true, min: 0 },
    gst_percent: { type: Number, default: 18 },
    gst_amount: { type: Number, default: 0, min: 0 },
    freight_charges: { type: Number, default: 0, min: 0 },
    total_invoice_value: { type: Number, required: true, min: 0 },
    eway_bill_no: { type: String, default: null },
    transporter_details: { type: String, default: null },
    document_url: { type: String, default: null },

    // Separate Approval vs Payment Release
    invoice_status: {
        type: String,
        enum: ['submitted', 'verified', 'approved', 'returned'],
        default: 'submitted',
        index: true
    },
    verification_remarks: { type: String, default: null },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_by_name: { type: String, default: null },
    approved_at: { type: Date, default: null },

    payment_status: {
        type: String,
        enum: ['pending', 'scheduled', 'released', 'overdue'],
        default: 'pending',
        index: true
    },
    credit_period_days: { type: Number, default: 0 },
    due_date: { type: Date, default: null },
    payment_reference: { type: String, default: null },
    payment_released_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    payment_released_by_name: { type: String, default: null },
    payment_released_at: { type: Date, default: null },
    paid_amount: { type: Number, default: 0 }
}, {
    collection: 'supplier_invoices',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ supplier_id: 1, invoice_number: 1 }, { unique: true });

module.exports = supplier_db.models.supplier_invoices
    || supplier_db.model('supplier_invoices', schema);
