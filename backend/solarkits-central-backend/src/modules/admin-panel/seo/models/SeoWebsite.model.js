const mongoose = require('mongoose');

const seoWebsiteSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    domain: { type: String, required: true, trim: true, lowercase: true, unique: true },
    baseUrl: { type: String, required: true, trim: true },
    websiteType: {
      type: String,
      enum: ['main', 'store', 'country_site', 'landing_page', 'subdomain'],
      default: 'main',
    },
    defaultCountryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    supportedCountries: [{ type: String, uppercase: true, trim: true }],
    sitemapUrl: { type: String, trim: true, default: '' },
    cmsApiUrl: { type: String, trim: true, default: '' },
    gscSiteUrl: { type: String, trim: true, default: '' },
    ga4PropertyId: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    isDefault: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_websites' }
);

seoWebsiteSchema.index({ status: 1, websiteType: 1 });

module.exports = mongoose.model('SeoWebsite', seoWebsiteSchema);
