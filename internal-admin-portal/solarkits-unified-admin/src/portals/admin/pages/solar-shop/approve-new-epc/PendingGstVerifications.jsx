import React, { useState, useEffect, useCallback } from "react";
import { useDispatch } from "react-redux";
import axios from "axios";
import {
  FaShieldAlt,
  FaCheckCircle,
  FaTimesCircle,
  FaSpinner,
  FaShoppingCart,
  FaUserPlus,
  FaMapMarkedAlt,
  FaSyncAlt,
  FaExclamationTriangle,
  FaWarehouse,
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const CONTEXT_BADGE = {
  checkout: {
    label: "Checkout Waiting (Urgent)",
    icon: FaShoppingCart,
    cls: "bg-red-100 text-red-800 border-red-300",
  },
  signup: {
    label: "Signup Verification",
    icon: FaUserPlus,
    cls: "bg-blue-100 text-blue-800 border-blue-300",
  },
  multi_state_profile: {
    label: "Multi-State Expansion",
    icon: FaMapMarkedAlt,
    cls: "bg-indigo-100 text-indigo-800 border-indigo-300",
  },
  multi_state_warehouse: {
    label: "Multi-State Warehouse",
    icon: FaWarehouse,
    cls: "bg-amber-100 text-amber-800 border-amber-300",
  },
};

export default function PendingGstVerifications({
  moduleUniqueId = "ADM_APPROVE_EPC",
  onSummaryChange,
}) {
  const dispatch = useDispatch();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total_pending: 0,
    checkout_urgent_count: 0,
    signup_count: 0,
    multi_state_count: 0,
    multi_state_warehouse_count: 0,
  });
  const [contextFilter, setContextFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [processingKey, setProcessingKey] = useState(null);

  const fetchPending = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axios.get(
        `${API_URL}/solarshop/india/epcs/gst-verifications?unique_id=${moduleUniqueId}&req_for=view&context=${contextFilter}`,
        { headers: { ...authHeaderObj() } }
      );
      if (res.data?.status === "success") {
        setItems(res.data.data || []);
        const sum = res.data.summary || {
          total_pending: 0,
          checkout_urgent_count: 0,
          signup_count: 0,
          multi_state_count: 0,
          multi_state_warehouse_count: 0,
        };
        setSummary(sum);
        if (onSummaryChange) onSummaryChange(sum);
      }
    } catch (err) {
      if (!silent) {
        dispatch(
          setAlert({
            type: "error",
            message:
              err.response?.data?.message ||
              "Failed to load pending GST verifications.",
          })
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [moduleUniqueId, contextFilter, dispatch, onSummaryChange]);

  useEffect(() => {
    fetchPending(false);
  }, [fetchPending]);

  useSmartAutoRefresh(["epcs", "kyc", "warehouses", "accounts"], () => {
    fetchPending(true);
  });

  const handleAction = async (item, action) => {
    const key = `${item.target_type}_${item.target_id}`;
    setProcessingKey(key);
    try {
      const res = await axios.post(
        `${API_URL}/solarshop/india/epcs/gst-verifications/action?unique_id=${moduleUniqueId}&req_for=edit`,
        {
          target_type: item.target_type,
          target_id: item.target_id,
          action,
        },
        { headers: { ...authHeaderObj() } }
      );
      if (res.data?.status === "success") {
        dispatch(
          setAlert({
            type: action === "approve" ? "success" : "info",
            message: res.data.message || `GSTIN ${action}d successfully.`,
          })
        );
        fetchPending(true);
        window.dispatchEvent(new Event("sidebar-counts-refresh"));
      }
    } catch (err) {
      dispatch(
        setAlert({
          type: "error",
          message:
            err.response?.data?.message || `Failed to ${action} GSTIN.`,
        })
      );
    } finally {
      setProcessingKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Urgent Checkout Banner */}
      {summary.checkout_urgent_count > 0 && (
        <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <FaExclamationTriangle className="text-red-600 text-xl mt-0.5 shrink-0 animate-pulse" />
            <div>
              <h3 className="text-sm font-black text-red-900">
                {summary.checkout_urgent_count} EPC
                {summary.checkout_urgent_count > 1 ? "s are" : " is"} waiting at
                Checkout!
              </h3>
              <p className="text-xs text-red-700 mt-0.5">
                These EPCs submitted their GSTIN during store checkout. Verify
                them first so their orders can proceed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setContextFilter("checkout")}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
          >
            Show Checkout Pending ({summary.checkout_urgent_count})
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-surface rounded-2xl border border-border p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "all", label: `All Pending (${summary.total_pending})` },
            {
              id: "checkout",
              label: `Checkout Urgent (${summary.checkout_urgent_count})`,
            },
            { id: "signup", label: `Signup (${summary.signup_count})` },
            {
              id: "multi_state_profile",
              label: `Multi-State (${summary.multi_state_count})`,
            },
            {
              id: "multi_state_warehouse",
              label: `Warehouses (${summary.multi_state_warehouse_count || 0})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setContextFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                contextFilter === tab.id
                  ? tab.id === "checkout"
                    ? "bg-red-600 text-white border-red-600"
                    : "bg-primary text-white border-primary"
                  : "bg-surface-hover text-text-secondary border-border hover:text-text-primary"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => fetchPending(false)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:text-primary cursor-pointer"
        >
          <FaSyncAlt className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Table */}
      <div className="bg-surface rounded-2xl border border-border overflow-hidden shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center py-16 gap-2 text-primary font-bold text-sm">
            <FaSpinner className="animate-spin" /> Loading GST verifications...
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-14 text-text-muted">
            <FaShieldAlt className="mx-auto text-4xl opacity-30 mb-3" />
            <p className="text-sm font-bold text-text-primary">
              No pending GST verifications
            </p>
            <p className="text-xs mt-1">
              All submitted GSTINs from Signup, Checkout, and Multi-State
              onboarding are up to date.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-surface-hover border-b border-border text-xs uppercase text-text-muted">
                  <th className="py-3 px-4">Request Type</th>
                  <th className="py-3 px-4">EPC / Company</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4">GSTIN Submitted</th>
                  <th className="py-3 px-4">Submitted At</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => {
                  const ctxMeta =
                    CONTEXT_BADGE[item.context] || CONTEXT_BADGE.signup;
                  const CtxIcon = ctxMeta.icon;
                  const key = `${item.target_type}_${item.target_id}`;
                  const isBusy = processingKey === key;

                  return (
                    <tr
                      key={key}
                      className={`hover:bg-primary/5 transition-colors ${
                        item.is_checkout_urgent
                          ? "bg-red-50/50 border-l-4 border-l-red-500"
                          : ""
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${ctxMeta.cls}`}
                          >
                            <CtxIcon className="text-[11px]" />
                            {ctxMeta.label}
                          </span>
                          {(item.is_multi_state_epc || item.target_type === "warehouse_gst") && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-purple-100 text-purple-800 border border-purple-200">
                              {item.is_multi_state_epc ? "Multi-State EPC" : "Warehouse GST"}
                              {item.primary_state_name && item.primary_state_name !== item.state_name
                                ? ` • 1st: ${item.primary_state_name} → ${item.state_name}`
                                : ""}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-text-primary">
                          {item.epc_name}
                        </div>
                        {item.warehouse_name && (
                          <div className="text-xs font-semibold text-amber-700">
                            Warehouse: {item.warehouse_name}
                            {item.district_name ? ` (${item.district_name})` : ""}
                          </div>
                        )}
                        {item.legal_name && (
                          <div className="text-xs text-text-secondary">
                            Legal: {item.legal_name}
                          </div>
                        )}
                        <div className="text-xs text-text-muted">
                          {item.email} {item.whatsapp ? `• ${item.whatsapp}` : ""}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-text-primary">
                        {item.state_name}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-200">
                          {item.gst_number}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary">
                        {item.created_at
                          ? new Date(item.created_at).toLocaleString()
                          : "—"}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item, "approve")}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <FaSpinner className="animate-spin" />
                            ) : (
                              <FaCheckCircle />
                            )}
                            Verify & Approve
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item, "reject")}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            <FaTimesCircle />
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
