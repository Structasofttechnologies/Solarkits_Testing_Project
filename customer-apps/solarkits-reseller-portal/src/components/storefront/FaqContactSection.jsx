import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FiHelpCircle, FiChevronDown } from "react-icons/fi";
import PartnerConsultationForm from "./PartnerConsultationForm";

const FAQ_CATEGORIES = {
  "Complete SolarKits": [
    {
      q: "What components are included in a standard Solarkit?",
      a: "Every Solarkit is a turn-key solution containing Tier-1 Mono PERC or N-Type TOPCon Solar Modules, a cloud-connected smart grid or hybrid inverter, pre-wired IP65 ACDB & DCDB boxes with Type-II SPDs, UV-rated 4/6sqmm DC solar cables, chemical bonded earthing electrodes, copper lightning arrester, and elevated HDGI mounting hardware.",
    },
    {
      q: "Are Solarkits compliant with PM Surya Ghar Muft Bijli Yojana?",
      a: "Yes. All DCR designated Solarkits (1.1kW, 2.2kW, 3.3kW, 5kW) use ALMM-approved, MNRE-certified Domestic Content Requirement (DCR) solar cells and modules, qualifying your customers for up to ₹78,000 direct bank DBT subsidies.",
    },
    {
      q: "Can I customize the inverter brand or panel wattage in a Solarkit?",
      a: "Yes. In addition to our pre-engineered standard packages, dealers can request custom combinations (e.g. 580W TOPCon with Deye Hybrid Inverter) via the 'Request Custom Configuration' action on the catalog.",
    },
  ],
  "Franchise & Territory": [
    {
      q: "How does territory exclusivity work for authorized franchisees?",
      a: "When you are onboarded as an Authorized Dealer, up to 2 revenue districts are assigned exclusively to your franchise code. Local residential rooftop and commercial EPC buyer inquiries originating from those districts are automatically routed to your portal dashboard.",
    },
    {
      q: "Is GST registration mandatory to become a franchisee?",
      a: "GST registration is recommended to claim 100% of the 12% GST Input Tax Credit (ITC) on factory-gate purchases. However, individual solar contractors without GST can begin under our Commission Starter Partner plan.",
    },
    {
      q: "What is the upfront investment required to launch a Solarkits store?",
      a: "The Commission Starter Partner program has zero upfront investment. For Authorized Dealerships with stocking rights and territory protection, the program fee is only ₹5,000/year plus your initial equipment inventory capital.",
    },
  ],
  "B2B Pricing & Payouts": [
    {
      q: "How are franchise commissions paid out?",
      a: "All commission earnings are credited automatically to your Franchisee Earnings Wallet in real-time. Admin accounts team processes direct NEFT/RTGS settlements directly to your registered bank account.",
    },
    {
      q: "How fast is regional hub dispatch and what are the delivery charges?",
      a: "Orders are dispatched within 24 to 48 hours from our nearest state regional warehouse with full transit insurance. Delivery is free for local hub radius orders or calculated at transparent nominal freight rates for remote sites.",
    },
    {
      q: "How are equipment warranty replacements handled?",
      a: "All items carry direct manufacturer warranties (10-12 yrs on panels, 5-7 yrs on inverters, 5 yrs on BOS). SolarKits provides centralized RMA assistance and fast regional unit swaps so you don't face customer downtime.",
    },
  ],
};

export default function FaqContactSection({ onOpenLeadModal, faqConfig }) {
  if (faqConfig && faqConfig.enabled === false) return null;

  // Normalize categories if array or object
  const categoriesMap = (faqConfig?.categories && Array.isArray(faqConfig.categories))
    ? faqConfig.categories.reduce((acc, c) => {
      if (c.name) acc[c.name] = c.items || [];
      return acc;
    }, {})
    : (faqConfig?.categories || FAQ_CATEGORIES);

  const categoryNames = Object.keys(categoriesMap).length > 0 ? Object.keys(categoriesMap) : Object.keys(FAQ_CATEGORIES);

  const [activeCategory, setActiveCategory] = useState(categoryNames[0] || "Complete SolarKits");
  const [openIndex, setOpenIndex] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#partner-consultation") {
      const timer = setTimeout(() => {
        document.getElementById("partner-consultation")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, []);

  const badgeText = faqConfig?.badge_text || "Frequently Asked Questions";
  const heading = faqConfig?.heading || "Everything You Need to Know About Solarkits & Dealerships";
  const highlightHeading = faqConfig?.highlight_heading || "Solarkits & Dealerships";

  const deskBadge = faqConfig?.consultation_desk?.badge_text || "Priority B2B Desk";
  const deskTitle = faqConfig?.consultation_desk?.title || "Request Partner Consultation";
  const deskSubtitle = faqConfig?.consultation_desk?.subtitle || "Have questions regarding state distribution or container pricing? Our team will call back within 2 hours.";
  const whatsappNum = faqConfig?.consultation_desk?.whatsapp_number || "917777939842";
  const whatsappBtnText = faqConfig?.consultation_desk?.whatsapp_button_text || "Chat Directly on WhatsApp";
  const submitBtnText = faqConfig?.consultation_desk?.submit_button_text || "Request Callback Now →";

  const currentQuestions = categoriesMap[activeCategory] || categoriesMap[categoryNames[0]] || [];

  return (
    <section id="faq-section" className="py-16 sm:py-24 bg-white text-slate-900 relative border-t border-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">

          {/* Left Column: Categorized FAQ Accordion */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 border border-sky-100 shadow-xs">
                <FiHelpCircle className="text-[#253880]" size={14} />
                <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-[#253880]">
                  {badgeText}
                </span>
              </div>

              <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
                {heading.includes(highlightHeading) ? (
                  <>
                    {heading.replace(highlightHeading, "")}{" "}
                    <span className="text-[#F49222]">{highlightHeading}</span>
                  </>
                ) : (
                  heading
                )}
              </h2>
            </div>

            {/* Category Switcher Tabs */}
            <div className="flex gap-2 border-b border-slate-200 pb-2 overflow-x-auto no-scrollbar">
              {categoryNames.map((cat) => (
                <button
                  key={cat}
                  onClick={() => {
                    setActiveCategory(cat);
                    setOpenIndex(0);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${activeCategory === cat
                      ? "bg-[#253880] text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:text-slate-900"
                    }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Accordion */}
            <div className="space-y-3 pt-2">
              {currentQuestions.map((faq, idx) => {
                const isOpen = openIndex === idx;
                return (
                  <div
                    key={faq.id || `${faq.q || 'faq'}-${idx}`}
                    className="rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden transition-all"
                  >
                    <button
                      onClick={() => setOpenIndex(isOpen ? null : idx)}
                      className="w-full p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-xs sm:text-sm text-slate-900 hover:text-[#253880] transition-colors cursor-pointer"
                    >
                      <span>{faq.q}</span>
                      <FiChevronDown
                        className={`text-slate-400 transition-transform duration-300 shrink-0 ${isOpen ? "rotate-180 text-[#253880]" : ""
                          }`}
                        size={18}
                      />
                    </button>

                    <AnimatePresence>
                      {isOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="px-4 sm:px-5 pb-5 text-xs sm:text-sm text-slate-600 leading-relaxed font-normal border-t border-slate-200/80 pt-3"
                        >
                          {faq.a}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Callback & Consultation Form */}
          <div id="partner-consultation" className="lg:col-span-5">
            <PartnerConsultationForm
              deskBadge={deskBadge}
              deskTitle={deskTitle}
              deskSubtitle={deskSubtitle}
              whatsappNum={whatsappNum}
              whatsappBtnText={whatsappBtnText}
              submitBtnText={submitBtnText}
              source="consultation_desk"
              formKey="franchise_consultation"
            />
          </div>

        </div>

      </div>
    </section>
  );
}
