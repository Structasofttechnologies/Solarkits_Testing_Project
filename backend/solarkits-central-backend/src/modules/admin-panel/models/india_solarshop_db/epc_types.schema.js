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
    badge_color: {
      type: String,
      default: 'blue', // 'blue' | 'purple' | 'amber' | 'emerald' | 'teal' | 'indigo' | 'rose'
      trim: true,
    },
    display_order: {
      type: Number,
      default: 0,
    },
    // ── Dynamic Category & Hierarchy ─────────────────────────────────────────
    category_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'epc_type_categories',
      default: null,
      index: true,
    },
    category_code: {
      type: String,
      default: 'tagging_source',
      trim: true,
      lowercase: true,
      index: true,
    },
    parent_type_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'epc_types',
      default: null,
      index: true,
    },
    depth: {
      type: Number,
      default: 0,
      min: 0,
      max: 3,
    },
    // ── Evaluation Mode & Priority ───────────────────────────────────────────
    classification_mode: {
      type: String,
      enum: ['rule', 'manual_tag', 'hybrid'],
      default: 'manual_tag',
      index: true,
    },
    priority: {
      type: Number,
      default: 100,
    },
    sub_type_match_mode: {
      type: String,
      enum: ['exclusive', 'multi'],
      default: 'exclusive',
    },
    inherit_parent_rules: {
      type: Boolean,
      default: true,
    },
    // ── Dynamic Condition / Rule AST (Safe JSON — never uses eval) ───────────
    rule_group: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ combinator: 'ALL', conditions: [], groups: [] }),
    },
    rule_summary: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    // ── Governance & Visibility ──────────────────────────────────────────────
    is_system: {
      type: Boolean,
      default: false,
      index: true,
    },
    system_key: {
      type: String,
      default: null,
      trim: true,
      lowercase: true,
      index: true,
    },
    allow_manual_assign: {
      type: Boolean,
      default: true,
    },
    show_in_onboarding: {
      type: Boolean,
      default: false,
    },
    show_in_filters: {
      type: Boolean,
      default: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    is_active: {
      type: Boolean,
      default: true,
      index: true,
    },
    deleted_at: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    collection: 'epc_types',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.index({ category_id: 1, parent_type_id: 1, display_order: 1, deleted_at: 1 });
schema.index({ deleted_at: 1, is_active: 1, category_code: 1 });

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.models.epc_types || db.model('epc_types', schema);

