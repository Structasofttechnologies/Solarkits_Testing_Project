const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const categorySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    locked: { type: Boolean, default: false },
    default_enabled: { type: Boolean, default: false }
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    config_key: { type: String, default: 'global', unique: true, trim: true, index: true },
    gate_enabled: { type: Boolean, default: true },
    require_accept_all_to_enter: { type: Boolean, default: false },
    enable_silent_email_detection: { type: Boolean, default: true },
    google_one_tap_client_id: { type: String, trim: true, default: '' },

    badge_text: { type: String, trim: true, default: 'SOLARKITS PRIVACY & COOKIE GATE' },
    title: { type: String, trim: true, default: 'Accept Cookies to Continue to SolarKits' },
    description: {
      type: String,
      trim: true,
      default:
        'Before browsing SolarKits pricing, kits, and partner tools across solarkits.in, store.solarkits.in, and franchise.solarkits.in, please confirm your cookie preferences.'
    },
    accept_button_label: { type: String, trim: true, default: 'Accept All & Enter Website' },
    essential_button_label: { type: String, trim: true, default: 'Essential Cookies Only' },
    customize_button_label: { type: String, trim: true, default: 'Customize Preferences' },
    reopen_pill_label: { type: String, trim: true, default: 'Cookies' },
    privacy_policy_url: { type: String, trim: true, default: 'https://solarkits.in/privacy-policy' },

    categories: {
      type: [categorySchema],
      default: () => [
        {
          key: 'necessary',
          label: 'Strictly Necessary',
          description: 'HttpOnly authentication, cart continuity & CSRF security tokens',
          locked: true,
          default_enabled: true
        },
        {
          key: 'analytics',
          label: 'Cross-Site Analytics & Session Continuity',
          description: 'Unified .solarkits.in journey tracking, deduplication & account recognition',
          locked: false,
          default_enabled: false
        },
        {
          key: 'marketing',
          label: 'Campaign Attribution & Coupons',
          description: 'HMAC-signed voucher codes & seasonal offer continuity',
          locked: false,
          default_enabled: false
        }
      ]
    }
  },
  {
    collection: 'marketing_cookie_configs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

module.exports = db.model('marketing_cookie_configs', schema);
