const axios = require('axios');
const { SeoPage, SeoPageSpeed, SeoWebsite } = require('../models');
const { normalizePageUrl } = require('../utils/seoNormalize.util');

const PSI_URL = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const CONCURRENCY = 2;

function getApiKey(integration) {
    return process.env.PAGESPEED_API_KEY || integration?.credentials?.apiKey || '';
}

function getStrategies() {
    const list = String(process.env.PAGESPEED_STRATEGIES || 'mobile')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s === 'mobile' || s === 'desktop');
    return list.length ? list : ['mobile'];
}

function getPageLimit(triggerType) {
    const fromEnv = Number(process.env.PAGESPEED_PAGES_PER_RUN);
    if (fromEnv > 0) return fromEnv;
    // A manual "Sync now" waits on an HTTP request, so keep it short. The nightly run can do more.
    return triggerType === 'scheduled' ? 20 : 6;
}

// Home page of every website first, then its active pages.
async function pickPages(limit) {
    const websites = await SeoWebsite.find({}, '_id baseUrl domain').lean();
    const picked = [];
    const seen = new Set();
    const add = (websiteId, rawUrl, pageId = null) => {
        const norm = normalizePageUrl(rawUrl);
        if (!norm || seen.has(norm.url)) return;
        seen.add(norm.url);
        picked.push({ websiteId, pageId, url: norm.url });
    };

    for (const w of websites) add(w._id, w.baseUrl || `https://${w.domain}`);
    const pages = await SeoPage.find({ isActive: true }, '_id websiteId url').sort({ updatedAt: -1 }).lean();
    for (const p of pages) {
        if (picked.length >= limit) break;
        add(p.websiteId, p.url, p._id);
    }
    return picked.slice(0, limit);
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pct = (score) => (typeof score === 'number' ? Math.round(score * 100) : null);

function parseResult(data) {
    const lh = data?.lighthouseResult || {};
    const cat = lh.categories || {};
    const audits = lh.audits || {};
    const field = data?.loadingExperience || {};
    const fm = field.metrics || {};
    const cls = num(audits['cumulative-layout-shift']?.numericValue);
    const fieldCls = num(fm.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile);

    return {
        performanceScore: pct(cat.performance?.score),
        seoScore: pct(cat.seo?.score),
        accessibilityScore: pct(cat.accessibility?.score),
        bestPracticesScore: pct(cat['best-practices']?.score),
        lcpMs: num(audits['largest-contentful-paint']?.numericValue),
        cls: cls === null ? null : Math.round(cls * 1000) / 1000,
        tbtMs: num(audits['total-blocking-time']?.numericValue),
        fcpMs: num(audits['first-contentful-paint']?.numericValue),
        speedIndexMs: num(audits['speed-index']?.numericValue),
        fieldCategory: field.overall_category || '',
        fieldLcpMs: num(fm.LARGEST_CONTENTFUL_PAINT_MS?.percentile),
        fieldCls: fieldCls === null ? null : fieldCls / 100, // Google sends CLS multiplied by 100
        fieldInpMs: num(fm.INTERACTION_TO_NEXT_PAINT?.percentile),
    };
}

async function runOnce(url, strategy, apiKey) {
    const params = new URLSearchParams();
    params.append('url', url);
    params.append('strategy', strategy);
    ['performance', 'seo', 'accessibility', 'best-practices'].forEach((c) => params.append('category', c));
    params.append('key', apiKey);
    const resp = await axios.get(`${PSI_URL}?${params.toString()}`, { timeout: 90000 });
    return parseResult(resp.data);
}

async function runWithRetry(url, strategy, apiKey) {
    try {
        return await runOnce(url, strategy, apiKey);
    } catch (err) {
        const status = err?.response?.status;
        // Retry once for temporary Google/network trouble. Quota (429) and bad requests are not retried.
        if (status >= 500 || err.code === 'ECONNABORTED' || err.code === 'ECONNRESET') {
            await new Promise((r) => setTimeout(r, 3000));
            return runOnce(url, strategy, apiKey);
        }
        throw err;
    }
}

function readableError(err) {
    const status = err?.response?.status;
    const msg = err?.response?.data?.error?.message || err.message;
    if (status === 429) return 'PageSpeed API quota is over for now. Try again later.';
    if (status === 403) return `PageSpeed API key is not allowed (enable PageSpeed Insights API and check key restrictions). ${msg}`;
    if (status === 400) return `PageSpeed could not test this URL: ${msg}`;
    return msg;
}

async function syncPageSpeed(integration, { triggerType = 'manual' } = {}) {
    const apiKey = getApiKey(integration);
    if (!apiKey) {
        throw new Error('PageSpeed API key is missing. Set PAGESPEED_API_KEY in the backend .env.');
    }

    const pages = await pickPages(getPageLimit(triggerType));
    if (!pages.length) throw new Error('No websites or pages found to test. Add a website first.');

    const jobs = [];
    for (const p of pages) for (const strategy of getStrategies()) jobs.push({ ...p, strategy });

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const errors = [];
    let saved = 0;
    let next = 0;

    const worker = async () => {
        while (next < jobs.length) {
            const job = jobs[next++];
            try {
                const result = await runWithRetry(job.url, job.strategy, apiKey);
                await SeoPageSpeed.updateOne(
                    { websiteId: job.websiteId, pageUrl: job.url, strategy: job.strategy, date: today },
                    { $set: { ...result, pageId: job.pageId, fetchedAt: new Date() } },
                    { upsert: true }
                );
                saved += 1;
            } catch (err) {
                const message = readableError(err);
                errors.push(`${job.url} (${job.strategy}): ${message}`);
                // Quota is shared by every job, so stop early instead of failing them one by one.
                if (err?.response?.status === 429) {
                    next = jobs.length;
                }
            }
        }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    if (saved === 0) throw new Error(errors[0] || 'PageSpeed returned no results.');
    if (errors.length) console.warn(`[PageSpeed] ${errors.length} of ${jobs.length} tests failed. First: ${errors[0]}`);
    return saved;
}

// Latest result for each page + device.
async function getLatestPageSpeed({ websiteId, strategy } = {}) {
    const mongoose = require('mongoose');
    const match = {};
    if (websiteId && websiteId !== 'all' && mongoose.Types.ObjectId.isValid(websiteId)) {
        match.websiteId = new mongoose.Types.ObjectId(websiteId);
    }
    if (strategy) match.strategy = strategy;

    const items = await SeoPageSpeed.aggregate([
        { $match: match },
        { $sort: { fetchedAt: -1 } },
        { $group: { _id: { pageUrl: '$pageUrl', strategy: '$strategy', websiteId: '$websiteId' }, doc: { $first: '$$ROOT' } } },
        { $replaceRoot: { newRoot: '$doc' } },
        { $sort: { performanceScore: 1 } },
    ]);

    const summary = {};
    for (const s of ['mobile', 'desktop']) {
        const rows = items.filter((i) => i.strategy === s && i.performanceScore !== null);
        summary[s] = {
            pagesTested: rows.length,
            averageScore: rows.length ? Math.round(rows.reduce((a, r) => a + r.performanceScore, 0) / rows.length) : null,
            good: rows.filter((r) => r.performanceScore >= 90).length,
            needsWork: rows.filter((r) => r.performanceScore >= 50 && r.performanceScore < 90).length,
            poor: rows.filter((r) => r.performanceScore < 50).length,
        };
    }
    return { summary, items };
}

module.exports = { syncPageSpeed, getLatestPageSpeed };