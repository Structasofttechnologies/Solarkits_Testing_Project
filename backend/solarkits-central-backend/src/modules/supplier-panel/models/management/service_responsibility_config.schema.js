const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Service Responsibility Configuration (Plan A — Section 9A)
 * Maps Partner / Product Category / Brand / Model → Front-End / Back-End / Both / Internal.
 */
const schema = new mongoose.Schema({
    partner_type: {
        type: String,
        enum: ['oem_partner', 'supplier', 'both', 'internal'],
        default: 'supplier'
    },
    supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', default: null, index: true },
    template_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    product_category: { type: String, default: 'Inverter', trim: true },
    brand_name: { type: String, default: null, trim: true },
    model_name: { type: String, default: null, trim: true },
    service_responsibility: {
        type: String,
        enum: ['front_end', 'back_end', 'both', 'internal'],
        required: true,
        default: 'front_end'
    },
    qr_service_enabled: { type: Boolean, default: true },
    replacement_stock_mandatory: { type: Boolean, default: false },
    resolution_tat_hours: { type: Number, default: 48, min: 1 },
    is_active: { type: Boolean, default: true, index: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by_name: { type: String, default: null }
}, {
    collection: 'service_responsibility_configs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

schema.index({ supplier_id: 1, product_category: 1, is_active: 1 });

module.exports = supplier_db.models.service_responsibility_configs
    || supplier_db.model('service_responsibility_configs', schema);
