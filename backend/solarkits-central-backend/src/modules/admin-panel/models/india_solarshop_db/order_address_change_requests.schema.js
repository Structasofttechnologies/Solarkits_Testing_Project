const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

/**
 * Formal post-confirmation address / delivery change request for Loose Orders.
 * Requires Admin approval before any delivery address or warehouse pin is altered.
 */
const schema = new mongoose.Schema(
  {
    request_number: { type: String, required: true, unique: true, trim: true },
    order_id:       { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    order_model:    { type: String, enum: ['EpcOrder', 'FpoOrder'], default: 'EpcOrder' },
    order_number:   { type: String, default: null, trim: true },
    epc_id:         { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },

    original_address: { type: mongoose.Schema.Types.Mixed, default: {} },
    proposed_address: { type: mongoose.Schema.Types.Mixed, required: true },

    locked_warehouse_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    locked_warehouse_name: { type: String, default: null, trim: true },
    reason:                { type: String, required: true, trim: true, maxlength: 2000 },

    acted_by_type:       { type: String, enum: ['epc', 'bde', 'reseller', 'admin'], default: 'epc' },
    acted_by_id:         { type: mongoose.Schema.Types.ObjectId, default: null },
    acted_by_name:       { type: String, default: null, trim: true },
    on_behalf_of_epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },

    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewed_by:      { type: mongoose.Schema.Types.ObjectId, default: null },
    reviewed_by_name: { type: String, default: null, trim: true },
    reviewed_at:      { type: Date, default: null },
    review_remarks:   { type: String, default: null, maxlength: 2000 },
  },
  {
    collection: 'order_address_change_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () { return this._id; });
schema.index({ order_id: 1, status: 1, created_at: -1 });

module.exports = db.model('order_address_change_requests', schema);
