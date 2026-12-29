const mongoose = require('mongoose');

const faqItemSchema = new mongoose.Schema(
  {
    question: { type: String, trim: true, required: true },
    answer: { type: String, trim: true, required: true },
  },
  { _id: false }
);

const relatedLinkSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, required: true },
    url: { type: String, trim: true, required: true },
  },
  { _id: false }
);

const seoBlogPostSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', default: null },
    title: { type: String, required: true, trim: true, maxlength: 220 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    excerpt: { type: String, trim: true, default: '', maxlength: 500 },
    content: { type: String, default: '' },
    coverImage: {
      url: { type: String, trim: true, default: '' },
      alt: { type: String, trim: true, default: '' },
      width: { type: Number, default: 1200 },
      height: { type: Number, default: 630 },
    },
    category: { type: String, trim: true, default: 'Solar Guides' },
    tags: [{ type: String, trim: true }],
    authorName: { type: String, trim: true, default: 'SolarKits Editorial Team' },

    // SEO metadata
    metaTitle: { type: String, trim: true, default: '', maxlength: 160 },
    metaDescription: { type: String, trim: true, default: '', maxlength: 320 },
    primaryKeyword: { type: String, trim: true, default: '' },
    canonicalUrl: { type: String, trim: true, default: '' },
    robots: { type: String, trim: true, default: 'index, follow' },

    faqs: [faqItemSchema],
    relatedProducts: [relatedLinkSchema],

    // Publishing lifecycle
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'published'],
      default: 'draft',
    },
    publishedAt: { type: Date, default: null },
    scheduledAt: { type: Date, default: null },

    // Cached content metrics
    wordCount: { type: Number, default: 0 },
    readTimeMinutes: { type: Number, default: 1 },
    internalLinksCount: { type: Number, default: 0 },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true, collection: 'seo_blog_posts' }
);

seoBlogPostSchema.index({ status: 1, publishedAt: -1 });
seoBlogPostSchema.index({ status: 1, scheduledAt: 1 });
seoBlogPostSchema.index({ category: 1, status: 1 });

module.exports = mongoose.model('SeoBlogPost', seoBlogPostSchema);
