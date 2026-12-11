const mongoose = require('mongoose');
const { india_core_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  company_id:               { type: mongoose.Schema.Types.ObjectId, ref: 'epc_companies', required: true },
  state_id:                 { type: mongoose.Schema.Types.ObjectId, required: true },
  gst_number:               { type: String, required: true, trim: true, maxlength: 20, unique: true },
  verification_status:      { type: String, enum: ['verified_admin', 'pending_admin', 'rejected'], default: 'verified_admin' },
  verification_context:     { type: String, enum: ['signup', 'checkout', 'multi_state_profile', 'legacy', null], default: null },
  requested_by_account_id:  { type: mongoose.Schema.Types.ObjectId, default: null },
  legal_name:               { type: String, default: null, trim: true },
  trade_name:               { type: String, default: null, trim: true },
  verified_at:              { type: Date, default: null },
  verified_by:              { type: mongoose.Schema.Types.ObjectId, default: null },
  deleted_at:               { type: Date, default: null },
  created_at:               { type: Date, default: Date.now },
}, { 
  collection: 'epc_company_gst', 
  timestamps: false, 
  toJSON: { virtuals: true }, 
  toObject: { virtuals: true } 
});

schema.virtual('id').get(function () { return this._id; });

module.exports = db.models.epc_company_gst || db.model('epc_company_gst', schema);
