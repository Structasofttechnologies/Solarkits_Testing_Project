const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 100,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    icon: {
      type: String,
      default: 'layers', // 'tag' | 'database' | 'map' | 'layers' | 'award' | 'filter'
      trim: true,
    },
    badge_color: {
      type: String,
      default: 'blue',
      trim: true,
    },
    match_mode: {
      type: String,
      enum: ['multi_match', 'highest_priority'],
      default: 'multi_match',
    },
    default_classification_mode: {
      type: String,
      enum: ['rule', 'manual_tag', 'hybrid'],
      default: 'manual_tag',
    },
    is_system: {
      type: Boolean,
      default: false,
      index: true,
    },
    is_active: {
      type: Boolean,
      default: true,
      index: true,
    },
    show_as_filter: {
      type: Boolean,
      default: true,
    },
    show_in_onboarding: {
      type: Boolean,
      default: false,
    },
    display_order: {
      type: Number,
      default: 0,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    deleted_at: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    collection: 'epc_type_categories',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.index({ deleted_at: 1, display_order: 1 });
schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.models.epc_type_categories || db.model('epc_type_categories', schema);
