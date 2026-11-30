const { EmailQuota, seedInitialDataIfEmpty } = require('../models');
const { buildUnifiedProviderCards, normalizeCanonicalProvider } = require('./liveTelemetry.service');

/**
 * Quota Management Service — Live Resend / AWS SES / SMTP Quota Ledger
 */
class QuotaService {
  static async getQuotaOverview() {
    return buildUnifiedProviderCards();
  }

  static async updateQuotaConfig(
    provider,
    { allocated_limit, daily_limit, monthly_limit, low_quota_threshold, reset_period, topup_url, plan_name, plan_tier }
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

    quota.last_synced_at = new Date();
    await quota.save();
    const cards = await buildUnifiedProviderCards();
    return cards.find((c) => c.provider === canonical) || quota;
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
