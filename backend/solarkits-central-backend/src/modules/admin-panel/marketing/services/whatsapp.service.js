const axios = require('axios');
const https = require('https');
const crypto = require('crypto');
const { MarketingSender, MarketingDeliveryLog, MarketingUnsubscribe, MarketingTemplate, MarketingPlatformConfig, MarketingCampaign, MarketingCampaignRecipient } = require('../models');
const { decryptSecret } = require('../utils/crypto.util');
const { canAdvanceRecipientStatus, computeRecipientStats, recomputeCampaignStatsViaAgg } = require('../utils/campaignHelpers');
const syncVersion = require('../../../../utils/syncVersion.util');

// Shared Keep-Alive HTTPS agent so 45,000+ Meta Cloud API calls reuse TLS sockets cleanly.
const metaHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 50,
  maxFreeSockets: 20
});

// Throttle heavy stats recomputation during massive webhook bursts (at most 1x per 10s per campaign).
const _webhookReconcileAt = new Map();

const META_BASE_URL = 'https://graph.facebook.com';
const META_VERSION = process.env.META_GRAPH_API_VERSION || 'v19.0';

/**
 * Persist WhatsApp delivery attempt log without crashing dispatch on logging error.
 */
const persistWhatsAppLog = async (payload) => {
  try {
    await MarketingDeliveryLog.create({
      channel: 'whatsapp',
      provider: 'meta_cloud_api',
      dispatched_at: new Date(),
      ...payload
    });
  } catch (err) {
    if (err?.code === 11000 && payload?.unique_send_key) {
      return; // Idempotent unique_send_key already logged
    }
    console.warn('⚠️ [WA_LOG] Failed to persist MarketingDeliveryLog:', err.message);
  }
};

/**
 * Normalize a phone number for Meta WhatsApp Cloud API (digits only, handles Indian
 * bulk-upload formats like 09898685419, 00919898685419, 9109898685419, +91-98986-85419).
 */
const normalizePhone = (to) => {
  let cleanTo = String(to || '').replace(/[^0-9]/g, '');
  if (cleanTo.startsWith('0091') && cleanTo.length === 14) cleanTo = cleanTo.slice(2);
  if (cleanTo.startsWith('910') && cleanTo.length === 13) cleanTo = `91${cleanTo.slice(3)}`;
  if (cleanTo.startsWith('0') && cleanTo.length === 11) cleanTo = cleanTo.slice(1);
  if (cleanTo.length === 10) cleanTo = `91${cleanTo}`;
  return cleanTo;
};

let _waControlsCache = { val: null, expiresAt: 0 };
const getCachedWaControls = async () => {
  const now = Date.now();
  if (_waControlsCache.expiresAt > now) return _waControlsCache.val;
  const platformCfg = await MarketingPlatformConfig.findOne({ config_key: 'global' }).select('wa_controls').lean().catch(() => null);
  const waControls = platformCfg?.wa_controls || {};
  _waControlsCache = { val: waControls, expiresAt: now + 15000 };
  return waControls;
};

const getPhoneLookupVariants = (cleanTo) => {
  const last10 = String(cleanTo || '').replace(/\D/g, '').slice(-10);
  if (last10.length !== 10) return [String(cleanTo || '')].filter(Boolean);
  return [...new Set([cleanTo, `91${last10}`, `+91${last10}`, last10, `0${last10}`])];
};

/**
 * Resolve WhatsApp sender credentials from MarketingSender or env vars.
 */
const getWhatsAppSender = async (senderId = null, allowInactive = false) => {
  let sender = null;
  if (senderId) {
    sender = await MarketingSender.findById(senderId).lean();
    if (!sender) {
      return { error: `Selected WhatsApp sender (${senderId}) not found.` };
    }
    if (!allowInactive && sender.status === 'inactive') {
      return { error: `WhatsApp sender "${sender.name || sender.wa_business_name}" is inactive.` };
    }
  } else {
    sender = await MarketingSender.findOne({
      type: 'whatsapp',
      is_default: true,
      status: { $in: ['active', 'connected'] }
    }).lean();
    if (!sender) {
      sender = await MarketingSender.findOne({
        type: 'whatsapp',
        status: { $in: ['active', 'connected'] }
      }).lean();
    }
  }

  const rawPhoneId = sender?.phone_number_id || process.env.META_PHONE_NUMBER_ID || '';
  const rawToken = sender?.meta_access_token || process.env.META_ACCESS_TOKEN || '';

  let accessToken = '';
  try {
    accessToken = rawToken ? decryptSecret(rawToken) : '';
  } catch (err) {
    return { sender, error: err.message };
  }

  const phoneNumberId = String(rawPhoneId || '').trim();
  const hasRealCredentials = Boolean(
    phoneNumberId &&
    accessToken &&
    !phoneNumberId.toLowerCase().startsWith('dummy') &&
    !String(accessToken).toLowerCase().startsWith('dummy')
  );

  return { phoneNumberId, accessToken, hasRealCredentials, sender };
};

/**
 * Verify Meta Cloud API connectivity for a WhatsApp Business Phone Number ID.
 */
const verifyWhatsAppConnection = async ({ senderId = null, allowInactive = true } = {}) => {
  const resolved = await getWhatsAppSender(senderId, allowInactive);
  if (resolved.error) {
    return {
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'SENDER_CONFIG_ERROR',
      error: resolved.error
    };
  }

  const { phoneNumberId, accessToken, hasRealCredentials, sender } = resolved;
  if (!hasRealCredentials) {
    return {
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'MISSING_META_CREDENTIALS',
      error: 'WhatsApp Cloud API credentials missing: configure Phone Number ID and Meta Permanent Access Token.'
    };
  }

  const url = `${META_BASE_URL}/${META_VERSION}/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status`;
  try {
    const response = await axios.get(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 12000
    });
    return {
      success: true,
      provider: 'meta_cloud_api',
      simulated: false,
      senderId: sender?._id || null,
      account: response.data
    };
  } catch (error) {
    const metaErr = error.response?.data?.error;
    const message = metaErr?.message || error.message;
    const errorCode = metaErr?.code ? `META_${metaErr.code}` : 'META_VERIFY_ERROR';
    console.error(`❌ [WA_VERIFY] Failed for phoneNumberId=${phoneNumberId}: ${message}`);
    return {
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode,
      error: message,
      details: metaErr || null
    };
  }
};

const getIstDateKey = (date = new Date()) => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
};

const getIstDayStartUtc = (date = new Date()) => {
  const istDateStr = getIstDateKey(date);
  return new Date(`${istDateStr}T00:00:00+05:30`);
};

/**
 * Shared campaign guardrail checks: opt-out, quiet hours (IST),
 * and Meta 131049 24h backoff (no daily per-number promotional cap).
 */
const checkWhatsAppCampaignGuardrails = async (cleanTo) => {
  const last10 = cleanTo.slice(-10);
  const phoneVariants = getPhoneLookupVariants(cleanTo);
  const isOptedOut = await MarketingUnsubscribe.findOne({ phone: { $in: phoneVariants }, is_active: { $ne: false } }).select('_id').lean().catch(() => null);
  if (isOptedOut) {
    return {
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'OPTED_OUT',
      error: 'Contact has opted out of WhatsApp marketing.'
    };
  }

  const waControls = await getCachedWaControls();
  if (waControls.quiet_hours_enabled) {
    const istHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: waControls.timezone || 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()));
    const qStart = Number(waControls.quiet_start_hour ?? 21);
    const qEnd = Number(waControls.quiet_end_hour ?? 9);
    const inQuiet = qStart > qEnd ? (istHour >= qStart || istHour < qEnd) : (istHour >= qStart && istHour < qEnd);
    if (inQuiet) {
      return {
        success: false,
        provider: 'meta_cloud_api',
        simulated: false,
        errorCode: 'QUIET_HOURS',
        error: `Blocked by quiet hours (${qStart}:00–${qEnd}:00 IST).`
      };
    }
  }

  // Respect Meta per-user frequency cap (error 131049) with a 24h backoff using indexed phone variants.
  const twentyFourHoursAgo = new Date(Date.now() - 86400000);
  const metaCapHit = await MarketingDeliveryLog.findOne({
    channel: 'whatsapp',
    recipient_phone: { $in: phoneVariants },
    source_type: { $nin: ['campaign_test', 'template_test'] },
    error_code: { $in: ['131049', 'META_131049'] },
    dispatched_at: { $gte: twentyFourHoursAgo }
  }).sort({ dispatched_at: -1 }).select('_id dispatched_at').lean().catch(() => null);
  if (metaCapHit) {
    const newerDelivered = await MarketingDeliveryLog.findOne({
      channel: 'whatsapp',
      recipient_phone: { $in: phoneVariants },
      status: { $in: ['delivered', 'read'] },
      dispatched_at: { $gt: metaCapHit.dispatched_at }
    }).select('_id').lean().catch(() => null);
    if (!newerDelivered) {
      const retryTimeIst = new Date(new Date(metaCapHit.dispatched_at).getTime() + 86400000).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      const msg = `Meta Frequency Cap (131049) active for +91${last10} (24h backoff until ${retryTimeIst} IST).`;
      console.warn(`⚠️ [WA_GUARDRAIL_SKIP] ${msg}`);
      return {
        success: false,
        provider: 'meta_cloud_api',
        simulated: false,
        errorCode: 'META_FREQUENCY_CAP_BACKOFF',
        error: msg
      };
    }
  }

  // Optional Daily Per-Number Promotional Cap (configured in wa_controls.daily_promotional_cap)
  const dailyCap = Number(waControls.daily_promotional_cap || 0);
  if (dailyCap > 0) {
    const istNow = new Date(Date.now() + 5.5 * 3600000);
    istNow.setUTCHours(0, 0, 0, 0);
    const istTodayStart = new Date(istNow.getTime() - 5.5 * 3600000);
    const sentTodayCount = await MarketingDeliveryLog.countDocuments({
      channel: 'whatsapp',
      recipient_phone: { $in: phoneVariants },
      status: { $in: ['sent', 'delivered'] },
      dispatched_at: { $gte: istTodayStart }
    }).catch(() => 0);
    if (sentTodayCount >= dailyCap) {
      const msg = `Daily per-number limit reached (${sentTodayCount}/${dailyCap} msgs sent today to +91${last10}).`;
      console.warn(`⚠️ [WA_GUARDRAIL_SKIP] ${msg}`);
      return {
        success: false,
        provider: 'meta_cloud_api',
        simulated: false,
        errorCode: 'DAILY_NUMBER_CAP_REACHED',
        error: msg
      };
    }
  }

  return null;
};

/**
 * Send WhatsApp Template Message via Meta Cloud API.
 */
const sendTemplateMessage = async ({
  senderId,
  to,
  templateName,
  language = 'en',
  components = [],
  allowInactiveSender = false,
  sourceType = 'campaign',
  campaignId = null,
  templateId = null,
  epcId = null,
  leadId = null,
  recipientName = null,
  jobId = null,
  uniqueSendKey = null,
  bypassGuardrails = false,
  attempt = 1,
  skipLog = false
}) => {
  const cleanTo = normalizePhone(to);
  const computedSendKey = uniqueSendKey || (campaignId && cleanTo ? `wa:${campaignId}:${cleanTo}:${templateName}:${getIstDateKey()}` : null);

  const finalize = async (result, resolvedSender = null) => {
    if (!skipLog) {
      await persistWhatsAppLog({
        campaign_id: campaignId || null,
        template_id: templateId || null,
        sender_id: resolvedSender?._id || senderId || null,
        epc_id: epcId || null,
        lead_id: leadId || null,
        job_id: jobId || null,
        ...(computedSendKey && result.success && !result.duplicatePrevented ? { unique_send_key: computedSendKey } : {}),
        source_type: sourceType,
        recipient_name: recipientName || null,
        recipient_phone: cleanTo || String(to || ''),
        subject_or_template: templateName,
        status: result.simulated ? 'simulated' : (result.success ? 'sent' : 'failed'),
        simulated: Boolean(result.simulated),
        message_id: result.messageId || null,
        error_code: result.errorCode || null,
        error_message: result.error || null,
        provider_response: result.details || null,
        attempt
      });
    }
    return result;
  };

  if (!cleanTo || cleanTo.length < 10) {
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'INVALID_PHONE',
      error: 'Valid 10+ digit WhatsApp phone number is required.'
    });
  }

  // 1. Idempotency / Duplicate prevention (Boss Spec Page 7)
  if (computedSendKey && sourceType === 'campaign') {
    const existingSend = await MarketingDeliveryLog.findOne({
      unique_send_key: computedSendKey,
      status: { $in: ['sent', 'delivered'] }
    }).select('message_id').lean().catch(() => null);
    if (existingSend) {
      return {
        success: true,
        provider: 'meta_cloud_api',
        messageId: existingSend.message_id || null,
        duplicatePrevented: true,
        simulated: false
      };
    }
  }

  // 2. Opt-out, Quiet Hours (Asia/Kolkata), Meta 131049 Backoff & Daily Promotional Cap (1/day IST)
  if (sourceType === 'campaign' && !bypassGuardrails) {
    const guardrailBlocked = await checkWhatsAppCampaignGuardrails(cleanTo);
    if (guardrailBlocked) {
      return finalize(guardrailBlocked);
    }
  }

  const resolved = await getWhatsAppSender(senderId, allowInactiveSender);
  if (resolved.error) {
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'SENDER_CONFIG_ERROR',
      error: resolved.error
    }, resolved.sender);
  }

  const { phoneNumberId, accessToken, hasRealCredentials, sender } = resolved;

  if (!hasRealCredentials) {
    if (process.env.ALLOW_WHATSAPP_SIMULATOR === 'true') {
      console.warn(`⚠️ [WA SIMULATED] Template: "${templateName}" -> ${cleanTo}`);
      return finalize({
        success: true,
        provider: 'simulator',
        messageId: `sim_wa_${Date.now()}`,
        simulated: true
      }, sender);
    }

    const msg = 'Meta WhatsApp Cloud API credentials are not configured (missing Phone Number ID or Access Token).';
    console.error(`❌ [WA_TEMPLATE_FAILED] To: ${cleanTo} | ${msg}`);
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'MISSING_META_CREDENTIALS',
      error: msg
    }, sender);
  }

  const url = `${META_BASE_URL}/${META_VERSION}/${phoneNumberId}/messages`;
  const hasComponents = Array.isArray(components) && components.length > 0;
  const payload = {
    messaging_product: 'whatsapp',
    to: cleanTo,
    type: 'template',
    template: {
      name: templateName,
      language: { code: language },
      ...(hasComponents ? { components } : {})
    }
  };

  try {
    const response = await axios.post(url, payload, {
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      httpsAgent: metaHttpsAgent,
      timeout: 15000
    });
    const messageId = response.data?.messages?.[0]?.id || `wa_${Date.now()}`;
    console.log(`✅ [WA_TEMPLATE] Sent "${templateName}" -> ${cleanTo} | MessageId: ${messageId}`);
    return finalize({
      success: true,
      provider: 'meta_cloud_api',
      messageId,
      simulated: false,
      details: response.data
    }, sender);
  } catch (error) {
    const metaErr = error.response?.data?.error;
    // Auto-heal Meta #132000 (parameter count mismatch) by inspecting Meta's approved template definition and retrying once
    if (metaErr?.code === 132000) {
      try {
        const wabaId = String(sender?.waba_id || sender?.wa_business_account_id || process.env.META_WABA_ID || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
        let metaTplComps = null;
        if (wabaId) {
          const tplRes = await axios.get(
            `${META_BASE_URL}/${META_VERSION}/${wabaId}/message_templates?name=${encodeURIComponent(templateName)}`,
            { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 5000 }
          ).catch(() => null);
          const matchedTpl = (tplRes?.data?.data || []).find(
            (t) => String(t.name || '').toLowerCase() === String(templateName || '').toLowerCase()
          );
          if (matchedTpl?.components) metaTplComps = matchedTpl.components;
        }

        const adaptedComponents = [];
        if (Array.isArray(metaTplComps)) {
          const existingBodyParams = (components || []).find((c) => c.type === 'body')?.parameters || [];
          const existingHeader = (components || []).find((c) => c.type === 'header');
          metaTplComps.forEach((mc) => {
            const cType = String(mc.type || '').toUpperCase();
            if (cType === 'HEADER') {
              const fmt = String(mc.format || '').toUpperCase();
              if (fmt === 'TEXT') {
                const hTokens = String(mc.text || '').match(/\{\{[^}]+\}\}/g) || [];
                if (hTokens.length > 0) {
                  adaptedComponents.push({
                    type: 'header',
                    parameters: hTokens.map((_, idx) => ({ type: 'text', text: String(recipientName || existingBodyParams[idx]?.text || 'SolarKits') }))
                  });
                }
              } else if (fmt === 'IMAGE') {
                if (existingHeader) {
                  adaptedComponents.push(existingHeader);
                } else {
                  const fallbackImg = 'https://res.cloudinary.com/dggmbagax/image/upload/v1795868944/solarkits/marketing-creatives/hero-banners/solarkits_default_hero_banner_1_2_3kw.jpg';
                  adaptedComponents.push({ type: 'header', parameters: [{ type: 'image', image: { link: fallbackImg } }] });
                }
              } else if (['DOCUMENT', 'VIDEO'].includes(fmt) && existingHeader) {
                adaptedComponents.push(existingHeader);
              }
            } else if (cType === 'BODY') {
              const bTokens = String(mc.text || '').match(/\{\{[^}]+\}\}/g) || [];
              if (bTokens.length > 0) {
                adaptedComponents.push({
                  type: 'body',
                  parameters: bTokens.map((_, idx) => existingBodyParams[idx] || { type: 'text', text: String(recipientName || 'Solar Partner') })
                });
              }
            } else if (cType === 'BUTTONS' && Array.isArray(mc.buttons)) {
              mc.buttons.forEach((btn, bIdx) => {
                if (String(btn.type || '').toUpperCase() === 'URL' && /\{\{[^}]+\}\}/.test(String(btn.url || ''))) {
                  adaptedComponents.push({
                    type: 'button',
                    sub_type: 'url',
                    index: String(bIdx),
                    parameters: [{ type: 'text', text: 'offer' }]
                  });
                }
              });
            }
          });
        }

        // Only retry if adaptedComponents differs from what we sent (or if we sent components and Meta expects 0)
        if (metaTplComps !== null || hasComponents) {
          const retryPayload = {
            messaging_product: 'whatsapp',
            to: cleanTo,
            type: 'template',
            template: {
              name: templateName,
              language: { code: language },
              ...(adaptedComponents.length > 0 ? { components: adaptedComponents } : {})
            }
          };
          const retryRes = await axios.post(url, retryPayload, {
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            timeout: 15000
          });
          const retryMsgId = retryRes.data?.messages?.[0]?.id || `wa_${Date.now()}`;
          console.log(`✅ [WA_TEMPLATE_HEALED] Sent "${templateName}" -> ${cleanTo} | MessageId: ${retryMsgId}`);
          return finalize({
            success: true,
            provider: 'meta_cloud_api',
            messageId: retryMsgId,
            simulated: false,
            details: retryRes.data
          }, sender);
        }
      } catch (retryErr) {
        console.warn(`⚠️ [WA_TEMPLATE_HEAL_FAILED] ${templateName} -> ${cleanTo}:`, retryErr?.response?.data?.error?.message || retryErr.message);
      }
    }

    const metaError = metaErr?.message || error.message;
    const httpStatus = error.response?.status;
    const errorCode = metaErr?.code ? `META_${metaErr.code}` : (httpStatus === 429 ? 'HTTP_429' : (error.code || 'META_API_ERROR'));
    const retryAfterRaw = error.response?.headers?.['retry-after'];
    const retryAfterSec = retryAfterRaw
      ? Math.max(5, parseInt(String(retryAfterRaw), 10) || 0)
      : ([130429, 80007, 131056].includes(metaErr?.code) || httpStatus === 429 ? 30 : null);
    console.error(`❌ [WA_TEMPLATE_ERROR] To: ${cleanTo} | Code: ${errorCode} | Error: ${metaError}`);
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode,
      error: metaError,
      retryAfterSec,
      details: metaErr || null
    }, sender);
  }
};

/**
 * Send WhatsApp Session Text Message via Meta Cloud API.
 */
const sendTextMessage = async ({
  senderId,
  to,
  text,
  allowInactiveSender = false,
  sourceType = 'sender_test',
  campaignId = null,
  epcId = null,
  leadId = null,
  recipientName = null,
  uniqueSendKey = null,
  bypassGuardrails = false,
  skipLog = false
}) => {
  const cleanTo = normalizePhone(to);
  const computedSendKey = uniqueSendKey || null;

  const finalize = async (result, resolvedSender = null) => {
    if (!skipLog) {
      await persistWhatsAppLog({
        campaign_id: campaignId || null,
        sender_id: resolvedSender?._id || senderId || null,
        epc_id: epcId || null,
        lead_id: leadId || null,
        source_type: sourceType,
        recipient_name: recipientName || null,
        recipient_phone: cleanTo || String(to || ''),
        subject_or_template: text ? text.slice(0, 80) : 'text_message',
        status: result.simulated ? 'simulated' : (result.success ? 'sent' : 'failed'),
        simulated: Boolean(result.simulated),
        message_id: result.messageId || null,
        error_code: result.errorCode || null,
        error_message: result.error || null,
        provider_response: result.details || null
      });
    }
    return result;
  };

  if (!cleanTo || cleanTo.length < 10) {
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'INVALID_PHONE',
      error: 'Valid 10+ digit WhatsApp phone number is required.'
    });
  }

  // 1. Idempotency / Duplicate prevention (Boss Spec Page 7)
  if (computedSendKey && sourceType === 'campaign') {
    const existingSend = await MarketingDeliveryLog.findOne({
      unique_send_key: computedSendKey,
      status: { $in: ['sent', 'delivered'] }
    }).select('message_id').lean().catch(() => null);
    if (existingSend) {
      return {
        success: true,
        provider: 'meta_cloud_api',
        messageId: existingSend.message_id || null,
        duplicatePrevented: true,
        simulated: false
      };
    }
  }

  // 2. Opt-out, Quiet Hours (Asia/Kolkata), Meta 131049 Backoff & Daily Promotional Cap (1/day IST)
  if (sourceType === 'campaign' && !bypassGuardrails) {
    const guardrailBlocked = await checkWhatsAppCampaignGuardrails(cleanTo);
    if (guardrailBlocked) {
      return finalize(guardrailBlocked);
    }
  }

  const resolved = await getWhatsAppSender(senderId, allowInactiveSender);
  if (resolved.error) {
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'SENDER_CONFIG_ERROR',
      error: resolved.error
    }, resolved.sender);
  }

  const { phoneNumberId, accessToken, hasRealCredentials, sender } = resolved;

  if (!hasRealCredentials) {
    if (process.env.ALLOW_WHATSAPP_SIMULATOR === 'true') {
      console.warn(`⚠️ [WA SIMULATED TEXT] To: ${cleanTo} | Body: "${String(text || '').substring(0, 50)}"`);
      return finalize({
        success: true,
        provider: 'simulator',
        messageId: `sim_wa_txt_${Date.now()}`,
        simulated: true
      }, sender);
    }

    const msg = 'Meta WhatsApp Cloud API credentials are not configured (missing Phone Number ID or Access Token).';
    console.error(`❌ [WA_TEXT_FAILED] To: ${cleanTo} | ${msg}`);
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode: 'MISSING_META_CREDENTIALS',
      error: msg
    }, sender);
  }

  const url = `${META_BASE_URL}/${META_VERSION}/${phoneNumberId}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to: cleanTo,
    type: 'text',
    text: { body: text }
  };

  try {
    const response = await axios.post(url, payload, {
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      httpsAgent: metaHttpsAgent,
      timeout: 15000
    });
    const messageId = response.data?.messages?.[0]?.id || `wa_txt_${Date.now()}`;
    console.log(`✅ [WA_TEXT] Sent to ${cleanTo} | MessageId: ${messageId}`);
    return finalize({
      success: true,
      provider: 'meta_cloud_api',
      messageId,
      simulated: false,
      details: response.data
    }, sender);
  } catch (error) {
    const metaErr = error.response?.data?.error;
    const metaError = metaErr?.message || error.message;
    const errorCode = metaErr?.code ? `META_${metaErr.code}` : 'META_API_ERROR';
    console.error(`❌ [WA_TEXT_ERROR] To: ${cleanTo} | Code: ${errorCode} | Error: ${metaError}`);
    return finalize({
      success: false,
      provider: 'meta_cloud_api',
      simulated: false,
      errorCode,
      error: metaError,
      details: metaErr || null
    }, sender);
  }
};

/**
 * Build Meta Cloud API template body parameters from {{1}}, {{2}} or named {{key}} tokens.
 */
const buildWhatsAppComponents = (waTemplate, vars = {}, options = {}) => {
  const result = [];
  const sanitizeMetaParam = (val, fallback = 'SolarKits') => {
    const clean = String(val ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    return (clean || String(fallback || 'SolarKits')).slice(0, 900);
  };

  // Prepend Header media parameter when template has IMAGE or DOCUMENT header
  const headerType = String(waTemplate?.header_type || 'NONE').toUpperCase();
  const mediaUrl = String(vars.header_media_url || waTemplate?.header_media_url || '').trim();
  if (headerType === 'IMAGE' && mediaUrl) {
    result.push({ type: 'header', parameters: [{ type: 'image', image: { link: mediaUrl } }] });
  } else if (headerType === 'DOCUMENT' && mediaUrl) {
    result.push({ type: 'header', parameters: [{ type: 'document', document: { link: mediaUrl, filename: 'SolarKits_Brochure.pdf' } }] });
  }

  const bodyText = waTemplate?.body_text || '';
  const firstName = String(vars.first_name || vars.name || 'Solar Partner').split(/\s+/)[0] || 'Solar Partner';
  const resolvedCompany = vars.company_name || vars.company || 'Solar Partner EPC';
  const resolvedKit = vars.product_name || vars.kit_name || 'Solar Combo Kit';
  const resolvedPrice = vars.campaign_price || vars.price || 'Wholesale Price';
  const resolvedDiscount = vars.discount_value || 'Special B2B Offer';
  const resolvedCoupon = vars.coupon_code || 'SOLAR2026';
  const resolvedWarehouse = vars.warehouse_name || 'Central Solar Depot';
  const resolvedUrl = vars.checkout_link || vars.tracking_url || 'https://store.solarkits.in';
  const resolvedExpiry = vars.expiry_date || 'Limited Period Offer';

  const namedLookup = {
    name: vars.name || 'Solar Partner',
    first_name: firstName,
    company: resolvedCompany,
    company_name: resolvedCompany,
    kit_name: resolvedKit,
    product_name: resolvedKit,
    price: resolvedPrice,
    campaign_price: resolvedPrice,
    discount_value: resolvedDiscount,
    coupon_code: resolvedCoupon,
    warehouse_name: resolvedWarehouse,
    state: vars.state || 'India',
    tracking_url: resolvedUrl,
    checkout_link: resolvedUrl,
    expiry_date: resolvedExpiry
  };

  const orderedFallback = [
    vars.name || firstName,
    resolvedKit || resolvedCompany,
    resolvedPrice || resolvedCoupon,
    resolvedUrl,
    resolvedCompany,
    resolvedWarehouse,
    resolvedDiscount,
    resolvedExpiry
  ];

  const dynamicConfig = options.dynamicConfig || waTemplate?.dynamic_data_config || null;
  const waMappings = (dynamicConfig?.enabled && Array.isArray(dynamicConfig.wa_variable_mappings) && dynamicConfig.wa_variable_mappings.length > 0)
    ? dynamicConfig.wa_variable_mappings
    : [];

  const tokens = bodyText.match(/\{\{[^}]+\}\}/g) || [];
  if (tokens.length > 0) {
    const parameters = tokens.map((rawToken, idx) => {
      const key = rawToken.replace(/[{}]/g, '').split('|')[0].trim();
      const inlineFallback = rawToken.includes('|') ? rawToken.replace(/[{}]/g, '').split('|')[1].trim() : '';
      const mappedCfg = waMappings.find((m) => Number(m.position) === (/^\d+$/.test(key) ? parseInt(key, 10) : idx + 1));
      if (mappedCfg && mappedCfg.key) {
        const mv = vars[mappedCfg.key];
        return { type: 'text', text: sanitizeMetaParam(mv, mappedCfg.fallback || inlineFallback || 'SolarKits') };
      }
      if (/^\d+$/.test(key)) {
        const nIdx = parseInt(key, 10) - 1;
        const val = vars[key] || orderedFallback[nIdx] || orderedFallback[idx] || inlineFallback || `SolarKits_${key}`;
        return { type: 'text', text: sanitizeMetaParam(val, inlineFallback || 'SolarKits') };
      }
      const mapped = vars[key] ?? namedLookup[key] ?? orderedFallback[idx] ?? inlineFallback ?? `SolarKits_${key}`;
      return { type: 'text', text: sanitizeMetaParam(mapped, inlineFallback || 'SolarKits') };
    });
    result.push({ type: 'body', parameters });
  }

  // Attach Dynamic URL button parameters when template uses tracked {{1}} URL buttons
  if (Array.isArray(waTemplate?.buttons)) {
    waTemplate.buttons.slice(0, 3).forEach((btn, idx) => {
      if (btn?.type !== 'URL') return;
      const isDynamic =
        btn.is_tracked === true ||
        String(btn.url || '').includes('{{1}}') ||
        String(btn.meta_url || '').includes('{{1}}');
      if (!isDynamic) return;
      const rawSuffix =
        vars.waButtonQueries?.[idx] ||
        `slot=wa_btn_${idx}&cta=${encodeURIComponent(btn.text || 'View')}&dest=${encodeURIComponent(
          !String(btn.url || '').includes('{{') && btn.url ? btn.url : resolvedUrl
        )}`;
      const metaBaseUrl = String(btn.meta_url || btn.url || '');
      const hasQmarkInMeta = metaBaseUrl.includes('?{{1}}');
      const querySuffix = !hasQmarkInMeta && rawSuffix && !String(rawSuffix).startsWith('?') && metaBaseUrl.includes('{{1}}')
        ? `?${rawSuffix}`
        : rawSuffix;
      result.push({
        type: 'button',
        sub_type: 'url',
        index: String(idx),
        parameters: [{ type: 'text', text: String(querySuffix) }]
      });
    });
  }

  return result;
};

/**
 * Process incoming Meta WhatsApp Cloud API webhook events (delivery/read/failed statuses & STOP opt-outs).
 */
const processWhatsAppWebhookPayload = async (payload = {}) => {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  let statusesUpdated = 0;
  let optOutsRecorded = 0;

  let LeadCampaignRecipient = null;
  let LeadMaster = null;
  try {
    ({ LeadCampaignRecipient } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema'));
    ({ LeadMaster } = require('../../lead-marketing/models/LeadMaster.schema'));
  } catch (_) {
    // Lead marketing models optional if module not loaded
  }

  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const val = change?.value || {};

      // 1. Delivery / Read / Failed status updates
      const statuses = Array.isArray(val.statuses) ? val.statuses : [];
      for (const st of statuses) {
        const msgId = st.id;
        if (!msgId) continue;
        const rawStatus = String(st.status || '').toLowerCase();
        const mappedStatus =
          rawStatus === 'read'
            ? 'read'
            : rawStatus === 'delivered'
              ? 'delivered'
              : rawStatus === 'failed'
                ? 'failed'
                : 'sent';

        const errObj = Array.isArray(st.errors) && st.errors.length ? st.errors[0] : null;
        if (rawStatus === 'failed' || errObj) {
          console.error(`❌ [WA_WEBHOOK_FAILED] msgId=${msgId} | to=${st.recipient_id || ''} | code=${errObj?.code || 'ERR'} | reason=${errObj?.title || errObj?.message || 'Unknown'}`);
        } else {
          console.log(`📩 [WA_WEBHOOK_STATUS] msgId=${msgId} | to=${st.recipient_id || ''} | status=${rawStatus.toUpperCase()}`);
        }
        const errCodeNum = errObj?.code !== undefined && errObj?.code !== null ? String(errObj.code).trim() : '';
        const errCode = errObj ? `META_${errCodeNum || 'ERR'}` : null;
        let errReason = errObj ? `${errObj.title || errObj.message || 'Meta delivery failed'}${errObj.error_data?.details ? ` (${errObj.error_data.details})` : ''}` : null;
        const isFreqCap131049 = errCodeNum === '131049';
        const isPaymentIssue131042 = errCodeNum === '131042';
        if (isFreqCap131049) {
          errReason = 'Meta Frequency Cap (131049): Customer ko aaj/haali mein zyada marketing msgs gaye hain — 24h auto-backoff active.';
        } else if (errCodeNum === '131047') {
          errReason = '24h Session Expired (131047): Customer ne 24h mein reply nahi kiya — Approved Meta Template use karein.';
        } else if (isPaymentIssue131042) {
          errReason = `Meta Billing / Payment Issue (131042): WhatsApp Business account has unsettled payments. Clear dues in Meta Business Billing Hub to resume sending.${errObj?.error_data?.details ? ` (${errObj.error_data.details})` : ''}`;
        }
        const updateDoc = {
          status: mappedStatus,
          ...(errObj ? { error_code: errCode, error_message: errReason } : {}),
          provider_response: st
        };

        const logRes = await MarketingDeliveryLog.updateMany({ message_id: msgId }, { $set: updateDoc });
        statusesUpdated += logRes.modifiedCount || 0;

        // Sync directly to externalized MarketingCampaignRecipient (45k+ scale) or legacy embedded recipients[]
        if (MarketingCampaign) {
          const recStatus = rawStatus === 'read' ? 'read' : rawStatus === 'delivered' ? 'delivered' : rawStatus === 'failed' ? 'failed' : 'sent';
          const nowTs = new Date();
          let targetCampId = null;
          let targetIsExternal = false;
          let shouldReconcile = false;

          const extRec = MarketingCampaignRecipient
            ? await MarketingCampaignRecipient.findOne({ wa_message_id: msgId })
              .select('_id campaign_id status delivered_at read_at')
              .lean()
              .catch(() => null)
            : null;

          if (extRec) {
            targetCampId = extRec.campaign_id;
            targetIsExternal = true;
            const extSet = {};
            const allowStatusMove = canAdvanceRecipientStatus(extRec.status, recStatus);
            if (allowStatusMove && extRec.status !== recStatus) {
              extSet.status = recStatus;
            }
            const incCamp = {};
            if (rawStatus === 'delivered' && !extRec.delivered_at) {
              extSet.delivered_at = nowTs;
              incCamp['stats.delivered'] = 1;
            }
            if (rawStatus === 'read') {
              if (!extRec.read_at) {
                extSet.read_at = nowTs;
                incCamp['stats.opened_or_read'] = 1;
              }
              if (!extRec.delivered_at) {
                extSet.delivered_at = nowTs;
                incCamp['stats.delivered'] = 1;
              }
            }
            if (rawStatus === 'failed' && allowStatusMove && extRec.status !== 'failed') {
              incCamp['stats.failed'] = 1;
              incCamp['delivery_summary.wa_failed'] = 1;
            }
            if (errObj && allowStatusMove) {
              extSet.error_code = errCode;
              extSet.error_message = errReason;
            }
            if (Object.keys(extSet).length > 0) {
              await MarketingCampaignRecipient.updateOne({ _id: extRec._id }, { $set: extSet }).catch(() => null);
              if (Object.keys(incCamp).length > 0 || (rawStatus === 'failed' && errReason && !isFreqCap131049)) {
                const setCamp = {};
                if (rawStatus === 'failed' && errReason && !isFreqCap131049) {
                  setCamp.last_error = errReason;
                }
                if (isPaymentIssue131042) {
                  setCamp.status = 'paused';
                  setCamp.pause_reason = 'META_PAYMENT_ISSUE';
                }
                await MarketingCampaign.updateOne(
                  { _id: targetCampId },
                  {
                    ...(Object.keys(incCamp).length > 0 ? { $inc: incCamp } : {}),
                    ...(Object.keys(setCamp).length > 0 ? { $set: setCamp } : {})
                  }
                ).catch(() => {});
                syncVersion.bump('campaigns');
              }
              shouldReconcile = true;
            }
          } else {
            const existingCamp = await MarketingCampaign.findOne(
              { 'recipients.wa_message_id': msgId },
              { _id: 1, recipients: { $elemMatch: { wa_message_id: msgId } } }
            ).lean().catch(() => null);
            const existingRec = existingCamp?.recipients?.[0] || null;

            if (existingCamp && existingRec) {
              targetCampId = existingCamp._id;
              const recUpdate = {};
              const allowStatusMove = canAdvanceRecipientStatus(existingRec.status, recStatus);
              if (allowStatusMove) {
                recUpdate['recipients.$.status'] = recStatus;
              }
              if (rawStatus === 'delivered' && !existingRec.delivered_at) {
                recUpdate['recipients.$.delivered_at'] = nowTs;
              }
              if (rawStatus === 'read') {
                recUpdate['recipients.$.read_at'] = existingRec.read_at || nowTs;
                if (!existingRec.delivered_at) recUpdate['recipients.$.delivered_at'] = nowTs;
              }
              if (errObj && allowStatusMove) {
                recUpdate['recipients.$.error_code'] = errCode;
                recUpdate['recipients.$.error_message'] = errReason;
              }

              if (Object.keys(recUpdate).length > 0) {
                await MarketingCampaign.updateOne(
                  { _id: existingCamp._id, 'recipients._id': existingRec._id },
                  { $set: recUpdate }
                ).catch(() => null);
                shouldReconcile = true;
              }
            }
          }

          if (targetCampId && shouldReconcile) {
            const campKey = String(targetCampId);
            const lastAt = _webhookReconcileAt.get(campKey) || 0;
            if (!targetIsExternal || Date.now() - lastAt >= 10000) {
              _webhookReconcileAt.set(campKey, Date.now());
              const recomputed = await recomputeCampaignStatsViaAgg(
                MarketingCampaign,
                targetCampId,
                MarketingCampaignRecipient,
                targetIsExternal
              );
              if (recomputed) {
                await MarketingCampaign.updateOne(
                  { _id: targetCampId },
                  {
                    $set: {
                      'stats.messages_sent': recomputed.messages_sent,
                      'stats.delivered': recomputed.delivered,
                      'stats.opened_or_read': recomputed.opened_or_read,
                      'stats.failed': recomputed.failed,
                      'stats.unsubscribed': recomputed.unsubscribed,
                      delivery_summary: recomputed.delivery_summary,
                      ...(rawStatus === 'failed' && errReason && !isFreqCap131049 ? { last_error: errReason } : {}),
                      ...(isPaymentIssue131042 ? { status: 'paused', pause_reason: 'META_PAYMENT_ISSUE' } : {})
                    }
                  }
                ).catch(() => {});
                syncVersion.bump('campaigns');
              }
            }
          }
        }

        if (LeadCampaignRecipient) {
          const leadUpdate = {
            wa_status: rawStatus || mappedStatus,
            ...(rawStatus === 'delivered' ? { wa_delivered_at: new Date(), delivered_at: new Date(), status: 'delivered' } : {}),
            ...(rawStatus === 'read' ? { wa_read_at: new Date(), wa_delivered_at: new Date(), delivered_at: new Date(), status: 'delivered' } : {}),
            ...(rawStatus === 'failed' ? { status: 'failed', error_message: errReason || 'Meta delivery failed', wa_error: errReason || 'Meta delivery failed' } : {})
          };
          const affectedRecs = await LeadCampaignRecipient.find({ wa_message_id: msgId }).select('campaign_id').lean().catch(() => []);
          await LeadCampaignRecipient.updateMany({ wa_message_id: msgId }, { $set: leadUpdate });
          if (affectedRecs.length > 0) {
            try {
              const { recalculateCampaignStats } = require('../../lead-marketing/services/leadAttribution.service');
              const campIds = [...new Set(affectedRecs.map((r) => String(r.campaign_id)).filter(Boolean))];
              for (const cid of campIds) {
                await recalculateCampaignStats(cid).catch(() => {});
              }
            } catch (_) {}
          }
        }
      }

      // 2. Inbound user replies (auto opt-out on STOP / UNSUBSCRIBE)
      const messages = Array.isArray(val.messages) ? val.messages : [];
      for (const msg of messages) {
        const fromDigits = String(msg.from || '').replace(/\D/g, '');
        const last10 = fromDigits.slice(-10);
        const textBody = String(msg.text?.body || msg.button?.text || '').trim().toUpperCase();
        if (last10.length === 10 && /^(STOP|UNSUBSCRIBE|OPT\s*OUT|CANCEL|REMOVE)$/i.test(textBody)) {
          if (MarketingUnsubscribe) {
            await MarketingUnsubscribe.updateOne(
              { phone: last10 },
              {
                $set: {
                  phone: last10,
                  channel: 'whatsapp',
                  reason: `User replied "${textBody}" on WhatsApp`,
                  unsubscribed_at: new Date()
                }
              },
              { upsert: true }
            ).catch((err) => console.warn('[WhatsAppService] MarketingUnsubscribe updateOne failed:', err?.message || err));
            require('./audience.service').invalidateUnsubscribeCache();
          }
          if (LeadMaster) {
            await LeadMaster.updateMany(
              { $or: [{ mobile_number: { $regex: `${last10}$` } }, { whatsapp_number: { $regex: `${last10}$` } }] },
              { $set: { wa_opted_out: true, wa_opted_out_at: new Date(), wa_last_inbound_at: new Date() } }
            ).catch(() => {});
          }
          optOutsRecorded += 1;
        } else if (last10.length === 10 && textBody) {
          // Record 24h customer service window & route quote/interested replies to CRM
          if (LeadMaster) {
            const matchedLeads = await LeadMaster.find({
              $or: [{ mobile_number: { $regex: `${last10}$` } }, { whatsapp_number: { $regex: `${last10}$` } }]
            }).select('_id lead_id assigned_bde_id assigned_bde_name').lean().catch(() => []);
            await LeadMaster.updateMany(
              { $or: [{ mobile_number: { $regex: `${last10}$` } }, { whatsapp_number: { $regex: `${last10}$` } }] },
              { $set: { wa_last_inbound_at: new Date(), wa_last_reply_text: textBody.slice(0, 250) } }
            ).catch(() => {});
            if (/INTERESTED|QUOTE|PRICE|CALLBACK|YES|INFO/i.test(textBody) && matchedLeads.length > 0) {
              try {
                const { LeadActivity } = require('../../lead-marketing/models');
                for (const ld of matchedLeads) {
                  await LeadActivity.create({
                    lead_id: ld._id,
                    lead_code: ld.lead_id,
                    activity_type: 'whatsapp_reply',
                    notes: `WhatsApp inbound reply from +91${last10}: "${msg.text?.body || msg.button?.text || textBody}". Routed to BDE (${ld.assigned_bde_name || 'Unassigned'}).`,
                    actor_name: 'Meta Webhook'
                  }).catch(() => {});
                }
              } catch (_) {}
            }
          }
        }
      }
    }
  }

  return { statusesUpdated, optOutsRecorded };
};

/**
 * Verify Meta X-Hub-Signature-256 header when META_APP_SECRET is configured.
 */
const verifyMetaWebhookSignature = (rawBody, signatureHeader) => {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !signatureHeader) return true;
  try {
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signatureHeader));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
};

/**
 * Submit a WhatsApp template directly to Meta Business Cloud API for approval.
 */
const submitTemplateToMeta = async ({ template, senderId = null }) => {
  const resolved = await getWhatsAppSender(senderId, true);
  if (resolved.error || !resolved.hasRealCredentials) {
    return {
      success: false,
      errorCode: 'MISSING_META_CREDENTIALS',
      error: resolved.error || 'Meta WhatsApp Cloud API credentials missing.'
    };
  }

  const wabaId = String(resolved.sender?.waba_id || process.env.META_WABA_ID || '').trim();
  if (!wabaId) {
    return {
      success: false,
      errorCode: 'MISSING_WABA_ID',
      error: 'META_WABA_ID is required to submit templates to Meta.'
    };
  }

  const cleanName = String(template.wa_template_name || template.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleanName) {
    return { success: false, errorCode: 'INVALID_TEMPLATE_NAME', error: 'Template name is required.' };
  }

  // Convert named tokens ({{name}}) to Meta positional {{1}}, {{2}} while collecting sample values
  let rawBody = String(template.body_text || '').trim();
  if (!rawBody) {
    return { success: false, errorCode: 'MISSING_BODY', error: 'Template body text is required.' };
  }

  const sampleLookup = {
    name: 'Rajesh Solar',
    kit_name: '5kW On-Grid Combo Kit',
    company_name: 'SunPower EPC',
    campaign_price: 'Rs 1,45,000',
    coupon_code: 'SOLAR500',
    state: 'Gujarat',
    tracking_url: 'https://store.solarkits.in/preconfigured-combo-kit',
    ...(template.sample_values || {})
  };

  let nextPos = 1;
  const posSamples = [];
  const tokenMap = new Map();
  rawBody = rawBody.replace(/\{\{([^}]+)\}\}/g, (_, rawKey) => {
    const key = String(rawKey).trim();
    if (/^\d+$/.test(key)) {
      const idx = parseInt(key, 10);
      if (!posSamples[idx - 1]) {
        const defaultByIdx = ['Rajesh Solar', '5kW Combo Kit', 'Rs 1,45,000', 'https://solarkits.in'];
        posSamples[idx - 1] = String(sampleLookup[key] || defaultByIdx[idx - 1] || `Sample_${idx}`);
      }
      return `{{${idx}}}`;
    }
    if (!tokenMap.has(key)) {
      tokenMap.set(key, nextPos);
      posSamples[nextPos - 1] = String(sampleLookup[key] || `Sample_${key}`);
      nextPos += 1;
    }
    return `{{${tokenMap.get(key)}}}`;
  });

  const components = [];
  if (template.header_type === 'TEXT' && template.header_text) {
    components.push({ type: 'HEADER', format: 'TEXT', text: String(template.header_text).trim() });
  } else if (['IMAGE', 'DOCUMENT'].includes(template.header_type) && template.header_media_url) {
    const appId = String(resolved.sender?.meta_app_id || process.env.META_APP_ID || '').trim();
    if (!appId) {
      return { success: false, errorCode: 'MISSING_APP_ID', error: 'META_APP_ID is required to upload banner media to Meta.' };
    }
    try {
      const fileResp = await axios.get(template.header_media_url, { responseType: 'arraybuffer', timeout: 20000 });
      const fileBuffer = Buffer.from(fileResp.data);
      const contentType = fileResp.headers?.['content-type'] || (template.header_type === 'DOCUMENT' ? 'application/pdf' : 'image/jpeg');
      const sessionResp = await axios.post(
        `${META_BASE_URL}/${META_VERSION}/${appId}/uploads`,
        null,
        {
          params: {
            file_length: fileBuffer.length,
            file_type: contentType.split(';')[0].trim(),
            access_token: resolved.accessToken
          },
          timeout: 15000
        }
      );
      const uploadSessionId = sessionResp.data?.id;
      if (!uploadSessionId) {
        return { success: false, errorCode: 'META_UPLOAD_SESSION_ERROR', error: 'Failed to create Meta media upload session.' };
      }
      const uploadResp = await axios.post(
        `${META_BASE_URL}/${META_VERSION}/${uploadSessionId}`,
        fileBuffer,
        {
          headers: {
            Authorization: `OAuth ${resolved.accessToken}`,
            file_offset: 0,
            'Content-Type': 'application/octet-stream'
          },
          timeout: 25000
        }
      );
      const headerHandle = uploadResp.data?.h;
      if (!headerHandle) {
        return { success: false, errorCode: 'META_UPLOAD_HANDLE_ERROR', error: 'Meta upload did not return a header handle.' };
      }
      components.push({
        type: 'HEADER',
        format: template.header_type,
        example: { header_handle: [headerHandle] }
      });
    } catch (mediaErr) {
      return {
        success: false,
        errorCode: 'META_MEDIA_UPLOAD_ERROR',
        error: `Banner upload to Meta failed: ${mediaErr.response?.data?.error?.message || mediaErr.message}`
      };
    }
  }
  const bodyComp = { type: 'BODY', text: rawBody };
  if (posSamples.length > 0) {
    bodyComp.example = { body_text: [posSamples] };
  }
  components.push(bodyComp);

  if (template.footer_text) {
    components.push({ type: 'FOOTER', text: String(template.footer_text).slice(0, 60) });
  }

  const trackedButtonsMeta = [];
  if (Array.isArray(template.buttons) && template.buttons.length > 0) {
    const envPublicBase = String(process.env.BACKEND_PUBLIC_URL || 'https://api.solarkits.in').replace(/\/+$/, '');
    const trackerBase = /^https:\/\//i.test(envPublicBase) ? envPublicBase : 'https://api.solarkits.in';

    const metaButtons = template.buttons
      .slice(0, 3)
      .map((b, idx) => {
        if (b.type === 'PHONE_NUMBER' && b.phone_number) {
          return { type: 'PHONE_NUMBER', text: String(b.text || 'Call Us').slice(0, 25), phone_number: b.phone_number };
        }
        if (b.type === 'QUICK_REPLY') {
          return { type: 'QUICK_REPLY', text: String(b.text || 'Interested').slice(0, 25) };
        }
        if (b.url) {
          const rawUrl = String(b.url).trim();
          const destSample = rawUrl.includes('{{') ? 'https://store.solarkits.in/preconfigured-combo-kit' : rawUrl;
          const dynamicMetaUrl = `${trackerBase}/api/marketing/c/click?{{1}}`;
          const sampleQuery = `cid=sample&rid=sample&slot=wa_btn_${idx}&cta=${encodeURIComponent(String(b.text || 'Offer').slice(0, 25))}&dest=${encodeURIComponent(destSample)}&sig=sample`;
          trackedButtonsMeta.push({ index: idx, is_tracked: true, meta_url: dynamicMetaUrl });
          return {
            type: 'URL',
            text: String(b.text || 'View Offer').slice(0, 25),
            url: dynamicMetaUrl,
            example: [`${trackerBase}/api/marketing/c/click?${sampleQuery}`]
          };
        }
        return null;
      })
      .filter(Boolean);
    if (metaButtons.length > 0) {
      components.push({ type: 'BUTTONS', buttons: metaButtons });
    }
  }

  const url = `${META_BASE_URL}/${META_VERSION}/${wabaId}/message_templates`;
  const payload = {
    name: cleanName,
    language: template.language || 'en_US',
    category: template.category || 'MARKETING',
    components
  };

  try {
    const response = await axios.post(url, payload, {
      headers: { Authorization: `Bearer ${resolved.accessToken}`, 'Content-Type': 'application/json' },
      timeout: 20000
    });
    return {
      success: true,
      metaTemplateId: response.data?.id || null,
      status: String(response.data?.status || 'PENDING').toUpperCase(),
      category: String(response.data?.category || payload.category).toUpperCase(),
      name: cleanName,
      language: payload.language,
      trackedButtonsMeta,
      details: response.data
    };
  } catch (error) {
    const metaErr = error.response?.data?.error;
    return {
      success: false,
      errorCode: metaErr?.code ? `META_${metaErr.code}` : 'META_TEMPLATE_SUBMIT_ERROR',
      error: metaErr?.error_user_msg || metaErr?.message || error.message,
      details: metaErr || null
    };
  }
};

/**
 * Sync WhatsApp message templates and live approval statuses from Meta WABA.
 */
const syncTemplatesFromMeta = async ({ senderId = null } = {}) => {
  const resolved = await getWhatsAppSender(senderId, true);
  if (resolved.error || !resolved.hasRealCredentials) {
    return {
      success: false,
      errorCode: 'MISSING_META_CREDENTIALS',
      error: resolved.error || 'Meta WhatsApp Cloud API credentials missing.'
    };
  }

  const wabaId = String(resolved.sender?.waba_id || process.env.META_WABA_ID || '').trim();
  if (!wabaId) {
    return { success: false, errorCode: 'MISSING_WABA_ID', error: 'META_WABA_ID is required.' };
  }

  const url = `${META_BASE_URL}/${META_VERSION}/${wabaId}/message_templates?limit=100`;
  try {
    const response = await axios.get(url, {
      headers: { Authorization: `Bearer ${resolved.accessToken}` },
      timeout: 20000
    });
    const metaList = Array.isArray(response.data?.data) ? response.data.data : [];
    const allowedStatuses = new Set(['APPROVED', 'PENDING', 'REJECTED', 'PAUSED', 'DISABLED']);
    let updated = 0;
    let created = 0;

    for (const mt of metaList) {
      const waStatus = allowedStatuses.has(String(mt.status).toUpperCase()) ? String(mt.status).toUpperCase() : 'PENDING';
      const headerComp = (mt.components || []).find((c) => c.type === 'HEADER');
      const headerFormat = ['TEXT', 'IMAGE', 'DOCUMENT', 'VIDEO'].includes(String(headerComp?.format || '').toUpperCase())
        ? String(headerComp.format).toUpperCase()
        : 'NONE';
      const bodyComp = (mt.components || []).find((c) => c.type === 'BODY');
      const footerComp = (mt.components || []).find((c) => c.type === 'FOOTER');
      const buttonsComp = (mt.components || []).find((c) => c.type === 'BUTTONS');
      const metaBtns = Array.isArray(buttonsComp?.buttons) ? buttonsComp.buttons : [];
      const existing = await MarketingTemplate.findOne({
        channel: 'whatsapp',
        wa_template_name: String(mt.name).toLowerCase(),
        language: mt.language
      });

      if (existing) {
        existing.meta_template_id = mt.id || existing.meta_template_id;
        existing.wa_status = waStatus;
        existing.category = mt.category || existing.category;
        existing.header_type = headerFormat !== 'NONE' ? headerFormat : existing.header_type;
        existing.rejection_reason = mt.rejected_reason || null;
        existing.last_synced_at = new Date();
        if (bodyComp?.text && !existing.body_text) existing.body_text = bodyComp.text;
        if (metaBtns.length > 0 && Array.isArray(existing.buttons)) {
          metaBtns.forEach((mb, idx) => {
            if (existing.buttons[idx] && mb.type === 'URL') {
              const isDyn = String(mb.url || '').includes('{{1}}');
              existing.buttons[idx].is_tracked = isDyn;
              existing.buttons[idx].meta_url = isDyn ? mb.url : null;
            }
          });
          existing.markModified('buttons');
        }
        await existing.save();
        updated += 1;
      } else {
        await MarketingTemplate.create({
          name: `${mt.name} (${mt.language})`,
          channel: 'whatsapp',
          purpose: 'product_promotion',
          sub_heading: 'Meta Synced Template',
          type: mt.category === 'UTILITY' ? 'utility' : 'marketing',
          wa_template_name: String(mt.name).toLowerCase(),
          language: mt.language || 'en_US',
          category: mt.category || 'MARKETING',
          wa_status: waStatus,
          header_type: headerFormat,
          meta_template_id: mt.id || null,
          rejection_reason: mt.rejected_reason || null,
          body_text: bodyComp?.text || '',
          footer_text: footerComp?.text || '',
          buttons: metaBtns.map((mb) => ({
            type: mb.type === 'PHONE_NUMBER' ? 'PHONE_NUMBER' : mb.type === 'QUICK_REPLY' ? 'QUICK_REPLY' : 'URL',
            text: mb.text || 'Action',
            url: mb.type === 'URL' ? (String(mb.url || '').includes('{{1}}') ? 'https://store.solarkits.in' : mb.url) : undefined,
            phone_number: mb.type === 'PHONE_NUMBER' ? mb.phone_number : undefined,
            is_tracked: mb.type === 'URL' && String(mb.url || '').includes('{{1}}'),
            meta_url: mb.type === 'URL' && String(mb.url || '').includes('{{1}}') ? mb.url : undefined
          })),
          last_synced_at: new Date(),
          is_active: true
        });
        created += 1;
      }
    }

    return {
      success: true,
      totalMetaTemplates: metaList.length,
      updated,
      created,
      templates: metaList.map((t) => ({
        id: t.id,
        name: t.name,
        language: t.language,
        status: t.status,
        category: t.category
      }))
    };
  } catch (error) {
    const metaErr = error.response?.data?.error;
    return {
      success: false,
      errorCode: metaErr?.code ? `META_${metaErr.code}` : 'META_TEMPLATE_SYNC_ERROR',
      error: metaErr?.message || error.message
    };
  }
};

/**
 * Supported Indian region-to-WhatsApp-language catalog & translation suggestion helper.
 */
const REGION_LANGUAGE_CATALOG = [
  { code: 'en_US', label: 'English (Pan-India Default)', googleCode: 'en', states: [] },
  { code: 'hi', label: 'Hindi (North & Central India)', googleCode: 'hi', states: ['Rajasthan', 'Madhya Pradesh', 'Uttar Pradesh', 'Delhi', 'Haryana', 'Bihar', 'Jharkhand', 'Chhattisgarh', 'Uttarakhand', 'Himachal Pradesh'] },
  { code: 'gu', label: 'Gujarati (Gujarat)', googleCode: 'gu', states: ['Gujarat', 'Dadra and Nagar Haveli', 'Daman and Diu'] },
  { code: 'mr', label: 'Marathi (Maharashtra & Goa)', googleCode: 'mr', states: ['Maharashtra', 'Goa'] },
  { code: 'ta', label: 'Tamil (Tamil Nadu)', googleCode: 'ta', states: ['Tamil Nadu', 'Puducherry'] },
  { code: 'te', label: 'Telugu (Telangana & AP)', googleCode: 'te', states: ['Telangana', 'Andhra Pradesh'] },
  { code: 'kn', label: 'Kannada (Karnataka)', googleCode: 'kn', states: ['Karnataka'] },
  { code: 'ml', label: 'Malayalam (Kerala)', googleCode: 'ml', states: ['Kerala'] },
  { code: 'bn', label: 'Bengali (West Bengal)', googleCode: 'bn', states: ['West Bengal', 'Tripura'] },
  { code: 'pa', label: 'Punjabi (Punjab)', googleCode: 'pa', states: ['Punjab', 'Chandigarh'] }
];

const translatePreservingTokens = async (text = '', targetGoogleCode = 'hi') => {
  const raw = String(text || '');
  if (!raw.trim() || targetGoogleCode === 'en') return raw;

  const tokens = [];
  const masked = raw.replace(/(\{\{[^}]+\}\}|https?:\/\/\S+|\bSTOP\b)/g, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `VARTOKEN${idx}END`;
  });

  try {
    const resp = await axios.get('https://translate.googleapis.com/translate_a/single', {
      params: { client: 'gtx', sl: 'auto', tl: targetGoogleCode, dt: 't', q: masked },
      timeout: 10000
    });
    const segments = Array.isArray(resp.data?.[0]) ? resp.data[0] : [];
    let translated = segments.map((seg) => seg?.[0] || '').join('');
    if (!translated) return raw;
    translated = translated.replace(/VARTOKEN\s*(\d+)\s*END/gi, (_, i) => tokens[Number(i)] ?? '');
    return translated;
  } catch (_) {
    return raw;
  }
};

/**
 * Trim translated button labels at a word boundary so regional words (Hindi/etc.)
 * are never cut mid-word at Meta's 25-char button limit.
 */
const trimAtWordBoundary = (text = '', maxLen = 25) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return { text: clean, wasTrimmed: false };
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const safe = lastSpace >= Math.floor(maxLen * 0.45) ? slice.slice(0, lastSpace).trim() : slice.trim();
  return { text: safe || slice, wasTrimmed: true, originalLength: clean.length };
};

const suggestTemplateTranslation = async ({ bodyText = '', targetLanguage = 'hi', buttonTexts = [] }) => {
  const entry = REGION_LANGUAGE_CATALOG.find((r) => r.code === targetLanguage || r.googleCode === targetLanguage) || REGION_LANGUAGE_CATALOG[1];
  const translatedBody = await translatePreservingTokens(bodyText, entry.googleCode);
  const translatedButtons = [];
  const buttonWarnings = [];
  for (const bt of Array.isArray(buttonTexts) ? buttonTexts : []) {
    const tb = await translatePreservingTokens(bt, entry.googleCode);
    const trimmed = trimAtWordBoundary(tb || bt, 25);
    translatedButtons.push(trimmed.text);
    if (trimmed.wasTrimmed) {
      buttonWarnings.push(`"${tb}" (${trimmed.originalLength} chars) > 25 char Meta limit -> "${trimmed.text}"`);
    }
  }
  return {
    success: true,
    targetLanguage: entry.code,
    languageLabel: entry.label,
    translatedBody,
    translatedButtons,
    buttonWarnings
  };
};

/**
 * Resolve state-mapped approved WhatsApp template version when wa_language_mode === 'region_mapped'.
 * Always falls back safely to the primary approved template if the regional version is not APPROVED.
 */
const resolveRegionalTemplateVersion = async ({
  baseTemplate = null,
  templateName = '',
  defaultLanguage = 'en_US',
  stateName = '',
  waLanguageMode = 'fixed',
  stateLanguageMap = {}
}) => {
  const baseName = String(baseTemplate?.wa_template_name || templateName || '').trim().toLowerCase();
  const baseLang = String(baseTemplate?.language || defaultLanguage || 'en_US').trim();
  if (waLanguageMode !== 'region_mapped' || !baseName || !stateLanguageMap || typeof stateLanguageMap !== 'object') {
    return { template: baseTemplate, templateName: baseName, language: baseLang };
  }

  const stateKey = Object.keys(stateLanguageMap).find(
    (k) => k.toLowerCase() === String(stateName || '').trim().toLowerCase()
  );
  const chosenLang = (stateKey ? stateLanguageMap[stateKey] : stateLanguageMap.__default__) || baseLang;
  if (!chosenLang || chosenLang === baseLang) {
    return { template: baseTemplate, templateName: baseName, language: baseLang };
  }

  const regionalTpl = await MarketingTemplate.findOne({
    channel: 'whatsapp',
    wa_template_name: baseName,
    language: chosenLang,
    wa_status: 'APPROVED',
    is_active: true
  }).lean().catch(() => null);

  if (regionalTpl) {
    return { template: regionalTpl, templateName: regionalTpl.wa_template_name, language: regionalTpl.language };
  }
  return { template: baseTemplate, templateName: baseName, language: baseLang };
};

module.exports = {
  normalizePhone,
  getPhoneLookupVariants,
  getWhatsAppSender,
  verifyWhatsAppConnection,
  sendTemplateMessage,
  sendTextMessage,
  buildWhatsAppComponents,
  processWhatsAppWebhookPayload,
  verifyMetaWebhookSignature,
  submitTemplateToMeta,
  syncTemplatesFromMeta,
  REGION_LANGUAGE_CATALOG,
  suggestTemplateTranslation,
  resolveRegionalTemplateVersion
};
