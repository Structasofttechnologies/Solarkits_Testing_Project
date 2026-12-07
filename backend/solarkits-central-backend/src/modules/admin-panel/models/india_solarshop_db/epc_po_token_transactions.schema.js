const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema(
  {
    quote_request_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'epc_po_quote_requests',
      required: true,
      index: true,
    },
    request_id: { type: String, required: true, index: true },
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null, index: true },
    amount_paise: { type: Number, required: true, min: 0 },
    payment_mode: {
      type: String,
      enum: ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'BANK_TRANSFER', 'OTHER'],
      default: 'BANK_TRANSFER',
    },
    utr_number: { type: String, required: true, trim: true },
    bank_name: { type: String, default: null, trim: true },
    account_holder: { type: String, default: null, trim: true },
    payment_date: { type: Date, default: Date.now },
    proof_url: { type: String, default: null },
    remarks: { type: String, default: null, maxlength: 1000 },
    verification_status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    verified_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    verified_at: { type: Date, default: null },
    verification_notes: { type: String, default: null, maxlength: 1000 },
    submitted_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    deleted_at: { type: Date, default: null, index: true },
  },
  {
    collection: 'epc_po_token_transactions',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.model('epc_po_token_transactions', schema);
