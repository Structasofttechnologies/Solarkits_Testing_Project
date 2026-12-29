const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Supplier Staff / Sub-Users (Warehouse-Wise Role Management)
 * Boss rule: Mobile number is mainly used for staff/sub-users under different roles.
 */
const schema = new mongoose.Schema({
    supplier_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'suppliers',
        required: true,
        index: true
    },
    // null = all assigned warehouses for this supplier
    warehouse_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'company_warehouses',
        default: null,
        index: true
    },
    name:  { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: null },
    phone: { type: String, required: true, trim: true },
    role: {
        type: String,
        enum: ['supplier_admin', 'accounts_manager', 'dispatch_manager', 'service_manager', 'director'],
        required: true,
        index: true
    },
    is_active:             { type: Boolean, default: true, index: true },
    can_login:             { type: Boolean, default: true },
    passcode:              { type: String, default: null }, // bcrypt hashed PIN/passcode for staff login
    token_version:         { type: Number, default: 0 },
    failed_login_attempts: { type: Number, default: 0 },
    last_failed_login_at:  { type: Date, default: null },
    last_login_at:         { type: Date, default: null },
    notes:                 { type: String, trim: true, default: null }
}, {
    collection: 'supplier_staff',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ supplier_id: 1, phone: 1 }, { unique: true });
schema.index({ supplier_id: 1, created_at: -1 });

module.exports = supplier_db.models.supplier_staff
    || supplier_db.model('supplier_staff', schema);
