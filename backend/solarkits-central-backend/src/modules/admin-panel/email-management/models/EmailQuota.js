const mongoose = require('mongoose');
const { USER_DB: db } = require('../../../../config/databases');

const schema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ['sender', 'aws_ses', 'smtp', 'gmail_smtp', 'resend'],
      required: true,
      unique: true,
      index: true
    },
    display_name: { type: String, required: true },
    plan_name: { type: String, default: '' },
    daily_limit: { type: Number, default: 100 },
    monthly_limit: { type: Number, default: 3000 },
    allocated_limit: { type: Number, default: 3000 },
    used_count: { type: Number, default: 0 },
    remaining_count: { type: Number, default: 3000 },
    reset_period: {
      type: String,
      enum: ['rolling_24h', 'monthly', 'unlimited'],
      default: 'monthly'
    },
    plan_tier: {
      type: String,
      enum: ['free', 'paid'],
      default: 'free'
    },
    is_testing_mode: { type: Boolean, default: false },
    topup_url: { type: String, default: '' },
    pricing_url: { type: String, default: '' },
    period_start: { type: Date, default: Date.now },
    period_end: { type: Date },
    low_quota_threshold: { type: Number, default: 1000 },
    is_low_quota_alert_sent: { type: Boolean, default: false },
    last_synced_at: { type: Date, default: Date.now },
    is_panel_split_enabled: { type: Boolean, default: false },
    panel_allocations: {
      lead_marketing: {
        allocated_limit: { type: Number, default: 0 },
        used_count: { type: Number, default: 0 }
      },
      epc_marketing: {
        allocated_limit: { type: Number, default: 0 },
        used_count: { type: Number, default: 0 }
      }
    }
  },
  {
    collection: 'email_quotas',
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
  if (targetDb.models && targetDb.models['email_quotas']) {
    return targetDb.models['email_quotas'];
  }
  return targetDb.model('email_quotas', schema);
};

module.exports = getModel();
