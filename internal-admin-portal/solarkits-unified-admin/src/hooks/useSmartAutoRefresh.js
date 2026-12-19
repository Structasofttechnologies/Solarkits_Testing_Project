import { useEffect, useRef } from "react";
import axios from "axios";

// Shared per-tab SSE connection manager (instant push updates + fallback poll only when SSE is disconnected)
const subscribers = new Set();
let eventSource = null;
let latestVersions = null;
let reconnectTimer = null;
let fallbackPollTimer = null;
let notifyFlushTimer = null;
const pendingChangedScopes = new Set();

function getBackendApiBase() {
  return (import.meta.env.VITE_BACKEND_URL || "http://localhost:5000") + "/api";
}

function flushNotifySubscribers() {
  notifyFlushTimer = null;
  if (pendingChangedScopes.size === 0) return;
  const changedScopes = Array.from(pendingChangedScopes);
  pendingChangedScopes.clear();
  subscribers.forEach((sub) => {
    const matches = sub.scopes.some((s) => changedScopes.includes(s));
    if (matches) {
      sub.onChanged();
    }
  });
}

function notifySubscribers(changedScopes) {
  (changedScopes || []).forEach((s) => {
    if (s) pendingChangedScopes.add(s);
  });
  if (!notifyFlushTimer && pendingChangedScopes.size > 0) {
    notifyFlushTimer = setTimeout(flushNotifySubscribers, 120);
  }
}

function startFallbackPoll() {
  if (fallbackPollTimer || subscribers.size === 0) return;
  fallbackPollTimer = setInterval(() => {
    if (subscribers.size === 0) {
      clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
      return;
    }
    if (eventSource && eventSource.readyState === EventSource.OPEN) return;
    catchUpOnVisible();
  }, 15000);
}

function ensureConnection() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    startFallbackPoll();
    return;
  }
  if (subscribers.size === 0) return;
  startFallbackPoll();
  if (eventSource && eventSource.readyState !== EventSource.CLOSED) return;

  const baseApi = getBackendApiBase();
  try {
    eventSource = new EventSource(`${baseApi}/india/v1/sync-stream`);

    eventSource.addEventListener("init", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        if (parsed.versions) {
          if (latestVersions) {
            const changed = Object.keys(parsed.versions).filter(
              (k) => parsed.versions[k] !== latestVersions[k]
            );
            latestVersions = parsed.versions;
            if (changed.length > 0) notifySubscribers(changed, parsed.versions);
          } else {
            latestVersions = parsed.versions;
          }
        }
      } catch {
        // ignore parse error
      }
    });

    eventSource.addEventListener("sync", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        if (parsed.versions) latestVersions = parsed.versions;
        const changed = Array.isArray(parsed.scopes) ? parsed.scopes : [];
        if (changed.length > 0) {
          notifySubscribers(changed, latestVersions);
        }
      } catch {
        // ignore parse error
      }
    });

    eventSource.onerror = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (subscribers.size > 0 && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          ensureConnection();
        }, 5000);
      }
    };
  } catch {
    // ignore SSE init error
  }
}

async function catchUpOnVisible() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  if (subscribers.size === 0) return;
  ensureConnection();
  try {
    const res = await axios.get(`${getBackendApiBase()}/india/v1/sync-version`);
    const latest = res.data?.versions;
    if (!latest) return;
    if (latestVersions) {
      const changed = Object.keys(latest).filter((k) => latest[k] !== latestVersions[k]);
      latestVersions = latest;
      if (changed.length > 0) notifySubscribers(changed, latest);
    } else {
      latestVersions = latest;
    }
  } catch {
    // ignore transient error
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      catchUpOnVisible();
    }
  });
}

/**
 * Smart event-driven auto-refresh hook for Admin Portal.
 * Subscribes to a single shared SSE stream (/api/india/v1/sync-stream) and ONLY invokes
 * onChanged() when a watched scope's data actually changes on the backend.
 */
export default function useSmartAutoRefresh(scopes = [], onChanged) {
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const scopesKey = Array.isArray(scopes) ? scopes.join(",") : String(scopes || "");

  useEffect(() => {
    const scopeList = scopesKey ? scopesKey.split(",").filter(Boolean) : [];
    if (scopeList.length === 0) return;

    const sub = {
      scopes: scopeList,
      onChanged: () => {
        if (typeof onChangedRef.current === "function") {
          onChangedRef.current(latestVersions);
        }
      },
    };

    subscribers.add(sub);
    ensureConnection();

    return () => {
      subscribers.delete(sub);
      if (subscribers.size === 0) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (fallbackPollTimer) {
          clearInterval(fallbackPollTimer);
          fallbackPollTimer = null;
        }
        if (notifyFlushTimer) {
          clearTimeout(notifyFlushTimer);
          notifyFlushTimer = null;
        }
        pendingChangedScopes.clear();
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
      }
    };
  }, [scopesKey]);
}
