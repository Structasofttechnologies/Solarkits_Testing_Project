import { useState, useEffect, useCallback, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import axios from "axios";
import {
  FaShoppingCart, FaUsers, FaBoxOpen, FaWarehouse, FaExclamationTriangle,
  FaCheckCircle, FaSyncAlt, FaDownload, FaExternalLinkAlt, FaCog, FaShieldAlt,
  FaTruck, FaTags, FaFileInvoiceDollar, FaClipboardList, FaBolt, FaHistory
} from "react-icons/fa";
import PageHeader from "@/components/PageHeader";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL;
const STORE_URL = import.meta.env.VITE_STORE_URL || "https://store.solarkits.in";

export default function Home() {
  const { countryName } = useParams();
  const navigate = useNavigate();
  const activeCountry = (countryName || "india").toLowerCase();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({
    state_id: "",
    cluster_id: "",
    district_id: "",
    epc_type: "",
    epc_status: "",
    warehouse_id: "",
    category_id: "",
    kit_id: "",
    order_type: "",
    date_preset: "30d"
  });
  const [showcaseFilter, setShowcaseFilter] = useState("all");
  const [issueFilterCat, setIssueFilterCat] = useState("all");
  const [issueModal, setIssueModal] = useState(null);
  const [issueForm, setIssueForm] = useState({ status: "under_review", assigned_to: "", resolution_remarks: "" });
  const [savingIssue, setSavingIssue] = useState(false);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const res = await axios.get(
        `${API_URL}/solarshop/operational-dashboard?${qs.toString()}`,
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        setData(res.data);
      }
    } catch (err) {
      console.error("Failed to fetch operational dashboard:", err);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handleResetFilters = () => {
    setFilters({
      state_id: "",
      cluster_id: "",
      district_id: "",
      epc_type: "",
      epc_status: "",
      warehouse_id: "",
      category_id: "",
      kit_id: "",
      order_type: "",
      date_preset: "30d"
    });
  };

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ["Metric", "Value"],
      ["Daily Sales (INR)", data.header?.daily_sales || 0],
      ["Active EPCs", data.header?.active_epcs || 0],
      ["Active Orders", data.header?.active_orders || 0],
      ["Store Health (%)", data.header?.store_health_pct || 0],
      ...Object.entries(data.kpis || {}).map(([k, v]) => [k, v])
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `solarkits-operational-report-${activeCountry}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveIssueAction = async (e) => {
    e.preventDefault();
    if (!issueModal) return;
    setSavingIssue(true);
    try {
      await axios.post(
        `${API_URL}/solarshop/operational-dashboard/issues/action`,
        {
          issue_key: issueModal.issue_key,
          category: issueModal.category,
          severity: issueModal.severity,
          ...issueForm
        },
        { headers: authHeaderObj() }
      );
      setIssueModal(null);
      await fetchDashboard();
    } catch (err) {
      console.error("Failed to update issue:", err);
    } finally {
      setSavingIssue(false);
    }
  };

  const headerStats = useMemo(() => {
    const h = data?.header || {};
    return [
      { label: "Daily Sales", value: `₹${Number(h.daily_sales || 0).toLocaleString("en-IN")}`, sub: "Today" },
      { label: "Active EPCs", value: h.active_epcs ?? 0, sub: "Verified & active" },
      { label: "Total Orders", value: h.active_orders ?? 0, sub: "Online & offline" },
      { label: "Store Health", value: `${h.store_health_pct ?? 0}%`, sub: `${h.urgent_issues_count ?? 0} urgent issues` }
    ];
  }, [data]);

  const kpiCards = useMemo(() => {
    const k = data?.kpis || {};
    return [
      { label: "Total Active Kits", value: k.total_active_kits ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/combo-kits` },
      { label: "Store Visible Kits", value: k.store_visible_kits ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/combo-kits` },
      { label: "Kits Not Visible", value: k.kits_not_visible ?? 0, warn: (k.kits_not_visible ?? 0) > 0, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
      { label: "Active Kit Variants", value: k.active_kit_variants ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/combo-kit-variants` },
      { label: "BOS Kit Groups", value: k.bos_kit_groups ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/bos-kits` },
      { label: "Cluster Authorized Kits", value: k.cluster_authorized_kits ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/combo-kits` },
      { label: "Active Warehouses", value: k.active_warehouses ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
      { label: "Out of Stock Kits", value: k.out_of_stock_kits ?? 0, warn: (k.out_of_stock_kits ?? 0) > 0, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
      { label: "Low Stock Kits", value: k.low_stock_kits ?? 0, warn: (k.low_stock_kits ?? 0) > 0, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
      { label: "Pending Kit Activations", value: k.pending_kit_activations ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
      { label: "Active EPCs", value: k.active_epcs ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/approve-new-epc` },
      { label: "Pending EPC Approvals", value: k.pending_epc_approvals ?? 0, warn: (k.pending_epc_approvals ?? 0) > 0, path: `/admin-panel/solar-shop/${activeCountry}/approve-new-epc` },
      { label: "Pending Orders", value: k.pending_orders ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/loose-orders` },
      { label: "Delivery Pending", value: k.delivery_pending ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/delivery-management` },
      { label: "Pending Quotations", value: k.pending_quotations ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/po-orders` },
      { label: "Checkout Reservations", value: k.checkout_reservations ?? 0, path: `/admin-panel/solar-shop/${activeCountry}/order-management-settings/checkout-cart` }
    ];
  }, [data, activeCountry]);

  const filteredIssues = useMemo(() => {
    const list = data?.urgent_issues || [];
    if (issueFilterCat === "all") return list;
    return list.filter((i) => i.category === issueFilterCat);
  }, [data, issueFilterCat]);

  const filteredShowcase = useMemo(() => {
    const list = data?.kit_showcase || [];
    if (showcaseFilter === "all") return list;
    if (showcaseFilter === "ready") return list.filter((k) => k.readiness_status === "Ready to Showcase");
    if (showcaseFilter === "attention") return list.filter((k) => k.readiness_status === "Needs Attention");
    if (showcaseFilter === "blocked") return list.filter((k) => k.readiness_status === "Blocked");
    if (showcaseFilter === "hidden") return list.filter((k) => !k.is_visible);
    if (showcaseFilter === "missing_images") return list.filter((k) => !k.has_images);
    if (showcaseFilter === "missing_pricing") return list.filter((k) => !k.has_pricing);
    return list;
  }, [data, showcaseFilter]);

  const shortcuts = [
    { label: "Kit & Variant Settings", icon: FaBoxOpen, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/combo-kits` },
    { label: "BOS Management", icon: FaClipboardList, path: `/admin-panel/solar-shop/${activeCountry}/combokit-configurations/bos-kits` },
    { label: "Cluster Management", icon: FaShieldAlt, path: `/admin-panel/solar-shop/${activeCountry}/order-management-settings/cluster-routing` },
    { label: "Warehouse Settings", icon: FaWarehouse, path: `/admin-panel/solar-shop/${activeCountry}/warehouse-kit-activations` },
    { label: "Pricing & Margin", icon: FaTags, path: `/admin-panel/solar-shop/${activeCountry}/company-margin` },
    { label: "EPC Management", icon: FaUsers, path: `/admin-panel/solar-shop/${activeCountry}/approve-new-epc` },
    { label: "Offers & Coupons", icon: FaBolt, path: `/admin-panel/solar-shop/${activeCountry}/order-management-settings/offers` },
    { label: "Add-to-Cart Leads", icon: FaShoppingCart, path: "/admin-panel/solar-shop/sales-leads/add-to-cart" },
    { label: "Delivery Settings", icon: FaTruck, path: `/admin-panel/solar-shop/${activeCountry}/delivery-management` },
    { label: "Accounting & GST", icon: FaFileInvoiceDollar, path: `/admin-panel/solar-shop/accounting-overview` },
    { label: "Store Checkout Config", icon: FaCog, path: `/admin-panel/solar-shop/${activeCountry}/order-management-settings/checkout-cart` },
    { label: "Profile Completion", icon: FaCheckCircle, path: `/admin-panel/settings/profile-completion` },
    { label: "Role & Access", icon: FaShieldAlt, path: `/admin-panel/settings/role-settings` }
  ];

  return (
    <div className="p-4 sm:p-6 space-y-6 w-full">
      <PageHeader
        title={`SOLARKITS – ${activeCountry.toUpperCase()} Store Operational Dashboard`}
        subtitle={`Live Operational Control Centre • Last Synced: ${data?.last_synced_at ? new Date(data.last_synced_at).toLocaleTimeString("en-IN") : "Syncing..."}`}
        icon={FaShoppingCart}
        stats={headerStats}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fetchDashboard}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FaSyncAlt className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FaDownload /> Export Report
            </button>
          </div>
        }
      />

      {/* 2. Global Operational Filters */}
      <div className="bg-surface border border-border rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-black uppercase tracking-wider text-text-secondary">
            Global Operational Filters
          </h2>
          <button
            type="button"
            onClick={handleResetFilters}
            className="text-xs font-bold text-primary hover:underline cursor-pointer"
          >
            Reset All Filters
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
          <select
            value={filters.warehouse_id}
            onChange={(e) => setFilters((p) => ({ ...p, warehouse_id: e.target.value, state_id: "", cluster_id: "", district_id: "" }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="">All Warehouses ({data?.filter_options?.warehouses?.length || 0})</option>
            {(data?.filter_options?.warehouses || []).map((w) => (
              <option key={w._id} value={w._id}>{w.warehouse_code}</option>
            ))}
          </select>
          <select
            value={filters.state_id}
            onChange={(e) => setFilters((p) => ({ ...p, state_id: e.target.value, cluster_id: "", district_id: "" }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="">All States ({data?.filter_options?.states?.length || 0})</option>
            {(data?.filter_options?.states || []).map((s) => (
              <option key={s._id} value={s._id}>{s.name}</option>
            ))}
          </select>
          <select
            value={filters.district_id}
            onChange={(e) => setFilters((p) => ({ ...p, district_id: e.target.value }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="">All Districts ({data?.filter_options?.districts?.length || 0})</option>
            {(data?.filter_options?.districts || []).map((d) => (
              <option key={d._id} value={d._id}>{d.name}</option>
            ))}
          </select>
          <select
            value={filters.cluster_id}
            onChange={(e) => setFilters((p) => ({ ...p, cluster_id: e.target.value, district_id: "" }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="">All Clusters ({data?.filter_options?.clusters?.length || 0})</option>
            {(data?.filter_options?.clusters || []).map((c) => (
              <option key={c._id} value={c._id}>{c.cluster_name}</option>
            ))}
          </select>
          <select
            value={filters.epc_type}
            onChange={(e) => setFilters((p) => ({ ...p, epc_type: e.target.value }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="">All EPC Types</option>
            {(data?.filter_options?.epc_types || []).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={filters.date_preset}
            onChange={(e) => setFilters((p) => ({ ...p, date_preset: e.target.value }))}
            className="px-2.5 py-2 text-xs rounded-xl border border-border bg-surface-hover text-text-primary"
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="all">All Time</option>
          </select>
        </div>
      </div>

      {/* 3. 16 Operational KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {kpiCards.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => navigate(k.path)}
            className={`p-3 rounded-xl border text-left transition cursor-pointer hover:shadow-sm ${
              k.warn
                ? "bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800"
                : "bg-surface border-border hover:border-primary/40"
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-text-secondary truncate">{k.label}</div>
            <div className={`text-lg font-black mt-1 ${k.warn ? "text-red-600" : "text-text-primary"}`}>
              {k.value}
            </div>
          </button>
        ))}
      </div>

      {/* 4. Urgent Attention Required + 5. Live System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-text-primary flex items-center gap-2">
              <FaExclamationTriangle className="text-red-500" />
              Urgent Attention Required ({filteredIssues.length})
            </h2>
            <select
              value={issueFilterCat}
              onChange={(e) => setIssueFilterCat(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-lg border border-border bg-surface-hover"
            >
              <option value="all">All Categories</option>
              {[...new Set((data?.urgent_issues || []).map((i) => i.category))].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          {filteredIssues.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-600 font-bold bg-emerald-50 rounded-xl">
              All operational checks clear! No urgent issues detected.
            </div>
          ) : (
            <div className="divide-y divide-border max-h-80 overflow-y-auto">
              {filteredIssues.map((iss) => (
                <div key={iss.issue_key} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        iss.severity === "Critical" ? "bg-red-100 text-red-700" : iss.severity === "High" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-700"
                      }`}>
                        {iss.severity}
                      </span>
                      <span className="text-[11px] font-bold text-text-secondary">{iss.category}</span>
                    </div>
                    <div className="text-xs font-bold text-text-primary">{iss.title}</div>
                    <div className="text-[11px] text-text-secondary">{iss.description} • Action: {iss.recommended_action}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIssueModal(iss);
                      setIssueForm({ status: iss.status || "under_review", assigned_to: iss.assigned_to || "", resolution_remarks: iss.resolution_remarks || "" });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Manage / Resolve
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live System & Store Health */}
        <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-extrabold text-text-primary flex items-center gap-2">
            <FaCheckCircle className="text-emerald-500" />
            Live System &amp; Store Health ({data?.header?.store_health_pct ?? 0}%)
          </h2>
          <div className="space-y-2">
            {(data?.system_health || []).map((svc) => (
              <div key={svc.service} className="p-2.5 rounded-xl bg-surface-hover/60 border border-border flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-text-primary">{svc.service}</div>
                  <div className="text-[11px] text-text-secondary">{svc.detail}</div>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                  svc.status === "Operational" ? "bg-emerald-100 text-emerald-700" : svc.status === "Degraded" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700"
                }`}>
                  {svc.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6. Kit Showcase & Store Visibility Readiness */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-text-primary">
            Kit Showcase &amp; Store Visibility Monitoring ({filteredShowcase.length})
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {[
              { k: "all", label: "All Kits" },
              { k: "ready", label: "Ready" },
              { k: "attention", label: "Needs Attention" },
              { k: "blocked", label: "Blocked" },
              { k: "hidden", label: "Hidden" },
              { k: "missing_images", label: "Missing Images" },
              { k: "missing_pricing", label: "Missing Pricing" }
            ].map((f) => (
              <button
                key={f.k}
                type="button"
                onClick={() => setShowcaseFilter(f.k)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                  showcaseFilter === f.k ? "bg-primary text-white border-primary" : "bg-surface-hover text-text-secondary border-border"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs text-left">
            <thead className="bg-surface-hover text-text-secondary uppercase text-[10px]">
              <tr>
                <th className="p-2.5">Kit Name</th>
                <th className="p-2.5">Category</th>
                <th className="p-2.5">Images</th>
                <th className="p-2.5">Pricing</th>
                <th className="p-2.5">Warehouse</th>
                <th className="p-2.5">Visibility</th>
                <th className="p-2.5">Readiness</th>
                <th className="p-2.5">Store</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredShowcase.slice(0, 30).map((k) => (
                <tr key={k._id} className="hover:bg-surface-hover/40">
                  <td className="p-2.5 font-bold text-text-primary">{k.name}</td>
                  <td className="p-2.5">{k.category}</td>
                  <td className="p-2.5">{k.has_images ? "✅" : "❌"}</td>
                  <td className="p-2.5">{k.has_pricing ? "✅" : "❌"}</td>
                  <td className="p-2.5">{k.has_warehouse ? "✅" : "❌"}</td>
                  <td className="p-2.5">{k.is_visible ? "Visible" : "Hidden"}</td>
                  <td className="p-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      k.readiness_status === "Ready to Showcase" ? "bg-emerald-100 text-emerald-700"
                        : k.readiness_status === "Needs Attention" ? "bg-amber-100 text-amber-800"
                        : "bg-red-100 text-red-700"
                    }`}>
                      {k.readiness_score}% ({k.readiness_status})
                    </span>
                  </td>
                  <td className="p-2.5">
                    <a
                      href={`${STORE_URL}/preconfigured-combo-kit`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-bold inline-flex items-center gap-1 hover:underline"
                    >
                      Open <FaExternalLinkAlt size={10} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3B. Connected SolarShop Tabs Matrix + Warehouse Readiness */}
      {(data?.tab_operations_matrix || []).length > 0 && (
        <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-text-primary">
                All SolarShop Tabs — Live Operations, Pending &amp; Incomplete Matrix
              </h2>
              <p className="text-xs text-text-secondary">
                Direct review &amp; handling across every SolarShop module (100% live database counts).
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {(data?.tab_operations_matrix || []).map((tab) => (
              <div
                key={tab.key}
                className="p-3.5 rounded-xl border border-border bg-surface-hover/40 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-text-primary">{tab.label}</div>
                    <div className="text-[11px] text-text-secondary mt-0.5">{tab.detail}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/admin-panel/solar-shop/${activeCountry}/${tab.route}`)}
                    className="text-[11px] font-bold text-primary hover:underline shrink-0 cursor-pointer"
                  >
                    Handle →
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                    Active: {tab.active_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20">
                    Pending: {tab.pending_count}
                  </span>
                  {tab.incomplete_count > 0 && (
                    <span className="px-2 py-0.5 rounded bg-red-500/10 text-red-600 border border-red-500/20">
                      Incomplete: {tab.incomplete_count}
                    </span>
                  )}
                  {tab.new_count !== undefined && (
                    <>
                      <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 border border-blue-500/20">
                        New: {tab.new_count}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20">
                        Old: {tab.old_count}
                      </span>
                      {tab.overdue_count > 0 && (
                        <span className="px-2 py-0.5 rounded bg-rose-600/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                          Overdue: {tab.overdue_count}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {(data?.warehouse_readiness || []).length > 0 && (
            <div className="pt-3 border-t border-border space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
                Warehouse Activation &amp; Readiness Breakdown
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {(data?.warehouse_readiness || []).map((wh) => (
                  <div key={wh._id} className="p-3 rounded-xl border border-border bg-surface text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-text-primary">{wh.warehouse_code}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          wh.status === "Active & Ready"
                            ? "bg-emerald-500/10 text-emerald-600"
                            : wh.status === "Pending Activation"
                              ? "bg-red-500/10 text-red-600"
                              : "bg-amber-500/10 text-amber-600"
                        }`}
                      >
                        {wh.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      Active Kits: <strong>{wh.active_kits}</strong> • Stock Qty: <strong>{wh.stock_qty}</strong>
                    </div>
                    {wh.missing_reasons.length > 0 && (
                      <div className="text-[11px] text-red-600 font-semibold">
                        Pending: {wh.missing_reasons.join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. Inventory & Order Pipeline + 8. Location & EPC Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-text-primary">Inventory &amp; Order Pipeline</h2>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-surface-hover">Available Stock: <strong>{data?.inventory_snapshot?.total_available ?? 0}</strong></div>
            <div className="p-2.5 rounded-xl bg-surface-hover">Reserved: <strong>{data?.inventory_snapshot?.reserved ?? 0}</strong></div>
            <div className="p-2.5 rounded-xl bg-surface-hover">Booked: <strong>{data?.inventory_snapshot?.booked ?? 0}</strong></div>
            <div className="p-2.5 rounded-xl bg-surface-hover">New Orders: <strong>{data?.order_pipeline?.new_orders ?? 0}</strong></div>
            <div className="p-2.5 rounded-xl bg-surface-hover">Payment Pending: <strong>{data?.order_pipeline?.payment_pending ?? 0}</strong></div>
            <div className="p-2.5 rounded-xl bg-surface-hover">Delivered: <strong>{data?.order_pipeline?.delivered ?? 0}</strong></div>
          </div>
          <h3 className="text-xs font-extrabold text-text-secondary pt-2">Location-Wise Performance</h3>
          <div className="max-h-48 overflow-y-auto divide-y divide-border text-xs">
            {(data?.location_performance || []).map((loc) => (
              <div key={loc._id} className="py-2 flex items-center justify-between">
                <span className="font-bold">{loc.name}</span>
                <span className="text-text-secondary">EPCs: <strong>{loc.epcs}</strong> • Orders: <strong>{loc.orders}</strong> • Stock: <strong>{loc.available_stock}</strong></span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-text-primary flex items-center gap-2">
            <FaHistory className="text-primary" /> Recent Store Activities &amp; EPC-Type Performance
          </h2>
          <div className="max-h-44 overflow-y-auto divide-y divide-border text-xs">
            {(data?.recent_activities || []).map((act, idx) => (
              <div key={idx} className="py-2 flex items-center justify-between gap-2">
                <span className="font-medium text-text-primary truncate">{act.activity}</span>
                <span className="px-2 py-0.5 rounded bg-surface-hover text-[10px] font-bold shrink-0">{act.module}</span>
              </div>
            ))}
          </div>
          <h3 className="text-xs font-extrabold text-text-secondary pt-2">EPC-Type Performance</h3>
          <div className="max-h-40 overflow-y-auto divide-y divide-border text-xs">
            {(data?.epc_type_performance || []).map((ep) => (
              <div key={ep.epc_type} className="py-2 flex items-center justify-between">
                <span className="font-bold">{ep.epc_type}</span>
                <span className="text-text-secondary">EPCs: <strong>{ep.total_epcs}</strong> • Orders: <strong>{ep.orders}</strong> • ₹{Number(ep.sales_value || 0).toLocaleString("en-IN")}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 9. Quick Admin Settings Shortcuts */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs space-y-3">
        <h2 className="text-sm font-extrabold text-text-primary">Quick Admin Settings Shortcuts</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {shortcuts.map((sc) => {
            const Icon = sc.icon;
            return (
              <button
                key={sc.label}
                type="button"
                onClick={() => navigate(sc.path)}
                className="p-3 rounded-xl border border-border bg-surface-hover/50 hover:border-primary/50 hover:bg-primary/5 text-left transition cursor-pointer flex items-center gap-2 text-xs font-bold text-text-primary"
              >
                <Icon className="text-primary shrink-0" />
                <span className="truncate">{sc.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Issue Action Modal */}
      {issueModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveIssueAction} className="bg-surface border border-border rounded-2xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <h3 className="font-bold text-sm text-text-primary">{issueModal.title}</h3>
            <select
              value={issueForm.status}
              onChange={(e) => setIssueForm((p) => ({ ...p, status: e.target.value }))}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-surface-hover"
            >
              <option value="open">Open</option>
              <option value="under_review">Under Review</option>
              <option value="verified">Verified</option>
              <option value="closed">Close Issue</option>
            </select>
            <input
              type="text"
              placeholder="Assign to team member (optional)"
              value={issueForm.assigned_to}
              onChange={(e) => setIssueForm((p) => ({ ...p, assigned_to: e.target.value }))}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-surface-hover"
            />
            <textarea
              rows={3}
              placeholder="Resolution remarks..."
              value={issueForm.resolution_remarks}
              onChange={(e) => setIssueForm((p) => ({ ...p, resolution_remarks: e.target.value }))}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-surface-hover"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIssueModal(null)} className="px-3 py-1.5 rounded-xl border border-border text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingIssue} className="px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer">
                {savingIssue ? "Saving..." : "Save Action"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
