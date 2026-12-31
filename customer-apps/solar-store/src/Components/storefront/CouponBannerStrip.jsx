import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import {
  FiTag,
  FiArrowRight,
  FiZap,
  FiClock,
  FiCopy,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
} from "react-icons/fi";
import { useLanguage } from "@/i18n/LanguageContext";

function formatOfferBenefit(b, t) {
  const minR = Number(b.reward_range_min || 0);
  const maxR = Number(b.reward_range_max || 0);
  if (minR > 0 && maxR > minR) {
    return {
      headline: t("cbs_up_to", { amt: maxR.toLocaleString("en-IN") }),
      detail: `₹${minR.toLocaleString("en-IN")}–₹${maxR.toLocaleString("en-IN")}`,
    };
  }
  if (maxR > 0) {
    return {
      headline: `₹${maxR.toLocaleString("en-IN")}`,
      detail: t("cbs_max_off"),
    };
  }
  const val = Number(b.discount_value || 0);
  if (val > 0) {
    return b.discount_type === "percent" || b.discount_type === "percentage"
      ? { headline: t("cbs_pct_off", { val }), detail: t("cbs_special_deal") }
      : { headline: `₹${val.toLocaleString("en-IN")}`, detail: t("cbs_flat_off") };
  }
  return null;
}

export default function CouponBannerStrip() {
  const { t } = useLanguage();
  const [banners, setBanners] = useState([]);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const scrollRef = useRef(null);
  const isAuthenticated = useSelector((state) => state.auth_slice?.isAuthenticated);
  const navigate = useNavigate();

  // Strictly respects Offer Master visibility settings (display_as_banner + guest/login flags)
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

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener("resize", updateScrollButtons);
    return () => window.removeEventListener("resize", updateScrollButtons);
  }, [banners, updateScrollButtons]);

  const handleScroll = (direction) => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction === "left" ? -distance : distance, behavior: "smooth" });
  };

  const handleCopyCode = (e, code, id) => {
    e.stopPropagation();
    if (!code) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  if (!banners.length) return null;

  const isSingle = banners.length === 1;
  const isScrollable = banners.length > 3;

  const renderCouponCard = (b, compact = false) => {
    const loggedInNow = Boolean(isAuthenticated || isLoggedIn);
    const rawDest = (b.display_settings?.cta_destination || "").trim();
    const configuredDest =
      rawDest === "/login" ? "/auth/login" : rawDest === "/signup" ? "/auth/signup" : rawDest;
    const ctaLabel =
      b.display_settings?.cta_label ||
      (loggedInNow ? t("cbs_apply_shop") : t("cbs_login_avail"));
    let dest = configuredDest || (loggedInNow ? "/preconfigured-combo-kit" : "/auth/login");
    if (!loggedInNow && !["/auth/login", "/auth/signup", "/shop"].includes(dest)) {
      dest = `/auth/login?redirect=${encodeURIComponent(dest)}`;
    } else if (loggedInNow && ["/auth/login", "/auth/signup"].includes(dest)) {
      dest = "/preconfigured-combo-kit";
    }

    const benefit = formatOfferBenefit(b, t);
    const endDateStr = b.end_date
      ? new Date(b.end_date).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : null;
    const subtitle =
      b.banner_description?.trim() ||
      `${
        b.min_order_value > 0
          ? t("cbs_min_order_prefix", { amt: Number(b.min_order_value).toLocaleString("en-IN") })
          : ""
      }${endDateStr ? t("cbs_valid_till", { date: endDateStr }) : t("cbs_limited_offer")}`;

    return (
      <div
        key={b._id}
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#dd7e13] via-[#f49222] to-[#f9a94b] text-white shadow-md hover:shadow-lg transition-shadow border border-[#dd7e13]/40 flex ${
          compact ? "flex-col sm:flex-row items-stretch" : "flex-col sm:flex-row items-stretch"
        } h-full`}
      >
        {/* Subtle top shimmer line */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-white/75 to-transparent" />
        {/* Soft diagonal decorative shine */}
        <div className="pointer-events-none absolute -right-10 -top-10 w-36 h-36 rounded-full bg-white/10 blur-xl" />

        {/* Left Coupon Stub */}
        <div
          className={`relative shrink-0 flex flex-row sm:flex-col items-center justify-between sm:justify-center gap-2 px-4 py-3 sm:py-3.5 bg-gradient-to-br from-[#c96a08]/55 to-[#dd7e13]/30 border-b-2 sm:border-b-0 sm:border-r-2 border-dashed border-white/55 ${
            compact ? "sm:w-[132px]" : "sm:w-[175px]"
          }`}
        >
          {/* Perforation ticket notches matching page background */}
          <span
            aria-hidden="true"
            className="hidden sm:block absolute -top-2.5 -right-[11px] w-5 h-5 rounded-full bg-[var(--color-bg,#f8fafc)] border border-[#dd7e13]/20 z-10"
          />
          <span
            aria-hidden="true"
            className="hidden sm:block absolute -bottom-2.5 -right-[11px] w-5 h-5 rounded-full bg-[var(--color-bg,#f8fafc)] border border-[#dd7e13]/20 z-10"
          />

          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 border border-white/40 text-[9px] font-extrabold uppercase tracking-wider text-white">
              <FiZap size={9} className="animate-pulse" /> {t("cbs_coupon_badge")}
            </span>
          </div>

          <div className="text-right sm:text-center leading-tight">
            {benefit ? (
              <>
                <div className={`${compact ? "text-sm sm:text-base" : "text-base sm:text-lg"} font-black tracking-tight text-white drop-shadow-xs`}>
                  {benefit.headline}
                </div>
                <div className="text-[10px] font-bold text-amber-50/95 tracking-wide">
                  {benefit.detail}
                </div>
              </>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-white/20 border border-white/35 flex items-center justify-center mx-auto">
                <FiTag size={18} className="text-white" />
              </div>
            )}
          </div>
        </div>

        {/* Right Coupon Body */}
        <div
          className={`relative flex-1 min-w-0 flex flex-col justify-between gap-2.5 px-4 sm:px-5 py-3 sm:py-3.5 ${
            !compact ? "lg:flex-row lg:items-center" : ""
          }`}
        >
          {/* Outer subtle ticket edge notches */}
          <span
            aria-hidden="true"
            className="hidden sm:block absolute -left-2.5 top-1/2 -translate-y-1/2 w-2.5 h-5 rounded-r-full bg-white/15"
          />

          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#172554]/85 text-amber-100 border border-white/20 text-[9px] font-extrabold uppercase tracking-wider">
                <FiTag size={9} /> {t("cbs_live_offer")}
              </span>
              <span
                className={`${
                  compact ? "text-sm" : "text-sm sm:text-base"
                } font-black tracking-tight text-white leading-snug truncate`}
                title={b.banner_title || b.offer_name}
              >
                {b.banner_title || b.offer_name}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-white/95">
              <span className={`${compact ? "line-clamp-1" : "line-clamp-2"} font-medium`}>
                {subtitle}
              </span>
              {endDateStr && b.banner_description?.trim() && (
                <span className="inline-flex items-center gap-1 text-[10px] text-amber-50 font-bold bg-black/15 px-2 py-0.5 rounded-full whitespace-nowrap">
                  <FiClock size={10} /> {t("cbs_till_short", { date: endDateStr })}
                </span>
              )}
            </div>

            {b.coupon_code && (
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={(e) => handleCopyCode(e, b.coupon_code, b._id)}
                  title={t("cbs_copy_title")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white text-[#c96a08] border border-dashed border-[#c96a08] text-[11px] font-mono font-black tracking-widest shadow-xs hover:bg-amber-50 transition cursor-pointer"
                >
                  <span>{b.coupon_code}</span>
                  {copiedId === b._id ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-sans font-bold text-emerald-700">
                      <FiCheck size={11} /> {t("cbs_copied")}
                    </span>
                  ) : (
                    <FiCopy size={11} className="opacity-75" />
                  )}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate(dest)}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#172554] hover:bg-[#1e3a8a] text-white text-xs font-black shadow-md transition shrink-0 cursor-pointer ${
              compact ? "w-full sm:w-auto self-start" : "w-full sm:w-auto"
            }`}
          >
            <span className="truncate">{ctaLabel}</span>
            <FiArrowRight size={13} className="shrink-0" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="my-3 relative">
      {banners.length > 1 && (
        <div className="flex items-center justify-between mb-2 px-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-black text-[#c96a08] dark:text-[#f9a94b] uppercase tracking-wider">
            <FiTag size={13} />
            <span>{t("cbs_active_offers_count", { count: banners.length })}</span>
          </div>
          {isScrollable && (
            <div className="flex items-center gap-1.5">
              <span className="hidden sm:inline text-[11px] font-semibold text-text-secondary mr-1">
                {t("cbs_scroll_more")}
              </span>
              <button
                type="button"
                onClick={() => handleScroll("left")}
                disabled={!canScrollLeft}
                aria-label={t("cbs_scroll_left")}
                className="w-7 h-7 rounded-full bg-surface border border-border flex items-center justify-center text-text-primary hover:border-[#f49222] hover:text-[#dd7e13] disabled:opacity-35 disabled:cursor-not-allowed shadow-xs transition cursor-pointer"
              >
                <FiChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => handleScroll("right")}
                disabled={!canScrollRight}
                aria-label={t("cbs_scroll_right")}
                className="w-7 h-7 rounded-full bg-surface border border-border flex items-center justify-center text-text-primary hover:border-[#f49222] hover:text-[#dd7e13] disabled:opacity-35 disabled:cursor-not-allowed shadow-xs transition cursor-pointer"
              >
                <FiChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}

      {isSingle ? (
        <div>{renderCouponCard(banners[0], false)}</div>
      ) : isScrollable ? (
        <div
          ref={scrollRef}
          onScroll={updateScrollButtons}
          className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory pb-2 scrollbar-none"
        >
          {banners.map((b) => (
            <div
              key={b._id}
              className="snap-start shrink-0 w-[90%] sm:w-[48%] xl:w-[32.5%]"
            >
              {renderCouponCard(b, true)}
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`grid gap-3.5 ${
            banners.length === 2
              ? "grid-cols-1 lg:grid-cols-2"
              : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
          }`}
        >
          {banners.map((b) => renderCouponCard(b, banners.length >= 2))}
        </div>
      )}
    </div>
  );
}
