import { useRef, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Swiper, SwiperSlide } from "swiper/react";
import { Autoplay, Pagination, EffectFade } from "swiper/modules";
import "swiper/css";
import "swiper/css/pagination";
import "swiper/css/effect-fade";
import { Link } from "react-router-dom";
import { FiArrowRight, FiSun, FiZap } from "react-icons/fi";
import heroImg from "../../assets/images/hero_solar_house.png";
import { useLanguage } from "@/i18n/LanguageContext";
import SolarCartoonRunner, { FestivalAnimationLayerSet, getAnimationLayersForPlacement, getAnimationPlacements } from "@/Components/storefront/SolarCartoonRunner";
import "../../styles/festivalAnimations.css";

const SLIDES = [
  {
    id: 1,
    tag: "🌞 India's #1 Solar Kits Marketplace",
    title: "Complete Solar Kits\nFor Homes & Business",
    subtitle: "Certified pre-configured & custom solar kits — panels, inverter, mounting structure & BOS in one box. Save up to ₹78,000 with PM Surya Ghar Subsidy.",
    cta1: { label: "Shop Solar Kits", href: "/shop" },
    bg: "from-navy via-primary-700 to-primary-500",
    image: heroImg,
  },
  {
    id: 2,
    tag: "💰 PM Surya Ghar Yojana",
    title: "Get Govt. Subsidy\nUp to ₹78,000 on Solar Kits",
    subtitle: "Under PM Surya Ghar Muft Bijli Yojana, install 1kW-3kW Rooftop Solar Kits with verified subsidy approval. Apply now through SolarKits!",
    cta1: { label: "Check Subsidy Kits", href: "/shop" },
    bg: "from-[#0D3B6E] via-[#1565C0] to-[#29ABE2]",
    image: heroImg,
  },
  {
    id: 3,
    tag: "⚡ Complete Plug & Play Solar Kits",
    title: "Everything You Need\nin One Box",
    subtitle: "From 1kW Home Kits to 100kW Commercial Kits — our complete kits include high-efficiency panels, inverter, mounting structures & AC/DC BOS. Fast delivery across India!",
    cta1: { label: "View Solar Kits", href: "/shop" },
    bg: "from-[#0D3B6E] to-primary-600",
    image: heroImg,
  },
];

export default function HeroSection({ heroConfig }) {
  const { t } = useLanguage();
  const [festPayload, setFestPayload] = useState(() => (typeof window !== "undefined" ? window.__skActiveFestival || null : null));

  useEffect(() => {
    const onFest = (e) => setFestPayload(e.detail || null);
    window.addEventListener("sk:active-festival", onFest);
    if (!window.__skActiveFestival) {
      const apiBase = String(import.meta.env.VITE_API_URL || "http://localhost:5000/api")
        .replace(/\/api\/?$/i, "")
        .replace(/\/+$/, "");
      fetch(`${apiBase}/admin-api/website-content/public/active-festival?site=solar-store`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json) {
            window.__skActiveFestival = json;
            setFestPayload(json);
          }
        })
        .catch(() => {});
    }
    return () => window.removeEventListener("sk:active-festival", onFest);
  }, []);

  if (heroConfig && heroConfig.enabled === false) return null;

  const festCamp = festPayload?.active ? festPayload.campaign : null;
  const festBanner = festCamp?.banners?.enabled ? festCamp.banners?.sites?.["solar-store"] : null;
  const festAnim = festCamp?.animation || {};
  const heroOverlayEl = <FestivalAnimationLayerSet anim={festAnim} placement="hero_overlay" variant="hero_overlay" />;
  const hasHeroBottom = getAnimationLayersForPlacement(festAnim, "hero_bottom").length > 0;
  const heroCartoonEl = hasHeroBottom ? (
    <div className="bg-gradient-to-r from-[#0d1e3a] via-[#1e3a8a] to-[#0d1e3a]">
      <FestivalAnimationLayerSet anim={festAnim} placement="hero_bottom" variant="hero" />
    </div>
  ) : null;

  if (festBanner?.image_url && festCamp.banners?.display_mode === "replace_hero") {
    const href = festBanner.cta_url || "/shop";
    const isExt = /^https?:\/\//i.test(href);
    const imgEl = (
      <img
        src={festBanner.image_url}
        alt={festBanner.alt || festCamp.name || "Festival Offer Banner"}
        className="w-full h-auto max-h-[620px] object-cover object-center block"
      />
    );
    return (
      <section id="hero" className="relative w-full bg-[#0d1e3a]">
        <div className="relative w-full overflow-hidden">
          {isExt ? (
            <a href={href} className="block w-full">{imgEl}</a>
          ) : (
            <Link to={href} className="block w-full">{imgEl}</Link>
          )}
          {heroOverlayEl}
        </div>
        {heroCartoonEl}
      </section>
    );
  }

  const defaultSlides = [
    {
      id: 1,
      tag: t("lp_hero_s1_tag"),
      title: t("lp_hero_s1_title"),
      subtitle: t("lp_hero_s1_sub"),
      cta1: { label: t("lp_hero_s1_cta"), href: "/shop" },
      bg: "from-navy via-primary-700 to-primary-500",
      image: heroImg,
    },
    {
      id: 2,
      tag: t("lp_hero_s2_tag"),
      title: t("lp_hero_s2_title"),
      subtitle: t("lp_hero_s2_sub"),
      cta1: { label: t("lp_hero_s2_cta"), href: "/shop" },
      bg: "from-[#0D3B6E] via-[#1565C0] to-[#29ABE2]",
      image: heroImg,
    },
    {
      id: 3,
      tag: t("lp_hero_s3_tag"),
      title: t("lp_hero_s3_title"),
      subtitle: t("lp_hero_s3_sub"),
      cta1: { label: t("lp_hero_s3_cta"), href: "/shop" },
      bg: "from-[#0D3B6E] to-primary-600",
      image: heroImg,
    },
  ];
  const slides = heroConfig?.slides && heroConfig.slides.length > 0 ? heroConfig.slides : defaultSlides;
  const trustBadges = heroConfig?.trust_badges && heroConfig.trust_badges.length > 0 ? heroConfig.trust_badges : [t("lp_hero_badge1"), t("lp_hero_badge2"), t("lp_hero_badge3"), t("lp_hero_badge4")];
  const stats = heroConfig?.stats && heroConfig.stats.length > 0 ? heroConfig.stats : [
    { val: "10,000+", label: t("lp_hero_stat1") },
    { val: "50 MW+", label: t("lp_hero_stat2") },
  ];

  const resolveCtaTarget = (href, label) => {
    if (
      !href ||
      href === "#products" ||
      href === "#subsidy" ||
      href.includes("shop") ||
      /shop|subsidy|kits|buy/i.test(label || "")
    ) {
      return { type: "internal", to: "/shop" };
    }
    if (href.startsWith("/")) {
      return { type: "internal", to: href };
    }
    if (href.startsWith("#")) {
      return { type: "hash", href };
    }
    return { type: "external", href };
  };

  const handleHashClick = (e, href) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    const el = document.querySelector(href);
    if (el) {
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const resolveHeroImage = (src, fallback) => {
    if (!src) return fallback;
    if (typeof src === "string" && (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:"))) {
      return src;
    }
    const apiBase = import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, "") || import.meta.env.VITE_BACKEND_URL || "http://localhost:5000";
    return `${apiBase}${src.startsWith("/") ? "" : "/"}${src}`;
  };

  return (
    <section id="hero" className="relative w-full">
      {festBanner?.image_url && festCamp?.banners?.display_mode === "prepend_slide" && (
        <a href={festBanner.cta_url || "/shop"} className="block w-full bg-[#0d1e3a]">
          <img
            src={festBanner.image_url}
            alt={festBanner.alt || festCamp.name || "Festival Offer Banner"}
            className="w-full h-auto max-h-[520px] object-cover object-center block"
          />
        </a>
      )}
            <h1 className="sr-only">
        {t("lp_hero_sr_title")}
      </h1>
      <div className="relative w-full overflow-hidden">
      <Swiper
        key={slides.map((s, i) => `${s.id || i}-${s.title}-${s.image || ''}-${s.image_opacity || ''}`).join('_')}
        modules={[Autoplay, Pagination, EffectFade]}
        effect="fade"
        autoplay={{ delay: 5000, disableOnInteraction: false, pauseOnMouseEnter: false }}
        pagination={{ clickable: true }}
        loop={slides.length > 1}
        speed={800}
        className="w-full h-auto min-h-[470px] sm:min-h-[540px] md:h-[600px] lg:h-[660px]"
      >
        {slides.map((slide, idx) => (
          <SwiperSlide key={slide.id || idx} className="h-auto md:h-full">
            <div className={`relative w-full h-full min-h-[470px] sm:min-h-[540px] md:min-h-0 bg-gradient-to-r ${slide.bg || "from-navy via-primary-700 to-primary-500"}`}>
              {/* Background image */}
              <img
                src={resolveHeroImage(slide.image || heroConfig?.bg_image, heroImg)}
                alt={slide.title ? slide.title.replace(/\n/g, " ") : "Solar Kits"}
                style={{
                  opacity: slide.image_opacity ? Number(slide.image_opacity) / 100 : 0.3,
                }}
                className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500"
                onError={(e) => {
                  if (e.target.src !== heroImg) {
                    e.target.src = heroImg;
                  }
                }}
              />
              {/* Overlay */}
              <div className="hero-overlay absolute inset-0" />

              {/* Content */}
              <div className="relative z-10 h-full max-w-7xl mx-auto px-4 sm:px-6 pt-24 pb-16 sm:pt-28 sm:pb-20 md:py-0 flex items-center">
                <motion.div
                  key={slide.id || idx}
                  initial={{ opacity: 0, x: -40 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.7, ease: "easeOut" }}
                  className="max-w-xl"
                >
                  {/* Tag */}
                  {slide.tag && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.15 }}
                      className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-sm border border-white/25 text-white text-xs sm:text-sm font-semibold px-3 sm:px-4 py-1.5 rounded-full mb-4 sm:mb-5"
                    >
                      {slide.tag}
                    </motion.div>
                  )}

                  {/* Title */}
                  <motion.h2
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25 }}
                    className="font-heading text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white leading-tight mb-3 sm:mb-4 whitespace-pre-line"
                  >
                    {slide.title}
                  </motion.h2>

                  {/* Subtitle */}
                  <motion.p
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35 }}
                    className="text-white/85 text-sm sm:text-base md:text-lg leading-relaxed mb-6 sm:mb-8 max-w-md"
                  >
                    {slide.subtitle}
                  </motion.p>

                  {/* CTAs */}
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.45 }}
                    className="flex flex-wrap gap-3 sm:gap-4"
                  >
                    {slide.cta1 && slide.cta1.label && (() => {
                      const target = resolveCtaTarget(slide.cta1.href, slide.cta1.label);
                      const cls = "flex items-center gap-2 px-5 sm:px-6 py-3 sm:py-3.5 bg-accent hover:bg-accent-600 text-white font-bold text-sm sm:text-base rounded-xl shadow-lg hover:shadow-glow transition-all duration-300 group cursor-pointer";
                      if (target.type === "internal") {
                        return (
                          <Link to={target.to} className={cls}>
                            {slide.cta1.label}
                            <FiArrowRight className="group-hover:translate-x-1 transition-transform" />
                          </Link>
                        );
                      }
                      if (target.type === "hash") {
                        return (
                          <a href={target.href} onClick={(e) => handleHashClick(e, target.href)} className={cls}>
                            {slide.cta1.label}
                            <FiArrowRight className="group-hover:translate-x-1 transition-transform" />
                          </a>
                        );
                      }
                      return (
                        <a href={target.href} target="_blank" rel="noopener noreferrer" className={cls}>
                          {slide.cta1.label}
                          <FiArrowRight className="group-hover:translate-x-1 transition-transform" />
                        </a>
                      );
                    })()}
                    {slide.cta2 && slide.cta2.label && !/buy\s*now|calculate\s*savings/i.test(slide.cta2.label) && (() => {
                      const target = resolveCtaTarget(slide.cta2.href || "/shop", slide.cta2.label);
                      const cls = "flex items-center gap-2 px-5 sm:px-6 py-3 sm:py-3.5 bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white font-semibold text-sm sm:text-base rounded-xl border border-white/30 transition-all duration-300";
                      if (target.type === "internal") {
                        return <Link to={target.to} className={cls}>{slide.cta2.label}</Link>;
                      }
                      if (target.type === "hash") {
                        return <a href={target.href} onClick={(e) => handleHashClick(e, target.href)} className={cls}>{slide.cta2.label}</a>;
                      }
                      return <a href={target.href} target="_blank" rel="noopener noreferrer" className={cls}>{slide.cta2.label}</a>;
                    })()}
                  </motion.div>

                  {/* Trust badges */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.6 }}
                    className="flex flex-wrap items-center gap-3 sm:gap-4 mt-6 sm:mt-8"
                  >
                    {trustBadges.map((b) => (
                      <span key={b} className="text-white/75 text-[11px] sm:text-xs font-medium">{b}</span>
                    ))}
                  </motion.div>
                </motion.div>
              </div>
            </div>
          </SwiperSlide>
        ))}
      </Swiper>

      {/* Floating stat cards — Tablet & Desktop */}
      <div className="hidden md:flex absolute bottom-6 lg:bottom-8 right-5 lg:right-8 z-20 gap-3 lg:gap-4">
        {stats.map((s, idx) => (
          <motion.div
            key={s.label || idx}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.8 }}
            className="glass-card rounded-2xl px-5 py-3 flex items-center gap-3 shadow-card"
          >
            {idx === 0 ? <FiSun className="text-accent text-xl" /> : <FiZap className="text-sky-solar text-xl" />}
            <div>
              <div className="text-navy font-extrabold text-lg leading-none">{s.val}</div>
              <div className="text-gray-500 text-xs mt-0.5">{s.label}</div>
            </div>
          </motion.div>
        ))}
      </div>
      {heroOverlayEl}
      </div>
      {heroCartoonEl}
    </section>
  );
}
