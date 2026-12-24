import React from "react";
import { Link } from "react-router-dom";
import {
  FiTruck,
  FiShield,
  FiFileText,
  FiPhoneCall,
  FiMail,
  FiMapPin,
  FiSun,
  FiZap,
  FiLock,
  FiCheckCircle,
  FiLinkedin
} from "react-icons/fi";
import logo from "@/assets/images/logo.png";
import { useLanguage } from "@/i18n/LanguageContext";

export default function StoreFooter() {
  const { t } = useLanguage();
  return (
    <footer className="bg-white text-slate-600 border-t border-slate-200 transition-colors">
      
      {/* Value Proposition Strip */}
      <div className="border-b border-slate-200/80 bg-slate-50/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-secondary-soft text-secondary flex items-center justify-center shrink-0 shadow-xs border border-secondary/20">
                <FiTruck size={22} className="text-secondary" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">{t("sf_v1_t")}</h4>
                <p className="text-xs text-slate-500 mt-0.5">{t("sf_v1_d")}</p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0 shadow-xs border border-primary/20">
                <FiShield size={22} className="text-primary" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">{t("sf_v2_t")}</h4>
                <p className="text-xs text-slate-500 mt-0.5">{t("sf_v2_d")}</p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0 shadow-xs border border-emerald-500/20">
                <FiFileText size={22} className="text-emerald-600" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">{t("sf_v3_t")}</h4>
                <p className="text-xs text-slate-500 mt-0.5">{t("sf_v3_d")}</p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 shadow-xs border border-amber-500/20">
                <FiLock size={22} className="text-amber-600" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">{t("sf_v4_t")}</h4>
                <p className="text-xs text-slate-500 mt-0.5">{t("sf_v4_d")}</p>
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Main Footer Links */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
          
          {/* Brand Info */}
          <div className="lg:col-span-2 space-y-4">
            <Link to="/" className="inline-block">
              <img
                src={logo}
                alt="SOLARKITS - A Solar Marketplace"
                className="h-9 w-auto object-contain"
              />
            </Link>
            <p className="text-xs text-slate-500 leading-relaxed max-w-sm">
              {t("sf_about")}
            </p>
            <div className="pt-2 text-xs text-slate-700 space-y-2">
              <p className="flex items-center gap-2">
                <FiPhoneCall className="text-secondary" />
                <span>{t("sf_consult")} <strong>1800-SOLAR-KIT</strong></span>
              </p>
              <p className="flex items-center gap-2">
                <FiMail className="text-primary" />
                <span>{t("sf_email_lbl")} <strong>support@solarkits.in</strong></span>
              </p>
              <div className="pt-1">
                <a
                  href="https://www.linkedin.com/in/solarkits-energy"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="SolarKits LinkedIn"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0A66C2] hover:bg-[#0A66C2]/10 hover:text-[#0A66C2] transition-colors"
                >
                  <FiLinkedin size={15} className="text-[#0A66C2]" />
                  <span>LinkedIn</span>
                </a>
              </div>
            </div>
          </div>

          {/* Column 1: Complete Solar Kits */}
          <div>
            <h4 className="text-xs font-black uppercase text-slate-900 tracking-wider mb-3.5">
              {t("sf_col1_t")}
            </h4>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link to="/shop" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_1")}
                </Link>
              </li>
              <li>
                <Link to="/shop?type=on-grid" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_2")}
                </Link>
              </li>
              <li>
                <Link to="/shop?type=off-grid" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_3")}
                </Link>
              </li>
              <li>
                <Link to="/shop?type=hybrid" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_4")}
                </Link>
              </li>
              <li>
                <Link to="/shop?application=residential" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_5")}
                </Link>
              </li>
              <li>
                <Link to="/shop?application=commercial" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col1_6")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 2: Customer Assistance */}
          <div>
            <h4 className="text-xs font-black uppercase text-slate-900 tracking-wider mb-3.5">
              {t("sf_col2_t")}
            </h4>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link to="/store-locator" className="hover:text-primary transition-colors font-bold text-primary flex items-center gap-1">
                  <span>{t("sf_col2_1")}</span>
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal & Policies */}
          <div>
            <h4 className="text-xs font-black uppercase text-slate-900 tracking-wider mb-3.5">
              {t("sf_col3_t")}
            </h4>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link to="/privacy-policy" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col3_1")}
                </Link>
              </li>
              <li>
                <Link to="/terms-of-service" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col3_2")}
                </Link>
              </li>
              <li>
                <Link to="/shipping-policy" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col3_3")}
                </Link>
              </li>
              <li>
                <Link to="/refund-policy" className="hover:text-primary transition-colors font-medium">
                  {t("sf_col3_4")}
                </Link>
              </li>
            </ul>
          </div>

        </div>

        {/* Bottom Bar */}
        <div className="mt-8 sm:mt-10 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 text-center sm:text-left">
          <p>© {new Date().getFullYear()} {t("sf_rights")}</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 font-semibold">
              <FiCheckCircle className="text-emerald-600" size={14} />
              <span>{t("ab_certified")}</span>
            </span>
          </div>
        </div>
      </div>

    </footer>
  );
}
