import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import EpcBulkLeadForm from "../../Components/EpcBulkLeadForm";
import {
  FiArrowRight,
  FiMail,
  FiMapPin,
  FiPhone,
  FiLayers,
  FiLinkedin,
} from "react-icons/fi";
import logo from "../../assets/images/logo.png";
import { useLanguage } from "@/i18n/LanguageContext";
import SolarCartoonRunner, { FestivalAnimationLayerSet, getAnimationLayersForPlacement, getAnimationPlacements } from "@/Components/storefront/SolarCartoonRunner";
import "../../styles/festivalAnimations.css";

const SHOP_LINKS = [
  "On-Grid Solar Kits",
  "Off-Grid Solar Kits",
  "Hybrid Solar Kits",
  "Commercial Solar Kits",
];

export default function Footer({ footerConfig }) {
  const { t } = useLanguage();
  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterMsg, setNewsletterMsg] = useState(null);
  const [subscribing, setSubscribing] = useState(false);
  const [festPayload, setFestPayload] = useState(() => (typeof window !== "undefined" ? window.__skActiveFestival || null : null));
  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  useEffect(() => {
    const onFest = (e) => setFestPayload(e.detail || null);
    window.addEventListener("sk:active-festival", onFest);
    return () => window.removeEventListener("sk:active-festival", onFest);
  }, []);

  const handleNewsletterSubmit = async (e) => {
    e.preventDefault();
    const email = newsletterEmail.trim();
    if (!email) return;
    setSubscribing(true);
    setNewsletterMsg(null);
    try {
      const res = await axios.post(`${API_URL}/india/v1/shop/newsletter-subscribe`, {
        email,
        source: "solar_store_footer",
      });
      setNewsletterMsg({ type: "success", text: res.data?.message || t("lp_ft_sub_ok") });
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterMsg({ type: "error", text: err.response?.data?.message || t("lp_ft_sub_err") });
    } finally {
      setSubscribing(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#bulk-inquiry") {
      const timer = setTimeout(() => {
        document.getElementById("bulk-inquiry")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, []);

  const boxBadge = footerConfig?.consultation_box?.badge || t("lp_ft_box_badge");
  const boxHeading = footerConfig?.consultation_box?.heading || t("lp_ft_box_heading");
  const boxSubtitle = footerConfig?.consultation_box?.subtitle || t("lp_ft_box_sub");
  const boxBtn = footerConfig?.consultation_box?.button_text || t("lp_ft_box_btn");

  const description = footerConfig?.description || t("lp_ft_desc");
  const phone = footerConfig?.phone || "+91 77779 39842";
  const email = footerConfig?.email || "ravi.s@sunnovative.com";
  const address = footerConfig?.address || "1 Tirupati Ind area, 150 Feet Ring Rd, behind patidar auto consultant, near Umiya chowk, Rajkot, Gujarat 360004";

  const defaultShopLinks = [t("lp_ft_shop_1"), t("lp_ft_shop_2"), t("lp_ft_shop_3"), t("lp_ft_shop_4")];
  const shopLinks = footerConfig?.shop_links && footerConfig.shop_links.length > 0 ? footerConfig.shop_links : defaultShopLinks;
  const newsletterHeading = footerConfig?.newsletter_heading || t("lp_ft_nl_head");
  const newsletterSubtitle = footerConfig?.newsletter_subtitle || t("lp_ft_nl_sub");
  const copyright = footerConfig?.copyright_text || t("lp_ft_copy", { year: new Date().getFullYear() });

  const festAnim = festPayload?.active ? (festPayload.campaign?.animation || {}) : {};
  const showFooterCartoon = getAnimationLayersForPlacement(festAnim, "footer_top").length > 0;

  return (
    <footer className="relative overflow-hidden bg-navy text-white">
      {showFooterCartoon && (
        <div className="bg-gradient-to-r from-[#0d1e3a] via-[#1e3a8a] to-[#0d1e3a] border-b border-white/10">
          <FestivalAnimationLayerSet anim={festAnim} placement="footer_top" variant="footer" />
        </div>
      )}
      <div className="pointer-events-none absolute -right-28 top-24 h-72 w-72 rounded-full bg-primary-500/10 blur-3xl" />

      <div className="w-full px-4 pt-8 sm:px-6 lg:px-8">
        {/* Bulk Solar Kits EPC Inquiry Banner */}
        <div id="bulk-inquiry" className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-primary-600 via-primary-500 to-navy-800 px-6 py-8 shadow-2xl shadow-black/20 md:px-10">
          <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full border-[40px] border-white/10 pointer-events-none" />
          <div className="absolute -left-10 -bottom-16 h-48 w-48 rounded-full bg-accent/15 blur-2xl pointer-events-none" />

          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            {/* Left Content Header */}
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 mb-2.5 backdrop-blur-sm">
                <FiLayers className="text-accent text-xs" />
                <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-white">
                  {boxBadge}
                </span>
              </div>
              <h3 className="font-heading text-2xl font-bold md:text-3xl tracking-tight text-white">
                {boxHeading}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-white/80">
                {boxSubtitle}
              </p>
            </div>

            {/* Right: Dynamic Bulk Lead Form */}
            <div className="w-full lg:max-w-2xl">
              <EpcBulkLeadForm
                formKey="store_bulk_banner"
                source="solar-store-bulk-banner"
                buttonText={boxBtn}
              />
            </div>
          </div>
        </div>

        {/* Main footer: essential sections only */}
        <div className="grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-12 lg:gap-8 lg:py-16">
          <div className="lg:col-span-4">
            <div className="mb-5 inline-flex rounded-xl bg-white px-3 py-2">
              <img src={logo} alt="SolarKits" className="h-8 w-auto" />
            </div>
            <p className="max-w-md text-sm leading-7 text-white/60">
              {description}
            </p>

            <div className="mt-6 grid gap-3 text-sm text-white/65 sm:grid-cols-2 lg:grid-cols-1">
              <a href={`tel:${phone}`} className="flex items-center gap-3 hover:text-white transition-colors">
                <FiPhone className="text-accent" /> {phone}
              </a>
              <a href={`mailto:${email}`} className="flex items-center gap-3 hover:text-white transition-colors">
                <FiMail className="text-accent" /> {email}
              </a>
              <p className="flex items-start gap-3 sm:col-span-2 lg:col-span-1">
                <FiMapPin className="mt-1 shrink-0 text-accent" /> {address}
              </p>
              <a
                href="https://www.linkedin.com/in/solarkits-energy"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="SolarKits LinkedIn"
                className="inline-flex w-fit items-center gap-2.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 transition-colors hover:border-[#0A66C2] hover:bg-[#0A66C2]/20 hover:text-white"
              >
                <FiLinkedin size={15} className="text-[#38bdf8]" />
                <span>LinkedIn</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-3">
            <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white">{t("lp_ft_solar_kits")}</h4>
            <nav className="flex flex-col items-start gap-3.5">
              {shopLinks.map((link, idx) => {
                const label = typeof link === "string" ? link : link.label;
                return (
                  <Link
                    key={label || idx}
                    to="/shop"
                    className="group inline-flex items-center gap-2 text-sm text-white/60 transition-colors hover:text-white cursor-pointer"
                  >
                    <span className="h-px w-0 bg-accent transition-all duration-300 group-hover:w-3" />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="lg:col-span-2">
            <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white">{t("lp_ft_legal")}</h4>
            <nav className="flex flex-col items-start gap-3.5">
              {[
                { label: t("lp_ft_privacy"), path: "/privacy-policy" },
                { label: t("lp_ft_terms"), path: "/terms-of-service" },
                { label: t("lp_ft_refund"), path: "/refund-policy" },
                { label: t("lp_ft_shipping"), path: "/shipping-policy" },
              ].map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className="group inline-flex items-center gap-2 text-sm text-white/60 transition-colors hover:text-white cursor-pointer"
                >
                  <span className="h-px w-0 bg-accent transition-all duration-300 group-hover:w-3" />
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="md:col-span-2 lg:col-span-3">
            <h4 className="text-xs font-bold uppercase tracking-[0.18em] text-white">{newsletterHeading}</h4>
            <p className="mt-3 text-sm leading-6 text-white/55">
              {newsletterSubtitle}
            </p>
            <form onSubmit={handleNewsletterSubmit} className="mt-5 flex overflow-hidden rounded-xl border border-white/15 bg-white/5 focus-within:border-accent/70">
              <input
                type="email"
                required
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                aria-label={t("lp_ft_nl_ph")}
                placeholder={t("lp_ft_nl_ph")}
                className="min-w-0 flex-1 bg-transparent px-4 py-3.5 text-sm text-white outline-none placeholder:text-white/35"
              />
              <button type="submit" disabled={subscribing} aria-label="Subscribe" className="m-1 grid w-11 place-items-center rounded-lg bg-accent text-white transition-colors hover:bg-accent-500 cursor-pointer disabled:opacity-60">
                <FiArrowRight />
              </button>
            </form>
            {newsletterMsg && (
              <p className={`mt-2 text-xs font-semibold ${newsletterMsg.type === "success" ? "text-emerald-400" : "text-rose-400"}`}>
                {newsletterMsg.text}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Slim copyright & payment bar */}
      <div className="border-t border-white/10 bg-black/10">
        <div className="flex w-full flex-col gap-4 px-4 py-5 text-xs text-white/45 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <span>{copyright}</span>
            <span className="hidden sm:inline text-white/20">•</span>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/privacy-policy"
                className="hover:text-white transition-colors cursor-pointer"
              >
                {t("lp_ft_privacy")}
              </Link>
              <span className="text-white/20">|</span>
              <Link
                to="/terms-of-service"
                className="hover:text-white transition-colors cursor-pointer"
              >
                {t("lp_ft_terms")}
              </Link>
              <span className="text-white/20">|</span>
              <Link
                to="/refund-policy"
                className="hover:text-white transition-colors cursor-pointer"
              >
                {t("lp_ft_refund")}
              </Link>
              <span className="text-white/20">|</span>
              <Link
                to="/shipping-policy"
                className="hover:text-white transition-colors cursor-pointer"
              >
                {t("lp_ft_shipping")}
              </Link>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" aria-label="Payment methods">
            {['UPI', 'Visa', 'Mastercard', 'Net Banking', 'EMI'].map((method) => (
              <span key={method} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold tracking-wide text-white/55">{method}</span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
