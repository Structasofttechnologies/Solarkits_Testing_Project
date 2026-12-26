import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";
import {
  FiFileText,
  FiRefreshCw,
  FiSearch,
  FiCheckCircle,
  FiXCircle,
  FiLock,
  FiClock,
  FiCreditCard,
  FiSliders,
  FiExternalLink,
  FiEye,
  FiX,
} from "react-icons/fi";

const rawApiUrl = (
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/admin-api"
).replace(/\/+$/, "");
const API_BASE = rawApiUrl.replace(/\/admin-api$|\/api$/, "");

const LOCKED_STATUSES = [
  "TOKEN_PENDING",
  "QUOTE_SHARED",
  "QUOTE_ACCEPTED",
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_VERIFICATION",
  "TOKEN_RECEIVED",
  "PO_INITIATED",
];

const PAYMENT_LOCKED_STATUSES = [
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_VERIFICATION",
  "TOKEN_RECEIVED",
  "PO_INITIATED",
];

const TOKEN_TAB_AUTO_STATUSES = [
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_VERIFICATION",
  "TOKEN_RECEIVED",
  "PO_INITIATED",
];

const CHANNELS = [
  { key: "epc_store", label: "EPC Store Direct" },
  { key: "bde_portal", label: "BDE Generated Quotes" },
  { key: "franchisee_portal", label: "Franchisee Generated Quotes" },
];

const STATUS_BADGE = {
  REQUESTED: "bg-blue-100 text-blue-800 border border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60",
  UNDER_DISCUSSION: "bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60",
  TOKEN_PENDING: "bg-orange-100 text-orange-800 border border-orange-200 dark:bg-orange-900/30 dark:text-orange-300 dark:border-orange-800/60",
  QUOTE_SHARED: "bg-indigo-100 text-indigo-800 border border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800/60",
  QUOTE_ACCEPTED: "bg-cyan-100 text-cyan-800 border border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-300 dark:border-cyan-800/60",
  PAYMENT_SUBMITTED: "bg-purple-100 text-purple-800 border border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/60",
  PAYMENT_UNDER_VERIFICATION: "bg-purple-100 text-purple-800 border border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/60",
  TOKEN_RECEIVED: "bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60",
  PO_INITIATED: "bg-green-100 text-green-800 border border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-800/60",
  REJECTED: "bg-red-100 text-red-800 border border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60",
  EXPIRED: "bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

const fmtInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const inputCls =
  "w-full px-3 py-2 rounded-xl border border-border bg-bg text-text-primary placeholder:text-text-muted text-xs focus:outline-none focus:ring-2 focus:ring-orange-500/25 focus:border-orange-500 disabled:opacity-60 disabled:cursor-not-allowed";

export default function EpcPoQuoteRequests() {
  const [activeChannel, setActiveChannel] = useState("epc_store");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [channelCounts, setChannelCounts] = useState({ epc_store: 0, bde_portal: 0, franchisee_portal: 0 });
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const [selected, setSelected] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [modalTab, setModalTab] = useState("configure");
  const [saving, setSaving] = useState(false);

  // Inline modal prompt state (replaces window.prompt for mobile & dark-mode UX)
  const [promptDialog, setPromptDialog] = useState(null);
  // { type: 'reject_quote' | 'extend_validity' | 'reject_tx', value: string, txId?: string }

  const [form, setForm] = useState({
    approved_quantity: "",
    special_po_kit_price: "",
    price_lock_validity_days: 90,
    gst_rate: 5,
    other_charges: 0,
    token_required: true,
    token_calculation_type: "PERCENTAGE",
    token_percentage: 10,
    token_amount: "",
    token_due_date: "",
    token_adjustment: "PRO_RATA",
    reminder_enabled: true,
    admin_notes: "",
  });

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchList = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/admin-api/quote-settings/po-quotes`, {
        headers: authHeaderObj(),
        params: {
          source_channel: activeChannel,
          status: statusFilter,
          search: search.trim() || undefined,
          limit: 50,
        },
      });
      const data = res.data?.data || {};
      setItems(data.items || []);
      if (data.channel_counts) setChannelCounts(data.channel_counts);
    } catch (err) {
      if (!silent) {
        showToast("error", err.response?.data?.message || "Failed to load PO quote requests");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [activeChannel, statusFilter, search]);

  useEffect(() => {
    fetchList(false);
  }, [activeChannel, statusFilter]);

  useSmartAutoRefresh(["quotes", "orders", "accounts", "notifications"], () => {
    fetchList(true);
  });

  const openManage = async (row, initialTab = null) => {
    setDetailLoading(true);
    const autoTokenTab = TOKEN_TAB_AUTO_STATUSES.includes(row.status);
    setModalTab(initialTab || (autoTokenTab ? "token_payments" : "configure"));
    setSelected(row);
    try {
      const res = await axios.get(`${API_BASE}/admin-api/quote-settings/po-quotes/${row._id}`, {
        headers: authHeaderObj(),
      });
      const full = res.data?.data || row;
      setSelected(full);
      if (TOKEN_TAB_AUTO_STATUSES.includes(full.status)) {
        setModalTab("token_payments");
      }
      setForm({
        approved_quantity: full.commercial?.approved_quantity || full.expected_quantity || "",
        special_po_kit_price: full.commercial?.special_po_kit_price_paise
          ? String(full.commercial.special_po_kit_price_paise / 100)
          : "",
        price_lock_validity_days: full.commercial?.price_lock_validity_days || 90,
        gst_rate: full.commercial?.gst_rate ?? 5,
        other_charges: full.commercial?.other_charges_paise ? full.commercial.other_charges_paise / 100 : 0,
        token_required: full.token_settings?.token_required !== false,
        token_calculation_type: full.token_settings?.token_calculation_type || "PERCENTAGE",
        token_percentage:
          full.token_settings?.token_percentage > 0
            ? full.token_settings.token_percentage
            : (full.token_settings?.token_required === false ? 0 : 10),
        token_amount: full.token_settings?.token_amount_paise ? String(full.token_settings.token_amount_paise / 100) : "",
        token_due_date: full.token_settings?.token_due_date
          ? new Date(full.token_settings.token_due_date).toISOString().slice(0, 10)
          : "",
        token_adjustment: full.token_settings?.token_adjustment || "PRO_RATA",
        reminder_enabled: full.token_settings?.reminder_enabled !== false,
        admin_notes: full.commercial?.admin_notes || "",
      });
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to load quote details");
    } finally {
      setDetailLoading(false);
    }
  };

  const calcPreview = (() => {
    const qty = Number(form.approved_quantity || 0);
    const unitPrice = Number(form.special_po_kit_price || 0);
    const gstRate = Number(form.gst_rate || 0);
    const otherCharges = Number(form.other_charges || 0);
    const subtotalInr = Math.max(0, qty * unitPrice);
    const gstAmountInr = Math.round((subtotalInr * gstRate) / 100);
    const totalQuoteInr = subtotalInr + gstAmountInr + Math.max(0, otherCharges);
    const tokenInr = !form.token_required
      ? 0
      : form.token_calculation_type === "FIXED"
      ? Math.max(0, Number(form.token_amount || 0))
      : Math.round((totalQuoteInr * Number(form.token_percentage || 0)) / 100);
    const balanceInr = Math.max(0, totalQuoteInr - tokenInr);
    return { subtotalInr, gstAmountInr, totalQuoteInr, tokenInr, balanceInr };
  })();

  const handleConfigure = async (shareNow) => {
    if (!selected) return;
    if (form.token_required) {
      if (form.token_calculation_type === "PERCENTAGE") {
        const pct = Number(form.token_percentage || 0);
        if (Number.isNaN(pct) || pct <= 0 || pct > 100) {
          showToast("error", "Token percentage must be between 1 and 100 when Token Required is enabled");
          return;
        }
      } else {
        const amt = Number(form.token_amount || 0);
        if (Number.isNaN(amt) || amt <= 0 || amt > calcPreview.totalQuoteInr) {
          showToast("error", "Fixed token amount must be greater than ₹0 and within Total Quote Value");
          return;
        }
      }
    }
    setSaving(true);
    try {
      await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selected._id}/configure`,
        {
          approved_quantity: Number(form.approved_quantity),
          special_po_kit_price: Number(form.special_po_kit_price),
          price_lock_validity_days: Number(form.price_lock_validity_days || 90),
          gst_rate: Number(form.gst_rate || 0),
          other_charges: Number(form.other_charges || 0),
          token_required: form.token_required,
          token_calculation_type: form.token_calculation_type,
          token_percentage: Number(form.token_percentage || 0),
          token_amount: Number(form.token_amount || 0),
          token_due_date: form.token_due_date || undefined,
          token_adjustment: form.token_adjustment,
          reminder_enabled: form.reminder_enabled,
          admin_notes: form.admin_notes,
          share_now: shareNow,
        },
        { headers: authHeaderObj() }
      );
      showToast("success", shareNow ? "Quote configured and shared!" : "Quote draft saved");
      await openManage(selected);
      fetchList(true);
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to save quote");
    } finally {
      setSaving(false);
    }
  };

  const executeStatusUpdate = async (status, reason) => {
    if (!selected) return;
    setSaving(true);
    try {
      await axios.put(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selected._id}/status`,
        { status, reason: reason?.trim() || undefined },
        { headers: authHeaderObj() }
      );
      showToast("success", `Status updated to ${status}`);
      await openManage(selected);
      fetchList(true);
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to update status");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusUpdate = (status) => {
    if (!selected) return;
    if (status === "REJECTED") {
      setPromptDialog({ type: "reject_quote", value: "" });
      return;
    }
    executeStatusUpdate(status);
  };

  const executeExtendValidity = async (days) => {
    if (!selected) return;
    const numDays = Number(days);
    if (!numDays || Number.isNaN(numDays) || numDays <= 0) {
      showToast("error", "Please enter a valid number of days greater than 0");
      return;
    }
    setSaving(true);
    try {
      await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selected._id}/extend-validity`,
        { additional_days: numDays },
        { headers: authHeaderObj() }
      );
      showToast("success", `Validity extended by ${numDays} days`);
      await openManage(selected);
      fetchList(true);
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to extend validity");
    } finally {
      setSaving(false);
    }
  };

  const executeVerifyTx = async (txId, decision, notes) => {
    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/transactions/${txId}/verify`,
        { decision, notes },
        { headers: authHeaderObj() }
      );
      showToast("success", res.data?.message || "Token payment processed");
      await openManage(selected);
      fetchList(true);
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to verify token payment");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyTx = (txId, decision) => {
    if (decision === "REJECTED") {
      setPromptDialog({ type: "reject_tx", txId, value: "" });
      return;
    }
    executeVerifyTx(txId, decision, "Verified by Admin");
  };

  const handlePromptConfirm = async (e) => {
    e.preventDefault();
    if (!promptDialog) return;
    const current = promptDialog;
    setPromptDialog(null);
    if (current.type === "reject_quote") {
      await executeStatusUpdate("REJECTED", current.value);
    } else if (current.type === "extend_validity") {
      await executeExtendValidity(current.value);
    } else if (current.type === "reject_tx") {
      await executeVerifyTx(current.txId, "REJECTED", current.value.trim() || "Rejected by Admin");
    }
  };

  const isLocked = selected && LOCKED_STATUSES.includes(selected.status);
  const isPaymentLocked = selected && PAYMENT_LOCKED_STATUSES.includes(selected.status);

  return (
    <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 text-text-primary">
      {toast && (
        <div
          className={`fixed bottom-4 sm:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-[120] px-4 py-3 rounded-xl shadow-lg text-sm font-bold text-white ${
            toast.type === "error" ? "bg-red-600" : "bg-emerald-600"
          }`}
        >
          {toast.message}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-black text-text-primary flex items-center gap-2">
            <FiFileText className="text-orange-500 shrink-0" />
            <span>EPC PO Quote Requests</span>
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            Review bulk PO quote requests from EPC Store, BDEs, and Franchisees; configure 90-day price locks &amp; verify token payments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchList(false)}
          disabled={loading}
          className="self-start sm:self-auto shrink-0 px-3.5 py-2 rounded-xl border border-border bg-surface text-xs font-bold text-text-primary hover:bg-surface-hover flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <FiRefreshCw className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {/* 3 Channel Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {CHANNELS.map((ch) => {
          const rawVal = channelCounts[ch.key];
          const countVal = typeof rawVal === "object" && rawVal !== null ? (rawVal.pending ?? rawVal.total ?? 0) : (Number(rawVal) || 0);
          return (
            <button
              key={ch.key}
              type="button"
              onClick={() => setActiveChannel(ch.key)}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeChannel === ch.key
                  ? "bg-orange-600 text-white shadow-sm"
                  : "bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
            >
              <span>{ch.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  activeChannel === ch.key
                    ? "bg-white/20 text-white"
                    : "bg-bg border border-border text-text-primary"
                }`}
              >
                {countVal}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row flex-wrap sm:items-center gap-2.5 sm:gap-3">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[240px] sm:max-w-md">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchList(false)}
            placeholder="Search Request ID, EPC, Email, Kit..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-border text-xs bg-surface text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-orange-500/25 focus:border-orange-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-border text-xs font-semibold bg-surface text-text-primary focus:outline-none focus:ring-2 focus:ring-orange-500/25 focus:border-orange-500"
        >
          <option value="all">All Statuses</option>
          <option value="REQUESTED">Requested</option>
          <option value="UNDER_DISCUSSION">Under Discussion</option>
          <option value="TOKEN_PENDING">Token Pending</option>
          <option value="PAYMENT_UNDER_VERIFICATION">Payment Under Verification</option>
          <option value="PO_INITIATED">PO Initiated</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <button
          type="button"
          onClick={() => fetchList(false)}
          className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer shrink-0"
        >
          Search
        </button>
      </div>

      {/* Table */}
      <div className="bg-surface rounded-2xl border border-border overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-bg border-b border-border text-[11px] uppercase text-text-muted">
              <tr>
                <th className="px-4 py-3">Request ID</th>
                <th className="px-4 py-3">EPC / Company</th>
                <th className="px-4 py-3">Kit &amp; Qty</th>
                <th className="px-4 py-3">Quote Value</th>
                <th className="px-4 py-3">Token</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-text-muted">
                    {loading ? "Loading PO quote requests..." : "No PO quote requests found for this channel."}
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row._id} className="hover:bg-surface-hover/60 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-text-primary whitespace-nowrap">
                      {row.request_id}
                      {row.is_cross_state_delivery && (
                        <div className="mt-1">
                          <span className="inline-block px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-500 text-white">
                            Cross-State PO
                          </span>
                        </div>
                      )}
                      {row.converted_po_number && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                          PO: {row.converted_po_number}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-text-primary">{row.company_name || row.epc_id?.name || "—"}</div>
                      <div className="text-[11px] text-text-secondary break-all">{row.email || row.epc_id?.email || "—"}</div>
                      <div className="text-[11px] text-text-muted">{row.mobile || row.epc_id?.whatsapp || ""}</div>
                      {(row.acted_by_type === "bde" || row.source_channel === "bde_portal") && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                          Submitted by BDE: {row.acted_by_name || row.bde_id?.name || row.bde_id?.full_name || "BDE"}
                        </span>
                      )}
                      {(row.delivery_location?.warehouse_name || row.delivery_location?.state_name) && (
                        <div className="text-[10px] text-text-secondary mt-0.5">
                          Target WH: <strong>{row.delivery_location?.warehouse_name || "Auto"}</strong> ({row.delivery_location?.state_name || row.project_location?.state_name || "—"})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-text-primary">{row.kit_name || "—"}</div>
                      <div className="text-[11px] text-text-secondary">
                        Qty: <strong className="text-text-primary">{row.commercial?.approved_quantity || row.expected_quantity}</strong>
                      </div>
                      {row.linked_trial_order_number ? (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
                          Trial Kit Ordered (#{row.linked_trial_order_number})
                        </span>
                      ) : row.wants_trial_kit ? (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60">
                          Trial Kit Requested
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-semibold text-text-primary whitespace-nowrap tabular-nums">
                      {row.commercial?.total_quote_value_paise ? fmtInr(row.commercial.total_quote_value_paise) : "Not Priced"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-text-primary whitespace-nowrap tabular-nums">
                      {row.token_settings?.token_amount_paise ? fmtInr(row.token_settings.token_amount_paise) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          STATUS_BADGE[row.status] || "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {row.status?.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openManage(row, "overview")}
                          className="px-2.5 py-1.5 rounded-lg border border-border bg-bg text-text-primary text-[11px] font-bold hover:bg-surface-hover inline-flex items-center gap-1 cursor-pointer"
                          title="View full EPC & Quote details"
                        >
                          <FiEye size={12} /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => openManage(row)}
                          className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-[11px] font-bold hover:bg-orange-700 cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manage Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-surface border border-border rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
            <div className="p-4 sm:px-6 sm:py-4 border-b border-border flex items-start sm:items-center justify-between gap-3 bg-bg">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-text-primary break-words">
                  Manage PO Quote: <span className="font-mono">{selected.request_id}</span>
                </h2>
                <div className="text-xs text-text-secondary flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span>{selected.company_name || "EPC"}</span>
                  <span>•</span>
                  <span>{selected.kit_name}</span>
                  <span>•</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      STATUS_BADGE[selected.status] || "bg-bg border border-border text-text-primary"
                    }`}
                  >
                    {selected.status?.replace(/_/g, " ")}
                  </span>
                  {selected.linked_trial_order_number ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
                      Trial Kit Ordered (#{selected.linked_trial_order_number})
                    </span>
                  ) : selected.wants_trial_kit ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60">
                      Trial Kit Requested
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover shrink-0 cursor-pointer"
                aria-label="Close modal"
              >
                <FiX size={18} />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="px-4 sm:px-6 pt-3 border-b border-border flex flex-nowrap overflow-x-auto gap-1 sm:gap-2 bg-surface">
              <button
                type="button"
                onClick={() => setModalTab("overview")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === "overview"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-text-secondary hover:text-text-primary"
                }`}
              >
                <FiEye /> Full Details (View)
              </button>
              <button
                type="button"
                onClick={() => setModalTab("configure")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === "configure"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-text-secondary hover:text-text-primary"
                }`}
              >
                <FiSliders /> Configure &amp; Share
              </button>
              <button
                type="button"
                onClick={() => setModalTab("token_payments")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === "token_payments"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-text-secondary hover:text-text-primary"
                }`}
              >
                <FiCreditCard /> Token Payments ({selected.transactions?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setModalTab("audit")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === "audit"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-text-secondary hover:text-text-primary"
                }`}
              >
                <FiClock /> Audit Log ({selected.audit_logs?.length || 0})
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {detailLoading ? (
                <p className="text-xs text-text-secondary">Loading details...</p>
              ) : modalTab === "overview" ? (
                <div className="space-y-4 text-xs">
                  {/* 1. EPC Submitted Details */}
                  <div className="p-3.5 sm:p-4 rounded-xl border border-border bg-bg space-y-3">
                    <h3 className="font-black uppercase tracking-wider text-[10px] text-text-muted">
                      EPC Submitted Request Details
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      <div><span className="text-text-muted block">Company</span><strong className="text-text-primary">{selected.company_name || selected.epc_id?.name || "—"}</strong></div>
                      <div><span className="text-text-muted block">Contact Person</span><strong className="text-text-primary">{selected.contact_person || "—"}</strong></div>
                      <div><span className="text-text-muted block">Mobile / Email</span><strong className="text-text-primary break-all">{selected.mobile || selected.epc_id?.whatsapp || "—"} / {selected.email || selected.epc_id?.email || "—"}</strong></div>
                      <div><span className="text-text-muted block">GSTIN</span><strong className="font-mono text-text-primary">{selected.gstin || selected.epc_id?.gstin || "—"}</strong></div>
                      <div><span className="text-text-muted block">Kit &amp; Capacity</span><strong className="text-text-primary">{selected.kit_name || "—"} {selected.kit_kw ? `(${selected.kit_kw} kW)` : ""}</strong></div>
                      <div><span className="text-text-muted block">Requested Qty</span><strong className="text-text-primary">{selected.expected_quantity || 0} Kits</strong></div>
                      <div><span className="text-text-muted block">Project / Tender Name</span><strong className="text-text-primary">{selected.project_name || "—"}</strong></div>
                      <div><span className="text-text-muted block">Tender Ref. No.</span><strong className="text-text-primary">{selected.tender_reference || "—"}</strong></div>
                      <div><span className="text-text-muted block">Delivery Timeline</span><strong className="text-text-primary">{selected.required_delivery_timeline || "—"}</strong></div>
                      <div>
                        <span className="text-text-muted block">Project Location</span>
                        <strong className="text-text-primary">
                          {[selected.project_location?.district_name, selected.project_location?.state_name, selected.project_location?.pincode].filter(Boolean).join(", ") || "—"}
                        </strong>
                      </div>
                      {/* Plan B v2: Side-by-Side EPC Profile GST State vs Requested Delivery Warehouse */}
                      <div className={`sm:col-span-2 md:col-span-3 p-3 rounded-xl border ${selected.is_cross_state_delivery ? "bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700" : "bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800"}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <span className="font-black text-[10px] uppercase tracking-wider text-text-primary">
                            Plan B v2: GST State vs Requested Delivery Warehouse Comparison
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {selected.is_cross_state_delivery ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-600 text-white">
                                Cross-State Delivery
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-600 text-white">
                                Intra-State Match
                              </span>
                            )}
                            {selected.delivery_lock?.is_locked && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-white">
                                Locked Permanently
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="p-2.5 rounded-lg bg-surface border border-border">
                            <span className="text-[10px] uppercase font-bold text-text-muted block">
                              (a) EPC Profile Registered GST State
                            </span>
                            <strong className="text-text-primary block mt-0.5">
                              {selected.epc_profile_gst_state_snapshot?.primary_state_name || selected.epc_id?.state_name || "—"}
                            </strong>
                            <span className="text-[11px] font-mono text-text-secondary">
                              GSTIN: {selected.epc_profile_gst_state_snapshot?.primary_gstin || selected.gstin || selected.epc_id?.gstin || "—"}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-lg bg-surface border border-border">
                            <span className="text-[10px] uppercase font-bold text-text-muted block">
                              (b) Requested Delivery Warehouse &amp; State
                            </span>
                            <strong className="text-text-primary block mt-0.5">
                              {selected.delivery_location?.warehouse_name || "Auto-Resolved State Hub"}
                              {selected.delivery_location?.warehouse_code ? ` (${selected.delivery_location.warehouse_code})` : ""}
                            </strong>
                            <span className="text-[11px] text-text-secondary block">
                              {[
                                selected.delivery_location?.district_name || selected.project_location?.district_name,
                                selected.delivery_location?.state_name || selected.project_location?.state_name,
                                selected.delivery_location?.pincode || selected.project_location?.pincode,
                              ].filter(Boolean).join(", ") || "—"}
                            </span>
                            {selected.delivery_location?.address && (
                              <span className="text-[10px] text-text-muted block mt-0.5">
                                {selected.delivery_location.address} ({selected.delivery_location.site_type || "project_site"})
                              </span>
                            )}
                            {(selected.delivery_location?.delivery_instructions || selected.delivery_location?.map_link || selected.delivery_location?.supporting_doc_url) && (
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px]">
                                {selected.delivery_location.delivery_instructions && (
                                  <span className="text-text-secondary">Note: {selected.delivery_location.delivery_instructions}</span>
                                )}
                                {selected.delivery_location.map_link && (
                                  <a href={selected.delivery_location.map_link} target="_blank" rel="noreferrer" className="text-blue-600 underline font-bold">
                                    Map Link
                                  </a>
                                )}
                                {selected.delivery_location.supporting_doc_url && (
                                  <a href={selected.delivery_location.supporting_doc_url} target="_blank" rel="noreferrer" className="text-blue-600 underline font-bold">
                                    Supporting Doc
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      <div>
                        <span className="text-text-muted block">Submitted On</span>
                        <strong className="text-text-primary">{selected.created_at ? new Date(selected.created_at).toLocaleString("en-IN") : "—"}</strong>
                      </div>
                      <div>
                        <span className="text-text-muted block">Source / Trial Kit</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-text-primary">{selected.source_channel || "epc_store"}</strong>
                          {selected.linked_trial_order_number ? (
                            <a
                              href="/admin-panel/trial-kits/orders"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60 transition"
                            >
                              Trial #{selected.linked_trial_order_number} <FiExternalLink size={10} />
                            </a>
                          ) : (
                            <strong className="text-text-secondary">
                              • {selected.wants_trial_kit ? "Trial Requested" : "No Trial"}
                            </strong>
                          )}
                        </div>
                      </div>
                      {selected.additional_requirements && (
                        <div className="sm:col-span-2 md:col-span-3">
                          <span className="text-text-muted block">Additional Requirements</span>
                          <p className="text-text-secondary mt-0.5">{selected.additional_requirements}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. Admin Shared Commercial Quote */}
                  <div className="p-3.5 sm:p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-3">
                    <h3 className="font-black uppercase tracking-wider text-[10px] text-amber-800 dark:text-amber-300">
                      Admin Commercial Quote Sent to EPC
                    </h3>
                    {selected.commercial?.total_quote_value_paise > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-text-primary">
                        <div><span className="text-text-secondary block">Approved Qty</span><strong>{selected.commercial.approved_quantity || selected.expected_quantity} Kits</strong></div>
                        <div><span className="text-text-secondary block">Special Rate / Kit</span><strong className="tabular-nums">{fmtInr(selected.commercial.special_po_kit_price_paise)}</strong></div>
                        <div><span className="text-text-secondary block">Subtotal</span><strong className="tabular-nums">{fmtInr(selected.commercial.subtotal_paise)}</strong></div>
                        <div><span className="text-text-secondary block">GST ({selected.commercial.gst_rate ?? 0}%)</span><strong className="tabular-nums">{fmtInr(selected.commercial.gst_amount_paise)}</strong></div>
                        <div><span className="text-text-secondary block">Other Charges</span><strong className="tabular-nums">{fmtInr(selected.commercial.other_charges_paise)}</strong></div>
                        <div><span className="text-text-secondary block">Total Quote Value</span><strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">{fmtInr(selected.commercial.total_quote_value_paise)}</strong></div>
                        <div><span className="text-text-secondary block">Price Lock Validity</span><strong>{selected.commercial.price_lock_validity_days || 90} Days</strong></div>
                        <div><span className="text-text-secondary block">Valid Until</span><strong>{selected.commercial.quote_valid_until ? new Date(selected.commercial.quote_valid_until).toLocaleDateString("en-IN") : "—"}</strong></div>
                        <div>
                          <span className="text-text-secondary block">Token Requirement</span>
                          <strong className="text-amber-700 dark:text-amber-400 tabular-nums">
                            {selected.token_settings?.token_required === false
                              ? "Not Required"
                              : `${fmtInr(selected.token_settings?.token_amount_paise)}${selected.token_settings?.token_percentage ? ` (${selected.token_settings.token_percentage}%)` : ""}`}
                          </strong>
                        </div>
                        <div><span className="text-text-secondary block">Balance After Token</span><strong className="tabular-nums">{fmtInr(selected.token_settings?.balance_amount_paise)}</strong></div>
                        <div><span className="text-text-secondary block">Settlement Mode</span><strong>{selected.token_settings?.token_adjustment || "PRO_RATA"}</strong></div>
                        <div><span className="text-text-secondary block">Accepted At</span><strong>{selected.accepted_at ? new Date(selected.accepted_at).toLocaleString("en-IN") : "Pending EPC Acceptance"}</strong></div>
                        {selected.commercial.admin_notes && (
                          <div className="sm:col-span-2 md:col-span-3">
                            <span className="text-text-secondary block">Admin Notes</span>
                            <p className="text-text-primary mt-0.5">{selected.commercial.admin_notes}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-text-secondary">Not priced / shared yet.</p>
                    )}
                  </div>

                  {/* 3. Token Payments Summary */}
                  <div className="p-3.5 sm:p-4 rounded-xl border border-border bg-bg/50 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-black uppercase tracking-wider text-[10px] text-text-muted">
                        Token Payment Submissions ({selected.transactions?.length || 0})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setModalTab("token_payments")}
                        className="text-[11px] font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                      >
                        Go to Token Verify Tab →
                      </button>
                    </div>
                    {!selected.transactions || selected.transactions.length === 0 ? (
                      <p className="text-text-secondary">No token payment submitted yet.</p>
                    ) : (
                      selected.transactions.map((tx) => (
                        <div key={tx._id} className="p-3 rounded-lg bg-surface border border-border flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold text-text-primary break-all">
                              UTR: <span className="font-mono">{tx.utr_number}</span> • <span className="tabular-nums">{fmtInr(tx.amount_paise)}</span>
                            </div>
                            <div className="text-text-secondary">
                              Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Status: <strong className="text-text-primary">{tx.verification_status}</strong>
                            </div>
                            {tx.remarks && <div className="text-text-secondary">Remarks: {tx.remarks}</div>}
                            {tx.proof_url && (
                              <a href={tx.proof_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-bold hover:underline">
                                View Payment Proof <FiExternalLink />
                              </a>
                            )}
                          </div>
                          {tx.verification_status === "PENDING" && (
                            <button
                              type="button"
                              onClick={() => setModalTab("token_payments")}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 cursor-pointer shrink-0"
                            >
                              Verify Token →
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : modalTab === "configure" ? (
                <>
                  {(selected.delivery_location?.state_name || selected.epc_profile_gst_state_snapshot?.primary_state_name || selected.is_cross_state_delivery) && (
                    <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${selected.is_cross_state_delivery ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700" : "bg-blue-50/60 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800"}`}>
                      <div className="space-y-0.5">
                        <div>
                          <strong>Requested Delivery:</strong>{" "}
                          {selected.delivery_location?.warehouse_name || "Assigned Hub"} —{" "}
                          <strong>{selected.delivery_location?.state_name || selected.project_location?.state_name || "—"}</strong>{" "}
                          {selected.delivery_location?.pincode ? `(PIN ${selected.delivery_location.pincode})` : ""}
                        </div>
                        <div className="text-[11px] text-text-secondary">
                          <strong>EPC Registered GST State:</strong>{" "}
                          {selected.epc_profile_gst_state_snapshot?.primary_state_name || selected.epc_id?.state_name || "—"}
                          {selected.acted_by_type === "bde" ? ` • Submitted by BDE: ${selected.acted_by_name || selected.bde_id?.name || "BDE"}` : ""}
                        </div>
                      </div>
                      {selected.is_cross_state_delivery && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-amber-600 text-white shrink-0">
                          Cross-State Delivery
                        </span>
                      )}
                    </div>
                  )}
                  {isLocked && (
                    <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
                      <FiLock className="mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" size={16} />
                      <div>
                        <p className="font-bold">
                          {isPaymentLocked ? "Quote & Payment Locked" : "Quote Approved & Shared"}
                        </p>
                        <p className="mt-0.5">
                          {isPaymentLocked ? (
                            <>
                              Token payment has already been submitted/verified ({selected.status}). Re-approval and edits are disabled. Use the{" "}
                              <button
                                type="button"
                                onClick={() => setModalTab("token_payments")}
                                className="underline font-bold cursor-pointer"
                              >
                                Token Payments
                              </button>{" "}
                              tab to verify or inspect payment.
                            </>
                          ) : (
                            <>
                              This PO Quote is already approved &amp; shared ({selected.status}) and awaiting EPC acceptance / token payment. Re-approval is disabled to prevent duplication; you can still Extend Validity or Reject if needed.
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 text-xs">
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Approved Quantity</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.approved_quantity}
                        onChange={(e) => setForm({ ...form, approved_quantity: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Special PO Kit Price (₹)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.special_po_kit_price}
                        onChange={(e) => setForm({ ...form, special_po_kit_price: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Price Lock Validity (Days)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.price_lock_validity_days}
                        onChange={(e) => setForm({ ...form, price_lock_validity_days: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">GST Rate (%)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.gst_rate}
                        onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Other Charges (₹)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.other_charges}
                        onChange={(e) => setForm({ ...form, other_charges: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Token Type</label>
                      <select
                        disabled={isLocked}
                        value={form.token_calculation_type}
                        onChange={(e) => setForm({ ...form, token_calculation_type: e.target.value })}
                        className={inputCls}
                      >
                        <option value="PERCENTAGE">Percentage (%)</option>
                        <option value="FIXED">Fixed Amount (₹)</option>
                      </select>
                    </div>
                    {form.token_calculation_type === "PERCENTAGE" ? (
                      <div>
                        <label className="font-bold text-text-secondary block mb-1">Token Percentage (%)</label>
                        <input
                          type="number"
                          disabled={isLocked}
                          value={form.token_percentage}
                          onChange={(e) => setForm({ ...form, token_percentage: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="font-bold text-text-secondary block mb-1">Fixed Token Amount (₹)</label>
                        <input
                          type="number"
                          disabled={isLocked}
                          value={form.token_amount}
                          onChange={(e) => setForm({ ...form, token_amount: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                    )}
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Token Due Date</label>
                      <input
                        type="date"
                        disabled={isLocked}
                        value={form.token_due_date}
                        onChange={(e) => setForm({ ...form, token_due_date: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="font-bold text-text-secondary block mb-1">Token Adjustment</label>
                      <select
                        disabled={isLocked}
                        value={form.token_adjustment}
                        onChange={(e) => setForm({ ...form, token_adjustment: e.target.value })}
                        className={inputCls}
                      >
                        <option value="PRO_RATA">Pro-Rata</option>
                        <option value="FINAL_ORDER">Final Order</option>
                        <option value="UPFRONT">Upfront</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-xl bg-bg border border-border grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-text-muted block">Subtotal</span>
                      <strong className="text-text-primary tabular-nums">₹{calcPreview.subtotalInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-text-muted block">GST ({form.gst_rate || 0}%)</span>
                      <strong className="text-text-primary tabular-nums">₹{calcPreview.gstAmountInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-text-muted block">Total Quote Value</span>
                      <strong className="text-text-primary tabular-nums">₹{calcPreview.totalQuoteInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-amber-700 dark:text-amber-400 block">Token Payable</span>
                      <strong className="text-amber-700 dark:text-amber-400 tabular-nums">₹{calcPreview.tokenInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 block">Balance After Token</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">₹{calcPreview.balanceInr.toLocaleString("en-IN")}</strong>
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-text-secondary text-xs block mb-1">Admin Notes / Commercial Terms</label>
                    <textarea
                      rows={3}
                      disabled={isLocked}
                      value={form.admin_notes}
                      onChange={(e) => setForm({ ...form, admin_notes: e.target.value })}
                      className={inputCls}
                    />
                  </div>

                  {!isPaymentLocked && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {!isLocked && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleConfigure(true)}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                          >
                            Approve &amp; Share PO Quote
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleConfigure(false)}
                            className="px-4 py-2 rounded-xl bg-slate-700 dark:bg-slate-600 text-white text-xs font-bold hover:bg-slate-800 dark:hover:bg-slate-500 cursor-pointer disabled:opacity-60"
                          >
                            Save Draft
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleStatusUpdate("UNDER_DISCUSSION")}
                            className="px-4 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer disabled:opacity-60"
                          >
                            Mark Under Discussion
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setPromptDialog({ type: "extend_validity", value: "15" })}
                        className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        Extend Validity
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleStatusUpdate("REJECTED")}
                        className="px-4 py-2 rounded-xl border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </>
              ) : modalTab === "token_payments" ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-bg border border-border flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-text-primary break-words">
                        {selected.company_name || selected.epc_id?.name || "—"} • GST: <span className="font-mono">{selected.gstin || selected.epc_id?.gstin || "—"}</span>
                      </div>
                      <div className="text-text-secondary">
                        {selected.kit_name || "—"} • Qty: <strong className="text-text-primary">{selected.commercial?.approved_quantity || selected.expected_quantity}</strong> • Quote Total: <strong className="text-text-primary tabular-nums">{fmtInr(selected.commercial?.total_quote_value_paise)}</strong> • Token Expected: <strong className="text-amber-700 dark:text-amber-400 tabular-nums">{fmtInr(selected.token_settings?.token_amount_paise)}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setModalTab("overview")}
                      className="px-3 py-1.5 rounded-lg border border-border bg-surface text-text-primary font-bold hover:bg-surface-hover inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <FiEye size={12} /> View Full Details
                    </button>
                  </div>
                  {selected.converted_po_number && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-300 font-bold">
                      PO Order Initiated: {selected.converted_po_number}
                    </div>
                  )}
                  {!selected.transactions || selected.transactions.length === 0 ? (
                    <p className="text-xs text-text-muted py-6 text-center">No token payment transactions submitted yet.</p>
                  ) : (
                    selected.transactions.map((tx) => (
                      <div key={tx._id} className="p-3.5 sm:p-4 rounded-xl border border-border bg-bg/50 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="font-bold text-text-primary break-all">
                            UTR: <span className="font-mono">{tx.utr_number}</span> • <span className="tabular-nums">{fmtInr(tx.amount_paise)}</span>
                          </div>
                          <div className="text-text-secondary">
                            Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Status:{" "}
                            <strong className="text-text-primary">{tx.verification_status}</strong>
                          </div>
                          {tx.proof_url && (
                            <a
                              href={tx.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                            >
                              View Payment Proof <FiExternalLink />
                            </a>
                          )}
                        </div>
                        {tx.verification_status === "PENDING" && (
                          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleVerifyTx(tx._id, "VERIFIED")}
                              className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <FiCheckCircle /> Verify &amp; Initiate PO
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleVerifyTx(tx._id, "REJECTED")}
                              className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <FiXCircle /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {(!selected.audit_logs || selected.audit_logs.length === 0) ? (
                    <p className="text-text-muted text-center py-6">No audit entries.</p>
                  ) : (
                    selected.audit_logs.map((log) => (
                      <div key={log._id} className="p-3 rounded-xl border border-border bg-bg/50 flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4">
                        <div className="min-w-0">
                          <span className="font-bold text-text-primary">{log.action}</span>
                          {log.to_status && <span className="ml-2 text-text-secondary">→ {log.to_status}</span>}
                          {log.note && <p className="text-text-secondary mt-0.5 break-words">{log.note}</p>}
                        </div>
                        <div className="text-[11px] text-text-muted sm:text-right shrink-0">
                          <div>{log.actor_name || log.actor_role}</div>
                          <div>{new Date(log.created_at).toLocaleString("en-IN")}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline Action Prompt Modal (replaces window.prompt) */}
      {promptDialog && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handlePromptConfirm}
            className="bg-surface border border-border rounded-2xl w-full max-w-md p-4 sm:p-5 space-y-4 shadow-2xl my-auto text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-text-primary">
                {promptDialog.type === "reject_quote"
                  ? "Reject PO Quote Request"
                  : promptDialog.type === "extend_validity"
                  ? "Extend Quote Validity"
                  : "Reject Token Payment"}
              </h3>
              <button
                type="button"
                onClick={() => setPromptDialog(null)}
                className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover cursor-pointer"
              >
                <FiX size={16} />
              </button>
            </div>

            {promptDialog.type === "extend_validity" ? (
              <div>
                <label className="font-bold text-text-secondary block mb-1">Additional Validity Days *</label>
                <input
                  type="number"
                  min={1}
                  required
                  autoFocus
                  value={promptDialog.value}
                  onChange={(e) => setPromptDialog({ ...promptDialog, value: e.target.value })}
                  className={inputCls}
                />
              </div>
            ) : (
              <div>
                <label className="font-bold text-text-secondary block mb-1">
                  {promptDialog.type === "reject_quote" ? "Rejection Reason (Optional)" : "Reason for Rejecting Token Payment *"}
                </label>
                <textarea
                  rows={3}
                  autoFocus
                  required={promptDialog.type === "reject_tx"}
                  placeholder={
                    promptDialog.type === "reject_quote"
                      ? "Explain why this request is rejected..."
                      : "e.g. UTR not found in bank statement..."
                  }
                  value={promptDialog.value}
                  onChange={(e) => setPromptDialog({ ...promptDialog, value: e.target.value })}
                  className={inputCls}
                />
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromptDialog(null)}
                className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer ${
                  promptDialog.type === "extend_validity"
                    ? "bg-orange-600 hover:bg-orange-700"
                    : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {promptDialog.type === "extend_validity" ? "Extend Validity" : "Confirm Reject"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
