import { useState, useEffect, useCallback, useRef } from "react";
import axios from "axios";
import { FaPlus, FaTimes, FaSave, FaChartPie, FaEdit, FaFileContract, FaWarehouse, FaSyncAlt, FaHandshake, FaChevronDown, FaSearch, FaCheck, FaIndustry, FaLayerGroup, FaSitemap, FaProjectDiagram, FaSlidersH } from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import { MGMT_API, OEM_STATUS_META, OemAgreementModal, OemReviewModal } from "./OemAgreementsTab";

const fmtINR = (v) => (v === null || v === undefined ? "—" : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

function Modal({ open, onClose, title, subtitle, maxW = "max-w-5xl", children }) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full ${maxW} max-h-[90vh] flex flex-col overflow-hidden`}>
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/80">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"><FaTimes /></button>
        </div>
        <div className="p-6 overflow-y-auto flex-1 space-y-4">{children}</div>
      </div>
    </div>
  );
}

// Horizontal Step-by-Step Searchable Dropdown Card (exact Product Configuration style!)
function HierarchyStepCard({ stepNum, label, icon: Icon, options = [], selectedIds = [], onToggle, onClear, disabled = false, placeholder = "Select...", lockedHint = "Select previous step" }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const filtered = options.filter((o) => String(o.name || "").toLowerCase().includes(q.trim().toLowerCase()));
  const selectedLabels = options.filter((o) => selectedIds.includes(String(o._id))).map((o) => o.name);
  const displayValue = selectedLabels.length === 0
    ? (disabled ? lockedHint : placeholder)
    : (selectedLabels.length === 1 ? selectedLabels[0] : `${selectedLabels[0]} +${selectedLabels.length - 1}`);

  return (
    <div
      ref={boxRef}
      className={`relative rounded-2xl border-2 p-3 transition min-w-[175px] flex-1 ${
        disabled
          ? "bg-slate-50/70 border-slate-200 opacity-60"
          : selectedIds.length > 0
          ? "bg-white border-[#1e3a8a] shadow-sm"
          : "bg-white border-slate-200 hover:border-[#1e3a8a]/60"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 mb-2">
        <span className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 truncate ${disabled ? "text-slate-400" : "text-slate-800"}`}>
          <Icon className={disabled ? "text-slate-300" : "text-[#1e3a8a]"} />
          {stepNum}. {label}
        </span>
        {selectedIds.length > 0 && !disabled && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClear?.(); }}
            className="w-4 h-4 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer shrink-0"
            title="Clear step"
          >
            <FaTimes className="text-[8px]" />
          </button>
        )}
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full px-3 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between gap-2 transition ${
          disabled
            ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed"
            : open
            ? "bg-white border-[#1e3a8a] ring-2 ring-blue-100 text-slate-900 cursor-pointer"
            : "bg-slate-50 border-slate-200 hover:bg-white text-slate-800 cursor-pointer"
        }`}
      >
        <span className="truncate">{displayValue}</span>
        <FaChevronDown className={`text-[10px] shrink-0 transition ${open ? "rotate-180 text-[#1e3a8a]" : "text-slate-400"}`} />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl z-40 overflow-hidden min-w-[210px]">
          <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50/70">
            <FaSearch className="text-slate-400 text-[10px] shrink-0" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search..."
              className="flex-1 bg-transparent text-xs font-semibold outline-none text-slate-800"
            />
            <span className="px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[9px] font-black">{filtered.length}</span>
          </div>
          <div className="max-h-48 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-400">No active options mapped</p>
            ) : filtered.map((opt) => {
              const idStr = String(opt._id);
              const checked = selectedIds.includes(idStr);
              return (
                <button
                  type="button"
                  key={idStr}
                  onClick={() => onToggle(idStr)}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${
                    checked ? "bg-[#1e3a8a] text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate">{opt.name}</span>
                  {checked && <FaCheck className="text-[10px] shrink-0 text-amber-300" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY_ONBOARD = {
  id: null,
  company_name: "",
  brand_name: "",
  email: "",
  phone: "",
  gst_number: "",
  pan_number: "",
  passcode: "",
  partner_type: "supplier",
  allowed_order_types: ["loose"],
  assigned_warehouse_ids: [],
  industry_type_ids: [],
  project_category_ids: [],
  subcategory_ids: [],
  system_type_ids: [],
  capacity_range_ids: [],
  assigned_combo_kit_ids: [],
  assigned_template_ids: [],
  assigned_subtype_ids: [],
  assigned_product_ids: [],
  assigned_sku_ids: []
};

const EMPTY_CASCADE = {
  warehouses_with_kits: [],
  industry_types: [],
  project_categories: [],
  subcategories: [],
  system_types: [],
  capacity_ranges: [],
  kits: [],
  kit_sections: [],
  templates: [],
  subtypes: [],
  products: [],
  skus: [],
  unmapped_kit_count: 0
};

export default function SupplierV4Panels({ section, warehouses = [], catalog = {}, notify }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Dashboard state
  const [dashFilters, setDashFilters] = useState({ warehouse_id: "all", template_id: "all", order_type: "all", partner_type: "all" });
  const [dashData, setDashData] = useState({ kpis: {}, by_warehouse: [], by_product_type: [] });

  // Onboarding state
  const [onboardList, setOnboardList] = useState([]);
  const [onboardSearch, setOnboardSearch] = useState("");
  const [onboardFilter, setOnboardFilter] = useState("all");
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [form, setForm] = useState(EMPTY_ONBOARD);

  // Dynamic live cascading catalog state (Warehouse -> Active Kits -> Hierarchy -> Kit Products/SKUs)
  const [cascade, setCascade] = useState(EMPTY_CASCADE);
  const [cascadeLoading, setCascadeLoading] = useState(false);
  const cascadeReqRef = useRef(0);

  // OEM Agreement popup modal state
  const [agrModalOpen, setAgrModalOpen] = useState(false);
  const [agrSupplier, setAgrSupplier] = useState(null);
  const [agrExisting, setAgrExisting] = useState(null);
  const [reviewAgreement, setReviewAgreement] = useState(null);

  // Kit Blended Profit state
  const [profitSummary, setProfitSummary] = useState({});
  const [profitRows, setProfitRows] = useState([]);

  const load = useCallback(async () => {
    const headers = authHeaderObj();
    setLoading(true);
    try {
      if (section === "v4_dashboard") {
        const res = await axios.get(`${MGMT_API}/v4/dashboard`, { headers, params: dashFilters });
        setDashData(res.data || { kpis: {}, by_warehouse: [], by_product_type: [] });
      } else if (section === "v4_onboarding") {
        const res = await axios.get(`${MGMT_API}/v4/onboarding`, { headers });
        setOnboardList(res.data?.data || []);
      } else if (section === "v4_profit") {
        const res = await axios.get(`${MGMT_API}/v4/profitability/kit-blended`, { headers });
        setProfitSummary(res.data?.summary || {});
        setProfitRows(res.data?.data || []);
      }
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to load data", "error");
    } finally {
      setLoading(false);
    }
  }, [section, dashFilters, notify]);

  useEffect(() => { load(); }, [load]);

  // Live cascading API fetch ONLY when warehouse, hierarchy, or kit selections change (ZERO refetch on product/SKU clicks!)
  useEffect(() => {
    if (!showOnboardModal) return undefined;
    if (form.assigned_warehouse_ids.length === 0) {
      setCascade(EMPTY_CASCADE);
      setCascadeLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const reqId = ++cascadeReqRef.current;
    setCascadeLoading(true);
    const timer = setTimeout(() => {
      const params = {
        warehouse_ids: form.assigned_warehouse_ids.join(","),
        industry_type_ids: form.industry_type_ids.join(","),
        category_ids: form.project_category_ids.join(","),
        subcategory_ids: form.subcategory_ids.join(","),
        system_type_ids: form.system_type_ids.join(","),
        capacity_range_ids: form.capacity_range_ids.join(","),
        combo_kit_ids: form.assigned_combo_kit_ids.join(",")
      };
      axios.get(`${MGMT_API}/catalog/cascade`, { headers: authHeaderObj(), params, signal: controller.signal })
        .then((res) => {
          if (reqId !== cascadeReqRef.current) return;
          setCascade(res.data?.data || EMPTY_CASCADE);
        })
        .catch((err) => {
          if (axios.isCancel?.(err) || err?.code === "ERR_CANCELED") return;
          if (reqId !== cascadeReqRef.current) return;
          notify?.(err?.response?.data?.message || "Failed to load active warehouse kits", "error");
        })
        .finally(() => {
          if (reqId === cascadeReqRef.current) setCascadeLoading(false);
        });
    }, 80);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    showOnboardModal,
    form.assigned_warehouse_ids,
    form.industry_type_ids,
    form.project_category_ids,
    form.subcategory_ids,
    form.system_type_ids,
    form.capacity_range_ids,
    form.assigned_combo_kit_ids,
    notify
  ]);

  const toggleArr = (arr, id) => {
    const s = String(id);
    return arr.some((x) => String(x) === s) ? arr.filter((x) => String(x) !== s) : [...arr, s];
  };

  const openEditOnboard = (s) => {
    setForm({
      id: s._id,
      company_name: s.company_name || "",
      brand_name: s.brand_name || "",
      email: s.email || "",
      phone: s.phone || "",
      gst_number: s.gst_number || "",
      pan_number: s.pan_number || "",
      passcode: "",
      partner_type: s.requested_partner_type || s.partner_type || "supplier",
      allowed_order_types: s.allowed_order_types || ["loose"],
      assigned_warehouse_ids: (s.assigned_warehouses || []).map((w) => String(w.warehouse_id)),
      industry_type_ids: (s.industry_type_ids || []).map(String),
      project_category_ids: (s.project_category_ids || []).map(String),
      subcategory_ids: (s.subcategory_ids || []).map(String),
      system_type_ids: (s.system_type_ids || []).map(String),
      capacity_range_ids: (s.capacity_range_ids || []).map(String),
      assigned_combo_kit_ids: (s.assigned_combo_kit_ids || []).map(String),
      assigned_template_ids: (s.assigned_template_ids || []).map(String),
      assigned_subtype_ids: (s.assigned_subtype_ids || []).map(String),
      assigned_product_ids: (s.assigned_product_ids || []).map(String),
      assigned_sku_ids: (s.assigned_sku_ids || []).map(String)
    });
    setShowOnboardModal(true);
  };

  const openOemAgreementForSupplier = (s) => {
    const la = s.latest_oem_agreement;
    const hasSignedPending = la && la.status !== "approved" && (la.status === "signed_by_supplier" || Boolean(la.signed_pdf_url));
    if (hasSignedPending || s.oem_partner_status === "signed_pending_approval") {
      setReviewAgreement({ ...la, supplier: s });
      return;
    }
    setAgrSupplier(s);
    setAgrExisting(la && la.status !== "approved" ? la : null);
    setAgrModalOpen(true);
  };

  const handleSaveOnboarding = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      // Build structured warehouse_kit_assignments from live cascade grouping
      const warehouse_kit_assignments = form.assigned_warehouse_ids.map((wid) => {
        const whBucket = (cascade.warehouses_with_kits || []).find((w) => String(w.warehouse_id) === String(wid));
        const whKitIds = whBucket
          ? whBucket.kits.map((k) => String(k._id)).filter((kid) => form.assigned_combo_kit_ids.includes(kid))
          : [];
        return {
          warehouse_id: wid,
          combo_kit_ids: whKitIds,
          industry_type_ids: form.industry_type_ids.filter((x) => x !== "unmapped")
        };
      });

      const payload = {
        ...form,
        warehouse_kit_assignments
      };

      let savedSup = null;
      let needsOem = false;
      if (form.id) {
        const res = await axios.put(`${MGMT_API}/v4/onboarding/${form.id}`, payload, { headers: authHeaderObj() });
        savedSup = res.data?.data;
        needsOem = Boolean(res.data?.needs_oem_agreement);
        notify?.(needsOem ? "Saved! OEM Partner Agreement approval is required to confirm OEM status." : "Supplier onboarding updated");
      } else {
        const res = await axios.post(`${MGMT_API}/v4/onboarding`, payload, { headers: authHeaderObj() });
        savedSup = res.data?.data;
        needsOem = Boolean(res.data?.needs_oem_agreement);
        notify?.(needsOem ? "Supplier onboarded as Agreement Pending — upload & send OEM Agreement PDF!" : "Supplier onboarded & login activated");
      }
      setShowOnboardModal(false);
      setForm(EMPTY_ONBOARD);
      await load();

      if (needsOem && savedSup) {
        const fresh = {
          ...savedSup,
          assigned_warehouses: form.assigned_warehouse_ids.map((wid) => ({ warehouse_id: wid }))
        };
        setAgrSupplier(fresh);
        setAgrExisting(null);
        setAgrModalOpen(true);
      }
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to save onboarding", "error");
    } finally {
      setSaving(false);
    }
  };

  // ── 1. SUPPLIER ANALYTICS DASHBOARD ────────────────────────────────────────
  if (section === "v4_dashboard") {
    const k = dashData.kpis || {};
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center gap-2.5">
          <select className="px-3 py-2 bg-slate-50 border rounded-xl text-xs font-semibold" value={dashFilters.warehouse_id} onChange={(e) => setDashFilters({ ...dashFilters, warehouse_id: e.target.value })}>
            <option value="all">All Warehouses</option>
            {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
          </select>
          <select className="px-3 py-2 bg-slate-50 border rounded-xl text-xs font-semibold" value={dashFilters.template_id} onChange={(e) => setDashFilters({ ...dashFilters, template_id: e.target.value })}>
            <option value="all">All Product Types</option>
            {(catalog.templates || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
          </select>
          <select className="px-3 py-2 bg-slate-50 border rounded-xl text-xs font-semibold" value={dashFilters.order_type} onChange={(e) => setDashFilters({ ...dashFilters, order_type: e.target.value })}>
            <option value="all">All Order Types</option>
            <option value="loose">Loose Qty Orders</option>
            <option value="bulk_po">Bulk PO Orders</option>
          </select>
          <select className="px-3 py-2 bg-slate-50 border rounded-xl text-xs font-semibold" value={dashFilters.partner_type} onChange={(e) => setDashFilters({ ...dashFilters, partner_type: e.target.value })}>
            <option value="all">All Partner Types</option>
            <option value="oem_partner">OEM Partner</option>
            <option value="supplier">Own Brand Supplier</option>
            <option value="both">Both</option>
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          {[
            { l: "Total Suppliers", v: k.total_suppliers ?? 0, cls: "text-slate-900" },
            { l: "OEM Partners", v: k.oem_count ?? 0, cls: "text-indigo-700" },
            { l: "Own Brand", v: k.own_brand_count ?? 0, cls: "text-emerald-700" },
            { l: "On-Time POs", v: k.on_time_pos ?? 0, cls: "text-emerald-700" },
            { l: "Delayed POs", v: k.delayed_pos ?? 0, cls: "text-rose-700" }
          ].map((c) => (
            <div key={c.l} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{c.l}</p>
              <p className={`text-2xl font-black mt-1 ${c.cls}`}>{c.v}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b font-bold text-sm text-slate-900 flex items-center gap-2"><FaWarehouse className="text-indigo-600" /> Warehouse-Wise Supplier Count</div>
            <table className="w-full text-xs text-left">
              <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px]"><th className="px-4 py-2.5">Warehouse</th><th className="px-4 py-2.5">State</th><th className="px-4 py-2.5 text-right">Suppliers</th></tr></thead>
              <tbody>
                {(dashData.by_warehouse || []).length === 0 ? <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No mapped warehouses yet.</td></tr> : dashData.by_warehouse.map((w) => (
                  <tr key={w.warehouse_id} className="border-t border-slate-100"><td className="px-4 py-2.5 font-semibold">{w.warehouse_name}</td><td className="px-4 py-2.5 text-slate-500">{w.state_name || "—"}</td><td className="px-4 py-2.5 text-right font-black text-indigo-700">{w.supplier_count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b font-bold text-sm text-slate-900 flex items-center gap-2"><FaChartPie className="text-emerald-600" /> Product-Type-Wise Supplier Count</div>
            <table className="w-full text-xs text-left">
              <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px]"><th className="px-4 py-2.5">Product Template</th><th className="px-4 py-2.5 text-right">Suppliers</th></tr></thead>
              <tbody>
                {(dashData.by_product_type || []).length === 0 ? <tr><td colSpan={2} className="px-4 py-6 text-center text-slate-400">No products assigned during onboarding yet.</td></tr> : dashData.by_product_type.map((t) => (
                  <tr key={t.template_id} className="border-t border-slate-100"><td className="px-4 py-2.5 font-semibold">{t.template_name}</td><td className="px-4 py-2.5 text-right font-black text-emerald-700">{t.supplier_count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ── 2. ADMIN-ONLY SUPPLIER ONBOARDING (WAREHOUSE -> KIT -> PRODUCT -> SKU) ──
  if (section === "v4_onboarding") {
    const filteredOnboard = onboardList.filter((s) => {
      const q = onboardSearch.trim().toLowerCase();
      if (q && !`${s.company_name || ""} ${s.brand_name || ""} ${s.email || ""} ${s.gst_number || ""} ${s.phone || ""}`.toLowerCase().includes(q)) return false;
      if (onboardFilter === "missing_gst" && s.gst_number && s.gst_number.length >= 15) return false;
      if (onboardFilter === "missing_products" && (s.assigned_template_names?.length || 0) > 0) return false;
      if (onboardFilter === "oem_pending" && !["agreement_pending", "sent_to_supplier", "signed_pending_approval"].includes(s.oem_partner_status)) return false;
      if (onboardFilter === "onboarded" && !s.onboarded_by_admin) return false;
      return true;
    });

    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <input
              type="text"
              placeholder="Search supplier, brand, GSTIN, email, phone..."
              className="w-full sm:w-72 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
              value={onboardSearch}
              onChange={(e) => setOnboardSearch(e.target.value)}
            />
            <select className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold" value={onboardFilter} onChange={(e) => setOnboardFilter(e.target.value)}>
              <option value="all">All DB Suppliers ({onboardList.length})</option>
              <option value="oem_pending">OEM Agreement Pending</option>
              <option value="missing_gst">Missing / Partial GSTIN</option>
              <option value="missing_products">Missing Products</option>
              <option value="onboarded">Admin Onboarded</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60">
              <FaSyncAlt className={loading ? "animate-spin" : ""} /> {loading ? "Loading..." : "Refresh"}
            </button>
            <button onClick={() => { setForm(EMPTY_ONBOARD); setCascade(EMPTY_CASCADE); setShowOnboardModal(true); }} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer">
              <FaPlus /> Onboard New Supplier
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b">
                  <th className="px-4 py-3">Company / Brand</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3">Partner Type</th>
                  <th className="px-4 py-3">OEM Agreement Status</th>
                  <th className="px-4 py-3">Assigned Kits / SKUs</th>
                  <th className="px-4 py-3">Assigned WH</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-indigo-600 font-semibold"><FaSyncAlt className="inline animate-spin mr-2" /> Loading suppliers from database...</td></tr>
                ) : filteredOnboard.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No suppliers match the current filter.</td></tr>
                ) : filteredOnboard.map((s) => {
                  const hasSignedReady = s.latest_oem_agreement && s.latest_oem_agreement.status !== "approved" && Boolean(s.latest_oem_agreement.signed_pdf_url);
                  const oemStKey = hasSignedReady ? "signed_pending_approval" : (s.oem_partner_status || "not_oem");
                  const oemMeta = OEM_STATUS_META[oemStKey] || OEM_STATUS_META.not_oem;
                  const agrBtnLabel =
                    oemStKey === "signed_pending_approval" ? "View & Approve"
                    : oemStKey === "sent_to_supplier" ? "Add / Edit PDF"
                    : oemStKey === "confirmed_oem" ? "+ Add Agreement"
                    : "Make OEM Partner";
                  return (
                    <tr key={s._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{s.company_name}</p>
                        <p className="text-[10px] text-slate-500">{s.email} · {s.phone}</p>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700">{s.gst_number || <span className="text-amber-600 font-sans font-bold">Missing</span>}</td>
                      <td className="px-4 py-3">
                        <p className="uppercase font-bold text-indigo-700">{(s.partner_type || "supplier").replace("_", " ")}</p>
                        <p className="text-[10px] uppercase text-slate-400">{(s.allowed_order_types || []).join(", ")}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${oemMeta.cls}`}>
                          <FaFileContract /> {oemMeta.label}
                        </span>
                        {s.latest_oem_agreement?.agreement_number && (
                          <p className="text-[10px] font-mono text-slate-400 mt-0.5">{s.latest_oem_agreement.agreement_number}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {s.assigned_template_names?.length || (s.assigned_combo_kit_ids?.length || 0) > 0 ? (
                          <div>
                            <p className="font-semibold text-slate-800">{s.assigned_template_names?.join(", ") || "Kit-based"}</p>
                            <p className="text-[10px] text-indigo-700 font-bold mt-0.5">
                              {(s.assigned_combo_kit_ids?.length || 0)} Kits · {(s.assigned_product_ids?.length || 0)} Products · {(s.assigned_sku_ids?.length || 0)} SKUs
                            </p>
                          </div>
                        ) : <span className="text-amber-600 font-semibold">Not Assigned</span>}
                      </td>
                      <td className="px-4 py-3">{s.assigned_warehouses?.length ? s.assigned_warehouses.map((w) => w.name).join(", ") : "—"}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openOemAgreementForSupplier(s)}
                          className={`px-2.5 py-1.5 rounded-lg font-bold text-[10px] cursor-pointer inline-flex items-center gap-1 ${
                            oemStKey === "signed_pending_approval"
                              ? "bg-indigo-600 hover:bg-indigo-700 text-white"
                              : oemStKey === "confirmed_oem"
                              ? "border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                              : "bg-slate-900 hover:bg-indigo-700 text-white"
                          }`}
                        >
                          <FaHandshake /> {agrBtnLabel}
                        </button>
                        <button onClick={() => openEditOnboard(s)} className="px-2.5 py-1.5 rounded-lg border bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] cursor-pointer inline-flex items-center gap-1">
                          <FaEdit /> Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Onboarding Modal — Warehouse -> Active Kits -> Hierarchy -> Kit-Scoped Products/SKUs */}
        <Modal
          open={showOnboardModal}
          onClose={() => setShowOnboardModal(false)}
          maxW="max-w-6xl"
          title={form.id ? "Edit Supplier Onboarding" : "Onboard New Supplier"}
          subtitle="Select Warehouse(s) first — only active kits, industries & SKUs belonging to those warehouses load live from DB. OEM agreements are managed in the standalone OEM Agreements module."
        >
          <form onSubmit={handleSaveOnboarding} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label className="text-[11px] font-bold text-slate-600">Company Name *</label><input required className="w-full mt-1 px-3 py-2 border rounded-xl text-xs" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">Brand Name</label><input className="w-full mt-1 px-3 py-2 border rounded-xl text-xs" value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">Full GSTIN * (Auto-fills in PI)</label><input required className="w-full mt-1 px-3 py-2 border rounded-xl text-xs font-mono uppercase" placeholder="24ABCDE1234F1Z5" value={form.gst_number} onChange={(e) => setForm({ ...form, gst_number: e.target.value.toUpperCase() })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">PAN Number</label><input className="w-full mt-1 px-3 py-2 border rounded-xl text-xs font-mono uppercase" placeholder="ABCDE1234F" value={form.pan_number} onChange={(e) => setForm({ ...form, pan_number: e.target.value.toUpperCase() })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">Email (Login) *</label><input required type="email" className="w-full mt-1 px-3 py-2 border rounded-xl text-xs" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">Phone *</label><input required className="w-full mt-1 px-3 py-2 border rounded-xl text-xs" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div><label className="text-[11px] font-bold text-slate-600">{form.id ? "Reset 4-Digit PIN (Optional)" : "Initial 4-Digit PIN *"}</label><input type="text" maxLength={6} className="w-full mt-1 px-3 py-2 border rounded-xl text-xs" placeholder="Default: 1234" value={form.passcode} onChange={(e) => setForm({ ...form, passcode: e.target.value })} /></div>
              <div className="sm:col-span-2 bg-amber-50/70 p-2.5 rounded-xl border border-amber-200">
                <label className="text-[11px] font-bold text-amber-900">Partner Type (Admin-Only — OEM requires signed Agreement PDF approval)</label>
                <select
                  className="w-full mt-1 px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold"
                  value={form.partner_type}
                  onChange={(e) => {
                    const pt = e.target.value;
                    setForm({ ...form, partner_type: pt, allowed_order_types: pt === "supplier" ? ["loose"] : ["loose", "bulk_po"] });
                  }}
                >
                  <option value="supplier">Own Brand Supplier (Loose Only)</option>
                  <option value="oem_partner">OEM Partner (Pending Agreement until PDF Approved)</option>
                  <option value="both">Both — OEM + Own Brand (Pending Agreement until PDF Approved)</option>
                </select>
              </div>
            </div>

            {/* STEP 1: Assigned Delivery Warehouses (DRIVES EVERYTHING BELOW) */}
            <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
                  <FaWarehouse className="text-amber-400" /> 1. Select Delivery Warehouse(s) *
                </h3>
                <span className="text-[10px] font-bold text-slate-300">
                  {form.assigned_warehouse_ids.length} selected · Shown only inside Supplier Profile
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {warehouses.map((w) => {
                  const active = form.assigned_warehouse_ids.includes(String(w._id));
                  return (
                    <button
                      type="button"
                      key={w._id}
                      onClick={() => setForm((prev) => ({
                        ...prev,
                        assigned_warehouse_ids: toggleArr(prev.assigned_warehouse_ids, w._id)
                      }))}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                        active ? "bg-amber-400 text-slate-950 border-amber-400" : "bg-slate-800 text-slate-200 border-slate-700 hover:border-slate-500"
                      }`}
                    >
                      {w.name}{w.state_name ? ` (${w.state_name})` : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            {form.assigned_warehouse_ids.length === 0 ? (
              <div className="p-6 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 font-semibold">
                Select at least 1 Warehouse above to dynamically load its active Industry Types, Combo Kits, Products &amp; SKUs.
              </div>
            ) : (
              <>
                {/* STEP 2: Horizontal 5-Card Step-by-Step Searchable Dropdowns (exact Product Configuration style!) */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-[#1e3a8a]">
                      2. Industry &amp; Project Hierarchy (Active Kits in Selected Warehouse)
                    </h3>
                    <div className="flex items-center gap-2">
                      {cascadeLoading && (
                        <span className="text-[10px] font-bold text-[#1e3a8a] flex items-center gap-1">
                          <FaSyncAlt className="animate-spin" /> Syncing live DB...
                        </span>
                      )}
                      {(form.industry_type_ids.length > 0 || form.project_category_ids.length > 0 || form.subcategory_ids.length > 0 || form.system_type_ids.length > 0 || form.capacity_range_ids.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({
                            ...p,
                            industry_type_ids: [],
                            project_category_ids: [],
                            subcategory_ids: [],
                            system_type_ids: [],
                            capacity_range_ids: []
                          }))}
                          className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Reset All Filters
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 5 Horizontal Step Cards */}
                  <div className="flex flex-wrap xl:flex-nowrap gap-2.5">
                    <HierarchyStepCard
                      stepNum="1"
                      label="Industry Type"
                      icon={FaIndustry}
                      options={cascade.industry_types}
                      selectedIds={form.industry_type_ids}
                      placeholder="Select Industry..."
                      onToggle={(id) => setForm((prev) => {
                        const nextInd = toggleArr(prev.industry_type_ids, id);
                        return nextInd.length === 0
                          ? { ...prev, industry_type_ids: [], project_category_ids: [], subcategory_ids: [], system_type_ids: [], capacity_range_ids: [] }
                          : { ...prev, industry_type_ids: nextInd };
                      })}
                      onClear={() => setForm((prev) => ({
                        ...prev,
                        industry_type_ids: [],
                        project_category_ids: [],
                        subcategory_ids: [],
                        system_type_ids: [],
                        capacity_range_ids: []
                      }))}
                    />
                    <HierarchyStepCard
                      stepNum="2"
                      label="Project Category"
                      icon={FaLayerGroup}
                      disabled={form.industry_type_ids.length === 0}
                      lockedHint="Select Industry first"
                      placeholder="Select Category..."
                      options={cascade.project_categories}
                      selectedIds={form.project_category_ids}
                      onToggle={(id) => setForm((prev) => {
                        const nextCat = toggleArr(prev.project_category_ids, id);
                        return nextCat.length === 0
                          ? { ...prev, project_category_ids: [], subcategory_ids: [], system_type_ids: [], capacity_range_ids: [] }
                          : { ...prev, project_category_ids: nextCat };
                      })}
                      onClear={() => setForm((prev) => ({
                        ...prev,
                        project_category_ids: [],
                        subcategory_ids: [],
                        system_type_ids: [],
                        capacity_range_ids: []
                      }))}
                    />
                    <HierarchyStepCard
                      stepNum="3"
                      label="Sub-Category"
                      icon={FaSitemap}
                      disabled={form.project_category_ids.length === 0}
                      lockedHint="Select Category first"
                      placeholder="Select Sub-Category..."
                      options={cascade.subcategories}
                      selectedIds={form.subcategory_ids}
                      onToggle={(id) => setForm((prev) => {
                        const nextSub = toggleArr(prev.subcategory_ids, id);
                        return nextSub.length === 0
                          ? { ...prev, subcategory_ids: [], system_type_ids: [], capacity_range_ids: [] }
                          : { ...prev, subcategory_ids: nextSub };
                      })}
                      onClear={() => setForm((prev) => ({
                        ...prev,
                        subcategory_ids: [],
                        system_type_ids: [],
                        capacity_range_ids: []
                      }))}
                    />
                    <HierarchyStepCard
                      stepNum="4"
                      label="System Type"
                      icon={FaProjectDiagram}
                      disabled={form.subcategory_ids.length === 0}
                      lockedHint="Select Sub-Category first"
                      placeholder="Select System Type..."
                      options={cascade.system_types}
                      selectedIds={form.system_type_ids}
                      onToggle={(id) => setForm((prev) => {
                        const nextSys = toggleArr(prev.system_type_ids, id);
                        return nextSys.length === 0
                          ? { ...prev, system_type_ids: [], capacity_range_ids: [] }
                          : { ...prev, system_type_ids: nextSys };
                      })}
                      onClear={() => setForm((prev) => ({
                        ...prev,
                        system_type_ids: [],
                        capacity_range_ids: []
                      }))}
                    />
                    <HierarchyStepCard
                      stepNum="5"
                      label="Capacity Range"
                      icon={FaSlidersH}
                      disabled={form.system_type_ids.length === 0}
                      lockedHint="Select System Type first"
                      placeholder="Select Range..."
                      options={cascade.capacity_ranges}
                      selectedIds={form.capacity_range_ids}
                      onToggle={(id) => setForm((prev) => ({
                        ...prev,
                        capacity_range_ids: toggleArr(prev.capacity_range_ids, id)
                      }))}
                      onClear={() => setForm((prev) => ({ ...prev, capacity_range_ids: [] }))}
                    />
                  </div>
                </div>

                {/* STEP 3: Active Combo Kits Grouped per Warehouse */}
                <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
                      3. Active Combo Kits (Grouped per Selected Warehouse)
                    </h3>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-amber-800">{form.assigned_combo_kit_ids.length} Kit(s) Selected</span>
                      {cascade.kits.length > 0 && (
                        <button type="button" onClick={() => setForm({ ...form, assigned_combo_kit_ids: cascade.kits.map((k) => String(k._id)) })} className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer">Select All Kits</button>
                      )}
                      {form.assigned_combo_kit_ids.length > 0 && (
                        <button type="button" onClick={() => setForm({ ...form, assigned_combo_kit_ids: [] })} className="text-[10px] font-bold text-slate-500 hover:underline cursor-pointer">Clear</button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {(cascade.warehouses_with_kits || []).map((wb) => (
                      <div key={wb.warehouse_id} className="bg-white border border-amber-200/80 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                            <FaWarehouse className="text-amber-600" /> {wb.warehouse_name}{wb.state_name ? ` (${wb.state_name})` : ""}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">{wb.kits.length} active kit(s)</span>
                        </div>
                        {wb.kits.length === 0 ? (
                          <p className="text-[11px] text-slate-400">No active kits match the selected industry/filters in this warehouse.</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {wb.kits.map((kit) => {
                              const active = form.assigned_combo_kit_ids.includes(String(kit._id));
                              return (
                                <button
                                  type="button"
                                  key={`${wb.warehouse_id}-${kit._id}`}
                                  onClick={() => setForm({ ...form, assigned_combo_kit_ids: toggleArr(form.assigned_combo_kit_ids, kit._id) })}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                                    active ? "bg-amber-600 text-white border-amber-600" : "bg-amber-50/40 text-slate-800 border-amber-200 hover:border-amber-400"
                                  }`}
                                >
                                  {kit.name}
                                  {kit.capacity ? ` · ${kit.capacity} kW` : ""}
                                  {kit.is_unmapped_industry && <span className={`ml-1 text-[9px] uppercase ${active ? "text-amber-100" : "text-amber-700"}`}>(Unmapped)</span>}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* STEP 4: SEPARATE SECTION PER SELECTED KIT (ZERO Flattening!) */}
                <div className="bg-emerald-50/40 border border-emerald-200 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-emerald-900">
                      4. Kit-Wise Products, Sub-Types &amp; Exact SKUs ({(cascade.kit_sections || []).length} Kit Section{(cascade.kit_sections || []).length === 1 ? "" : "s"})
                    </h3>
                    <div className="flex items-center gap-2.5">
                      {cascadeLoading && (
                        <span className="text-[10px] font-bold text-[#1e3a8a] inline-flex items-center gap-1">
                          <FaSyncAlt className="animate-spin" /> Loading kits...
                        </span>
                      )}
                      <span className="text-[10px] font-bold text-emerald-800">
                        {form.assigned_template_ids.length} Tpl · {form.assigned_subtype_ids.length} Type · {form.assigned_product_ids.length} Prod · {form.assigned_sku_ids.length} SKU selected
                      </span>
                    </div>
                  </div>

                  {form.assigned_combo_kit_ids.length === 0 ? (
                    <p className="text-[11px] text-emerald-800/80 font-medium">
                      Select one or more Active Combo Kits above — har kit ka apna alag section yahan khulega with exact templates, products &amp; SKUs.
                    </p>
                  ) : cascadeLoading && (cascade.kit_sections || []).length === 0 ? (
                    <div className="py-8 text-center text-xs font-bold text-[#1e3a8a] flex items-center justify-center gap-2 bg-white rounded-xl border border-emerald-100">
                      <FaSyncAlt className="animate-spin" /> Loading kit-wise products &amp; SKUs via aggregation...
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {(cascade.kit_sections || []).map((ks) => {
                        const addUnique = (curr, ids) => [...new Set([...curr.map(String), ...ids.map(String)])];
                        const removeIds = (curr, ids) => {
                          const drop = new Set(ids.map(String));
                          return curr.filter((x) => !drop.has(String(x)));
                        };
                        const kTplIds = ks.templates.map((t) => String(t._id));
                        const kSubIds = ks.subtypes.map((s) => String(s._id));
                        const kProdIds = ks.products.map((p) => String(p._id));
                        const kSkuIds = ks.skus.map((sk) => String(sk._id));
                        const kSkuSelCount = kSkuIds.filter((id) => form.assigned_sku_ids.includes(id)).length;
                        const kProdSelCount = kProdIds.filter((id) => form.assigned_product_ids.includes(id)).length;

                        return (
                          <div key={ks.kit_id} className="bg-white border-2 border-[#1e3a8a]/20 rounded-2xl overflow-hidden shadow-xs">
                            {/* Kit Section Header */}
                            <div className="px-4 py-3 bg-gradient-to-r from-[#1e3a8a] to-[#172f66] text-white flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                                  {ks.capacity ? `${ks.capacity} kW` : "KIT"}
                                </span>
                                <h4 className="text-xs font-black tracking-wide">{ks.kit_name}</h4>
                                <span className="text-[10px] text-slate-200 font-semibold">
                                  ({ks.templates.length} Tpl · {ks.products.length} Prod · {kSkuSelCount}/{ks.skus.length} SKUs)
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => setForm((prev) => ({
                                    ...prev,
                                    assigned_template_ids: addUnique(prev.assigned_template_ids, kTplIds),
                                    assigned_subtype_ids: addUnique(prev.assigned_subtype_ids, kSubIds),
                                    assigned_product_ids: addUnique(prev.assigned_product_ids, kProdIds),
                                    assigned_sku_ids: addUnique(prev.assigned_sku_ids, kSkuIds)
                                  }))}
                                  className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black cursor-pointer"
                                >
                                  Select All Kit Items
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setForm((prev) => ({
                                    ...prev,
                                    assigned_template_ids: removeIds(prev.assigned_template_ids, kTplIds),
                                    assigned_subtype_ids: removeIds(prev.assigned_subtype_ids, kSubIds),
                                    assigned_product_ids: removeIds(prev.assigned_product_ids, kProdIds),
                                    assigned_sku_ids: removeIds(prev.assigned_sku_ids, kSkuIds)
                                  }))}
                                  className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                                >
                                  Clear Kit
                                </button>
                              </div>
                            </div>

                            {/* Kit Body — Strictly Top-Down Filtered & Grouped by Template / Sub-Type / Product */}
                            {(() => {
                              const selTplsInKit = ks.templates.filter((t) => form.assigned_template_ids.includes(String(t._id)));
                              const selTplSet = new Set(selTplsInKit.map((t) => String(t._id)));

                              // 4.2 Sub-types strictly filtered to selected templates & grouped by template_name
                              const visibleSubs = selTplSet.size > 0
                                ? ks.subtypes.filter((st) => selTplSet.has(String(st.template_id)))
                                : [];
                              const subsByTpl = new Map();
                              for (const st of visibleSubs) {
                                const grp = st.template_name || "Other";
                                if (!subsByTpl.has(grp)) subsByTpl.set(grp, []);
                                subsByTpl.get(grp).push(st);
                              }

                              const selSubsInKit = visibleSubs.filter((st) => form.assigned_subtype_ids.includes(String(st._id)));
                              const selSubSet = new Set(selSubsInKit.map((st) => String(st._id)));

                              // 4.3 Products strictly filtered to selected templates + selected subtypes (or templates with no subtypes)
                              const tplsWithSubs = new Set(visibleSubs.map((st) => String(st.template_id)));
                              const visibleProds = ks.products.filter((p) => {
                                const tid = String(p.template_id || "");
                                const stid = String(p.subtype_id || "");
                                if (!selTplSet.has(tid)) return false;
                                if (!tplsWithSubs.has(tid) || !stid) return true;
                                return selSubSet.has(stid);
                              });
                              const prodsByGroup = new Map();
                              for (const p of visibleProds) {
                                const grp = p.subtype_name ? `${p.template_name || "Product"} · ${p.subtype_name}` : (p.template_name || "Product");
                                if (!prodsByGroup.has(grp)) prodsByGroup.set(grp, []);
                                prodsByGroup.get(grp).push(p);
                              }

                              const selProdsInKit = visibleProds.filter((p) => form.assigned_product_ids.includes(String(p._id)));
                              const selProdSet = new Set(selProdsInKit.map((p) => String(p._id)));

                              // 4.4 SKUs strictly filtered to selected products & grouped by product/template
                              const visibleSkus = selProdSet.size > 0
                                ? ks.skus.filter((sk) => selProdSet.has(String(sk.product_id || "")))
                                : [];
                              const skusByProd = new Map();
                              for (const sk of visibleSkus) {
                                const grp = sk.template_name ? `${sk.template_name} · ${sk.product_name || "SKU"}` : (sk.product_name || "SKU");
                                if (!skusByProd.has(grp)) skusByProd.set(grp, []);
                                skusByProd.get(grp).push(sk);
                              }

                              const toggleTemplateClean = (tplId) => {
                                const tidStr = String(tplId);
                                setForm((prev) => {
                                  const wasSelected = prev.assigned_template_ids.includes(tidStr);
                                  const nextTpls = wasSelected
                                    ? prev.assigned_template_ids.filter((x) => x !== tidStr)
                                    : [...prev.assigned_template_ids, tidStr];
                                  if (!wasSelected) return { ...prev, assigned_template_ids: nextTpls };
                                  // Auto-remove child subtypes, products & SKUs belonging strictly to this deselected template inside this kit
                                  const dropSubs = new Set(ks.subtypes.filter((s) => String(s.template_id) === tidStr).map((s) => String(s._id)));
                                  const dropProds = new Set(ks.products.filter((p) => String(p.template_id) === tidStr).map((p) => String(p._id)));
                                  const dropSkus = new Set(ks.skus.filter((sk) => String(sk.template_id) === tidStr).map((sk) => String(sk._id)));
                                  return {
                                    ...prev,
                                    assigned_template_ids: nextTpls,
                                    assigned_subtype_ids: prev.assigned_subtype_ids.filter((x) => !dropSubs.has(String(x))),
                                    assigned_product_ids: prev.assigned_product_ids.filter((x) => !dropProds.has(String(x))),
                                    assigned_sku_ids: prev.assigned_sku_ids.filter((x) => !dropSkus.has(String(x)))
                                  };
                                });
                              };

                              const toggleSubtypeClean = (subId) => {
                                const sidStr = String(subId);
                                setForm((prev) => {
                                  const wasSelected = prev.assigned_subtype_ids.includes(sidStr);
                                  const nextSubs = wasSelected
                                    ? prev.assigned_subtype_ids.filter((x) => x !== sidStr)
                                    : [...prev.assigned_subtype_ids, sidStr];
                                  if (!wasSelected) return { ...prev, assigned_subtype_ids: nextSubs };
                                  const dropProds = new Set(ks.products.filter((p) => String(p.subtype_id) === sidStr).map((p) => String(p._id)));
                                  const dropSkus = new Set(ks.skus.filter((sk) => String(sk.subtype_id) === sidStr).map((sk) => String(sk._id)));
                                  return {
                                    ...prev,
                                    assigned_subtype_ids: nextSubs,
                                    assigned_product_ids: prev.assigned_product_ids.filter((x) => !dropProds.has(String(x))),
                                    assigned_sku_ids: prev.assigned_sku_ids.filter((x) => !dropSkus.has(String(x)))
                                  };
                                });
                              };

                              const toggleProductClean = (prodId) => {
                                const pidStr = String(prodId);
                                setForm((prev) => {
                                  const wasSelected = prev.assigned_product_ids.includes(pidStr);
                                  const nextProds = wasSelected
                                    ? prev.assigned_product_ids.filter((x) => x !== pidStr)
                                    : [...prev.assigned_product_ids, pidStr];
                                  if (!wasSelected) return { ...prev, assigned_product_ids: nextProds };
                                  const dropSkus = new Set(ks.skus.filter((sk) => String(sk.product_id) === pidStr).map((sk) => String(sk._id)));
                                  return {
                                    ...prev,
                                    assigned_product_ids: nextProds,
                                    assigned_sku_ids: prev.assigned_sku_ids.filter((x) => !dropSkus.has(String(x)))
                                  };
                                });
                              };

                              return (
                                <div className={`p-3.5 space-y-3.5 transition ${cascadeLoading ? "opacity-60" : ""}`}>
                                  {/* 4.1 Product Templates */}
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase text-slate-600">
                                        4.1 Product Templates ({selTplsInKit.length}/{ks.templates.length})
                                      </span>
                                      <div className="flex gap-2 text-[10px] font-bold">
                                        <button type="button" onClick={() => setForm((p) => ({ ...p, assigned_template_ids: addUnique(p.assigned_template_ids, kTplIds) }))} className="text-emerald-700 hover:underline cursor-pointer">Select All</button>
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {ks.templates.map((t) => {
                                        const active = form.assigned_template_ids.includes(String(t._id));
                                        return (
                                          <button type="button" key={`${ks.kit_id}-tpl-${t._id}`} onClick={() => toggleTemplateClean(t._id)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition ${active ? "bg-emerald-600 text-white border-emerald-600" : "bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-400"}`}>
                                            {t.name}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  {/* 4.2 Product Sub-Types — Filtered & Grouped by Template */}
                                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase text-slate-600">
                                        4.2 Product Sub-Types ({selSubsInKit.length}/{visibleSubs.length})
                                      </span>
                                      {visibleSubs.length > 0 && (
                                        <button type="button" onClick={() => setForm((p) => ({ ...p, assigned_subtype_ids: addUnique(p.assigned_subtype_ids, visibleSubs.map((s) => s._id)) }))} className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer">
                                          Select All Visible
                                        </button>
                                      )}
                                    </div>
                                    {visibleSubs.length === 0 ? (
                                      <p className="text-[11px] text-slate-400 bg-slate-50 px-3 py-2 rounded-lg border border-dashed border-slate-200">
                                        Select one or more Product Templates above to see their Sub-Types grouped by category.
                                      </p>
                                    ) : (
                                      <div className="space-y-2">
                                        {[...subsByTpl.entries()].map(([tplName, subList]) => (
                                          <div key={`${ks.kit_id}-subgrp-${tplName}`} className="bg-slate-50/70 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                                            <span className="inline-block px-2 py-0.5 rounded-md bg-[#1e3a8a]/10 text-[#1e3a8a] text-[10px] font-black uppercase tracking-wide">
                                              {tplName} ({subList.length})
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                              {subList.map((st) => {
                                                const active = form.assigned_subtype_ids.includes(String(st._id));
                                                return (
                                                  <button type="button" key={`${ks.kit_id}-sub-${st._id}`} onClick={() => toggleSubtypeClean(st._id)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition ${active ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-200 hover:border-emerald-400"}`}>
                                                    {st.name}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* 4.3 Specific Products / Models — Filtered & Grouped by Template · Sub-Type */}
                                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase text-slate-600">
                                        4.3 Specific Products / Models ({selProdsInKit.length}/{visibleProds.length})
                                      </span>
                                      {visibleProds.length > 0 && (
                                        <button type="button" onClick={() => setForm((p) => ({ ...p, assigned_product_ids: addUnique(p.assigned_product_ids, visibleProds.map((x) => x._id)) }))} className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer">
                                          Select All Visible
                                        </button>
                                      )}
                                    </div>
                                    {visibleProds.length === 0 ? (
                                      <p className="text-[11px] text-slate-400 bg-slate-50 px-3 py-2 rounded-lg border border-dashed border-slate-200">
                                        Select Product Sub-Type(s) above to load matching Products / Models.
                                      </p>
                                    ) : (
                                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                        {[...prodsByGroup.entries()].map(([grpName, pList]) => (
                                          <div key={`${ks.kit_id}-pgrp-${grpName}`} className="bg-slate-50/70 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                                            <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wide">
                                              {grpName} ({pList.length})
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                              {pList.map((p) => {
                                                const active = form.assigned_product_ids.includes(String(p._id));
                                                return (
                                                  <button type="button" key={`${ks.kit_id}-prod-${p._id}`} onClick={() => toggleProductClean(p._id)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition ${active ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-200 hover:border-emerald-400"}`}>
                                                    {p.name}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* 4.4 Exact SKUs — Filtered & Grouped by Template · Product */}
                                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase text-slate-600">
                                        4.4 Exact SKUs ({visibleSkus.filter((s) => form.assigned_sku_ids.includes(String(s._id))).length}/{visibleSkus.length})
                                      </span>
                                      {visibleSkus.length > 0 && (
                                        <button type="button" onClick={() => setForm((p) => ({ ...p, assigned_sku_ids: addUnique(p.assigned_sku_ids, visibleSkus.map((s) => s._id)) }))} className="text-[10px] font-bold text-[#1e3a8a] hover:underline cursor-pointer">
                                          Select All Visible SKUs
                                        </button>
                                      )}
                                    </div>
                                    {visibleSkus.length === 0 ? (
                                      <p className="text-[11px] text-slate-400 bg-slate-50 px-3 py-2 rounded-lg border border-dashed border-slate-200">
                                        Select Specific Product(s) above to view &amp; pick their exact SKU codes.
                                      </p>
                                    ) : (
                                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                        {[...skusByProd.entries()].map(([grpName, skList]) => (
                                          <div key={`${ks.kit_id}-skgrp-${grpName}`} className="bg-slate-50/70 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                                            <span className="inline-block px-2 py-0.5 rounded-md bg-slate-900/10 text-slate-800 text-[10px] font-black uppercase tracking-wide">
                                              {grpName} ({skList.length})
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                              {skList.map((sk) => {
                                                const active = form.assigned_sku_ids.includes(String(sk._id));
                                                return (
                                                  <button
                                                    type="button"
                                                    key={`${ks.kit_id}-sku-${sk._id}`}
                                                    onClick={() => setForm((prev) => ({ ...prev, assigned_sku_ids: toggleArr(prev.assigned_sku_ids, sk._id) }))}
                                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition ${
                                                      active ? "bg-[#1e3a8a] text-white border-[#1e3a8a]" : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
                                                    }`}
                                                  >
                                                    <span className="font-mono">{sk.sku_code}</span>
                                                    {sk.quantity > 1 && <span className={`ml-1 text-[9px] font-black ${active ? "text-amber-300" : "text-amber-700"}`}>×{sk.quantity}</span>}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" disabled={saving} onClick={() => setShowOnboardModal(false)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                {saving ? <FaSyncAlt className="animate-spin" /> : <FaSave />}
                {saving ? (form.id ? "Updating..." : "Saving...") : (form.id ? "Update Onboarding" : "Onboard & Activate Login")}
              </button>
            </div>
          </form>
        </Modal>

        {/* Standalone OEM Partner Agreement Modal */}
        <OemAgreementModal
          open={agrModalOpen}
          onClose={() => setAgrModalOpen(false)}
          supplier={agrSupplier}
          existingAgreement={agrExisting}
          catalog={catalog}
          notify={notify}
          onSaved={load}
        />

        {/* Single-Click View & Approve Modal (grants Confirmed OEM Badge) */}
        <OemReviewModal
          agreement={reviewAgreement}
          onClose={() => setReviewAgreement(null)}
          notify={notify}
          onApproved={load}
        />
      </div>
    );
  }

  // ── 3. PHASE 5: KIT-LEVEL BLENDED PROFIT % & RATE-CHANGE IMPACT ────────────
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { l: "Benchmark Cost", v: fmtINR(profitSummary.total_benchmark_cost), cls: "text-slate-900" },
          { l: "Actual Supplier Cost", v: fmtINR(profitSummary.total_actual_cost), cls: "text-slate-900" },
          { l: "Rate-Change Impact", v: fmtINR(profitSummary.total_rate_variance), cls: (profitSummary.total_rate_variance || 0) > 0 ? "text-rose-700" : "text-emerald-700" },
          { l: "Net Sales (excl. GST)", v: fmtINR(profitSummary.total_net_sales_excl_gst), cls: "text-indigo-700" },
          { l: "Blended Profit %", v: profitSummary.blended_profit_percent !== null && profitSummary.blended_profit_percent !== undefined ? `${profitSummary.blended_profit_percent}%` : "—", cls: "text-emerald-700" }
        ].map((k) => (
          <div key={k.l} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <p className="text-[10px] font-bold uppercase text-slate-500">{k.l}</p>
            <p className={`text-lg font-black mt-1 ${k.cls}`}>{k.v}</p>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b font-bold text-sm text-slate-900">Rate-Change Variance &amp; Kit Blended Margin (Admin Only — GST ITC Excluded)</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b"><th className="px-4 py-3">PO #</th><th className="px-4 py-3">Type</th><th className="px-4 py-3 text-right">Benchmark Cost</th><th className="px-4 py-3 text-right">Actual Cost</th><th className="px-4 py-3 text-right">Rate Variance</th><th className="px-4 py-3 text-right">Net Sales</th><th className="px-4 py-3 text-right">Actual Profit %</th></tr></thead>
            <tbody>
              {profitRows.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No POs found yet.</td></tr> : profitRows.map((r) => (
                <tr key={r.po_id} className={`border-t ${r.impact_label === "eroded" ? "bg-rose-50/60" : r.impact_label === "gained" ? "bg-emerald-50/50" : "border-slate-100"}`}>
                  <td className="px-4 py-2.5 font-bold">{r.po_number}</td>
                  <td className="px-4 py-2.5 uppercase">{r.order_type}</td>
                  <td className="px-4 py-2.5 text-right">{fmtINR(r.benchmark_cost)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{fmtINR(r.actual_cost)}</td>
                  <td className="px-4 py-2.5 text-right font-bold">
                    {r.rate_variance_amount > 0 ? <span className="text-rose-700">+{fmtINR(r.rate_variance_amount)} ({r.rate_variance_percent}%) Eroded</span>
                      : r.rate_variance_amount < 0 ? <span className="text-emerald-700">{fmtINR(r.rate_variance_amount)} ({r.rate_variance_percent}%) Saved</span>
                      : <span className="text-slate-500">On Target</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">{fmtINR(r.net_sales_excl_gst)}</td>
                  <td className="px-4 py-2.5 text-right font-black">{r.actual_profit_percent !== null ? `${r.actual_profit_percent}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
