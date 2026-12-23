import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import axios from "axios";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { motion, AnimatePresence } from "framer-motion";
import {
  FiGrid,
  FiSearch,
  FiX,
  FiImage,
  FiVideo,
  FiPlay,
  FiChevronRight,
  FiChevronDown,
  FiLayers,
  FiSun,
  FiZap,
  FiHome,
  FiBriefcase,
  FiAlertCircle,
  FiBox,
  FiShoppingBag,
} from "react-icons/fi";
import { MdOutlineFactory, MdAgriculture } from "react-icons/md";
import Navbar from "../landingPage/Navbar";
import Footer from "../landingPage/Footer";
import MediaLightbox from "../../Components/MediaLightbox";
import Seo from "../../Components/Seo";
import { useLanguage } from "../../i18n/LanguageContext";

const rawApiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000";
const API_BASE = rawApiUrl.replace(/\/api\/?$/, "");

// ─── Helpers ──────────────────────────────────────────────────────────────────
const INDUSTRY_ICON_MAP = {
  residential: FiHome,
  commercial: FiBriefcase,
  industrial: MdOutlineFactory,
  agricultural: MdAgriculture,
  "solar farm": FiSun,
  hybrid: FiZap,
};

function getIndustryIcon(name = "") {
  const lower = name.toLowerCase();
  for (const [key, Icon] of Object.entries(INDUSTRY_ICON_MAP)) {
    if (lower.includes(key)) return Icon;
  }
  return FiGrid;
}

const INDUSTRY_COLOR_PALETTE = [
  { bg: "bg-blue-50 dark:bg-blue-900/20", icon: "text-blue-600 dark:text-blue-400", accent: "bg-blue-600", ring: "ring-blue-400", badge: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300" },
  { bg: "bg-amber-50 dark:bg-amber-900/20", icon: "text-amber-600 dark:text-amber-400", accent: "bg-amber-500", ring: "ring-amber-400", badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300" },
  { bg: "bg-emerald-50 dark:bg-emerald-900/20", icon: "text-emerald-600 dark:text-emerald-400", accent: "bg-emerald-600", ring: "ring-emerald-400", badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300" },
  { bg: "bg-violet-50 dark:bg-violet-900/20", icon: "text-violet-600 dark:text-violet-400", accent: "bg-violet-600", ring: "ring-violet-400", badge: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300" },
  { bg: "bg-rose-50 dark:bg-rose-900/20", icon: "text-rose-600 dark:text-rose-400", accent: "bg-rose-500", ring: "ring-rose-400", badge: "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300" },
  { bg: "bg-cyan-50 dark:bg-cyan-900/20", icon: "text-cyan-600 dark:text-cyan-400", accent: "bg-cyan-600", ring: "ring-cyan-400", badge: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300" },
];
function getPalette(index) {
  return INDUSTRY_COLOR_PALETTE[index % INDUSTRY_COLOR_PALETTE.length];
}

// ─── Content Card ─────────────────────────────────────────────────────────────
function ContentCard({ item, palette, onOpen, t }) {
  const [imgErr, setImgErr] = useState(false);
  const primaryMedia = item.media?.find((m) => m.is_primary) || item.media?.[0];
  const thumb = !imgErr && (primaryMedia?.thumbnail_url || primaryMedia?.url || item.thumbnail);
  const isVideo =
    item.content_type === "VIDEO" ||
    item.content_type === "EXPLAINER_VIDEO" ||
    item.content_type === "VIDEO_SLIDER" ||
    Boolean(item.video_url) ||
    Boolean(item.media?.some((m) => m.media_type === "VIDEO"));
  const isSlider =
    item.content_type === "IMAGE_SLIDER" ||
    item.content_type === "GALLERY" ||
    (item.media && item.media.length > 1);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.25 }}
      onClick={onOpen}
      className="bg-surface rounded-2xl overflow-hidden border border-border shadow-xs hover:shadow-xl hover:-translate-y-1 transition-all duration-300 group flex flex-col cursor-pointer"
    >
      <div className="relative aspect-video bg-slate-950 overflow-hidden shrink-0">
        {thumb ? (
          <img
            src={thumb}
            alt={item.title}
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className={`w-full h-full flex flex-col items-center justify-center gap-2 ${palette.bg}`}>
            {isVideo ? <FiVideo size={28} className={palette.icon} /> : <FiImage size={28} className={palette.icon} />}
            <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">{t("br_no_preview")}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/10 group-hover:from-black/85 transition-colors" />

        {/* Video Play Overlay */}
        {isVideo && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-12 h-12 rounded-full bg-white/30 backdrop-blur-md flex items-center justify-center shadow-xl group-hover:scale-110 group-hover:bg-primary transition-all duration-300">
              <FiPlay size={20} className="text-white ml-0.5 fill-white" />
            </div>
            <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-white text-[10px] font-bold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <FiPlay size={10} className="fill-white" /> {t("br_play_video")}
            </span>
          </div>
        )}

        {/* Image Slider Badge */}
        {isSlider && !isVideo && (
          <div className="absolute top-2.5 left-2.5">
            <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-white text-[9px] font-bold flex items-center gap-1">
              <FiLayers size={10} />
              {item.media?.length > 1 ? t("br_slides_count", { count: item.media.length }) : t("br_slider")}
            </span>
          </div>
        )}

        {/* Content Type Badge */}
        <div className="absolute bottom-2.5 left-2.5">
          <span className="px-2.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-white text-[9px] font-black uppercase tracking-wider">
            {item.content_type?.replace(/_/g, " ")}
          </span>
        </div>

        {/* Featured Badge */}
        {item.is_featured && (
          <div className="absolute top-2.5 right-2.5">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-black shadow-sm">
              {t("br_featured")}
            </span>
          </div>
        )}
      </div>

      {/* Card Content - Text Low */}
      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div className="space-y-1.5">
          <h3 className="text-xs sm:text-sm font-bold text-text-primary line-clamp-2 leading-snug group-hover:text-primary transition-colors">
            {item.heading || item.title}
          </h3>
          {item.short_description && (
            <p className="text-[11px] sm:text-xs text-text-secondary line-clamp-2 leading-relaxed">
              {item.short_description}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border/40 mt-auto">
          {item.industries?.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {item.industries.slice(0, 2).map((ind) => (
                <span key={ind.id || ind._id} className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${palette.badge}`}>
                  {ind.name}
                </span>
              ))}
            </div>
          ) : <div />}

          <span className="text-[11px] font-bold text-primary group-hover:translate-x-0.5 transition-transform flex items-center gap-1 shrink-0">
            {isVideo ? t("br_play_video") : isSlider ? t("br_view_slides") : t("br_view")}
            <FiChevronRight size={13} />
          </span>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function BrowseByIndustry() {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [industries, setIndustries] = useState([]);
  const [hierarchy, setHierarchy] = useState([]);
  const [kitMappings, setKitMappings] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [content, setContent] = useState([]);
  const [allCount, setAllCount] = useState(0);
  const [loadingIndustries, setLoadingIndustries] = useState(true);
  const [loadingContent, setLoadingContent] = useState(true);
  const [error, setError] = useState(null);
  const [selectedIndustryId, setSelectedIndustryId] = useState(searchParams.get("industry") || "all");
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [expandedCategoryIds, setExpandedCategoryIds] = useState({});
  const [searchQuery, setSearchQuery] = useState("");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  useEffect(() => {
    document.title = "Browse SolarKits by Industry | SolarKits India";
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    axios
      .get(`${API_BASE}/admin-api/industry-types/public/list`)
      .then((res) => {
        const data = res.data?.data || res.data || [];
        const activeList = Array.isArray(data) ? data.filter((i) => i.is_active !== false) : [];
        setIndustries(activeList);

        const slugParam = searchParams.get("slug");
        const indParam = searchParams.get("industry");
        if (slugParam) {
          const matched = activeList.find(
            (i) => i.slug === slugParam || String(i.id || i._id) === slugParam
          );
          if (matched) setSelectedIndustryId(matched.id || matched._id);
        } else if (indParam) {
          const matched = activeList.find((i) => String(i.id || i._id) === indParam);
          if (matched) setSelectedIndustryId(matched.id || matched._id);
        }
      })
      .catch(() => setError(t("br_ind_err_types")))
      .finally(() => setLoadingIndustries(false));
  }, [searchParams]);

  const fetchContent = useCallback((industryId) => {
    setLoadingContent(true);
    const params = { content_category: "INDUSTRY", limit: 100 };
    if (industryId && industryId !== "all") params.industry_type_id = industryId;
    axios
      .get(`${API_BASE}/admin-api/industry-content/public/list`, { params })
      .then((res) => {
        const data = res.data?.data || [];
        const list = Array.isArray(data) ? data : [];
        setContent(list);
        if (!industryId || industryId === "all") {
          setAllCount(list.length);
        }
      })
      .catch(() => setError(t("br_ind_err_content")))
      .finally(() => setLoadingContent(false));
  }, []);

  useEffect(() => {
    axios
      .get(`${API_BASE}/admin-api/industry-content/public/list`, {
        params: { content_category: "INDUSTRY", limit: 100 },
      })
      .then((res) => {
        const data = res.data?.data || [];
        if (Array.isArray(data)) setAllCount(data.length);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setSelectedCategoryId("all");
    setExpandedCategoryIds({});
  }, [selectedIndustryId]);

  const toggleCategoryExpand = (catId) => {
    const key = String(catId);
    setExpandedCategoryIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    setLoadingCatalog(true);
    Promise.all([
      axios.get(`${API_BASE}/admin-api/project-types/public-hierarchy`).catch(() => ({ data: { data: [] } })),
      axios.get(`${API_BASE}/admin-api/industry-types/public/kit-mappings`).catch(() => ({ data: { data: { mappings: [] } } })),
    ])
      .then(([hierRes, kitRes]) => {
        const hierList = hierRes?.data?.data || [];
        const mapList = kitRes?.data?.data?.mappings || [];
        setHierarchy(Array.isArray(hierList) ? hierList : []);
        setKitMappings(Array.isArray(mapList) ? mapList : []);
      })
      .finally(() => setLoadingCatalog(false));
  }, []);

  useEffect(() => { fetchContent(selectedIndustryId); }, [selectedIndustryId, fetchContent]);

  useSmartAutoRefresh(
    ["kits", "variants", "cluster_pricing", "warehouses", "feature_flags"],
    () => {
      fetchContent(selectedIndustryId);
    }
  );

  const displayedContent = content.filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.title?.toLowerCase().includes(q) ||
      item.heading?.toLowerCase().includes(q) ||
      item.short_description?.toLowerCase().includes(q) ||
      item.industries?.some((ind) => ind.name?.toLowerCase().includes(q))
    );
  });

  const visibleHierarchyNodes = useMemo(() => {
    const nodes = selectedIndustryId === "all"
      ? hierarchy
      : hierarchy.filter((h) => String(h.id) === String(selectedIndustryId));
    return nodes;
  }, [hierarchy, selectedIndustryId]);

  const linkedCategories = useMemo(() => {
    const list = [];
    visibleHierarchyNodes.forEach((ind) => {
      (ind.categories || []).forEach((cat) => {
        list.push({ ...cat, industry_name: ind.name, industry_id: ind.id });
      });
    });
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter((cat) =>
      cat.name?.toLowerCase().includes(q) ||
      cat.industry_name?.toLowerCase().includes(q) ||
      (cat.subcategories || []).some((sub) => sub.name?.toLowerCase().includes(q))
    );
  }, [visibleHierarchyNodes, searchQuery]);

  const filteredCategories = useMemo(() => {
    if (selectedCategoryId === "all") return linkedCategories;
    return linkedCategories.filter((c) => String(c.id) === String(selectedCategoryId));
  }, [linkedCategories, selectedCategoryId]);

  const filteredKits = useMemo(() => {
    let list = selectedIndustryId === "all"
      ? kitMappings
      : kitMappings.filter((m) => String(m.industry_type_id) === String(selectedIndustryId));

    if (selectedIndustryId === "all") {
      const seen = new Set();
      list = list.filter((m) => {
        const key = String(m.kit_id);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    if (selectedCategoryId !== "all") {
      list = list.filter((m) => String(m.project_category_id || "") === String(selectedCategoryId));
    }

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter((m) =>
      m.kit_name?.toLowerCase().includes(q) ||
      m.industry_name?.toLowerCase().includes(q)
    );
  }, [kitMappings, selectedIndustryId, selectedCategoryId, searchQuery]);

  const totalDisplayedItems = filteredCategories.length + filteredKits.length + displayedContent.length;
  const totalAllItems = useMemo(() => {
    const uniqueKitIds = new Set(kitMappings.map((m) => String(m.kit_id)));
    const totalCats = hierarchy.reduce((sum, h) => sum + (h.categories?.length || 0), 0);
    return totalCats + uniqueKitIds.size + allCount;
  }, [hierarchy, kitMappings, allCount]);

  const activeIndustry = industries.find((i) => (i.id || i._id) === selectedIndustryId);

  return (
    <div className="min-h-screen bg-bg text-text-primary flex flex-col">
            <Seo
        title={t("br_ind_seo_title")}
        description={t("br_ind_seo_desc")}
        path="/browse/industry"
      />
      <Navbar />

      {/* Hero */}
      <div className="relative overflow-hidden bg-gradient-to-br from-primary via-primary/90 to-blue-700 dark:from-blue-950 dark:via-blue-900 dark:to-indigo-950">
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 25% 50%, white 1px, transparent 1px)", backgroundSize: "60px 60px" }} />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <FiGrid size={18} className="text-white" />
            </div>
            <span className="text-xs font-bold text-white/70 uppercase tracking-widest">{t("br_ind_eyebrow")}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white leading-tight mb-3">
            {t("br_ind_hero_title")}
          </h1>
          <p className="text-sm sm:text-base text-white/80 max-w-2xl leading-relaxed">
            {t("br_ind_hero_desc")}
          </p>
        </div>
      </div>

      <div className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">

          {/* Sidebar */}
          <aside className="lg:w-64 xl:w-72 shrink-0">
            <div className="bg-surface rounded-2xl border border-border shadow-xs p-4 lg:sticky lg:top-24">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-3 flex items-center gap-2">
                <FiLayers size={12} className="text-primary" />
                {t("br_ind_select_industry")}
              </h2>
              <div className="relative mb-3">
                <FiSearch size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("br_ind_search_placeholder")}
                  className="w-full pl-8 pr-8 py-2 bg-surface-hover border border-border rounded-xl text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all"
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
                    <FiX size={12} />
                  </button>
                )}
              </div>
              <div className="space-y-1">
                <button
                  onClick={() => {
                    setSelectedIndustryId("all");
                    setSearchParams({});
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${selectedIndustryId === "all" ? "bg-primary text-white shadow-xs" : "text-text-secondary hover:text-primary hover:bg-primary-soft"}`}
                >
                  <FiGrid size={14} className={selectedIndustryId === "all" ? "text-white" : "text-primary/60"} />
                  <span>{t("br_ind_all_industries")}</span>
                  <span className={`ml-auto text-[10px] font-black px-1.5 py-0.5 rounded-full ${selectedIndustryId === "all" ? "bg-white/20 text-white" : "bg-surface-hover text-text-muted"}`}>
                    {totalAllItems}
                  </span>
                </button>
                {loadingIndustries ? (
                  [1, 2, 3, 4].map((i) => <div key={i} className="h-9 bg-surface-hover rounded-xl animate-pulse" />)
                ) : (
                  industries.map((industry, idx) => {
                    const Icon = getIndustryIcon(industry.name);
                    const palette = getPalette(idx);
                    const id = industry.id || industry._id;
                    const isActive = selectedIndustryId === id;
                    return (
                      <button
                        key={id}
                        onClick={() => setSelectedIndustryId(id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isActive ? "bg-primary text-white shadow-xs" : "text-text-secondary hover:text-primary hover:bg-primary-soft"}`}
                      >
                        <Icon size={14} className={isActive ? "text-white" : palette.icon} />
                        <span className="truncate text-left">{industry.name}</span>
                        <FiChevronRight size={12} className={`ml-auto shrink-0 ${isActive ? "text-white/60" : "text-text-muted"}`} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* Main content */}
          <main className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-base sm:text-lg font-black text-text-primary">
                  {selectedIndustryId === "all"
                    ? t("br_ind_all_content")
                    : t("br_ind_sector_solutions", { name: activeIndustry?.name || t("br_ind_default_name") })}
                </h2>
                <p className="text-xs text-text-muted mt-0.5">
                  {loadingContent || loadingCatalog
                    ? t("common_loading")
                    : t("br_ind_stats", {
                        cats: filteredCategories.length,
                        catWord: filteredCategories.length === 1 ? t("br_ind_cat_one") : t("br_ind_cat_other"),
                        kits: filteredKits.length,
                        kitWord: filteredKits.length === 1 ? t("br_ind_kit_one") : t("br_ind_kit_other"),
                        media: displayedContent.length,
                      })}
                </p>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-3 p-4 bg-danger-soft border border-danger/30 rounded-2xl mb-5">
                <FiAlertCircle size={18} className="text-danger shrink-0" />
                <p className="text-sm text-danger font-semibold">{error}</p>
              </div>
            )}

            {loadingContent && loadingCatalog ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="bg-surface rounded-2xl overflow-hidden border border-border animate-pulse">
                    <div className="aspect-video bg-surface-hover" />
                    <div className="p-3.5 space-y-2">
                      <div className="h-3.5 w-3/4 bg-surface-hover rounded-lg" />
                      <div className="h-3 w-full bg-surface-hover rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            ) : totalDisplayedItems === 0 ? (
              <div className="bg-surface rounded-2xl border border-border border-dashed p-16 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-surface-hover flex items-center justify-center mx-auto">
                  <FiImage size={26} className="text-text-muted" />
                </div>
                <h3 className="font-bold text-sm text-text-primary">{t("br_ind_empty_title")}</h3>
                <p className="text-xs text-text-muted max-w-xs mx-auto">
                  {selectedIndustryId === "all"
                    ? t("br_ind_empty_all")
                    : t("br_ind_empty_sector", { name: activeIndustry?.name || t("br_ind_this_industry") })}
                </p>
              </div>
            ) : (
              <div className="space-y-8">
                {/* 1. Linked Categories & Sub-Categories */}
                {linkedCategories.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-black uppercase tracking-wider text-text-primary flex items-center gap-2">
                        <FiLayers size={14} className="text-primary" />
                        {t("br_ind_cats_subcats")}
                      </h3>
                      {linkedCategories.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedCategoryId("all")}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${selectedCategoryId === "all" ? "bg-primary text-white" : "bg-surface border border-border text-text-secondary hover:border-primary/50"}`}
                          >
                            {t("br_ind_all_cats", { count: linkedCategories.length })}
                          </button>
                          {linkedCategories.map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setSelectedCategoryId(String(cat.id))}
                              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${String(selectedCategoryId) === String(cat.id) ? "bg-primary text-white" : "bg-surface border border-border text-text-secondary hover:border-primary/50"}`}
                            >
                              {cat.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                      {filteredCategories.map((cat) => {
                        const isExpanded = Boolean(expandedCategoryIds[String(cat.id)]);
                        return (
                        <div
                          key={cat.id}
                          className={`bg-surface rounded-2xl border transition-all shadow-xs overflow-hidden ${isExpanded ? "border-primary/50 shadow-md" : "border-border hover:border-primary/40"}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleCategoryExpand(cat.id)}
                            className="w-full p-4 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                                {cat.industry_name}
                              </span>
                              <h4 className="text-sm font-black text-text-primary flex items-center gap-1.5 mt-0.5">
                                <FiBox size={14} className="text-primary shrink-0" />
                                <span className="truncate">{cat.name}</span>
                              </h4>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface-hover text-text-muted">
                                {t("br_ind_subcats_count", { count: cat.subcategories?.length || 0 })}
                              </span>
                              <span className="w-7 h-7 rounded-lg bg-surface-hover flex items-center justify-center text-text-secondary">
                                {isExpanded ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 pt-1 border-t border-border/60">
                              {(cat.subcategories || []).length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                                  {cat.subcategories.map((sub) => (
                                    <div
                                      key={sub.id}
                                      onClick={() => navigate("/preconfigured-combo-kit")}
                                      className="p-2.5 rounded-xl bg-surface-hover/70 border border-border/70 hover:border-primary/50 transition-all cursor-pointer space-y-1.5"
                                    >
                                      <div className="flex items-center gap-2">
                                        {sub.image ? (
                                          <img
                                            src={sub.image.startsWith("http") ? sub.image : `${API_BASE}${sub.image.startsWith("/") ? "" : "/"}${sub.image}`}
                                            alt={sub.name}
                                            className="w-7 h-7 rounded-lg object-cover shrink-0 border border-border"
                                          />
                                        ) : (
                                          <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                            <FiSun size={13} />
                                          </div>
                                        )}
                                        <span className="text-xs font-bold text-text-primary truncate">{sub.name}</span>
                                      </div>
                                      {(sub.mappedTypes || []).length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                          {sub.mappedTypes.map((mt) => (
                                            <span
                                              key={mt.subcategory_type_id}
                                              className="px-1.5 py-0.5 rounded-md bg-surface border border-border text-[9px] font-bold text-text-secondary"
                                            >
                                              {mt.type?.name || mt.name}
                                              {mt.ranges?.length ? ` (${mt.ranges.map((r) => `${r.min_value}-${r.max_value}${r.unit_symbol || "kW"}`).join(", ")})` : ""}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-[11px] text-text-muted italic pt-2">{t("br_ind_no_subcats")}</p>
                              )}
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* 2. Mapped Solar Kits */}
                {filteredKits.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-black uppercase tracking-wider text-text-primary flex items-center gap-2">
                        <FiShoppingBag size={14} className="text-primary" />
                        {t("br_ind_mapped_kits", { count: filteredKits.length })}
                      </h3>
                      <button
                        type="button"
                        onClick={() => navigate("/preconfigured-combo-kit")}
                        className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {t("br_ind_explore_all_kits")} <FiChevronRight size={13} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {filteredKits.map((kit) => (
                        <div
                          key={kit.id || kit.kit_id}
                          onClick={() => navigate("/preconfigured-combo-kit")}
                          className="bg-surface rounded-2xl border border-border overflow-hidden shadow-xs hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col"
                        >
                          <div className="aspect-video bg-slate-100 dark:bg-slate-900 overflow-hidden relative">
                            {kit.kit_image ? (
                              <img
                                src={kit.kit_image.startsWith("http") ? kit.kit_image : `${API_BASE}${kit.kit_image.startsWith("/") ? "" : "/"}${kit.kit_image}`}
                                alt={kit.kit_name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-text-muted">
                                <FiSun size={26} className="text-primary/60" />
                                <span className="text-[10px] font-bold uppercase tracking-wider">{t("br_ind_solar_kit")}</span>
                              </div>
                            )}
                            {kit.kit_capacity > 0 && (
                              <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-bold">
                                {kit.kit_capacity} kW
                              </span>
                            )}
                          </div>
                          <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                                {kit.industry_name}
                              </span>
                              <h4 className="font-bold text-sm text-text-primary line-clamp-2 mt-0.5">
                                {kit.kit_name}
                              </h4>
                            </div>
                            <div className="flex items-center justify-between pt-2 border-t border-border/60">
                              <span className="text-xs font-extrabold text-text-primary">
                                {kit.selling_price_cached ? `₹${Number(kit.selling_price_cached).toLocaleString("en-IN")}` : t("br_ind_view_pricing")}
                              </span>
                              <span className="text-[11px] font-bold text-primary flex items-center gap-1">
                                {t("br_ind_view_in_store")} <FiChevronRight size={13} />
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 3. Published Industry Media Content */}
                {displayedContent.length > 0 && (
                  <section className="space-y-4">
                    <h3 className="text-sm font-black uppercase tracking-wider text-text-primary flex items-center gap-2">
                      <FiImage size={14} className="text-primary" />
                      {t("br_ind_media_showcase", { count: displayedContent.length })}
                    </h3>
                    <AnimatePresence mode="popLayout">
                      <motion.div layout className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                        {displayedContent.map((item, idx) => {
                          const firstIndustry = item.industries?.[0];
                          const industryIdx = industries.findIndex((i) => (i.id || i._id) === (firstIndustry?.id || firstIndustry?._id));
                          return (
                            <ContentCard
                              key={item.id || item._id}
                              item={item}
                              palette={getPalette(industryIdx >= 0 ? industryIdx : idx)}
                              t={t}
                              onOpen={() => {
                                setLightboxIndex(idx);
                                setLightboxOpen(true);
                              }}
                            />
                          );
                        })}
                      </motion.div>
                    </AnimatePresence>
                  </section>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      <MediaLightbox
        isOpen={lightboxOpen}
        items={displayedContent}
        currentIndex={lightboxIndex}
        onClose={() => setLightboxOpen(false)}
        onIndexChange={setLightboxIndex}
      />

      <Footer />
    </div>
  );
}
