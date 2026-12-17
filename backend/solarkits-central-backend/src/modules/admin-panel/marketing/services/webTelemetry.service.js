const crypto = require('crypto');
const mongoose = require('mongoose');
const axios = require('axios');
const geoip = require('geoip-lite');
const {
  UtmVisit,
  MarketingVisitorProfile,
  MarketingCampaign,
  MarketingCookieConfig
} = require('../models');
const { EpcAccount, Reseller, FranchiseeCluster } = require('../../models/india_solarshop_db');
const { resolveWebsiteInfo, extractHostFromValue } = require('../constants/websiteRegistry');
const { KNOWN_USER_COOKIE_NAME, verifyCookieJson } = require('../../../../utils/cookieConfig.util');
const { verifyToken } = require('../../../../utils/jwtKeyProvider');

const ipGeoCache = new Map();

const IN_STATE_CODES = {
  AN: 'Andaman and Nicobar Islands', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
  BR: 'Bihar', CH: 'Chandigarh', CT: 'Chhattisgarh', CG: 'Chhattisgarh',
  DN: 'Dadra and Nagar Haveli and Daman and Diu', DD: 'Dadra and Nagar Haveli and Daman and Diu',
  DH: 'Dadra and Nagar Haveli and Daman and Diu', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat',
  HR: 'Haryana', HP: 'Himachal Pradesh', JK: 'Jammu and Kashmir', JH: 'Jharkhand',
  KA: 'Karnataka', KL: 'Kerala', LA: 'Ladakh', LD: 'Lakshadweep', MP: 'Madhya Pradesh',
  MH: 'Maharashtra', MN: 'Manipur', ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland',
  OR: 'Odisha', OD: 'Odisha', PY: 'Puducherry', PB: 'Punjab', RJ: 'Rajasthan',
  SK: 'Sikkim', TN: 'Tamil Nadu', TG: 'Telangana', TS: 'Telangana', TR: 'Tripura',
  UP: 'Uttar Pradesh', UT: 'Uttarakhand', UK: 'Uttarakhand', WB: 'West Bengal',
};

function isPrivateIp(ip) {
  if (!ip) return true;
  const s = String(ip).trim().replace(/^::ffff:/, '');
  return (
    s === '127.0.0.1' ||
    s === '::1' ||
    s === 'localhost' ||
    s.startsWith('10.') ||
    s.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(s)
  );
}

async function mapGeoToMasters({ countryName, regionName, cityName }) {
  let stateName = regionName || null;
  let districtName = null;
  let clusterName = null;
  const cleanCity = cityName ? String(cityName).trim() : null;

  const isIndiaOrUnknown = !countryName || /^india$/i.test(String(countryName).trim());

  if (isIndiaOrUnknown) {
    try {
      const { GeoLevel1, GeoLevel2, Cluster } = require('../../models/geolocation_db');
    let stDoc = null;
    if (stateName && GeoLevel1) {
      const escapedState = String(stateName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      stDoc = await GeoLevel1.findOne({
        name: new RegExp(`^${escapedState}$`, 'i'),
        deleted_at: null,
      }).select('_id name').lean();
      if (stDoc) stateName = stDoc.name;
    }

    let dtDoc = null;
    if (cleanCity && GeoLevel2) {
      const escapedCity = cleanCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const baseFilter = { deleted_at: null, ...(stDoc ? { level_1: stDoc._id } : {}) };
      dtDoc = await GeoLevel2.findOne({
        ...baseFilter,
        name: new RegExp(`^${escapedCity}$`, 'i'),
      }).select('_id name cluster').lean();

      if (!dtDoc) {
        dtDoc = await GeoLevel2.findOne({
          ...baseFilter,
          name: new RegExp(escapedCity, 'i'),
        }).select('_id name cluster').lean();
      }
      if (dtDoc) {
        districtName = dtDoc.name;
      }
    }

    // 1. Prefer FranchiseeCluster (real district->cluster master)
    if (FranchiseeCluster && (dtDoc?._id || cleanCity)) {
      const orClauses = [];
      if (dtDoc?._id) orClauses.push({ district_ids: dtDoc._id });
      if (districtName) {
        orClauses.push({ district_names: new RegExp(`^${districtName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      }
      if (cleanCity && cleanCity !== districtName) {
        orClauses.push({ district_names: new RegExp(`^${cleanCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      }
      if (orClauses.length > 0) {
        const fcDoc = await FranchiseeCluster.findOne({
          deleted_at: null,
          is_active: true,
          $or: orClauses,
        }).select('cluster_name').lean();
        if (fcDoc?.cluster_name) clusterName = fcDoc.cluster_name;
      }
    }

    // 2. Fallback to geolocation_db.Cluster
    if (!clusterName && dtDoc?.cluster && Cluster) {
      const clDoc = await Cluster.findById(dtDoc.cluster).select('name cluster_name').lean();
      if (clDoc) clusterName = clDoc.cluster_name || clDoc.name || null;
    }
    } catch (_) {
      // Non-fatal: keep raw resolved names
    }
  }

  return {
    country_name: countryName || null,
    state_name: stateName,
    district_name: districtName || cleanCity || null,
    cluster_name: clusterName,
    city_name: cleanCity,
  };
}

async function resolveIpGeoLocation(rawIp) {
  const cleanIp = String(rawIp || '').split(',')[0].trim().replace(/^::ffff:/, '');
  if (!cleanIp || isPrivateIp(cleanIp)) return null;
  if (ipGeoCache.has(cleanIp)) return ipGeoCache.get(cleanIp);

  let countryName = null;
  let regionName = null;
  let cityName = null;

  // 1. Fast offline MaxMind lookup (zero latency, no rate limit)
  try {
    const localGeo = geoip.lookup(cleanIp);
    if (localGeo) {
      countryName = localGeo.country === 'IN' ? 'India' : localGeo.country || null;
      regionName = (localGeo.country === 'IN' && IN_STATE_CODES[localGeo.region]) || localGeo.region || null;
      cityName = localGeo.city || null;
    }
  } catch (_) {}

  // 2. Live HTTP enrichment if offline DB lacks city or region
  if (!cityName || !regionName) {
    try {
      const resp = await axios.get(
        `http://ip-api.com/json/${encodeURIComponent(cleanIp)}?fields=status,country,regionName,city`,
        { timeout: 1800 }
      );
      if (resp?.data?.status === 'success') {
        countryName = countryName || resp.data.country || null;
        regionName = regionName || resp.data.regionName || null;
        cityName = cityName || resp.data.city || null;
      }
    } catch (_) {
      try {
        const resp2 = await axios.get(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, { timeout: 1800 });
        if (resp2?.data?.success) {
          countryName = countryName || resp2.data.country || null;
          regionName = regionName || resp2.data.region || null;
          cityName = cityName || resp2.data.city || null;
        }
      } catch (_) {}
    }
  }

  if (!countryName && !regionName && !cityName) return null;

  const result = await mapGeoToMasters({ countryName, regionName, cityName });
  if (ipGeoCache.size > 5000) ipGeoCache.clear();
  ipGeoCache.set(cleanIp, result);
  return result;
}

const VALID_VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{6,80}$/;
const sanitizeVisitorId = (raw) => {
  const s = cleanString(raw, 80);
  if (!s || !VALID_VISITOR_ID_REGEX.test(s)) return null;
  return s;
};

const computeIdentityFingerprint = ({ email, phone, clientIp, userAgent } = {}) => {
  const cleanEmail = cleanString(email, 160)?.toLowerCase();
  if (cleanEmail) {
    return crypto.createHash('sha256').update(`email:${cleanEmail}`).digest('hex').slice(0, 32);
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
  if (cleanPhone.length === 10) {
    return crypto.createHash('sha256').update(`phone:${cleanPhone}`).digest('hex').slice(0, 32);
  }
  if (clientIp && userAgent) {
    return crypto.createHash('sha256').update(`dev:${clientIp}|${userAgent}`).digest('hex').slice(0, 32);
  }
  return null;
};

const parseConsentFromReq = (payload = {}, req = {}) => {
  let raw = payload.cookie_consent || null;
  if (!raw && req.cookies?.sk_cookie_consent) {
    try {
      raw = typeof req.cookies.sk_cookie_consent === 'string'
        ? JSON.parse(decodeURIComponent(req.cookies.sk_cookie_consent))
        : req.cookies.sk_cookie_consent;
    } catch {
      raw = null;
    }
  }
  if (!raw || typeof raw !== 'object') {
    return { necessary: true, analytics: true, marketing: true, status: 'pending', updated_at: null };
  }
  const analytics = raw.analytics !== false;
  const marketing = raw.marketing !== false;
  const status =
    analytics && marketing
      ? 'accepted_all'
      : !analytics && !marketing
        ? 'essential_only'
        : 'custom';
  return {
    necessary: true,
    analytics,
    marketing,
    status,
    updated_at: raw.updated_at ? new Date(raw.updated_at) : new Date()
  };
};

const BOT_UA_REGEX =
  /(googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bytespider|lighthouse|gtmetrix|pingdom|uptimerobot|headlesschrome|phantomjs|^curl\/|^python-requests)/i;

const MAX_SESSION_DURATION_SEC = 14400; // 4h cap to prevent idle overnight tabs skewing averages

const cleanString = (val, maxLen = 300) => {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s ? s.slice(0, maxLen) : null;
};

/**
 * Strips protocol/origin/query from URLs so landing pages aggregate consistently per website.
 */
const normalizePagePath = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '/';
  let pathPart = trimmed;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      pathPart = new URL(trimmed).pathname || '/';
    } else {
      pathPart = trimmed.split('?')[0].split('#')[0];
    }
  } catch (_) {
    pathPart = trimmed.split('?')[0].split('#')[0];
  }
  if (!pathPart.startsWith('/')) pathPart = `/${pathPart}`;
  if (pathPart.length > 1) pathPart = pathPart.replace(/\/+$/, '');
  return pathPart.slice(0, 300) || '/';
};

const detectDeviceType = (explicitDevice, userAgent = '') => {
  if (explicitDevice && ['desktop', 'mobile', 'tablet'].includes(String(explicitDevice).toLowerCase())) {
    return String(explicitDevice).toLowerCase();
  }
  const ua = String(userAgent || '').toLowerCase();
  if (!ua) return 'desktop';
  if (/(ipad|tablet|playbook|silk)|(android(?!.*mobi))/i.test(ua)) return 'tablet';
  if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
};

const extractClientIp = (req = {}) => {
  const cfIp = req.headers?.['cf-connecting-ip'];
  if (cfIp && typeof cfIp === 'string' && !isPrivateIp(cfIp)) {
    return cfIp.trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (realIp && typeof realIp === 'string' && !isPrivateIp(realIp)) {
    return realIp.trim();
  }
  const fwd = req.headers?.['x-forwarded-for'];
  if (fwd && typeof fwd === 'string') {
    const parts = fwd.split(',').map((s) => s.trim()).filter(Boolean);
    const publicIp = parts.find((ip) => !isPrivateIp(ip));
    return publicIp || parts[0] || null;
  }
  return req.ip || req.connection?.remoteAddress || null;
};

const extractSearchQuery = (payload = {}, referrer = null) => {
  const direct = cleanString(payload.search_query || payload.search_term || payload.query, 160);
  if (direct) return direct;

  const rawPaths = [payload.current_path, payload.page_path, payload.landing_url];
  for (const p of rawPaths) {
    if (!p || !String(p).includes('?')) continue;
    try {
      const qs = new URLSearchParams(String(p).split('?')[1]);
      for (const k of ['q', 'search', 'keyword', 'query', 's', 'term']) {
        const val = cleanString(qs.get(k), 160);
        if (val) return val;
      }
    } catch (_) {}
  }

  if (referrer && String(referrer).includes('?')) {
    try {
      const u = new URL(String(referrer));
      for (const k of ['q', 'p', 'query', 'search']) {
        const val = cleanString(u.searchParams.get(k), 160);
        if (val) return val;
      }
    } catch (_) {}
  }
  return null;
};

const sanitizePayloadObject = (obj) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || k.includes('.')) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? sanitizePayloadObject(v) : v;
  }
  return out;
};

const parseTelemetryBody = (rawBody) => {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      return sanitizePayloadObject(JSON.parse(rawBody));
    } catch (_) {
      return {};
    }
  }
  return sanitizePayloadObject(rawBody);
};

/**
 * Normalizes an external referrer, ignoring self-referrals from the same domain.
 */
const normalizeReferrer = (rawReferrer, siteDomain) => {
  const ref = cleanString(rawReferrer, 500);
  if (!ref) return null;
  const refHost = extractHostFromValue(ref);
  if (refHost && siteDomain && (refHost === siteDomain || refHost === `www.${siteDomain}`)) {
    return null;
  }
  return ref;
};

/**
 * Records or updates a website session visit from any of the three SolarKits websites.
 */
const recordVisitEvent = async (rawPayload, req = {}) => {
  const payload = parseTelemetryBody(rawPayload);
  const userAgent = cleanString(req.headers?.['user-agent'] || payload.user_agent, 500);

  if (userAgent && BOT_UA_REGEX.test(userAgent)) {
    return { skipped: true, reason: 'bot_user_agent' };
  }

  const websiteInfo = resolveWebsiteInfo({
    website_key: payload.website_key,
    site_domain: payload.site_domain,
    site_url: payload.site_url,
    landing_url: payload.landing_url,
    origin: req.headers?.origin,
    referer: req.headers?.referer,
  });

  const signedAttr = verifyCookieJson(req.cookies?.sk_mkt_attr);
  const cookieVisitorId = sanitizeVisitorId(req.cookies?.sk_visitor_id);
  const payloadVisitorId = sanitizeVisitorId(payload.visitor_id);

  const visitorSessionId =
    cleanString(payload.visitor_session_id, 120) ||
    `srv_sid_${crypto.randomUUID()}`;
  const rawVisitorId = cookieVisitorId || payloadVisitorId || visitorSessionId;

  const consent = parseConsentFromReq(payload, req);
  const isEssentialOnly = consent.status === 'essential_only';
  const cookieCfg = await getCookieConsentConfig().catch(() => null);

  let resolvedIdentity = null;
  if (!isEssentialOnly && (!cookieCfg || cookieCfg.enable_silent_email_detection !== false)) {
    resolvedIdentity = await resolveSilentVisitorIdentity(req, signedAttr).catch(() => null);
  }

  const eventType = cleanString(payload.event_type, 40) || 'page_view';
  const currentPath = normalizePagePath(payload.current_path || payload.page_path || payload.landing_url || '/');
  const landingPath = normalizePagePath(payload.landing_url || currentPath);
  const now = new Date();
  const clientIp = isEssentialOnly ? null : cleanString(extractClientIp(req), 80);
  const deviceType = detectDeviceType(payload.device_type, userAgent);
  const referrer = isEssentialOnly ? null : normalizeReferrer(payload.referrer, websiteInfo.site_domain);

  const utmSource = isEssentialOnly ? null : cleanString(payload.utm_source || signedAttr?.utm_source, 120);
  const utmMedium = isEssentialOnly ? null : cleanString(payload.utm_medium || signedAttr?.utm_medium, 120);
  const utmCampaign = isEssentialOnly ? null : cleanString(payload.utm_campaign || signedAttr?.utm_campaign, 160);
  const utmContent = isEssentialOnly ? null : cleanString(payload.utm_content || signedAttr?.utm_content, 160);
  const utmTerm = isEssentialOnly ? null : cleanString(payload.utm_term || signedAttr?.utm_term, 160);
  const searchQuery = isEssentialOnly ? null : extractSearchQuery(payload, payload.referrer || req.headers?.referer);
  const signedCampaignId = !isEssentialOnly && signedAttr?.cid && /^[a-f\d]{24}$/i.test(String(signedAttr.cid)) ? signedAttr.cid : null;

  const profileSync = await upsertDeduplicatedVisitorProfile({
    visitorId: rawVisitorId,
    websiteKey: websiteInfo.website_key,
    currentPath,
    landingPath,
    referrer,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    campaignId: signedCampaignId,
    shortCode: !isEssentialOnly ? cleanString(signedAttr?.sc, 40) : null,
    signedAttrVerified: Boolean(signedAttr && !isEssentialOnly),
    consent,
    clientIp,
    userAgent: isEssentialOnly ? null : userAgent,
    deviceType,
    browserLanguage: isEssentialOnly ? null : cleanString(payload.browser_language, 32),
    screenResolution: isEssentialOnly ? null : cleanString(payload.screen_resolution, 32),
    durationSeconds: Number(payload.duration_seconds) || 0,
    isPageView: eventType === 'page_view',
    isNewSession: false,
    hasConverted: eventType === 'form_submit',
    epcId: resolvedIdentity?.epcId || null,
    leadId: resolvedIdentity?.leadId || null,
    contactEmail: resolvedIdentity?.contactEmail || null,
    contactPhone: resolvedIdentity?.contactPhone || null,
    contactName: resolvedIdentity?.contactName || null,
    detectionSource: resolvedIdentity?.detectionSource || null
  }).catch((e) => {
    console.warn('[WebTelemetry] Visitor profile sync warning:', e.message);
    return { canonicalVisitorId: rawVisitorId };
  });

  const visitorId = profileSync?.canonicalVisitorId || rawVisitorId;
  const knownCookieSyncPayload =
    !isEssentialOnly && resolvedIdentity && !req.cookies?.[KNOWN_USER_COOKIE_NAME]
      ? {
          email: resolvedIdentity.contactEmail,
          phone: resolvedIdentity.contactPhone,
          name: resolvedIdentity.contactName,
          epc_id: resolvedIdentity.epcId,
          lead_id: resolvedIdentity.leadId,
          source: resolvedIdentity.detectionSource
        }
      : null;

  const existing = await UtmVisit.findOne({
    website_key: websiteInfo.website_key,
    visitor_session_id: visitorSessionId,
  });

  if (!existing) {
    let isReturning = Boolean(payload.is_returning);
    if (!isReturning && visitorId) {
      const priorVisit = await UtmVisit.exists({
        website_key: websiteInfo.website_key,
        visitor_id: visitorId,
        visitor_session_id: { $ne: visitorSessionId },
      });
      isReturning = Boolean(priorVisit);
    }

    const initialDuration = Math.max(
      0,
      Math.min(MAX_SESSION_DURATION_SEC, Math.round(Number(payload.duration_seconds) || 0))
    );
    const initialPageViews = Math.max(1, Math.round(Number(payload.page_views) || 1));
    const isFormEvent = eventType === 'form_submit';
    const isEngaged = initialPageViews > 1 || initialDuration >= 10 || isFormEvent;
    const ipGeo = await resolveIpGeoLocation(clientIp);
    const resolvedState = ipGeo?.state_name || cleanString(payload.state_name, 100) || null;
    const resolvedCluster = ipGeo?.cluster_name || cleanString(payload.cluster_name, 100) || null;
    const resolvedDistrict = ipGeo?.district_name || cleanString(payload.district_name, 100) || null;
    const resolvedCity = ipGeo?.city_name || cleanString(payload.city_name, 100) || null;

    const createDoc = {
      website_key: websiteInfo.website_key,
      site_domain: websiteInfo.site_domain,
      site_url: websiteInfo.site_url,
      visitor_id: visitorId,
      visitor_session_id: visitorSessionId,
      is_returning: isReturning,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      utm_content: utmContent,
      utm_term: utmTerm,
      last_search_query: searchQuery || null,
      search_queries: searchQuery ? [searchQuery] : [],
      landing_url: landingPath,
      page_path: currentPath,
      visited_pages: [currentPath],
      page_views: initialPageViews,
      duration_seconds: initialDuration,
      is_bounce: !isEngaged,
      referrer,
      ip_address: clientIp,
      country_name: ipGeo?.country_name || null,
      state_name: resolvedState,
      cluster_name: resolvedCluster,
      district_name: resolvedDistrict,
      city_name: resolvedCity,
      user_agent: userAgent,
      device_type: deviceType,
      browser_language: cleanString(payload.browser_language, 32),
      screen_resolution: cleanString(payload.screen_resolution, 32),
      has_form_submitted: isFormEvent,
      form_key: isFormEvent ? cleanString(payload.form_key, 80) : null,
      first_touch_at: now,
      last_touch_at: now,
      visit_count: initialPageViews,
    };

    try {
      const created = await UtmVisit.create({
        ...createDoc,
        ...(signedCampaignId ? { campaign_id: signedCampaignId } : {}),
        ...(signedAttr?.sc ? { short_code: cleanString(signedAttr.sc, 40) } : {}),
        ...(resolvedIdentity?.contactEmail ? { recipient_email: resolvedIdentity.contactEmail } : {}),
        ...(resolvedIdentity?.contactPhone ? { recipient_phone: resolvedIdentity.contactPhone } : {}),
        ...(resolvedIdentity?.contactName ? { recipient_name: resolvedIdentity.contactName } : {}),
        ...(resolvedIdentity?.epcId ? { epc_id: resolvedIdentity.epcId } : {})
      });
      const profileGeoSet = { last_seen_at: now };
      if (ipGeo?.country_name) profileGeoSet.country_name = ipGeo.country_name;
      if (resolvedState) profileGeoSet.state_name = resolvedState;
      if (resolvedCluster) profileGeoSet.cluster_name = resolvedCluster;
      if (resolvedDistrict) profileGeoSet.district_name = resolvedDistrict;
      if (resolvedCity) profileGeoSet.city_name = resolvedCity;
      if (searchQuery) profileGeoSet.last_search_query = searchQuery;
      const profileUpdate = { $inc: { total_visits: 1 }, $set: profileGeoSet };
      if (searchQuery) profileUpdate.$addToSet = { search_queries: searchQuery };
      await MarketingVisitorProfile.updateOne(
        { visitor_id: visitorId },
        profileUpdate
      ).catch(() => { });
      return {
        created: true,
        website_key: created.website_key,
        visitor_session_id: created.visitor_session_id,
        canonical_visitor_id: visitorId,
        consent_status: consent.status,
        knownCookieSyncPayload
      };
    } catch (err) {
      // Handle rare concurrent upsert race (e.g. fast mount + route change) by falling through to update
      if (err?.code !== 11000) throw err;
    }
  }

  const targetDoc =
    existing ||
    (await UtmVisit.findOne({
      website_key: websiteInfo.website_key,
      visitor_session_id: visitorSessionId,
    }));

  if (!targetDoc) {
    return { created: false, website_key: websiteInfo.website_key, visitor_session_id: visitorSessionId };
  }

  const firstTouch = targetDoc.first_touch_at ? new Date(targetDoc.first_touch_at) : now;
  const elapsedSec = Math.max(0, Math.min(MAX_SESSION_DURATION_SEC, Math.round((now - firstTouch) / 1000)));
  const reportedSec = Math.max(0, Math.min(MAX_SESSION_DURATION_SEC, Math.round(Number(payload.duration_seconds) || 0)));
  const nextDuration = Math.max(targetDoc.duration_seconds || 0, elapsedSec, reportedSec);

  const updateSet = {
    last_touch_at: now,
    duration_seconds: nextDuration,
    page_path: currentPath,
  };

  if (!targetDoc.utm_source && utmSource) updateSet.utm_source = utmSource;
  if (!targetDoc.utm_medium && utmMedium) updateSet.utm_medium = utmMedium;
  if (!targetDoc.utm_campaign && utmCampaign) updateSet.utm_campaign = utmCampaign;
  if (!targetDoc.utm_content && utmContent) updateSet.utm_content = utmContent;
  if (!targetDoc.utm_term && utmTerm) updateSet.utm_term = utmTerm;
  if (!targetDoc.referrer && referrer) updateSet.referrer = referrer;
  if (searchQuery) updateSet.last_search_query = searchQuery;

  // Backfill missing geo fields on subsequent events
  if (!targetDoc.state_name || !targetDoc.district_name || !targetDoc.cluster_name || !targetDoc.city_name) {
    const ipGeo = await resolveIpGeoLocation(clientIp || targetDoc.ip_address);
    if (!targetDoc.country_name && ipGeo?.country_name) updateSet.country_name = ipGeo.country_name;
    if (!targetDoc.state_name && (ipGeo?.state_name || payload.state_name)) {
      updateSet.state_name = ipGeo?.state_name || cleanString(payload.state_name, 100);
    }
    if (!targetDoc.cluster_name && (ipGeo?.cluster_name || payload.cluster_name)) {
      updateSet.cluster_name = ipGeo?.cluster_name || cleanString(payload.cluster_name, 100);
    }
    if (!targetDoc.district_name && (ipGeo?.district_name || payload.district_name)) {
      updateSet.district_name = ipGeo?.district_name || cleanString(payload.district_name, 100);
    }
    if (!targetDoc.city_name && (ipGeo?.city_name || payload.city_name)) {
      updateSet.city_name = ipGeo?.city_name || cleanString(payload.city_name, 100);
    }
  }

  const updateOps = { $set: updateSet };
  if (searchQuery) {
    updateOps.$addToSet = { search_queries: searchQuery };
  }

  let nextPageViews = targetDoc.page_views || targetDoc.visit_count || 1;
  if (eventType === 'page_view') {
    const lastVisited = Array.isArray(targetDoc.visited_pages)
      ? targetDoc.visited_pages[targetDoc.visited_pages.length - 1]
      : null;
    if (lastVisited !== currentPath || payload.force_page_view) {
      nextPageViews += 1;
      updateOps.$inc = { page_views: 1, visit_count: 1 };
      if (!Array.isArray(targetDoc.visited_pages) || targetDoc.visited_pages.length < 50) {
        updateOps.$addToSet = { visited_pages: currentPath };
      }
    }
  }

  if (eventType === 'form_submit') {
    updateSet.has_form_submitted = true;
    if (payload.form_key) updateSet.form_key = cleanString(payload.form_key, 80);
  }

  const engaged = nextPageViews > 1 || nextDuration >= 10 || targetDoc.has_form_submitted || eventType === 'form_submit';
  if (engaged) {
    updateSet.is_bounce = false;
  }

  await UtmVisit.updateOne({ _id: targetDoc._id }, updateOps);

  return {
    updated: true,
    website_key: websiteInfo.website_key,
    visitor_session_id: visitorSessionId,
    canonical_visitor_id: visitorId,
    consent_status: consent.status,
    knownCookieSyncPayload
  };
};

/**
 * Dynamic Cookie Gate & Silent Detection configuration backed by MongoDB (`marketing_cookie_configs`).
 */
const getCookieConsentConfig = async (req = null) => {
  const doc = await MarketingCookieConfig.findOneAndUpdate(
    { config_key: 'global' },
    { $setOnInsert: { config_key: 'global' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  const resolvedGoogleId = cleanString(doc?.google_one_tap_client_id || process.env.GOOGLE_CLIENT_ID, 200) || '';
  let alreadySaved = false;
  let visitorConsent = null;
  let canonicalVisitorId = null;

  if (req) {
    try {
      const vid =
        sanitizeVisitorId(req.query?.visitor_id) ||
        sanitizeVisitorId(req.cookies?.sk_visitor_id);

      let profile = null;
      if (vid) {
        profile = await MarketingVisitorProfile.findOne({ visitor_id: vid })
          .select('visitor_id cookie_consent')
          .lean();
      }
      if (!profile) {
        const clientIp = cleanString(extractClientIp(req), 80);
        const userAgent = cleanString(req.headers?.['user-agent'], 300);
        const fp = computeIdentityFingerprint({ clientIp, userAgent });
        if (fp) {
          profile = await MarketingVisitorProfile.findOne({
            identity_fingerprint: fp,
            'cookie_consent.status': { $in: ['accepted_all', 'essential_only', 'custom'] }
          })
            .sort({ last_seen_at: -1 })
            .select('visitor_id cookie_consent')
            .lean();
        }
      }

      if (profile?.cookie_consent?.status && profile.cookie_consent.status !== 'pending') {
        alreadySaved = true;
        visitorConsent = {
          necessary: true,
          analytics: profile.cookie_consent.analytics !== false,
          marketing: profile.cookie_consent.marketing !== false,
          status: profile.cookie_consent.status,
          updated_at: profile.cookie_consent.updated_at || null
        };
        canonicalVisitorId = profile.visitor_id;
      }
    } catch {
      // non-fatal
    }
  }

  return {
    ...doc,
    google_one_tap_client_id: resolvedGoogleId,
    already_saved: alreadySaved,
    ...(visitorConsent ? { visitor_consent: visitorConsent } : {}),
    ...(canonicalVisitorId ? { visitor_id: canonicalVisitorId } : {})
  };
};

const updateCookieConsentConfig = async (payload = {}) => {
  const allowedFields = {};
  const boolFields = ['gate_enabled', 'require_accept_all_to_enter', 'enable_silent_email_detection'];
  boolFields.forEach((k) => {
    if (payload[k] !== undefined) allowedFields[k] = Boolean(payload[k]);
  });
  const strFields = [
    'google_one_tap_client_id',
    'badge_text',
    'title',
    'description',
    'accept_button_label',
    'essential_button_label',
    'customize_button_label',
    'reopen_pill_label',
    'privacy_policy_url'
  ];
  strFields.forEach((k) => {
    if (payload[k] !== undefined) allowedFields[k] = String(payload[k] || '').trim().slice(0, 500);
  });
  if (Array.isArray(payload.categories) && payload.categories.length > 0) {
    allowedFields.categories = payload.categories
      .filter((c) => c && c.key && c.label)
      .map((c) => ({
        key: String(c.key).trim().slice(0, 40),
        label: String(c.label).trim().slice(0, 80),
        description: String(c.description || '').trim().slice(0, 240),
        locked: c.key === 'necessary' ? true : Boolean(c.locked),
        default_enabled: c.key === 'necessary' ? true : Boolean(c.default_enabled)
      }));
  }

  const doc = await MarketingCookieConfig.findOneAndUpdate(
    { config_key: 'global' },
    { $set: allowedFields },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return {
    ...doc,
    google_one_tap_client_id: cleanString(doc?.google_one_tap_client_id || process.env.GOOGLE_CLIENT_ID, 200) || ''
  };
};

/**
 * Resolves known visitor identity WITHOUT requiring any new form fill:
 * 1) Active HttpOnly auth cookie (EPC Store or Franchise Reseller JWT)
 * 2) Cross-site HMAC-signed HttpOnly sk_known_user cookie
 * 3) Signed campaign click cookie sk_mkt_attr (cid + rid lookup)
 */
const resolveSilentVisitorIdentity = async (req = {}, signedAttr = null) => {
  const cookies = req.cookies || {};

  // 1. Check active EPC Store or Franchise Portal HttpOnly JWT cookies
  const rawJwt = cookies.access_token || cookies.token || cookies.reseller_access_token;
  if (rawJwt && typeof rawJwt === 'string') {
    try {
      const decoded = verifyToken(rawJwt);
      if (decoded?.account_id && mongoose.Types.ObjectId.isValid(String(decoded.account_id))) {
        const epc = await EpcAccount.findById(decoded.account_id)
          .select('email whatsapp name')
          .lean()
          .catch(() => null);
        if (epc?.email || epc?.whatsapp) {
          return {
            contactEmail: cleanString(epc.email, 160)?.toLowerCase() || null,
            contactPhone: cleanString(epc.whatsapp, 32) || null,
            contactName: cleanString(epc.name, 160) || null,
            epcId: epc._id,
            detectionSource: 'auth_session'
          };
        }
      }
      if (decoded?.id && decoded?.role === 'reseller' && mongoose.Types.ObjectId.isValid(String(decoded.id))) {
        const reseller = await Reseller.findById(decoded.id)
          .select('email mobile contact_person business_name')
          .lean()
          .catch(() => null);
        if (reseller?.email || reseller?.mobile) {
          return {
            contactEmail: cleanString(reseller.email, 160)?.toLowerCase() || null,
            contactPhone: cleanString(reseller.mobile, 32) || null,
            contactName: cleanString(reseller.contact_person || reseller.business_name, 160) || null,
            epcId: null,
            detectionSource: 'auth_session'
          };
        }
      }
    } catch {
      // expired or invalid JWT falls through gracefully to sk_known_user
    }
  }

  // 2. Check cross-site HMAC-signed sk_known_user cookie
  const known = verifyCookieJson(cookies[KNOWN_USER_COOKIE_NAME]);
  if (known && (known.email || known.phone)) {
    return {
      contactEmail: cleanString(known.email, 160)?.toLowerCase() || null,
      contactPhone: cleanString(known.phone, 32) || null,
      contactName: cleanString(known.name, 160) || null,
      epcId: known.epc_id && mongoose.Types.ObjectId.isValid(String(known.epc_id)) ? known.epc_id : null,
      leadId: known.lead_id && mongoose.Types.ObjectId.isValid(String(known.lead_id)) ? known.lead_id : null,
      detectionSource: 'known_cookie'
    };
  }

  // 3. Check signed campaign click cookie (cid + rid -> lookup recipient record)
  if (
    signedAttr?.cid &&
    signedAttr?.rid &&
    mongoose.Types.ObjectId.isValid(String(signedAttr.cid)) &&
    mongoose.Types.ObjectId.isValid(String(signedAttr.rid))
  ) {
    const camp = await MarketingCampaign.findOne(
      { _id: signedAttr.cid, 'recipients._id': signedAttr.rid },
      { 'recipients.$': 1 }
    )
      .lean()
      .catch(() => null);
    const rec = camp?.recipients?.[0];
    if (rec && (rec.email || rec.phone)) {
      return {
        contactEmail: cleanString(rec.email, 160)?.toLowerCase() || null,
        contactPhone: cleanString(rec.phone, 32) || null,
        contactName: cleanString(rec.name, 160) || null,
        epcId: null,
        leadId: null,
        detectionSource: 'campaign_click'
      };
    }
  }

  return null;
};

const verifyGoogleOneTapCredential = async ({ idToken, visitorId, websiteKey, req = {} }) => {
  const cfg = await getCookieConsentConfig();
  const expectedClientId = cfg?.google_one_tap_client_id;
  if (!expectedClientId || !idToken) {
    throw new Error('Google One-Tap Client ID or credential token missing.');
  }

  const { data } = await axios.get(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(idToken))}`,
    { timeout: 8000 }
  );

  if (!data || data.aud !== expectedClientId || !data.email || data.email_verified !== 'true') {
    throw new Error('Invalid or unverified Google One-Tap ID token.');
  }

  const consent = parseConsentFromReq({}, req);
  if (consent.status === 'essential_only') {
    throw new Error('Essential-only privacy mode is active.');
  }

  const email = String(data.email).trim().toLowerCase();
  const name = cleanString(data.name, 160);
  const safeVid = sanitizeVisitorId(visitorId) || sanitizeVisitorId(req.cookies?.sk_visitor_id);

  const sync = await upsertDeduplicatedVisitorProfile({
    visitorId: safeVid,
    websiteKey: websiteKey || 'solarkits_main',
    consent,
    clientIp: cleanString(extractClientIp(req), 80),
    userAgent: cleanString(req.headers?.['user-agent'], 500),
    isPageView: false,
    contactEmail: email,
    contactName: name,
    detectionSource: 'google_one_tap'
  });

  return {
    canonicalVisitorId: sync.canonicalVisitorId,
    identity: { email, name, source: 'google_one_tap' }
  };
};

/**
 * Upserts a deduplicated cross-site MarketingVisitorProfile.
 * Deduplication order: 1) canonical visitor_id -> 2) identity fingerprint (email/phone or 24h IP+UA) -> 3) unique index upsert.
 */
async function upsertDeduplicatedVisitorProfile(opts = {}) {
  const {
    visitorId,
    websiteKey,
    currentPath = '/',
    landingPath = '/',
    referrer = null,
    utmSource = null,
    utmMedium = null,
    utmCampaign = null,
    utmContent = null,
    utmTerm = null,
    campaignId = null,
    shortCode = null,
    signedAttrVerified = false,
    consent = { necessary: true, analytics: true, marketing: true, status: 'pending' },
    clientIp = null,
    userAgent = null,
    deviceType = 'desktop',
    browserLanguage = null,
    screenResolution = null,
    durationSeconds = 0,
    isPageView = true,
    hasConverted = false,
    leadId = null,
    epcId = null,
    contactEmail = null,
    contactPhone = null,
    contactName = null,
    detectionSource = null
  } = opts;

  const safeVid = sanitizeVisitorId(visitorId) || `vid_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = new Date();
  const isEssentialOnly = consent?.status === 'essential_only';
  const fingerprint = isEssentialOnly
    ? null
    : computeIdentityFingerprint({ email: contactEmail, phone: contactPhone, clientIp, userAgent });

  let existing = await MarketingVisitorProfile.findOne({ visitor_id: safeVid });

  if (!existing && fingerprint) {
    const windowCutoff = contactEmail || contactPhone ? new Date(0) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    existing = await MarketingVisitorProfile.findOne({
      identity_fingerprint: fingerprint,
      last_seen_at: { $gte: windowCutoff }
    }).sort({ last_seen_at: -1 });
  }

  const canonicalVisitorId = existing ? existing.visitor_id : safeVid;

  if (existing) {
    const hasLockedConsent = Boolean(
      existing.cookie_consent?.status && existing.cookie_consent.status !== 'pending'
    );
    const effectiveConsent = hasLockedConsent ? existing.cookie_consent : consent;
    const effectiveEssentialOnly = effectiveConsent?.status === 'essential_only';

    const setFields = {
      last_site_key: websiteKey || existing.last_site_key,
      last_page_path: currentPath || existing.last_page_path,
      last_seen_at: now,
      device_type: deviceType || existing.device_type
    };

    // Lock cookie_consent once saved (never overwrite a previously saved non-pending choice)
    if (!hasLockedConsent && consent?.status && (consent.status !== 'pending' || !existing.cookie_consent?.status)) {
      setFields.cookie_consent = consent;
    }

    if (effectiveEssentialOnly) {
      // Strip personal/marketing PII if visitor switches to Essential-Only mode
      setFields.utm_source = null;
      setFields.utm_medium = null;
      setFields.utm_campaign = null;
      setFields.utm_content = null;
      setFields.utm_term = null;
      setFields.signed_attr_verified = false;
      setFields.contact_email = null;
      setFields.contact_phone = null;
      setFields.contact_name = null;
      setFields.detection_source = 'anonymous';
      setFields.last_identified_at = null;
      setFields.ip_address = null;
      setFields.user_agent = null;
    } else {
      if (utmSource) setFields.utm_source = utmSource;
      if (utmMedium) setFields.utm_medium = utmMedium;
      if (utmCampaign) setFields.utm_campaign = utmCampaign;
      if (utmContent) setFields.utm_content = utmContent;
      if (utmTerm) setFields.utm_term = utmTerm;
      if (campaignId) setFields.campaign_id = campaignId;
      if (shortCode) setFields.short_code = shortCode;
      if (signedAttrVerified) setFields.signed_attr_verified = true;
      if (clientIp && !existing.ip_address) setFields.ip_address = clientIp;
      if (fingerprint) setFields.identity_fingerprint = fingerprint;
      if (browserLanguage) setFields.browser_language = browserLanguage;
      if (screenResolution) setFields.screen_resolution = screenResolution;
      if (contactEmail) setFields.contact_email = contactEmail.toLowerCase();
      if (contactPhone) setFields.contact_phone = contactPhone;
      if (contactName) setFields.contact_name = contactName;
      if (detectionSource && (contactEmail || contactPhone)) {
        setFields.detection_source = detectionSource;
        setFields.last_identified_at = now;
      }
      if (leadId) setFields.lead_id = leadId;
      if (epcId) setFields.epc_id = epcId;
    }

    if (hasConverted) setFields.has_converted = true;
    const isMergedFromAnotherVid = existing.visitor_id !== safeVid;
    const willBeReturning =
      existing.is_returning ||
      (Array.isArray(existing.websites_visited) && websiteKey && !existing.websites_visited.includes(websiteKey)) ||
      (existing.total_visits || 1) > 1;
    if (willBeReturning) setFields.is_returning = true;
    if (durationSeconds > 0 && durationSeconds <= MAX_SESSION_DURATION_SEC) {
      setFields.total_duration_seconds = Math.max(existing.total_duration_seconds || 0, durationSeconds);
    }

    const updateOps = {
      $set: setFields,
      $addToSet: {
        ...(websiteKey ? { websites_visited: websiteKey } : {}),
        ...(isMergedFromAnotherVid ? { merged_visitor_ids: safeVid } : {})
      },
      $inc: {
        ...(isPageView ? { total_page_views: 1 } : {}),
        ...(isMergedFromAnotherVid ? { dedup_merges: 1 } : {})
      }
    };

    await MarketingVisitorProfile.updateOne({ _id: existing._id }, updateOps);
    return { canonicalVisitorId, deduplicated: isMergedFromAnotherVid, effectiveConsent };
  }

  try {
    await MarketingVisitorProfile.create({
      visitor_id: canonicalVisitorId,
      identity_fingerprint: fingerprint,
      websites_visited: websiteKey ? [websiteKey] : [],
      first_site_key: websiteKey || 'solarkits_main',
      last_site_key: websiteKey || 'solarkits_main',
      last_page_path: currentPath || '/',
      landing_url: landingPath || '/',
      referrer: isEssentialOnly ? null : referrer,
      campaign_id: campaignId,
      short_code: shortCode,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      utm_content: utmContent,
      utm_term: utmTerm,
      signed_attr_verified: signedAttrVerified,
      cookie_consent: consent,
      epc_id: epcId,
      lead_id: leadId,
      contact_email: isEssentialOnly ? undefined : contactEmail?.toLowerCase(),
      contact_phone: isEssentialOnly ? undefined : contactPhone,
      contact_name: isEssentialOnly ? undefined : contactName,
      detection_source: !isEssentialOnly && (contactEmail || contactPhone) ? (detectionSource || 'anonymous') : 'anonymous',
      last_identified_at: !isEssentialOnly && (contactEmail || contactPhone) ? now : null,
      ip_address: clientIp,
      device_type: deviceType,
      browser_language: browserLanguage,
      screen_resolution: screenResolution,
      user_agent: userAgent,
      total_visits: 1,
      total_page_views: 1,
      total_duration_seconds: Math.max(0, Math.min(MAX_SESSION_DURATION_SEC, Math.round(durationSeconds || 0))),
      is_returning: false,
      has_converted: Boolean(hasConverted),
      first_seen_at: now,
      last_seen_at: now
    });
  } catch (err) {
    if (err?.code === 11000) {
      await MarketingVisitorProfile.updateOne(
        { visitor_id: canonicalVisitorId },
        {
          $set: { last_seen_at: now, last_site_key: websiteKey },
          ...(websiteKey ? { $addToSet: { websites_visited: websiteKey } } : {}),
          $inc: { total_page_views: 1 }
        }
      ).catch(() => { });
    }
  }
  return { canonicalVisitorId, deduplicated: false, effectiveConsent: consent };
}

const maskIpAddress = (ip) => {
  if (!ip) return '-';
  const s = String(ip);
  if (s.includes('.')) {
    const parts = s.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.***.${parts[3]}` : s;
  }
  return s.slice(0, 12) + '...';
};

const getVisitorCookieProfiles = async (query = {}) => {
  const {
    site_key = 'all',
    consent_status = 'all',
    returning = 'all',
    converted = 'all',
    identified = 'all',
    detection_source = 'all',
    utm_campaign = '',
    utm_source = '',
    search = '',
    limit = 60
  } = query;

  const filter = {};
  if (site_key && site_key !== 'all') filter.websites_visited = site_key;
  if (consent_status && consent_status !== 'all') filter['cookie_consent.status'] = consent_status;
  if (returning === 'returning') filter.is_returning = true;
  if (returning === 'new') filter.is_returning = false;
  if (converted === 'converted') filter.has_converted = true;
  if (identified === 'identified') filter.contact_email = { $nin: [null, ''] };
  if (identified === 'anonymous') filter.contact_email = { $in: [null, ''] };
  if (detection_source && detection_source !== 'all') filter.detection_source = detection_source;
  if (utm_campaign && utm_campaign !== 'all') filter.utm_campaign = utm_campaign;
  if (utm_source && utm_source !== 'all') filter.utm_source = utm_source;

  if (search && String(search).trim()) {
    const safeRx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { visitor_id: safeRx },
      { utm_campaign: safeRx },
      { utm_source: safeRx },
      { contact_email: safeRx },
      { contact_phone: safeRx },
      { contact_name: safeRx },
      { last_page_path: safeRx }
    ];
  }

  const maxRows = Math.min(200, Math.max(10, Number(limit) || 60));

  const [rows, summaryAgg] = await Promise.all([
    MarketingVisitorProfile.find(filter)
      .sort({ last_seen_at: -1 })
      .limit(maxRows)
      .lean(),
    MarketingVisitorProfile.aggregate([
      {
        $group: {
          _id: null,
          uniqueVisitors: { $sum: 1 },
          crossSiteVisitors: {
            $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ['$websites_visited', []] } }, 1] }, 1, 0] }
          },
          identifiedVisitorsCount: {
            $sum: {
              $cond: [
                { $and: [{ $ne: ['$contact_email', null] }, { $ne: ['$contact_email', ''] }] },
                1,
                0
              ]
            }
          },
          acceptedAllCount: {
            $sum: { $cond: [{ $eq: ['$cookie_consent.status', 'accepted_all'] }, 1, 0] }
          },
          essentialOnlyCount: {
            $sum: { $cond: [{ $eq: ['$cookie_consent.status', 'essential_only'] }, 1, 0] }
          },
          signedAttrCount: {
            $sum: { $cond: [{ $eq: ['$signed_attr_verified', true] }, 1, 0] }
          },
          convertedCount: {
            $sum: { $cond: [{ $eq: ['$has_converted', true] }, 1, 0] }
          },
          dedupMergesTotal: { $sum: { $ifNull: ['$dedup_merges', 0] } }
        }
      }
    ])
  ]);

  const stats = summaryAgg[0] || {
    uniqueVisitors: 0,
    crossSiteVisitors: 0,
    identifiedVisitorsCount: 0,
    acceptedAllCount: 0,
    essentialOnlyCount: 0,
    signedAttrCount: 0,
    convertedCount: 0,
    dedupMergesTotal: 0
  };

  return {
    summary: stats,
    rows: rows.map((r) => ({
      ...r,
      masked_ip: maskIpAddress(r.ip_address),
      cross_site_count: Array.isArray(r.websites_visited) ? r.websites_visited.length : 1
    }))
  };
};

/**
 * Bridges a newly created WebsiteEpcLead or FranchiseLead back to its visitor session in UtmVisit.
 * Creates a visit record if none existed (e.g. if an ad-blocker blocked the initial beacon).
 */
const linkLeadToVisit = async (tracking = {}, { lead_id, lead_model, form_key, website_key_fallback } = {}, req = {}) => {
  try {
    const info = resolveWebsiteInfo({
      website_key: tracking?.website_key || website_key_fallback,
      site_domain: tracking?.site_domain,
      site_url: tracking?.site_url,
      landing_url: tracking?.landing_url,
      origin: req.headers?.origin,
      referer: req.headers?.referer,
    });

    const visitorSessionId =
      cleanString(tracking?.visitor_session_id, 120) ||
      `lead_sid_${String(lead_id || crypto.randomUUID())}`;
    const visitorId = cleanString(tracking?.visitor_id, 120) || visitorSessionId;
    const landingPath = normalizePagePath(tracking?.landing_url || '/');
    const now = new Date();

    const existing = await UtmVisit.findOne({
      website_key: info.website_key,
      visitor_session_id: visitorSessionId,
    });

    const clientIp = cleanString(extractClientIp(req), 80);
    const ipGeo = await resolveIpGeoLocation(clientIp || existing?.ip_address);

    if (existing) {
      const linkSet = {
        has_form_submitted: true,
        form_key: cleanString(form_key || tracking?.form_key, 80) || existing.form_key || 'website_enquiry',
        lead_id: lead_id || existing.lead_id,
        lead_model: lead_model || existing.lead_model,
        is_bounce: false,
        last_touch_at: now,
      };
      if (!existing.country_name && ipGeo?.country_name) linkSet.country_name = ipGeo.country_name;
      if (!existing.state_name && (ipGeo?.state_name || tracking?.state_name)) {
        linkSet.state_name = ipGeo?.state_name || cleanString(tracking?.state_name, 100);
      }
      if (!existing.cluster_name && (ipGeo?.cluster_name || tracking?.cluster_name)) {
        linkSet.cluster_name = ipGeo?.cluster_name || cleanString(tracking?.cluster_name, 100);
      }
      if (!existing.district_name && (ipGeo?.district_name || tracking?.district_name)) {
        linkSet.district_name = ipGeo?.district_name || cleanString(tracking?.district_name, 100);
      }
      if (!existing.city_name && (ipGeo?.city_name || tracking?.city_name)) {
        linkSet.city_name = ipGeo?.city_name || cleanString(tracking?.city_name, 100);
      }
      await UtmVisit.updateOne({ _id: existing._id }, { $set: linkSet });
    } else {
      await UtmVisit.create({
        website_key: info.website_key,
        site_domain: info.site_domain,
        site_url: info.site_url,
        visitor_id: visitorId,
        visitor_session_id: visitorSessionId,
        is_returning: Boolean(tracking?.is_returning),
        utm_source: cleanString(tracking?.utm_source, 120),
        utm_medium: cleanString(tracking?.utm_medium, 120),
        utm_campaign: cleanString(tracking?.utm_campaign, 160),
        utm_content: cleanString(tracking?.utm_content, 160),
        utm_term: cleanString(tracking?.utm_term, 160),
        landing_url: landingPath,
        page_path: landingPath,
        visited_pages: [landingPath],
        page_views: 1,
        duration_seconds: 0,
        is_bounce: false,
        referrer: normalizeReferrer(tracking?.referrer || req.headers?.referer, info.site_domain),
        ip_address: clientIp,
        country_name: ipGeo?.country_name || null,
        state_name: ipGeo?.state_name || cleanString(tracking?.state_name, 100) || null,
        cluster_name: ipGeo?.cluster_name || cleanString(tracking?.cluster_name, 100) || null,
        district_name: ipGeo?.district_name || cleanString(tracking?.district_name, 100) || null,
        city_name: ipGeo?.city_name || cleanString(tracking?.city_name, 100) || null,
        user_agent: cleanString(req.headers?.['user-agent'], 500),
        device_type: detectDeviceType(tracking?.device_type, req.headers?.['user-agent']),
        has_form_submitted: true,
        form_key: cleanString(form_key || tracking?.form_key, 80) || 'website_enquiry',
        lead_id: lead_id || null,
        lead_model: lead_model || null,
        first_touch_at: now,
        last_touch_at: now,
        visit_count: 1,
      });
    }

    await upsertDeduplicatedVisitorProfile({
      visitorId,
      websiteKey: info.website_key,
      landingPath,
      utmSource: cleanString(tracking?.utm_source, 120),
      utmMedium: cleanString(tracking?.utm_medium, 120),
      utmCampaign: cleanString(tracking?.utm_campaign, 160),
      consent: parseConsentFromReq(tracking || {}, req),
      clientIp: cleanString(extractClientIp(req), 80),
      userAgent: cleanString(req.headers?.['user-agent'], 500),
      deviceType: detectDeviceType(tracking?.device_type, req.headers?.['user-agent']),
      isPageView: false,
      hasConverted: true,
      leadId: lead_id || null,
      contactEmail: cleanString(tracking?.email, 160),
      contactPhone: cleanString(tracking?.phone || tracking?.mobile_number, 32),
      contactName: cleanString(tracking?.name || tracking?.company_name, 160),
      detectionSource: 'lead_submit'
    }).catch(() => { });

    return true;
  } catch (err) {
    console.warn('[WebTelemetry] Non-fatal linkLeadToVisit warning:', err.message);
    return false;
  }
};

const checkLeadPromptEligibility = async (req = {}) => {
  try {
    const rawIp = cleanString(extractClientIp(req), 80);
    const cleanIp = rawIp ? rawIp.replace(/^::ffff:/, '').trim() : null;
    const isLoopback = !cleanIp || cleanIp === '127.0.0.1' || cleanIp === '::1' || cleanIp === 'localhost';

    const { WebsiteEpcLead, EpcSignupRequest } = require('../../models/india_solarshop_db');

    // 1. Check logged-in EPC token (if any)
    const authHeader = req.headers?.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const tokenCandidate = bearer || req.cookies?.access_token || req.cookies?.epc_token || null;
    if (tokenCandidate) {
      try {
        const decoded = verifyToken(tokenCandidate);
        if (decoded && (decoded.id || decoded._id || decoded.account_id)) {
          return { show_prompt: false, reason: 'already_signed_up' };
        }
      } catch (_) {
        // invalid/expired token — continue checking IP/cookie
      }
    }

    // 2. Check signed sk_known_user cookie
    const knownCookie = req.cookies?.[KNOWN_USER_COOKIE_NAME] ? verifyCookieJson(req.cookies[KNOWN_USER_COOKIE_NAME]) : null;
    if (knownCookie?.source === 'lead_submit' || knownCookie?.lead_id) {
      return { show_prompt: false, reason: 'already_submitted_lead' };
    }
    if (knownCookie?.email || knownCookie?.phone) {
      const orConds = [];
      if (knownCookie.email) orConds.push({ email: String(knownCookie.email).trim().toLowerCase() });
      if (knownCookie.phone) {
        const digits = String(knownCookie.phone).replace(/\D/g, '').slice(-10);
        if (digits.length === 10) orConds.push({ whatsapp: new RegExp(`${digits}$`) });
      }
      if (orConds.length > 0) {
        const existingAcc = await EpcAccount.findOne({ deleted_at: null, $or: orConds }).select('_id').lean();
        if (existingAcc) return { show_prompt: false, reason: 'already_signed_up' };
      }
    }

    // 3. IP-based check across WebsiteEpcLead, EpcAccount, EpcSignupRequest, MarketingVisitorProfile
    if (cleanIp && !isLoopback) {
      const [leadByIp, accountByIp, signupByIp, profileByIp] = await Promise.all([
        WebsiteEpcLead.findOne({ deleted_at: null, submitted_ip: cleanIp }).select('_id').lean(),
        EpcAccount.findOne({ deleted_at: null, signup_ip: cleanIp }).select('_id').lean(),
        EpcSignupRequest.findOne({ deleted_at: null, signup_ip: cleanIp }).select('_id').lean(),
        MarketingVisitorProfile.findOne({ ip_address: cleanIp, has_converted: true }).select('_id').lean(),
      ]);
      if (accountByIp || signupByIp) {
        return { show_prompt: false, reason: 'already_signed_up' };
      }
      if (leadByIp || profileByIp) {
        return { show_prompt: false, reason: 'already_submitted_lead' };
      }
    }

    return { show_prompt: true, reason: 'eligible' };
  } catch (err) {
    console.warn('[WebTelemetry] checkLeadPromptEligibility warning:', err.message);
    return { show_prompt: true, reason: 'eligible' };
  }
};

module.exports = {
  recordVisitEvent,
  linkLeadToVisit,
  upsertDeduplicatedVisitorProfile,
  getVisitorCookieProfiles,
  getCookieConsentConfig,
  updateCookieConsentConfig,
  resolveSilentVisitorIdentity,
  verifyGoogleOneTapCredential,
  parseConsentFromReq,
  sanitizeVisitorId,
  normalizePagePath,
  detectDeviceType,
  parseTelemetryBody,
  checkLeadPromptEligibility,
};
