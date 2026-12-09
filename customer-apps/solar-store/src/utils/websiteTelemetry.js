/**
 * websiteTelemetry.js — SolarKits Store (https://store.solarkits.in/)
 * Tracks visitor sessions, SPA page views, engagement heartbeats, cross-site cookies, UTM attribution, and form conversions.
 */
import {
  getCookieConsent,
  getOrCreateSharedVisitorId,
  syncCanonicalVisitorId,
  mergeCrossSiteUtm
} from './cookieManager';

const SITE_CONFIG = {
  website_key: 'solar_store',
  site_domain: 'store.solarkits.in',
  site_url: 'https://store.solarkits.in/',
};

const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 20000;
const STORAGE_KEYS = {
  visitorId: 'sk_tel_vid_store',
  sessionId: 'sk_tel_sid_store',
  sessionStart: 'sk_tel_start_store',
  lastActive: 'sk_tel_active_store',
  landingUrl: 'sk_tel_landing_store',
  referrer: 'sk_tel_ref_store',
  utm: 'sk_tel_utm_store',
  isReturning: 'sk_tel_ret_store',
  pageViews: 'sk_tel_pv_store',
};

let lastTrackedPath = '';
let lastTrackedAt = 0;

const generateId = (prefix) => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

const safeGet = (storage, key) => {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

const safeSet = (storage, key, val) => {
  try {
    storage.setItem(key, val);
  } catch {
    // Ignore storage quota/privacy-mode errors
  }
};

const resolveTelemetryUrl = () => {
  const envUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL;
  let base = envUrl;
  if (!base && typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.')) {
      base = 'http://localhost:5000/api';
    } else if (host.endsWith('solarkits.in')) {
      base = 'https://api.solarkits.in/api';
    } else {
      base = '/api';
    }
  }
  const clean = String(base || 'http://localhost:5000/api').replace(/\/+$/, '');
  if (clean.endsWith('/api')) return `${clean}/india/v1/telemetry/visit`;
  if (clean.endsWith('/admin-api')) return `${clean}/telemetry/visit`;
  return `${clean}/api/india/v1/telemetry/visit`;
};

const detectDeviceType = () => {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (/(ipad|tablet)|(android(?!.*mobi))/i.test(ua)) return 'tablet';
  if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
};

const extractUtmFromSearch = (search = '') => {
  const params = new URLSearchParams(search || '');
  const utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => {
    const v = params.get(k);
    if (v) utm[k] = v.trim();
  });
  return utm;
};

const ensureSessionState = () => {
  if (typeof window === 'undefined') {
    return { visitor_id: 'ssr', visitor_session_id: 'ssr', is_returning: false, landing_url: '/', utm: {}, referrer: null, duration_seconds: 0, page_views: 1 };
  }

  const now = Date.now();
  const { visitorId, hadPrior: hadPriorVisitorId } = getOrCreateSharedVisitorId(STORAGE_KEYS.visitorId, generateId);

  const lastActive = Number(safeGet(window.sessionStorage, STORAGE_KEYS.lastActive) || 0);
  let sessionId = safeGet(window.sessionStorage, STORAGE_KEYS.sessionId);
  const isExpired = !sessionId || (lastActive > 0 && now - lastActive > SESSION_TIMEOUT_MS);

  if (isExpired) {
    sessionId = generateId('sid');
    safeSet(window.sessionStorage, STORAGE_KEYS.sessionId, sessionId);
    safeSet(window.sessionStorage, STORAGE_KEYS.sessionStart, String(now));
    safeSet(window.sessionStorage, STORAGE_KEYS.landingUrl, window.location.pathname || '/');
    safeSet(window.sessionStorage, STORAGE_KEYS.isReturning, hadPriorVisitorId ? '1' : '0');
    safeSet(window.sessionStorage, STORAGE_KEYS.pageViews, '0');
    if (document.referrer) {
      safeSet(window.sessionStorage, STORAGE_KEYS.referrer, document.referrer);
    }
  }

  safeSet(window.sessionStorage, STORAGE_KEYS.lastActive, String(now));

  const currentUtm = extractUtmFromSearch(window.location.search);
  const mergedUtm = mergeCrossSiteUtm(currentUtm, STORAGE_KEYS.utm);

  const startedAt = Number(safeGet(window.sessionStorage, STORAGE_KEYS.sessionStart) || now);
  const durationSeconds = Math.max(0, Math.round((now - startedAt) / 1000));
  const pageViews = Math.max(1, Number(safeGet(window.sessionStorage, STORAGE_KEYS.pageViews) || 1));

  return {
    visitor_id: visitorId,
    visitor_session_id: sessionId,
    is_returning: safeGet(window.sessionStorage, STORAGE_KEYS.isReturning) === '1',
    landing_url: safeGet(window.sessionStorage, STORAGE_KEYS.landingUrl) || window.location.pathname || '/',
    referrer: safeGet(window.sessionStorage, STORAGE_KEYS.referrer) || document.referrer || null,
    utm: mergedUtm,
    duration_seconds: durationSeconds,
    page_views: pageViews,
  };
};

const sendTelemetry = (payload, useBeacon = false) => {
  if (typeof window === 'undefined') return;
  const url = resolveTelemetryUrl();
  const body = JSON.stringify(payload);

  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(url, blob)) return;
    } catch {
      // Fallback to fetch keepalive
    }
  }

  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    credentials: 'include',
    keepalive: true,
    mode: 'cors',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => {
      if (json?.data?.canonical_visitor_id) {
        syncCanonicalVisitorId(json.data.canonical_visitor_id, STORAGE_KEYS.visitorId);
      }
    })
    .catch(() => {});
};

export const sendCookieConsentToBackend = (consent) => {
  if (typeof window === 'undefined') return;
  const url = resolveTelemetryUrl().replace(/\/visit$/, '/consent');
  const s = ensureSessionState();
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    mode: 'cors',
    body: JSON.stringify({
      website_key: SITE_CONFIG.website_key,
      visitor_id: s.visitor_id,
      current_path: window.location.pathname || '/',
      cookie_consent: consent
    })
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => {
      if (json?.data?.visitor_id) {
        syncCanonicalVisitorId(json.data.visitor_id, STORAGE_KEYS.visitorId);
      }
    })
    .catch(() => {});
};

let cachedCookieCfg = null;
export const fetchCookieConsentConfig = async () => {
  if (cachedCookieCfg) return cachedCookieCfg;
  if (typeof window === 'undefined') return null;
  const url = resolveTelemetryUrl().replace(/\/visit$/, '/cookie-config');
  try {
    const res = await fetch(url, { method: 'GET', credentials: 'include', mode: 'cors' });
    const json = await res.json();
    if (json?.success && json?.data) {
      cachedCookieCfg = json.data;
      return cachedCookieCfg;
    }
  } catch {
    // non-fatal
  }
  return null;
};

export const submitGoogleOneTapToken = async (credential) => {
  if (typeof window === 'undefined' || !credential) return null;
  const url = resolveTelemetryUrl().replace(/\/visit$/, '/google-one-tap');
  const s = ensureSessionState();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      mode: 'cors',
      body: JSON.stringify({
        credential,
        visitor_id: s.visitor_id,
        website_key: SITE_CONFIG.website_key
      })
    });
    const json = await res.json();
    if (json?.data?.visitor_id) {
      syncCanonicalVisitorId(json.data.visitor_id, STORAGE_KEYS.visitorId);
    }
    return json;
  } catch {
    return null;
  }
};

const getStoredLocationFallback = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem('persist:root');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const slice = parsed?.slice ? JSON.parse(parsed.slice) : null;
    return {
      state_name: slice?.selectedState?.name || null,
      district_name: slice?.selectedDistrict?.name || null,
    };
  } catch {
    return {};
  }
};

const buildBasePayload = (eventType, pathOverride = null) => {
  const s = ensureSessionState();
  const consent = getCookieConsent();
  const loc = getStoredLocationFallback();
  const currentPath = pathOverride || (typeof window !== 'undefined' ? window.location.pathname : '/');
  return {
    ...SITE_CONFIG,
    event_type: eventType,
    visitor_id: s.visitor_id,
    visitor_session_id: s.visitor_session_id,
    is_returning: s.is_returning,
    landing_url: s.landing_url,
    current_path: currentPath,
    referrer: s.referrer,
    duration_seconds: s.duration_seconds,
    page_views: s.page_views,
    cookie_consent: consent,
    state_name: loc.state_name || undefined,
    district_name: loc.district_name || undefined,
    device_type: detectDeviceType(),
    browser_language: typeof navigator !== 'undefined' ? navigator.language : null,
    screen_resolution:
      typeof window !== 'undefined' && window.screen ? `${window.screen.width}x${window.screen.height}` : null,
    ...s.utm,
  };
};

const extractSearchFromPath = (pathWithSearch = '') => {
  try {
    const raw = String(pathWithSearch || (typeof window !== 'undefined' ? window.location.search : ''));
    const qPart = raw.includes('?') ? raw.split('?')[1] : (typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : '');
    if (!qPart) return undefined;
    const qs = new URLSearchParams(qPart);
    for (const k of ['q', 'search', 'keyword', 'query', 's', 'term']) {
      const val = qs.get(k)?.trim();
      if (val) return val.slice(0, 160);
    }
  } catch (_) {}
  return undefined;
};

export const trackPageView = (pathWithSearch = '/') => {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const cleanPath = String(pathWithSearch || '/').split('?')[0] || '/';
  const searchQuery = extractSearchFromPath(pathWithSearch);
  if (lastTrackedPath === cleanPath && !searchQuery && now - lastTrackedAt < 1500) {
    return;
  }
  lastTrackedPath = cleanPath;
  lastTrackedAt = now;

  ensureSessionState();
  const prevCount = Number(safeGet(window.sessionStorage, STORAGE_KEYS.pageViews) || 0);
  safeSet(window.sessionStorage, STORAGE_KEYS.pageViews, String(prevCount + 1));

  sendTelemetry({
    ...buildBasePayload('page_view', cleanPath),
    ...(searchQuery ? { search_query: searchQuery } : {}),
  });
};

export const trackSiteSearch = (query) => {
  if (typeof window === 'undefined') return;
  const cleanQuery = String(query || '').trim().slice(0, 160);
  if (!cleanQuery) return;
  ensureSessionState();
  sendTelemetry({
    ...buildBasePayload('site_search'),
    search_query: cleanQuery,
  });
};

export const trackEngagementHeartbeat = (useBeacon = false) => {
  if (typeof window === 'undefined') return;
  sendTelemetry(buildBasePayload(useBeacon ? 'page_exit' : 'heartbeat'), useBeacon);
};

export const getTelemetryContext = (formKey = null) => {
  const s = ensureSessionState();
  return {
    ...SITE_CONFIG,
    visitor_id: s.visitor_id,
    visitor_session_id: s.visitor_session_id,
    is_returning: s.is_returning,
    landing_url: s.landing_url,
    referrer: s.referrer,
    device_type: detectDeviceType(),
    form_key: formKey || undefined,
    ...s.utm,
  };
};

export const trackFormSubmission = (formKey) => {
  if (typeof window === 'undefined') return;
  sendTelemetry({
    ...buildBasePayload('form_submit'),
    form_key: formKey || 'store_enquiry',
  });
};

export { HEARTBEAT_INTERVAL_MS };
