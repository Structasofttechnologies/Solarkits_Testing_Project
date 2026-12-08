const axios = require('axios');
const { SeoIntegration, SeoSyncLog, SeoPage, SeoPageAnalytics, SeoWebsite } = require('../models');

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
 * Runs a real sync for Google Search Console or GA4 using configured OAuth/Bearer tokens.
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

async function syncGoogleSearchConsole(integration) {
  const token = integration.credentials?.accessToken;
  const siteUrl = integration.config?.siteUrl;
  if (!token || !siteUrl) {
    throw new Error('Google Search Console accessToken and siteUrl are required.');
  }

  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 7);
  const fmt = (d) => d.toISOString().slice(0, 10);

  const apiUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const resp = await axios.post(
    apiUrl,
    {
      startDate: fmt(start),
      endDate: fmt(end),
      dimensions: ['page', 'country', 'date'],
      rowLimit: 500,
    },
    { headers: { Authorization: `Bearer ${token}` }, timeout: 20000 }
  );

  const rows = resp.data?.rows || [];
  let count = 0;

  for (const row of rows) {
    const [pageUrl, country3, dateStr] = row.keys || [];
    if (!pageUrl || !dateStr || !integration.websiteId) continue;

    await SeoPageAnalytics.updateOne(
      {
        websiteId: integration.websiteId,
        pageUrl,
        countryCode: (country3 || 'IND').slice(0, 2).toUpperCase(),
        date: new Date(dateStr),
        granularity: 'daily',
        source: 'gsc',
      },
      {
        $set: {
          impressions: row.impressions || 0,
          clicks: row.clicks || 0,
          ctr: Math.round((row.ctr || 0) * 10000) / 100,
          avgPosition: Math.round((row.position || 0) * 10) / 10,
          syncedAt: new Date(),
        },
      },
      { upsert: true }
    );
    count += 1;
  }

  return count;
}

async function syncGoogleAnalytics4(integration) {
  const token = integration.credentials?.accessToken;
  const propertyId = integration.config?.propertyId;
  if (!token || !propertyId) {
    throw new Error('GA4 accessToken and propertyId are required.');
  }

  const apiUrl = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const resp = await axios.post(
    apiUrl,
    {
      dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'landingPagePlusQueryString' }, { name: 'countryId' }, { name: 'date' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'conversions' }],
      dimensionFilter: {
        filter: {
          fieldName: 'sessionDefaultChannelGroup',
          stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
        },
      },
      limit: 500,
    },
    { headers: { Authorization: `Bearer ${token}` }, timeout: 20000 }
  );

  const rows = resp.data?.rows || [];
  let count = 0;

  for (const row of rows) {
    const pagePath = row.dimensionValues?.[0]?.value || '/';
    const countryCode = (row.dimensionValues?.[1]?.value || 'IN').toUpperCase();
    const rawDate = row.dimensionValues?.[2]?.value; // YYYYMMDD
    if (!rawDate || !integration.websiteId) continue;

    const formattedDate = new Date(`${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`);
    const visitors = Number(row.metricValues?.[0]?.value || 0);
    const sessions = Number(row.metricValues?.[1]?.value || 0);
    const conversions = Number(row.metricValues?.[2]?.value || 0);

    await SeoPageAnalytics.updateOne(
      {
        websiteId: integration.websiteId,
        pageUrl: pagePath,
        countryCode,
        date: formattedDate,
        granularity: 'daily',
        source: 'ga4',
      },
      {
        $set: {
          organicVisitors: visitors,
          sessions,
          enquiries: conversions,
          syncedAt: new Date(),
        },
      },
      { upsert: true }
    );
    count += 1;
  }

  return count;
}

module.exports = {
  importPagesFromSitemap,
  syncIntegration,
};
