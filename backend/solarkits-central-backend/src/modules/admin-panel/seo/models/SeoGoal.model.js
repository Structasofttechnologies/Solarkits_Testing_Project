const mongoose = require('mongoose');

const seoGoalSchema = new mongoose.Schema(
  {
    goalScope: { type: String, enum: ['website', 'page'], required: true },
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    pageId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoPage', default: null },
    countryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    periodType: {
      type: String,
      enum: ['monthly', 'quarterly', 'yearly', 'custom'],
      default: 'monthly',
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },

    // Website-level & shared targets
    organicTrafficTarget: { type: Number, default: 0, min: 0 },
    searchImpressionsTarget: { type: Number, default: 0, min: 0 },
    clickTarget: { type: Number, default: 0, min: 0 },
    ctrTarget: { type: Number, default: 0, min: 0 },
    keywordsTop3Target: { type: Number, default: 0, min: 0 },
    keywordsTop10Target: { type: Number, default: 0, min: 0 },
    keywordsTop20Target: { type: Number, default: 0, min: 0 },
    organicLeadTarget: { type: Number, default: 0, min: 0 },
    conversionTarget: { type: Number, default: 0, min: 0 },
    conversionType: {
      type: String,
      enum: ['enquiry', 'registration', 'quotation', 'order', 'all'],
      default: 'all',
    },
    seoHealthTarget: { type: Number, default: 80, min: 0, max: 100 },

    // Page-level specific fields
    primaryKeyword: { type: String, trim: true, default: '' },
    secondaryKeywords: [{ type: String, trim: true }],
    targetRanking: { type: Number, default: null }, // e.g., 3 for Top 3, 10 for Top 10
    targetTrackedKeywordsCount: { type: Number, default: 0, min: 0 },

    // Ownership & Review
    assignedOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
    assignedOwnerName: { type: String, trim: true, default: '' },
    reviewFrequency: {
      type: String,
      enum: ['daily', 'weekly', 'monthly'],
      default: 'weekly',
    },

    // Configurable achievement status thresholds (%)
    statusThresholds: {
      achievedMin: { type: Number, default: 100 },
      onTrackMin: { type: Number, default: 80 },
      atRiskMin: { type: Number, default: 50 },
    },

    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_goals' }
);

seoGoalSchema.index({ goalScope: 1, websiteId: 1, countryCode: 1, isActive: 1 });
seoGoalSchema.index({ pageId: 1, isActive: 1 });

module.exports = mongoose.model('SeoGoal', seoGoalSchema);
