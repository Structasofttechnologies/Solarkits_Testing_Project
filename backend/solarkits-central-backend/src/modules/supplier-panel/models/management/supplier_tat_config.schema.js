const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Dynamic TAT Tracker & Trigger Configuration (Boss Screenshot 3, 9:48–9:49 am)
 * Zero hardcoded hours/days — Admin controls every trigger, threshold, recipient & channel.
 */
const triggerSchema = new mongoose.Schema({
    event_key: {
        type: String,
        enum: [
            'po_received',
            'acceptance_pending',
            'dispatch_approaching',
            'dispatch_overdue',
            'delivery_overdue',
            'repeated_delay_escalation',
            'service_tat_overdue'
        ],
        required: true
    },
    label:           { type: String, required: true, trim: true },
    is_enabled:      { type: Boolean, default: true },
    threshold_value: { type: Number, default: 0, min: 0 },
    threshold_unit:  { type: String, enum: ['hours', 'days', 'count'], default: 'hours' },
    window_days:     { type: Number, default: null }, // e.g., N delays in Y days
    notify_roles:    [{ type: String }], // supplier_admin, dispatch_manager, service_manager, director, solarkits_admin
    channels:        [{ type: String, enum: ['in_app', 'email', 'whatsapp'] }]
}, { _id: false });

const schema = new mongoose.Schema({
    scope: {
        type: String,
        enum: ['global', 'warehouse', 'supplier'],
        default: 'global',
        index: true
    },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null },
    supplier_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', default: null },
    order_type: {
        type: String,
        enum: ['loose', 'bulk_po', 'regular', 'project', 'emergency', 'all'],
        default: 'all'
    },
    product_category: { type: String, default: 'all' },
    kit_type:         { type: String, default: 'all' },
    capacity_kw:      { type: Number, default: null },
    min_qty:          { type: Number, default: null },
    max_qty:          { type: Number, default: null },
    expected_tat_days: { type: Number, required: true, min: 0 },
    triggers:         [triggerSchema],
    is_active:        { type: Boolean, default: true, index: true },
    updated_by:       { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name:  { type: String, default: null }
}, {
    collection: 'supplier_tat_configs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.supplier_tat_configs
    || supplier_db.model('supplier_tat_configs', schema);
