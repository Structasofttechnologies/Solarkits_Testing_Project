/**
 * cookieManager.js — Shared cross-subdomain cookie utility for SolarKits sites:
 * Works across solarkits.in, store.solarkits.in, and franchise.solarkits.in via Domain=.solarkits.in.
 */

export const COOKIE_NAMES = {
  visitorId: 'sk_visitor_id',
  utm: 'sk_utm',
  consent: 'sk_cookie_consent'
};

export const VALID_VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{6,80}$/;

export function resolveParentCookieDomain() {
  if (typeof window === 'undefined') return '';
  const host = String(window.location.hostname || '').toLowerCase();
  if (host === 'solarkits.in' || host.endsWith('.solarkits.in')) {
    return '.solarkits.in';
  }
  return '';
}

export function getCookie(name) {
  if (typeof document === 'undefined' || !name) return null;
  const cookies = document.cookie ? document.cookie.split('; ') : [];
  for (const part of cookies) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setCrossSiteCookie(name, value, days = 180) {
  if (typeof document === 'undefined' || !name) return;
  const maxAge = Math.max(0, Math.round(Number(days) * 86400));
  const domain = resolveParentCookieDomain();
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const parts = [
    `${name}=${encodeURIComponent(String(value ?? ''))}`,
    'path=/',
    `max-age=${maxAge}`,
    'SameSite=Lax'
  ];
  if (domain) parts.push(`domain=${domain}`);
  if (isHttps) parts.push('Secure');
  document.cookie = parts.join('; ');
}

export function deleteCrossSiteCookie(name) {
  if (typeof document === 'undefined' || !name) return;
  const domain = resolveParentCookieDomain();
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
  if (domain) {
    document.cookie = `${name}=; path=/; domain=${domain}; max-age=0; SameSite=Lax`;
  }
}

export function getCookieConsent() {
  const defaultState = { necessary: true, analytics: false, marketing: false, status: 'pending', hasSaved: false, updated_at: null };
  if (typeof window === 'undefined') return defaultState;
  const rawCookie = getCookie(COOKIE_NAMES.consent);
  const rawStorage = (() => {
    try {
      return window.localStorage.getItem(COOKIE_NAMES.consent);
    } catch {
      return null;
    }
  })();
  const source = rawCookie || rawStorage;
  if (!source) return defaultState;
  try {
    const parsed = JSON.parse(source);
    if (!parsed || typeof parsed !== 'object') return defaultState;
    const status = parsed.status || 'accepted_all';
    const hasSaved = Boolean(status && status !== 'pending');
    return {
      necessary: true,
      analytics: hasSaved ? parsed.analytics === true : false,
      marketing: hasSaved ? parsed.marketing === true : false,
      status,
      hasSaved,
      updated_at: parsed.updated_at || null
    };
  } catch {
    return defaultState;
  }
}

export function saveCookieConsent({ analytics = false, marketing = false, forceSyncFromServer = false } = {}) {
  if (!forceSyncFromServer) {
    const existing = getCookieConsent();
    if (existing.hasSaved) {
      return existing;
    }
  }
  const status = analytics && marketing ? 'accepted_all' : !analytics && !marketing ? 'essential_only' : 'custom';
  const payload = {
    necessary: true,
    analytics: Boolean(analytics),
    marketing: Boolean(marketing),
    status,
    updated_at: new Date().toISOString()
  };
  setCrossSiteCookie(COOKIE_NAMES.consent, JSON.stringify(payload), 180);
  try {
    window.localStorage.setItem(COOKIE_NAMES.consent, JSON.stringify(payload));
  } catch {
    // ignore
  }
  if (status === 'essential_only') {
    deleteCrossSiteCookie(COOKIE_NAMES.utm);
  }
  if (!payload.analytics && typeof document !== 'undefined') {
    document.cookie.split(';').forEach((cookiePart) => {
      const cookieName = cookiePart.split('=')[0].trim();
      if (cookieName === '_ga' || cookieName.startsWith('_ga_')) {
        deleteCrossSiteCookie(cookieName);
      }
    });
  }
  if (typeof window !== 'undefined') {
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        analytics_storage: payload.analytics ? 'granted' : 'denied',
        ad_storage: payload.marketing ? 'granted' : 'denied',
        ad_user_data: payload.marketing ? 'granted' : 'denied',
        ad_personalization: payload.marketing ? 'granted' : 'denied',
      });
    }
    window.dispatchEvent(new CustomEvent('sk-cookie-consent-updated', { detail: payload }));
  }
  return { ...payload, hasSaved: true };
}

export function getOrCreateSharedVisitorId(localStorageKey, generatorFn) {
  const fromCookie = getCookie(COOKIE_NAMES.visitorId);
  if (fromCookie && VALID_VISITOR_ID_REGEX.test(fromCookie)) {
    try {
      window.localStorage.setItem(localStorageKey, fromCookie);
    } catch {
      // ignore
    }
    return { visitorId: fromCookie, hadPrior: true };
  }

  let fromStorage = null;
  try {
    fromStorage = window.localStorage.getItem(localStorageKey);
  } catch {
    fromStorage = null;
  }
  if (fromStorage && VALID_VISITOR_ID_REGEX.test(fromStorage)) {
    setCrossSiteCookie(COOKIE_NAMES.visitorId, fromStorage, 365);
    return { visitorId: fromStorage, hadPrior: true };
  }

  const fresh = generatorFn('vid');
  setCrossSiteCookie(COOKIE_NAMES.visitorId, fresh, 365);
  try {
    window.localStorage.setItem(localStorageKey, fresh);
  } catch {
    // ignore
  }
  return { visitorId: fresh, hadPrior: false };
}

export function syncCanonicalVisitorId(canonicalId, localStorageKey) {
  if (!canonicalId || !VALID_VISITOR_ID_REGEX.test(canonicalId)) return;
  const current = getCookie(COOKIE_NAMES.visitorId);
  if (current !== canonicalId) {
    setCrossSiteCookie(COOKIE_NAMES.visitorId, canonicalId, 365);
  }
  if (localStorageKey) {
    try {
      window.localStorage.setItem(localStorageKey, canonicalId);
    } catch {
      // ignore
    }
  }
}

export function mergeCrossSiteUtm(urlUtm = {}, sessionUtmKey) {
  const consent = getCookieConsent();
  if (consent.hasSaved && !consent.marketing) {
    return {};
  }
  let cookieUtm = {};
  const rawCookieUtm = getCookie(COOKIE_NAMES.utm);
  if (rawCookieUtm) {
    try {
      cookieUtm = JSON.parse(rawCookieUtm) || {};
    } catch {
      cookieUtm = {};
    }
  }

  let sessionUtm = {};
  try {
    sessionUtm = JSON.parse(window.sessionStorage.getItem(sessionUtmKey) || '{}') || {};
  } catch {
    sessionUtm = {};
  }

  const merged = { ...cookieUtm, ...sessionUtm, ...urlUtm };
  if (Object.keys(urlUtm).length > 0 || (Object.keys(merged).length > 0 && !rawCookieUtm)) {
    setCrossSiteCookie(COOKIE_NAMES.utm, JSON.stringify(merged), 30);
    try {
      window.sessionStorage.setItem(sessionUtmKey, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }
  return merged;
}
