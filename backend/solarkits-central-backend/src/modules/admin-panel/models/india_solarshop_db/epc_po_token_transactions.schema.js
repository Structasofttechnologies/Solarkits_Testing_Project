const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

/**
 * epc_po_token_transactions
 *
 * Tracks token payment submissions, bank transfer proof uploads,
 * duplicate transaction reference checks, Admin verification, and receipts.
 */

const schema = new mongoose.Schema(
  {
    po_quote_request_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'epc_po_quote_requests',
      required: true,
      index: true,
    },
    request_id: { type: String, required: true, trim: true, uppercase: true, index: true },
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },

    payment_mode: { type: String, enum: ['ONLINE', 'BANK_TRANSFER', 'OTHER'], required: true },
    amount_paise: { type: Number, required: true, min: 1 },
    transaction_reference: { type: String, required: true, trim: true, uppercase: true, index: true },
    payment_date: { type: Date, default: Date.now },
    bank_name: { type: String, default: null, trim: true },
    proof_url: { type: String, default: null },
    remarks: { type: String, default: null, trim: true },

    verification_status: {
      type: String,
      enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED'],
      default: 'PENDING_VERIFICATION',
      index: true,
    },
    verified_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    verified_by_name: { type: String, default: null },
    verified_at: { type: Date, default: null },
    rejection_reason: { type: String, default: null },
    receipt_number: { type: String, default: null, trim: true },

    submitted_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    submitted_by_role: { type: String, default: 'epc' },
  },
  {
    collection: 'epc_po_token_transactions',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () { return this._id; });
// Prevent duplicate verified/pending UTRs across requests
schema.index(
  { transaction_reference: 1 },
  { unique: true, partialFilterExpression: { verification_status: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } } }
);

module.exports = db.model('epc_po_token_transactions', schema);
