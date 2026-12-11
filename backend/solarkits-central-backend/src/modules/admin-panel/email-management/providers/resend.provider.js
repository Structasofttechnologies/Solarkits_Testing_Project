const https = require('https');
const { MarketingSender } = require('../../marketing/models');
const { decryptSecret } = require('../../marketing/utils/crypto.util');

/**
 * Live Resend API Provider Adapter for Admin Email Management
 */
class ResendProvider {
  constructor(credentials = {}) {
    this.apiKey = credentials.api_key || '';
    this.fromEmail = credentials.from_email || process.env.RESEND_FROM_EMAIL || 'marketing@solarkits.in';
    this.fromName = credentials.from_name || process.env.RESEND_FROM_NAME || 'SolarKits India';
  }

  async _resolveCredentials() {
    if (this.apiKey) return { apiKey: this.apiKey, fromEmail: this.fromEmail, fromName: this.fromName };

    // Fallback to configured MarketingSender (type: 'email', email_provider: 'resend')
    const activeSender = await MarketingSender.findOne({
      type: 'email',
      email_provider: 'resend',
      status: { $in: ['active', 'connected'] }
    })
      .sort({ is_default: -1, updated_at: -1 })
      .lean()
      .catch(() => null);

    let key = '';
    if (activeSender?.resend_api_key) {
      try {
        key = decryptSecret(activeSender.resend_api_key) || activeSender.resend_api_key;
      } catch (_) {
        key = activeSender.resend_api_key;
      }
    }
    if (!key) key = String(process.env.RESEND_API_KEY || '').trim().replace(/^["']|["']$/g, '');

    return {
      apiKey: key,
      fromEmail: activeSender?.sender_email || this.fromEmail,
      fromName: activeSender?.sender_name || this.fromName
    };
  }

  async testConnection() {
    const startTime = Date.now();
    try {
      const { apiKey } = await this._resolveCredentials();
      if (!apiKey) {
        return {
          success: false,
          duration_ms: Date.now() - startTime,
          message: 'Resend API key is not configured.'
        };
      }

      const res = await this._request('GET', '/domains', apiKey);
      return {
        success: res.statusCode >= 200 && res.statusCode < 300,
        duration_ms: Date.now() - startTime,
        message:
          res.statusCode < 300
            ? 'Connected to Resend API successfully.'
            : `Resend API returned HTTP ${res.statusCode}`,
        details: res.body
      };
    } catch (err) {
      return {
        success: false,
        duration_ms: Date.now() - startTime,
        message: `Resend API connection failed: ${err.message}`
      };
    }
  }

  async sendEmail({ to, subject, html, text }) {
    const startTime = Date.now();
    try {
      const { apiKey, fromEmail, fromName } = await this._resolveCredentials();
      if (!apiKey) {
        return {
          success: false,
          provider: 'resend',
          duration_ms: Date.now() - startTime,
          error: 'Resend API key missing. Configure in Developer Panel -> Email Dispatchers or .env.'
        };
      }

      const payload = {
        from: fromName ? `${fromName} <${fromEmail}>` : fromEmail,
        to: Array.isArray(to) ? to : [to],
        subject,
        html: html || text || '',
        ...(text ? { text } : {})
      };

      const res = await this._request('POST', '/emails', apiKey, payload);
      const isSuccess = res.statusCode >= 200 && res.statusCode < 300;
      if (isSuccess && res.headers) {
        try {
          const { recordResendQuotaHeaders } = require('../services/liveTelemetry.service');
          if (typeof recordResendQuotaHeaders === 'function') {
            recordResendQuotaHeaders(res.headers);
          }
        } catch (_) {}
      }
      return {
        success: isSuccess,
        messageId: res.body?.id || null,
        provider: 'resend',
        duration_ms: Date.now() - startTime,
        error: isSuccess ? null : res.body?.message || res.body?.error || `HTTP ${res.statusCode}`,
        details: res.body
      };
    } catch (err) {
      return {
        success: false,
        provider: 'resend',
        duration_ms: Date.now() - startTime,
        error: err.message
      };
    }
  }

  _request(method, endpoint, apiKey, data = null) {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: 'api.resend.com',
          path: endpoint,
          method,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          timeout: 12000
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => {
            raw += c;
          });
          res.on('end', () => {
            try {
              resolve({ statusCode: res.statusCode, headers: res.headers || {}, body: raw ? JSON.parse(raw) : {} });
            } catch (_) {
              resolve({ statusCode: res.statusCode, headers: res.headers || {}, body: { raw } });
            }
          });
        }
      );
      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Resend API timeout'));
      });
      if (data) req.write(JSON.stringify(data));
      req.end();
    });
  }
}

module.exports = ResendProvider;
