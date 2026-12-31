/**
 * Durable MongoDB-backed dispatch queue for Campaigns + backward-compatible
 * in-memory FIFO queue for standalone ad-hoc email tasks.
 *
 * Key guarantees:
 * - Campaign jobs are persisted in `marketing_queue_jobs` before sending, so
 *   server restarts/redeploys/crashes never drop remaining queued recipients.
 * - Jobs are claimed atomically via `findOneAndUpdate` to prevent double sends.
 * - Bounded concurrency speeds up large WhatsApp batches (e.g. 400+ recipients)
 *   without overloading Meta API or exhausting container RAM.
 * - Graceful shutdown stops claiming new jobs immediately, leaving pending work
 *   intact in MongoDB for automatic startup recovery.
 */
const os = require('os');
const mongoose = require('mongoose');
const emailService = require('./email.service');
const { MarketingQueueJob, MarketingCampaign, MarketingCampaignRecipient, MarketingDeliveryLog } = require('../models');
const { getIstDateKey } = require('../utils/campaignHelpers');

const NON_RETRYABLE_CODES = new Set([
  'INVALID_RECIPIENT',
  'INVALID_PHONE',
  'NO_EMAIL_PROVIDER_CONFIGURED',
  'MISSING_RESEND_KEY',
  'RESEND_KEY_DECRYPT_ERROR',
  'MISSING_SMTP_CREDENTIALS',
  'MISSING_META_CREDENTIALS',
  'SENDER_NOT_AVAILABLE',
  'SENDER_CONFIG_ERROR',
  'OPTED_OUT',
  'QUIET_HOURS',
  'META_131042',
  '131042',
  'META_131049',
  '131049',
  'META_FREQUENCY_CAP_BACKOFF',
  'DAILY_NUMBER_CAP_REACHED'
]);

const isNonRetryableCode = (code) => NON_RETRYABLE_CODES.has(String(code || '').trim());

const RATE_LIMIT_CODES = new Set([
  'HTTP_429',
  'rate_limit_exceeded',
  'too_many_requests',
  'META_130429',
  'META_80007',
  'META_131056'
]);

const TRANSIENT_NETWORK_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ESOCKET',
  'ECONNECTION',
  'SMTP_421',
  'SMTP_450',
  'SMTP_451',
  'SMTP_452'
]);

class EmailQueueService {
  constructor() {
    this.queue = [];
    this.recentHistory = [];
    this.isProcessing = false;
    this.isPersistentRunning = false;
    this.shuttingDown = false;
    this.workerId = `${os.hostname()}_${process.pid}_${Math.random().toString(36).slice(2, 7)}`;
    this.concurrency = Math.max(1, Math.min(25, parseInt(process.env.EMAIL_QUEUE_CONCURRENCY || process.env.WA_QUEUE_CONCURRENCY || '4', 10)));
    this.rateLimitDelayMs = Math.max(20, parseInt(process.env.QUEUE_RATE_LIMIT_DELAY_MS || process.env.EMAIL_RATE_LIMIT_DELAY_MS || '150', 10));
    this._cooldownUntil = 0;
    this._finalizerCheckState = new Map();
    this.stats = {
      totalQueued: 0,
      totalSent: 0,
      totalFailed: 0,
      lastProcessedAt: null,
      lastError: null
    };
    this.redisConfigured = !!(process.env.REDIS_URL || process.env.REDIS_HOST);
    this._campaignJobRunner = null;
    this._campaignFinalizer = null;
    this._kickPending = false;
  }

  registerCampaignHandlers({ runJob, finalizeCampaign }) {
    if (typeof runJob === 'function') this._campaignJobRunner = runJob;
    if (typeof finalizeCampaign === 'function') this._campaignFinalizer = finalizeCampaign;
  }

  requestShutdown() {
    this.shuttingDown = true;
  }

  _recordHistory(entry) {
    this.recentHistory.unshift(entry);
    if (this.recentHistory.length > 50) {
      this.recentHistory.length = 50;
    }
  }

  /**
   * Persist campaign recipient dispatch jobs into MongoDB (idempotent upsert)
   * and trigger the durable worker loop.
   */
  async enqueueCampaignJobs(campaignId, recipients = [], runNumber = 1) {
    if (!campaignId || !Array.isArray(recipients) || recipients.length === 0) {
      return { success: true, queuedCount: 0 };
    }

    const campObjId = new mongoose.Types.ObjectId(String(campaignId));
    const now = new Date();
    const ops = recipients.map((rec) => {
      const recObjId = new mongoose.Types.ObjectId(String(rec._id));
      const jobKey = `camp:${String(campObjId)}:r${Number(runNumber || 1)}:${String(recObjId)}`;
      return {
        updateOne: {
          filter: { job_key: jobKey },
          update: {
            $setOnInsert: {
              job_key: jobKey,
              job_type: 'campaign_recipient',
              campaign_id: campObjId,
              recipient_id: recObjId,
              channel: rec.channel || 'whatsapp',
              target: rec.email || rec.phone || String(recObjId),
              payload: { run_number: Number(runNumber || 1) },
              status: 'pending',
              attempt: 0,
              max_attempts: 5,
              next_attempt_at: now
            }
          },
          upsert: true
        }
      };
    });

    // Chunk bulkWrite into batches of 1,000 so 45,000+ lead launches stay lean on RAM & Mongo wire size
    const CHUNK_SIZE = 1000;
    let inserted = 0;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const slice = ops.slice(i, i + CHUNK_SIZE);
      const bulkRes = await MarketingQueueJob.bulkWrite(slice, { ordered: false });
      inserted += (bulkRes?.upsertedCount || 0);
    }
    this.stats.totalQueued += inserted;
    console.log(`📥 [MARKETING_QUEUE] Persisted ${inserted}/${ops.length} durable job(s) for campaign ${campaignId} (run ${runNumber})`);

    this.kick();
    return {
      success: true,
      queuedCount: ops.length,
      insertedCount: inserted
    };
  }

  /**
   * Kick the durable MongoDB queue worker loop.
   */
  kick() {
    if (this.shuttingDown || !this._campaignJobRunner) return;
    if (this.isPersistentRunning) {
      this._kickPending = true;
      return;
    }
    this._runPersistentLoop().catch((err) => {
      console.error('❌ [MARKETING_QUEUE] Persistent loop error:', err.message);
      this.isPersistentRunning = false;
    });
  }

  async _claimNextJob() {
    if (this.shuttingDown) return null;
    const now = new Date();
    return MarketingQueueJob.findOneAndUpdate(
      {
        job_type: 'campaign_recipient',
        status: 'pending',
        next_attempt_at: { $lte: now }
      },
      {
        $set: {
          status: 'processing',
          locked_at: now,
          worker_id: this.workerId
        },
        $inc: { attempt: 1 }
      },
      {
        sort: { next_attempt_at: 1, created_at: 1 },
        new: true
      }
    ).lean();
  }

  async _executePersistentJob(jobDoc) {
    const campIdStr = jobDoc.campaign_id ? String(jobDoc.campaign_id) : null;
    const targetLabel = jobDoc.target || String(jobDoc.recipient_id || jobDoc._id);
    try {
      const result = await this._campaignJobRunner(jobDoc);

      if (result && result.cancelled) {
        await MarketingQueueJob.updateOne(
          { _id: jobDoc._id },
          { $set: { status: 'cancelled', locked_at: null, completed_at: new Date(), last_error: result.reason || 'Campaign stopped/paused' } }
        ).catch(() => {});
        this._recordHistory({ id: String(jobDoc._id), campaignId: campIdStr, target: targetLabel, status: 'cancelled', timestamp: new Date() });
        return { campaignId: campIdStr, result };
      }

      if (result && result.skipped) {
        await MarketingQueueJob.updateOne(
          { _id: jobDoc._id },
          { $set: { status: 'skipped', locked_at: null, completed_at: new Date(), last_error: result.reason || null } }
        ).catch(() => {});
        return { campaignId: campIdStr, result };
      }

      if (result && result.success) {
        this.stats.totalSent += 1;
        this.stats.lastProcessedAt = new Date();
        await MarketingQueueJob.updateOne(
          { _id: jobDoc._id },
          { $set: { status: 'completed', locked_at: null, completed_at: new Date(), last_error: null } }
        ).catch(() => {});
        this._recordHistory({
          id: String(jobDoc._id),
          campaignId: campIdStr,
          target: targetLabel,
          provider: result.provider || null,
          status: 'completed',
          timestamp: new Date()
        });
        return { campaignId: campIdStr, result };
      }

      const errMsg = result?.error || 'Dispatch failed';
      const errCode = result?.errorCode || 'DISPATCH_FAILED';
      const isRateLimit = RATE_LIMIT_CODES.has(errCode) || /rate.?limit|too many requests|throttl/i.test(errMsg);
      const isTransient = TRANSIENT_NETWORK_CODES.has(errCode) || isRateLimit;
      const attemptNum = Number(jobDoc.attempt || 1);
      const effectiveMaxAttempts = isTransient ? Math.max(5, Number(jobDoc.max_attempts || 5)) : Number(jobDoc.max_attempts || 3);
      const canRetry = !isNonRetryableCode(errCode) && attemptNum < effectiveMaxAttempts;

      if (canRetry) {
        const retrySec = result?.retryAfterSec
          ? Math.min(180, Math.max(5, Number(result.retryAfterSec)))
          : isRateLimit
            ? Math.min(180, 15 * Math.pow(2, Math.max(0, attemptNum - 1)))
            : Math.min(60, 8 * Math.pow(2, Math.max(0, attemptNum - 1)));
        if (isRateLimit) {
          this._cooldownUntil = Math.max(this._cooldownUntil || 0, Date.now() + Math.min(30, retrySec) * 1000);
          console.warn(`⏳ [MARKETING_QUEUE] Rate-limited (${errCode}) — cooling down workers & retrying job ${jobDoc._id} in ${retrySec}s (attempt ${attemptNum}/${effectiveMaxAttempts})`);
        }
        const retryAt = new Date(Date.now() + retrySec * 1000);
        await MarketingQueueJob.updateOne(
          { _id: jobDoc._id },
          { $set: { status: 'pending', locked_at: null, next_attempt_at: retryAt, last_error: errMsg } }
        ).catch(() => {});
        return { campaignId: campIdStr, retry: true };
      }

      this.stats.totalFailed += 1;
      this.stats.lastProcessedAt = new Date();
      this.stats.lastError = errMsg;
      await MarketingQueueJob.updateOne(
        { _id: jobDoc._id },
        { $set: { status: 'failed', locked_at: null, completed_at: new Date(), last_error: errMsg } }
      ).catch(() => {});
      this._recordHistory({
        id: String(jobDoc._id),
        campaignId: campIdStr,
        target: targetLabel,
        provider: result?.provider || null,
        status: 'failed',
        error: errMsg,
        timestamp: new Date()
      });
      return { campaignId: campIdStr, result };
    } catch (err) {
      const errMsg = err?.message || 'Unexpected worker error';
      const canRetry = Number(jobDoc.attempt || 1) < Number(jobDoc.max_attempts || 2);
      if (canRetry && !this.shuttingDown) {
        await MarketingQueueJob.updateOne(
          { _id: jobDoc._id },
          { $set: { status: 'pending', locked_at: null, next_attempt_at: new Date(Date.now() + 10000), last_error: errMsg } }
        ).catch(() => {});
        return { campaignId: campIdStr, retry: true };
      }
      this.stats.totalFailed += 1;
      this.stats.lastProcessedAt = new Date();
      this.stats.lastError = errMsg;
      await MarketingQueueJob.updateOne(
        { _id: jobDoc._id },
        { $set: { status: 'failed', locked_at: null, completed_at: new Date(), last_error: errMsg } }
      ).catch(() => {});
      this._recordHistory({
        id: String(jobDoc._id),
        campaignId: campIdStr,
        target: targetLabel,
        status: 'failed',
        error: errMsg,
        timestamp: new Date()
      });
      return { campaignId: campIdStr, error: errMsg };
    }
  }

  async _runPersistentLoop() {
    this.isPersistentRunning = true;
    try {
      while (!this.shuttingDown) {
        const waitCooldownMs = (this._cooldownUntil || 0) - Date.now();
        if (waitCooldownMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(waitCooldownMs, 5000)));
          continue;
        }
        this._kickPending = false;
        const batch = [];
        for (let i = 0; i < this.concurrency; i += 1) {
          const claimed = await this._claimNextJob();
          if (!claimed) break;
          batch.push(claimed);
        }

        if (batch.length === 0) {
          if (this._kickPending) continue;
          break;
        }

        const outcomes = await Promise.allSettled(batch.map((jobDoc) => this._executePersistentJob(jobDoc)));
        const touchedCampaignIds = new Set();
        for (const o of outcomes) {
          if (o.status === 'fulfilled' && o.value?.campaignId) {
            touchedCampaignIds.add(o.value.campaignId);
          }
        }

        if (this._campaignFinalizer && touchedCampaignIds.size > 0) {
          const isLowBatch = batch.length < this.concurrency;
          const nowMs = Date.now();
          for (const cid of touchedCampaignIds) {
            const st = this._finalizerCheckState.get(cid) || { count: 0, lastAt: 0 };
            st.count += 1;
            const shouldCheck = isLowBatch || st.count >= 25 || (nowMs - st.lastAt) >= 8000;
            if (!shouldCheck) {
              this._finalizerCheckState.set(cid, st);
              continue;
            }
            st.count = 0;
            st.lastAt = nowMs;
            this._finalizerCheckState.set(cid, st);
            const activeLeft = await MarketingQueueJob.countDocuments({
              campaign_id: new mongoose.Types.ObjectId(cid),
              status: { $in: ['pending', 'processing'] }
            }).catch(() => 1);
            if (activeLeft === 0) {
              this._finalizerCheckState.delete(cid);
              await this._campaignFinalizer(cid).catch((err) => {
                console.warn(`⚠️ [MARKETING_QUEUE] Finalizer warning for ${cid}:`, err.message);
              });
            }
          }
        }

        if (!this.shuttingDown && this.rateLimitDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.rateLimitDelayMs));
        }
      }
    } finally {
      this.isPersistentRunning = false;
      if (this._kickPending && !this.shuttingDown) {
        setImmediate(() => this.kick());
      }
    }
  }

  /**
   * Reclaim stale `processing` locks left behind by a crashed/restarted worker.
   */
  async reclaimStaleLocks(staleMs = 5 * 60 * 1000) {
    const cutoff = new Date(Date.now() - staleMs);
    const res = await MarketingQueueJob.updateMany(
      { status: 'processing', locked_at: { $lte: cutoff } },
      { $set: { status: 'pending', locked_at: null, worker_id: null, next_attempt_at: new Date() } }
    ).catch(() => ({ modifiedCount: 0 }));
    if (res?.modifiedCount > 0) {
      console.log(`🔄 [MARKETING_QUEUE] Reclaimed ${res.modifiedCount} stale processing lock(s)`);
    }
    return res?.modifiedCount || 0;
  }

  /**
   * Legacy FIFO enqueue for ad-hoc direct emails (non-campaign).
   */
  async enqueue(tasks) {
    const taskList = Array.isArray(tasks) ? tasks : [tasks];
    for (const task of taskList) {
      const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const queueItem = {
        id: jobId,
        campaignId: task.campaignId ? String(task.campaignId) : null,
        task,
        status: 'queued',
        enqueuedAt: new Date(),
        retryCount: 0,
        maxRetries: task.maxRetries !== undefined ? Number(task.maxRetries) : 1
      };
      this.queue.push(queueItem);
      this.stats.totalQueued++;
    }
    if (!this.isProcessing) {
      this.processNext();
    }
    return {
      success: true,
      queuedCount: taskList.length,
      currentQueueLength: this.queue.length
    };
  }

  async processNext() {
    if (this.queue.length === 0 || this.shuttingDown) {
      this.isProcessing = false;
      return;
    }

    this.isProcessing = true;
    const currentJob = this.queue.shift();

    try {
      currentJob.status = 'processing';
      const targetLabel = currentJob.task.to || currentJob.task.phone || currentJob.id;
      let result;
      if (typeof currentJob.task.run === 'function') {
        result = await currentJob.task.run(currentJob);
      } else {
        result = await emailService.sendEmail({
          senderId: currentJob.task.senderId,
          purpose: currentJob.task.purpose,
          to: currentJob.task.to,
          subject: currentJob.task.subject,
          htmlContent: currentJob.task.htmlContent,
          variables: currentJob.task.variables || {},
          trackingUrl: currentJob.task.trackingUrl,
          unsubscribeUrl: currentJob.task.unsubscribeUrl,
          campaignId: currentJob.task.campaignId || null,
          templateId: currentJob.task.templateId || null,
          epcId: currentJob.task.epcId || null,
          leadId: currentJob.task.leadId || null,
          recipientName: currentJob.task.recipientName || null,
          sourceType: currentJob.task.sourceType || (currentJob.retryCount > 0 ? 'queue_retry' : 'campaign'),
          jobId: currentJob.id,
          attempt: currentJob.retryCount + 1
        });
      }

      if (result && result.cancelled) {
        currentJob.status = 'cancelled';
      } else if (result && result.skipped) {
        currentJob.status = 'skipped';
        if (typeof currentJob.task.onComplete === 'function') {
          try { await currentJob.task.onComplete(result, currentJob); } catch (_) { }
        }
      } else if (result && result.success) {
        currentJob.status = 'completed';
        this.stats.totalSent++;
        this.stats.lastProcessedAt = new Date();
        this._recordHistory({ id: currentJob.id, campaignId: currentJob.campaignId, target: targetLabel, provider: result.provider || null, status: 'completed', timestamp: new Date() });
        if (typeof currentJob.task.onSuccess === 'function') {
          try { await currentJob.task.onSuccess(result, currentJob); } catch (_) { }
        }
        if (typeof currentJob.task.onComplete === 'function') {
          try { await currentJob.task.onComplete(result, currentJob); } catch (_) { }
        }
      } else {
        const err = new Error(result?.error || 'Dispatch failed');
        err.code = result?.errorCode || 'DISPATCH_FAILED';
        err.result = result;
        throw err;
      }
    } catch (error) {
      const targetLabel = currentJob.task.to || currentJob.task.phone || currentJob.id;
      const canRetry = !NON_RETRYABLE_CODES.has(error.code) && currentJob.retryCount < currentJob.maxRetries;
      if (canRetry) {
        currentJob.retryCount++;
        this.queue.push(currentJob);
      } else {
        currentJob.status = 'failed';
        this.stats.totalFailed++;
        this.stats.lastProcessedAt = new Date();
        this.stats.lastError = error.message;
        this._recordHistory({ id: currentJob.id, campaignId: currentJob.campaignId, target: targetLabel, provider: error.result?.provider || null, status: 'failed', error: error.message, timestamp: new Date() });
        if (typeof currentJob.task.onFailure === 'function') {
          try { await currentJob.task.onFailure(error, currentJob); } catch (_) { }
        }
        if (typeof currentJob.task.onComplete === 'function') {
          try { await currentJob.task.onComplete(error.result || { success: false, error: error.message }, currentJob); } catch (_) { }
        }
      }
    } finally {
      await new Promise((resolve) => setTimeout(resolve, this.rateLimitDelayMs));
      setImmediate(() => this.processNext());
    }
  }

  /**
   * Cancel pending jobs for a paused/cancelled/archived campaign in BOTH DB and memory.
   */
  clearCampaignJobs(campaignId) {
    if (!campaignId) return { removed: 0 };
    const idStr = String(campaignId);
    const before = this.queue.length;
    this.queue = this.queue.filter((item) => item.campaignId !== idStr);
    const removed = before - this.queue.length;

    if (mongoose.Types.ObjectId.isValid(idStr) && mongoose.connection.readyState === 1) {
      MarketingQueueJob.updateMany(
        { campaign_id: new mongoose.Types.ObjectId(idStr), status: 'pending' },
        { $set: { status: 'cancelled', locked_at: null, completed_at: new Date(), last_error: 'Campaign paused/cancelled' } }
      ).catch(() => {});
    }
    return { removed };
  }

  /**
   * Live DB-backed queue health stats (survives restarts; never shows bogus 0s).
   */
  async getLiveStats() {
    const base = this.getStats();
    if (mongoose.connection.readyState !== 1) return base;

    try {
      const istTodayStart = new Date(`${getIstDateKey(new Date())}T00:00:00+05:30`);
      const [pendingDb, processingDb, runningCampaignDocs, sentToday, failedToday] = await Promise.all([
        MarketingQueueJob.countDocuments({ status: 'pending' }),
        MarketingQueueJob.countDocuments({ status: 'processing' }),
        MarketingCampaign.find({ status: 'running', is_archived: { $ne: true } })
          .select('_id recipients_storage')
          .lean()
          .catch(() => []),
        MarketingDeliveryLog.countDocuments({
          source_type: 'campaign',
          status: { $in: ['sent', 'delivered'] },
          dispatched_at: { $gte: istTodayStart }
        }).catch(() => 0),
        MarketingDeliveryLog.countDocuments({
          source_type: 'campaign',
          status: 'failed',
          dispatched_at: { $gte: istTodayStart }
        }).catch(() => 0)
      ]);
      const runningCampaigns = runningCampaignDocs.length;
      const extRunningIds = runningCampaignDocs.filter((c) => c.recipients_storage === 'external').map((c) => c._id);
      const embRunningIds = runningCampaignDocs.filter((c) => c.recipients_storage !== 'external').map((c) => c._id);
      const [extQueued, embQueuedAgg] = await Promise.all([
        extRunningIds.length > 0 && MarketingCampaignRecipient
          ? MarketingCampaignRecipient.countDocuments({ campaign_id: { $in: extRunningIds }, status: 'queued' }).catch(() => 0)
          : 0,
        embRunningIds.length > 0
          ? MarketingCampaign.aggregate([
            { $match: { _id: { $in: embRunningIds } } },
            {
              $project: {
                cnt: {
                  $size: {
                    $filter: {
                      input: { $ifNull: ['$recipients', []] },
                      as: 'r',
                      cond: { $eq: ['$$r.status', 'queued'] }
                    }
                  }
                }
              }
            },
            { $group: { _id: null, cnt: { $sum: '$cnt' } } }
          ]).catch(() => [])
          : []
      ]);

      const queuedRecipients = (extQueued || 0) + (embQueuedAgg?.[0]?.cnt || 0);
      const effectivePending = Math.max(pendingDb + processingDb + this.queue.length, queuedRecipients);

      return {
        ...base,
        durable: true,
        isProcessing: this.isPersistentRunning || this.isProcessing || processingDb > 0,
        pendingInQueue: effectivePending,
        pendingDbJobs: pendingDb,
        processingDbJobs: processingDb,
        runningCampaigns,
        queuedRecipients,
        stats: {
          ...base.stats,
          totalSent: Math.max(base.stats.totalSent, sentToday),
          totalFailed: Math.max(base.stats.totalFailed, failedToday),
          sentToday,
          failedToday
        }
      };
    } catch (_) {
      return base;
    }
  }

  getStats() {
    return {
      isProcessing: this.isPersistentRunning || this.isProcessing,
      pendingInQueue: this.queue.length,
      rateLimitDelayMs: this.rateLimitDelayMs,
      concurrency: this.concurrency,
      stats: this.stats,
      recentHistory: this.recentHistory.slice(0, 20),
      redisConfigured: this.redisConfigured,
      durable: true
    };
  }

  clearQueue() {
    const droppedCount = this.queue.length;
    this.queue = [];
    this.isProcessing = false;
    return { success: true, droppedCount };
  }
}

module.exports = new EmailQueueService();
