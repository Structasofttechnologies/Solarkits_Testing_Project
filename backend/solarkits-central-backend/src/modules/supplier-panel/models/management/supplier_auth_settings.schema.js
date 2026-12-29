const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Dynamic Supplier Auth & OTP Settings (Singleton — Admin-Controlled)
 * Default: Email ON for Apply OTP & Login; Phone OFF (reserved for staff/sub-users).
 */
const schema = new mongoose.Schema({
    config_key: { type: String, default: 'GLOBAL', unique: true },
    apply_email_otp_enabled: { type: Boolean, default: true },
    apply_phone_otp_enabled: { type: Boolean, default: false },
    login_email_enabled:     { type: Boolean, default: true },
    login_phone_enabled:     { type: Boolean, default: false },
    updated_by:              { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name:         { type: String, default: null }
}, {
    collection: 'supplier_auth_settings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.supplier_auth_settings
    || supplier_db.model('supplier_auth_settings', schema);
