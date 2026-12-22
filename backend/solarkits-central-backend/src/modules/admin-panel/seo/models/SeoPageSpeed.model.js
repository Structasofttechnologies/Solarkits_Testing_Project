const mongoose = require('mongoose');

const seoPageSpeedSchema = new mongoose.Schema(
    {
        websiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoWebsite', required: true },
        pageId: { type: mongoose.Schema.Types.ObjectId, ref: 'SeoPage', default: null },
        pageUrl: { type: String, required: true, trim: true },
        strategy: { type: String, enum: ['mobile', 'desktop'], required: true },
        date: { type: Date, required: true }, // one result per page, per device, per day

        // Lighthouse lab scores (0-100)
        performanceScore: { type: Number, default: null },
        seoScore: { type: Number, default: null },
        accessibilityScore: { type: Number, default: null },
        bestPracticesScore: { type: Number, default: null },

        // Lab metrics
        lcpMs: { type: Number, default: null },
        cls: { type: Number, default: null },
        tbtMs: { type: Number, default: null },
        fcpMs: { type: Number, default: null },
        speedIndexMs: { type: Number, default: null },

        // Real-user (CrUX) data, only present when Google has enough traffic data for the page
        fieldCategory: { type: String, default: '' }, // FAST | AVERAGE | SLOW
        fieldLcpMs: { type: Number, default: null },
        fieldCls: { type: Number, default: null },
        fieldInpMs: { type: Number, default: null },

        fetchedAt: { type: Date, default: Date.now },
    },
    { timestamps: true, collection: 'seo_pagespeed' }
);

seoPageSpeedSchema.index({ websiteId: 1, pageUrl: 1, strategy: 1, date: 1 }, { unique: true });
seoPageSpeedSchema.index({ websiteId: 1, strategy: 1, fetchedAt: -1 });

module.exports = mongoose.model('SeoPageSpeed', seoPageSpeedSchema);