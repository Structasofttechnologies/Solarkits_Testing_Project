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
  REQUESTED: "bg-blue-100 text-blue-800",
  UNDER_DISCUSSION: "bg-amber-100 text-amber-800",
  TOKEN_PENDING: "bg-orange-100 text-orange-800",
  QUOTE_SHARED: "bg-indigo-100 text-indigo-800",
  QUOTE_ACCEPTED: "bg-cyan-100 text-cyan-800",
  PAYMENT_SUBMITTED: "bg-purple-100 text-purple-800",
  PAYMENT_UNDER_VERIFICATION: "bg-purple-100 text-purple-800",
  TOKEN_RECEIVED: "bg-emerald-100 text-emerald-800",
  PO_INITIATED: "bg-green-100 text-green-800",
  REJECTED: "bg-red-100 text-red-800",
  EXPIRED: "bg-slate-200 text-slate-700",
};

const fmtInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
      fetchList();
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to save quote");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusUpdate = async (status) => {
    if (!selected) return;
    const reason = status === "REJECTED" ? window.prompt("Enter rejection reason (optional):") : undefined;
    setSaving(true);
    try {
      await axios.put(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selected._id}/status`,
        { status, reason },
        { headers: authHeaderObj() }
      );
      showToast("success", `Status updated to ${status}`);
      await openManage(selected);
      fetchList();
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to update status");
    } finally {
      setSaving(false);
    }
  };

  const handleExtendValidity = async () => {
    if (!selected) return;
    const days = window.prompt("Extend validity by how many days?", "15");
    if (!days) return;
    setSaving(true);
    try {
      await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selected._id}/extend-validity`,
        { additional_days: Number(days) },
        { headers: authHeaderObj() }
      );
      showToast("success", `Validity extended by ${days} days`);
      await openManage(selected);
      fetchList();
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to extend validity");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyTx = async (txId, decision) => {
    const notes =
      decision === "REJECTED"
        ? window.prompt("Reason for rejecting token payment:")
        : "Verified by Admin";
    if (decision === "REJECTED" && notes === null) return;
    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/transactions/${txId}/verify`,
        { decision, notes },
        { headers: authHeaderObj() }
      );
      showToast("success", res.data?.message || "Token payment processed");
      await openManage(selected);
      fetchList();
    } catch (err) {
      showToast("error", err.response?.data?.message || "Failed to verify token payment");
    } finally {
      setSaving(false);
    }
  };

  const isLocked = selected && LOCKED_STATUSES.includes(selected.status);
  const isPaymentLocked = selected && PAYMENT_LOCKED_STATUSES.includes(selected.status);

  return (
    <div className="p-6 space-y-6">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[100] px-4 py-3 rounded-xl shadow-lg text-sm font-bold text-white ${
            toast.type === "error" ? "bg-red-600" : "bg-emerald-600"
          }`}
        >
          {toast.message}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiFileText className="text-orange-600" />
            EPC PO Quote Requests
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Review bulk PO quote requests from EPC Store, BDEs, and Franchisees; configure 90-day price locks & verify token payments.
          </p>
        </div>
        <button
          onClick={fetchList}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
        >
          <FiRefreshCw className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {/* 3 Channel Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {CHANNELS.map((ch) => {
          const rawVal = channelCounts[ch.key];
          const countVal = typeof rawVal === "object" && rawVal !== null ? (rawVal.pending ?? rawVal.total ?? 0) : (Number(rawVal) || 0);
          return (
            <button
              key={ch.key}
              onClick={() => setActiveChannel(ch.key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeChannel === ch.key
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <span>{ch.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  activeChannel === ch.key
                    ? "bg-orange-500 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {countVal}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchList()}
            placeholder="Search Request ID, EPC, Email, Kit..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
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
          onClick={fetchList}
          className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer"
        >
          Search
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Request ID</th>
                <th className="px-4 py-3">EPC / Company</th>
                <th className="px-4 py-3">Kit & Qty</th>
                <th className="px-4 py-3">Quote Value</th>
                <th className="px-4 py-3">Token</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    {loading ? "Loading PO quote requests..." : "No PO quote requests found for this channel."}
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">
                      {row.request_id}
                      {row.converted_po_number && (
                        <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                          PO: {row.converted_po_number}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{row.company_name || row.epc_id?.name || "—"}</div>
                      <div className="text-[11px] text-slate-500">{row.email || row.epc_id?.email || "—"}</div>
                      <div className="text-[11px] text-slate-500">{row.mobile || row.epc_id?.whatsapp || ""}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{row.kit_name || "—"}</div>
                      <div className="text-[11px] text-slate-500">
                        Qty: <strong>{row.commercial?.approved_quantity || row.expected_quantity}</strong>
                      </div>
                      {row.linked_trial_order_number ? (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Trial Kit Ordered (#{row.linked_trial_order_number})
                        </span>
                      ) : row.wants_trial_kit ? (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">
                          Trial Kit Requested
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {row.commercial?.total_quote_value_paise ? fmtInr(row.commercial.total_quote_value_paise) : "Not Priced"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {row.token_settings?.token_amount_paise ? fmtInr(row.token_settings.token_amount_paise) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          STATUS_BADGE[row.status] || "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {row.status?.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openManage(row, "overview")}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-bold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          title="View full EPC & Quote details"
                        >
                          <FiEye size={12} /> View
                        </button>
                        <button
                          onClick={() => openManage(row)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Manage PO Quote: {selected.request_id}
                </h2>
                <p className="text-xs text-slate-500">
                  {selected.company_name || "EPC"} • {selected.kit_name} • Status:{" "}
                  <strong className="text-slate-800">{selected.status}</strong>
                  {selected.linked_trial_order_number ? (
                    <span className="ml-2 inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Trial Kit Ordered (#{selected.linked_trial_order_number})
                    </span>
                  ) : selected.wants_trial_kit ? (
                    <span className="ml-2 inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">
                      Trial Kit Requested
                    </span>
                  ) : null}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-700 text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="px-6 pt-3 border-b border-slate-200 flex flex-wrap gap-2 bg-white">
              <button
                onClick={() => setModalTab("overview")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 cursor-pointer ${
                  modalTab === "overview"
                    ? "border-orange-600 text-orange-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <FiEye /> Full Details (View)
              </button>
              <button
                onClick={() => setModalTab("configure")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 cursor-pointer ${
                  modalTab === "configure"
                    ? "border-orange-600 text-orange-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <FiSliders /> Configure & Share
              </button>
              <button
                onClick={() => setModalTab("token_payments")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 cursor-pointer ${
                  modalTab === "token_payments"
                    ? "border-orange-600 text-orange-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <FiCreditCard /> Token Payments ({selected.transactions?.length || 0})
              </button>
              <button
                onClick={() => setModalTab("audit")}
                className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 cursor-pointer ${
                  modalTab === "audit"
                    ? "border-orange-600 text-orange-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <FiClock /> Audit Log ({selected.audit_logs?.length || 0})
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {detailLoading ? (
                <p className="text-xs text-slate-500">Loading details...</p>
              ) : modalTab === "overview" ? (
                <div className="space-y-4 text-xs">
                  {/* 1. EPC Submitted Details */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                    <h3 className="font-black uppercase tracking-wider text-[10px] text-slate-500">
                      EPC Submitted Request Details
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      <div><span className="text-slate-400 block">Company</span><strong className="text-slate-900">{selected.company_name || selected.epc_id?.name || "—"}</strong></div>
                      <div><span className="text-slate-400 block">Contact Person</span><strong className="text-slate-900">{selected.contact_person || "—"}</strong></div>
                      <div><span className="text-slate-400 block">Mobile / Email</span><strong className="text-slate-900 break-all">{selected.mobile || selected.epc_id?.whatsapp || "—"} / {selected.email || selected.epc_id?.email || "—"}</strong></div>
                      <div><span className="text-slate-400 block">GSTIN</span><strong className="font-mono text-slate-900">{selected.gstin || selected.epc_id?.gstin || "—"}</strong></div>
                      <div><span className="text-slate-400 block">Kit &amp; Capacity</span><strong className="text-slate-900">{selected.kit_name || "—"} {selected.kit_kw ? `(${selected.kit_kw} kW)` : ""}</strong></div>
                      <div><span className="text-slate-400 block">Requested Qty</span><strong className="text-slate-900">{selected.expected_quantity || 0} Kits</strong></div>
                      <div><span className="text-slate-400 block">Project / Tender Name</span><strong className="text-slate-900">{selected.project_name || "—"}</strong></div>
                      <div><span className="text-slate-400 block">Tender Ref. No.</span><strong className="text-slate-900">{selected.tender_reference || "—"}</strong></div>
                      <div><span className="text-slate-400 block">Delivery Timeline</span><strong className="text-slate-900">{selected.required_delivery_timeline || "—"}</strong></div>
                      <div>
                        <span className="text-slate-400 block">Project Location</span>
                        <strong className="text-slate-900">
                          {[selected.project_location?.district_name, selected.project_location?.state_name, selected.project_location?.pincode].filter(Boolean).join(", ") || "—"}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Submitted On</span>
                        <strong className="text-slate-900">{selected.created_at ? new Date(selected.created_at).toLocaleString("en-IN") : "—"}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Source / Trial Kit</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-slate-900">{selected.source_channel || "epc_store"}</strong>
                          {selected.linked_trial_order_number ? (
                            <a
                              href="/admin-panel/trial-kits/orders"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200 transition"
                            >
                              Trial #{selected.linked_trial_order_number} <FiExternalLink size={10} />
                            </a>
                          ) : (
                            <strong className="text-slate-700">
                              • {selected.wants_trial_kit ? "Trial Requested" : "No Trial"}
                            </strong>
                          )}
                        </div>
                      </div>
                      {selected.additional_requirements && (
                        <div className="sm:col-span-2 md:col-span-3">
                          <span className="text-slate-400 block">Additional Requirements</span>
                          <p className="text-slate-700 mt-0.5">{selected.additional_requirements}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. Admin Shared Commercial Quote */}
                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-3">
                    <h3 className="font-black uppercase tracking-wider text-[10px] text-amber-800">
                      Admin Commercial Quote Sent to EPC
                    </h3>
                    {selected.commercial?.total_quote_value_paise > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        <div><span className="text-slate-500 block">Approved Qty</span><strong>{selected.commercial.approved_quantity || selected.expected_quantity} Kits</strong></div>
                        <div><span className="text-slate-500 block">Special Rate / Kit</span><strong>{fmtInr(selected.commercial.special_po_kit_price_paise)}</strong></div>
                        <div><span className="text-slate-500 block">Subtotal</span><strong>{fmtInr(selected.commercial.subtotal_paise)}</strong></div>
                        <div><span className="text-slate-500 block">GST ({selected.commercial.gst_rate ?? 0}%)</span><strong>{fmtInr(selected.commercial.gst_amount_paise)}</strong></div>
                        <div><span className="text-slate-500 block">Other Charges</span><strong>{fmtInr(selected.commercial.other_charges_paise)}</strong></div>
                        <div><span className="text-slate-500 block">Total Quote Value</span><strong className="text-emerald-700">{fmtInr(selected.commercial.total_quote_value_paise)}</strong></div>
                        <div><span className="text-slate-500 block">Price Lock Validity</span><strong>{selected.commercial.price_lock_validity_days || 90} Days</strong></div>
                        <div><span className="text-slate-500 block">Valid Until</span><strong>{selected.commercial.quote_valid_until ? new Date(selected.commercial.quote_valid_until).toLocaleDateString("en-IN") : "—"}</strong></div>
                        <div>
                          <span className="text-slate-500 block">Token Requirement</span>
                          <strong className="text-amber-700">
                            {selected.token_settings?.token_required === false
                              ? "Not Required"
                              : `${fmtInr(selected.token_settings?.token_amount_paise)}${selected.token_settings?.token_percentage ? ` (${selected.token_settings.token_percentage}%)` : ""}`}
                          </strong>
                        </div>
                        <div><span className="text-slate-500 block">Balance After Token</span><strong>{fmtInr(selected.token_settings?.balance_amount_paise)}</strong></div>
                        <div><span className="text-slate-500 block">Settlement Mode</span><strong>{selected.token_settings?.token_adjustment || "PRO_RATA"}</strong></div>
                        <div><span className="text-slate-500 block">Accepted At</span><strong>{selected.accepted_at ? new Date(selected.accepted_at).toLocaleString("en-IN") : "Pending EPC Acceptance"}</strong></div>
                        {selected.commercial.admin_notes && (
                          <div className="sm:col-span-2 md:col-span-3">
                            <span className="text-slate-500 block">Admin Notes</span>
                            <p className="text-slate-800 mt-0.5">{selected.commercial.admin_notes}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-500">Not priced / shared yet.</p>
                    )}
                  </div>

                  {/* 3. Token Payments Summary */}
                  <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-black uppercase tracking-wider text-[10px] text-slate-500">
                        Token Payment Submissions ({selected.transactions?.length || 0})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setModalTab("token_payments")}
                        className="text-[11px] font-bold text-orange-600 hover:underline cursor-pointer"
                      >
                        Go to Token Verify Tab →
                      </button>
                    </div>
                    {!selected.transactions || selected.transactions.length === 0 ? (
                      <p className="text-slate-500">No token payment submitted yet.</p>
                    ) : (
                      selected.transactions.map((tx) => (
                        <div key={tx._id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="font-bold text-slate-900">
                              UTR: <span className="font-mono">{tx.utr_number}</span> • {fmtInr(tx.amount_paise)}
                            </div>
                            <div className="text-slate-500">
                              Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Status: <strong>{tx.verification_status}</strong>
                            </div>
                            {tx.remarks && <div className="text-slate-600">Remarks: {tx.remarks}</div>}
                            {tx.proof_url && (
                              <a href={tx.proof_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 font-bold hover:underline">
                                View Payment Proof <FiExternalLink />
                              </a>
                            )}
                          </div>
                          {tx.verification_status === "PENDING" && (
                            <button
                              type="button"
                              onClick={() => setModalTab("token_payments")}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 cursor-pointer"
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
                  {isLocked && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-900">
                      <FiLock className="mt-0.5 text-amber-600 shrink-0" size={16} />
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
                              This PO Quote is already approved & shared ({selected.status}) and awaiting EPC acceptance / token payment. Re-approval is disabled to prevent duplication; you can still Extend Validity or Reject if needed.
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Approved Quantity</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.approved_quantity}
                        onChange={(e) => setForm({ ...form, approved_quantity: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Special PO Kit Price (₹)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.special_po_kit_price}
                        onChange={(e) => setForm({ ...form, special_po_kit_price: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Price Lock Validity (Days)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.price_lock_validity_days}
                        onChange={(e) => setForm({ ...form, price_lock_validity_days: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">GST Rate (%)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.gst_rate}
                        onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Other Charges (₹)</label>
                      <input
                        type="number"
                        disabled={isLocked}
                        value={form.other_charges}
                        onChange={(e) => setForm({ ...form, other_charges: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Token Type</label>
                      <select
                        disabled={isLocked}
                        value={form.token_calculation_type}
                        onChange={(e) => setForm({ ...form, token_calculation_type: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      >
                        <option value="PERCENTAGE">Percentage (%)</option>
                        <option value="FIXED">Fixed Amount (₹)</option>
                      </select>
                    </div>
                    {form.token_calculation_type === "PERCENTAGE" ? (
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Token Percentage (%)</label>
                        <input
                          type="number"
                          disabled={isLocked}
                          value={form.token_percentage}
                          onChange={(e) => setForm({ ...form, token_percentage: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Fixed Token Amount (₹)</label>
                        <input
                          type="number"
                          disabled={isLocked}
                          value={form.token_amount}
                          onChange={(e) => setForm({ ...form, token_amount: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                    )}
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Token Due Date</label>
                      <input
                        type="date"
                        disabled={isLocked}
                        value={form.token_due_date}
                        onChange={(e) => setForm({ ...form, token_due_date: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Token Adjustment</label>
                      <select
                        disabled={isLocked}
                        value={form.token_adjustment}
                        onChange={(e) => setForm({ ...form, token_adjustment: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      >
                        <option value="PRO_RATA">Pro-Rata</option>
                        <option value="FINAL_ORDER">Final Order</option>
                        <option value="UPFRONT">Upfront</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Subtotal</span>
                      <strong className="text-slate-900">₹{calcPreview.subtotalInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">GST ({form.gst_rate || 0}%)</span>
                      <strong className="text-slate-900">₹{calcPreview.gstAmountInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Total Quote Value</span>
                      <strong className="text-slate-900">₹{calcPreview.totalQuoteInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-amber-700 block">Token Payable</span>
                      <strong className="text-amber-700">₹{calcPreview.tokenInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-emerald-700 block">Balance After Token</span>
                      <strong className="text-emerald-700">₹{calcPreview.balanceInr.toLocaleString("en-IN")}</strong>
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 text-xs block mb-1">Admin Notes / Commercial Terms</label>
                    <textarea
                      rows={3}
                      disabled={isLocked}
                      value={form.admin_notes}
                      onChange={(e) => setForm({ ...form, admin_notes: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>

                  {!isPaymentLocked && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {!isLocked && (
                        <>
                          <button
                            disabled={saving}
                            onClick={() => handleConfigure(true)}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                          >
                            Approve & Share PO Quote
                          </button>
                          <button
                            disabled={saving}
                            onClick={() => handleConfigure(false)}
                            className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-900 cursor-pointer"
                          >
                            Save Draft
                          </button>
                          <button
                            disabled={saving}
                            onClick={() => handleStatusUpdate("UNDER_DISCUSSION")}
                            className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold cursor-pointer"
                          >
                            Mark Under Discussion
                          </button>
                        </>
                      )}
                      <button
                        disabled={saving}
                        onClick={handleExtendValidity}
                        className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Extend Validity
                      </button>
                      <button
                        disabled={saving}
                        onClick={() => handleStatusUpdate("REJECTED")}
                        className="px-4 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </>
              ) : modalTab === "token_payments" ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        {selected.company_name || selected.epc_id?.name || "—"} • GST: <span className="font-mono">{selected.gstin || selected.epc_id?.gstin || "—"}</span>
                      </div>
                      <div className="text-slate-500">
                        {selected.kit_name || "—"} • Qty: <strong>{selected.commercial?.approved_quantity || selected.expected_quantity}</strong> • Quote Total: <strong>{fmtInr(selected.commercial?.total_quote_value_paise)}</strong> • Token Expected: <strong className="text-amber-700">{fmtInr(selected.token_settings?.token_amount_paise)}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setModalTab("overview")}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FiEye size={12} /> View Full Details
                    </button>
                  </div>
                  {selected.converted_po_number && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold">
                      PO Order Initiated: {selected.converted_po_number}
                    </div>
                  )}
                  {!selected.transactions || selected.transactions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">No token payment transactions submitted yet.</p>
                  ) : (
                    selected.transactions.map((tx) => (
                      <div key={tx._id} className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div className="space-y-1">
                          <div className="font-bold text-slate-900">
                            UTR: <span className="font-mono">{tx.utr_number}</span> • {fmtInr(tx.amount_paise)}
                          </div>
                          <div className="text-slate-500">
                            Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Status:{" "}
                            <strong className="text-slate-800">{tx.verification_status}</strong>
                          </div>
                          {tx.proof_url && (
                            <a
                              href={tx.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                            >
                              View Payment Proof <FiExternalLink />
                            </a>
                          )}
                        </div>
                        {tx.verification_status === "PENDING" && (
                          <div className="flex gap-2">
                            <button
                              disabled={saving}
                              onClick={() => handleVerifyTx(tx._id, "VERIFIED")}
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 flex items-center gap-1.5 cursor-pointer"
                            >
                              <FiCheckCircle /> Verify & Initiate PO
                            </button>
                            <button
                              disabled={saving}
                              onClick={() => handleVerifyTx(tx._id, "REJECTED")}
                              className="px-3.5 py-2 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 flex items-center gap-1.5 cursor-pointer"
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
                    <p className="text-slate-500 text-center py-6">No audit entries.</p>
                  ) : (
                    selected.audit_logs.map((log) => (
                      <div key={log._id} className="p-3 rounded-xl border border-slate-200 flex justify-between gap-4">
                        <div>
                          <span className="font-bold text-slate-900">{log.action}</span>
                          {log.to_status && <span className="ml-2 text-slate-500">→ {log.to_status}</span>}
                          {log.note && <p className="text-slate-600 mt-0.5">{log.note}</p>}
                        </div>
                        <div className="text-[11px] text-slate-400 text-right shrink-0">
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
    </div>
  );
}
