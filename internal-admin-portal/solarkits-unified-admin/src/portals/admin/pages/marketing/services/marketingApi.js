import axios from 'axios';
import { getAuthToken } from '../../../app/authHeader';
import { getAdminApiBaseUrl } from '../../../utils/resolveApiUrl';

export const ADMIN_API_BASE = getAdminApiBaseUrl();
export const MARKETING_API_BASE = `${ADMIN_API_BASE}/marketing`;

const rawBackendBase =
  ADMIN_API_BASE.replace(/\/(admin-api|api\/admin-api|api)$/i, '') ||
  import.meta.env.VITE_BACKEND_URL ||
  'http://localhost:5000';

export const BACKEND_PUBLIC_BASE = String(rawBackendBase).replace(/\/+$/, '');

export function buildShortTrackingUrl(shortCode) {
  return `${BACKEND_PUBLIC_BASE}/api/marketing/t/${shortCode}`;
}

export function buildUnsubscribePreviewUrl(email = 'partner@example.com') {
  return `${BACKEND_PUBLIC_BASE}/api/marketing/unsubscribe?email=${encodeURIComponent(email)}`;
}

export const marketingHttp = axios.create({
  baseURL: MARKETING_API_BASE,
  timeout: 0 // No artificial client-side abort timeout for slow PCs / large queries
});

marketingHttp.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = token;
  }
  return config;
});

export function extractApiError(err, fallback = 'Request failed') {
  return (
    err?.response?.data?.error ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  );
}
