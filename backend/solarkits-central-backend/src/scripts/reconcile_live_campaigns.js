/**
 * Safe reconciliation utility for stuck/out-of-sync marketing campaigns.
 * Defaults to DRY-RUN (read-only). Pass `--apply` to write reconciled stats &
 * IST `next_run_at` to MongoDB. Does NOT trigger WhatsApp/Email dispatches.
 *
 * Usage:
 *   node src/scripts/reconcile_live_campaigns.js --codes=SK-CAMP-2026-5650,SK-CAMP-2026-8478
 *   node src/scripts/reconcile_live_campaigns.js --codes=SK-CAMP-2026-5650,SK-CAMP-2026-8478 --apply
 */
const path = require('path');
const fs = require('fs');
const dns = require('dns');
try { dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']); } catch (_) {}

const envPath = path.join(__dirname, '../../.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
}

const mongoose = require('mongoose');
const { computeRecipientStats, computeNextRunAtUtc } = require('../modules/admin-panel/marketing/utils/campaignHelpers');

const isApply = process.argv.includes('--apply');
const codesArg = process.argv.find((a) => a.startsWith('--codes='));
const targetCodes = codesArg ? codesArg.split('=')[1].split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
const uriArg = process.env.MONGODB_URI;

async function main() {
  if (!uriArg) throw new Error('MONGODB_URI is required');
  await mongoose.connect(uriArg, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  const col = db.collection('marketing_campaigns');

  const query = targetCodes.length > 0
    ? { campaign_code: { $in: targetCodes } }
    : { status: 'running', is_archived: { $ne: true } };

  const camps = await col.find(query).toArray();
  console.log(`[Reconcile] Mode=${isApply ? 'APPLY' : 'DRY-RUN'} | DB=${db.databaseName} | Matched=${camps.length}`);

  for (const c of camps) {
    const recomputed = computeRecipientStats(c.recipients || []);
    const nextRunAt = c.send_mode === 'recurring'
      ? computeNextRunAtUtc({
          repeatFrequency: c.repeat_frequency || 'daily',
          repeatDay: c.repeat_day || 'Monday',
          sendTime: c.send_time || '10:00',
          baseDate: new Date(),
          allowSameDay: true
        })
      : null;

    console.log(`\n${c.campaign_code} (${c.campaign_name})`);
    console.log('  panel:', c.panel || 'epc_marketing', '| status:', c.status, '| send_mode:', c.send_mode, '| send_time:', c.send_time);
    console.log('  BEFORE stats:', JSON.stringify(c.stats));
    console.log('  AFTER  stats:', JSON.stringify({
      messages_sent: recomputed.messages_sent,
      delivered: recomputed.delivered,
      opened_or_read: recomputed.opened_or_read,
      failed: recomputed.failed,
      unsubscribed: recomputed.unsubscribed,
      queued_remaining: recomputed.queued
    }));
    console.log('  AFTER  delivery_summary:', JSON.stringify(recomputed.delivery_summary));
    if (nextRunAt) {
      console.log('  NEXT IST RUN:', nextRunAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), 'IST (UTC:', nextRunAt.toISOString(), ')');
    }

    if (isApply) {
      await col.updateOne(
        { _id: c._id },
        {
          $set: {
            'stats.messages_sent': recomputed.messages_sent,
            'stats.delivered': recomputed.delivered,
            'stats.opened_or_read': recomputed.opened_or_read,
            'stats.failed': recomputed.failed,
            'stats.unsubscribed': recomputed.unsubscribed,
            delivery_summary: recomputed.delivery_summary,
            ...(nextRunAt ? { next_run_at: nextRunAt } : {})
          }
        }
      );
      console.log('  -> UPDATED');
    }
  }

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('[Reconcile Error]:', err.message || err);
  process.exit(1);
});
