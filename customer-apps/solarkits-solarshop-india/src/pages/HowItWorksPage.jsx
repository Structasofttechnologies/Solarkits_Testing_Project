import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  FiArrowRight,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiLayers,
  FiPackage,
  FiShield,
  FiSun,
  FiTruck,
  FiZap,
} from "react-icons/fi";
import Navbar from "./landing/Navbar";
import HowItWorks from "./landing/HowItWorks";
import CtaBanner from "./landing/CtaBanner";
import FooterSection from "./landing/FooterSection";
import { getWebsiteLandingContent } from "../services/websiteContentService";
import Seo from "../components/Seo";

const getStoreBaseUrl = () => {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  return import.meta.env.VITE_STORE_URL || (isLocal ? "http://localhost:5179" : "https://store.solarkits.in");
};

const KIT_GUIDES = [
  {
    title: "On-Grid Rooftop Kits",
    category: "On-Grid",
    badge: "PM Surya Ghar Eligible",
    badgeColor: "#253880",
    badgeBg: "#eff6ff",
    summary: "Best for homes & businesses with reliable grid supply looking to cut electricity bills by up to 90%.",
    highlights: [
      "DCR & Non-DCR TopCon / Mono-PERC panels",
      "Smart Wi-Fi net-metering string inverter",
      "Pre-wired IP65 ACDB/DCDB & HDGI mounting",
    ],
  },
  {
    title: "Off-Grid Battery Kits",
    category: "Off-Grid",
    badge: "24x7 Power Backup",
    badgeColor: "#d97706",
    badgeBg: "#fffbeb",
    summary: "Designed for areas with frequent power cuts or zero grid connectivity, storing energy for night use.",
    highlights: [
      "High-efficiency solar panels + MPPT PCU",
      "Tubular or Lithium-ion battery bank options",
      "Complete DC protection & earthing kit",
    ],
  },
  {
    title: "Hybrid Storage Kits",
    category: "Hybrid",
    badge: "Grid + Battery",
    badgeColor: "#1e40af",
    badgeBg: "#dbeafe",
    summary: "Combines net-metering savings with automatic battery backup during grid outages.",
    highlights: [
      "Seamless switchover under 10ms",
      "Export surplus power to the DISCOM grid",
      "Scalable lithium storage compatibility",
    ],
  },
  {
    title: "Custom BOS & Mounting Kits",
    category: "BOS",
    badge: "Plug & Play BOS",
    badgeColor: "#15803d",
    badgeBg: "#f0fdf4",
    summary: "Pre-assembled Balance of System packages engineered to eliminate site-wiring errors and delays.",
    highlights: [
      "Pre-wired IP65 ACDB & DCDB enclosures",
      "UV-rated 4/6 sqmm DC & AC solar cables",
      "Chemical earthing & lightning arresters",
    ],
  },
];

const DELIVERY_TIMELINE = [
  {
    phase: "Day 0",
    title: "Order & Engineering Verification",
    desc: "Our solar engineers verify your kW capacity, roof type, and component compatibility.",
    icon: FiFileText,
  },
  {
    phase: "24–48 Hrs",
    title: "Pre-Assembly & Hub Dispatch",
    desc: "BOS boxes are pre-wired, tested, and packed with color-coded labels at our regional hub.",
    icon: FiPackage,
  },
  {
    phase: "3–6 Days",
    title: "Insured Pan-India Delivery",
    desc: "100% transit-insured delivery straight to your site across 18,000+ Indian pincodes.",
    icon: FiTruck,
  },
  {
    phase: "Post-Delivery",
    title: "Setup, SLD & Subsidy Support",
    desc: "Get single-line diagrams (SLD), wiring guides, and DISCOM / PM Surya Ghar documentation.",
    icon: FiShield,
  },
];

export default function HowItWorksPage() {
  const [dynamicContent, setDynamicContent] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);

    getWebsiteLandingContent()
      .then((data) => {
        if (data) setDynamicContent(data);
      })
      .catch(() => {});
  }, []);

  const getStoreUrl = (category) => {
    const storeBase = getStoreBaseUrl();
    return category
      ? `${storeBase}/shop?category=${encodeURIComponent(category)}`
      : `${storeBase}/shop`;
  };

  return (
    <div style={{ fontFamily: "'Inter', 'Outfit', system-ui, sans-serif", background: "#fff", color: "#0f172a" }}>
      <Seo
        title="How It Works — Pre-Engineered Solar Kits | SolarKits India"
        description="Learn how SolarKits pre-engineered On-Grid, Off-Grid, and Hybrid solar kits go from sizing verification to insured pan-India delivery."
        path="/how-it-works"
      />
      <Navbar />

      {/* Branded Hero Banner */}
      <section
        style={{
          position: "relative",
          overflow: "hidden",
          background: "linear-gradient(135deg, #253880 0%, #1d2c66 45%, #1965b0 100%)",
          padding: "clamp(108px, 12vw, 144px) clamp(16px, 4vw, 28px) clamp(56px, 7vw, 84px)",
          color: "#ffffff",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage: "radial-gradient(rgba(255,255,255,0.1) 1px, transparent 1px)",
            backgroundSize: "28px 28px",
            pointerEvents: "none",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: "-100px",
            right: "6%",
            width: "380px",
            height: "380px",
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(244,146,34,0.22) 0%, transparent 70%)",
            filter: "blur(45px)",
            pointerEvents: "none",
          }}
        />

        <div style={{ maxWidth: "1100px", margin: "0 auto", textAlign: "center", position: "relative", zIndex: 1 }}>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                background: "rgba(255,255,255,0.12)",
                border: "1px solid rgba(255,255,255,0.25)",
                borderRadius: "50px",
                padding: "6px 16px",
                marginBottom: "20px",
                color: "#f49222",
                fontSize: "0.78rem",
                fontWeight: 800,
                letterSpacing: "0.08em",
              }}
            >
              <FiSun /> HOW SOLARKITS WORKS
            </div>

            <h1
              style={{
                fontSize: "clamp(2rem, 4.2vw, 3.4rem)",
                fontWeight: 900,
                fontFamily: "'Outfit', sans-serif",
                lineHeight: 1.15,
                marginBottom: "18px",
              }}
            >
              From Sizing to Site Delivery —{" "}
              <span style={{ color: "#f49222" }}>Plug &amp; Play Solar Made Simple</span>
            </h1>

            <p
              style={{
                color: "rgba(255,255,255,0.84)",
                fontSize: "clamp(1rem, 1.4vw, 1.15rem)",
                maxWidth: "680px",
                margin: "0 auto 32px",
                lineHeight: 1.7,
              }}
            >
              Every SolarKit arrives pre-engineered with matched Tier-1 panels, smart inverters, and pre-wired BOS protection so your installation is faster, safer, and subsidy-ready.
            </p>

            <div style={{ display: "flex", gap: "14px", justifyContent: "center", flexWrap: "wrap" }}>
              <a
                href={getStoreUrl()}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: "14px 28px",
                  background: "linear-gradient(135deg, #f49222, #dd7e13)",
                  color: "#1d2c66",
                  borderRadius: "12px",
                  fontSize: "0.95rem",
                  fontWeight: 800,
                  border: "none",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  boxShadow: "0 10px 28px rgba(244,146,34,0.35)",
                  fontFamily: "inherit",
                  textDecoration: "none",
                }}
              >
                Browse Solar Store <FiArrowRight />
              </a>

              <a
                href="#how-it-works"
                style={{
                  padding: "14px 26px",
                  background: "rgba(255,255,255,0.1)",
                  border: "1.5px solid rgba(255,255,255,0.3)",
                  color: "#ffffff",
                  borderRadius: "12px",
                  fontSize: "0.95rem",
                  fontWeight: 700,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <FiZap /> View 4-Step Process
              </a>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 4-Step Ordering Process */}
      <div id="how-it-works">
        <HowItWorks howItWorksConfig={dynamicContent?.how_it_works} />
      </div>

      {/* Choose the Right Kit Type */}
      <section style={{ background: "#ffffff", padding: "clamp(52px, 7vw, 88px) clamp(16px, 4vw, 28px)" }}>
        <div style={{ maxWidth: "1280px", margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: "52px" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                background: "#dbeafe",
                border: "1px solid #93c5fd",
                borderRadius: "50px",
                padding: "5px 14px",
                marginBottom: "14px",
                color: "#1d4ed8",
                fontSize: "0.78rem",
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              <FiLayers /> CHOOSE YOUR ARCHITECTURE
            </div>
            <h2
              style={{
                fontSize: "clamp(1.75rem, 3vw, 2.5rem)",
                fontWeight: 800,
                color: "#0f172a",
                fontFamily: "'Outfit', sans-serif",
                marginBottom: "12px",
              }}
            >
              Which SolarKit Fits Your Requirement?
            </h2>
            <p style={{ color: "#64748b", fontSize: "1rem", maxWidth: "560px", margin: "0 auto", lineHeight: 1.7 }}>
              Compare our four core pre-engineered kit categories and jump straight into the Solar Store to configure your capacity.
            </p>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))", gap: "20px" }}>
            {KIT_GUIDES.map((kit) => (
              <div
                key={kit.title}
                style={{
                  background: "#f8fafc",
                  borderRadius: "20px",
                  padding: "26px",
                  border: "1.5px solid #e2e8f0",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <span
                  style={{
                    alignSelf: "flex-start",
                    background: kit.badgeBg,
                    color: kit.badgeColor,
                    border: `1px solid ${kit.badgeColor}30`,
                    borderRadius: "50px",
                    padding: "3px 12px",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    marginBottom: "14px",
                  }}
                >
                  {kit.badge}
                </span>

                <h3
                  style={{
                    fontSize: "1.12rem",
                    fontWeight: 800,
                    color: "#0f172a",
                    fontFamily: "'Outfit', sans-serif",
                    marginBottom: "10px",
                  }}
                >
                  {kit.title}
                </h3>

                <p style={{ color: "#64748b", fontSize: "0.875rem", lineHeight: 1.65, marginBottom: "16px" }}>
                  {kit.summary}
                </p>

                <ul style={{ listStyle: "none", padding: 0, margin: "0 0 22px", display: "flex", flexDirection: "column", gap: "8px", flex: 1 }}>
                  {kit.highlights.map((point) => (
                    <li
                      key={point}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "8px",
                        fontSize: "0.83rem",
                        color: "#334155",
                        lineHeight: 1.5,
                      }}
                    >
                      <FiCheckCircle style={{ color: "#15803d", flexShrink: 0, marginTop: "3px" }} />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>

                <a
                  href={getStoreUrl(kit.category)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    width: "100%",
                    padding: "11px 16px",
                    borderRadius: "12px",
                    background: "linear-gradient(135deg, #253880 0%, #1e40af 100%)",
                    color: "#ffffff",
                    fontWeight: 700,
                    fontSize: "0.86rem",
                    border: "none",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    fontFamily: "inherit",
                    textDecoration: "none",
                    boxSizing: "border-box",
                  }}
                >
                  Explore {kit.category} Kits <FiArrowRight />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Dispatch & Support Timeline */}
      <section style={{ background: "#f0f6ff", padding: "clamp(52px, 7vw, 88px) clamp(16px, 4vw, 28px)" }}>
        <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: "48px" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                background: "#fffbeb",
                border: "1px solid #fde68a",
                borderRadius: "50px",
                padding: "5px 14px",
                marginBottom: "14px",
                color: "#d97706",
                fontSize: "0.78rem",
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              <FiClock /> END-TO-END FULFILLMENT
            </div>
            <h2
              style={{
                fontSize: "clamp(1.75rem, 3vw, 2.4rem)",
                fontWeight: 800,
                color: "#0f172a",
                fontFamily: "'Outfit', sans-serif",
                marginBottom: "12px",
              }}
            >
              What Happens After You Place an Order?
            </h2>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "20px" }}>
            {DELIVERY_TIMELINE.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.phase}
                  style={{
                    background: "#ffffff",
                    borderRadius: "18px",
                    padding: "26px",
                    border: "1.5px solid #dbeafe",
                    boxShadow: "0 4px 18px rgba(37,56,128,0.06)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
                    <span
                      style={{
                        background: "#eff6ff",
                        color: "#253880",
                        padding: "4px 12px",
                        borderRadius: "50px",
                        fontSize: "0.75rem",
                        fontWeight: 800,
                      }}
                    >
                      {item.phase}
                    </span>
                    <div
                      style={{
                        width: "40px",
                        height: "40px",
                        borderRadius: "12px",
                        background: "#fffbeb",
                        color: "#f49222",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "1.15rem",
                      }}
                    >
                      <Icon />
                    </div>
                  </div>
                  <h3 style={{ fontSize: "1.02rem", fontWeight: 700, color: "#0f172a", marginBottom: "8px", fontFamily: "'Outfit', sans-serif" }}>
                    {item.title}
                  </h3>
                  <p style={{ color: "#64748b", fontSize: "0.86rem", lineHeight: 1.6, margin: 0 }}>
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <CtaBanner ctaConfig={dynamicContent?.cta_banner} />
      <FooterSection footerConfig={dynamicContent?.footer} />
    </div>
  );
}
