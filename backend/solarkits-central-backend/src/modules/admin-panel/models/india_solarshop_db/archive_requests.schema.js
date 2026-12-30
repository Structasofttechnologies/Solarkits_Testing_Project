const mongoose = require('mongoose');
const { india_solarshop_db } = require('../../config/databases');

const schema = new mongoose.Schema(
  {
    entity_type: {
      type: String,
      required: true,
      enum: [
        'epc_account',
        'epc_company',
        'bde',
        'reseller',
        'cms_user',
        'supplier',
        'bde_lead',
        'epc_lead',
        'marketing_lead',
        'marketing_campaign',
      ],
      index: true,
    },
    entity_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    entity_name: { type: String, default: 'Unknown', trim: true },
    entity_email: { type: String, default: null, trim: true },
    entity_phone: { type: String, default: null, trim: true },
    location_summary: { type: String, default: null, trim: true },

    requested_by_id: { type: String, default: null },
    requested_by_role: {
      type: String,
      default: 'staff',
      enum: ['bde', 'reseller', 'lead_marketing', 'epc_marketing', 'accounts', 'staff', 'admin'],
    },
    requested_by_name: { type: String, default: 'Portal User', trim: true },
    reason: { type: String, default: 'Archive requested', trim: true },

    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewed_by_id: { type: String, default: null },
    reviewed_by_name: { type: String, default: null, trim: true },
    reviewed_at: { type: Date, default: null },
    rejection_reason: { type: String, default: null, trim: true },
  },
  {
    collection: 'archive_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

schema.index({ entity_type: 1, entity_id: 1, status: 1 });
schema.index({ status: 1, created_at: -1 });

module.exports = india_solarshop_db.model('archive_requests', schema);
