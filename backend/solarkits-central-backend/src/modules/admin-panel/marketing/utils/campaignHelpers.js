/**
 * Shared helpers for campaign panel isolation, IST scheduling math,
 * recipient status rank guards, live stat computation, and conversion ratios.
 */

const IST_OFFSET_MIN = 330; // +05:30
const IST_OFFSET_MS = IST_OFFSET_MIN * 60 * 1000;
const DAY_NAME_MAP = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6
};

const ARCHIVABLE_CAMPAIGN_STATUSES = ['completed', 'cancelled', 'paused', 'draft'];

const normalizePanelKey = (panel) => {
  const clean = String(panel || '').trim().toLowerCase();
  if (clean === 'lead_marketing') return 'lead_marketing';
  if (clean === 'epc_marketing') return 'epc_marketing';
  return '';
};

/**
 * Build Mongo filter enforcing strict panel isolation.
 * Legacy campaigns missing `panel` remain scoped to `epc_marketing`.
 */
const buildPanelFilter = (panel) => {
  const key = normalizePanelKey(panel);
  if (key === 'lead_marketing') return { panel: 'lead_marketing' };
  if (key === 'epc_marketing') return { panel: { $ne: 'lead_marketing' } };
  return {};
};

const getPanelMeta = (panel) => {
  const isLead = normalizePanelKey(panel) === 'lead_marketing';
  return {
    panelKey: isLead ? 'lead_marketing' : 'epc_marketing',
    label: isLead ? 'Lead Marketing Campaign' : 'EPC Campaign',
    shortLabel: isLead ? 'Lead Marketing' : 'EPC Marketing',
    campaignsUrl: isLead ? '/lead-marketing-panel/campaigns' : '/marketing-panel/campaigns'
  };
};

const campaignMatchesPanel = (campaignPanel, requestedPanel) => {
  const reqKey = normalizePanelKey(requestedPanel);
  if (!reqKey) return true;
  const campKey = normalizePanelKey(campaignPanel);
  if (reqKey === 'lead_marketing') return campKey === 'lead_marketing';
  return campKey !== 'lead_marketing';
};

/**
 * Return IST calendar date key (YYYY-MM-DD) for any Date.
 */
const getIstDateKey = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

/**
 * Parse HH:MM safely, defaulting to 10:00.
 */
const parseHhMm = (timeStr = '10:00') => {
  const m = String(timeStr || '10:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { hh: 10, mm: 0 };
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return { hh, mm };
};

/**
 * Parse a date string (YYYY-MM-DD) and time string (HH:MM) explicitly in IST (+05:30).
 */
const parseIstDateTime = (dateStr, timeStr = '10:00') => {
  const safeDate = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(safeDate)) return null;
  const { hh, mm } = parseHhMm(timeStr);
  const hhStr = String(hh).padStart(2, '0');
  const mmStr = String(mm).padStart(2, '0');
  const d = new Date(`${safeDate}T${hhStr}:${mmStr}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Build a UTC Date corresponding to a specific HH:MM in IST (+05:30)
 * on the IST day of `baseDate` + `dayOffset`.
 */
const istClockOnOffsetDay = (baseDate, timeStr = '10:00', dayOffset = 0) => {
  const { hh, mm } = parseHhMm(timeStr);
  const baseMs = (baseDate instanceof Date ? baseDate : new Date(baseDate)).getTime();
  const istShifted = new Date(baseMs + IST_OFFSET_MS);
  istShifted.setUTCDate(istShifted.getUTCDate() + dayOffset);
  istShifted.setUTCHours(hh, mm, 0, 0);
  return new Date(istShifted.getTime() - IST_OFFSET_MS);
};

/**
 * Compute next recurring blast timestamp in UTC using explicit Asia/Kolkata (IST) clock time.
 * Fixes the server-local UTC setHours() bug where 09:30 IST became 15:00 IST.
 */
const computeNextRunAtUtc = ({
  repeatFrequency = 'daily',
  repeatDay = 'Monday',
  sendTime = '10:00',
  baseDate = new Date(),
  allowSameDay = false
} = {}) => {
  const base = baseDate instanceof Date ? baseDate : new Date(baseDate);
  const freq = String(repeatFrequency || 'daily').toLowerCase();

  if (freq === 'daily') {
    const todaySlot = istClockOnOffsetDay(base, sendTime, 0);
    if (allowSameDay && todaySlot.getTime() > base.getTime() + 30 * 1000) {
      return todaySlot;
    }
    return istClockOnOffsetDay(base, sendTime, 1);
  }

  if (freq === 'monthly') {
    const { hh, mm } = parseHhMm(sendTime);
    const istShifted = new Date(base.getTime() + IST_OFFSET_MS);
    istShifted.setUTCMonth(istShifted.getUTCMonth() + 1);
    istShifted.setUTCHours(hh, mm, 0, 0);
    return new Date(istShifted.getTime() - IST_OFFSET_MS);
  }

  // weekly (default)
  const istShifted = new Date(base.getTime() + IST_OFFSET_MS);
  const currentDay = istShifted.getUTCDay();
  const targetDay = DAY_NAME_MAP[repeatDay] ?? currentDay;
  let diff = (targetDay - currentDay + 7) % 7;
  if (diff === 0) {
    const todaySlot = istClockOnOffsetDay(base, sendTime, 0);
    if (!allowSameDay || todaySlot.getTime() <= base.getTime() + 30 * 1000) {
      diff = 7;
    }
  }
  return istClockOnOffsetDay(base, sendTime, diff);
};

// Higher value = further down the engagement funnel.
const STATUS_RANK = {
  queued: 0,
  unsubscribed: 0,
  skipped_unsubscribed: 0,
  failed: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  opened: 4,
  clicked: 5,
  visited: 6,
  submitted_form: 7,
  converted: 8
};

/**
 * Determine whether a webhook/dispatch update may overwrite a recipient's current status.
 * Protects clicked / visited / submitted_form / converted from late delivered/read receipts.
 */
const canAdvanceRecipientStatus = (currentStatus, nextStatus) => {
  const cur = String(currentStatus || 'queued').toLowerCase();
  const nxt = String(nextStatus || '').toLowerCase();
  if (!nxt) return false;
  if (nxt === 'failed') {
    return ['queued', 'sent', 'failed'].includes(cur);
  }
  if (['unsubscribed', 'skipped_unsubscribed'].includes(cur)) {
    return false;
  }
  const curRank = STATUS_RANK[cur] ?? 0;
  const nxtRank = STATUS_RANK[nxt] ?? 0;
  return nxtRank >= curRank;
};

const SENT_STATUSES = new Set([
  'sent',
  'delivered',
  'read',
  'opened',
  'clicked',
  'visited',
  'submitted_form',
  'converted'
]);

const DELIVERED_STATUSES = new Set([
  'delivered',
  'read',
  'opened',
  'clicked',
  'visited',
  'submitted_form',
  'converted'
]);

/**
 * Single source of truth for reconciling campaign stats & delivery_summary from recipients[].
 */
const computeRecipientStats = (recipients = []) => {
  let messagesSent = 0;
  let delivered = 0;
  let openedOrRead = 0;
  let failed = 0;
  let unsubscribed = 0;
  let queued = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let waSent = 0;
  let waFailed = 0;

  for (const r of recipients || []) {
    const st = String(r.status || 'queued').toLowerCase();
    if (st === 'queued') queued += 1;
    if (SENT_STATUSES.has(st)) messagesSent += 1;
    if (DELIVERED_STATUSES.has(st) || r.delivered_at) delivered += 1;
    if (r.read_at || st === 'read' || st === 'opened') openedOrRead += 1;
    if (st === 'failed') failed += 1;
    if (st === 'unsubscribed' || st === 'skipped_unsubscribed') unsubscribed += 1;

    if (r.email_message_id) emailSent += 1;
    else if ((r.channel === 'email' || r.channel === 'both') && st === 'failed') emailFailed += 1;

    if (r.wa_message_id) waSent += 1;
    else if ((r.channel === 'whatsapp' || r.channel === 'both') && st === 'failed') waFailed += 1;
  }

  return {
    messages_sent: messagesSent,
    delivered,
    opened_or_read: openedOrRead,
    failed,
    unsubscribed,
    queued,
    delivery_summary: {
      email_sent: emailSent,
      email_failed: emailFailed,
      wa_sent: waSent,
      wa_failed: waFailed,
      skipped_unsubscribed: unsubscribed
    }
  };
};

const roundPct = (num, den) => {
  const n = Number(num || 0);
  const d = Number(den || 0);
  if (d <= 0 || n <= 0) return 0;
  return Number(((n / d) * 100).toFixed(1));
};

/**
 * Compute zero-division-safe funnel conversion ratios including Read -> CTA Clicked.
 */
const computeConversionRatios = ({
  sent = 0,
  delivered = 0,
  read = 0,
  uniqueClickers = 0,
  totalClicks = 0,
  leads = 0,
  conversions = 0
} = {}) => {
  const safeSent = Math.max(0, Number(sent || 0));
  const safeDeliveredRaw = Math.max(0, Number(delivered || 0));
  const safeRead = Math.max(0, Number(read || 0));
  const safeUniqueClickers = Math.max(0, Number(uniqueClickers || 0));
  const safeTotalClicks = Math.max(0, Number(totalClicks || 0));
  const safeOutcome = Math.max(0, Number(conversions || 0)) || Math.max(0, Number(leads || 0));

  // A user cannot click a CTA button without receiving & reading the message (handles WhatsApp read receipts turned off).
  const clickersWithoutReadReceipt = Math.max(0, safeUniqueClickers - safeRead);
  const effectiveRead = safeRead + clickersWithoutReadReceipt;
  const effectiveDelivered = Math.max(safeDeliveredRaw, safeUniqueClickers);

  return {
    sent_count: safeSent,
    delivered_count: safeDeliveredRaw,
    effective_delivered_count: effectiveDelivered,
    read_count: safeRead,
    effective_read_count: effectiveRead,
    clickers_without_read_receipt: clickersWithoutReadReceipt,
    unique_clickers: safeUniqueClickers,
    total_cta_clicks: safeTotalClicks,
    read_rate_pct: roundPct(effectiveRead, effectiveDelivered),
    read_to_cta_unique_pct: roundPct(safeUniqueClickers, effectiveRead),
    read_to_cta_total_pct: roundPct(safeTotalClicks, effectiveRead),
    delivered_to_cta_pct: roundPct(safeUniqueClickers, effectiveDelivered),
    cta_to_conversion_pct: roundPct(safeOutcome, safeUniqueClickers),
    read_receipts_gap: clickersWithoutReadReceipt > 0
  };
};

const MAX_CAMPAIGN_RECIPIENTS = Math.max(
  1000,
  parseInt(process.env.MAX_CAMPAIGN_RECIPIENTS || '45000', 10) || 45000
);

/**
 * Normalize audience recipient entries into externalized MarketingCampaignRecipient docs.
 */
const mapCampaignRecipientDocs = (campaignId, rawRecipients = [], channel = 'both', compactFn = null) => {
  const safeChannel = ['email', 'whatsapp', 'both'].includes(String(channel || '').toLowerCase())
    ? String(channel).toLowerCase()
    : 'both';
  return (Array.isArray(rawRecipients) ? rawRecipients : []).map((r) => {
    const cf = compactFn ? compactFn(r.custom_fields) : (r.custom_fields && typeof r.custom_fields === 'object' ? r.custom_fields : {});
    return {
      campaign_id: campaignId,
      epc_id: r.epc_id || null,
      lead_id: r.lead_id || null,
      segment_id: r.segment_id || null,
      segment_contact_id: r.segment_contact_id || null,
      custom_fields: cf,
      source_type: r.source_type || 'epc_account',
      name: r.name || '',
      phone: r.phone || '',
      email: r.email ? String(r.email).trim().toLowerCase() : '',
      state_name: r.state_name || cf.state_name || cf.state || '',
      district_name: r.district_name || cf.district_name || cf.district || '',
      cluster_name: r.cluster_name || cf.cluster_name || cf.cluster || '',
      assigned_bde_id: r.assigned_bde_id || null,
      channel: safeChannel,
      status: 'queued'
    };
  });
};

/**
 * Replace externalized campaign recipients in memory-lean chunks (handles 45,000+ rows cleanly).
 */
const replaceExternalRecipients = async (CampaignRecipientModel, campaignId, docs = [], chunkSize = 1000) => {
  await CampaignRecipientModel.deleteMany({ campaign_id: campaignId });
  if (!Array.isArray(docs) || docs.length === 0) return 0;
  let inserted = 0;
  for (let i = 0; i < docs.length; i += chunkSize) {
    const slice = docs.slice(i, i + chunkSize);
    await CampaignRecipientModel.insertMany(slice, { ordered: false });
    inserted += slice.length;
  }
  return inserted;
};

/**
 * Single source of truth for reconciling campaign stats & delivery_summary inside MongoDB.
 * Supports BOTH externalized `marketing_campaign_recipients` (45,000+ scale via indexed $group)
 * and legacy embedded `recipients[]` arrays ($filter + $size).
 */
const recomputeCampaignStatsViaAgg = async (
  CampaignModel,
  campaignId,
  CampaignRecipientModel = null,
  isExternal = null
) => {
  if (!CampaignModel || !campaignId) return null;

  let useExternal = isExternal;
  if (useExternal === null && CampaignRecipientModel) {
    const meta = await CampaignModel.findById(campaignId).select('recipients_storage').lean().catch(() => null);
    useExternal = meta?.recipients_storage === 'external';
  }

  if (useExternal && CampaignRecipientModel) {
    const sentArr = Array.from(SENT_STATUSES);
    const delivArr = Array.from(DELIVERED_STATUSES);
    const rows = await CampaignRecipientModel.aggregate([
      { $match: { campaign_id: campaignId } },
      {
        $group: {
          _id: null,
          queued: { $sum: { $cond: [{ $eq: ['$status', 'queued'] }, 1, 0] } },
          messages_sent: { $sum: { $cond: [{ $in: ['$status', sentArr] }, 1, 0] } },
          delivered: {
            $sum: {
              $cond: [
                { $or: [{ $in: ['$status', delivArr] }, { $ne: [{ $ifNull: ['$delivered_at', null] }, null] }] },
                1,
                0
              ]
            }
          },
          opened_or_read: {
            $sum: {
              $cond: [
                { $or: [{ $in: ['$status', ['read', 'opened']] }, { $ne: [{ $ifNull: ['$read_at', null] }, null] }] },
                1,
                0
              ]
            }
          },
          failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          unsubscribed: { $sum: { $cond: [{ $in: ['$status', ['unsubscribed', 'skipped_unsubscribed']] }, 1, 0] } },
          email_sent: {
            $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$email_message_id', ''] } }, 0] }, 1, 0] }
          },
          email_failed: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $strLenCP: { $ifNull: ['$email_message_id', ''] } }, 0] },
                    { $in: ['$channel', ['email', 'both']] },
                    { $eq: ['$status', 'failed'] }
                  ]
                },
                1,
                0
              ]
            }
          },
          wa_sent: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: [{ $strLenCP: { $ifNull: ['$wa_message_id', ''] } }, 0] },
                    { $ne: ['$status', 'failed'] }
                  ]
                },
                1,
                0
              ]
            }
          },
          wa_failed: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$channel', ['whatsapp', 'both']] },
                    { $eq: ['$status', 'failed'] }
                  ]
                },
                1,
                0
              ]
            }
          }
        }
      }
    ]).catch(() => []);

    const row = rows?.[0] || {};
    return {
      messages_sent: row.messages_sent || 0,
      delivered: row.delivered || 0,
      opened_or_read: row.opened_or_read || 0,
      failed: row.failed || 0,
      unsubscribed: row.unsubscribed || 0,
      queued: row.queued || 0,
      delivery_summary: {
        email_sent: row.email_sent || 0,
        email_failed: row.email_failed || 0,
        wa_sent: row.wa_sent || 0,
        wa_failed: row.wa_failed || 0,
        skipped_unsubscribed: row.unsubscribed || 0
      }
    };
  }

  const rows = await CampaignModel.aggregate([
    { $match: { _id: campaignId } },
    {
      $project: {
        queued: {
          $size: { $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $eq: ['$$r.status', 'queued'] } } }
        },
        messages_sent: {
          $size: { $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $in: ['$$r.status', Array.from(SENT_STATUSES)] } } }
        },
        delivered: {
          $size: {
            $filter: {
              input: { $ifNull: ['$recipients', []] },
              as: 'r',
              cond: { $or: [{ $in: ['$$r.status', Array.from(DELIVERED_STATUSES)] }, { $ne: [{ $ifNull: ['$$r.delivered_at', null] }, null] }] }
            }
          }
        },
        opened_or_read: {
          $size: {
            $filter: {
              input: { $ifNull: ['$recipients', []] },
              as: 'r',
              cond: { $or: [{ $in: ['$$r.status', ['read', 'opened']] }, { $ne: [{ $ifNull: ['$$r.read_at', null] }, null] }] }
            }
          }
        },
        failed: {
          $size: { $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $eq: ['$$r.status', 'failed'] } } }
        },
        unsubscribed: {
          $size: { $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $in: ['$$r.status', ['unsubscribed', 'skipped_unsubscribed']] } } }
        },
        email_sent: {
          $size: { $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $gt: [{ $strLenCP: { $ifNull: ['$$r.email_message_id', ''] } }, 0] } } }
        },
        email_failed: {
          $size: {
            $filter: {
              input: { $ifNull: ['$recipients', []] },
              as: 'r',
              cond: {
                $and: [
                  { $eq: [{ $strLenCP: { $ifNull: ['$$r.email_message_id', ''] } }, 0] },
                  { $in: ['$$r.channel', ['email', 'both']] },
                  { $eq: ['$$r.status', 'failed'] }
                ]
              }
            }
          }
        },
        wa_sent: {
          $size: {
            $filter: {
              input: { $ifNull: ['$recipients', []] },
              as: 'r',
              cond: {
                $and: [
                  { $gt: [{ $strLenCP: { $ifNull: ['$$r.wa_message_id', ''] } }, 0] },
                  { $ne: ['$$r.status', 'failed'] }
                ]
              }
            }
          }
        },
        wa_failed: {
          $size: {
            $filter: {
              input: { $ifNull: ['$recipients', []] },
              as: 'r',
              cond: {
                $and: [
                  { $in: ['$$r.channel', ['whatsapp', 'both']] },
                  { $eq: ['$$r.status', 'failed'] }
                ]
              }
            }
          }
        }
      }
    }
  ]).catch(() => []);

  const row = rows?.[0];
  if (!row) return null;
  return {
    messages_sent: row.messages_sent || 0,
    delivered: row.delivered || 0,
    opened_or_read: row.opened_or_read || 0,
    failed: row.failed || 0,
    unsubscribed: row.unsubscribed || 0,
    queued: row.queued || 0,
    delivery_summary: {
      email_sent: row.email_sent || 0,
      email_failed: row.email_failed || 0,
      wa_sent: row.wa_sent || 0,
      wa_failed: row.wa_failed || 0,
      skipped_unsubscribed: row.unsubscribed || 0
    }
  };
};

module.exports = {
  IST_OFFSET_MIN,
  IST_OFFSET_MS,
  MAX_CAMPAIGN_RECIPIENTS,
  ARCHIVABLE_CAMPAIGN_STATUSES,
  normalizePanelKey,
  buildPanelFilter,
  mapCampaignRecipientDocs,
  replaceExternalRecipients,
  recomputeCampaignStatsViaAgg,
  getPanelMeta,
  campaignMatchesPanel,
  getIstDateKey,
  parseHhMm,
  parseIstDateTime,
  computeNextRunAtUtc,
  STATUS_RANK,
  canAdvanceRecipientStatus,
  computeRecipientStats,
  computeConversionRatios
};
