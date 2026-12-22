import { getCookieConsent } from './cookieManager';

// GA4 only runs on the live SolarKits sites, never on localhost or staging.
const PRODUCTION_HOST = /(^|\.)solarkits\.in$/i;

// Personal data must never reach Google Analytics.
const BLOCKED_KEYS = /(name$|^name|email|phone|mobile|whatsapp|address|gst|pan|aadhaar|otp|password|token)/i;
const ITEM_KEYS = ['item_id', 'item_name', 'item_category', 'price', 'quantity'];

export function isProductionHost() {
  if (typeof window === 'undefined') return false;
  return PRODUCTION_HOST.test(window.location.hostname || '');
}

function cleanItems(items) {
  if (!Array.isArray(items)) return undefined;
  return items.slice(0, 20).map((item) => {
    const out = {};
    ITEM_KEYS.forEach((k) => {
      if (item && item[k] !== undefined && item[k] !== null && item[k] !== '') out[k] = item[k];
    });
    return out;
  });
}

function cleanParams(params = {}) {
  const out = {};
  Object.keys(params).forEach((key) => {
    const value = params[key];
    if (value === undefined || value === null || value === '') return;
    if (key === 'items') {
      const items = cleanItems(value);
      if (items) out.items = items;
      return;
    }
    // form_key is a form name like "franchise_apply", not a person's name, so it is allowed.
    if (key !== 'form_key' && BLOCKED_KEYS.test(key)) return;
    out[key] = value;
  });
  return out;
}

/**
 * Sends a GA4 event only when all three are true:
 * 1. the site is running on solarkits.in or a subdomain
 * 2. the visitor accepted analytics cookies
 * 3. the GA4 tag has loaded
 * Returns true when the event was sent.
 */
export function trackEvent(name, params = {}) {
  try {
    if (!name || !isProductionHost()) return false;
    const consent = getCookieConsent();
    if (!consent.hasSaved || !consent.analytics) return false;
    if (typeof window.gtag !== 'function') return false;
    window.gtag('event', name, cleanParams(params));
    return true;
  } catch {
    return false;
  }
}
