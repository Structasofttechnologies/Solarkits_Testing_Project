const cron = require('node-cron');
const { SeoIntegration } = require('../models');
const { syncIntegration } = require('./seoIntegrationSync.service');

const AUTO_PROVIDERS = ['google_search_console', 'google_analytics_4', 'google_pagespeed'];
let running = false;

/**
 * Runs every night at 02:00 IST so the 450 MB Node heap is not busy with daytime traffic.
 * Integrations set to "daily" or "hourly" run every night, "weekly" ones run on Mondays,
 * "manual" ones never run automatically.
 */
async function runNightlySeoSync() {
    if (running) {
        console.warn('[SEO sync] Previous run still in progress, skipping this one.');
        return;
    }
    running = true;
    try {
        const isMonday = new Date().getDay() === 1;
        const frequencies = isMonday ? ['hourly', 'daily', 'weekly'] : ['hourly', 'daily'];
        const integrations = await SeoIntegration.find({
            provider: { $in: AUTO_PROVIDERS },
            isActive: true,
            status: { $ne: 'disconnected' },
            syncFrequency: { $in: frequencies },
        }).select('_id provider displayName');

        for (const item of integrations) {
            try {
                const { recordsProcessed } = await syncIntegration(item._id, { triggerType: 'scheduled' });
                console.log(`[SEO sync] ${item.displayName}: ${recordsProcessed} rows`);
            } catch (err) {
                // syncIntegration already stores the error on the integration and in the sync log.
                console.warn(`[SEO sync] ${item.displayName} failed: ${err.message}`);
            }
        }
    } catch (err) {
        console.error('[SEO sync] Nightly run failed:', err.message);
    } finally {
        running = false;
    }
}

function initSeoSyncScheduler() {
    if (process.env.SEO_SYNC_CRON_DISABLED === 'true') {
        console.log('[SEO sync] Scheduler disabled by SEO_SYNC_CRON_DISABLED.');
        return;
    }
    cron.schedule('0 2 * * *', runNightlySeoSync, { timezone: 'Asia/Kolkata' });
    console.log('[SEO sync] Nightly scheduler started (02:00 IST).');
}

module.exports = { initSeoSyncScheduler, runNightlySeoSync };