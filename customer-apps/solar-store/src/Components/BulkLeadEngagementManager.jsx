import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import axios from "axios";
import { FiCheckCircle, FiLayers, FiX } from "react-icons/fi";
import EpcBulkLeadForm from "./EpcBulkLeadForm";
import solarkitsLogo from "../assets/images/logo.png";
import solarHeroImg from "../assets/images/hero_solar_house.png";

const PUBLIC_ENGAGEMENT_PATHS = new Set(["/", "/shop", "/browse/industry", "/browse/govt-tender", "/industry-brochure"]);

export default function BulkLeadEngagementManager() {
  const location = useLocation();
  const { isAuthenticated } = useSelector((state) => state.auth_slice || {});
  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const [eligible, setEligible] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const suppressedRef = useRef(false);

  const isPublicEngagementRoute = PUBLIC_ENGAGEMENT_PATHS.has(location.pathname);

  // Check backend IP/cookie/account eligibility on mount
  useEffect(() => {
    if (isAuthenticated) {
      suppressedRef.current = true;
      setEligible(false);
      setShowPopup(false);
      return;
    }

    try {
      if (localStorage.getItem("sk_lead_submitted") === "1") {
        suppressedRef.current = true;
        setEligible(false);
        return;
      }
    } catch {
      // ignore storage errors
    }

    let isMounted = true;
    axios
      .get(`${apiBase}/india/v1/telemetry/lead-prompt-status`, { withCredentials: true })
      .then((res) => {
        if (!isMounted) return;
        const canShow = res.data?.data?.show_prompt !== false;
        suppressedRef.current = !canShow;
        setEligible(canShow);
      })
      .catch(() => {
        if (isMounted) setEligible(true);
      });

    return () => {
      isMounted = false;
    };
  }, [apiBase, isAuthenticated]);

  // Listen for lead submission or duplicate-account events to stop timers immediately
  useEffect(() => {
    const onLeadDone = () => {
      suppressedRef.current = true;
      setEligible(false);
      setShowPopup(false);
    };
    window.addEventListener("sk:lead_submitted", onLeadDone);
    return () => window.removeEventListener("sk:lead_submitted", onLeadDone);
  }, []);

  // Open immediately when navigated with ?open_inquiry=1
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("open_inquiry") === "1" && isPublicEngagementRoute) {
      suppressedRef.current = false;
      setEligible(true);
      setShowPopup(true);
    }
  }, [location.search, isPublicEngagementRoute]);

  // Show Bulk Material Order popup every 3 minutes (180,000 ms) without auto-scrolling
  // Skip when a Guided Spotlight Tour or another modal/dialog is already open
  useEffect(() => {
    if (!eligible || suppressedRef.current || !isPublicEngagementRoute) return;

    const popupInterval = setInterval(() => {
      if (suppressedRef.current) return;
      if (document.querySelector('[data-active-tour="true"], [role="dialog"], [aria-modal="true"], .fixed.inset-0.z-50')) {
        return;
      }
      setShowPopup(true);
    }, 180000);

    return () => clearInterval(popupInterval);
  }, [eligible, isPublicEngagementRoute]);

  // Dismiss any active Guided Spotlight Tour if the Bulk Lead popup opens (e.g. via ?open_inquiry=1)
  useEffect(() => {
    if (eligible && showPopup && isPublicEngagementRoute) {
      window.dispatchEvent(new CustomEvent("sk:modal_opened", { detail: { source: "bulk_lead_popup" } }));
    }
  }, [eligible, showPopup, isPublicEngagementRoute]);

  if (!eligible || !showPopup || !isPublicEngagementRoute) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bulk Order and EPC Inquiry"
      data-bulk-lead-popup="true"
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-navy/75 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-3xl bg-gradient-to-br from-navy via-navy to-primary-700 text-white shadow-2xl border border-white/15 overflow-hidden relative my-auto">
        <button
          type="button"
          onClick={() => setShowPopup(false)}
          className="absolute right-4 top-4 z-20 rounded-full bg-white/15 p-2 text-white/85 hover:bg-white/25 hover:text-white cursor-pointer transition-colors"
          aria-label="Close popup"
        >
          <FiX className="text-lg" />
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[540px]">
          {/* Left Side: Solarkits Photo & Banner */}
          <div className="lg:col-span-5 relative flex flex-col justify-between p-7 sm:p-9 overflow-hidden border-b lg:border-b-0 lg:border-r border-white/15">
            <img
              src={solarHeroImg}
              alt="Solarkits Solar Kits"
              className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/85 to-primary-900/70 pointer-events-none" />

            <div className="relative z-10 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <img
                  src={solarkitsLogo}
                  alt="Solarkits"
                  className="h-9 w-auto object-contain bg-white rounded-xl px-3 py-1.5 shadow-md"
                />
              </div>

              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/20 px-3.5 py-1.5">
                <FiLayers className="text-accent text-xs" />
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-accent-200">
                  Bulk Order &amp; EPC Inquiry
                </span>
              </div>

              <h3 className="text-2xl sm:text-3xl font-extrabold leading-tight text-white">
                Want to Order Bulk Solar Kits? Send Query to Us
              </h3>

              <p className="text-xs sm:text-sm text-slate-200/90 leading-relaxed">
                Direct wholesale B2B pricing, pan-India fast dispatch &amp; dedicated BDE engineer assigned to your account.
              </p>
            </div>

            <div className="relative z-10 mt-6 pt-5 border-t border-white/15 space-y-2.5 text-xs text-slate-100">
              <div className="flex items-center gap-2.5">
                <FiCheckCircle className="text-emerald-400 shrink-0 text-sm" />
                <span>Direct 5% GST tax invoice credit with GSTIN</span>
              </div>
              <div className="flex items-center gap-2.5">
                <FiCheckCircle className="text-emerald-400 shrink-0 text-sm" />
                <span>Pan-India B2B Dispatch &amp; MNRE Empanelled Kits</span>
              </div>
            </div>
          </div>

          {/* Right Side: Live Bulk Lead Form */}
          <div className="lg:col-span-7 pt-14 pb-7 px-6 sm:px-8 flex items-center bg-navy/30">
            <div className="w-full">
              <EpcBulkLeadForm
                formKey="store_bulk_popup"
                source="solar-store-bulk-popup"
                buttonText="Send Bulk Query"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
