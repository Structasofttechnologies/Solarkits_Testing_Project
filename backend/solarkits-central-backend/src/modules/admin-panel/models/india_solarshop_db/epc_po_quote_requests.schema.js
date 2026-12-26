const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const revisionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    approved_quantity: { type: Number, default: null },
    special_po_kit_price_paise: { type: Number, default: 0 },
    gst_rate: { type: Number, default: 0 },
    other_charges_paise: { type: Number, default: 0 },
    total_quote_value_paise: { type: Number, default: 0 },
    token_amount_paise: { type: Number, default: 0 },
    price_lock_validity_days: { type: Number, default: 90 },
    quote_valid_until: { type: Date, default: null },
    notes: { type: String, default: null },
    revised_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    revised_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    request_id: { type: String, required: true, unique: true, trim: true, index: true },
    source_channel: {
      type: String,
      enum: ['epc_store', 'bde_portal', 'franchisee_portal'],
      required: true,
      index: true,
    },
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null, index: true },
    franchisee_id: { type: mongoose.Schema.Types.ObjectId, ref: 'resellers', default: null, index: true },
    bde_id: { type: mongoose.Schema.Types.ObjectId, ref: 'bde_profiles', default: null, index: true },
    combo_kit_id: { type: mongoose.Schema.Types.ObjectId, ref: 'pc_comobo_kit', required: true, index: true },
    kit_name: { type: String, default: null },
    kit_kw: { type: Number, default: null },

    company_name: { type: String, default: null, trim: true },
    contact_person: { type: String, default: null, trim: true },
    mobile: { type: String, default: null, trim: true },
    email: { type: String, default: null, trim: true, lowercase: true },
    gstin: { type: String, default: null, trim: true, uppercase: true },

    expected_quantity: { type: Number, required: true, min: 1 },
    project_name: { type: String, default: null, trim: true },
    project_location: {
      state_id: { type: mongoose.Schema.Types.ObjectId, default: null },
      state_name: { type: String, default: null },
      district_id: { type: mongoose.Schema.Types.ObjectId, default: null },
      district_name: { type: String, default: null },
      city: { type: String, default: null },
      pincode: { type: String, default: null },
    },

    // --- Plan B v2: Quote-Time Delivery Warehouse & Permanent Cross-State Lock ---
    delivery_location: {
      warehouse_id:          { type: mongoose.Schema.Types.ObjectId, default: null },
      warehouse_code:        { type: String, default: null, trim: true },
      warehouse_name:        { type: String, default: null, trim: true },
      state_id:              { type: mongoose.Schema.Types.ObjectId, default: null },
      state_name:            { type: String, default: null, trim: true },
      district_id:           { type: mongoose.Schema.Types.ObjectId, default: null },
      district_name:         { type: String, default: null, trim: true },
      city:                  { type: String, default: null, trim: true },
      pincode:               { type: String, default: null, trim: true },
      address:               { type: String, default: null, trim: true },
      contact_person:        { type: String, default: null, trim: true },
      contact_phone:         { type: String, default: null, trim: true },
      site_type:             { type: String, enum: ['epc_warehouse', 'project_site', 'other', null], default: 'project_site' },
      map_link:              { type: String, default: null, trim: true },
      delivery_instructions: { type: String, default: null, maxlength: 2000 },
      supporting_doc_url:    { type: String, default: null, trim: true },
    },
    epc_profile_gst_state_snapshot: {
      primary_state_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
      primary_state_name: { type: String, default: null, trim: true },
      primary_gstin:      { type: String, default: null, trim: true, uppercase: true },
      registered_states:  [{
        state_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
        state_name: { type: String, default: null },
        gstin:      { type: String, default: null },
      }],
    },
    is_cross_state_delivery: { type: Boolean, default: false, index: true },
    delivery_lock: {
      is_locked:   { type: Boolean, default: false },
      locked_at:   { type: Date, default: null },
      locked_by:   { type: mongoose.Schema.Types.ObjectId, default: null },
      lock_reason: { type: String, default: null, trim: true },
    },
    acted_by_type: { type: String, enum: ['epc', 'bde', 'reseller', 'admin', null], default: null },
    acted_by_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
    acted_by_name: { type: String, default: null, trim: true },
    on_behalf_of_epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
    tender_reference: { type: String, default: null, trim: true },
    expected_procurement_date: { type: Date, default: null },
    required_delivery_timeline: { type: String, default: null, trim: true },
    additional_requirements: { type: String, default: null, maxlength: 2000 },

    commercial: {
      approved_quantity: { type: Number, default: null },
      special_po_kit_price_paise: { type: Number, default: 0 },
      price_lock_enabled: { type: Boolean, default: true },
      price_lock_validity_days: { type: Number, default: 90 },
      quote_valid_from: { type: Date, default: null },
      quote_valid_until: { type: Date, default: null },
      gst_rate: { type: Number, default: 5 },
      other_charges_paise: { type: Number, default: 0 },
      subtotal_paise: { type: Number, default: 0 },
      gst_amount_paise: { type: Number, default: 0 },
      total_quote_value_paise: { type: Number, default: 0 },
      admin_notes: { type: String, default: null },
      terms_and_conditions: { type: String, default: null },
    },

    token_settings: {
      token_required: { type: Boolean, default: true },
      token_calculation_type: { type: String, enum: ['PERCENTAGE', 'FIXED'], default: 'PERCENTAGE' },
      token_percentage: { type: Number, default: 0 },
      token_amount_paise: { type: Number, default: 0 },
      token_due_date: { type: Date, default: null },
      token_payment_mode: { type: String, default: 'BANK_TRANSFER' },
      token_adjustment: { type: String, enum: ['PRO_RATA', 'FINAL_ORDER', 'UPFRONT'], default: 'PRO_RATA' },
      balance_amount_paise: { type: Number, default: 0 },
      reminder_enabled: { type: Boolean, default: true },
      reminder_days_before: { type: Number, default: 2 },
    },

    status: {
      type: String,
      enum: [
        'REQUESTED',
        'UNDER_DISCUSSION',
        'TOKEN_PENDING',
        'QUOTE_SHARED',
        'QUOTE_ACCEPTED',
        'PAYMENT_SUBMITTED',
        'PAYMENT_UNDER_VERIFICATION',
        'TOKEN_RECEIVED',
        'PO_INITIATED',
        'REJECTED',
        'EXPIRED',
      ],
      default: 'REQUESTED',
      index: true,
    },
    rejection_reason: { type: String, default: null },
    accepted_at: { type: Date, default: null },
    accepted_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    shared_at: { type: Date, default: null },

    converted_fpo_order_id: { type: mongoose.Schema.Types.ObjectId, ref: 'fpo_orders', default: null },
    converted_po_number: { type: String, default: null },

    wants_trial_kit: { type: Boolean, default: false },
    linked_trial_order_id: { type: mongoose.Schema.Types.ObjectId, ref: 'trial_kit_orders', default: null },
    linked_trial_order_number: { type: String, default: null },

    revision_count: { type: Number, default: 0 },
    revisions: [revisionSchema],

    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    created_by_role: { type: String, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    deleted_at: { type: Date, default: null, index: true },
  },
  {
    collection: 'epc_po_quote_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

schema.virtual('id').get(function () {
  return this._id;
});

schema.index({ source_channel: 1, status: 1, created_at: -1 });

module.exports = db.model('epc_po_quote_requests', schema);
