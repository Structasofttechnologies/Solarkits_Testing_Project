const mongoose = require('mongoose');

const seoBlogCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, default: '', maxlength: 300 },
    color: { type: String, trim: true, default: 'blue' },
    badgeLabel: { type: String, trim: true, default: '', maxlength: 24 },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 100 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true, collection: 'seo_blog_categories' }
);

seoBlogCategorySchema.index({ isActive: 1, sortOrder: 1, name: 1 });

module.exports = mongoose.model('SeoBlogCategory', seoBlogCategorySchema);
