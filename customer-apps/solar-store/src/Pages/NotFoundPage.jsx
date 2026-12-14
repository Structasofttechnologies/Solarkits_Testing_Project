import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiGrid,
  FiHome,
  FiMapPin,
  FiShoppingBag,
  FiSun,
} from "react-icons/fi";
import Seo from "../Components/Seo";

const QUICK_LINKS = [
  {
    title: "Solar Kits Catalog",
    desc: "Compare On-Grid, Off-Grid & Hybrid solar kits",
    to: "/shop",
    icon: FiShoppingBag,
  },
  {
    title: "Preconfigured Kits",
    desc: "Ready-to-order B2B solar combo packages",
    to: "/preconfigured-combo-kit",
    icon: FiSun,
  },
  {
    title: "Industry Solutions",
    desc: "Explore sector-wise solar kit brochures",
    to: "/browse/industry",
    icon: FiGrid,
  },
  {
    title: "Store Locator",
    desc: "Find nearby SolarKits hubs & regional stores",
    to: "/store-locator",
    icon: FiMapPin,
  },
];

export default function NotFoundPage() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-[calc(100vh-110px)] flex items-center justify-center px-4 py-10">
      <Seo
        title="404 — Page Not Found | SolarKits"
        description="The requested page could not be found on SolarKits B2B Store."
        path="/404"
        noindex
      />

      <div className="w-full max-w-3xl bg-surface rounded-3xl border border-border shadow-lg p-6 sm:p-10 text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent-50 border border-accent-200 text-accent-600 text-xs font-extrabold tracking-wider uppercase mb-5">
          <FiSun className="w-4 h-4" />
          <span>Error 404 • Page Not Found</span>
        </div>

        <div
          className="text-6xl sm:text-8xl font-black tracking-tight leading-none mb-3 select-none"
          style={{
            background: "linear-gradient(135deg, #253880 0%, #4B80F6 55%, #F49222 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          404
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary mb-3">
          Oops! We couldn&apos;t find that store page
        </h1>

        <p className="text-sm sm:text-base text-text-secondary max-w-xl mx-auto leading-relaxed mb-8">
          The link you followed may be outdated or moved. Use the links below to jump back to our B2B solar kits store.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-9">
          <Link
            to="/shop"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover shadow-md transition-all"
          >
            <FiShoppingBag className="w-4 h-4" />
            <span>Browse Solar Store</span>
            <FiArrowRight className="w-4 h-4" />
          </Link>

          <Link
            to="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white bg-accent hover:bg-accent-500 shadow-md transition-all"
          >
            <FiHome className="w-4 h-4" />
            <span>Go to Home</span>
          </Link>
        </div>

        <div className="pt-7 border-t border-border">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-4">
            Quick Store Links
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
            {QUICK_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group p-3.5 rounded-2xl border border-border bg-bg/60 hover:bg-surface hover:border-primary/40 hover:shadow-sm transition-all flex items-start gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-text-primary group-hover:text-primary transition-colors flex items-center gap-1">
                      <span className="truncate">{item.title}</span>
                      <FiArrowRight className="w-3.5 h-3.5 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all shrink-0" />
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5 leading-snug">{item.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
