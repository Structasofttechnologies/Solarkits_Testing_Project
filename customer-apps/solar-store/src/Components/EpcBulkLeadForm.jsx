import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import axiosInstance from "../utils/axiosInstance";
import { getTelemetryContext, trackFormSubmission } from "../utils/websiteTelemetry";
import { trackEvent } from "../utils/ga4";
import {
  FiArrowRight,
  FiCheckCircle,
  FiAlertCircle,
  FiSend,
  FiUserCheck,
  FiX,
} from "react-icons/fi";
import { useLanguage } from "../i18n/LanguageContext";

export default function EpcBulkLeadForm({
  formKey = "store_bulk_banner",
  source = "solar-store-bulk-banner",
  buttonText,
}) {
  const { t } = useLanguage();
  const resolvedButtonText = buttonText || t("eblf_btn_default");
  const navigate = useNavigate();
  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    state_name: "",
    gstin: "",
    pincode: "",
    kit_name: "",
    quantity: "",
  });
  const [statesList, setStatesList] = useState([]);
  const [kitsList, setKitsList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [successData, setSuccessData] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [alreadyExistsModal, setAlreadyExistsModal] = useState(null);

  useEffect(() => {
    let isMounted = true;
    const fetchFormOptions = async () => {
      try {
        const [statesRes, kitsRes] = await Promise.all([
          axios
            .get(`${apiBase}/india/v1/website-leads/active-states`)
            .catch(() => axios.get(`${apiBase}/india/v1/geo/states`)),
          axios.get(`${apiBase}/india/v1/website-leads/kit-options`).catch(() => null),
        ]);
        if (isMounted && statesRes?.data) {
          setStatesList(statesRes.data.states || []);
        }
        if (isMounted && kitsRes?.data) {
          const rawKits = kitsRes.data.kits || kitsRes.data.data || [];
          setKitsList(Array.isArray(rawKits) ? rawKits : []);
        }
      } catch (err) {
        console.warn("Could not load options for bulk form:", err.message);
      }
    };
    fetchFormOptions();
    return () => {
      isMounted = false;
    };
  }, [apiBase]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    const finalVal = name === "gstin" ? value.toUpperCase() : value;
    setFormData((prev) => ({ ...prev, [name]: finalVal }));
    if (errorMsg) setErrorMsg("");
  };

  const handleSubmitLead = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!formData.name.trim()) {
      setErrorMsg(t("eblf_err_name"));
      return;
    }
    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 10) {
      setErrorMsg(t("eblf_err_phone"));
      return;
    }
    if (!formData.state_name) {
      setErrorMsg(t("eblf_err_state"));
      return;
    }

    const cleanGst = (formData.gstin || "").trim().toUpperCase();
    if (cleanGst && cleanGst.length > 0 && cleanGst.length !== 15) {
      setErrorMsg(t("eblf_err_gstin"));
      return;
    }

    setLoading(true);
    try {
      const qtyNum = Number(formData.quantity);
      const selectedKitObj = kitsList.find(
        (k) => (k.name || k.kitName) === formData.kit_name
      );
      const formattedQty =
        qtyNum > 0
          ? `${qtyNum} ${qtyNum === 1 ? "Kit" : "Kits"}${
              formData.kit_name ? ` (${formData.kit_name})` : ""
            }`
          : formData.kit_name
          ? `Bulk Inquiry (${formData.kit_name})`
          : "Bulk Order (5+ Kits)";

      const telemetryCtx = getTelemetryContext(formKey);
      const urlParams = new URLSearchParams(window.location.search);

      const payload = {
        name: formData.name.trim(),
        company_name: formData.name.trim(),
        phone: cleanPhone.slice(-10),
        state_name: formData.state_name,
        gst_number: cleanGst || undefined,
        gstin: cleanGst || undefined,
        pincode: formData.pincode.trim() || undefined,
        kit_id: selectedKitObj?.id || selectedKitObj?._id || undefined,
        kit_name: formData.kit_name || undefined,
        kit_quantity: qtyNum > 0 ? qtyNum : undefined,
        estimated_quantity: formattedQty,
        project_type: formData.kit_name || "Bulk Solar Combo Kits",
        source,
        website_key: "solar_store",
        campaign_id: urlParams.get("cid") || undefined,
        clicked_cta_label: urlParams.get("utm_content") || undefined,
        tracking: telemetryCtx,
      };

      let res;
      try {
        res = await axiosInstance.post("/india/v1/website-leads/submit", payload);
      } catch (err) {
        if (err.response?.status === 409) {
          throw err;
        }
        res = await axios.post(`${apiBase}/india/v1/website-leads/submit`, payload, {
          withCredentials: true,
        });
      }

      if (res.data?.success) {
        trackFormSubmission(formKey);
        trackEvent("generate_lead", {
          form_key: formKey || "epc_bulk_lead",
          item_category: "bulk_solar_kit",
          quantity: qtyNum > 0 ? qtyNum : undefined,
        });
        try {
          localStorage.setItem("sk_lead_submitted", "1");
          window.dispatchEvent(new CustomEvent("sk:lead_submitted"));
        } catch {
          // ignore storage errors
        }
        setSuccessData(res.data.data);
        setFormData({
          name: "",
          phone: "",
          state_name: "",
          gstin: "",
          pincode: "",
          kit_name: "",
          quantity: "",
        });
      } else {
        setErrorMsg(res.data?.message || t("eblf_err_submit"));
      }
    } catch (err) {
      console.error("Lead submission error:", err);
      const respData = err.response?.data;
      if (err.response?.status === 409 && respData?.already_exists) {
        try {
          localStorage.setItem("sk_lead_submitted", "1");
          window.dispatchEvent(new CustomEvent("sk:lead_submitted"));
        } catch {
          // ignore
        }
        setAlreadyExistsModal({
          reason: respData.reason || "lead_exists",
          message:
            respData.message ||
            t("eblf_err_dup_fallback"),
        });
        setErrorMsg(respData.message || t("eblf_err_dup_short"));
      } else {
        const msg =
          respData?.message ||
          err.message ||
          t("eblf_err_server");
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div id="epc-bulk-lead-form" className="w-full">
      <AnimatePresence mode="wait">
        {successData ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="rounded-2xl border border-white/20 bg-white/10 p-6 backdrop-blur-md text-white shadow-lg"
          >
            <div className="flex items-start gap-3.5">
              <div className="rounded-full bg-emerald-500/20 p-2 text-emerald-400">
                <FiCheckCircle className="text-2xl" />
              </div>
              <div>
                <h4 className="font-bold text-lg text-emerald-300">
                  {t("eblf_succ_title")}
                </h4>
                <p className="mt-1 text-xs text-white/85 leading-relaxed">
                  {t("eblf_succ_thank_you")}
                  <span className="font-semibold text-white">{successData.name}</span>
                  {t("eblf_succ_logged_for")}
                  <span className="font-semibold text-white">
                    {successData.state_name}
                  </span>{" "}
                  {successData.gst_number && (
                    <>
                      {t("eblf_succ_with_gstin")}
                      <span className="font-mono font-semibold text-white">
                        {successData.gst_number}
                      </span>{" "}
                    </>
                  )}
                  {t("eblf_succ_logged_id")}
                  <span className="font-mono font-bold text-accent">
                    {successData.lead_id}
                  </span>
                  .
                </p>
                <p className="mt-2 text-[11px] text-white/70">
                  {t("eblf_succ_bde_contact")}
                  <span className="font-mono text-white font-medium">
                    +91 {successData.phone}
                  </span>
                  {t("eblf_succ_pricing_avail")}
                </p>
                <button
                  type="button"
                  onClick={() => setSuccessData(null)}
                  className="mt-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer"
                >
                  {t("eblf_done")} <FiArrowRight />
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <form
            onSubmit={handleSubmitLead}
            className="rounded-2xl border border-white/20 bg-white/10 p-4 sm:p-5 backdrop-blur-md shadow-lg"
          >
            {errorMsg && (
              <div className="mb-3 flex items-center gap-2 rounded-xl bg-rose-500/20 px-3.5 py-2 text-xs text-rose-200 border border-rose-500/30">
                <FiAlertCircle className="shrink-0 text-sm" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  {t("eblf_lbl_name")}
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder={t("eblf_ph_name")}
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  {t("eblf_lbl_phone")}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-500">
                    +91
                  </span>
                  <input
                    type="tel"
                    name="phone"
                    maxLength={10}
                    value={formData.phone}
                    onChange={handleInputChange}
                    placeholder={t("eblf_ph_phone")}
                    className="w-full rounded-xl border border-white/25 bg-white pl-11 pr-3 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  {t("eblf_lbl_state")}
                </label>
                <select
                  name="state_name"
                  value={formData.state_name}
                  onChange={handleInputChange}
                  className="w-full rounded-xl border border-white/25 bg-white px-3 py-2.5 text-xs text-navy outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                >
                  <option value="">{t("eblf_opt_state")}</option>
                  {statesList.map((st) => {
                    const name = typeof st === "string" ? st : st.name;
                    return (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/90">
                    {t("eblf_lbl_gstin")}
                  </label>
                  <span className="text-[10px] font-bold text-amber-300 normal-case bg-amber-400/20 px-1.5 py-0.5 rounded border border-amber-300/30">
                    {t("eblf_badge_rec")}
                  </span>
                </div>
                <input
                  type="text"
                  name="gstin"
                  maxLength={15}
                  value={formData.gstin}
                  onChange={handleInputChange}
                  placeholder={t("eblf_ph_gstin")}
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent font-mono uppercase"
                />
                <p className="mt-1.5 text-[10px] leading-relaxed text-white/75">
                  {t("eblf_gstin_hint")}
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  {t("eblf_lbl_kit")}
                </label>
                <select
                  name="kit_name"
                  value={formData.kit_name}
                  onChange={handleInputChange}
                  className="w-full rounded-xl border border-white/25 bg-white px-3 py-2.5 text-xs text-navy outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                >
                  <option value="">{t("eblf_opt_kit")}</option>
                  {Array.from(
                    new Set(kitsList.map((k) => k.kit_type || "Combo Kits"))
                  ).map((groupType) => (
                    <optgroup key={groupType} label={groupType}>
                      {kitsList
                        .filter((k) => (k.kit_type || "Combo Kits") === groupType)
                        .map((kit) => {
                          const kName = kit.name || kit.kitName || "";
                          const kId = kit.id || kit._id || kName;
                          return (
                            <option key={`${groupType}-${kId}`} value={kName}>
                              {kName}
                              {kit.capacity ? ` (${kit.capacity} kW)` : ""}
                            </option>
                          );
                        })}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  {t("eblf_lbl_qty")}
                </label>
                <input
                  type="number"
                  name="quantity"
                  min="1"
                  value={formData.quantity}
                  onChange={handleInputChange}
                  placeholder={t("eblf_ph_qty")}
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-3 pt-1 border-t border-white/10">
              <span className="text-[11px] text-white/60 hidden sm:inline">
                {t("eblf_footer_note")}
              </span>
              <motion.button
                type="submit"
                disabled={loading}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-accent px-5 py-2.5 text-xs font-bold text-white shadow-lg transition-colors hover:bg-accent-500 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    {t("eblf_submitting")}
                  </>
                ) : (
                  <>
                    {resolvedButtonText} <FiSend className="text-xs" />
                  </>
                )}
              </motion.button>
            </div>
          </form>
        )}
      </AnimatePresence>

      {/* Already Exists / Duplicate Account or Lead Popup */}
      {alreadyExistsModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 p-6 relative">
            <button
              type="button"
              onClick={() => setAlreadyExistsModal(null)}
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label={t("eblf_aria_close")}
            >
              <FiX className="text-lg" />
            </button>
            <div className="flex items-start gap-3.5">
              <div className="rounded-full bg-amber-100 p-3 text-amber-600 shrink-0">
                <FiUserCheck className="text-2xl" />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {alreadyExistsModal.reason === "account_exists" ||
                  alreadyExistsModal.reason === "signup_exists"
                    ? t("eblf_dup_acct_title")
                    : t("eblf_dup_lead_title")}
                </h4>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  {alreadyExistsModal.message}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {(alreadyExistsModal.reason === "account_exists" ||
                    alreadyExistsModal.reason === "signup_exists") && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlreadyExistsModal(null);
                        navigate("/auth/login");
                      }}
                      className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {t("eblf_login_btn")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAlreadyExistsModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    {t("eblf_ok_btn")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
