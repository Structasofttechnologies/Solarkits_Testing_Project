import FestivalAnnouncementBar from "../../Components/storefront/FestivalAnnouncementBar";
import { useState, useEffect, useRef } from "react";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  FiMenu,
  FiX,
  FiChevronDown,
  FiChevronRight,
  FiUser,
  FiUserPlus,
  FiHome,
  FiShoppingBag,
  FiShoppingCart,
  FiSun,
  FiZap,
  FiPackage,
  FiLayers,
  FiGrid,
  FiBox,
  FiMapPin,
  FiPhone,
  FiExternalLink,
  FiBriefcase,
  FiArrowRight,
  FiCheckCircle,
  FiStar,
  FiFileText,
} from "react-icons/fi";
import { MdOutlineAccountBalance } from "react-icons/md";
import { selectCartTotalItems } from "../../features/slice";
import PincodeLocationModal from "../../Components/PincodeLocationModal";
import logo from "../../assets/images/logo.png";
import { useLanguage } from "../../i18n/LanguageContext";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/api\/?$/, "");
const getFranchisePortalUrl = () => {
  if (typeof window !== "undefined") {
    if (
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1"
    ) {
      return "http://localhost:5178";
    }
  }
  return "https://franchise.solarkits.in";
};
const BROWSE_SECTORS = [
  {
    titleKey: "lp_nav_sector_industry_title",
    descKey: "lp_nav_sector_industry_desc",
    icon: FiGrid,
    href: "/shop",
    appRoute: "/shop",
    color: "blue",
  },
  {
    titleKey: "lp_nav_sector_tender_title",
    descKey: "lp_nav_sector_tender_desc",
    icon: MdOutlineAccountBalance,
    href: "/preconfigured-combo-kit?filter=govt-tender",
    appRoute: "/preconfigured-combo-kit?filter=govt-tender",
    badgeKey: "lp_nav_badge_new",
    color: "amber",
  },
];
const NAV_LINKS = [
  { labelKey: "lp_nav_link_home", href: "#hero", icon: FiHome },
  { labelKey: "lp_nav_link_why", href: "#why-choose", icon: FiCheckCircle },
  { labelKey: "lp_nav_link_reviews", href: "#testimonials", icon: FiStar },
];
const DEFAULT_ANNOUNCEMENTS = [
  { prefix: "⚡ ", key: "lp_nav_ann_1" },
  { prefix: "🎁 ", key: "lp_nav_ann_2" },
  { prefix: "📋 ", key: "lp_nav_ann_3" },
  { prefix: "☀️ ", key: "lp_nav_ann_4" },
  { prefix: "🛡️ ", key: "lp_nav_ann_5" },
  { prefix: "📞 ", key: "lp_nav_ann_6" },
  { prefix: "🤝 ", key: "lp_nav_ann_7" },
];

const MotionLink = motion.create(Link);
const toPath = (href) => (href === "#hero" ? "/" : href.startsWith("#") ? `/${href}` : href);

export default function Navbar({ headerConfig }) {
  const { t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [eshopDropdownOpen, setEshopDropdownOpen] = useState(false);
  const [brochureDropdownOpen, setBrochureDropdownOpen] = useState(false);
  const [mobileEshopExpanded, setMobileEshopExpanded] = useState(false);
  const [mobileBrochureExpanded, setMobileBrochureExpanded] = useState(false);
  const dropdownTimeoutRef = useRef(null);
  const brochureTimeoutRef = useRef(null);
  const dropdownContainerRef = useRef(null);
  const brochureDropdownRef = useRef(null);
  const location = useLocation();
  const { user, isAuthenticated } = useSelector((state) => state.auth_slice);
  const totalCartItems = useSelector(selectCartTotalItems);
  const { selectedState, selectedDistrict, selectedPincode, locationSource, locationPopupDismissCount } = useSelector((state) => state.slice);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const lastPromptedPathRef = useRef(null);
  const [activeIndustries, setActiveIndustries] = useState([]);
  const [showIndustriesInStore, setShowIndustriesInStore] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      axios.get(`${API_BASE}/admin-api/industry-types/public/list`).catch(() => null),
      axios.get(`${API_BASE}/admin-api/website-content/public/solar-store`).catch(() => null),
    ]).then(([indRes, webRes]) => {
      if (!mounted) return;
      const list = indRes?.data?.data || [];
      setActiveIndustries(Array.isArray(list) ? list.filter((i) => i.is_active !== false) : []);
      const catsCfg = webRes?.data?.data?.categories;
      if (catsCfg && catsCfg.enabled === false) {
        setShowIndustriesInStore(false);
      } else {
        setShowIndustriesInStore(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  // Auto-open region/pincode selector up to 2 times until user manually sets or logs in
  useEffect(() => {
    if (
      locationSource === "manual" ||
      locationSource === "account" ||
      (isAuthenticated && user?.primaryLocation?.district) ||
      locationPopupDismissCount >= 2
    ) {
      lastPromptedPathRef.current = null;
      return;
    }
    if (lastPromptedPathRef.current === location.pathname) return;
    const timer = setTimeout(() => {
      lastPromptedPathRef.current = location.pathname;
      setLocationModalOpen(true);
    }, 350);
    return () => clearTimeout(timer);
  }, [location.pathname, locationSource, locationPopupDismissCount, isAuthenticated, user]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(e.target)
      ) {
        setEshopDropdownOpen(false);
      }
      if (
        brochureDropdownRef.current &&
        !brochureDropdownRef.current.contains(e.target)
      ) {
        setBrochureDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const handleMouseEnterDropdown = () => {
    if (dropdownTimeoutRef.current) clearTimeout(dropdownTimeoutRef.current);
    setEshopDropdownOpen(true);
    setBrochureDropdownOpen(false);
  };
  const handleMouseLeaveDropdown = () => {
    dropdownTimeoutRef.current = setTimeout(() => setEshopDropdownOpen(false), 180);
  };
  const handleMouseEnterBrochure = () => {
    if (brochureTimeoutRef.current) clearTimeout(brochureTimeoutRef.current);
    setBrochureDropdownOpen(true);
    setEshopDropdownOpen(false);
  };
  const handleMouseLeaveBrochure = () => {
    brochureTimeoutRef.current = setTimeout(() => setBrochureDropdownOpen(false), 180);
  };
  const handleNavClick = (e, href) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    setMenuOpen(false);
    setEshopDropdownOpen(false);
    setBrochureDropdownOpen(false);
    if (href.startsWith("#")) {
      if (location.pathname === "/") {
        e.preventDefault();
        if (href === "#hero") {
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const el = document.querySelector(href);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    }
  };
  const showAnnouncementStrip = headerConfig?.announcement_enabled !== false;
  const [festivalActive, setFestivalActive] = useState(false);
  const announcementItems =
    headerConfig?.announcement_items && headerConfig.announcement_items.length > 0
      ? headerConfig.announcement_items
      : DEFAULT_ANNOUNCEMENTS;

  return (
    <>
      <FestivalAnnouncementBar site="solar-store" isLoggedIn={false} onActiveChange={setFestivalActive} />
      {!festivalActive && showAnnouncementStrip && announcementItems.length > 0 && (
        <div className="bg-gradient-to-r from-primary-900 via-primary-700 to-primary-800 text-white text-xs font-medium overflow-hidden border-b border-primary-600/40 select-none">
          <div className="flex items-center justify-center">
            <div className="marquee-inner py-2 gap-8 flex items-center">
              {[...announcementItems, ...announcementItems].map((text, i) => (
                <span
                  key={i}
                  className="whitespace-nowrap px-4 inline-flex items-center gap-2 text-white/90 font-medium hover:text-white transition-colors"
                >
                  {typeof text === "string" ? text : `${text.prefix || ""}${t(text.key)}`}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <motion.header
        initial={{ y: -80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className={`sticky top-0 z-50 transition-all duration-300 ${scrolled
          ? "bg-white/96 backdrop-blur-xl shadow-md border-b border-gray-200/80"
          : "bg-white/95 backdrop-blur-md border-b border-gray-100"
          }`}
      >
        <div className="w-full px-2.5 sm:px-4 lg:px-5">
          <div className="flex flex-wrap items-center min-h-14 sm:min-h-16 gap-x-2 sm:gap-x-3 gap-y-2 py-2.5 sm:py-3 sm:flex-nowrap lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:min-h-[72px] lg:gap-x-5">
            <Link
              to="/"
              className="shrink-0 cursor-pointer flex items-center lg:justify-self-start min-w-0"
              onClick={(e) => handleNavClick(e, "#hero")}
            >
              <img
                src={logo}
                alt="SolarKits — A Solar Marketplace"
                className="h-6 sm:h-9 lg:h-10 w-auto max-w-[92px] sm:max-w-[160px] object-contain object-left transition-transform hover:scale-[1.03] duration-200"
              />
            </Link>
            <nav aria-label="Main navigation" className="hidden lg:flex items-center justify-center gap-1 xl:gap-2 lg:justify-self-center">
              <Link
                to="/"
                onClick={(e) => handleNavClick(e, "#hero")}
                className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 text-gray-700 text-xs xl:text-sm font-semibold rounded-xl hover:text-primary-600 hover:bg-primary-50/80 transition-all duration-150 cursor-pointer"
              >
                <FiHome className="text-sm xl:text-base text-gray-500 shrink-0" />
                <span className="whitespace-nowrap">{t("lp_nav_link_home")}</span>
              </Link>

              {/* ── E-Shop Dropdown (Restored with all kit options + sector options) ── */}
              <div
                ref={dropdownContainerRef}
                className="relative shrink-0"
                onMouseEnter={handleMouseEnterDropdown}
                onMouseLeave={handleMouseLeaveDropdown}
              >
                <Link
                  to="/shop"
                  onClick={(e) => handleNavClick(e, "/shop")}
                  className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 text-xs xl:text-sm font-bold rounded-xl transition-all duration-150 cursor-pointer ${eshopDropdownOpen
                    ? "text-primary-600 bg-primary-50 ring-1 ring-primary-200"
                    : "text-gray-800 hover:text-primary-600 hover:bg-primary-50/80"
                    }`}
                  aria-expanded={eshopDropdownOpen}
                >
                  <FiShoppingBag className="text-sm xl:text-base text-primary-500 shrink-0" />
                  <span className="whitespace-nowrap">{t("lp_nav_eshop")}</span>
                  <span className="whitespace-nowrap bg-primary-500 text-white text-[9px] xl:text-[10px] font-extrabold px-1.5 py-0.5 rounded leading-none ml-0.5">
                    {t("lp_nav_kits")}
                  </span>
                  <FiChevronDown
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setEshopDropdownOpen((prev) => !prev);
                    }}
                    className={`text-xs xl:text-sm shrink-0 transition-transform duration-200 ${eshopDropdownOpen ? "rotate-180 text-primary-600" : "text-gray-400"
                      }`}
                  />
                </Link>
                <AnimatePresence>
                  {eshopDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.98 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-[580px] xl:w-[620px] bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden z-50 p-4"
                    >
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100 gap-3">
                        <div>
                          <h4 className="text-xs font-extrabold text-navy flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-primary-500 animate-pulse"></span>
                            {t("lp_nav_eshop_title")}
                          </h4>
                          <p className="text-[11px] text-gray-500">
                            {t("lp_nav_eshop_sub")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Link
                            to="/shop"
                            onClick={(e) => handleNavClick(e, "/shop")}
                            className="whitespace-nowrap text-xs font-bold text-primary-600 hover:text-primary-800 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            {t("lp_nav_view_full_catalog")} <FiArrowRight className="shrink-0" />
                          </Link>
                        </div>
                      </div>

                      {/* Photo Section: BROWSE BY SECTOR & APPLICATIONS */}
                      <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 px-1 mb-2.5">
                        {t("lp_nav_browse_sector")}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        {BROWSE_SECTORS.map((sector) => {
                          const Icon = sector.icon;
                          const isBlue = sector.color === "blue";
                          const targetPath = sector.href || sector.appRoute || "/shop";
                          return (
                            <Link
                              key={sector.titleKey}
                              to={targetPath}
                              onClick={(e) => handleNavClick(e, targetPath)}
                              className={`flex items-center gap-3 p-3 rounded-2xl border transition-all cursor-pointer group shadow-2xs ${isBlue
                                ? "bg-blue-50/60 hover:bg-blue-100/70 border-blue-200/80 hover:border-blue-300"
                                : "bg-amber-50/60 hover:bg-amber-100/70 border-amber-200/80 hover:border-amber-300"
                                }`}
                            >
                              <div
                                className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs ${isBlue ? "bg-blue-600" : "bg-amber-500"
                                  }`}
                              >
                                <Icon size={17} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5">
                                    <p
                                      className={`text-xs font-bold transition-colors ${isBlue
                                        ? "text-blue-900 group-hover:text-blue-700"
                                        : "text-amber-900 group-hover:text-amber-700"
                                        }`}
                                    >
                                      {t(sector.titleKey)}
                                    </p>
                                    {sector.badgeKey && (
                                      <span className="bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.2 rounded">
                                        {t(sector.badgeKey)}
                                      </span>
                                    )}
                                  </div>
                                  <FiArrowRight
                                    className={`text-xs shrink-0 group-hover:translate-x-0.5 transition-transform ${isBlue ? "text-blue-500" : "text-amber-500"
                                      }`}
                                  />
                                </div>
                                <p className="text-[10px] text-gray-500 mt-0.5">{t(sector.descKey)}</p>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* ── Industry Brochure Tab (New Navlink) ────────────────── */}
              <div
                ref={brochureDropdownRef}
                className="relative shrink-0"
                onMouseEnter={handleMouseEnterBrochure}
                onMouseLeave={handleMouseLeaveBrochure}
              >
                <Link
                  to="/browse/industry"
                  onClick={(e) => handleNavClick(e, "/browse/industry")}
                  className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 text-xs xl:text-sm font-bold rounded-xl transition-all duration-150 cursor-pointer ${brochureDropdownOpen
                    ? "text-primary-600 bg-primary-50 ring-1 ring-primary-200"
                    : "text-gray-800 hover:text-primary-600 hover:bg-primary-50/80"
                    }`}
                >
                  <FiFileText className="text-sm xl:text-base text-primary-500 shrink-0" />
                  <span className="whitespace-nowrap">{t("lp_nav_industry_brochure")}</span>
                  <FiChevronDown
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setBrochureDropdownOpen((prev) => !prev);
                    }}
                    className={`text-xs xl:text-sm shrink-0 transition-transform duration-200 ${brochureDropdownOpen ? "rotate-180 text-primary-600" : "text-gray-400"
                      }`}
                  />
                </Link>
                <AnimatePresence>
                  {brochureDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.98 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="absolute top-full left-0 mt-2 w-[600px] bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden z-50 p-5"
                    >
                      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100">
                        <div>
                          <h4 className="text-xs font-extrabold text-navy flex items-center gap-2">
                            <FiFileText className="text-primary-500" size={15} />
                            {t("lp_nav_brochure_title")}
                          </h4>
                          <p className="text-[11px] text-gray-500">
                            {t("lp_nav_brochure_sub")}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        {/* Section 1: Browse by Industry */}
                        <div className="p-3.5 rounded-xl bg-blue-50/40 border border-blue-100 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center gap-2 mb-2">
                              <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                                <FiGrid size={13} />
                              </div>
                              <div>
                                <h5 className="text-xs font-bold text-gray-800">{t("lp_nav_browse_by_industry")}</h5>
                                <p className="text-[10px] text-gray-500">{t("lp_nav_cms_industry")}</p>
                              </div>
                            </div>
                            <p className="text-[11px] text-gray-600 leading-relaxed mb-3">
                              {t("lp_nav_cms_industry_desc")}
                            </p>
                            <div className="space-y-1 mb-3 max-h-40 overflow-y-auto">
                              {!showIndustriesInStore ? (
                                <p className="text-[11px] text-gray-400 italic px-2 py-1">
                                  {t("lp_nav_industry_hidden")}
                                </p>
                              ) : activeIndustries.length === 0 ? (
                                <p className="text-[11px] text-gray-400 italic px-2 py-1">
                                  {t("lp_nav_no_industries")}
                                </p>
                              ) : (
                                activeIndustries.map((ind) => {
                                  const nameLower = (ind.name || "").toLowerCase();
                                  const SecIcon = nameLower.includes("agri")
                                    ? FiSun
                                    : nameLower.includes("ev")
                                    ? FiZap
                                    : nameLower.includes("storage") || nameLower.includes("bess")
                                    ? FiPackage
                                    : nameLower.includes("comm") || nameLower.includes("ind")
                                    ? FiBriefcase
                                    : FiGrid;
                                  const indPath = `/browse/industry?slug=${encodeURIComponent(ind.slug || ind.id || ind._id)}`;
                                  return (
                                    <Link
                                      key={ind.id || ind._id || ind.slug}
                                      to={indPath}
                                      onClick={(e) => handleNavClick(e, indPath)}
                                      className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-blue-100/60 transition-colors cursor-pointer text-[11px] font-semibold text-gray-700 hover:text-blue-700"
                                    >
                                      <SecIcon size={12} className="text-blue-500 shrink-0" />
                                      <span className="truncate">{ind.name}</span>
                                    </Link>
                                  );
                                })
                              )}
                            </div>
                          </div>
                          <Link
                            to="/browse/industry"
                            onClick={(e) => handleNavClick(e, "/browse/industry")}
                            className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <span>{t("lp_nav_open_industry_catalog")}</span>
                            <FiArrowRight size={12} />
                          </Link>
                        </div>

                        {/* Section 2: Browse by Govt Tender */}
                        <div className="p-3.5 rounded-xl bg-amber-50/40 border border-amber-100 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center gap-2 mb-2">
                              <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                                <MdOutlineAccountBalance size={14} />
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <h5 className="text-xs font-bold text-gray-800">{t("lp_nav_sector_tender_title")}</h5>
                                  <span className="bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.2 rounded">
                                    {t("lp_nav_badge_new")}
                                  </span>
                                </div>
                                <p className="text-[10px] text-gray-500">{t("lp_nav_govt_psu_tenders")}</p>
                              </div>
                            </div>
                            <p className="text-[11px] text-gray-600 leading-relaxed mb-3">
                              {t("lp_nav_govt_psu_desc")}
                            </p>
                            <div className="flex flex-wrap gap-1.5 mb-3">
                              {[t("lp_nav_tag_mnre"), t("lp_nav_tag_gem"), t("lp_nav_tag_psu"), t("lp_nav_tag_subsidy")].map((tag) => (
                                <span key={tag} className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-100/80 border border-amber-200 text-amber-800">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>
                          <Link
                            to="/preconfigured-combo-kit?filter=govt-tender"
                            onClick={(e) => handleNavClick(e, "/preconfigured-combo-kit?filter=govt-tender")}
                            className="w-full py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <span>{t("lp_nav_explore_tender_kits")}</span>
                            <FiArrowRight size={12} />
                          </Link>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Why SolarKits */}
              <Link
                to="/#why-choose"
                onClick={(e) => handleNavClick(e, "#why-choose")}
                className="whitespace-nowrap shrink-0 inline-flex items-center px-2.5 xl:px-3.5 py-2 text-gray-700 text-xs xl:text-sm font-semibold rounded-xl hover:text-primary-600 hover:bg-primary-50/80 transition-all duration-150 cursor-pointer"
              >
                <span className="whitespace-nowrap">{t("lp_nav_link_why")}</span>
              </Link>


            </nav>
            <div className="ml-auto flex items-center gap-1 sm:gap-2 xl:gap-2.5 shrink-0 lg:ml-0 lg:justify-self-end">
              {/* Location / Pincode Selector Pill */}
              <button
                type="button"
                onClick={() => setLocationModalOpen(true)}
                className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] sm:text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
                title={t("lp_nav_pin_tooltip")}
              >
                <FiMapPin className="text-amber-600 text-xs sm:text-sm shrink-0" />
                <span className="truncate max-w-[68px] sm:max-w-[150px]">
                  {selectedDistrict?.name
                    ? `${selectedPincode ? `${selectedPincode} • ` : ""}${selectedDistrict.name}`
                    : t("lp_nav_set_location")}
                </span>
              </button>

              {isAuthenticated && (
                <>
                  <MotionLink
                    to="/cart"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="relative p-2 rounded-xl bg-primary-50 hover:bg-primary-100 text-primary-700 transition-all border border-primary-200/80 cursor-pointer shrink-0 inline-flex items-center justify-center"
                    title={t("lp_nav_view_cart")}
                    aria-label={t("lp_nav_view_cart")}
                  >
                    <FiShoppingCart className="text-base" />
                    {totalCartItems > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                        {totalCartItems}
                      </span>
                    )}
                  </MotionLink>
                  <MotionLink
                    to="/preconfigured-combo-kit"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-3.5 xl:px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-xs xl:text-sm font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                  >
                    <FiShoppingBag className="text-sm shrink-0" />
                    <span className="whitespace-nowrap">{t("lp_nav_go_store")}</span>
                  </MotionLink>
                </>
              )}
              {!isAuthenticated && (
                <div className="flex items-center gap-1 sm:gap-2">
                  <MotionLink
                    to="/auth/signup"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2 sm:px-4 py-1.5 sm:py-2 bg-white hover:bg-blue-50/80 text-[#132a68] border border-blue-300 text-[11px] sm:text-sm font-bold rounded-full transition-all shadow-2xs cursor-pointer"
                  >
                    <FiUserPlus className="hidden sm:block text-sm shrink-0 text-[#132a68]" />
                    <span className="whitespace-nowrap">{t("lp_nav_sign_up")}</span>
                  </MotionLink>
                  <MotionLink
                    to="/auth/login"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2 sm:px-4 py-1.5 sm:py-2 bg-[#132a68] hover:bg-[#0c1d4a] text-white text-[11px] sm:text-sm font-bold rounded-full transition-all shadow-sm cursor-pointer"
                  >
                    <FiUser className="hidden sm:block text-sm shrink-0" />
                    <span className="whitespace-nowrap">{t("lp_nav_login")}</span>
                  </MotionLink>
                </div>
              )}
              <motion.button
                onClick={() => setMenuOpen(!menuOpen)}
                whileTap={{ scale: 0.92 }}
                className="lg:hidden p-1.5 sm:p-2 text-gray-700 hover:bg-gray-100 rounded-xl transition-all border border-gray-200 shrink-0"
                aria-label={t("lp_nav_toggle_menu")}
                aria-expanded={menuOpen}
                aria-controls="mobile-navigation"
              >
                {menuOpen ? <FiX className="text-xl" /> : <FiMenu className="text-xl" />}
              </motion.button>
            </div>
          </div>
        </div>
      </motion.header>
      <PincodeLocationModal
        isOpen={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
      />
      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-navy/50 backdrop-blur-sm z-50 lg:hidden"
              onClick={() => setMenuOpen(false)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              id="mobile-navigation"
              className="fixed top-0 right-0 bottom-0 w-[336px] max-w-[90vw] bg-white z-50 overflow-y-auto shadow-2xl flex flex-col lg:hidden"
            >
              <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-white sticky top-0 z-10">
                <img src={logo} alt="SolarKits" className="h-8 w-auto" />
                <button
                  onClick={() => setMenuOpen(false)}
                  aria-label={t("lp_nav_close_menu")}
                  className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                >
                  <FiX className="text-xl" />
                </button>
              </div>
              <div className="p-4 space-y-4 flex-1">
                <Link
                  to="/"
                  onClick={(e) => handleNavClick(e, "#hero")}
                  className="w-full flex items-center justify-between p-3 text-gray-800 font-bold text-sm hover:bg-primary-50 hover:text-primary-600 rounded-xl transition-all bg-gray-50/70 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 whitespace-nowrap">
                    <FiHome className="text-primary-500 text-base shrink-0" />
                    {t("lp_nav_link_home")}
                  </span>
                  <FiChevronRight className="text-gray-400 text-sm shrink-0" />
                </Link>
                {/* ── E-Shop & Solar Kits — mobile ── */}
                <div className="border border-gray-200/80 rounded-2xl overflow-hidden bg-gray-50/40">
                  <button
                    onClick={() => setMobileEshopExpanded(!mobileEshopExpanded)}
                    className="w-full flex items-center justify-between p-3.5 text-navy font-extrabold text-sm bg-primary-50/80 hover:bg-primary-100/70 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <FiShoppingBag className="text-primary-600 text-base shrink-0" />
                      {t("lp_nav_mob_eshop")}
                      <span className="bg-primary-600 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-md">
                        {t("lp_nav_mob_all_kits")}
                      </span>
                    </span>
                    <FiChevronDown
                      className={`text-gray-500 transition-transform duration-200 shrink-0 ${mobileEshopExpanded ? "rotate-180" : ""
                        }`}
                    />
                  </button>
                  {mobileEshopExpanded && (
                    <div className="p-2 space-y-1 bg-white border-t border-gray-100">
                      <Link
                        to="/shop"
                        onClick={(e) => handleNavClick(e, "/shop")}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-primary-50 text-left transition-colors cursor-pointer bg-primary-50/50"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FiShoppingBag className="text-primary-600 text-base shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-gray-800">{t("lp_nav_mob_visit_eshop")}</p>
                            <p className="text-[10px] text-gray-500">{t("lp_nav_mob_visit_sub")}</p>
                          </div>
                        </div>
                        <FiChevronRight className="text-primary-400 shrink-0" size={14} />
                      </Link>

                      <Link
                        to="/browse/industry"
                        onClick={(e) => handleNavClick(e, "/browse/industry")}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-blue-50 text-left transition-colors cursor-pointer bg-blue-50/40"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FiGrid className="text-blue-600 text-base shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-gray-800">{t("lp_nav_sector_industry_title")}</p>
                            <p className="text-[10px] text-gray-500">{t("lp_nav_cms_industry")}</p>
                          </div>
                        </div>
                        <FiChevronRight className="text-blue-400 shrink-0" size={14} />
                      </Link>

                      <Link
                        to="/preconfigured-combo-kit?filter=govt-tender"
                        onClick={(e) => handleNavClick(e, "/preconfigured-combo-kit?filter=govt-tender")}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-amber-50 text-left transition-colors cursor-pointer bg-amber-50/40"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <MdOutlineAccountBalance className="text-amber-500 text-base shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-gray-800">{t("lp_nav_sector_tender_title")}</p>
                            <p className="text-[10px] text-gray-500">{t("lp_nav_mob_psu_sub")}</p>
                          </div>
                        </div>
                        <span className="bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                          {t("lp_nav_badge_new")}
                        </span>
                      </Link>
                    </div>
                  )}
                </div>

                {/* ── Industry Brochure — mobile ── */}
                <div className="border border-blue-200/80 rounded-2xl overflow-hidden bg-blue-50/30">
                  <button
                    onClick={() => setMobileBrochureExpanded(!mobileBrochureExpanded)}
                    className="w-full flex items-center justify-between p-3.5 text-blue-900 font-extrabold text-sm bg-blue-50/80 hover:bg-blue-100/70 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <FiFileText className="text-blue-600 text-base shrink-0" />
                      {t("lp_nav_industry_brochure")}
                    </span>
                    <FiChevronDown
                      className={`text-gray-500 transition-transform duration-200 shrink-0 ${mobileBrochureExpanded ? "rotate-180" : ""
                        }`}
                    />
                  </button>
                  {mobileBrochureExpanded && (
                    <div className="p-2 space-y-1 bg-white border-t border-blue-100">
                      <Link
                        to="/browse/industry"
                        onClick={(e) => handleNavClick(e, "/browse/industry")}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-blue-50 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FiGrid className="text-blue-600 text-base shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-gray-800">{t("lp_nav_sector_industry_title")}</p>
                            <p className="text-[10px] text-gray-400">{t("lp_nav_mob_sector_sub")}</p>
                          </div>
                        </div>
                        <FiChevronRight className="text-gray-400 shrink-0" size={13} />
                      </Link>
                      <Link
                        to="/preconfigured-combo-kit?filter=govt-tender"
                        onClick={(e) => handleNavClick(e, "/preconfigured-combo-kit?filter=govt-tender")}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-amber-50 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <MdOutlineAccountBalance className="text-amber-500 text-base shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-gray-800">{t("lp_nav_sector_tender_title")}</p>
                            <p className="text-[10px] text-gray-400">{t("lp_nav_mob_psu_sub")}</p>
                          </div>
                        </div>
                        <span className="bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                          {t("lp_nav_badge_new")}
                        </span>
                      </Link>
                    </div>
                  )}
                </div>
                <div className="space-y-1">
                  {NAV_LINKS.slice(1).map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.labelKey}
                        to={toPath(item.href)}
                        onClick={(e) => handleNavClick(e, item.href)}
                        className="w-full flex items-center justify-between p-3 text-gray-700 font-semibold text-sm hover:bg-primary-50 hover:text-primary-600 rounded-xl transition-all cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 whitespace-nowrap">
                          <Icon className="text-gray-400 text-base shrink-0" />
                          {t(item.labelKey)}
                        </span>
                        <FiChevronRight className="text-gray-400 text-sm shrink-0" />
                      </Link>
                    );
                  })}
                </div>
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100/60 border border-amber-300 shadow-xs">
                  <div className="flex items-center gap-2 text-amber-900 font-bold text-xs mb-1">
                    <FiBriefcase className="text-amber-600 text-base shrink-0" />
                    <span className="whitespace-nowrap">{t("lp_nav_mob_franchise_title")}</span>
                  </div>
                  <p className="text-[11px] text-amber-800/80 mb-3 leading-relaxed">
                    {t("lp_nav_mob_franchise_desc")}
                  </p>
                  <a
                    href={getFranchisePortalUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className="w-full py-2.5 px-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>{t("lp_nav_mob_franchise_cta")}</span>
                    <FiExternalLink className="text-xs shrink-0" />
                  </a>
                </div>
              </div>
              <div className="p-4 border-t border-gray-100 bg-gray-50/60 space-y-2">
                {isAuthenticated ? (
                  <Link
                    to="/preconfigured-combo-kit"
                    onClick={() => setMenuOpen(false)}
                    className="w-full py-3 bg-primary-600 hover:bg-primary-700 text-white font-bold rounded-xl text-sm transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <FiShoppingBag className="shrink-0" />
                    <span>{t("lp_nav_mob_open_dashboard")}</span>
                  </Link>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to="/auth/signup"
                      onClick={() => setMenuOpen(false)}
                      className="w-full py-2.5 bg-white hover:bg-blue-50/80 text-[#132a68] border border-blue-300 font-bold rounded-full text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <FiUserPlus className="shrink-0 text-[#132a68]" />
                      <span>{t("lp_nav_sign_up")}</span>
                    </Link>
                    <Link
                      to="/auth/login"
                      onClick={() => setMenuOpen(false)}
                      className="w-full py-2.5 bg-[#132a68] hover:bg-[#0c1d4a] text-white font-bold rounded-full text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <FiUser className="shrink-0" />
                      <span>{t("lp_nav_login")}</span>
                    </Link>
                  </div>
                )}
                <div className="pt-2 text-center">
                  <a
                    href="tel:7777939842"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-primary-600 whitespace-nowrap"
                  >
                    <FiPhone className="text-primary-500 shrink-0" />
                    {t("lp_nav_helpline")}
                  </a>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
