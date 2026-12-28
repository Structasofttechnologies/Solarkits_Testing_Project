const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

/**
 * Director Commercial Approval Workflow (Plan A — Section 3)
 * Tracks approvals for rates, special pricing, bulk rates, discounts,
 * credit periods, delivery charges, replacement stock & agreements.
 */
const historySchema = new mongoose.Schema({
    action: { type: String, enum: ['proposed', 'approved', 'rejected', 'returned', 'revised'], required: true },
    actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_name: { type: String, default: null },
    actor_role: { type: String, default: null },
    old_value: { type: mongoose.Schema.Types.Mixed, default: null },
    new_value: { type: mongoose.Schema.Types.Mixed, default: null },
    remarks: { type: String, default: null },
    created_at: { type: Date, default: Date.now }
}, { _id: false });

const schema = new mongoose.Schema({
    supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true, index: true },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null },
    action_type: {
        type: String,
        enum: [
            'rate',
            'special_pricing',
            'bulk_rate',
            'discount',
            'credit_period',
            'delivery_charge',
            'replacement_stock',
            'agreement'
        ],
        required: true,
        index: true
    },
    title: { type: String, required: true, trim: true },
    reference_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    old_value: { type: mongoose.Schema.Types.Mixed, default: null },
    new_value: { type: mongoose.Schema.Types.Mixed, default: null },
    remarks: { type: String, default: null },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected', 'returned'],
        default: 'pending',
        index: true
    },
    proposed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    proposed_by_name: { type: String, default: null },
    reviewed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    reviewed_by_name: { type: String, default: null },
    reviewed_at: { type: Date, default: null },
    review_remarks: { type: String, default: null },
    history: [historySchema]
}, {
    collection: 'commercial_approvals',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

module.exports = supplier_db.models.commercial_approvals
    || supplier_db.model('commercial_approvals', schema);
