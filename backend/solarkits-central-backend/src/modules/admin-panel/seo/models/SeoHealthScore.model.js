const mongoose = require('mongoose');

const seoHealthScoreSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    countryCode: { type: String, default: 'ALL', uppercase: true, trim: true },
    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    previousScore: { type: Number, min: 0, max: 100, default: null },
    scoreDelta: { type: Number, default: 0 },
    weights: {
      technical: { type: Number, default: 25 },
      onPage: { type: Number, default: 20 },
      content: { type: Number, default: 20 },
      performance: { type: Number, default: 15 },
      indexing: { type: Number, default: 10 },
      links: { type: Number, default: 10 },
    },
    categoryScores: {
      technical: { type: Number, min: 0, max: 100, default: 0 },
      onPage: { type: Number, min: 0, max: 100, default: 0 },
      content: { type: Number, min: 0, max: 100, default: 0 },
      performance: { type: Number, min: 0, max: 100, default: 0 },
      indexing: { type: Number, min: 0, max: 100, default: 0 },
      links: { type: Number, min: 0, max: 100, default: 0 },
    },
    changeReasons: [{ type: String, trim: true }],
    isConfigOnly: { type: Boolean, default: false },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'seo_score_history' }
);

seoHealthScoreSchema.index({ websiteId: 1, countryCode: 1, recordedAt: -1 });

module.exports = mongoose.model('SeoHealthScore', seoHealthScoreSchema);
