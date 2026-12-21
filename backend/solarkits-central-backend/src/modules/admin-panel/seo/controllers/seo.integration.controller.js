const { SeoIntegration, SeoSyncLog } = require('../models');
const { ensureInitialSeoSetup } = require('../services/seoSeed.service');
const { syncIntegration } = require('../services/seoIntegrationSync.service');
const { hasGoogleOAuthEnv } = require('../utils/googleAuth.util');

const GOOGLE_PROVIDERS = ['google_search_console', 'google_analytics_4'];

function sanitizeIntegration(doc) {
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  if (obj.credentials) {
    obj.credentials = {
      hasApiKey: Boolean(obj.credentials.apiKey),
      hasAccessToken: Boolean(obj.credentials.accessToken),
      hasRefreshToken: Boolean(obj.credentials.refreshToken),
      hasClientId: Boolean(obj.credentials.clientId),
      tokenExpiry: obj.credentials.tokenExpiry || null,
    };
  }
  return obj;
}

exports.getIntegrations = async (req, res) => {
  try {
    await ensureInitialSeoSetup();
    const filter = {};
    if (req.query.websiteId && req.query.websiteId !== 'all') filter.websiteId = req.query.websiteId;
    const list = await SeoIntegration.find(filter)
      .populate('websiteId', 'name domain')
      .sort({ displayName: 1 });
    res.json({ status: 'success', data: list.map(sanitizeIntegration) });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.upsertIntegration = async (req, res) => {
  try {
    const { provider, websiteId = null, displayName, syncFrequency, config, credentials, status } = req.body;
    if (!provider) return res.status(400).json({ status: 'error', message: 'provider is required' });

    const existing = await SeoIntegration.findOne({ provider, websiteId: websiteId || null });
    const updatePayload = {
      provider,
      websiteId: websiteId || null,
      updatedBy: req.user?._id || null,
    };
    if (displayName) updatePayload.displayName = displayName;
    if (syncFrequency) updatePayload.syncFrequency = syncFrequency;
    if (status) updatePayload.status = status;
    if (config) updatePayload.config = { ...(existing?.config || {}), ...config };
    if (credentials) {
      updatePayload.credentials = { ...(existing?.credentials || {}), ...credentials };
      if (!status) updatePayload.status = 'connected';
    }
    // PageSpeed key comes from the server .env, so no key has to be typed in the panel.
    if (!status && !credentials && provider === 'google_pagespeed' && process.env.PAGESPEED_API_KEY) {
      updatePayload.status = 'connected';
    }
    // Google login comes from the server .env, so saving the site / property is enough to connect.
    if (!status && !credentials && config && GOOGLE_PROVIDERS.includes(provider) && hasGoogleOAuthEnv()) {
      updatePayload.status = 'connected';
    }

    const doc = await SeoIntegration.findOneAndUpdate(
      { provider, websiteId: websiteId || null },
      { $set: updatePayload },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    res.json({ status: 'success', data: sanitizeIntegration(doc) });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.disconnectIntegration = async (req, res) => {
  try {
    const doc = await SeoIntegration.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status: 'disconnected',
          'credentials.accessToken': '',
          'credentials.refreshToken': '',
          'credentials.apiKey': '',
          updatedBy: req.user?._id || null,
        },
      },
      { returnDocument: 'after' }
    );
    if (!doc) return res.status(404).json({ status: 'error', message: 'Integration not found' });
    res.json({ status: 'success', data: sanitizeIntegration(doc) });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.triggerSync = async (req, res) => {
  try {
    const result = await syncIntegration(req.params.id, {
      triggerType: 'manual',
      userId: req.user?._id || null,
    });
    res.json({ status: 'success', data: result });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.getSyncLogs = async (req, res) => {
  try {
    const filter = {};
    if (req.query.integrationId) filter.integrationId = req.query.integrationId;
    const logs = await SeoSyncLog.find(filter)
      .populate('websiteId', 'name domain')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ status: 'success', data: logs });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};