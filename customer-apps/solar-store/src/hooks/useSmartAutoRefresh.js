import { useEffect, useRef } from "react";
import axios from "axios";

// Shared per-origin SSE connection manager (1 EventSource across all tabs via Web Locks + BroadcastChannel)
// Prevents exhausting HTTP/1.1's 6-connection-per-origin limit when multiple Solar Store tabs are open.
const subscribers = new Set();
let eventSource = null;
let latestVersions = null;
let reconnectTimer = null;
let fallbackPollTimer = null;
let notifyFlushTimer = null;
const pendingChangedScopes = new Set();
let syncChannel = null;
let isLeader = false;
let leaderRequested = false;
let releaseLeaderFn = null;

function getApiBase() {
  return import.meta.env.VITE_API_URL || "http://localhost:5000/api";
}

function handleInitPayload(parsed) {
  if (parsed?.versions) {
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
}

function handleSyncPayload(parsed) {
  if (parsed?.versions) latestVersions = parsed.versions;
  const changed = Array.isArray(parsed?.scopes) ? parsed.scopes : [];
  if (changed.length > 0) {
    notifySubscribers(changed);
  }
}

function ensureChannel() {
  if (syncChannel || typeof BroadcastChannel === "undefined") return syncChannel;
  try {
    syncChannel = new BroadcastChannel("solarkits-sync-stream");
    syncChannel.onmessage = (event) => {
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "init") handleInitPayload(msg.payload);
      if (msg.type === "sync") handleSyncPayload(msg.payload);
    };
  } catch {
    syncChannel = null;
  }
  return syncChannel;
}

function broadcastMessage(type, payload) {
  try {
    syncChannel?.postMessage({ type, payload });
  } catch {
    // ignore channel post error
  }
}

function closeEventSource() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function releaseLeader() {
  closeEventSource();
  isLeader = false;
  leaderRequested = false;
  if (typeof releaseLeaderFn === "function") {
    const fn = releaseLeaderFn;
    releaseLeaderFn = null;
    fn();
  }
}

function openEventSource() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    startFallbackPoll();
    return;
  }
  if (subscribers.size === 0) return;
  if (eventSource && eventSource.readyState !== EventSource.CLOSED) return;

  const baseApi = getApiBase();
  try {
    eventSource = new EventSource(`${baseApi}/india/v1/sync-stream`);

    eventSource.addEventListener("init", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        handleInitPayload(parsed);
        broadcastMessage("init", parsed);
      } catch {
        // ignore parse error
      }
    });

    eventSource.addEventListener("sync", (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        handleSyncPayload(parsed);
        broadcastMessage("sync", parsed);
      } catch {
        // ignore parse error
      }
    });

    eventSource.onerror = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (subscribers.size > 0 && isLeader && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          if (subscribers.size > 0 && isLeader) openEventSource();
        }, 5000);
      }
    };
  } catch {
    // ignore SSE init error
  }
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
    if (!isLeader) return;
    if (eventSource && eventSource.readyState === EventSource.OPEN) return;
    catchUpOnVisible();
  }, 15000);
}

function ensureConnection() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    isLeader = true;
    startFallbackPoll();
    return;
  }
  if (subscribers.size === 0) return;

  const canElectLeader =
    Boolean(ensureChannel()) &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.locks?.request);

  if (!canElectLeader) {
    isLeader = true;
    startFallbackPoll();
    openEventSource();
    return;
  }

  if (isLeader) {
    startFallbackPoll();
    openEventSource();
    return;
  }

  if (leaderRequested) return;
  leaderRequested = true;

  navigator.locks
    .request("solarkits-sync-stream-leader", async () => {
      if (subscribers.size === 0) {
        leaderRequested = false;
        return;
      }
      isLeader = true;
      startFallbackPoll();
      openEventSource();
      await new Promise((resolve) => {
        releaseLeaderFn = resolve;
      });
    })
    .catch(() => {
      leaderRequested = false;
      if (subscribers.size > 0) {
        isLeader = true;
        startFallbackPoll();
        openEventSource();
      }
    });
}

async function catchUpOnVisible() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  if (subscribers.size === 0) return;
  ensureConnection();
  try {
    const res = await axios.get(`${getApiBase()}/india/v1/sync-version`);
    const latest = res.data?.versions;
    if (!latest) return;
    if (latestVersions) {
      const changed = Object.keys(latest).filter((k) => latest[k] !== latestVersions[k]);
      latestVersions = latest;
      if (changed.length > 0) notifySubscribers(changed);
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
 * Smart event-driven auto-refresh hook for Solar Store.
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
        releaseLeader();
      }
    };
  }, [scopesKey]);
}
