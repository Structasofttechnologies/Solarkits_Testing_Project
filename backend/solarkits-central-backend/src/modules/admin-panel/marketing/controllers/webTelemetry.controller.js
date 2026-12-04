const crypto = require('crypto');
const webTelemetryService = require('../services/webTelemetry.service');
const {
  buildCookieOptions,
  buildClearCookieOptions,
  setKnownUserCookie,
  clearKnownUserCookie
} = require('../../../../utils/cookieConfig.util');

/**
 * POST /api/india/v1/telemetry/visit (and aliases)
 * Public fire-and-forget endpoint to capture website pageviews, heartbeats, exits, and form submissions.
 */
exports.track_website_visit = async (req, res) => {
  try {
    const result = await webTelemetryService.recordVisitEvent(req.body, req);
    if (result?.canonical_visitor_id && result?.consent_status !== 'essential_only') {
      res.cookie(
        'sk_visitor_id',
        result.canonical_visitor_id,
        buildCookieOptions(req, 365 * 24 * 60 * 60 * 1000, { httpOnly: false, crossSite: true })
      );
    }
    if (result?.knownCookieSyncPayload && result?.consent_status !== 'essential_only') {
      setKnownUserCookie(req, res, result.knownCookieSyncPayload);
    }
    const { knownCookieSyncPayload: _omitSync, ...publicResult } = result || {};
    return res.status(200).json({
      success: true,
      data: publicResult,
    });
  } catch (error) {
    // Non-critical telemetry must not disrupt customer storefront browsing
    console.warn('[WebTelemetry] track_website_visit warning:', error.message);
    return res.status(200).json({
      success: true,
      data: { recorded: false },
    });
  }
};

/**
 * GET /api/india/v1/telemetry/cookie-config
 * Returns dynamic Cookie Gate & Silent Detection policy stored in MongoDB (`marketing_cookie_configs`).
 */
exports.get_cookie_config = async (req, res) => {
  try {
    const config = await webTelemetryService.getCookieConsentConfig(req);
    return res.status(200).json({ success: true, data: config });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /api/india/v1/telemetry/consent
 * Persists cookie consent choice once on .solarkits.in & locks it in MarketingVisitorProfile in MongoDB.
 */
exports.save_cookie_consent = async (req, res) => {
  try {
    const consent = webTelemetryService.parseConsentFromReq(req.body, req);
    const visitorId =
      webTelemetryService.sanitizeVisitorId(req.body?.visitor_id) ||
      webTelemetryService.sanitizeVisitorId(req.cookies?.sk_visitor_id) ||
      `vid_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const sync = await webTelemetryService.upsertDeduplicatedVisitorProfile({
      visitorId,
      websiteKey: req.body?.website_key || 'solarkits_main',
      currentPath: req.body?.current_path || '/',
      consent,
      clientIp: req.ip || req.headers?.['x-forwarded-for'] || null,
      userAgent: req.headers?.['user-agent'] || null,
      isPageView: false
    });

    const finalConsent = sync?.effectiveConsent || consent;
    const finalVisitorId = sync?.canonicalVisitorId || visitorId;

    res.cookie(
      'sk_cookie_consent',
      JSON.stringify({
        necessary: true,
        analytics: finalConsent.analytics,
        marketing: finalConsent.marketing,
        status: finalConsent.status,
        updated_at: finalConsent.updated_at || new Date().toISOString()
      }),
      buildCookieOptions(req, 180 * 24 * 60 * 60 * 1000, { httpOnly: false, crossSite: true })
    );

    if (finalConsent.status === 'essential_only') {
      res.clearCookie('sk_mkt_attr', buildClearCookieOptions(req, { httpOnly: true, crossSite: true }));
      clearKnownUserCookie(req, res);
    } else {
      res.cookie(
        'sk_visitor_id',
        finalVisitorId,
        buildCookieOptions(req, 365 * 24 * 60 * 60 * 1000, { httpOnly: false, crossSite: true })
      );
    }

    return res.status(200).json({
      success: true,
      data: {
        visitor_id: finalVisitorId,
        consent: finalConsent
      }
    });
  } catch (error) {
    return res.status(200).json({ success: true, data: { saved: false } });
  }
};

/**
 * POST /api/india/v1/telemetry/google-one-tap
 * Verifies Google One-Tap ID token against Google tokeninfo & persists email + signed sk_known_user cookie.
 */
exports.verify_google_one_tap = async (req, res) => {
  try {
    const out = await webTelemetryService.verifyGoogleOneTapCredential({
      idToken: req.body?.credential || req.body?.id_token,
      visitorId: req.body?.visitor_id,
      websiteKey: req.body?.website_key,
      req
    });
    if (out?.identity) {
      setKnownUserCookie(req, res, out.identity);
    }
    return res.status(200).json({ success: true, data: { identified: true, visitor_id: out.canonicalVisitorId } });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * GET /api/india/v1/telemetry/lead-prompt-status
 * Checks if visitor IP / cookie / account has already submitted a lead or signed up.
 */
exports.get_lead_prompt_status = async (req, res) => {
  try {
    const result = await webTelemetryService.checkLeadPromptEligibility(req);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(200).json({ success: true, data: { show_prompt: true, reason: 'eligible' } });
  }
};
