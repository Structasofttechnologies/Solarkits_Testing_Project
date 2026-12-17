const mongoose = require('mongoose');
const { geolocation_db } = require('../../config/databases');

// geolocation_level_2 (Districts) — level_1 + cluster FK SAME DB → ObjectId
const schema = new mongoose.Schema({
  name:           { type: String, required: true, trim: true, maxlength: 100 },
  level_1:        { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1', required: true },
  cluster:        { type: mongoose.Schema.Types.ObjectId, ref: 'clusters', default: null },
  lat:                    { type: Number, default: 0 },
  lng:                    { type: Number, default: 0 },
  expected_pincodes_count:{ type: Number, default: 0 },
  area_type:      { type: String, enum: ['urban', 'rural', 'mixed', 'unassigned'], default: 'unassigned' },
  classification_source: { type: String, enum: ['admin_configured', 'imported', 'unclassified'], default: 'unclassified' },
  effective_date: { type: Date, default: null },
  updated_by:     { type: String, default: null, trim: true },
  last_updated:   { type: Date, default: null },
  classification_history: [{
    previous_area_type: { type: String, default: 'unassigned' },
    new_area_type:      { type: String, required: true },
    source:             { type: String, default: 'admin_configured' },
    updated_by:         { type: String, default: null },
    updated_at:         { type: Date, default: Date.now },
    note:               { type: String, default: '' }
  }],
  pincodes:       [{
    pincode:      { type: String, trim: true },
    lat:          { type: Number, default: 0 },
    lng:          { type: Number, default: 0 },
    locality:     { type: String, default: '' },
    block_or_town:{ type: String, default: '', trim: true },
    area_type:    { type: String, enum: ['urban', 'rural', 'unassigned'], default: 'unassigned' },
    is_active:    { type: Boolean, default: true }
  }],
  is_active:      { type: Boolean, default: true },
  deleted_at:     { type: Date, default: null },
  created_at:     { type: Date, default: Date.now },
}, { collection: 'geolocation_level_2', timestamps: false, toJSON: { virtuals: true }, toObject: { virtuals: true } });

const { attachGeoNameHooks } = require('../../../../utils/geoNormalize.util');
attachGeoNameHooks(schema, ['name']);

schema.virtual('id').get(function () { return this._id; });
schema.index({ level_1: 1, name: 1 });
schema.index({ level_1: 1, is_active: 1, deleted_at: 1, name: 1 });
schema.index({ 'pincodes.pincode': 1 });

module.exports = geolocation_db.model('geolocation_level_2', schema);
