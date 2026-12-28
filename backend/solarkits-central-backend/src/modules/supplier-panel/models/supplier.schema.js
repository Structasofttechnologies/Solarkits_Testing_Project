const mongoose = require('mongoose');
const { supplier_db } = require('../config/databases');

const supplierSchema = new mongoose.Schema({
    // ── Core credentials ──────────────────────────────────────────────────
    email:          { type: String, required: true, lowercase: true, trim: true },
    phone:          { type: String, required: true, trim: true },
    phone_code:     { type: String, required: true, trim: true, default: '+91' },
    country:        { type: String, trim: true, default: null },
    country_id:     { type: String, trim: true, default: null },
    passcode:       { type: String, default: null },   // bcrypt-hashed 4-digit passcode

    // ── Business info ─────────────────────────────────────────────────────
    company_name:   { type: String, required: true, trim: true },
    brand_name:     { type: String, required: true, trim: true },
    brand_logo:     { type: String, default: null },
    gst_number:     { type: String, trim: true, default: null },
    pan_number:     { type: String, trim: true, default: null },

    // ── Location ──────────────────────────────────────────────────────────
    office_location: {
        type: {
            type: String,
            enum: ['Point'],
            default: 'Point'
        },
        coordinates: { type: [Number], default: [0, 0] },  // [lng, lat]
        address:     { type: String, default: null }
    },
    office_locations: [{
        address: { type: String, default: null },
        state:   { type: String, default: null },
        lat:     { type: Number, default: null },
        lng:     { type: Number, default: null }
    }],
    states: [{ type: String, trim: true }],
    gst_list: [{
        gst_number: { type: String, trim: true },
        pan_number: { type: String, trim: true },
        state:      { type: String, trim: true },
        is_verified:{ type: Boolean, default: false }
    }],
    supply_districts: [{ type: String, trim: true }],   // District names / IDs supplier can serve

    // ── KYC Documents ─────────────────────────────────────────────────────
    kyc_documents: [{
        doc_type:  String,
        file_path: String,
        status:    { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' }
    }],

    // ── Status & approval ─────────────────────────────────────────────────
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
    },
    rejection_reason: { type: String, default: null },

    // ── Auth tracking ─────────────────────────────────────────────────────
    is_verified:            { type: Boolean, default: false },
    is_active:              { type: Boolean, default: true },
    is_archived:            { type: Boolean, default: false, index: true },
    archived_at:            { type: Date, default: null },
    archived_by:            { type: mongoose.Schema.Types.ObjectId, default: null },
    archived_by_type:       { type: String, enum: ['cms_user', 'bde', 'reseller', null], default: null },
    archived_by_name:       { type: String, default: null, trim: true },
    archive_reason:         { type: String, default: null, trim: true },
    is_deleted:             { type: Boolean, default: false },
    token_version:          { type: Number, default: 0 },
    failed_login_attempts:  { type: Number, default: 0 },
    last_failed_login_at:   { type: Date, default: null },

    // ── Legacy / misc ─────────────────────────────────────────────────────
    modules_access: [String],

    // ── Plan A v3: Admin-ONLY Supplier / OEM Classification ───────────────
    // Strict rule: ONLY SOLARKITS Admin can write partner_type / supplier_types.
    // Supplier Panel must treat these as strictly read-only.
    partner_type: {
        type: String,
        enum: ['oem_partner', 'supplier', 'both'],
        default: 'supplier',
        index: true
    },
    supplier_types: [{
        type: String,
        enum: [
            'solarkits_oem_supplier',
            'brand_authorized_supplier',
            'multi_brand_supplier',
            'kit_assembly_supplier',
            'component_supplier',
            'other'
        ]
    }],
    lifecycle_status: {
        type: String,
        enum: ['pending', 'approved', 'active', 'suspended'],
        default: 'pending',
        index: true
    },
    service_responsibility: {
        type: String,
        enum: ['front_end', 'back_end', 'both', 'solarkits_internal'],
        default: 'front_end'
    },
    contact_person: {
        name:  { type: String, trim: true, default: null },
        phone: { type: String, trim: true, default: null },
        email: { type: String, trim: true, lowercase: true, default: null }
    },
    product_categories: [{
        type: String,
        enum: ['inverter', 'solar_panel', 'battery', 'bos', 'other']
    }],
    brand_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'brands' }],
    bank_details: {
        account_holder:      { type: String, trim: true, default: null },
        bank_name:           { type: String, trim: true, default: null },
        account_number:      { type: String, trim: true, default: null },
        ifsc:                { type: String, trim: true, uppercase: true, default: null },
        branch:              { type: String, trim: true, default: null },
        cancelled_cheque_url:{ type: String, default: null }
    },
    agreements: [{
        title:       { type: String, trim: true, default: null },
        file_url:    { type: String, default: null },
        valid_from:  { type: Date, default: null },
        valid_to:    { type: Date, default: null },
        uploaded_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        uploaded_at: { type: Date, default: Date.now }
    }],
    supply_capacity: { type: Number, default: 0, min: 0 },
    lead_time_days:  { type: Number, default: 0, min: 0 },
    moq:             { type: Number, default: 0, min: 0 },
    commercial_approval_status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
    },
    partner_type_audit: [{
        old_partner_type:   { type: String, default: null },
        new_partner_type:   { type: String, default: null },
        old_supplier_types: [String],
        new_supplier_types: [String],
        changed_by:         { type: mongoose.Schema.Types.ObjectId, default: null },
        changed_by_name:    { type: String, default: null },
        reason:             { type: String, default: null },
        changed_at:         { type: Date, default: Date.now }
    }],

    // ── Plan A v4: Admin-Only Onboarding, Multi-Select Active Hierarchy & Factory ──
    onboarded_by_admin:      { type: Boolean, default: false },
    requested_partner_type:  { type: String, enum: ['supplier', 'oem_partner', 'both', null], default: null },
    oem_partner_status: {
        type: String,
        enum: ['not_oem', 'agreement_pending', 'sent_to_supplier', 'signed_pending_approval', 'confirmed_oem', 'rejected'],
        default: 'not_oem',
        index: true
    },
    active_oem_agreement_id: { type: mongoose.Schema.Types.ObjectId, ref: 'oem_partner_agreements', default: null },
    allowed_order_types:     [{ type: String, enum: ['loose', 'bulk_po'] }],
    industry_type_ids:       [{ type: mongoose.Schema.Types.ObjectId }],
    project_category_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    subcategory_ids:         [{ type: mongoose.Schema.Types.ObjectId }],
    system_type_ids:         [{ type: mongoose.Schema.Types.ObjectId }],
    capacity_range_ids:      [{ type: mongoose.Schema.Types.ObjectId }],
    assigned_combo_kit_ids:  [{ type: mongoose.Schema.Types.ObjectId }],
    assigned_template_ids:   [{ type: mongoose.Schema.Types.ObjectId }],
    assigned_subtype_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    assigned_product_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    assigned_sku_ids:        [{ type: mongoose.Schema.Types.ObjectId }],
    warehouse_kit_assignments: [{
        warehouse_id:      { type: mongoose.Schema.Types.ObjectId, required: true },
        combo_kit_ids:     [{ type: mongoose.Schema.Types.ObjectId }],
        industry_type_ids: [{ type: mongoose.Schema.Types.ObjectId }]
    }],
    // Products & SKUs ticked by the Supplier in their 'My Products' tab (shown in 'Rates & Capacity')
    selected_combo_kit_ids:  [{ type: mongoose.Schema.Types.ObjectId }],
    selected_product_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    selected_template_ids:   [{ type: mongoose.Schema.Types.ObjectId }],
    selected_subtype_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
    selected_sku_ids:        [{ type: mongoose.Schema.Types.ObjectId }],
    factory_addresses: [{
        label:         { type: String, trim: true, default: 'Main Factory' },
        address:       { type: String, trim: true, default: null },
        city:          { type: String, trim: true, default: null },
        state:         { type: String, trim: true, default: null },
        pincode:       { type: String, trim: true, default: null },
        contact_phone: { type: String, trim: true, default: null }
    }],

    state_requests: [{
        state: { type: String, required: true },
        office_location: {
            address: { type: String, required: true },
            lat: { type: Number, required: true },
            lng: { type: Number, required: true },
            state: { type: String, default: null }
        },
        gst: {
            gst_number: { type: String, required: true },
            pan_number: { type: String, required: true },
            state: { type: String, required: true },
            is_verified: { type: Boolean, default: true }
        },
        status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
        rejection_reason: { type: String, default: null },
        created_at: { type: Date, default: Date.now }
    }]

}, { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

const Supplier = supplier_db.model('suppliers', supplierSchema);
// Unique index enforcement is managed via schema/DB migration (removed startup dropIndex)
module.exports = Supplier;
