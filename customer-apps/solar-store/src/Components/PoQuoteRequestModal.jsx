import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiLock, FiCheckCircle, FiX, FiArrowRight, FiArrowLeft, FiShield } from "react-icons/fi";
import toast from "react-hot-toast";
import axiosInstance from "@/utils/axiosInstance";

export default function PoQuoteRequestModal({ isOpen, onClose, kit, initialQuantity = 100 }) {
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth_slice);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);

  const [step, setStep] = useState(1);
  const [terms, setTerms] = useState(null);
  const [termsLoading, setTermsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdRequest, setCreatedRequest] = useState(null);

  const [form, setForm] = useState({
    company_name: "",
    contact_person: "",
    mobile: "",
    email: "",
    expected_quantity: initialQuantity || 100,
    project_name: "",
    state_name: "",
    district_name: "",
    tender_reference: "",
    expected_procurement_date: "",
    required_delivery_timeline: "",
    additional_requirements: "",
  });

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setCreatedRequest(null);
    setForm({
      company_name: user?.company_name || user?.name || "",
      contact_person: user?.name || user?.contact_person || "",
      mobile: user?.whatsapp || user?.mobile || user?.phone || "",
      email: user?.email || "",
      expected_quantity: initialQuantity || 100,
      project_name: "",
      state_name: selectedState?.name || "",
      district_name: selectedDistrict?.name || "",
      tender_reference: "",
      expected_procurement_date: "",
      required_delivery_timeline: "",
      additional_requirements: "",
    });
  }, [isOpen, user, selectedState, selectedDistrict, initialQuantity]);

  useEffect(() => {
    if (!isOpen || !kit) return;
    const kitId = kit.id || kit._id;
    if (!kitId) return;
    setTermsLoading(true);
    axiosInstance
      .get("/india/v1/shop/po-quotes/preview-terms", {
        params: {
          kit_id: kitId,
          quantity: initialQuantity || 100,
          state_id: selectedState?.id || selectedState?._id || undefined,
        },
      })
      .then((res) => setTerms(res.data?.data || null))
      .catch(() => setTerms(null))
      .finally(() => setTermsLoading(false));
  }, [isOpen, kit, initialQuantity, selectedState]);

  if (!isOpen || !kit) return null;

  const kitId = kit.id || kit._id;
  const kitName = kit.kit_name || kit.name || "Solar Combo Kit";
  const kitKw = Number(kit.capacity_kw || kit.total_kw || 0);
  const totalKw = kitKw ? (kitKw * Number(form.expected_quantity || 0)).toFixed(2) : "—";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.company_name.trim() || !form.contact_person.trim() || !form.project_name.trim()) {
      toast.error("Please fill Company Name, Contact Person, and Project / Tender Name");
      return;
    }
    setSubmitting(true);
    try {
      const res = await axiosInstance.post("/india/v1/shop/po-quotes/request", {
        combo_kit_id: kitId,
        expected_quantity: Number(form.expected_quantity),
        company_name: form.company_name.trim(),
        contact_person: form.contact_person.trim(),
        mobile: form.mobile.trim(),
        email: form.email.trim(),
        project_name: form.project_name.trim(),
        project_location: {
          state_id: selectedState?.id || selectedState?._id || null,
          state_name: form.state_name.trim(),
          district_id: selectedDistrict?.id || selectedDistrict?._id || null,
          district_name: form.district_name.trim(),
        },
        tender_reference: form.tender_reference.trim() || null,
        expected_procurement_date: form.expected_procurement_date || null,
        required_delivery_timeline: form.required_delivery_timeline.trim() || null,
        additional_requirements: form.additional_requirements.trim() || null,
      });
      setCreatedRequest(res.data?.data || null);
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
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-500 to-orange-600 text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-black flex items-center gap-2">
              <FiLock /> Request PO Order Quotation
            </h3>
            <p className="text-xs text-amber-100 mt-0.5">
              {kitName} {kitKw ? `(${kitKw} kW)` : ""}
            </p>
          </div>
          <button onClick={onClose} className="text-white/80 hover:text-white cursor-pointer text-lg">
            <FiX />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
                <div className="font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <FiShield /> Clearance & Price-Lock Terms Preview
                </div>
                {termsLoading ? (
                  <p className="text-amber-800">Loading live PO terms...</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 pt-1 text-slate-700 dark:text-slate-200">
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
                    <strong>Rate Price Lock:</strong> Once Admin approves and shares your PO quote, the special per-kit rate stays <strong>fixed for {terms?.po_lock_days ? `${terms.po_lock_days} days` : "the validity period configured by Admin"}</strong> (Admin can customize validity days in the panel).
                  </li>
                  <li>
                    <strong>Admin-Configured Token Amount:</strong> The final token amount (% or fixed ₹) is decided by Admin when preparing your quotation — you will pay the exact token amount shown in the shared quote.
                  </li>
                  <li>
                    <strong>Token to Direct PO Order:</strong> After you accept the quote and submit your token payment (UTR / bank proof), Admin verifies it and your <strong>PO Order automatically starts in PO Orders</strong>, where you can place drawdown deliveries anytime within the lock period.
                  </li>
                </ul>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-2 hover:bg-slate-800 cursor-pointer"
                >
                  Continue to Project Details <FiArrowRight />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">EPC Company Name *</label>
                  <input
                    required
                    value={form.company_name}
                    onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Contact Person *</label>
                  <input
                    required
                    value={form.contact_person}
                    onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Mobile Number</label>
                  <input
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Expected Bulk Quantity (Kits) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.expected_quantity}
                    onChange={(e) => setForm({ ...form, expected_quantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Expected Total Capacity (Auto)</label>
                  <input
                    readOnly
                    value={totalKw !== "—" ? `${totalKw} kW` : "—"}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Project / Tender Name *</label>
                <input
                  required
                  placeholder="e.g. PM Surya Ghar / State Govt Solar Tender"
                  value={form.project_name}
                  onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">State</label>
                  <input
                    value={form.state_name}
                    onChange={(e) => setForm({ ...form, state_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">District / City</label>
                  <input
                    value={form.district_name}
                    onChange={(e) => setForm({ ...form, district_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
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
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Expected Procurement Date</label>
                  <input
                    type="date"
                    value={form.expected_procurement_date}
                    onChange={(e) => setForm({ ...form, expected_procurement_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Required Delivery Timeline</label>
                <input
                  placeholder="e.g. Staggered over 90 days / Within 30 days"
                  value={form.required_delivery_timeline}
                  onChange={(e) => setForm({ ...form, required_delivery_timeline: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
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

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FiArrowLeft /> Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Submitting..." : "Submit PO Quote Request"}
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <div className="text-center py-6 space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <FiCheckCircle size={28} />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">PO Quote Request Submitted!</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Request ID: <strong className="font-mono text-slate-900 dark:text-white">{createdRequest?.request_id}</strong>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Our team will review your bulk quantity and share a locked-price PO quotation shortly.
                </p>
              </div>
              <div className="flex justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate("/quotations");
                  }}
                  className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer"
                >
                  View in Quotations
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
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
