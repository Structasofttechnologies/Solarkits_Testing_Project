const mongoose = require('mongoose');

const seoPageSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
    countryCode: { type: String, default: 'IN', uppercase: true, trim: true },
    url: { type: String, required: true, trim: true },
    path: { type: String, required: true, trim: true },
    title: { type: String, trim: true, default: '' },
    metaDescription: { type: String, trim: true, default: '' },
    pageCategory: {
      type: String,
      enum: ['home', 'product', 'kit', 'industry', 'blog', 'landing_page', 'category', 'other'],
      default: 'other',
    },
    primaryKeyword: { type: String, trim: true, default: '' },
    secondaryKeywords: [{ type: String, trim: true }],
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
    ownerName: { type: String, trim: true, default: '' },
    seoStatus: {
      type: String,
      enum: ['on_track', 'at_risk', 'behind_target', 'achieved', 'untracked'],
      default: 'untracked',
    },
    currentRanking: { type: Number, default: null },
    lastSeoUpdate: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_pages' }
);

seoPageSchema.index({ websiteId: 1, url: 1, countryCode: 1 }, { unique: true });
seoPageSchema.index({ websiteId: 1, pageCategory: 1, seoStatus: 1 });

module.exports = mongoose.model('SeoPage', seoPageSchema);
