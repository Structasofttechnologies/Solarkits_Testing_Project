import React, { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiLock, FiCheckCircle, FiX, FiArrowRight, FiArrowLeft, FiShield } from "react-icons/fi";
import toast from "react-hot-toast";
import axiosInstance from "@/utils/axiosInstance";

import { trackEvent } from "@/utils/ga4";
import DistrictPincodeSelect from "@/Components/DistrictPincodeSelect";

import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { useLanguage } from "@/i18n/LanguageContext";

export default function PoQuoteRequestModal({
  isOpen,
  onClose,
  kit,
  initialQuantity = 100,
  trialKitInfo = null,
  onOrderTrialKit = null,
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth_slice);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);

  const [step, setStep] = useState(1);
  const [terms, setTerms] = useState(null);
  const [termsLoading, setTermsLoading] = useState(false);
  const [govtTenders, setGovtTenders] = useState([]);
  const [tendersLoading, setTendersLoading] = useState(false);
  const [selectedTenderOption, setSelectedTenderOption] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdRequest, setCreatedRequest] = useState(null);
  const [epcGstSnapshot, setEpcGstSnapshot] = useState(null);
  const [allStates, setAllStates] = useState([]);
  const [statesLoading, setStatesLoading] = useState(false);
  const [stateDistricts, setStateDistricts] = useState([]);
  const [districtsLoading, setDistrictsLoading] = useState(false);

  const [form, setForm] = useState({
    expected_quantity: initialQuantity || 100,
    project_name: "",
    tender_reference: "",
    required_delivery_timeline: "",
    additional_requirements: "",
    wants_trial_kit: false,
    warehouse_id: "",
    state_id: "",
    state_name: "",
    district_id: "",
    district_name: "",
    city: "",
    pincode: "",
    address: "",
    site_type: "project_site",
    contact_person: "",
    contact_phone: "",
    map_link: "",
    delivery_instructions: "",
  });

  const trialQty = Math.max(1, Number(trialKitInfo?.trialKitQty || kit?.trial_kit_quantity || 1));
  const trialUnitLabel = trialQty === 1 ? t("kc_kit_singular", { count: trialQty }) : t("kc_kit_plural", { count: trialQty });
  const trialEnabledForPo = Boolean(trialKitInfo?.enabledForPo);
  const canOrderTrialNow = Boolean(trialEnabledForPo && trialKitInfo?.canOrder);
  const isTrialOutOfStock = Boolean(trialEnabledForPo && trialKitInfo?.outOfStock);
  const isTrialAlreadyOrdered = Boolean(trialEnabledForPo && trialKitInfo?.alreadyOrdered);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setCreatedRequest(null);
    setSelectedTenderOption("");
    setForm({
      expected_quantity: initialQuantity || 100,
      project_name: "",
      tender_reference: "",
      required_delivery_timeline: "",
      additional_requirements: "",
      wants_trial_kit: false,
      warehouse_id: "",
      state_id: selectedState?.id || selectedState?._id || "",
      state_name: selectedState?.name || user?.state_name || "",
      district_id: selectedDistrict?.id || selectedDistrict?._id || "",
      district_name: selectedDistrict?.name || user?.district_name || "",
      city: "",
      pincode: user?.pincode || "",
      address: user?.address || "",
      site_type: "project_site",
      contact_person: user?.name || "",
      contact_phone: user?.whatsapp || user?.mobile || "",
      map_link: "",
      delivery_instructions: "",
    });
  }, [isOpen, initialQuantity]);

  useEffect(() => {
    if (!isOpen) return;
    axiosInstance
      .get("/india/v1/shop/delivery-eligibility/warehouses", { params: { order_type: "po" } })
      .then((res) => {
        const d = res.data?.data || {};
        setEpcGstSnapshot(d.epc_gst_snapshot || null);
      })
      .catch(() => { });
    setStatesLoading(true);
    axiosInstance
      .get("/india/v1/geo/states?scope=all")
      .then((res) => {
        const list = res.data?.states || res.data?.data || [];
        const sorted = Array.isArray(list)
          ? [...list].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
          : [];
        setAllStates(sorted);
      })
      .catch(() => setAllStates([]))
      .finally(() => setStatesLoading(false));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || form.state_id || !form.state_name || allStates.length === 0) return;
    const match = allStates.find(
      (s) => String(s.name || "").trim().toLowerCase() === String(form.state_name || "").trim().toLowerCase()
    );
    if (match) {
      setForm((prev) => ({ ...prev, state_id: String(match._id || match.id), state_name: match.name }));
    }
  }, [isOpen, form.state_id, form.state_name, allStates]);

  useEffect(() => {
    if (!isOpen) return;
    const stId = form.state_id;
    if (!stId) {
      setStateDistricts([]);
      return;
    }
    let cancelled = false;
    setDistrictsLoading(true);
    axiosInstance
      .get("/india/v1/geo/districts", { params: { state_id: stId, scope: "all" } })
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.districts || res.data?.data || [];
        const sorted = Array.isArray(list)
          ? [...list].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
          : [];
        setStateDistricts(sorted);
        setForm((prev) => {
          if (!prev.district_name || sorted.length === 0) return prev;
          const matched = sorted.find(
            (d) =>
              String(d._id || d.id) === String(prev.district_id || "") ||
              String(d.name || "").trim().toLowerCase() === String(prev.district_name || "").trim().toLowerCase()
          );
          if (matched) {
            return {
              ...prev,
              district_id: String(matched._id || matched.id),
              district_name: matched.name,
              city: matched.name,
            };
          }
          return prev;
        });
      })
      .catch(() => {
        if (!cancelled) setStateDistricts([]);
      })
      .finally(() => {
        if (!cancelled) setDistrictsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.state_id]);

  const fetchModalReferenceData = useCallback((silent = false) => {
    if (!isOpen || !kit) return;
    const kitId = kit.id || kit._id;
    if (!kitId) return;
    const stateId = selectedState?.id || selectedState?._id || user?.state_id || undefined;
    const rawName = kit.kit_name || kit.kitName || kit.name || "";
    const parsedKwFromName = (() => {
      const m = String(rawName).match(/(\d+(?:\.\d+)?)\s*k\s*\.?\s*w/i);
      return m ? Number(m[1]) : 0;
    })();
    const resolvedKw = Number(kit.capacity_kw || kit.total_kw || kit.capacityKW || kit.capacity || parsedKwFromName || 0);
    if (!silent) setTermsLoading(true);
    axiosInstance
      .get("/india/v1/shop/po-quotes/preview-terms", {
        params: {
          kit_id: kitId,
          quantity: initialQuantity || 100,
          state_id: stateId,
        },
      })
      .then((res) => setTerms(res.data?.data || null))
      .catch(() => {
        if (!silent) setTerms(null);
      })
      .finally(() => {
        if (!silent) setTermsLoading(false);
      });

    if (!silent) {
      setGovtTenders([]);
      setTendersLoading(true);
    }
    axiosInstance
      .get("/india/v1/shop/po-quotes/govt-tenders", {
        params: {
          combo_kit_id: kitId,
          state_id: stateId,
          capacity_kw: resolvedKw > 0 ? resolvedKw : undefined,
        },
      })
      .then((res) => {
        const list = res.data?.data || [];
        setGovtTenders(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!silent) setGovtTenders([]);
      })
      .finally(() => {
        if (!silent) setTendersLoading(false);
      });
  }, [isOpen, kit, initialQuantity, selectedState, user?.state_id]);

  useEffect(() => {
    fetchModalReferenceData(false);
  }, [fetchModalReferenceData]);

  useSmartAutoRefresh(["kits", "quotes", "feature_flags", "warehouses"], () => {
    if (isOpen) fetchModalReferenceData(true);
  });

  if (!isOpen || !kit) return null;

  const kitId = kit.id || kit._id;
  const kitName = kit.kit_name || kit.kitName || kit.name || "Solar Combo Kit";
  const kitKw = (() => {
    const direct = Number(kit.capacity_kw || kit.total_kw || kit.capacityKW || kit.capacity || 0);
    if (direct > 0) return direct;
    const m = String(kitName).match(/(\d+(?:\.\d+)?)\s*k\s*\.?\s*w/i);
    return m ? Number(m[1]) : 0;
  })();
  const selectedKitCategoryLabel =
    kit.industry_name || kit.industryName || kit.usageType || kit.usage_type || kit.category_name || "Selected Kit";

  const handleTenderSelectChange = (val) => {
    setSelectedTenderOption(val);
    if (val === "__OTHER__") {
      setForm((prev) => ({ ...prev, project_name: "" }));
    } else {
      setForm((prev) => ({ ...prev, project_name: val }));
    }
  };

  const effectiveTargetStateName = form.state_name || selectedState?.name || user?.state_name || "";
  const effectiveTargetStateId = form.state_id || selectedState?.id || selectedState?._id || "";
  const isCrossStatePreview = Boolean(
    effectiveTargetStateName &&
    epcGstSnapshot &&
    ((epcGstSnapshot.registered_states?.length > 0 &&
      !epcGstSnapshot.registered_states.some(
        (s) =>
          (effectiveTargetStateId && s.state_id && String(s.state_id) === String(effectiveTargetStateId)) ||
          (s.state_name && s.state_name.trim().toLowerCase() === effectiveTargetStateName.trim().toLowerCase())
      )) ||
      (!epcGstSnapshot.registered_states?.length &&
        epcGstSnapshot.primary_state_name &&
        epcGstSnapshot.primary_state_name.trim().toLowerCase() !== effectiveTargetStateName.trim().toLowerCase()))
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    const finalProjectName = form.project_name.trim();
    if (!finalProjectName) {
      toast.error("Please select or enter Project / Tender Name");
      return;
    }
    if (!form.required_delivery_timeline.trim()) {
      toast.error("Please select expected order placement timeline");
      return;
    }
    if (!form.site_type) {
      toast.error("Please select Delivery Site Type");
      return;
    }
    if (!form.state_name.trim()) {
      toast.error("Please select Target State");
      return;
    }
    if (!form.district_name.trim()) {
      toast.error("Please select District / City");
      return;
    }
    if (!form.pincode.trim() || !/^[1-9][0-9]{5}$/.test(form.pincode.trim())) {
      toast.error("Please select or enter a valid 6-digit Delivery PIN Code");
      return;
    }
    if (!form.contact_person.trim() || !form.contact_phone.trim()) {
      toast.error("Please enter Site Contact Person Name and Phone");
      return;
    }
    if (!form.address.trim()) {
      toast.error("Please enter Full Site / Depot Address");
      return;
    }
    setSubmitting(true);
    try {
      const targetStateId = form.state_id || selectedState?.id || selectedState?._id || null;
      const targetStateName = form.state_name.trim() || selectedState?.name || user?.state_name || "";
      const res = await axiosInstance.post("/india/v1/shop/po-quotes/request", {
        combo_kit_id: kitId,
        expected_quantity: Number(form.expected_quantity),
        project_name: finalProjectName,
        delivery_location: {
          state_id: targetStateId,
          state_name: targetStateName,
          district_id: form.district_id || (!isCrossStatePreview ? (selectedDistrict?.id || selectedDistrict?._id || null) : null),
          district_name: form.district_name.trim() || selectedDistrict?.name || user?.district_name || "",
          city: form.city.trim() || form.district_name.trim() || null,
          pincode: form.pincode.trim(),
          address: form.address.trim(),
          site_type: form.site_type || "project_site",
          contact_person: form.contact_person.trim(),
          contact_phone: form.contact_phone.trim(),
          map_link: form.map_link.trim() || null,
          delivery_instructions: form.delivery_instructions.trim() || null,
        },
        project_location: {
          state_id: targetStateId,
          state_name: targetStateName,
          district_id: form.district_id || (!isCrossStatePreview ? (selectedDistrict?.id || selectedDistrict?._id || null) : null),
          district_name: form.district_name.trim() || selectedDistrict?.name || user?.district_name || "",
          city: form.city.trim() || form.district_name.trim() || null,
          pincode: form.pincode.trim(),
        },
        tender_reference: form.tender_reference.trim() || null,
        required_delivery_timeline: form.required_delivery_timeline.trim(),
        additional_requirements: form.additional_requirements.trim() || null,
        wants_trial_kit: Boolean(canOrderTrialNow && form.wants_trial_kit),
      });
      setCreatedRequest(res.data?.data || null);
      trackEvent("generate_lead", {
        form_key: "po_quote_request",
        item_category: "bulk_po_quote",
        quantity: Number(form.expected_quantity) || 1,
      });
      setStep(3);
      toast.success("Bulk PO Quote Request submitted!");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit PO quote request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-surface rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-border overflow-hidden my-auto">
        {/* Header */}
        <div className="p-4 sm:px-6 sm:py-4 bg-gradient-to-r from-amber-500 to-orange-600 text-white flex items-start sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
              <FiLock className="shrink-0" />
              <span className="break-words">{t("pq_modal_title")}</span>
            </h3>
            <p className="text-xs text-amber-100 mt-0.5 break-words">
              {kitName} {kitKw ? `(${kitKw} kW)` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white cursor-pointer text-lg p-1 rounded-lg hover:bg-white/10 shrink-0"
            aria-label={t("pq_close")}
          >
            <FiX />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4 sm:space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              {/* Step-by-step PO + Trial Kit visual roadmap */}
              <div className="p-3 rounded-xl bg-bg border border-border grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">1</span>
                  <span className="text-text-secondary leading-snug">
                    <strong className="text-text-primary block">{t("pq_step1_title")}</strong>
                    {t("pq_step1_desc")}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">2</span>
                  <span className="text-text-secondary leading-snug">
                    <strong className="text-text-primary block">{t("pq_step2_title")}</strong>
                    {t("pq_step2_desc")}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">3</span>
                  <span className="text-text-secondary leading-snug">
                    <strong className="text-text-primary block">{t("pq_step3_title")}</strong>
                    {t("pq_step3_desc")}
                  </span>
                </div>
              </div>

              <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
                <div className="font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <FiShield className="shrink-0" /> {t("pq_terms_preview")}
                </div>
                {termsLoading ? (
                  <p className="text-amber-800 dark:text-amber-300">{t("pq_terms_loading")}</p>
                ) : (
                  <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 pt-1 text-text-primary">
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">{t("pq_lock_validity")}</span>
                      <strong>{terms?.po_lock_days ? t("pq_lock_days", { days: terms.po_lock_days }) : t("pq_configured_admin")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">{t("pq_min_po_qty")}</span>
                      <strong>{terms?.min_po_quantity ? t("kc_kit_plural", { count: terms.min_po_quantity }) : t("pq_as_per_tier")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">{t("pq_token_settlement")}</span>
                      <strong>{terms?.token_settlement_rule || "PRO_RATA"}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">{t("pq_token_booking")}</span>
                      <strong>
                        {terms?.token_booking_enabled === false
                          ? t("pq_not_required")
                          : terms?.token_value
                          ? `${terms.token_value}${terms.token_type === "PERCENTAGE" ? "%" : " ₹"}`
                          : t("pq_configured_quote")}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-black text-slate-900 dark:text-white">{t("pq_how_works_title")}</p>
                <ul className="list-disc pl-4 space-y-1.5 leading-relaxed">
                  <li>
                    {t("pq_how_point_1", {
                      validity: terms?.po_lock_days ? t("pq_lock_days", { days: terms.po_lock_days }) : t("pq_quote_validity_period"),
                    })}
                  </li>
                  <li>
                    {t("pq_how_point_2")}
                  </li>
                </ul>
              </div>

              {/* Nested Trial Kit Option Inside 3-Month Bulk PO Quote Flow */}
              {trialEnabledForPo && (
                <div className="pt-1">
                  {canOrderTrialNow && onOrderTrialKit && (
                    <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-amber-900 dark:text-amber-200">
                        <span className="font-black block">
                          {t("pq_trial_test_title")}
                        </span>
                        <span className="text-[11px] opacity-90">
                          {t("pq_trial_test_desc", { unit: trialUnitLabel, expected: form.expected_quantity })}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOrderTrialKit({ linkedPoQuoteRequestId: null })}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black whitespace-nowrap cursor-pointer shadow-xs transition shrink-0"
                      >
                        {t("pq_order_trial_first", { unit: trialUnitLabel })}
                      </button>
                    </div>
                  )}

                  {isTrialOutOfStock && (
                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                      {t("pq_trial_oos_msg", { unit: trialUnitLabel })}
                    </div>
                  )}

                  {isTrialAlreadyOrdered && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        ✓ {t("kc_trial_already_ordered", { done: trialKitInfo?.purchasedCount || 1, limit: trialKitInfo?.trialLimit || 1 })}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate("/track-status?tab=direct");
                        }}
                        className="font-black underline cursor-pointer"
                      >
                        {t("kc_track_status_cta")}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-xs font-bold text-text-primary cursor-pointer"
                >
                  {t("auth_cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {t("pq_continue_project")} <FiArrowRight />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t("pq_expected_qty_label")} <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  readOnly
                  value={form.expected_quantity}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-bold cursor-not-allowed"
                />
              </div>

              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                  {t("pq_project_tender_label")} <span className="text-red-500">*</span>
                </label>
                <select
                  required={selectedTenderOption !== "__OTHER__"}
                  value={selectedTenderOption}
                  onChange={(e) => handleTenderSelectChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">
                    {tendersLoading
                      ? t("pq_loading_tenders")
                      : govtTenders.length > 0
                        ? t("pq_select_govt_tender")
                        : t("pq_select_project_kit")}
                  </option>
                  {govtTenders.map((gt) => (
                    <option key={gt.id} value={gt.name}>
                      {gt.name}{gt.state_name ? ` (${gt.state_name})` : ""}
                    </option>
                  ))}
                  {!govtTenders.some((gt) => String(gt.name).toLowerCase() === String(kitName).toLowerCase()) && (
                    <option value={kitName}>
                      {kitName} ({selectedKitCategoryLabel})
                    </option>
                  )}
                  <option value="__OTHER__">{t("pq_other_project_opt")}</option>
                </select>
                {!tendersLoading && govtTenders.length === 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t("pq_no_tender_note", {
                      kw: kitKw > 0 ? `${kitKw} kW` : t("pq_this_kit"),
                      state: selectedState?.name || user?.state_name || t("pq_your_state"),
                    })}
                  </p>
                )}
                {selectedTenderOption === "__OTHER__" && (
                  <input
                    required
                    placeholder={t("pq_custom_project_placeholder")}
                    value={form.project_name}
                    onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                )}
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{t("pq_tender_ref_label")}</label>
                <input
                  placeholder={t("pq_optional")}
                  value={form.tender_reference}
                  onChange={(e) => setForm({ ...form, tender_reference: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t("pq_order_timeline_label")} <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={form.required_delivery_timeline}
                  onChange={(e) => setForm({ ...form, required_delivery_timeline: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">{t("pq_select_timeline")}</option>
                  <option value="Within 7 days">{t("pq_within_7")}</option>
                  <option value="Within 15 days">{t("pq_within_15")}</option>
                  <option value="Within 30 days">{t("pq_within_30")}</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t("pq_additional_req_label")} / Order Description (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder={t("pq_additional_req_placeholder")}
                  value={form.additional_requirements}
                  onChange={(e) => setForm({ ...form, additional_requirements: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              {/* Delivery Location Lock Notice & Site Details */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 flex items-start gap-2">
                  <FiLock size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-amber-900 dark:text-amber-200">
                        Important: Delivery Location Lock for Entire PO Order *
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {epcGstSnapshot?.primary_state_name && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                            Profile GST State: {epcGstSnapshot.primary_state_name}
                          </span>
                        )}
                        {isCrossStatePreview && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                            CROSS-STATE DELIVERY
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5 leading-snug">
                      Yeh delivery location (State, District, PIN Code aur Site Address) PO start hone ke baad poore PO order aur iske saare future reorders ke liye permanently lock ho jayegi. Baad me location change karne ke liye Admin Delivery Amendment approval zaroori hoga.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Delivery Site Type <span className="text-red-500">*</span>
                    </label>
                    <select
                      required
                      value={form.site_type}
                      onChange={(e) => setForm({ ...form, site_type: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="project_site">Project Site</option>
                      <option value="epc_warehouse">EPC Warehouse</option>
                      <option value="other">Other Site</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Target State <span className="text-red-500">*</span>
                    </label>
                    {allStates.length > 0 || statesLoading ? (
                      <select
                        required
                        value={form.state_id}
                        onChange={(e) => {
                          const st = allStates.find((s) => String(s._id || s.id) === e.target.value);
                          setForm((prev) => ({
                            ...prev,
                            state_id: e.target.value,
                            state_name: st?.name || "",
                            district_id: "",
                            district_name: "",
                            city: "",
                            pincode: "",
                          }));
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="">
                          {statesLoading ? "Loading states..." : "Select Target State..."}
                        </option>
                        {allStates.map((st) => (
                          <option key={st._id || st.id} value={st._id || st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        value={form.state_name}
                        onChange={(e) => setForm({ ...form, state_name: e.target.value, state_id: "", district_id: "", district_name: "", pincode: "" })}
                        placeholder="e.g. Uttar Pradesh / Gujarat"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    )}
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      District / City <span className="text-red-500">*</span>
                    </label>
                    {!form.state_id || districtsLoading || stateDistricts.length > 0 ? (
                      <select
                        required
                        disabled={!form.state_id || districtsLoading}
                        value={form.district_id}
                        onChange={(e) => {
                          const dist = stateDistricts.find((d) => String(d._id || d.id) === e.target.value);
                          setForm((prev) => ({
                            ...prev,
                            district_id: e.target.value,
                            district_name: dist?.name || "",
                            city: dist?.name || "",
                            pincode: "",
                          }));
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-60"
                      >
                        <option value="">
                          {!form.state_id
                            ? "Select state first..."
                            : districtsLoading
                              ? "Loading districts..."
                              : "Select District / City..."}
                        </option>
                        {stateDistricts.map((d) => (
                          <option key={d._id || d.id} value={d._id || d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        value={form.district_name}
                        onChange={(e) => setForm({ ...form, district_id: "", district_name: e.target.value, city: e.target.value, pincode: "" })}
                        placeholder="e.g. Lucknow / Ahmedabad"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    )}
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Delivery PIN Code <span className="text-red-500">*</span>
                    </label>
                    <DistrictPincodeSelect
                      compact
                      required
                      value={form.pincode}
                      onChange={(pin) => setForm({ ...form, pincode: pin })}
                      stateId={effectiveTargetStateId || null}
                      stateName={effectiveTargetStateName}
                      districtId={form.district_id || null}
                      districtName={form.district_name}
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Site Contact Person &amp; Phone <span className="text-red-500">*</span>
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        required
                        placeholder="Contact name"
                        value={form.contact_person}
                        onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <input
                        required
                        placeholder="10-digit phone"
                        value={form.contact_phone}
                        onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Full Site / Depot Address <span className="text-red-500">*</span>
                  </label>
                  <input
                    required
                    placeholder="Plot / Industrial Area / Village / Landmark"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Google Map Link (Optional)</label>
                    <input
                      placeholder="https://maps.google.com/..."
                      value={form.map_link}
                      onChange={(e) => setForm({ ...form, map_link: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Delivery Instructions (Optional)</label>
                    <input
                      placeholder="Crane/unloading notes, gate timings..."
                      value={form.delivery_instructions}
                      onChange={(e) => setForm({ ...form, delivery_instructions: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>
              </div>

              {canOrderTrialNow && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(form.wants_trial_kit)}
                    onChange={(e) => setForm((prev) => ({ ...prev, wants_trial_kit: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 accent-amber-600 cursor-pointer shrink-0"
                  />
                  <span className="text-xs text-amber-950 dark:text-amber-200 leading-snug">
                    <strong>{t("pq_also_trial_title", { unit: trialUnitLabel })}</strong>
                    <span className="block text-[11px] opacity-85 mt-0.5">
                      {t("pq_also_trial_desc")}
                    </span>
                  </span>
                </label>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-between gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FiArrowLeft /> {t("guide_back")}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? t("pq_submitting") : t("pq_submit_btn")}
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <div className="text-center py-6 space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex items-center justify-center">
                <FiCheckCircle size={28} />
              </div>
              <div>
                <h4 className="text-base font-black text-text-primary">{t("pq_submitted_title")}</h4>
                <p className="text-xs text-text-secondary mt-1">
                  {t("pq_request_id_label")} <strong className="font-mono text-text-primary">{createdRequest?.request_id}</strong>
                </p>
                <p className="text-xs text-text-secondary mt-1">
                  {t("pq_submitted_desc")}
                </p>
              </div>

              {canOrderTrialNow && onOrderTrialKit && form.wants_trial_kit && (
                <div className="max-w-md mx-auto p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2 text-xs">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    {t("pq_complete_trial_prefix", {
                      unit: trialUnitLabel,
                      ref: createdRequest?.request_id || t("pq_this_po_quote"),
                    })}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOrderTrialKit({ linkedPoQuoteRequestId: createdRequest?.request_id || null })}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black cursor-pointer shadow-xs transition"
                  >
                    {t("pq_complete_trial_cta", { unit: trialUnitLabel })}
                    {createdRequest?.request_id ? t("pq_for_ref", { ref: createdRequest.request_id }) : ""} →
                  </button>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-center gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate("/my-quotes?tab=po_quotes");
                  }}
                  className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer"
                >
                  {t("pq_view_quotations")}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold cursor-pointer"
                >
                  {t("pq_close")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
