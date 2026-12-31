const axios = require('axios');
const { SeoIntegration, SeoSyncLog, SeoPage, SeoPageAnalytics, SeoStateAnalytics, SeoWebsite, SeoKeywordRanking } = require('../models');
const { getGoogleAccessToken } = require('../utils/googleAuth.util');
const { syncPageSpeed } = require('./seoPageSpeed.service');
const { toIso2, normalizePageUrl, hostFromDomain, normalizeIndiaStateName } = require('../utils/seoNormalize.util');

// Keeps the Node heap (started with --max-old-space-size=450) safe on big syncs.
const MAX_ROWS_PER_SYNC = 25000;
const GSC_PAGE_SIZE = 5000;
const GA4_PAGE_SIZE = 10000;

/**
 * Fetches and parses URLs from a website's sitemap.xml to populate SeoPage.
 */
async function importPagesFromSitemap(websiteId, userId = null) {
  const website = await SeoWebsite.findById(websiteId);
  if (!website) throw new Error('Website not found');

  const sitemapUrl = website.sitemapUrl || `${website.baseUrl.replace(/\/$/, '')}/sitemap.xml`;
  const response = await axios.get(sitemapUrl, { timeout: 15000 });
  const xml = typeof response.data === 'string' ? response.data : '';

  const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/gi)].map((m) => m[1].trim());
  const uniqueUrls = [...new Set(locMatches)].filter((u) => u.startsWith('http'));

  let created = 0;
  let skipped = 0;

  for (const rawUrl of uniqueUrls.slice(0, 500)) {
    try {
      const parsed = new URL(rawUrl);
      const path = parsed.pathname || '/';
      const category = inferCategoryFromPath(path);

      const res = await SeoPage.updateOne(
        { websiteId: website._id, url: rawUrl, countryCode: website.defaultCountryCode || 'IN' },
        {
          $setOnInsert: {
            websiteId: website._id,
            countryCode: website.defaultCountryCode || 'IN',
            url: rawUrl,
            path,
            pageCategory: category,
            createdBy: userId,
          },
        },
        { upsert: true }
      );
      if (res.upsertedCount > 0) created += 1;
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }

  website.lastSyncedAt = new Date();
  await website.save();

  return { sitemapUrl, found: uniqueUrls.length, created, skipped };
}

function inferCategoryFromPath(path = '/') {
  const lower = path.toLowerCase();
  if (lower === '/' || lower === '') return 'home';
  if (lower.includes('/blog') || lower.includes('/article') || lower.includes('/news')) return 'blog';
  if (lower.includes('/kit')) return 'kit';
  if (lower.includes('/product') || lower.includes('/shop')) return 'product';
  if (lower.includes('/industry')) return 'industry';
  if (lower.includes('/category') || lower.includes('/collection')) return 'category';
  return 'landing_page';
}

/**
 * Runs a real sync for Google Search Console or GA4 using the OAuth refresh token (auto-renewing).
 * Never fabricates metrics if credentials are missing or an API returns an error.
 */
async function syncIntegration(integrationId, { triggerType = 'manual', userId = null } = {}) {
  const integration = await SeoIntegration.findById(integrationId);
  if (!integration) throw new Error('Integration not found');
  if (integration.status === 'disconnected') {
    throw new Error('Integration is disconnected. Connect credentials before syncing.');
  }

  const log = await SeoSyncLog.create({
    integrationId: integration._id,
    provider: integration.provider,
    websiteId: integration.websiteId,
    triggerType,
    status: 'running',
    triggeredBy: userId,
  });

  try {
    let recordsProcessed = 0;

    if (integration.provider === 'google_search_console') {
      recordsProcessed = await syncGoogleSearchConsole(integration);
    } else if (integration.provider === 'google_analytics_4') {
      recordsProcessed = await syncGoogleAnalytics4(integration);
    } else if (integration.provider === 'google_pagespeed') {
      recordsProcessed = await syncPageSpeed(integration, { triggerType });
    } else if (integration.provider === 'website_cms' && integration.websiteId) {
      const res = await importPagesFromSitemap(integration.websiteId, userId);
      recordsProcessed = res.created;
    } else {
      throw new Error(`Sync handler for ${integration.provider} requires provider configuration or activates in a later phase.`);
    }

    integration.lastSyncAt = new Date();
    integration.lastSyncStatus = 'success';
    integration.lastError = '';
    integration.status = 'connected';
    await integration.save();

    log.status = 'success';
    log.recordsProcessed = recordsProcessed;
    log.completedAt = new Date();
    await log.save();

    return { log, recordsProcessed };
  } catch (err) {
    const errMsg = err?.response?.data?.error?.message || err.message || 'Sync failed';
    integration.lastSyncAt = new Date();
    integration.lastSyncStatus = 'failed';
    integration.lastError = errMsg;
    integration.status = 'error';
    await integration.save();

    log.status = 'failed';
    log.errorMessage = errMsg;
    log.completedAt = new Date();
    await log.save();

    throw new Error(errMsg);
  }
}

// host -> websiteId, so one Search Console / GA4 property can feed the main site, store and franchise sites.
async function buildWebsiteLookup(integration) {
  const websites = await SeoWebsite.find({}, '_id domain baseUrl').lean();
  const hostToWebsite = new Map();
  for (const w of websites) {
    const host = hostFromDomain(w.domain || w.baseUrl);
    if (host) hostToWebsite.set(host, w._id);
  }
  return hostToWebsite;
}

// "websiteId|normalizedUrl" -> pageId, so analytics rows link to the SeoPage record.
async function buildPageLookup() {
  const pages = await SeoPage.find({}, '_id websiteId url').lean();
  const map = new Map();
  for (const p of pages) {
    const n = normalizePageUrl(p.url);
    if (n) map.set(`${p.websiteId}|${n.url}`, p._id);
  }
  return map;
}

function resolveWebsiteId(host, hostToWebsite, integration) {
  if (hostToWebsite.has(host)) return hostToWebsite.get(host);
  // No website registered for this host (for example a staging URL): skip it.
  // If no websites are registered at all, fall back to the integration's own website.
  if (hostToWebsite.size === 0) return integration.websiteId || null;
  return null;
}

async function writeAnalytics(map, source, integration, pageLookup) {
  const ops = [];
  let written = 0;

  const flush = async () => {
    if (!ops.length) return;
    await SeoPageAnalytics.bulkWrite(ops.splice(0, ops.length), { ordered: false });
  };

  for (const entry of map.values()) {
    const pageId = pageLookup.get(`${entry.websiteId}|${entry.pageUrl}`) || null;
    const $set = { syncedAt: new Date() };
    if (pageId) $set.pageId = pageId;

    if (source === 'gsc') {
      $set.impressions = entry.impressions;
      $set.clicks = entry.clicks;
      $set.ctr = entry.impressions > 0 ? Math.round((entry.clicks / entry.impressions) * 10000) / 100 : 0;
      $set.avgPosition =
        entry.impressions > 0 ? Math.round((entry.positionWeighted / entry.impressions) * 10) / 10 : 0;
    } else {
      $set.organicVisitors = entry.visitors;
      $set.sessions = entry.sessions;
      $set.enquiries = entry.conversions;
      if (entry.deviceBreakdown) {
        $set.deviceBreakdown = {
          desktop: entry.deviceBreakdown.desktop || 0,
          mobile: entry.deviceBreakdown.mobile || 0,
          tablet: entry.deviceBreakdown.tablet || 0,
        };
      }
    }

    ops.push({
      updateOne: {
        filter: {
          websiteId: entry.websiteId,
          pageUrl: entry.pageUrl,
          countryCode: entry.countryCode,
          date: entry.date,
          granularity: 'daily',
          source,
        },
        update: { $set },
        upsert: true,
      },
    });
    written += 1;
    if (ops.length >= 500) await flush();
  }
  await flush();
  return written;
}

async function syncGoogleSearchConsole(integration) {
  const siteUrl = integration.config?.siteUrl;
  if (!siteUrl) throw new Error('Google Search Console siteUrl is required (for example sc-domain:solarkits.in).');
  const token = await getGoogleAccessToken(integration);

  // First sync pulls 30 days, later syncs refresh the last 7 (Search Console data arrives 2-3 days late).
  const days = integration.lastSyncAt ? 7 : 30;
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - days);
  const fmt = (d) => d.toISOString().slice(0, 10);

  const apiUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const [hostToWebsite, pageLookup] = await Promise.all([buildWebsiteLookup(integration), buildPageLookup()]);
  const grouped = new Map();

  for (let startRow = 0; startRow < MAX_ROWS_PER_SYNC; startRow += GSC_PAGE_SIZE) {
    const resp = await axios.post(
      apiUrl,
      {
        startDate: fmt(start),
        endDate: fmt(end),
        dimensions: ['page', 'country', 'date'],
        rowLimit: GSC_PAGE_SIZE,
        startRow,
      },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 30000 }
    );

    const rows = resp.data?.rows || [];
    for (const row of rows) {
      const [rawUrl, country3, dateStr] = row.keys || [];
      const norm = normalizePageUrl(rawUrl);
      if (!norm || !dateStr) continue;
      const websiteId = resolveWebsiteId(norm.host, hostToWebsite, integration);
      if (!websiteId) continue;

      const countryCode = toIso2(country3);
      const key = `${websiteId}|${norm.url}|${countryCode}|${dateStr}`;
      const entry =
        grouped.get(key) ||
        {
          websiteId,
          pageUrl: norm.url,
          countryCode,
          date: new Date(dateStr),
          impressions: 0,
          clicks: 0,
          positionWeighted: 0,
        };
      const impressions = row.impressions || 0;
      entry.impressions += impressions;
      entry.clicks += row.clicks || 0;
      entry.positionWeighted += (row.position || 0) * impressions;
      grouped.set(key, entry);
    }
    if (rows.length < GSC_PAGE_SIZE) break;
  }

  const written = await writeAnalytics(grouped, 'gsc', integration, pageLookup);

  // Enrich existing GSC rows with real distinct query-position counts (non-fatal)
  try {
    await syncGscKeywordCounts({ apiUrl, token, startDate: fmt(start), endDate: fmt(end), hostToWebsite, integration });
  } catch (kwErr) {
    console.warn('[SEO GSC] Keyword count enrichment skipped:', kwErr.message);
  }

  return written;
}

async function syncGscKeywordCounts({ apiUrl, token, startDate, endDate, hostToWebsite, integration }) {
  const byPageCountry = new Map();
  const kwOps = [];
  const flushKeywords = async () => {
    if (!kwOps.length) return;
    await SeoKeywordRanking.bulkWrite(kwOps.splice(0, kwOps.length), { ordered: false });
  };

  for (let startRow = 0; startRow < MAX_ROWS_PER_SYNC; startRow += GSC_PAGE_SIZE) {
    const resp = await axios.post(
      apiUrl,
      {
        startDate,
        endDate,
        dimensions: ['page', 'country', 'query'],
        rowLimit: GSC_PAGE_SIZE,
        startRow,
      },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 30000 }
    );

    const rows = resp.data?.rows || [];
    for (const row of rows) {
      const [rawUrl, country3, rawQuery] = row.keys || [];
      const norm = normalizePageUrl(rawUrl);
      if (!norm) continue;
      const websiteId = resolveWebsiteId(norm.host, hostToWebsite, integration);
      if (!websiteId) continue;

      const countryCode = toIso2(country3);
      const pos = Number(row.position || 0);
      const clicks = Number(row.clicks || 0);
      const impressions = Number(row.impressions || 0);
      const ctr = impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0;
      const queryText = String(rawQuery || '').trim();

      if (queryText) {
        kwOps.push({
          updateOne: {
            filter: { websiteId, pageUrl: norm.url, countryCode, query: queryText },
            update: {
              $set: {
                clicks,
                impressions,
                ctr,
                position: Math.round(pos * 10) / 10,
                syncedAt: new Date(),
              },
            },
            upsert: true,
          },
        });
        if (kwOps.length >= 500) await flushKeywords();
      }

      const key = `${websiteId}|${norm.url}|${countryCode}`;
      const bucket = byPageCountry.get(key) || {
        websiteId,
        pageUrl: norm.url,
        countryCode,
        top3: 0,
        top10: 0,
        top20: 0,
        total: 0,
      };
      bucket.total += 1;
      if (pos > 0 && pos <= 3) bucket.top3 += 1;
      if (pos > 0 && pos <= 10) bucket.top10 += 1;
      if (pos > 0 && pos <= 20) bucket.top20 += 1;
      byPageCountry.set(key, bucket);
    }
    if (rows.length < GSC_PAGE_SIZE) break;
  }

  await flushKeywords();

  const ops = [];
  for (const b of byPageCountry.values()) {
    ops.push({
      updateOne: {
        filter: {
          websiteId: b.websiteId,
          pageUrl: b.pageUrl,
          countryCode: b.countryCode,
          granularity: 'daily',
          source: 'gsc',
        },
        update: {
          $set: {
            keywordsTop3: b.top3,
            keywordsTop10: b.top10,
            keywordsTop20: b.top20,
            totalTrackedKeywords: b.total,
            syncedAt: new Date(),
          },
        },
        upsert: false,
      },
    });
    if (ops.length >= 500) {
      await SeoPageAnalytics.bulkWrite(ops.splice(0, ops.length), { ordered: false });
    }
  }
  if (ops.length) {
    await SeoPageAnalytics.bulkWrite(ops, { ordered: false });
  }
}

async function runGa4Report(apiUrl, token, body) {
  try {
    return await axios.post(apiUrl, body, { headers: { Authorization: `Bearer ${token}` }, timeout: 30000 });
  } catch (err) {
    // Older properties and API versions still call the key-events metric "conversions".
    const usesKeyEvents = body.metrics.some((m) => m.name === 'keyEvents');
    if (err?.response?.status === 400 && usesKeyEvents) {
      const fallback = {
        ...body,
        metrics: body.metrics.map((m) => (m.name === 'keyEvents' ? { name: 'conversions' } : m)),
      };
      return axios.post(apiUrl, fallback, { headers: { Authorization: `Bearer ${token}` }, timeout: 30000 });
    }
    throw err;
  }
}

async function syncGoogleAnalytics4(integration) {
  const propertyId = integration.config?.propertyId;
  if (!propertyId) throw new Error('GA4 propertyId is required.');
  const token = await getGoogleAccessToken(integration);

  const days = integration.lastSyncAt ? 7 : 30;
  const apiUrl = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const [hostToWebsite, pageLookup] = await Promise.all([buildWebsiteLookup(integration), buildPageLookup()]);
  const grouped = new Map();

  for (let offset = 0; offset < MAX_ROWS_PER_SYNC; offset += GA4_PAGE_SIZE) {
    const resp = await runGa4Report(apiUrl, token, {
      dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'today' }],
      dimensions: [
        { name: 'hostName' },
        { name: 'landingPagePlusQueryString' },
        { name: 'countryId' },
        { name: 'date' },
      ],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'keyEvents' }],
      dimensionFilter: {
        filter: {
          fieldName: 'sessionDefaultChannelGroup',
          stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
        },
      },
      limit: GA4_PAGE_SIZE,
      offset,
    });

    const rows = resp.data?.rows || [];
    for (const row of rows) {
      const [host, landing, country, rawDate] = (row.dimensionValues || []).map((d) => d.value);
      if (!rawDate) continue;
      const norm = normalizePageUrl(landing || '/', host);
      if (!norm) continue;
      const websiteId = resolveWebsiteId(norm.host, hostToWebsite, integration);
      if (!websiteId) continue;

      const countryCode = toIso2(country);
      const date = new Date(`${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`);
      const key = `${websiteId}|${norm.url}|${countryCode}|${rawDate}`;
      const entry =
        grouped.get(key) ||
        { websiteId, pageUrl: norm.url, countryCode, date, visitors: 0, sessions: 0, conversions: 0 };
      entry.visitors += Number(row.metricValues?.[0]?.value || 0);
      entry.sessions += Number(row.metricValues?.[1]?.value || 0);
      entry.conversions += Number(row.metricValues?.[2]?.value || 0);
      grouped.set(key, entry);
    }
    if (rows.length < GA4_PAGE_SIZE) break;
  }

  // Enrich matching GA4 page rows with real deviceCategory breakdown (non-fatal)
  try {
    await syncGa4DeviceBreakdown({ apiUrl, token, days, hostToWebsite, integration, grouped });
  } catch (devErr) {
    console.warn('[SEO GA4] Device breakdown enrichment skipped:', devErr.message);
  }

  const stateCount = await syncGa4IndiaStates({ apiUrl, token, days, hostToWebsite, integration });
  const pageCount = await writeAnalytics(grouped, 'ga4', integration, pageLookup);
  return pageCount + stateCount;
}

async function syncGa4DeviceBreakdown({ apiUrl, token, days, hostToWebsite, integration, grouped }) {
  for (let offset = 0; offset < MAX_ROWS_PER_SYNC; offset += GA4_PAGE_SIZE) {
    const resp = await runGa4Report(apiUrl, token, {
      dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'today' }],
      dimensions: [
        { name: 'hostName' },
        { name: 'landingPagePlusQueryString' },
        { name: 'countryId' },
        { name: 'deviceCategory' },
        { name: 'date' },
      ],
      metrics: [{ name: 'activeUsers' }],
      dimensionFilter: {
        filter: {
          fieldName: 'sessionDefaultChannelGroup',
          stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
        },
      },
      limit: GA4_PAGE_SIZE,
      offset,
    });

    const rows = resp.data?.rows || [];
    for (const row of rows) {
      const [host, landing, country, deviceCategory, rawDate] = (row.dimensionValues || []).map((d) => d.value);
      if (!rawDate) continue;
      const norm = normalizePageUrl(landing || '/', host);
      if (!norm) continue;
      const websiteId = resolveWebsiteId(norm.host, hostToWebsite, integration);
      if (!websiteId) continue;

      const countryCode = toIso2(country);
      const key = `${websiteId}|${norm.url}|${countryCode}|${rawDate}`;
      const entry = grouped.get(key);
      if (!entry) continue;

      if (!entry.deviceBreakdown) {
        entry.deviceBreakdown = { desktop: 0, mobile: 0, tablet: 0 };
      }
      const users = Number(row.metricValues?.[0]?.value || 0);
      const cat = String(deviceCategory || '').toLowerCase();
      if (cat === 'desktop') entry.deviceBreakdown.desktop += users;
      else if (cat === 'mobile') entry.deviceBreakdown.mobile += users;
      else if (cat === 'tablet') entry.deviceBreakdown.tablet += users;
    }
    if (rows.length < GA4_PAGE_SIZE) break;
  }
}

async function syncGa4IndiaStates({ apiUrl, token, days, hostToWebsite, integration }) {
  const grouped = new Map();

  for (let offset = 0; offset < MAX_ROWS_PER_SYNC; offset += GA4_PAGE_SIZE) {
    const resp = await runGa4Report(apiUrl, token, {
      dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'today' }],
      dimensions: [{ name: 'hostName' }, { name: 'region' }, { name: 'date' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'keyEvents' }],
      dimensionFilter: {
        andGroup: {
          expressions: [
            {
              filter: {
                fieldName: 'sessionDefaultChannelGroup',
                stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
              },
            },
            {
              filter: {
                fieldName: 'countryId',
                stringFilter: { matchType: 'EXACT', value: 'IN' },
              },
            },
          ],
        },
      },
      limit: GA4_PAGE_SIZE,
      offset,
    });

    const rows = resp.data?.rows || [];
    for (const row of rows) {
      const [host, region, rawDate] = (row.dimensionValues || []).map((d) => d.value);
      if (!rawDate) continue;
      const norm = normalizePageUrl('/', host);
      const websiteId = resolveWebsiteId(norm?.host || host, hostToWebsite, integration);
      if (!websiteId) continue;

      const stateName = normalizeIndiaStateName(region);
      const date = new Date(`${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`);
      const key = `${websiteId}|${stateName}|${rawDate}`;
      const entry =
        grouped.get(key) ||
        { websiteId, stateName, date, visitors: 0, sessions: 0, conversions: 0 };
      entry.visitors += Number(row.metricValues?.[0]?.value || 0);
      entry.sessions += Number(row.metricValues?.[1]?.value || 0);
      entry.conversions += Number(row.metricValues?.[2]?.value || 0);
      grouped.set(key, entry);
    }
    if (rows.length < GA4_PAGE_SIZE) break;
  }

  const ops = [];
  let written = 0;
  const flush = async () => {
    if (!ops.length) return;
    await SeoStateAnalytics.bulkWrite(ops.splice(0, ops.length), { ordered: false });
  };

  for (const entry of grouped.values()) {
    ops.push({
      updateOne: {
        filter: {
          websiteId: entry.websiteId,
          countryCode: 'IN',
          stateName: entry.stateName,
          date: entry.date,
          granularity: 'daily',
          source: 'ga4',
        },
        update: {
          $set: {
            organicVisitors: entry.visitors,
            sessions: entry.sessions,
            enquiries: entry.conversions,
            syncedAt: new Date(),
          },
        },
        upsert: true,
      },
    });
    written += 1;
    if (ops.length >= 500) await flush();
  }
  await flush();
  return written;
}

module.exports = {
  importPagesFromSitemap,
  syncIntegration,
};