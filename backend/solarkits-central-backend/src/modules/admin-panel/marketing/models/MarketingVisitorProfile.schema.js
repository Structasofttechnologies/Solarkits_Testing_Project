const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const consentSchema = new mongoose.Schema(
  {
    necessary: { type: Boolean, default: true },
    analytics: { type: Boolean, default: true },
    marketing: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['accepted_all', 'essential_only', 'custom', 'pending'],
      default: 'pending'
    },
    updated_at: { type: Date, default: null }
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    visitor_id: { type: String, required: true, unique: true, trim: true, index: true },
    identity_fingerprint: { type: String, trim: true, index: true, default: null },
    merged_visitor_ids: { type: [String], default: [] },

    websites_visited: { type: [String], default: [], index: true },
    first_site_key: { type: String, trim: true, index: true, default: 'solarkits_main' },
    last_site_key: { type: String, trim: true, index: true, default: 'solarkits_main' },
    last_page_path: { type: String, trim: true, default: '/' },
    landing_url: { type: String, trim: true, default: '/' },
    referrer: { type: String, trim: true, default: null },

    // Last-touch & campaign attribution (from signed sk_mkt_attr cookie or URL UTM)
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_campaigns', default: null, index: true },
    short_code: { type: String, trim: true, default: null },
    utm_source: { type: String, trim: true, index: true, default: null },
    utm_medium: { type: String, trim: true, default: null },
    utm_campaign: { type: String, trim: true, index: true, default: null },
    utm_content: { type: String, trim: true, default: null },
    utm_term: { type: String, trim: true, default: null },
    signed_attr_verified: { type: Boolean, default: false },

    cookie_consent: { type: consentSchema, default: () => ({}) },

    // Linked known identity (populated on lead submit / login / quote)
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null, index: true },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: 'website_epc_leads', default: null },
    contact_email: { type: String, trim: true, lowercase: true, index: true, sparse: true },
    contact_phone: { type: String, trim: true, index: true, sparse: true },
    contact_name: { type: String, trim: true, default: null },
    detection_source: {
      type: String,
      enum: ['auth_session', 'campaign_click', 'known_cookie', 'lead_submit', 'google_one_tap', 'anonymous'],
      default: 'anonymous',
      index: true
    },
    last_identified_at: { type: Date, default: null },

    ip_address: { type: String, trim: true, default: null },
    country_name: { type: String, trim: true, default: null },
    state_name: { type: String, trim: true, default: null },
    cluster_name: { type: String, trim: true, default: null },
    district_name: { type: String, trim: true, default: null },
    city_name: { type: String, trim: true, default: null },
    last_search_query: { type: String, trim: true, default: null },
    search_queries: { type: [String], default: [] },
    device_type: { type: String, trim: true, default: 'desktop' },
    browser_language: { type: String, trim: true, default: null },
    screen_resolution: { type: String, trim: true, default: null },
    user_agent: { type: String, trim: true, default: null },

    total_visits: { type: Number, default: 1 },
    total_page_views: { type: Number, default: 1 },
    total_duration_seconds: { type: Number, default: 0 },
    is_returning: { type: Boolean, default: false, index: true },
    has_converted: { type: Boolean, default: false, index: true },
    dedup_merges: { type: Number, default: 0 },

    first_seen_at: { type: Date, default: Date.now, index: true },
    last_seen_at: { type: Date, default: Date.now, index: true }
  },
  {
    collection: 'marketing_visitor_profiles',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

schema.index({ last_seen_at: -1 });
schema.index({ 'cookie_consent.status': 1, last_seen_at: -1 });

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.model('marketing_visitor_profiles', schema);
