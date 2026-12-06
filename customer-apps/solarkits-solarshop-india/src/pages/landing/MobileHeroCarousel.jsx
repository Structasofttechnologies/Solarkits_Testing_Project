import { useState, useEffect, useMemo } from "react";
import { FiChevronLeft, FiChevronRight, FiArrowRight, FiCheck, FiPause, FiPlay } from "react-icons/fi";
import axios from "axios";
import "./mobileHero.css";

const getStoreUrl = (kw, isFranchise) => {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  if (isFranchise) {
    return isLocal ? "http://localhost:5178" : "https://franchise.solarkits.in";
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

const SLIDE_DETAILS_BY_ID = {
  "1kw": {
    badge: "PM SURYA GHAR SUBSIDY • UP TO ₹45,000",
    heading: "1 kW On-Grid DCR Solar Kit",
    subHeading: "2 × 540Wp Panels + Smart Inverter + BOSkit",
    bullets: [
      "Ideal for 1–2 BHK Homes & Small Offices",
      "100% Certified DCR & MNRE Approved Components",
      "Pre-Wired AC/DC Protection Box & MC4 Leads",
      "25 Years Module Performance Warranty",
    ],
  },
  "2kw": {
    badge: "PM SURYA GHAR SUBSIDY • UP TO ₹66,000",
    heading: "2 kW On-Grid DCR Solar Kit",
    subHeading: "4 × 500Wp Panels + Smart Inverter + BOSkit",
    bullets: [
      "Most Popular Choice for 2–3 BHK Homes",
      "100% Certified DCR & MNRE Approved Components",
      "Complete Pre-Wired AC/DC BOSkit & MC4 Leads",
      "25 Years Module Performance Warranty",
    ],
  },
  "3kw": {
    badge: "PM SURYA GHAR SUBSIDY • UP TO ₹78,000",
    heading: "3 kW On-Grid DCR Solar Kit",
    subHeading: "6 × 500Wp Panels + Smart Inverter + BOSkit",
    bullets: [
      "Maximum Govt. Subsidy Benefit for 3 BHK + AC",
      "Tier-1 Bifacial / TOPCon DCR Solar Modules",
      "Smart Wi-Fi String / Micro Inverter Options",
      "25 Years Module Performance Warranty",
    ],
  },
  "1_2_3kw": {
    badge: "PM SURYA GHAR SUBSIDY • UP TO ₹78,000",
    heading: "On-Grid DCR Solar Kits (1–3 kW)",
    subHeading: "Complete Plug & Play Solar Kits in One Box",
    bullets: [
      "High-Efficiency 500W+ Bifacial / TOPCon Panels",
      "Smart Wi-Fi String & Micro Inverters Included",
      "Certified SolarKits BOSkit & Mounting Hardware",
      "25 Years Performance Warranty & Direct Dispatch",
    ],
  },
  franchise: {
    badge: "AUTHORISED REGIONAL FRANCHISE PARTNERSHIP",
    heading: "Become a SolarKits Franchisee",
    subHeading: "Exclusive Territory Rights & High B2B Margin",
    bullets: [
      "Protected District Pin-Codes & Territory Rights",
      "Direct Factory Supply on 1kW–100kW Solar Kits",
      "Pre-Qualified B2B EPC Leads in Your Region",
      "Dedicated Portal with Real-Time Margin Ledger",
    ],
  },
};

/**
 * Mobile (<768px) stacked two-box layout & Tablet (768px-1023px) 2-column hero carousel.
 * Desktop (>=1024px) continues using the full-width horizontal banner carousel unchanged.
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
      .catch(() => {});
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
      const meta = SLIDE_DETAILS_BY_ID[slide.id] || {
        badge: "CERTIFIED SOLAR COMBO KIT",
        heading: slide.title || "SolarKits DCR Solar System",
        subHeading: "Panels + Smart Inverter + Pre-Wired BOSkit",
        bullets: [
          "100% Certified DCR & MNRE Approved Hardware",
          "Fast Pan-India Delivery with Transit Insurance",
        ],
      };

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
        badge: meta.badge,
        heading: matchedKit?.kitName || matchedKit?.name || meta.heading,
        subHeading:
          matchedKit?.panel?.technologyType && matchedKit?.inverter?.category
            ? `${matchedKit.panel.quantity || ""} × ${matchedKit.panel.technologyType} + ${matchedKit.inverter.category} + BOSkit`
            : meta.subHeading,
        bullets: meta.bullets,
        ctaHref: getStoreUrl(slide.kw, slide.isFranchise),
      };
    });
  }, [slides, liveKits]);

  if (!enrichedSlides.length) return null;
  const activeSlide = enrichedSlides[index % enrichedSlides.length];

  const handlePrev = () => {
    setIndex((prev) => (prev - 1 + enrichedSlides.length) % enrichedSlides.length);
  };

  const handleNext = () => {
    setIndex((prev) => (prev + 1) % enrichedSlides.length);
  };

  return (
    <div className="hero-responsive-wrap">
      {/* Stacked on Mobile (<768px), 2-Column Balanced Grid on Tablet (768px-1023px) */}
      <div className="hero-responsive-grid">
        {/* BOX 1 (Top on Mobile, Left on Tablet): Crisp Readable Specifications Card */}
        <div className="hero-resp-info-card">
          <div className="hero-resp-badge">{activeSlide.badge}</div>
          <h1 className="hero-resp-title">{activeSlide.heading}</h1>
          <p className="hero-resp-subtitle">{activeSlide.subHeading}</p>

          <ul className="hero-resp-bullets">
            {activeSlide.bullets.map((point, idx) => (
              <li key={idx}>
                <FiCheck className="hero-resp-check" />
                <span>{point}</span>
              </li>
            ))}
          </ul>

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

        {/* BOX 2 (Bottom on Mobile, Right on Tablet): Product Card Crop + Embedded CTA */}
        <div className="hero-resp-visual-card">
          <div className="hero-resp-visual-frame">
            <img
              src={activeSlide.url}
              alt={activeSlide.alt || activeSlide.heading}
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
