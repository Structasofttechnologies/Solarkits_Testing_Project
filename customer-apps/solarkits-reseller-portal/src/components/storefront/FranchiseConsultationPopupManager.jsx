import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { FiCheckCircle, FiLayers, FiX } from "react-icons/fi";
import PartnerConsultationForm from "./PartnerConsultationForm";
import solarkitsLogo from "../../assets/images/logo.png";
import solarKitPhoto from "../../assets/images/product_solar_kit.jpg";

const PUBLIC_FRANCHISE_ROUTES = new Set([
  "/",
  "/solarkits",
  "/store",
  "/products",
  "/franchise",
  "/franchise-plans",
  "/store-availability",
  "/eligibility",
  "/revenue-potential",
]);

/**
 * Displays the Partner Consultation popup every 1 minute on public franchise storefront routes
 * without auto-scrolling the page.
 */
export default function FranchiseConsultationPopupManager() {
  const location = useLocation();
  const [eligible, setEligible] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const suppressedRef = useRef(false);

  const isPublicRoute = PUBLIC_FRANCHISE_ROUTES.has(location.pathname);

  useEffect(() => {
    try {
      const hasToken = Boolean(localStorage.getItem("reseller_token"));
      const alreadySubmitted = localStorage.getItem("sk_franchise_lead_submitted") === "1";
      if (hasToken || alreadySubmitted) {
        suppressedRef.current = true;
        setEligible(false);
        setShowPopup(false);
        return;
      }
      suppressedRef.current = false;
      setEligible(true);
    } catch {
      setEligible(true);
    }
  }, [location.pathname]);

  useEffect(() => {
    const onLeadDone = () => {
      suppressedRef.current = true;
      setEligible(false);
      setShowPopup(false);
    };
    window.addEventListener("sk:franchise_lead_submitted", onLeadDone);
    return () => window.removeEventListener("sk:franchise_lead_submitted", onLeadDone);
  }, []);

  // Show Partner Consultation popup every 1 minute (60,000 ms) without auto-scrolling
  useEffect(() => {
    if (!eligible || suppressedRef.current || !isPublicRoute) return;

    const popupInterval = setInterval(() => {
      if (!suppressedRef.current) {
        setShowPopup(true);
      }
    }, 60000);

    return () => clearInterval(popupInterval);
  }, [eligible, isPublicRoute]);

  if (!eligible || !showPopup || !isPublicRoute) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-3xl bg-gradient-to-br from-[#162252] via-[#253880] to-[#1d2c66] text-white shadow-2xl border border-white/15 overflow-hidden relative my-auto">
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
              src={solarKitPhoto}
              alt="Solarkits Dealership"
              className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111b44] via-[#1b2b66]/85 to-[#162252]/75 pointer-events-none" />

            <div className="relative z-10 space-y-5">
              <div>
                <img
                  src={solarkitsLogo}
                  alt="Solarkits"
                  className="h-9 w-auto object-contain bg-white rounded-xl px-3 py-1.5 shadow-md"
                />
              </div>

              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/20 px-3.5 py-1.5">
                <FiLayers className="text-[#F49222] text-xs" />
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-200">
                  Priority B2B Desk
                </span>
              </div>

              <h3 className="text-2xl sm:text-3xl font-extrabold leading-tight text-white">
                Partner With Solarkits &amp; Launch Your Regional Store
              </h3>

              <p className="text-xs sm:text-sm text-slate-200/90 leading-relaxed">
                Have questions regarding state distribution, territory exclusivity, or container pricing? Our team will call you back within 2 hours.
              </p>
            </div>

            <div className="relative z-10 mt-6 pt-5 border-t border-white/15 space-y-2.5 text-xs text-slate-100">
              <div className="flex items-center gap-2.5">
                <FiCheckCircle className="text-emerald-400 shrink-0 text-sm" />
                <span>Exclusive district territory &amp; direct lead routing</span>
              </div>
              <div className="flex items-center gap-2.5">
                <FiCheckCircle className="text-emerald-400 shrink-0 text-sm" />
                <span>24–48 hr regional warehouse dispatch &amp; 12% GST ITC</span>
              </div>
            </div>
          </div>

          {/* Right Side: Live Partner Consultation Form */}
          <div className="lg:col-span-7 pt-14 pb-7 px-6 sm:px-8 flex items-center bg-black/15">
            <div className="w-full">
              <PartnerConsultationForm
                source="consultation_desk_popup"
                formKey="franchise_consultation_popup"
                compact
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
