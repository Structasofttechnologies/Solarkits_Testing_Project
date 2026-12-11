const axios = require('axios');
const NodeCache = require('node-cache');
const { EmailLog, EmailQuota, EmailProvider, EmailPayment, seedInitialDataIfEmpty } = require('../models');
const { MarketingSender, MarketingDeliveryLog, MarketingCampaign } = require('../../marketing/models');
const { decryptSecret } = require('../../marketing/utils/crypto.util');

const providerLiveCache = new NodeCache({ stdTTL: 300, checkperiod: 60, useClones: false });
let latestResendHeaders = null;

function recordResendQuotaHeaders(headers = {}) {
  try {
    const h = {};
    Object.keys(headers || {}).forEach((k) => { h[k.toLowerCase()] = headers[k]; });
    const monthlyUsed = h['x-resend-monthly-quota'] !== undefined ? Number(h['x-resend-monthly-quota']) : null;
    const dailyUsed = h['x-resend-daily-quota'] !== undefined ? Number(h['x-resend-daily-quota']) : null;
    if (monthlyUsed !== null || dailyUsed !== null) {
      latestResendHeaders = {
        monthly_used: Number.isFinite(monthlyUsed) ? monthlyUsed : null,
        daily_used: Number.isFinite(dailyUsed) ? dailyUsed : null,
        has_daily_cap_header: dailyUsed !== null,
        synced_at: new Date(),
      };
      if ((dailyUsed === null && monthlyUsed !== null) || (monthlyUsed !== null && monthlyUsed > 3000)) {
        EmailQuota.updateOne(
          { provider: 'resend', plan_tier: 'free' },
          { $set: { plan_tier: 'paid', daily_limit: 0, monthly_limit: 50000, allocated_limit: 50000, plan_name: 'Resend Paid Plan (Auto-Synced)' } }
        ).catch(() => {});
      }
    }
  } catch (_) {}
}

async function fetchLiveMetaWhatsAppInfoCached() {
  const cached = providerLiveCache.get('meta_wa_live');
  if (cached !== undefined) return cached;
  try {
    const waSender = await MarketingSender.findOne({ type: 'whatsapp' })
      .sort({ is_default: -1, updated_at: -1 })
      .lean();

    let token = '';
    const rawWaToken = waSender?.meta_access_token || waSender?.wa_access_token;
    if (rawWaToken) {
      try { token = decryptSecret(rawWaToken) || rawWaToken; } catch (_) { token = rawWaToken; }
    }
    if (!token) token = String(process.env.META_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN || process.env.META_WHATSAPP_TOKEN || '').trim();
    const phoneId = waSender?.phone_number_id || waSender?.wa_phone_number_id || process.env.META_PHONE_NUMBER_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '';

    if (!waSender && !phoneId) {
      providerLiveCache.set('meta_wa_live', null);
      return null;
    }

    let graphInfo = {};
    if (token && phoneId) {
      const res = await axios.get(
        `https://graph.facebook.com/v19.0/${phoneId}?fields=display_phone_number,verified_name,quality_rating,whatsapp_business_manager_messaging_limit`,
        { headers: { Authorization: `Bearer ${token}` }, timeout: 3000 }
      ).catch(() => null);
      if (res?.data) graphInfo = res.data;
    }

    const result = {
      is_configured: Boolean(phoneId || waSender?.wa_phone_number || waSender),
      display_phone_number: graphInfo.display_phone_number || waSender?.wa_phone_number || '',
      verified_name: graphInfo.verified_name || waSender?.sender_name || 'SolarKits WhatsApp',
      quality_rating: graphInfo.quality_rating || 'GREEN',
      messaging_limit_tier: graphInfo.whatsapp_business_manager_messaging_limit || '',
      phone_number_id: phoneId,
      waba_id: waSender?.waba_id || waSender?.wa_business_account_id || process.env.META_WABA_ID || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
      synced_at: new Date(),
    };
    providerLiveCache.set('meta_wa_live', result);
    return result;
  } catch (_) {
    providerLiveCache.set('meta_wa_live', null);
    return null;
  }
}

async function fetchLiveAwsSesQuotaCached() {
  const cached = providerLiveCache.get('aws_ses_live');
  if (cached !== undefined) return cached;
  try {
    const sesSender = await MarketingSender.findOne({
      type: 'email',
      email_provider: 'aws_ses',
      status: { $in: ['active', 'connected'] }
    }).sort({ is_default: -1, updated_at: -1 }).lean();

    const accessKeyId = sesSender?.aws_access_key_id || process.env.AWS_ACCESS_KEY_ID;
    let secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY || '';
    if (sesSender?.aws_secret_access_key) {
      try { secretAccessKey = decryptSecret(sesSender.aws_secret_access_key) || sesSender.aws_secret_access_key; } catch (_) {}
    }
    const region = sesSender?.aws_region || process.env.AWS_REGION || 'ap-south-1';

    if (!accessKeyId || !secretAccessKey) {
      providerLiveCache.set('aws_ses_live', null);
      return null;
    }

    let sesQuota = null;
    try {
      const { SESClient, GetSendQuotaCommand } = require('@aws-sdk/client-ses');
      const client = new SESClient({
        region,
        credentials: { accessKeyId, secretAccessKey },
        requestHandler: { requestTimeout: 3000 }
      });
      const out = await client.send(new GetSendQuotaCommand({}));
      sesQuota = {
        max_24h_send: Number(out.Max24HourSend || 0),
        sent_last_24h: Number(out.SentLast24Hours || 0),
        max_send_rate: Number(out.MaxSendRate || 0),
      };
    } catch (_) {
      sesQuota = null;
    }

    providerLiveCache.set('aws_ses_live', sesQuota);
    return sesQuota;
  } catch (_) {
    providerLiveCache.set('aws_ses_live', null);
    return null;
  }
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const getIstDayStartUtc = (date = new Date()) => {
  const istNow = new Date(date.getTime() + IST_OFFSET_MS);
  const istMidnight = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0);
  return new Date(istMidnight - IST_OFFSET_MS);
};

const getIstMonthStartUtc = (date = new Date()) => {
  const istNow = new Date(date.getTime() + IST_OFFSET_MS);
  const istMonthFirst = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1, 0, 0, 0, 0);
  return new Date(istMonthFirst - IST_OFFSET_MS);
};

const formatIstDateKey = (date = new Date()) => {
  const ist = new Date(new Date(date).getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
};

const normalizeCanonicalProvider = (rawProvider = '') => {
  const tok = String(rawProvider || '').trim().toLowerCase();
  if (tok === 'resend') return 'resend';
  if (tok === 'aws_ses' || tok === 'ses') return 'aws_ses';
  if (tok === 'smtp' || tok === 'gmail_smtp' || tok === 'nodemailer') return 'smtp';
  if (tok === 'sender') return 'resend';
  return tok || 'smtp';
};

const resolveSmtpMeta = (smtpHost = '') => {
  const host = String(smtpHost || '').toLowerCase();
  if (host.includes('brevo') || host.includes('sendinblue')) {
    return {
      label: 'Brevo SMTP Relay (Free 300/day)',
      defaultDaily: 300,
      defaultMonthly: 0,
      topupUrl: 'https://app.brevo.com/account/billing',
      pricingUrl: 'https://www.brevo.com/pricing/',
      paidPreview: {
        title: 'Paid Brevo Starter Plan',
        lines: ['5,000+ emails / month', 'No 300/day sending cap', 'Paid transactional + campaign throughput']
      }
    };
  }
  if (host.includes('gmail')) {
    return {
      label: 'Gmail SMTP Relay (500/day Free Limit)',
      defaultDaily: 500,
      defaultMonthly: 0,
      topupUrl: 'https://workspace.google.com/pricing',
      pricingUrl: 'https://workspace.google.com/pricing',
      paidPreview: {
        title: 'Google Workspace Paid Plan',
        lines: ['2,000 emails / day relay limit', 'Custom business domain reputation', 'Higher attachment & API limits']
      }
    };
  }
  if (host.includes('zoho')) {
    return {
      label: 'Zoho Mail SMTP Relay',
      defaultDaily: 250,
      defaultMonthly: 0,
      topupUrl: 'https://mail.zoho.com/biz/upgrade.do',
      pricingUrl: 'https://www.zoho.com/mail/zohomail-pricing.html',
      paidPreview: {
        title: 'Zoho Mail Paid Business Plan',
        lines: ['Up to 1,000+ emails / day', 'Domain-verified higher limits']
      }
    };
  }
  if (host.includes('hostinger')) {
    return {
      label: 'Hostinger SMTP Relay',
      defaultDaily: 500,
      defaultMonthly: 0,
      topupUrl: 'https://hpanel.hostinger.com',
      pricingUrl: 'https://www.hostinger.com/email-hosting',
      paidPreview: {
        title: 'Hostinger Business Email Paid',
        lines: ['1,000+ emails / day per mailbox', 'Higher concurrent SMTP throughput']
      }
    };
  }
  return {
    label: 'Dedicated SMTP Relay',
    defaultDaily: 500,
    defaultMonthly: 0,
    topupUrl: 'https://resend.com/pricing',
    pricingUrl: 'https://resend.com/pricing',
    paidPreview: {
      title: 'Paid Dedicated SMTP Plan',
      lines: ['2,000–50,000+ emails / day', 'No free relay throttle']
    }
  };
};

const PROVIDER_META = {
  resend: {
    key: 'resend',
    name: 'Resend',
    subtitle: 'Primary API Email Dispatcher',
    defaultDaily: 100,
    defaultMonthly: 3000,
    defaultPlanName: 'Resend Free Plan (100/day • 3,000/month)',
    topupUrl: 'https://resend.com/settings/billing',
    pricingUrl: 'https://resend.com/pricing',
    isTestingDefault: false,
    paidPreview: {
      title: 'Resend Pro Paid Plan (Upgrade karne par)',
      lines: ['50,000 emails / month', 'No 100/day daily limit cap', 'Starts around $20/mo on resend.com']
    }
  },
  aws_ses: {
    key: 'aws_ses',
    name: 'AWS SES',
    subtitle: 'Amazon Simple Email Service',
    defaultDaily: 200,
    defaultMonthly: 0,
    defaultPlanName: 'AWS SES Free Sandbox (200/24h)',
    topupUrl: 'https://console.aws.amazon.com/ses/home#/account',
    pricingUrl: 'https://aws.amazon.com/ses/pricing/',
    isTestingDefault: true,
    paidPreview: {
      title: 'AWS SES Production / Paid Access (Upgrade karne par)',
      lines: ['50,000+ emails / day (AWS Production Quota)', 'No 200/24h Sandbox testing restriction', 'Pay-as-you-go (~$0.10 per 1,000 emails)']
    }
  },
  smtp: {
    key: 'smtp',
    name: 'SMTP',
    subtitle: 'Backup / Direct SMTP Relay',
    defaultDaily: 500,
    defaultMonthly: 0,
    defaultPlanName: 'Gmail SMTP Relay (500/day Free Limit)',
    topupUrl: 'https://workspace.google.com/pricing',
    pricingUrl: 'https://workspace.google.com/pricing',
    isTestingDefault: true,
    paidPreview: {
      title: 'Paid Workspace / SMTP Relay (Upgrade karne par)',
      lines: ['2,000 emails / day', 'Dedicated business sending reputation']
    }
  }
};

/**
 * Resolve configured sender profiles dynamically from MarketingSender, EmailProvider, and .env.
 */
async function resolveDynamicProvidersState() {
  const [marketingSenders, emailProviders] = await Promise.all([
    MarketingSender.find({ type: 'email' }).sort({ is_default: -1, updated_at: -1 }).lean().catch(() => []),
    EmailProvider.find({ provider_key: { $in: ['resend', 'aws_ses', 'smtp'] } }).lean().catch(() => [])
  ]);

  const epMap = new Map(emailProviders.map((p) => [p.provider_key, p]));
  const result = {};

  for (const key of ['resend', 'aws_ses', 'smtp']) {
    const matchedSenders = marketingSenders.filter((s) => normalizeCanonicalProvider(s.email_provider) === key);
    const activeSenders = matchedSenders.filter((s) => ['active', 'connected'].includes(String(s.status || '').toLowerCase()));
    const primarySender = activeSenders[0] || matchedSenders[0] || null;
    const epDoc = epMap.get(key) || null;

    let isConfigured = activeSenders.length > 0 || matchedSenders.length > 0;
    let senderEmail = primarySender?.sender_email || epDoc?.credentials?.from_email || '';
    let senderName = primarySender?.sender_name || primarySender?.name || epDoc?.credentials?.from_name || '';
    let replyToEmail = primarySender?.reply_to_email || '';
    let smtpHost = primarySender?.smtp_host || epDoc?.credentials?.host || '';
    let awsRegion = primarySender?.aws_region || epDoc?.credentials?.region || '';

    if (key === 'resend') {
      const envKey = String(process.env.RESEND_API_KEY || '').trim();
      const envFrom = String(process.env.RESEND_FROM_EMAIL || '').trim();
      if (!isConfigured && (envKey || epDoc?.credentials?.api_key)) {
        isConfigured = true;
      }
      if (!senderEmail && envFrom) senderEmail = envFrom;
      if (!senderName) senderName = process.env.RESEND_FROM_NAME || 'SolarKits Marketing';
      if (!replyToEmail) replyToEmail = process.env.RESEND_REPLY_TO || '';
    } else if (key === 'aws_ses') {
      const envAws = Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
      const docAws = Boolean(epDoc?.credentials?.access_key_id && epDoc?.credentials?.secret_access_key);
      if (!isConfigured && (envAws || docAws)) {
        isConfigured = true;
      }
      if (!awsRegion) awsRegion = process.env.AWS_REGION || 'ap-south-1';
      if (!senderEmail && process.env.AWS_SES_FROM_EMAIL) senderEmail = process.env.AWS_SES_FROM_EMAIL;
    } else if (key === 'smtp') {
      const envHost = String(process.env.SMTP_HOST || '').trim();
      const envUser = String(process.env.SMTP_USER || process.env.NODEMAILER_USER || '').trim();
      const docSmtp = Boolean(epDoc?.credentials?.host && epDoc?.credentials?.user);
      if (!isConfigured && ((envHost && envUser) || docSmtp)) {
        isConfigured = true;
      }
      if (!smtpHost && envHost) smtpHost = envHost;
      if (!senderEmail) senderEmail = process.env.FROM_EMAIL || envUser || '';
      if (!senderName) senderName = process.env.FROM_NAME || 'SolarKits SMTP';
    }

    result[key] = {
      key,
      is_configured: isConfigured,
      is_default: Boolean(primarySender?.is_default || epDoc?.is_default),
      status: activeSenders.length > 0 ? 'active' : isConfigured ? (primarySender?.status || 'configured') : 'not_configured',
      sender_email: senderEmail,
      sender_name: senderName,
      reply_to_email: replyToEmail,
      smtp_host: smtpHost,
      aws_region: awsRegion,
      senders: matchedSenders.map((s) => ({
        _id: s._id,
        name: s.name,
        sender_name: s.sender_name,
        sender_email: s.sender_email,
        purpose: s.purpose,
        status: s.status,
        is_default: Boolean(s.is_default),
        last_tested_at: s.last_tested_at || null
      }))
    };
  }

  return result;
}

/**
 * Read ALL genuine non-simulated email dispatches from BOTH MarketingDeliveryLog and EmailLog.
 */
async function loadRealDeliveryLogs() {
  let LeadCampaignRecipient = null;
  let LeadCampaign = null;
  try {
    ({ LeadCampaignRecipient, LeadCampaign } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema'));
  } catch (_) {}

  const [mktLogs, coreLogs, leadEmailRecs, allSenders, allCampaigns, allLeadCampaigns] = await Promise.all([
    MarketingDeliveryLog.find({
      channel: 'email',
      simulated: { $ne: true },
      status: { $ne: 'skipped_unsubscribed' }
    })
      .sort({ dispatched_at: -1, created_at: -1 })
      .limit(1000)
      .lean()
      .catch(() => []),
    EmailLog.find({
      message_id: { $not: /^sim-/i }
    })
      .sort({ created_at: -1 })
      .limit(1000)
      .lean()
      .catch(() => []),
    LeadCampaignRecipient
      ? LeadCampaignRecipient.find({
          channel: { $in: ['email', 'both'] },
          status: { $ne: 'queued' }
        })
          .sort({ sent_at: -1, created_at: -1 })
          .limit(500)
          .select('_id campaign_id email contact_person company_name status error_message sent_at created_at')
          .lean()
          .catch(() => [])
      : [],
    MarketingSender.find({ type: 'email' })
      .select('_id name sender_name sender_email email_provider')
      .lean()
      .catch(() => []),
    MarketingCampaign
      ? MarketingCampaign.find({}).select('_id panel campaign_name').lean().catch(() => [])
      : [],
    LeadCampaign
      ? LeadCampaign.find({ deleted_at: null }).select('_id campaign_name subject').lean().catch(() => [])
      : []
  ]);

  const senderById = new Map(allSenders.map((s) => [String(s._id), s]));
  const campaignPanelMap = new Map((allCampaigns || []).map((c) => [String(c._id), c.panel || 'epc_marketing']));
  const leadCampMap = new Map((allLeadCampaigns || []).map((c) => [String(c._id), c]));

  const normalizedMkt = mktLogs.map((l) => {
    const senderDoc = l.sender_id ? senderById.get(String(l.sender_id)) : null;
    const providerKey = normalizeCanonicalProvider(l.provider || senderDoc?.email_provider || 'resend');
    const rawStatus = String(l.status || '').toLowerCase();
    const status = rawStatus === 'sent' ? 'delivered' : rawStatus || 'queued';
    return {
      _id: String(l._id),
      source: 'marketing_delivery_log',
      recipient: l.recipient_email || '-',
      recipient_name: l.recipient_name || '',
      subject: l.subject_or_template || 'Marketing Dispatch',
      provider: providerKey,
      panel: l.campaign_id ? (campaignPanelMap.get(String(l.campaign_id)) || 'epc_marketing') : 'epc_marketing',
      from_email: senderDoc?.sender_email || (providerKey === 'resend' ? process.env.RESEND_FROM_EMAIL || 'marketing@solarkits.in' : ''),
      from_name: senderDoc?.sender_name || senderDoc?.name || '',
      purpose: l.source_type === 'campaign' ? 'marketing' : l.source_type || 'marketing',
      status,
      raw_status: rawStatus,
      message_id: l.message_id || '',
      error_message: l.error_message || null,
      created_at: l.dispatched_at || l.created_at
    };
  });

  const normalizedCore = coreLogs.map((l) => {
    const providerKey = normalizeCanonicalProvider(l.provider);
    return {
      _id: String(l._id),
      source: 'email_log',
      recipient: l.recipient || '-',
      recipient_name: l.recipient_name || '',
      subject: l.subject || '',
      provider: providerKey,
      panel: l.panel || '',
      from_email:
        l.payload_metadata?.from_email ||
        (providerKey === 'resend'
          ? process.env.RESEND_FROM_EMAIL || ''
          : providerKey === 'smtp'
          ? process.env.FROM_EMAIL || process.env.SMTP_USER || ''
          : process.env.AWS_SES_FROM_EMAIL || ''),
      from_name: l.payload_metadata?.from_name || '',
      purpose: l.purpose || 'transactional',
      status: l.status || 'queued',
      raw_status: l.status || 'queued',
      message_id: l.message_id || '',
      error_message: l.error_message || null,
      is_resend_eligible: l.is_resend_eligible,
      is_locked_bounce: l.is_locked_bounce,
      created_at: l.created_at
    };
  });

  const normalizedLeadEmails = (leadEmailRecs || []).map((l) => {
    const rawStatus = String(l.status || '').toLowerCase();
    const status = ['sent', 'delivered', 'opened', 'clicked', 'converted'].includes(rawStatus) ? 'delivered' : rawStatus || 'queued';
    const camp = l.campaign_id ? leadCampMap.get(String(l.campaign_id)) : null;
    return {
      _id: `lm_${String(l._id)}`,
      source: 'lead_campaign_recipient',
      recipient: l.email || '-',
      recipient_name: l.contact_person || l.company_name || '',
      subject: camp?.subject || camp?.campaign_name || 'Lead Marketing Email',
      provider: 'resend',
      panel: 'lead_marketing',
      from_email: process.env.RESEND_FROM_EMAIL || 'marketing@solarkits.in',
      from_name: 'Lead Marketing',
      purpose: 'lead_marketing',
      status,
      raw_status: rawStatus,
      message_id: '',
      error_message: l.error_message || null,
      created_at: l.sent_at || l.created_at
    };
  });

  return [...normalizedMkt, ...normalizedCore, ...normalizedLeadEmails].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

async function loadWhatsAppAndCampaignTelemetry() {
  let LeadCampaignRecipient = null;
  let LeadCampaign = null;
  try {
    ({ LeadCampaignRecipient, LeadCampaign } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema'));
  } catch (_) {}

  const [waMktLogs, waLeadLogs, waSenders, mktCampaigns, leadCampaigns] = await Promise.all([
    MarketingDeliveryLog.find({
      channel: 'whatsapp',
      simulated: { $ne: true },
      status: { $ne: 'skipped_unsubscribed' }
    })
      .sort({ dispatched_at: -1, created_at: -1 })
      .limit(500)
      .lean()
      .catch(() => []),
    LeadCampaignRecipient
      ? LeadCampaignRecipient.find({
          channel: { $in: ['whatsapp', 'both'] },
          status: { $ne: 'queued' }
        })
          .sort({ sent_at: -1, created_at: -1 })
          .limit(500)
          .select('_id campaign_id phone contact_person company_name status error_message sent_at created_at')
          .lean()
          .catch(() => [])
      : [],
    MarketingSender.find({ type: 'whatsapp' })
      .select('_id sender_name wa_phone_number')
      .lean()
      .catch(() => []),
    MarketingCampaign
      ? MarketingCampaign.find({})
          .sort({ updated_at: -1, created_at: -1 })
          .limit(15)
          .select('campaign_name campaign_code campaign_type panel status total_recipients metrics updated_at created_at')
          .lean()
          .catch(() => [])
      : [],
    LeadCampaign
      ? LeadCampaign.find({ deleted_at: null })
          .sort({ updated_at: -1, created_at: -1 })
          .limit(15)
          .select('campaign_name campaign_code channel status total_target_leads sent_count delivered_count failed_count unique_opens_count unique_clicks_count conversions_count updated_at created_at')
          .lean()
          .catch(() => [])
      : []
  ]);

  const waSenderMap = new Map(waSenders.map((s) => [String(s._id), s]));
  const mktCampNameMap = new Map(mktCampaigns.map((c) => [String(c._id), c.campaign_name]));
  const leadCampNameMap = new Map(leadCampaigns.map((c) => [String(c._id), c.campaign_name]));

  const normMktWa = waMktLogs.map((l) => {
    const sDoc = l.sender_id ? waSenderMap.get(String(l.sender_id)) : null;
    const rawStatus = String(l.status || '').toLowerCase();
    const status = ['sent', 'delivered', 'read', 'opened', 'clicked'].includes(rawStatus) ? 'delivered' : rawStatus || 'queued';
    const campName = l.campaign_id ? mktCampNameMap.get(String(l.campaign_id)) : '';
    return {
      _id: String(l._id),
      channel: 'whatsapp',
      recipient: l.recipient_phone || l.recipient_name || '-',
      recipient_name: l.recipient_name || '',
      template: l.subject_or_template || campName || 'WhatsApp Message',
      subject: l.subject_or_template || campName || 'WhatsApp Message',
      campaign_name: campName || '',
      from_sender: sDoc?.wa_phone_number || sDoc?.sender_name || 'Meta WhatsApp',
      from_email: sDoc?.wa_phone_number || sDoc?.sender_name || 'Meta WhatsApp',
      provider: 'meta_whatsapp',
      purpose: l.source_type || 'marketing',
      status,
      raw_status: rawStatus,
      attempts_count: l.attempt || 1,
      message_id: l.message_id || l.wa_message_id || '',
      error_message: l.error_message || null,
      created_at: l.dispatched_at || l.created_at
    };
  });

  const normLeadWa = (waLeadLogs || []).map((l) => {
    const rawStatus = String(l.status || '').toLowerCase();
    const status = ['sent', 'delivered', 'read', 'opened', 'clicked', 'converted'].includes(rawStatus) ? 'delivered' : rawStatus || 'queued';
    const campName = l.campaign_id ? leadCampNameMap.get(String(l.campaign_id)) : '';
    return {
      _id: `lm_wa_${String(l._id)}`,
      channel: 'whatsapp',
      recipient: l.phone || l.contact_person || '-',
      recipient_name: l.contact_person || l.company_name || '',
      template: campName || 'Lead WhatsApp',
      subject: campName || 'Lead WhatsApp',
      campaign_name: campName || '',
      from_sender: 'Meta WhatsApp (Lead)',
      from_email: 'Meta WhatsApp (Lead)',
      provider: 'meta_whatsapp',
      purpose: 'lead_marketing',
      status,
      raw_status: rawStatus,
      attempts_count: 1,
      message_id: '',
      error_message: l.error_message || null,
      created_at: l.sent_at || l.created_at
    };
  });

  const waLogs = [...normMktWa, ...normLeadWa].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  const campaignSummary = [
    ...mktCampaigns.map((c) => ({
      _id: String(c._id),
      campaign_name: c.campaign_name,
      campaign_code: c.campaign_code,
      panel: c.panel || 'epc_marketing',
      channel: c.campaign_type || 'both',
      status: c.status,
      total_recipients: c.total_recipients || 0,
      sent: c.metrics?.total_sent || 0,
      delivered: c.metrics?.delivered || 0,
      failed: c.metrics?.failed || 0,
      opened: c.metrics?.opened || 0,
      clicked: c.metrics?.clicked || 0,
      converted: c.metrics?.converted || 0,
      updated_at: c.updated_at || c.created_at
    })),
    ...leadCampaigns.map((c) => ({
      _id: String(c._id),
      campaign_name: c.campaign_name,
      campaign_code: c.campaign_code,
      panel: 'lead_marketing',
      channel: c.channel || 'email',
      status: c.status,
      total_recipients: c.total_target_leads || 0,
      sent: c.sent_count || 0,
      delivered: c.delivered_count || 0,
      failed: c.failed_count || 0,
      opened: c.unique_opens_count || 0,
      clicked: c.unique_clicks_count || 0,
      converted: c.conversions_count || 0,
      updated_at: c.updated_at || c.created_at
    }))
  ]
    .sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime())
    .slice(0, 15);

  return { waLogs, campaignSummary };
}

/**
 * Build live quota + usage cards for Resend, AWS SES, and SMTP.
 */
const providerCardsInFlight = new Map();

function invalidateProviderCardsCache() {
  try {
    const keys = providerLiveCache.keys().filter((k) => k.startsWith('cards:'));
    if (keys.length > 0) providerLiveCache.del(keys);
  } catch (_) {}
}

async function buildUnifiedProviderCards(panelFilter = '', { forceRefresh = false } = {}) {
  const cacheKey = `cards:${panelFilter || 'all'}`;
  if (!forceRefresh) {
    const cached = providerLiveCache.get(cacheKey);
    if (cached !== undefined) return cached;
    if (providerCardsInFlight.has(cacheKey)) return providerCardsInFlight.get(cacheKey);
  }

  const work = (async () => {
  await seedInitialDataIfEmpty();

  const [quotaDocs, providerStates, logs, liveWaInfo, liveSesQuota] = await Promise.all([
    EmailQuota.find({ provider: { $in: ['resend', 'aws_ses', 'smtp'] } }).lean(),
    resolveDynamicProvidersState(),
    loadRealDeliveryLogs(),
    !panelFilter ? fetchLiveMetaWhatsAppInfoCached() : Promise.resolve(null),
    fetchLiveAwsSesQuotaCached(),
  ]);

  const quotaMap = new Map(quotaDocs.map((q) => [q.provider, q]));
  const todayStart = getIstDayStartUtc(new Date());
  const monthStart = getIstMonthStartUtc(new Date());

  const cards = ['resend', 'aws_ses', 'smtp'].map((key) => {
    const meta = PROVIDER_META[key];
    const pState = providerStates[key] || { is_configured: false, senders: [] };
    const qDoc = quotaMap.get(key) || {};
    const smtpMeta = key === 'smtp' ? resolveSmtpMeta(pState.smtp_host) : null;

    const pLogs = logs.filter((l) => l.provider === key);
    const todayLogs = pLogs.filter((l) => l.created_at && new Date(l.created_at) >= todayStart);
    const monthLogs = pLogs.filter((l) => l.created_at && new Date(l.created_at) >= monthStart);

    const countStats = (arr) => {
      const delivered = arr.filter((x) => ['delivered', 'sent', 'accepted'].includes(x.status)).length;
      const failed = arr.filter((x) => x.status === 'failed').length;
      const bounced = arr.filter((x) => x.status === 'bounced').length;
      return {
        used: delivered,
        delivered,
        failed,
        bounced,
        attempts: arr.length
      };
    };

    const todayStats = countStats(todayLogs);
    const monthStats = countStats(monthLogs);
    const allTimeStats = countStats(pLogs);

    const buildPanelStats = (panelKey) => {
      const pMonth = countStats(monthLogs.filter((l) => l.panel === panelKey));
      const pToday = countStats(todayLogs.filter((l) => l.panel === panelKey));
      const pAll = countStats(pLogs.filter((l) => l.panel === panelKey));
      const cfgAlloc = qDoc.panel_allocations?.[panelKey] || {};
      const allocated = Number(cfgAlloc.allocated_limit || 0);
      const used = Math.max(pMonth.used, Number(cfgAlloc.used_count || 0));
      const remaining = Math.max(0, allocated - used);
      return {
        panel: panelKey,
        allocated_limit: allocated,
        used_count: used,
        today_used: pToday.used,
        failed: pMonth.failed,
        all_time_sent: pAll.used,
        remaining_count: remaining,
        usage_pct: allocated > 0 ? Math.min(100, Math.round((used / allocated) * 100)) : 0,
        is_exhausted: Boolean(qDoc.is_panel_split_enabled && remaining <= 0)
      };
    };

    const panelBreakdown = {
      lead_marketing: buildPanelStats('lead_marketing'),
      epc_marketing: buildPanelStats('epc_marketing')
    };
    const isPanelSplitEnabled = Boolean(qDoc.is_panel_split_enabled);
    const activePanelStats =
      panelFilter && ['lead_marketing', 'epc_marketing'].includes(panelFilter)
        ? panelBreakdown[panelFilter]
        : null;

    const liveResendDaily = key === 'resend' && latestResendHeaders?.daily_used !== null && latestResendHeaders?.daily_used !== undefined
      ? latestResendHeaders.daily_used
      : null;
    const liveResendMonthly = key === 'resend' && latestResendHeaders?.monthly_used !== null && latestResendHeaders?.monthly_used !== undefined
      ? latestResendHeaders.monthly_used
      : null;

    const explicitPaid = qDoc.plan_tier === 'paid';
    const dailyLimitRaw = Number(
      key === 'aws_ses' && liveSesQuota?.max_24h_send > 0
        ? liveSesQuota.max_24h_send
        : qDoc.daily_limit !== undefined
        ? qDoc.daily_limit
        : smtpMeta
        ? smtpMeta.defaultDaily
        : meta.defaultDaily
    );
    const monthlyLimitRaw = Number(
      qDoc.monthly_limit !== undefined
        ? qDoc.monthly_limit
        : smtpMeta
        ? smtpMeta.defaultMonthly
        : meta.defaultMonthly
    );

    const inferredPaid =
      explicitPaid ||
      (key === 'resend' && (monthlyLimitRaw > 3000 || (latestResendHeaders && !latestResendHeaders.has_daily_cap_header))) ||
      (key === 'aws_ses' && dailyLimitRaw > 200) ||
      (key === 'smtp' && dailyLimitRaw > 500);
    const planTier = inferredPaid ? 'paid' : 'free';

    const dailyLimit = dailyLimitRaw;
    const hasDailyCap = key === 'resend' && planTier === 'paid' && dailyLimit <= 0 ? false : true;
    const hasMonthlyCap = monthlyLimitRaw > 0;
    const monthlyLimit = monthlyLimitRaw;

    const effectiveTodayUsed = key === 'aws_ses' && liveSesQuota?.sent_last_24h !== undefined
      ? Math.max(todayStats.used, Math.round(liveSesQuota.sent_last_24h))
      : liveResendDaily !== null
      ? Math.max(todayStats.used, liveResendDaily)
      : todayStats.used;
    const effectiveMonthUsed = liveResendMonthly !== null
      ? Math.max(monthStats.used, liveResendMonthly)
      : monthStats.used;

    const dailyRemaining = hasDailyCap && dailyLimit > 0 ? Math.max(0, dailyLimit - effectiveTodayUsed) : 0;
    const monthlyRemaining = hasMonthlyCap ? Math.max(0, monthlyLimit - effectiveMonthUsed) : 0;

    const dailyPct = hasDailyCap && dailyLimit > 0 ? Math.min(100, Math.round((effectiveTodayUsed / dailyLimit) * 100)) : 0;
    const monthlyPct = hasMonthlyCap && monthlyLimit > 0 ? Math.min(100, Math.round((effectiveMonthUsed / monthlyLimit) * 100)) : 0;

    const resetPeriod = qDoc.reset_period || (key === 'resend' ? 'monthly' : 'rolling_24h');
    const primaryLimit = resetPeriod === 'rolling_24h' || !hasMonthlyCap ? dailyLimit : monthlyLimit;
    const primaryUsed = resetPeriod === 'rolling_24h' || !hasMonthlyCap ? todayStats.used : monthStats.used;
    const primaryRemaining = resetPeriod === 'rolling_24h' || !hasMonthlyCap ? dailyRemaining : monthlyRemaining;
    const threshold = Number(qDoc.low_quota_threshold || (key === 'resend' ? 20 : 40));

    const isDailyExhausted = hasDailyCap && dailyLimit >= 0 && dailyRemaining <= 0;
    const isMonthlyExhausted = hasMonthlyCap && monthlyRemaining <= 0;
    const isExhausted = isDailyExhausted || isMonthlyExhausted;
    const isLow =
      isExhausted ||
      (hasDailyCap && dailyLimit > 0 && dailyRemaining <= Math.min(threshold, Math.ceil(dailyLimit * 0.2))) ||
      (hasMonthlyCap && monthlyLimit > 0 && monthlyRemaining <= Math.min(threshold * 5, Math.ceil(monthlyLimit * 0.15)));

    const topupUrl = qDoc.topup_url || smtpMeta?.topupUrl || meta.topupUrl;
    const pricingUrl = qDoc.pricing_url || smtpMeta?.pricingUrl || meta.pricingUrl;
    const isPrimaryActive = Boolean(pState.is_default && pState.is_configured);

    return {
      provider: key,
      provider_name: meta.name,
      subtitle: meta.subtitle,
      plan_tier: planTier,
      plan_name: qDoc.plan_name || smtpMeta?.label || meta.defaultPlanName,
      is_configured: pState.is_configured,
      is_default: pState.is_default,
      is_primary_active: isPrimaryActive,
      is_testing_mode: Boolean(qDoc.is_testing_mode ?? (planTier === 'free' ? meta.isTestingDefault : false)),
      status: pState.status,
      sender_email: pState.sender_email || '',
      sender_name: pState.sender_name || '',
      reply_to_email: pState.reply_to_email || '',
      smtp_host: pState.smtp_host || '',
      aws_region: pState.aws_region || '',
      senders: pState.senders || [],
      reset_period: resetPeriod,
      low_quota_threshold: threshold,
      has_daily_cap: hasDailyCap,
      has_monthly_cap: hasMonthlyCap,
      paid_plan_preview: smtpMeta?.paidPreview || meta.paidPreview || null,

      // Explicit Day-wise + Month-wise Breakdown (Resend Free Plan 100/day & 3000/mo, AWS Free Sandbox 200/24h, SMTP Backup)
      daily: (() => {
        const dUsed = activePanelStats ? activePanelStats.today_used : todayStats.used;
        const dRem = !hasDailyCap
          ? (isPanelSplitEnabled && activePanelStats ? activePanelStats.remaining_count : monthlyRemaining)
          : dailyLimit > 0
          ? Math.max(0, dailyLimit - dUsed)
          : 0;
        const dPct = hasDailyCap && dailyLimit > 0 ? Math.min(100, Math.round((dUsed / dailyLimit) * 100)) : 0;
        return {
          limit: dailyLimit,
          used: dUsed,
          failed: activePanelStats ? activePanelStats.failed : todayStats.failed,
          remaining: dRem,
          usage_pct: dPct
        };
      })(),
      monthly: {
        limit: isPanelSplitEnabled && activePanelStats ? activePanelStats.allocated_limit : monthlyLimit,
        used: activePanelStats ? activePanelStats.used_count : monthStats.used,
        failed: activePanelStats ? activePanelStats.failed : monthStats.failed,
        remaining: isPanelSplitEnabled && activePanelStats ? activePanelStats.remaining_count : monthlyRemaining,
        usage_pct: isPanelSplitEnabled && activePanelStats ? activePanelStats.usage_pct : monthlyPct
      },
      all_time: {
        sent: activePanelStats ? activePanelStats.all_time_sent : allTimeStats.used,
        failed: allTimeStats.failed,
        bounced: allTimeStats.bounced,
        attempts: allTimeStats.attempts,
        delivery_rate_pct:
          allTimeStats.attempts > 0 ? Number(((allTimeStats.delivered / allTimeStats.attempts) * 100).toFixed(1)) : 100
      },

      // Panel-wise quota allocation & analytics
      is_panel_split_enabled: isPanelSplitEnabled,
      active_panel_filter: panelFilter || '',
      panel_allocations: panelBreakdown,
      global_monthly_limit: monthlyLimit,
      global_monthly_used: monthStats.used,
      global_monthly_remaining: monthlyRemaining,

      // Backward-compatible summary fields for existing cards
      allocated_limit: isPanelSplitEnabled && activePanelStats ? activePanelStats.allocated_limit : primaryLimit,
      used_count: isPanelSplitEnabled && activePanelStats ? activePanelStats.used_count : primaryUsed,
      remaining_count: isPanelSplitEnabled && activePanelStats ? activePanelStats.remaining_count : primaryRemaining,
      usage_percentage:
        isPanelSplitEnabled && activePanelStats
          ? activePanelStats.usage_pct
          : primaryLimit > 0
            ? Math.min(100, Math.round((primaryUsed / primaryLimit) * 100))
            : 0,

      is_daily_exhausted: isDailyExhausted,
      is_monthly_exhausted: isPanelSplitEnabled && activePanelStats ? activePanelStats.is_exhausted : isMonthlyExhausted,
      is_exhausted: isPanelSplitEnabled && activePanelStats ? activePanelStats.is_exhausted : isExhausted,
      is_low: isLow,
      topup_url: topupUrl,
      pricing_url: pricingUrl,
      topup_label:
        key === 'resend'
          ? 'Top Up / Upgrade Resend Plan'
          : key === 'aws_ses'
          ? 'AWS SES Console / Request Limit Increase'
          : 'Upgrade SMTP Provider Plan',
      last_synced_at: new Date()
    };
  });

  const activeCard =
    cards.find((c) => c.is_default && c.is_configured) ||
    cards.find((c) => c.status === 'active' && c.is_configured) ||
    cards.find((c) => c.provider === 'resend' && c.is_configured) ||
    cards.find((c) => c.is_configured) ||
    cards[0];

  const finalCards = cards.map((c) => ({
    ...c,
    is_primary_active: Boolean(activeCard && c.provider === activeCard.provider)
  }));

  if (!panelFilter) {
    try {
      const { MarketingPlatformConfig } = require('../../marketing/models');
      const cfg = await MarketingPlatformConfig.findOne({ config_key: 'global' }).lean().catch(() => null);
      const wq = cfg?.wa_quota || {};
      const epcWaUsed = await MarketingDeliveryLog.countDocuments({
        channel: 'whatsapp',
        status: { $in: ['sent', 'delivered', 'opened', 'clicked'] },
        dispatched_at: { $gte: monthStart }
      }).catch(() => 0);
      let leadWaUsed = 0;
      try {
        const { LeadCampaignRecipient } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema');
        leadWaUsed = await LeadCampaignRecipient.countDocuments({
          channel: 'whatsapp',
          status: { $in: ['sent', 'delivered', 'clicked', 'converted'] },
          sent_at: { $gte: monthStart }
        }).catch(() => 0);
      } catch (_) {}

      const waMonthlyUsed = epcWaUsed + leadWaUsed;
      const waMonthlyLimit = Number(wq.allocated_limit || wq.monthly_limit || 0);
      const waDailyLimit = Number(wq.daily_limit || 0);
      const waRemaining = waMonthlyLimit > 0 ? Math.max(0, waMonthlyLimit - waMonthlyUsed) : 0;
      const waPct = waMonthlyLimit > 0 ? Math.min(100, Math.round((waMonthlyUsed / waMonthlyLimit) * 100)) : 0;
      const waExhausted = waMonthlyLimit > 0 && waRemaining <= 0;
      const waLow = waMonthlyLimit > 0 && waRemaining <= Number(wq.low_quota_threshold || 100);

      finalCards.push({
        provider: 'meta_whatsapp',
        provider_name: 'Meta WhatsApp Cloud API',
        is_whatsapp: true,
        plan_tier: 'paid',
        plan_name: liveWaInfo?.messaging_limit_tier
          ? `Meta Tier: ${liveWaInfo.messaging_limit_tier}`
          : (wq.plan_name || 'Meta WhatsApp Cloud API'),
        is_configured: Boolean(liveWaInfo?.is_configured),
        is_default: true,
        is_primary_active: Boolean(liveWaInfo?.is_configured),
        sender_email: liveWaInfo?.display_phone_number || liveWaInfo?.phone_number_id || '',
        waba_id: liveWaInfo?.waba_id || '',
        phone_number_id: liveWaInfo?.phone_number_id || '',
        quality_rating: liveWaInfo?.quality_rating || '',
        messaging_limit_tier: liveWaInfo?.messaging_limit_tier || '',
        has_daily_cap: waDailyLimit > 0,
        has_monthly_cap: waMonthlyLimit > 0,
        daily: { limit: waDailyLimit, used: 0, failed: 0, remaining: waDailyLimit, usage_pct: 0 },
        monthly: { limit: waMonthlyLimit, used: waMonthlyUsed, failed: 0, remaining: waRemaining, usage_pct: waPct },
        all_time: { sent: waMonthlyUsed, failed: 0, bounced: 0, attempts: waMonthlyUsed, delivery_rate_pct: 100 },
        panel_allocations: {
          epc_marketing: { used_count: epcWaUsed, allocated_limit: Number(wq.panel_allocations?.epc_marketing?.allocated_limit || 0) },
          lead_marketing: { used_count: leadWaUsed, allocated_limit: Number(wq.panel_allocations?.lead_marketing?.allocated_limit || 0) }
        },
        is_exhausted: waExhausted,
        is_low: waLow,
        topup_url: (wq.topup_url && !/example\.com/i.test(wq.topup_url)) ? wq.topup_url : 'https://business.facebook.com/billing_hub/accounts',
        topup_label: 'Meta Billing / Recharge Credits',
        last_synced_at: liveWaInfo?.synced_at || new Date()
      });
    } catch (_) {}
  }

  providerLiveCache.set(cacheKey, finalCards, 30);
  return finalCards;
  })().finally(() => {
    providerCardsInFlight.delete(cacheKey);
  });
  providerCardsInFlight.set(cacheKey, work);
  return work;
}

/**
 * Full Email Management Dashboard Overview (zero fake/seeded metrics).
 */
async function getUnifiedDashboardOverview() {
  const [providerCards, logs, payments, waAndCamp] = await Promise.all([
    buildUnifiedProviderCards(),
    loadRealDeliveryLogs(),
    EmailPayment.find().sort({ created_at: -1 }).lean(),
    loadWhatsAppAndCampaignTelemetry()
  ]);

  const waLogs = waAndCamp?.waLogs || [];
  const campaignSummary = waAndCamp?.campaignSummary || [];

  const todayStart = getIstDayStartUtc(new Date());
  const todayLogs = logs.filter((l) => l.created_at && new Date(l.created_at) >= todayStart);

  const sentToday = todayLogs.length;
  const deliveredToday = todayLogs.filter((l) => l.status === 'delivered' || l.status === 'accepted').length;
  const failedToday = todayLogs.filter((l) => l.status === 'failed').length;
  const bouncedToday = todayLogs.filter((l) => l.status === 'bounced').length;

  const totalAttempts = logs.length;
  const totalDelivered = logs.filter((l) => l.status === 'delivered' || l.status === 'accepted').length;
  const totalFailed = logs.filter((l) => l.status === 'failed').length;
  const totalBounced = logs.filter((l) => l.status === 'bounced').length;

  const deliveryRate = totalAttempts > 0 ? Number(((totalDelivered / totalAttempts) * 100).toFixed(1)) : 100;
  const bounceRate = totalAttempts > 0 ? Number(((totalBounced / totalAttempts) * 100).toFixed(1)) : 0;

  const waTodayLogs = waLogs.filter((l) => l.created_at && new Date(l.created_at) >= todayStart);
  const waSentToday = waTodayLogs.length;
  const waDeliveredToday = waTodayLogs.filter((l) => l.status === 'delivered').length;
  const waFailedToday = waTodayLogs.filter((l) => l.status === 'failed').length;
  const waTotalAttempts = waLogs.length;
  const waTotalDelivered = waLogs.filter((l) => l.status === 'delivered').length;
  const waTotalFailed = waLogs.filter((l) => l.status === 'failed').length;
  const waDeliveryRate = waTotalAttempts > 0 ? Number(((waTotalDelivered / waTotalAttempts) * 100).toFixed(1)) : 100;

  // Show ONLY the active primary marketing dispatcher quota in top summary (never mix inactive/backup Gmail SMTP caps like 500 -> 600)
  const activePrimaryCard =
    providerCards.find((c) => c.is_default && c.is_configured) ||
    providerCards.find((c) => c.status === 'active' && c.is_configured) ||
    providerCards.find((c) => c.provider === 'resend' && c.is_configured) ||
    providerCards.find((c) => c.is_configured) ||
    providerCards[0];

  const totalDailyAllocated = activePrimaryCard ? activePrimaryCard.daily.limit : 0;
  const totalDailyUsed = activePrimaryCard ? activePrimaryCard.daily.used : 0;
  const totalDailyRemaining = activePrimaryCard ? activePrimaryCard.daily.remaining : 0;

  const totalMonthlyAllocated = activePrimaryCard ? (activePrimaryCard.has_monthly_cap ? activePrimaryCard.monthly.limit : activePrimaryCard.daily.limit) : 0;
  const totalMonthlyUsed = activePrimaryCard ? (activePrimaryCard.has_monthly_cap ? activePrimaryCard.monthly.used : activePrimaryCard.daily.used) : 0;
  const totalMonthlyRemaining = activePrimaryCard ? (activePrimaryCard.has_monthly_cap ? activePrimaryCard.monthly.remaining : activePrimaryCard.daily.remaining) : 0;

  let totalInvoiced = 0;
  let totalPaid = 0;
  let totalPending = 0;
  payments.forEach((p) => {
    totalInvoiced += p.amount_invoiced || 0;
    totalPaid += p.amount_paid || 0;
    totalPending += p.amount_pending || 0;
  });

  // 14-day live trends
  const trendsMap = {};
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const dk = formatIstDateKey(d);
    trendsMap[dk] = { date: dk, sent: 0, delivered: 0, failed: 0, bounced: 0 };
  }
  logs.forEach((l) => {
    if (!l.created_at) return;
    const dk = formatIstDateKey(l.created_at);
    if (trendsMap[dk]) {
      trendsMap[dk].sent += 1;
      if (l.status === 'delivered' || l.status === 'accepted') trendsMap[dk].delivered += 1;
      else if (l.status === 'failed') trendsMap[dk].failed += 1;
      else if (l.status === 'bounced') trendsMap[dk].bounced += 1;
    }
  });

  return {
    kpis: {
      today: {
        sent: sentToday,
        delivered: deliveredToday,
        failed: failedToday,
        bounced: bouncedToday
      },
      all_time: {
        total_sent: totalAttempts,
        delivered: totalDelivered,
        failed: totalFailed,
        bounced: totalBounced,
        delivery_rate_pct: deliveryRate,
        bounce_rate_pct: bounceRate
      },
      quota: {
        allocated: totalMonthlyAllocated,
        used: totalMonthlyUsed,
        remaining: totalMonthlyRemaining,
        usage_pct: totalMonthlyAllocated > 0 ? Math.min(100, Math.round((totalMonthlyUsed / totalMonthlyAllocated) * 100)) : 0,
        daily: {
          allocated: totalDailyAllocated,
          used: totalDailyUsed,
          remaining: totalDailyRemaining,
          usage_pct: totalDailyAllocated > 0 ? Math.min(100, Math.round((totalDailyUsed / totalDailyAllocated) * 100)) : 0
        }
      },
      financials: {
        invoiced: totalInvoiced,
        paid: totalPaid,
        pending: totalPending,
        currency: 'INR'
      }
    },
    active_provider: activePrimaryCard || null,
    provider_cards: providerCards,
    trends: Object.values(trendsMap),
    whatsapp_kpis: {
      today: { sent: waSentToday, delivered: waDeliveredToday, failed: waFailedToday },
      all_time: { total_sent: waTotalAttempts, delivered: waTotalDelivered, failed: waTotalFailed, delivery_rate_pct: waDeliveryRate }
    },
    campaign_summary: campaignSummary,
    recent_whatsapp: waLogs.slice(0, 20),
    recent_activity: logs.slice(0, 20)
  };
}

/**
 * Filterable unified logs list.
 */
async function getUnifiedLogs({
  page = 1,
  limit = 15,
  search = '',
  provider = 'all',
  status = 'all',
  purpose = 'all',
  channel = 'email',
  startDate = '',
  endDate = ''
} = {}) {
  let logs = [];
  if (String(channel).toLowerCase() === 'whatsapp') {
    const waData = await loadWhatsAppAndCampaignTelemetry();
    logs = waData.waLogs || [];
  } else {
    logs = await loadRealDeliveryLogs();
  }

  if (search) {
    const q = search.trim().toLowerCase();
    logs = logs.filter(
      (l) =>
        String(l.recipient || '').toLowerCase().includes(q) ||
        String(l.recipient_name || '').toLowerCase().includes(q) ||
        String(l.subject || l.template || '').toLowerCase().includes(q) ||
        String(l.from_email || l.from_sender || '').toLowerCase().includes(q) ||
        String(l.message_id || '').toLowerCase().includes(q)
    );
  }

  if (provider && provider !== 'all' && String(channel).toLowerCase() !== 'whatsapp') {
    const pNorm = normalizeCanonicalProvider(provider);
    logs = logs.filter((l) => l.provider === pNorm);
  }

  if (status && status !== 'all') {
    const sNorm = String(status).toLowerCase();
    logs = logs.filter((l) => l.status === sNorm || l.raw_status === sNorm);
  }

  if (purpose && purpose !== 'all') {
    const puNorm = String(purpose).toLowerCase();
    logs = logs.filter((l) => String(l.purpose || '').toLowerCase() === puNorm);
  }

  if (startDate || endDate) {
    const sTime = startDate ? new Date(startDate).getTime() : null;
    const eDate = endDate ? new Date(endDate) : null;
    if (eDate) eDate.setHours(23, 59, 59, 999);
    const eTime = eDate ? eDate.getTime() : null;
    logs = logs.filter((l) => {
      const t = l.created_at ? new Date(l.created_at).getTime() : 0;
      if (sTime && t < sTime) return false;
      if (eTime && t > eTime) return false;
      return true;
    });
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 15));
  const total = logs.length;
  const pages = Math.ceil(total / limitNum) || 1;
  const slice = logs.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  return {
    logs: slice,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages
    }
  };
}

/**
 * Unified 30-day & per-provider deliverability analytics.
 */
async function getUnifiedDeliverabilityAnalytics() {
  const [overview, logs] = await Promise.all([getUnifiedDashboardOverview(), loadRealDeliveryLogs()]);

  const trendsMap = {};
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const dk = formatIstDateKey(d);
    trendsMap[dk] = { date: dk, sent: 0, delivered: 0, failed: 0, bounced: 0 };
  }
  logs.forEach((l) => {
    if (!l.created_at) return;
    const dk = formatIstDateKey(l.created_at);
    if (trendsMap[dk]) {
      trendsMap[dk].sent += 1;
      if (l.status === 'delivered' || l.status === 'accepted') trendsMap[dk].delivered += 1;
      else if (l.status === 'failed') trendsMap[dk].failed += 1;
      else if (l.status === 'bounced') trendsMap[dk].bounced += 1;
    }
  });

  const providers = ['resend', 'aws_ses', 'smtp'].map((p) => {
    const sub = logs.filter((l) => l.provider === p);
    const sent = sub.length;
    const delivered = sub.filter((x) => x.status === 'delivered' || x.status === 'accepted').length;
    const failed = sub.filter((x) => x.status === 'failed').length;
    const bounced = sub.filter((x) => x.status === 'bounced').length;
    return {
      provider: p,
      provider_name: PROVIDER_META[p].name,
      sent,
      delivered,
      failed,
      bounced,
      delivery_rate: sent > 0 ? Math.round((delivered / sent) * 100) : 100
    };
  });

  return {
    metrics: overview.kpis.all_time,
    trends: Object.values(trendsMap),
    providers
  };
}

module.exports = {
  buildUnifiedProviderCards,
  invalidateProviderCardsCache,
  getUnifiedDashboardOverview,
  getUnifiedLogs,
  getUnifiedDeliverabilityAnalytics,
  loadRealDeliveryLogs,
  resolveDynamicProvidersState,
  normalizeCanonicalProvider,
  recordResendQuotaHeaders
};
