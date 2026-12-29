import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import api from "../services/api";
import Seo from "./Seo";

export default function ProtectedRoute() {
  const location = useLocation();
  const token = localStorage.getItem("reseller_token");
  const [status, setStatus] = useState(() => (token ? "checking" : "unauthenticated"));

  useEffect(() => {
    if (!token) {
      setStatus("unauthenticated");
      return;
    }

    let cancelled = false;
    setStatus("checking");

    api
      .get("/india/v1/reseller/auth/me")
      .then((res) => {
        if (cancelled) return;
        const userData = res.data?.data || res.data?.user;
        if (res.data?.status === "success" && userData) {
          localStorage.setItem("reseller_user", JSON.stringify(userData));
          setStatus("authenticated");
        } else {
          localStorage.removeItem("reseller_token");
          localStorage.removeItem("reseller_user");
          setStatus("unauthenticated");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const code = err?.response?.status;
        if (code === 401 || code === 403) {
          localStorage.removeItem("reseller_token");
          localStorage.removeItem("reseller_user");
          setStatus("unauthenticated");
        } else {
          // Network/server error: fall back to token presence so transient errors don't force logout
          setStatus("authenticated");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (status === "unauthenticated") {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return (
    <>
      <Seo
        title="Partner Dashboard | SolarKits Franchise"
        description="SolarKits Franchisee & Partner Portal dashboard."
        noindex
      />
      <Outlet />
    </>
  );
}
