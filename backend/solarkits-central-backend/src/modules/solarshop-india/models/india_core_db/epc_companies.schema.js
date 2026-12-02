const mongoose = require('mongoose');
const { india_core_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  name:           { type: String, required: true, trim: true, maxlength: 200 },
  email:          { type: String, required: true, trim: true, lowercase: true, maxlength: 100 },
  brand_name:     { type: String, default: null },
  legal_name:     { type: String, default: null },
  source:         { type: String, enum: ['government','verified'], required: true },
  working_states: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1' }],
  is_archived:    { type: Boolean, default: false, index: true },
  archived_at:    { type: Date, default: null },
  archived_by:    { type: mongoose.Schema.Types.ObjectId, default: null },
  archived_by_type: { type: String, enum: ['cms_user', 'bde', 'reseller', null], default: null },
  archived_by_name: { type: String, default: null, trim: true },
  archive_reason: { type: String, default: null, trim: true },
  deleted_at:     { type: Date, default: null },
}, { 
  collection: 'epc_companies', 
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, 
  toJSON: { virtuals: true }, 
  toObject: { virtuals: true } 
});

schema.virtual('id').get(function () { return this._id; });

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
