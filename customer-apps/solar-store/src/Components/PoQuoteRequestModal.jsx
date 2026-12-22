import React, { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiLock, FiCheckCircle, FiX, FiArrowRight, FiArrowLeft, FiShield } from "react-icons/fi";
import toast from "react-hot-toast";
import axiosInstance from "@/utils/axiosInstance";

import { trackEvent } from "@/utils/ga4";

import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";

export default function PoQuoteRequestModal({
  isOpen,
  onClose,
  kit,
  initialQuantity = 100,
  trialKitInfo = null,
  onOrderTrialKit = null,
}) {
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

  const [form, setForm] = useState({
    expected_quantity: initialQuantity || 100,
    project_name: "",
    tender_reference: "",
    required_delivery_timeline: "",
    additional_requirements: "",
    wants_trial_kit: false,
  });

  const trialQty = Math.max(1, Number(trialKitInfo?.trialKitQty || kit?.trial_kit_quantity || 1));
  const trialUnitLabel = `${trialQty} ${trialQty === 1 ? "Kit" : "Kits"}`;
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
    });
  }, [isOpen, initialQuantity]);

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

  const handleSubmit = async (e) => {
    e.preventDefault();
    const finalProjectName = form.project_name.trim();
    if (!finalProjectName) {
      toast.error("Please select or enter Project / Tender Name");
      return;
    }
    setSubmitting(true);
    try {
      const res = await axiosInstance.post("/india/v1/shop/po-quotes/request", {
        combo_kit_id: kitId,
        expected_quantity: Number(form.expected_quantity),
        project_name: finalProjectName,
        project_location: {
          state_id: selectedState?.id || selectedState?._id || null,
          state_name: selectedState?.name || user?.state_name || "",
          district_id: selectedDistrict?.id || selectedDistrict?._id || null,
          district_name: selectedDistrict?.name || user?.district_name || "",
        },
        tender_reference: form.tender_reference.trim() || null,
        required_delivery_timeline: form.required_delivery_timeline.trim() || null,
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
              <span className="break-words">Request PO Order Quotation</span>
            </h3>
            <p className="text-xs text-amber-100 mt-0.5 break-words">
              {kitName} {kitKw ? `(${kitKw} kW)` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white cursor-pointer text-lg p-1 rounded-lg hover:bg-white/10 shrink-0"
            aria-label="Close modal"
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
                    <strong className="text-text-primary block">Quote / Trial Kit</strong>
                    Form submit karein ya pehle Trial Kit order karein.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">2</span>
                  <span className="text-text-secondary leading-snug">
                    <strong className="text-text-primary block">Accept Locked Rate</strong>
                    Quotations tab me rate review &amp; accept karein.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">3</span>
                  <span className="text-text-secondary leading-snug">
                    <strong className="text-text-primary block">Token → PO Active</strong>
                    Token verify ke baad parts me delivery lein.
                  </span>
                </div>
              </div>

              <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
                <div className="font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <FiShield className="shrink-0" /> Clearance & Price-Lock Terms Preview
                </div>
                {termsLoading ? (
                  <p className="text-amber-800 dark:text-amber-300">Loading live PO terms...</p>
                ) : (
                  <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 pt-1 text-text-primary">
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Price Lock Validity</span>
                      <strong>{terms?.po_lock_days ? `${terms.po_lock_days} Days` : "Configured by Admin"}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Min Bulk PO Qty</span>
                      <strong>{terms?.min_po_quantity ? `${terms.min_po_quantity} Kits` : "As per tier"}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Token Settlement</span>
                      <strong>{terms?.token_settlement_rule || "PRO_RATA"}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Token Booking</span>
                      <strong>
                        {terms?.token_booking_enabled === false
                          ? "Not Required"
                          : terms?.token_value
                          ? `${terms.token_value}${terms.token_type === "PERCENTAGE" ? "%" : " ₹"}`
                          : "Configured in Quote"}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-black text-slate-900 dark:text-white">How Bulk PO Quote & Price Lock Works:</p>
                <ul className="list-disc pl-4 space-y-1.5 leading-relaxed">
                  <li>
                    <strong>Fixed Rate & Partial Deliveries:</strong> If you like the PO rates for this kit, you can place a bulk order and take deliveries in smaller parts at the same <strong>fixed rate for {terms?.po_lock_days ? `${terms.po_lock_days} days` : "the quote validity period"}</strong> — you don&apos;t have to take the entire quantity all at once.
                  </li>
                  <li>
                    <strong>Token to Direct PO Order:</strong> After you accept the quote and submit your token payment (UTR / bank proof), Admin verifies it and your <strong>PO Order automatically starts in PO Orders</strong>, where you can place drawdown deliveries anytime within the lock period.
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
                          Not ready for a Quote yet? Test quality first
                        </span>
                        <span className="text-[11px] opacity-90">
                          Order a Trial Kit ({trialUnitLabel}) first — tagged <strong>For PO Order</strong> ({form.expected_quantity} Kits pre-selected). Request your quote later from Track Order Status after testing.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOrderTrialKit({ linkedPoQuoteRequestId: null })}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black whitespace-nowrap cursor-pointer shadow-xs transition shrink-0"
                      >
                        Order Trial Kit ({trialUnitLabel}) First
                      </button>
                    </div>
                  )}

                  {isTrialOutOfStock && (
                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                      Trial Kit ({trialUnitLabel}) is currently out of stock in warehouse buffer.
                    </div>
                  )}

                  {isTrialAlreadyOrdered && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        ✓ Trial Kit Already Ordered ({trialKitInfo?.purchasedCount || 1}/{trialKitInfo?.trialLimit || 1})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate("/track-status?tab=direct");
                        }}
                        className="font-black underline cursor-pointer"
                      >
                        Track Status →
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
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  Continue to Project Details <FiArrowRight />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Expected Bulk Quantity (Kits) *</label>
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
                <label className="font-bold text-slate-700 dark:text-slate-300 block">Project / Tender Name *</label>
                <select
                  required={selectedTenderOption !== "__OTHER__"}
                  value={selectedTenderOption}
                  onChange={(e) => handleTenderSelectChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">
                    {tendersLoading
                      ? "Loading matching tenders..."
                      : govtTenders.length > 0
                        ? "Select Govt Tender / Selected Kit..."
                        : "Select Project / Selected Kit..."}
                  </option>
                  {govtTenders.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}{t.state_name ? ` (${t.state_name})` : ""}
                    </option>
                  ))}
                  {!govtTenders.some((t) => String(t.name).toLowerCase() === String(kitName).toLowerCase()) && (
                    <option value={kitName}>
                      {kitName} ({selectedKitCategoryLabel})
                    </option>
                  )}
                  <option value="__OTHER__">Other (Enter Custom Project / Tender Name)</option>
                </select>
                {!tendersLoading && govtTenders.length === 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No active Govt Tender found for {kitKw > 0 ? `${kitKw} kW` : "this kit"} in {selectedState?.name || user?.state_name || "your state"} — choose your selected kit above or select Other.
                  </p>
                )}
                {selectedTenderOption === "__OTHER__" && (
                  <input
                    required
                    placeholder="Enter your Project / Tender Name"
                    value={form.project_name}
                    onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                )}
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Tender Reference Number</label>
                <input
                  placeholder="Optional"
                  value={form.tender_reference}
                  onChange={(e) => setForm({ ...form, tender_reference: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  When would you like to place order if you like the PO order rate?
                </label>
                <select
                  value={form.required_delivery_timeline}
                  onChange={(e) => setForm({ ...form, required_delivery_timeline: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">Select timeline...</option>
                  <option value="Within 7 days">Within 7 days</option>
                  <option value="Within 15 days">Within 15 days</option>
                  <option value="Within 30 days">Within 30 days</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Additional Requirements</label>
                <textarea
                  rows={2}
                  placeholder="Any specific inverter/panel brand or delivery notes..."
                  value={form.additional_requirements}
                  onChange={(e) => setForm({ ...form, additional_requirements: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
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
                    <strong>Also order a Trial Kit ({trialUnitLabel}) linked to this PO Quote</strong>
                    <span className="block text-[11px] opacity-85 mt-0.5">
                      Optional — leave unchecked if you only want the bulk rate quote. If checked, you can complete the linked Trial Kit order on the next screen.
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
                  <FiArrowLeft /> Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Submitting..." : "Submit PO Quote Request"}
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
                <h4 className="text-base font-black text-text-primary">PO Quote Request Submitted!</h4>
                <p className="text-xs text-text-secondary mt-1">
                  Request ID: <strong className="font-mono text-text-primary">{createdRequest?.request_id}</strong>
                </p>
                <p className="text-xs text-text-secondary mt-1">
                  Our team will review your bulk quantity and share a locked-price PO quotation shortly.
                </p>
              </div>

              {canOrderTrialNow && onOrderTrialKit && form.wants_trial_kit && (
                <div className="max-w-md mx-auto p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2 text-xs">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    Complete your Trial Kit ({trialUnitLabel}) order linked to{" "}
                    <span className="font-mono">{createdRequest?.request_id || "this PO Quote"}</span>:
                  </p>
                  <button
                    type="button"
                    onClick={() => onOrderTrialKit({ linkedPoQuoteRequestId: createdRequest?.request_id || null })}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black cursor-pointer shadow-xs transition"
                  >
                    Complete Trial Kit ({trialUnitLabel}) Order
                    {createdRequest?.request_id ? ` for ${createdRequest.request_id}` : ""} →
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
                  View in Quotations
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
