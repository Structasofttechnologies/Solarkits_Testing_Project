const axios = require('axios');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';

// refreshToken -> { token, expiresAt }
const tokenCache = new Map();

function readEnvOAuth() {
    const clientId = process.env.GOOGLE_SEO_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_SEO_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_SEO_REFRESH_TOKEN;
    if (clientId && clientSecret && refreshToken) {
        return { clientId, clientSecret, refreshToken };
    }
    return null;
}

function hasGoogleOAuthEnv() {
    return Boolean(readEnvOAuth());
}

/**
 * Order of preference:
 * 1. GOOGLE_SEO_* values from the server .env (secrets stay out of the database)
 * 2. clientId + clientSecret + refreshToken saved on the integration
 * 3. A real short-lived access token (ya29...) saved on the integration (legacy)
 */
async function getGoogleAccessToken(integration) {
    const creds = integration?.credentials || {};
    const source =
        readEnvOAuth() ||
        (creds.clientId && creds.clientSecret && creds.refreshToken
            ? { clientId: creds.clientId, clientSecret: creds.clientSecret, refreshToken: creds.refreshToken }
            : null);

    if (source) {
        const cached = tokenCache.get(source.refreshToken);
        if (cached && cached.expiresAt - 60 * 1000 > Date.now()) return cached.token;

        try {
            const body = new URLSearchParams({
                client_id: source.clientId,
                client_secret: source.clientSecret,
                refresh_token: source.refreshToken,
                grant_type: 'refresh_token',
            });
            const resp = await axios.post(TOKEN_URL, body.toString(), {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                timeout: 15000,
            });
            const { access_token: accessToken, expires_in: expiresIn } = resp.data || {};
            if (!accessToken) throw new Error('Google did not return an access token.');
            tokenCache.set(source.refreshToken, {
                token: accessToken,
                expiresAt: Date.now() + (Number(expiresIn) || 3600) * 1000,
            });
            return accessToken;
        } catch (err) {
            const code = err?.response?.data?.error;
            if (code === 'invalid_grant') {
                throw new Error(
                    'Google refresh token is expired or revoked. Generate a new one and update GOOGLE_SEO_REFRESH_TOKEN.'
                );
            }
            if (code === 'invalid_client') {
                throw new Error('Google OAuth client ID or client secret is invalid.');
            }
            throw new Error(err?.response?.data?.error_description || err.message || 'Google token refresh failed.');
        }
    }

    const legacy = String(creds.accessToken || '');
    if (legacy.startsWith('ya29.')) return legacy;

    throw new Error(
        'Google credentials are missing. Set GOOGLE_SEO_CLIENT_ID, GOOGLE_SEO_CLIENT_SECRET and GOOGLE_SEO_REFRESH_TOKEN in the backend .env.'
    );
}

module.exports = { getGoogleAccessToken, hasGoogleOAuthEnv };