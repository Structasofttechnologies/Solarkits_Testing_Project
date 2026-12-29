import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import {
  trackPageView,
  trackEngagementHeartbeat,
  HEARTBEAT_INTERVAL_MS,
} from "../utils/websiteTelemetry";
import { getCookieConsent } from "../utils/cookieManager";
import { isProductionHost } from "../utils/ga4";

export default function WebsiteTelemetryTracker() {
  const location = useLocation();
  const lastGaPathRef = useRef("");

  const sendGaPageView = (pagePath) => {
    if (!isProductionHost()) return;
    const consent = getCookieConsent();
    if (!consent.hasSaved || !consent.analytics) {
      lastGaPathRef.current = "";
      return;
    }
    if (typeof window === "undefined" || typeof window.gtag !== "function") return;
    if (lastGaPathRef.current === pagePath) return;
    lastGaPathRef.current = pagePath;
    window.gtag("event", "page_view", {
      page_path: pagePath,
      page_location: window.location.href,
      page_title: document.title,
    });
  };

  useEffect(() => {
    const fullPath = `${location.pathname}${location.search || ""}`;
    trackPageView(fullPath);
    sendGaPageView(fullPath);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onConsentUpdated = () => {
      const fullPath = `${location.pathname}${location.search || ""}`;
      sendGaPageView(fullPath);
    };
    window.addEventListener("sk-cookie-consent-updated", onConsentUpdated);
    return () => window.removeEventListener("sk-cookie-consent-updated", onConsentUpdated);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        trackEngagementHeartbeat(false);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        trackEngagementHeartbeat(true);
      }
    };

    const handlePageHide = () => {
      trackEngagementHeartbeat(true);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  return null;
}
