import { useState } from "react";
import { FiSend, FiCheckCircle, FiLoader, FiMessageSquare } from "react-icons/fi";
import { INDIAN_STATES_DISTRICTS } from "../../data/territoryData";
import api from "../../services/api";
import { getTelemetryContext, trackFormSubmission } from "../../utils/websiteTelemetry";
import { trackEvent } from "../../utils/ga4";

/**
 * Reusable Partner Consultation callback form used in both FAQ section and popup modal.
 */
export default function PartnerConsultationForm({
  deskBadge = "Priority B2B Desk",
  deskTitle = "Request Partner Consultation",
  deskSubtitle = "Have questions regarding state distribution or container pricing? Our team will call back within 2 hours.",
  whatsappNum = "917777939842",
  whatsappBtnText = "Chat Directly on WhatsApp",
  submitBtnText = "Request Callback Now →",
  source = "consultation_desk",
  formKey = "franchise_consultation",
  compact = false,
}) {
  const [formData, setFormData] = useState({
    name: "",
    mobile: "",
    email: "",
    state: "Maharashtra",
    district: "Pune",
    businessType: "Solar Dealer / Installer",
    message: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    const payload = {
      fullName: formData.name,
      businessName: `${formData.name} (Consultation Desk)`,
      mobileNumber: formData.mobile,
      whatsappNumber: formData.mobile,
      email: formData.email,
      state: formData.state,
      district: formData.district,
      businessProfile: formData.businessType || "Solar Dealer / Installer",
      expectedOrderQty: "1 - 3 Kits / Month (Starter)",
      selectedSolution: "Request Partner Callback",
      actionType: "callback_request",
      action_type: "callback_request",
      notes:
        formData.message ||
        "Requested priority partner consultation callback within 2 hours regarding state distribution or container pricing.",
      source,
      tracking: getTelemetryContext(formKey),
    };

    try {
      await api.post("/india/v1/reseller/leads/submit", payload);
      trackFormSubmission(formKey);
      trackEvent("generate_lead", {
        form_key: formKey || "franchise_consultation",
        item_category: formData.businessType || "consultation",
      });
    } catch (err) {
      console.warn("Backend lead submit note, trying fallback:", err);
      try {
        await api.post("/resellers/leads/submit", payload);
        trackEvent("generate_lead", {
          form_key: formKey || "franchise_consultation",
          item_category: formData.businessType || "consultation",
        });
      } catch (err2) {
        console.warn("Fallback lead submit note:", err2);
      }
    }

    try {
      const existing = JSON.parse(localStorage.getItem("solarkits_crm_leads") || "[]");
      existing.unshift({
        id: `CONSULT-${Date.now()}`,
        fullName: formData.name,
        mobileNumber: formData.mobile,
        email: formData.email,
        state: formData.state,
        district: formData.district,
        businessType: formData.businessType,
        notes: formData.message,
        actionType: "callback_request",
        selectedSolution: "Request Partner Callback",
        source,
        submittedAt: new Date().toISOString(),
        status: "NEW",
      });
      localStorage.setItem("solarkits_crm_leads", JSON.stringify(existing));
      localStorage.setItem("sk_franchise_lead_submitted", "1");
      window.dispatchEvent(new CustomEvent("sk:franchise_lead_submitted"));
    } catch (err) {
      console.warn("Storage note:", err);
    }

    setSubmitting(false);
    setSubmitted(true);
    setFormData({
      name: "",
      mobile: "",
      email: "",
      state: "Maharashtra",
      district: "Pune",
      businessType: "Solar Dealer / Installer",
      message: "",
    });
  };

  const handleWhatsApp = () => {
    window.open(
      `https://wa.me/${whatsappNum}?text=Hello%20SolarKits,%20I%20have%20an%20inquiry%20regarding%20franchise%20and%20kit%20procurement.`,
      "_blank"
    );
  };

  return (
    <div
      className={`rounded-3xl bg-slate-50 border border-slate-200 shadow-xl space-y-4 ${
        compact ? "p-5 sm:p-6" : "p-6 sm:p-8 space-y-5"
      }`}
    >
      <div>
        <span className="text-[10px] font-black uppercase tracking-wider text-[#253880] bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-100">
          {deskBadge}
        </span>
        <h3 className="text-xl font-black text-slate-900 mt-2">{deskTitle}</h3>
        <p className="text-xs text-slate-500 font-medium mt-0.5">{deskSubtitle}</p>
      </div>

      {submitted ? (
        <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
          <FiCheckCircle className="mx-auto text-emerald-600" size={36} />
          <h4 className="text-base font-bold text-slate-900">Inquiry Received Successfully!</h4>
          <p className="text-xs text-slate-600">
            A SolarKits Regional Director has been assigned and will connect with you shortly.
          </p>
          <button
            type="button"
            onClick={() => setSubmitted(false)}
            className="px-4 py-2 bg-[#253880] text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
          >
            Submit Another Inquiry
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Full Name</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Ramesh Kumar"
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#253880] shadow-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Mobile Number</label>
              <input
                type="tel"
                required
                pattern="[6-9][0-9]{9}"
                value={formData.mobile}
                onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                placeholder="7777939842"
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#253880] shadow-xs"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Email Address</label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="ramesh@company.com"
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#253880] shadow-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">State</label>
              <select
                value={formData.state}
                onChange={(e) => {
                  const nextState = e.target.value;
                  const firstDist = (INDIAN_STATES_DISTRICTS[nextState] || [])[0] || "";
                  setFormData({ ...formData, state: nextState, district: firstDist });
                }}
                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#253880]"
              >
                {Object.keys(INDIAN_STATES_DISTRICTS).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">District</label>
              <select
                value={formData.district}
                onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#253880]"
              >
                {(INDIAN_STATES_DISTRICTS[formData.state] || []).map((dist) => (
                  <option key={dist} value={dist}>
                    {dist}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">
              Business Details / Queries
            </label>
            <textarea
              rows={2}
              value={formData.message}
              onChange={(e) => setFormData({ ...formData, message: e.target.value })}
              placeholder="Tell us about your target kilowatt volume or dealership questions..."
              className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#253880] shadow-xs"
            />
          </div>

          <div className="pt-1 space-y-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#253880] to-[#1d2c66] hover:from-[#1d2c66] hover:to-[#253880] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer"
            >
              {submitting ? (
                <>
                  <FiLoader className="animate-spin" size={15} />
                  <span>Sending Request...</span>
                </>
              ) : (
                <>
                  <FiSend size={14} />
                  <span>{submitBtnText}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleWhatsApp}
              className="w-full py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FiMessageSquare className="text-emerald-600" />
              <span>{whatsappBtnText}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
