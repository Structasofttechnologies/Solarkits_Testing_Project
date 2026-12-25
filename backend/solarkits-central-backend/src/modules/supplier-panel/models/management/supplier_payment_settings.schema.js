const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Supplier-Wise Payment Settings (Boss earlier Screenshot 1, 1:42 pm)
 * Overrides general_payment_settings when use_general_defaults === false.
 */
const milestoneSchema = new mongoose.Schema({
    label:   { type: String, required: true, trim: true },
    percent: { type: Number, required: true, min: 0, max: 100 },
    trigger: { type: String, required: true, trim: true }
}, { _id: false });

const schema = new mongoose.Schema({
    supplier_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'suppliers',
        required: true,
        unique: true,
        index: true
    },
    use_general_defaults: { type: Boolean, default: true },
    credit_period_days:   { type: Number, default: null, min: 0 },
    advance_percent:      { type: Number, default: null, min: 0, max: 100 },
    milestone_splits:     [milestoneSchema],
    allowed_payment_modes: [{
        type: String,
        enum: ['neft', 'rtgs', 'imps', 'upi', 'cheque', 'lc', 'other']
    }],
    tds_percent:          { type: Number, default: null, min: 0, max: 100 },
    special_terms_notes:  { type: String, trim: true, default: null },
    effective_from:       { type: Date, default: null },
    effective_to:         { type: Date, default: null },
    approval_status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'approved'
    },
    updated_by:      { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'supplier_payment_settings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.supplier_payment_settings
    || supplier_db.model('supplier_payment_settings', schema);
