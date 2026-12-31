import React, { useEffect, useState, useCallback } from "react";
import "../../styles/festivalAnimations.css";
import useSmartAutoRefresh from "../../hooks/useSmartAutoRefresh";
import SolarCartoonRunner, { FestivalAnimationLayerSet, getAnimationPlacements } from "./SolarCartoonRunner";

const formatValidityRangeIst = (startAt, endAt) => {
  const fmt = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
  };
  const s = fmt(startAt);
  const e = fmt(endAt);
  if (s && e) return `Valid: ${s} – ${e}`;
  if (e) return `Valid till ${e}`;
  if (s) return `From ${s}`;
  return "";
};

const API_BASE = String(import.meta.env.VITE_API_URL || "http://localhost:5000/api")
  .replace(/\/api\/?$/i, "")
  .replace(/\/+$/, "");

const DOTS = [
  { left: "4%", top: "20%", delay: "0s", bg: "#fde047" },
  { left: "16%", top: "68%", delay: "0.5s", bg: "#f9a8d4" },
  { left: "30%", top: "24%", delay: "1s", bg: "#7dd3fc" },
  { left: "46%", top: "70%", delay: "0.2s", bg: "#fde68a" },
  { left: "62%", top: "18%", delay: "1.2s", bg: "#86efac" },
  { left: "78%", top: "64%", delay: "0.7s", bg: "#fcd34d" },
  { left: "92%", top: "26%", delay: "1.5s", bg: "#bae6fd" },
];

const isLowEndDevice = () => {
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    return cores <= 2 || mem <= 2;
  } catch {
    return false;
  }
};

export default function FestivalAnnouncementBar({ site = "solar-store", isLoggedIn = false, onActiveChange }) {
  const [payload, setPayload] = useState(null);
  const [dismissedId, setDismissedId] = useState(null);
  const [copiedCode, setCopiedCode] = useState("");
  const [lowEnd] = useState(() => isLowEndDevice());

  const fetchActive = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/admin-api/website-content/public/active-festival?site=${encodeURIComponent(site)}&auth=${isLoggedIn ? "1" : "0"}`);
      if (!res.ok) return;
      const json = await res.json();
      if (typeof window !== "undefined") {
        window.__skActiveFestival = json;
        window.dispatchEvent(new CustomEvent("sk:active-festival", { detail: json }));
      }
      if (json?.active && json?.campaign?.strip?.enabled !== false) {
        try {
          const prev = sessionStorage.getItem(`sk_fest_dismissed_${site}`);
          if (prev === json.campaign.id) setDismissedId(json.campaign.id);
        } catch {}
        setPayload(json);
        onActiveChange?.(true, json);
      } else {
        setPayload(null);
        onActiveChange?.(false, null);
      }
    } catch {
      // silent non-blocking fallback
    }
  }, [site, isLoggedIn, onActiveChange]);

  useEffect(() => {
    fetchActive();
  }, [fetchActive]);

  useSmartAutoRefresh(["website_config", "coupons"], fetchActive, 120000);

  const visible = Boolean(payload?.active && payload?.campaign && dismissedId !== payload.campaign.id);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.style.setProperty("--sk-strip-height", visible ? "48px" : "0px");
    }
    return () => {
      if (typeof document !== "undefined") {
        document.documentElement.style.setProperty("--sk-strip-height", "0px");
      }
    };
  }, [visible]);

  if (!visible) return null;

  const { campaign, coupons = [] } = payload;
  const strip = campaign.strip || {};
  const anim = campaign.animation || {};
  const preset = anim.enabled && anim.preset && anim.preset !== "none" ? anim.preset : "none";
  const disableAnim = lowEnd && anim.disable_on_low_end !== false;
  const showParticles = !disableAnim && ["sparkles_confetti", "diya_festive", "snow_winter", "holi_burst"].includes(preset);
  const messages = Array.isArray(strip.messages) ? strip.messages.filter(Boolean) : [];

  const handleCopy = (code) => {
    if (!code) return;
    try {
      navigator.clipboard?.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(""), 1800);
    } catch {}
  };

  const renderDiscountLabel = (c) => {
    if (!c?.discount_value) return "";
    if (c.discount_type === "percent" || c.discount_type === "percentage") {
      return `${c.discount_value}% Off`;
    }
    if (c.discount_type === "per_kit") return `₹${c.discount_value}/kit Off`;
    return `₹${c.discount_value} Off`;
  };

  const validityText = strip.show_validity_date !== false ? formatValidityRangeIst(campaign.start_at, campaign.end_at) : "";
  const placements = getAnimationPlacements(anim);
  const showStripCartoon = !disableAnim && anim.cartoon_enabled && placements.includes("strip");

  const contentItems = (
    <>
      {messages.map((m, i) => (
        <span key={`m_${i}`} className="font-semibold">
          {m}
        </span>
      ))}
      {validityText && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border border-white/30 bg-black/25 text-white/95">
          {validityText}
        </span>
      )}
      {coupons.map((c) => {
        const label = renderDiscountLabel(c);
        if (c.locked_for_user) {
          return (
            <a
              key={c._id}
              href="/auth/login"
              title="Login to unlock this exclusive coupon code"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-amber-300/70 bg-amber-500/25 hover:bg-amber-500/35 text-amber-100 transition-colors"
            >
              <span>🔒 {c.banner_title || c.offer_name || "Exclusive Offer"}</span>
              {label && <span className="text-white font-black">{label}</span>}
              <span className="px-1.5 py-0.2 rounded bg-amber-300 text-slate-900 text-[9px] font-black uppercase">Login to Unlock</span>
            </a>
          );
        }
        return (
          <button
            key={c._id}
            type="button"
            onClick={() => handleCopy(c.coupon_code)}
            title={c.is_checkout_only ? "Click to copy — apply at checkout" : "Click to copy coupon code"}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black border border-white/40 bg-white/15 hover:bg-white/25 transition-colors cursor-pointer"
            style={{ color: strip.accent_color || "#fbbf24" }}
          >
            <span>{c.coupon_code || c.banner_title || c.offer_name}</span>
            {label && <span className="text-white/95 font-bold">{label}</span>}
            {c.is_checkout_only && <span className="text-[9px] px-1 rounded bg-white/20 text-white font-semibold">Checkout</span>}
            {copiedCode === c.coupon_code && <span className="text-emerald-300 text-[10px]">Copied!</span>}
          </button>
        );
      })}
      {strip.cta_label && strip.cta_url && (
        <a
          href={strip.cta_url}
          className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white text-slate-900 font-bold text-[11px] hover:opacity-90"
        >
          {strip.cta_label} →
        </a>
      )}
    </>
  );

  return (
    <div
      className={`sk-fest-strip ${!disableAnim && preset !== "none" ? `sk-anim-${preset} sk-intensity-${anim.intensity || "subtle"}` : ""} ${disableAnim ? "sk-low-end" : ""}`}
      style={{
        background: strip.bg_style || "linear-gradient(90deg, #0f172a, #253880, #b45309)",
        color: strip.text_color || "#ffffff",
      }}
      role="region"
      aria-label={campaign.name || "Announcement"}
    >
      {showParticles && (
        <div className="sk-fest-particles" aria-hidden="true">
          {DOTS.map((d, idx) => (
            <span
              key={idx}
              className="sk-fest-dot"
              style={{
                left: d.left,
                top: d.top,
                animationDelay: d.delay,
                background: preset === "snow_winter" ? "#fff" : d.bg,
              }}
            />
          ))}
        </div>
      )}
      <div className="sk-fest-content px-3 sm:px-8 py-1.5 flex items-center justify-center text-xs">
        <div className={strip.scroll_mode === "marquee" ? "sk-fest-marquee-track" : "flex flex-wrap items-center justify-center gap-3"}>
          {contentItems}
          {strip.scroll_mode === "marquee" && <span aria-hidden="true" className="inline-flex items-center gap-8">{contentItems}</span>}
        </div>
      </div>
      {!disableAnim && <FestivalAnimationLayerSet anim={anim} placement="strip" variant="strip" />}
      {strip.dismissible !== false && (
        <button
          type="button"
          onClick={() => {
            setDismissedId(campaign.id);
            try {
              sessionStorage.setItem(`sk_fest_dismissed_${site}`, campaign.id);
            } catch {}
          }}
          aria-label="Dismiss announcement"
          className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 cursor-pointer text-sm font-bold"
        >
          ×
        </button>
      )}
    </div>
  );
}
