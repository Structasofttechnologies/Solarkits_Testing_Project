const mongoose = require('mongoose');

const seoCountrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true, unique: true },
    language: { type: String, default: 'en', trim: true },
    searchEngine: { type: String, default: 'google.co.in', trim: true },
    currency: { type: String, default: 'INR', uppercase: true, trim: true },
    regions: [
      {
        name: { type: String, trim: true },
        type: { type: String, enum: ['state', 'city', 'region', 'territory'], default: 'state' },
        code: { type: String, trim: true },
      },
    ],
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_countries' }
);

seoCountrySchema.index({ isActive: 1 });

module.exports = mongoose.model('SeoCountry', seoCountrySchema);
