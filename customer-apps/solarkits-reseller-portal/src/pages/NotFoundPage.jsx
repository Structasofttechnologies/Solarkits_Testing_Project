import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiAward,
  FiHome,
  FiSun,
  FiUser,
  FiUserPlus,
} from "react-icons/fi";
import Navbar from "../components/storefront/Navbar";
import Footer from "../components/storefront/Footer";
import Seo from "../components/Seo";

const QUICK_LINKS = [
  {
    title: "Franchise Home",
    desc: "Explore territory availability & solar kit franchise program",
    to: "/",
    icon: FiHome,
  },
  {
    title: "Eligibility Checker",
    desc: "Check your business profile & authorized partner plans",
    to: "/eligibility",
    icon: FiAward,
  },
  {
    title: "Partner Registration",
    desc: "Apply online for SolarKits territory dealership rights",
    to: "/register",
    icon: FiUserPlus,
  },
];

export default function NotFoundPage() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Seo
        title="404 — Page Not Found | SolarKits Franchise"
        description="The requested page could not be found on the SolarKits Franchise Portal."
        path="/404"
        noindex
      />

      <Navbar />

      <main className="flex-1 pt-24 sm:pt-28 pb-16 px-4 sm:px-6 relative overflow-hidden flex items-center justify-center">
        <div
          className="absolute inset-x-0 top-0 h-[340px] pointer-events-none"
          style={{
            background: "linear-gradient(135deg, #253880 0%, #1d2c66 55%, #1965b0 100%)",
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(rgba(255,255,255,0.1) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
        </div>

        <div className="relative z-10 w-full max-w-4xl mx-auto">
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xl shadow-slate-900/10 p-6 sm:p-10 md:p-12 text-center">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-[#D97E15] text-xs font-extrabold tracking-wider uppercase mb-6">
              <FiSun className="w-4 h-4" />
              <span>Error 404 • Page Not Found</span>
            </div>

            <div
              className="text-6xl sm:text-8xl font-black tracking-tight leading-none mb-4 select-none"
              style={{
                background: "linear-gradient(135deg, #253880 0%, #1965b0 55%, #F49222 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              404
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 mb-3">
              Oops! This franchise page couldn&apos;t be found
            </h1>

            <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto leading-relaxed mb-8">
              The link may be broken or moved. Return to the SolarKits Franchise home page, check eligibility, or sign in to your partner portal.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 mb-10">
              <Link
                to="/"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-white shadow-lg shadow-[#253880]/25 hover:opacity-95 transition-all"
                style={{
                  background: "linear-gradient(135deg, #253880 0%, #1d2c66 100%)",
                }}
              >
                <FiHome className="w-4 h-4" />
                <span>Back to Franchise Home</span>
                <FiArrowRight className="w-4 h-4" />
              </Link>

              <Link
                to="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-white shadow-lg shadow-[#F49222]/25 hover:opacity-95 transition-all"
                style={{
                  background: "linear-gradient(135deg, #F49222 0%, #dd7e13 100%)",
                }}
              >
                <FiUser className="w-4 h-4" />
                <span>Partner Login</span>
              </Link>
            </div>

            <div className="pt-8 border-t border-slate-100">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">
                Popular Franchise Pages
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

      <Footer />
    </div>
  );
}
