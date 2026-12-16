const { EmailQuota, EmailQuotaRequest, seedInitialDataIfEmpty } = require('../models');
const { MarketingPlatformConfig, MarketingDeliveryLog } = require('../../marketing/models');
const { buildUnifiedProviderCards, invalidateProviderCardsCache, normalizeCanonicalProvider } = require('./liveTelemetry.service');

/**
 * Quota Management Service — Live Resend / AWS SES / SMTP Quota Ledger
 */
class QuotaService {
  static async getQuotaOverview(panelFilter = '') {
    return buildUnifiedProviderCards(panelFilter);
  }

  static async updateQuotaConfig(
    provider,
    { allocated_limit, daily_limit, monthly_limit, low_quota_threshold, reset_period, topup_url, plan_name, plan_tier, is_panel_split_enabled, panel_allocations }
  ) {
    await seedInitialDataIfEmpty();
    const canonical = normalizeCanonicalProvider(provider);
    const quota = await EmailQuota.findOne({ provider: canonical });
    if (!quota) {
      throw new Error(`Quota record for provider '${provider}' not found.`);
    }

    if (daily_limit !== undefined && daily_limit !== '') {
      quota.daily_limit = Math.max(0, Number(daily_limit));
    }
    if (monthly_limit !== undefined && monthly_limit !== '') {
      quota.monthly_limit = Math.max(0, Number(monthly_limit));
      quota.allocated_limit = quota.monthly_limit;
    } else if (allocated_limit !== undefined && allocated_limit !== '') {
      const val = Math.max(0, Number(allocated_limit));
      quota.allocated_limit = val;
      if (quota.reset_period === 'rolling_24h') {
        quota.daily_limit = val;
      } else {
        quota.monthly_limit = val;
      }
    }
    if (low_quota_threshold !== undefined && low_quota_threshold !== '') {
      quota.low_quota_threshold = Math.max(0, Number(low_quota_threshold));
    }
    if (reset_period) {
      quota.reset_period = reset_period;
    }
    if (plan_tier && ['free', 'paid'].includes(plan_tier)) {
      quota.plan_tier = plan_tier;
      quota.is_testing_mode = plan_tier === 'free' && ['aws_ses', 'smtp'].includes(canonical);
    }
    if (topup_url !== undefined) {
      quota.topup_url = String(topup_url || '').trim();
    }
    if (plan_name !== undefined && String(plan_name).trim()) {
      quota.plan_name = String(plan_name).trim();
    }
    if (is_panel_split_enabled !== undefined) {
      quota.is_panel_split_enabled = Boolean(is_panel_split_enabled);
    }
    if (panel_allocations && typeof panel_allocations === 'object') {
      const lmAlloc = Math.max(0, Number(panel_allocations.lead_marketing?.allocated_limit ?? quota.panel_allocations?.lead_marketing?.allocated_limit ?? 0));
      const epcAlloc = Math.max(0, Number(panel_allocations.epc_marketing?.allocated_limit ?? quota.panel_allocations?.epc_marketing?.allocated_limit ?? 0));
      const totalCap = Number(quota.monthly_limit || quota.allocated_limit || 0);
      if (totalCap > 0 && lmAlloc + epcAlloc > totalCap) {
        throw new Error(`Combined Lead Marketing (${lmAlloc}) + EPC Marketing (${epcAlloc}) quota cannot exceed total provider limit (${totalCap}).`);
      }
      quota.panel_allocations = {
        lead_marketing: {
          allocated_limit: lmAlloc,
          used_count: Number(quota.panel_allocations?.lead_marketing?.used_count || 0)
        },
        epc_marketing: {
          allocated_limit: epcAlloc,
          used_count: Number(quota.panel_allocations?.epc_marketing?.used_count || 0)
        }
      };
      if (lmAlloc > 0 || epcAlloc > 0) {
        quota.is_panel_split_enabled = true;
      }
    }

    quota.last_synced_at = new Date();
    await quota.save();
    invalidateProviderCardsCache();
    const cards = await buildUnifiedProviderCards('', { forceRefresh: true });
    return cards.find((c) => c.provider === canonical) || quota;
  }

  static async checkPanelQuotaAvailable(provider, panel, requiredCount = 1) {
    if (!panel || !['lead_marketing', 'epc_marketing'].includes(panel)) {
      return { allowed: true };
    }
    await seedInitialDataIfEmpty();
    const canonical = normalizeCanonicalProvider(provider || 'resend');
    const cards = await buildUnifiedProviderCards(panel);
    const card = cards.find((c) => c.provider === canonical) || cards.find((c) => c.is_primary_active) || cards[0];
    if (!card || !card.is_panel_split_enabled) {
      return { allowed: true };
    }
    const pStats = card.panel_allocations?.[panel];
    if (!pStats) {
      return { allowed: true };
    }
    const remaining = Number(pStats.remaining_count || 0);
    if (remaining <= 0 || remaining < Number(requiredCount || 1)) {
      const panelTitle = panel === 'lead_marketing' ? 'Lead Marketing' : 'EPC Marketing';
      return {
        allowed: false,
        code: 'PANEL_QUOTA_EXHAUSTED',
        panel,
        provider: canonical,
        allocated_limit: pStats.allocated_limit,
        used_count: pStats.used_count,
        remaining_count: remaining,
        message: `Aapka ${panelTitle} Email Quota khatam ho gaya hai (Remaining: ${remaining} of ${pStats.allocated_limit}). Kripya Email Quota & Usage me jakar quota allocate ya top-up karein.`
      };
    }
    return { allowed: true, remaining_count: remaining, allocated_limit: pStats.allocated_limit };
  }

  static async incrementPanelUsage(provider, panel, count = 1) {
    if (!panel || !['lead_marketing', 'epc_marketing'].includes(panel)) return;
    const canonical = normalizeCanonicalProvider(provider || 'resend');
    const incField = `panel_allocations.${panel}.used_count`;
    await EmailQuota.findOneAndUpdate(
      { provider: canonical },
      { $inc: { [incField]: Number(count || 1) }, $set: { last_synced_at: new Date() } }
    ).catch(() => { });
  }

  static async resetQuotaUsage(provider) {
    await seedInitialDataIfEmpty();
    const canonical = normalizeCanonicalProvider(provider);
    const quota = await EmailQuota.findOne({ provider: canonical });
    if (!quota) throw new Error(`Provider '${provider}' quota not found.`);

    quota.used_count = 0;
    quota.remaining_count = quota.allocated_limit;
    quota.is_low_quota_alert_sent = false;
    quota.period_start = new Date();
    quota.last_synced_at = new Date();
    await quota.save();
    invalidateProviderCardsCache();
    return quota;
  }

  static async checkWhatsAppPanelQuotaAvailable(panel, requiredCount = 1) {
    if (!panel || !['lead_marketing', 'epc_marketing'].includes(panel)) {
      return { allowed: true };
    }
    const cfg = await MarketingPlatformConfig.findOne({ config_key: 'global' }).lean();
    const wq = cfg?.wa_quota || {};
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const effectiveSince = wq.last_reset_at && new Date(wq.last_reset_at) > monthStart
      ? new Date(wq.last_reset_at)
      : monthStart;

    const epcUsed = await MarketingDeliveryLog.countDocuments({
      channel: 'whatsapp',
      status: { $in: ['sent', 'delivered', 'opened', 'clicked'] },
      dispatched_at: { $gte: effectiveSince }
    });

    let leadUsed = 0;
    try {
      const { LeadCampaignRecipient } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema');
      leadUsed = await LeadCampaignRecipient.countDocuments({
        channel: 'whatsapp',
        status: { $in: ['sent', 'delivered', 'clicked', 'converted'] },
        sent_at: { $gte: effectiveSince }
      });
    } catch (_) {
      // Optional lead marketing schema
    }

    const panelTitle = panel === 'lead_marketing' ? 'Lead Marketing' : 'EPC Marketing';
    const need = Math.max(1, Number(requiredCount || 1));

    if (wq.is_panel_split_enabled) {
      const allocated = Number(wq.panel_allocations?.[panel]?.allocated_limit || 0);
      const used = panel === 'epc_marketing' ? epcUsed : leadUsed;
      const remaining = Math.max(0, allocated - used);
      if (remaining <= 0 || remaining < need) {
        return {
          allowed: false,
          code: 'PANEL_QUOTA_EXHAUSTED',
          channel: 'whatsapp',
          panel,
          provider: 'meta_cloud_api',
          allocated_limit: allocated,
          used_count: used,
          remaining_count: remaining,
          message: `Aapka ${panelTitle} WhatsApp (Meta) Quota khatam ho gaya hai (Remaining: ${remaining} of ${allocated}). Kripya WhatsApp Quota & Usage me jakar Admin se credits request karein.`
        };
      }
      return { allowed: true, channel: 'whatsapp', remaining_count: remaining, allocated_limit: allocated };
    }

    const globalLimit = Number(wq.allocated_limit || 0);
    if (globalLimit > 0) {
      const totalUsed = epcUsed + leadUsed;
      const globalRemaining = Math.max(0, globalLimit - totalUsed);
      if (globalRemaining <= 0 || globalRemaining < need) {
        return {
          allowed: false,
          code: 'PANEL_QUOTA_EXHAUSTED',
          channel: 'whatsapp',
          panel,
          provider: 'meta_cloud_api',
          allocated_limit: globalLimit,
          used_count: totalUsed,
          remaining_count: globalRemaining,
          message: `Aapka WhatsApp (Meta) Quota khatam ho gaya hai (Remaining: ${globalRemaining} of ${globalLimit}). Kripya WhatsApp Quota & Usage me jakar Admin se credits request karein.`
        };
      }
    }
    return { allowed: true, channel: 'whatsapp' };
  }

  static async createCreditRequest({ panel, channel = 'email', provider = '', requested_credits, reason = '', requested_by = {} }) {
    if (!['epc_marketing', 'lead_marketing'].includes(panel)) {
      throw new Error('Invalid panel for credit request.');
    }
    const ch = channel === 'whatsapp' ? 'whatsapp' : 'email';
    const credits = Math.floor(Number(requested_credits || 0));
    if (!Number.isFinite(credits) || credits <= 0) {
      throw new Error('Please enter a valid positive number of credits to request.');
    }
    const canonical = ch === 'whatsapp' ? 'meta_cloud_api' : normalizeCanonicalProvider(provider || 'resend');
    const doc = await EmailQuotaRequest.create({
      panel,
      channel: ch,
      provider: canonical,
      requested_credits: credits,
      reason: String(reason || '').trim(),
      status: 'pending',
      requested_by: {
        user_id: String(requested_by.user_id || ''),
        name: String(requested_by.name || ''),
        email: String(requested_by.email || ''),
        role: String(requested_by.role || '')
      }
    });
    return doc;
  }

  static async listCreditRequests({ panel = '', channel = '', status = '', limit = 50 } = {}) {
    const query = {};
    if (panel && ['epc_marketing', 'lead_marketing'].includes(panel)) {
      query.panel = panel;
    }
    if (channel && ['email', 'whatsapp'].includes(channel)) {
      query.channel = channel;
    }
    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      query.status = status;
    }
    return EmailQuotaRequest.find(query)
      .sort({ created_at: -1 })
      .limit(Math.min(100, Math.max(1, Number(limit) || 50)))
      .lean();
  }

  static async reviewCreditRequest(requestId, { action, approved_credits, admin_note = '', reviewed_by = {} }) {
    const reqDoc = await EmailQuotaRequest.findById(requestId);
    if (!reqDoc) {
      throw new Error('Credit request not found.');
    }
    if (reqDoc.status !== 'pending') {
      throw new Error(`This request has already been ${reqDoc.status}.`);
    }
    if (!['approve', 'reject'].includes(action)) {
      throw new Error("Action must be 'approve' or 'reject'.");
    }

    if (action === 'reject') {
      reqDoc.status = 'rejected';
      reqDoc.admin_note = String(admin_note || '').trim();
      reqDoc.reviewed_by = {
        user_id: String(reviewed_by.user_id || ''),
        name: String(reviewed_by.name || ''),
        email: String(reviewed_by.email || '')
      };
      reqDoc.reviewed_at = new Date();
      await reqDoc.save();
      return { request: reqDoc, quota: null };
    }

    const creditsToAdd = Math.floor(
      Number(approved_credits !== undefined && approved_credits !== '' ? approved_credits : reqDoc.requested_credits)
    );
    if (!Number.isFinite(creditsToAdd) || creditsToAdd <= 0) {
      throw new Error('Approved credits must be greater than 0.');
    }

    if (reqDoc.channel === 'whatsapp') {
      const cfg = await MarketingPlatformConfig.findOneAndUpdate(
        { config_key: 'global' },
        { $setOnInsert: { config_key: 'global' } },
        { new: true, upsert: true }
      ).lean();
      const wq = cfg?.wa_quota || {};
      const currentPanelAlloc = Number(wq.panel_allocations?.[reqDoc.panel]?.allocated_limit || 0);
      const otherPanel = reqDoc.panel === 'epc_marketing' ? 'lead_marketing' : 'epc_marketing';
      const otherPanelAlloc = Number(wq.panel_allocations?.[otherPanel]?.allocated_limit || 0);
      const newPanelAlloc = currentPanelAlloc + creditsToAdd;
      const totalCap = Number(wq.allocated_limit || 0);

      if (totalCap > 0 && newPanelAlloc + otherPanelAlloc > totalCap) {
        throw new Error(
          `Cannot allocate +${creditsToAdd.toLocaleString()} WhatsApp credits: ${reqDoc.panel === 'epc_marketing' ? 'EPC' : 'Lead'} (${newPanelAlloc.toLocaleString()}) + ${otherPanel === 'epc_marketing' ? 'EPC' : 'Lead'} (${otherPanelAlloc.toLocaleString()}) exceeds total WhatsApp limit (${totalCap.toLocaleString()}).`
        );
      }

      await MarketingPlatformConfig.findOneAndUpdate(
        { config_key: 'global' },
        {
          $set: {
            'wa_quota.is_panel_split_enabled': true,
            [`wa_quota.panel_allocations.${reqDoc.panel}.allocated_limit`]: newPanelAlloc
          }
        },
        { new: true, upsert: true }
      );

      reqDoc.status = 'approved';
      reqDoc.approved_credits = creditsToAdd;
      reqDoc.admin_note = String(admin_note || '').trim();
      reqDoc.reviewed_by = {
        user_id: String(reviewed_by.user_id || ''),
        name: String(reviewed_by.name || ''),
        email: String(reviewed_by.email || '')
      };
      reqDoc.reviewed_at = new Date();
      await reqDoc.save();
      return { request: reqDoc, quota: null };
    }

    await seedInitialDataIfEmpty();
    const canonical = normalizeCanonicalProvider(reqDoc.provider || 'resend');
    const quota = await EmailQuota.findOne({ provider: canonical });
    if (!quota) {
      throw new Error(`Quota record for provider '${canonical}' not found.`);
    }

    const currentPanelAlloc = Number(quota.panel_allocations?.[reqDoc.panel]?.allocated_limit || 0);
    const otherPanel = reqDoc.panel === 'epc_marketing' ? 'lead_marketing' : 'epc_marketing';
    const otherPanelAlloc = Number(quota.panel_allocations?.[otherPanel]?.allocated_limit || 0);
    const newPanelAlloc = currentPanelAlloc + creditsToAdd;
    const totalCap = Number(quota.monthly_limit || quota.allocated_limit || 0);

    if (totalCap > 0 && newPanelAlloc + otherPanelAlloc > totalCap) {
      throw new Error(
        `Cannot allocate +${creditsToAdd.toLocaleString()} credits: ${reqDoc.panel === 'epc_marketing' ? 'EPC' : 'Lead'} (${newPanelAlloc.toLocaleString()}) + ${otherPanel === 'epc_marketing' ? 'EPC' : 'Lead'} (${otherPanelAlloc.toLocaleString()}) exceeds total provider limit (${totalCap.toLocaleString()}).`
      );
    }

    quota.is_panel_split_enabled = true;
    quota.panel_allocations = {
      lead_marketing: {
        allocated_limit: reqDoc.panel === 'lead_marketing' ? newPanelAlloc : otherPanelAlloc,
        used_count: Number(quota.panel_allocations?.lead_marketing?.used_count || 0)
      },
      epc_marketing: {
        allocated_limit: reqDoc.panel === 'epc_marketing' ? newPanelAlloc : otherPanelAlloc,
        used_count: Number(quota.panel_allocations?.epc_marketing?.used_count || 0)
      }
    };
    quota.last_synced_at = new Date();
    await quota.save();
    invalidateProviderCardsCache();

    reqDoc.status = 'approved';
    reqDoc.approved_credits = creditsToAdd;
    reqDoc.admin_note = String(admin_note || '').trim();
    reqDoc.reviewed_by = {
      user_id: String(reviewed_by.user_id || ''),
      name: String(reviewed_by.name || ''),
      email: String(reviewed_by.email || '')
    };
    reqDoc.reviewed_at = new Date();
    await reqDoc.save();

    const cards = await buildUnifiedProviderCards('', { forceRefresh: true });
    return {
      request: reqDoc,
      quota: cards.find((c) => c.provider === canonical) || quota
    };
  }
}

module.exports = QuotaService;
