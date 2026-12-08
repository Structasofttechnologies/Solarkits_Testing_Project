const mongoose = require('mongoose');

const seoIntegrationSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: [
        'google_search_console',
        'google_analytics_4',
        'google_pagespeed',
        'website_cms',
        'seo_rank_provider',
        'website_crawler',
        'google_business_profile',
        'solarkits_crm',
      ],
      required: true,
    },
    displayName: { type: String, required: true, trim: true },
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', default: null },
    status: {
      type: String,
      enum: ['connected', 'disconnected', 'error'],
      default: 'disconnected',
    },
    syncFrequency: {
      type: String,
      enum: ['hourly', 'daily', 'weekly', 'manual'],
      default: 'daily',
    },
    config: {
      siteUrl: { type: String, trim: true, default: '' },
      propertyId: { type: String, trim: true, default: '' },
      apiEndpoint: { type: String, trim: true, default: '' },
      accountEmail: { type: String, trim: true, default: '' },
    },
    credentials: {
      apiKey: { type: String, default: '' },
      accessToken: { type: String, default: '' },
      refreshToken: { type: String, default: '' },
      clientId: { type: String, default: '' },
      clientSecret: { type: String, default: '' },
      tokenExpiry: { type: Date, default: null },
    },
    lastSyncAt: { type: Date, default: null },
    lastSyncStatus: {
      type: String,
      enum: ['success', 'partial', 'failed', 'never'],
      default: 'never',
    },
    lastError: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CmsUser', default: null },
  },
  { timestamps: true, collection: 'seo_integrations' }
);

seoIntegrationSchema.index({ provider: 1, websiteId: 1 }, { unique: true });

module.exports = mongoose.model('SeoIntegration', seoIntegrationSchema);
