const mongoose = require('mongoose');
const axios = require('axios');
const {
  MarketingCampaign,
  MarketingCampaignRecipient,
  MarketingDeliveryLog,
  MarketingUnsubscribe,
  MarketingTrackingLink,
  MarketingQueueJob,
  UtmVisit
} = require('../models');
const emailService = require('./email.service');
const whatsappService = require('./whatsapp.service');
const audienceService = require('./audience.service');
const emailQueueService = require('./emailQueue.service');
const { resolveWebsiteInfo } = require('../constants/websiteRegistry');
const { normalizePagePath } = require('./webTelemetry.service');
const { sendAdminNotification } = require('../../services/admin.notification.service');
const QuotaService = require('../../email-management/services/quota.service');
const syncVersion = require('../../../../utils/syncVersion.util');
const { signTrackingPayload, verifyTrackingSignature } = require('../utils/crypto.util');
const {
  MAX_CAMPAIGN_RECIPIENTS,
  getPanelMeta,
  computeNextRunAtUtc,
  computeRecipientStats,
  mapCampaignRecipientDocs,
  replaceExternalRecipients,
  recomputeCampaignStatsViaAgg,
  getIstDateKey
} = require('../utils/campaignHelpers');
const {
  compactCustomFields,
  buildMergedVars,
  interpolateWithFallbacks,
  injectEmailDynamicBlock,
  renderWhatsAppDynamicLines
} = require('../utils/dynamicFields.util');
const {
  parseOnboardingChecklistConfig,
  buildBdeLookup,
  injectOnboardingStep3Blocks
} = require('./step3OnboardingHelpers');

/**
 * Derive clean public backend origin for tracking & unsubscribe URLs.
 */
const isLocalOrigin = (urlStr = '') => /:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(String(urlStr || ''));
const isPlaceholderUrl = (urlStr = '') => /<[^>]+>|aapka-live-backend-domain/i.test(String(urlStr || ''));

const resolveBackendBaseUrl = (req = null) => {
  const rawExplicitPub = String(process.env.BACKEND_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const explicitPub = isPlaceholderUrl(rawExplicitPub) ? '' : rawExplicitPub;
  const rawRenderUrl = String(process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  const renderUrl = isPlaceholderUrl(rawRenderUrl) ? '' : rawRenderUrl;
  const rawUnsubRaw = String(process.env.UNSUBSCRIBE_BASE_URL || '')
    .replace(/\/api\/(admin\/)?marketing\/unsubscribe.*$/i, '')
    .replace(/\/api\/(admin\/)?marketing.*$/i, '')
    .trim()
    .replace(/\/+$/, '');
  const rawUnsub = isPlaceholderUrl(rawUnsubRaw) ? '' : rawUnsubRaw;
  const reqHost = req && typeof req.get === 'function' ? req.get('host') : '';
  const reqProto = req?.headers?.['x-forwarded-proto']?.split(',')[0]?.trim() || req?.protocol || 'https';
  const reqOrigin = reqHost ? `${reqProto}://${reqHost}`.replace(/\/+$/, '') : '';

  // When running from a local dev/staging request (e.g. localhost:5000), keep tracking links pointed
  // to the active local server so clicks/opens update the local staging DB instead of hitting prod.
  if (reqOrigin && isLocalOrigin(reqOrigin)) return reqOrigin;

  if (explicitPub && !isLocalOrigin(explicitPub)) return explicitPub;
  if (rawUnsub && !isLocalOrigin(rawUnsub)) return rawUnsub;
  if (renderUrl && !isLocalOrigin(renderUrl)) return renderUrl;
  if (reqOrigin && !isLocalOrigin(reqOrigin)) return reqOrigin;
  if (rawUnsub) return rawUnsub;
  if (explicitPub) return explicitPub;

  const fallbackPort = process.env.PORT || 5000;
  const rawIpv4 = process.env.IPV4 ? String(process.env.IPV4).replace(/\/+$/, '') : '';
  const ipv4WithPort = rawIpv4 && !/:\d+$/.test(rawIpv4) ? `${rawIpv4}:${fallbackPort}` : rawIpv4;
  const pub = ipv4WithPort || reqOrigin || `http://localhost:${fallbackPort}`;
  return String(pub).replace(/\/+$/, '');
};

/**
 * Build full destination URL with UTM parameters.
 */
const buildUtmDestinationUrl = (campaign) => {
  if (campaign.tracking_full_url && campaign.tracking_full_url.includes('utm_')) {
    return campaign.tracking_full_url;
  }
  const base = campaign.destination_url || 'https://solarkits.in';
  const params = new URLSearchParams();
  if (campaign.utm_source) params.set('utm_source', campaign.utm_source);
  if (campaign.utm_medium) params.set('utm_medium', campaign.utm_medium);
  if (campaign.utm_campaign) params.set('utm_campaign', campaign.utm_campaign);
  if (campaign.utm_content) params.set('utm_content', campaign.utm_content);
  if (campaign.utm_term) params.set('utm_term', campaign.utm_term);
  const sep = base.includes('?') ? '&' : '?';
  return params.toString() ? `${base}${sep}${params.toString()}` : base;
};

const PLATFORM_TRACKABLE_HOSTS = new Set([
  'solarkits.in',
  'www.solarkits.in',
  'store.solarkits.in',
  'franchise.solarkits.in',
  'solarkits-solarshop-india.onrender.com',
  'solar-store-9r0g.onrender.com',
  'solarkits-reseller-portal.onrender.com'
]);

const decodeHtmlEntities = (str = '') =>
  String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .trim();

const extractHtmlAttr = (attrsStr = '', attrName) => {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = String(attrsStr).match(re);
  return m ? decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
};

const isSuspectedPrefetchUa = (ua = '') => {
  const s = String(ua || '').toLowerCase();
  if (!s) return false;
  return (
    s.includes('googleimageproxy') ||
    s.includes('barracuda') ||
    s.includes('mimecast') ||
    s.includes('proofpoint') ||
    s.includes('messagelabs') ||
    s.includes('fireeye') ||
    s.includes('mailscanner') ||
    s.includes('antispam') ||
    s.includes('safelinks') ||
    s.includes('slackbot') ||
    s.includes('facebookexternalhit') ||
    s.includes('linkedinbot') ||
    s.includes('twitterbot')
  );
};

const detectDeviceType = (ua = '') => {
  const s = String(ua || '').toLowerCase();
  if (!s) return 'unknown';
  if (isSuspectedPrefetchUa(s) || /bot|crawler|spider|preview/i.test(s)) return 'bot';
  if (/ipad|tablet|playbook|silk/i.test(s)) return 'tablet';
  if (/mobile|iphone|ipod|android.*mobile|windows phone/i.test(s)) return 'mobile';
  return 'desktop';
};

const appendUtmIfPlatformUrl = (rawUrl, campaign, ctaLabel) => {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const isLocalHostApp = host === 'localhost' && ['5177', '5178', '5179'].includes(parsed.port);
    if (!PLATFORM_TRACKABLE_HOSTS.has(host) && !isLocalHostApp) {
      return parsed.toString();
    }
    if (campaign?.utm_source && !parsed.searchParams.has('utm_source')) {
      parsed.searchParams.set('utm_source', campaign.utm_source);
    }
    if (campaign?.utm_medium && !parsed.searchParams.has('utm_medium')) {
      parsed.searchParams.set('utm_medium', campaign.utm_medium || 'email');
    }
    if (campaign?.utm_campaign && !parsed.searchParams.has('utm_campaign')) {
      parsed.searchParams.set('utm_campaign', campaign.utm_campaign);
    }
    if (ctaLabel && !parsed.searchParams.has('utm_content')) {
      parsed.searchParams.set('utm_content', ctaLabel.slice(0, 80));
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
};

const buildTrackedSignaturePayload = ({ cid, rid, slot, cta, dest, dl, t }) =>
  `${cid || ''}|${rid || ''}|${slot || ''}|${cta || ''}|${dest || ''}|${dl ? '1' : '0'}|${t ? '1' : '0'}`;

const buildTrackedCtaUrl = ({
  backendBase,
  destUrl,
  ctaLabel,
  ctaSlot,
  campaignId,
  recipientId,
  isPdf = false,
  isTest = false
}) => {
  const cidStr = campaignId ? String(campaignId) : isTest ? 'test' : '';
  const ridStr = recipientId ? String(recipientId) : '';
  const slotStr = String(ctaSlot || 'link').slice(0, 60);
  const labelStr = String(ctaLabel || 'Action Link').slice(0, 120);
  const safeDest = String(destUrl || 'https://solarkits.in').slice(0, 1800);
  const sig = signTrackingPayload(
    buildTrackedSignaturePayload({
      cid: cidStr,
      rid: ridStr,
      slot: slotStr,
      cta: labelStr,
      dest: safeDest,
      dl: isPdf,
      t: isTest
    })
  );

  const params = new URLSearchParams();
  if (cidStr) params.set('cid', cidStr);
  if (ridStr) params.set('rid', ridStr);
  params.set('slot', slotStr);
  params.set('cta', labelStr);
  params.set('dest', safeDest);
  if (isPdf) params.set('dl', '1');
  if (isTest) params.set('t', '1');
  params.set('sig', sig);

  return `${backendBase}/api/marketing/c/click?${params.toString()}`;
};

/**
 * Build per-recipient signed WhatsApp body & dynamic URL button tracking params.
 */
const buildWaTrackingVars = ({
  campaignId = null,
  recipientId = null,
  waTemplate = null,
  backendBase = resolveBackendBaseUrl(),
  fullDestinationUrl = 'https://store.solarkits.in',
  isTest = false
} = {}) => {
  const safeBase = /^https:\/\//i.test(backendBase)
    ? backendBase
    : String(process.env.BACKEND_PUBLIC_URL || 'https://api.solarkits.in').replace(/\/+$/, '');

  const trackingUrl = buildTrackedCtaUrl({
    backendBase: safeBase,
    destUrl: fullDestinationUrl,
    ctaLabel: 'View Offer',
    ctaSlot: 'wa_body_link',
    campaignId,
    recipientId,
    isTest
  });

  const checkoutLink = buildTrackedCtaUrl({
    backendBase: safeBase,
    destUrl: fullDestinationUrl,
    ctaLabel: 'Checkout',
    ctaSlot: 'wa_checkout_link',
    campaignId,
    recipientId,
    isTest
  });

  const waButtonQueries = {};
  if (Array.isArray(waTemplate?.buttons)) {
    waTemplate.buttons.slice(0, 3).forEach((btn, idx) => {
      if (btn?.type !== 'URL') return;
      const isDynamic =
        btn.is_tracked === true ||
        String(btn.url || '').includes('{{1}}') ||
        String(btn.meta_url || '').includes('{{1}}');
      if (!isDynamic) return;
      const btnDest =
        !String(btn.url || '').includes('{{') && btn.url
          ? btn.url
          : fullDestinationUrl;
      const fullSigned = buildTrackedCtaUrl({
        backendBase: safeBase,
        destUrl: btnDest,
        ctaLabel: btn.text || `WhatsApp CTA ${idx + 1}`,
        ctaSlot: `wa_btn_${idx}`,
        campaignId,
        recipientId,
        isTest
      });
      const qIdx = fullSigned.indexOf('?');
      const metaBaseUrl = String(btn.meta_url || btn.url || '');
      const hasQmarkInMeta = metaBaseUrl.includes('?{{1}}');
      waButtonQueries[idx] = qIdx >= 0
        ? (hasQmarkInMeta ? fullSigned.slice(qIdx + 1) : fullSigned.slice(qIdx))
        : '';
    });
  }

  return {
    tracking_url: trackingUrl,
    checkout_link: checkoutLink,
    waButtonQueries
  };
};

/**
 * Interpolate email HTML variables and rewrite trackable links into signed per-CTA analytics URLs.
 */
const prepareEmailHtmlWithTracking = (
  rawHtml,
  {
    variables = {},
    campaign = null,
    campaignId = null,
    recipientId = null,
    backendBase = resolveBackendBaseUrl(),
    fullDestinationUrl = null,
    isTest = false
  } = {}
) => {
  const interpolated = emailService.interpolate(rawHtml || '', variables);
  const shortCode = campaign?.tracking_short_code || '';
  let linkCounter = 0;

  return interpolated.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (fullMatch, attrsStr, innerHtml) => {
    const rawHref = extractHtmlAttr(attrsStr, 'href');
    if (!rawHref) return fullMatch;

    const trimmedHref = rawHref.trim();
    if (
      !trimmedHref ||
      trimmedHref.startsWith('#') ||
      /^mailto:/i.test(trimmedHref) ||
      /^tel:/i.test(trimmedHref) ||
      trimmedHref.includes('/marketing/unsubscribe') ||
      trimmedHref.includes('/marketing/c/')
    ) {
      return fullMatch;
    }

    if (!/^https?:\/\//i.test(trimmedHref)) {
      return fullMatch;
    }

    linkCounter += 1;

    let resolvedDest = trimmedHref;
    if (shortCode && trimmedHref.includes(`/marketing/t/${shortCode}`)) {
      resolvedDest = fullDestinationUrl || (campaign ? buildUtmDestinationUrl(campaign) : 'https://solarkits.in');
    }

    const explicitLabel = extractHtmlAttr(attrsStr, 'data-cta-label');
    const explicitSlot = extractHtmlAttr(attrsStr, 'data-cta-slot');
    const explicitDl = extractHtmlAttr(attrsStr, 'data-cta-dl');

    let extractedLabel = explicitLabel;
    if (!extractedLabel) {
      const stripped = decodeHtmlEntities(
        String(innerHtml || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
      );
      if (stripped) {
        extractedLabel = stripped;
      } else {
        const imgAlt = extractHtmlAttr(innerHtml || '', 'alt');
        if (imgAlt) {
          extractedLabel = imgAlt;
        } else {
          try {
            const u = new URL(resolvedDest);
            extractedLabel = u.pathname && u.pathname !== '/' ? `${u.hostname}${u.pathname}` : u.hostname;
          } catch {
            extractedLabel = `Link #${linkCounter}`;
          }
        }
      }
    }

    const ctaSlot = explicitSlot || `link_${linkCounter}`;
    if (ctaSlot === 'social_linkedin' && !/linkedin\.com/i.test(resolvedDest)) {
      resolvedDest = 'https://www.linkedin.com/in/solarkits-energy';
    }
    const isPdf = explicitDl === '1' || /\.pdf(\?|$)/i.test(resolvedDest);
    const enrichedDest = isPdf ? resolvedDest : appendUtmIfPlatformUrl(resolvedDest, campaign, extractedLabel);

    const trackedHref = buildTrackedCtaUrl({
      backendBase,
      destUrl: enrichedDest,
      ctaLabel: extractedLabel,
      ctaSlot,
      campaignId: campaignId || campaign?._id || null,
      recipientId,
      isPdf,
      isTest
    });

    const cleanedAttrs = attrsStr
      .replace(/\sdata-cta-(?:label|slot|dl)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(\bhref\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `$1"${trackedHref}"`);

    return `<a${cleanedAttrs}>${innerHtml}</a>`;
  });
};

/**
 * Build WhatsApp Meta template body components dynamically from template placeholders & variables.
 */
// Uses shared whatsappService.buildWhatsAppComponents

/**
 * Atomic Campaign Launch Execution (supports initial launch and resume from paused).
 */
const launchCampaign = async (campaignId, options = {}) => {
  const existingMeta = await MarketingCampaign.findById(campaignId)
    .select('status run_count total_recipients campaign_type panel email_sender_id')
    .populate('email_sender_id', 'email_provider')
    .lean();
  if (existingMeta && ['email', 'both'].includes(String(existingMeta.campaign_type || '').toLowerCase())) {
    const qCheck = await QuotaService.checkPanelQuotaAvailable(
      existingMeta.email_sender_id?.email_provider || 'resend',
      existingMeta.panel || 'epc_marketing',
      1
    );
    if (!qCheck.allowed) {
      const qErr = new Error(qCheck.message || 'Panel email quota exhausted.');
      qErr.code = 'PANEL_QUOTA_EXHAUSTED';
      qErr.statusCode = 403;
      qErr.quota = { ...qCheck, channel: 'email' };
      throw qErr;
    }
  }
  if (existingMeta && ['whatsapp', 'both'].includes(String(existingMeta.campaign_type || '').toLowerCase())) {
    const waCheck = await QuotaService.checkWhatsAppPanelQuotaAvailable(
      existingMeta.panel || 'epc_marketing',
      1
    );
    if (!waCheck.allowed) {
      const qErr = new Error(waCheck.message || 'Panel WhatsApp quota exhausted.');
      qErr.code = 'PANEL_QUOTA_EXHAUSTED';
      qErr.statusCode = 403;
      qErr.quota = { ...waCheck, channel: 'whatsapp' };
      throw qErr;
    }
  }
  const nextRunNumber = Number(existingMeta?.run_count || 0) + 1;
  const runType = options.isRerun ? 'rerun' : (existingMeta?.status === 'paused' ? 'resume' : 'launch');
  const now = new Date();

  const campaign = await MarketingCampaign.findOneAndUpdate(
    { _id: campaignId, status: { $in: ['draft', 'scheduled', 'paused'] }, is_archived: { $ne: true } },
    {
      $set: {
        status: 'running',
        ...(existingMeta?.status === 'scheduled' ? {} : { start_date: existingMeta?.start_date || now }),
        last_run_at: now,
        paused_at: null,
        last_error: null
      },
      $inc: { run_count: 1 },
      $push: {
        run_history: {
          run_number: nextRunNumber,
          run_type: runType,
          started_at: now,
          recipients_count: Number(existingMeta?.total_recipients || 0)
        }
      }
    },
    { new: true }
  )
    .populate('email_template_id')
    .populate('whatsapp_template_id')
    .populate('email_sender_id')
    .populate('whatsapp_sender_id');

  if (!campaign) {
    throw new Error('Campaign not found or is already running/completed/cancelled.');
  }

  // Strict Meta Template Approval Gate (Boss Spec Page 3 & 8)
  if (['whatsapp', 'both'].includes(campaign.campaign_type) && campaign.whatsapp_template_id) {
    const waTpl = campaign.whatsapp_template_id;
    if (waTpl.wa_status && waTpl.wa_status !== 'APPROVED') {
      await MarketingCampaign.updateOne(
        { _id: campaign._id },
        { $set: { status: 'draft', last_error: `Blocked: WhatsApp template "${waTpl.wa_template_name || waTpl.name}" is ${waTpl.wa_status}, not APPROVED.` } }
      );
      throw new Error(`WhatsApp template "${waTpl.wa_template_name || waTpl.name}" is ${waTpl.wa_status}. Only APPROVED templates may run.`);
    }
  }

  const isExternalStorage = campaign.recipients_storage === 'external';
  let alreadySentCount = 0;
  let hasResolvedRecipients = false;

  if (isExternalStorage) {
    const [totalExt, sentExt] = await Promise.all([
      MarketingCampaignRecipient.countDocuments({ campaign_id: campaign._id }),
      MarketingCampaignRecipient.countDocuments({
        campaign_id: campaign._id,
        status: { $in: ['sent', 'delivered', 'read', 'opened', 'clicked', 'converted'] }
      })
    ]);
    hasResolvedRecipients = totalExt > 0;
    alreadySentCount = sentExt;
  } else {
    for (const r of campaign.recipients || []) {
      if (['sent', 'delivered', 'read', 'opened', 'clicked', 'converted'].includes(r.status)) {
        alreadySentCount += 1;
      }
    }
    hasResolvedRecipients = Array.isArray(campaign.recipients) && campaign.recipients.length > 0;
  }

  // Refresh audience when empty or explicitly requested (preserving already-sent statuses on resume)
  if (!hasResolvedRecipients || (!options.skipInitialAudienceRefresh && campaign.audience_refresh_on_send && alreadySentCount === 0)) {
    const audience = await audienceService.resolveAudience({
      panel: campaign.panel || 'epc_marketing',
      scope: campaign.panel || 'epc_marketing',
      epc_groups: campaign.epc_groups,
      exclude_groups: campaign.exclude_groups,
      epc_types: campaign.epc_types,
      area_type: campaign.area_type,
      state_ids: campaign.state_ids,
      state_names: campaign.state_names,
      cluster_ids: campaign.cluster_ids,
      cluster_names: campaign.cluster_names,
      cluster_codes: campaign.cluster_codes,
      district_ids: campaign.district_ids,
      district_names: campaign.district_names,
      warehouse_ids: campaign.warehouse_ids,
      warehouse_names: campaign.warehouse_names,
      location_basis: campaign.location_basis,
      purchase_activity: campaign.purchase_activity,
      last_order_days_condition: campaign.last_order_days_condition,
      last_order_days: campaign.last_order_days,
      channel: campaign.campaign_type,
      industry_ids: campaign.industry_ids || [],
      kit_ids: Array.isArray(campaign.audience_kit_ids) ? campaign.audience_kit_ids : [],
      subcategory_ids: campaign.subcategory_ids || [],
      include_imported_leads: campaign.include_imported_leads !== false,
      lead_sources: Array.isArray(campaign.lead_sources) ? campaign.lead_sources : [],
      group_ids: Array.isArray(campaign.group_ids) ? campaign.group_ids : [],
      group_names: Array.isArray(campaign.group_names) ? campaign.group_names : [],
      require_consent: campaign.require_consent !== false,
      selected_recipient_emails: campaign.selected_recipient_emails || [],
      recipient_limit: campaign.recipient_limit || null,
      segment_ids: campaign.segment_ids || [],
      segment_state_filter: campaign.segment_state_filter || '',
      segment_district_filter: campaign.segment_district_filter || ''
    });

    if (audience.recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
      const capErr = new Error(`Audience size (${audience.recipients.length.toLocaleString('en-IN')}) exceeds max single-campaign limit of ${MAX_CAMPAIGN_RECIPIENTS.toLocaleString('en-IN')} recipients.`);
      capErr.statusCode = 400;
      throw capErr;
    }

    const mappedDocs = mapCampaignRecipientDocs(campaign._id, audience.recipients, campaign.campaign_type, compactCustomFields);
    await replaceExternalRecipients(MarketingCampaignRecipient, campaign._id, mappedDocs, 1000);
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      {
        $set: {
          recipients_storage: 'external',
          recipients: [],
          total_recipients: mappedDocs.length
        }
      }
    );
    campaign.recipients_storage = 'external';
    campaign.total_recipients = mappedDocs.length;
    campaign.recipients = [];
  }

  const goalEvt = campaign.goal_event && campaign.goal_event !== 'none' ? campaign.goal_event : null;
  const runNumberToUse = Number(campaign.run_count || nextRunNumber);
  let queuedCount = 0;

  if (campaign.recipients_storage === 'external') {
    const extPendingFilter = {
      campaign_id: campaign._id,
      status: 'queued',
      ...(campaign.suppress_if_goal_completed !== false
        ? {
          goal_completed_at: null,
          ...(goalEvt ? { completed_events: { $ne: goalEvt } } : {})
        }
        : {})
    };
    queuedCount = await MarketingCampaignRecipient.countDocuments(extPendingFilter);
    if (queuedCount > 0) {
      const streamEnqueue = async () => {
        const cursor = MarketingCampaignRecipient.find(extPendingFilter)
          .select('_id channel email phone')
          .lean()
          .cursor({ batchSize: 1000 });
        let chunk = [];
        for await (const rec of cursor) {
          chunk.push(rec);
          if (chunk.length >= 1000) {
            await emailQueueService.enqueueCampaignJobs(campaign._id, chunk, runNumberToUse);
            chunk = [];
          }
        }
        if (chunk.length > 0) {
          await emailQueueService.enqueueCampaignJobs(campaign._id, chunk, runNumberToUse);
        }
      };

      // For huge campaigns (>2,500), return immediately after persisting recipients so proxy never 504s;
      // recoverStuckCampaigns() also guarantees resume if server restarts mid-enqueue.
      if (queuedCount > 2500) {
        streamEnqueue().catch((err) => {
          console.error(`❌ [CAMPAIGN_ENQUEUE] Stream enqueue error for ${campaign._id}:`, err.message);
        });
      } else {
        await streamEnqueue();
      }
    }
  } else {
    const pendingIndices = [];
    campaign.recipients.forEach((r, idx) => {
      if (r.status !== 'queued') return;
      const completedEvts = Array.isArray(r.completed_events) ? r.completed_events : [];
      const goalAlreadyMet = Boolean(r.goal_completed_at) || (goalEvt && completedEvts.includes(goalEvt));
      if (campaign.suppress_if_goal_completed !== false && goalAlreadyMet) {
        r.suppressed_reason = r.suppressed_reason || `goal_completed:${goalEvt || 'goal'}`;
        return;
      }
      pendingIndices.push(idx);
    });
    queuedCount = pendingIndices.length;
    if (queuedCount > 0) {
      await enqueueCampaignDispatch(campaign, pendingIndices, { ...options, runNumber: runNumberToUse });
    }
  }

  if (queuedCount === 0) {
    const message =
      campaign.total_recipients === 0
        ? 'No eligible consented recipients matched this campaign audience.'
        : 'All recipients in this campaign have already been processed.';
    await MarketingCampaign.findByIdAndUpdate(campaign._id, {
      $set: {
        status: 'completed',
        end_date: new Date(),
        last_error: campaign.total_recipients === 0 ? message : null
      }
    });
    syncVersion.bump('campaigns');
    return {
      success: true,
      message,
      total_recipients: campaign.total_recipients,
      queued_for_dispatch: 0
    };
  }

  const pMeta = getPanelMeta(campaign.panel);
  sendAdminNotification({
    title: `${pMeta.label} Started: ${campaign.campaign_name}`,
    message: `Campaign "${campaign.campaign_name}" (${campaign.campaign_code || ''}) is now running for ${queuedCount.toLocaleString('en-IN')} recipients.`,
    category: 'marketing',
    priority: 'normal',
    action_url: pMeta.campaignsUrl,
    metadata: {
      panel: pMeta.panelKey,
      event: 'campaign_started',
      campaign_id: String(campaign._id),
      campaign_code: campaign.campaign_code,
      queued: queuedCount
    }
  }).catch(() => { });

  return {
    success: true,
    message: `Campaign "${campaign.campaign_name}" launched (${queuedCount.toLocaleString('en-IN')} recipients queued).`,
    total_recipients: campaign.total_recipients,
    queued_for_dispatch: queuedCount
  };
};

/**
 * Enqueue per-recipient campaign dispatch tasks into the durable MongoDB queue.
 */
const enqueueCampaignDispatch = async (campaign, pendingIndices, options = {}) => {
  const recipientsToQueue = pendingIndices
    .map((idx) => campaign.recipients[idx])
    .filter((r) => r && r._id && r.status === 'queued');
  if (recipientsToQueue.length === 0) return;

  const runNumber = Number(options.runNumber || campaign.run_count || 1);
  await emailQueueService.enqueueCampaignJobs(campaign._id, recipientsToQueue, runNumber);
};

// Lightweight in-process cache for campaign metadata + populated templates/senders (cuts 20k DB joins on 5k-lead blasts)
const _stepTemplatesCache = new Map();
const _campaignMetaCache = new Map();
const _loadStepTemplate = async (tplId) => {
  if (!tplId) return null;
  const key = String(tplId);
  if (_stepTemplatesCache.has(key)) return _stepTemplatesCache.get(key);
  const { MarketingTemplate } = require('../models');
  const doc = await MarketingTemplate.findById(tplId).lean().catch(() => null);
  if (_stepTemplatesCache.size > 200) _stepTemplatesCache.clear();
  _stepTemplatesCache.set(key, doc);
  return doc;
};
const _loadCampaignMetaCached = async (campaignId) => {
  const key = String(campaignId);
  const now = Date.now();
  const cached = _campaignMetaCache.get(key);
  if (cached && cached.expiresAt > now) return cached.doc;
  const doc = await MarketingCampaign.findById(campaignId)
    .select('-recipients')
    .populate('email_template_id')
    .populate('whatsapp_template_id')
    .populate('email_sender_id')
    .populate('whatsapp_sender_id')
    .lean();
  if (_campaignMetaCache.size > 50) _campaignMetaCache.clear();
  if (doc) _campaignMetaCache.set(key, { doc, expiresAt: now + 15000 });
  return doc;
};

/**
 * Stateless durable worker handler: loads only the target recipient subdoc
 * and cached campaign metadata so restarts/redeploys never lose state or leak RAM.
 */
const dispatchCampaignRecipientJob = async (jobDoc) => {
  const campaignId = jobDoc.campaign_id;
  const recipientId = jobDoc.recipient_id;
  if (!campaignId || !recipientId) {
    return { skipped: true, reason: 'Missing campaign_id or recipient_id' };
  }

  // Fast 1ms live status check so Pause / Stop / Archive reacts immediately even with metadata cached
  const liveState = await MarketingCampaign.findById(campaignId)
    .select('status is_archived run_count')
    .lean();
  if (!liveState || liveState.is_archived || ['paused', 'cancelled'].includes(liveState.status)) {
    emailQueueService.clearCampaignJobs(campaignId);
    _campaignMetaCache.delete(String(campaignId));
    return { cancelled: true, reason: 'Campaign paused, cancelled, or archived' };
  }
  if (liveState.status !== 'running') {
    return { cancelled: true, reason: `Campaign status is ${liveState.status}` };
  }

  const campaign = await _loadCampaignMetaCached(campaignId);
  if (!campaign) {
    return { cancelled: true, reason: 'Campaign metadata not found' };
  }

  const isExternal = campaign.recipients_storage === 'external';
  let recipient = null;
  if (isExternal) {
    recipient = await MarketingCampaignRecipient.findOne({ _id: recipientId, campaign_id: campaignId }).lean();
  } else {
    const recProjection = await MarketingCampaign.findOne(
      { _id: campaignId, 'recipients._id': recipientId },
      { recipients: { $elemMatch: { _id: recipientId } } }
    ).lean();
    recipient = recProjection?.recipients?.[0] || null;
  }
  if (!recipient) {
    return { skipped: true, reason: 'Recipient not found' };
  }
  if (recipient.status !== 'queued') {
    return { skipped: true, reason: `Recipient already ${recipient.status}` };
  }

  const updateRecipientDoc = async (setFields = {}, extraOps = {}) => {
    if (isExternal) {
      return MarketingCampaignRecipient.updateOne(
        { _id: recipient._id },
        { $set: setFields, ...extraOps }
      );
    }
    const mappedSet = {};
    for (const [k, v] of Object.entries(setFields)) {
      mappedSet[`recipients.$.${k}`] = v;
    }
    return MarketingCampaign.updateOne(
      { _id: campaign._id, 'recipients._id': recipient._id },
      { $set: mappedSet, ...extraOps }
    );
  };

  const cleanEmail = (recipient.email || '').toLowerCase().trim();
  const cleanPhone10 = String(recipient.phone || '').replace(/\D/g, '').slice(-10);

  // Per-recipient opt-out check (indexed query, avoids loading full suppression table)
  const unsubConds = [];
  if (cleanEmail) unsubConds.push({ email: cleanEmail });
  if (cleanPhone10.length === 10) unsubConds.push({ phone: cleanPhone10 });
  const isUnsub = unsubConds.length > 0
    ? await MarketingUnsubscribe.findOne({ is_active: true, $or: unsubConds }).select('_id').lean().catch(() => null)
    : null;

  if (isUnsub) {
    await updateRecipientDoc({
      status: 'unsubscribed',
      error_message: 'Recipient is on the marketing opt-out / suppression list'
    });
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      { $inc: { 'stats.unsubscribed': 1, 'delivery_summary.skipped_unsubscribed': 1 } }
    ).catch(() => {});
    syncVersion.bump('campaigns');
    return { skipped: true, reason: 'unsubscribed' };
  }

  const emailTemplate = campaign.email_template_id || (
    (campaign.email_html_content || campaign.email_subject)
      ? {
        subject: campaign.email_subject || campaign.campaign_name,
        html_content: campaign.email_html_content || ''
      }
      : null
  );
  const waTemplate = campaign.whatsapp_template_id;
  const channel = campaign.campaign_type || 'both';
  const backendBase = resolveBackendBaseUrl(null);
  const fullDestinationUrl = buildUtmDestinationUrl(campaign);
  const shortTrackingUrl = campaign.tracking_short_code
    ? `${backendBase}/api/marketing/t/${campaign.tracking_short_code}`
    : fullDestinationUrl;

  const onboardingFlags = parseOnboardingChecklistConfig(campaign.step3_payload);
  const bdeLookup = onboardingFlags.isBdeEnabled ? await buildBdeLookup() : null;
  const unsubsUrl = `${backendBase}/api/marketing/unsubscribe?email=${encodeURIComponent(cleanEmail)}&c=${campaign._id}`;
  const customFields = (recipient.custom_fields && typeof recipient.custom_fields === 'object')
    ? recipient.custom_fields
    : {};
  const bdeInfo =
    onboardingFlags.isBdeEnabled && bdeLookup
      ? bdeLookup.resolveRecipientBde({
        assigned_bde_id: recipient.assigned_bde_id || customFields.assigned_bde_id,
        state_name: recipient.state_name || customFields.state_name || customFields.state,
        district_name: recipient.district_name || customFields.district_name || customFields.district
      })
      : null;

  const campaignCfgObj = campaign.dynamic_data_config && typeof campaign.dynamic_data_config === 'object'
    ? campaign.dynamic_data_config
    : null;
  const campaignDynCfg = campaignCfgObj?.enabled ? campaignCfgObj : null;
  const campaignExplicitlyOff = Boolean(campaignCfgObj?.user_configured && !campaignCfgObj.enabled);
  const tplEmailDynCfg = emailTemplate?.dynamic_data_config?.enabled ? emailTemplate.dynamic_data_config : null;
  const tplWaDynCfg = waTemplate?.dynamic_data_config?.enabled ? waTemplate.dynamic_data_config : null;
  const activeEmailDynCfg = campaignExplicitlyOff ? null : (campaignDynCfg || tplEmailDynCfg || null);
  const activeWaDynCfg = campaignExplicitlyOff ? null : (campaignDynCfg || tplWaDynCfg || null);
  const baseVars = {
    name: recipient.name || customFields.name || 'Solar Partner',
    company: customFields.company || customFields.company_name || recipient.name || 'Solar Partner EPC',
    company_name: customFields.company_name || customFields.company || recipient.name || 'Solar Partner EPC',
    group_name: customFields.group_name || customFields.segment_name || (Array.isArray(campaign.group_names) && campaign.group_names[0]) || '',
    kit_name: campaign.kit_category || 'Solar Combo Kit',
    campaign_price: campaign.campaign_price ? `₹${Number(campaign.campaign_price).toLocaleString('en-IN')}` : '',
    price: campaign.campaign_price ? `₹${Number(campaign.campaign_price).toLocaleString('en-IN')}` : '',
    coupon_code: campaign.coupon_code || '',
    warehouse_name: (campaign.warehouse_names && campaign.warehouse_names[0]) || 'Regional Warehouse',
    tracking_url: shortTrackingUrl,
    destination_url: fullDestinationUrl,
    unsubscribe_url: unsubsUrl,
    ...(onboardingFlags.isKycEnabled ? { kyc_verification_link: onboardingFlags.kycVerificationUrl } : {}),
    ...(bdeInfo
      ? {
        bde_name: bdeInfo.bde_name,
        bde_phone: bdeInfo.bde_phone,
        bde_email: bdeInfo.bde_email
      }
      : {})
  };
  const vars = buildMergedVars({
    customFields,
    baseVars,
    dynamicConfig: campaignDynCfg || activeEmailDynCfg || activeWaDynCfg
  });

  let emailRes = null;
  let waRes = null;

  const rStep = Number(recipient.current_step || 1);
  const stepCfg = rStep > 1 && Array.isArray(campaign.automation_steps)
    ? campaign.automation_steps.find((s) => Number(s.step_order) === rStep && s.is_active !== false)
    : null;
  const activeChannel = stepCfg?.channel || recipient.channel || channel;
  const stepEmailTpl = stepCfg
    ? (await _loadStepTemplate(stepCfg.email_template_id || stepCfg.template_id)) ||
      ((stepCfg.email_subject || stepCfg.email_html_content)
        ? { subject: stepCfg.email_subject || campaign.campaign_name, html_content: stepCfg.email_html_content || '' }
        : emailTemplate)
    : emailTemplate;
  const stepWaTpl = stepCfg?.whatsapp_template_id
    ? (await _loadStepTemplate(stepCfg.whatsapp_template_id)) || waTemplate
    : waTemplate;

  const attemptNum = Number(jobDoc.attempt || 1);

  if ((activeChannel === 'email' || activeChannel === 'both') && cleanEmail) {
    const rawSubject = (stepCfg?.email_subject || (rStep === 1 ? campaign.email_subject_override : '')) || stepEmailTpl?.subject || campaign.campaign_name;
    const subject = activeEmailDynCfg
      ? interpolateWithFallbacks(rawSubject, vars, { htmlEscape: false })
      : rawSubject;
    const baseHtml =
      (stepCfg?.email_html_content || (rStep === 1 ? campaign.email_html_override : '')) ||
      stepEmailTpl?.html_content ||
      `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;"><h2>${campaign.campaign_name}</h2><p>Hello {{name}},</p><p>Explore our latest B2B offer on <strong>{{kit_name}}</strong>.</p><p><a href="{{tracking_url}}" data-cta-label="View Offer Details" data-cta-slot="primary_cta" style="display:inline-block;padding:12px 20px;background:#263880;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">View Offer Details</a></p><hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;"/><p style="font-size:12px;color:#64748b;"><a href="{{unsubscribe_url}}">Unsubscribe from marketing emails</a></p></div>`;
    const htmlWithDynBlock = activeEmailDynCfg
      ? injectEmailDynamicBlock(baseHtml, activeEmailDynCfg, vars)
      : baseHtml;
    const rawHtml = injectOnboardingStep3Blocks(htmlWithDynBlock, {
      ...onboardingFlags,
      bdeInfo
    });

    const trackedHtml = prepareEmailHtmlWithTracking(rawHtml, {
      variables: vars,
      campaign,
      campaignId: campaign._id,
      recipientId: recipient._id,
      backendBase,
      fullDestinationUrl,
      isTest: false
    });

    const runNum = Number(jobDoc.payload?.run_number || liveState.run_count || campaign.run_count || 1);
    const emailUniqueKey = `email:${campaign._id}:r${runNum}:${cleanEmail}:${getIstDateKey()}`;
    emailRes = await emailService.sendEmail({
      senderId: campaign.email_sender_id?._id || campaign.email_sender_id,
      fromEmailOverride: campaign.sender_email || null,
      purpose: campaign.purpose || 'marketing',
      to: cleanEmail,
      subject,
      htmlContent: trackedHtml,
      variables: vars,
      trackingUrl: shortTrackingUrl,
      unsubscribeUrl: unsubsUrl,
      campaignId: campaign._id,
      templateId: emailTemplate?._id || null,
      epcId: recipient.epc_id || null,
      leadId: recipient.lead_id || null,
      recipientName: recipient.name,
      sourceType: 'campaign',
      jobId: String(jobDoc._id),
      uniqueSendKey: emailUniqueKey,
      attempt: attemptNum
    });
  }

  if ((activeChannel === 'whatsapp' || activeChannel === 'both') && cleanPhone10.length >= 10) {
    if (stepWaTpl?.wa_template_name) {
      const resolvedTpl = await whatsappService.resolveRegionalTemplateVersion({
        baseTemplate: stepWaTpl,
        templateName: stepWaTpl.wa_template_name,
        defaultLanguage: stepWaTpl.language || 'en_US',
        stateName: recipient.state_name || '',
        waLanguageMode: campaign.wa_language_mode || 'fixed',
        stateLanguageMap: campaign.wa_state_language_map || {}
      });
      const activeWaTpl = resolvedTpl.template || stepWaTpl;
      const waTrackVars = buildWaTrackingVars({
        campaignId: campaign._id,
        recipientId: recipient._id,
        waTemplate: activeWaTpl,
        backendBase,
        fullDestinationUrl
      });
      waRes = await whatsappService.sendTemplateMessage({
        senderId: campaign.whatsapp_sender_id?._id || campaign.whatsapp_sender_id,
        to: recipient.phone,
        templateName: resolvedTpl.templateName,
        language: resolvedTpl.language,
        components: whatsappService.buildWhatsAppComponents(activeWaTpl, { ...vars, ...waTrackVars }, { dynamicConfig: activeWaDynCfg }),
        campaignId: campaign._id,
        templateId: resolvedTpl.template?._id || waTemplate._id,
        epcId: recipient.epc_id || null,
        leadId: recipient.lead_id || null,
        recipientName: recipient.name,
        sourceType: 'campaign',
        jobId: String(jobDoc._id),
        attempt: attemptNum
      });
    } else {
      const baseWaBody = emailService.interpolate(
        campaign.whatsapp_body_override || waTemplate?.body_text || `Hello {{name}}, check out {{kit_name}} on SolarKits: {{tracking_url}}`,
        vars
      );
      const waDynBlock = activeWaDynCfg ? renderWhatsAppDynamicLines(activeWaDynCfg, vars) : '';
      const msgBody = waDynBlock ? `${baseWaBody}\n\n${waDynBlock}` : baseWaBody;
      waRes = await whatsappService.sendTextMessage({
        senderId: campaign.whatsapp_sender_id?._id || campaign.whatsapp_sender_id,
        to: recipient.phone,
        text: msgBody,
        campaignId: campaign._id,
        epcId: recipient.epc_id || null,
        leadId: recipient.lead_id || null,
        recipientName: recipient.name,
        sourceType: 'campaign'
      });
    }
  }

  const emailOk = Boolean(emailRes?.success);
  if (emailOk) {
    QuotaService.incrementPanelUsage(
      emailRes?.provider || campaign.email_sender_id?.email_provider || 'resend',
      campaign.panel || 'epc_marketing',
      1
    ).catch(() => {});
  }
  const waOk = Boolean(waRes?.success);
  const errors = [];
  if (emailRes && !emailRes.success) errors.push(`Email (${emailRes.provider || 'config'}): ${emailRes.error}`);
  if (waRes && !waRes.success) errors.push(`WhatsApp (${waRes.provider || 'config'}): ${waRes.error}`);
  if (!emailRes && !waRes) errors.push(`No valid contact channel (${channel}) for recipient.`);

  if (emailOk || waOk) {
    const nowSent = new Date();
    const hasPipeline = Array.isArray(campaign.automation_steps) && campaign.automation_steps.length > 0;
    const hasGoal = Boolean((campaign.goal_event && campaign.goal_event !== 'none') || campaign.stop_on_purchase);
    const extraSet = {};

    if (hasPipeline && !recipient.goal_completed_at && !recipient.suppressed_reason) {
      if (rStep === 1) {
        const step2 = campaign.automation_steps.find((s) => Number(s.step_order) === 2 && s.is_active !== false);
        if (step2 && (!step2.required_previous_step_event || step2.required_previous_step_event === 'none')) {
          extraSet.current_step = 2;
          extraSet.next_step_due_at = computeStepDueAt(nowSent, step2);
        } else if (hasGoal) {
          extraSet.current_step = 1;
          extraSet.next_step_due_at = computeRepeatDueAt(nowSent, step2 || stepCfg, campaign);
        }
      } else if (hasGoal) {
        extraSet.next_step_due_at = computeRepeatDueAt(nowSent, stepCfg, campaign);
      }
    }

    await updateRecipientDoc({
      status: 'sent',
      sent_at: nowSent,
      email_provider: emailOk ? emailRes.provider : null,
      wa_provider: waOk ? waRes.provider : null,
      email_message_id: emailOk ? emailRes.messageId : null,
      wa_message_id: waOk ? waRes.messageId : null,
      error_message: errors.length > 0 ? errors.join(' | ') : null,
      ...extraSet
    });

    const incStats = { 'stats.messages_sent': 1 };
    if (emailOk) incStats['delivery_summary.email_sent'] = 1;
    if (waOk) incStats['delivery_summary.wa_sent'] = 1;
    await MarketingCampaign.updateOne({ _id: campaign._id }, { $inc: incStats }).catch(() => {});
    syncVersion.bump('campaigns');

    return { success: true, provider: emailOk ? emailRes.provider : waRes.provider };
  }

  const errMessage = errors.join(' | ');
  const errCode = emailRes?.errorCode || waRes?.errorCode || 'DELIVERY_FAILED';
  const errCodeStr = String(errCode || '').trim();
  const isPaymentIssue131042 = errCodeStr === 'META_131042' || errCodeStr === '131042' || /unsettled payments|business eligibility payment issue/i.test(errMessage);
  const isFreqCap131049 = errCodeStr === 'META_131049' || errCodeStr === '131049' || errCodeStr === 'META_FREQUENCY_CAP_BACKOFF';
  const isNonRetryable = [
    'INVALID_RECIPIENT', 'INVALID_PHONE', 'NO_EMAIL_PROVIDER_CONFIGURED', 'MISSING_RESEND_KEY',
    'RESEND_KEY_DECRYPT_ERROR', 'MISSING_SMTP_CREDENTIALS', 'MISSING_META_CREDENTIALS',
    'SENDER_NOT_AVAILABLE', 'SENDER_CONFIG_ERROR', 'OPTED_OUT', 'QUIET_HOURS',
    'META_131042', '131042', 'META_131049', '131049', 'META_FREQUENCY_CAP_BACKOFF', 'DAILY_NUMBER_CAP_REACHED'
  ].includes(errCodeStr);
  const isRateLimitErr = ['HTTP_429', 'rate_limit_exceeded', 'too_many_requests', 'META_130429', 'META_80007', 'META_131056'].includes(errCodeStr);
  const retryAttemptNum = Number(jobDoc?.attempt || 1);
  const effectiveMaxAttempts = isRateLimitErr ? Math.max(5, Number(jobDoc?.max_attempts || 5)) : Number(jobDoc?.max_attempts || 3);
  const willRetry = !isPaymentIssue131042 && !isNonRetryable && retryAttemptNum < effectiveMaxAttempts;

  if (willRetry) {
    // Keep recipient queued so the next retry attempt in emailQueueService actually executes instead of skipping!
    await updateRecipientDoc({
      error_code: errCode,
      error_message: `${errMessage} (retrying ${retryAttemptNum}/${effectiveMaxAttempts})`
    });
    return {
      success: false,
      provider: emailRes?.provider || waRes?.provider || null,
      errorCode: errCode,
      retryAfterSec: emailRes?.retryAfterSec || waRes?.retryAfterSec || null,
      error: errMessage
    };
  }

  await updateRecipientDoc({
    status: 'failed',
    error_code: errCode,
    error_message: isPaymentIssue131042
      ? `Meta Billing / Payment Issue (131042): WhatsApp Business account has unsettled payments. Clear dues in Meta Business Billing Hub. (${errMessage})`
      : errMessage
  });
  const incFail = { 'stats.failed': 1 };
  if (emailRes && !emailRes.success) incFail['delivery_summary.email_failed'] = 1;
  if (waRes && !waRes.success) incFail['delivery_summary.wa_failed'] = 1;
  const campSet = {};
  if (isPaymentIssue131042) {
    campSet.status = 'paused';
    campSet.pause_reason = 'META_PAYMENT_ISSUE';
    campSet.last_error = `Meta Billing / Payment Issue (131042): WhatsApp Business account has unsettled payments. Campaign auto-paused — clear dues in Meta Business Billing Hub to resume.`;
    emailQueueService.clearCampaignJobs(campaign._id);
    _campaignMetaCache.delete(String(campaign._id));
  } else if (!isFreqCap131049) {
    campSet.last_error = errMessage;
  }
  await MarketingCampaign.updateOne(
    { _id: campaign._id },
    {
      $inc: incFail,
      ...(Object.keys(campSet).length > 0 ? { $set: campSet } : {})
    }
  ).catch(() => {});
  syncVersion.bump('campaigns');

  return {
    success: false,
    provider: emailRes?.provider || waRes?.provider || null,
    errorCode: errCode,
    retryAfterSec: emailRes?.retryAfterSec || waRes?.retryAfterSec || null,
    error: errMessage
  };
};

/**
 * Reconcile campaign stats via MongoDB aggregation (zero full-array download!) and
 * transition to `completed` or next IST `scheduled` run using arrayFilters.
 */
const finalizeCampaignIfComplete = async (campaignId) => {
  const latest = await MarketingCampaign.findById(campaignId)
    .select('_id campaign_name campaign_code panel status is_archived recipients_storage send_mode repeat_frequency repeat_day send_time')
    .lean();
  if (!latest || latest.is_archived) return;

  const isExternal = latest.recipients_storage === 'external';
  const computed = await recomputeCampaignStatsViaAgg(
    MarketingCampaign,
    latest._id,
    MarketingCampaignRecipient,
    isExternal
  );
  if (!computed) return;

  const lastSystemicFailedDoc = await MarketingDeliveryLog.findOne({
    campaign_id: latest._id,
    status: 'failed',
    error_code: { $nin: ['131049', 'META_131049', 'META_FREQUENCY_CAP_BACKOFF'] }
  })
    .sort({ dispatched_at: -1 })
    .select('error_code error_message')
    .lean()
    .catch(() => null);

  const updateSet = {
    'stats.messages_sent': computed.messages_sent,
    'stats.delivered': computed.delivered,
    'stats.opened_or_read': computed.opened_or_read,
    'stats.failed': computed.failed,
    'stats.unsubscribed': computed.unsubscribed,
    delivery_summary: computed.delivery_summary,
    last_error: computed.failed > 0 ? (lastSystemicFailedDoc?.error_message || null) : null
  };

  let resetRecurring = false;
  let completedRunSnapshot = null;
  if (latest.status === 'running' && computed.queued === 0) {
    _campaignMetaCache.delete(String(latest._id));
    completedRunSnapshot = {
      completed_at: new Date(),
      messages_sent: computed.messages_sent,
      delivered: computed.delivered,
      opened_or_read: computed.opened_or_read,
      failed: computed.failed,
      unsubscribed: computed.unsubscribed
    };
    if (latest.send_mode === 'recurring') {
      const nextDate = computeNextRunAtUtc({
        repeatFrequency: latest.repeat_frequency || 'daily',
        repeatDay: latest.repeat_day || 'Monday',
        sendTime: latest.send_time || '10:00',
        baseDate: new Date(),
        allowSameDay: false
      });
      updateSet.status = 'scheduled';
      updateSet.start_date = nextDate;
      updateSet.next_run_at = nextDate;
      updateSet.end_date = null;
      resetRecurring = true;
    } else {
      updateSet.status = 'completed';
      updateSet.end_date = new Date();
      updateSet.next_run_at = null;
    }
  }

  const updateOps = { $set: updateSet };
  if (completedRunSnapshot) {
    // Save per-run summary into the latest run_history entry before resetting recurring recipients
    updateOps.$push = {
      run_history: {
        $each: [{
          run_number: Number(latest.run_count || 1),
          run_type: 'launch',
          started_at: latest.last_run_at || new Date(),
          recipients_count: computed.messages_sent + computed.failed + computed.unsubscribed,
          ...completedRunSnapshot
        }],
        $slice: -30
      }
    };
  }
  await MarketingCampaign.updateOne({ _id: latest._id }, updateOps);

  // Reset non-suppressed recipients server-side (external updateMany or legacy arrayFilters)
  if (resetRecurring) {
    if (isExternal) {
      await MarketingCampaignRecipient.updateMany(
        {
          campaign_id: latest._id,
          goal_completed_at: null,
          suppressed_reason: null,
          status: { $nin: ['unsubscribed', 'skipped_unsubscribed'] }
        },
        {
          $set: {
            status: 'queued',
            wa_message_id: null,
            email_message_id: null,
            sent_at: null,
            delivered_at: null,
            read_at: null,
            error_code: null,
            error_message: null
          }
        }
      );
    } else {
      await MarketingCampaign.updateOne(
        { _id: latest._id },
        {
          $set: {
            'recipients.$[rec].status': 'queued',
            'recipients.$[rec].wa_message_id': null,
            'recipients.$[rec].email_message_id': null,
            'recipients.$[rec].sent_at': null,
            'recipients.$[rec].delivered_at': null,
            'recipients.$[rec].read_at': null,
            'recipients.$[rec].error_code': null,
            'recipients.$[rec].error_message': null
          }
        },
        {
          arrayFilters: [
            {
              'rec.goal_completed_at': null,
              'rec.suppressed_reason': null,
              'rec.status': { $nin: ['unsubscribed', 'skipped_unsubscribed'] }
            }
          ]
        }
      );
    }
  }
  syncVersion.bump('campaigns');

  if (latest.status === 'running' && computed.queued === 0) {
    const pMeta = getPanelMeta(latest.panel);
    const nextRunNote = updateSet.next_run_at
      ? ` Next run scheduled: ${new Date(updateSet.next_run_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.`
      : '';
    sendAdminNotification({
      title: `${pMeta.label} Completed: ${latest.campaign_name}`,
      message: `Campaign "${latest.campaign_name}" (${latest.campaign_code || ''}) finished. Sent: ${computed.messages_sent}, Delivered: ${computed.delivered}, Failed: ${computed.failed}, Skipped Opt-Out: ${computed.unsubscribed}.${nextRunNote}`,
      category: 'marketing',
      priority: computed.failed > 0 ? 'high' : 'normal',
      action_url: pMeta.campaignsUrl,
      metadata: {
        panel: pMeta.panelKey,
        event: 'campaign_completed',
        campaign_id: String(latest._id),
        campaign_code: latest.campaign_code,
        sent: computed.messages_sent,
        failed: computed.failed
      }
    }).catch(() => { });
    console.log(`✅ [CAMPAIGN] "${latest.campaign_name}" batch finished. Sent: ${computed.messages_sent}, Delivered: ${computed.delivered}, Failed: ${computed.failed}, Unsubscribed: ${computed.unsubscribed}`);
  }
};

/**
 * Automatic recovery for interrupted `running` campaigns after server restart/crash.
 */
const recoverStuckCampaigns = async () => {
  await emailQueueService.reclaimStaleLocks(2 * 60 * 1000);

  const runningCamps = await MarketingCampaign.find({
    status: 'running',
    is_archived: { $ne: true }
  })
    .select('_id campaign_name campaign_code recipients_storage run_count last_run_at updated_at')
    .limit(20)
    .lean();

  if (runningCamps.length === 0) return { recovered: 0, kicked: false };

  let recovered = 0;
  let shouldKick = false;

  for (const camp of runningCamps) {
    const activeJobs = await MarketingQueueJob.countDocuments({
      campaign_id: camp._id,
      status: { $in: ['pending', 'processing'] }
    }).catch(() => 0);

    if (activeJobs > 0) {
      shouldKick = true;
      continue;
    }

    if (camp.recipients_storage === 'external') {
      const extQueuedFilter = {
        campaign_id: camp._id,
        status: 'queued',
        goal_completed_at: null,
        suppressed_reason: null
      };
      const queuedCount = await MarketingCampaignRecipient.countDocuments(extQueuedFilter).catch(() => 0);
      if (queuedCount === 0) {
        await finalizeCampaignIfComplete(camp._id).catch(() => {});
        recovered += 1;
        continue;
      }

      const lastSentRec = await MarketingCampaignRecipient.findOne({ campaign_id: camp._id, sent_at: { $ne: null } })
        .sort({ sent_at: -1 })
        .select('sent_at')
        .lean()
        .catch(() => null);
      const refMs = Math.max(
        lastSentRec?.sent_at ? new Date(lastSentRec.sent_at).getTime() : 0,
        camp.last_run_at ? new Date(camp.last_run_at).getTime() : 0
      );
      if (Date.now() - refMs >= 90 * 1000) {
        console.log(`🔁 [RECOVERY] Stream re-queuing ${queuedCount} stuck external recipient(s) for "${camp.campaign_name}" (${camp.campaign_code})`);
        const cursor = MarketingCampaignRecipient.find(extQueuedFilter)
          .select('_id channel email phone')
          .lean()
          .cursor({ batchSize: 1000 });
        let chunk = [];
        for await (const rec of cursor) {
          chunk.push(rec);
          if (chunk.length >= 1000) {
            await emailQueueService.enqueueCampaignJobs(camp._id, chunk, camp.run_count || 1);
            chunk = [];
          }
        }
        if (chunk.length > 0) {
          await emailQueueService.enqueueCampaignJobs(camp._id, chunk, camp.run_count || 1);
        }
        recovered += 1;
        shouldKick = true;
      }
      continue;
    }

    // Legacy embedded campaign recovery
    const embCamp = await MarketingCampaign.findById(camp._id)
      .select('recipients._id recipients.status recipients.channel recipients.email recipients.phone recipients.goal_completed_at recipients.suppressed_reason recipients.sent_at')
      .lean()
      .catch(() => null);
    const queuedRecs = (embCamp?.recipients || []).filter(
      (r) => r.status === 'queued' && !r.goal_completed_at && !r.suppressed_reason
    );

    if (queuedRecs.length === 0) {
      await finalizeCampaignIfComplete(camp._id).catch(() => {});
      recovered += 1;
      continue;
    }

    const lastSentMs = (embCamp?.recipients || []).reduce((mx, r) => {
      const t = r.sent_at ? new Date(r.sent_at).getTime() : 0;
      return t > mx ? t : mx;
    }, 0);
    const refMs = Math.max(
      lastSentMs,
      camp.last_run_at ? new Date(camp.last_run_at).getTime() : 0
    );
    const idleMs = Date.now() - refMs;

    if (idleMs >= 90 * 1000) {
      console.log(`🔁 [RECOVERY] Re-queuing ${queuedRecs.length} stuck recipient(s) for "${camp.campaign_name}" (${camp.campaign_code})`);
      await emailQueueService.enqueueCampaignJobs(camp._id, queuedRecs, camp.run_count || 1);
      recovered += 1;
      shouldKick = true;
    }
  }

  if (shouldKick) {
    emailQueueService.kick();
  }
  return { recovered, kicked: shouldKick };
};

// Register durable queue runner & finalizer (avoids circular imports)
emailQueueService.registerCampaignHandlers({
  runJob: dispatchCampaignRecipientJob,
  finalizeCampaign: finalizeCampaignIfComplete
});

/**
 * Handle Short URL redirection and click attribution for both Campaigns and standalone Tracking Links.
 */
const handleShortUrlClick = async (shortCode, req) => {
  const campaign = await MarketingCampaign.findOne({ tracking_short_code: shortCode });
  if (campaign) {
    await UtmVisit.create({
      campaign_id: campaign._id,
      short_code: shortCode,
      utm_source: campaign.utm_source,
      utm_medium: campaign.utm_medium,
      utm_campaign: campaign.utm_campaign,
      utm_content: campaign.utm_content,
      utm_term: campaign.utm_term,
      landing_url: campaign.destination_url || 'https://solarkits.in',
      referrer: req.headers['referer'] || null,
      ip_address: req.ip || req.connection?.remoteAddress,
      user_agent: req.headers['user-agent'] || null
    }).catch((e) => console.warn('UTM log warning:', e.message));

    await MarketingCampaign.findByIdAndUpdate(campaign._id, {
      $inc: { 'stats.link_clicks': 1, 'stats.website_visits': 1 }
    });

    return {
      redirectUrl: buildUtmDestinationUrl(campaign),
      attrCookiePayload: {
        cid: String(campaign._id),
        sc: shortCode,
        utm_source: campaign.utm_source || 'solarkits_marketing',
        utm_medium: campaign.utm_medium || 'shortlink',
        utm_campaign: campaign.utm_campaign || '',
        ts: Date.now()
      }
    };
  }

  const standaloneLink = await MarketingTrackingLink.findOne({ short_code: shortCode, is_active: true });
  if (standaloneLink) {
    const targetUrl = standaloneLink.full_url || standaloneLink.base_url || 'https://solarkits.in';
    const siteInfo = resolveWebsiteInfo({ landing_url: targetUrl });
    await UtmVisit.create({
      campaign_id: standaloneLink.campaign_id || null,
      short_code: shortCode,
      website_key: siteInfo.website_key,
      site_domain: siteInfo.site_domain,
      site_url: siteInfo.site_url,
      utm_source: standaloneLink.utm_source,
      utm_medium: standaloneLink.utm_medium,
      utm_campaign: standaloneLink.utm_campaign,
      utm_content: standaloneLink.utm_content,
      utm_term: standaloneLink.utm_term,
      landing_url: normalizePagePath(targetUrl),
      page_path: normalizePagePath(targetUrl),
      referrer: req.headers['referer'] || null,
      ip_address: req.ip || req.connection?.remoteAddress,
      user_agent: req.headers['user-agent'] || null
    }).catch((e) => console.warn('UTM standalone link log warning:', e.message));

    await MarketingTrackingLink.findByIdAndUpdate(standaloneLink._id, {
      $inc: { clicks: 1 },
      $set: { last_clicked_at: new Date() }
    });

    if (standaloneLink.campaign_id) {
      await MarketingCampaign.findByIdAndUpdate(standaloneLink.campaign_id, {
        $inc: { 'stats.link_clicks': 1, 'stats.website_visits': 1 }
      });
    }

    return {
      redirectUrl: standaloneLink.full_url || standaloneLink.base_url || 'https://solarkits.in',
      attrCookiePayload: {
        cid: standaloneLink.campaign_id ? String(standaloneLink.campaign_id) : '',
        sc: shortCode,
        utm_source: standaloneLink.utm_source || '',
        utm_medium: standaloneLink.utm_medium || '',
        utm_campaign: standaloneLink.utm_campaign || '',
        ts: Date.now()
      }
    };
  }

  return { redirectUrl: 'https://solarkits.in', attrCookiePayload: null };
};

/**
 * Verify signed per-CTA tracking link, record analytics per CTA button & recipient,
 * and resolve final redirect or forced PDF attachment download.
 */
const recordCtaClick = async (query = {}, req = {}) => {
  const { dest, cta, slot, cid, rid, dl, t, sig } = query;
  const fallback = 'https://solarkits.in';

  let parsedDest = null;
  try {
    parsedDest = new URL(String(dest || ''));
    if (!['http:', 'https:'].includes(parsedDest.protocol)) {
      return { redirectUrl: fallback };
    }
  } catch {
    return { redirectUrl: fallback };
  }

  const sigPayload = buildTrackedSignaturePayload({
    cid: cid ? String(cid) : '',
    rid: rid ? String(rid) : '',
    slot: slot ? String(slot) : '',
    cta: cta ? String(cta) : '',
    dest: String(dest || ''),
    dl: dl === '1',
    t: t === '1'
  });

  if (!verifyTrackingSignature(sigPayload, sig)) {
    return { redirectUrl: fallback };
  }

  const safeDest = parsedDest.toString();
  const isPdfDownload =
    dl === '1' &&
    parsedDest.hostname.toLowerCase() === 'res.cloudinary.com' &&
    /\.pdf$/i.test(parsedDest.pathname);

  let downloadFilename = 'SolarKits_Datasheet.pdf';
  if (isPdfDownload) {
    const rawName = (parsedDest.pathname.split('/').pop() || 'SolarKits_Datasheet.pdf').replace(/[^A-Za-z0-9._-]/g, '_');
    downloadFilename = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
  }

  if (String(req.method || '').toUpperCase() === 'HEAD') {
    return { headOnly: true, redirectUrl: safeDest };
  }

  const ua = String(req.headers?.['user-agent'] || '');
  const isBotPrefetch = isSuspectedPrefetchUa(ua);
  const deviceType = detectDeviceType(ua);
  const isTest = t === '1' || String(cid || '') === 'test';
  const ctaLabel = String(cta || slot || 'Action Button').trim().slice(0, 140);
  const ctaSlot = String(slot || 'link').trim().slice(0, 80);
  const clickChannel = /^wa_/i.test(ctaSlot) ? 'whatsapp' : 'email';

  if (!isTest && cid && mongoose.Types.ObjectId.isValid(String(cid))) {
    const validRid = rid && mongoose.Types.ObjectId.isValid(String(rid)) ? rid : null;
    const baseProj = {
      campaign_code: 1,
      campaign_name: 1,
      recipients_storage: 1,
      utm_source: 1,
      utm_medium: 1,
      utm_campaign: 1
    };
    const campaign = await MarketingCampaign.findById(cid, baseProj).lean().catch(() => null);
    if (campaign) {
      const isExtCamp = campaign.recipients_storage === 'external';
      let recipient = null;
      if (validRid) {
        if (isExtCamp) {
          recipient = await MarketingCampaignRecipient.findOne({ _id: validRid, campaign_id: campaign._id }).lean().catch(() => null);
        } else {
          const embRec = await MarketingCampaign.findOne(
            { _id: campaign._id, 'recipients._id': validRid },
            { recipients: { $elemMatch: { _id: validRid } } }
          ).lean().catch(() => null);
          recipient = embRec?.recipients?.[0] || null;
        }
      }
      const siteInfo = resolveWebsiteInfo({ landing_url: safeDest });
      const now = new Date();

      await UtmVisit.create({
        campaign_id: campaign._id,
        recipient_id: recipient?._id || (rid && mongoose.Types.ObjectId.isValid(String(rid)) ? rid : null),
        recipient_name: recipient?.name || null,
        recipient_email: recipient?.email || null,
        recipient_phone: recipient?.phone || null,
        channel: clickChannel,
        cta_label: ctaLabel,
        cta_slot: ctaSlot,
        target_url: safeDest,
        is_suspected_bot_prefetch: isBotPrefetch,
        is_test_click: false,
        website_key: siteInfo.website_key,
        site_domain: siteInfo.site_domain,
        site_url: siteInfo.site_url,
        utm_source: parsedDest.searchParams.get('utm_source') || campaign.utm_source || 'solarkits_marketing',
        utm_medium: parsedDest.searchParams.get('utm_medium') || campaign.utm_medium || 'email',
        utm_campaign: parsedDest.searchParams.get('utm_campaign') || campaign.utm_campaign || '',
        utm_content: parsedDest.searchParams.get('utm_content') || ctaLabel,
        utm_term: parsedDest.searchParams.get('utm_term') || campaign.utm_term || '',
        landing_url: safeDest,
        page_path: normalizePagePath(safeDest),
        referrer: req.headers?.['referer'] || null,
        ip_address: req.ip || req.connection?.remoteAddress || null,
        user_agent: ua || null,
        device_type: deviceType
      }).catch((e) => console.warn('CTA click log warning:', e.message));

      if (!isBotPrefetch) {
        await MarketingCampaign.findByIdAndUpdate(campaign._id, {
          $inc: { 'stats.link_clicks': 1, 'stats.website_visits': 1 }
        }).catch((e) => console.warn('Campaign stats click inc warning:', e.message));

        if (recipient) {
          const keepStatus = ['converted', 'submitted_form', 'visited'].includes(recipient.status);
          if (isExtCamp) {
            await MarketingCampaignRecipient.updateOne(
              { _id: recipient._id },
              {
                $inc: { click_count: 1 },
                $set: {
                  last_clicked_at: now,
                  ...(recipient.clicked_at ? {} : { clicked_at: now }),
                  ...(keepStatus ? {} : { status: 'clicked' })
                },
                $push: {
                  cta_clicks: {
                    cta_label: ctaLabel,
                    cta_slot: ctaSlot,
                    target_url: safeDest,
                    device_type: deviceType,
                    clicked_at: now
                  }
                }
              }
            ).catch((e) => console.warn('Recipient CTA click update warning:', e.message));
          } else {
            await MarketingCampaign.updateOne(
              { _id: campaign._id, 'recipients._id': recipient._id },
              {
                $inc: { 'recipients.$.click_count': 1 },
                $set: {
                  'recipients.$.last_clicked_at': now,
                  ...(recipient.clicked_at ? {} : { 'recipients.$.clicked_at': now }),
                  ...(keepStatus ? {} : { 'recipients.$.status': 'clicked' })
                },
                $push: {
                  'recipients.$.cta_clicks': {
                    cta_label: ctaLabel,
                    cta_slot: ctaSlot,
                    target_url: safeDest,
                    device_type: deviceType,
                    clicked_at: now
                  }
                }
              }
            ).catch((e) => console.warn('Recipient CTA click update warning:', e.message));
          }
          MarketingDeliveryLog.updateMany(
            { campaign_id: campaign._id, recipient_id: recipient._id },
            { $set: { status: 'clicked', clicked_at: now } }
          ).catch(() => {});
          syncVersion.bump('campaigns');
          evaluateAutomationTriggers(campaign._id, recipient._id, 'cta_clicked').catch(() => {});
        }
      }
    }
  }

  return {
    redirectUrl: safeDest,
    streamPdfUrl: isPdfDownload ? safeDest : null,
    downloadFilename,
    attrCookiePayload: !isTest && cid
      ? {
        cid: String(cid),
        rid: rid ? String(rid) : '',
        utm_source: parsedDest.searchParams.get('utm_source') || 'solarkits_marketing',
        utm_medium: parsedDest.searchParams.get('utm_medium') || 'email',
        utm_campaign: parsedDest.searchParams.get('utm_campaign') || '',
        cta: ctaLabel,
        ts: Date.now()
      }
      : null
  };
};

/**
 * Non-blocking attribution helper: links a real EpcOrder / Lead / Signup back to the last-touch
 * MarketingCampaign (via explicit campaignId, utmCampaign code, or recent UtmVisit by email/phone).
 */
const attributeConversionToCampaign = async ({
  campaignId = null,
  utmCampaign = null,
  email = null,
  phone = null,
  amountInr = 0,
  eventType = 'conversion',
  recipientId = null
} = {}) => {
  try {
    let targetCampaignId = campaignId && mongoose.Types.ObjectId.isValid(String(campaignId)) ? campaignId : null;
    let targetRecipientId = recipientId && mongoose.Types.ObjectId.isValid(String(recipientId)) ? recipientId : null;

    if (!targetCampaignId && utmCampaign) {
      const byCode = await MarketingCampaign.findOne({
        $or: [{ campaign_code: String(utmCampaign).trim().toUpperCase() }, { utm_campaign: String(utmCampaign).trim() }]
      }).select('_id').lean();
      if (byCode) targetCampaignId = byCode._id;
    }

    if (!targetCampaignId && (email || phone)) {
      const orConds = [];
      if (email) orConds.push({ recipient_email: String(email).trim().toLowerCase() });
      if (phone) {
        const digits = String(phone).replace(/\D/g, '').slice(-10);
        if (digits.length === 10) orConds.push({ recipient_phone: { $regex: `${digits}$` } });
      }
      if (orConds.length > 0) {
        const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const recentVisit = await UtmVisit.findOne({
          campaign_id: { $ne: null },
          is_test_click: { $ne: true },
          is_suspected_bot_prefetch: { $ne: true },
          created_at: { $gte: cutoff },
          $or: orConds
        }).sort({ created_at: -1 }).select('campaign_id recipient_id').lean();
        if (recentVisit) {
          targetCampaignId = recentVisit.campaign_id;
          if (!targetRecipientId && recentVisit.recipient_id) targetRecipientId = recentVisit.recipient_id;
        }
      }
    }

    if (!targetCampaignId) return null;

    const inc = {};
    if (eventType === 'lead') {
      inc['stats.form_submissions'] = 1;
      inc['stats.qualified_leads'] = 1;
    } else {
      inc['stats.conversions'] = 1;
      if (Number(amountInr) > 0) inc['stats.revenue_generated'] = Number(amountInr);
    }

    await MarketingCampaign.updateOne({ _id: targetCampaignId }, { $inc: inc }).catch(() => { });
    syncVersion.bump('campaigns');

    if (targetRecipientId) {
      const mappedEvt =
        eventType === 'lead'
          ? 'form_submitted'
          : ['epc_signup', 'store_visit', 'add_to_cart', 'order_completed', 'cta_clicked'].includes(eventType)
            ? eventType
            : 'order_completed';
      if (eventType === 'conversion' || mappedEvt === 'order_completed') {
        const extRes = await MarketingCampaignRecipient.updateOne(
          { _id: targetRecipientId, campaign_id: targetCampaignId },
          { $set: { status: 'converted', converted_at: new Date() } }
        ).catch(() => ({ matchedCount: 0 }));
        if (!extRes?.matchedCount) {
          await MarketingCampaign.updateOne(
            { _id: targetCampaignId, 'recipients._id': targetRecipientId },
            { $set: { 'recipients.$.status': 'converted', 'recipients.$.converted_at': new Date() } }
          ).catch(() => { });
        }
      }
      await evaluateAutomationTriggers(targetCampaignId, targetRecipientId, mappedEvt).catch(() => {});
    }

    return { attributed_campaign_id: targetCampaignId };
  } catch (err) {
    console.warn('[MarketingAttribution] Warning:', err.message);
    return null;
  }
};

const computeStepDueAt = (baseDate, stepCfg) => {
  const unit = stepCfg?.delay_unit || 'minutes';
  const rawVal = stepCfg?.delay_value != null ? Number(stepCfg.delay_value) : null;
  let delayMinutes = Math.max(0, Number(stepCfg?.delay_minutes || 0));
  if (rawVal != null && !Number.isNaN(rawVal)) {
    if (unit === 'days') delayMinutes = Math.max(0, rawVal) * 1440;
    else if (unit === 'hours') delayMinutes = Math.max(0, rawVal) * 60;
    else delayMinutes = Math.max(0, rawVal);
  }
  const due = new Date(baseDate.getTime() + delayMinutes * 60 * 1000);

  const timeMode = stepCfg?.trigger_time_mode || 'any';
  if (timeMode === 'any') return due;

  // Apply IST (+05:30) day/night/specific clock time window
  const defaultClock = timeMode === 'night' ? '20:30' : '10:00';
  const clockStr = (stepCfg?.trigger_time_hhmm && /^\d{1,2}:\d{2}$/.test(stepCfg.trigger_time_hhmm))
    ? stepCfg.trigger_time_hhmm
    : defaultClock;
  const [hh, mm] = clockStr.split(':').map(Number);

  const istOffsetMs = 330 * 60 * 1000;
  const dueIst = new Date(due.getTime() + istOffsetMs);
  dueIst.setUTCHours(hh, mm, 0, 0);
  let targetUtc = new Date(dueIst.getTime() - istOffsetMs);
  if (targetUtc.getTime() <= baseDate.getTime() + 60 * 1000) {
    targetUtc = new Date(targetUtc.getTime() + 24 * 60 * 60 * 1000);
  }
  return targetUtc;
};

const computeRepeatDueAt = (baseDate, stepCfg, campaign) => {
  const candidate = computeStepDueAt(baseDate, stepCfg);
  if (candidate.getTime() > baseDate.getTime() + 60 * 1000) {
    return candidate;
  }
  const fallbackDays = Number(campaign?.followup_rules?.[0]?.delay_days || 0);
  const fallbackMs = (fallbackDays > 0 ? fallbackDays : 1) * 24 * 60 * 60 * 1000;
  return new Date(baseDate.getTime() + fallbackMs);
};

/**
 * Real-time automation trigger evaluator:
 * 1. Records completed_events[] on the recipient
 * 2. Suppresses future reminders if campaign goal_event is completed
 * 3. Advances linked multi-step pipeline (Step k -> Step k+1) when required_previous_step_event matches
 */
const evaluateAutomationTriggers = async (campaignId, recipientId, eventName) => {
  try {
    if (!campaignId || !recipientId || !eventName) return null;
    const campaign = await MarketingCampaign.findById(campaignId)
      .select('recipients_storage goal_event suppress_if_goal_completed stop_on_purchase automation_steps')
      .lean();
    if (!campaign) return null;

    const isExternal = campaign.recipients_storage === 'external';
    let recipient = null;
    if (isExternal) {
      recipient = await MarketingCampaignRecipient.findOne({ _id: recipientId, campaign_id: campaignId })
        .select('_id current_step completed_events goal_completed_at')
        .lean();
    } else {
      const embCamp = await MarketingCampaign.findOne(
        { _id: campaignId, 'recipients._id': recipientId },
        { recipients: { $elemMatch: { _id: recipientId } } }
      ).lean();
      recipient = embCamp?.recipients?.[0] || null;
    }
    if (!recipient) return null;

    const now = new Date();
    const updateSet = {};
    const isGoalMet =
      (campaign.goal_event && campaign.goal_event !== 'none' && campaign.goal_event === eventName) ||
      (campaign.stop_on_purchase && eventName === 'order_completed');

    if (isGoalMet && campaign.suppress_if_goal_completed !== false) {
      updateSet.goal_completed_at = now;
      updateSet.suppressed_reason = `goal_completed:${eventName}`;
      updateSet.next_step_due_at = null;
    } else if (Array.isArray(campaign.automation_steps) && campaign.automation_steps.length > 0) {
      const currentStep = Number(recipient.current_step || 1);
      const nextStep = campaign.automation_steps
        .filter((s) => s.is_active !== false && Number(s.step_order) > currentStep)
        .sort((a, b) => Number(a.step_order) - Number(b.step_order))
        .find((s) => !s.required_previous_step_event || s.required_previous_step_event === 'none' || s.required_previous_step_event === eventName);

      if (nextStep) {
        updateSet.current_step = Number(nextStep.step_order);
        updateSet.next_step_due_at = computeStepDueAt(now, nextStep);
      }
    }

    if (isExternal) {
      await MarketingCampaignRecipient.updateOne(
        { _id: recipientId },
        {
          $addToSet: { completed_events: eventName },
          ...(Object.keys(updateSet).length > 0 ? { $set: updateSet } : {})
        }
      );
    } else {
      const mappedSet = {};
      for (const [k, v] of Object.entries(updateSet)) {
        mappedSet[`recipients.$.${k}`] = v;
      }
      await MarketingCampaign.updateOne(
        { _id: campaignId, 'recipients._id': recipientId },
        {
          $addToSet: { 'recipients.$.completed_events': eventName },
          ...(Object.keys(mappedSet).length > 0 ? { $set: mappedSet } : {})
        }
      );
    }

    return { evaluated: true, eventName, goal_met: Boolean(isGoalMet) };
  } catch (err) {
    console.warn('[AutomationTrigger] Warning:', err.message);
    return null;
  }
};

/**
 * Called by scheduler.service.js every minute to dispatch due multi-step automation recipients
 * whose next_step_due_at <= now and who have NOT completed the campaign goal.
 */
const processDueAutomationSteps = async () => {
  try {
    const now = new Date();
    const extDueCampIds = await MarketingCampaignRecipient.distinct('campaign_id', {
      next_step_due_at: { $lte: now },
      goal_completed_at: null,
      suppressed_reason: null
    }).catch(() => []);

    const extCampaigns = extDueCampIds.length > 0
      ? await MarketingCampaign.find({
        _id: { $in: extDueCampIds.slice(0, 5) },
        'automation_steps.0': { $exists: true },
        status: { $in: ['running', 'completed'] },
        is_archived: { $ne: true }
      })
        .select('_id campaign_type automation_steps')
        .lean()
      : [];

    for (const camp of extCampaigns) {
      const dueRecs = await MarketingCampaignRecipient.find({
        campaign_id: camp._id,
        next_step_due_at: { $lte: now },
        goal_completed_at: null,
        suppressed_reason: null
      })
        .select('_id current_step')
        .limit(1000)
        .lean();

      const bulkOps = [];
      for (const r of dueRecs) {
        const stepNum = Number(r.current_step || 1);
        if (stepNum === 1) {
          bulkOps.push({
            updateOne: {
              filter: { _id: r._id },
              update: { $set: { next_step_due_at: null, status: 'queued', channel: camp.campaign_type || 'email' } }
            }
          });
        } else {
          const stepCfg = (camp.automation_steps || []).find(
            (s) => Number(s.step_order) === stepNum && s.is_active !== false
          );
          if (stepCfg) {
            bulkOps.push({
              updateOne: {
                filter: { _id: r._id },
                update: { $set: { next_step_due_at: null, status: 'queued', channel: stepCfg.channel || camp.campaign_type } }
              }
            });
          } else {
            bulkOps.push({
              updateOne: {
                filter: { _id: r._id },
                update: { $set: { next_step_due_at: null } }
              }
            });
          }
        }
      }
      if (bulkOps.length > 0) {
        await MarketingCampaignRecipient.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
        await MarketingCampaign.updateOne({ _id: camp._id }, { $set: { status: 'paused' } }).catch(() => {});
        await launchCampaign(camp._id, { skipInitialAudienceRefresh: true }).catch(() => {});
      }
    }

    // Legacy embedded automation campaigns
    const campaigns = await MarketingCampaign.find({
      recipients_storage: { $ne: 'external' },
      'automation_steps.0': { $exists: true },
      status: { $in: ['running', 'completed'] },
      is_archived: { $ne: true },
      recipients: {
        $elemMatch: {
          next_step_due_at: { $lte: now },
          goal_completed_at: null,
          suppressed_reason: null
        }
      }
    })
      .select('_id campaign_type automation_steps recipients._id recipients.next_step_due_at recipients.goal_completed_at recipients.suppressed_reason recipients.current_step')
      .limit(5)
      .lean();

    for (const camp of campaigns) {
      const dueIds = [];
      for (const r of camp.recipients || []) {
        if (!r.next_step_due_at || new Date(r.next_step_due_at) > now || r.goal_completed_at || r.suppressed_reason) continue;
        const stepNum = Number(r.current_step || 1);
        if (stepNum === 1) {
          dueIds.push({ id: r._id, channel: camp.campaign_type || 'email' });
        } else {
          const stepCfg = (camp.automation_steps || []).find(
            (s) => Number(s.step_order) === stepNum && s.is_active !== false
          );
          if (stepCfg) {
            dueIds.push({ id: r._id, channel: stepCfg.channel || camp.campaign_type });
          } else {
            await MarketingCampaign.updateOne(
              { _id: camp._id, 'recipients._id': r._id },
              { $set: { 'recipients.$.next_step_due_at': null } }
            ).catch(() => {});
          }
        }
      }
      if (dueIds.length > 0) {
        for (const item of dueIds) {
          await MarketingCampaign.updateOne(
            { _id: camp._id, 'recipients._id': item.id },
            { $set: { 'recipients.$.next_step_due_at': null, 'recipients.$.status': 'queued', 'recipients.$.channel': item.channel } }
          ).catch(() => {});
        }
        await MarketingCampaign.updateOne({ _id: camp._id }, { $set: { status: 'paused' } }).catch(() => {});
        await launchCampaign(camp._id, { skipInitialAudienceRefresh: true }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[AutomationStepsScheduler] Warning:', err.message);
  }
};

const invalidateCampaignMetaCache = (campaignId) => {
  if (!campaignId) return;
  _campaignMetaCache.delete(String(campaignId));
};

module.exports = {
  resolveBackendBaseUrl,
  buildUtmDestinationUrl,
  buildTrackedCtaUrl,
  buildWaTrackingVars,
  prepareEmailHtmlWithTracking,
  invalidateCampaignMetaCache,
  launchCampaign,
  dispatchCampaignRecipientJob,
  finalizeCampaignIfComplete,
  recoverStuckCampaigns,
  handleShortUrlClick,
  recordCtaClick,
  attributeConversionToCampaign,
  evaluateAutomationTriggers,
  processDueAutomationSteps
};
