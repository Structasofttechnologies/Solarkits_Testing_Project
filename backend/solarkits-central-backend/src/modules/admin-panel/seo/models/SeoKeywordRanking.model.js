const mongoose = require('mongoose');

const seoKeywordRankingSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    countryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    pageUrl: { type: String, trim: true, default: '' },
    query: { type: String, required: true, trim: true },
    clicks: { type: Number, default: 0 },
    impressions: { type: Number, default: 0 },
    ctr: { type: Number, default: 0 },
    position: { type: Number, default: 0 },
    syncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'seo_keyword_rankings' }
);

seoKeywordRankingSchema.index(
  { websiteId: 1, pageUrl: 1, countryCode: 1, query: 1 },
  { unique: true }
);
seoKeywordRankingSchema.index({ websiteId: 1, countryCode: 1, position: 1, clicks: -1 });

module.exports = mongoose.model('SeoKeywordRanking', seoKeywordRankingSchema);
