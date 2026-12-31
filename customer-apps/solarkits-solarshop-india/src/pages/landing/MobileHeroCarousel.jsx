import { useState, useEffect, useMemo } from "react";
import { FiChevronLeft, FiChevronRight, FiArrowRight, FiCheck, FiPause, FiPlay } from "react-icons/fi";
import axios from "axios";
import "./mobileHero.css";

const getStoreUrl = (kw, isFranchise) => {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  if (isFranchise) {
    return import.meta.env.VITE_FRANCHISE_URL || "https://franchise.solarkits.in";
  }
  const base = isLocal ? "http://localhost:5179" : "https://store.solarkits.in";
  return kw ? `${base}/preconfigured-combo-kit?kw=${kw}` : `${base}/preconfigured-combo-kit`;
};

const getApiBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
  }
  return import.meta.env.VITE_BACKEND_URL || "http://localhost:5000";
};

/**
 * Mobile (<768px) stacked two-box layout & Tablet (768px-1023px) 2-column hero carousel.
 * Desktop (>=1024px) continues using the full-width horizontal banner carousel.
 */
export default function MobileHeroCarousel({ slides = [] }) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [liveKits, setLiveKits] = useState([]);

  useEffect(() => {
    let active = true;
    const apiBase = getApiBaseUrl();
    axios
      .get(`${apiBase}/api/india/v1/shop/combo-kits`, { timeout: 6000 })
      .then((res) => {
        const list = res.data?.data || res.data?.kits || [];
        if (active && Array.isArray(list)) {
          setLiveKits(list);
        }
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isPaused || slides.length <= 1) return undefined;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [isPaused, slides.length]);

  const enrichedSlides = useMemo(() => {
    return slides.map((slide) => {
      const matchedKit = slide.kw
        ? liveKits.find(
          (k) =>
            Number(k.capacityKW || k.capacity_kw) === Number(slide.kw) &&
            /on.?grid|dcr|combo/i.test(k.kitName || k.name || k.category || "")
        ) ||
        liveKits.find((k) => Number(k.capacityKW || k.capacity_kw) === Number(slide.kw))
        : null;

      return {
        ...slide,
        badge: slide.badge || "",
        heading: slide.heading || slide.title || matchedKit?.kitName || matchedKit?.name || "",
        subHeading:
          slide.subHeading ||
          (matchedKit?.panel?.technologyType && matchedKit?.inverter?.category
            ? `${matchedKit.panel.quantity || ""} × ${matchedKit.panel.technologyType} + ${matchedKit.inverter.category} + BOSkit`
            : ""),
        bullets: Array.isArray(slide.bullets) ? slide.bullets.filter(Boolean) : [],
        ctaHref: slide.ctaUrl || getStoreUrl(slide.kw, slide.isFranchise),
      };
    });
  }, [slides, liveKits]);

  if (!enrichedSlides.length) return null;
  const activeSlide = enrichedSlides[index % enrichedSlides.length];
  const hasInfoContent = Boolean(
    activeSlide.badge ||
    activeSlide.heading ||
    activeSlide.subHeading ||
    activeSlide.bullets.length > 0
  );

  const handlePrev = () => {
    setIndex((prev) => (prev - 1 + enrichedSlides.length) % enrichedSlides.length);
  };

  const handleNext = () => {
    setIndex((prev) => (prev + 1) % enrichedSlides.length);
  };

  return (
    <div className="hero-responsive-wrap">
      {/* Stacked on Mobile (<768px), 2-Column Balanced Grid on Tablet (768px-1023px) */}
      <div className={`hero-responsive-grid ${hasInfoContent ? "" : "is-image-only"}`}>
        {/* BOX 1 (Top on Mobile, Left on Tablet): Crisp Readable Specifications Card (only when slide has text) */}
        {hasInfoContent && (
          <div className="hero-resp-info-card">
            {activeSlide.badge && <div className="hero-resp-badge">{activeSlide.badge}</div>}
            {activeSlide.heading && <h2 className="hero-resp-title">{activeSlide.heading}</h2>}
            {activeSlide.subHeading && <p className="hero-resp-subtitle">{activeSlide.subHeading}</p>}

            {activeSlide.bullets.length > 0 && (
              <ul className="hero-resp-bullets">
                {activeSlide.bullets.map((point, idx) => (
                  <li key={idx}>
                    <FiCheck className="hero-resp-check" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Tablet-only CTA placement inside left info column */}
            <div className="hero-resp-cta-tablet">
              <a
                href={activeSlide.ctaHref}
                className="hero-resp-cta-btn"
              >
                <span>{activeSlide.buttonLabel || "EXPLORE SOLAR KITS"}</span>
                <FiArrowRight />
              </a>
            </div>
          </div>
        )}

        {/* BOX 2 (Bottom on Mobile, Right on Tablet): Full Uncropped Banner Visual + Embedded CTA */}
        <div className="hero-resp-visual-card">
          <div className="hero-resp-visual-frame">
            <img
              src={activeSlide.url}
              alt={activeSlide.alt || activeSlide.heading || "SolarKits Banner"}
              className="hero-resp-cropped-img"
            />
          </div>

          {/* Mobile-only prominent CTA anchored at bottom inside Box 2 */}
          <div className="hero-resp-cta-mobile">
            <a
              href={activeSlide.ctaHref}
              className="hero-resp-cta-btn hero-resp-cta-btn--full"
            >
              <span>{activeSlide.buttonLabel || "EXPLORE SOLAR KITS"}</span>
              <FiArrowRight />
            </a>
          </div>
        </div>
      </div>

      {/* Unobstructed Controls Bar Below Both Cards */}
      <div className="hero-resp-controls">
        <button
          type="button"
          onClick={handlePrev}
          aria-label="Previous slide"
          className="hero-resp-nav-btn"
        >
          <FiChevronLeft size={18} />
        </button>

        <div className="hero-resp-dots">
          <button
            type="button"
            onClick={() => setIsPaused((p) => !p)}
            aria-label={isPaused ? "Play slideshow" : "Pause slideshow"}
            className="hero-resp-pause-btn"
          >
            {isPaused ? <FiPlay size={12} /> : <FiPause size={12} />}
          </button>

          {enrichedSlides.map((s, idx) => (
            <button
              key={s.id || idx}
              type="button"
              onClick={() => setIndex(idx)}
              aria-label={`Slide ${idx + 1}`}
              className={`hero-resp-dot ${idx === index ? "is-active" : ""}`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={handleNext}
          aria-label="Next slide"
          className="hero-resp-nav-btn"
        >
          <FiChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}
