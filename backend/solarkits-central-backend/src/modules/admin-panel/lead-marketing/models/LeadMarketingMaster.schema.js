const mongoose = require('mongoose');
const { USER_DB: db } = require('../../../../config/databases');

const targetDb = db || mongoose;

function getOrCreateModel(name, schema, collection) {
  if (targetDb.models && targetDb.models[name]) {
    return targetDb.models[name];
  }
  return targetDb.model(name, schema, collection);
}

// 1. Primary Marketing Segments (3 standardized segments)
const segmentSchema = new mongoose.Schema(
  {
    key: { type: String, enum: ['franchisee', 'epc_signup', 'epc_sales'], required: true, unique: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    conversion_event_label: { type: String, required: true },
    color: { type: String, default: '#2563eb' },
    is_active: { type: Boolean, default: true }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 2. Dynamic Sub-groups under each Primary Segment
const subgroupSchema = new mongoose.Schema(
  {
    segment_key: { type: String, enum: ['franchisee', 'epc_signup', 'epc_sales'], required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    is_system: { type: Boolean, default: false },
    is_active: { type: Boolean, default: true }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);
subgroupSchema.index({ segment_key: 1, slug: 1 }, { unique: true });

// 3. Central Lead Master (marketing_leads)
const leadSchema = new mongoose.Schema(
  {
    lead_id: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    company_name: { type: String, required: true, trim: true, index: true },
    contact_person: { type: String, default: '', trim: true },
    email: { type: String, default: '', trim: true, lowercase: true, index: true },
    country_code: { type: String, default: '+91', trim: true },
    mobile: { type: String, default: '', trim: true, index: true },
    country: { type: String, default: 'India', trim: true, index: true },
    state: { type: String, default: '', trim: true, index: true },
    district: { type: String, default: '', trim: true, index: true },
    cluster: { type: String, default: '', trim: true, index: true },
    primary_segment: {
      type: String,
      enum: ['franchisee', 'epc_signup', 'epc_sales'],
      required: true,
      index: true
    },
    subgroup_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'lm_subgroups' }],
    lead_source: { type: String, default: 'Upload', trim: true, index: true },
    gst_number: { type: String, default: '', trim: true, uppercase: true, index: true },
    assigned_bde_id: { type: String, default: null, index: true },
    assigned_bde_name: { type: String, default: '' },
    lead_status: { type: String, default: 'New', index: true },
    milestone_status: { type: String, default: 'Pending', index: true }, // Franchisee / EPC Signup / EPC Sales independent milestone
    is_active: { type: Boolean, default: true, index: true },
    is_unsubscribed: { type: Boolean, default: false, index: true },
    unsubscribed_at: { type: Date, default: null },
    first_touch_campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', default: null },
    last_touch_campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', default: null },
    last_followup_at: { type: Date, default: null },
    remarks: { type: String, default: '' },
    custom_fields: { type: mongoose.Schema.Types.Mixed, default: {} },
    source_history: [
      {
        source: String,
        file_name: String,
        sheet_name: String,
        segment: String,
        imported_at: { type: Date, default: Date.now }
      }
    ],
    merge_history: [
      {
        matched_by: String, // email | mobile | gst_number
        action: String, // updated | skipped
        previous_snapshot: mongoose.Schema.Types.Mixed,
        merged_at: { type: Date, default: Date.now },
        merged_by: String
      }
    ]
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 4. Import History & Saved Column Mapping Templates
const importHistorySchema = new mongoose.Schema(
  {
    file_name: { type: String, required: true },
    sheet_name: { type: String, default: '' },
    primary_segment: { type: String, required: true },
    subgroup_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'lm_subgroups' }],
    import_rule: { type: String, enum: ['update_existing', 'skip_duplicates'], default: 'update_existing' },
    total_rows: { type: Number, default: 0 },
    inserted_count: { type: Number, default: 0 },
    updated_count: { type: Number, default: 0 },
    skipped_count: { type: Number, default: 0 },
    error_count: { type: Number, default: 0 },
    errors_sample: { type: [mongoose.Schema.Types.Mixed], default: [] },
    uploaded_by: { type: String, default: 'Admin' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const importMappingSchema = new mongoose.Schema(
  {
    template_name: { type: String, required: true, trim: true },
    primary_segment: { type: String, default: '' },
    column_map: { type: mongoose.Schema.Types.Mixed, required: true }, // { excelColumn: systemField }
    created_by: { type: String, default: 'Admin' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 5. Lead Activities & BDE Follow-ups
const activitySchema = new mongoose.Schema(
  {
    lead_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_leads', required: true, index: true },
    lead_id: { type: String, required: true, index: true },
    activity_type: {
      type: String,
      enum: ['note', 'call', 'meeting', 'proposal', 'quotation', 'status_change', 'bde_assigned', 'email_sent', 'conversion'],
      default: 'note'
    },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    old_status: { type: String, default: '' },
    new_status: { type: String, default: '' },
    next_followup_date: { type: Date, default: null },
    performed_by: { type: String, default: 'Admin' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 6. Email Templates Library
const emailTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    category: { type: String, default: 'general', trim: true },
    primary_segment: { type: String, enum: ['all', 'franchisee', 'epc_signup', 'epc_sales'], default: 'all' },
    subject: { type: String, required: true },
    preview_text: { type: String, default: '' },
    html_content: { type: String, required: true },
    cta_text: { type: String, default: 'Explore Now' },
    landing_page: { type: String, default: 'https://solarkits.in' },
    created_by: { type: String, default: 'Admin' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 7. Lead Email Campaigns
const campaignSchema = new mongoose.Schema(
  {
    campaign_id: { type: String, required: true, unique: true, uppercase: true, index: true },
    campaign_name: { type: String, required: true, trim: true },
    campaign_objective: { type: String, default: 'Lead Conversion' },
    primary_segments: [{ type: String, enum: ['franchisee', 'epc_signup', 'epc_sales'] }],
    subgroup_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'lm_subgroups' }],
    countries: [String],
    states: [String],
    districts: [String],
    clusters: [String],
    lead_statuses: [String],
    assigned_bde_ids: [String],
    manual_lead_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'lm_leads' }],
    sender_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_senders', default: null },
    email_subject: { type: String, required: true },
    preview_text: { type: String, default: '' },
    template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_email_templates', default: null },
    email_html: { type: String, default: '' },
    cta_text: { type: String, default: 'Learn More' },
    landing_page: { type: String, default: 'https://solarkits.in' },
    schedule_mode: { type: String, enum: ['immediate', 'scheduled'], default: 'immediate' },
    scheduled_at: { type: Date, default: null },
    sent_at: { type: Date, default: null },
    status: { type: String, enum: ['draft', 'scheduled', 'running', 'completed', 'failed'], default: 'draft', index: true },
    campaign_owner: { type: String, default: 'Marketing Admin' },
    attribution_window_days: { type: Number, default: 30 },
    eligible_count: { type: Number, default: 0 }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 8. Independent Campaign Recipients (Unique Lead ID + Campaign ID)
const recipientSchema = new mongoose.Schema(
  {
    campaign_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', required: true, index: true },
    campaign_id: { type: String, required: true, index: true },
    lead_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_leads', required: true, index: true },
    lead_id: { type: String, required: true, index: true },
    primary_segment: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    country: { type: String, default: 'India' },
    state: { type: String, default: '' },
    district: { type: String, default: '' },
    cluster: { type: String, default: '' },
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'bounced', 'opened', 'clicked', 'unsubscribed', 'failed'],
      default: 'queued',
      index: true
    },
    delivered: { type: Boolean, default: false },
    bounced: { type: Boolean, default: false },
    opened: { type: Boolean, default: false },
    clicked: { type: Boolean, default: false },
    unsubscribed: { type: Boolean, default: false },
    inquiry_generated: { type: Boolean, default: false },
    quotation_generated: { type: Boolean, default: false },
    converted: { type: Boolean, default: false },
    sent_at: { type: Date, default: null },
    opened_at: { type: Date, default: null },
    clicked_at: { type: Date, default: null },
    error_message: { type: String, default: '' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);
recipientSchema.index({ campaign_ref: 1, lead_ref: 1 }, { unique: true });

// 9. Campaign Email Events
const emailEventSchema = new mongoose.Schema(
  {
    campaign_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', required: true, index: true },
    lead_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_leads', required: true, index: true },
    event_type: { type: String, enum: ['sent', 'delivered', 'bounced', 'opened', 'clicked', 'unsubscribed'], required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 10. Attributed Conversions & Commercial Orders
const conversionSchema = new mongoose.Schema(
  {
    lead_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_leads', required: true, index: true },
    lead_id: { type: String, required: true, index: true },
    primary_segment: { type: String, enum: ['franchisee', 'epc_signup', 'epc_sales'], required: true, index: true },
    conversion_type: { type: String, enum: ['franchisee_activated', 'epc_registered', 'commercial_order'], required: true },
    first_touch_campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', default: null, index: true },
    last_touch_campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: 'lm_campaigns', default: null, index: true },
    epc_id: { type: String, default: '' },
    order_id: { type: String, default: '', index: true },
    order_category: { type: String, enum: ['Trial Kit', 'Loose Quantity', 'Bulk PO', 'Government Tender', 'Repeat Order', 'Franchise', 'EPC Registration'], default: 'Trial Kit' },
    order_value: { type: Number, default: 0 },
    order_capacity_kw: { type: Number, default: 0 },
    order_status: { type: String, default: 'Confirmed' },
    assigned_bde_id: { type: String, default: '' },
    country: { type: String, default: 'India' },
    state: { type: String, default: '' },
    district: { type: String, default: '' },
    cluster: { type: String, default: '' },
    converted_at: { type: Date, default: Date.now, index: true }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// 11. Settings & Audit Logs
const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    lead_statuses: { type: [String], default: [] },
    lead_sources: { type: [String], default: [] },
    custom_fields: { type: [mongoose.Schema.Types.Mixed], default: [] },
    campaign_categories: { type: [String], default: [] },
    attribution_window_days: { type: Number, default: 30 },
    default_attribution_model: { type: String, enum: ['first_touch', 'last_touch'], default: 'last_touch' },
    role_permissions: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const auditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: '' },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    performed_by: { type: String, default: 'Admin' }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

module.exports = {
  LeadMarketingSegment: getOrCreateModel('lm_segments', segmentSchema, 'lm_segments'),
  LeadMarketingSubgroup: getOrCreateModel('lm_subgroups', subgroupSchema, 'lm_subgroups'),
  LeadMarketingLead: getOrCreateModel('lm_leads', leadSchema, 'lm_leads'),
  LeadImportHistory: getOrCreateModel('lm_import_history', importHistorySchema, 'lm_import_history'),
  LeadImportMapping: getOrCreateModel('lm_import_mappings', importMappingSchema, 'lm_import_mappings'),
  LeadActivity: getOrCreateModel('lm_lead_activities', activitySchema, 'lm_lead_activities'),
  LeadEmailTemplate: getOrCreateModel('lm_email_templates', emailTemplateSchema, 'lm_email_templates'),
  LeadCampaign: getOrCreateModel('lm_campaigns', campaignSchema, 'lm_campaigns'),
  LeadCampaignRecipient: getOrCreateModel('lm_campaign_recipients', recipientSchema, 'lm_campaign_recipients'),
  LeadCampaignEmailEvent: getOrCreateModel('lm_campaign_email_events', emailEventSchema, 'lm_campaign_email_events'),
  LeadConversion: getOrCreateModel('lm_conversions', conversionSchema, 'lm_conversions'),
  LeadMarketingSettings: getOrCreateModel('lm_settings', settingsSchema, 'lm_settings'),
  LeadMarketingAuditLog: getOrCreateModel('lm_audit_logs', auditLogSchema, 'lm_audit_logs')
};
