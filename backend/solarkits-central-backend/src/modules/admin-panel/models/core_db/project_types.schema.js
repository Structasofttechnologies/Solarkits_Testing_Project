const mongoose = require('mongoose');
const { solarkits_core_db } = require('../../config/databases');

// project_types
const schema = new mongoose.Schema({

  name:             { type: String, required: true, trim: true, maxlength: 250 },
  industry_type_id: { type: mongoose.Schema.Types.ObjectId, ref: 'sys_industry_types', default: null },
  category_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'sys_filter_categories', default: null },
  country_ids:      [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_0' }],
  sort_order:       { type: Number, default: 0 },
  is_mandatory:     { type: Boolean, default: false },
  is_active:        { type: Boolean, default: true },
  created_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
  updated_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
  deleted_at:       { type: Date, default: null },
}, { collection: 'sys_filter_types', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, toJSON: { virtuals: true }, toObject: { virtuals: true } });

schema.virtual('id').get(function () { return this._id; });
module.exports = solarkits_core_db.model('sys_filter_types', schema);
