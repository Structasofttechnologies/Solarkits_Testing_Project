import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiGrid,
  FiHelpCircle,
  FiHome,
  FiLayers,
  FiShoppingBag,
  FiSun,
} from "react-icons/fi";
import Navbar from "./landing/Navbar";
import FooterSection from "./landing/FooterSection";
import Seo from "../components/Seo";

const getStoreUrl = () => {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  return import.meta.env.VITE_STORE_URL || (isLocal ? "http://localhost:5179/shop" : "https://store.solarkits.in/shop");
};

const QUICK_LINKS = [
  {
    title: "Solar Products & Kits",
    desc: "Explore On-Grid, Off-Grid, Hybrid & BOS kits",
    to: "/#products",
    icon: FiLayers,
  },
  {
    title: "Industry Solutions",
    desc: "Residential, commercial & industrial solar setups",
    to: "/industries",
    icon: FiGrid,
  },
  {
    title: "How It Works",
    desc: "Pre-engineered delivery & subsidy support flow",
    to: "/how-it-works",
    icon: FiHelpCircle,
  },
];

export default function NotFoundPage() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const storeUrl = getStoreUrl();

  return (
    <div
      className="min-h-screen flex flex-col bg-slate-50 text-slate-900"
      style={{ fontFamily: "'Inter', 'Outfit', system-ui, sans-serif" }}
    >
      <Seo
        title="404 — Page Not Found | SolarKits India"
        description="The page you are looking for could not be found on SolarKits India."
        path="/404"
        noindex
      />
      <style>{`
        @keyframes solarFloat {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-6px) rotate(8deg); }
        }
        .solar-float-icon {
          animation: solarFloat 4s ease-in-out infinite;
        }
      `}</style>

      <Navbar />

      {/* Branded 404 Hero & Card Section */}
      <main className="flex-1 pt-24 sm:pt-28 pb-16 px-4 sm:px-6 relative overflow-hidden flex items-center justify-center">
        {/* Top Navy Gradient Backdrop matching HowItWorks / Landing */}
        <div
          className="absolute inset-x-0 top-0 h-[360px] sm:h-[400px] pointer-events-none"
          style={{
            background: "linear-gradient(135deg, #253880 0%, #1d2c66 48%, #1965b0 100%)",
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(rgba(255,255,255,0.1) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
          <div
            className="absolute -top-24 right-[8%] w-80 h-80 rounded-full blur-3xl"
            style={{
              background: "radial-gradient(circle, rgba(244,146,34,0.28) 0%, transparent 70%)",
            }}
          />
        </div>

        <div className="relative z-10 w-full max-w-4xl mx-auto">
          {/* Main 404 Card */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xl shadow-slate-900/10 p-6 sm:p-10 md:p-12 text-center">
            {/* Badge */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-[#dd7e13] text-xs font-extrabold tracking-wider uppercase mb-6">
              <FiSun className="w-4 h-4 solar-float-icon" />
              <span>Error 404 • Route Not Found</span>
            </div>

            {/* 404 Display */}
            <div
              className="text-6xl sm:text-8xl font-black tracking-tight leading-none mb-4 select-none"
              style={{
                fontFamily: "'Outfit', sans-serif",
                background: "linear-gradient(135deg, #253880 0%, #1965b0 55%, #f49222 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              404
            </div>

            <h1
              className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-slate-900 mb-3"
              style={{ fontFamily: "'Outfit', sans-serif" }}
            >
              Oops! This solar page couldn&apos;t be found
            </h1>

            <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto leading-relaxed mb-8">
              The link you followed may be broken, outdated, or the page might have been moved. Let&apos;s get you back
              to exploring certified solar kits and solutions.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 mb-10">
              <Link
                to="/"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-white shadow-lg shadow-[#253880]/25 hover:opacity-95 transition-all"
                style={{
                  background: "linear-gradient(135deg, #253880 0%, #1d2c66 100%)",
                }}
              >
                <FiHome className="w-4 h-4" />
                <span>Back to Home</span>
                <FiArrowRight className="w-4 h-4" />
              </Link>

              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-white shadow-lg shadow-[#f49222]/25 hover:opacity-95 transition-all"
                style={{
                  background: "linear-gradient(135deg, #f49222 0%, #dd7e13 100%)",
                }}
              >
                <FiShoppingBag className="w-4 h-4" />
                <span>Visit Solar Store</span>
              </a>
            </div>

            {/* Helpful Quick Links */}
            <div className="pt-8 border-t border-slate-100">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">
                Popular Pages on SolarKits
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                {QUICK_LINKS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="group p-4 rounded-2xl border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-[#253880]/30 hover:shadow-md transition-all flex items-start gap-3"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#253880]/10 text-[#253880] group-hover:bg-[#253880] group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 group-hover:text-[#253880] transition-colors flex items-center gap-1">
                          <span className="truncate">{item.title}</span>
                          <FiArrowRight className="w-3.5 h-3.5 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all shrink-0" />
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">{item.desc}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </main>

      <FooterSection />
    </div>
  );
}