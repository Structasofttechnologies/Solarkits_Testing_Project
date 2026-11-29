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

const schema = new mongoose.Schema(
  {
    purpose_id: { type: String, required: true, unique: true, trim: true, index: true },
    label: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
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
    primary_color: { type: String, trim: true, default: '#1E3A8A' },
    accent_color: { type: String, trim: true, default: '#ea580c' },
    wa_header_text: { type: String, trim: true, default: '' },
    wa_body: { type: String, trim: true, default: '' },
    wa_footer: { type: String, trim: true, default: 'SolarKits India | WhatsApp: +91 77779 39842' },
    sub_headings: { type: [subHeadingOverrideSchema], default: [] },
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
