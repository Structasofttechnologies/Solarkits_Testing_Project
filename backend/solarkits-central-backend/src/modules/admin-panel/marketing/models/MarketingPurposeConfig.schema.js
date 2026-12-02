const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const subHeadingOverrideSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    hero_banner_url: { type: String, trim: true, default: '' },
    subject_prefix: { type: String, trim: true, default: '' },
    email_heading: { type: String, trim: true, default: '' },
    hero_subtitle: { type: String, trim: true, default: '' },
    promo_badge: { type: String, trim: true, default: '' },
    body_intro: { type: String, trim: true, default: '' },
    highlight_points: [{ type: String }],
    cta_text: { type: String, trim: true, default: '' },
    destination_url: { type: String, trim: true, default: '' },
    primary_color: { type: String, trim: true, default: '' },
    accent_color: { type: String, trim: true, default: '' },
    wa_header_text: { type: String, trim: true, default: '' },
    wa_body: { type: String, trim: true, default: '' },
    wa_footer: { type: String, trim: true, default: '' }
  },
  { _id: false }
);

const ctaButtonSchema = new mongoose.Schema(
  {
    button_key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    button_type: {
      type: String,
      enum: ['primary', 'secondary', 'whatsapp', 'call', 'brochure'],
      default: 'primary'
    },
    target_url: { type: String, trim: true, default: '' },
    link_source: {
      type: String,
      enum: ['platform_link', 'website_form', 'kit_page', 'brochure', 'whatsapp_desk', 'custom'],
      default: 'platform_link'
    },
    open_in_new_tab: { type: Boolean, default: true },
    is_default: { type: Boolean, default: false }
  },
  { _id: false }
);

const allowedLinkSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    category: { type: String, trim: true, default: 'General' }
  },
  { _id: false }
);

const step3WidgetSchema = new mongoose.Schema(
  {
    widget_key: { type: String, required: true, trim: true },
    widget_type: {
      type: String,
      enum: [
        'kits_selector',
        'offer_coupon_selector',
        'incentive_voucher_fields',
        'depot_showcase',
        'datasheet_brochure_picker',
        'onboarding_checklist'
      ],
      required: true
    },
    title: { type: String, trim: true, default: '' },
    subtitle: { type: String, trim: true, default: '' },
    badge_text: { type: String, trim: true, default: '' },
    data_source: {
      type: String,
      enum: [
        'warehouse_combo_kits',
        'govt_tender_configs',
        'core_solar_kits',
        'all_kits',
        'offer_masters',
        'manual_voucher',
        'serving_warehouses',
        'website_form_mappings',
        'marketing_templates_assets',
        'admin_checklist'
      ],
      default: 'warehouse_combo_kits'
    },
    filters: { type: mongoose.Schema.Types.Mixed, default: {} },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    is_enabled: { type: Boolean, default: true },
    sort_order: { type: Number, default: 0 }
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    purpose_id: { type: String, required: true, unique: true, trim: true, index: true },
    label: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    applicable_panels: {
      type: [{ type: String, enum: ['epc_marketing', 'lead_marketing'] }],
      default: ['epc_marketing', 'lead_marketing']
    },
    applicable_epc_groups: {
      type: [{ type: String, enum: ['registered', 'verified', 'buyer'] }],
      default: ['registered', 'verified', 'buyer']
    },
    applicable_lead_segments: {
      type: [String],
      default: ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads']
    },
    default_cta: { type: String, trim: true, default: 'view_kit' },
    default_sub_heading: { type: String, trim: true, default: 'Marketing & Promotional' },
    hero_banner_url: { type: String, trim: true, default: '' },
    subject_prefix: { type: String, trim: true, default: '' },
    email_heading: { type: String, trim: true, default: '' },
    hero_subtitle: { type: String, trim: true, default: '' },
    promo_badge: { type: String, trim: true, default: '' },
    body_intro: { type: String, trim: true, default: '' },
    highlight_points: [{ type: String }],
    cta_text: { type: String, trim: true, default: 'Explore SolarKits' },
    destination_url: { type: String, trim: true, default: 'https://store.solarkits.in/preconfigured-combo-kit' },
    cta_buttons: { type: [ctaButtonSchema], default: [] },
    allowed_links: { type: [allowedLinkSchema], default: [] },
    step3_widgets: { type: [step3WidgetSchema], default: [] },
    step5_goal_config: {
      conversion_unit: {
        type: String,
        enum: ['kits_sold', 'epc_signups', 'franchisee_applications', 'store_visits', 'cart_checkouts', 'leads_generated'],
        default: 'kits_sold'
      },
      target_label: { type: String, trim: true, default: 'Target Conversion Volume' },
      require_kit_target: { type: Boolean, default: true }
    },
    primary_color: { type: String, trim: true, default: '#1E3A8A' },
    accent_color: { type: String, trim: true, default: '#ea580c' },
    wa_header_text: { type: String, trim: true, default: '' },
    wa_body: { type: String, trim: true, default: '' },
    wa_footer: { type: String, trim: true, default: '' },
    sub_headings: { type: [subHeadingOverrideSchema], default: [] },
    is_system_default: { type: Boolean, default: false },
    is_active: { type: Boolean, default: true },
    sort_order: { type: Number, default: 0 }
  },
  {
    collection: 'marketing_purpose_configs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.model('marketing_purpose_configs', schema);
