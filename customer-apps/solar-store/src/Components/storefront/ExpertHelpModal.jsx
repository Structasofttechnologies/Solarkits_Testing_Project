import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  FiX,
  FiPhoneCall,
  FiCheckCircle,
  FiSend,
  FiUser,
  FiMail,
  FiPhone,
  FiMapPin,
  FiZap
} from "react-icons/fi";
import { setAlert } from "@/features/alert.slice";
import axiosInstance from "@/utils/axiosInstance";
import { getTelemetryContext, trackFormSubmission } from "@/utils/websiteTelemetry";
import Button from "../Button";
import IconButton from "../IconButton";
import { useLanguage } from "@/i18n/LanguageContext";

export default function ExpertHelpModal({ isOpen, onClose, preselectedKit = null }) {
  const { t } = useLanguage();
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth_slice);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);

  const [formData, setFormData] = useState({
    name: user?.name || "",
    email: user?.email || "",
    phone: user?.mobile || "",
    pincode: "",
    propertyType: "Residential Rooftop",
    requiredCapacity: preselectedKit?.capacityKW ? `${preselectedKit.capacityKW} kW` : "3 kW",
    notes: preselectedKit ? t("ehm_inq_prefix", { name: preselectedKit.kitName }) : ""
  });

  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (!formData.name.trim() || cleanPhone.length < 10) {
      dispatch(setAlert({ type: "error", message: t("ehm_err_valid") }));
      return;
    }

    setLoading(true);
    try {
      const payload = {
        name: formData.name.trim(),
        phone: cleanPhone.slice(-10),
        email: formData.email.trim() || undefined,
        state_name: selectedState?.name || "All India",
        district_name: selectedDistrict?.name || undefined,
        pincode: formData.pincode.trim() || undefined,
        estimated_quantity: formData.requiredCapacity || "3 kW",
        project_type: formData.propertyType || "Residential Rooftop",
        query_message: formData.notes.trim() || undefined,
        source: "solar-store-expert-help",
        website_key: "solar_store",
        tracking: getTelemetryContext("store_expert_help"),
      };
      await axiosInstance.post("/india/v1/website-leads/submit", payload).catch(() => { });
      trackFormSubmission("store_expert_help");
      setSubmitted(true);
      dispatch(setAlert({ type: "success", message: t("ehm_succ_alert") }));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      <div className="relative bg-surface rounded-3xl border border-border shadow-2xl w-full max-w-lg overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">

        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-secondary text-white flex items-center justify-center font-bold text-sm">
              <FiPhoneCall size={16} />
            </div>
            <div>
              <h3 className="text-base font-black text-text-primary">{t("ehm_title")}</h3>
              <p className="text-[11px] text-text-secondary">{t("ehm_sub")}</p>
            </div>
          </div>
          <IconButton
            variant="ghost"
            size="md"
            onClick={onClose}
            className="text-text-muted hover:text-text-primary rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
            aria-label={t("ehm_aria_close")}
          >
            <FiX size={18} />
          </IconButton>
        </div>

        {/* Modal Content */}
        <div className="p-6">
          {submitted ? (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 bg-emerald-500/10 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <FiCheckCircle size={36} />
              </div>
              <h4 className="text-xl font-bold text-text-primary">{t("ehm_rec_title")}</h4>
              <p className="text-xs text-text-secondary max-w-sm mx-auto leading-relaxed">
                {t("ehm_rec_thank")}<strong>{formData.name}</strong>{t("ehm_rec_mid")}<strong>{formData.phone}</strong>{t("ehm_rec_end")}
              </p>
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setSubmitted(false);
                  onClose();
                }}
                className="mt-4 font-bold"
              >
                {t("ehm_done")}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_name")}</label>
                <div className="relative">
                  <FiUser className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                  <input
                    type="text"
                    required
                    placeholder={t("ehm_ph_name")}
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_phone")}</label>
                  <div className="relative">
                    <FiPhone className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                    <input
                      type="tel"
                      required
                      placeholder={t("ehm_ph_phone")}
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_email")}</label>
                  <div className="relative">
                    <FiMail className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                    <input
                      type="email"
                      placeholder="your@email.com"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_cap")}</label>
                  <select
                    value={formData.requiredCapacity}
                    onChange={(e) => setFormData({ ...formData, requiredCapacity: e.target.value })}
                    className="w-full px-3 py-2 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary"
                  >
                    <option value="1 kW">{t("ehm_cap_1")}</option>
                    <option value="2 kW">{t("ehm_cap_2")}</option>
                    <option value="3 kW">{t("ehm_cap_3")}</option>
                    <option value="5 kW">{t("ehm_cap_5")}</option>
                    <option value="10 kW">{t("ehm_cap_10")}</option>
                    <option value="15 kW+">{t("ehm_cap_15")}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_pin")}</label>
                  <div className="relative">
                    <FiMapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                    <input
                      type="text"
                      placeholder={selectedDistrict?.name ? `${selectedDistrict.name}` : t("ehm_ph_pin")}
                      value={formData.pincode}
                      onChange={(e) => setFormData({ ...formData, pincode: e.target.value })}
                      className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-bold text-text-secondary uppercase mb-1">{t("ehm_lbl_notes")}</label>
                <textarea
                  rows={3}
                  placeholder={t("ehm_ph_notes")}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full p-3 bg-surface border border-border rounded-xl focus:outline-none focus:border-primary text-text-primary resize-none"
                />
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading}
                  rightIcon={<FiSend size={15} />}
                  className="font-bold py-3 rounded-xl shadow-md"
                >
                  {t("ehm_submit")}
                </Button>
              </div>
            </form>
          )}
        </div>

      </div>
    </div>
  );
}
