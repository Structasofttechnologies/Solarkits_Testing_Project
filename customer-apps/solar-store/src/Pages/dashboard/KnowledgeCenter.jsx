import { useState, useEffect, useMemo, useCallback } from "react";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { 
  FaPlay, 
  FaTimes, 
  FaSearch, 
  FaGraduationCap, 
  FaLayerGroup, 
  FaTag, 
  FaExternalLinkAlt, 
  FaCheckCircle,
  FaShieldAlt,
  FaShoppingCart,
  FaCalculator,
  FaFileInvoiceDollar
} from "react-icons/fa";
import { MdVideoLibrary, MdFilterList } from "react-icons/md";
import { motion, AnimatePresence } from "framer-motion";
import axios from "axios";
import { useLanguage } from "@/i18n/LanguageContext";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export default function KnowledgeCenter() {
  const { t } = useLanguage();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedKitType, setSelectedKitType] = useState("All");
  const [activeVideo, setActiveVideo] = useState(null);

  const kitTypes = ["All", "Residential", "Commercial", "Industrial", "Agricultural"];

  const fetchVideos = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/knowledge-center/list`, {
        params: { audience: "epc" },
        timeout: 8000
      });
      if (res.data?.success && Array.isArray(res.data?.data)) {
        setVideos(res.data.data);
      } else {
        setVideos([]);
      }
    } catch {
      if (!silent) setVideos([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  useSmartAutoRefresh(["feature_flags", "kits", "notifications"], () => {
    fetchVideos(true);
  });

  // Dynamically extract module/category pills from loaded videos
  const categories = useMemo(() => {
    const set = new Set(["All"]);
    videos.forEach((v) => {
      const cat = v.category_name || v.category;
      if (cat && cat.trim()) set.add(cat.trim());
    });
    return Array.from(set);
  }, [videos]);

  const filteredVideos = useMemo(() => {
    return videos.filter((v) => {
      const catName = (v.category_name || "").toLowerCase();
      const catKey = (v.category || "").toLowerCase();
      const targetCat = selectedCategory.toLowerCase();
      const matchCat =
        selectedCategory === "All" ||
        catName === targetCat ||
        catKey === targetCat ||
        catKey.replace(/_/g, " ") === targetCat;

      const kit = (v.kit_type || "All").toLowerCase();
      const targetKit = selectedKitType.toLowerCase();
      const matchKit =
        selectedKitType === "All" ||
        kit === "all" ||
        kit === "all kits" ||
        kit.includes(targetKit);

      const q = search.toLowerCase().trim();
      const title = (v.title || v.headline || "").toLowerCase();
      const desc = (v.description || "").toLowerCase();
      const matchSearch =
        !q ||
        title.includes(q) ||
        desc.includes(q) ||
        (Array.isArray(v.tags) && v.tags.some((t) => String(t).toLowerCase().includes(q)));

      return matchCat && matchKit && matchSearch;
    });
  }, [videos, selectedCategory, selectedKitType, search]);

  const getThumbnailUrl = (video) => {
    const explicit = String(video?.thumbnail_url || "").trim();
    if (explicit) return explicit;
    const url = String(video?.video_url || "").trim();
    if (!url) return "";

    const ytMatch = url.match(
      /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/
    );
    if (ytMatch && ytMatch[1]) {
      return `https://i.ytimg.com/vi/${ytMatch[1]}/hqdefault.jpg`;
    }

    const gdriveMatch = url.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/);
    if (gdriveMatch && gdriveMatch[1]) {
      return `https://drive.google.com/thumbnail?id=${gdriveMatch[1]}&sz=w800`;
    }

    return "";
  };

  const getVideoMedia = (rawUrl) => {
    const url = String(rawUrl || "").trim();
    if (!url) return { type: "iframe", src: "", isPortrait: false };

    if (/\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(url) || url.includes("/video/upload/")) {
      return { type: "video", src: url, isPortrait: false };
    }

    const ytMatch = url.match(
      /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/
    );
    if (ytMatch && ytMatch[1]) {
      const isShorts = url.includes("youtube.com/shorts/");
      return {
        type: "iframe",
        src: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0&playsinline=1`,
        isPortrait: isShorts,
      };
    }

    const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch && vimeoMatch[1]) {
      return {
        type: "iframe",
        src: `https://player.vimeo.com/video/${vimeoMatch[1]}?playsinline=1`,
        isPortrait: false,
      };
    }

    return { type: "iframe", src: url, isPortrait: false };
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header Banner */}
      <div className="relative rounded-2xl bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 p-6 sm:p-8 text-white overflow-hidden shadow-xl border border-blue-800/40">
        <div className="absolute right-0 top-0 translate-x-10 -translate-y-10 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-300 text-xs font-bold uppercase tracking-wider">
              <FaGraduationCap className="text-sm" /> {t("know_badge")}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              {t("know_title_prefix")} <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 to-yellow-200">{t("know_title_highlight")}</span>
            </h1>
            <p className="text-blue-200/80 text-sm max-w-2xl leading-relaxed">
              {t("know_subtitle")}
            </p>
          </div>

          <div className="flex items-center gap-3 self-start md:self-auto bg-white/10 backdrop-blur-md px-4 py-3 rounded-xl border border-white/10">
            <MdVideoLibrary className="text-3xl text-amber-400" />
            <div>
              <div className="text-xl font-black text-white">{filteredVideos.length}</div>
              <div className="text-[11px] text-blue-200 uppercase font-semibold">{t("know_available_guides")}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 space-y-4">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          {/* Search Box */}
          <div className="relative flex-1">
            <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
            <input
              type="text"
              placeholder={t("know_search_placeholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all placeholder:text-slate-400"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <FaTimes />
              </button>
            )}
          </div>

          {/* Kit Type Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500 whitespace-nowrap">{t("know_kit_type_label")}</span>
            <select
              value={selectedKitType}
              onChange={(e) => setSelectedKitType(e.target.value)}
              className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {kitTypes.map((k) => {
                const typeLabel =
                  k === "Residential"
                    ? t("know_kit_residential")
                    : k === "Commercial"
                      ? t("know_kit_commercial")
                      : k === "Industrial"
                        ? t("know_kit_industrial")
                        : k === "Agricultural"
                          ? t("know_kit_agricultural")
                          : k;
                return (
                  <option key={k} value={k}>
                    {k === "All" ? t("know_all_kit_types") : t("know_kit_suffix", { type: typeLabel })}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                  active
                    ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {cat === "All" ? t("know_all") : cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Videos Grid */}
      {filteredVideos.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center mx-auto text-2xl">
            <MdVideoLibrary />
          </div>
          <h3 className="font-bold text-slate-800 text-base">{t("know_empty_title")}</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {t("know_empty_desc")}
          </p>
          <button
            onClick={() => {
              setSearch("");
              setSelectedCategory("All");
              setSelectedKitType("All");
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-colors inline-block"
          >
            {t("know_reset_filters")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredVideos.map((video) => (
            <div
              key={video._id}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col group"
            >
              {/* Video Thumbnail / Preview Area */}
              {(() => {
                const thumbSrc = getThumbnailUrl(video);
                return (
              <div 
                onClick={() => setActiveVideo(video)}
                className="relative aspect-video bg-gradient-to-tr from-slate-900 via-blue-950 to-slate-800 cursor-pointer overflow-hidden flex items-center justify-center"
              >
                {thumbSrc && (
                  <img
                    src={thumbSrc}
                    alt={video.title || video.headline || "Tutorial"}
                    className="absolute inset-0 w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-blue-600/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="relative z-10 w-14 h-14 rounded-full bg-amber-400 text-slate-900 flex items-center justify-center pl-1 shadow-lg group-hover:scale-110 transition-transform">
                  <FaPlay className="text-base" />
                </div>
                {/* Duration Badge */}
                <div className="absolute bottom-2.5 right-2.5 z-10 px-2 py-0.5 rounded bg-black/70 backdrop-blur-sm text-white text-[11px] font-bold">
                  {video.duration_label || video.duration || t("know_default_duration")}
                </div>
                {/* Category Badge */}
                <div className="absolute top-2.5 left-2.5 z-10 max-w-[70%] truncate px-2.5 py-0.5 rounded-full bg-blue-600/90 backdrop-blur-sm text-white text-[10px] font-bold uppercase tracking-wider">
                  {video.category_name || video.category || t("know_default_cat")}
                </div>
              </div>
                );
              })()}

              {/* Card Body */}
              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-1.5">
                  <h3 
                    onClick={() => setActiveVideo(video)}
                    className="font-bold text-slate-800 text-sm group-hover:text-blue-600 transition-colors line-clamp-2 cursor-pointer leading-snug"
                  >
                    {video.title || video.headline}
                  </h3>
                  <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                    {video.description}
                  </p>
                </div>

                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {/* Tags */}
                  {Array.isArray(video.tags) && video.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {video.tags.slice(0, 3).map((tag, i) => (
                        <span
                          key={i}
                          onClick={() => setSearch(tag)}
                          className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium hover:bg-blue-50 hover:text-blue-600 cursor-pointer transition-colors"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Action Button */}
                  <button
                    onClick={() => setActiveVideo(video)}
                    className="w-full py-2 px-3 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                  >
                    <FaPlay className="text-[10px]" /> {t("know_watch_btn")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Video Playback Modal */}
      <AnimatePresence>
        {activeVideo && (() => {
          const media = getVideoMedia(activeVideo.video_url);
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl text-white flex flex-col my-auto"
              >
                {/* Modal Top Bar */}
                <div className="px-3.5 sm:px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="shrink-0 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold uppercase">
                      {activeVideo.category_name || activeVideo.category || t("know_default_cat")}
                    </span>
                    <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                      {activeVideo.title || activeVideo.headline}
                    </h4>
                  </div>
                  <button
                    onClick={() => setActiveVideo(null)}
                    aria-label={t("know_close_video")}
                    className="shrink-0 p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  >
                    <FaTimes className="text-base" />
                  </button>
                </div>

                {/* Video Player */}
                <div className="w-full bg-black flex items-center justify-center shrink-0">
                  {media.type === "video" ? (
                    <video
                      key={media.src}
                      src={media.src}
                      poster={activeVideo.thumbnail_url || undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[65vh] sm:max-h-[72vh] object-contain bg-black"
                    />
                  ) : (
                    <div
                      className={`relative w-full bg-black ${
                        media.isPortrait
                          ? "max-w-[360px] aspect-[9/16] max-h-[68vh]"
                          : "aspect-video"
                      }`}
                    >
                      <iframe
                        src={media.src}
                        title={activeVideo.title || activeVideo.headline}
                        className="absolute inset-0 w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  )}
                </div>

                {/* Modal Details */}
                <div className="p-4 sm:p-5 space-y-2 bg-slate-950">
                  <h3 className="font-bold text-white text-sm sm:text-base">{activeVideo.title || activeVideo.headline}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{activeVideo.description}</p>
                  {Array.isArray(activeVideo.tags) && activeVideo.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {activeVideo.tags.map((t, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px]">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
}
