const crypto = require('crypto');

const KNOWN_USER_COOKIE_NAME = 'sk_known_user';

const getCookieHmacSecret = () =>
  process.env.MARKETING_ENCRYPTION_KEY ||
  process.env.JWT_SECRET ||
  process.env.JWT_ACCESS_SECRET ||
  `${process.env.MONGO_URI || 'solarkits'}::cookie-hmac-v1`;

/**
 * Determine if the incoming request is served over HTTPS (directly or behind Render/Cloudflare proxy).
 */
function isHttpsRequest(req = {}) {
  if (req.secure) return true;
  const proto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  const host = String(req.hostname || req.headers?.host || '').toLowerCase();
  if (host.includes('solarkits.in') || host.includes('onrender.com')) return true;
  return process.env.NODE_ENV === 'production';
}

/**
 * Compute parent cookie domain for cross-subdomain persistence (`*.solarkits.in`).
 * Returns undefined on `*.onrender.com` (Public Suffix List) and `localhost` so browsers accept host cookies.
 */
function resolveCookieDomain(req = {}) {
  const rawHost = String(req.hostname || req.headers?.host || '')
    .split(':')[0]
    .toLowerCase()
    .trim();

  if (rawHost === 'solarkits.in' || rawHost.endsWith('.solarkits.in')) {
    return '.solarkits.in';
  }
  return undefined;
}

/**
 * Standard cookie attributes for HttpOnly auth & cross-subdomain telemetry cookies.
 */
function buildCookieOptions(req, maxAgeMs = null, { httpOnly = true, crossSite = true } = {}) {
  const secure = isHttpsRequest(req);
  const domain = resolveCookieDomain(req);
  const sameSite = crossSite ? (secure ? 'none' : 'lax') : 'lax';

  const opts = {
    httpOnly: Boolean(httpOnly),
    secure: Boolean(secure),
    sameSite,
    path: '/',
    ...(domain ? { domain } : {})
  };

  if (typeof maxAgeMs === 'number' && maxAgeMs > 0) {
    opts.maxAge = maxAgeMs;
  }
  return opts;
}

function buildClearCookieOptions(req, opts = {}) {
  const { maxAge: _omit, ...rest } = buildCookieOptions(req, null, opts);
  return rest;
}

/**
 * Sign JSON payload using HMAC-SHA256 so attribution/session cookies cannot be tampered client-side.
 */
function signCookieJson(payloadObj) {
  const json = JSON.stringify(payloadObj || {});
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getCookieHmacSecret())
    .update(b64)
    .digest('hex')
    .slice(0, 32);
  return `${b64}.${sig}`;
}

function verifyCookieJson(rawCookieValue) {
  if (!rawCookieValue || typeof rawCookieValue !== 'string') return null;
  const dotIdx = rawCookieValue.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const b64 = rawCookieValue.slice(0, dotIdx);
  const sig = rawCookieValue.slice(dotIdx + 1);
  if (!b64 || !sig) return null;

  try {
    const expected = crypto
      .createHmac('sha256', getCookieHmacSecret())
      .update(b64)
      .digest('hex')
      .slice(0, 32);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(sig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Set an HttpOnly HMAC-signed identity cookie (sk_known_user) on .solarkits.in
 * so authenticated/lead visitors are automatically recognized across all 3 sites without forms.
 */
function setKnownUserCookie(req, res, identity = {}) {
  if (!res || typeof res.cookie !== 'function') return;
  const email = identity?.email ? String(identity.email).trim().toLowerCase() : '';
  const phone = identity?.phone ? String(identity.phone).trim() : '';
  if (!email && !phone) return;

  try {
    const rawConsent = req?.cookies?.sk_cookie_consent;
    if (rawConsent) {
      const parsed = typeof rawConsent === 'string' ? JSON.parse(decodeURIComponent(rawConsent)) : rawConsent;
      if (parsed && parsed.analytics === false && parsed.marketing === false) {
        return;
      }
    }
  } catch {
    // proceed if consent cookie malformed
  }

  const tokenPayload = {
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(identity?.name ? { name: String(identity.name).trim().slice(0, 120) } : {}),
    ...(identity?.epc_id ? { epc_id: String(identity.epc_id) } : {}),
    ...(identity?.lead_id ? { lead_id: String(identity.lead_id) } : {}),
    src: String(identity?.source || 'known_cookie').slice(0, 40),
    ts: Date.now()
  };

  res.cookie(
    KNOWN_USER_COOKIE_NAME,
    signCookieJson(tokenPayload),
    buildCookieOptions(req, 180 * 24 * 60 * 60 * 1000, { httpOnly: true, crossSite: true })
  );
}

function clearKnownUserCookie(req, res) {
  if (!res || typeof res.clearCookie !== 'function') return;
  res.clearCookie(
    KNOWN_USER_COOKIE_NAME,
    buildClearCookieOptions(req, { httpOnly: true, crossSite: true })
  );
}

module.exports = {
  KNOWN_USER_COOKIE_NAME,
  isHttpsRequest,
  resolveCookieDomain,
  buildCookieOptions,
  buildClearCookieOptions,
  signCookieJson,
  verifyCookieJson,
  setKnownUserCookie,
  clearKnownUserCookie
};
