const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Unified Live Notifications (Admin ↔ Supplier)
 * Zero static data — every notification is emitted from a real action.
 */
const schema = new mongoose.Schema({
    recipient_type: {
        type: String,
        enum: ['admin', 'supplier'],
        required: true,
        index: true
    },
    supplier_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'suppliers',
        default: null,
        index: true
    },
    event_key: { type: String, required: true, trim: true, index: true },
    title:     { type: String, required: true, trim: true },
    message:   { type: String, required: true, trim: true },
    is_read:   { type: Boolean, default: false, index: true },
    read_at:   { type: Date, default: null },
    dedup_key: { type: String, default: null, index: true },
    meta:      { type: mongoose.Schema.Types.Mixed, default: {} }
}, {
    collection: 'supplier_notifications',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ recipient_type: 1, supplier_id: 1, is_read: 1, created_at: -1 });

module.exports = supplier_db.models.supplier_notifications
    || supplier_db.model('supplier_notifications', schema);
