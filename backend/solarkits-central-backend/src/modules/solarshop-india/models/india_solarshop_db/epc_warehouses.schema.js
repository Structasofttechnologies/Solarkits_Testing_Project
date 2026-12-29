const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const verificationHistorySchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ['pending', 'verified', 'rejected', 'correction_requested'],
    required: true
  },
  gstin_snapshot: { type: String, default: null },
  legal_name: { type: String, default: null },
  registered_state: { type: String, default: null },
  remarks: { type: String, default: '' },
  verified_by: { type: String, default: 'System' },
  verified_at: { type: Date, default: Date.now }
}, { _id: false });

const schema = new mongoose.Schema({
  account_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
  company_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_companies', default: null, index: true },
  warehouse_name: { type: String, required: true, trim: true },
  country: { type: String, default: 'India', trim: true },
  state_id: { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1', required: true, index: true },
  state_name: { type: String, required: true, trim: true },
  district_id: { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2', default: null },
  district_name: { type: String, default: '', trim: true },
  city: { type: String, required: true, trim: true },
  pincode: { type: String, required: true, trim: true, maxlength: 10 },
  full_address: { type: String, required: true, trim: true },
  gstin: { type: String, default: '', trim: true, uppercase: true },
  gst_verification_status: {
    type: String,
    enum: ['pending', 'verified', 'rejected', 'correction_requested'],
    default: 'pending',
    index: true
  },
  gst_legal_name: { type: String, default: '', trim: true },
  gst_registered_state: { type: String, default: '', trim: true },
  gst_verification_remarks: { type: String, default: '', trim: true },
  gst_verification_history: { type: [verificationHistorySchema], default: [] },
  contact_person: { type: String, required: true, trim: true },
  mobile: { type: String, required: true, trim: true },
  email: { type: String, default: '', trim: true, lowercase: true },
  is_default: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ['active', 'inactive', 'pending_approval'],
    default: 'pending_approval',
    index: true
  },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
  deleted_at: { type: Date, default: null, index: true }
}, {
  collection: 'epc_warehouses',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ company_id: 1, state_id: 1, status: 1, gst_verification_status: 1, deleted_at: 1 });
schema.index({ account_id: 1, state_id: 1, deleted_at: 1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('epc_warehouses', schema);
