import axios from 'axios';

const responseCache = new Map();
const inFlightRequests = new Map();

const getTokenUserScope = () => {
  try {
    const raw = localStorage.getItem('login');
    if (!raw) return 'anon';
    const parsed = JSON.parse(raw);
    const token = parsed?.token || (typeof parsed === 'string' ? parsed : '');
    const parts = token.replace(/^Bearer\s+/i, '').split('.');
    if (parts.length !== 3) return 'anon';
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload?.user?.id || payload?.account_id || 'anon';
  } catch {
    return 'anon';
  }
};

const buildKey = (url, params, client) => {
  const scope = getTokenUserScope();
  const baseUrl = client?.defaults?.baseURL || '';
  const paramStr = params ? JSON.stringify(params) : '';
  return `${scope}::${baseUrl}::${url}::${paramStr}`;
};

/**
 * Cached GET with in-flight deduplication through the shared axios instance.
 * Only use for reference/master endpoints (states, districts, clusters, plans, epc-types).
 */
export async function cachedGet(url, { params, ttlMs = 300000, force = false, client = axios, headers } = {}) {
  const key = buildKey(url, params, client);
  const now = Date.now();

  if (!force) {
    const hit = responseCache.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.data;
    }
    if (inFlightRequests.has(key)) {
      return inFlightRequests.get(key);
    }
  }

  const reqPromise = client
    .get(url, { ...(params ? { params } : {}), ...(headers ? { headers } : {}) })
    .then((res) => {
      responseCache.set(key, { data: res.data, expiresAt: Date.now() + ttlMs });
      return res.data;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, reqPromise);
  return reqPromise;
}

export function invalidateCachedGet(prefix = '') {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.includes(prefix)) {
      responseCache.delete(key);
    }
  }
}
