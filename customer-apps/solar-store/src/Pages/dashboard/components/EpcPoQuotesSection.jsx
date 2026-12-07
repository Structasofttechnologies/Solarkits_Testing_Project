import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import toast from "react-hot-toast";
import {
  FiFileText,
  FiDownload,
  FiEye,
  FiRefreshCw,
  FiLock,
  FiCheckCircle,
  FiClock,
  FiDollarSign,
  FiX,
  FiUploadCloud,
  FiArrowRight,
  FiAlertCircle,
} from "react-icons/fi";

const fmtINR = (paise) => {
  if (paise == null || isNaN(paise)) return "₹0";
  return "₹" + Math.round(paise / 100).toLocaleString("en-IN");
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const STATUS_BADGES = {
  REQUEST_SUBMITTED: "bg-slate-100 text-slate-700 border-slate-200",
  PENDING_ADMIN_REVIEW: "bg-amber-50 text-amber-700 border-amber-200",
  UNDER_DISCUSSION: "bg-blue-50 text-blue-700 border-blue-200",
  QUOTE_PREPARED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  QUOTE_SHARED: "bg-sky-50 text-sky-700 border-sky-200",
  AWAITING_EPC_ACCEPTANCE: "bg-cyan-50 text-cyan-700 border-cyan-200",
  TOKEN_PENDING: "bg-orange-50 text-orange-700 border-orange-200",
  PAYMENT_SUBMITTED: "bg-purple-50 text-purple-700 border-purple-200",
  PAYMENT_UNDER_VERIFICATION: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  TOKEN_RECEIVED: "bg-teal-50 text-teal-700 border-teal-200",
  PO_INITIATED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  QUOTE_EXPIRED: "bg-rose-50 text-rose-700 border-rose-200",
  REQUEST_REJECTED: "bg-red-50 text-red-700 border-red-200",
  REQUEST_CANCELLED: "bg-gray-100 text-gray-600 border-gray-200",
  REVISED_QUOTE: "bg-violet-50 text-violet-700 border-violet-200",
};

export default function EpcPoQuotesSection() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Token Payment Form
  const [showPayModal, setShowPayModal] = useState(false);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payForm, setPayForm] = useState({
    payment_mode: "BANK_TRANSFER",
    transaction_reference: "",
    bank_name: "",
    proof_url: "",
    remarks: "",
  });

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/po-quotes/my-requests");
      if (res.data?.success) setRequests(res.data.data || []);
    } catch (err) {
      console.error("Failed to fetch PO quote requests:", err);
      toast.error("Unable to load PO Quote Requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const openDetail = async (id) => {
    setDetailLoading(true);
    try {
      const res = await axiosInstance.get(`/india/v1/shop/po-quotes/${id}`);
      if (res.data?.success) setSelected(res.data.data);
    } catch {
      toast.error("Failed to load PO quote details");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownloadPdf = async (reqDoc) => {
    try {
      const res = await axiosInstance.get(`/india/v1/shop/po-quotes/${reqDoc._id}/pdf`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `SolarKits-PO-Quote-${reqDoc.request_id}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast.success("Quotation PDF downloaded");
    } catch {
      toast.error("Failed to download PDF");
    }
  };

  const handleSubmitTokenPayment = async (e) => {
    e.preventDefault();
    if (!selected) return;
    if (!payForm.transaction_reference.trim()) {
      toast.error("Please enter UTR / Transaction Reference");
      return;
    }
    setPaySubmitting(true);
    try {
      const res = await axiosInstance.post(`/india/v1/shop/po-quotes/${selected._id}/submit-token`, {
        ...payForm,
        amount_paise: selected.token_settings?.token_amount_paise,
      });
      if (res.data?.success) {
        toast.success("Token payment submitted for verification!");
        setShowPayModal(false);
        setPayForm({
          payment_mode: "BANK_TRANSFER",
          transaction_reference: "",
          bank_name: "",
          proof_url: "",
          remarks: "",
        });
        await openDetail(selected._id);
        fetchRequests();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit token payment");
    } finally {
      setPaySubmitting(false);
    }
  };

  const canPayToken = (r) =>
    ["QUOTE_SHARED", "AWAITING_EPC_ACCEPTANCE", "TOKEN_PENDING", "REVISED_QUOTE"].includes(r.status) &&
    r.token_settings?.token_required;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-black text-text-primary">Bulk PO Quote Requests (3-Month Price Lock)</h3>
          <p className="text-xs text-text-secondary">
            Track your bulk PO quotation requests, view Admin-approved special kit rates, pay token amounts, and monitor PO initiation.
          </p>
        </div>
        <button
          onClick={fetchRequests}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface border border-border text-xs font-bold hover:bg-surface-hover"
        >
          <FiRefreshCw className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="p-12 text-center bg-surface rounded-2xl border border-border text-xs text-text-muted">
          Loading PO Quote Requests...
        </div>
      ) : requests.length === 0 ? (
        <div className="p-12 text-center bg-surface rounded-2xl border border-border space-y-2">
          <FiFileText size={32} className="mx-auto text-text-muted" />
          <div className="text-sm font-bold text-text-primary">No Bulk PO Quote Requests Yet</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Select any kit in the store, choose &ldquo;Bulk PO Orders&rdquo;, and click &ldquo;Request Bulk PO Quote&rdquo; to request special fixed pricing.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => {
            const isShared = !!r.quote_shared_at;
            return (
              <div
                key={r._id}
                className="bg-surface border border-border rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-black text-primary text-sm">{r.request_id}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                        STATUS_BADGES[r.status] || "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {r.status?.replace(/_/g, " ")}
                    </span>
                    {r.commercial?.price_lock_enabled && isShared && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        <FiLock size={10} />
                        Price Locked ({r.commercial?.price_lock_validity_days || 90}d)
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-text-primary">
                    {r.project_name} — {r.kit_snapshot?.kit_name} ({r.commercial?.approved_quantity || r.expected_quantity} Kits)
                  </div>
                  <div className="text-xs text-text-secondary flex flex-wrap gap-x-4 gap-y-1">
                    <span>Requested: {fmtDate(r.created_at)}</span>
                    {isShared && (
                      <>
                        <span>Special Rate: <strong>{fmtINR(r.commercial?.special_po_kit_price_paise)}/kit</strong></span>
                        <span>Quote Value: <strong>{fmtINR(r.commercial?.total_quote_value_paise)}</strong></span>
                        <span>Token Payable: <strong className="text-amber-600">{fmtINR(r.token_settings?.token_amount_paise)}</strong></span>
                        <span>Valid Until: <strong>{fmtDate(r.commercial?.quote_valid_until)}</strong></span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    onClick={() => openDetail(r._id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border text-xs font-bold hover:bg-surface-hover"
                  >
                    <FiEye size={13} />
                    <span>View Quote</span>
                  </button>
                  {isShared && (
                    <button
                      onClick={() => handleDownloadPdf(r)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border text-xs font-bold hover:bg-surface-hover"
                    >
                      <FiDownload size={13} />
                      <span>PDF</span>
                    </button>
                  )}
                  {canPayToken(r) && (
                    <button
                      onClick={() => {
                        openDetail(r._id);
                        setShowPayModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 text-white text-xs font-black shadow-sm"
                    >
                      <FiDollarSign size={13} />
                      <span>Pay Token Amount</span>
                    </button>
                  )}
                  {r.status === "PO_INITIATED" && (
                    <button
                      onClick={() => navigate("/po-orders")}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black"
                    >
                      <FiCheckCircle size={13} />
                      <span>Open PO ({r.converted_po_number || "Active"})</span>
                      <FiArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-border rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h4 className="font-black text-base text-text-primary flex items-center gap-2">
                  <span>PO Quotation — {selected.request_id}</span>
                </h4>
                <p className="text-xs text-text-secondary">{selected.project_name}</p>
              </div>
              <button onClick={() => setSelected(null)} className="p-2 rounded-lg hover:bg-surface-hover">
                <FiX size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {detailLoading ? (
                <div className="py-10 text-center text-text-muted">Loading...</div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Kit</span>
                      <strong className="text-text-primary">{selected.kit_snapshot?.kit_name}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Approved Quantity</span>
                      <strong className="text-text-primary">{selected.commercial?.approved_quantity || selected.expected_quantity} Kits</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Special Locked Price</span>
                      <strong className="text-primary">{fmtINR(selected.commercial?.special_po_kit_price_paise)} / kit</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Total Quote Value</span>
                      <strong className="text-text-primary">{fmtINR(selected.commercial?.total_quote_value_paise)}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Token Payable</span>
                      <strong className="text-amber-600">{fmtINR(selected.token_settings?.token_amount_paise)}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-bg border border-border">
                      <span className="text-text-muted block">Balance Amount</span>
                      <strong className="text-emerald-600">{fmtINR(selected.token_settings?.balance_amount_paise)}</strong>
                    </div>
                  </div>

                  {selected.token_settings?.payment_instructions && (
                    <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 text-blue-800 dark:text-blue-200">
                      <strong>Payment Instructions:</strong> {selected.token_settings.payment_instructions}
                    </div>
                  )}

                  {selected.rejection_reason && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
                      <FiAlertCircle />
                      <span><strong>Rejected:</strong> {selected.rejection_reason}</span>
                    </div>
                  )}

                  {/* Payment Transactions */}
                  <div className="space-y-2">
                    <h5 className="font-black text-text-primary uppercase text-[11px]">Token Payment History</h5>
                    {(selected.transactions || []).length === 0 ? (
                      <p className="text-text-muted">No token payments submitted yet.</p>
                    ) : (
                      selected.transactions.map((tx) => (
                        <div key={tx._id} className="p-3 rounded-xl bg-bg border border-border flex justify-between items-center">
                          <div>
                            <div className="font-mono font-bold text-text-primary">{tx.transaction_reference}</div>
                            <div className="text-text-secondary">
                              {tx.payment_mode} • {fmtINR(tx.amount_paise)} • {fmtDate(tx.payment_date)}
                            </div>
                            {tx.rejection_reason && <div className="text-rose-600">Rejected: {tx.rejection_reason}</div>}
                            {tx.receipt_number && <div className="text-emerald-600 font-bold">Receipt: {tx.receipt_number}</div>}
                          </div>
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-surface border border-border">
                            {tx.verification_status}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-4 border-t border-border flex justify-between items-center bg-bg/50">
              <button
                onClick={() => handleDownloadPdf(selected)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border text-xs font-bold hover:bg-surface-hover"
              >
                <FiDownload />
                <span>Download PDF</span>
              </button>
              {canPayToken(selected) && (
                <button
                  onClick={() => setShowPayModal(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black"
                >
                  <FiUploadCloud />
                  <span>Submit Token Payment / Proof</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Token Payment Submission Modal */}
      {showPayModal && selected && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-base text-text-primary">Submit Token Payment</h4>
              <button onClick={() => setShowPayModal(false)} className="p-1.5 rounded-lg hover:bg-surface-hover">
                <FiX size={18} />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs">
              Token Payable: <strong className="text-amber-700">{fmtINR(selected.token_settings?.token_amount_paise)}</strong>
              {selected.token_settings?.token_due_date && (
                <span className="block text-text-secondary">Due by: {fmtDate(selected.token_settings.token_due_date)}</span>
              )}
            </div>
            <form onSubmit={handleSubmitTokenPayment} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-text-secondary mb-1">Payment Mode</label>
                <select
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-semibold"
                >
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT / RTGS / IMPS)</option>
                  <option value="ONLINE">Online Payment</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-text-secondary mb-1">UTR / Transaction Reference *</label>
                <input
                  type="text"
                  required
                  placeholder="Enter unique UTR or payment reference"
                  value={payForm.transaction_reference}
                  onChange={(e) => setPayForm({ ...payForm, transaction_reference: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-text-secondary mb-1">Bank Name</label>
                <input
                  type="text"
                  placeholder="e.g. ICICI Bank / HDFC Bank"
                  value={payForm.bank_name}
                  onChange={(e) => setPayForm({ ...payForm, bank_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                />
              </div>
              <div>
                <label className="block font-bold text-text-secondary mb-1">Payment Proof URL (Optional)</label>
                <input
                  type="text"
                  placeholder="Link to bank transfer receipt / screenshot"
                  value={payForm.proof_url}
                  onChange={(e) => setPayForm({ ...payForm, proof_url: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayModal(false)}
                  className="px-4 py-2 rounded-xl border border-border font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paySubmitting}
                  className="px-5 py-2 rounded-xl bg-primary text-white font-black disabled:opacity-50"
                >
                  {paySubmitting ? "Submitting..." : "Submit Token Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
