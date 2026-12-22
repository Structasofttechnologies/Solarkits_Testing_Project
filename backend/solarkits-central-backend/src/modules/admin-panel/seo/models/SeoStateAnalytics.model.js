const mongoose = require('mongoose');

const seoStateAnalyticsSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    countryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    stateName: { type: String, required: true, trim: true },
    date: { type: Date, required: true },
    granularity: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'daily' },
    organicVisitors: { type: Number, default: 0 },
    sessions: { type: Number, default: 0 },
    enquiries: { type: Number, default: 0 },
    source: { type: String, enum: ['ga4'], default: 'ga4' },
    syncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'seo_state_analytics' }
);

seoStateAnalyticsSchema.index({ countryCode: 1, stateName: 1, date: -1 });
seoStateAnalyticsSchema.index(
  { websiteId: 1, countryCode: 1, stateName: 1, date: 1, granularity: 1, source: 1 },
  { unique: true }
);

module.exports = mongoose.model('SeoStateAnalytics', seoStateAnalyticsSchema);
