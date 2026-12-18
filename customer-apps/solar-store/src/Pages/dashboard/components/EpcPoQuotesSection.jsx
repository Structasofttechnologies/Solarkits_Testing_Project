import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiLock, FiCheckCircle, FiCreditCard, FiRefreshCw } from "react-icons/fi";
import toast from "react-hot-toast";
import axiosInstance from "@/utils/axiosInstance";

const fmtInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function EpcPoQuotesSection() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [acceptConfirmRow, setAcceptConfirmRow] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [payForm, setPayForm] = useState({
    utr_number: "",
    payment_mode: "BANK_TRANSFER",
    bank_name: "",
    remarks: "",
    proofFile: null,
  });

  const fetchMyRequests = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/po-quotes/my-requests", { params: { limit: 50 } });
      setItems(res.data?.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load PO quote requests");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyRequests();
  }, []);

  const handleAccept = async (row) => {
    try {
      await axiosInstance.post(`/india/v1/shop/po-quotes/${row._id}/accept`);
      toast.success("Quote accepted! Proceed with token payment if required.");
      fetchMyRequests();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to accept quote");
    }
  };

  const handleSubmitToken = async (e) => {
    e.preventDefault();
    if (!payModal || !payForm.utr_number.trim()) {
      toast.error("Please enter UTR / Reference number");
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("utr_number", payForm.utr_number.trim());
      fd.append("payment_mode", payForm.payment_mode);
      if (payForm.bank_name) fd.append("bank_name", payForm.bank_name.trim());
      if (payForm.remarks) fd.append("remarks", payForm.remarks.trim());
      if (payForm.proofFile) fd.append("proof", payForm.proofFile);

      await axiosInstance.post(`/india/v1/shop/po-quotes/${payModal._id}/submit-token`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast.success("Token payment submitted for admin verification!");
      setPayModal(null);
      setPayForm({ utr_number: "", payment_mode: "BANK_TRANSFER", bank_name: "", remarks: "", proofFile: null });
      fetchMyRequests();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit token payment");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FiLock className="text-amber-500" /> Bulk PO Quote Requests
          </h2>
          <p className="text-xs text-slate-500">Track 3-month price-locked PO quotations and submit token payments.</p>
        </div>
        <button
          onClick={fetchMyRequests}
          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <FiRefreshCw className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {items.length === 0 ? (
        <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          {loading ? "Loading PO quote requests..." : "No Bulk PO Quote requests submitted yet."}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {items.map((row) => (
            <div
              key={row._id}
              className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-slate-900 dark:text-white">{row.request_id}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                    {row.status?.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="font-bold text-slate-700 dark:text-slate-200">
                  {row.kit_name} • Qty: {row.commercial?.approved_quantity || row.expected_quantity}
                </div>
                {row.commercial?.total_quote_value_paise > 0 && (
                  <div className="text-slate-500 space-y-0.5">
                    <div>
                      Locked Rate: <strong>{fmtInr(row.commercial.special_po_kit_price_paise)}/kit</strong> +{" "}
                      {row.commercial.gst_rate ?? 0}% GST
                      {row.commercial.other_charges_paise > 0
                        ? ` + ${fmtInr(row.commercial.other_charges_paise)} Other`
                        : ""}
                    </div>
                    <div>
                      Quote Total: <strong>{fmtInr(row.commercial.total_quote_value_paise)}</strong> • Token Payable:{" "}
                      <strong className="text-amber-600">{fmtInr(row.token_settings?.token_amount_paise)}</strong>
                      {row.token_settings?.token_calculation_type === "PERCENTAGE" &&
                      row.token_settings?.token_percentage > 0
                        ? ` (${row.token_settings.token_percentage}%)`
                        : ""}{" "}
                      • Balance: <strong>{fmtInr(row.token_settings?.balance_amount_paise)}</strong>
                    </div>
                  </div>
                )}
                {row.converted_po_number && (
                  <div className="text-emerald-600 font-bold">
                    PO Initiated: {row.converted_po_number}{" "}
                    <button onClick={() => navigate("/po-orders")} className="underline ml-2 cursor-pointer">
                      Open PO Orders
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {(() => {
                  const isAccepted = Boolean(row.accepted_at) || row.status === "QUOTE_ACCEPTED";
                  return (
                    <>
                      {["TOKEN_PENDING", "QUOTE_SHARED"].includes(row.status) && !isAccepted && (
                        <button
                          onClick={() => setAcceptConfirmRow(row)}
                          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FiCheckCircle /> Accept Quote
                        </button>
                      )}
                      {["TOKEN_PENDING", "QUOTE_SHARED", "QUOTE_ACCEPTED"].includes(row.status) &&
                        row.token_settings?.token_required !== false && (
                          <button
                            disabled={!isAccepted}
                            onClick={() => isAccepted && setPayModal(row)}
                            title={isAccepted ? "Submit token payment" : "Please accept the quote first"}
                            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
                              isAccepted
                                ? "bg-amber-500 hover:bg-amber-600 text-white cursor-pointer"
                                : "bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed"
                            }`}
                          >
                            <FiCreditCard /> Submit Token Payment
                          </button>
                        )}
                    </>
                  );
                })()}
              </div>
            </div>
          ))}
        </div>
      )}

      {acceptConfirmRow && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <h3 className="font-bold text-base text-text-primary flex items-center gap-2">
              <FiCheckCircle className="text-blue-600" /> Confirm Accept Quote
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Are you sure you want to accept PO Quote <strong>{acceptConfirmRow.quote_number}</strong> for{" "}
              <strong>{acceptConfirmRow.kit_name || "Solar Kit"}</strong> (Qty: {acceptConfirmRow.quantity})?
              Once accepted, you can proceed to Submit Token Payment.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAcceptConfirmRow(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const row = acceptConfirmRow;
                  setAcceptConfirmRow(null);
                  await handleAccept(row);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm &amp; Accept Quote
              </button>
            </div>
          </div>
        </div>
      )}

      {payModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitToken}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Submit Token Payment ({payModal.request_id})
            </h3>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1 text-slate-600 dark:text-slate-300">
              <div className="flex justify-between">
                <span>Locked Rate / Kit:</span>
                <strong>{fmtInr(payModal.commercial?.special_po_kit_price_paise)} (+{payModal.commercial?.gst_rate ?? 0}% GST)</strong>
              </div>
              <div className="flex justify-between">
                <span>Total Quote Value ({payModal.commercial?.approved_quantity || payModal.expected_quantity} Kits):</span>
                <strong>{fmtInr(payModal.commercial?.total_quote_value_paise)}</strong>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Token Amount to Pay Now:</span>
                <strong>{fmtInr(payModal.token_settings?.token_amount_paise)}</strong>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1">
                <span>Remaining Balance After Token:</span>
                <strong>{fmtInr(payModal.token_settings?.balance_amount_paise)}</strong>
              </div>
            </div>
            <div>
              <label className="font-bold block mb-1">UTR / Transaction Reference *</label>
              <input
                required
                value={payForm.utr_number}
                onChange={(e) => setPayForm({ ...payForm, utr_number: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Payment Mode</label>
                <select
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="IMPS">IMPS</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Bank Name</label>
                <input
                  value={payForm.bank_name}
                  onChange={(e) => setPayForm({ ...payForm, bank_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div>
              <label className="font-bold block mb-1">Payment Proof (Image / PDF)</label>
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => setPayForm({ ...payForm, proofFile: e.target.files?.[0] || null })}
                className="w-full text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"
              >
                {submitting ? "Submitting..." : "Submit Token"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
