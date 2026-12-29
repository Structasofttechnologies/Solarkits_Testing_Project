const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Centralized Supplier & OEM Overall Settings (Plan A — Section 12)
 * Dynamic global configuration — zero developer intervention needed for normal changes.
 */
const schema = new mongoose.Schema({
    config_key: { type: String, default: 'GLOBAL', unique: true, index: true },
    onboarding_approval_mandatory: { type: Boolean, default: true },
    director_approval_enabled: { type: Boolean, default: true },
    director_approval_types: {
        type: [String],
        default: ['rate', 'special_pricing', 'bulk_rate', 'discount', 'credit_period', 'delivery_charge', 'replacement_stock', 'agreement']
    },
    default_rate_mode: { type: String, enum: ['fixed', 'quantity_slab', 'order_time'], default: 'fixed' },
    allow_multiple_supplier_allocation: { type: Boolean, default: true },
    allow_split_supply_orders: { type: Boolean, default: true },
    allow_cross_region_allocation: { type: Boolean, default: false },
    qr_service_enabled_default: { type: Boolean, default: true },
    replacement_stock_mandatory_for_oem: { type: Boolean, default: true },
    separate_invoice_and_payment_roles: { type: Boolean, default: true },
    profitability_admin_only: { type: Boolean, default: true },
    tat_cron_enabled: { type: Boolean, default: true },
    tat_cron_interval_hours: { type: Number, default: 2, min: 1, max: 24 },
    channels: {
        in_app: { type: Boolean, default: true },
        email: { type: Boolean, default: false },
        whatsapp: { type: Boolean, default: false }
    },
    role_notification_prefs: {
        type: mongoose.Schema.Types.Mixed,
        default: {
            supplier_admin: { in_app: true, email: true, whatsapp: false },
            accounts_manager: { in_app: true, email: true, whatsapp: false },
            dispatch_manager: { in_app: true, email: true, whatsapp: false },
            service_manager: { in_app: true, email: true, whatsapp: false },
            director: { in_app: true, email: true, whatsapp: false }
        }
    },
    audit_log_retention_days: { type: Number, default: 365, min: 30 },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'supplier_overall_settings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.supplier_overall_settings
    || supplier_db.model('supplier_overall_settings', schema);
