import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import { ms_conversion } from "@/utils/msConversion";
import { getAuthApiBaseUrl, getAuthPortalUrl } from "@/utils/resolveApiUrl";
import { invalidateCachedGet } from "@/utils/cachedGet";

// Safe JSON parser — never crashes on bad/null data
const safeParse = (key, fallback = null) => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null || raw === 'null' || raw === 'undefined') return fallback;
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
};

let isRefreshing = false;
let failedQueue = [];
let inFlightRefreshPromise = null;

const decodeTokenExp = (token) => {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.replace(/^Bearer\s+/i, '').split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload?.exp ? payload.exp * 1000 : Date.now() + 14 * 60 * 1000;
  } catch {
    return Date.now() + 14 * 60 * 1000;
  }
};

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Global Request Interceptor: Attach Authorization header if missing
axios.interceptors.request.use(
  (config) => {
    if (!config.headers) config.headers = {};
    if (!config.headers.Authorization && !config.headers.authorization) {
      const raw = localStorage.getItem('login');
      const token = raw ? (safeParse('login', null)?.token || raw) : null;
      if (token) {
        config.headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Global Response Interceptor: Seamless 401 Token Refresh & Request Retry
axios.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (!originalRequest) return Promise.reject(error);

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/refresh-access-token') &&
      !originalRequest.url?.includes('/login') &&
      !originalRequest.url?.includes('/logout')
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            const authVal = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
            if (originalRequest.headers?.set) {
              originalRequest.headers.set('Authorization', authVal);
            } else {
              originalRequest.headers = { ...originalRequest.headers, Authorization: authVal };
            }
            return axios(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const storedRefreshToken = localStorage.getItem('refresh_token');
      if (!storedRefreshToken) {
        // Fallback: try cookie-based refresh before forcing logout
        try {
          const refreshUrl = `${getAuthApiBaseUrl()}/refresh-access-token`;
          const cookieRes = await axios.post(
            refreshUrl,
            {},
            { withCredentials: true, timeout: ms_conversion('30s') }
          );
          const cookieToken = cookieRes.data?.token;
          if (cookieToken) {
            localStorage.setItem('login', JSON.stringify({ token: cookieToken }));
            if (cookieRes.data?.refresh_token) {
              localStorage.setItem('refresh_token', cookieRes.data.refresh_token);
            }
            processQueue(null, cookieToken);
            const authVal = cookieToken.startsWith('Bearer ') ? cookieToken : `Bearer ${cookieToken}`;
            if (originalRequest.headers?.set) {
              originalRequest.headers.set('Authorization', authVal);
            } else {
              originalRequest.headers = { ...originalRequest.headers, Authorization: authVal };
            }
            return axios(originalRequest);
          }
        } catch (_) {
          // ignore and fall through to logout
        }
        localStorage.removeItem('login');
        localStorage.removeItem('refresh_token');
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.href = getAuthPortalUrl();
        }
        return Promise.reject(error);
      }

      try {
        const refreshUrl = `${getAuthApiBaseUrl()}/refresh-access-token`;
        const headers = {
          'x-refresh-token': storedRefreshToken
        };
        const res = await axios.post(
          refreshUrl,
          { refresh_token: storedRefreshToken },
          { headers, withCredentials: true, timeout: ms_conversion('30s') }
        );

        const newToken = res.data?.token;
        if (newToken) {
          localStorage.setItem('login', JSON.stringify({ token: newToken }));
          if (res.data?.refresh_token) {
            localStorage.setItem('refresh_token', res.data.refresh_token);
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('token_refreshed', { detail: newToken }));
          }
          processQueue(null, newToken);
          const authVal = newToken.startsWith('Bearer ') ? newToken : `Bearer ${newToken}`;
          if (originalRequest.headers?.set) {
            originalRequest.headers.set('Authorization', authVal);
          } else {
            originalRequest.headers = { ...originalRequest.headers, Authorization: authVal };
          }
          return axios(originalRequest);
        } else {
          processQueue(new Error('No token received from refresh'), null);
          return Promise.reject(error);
        }
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        localStorage.removeItem('login');
        localStorage.removeItem('refresh_token');
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.href = '/login';
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export const refreshAccessToken = createAsyncThunk(
  'auth/refreshAccessToken',
  async (_, { rejectWithValue, getState }) => {
    if (inFlightRefreshPromise) {
      return inFlightRefreshPromise;
    }
    inFlightRefreshPromise = (async () => {
      try {
        const localToken = getState()?.auth?.token || safeParse('login', null)?.token;
        const storedRefreshToken = localStorage.getItem('refresh_token');
        const headers = {};
        if (localToken) {
          headers['Authorization'] = localToken.startsWith('Bearer ') ? localToken : `Bearer ${localToken}`;
        }
        if (storedRefreshToken) {
          headers['x-refresh-token'] = storedRefreshToken;
        }

        const res = await axios.post(
          `${getAuthApiBaseUrl()}/refresh-access-token?minimal=true`,
          storedRefreshToken ? { refresh_token: storedRefreshToken } : {},
          {
            headers,
            withCredentials: true,
            timeout: ms_conversion('30s'),
          }
        );

        const { token, refresh_token: newRefreshToken, url_prefix } = res.data || {};
        if (token) {
          localStorage.setItem('login', JSON.stringify({ token }));
        }
        if (newRefreshToken) {
          localStorage.setItem('refresh_token', newRefreshToken);
        }
        if (token && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('token_refreshed', { detail: token }));
        }
        return { token: token || null, refresh_token: newRefreshToken || null, url_prefix: url_prefix || null };
      } catch (err) {
        const message = err.response?.data?.message || err.message || 'Failed to refresh access token';
        if (err.response?.data?.auth === false || err.response?.status === 401) {
          localStorage.removeItem('login');
          localStorage.removeItem('refresh_token');
          if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
            window.location.href = getAuthPortalUrl();
          }
        }
        return rejectWithValue(message);
      } finally {
        inFlightRefreshPromise = null;
      }
    })();
    return inFlightRefreshPromise;
  }
);

export const ensureValidAccessToken = createAsyncThunk(
  'auth/ensureValidAccessToken',
  async (_, { dispatch, getState, rejectWithValue }) => {
    try {
      const state = getState();
      const auth = state.auth || {};
      const now = Date.now();

      if (auth.token && auth.expiresAt && auth.expiresAt - now > 5 * 60 * 1000) {
        return auth.token;
      }

      const payload = await dispatch(refreshAccessToken()).unwrap();
      return payload?.token || null;
    } catch (err) {
      return rejectWithValue(err || 'Failed to ensure access token');
    }
  }
);

export const logout = createAsyncThunk(
  'auth/logout',
  async (_, { rejectWithValue, dispatch }) => {
    try {
      const res = await axios.post(`${getAuthApiBaseUrl()}/logout`, {}, {
        withCredentials: true,
      });
      if (res.data?.status === 'success') {
        return res.data;
      }
      return rejectWithValue(res.data?.message || 'Logout failed');
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Failed to logout';
      return rejectWithValue(message);
    } finally {
      invalidateCachedGet();
      dispatch({ type: 'user/logoutUser' });
      dispatch({ type: 'auth/clearAuth' });
      localStorage.removeItem('login');
      localStorage.removeItem('user');
      localStorage.removeItem('allowed_panels');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('url_prefix');
      localStorage.removeItem('selected_country_admin');
      sessionStorage.clear();
    }
  }
);

const initialToken = safeParse('login', null)?.token || null;

const initialState = {
  token: initialToken,
  url_prefix: localStorage.getItem('url_prefix') || null,
  expiresAt: decodeTokenExp(initialToken),
  status: 'idle',
  error: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setAuthToken(state, action) {
      state.token = action.payload;
      state.expiresAt = decodeTokenExp(action.payload);
    },
    clearAuth(state) {
      state.token = null;
      state.url_prefix = null;
      state.expiresAt = null;
      state.status = 'idle';
      state.error = null;
      localStorage.removeItem('login');
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(refreshAccessToken.pending, (state) => {
        state.status = 'loading';
      })
      .addCase(refreshAccessToken.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.token = action.payload.token || null;
        state.url_prefix = action.payload.url_prefix || null;
        state.error = null;
        state.expiresAt = decodeTokenExp(state.token);
      })
      .addCase(refreshAccessToken.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || action.error?.message;
      });
    builder
      .addCase(logout.pending, (state) => {
        state.status = 'loading';
      })
      .addCase(logout.fulfilled, (state) => {
        state.status = 'idle';
        state.token = null;
        state.url_prefix = null;
        state.expiresAt = null;
        state.error = null;
      })
      .addCase(logout.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || action.error?.message;
      });
  },
});

export const { clearAuth, setAuthToken } = authSlice.actions;
export default authSlice.reducer;
