const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

/**
 * Externalized per-recipient collection for MarketingCampaign.
 * Removes MongoDB's 16 MB single-document limit so a single campaign can safely
 * store and dispatch 45,000+ (or 100,000+) recipients across Email & WhatsApp
 * with indexed webhook lookups, cursor recovery, and O(1) atomic status updates.
 *
 * Legacy campaigns (`recipients_storage: 'embedded'`) continue reading from
 * MarketingCampaign.recipients[] with zero breaking migrations.
 */
const campaignRecipientSchema = new mongoose.Schema(
  {
    campaign_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'marketing_campaigns',
      required: true,
      index: true
    },
    epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: 'website_epc_leads', default: null },
    source_type: {
      type: String,
      enum: [
        'epc',
        'epc_account',
        'epc_company',
        'lead',
        'website_lead',
        'bde_epc_lead',
        'converted_lead',
        'csv_import',
        'upload',
        'lead_marketing',
        'segment',
        'segment_contact'
      ],
      default: 'epc_account'
    },
    segment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segments', default: null },
    segment_contact_id: { type: mongoose.Schema.Types.ObjectId, ref: 'marketing_segment_contacts', default: null },
    custom_fields: { type: mongoose.Schema.Types.Mixed, default: {} },
    name: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    state_name: { type: String, trim: true, default: '' },
    district_name: { type: String, trim: true, default: '' },
    cluster_name: { type: String, trim: true, default: '' },
    assigned_bde_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    channel: { type: String, enum: ['email', 'whatsapp', 'both'], default: 'both' },
    status: {
      type: String,
      enum: [
        'queued',
        'sent',
        'delivered',
        'read',
        'opened',
        'clicked',
        'visited',
        'submitted_form',
        'converted',
        'failed',
        'unsubscribed',
        'skipped_unsubscribed'
      ],
      default: 'queued'
    },
    email_provider: { type: String, default: null },
    wa_provider: { type: String, default: null },
    wa_message_id: { type: String, default: null },
    email_message_id: { type: String, default: null },
    sent_at: { type: Date, default: null },
    delivered_at: { type: Date, default: null },
    read_at: { type: Date, default: null },
    opened_at: { type: Date, default: null },
    open_count: { type: Number, default: 0 },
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
  {
    collection: 'marketing_campaign_recipients',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

campaignRecipientSchema.index({ campaign_id: 1, status: 1 });
campaignRecipientSchema.index({ campaign_id: 1, _id: 1 });
campaignRecipientSchema.index({ campaign_id: 1, click_count: 1 });
campaignRecipientSchema.index({ campaign_id: 1, current_step: 1 });
campaignRecipientSchema.index({ campaign_id: 1, epc_id: 1 }, { sparse: true });
campaignRecipientSchema.index({ campaign_id: 1, email: 1 }, { sparse: true });
campaignRecipientSchema.index({ campaign_id: 1, phone: 1 }, { sparse: true });
campaignRecipientSchema.index({ campaign_id: 1, segment_id: 1 }, { sparse: true });
campaignRecipientSchema.index({ wa_message_id: 1 }, { sparse: true });
campaignRecipientSchema.index({ email_message_id: 1 }, { sparse: true });
campaignRecipientSchema.index(
  { campaign_id: 1, next_step_due_at: 1, goal_completed_at: 1, suppressed_reason: 1 },
  { sparse: true }
);

module.exports = db.model('marketing_campaign_recipients', campaignRecipientSchema);
