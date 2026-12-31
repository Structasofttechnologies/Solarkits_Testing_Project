const mongoose = require('mongoose');
const { india_solarshop_db } = require('../../config/databases');

const schema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true },
  whatsapp: { type: String, required: true },
  registered_whatsapp: { type: String, default: null },
  is_registered_same_as_whatsapp: { type: Boolean, default: false },
  password_hash: { type: String, required: true },
  security_pin: { type: String, default: null, trim: true },
  company_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_companies', default: null },
  states: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1' }],
  districts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2' }],
  is_email_verified: { type: Boolean, default: false },
  is_whatsapp_verified: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },

  // --- EPC Classification Type ---
  epc_type:                 { type: String, default: null, trim: true },
  epc_type_id:              { type: mongoose.Schema.Types.ObjectId, ref: 'epc_types', default: null },
  verified_epc_subtype:     { type: String, enum: ['new', 'experienced', 'pending_gst_date', null], default: null },
  epc_tag_ids:              [{ type: mongoose.Schema.Types.ObjectId, ref: 'epc_types' }],
  epc_tags:                 [{ type: String, trim: true }],
  gstin_registered_at:      { type: Date, default: null },
  gst_state_code:           { type: String, default: null, trim: true },
  gst_district_id:          { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2', default: null },
  gst_pincode:              { type: String, default: null, trim: true },
  gst_location_category:    { type: String, enum: ['urban', 'rural', 'mixed', 'unclassified'], default: 'unclassified', index: true },
  classification_snapshot:  { type: mongoose.Schema.Types.Mixed, default: null },

  // --- Phase 5: Reseller Onboarding Pipeline (backward-compatible) ---
  onboarded_by_reseller_id: { type: mongoose.Schema.Types.ObjectId, ref: 'resellers', default: null },
  onboarding_source:        { type: String, enum: ['direct', 'reseller', 'bde', 'portal', 'lead', 'government', 'verified', 'database', 'website'], default: 'direct' },
  gst_verification_status:  { type: String, enum: ['verified_automatic', 'verified_admin', 'pending_admin', 'unverified'], default: 'unverified' },
  gst_verification_context: { type: String, enum: ['signup', 'checkout', 'multi_state_profile', null], default: null },
  reseller_assigned_date:   { type: Date, default: null },

  // --- BDE Onboarding & Attribution Pipeline ---
  onboarded_by_bde_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'bde_profiles', default: null },
  bde_assigned_date:        { type: Date, default: null },
  state_name:               { type: String, default: null },
  district_name:            { type: String, default: null },
  address:                  { type: String, default: null },
  pincode:                  { type: String, default: null },
  block_sub_district:       { type: String, default: null, trim: true },
  village_town:             { type: String, default: null, trim: true },
  location_category:        { type: String, enum: ['urban', 'rural', 'mixed', 'unclassified'], default: 'unclassified', index: true },
  location_classified_at:   { type: Date, default: null },

  // --- Phase R4: Canonical GSTIN & Reseller Identity ---
  gstin:                    { type: String, default: null, trim: true, uppercase: true, maxlength: 20 },
  gstin_verified_at:        { type: Date, default: null },
  gstin_legal_name:         { type: String, default: null, trim: true },
  gstin_trade_name:         { type: String, default: null, trim: true },
  gstin_registration_status:{ type: String, default: null, trim: true },
  is_gstin_active:          { type: Boolean, default: false },
  primary_reseller_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'resellers', default: null },
  onboarding_gstin_log_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'gst_verification_logs', default: null },

  // --- Sub-User & Role Management ---
  role:                     { type: String, enum: ['owner', 'admin', 'account', 'shopper', 'staff', 'engineer', 'manager'], default: 'owner' },
  permissions:              [{ type: String, default: 'all' }],
  parent_account_id:        { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
  assigned_districts:       [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2' }],
  assigned_warehouses:      [{ type: mongoose.Schema.Types.ObjectId, ref: 'epc_warehouses' }],
  is_active:                { type: Boolean, default: true },
  last_activity_at:         { type: Date, default: null },
  last_login_at:            { type: Date, default: null },
  is_marketing_unsubscribed:{ type: Boolean, default: false },
  marketing_unsubscribed_at:{ type: Date, default: null },

  is_archived:               { type: Boolean, default: false, index: true },
  archived_at:               { type: Date, default: null },
  archived_by:               { type: mongoose.Schema.Types.ObjectId, default: null },
  archived_by_type:          { type: String, enum: ['cms_user', 'bde', 'reseller', null], default: null },
  archived_by_name:          { type: String, default: null, trim: true },
  archive_reason:            { type: String, default: null, trim: true },

  profile_question_answers: [{
    step_key:       { type: String, required: true, trim: true },
    question_title: { type: String, default: '' },
    answer:         { type: mongoose.Schema.Types.Mixed, default: null },
    answered_at:    { type: Date, default: Date.now }
  }],
  profile_status: {
    type: String,
    enum: ['not_started', 'in_progress', 'submitted', 'under_verification', 'completed', 'rejected_rework'],
    default: 'not_started'
  },
  profile_update_history: [{
    updated_by: { type: String, default: 'EPC' },
    updated_at: { type: Date, default: Date.now },
    summary:    { type: String, default: '' }
  }],
  selected_warehouses: [{
    warehouse_id:   { type: mongoose.Schema.Types.ObjectId, required: true },
    warehouse_code: { type: String, default: '' },
    warehouse_name: { type: String, default: '' },
    warehouse_type: { type: String, default: '' },
    state_name:     { type: String, default: '' },
    address:        { type: String, default: '' },
    pincode:        { type: String, default: '' },
    manager_name:   { type: String, default: '' },
    manager_phone:  { type: String, default: '' },
    manager_email:  { type: String, default: '' },
    added_at:       { type: Date, default: Date.now }
  }],

  deleted_at: { type: Date, default: null },
  preferred_language: { type: String, enum: ['en', 'hi', 'gu', 'mr', 'te', null], default: null },
  signup_ip:  { type: String, default: null, trim: true, index: true }
}, { 
  collection: 'epc_accounts', 
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true }, 
  toObject: { virtuals: true } 
});

schema.index({ gstin: 1 }, { sparse: true });
schema.index({ security_pin: 1 }, { sparse: true });
schema.index({ primary_reseller_id: 1, deleted_at: 1 });
schema.index({ onboarded_by_reseller_id: 1, deleted_at: 1 });
schema.index({ status: 1, deleted_at: 1 });
schema.index({ email: 1, deleted_at: 1 });
schema.index({ whatsapp: 1, deleted_at: 1 });
schema.index({ created_at: -1 });
schema.index({ deleted_at: 1, created_at: -1 });

schema.virtual('id').get(function () { return this._id; });
module.exports = india_solarshop_db.model('epc_accounts', schema);
