import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaBell,
  FaWarehouse,
  FaRupeeSign,
  FaCreditCard,
  FaClock,
  FaChartLine,
  FaSyncAlt,
  FaExclamationTriangle,
  FaCheckCircle,
  FaShieldAlt,
  FaPlus,
  FaTrash,
  FaSave,
  FaUsers,
  FaCheckDouble
} from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";

const RAW_API = import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api";
const ROOT_API = RAW_API.replace(/\/admin-api\/?$/, "");
const MGMT_API = `${ROOT_API}/supplier-api/admin/mgmt`;
const SUPPLIERS_API = `${ROOT_API}/supplier-api/admin/suppliers`;

const fmtINR = (val) =>
  val === null || val === undefined
    ? "—"
    : `₹${Number(val).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TABS = [
  { id: "alerts", label: "Demand & Supply Alerts", icon: FaBell },
  { id: "warehouse", label: "WH Suppliers & Eligibility", icon: FaWarehouse },
  { id: "rates", label: "Rates & Benchmark", icon: FaRupeeSign },
  { id: "payments", label: "Payment Settings", icon: FaCreditCard },
  { id: "tat", label: "TAT Triggers", icon: FaClock },
  { id: "profit", label: "Profit % (Admin Only)", icon: FaChartLine },
  { id: "auth", label: "Auth & OTP Settings", icon: FaShieldAlt },
  { id: "staff", label: "Supplier Staff", icon: FaUsers },
  { id: "notifications", label: "Notifications", icon: FaBell }
];

const DEFAULT_TAT_TRIGGERS = [
  { event_key: "po_received", label: "PO Received", is_enabled: true, threshold_value: 0, threshold_unit: "hours", notify_roles: ["supplier_admin"], channels: ["in_app", "email"] },
  { event_key: "acceptance_pending", label: "Acceptance Pending Reminder", is_enabled: true, threshold_value: 24, threshold_unit: "hours", notify_roles: ["supplier_admin"], channels: ["in_app", "email"] },
  { event_key: "dispatch_approaching", label: "Dispatch Deadline Approaching", is_enabled: true, threshold_value: 24, threshold_unit: "hours", notify_roles: ["dispatch_manager"], channels: ["in_app", "email"] },
  { event_key: "dispatch_overdue", label: "Dispatch Overdue Alert", is_enabled: true, threshold_value: 0, threshold_unit: "hours", notify_roles: ["supplier_admin", "solarkits_admin"], channels: ["in_app", "email"] },
  { event_key: "delivery_overdue", label: "Delivery Overdue Escalation", is_enabled: true, threshold_value: 0, threshold_unit: "hours", notify_roles: ["solarkits_admin"], channels: ["in_app", "email"] },
  { event_key: "repeated_delay_escalation", label: "Repeated Delays Escalation", is_enabled: true, threshold_value: 3, threshold_unit: "count", window_days: 30, notify_roles: ["director", "solarkits_admin"], channels: ["in_app", "email"] },
  { event_key: "service_tat_overdue", label: "Service TAT Overdue", is_enabled: true, threshold_value: 0, threshold_unit: "hours", notify_roles: ["service_manager", "solarkits_admin"], channels: ["in_app", "email"] }
];

const EMPTY_RULE_FORM = {
  rule_name: "",
  order_type: "loose",
  demand_mode: "max_of_both",
  lookback_window_days: 30,
  surge_percent_threshold: 0,
  safety_buffer_qty: 0
};

export default function SupplierOemManagementHub() {
  const [activeTab, setActiveTab] = useState("alerts");
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const [warehouses, setWarehouses] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [catalog, setCatalog] = useState({
    templates: [], subtypes: [], products: [], skus: [],
    industry_types: [], project_categories: [], subcategories: [], system_types: [], capacity_ranges: []
  });

  // Alerts state
  const [alerts, setAlerts] = useState([]);
  const [alertSummary, setAlertSummary] = useState({ total: 0, open: 0, repeat_baseline_alert: 0, demand_surge_alert: 0, no_eligible_supplier_alert: 0 });
  const [demandRules, setDemandRules] = useState([]);
  const [ruleForm, setRuleForm] = useState(EMPTY_RULE_FORM);

  // Warehouse mapping & eligibility
  const [whMappings, setWhMappings] = useState([]);
  const [mappingForm, setMappingForm] = useState({
    warehouse_id: "",
    supplier_id: "",
    role_in_warehouse: "supplier",
    allowed_order_types: ["loose"],
    priority: "primary",
    supply_capacity: 0,
    lead_time_days: 0
  });
  const [eligibilityRules, setEligibilityRules] = useState([]);
  const [eligForm, setEligForm] = useState({
    order_type: "loose",
    preferred_supplier_type: "supplier",
    allowed_supplier_types: ["supplier", "oem_partner", "both"],
    allow_multi_brand: true
  });

  // Rates
  const [rateCards, setRateCards] = useState([]);
  const [rateSummary, setRateSummary] = useState({ total: 0, above_benchmark_count: 0 });
  const [rateForm, setRateForm] = useState({
    supplier_id: "",
    warehouse_id: "",
    industry_type_id: "",
    category_id: "",
    subcategory_id: "",
    system_type_id: "",
    template_id: "",
    subtype_id: "",
    product_id: "",
    sku_id: "",
    project_type: "",
    product_type: "",
    product_name: "",
    capacity_kw: "",
    asking_rate: "",
    agreed_rate: "",
    benchmark_rate: "",
    rate_mode: "fixed"
  });

  // Payment settings
  const [generalPay, setGeneralPay] = useState({
    credit_period_days: 0,
    advance_percent: 0,
    tds_percent_default: 0,
    invoice_approval_required: true,
    separate_payment_release_role: true,
    exclude_recoverable_itc_gst: true,
    notes: ""
  });
  const [selectedPaySupplier, setSelectedPaySupplier] = useState("");
  const [supplierPay, setSupplierPay] = useState({ use_general_defaults: true, credit_period_days: "", advance_percent: "", tds_percent: "", special_terms_notes: "" });

  // TAT configs
  const [tatConfigs, setTatConfigs] = useState([]);
  const [tatForm, setTatForm] = useState({ scope: "global", order_type: "all", expected_tat_days: 7, triggers: DEFAULT_TAT_TRIGGERS });

  // Profitability (Admin only)
  const [profitRows, setProfitRows] = useState([]);
  const [profitSummary, setProfitSummary] = useState({ total_orders: 0, final_count: 0, provisional_count: 0, pending_count: 0 });

  // Dynamic Auth & OTP Settings (Email ON / Phone OFF by default)
  const [authSettings, setAuthSettings] = useState({
    apply_email_otp_enabled: true,
    apply_phone_otp_enabled: false,
    login_email_enabled: true,
    login_phone_enabled: false
  });
  const [adminNotifications, setAdminNotifications] = useState([]);
  const [adminUnread, setAdminUnread] = useState(0);
  const [allStaff, setAllStaff] = useState([]);
  const [staffCounts, setStaffCounts] = useState({});

  const notify = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadBase = useCallback(async () => {
    const headers = authHeaderObj();
    const [whRes, supRes, catRes, mapRes] = await Promise.allSettled([
      axios.get(`${MGMT_API}/warehouses`, { headers }),
      axios.get(`${MGMT_API}/suppliers-lite`, { headers }),
      axios.get(`${MGMT_API}/product-catalog`, { headers }),
      axios.get(`${MGMT_API}/warehouse-mappings`, { headers })
    ]);
    if (whRes.status === "fulfilled") setWarehouses(whRes.value?.data?.data || []);
    if (supRes.status === "fulfilled") setSuppliers(supRes.value?.data?.data || []);
    if (catRes.status === "fulfilled" && catRes.value?.data?.data) setCatalog(catRes.value.data.data);
    if (mapRes.status === "fulfilled") setWhMappings(mapRes.value?.data?.data || []);
  }, []);

  const loadTabData = useCallback(async (tab) => {
    const headers = authHeaderObj();
    setBusy(true);
    try {
      if (tab === "alerts") {
        const [aRes, rRes] = await Promise.all([
          axios.get(`${MGMT_API}/demand-alerts`, { headers }),
          axios.get(`${MGMT_API}/demand-rules`, { headers })
        ]);
        setAlerts(aRes.data?.data || []);
        setAlertSummary(aRes.data?.summary || { total: 0, open: 0, repeat_baseline_alert: 0, demand_surge_alert: 0, no_eligible_supplier_alert: 0 });
        setDemandRules(rRes.data?.data || []);
      } else if (tab === "warehouse") {
        const [mRes, eRes] = await Promise.all([
          axios.get(`${MGMT_API}/warehouse-mappings`, { headers }),
          axios.get(`${MGMT_API}/eligibility-rules`, { headers })
        ]);
        setWhMappings(mRes.data?.data || []);
        setEligibilityRules(eRes.data?.data || []);
      } else if (tab === "rates") {
        const rRes = await axios.get(`${MGMT_API}/rate-cards`, { headers });
        setRateCards(rRes.data?.data || []);
        setRateSummary(rRes.data?.summary || { total: 0, above_benchmark_count: 0 });
      } else if (tab === "payments") {
        const gRes = await axios.get(`${MGMT_API}/payment-settings/general`, { headers });
        if (gRes.data?.data) setGeneralPay((p) => ({ ...p, ...gRes.data.data }));
      } else if (tab === "tat") {
        const tRes = await axios.get(`${MGMT_API}/tat-configs`, { headers });
        setTatConfigs(tRes.data?.data || []);
      } else if (tab === "profit") {
        const pRes = await axios.get(`${MGMT_API}/profitability/orders`, { headers });
        setProfitRows(pRes.data?.data || []);
        setProfitSummary(pRes.data?.summary || { total_orders: 0, final_count: 0, provisional_count: 0, pending_count: 0 });
      } else if (tab === "auth") {
        const aRes = await axios.get(`${MGMT_API}/auth-settings`, { headers });
        if (aRes.data?.data) setAuthSettings(aRes.data.data);
      } else if (tab === "staff") {
        const sRes = await axios.get(`${MGMT_API}/staff`, { headers });
        setAllStaff(sRes.data?.data || []);
        setStaffCounts(sRes.data?.counts_by_supplier || {});
      } else if (tab === "notifications") {
        const nRes = await axios.get(`${MGMT_API}/notifications`, { headers });
        setAdminNotifications(nRes.data?.data || []);
        setAdminUnread(nRes.data?.unread || 0);
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to load data", "error");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  useEffect(() => {
    loadTabData(activeTab);
  }, [activeTab, loadTabData]);

  // Real-time SSE auto-refresh: only refetch active tab (no redundant full base reload)
  useSmartAutoRefresh(["suppliers", "orders", "warehouses", "feature_flags"], () => {
    loadTabData(activeTab);
  });

  const handleRecalculateAlerts = async () => {
    setBusy(true);
    try {
      const res = await axios.post(`${MGMT_API}/demand-alerts/recalculate`, {}, { headers: authHeaderObj() });
      notify(`Evaluated ${res.data?.data?.evaluated_buckets || 0} live buckets · ${res.data?.data?.alerts_triggered || 0} alerts updated`);
      await loadTabData("alerts");
    } catch (err) {
      notify(err?.response?.data?.message || "Recalculation failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/demand-rules`, ruleForm, { headers: authHeaderObj() });
      notify("Demand alert rule saved");
      setRuleForm(EMPTY_RULE_FORM);
      await loadTabData("alerts");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save rule", "error");
    }
  };

  const handleSaveMapping = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/warehouse-mappings`, mappingForm, { headers: authHeaderObj() });
      notify("Warehouse supplier mapping saved");
      await loadTabData("warehouse");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save mapping", "error");
    }
  };

  const handleDeleteMapping = async (id) => {
    try {
      await axios.delete(`${MGMT_API}/warehouse-mappings/${id}`, { headers: authHeaderObj() });
      notify("Mapping deleted");
      await loadTabData("warehouse");
    } catch (err) {
      notify("Failed to delete mapping", "error");
    }
  };

  const handleSaveEligibility = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/eligibility-rules`, eligForm, { headers: authHeaderObj() });
      notify("Order-type eligibility updated");
      await loadTabData("warehouse");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update eligibility", "error");
    }
  };

  const handleSaveRate = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/rate-cards`, rateForm, { headers: authHeaderObj() });
      notify("Rate card saved & benchmark variance computed");
      setRateForm((p) => ({ ...p, asking_rate: "", agreed_rate: "", benchmark_rate: "" }));
      await loadTabData("rates");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save rate card", "error");
    }
  };

  const handleSaveGeneralPay = async (e) => {
    e.preventDefault();
    try {
      await axios.put(`${MGMT_API}/payment-settings/general`, generalPay, { headers: authHeaderObj() });
      notify("General payment settings saved");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save payment settings", "error");
    }
  };

  const handleLoadSupplierPay = async (supId) => {
    setSelectedPaySupplier(supId);
    if (!supId) return;
    try {
      const res = await axios.get(`${MGMT_API}/payment-settings/suppliers/${supId}`, { headers: authHeaderObj() });
      const ov = res.data?.data?.override;
      setSupplierPay(
        ov || { use_general_defaults: true, credit_period_days: "", advance_percent: "", tds_percent: "", special_terms_notes: "" }
      );
    } catch {
      notify("Failed to load supplier payment override", "error");
    }
  };

  const handleSaveSupplierPay = async (e) => {
    e.preventDefault();
    if (!selectedPaySupplier) return;
    try {
      await axios.put(`${MGMT_API}/payment-settings/suppliers/${selectedPaySupplier}`, supplierPay, { headers: authHeaderObj() });
      notify("Supplier-wise payment override saved");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save supplier override", "error");
    }
  };

  const handleSaveTat = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/tat-configs`, tatForm, { headers: authHeaderObj() });
      notify("Dynamic TAT trigger configuration saved");
      await loadTabData("tat");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save TAT config", "error");
    }
  };

  const handleSaveAuthSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await axios.put(`${MGMT_API}/auth-settings`, authSettings, { headers: authHeaderObj() });
      if (res.data?.data) setAuthSettings(res.data.data);
      notify("Supplier Auth & OTP settings saved (Supplier Portal auto-refreshed)");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save auth settings", "error");
    }
  };

  const handleMarkAdminRead = async () => {
    try {
      await axios.post(`${MGMT_API}/notifications/mark-read`, {}, { headers: authHeaderObj() });
      await loadTabData("notifications");
    } catch {
      notify("Failed to mark notifications read", "error");
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FaShieldAlt className="text-indigo-600" />
            Supplier &amp; OEM Management Hub
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Live DB-driven Demand Alerts, Warehouse-First Supplier Mapping, Benchmark Rate Highlights, Dynamic Payment &amp; TAT Rules, and Admin-Only Profit %.
          </p>
        </div>
        <button
          onClick={() => loadTabData(activeTab)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
        >
          <FaSyncAlt className={busy ? "animate-spin" : ""} /> Refresh Live Data
        </button>
      </div>

      {toast && (
        <div
          className={`px-4 py-2.5 rounded-lg text-sm font-medium border ${
            toast.type === "error"
              ? "bg-red-50 text-red-800 border-red-200"
              : "bg-emerald-50 text-emerald-800 border-emerald-200"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Tabs with Live Count Badges (grey when 0, orange/indigo when > 0) */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map(({ id, label, icon: Icon }) => {
          const badgeCount =
            id === "alerts" ? alertSummary.open
            : id === "warehouse" ? whMappings.length
            : id === "rates" ? rateSummary.above_benchmark_count || rateSummary.total
            : id === "tat" ? tatConfigs.length
            : id === "profit" ? profitSummary.total_orders
            : id === "staff" ? allStaff.length
            : id === "notifications" ? adminUnread
            : null;
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                isActive
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              <Icon /> {label}
              {badgeCount !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                    isActive
                      ? "bg-white/20 text-white"
                      : badgeCount > 0
                      ? "bg-amber-100 text-amber-800"
                      : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DEMAND & SUPPLY ALERTS */}
      {activeTab === "alerts" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: "Total Alerts", val: alertSummary.total, cls: "text-slate-900" },
              { label: "Open Alerts", val: alertSummary.open, cls: "text-indigo-700" },
              { label: "Repeat Baseline Risk", val: alertSummary.repeat_baseline_alert, cls: "text-amber-700" },
              { label: "Demand Surge", val: alertSummary.demand_surge_alert, cls: "text-orange-700" },
              { label: "No Eligible Supplier", val: alertSummary.no_eligible_supplier_alert, cls: "text-red-700" }
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-3">
                <p className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">{k.label}</p>
                <p className={`text-2xl font-bold mt-1 ${k.cls}`}>{k.val}</p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-800 text-sm">Live Alerts (Last-Order Repeat Baseline &amp; Surge)</h2>
              <button
                onClick={handleRecalculateAlerts}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
              >
                <FaSyncAlt /> Recalculate From Live Orders
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase">
                    <th className="p-2.5">Warehouse</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Alert</th>
                    <th className="p-2.5">Item</th>
                    <th className="p-2.5 text-right">Last Order</th>
                    <th className="p-2.5 text-right">Live Open</th>
                    <th className="p-2.5 text-right">Stock + PO</th>
                    <th className="p-2.5 text-right">Shortfall</th>
                    <th className="p-2.5">Matched Partners</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.length === 0 ? (
                    <tr><td colSpan={10} className="p-6 text-center text-slate-400">No live demand alerts generated yet. Click &ldquo;Recalculate From Live Orders&rdquo; to evaluate current orders &amp; stock.</td></tr>
                  ) : alerts.map((a) => (
                    <tr key={a._id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 font-medium">{a.warehouse_name || a.warehouse_id}</td>
                      <td className="p-2.5 uppercase">{a.order_type}</td>
                      <td className="p-2.5">
                        <span className={`px-2 py-0.5 rounded-full font-semibold ${
                          a.alert_type === "no_eligible_supplier_alert" ? "bg-red-100 text-red-700"
                            : a.alert_type === "demand_surge_alert" ? "bg-orange-100 text-orange-700"
                            : "bg-amber-100 text-amber-800"
                        }`}>{a.alert_type}</span>
                      </td>
                      <td className="p-2.5">{a.item_name}</td>
                      <td className="p-2.5 text-right">{a.last_order_qty}</td>
                      <td className="p-2.5 text-right">{a.live_open_qty}</td>
                      <td className="p-2.5 text-right">{a.available_stock_qty + a.in_transit_po_qty}</td>
                      <td className="p-2.5 text-right font-bold text-red-700">{a.net_shortfall_qty}</td>
                      <td className="p-2.5">{a.matched_partner_ids?.length || 0}</td>
                      <td className="p-2.5 uppercase font-semibold">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveRule} className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="text-[11px] font-semibold text-slate-600">Rule Name</label>
              <input required className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={ruleForm.rule_name} onChange={(e) => setRuleForm({ ...ruleForm, rule_name: e.target.value })} placeholder="e.g. Loose Inverter Default" />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Order Type</label>
              <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={ruleForm.order_type} onChange={(e) => setRuleForm({ ...ruleForm, order_type: e.target.value })}>
                <option value="loose">Loose</option>
                <option value="bulk_po">Bulk PO</option>
                <option value="all">All</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Demand Mode</label>
              <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={ruleForm.demand_mode} onChange={(e) => setRuleForm({ ...ruleForm, demand_mode: e.target.value })}>
                <option value="max_of_both">Max(Baseline, Live)</option>
                <option value="baseline_only">Last-Order Baseline</option>
                <option value="live_only">Live Orders Only</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Lookback Days</label>
              <input type="number" min="1" required className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={ruleForm.lookback_window_days} onChange={(e) => setRuleForm({ ...ruleForm, lookback_window_days: Number(e.target.value) })} />
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer">
              <FaPlus /> Save Rule ({demandRules.length})
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: WAREHOUSE-FIRST SUPPLIER MAPPING & ELIGIBILITY */}
      {activeTab === "warehouse" && (
        <div className="space-y-4">
          <form onSubmit={handleSaveMapping} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-slate-800 text-sm">Warehouse-Wise Supplier Assignment (Admin-Only Role Control)</h2>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Warehouse</label>
                <select required className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={mappingForm.warehouse_id} onChange={(e) => setMappingForm({ ...mappingForm, warehouse_id: e.target.value })}>
                  <option value="">Select Warehouse</option>
                  {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name} {w.state_name ? `(${w.state_name})` : ""}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Supplier / OEM</label>
                <select required className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={mappingForm.supplier_id} onChange={(e) => setMappingForm({ ...mappingForm, supplier_id: e.target.value })}>
                  <option value="">Select Supplier</option>
                  {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name} ({s.brand_name})</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Role in Warehouse</label>
                <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={mappingForm.role_in_warehouse} onChange={(e) => setMappingForm({ ...mappingForm, role_in_warehouse: e.target.value })}>
                  <option value="supplier">Supplier (Own Brand)</option>
                  <option value="oem_partner">OEM Partner (SOLARKITS)</option>
                  <option value="both">Both</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Priority</label>
                <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={mappingForm.priority} onChange={(e) => setMappingForm({ ...mappingForm, priority: e.target.value })}>
                  <option value="primary">Primary</option>
                  <option value="secondary">Secondary</option>
                  <option value="backup">Backup</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Capacity</label>
                <input type="number" min="0" className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={mappingForm.supply_capacity} onChange={(e) => setMappingForm({ ...mappingForm, supply_capacity: Number(e.target.value) })} />
              </div>
              <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer">
                <FaSave /> Link Supplier
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">Warehouse</th>
                  <th className="p-2.5">Supplier</th>
                  <th className="p-2.5">Role (Admin-Set)</th>
                  <th className="p-2.5">Priority</th>
                  <th className="p-2.5">Capacity</th>
                  <th className="p-2.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {whMappings.length === 0 ? (
                  <tr><td colSpan={6} className="p-6 text-center text-slate-400">No warehouse-supplier mappings configured yet.</td></tr>
                ) : whMappings.map((m) => (
                  <tr key={m._id} className="border-t border-slate-100">
                    <td className="p-2.5 font-medium">{m.warehouse?.name || m.warehouse_id}</td>
                    <td className="p-2.5">{m.supplier?.company_name || m.supplier_id}</td>
                    <td className="p-2.5 uppercase font-semibold">{m.role_in_warehouse}</td>
                    <td className="p-2.5 uppercase">{m.priority}</td>
                    <td className="p-2.5">{m.supply_capacity}</td>
                    <td className="p-2.5">
                      <button onClick={() => handleDeleteMapping(m._id)} className="text-red-600 hover:text-red-800 cursor-pointer"><FaTrash /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={handleSaveEligibility} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-slate-800 text-sm">Order-Type Eligibility (Loose vs Bulk PO)</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Order Type</label>
                <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={eligForm.order_type} onChange={(e) => setEligForm({ ...eligForm, order_type: e.target.value })}>
                  <option value="loose">Loose Qty Orders</option>
                  <option value="bulk_po">Bulk PO Orders</option>
                  <option value="regular">Regular</option>
                  <option value="project">Project</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Preferred Supplier Type</label>
                <select className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={eligForm.preferred_supplier_type} onChange={(e) => setEligForm({ ...eligForm, preferred_supplier_type: e.target.value })}>
                  <option value="supplier">Regular Supplier (Own Brand)</option>
                  <option value="oem_partner">OEM Partner (SOLARKITS)</option>
                  <option value="both">Both</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium pb-2">
                <input type="checkbox" checked={eligForm.allow_multi_brand} onChange={(e) => setEligForm({ ...eligForm, allow_multi_brand: e.target.checked })} />
                Allow Multi-Brand
              </label>
              <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer">
                <FaSave /> Save Eligibility ({eligibilityRules.length})
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: RATES & BENCHMARK HIGHLIGHT */}
      {activeTab === "rates" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 text-xs">
            <span className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-semibold">Total Rate Cards: {rateSummary.total}</span>
            <span className="px-3 py-1.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 font-bold inline-flex items-center gap-1.5">
              <FaExclamationTriangle /> Above Benchmark: {rateSummary.above_benchmark_count}
            </span>
          </div>

          <form onSubmit={handleSaveRate} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Add / Compare Supplier Rate</h3>
                <p className="text-[11px] text-slate-500">Select Supplier &amp; Warehouse first, then Active Industry/Category and Product Configuration.</p>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Active Masters Only
              </span>
            </div>

            {/* Step 1: Supplier & Assigned Warehouse */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">1. Supplier &amp; Assigned Warehouse</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier / OEM *</label>
                  <select
                    required
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                    value={rateForm.supplier_id}
                    onChange={(e) => {
                      const newSupId = e.target.value;
                      const assignedWhIds = whMappings.filter((m) => String(m.supplier_id) === String(newSupId)).map((m) => String(m.warehouse_id));
                      const nextWhId = assignedWhIds.length === 1 ? assignedWhIds[0] : (assignedWhIds.includes(rateForm.warehouse_id) ? rateForm.warehouse_id : "");
                      setRateForm({ ...rateForm, supplier_id: newSupId, warehouse_id: nextWhId });
                    }}
                  >
                    <option value="">Select Supplier</option>
                    {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Assigned Warehouse *</label>
                  <select
                    required
                    disabled={!rateForm.supplier_id}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none disabled:opacity-60"
                    value={rateForm.warehouse_id}
                    onChange={(e) => setRateForm({ ...rateForm, warehouse_id: e.target.value })}
                  >
                    <option value="">
                      {rateForm.supplier_id
                        ? (whMappings.some((m) => String(m.supplier_id) === String(rateForm.supplier_id))
                          ? "Select Assigned Warehouse"
                          : "No warehouse assigned yet")
                        : "Select Supplier First"}
                    </option>
                    {(() => {
                      const assignedIds = new Set(
                        whMappings
                          .filter((m) => String(m.supplier_id) === String(rateForm.supplier_id))
                          .map((m) => String(m.warehouse_id))
                      );
                      return warehouses
                        .filter((w) => !rateForm.supplier_id || assignedIds.has(String(w._id)))
                        .map((w) => (
                          <option key={w._id} value={w._id}>
                            {w.name}{w.state_name ? ` (${w.state_name})` : ""}
                          </option>
                        ));
                    })()}
                  </select>
                </div>
              </div>
            </div>

            {/* Step 2: Active Industry & Project Hierarchy */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">2. Industry &amp; Project Type (Optional — Active Only)</p>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.industry_type_id}
                  onChange={(e) => {
                    const ind = (catalog.industry_types || []).find((x) => String(x._id) === e.target.value);
                    setRateForm({ ...rateForm, industry_type_id: e.target.value, category_id: "", subcategory_id: "", project_type: ind?.name || rateForm.project_type });
                  }}
                >
                  <option value="">Industry Type ({(catalog.industry_types || []).length})</option>
                  {(catalog.industry_types || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.category_id}
                  onChange={(e) => {
                    const cat = (catalog.project_categories || []).find((x) => String(x._id) === e.target.value);
                    setRateForm({ ...rateForm, category_id: e.target.value, subcategory_id: "", project_type: cat?.name || rateForm.project_type });
                  }}
                >
                  <option value="">Project Category</option>
                  {(catalog.project_categories || [])
                    .filter((x) => !rateForm.industry_type_id || !x.industry_type_id || String(x.industry_type_id) === String(rateForm.industry_type_id))
                    .map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.subcategory_id}
                  onChange={(e) => setRateForm({ ...rateForm, subcategory_id: e.target.value })}
                >
                  <option value="">Sub-Category</option>
                  {(catalog.subcategories || [])
                    .filter((x) => !rateForm.category_id || String(x.category) === String(rateForm.category_id))
                    .map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.system_type_id}
                  onChange={(e) => setRateForm({ ...rateForm, system_type_id: e.target.value })}
                >
                  <option value="">System Type</option>
                  {(catalog.system_types || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
              </div>
            </div>

            {/* Step 3: Product Configuration */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">3. Product Configuration</p>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.template_id}
                  onChange={(e) => {
                    const tpl = catalog.templates.find((t) => t._id === e.target.value);
                    setRateForm({ ...rateForm, template_id: e.target.value, project_type: rateForm.project_type || tpl?.name || "", subtype_id: "", product_type: "", product_id: "", sku_id: "", product_name: "", benchmark_rate: "" });
                  }}
                >
                  <option value="">Product Template *</option>
                  {catalog.templates.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
                <select
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.subtype_id}
                  onChange={(e) => {
                    const st = catalog.subtypes.find((x) => x._id === e.target.value);
                    setRateForm({ ...rateForm, subtype_id: e.target.value, product_type: st?.name || "", product_id: "", sku_id: "", product_name: "", benchmark_rate: "" });
                  }}
                >
                  <option value="">Product Type *</option>
                  {catalog.subtypes.filter((x) => !rateForm.template_id || x.template_id === rateForm.template_id).map((x) => (
                    <option key={x._id} value={x._id}>{x.name}</option>
                  ))}
                </select>
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.product_id}
                  onChange={(e) => {
                    const pr = catalog.products.find((x) => x._id === e.target.value);
                    setRateForm({ ...rateForm, product_id: e.target.value, product_name: pr?.name || "", sku_id: "", benchmark_rate: "" });
                  }}
                >
                  <option value="">Product (Optional)</option>
                  {catalog.products.filter((x) => (!rateForm.template_id || x.template_id === rateForm.template_id) && (!rateForm.subtype_id || x.subtype_id === rateForm.subtype_id)).map((x) => (
                    <option key={x._id} value={x._id}>{x.name}</option>
                  ))}
                </select>
                <select
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-indigo-500 outline-none"
                  value={rateForm.sku_id}
                  onChange={(e) => {
                    const sk = catalog.skus.find((x) => x._id === e.target.value);
                    setRateForm({ ...rateForm, sku_id: e.target.value, benchmark_rate: sk?.benchmark_rate || rateForm.benchmark_rate });
                  }}
                >
                  <option value="">SKU (Optional)</option>
                  {catalog.skus.filter((x) => !rateForm.product_id || x.product_id === rateForm.product_id).map((x) => (
                    <option key={x._id} value={x._id}>{x.sku_code}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Step 4: Pricing & Save */}
            <div className="pt-1 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Asking Rate (₹) *</label>
                <input required type="number" step="0.01" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-indigo-500 outline-none" placeholder="e.g. 10000" value={rateForm.asking_rate} onChange={(e) => setRateForm({ ...rateForm, asking_rate: e.target.value })} />
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Benchmark Rate (₹)</label>
                <input type="number" step="0.01" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-indigo-500 outline-none" placeholder="Auto from SKU or manual" value={rateForm.benchmark_rate} onChange={(e) => setRateForm({ ...rateForm, benchmark_rate: e.target.value })} />
              </div>
              <button type="submit" className="px-6 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs cursor-pointer inline-flex items-center gap-2">
                <FaSave /> Save Rate
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">Supplier</th>
                  <th className="p-2.5">Warehouse</th>
                  <th className="p-2.5">Project / Product</th>
                  <th className="p-2.5 text-right">Asking</th>
                  <th className="p-2.5 text-right">Agreed</th>
                  <th className="p-2.5 text-right">Benchmark</th>
                  <th className="p-2.5 text-right">Variance</th>
                </tr>
              </thead>
              <tbody>
                {rateCards.length === 0 ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-400">No rate cards added yet.</td></tr>
                ) : rateCards.map((c) => (
                  <tr key={c._id} className={`border-t ${c.is_above_benchmark ? "bg-amber-50/90 border-amber-200" : "border-slate-100"}`}>
                    <td className="p-2.5 font-medium">{c.supplier?.company_name || c.supplier_id}</td>
                    <td className="p-2.5">{c.warehouse?.name || c.warehouse_id}</td>
                    <td className="p-2.5">{c.project_type} / {c.product_type}</td>
                    <td className="p-2.5 text-right">{fmtINR(c.asking_rate)}</td>
                    <td className="p-2.5 text-right">{fmtINR(c.agreed_rate)}</td>
                    <td className="p-2.5 text-right">{fmtINR(c.benchmark_rate)}</td>
                    <td className="p-2.5 text-right font-bold">
                      {c.is_above_benchmark ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          <FaExclamationTriangle /> +{c.variance_percent}% ({fmtINR(c.variance_amount)})
                        </span>
                      ) : (
                        <span className="text-emerald-700 inline-flex items-center gap-1"><FaCheckCircle /> Within Benchmark</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: GENERAL + SUPPLIER-WISE PAYMENT SETTINGS */}
      {activeTab === "payments" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form onSubmit={handleSaveGeneralPay} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-slate-800 text-sm">General Payment Settings (Global Defaults)</h2>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Credit Days</label>
                <input type="number" min="0" className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={generalPay.credit_period_days} onChange={(e) => setGeneralPay({ ...generalPay, credit_period_days: Number(e.target.value) })} />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Advance %</label>
                <input type="number" min="0" max="100" className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={generalPay.advance_percent} onChange={(e) => setGeneralPay({ ...generalPay, advance_percent: Number(e.target.value) })} />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Default TDS %</label>
                <input type="number" min="0" max="100" className="w-full mt-1 px-2.5 py-1.5 border rounded-lg text-xs" value={generalPay.tds_percent_default} onChange={(e) => setGeneralPay({ ...generalPay, tds_percent_default: Number(e.target.value) })} />
              </div>
            </div>
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer">
              <FaSave /> Save General Defaults
            </button>
          </form>

          <form onSubmit={handleSaveSupplierPay} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-slate-800 text-sm">Supplier-Wise Payment Override</h2>
            <select className="w-full px-2.5 py-1.5 border rounded-lg text-xs" value={selectedPaySupplier} onChange={(e) => handleLoadSupplierPay(e.target.value)}>
              <option value="">Select Supplier to Override</option>
              {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={supplierPay.use_general_defaults} onChange={(e) => setSupplierPay({ ...supplierPay, use_general_defaults: e.target.checked })} />
              Inherit General Defaults
            </label>
            {!supplierPay.use_general_defaults && (
              <div className="grid grid-cols-3 gap-3">
                <input type="number" placeholder="Credit Days" className="px-2.5 py-1.5 border rounded-lg text-xs" value={supplierPay.credit_period_days ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, credit_period_days: Number(e.target.value) })} />
                <input type="number" placeholder="Advance %" className="px-2.5 py-1.5 border rounded-lg text-xs" value={supplierPay.advance_percent ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, advance_percent: Number(e.target.value) })} />
                <input type="number" placeholder="TDS %" className="px-2.5 py-1.5 border rounded-lg text-xs" value={supplierPay.tds_percent ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, tds_percent: Number(e.target.value) })} />
              </div>
            )}
            <button type="submit" disabled={!selectedPaySupplier} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">
              <FaSave /> Save Supplier Override
            </button>
          </form>
        </div>
      )}

      {/* TAB 5: DYNAMIC TAT TRIGGERS */}
      {activeTab === "tat" && (
        <form onSubmit={handleSaveTat} className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-slate-800 text-sm">Dynamic TAT Tracker &amp; Trigger Settings ({tatConfigs.length} saved configs)</h2>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold">Expected TAT Days:</label>
              <input type="number" min="0" className="w-20 px-2 py-1 border rounded-lg text-xs" value={tatForm.expected_tat_days} onChange={(e) => setTatForm({ ...tatForm, expected_tat_days: Number(e.target.value) })} />
              <button type="submit" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white cursor-pointer">
                <FaSave /> Save Config
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">Enabled</th>
                  <th className="p-2.5">Trigger Event</th>
                  <th className="p-2.5">Threshold</th>
                  <th className="p-2.5">Unit</th>
                  <th className="p-2.5">Notify Roles</th>
                  <th className="p-2.5">Channels</th>
                </tr>
              </thead>
              <tbody>
                {tatForm.triggers.map((t, idx) => (
                  <tr key={t.event_key} className="border-t border-slate-100">
                    <td className="p-2.5">
                      <input type="checkbox" checked={t.is_enabled} onChange={(e) => {
                        const next = [...tatForm.triggers];
                        next[idx] = { ...t, is_enabled: e.target.checked };
                        setTatForm({ ...tatForm, triggers: next });
                      }} />
                    </td>
                    <td className="p-2.5 font-medium">{t.label}</td>
                    <td className="p-2.5">
                      <input type="number" min="0" className="w-20 px-2 py-1 border rounded text-xs" value={t.threshold_value} onChange={(e) => {
                        const next = [...tatForm.triggers];
                        next[idx] = { ...t, threshold_value: Number(e.target.value) };
                        setTatForm({ ...tatForm, triggers: next });
                      }} />
                    </td>
                    <td className="p-2.5 uppercase">{t.threshold_unit}</td>
                    <td className="p-2.5 text-slate-600">{(t.notify_roles || []).join(", ")}</td>
                    <td className="p-2.5 uppercase text-slate-600">{(t.channels || []).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </form>
      )}

      {/* TAB 6: ADMIN-ONLY PROFITABILITY */}
      {activeTab === "profit" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "Total POs", val: profitSummary.total_orders },
              { label: "Final Profit %", val: profitSummary.final_count },
              { label: "Provisional (3-Mo PO)", val: profitSummary.provisional_count },
              { label: "Pending Sales Value", val: profitSummary.pending_count }
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-3">
                <p className="text-[11px] uppercase font-semibold text-slate-500">{k.label}</p>
                <p className="text-2xl font-bold mt-1 text-slate-900">{k.val}</p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">PO Number</th>
                  <th className="p-2.5">Order Type</th>
                  <th className="p-2.5">Profit Status</th>
                  <th className="p-2.5 text-right">Net Sales (excl. GST)</th>
                  <th className="p-2.5 text-right">Landed Cost</th>
                  <th className="p-2.5 text-right">Weighted Avg Unit</th>
                  <th className="p-2.5 text-right">Profit %</th>
                </tr>
              </thead>
              <tbody>
                {profitRows.length === 0 ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-400">No supply orders found yet.</td></tr>
                ) : profitRows.map((r) => (
                  <tr key={r.po_id} className="border-t border-slate-100">
                    <td className="p-2.5 font-medium">{r.po_number}</td>
                    <td className="p-2.5 uppercase">{r.order_type}</td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-semibold uppercase ${
                        r.profit_status === "final" ? "bg-emerald-100 text-emerald-700"
                          : r.profit_status === "provisional" ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                      }`}>{r.profit_status}</span>
                    </td>
                    <td className="p-2.5 text-right">{fmtINR(r.net_sales_value_excl_gst)}</td>
                    <td className="p-2.5 text-right">{fmtINR(r.total_landed_cost_excl_gst)}</td>
                    <td className="p-2.5 text-right">{fmtINR(r.weighted_avg_landed_unit_cost)}</td>
                    <td className="p-2.5 text-right font-bold">{r.profit_percent !== null ? `${r.profit_percent}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: DYNAMIC AUTH & OTP SETTINGS */}
      {activeTab === "auth" && (
        <form onSubmit={handleSaveAuthSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-2xl">
          <div>
            <h2 className="font-bold text-slate-800 text-sm">Supplier Login &amp; Onboarding OTP Controls</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes take effect immediately on the standalone Supplier Portal (via real-time SSE auto-refresh).
            </p>
          </div>
          <div className="space-y-3 text-xs">
            {[
              { key: "apply_email_otp_enabled", title: "Apply / Registration — Email OTP", desc: "Require Email OTP verification when a supplier applies." },
              { key: "apply_phone_otp_enabled", title: "Apply / Registration — Mobile OTP", desc: "Keep OFF if mobile is reserved for WhatsApp & sub-users." },
              { key: "login_email_enabled", title: "Supplier Login — Email Allowed", desc: "Allow suppliers to sign in using their registered email." },
              { key: "login_phone_enabled", title: "Supplier Login — Mobile Number Allowed", desc: "Keep OFF now; turn ON later for staff / sub-user mobile logins." }
            ].map((item) => (
              <label key={item.key} className="flex items-start justify-between gap-4 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <div>
                  <p className="font-bold text-slate-800">{item.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 accent-indigo-600"
                  checked={Boolean(authSettings[item.key])}
                  onChange={(e) => setAuthSettings((p) => ({ ...p, [item.key]: e.target.checked }))}
                />
              </label>
            ))}
          </div>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer">
            <FaSave /> Save Auth &amp; OTP Settings
          </button>
        </form>
      )}

      {/* TAB 8: SUPPLIER STAFF OVERVIEW (ADMIN SEES STAFF COUNT PER SUPPLIER) */}
      {activeTab === "staff" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <p className="text-[11px] uppercase font-semibold text-slate-500">Total Staff Members</p>
              <p className="text-2xl font-bold mt-1 text-slate-900">{allStaff.length}</p>
            </div>
            {Object.entries(staffCounts).map(([supId, cnt]) => {
              const sup = suppliers.find((s) => s._id === supId);
              return (
                <div key={supId} className="bg-white border border-slate-200 rounded-xl p-3">
                  <p className="text-[11px] uppercase font-semibold text-slate-500 truncate">{sup?.company_name || supId}</p>
                  <p className="text-2xl font-bold mt-1 text-indigo-700">{cnt} staff</p>
                </div>
              );
            })}
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">Supplier</th>
                  <th className="p-2.5">Staff Name</th>
                  <th className="p-2.5">Mobile</th>
                  <th className="p-2.5">Role</th>
                  <th className="p-2.5">Warehouse</th>
                </tr>
              </thead>
              <tbody>
                {allStaff.length === 0 ? (
                  <tr><td colSpan={5} className="p-6 text-center text-slate-400">No supplier staff members added yet.</td></tr>
                ) : allStaff.map((st) => (
                  <tr key={st._id} className="border-t border-slate-100">
                    <td className="p-2.5 font-medium">{st.supplier?.company_name || st.supplier_id}</td>
                    <td className="p-2.5">{st.name}</td>
                    <td className="p-2.5">{st.phone}</td>
                    <td className="p-2.5 uppercase font-semibold">{st.role.replace("_", " ")}</td>
                    <td className="p-2.5">{st.warehouse?.name || "All Warehouses"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 9: ADMIN LIVE NOTIFICATIONS */}
      {activeTab === "notifications" && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-slate-800 text-sm">Supplier Activity Notifications ({adminUnread} unread)</h2>
            {adminUnread > 0 && (
              <button onClick={handleMarkAdminRead} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer">
                <FaCheckDouble /> Mark All Read
              </button>
            )}
          </div>
          {adminNotifications.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No notifications yet.</p>
          ) : (
            <div className="space-y-2">
              {adminNotifications.map((n) => (
                <div key={n._id} className={`p-3 rounded-xl border text-xs ${n.is_read ? "bg-slate-50 border-slate-200" : "bg-amber-50 border-amber-200"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">{n.title}</p>
                    <span className="text-[10px] text-slate-400">{new Date(n.created_at).toLocaleString("en-IN")}</span>
                  </div>
                  <p className="text-slate-600 mt-1">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
