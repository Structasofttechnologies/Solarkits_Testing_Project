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

export default function EpcBulkLeadForm({
  formKey = "store_bulk_banner",
  source = "solar-store-bulk-banner",
  buttonText = "Send Bulk Query",
}) {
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
      setErrorMsg("Please enter your contractor or EPC company name.");
      return;
    }
    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 10) {
      setErrorMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!formData.state_name) {
      setErrorMsg("Please select your state from the dropdown.");
      return;
    }

    const cleanGst = (formData.gstin || "").trim().toUpperCase();
    if (cleanGst && cleanGst.length > 0 && cleanGst.length !== 15) {
      setErrorMsg(
        "If providing a GSTIN, it must be 15 characters (e.g. 24AAAAA0000A1Z5), or leave this field blank."
      );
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
        setErrorMsg(res.data?.message || "Failed to submit inquiry.");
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
            "Aapka account ya inquiry pehle se humare system mein maujood hai.",
        });
        setErrorMsg(respData.message || "Duplicate lead / account exists.");
      } else {
        const msg =
          respData?.message ||
          err.message ||
          "Failed to submit inquiry. Please ensure server is running.";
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
                  Bulk Inquiry Received!
                </h4>
                <p className="mt-1 text-xs text-white/85 leading-relaxed">
                  Thank you,{" "}
                  <span className="font-semibold text-white">{successData.name}</span>!
                  Your bulk request for{" "}
                  <span className="font-semibold text-white">
                    {successData.state_name}
                  </span>{" "}
                  {successData.gst_number && (
                    <>
                      with GSTIN{" "}
                      <span className="font-mono font-semibold text-white">
                        {successData.gst_number}
                      </span>{" "}
                    </>
                  )}
                  has been logged under ID{" "}
                  <span className="font-mono font-bold text-accent">
                    {successData.lead_id}
                  </span>
                  .
                </p>
                <p className="mt-2 text-[11px] text-white/70">
                  Our Regional Business Development Executive (BDE) will contact you
                  shortly on{" "}
                  <span className="font-mono text-white font-medium">
                    +91 {successData.phone}
                  </span>{" "}
                  with wholesale pricing &amp; kit availability.
                </p>
                <button
                  type="button"
                  onClick={() => setSuccessData(null)}
                  className="mt-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer"
                >
                  Done <FiArrowRight />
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
                  Contractor / EPC Name *
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder="e.g. Ramesh Patel / Solar Solutions"
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  Mobile Number *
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
                    placeholder="10-digit number"
                    className="w-full rounded-xl border border-white/25 bg-white pl-11 pr-3 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  Delivery State *
                </label>
                <select
                  name="state_name"
                  value={formData.state_name}
                  onChange={handleInputChange}
                  className="w-full rounded-xl border border-white/25 bg-white px-3 py-2.5 text-xs text-navy outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                >
                  <option value="">-- Choose State --</option>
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
                    GSTIN (15-Digit GST Number)
                  </label>
                  <span className="text-[10px] font-bold text-amber-300 normal-case bg-amber-400/20 px-1.5 py-0.5 rounded border border-amber-300/30">
                    Highly Recommended
                  </span>
                </div>
                <input
                  type="text"
                  name="gstin"
                  maxLength={15}
                  value={formData.gstin}
                  onChange={handleInputChange}
                  placeholder="e.g. 24AAAAA0000A1Z5 (Optional)"
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent font-mono uppercase"
                />
                <p className="mt-1.5 text-[10px] leading-relaxed text-white/75">
                  Providing your GSTIN enables instant account verification and direct 12% GST
                  tax invoice credit (leave blank if you do not have a GSTIN).
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/70 mb-1">
                  Select Solar Kit
                </label>
                <select
                  name="kit_name"
                  value={formData.kit_name}
                  onChange={handleInputChange}
                  className="w-full rounded-xl border border-white/25 bg-white px-3 py-2.5 text-xs text-navy outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                >
                  <option value="">-- Choose Solar Kit --</option>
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
                  Quantity Required (Kits)
                </label>
                <input
                  type="number"
                  name="quantity"
                  min="1"
                  value={formData.quantity}
                  onChange={handleInputChange}
                  placeholder="e.g. 5, 10, 25..."
                  className="w-full rounded-xl border border-white/25 bg-white px-3.5 py-2.5 text-xs text-navy outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-3 pt-1 border-t border-white/10">
              <span className="text-[11px] text-white/60 hidden sm:inline">
                ⚡ Pan-India B2B Dispatch &amp; MNRE Empanelled Kits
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
                    Submitting...
                  </>
                ) : (
                  <>
                    {buttonText} <FiSend className="text-xs" />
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
              aria-label="Close"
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
                    ? "Your Account Already Exists!"
                    : "Lead Already Registered!"}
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
                      Login to Your Account
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAlreadyExistsModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Okay, Got It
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
