const { EmailQuota, seedInitialDataIfEmpty } = require('../models');
const { buildUnifiedProviderCards, normalizeCanonicalProvider } = require('./liveTelemetry.service');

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
    const cards = await buildUnifiedProviderCards();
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
    return quota;
  }
}

module.exports = QuotaService;
