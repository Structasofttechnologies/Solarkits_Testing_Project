const mongoose = require('mongoose');

const seoSyncLogSchema = new mongoose.Schema(
  {
    integrationId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoIntegration', required: true },
    provider: { type: String, required: true },
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', default: null },
    triggerType: { type: String, enum: ['manual', 'scheduled'], default: 'manual' },
    status: { type: String, enum: ['running', 'success', 'partial', 'failed'], default: 'running' },
    recordsProcessed: { type: Number, default: 0 },
    errorMessage: { type: String, default: '' },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_sync_logs' }
);

seoSyncLogSchema.index({ integrationId: 1, createdAt: -1 });

module.exports = mongoose.model('SeoSyncLog', seoSyncLogSchema);
