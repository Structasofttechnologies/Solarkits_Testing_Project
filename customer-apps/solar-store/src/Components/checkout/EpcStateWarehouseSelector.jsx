import React, { useState, useEffect, useCallback } from "react";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { FiMapPin, FiShield, FiAlertTriangle, FiCheckCircle, FiSend } from "react-icons/fi";

export default function EpcStateWarehouseSelector({
  statesList = [],
  selectedStateId = "",
  onStateChange,
  cartItems = [],
  pricingSnapshot = {},
  approvalId = null,
  onValidationResult,
}) {
  const [warehouses, setWarehouses] = useState([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [loading, setLoading] = useState(false);
  const [validation, setValidation] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [approvalSubmitted, setApprovalSubmitted] = useState(null);
  const [approvalStatusInfo, setApprovalStatusInfo] = useState(null);

  useEffect(() => {
    if (!approvalId) {
      setApprovalStatusInfo(null);
      return;
    }
    axiosInstance
      .post(`/india/v1/shop/epc/cart-approvals/${approvalId}/revalidate`)
      .then((res) => {
        if (res.data?.success && res.data?.approval) {
          setApprovalStatusInfo({ valid: true, approval: res.data.approval });
          if (res.data.approval.state_id && String(res.data.approval.state_id) !== String(selectedStateId)) {
            onStateChange?.(String(res.data.approval.state_id));
          }
          if (res.data.approval.warehouse_id) {
            setSelectedWarehouseId(String(res.data.approval.warehouse_id));
          }
        }
      })
      .catch((err) => {
        setApprovalStatusInfo({
          valid: false,
          message: err.response?.data?.message || "Cart approval is invalid or expired.",
        });
        setErrorMsg(err.response?.data?.message || "Cart approval is invalid or expired.");
      });
  }, [approvalId]);

  const loadEligibleWarehouses = useCallback(() => {
    if (!selectedStateId) {
      setWarehouses([]);
      setSelectedWarehouseId("");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    axiosInstance
      .get(`/india/v1/shop/checkout/eligible-warehouses?state_id=${selectedStateId}`)
      .then((res) => {
        const list = res.data?.warehouses || [];
        setWarehouses(list);
        const def = list.find((w) => w.is_default) || list[0];
        setSelectedWarehouseId((prev) => (list.some((w) => w._id === prev) ? prev : (def ? def._id : "")));
      })
      .catch((err) => {
        setWarehouses([]);
        setSelectedWarehouseId("");
        setErrorMsg(err.response?.data?.message || "Failed to load eligible warehouses for this state.");
      })
      .finally(() => setLoading(false));
  }, [selectedStateId]);

  useEffect(() => {
    loadEligibleWarehouses();
  }, [loadEligibleWarehouses]);

  useSmartAutoRefresh(["warehouses", "epcs", "kyc", "accounts", "orders"], () => {
    loadEligibleWarehouses();
  });

  useEffect(() => {
    if (!selectedStateId || !selectedWarehouseId) {
      setValidation(null);
      onValidationResult?.(null);
      return;
    }
    axiosInstance
      .post("/india/v1/shop/checkout/validate-single-state", {
        delivery_state_id: selectedStateId,
        warehouse_id: selectedWarehouseId,
        cart_items: cartItems,
      })
      .then((res) => {
        setValidation(res.data);
        setErrorMsg("");
        onValidationResult?.(res.data);
      })
      .catch((err) => {
        setValidation(null);
        setErrorMsg(err.response?.data?.message || "Single-state checkout validation failed.");
        onValidationResult?.(null);
      });
  }, [selectedStateId, selectedWarehouseId, cartItems.length]);

  const handleSubmitApproval = async () => {
    if (!selectedStateId || !selectedWarehouseId) return;
    setSubmittingApproval(true);
    try {
      const res = await axiosInstance.post("/india/v1/shop/epc/cart-approvals", {
        state_id: selectedStateId,
        warehouse_id: selectedWarehouseId,
        cart_snapshot: cartItems,
        pricing_snapshot: pricingSnapshot,
      });
      setApprovalSubmitted(res.data?.approval || { status: "pending" });
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Failed to submit cart for EPC Admin approval.");
    } finally {
      setSubmittingApproval(false);
    }
  };

  return (
    <div className="bg-surface p-4 rounded-2xl border border-border space-y-3 mb-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-black text-text-primary flex items-center gap-2">
          <FiMapPin className="text-primary" /> State-Wise Warehouse Selection (Single-State Checkout)
        </h3>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold">
          1 State per Checkout
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-text-secondary mb-1">Delivery State *</label>
          <select
            value={selectedStateId}
            onChange={(e) => onStateChange?.(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-semibold"
          >
            <option value="">Select Delivery State</option>
            {statesList.map((s) => (
              <option key={s._id || s.id} value={s._id || s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-text-secondary mb-1">Eligible GST-Verified Warehouse *</label>
          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            disabled={loading || warehouses.length === 0}
            className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-semibold"
          >
            <option value="">{loading ? "Loading..." : warehouses.length ? "Select Warehouse" : "No verified warehouse in state"}</option>
            {warehouses.map((w) => (
              <option key={w._id} value={w._id}>
                {w.warehouse_name} ({w.city} - {w.pincode}) {w.gstin ? `• GST: ${w.gstin}` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {approvalStatusInfo?.valid && (
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
          <FiCheckCircle size={14} />
          <span>
            EPC Admin Approval Active — Valid until{" "}
            {approvalStatusInfo.approval?.expires_at
              ? new Date(approvalStatusInfo.approval.expires_at).toLocaleString()
              : "N/A"}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
          <FiAlertTriangle className="shrink-0 mt-0.5" size={14} />
          <span>{errorMsg}</span>
        </div>
      )}

      {validation?.success && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-semibold">
            <FiCheckCircle size={14} />
            <span>
              Verified Warehouse: <strong>{validation.snapshot?.warehouse_name}</strong> ({validation.snapshot?.state_name})
              {validation.snapshot?.gstin ? ` • GSTIN: ${validation.snapshot.gstin}` : ""}
            </span>
          </div>
          {validation.requires_epc_admin_approval && !approvalId && !approvalSubmitted && (
            <button
              type="button"
              disabled={submittingApproval}
              onClick={handleSubmitApproval}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
            >
              <FiSend size={12} /> {submittingApproval ? "Submitting..." : "Submit for EPC Admin Approval"}
            </button>
          )}
        </div>
      )}

      {approvalSubmitted && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold flex items-center gap-2">
          <FiShield size={14} /> Cart submitted to EPC Admin for approval. Once approved, you can complete payment from My Profile &rarr; Cart Approvals.
        </div>
      )}
    </div>
  );
}
