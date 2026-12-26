const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const amendmentHistoryEntrySchema = new mongoose.Schema(
  {
    action:     { type: String, required: true, trim: true },
    actor_type: { type: String, default: null },
    actor_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_name: { type: String, default: null },
    note:       { type: String, default: null },
    snapshot:   { type: mongoose.Schema.Types.Mixed, default: null },
    timestamp:  { type: Date, default: Date.now },
  },
  { _id: false }
);

/**
 * Formal PO Delivery Amendment workflow.
 * Never silently overwrites locked PO delivery locations or historical dispatches.
 * Captures original snapshot, proposed location, freight re-costing, tax review & full history.
 */
const schema = new mongoose.Schema(
  {
    amendment_number: { type: String, required: true, unique: true, trim: true },
    fpo_order_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'fpo_orders', required: true, index: true },
    po_number:        { type: String, required: true, trim: true, index: true },
    epc_id:           { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },

    original_location_snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    proposed_location:          { type: mongoose.Schema.Types.Mixed, required: true },
    epc_profile_gst_state_snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    is_cross_state_after:       { type: Boolean, default: false },

    reason:             { type: String, required: true, trim: true, maxlength: 2000 },
    supporting_doc_url: { type: String, default: null, trim: true },

    // Re-costing & Tax Review
    original_freight_paise:  { type: Number, default: 0 },
    revised_freight_paise:   { type: Number, default: 0 },
    freight_delta_paise:     { type: Number, default: 0 },
    tax_review_status:       { type: String, enum: ['pending', 'verified', 'adjusted'], default: 'pending' },
    tax_type:                { type: String, enum: ['CGST_SGST', 'IGST', null], default: null },
    tax_review_notes:        { type: String, default: null, maxlength: 2000 },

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

    amendment_history: { type: [amendmentHistoryEntrySchema], default: [] },
  },
  {
    collection: 'po_delivery_amendments',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () { return this._id; });
schema.index({ fpo_order_id: 1, status: 1, created_at: -1 });

module.exports = db.model('po_delivery_amendments', schema);
