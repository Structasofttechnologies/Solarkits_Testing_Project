const mongoose = require('mongoose');
const { india_core_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  name:           { type: String, required: true, trim: true, maxlength: 200 },
  email:          { type: String, required: false, trim: true, lowercase: true, maxlength: 100, default: null },
  contact_person: { type: String, trim: true, maxlength: 150, default: null },
  mobile_number:  { type: String, trim: true, maxlength: 20, default: null },
  gst_number:     { type: String, trim: true, uppercase: true, maxlength: 30, default: null },
  state_name:     { type: String, trim: true, maxlength: 120, default: null },
  district_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2', default: null },
  district_name:  { type: String, trim: true, maxlength: 120, default: null },
  cluster_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_clusters', default: null, index: true },
  cluster_name:   { type: String, trim: true, maxlength: 150, default: null },
  cluster_code:   { type: String, trim: true, uppercase: true, maxlength: 60, default: null },
  cluster_ids:    [{ type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_clusters' }],
  pincode:        { type: String, trim: true, maxlength: 15, default: null },
  address_line:   { type: String, trim: true, maxlength: 300, default: null },
  epc_type:       { type: String, trim: true, maxlength: 100, default: null },
  epc_type_code:  { type: String, trim: true, maxlength: 60, default: null },   // 'buyer' | 'verified_epc' | 'registered_epc'
  epc_type_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'epc_types', default: null },
  epc_tag_ids:    [{ type: mongoose.Schema.Types.ObjectId, ref: 'epc_types' }],
  epc_tags:       [{ type: String, trim: true }],
  location_category: { type: String, enum: ['urban', 'rural', 'mixed', 'unclassified'], default: 'unclassified', index: true },
  gst_state_code: { type: String, trim: true, default: null },
  gstin_registered_at: { type: Date, default: null },
  source_file_type: { type: String, trim: true, lowercase: true, default: null },
  classification_snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  group_ids:      [{ type: mongoose.Schema.Types.ObjectId }],
  group_names:    [{ type: String, trim: true }],
  kit_capacity_kw:{ type: Number, default: null },
  remarks:        { type: String, trim: true, maxlength: 500, default: null },
  custom_attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
  source:         { type: String, trim: true, default: 'government' },
  working_states: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1' }],
  is_archived:    { type: Boolean, default: false, index: true },
  archived_at:    { type: Date, default: null },
  archived_by:    { type: mongoose.Schema.Types.ObjectId, default: null },
  archived_by_type: { type: String, enum: ['cms_user', 'bde', 'reseller', null], default: null },
  archived_by_name: { type: String, default: null, trim: true },
  archive_reason: { type: String, default: null, trim: true },
  deleted_at:     { type: Date, default: null },
}, { collection: 'epc_companies', timestamps: { createdAt: 'created_at', updatedAt: false }, toJSON: { virtuals: true }, toObject: { virtuals: true } });

schema.virtual('id').get(function () { return this._id; });

// Performance indexes for 15k+ EPC directory queries, deduplication, and filtering
schema.index({ deleted_at: 1, created_at: -1 });
schema.index({ deleted_at: 1, email: 1 });
schema.index({ deleted_at: 1, mobile_number: 1 });
schema.index({ deleted_at: 1, gst_number: 1 });
schema.index({ deleted_at: 1, cluster_id: 1, created_at: -1 });
schema.index({ deleted_at: 1, cluster_name: 1, created_at: -1 });
schema.index({ deleted_at: 1, state_name: 1, created_at: -1 });
schema.index({ deleted_at: 1, source: 1, created_at: -1 });
schema.index({ deleted_at: 1, district_name: 1 });
schema.index({ deleted_at: 1, name: 1 });
schema.index({ working_states: 1, deleted_at: 1 });
schema.index({ group_ids: 1, deleted_at: 1 });
schema.index({ group_names: 1, deleted_at: 1 });

module.exports = db.model('epc_companies', schema);
