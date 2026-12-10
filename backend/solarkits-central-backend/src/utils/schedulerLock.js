const mongoose = require('mongoose');

const localRunningJobs = new Set();

/**
 * Prevents overlapping scheduler runs in-process AND across multiple backend instances
 * using a lightweight MongoDB `scheduler_locks` collection.
 */
async function withSchedulerLock(jobName, ttlMs, fn) {
  if (localRunningJobs.has(jobName)) return;
  if (mongoose.connection.readyState !== 1) return;

  localRunningJobs.add(jobName);
  try {
    const now = new Date();
    const lockUntil = new Date(now.getTime() + ttlMs);
    const col = mongoose.connection.collection('scheduler_locks');

    let acquired = false;
    try {
      const res = await col.findOneAndUpdate(
        {
          _id: jobName,
          $or: [{ locked_until: { $lt: now } }, { locked_until: { $exists: false } }]
        },
        { $set: { locked_until: lockUntil, locked_at: now } },
        { upsert: true, returnDocument: 'after' }
      );
      acquired = Boolean(res);
    } catch (err) {
      // E11000 duplicate key means another instance already holds the lock
      if (err?.code === 11000) return;
      throw err;
    }

    if (!acquired) return;
    await fn();
  } catch (err) {
    console.error(`[SchedulerLock:${jobName}] Error:`, err?.message || err);
  } finally {
    localRunningJobs.delete(jobName);
  }
}

module.exports = { withSchedulerLock };
