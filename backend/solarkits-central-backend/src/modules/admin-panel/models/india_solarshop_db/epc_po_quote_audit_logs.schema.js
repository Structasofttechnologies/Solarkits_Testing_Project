const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

/**
 * epc_po_quote_audit_logs
 *
 * Immutable audit history for every PO quote request action:
 * submission, price edit, validity extension, token change, share, payment, verification, PO initiation.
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
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },

    action: { type: String, required: true, trim: true },
    old_status: { type: String, default: null },
    new_status: { type: String, default: null },
    performed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    performed_by_role: { type: String, default: 'system' },
    performed_by_name: { type: String, default: null },
    reason: { type: String, default: null },
    changes: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  {
    collection: 'epc_po_quote_audit_logs',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  }
);

schema.index({ po_quote_request_id: 1, created_at: -1 });

module.exports = db.model('epc_po_quote_audit_logs', schema);
