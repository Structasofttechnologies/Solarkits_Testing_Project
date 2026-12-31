const cron = require('node-cron');
const { MarketingCampaign } = require('../models');
const campaignService = require('./campaign.service');
const { withSchedulerLock } = require('../../../../utils/schedulerLock');

let isSchedulerRunning = false;
let isTickInFlight = false;

const runSchedulerTick = async () => {
  if (isTickInFlight) return;
  isTickInFlight = true;
  try {
    await withSchedulerLock('marketing_campaign_scheduler', 55000, async () => {
    const now = new Date();

    // 1. Auto-launch due scheduled campaigns (exclude archived; check both next_run_at and legacy start_date)
    const dueCampaigns = await MarketingCampaign.find({
      status: 'scheduled',
      is_archived: { $ne: true },
      $or: [
        { next_run_at: { $lte: now } },
        { next_run_at: null, start_date: { $lte: now } }
      ]
    })
      .select('_id campaign_name campaign_code panel send_mode send_time repeat_frequency')
      .limit(10);

    for (const camp of dueCampaigns) {
      console.log(`⏰ [CRON SCHEDULER] Launching due campaign: "${camp.campaign_name}" (${camp.campaign_code})`);
      await campaignService.launchCampaign(camp._id, { skipInitialAudienceRefresh: true }).catch((err) => {
        console.error(`Scheduler launch error for ${camp._id}:`, err.message);
      });
    }

    // 2. Auto-recover any stuck `running` campaigns / crashed worker locks
    if (process.env.DISABLE_CAMPAIGN_AUTO_RECOVERY !== 'true' && typeof campaignService.recoverStuckCampaigns === 'function') {
      await campaignService.recoverStuckCampaigns().catch((err) => {
        console.warn('[RecoveryScheduler] Warning:', err.message);
      });
    }

    // 3. Process due multi-step automation follow-ups
    if (typeof campaignService.processDueAutomationSteps === 'function') {
      await campaignService.processDueAutomationSteps().catch(() => {});
    }
    });
  } catch (err) {
    console.error('Scheduler scan error:', err.message);
  } finally {
    isTickInFlight = false;
  }
};

const initScheduler = () => {
  if (isSchedulerRunning) return;
  isSchedulerRunning = true;

  // Startup recovery after DB settles (resumes any interrupted in-progress campaigns immediately)
  const bootTimer = setTimeout(() => {
    runSchedulerTick().catch(() => {});
  }, 8000);
  if (typeof bootTimer.unref === 'function') bootTimer.unref();

  // Run every minute strictly in Asia/Kolkata timezone
  cron.schedule('* * * * *', () => {
    runSchedulerTick().catch(() => {});
  }, { timezone: 'Asia/Kolkata' });
};

module.exports = {
  initScheduler,
  runSchedulerTick
};
