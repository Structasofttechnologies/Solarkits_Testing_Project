import { useState, useEffect } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import toast from "react-hot-toast";
import { trackEvent } from "@/utils/ga4";
import {
  FiX,
  FiShield,
  FiCheckCircle,
  FiLock,
  FiFileText,
  FiArrowRight,
  FiLoader,
  FiAlertCircle,
} from "react-icons/fi";

export default function PoQuoteRequestModal({ isOpen, onClose, kit, defaultQuantity = 100 }) {
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth_slice || state.auth || {});
  const { selectedState, selectedDistrict } = useSelector((state) => state.slice || {});

  const [step, setStep] = useState(1); // 1: Clearance Popup, 2: Quote Request Form, 3: Confirmation
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [termsData, setTermsData] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedDoc, setSubmittedDoc] = useState(null);

  const [form, setForm] = useState({
    epc_company_name: "",
    contact_person: "",
    mobile: "",
    email: "",
    expected_quantity: defaultQuantity || 100,
    project_name: "",
    state_name: "",
    district_name: "",
    city: "",
    tender_reference_number: "",
    expected_procurement_date: "",
    required_delivery_timeline: "",
    additional_requirements: "",
  });

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setSubmittedDoc(null);
    setForm((prev) => ({
      ...prev,
      epc_company_name: user?.company_name || user?.business_name || user?.name || "",
      contact_person: user?.contact_person || user?.full_name || user?.name || "",
      mobile: user?.mobile || user?.whatsapp || user?.registered_whatsapp || "",
      email: user?.email || user?.registered_email || "",
      expected_quantity: defaultQuantity || kit?.orderQuantities?.[0] || "",
      state_name: user?.state_name || user?.state || selectedState?.name || "",
      district_name: user?.district_name || user?.district || selectedDistrict?.name || "",
      city: user?.city || selectedDistrict?.name || "",
    }));

    const kitId = kit?.id || kit?._id;
    if (!kitId) return;
    setLoadingTerms(true);
    axiosInstance
      .get("/india/v1/shop/po-quotes/preview-terms", {
        params: { kit_id: kitId, qty: defaultQuantity || 100 },
      })
      .then((res) => {
        if (res.data?.success) setTermsData(res.data.data);
      })
      .catch((err) => {
        console.warn("Could not load PO terms preview:", err.message);
      })
      .finally(() => setLoadingTerms(false));
  }, [isOpen, kit, defaultQuantity, user, selectedState, selectedDistrict]);

  if (!isOpen) return null;

  const contract = termsData?.contract_terms || {};
  const kitInfo = termsData?.kit || {};
  const capacityKw = Number(kitInfo.capacity_kw ?? kit?.capacity ?? 0);
  const stdPriceInr = Number(kitInfo.standard_price_inr ?? kit?.ourPrice ?? 0);
  const expectedTotalKw = (capacityKw * Number(form.expected_quantity || 0)).toFixed(2);
  const validityMonths = contract.price_lock_validity_months || 3;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.project_name.trim()) {
      toast.error("Project Name is required");
      return;
    }
    if (!form.expected_quantity || Number(form.expected_quantity) <= 0) {
      toast.error("Please enter a valid bulk quantity");
      return;
    }

    setSubmitting(true);
    try {
      const res = await axiosInstance.post("/india/v1/shop/po-quotes/request", {
        combo_kit_id: kit?.id || kit?._id,
        expected_quantity: Number(form.expected_quantity),
        project_name: form.project_name.trim(),
        project_location: {
          state_name: form.state_name,
          district_name: form.district_name,
          city: form.city,
        },
        tender_reference_number: form.tender_reference_number,
        expected_procurement_date: form.expected_procurement_date || null,
        required_delivery_timeline: form.required_delivery_timeline,
        additional_requirements: form.additional_requirements,
        epc_company_name: form.epc_company_name,
        contact_person: form.contact_person,
        mobile: form.mobile,
        email: form.email,
      });

      if (res.data?.success) {
        trackEvent("generate_lead", {
          form_key: "po_quote_request",
          item_category: "bulk_po_quote",
          quantity: Number(form.expected_quantity) || 1,
          currency: "INR",
          value: stdPriceInr > 0 ? Number(form.expected_quantity || 1) * stdPriceInr : undefined,
        });
        setSubmittedDoc(res.data.data);
        setStep(3);
        toast.success("Bulk PO Quote Request submitted!");
      } else {
        toast.error(res.data?.message || "Failed to submit PO quote request");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit PO quote request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-surface border border-border rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-600 to-orange-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FiLock size={18} />
            <div>
              <h3 className="text-base font-black">
                {step === 1
                  ? `Bulk PO Procurement — ${validityMonths}-Month Price Lock`
                  : step === 2
                    ? "Request PO Order Quotation"
                    : "PO Quote Request Submitted"}
              </h3>
              <p className="text-[11px] text-white/85">
                {kit?.kitName || kit?.name || "Solar ComboKit"} ({capacityKw} kW)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/20 transition">
            <FiX size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {step === 1 && (
            <>
              {loadingTerms ? (
                <div className="py-10 text-center text-text-muted text-sm flex flex-col items-center gap-2">
                  <FiLoader className="animate-spin text-primary" size={24} />
                  <span>Loading live contract & token terms...</span>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-black text-sm">
                      <FiShield />
                      <span>Do you want to procure this kit in BULK and get price locked for {validityMonths} months?</span>
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed">
                      A Bulk PO Order is a <strong>{validityMonths}-month ({contract.price_lock_validity_days || 90} days) fixed-price contract</strong> for government tenders and large projects. After Admin approves your special rate, you submit the applicable <strong>initial Token Amount</strong> to lock the price and manage/draw kits over the contract period.
                    </p>
                  </div>

                  {/* Selected Kit & Dynamic Token Preview */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Kit Capacity</span>
                      <strong className="text-text-primary">{capacityKw} kW</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Standard Price</span>
                      <strong className="text-text-primary">₹{stdPriceInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Price Lock Period</span>
                      <strong className="text-primary">{validityMonths} Months ({contract.price_lock_validity_days || 90}d)</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Token Policy</span>
                      <strong className="text-amber-600">
                        {contract.token_booking_enabled === false
                          ? "As Configured by Admin"
                          : contract.token_type === "PERCENTAGE"
                            ? `${contract.token_value}% of Quote`
                            : contract.token_value > 0
                              ? `₹${Number(contract.token_value).toLocaleString("en-IN")} Token`
                              : "Admin Configured"}
                      </strong>
                    </div>
                  </div>

                  {/* Benefits */}
                  <div className="p-4 rounded-xl bg-surface border border-border space-y-2">
                    <h4 className="text-xs font-black uppercase text-text-muted">Bulk Procurement Benefits</h4>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-text-primary">
                      <li className="flex items-center gap-2"><FiCheckCircle className="text-emerald-500 shrink-0" /> Special bulk pricing from Admin</li>
                      <li className="flex items-center gap-2"><FiCheckCircle className="text-emerald-500 shrink-0" /> Fixed kit rate for approved validity</li>
                      <li className="flex items-center gap-2"><FiCheckCircle className="text-emerald-500 shrink-0" /> Suitable for government tenders</li>
                      <li className="flex items-center gap-2"><FiCheckCircle className="text-emerald-500 shrink-0" /> Dedicated PO quotation from SOLARKITS</li>
                    </ul>
                  </div>

                  <div className="flex items-start gap-2 text-[11px] text-text-muted bg-bg p-3 rounded-xl border border-border">
                    <FiAlertCircle className="text-amber-500 shrink-0 mt-0.5" />
                    <span>Requesting a quotation does not automatically confirm an order or lock the price until Admin approves and shares your quote.</span>
                  </div>
                </>
              )}
            </>
          )}

          {step === 2 && (
            <form id="po-quote-req-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-text-secondary mb-1">EPC Company Name</label>
                  <input
                    type="text"
                    value={form.epc_company_name}
                    onChange={(e) => setForm({ ...form, epc_company_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Contact Person *</label>
                  <input
                    type="text"
                    required
                    value={form.contact_person}
                    onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Mobile Number</label>
                  <input
                    type="text"
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Expected Bulk Quantity (Kits) *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    readOnly
                    value={form.expected_quantity}
                    className="w-full px-3 py-2 rounded-lg bg-surface-hover border border-border font-bold text-primary cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Expected Total Capacity (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={`${expectedTotalKw} kW`}
                    className="w-full px-3 py-2 rounded-lg bg-surface-hover border border-border font-bold text-text-primary"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-text-secondary mb-1">Project / Tender Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. PM Surya Ghar / State Govt Solar Tender"
                    value={form.project_name}
                    onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">State</label>
                  <input
                    type="text"
                    value={form.state_name}
                    onChange={(e) => setForm({ ...form, state_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">District / City</label>
                  <input
                    type="text"
                    value={form.district_name}
                    onChange={(e) => setForm({ ...form, district_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Tender Reference Number</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={form.tender_reference_number}
                    onChange={(e) => setForm({ ...form, tender_reference_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div>
                  <label className="block font-bold text-text-secondary mb-1">Expected Procurement Date</label>
                  <input
                    type="date"
                    value={form.expected_procurement_date}
                    onChange={(e) => setForm({ ...form, expected_procurement_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-text-secondary mb-1">Required Delivery Timeline</label>
                  <input
                    type="text"
                    placeholder="e.g. Staggered over 90 days / Within 30 days"
                    value={form.required_delivery_timeline}
                    onChange={(e) => setForm({ ...form, required_delivery_timeline: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-text-secondary mb-1">Additional Requirements</label>
                  <textarea
                    rows={2}
                    placeholder="Any specific inverter/panel brand or delivery notes..."
                    value={form.additional_requirements}
                    onChange={(e) => setForm({ ...form, additional_requirements: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                  />
                </div>
              </div>
            </form>
          )}

          {step === 3 && submittedDoc && (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <FiCheckCircle size={32} />
              </div>
              <div>
                <div className="text-xs font-bold uppercase text-text-muted">Request ID</div>
                <div className="text-xl font-black font-mono text-primary">{submittedDoc.request_id}</div>
              </div>
              <p className="text-xs text-text-secondary max-w-md mx-auto leading-relaxed">
                Your bulk PO quotation request has been submitted successfully. Our Admin team will review your requirement and share the special bulk pricing and token payment terms.
              </p>
              <div className="pt-2">
                <button
                  onClick={() => {
                    onClose();
                    navigate("/my-quotes?tab=po_requests");
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-black hover:bg-primary-hover transition"
                >
                  <FiFileText />
                  <span>Track in My Quotations</span>
                  <FiArrowRight />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {step < 3 && (
          <div className="px-6 py-4 border-t border-border flex items-center justify-between bg-bg/60">
            <button
              type="button"
              onClick={step === 2 ? () => setStep(1) : onClose}
              className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-text-primary hover:bg-surface-hover"
            >
              {step === 2 ? "Back" : "Cancel"}
            </button>

            {step === 1 ? (
              <button
                type="button"
                disabled={loadingTerms}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 text-white text-xs font-black shadow-md hover:opacity-95 transition"
              >
                <span>Request PO Order Quote</span>
                <FiArrowRight />
              </button>
            ) : (
              <button
                type="submit"
                form="po-quote-req-form"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-black shadow-md hover:bg-primary-hover transition disabled:opacity-50"
              >
                <span>{submitting ? "Submitting..." : "Submit PO Quote Request"}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
