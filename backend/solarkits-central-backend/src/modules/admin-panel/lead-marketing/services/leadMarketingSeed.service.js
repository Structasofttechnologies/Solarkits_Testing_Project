const {
  LeadMarketingSegment,
  LeadMarketingSubgroup,
  LeadMarketingSettings,
  LeadEmailTemplate
} = require('../models/LeadMarketingMaster.schema');

const PRIMARY_SEGMENTS = [
  {
    key: 'franchisee',
    name: 'Franchisee Leads',
    description: 'District and territory franchise inquiries, meetings, proposals, and franchisee activations.',
    conversion_event_label: 'Franchise rights/payment completed & activated',
    color: '#7c3aed'
  },
  {
    key: 'epc_signup',
    name: 'EPC Signup Leads',
    description: 'Solar EPC contractors in onboarding, registration, GST/KYC verification, or reactivation.',
    conversion_event_label: 'EPC successfully registered & verified',
    color: '#2563eb'
  },
  {
    key: 'epc_sales',
    name: 'EPC Sales Leads',
    description: 'Trial kit, loose quantity, bulk PO, DCR module, government tender, and repeat commercial buyers.',
    conversion_event_label: 'Confirmed commercial order',
    color: '#059669'
  }
];

const DEFAULT_SUBGROUPS = {
  franchisee: [
    'New Franchise Leads',
    'Interested Franchise Leads',
    'District Available Leads',
    'Franchise Meeting Leads',
    'Proposal Shared',
    'Payment Pending',
    'Franchise Converted',
    'Existing Franchisee'
  ],
  epc_signup: [
    'New EPC Leads',
    'Interested EPC Leads',
    'Registration Pending',
    'GST/KYC Verification Pending',
    'Registered EPC',
    'Trial Kit Pending',
    'Inactive EPC',
    'Reactivation Leads'
  ],
  epc_sales: [
    'Trial Kit Leads',
    'Trial Kit Ordered',
    'Loose Quantity Leads',
    'Bulk PO Leads',
    'Government Tender EPC',
    'DCR Module Leads',
    'Residential Kit Leads',
    'Commercial Kit Leads',
    'Repeat Buyers',
    'High Volume EPC'
  ]
};

const DEFAULT_STATUSES = [
  'New',
  'Not Contacted',
  'Contacted',
  'Interested',
  'Follow-up Required',
  'Meeting Scheduled',
  'Proposal Shared',
  'Quotation Shared',
  'Converted',
  'Not Interested',
  'Lost',
  'Invalid',
  'Unsubscribed'
];

const DEFAULT_SOURCES = [
  'Excel/CSV Upload',
  'Website',
  'Exhibition',
  'Referral',
  'BDE Field Visit',
  'Digital Campaign',
  'Inbound Call'
];

const DEFAULT_CAMPAIGN_CATEGORIES = [
  'District Franchise Opportunity',
  'Franchise Investment Proposal',
  'Register with Solarkits',
  'EPC Onboarding & Benefits',
  'Trial Kit Promotion',
  'DCR Module Availability',
  'Bulk Kit Supply & Tender',
  'Repeat Order Offer'
];

const STARTER_TEMPLATES = [
  {
    name: 'Solarkits District Franchisee Opportunity',
    category: 'District Franchise Opportunity',
    primary_segment: 'franchisee',
    subject: 'Exclusive Solarkits District Franchise Opportunity in {{state}}',
    preview_text: 'Partner with Solarkits India for high-margin solar kit distribution.',
    cta_text: 'Book Franchise Meeting',
    landing_page: 'https://solarkits.in/franchise',
    html_content: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
  <div style="background:#1e3a8a;color:#fff;padding:24px;">
    <h2 style="margin:0;">Solarkits India — District Franchise Partner</h2>
  </div>
  <div style="padding:24px;color:#334155;line-height:1.6;">
    <p>Dear <strong>{{contact_person}}</strong> ({{company_name}}),</p>
    <p>Solarkits is expanding authorized district franchise territories across <strong>{{district}}, {{state}}</strong>.</p>
    <p>Unlock direct factory pricing, cluster warehouse fulfillment, and verified EPC demand in your district.</p>
    <p style="margin:24px 0;"><a href="{{landing_page}}" style="background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">{{cta_text}}</a></p>
    <p style="font-size:12px;color:#64748b;">Lead Ref: {{lead_id}} | <a href="{{unsubscribe_url}}">Unsubscribe</a></p>
  </div>
</div>`
  },
  {
    name: 'EPC Onboarding & KYC Activation',
    category: 'Register with Solarkits',
    primary_segment: 'epc_signup',
    subject: 'Complete Your Solarkits EPC Registration — {{company_name}}',
    preview_text: 'Access instant DCR/Non-DCR solar kits, GST billing & cluster delivery.',
    cta_text: 'Complete EPC Signup',
    landing_page: 'https://solarkits.in/epc-register',
    html_content: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
  <div style="background:#0f766e;color:#fff;padding:24px;">
    <h2 style="margin:0;">Welcome to Solarkits EPC Network</h2>
  </div>
  <div style="padding:24px;color:#334155;line-height:1.6;">
    <p>Hello <strong>{{contact_person}}</strong>,</p>
    <p>Finish your quick GST/KYC verification for <strong>{{company_name}}</strong> to unlock live wholesale pricing in <strong>{{state}}</strong>.</p>
    <p style="margin:24px 0;"><a href="{{landing_page}}" style="background:#0d9488;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">{{cta_text}}</a></p>
    <p style="font-size:12px;color:#64748b;">Lead Ref: {{lead_id}} | <a href="{{unsubscribe_url}}">Unsubscribe</a></p>
  </div>
</div>`
  },
  {
    name: 'EPC Trial Kit & Bulk Supply Offer',
    category: 'Trial Kit Promotion',
    primary_segment: 'epc_sales',
    subject: 'Special Trial Kit & Bulk PO Rates for {{company_name}}',
    preview_text: 'Ready stock in your nearest Solarkits cluster warehouse.',
    cta_text: 'Request Commercial Quote',
    landing_page: 'https://solarkits.in/solar-kits',
    html_content: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
  <div style="background:#047857;color:#fff;padding:24px;">
    <h2 style="margin:0;">Solarkits Commercial & DCR Kit Dispatch</h2>
  </div>
  <div style="padding:24px;color:#334155;line-height:1.6;">
    <p>Dear <strong>{{contact_person}}</strong>,</p>
    <p>Order your 3kW / 5kW Trial Kit or submit a Bulk PO for <strong>{{company_name}}</strong> with fast dispatch to <strong>{{district}}, {{state}}</strong>.</p>
    <p style="margin:24px 0;"><a href="{{landing_page}}" style="background:#059669;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">{{cta_text}}</a></p>
    <p style="font-size:12px;color:#64748b;">Lead Ref: {{lead_id}} | <a href="{{unsubscribe_url}}">Unsubscribe</a></p>
  </div>
</div>`
  }
];

let seededOnce = false;

const slugify = (str) =>
  String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

async function ensureLeadMarketingMasterData() {
  if (seededOnce) return;

  const segCount = await LeadMarketingSegment.countDocuments();
  if (segCount === 0) {
    await LeadMarketingSegment.insertMany(PRIMARY_SEGMENTS);
  }

  const subCount = await LeadMarketingSubgroup.countDocuments();
  if (subCount === 0) {
    const docs = [];
    for (const [segKey, names] of Object.entries(DEFAULT_SUBGROUPS)) {
      for (const name of names) {
        docs.push({
          segment_key: segKey,
          name,
          slug: slugify(name),
          is_system: true,
          is_active: true
        });
      }
    }
    await LeadMarketingSubgroup.insertMany(docs);
  }

  const settingsDoc = await LeadMarketingSettings.findOne({ key: 'global' });
  if (!settingsDoc) {
    await LeadMarketingSettings.create({
      key: 'global',
      lead_statuses: DEFAULT_STATUSES,
      lead_sources: DEFAULT_SOURCES,
      campaign_categories: DEFAULT_CAMPAIGN_CATEGORIES,
      custom_fields: [],
      attribution_window_days: 30,
      default_attribution_model: 'last_touch',
      role_permissions: {
        'Super Admin': ['all'],
        'Marketing Admin': ['leads', 'segments', 'uploads', 'campaigns', 'analytics', 'reports', 'settings'],
        'Marketing Executive': ['leads', 'campaigns', 'analytics'],
        'BDE': ['assigned_leads', 'followups', 'conversions'],
        'Sales Manager': ['epc_sales', 'orders', 'reports'],
        'Franchisee Manager': ['franchisee', 'reports']
      }
    });
  }

  const tplCount = await LeadEmailTemplate.countDocuments();
  if (tplCount === 0) {
    await LeadEmailTemplate.insertMany(STARTER_TEMPLATES);
  }

  seededOnce = true;
}

module.exports = { ensureLeadMarketingMasterData, slugify };
