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
  FaCheckDouble,
  FaTimes,
  FaTools,
  FaFileInvoiceDollar,
  FaClipboardCheck,
  FaChartBar,
  FaUserPlus,
  FaTachometerAlt,
  FaFileContract
} from "react-icons/fa";
import PlanAExtensionsPanel from "./PlanAExtensionsPanel";
import SupplierV4Panels from "./SupplierV4Panels";
import OemAgreementsTab from "./OemAgreementsTab";
import { OrderSupplierAllocationTab, OverallSettingsTab } from "./OrderSupplierAllocationTab";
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
  { id: "v4_dashboard", label: "Supplier Dashboard", icon: FaTachometerAlt },
  { id: "v4_onboarding", label: "Supplier Onboarding", icon: FaUserPlus },
  { id: "oem_agreements", label: "OEM Agreements", icon: FaFileContract },
  { id: "alerts", label: "Demand & Supply Alerts", icon: FaBell },
  { id: "warehouse", label: "WH Suppliers & Eligibility", icon: FaWarehouse },
  { id: "allocation", label: "Order Allocation & Kits", icon: FaWarehouse },
  { id: "rates", label: "Rates & Benchmark", icon: FaRupeeSign },
  { id: "payments", label: "Payment & TAT Terms", icon: FaCreditCard },
  { id: "tat", label: "TAT Triggers", icon: FaClock },
  { id: "profit", label: "Profit % (Admin Only)", icon: FaChartLine },
  { id: "v4_profit", label: "Kit Blended Profit %", icon: FaChartBar },
  { id: "service", label: "Service & QR Hub", icon: FaTools },
  { id: "approvals", label: "Approvals", icon: FaClipboardCheck },
  { id: "billing", label: "Billing & Payments", icon: FaFileInvoiceDollar },
  { id: "reports", label: "Reports", icon: FaChartBar },
  { id: "overall_settings", label: "Overall Settings", icon: FaShieldAlt },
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
    lead_time_days: 0,
    district_names: ""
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
  const [masterBenchmarks, setMasterBenchmarks] = useState([]);
  const [ratesView, setRatesView] = useState("supplier_rates"); // 'supplier_rates' | 'master_benchmarks'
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
    target_rate: "",
    market_reference_rate: "",
    gst_percent: "18",
    freight_charge: "0",
    other_charges: "0",
    valid_from: "",
    valid_to: "",
    delivery_conditions: "",
    rate_mode: "fixed",
    quantity_slabs: [{ min_qty: "1", max_qty: "50", asking_rate: "" }]
  });
  const [negotiateTarget, setNegotiateTarget] = useState(null);
  const [negotiateMsg, setNegotiateMsg] = useState("");
  const [negotiateCounter, setNegotiateCounter] = useState("");
  const [negotiateVisibility, setNegotiateVisibility] = useState("shared");
  const [negotiateBusy, setNegotiateBusy] = useState(false);
  const [sendToDirectorFlag, setSendToDirectorFlag] = useState(false);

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
  const [paymentOverrides, setPaymentOverrides] = useState([]);

  // TAT configs
  const [tatConfigs, setTatConfigs] = useState([]);
  const [tatForm, setTatForm] = useState({ id: null, scope: "global", supplier_id: "", warehouse_id: "", order_type: "all", expected_tat_days: 7, triggers: DEFAULT_TAT_TRIGGERS });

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
  const [oemAgrReviewCount, setOemAgrReviewCount] = useState(0);
  const [allStaff, setAllStaff] = useState([]);
  const [staffCounts, setStaffCounts] = useState({});

  // Unified enterprise filters (State-wise / Supplier-wise / Warehouse-wise) + Form Toggles
  const [filterState, setFilterState] = useState("");
  const [filterSupplier, setFilterSupplier] = useState("");
  const [filterWarehouse, setFilterWarehouse] = useState("");
  const [showMappingForm, setShowMappingForm] = useState(false);
  const [showRateForm, setShowRateForm] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [showTatForm, setShowTatForm] = useState(false);
  // Stage 1: Alert -> Create PO modal & Profit -> Set Net Sales modal
  const [poModalAlert, setPoModalAlert] = useState(null);
  const [eligibleForAlert, setEligibleForAlert] = useState([]);
  const [poAllocSupplier, setPoAllocSupplier] = useState("");
  const [poAllocQty, setPoAllocQty] = useState("");
  const [poAllocPrice, setPoAllocPrice] = useState("");
  const [poDeliveryDays, setPoDeliveryDays] = useState("7");
  const [poNotes, setPoNotes] = useState("");
  const [poNetSalesInput, setPoNetSalesInput] = useState("");
  const [netSalesTarget, setNetSalesTarget] = useState(null);
  const [netSalesValue, setNetSalesValue] = useState("");
  const [rateReviewTarget, setRateReviewTarget] = useState(null); // { card, status: 'approved' | 'rejected' }
  const [rateReviewAgreed, setRateReviewAgreed] = useState("");
  const [rateReviewRemarks, setRateReviewRemarks] = useState("");
  const [rateReviewBusy, setRateReviewBusy] = useState(false);

  const notify = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadBase = useCallback(async () => {
    const headers = authHeaderObj();
    const [whRes, supRes, catRes, mapRes, agrRes] = await Promise.allSettled([
      axios.get(`${MGMT_API}/warehouses`, { headers }),
      axios.get(`${MGMT_API}/suppliers-lite`, { headers }),
      axios.get(`${MGMT_API}/product-catalog`, { headers }),
      axios.get(`${MGMT_API}/warehouse-mappings`, { headers }),
      axios.get(`${MGMT_API}/oem-agreements`, { headers, params: { status: "signed_by_supplier" } })
    ]);
    if (whRes.status === "fulfilled") setWarehouses(whRes.value?.data?.data || []);
    if (supRes.status === "fulfilled") setSuppliers(supRes.value?.data?.data || []);
    if (catRes.status === "fulfilled" && catRes.value?.data?.data) setCatalog(catRes.value.data.data);
    if (mapRes.status === "fulfilled") setWhMappings(mapRes.value?.data?.data || []);
    if (agrRes.status === "fulfilled") setOemAgrReviewCount(agrRes.value?.data?.summary?.signed_by_supplier || 0);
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
        const [rRes, bRes] = await Promise.all([
          axios.get(`${MGMT_API}/rate-cards`, { headers }),
          axios.get(`${MGMT_API}/benchmarks/master`, { headers })
        ]);
        setRateCards(rRes.data?.data || []);
        setRateSummary(rRes.data?.summary || { total: 0, above_benchmark_count: 0 });
        setMasterBenchmarks(bRes.data?.data || []);
      } else if (tab === "payments") {
        const [gRes, oRes] = await Promise.all([
          axios.get(`${MGMT_API}/payment-settings/general`, { headers }),
          axios.get(`${MGMT_API}/payment-settings/overrides`, { headers })
        ]);
        if (gRes.data?.data) setGeneralPay((p) => ({ ...p, ...gRes.data.data }));
        setPaymentOverrides(oRes.data?.data || []);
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
      setShowMappingForm(false);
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
      const cleanSlabs = rateForm.rate_mode === "quantity_slab"
        ? (rateForm.quantity_slabs || [])
            .filter((s) => Number(s.min_qty) >= 1 && Number(s.asking_rate) > 0)
            .map((s) => ({
              min_qty: Number(s.min_qty),
              max_qty: s.max_qty === "" ? null : Number(s.max_qty),
              asking_rate: Number(s.asking_rate)
            }))
        : [];
      await axios.post(`${MGMT_API}/rate-cards`, { ...rateForm, quantity_slabs: cleanSlabs }, { headers: authHeaderObj() });
      notify("Rate card saved & benchmark variance computed");
      setRateForm((p) => ({
        ...p,
        asking_rate: "", agreed_rate: "", benchmark_rate: "", target_rate: "", market_reference_rate: "",
        quantity_slabs: [{ min_qty: "1", max_qty: "50", asking_rate: "" }]
      }));
      setShowRateForm(false);
      await loadTabData("rates");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save rate card", "error");
    }
  };

  const handleReviewRate = (card, approvalStatus) => {
    const defaultAgreed = card.approval_status === "approved" && card.agreed_rate
      ? card.agreed_rate
      : card.asking_rate;
    setRateReviewTarget({ card, status: approvalStatus });
    setRateReviewAgreed(defaultAgreed !== null && defaultAgreed !== undefined ? String(defaultAgreed) : "");
    setRateReviewRemarks("");
    setSendToDirectorFlag(false);
  };

  const handleConfirmRateReview = async (e) => {
    e.preventDefault();
    if (!rateReviewTarget) return;
    const { card, status: approvalStatus } = rateReviewTarget;
    let agreedRate = card.agreed_rate ?? card.asking_rate;
    if (approvalStatus === "approved") {
      const num = Number(rateReviewAgreed);
      if (!Number.isFinite(num) || num <= 0) {
        notify("Please enter a valid positive agreed rate", "error");
        return;
      }
      agreedRate = num;
    }
    setRateReviewBusy(true);
    try {
      await axios.patch(
        `${MGMT_API}/rate-cards/${card._id}/review`,
        {
          approval_status: approvalStatus,
          agreed_rate: agreedRate,
          remarks: rateReviewRemarks.trim() || null,
          send_to_director: approvalStatus === "approved" ? sendToDirectorFlag : false
        },
        { headers: authHeaderObj() }
      );
      notify(sendToDirectorFlag && approvalStatus === "approved" ? "Escalated to Director Approvals" : `Rate ${approvalStatus} (Supplier notified via live SSE)`);
      setRateReviewTarget(null);
      await loadTabData("rates");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to review rate", "error");
    } finally {
      setRateReviewBusy(false);
    }
  };

  const handleSaveGeneralPay = async (e) => {
    e.preventDefault();
    try {
      await axios.put(`${MGMT_API}/payment-settings/general`, generalPay, { headers: authHeaderObj() });
      notify("General payment settings saved");
      await loadTabData("payments");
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
      notify("Supplier-wise payment rule saved");
      setShowPaymentForm(false);
      await loadTabData("payments");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save supplier override", "error");
    }
  };

  const handleSaveTat = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${MGMT_API}/tat-configs`, tatForm, { headers: authHeaderObj() });
      notify("Dynamic TAT trigger configuration saved");
      setShowTatForm(false);
      setTatForm({ id: null, scope: "global", supplier_id: "", warehouse_id: "", order_type: "all", expected_tat_days: 7, triggers: DEFAULT_TAT_TRIGGERS });
      await loadTabData("tat");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save TAT config", "error");
    }
  };

  const openNewTatModal = () => {
    setTatForm({ id: null, scope: "global", supplier_id: "", warehouse_id: "", order_type: "all", expected_tat_days: 7, triggers: DEFAULT_TAT_TRIGGERS.map((t) => ({ ...t })) });
    setShowTatForm(true);
  };

  const openEditTatModal = (cfg) => {
    setTatForm({
      id: cfg._id,
      scope: cfg.scope || "global",
      supplier_id: cfg.supplier_id ? String(cfg.supplier_id) : "",
      warehouse_id: cfg.warehouse_id ? String(cfg.warehouse_id) : "",
      order_type: cfg.order_type || "all",
      expected_tat_days: cfg.expected_tat_days ?? 7,
      triggers: Array.isArray(cfg.triggers) && cfg.triggers.length > 0 ? cfg.triggers : DEFAULT_TAT_TRIGGERS.map((t) => ({ ...t }))
    });
    setShowTatForm(true);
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

  const handleOpenPoModal = async (alert) => {
    setPoModalAlert(alert);
    setPoAllocQty(String(Math.max(1, Number(alert.net_shortfall_qty || alert.last_order_qty || 1))));
    setPoAllocSupplier("");
    setPoAllocPrice("");
    setPoDeliveryDays("7");
    setPoNotes("");
    setPoNetSalesInput("");
    try {
      const res = await axios.get(`${MGMT_API}/demand-alerts/${alert._id}/eligible-suppliers`, { headers: authHeaderObj() });
      const list = res.data?.data || [];
      setEligibleForAlert(list);
      if (list.length > 0) {
        setPoAllocSupplier(list[0].supplier_id);
        setPoAllocPrice(list[0].approved_rate?.unit_price ?? "");
        setPoDeliveryDays(String(list[0].lead_time_days > 0 ? list[0].lead_time_days : 7));
      }
    } catch {
      setEligibleForAlert([]);
      notify("Failed to load eligible suppliers for alert", "error");
    }
  };

  const handleCreatePoFromAlert = async (e) => {
    e.preventDefault();
    if (!poModalAlert || !poAllocSupplier) return;
    try {
      await axios.post(
        `${MGMT_API}/demand-alerts/${poModalAlert._id}/create-po`,
        {
          allocations: [{ supplier_id: poAllocSupplier, qty: Number(poAllocQty), unit_price: poAllocPrice !== "" ? Number(poAllocPrice) : undefined }],
          expected_delivery_days: Number(poDeliveryDays) || 7,
          notes: poNotes.trim() || null,
          net_sales_value_excl_gst: poNetSalesInput !== "" ? Number(poNetSalesInput) : null
        },
        { headers: authHeaderObj() }
      );
      notify("Supply PO created with locked rate & payment snapshot");
      setPoModalAlert(null);
      await loadTabData("alerts");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to create PO from alert", "error");
    }
  };

  const handleUpdateNetSales = async (e) => {
    e.preventDefault();
    if (!netSalesTarget) return;
    try {
      await axios.patch(
        `${MGMT_API}/profitability/orders/${netSalesTarget.po_id}/net-sales`,
        { net_sales_value_excl_gst: Number(netSalesValue) },
        { headers: authHeaderObj() }
      );
      notify("Net Sales saved & Profit % recalculated");
      setNetSalesTarget(null);
      await loadTabData("profit");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update net sales", "error");
    }
  };

  const handleRunTatCheck = async () => {
    try {
      const res = await axios.post(`${MGMT_API}/tat/run-check`, {}, { headers: authHeaderObj() });
      const d = res.data?.data || {};
      notify(`TAT Check done: ${d.checked_pos || 0} POs, ${d.checked_tickets || 0} tickets · ${d.alerts_emitted || 0} alerts emitted`);
    } catch {
      notify("Failed to run TAT check", "error");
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

  // Derived filter options (100% live from warehouses & suppliers)
  const stateOptions = [...new Set(warehouses.map((w) => w.state_name).filter(Boolean))].sort();
  const hasActiveFilters = Boolean(filterState || filterSupplier || filterWarehouse);
  const clearFilters = () => {
    setFilterState("");
    setFilterSupplier("");
    setFilterWarehouse("");
  };

  // Map supplierId -> Set of states from assigned warehouses (used for Payment Rules state filter)
  const supplierStatesMap = {};
  const supplierWhsMap = {};
  for (const m of whMappings) {
    const sid = String(m.supplier_id);
    if (!supplierStatesMap[sid]) supplierStatesMap[sid] = new Set();
    if (!supplierWhsMap[sid]) supplierWhsMap[sid] = new Set();
    if (m.warehouse?.state_name) supplierStatesMap[sid].add(m.warehouse.state_name);
    if (m.warehouse_id) supplierWhsMap[sid].add(String(m.warehouse_id));
  }

  const filteredMappings = whMappings.filter((m) => {
    if (filterState && m.warehouse?.state_name !== filterState) return false;
    if (filterSupplier && String(m.supplier_id) !== filterSupplier) return false;
    if (filterWarehouse && String(m.warehouse_id) !== filterWarehouse) return false;
    return true;
  });

  const filteredRates = rateCards.filter((c) => {
    if (filterState && c.warehouse?.state_name !== filterState) return false;
    if (filterSupplier && String(c.supplier_id) !== filterSupplier) return false;
    if (filterWarehouse && String(c.warehouse_id) !== filterWarehouse) return false;
    return true;
  });

  const filteredPaymentOverrides = paymentOverrides.filter((ov) => {
    const sid = String(ov.supplier_id);
    if (filterSupplier && sid !== filterSupplier) return false;
    if (filterState && !(supplierStatesMap[sid]?.has(filterState))) return false;
    if (filterWarehouse && !(supplierWhsMap[sid]?.has(filterWarehouse))) return false;
    return true;
  });

  const filteredTatConfigs = tatConfigs.filter((cfg) => {
    if (cfg.scope === "global" && !hasActiveFilters) return true;
    const sid = cfg.supplier_id ? String(cfg.supplier_id) : "";
    const wid = cfg.warehouse_id ? String(cfg.warehouse_id) : "";
    if (filterSupplier && sid !== filterSupplier) return false;
    if (filterWarehouse && wid !== filterWarehouse) return false;
    if (filterState) {
      const whMatch = cfg.warehouse?.state_name === filterState;
      const supMatch = sid && supplierStatesMap[sid]?.has(filterState);
      if (!whMatch && !supMatch) return false;
    }
    return true;
  });

  const renderModalShell = (isOpen, onClose, title, subtitle, maxWidthClass, children) => {
    if (!isOpen) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full ${maxWidthClass} max-h-[90vh] flex flex-col overflow-hidden`}>
          <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/80">
            <div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
              {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close popup"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
            >
              <FaTimes className="text-sm" />
            </button>
          </div>
          <div className="p-6 overflow-y-auto flex-1 space-y-5 bg-white">
            {children}
          </div>
        </div>
      </div>
    );
  };

  const renderFilterBar = (primaryBtnLabel, _isOpen, onOpen) => (
    <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5 flex-1">
        <select
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
          value={filterState}
          onChange={(e) => setFilterState(e.target.value)}
        >
          <option value="">All States ({stateOptions.length})</option>
          {stateOptions.map((st) => <option key={st} value={st}>{st}</option>)}
        </select>
        <select
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
          value={filterSupplier}
          onChange={(e) => setFilterSupplier(e.target.value)}
        >
          <option value="">All Partners ({suppliers.length})</option>
          {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}
        </select>
        <select
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
          value={filterWarehouse}
          onChange={(e) => setFilterWarehouse(e.target.value)}
        >
          <option value="">All Warehouses ({warehouses.length})</option>
          {warehouses
            .filter((w) => !filterState || w.state_name === filterState)
            .map((w) => <option key={w._id} value={w._id}>{w.name}{w.state_name ? ` (${w.state_name})` : ""}</option>)}
        </select>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="px-2.5 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
          >
            Clear Filters
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer bg-indigo-600 text-white hover:bg-indigo-700"
      >
        <FaPlus />
        {primaryBtnLabel}
      </button>
    </div>
  );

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
            : id === "oem_agreements" ? oemAgrReviewCount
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
                      <td className="p-2.5">
                        <p className="font-semibold text-slate-900">{a.warehouse_name || a.warehouse_id}</p>
                        {a.warehouse_state && <p className="text-[10px] text-slate-500">{a.warehouse_state}</p>}
                      </td>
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
                      <td className="p-2.5 uppercase font-semibold whitespace-nowrap">
                        <span className="mr-2">{a.status}</span>
                        {a.status === "open" && (
                          <button type="button" onClick={() => handleOpenPoModal(a)} className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold cursor-pointer hover:bg-indigo-700">
                            Create PO
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {renderModalShell(
            Boolean(poModalAlert),
            () => setPoModalAlert(null),
            "Create Supply PO from Demand Alert",
            poModalAlert ? `${poModalAlert.warehouse_name || "Warehouse"}${poModalAlert.warehouse_state ? ` (${poModalAlert.warehouse_state})` : ""} · ${poModalAlert.item_name}` : "",
            "max-w-3xl",
            (() => {
              const selectedEl = eligibleForAlert.find((x) => x.supplier_id === poAllocSupplier) || null;
              const estPoValue = (Number(poAllocQty) || 0) * (Number(poAllocPrice) || 0);
              const netSalesNum = poNetSalesInput !== "" ? Number(poNetSalesInput) : 0;
              const estProfitPct = netSalesNum > 0 && estPoValue > 0
                ? (((netSalesNum - estPoValue) / netSalesNum) * 100).toFixed(2)
                : null;
              const hasApprovedRate = Boolean(selectedEl?.approved_rate?.unit_price);
              return (
                <form onSubmit={handleCreatePoFromAlert} className="space-y-4">
                  {/* 1. Alert Context Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Order Type</p>
                      <p className="text-xs font-black text-indigo-700 uppercase mt-0.5">{(poModalAlert?.order_type || "").replace("_", " ")}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Last Order</p>
                      <p className="text-xs font-black text-slate-900 mt-0.5">{poModalAlert?.last_order_qty ?? 0}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Live Open</p>
                      <p className="text-xs font-black text-slate-900 mt-0.5">{poModalAlert?.live_open_qty ?? 0}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Stock + PO</p>
                      <p className="text-xs font-black text-slate-900 mt-0.5">{(poModalAlert?.available_stock_qty || 0) + (poModalAlert?.in_transit_po_qty || 0)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Shortfall</p>
                      <p className="text-xs font-black text-rose-700 mt-0.5">{poModalAlert?.net_shortfall_qty ?? 0}</p>
                    </div>
                  </div>

                  {/* 2. Supplier Selection */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">1. Select Eligible Warehouse-Mapped Supplier *</label>
                    {eligibleForAlert.length === 0 ? (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                        Is warehouse par abhi koi active Supplier/OEM linked nahi hai. Pehle <strong>WH Suppliers &amp; Eligibility</strong> tab mein supplier link karein.
                      </div>
                    ) : (
                      <select
                        required
                        className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none"
                        value={poAllocSupplier}
                        onChange={(e) => {
                          setPoAllocSupplier(e.target.value);
                          const found = eligibleForAlert.find((x) => x.supplier_id === e.target.value);
                          setPoAllocPrice(found?.approved_rate?.unit_price ?? "");
                          setPoDeliveryDays(String(found?.lead_time_days > 0 ? found.lead_time_days : 7));
                        }}
                      >
                        <option value="">Choose supplier...</option>
                        {eligibleForAlert.map((el) => (
                          <option key={el.supplier_id} value={el.supplier_id}>
                            {el.supplier?.company_name} · {el.role_in_warehouse.replace("_", " ").toUpperCase()}{el.is_preferred ? " ★ Preferred" : ""}{el.approved_rate ? ` · Approved ₹${Number(el.approved_rate.unit_price).toLocaleString("en-IN")}` : " · No Approved Rate"}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* 3. Selected Supplier Commercial Snapshot (Read-Only preview of what gets LOCKED on PO) */}
                  {selectedEl && (
                    <div className={`rounded-xl p-3.5 border space-y-2.5 text-xs ${hasApprovedRate ? "bg-emerald-50/60 border-emerald-200" : "bg-amber-50/70 border-amber-200"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold uppercase text-indigo-700">
                            {selectedEl.role_in_warehouse.replace("_", " ")}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold uppercase text-slate-700">
                            {selectedEl.priority} priority
                          </span>
                          <span className="text-[11px] font-semibold text-slate-600">
                            Capacity: <strong>{selectedEl.supply_capacity || 0}</strong> · Lead Time: <strong>{selectedEl.lead_time_days || 7}d</strong>
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${hasApprovedRate ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {hasApprovedRate ? "Approved Rate Auto-Loaded" : "Manual Rate Required"}
                        </span>
                      </div>

                      {!hasApprovedRate && (
                        <p className="text-[11px] text-amber-900 font-medium">
                          Is supplier &amp; warehouse ke liye abhi <strong>Rates &amp; Benchmark</strong> tab mein koi <strong>Approved Rate Card</strong> nahi hai — isliye Unit Price blank hai. Aap neeche final agreed rate enter karke PO lock kar sakte hain.
                        </p>
                      )}

                      {hasApprovedRate && selectedEl.approved_rate.is_above_benchmark && (
                        <p className="text-[11px] text-rose-700 font-bold">
                          ⚠ Above Benchmark by +{selectedEl.approved_rate.variance_percent}% (Benchmark: {fmtINR(selectedEl.approved_rate.benchmark_rate)})
                        </p>
                      )}

                      <div className="pt-2 border-t border-slate-200/70 flex flex-wrap gap-4 text-[11px] text-slate-700">
                        <span><strong>Payment Terms (Locked on PO):</strong> {selectedEl.effective_payment_terms?.credit_period_days ?? 0} days credit</span>
                        <span>Advance: <strong>{selectedEl.effective_payment_terms?.advance_percent ?? 0}%</strong></span>
                        <span>TDS: <strong>{selectedEl.effective_payment_terms?.tds_percent ?? 0}%</strong></span>
                        <span className="uppercase text-[10px] font-bold text-slate-500">({selectedEl.effective_payment_terms?.source === "supplier_override" ? "Custom Override" : "Global Default"})</span>
                      </div>
                    </div>
                  )}

                  {/* 4. Order Quantity, Price & Delivery Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">PO Quantity *</label>
                      <input required type="number" min="1" className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={poAllocQty} onChange={(e) => setPoAllocQty(e.target.value)} />
                      <p className="text-[10px] text-slate-400 mt-0.5">Suggested: {poModalAlert?.net_shortfall_qty ?? 0} units</p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Unit Price (₹ excl. GST) *</label>
                      <input required type="number" min="1" step="0.01" placeholder={hasApprovedRate ? "Auto-loaded" : "e.g. 28500"} className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={poAllocPrice} onChange={(e) => setPoAllocPrice(e.target.value)} />
                      <p className="text-[10px] text-slate-400 mt-0.5">Locks permanently on PO</p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Delivery Timeline (Days)</label>
                      <input type="number" min="1" className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={poDeliveryDays} onChange={(e) => setPoDeliveryDays(e.target.value)} />
                      <p className="text-[10px] text-slate-400 mt-0.5">Used for TAT tracking</p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Net Sales (₹ excl. GST)</label>
                      <input type="number" min="0" step="0.01" className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" placeholder="Optional — for Profit %" value={poNetSalesInput} onChange={(e) => setPoNetSalesInput(e.target.value)} />
                      <p className="text-[10px] text-slate-400 mt-0.5">Admin-only (hidden from supplier)</p>
                    </div>
                  </div>

                  {/* 5. Supplier Note */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Notes / Dispatch Instructions (Optional)</label>
                    <input className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:border-indigo-500 outline-none" placeholder="e.g. Urgent repeat stock required for Surat region" value={poNotes} onChange={(e) => setPoNotes(e.target.value)} />
                  </div>

                  {/* 6. Live Calculation Preview Bar */}
                  <div className="rounded-xl bg-slate-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-5 text-xs">
                      <div>
                        <p className="text-[10px] uppercase text-slate-400 font-bold">Est. PO Value (excl. GST)</p>
                        <p className="text-base font-black">{fmtINR(estPoValue)}</p>
                      </div>
                      {estProfitPct !== null && (
                        <div>
                          <p className="text-[10px] uppercase text-slate-400 font-bold">Est. Profit % (Admin Only)</p>
                          <p className={`text-base font-black ${Number(estProfitPct) >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{estProfitPct}%</p>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => setPoModalAlert(null)} className="px-4 py-2 rounded-xl border border-slate-600 text-slate-200 text-xs font-bold cursor-pointer hover:bg-slate-800">Cancel</button>
                      <button type="submit" disabled={!poAllocSupplier || eligibleForAlert.length === 0} className="px-5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                        <FaSave /> Create PO &amp; Lock Snapshot
                      </button>
                    </div>
                  </div>
                </form>
              );
            })()
          )}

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
          {renderFilterBar("Link Supplier & Eligibility", showMappingForm, () => setShowMappingForm(true))}

          {renderModalShell(
            showMappingForm,
            () => setShowMappingForm(false),
            "Link Supplier & Order-Type Eligibility",
            "Assign a Supplier/OEM to a warehouse and configure order-type eligibility (Loose vs Bulk PO).",
            "max-w-4xl",
            <div className="space-y-5">
              <form onSubmit={handleSaveMapping} className="bg-slate-50/70 border border-slate-200 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-slate-900 text-sm">1. Warehouse-Wise Supplier Assignment (Admin-Only Role Control)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Warehouse *</label>
                    <select required className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold" value={mappingForm.warehouse_id} onChange={(e) => setMappingForm({ ...mappingForm, warehouse_id: e.target.value })}>
                      <option value="">Select Warehouse</option>
                      {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name} {w.state_name ? `(${w.state_name})` : ""}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Supplier / OEM *</label>
                    <select
                      required
                      className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                      value={mappingForm.supplier_id}
                      onChange={(e) => {
                        const sid = e.target.value;
                        const sup = suppliers.find((x) => String(x._id) === String(sid));
                        setMappingForm({
                          ...mappingForm,
                          supplier_id: sid,
                          role_in_warehouse: sup?.partner_type || "supplier",
                          supply_capacity: Number(sup?.supply_capacity || 0)
                        });
                      }}
                    >
                      <option value="">Select Supplier</option>
                      {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name} ({s.brand_name})</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Role in Warehouse (Locked)</label>
                    <select
                      disabled
                      className="w-full mt-1 px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-indigo-700 cursor-not-allowed"
                      value={mappingForm.role_in_warehouse}
                    >
                      <option value="supplier">Supplier (Own Brand)</option>
                      <option value="oem_partner">OEM Partner (SOLARKITS)</option>
                      <option value="both">Both (OEM + Own Brand)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Linked Brand (Locked)</label>
                    <input
                      readOnly
                      disabled
                      className="w-full mt-1 px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-not-allowed"
                      value={suppliers.find((x) => String(x._id) === String(mappingForm.supplier_id))?.brand_name || "Select Supplier First"}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Priority</label>
                    <select className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold" value={mappingForm.priority} onChange={(e) => setMappingForm({ ...mappingForm, priority: e.target.value })}>
                      <option value="primary">Primary</option>
                      <option value="secondary">Secondary</option>
                      <option value="backup">Backup</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Linked Capacity (Locked)</label>
                    <input
                      readOnly
                      disabled
                      type="number"
                      className="w-full mt-1 px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-not-allowed"
                      value={mappingForm.supply_capacity}
                    />
                  </div>
                  <div className="sm:col-span-2 md:col-span-3">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Optional Districts (comma-separated, leave blank = entire WH territory)</label>
                    <input
                      className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                      placeholder="e.g. Ahmedabad, Surat, Vadodara"
                      value={mappingForm.district_names || ""}
                      onChange={(e) => setMappingForm({ ...mappingForm, district_names: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2 md:col-span-3 flex items-center justify-between pt-1">
                    <span className="text-[10px] font-semibold text-slate-500">Role, Brand &amp; Capacity auto-sync from Supplier Onboarding (read-only here).</span>
                    <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer">
                      <FaSave /> Save &amp; Link Supplier
                    </button>
                  </div>
                </div>
              </form>

              <form onSubmit={handleSaveEligibility} className="bg-slate-50/70 border border-slate-200 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-slate-900 text-sm">2. Order-Type Eligibility (Loose vs Bulk PO)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Order Type</label>
                    <select className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold" value={eligForm.order_type} onChange={(e) => setEligForm({ ...eligForm, order_type: e.target.value })}>
                      <option value="loose">Loose Qty Orders</option>
                      <option value="bulk_po">Bulk PO Orders</option>
                      <option value="regular">Regular</option>
                      <option value="project">Project</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Preferred Supplier Type</label>
                    <select className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold" value={eligForm.preferred_supplier_type} onChange={(e) => setEligForm({ ...eligForm, preferred_supplier_type: e.target.value })}>
                      <option value="supplier">Regular Supplier (Own Brand)</option>
                      <option value="oem_partner">OEM Partner (SOLARKITS)</option>
                      <option value="both">Both</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pb-2 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={eligForm.allow_multi_brand} onChange={(e) => setEligForm({ ...eligForm, allow_multi_brand: e.target.checked })} />
                    Allow Multi-Brand
                  </label>
                  <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer">
                    <FaSave /> Save Eligibility ({eligibilityRules.length})
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Warehouse-Supplier Mappings</h3>
              <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">{filteredMappings.length} Shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <th className="px-5 py-3">Warehouse</th>
                    <th className="px-4 py-3">State</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Role (Admin-Set)</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3 text-right">Capacity</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMappings.length === 0 ? (
                    <tr><td colSpan={7} className="px-5 py-8 text-center text-slate-400">No warehouse-supplier mappings match the current filters.</td></tr>
                  ) : filteredMappings.map((m) => (
                    <tr key={m._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-bold text-slate-900">{m.warehouse?.name || m.warehouse_id}</td>
                      <td className="px-4 py-3 text-slate-600">{m.warehouse?.state_name || "—"}</td>
                      <td className="px-4 py-3 font-medium">{m.supplier?.company_name || m.supplier_id}</td>
                      <td className="px-4 py-3 uppercase font-bold text-indigo-700">{m.role_in_warehouse}</td>
                      <td className="px-4 py-3 uppercase text-slate-600">{m.priority}</td>
                      <td className="px-4 py-3 text-right font-semibold">{m.supply_capacity}</td>
                      <td className="px-5 py-3 text-right">
                        <button onClick={() => handleDeleteMapping(m._id)} className="text-rose-600 hover:text-rose-800 cursor-pointer"><FaTrash /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RATES & BENCHMARK HIGHLIGHT */}
      {activeTab === "rates" && (
        <div className="space-y-4">
          {renderFilterBar("Add / Compare Rate", showRateForm, () => setShowRateForm(true))}

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRatesView("supplier_rates")}
                className={`px-3.5 py-1.5 rounded-xl font-bold cursor-pointer border transition ${ratesView === "supplier_rates" ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"}`}
              >
                Supplier Rates vs Benchmark ({filteredRates.length})
              </button>
              <button
                type="button"
                onClick={() => setRatesView("master_benchmarks")}
                className={`px-3.5 py-1.5 rounded-xl font-bold cursor-pointer border transition ${ratesView === "master_benchmarks" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"}`}
              >
                Master Benchmark Prices ({masterBenchmarks.length})
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-semibold">Shown Rate Cards: {filteredRates.length} / {rateSummary.total}</span>
              <span className="px-3 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 font-bold inline-flex items-center gap-1.5">
                <FaExclamationTriangle /> Above Benchmark: {filteredRates.filter((r) => r.is_above_benchmark).length}
              </span>
            </div>
          </div>

          {ratesView === "master_benchmarks" && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Live Master Benchmark Prices (from SKU Master / Product Configuration)</h3>
                  <p className="text-[11px] text-slate-500">Single source of truth (`core_db.product_sku_prices`). Any supplier rate above these values is automatically highlighted red.</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">{masterBenchmarks.length} Active SKUs</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <th className="px-5 py-3">Template</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3">SKU Code</th>
                      <th className="px-4 py-3 text-right">Benchmark Price</th>
                      <th className="px-4 py-3 text-right">Base Price</th>
                      <th className="px-5 py-3">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {masterBenchmarks.length === 0 ? (
                      <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">No active benchmark prices found in product_sku_prices yet.</td></tr>
                    ) : masterBenchmarks.map((b) => (
                      <tr key={b._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                        <td className="px-5 py-2.5 font-semibold text-indigo-700">{b.template_name}</td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{b.product_name}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{b.sku_code}</td>
                        <td className="px-4 py-2.5 text-right font-black text-slate-900">{fmtINR(b.benchmark_price)}</td>
                        <td className="px-4 py-2.5 text-right text-slate-500">{fmtINR(b.base_price)}</td>
                        <td className="px-5 py-2.5 text-slate-500">{b.updated_at ? new Date(b.updated_at).toLocaleDateString("en-IN") : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {renderModalShell(
            showRateForm,
            () => setShowRateForm(false),
            "Add / Compare Supplier Rate",
            "Select Supplier & Warehouse first, then Active Industry/Category and Product Configuration.",
            "max-w-4xl",
          <form onSubmit={handleSaveRate} className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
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

            {/* Step 4: Pricing Mode, Comparison & Save */}
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Rate Mode</label>
                  <select className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-indigo-500" value={rateForm.rate_mode} onChange={(e) => setRateForm({ ...rateForm, rate_mode: e.target.value })}>
                    <option value="fixed">Fixed Unit Rate</option>
                    <option value="quantity_slab">Quantity Slab</option>
                    <option value="order_time">Order-Time OEM Rate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Asking Rate (₹) *</label>
                  <input required type="number" step="0.01" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-indigo-500 outline-none" placeholder="e.g. 10000" value={rateForm.asking_rate} onChange={(e) => setRateForm({ ...rateForm, asking_rate: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Agreed Rate (₹)</label>
                  <input type="number" step="0.01" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-indigo-500 outline-none" placeholder="Optional" value={rateForm.agreed_rate} onChange={(e) => setRateForm({ ...rateForm, agreed_rate: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Benchmark Rate (₹)</label>
                  <input type="number" step="0.01" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-indigo-500 outline-none" placeholder="Auto from SKU or manual" value={rateForm.benchmark_rate} onChange={(e) => setRateForm({ ...rateForm, benchmark_rate: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Target Rate (₹)</label>
                  <input type="number" step="0.01" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" placeholder="Admin only" value={rateForm.target_rate} onChange={(e) => setRateForm({ ...rateForm, target_rate: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Market Ref (₹)</label>
                  <input type="number" step="0.01" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" placeholder="Optional" value={rateForm.market_reference_rate} onChange={(e) => setRateForm({ ...rateForm, market_reference_rate: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">GST %</label>
                  <input type="number" step="0.1" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" value={rateForm.gst_percent} onChange={(e) => setRateForm({ ...rateForm, gst_percent: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Freight (₹)</label>
                  <input type="number" step="0.01" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" value={rateForm.freight_charge} onChange={(e) => setRateForm({ ...rateForm, freight_charge: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Valid From</label>
                  <input type="date" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" value={rateForm.valid_from} onChange={(e) => setRateForm({ ...rateForm, valid_from: e.target.value })} />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Valid To</label>
                  <input type="date" className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs" value={rateForm.valid_to} onChange={(e) => setRateForm({ ...rateForm, valid_to: e.target.value })} />
                </div>
              </div>
              {rateForm.rate_mode === "quantity_slab" && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Quantity Slabs (e.g. 1–50, 51–100, 101+)</span>
                    <button type="button" onClick={() => setRateForm((p) => ({ ...p, quantity_slabs: [...(p.quantity_slabs || []), { min_qty: "", max_qty: "", asking_rate: "" }] }))} className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold cursor-pointer">+ Add Slab</button>
                  </div>
                  {(rateForm.quantity_slabs || []).map((s, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input type="number" min="1" placeholder="Min Qty" value={s.min_qty} onChange={(e) => setRateForm((p) => ({ ...p, quantity_slabs: p.quantity_slabs.map((x, i) => (i === idx ? { ...x, min_qty: e.target.value } : x)) }))} className="col-span-3 px-2.5 py-1.5 bg-white border rounded-lg" />
                      <input type="number" min="1" placeholder="Max (blank=above)" value={s.max_qty} onChange={(e) => setRateForm((p) => ({ ...p, quantity_slabs: p.quantity_slabs.map((x, i) => (i === idx ? { ...x, max_qty: e.target.value } : x)) }))} className="col-span-4 px-2.5 py-1.5 bg-white border rounded-lg" />
                      <input type="number" step="0.01" placeholder="Asking Rate (₹)" value={s.asking_rate} onChange={(e) => setRateForm((p) => ({ ...p, quantity_slabs: p.quantity_slabs.map((x, i) => (i === idx ? { ...x, asking_rate: e.target.value } : x)) }))} className="col-span-4 px-2.5 py-1.5 bg-white border rounded-lg font-semibold" />
                      <button type="button" onClick={() => setRateForm((p) => ({ ...p, quantity_slabs: p.quantity_slabs.length > 1 ? p.quantity_slabs.filter((_, i) => i !== idx) : p.quantity_slabs }))} className="col-span-1 text-rose-600 font-bold cursor-pointer">×</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-end">
                <button type="submit" className="px-6 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs cursor-pointer inline-flex items-center gap-2">
                  <FaSave /> Save Rate
                </button>
              </div>
            </div>
          </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <th className="p-2.5">Supplier</th>
                  <th className="p-2.5">Warehouse</th>
                  <th className="p-2.5">Project / Product</th>
                  <th className="p-2.5">SKU / Kit</th>
                  <th className="p-2.5 text-right">Asking</th>
                  <th className="p-2.5 text-right">Agreed</th>
                  <th className="p-2.5 text-right">Bench / Target / Last PO</th>
                  <th className="p-2.5 text-right">Variance</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRates.length === 0 ? (
                  <tr><td colSpan={10} className="p-6 text-center text-slate-400">No rate cards match the current filters.</td></tr>
                ) : filteredRates.map((c) => (
                  <tr key={c._id} className={`border-t ${c.is_above_benchmark ? "bg-amber-50/90 border-amber-200" : "border-slate-100"}`}>
                    <td className="p-2.5 font-medium">{c.supplier?.company_name || c.supplier_id}</td>
                    <td className="p-2.5">{c.warehouse?.name || c.warehouse_id}</td>
                    <td className="p-2.5">
                      {c.project_type} / {c.product_type}
                      {c.rate_mode === "quantity_slab" && Array.isArray(c.quantity_slabs) && c.quantity_slabs.length > 0 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-bold">{c.quantity_slabs.length} slabs</span>
                      )}
                      {c.rate_mode === "order_time" && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[9px] font-bold">Order-Time</span>}
                    </td>
                    <td className="p-2.5">
                      {c.sku_code ? <span className="font-mono font-bold text-slate-800">{c.sku_code}</span> : <span className="text-slate-400">—</span>}
                      {c.kit_name && <p className="text-[10px] text-indigo-700 font-semibold">{c.kit_name}</p>}
                    </td>
                    <td className="p-2.5 text-right">{fmtINR(c.asking_rate)}</td>
                    <td className="p-2.5 text-right font-semibold text-emerald-700">{fmtINR(c.agreed_rate)}</td>
                    <td className="p-2.5 text-right text-[10px] leading-snug">
                      <div>Bench: <strong>{fmtINR(c.benchmark_rate)}</strong></div>
                      {c.target_rate ? <div className="text-indigo-700">Target: {fmtINR(c.target_rate)}</div> : null}
                      {c.last_purchase_rate ? <div className="text-slate-500">Last PO: {fmtINR(c.last_purchase_rate)}</div> : null}
                      {c.savings_vs_last_po > 0 ? <div className="text-emerald-700 font-bold">Save: {fmtINR(c.savings_vs_last_po)}</div> : null}
                    </td>
                    <td className="p-2.5 text-right font-bold">
                      {!c.benchmark_rate ? (
                        <span className="text-slate-400 text-[11px] font-semibold">No Benchmark</span>
                      ) : c.is_above_benchmark ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          <FaExclamationTriangle /> +{c.variance_percent}% ({fmtINR(c.variance_amount)})
                        </span>
                      ) : (
                        <span className="text-emerald-700 inline-flex items-center gap-1"><FaCheckCircle /> Within Benchmark</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        c.approval_status === "approved" ? "bg-emerald-100 text-emerald-700"
                          : c.approval_status === "rejected" ? "bg-rose-100 text-rose-700"
                          : c.approval_status === "returned" ? "bg-orange-100 text-orange-800"
                          : "bg-amber-100 text-amber-800"
                      }`}>
                        {c.approval_status}
                      </span>
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                      {c.approval_status !== "approved" && (
                        <button type="button" onClick={() => handleReviewRate(c, "approved")} className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer">
                          Approve
                        </button>
                      )}
                      {c.approval_status !== "returned" && c.approval_status !== "approved" && (
                        <button type="button" onClick={() => handleReviewRate(c, "returned")} className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-bold cursor-pointer">
                          Return
                        </button>
                      )}
                      {c.approval_status !== "rejected" && c.approval_status !== "approved" && (
                        <button type="button" onClick={() => handleReviewRate(c, "rejected")} className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer">
                          Reject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setNegotiateTarget(c); setNegotiateMsg(""); setNegotiateCounter(""); setNegotiateVisibility("shared"); }}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold cursor-pointer"
                      >
                        Negotiate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {renderModalShell(
        Boolean(rateReviewTarget),
        () => !rateReviewBusy && setRateReviewTarget(null),
        rateReviewTarget?.status === "approved" ? "Approve Supplier Rate" : rateReviewTarget?.status === "returned" ? "Return Rate with Remarks" : "Reject Supplier Rate",
        `${rateReviewTarget?.card?.supplier?.company_name || "Supplier"} · ${rateReviewTarget?.card?.warehouse?.name || ""}`,
        "max-w-lg",
        rateReviewTarget && (() => {
          const rc = rateReviewTarget.card;
          const isApprove = rateReviewTarget.status === "approved";
          const isReturn = rateReviewTarget.status === "returned";
          const bench = Number(rc.benchmark_rate || 0);
          const entered = Number(rateReviewAgreed || 0);
          const diff = bench > 0 && entered > 0 ? entered - bench : 0;
          const diffPct = bench > 0 && entered > 0 ? ((diff / bench) * 100).toFixed(1) : null;
          return (
            <form onSubmit={handleConfirmRateReview} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">Product / Kit</p>
                  <p className="font-bold text-slate-900 mt-0.5">{rc.project_type} / {rc.product_type}</p>
                  {rc.sku_code && <p className="font-mono text-[10px] font-bold text-[#1e3a8a] mt-0.5">{rc.sku_code}</p>}
                </div>
                <div className="text-right space-y-1">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Asking / Benchmark</p>
                  <p className="font-black text-slate-900">{fmtINR(rc.asking_rate)}</p>
                  <p className="text-[10px] font-semibold text-slate-500">Benchmark: {bench > 0 ? fmtINR(bench) : "Not Set"}</p>
                </div>
              </div>

              {isApprove && (
                <div className="space-y-2">
                  <label className="block text-[11px] font-bold text-slate-700">Final Agreed Rate (₹) *</label>
                  <input
                    required
                    autoFocus
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={rateReviewAgreed}
                    onChange={(e) => setRateReviewAgreed(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-slate-200 focus:border-[#1e3a8a] rounded-xl text-sm font-black text-slate-900 outline-none"
                  />
                  {bench > 0 && entered > 0 && (
                    <p className={`text-[11px] font-bold flex items-center gap-1 ${diff > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                      {diff > 0 ? <><FaExclamationTriangle /> +{diffPct}% above benchmark ({fmtINR(diff)})</> : <><FaCheckCircle /> Within benchmark ({fmtINR(Math.abs(diff))} below/at target)</>}
                    </p>
                  )}
                  <label className="flex items-center gap-2 pt-1 text-[11px] font-semibold text-indigo-800 cursor-pointer">
                    <input type="checkbox" checked={sendToDirectorFlag} onChange={(e) => setSendToDirectorFlag(e.target.checked)} />
                    Send to Director Commercial Approvals (don&apos;t activate yet)
                  </label>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700">Remarks {isReturn ? "*" : "(Optional)"}</label>
                <textarea
                  required={isReturn}
                  rows={2}
                  value={rateReviewRemarks}
                  onChange={(e) => setRateReviewRemarks(e.target.value)}
                  placeholder={isApprove ? "Any approval note..." : isReturn ? "Explain what Supplier should revise..." : "Reason for rejection..."}
                  className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl outline-none focus:border-[#1e3a8a]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" disabled={rateReviewBusy} onClick={() => setRateReviewTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer disabled:opacity-50">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rateReviewBusy}
                  className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-white font-black cursor-pointer disabled:opacity-60 ${
                    isApprove ? "bg-emerald-600 hover:bg-emerald-700" : isReturn ? "bg-amber-500 hover:bg-amber-600" : "bg-rose-600 hover:bg-rose-700"
                  }`}
                >
                  {rateReviewBusy ? <FaSyncAlt className="animate-spin" /> : (isApprove ? <FaCheckCircle /> : <FaTimes />)}
                  {rateReviewBusy ? "Saving..." : isApprove ? (sendToDirectorFlag ? "Escalate to Director" : "Confirm & Approve") : isReturn ? "Return with Remarks" : "Confirm Reject"}
                </button>
              </div>
            </form>
          );
        })()
      )}

      {renderModalShell(
        Boolean(negotiateTarget),
        () => !negotiateBusy && setNegotiateTarget(null),
        "Rate Negotiation & Audit History",
        `${negotiateTarget?.supplier?.company_name || "Supplier"} · ${negotiateTarget?.sku_code || negotiateTarget?.product_type || ""}`,
        "max-w-xl",
        negotiateTarget && (
          <div className="space-y-3 text-xs">
            {Array.isArray(negotiateTarget.quantity_slabs) && negotiateTarget.quantity_slabs.length > 0 && (
              <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-2.5 text-[11px]">
                <p className="font-bold text-indigo-800 mb-1">Quantity Slabs</p>
                {negotiateTarget.quantity_slabs.map((s, idx) => (
                  <p key={idx}>{s.min_qty} – {s.max_qty ?? "above"} units: <strong>{fmtINR(s.asking_rate)}</strong></p>
                ))}
              </div>
            )}
            <div className="max-h-48 overflow-y-auto space-y-2 border rounded-xl p-3 bg-slate-50 text-[11px]">
              {(negotiateTarget.approval_history || []).map((h, i) => (
                <div key={`ah-${i}`} className="bg-white border rounded-lg p-2">
                  <span className="font-bold uppercase text-[10px] text-indigo-700">{h.action}</span> · {h.actor_name || h.actor_type}
                  {h.old_rate !== null && h.old_rate !== undefined && h.new_rate ? ` · ${fmtINR(h.old_rate)} → ${fmtINR(h.new_rate)}` : h.new_rate ? ` · ${fmtINR(h.new_rate)}` : ""}
                  {h.remarks && <p className="text-slate-600 mt-0.5">{h.remarks}</p>}
                </div>
              ))}
              {(negotiateTarget.negotiation_notes || []).map((n, i) => (
                <div key={`nn-${i}`} className={`border rounded-lg p-2 ${n.visibility === "admin_only" ? "bg-slate-200/70 border-slate-300" : n.sender_role === "supplier" ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
                  <span className="font-bold uppercase text-[10px]">{n.sender_role}{n.visibility === "admin_only" ? " (ADMIN ONLY)" : ""}</span> · {n.sender_name || ""}
                  {n.proposed_rate ? ` · Counter: ${fmtINR(n.proposed_rate)}` : ""}
                  <p className="text-slate-700 mt-0.5">{n.message}</p>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!negotiateMsg.trim()) return;
                setNegotiateBusy(true);
                try {
                  await axios.post(`${MGMT_API}/rate-cards/${negotiateTarget._id}/negotiate`, {
                    message: negotiateMsg.trim(),
                    proposed_rate: negotiateCounter === "" ? null : Number(negotiateCounter),
                    visibility: negotiateVisibility
                  }, { headers: authHeaderObj() });
                  notify("Negotiation note saved");
                  setNegotiateTarget(null);
                  await loadTabData("rates");
                } catch (err) {
                  notify(err?.response?.data?.message || "Failed to send note", "error");
                } finally {
                  setNegotiateBusy(false);
                }
              }}
              className="space-y-2.5"
            >
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" placeholder="Counter Rate ₹ (Optional)" value={negotiateCounter} onChange={(e) => setNegotiateCounter(e.target.value)} className="px-3 py-2 border rounded-xl" />
                <select value={negotiateVisibility} onChange={(e) => setNegotiateVisibility(e.target.value)} className="px-3 py-2 border rounded-xl">
                  <option value="shared">Visible to Supplier</option>
                  <option value="admin_only">Internal Admin Only</option>
                </select>
              </div>
              <textarea required rows={2} placeholder="Write negotiation note / remark..." value={negotiateMsg} onChange={(e) => setNegotiateMsg(e.target.value)} className="w-full px-3 py-2 border rounded-xl" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setNegotiateTarget(null)} className="px-4 py-2 border rounded-xl font-bold cursor-pointer">Close</button>
                <button type="submit" disabled={negotiateBusy} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer disabled:opacity-60">{negotiateBusy ? "Sending..." : "Save Note"}</button>
              </div>
            </form>
          </div>
        )
      )}

      {/* TAB 4: GENERAL + SUPPLIER-WISE PAYMENT SETTINGS (ENTERPRISE UI + LIVE LIST) */}
      {activeTab === "payments" && (
        <div className="space-y-4">
          {renderFilterBar("Configure Payment Rules", showPaymentForm, () => setShowPaymentForm(true))}

          {/* Active Global Default Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Global Credit Period</p>
              <p className="text-xl font-black text-slate-900 mt-1">{generalPay.credit_period_days ?? 0} <span className="text-xs font-semibold text-slate-500">days</span></p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Global Advance</p>
              <p className="text-xl font-black text-slate-900 mt-1">{generalPay.advance_percent ?? 0}<span className="text-xs font-semibold text-slate-500">%</span></p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Global Default TDS</p>
              <p className="text-xl font-black text-slate-900 mt-1">{generalPay.tds_percent_default ?? 0}<span className="text-xs font-semibold text-slate-500">%</span></p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Custom Overrides</p>
              <p className="text-xl font-black text-indigo-700 mt-1">{paymentOverrides.filter((o) => !o.use_general_defaults).length}</p>
            </div>
          </div>

          {/* 2 Configuration Cards inside Centered Popup Modal */}
          {renderModalShell(
            showPaymentForm,
            () => setShowPaymentForm(false),
            "Configure Payment Rules",
            "Set global default payment terms or configure a supplier-specific credit, advance & TDS override.",
            "max-w-5xl",
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleSaveGeneralPay} className="bg-slate-50/70 border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-bold text-slate-900 text-sm">General Payment Settings</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">Default commercial terms inherited by all suppliers without a custom rule.</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold uppercase">Global Default</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Credit Days</label>
                  <input type="number" min="0" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={generalPay.credit_period_days} onChange={(e) => setGeneralPay({ ...generalPay, credit_period_days: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Advance %</label>
                  <input type="number" min="0" max="100" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={generalPay.advance_percent} onChange={(e) => setGeneralPay({ ...generalPay, advance_percent: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Default TDS %</label>
                  <input type="number" min="0" max="100" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-indigo-500 outline-none" value={generalPay.tds_percent_default} onChange={(e) => setGeneralPay({ ...generalPay, tds_percent_default: Number(e.target.value) })} />
                </div>
              </div>
              <div className="pt-1">
                <button type="submit" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs cursor-pointer">
                  <FaSave /> Save General Defaults
                </button>
              </div>
            </form>

            <form onSubmit={handleSaveSupplierPay} className="bg-slate-50/70 border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-bold text-slate-900 text-sm">Supplier-Wise Payment Override</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">Configure custom credit, advance &amp; TDS terms for a specific supplier.</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase">Per Supplier</span>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Select Supplier *</label>
                <select className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-emerald-500 outline-none" value={selectedPaySupplier} onChange={(e) => handleLoadSupplierPay(e.target.value)}>
                  <option value="">Choose a supplier to configure...</option>
                  {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}{s.brand_name ? ` (${s.brand_name})` : ""}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={supplierPay.use_general_defaults} onChange={(e) => setSupplierPay({ ...supplierPay, use_general_defaults: e.target.checked })} />
                Inherit General Defaults ({generalPay.credit_period_days ?? 0}d / {generalPay.advance_percent ?? 0}% / {generalPay.tds_percent_default ?? 0}%)
              </label>
              {!supplierPay.use_general_defaults && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Credit Days</label>
                    <input type="number" min="0" placeholder="e.g. 45" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-emerald-500 outline-none" value={supplierPay.credit_period_days ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, credit_period_days: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Advance %</label>
                    <input type="number" min="0" max="100" placeholder="e.g. 10" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-emerald-500 outline-none" value={supplierPay.advance_percent ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, advance_percent: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">TDS %</label>
                    <input type="number" min="0" max="100" placeholder="e.g. 2" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-emerald-500 outline-none" value={supplierPay.tds_percent ?? ""} onChange={(e) => setSupplierPay({ ...supplierPay, tds_percent: Number(e.target.value) })} />
                  </div>
                </div>
              )}
              <div className="pt-1">
                <button type="submit" disabled={!selectedPaySupplier} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 shadow-xs cursor-pointer">
                  <FaSave /> Save Supplier Rule
                </button>
              </div>
            </form>
          </div>
          )}

          {/* Live Saved Payment Rules List */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Saved Supplier Payment Rules</h3>
                <p className="text-[11px] text-slate-500">Live view of every configured supplier rule and its effective terms.</p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">{filteredPaymentOverrides.length} Shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <th className="px-5 py-3">Supplier</th>
                    <th className="px-4 py-3">Rule Type</th>
                    <th className="px-4 py-3 text-right">Credit Days</th>
                    <th className="px-4 py-3 text-right">Advance %</th>
                    <th className="px-4 py-3 text-right">TDS %</th>
                    <th className="px-4 py-3">Last Updated</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPaymentOverrides.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-slate-400">
                        No supplier-specific payment rules match the current filters. All other suppliers inherit the Global Defaults above.
                      </td>
                    </tr>
                  ) : filteredPaymentOverrides.map((ov) => (
                    <tr key={ov._id} className="border-t border-slate-100 hover:bg-slate-50/70 transition">
                      <td className="px-5 py-3">
                        <p className="font-bold text-slate-900">{ov.supplier?.company_name || ov.supplier_id}</p>
                        {ov.supplier?.brand_name && <p className="text-[10px] text-slate-500">{ov.supplier.brand_name}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          ov.use_general_defaults
                            ? "bg-slate-100 text-slate-600"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        }`}>
                          {ov.use_general_defaults ? "Global Default" : "Custom Override"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-800">{ov.effective_credit_days} days</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-800">{ov.effective_advance_percent}%</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-800">{ov.effective_tds_percent}%</td>
                      <td className="px-4 py-3 text-slate-500">{ov.updated_at ? new Date(ov.updated_at).toLocaleString("en-IN") : "—"}</td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPaymentForm(true);
                            handleLoadSupplierPay(String(ov.supplier_id));
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                        >
                          Edit Rule
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: DYNAMIC TAT TRIGGERS (LIST-FIRST + FILTER BAR + POPUP MODAL) */}
      {activeTab === "tat" && (
        <div className="space-y-4">
          {renderFilterBar("Configure TAT Rules", showTatForm, openNewTatModal)}
          <div className="flex justify-end">
            <button type="button" onClick={handleRunTatCheck} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
              <FaSyncAlt /> Run TAT Check Now
            </button>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Saved TAT Configs</p>
              <p className="text-xl font-black text-slate-900 mt-1">{tatConfigs.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Global Defaults</p>
              <p className="text-xl font-black text-indigo-700 mt-1">{tatConfigs.filter((c) => c.scope === "global").length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Warehouse Rules</p>
              <p className="text-xl font-black text-emerald-700 mt-1">{tatConfigs.filter((c) => c.scope === "warehouse").length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Supplier Overrides</p>
              <p className="text-xl font-black text-amber-700 mt-1">{tatConfigs.filter((c) => c.scope === "supplier").length}</p>
            </div>
          </div>

          {/* Centered Popup Modal for Adding / Editing TAT Rules */}
          {renderModalShell(
            showTatForm,
            () => setShowTatForm(false),
            tatForm.id ? "Edit TAT & Alert Trigger Rule" : "Configure TAT & Alert Trigger Rules",
            "Define expected turnaround days and automated alert triggers globally, by warehouse, or per supplier.",
            "max-w-5xl",
            <form onSubmit={handleSaveTat} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50/70 border border-slate-200 rounded-2xl p-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Rule Scope *</label>
                  <select
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                    value={tatForm.scope}
                    onChange={(e) => setTatForm({ ...tatForm, scope: e.target.value, supplier_id: "", warehouse_id: "" })}
                  >
                    <option value="global">Global Default</option>
                    <option value="warehouse">Warehouse-Wise</option>
                    <option value="supplier">Supplier-Wise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Order Type</label>
                  <select
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                    value={tatForm.order_type}
                    onChange={(e) => setTatForm({ ...tatForm, order_type: e.target.value })}
                  >
                    <option value="all">All Order Types</option>
                    <option value="loose">Loose Qty Orders</option>
                    <option value="bulk_po">Bulk PO Orders</option>
                    <option value="regular">Regular</option>
                    <option value="project">Project</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Expected TAT Days *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                    value={tatForm.expected_tat_days}
                    onChange={(e) => setTatForm({ ...tatForm, expected_tat_days: Number(e.target.value) })}
                  />
                </div>
                {tatForm.scope === "supplier" && (
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Supplier *</label>
                    <select
                      required
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      value={tatForm.supplier_id}
                      onChange={(e) => setTatForm({ ...tatForm, supplier_id: e.target.value })}
                    >
                      <option value="">Select Supplier</option>
                      {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}
                    </select>
                  </div>
                )}
                {(tatForm.scope === "warehouse" || tatForm.scope === "supplier") && (
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Warehouse {tatForm.scope === "warehouse" ? "*" : "(Optional)"}
                    </label>
                    <select
                      required={tatForm.scope === "warehouse"}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      value={tatForm.warehouse_id}
                      onChange={(e) => setTatForm({ ...tatForm, warehouse_id: e.target.value })}
                    >
                      <option value="">{tatForm.scope === "warehouse" ? "Select Warehouse" : "All Warehouses"}</option>
                      {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}{w.state_name ? ` (${w.state_name})` : ""}</option>)}
                    </select>
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <th className="px-4 py-3">Enabled</th>
                        <th className="px-4 py-3">Trigger Event</th>
                        <th className="px-4 py-3">Threshold</th>
                        <th className="px-4 py-3">Unit</th>
                        <th className="px-4 py-3">Notify Roles</th>
                        <th className="px-4 py-3">Channels</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tatForm.triggers.map((t, idx) => (
                        <tr key={t.event_key} className="border-t border-slate-100 hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <input type="checkbox" className="w-4 h-4 accent-indigo-600 cursor-pointer" checked={t.is_enabled} onChange={(e) => {
                              const next = [...tatForm.triggers];
                              next[idx] = { ...t, is_enabled: e.target.checked };
                              setTatForm({ ...tatForm, triggers: next });
                            }} />
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">{t.label}</td>
                          <td className="px-4 py-2.5">
                            <input type="number" min="0" className="w-20 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold" value={t.threshold_value} onChange={(e) => {
                              const next = [...tatForm.triggers];
                              next[idx] = { ...t, threshold_value: Number(e.target.value) };
                              setTatForm({ ...tatForm, triggers: next });
                            }} />
                          </td>
                          <td className="px-4 py-2.5 uppercase font-bold text-slate-500">{t.threshold_unit}</td>
                          <td className="px-4 py-2.5 text-slate-600">{(t.notify_roles || []).join(", ")}</td>
                          <td className="px-4 py-2.5 uppercase text-slate-600">{(t.channels || []).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTatForm(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs cursor-pointer"
                >
                  <FaSave /> {tatForm.id ? "Update TAT Rule" : "Save TAT Rule"}
                </button>
              </div>
            </form>
          )}

          {/* Saved TAT Configurations List */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Saved TAT Configurations</h3>
                <p className="text-[11px] text-slate-500">Live list of active turnaround time and alert trigger rules.</p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">{filteredTatConfigs.length} Shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <th className="px-5 py-3">Scope</th>
                    <th className="px-4 py-3">Partner / Warehouse</th>
                    <th className="px-4 py-3">State</th>
                    <th className="px-4 py-3">Order Type</th>
                    <th className="px-4 py-3 text-right">Expected TAT</th>
                    <th className="px-4 py-3 text-center">Active Triggers</th>
                    <th className="px-4 py-3">Last Updated</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTatConfigs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-slate-400">
                        No TAT configurations saved yet. Click &ldquo;Configure TAT Rules&rdquo; to create your first rule.
                      </td>
                    </tr>
                  ) : filteredTatConfigs.map((cfg) => (
                    <tr key={cfg._id} className="border-t border-slate-100 hover:bg-slate-50/70 transition">
                      <td className="px-5 py-3">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          cfg.scope === "global"
                            ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                            : cfg.scope === "warehouse"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-amber-50 text-amber-800 border border-amber-200"
                        }`}>
                          {cfg.scope}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {cfg.scope === "global"
                          ? "All Suppliers & Warehouses"
                          : (
                            <div>
                              {cfg.supplier?.company_name && <p>{cfg.supplier.company_name}</p>}
                              {cfg.warehouse?.name && <p className={cfg.supplier?.company_name ? "text-[10px] text-slate-500 font-medium" : ""}>{cfg.warehouse.name}</p>}
                              {!cfg.supplier?.company_name && !cfg.warehouse?.name && "—"}
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{cfg.warehouse?.state_name || "—"}</td>
                      <td className="px-4 py-3 uppercase font-semibold text-slate-700">{cfg.order_type || "all"}</td>
                      <td className="px-4 py-3 text-right font-black text-slate-900">{cfg.expected_tat_days} days</td>
                      <td className="px-4 py-3 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                          {(cfg.triggers || []).filter((t) => t.is_enabled).length} / {(cfg.triggers || []).length}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{cfg.updated_at ? new Date(cfg.updated_at).toLocaleString("en-IN") : "—"}</td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditTatModal(cfg)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                        >
                          Edit Rule
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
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
                    <td className="p-2.5 text-right font-bold">
                      {r.profit_percent !== null ? `${r.profit_percent}%` : "—"}
                      <button
                        type="button"
                        onClick={() => { setNetSalesTarget(r); setNetSalesValue(String(r.net_sales_value_excl_gst || "")); }}
                        className="ml-2 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold cursor-pointer hover:bg-indigo-100"
                      >
                        Set Sales
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {renderModalShell(
            Boolean(netSalesTarget),
            () => setNetSalesTarget(null),
            `Set Net Sales Value — ${netSalesTarget?.po_number || ""}`,
            "Enter Net Sales (excl. GST ITC) to calculate live Admin-only Profit %.",
            "max-w-md",
            <form onSubmit={handleUpdateNetSales} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Net Sales Value (excl. GST) (₹) *</label>
                <input required type="number" min="0" step="0.01" className="w-full px-3 py-2 border rounded-xl text-xs font-semibold" value={netSalesValue} onChange={(e) => setNetSalesValue(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setNetSalesTarget(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">Save &amp; Recalculate</button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB: STANDALONE OEM PARTNER AGREEMENTS */}
      {activeTab === "oem_agreements" && (
        <OemAgreementsTab
          suppliers={suppliers}
          catalog={catalog}
          notify={notify}
          onCountChange={setOemAgrReviewCount}
        />
      )}

      {/* TABS: V4 (Supplier Dashboard, Admin-Only Onboarding, Kit Blended Profit %) */}
      {["v4_dashboard", "v4_onboarding", "v4_profit"].includes(activeTab) && (
        <SupplierV4Panels section={activeTab} warehouses={warehouses} catalog={catalog} notify={notify} />
      )}

      {/* TABS: STAGE 2 & STAGE 3 EXTENSIONS (Service & QR, Approvals, Billing & Payments, Reports) */}
      {["service", "approvals", "billing", "reports"].includes(activeTab) && (
        <PlanAExtensionsPanel section={activeTab} suppliers={suppliers} warehouses={warehouses} notify={notify} />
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

      {/* TAB: ORDER PRODUCTION SUPPLIER ALLOCATION & MULTI-BRAND KITS */}
      {activeTab === "allocation" && (
        <OrderSupplierAllocationTab suppliers={suppliers} notify={notify} />
      )}

      {/* TAB: UNIFIED OVERALL SETTINGS */}
      {activeTab === "overall_settings" && (
        <OverallSettingsTab notify={notify} />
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
