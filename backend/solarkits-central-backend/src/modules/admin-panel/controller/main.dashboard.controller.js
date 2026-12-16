const NodeCache = require('node-cache');

// Import database models from existing modules
const {
  EpcAccount,
  EpcType,
  EpcOrder,
  EpcQuote,
  EpcLead,
  WebsiteEpcLead,
  BDELead,
  BDEProfile,
  WarehouseComboKit: IndiaComboKit,
  FranchiseeCluster,
  FranchiseeClusterGoal,
  SolarShopSettings,
} = require('../models/india_solarshop_db');
const { getArchivedIds } = require('../../../utils/archiveFilter');
const {
  DEFAULT_ACTIVE_EPC_DAYS,
  clampActiveEpcDays,
  resolveActiveEpcDays,
  isEpcVerified,
  isEpcVerificationPending,
  isEpcBuyer,
  isEpcActive,
  isEpcPrevWindowActive,
  filterEpcsByStatus,
  buildEpcOrderStats,
  unifyDashboardEpcs,
  fetchDatabaseEpcSources,
} = require('../services/dashboard.epc.helper');

const {
  sendDeduplicatedAdminAlert,
} = require('../services/admin.notification.service');

const {
  WarehouseComboKit,
} = require('../models/core_db');

const {
  MarketingCampaign,
  UtmVisit,
} = require('../marketing/models');
const {
  TRACKED_WEBSITES,
  resolveWebsiteInfo,
  getWebsiteByKey,
} = require('../marketing/constants/websiteRegistry');

const {
  GeoLevel1,
  GeoLevel2,
} = require('../models/geolocation_db');

/* =========================================================================
   CACHING & IN-FLIGHT DEDUPLICATION
   ========================================================================= */

const bootstrapCache = new NodeCache({ stdTTL: 300, checkperiod: 60, useClones: false });
const dashboardCache = new NodeCache({ stdTTL: 120, checkperiod: 30, useClones: false });
const alertDispatchCache = new NodeCache({ stdTTL: 900, checkperiod: 120, useClones: false });
const inFlightRequests = new Map();

exports.invalidateDashboardCaches = () => {
  try {
    dashboardCache.flushAll();
    bootstrapCache.del(['active_epc_ids', 'archived_epc_ids', 'dashboard_epc_sources', 'main_dashboard_bootstrap']);
  } catch (err) {
    console.warn('[MainDashboard] Failed to flush caches:', err?.message);
  }
};

const isForceRefresh = (query = {}) =>
  query.refresh === 'true' || query.refresh === '1' || query.refresh === true;

const cachedRun = async (cache, key, ttlSeconds, fetcher, forceRefresh = false) => {
  if (!forceRefresh) {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
  }

  const flightKey = `${forceRefresh ? 'fresh:' : ''}${key}`;
  if (inFlightRequests.has(flightKey)) {
    return inFlightRequests.get(flightKey);
  }

  const promise = (async () => {
    const result = await fetcher();
    cache.set(key, result, ttlSeconds);
    return result;
  })();

  inFlightRequests.set(flightKey, promise);
  try {
    return await promise;
  } finally {
    inFlightRequests.delete(flightKey);
  }
};

/* =========================================================================
   FIELD PROJECTIONS (REDUCE MONGODB TRANSFER & NODE MEMORY FOOTPRINT)
   ========================================================================= */

const UTM_VISIT_SELECT =
  'website_key site_domain site_url landing_url utm_source utm_medium referrer visitor_id visitor_session_id ip_address is_returning page_views visit_count has_form_submitted lead_id duration_seconds first_touch_at last_touch_at is_bounce created_at';

const EPC_ACCOUNT_SELECT =
  'state_name district_name gstin gst_verification_status is_gstin_active last_activity_at behavior_status created_at updated_at company_name name status onboarded_by_reseller_id primary_reseller_id';

const EPC_LEAD_SELECT =
  'state_name district_name lead_status gst_verified lead_source assigned_at created_at required_capacity cluster_id interested_products';

const BDE_LEAD_SELECT =
  'state_name district_name lead_status follow_up_date created_at';

const EPC_QUOTE_SELECT =
  'territory.state_name territory.district_name total_kw kit_capacity_kw quantity total_amount_paise combo_kit_id combo_kit_snapshot.name status lost_reason created_at';

// Know My Margin (epc_self_service) quotes are self-service estimations, not commercial sales/demand.
const COMMERCIAL_QUOTE_FILTER = {
  deleted_at: null,
  quote_source: { $ne: 'epc_self_service' },
};

const EPC_ORDER_SELECT =
  'epc_id customer_phone order_status grand_total_paise offline_payment.verification_status offline_payment.amount_paid order_load_metrics.total_kw is_trial_order order_type delivery_address.state_name delivery_address.district_name delivery_address.contact_phone items.combo_kit_id items.kit_id items.item_name items.name items.quantity items.kit_capacity_kw items.capacity_kw items.capacity items.cost_price_paise items.total_price_paise items.unit_price_paise payment_milestones created_at';

const VALID_ORDER_STATUSES = [
  'confirmed',
  'processing',
  'vehicle_assigned',
  'ready_for_dispatch',
  'dispatched',
  'in_transit',
  'reached_destination',
  'delivered',
];

const PIPELINE_CONFIRMED_STATUSES = ['confirmed', 'processing', 'dispatched', 'delivered'];

/* =========================================================================
   DATE RANGE & FILTER HELPER UTILITIES
   ========================================================================= */

const escapeRegex = (text) => (text || '').replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
const cleanGeoKey = (s) => (s || '').toLowerCase().replace(/bhoomi/g, 'bhumi').replace(/[^a-z0-9]/g, '');
const eqIgnoreCase = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const getDateRanges = (dateRange = 'last_30_days', customStart = null, customEnd = null) => {
  const now = new Date();
  let currentStart = null;
  let currentEnd = now;

  const range = (dateRange || 'last_30_days').toLowerCase();

  if (range === 'today') {
    currentStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === 'yesterday') {
    currentStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    currentEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === 'last_7_days' || range === 'week') {
    currentStart = new Date(now.getTime() - 7 * 86400000);
  } else if (range === 'last_30_days') {
    currentStart = new Date(now.getTime() - 30 * 86400000);
  } else if (range === 'this_month' || range === 'month') {
    currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (range === 'last_month') {
    currentStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    currentEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  } else if (range === 'quarterly' || range === 'quarter') {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    currentStart = new Date(now.getFullYear(), qMonth, 1);
  } else if (range === 'yearly' || range === 'year') {
    currentStart = new Date(now.getFullYear(), 0, 1);
  } else if (range === 'custom' && customStart && customEnd) {
    currentStart = new Date(customStart);
    currentEnd = new Date(new Date(customEnd).setHours(23, 59, 59, 999));
  } else {
    currentStart = new Date(now.getTime() - 30 * 86400000);
  }

  const durationMs = Math.max(86400000, currentEnd.getTime() - currentStart.getTime());
  const prevEnd = new Date(currentStart.getTime());
  const prevStart = new Date(currentStart.getTime() - durationMs);

  return { currentStart, currentEnd, prevStart, prevEnd };
};

const buildDateMatch = (field, start, end) => {
  const match = {};
  if (start && end) {
    match[field] = { $gte: start, $lte: end };
  } else if (start) {
    match[field] = { $gte: start };
  }
  return match;
};

const inDateWindow = (dateVal, start, end) => {
  if (!dateVal) return false;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return false;
  if (start && ts < start.getTime()) return false;
  if (end && ts > end.getTime()) return false;
  return true;
};

const matchesGeoFields = (stateVal, districtVal, filterState, filterDistrict) => {
  if (filterState && filterState !== 'all' && !eqIgnoreCase(stateVal, filterState)) {
    return false;
  }
  if (filterDistrict && filterDistrict !== 'all' && !eqIgnoreCase(districtVal, filterDistrict)) {
    return false;
  }
  return true;
};

const applyGeoQuery = (q, state, district, stateField = 'state_name', distField = 'district_name') => {
  const filter = { ...q };
  if (state && state !== 'all') {
    filter[stateField] = { $regex: new RegExp(`^${escapeRegex(state.trim())}$`, 'i') };
  }
  if (district && district !== 'all') {
    filter[distField] = { $regex: new RegExp(`^${escapeRegex(district.trim())}$`, 'i') };
  }
  return filter;
};

const calcPctChange = (current, previous) => {
  const curr = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) {
    if (curr === 0) return { pct: 0, trend: 'neutral' };
    return { pct: 100, trend: 'up' };
  }
  const diff = ((curr - prev) / prev) * 100;
  return {
    pct: Math.abs(Number(diff.toFixed(1))),
    trend: diff > 0 ? 'up' : diff < 0 ? 'down' : 'neutral',
  };
};

const safeRatio = (num, den) => {
  const n = Number(num) || 0;
  const d = Number(den) || 0;
  if (d === 0) return 0;
  return Number(((n / d) * 100).toFixed(1));
};

const buildVisitFilter = (baseMatch = {}, website = 'all') => {
  if (!website || website === 'all') return baseMatch;
  const site = getWebsiteByKey(website) || resolveWebsiteInfo({ website_key: website });
  if (!site) return baseMatch;
  return {
    ...baseMatch,
    $or: [
      { website_key: site.website_key },
      { website_key: { $in: [null, ''] }, site_domain: site.site_domain },
      {
        website_key: { $in: [null, ''] },
        landing_url: { $regex: escapeRegex(site.site_domain), $options: 'i' },
      },
    ],
  };
};

const matchesVisitWebsite = (visit = {}, website = 'all') => {
  if (!website || website === 'all') return true;
  const site = getWebsiteByKey(website) || resolveWebsiteInfo({ website_key: website });
  if (!site) return true;
  if (visit.website_key === site.website_key) return true;
  if (!visit.website_key) {
    if (visit.site_domain === site.site_domain) return true;
    if (visit.landing_url && String(visit.landing_url).toLowerCase().includes(site.site_domain.toLowerCase())) {
      return true;
    }
  }
  return false;
};

const resolveVisitSite = (visit = {}) =>
  resolveWebsiteInfo({
    website_key: visit.website_key,
    site_domain: visit.site_domain,
    site_url: visit.site_url,
    landing_url: visit.landing_url,
  });

/**
 * Shared EPC classification helpers are imported from ../services/dashboard.epc.helper.js:
 * - Registered EPC: Deduplicated database EPC leads & accounts
 * - Verified EPC: Onboarded EpcAccount with GST onboarded & verified by admin
 * - Buyer EPC: Placed at least 1 non-cancelled order lifetime
 * - Active EPC: Placed at least 1 non-cancelled order within admin-configured N days (default 30)
 */
const loadUnifiedDashboardEpcs = async ({
  orders = null,
  archivedEpcSet = null,
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  forceRefresh = false,
} = {}) => {
  const effectiveDays = clampActiveEpcDays(activeEpcDays);
  const [sources, resolvedOrders, resolvedArchived] = await Promise.all([
    cachedRun(bootstrapCache, 'dashboard_epc_sources', 30, fetchDatabaseEpcSources, forceRefresh),
    orders !== null
      ? Promise.resolve(orders)
      : EpcOrder.find(
          { order_status: { $ne: 'cancelled' } },
          'epc_id customer_phone delivery_address.contact_phone grand_total_paise order_status created_at'
        )
          .lean()
          .catch(() => []),
    archivedEpcSet !== null
      ? Promise.resolve(archivedEpcSet)
      : getCachedArchivedEpcIds(forceRefresh).then((ids) => new Set(ids.map(String))),
  ]);

  const nonCancelledOrders = (resolvedOrders || []).filter(
    (o) => o && o.order_status !== 'cancelled' && (!o.epc_id || !resolvedArchived.has(String(o.epc_id)))
  );

  return unifyDashboardEpcs({
    accounts: sources.accounts,
    companies: sources.companies,
    epcLeads: sources.epcLeads,
    marketingLeads: sources.marketingLeads,
    orders: nonCancelledOrders,
    states: sources.geoStates,
    districts: sources.geoDistricts,
    activeEpcDays: effectiveDays,
  });
};

const classifyTrafficSource = (v = {}) => {
  const utmSource = (v.utm_source || '').trim().toLowerCase();
  const utmMedium = (v.utm_medium || '').trim().toLowerCase();
  const referrer = (v.referrer || '').trim().toLowerCase();
  const combined = `${utmSource} ${utmMedium} ${referrer}`.trim();

  if (
    utmSource.includes('meta') ||
    utmSource.includes('facebook') ||
    utmSource.includes('instagram') ||
    utmSource === 'fb' ||
    utmSource === 'ig' ||
    referrer.includes('facebook.') ||
    referrer.includes('instagram.') ||
    referrer.includes('l.facebook')
  ) {
    return 'Meta Ads';
  }
  if (
    ['cpc', 'ppc', 'paid', 'paid_social', 'sem'].some((k) => utmMedium.includes(k) || utmSource.includes(k)) ||
    utmSource.includes('adwords')
  ) {
    return 'Paid Ads';
  }
  if (utmSource.includes('whatsapp') || utmMedium.includes('whatsapp') || referrer.includes('wa.me') || referrer.includes('whatsapp')) {
    return 'WhatsApp Campaign';
  }
  if (utmSource.includes('email') || utmMedium.includes('email') || utmSource.includes('newsletter')) {
    return 'Email Campaign';
  }
  if (utmSource.includes('sms') || utmMedium.includes('sms')) {
    return 'SMS Campaign';
  }
  if (
    combined.includes('google') ||
    combined.includes('bing') ||
    combined.includes('yahoo') ||
    combined.includes('duckduckgo')
  ) {
    return 'Organic Search';
  }
  if (utmSource) {
    return 'Marketing Campaign';
  }
  if (referrer.includes('solarkits.in')) {
    return 'Cross-Site Referral';
  }
  if (referrer) {
    return 'Referral Website';
  }
  return 'Direct Website';
};

const getSessionDurationSeconds = (v = {}) => {
  if (Number(v.duration_seconds) > 0) {
    return Math.min(14400, Math.round(Number(v.duration_seconds)));
  }
  if (v.first_touch_at && v.last_touch_at) {
    const diffSec = Math.max(0, Math.round((new Date(v.last_touch_at) - new Date(v.first_touch_at)) / 1000));
    return Math.min(14400, diffSec);
  }
  return 0;
};

const formatDurationStr = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s <= 0) return '0m 0s';
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

const aggregateVisitSummary = (visitList = []) => {
  const totalVisitors = visitList.length;
  const visitorMap = new Map();
  let pageViews = 0;
  let formSubmissions = 0;
  let totalDurationSeconds = 0;
  let durationCount = 0;
  let bouncedSessions = 0;

  visitList.forEach((v) => {
    const visitorKey = v.visitor_id || v.visitor_session_id || v.ip_address || String(v._id || 'unknown');
    const prev = visitorMap.get(visitorKey) || { count: 0, hasReturningFlag: false };
    prev.count += 1;
    if (v.is_returning) prev.hasReturningFlag = true;
    visitorMap.set(visitorKey, prev);

    const pv = Math.max(1, Number(v.page_views || v.visit_count || 1));
    pageViews += pv;

    if (v.has_form_submitted || v.lead_id) {
      formSubmissions += 1;
    }

    const durSec = getSessionDurationSeconds(v);
    if (durSec > 0) {
      totalDurationSeconds += durSec;
      durationCount += 1;
    }

    const isBounce =
      typeof v.is_bounce === 'boolean'
        ? v.is_bounce
        : pv <= 1 && durSec < 10 && !v.has_form_submitted && !v.lead_id;
    if (isBounce) {
      bouncedSessions += 1;
    }
  });

  const uniqueVisitors = totalVisitors > 0 ? visitorMap.size : 0;
  const returningVisitors = Array.from(visitorMap.values()).filter(
    (entry) => entry.hasReturningFlag || entry.count > 1
  ).length;
  const newVisitors = Math.max(0, uniqueVisitors - returningVisitors);
  const avgDurationSec = durationCount > 0 ? Math.round(totalDurationSeconds / durationCount) : 0;
  const bounceRatePct = totalVisitors > 0 ? Number(((bouncedSessions / totalVisitors) * 100).toFixed(1)) : 0;
  const conversionRatePct = totalVisitors > 0 ? Number(((formSubmissions / totalVisitors) * 100).toFixed(1)) : 0;

  return {
    totalVisitors,
    uniqueVisitors,
    newVisitors,
    returningVisitors,
    pageViews,
    formSubmissions,
    conversionRate: `${conversionRatePct}%`,
    avgSessionDurationSec: avgDurationSec,
    avgSessionDuration: formatDurationStr(avgDurationSec),
    bounceRate: `${bounceRatePct}%`,
    bounceRateNum: bounceRatePct,
  };
};

/* =========================================================================
   SHARED REFERENCE DATA FETCHERS (CACHED)
   ========================================================================= */

const INDIA_STANDARD_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Chandigarh',
  'Puducherry', 'Dadra and Nagar Haveli and Daman and Diu', 'Andaman and Nicobar Islands', 'Lakshadweep',
];

const CANONICAL_STATES = {
  gujrat: 'Gujarat',
  maharastra: 'Maharashtra',
  maharashtrs: 'Maharashtra',
  mharashtra: 'Maharashtra',
  maharasha: 'Maharashtra',
  maharana: 'Maharashtra',
  maha: 'Maharashtra',
  orissa: 'Odisha',
  uttaranchal: 'Uttarakhand',
  pondicherry: 'Puducherry',
  'nct of delhi': 'Delhi',
  'new delhi': 'Delhi',
  'jammu & kashmir': 'Jammu and Kashmir',
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  'andaman and nicobar': 'Andaman and Nicobar Islands',
  'the dadra and nagar haveli and daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra & nagar haveli and daman & diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
};

const normalizeStateName = (name) => {
  if (!name || typeof name !== 'string') return '';
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (CANONICAL_STATES[lower]) return CANONICAL_STATES[lower];
  const std = INDIA_STANDARD_STATES.find((s) => s.toLowerCase() === lower);
  return std || '';
};

const getConfiguredComboKits = async (forceRefresh = false) =>
  cachedRun(
    bootstrapCache,
    'configured_combo_kits',
    300,
    async () => {
      const query = { deleted_at: null, is_custom: false };
      const projection = 'name kit_capacity_kw capacity kit_type sku kit_code bom_cost_paise cost_price_paise';
      const [kitsCore, kitsIndia] = await Promise.all([
        WarehouseComboKit.find(query, projection).lean().catch(() => []),
        IndiaComboKit.find(query, projection).lean().catch(() => []),
      ]);
      const kitsMap = new Map();
      [...kitsCore, ...kitsIndia].forEach((k) => kitsMap.set(k._id.toString(), k));
      return Array.from(kitsMap.values());
    },
    forceRefresh
  );

const getCachedArchivedEpcIds = async (forceRefresh = false) =>
  cachedRun(
    bootstrapCache,
    'archived_epc_ids',
    60,
    () => getArchivedIds(EpcAccount).catch(() => []),
    forceRefresh
  );

const getCachedActiveEpcIds = async (forceRefresh = false) =>
  cachedRun(
    bootstrapCache,
    'active_epc_ids',
    60,
    async () => {
      const docs = await EpcAccount.find({ deleted_at: null, is_archived: { $ne: true } }, '_id').lean();
      return docs.map((d) => d._id);
    },
    forceRefresh
  );

const getCachedGeoStates = async (forceRefresh = false) =>
  cachedRun(
    bootstrapCache,
    'geo_level1_states',
    300,
    () => GeoLevel1.find({ is_active: { $ne: false } }, 'name state_name code').sort({ name: 1 }).lean().catch(() => []),
    forceRefresh
  );

const fetchCampaignSummaries = () =>
  MarketingCampaign.aggregate([
    {
      $project: {
        campaign_name: 1,
        campaign_type: 1,
        'target_audience_filters.tier': 1,
        stats: 1,
        recipientsCount: { $size: { $ifNull: ['$recipients', []] } },
      },
    },
  ]).catch(() => []);

/* =========================================================================
   PURE SECTION COMPUTATION HELPERS (SHARED BY INDIVIDUAL & SUMMARY ROUTES)
   ========================================================================= */

const computeOverviewKpis = ({
  currVisits,
  prevVisits,
  currLeads,
  prevLeads,
  allEpcs,
  epcOrderStats = null,
  epcStatus = 'all',
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  currBdeLeads,
  prevBdeLeads,
  currQuotes,
  prevQuotes,
  currOrders,
  prevOrders,
  currentStart,
  currentEnd,
}) => {
  const currTotalVisitors = currVisits.length;
  const prevTotalVisitors = prevVisits.length;

  const currUniqueVisitors =
    new Set(currVisits.map((v) => v.visitor_id || v.visitor_session_id || v.ip_address).filter(Boolean)).size ||
    currTotalVisitors;
  const prevUniqueVisitors =
    new Set(prevVisits.map((v) => v.visitor_id || v.visitor_session_id || v.ip_address).filter(Boolean)).size ||
    prevTotalVisitors;

  const currEnquiries = currLeads.length;
  const prevEnquiries = prevLeads.length;

  const currQualified = currLeads.filter(
    (l) => ['Interested', 'Follow-up', 'Onboarding Started', 'Onboarded'].includes(l.lead_status) || l.gst_verified
  ).length;
  const prevQualified = prevLeads.filter(
    (l) => ['Interested', 'Follow-up', 'Onboarding Started', 'Onboarded'].includes(l.lead_status) || l.gst_verified
  ).length;

  const filteredEpcs = filterEpcsByStatus(allEpcs, epcStatus, epcOrderStats);
  const registeredEpcsCount = filteredEpcs.length;
  const verifiedEpcsCount = filteredEpcs.filter((e) => isEpcVerified(e)).length;
  const verificationPendingEpcsCount = filteredEpcs.filter((e) => isEpcVerificationPending(e)).length;
  const buyerEpcsCount = filteredEpcs.filter((e) => isEpcBuyer(e, epcOrderStats)).length;
  const activeEpcsCount = filteredEpcs.filter((e) => isEpcActive(e, epcOrderStats)).length;
  const prevActiveEpcsCount = filteredEpcs.filter((e) => isEpcPrevWindowActive(e, epcOrderStats)).length;

  const currSalesLeads = currBdeLeads.length + currEnquiries;
  const prevSalesLeads = prevBdeLeads.length + prevEnquiries;

  const currQuotations = currQuotes.length;
  const prevQuotations = prevQuotes.length;

  const currActiveOrders = currOrders.filter((o) => o.order_status !== 'cancelled');
  const prevActiveOrders = prevOrders.filter((o) => o.order_status !== 'cancelled');

  const currConfirmedOrders = currOrders.filter((o) => VALID_ORDER_STATUSES.includes(o.order_status));
  const prevConfirmedOrders = prevOrders.filter((o) => VALID_ORDER_STATUSES.includes(o.order_status));

  const currEffectiveOrders = currConfirmedOrders.length > 0 ? currConfirmedOrders : currActiveOrders;
  const prevEffectiveOrders = prevConfirmedOrders.length > 0 ? prevConfirmedOrders : prevActiveOrders;

  const currConfirmedCount = currEffectiveOrders.length;
  const prevConfirmedCount = prevEffectiveOrders.length;

  const currOrderValueInr = Math.round(
    currEffectiveOrders.reduce((sum, o) => sum + (o.grand_total_paise || 0), 0) / 100
  );
  const prevOrderValueInr = Math.round(
    prevEffectiveOrders.reduce((sum, o) => sum + (o.grand_total_paise || 0), 0) / 100
  );

  const calcRealized = (ordersList) =>
    Math.round(
      ordersList.reduce((sum, o) => {
        if (o.offline_payment?.verification_status === 'approved') {
          return sum + (o.offline_payment.amount_paid || o.grand_total_paise / 100);
        }
        return sum;
      }, 0)
    );

  const currRealizedRevInr = calcRealized(currEffectiveOrders);
  const prevRealizedRevInr = calcRealized(prevEffectiveOrders);

  const currPendingCollectionsInr = Math.max(0, currOrderValueInr - currRealizedRevInr);
  const prevPendingCollectionsInr = Math.max(0, prevOrderValueInr - prevRealizedRevInr);

  const sumLeadKw = (leadsList) => {
    let total = 0;
    leadsList.forEach((l) => {
      if (l.required_capacity) {
        const parsed = parseFloat(String(l.required_capacity).replace(/[^0-9.]/g, ''));
        if (!Number.isNaN(parsed) && parsed > 0) total += parsed;
      }
    });
    return total;
  };

  const activeCurrQuotes = currQuotes.filter(
    (q) => !['cancelled', 'rejected', 'expired'].includes(String(q.status || '').toLowerCase())
  );
  const currQuoteKw = activeCurrQuotes.reduce(
    (sum, q) => sum + (q.total_kw || (q.kit_capacity_kw || 0) * (q.quantity || 1) || 0),
    0
  );
  const currLeadKw = sumLeadKw(currLeads);
  const currOrderKw = currEffectiveOrders.reduce((sum, o) => sum + (o.order_load_metrics?.total_kw || 0), 0);
  const currEstimatedKw = Math.round(currQuoteKw + currOrderKw + currLeadKw);

  const activePrevQuotes = prevQuotes.filter(
    (q) => !['cancelled', 'rejected', 'expired'].includes(String(q.status || '').toLowerCase())
  );
  const prevQuoteKw = activePrevQuotes.reduce(
    (sum, q) => sum + (q.total_kw || (q.kit_capacity_kw || 0) * (q.quantity || 1) || 0),
    0
  );
  const prevOrderKw = prevConfirmedOrders.reduce((sum, o) => sum + (o.order_load_metrics?.total_kw || 0), 0);
  const prevEstimatedKw = Math.round(prevQuoteKw + prevOrderKw + sumLeadKw(prevLeads));

  const data = [
    {
      id: 'total_visitors',
      title: 'Total Website Visitors',
      current: currTotalVisitors,
      previous: prevTotalVisitors,
      format: 'number',
      ...calcPctChange(currTotalVisitors, prevTotalVisitors),
      sectionKey: 'website',
    },
    {
      id: 'unique_visitors',
      title: 'Unique Visitors',
      current: currUniqueVisitors,
      previous: prevUniqueVisitors,
      format: 'number',
      ...calcPctChange(currUniqueVisitors, prevUniqueVisitors),
      sectionKey: 'website',
    },
    {
      id: 'total_enquiries',
      title: 'Total Enquiries',
      current: currEnquiries,
      previous: prevEnquiries,
      format: 'number',
      ...calcPctChange(currEnquiries, prevEnquiries),
      sectionKey: 'enquiries',
    },
    {
      id: 'qualified_leads',
      title: 'Qualified Leads',
      current: currQualified,
      previous: prevQualified,
      format: 'number',
      ...calcPctChange(currQualified, prevQualified),
      sectionKey: 'enquiries',
    },
    {
      id: 'registered_epcs',
      title: 'Registered EPCs',
      current: registeredEpcsCount,
      previous: registeredEpcsCount,
      format: 'number',
      pct: 0,
      trend: 'neutral',
      sectionKey: 'epcs',
    },
    {
      id: 'verified_epcs',
      title: 'Verified EPCs',
      current: verifiedEpcsCount,
      previous: verifiedEpcsCount,
      format: 'number',
      pct: 0,
      trend: 'neutral',
      sectionKey: 'epcs',
    },
    {
      id: 'verification_pending_epcs',
      title: 'Verification Pending',
      subtitle: 'GST Onboarding Pending',
      current: verificationPendingEpcsCount,
      previous: verificationPendingEpcsCount,
      format: 'number',
      pct: 0,
      trend: 'neutral',
      sectionKey: 'epcs',
    },
    {
      id: 'buyer_epcs',
      title: 'Buyer EPCs',
      current: buyerEpcsCount,
      previous: buyerEpcsCount,
      format: 'number',
      pct: 0,
      trend: 'neutral',
      sectionKey: 'epcs',
    },
    {
      id: 'active_epcs',
      title: `Active EPCs (${activeEpcDays}d)`,
      current: activeEpcsCount,
      previous: prevActiveEpcsCount,
      format: 'number',
      ...calcPctChange(activeEpcsCount, prevActiveEpcsCount),
      sectionKey: 'epcs',
    },
    {
      id: 'total_sales_leads',
      title: 'Total Sales Leads',
      current: currSalesLeads,
      previous: prevSalesLeads,
      format: 'number',
      ...calcPctChange(currSalesLeads, prevSalesLeads),
      sectionKey: 'pipeline',
    },
    {
      id: 'total_quotations',
      title: 'Total Quotations',
      current: currQuotations,
      previous: prevQuotations,
      format: 'number',
      ...calcPctChange(currQuotations, prevQuotations),
      sectionKey: 'quotes',
    },
    {
      id: 'confirmed_orders',
      title: 'Confirmed Orders',
      current: currConfirmedCount,
      previous: prevConfirmedCount,
      format: 'number',
      ...calcPctChange(currConfirmedCount, prevConfirmedCount),
      sectionKey: 'revenue',
    },
    {
      id: 'total_order_value',
      title: 'Total Order Value',
      current: currOrderValueInr,
      previous: prevOrderValueInr,
      format: 'currency',
      ...calcPctChange(currOrderValueInr, prevOrderValueInr),
      sectionKey: 'revenue',
    },
    {
      id: 'realized_revenue',
      title: 'Realized Revenue',
      current: currRealizedRevInr,
      previous: prevRealizedRevInr,
      format: 'currency',
      ...calcPctChange(currRealizedRevInr, prevRealizedRevInr),
      sectionKey: 'revenue',
    },
    {
      id: 'pending_collections',
      title: 'Pending Collections',
      current: currPendingCollectionsInr,
      previous: prevPendingCollectionsInr,
      format: 'currency',
      ...calcPctChange(currPendingCollectionsInr, prevPendingCollectionsInr),
      sectionKey: 'revenue',
    },
    {
      id: 'estimated_kit_demand',
      title: 'Estimated Kit Demand',
      current: currEstimatedKw,
      previous: prevEstimatedKw,
      format: 'kw',
      meta: `Quotes: ${Math.round(currQuoteKw)} kW • Leads: ${Math.round(currLeadKw)} kW • Orders: ${Math.round(currOrderKw)} kW`,
      ...calcPctChange(currEstimatedKw, prevEstimatedKw),
      sectionKey: 'quotes',
    },
  ];

  return {
    success: true,
    timestamp: new Date().toISOString(),
    dateRange: { start: currentStart, end: currentEnd },
    data,
  };
};

const computeWebsitePerformance = (allVisits, website = 'all') => {
  const visitsByWebsite = new Map(TRACKED_WEBSITES.map((w) => [w.website_key, []]));
  const taggedVisits = allVisits.map((v) => {
    const siteInfo = resolveVisitSite(v);
    const bucket = visitsByWebsite.get(siteInfo.website_key);
    if (bucket) bucket.push(v);
    return { visit: v, siteInfo };
  });

  const totalAllSitesVisitors = allVisits.length;
  const websiteBreakdown = TRACKED_WEBSITES.map((site) => {
    const siteVisits = visitsByWebsite.get(site.website_key) || [];
    const siteSummary = aggregateVisitSummary(siteVisits);
    const sharePct =
      totalAllSitesVisitors > 0 ? Number(((siteSummary.totalVisitors / totalAllSitesVisitors) * 100).toFixed(1)) : 0;
    return {
      websiteKey: site.website_key,
      siteDomain: site.site_domain,
      siteUrl: site.site_url,
      label: site.label,
      shortLabel: site.short_label,
      color: site.color,
      sharePct,
      ...siteSummary,
    };
  });

  const activeWebsiteFilter = website && website !== 'all' ? website : 'all';
  const filteredEntries =
    activeWebsiteFilter === 'all'
      ? taggedVisits
      : taggedVisits.filter((entry) => entry.siteInfo.website_key === activeWebsiteFilter);

  const summary = aggregateVisitSummary(filteredEntries.map((e) => e.visit));

  const sourceCount = {};
  const landingStats = new Map();
  const dailyMap = {};

  filteredEntries.forEach(({ visit: v, siteInfo }) => {
    const normalizedSrc = classifyTrafficSource(v);
    sourceCount[normalizedSrc] = (sourceCount[normalizedSrc] || 0) + 1;

    const rawPath = (v.landing_url || '/').split('?')[0];
    const landingPath = rawPath.startsWith('http')
      ? (() => {
          try {
            return new URL(rawPath).pathname || '/';
          } catch (_) {
            return '/';
          }
        })()
      : rawPath || '/';
    const landingKey = `${siteInfo.website_key}::${landingPath}`;
    const existingLanding = landingStats.get(landingKey) || {
      websiteKey: siteInfo.website_key,
      siteDomain: siteInfo.site_domain,
      siteLabel: siteInfo.label,
      page: landingPath,
      visits: 0,
      enquiries: 0,
    };
    existingLanding.visits += 1;
    if (v.has_form_submitted || v.lead_id) {
      existingLanding.enquiries += 1;
    }
    landingStats.set(landingKey, existingLanding);

    const dateSource = v.created_at || v.first_touch_at;
    if (dateSource) {
      const dKey = new Date(dateSource).toISOString().slice(0, 10);
      if (!dailyMap[dKey]) {
        dailyMap[dKey] = {
          date: dKey,
          name: dKey.slice(5),
          visitors: 0,
          solarkits_main: 0,
          solar_store: 0,
          franchise_portal: 0,
        };
      }
      dailyMap[dKey].visitors += 1;
      if (dailyMap[dKey][siteInfo.website_key] !== undefined) {
        dailyMap[dKey][siteInfo.website_key] += 1;
      }
    }
  });

  const trafficSources = Object.entries(sourceCount)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value }));

  const topLandingPages = Array.from(landingStats.values())
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 10)
    .map((row) => ({
      websiteKey: row.websiteKey,
      siteDomain: row.siteDomain,
      siteLabel: row.siteLabel,
      page: row.page,
      visits: row.visits,
      enquiries: row.enquiries,
      conversionPct: row.visits > 0 ? ((row.enquiries / row.visits) * 100).toFixed(1) : '0.0',
    }));

  const dailyTrend = Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));

  return {
    success: true,
    data: {
      activeWebsite: activeWebsiteFilter,
      summary,
      websiteBreakdown,
      trafficSources,
      topLandingPages,
      dailyTrend,
    },
  };
};

const computeEnquiryFunnel = (leads) => {
  const sourceCounts = {
    'Website Form': 0,
    'Call Enquiry': 0,
    'WhatsApp Enquiry': 0,
    Other: 0,
  };

  const statusCounts = {};
  let qualifiedCount = 0;
  let pendingCount = 0;
  let responseTimeSumMinutes = 0;
  let responseCount = 0;

  leads.forEach((l) => {
    const src = (l.lead_source || 'website').toLowerCase();
    if (src.includes('phone') || src.includes('call')) sourceCounts['Call Enquiry'] += 1;
    else if (src.includes('whatsapp')) sourceCounts['WhatsApp Enquiry'] += 1;
    else if (src.includes('portal') || src.includes('web') || src.includes('form')) sourceCounts['Website Form'] += 1;
    else sourceCounts.Other += 1;

    const st = l.lead_status || 'New';
    statusCounts[st] = (statusCounts[st] || 0) + 1;

    if (['Interested', 'Follow-up', 'Onboarding Started', 'Onboarded'].includes(st) || l.gst_verified) {
      qualifiedCount += 1;
    }
    if (['New', 'GST Verification Pending'].includes(st)) {
      pendingCount += 1;
    }

    if (l.assigned_at && l.created_at) {
      const diffMinutes = Math.max(0, (new Date(l.assigned_at) - new Date(l.created_at)) / 60000);
      responseTimeSumMinutes += diffMinutes;
      responseCount += 1;
    }
  });

  const totalEnquiries = leads.length;
  const avgResponseMinutes = responseCount > 0 ? Math.round(responseTimeSumMinutes / responseCount) : null;
  const responseTimeStr = avgResponseMinutes !== null ? `${avgResponseMinutes} mins` : 'N/A';

  return {
    success: true,
    data: {
      metrics: {
        totalEnquiries,
        websiteFormEnquiries: sourceCounts['Website Form'],
        callEnquiries: sourceCounts['Call Enquiry'],
        whatsappEnquiries: sourceCounts['WhatsApp Enquiry'],
        qualifiedLeads: qualifiedCount,
        unqualifiedLeads: Math.max(0, totalEnquiries - qualifiedCount),
        pendingEnquiries: pendingCount,
        firstResponseTime: responseTimeStr,
        averageResponseTime: responseTimeStr,
        unattendedEnquiries: pendingCount,
      },
      sourcesDistribution: Object.entries(sourceCounts).map(([name, value]) => ({ name, value })),
      statusDistribution: Object.entries(statusCounts).map(([name, value]) => ({ name, value })),
    },
  };
};

const computeEpcNetwork = (
  rawEpcs,
  allOrders,
  epcStatus = 'all',
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  precomputedOrderStats = null
) => {
  const effectiveDays = clampActiveEpcDays(activeEpcDays);
  const orderStats = precomputedOrderStats || buildEpcOrderStats(allOrders, effectiveDays);

  const allEpcs = filterEpcsByStatus(rawEpcs, epcStatus, orderStats);
  const totalEpcs = allEpcs.length;
  const verifiedEpcs = allEpcs.filter((e) => isEpcVerified(e)).length;
  const verificationPendingRecords = allEpcs.filter((e) => isEpcVerificationPending(e));
  const verificationPendingEpcs = verificationPendingRecords.length;
  const pendingVerification = allEpcs.filter(
    (e) => e.has_account !== false && (e.gst_verification_status === 'pending_admin' || isEpcVerificationPending(e) || (!isEpcVerified(e) && e.status !== 'rejected'))
  ).length;
  const rejectedEpcs = allEpcs.filter(
    (e) => e.status === 'rejected'
  ).length;

  const verificationPendingList = verificationPendingRecords
    .map((e) => {
      const loginAt = e.last_store_login_at || e.last_activity_at || e.updated_at || e.created_at || null;
      return {
        id: e._id,
        name: e.company_name || e.name || 'Solar EPC Contractor',
        email: e.email || '',
        phone: e.phone || '',
        state: e.state_name || 'Regional',
        district: e.district_name || 'Central',
        sourceLabel: e.source_label || 'Database EPC',
        onboardingSource: e.onboarding_source || 'database',
        gstStatus: e.gst_verification_status || 'unverified',
        lastStoreLoginAt: loginAt,
        statusLabel: 'GST Onboarding Pending',
      };
    })
    .sort((a, b) => new Date(b.lastStoreLoginAt || 0) - new Date(a.lastStoreLoginAt || 0))
    .slice(0, 25);

  const buyerEpcs = allEpcs.filter((e) => isEpcBuyer(e, orderStats)).length;
  const activeEpcs = allEpcs.filter((e) => isEpcActive(e, orderStats)).length;
  const epcsWithOrders = buyerEpcs;
  const epcsWithoutOrders = Math.max(0, totalEpcs - buyerEpcs);
  const inactiveBuyerEpcs = Math.max(0, buyerEpcs - activeEpcs);
  const inactiveEpcs = Math.max(0, totalEpcs - activeEpcs);

  const topEpcs = allEpcs
    .filter((e) => isEpcBuyer(e, orderStats))
    .map((e) => {
      const stats = e._orderStats || {};
      return {
        id: e._id,
        name: e.company_name || e.name || 'Solar EPC Contractor',
        gstin: e.gstin || 'Unregistered',
        state: e.state_name || 'Regional',
        district: e.district_name || 'Central',
        totalOrders: stats.lifetimeOrders || e.lifetime_orders || 0,
        recentOrders: stats.recentOrders || e.recent_orders || 0,
        orderValue: Math.round((stats.orderValuePaise || e.order_value_paise || 0) / 100),
        lastOrderAt: stats.lastOrderAt || e.last_order_at || null,
        lastActive: stats.lastOrderAt || e.last_order_at || e.last_activity_at || e.updated_at || e.created_at,
        isActive: isEpcActive(e, orderStats),
      };
    })
    .sort((a, b) => b.orderValue - a.orderValue)
    .slice(0, 10);

  return {
    success: true,
    data: {
      activeEpcDays: effectiveDays,
      summary: {
        registeredEpcs: totalEpcs,
        verifiedEpcs,
        verificationPendingEpcs,
        buyerEpcs,
        pendingVerification,
        rejectedEpcs,
        activeEpcs,
        inactiveEpcs,
        inactiveBuyerEpcs,
        epcsWithOrders,
        epcsWithoutOrders,
        activeEpcDays: effectiveDays,
      },
      verificationFunnel: [
        { stage: 'Registered EPCs', count: totalEpcs },
        { stage: 'GST Verified', count: verifiedEpcs },
        { stage: 'Buyer EPCs', count: buyerEpcs },
        { stage: `Active EPCs (${effectiveDays}d)`, count: activeEpcs },
      ],
      verificationPendingList,
      topEpcs,
    },
  };
};

const computeSalesPipeline = (bdeLeads, epcLeads, epcQuotes, epcOrders) => {
  const totalLeads = bdeLeads.length + epcLeads.length;

  const contactedCount =
    bdeLeads.filter((l) => ['contacted', 'follow_up_scheduled', 'interested', 'completed'].includes(l.lead_status)).length +
    epcLeads.filter((l) => ['Contacted', 'Interested', 'Follow-up'].includes(l.lead_status)).length;

  const qualifiedCount =
    bdeLeads.filter((l) => ['interested', 'approved', 'converted', 'onboarded'].includes(l.lead_status)).length +
    epcLeads.filter((l) => ['Interested', 'Onboarding Started', 'Onboarded'].includes(l.lead_status) || l.gst_verified).length;

  const quotesCount = epcQuotes.length;
  const followUpsCount =
    bdeLeads.filter((l) => l.lead_status === 'follow_up_scheduled' || l.follow_up_date).length +
    epcLeads.filter((l) => l.lead_status === 'Follow-up').length;

  const trialOrdersCount = epcOrders.filter((o) => o.is_trial_order || o.order_type === 'trial_order').length;
  const confirmedOrdersCount = epcOrders.filter((o) => PIPELINE_CONFIRMED_STATUSES.includes(o.order_status)).length;

  const pipelineStages = [
    { stage: 'New Lead', count: totalLeads },
    { stage: 'Contacted', count: contactedCount },
    { stage: 'Qualified', count: qualifiedCount },
    { stage: 'Quotation Generated', count: quotesCount },
    { stage: 'Follow-up', count: followUpsCount },
    { stage: 'Trial Order', count: trialOrdersCount },
    { stage: 'Confirmed Order (Won)', count: confirmedOrdersCount },
  ];

  const lostReasons = {
    Price: 0,
    Competition: 0,
    'No Response': 0,
    'Product Mismatch': 0,
    'Customer Cancelled': 0,
    Other: 0,
  };

  epcQuotes.forEach((q) => {
    if (q.lost_reason) {
      const r = q.lost_reason.toLowerCase();
      if (r.includes('price') || r.includes('cost')) lostReasons.Price += 1;
      else if (r.includes('compet') || r.includes('vendor')) lostReasons.Competition += 1;
      else if (r.includes('response') || r.includes('reach')) lostReasons['No Response'] += 1;
      else if (r.includes('mismatch') || r.includes('spec')) lostReasons['Product Mismatch'] += 1;
      else if (r.includes('cancel')) lostReasons['Customer Cancelled'] += 1;
      else lostReasons.Other += 1;
    }
  });

  return {
    success: true,
    data: {
      summary: {
        totalLeads,
        contacted: contactedCount,
        qualified: qualifiedCount,
        quotations: quotesCount,
        followUpsDue: followUpsCount,
        trialOrders: trialOrdersCount,
        confirmedOrders: confirmedOrdersCount,
        lostLeads: Object.values(lostReasons).reduce((a, b) => a + b, 0),
      },
      pipelineStages,
      lostReasonsDistribution: Object.entries(lostReasons).map(([name, value]) => ({ name, value })),
    },
  };
};

const computeConversionAnalytics = ({ visits, enquiries, quotes, orders, campaigns, currentStart, currentEnd }) => {
  const rawVisitors =
    new Set(visits.map((v) => v.visitor_id || v.visitor_session_id || v.ip_address).filter(Boolean)).size ||
    visits.length;
  const totalEnquiries = enquiries.length;
  const uniqueVisitors = rawVisitors > 0 ? rawVisitors : totalEnquiries;

  const qualifiedLeads = enquiries.filter(
    (l) => ['Interested', 'Follow-up', 'Onboarding Started', 'Onboarded'].includes(l.lead_status) || l.gst_verified
  ).length;
  const totalQuotations = quotes.length;
  const totalOrdersPlaced = orders.filter((o) => o.order_status !== 'cancelled').length;

  const campaignLeads = campaigns.reduce((sum, c) => sum + (c.stats?.form_submissions || 0), 0);
  const campaignOrders = campaigns.reduce((sum, c) => sum + (c.stats?.conversions || 0), 0);

  const conversions = [
    {
      id: 'visitor_to_enquiry',
      metric: 'Visitor to Enquiry',
      formula: rawVisitors > 0 ? 'Enquiries ÷ Unique Visitors × 100' : 'Inbound Enquiries (Web Telemetry Setup Pending)',
      ratio: rawVisitors > 0 ? safeRatio(totalEnquiries, rawVisitors) : totalEnquiries > 0 ? 100 : 0,
      numerator: totalEnquiries,
      denominator: uniqueVisitors,
      unit: '%',
    },
    {
      id: 'enquiry_to_qualified',
      metric: 'Enquiry to Onboarded Lead',
      formula: 'Onboarded Leads ÷ Total Enquiries × 100',
      ratio: safeRatio(qualifiedLeads, totalEnquiries),
      numerator: qualifiedLeads,
      denominator: totalEnquiries,
      unit: '%',
    },
    {
      id: 'qualified_to_quotation',
      metric: 'Onboarded Lead to Quotation',
      formula: 'Quotations Generated ÷ Onboarded Leads × 100',
      ratio: safeRatio(totalQuotations, qualifiedLeads),
      numerator: totalQuotations,
      denominator: qualifiedLeads,
      unit: '%',
    },
    {
      id: 'quotation_to_order',
      metric: 'Quotation to Order',
      formula: 'Orders Placed from Quotations ÷ Quotations × 100',
      ratio: safeRatio(totalOrdersPlaced, totalQuotations),
      numerator: totalOrdersPlaced,
      denominator: totalQuotations,
      unit: '%',
    },
    {
      id: 'lead_to_order',
      metric: 'Lead to Order',
      formula: 'Orders Placed ÷ Total Enquiries × 100',
      ratio: safeRatio(totalOrdersPlaced, totalEnquiries),
      numerator: totalOrdersPlaced,
      denominator: totalEnquiries,
      unit: '%',
    },
    {
      id: 'campaign_conversion',
      metric: 'Campaign Conversion',
      formula: campaignLeads > 0 ? 'Orders Attributed to Campaign ÷ Campaign Leads × 100' : 'No Broadcast Campaigns Active',
      ratio: safeRatio(campaignOrders, campaignLeads),
      numerator: campaignOrders,
      denominator: campaignLeads,
      unit: '%',
    },
  ];

  return {
    success: true,
    data: {
      conversions,
      dateRange: { start: currentStart, end: currentEnd },
    },
  };
};

const computeKitDemand = (quotes, orders, configuredKits) => {
  const demandMap = new Map();
  const demandByCap = new Map();
  const demandList = [];

  (configuredKits || []).forEach((k) => {
    const id = k._id.toString();
    const capNum = Number(k.kit_capacity_kw || k.capacity || k.name.match(/(\d+)\s*(?:kw|k\.w)/i)?.[1] || 1);
    const entry = {
      id,
      kitName: k.name,
      category: k.name,
      capacity: `${capNum} kW`,
      capacityKw: capNum,
      lowerName: k.name.toLowerCase(),
      lowerCap: `${capNum} kw`,
      estimatedQty: 0,
      estimatedKw: 0,
      confirmedQty: 0,
      confirmedKw: 0,
      estValuePaise: 0,
    };
    demandMap.set(id, entry);
    demandList.push(entry);
    if (!demandByCap.has(capNum)) demandByCap.set(capNum, entry);
  });

  quotes.forEach((q) => {
    const kitId = q.combo_kit_id ? q.combo_kit_id.toString() : null;
    let target = kitId && demandMap.get(kitId);
    if (!target) {
      target = demandByCap.get(Number(q.kit_capacity_kw || q.total_kw || 1));
    }
    if (target) {
      const qty = Number(q.quantity || 1);
      const kw = Number(q.total_kw || target.capacityKw * qty);
      target.estimatedQty += qty;
      target.estimatedKw += kw;
      target.estValuePaise += q.total_amount_paise || 0;
    }
  });

  orders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const kitId = item.combo_kit_id ? item.combo_kit_id.toString() : null;
      let target = kitId && demandMap.get(kitId);
      if (!target) {
        const name = (item.item_name || item.name || '').toLowerCase();
        target = demandList.find((k) => name.includes(k.lowerName) || name.includes(k.lowerCap));
      }
      if (target) {
        const qty = Number(item.quantity || 1);
        target.confirmedQty += qty;
        target.confirmedKw += target.capacityKw * qty;
      }
    });
  });

  const reportRows = demandList.map((d) => ({
    id: d.id,
    kitName: d.kitName,
    category: d.kitName,
    capacity: d.capacity,
    estimatedQuantity: d.estimatedQty,
    estimatedKw: Math.round(d.estimatedKw),
    confirmedQuantity: d.confirmedQty,
    confirmedKw: Math.round(d.confirmedKw),
    estimatedOrderValue: Math.round(d.estValuePaise / 100),
  }));

  const totalEstimatedKw = reportRows.reduce((sum, r) => sum + r.estimatedKw, 0);
  const totalConfirmedKw = reportRows.reduce((sum, r) => sum + r.confirmedKw, 0);
  const totalEstimatedQty = reportRows.reduce((sum, r) => sum + (r.estimatedQuantity || 0), 0);
  const totalConfirmedQty = reportRows.reduce((sum, r) => sum + (r.confirmedQuantity || 0), 0);

  return {
    success: true,
    data: {
      summary: {
        totalEstimatedDemandQty: totalEstimatedQty,
        confirmedKitDemandQty: totalConfirmedQty,
        pendingKitDemandQty: Math.max(0, totalEstimatedQty - totalConfirmedQty),
        totalEstimatedDemandKw: totalEstimatedKw,
        confirmedKitDemandKw: totalConfirmedKw,
        pendingKitDemandKw: Math.max(0, totalEstimatedKw - totalConfirmedKw),
        totalEstimatedValueInr: reportRows.reduce((sum, r) => sum + r.estimatedOrderValue, 0),
      },
      demandRows: reportRows,
    },
  };
};

const computeGeographyAnalytics = ({
  states,
  districtsMaster = [],
  rawEpcs,
  leads,
  orders,
  visits = [],
  visitGroups = null,
  epcStatus = 'all',
  state = null,
  metric = 'revenue',
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  precomputedOrderStats = null,
}) => {
  const orderStats = precomputedOrderStats || buildEpcOrderStats(orders, activeEpcDays);
  const epcs = filterEpcsByStatus(rawEpcs, epcStatus, orderStats);

  // Build canonical district lookup from GeoLevel2 + GeoLevel1 so dirty/duplicate strings never pollute the map
  const stateIdToName = new Map();
  (states || []).forEach((s) => {
    const nm = normalizeStateName(s.name || s.state_name);
    if (s._id && nm) stateIdToName.set(String(s._id), nm);
  });
  const distByStateMap = new Map();
  const globalDistMap = new Map();
  (districtsMaster || []).forEach((dm) => {
    const canonical = String(dm.name || dm.district_name || '').trim();
    if (!canonical) return;
    const key = canonical.toLowerCase();
    const stName = normalizeStateName(dm.state_name) || stateIdToName.get(String(dm.level_1 || dm.state_id || '')) || '';
    if (stName) {
      if (!distByStateMap.has(stName)) distByStateMap.set(stName, new Map());
      distByStateMap.get(stName).set(key, canonical);
    }
    if (!globalDistMap.has(key)) globalDistMap.set(key, canonical);
  });

  const normalizeDistrictForState = (stName, rawDist) => {
    const raw = String(rawDist || '').trim();
    if (!raw || /^\d+$/.test(raw) || raw.length < 2) return 'Other / Unmapped';
    const stateLookup = distByStateMap.get(stName);
    const lower = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    if (stateLookup?.has(lower)) return stateLookup.get(lower);
    // Strip trailing state name (e.g. "alwar rajasthan" -> "alwar")
    if (stName && stName !== 'Other') {
      const stripped = lower.replace(new RegExp(`\\s*,?\\s*${stName.toLowerCase()}$`, 'i'), '').trim();
      if (stripped && stateLookup?.has(stripped)) return stateLookup.get(stripped);
    }
    if (globalDistMap.has(lower)) return globalDistMap.get(lower);
    // If master districts exist for this state, group unrecognized garbage into Other / Unmapped
    if (stateLookup && stateLookup.size > 0) return 'Other / Unmapped';
    return raw.replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const stateMap = {};
  const createStateBucket = (name, code) => ({
    state: name,
    code: code || name.slice(0, 2).toUpperCase(),
    visitors: 0,
    enquiries: 0,
    registeredEpcs: 0,
    verifiedEpcs: 0,
    verificationPendingEpcs: 0,
    buyerEpcs: 0,
    activeEpcs: 0,
    estimatedDemandKw: 0,
    confirmedOrders: 0,
    revenue: 0,
    districts: {},
  });
  const ensureDistrict = (stName, distName) => {
    if (!stateMap[stName]) stateMap[stName] = createStateBucket(stName);
    if (!stateMap[stName].districts[distName]) {
      stateMap[stName].districts[distName] = {
        district: distName,
        visitors: 0,
        enquiries: 0,
        registeredEpcs: 0,
        verifiedEpcs: 0,
        verificationPendingEpcs: 0,
        buyerEpcs: 0,
        activeEpcs: 0,
        estimatedDemandKw: 0,
        confirmedOrders: 0,
        revenue: 0,
      };
    }
    return stateMap[stName].districts[distName];
  };

  INDIA_STANDARD_STATES.forEach((nm) => {
    stateMap[nm] = createStateBucket(nm);
  });

  (states || []).forEach((s) => {
    const name = normalizeStateName(s.name || s.state_name);
    if (name && !stateMap[name]) {
      stateMap[name] = createStateBucket(name, s.code);
    }
  });

  epcs.forEach((e) => {
    const s = normalizeStateName(e.state_name) || 'Other';
    const d = normalizeDistrictForState(s, e.district_name);
    const dist = ensureDistrict(s, d);
    stateMap[s].registeredEpcs += 1;
    dist.registeredEpcs += 1;

    if (isEpcVerified(e)) {
      stateMap[s].verifiedEpcs += 1;
      dist.verifiedEpcs += 1;
    }
    if (isEpcVerificationPending(e)) {
      stateMap[s].verificationPendingEpcs += 1;
      dist.verificationPendingEpcs += 1;
    }
    if (isEpcBuyer(e, orderStats)) {
      stateMap[s].buyerEpcs += 1;
      dist.buyerEpcs += 1;
    }
    if (isEpcActive(e, orderStats)) {
      stateMap[s].activeEpcs += 1;
      dist.activeEpcs += 1;
    }
  });

  if (Array.isArray(visitGroups)) {
    visitGroups.forEach((g) => {
      const id = g._id || {};
      if (!id.state_name && !id.district_name && !id.city_name) return;
      if (id.country_name && !/^india$/i.test(String(id.country_name).trim())) return;
      const s = normalizeStateName(id.state_name) || 'Other';
      const d = normalizeDistrictForState(s, id.district_name || id.city_name);
      const cnt = Number(g.count) || 0;
      const dist = ensureDistrict(s, d);
      stateMap[s].visitors += cnt;
      dist.visitors += cnt;
    });
  } else {
    visits.forEach((v) => {
      if (!v.state_name && !v.district_name && !v.city_name) return;
      if (v.country_name && !/^india$/i.test(String(v.country_name).trim())) return;
      const s = normalizeStateName(v.state_name) || 'Other';
      const d = normalizeDistrictForState(s, v.district_name || v.city_name);
      const dist = ensureDistrict(s, d);
      stateMap[s].visitors += 1;
      dist.visitors += 1;
    });
  }

  leads.forEach((l) => {
    const s = normalizeStateName(l.state_name) || 'Other';
    const d = normalizeDistrictForState(s, l.district_name);
    const dist = ensureDistrict(s, d);
    stateMap[s].enquiries += 1;
    dist.enquiries += 1;
  });

  orders.forEach((o) => {
    const s = normalizeStateName(o.delivery_address?.state_name) || 'Other';
    const d = normalizeDistrictForState(s, o.delivery_address?.district_name);
    const rev = Math.round((o.grand_total_paise || 0) / 100);
    const kw =
      o.order_load_metrics?.total_kw ||
      (o.items || []).reduce((acc, it) => acc + (it.kit_capacity_kw || it.capacity_kw || 1) * (it.quantity || 1), 0) ||
      0;

    const dist = ensureDistrict(s, d);
    stateMap[s].confirmedOrders += 1;
    stateMap[s].revenue += rev;
    stateMap[s].estimatedDemandKw += kw;

    dist.confirmedOrders += 1;
    dist.revenue += rev;
    dist.estimatedDemandKw += kw;
  });

  const normalizedFilterState = state && state !== 'all' ? normalizeStateName(state).toLowerCase() : null;
  const data = Object.values(stateMap)
    .filter((st) => !normalizedFilterState || st.state.toLowerCase() === normalizedFilterState)
    .map((st) => ({
      ...st,
      isHighDemandLowCoverage: st.estimatedDemandKw >= 25 && st.activeEpcs < 2,
      districtsCount: Object.keys(st.districts).length,
      districtsList: Object.values(st.districts),
    }));

  return {
    success: true,
    selectedMetric: metric,
    data,
  };
};

const CLUSTER_COLORS = [
  '#2563eb', '#059669', '#7c3aed', '#ea580c', '#0891b2',
  '#db2777', '#0d9488', '#d97706', '#4f46e5', '#65a30d',
  '#e11d48', '#0284c7',
];

const buildTerritoryIndex = (records, getState, getDistrict) => {
  const byStateDist = new Map();
  const noStateByDist = new Map();
  const allByDist = new Map();

  records.forEach((rec) => {
    const d = cleanGeoKey(getDistrict(rec));
    if (!d) return;
    const s = cleanGeoKey(getState(rec));

    let allArr = allByDist.get(d);
    if (!allArr) {
      allArr = [];
      allByDist.set(d, allArr);
    }
    allArr.push(rec);

    if (!s) {
      let arr = noStateByDist.get(d);
      if (!arr) {
        arr = [];
        noStateByDist.set(d, arr);
      }
      arr.push(rec);
    } else {
      const key = `${s}::${d}`;
      let arr = byStateDist.get(key);
      if (!arr) {
        arr = [];
        byStateDist.set(key, arr);
      }
      arr.push(rec);
    }
  });

  return {
    getForCluster(clusterStateClean, assignedDistricts = []) {
      const matched = [];
      const seenDistricts = new Set();
      assignedDistricts.forEach((rawDist) => {
        const dClean = cleanGeoKey(rawDist);
        if (!dClean || seenDistricts.has(dClean)) return;
        seenDistricts.add(dClean);
        if (!clusterStateClean) {
          const list = allByDist.get(dClean);
          if (list) matched.push(...list);
        } else {
          const withState = byStateDist.get(`${clusterStateClean}::${dClean}`);
          if (withState) matched.push(...withState);
          const noState = noStateByDist.get(dClean);
          if (noState) matched.push(...noState);
        }
      });
      return matched;
    },
  };
};

const computeClusterGeographyAnalytics = ({
  clusters,
  rawEpcs,
  leads,
  orders,
  epcStatus = 'all',
  metric = 'revenue',
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  precomputedOrderStats = null,
}) => {
  const orderStats = precomputedOrderStats || buildEpcOrderStats(orders, activeEpcDays);
  const epcs = filterEpcsByStatus(rawEpcs, epcStatus, orderStats);

  const ordersIdx = buildTerritoryIndex(
    orders,
    (o) => o.delivery_address?.state_name,
    (o) => o.delivery_address?.district_name
  );
  const epcsIdx = buildTerritoryIndex(
    epcs,
    (e) => e.state_name,
    (e) => e.district_name
  );
  const leadsIdx = buildTerritoryIndex(
    leads,
    (l) => l.state_name,
    (l) => l.district_name
  );
  const leadsByClusterId = new Map();
  leads.forEach((l) => {
    if (l.cluster_id) {
      const cid = String(l.cluster_id);
      let arr = leadsByClusterId.get(cid);
      if (!arr) {
        arr = [];
        leadsByClusterId.set(cid, arr);
      }
      arr.push(l);
    }
  });

  const districtClusterMap = {};
  const clusterSummaries = [];

  clusters.forEach((c, idx) => {
    const assignedDistricts = c.district_names || [];
    const clusterColor = c.color_code || CLUSTER_COLORS[idx % CLUSTER_COLORS.length];
    const clusterStateClean = cleanGeoKey(c.state_name);

    let clusterRevenue = 0;
    let clusterOrders = 0;
    let clusterDemandKw = 0;
    let clusterEnquiries = 0;
    let clusterActiveEpcs = 0;
    let clusterBuyerEpcs = 0;
    let clusterVerifiedEpcs = 0;
    let clusterVerificationPendingEpcs = 0;
    let clusterRegisteredEpcs = 0;

    const districtMetrics = {};
    const cleanToOrigDistrict = new Map();
    assignedDistricts.forEach((d) => {
      districtMetrics[d] = {
        district: d,
        revenue: 0,
        orders: 0,
        demandKw: 0,
        enquiries: 0,
        activeEpcs: 0,
        buyerEpcs: 0,
        verifiedEpcs: 0,
        verificationPendingEpcs: 0,
        registeredEpcs: 0,
      };
      cleanToOrigDistrict.set(cleanGeoKey(d), d);
    });

    ordersIdx.getForCluster(clusterStateClean, assignedDistricts).forEach((o) => {
      const oDist = cleanGeoKey(o.delivery_address?.district_name);
      const rev = Math.round((o.grand_total_paise || 0) / 100);
      const kw =
        o.order_load_metrics?.total_kw ||
        (o.items || []).reduce((acc, it) => acc + (it.kit_capacity_kw || it.capacity_kw || 1) * (it.quantity || 1), 0) ||
        0;

      clusterRevenue += rev;
      clusterOrders += 1;
      clusterDemandKw += kw;

      const matchedDistrict = cleanToOrigDistrict.get(oDist);
      if (matchedDistrict && districtMetrics[matchedDistrict]) {
        districtMetrics[matchedDistrict].revenue += rev;
        districtMetrics[matchedDistrict].orders += 1;
        districtMetrics[matchedDistrict].demandKw += kw;
      }
    });

    const seenLeadRefs = new Set();
    const clusterLeadCandidates = [
      ...(leadsByClusterId.get(String(c._id)) || []),
      ...leadsIdx.getForCluster(clusterStateClean, assignedDistricts),
    ];
    clusterLeadCandidates.forEach((l) => {
      if (seenLeadRefs.has(l)) return;
      seenLeadRefs.add(l);
      clusterEnquiries += 1;
      const matchedDistrict = cleanToOrigDistrict.get(cleanGeoKey(l.district_name));
      if (matchedDistrict && districtMetrics[matchedDistrict]) {
        districtMetrics[matchedDistrict].enquiries += 1;
      }
    });

    epcsIdx.getForCluster(clusterStateClean, assignedDistricts).forEach((e) => {
      clusterRegisteredEpcs += 1;
      const epcVerified = isEpcVerified(e);
      const epcVerificationPending = isEpcVerificationPending(e);
      const epcBuyer = isEpcBuyer(e, orderStats);
      const epcActive = isEpcActive(e, orderStats);
      if (epcVerified) clusterVerifiedEpcs += 1;
      if (epcVerificationPending) clusterVerificationPendingEpcs += 1;
      if (epcBuyer) clusterBuyerEpcs += 1;
      if (epcActive) clusterActiveEpcs += 1;

      const matchedDistrict = cleanToOrigDistrict.get(cleanGeoKey(e.district_name));
      if (matchedDistrict && districtMetrics[matchedDistrict]) {
        districtMetrics[matchedDistrict].registeredEpcs += 1;
        if (epcVerified) districtMetrics[matchedDistrict].verifiedEpcs += 1;
        if (epcVerificationPending) districtMetrics[matchedDistrict].verificationPendingEpcs += 1;
        if (epcBuyer) districtMetrics[matchedDistrict].buyerEpcs += 1;
        if (epcActive) districtMetrics[matchedDistrict].activeEpcs += 1;
      }
    });

    const franchiseeName =
      c.assigned_franchisee_id?.company_name ||
      c.assigned_franchisee_id?.business_name ||
      c.assigned_franchisee_id?.store_name ||
      (c.status === 'available' ? 'Open for Allocation' : 'Unassigned');

    const bdeName = c.primary_bde_id?.full_name || c.primary_bde_id?.name || 'Not Assigned';
    const bdePhone = c.primary_bde_id?.mobile_number || '';

    const clusterObj = {
      id: String(c._id),
      name: c.cluster_name,
      code: c.cluster_code,
      state: c.state_name,
      districts: assignedDistricts,
      districtsCount: assignedDistricts.length,
      districtMetrics: Object.values(districtMetrics),
      status: c.status || 'available',
      color: clusterColor,
      franchisee: franchiseeName,
      franchiseeId: c.assigned_franchisee_id?._id || null,
      franchiseePhone: c.assigned_franchisee_id?.phone || '',
      bde: bdeName,
      bdeId: c.primary_bde_id?._id || null,
      bdePhone,
      setupFee: c.setup_fee_config?.total_payable || 135000,
      agreementYears: c.setup_fee_config?.agreement_duration_years || 2,
      revenue: clusterRevenue,
      estimatedDemandKw: clusterDemandKw,
      confirmedOrders: clusterOrders,
      enquiries: clusterEnquiries,
      activeEpcs: clusterActiveEpcs,
      buyerEpcs: clusterBuyerEpcs,
      verifiedEpcs: clusterVerifiedEpcs,
      verificationPendingEpcs: clusterVerificationPendingEpcs,
      registeredEpcs: clusterRegisteredEpcs,
    };

    clusterSummaries.push(clusterObj);

    assignedDistricts.forEach((d) => {
      const key = cleanGeoKey(d);
      districtClusterMap[key] = {
        clusterId: String(c._id),
        clusterName: c.cluster_name,
        clusterCode: c.cluster_code,
        clusterState: c.state_name,
        clusterStatus: c.status || 'available',
        clusterColor,
        franchisee: franchiseeName,
        bde: bdeName,
        clusterRevenue,
        clusterDemandKw,
        clusterOrders,
        clusterEnquiries,
        clusterActiveEpcs,
        clusterBuyerEpcs,
        clusterVerifiedEpcs,
        clusterVerificationPendingEpcs,
        clusterRegisteredEpcs,
      };
    });
  });

  const summary = {
    totalClusters: clusterSummaries.length,
    allottedClusters: clusterSummaries.filter((c) => c.status === 'allotted').length,
    availableClusters: clusterSummaries.filter((c) => c.status === 'available').length,
    reservedClusters: clusterSummaries.filter((c) => c.status === 'reserved').length,
    totalRevenue: clusterSummaries.reduce((sum, c) => sum + c.revenue, 0),
    totalDemandKw: clusterSummaries.reduce((sum, c) => sum + c.estimatedDemandKw, 0),
    totalOrders: clusterSummaries.reduce((sum, c) => sum + c.confirmedOrders, 0),
    totalEnquiries: clusterSummaries.reduce((sum, c) => sum + c.enquiries, 0),
    totalActiveEpcs: clusterSummaries.reduce((sum, c) => sum + c.activeEpcs, 0),
    totalBuyerEpcs: clusterSummaries.reduce((sum, c) => sum + c.buyerEpcs, 0),
    totalVerifiedEpcs: clusterSummaries.reduce((sum, c) => sum + c.verifiedEpcs, 0),
    totalVerificationPendingEpcs: clusterSummaries.reduce((sum, c) => sum + c.verificationPendingEpcs, 0),
    totalRegisteredEpcs: clusterSummaries.reduce((sum, c) => sum + c.registeredEpcs, 0),
    totalDistrictsCovered: Object.keys(districtClusterMap).length,
  };

  return {
    success: true,
    selectedMetric: metric,
    summary,
    clusters: clusterSummaries,
    districtClusterMap,
  };
};

const computeRevenueMargin = (allOrders, configuredKits) => {
  const activeOrders = allOrders.filter((o) => o.order_status !== 'cancelled');
  const confirmedOrders = allOrders.filter((o) => VALID_ORDER_STATUSES.includes(o.order_status));
  const cancelledOrders = allOrders.filter((o) => o.order_status === 'cancelled');

  const effectiveOrders = confirmedOrders.length > 0 ? confirmedOrders : activeOrders;
  const totalEffectiveOrders = effectiveOrders.length;

  const totalOrderValueInr = Math.round(
    effectiveOrders.reduce((sum, o) => sum + (o.grand_total_paise || 0), 0) / 100
  );
  const averageOrderSizeInr = totalEffectiveOrders > 0 ? Math.round(totalOrderValueInr / totalEffectiveOrders) : 0;

  const kitMap = new Map();
  (configuredKits || []).forEach((k) => kitMap.set(k._id.toString(), k));

  let totalCogsInr = 0;
  effectiveOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const qty = item.quantity || 1;
      const matchingKit = item.combo_kit_id ? kitMap.get(item.combo_kit_id.toString()) : null;
      const itemCostPaise = item.cost_price_paise || matchingKit?.bom_cost_paise || matchingKit?.cost_price_paise || 0;
      totalCogsInr += (itemCostPaise * qty) / 100;
    });
  });
  totalCogsInr = Math.round(totalCogsInr);

  const grossMarginInr = Math.max(0, totalOrderValueInr - totalCogsInr);
  const grossMarginPct = totalOrderValueInr > 0 ? Number(((grossMarginInr / totalOrderValueInr) * 100).toFixed(1)) : 0;

  let realizedRevenueInr = 0;
  effectiveOrders.forEach((o) => {
    if (o.offline_payment?.verification_status === 'approved') {
      realizedRevenueInr += o.offline_payment.amount_paid || Math.round((o.grand_total_paise || 0) / 100);
    }
  });

  const pendingCollectionsInr = Math.max(0, totalOrderValueInr - realizedRevenueInr);

  let overdueCollectionsInr = 0;
  const now = new Date();
  effectiveOrders.forEach((o) => {
    const mList = Array.isArray(o.payment_milestones)
      ? o.payment_milestones
      : o.payment_milestones?.milestones || [];

    mList.forEach((m) => {
      if (m.due_date && new Date(m.due_date) < now && m.status !== 'paid' && m.payment_status !== 'paid') {
        overdueCollectionsInr += Math.round((m.amount_paise || (m.amount ? m.amount * 100 : 0)) / 100);
      }
    });
  });

  const cancelledOrderValueInr = Math.round(
    cancelledOrders.reduce((sum, o) => sum + (o.grand_total_paise || 0), 0) / 100
  );

  const kitTypeRevenue = {};
  (configuredKits || []).forEach((k) => {
    kitTypeRevenue[k.name] = 0;
  });

  effectiveOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const kitId = item.combo_kit_id ? item.combo_kit_id.toString() : null;
      const matching = kitId ? kitMap.get(kitId) : null;
      const kitName = matching?.name || item.item_name || item.name || 'Combo Kit';
      const itemRev = Math.round((item.total_price_paise || (item.unit_price_paise || 0) * (item.quantity || 1)) / 100);
      kitTypeRevenue[kitName] = (kitTypeRevenue[kitName] || 0) + itemRev;
    });
  });

  return {
    success: true,
    data: {
      kpis: {
        totalOrderValue: totalOrderValueInr,
        averageOrderSize: averageOrderSizeInr,
        grossSales: totalOrderValueInr,
        approvedCogs: totalCogsInr,
        grossMargin: grossMarginInr,
        grossMarginPct,
        realizedRevenue: realizedRevenueInr,
        pendingCollections: pendingCollectionsInr,
        overdueCollections: overdueCollectionsInr,
        totalOrders: totalEffectiveOrders,
        cancelledOrderValue: cancelledOrderValueInr,
      },
      revenueByKitType: Object.entries(kitTypeRevenue).map(([name, value]) => ({ name, value })),
    },
  };
};

const computeCampaignPerformance = (campaigns = []) => {
  const campaignList = campaigns.map((c) => {
    const stats = c.stats || {};
    const sent = stats.messages_sent || 0;
    const delivered = stats.delivered || 0;
    const read = stats.opened_or_read || 0;
    const clicks = stats.link_clicks || 0;
    const enquiries = stats.form_submissions || 0;
    const qualified = stats.qualified_leads || 0;
    const orders = stats.conversions || 0;
    const revenue = stats.revenue_generated || 0;
    const conversionRate = enquiries > 0 ? ((orders / enquiries) * 100).toFixed(1) : '0.0';
    const recipientTotal = typeof c.recipientsCount === 'number' ? c.recipientsCount : (c.recipients || []).length || 0;

    return {
      id: c._id,
      campaignName: c.campaign_name || 'Solar Promotion',
      campaignType: c.campaign_type || 'both',
      channel: c.campaign_type === 'both' ? 'Email & WhatsApp' : c.campaign_type === 'email' ? 'Email' : 'WhatsApp',
      audience: c.target_audience_filters?.tier || 'All EPCs',
      totalAudience: recipientTotal,
      eligibleAudience: recipientTotal,
      sent,
      delivered,
      opened: read,
      clicks,
      enquiries,
      qualifiedLeads: qualified,
      orders,
      revenue,
      conversionRate,
    };
  });

  return {
    success: true,
    data: { campaigns: campaignList },
  };
};

const dispatchThrottledAdminAlert = (payload) => {
  const alertType = payload?.metadata?.alert_type;
  const clusterId = payload?.metadata?.cluster_id;
  if (alertType && clusterId) {
    const cacheKey = `${alertType}:${clusterId}`;
    if (alertDispatchCache.get(cacheKey)) return;
    alertDispatchCache.set(cacheKey, true);
  }
  sendDeduplicatedAdminAlert(payload).catch(() => {});
};

const computeInsightsAi = ({
  clusters,
  allEpcs,
  clusterGoals,
  orders,
  quotes,
  leads,
  websiteLeads,
  configuredKits,
  benchmarkThreshold = 50,
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  precomputedOrderStats = null,
}) => {
  const effectiveDays = clampActiveEpcDays(activeEpcDays);
  const orderStats = precomputedOrderStats || buildEpcOrderStats(orders, effectiveDays);

  const checkEpcVerified = (e) => isEpcVerified(e);
  const checkEpcVerificationPending = (e) => isEpcVerificationPending(e);
  const checkEpcBuyer = (e) => isEpcBuyer(e, orderStats);
  const checkEpcActive = (e) => isEpcActive(e, orderStats);

  const goalsByCluster = new Map();
  clusterGoals.forEach((g) => {
    if (g.cluster_id) goalsByCluster.set(g.cluster_id.toString(), g);
  });

  const epcTerritoryIdx = buildTerritoryIndex(allEpcs, (e) => e.state_name, (e) => e.district_name);
  const epcsByClusterId = new Map();
  const epcsByFranchisee = new Map();
  allEpcs.forEach((e) => {
    if (e.cluster_id) {
      const cid = String(e.cluster_id);
      let arr = epcsByClusterId.get(cid);
      if (!arr) {
        arr = [];
        epcsByClusterId.set(cid, arr);
      }
      arr.push(e);
    }
    const ids = new Set();
    if (e.onboarded_by_reseller_id) ids.add(String(e.onboarded_by_reseller_id));
    if (e.primary_reseller_id) ids.add(String(e.primary_reseller_id));
    if (e.assigned_franchisee_id) ids.add(String(e.assigned_franchisee_id));
    ids.forEach((fid) => {
      let arr = epcsByFranchisee.get(fid);
      if (!arr) {
        arr = [];
        epcsByFranchisee.set(fid, arr);
      }
      arr.push(e);
    });
  });

  const clusterByStateDist = new Map();
  const clusterByDistOnly = new Map();
  clusters.forEach((c) => {
    const cs = cleanGeoKey(c.state_name);
    (c.district_names || []).forEach((dn) => {
      const cd = cleanGeoKey(dn);
      if (!cd) return;
      if (cs) clusterByStateDist.set(`${cs}::${cd}`, c);
      if (!clusterByDistOnly.has(cd)) clusterByDistOnly.set(cd, c);
    });
  });

  const getClusterForLocation = (districtName, stateName) => {
    const dClean = cleanGeoKey(districtName);
    if (!dClean) return null;
    const sClean = cleanGeoKey(stateName);
    if (sClean) {
      const exact = clusterByStateDist.get(`${sClean}::${dClean}`);
      if (exact) return exact;
    }
    return clusterByDistOnly.get(dClean) || null;
  };

  const clusterPotentialList = [];
  const campaignSuggestionsList = [];
  const threeMonthGoalsList = [];

  let newFranchiseeOppCount = 0;
  let campaignSuggestionsCount = 0;
  let threeMonthGoalsInProgressCount = 0;
  const now = new Date();

  for (const c of clusters) {
    const assignedDistricts = c.district_names || [];
    const clusterStateClean = cleanGeoKey(c.state_name);
    const hasFranchisee = Boolean(c.status === 'allotted' && c.assigned_franchisee_id);
    const franchiseeId = c.assigned_franchisee_id
      ? String(c.assigned_franchisee_id._id || c.assigned_franchisee_id)
      : null;
    const franchiseeName = hasFranchisee
      ? c.assigned_franchisee_id.business_name ||
        c.assigned_franchisee_id.company_name ||
        c.assigned_franchisee_id.name ||
        'Allotted Franchisee'
      : 'Not Available';
    const storeName = hasFranchisee ? c.assigned_franchisee_id.store_name || `${c.cluster_name} Store` : 'N/A';

    const territoryEpcs = epcTerritoryIdx.getForCluster(clusterStateClean, assignedDistricts);
    const taggedClusterEpcs = epcsByClusterId.get(String(c._id)) || [];
    const franchiseeEpcs = franchiseeId ? epcsByFranchisee.get(franchiseeId) || [] : [];
    const clusterEpcSet = new Set([...territoryEpcs, ...taggedClusterEpcs, ...franchiseeEpcs]);
    const clusterEpcs = Array.from(clusterEpcSet);

    const registeredEpcs = clusterEpcs.length;
    const verifiedEpcs = clusterEpcs.filter(checkEpcVerified).length;
    const verificationPendingEpcs = clusterEpcs.filter(checkEpcVerificationPending).length;
    const buyerEpcs = clusterEpcs.filter(checkEpcBuyer).length;
    const activeEpcs = clusterEpcs.filter(checkEpcActive).length;

    const misPotential = registeredEpcs;

    const clusterGoal = goalsByCluster.get(c._id.toString());
    const epcTarget = clusterGoal?.annual_epc_goal || benchmarkThreshold;
    const epcAchievement = activeEpcs;
    const epcGap = Math.max(0, epcTarget - epcAchievement);
    const achievementPct = epcTarget > 0 ? Math.min(100, Math.round((epcAchievement / epcTarget) * 100)) : 0;

    let conditionType = '';
    let suggestedAction = '';
    let actionBadge = '';

    if (!hasFranchisee) {
      if (misPotential >= benchmarkThreshold || registeredEpcs >= benchmarkThreshold) {
        conditionType = 'NEW_OPPORTUNITY';
        actionBadge = 'New Franchisee Opportunity';
        suggestedAction = `New Franchisee Opportunity: Cluster has reached the ${benchmarkThreshold} EPC benchmark (${registeredEpcs} registered, ${misPotential} prospective). No franchisee is currently assigned. Consider opening a new franchisee in this cluster.`;
        newFranchiseeOppCount += 1;

        dispatchThrottledAdminAlert({
          title: `New Franchisee Opportunity: ${c.cluster_name}`,
          message: `Cluster ${c.cluster_name} (${c.state_name}) has achieved the ${benchmarkThreshold} EPC potential benchmark (${misPotential} potential EPCs). No franchisee is currently assigned.`,
          category: 'epc',
          priority: 'high',
          action_url: '/admin-panel/home',
          metadata: {
            alert_type: 'new_franchisee_opportunity',
            cluster_id: String(c._id),
            cluster_name: c.cluster_name,
            state_name: c.state_name,
            potential_epcs: misPotential,
            benchmark: benchmarkThreshold,
          },
        });
      } else {
        conditionType = 'BUILDING_PIPELINE';
        actionBadge = 'Pipeline Building';
        suggestedAction = `Market Under Development: EPC potential (${misPotential}/${benchmarkThreshold}) is growing towards franchisee viability benchmark.`;
      }
    } else if (activeEpcs >= epcTarget) {
      conditionType = 'TARGET_ACHIEVED';
      actionBadge = 'Target Achieved';
      suggestedAction = `Target Achieved: Existing franchisee has achieved the approved active EPC target (${activeEpcs}/${epcTarget} Active EPCs).`;
    } else {
      conditionType = 'CAMPAIGN_REQUIRED';
      actionBadge = 'META Campaign Recommended';
      suggestedAction = `META Campaign Recommended: Active EPC target gap of ${epcGap} EPCs. Recommend acquiring new EPC registrations for franchisee store ${storeName}.`;
      campaignSuggestionsCount += 1;

      if (epcGap >= 5) {
        dispatchThrottledAdminAlert({
          title: `EPC Acquisition Required: ${c.cluster_name}`,
          message: `Franchisee ${franchiseeName} in ${c.cluster_name} has an active EPC target gap of ${epcGap} EPCs (${activeEpcs}/${epcTarget}). META campaign recommended.`,
          category: 'epc',
          priority: 'normal',
          action_url: '/admin-panel/home',
          metadata: {
            alert_type: 'franchisee_epc_acquisition',
            cluster_id: String(c._id),
            franchisee_id: String(c.assigned_franchisee_id._id),
            gap: epcGap,
          },
        });
      }
    }

    clusterPotentialList.push({
      id: String(c._id),
      cluster: c.cluster_name,
      clusterCode: c.cluster_code,
      state: c.state_name,
      districts: assignedDistricts,
      misPotential,
      registeredEpcs,
      verifiedEpcs,
      verificationPendingEpcs,
      buyerEpcs,
      activeEpcs,
      franchiseeAvailability: hasFranchisee ? 'Available' : 'Not Available',
      franchiseeName,
      storeName,
      epcTarget,
      epcAchievement,
      epcGap,
      achievementPct,
      conditionType,
      actionBadge,
      suggestedAction,
    });

    if (hasFranchisee && conditionType === 'CAMPAIGN_REQUIRED') {
      campaignSuggestionsList.push({
        id: String(c._id),
        cluster: c.cluster_name,
        state: c.state_name,
        franchisee: franchiseeName,
        franchiseeId: String(c.assigned_franchisee_id._id),
        store: storeName,
        registeredEpcs,
        verifiedEpcs,
        verificationPendingEpcs,
        buyerEpcs,
        activeEpcs,
        activeEpcTarget: epcTarget,
        remainingEpcTarget: epcGap,
        targetDuration: '3 Months',
        suggestedCampaign: 'META Campaign (EPC Acquisition)',
        campaignObjective: 'New EPC registrations for the franchisee store',
        recommendation: `Launch targeted META Lead Generation campaigns focused on electrical contractors and solar installers in ${assignedDistricts.slice(0, 3).join(', ')} to bridge the ${epcGap} active EPC gap for ${storeName}.`,
      });
    }

    if (hasFranchisee) {
      threeMonthGoalsInProgressCount += 1;
      let goalStartDate = clusterGoal?.created_at ? new Date(clusterGoal.created_at) : null;

      let earliestEpcDate = null;
      clusterEpcs.forEach((e) => {
        if (e.created_at) {
          const d = new Date(e.created_at);
          if (!Number.isNaN(d.getTime()) && (!earliestEpcDate || d < earliestEpcDate)) {
            earliestEpcDate = d;
          }
        }
      });

      if (!goalStartDate || Number.isNaN(goalStartDate.getTime())) {
        if (earliestEpcDate) {
          goalStartDate = earliestEpcDate;
        } else {
          const qMonth = Math.floor(now.getMonth() / 3) * 3;
          goalStartDate = new Date(now.getFullYear(), qMonth, 1);
        }
      } else if (earliestEpcDate && earliestEpcDate < goalStartDate) {
        const diffDays = (goalStartDate.getTime() - earliestEpcDate.getTime()) / 86400000;
        if (diffDays <= 45) {
          goalStartDate = earliestEpcDate;
        }
      }

      const goalEndDate = new Date(goalStartDate.getTime() + 90 * 86400000);
      const remainingDays = Math.max(0, Math.ceil((goalEndDate.getTime() - now.getTime()) / 86400000));

      const newEpcsInGoalPeriod = clusterEpcs.filter((e) => e.created_at && new Date(e.created_at) >= goalStartDate);
      const newlyVerifiedInGoalPeriod = newEpcsInGoalPeriod.filter(checkEpcVerified);
      const newlyActivatedInGoalPeriod = newEpcsInGoalPeriod.filter(checkEpcActive);
      const startingActiveEpcs = Math.max(0, activeEpcs - newlyActivatedInGoalPeriod.length);

      const m1End = new Date(goalStartDate.getTime() + 30 * 86400000);
      const m2End = new Date(goalStartDate.getTime() + 60 * 86400000);
      const m1Epcs = [];
      const m2Epcs = [];
      const m3Epcs = [];

      clusterEpcs.forEach((e) => {
        if (!e.created_at) return;
        const ts = new Date(e.created_at);
        if (ts >= goalStartDate && ts < m1End) m1Epcs.push(e);
        else if (ts >= m1End && ts < m2End) m2Epcs.push(e);
        else if (ts >= m2End && ts <= goalEndDate) m3Epcs.push(e);
      });

      if (remainingDays === 0 && activeEpcs < epcTarget) {
        dispatchThrottledAdminAlert({
          title: `3-Month EPC Goal Deadline Breached: ${c.cluster_name}`,
          message: `Franchisee ${franchiseeName} achieved ${activeEpcs}/${epcTarget} active EPCs within the 90-day goal timeframe. Remaining gap: ${epcGap} EPCs.`,
          category: 'epc',
          priority: 'urgent',
          action_url: '/admin-panel/home',
          metadata: {
            alert_type: 'epc_goal_deadline_breached',
            cluster_id: String(c._id),
          },
        });
      }

      threeMonthGoalsList.push({
        id: String(c._id),
        franchisee: franchiseeName,
        franchiseeId: String(c.assigned_franchisee_id._id),
        cluster: c.cluster_name,
        state: c.state_name,
        activeEpcTarget: epcTarget,
        startingActiveEpcs,
        currentActiveEpcs: activeEpcs,
        newEpcRegistrations: newEpcsInGoalPeriod.length,
        newlyVerifiedEpcs: newlyVerifiedInGoalPeriod.length,
        newlyActivatedEpcs: newlyActivatedInGoalPeriod.length,
        remainingEpcTarget: epcGap,
        achievementPercentage: achievementPct,
        goalStartDate: goalStartDate.toISOString().slice(0, 10),
        goalEndDate: goalEndDate.toISOString().slice(0, 10),
        remainingDays,
        isOverdue: remainingDays === 0 && activeEpcs < epcTarget,
        isAchieved: activeEpcs >= epcTarget,
        monthlyProgress: [
          {
            monthLabel: 'Month 1',
            dayRange: 'Days 1-30',
            registrations: m1Epcs.length,
            verifications: m1Epcs.filter(checkEpcVerified).length,
            activations: m1Epcs.filter(checkEpcActive).length,
          },
          {
            monthLabel: 'Month 2',
            dayRange: 'Days 31-60',
            registrations: m2Epcs.length,
            verifications: m2Epcs.filter(checkEpcVerified).length,
            activations: m2Epcs.filter(checkEpcActive).length,
          },
          {
            monthLabel: 'Month 3',
            dayRange: 'Days 61-90',
            registrations: m3Epcs.length,
            verifications: m3Epcs.filter(checkEpcVerified).length,
            activations: m3Epcs.filter(checkEpcActive).length,
          },
        ],
      });
    }
  }

  // SECTION E: Kit Sales Potential & Ranking
  const kitCatalogMap = new Map();
  const kitCatalogList = [];
  const kitCatalogByCap = new Map();
  (configuredKits || []).forEach((k) => {
    const id = k._id.toString();
    const capNum = Number(k.kit_capacity_kw || k.capacity || k.name.match(/(\d+)\s*(?:kw|k\.w)/i)?.[1] || 1);
    const descriptor = {
      id,
      kitName: k.name,
      lowerName: k.name.toLowerCase(),
      kitType: k.kit_type || 'Combo Kit',
      capacity: `${capNum} kW`,
      capacityKw: capNum,
      sku: k.sku || k.kit_code || `SK-KIT-${capNum}KW`,
    };
    kitCatalogMap.set(id, descriptor);
    kitCatalogList.push(descriptor);
    if (!kitCatalogByCap.has(capNum)) kitCatalogByCap.set(capNum, descriptor);
  });

  const matchCatalogKit = (comboKitId, itemName, capKw) => {
    if (comboKitId && kitCatalogMap.has(comboKitId.toString())) {
      return kitCatalogMap.get(comboKitId.toString());
    }
    if (itemName) {
      const lower = itemName.toLowerCase();
      const byName = kitCatalogList.find((k) => lower.includes(k.lowerName));
      if (byName) return byName;
    }
    if (capKw) {
      const byCap = kitCatalogByCap.get(Number(capKw));
      if (byCap) return byCap;
    }
    const fallbackCap = Number(capKw || 1);
    return {
      id: `virtual-${fallbackCap}kw`,
      kitName: itemName || `${fallbackCap} kW Solar Kit`,
      kitType: 'Combo Kit',
      capacity: `${fallbackCap} kW`,
      capacityKw: fallbackCap,
      sku: `SK-KIT-${fallbackCap}KW`,
    };
  };

  const clusterActiveSales = new Map();
  const stateActiveSales = new Map();

  orders.forEach((o) => {
    const oState = o.delivery_address?.state_name || 'Regional';
    const oDist = o.delivery_address?.district_name || '';
    const matchedCluster = getClusterForLocation(oDist, oState);
    const clusterId = matchedCluster ? String(matchedCluster._id) : `unassigned-${cleanGeoKey(oState)}`;
    const clusterName = matchedCluster ? matchedCluster.cluster_name : `${oState} Regional`;

    (o.items || []).forEach((it) => {
      const cap = Number(it.kit_capacity_kw || it.capacity_kw || (it.capacity ? String(it.capacity).match(/(\d+)/)?.[1] : 1) || 1);
      const kit = matchCatalogKit(it.kit_id || it.combo_kit_id, it.item_name || it.name, cap);
      const qty = Number(it.quantity || 1);
      const kw = Number(it.quantity ? qty * kit.capacityKw : 1);
      const val = Math.round((it.total_price_paise || o.grand_total_paise || 0) / 100);

      const cKey = `${clusterId}::${kit.id}`;
      let cEntry = clusterActiveSales.get(cKey);
      if (!cEntry) {
        cEntry = {
          clusterId,
          cluster: clusterName,
          state: oState,
          kitName: kit.kitName,
          kitType: kit.kitType,
          capacity: kit.capacity,
          capacityKw: kit.capacityKw,
          sku: kit.sku,
          confirmedOrders: 0,
          confirmedQuantity: 0,
          confirmedKw: 0,
          confirmedOrderValue: 0,
        };
        clusterActiveSales.set(cKey, cEntry);
      }
      cEntry.confirmedOrders += 1;
      cEntry.confirmedQuantity += qty;
      cEntry.confirmedKw += kw;
      cEntry.confirmedOrderValue += val;

      const sKey = `${oState}::${kit.id}`;
      let sEntry = stateActiveSales.get(sKey);
      if (!sEntry) {
        sEntry = {
          state: oState,
          kitName: kit.kitName,
          kitType: kit.kitType,
          capacity: kit.capacity,
          capacityKw: kit.capacityKw,
          sku: kit.sku,
          confirmedOrders: 0,
          confirmedQuantity: 0,
          confirmedKw: 0,
          confirmedOrderValue: 0,
        };
        stateActiveSales.set(sKey, sEntry);
      }
      sEntry.confirmedOrders += 1;
      sEntry.confirmedQuantity += qty;
      sEntry.confirmedKw += kw;
      sEntry.confirmedOrderValue += val;
    });
  });

  const clusterPotentialDemand = new Map();
  const statePotentialDemand = new Map();

  quotes.forEach((q) => {
    const qState = q.territory?.state_name || 'Regional';
    const qDist = q.territory?.district_name || '';
    const matchedCluster = getClusterForLocation(qDist, qState);
    const clusterId = matchedCluster ? String(matchedCluster._id) : `unassigned-${cleanGeoKey(qState)}`;
    const clusterName = matchedCluster ? matchedCluster.cluster_name : `${qState} Regional`;

    const cap = Number(q.kit_capacity_kw || q.total_kw || 1);
    const kit = matchCatalogKit(q.combo_kit_id, q.combo_kit_snapshot?.name, cap);
    const qty = Number(q.quantity || 1);
    const kw = Number(q.total_kw || qty * kit.capacityKw);
    const val = Math.round((q.total_amount_paise || 0) / 100);

    const cKey = `${clusterId}::${kit.id}`;
    let cEntry = clusterPotentialDemand.get(cKey);
    if (!cEntry) {
      cEntry = {
        clusterId,
        cluster: clusterName,
        state: qState,
        kitName: kit.kitName,
        kitType: kit.kitType,
        capacity: kit.capacity,
        capacityKw: kit.capacityKw,
        sku: kit.sku,
        enquiryCount: 0,
        quotationCount: 0,
        estimatedKitDemand: 0,
        pendingKitDemand: 0,
        estimatedDemandKw: 0,
        potentialOrderValue: 0,
      };
      clusterPotentialDemand.set(cKey, cEntry);
    }
    cEntry.quotationCount += 1;
    cEntry.estimatedKitDemand += qty;
    cEntry.estimatedDemandKw += kw;
    cEntry.potentialOrderValue += val;

    const sKey = `${qState}::${kit.id}`;
    let sEntry = statePotentialDemand.get(sKey);
    if (!sEntry) {
      sEntry = {
        state: qState,
        kitName: kit.kitName,
        kitType: kit.kitType,
        capacity: kit.capacity,
        capacityKw: kit.capacityKw,
        sku: kit.sku,
        enquiryCount: 0,
        quotationCount: 0,
        estimatedKitDemand: 0,
        pendingKitDemand: 0,
        estimatedDemandKw: 0,
        potentialOrderValue: 0,
      };
      statePotentialDemand.set(sKey, sEntry);
    }
    sEntry.quotationCount += 1;
    sEntry.estimatedKitDemand += qty;
    sEntry.estimatedDemandKw += kw;
    sEntry.potentialOrderValue += val;
  });

  leads.forEach((l) => {
    const lState = l.state_name || 'Regional';
    const lDist = l.district_name || '';
    const matchedCluster = getClusterForLocation(lDist, lState);
    const clusterId = matchedCluster ? String(matchedCluster._id) : `unassigned-${cleanGeoKey(lState)}`;
    const kit = matchCatalogKit(null, null, Number(l.required_capacity || 1));

    const cEntry = clusterPotentialDemand.get(`${clusterId}::${kit.id}`);
    if (cEntry) cEntry.enquiryCount += 1;
    const sEntry = statePotentialDemand.get(`${lState}::${kit.id}`);
    if (sEntry) sEntry.enquiryCount += 1;
  });

  clusterPotentialDemand.forEach((pot, key) => {
    const active = clusterActiveSales.get(key);
    pot.pendingKitDemand = Math.max(0, pot.estimatedKitDemand - (active ? active.confirmedQuantity : 0));
  });
  statePotentialDemand.forEach((pot, key) => {
    const active = stateActiveSales.get(key);
    pot.pendingKitDemand = Math.max(0, pot.estimatedKitDemand - (active ? active.confirmedQuantity : 0));
  });

  const rankGrouped = (rows, groupKey, primarySort, secondarySort) => {
    const grouped = {};
    rows.forEach((row) => {
      if (!grouped[row[groupKey]]) grouped[row[groupKey]] = [];
      grouped[row[groupKey]].push(row);
    });
    Object.values(grouped).forEach((list) => {
      list.sort((a, b) => b[primarySort] - a[primarySort] || b[secondarySort] - a[secondarySort]);
      list.forEach((item, idx) => {
        item.rank = idx + 1;
      });
    });
    return rows;
  };

  const clusterActiveRows = rankGrouped(Array.from(clusterActiveSales.values()), 'cluster', 'confirmedQuantity', 'confirmedOrderValue');
  const clusterPotentialRows = rankGrouped(Array.from(clusterPotentialDemand.values()), 'cluster', 'pendingKitDemand', 'potentialOrderValue');
  const stateActiveRows = rankGrouped(Array.from(stateActiveSales.values()), 'state', 'confirmedQuantity', 'confirmedOrderValue');
  const statePotentialRows = rankGrouped(Array.from(statePotentialDemand.values()), 'state', 'pendingKitDemand', 'potentialOrderValue');

      return {
    success: true,
    data: {
      overview: {
        newFranchiseeOpportunities: newFranchiseeOppCount,
        franchiseesRequiringCampaigns: campaignSuggestionsCount,
        activeGoalsInProgress: threeMonthGoalsInProgressCount,
        activeKitsCount: new Set(clusterActiveRows.map((r) => r.kitName)).size,
        potentialKitsCount: new Set(clusterPotentialRows.map((r) => r.kitName)).size,
        benchmarkThreshold,
        activeEpcDays: effectiveDays,
      },
      clusterPotential: clusterPotentialList,
      campaignSuggestions: campaignSuggestionsList,
      threeMonthGoals: threeMonthGoalsList,
      kitRankings: {
        clusterActive: clusterActiveRows.sort((a, b) => a.cluster.localeCompare(b.cluster) || a.rank - b.rank),
        clusterPotential: clusterPotentialRows.sort((a, b) => a.cluster.localeCompare(b.cluster) || a.rank - b.rank),
        stateActive: stateActiveRows.sort((a, b) => a.state.localeCompare(b.state) || a.rank - b.rank),
        statePotential: statePotentialRows.sort((a, b) => a.state.localeCompare(b.state) || a.rank - b.rank),
      },
    },
  };
};

/* =========================================================================
   1. BOOTSTRAP MASTER FILTERS (CACHED 5 MIN)
   ========================================================================= */

exports.get_dashboard_bootstrap = async (req, res) => {
  try {
    const force = isForceRefresh(req.query);
    const data = await cachedRun(
      bootstrapCache,
      'dashboard_bootstrap',
      300,
      async () => {
        const [
          states,
          districts,
          epcTypes,
          bdes,
          configuredKits,
          campaigns,
          epcStates,
          leadStates,
          orderStates,
          franchiseeClusters,
        ] = await Promise.all([
          getCachedGeoStates(force),
          GeoLevel2.find({ is_active: { $ne: false } }, 'name district_name level_1 state_id state_name')
            .sort({ name: 1 })
            .lean()
            .catch(() => []),
          EpcType.find({ is_active: { $ne: false } }, 'type_name name description _id').lean().catch(() => []),
          BDEProfile.find({ is_archived: { $ne: true }, deleted_at: null }, 'bde_id full_name _id').lean().catch(() => []),
          getConfiguredComboKits(force),
          MarketingCampaign.find({}, 'campaign_name campaign_type status _id').lean().catch(() => []),
          EpcAccount.distinct('state_name', { is_archived: { $ne: true }, deleted_at: null }).catch(() => []),
          EpcLead.distinct('state_name').catch(() => []),
          EpcOrder.distinct('delivery_address.state_name').catch(() => []),
          FranchiseeCluster.find({ deleted_at: null, is_active: true }, 'cluster_name state_name district_ids district_names')
            .sort({ cluster_name: 1 })
            .lean()
            .catch(() => []),
        ]);

        const districtIdToCluster = new Map();
        const districtNameToCluster = new Map();
        (franchiseeClusters || []).forEach((cl) => {
          const cName = (cl.cluster_name || '').trim();
          if (!cName) return;
          (cl.district_ids || []).forEach((did) => {
            if (did) districtIdToCluster.set(did.toString(), cName);
          });
          (cl.district_names || []).forEach((dn) => {
            if (dn) districtNameToCluster.set(String(dn).trim().toLowerCase(), cName);
          });
        });

        const distinctRealStates = Array.from(new Set([...epcStates, ...leadStates, ...orderStates].filter(Boolean)));
        const stateMap = new Map();
        const stateIdToName = new Map();

        (states || []).forEach((s) => {
          const nm = normalizeStateName(s.name || s.state_name);
          if (nm) {
            const id = s._id ? s._id.toString() : nm;
            stateMap.set(nm.toLowerCase(), {
              id,
              name: nm,
              code: s.code || nm.slice(0, 2).toUpperCase(),
            });
            if (s._id) stateIdToName.set(s._id.toString(), nm);
          }
        });

        distinctRealStates.forEach((raw) => {
          const nm = normalizeStateName(raw);
          if (nm && !stateMap.has(nm.toLowerCase())) {
            stateMap.set(nm.toLowerCase(), {
              id: nm,
              name: nm,
              code: nm.slice(0, 2).toUpperCase(),
            });
          }
        });

        INDIA_STANDARD_STATES.forEach((nm) => {
          if (!stateMap.has(nm.toLowerCase())) {
            stateMap.set(nm.toLowerCase(), {
              id: nm,
              name: nm,
              code: nm.slice(0, 2).toUpperCase(),
            });
          }
        });

        const finalStates = Array.from(stateMap.values()).sort((a, b) => a.name.localeCompare(b.name));

        const finalDistricts = (districts || [])
          .map((d) => {
            const dName = (d.name || d.district_name || '').trim();
            const dId = d._id ? d._id.toString() : null;
            const stateId = d.level_1 ? d.level_1.toString() : d.state_id ? d.state_id.toString() : null;
            const stateName = (stateId && stateIdToName.get(stateId)) || normalizeStateName(d.state_name) || null;
            const clusterName =
              (dId && districtIdToCluster.get(dId)) ||
              (dName && districtNameToCluster.get(dName.toLowerCase())) ||
              null;
            return {
              id: dId || dName,
              name: dName,
              state_id: stateId,
              state_name: stateName,
              stateName,
              cluster_name: clusterName,
              clusterName,
            };
          })
          .filter((d) => Boolean(d.name));

        const comboKitList = (configuredKits || []).map((k) => {
          const capNum = Number(k.kit_capacity_kw || k.capacity || k.name.match(/(\d+)\s*(?:kw|k\.w)/i)?.[1] || 1);
          return {
            id: k._id.toString(),
            name: k.name,
            capacity: `${capNum} kW`,
            capacityKw: capNum,
          };
        });

        const kitCapacities = Array.from(new Set(comboKitList.map((k) => k.capacity))).sort(
          (a, b) => parseInt(a, 10) - parseInt(b, 10)
        );
        const kitTypes = comboKitList.map((k) => k.name);

        return {
          states: finalStates,
          districts: finalDistricts,
          epcTypes: (epcTypes || []).map((t) => ({ id: t._id, name: t.type_name || t.name })),
          bdes: (bdes || []).map((b) => ({ id: b._id, name: b.full_name, code: b.bde_id })),
          configuredComboKits: comboKitList,
          kitCapacities: kitCapacities.length > 0 ? kitCapacities : ['1 kW', '2 kW', '3 kW'],
          kitTypes: kitTypes.length > 0 ? kitTypes : ['Combo Kit'],
          salesSources: [
            'Website Form',
            'Phone Call',
            'WhatsApp Enquiry',
            'BDE Direct',
            'Franchisee Quote',
            'Email Campaign',
            'Direct Portal',
          ],
          orderStatuses: [
            'Enquiry',
            'Quotation',
            'Trial Order',
            'Confirmed',
            'Processing',
            'Dispatched',
            'Delivered',
            'Cancelled',
          ],
          campaigns: (campaigns || []).map((c) => ({ id: c._id, name: c.campaign_name, type: c.campaign_type })),
          websites: TRACKED_WEBSITES.map((w) => ({
            id: w.website_key,
            key: w.website_key,
            domain: w.site_domain,
            url: w.site_url,
            label: w.label,
            shortLabel: w.short_label,
            color: w.color,
          })),
        };
      },
      force
    );

    const activeEpcDays = await resolveActiveEpcDays();
    return res.status(200).json({ success: true, data: { ...data, activeEpcDays } });
  } catch (error) {
    console.error('[MainDashboard] Bootstrap error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load dashboard bootstrap masters', error: error.message });
  }
};

/* =========================================================================
   1B. CONSOLIDATED DASHBOARD SUMMARY (ONE SHARED DB PASS FOR ALL SECTIONS)
   ========================================================================= */

exports.get_dashboard_summary = async (req, res) => {
  try {
    const {
      dateRange = 'last_30_days',
      startDate = '',
      endDate = '',
      state = 'all',
      district = 'all',
      epcStatus = 'all',
      website = 'all',
      metric = 'revenue',
      status = 'all',
      bde_id = 'all',
      minEpcs,
      epcBenchmark,
      activeEpcDays: queryActiveEpcDays,
    } = req.query;

    const force = isForceRefresh(req.query);
    const benchmarkThreshold = Math.max(1, Number(minEpcs || epcBenchmark) || 50);
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);
    const cacheKey = `summary:${dateRange}:${startDate}:${endDate}:${state}:${district}:${epcStatus}:${website}:${metric}:${status}:${bde_id}:${benchmarkThreshold}:${effectiveActiveEpcDays}`;

    const payload = await cachedRun(
      dashboardCache,
      cacheKey,
      30,
      async () => {
        const { currentStart, currentEnd, prevStart, prevEnd } = getDateRanges(dateRange, startDate, endDate);

        const clusterQuery = { deleted_at: null, is_active: true };
        if (state && state !== 'all') clusterQuery.state_name = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
        if (status && status !== 'all') clusterQuery.status = status;
        if (bde_id && bde_id !== 'all') clusterQuery.primary_bde_id = bde_id;

        const visitGeoMatch = applyGeoQuery(
          buildVisitFilter(
            {
              $or: [
                { state_name: { $nin: [null, ''] } },
                { district_name: { $nin: [null, ''] } },
                { city_name: { $nin: [null, ''] } },
              ],
            },
            website
          ),
          state,
          district
        );

        // Fetch every required collection ONCE in parallel with tight field projections
        const [
          windowVisits,
          geoVisitGroups,
          archivedEpcIds,
          activeEpcIds,
          allEpcLeads,
          allWebsiteLeads,
          windowBdeLeads,
          allQuotes,
          allRelevantOrders,
          campaigns,
          configuredKits,
          geoStates,
          clusters,
          clusterGoals,
        ] = await Promise.all([
          UtmVisit.find(buildDateMatch('created_at', prevStart, currentEnd), UTM_VISIT_SELECT).lean().catch(() => []),
          UtmVisit.aggregate([
            { $match: visitGeoMatch },
            {
              $group: {
                _id: {
                  country_name: '$country_name',
                  state_name: '$state_name',
                  district_name: '$district_name',
                  city_name: '$city_name',
                },
                count: { $sum: 1 },
              },
            },
          ]).catch(() => []),
          getCachedArchivedEpcIds(force),
          getCachedActiveEpcIds(force),
          EpcLead.find({}, EPC_LEAD_SELECT).lean().catch(() => []),
          WebsiteEpcLead.find({}, 'state_name district_name created_at').lean().catch(() => []),
          BDELead.find(buildDateMatch('created_at', prevStart, currentEnd), BDE_LEAD_SELECT).lean().catch(() => []),
          EpcQuote.find(COMMERCIAL_QUOTE_FILTER, EPC_QUOTE_SELECT).lean().catch(() => []),
          EpcOrder.find(
            {
              $or: [
                { order_status: { $ne: 'cancelled' } },
                buildDateMatch('created_at', prevStart, currentEnd),
              ],
            },
            EPC_ORDER_SELECT
          )
            .lean()
            .catch(() => []),
          fetchCampaignSummaries(),
          getConfiguredComboKits(force),
          getCachedGeoStates(force),
          FranchiseeCluster.find(clusterQuery)
            .populate('assigned_franchisee_id', 'business_name company_name name phone store_name email reseller_lifecycle_status store_category')
            .populate('primary_bde_id', 'full_name name employee_id mobile_number')
            .lean()
            .catch(() => []),
          FranchiseeClusterGoal.find({ deleted_at: null }, 'cluster_id annual_epc_goal created_at').lean().catch(() => []),
        ]);

        const archivedEpcSet = new Set(archivedEpcIds.map(String));
        const activeEpcSet = new Set(activeEpcIds.map(String));
        const nonCancelledOrders = allRelevantOrders.filter(
          (o) => o.order_status !== 'cancelled' && o.is_archived !== true
        );
        const nonCancelledNonArchivedOrders = nonCancelledOrders.filter(
          (o) => o.epc_id && activeEpcSet.has(String(o.epc_id)) && !archivedEpcSet.has(String(o.epc_id))
        );

        const { unifiedEpcs: allEpcs, orderStats } = await loadUnifiedDashboardEpcs({
          orders: nonCancelledNonArchivedOrders,
          archivedEpcSet,
          activeEpcDays: effectiveActiveEpcDays,
          forceRefresh: force,
        });

        // Partition date-windowed & geo-filtered subsets in memory
        const currVisitsAllSites = windowVisits.filter((v) => inDateWindow(v.created_at, currentStart, currentEnd));
        const currVisitsWeb = currVisitsAllSites.filter((v) => matchesVisitWebsite(v, website));
        const prevVisitsWeb = windowVisits.filter(
          (v) => inDateWindow(v.created_at, prevStart, prevEnd) && matchesVisitWebsite(v, website)
        );

        const geoEpcs = allEpcs.filter((e) => matchesGeoFields(e.state_name, e.district_name, state, district));
        const geoClusterEpcs =
          district && district !== 'all'
            ? allEpcs.filter((e) => eqIgnoreCase(e.district_name, district))
            : allEpcs;

        const geoLeadsAllTime = allEpcLeads.filter((l) => matchesGeoFields(l.state_name, l.district_name, state, district));
        const currLeadsAllGeo = allEpcLeads.filter((l) => inDateWindow(l.created_at, currentStart, currentEnd));
        const currLeadsGeo = currLeadsAllGeo.filter((l) => matchesGeoFields(l.state_name, l.district_name, state, district));
        const prevLeadsGeo = allEpcLeads.filter(
          (l) => inDateWindow(l.created_at, prevStart, prevEnd) && matchesGeoFields(l.state_name, l.district_name, state, district)
        );

        const currBdeLeadsGeo = windowBdeLeads.filter(
          (l) => inDateWindow(l.created_at, currentStart, currentEnd) && matchesGeoFields(l.state_name, l.district_name, state, district)
        );
        const prevBdeLeadsGeo = windowBdeLeads.filter(
          (l) => inDateWindow(l.created_at, prevStart, prevEnd) && matchesGeoFields(l.state_name, l.district_name, state, district)
        );

        const currQuotesAllGeo = allQuotes.filter((q) => inDateWindow(q.created_at, currentStart, currentEnd));
        const currQuotesGeo = currQuotesAllGeo.filter((q) =>
          matchesGeoFields(q.territory?.state_name, q.territory?.district_name, state, district)
        );
        const prevQuotesGeo = allQuotes.filter(
          (q) =>
            inDateWindow(q.created_at, prevStart, prevEnd) &&
            matchesGeoFields(q.territory?.state_name, q.territory?.district_name, state, district)
        );

        const currOrdersAllGeo = nonCancelledNonArchivedOrders.filter((o) => inDateWindow(o.created_at, currentStart, currentEnd));
        const currOrdersGeo = currOrdersAllGeo.filter((o) =>
          matchesGeoFields(o.delivery_address?.state_name, o.delivery_address?.district_name, state, district)
        );
        const prevOrdersGeo = nonCancelledNonArchivedOrders.filter(
          (o) =>
            inDateWindow(o.created_at, prevStart, prevEnd) &&
            matchesGeoFields(o.delivery_address?.state_name, o.delivery_address?.district_name, state, district)
        );

        const geoOrdersNonArchived = nonCancelledNonArchivedOrders.filter((o) =>
          matchesGeoFields(o.delivery_address?.state_name, o.delivery_address?.district_name, state, district)
        );
        const activeQuotesForInsights = allQuotes.filter(
          (q) => !['cancelled', 'lost', 'expired', 'converted'].includes(q.status)
        );

        const overview = computeOverviewKpis({
          currVisits: currVisitsWeb,
          prevVisits: prevVisitsWeb,
          currLeads: currLeadsGeo,
          prevLeads: prevLeadsGeo,
          allEpcs: geoEpcs,
          epcOrderStats: orderStats,
          epcStatus,
          activeEpcDays: effectiveActiveEpcDays,
          currBdeLeads: currBdeLeadsGeo,
          prevBdeLeads: prevBdeLeadsGeo,
          currQuotes: currQuotesGeo,
          prevQuotes: prevQuotesGeo,
          currOrders: currOrdersGeo,
          prevOrders: prevOrdersGeo,
          currentStart,
          currentEnd,
        });

        const websitePerformance = computeWebsitePerformance(currVisitsAllSites, website);
        const enquiryFunnel = computeEnquiryFunnel(currLeadsGeo);
        const epcNetwork = computeEpcNetwork(
          geoEpcs,
          nonCancelledNonArchivedOrders,
          epcStatus,
          effectiveActiveEpcDays,
          orderStats
        );
        const salesPipeline = computeSalesPipeline(currBdeLeadsGeo, currLeadsGeo, currQuotesAllGeo, currOrdersAllGeo);
        const conversions = computeConversionAnalytics({
          visits: currVisitsWeb,
          enquiries: currLeadsAllGeo,
          quotes: currQuotesAllGeo,
          orders: currOrdersAllGeo.filter((o) => o.order_status !== 'cancelled'),
          campaigns,
          currentStart,
          currentEnd,
        });
        const kitDemand = computeKitDemand(
          currQuotesAllGeo,
          currOrdersAllGeo.filter((o) => o.order_status !== 'cancelled'),
          configuredKits
        );
        const geoDistricts = await GeoLevel2.find({ is_active: { $ne: false } }, 'name district_name level_1 state_id state_name').lean().catch(() => []);
        const geography = computeGeographyAnalytics({
          states: geoStates,
          districtsMaster: geoDistricts,
          rawEpcs: geoEpcs,
          leads: geoLeadsAllTime,
          orders: geoOrdersNonArchived,
          visitGroups: geoVisitGroups,
          epcStatus,
          state,
          metric,
          activeEpcDays: effectiveActiveEpcDays,
          precomputedOrderStats: orderStats,
        });
        const clusterGeography = computeClusterGeographyAnalytics({
          clusters,
          rawEpcs: geoClusterEpcs,
          leads: allEpcLeads,
          orders: nonCancelledNonArchivedOrders,
          epcStatus,
          metric,
          activeEpcDays: effectiveActiveEpcDays,
          precomputedOrderStats: orderStats,
        });
        const revenueMargin = computeRevenueMargin(currOrdersGeo, configuredKits);
        const campaignPerformance = computeCampaignPerformance(campaigns);
        const insightsAi = computeInsightsAi({
          clusters,
          allEpcs,
          clusterGoals,
          orders: nonCancelledNonArchivedOrders,
          quotes: activeQuotesForInsights,
          leads: allEpcLeads,
          websiteLeads: allWebsiteLeads,
          configuredKits,
          benchmarkThreshold,
          activeEpcDays: effectiveActiveEpcDays,
          precomputedOrderStats: orderStats,
        });

        return {
          success: true,
          timestamp: new Date().toISOString(),
          meta: { activeEpcDays: effectiveActiveEpcDays },
          data: {
            overview: overview.data,
            websitePerformance: websitePerformance.data,
            enquiryFunnel: enquiryFunnel.data,
            epcNetwork: epcNetwork.data,
            salesPipeline: salesPipeline.data,
            conversions: conversions.data,
            kitDemand: kitDemand.data,
            geography: geography.data,
            clusterGeography,
            revenueMargin: revenueMargin.data,
            campaignPerformance: campaignPerformance.data,
            insightsAi: insightsAi.data,
          },
        };
      },
      force
    );

    return res.status(200).json(payload);
  } catch (error) {
    console.error('[MainDashboard] Consolidated summary error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to aggregate consolidated dashboard summary',
      error: error.message,
    });
  }
};

/* =========================================================================
   2. OVERVIEW 14 KPI CARDS
   ========================================================================= */

exports.get_overview_kpis = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, state, district, website, epcStatus, activeEpcDays: queryActiveEpcDays } = req.query;
    const { currentStart, currentEnd, prevStart, prevEnd } = getDateRanges(dateRange, startDate, endDate);
    const force = isForceRefresh(req.query);
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);

    const activeEpcIdsForKpis = await getCachedActiveEpcIds(isForceRefresh(req.query));
    const orderFilterExtra = {
      order_status: { $ne: 'cancelled' },
      is_archived: { $ne: true },
      epc_id: { $in: activeEpcIdsForKpis },
    };
    const [
      currVisits,
      prevVisits,
      currLeads,
      prevLeads,
      unifiedBundle,
      currBdeLeads,
      prevBdeLeads,
      currQuotes,
      prevQuotes,
      currOrders,
      prevOrders,
    ] = await Promise.all([
      UtmVisit.find(buildVisitFilter(buildDateMatch('created_at', currentStart, currentEnd), website), UTM_VISIT_SELECT)
        .lean()
        .catch(() => []),
      UtmVisit.find(buildVisitFilter(buildDateMatch('created_at', prevStart, prevEnd), website), UTM_VISIT_SELECT)
        .lean()
        .catch(() => []),
      EpcLead.find(applyGeoQuery(buildDateMatch('created_at', currentStart, currentEnd), state, district), EPC_LEAD_SELECT)
        .lean()
        .catch(() => []),
      EpcLead.find(applyGeoQuery(buildDateMatch('created_at', prevStart, prevEnd), state, district), EPC_LEAD_SELECT)
        .lean()
        .catch(() => []),
      loadUnifiedDashboardEpcs({ activeEpcDays: effectiveActiveEpcDays, forceRefresh: force }),
      BDELead.find(applyGeoQuery(buildDateMatch('created_at', currentStart, currentEnd), state, district), BDE_LEAD_SELECT)
        .lean()
        .catch(() => []),
      BDELead.find(applyGeoQuery(buildDateMatch('created_at', prevStart, prevEnd), state, district), BDE_LEAD_SELECT)
        .lean()
        .catch(() => []),
      EpcQuote.find(
        {
          ...COMMERCIAL_QUOTE_FILTER,
          ...applyGeoQuery(buildDateMatch('created_at', currentStart, currentEnd), state, district, 'territory.state_name', 'territory.district_name'),
        },
        EPC_QUOTE_SELECT
      )
        .lean()
        .catch(() => []),
      EpcQuote.find(
        {
          ...COMMERCIAL_QUOTE_FILTER,
          ...applyGeoQuery(buildDateMatch('created_at', prevStart, prevEnd), state, district, 'territory.state_name', 'territory.district_name'),
        },
        EPC_QUOTE_SELECT
      )
        .lean()
        .catch(() => []),
      EpcOrder.find(
        {
          ...applyGeoQuery(buildDateMatch('created_at', currentStart, currentEnd), state, district, 'delivery_address.state_name', 'delivery_address.district_name'),
          ...orderFilterExtra,
        },
        EPC_ORDER_SELECT
      )
        .lean()
        .catch(() => []),
      EpcOrder.find(
        {
          ...applyGeoQuery(buildDateMatch('created_at', prevStart, prevEnd), state, district, 'delivery_address.state_name', 'delivery_address.district_name'),
          ...orderFilterExtra,
        },
        EPC_ORDER_SELECT
      )
        .lean()
        .catch(() => []),
    ]);

    const geoEpcs = (unifiedBundle.unifiedEpcs || []).filter((e) =>
      matchesGeoFields(e.state_name, e.district_name, state, district)
    );

    return res.status(200).json(
      computeOverviewKpis({
        currVisits,
        prevVisits,
        currLeads,
        prevLeads,
        allEpcs: geoEpcs,
        epcOrderStats: unifiedBundle.orderStats,
        epcStatus,
        activeEpcDays: effectiveActiveEpcDays,
        currBdeLeads,
        prevBdeLeads,
        currQuotes,
        prevQuotes,
        currOrders,
        prevOrders,
        currentStart,
        currentEnd,
      })
    );
  } catch (error) {
    console.error('[MainDashboard] Overview KPI error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate overview KPIs', error: error.message });
  }
};

/* =========================================================================
   3. WEBSITE PERFORMANCE
   ========================================================================= */

exports.get_website_performance = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, website = 'all' } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    const allVisits = await UtmVisit.find(buildDateMatch('created_at', currentStart, currentEnd), UTM_VISIT_SELECT)
      .lean()
      .catch(() => []);

    return res.status(200).json(computeWebsitePerformance(allVisits, website));
  } catch (error) {
    console.error('[MainDashboard] Website Performance error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate website performance', error: error.message });
  }
};

/* =========================================================================
   4. ENQUIRY FUNNEL
   ========================================================================= */

exports.get_enquiry_funnel = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, state, district } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    const match = buildDateMatch('created_at', currentStart, currentEnd);
    if (state && state !== 'all') match.state_name = state;
    if (district && district !== 'all') match.district_name = district;

    const leads = await EpcLead.find(match, EPC_LEAD_SELECT).lean().catch(() => []);
    return res.status(200).json(computeEnquiryFunnel(leads));
  } catch (error) {
    console.error('[MainDashboard] Enquiry Funnel error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate enquiry funnel', error: error.message });
  }
};

/* =========================================================================
   5. EPC NETWORK
   ========================================================================= */

exports.get_epc_network = async (req, res) => {
  try {
    const { state, district, epcStatus, activeEpcDays: queryActiveEpcDays } = req.query;
    const force = isForceRefresh(req.query);
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);

    const archivedEpcIds = await getCachedArchivedEpcIds(force);
    const archivedEpcSet = new Set(archivedEpcIds.map(String));
    const allOrders = await EpcOrder.find(
      { order_status: { $ne: 'cancelled' }, epc_id: { $nin: archivedEpcIds } },
      'epc_id customer_phone delivery_address.contact_phone grand_total_paise order_status created_at'
    )
      .lean()
      .catch(() => []);

    const { unifiedEpcs, orderStats } = await loadUnifiedDashboardEpcs({
      orders: allOrders,
      archivedEpcSet,
      activeEpcDays: effectiveActiveEpcDays,
      forceRefresh: force,
    });

    const geoEpcs = unifiedEpcs.filter((e) => matchesGeoFields(e.state_name, e.district_name, state, district));

    return res
      .status(200)
      .json(computeEpcNetwork(geoEpcs, allOrders, epcStatus, effectiveActiveEpcDays, orderStats));
  } catch (error) {
    console.error('[MainDashboard] EPC Network error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate EPC network', error: error.message });
  }
};

/* =========================================================================
   6. SALES PIPELINE
   ========================================================================= */

exports.get_sales_pipeline = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, state, district } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    const match = buildDateMatch('created_at', currentStart, currentEnd);
    if (state && state !== 'all') match.state_name = state;
    if (district && district !== 'all') match.district_name = district;

    const [bdeLeads, epcLeads, epcQuotes, epcOrders] = await Promise.all([
      BDELead.find(match, BDE_LEAD_SELECT).lean().catch(() => []),
      EpcLead.find(match, EPC_LEAD_SELECT).lean().catch(() => []),
      EpcQuote.find({ ...COMMERCIAL_QUOTE_FILTER, ...buildDateMatch('created_at', currentStart, currentEnd) }, 'lost_reason').lean().catch(() => []),
      EpcOrder.find(buildDateMatch('created_at', currentStart, currentEnd), 'is_trial_order order_type order_status')
        .lean()
        .catch(() => []),
    ]);

    return res.status(200).json(computeSalesPipeline(bdeLeads, epcLeads, epcQuotes, epcOrders));
  } catch (error) {
    console.error('[MainDashboard] Sales Pipeline error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate sales pipeline', error: error.message });
  }
};

/* =========================================================================
   7. CONVERSION ANALYTICS
   ========================================================================= */

exports.get_conversion_analytics = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, website } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    const [visits, enquiries, quotes, orders, campaigns] = await Promise.all([
      UtmVisit.find(
        buildVisitFilter(buildDateMatch('created_at', currentStart, currentEnd), website),
        'visitor_id visitor_session_id ip_address'
      )
        .lean()
        .catch(() => []),
      EpcLead.find(buildDateMatch('created_at', currentStart, currentEnd), 'lead_status gst_verified')
        .lean()
        .catch(() => []),
      EpcQuote.find({ ...COMMERCIAL_QUOTE_FILTER, ...buildDateMatch('created_at', currentStart, currentEnd) }, '_id').lean().catch(() => []),
      EpcOrder.find(
        { ...buildDateMatch('created_at', currentStart, currentEnd), order_status: { $ne: 'cancelled' } },
        'order_status'
      )
        .lean()
        .catch(() => []),
      fetchCampaignSummaries(),
    ]);

    return res.status(200).json(
      computeConversionAnalytics({
        visits,
        enquiries,
        quotes,
        orders,
        campaigns,
        currentStart,
        currentEnd,
      })
    );
  } catch (error) {
    console.error('[MainDashboard] Conversion Analytics error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate conversion analytics', error: error.message });
  }
};

/* =========================================================================
   8. KIT POTENTIAL & DEMAND
   ========================================================================= */

exports.get_kit_demand = async (req, res) => {
  try {
    const { dateRange, startDate, endDate } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    const [quotes, orders, configuredKits] = await Promise.all([
      EpcQuote.find({ ...COMMERCIAL_QUOTE_FILTER, ...buildDateMatch('created_at', currentStart, currentEnd) }, EPC_QUOTE_SELECT).lean().catch(() => []),
      EpcOrder.find(
        { ...buildDateMatch('created_at', currentStart, currentEnd), order_status: { $ne: 'cancelled' } },
        'items.combo_kit_id items.item_name items.name items.quantity'
      )
        .lean()
        .catch(() => []),
      getConfiguredComboKits(isForceRefresh(req.query)),
    ]);

    return res.status(200).json(computeKitDemand(quotes, orders, configuredKits));
  } catch (error) {
    console.error('[MainDashboard] Kit Demand error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate kit demand', error: error.message });
  }
};

/* =========================================================================
   9. GEOGRAPHY ANALYTICS & MAP METRICS
   ========================================================================= */

exports.get_geography_analytics = async (req, res) => {
  try {
    const { metric = 'revenue', state, district, epcStatus, website, activeEpcDays: queryActiveEpcDays } = req.query;
    const force = isForceRefresh(req.query);
    const archivedEpcIds = await getCachedArchivedEpcIds(force);
    const archivedEpcSet = new Set(archivedEpcIds.map(String));
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);

    const [states, districtsMaster, leads, allNonCancelledOrders, visits] = await Promise.all([
      getCachedGeoStates(force),
      GeoLevel2.find({ is_active: { $ne: false } }, 'name district_name level_1 state_id state_name').lean().catch(() => []),
      EpcLead.find(applyGeoQuery({}, state, district), 'state_name district_name lead_status').lean().catch(() => []),
      EpcOrder.find(
        { order_status: { $ne: 'cancelled' }, epc_id: { $nin: archivedEpcIds } },
        'epc_id customer_phone delivery_address grand_total_paise order_load_metrics items.kit_capacity_kw items.capacity_kw items.quantity created_at order_status'
      )
        .lean()
        .catch(() => []),
      UtmVisit.find(applyGeoQuery(buildVisitFilter({}, website), state, district), 'state_name district_name city_name')
        .lean()
        .catch(() => []),
    ]);

    const { unifiedEpcs, orderStats } = await loadUnifiedDashboardEpcs({
      orders: allNonCancelledOrders,
      archivedEpcSet,
      activeEpcDays: effectiveActiveEpcDays,
      forceRefresh: force,
    });

    const rawEpcs = unifiedEpcs.filter((e) => matchesGeoFields(e.state_name, e.district_name, state, district));
    const orders = allNonCancelledOrders.filter((o) =>
      matchesGeoFields(o.delivery_address?.state_name, o.delivery_address?.district_name, state, district)
    );

    return res.status(200).json(
      computeGeographyAnalytics({
        states,
        districtsMaster,
        rawEpcs,
        leads,
        orders,
        visits,
        epcStatus,
        state,
        metric,
        activeEpcDays: effectiveActiveEpcDays,
        precomputedOrderStats: orderStats,
      })
    );
  } catch (error) {
    console.error('[MainDashboard] Geography Analytics error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate geography analytics', error: error.message });
  }
};

/* =========================================================================
   9B. FRANCHISE CLUSTER GEOGRAPHY ANALYTICS & INTERACTIVE MAP
   ========================================================================= */

exports.get_cluster_geography_analytics = async (req, res) => {
  try {
    const { metric = 'revenue', state, district, epcStatus, status, bde_id, activeEpcDays: queryActiveEpcDays } = req.query;
    const force = isForceRefresh(req.query);
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);

    const clusterQuery = { deleted_at: null, is_active: true };
    if (state && state !== 'all') {
      clusterQuery.state_name = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
    }
    if (status && status !== 'all') {
      clusterQuery.status = status;
    }
    if (bde_id && bde_id !== 'all') {
      clusterQuery.primary_bde_id = bde_id;
    }

    const [clusters, leads, orders] = await Promise.all([
      FranchiseeCluster.find(clusterQuery)
        .populate('assigned_franchisee_id', 'business_name company_name name phone store_name')
        .populate('primary_bde_id', 'full_name name employee_id mobile_number')
        .lean()
        .catch(() => []),
      EpcLead.find({}, 'state_name district_name cluster_id').lean().catch(() => []),
      EpcOrder.find(
        { order_status: { $ne: 'cancelled' } },
        'epc_id customer_phone delivery_address grand_total_paise order_load_metrics items.kit_capacity_kw items.capacity_kw items.quantity created_at order_status'
      )
        .lean()
        .catch(() => []),
    ]);

    const { unifiedEpcs, orderStats } = await loadUnifiedDashboardEpcs({
      orders,
      activeEpcDays: effectiveActiveEpcDays,
      forceRefresh: force,
    });

    const rawEpcs =
      district && district !== 'all'
        ? unifiedEpcs.filter((e) => eqIgnoreCase(e.district_name, district))
        : unifiedEpcs;

    return res.status(200).json(
      computeClusterGeographyAnalytics({
        clusters,
        rawEpcs,
        leads,
        orders,
        epcStatus,
        metric,
        activeEpcDays: effectiveActiveEpcDays,
        precomputedOrderStats: orderStats,
      })
    );
  } catch (error) {
    console.error('[MainDashboard] Cluster Geography Analytics error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to aggregate cluster geography analytics',
      error: error.message,
    });
  }
};

/* =========================================================================
   10. REVENUE & MARGIN
   ========================================================================= */

exports.get_revenue_margin = async (req, res) => {
  try {
    const { dateRange, startDate, endDate, state, district } = req.query;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);
    const activeEpcIds = await getCachedActiveEpcIds(isForceRefresh(req.query));

    const match = {
      ...buildDateMatch('created_at', currentStart, currentEnd),
      order_status: { $ne: 'cancelled' },
      is_archived: { $ne: true },
      epc_id: { $in: activeEpcIds },
    };
    if (state && state !== 'all') match['delivery_address.state_name'] = state;
    if (district && district !== 'all') match['delivery_address.district_name'] = district;

    const [allOrders, configuredKits] = await Promise.all([
      EpcOrder.find(match, EPC_ORDER_SELECT).lean().catch(() => []),
      getConfiguredComboKits(isForceRefresh(req.query)),
    ]);

    return res.status(200).json(computeRevenueMargin(allOrders, configuredKits));
  } catch (error) {
    console.error('[MainDashboard] Revenue & Margin error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate revenue and margin', error: error.message });
  }
};

/* =========================================================================
   11. CAMPAIGN PERFORMANCE
   ========================================================================= */

exports.get_campaign_performance = async (req, res) => {
  try {
    const campaigns = await fetchCampaignSummaries();
    return res.status(200).json(computeCampaignPerformance(campaigns));
  } catch (error) {
    console.error('[MainDashboard] Campaign Performance error:', error);
    return res.status(500).json({ success: false, message: 'Failed to aggregate campaign performance', error: error.message });
  }
};

/* =========================================================================
   12. IN-PAGE DRILL-DOWN DETAILED RECORDS
   ========================================================================= */

exports.get_drill_down_records = async (req, res) => {
  try {
    const {
      section = 'enquiries',
      kpiId,
      page = 1,
      limit = 20,
      state,
      cluster,
      district,
      website,
      search,
      epcStatus,
      activeEpcDays: queryActiveEpcDays,
      dateRange = 'last_30_days',
      startDate,
      endDate,
    } = req.query;

    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.max(1, Number(limit));
    const skip = (pageNum - 1) * limitNum;
    const { currentStart, currentEnd } = getDateRanges(dateRange, startDate, endDate);

    let records = [];
    let totalCount = 0;

    if (section === 'website') {
      const q = buildVisitFilter(buildDateMatch('created_at', currentStart, currentEnd), website);
      if (state && state !== 'all' && state !== 'ALL') {
        q.state_name = new RegExp(`^${escapeRegex(String(state).trim())}$`, 'i');
      }
      if (cluster && cluster !== 'all' && cluster !== 'ALL') {
        q.cluster_name = new RegExp(escapeRegex(String(cluster).trim()), 'i');
      }
      if (district && district !== 'all' && district !== 'ALL') {
        q.district_name = new RegExp(`^${escapeRegex(String(district).trim())}$`, 'i');
      }
      if (search && String(search).trim()) {
        const sRe = new RegExp(escapeRegex(String(search).trim()), 'i');
        q.$or = [
          { visitor_id: sRe },
          { visitor_session_id: sRe },
          { site_domain: sRe },
          { state_name: sRe },
          { cluster_name: sRe },
          { district_name: sRe },
          { city_name: sRe },
          { utm_source: sRe },
          { utm_campaign: sRe },
          { utm_term: sRe },
          { last_search_query: sRe },
          { landing_url: sRe },
          { referrer: sRe },
        ];
      }
      const [count, rawVisits] = await Promise.all([
        UtmVisit.countDocuments(q),
        UtmVisit.find(q).sort({ created_at: -1 }).skip(skip).limit(limitNum).lean(),
      ]);
      totalCount = count;
      records = rawVisits.map((r) => {
        const siteInfo = resolveVisitSite(r);
        return {
          ...r,
          website_key: r.website_key || siteInfo.website_key,
          site_domain: r.site_domain || siteInfo.site_domain,
          site_label: siteInfo.label,
          country_name: r.country_name || null,
          state_name: r.state_name || null,
          cluster_name: r.cluster_name || null,
          district_name: r.district_name || null,
          city_name: r.city_name || null,
          last_search_query: r.last_search_query || null,
          search_queries: Array.isArray(r.search_queries) ? r.search_queries : [],
          traffic_source_label: classifyTrafficSource(r),
          duration_seconds: getSessionDurationSeconds(r),
          page_views: r.page_views || r.visit_count || 1,
        };
      });
    } else if (section === 'enquiries') {
      const q = { ...buildDateMatch('created_at', currentStart, currentEnd), is_archived: { $ne: true } };
      if (state && state !== 'all') q.state_name = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
      if (district && district !== 'all') q.district_name = new RegExp(`^${escapeRegex(district.trim())}$`, 'i');

      if (kpiId === 'qualified_leads') {
        q.$or = [
          { lead_status: { $in: ['Interested', 'Follow-up', 'Onboarding Started', 'Onboarded'] } },
          { gst_verified: true },
        ];
      }

      const [count, rows] = await Promise.all([
        EpcLead.countDocuments(q),
        EpcLead.find(q).sort({ created_at: -1 }).skip(skip).limit(limitNum).lean(),
      ]);
      totalCount = count;
      records = rows;
    } else if (section === 'epcs') {
      const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);
      const { unifiedEpcs, orderStats } = await loadUnifiedDashboardEpcs({
        activeEpcDays: effectiveActiveEpcDays,
        forceRefresh: isForceRefresh(req.query),
      });

      const geoFilteredEpcs = unifiedEpcs.filter((e) =>
        matchesGeoFields(e.state_name, e.district_name, state, district)
      );

      let targetStatus = epcStatus;
      if (kpiId === 'verified_epcs') targetStatus = 'verified';
      else if (kpiId === 'verification_pending_epcs') targetStatus = 'verification_pending';
      else if (kpiId === 'buyer_epcs') targetStatus = 'buyer';
      else if (kpiId === 'active_epcs') targetStatus = 'active';
      else if (kpiId === 'registered_epcs') targetStatus = 'registered';

      const filteredEpcs = filterEpcsByStatus(geoFilteredEpcs, targetStatus, orderStats).sort((a, b) => {
        if (targetStatus === 'verification_pending') {
          return (
            new Date(b.last_store_login_at || b.last_activity_at || b.created_at || 0) -
            new Date(a.last_store_login_at || a.last_activity_at || a.created_at || 0)
          );
        }
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
      totalCount = filteredEpcs.length;
      const rawRecords = filteredEpcs.slice(skip, skip + limitNum);

      records = rawRecords.map((e) => {
        const verified = isEpcVerified(e);
        const verificationPending = isEpcVerificationPending(e);
        const buyer = isEpcBuyer(e, orderStats);
        const active = isEpcActive(e, orderStats);
        const verificationLabel = verified
          ? 'Verified by Admin'
          : verificationPending
          ? 'GST Onboarding Pending'
          : e.has_account === false
          ? 'Database Lead'
          : e.gst_verification_status === 'pending_admin'
          ? 'Pending Admin Verification'
          : 'Unverified';
        return {
          ...e,
          is_verified: verified,
          is_verification_pending: verificationPending,
          is_buyer: buyer,
          is_behavior_active: active,
          active_epc_days: effectiveActiveEpcDays,
          verification_label: verificationLabel,
          last_store_login_at: e.last_store_login_at || null,
          behavior_status: active ? 'active' : 'inactive',
        };
      });
    } else if (section === 'pipeline' || section === 'leads' || kpiId === 'total_sales_leads') {
      const q = { ...buildDateMatch('created_at', currentStart, currentEnd), is_archived: { $ne: true } };
      if (state && state !== 'all') q.state_name = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
      if (district && district !== 'all') q.district_name = new RegExp(`^${escapeRegex(district.trim())}$`, 'i');

      const fetchLimit = skip + limitNum;
      const [bdeCount, epcCount, rawBde, rawEpc] = await Promise.all([
        BDELead.countDocuments(q),
        EpcLead.countDocuments(q),
        BDELead.find(q).sort({ created_at: -1 }).limit(fetchLimit).lean(),
        EpcLead.find(q).sort({ created_at: -1 }).limit(fetchLimit).lean(),
      ]);
      totalCount = bdeCount + epcCount;

      const formattedBde = rawBde.map((l) => ({
        ...l,
        lead_type: 'BDE Sales Lead',
        contact_name: l.prospect_name || l.company_name || 'Prospect',
        company_name: l.company_name || l.prospect_name || 'N/A',
        lead_source: l.lead_source || 'direct_visit',
        status_label: l.lead_status || 'new_lead',
      }));

      const formattedEpc = rawEpc.map((l) => ({
        ...l,
        lead_type: 'Inbound Enquiry',
        contact_name: l.contact_person || l.name || l.company_name || 'Enquiry',
        company_name: l.company_name || l.name || 'N/A',
        lead_source: l.lead_source || 'website',
        status_label: l.lead_status || 'New',
      }));

      const combined = [...formattedBde, ...formattedEpc].sort(
        (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
      records = combined.slice(skip, skip + limitNum);
    } else if (section === 'revenue' || section === 'orders') {
      const activeEpcIds = await getCachedActiveEpcIds(isForceRefresh(req.query));
      const q = buildDateMatch('created_at', currentStart, currentEnd);
      q.epc_id = { $in: activeEpcIds };
      q.is_archived = { $ne: true };
      if (state && state !== 'all') q['delivery_address.state_name'] = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
      if (district && district !== 'all') q['delivery_address.district_name'] = new RegExp(`^${escapeRegex(district.trim())}$`, 'i');

      if (kpiId === 'confirmed_orders') {
        const confirmedCount = await EpcOrder.countDocuments({ ...q, order_status: { $in: VALID_ORDER_STATUSES } });
        q.order_status = confirmedCount > 0 ? { $in: VALID_ORDER_STATUSES } : { $ne: 'cancelled' };
      } else {
        q.order_status = { $ne: 'cancelled' };
      }

      const [count, rows] = await Promise.all([
        EpcOrder.countDocuments(q),
        EpcOrder.find(q).sort({ created_at: -1 }).skip(skip).limit(limitNum).lean(),
      ]);
      const epcIds = Array.from(new Set(rows.map((r) => r.epc_id).filter(Boolean).map(String)));
      const epcAccounts = epcIds.length > 0
        ? await EpcAccount.find({ _id: { $in: epcIds } }, 'name company_name whatsapp').lean().catch(() => [])
        : [];
      const epcMap = new Map(epcAccounts.map((e) => [String(e._id), e]));
      totalCount = count;
      records = rows.map((r) => {
        const epc = r.epc_id ? epcMap.get(String(r.epc_id)) : null;
        return {
          ...r,
          epc_name: epc?.name || null,
          epc_company_name: epc?.company_name || epc?.name || null,
        };
      });
    } else if (section === 'quotes' || section === 'demand' || kpiId === 'total_quotations' || kpiId === 'estimated_kit_demand') {
      const archivedEpcIds = await getCachedArchivedEpcIds(isForceRefresh(req.query));
      const q = { ...COMMERCIAL_QUOTE_FILTER, ...buildDateMatch('created_at', currentStart, currentEnd) };
      if (archivedEpcIds.length > 0) {
        q.epc_id = { $nin: archivedEpcIds };
      }
      if (state && state !== 'all') q['territory.state_name'] = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
      if (district && district !== 'all') q['territory.district_name'] = new RegExp(`^${escapeRegex(district.trim())}$`, 'i');
      const searchStr = String(req.query.search || '').trim();
      if (searchStr) {
        const rx = new RegExp(escapeRegex(searchStr), 'i');
        q.$or = [
          { quote_number: rx },
          { 'epc_snapshot.company_name': rx },
          { 'epc_snapshot.contact_person': rx },
          { 'territory.state_name': rx },
          { 'territory.district_name': rx },
        ];
      }

      const [count, rawQuotes] = await Promise.all([
        EpcQuote.countDocuments(q),
        EpcQuote.find(q)
          .select('quote_number status created_at epc_id epc_snapshot.company_name epc_snapshot.contact_person epc_snapshot.state_name territory.state_name territory.district_name kit_capacity_kw total_kw quantity total_amount_paise')
          .sort({ created_at: -1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
      ]);
      totalCount = count;

      records = rawQuotes.map((item) => {
        const stName = item.territory?.state_name || item.epc_snapshot?.state_name || '';
        const distName = item.territory?.district_name || '';
        const locationParts = [stName, distName].filter(Boolean);
        return {
          ...item,
          customer_name: item.epc_snapshot?.company_name || item.epc_snapshot?.contact_person || 'EPC Contractor',
          location: locationParts.length > 0 ? locationParts.join(', ') : 'N/A',
          capacity_display: `${item.kit_capacity_kw || item.total_kw || 1} kW`,
          total_amount: Math.round((item.total_amount_paise || 0) / 100),
        };
      });
    }

    return res.status(200).json({
      success: true,
      section,
      kpiId: kpiId || null,
      totalCount,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(totalCount / limitNum),
      records,
    });
  } catch (error) {
    console.error('[MainDashboard] Drill-down records error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch drill-down records', error: error.message });
  }
};

/* =========================================================================
   13. INSIGHTS & SUGGESTIVE AI
   ========================================================================= */

exports.get_insights_ai = async (req, res) => {
  try {
    const { state, minEpcs, epcBenchmark, activeEpcDays: queryActiveEpcDays } = req.query;
    const force = isForceRefresh(req.query);
    const benchmarkThreshold = Math.max(1, Number(minEpcs || epcBenchmark) || 50);
    const effectiveActiveEpcDays = await resolveActiveEpcDays(queryActiveEpcDays);

    const clusterQuery = { deleted_at: null, is_active: true };
    if (state && state !== 'all') {
      clusterQuery.state_name = new RegExp(`^${escapeRegex(state.trim())}$`, 'i');
    }

    const [
      clusters,
      clusterGoals,
      orders,
      quotes,
      leads,
      websiteLeads,
      configuredKits,
    ] = await Promise.all([
      FranchiseeCluster.find(clusterQuery)
        .populate('assigned_franchisee_id', 'business_name company_name name phone store_name email reseller_lifecycle_status store_category')
        .populate('primary_bde_id', 'full_name name employee_id mobile_number')
        .lean()
        .catch(() => []),
      FranchiseeClusterGoal.find({ deleted_at: null }, 'cluster_id annual_epc_goal created_at').lean().catch(() => []),
      EpcOrder.find(
        { order_status: { $ne: 'cancelled' } },
        'delivery_address customer_phone grand_total_paise order_load_metrics items created_at epc_id order_number order_status'
      )
        .lean()
        .catch(() => []),
      EpcQuote.find(
        { ...COMMERCIAL_QUOTE_FILTER, status: { $nin: ['cancelled', 'lost', 'expired', 'converted'] } },
        'territory kit_capacity_kw total_kw quantity total_amount_paise combo_kit_id created_at status combo_kit_snapshot items'
      )
        .lean()
        .catch(() => []),
      EpcLead.find({}, 'state_name district_name interested_products required_capacity lead_status created_at')
        .lean()
        .catch(() => []),
      WebsiteEpcLead.find({}, 'state_name district_name created_at').lean().catch(() => []),
      getConfiguredComboKits(force),
    ]);

    const { unifiedEpcs: allEpcs, orderStats } = await loadUnifiedDashboardEpcs({
      orders,
      activeEpcDays: effectiveActiveEpcDays,
      forceRefresh: force,
    });

    return res.status(200).json(
      computeInsightsAi({
        clusters,
        allEpcs,
        clusterGoals,
        orders,
        quotes,
        leads,
        websiteLeads,
        configuredKits,
        benchmarkThreshold,
        activeEpcDays: effectiveActiveEpcDays,
        precomputedOrderStats: orderStats,
      })
    );
  } catch (error) {
    console.error('[MainDashboard] Insights & Suggestive AI aggregation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to aggregate Insights & Suggestive AI data',
      error: error.message,
    });
  }
};

/* =========================================================================
   14. ADMIN EPC ACTIVE WINDOW SETTINGS
   ========================================================================= */

exports.get_epc_settings = async (req, res) => {
  try {
    const activeEpcDays = await resolveActiveEpcDays();
    return res.status(200).json({
      success: true,
      data: { active_epc_days: activeEpcDays },
    });
  } catch (error) {
    console.error('[MainDashboard] Get EPC settings error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load EPC settings',
      error: error.message,
    });
  }
};

exports.update_epc_settings = async (req, res) => {
  try {
    const rawDays = req.body?.active_epc_days ?? req.body?.activeEpcDays;
    const parsed = Number(rawDays);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      return res.status(400).json({
        success: false,
        message: 'active_epc_days must be a number between 1 and 365.',
      });
    }

    const activeEpcDays = clampActiveEpcDays(parsed);
    let settings = await SolarShopSettings.findOne({});
    if (!settings) {
      settings = new SolarShopSettings({});
    }
    settings.active_epc_days = activeEpcDays;
    settings.updated_at = new Date();
    await settings.save();

    dashboardCache.flushAll();
    bootstrapCache.del('dashboard_bootstrap');

    return res.status(200).json({
      success: true,
      message: `Active EPC window updated to ${activeEpcDays} days.`,
      data: { active_epc_days: activeEpcDays },
    });
  } catch (error) {
    console.error('[MainDashboard] Update EPC settings error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update EPC settings',
      error: error.message,
    });
  }
};
