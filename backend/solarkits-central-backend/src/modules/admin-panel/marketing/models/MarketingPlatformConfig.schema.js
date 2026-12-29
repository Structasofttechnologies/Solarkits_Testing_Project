const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const platformLinkItemSchema = new mongoose.Schema(
  {
    link_key: { type: String, required: true, trim: true },
    group_name: { type: String, trim: true, default: 'SolarKits Platform' },
    label: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    applicable_panels: {
      type: [{ type: String, enum: ['epc_marketing', 'lead_marketing'] }],
      default: ['epc_marketing', 'lead_marketing']
    },
    is_active: { type: Boolean, default: true },
    sort_order: { type: Number, default: 0 }
  },
  { _id: false }
);

const bannerAssetSchema = new mongoose.Schema(
  {
    asset_key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const trustMetricSchema = new mongoose.Schema(
  {
    value: { type: String, trim: true, required: true },
    label: { type: String, trim: true, required: true }
  },
  { _id: false }
);

const automationJourneyStepSchema = new mongoose.Schema(
  {
    step_order: { type: Number, required: true },
    step_name: { type: String, required: true, trim: true },
    required_previous_step_event: { type: String, trim: true, default: 'cta_clicked' },
    channel: { type: String, enum: ['email', 'whatsapp', 'both'], default: 'both' },
    delay_value: { type: Number, default: 24 },
    delay_unit: { type: String, enum: ['minutes', 'hours', 'days'], default: 'hours' },
    delay_minutes: { type: Number, default: 1440 },
    is_enabled: { type: Boolean, default: true }
  },
  { _id: false }
);

const automationRuleSchema = new mongoose.Schema(
  {
    rule_id: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    trigger_event: { type: String, trim: true, default: 'Form Submission Received' },
    channel: { type: String, trim: true, default: 'Email + WhatsApp' },
    action: { type: String, trim: true, default: '' },
    delay: { type: String, trim: true, default: 'Instant' },
    goal_event: { type: String, trim: true, default: 'order_completed' },
    steps: { type: [automationJourneyStepSchema], default: [] },
    is_active: { type: Boolean, default: true }
  },
  { _id: false }
);

const notificationConfigSchema = new mongoose.Schema(
  {
    notif_id: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    severity: { type: String, enum: ['Info', 'Success', 'Warning', 'Critical'], default: 'Info' },
    in_app: { type: Boolean, default: true },
    email: { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: false },
    recipients: { type: String, trim: true, default: 'Super Admin' },
    enabled: { type: Boolean, default: true }
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    config_key: { type: String, required: true, unique: true, default: 'global', trim: true },
    brand_name: { type: String, trim: true, default: 'SolarKits India' },
    brand_email: { type: String, trim: true, default: 'marketing@solarkits.in' },
    contact_phone: { type: String, trim: true, default: '' },
    whatsapp_number: { type: String, trim: true, default: '' },
    logo_url: {
      type: String,
      trim: true,
      default: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795252066/solarkits/branding/solarkits_official_logo.png'
    },
    website_url: { type: String, trim: true, default: 'https://solarkits.in' },
    store_url: { type: String, trim: true, default: 'https://store.solarkits.in/preconfigured-combo-kit' },
    franchise_url: { type: String, trim: true, default: 'https://franchise.solarkits.in' },
    footer_address: { type: String, trim: true, default: 'SolarKits (India) Pvt. Ltd. • Pan-India Clean Energy Supply' },
    default_intelligence_heading: {
      type: String,
      trim: true,
      default: 'Smart Solar Procurement. Zero Headaches.'
    },
    default_intelligence_text: {
      type: String,
      trim: true,
      default:
        'Generate professional branded client proposals in seconds, verify real-time cluster warehouse inventory, and track GST dispatch status from your phone or EPC portal.'
    },
    platform_links: { type: [platformLinkItemSchema], default: [] },
    banner_assets: { type: [bannerAssetSchema], default: [] },
    trust_metrics: { type: [trustMetricSchema], default: [] },
    automation_rules: { type: [automationRuleSchema], default: [] },
    lead_automation_rules: { type: [automationRuleSchema], default: [] },
    notification_configs: { type: [notificationConfigSchema], default: [] },
    wa_controls: {
      daily_promotional_cap: { type: Number, default: 0, min: 0 },
      weekly_promotional_cap: { type: Number, default: 0, min: 0 }, // Legacy/optional; superseded by daily_promotional_cap
      quiet_hours_enabled: { type: Boolean, default: true },
      quiet_start_hour: { type: Number, default: 21, min: 0, max: 23 },
      quiet_end_hour: { type: Number, default: 9, min: 0, max: 23 },
      timezone: { type: String, default: 'Asia/Kolkata' }
    },
    wa_quota: {
      plan_name: { type: String, default: 'Meta WhatsApp Cloud API' },
      allocated_limit: { type: Number, default: 0, min: 0 },
      daily_limit: { type: Number, default: 0, min: 0 },
      monthly_limit: { type: Number, default: 0, min: 0 },
      low_quota_threshold: { type: Number, default: 100, min: 0 },
      topup_url: { type: String, default: 'https://business.facebook.com/billing_hub/accounts' },
      last_reset_at: { type: Date, default: null },
      is_panel_split_enabled: { type: Boolean, default: false },
      panel_allocations: {
        epc_marketing: { allocated_limit: { type: Number, default: 0, min: 0 } },
        lead_marketing: { allocated_limit: { type: Number, default: 0, min: 0 } }
      },
      topup_history: [
        {
          amount: { type: Number, required: true },
          note: { type: String, default: '' },
          added_by: { type: String, default: 'Admin' },
          added_at: { type: Date, default: Date.now }
        }
      ]
    },
    updated_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null }
  },
  {
    collection: 'marketing_platform_configs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

module.exports = db.model('marketing_platform_configs', schema);
