import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  FiSearch,
  FiPackage,
  FiCalendar,
  FiAlertCircle,
  FiUpload,
  FiTrendingUp,
} from "react-icons/fi";
import toast from "react-hot-toast";
import { useLanguage } from "../../../i18n/LanguageContext";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import GuidedSpotlightTour, { TourTriggerButton } from "@/Components/GuidedSpotlightTour";

const PO_QUOTES_TOUR_STEPS = [
  {
    selector: '[data-tour="po-quotes-kpis"]',
    badge: "Step 1 • Summary",
    titleKey: "tour_qt_1_title",
    bodyKey: "tour_qt_1_body",
    title: "Bulk PO Quote Summary",
    body: "View total requests, pending admin reviews, quotes needing your action, and total price-locked value at a glance.",
  },
  {
    selector: '[data-tour="po-quotes-filters"]',
    badge: "Step 2 • Filter",
    titleKey: "tour_qt_2_title",
    bodyKey: "tour_qt_2_body",
    title: "Search & Status Filter",
    body: "Quickly filter by request ID, kit name, tender, or PO number using status tabs or the search box.",
  },
  {
    selector: '[data-tour="po-quotes-card"]',
    badge: "Step 3 • Journey",
    titleKey: "tour_qt_3_title",
    bodyKey: "tour_qt_3_body",
    title: "PO Quote Progress & Pricing",
    body: "Each card shows 5-step progress (Requested → Quoted → Accepted → Token → PO Started), locked rate, token, and balance.",
  },
  {
    selector: '[data-tour="po-quotes-accept"]',
    badge: "Step 4 • Accept",
    titleKey: "tour_qt_4_title",
    bodyKey: "tour_qt_4_body",
    title: "Accept Quote First",
    body: "After Admin shares the locked rate, click Accept Quote to unlock Token Payment.",
  },
  {
    selector: '[data-tour="po-quotes-token"]',
    badge: "Step 5 • Token",
    titleKey: "tour_qt_5_title",
    bodyKey: "tour_qt_5_body",
    title: "Submit Token Payment",
    body: "Upload UTR, bank details, remarks, and proof. Once verified by Admin, your PO automatically goes live in PO Orders!",
  },
  {
    selector: '[data-tour="po-quotes-trial-pill"]',
    badge: "Trial Kit",
    title: "Track Linked Trial Kit",
    body: "If you ordered a Trial Kit with your Bulk PO Quote, click here to open its live dispatch tracking directly.",
  },
  {
    selector: '[data-tour="po-quotes-view-btn"]',
    badge: "Details",
    title: "Full Breakdown & Timeline",
    body: "Submitted request details, commercial pricing, uploaded payment proof aur poori activity timeline yahan dekhein.",
  },
];

const fmtInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtInrCompact = (paise) =>
  `₹${Math.round(Number(paise || 0) / 100).toLocaleString("en-IN")}`;

const PO_STATUS_CONFIG = {
  REQUESTED: {
    label: "Requested",
    bg: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60",
    dot: "bg-blue-500",
    group: "review",
    step: 1,
  },
  UNDER_DISCUSSION: {
    label: "Under Discussion",
    bg: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60",
    dot: "bg-amber-500",
    group: "review",
    step: 1,
  },
  QUOTE_SHARED: {
    label: "Quote Shared",
    bg: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800/60",
    dot: "bg-indigo-500",
    group: "action",
    step: 2,
  },
  TOKEN_PENDING: {
    label: "Token Pending",
    bg: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-300 dark:border-orange-800/60",
    dot: "bg-orange-500",
    group: "action",
    step: 2,
  },
  QUOTE_ACCEPTED: {
    label: "Quote Accepted",
    bg: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-300 dark:border-cyan-800/60",
    dot: "bg-cyan-500",
    group: "action",
    step: 3,
  },
  PAYMENT_SUBMITTED: {
    label: "Payment Submitted",
    bg: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/60",
    dot: "bg-purple-500",
    group: "verifying",
    step: 4,
  },
  PAYMENT_UNDER_VERIFICATION: {
    label: "Verifying Payment",
    bg: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/60",
    dot: "bg-purple-500",
    group: "verifying",
    step: 4,
  },
  TOKEN_RECEIVED: {
    label: "Token Received",
    bg: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60",
    dot: "bg-emerald-500",
    group: "initiated",
    step: 4,
  },
  PO_INITIATED: {
    label: "PO Initiated",
    bg: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60",
    dot: "bg-emerald-500",
    group: "initiated",
    step: 5,
  },
  REJECTED: {
    label: "Rejected",
    bg: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60",
    dot: "bg-red-500",
    group: "closed",
    step: 0,
  },
  EXPIRED: {
    label: "Expired",
    bg: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    dot: "bg-slate-400",
    group: "closed",
    step: 0,
  },
};

const JOURNEY_STEPS = [
  { id: 1, label: "Requested" },
  { id: 2, label: "Quoted" },
  { id: 3, label: "Accepted" },
  { id: 4, label: "Token" },
  { id: 5, label: "PO Started" },
];

const getStatusCfg = (status) =>
  PO_STATUS_CONFIG[status] || {
    label: status ? status.replace(/_/g, " ") : "Unknown",
    bg: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    dot: "bg-slate-400",
    group: "review",
    step: 1,
  };

const getTxBadgeClass = (status) => {
  if (status === "VERIFIED") {
    return "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60";
  }
  if (status === "REJECTED") {
    return "bg-red-50 text-red-700 border border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60";
  }
  return "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60";
};

function getValidityMeta(validUntil) {
  if (!validUntil) return null;
  const end = new Date(validUntil);
  if (Number.isNaN(end.getTime())) return null;
  const diffDays = Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  const formatted = end.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  if (diffDays < 0) {
    return {
      text: `Expired (${formatted})`,
      cls: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60",
    };
  }
  if (diffDays <= 7) {
    return {
      text: `${diffDays}d left • ${formatted}`,
      cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60",
    };
  }
  return {
    text: `Valid till ${formatted} (${diffDays}d)`,
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60",
  };
}

export default function EpcPoQuotesSection() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [payModal, setPayModal] = useState(null);
  const [viewModal, setViewModal] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [acceptConfirmRow, setAcceptConfirmRow] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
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

  const stats = useMemo(() => {
    let reviewCount = 0;
    let actionCount = 0;
    let verifyingCount = 0;
    let initiatedCount = 0;
    let closedCount = 0;
    let lockedValuePaise = 0;

    items.forEach((row) => {
      const cfg = getStatusCfg(row.status);
      if (cfg.group === "review") reviewCount += 1;
      else if (cfg.group === "action") actionCount += 1;
      else if (cfg.group === "verifying") verifyingCount += 1;
      else if (cfg.group === "initiated") initiatedCount += 1;
      else if (cfg.group === "closed") closedCount += 1;

      if (!["REJECTED", "EXPIRED"].includes(row.status)) {
        lockedValuePaise += Number(row.commercial?.total_quote_value_paise || 0);
      }
    });

    return {
      total: items.length,
      reviewCount,
      actionCount,
      verifyingCount,
      initiatedCount,
      closedCount,
      lockedValuePaise,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((row) => {
      const cfg = getStatusCfg(row.status);
      if (statusFilter !== "all" && cfg.group !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = [
          row.request_id,
          row.kit_name,
          row.project_name,
          row.tender_reference,
          row.converted_po_number,
          row.linked_trial_order_number,
          cfg.label,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [items, statusFilter, search]);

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
      fetchMyRequests(true);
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
      fetchMyRequests(true);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit token payment");
    } finally {
      setSubmitting(false);
    }
  };

  const filterTabs = [
    { id: "all", label: `All (${stats.total})` },
    { id: "review", label: `In Review (${stats.reviewCount})` },
    { id: "action", label: `Action Needed (${stats.actionCount})` },
    { id: "verifying", label: `Verifying (${stats.verifyingCount})` },
    { id: "initiated", label: `PO Initiated (${stats.initiatedCount})` },
    ...(stats.closedCount > 0 ? [{ id: "closed", label: `Closed (${stats.closedCount})` }] : []),
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Section Header */}
      <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <FiLock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black text-text-primary leading-tight">
              {t("quotes_hero_title")}
            </h2>
            <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">
              Track 3-month price-locked PO quotations, accept approved rates, and submit token payments.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <TourTriggerButton onClick={() => setTourOpen(true)} label="Guide" />
          <button
            type="button"
            onClick={() => fetchMyRequests(false)}
            disabled={loading}
            className="shrink-0 px-3.5 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
          >
            <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div data-tour="po-quotes-kpis" className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-secondary uppercase tracking-wider">{t("quotes_total")}</span>
            <div className="w-8 h-8 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary flex items-center justify-center shrink-0">
              <FiFileText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-text-primary tabular-nums">{stats.total}</span>
            <span className="text-xs text-text-muted">Bulk PO</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-secondary uppercase tracking-wider">{t("quotes_in_review")}</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <FiClock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums">{stats.reviewCount}</span>
            <span className="text-xs text-text-muted">Awaiting quote</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-secondary uppercase tracking-wider">{t("quotes_action_needed")}</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FiAlertCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">{stats.actionCount}</span>
            <span className="text-xs text-text-muted">Accept / Token</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-secondary uppercase tracking-wider">{t("quotes_locked_value")}</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FiTrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums break-all">
              {fmtInrCompact(stats.lockedValuePaise)}
            </span>
            <span className="text-xs text-text-muted">{stats.initiatedCount} PO live</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div data-tour="po-quotes-filters" className="bg-surface p-3 sm:p-4 rounded-xl border border-border shadow-xs flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="flex items-center gap-1.5 p-1 bg-bg rounded-xl border border-border w-full lg:w-auto overflow-x-auto">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-amber-500 text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary hover:bg-surface"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search request ID, kit, tender, PO..."
            className="w-full pl-9 pr-3 py-2 bg-bg border border-border rounded-xl text-xs sm:text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
          />
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="bg-surface rounded-2xl border border-border p-10 sm:p-12 text-center shadow-xs">
          <FiRefreshCw className="w-7 h-7 text-amber-500 animate-spin mx-auto mb-3" />
          <p className="text-sm text-text-secondary font-medium">Loading your Bulk PO quote requests...</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-surface rounded-2xl border border-border p-10 sm:p-12 text-center shadow-xs max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
            <FiLock size={26} />
          </div>
          <h3 className="text-base font-bold text-text-primary">No Bulk PO Quotes Found</h3>
          <p className="text-xs sm:text-sm text-text-secondary mt-1 mb-5">
            {search.trim() || statusFilter !== "all"
              ? "No PO quote requests match your current search or filter."
              : "When you request a 3-month price-locked bulk PO quote from a solar kit card, it will appear here."}
          </p>
          {(search.trim() || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredItems.map((row, rowIdx) => {
            const stCfg = getStatusCfg(row.status);
            const hasCommercial = Number(row.commercial?.total_quote_value_paise || 0) > 0;
            const qty = row.commercial?.approved_quantity || row.expected_quantity || 0;
            const validity = getValidityMeta(row.commercial?.quote_valid_until);
            const isAccepted = Boolean(row.accepted_at) || row.status === "QUOTE_ACCEPTED";
            const canAccept = ["TOKEN_PENDING", "QUOTE_SHARED"].includes(row.status) && !isAccepted;
            const canPayToken =
              ["TOKEN_PENDING", "QUOTE_SHARED", "QUOTE_ACCEPTED"].includes(row.status) &&
              row.token_settings?.token_required !== false;
            const isClosed = row.status === "REJECTED" || row.status === "EXPIRED";

            return (
              <div
                key={row._id}
                {...(rowIdx === 0 ? { "data-tour": "po-quotes-card" } : {})}
                className="bg-surface rounded-2xl border border-border hover:border-amber-400/60 dark:hover:border-amber-500/50 hover:shadow-md transition-all duration-200 overflow-hidden"
              >
                <div className="p-4 sm:p-5 space-y-4">
                  {/* Top Bar: PO Quote Number Tag + Status Pills + Action Buttons */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/25 border border-amber-300/80 dark:border-amber-700/60 shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                          PO Quote
                        </span>
                        <span className="h-3 w-px bg-amber-300 dark:bg-amber-700" />
                        <span className="font-mono text-xs sm:text-[13px] font-black text-amber-900 dark:text-amber-200 tracking-wide">
                          {row.request_id}
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${stCfg.bg}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${stCfg.dot}`} />
                        {stCfg.label}
                      </span>
                      {Number(row.revision_count) > 1 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-bg border border-border text-text-secondary">
                          v{row.revision_count}
                        </span>
                      )}
                      {validity && !isClosed && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${validity.cls}`}
                        >
                          <FiCalendar className="w-3 h-3 shrink-0" />
                          <span>{validity.text}</span>
                        </span>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-border">
                      <button
                        type="button"
                        data-tour="po-quotes-view-btn"
                        onClick={() => openViewDetails(row)}
                        className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <FiEye className="w-3.5 h-3.5 text-text-muted" />
                        <span>{t("quotes_view_details")}</span>
                      </button>

                      {canAccept && (
                        <button
                          type="button"
                          data-tour="po-quotes-accept"
                          onClick={() => setAcceptConfirmRow(row)}
                          className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-xs cursor-pointer"
                        >
                          <FiCheckCircle className="w-3.5 h-3.5" />
                          <span>Accept Quote</span>
                        </button>
                      )}

                      {canPayToken && (
                        <button
                          type="button"
                          data-tour="po-quotes-token"
                          disabled={!isAccepted}
                          onClick={() => isAccepted && setPayModal(row)}
                          title={isAccepted ? "Submit token payment" : "Please accept the quote first"}
                          className={`flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                            isAccepted
                              ? "bg-amber-500 hover:bg-amber-600 text-white shadow-xs cursor-pointer"
                              : "bg-bg border border-border text-text-muted cursor-not-allowed opacity-80"
                          }`}
                        >
                          <FiCreditCard className="w-3.5 h-3.5" />
                          <span>Submit Token Payment</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Kit Headline (Left) & Aligned Details Strip (Right) */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <FiPackage className="w-5 h-5" />
                      </div>
                      <h3 className="text-lg sm:text-xl font-black tracking-tight text-text-primary leading-snug break-words min-w-0">
                        {row.kit_name || "Solar Combo Kit"}
                      </h3>
                    </div>

                    <div className="w-full lg:w-auto lg:max-w-[58%] rounded-xl bg-bg/80 border border-border px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs shrink-0">
                      <div className="min-w-0">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-text-muted">
                          Qty
                        </span>
                        <strong className="text-text-primary font-extrabold tabular-nums">
                          {qty} Kits
                        </strong>
                      </div>
                      {row.project_name && (
                        <>
                          <span className="hidden sm:block h-7 w-px bg-border" />
                          <div className="min-w-0 max-w-full sm:max-w-[230px]" title={row.project_name}>
                            <span className="block text-[9px] font-bold uppercase tracking-wider text-text-muted">
                              Project
                            </span>
                            <strong className="block text-text-primary font-bold truncate">
                              {row.project_name}
                            </strong>
                          </div>
                        </>
                      )}
                      {row.created_at && (
                        <>
                          <span className="hidden sm:block h-7 w-px bg-border" />
                          <div className="min-w-0 shrink-0">
                            <span className="block text-[9px] font-bold uppercase tracking-wider text-text-muted">
                              Requested On
                            </span>
                            <strong className="inline-flex items-center gap-1 text-text-primary font-bold whitespace-nowrap">
                              <FiClock className="w-3 h-3 text-amber-500 shrink-0" />
                              <span>
                                {new Date(row.created_at).toLocaleDateString("en-IN", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </span>
                            </strong>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Lifecycle Stepper */}
                  {!isClosed && (
                    <div className="rounded-xl bg-bg/70 border border-border/80 px-3.5 sm:px-4 py-3 overflow-x-auto">
                      <div className="min-w-[400px] flex items-center">
                        {JOURNEY_STEPS.map((st, idx) => {
                          const completed = stCfg.step > st.id || (stCfg.step === 5 && st.id === 5);
                          const current = stCfg.step === st.id && st.id < 5;
                          return (
                            <React.Fragment key={st.id}>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center border transition ${
                                    completed
                                      ? "bg-emerald-500 border-emerald-500 text-white"
                                      : current
                                      ? "bg-amber-500 border-amber-500 text-white ring-4 ring-amber-500/15"
                                      : "bg-bg border-border text-text-muted"
                                  }`}
                                >
                                  {completed ? "✓" : st.id}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold whitespace-nowrap ${
                                    completed
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : current
                                      ? "text-text-primary font-bold"
                                      : "text-text-muted"
                                  }`}
                                >
                                  {st.label}
                                </span>
                              </div>
                              {idx < JOURNEY_STEPS.length - 1 && (
                                <div
                                  className={`flex-1 h-0.5 mx-2 rounded-full ${
                                    stCfg.step > st.id
                                      ? "bg-emerald-500"
                                      : "bg-border"
                                  }`}
                                />
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Pricing Grid */}
                  {hasCommercial && (
                    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 p-3 sm:p-3.5 rounded-xl bg-bg border border-border text-xs">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted block">
                          Locked Rate / Kit
                        </span>
                        <strong className="text-text-primary font-extrabold tabular-nums">
                          {fmtInr(row.commercial.special_po_kit_price_paise)}
                        </strong>
                        <span className="block text-[10px] text-text-secondary">
                          + {row.commercial.gst_rate ?? 0}% GST
                          {row.commercial.other_charges_paise > 0
                            ? ` + ${fmtInrCompact(row.commercial.other_charges_paise)} other`
                            : ""}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted block">
                          Quote Total
                        </span>
                        <strong className="text-emerald-700 dark:text-emerald-400 font-black tabular-nums">
                          {fmtInr(row.commercial.total_quote_value_paise)}
                        </strong>
                        <span className="block text-[10px] text-text-secondary">
                          {row.commercial.price_lock_validity_days || 90} days price lock
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted block">
                          Token Payable
                        </span>
                        <strong className="text-amber-600 dark:text-amber-400 font-extrabold tabular-nums">
                          {row.token_settings?.token_required === false
                            ? "Not Required"
                            : fmtInr(row.token_settings?.token_amount_paise)}
                        </strong>
                        {row.token_settings?.token_required !== false &&
                          row.token_settings?.token_calculation_type === "PERCENTAGE" &&
                          row.token_settings?.token_percentage > 0 && (
                            <span className="block text-[10px] text-text-secondary">
                              {row.token_settings.token_percentage}% advance
                            </span>
                          )}
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted block">
                          Balance After Token
                        </span>
                        <strong className="text-text-primary font-extrabold tabular-nums">
                          {fmtInr(row.token_settings?.balance_amount_paise)}
                        </strong>
                        <span className="block text-[10px] text-text-secondary">
                          {row.token_settings?.token_adjustment || "PRO_RATA"} settlement
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Linked Trial Kit & PO Pills */}
                  {(row.linked_trial_order_number || row.converted_po_number) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {row.linked_trial_order_number && (
                        <button
                          type="button"
                          data-tour="po-quotes-trial-pill"
                          onClick={() => navigate("/track-status?tab=direct")}
                          className="inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-300 dark:border-amber-800/60 transition cursor-pointer"
                        >
                          <FiPackage className="w-3.5 h-3.5 shrink-0" />
                          <span>Trial Kit:</span>
                          <span className="font-mono">{row.linked_trial_order_number}</span>
                          <span className="underline ml-0.5">Track →</span>
                        </button>
                      )}
                      {row.converted_po_number && (
                        <button
                          type="button"
                          onClick={() => navigate("/po-orders")}
                          className="inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 dark:text-emerald-300 dark:border-emerald-800/60 transition cursor-pointer"
                        >
                          <FiCheckCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>PO Initiated:</span>
                          <span className="font-mono">{row.converted_po_number}</span>
                          <span className="underline ml-0.5">{t("quotes_open_pos")}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Accept Confirm Modal */}
      {acceptConfirmRow && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-border rounded-2xl w-full max-w-md p-4 sm:p-5 space-y-4 shadow-2xl my-auto">
            <h3 className="font-bold text-base text-text-primary flex items-center gap-2">
              <FiCheckCircle className="text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Confirm Accept Quote</span>
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Are you sure you want to accept PO Quote{" "}
              <strong className="font-mono text-text-primary">{acceptConfirmRow.request_id}</strong> for{" "}
              <strong className="text-text-primary">{acceptConfirmRow.kit_name || "Solar Kit"}</strong> (Qty:{" "}
              {acceptConfirmRow.commercial?.approved_quantity || acceptConfirmRow.expected_quantity})? Once accepted,
              you can proceed to Submit Token Payment.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAcceptConfirmRow(null)}
                className="px-4 py-2 rounded-xl border border-border bg-bg hover:bg-surface-hover text-text-primary text-xs font-bold cursor-pointer"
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

      {/* View Details Modal */}
      {viewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-surface border border-border rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-xs my-auto">
            <div className="p-4 sm:px-6 sm:py-4 bg-bg border-b border-border flex items-start sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-text-primary flex items-center gap-2 break-words">
                  <FiFileText className="text-amber-500 shrink-0" />
                  <span className="min-w-0">
                    PO Quote Details: <span className="font-mono">{viewModal.request_id}</span>
                  </span>
                </h3>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusCfg(viewModal.status).bg}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${getStatusCfg(viewModal.status).dot}`} />
                    {getStatusCfg(viewModal.status).label}
                  </span>
                  {viewModal.converted_po_number && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                      • PO: <span className="font-mono">{viewModal.converted_po_number}</span>
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewModal(null)}
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover transition shrink-0 cursor-pointer"
                aria-label="Close modal"
              >
                <FiX size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4 sm:space-y-5">
              {viewLoading && (
                <div className="text-[11px] text-text-muted flex items-center gap-1.5">
                  <FiRefreshCw className="animate-spin" /> Loading latest details...
                </div>
              )}

              {/* 1. EPC Submitted Details */}
              <div className="p-3.5 sm:p-4 rounded-xl border border-border bg-bg space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-text-muted">
                  Your Submitted Request (EPC)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <span className="text-text-muted block">Company</span>
                    <strong className="text-text-primary">{viewModal.company_name || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Contact Person</span>
                    <strong className="text-text-primary">{viewModal.contact_person || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Mobile / Email</span>
                    <strong className="text-text-primary break-all">
                      {viewModal.mobile || "—"} / {viewModal.email || "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">GSTIN</span>
                    <strong className="font-mono text-text-primary">{viewModal.gstin || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Kit &amp; Capacity</span>
                    <strong className="text-text-primary">
                      {viewModal.kit_name || "—"} {viewModal.kit_kw ? `(${viewModal.kit_kw} kW)` : ""}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Requested Quantity</span>
                    <strong className="text-text-primary">{viewModal.expected_quantity || 0} Kits</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Project / Tender Name</span>
                    <strong className="text-text-primary">{viewModal.project_name || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Tender Ref. No.</span>
                    <strong className="text-text-primary">{viewModal.tender_reference || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Delivery Timeline</span>
                    <strong className="text-text-primary">{viewModal.required_delivery_timeline || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Project Location</span>
                    <strong className="text-text-primary">
                      {[
                        viewModal.project_location?.district_name,
                        viewModal.project_location?.state_name,
                        viewModal.project_location?.pincode,
                      ]
                        .filter(Boolean)
                        .join(", ") || "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Submitted On</span>
                    <strong className="text-text-primary">
                      {viewModal.created_at ? new Date(viewModal.created_at).toLocaleString("en-IN") : "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Trial Kit Linked</span>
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
                      <strong className="text-text-primary">
                        {viewModal.wants_trial_kit ? "Requested alongside Quote" : "No"}
                      </strong>
                    )}
                  </div>
                  {viewModal.additional_requirements && (
                    <div className="sm:col-span-2 md:col-span-3">
                      <span className="text-text-muted block">Additional Notes</span>
                      <p className="text-text-secondary mt-0.5">{viewModal.additional_requirements}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Admin Shared Commercial Quote */}
              <div className="p-3.5 sm:p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-amber-700 dark:text-amber-300">
                  Admin Commercial Quote &amp; Price Lock
                </h4>
                {viewModal.commercial?.total_quote_value_paise > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-text-primary">
                    <div>
                      <span className="text-text-secondary block">Approved Quantity</span>
                      <strong>{viewModal.commercial.approved_quantity || viewModal.expected_quantity} Kits</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Special Locked Rate / Kit</span>
                      <strong className="tabular-nums">{fmtInr(viewModal.commercial.special_po_kit_price_paise)}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Subtotal</span>
                      <strong className="tabular-nums">{fmtInr(viewModal.commercial.subtotal_paise)}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">GST ({viewModal.commercial.gst_rate ?? 0}%)</span>
                      <strong className="tabular-nums">{fmtInr(viewModal.commercial.gst_amount_paise)}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Other Charges</span>
                      <strong className="tabular-nums">{fmtInr(viewModal.commercial.other_charges_paise)}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Total Quote Value</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {fmtInr(viewModal.commercial.total_quote_value_paise)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Price Lock Period</span>
                      <strong>{viewModal.commercial.price_lock_validity_days || 90} Days</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Valid Until</span>
                      <strong>
                        {viewModal.commercial.quote_valid_until
                          ? new Date(viewModal.commercial.quote_valid_until).toLocaleDateString("en-IN")
                          : "—"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Token Payable</span>
                      <strong className="text-amber-700 dark:text-amber-400 tabular-nums">
                        {viewModal.token_settings?.token_required === false
                          ? "Not Required"
                          : `${fmtInr(viewModal.token_settings?.token_amount_paise)}${
                              viewModal.token_settings?.token_percentage
                                ? ` (${viewModal.token_settings.token_percentage}%)`
                                : ""
                            }`}
                      </strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Balance After Token</span>
                      <strong className="tabular-nums">{fmtInr(viewModal.token_settings?.balance_amount_paise)}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Settlement Mode</span>
                      <strong>{viewModal.token_settings?.token_adjustment || "PRO_RATA"}</strong>
                    </div>
                    <div>
                      <span className="text-text-secondary block">Revision</span>
                      <strong>v{viewModal.revision_count || 1}</strong>
                    </div>
                    {viewModal.commercial.admin_notes && (
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-text-secondary block">Admin Remarks / Notes</span>
                        <p className="text-text-primary mt-0.5">{viewModal.commercial.admin_notes}</p>
                      </div>
                    )}
                    {viewModal.commercial.terms_and_conditions && (
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-text-secondary block">Terms &amp; Conditions</span>
                        <p className="text-text-primary mt-0.5 whitespace-pre-line">
                          {viewModal.commercial.terms_and_conditions}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-text-secondary">Admin has not shared commercial pricing for this request yet.</p>
                )}
              </div>

              {/* 3. Token Payment Transactions */}
              <div className="p-3.5 sm:p-4 rounded-xl border border-border bg-bg/50 space-y-3">
                <h4 className="font-black uppercase tracking-wider text-[10px] text-text-muted flex items-center gap-1.5">
                  <FiCreditCard /> Submitted Token Payment(s) ({viewModal.transactions?.length || 0})
                </h4>
                {!viewModal.transactions || viewModal.transactions.length === 0 ? (
                  <p className="text-text-secondary">No token payment submitted yet.</p>
                ) : (
                  viewModal.transactions.map((tx) => (
                    <div
                      key={tx._id}
                      className="p-3 rounded-lg bg-surface border border-border space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-text-primary break-all">
                          UTR: <span className="font-mono">{tx.utr_number}</span> •{" "}
                          <span className="tabular-nums">{fmtInr(tx.amount_paise)}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${getTxBadgeClass(tx.verification_status)}`}
                        >
                          {tx.verification_status}
                        </span>
                      </div>
                      <div className="text-text-secondary">
                        Mode: {tx.payment_mode} • Bank: {tx.bank_name || "—"} • Date:{" "}
                        {tx.payment_date ? new Date(tx.payment_date).toLocaleString("en-IN") : "—"}
                      </div>
                      {tx.remarks && <div className="text-text-secondary">Remarks: {tx.remarks}</div>}
                      {tx.verification_notes && (
                        <div className="text-text-primary">
                          <strong>Admin Note:</strong> {tx.verification_notes}
                        </div>
                      )}
                      {tx.proof_url && (
                        <a
                          href={tx.proof_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-bold hover:underline pt-1"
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
                <div className="p-3.5 sm:p-4 rounded-xl border border-border space-y-2">
                  <h4 className="font-black uppercase tracking-wider text-[10px] text-text-muted flex items-center gap-1.5">
                    <FiClock /> Activity Timeline
                  </h4>
                  {viewModal.audit_logs.map((log) => (
                    <div
                      key={log._id}
                      className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-3 py-1.5 border-b border-border last:border-b-0"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-text-primary">{log.action?.replace(/_/g, " ")}</span>
                        {log.note && <p className="text-text-secondary mt-0.5 break-words">{log.note}</p>}
                      </div>
                      <div className="sm:text-right text-[10px] text-text-muted shrink-0">
                        <div>{log.actor_name || log.actor_role}</div>
                        <div>{log.created_at ? new Date(log.created_at).toLocaleString("en-IN") : ""}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 sm:px-6 sm:py-3 border-t border-border bg-bg flex flex-wrap justify-between items-center gap-2">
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
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-hover text-text-primary font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Token Payment Modal */}
      {payModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitToken}
            className="bg-surface border border-border rounded-2xl max-w-md w-full max-h-[92vh] flex flex-col text-xs shadow-2xl overflow-hidden my-auto"
          >
            <div className="p-4 sm:px-6 sm:py-4 border-b border-border bg-bg flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-text-primary flex items-center gap-2">
                  <FiCreditCard className="text-amber-500 shrink-0" />
                  <span className="truncate">Submit Token Payment</span>
                </h3>
                <p className="text-[11px] font-mono text-text-muted mt-0.5">{payModal.request_id}</p>
              </div>
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover shrink-0 cursor-pointer"
                aria-label="Close modal"
              >
                <FiX size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
              <div className="p-3 rounded-xl bg-bg border border-border space-y-1.5 text-text-secondary">
                <div className="flex justify-between gap-2">
                  <span className="min-w-0">Locked Rate / Kit:</span>
                  <strong className="text-text-primary text-right shrink-0 tabular-nums">
                    {fmtInr(payModal.commercial?.special_po_kit_price_paise)} (+{payModal.commercial?.gst_rate ?? 0}% GST)
                  </strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="min-w-0">
                    Total Quote ({payModal.commercial?.approved_quantity || payModal.expected_quantity} Kits):
                  </span>
                  <strong className="text-text-primary text-right shrink-0 tabular-nums">
                    {fmtInr(payModal.commercial?.total_quote_value_paise)}
                  </strong>
                </div>
                <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-400">
                  <span className="min-w-0 font-semibold">Token to Pay Now:</span>
                  <strong className="text-right shrink-0 tabular-nums">
                    {fmtInr(payModal.token_settings?.token_amount_paise)}
                  </strong>
                </div>
                <div className="flex justify-between gap-2 border-t border-border pt-1.5">
                  <span className="min-w-0">Remaining Balance:</span>
                  <strong className="text-text-primary text-right shrink-0 tabular-nums">
                    {fmtInr(payModal.token_settings?.balance_amount_paise)}
                  </strong>
                </div>
              </div>

              <div>
                <label className="font-bold text-text-primary block mb-1">UTR / Transaction Reference *</label>
                <input
                  required
                  placeholder="Enter bank UTR / reference number"
                  value={payForm.utr_number}
                  onChange={(e) => setPayForm({ ...payForm, utr_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-text-primary block mb-1">Payment Mode</label>
                  <select
                    value={payForm.payment_mode}
                    onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-text-primary focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="IMPS">IMPS</option>
                    <option value="UPI">UPI</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-text-primary block mb-1">Bank Name</label>
                  <input
                    placeholder="e.g. HDFC Bank"
                    value={payForm.bank_name}
                    onChange={(e) => setPayForm({ ...payForm, bank_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-text-primary block mb-1">Remarks (Optional)</label>
                <textarea
                  rows={2}
                  placeholder="Any transfer note or reference details for Admin..."
                  value={payForm.remarks}
                  onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
                />
              </div>

              <div>
                <label className="font-bold text-text-primary block mb-1">Payment Proof (Image / PDF)</label>
                <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-dashed border-border bg-bg hover:bg-surface-hover cursor-pointer transition">
                  <span className="flex items-center gap-2 text-text-secondary min-w-0">
                    <FiUpload className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="truncate">
                      {payForm.proofFile ? payForm.proofFile.name : "Choose receipt image or PDF..."}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 shrink-0">Browse</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setPayForm({ ...payForm, proofFile: e.target.files?.[0] || null })}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="p-4 sm:px-6 sm:py-3 border-t border-border bg-bg flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-hover text-text-primary font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {submitting ? "Submitting..." : "Submit Token"}
              </button>
            </div>
          </form>
        </div>
      )}

      <GuidedSpotlightTour
        tourId="po_quotes"
        steps={PO_QUOTES_TOUR_STEPS}
        open={tourOpen}
        onOpenChange={setTourOpen}
        ready={!loading}
        delayMs={850}
      />
    </div>
  );
}
