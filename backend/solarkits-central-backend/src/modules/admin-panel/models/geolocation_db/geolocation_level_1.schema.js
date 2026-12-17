const mongoose = require('mongoose');
const { geolocation_db } = require('../../config/databases');

// geolocation_level_1 (States) — level_0 FK SAME DB → ObjectId
const schema = new mongoose.Schema({
  name:                    { type: String, required: true, trim: true, maxlength: 100 },
  level_0:                 { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_0', required: true },
  lat:                     { type: Number, default: 0 },
  lng:                     { type: Number, default: 0 },
  expected_districts_count:{ type: Number, default: 0 },
  expected_pincodes_count: { type: Number, default: 0 },
  pincodes:                [{
    pincode:               { type: String, trim: true },
    lat:                   { type: Number, default: 0 },
    lng:                   { type: Number, default: 0 },
    locality:              { type: String, default: '' },
    is_active:             { type: Boolean, default: true }
  }],
  is_active:               { type: Boolean, default: true },
  deleted_at:              { type: Date, default: null },
  created_at:              { type: Date, default: Date.now },
}, { collection: 'geolocation_level_1', timestamps: false, toJSON: { virtuals: true }, toObject: { virtuals: true } });

const { attachGeoNameHooks } = require('../../../../utils/geoNormalize.util');
attachGeoNameHooks(schema, ['name']);

schema.virtual('id').get(function () { return this._id; });
module.exports = geolocation_db.model('geolocation_level_1', schema);
