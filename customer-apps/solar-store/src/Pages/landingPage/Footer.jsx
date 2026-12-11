import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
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

const SHOP_LINKS = [
  "On-Grid Solar Kits",
  "Off-Grid Solar Kits",
  "Hybrid Solar Kits",
  "Commercial Solar Kits",
];

export default function Footer({ footerConfig }) {
  const navigate = useNavigate();
  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterMsg, setNewsletterMsg] = useState(null);
  const [subscribing, setSubscribing] = useState(false);
  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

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
      setNewsletterMsg({ type: "success", text: res.data?.message || "Subscribed successfully!" });
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterMsg({ type: "error", text: err.response?.data?.message || "Subscription failed. Try again." });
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

  const boxBadge = footerConfig?.consultation_box?.badge || "BULK ORDER & EPC INQUIRY";
  const boxHeading = footerConfig?.consultation_box?.heading || "Want to Order Bulk Solar Kits? Send Query to Us";
  const boxSubtitle = footerConfig?.consultation_box?.subtitle || "Direct B2B wholesale pricing, pan-India fast dispatch & dedicated BDE engineer assigned to your account.";
  const boxBtn = footerConfig?.consultation_box?.button_text || "Send Bulk Query";

  const description = footerConfig?.description || "Quality solar kits, honest guidance and reliable support for homes, farms and businesses across India.";
  const phone = footerConfig?.phone || "+91 77779 39842";
  const email = footerConfig?.email || "ravi.s@sunnovative.com";
  const address = footerConfig?.address || "1 Tirupati Ind area, 150 Feet Ring Rd, behind patidar auto consultant, near Umiya chowk, Rajkot, Gujarat 360004";

  const shopLinks = footerConfig?.shop_links && footerConfig.shop_links.length > 0 ? footerConfig.shop_links : SHOP_LINKS;
  const newsletterHeading = footerConfig?.newsletter_heading || "Solar tips, once a week";
  const newsletterSubtitle = footerConfig?.newsletter_subtitle || "Useful tips, subsidy updates and offers. No spam.";
  const copyright = footerConfig?.copyright_text || `© ${new Date().getFullYear()} SolarKits™ Pvt. Ltd. All Rights Reserved.`;

  return (
    <footer className="relative overflow-hidden bg-navy text-white">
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
            <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white">Solar kits</h4>
            <nav className="flex flex-col items-start gap-3.5">
              {shopLinks.map((link, idx) => {
                const label = typeof link === "string" ? link : link.label;
                return (
                  <button
                    key={label || idx}
                    type="button"
                    onClick={() => navigate("/shop")}
                    className="group inline-flex items-center gap-2 text-sm text-white/60 transition-colors hover:text-white cursor-pointer"
                  >
                    <span className="h-px w-0 bg-accent transition-all duration-300 group-hover:w-3" />
                    {label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="lg:col-span-2">
            <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white">Legal & Policies</h4>
            <nav className="flex flex-col items-start gap-3.5">
              {[
                { label: "Privacy Policy", path: "/privacy-policy" },
                { label: "Terms of Service", path: "/terms-of-service" },
                { label: "Refund Policy", path: "/refund-policy" },
                { label: "Shipping Policy", path: "/shipping-policy" },
              ].map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className="group inline-flex items-center gap-2 text-sm text-white/60 transition-colors hover:text-white cursor-pointer"
                >
                  <span className="h-px w-0 bg-accent transition-all duration-300 group-hover:w-3" />
                  {item.label}
                </button>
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
                aria-label="Email address"
                placeholder="Email address"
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
              <button
                type="button"
                onClick={() => navigate("/privacy-policy")}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Privacy Policy
              </button>
              <span className="text-white/20">|</span>
              <button
                type="button"
                onClick={() => navigate("/terms-of-service")}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Terms of Service
              </button>
              <span className="text-white/20">|</span>
              <button
                type="button"
                onClick={() => navigate("/refund-policy")}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Refund Policy
              </button>
              <span className="text-white/20">|</span>
              <button
                type="button"
                onClick={() => navigate("/shipping-policy")}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Shipping Policy
              </button>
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
