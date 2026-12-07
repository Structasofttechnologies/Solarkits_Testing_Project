const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

/**
 * epc_po_quote_requests
 *
 * Stores EPC, Franchisee, and BDE initiated Bulk PO Quote Requests
 * with Admin-configured commercial pricing, 3-month (or custom) price lock,
 * dynamic token settings, reminder schedule, and FpoOrder linkage.
 */

const PO_QUOTE_STATUSES = [
  'REQUEST_SUBMITTED',
  'PENDING_ADMIN_REVIEW',
  'UNDER_DISCUSSION',
  'QUOTE_PREPARED',
  'QUOTE_SHARED',
  'AWAITING_EPC_ACCEPTANCE',
  'TOKEN_PENDING',
  'PAYMENT_SUBMITTED',
  'PAYMENT_UNDER_VERIFICATION',
  'TOKEN_RECEIVED',
  'PO_INITIATED',
  'QUOTE_EXPIRED',
  'REQUEST_REJECTED',
  'REQUEST_CANCELLED',
  'REVISED_QUOTE',
];

const versionHistorySchema = new mongoose.Schema(
  {
    version_number: { type: Number, required: true },
    approved_quantity: { type: Number, default: 0 },
    special_po_kit_price_paise: { type: Number, default: 0 },
    price_lock_validity_days: { type: Number, default: 90 },
    gst_rate: { type: Number, default: 0 },
    other_charges_paise: { type: Number, default: 0 },
    total_quote_value_paise: { type: Number, default: 0 },
    token_calculation_type: { type: String, enum: ['FIXED', 'PERCENTAGE'], default: 'PERCENTAGE' },
    token_amount_paise: { type: Number, default: 0 },
    token_percentage: { type: Number, default: 0 },
    balance_amount_paise: { type: Number, default: 0 },
    reason: { type: String, default: null },
    changed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    changed_by_name: { type: String, default: null },
    changed_at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const reminderLogSchema = new mongoose.Schema(
  {
    stage: { type: String, enum: ['FIRST_REMINDER', 'SECOND_REMINDER', 'FINAL_REMINDER', 'MANUAL'], required: true },
    channel: { type: String, default: 'notification' },
    sent_at: { type: Date, default: Date.now },
    status: { type: String, enum: ['SENT', 'SKIPPED', 'FAILED'], default: 'SENT' },
    message: { type: String, default: null },
  },
  { _id: true }
);

const schema = new mongoose.Schema(
  {
    request_id: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    source_channel: {
      type: String,
      enum: ['epc_store', 'franchisee_portal', 'bde_portal'],
      default: 'epc_store',
      index: true,
    },

    // ── Actors & Attribution ──────────────────────────────────────────────────
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
    franchisee_id: { type: mongoose.Schema.Types.ObjectId, ref: 'resellers', default: null, index: true },
    bde_id: { type: mongoose.Schema.Types.ObjectId, ref: 'bde_profiles', default: null, index: true },
    assigned_admin_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    assigned_admin_name: { type: String, default: null },

    // ── EPC & Contact Snapshot ────────────────────────────────────────────────
    epc_snapshot: {
      company_name: { type: String, default: null },
      epc_code: { type: String, default: null },
      contact_person: { type: String, default: null },
      mobile: { type: String, default: null },
      email: { type: String, default: null },
      gstin: { type: String, default: null },
    },
    initiator_snapshot: {
      role: { type: String, default: 'epc' },
      name: { type: String, default: null },
      mobile: { type: String, default: null },
      email: { type: String, default: null },
    },

    // ── Kit & Requirement Details ─────────────────────────────────────────────
    combo_kit_id: { type: mongoose.Schema.Types.ObjectId, ref: 'pc_comobo_kit', required: true, index: true },
    kit_snapshot: {
      kit_name: { type: String, default: null },
      kit_type: { type: String, default: null },
      kit_capacity_kw: { type: Number, default: 0 },
      standard_kit_price_paise: { type: Number, default: 0 },
      gst_rate: { type: Number, default: 13.8 },
    },

    expected_quantity: { type: Number, required: true, min: 1 },
    expected_total_kw: { type: Number, default: 0 },
    project_name: { type: String, required: true, trim: true },
    project_location: {
      state_id: { type: mongoose.Schema.Types.ObjectId, default: null },
      state_name: { type: String, default: null, trim: true },
      district_id: { type: mongoose.Schema.Types.ObjectId, default: null },
      district_name: { type: String, default: null, trim: true },
      city: { type: String, default: null, trim: true },
      pincode: { type: String, default: null, trim: true },
    },
    tender_reference_number: { type: String, default: null, trim: true, index: true },
    expected_procurement_date: { type: Date, default: null },
    required_delivery_timeline: { type: String, default: null, trim: true },
    additional_requirements: { type: String, default: null, trim: true },

    // ── Commercial Quotation Settings (Admin Configured) ──────────────────────
    commercial: {
      approved_quantity: { type: Number, default: 0 },
      standard_kit_price_paise: { type: Number, default: 0 },
      special_po_kit_price_paise: { type: Number, default: 0 },
      price_lock_enabled: { type: Boolean, default: true },
      price_lock_validity_days: { type: Number, default: 90 }, // 3 months default
      quote_valid_from: { type: Date, default: null },
      quote_valid_until: { type: Date, default: null },
      total_kit_value_paise: { type: Number, default: 0 },
      gst_rate: { type: Number, default: 13.8 },
      gst_amount_paise: { type: Number, default: 0 },
      other_charges_paise: { type: Number, default: 0 },
      other_charges_label: { type: String, default: 'Delivery & Handling' },
      total_quote_value_paise: { type: Number, default: 0 },
      admin_notes: { type: String, default: null },
      terms_and_conditions: { type: String, default: null },
    },

    // ── Token Settings (Admin Dynamic Configuration) ──────────────────────────
    token_settings: {
      token_required: { type: Boolean, default: true },
      token_calculation_type: { type: String, enum: ['FIXED', 'PERCENTAGE'], default: 'PERCENTAGE' },
      token_amount_paise: { type: Number, default: 0 },
      token_percentage: { type: Number, default: 0 },
      token_due_date: { type: Date, default: null },
      token_payment_mode: { type: String, enum: ['ONLINE', 'BANK_TRANSFER', 'BOTH'], default: 'BOTH' },
      token_adjustment: { type: Boolean, default: true },
      balance_amount_paise: { type: Number, default: 0 },
      payment_instructions: { type: String, default: null },
    },

    // ── Reminder Settings ─────────────────────────────────────────────────────
    reminder_settings: {
      enabled: { type: Boolean, default: true },
      first_reminder_days_after_approval: { type: Number, default: 2 },
      second_reminder_days_before_due: { type: Number, default: 5 },
      final_reminder_days_before_expiry: { type: Number, default: 2 },
      channels: { type: [String], default: ['store_popup', 'email', 'notification'] },
      frequency: { type: String, enum: ['ONE_TIME', 'RECURRING'], default: 'ONE_TIME' },
      stopped_reason: { type: String, default: null },
      stopped_at: { type: Date, default: null },
    },
    reminder_logs: { type: [reminderLogSchema], default: [] },

    // ── Workflow Status & Revisions ───────────────────────────────────────────
    status: {
      type: String,
      enum: PO_QUOTE_STATUSES,
      default: 'PENDING_ADMIN_REVIEW',
      index: true,
    },
    revision_number: { type: Number, default: 1 },
    version_history: { type: [versionHistorySchema], default: [] },
    epc_accepted_at: { type: Date, default: null },
    rejection_reason: { type: String, default: null },
    cancellation_reason: { type: String, default: null },
    quote_shared_at: { type: Date, default: null },
    token_received_at: { type: Date, default: null },

    // ── Existing PO Order Integration ─────────────────────────────────────────
    converted_fpo_order_id: { type: mongoose.Schema.Types.ObjectId, ref: 'fpo_orders', default: null, index: true },
    converted_po_number: { type: String, default: null },
    po_initiated_at: { type: Date, default: null },

    deleted_at: { type: Date, default: null },
  },
  {
    collection: 'epc_po_quote_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () { return this._id; });
schema.index({ source_channel: 1, status: 1, created_at: -1 });
schema.index({ epc_id: 1, status: 1, created_at: -1 });

module.exports = db.model('epc_po_quote_requests', schema);
