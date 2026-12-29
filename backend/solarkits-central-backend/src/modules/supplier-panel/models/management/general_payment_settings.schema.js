const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * General Payment Settings (Singleton — Boss earlier Screenshot 1, 1:42 pm)
 * Global defaults inherited by all suppliers unless overridden in
 * supplier_payment_settings.
 */
const milestoneSchema = new mongoose.Schema({
    label:   { type: String, required: true, trim: true },
    percent: { type: Number, required: true, min: 0, max: 100 },
    trigger: { type: String, required: true, trim: true }
}, { _id: false });

const schema = new mongoose.Schema({
    config_key: { type: String, default: 'GLOBAL', unique: true },
    credit_period_days: { type: Number, default: 0, min: 0 },
    advance_percent:    { type: Number, default: 0, min: 0, max: 100 },
    milestone_splits:   [milestoneSchema],
    allowed_payment_modes: [{
        type: String,
        enum: ['neft', 'rtgs', 'imps', 'upi', 'cheque', 'lc', 'other']
    }],
    invoice_approval_required:      { type: Boolean, default: true },
    separate_payment_release_role:  { type: Boolean, default: true },
    overdue_reminder_days:          [{ type: Number }],
    auto_hold_on_dispute:           { type: Boolean, default: true },
    exclude_recoverable_itc_gst:    { type: Boolean, default: true },
    tds_percent_default:            { type: Number, default: 0, min: 0, max: 100 },
    notes:      { type: String, trim: true, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'general_payment_settings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.general_payment_settings
    || supplier_db.model('general_payment_settings', schema);
