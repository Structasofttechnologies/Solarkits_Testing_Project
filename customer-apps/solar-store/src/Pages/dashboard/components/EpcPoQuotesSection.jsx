import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiLock,
  FiCheckCircle,
  FiCreditCard,
  FiRefreshCw,
  FiEye,
  FiX,
  FiExternalLink,
  FiClock,
  FiFileText,
} from "react-icons/fi";
import toast from "react-hot-toast";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";

const fmtInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function EpcPoQuotesSection() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [viewModal, setViewModal] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [acceptConfirmRow, setAcceptConfirmRow] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [payForm, setPayForm] = useState({
    utr_number: "",
    payment_mode: "BANK_TRANSFER",
    bank_name: "",
    remarks: "",
    proofFile: null,
  });

  const fetchMyRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/po-quotes/my-requests", { params: { limit: 50 } });
      setItems(res.data?.data?.items || []);
    } catch (err) {
      if (!silent) {
        toast.error(err.response?.data?.message || "Failed to load PO quote requests");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyRequests();
  }, [fetchMyRequests]);

  useSmartAutoRefresh(
    ["quotes", "orders", "accounts", "notifications", "feature_flags"],
    () => {
      fetchMyRequests(true);
    }
  );

  const openViewDetails = async (row) => {
    setViewModal(row);
    setViewLoading(true);
    try {
      const res = await axiosInstance.get(`/india/v1/shop/po-quotes/${row._id}`);
      if (res.data?.data) setViewModal(res.data.data);
    } catch {
      // Keep summary row visible if detail fetch fails
    } finally {
      setViewLoading(false);
    }
  };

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
          onClick={() => fetchMyRequests(false)}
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
                {row.linked_trial_order_number && (
                  <div className="text-amber-700 dark:text-amber-400 font-bold flex flex-wrap items-center gap-2">
                    <span>Trial Kit Linked: <span className="font-mono">{row.linked_trial_order_number}</span></span>
                    <button
                      type="button"
                      onClick={() => navigate("/track-status?tab=direct")}
                      className="underline cursor-pointer"
                    >
                      Track Trial Kit →
                    </button>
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
                <button
                  type="button"
                  onClick={() => openViewDetails(row)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FiEye /> View Details
                </button>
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
              Are you sure you want to accept PO Quote <strong>{acceptConfirmRow.request_id}</strong> for{" "}
              <strong>{acceptConfirmRow.kit_name || "Solar Kit"}</strong> (Qty:{" "}
              {acceptConfirmRow.commercial?.approved_quantity || acceptConfirmRow.expected_quantity})?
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

      {viewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-xs">
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <FiFileText className="text-amber-500" />
                  PO Quote Details: <span className="font-mono">{viewModal.request_id}</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Status: <strong className="text-slate-800 dark:text-slate-200">{viewModal.status?.replace(/_/g, " ")}</strong>
                  {viewModal.converted_po_number && (
                    <span className="ml-2 text-emerald-600 font-bold">• PO: {viewModal.converted_po_number}</span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <FiX size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {viewLoading && (
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <FiRefreshCw className="animate-spin" /> Loading latest details...
                </div>
              )}

              {/* 1. EPC Submitted Details */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-slate-500">
                  Your Submitted Request (EPC)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div><span className="text-slate-400 block">Company</span><strong className="text-slate-900 dark:text-white">{viewModal.company_name || "—"}</strong></div>
                  <div><span className="text-slate-400 block">Contact Person</span><strong className="text-slate-900 dark:text-white">{viewModal.contact_person || "—"}</strong></div>
                  <div><span className="text-slate-400 block">Mobile / Email</span><strong className="text-slate-900 dark:text-white break-all">{viewModal.mobile || "—"} / {viewModal.email || "—"}</strong></div>
                  <div><span className="text-slate-400 block">GSTIN</span><strong className="font-mono text-slate-900 dark:text-white">{viewModal.gstin || "—"}</strong></div>
                  <div><span className="text-slate-400 block">Kit &amp; Capacity</span><strong className="text-slate-900 dark:text-white">{viewModal.kit_name || "—"} {viewModal.kit_kw ? `(${viewModal.kit_kw} kW)` : ""}</strong></div>
                  <div><span className="text-slate-400 block">Requested Quantity</span><strong className="text-slate-900 dark:text-white">{viewModal.expected_quantity || 0} Kits</strong></div>
                  <div><span className="text-slate-400 block">Project / Tender Name</span><strong className="text-slate-900 dark:text-white">{viewModal.project_name || "—"}</strong></div>
                  <div><span className="text-slate-400 block">Tender Ref. No.</span><strong className="text-slate-900 dark:text-white">{viewModal.tender_reference || "—"}</strong></div>
                  <div><span className="text-slate-400 block">Delivery Timeline</span><strong className="text-slate-900 dark:text-white">{viewModal.required_delivery_timeline || "—"}</strong></div>
                  <div>
                    <span className="text-slate-400 block">Project Location</span>
                    <strong className="text-slate-900 dark:text-white">
                      {[viewModal.project_location?.district_name, viewModal.project_location?.state_name, viewModal.project_location?.pincode].filter(Boolean).join(", ") || "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Submitted On</span>
                    <strong className="text-slate-900 dark:text-white">
                      {viewModal.created_at ? new Date(viewModal.created_at).toLocaleString("en-IN") : "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Trial Kit Linked</span>
                    {viewModal.linked_trial_order_number ? (
                      <button
                        type="button"
                        onClick={() => {
                          setViewModal(null);
                          navigate("/track-status?tab=direct");
                        }}
                        className="font-mono font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        {viewModal.linked_trial_order_number} →
                      </button>
                    ) : (
                      <strong className="text-slate-900 dark:text-white">
                        {viewModal.wants_trial_kit ? "Requested alongside Quote" : "No"}
                      </strong>
                    )}
                  </div>
                  {viewModal.additional_requirements && (
                    <div className="sm:col-span-2 md:col-span-3">
                      <span className="text-slate-400 block">Additional Notes</span>
                      <p className="text-slate-700 dark:text-slate-300 mt-0.5">{viewModal.additional_requirements}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Admin Shared Commercial Quote */}
              <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-amber-700 dark:text-amber-300">
                  Admin Commercial Quote &amp; Price Lock
                </h4>
                {viewModal.commercial?.total_quote_value_paise > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <div><span className="text-slate-500 block">Approved Quantity</span><strong>{viewModal.commercial.approved_quantity || viewModal.expected_quantity} Kits</strong></div>
                    <div><span className="text-slate-500 block">Special Locked Rate / Kit</span><strong>{fmtInr(viewModal.commercial.special_po_kit_price_paise)}</strong></div>
                    <div><span className="text-slate-500 block">Subtotal</span><strong>{fmtInr(viewModal.commercial.subtotal_paise)}</strong></div>
                    <div><span className="text-slate-500 block">GST ({viewModal.commercial.gst_rate ?? 0}%)</span><strong>{fmtInr(viewModal.commercial.gst_amount_paise)}</strong></div>
                    <div><span className="text-slate-500 block">Other Charges</span><strong>{fmtInr(viewModal.commercial.other_charges_paise)}</strong></div>
                    <div><span className="text-slate-500 block">Total Quote Value</span><strong className="text-emerald-700 dark:text-emerald-400">{fmtInr(viewModal.commercial.total_quote_value_paise)}</strong></div>
                    <div><span className="text-slate-500 block">Price Lock Period</span><strong>{viewModal.commercial.price_lock_validity_days || 90} Days</strong></div>
                    <div>
                      <span className="text-slate-500 block">Valid Until</span>
                      <strong>
                        {viewModal.commercial.quote_valid_until
                          ? new Date(viewModal.commercial.quote_valid_until).toLocaleDateString("en-IN")
                          : "—"}
                      </strong>
                    </div>
                    <div><span className="text-slate-500 block">Token Payable</span><strong className="text-amber-700 dark:text-amber-400">{viewModal.token_settings?.token_required === false ? "Not Required" : `${fmtInr(viewModal.token_settings?.token_amount_paise)}${viewModal.token_settings?.token_percentage ? ` (${viewModal.token_settings.token_percentage}%)` : ""}`}</strong></div>
                    <div><span className="text-slate-500 block">Balance After Token</span><strong>{fmtInr(viewModal.token_settings?.balance_amount_paise)}</strong></div>
                    <div><span className="text-slate-500 block">Settlement Mode</span><strong>{viewModal.token_settings?.token_adjustment || "PRO_RATA"}</strong></div>
                    <div><span className="text-slate-500 block">Revision</span><strong>v{viewModal.revision_count || 1}</strong></div>
                    {viewModal.commercial.admin_notes && (
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-slate-500 block">Admin Remarks / Notes</span>
                        <p className="text-slate-800 dark:text-slate-200 mt-0.5">{viewModal.commercial.admin_notes}</p>
                      </div>
                    )}
                    {viewModal.commercial.terms_and_conditions && (
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-slate-500 block">Terms &amp; Conditions</span>
                        <p className="text-slate-800 dark:text-slate-200 mt-0.5 whitespace-pre-line">{viewModal.commercial.terms_and_conditions}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-500">Admin has not shared commercial pricing for this request yet.</p>
                )}
              </div>

              {/* 3. Token Payment Transactions */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-slate-500 flex items-center gap-1.5">
                  <FiCreditCard /> Submitted Token Payment(s) ({viewModal.transactions?.length || 0})
                </h4>
                {!viewModal.transactions || viewModal.transactions.length === 0 ? (
                  <p className="text-slate-500">No token payment submitted yet.</p>
                ) : (
                  viewModal.transactions.map((tx) => (
                    <div key={tx._id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          UTR: <span className="font-mono">{tx.utr_number}</span> • {fmtInr(tx.amount_paise)}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          tx.verification_status === "VERIFIED"
                            ? "bg-emerald-100 text-emerald-700"
                            : tx.verification_status === "REJECTED"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-700"
                        }`}>
                          {tx.verification_status}
                        </span>
                      </div>
                      <div className="text-slate-500">
                        Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Date: {tx.payment_date ? new Date(tx.payment_date).toLocaleString("en-IN") : "—"}
                      </div>
                      {tx.remarks && <div className="text-slate-600 dark:text-slate-300">Remarks: {tx.remarks}</div>}
                      {tx.verification_notes && (
                        <div className="text-slate-700 dark:text-slate-200">
                          <strong>Admin Note:</strong> {tx.verification_notes}
                        </div>
                      )}
                      {tx.proof_url && (
                        <a
                          href={tx.proof_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 font-bold hover:underline pt-1"
                        >
                          View Uploaded Proof <FiExternalLink />
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* 4. Activity Timeline */}
              {Array.isArray(viewModal.audit_logs) && viewModal.audit_logs.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <h4 className="font-black uppercase tracking-wider text-[10px] text-slate-500 flex items-center gap-1.5">
                    <FiClock /> Activity Timeline
                  </h4>
                  {viewModal.audit_logs.map((log) => (
                    <div key={log._id} className="flex justify-between gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-slate-200">{log.action?.replace(/_/g, " ")}</span>
                        {log.note && <p className="text-slate-500 mt-0.5">{log.note}</p>}
                      </div>
                      <div className="text-right text-[10px] text-slate-400 shrink-0">
                        <div>{log.actor_name || log.actor_role}</div>
                        <div>{log.created_at ? new Date(log.created_at).toLocaleString("en-IN") : ""}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex justify-between items-center gap-2">
              <div>
                {viewModal.converted_po_number && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewModal(null);
                      navigate("/po-orders");
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                  >
                    Open {viewModal.converted_po_number} →
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
              >
                Close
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
