import React, { useState, useEffect } from "react";
import axiosInstance from "@/utils/axiosInstance";
import { useNavigate } from "react-router-dom";
import { FiCheckCircle, FiXCircle, FiClock, FiArrowRight } from "react-icons/fi";

export default function EpcCartApprovalsTab() {
  const [approvals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [remarksMap, setRemarksMap] = useState({});
  const [validityHours, setValidityHours] = useState(48);
  const navigate = useNavigate();

  const loadApprovals = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/epc/cart-approvals");
      if (res.data?.success) setApprovals(res.data.approvals || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadApprovals();
  }, []);

  const handleReview = async (id, decision) => {
    try {
      await axiosInstance.post(`/india/v1/shop/epc/cart-approvals/${id}/review`, {
        decision,
        remarks: remarksMap[id] || (decision === "approved" ? "Approved by EPC Admin" : "Rejected"),
        validity_hours: validityHours,
      });
      await loadApprovals();
    } catch (err) {
      alert(err.response?.data?.message || "Failed to review request");
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface p-5 rounded-2xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-text-primary">State-User Cart Approval Requests</h2>
          <p className="text-xs text-text-secondary">Review state-user carts, verify warehouse &amp; GST, and authorize payment within configurable validity.</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-text-secondary">Approval Validity (hrs):</span>
          <input
            type="number"
            min={1}
            max={720}
            value={validityHours}
            onChange={(e) => setValidityHours(Number(e.target.value) || 48)}
            className="w-20 px-2.5 py-1.5 rounded-xl border border-border bg-background text-xs font-bold"
          />
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-text-secondary">Loading approval requests...</div>
      ) : approvals.length === 0 ? (
        <div className="p-6 text-center text-xs text-text-secondary bg-surface rounded-2xl border border-border">
          No cart approval requests found.
        </div>
      ) : (
        <div className="space-y-3">
          {approvals.map((req) => (
            <div key={req._id} className="bg-surface p-4 rounded-2xl border border-border space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-text-primary">
                    {req.requested_by_name} &bull; {req.state_name} ({req.warehouse_name})
                  </h3>
                  <p className="text-xs text-text-secondary">
                    Items: {(req.cart_snapshot || []).length} &bull; Total: &#8377;{Number(req.pricing_snapshot?.grand_total || 0).toLocaleString("en-IN")} &bull; GSTIN: {req.gst_snapshot?.gstin || "N/A"}
                  </p>
                </div>
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                  req.status === "approved" ? "bg-emerald-100 text-emerald-700" :
                  req.status === "rejected" || req.status === "expired" ? "bg-red-100 text-red-700" :
                  "bg-amber-100 text-amber-700"
                }`}>
                  {req.status === "approved" ? <FiCheckCircle size={12} /> : req.status === "rejected" ? <FiXCircle size={12} /> : <FiClock size={12} />}
                  {req.status}
                </span>
              </div>

              {req.status === "pending" && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                  <input
                    placeholder="Approval / rejection remarks..."
                    value={remarksMap[req._id] || ""}
                    onChange={(e) => setRemarksMap({ ...remarksMap, [req._id]: e.target.value })}
                    className="flex-1 px-3 py-1.5 rounded-xl border border-border bg-background text-xs"
                  />
                  <button type="button" onClick={() => handleReview(req._id, "approved")} className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                    Approve for Payment
                  </button>
                  <button type="button" onClick={() => handleReview(req._id, "rejected")} className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer">
                    Reject
                  </button>
                </div>
              )}

              {req.status === "approved" && (
                <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                  <span className="text-text-secondary">
                    Valid until: {req.expires_at ? new Date(req.expires_at).toLocaleString() : "—"}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(`/checkout?approval_id=${req._id}`)}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                  >
                    Proceed to Payment <FiArrowRight size={12} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
