import React from "react";

const RELOAD_GUARD_KEY = "sk_chunk_reload_attempted";

export function installPreloadErrorRecovery() {
  if (typeof window === "undefined") return;
  if (window.__skPreloadRecoveryInstalled) return;
  window.__skPreloadRecoveryInstalled = true;

  const tryRecoverReload = () => {
    try {
      const lastAttempt = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || "0");
      if (Date.now() - lastAttempt > 15000) {
        sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  };

  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    tryRecoverReload();
  });

  window.addEventListener("unhandledrejection", (event) => {
    const msg = String(event?.reason?.message || event?.reason || "");
    if (/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg)) {
      tryRecoverReload();
    }
  });
}

function clearCachesAndReload() {
  try {
    sessionStorage.removeItem(RELOAD_GUARD_KEY);
    if ("caches" in window && window.caches?.keys) {
      window.caches.keys().then((keys) => Promise.all(keys.map((k) => window.caches.delete(k)))).finally(() => {
        window.location.reload();
      });
      return;
    }
  } catch {
    // ignore storage/cache errors
  }
  window.location.reload();
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected application error",
    };
  }

  componentDidCatch(error, info) {
    console.error("[SolarKits ErrorBoundary]", error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isChunkError = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
      this.state.errorMessage
    );

    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "#f8fafc",
          color: "#0f172a",
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: "460px",
            width: "100%",
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "16px",
            padding: "28px 24px",
            textAlign: "center",
            boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "9999px",
              background: "#eff6ff",
              color: "#253880",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 14px",
              fontSize: "22px",
              fontWeight: 800,
            }}
          >
            !
          </div>
          <h2 style={{ margin: "0 0 8px", fontSize: "19px", fontWeight: 800 }}>
            {isChunkError ? "New Version Available" : "Something Went Wrong"}
          </h2>
          <p style={{ margin: "0 0 18px", fontSize: "13.5px", lineHeight: 1.5, color: "#475569" }}>
            {isChunkError
              ? "SolarKits was recently updated. Please reload the page to load the latest version."
              : "The page encountered a temporary display issue. Reloading usually resolves it immediately."}
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "none",
                background: "#253880",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={clearCachesAndReload}
              style={{
                padding: "10px 16px",
                borderRadius: "10px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontWeight: 600,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Clear Cache &amp; Retry
            </button>
          </div>
        </div>
      </div>
    );
  }
}
