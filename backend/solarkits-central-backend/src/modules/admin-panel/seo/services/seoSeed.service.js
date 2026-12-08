const { SeoWebsite, SeoCountry, SeoIntegration } = require('../models');

const DEFAULT_INTEGRATION_PROVIDERS = [
  { provider: 'google_search_console', displayName: 'Google Search Console' },
  { provider: 'google_analytics_4', displayName: 'Google Analytics 4' },
  { provider: 'google_pagespeed', displayName: 'Google PageSpeed Insights' },
  { provider: 'website_cms', displayName: 'Website CMS / Sitemap API' },
  { provider: 'seo_rank_provider', displayName: 'SEO Ranking Provider' },
  { provider: 'website_crawler', displayName: 'Website Crawler' },
  { provider: 'google_business_profile', displayName: 'Google Business Profile' },
  { provider: 'solarkits_crm', displayName: 'SOLARKITS CRM & Order API' },
];

/**
 * Ensures initial websites (solarkits.in, store.solarkits.in), default countries,
 * and integration provider slots exist on first load without hardcoding targets.
 */
async function ensureInitialSeoSetup() {
  const [websiteCount, countryCount, integrationCount] = await Promise.all([
    SeoWebsite.countDocuments(),
    SeoCountry.countDocuments(),
    SeoIntegration.countDocuments(),
  ]);

  if (countryCount === 0) {
    await SeoCountry.insertMany([
      {
        name: 'India',
        code: 'IN',
        language: 'en',
        searchEngine: 'google.co.in',
        currency: 'INR',
        isActive: true,
      },
      {
        name: 'Australia',
        code: 'AU',
        language: 'en',
        searchEngine: 'google.com.au',
        currency: 'AUD',
        isActive: true,
      },
    ]);
  }

  if (websiteCount === 0) {
    await SeoWebsite.insertMany([
      {
        name: 'SOLARKITS Main Website',
        domain: 'solarkits.in',
        baseUrl: 'https://www.solarkits.in',
        websiteType: 'main',
        defaultCountryCode: 'IN',
        supportedCountries: ['IN', 'AU'],
        sitemapUrl: 'https://www.solarkits.in/sitemap.xml',
        gscSiteUrl: 'sc-domain:solarkits.in',
        status: 'active',
        isDefault: true,
      },
      {
        name: 'SOLARKITS Store',
        domain: 'store.solarkits.in',
        baseUrl: 'https://store.solarkits.in',
        websiteType: 'store',
        defaultCountryCode: 'IN',
        supportedCountries: ['IN'],
        sitemapUrl: 'https://store.solarkits.in/sitemap.xml',
        gscSiteUrl: 'https://store.solarkits.in/',
        status: 'active',
        isDefault: false,
      },
    ]);
  }

  if (integrationCount === 0) {
    await SeoIntegration.insertMany(
      DEFAULT_INTEGRATION_PROVIDERS.map((item) => ({
        provider: item.provider,
        displayName: item.displayName,
        websiteId: null,
        status: 'disconnected',
        syncFrequency: 'daily',
      }))
    );
  }
}

module.exports = { ensureInitialSeoSetup, DEFAULT_INTEGRATION_PROVIDERS };
