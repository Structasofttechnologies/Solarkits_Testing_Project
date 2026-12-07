const mongoose = require('mongoose');
const { solarkits_core_db } = require('../../config/databases');

/**
 * sys_kit_industry_maps — Many-to-Many mapping between Combo Kits / Solar Kits and Industry Types.
 * Allows mapping multiple kit types to one industry, and one kit type to multiple industries.
 */
const schema = new mongoose.Schema({
  kit_id:           { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  industry_type_id: { type: mongoose.Schema.Types.ObjectId, ref: 'sys_industry_types', required: true, index: true },
  category_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'sys_filter_categories', default: null },
  is_active:        { type: Boolean, default: true },
  created_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
  updated_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
  deleted_at:       { type: Date, default: null },
}, {
  collection: 'sys_kit_industry_maps',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

schema.index({ kit_id: 1, industry_type_id: 1, deleted_at: 1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = solarkits_core_db.model('sys_kit_industry_maps', schema);
