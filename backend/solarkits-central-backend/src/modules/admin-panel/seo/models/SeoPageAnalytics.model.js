const mongoose = require('mongoose');

const seoPageAnalyticsSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    pageId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoPage', default: null },
    pageUrl: { type: String, trim: true, default: '' },
    countryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    date: { type: Date, required: true },
    granularity: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'daily' },

    // Traffic & Search Console metrics
    organicVisitors: { type: Number, default: 0 },
    sessions: { type: Number, default: 0 },
    impressions: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    ctr: { type: Number, default: 0 }, // percentage 0-100
    avgPosition: { type: Number, default: 0 },

    // Keyword counts
    keywordsTop3: { type: Number, default: 0 },
    keywordsTop10: { type: Number, default: 0 },
    keywordsTop20: { type: Number, default: 0 },
    keywordsMeetingTarget: { type: Number, default: 0 },
    totalTrackedKeywords: { type: Number, default: 0 },

    // Business conversions
    enquiries: { type: Number, default: 0 },
    registrations: { type: Number, default: 0 },
    quotations: { type: Number, default: 0 },
    orders: { type: Number, default: 0 },
    revenue: { type: Number, default: 0 },

    // Dimensional breakdowns
    deviceBreakdown: {
      desktop: { type: Number, default: 0 },
      mobile: { type: Number, default: 0 },
      tablet: { type: Number, default: 0 },
    },
    regionBreakdown: [
      {
        region: { type: String, trim: true },
        visitors: { type: Number, default: 0 },
      },
    ],
    source: {
      type: String,
      enum: ['ga4', 'gsc', 'crm', 'combined', 'manual_import'],
      default: 'combined',
    },
    isEstimated: { type: Boolean, default: false },
    syncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'seo_page_analytics' }
);

seoPageAnalyticsSchema.index({ websiteId: 1, countryCode: 1, date: -1 });
seoPageAnalyticsSchema.index({ pageId: 1, date: -1 });
seoPageAnalyticsSchema.index(
  { websiteId: 1, pageUrl: 1, countryCode: 1, date: 1, granularity: 1, source: 1 },
  { unique: true }
);

module.exports = mongoose.model('SeoPageAnalytics', seoPageAnalyticsSchema);
