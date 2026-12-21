import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { getUserData } from "@/features/user.slice";
import { refreshAccessToken } from "@/features/auth.slice";
import Loader from "@/components/Loader";
import { getAuthPortalUrl } from "@/utils/resolveApiUrl";

export default function ProtectedRoutes({ basePath } = {}) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const location = useLocation();

  const { user, loading, auth } = useSelector((state) => state.user_slice);
  const { paths, status } = useSelector((state) => state.modules_slice);

  const hasFetchedUser = useRef(false);
  const retryInterval = useRef(null);
  const hasRedirected = useRef(false);

  const [serverError, setServerError] = useState(false);
  const [fetchCompleted, setFetchCompleted] = useState(false);

  useEffect(() => {
    if (fetchCompleted) return;

    let mounted = true;

    const doFetch = async () => {
      try {
        setServerError(false);
        await dispatch(getUserData()).unwrap();
        if (!mounted) return;
        setFetchCompleted(true);
        if (retryInterval.current) {
          clearInterval(retryInterval.current);
          retryInterval.current = null;
        }
      } catch (err) {
        // user.slice returns 'SERVER_DOWN' for network/timeouts
        const isServerDown = err === 'SERVER_DOWN' || err?.message === 'Network Error';
        if (!mounted) return;
        if (isServerDown) {
          // Only block the entire screen if we don't already have a valid cached session
          if (!auth || !user) {
            setServerError(true);
          }
          // start retry loop if not already started (single-flight so slow timeouts never stack)
          if (!retryInterval.current) {
            let retryInFlight = false;
            retryInterval.current = setInterval(async () => {
              if (retryInFlight || (typeof document !== 'undefined' && document.hidden)) return;
              retryInFlight = true;
              try {
                await dispatch(getUserData()).unwrap();
                if (!mounted) return;
                setServerError(false);
                setFetchCompleted(true);
                clearInterval(retryInterval.current);
                retryInterval.current = null;
              } catch (e) {
                // keep retrying
              } finally {
                retryInFlight = false;
              }
            }, 15000);
          }
        } else {
          // other errors (including unauthorized) -- allow redirect logic to run
          setFetchCompleted(true);
        }
      }
    };

    doFetch();

    return () => {
      mounted = false;
      if (retryInterval.current) {
        clearInterval(retryInterval.current);
        retryInterval.current = null;
      }
    };
  }, [dispatch, fetchCompleted]);

  // Proactive silent token refresh before JWT expiry (pauses when tab is hidden)
  useEffect(() => {
    const checkAndRefresh = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const raw = localStorage.getItem("login");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const token = parsed?.token || (typeof parsed === "string" ? parsed : null);
        if (!token) return;
        const parts = token.replace(/^Bearer\s+/i, "").split(".");
        if (parts.length !== 3) return;
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (!payload?.exp) return;
        const msLeft = payload.exp * 1000 - Date.now();
        if (msLeft > 0 && msLeft < 5 * 60 * 1000) {
          dispatch(refreshAccessToken());
        }
      } catch {
        // ignore decode errors
      }
    };

    const onVisibility = () => {
      if (!document.hidden) checkAndRefresh();
    };
    const timer = setInterval(checkAndRefresh, 60 * 1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!fetchCompleted || loading || serverError) return;
    if (hasRedirected.current) return;

    // Not authenticated → save intended URL and go to login
    if (!auth || !user) {
      hasRedirected.current = true;
      // Save the full path+query so we can restore after login
      const intendedUrl = location.pathname + location.search;
      if (intendedUrl && intendedUrl !== '/' && intendedUrl !== '/login') {
        sessionStorage.setItem('intended_redirect', intendedUrl);
      }
      window.location.href = getAuthPortalUrl();
      return;
    }

    // Resolve the active portal base path so marketing and SEO routes are not forced back to /admin-panel
    const resolvedBasePath =
      basePath ||
      (location.pathname.startsWith('/lead-marketing-panel')
        ? '/lead-marketing-panel'
        : location.pathname.startsWith('/marketing-panel')
          ? '/marketing-panel'
          : location.pathname.startsWith('/seo-panel')
            ? '/seo-panel'
            : location.pathname.startsWith('/boskit-admin')
              ? '/boskit-admin'
              : '/admin-panel');
    const defaultHomePath =
      resolvedBasePath === '/lead-marketing-panel'
        ? '/lead-marketing-panel/dashboard'
        : resolvedBasePath === '/marketing-panel'
          ? '/marketing-panel/dashboard'
          : resolvedBasePath === '/seo-panel'
            ? '/seo-panel/dashboard'
            : resolvedBasePath === '/boskit-admin'
              ? '/boskit-admin/dashboard'
              : `${resolvedBasePath}/home`;

    // Check for a saved intended redirect (e.g. deep-link opened in new tab)
    const intendedRedirect = sessionStorage.getItem('intended_redirect');
    if (intendedRedirect && intendedRedirect.startsWith(resolvedBasePath)) {
      sessionStorage.removeItem('intended_redirect');
      hasRedirected.current = true;
      navigate(intendedRedirect, { replace: true });
      return;
    }

    // Root → redirect to panel home
    if (location.pathname === "/") {
      hasRedirected.current = true;
      navigate(defaultHomePath, { replace: true });
      return;
    }

    // Only redirect if completely outside the panel
    if (!location.pathname.startsWith(resolvedBasePath)) {
      hasRedirected.current = true;
      navigate(defaultHomePath, { replace: true });
    }
  }, [fetchCompleted, auth, user, serverError, loading, basePath, location.pathname, navigate]);

  // Stale-while-revalidate: render <Outlet /> immediately if cached user + auth exist;
  // only show full-screen Loader when there is no cached session.
  const hasCachedSession = Boolean(auth && user);

  if (!hasCachedSession && (!fetchCompleted || loading)) return <Loader />;

  if (!hasCachedSession && serverError) {
    return (
      <div className="flex flex-col items-center justify-center h-screen text-center">
        <h2 className="text-xl font-semibold mb-2 text-text-primary">⚠️ Server not reachable</h2>
        <p className="text-text-secondary">Retrying connection every 5 seconds...</p>
      </div>
    );
  }

  if (!hasCachedSession) return <Loader />;

  return <Outlet />;
}
