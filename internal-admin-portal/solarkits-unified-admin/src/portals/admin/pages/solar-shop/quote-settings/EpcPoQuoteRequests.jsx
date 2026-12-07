import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { authHeaderObj } from "@/app/authHeader";
import {
  FiFileText,
  FiSearch,
  FiRefreshCw,
  FiCheckCircle,
  FiClock,
  FiXCircle,
  FiDollarSign,
  FiDownload,
  FiEye,
  FiX,
  FiCalendar,
  FiShield,
  FiLayers,
  FiUsers,
  FiBriefcase,
  FiShoppingBag,
  FiAlertCircle,
  FiCheck,
} from "react-icons/fi";

const rawApiUrl = (
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/admin-api"
).replace(/\/+$/, "");
const API_BASE = rawApiUrl.replace(/\/admin-api$|\/api$/, "");

const fmtINR = (paise) => {
  if (paise == null || isNaN(paise)) return "₹0";
  return "₹" + Math.round(paise / 100).toLocaleString("en-IN");
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const STATUS_BADGE = {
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

const CHANNEL_TABS = [
  { id: "epc_store", label: "EPC Store Direct", icon: FiShoppingBag },
  { id: "bde_portal", label: "BDE Generated Quotes", icon: FiBriefcase },
  { id: "franchisee_portal", label: "Franchisee Generated Quotes", icon: FiUsers },
];

export default function EpcPoQuoteRequests() {
  const dispatch = useDispatch();

  const [activeChannel, setActiveChannel] = useState("epc_store");
  const [requests, setRequests] = useState([]);
  const [channelCounts, setChannelCounts] = useState({
    epc_store: { total: 0, pending: 0 },
    bde_portal: { total: 0, pending: 0 },
    franchisee_portal: { total: 0, pending: 0 },
  });
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Detail & Config Modal
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalTab, setModalTab] = useState("configure"); // configure | payments | audit

  // Commercial + Token + Reminder Form
  const [form, setForm] = useState({
    approved_quantity: 0,
    special_po_kit_price_inr: 0,
    price_lock_enabled: true,
    price_lock_validity_days: 90,
    quote_valid_from: "",
    quote_valid_until: "",
    gst_rate: 13.8,
    other_charges_inr: 0,
    admin_notes: "",
    terms_and_conditions: "",
    token_required: true,
    token_calculation_type: "PERCENTAGE",
    token_percentage: 5,
    token_amount_inr: 0,
    token_due_date: "",
    token_payment_mode: "BOTH",
    token_adjustment: true,
    payment_instructions: "",
    reminder_enabled: true,
    first_reminder_days_after_approval: 2,
    second_reminder_days_before_due: 5,
    final_reminder_days_before_expiry: 2,
    revision_reason: "",
  });

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        source_channel: activeChannel,
        limit: 150,
      };
      if (statusFilter) params.status = statusFilter;
      if (stateFilter) params.state_name = stateFilter;
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (search.trim()) params.search = search.trim();

      const res = await axios.get(`${API_BASE}/admin-api/quote-settings/po-quotes`, {
        params,
        headers: authHeaderObj(),
      });
      if (res.data?.status === "success") {
        setRequests(res.data.data?.requests || []);
        if (res.data.data?.channel_counts) setChannelCounts(res.data.data.channel_counts);
        if (res.data.data?.summary) setSummary(res.data.data.summary);
      }
    } catch (err) {
      console.error("Failed to fetch PO quote requests:", err);
      dispatch(setAlert({ type: "error", message: "Failed to load PO quote requests" }));
    } finally {
      setLoading(false);
    }
  }, [activeChannel, statusFilter, stateFilter, fromDate, toDate, search, dispatch]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const openDetailModal = async (reqId) => {
    setDetailLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/admin-api/quote-settings/po-quotes/${reqId}`, {
        headers: authHeaderObj(),
      });
      if (res.data?.status === "success" && res.data.data) {
        const d = res.data.data;
        setSelectedDetail(d);
        if (["PAYMENT_SUBMITTED", "PAYMENT_UNDER_VERIFICATION", "TOKEN_RECEIVED", "PO_INITIATED"].includes(d.status)) {
          setModalTab("payments");
        } else {
          setModalTab("configure");
        }
        const validFrom = d.commercial?.quote_valid_from
          ? new Date(d.commercial.quote_valid_from).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
        const validDays = d.commercial?.price_lock_validity_days || 90;
        const validUntil = d.commercial?.quote_valid_until
          ? new Date(d.commercial.quote_valid_until).toISOString().slice(0, 10)
          : new Date(Date.now() + validDays * 86400000).toISOString().slice(0, 10);
        const tokenDue = d.token_settings?.token_due_date
          ? new Date(d.token_settings.token_due_date).toISOString().slice(0, 10)
          : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

        setForm({
          approved_quantity: d.commercial?.approved_quantity || d.expected_quantity || 1,
          special_po_kit_price_inr: Math.round(
            (d.commercial?.special_po_kit_price_paise || d.kit_snapshot?.standard_kit_price_paise || 0) / 100
          ),
          price_lock_enabled: d.commercial?.price_lock_enabled !== false,
          price_lock_validity_days: validDays,
          quote_valid_from: validFrom,
          quote_valid_until: validUntil,
          gst_rate: d.commercial?.gst_rate ?? d.kit_snapshot?.gst_rate ?? 13.8,
          other_charges_inr: Math.round((d.commercial?.other_charges_paise || 0) / 100),
          admin_notes: d.commercial?.admin_notes || "",
          terms_and_conditions: d.commercial?.terms_and_conditions || "",
          token_required: d.token_settings?.token_required !== false,
          token_calculation_type: d.token_settings?.token_calculation_type || "PERCENTAGE",
          token_percentage: d.token_settings?.token_percentage ?? 5,
          token_amount_inr: Math.round((d.token_settings?.token_amount_paise || 0) / 100),
          token_due_date: tokenDue,
          token_payment_mode: d.token_settings?.token_payment_mode || "BOTH",
          token_adjustment: d.token_settings?.token_adjustment !== false,
          payment_instructions: d.token_settings?.payment_instructions || "",
          reminder_enabled: d.reminder_settings?.enabled !== false,
          first_reminder_days_after_approval: d.reminder_settings?.first_reminder_days_after_approval ?? 2,
          second_reminder_days_before_due: d.reminder_settings?.second_reminder_days_before_due ?? 5,
          final_reminder_days_before_expiry: d.reminder_settings?.final_reminder_days_before_expiry ?? 2,
          revision_reason: "",
        });
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: "Failed to load request details" }));
    } finally {
      setDetailLoading(false);
    }
  };

  // Live Commercial Calculations
  const calcTotalKitValue = Number(form.approved_quantity || 0) * Number(form.special_po_kit_price_inr || 0);
  const calcGstAmount = Math.round(((calcTotalKitValue + Number(form.other_charges_inr || 0)) * Number(form.gst_rate || 0)) / 100);
  const calcTotalQuoteValue = calcTotalKitValue + Number(form.other_charges_inr || 0) + calcGstAmount;
  const calcTokenInr = !form.token_required
    ? 0
    : form.token_calculation_type === "PERCENTAGE"
      ? Math.round((calcTotalQuoteValue * Number(form.token_percentage || 0)) / 100)
      : Number(form.token_amount_inr || 0);
  const calcBalanceInr =
    form.token_required && form.token_adjustment
      ? Math.max(0, calcTotalQuoteValue - calcTokenInr)
      : calcTotalQuoteValue;

  const handleSaveOrShare = async (shareNow) => {
    if (!selectedDetail) return;
    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selectedDetail._id}/configure`,
        {
          ...form,
          reminder_settings: {
            enabled: form.reminder_enabled,
            first_reminder_days_after_approval: Number(form.first_reminder_days_after_approval),
            second_reminder_days_before_due: Number(form.second_reminder_days_before_due),
            final_reminder_days_before_expiry: Number(form.final_reminder_days_before_expiry),
          },
          share_now: shareNow,
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: res.data.message }));
        await openDetailModal(selectedDetail._id);
        fetchRequests();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save quotation" }));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!selectedDetail) return;
    let reason = "";
    if (newStatus === "REQUEST_REJECTED") {
      reason = prompt("Enter rejection reason:");
      if (!reason) return;
    }
    setSaving(true);
    try {
      const res = await axios.put(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selectedDetail._id}/status`,
        { status: newStatus, reason },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: `Status updated to ${newStatus}` }));
        await openDetailModal(selectedDetail._id);
        fetchRequests();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Status update failed" }));
    } finally {
      setSaving(false);
    }
  };

  const handleExtendValidity = async () => {
    if (!selectedDetail) return;
    const daysStr = prompt("Extend validity by how many days?", "30");
    if (!daysStr) return;
    const reason = prompt("Reason for validity extension:", "Customer tender timeline extended") || "";
    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/${selectedDetail._id}/extend-validity`,
        { extend_days: Number(daysStr), reason },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Validity extended successfully!" }));
        await openDetailModal(selectedDetail._id);
        fetchRequests();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to extend validity" }));
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyPayment = async (txId, action) => {
    let rejection_reason = "";
    if (action === "REJECT") {
      rejection_reason = prompt("Enter reason for rejecting payment proof:");
      if (!rejection_reason) return;
    }
    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/admin-api/quote-settings/po-quotes/transactions/${txId}/verify`,
        { action, rejection_reason },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: res.data.message }));
        await openDetailModal(selectedDetail._id);
        fetchRequests();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Verification failed" }));
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async (reqDoc) => {
    try {
      const res = await axios.get(`${API_BASE}/admin-api/quote-settings/po-quotes/${reqDoc._id}/pdf`, {
        headers: authHeaderObj(),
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
    } catch {
      dispatch(setAlert({ type: "error", message: "Failed to download PDF" }));
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-text-primary flex items-center gap-2.5">
            <FiFileText className="text-primary" />
            <span>EPC PO Quote Requests</span>
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            Review bulk PO quotation requests from EPC Store, BDEs, and Franchisees; configure special locked pricing, dynamic token amounts, and verify payments.
          </p>
        </div>
        <button
          onClick={fetchRequests}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-surface border border-border text-xs font-bold text-text-primary hover:bg-surface-hover transition"
        >
          <FiRefreshCw className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 3 Module-Wise Tabs with Live Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {CHANNEL_TABS.map((tab) => {
          const Icon = tab.icon;
          const counts = channelCounts[tab.id] || { total: 0, pending: 0 };
          const isActive = activeChannel === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveChannel(tab.id)}
              className={`flex items-center justify-between p-4 rounded-2xl border-2 text-left transition-all ${
                isActive
                  ? "bg-primary/5 border-primary shadow-sm"
                  : "bg-surface border-border hover:border-primary/40"
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    isActive ? "bg-primary text-white" : "bg-surface-hover text-text-secondary"
                  }`}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <div className="text-sm font-black text-text-primary">{tab.label}</div>
                  <div className="text-[11px] text-text-muted">
                    Total: <strong>{counts.total}</strong> requests
                  </div>
                </div>
              </div>
              {counts.pending > 0 && (
                <span className="px-2.5 py-1 rounded-full text-xs font-black bg-amber-500 text-white shadow-xs">
                  {counts.pending} Pending
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Dashboard Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2.5">
        {[
          { label: "Total", val: summary.total || 0, cls: "text-text-primary" },
          { label: "Pending Review", val: summary.pending_review || 0, cls: "text-amber-600" },
          { label: "Discussion", val: summary.under_discussion || 0, cls: "text-blue-600" },
          { label: "Quote Prepared", val: summary.quote_generated || 0, cls: "text-indigo-600" },
          { label: "Awaiting EPC", val: summary.awaiting_epc || 0, cls: "text-cyan-600" },
          { label: "Token Pending", val: summary.token_pending || 0, cls: "text-orange-600" },
          { label: "Token Received", val: summary.token_received || 0, cls: "text-teal-600" },
          { label: "PO Initiated", val: summary.po_initiated || 0, cls: "text-emerald-600" },
          { label: "Expired", val: summary.expired || 0, cls: "text-rose-600" },
          { label: "Rejected", val: summary.rejected || 0, cls: "text-red-600" },
        ].map((c) => (
          <div key={c.label} className="bg-surface border border-border rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-text-muted truncate">{c.label}</div>
            <div className={`text-lg font-black mt-0.5 ${c.cls}`}>{c.val}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-surface border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Request ID, EPC, Kit, Project, Tender Ref..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-bg border border-border text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl bg-bg border border-border text-text-primary font-semibold"
        >
          <option value="">All Statuses</option>
          {Object.keys(STATUS_BADGE).map((st) => (
            <option key={st} value={st}>
              {st.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          placeholder="Filter by State..."
          className="px-3 py-2 text-xs rounded-xl bg-bg border border-border text-text-primary"
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-1/2 px-2 py-2 text-[11px] rounded-xl bg-bg border border-border text-text-primary"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-1/2 px-2 py-2 text-[11px] rounded-xl bg-bg border border-border text-text-primary"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-hover/60 border-b border-border text-[11px] font-black uppercase text-text-muted">
                <th className="py-3 px-4">Request ID</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">EPC Company</th>
                <th className="py-3 px-4">Kit & Capacity</th>
                <th className="py-3 px-4">Project / Tender</th>
                <th className="py-3 px-4">State / District</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-text-muted">
                    Loading PO Quote Requests...
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-text-muted">
                    No PO Quote Requests found in this module.
                  </td>
                </tr>
              ) : (
                requests.map((r) => (
                  <tr key={r._id} className="hover:bg-surface-hover/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-primary">
                      {r.request_id}
                      {r.converted_po_number && (
                        <div className="text-[10px] text-emerald-600 font-semibold">
                          PO: {r.converted_po_number}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-text-secondary whitespace-nowrap">{fmtDate(r.created_at)}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-text-primary">{r.epc_snapshot?.company_name || "EPC"}</div>
                      <div className="text-[11px] text-text-muted">{r.epc_snapshot?.mobile || ""}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-text-primary">{r.kit_snapshot?.kit_name || "Kit"}</div>
                      <div className="text-[11px] text-text-muted">
                        {r.expected_quantity} Kits ({r.expected_total_kw || 0} kW)
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-text-primary">{r.project_name}</div>
                      {r.tender_reference_number && (
                        <div className="text-[10px] font-mono text-text-muted">Ref: {r.tender_reference_number}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-text-secondary">
                      {r.project_location?.district_name || "—"}, {r.project_location?.state_name || "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full text-[10px] font-black border whitespace-nowrap ${
                          STATUS_BADGE[r.status] || "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {r.status?.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => openDetailModal(r._id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white font-bold text-[11px] hover:bg-primary-hover transition"
                      >
                        <FiEye size={12} />
                        <span>Manage</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manage Quote & Token Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-border rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-primary text-base">{selectedDetail.request_id}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                      STATUS_BADGE[selectedDetail.status] || ""
                    }`}
                  >
                    {selectedDetail.status?.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="text-xs text-text-secondary mt-0.5">
                  {selectedDetail.epc_snapshot?.company_name} • {selectedDetail.project_name} •{" "}
                  {selectedDetail.kit_snapshot?.kit_name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownloadPdf(selectedDetail)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-bold hover:bg-surface-hover"
                >
                  <FiDownload size={13} />
                  <span>PDF</span>
                </button>
                <button
                  onClick={() => setSelectedDetail(null)}
                  className="p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover"
                >
                  <FiX size={18} />
                </button>
              </div>
            </div>

            {/* Modal Sub-Tabs */}
            <div className="flex gap-2 px-6 pt-3 border-b border-border">
              {[
                { id: "configure", label: "Commercial & Token Config" },
                { id: "payments", label: `Token Payments (${selectedDetail.transactions?.length || 0})` },
                { id: "audit", label: `Audit & Versions (${selectedDetail.audit_logs?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setModalTab(t.id)}
                  className={`px-4 py-2 text-xs font-bold border-b-2 transition ${
                    modalTab === t.id
                      ? "border-primary text-primary"
                      : "border-transparent text-text-muted hover:text-text-primary"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {detailLoading ? (
                <div className="py-12 text-center text-text-muted text-sm">Loading details...</div>
              ) : modalTab === "configure" ? (
                <>
                  {["PAYMENT_SUBMITTED", "PAYMENT_UNDER_VERIFICATION", "TOKEN_RECEIVED", "PO_INITIATED"].includes(selectedDetail.status) && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-amber-800 font-bold">
                        <FiAlertCircle size={16} />
                        <span>
                          {selectedDetail.status === "PO_INITIATED"
                            ? `PO Order ${selectedDetail.converted_po_number || ""} has already been initiated. Commercial terms are locked.`
                            : "Token payment has been submitted by EPC. Commercial terms are locked — verify payment in the Token Payments tab."}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setModalTab("payments")}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
                      >
                        Go to Token Payments
                      </button>
                    </div>
                  )}
                  {/* EPC Requirement Summary */}
                  <div className="p-4 rounded-xl bg-bg border border-border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-text-muted block">Requested Qty</span>
                      <strong className="text-text-primary">
                        {selectedDetail.expected_quantity} Kits ({selectedDetail.expected_total_kw} kW)
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Standard Kit Price</span>
                      <strong className="text-text-primary">
                        {fmtINR(selectedDetail.kit_snapshot?.standard_kit_price_paise)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Procurement / Timeline</span>
                      <strong className="text-text-primary">
                        {fmtDate(selectedDetail.expected_procurement_date)} • {selectedDetail.required_delivery_timeline || "Standard"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Initiated Via</span>
                      <strong className="text-text-primary uppercase">
                        {selectedDetail.source_channel?.replace(/_/g, " ")}
                      </strong>
                    </div>
                  </div>

                  {/* A. Commercial Quotation Settings */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-text-primary flex items-center gap-2">
                      <FiDollarSign className="text-primary" />
                      <span>Commercial Quotation & Price Lock Settings</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="block font-bold text-text-secondary mb-1">Approved Quantity (Kits)</label>
                        <input
                          type="number"
                          min="1"
                          value={form.approved_quantity}
                          onChange={(e) => setForm({ ...form, approved_quantity: Number(e.target.value) })}
                          className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-text-secondary mb-1">Special PO Kit Price (₹)</label>
                        <input
                          type="number"
                          min="1"
                          value={form.special_po_kit_price_inr}
                          onChange={(e) => setForm({ ...form, special_po_kit_price_inr: Number(e.target.value) })}
                          className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-bold text-primary"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-text-secondary mb-1">Price Lock Validity (Days)</label>
                        <input
                          type="number"
                          min="1"
                          value={form.price_lock_validity_days}
                          onChange={(e) => setForm({ ...form, price_lock_validity_days: Number(e.target.value) })}
                          className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-text-secondary mb-1">Quote Valid From</label>
                        <input
                          type="date"
                          value={form.quote_valid_from}
                          onChange={(e) => setForm({ ...form, quote_valid_from: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-text-secondary mb-1">Quote Valid Until</label>
                        <input
                          type="date"
                          value={form.quote_valid_until}
                          onChange={(e) => setForm({ ...form, quote_valid_until: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-bold text-text-secondary mb-1">GST (%)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={form.gst_rate}
                            onChange={(e) => setForm({ ...form, gst_rate: Number(e.target.value) })}
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-text-secondary mb-1">Other (₹)</label>
                          <input
                            type="number"
                            value={form.other_charges_inr}
                            onChange={(e) => setForm({ ...form, other_charges_inr: Number(e.target.value) })}
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* B. Dynamic Token Settings */}
                  <div className="space-y-3 pt-2 border-t border-border">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-black text-text-primary flex items-center gap-2">
                        <FiShield className="text-primary" />
                        <span>Dynamic Token Amount Settings</span>
                      </h3>
                      <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.token_required}
                          onChange={(e) => setForm({ ...form, token_required: e.target.checked })}
                        />
                        <span>Token Payment Required</span>
                      </label>
                    </div>

                    {form.token_required && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block font-bold text-text-secondary mb-1">Calculation Type</label>
                          <select
                            value={form.token_calculation_type}
                            onChange={(e) => setForm({ ...form, token_calculation_type: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-semibold"
                          >
                            <option value="PERCENTAGE">Percentage of Quote (%)</option>
                            <option value="FIXED">Fixed Amount (₹)</option>
                          </select>
                        </div>
                        {form.token_calculation_type === "PERCENTAGE" ? (
                          <div>
                            <label className="block font-bold text-text-secondary mb-1">Token Percentage (%)</label>
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="100"
                              value={form.token_percentage}
                              onChange={(e) => setForm({ ...form, token_percentage: Number(e.target.value) })}
                              className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-bold"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="block font-bold text-text-secondary mb-1">Fixed Token Amount (₹)</label>
                            <input
                              type="number"
                              min="1"
                              value={form.token_amount_inr}
                              onChange={(e) => setForm({ ...form, token_amount_inr: Number(e.target.value) })}
                              className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-bold"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block font-bold text-text-secondary mb-1">Token Due Date</label>
                          <input
                            type="date"
                            value={form.token_due_date}
                            onChange={(e) => setForm({ ...form, token_due_date: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-text-secondary mb-1">Payment Mode</label>
                          <select
                            value={form.token_payment_mode}
                            onChange={(e) => setForm({ ...form, token_payment_mode: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-semibold"
                          >
                            <option value="BOTH">Online + Bank Transfer</option>
                            <option value="ONLINE">Online Only</option>
                            <option value="BANK_TRANSFER">Bank Transfer Only</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-bold text-text-secondary mb-1">Payment Instructions</label>
                          <input
                            type="text"
                            value={form.payment_instructions}
                            onChange={(e) => setForm({ ...form, payment_instructions: e.target.value })}
                            placeholder="Bank / NEFT / RTGS or Online instructions for EPC..."
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live Commercial Summary Strip */}
                  <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-text-muted block">Total Kit Value</span>
                      <strong className="text-sm text-text-primary">₹{calcTotalKitValue.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Total Quote (incl. GST)</span>
                      <strong className="text-sm text-primary">₹{calcTotalQuoteValue.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Token Payable</span>
                      <strong className="text-sm text-amber-600">₹{calcTokenInr.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block">Balance Amount</span>
                      <strong className="text-sm text-emerald-600">₹{calcBalanceInr.toLocaleString("en-IN")}</strong>
                    </div>
                  </div>
                </>
              ) : modalTab === "payments" ? (
                <div className="space-y-3">
                  {(selectedDetail.transactions || []).length === 0 ? (
                    <div className="py-10 text-center text-text-muted text-xs">
                      No token payment submissions yet.
                    </div>
                  ) : (
                    selectedDetail.transactions.map((tx) => (
                      <div key={tx._id} className="p-4 rounded-xl border border-border bg-bg flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-text-primary">{tx.transaction_reference}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface border border-border">
                              {tx.verification_status}
                            </span>
                          </div>
                          <div className="text-text-secondary">
                            Mode: <strong>{tx.payment_mode}</strong> • Amount: <strong>{fmtINR(tx.amount_paise)}</strong> • Date: {fmtDate(tx.payment_date)}
                          </div>
                          {tx.proof_url && (
                            <a
                              href={tx.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary underline font-semibold inline-block"
                            >
                              View Uploaded Proof
                            </a>
                          )}
                          {tx.receipt_number && (
                            <div className="text-emerald-600 font-bold">Receipt: {tx.receipt_number}</div>
                          )}
                          {tx.rejection_reason && (
                            <div className="text-rose-600 font-semibold">Rejection: {tx.rejection_reason}</div>
                          )}
                        </div>
                        {tx.verification_status === "PENDING_VERIFICATION" && (
                          <div className="flex items-center gap-2">
                            <button
                              disabled={saving}
                              onClick={() => handleVerifyPayment(tx._id, "APPROVE")}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                            >
                              Verify & Initiate PO
                            </button>
                            <button
                              disabled={saving}
                              onClick={() => handleVerifyPayment(tx._id, "REJECT")}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {(selectedDetail.audit_logs || []).map((log) => (
                    <div key={log._id} className="p-3 rounded-xl bg-bg border border-border flex justify-between gap-4">
                      <div>
                        <span className="font-black text-text-primary">{log.action}</span>
                        {log.reason && <p className="text-text-secondary mt-0.5">{log.reason}</p>}
                        <span className="text-[10px] text-text-muted">
                          By {log.performed_by_name || log.performed_by_role}
                        </span>
                      </div>
                      <span className="text-[11px] text-text-muted whitespace-nowrap">{fmtDate(log.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            {modalTab === "configure" &&
              !["PAYMENT_SUBMITTED", "PAYMENT_UNDER_VERIFICATION", "TOKEN_RECEIVED", "PO_INITIATED", "REQUEST_REJECTED", "REQUEST_CANCELLED"].includes(selectedDetail.status) && (
              <div className="px-6 py-4 border-t border-border flex flex-wrap items-center justify-between gap-2 bg-bg/50">
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={saving}
                    onClick={() => handleStatusChange("UNDER_DISCUSSION")}
                    className="px-3 py-2 rounded-xl border border-border text-xs font-bold hover:bg-surface-hover"
                  >
                    Mark Under Discussion
                  </button>
                  <button
                    disabled={saving}
                    onClick={handleExtendValidity}
                    className="px-3 py-2 rounded-xl border border-border text-xs font-bold hover:bg-surface-hover"
                  >
                    Extend Validity
                  </button>
                  <button
                    disabled={saving}
                    onClick={() => handleStatusChange("REQUEST_REJECTED")}
                    className="px-3 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50"
                  >
                    Reject
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={saving}
                    onClick={() => handleSaveOrShare(false)}
                    className="px-4 py-2 rounded-xl border border-primary text-primary text-xs font-bold hover:bg-primary/5"
                  >
                    Save Draft
                  </button>
                  <button
                    disabled={saving}
                    onClick={() => handleSaveOrShare(true)}
                    className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-sm"
                  >
                    {saving ? "Processing..." : "Approve & Share PO Quote"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
