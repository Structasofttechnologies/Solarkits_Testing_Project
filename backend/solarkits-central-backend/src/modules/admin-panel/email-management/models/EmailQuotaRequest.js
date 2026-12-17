const mongoose = require('mongoose');
const { USER_DB: db } = require('../../../../config/databases');

const schema = new mongoose.Schema(
  {
    panel: {
      type: String,
      enum: ['epc_marketing', 'lead_marketing'],
      required: true,
      index: true
    },
    channel: {
      type: String,
      enum: ['email', 'whatsapp'],
      default: 'email',
      index: true
    },
    provider: {
      type: String,
      enum: ['sender', 'aws_ses', 'smtp', 'gmail_smtp', 'resend', 'meta_cloud_api'],
      default: 'resend'
    },
    requested_credits: {
      type: Number,
      required: true,
      min: 1
    },
    approved_credits: {
      type: Number,
      default: 0
    },
    reason: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true
    },
    requested_by: {
      user_id: { type: String, default: '' },
      name: { type: String, default: '' },
      email: { type: String, default: '' },
      role: { type: String, default: '' }
    },
    reviewed_by: {
      user_id: { type: String, default: '' },
      name: { type: String, default: '' },
      email: { type: String, default: '' }
    },
    admin_note: {
      type: String,
      default: ''
    },
    reviewed_at: {
      type: Date,
      default: null
    }
  },
  {
    collection: 'email_quota_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

schema.virtual('id').get(function () {
  return this._id;
});

const getModel = () => {
  const targetDb = db || mongoose;
  if (targetDb.models && targetDb.models['email_quota_requests']) {
    return targetDb.models['email_quota_requests'];
  }
  return targetDb.model('email_quota_requests', schema);
};

module.exports = getModel();
