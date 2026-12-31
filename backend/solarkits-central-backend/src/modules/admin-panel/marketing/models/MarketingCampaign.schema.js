const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const recipientSchema = new mongoose.Schema(
  {
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: 'website_epc_leads', default: null },
    source_type: {
      type: String,
      enum: ['epc', 'epc_account', 'epc_company', 'lead', 'website_lead', 'bde_epc_lead', 'converted_lead', 'csv_import', 'upload', 'lead_marketing', 'segment', 'segment_contact'],
      default: 'epc_account'
    },
    segment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segments', default: null },
    segment_contact_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segment_contacts', default: null },
    custom_fields: { type: mongoose.Schema.Types.Mixed, default: {} },
    name: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    channel: { type: String, enum: ['email', 'whatsapp', 'both'], default: 'both' },
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted', 'failed', 'unsubscribed', 'skipped_unsubscribed'],
      default: 'queued'
    },
    email_provider: { type: String, default: null },
    wa_provider: { type: String, default: null },
    wa_message_id: { type: String, default: null },
    email_message_id: { type: String, default: null },
    sent_at: { type: Date, default: null },
    delivered_at: { type: Date, default: null },
    read_at: { type: Date, default: null },
    clicked_at: { type: Date, default: null },
    last_clicked_at: { type: Date, default: null },
    click_count: { type: Number, default: 0 },
    cta_clicks: [
      {
        _id: false,
        cta_label: { type: String, trim: true },
        cta_slot: { type: String, trim: true },
        target_url: { type: String },
        device_type: { type: String, default: null },
        clicked_at: { type: Date, default: Date.now }
      }
    ],
    visited_at: { type: Date, default: null },
    converted_at: { type: Date, default: null },
    current_step: { type: Number, default: 1 },
    completed_events: [{ type: String, trim: true }],
    goal_completed_at: { type: Date, default: null },
    next_step_due_at: { type: Date, default: null },
    suppressed_reason: { type: String, default: null },
    error_code: { type: String, default: null },
    error_message: { type: String, default: null }
  },
  { _id: true }
);

const followupRuleSchema = new mongoose.Schema(
  {
    condition: {
      type: String,
      enum: ['no_click', 'clicked_no_cart', 'cart_no_purchase', 'incomplete_reward_target', 'form_not_submitted'],
      default: 'no_click'
    },
    delay_days: { type: Number, default: 2 },
    channel: { type: String, enum: ['email', 'whatsapp'], default: 'email' },
    template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
    is_active: { type: Boolean, default: true }
  },
  { _id: false }
);

const campaignSchema = new mongoose.Schema(
  {
    campaign_name: { type: String, required: true, trim: true },
    campaign_code: { type: String, unique: true, uppercase: true, trim: true },
    campaign_type: { type: String, enum: ['email', 'whatsapp', 'both'], required: true, default: 'both' },
    panel: { type: String, enum: ['epc_marketing', 'lead_marketing'], default: 'epc_marketing', index: true },
    campaign_objective: {
      type: String,
      trim: true,
      default: 'lead_generation'
    },
    target_audience_summary: { type: String, default: '' },
    assigned_manager: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
    owner_name: { type: String, trim: true, default: 'Ravi Harsoda' },
    owner_email: { type: String, trim: true, lowercase: true, default: 'ravi.s@sunnovative.com' },
    sender_email: { type: String, trim: true, lowercase: true, default: 'marketing@solarkits.in' },
    run_count: { type: Number, default: 0 },
    last_run_at: { type: Date, default: null },
    run_history: [
      {
        _id: false,
        run_number: { type: Number, default: 1 },
        run_type: { type: String, enum: ['launch', 'resume', 'rerun'], default: 'launch' },
        started_at: { type: Date, default: Date.now },
        completed_at: { type: Date, default: null },
        recipients_count: { type: Number, default: 0 },
        messages_sent: { type: Number, default: 0 },
        delivered: { type: Number, default: 0 },
        opened_or_read: { type: Number, default: 0 },
        failed: { type: Number, default: 0 },
        unsubscribed: { type: Number, default: 0 }
      }
    ],
    pause_reason: { type: String, default: null },
    edit_history: [
      {
        _id: false,
        edited_at: { type: Date, default: Date.now },
        edited_by_id: { type: String, default: null },
        edited_by_name: { type: String, default: 'Admin' },
        previous_status: { type: String, default: null },
        new_status: { type: String, default: null },
        auto_paused: { type: Boolean, default: false },
        resumed_after_edit: { type: Boolean, default: false },
        changed_fields: [{ type: String }],
        note: { type: String, default: '' }
      }
    ],

    status: {
      type: String,
      enum: ['draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled'],
      default: 'draft',
      index: true
    },

    // Dates & Scheduling
    start_date: { type: Date, default: null },
    end_date: { type: Date, default: null },
    scheduled_at: { type: Date, default: null, index: true },
    next_run_at: { type: Date, default: null, index: true },
    send_mode: { type: String, enum: ['one_time', 'recurring', 'event_triggered'], default: 'one_time' },
    repeat_frequency: { type: String, enum: ['daily', 'weekly', 'monthly', 'custom'], default: 'daily' },
    repeat_day: { type: String, default: 'Monday' },
    send_time: { type: String, default: '10:00' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    wa_language_mode: { type: String, enum: ['fixed', 'region_mapped'], default: 'fixed' },
    wa_state_language_map: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Archive Metadata (controlled via Admin Login approval workflow)
    is_archived: { type: Boolean, default: false, index: true },
    archived_at: { type: Date, default: null },
    archived_by: { type: String, default: null },
    archived_by_type: { type: String, default: null },
    archived_by_name: { type: String, default: null },
    archive_reason: { type: String, default: null },

    // Financial & Goal Targets
    budget: { type: Number, default: 0 },
    actual_spent: { type: Number, default: 0 },
    target_leads: { type: Number, default: 0 },
    target_conversions: { type: Number, default: 0 },
    target_messages: { type: Number, default: 0 },
    target_website_visits: { type: Number, default: 0 },
    target_revenue: { type: Number, default: 0 },

    // ── Boss Requirement: 6-Step Guided Flow Fields ───────────────────
    // Step 2: EPC Audience selection & overlap handling
    epc_groups: {
      registered_epc: { type: Boolean, default: true },
      verified_epc: { type: Boolean, default: false },
      buyer_epc: { type: Boolean, default: false }
    },
    segment_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segments' }],
    segment_state_filter: { type: String, trim: true, default: '' },
    segment_district_filter: { type: String, trim: true, default: '' },
    audience_matching: { type: String, enum: ['any', 'all'], default: 'any' },
    exclude_groups: [{ type: String, enum: ['registered_epc', 'verified_epc', 'buyer_epc'] }],
    epc_types: [{ type: mongoose.Schema.Types.ObjectId, ref: 'epc_types' }],
    purchase_activity: { type: String, enum: ['all', 'never_purchased', 'active_buyer', 'inactive_buyer'], default: 'all' },
    last_order_days_condition: { type: String, enum: ['any', 'within', 'more_than'], default: 'any' },
    last_order_days: { type: Number, default: 90 },
    kit_interest: [{ type: String, enum: ['viewed', 'favourited', 'carted', 'quoted', 'purchased'] }],
    purchase_qty_min: { type: Number, default: 0 },
    purchase_qty_max: { type: Number, default: 0 },

    // Step 3: Campaign Area
    area_type: { type: String, enum: ['all_india', 'state', 'cluster', 'warehouse', 'store', 'imported_batch', 'custom_selection'], default: 'all_india' },
    warehouse_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses' }],
    state_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1' }],
    cluster_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_clusters' }],
    cluster_codes: [{ type: String, trim: true }],
    district_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2' }],
    location_categories: [{ type: String, enum: ['urban', 'rural', 'mixed', 'unclassified'] }],
    selected_pincodes: [{ type: String, trim: true }],
    store_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_stores' }],
    location_basis: { type: String, enum: ['registered', 'delivery'], default: 'registered' },

    // Step 4: Dynamic Purpose selection configured by Admin Panel
    purpose: {
      type: String,
      trim: true,
      default: 'kit_sales'
    },
    purpose_data: { type: mongoose.Schema.Types.Mixed, default: {} },
    step3_payload: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Step 5: Kit Campaign Configuration
    kit_selection_method: { type: String, enum: ['manual', 'favourite', 'last_purchased', 'popular', 'recommended'], default: 'manual' },
    kit_category: { type: String, default: 'Combo Kits' },
    kit_id: { type: mongoose.Schema.Types.ObjectId, ref: 'solar_kits', default: null },
    kit_variant_id: { type: String, default: null },
    quantity_slab_moq: { type: Number, default: 1 },
    serving_warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', default: null },
    campaign_price: { type: Number, default: 0 },
    call_to_action: {
      type: String,
      trim: true,
      default: 'view_kit'
    },
    cta_buttons: { type: [mongoose.Schema.Types.Mixed], default: [] },
    destination_url: { type: String, trim: true, default: 'https://store.solarkits.in/preconfigured-combo-kit' },

    // Step 6: Achievement Targets & MIS Linkage
    goal_level: { type: String, enum: ['company', 'state', 'cluster', 'store'], default: 'cluster' },
    goal_period: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    goal_reference_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    primary_kpi: { type: String, default: 'kits_sold' },
    supporting_kpis: [{ type: String }],
    campaign_target_value: { type: Number, default: 100 },
    percentage_basis: { type: String, default: 'total_cluster_goal' },
    mis_contribution_pct: { type: Number, default: 20 },
    attribution_period_days: { type: Number, default: 30 },

    // Senders & Templates
    email_sender_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_senders', default: null },
    email_template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
    email_subject: { type: String, trim: true, default: '' },
    email_html_content: { type: String, default: '' },
    whatsapp_sender_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_senders', default: null },
    whatsapp_template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
    email_subject_override: { type: String, default: null },
    email_html_override: { type: String, default: null },
    whatsapp_body_override: { type: String, default: null },
    // Optional Dynamic Group Title & Uploaded Column Controls (default OFF -> legacy behavior untouched)
    dynamic_data_config: { type: mongoose.Schema.Types.Mixed, default: { enabled: false } },

    // Dynamic audience & offer linkage
    state_names: [{ type: String, trim: true }],
    cluster_names: [{ type: String, trim: true }],
    district_names: [{ type: String, trim: true }],
    warehouse_names: [{ type: String, trim: true }],
    selected_recipient_emails: [{ type: String, trim: true, lowercase: true }],
    recipient_limit: { type: Number, default: null },
    import_batch_id: { type: String, trim: true, default: null },
    industry_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    subcategory_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    kit_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    segment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segments', default: null },
    coupon_offer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'offer_masters', default: null },
    coupon_code: { type: String, default: null, trim: true },
    require_consent: { type: Boolean, default: true },
    include_imported_leads: { type: Boolean, default: true },
    lead_sources: [{ type: String, trim: true }],
    group_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    group_names: [{ type: String, trim: true }],
    paused_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    last_error: { type: String, default: null },
    delivery_summary: {
      email_sent: { type: Number, default: 0 },
      email_failed: { type: Number, default: 0 },
      wa_sent: { type: Number, default: 0 },
      wa_failed: { type: Number, default: 0 },
      skipped_unsubscribed: { type: Number, default: 0 }
    },

    // Step 7: Automation & Follow-up Rules
    goal_event: {
      type: String,
      enum: ['none', 'epc_signup', 'store_visit', 'add_to_cart', 'order_completed', 'form_submitted', 'cta_clicked'],
      default: 'none'
    },
    suppress_if_goal_completed: { type: Boolean, default: true },
    automation_steps: [
      {
        _id: false,
        step_order: { type: Number, required: true },
        step_name: { type: String, trim: true, default: '' },
        purpose: { type: String, trim: true, default: '' },
        sub_heading: { type: String, trim: true, default: '' },
        cta_text: { type: String, trim: true, default: '' },
        destination_url: { type: String, trim: true, default: '' },
        step3_payload: { type: mongoose.Schema.Types.Mixed, default: {} },
        channel: { type: String, enum: ['email', 'whatsapp', 'both'], default: 'email' },
        template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
        email_template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
        whatsapp_template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_templates', default: null },
        email_subject: { type: String, trim: true, default: '' },
        email_html_content: { type: String, default: '' },
        required_previous_step_event: { type: String, trim: true, default: 'none' },
        delay_value: { type: Number, default: 60 },
        delay_unit: { type: String, enum: ['minutes', 'hours', 'days'], default: 'minutes' },
        delay_minutes: { type: Number, default: 0 },
        trigger_time_mode: { type: String, enum: ['any', 'day', 'night', 'specific_time'], default: 'any' },
        trigger_time_hhmm: { type: String, trim: true, default: '' },
        is_active: { type: Boolean, default: true }
      }
    ],
    followup_rules: [followupRuleSchema],
    max_sends_per_epc: { type: Number, default: 3 },
    audience_refresh_on_send: { type: Boolean, default: true },
    stop_on_purchase: { type: Boolean, default: true },
    stop_on_target_reached: { type: Boolean, default: true },

    // ── UTM Parameters & Website Form Tracking ────────────────────────
    utm_source: { type: String, default: 'solarkits_marketing' },
    utm_medium: { type: String, default: 'campaign' },
    utm_campaign: { type: String, default: '' },
    utm_content: { type: String, default: '' },
    utm_term: { type: String, default: '' },
    tracking_short_code: { type: String, unique: true, sparse: true },
    tracking_full_url: { type: String, default: '' },
    mapped_website_forms: [{ type: String }],

    // Recipients storage mode ('external' = marketing_campaign_recipients collection for 45,000+ scale)
    recipients_storage: { type: String, enum: ['embedded', 'external'], default: 'embedded', index: true },
    // Recipients array (legacy embedded storage only; kept empty for 'external' campaigns)
    recipients: [recipientSchema],
    total_recipients: { type: Number, default: 0 },

    // Performance Aggregated Stats
    stats: {
      messages_sent: { type: Number, default: 0 },
      delivered: { type: Number, default: 0 },
      opened_or_read: { type: Number, default: 0 },
      link_clicks: { type: Number, default: 0 },
      website_visits: { type: Number, default: 0 },
      form_submissions: { type: Number, default: 0 },
      qualified_leads: { type: Number, default: 0 },
      conversions: { type: Number, default: 0 },
      revenue_generated: { type: Number, default: 0 },
      bounced: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      unsubscribed: { type: Number, default: 0 }
    },

    created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null }
  },
  {
    collection: 'marketing_campaigns',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

campaignSchema.virtual('id').get(function () {
  return this._id;
});

// Auto-generate unique campaign_code and short code if missing
campaignSchema.pre('validate', function () {
  if (!this.campaign_code) {
    const random = Math.floor(1000 + Math.random() * 9000);
    const yr = new Date().getFullYear();
    this.campaign_code = `SK-CAMP-${yr}-${random}`;
  }
  if (!this.tracking_short_code) {
    this.tracking_short_code = Math.random().toString(36).substring(2, 8);
  }
  if (!this.utm_campaign) {
    this.utm_campaign = this.campaign_code.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }
});

campaignSchema.index({ status: 1, created_at: -1 });
campaignSchema.index({ is_archived: 1, panel: 1, status: 1, next_run_at: 1 });
campaignSchema.index({ campaign_type: 1, created_at: -1 });
campaignSchema.index({ campaign_objective: 1, created_at: -1 });
campaignSchema.index({ 'recipients.epc_id': 1 });
campaignSchema.index({ 'recipients.email': 1 });
campaignSchema.index({ 'recipients.wa_message_id': 1 }, { sparse: true });
campaignSchema.index({ 'recipients.email_message_id': 1 }, { sparse: true });

module.exports = db.model('marketing_campaigns', campaignSchema);
