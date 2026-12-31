import React, { useState, useEffect, useMemo } from "react";
import { FaPlus, FaTrash, FaCopy, FaSave, FaBullhorn, FaCheckCircle, FaClock, FaBan, FaEye, FaUpload, FaSyncAlt } from "react-icons/fa";
import {
  getFestivalConfig,
  updateFestivalConfig,
  getLiveOffersForFestivalPicker,
  uploadWebsiteImage,
  uploadFestivalAnimation,
} from "@/api/websiteContentApi";
import SolarCartoonRunner, { FestivalAnimationLayerSet, getAnimationPlacements } from "./SolarCartoonRunner";
import "./festivalAnimations.css";

const MOTION_MODES = [
  { key: "walk_across", label: "Walk Across (Left → Right)" },
  { key: "diag_bl_to_tr", label: "Rocket: Bottom-Left → Top-Right Corner" },
  { key: "diag_br_to_tl", label: "Rocket: Bottom-Right → Top-Left Corner" },
  { key: "corner_bl", label: "Fixed Corner: Bottom-Left" },
  { key: "corner_br", label: "Fixed Corner: Bottom-Right" },
  { key: "corner_tl", label: "Fixed Corner: Top-Left" },
  { key: "corner_tr", label: "Fixed Corner: Top-Right" },
  { key: "float_sway", label: "Gentle Float / Sway (Center)" },
  { key: "full_loop", label: "Full-Width Static / Loop Center" },
  { key: "custom_pos", label: "Custom Fixed Position (X / Y)" },
];

const PLACEMENT_OPTIONS = [
  { key: "strip", label: "Announcement Strip (Top Bar)" },
  { key: "hero_overlay", label: "Over Hero Banner (Corner-to-Corner)" },
  { key: "hero_bottom", label: "Below Hero Banner (Track)" },
  { key: "footer_top", label: "Footer Top (Track)" },
];

const FESTIVAL_THEME_OPTIONS = [
  { key: "new_year", label: "New Year (Rockets / Snow / Gold)" },
  { key: "diwali", label: "Diwali (Diyas / Sky Rockets / Saffron)" },
  { key: "holi", label: "Holi (Pichkari / Gulal / Rainbow)" },
  { key: "christmas", label: "Christmas (Trees / Snow / Red & Green)" },
  { key: "tricolor", label: "Republic / Independence Day (Tricolor)" },
  { key: "sale", label: "Big Sale (Navy & Gold Shimmer)" },
  { key: "custom", label: "Custom Theme" },
];

const createAnimLayer = (overrides = {}) => ({
  id: `layer_${Date.now()}_${Math.floor(Math.random() * 999)}`,
  label: overrides.label || "Animation Layer",
  enabled: true,
  source_type: overrides.source_type || "preset",
  preset: overrides.preset || "solar_tech_walk",
  custom_asset_url: overrides.custom_asset_url || "",
  custom_asset_type: overrides.custom_asset_type || "image",
  placement: overrides.placement || "hero_overlay",
  motion_mode: overrides.motion_mode || "walk_across",
  size_px: overrides.size_px ?? (overrides.placement === "strip" ? 32 : 64),
  speed_sec: overrides.speed_sec ?? 14,
  pos_x_pct: overrides.pos_x_pct ?? 50,
  pos_y_mode: overrides.pos_y_mode || "bottom",
  pos_y_offset_px: overrides.pos_y_offset_px ?? 0,
  flip_x: Boolean(overrides.flip_x),
  festival_theme: overrides.festival_theme || "new_year",
  headline_text: overrides.headline_text || "",
  banner_text: overrides.banner_text || "",
  cta_url: overrides.cta_url || "",
});

const getCouponVisibilityTags = (offer) => {
  const ds = offer?.display_settings || {};
  const asBanner = Boolean(ds.display_as_banner);
  const showOutside = Boolean(ds.display_outside_login);
  const showInside = Boolean(ds.display_inside_epc_login);
  const tags = [];
  if (showOutside && showInside) {
    tags.push({ label: "Guest + Login", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" });
  } else if (showInside && !showOutside) {
    tags.push({ label: "Login Only", cls: "bg-amber-50 text-amber-800 border-amber-300" });
  } else if (showOutside && !showInside) {
    tags.push({ label: "Guest Only", cls: "bg-sky-50 text-sky-700 border-sky-200" });
  } else {
    tags.push({ label: "Hidden on Banners", cls: "bg-slate-100 text-slate-600 border-slate-300" });
  }
  tags.push(
    asBanner
      ? { label: "Banner", cls: "bg-blue-50 text-blue-700 border-blue-200" }
      : { label: "Checkout List", cls: "bg-violet-50 text-violet-700 border-violet-200" }
  );
  return tags;
};

const CARTOON_PRESETS = [
  { key: "none", label: "None" },
  { key: "full_width_rocket_fireworks_ny", label: "FULL-WIDTH: Rocket Fireworks + Dynamic Title (New Year / Diwali / Xmas / Sale)" },
  { key: "full_width_holi_pichkari", label: "FULL-WIDTH: Holi Pichkari Streams + Gulal Splashes + Dynamic Title" },
  { key: "full_width_solar_xmas_crew", label: "FULL-WIDTH: Theme Lights + Crew Fitting Solar Across Bar (All Festivals)" },
  { key: "solar_tech_walk", label: "Single Cartoon: Solar Tech Walking with Panel" },
  { key: "rooftop_installers", label: "Single Cartoon: Rooftop Solar Installer Crew" },
  { key: "solar_delivery_crew", label: "Single Cartoon: Solar Delivery Van & Panels" },
  { key: "rocket_firework_burst", label: "Single Cartoon: Rocket & Firework Burst" },
];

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

const SITE_OPTIONS = [
  { key: "solar-kits", label: "SolarKits Main Website (solarkits.in)" },
  { key: "solar-store", label: "Solar Store (store.solarkits.in)" },
  { key: "franchise", label: "Franchise Website (franchise.solarkits.in)" },
];

const ANIMATION_PRESETS = [
  { key: "none", label: "None (Clean Static)" },
  { key: "shimmer_glow", label: "Shimmer Glow (Big Sale Style)" },
  { key: "sparkles_confetti", label: "Sparkles & Confetti (New Year)" },
  { key: "diya_festive", label: "Warm Festive Glow (Diwali)" },
  { key: "snow_winter", label: "Gentle Snowfall (Winter / New Year)" },
  { key: "tricolor_ribbon", label: "Tricolor Ribbon (Republic / Independence)" },
  { key: "holi_burst", label: "Pastel Burst (Holi / Spring)" },
];

const GRADIENT_PRESETS = [
  { label: "Royal Gold Sale", value: "linear-gradient(90deg, #0f172a, #253880, #b45309)" },
  { label: "Midnight New Year", value: "linear-gradient(90deg, #090d16, #1e3a8a, #312e81)" },
  { label: "Festive Saffron", value: "linear-gradient(90deg, #9a3412, #ea580c, #d97706)" },
  { label: "Emerald Mega Deal", value: "linear-gradient(90deg, #064e3b, #047857, #0f766e)" },
  { label: "Crimson Flash", value: "linear-gradient(90deg, #7f1d1d, #be123c, #b45309)" },
  { label: "Tricolor Accent", value: "linear-gradient(90deg, #ea580c, #1e3a8a, #15803d)" },
];

const PREVIEW_DOTS = [
  { left: "4%", top: "20%", delay: "0s", bg: "#fde047" },
  { left: "14%", top: "68%", delay: "0.4s", bg: "#f9a8d4" },
  { left: "26%", top: "25%", delay: "0.9s", bg: "#7dd3fc" },
  { left: "41%", top: "70%", delay: "0.2s", bg: "#fde68a" },
  { left: "58%", top: "18%", delay: "1.1s", bg: "#86efac" },
  { left: "73%", top: "64%", delay: "0.6s", bg: "#fcd34d" },
  { left: "86%", top: "28%", delay: "1.4s", bg: "#f9a8d4" },
  { left: "94%", top: "62%", delay: "0.8s", bg: "#bae6fd" },
];

const toIstInputValue = (isoStr) => {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 16);
};

const fromIstInputValue = (val) => {
  if (!val) return null;
  const d = new Date(`${val}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const createEmptyCampaign = () => ({
  id: `fest_${Date.now()}`,
  name: "",
  festival_theme: "sale",
  enabled: true,
  targets: ["solar-kits", "solar-store", "franchise"],
  start_at: new Date().toISOString(),
  end_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  priority: 1,
  strip: {
    enabled: true,
    dismissible: true,
    show_validity_date: true,
    scroll_mode: "marquee",
    messages: [""],
    linked_offer_ids: [],
    auto_append_active_coupons: true,
    cta_label: "Explore Offers",
    cta_url: "https://store.solarkits.in/shop",
    bg_style: GRADIENT_PRESETS[0].value,
    text_color: "#ffffff",
    accent_color: "#fbbf24",
  },
  animation: {
    enabled: true,
    preset: "shimmer_glow",
    intensity: "subtle",
    target_surfaces: ["strip", "coupon_card"],
    disable_on_low_end: true,
    cartoon_enabled: false,
    cartoon_preset: "none",
    cartoon_position: "both",
    motion_mode: "walk_across",
    size_px: 56,
    speed_sec: 20,
    pos_x_pct: 50,
    pos_y_mode: "bottom",
    pos_y_offset_px: 0,
    flip_x: false,
    placements: ["strip", "hero_bottom", "footer_top"],
    layers: [],
  },
  banners: {
    enabled: false,
    display_mode: "replace_hero",
    sites: {
      "solar-kits": { image_url: "", cta_url: "", alt: "" },
      "solar-store": { image_url: "", cta_url: "", alt: "" },
      franchise: { image_url: "", cta_url: "", alt: "" },
    },
  },
  hero_ribbon: {
    enabled: false,
    badge_text: "",
    headline: "",
    subtext: "",
  },
});

const getCampaignStatus = (c) => {
  if (!c?.enabled) return { label: "Disabled", cls: "bg-slate-100 text-slate-600 border-slate-300", icon: <FaBan className="w-3 h-3" /> };
  const now = Date.now();
  const s = c.start_at ? new Date(c.start_at).getTime() : 0;
  const e = c.end_at ? new Date(c.end_at).getTime() : Infinity;
  if (s && s > now) return { label: "Scheduled", cls: "bg-amber-50 text-amber-700 border-amber-300", icon: <FaClock className="w-3 h-3" /> };
  if (e && e < now) return { label: "Expired", cls: "bg-rose-50 text-rose-700 border-rose-300", icon: <FaBan className="w-3 h-3" /> };
  return { label: "Live Now", cls: "bg-emerald-50 text-emerald-700 border-emerald-300", icon: <FaCheckCircle className="w-3 h-3" /> };
};

export default function FestivalBannersConfig() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [campaigns, setCampaigns] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [offers, setOffers] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const [uploadingSite, setUploadingSite] = useState(null);
  const [uploadingAnim, setUploadingAnim] = useState(null); // layerId or "legacy"

  const getCampaignLayers = (anim = {}) => {
    if (Array.isArray(anim.layers)) return anim.layers;
    return [];
  };

  const handleAddLayer = (overrides = {}) => {
    updateSelected((c) => {
      const existing = getCampaignLayers(c.animation);
      const seeded = existing.length === 0 && c.animation?.cartoon_enabled && (c.animation?.source_type === "custom_upload" ? c.animation?.custom_asset_url : c.animation?.cartoon_preset && c.animation?.cartoon_preset !== "none")
        ? getAnimationPlacements(c.animation).map((pl) => createAnimLayer({
            label: `Migrated ${pl}`,
            source_type: c.animation.source_type || "preset",
            preset: c.animation.cartoon_preset || "solar_tech_walk",
            custom_asset_url: c.animation.custom_asset_url || "",
            custom_asset_type: c.animation.custom_asset_type || "image",
            placement: pl,
            motion_mode: c.animation.motion_mode || "walk_across",
            size_px: c.animation.size_px || (pl === "strip" ? 32 : 56),
            speed_sec: c.animation.speed_sec || 14,
            pos_x_pct: c.animation.pos_x_pct ?? 50,
            pos_y_mode: c.animation.pos_y_mode || "bottom",
            pos_y_offset_px: c.animation.pos_y_offset_px ?? 0,
            flip_x: Boolean(c.animation.flip_x),
          }))
        : existing;
      if (seeded.length >= 12) {
        setFeedback({ type: "error", text: "Maximum 12 animation layers per campaign." });
        return c;
      }
      return {
        ...c,
        animation: {
          ...c.animation,
          cartoon_enabled: true,
          layers: [...seeded, createAnimLayer(overrides)],
        },
      };
    });
  };

  const updateLayer = (layerId, patch) => {
    updateSelected((c) => ({
      ...c,
      animation: {
        ...c.animation,
        layers: getCampaignLayers(c.animation).map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
      },
    }));
  };

  const duplicateLayer = (layer) => {
    updateSelected((c) => {
      const cur = getCampaignLayers(c.animation);
      if (cur.length >= 12) return c;
      return {
        ...c,
        animation: {
          ...c.animation,
          layers: [...cur, { ...layer, id: `layer_${Date.now()}_${Math.floor(Math.random() * 999)}`, label: `${layer.label || "Layer"} (Copy)` }],
        },
      };
    });
  };

  const removeLayer = (layerId) => {
    updateSelected((c) => ({
      ...c,
      animation: {
        ...c.animation,
        layers: getCampaignLayers(c.animation).filter((l) => l.id !== layerId),
      },
    }));
  };

  const handleLayerAnimationUpload = async (layerId, file) => {
    if (!file || !selectedId) return;
    if (file.size > 1 * 1024 * 1024) {
      setFeedback({ type: "error", text: "Animation file must be 1 MB or smaller (old-PC safe)." });
      return;
    }
    setUploadingAnim(layerId);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("animation", file);
      const res = await uploadFestivalAnimation(fd);
      const uploadedUrl = res?.data?.url || res?.url || "";
      const assetType = res?.data?.asset_type || (/\.webm$/i.test(file.name) ? "video" : "image");
      if (!uploadedUrl) throw new Error("No animation URL returned from upload");
      updateLayer(layerId, {
        enabled: true,
        source_type: "custom_upload",
        custom_asset_url: uploadedUrl,
        custom_asset_type: assetType,
      });
      setFeedback({ type: "success", text: "Animation uploaded to this layer! Adjust placement/motion & click \"Save & Go Live\"." });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || err.message || "Animation upload failed." });
    } finally {
      setUploadingAnim(null);
    }
  };

  const handleAnimationUpload = async (file) => {
    if (!file || !selectedId) return;
    if (file.size > 1 * 1024 * 1024) {
      setFeedback({ type: "error", text: "Animation file must be 1 MB or smaller (old-PC safe)." });
      return;
    }
    setUploadingAnim("legacy");
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("animation", file);
      const res = await uploadFestivalAnimation(fd);
      const uploadedUrl = res?.data?.url || res?.url || "";
      const assetType = res?.data?.asset_type || (/\.webm$/i.test(file.name) ? "video" : "image");
      if (!uploadedUrl) throw new Error("No animation URL returned from upload");
      updateSelected((c) => ({
        ...c,
        animation: {
          ...c.animation,
          cartoon_enabled: true,
          source_type: "custom_upload",
          custom_asset_url: uploadedUrl,
          custom_asset_type: assetType,
          placements: getAnimationPlacements(c.animation).length > 0 ? getAnimationPlacements(c.animation) : ["strip", "hero_bottom", "footer_top"],
        },
      }));
      setFeedback({ type: "success", text: "Custom animation uploaded! Choose placements & click \"Save & Go Live\"." });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || err.message || "Animation upload failed." });
    } finally {
      setUploadingAnim(null);
    }
  };

  const togglePlacement = (key) => {
    updateSelected((c) => {
      const cur = getAnimationPlacements(c.animation);
      const next = cur.includes(key) ? cur.filter((p) => p !== key) : [...cur, key];
      return {
        ...c,
        animation: { ...c.animation, placements: next },
      };
    });
  };

  const handleBannerUpload = async (siteKey, file) => {
    if (!file || !selectedId) return;
    setUploadingSite(siteKey);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await uploadWebsiteImage(fd);
      const uploadedUrl = res?.data?.url || res?.url || "";
      if (!uploadedUrl) throw new Error("No image URL returned from upload");
      updateSelected((c) => ({
        ...c,
        banners: {
          enabled: true,
          display_mode: c.banners?.display_mode || "replace_hero",
          sites: {
            "solar-kits": c.banners?.sites?.["solar-kits"] || { image_url: "", cta_url: "", alt: "" },
            "solar-store": c.banners?.sites?.["solar-store"] || { image_url: "", cta_url: "", alt: "" },
            franchise: c.banners?.sites?.franchise || { image_url: "", cta_url: "", alt: "" },
            [siteKey]: {
              ...(c.banners?.sites?.[siteKey] || {}),
              image_url: uploadedUrl,
            },
          },
        },
      }));
      setFeedback({ type: "success", text: `Uploaded temporary festival banner for ${siteKey}. Click "Save & Go Live" to publish.` });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || err.message || "Banner upload failed." });
    } finally {
      setUploadingSite(null);
    }
  };

  const updateSiteBannerField = (siteKey, field, val) => {
    updateSelected((c) => ({
      ...c,
      banners: {
        enabled: c.banners?.enabled ?? false,
        display_mode: c.banners?.display_mode || "replace_hero",
        sites: {
          "solar-kits": c.banners?.sites?.["solar-kits"] || { image_url: "", cta_url: "", alt: "" },
          "solar-store": c.banners?.sites?.["solar-store"] || { image_url: "", cta_url: "", alt: "" },
          franchise: c.banners?.sites?.franchise || { image_url: "", cta_url: "", alt: "" },
          [siteKey]: {
            ...(c.banners?.sites?.[siteKey] || {}),
            [field]: val,
          },
        },
      },
    }));
  };

  useEffect(() => {
    let mounted = true;
    Promise.all([
      getFestivalConfig().catch(() => null),
      getLiveOffersForFestivalPicker().catch(() => null),
    ]).then(([cfgRes, offerRes]) => {
      if (!mounted) return;
      const cfg = cfgRes?.data || { enabled: true, campaigns: [] };
      setGlobalEnabled(cfg.enabled !== false);
      const list = Array.isArray(cfg.campaigns) ? cfg.campaigns : [];
      setCampaigns(list);
      if (list.length > 0) setSelectedId(list[0].id);

      const rawOffers = offerRes?.data?.offers || offerRes?.offers || offerRes?.data || [];
      if (Array.isArray(rawOffers)) {
        setOffers(rawOffers.filter((o) => o && !o.is_campaign_only && o.status !== "expired"));
      }
      setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  const selected = useMemo(
    () => campaigns.find((c) => c.id === selectedId) || null,
    [campaigns, selectedId]
  );

  const updateSelected = (updater) => {
    setCampaigns((prev) =>
      prev.map((c) => (c.id === selectedId ? updater(c) : c))
    );
  };

  const handleAdd = () => {
    const next = createEmptyCampaign();
    setCampaigns((prev) => [next, ...prev]);
    setSelectedId(next.id);
    setFeedback(null);
  };

  const handleDuplicate = (camp) => {
    const copy = {
      ...JSON.parse(JSON.stringify(camp)),
      id: `fest_${Date.now()}`,
      name: `${camp.name || "Untitled"} (Copy)`,
      enabled: false,
    };
    setCampaigns((prev) => [copy, ...prev]);
    setSelectedId(copy.id);
  };

  const handleDelete = (id) => {
    setCampaigns((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await updateFestivalConfig({ enabled: globalEnabled, campaigns });
      const savedList = res?.data?.campaigns || campaigns;
      setCampaigns(savedList);
      setFeedback({ type: "success", text: "Saved & pushed live to all targeted websites!" });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || err.message || "Failed to save configuration." });
    } finally {
      setSaving(false);
    }
  };

  const toggleTarget = (siteKey) => {
    updateSelected((c) => {
      const has = c.targets.includes(siteKey);
      return { ...c, targets: has ? c.targets.filter((k) => k !== siteKey) : [...c.targets, siteKey] };
    });
  };

  const toggleOffer = (offerId) => {
    updateSelected((c) => {
      const cur = c.strip?.linked_offer_ids || [];
      const has = cur.includes(offerId);
      return {
        ...c,
        strip: { ...c.strip, linked_offer_ids: has ? cur.filter((id) => id !== offerId) : [...cur, offerId] },
      };
    });
  };

  const linkedPreviewCoupons = useMemo(() => {
    if (!selected) return [];
    const ids = new Set(selected.strip?.linked_offer_ids || []);
    return offers.filter((o) => ids.has(String(o._id)));
  }, [selected, offers]);

  if (loading) {
    return <div className="p-8 text-sm text-text-secondary">Loading Festival &amp; Sale Banner configuration...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <FaBullhorn className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary">Festival, Sale &amp; Announcement Strips</h2>
            <p className="text-xs text-text-secondary">
              Launch animated announcement banners linked to live coupons across SolarKits, Solar Store, and Franchise websites.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-text-primary px-3 py-2 rounded-xl border border-border bg-surface-hover cursor-pointer">
            <input
              type="checkbox"
              checked={globalEnabled}
              onChange={(e) => setGlobalEnabled(e.target.checked)}
              className="rounded accent-primary"
            />
            Master Switch {globalEnabled ? "ON" : "OFF"}
          </label>
          <button
            type="button"
            onClick={handleAdd}
            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <FaPlus className="w-3 h-3" /> New Festival Banner
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-primary hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <FaSave className="w-3 h-3" /> {saving ? "Publishing..." : "Save & Go Live"}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-bold border ${
            feedback.type === "success"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-rose-50 text-rose-800 border-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Live Preview Strip */}
      {selected && selected.strip?.enabled !== false && (
        <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-xs">
          <div className="px-4 py-2 border-b border-border flex items-center gap-2 text-[11px] font-bold text-text-secondary uppercase tracking-wider">
            <FaEye className="w-3 h-3" /> Live Strip Preview (Exact CSS Animation)
          </div>
          <div
            className={`sk-fest-strip ${
              selected.animation?.enabled && selected.animation?.preset !== "none"
                ? `sk-anim-${selected.animation.preset} sk-intensity-${selected.animation.intensity || "subtle"}`
                : ""
            }`}
            style={{ background: selected.strip?.bg_style, color: selected.strip?.text_color || "#fff" }}
          >
            {selected.animation?.enabled &&
              ["sparkles_confetti", "diya_festive", "snow_winter", "holi_burst"].includes(selected.animation.preset) && (
                <div className="sk-fest-particles">
                  {PREVIEW_DOTS.map((d, i) => (
                    <span
                      key={i}
                      className="sk-fest-dot"
                      style={{
                        left: d.left,
                        top: d.top,
                        animationDelay: d.delay,
                        background: selected.animation.preset === "snow_winter" ? "#fff" : d.bg,
                      }}
                    />
                  ))}
                </div>
              )}
            <div className="sk-fest-content px-4 py-2 flex items-center justify-center gap-4 text-xs font-semibold">
              <div className={selected.strip?.scroll_mode === "marquee" ? "sk-fest-marquee-track" : "flex flex-wrap items-center justify-center gap-3"}>
                {(selected.strip?.messages?.filter(Boolean).length > 0
                  ? selected.strip.messages.filter(Boolean)
                  : ["Enter your announcement message below..."]
                ).map((m, idx) => (
                  <span key={idx}>{m}</span>
                ))}
                {selected.strip?.show_validity_date !== false && formatValidityRangeIst(selected.start_at, selected.end_at) && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-white/30 bg-black/25 text-white/95 inline-flex items-center gap-1">
                    <FaClock className="w-2.5 h-2.5" /> {formatValidityRangeIst(selected.start_at, selected.end_at)}
                  </span>
                )}
                {linkedPreviewCoupons.map((o) => (
                  <span
                    key={o._id}
                    className="px-2 py-0.5 rounded-full text-[11px] font-black border border-white/40 bg-white/15"
                    style={{ color: selected.strip?.accent_color || "#fbbf24" }}
                  >
                    {o.coupon_code || o.offer_name}
                  </span>
                ))}
                {selected.strip?.cta_label && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-slate-900 font-bold text-[11px]">
                    {selected.strip.cta_label} →
                  </span>
                )}
              </div>
            </div>
            <FestivalAnimationLayerSet anim={selected.animation} placement="strip" variant="strip" />
          </div>
        </div>
      )}

      {/* Main Split Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Campaign List */}
        <div className="lg:col-span-4 space-y-2.5">
          {campaigns.length === 0 ? (
            <div className="bg-surface border border-dashed border-border rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-bold text-text-primary">No festival banners configured yet</p>
              <p className="text-xs text-text-secondary">
                Click &quot;New Festival Banner&quot; to create a New Year, Diwali, Holi, or Big Sale banner with live coupon links.
              </p>
            </div>
          ) : (
            campaigns.map((c) => {
              const st = getCampaignStatus(c);
              const isSel = c.id === selectedId;
              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-all space-y-2 ${
                    isSel ? "bg-primary/5 border-primary shadow-sm" : "bg-surface border-border hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-sm text-text-primary truncate">{c.name || "Untitled Festival Campaign"}</div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 shrink-0 ${st.cls}`}>
                      {st.icon} {st.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(c.targets || []).map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded bg-surface-hover text-[10px] font-semibold text-text-secondary">
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-text-secondary pt-1">
                    <span>Animation: <strong>{c.animation?.preset || "none"}</strong></span>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => handleDuplicate(c)} title="Duplicate" className="p-1 hover:text-primary cursor-pointer">
                        <FaCopy className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => handleDelete(c.id)} title="Delete" className="p-1 hover:text-rose-600 cursor-pointer">
                        <FaTrash className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Editor */}
        {selected && (
          <div className="lg:col-span-8 bg-surface border border-border rounded-2xl p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">Campaign / Festival Name</label>
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) => updateSelected((c) => ({ ...c, name: e.target.value }))}
                  placeholder="e.g. New Year Solar Sale 2027"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-sm"
                />
              </div>
              <div className="flex items-end gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.enabled !== false}
                    onChange={(e) => updateSelected((c) => ({ ...c, enabled: e.target.checked }))}
                  />
                  Campaign Active
                </label>
                <div className="flex-1">
                  <label className="text-[11px] font-bold uppercase text-text-secondary">Priority</label>
                  <input
                    type="number"
                    min={1}
                    value={selected.priority || 1}
                    onChange={(e) => updateSelected((c) => ({ ...c, priority: Number(e.target.value || 1) }))}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">Start Date &amp; Time (IST)</label>
                <input
                  type="datetime-local"
                  value={toIstInputValue(selected.start_at)}
                  onChange={(e) => updateSelected((c) => ({ ...c, start_at: fromIstInputValue(e.target.value) }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">End Date &amp; Time (IST)</label>
                <input
                  type="datetime-local"
                  value={toIstInputValue(selected.end_at)}
                  onChange={(e) => updateSelected((c) => ({ ...c, end_at: fromIstInputValue(e.target.value) }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-sm"
                />
              </div>
            </div>

            {/* Target Sites */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase text-text-secondary">Show On Websites</div>
              <div className="flex flex-wrap gap-2">
                {SITE_OPTIONS.map((site) => (
                  <label
                    key={site.key}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                      selected.targets.includes(site.key)
                        ? "bg-primary/10 border-primary text-primary"
                        : "bg-surface-hover border-border text-text-secondary"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.targets.includes(site.key)}
                      onChange={() => toggleTarget(site.key)}
                    />
                    {site.label}
                  </label>
                ))}
              </div>
            </div>

            {/* Strip Messages */}
            <div className="space-y-2 pt-2 border-t border-border">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-bold uppercase text-text-secondary">Top Strip Announcement Messages</div>
                <button
                  type="button"
                  onClick={() => updateSelected((c) => ({ ...c, strip: { ...c.strip, messages: [...(c.strip?.messages || []), ""] } }))}
                  className="text-xs font-bold text-primary hover:underline cursor-pointer"
                >
                  + Add Line
                </button>
              </div>
              {(selected.strip?.messages || []).map((msg, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    value={msg}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateSelected((c) => {
                        const arr = [...(c.strip?.messages || [])];
                        arr[idx] = val;
                        return { ...c, strip: { ...c.strip, messages: arr } };
                      });
                    }}
                    placeholder="e.g. Happy New Year 2027! Extra savings on 3kW–10kW Solar Combo Kits"
                    className="flex-1 px-3 py-2 rounded-xl border border-border bg-background text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSelected((c) => ({
                        ...c,
                        strip: { ...c.strip, messages: (c.strip?.messages || []).filter((_, i) => i !== idx) },
                      }))
                    }
                    className="px-2.5 rounded-xl border border-border text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <FaTrash className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-bold uppercase text-text-secondary">Scroll Mode</label>
                  <select
                    value={selected.strip?.scroll_mode || "marquee"}
                    onChange={(e) => updateSelected((c) => ({ ...c, strip: { ...c.strip, scroll_mode: e.target.value } }))}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  >
                    <option value="marquee">Scrolling Marquee</option>
                    <option value="static">Static Centered</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase text-text-secondary">CTA Label</label>
                  <input
                    type="text"
                    value={selected.strip?.cta_label || ""}
                    onChange={(e) => updateSelected((c) => ({ ...c, strip: { ...c.strip, cta_label: e.target.value } }))}
                    placeholder="Shop Sale"
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase text-text-secondary">CTA URL</label>
                  <input
                    type="text"
                    value={selected.strip?.cta_url || ""}
                    onChange={(e) => updateSelected((c) => ({ ...c, strip: { ...c.strip, cta_url: e.target.value } }))}
                    placeholder="https://store.solarkits.in/shop"
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.strip?.show_validity_date !== false}
                    onChange={(e) => updateSelected((c) => ({ ...c, strip: { ...c.strip, show_validity_date: e.target.checked } }))}
                  />
                  Show offer dates in strip ({formatValidityRangeIst(selected.start_at, selected.end_at) || "Set Start/End"})
                </label>
              </div>
            </div>

            {/* Animation & Theme */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-border">
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">Animation Preset</label>
                <select
                  value={selected.animation?.preset || "none"}
                  onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, preset: e.target.value, enabled: e.target.value !== "none" } }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                >
                  {ANIMATION_PRESETS.map((p) => (
                    <option key={p.key} value={p.key}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">Banner Gradient Preset</label>
                <select
                  value={GRADIENT_PRESETS.some((g) => g.value === selected.strip?.bg_style) ? selected.strip.bg_style : "custom"}
                  onChange={(e) => {
                    if (e.target.value !== "custom") {
                      updateSelected((c) => ({ ...c, strip: { ...c.strip, bg_style: e.target.value } }));
                    }
                  }}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                >
                  {GRADIENT_PRESETS.map((g) => (
                    <option key={g.label} value={g.value}>{g.label}</option>
                  ))}
                  <option value="custom">Custom CSS</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold uppercase text-text-secondary">Intensity</label>
                <select
                  value={selected.animation?.intensity || "subtle"}
                  onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, intensity: e.target.value } }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                >
                  <option value="subtle">Subtle (Recommended)</option>
                  <option value="medium">Medium</option>
                </select>
              </div>
            </div>

            {/* Cute Solar Cartoon / Custom Festival Animation Section */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] font-bold uppercase text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.animation?.cartoon_enabled)}
                    onChange={(e) => updateSelected((c) => {
                      const curPlacements = getAnimationPlacements(c.animation);
                      return {
                        ...c,
                        animation: {
                          ...c.animation,
                          cartoon_enabled: e.target.checked,
                          source_type: c.animation?.source_type || "preset",
                          cartoon_preset: e.target.checked && (!c.animation?.cartoon_preset || c.animation?.cartoon_preset === "none")
                            ? "solar_tech_walk"
                            : (c.animation?.cartoon_preset || "none"),
                          placements: curPlacements.length > 0 ? curPlacements : ["strip", "hero_bottom", "footer_top"],
                        },
                      };
                    })}
                  />
                  Festival Cartoon / Custom Character Animation (Strip, Banner &amp; Footer)
                </label>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  Old-PC Safe • PNG / GIF / WebP / WebM
                </span>
              </div>
              {/* Multi-Layer Different Animations per Placement */}
              <div className="space-y-3 p-3 rounded-xl border border-primary/25 bg-primary/5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-text-primary">
                      Multiple Independent Animations (Alag-Alag Jagah Alag Animation)
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      Strip, Over Hero Banner (corner-to-corner rocket), Below Hero Banner, aur Footer par alag GIF/Cartoon set karo.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "New Year Rockets (Over Banner)",
                        placement: "hero_overlay",
                        source_type: "preset",
                        preset: "full_width_rocket_fireworks_ny",
                        festival_theme: "new_year",
                        motion_mode: "full_loop",
                        size_px: 80,
                        speed_sec: 8,
                        headline_text: "HAPPY NEW YEAR 2027!",
                        banner_text: "New Offers Are Waiting — Login & Unlock!",
                        cta_url: "/auth/login",
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + New Year Rockets
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "Diwali Rockets & Diyas (Over Banner)",
                        placement: "hero_overlay",
                        source_type: "preset",
                        preset: "full_width_rocket_fireworks_ny",
                        festival_theme: "diwali",
                        motion_mode: "full_loop",
                        size_px: 80,
                        speed_sec: 8,
                        headline_text: "HAPPY DIWALI!",
                        banner_text: "Festival of Lights Offers — Login & Win!",
                        cta_url: "/auth/login",
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Diwali Rockets &amp; Diyas
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "Holi Pichkari & Gulal (Over Banner)",
                        placement: "hero_overlay",
                        source_type: "preset",
                        preset: "full_width_holi_pichkari",
                        festival_theme: "holi",
                        motion_mode: "full_loop",
                        size_px: 80,
                        speed_sec: 7,
                        headline_text: "HAPPY HOLI!",
                        banner_text: "Rangon Bhari Solar Offers — Login & Unlock!",
                        cta_url: "/auth/login",
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Holi Pichkari &amp; Gulal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "Christmas / Winter Crew (Below Banner)",
                        placement: "hero_bottom",
                        source_type: "preset",
                        preset: "full_width_solar_xmas_crew",
                        festival_theme: "christmas",
                        motion_mode: "full_loop",
                        size_px: 86,
                        speed_sec: 16,
                        headline_text: "MERRY CHRISTMAS!",
                        banner_text: "Festive Solar Deals Are Live!",
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Xmas Crew &amp; Trees
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "Full-Width Crew (Footer Top)",
                        placement: "footer_top",
                        source_type: "preset",
                        preset: "full_width_solar_xmas_crew",
                        festival_theme: "new_year",
                        motion_mode: "full_loop",
                        size_px: 86,
                        speed_sec: 18,
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Footer Crew
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({
                        label: "Top Strip Lights & Crew",
                        placement: "strip",
                        source_type: "preset",
                        preset: "full_width_solar_xmas_crew",
                        festival_theme: "new_year",
                        motion_mode: "full_loop",
                        size_px: 32,
                        speed_sec: 14,
                      })}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Strip Lights &amp; Crew
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLayer({ label: `Layer ${getCampaignLayers(selected.animation).length + 1}` })}
                      className="px-2.5 py-1.5 rounded-lg bg-primary hover:opacity-90 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FaPlus className="w-2.5 h-2.5" /> Custom Layer
                    </button>
                  </div>
                </div>

                {getCampaignLayers(selected.animation).length > 0 && (
                  <div className="space-y-3">
                    {getCampaignLayers(selected.animation).map((layer, lIdx) => (
                      <div key={layer.id || lIdx} className="p-3 rounded-xl border border-border bg-background space-y-3 shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                            <input
                              type="checkbox"
                              checked={layer.enabled !== false}
                              onChange={(e) => updateLayer(layer.id, { enabled: e.target.checked })}
                              title="Show / Hide this layer"
                            />
                            <input
                              type="text"
                              value={layer.label || ""}
                              onChange={(e) => updateLayer(layer.id, { label: e.target.value })}
                              placeholder={`Layer ${lIdx + 1} Name`}
                              className="px-2.5 py-1 rounded-lg border border-border bg-surface text-xs font-bold flex-1"
                            />
                            <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-bold shrink-0">
                              {PLACEMENT_OPTIONS.find((p) => p.key === layer.placement)?.label || layer.placement}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => duplicateLayer(layer)} title="Duplicate Layer" className="p-1.5 rounded-lg border border-border hover:text-primary cursor-pointer">
                              <FaCopy className="w-3 h-3" />
                            </button>
                            <button type="button" onClick={() => removeLayer(layer.id)} title="Delete Layer" className="p-1.5 rounded-lg border border-border text-rose-600 hover:bg-rose-50 cursor-pointer">
                              <FaTrash className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Where to Show</label>
                            <select
                              value={layer.placement || "hero_overlay"}
                              onChange={(e) => updateLayer(layer.id, { placement: e.target.value })}
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
                            >
                              {PLACEMENT_OPTIONS.map((p) => (
                                <option key={p.key} value={p.key}>{p.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Animation Type</label>
                            <select
                              value={layer.source_type || "preset"}
                              onChange={(e) => updateLayer(layer.id, { source_type: e.target.value })}
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
                            >
                              <option value="preset">Built-in Cartoon / Rocket</option>
                              <option value="custom_upload">Upload Custom GIF / PNG / WebP / WebM</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Motion / Corner Path</label>
                            <select
                              value={layer.motion_mode || "walk_across"}
                              onChange={(e) => updateLayer(layer.id, { motion_mode: e.target.value })}
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
                            >
                              {MOTION_MODES.map((m) => (
                                <option key={m.key} value={m.key}>{m.label}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {(layer.source_type || "preset") === "preset" ? (
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Built-in Scene</label>
                            <select
                              value={layer.preset || "solar_tech_walk"}
                              onChange={(e) => updateLayer(layer.id, { preset: e.target.value })}
                              className="mt-1 w-full md:w-1/2 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                            >
                              {CARTOON_PRESETS.filter((p) => p.key !== "none").map((p) => (
                                <option key={p.key} value={p.key}>{p.label}</option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            {layer.custom_asset_url ? (
                              <div className="flex items-center gap-2.5 p-1.5 rounded-lg border border-border bg-surface">
                                {layer.custom_asset_type === "video" ? (
                                  <video src={layer.custom_asset_url} autoPlay muted loop playsInline className="h-11 w-auto rounded" />
                                ) : (
                                  <img src={layer.custom_asset_url} alt={layer.label || "Animation"} className="h-11 w-auto rounded object-contain" />
                                )}
                                <button
                                  type="button"
                                  onClick={() => updateLayer(layer.id, { custom_asset_url: "" })}
                                  className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold hover:bg-rose-700 cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            ) : (
                              <label className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-surface py-2 px-3 cursor-pointer hover:border-primary/60">
                                <FaUpload className="w-3.5 h-3.5 text-primary" />
                                <span className="text-xs font-bold text-text-primary">
                                  {uploadingAnim === layer.id ? "Uploading..." : "Upload GIF / PNG / WebP / WebM (max 1 MB)"}
                                </span>
                                <input
                                  type="file"
                                  accept=".png,.gif,.webp,.webm,image/png,image/gif,image/webp,video/webm"
                                  className="hidden"
                                  disabled={uploadingAnim === layer.id}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleLayerAnimationUpload(layer.id, f);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Height ({layer.size_px ?? 56}px)</label>
                            <input
                              type="range"
                              min={28}
                              max={160}
                              value={layer.size_px ?? 56}
                              onChange={(e) => updateLayer(layer.id, { size_px: Number(e.target.value) })}
                              className="mt-1.5 w-full accent-primary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Speed ({layer.speed_sec ?? 14}s)</label>
                            <input
                              type="range"
                              min={4}
                              max={40}
                              value={layer.speed_sec ?? 14}
                              onChange={(e) => updateLayer(layer.id, { speed_sec: Number(e.target.value) })}
                              className="mt-1.5 w-full accent-primary"
                            />
                          </div>
                          <div className="flex items-end gap-3 pb-1">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(layer.flip_x)}
                                onChange={(e) => updateLayer(layer.id, { flip_x: e.target.checked })}
                              />
                              Flip Left / Right
                            </label>
                          </div>
                        </div>

                        {layer.motion_mode === "custom_pos" && (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-border/60">
                            <div>
                              <label className="text-[10px] font-bold uppercase text-text-secondary">X Position ({layer.pos_x_pct ?? 50}%)</label>
                              <input
                                type="range"
                                min={0}
                                max={95}
                                value={layer.pos_x_pct ?? 50}
                                onChange={(e) => updateLayer(layer.id, { pos_x_pct: Number(e.target.value) })}
                                className="mt-1.5 w-full accent-primary"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold uppercase text-text-secondary">Vertical Align</label>
                              <select
                                value={layer.pos_y_mode || "bottom"}
                                onChange={(e) => updateLayer(layer.id, { pos_y_mode: e.target.value })}
                                className="mt-1 w-full px-2.5 py-1 rounded-lg border border-border bg-surface text-xs"
                              >
                                <option value="top">Top</option>
                                <option value="center">Center</option>
                                <option value="bottom">Bottom</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-bold uppercase text-text-secondary">Y Offset ({layer.pos_y_offset_px ?? 0}px)</label>
                              <input
                                type="range"
                                min={-40}
                                max={40}
                                value={layer.pos_y_offset_px ?? 0}
                                onChange={(e) => updateLayer(layer.id, { pos_y_offset_px: Number(e.target.value) })}
                                className="mt-1.5 w-full accent-primary"
                              />
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Festival Theme</label>
                            <select
                              value={layer.festival_theme || "new_year"}
                              onChange={(e) => {
                                const th = e.target.value;
                                updateLayer(layer.id, {
                                  festival_theme: th,
                                  ...(th === "holi" && layer.preset === "full_width_rocket_fireworks_ny"
                                    ? { preset: "full_width_holi_pichkari" }
                                    : {}),
                                });
                              }}
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
                            >
                              {FESTIVAL_THEME_OPTIONS.map((t) => (
                                <option key={t.key} value={t.key}>{t.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Main Title (Dynamic)</label>
                            <input
                              type="text"
                              value={layer.headline_text || ""}
                              onChange={(e) => updateLayer(layer.id, { headline_text: e.target.value })}
                              placeholder="e.g. HAPPY DIWALI! / HAPPY HOLI!"
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Sub Offer Text (Dynamic)</label>
                            <input
                              type="text"
                              value={layer.banner_text || ""}
                              onChange={(e) => updateLayer(layer.id, { banner_text: e.target.value })}
                              placeholder="e.g. New Offers Are Waiting — Login!"
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-text-secondary">Click URL (Optional)</label>
                            <input
                              type="text"
                              value={layer.cta_url || ""}
                              onChange={(e) => updateLayer(layer.id, { cta_url: e.target.value })}
                              placeholder="/auth/login or /shop"
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                            />
                          </div>
                        </div>

                        <div className="rounded-xl border border-border bg-gradient-to-r from-[#0d1e3a] via-[#4a0e1b] to-[#0d1e3a] px-2 pt-2 pb-1 overflow-hidden relative" style={{ minHeight: layer.motion_mode?.startsWith("diag_") ? "136px" : undefined }}>
                          <div className="text-[10px] font-semibold text-white/70 mb-1">
                            Layer Preview ({layer.placement === "hero_overlay" ? "Over Hero Banner" : layer.placement === "strip" ? "Strip" : layer.placement === "footer_top" ? "Footer Top" : "Below Banner"} • {layer.festival_theme || "new_year"})
                          </div>
                          <SolarCartoonRunner
                            preset={layer.preset || "solar_tech_walk"}
                            sourceType={layer.source_type || "preset"}
                            customAssetUrl={layer.custom_asset_url || ""}
                            customAssetType={layer.custom_asset_type || "image"}
                            motionMode={layer.motion_mode || "walk_across"}
                            sizePx={Math.min(72, layer.size_px || 56)}
                            speedSec={Math.min(12, layer.speed_sec || 8)}
                            posXPct={layer.pos_x_pct ?? 50}
                            posYMode={layer.pos_y_mode || "bottom"}
                            posYOffsetPx={layer.pos_y_offset_px ?? 0}
                            flipX={Boolean(layer.flip_x)}
                            festivalTheme={layer.festival_theme || "new_year"}
                            headlineText={layer.headline_text || ""}
                            bannerText={layer.banner_text || ""}
                            ctaUrl=""
                            variant="preview"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {getCampaignLayers(selected.animation).length === 0 && selected.animation?.cartoon_enabled && (
                <div className="space-y-3 p-3 rounded-xl border border-border bg-surface-hover/40">
                  <div className="flex flex-wrap gap-2">
                    {[
                      { key: "preset", label: "Built-in Solar Cartoon" },
                      { key: "custom_upload", label: "Upload Custom Festival Animation" },
                    ].map((src) => {
                      const activeSrc = (selected.animation?.source_type || "preset") === src.key;
                      return (
                        <button
                          key={src.key}
                          type="button"
                          onClick={() => updateSelected((c) => ({ ...c, animation: { ...c.animation, source_type: src.key } }))}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                            activeSrc ? "bg-primary text-white border-primary" : "bg-background text-text-secondary border-border"
                          }`}
                        >
                          {src.label}
                        </button>
                      );
                    })}
                  </div>

                  {(selected.animation?.source_type || "preset") === "preset" ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold uppercase text-text-secondary">Cartoon Character Scene</label>
                        <select
                          value={selected.animation?.cartoon_preset || "solar_tech_walk"}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, cartoon_preset: e.target.value } }))}
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                        >
                          {CARTOON_PRESETS.filter((p) => p.key !== "none").map((p) => (
                            <option key={p.key} value={p.key}>{p.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold uppercase text-text-secondary">Motion Style</label>
                        <select
                          value={selected.animation?.motion_mode || "walk_across"}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, motion_mode: e.target.value } }))}
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                        >
                          {MOTION_MODES.map((m) => (
                            <option key={m.key} value={m.key}>{m.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        {selected.animation?.custom_asset_url ? (
                          <div className="flex items-center gap-3 p-2 rounded-xl border border-border bg-background">
                            {selected.animation.custom_asset_type === "video" ? (
                              <video src={selected.animation.custom_asset_url} autoPlay muted loop playsInline className="h-12 w-auto rounded" />
                            ) : (
                              <img src={selected.animation.custom_asset_url} alt="Uploaded animation" className="h-12 w-auto rounded object-contain" />
                            )}
                            <button
                              type="button"
                              onClick={() => updateSelected((c) => ({ ...c, animation: { ...c.animation, custom_asset_url: "" } }))}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 cursor-pointer flex items-center gap-1"
                            >
                              <FaTrash className="w-2.5 h-2.5" /> Remove
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-background py-3 px-4 cursor-pointer hover:border-primary/60 transition-colors">
                            <FaUpload className="w-4 h-4 text-primary" />
                            <div className="text-left">
                              <div className="text-xs font-bold text-text-primary">{uploadingAnim ? "Uploading..." : "Upload Festival Animation"}</div>
                              <div className="text-[10px] text-text-secondary">PNG, GIF, animated WebP, or WebM (max 1 MB)</div>
                            </div>
                            <input
                              type="file"
                              accept=".png,.gif,.webp,.webm,image/png,image/gif,image/webp,video/webm"
                              className="hidden"
                              disabled={uploadingAnim === "legacy"}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleAnimationUpload(f);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[11px] font-bold uppercase text-text-secondary">Motion Style</label>
                          <select
                            value={selected.animation?.motion_mode || "walk_across"}
                            onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, motion_mode: e.target.value } }))}
                            className="mt-1 w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
                          >
                            {MOTION_MODES.map((m) => (
                              <option key={m.key} value={m.key}>{m.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold uppercase text-text-secondary">Height ({selected.animation?.size_px || 56}px)</label>
                          <input
                            type="range"
                            min={28}
                            max={120}
                            value={selected.animation?.size_px || 56}
                            onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, size_px: Number(e.target.value) } }))}
                            className="mt-2 w-full accent-primary"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold uppercase text-text-secondary">Walk Speed ({selected.animation?.speed_sec || 20}s)</label>
                          <input
                            type="range"
                            min={8}
                            max={40}
                            value={selected.animation?.speed_sec || 20}
                            onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, speed_sec: Number(e.target.value) } }))}
                            className="mt-2 w-full accent-primary"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Position & Orientation Controls (Strip, Banner & Footer) */}
                  <div className="p-2.5 rounded-xl border border-border bg-background space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase text-text-secondary">Position &amp; Orientation Controls</span>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selected.animation?.flip_x)}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, flip_x: e.target.checked } }))}
                        />
                        Flip Left / Right
                      </label>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-text-secondary">Vertical Align</label>
                        <select
                          value={selected.animation?.pos_y_mode || "bottom"}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, pos_y_mode: e.target.value } }))}
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                        >
                          <option value="top">Top</option>
                          <option value="center">Center</option>
                          <option value="bottom">Bottom</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold uppercase text-text-secondary">
                            Vertical Offset ({selected.animation?.pos_y_offset_px ?? 0}px)
                          </label>
                          <span className="text-[10px] text-text-secondary">- Up / + Down</span>
                        </div>
                        <input
                          type="range"
                          min={-40}
                          max={40}
                          value={selected.animation?.pos_y_offset_px ?? 0}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, pos_y_offset_px: Number(e.target.value) } }))}
                          className="mt-2 w-full accent-primary"
                        />
                      </div>
                    </div>
                    {selected.animation?.motion_mode === "custom_pos" && (
                      <div className="space-y-1.5 pt-1 border-t border-border/60">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[10px] font-bold uppercase text-text-secondary">
                            Horizontal Position ({selected.animation?.pos_x_pct ?? 50}%)
                          </label>
                          <div className="flex items-center gap-1.5">
                            {[
                              { label: "Left 5%", val: 5 },
                              { label: "Center 50%", val: 50 },
                              { label: "Right 95%", val: 95 },
                            ].map((qp) => (
                              <button
                                key={qp.val}
                                type="button"
                                onClick={() => updateSelected((c) => ({ ...c, animation: { ...c.animation, pos_x_pct: qp.val } }))}
                                className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                                  (selected.animation?.pos_x_pct ?? 50) === qp.val
                                    ? "bg-primary text-white border-primary"
                                    : "bg-surface text-text-secondary border-border hover:border-primary/50"
                                }`}
                              >
                                {qp.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={95}
                          value={selected.animation?.pos_x_pct ?? 50}
                          onChange={(e) => updateSelected((c) => ({ ...c, animation: { ...c.animation, pos_x_pct: Number(e.target.value) } }))}
                          className="w-full accent-primary"
                        />
                      </div>
                    )}
                  </div>

                  {/* Multi-select Placement Checkboxes */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase text-text-secondary">Show Animation On</div>
                    <div className="flex flex-wrap gap-2">
                      {PLACEMENT_OPTIONS.map((pl) => {
                        const checked = getAnimationPlacements(selected.animation).includes(pl.key);
                        return (
                          <label
                            key={pl.key}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                              checked ? "bg-primary/10 border-primary text-primary" : "bg-background border-border text-text-secondary"
                            }`}
                          >
                            <input type="checkbox" checked={checked} onChange={() => togglePlacement(pl.key)} />
                            {pl.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 px-3 pt-2 pb-1 overflow-hidden">
                    <div className="text-[10px] font-semibold text-white/70 mb-1">Mini Live Preview</div>
                    <SolarCartoonRunner
                      preset={selected.animation?.cartoon_preset || "solar_tech_walk"}
                      sourceType={selected.animation?.source_type || "preset"}
                      customAssetUrl={selected.animation?.custom_asset_url || ""}
                      customAssetType={selected.animation?.custom_asset_type || "image"}
                      motionMode={selected.animation?.motion_mode || "walk_across"}
                      sizePx={selected.animation?.size_px || 56}
                      speedSec={selected.animation?.speed_sec || 20}
                      posXPct={selected.animation?.pos_x_pct ?? 50}
                      posYMode={selected.animation?.pos_y_mode || "bottom"}
                      posYOffsetPx={selected.animation?.pos_y_offset_px ?? 0}
                      flipX={Boolean(selected.animation?.flip_x)}
                      variant="preview"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Temporary Per-Website Festival Hero Banners */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] font-bold uppercase text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.banners?.enabled)}
                    onChange={(e) => updateSelected((c) => ({
                      ...c,
                      banners: {
                        ...(c.banners || { display_mode: "replace_hero", sites: {} }),
                        enabled: e.target.checked,
                      },
                    }))}
                  />
                  Temporary Festival Hero Banners (Per Website — Auto-reverts after End Date)
                </label>
                {selected.banners?.enabled && (
                  <select
                    value={selected.banners?.display_mode || "replace_hero"}
                    onChange={(e) => updateSelected((c) => ({
                      ...c,
                      banners: { ...c.banners, display_mode: e.target.value },
                    }))}
                    className="px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-semibold"
                  >
                    <option value="replace_hero">Replace Hero During Festival</option>
                    <option value="prepend_slide">Show Above Normal Hero</option>
                  </select>
                )}
              </div>

              {selected.banners?.enabled && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {SITE_OPTIONS.map((site) => {
                    const siteBanner = selected.banners?.sites?.[site.key] || {};
                    const isUploading = uploadingSite === site.key;
                    return (
                      <div key={site.key} className="p-3 rounded-xl border border-border bg-background space-y-2">
                        <div className="text-[11px] font-bold text-text-primary">{site.label}</div>
                        {siteBanner.image_url ? (
                          <div className="relative rounded-lg overflow-hidden border border-border bg-slate-900 aspect-[16/7]">
                            <img src={siteBanner.image_url} alt={siteBanner.alt || site.label} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => updateSiteBannerField(site.key, "image_url", "")}
                              className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-rose-600 text-white text-[10px] hover:bg-rose-700 cursor-pointer"
                              title="Remove banner"
                            >
                              <FaTrash className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-surface-hover/50 py-5 px-2 text-center cursor-pointer hover:border-primary/60 transition-colors">
                            <FaUpload className="w-4 h-4 text-primary" />
                            <span className="text-[11px] font-semibold text-text-primary">
                              {isUploading ? "Uploading..." : "Upload Festival Banner"}
                            </span>
                            <span className="text-[10px] text-text-secondary">JPG / PNG / WebP (16:9 recommended)</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              disabled={isUploading}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleBannerUpload(site.key, f);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                        <input
                          type="text"
                          value={siteBanner.cta_url || ""}
                          onChange={(e) => updateSiteBannerField(site.key, "cta_url", e.target.value)}
                          placeholder="Optional click URL (e.g. /shop)"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-[11px]"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Live Coupon Picker */}
            <div className="space-y-2 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase text-text-secondary">
                  <span>Link Live Store Coupons</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-bold normal-case inline-flex items-center gap-1">
                    <FaSyncAlt className="w-2 h-2" /> Live from Offer Master
                  </span>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.strip?.auto_append_active_coupons)}
                    onChange={(e) => updateSelected((c) => ({ ...c, strip: { ...c.strip, auto_append_active_coupons: e.target.checked } }))}
                  />
                  Auto-append active public banner coupons
                </label>
              </div>
              {offers.length === 0 ? (
                <p className="text-xs text-text-secondary italic">No active public store coupons found in Offer Master.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto p-2 rounded-xl border border-border bg-background">
                  {offers.map((o) => {
                    const checked = (selected.strip?.linked_offer_ids || []).includes(String(o._id));
                    const visTags = getCouponVisibilityTags(o);
                    return (
                      <label
                        key={o._id}
                        className={`p-2 rounded-lg border text-xs font-semibold flex flex-col gap-1 cursor-pointer transition-colors ${
                          checked ? "bg-emerald-50 border-emerald-400 text-emerald-900" : "bg-surface border-border text-text-secondary hover:border-primary/40"
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <input type="checkbox" checked={checked} onChange={() => toggleOffer(String(o._id))} />
                          <span className="truncate font-bold text-text-primary">{o.coupon_code || o.offer_name}</span>
                          <span className="text-[10px] opacity-80 shrink-0">
                            ({o.discount_type === "percent" || o.discount_type === "percentage" ? `${o.discount_value}%` : `₹${o.discount_value}`})
                          </span>
                        </span>
                        <span className="flex flex-wrap gap-1 pl-5">
                          {visTags.map((tg) => (
                            <span key={tg.label} className={`px-1.5 py-0.5 rounded border text-[9px] font-bold leading-none ${tg.cls}`}>
                              {tg.label}
                            </span>
                          ))}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Hero Ribbon */}
            <div className="space-y-2 pt-2 border-t border-border">
              <label className="flex items-center gap-2 text-[11px] font-bold uppercase text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(selected.hero_ribbon?.enabled)}
                  onChange={(e) => updateSelected((c) => ({ ...c, hero_ribbon: { ...c.hero_ribbon, enabled: e.target.checked } }))}
                />
                Optional Hero Offer Line (1–2 lines below main banner)
              </label>
              {selected.hero_ribbon?.enabled && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={selected.hero_ribbon?.badge_text || ""}
                    onChange={(e) => updateSelected((c) => ({ ...c, hero_ribbon: { ...c.hero_ribbon, badge_text: e.target.value } }))}
                    placeholder="Badge (e.g. New Year Special)"
                    className="px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                  <input
                    type="text"
                    value={selected.hero_ribbon?.headline || ""}
                    onChange={(e) => updateSelected((c) => ({ ...c, hero_ribbon: { ...c.hero_ribbon, headline: e.target.value } }))}
                    placeholder="Headline promo line"
                    className="px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                  <input
                    type="text"
                    value={selected.hero_ribbon?.subtext || ""}
                    onChange={(e) => updateSelected((c) => ({ ...c, hero_ribbon: { ...c.hero_ribbon, subtext: e.target.value } }))}
                    placeholder="Short subtext"
                    className="px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
