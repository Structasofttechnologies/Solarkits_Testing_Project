import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { FiTag, FiArrowRight, FiZap, FiClock } from "react-icons/fi";

function formatOfferBenefit(b) {
  const minR = Number(b.reward_range_min || 0);
  const maxR = Number(b.reward_range_max || 0);
  if (minR > 0 && maxR > minR) {
    return `Up to ₹${maxR.toLocaleString("en-IN")} (₹${minR.toLocaleString("en-IN")}–₹${maxR.toLocaleString("en-IN")})`;
  }
  if (maxR > 0) return `Up to ₹${maxR.toLocaleString("en-IN")} OFF`;
  const val = Number(b.discount_value || 0);
  if (val > 0) {
    return b.discount_type === "percentage"
      ? `${val}% OFF`
      : `Flat ₹${val.toLocaleString("en-IN")} OFF`;
  }
  return null;
}

export default function CouponBannerStrip() {
  const [banners, setBanners] = useState([]);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const isAuthenticated = useSelector((state) => state.auth_slice?.isAuthenticated);
  const navigate = useNavigate();

  const fetchBanners = useCallback(() => {
    axiosInstance
      .get("/india/v1/shop/banners/coupons")
      .then((res) => {
        if (res.data?.success) {
          setBanners(res.data.banners || []);
          setIsLoggedIn(Boolean(res.data.is_logged_in));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners, isAuthenticated]);

  useSmartAutoRefresh(["coupons"], fetchBanners);

  if (!banners.length) return null;

  return (
    <div className="space-y-2.5 my-3">
      {banners.map((b) => {
        const loggedInNow = Boolean(isAuthenticated || isLoggedIn);
        const rawDest = (b.display_settings?.cta_destination || "").trim();
        const configuredDest = rawDest === "/login" ? "/auth/login" : rawDest === "/signup" ? "/auth/signup" : rawDest;
        const ctaLabel =
          b.display_settings?.cta_label ||
          (loggedInNow ? "Apply Coupon & Shop" : "Login to Avail");
        let dest = configuredDest || (loggedInNow ? "/preconfigured-combo-kit" : "/auth/login");
        if (!loggedInNow && !["/auth/login", "/auth/signup", "/shop"].includes(dest)) {
          dest = `/auth/login?redirect=${encodeURIComponent(dest)}`;
        } else if (loggedInNow && ["/auth/login", "/auth/signup"].includes(dest)) {
          dest = "/preconfigured-combo-kit";
        }
        const benefitText = formatOfferBenefit(b);
        const endDateStr = b.end_date
          ? new Date(b.end_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
          : null;
        const subtitle =
          b.banner_description?.trim() ||
          `${b.min_order_value > 0 ? `Min order ₹${Number(b.min_order_value).toLocaleString("en-IN")} • ` : ""}${endDateStr ? `Valid till ${endDateStr}` : "Limited Period Solar Offer"}`;

        return (
          <div
            key={b._id}
            className="relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-gradient-to-r from-[#172554] via-[#1E3A8A] to-[#253880] text-white shadow-md border border-amber-400/30"
          >
            {/* Subtle animated top highlight */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-transparent opacity-80" />

            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="p-2.5 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 shrink-0 relative">
                <FiTag size={18} />
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400" />
              </div>

              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/40 text-[10px] font-extrabold uppercase tracking-wider">
                    <FiZap size={10} className="animate-pulse" /> Live Offer
                  </span>
                  <span className="text-sm sm:text-base font-black tracking-tight truncate">
                    {b.banner_title || b.offer_name}
                  </span>
                  {benefitText && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 text-[11px] font-extrabold">
                      {benefitText}
                    </span>
                  )}
                  {b.coupon_code && (
                    <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/25 text-[11px] font-mono font-bold tracking-wider">
                      {b.coupon_code}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-blue-100/90">
                  <span>{subtitle}</span>
                  {endDateStr && b.banner_description?.trim() && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-200/90 font-semibold">
                      <FiClock size={11} /> Valid till {endDateStr}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(dest)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black shadow-sm transition shrink-0 cursor-pointer"
            >
              {ctaLabel} <FiArrowRight size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
