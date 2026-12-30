const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

/**
 * Durable MongoDB-backed queue job for campaign & marketing dispatches.
 * Survives Node.js restarts/redeploys and prevents double-sends via atomic claims.
 */
const schema = new mongoose.Schema(
  {
    job_key: { type: String, required: true, unique: true, trim: true },
    job_type: {
      type: String,
      enum: ['campaign_recipient', 'direct_email'],
      default: 'campaign_recipient',
      index: true
    },
    campaign_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'marketing_campaigns',
      default: null,
      index: true
    },
    recipient_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    channel: {
      type: String,
      enum: ['email', 'whatsapp', 'both'],
      default: 'both'
    },
    target: { type: String, default: null, trim: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed', 'cancelled', 'skipped'],
      default: 'pending',
      index: true
    },
    attempt: { type: Number, default: 0 },
    max_attempts: { type: Number, default: 2 },
    worker_id: { type: String, default: null },
    locked_at: { type: Date, default: null, index: true },
    next_attempt_at: { type: Date, default: Date.now, index: true },
    completed_at: { type: Date, default: null },
    last_error: { type: String, default: null }
  },
  {
    collection: 'marketing_queue_jobs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

schema.index({ status: 1, next_attempt_at: 1, created_at: 1 });
schema.index({ campaign_id: 1, status: 1 });

module.exports = db.model('marketing_queue_jobs', schema);
