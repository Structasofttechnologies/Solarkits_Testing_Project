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
    action: { type: String, required: true, trim: true },
    from_status: { type: String, default: null },
    to_status: { type: String, default: null },
    actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_role: { type: String, default: null },
    actor_name: { type: String, default: null },
    note: { type: String, default: null, maxlength: 2000 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    collection: 'epc_po_quote_audit_logs',
    timestamps: { createdAt: 'created_at', updatedAt: false },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

module.exports = db.model('epc_po_quote_audit_logs', schema);
