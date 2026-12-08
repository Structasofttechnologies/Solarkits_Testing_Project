import { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FiChevronLeft, FiChevronRight, FiPause, FiPlay, FiArrowRight } from "react-icons/fi";
import MobileHeroCarousel from "./MobileHeroCarousel";

const AUTOPLAY_DURATION = 5000; // 5 seconds per slide

export default function HeroSection({ heroConfig }) {
  const slides = useMemo(() => {
    const raw = Array.isArray(heroConfig?.slides) ? heroConfig.slides : [];
    return raw
      .map((s, idx) => ({
        id: s.id || `slide_${idx}`,
        url: s.imageUrl || s.url || "",
        alt: s.title || s.heading || "",
        title: s.title || s.heading || "",
        heading: s.heading || s.title || "",
        subHeading: s.subHeading || "",
        badge: s.badge || "",
        bullets: Array.isArray(s.bullets) ? s.bullets.filter(Boolean) : [],
        buttonLabel: s.buttonLabel !== undefined ? s.buttonLabel : (heroConfig?.cta_primary?.label || ""),
        secondaryButtonLabel: s.secondaryButtonLabel || "",
        secondaryButtonUrl: s.secondaryButtonUrl || heroConfig?.cta_secondary?.href || "",
        kw: s.kw ? Number(s.kw) : null,
        isFranchise:
          Boolean(s.isFranchise) ||
          /franchise/i.test(`${s.title || ""} ${s.heading || ""} ${s.ctaUrl || ""}`),
        ctaUrl: s.ctaUrl || "",
      }))
      .map((s) => ({
        ...s,
        buttonLabel:
          s.buttonLabel && s.buttonLabel.trim()
            ? s.buttonLabel
            : s.isFranchise
            ? "BECOME A FRANCHISEE"
            : "BUY KITS",
      }))
      .filter((s) => s.url || s.title);
  }, [heroConfig]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (currentIndex >= slides.length) {
      setCurrentIndex(0);
    }
  }, [slides.length, currentIndex]);

  // Preload dynamic slide images
  useEffect(() => {
    slides.forEach((s) => {
      if (s.url) {
        const img = new Image();
        img.src = s.url;
      }
    });
  }, [slides]);

  const handleNext = () => {
    if (slides.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % slides.length);
  };

  const handlePrev = () => {
    if (slides.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const handleSelectSlide = (idx) => {
    setCurrentIndex(idx);
  };

  // Direct Store / Franchisee Redirection
  const handleCtaClick = () => {
    const current = slides[currentIndex];
    if (!current) return;
    if (current.ctaUrl) {
      window.open(current.ctaUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const isLocal = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
    const storeBase = import.meta.env.VITE_STORE_URL || (isLocal ? "http://localhost:5179" : "https://store.solarkits.in");
    const franchiseBase = import.meta.env.VITE_FRANCHISE_URL || "https://franchise.solarkits.in";

    if (current.isFranchise) {
      window.open(franchiseBase, "_blank", "noopener,noreferrer");
    } else if (current.kw) {
      window.open(`${storeBase}/shop?kw=${current.kw}`, "_blank", "noopener,noreferrer");
    } else {
      window.open(`${storeBase}/shop`, "_blank", "noopener,noreferrer");
    }
  };

  // Autoplay Effect
  useEffect(() => {
    if (isPlaying && slides.length > 1) {
      timerRef.current = setInterval(() => {
        setCurrentIndex((prev) => (prev + 1) % slides.length);
      }, AUTOPLAY_DURATION);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [currentIndex, isPlaying, slides.length]);

  // Swipe Gesture Handling
  const minSwipeDistance = 50;

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    if (distance > minSwipeDistance) {
      handleNext();
    } else if (distance < -minSwipeDistance) {
      handlePrev();
    }
  };

  if (slides.length === 0) {
    return (
      <section id="hero" className="hero-section" style={{ minHeight: "320px", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ textAlign: "center", padding: "3rem 1.5rem", color: "#e2e8f0" }}>
          {heroConfig?.badge_text && <div style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.75rem", color: "#F49222" }}>{heroConfig.badge_text}</div>}
          {heroConfig?.headline && <h1 style={{ fontSize: "2rem", fontWeight: 800, marginBottom: "0.5rem" }}>{heroConfig.headline}</h1>}
          {heroConfig?.subtitle && <p style={{ fontSize: "0.95rem", opacity: 0.85, maxWidth: "640px", margin: "0 auto" }}>{heroConfig.subtitle}</p>}
        </div>
      </section>
    );
  }

  const activeSlide = slides[currentIndex] || slides[0];

  return (
    <section
      id="hero"
      className="hero-section"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onMouseEnter={() => setIsPlaying(false)}
      onMouseLeave={() => setIsPlaying(true)}
    >
      <MobileHeroCarousel slides={slides} />

      <div
        className="hero-slides-stage"
        onClick={handleCtaClick}
        style={{ cursor: "pointer" }}
      >
        {/* Background Image Base Layer (Guarantees no black screen and natural aspect ratio height on mobile) */}
        <img
          src={activeSlide.url}
          alt=""
          className="hero-base-img"
        />

          {/* Cross-Fade Motion Layer */}
          <div style={{ position: "absolute", inset: 0 }}>
            <AnimatePresence initial={false}>
              <motion.img
                key={activeSlide.id}
                src={activeSlide.url}
                alt={activeSlide.alt}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6, ease: "easeInOut" }}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  objectPosition: "center",
                  display: "block",
                }}
              />
            </AnimatePresence>
          </div>

          {/* Floating Glassmorphic Left Arrow Button */}
          <button
            onClick={(e) => { e.stopPropagation(); handlePrev(); }}
            aria-label="Previous Slide"
            className="hero-arrow hero-arrow-left"
            style={{
              background: "rgba(15, 23, 42, 0.45)",
              backdropFilter: "blur(12px)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
              cursor: "pointer",
              boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)",
              transition: "all 0.3s ease",
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = "rgba(255, 255, 255, 0.25)";
              e.currentTarget.style.scale = "1.1";
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = "rgba(15, 23, 42, 0.45)";
              e.currentTarget.style.scale = "1";
            }}
          >
            <FiChevronLeft size={22} />
          </button>

          {/* Floating Glassmorphic Right Arrow Button */}
          <button
            onClick={(e) => { e.stopPropagation(); handleNext(); }}
            aria-label="Next Slide"
            className="hero-arrow hero-arrow-right"
            style={{
              background: "rgba(15, 23, 42, 0.45)",
              backdropFilter: "blur(12px)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
              cursor: "pointer",
              boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)",
              transition: "all 0.3s ease",
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = "rgba(255, 255, 255, 0.25)";
              e.currentTarget.style.scale = "1.1";
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = "rgba(15, 23, 42, 0.45)";
              e.currentTarget.style.scale = "1";
            }}
          >
            <FiChevronRight size={22} />
          </button>
          {/* Overlaid Interactive Action Buttons (Old Position over Banner) */}
          {(activeSlide.buttonLabel || activeSlide.secondaryButtonLabel) && (
            <div className="hero-cta-wrap" onClick={(e) => e.stopPropagation()}>
              {activeSlide.buttonLabel && (
                <motion.button
                  onClick={handleCtaClick}
                  className="hero-cta-btn"
                  whileHover={{ scale: 1.05, boxShadow: "0 10px 25px rgba(244, 146, 34, 0.45)" }}
                  whileTap={{ scale: 0.96 }}
                  style={{
                    background: "linear-gradient(135deg, #F59E0B 0%, #EA580C 100%)",
                    color: "#ffffff",
                    borderRadius: "10px",
                    fontWeight: 800,
                    cursor: "pointer",
                    border: "1px solid rgba(255, 255, 255, 0.25)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "10px",
                    boxShadow: "0 6px 20px rgba(234, 88, 12, 0.4)",
                    fontFamily: "inherit",
                    letterSpacing: "0.4px",
                  }}
                >
                  <span>{activeSlide.buttonLabel}</span>
                  <FiArrowRight style={{ strokeWidth: 2.8 }} />
                </motion.button>
              )}
              {activeSlide.secondaryButtonLabel && (
                <motion.button
                  onClick={() => {
                    const target = activeSlide.secondaryButtonUrl;
                    if (!target) return;
                    if (target.startsWith("#")) {
                      const el = document.querySelector(target);
                      if (el) el.scrollIntoView({ behavior: "smooth" });
                      return;
                    }
                    window.open(target, "_blank", "noopener,noreferrer");
                  }}
                  className="hero-cta-btn"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.96 }}
                  style={{
                    background: "rgba(15, 23, 42, 0.75)",
                    backdropFilter: "blur(12px)",
                    color: "#ffffff",
                    borderRadius: "10px",
                    fontWeight: 800,
                    cursor: "pointer",
                    border: "1px solid rgba(255, 255, 255, 0.3)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "10px",
                    fontFamily: "inherit",
                    letterSpacing: "0.4px",
                  }}
                >
                  <span>{activeSlide.secondaryButtonLabel}</span>
                  <FiArrowRight style={{ strokeWidth: 2.8 }} />
                </motion.button>
              )}
            </div>
          )}

          {/* Bottom Floating Control Bar (Dots + Play/Pause) */}
          <div
            className="hero-controls-bar"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "rgba(15, 23, 42, 0.65)",
              backdropFilter: "blur(16px)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "50px",
              display: "flex",
              alignItems: "center",
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.4)",
            }}
          >
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              aria-label={isPlaying ? "Pause Auto Play" : "Start Auto Play"}
              style={{
                background: "transparent",
                border: "none",
                color: "#ffffff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 0,
              }}
            >
              {isPlaying ? <FiPause size={16} /> : <FiPlay size={16} />}
            </button>

            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              {slides.map((img, idx) => (
                <button
                  key={img.id}
                  onClick={() => handleSelectSlide(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  style={{
                    width: idx === currentIndex ? "28px" : "10px",
                    height: "10px",
                    borderRadius: "6px",
                    background: idx === currentIndex ? "#F49222" : "rgba(255, 255, 255, 0.35)",
                    border: "none",
                    cursor: "pointer",
                    transition: "all 0.35s cubic-bezier(0.4, 0, 0.2, 1)",
                    padding: 0,
                  }}
                />
              ))}
            </div>

            <span style={{ fontSize: "11px", fontWeight: 700, color: "rgba(255,255,255,0.75)" }}>
              {currentIndex + 1} / {slides.length}
            </span>
          </div>
        </div>

          {/* Top Auto-Slide Progress Bar */}
          {isPlaying && (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: "4px",
                background: "rgba(255, 255, 255, 0.15)",
                zIndex: 20,
              }}
            >
              <motion.div
                key={currentIndex}
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: AUTOPLAY_DURATION / 1000, ease: "linear" }}
                style={{
                  height: "100%",
                  background: "#F49222",
                  boxShadow: "0 0 10px #F49222",
                }}
              />
            </div>
          )}
        </section>
        );
}
