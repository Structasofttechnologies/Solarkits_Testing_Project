const EmailLog = require('./EmailLog');
const EmailAttempt = require('./EmailAttempt');
const EmailQuota = require('./EmailQuota');
const EmailUsage = require('./EmailUsage');
const EmailProvider = require('./EmailProvider');
const EmailPayment = require('./EmailPayment');
const EmailAlert = require('./EmailAlert');

const PROVIDER_QUOTA_DEFAULTS = [
  {
    provider: 'resend',
    display_name: 'Resend API Quota',
    plan_name: 'Resend Free Plan (100/day • 3,000/month)',
    plan_tier: 'free',
    daily_limit: 100,
    monthly_limit: 3000,
    allocated_limit: 3000,
    used_count: 0,
    remaining_count: 3000,
    reset_period: 'monthly',
    is_testing_mode: false,
    topup_url: 'https://resend.com/settings/billing',
    pricing_url: 'https://resend.com/pricing',
    low_quota_threshold: 20
  },
  {
    provider: 'aws_ses',
    display_name: 'AWS SES Free Sandbox Quota',
    plan_name: 'AWS SES Free Sandbox (200/24h)',
    plan_tier: 'free',
    daily_limit: 200,
    monthly_limit: 0,
    allocated_limit: 200,
    used_count: 0,
    remaining_count: 200,
    reset_period: 'rolling_24h',
    is_testing_mode: true,
    topup_url: 'https://console.aws.amazon.com/ses/home#/account',
    pricing_url: 'https://aws.amazon.com/ses/pricing/',
    low_quota_threshold: 40
  },
  {
    provider: 'smtp',
    display_name: 'SMTP Relay Quota (Backup)',
    plan_name: 'Gmail SMTP Relay (500/day Free Limit)',
    plan_tier: 'free',
    daily_limit: 500,
    monthly_limit: 0,
    allocated_limit: 500,
    used_count: 0,
    remaining_count: 500,
    reset_period: 'rolling_24h',
    is_testing_mode: true,
    topup_url: 'https://workspace.google.com/pricing',
    pricing_url: 'https://workspace.google.com/pricing',
    low_quota_threshold: 50
  }
];

/**
 * Ensures real quota policy configs exist for Resend, AWS SES, and SMTP without inserting fake usage or dummy invoices.
 */
async function seedInitialDataIfEmpty() {
  try {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    for (const def of PROVIDER_QUOTA_DEFAULTS) {
      await EmailQuota.findOneAndUpdate(
        { provider: def.provider },
        {
          $setOnInsert: {
            ...def,
            period_start: def.reset_period === 'monthly' ? monthStart : now,
            period_end: def.reset_period === 'monthly' ? monthEnd : null
          }
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn('[EmailManagement] ensureQuotaDefaults error (non-fatal):', err.message);
  }
}

module.exports = {
  EmailLog,
  EmailAttempt,
  EmailQuota,
  EmailUsage,
  EmailProvider,
  EmailPayment,
  EmailAlert,
  seedInitialDataIfEmpty
};
