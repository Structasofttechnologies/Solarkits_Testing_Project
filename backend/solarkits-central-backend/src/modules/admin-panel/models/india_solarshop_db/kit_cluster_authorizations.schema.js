const mongoose = require('mongoose');
const { india_solarshop_db } = require('../../config/databases');

/**
 * kit_cluster_authorizations — State & Franchise Cluster Kit Visibility & Authorization.
 *
 * Controls whether an activated warehouse combo kit is visible and orderable in the
 * Solar Store for customers & EPCs browsing from a given State / Franchise Cluster / District.
 *
 * Collection: kit_cluster_authorizations
 */
const schema = new mongoose.Schema({
  country_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'geolocation_level_0',
    default: null
  },
  state_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'geolocation_level_1',
    required: true
  },
  state_name: {
    type: String,
    required: true,
    trim: true
  },
  cluster_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'franchisee_clusters',
    required: true
  },
  cluster_code: {
    type: String,
    required: true,
    trim: true
  },
  cluster_name: {
    type: String,
    required: true,
    trim: true
  },
  district_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'geolocation_level_2',
    default: null
  },
  district_name: {
    type: String,
    default: null,
    trim: true
  },
  combo_kit_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'pc_combo_kits',
    required: true
  },
  variant_id: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  bos_group_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'bos_kits',
    default: null
  },
  warehouse_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'company_warehouses',
    default: null
  },
  routing_priority: {
    type: Number,
    default: 1
  },
  is_authorized: {
    type: Boolean,
    required: true,
    default: true // true = Visible in Store (ON), false = Hidden in Store (OFF)
  },
  is_variant_authorized: {
    type: Boolean,
    default: true
  },
  is_bos_authorized: {
    type: Boolean,
    default: true
  },
  standard_price: {
    type: Number,
    default: null
  },
  cluster_selling_price: {
    type: Number,
    default: null
  },
  special_price: {
    type: Number,
    default: null
  },
  valid_from: {
    type: Date,
    default: null
  },
  valid_to: {
    type: Date,
    default: null
  },
  is_price_mandatory: {
    type: Boolean,
    default: false
  },
  pricing_version: {
    type: Number,
    default: 1
  },
  history: [{
    changed_at: { type: Date, default: Date.now },
    changed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
    changed_by_name: { type: String, default: 'Admin' },
    field: { type: String, default: 'pricing' },
    old_value: { type: mongoose.Schema.Types.Mixed, default: null },
    new_value: { type: mongoose.Schema.Types.Mixed, default: null },
    note: { type: String, default: '' }
  }],
  notes: {
    type: String,
    default: null
  },
  updated_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'cms_users',
    default: null
  },
  deleted_at: {
    type: Date,
    default: null
  }
}, {
  collection: 'kit_cluster_authorizations',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.virtual('id').get(function () {
  return this._id.toHexString();
});

// Index for fast lookups by cluster & kit
schema.index({ cluster_id: 1, combo_kit_id: 1, district_id: 1, deleted_at: 1 });
schema.index({ state_id: 1, cluster_id: 1, is_authorized: 1 });
schema.index({ combo_kit_id: 1, deleted_at: 1, updated_at: -1 });

module.exports = india_solarshop_db.model('kit_cluster_authorizations', schema);
