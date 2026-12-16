import { useEffect, useRef } from "react";
import axios from "axios";

/**
 * Smart event-driven auto-refresh hook for Admin Portal.
 * Polls /api/india/v1/sync-version ONLY when the tab is visible and ONLY invokes
 * onChanged() when at least one watched scope's version has changed.
 */
export default function useSmartAutoRefresh(scopes = [], onChanged, intervalMs = 10000) {
  const lastVersionsRef = useRef(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const scopesKey = Array.isArray(scopes) ? scopes.join(",") : String(scopes || "");

  useEffect(() => {
    const scopeList = scopesKey ? scopesKey.split(",").filter(Boolean) : [];
    if (scopeList.length === 0) return;

    const backendRoot = (import.meta.env.VITE_BACKEND_URL || "http://localhost:5000") + "/api";
    let timerId = null;
    let cancelled = false;

    const checkSync = async () => {
      if (cancelled || (typeof document !== "undefined" && document.visibilityState !== "visible")) {
        return;
      }
      try {
        const res = await axios.get(`${backendRoot}/india/v1/sync-version`);
        const latest = res.data?.versions;
        if (!latest || cancelled) return;

        if (!lastVersionsRef.current) {
          lastVersionsRef.current = latest;
          return;
        }

        const hasChange = scopeList.some(
          (s) => latest[s] !== undefined && latest[s] !== lastVersionsRef.current[s]
        );
        lastVersionsRef.current = latest;
        if (hasChange && typeof onChangedRef.current === "function") {
          onChangedRef.current(latest);
        }
      } catch {
        // Silent ignore on transient network hiccup
      }
    };

    checkSync();
    timerId = setInterval(checkSync, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        checkSync();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [scopesKey, intervalMs]);
}
