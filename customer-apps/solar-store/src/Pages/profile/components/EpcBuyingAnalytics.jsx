import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import {
  FiShoppingBag,
  FiTrendingUp,
  FiCalendar,
  FiClock,
  FiCheckCircle,
  FiXCircle,
  FiAlertCircle,
  FiFileText,
  FiShoppingCart,
  FiZap,
  FiLayers,
  FiRefreshCw,
  FiArrowUpRight,
  FiActivity,
  FiPercent,
  FiBox,
  FiAward,
  FiInfo,
} from "react-icons/fi";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  AreaChart,
  Area,
  CartesianGrid,
  Cell,
  Legend,
} from "recharts";
import { useLanguage } from "@/i18n/LanguageContext";

// INR formatting helper
function formatINR(amount) {
  if (amount == null || isNaN(amount)) return "₹0";
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}

export default function EpcBuyingAnalytics() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Filters
  const [dateRange, setDateRange] = useState("all"); // '30d' | '90d' | '12m' | 'all'
  const [orderTypeFilter, setOrderTypeFilter] = useState("all"); // 'all' | 'loose_order' | 'po_order' | 'trial_order'

  const fetchAnalytics = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setErrorMsg("");
      const res = await axiosInstance.get("/india/v1/shop/epc/analytics", {
        params: { range: dateRange, order_type: orderTypeFilter },
      });
      if (res.data?.success) {
        setAnalytics(res.data.data);
      } else if (!silent) {
        setErrorMsg(res.data?.message || t("ba_err_load"));
      }
    } catch (err) {
      console.error("Failed to load EPC analytics:", err);
      if (!silent) {
        setErrorMsg(
          err.response?.data?.message ||
          t("ba_err_conn")
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateRange, orderTypeFilter]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useSmartAutoRefresh(["orders", "quotes", "accounts", "epcs", "kits"], () => {
    fetchAnalytics(true);
  });

  if (loading && !analytics) {
    return (
      <div className="space-y-6 animate-pulse p-4">
        <div className="h-10 bg-slate-200 dark:bg-slate-800 rounded-xl w-72" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl" />
          <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl" />
          <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl" />
        </div>
        <div className="h-80 bg-slate-200 dark:bg-slate-800 rounded-2xl" />
      </div>
    );
  }

  const {
    epc_type = {},
    last_purchase = {},
    capacity_analytics = {},
    buying_frequency = {},
    quotations = {},
    po_orders = {},
    total_orders_summary = {},
    cart_activity = {},
    monthly_trends = [],
  } = analytics || {};

  const mostPurchased = capacity_analytics.most_purchased;
  const capacityBreakdown = capacity_analytics.breakdown || [];

  // Color mapping for buying frequency classifications
  const frequencyBadgeColors = {
    "Very Frequent": "bg-emerald-500/15 text-emerald-600 border-emerald-400/30",
    Frequent: "bg-teal-500/15 text-teal-600 border-teal-400/30",
    Regular: "bg-blue-500/15 text-blue-600 border-blue-400/30",
    Occasional: "bg-amber-500/15 text-amber-600 border-amber-400/30",
    "New EPC": "bg-purple-500/15 text-purple-600 border-purple-400/30",
  };

  const frequencyLabelMap = {
    "Very Frequent": t("ba_freq_very"),
    Frequent: t("ba_freq_freq"),
    Regular: t("ba_freq_reg"),
    Occasional: t("ba_freq_occ"),
    "New EPC": t("ba_freq_new"),
  };
  const BAR_COLORS = [
    "#253880",
    "#F49222",
    "#0575B8",
    "#10B981",
    "#8B5CF6",
    "#EC4899",
    "#6366F1",
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* ── TOP FILTER BAR: Date Ranges & Order Type Selector ────────────── */}
      <div className="bg-surface rounded-2xl p-4 border border-border shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Date Range Selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-text-secondary uppercase tracking-wider mr-1">
            {t("ba_period")}
          </span>
          {[
            { id: "all", label: t("ba_range_all") },
            { id: "30d", label: t("ba_range_30d") },
            { id: "90d", label: t("ba_range_90d") },
            { id: "12m", label: t("ba_range_12m") },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setDateRange(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer ${dateRange === tab.id
                ? "bg-primary text-white shadow-xs"
                : "bg-surface hover:bg-surface-hover text-text-secondary border border-border"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Order Type Filter & Refresh */}
        <div className="flex items-center gap-2 flex-wrap justify-between md:justify-end">
          <div className="flex items-center gap-1.5 bg-surface-hover p-1 rounded-xl border border-border">
            {[
              { id: "all", label: t("ba_all_orders") },
              { id: "loose_order", label: t("ba_loose") },
              { id: "po_order", label: t("ba_po_orders") },
              { id: "trial_order", label: t("ba_trial") },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setOrderTypeFilter(f.id)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${orderTypeFilter === f.id
                  ? "bg-surface text-primary shadow-xs"
                  : "text-text-muted hover:text-text-primary"
                  }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            onClick={fetchAnalytics}
            title={t("ba_refresh_title")}
            className="p-2 rounded-xl text-text-secondary hover:text-primary hover:bg-surface-hover border border-border cursor-pointer transition-all"
          >
            <FiRefreshCw
              size={15}
              className={loading ? "animate-spin text-primary" : ""}
            />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-danger-soft border border-danger/20 text-danger flex items-center gap-3 text-sm">
          <FiAlertCircle size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ── SECTION B: BUYING BEHAVIOR HIGHLIGHTS ──────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <FiActivity className="text-primary text-lg" />
          <h2 className="text-base font-extrabold text-text-primary tracking-tight">
            {t("ba_highlights_heading")}
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Card 1: Most Frequently Purchased Kit Capacity (Feature 1) */}
          <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider">
                  {t("ba_most_purchased")}
                </span>
                <span className="p-2 rounded-xl bg-primary/10 text-primary">
                  <FiZap size={18} />
                </span>
              </div>

              {mostPurchased ? (
                <div className="mt-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black text-text-primary">
                      {mostPurchased.capacity}
                    </span>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/20">
                      {t("ba_rank_1")}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted mt-1">
                    {t("ba_combo_capacity")}
                  </p>

                  <div className="mt-4 pt-3 border-t border-border/60 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-text-muted">{t("ba_order_freq")}</span>
                      <p className="font-extrabold text-text-primary mt-0.5">
                        {t("ba_n_orders", { count: mostPurchased.order_frequency })}
                      </p>
                    </div>
                    <div>
                      <span className="text-text-muted">{t("ba_total_units")}</span>
                      <p className="font-extrabold text-text-primary mt-0.5">
                        {t("ba_n_kits_kw", { qty: mostPurchased.total_quantity, kw: mostPurchased.total_kw })}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-text-muted text-xs">
                  {t("ba_no_records")}
                </div>
              )}
            </div>

            {capacity_analytics.top_three?.length > 1 && (
              <div className="mt-4 pt-3 border-t border-border flex items-center gap-1.5 text-[11px] text-text-muted">
                <span>{t("ba_top_caps")}</span>
                {capacity_analytics.top_three.map((c, i) => (
                  <span
                    key={c}
                    className="font-bold text-text-primary px-2 py-0.5 rounded-md bg-surface-hover border border-border"
                  >
                    #{i + 1} {c}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Card 2: EPC Buying Frequency (Feature 4) */}
          <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider">
                  {t("ba_buying_freq")}
                </span>
                <span className="p-2 rounded-xl bg-accent/10 text-accent">
                  <FiTrendingUp size={18} />
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black border ${frequencyBadgeColors[buying_frequency.classification] ||
                    "bg-surface-hover text-text-primary border-border"
                    }`}
                >
                  {frequencyLabelMap[buying_frequency.classification] || buying_frequency.classification || t("ba_freq_new")}
                </span>
                {buying_frequency.avg_interval_days != null && (
                  <span className="text-xs font-semibold text-text-muted">
                    {t("ba_every_days", { days: buying_frequency.avg_interval_days })}
                  </span>
                )}
              </div>
              <p className="text-xs text-text-muted mt-1.5">
                {t("ba_freq_desc")}
              </p>

              <div className="mt-4 pt-3 border-t border-border/60 grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-xs">
                <div className="bg-surface-hover p-2 rounded-xl">
                  <span className="text-[10px] text-text-muted block font-semibold">
                    {t("ba_last_30d")}
                  </span>
                  <span className="text-sm font-black text-text-primary">
                    {buying_frequency.purchases_last_30d || 0}
                  </span>
                </div>
                <div className="bg-surface-hover p-2 rounded-xl">
                  <span className="text-[10px] text-text-muted block font-semibold">
                    {t("ba_last_90d")}
                  </span>
                  <span className="text-sm font-black text-text-primary">
                    {buying_frequency.purchases_last_90d || 0}
                  </span>
                </div>
                <div className="bg-surface-hover p-2 rounded-xl">
                  <span className="text-[10px] text-text-muted block font-semibold">
                    {t("ba_last_12m")}
                  </span>
                  <span className="text-sm font-black text-text-primary">
                    {buying_frequency.purchases_last_12m || 0}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px] text-text-muted">
              <span>{t("ba_peak_month")}</span>
              <span className="font-extrabold text-text-primary">
                {buying_frequency.most_active_month || t("ba_na")}
              </span>
            </div>
          </div>

          {/* Card 3: Last Purchase (Feature 3) */}
          <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider">
                  {t("ba_last_purchase")}
                </span>
                <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600">
                  <FiClock size={18} />
                </span>
              </div>

              {last_purchase.has_purchased ? (
                <div className="mt-3">
                  <div className="text-2xl font-black text-text-primary">
                    {last_purchase.days_ago === 0
                      ? t("ba_today")
                      : t("ba_days_ago", {
                        count: last_purchase.days_ago,
                        unit: last_purchase.days_ago === 1 ? t("ba_day_sing") : t("ba_day_plur"),
                      })}
                  </div>
                  <p className="text-xs text-text-muted mt-1 flex items-center gap-1.5">
                    <FiCalendar size={13} className="text-text-muted" />
                    <span>{last_purchase.formatted_date}</span>
                  </p>

                  <div className="mt-4 pt-3 border-t border-border/60 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted">{t("ba_order_number")}</span>
                      <span className="font-mono font-bold text-text-primary">
                        {last_purchase.order_number || t("ba_na")}
                      </span>
                    </div>
                    {last_purchase.capacity && (
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">{t("ba_kit_capacity")}</span>
                        <span className="font-bold text-primary">
                          {last_purchase.capacity}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-text-muted text-xs">
                  <FiShoppingBag className="mx-auto mb-2 text-2xl text-text-muted opacity-50" />
                  <p className="font-bold">{t("ba_no_purchases_title")}</p>
                  <p className="text-[11px] mt-0.5">
                    {t("ba_no_purchases_sub")}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-border flex items-center justify-between">
              <button
                onClick={() => navigate("/order-status")}
                className="text-primary hover:text-primary-hover font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                <span>{t("ba_track_orders")}</span>
                <FiArrowUpRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── SECTION C & G: TOTAL ORDERS & PO ORDERS OVERVIEW (Features 7 & 8) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Total Orders Matrix (Feature 8) */}
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
                {t("ba_total_orders_eyebrow")}
              </span>
              <h3 className="text-lg font-black text-text-primary mt-0.5">
                {t("ba_orders_kw_title", { count: total_orders_summary.total_orders || 0, kw: total_orders_summary.total_kw || 0 })}
              </h3>
            </div>
            <button
              onClick={() => navigate("/order-status")}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>{t("ba_view_all")}</span>
              <FiArrowUpRight size={13} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="bg-surface-hover p-3 rounded-xl border border-border/70">
              <span className="text-[11px] text-text-muted font-bold block">
                {t("ba_loose_orders")}
              </span>
              <span className="text-xl font-black text-text-primary mt-0.5 block">
                {total_orders_summary.loose_orders || 0}
              </span>
              <span className="text-[10px] text-text-muted">{t("ba_standard_runs")}</span>
            </div>

            <div className="bg-surface-hover p-3 rounded-xl border border-border/70">
              <span className="text-[11px] text-text-muted font-bold block">
                {t("ba_po_orders")}
              </span>
              <span className="text-xl font-black text-primary mt-0.5 block">
                {total_orders_summary.po_orders || 0}
              </span>
              <span className="text-[10px] text-text-muted">{t("ba_quota_bookings")}</span>
            </div>

            <div className="bg-surface-hover p-3 rounded-xl border border-border/70">
              <span className="text-[11px] text-text-muted font-bold block">
                {t("ba_trial_orders")}
              </span>
              <span className="text-xl font-black text-accent mt-0.5 block">
                {total_orders_summary.trial_orders || 0}
              </span>
              <span className="text-[10px] text-text-muted">{t("ba_pilot_inst")}</span>
            </div>
          </div>

          <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-text-secondary flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                {t("ba_ongoing")} <b>{total_orders_summary.ongoing || 0}</b>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {t("ba_completed")} <b>{total_orders_summary.completed || 0}</b>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                {t("ba_cancelled")} <b>{total_orders_summary.cancelled || 0}</b>
              </span>
            </div>

            <div className="font-extrabold text-text-primary">
              {t("ba_total_spend")} {formatINR(total_orders_summary.total_spend_rupees)}
            </div>
          </div>
        </div>

        {/* PO Orders Analytics (Feature 7) */}
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
                  {t("ba_po_eyebrow")}
                </span>
                <h3 className="text-lg font-black text-text-primary mt-0.5">
                  {t("ba_po_commitments", { count: po_orders.total_po || 0 })}
                </h3>
              </div>
              <button
                onClick={() => navigate("/po-orders")}
                className="text-xs font-bold text-accent hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>{t("ba_po_history")}</span>
                <FiArrowUpRight size={13} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-400/20 text-blue-700 dark:text-blue-300">
                <span className="text-[11px] font-bold block">{t("ba_ongoing_po")}</span>
                <span className="text-xl font-black mt-0.5 block">
                  {po_orders.ongoing_po || 0}
                </span>
                <span className="text-[10px] opacity-80">{t("ba_in_delivery")}</span>
              </div>

              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/20 text-emerald-700 dark:text-emerald-300">
                <span className="text-[11px] font-bold block">{t("ba_completed_po")}</span>
                <span className="text-xl font-black mt-0.5 block">
                  {po_orders.completed_po || 0}
                </span>
                <span className="text-[10px] opacity-80">{t("ba_fully_delivered")}</span>
              </div>

              <div className="p-3 rounded-xl bg-slate-500/10 border border-slate-400/20 text-slate-700 dark:text-slate-300">
                <span className="text-[11px] font-bold block">{t("ba_cancelled_po")}</span>
                <span className="text-xl font-black mt-0.5 block">
                  {po_orders.cancelled_po || 0}
                </span>
                <span className="text-[10px] opacity-80">{t("ba_archived_refunded")}</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-text-secondary flex-wrap gap-2">
            <div>
              {t("ba_total_po_units")} <b>{t("ba_n_kits", { count: po_orders.total_quantity || 0 })}</b> (
              {po_orders.total_capacity_kw || 0} kW)
            </div>
            <div className="font-extrabold text-primary">
              {t("ba_po_value")} {formatINR(po_orders.total_value_rupees)}
            </div>
          </div>
        </div>
      </div>

      {/* ── SECTION D: QUOTATIONS PERFORMANCE & CONVERSION (Feature 5) ─────── */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div>
            <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
              {t("ba_quote_funnel")}
            </span>
            <h3 className="text-lg font-black text-text-primary mt-0.5">
              {t("ba_quotes_ratio")}
            </h3>
          </div>
          <button
            onClick={() => navigate("/my-quotes")}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>{t("ba_view_all_quotes")}</span>
            <FiArrowUpRight size={13} />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_total_quotes")}
            </span>
            <span className="text-2xl font-black text-text-primary mt-1 block">
              {quotations.total_generated || 0}
            </span>
            <span className="text-[11px] text-text-muted">{t("ba_issued_epc")}</span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_converted_quotes")}
            </span>
            <span className="text-2xl font-black text-emerald-600 mt-1 block">
              {quotations.total_converted || 0}
            </span>
            <span className="text-[11px] text-emerald-600/80 font-semibold">
              {t("ba_converted_orders")}
            </span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_conv_rate")}
            </span>
            <span className="text-2xl font-black text-primary mt-1 block">
              {quotations.conversion_rate_pct != null
                ? `${quotations.conversion_rate_pct}%`
                : t("ba_na")}
            </span>
            <span className="text-[11px] text-text-muted">{t("ba_conv_eligible")}</span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_pending_expired")}
            </span>
            <span className="text-2xl font-black text-amber-600 mt-1 block">
              {quotations.pending || 0}{" "}
              <span className="text-xs text-text-muted font-normal">
                {t("ba_exp_short", { count: quotations.expired || 0 })}
              </span>
            </span>
            <span className="text-[11px] text-text-muted">{t("ba_active_pipeline")}</span>
          </div>
        </div>

        {/* Conversion Progress Bar */}
        <div>
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1.5 font-bold">
            <span>{t("ba_pipeline_dist")}</span>
            <span>
              {t("ba_converted_of", {
                conv: quotations.total_converted || 0,
                total: quotations.total_generated || 0,
                pct: quotations.conversion_rate_pct || 0,
              })}
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
            <div
              style={{
                width: `${Math.min(100, quotations.conversion_rate_pct || 0)}%`,
              }}
              className="bg-emerald-500 h-full transition-all duration-500"
              title={t("ba_converted_lbl", { count: quotations.total_converted || 0 })}
            />
            <div
              style={{
                width: `${quotations.total_generated > 0
                  ? ((quotations.pending || 0) / quotations.total_generated) *
                  100
                  : 0
                  }%`,
              }}
              className="bg-blue-400 h-full transition-all duration-500"
              title={t("ba_pending_neg_lbl", { count: quotations.pending || 0 })}
            />
            <div
              style={{
                width: `${quotations.total_generated > 0
                  ? ((quotations.expired || 0) / quotations.total_generated) *
                  100
                  : 0
                  }%`,
              }}
              className="bg-amber-400 h-full transition-all duration-500"
              title={t("ba_expired_lbl", { count: quotations.expired || 0 })}
            />
          </div>
          <div className="flex items-center gap-4 text-[11px] text-text-muted mt-2 font-semibold">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              {t("ba_converted_lbl", { count: quotations.total_converted || 0 })}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-400" />
              {t("ba_pending_neg_lbl", { count: quotations.pending || 0 })}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              {t("ba_expired_lbl", { count: quotations.expired || 0 })}
            </span>
          </div>
        </div>
      </div>

      {/* ── SECTION E: ADD TO CART ATTEMPTS (Feature 6) ────────────────────── */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div>
            <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
              {t("ba_cart_tracking")}
            </span>
            <h3 className="text-lg font-black text-text-primary mt-0.5">
              {t("ba_add_to_cart_act")}
            </h3>
          </div>
          <span className="text-[11px] px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 font-bold flex items-center gap-1">
            <FiInfo size={12} />
            <span>{t("ba_telemetry_active")}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_total_attempts")}
            </span>
            <span className="text-2xl font-black text-text-primary mt-1 block">
              {cart_activity.total_attempts || 0}
            </span>
            <span className="text-[11px] text-text-muted">{t("ba_total_clicks")}</span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_successful_adds")}
            </span>
            <span className="text-2xl font-black text-emerald-600 mt-1 block">
              {cart_activity.successful_attempts || 0}
            </span>
            <span className="text-[11px] text-emerald-600/80 font-semibold">
              {t("ba_stock_reserved")}
            </span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_failed_attempts")}
            </span>
            <span className="text-2xl font-black text-rose-500 mt-1 block">
              {cart_activity.failed_attempts || 0}
            </span>
            <span className="text-[11px] text-text-muted">{t("ba_moq_stock_out")}</span>
          </div>

          <div className="bg-surface-hover p-4 rounded-xl border border-border">
            <span className="text-xs text-text-muted font-bold block">
              {t("ba_most_added_kit")}
            </span>
            <span className="text-xl font-black text-accent mt-1 block truncate">
              {cart_activity.most_added_capacity || t("ba_na")}
            </span>
            <span className="text-[11px] text-text-muted">
              {t("ba_unique_prods", { count: cart_activity.unique_products || 0 })}
            </span>
          </div>
        </div>
      </div>

      {/* ── SECTION F: INTERACTIVE VISUAL CHARTS (Features 1, 4, 8) ────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Capacity-Wise Purchase Frequency Bar Chart (Feature 1) */}
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
                {t("ba_cap_popularity")}
              </span>
              <h3 className="text-base font-extrabold text-text-primary mt-0.5">
                {t("ba_freq_by_cap")}
              </h3>
            </div>
            <span className="text-xs text-text-muted font-semibold">
              {orderTypeFilter === "all"
                ? t("ba_all_orders")
                : orderTypeFilter === "loose_order"
                  ? t("ba_loose")
                  : orderTypeFilter === "po_order"
                    ? t("ba_po_orders")
                    : t("ba_trial")}
            </span>
          </div>

          {capacityBreakdown.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={capacityBreakdown}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} vertical={false} />
                  <XAxis
                    dataKey="capacity"
                    tick={{ fontSize: 11, fill: "var(--color-text-secondary, #64748b)" }}
                    axisLine={{ stroke: "var(--color-border, #e5e7eb)" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--color-text-secondary, #64748b)" }}
                    axisLine={{ stroke: "var(--color-border, #e5e7eb)" }}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-surface, #ffffff)",
                      border: "1px solid var(--color-border, #e5e7eb)",
                      borderRadius: "12px",
                      fontSize: "12px",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                    }}
                    formatter={(val, name, item) => [
                      t("ba_tt_orders_freq", {
                        val,
                        qty: item.payload.total_quantity,
                        kw: item.payload.total_kw,
                      }),
                      t("ba_tt_order_freq_lbl"),
                    ]}
                  />
                  <Bar
                    dataKey="order_frequency"
                    radius={[8, 8, 0, 0]}
                    name="Orders"
                  >
                    {capacityBreakdown.map((_, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={BAR_COLORS[idx % BAR_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-text-muted text-xs">
              <FiBox className="text-3xl mb-2 opacity-40" />
              <span>{t("ba_no_kit_sel")}</span>
            </div>
          )}
        </div>

        {/* Chart 2: Monthly Purchasing Trends Area Chart (Feature 4) */}
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block">
                {t("ba_hist_trends")}
              </span>
              <h3 className="text-base font-extrabold text-text-primary mt-0.5">
                {t("ba_trailing_12m")}
              </h3>
            </div>
            <span className="text-xs text-text-muted font-semibold">
              {t("ba_monthly_vol")}
            </span>
          </div>

          {monthly_trends.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={monthly_trends}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="colorOrders" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#253880" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#253880" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorKw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F49222" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#F49222" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 10, fill: "var(--color-text-secondary, #64748b)" }}
                    axisLine={{ stroke: "var(--color-border, #e5e7eb)" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--color-text-secondary, #64748b)" }}
                    axisLine={{ stroke: "var(--color-border, #e5e7eb)" }}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-surface, #ffffff)",
                      border: "1px solid var(--color-border, #e5e7eb)",
                      borderRadius: "12px",
                      fontSize: "12px",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                    }}
                    formatter={(val, name) => [
                      name === "orders" ? t("ba_tt_orders_count", { val }) : `${val} kW`,
                      name === "orders" ? t("ba_tt_order_count_lbl") : t("ba_tt_solar_cap_lbl"),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="orders"
                    stroke="#253880"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorOrders)"
                    name="orders"
                  />
                  <Area
                    type="monotone"
                    dataKey="kw"
                    stroke="#F49222"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorKw)"
                    name="kw"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-text-muted text-xs">
              <FiCalendar className="text-3xl mb-2 opacity-40" />
              <span>{t("ba_no_trends")}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}