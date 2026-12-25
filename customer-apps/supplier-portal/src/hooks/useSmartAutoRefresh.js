import { useEffect, useRef } from "react";
import axios from "axios";

const subscribers = new Set();
let eventSource = null;
let latestVersions = null;
let reconnectTimer = null;
let fallbackPollTimer = null;
let notifyFlushTimer = null;
const pendingChangedScopes = new Set();

function getBackendRoot() {
  const raw = import.meta.env.VITE_SUPPLIER_API_URL || "http://localhost:5000/supplier-api";
  return raw.replace(/\/supplier-api\/?$/, "").replace(/\/+$/, "");
}

function getSyncApiBase() {
  return `${getBackendRoot()}/api/india/v1`;
}

function flushNotifySubscribers() {
  notifyFlushTimer = null;
  if (pendingChangedScopes.size === 0) return;
  const changedScopes = Array.from(pendingChangedScopes);
  pendingChangedScopes.clear();
  subscribers.forEach((sub) => {
    if (sub.scopes.some((s) => changedScopes.includes(s))) {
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

async function catchUpVersions() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  if (subscribers.size === 0) return;
  ensureConnection();
  try {
    const res = await axios.get(`${getSyncApiBase()}/sync-version`);
    const next = res.data?.versions;
    if (!next) return;
    if (!latestVersions) {
      latestVersions = next;
      return;
    }
    const changed = Object.keys(next).filter((k) => next[k] !== latestVersions[k]);
    latestVersions = next;
    if (changed.length > 0) notifySubscribers(changed);
  } catch {
    // ignore transient poll errors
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
    catchUpVersions();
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

  try {
    eventSource = new EventSource(`${getSyncApiBase()}/sync-stream`);
    eventSource.addEventListener("init", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        if (parsed.versions) {
          if (latestVersions) {
            const changed = Object.keys(parsed.versions).filter(
              (k) => parsed.versions[k] !== latestVersions[k]
            );
            latestVersions = parsed.versions;
            if (changed.length > 0) notifySubscribers(changed);
          } else {
            latestVersions = parsed.versions;
          }
        }
      } catch {
        // ignore parse errors
      }
    });
    eventSource.addEventListener("sync", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        if (parsed.versions) latestVersions = parsed.versions;
        const changed = Array.isArray(parsed.scopes) ? parsed.scopes : [];
        if (changed.length > 0) notifySubscribers(changed);
      } catch {
        // ignore parse errors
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
    // ignore SSE init errors
  }
}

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
      }
    };

    subscribers.add(sub);
    ensureConnection();

    const onVisible = () => {
      if (document.visibilityState === "visible") catchUpVersions();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      subscribers.delete(sub);
      if (subscribers.size === 0) {
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        if (fallbackPollTimer) { clearInterval(fallbackPollTimer); fallbackPollTimer = null; }
        if (notifyFlushTimer) { clearTimeout(notifyFlushTimer); notifyFlushTimer = null; }
        pendingChangedScopes.clear();
        if (eventSource) { eventSource.close(); eventSource = null; }
      }
    };
  }, [scopesKey]);
}
