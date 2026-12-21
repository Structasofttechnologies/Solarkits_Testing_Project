const mongoose = require('mongoose');
const { india_solarshop_db } = require('../../config/databases');

/**
 * signup_leads — Incomplete EPC Sign-Up Leads captured when a user finishes Step 1
 * and sends OTP, or verifies OTP, without completing Step 3 account creation.
 *
 * When a user finishes Step 3 (create-account), the matching record is marked
 * is_converted: true / signup_status: 'completed' and excluded from the
 * Admin "Sign Up Leads" incomplete-leads tab. Complete sign-ups follow the
 * unchanged Self-Registered EPCs approval & login workflow.
 */
const schema = new mongoose.Schema({
  lead_id: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
    index: true,
  },
  name: {
    type: String,
    trim: true,
    maxlength: 200,
    default: '',
  },
  company_name: {
    type: String,
    trim: true,
    maxlength: 200,
    default: '',
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 150,
    index: true,
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 20,
    default: '',
    index: true,
  },
  registered_number: {
    type: String,
    trim: true,
    maxlength: 20,
    default: '',
  },
  whatsapp: {
    type: String,
    trim: true,
    maxlength: 20,
    default: '',
  },
  user_type: {
    type: String,
    enum: ['predefined', 'manual', null],
    default: null,
  },
  state_id: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  state_name: {
    type: String,
    trim: true,
    default: '',
    index: true,
  },
  district_id: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  district_name: {
    type: String,
    trim: true,
    default: '',
  },
  gstin: {
    type: String,
    trim: true,
    uppercase: true,
    maxlength: 20,
    default: null,
    index: true,
  },
  gst_verification_status: {
    type: String,
    enum: ['verified', 'failed', 'pending', 'on_file', 'unverified'],
    default: 'unverified',
  },
  gst_trade_name: {
    type: String,
    trim: true,
    default: null,
  },
  signup_status: {
    type: String,
    enum: ['otp_sent', 'otp_verified', 'completed'],
    default: 'otp_sent',
    index: true,
  },
  last_step_reached: {
    type: Number,
    enum: [1, 2, 3],
    default: 1,
  },
  is_converted: {
    type: Boolean,
    default: false,
    index: true,
  },
  completed_account_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'epc_accounts',
    default: null,
  },
  otp_sent_at: {
    type: Date,
    default: null,
  },
  otp_verified_at: {
    type: Date,
    default: null,
  },
  completed_at: {
    type: Date,
    default: null,
  },
  source: {
    type: String,
    default: 'epc_signup_step1',
    trim: true,
  },
  submitted_ip: {
    type: String,
    default: null,
    trim: true,
  },
  status: {
    type: String,
    enum: ['new', 'contacted', 'assigned', 'closed'],
    default: 'new',
    index: true,
  },
  remarks: {
    type: String,
    default: null,
    trim: true,
  },
  deleted_at: {
    type: Date,
    default: null,
  },
}, {
  collection: 'signup_leads',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

schema.index({ is_converted: 1, signup_status: 1, deleted_at: 1, created_at: -1 });
schema.index({ email: 1, is_converted: 1, deleted_at: 1 });
schema.index({ phone: 1, is_converted: 1, deleted_at: 1 });
schema.index({ state_name: 1, is_converted: 1, deleted_at: 1 });

module.exports = india_solarshop_db.model('signup_leads', schema);
