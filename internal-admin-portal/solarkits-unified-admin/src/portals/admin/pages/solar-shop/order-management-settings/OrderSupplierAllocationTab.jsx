import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaSyncAlt,
  FaCheckCircle,
  FaExclamationTriangle,
  FaFilePdf,
  FaPlus,
  FaSave,
  FaCog,
  FaTruckLoading,
  FaLayerGroup,
  FaHistory
} from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";

const RAW_API = import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api";
const ROOT_API = RAW_API.replace(/\/admin-api\/?$/, "");
const MGMT_API = `${ROOT_API}/supplier-api/admin/mgmt`;

export function OrderSupplierAllocationTab({ suppliers = [], notify }) {
  const [subView, setSubView] = useState("allocation"); // 'allocation' | 'kits'
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState([]);
  const [kits, setKits] = useState([]);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [crossRegion, setCrossRegion] = useState(false);
  const [allocRows, setAllocRows] = useState([]);
  const [selectionReason, setSelectionReason] = useState("");
  const [createPos, setCreatePos] = useState(false);
  const [isEmergency, setIsEmergency] = useState(false);
  const [historyKit, setHistoryKit] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ordRes, kitRes] = await Promise.all([
        axios.get(`${MGMT_API}/allocations/eligible-orders`, { headers: authHeaderObj() }),
        axios.get(`${MGMT_API}/kits/multi-brand-config`, { headers: authHeaderObj() })
      ]);
      setOrders(ordRes.data?.data?.orders || []);
      setKits(kitRes.data?.data || []);
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to load allocation data", "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleSuggest = async (ord, cross = crossRegion) => {
    setSelectedOrder(ord);
    setSuggestion(null);
    setSelectionReason("");
    setIsEmergency(false);
    try {
      const res = await axios.post(`${MGMT_API}/allocations/suggest`, {
        warehouse_id: ord.warehouse_id,
        combo_kit_id: ord.combo_kit_id,
        order_type: ord.order_type,
        qty: ord.qty,
        delivery_district: ord.delivery_district,
        cross_region_enabled: cross
      }, { headers: authHeaderObj() });
      const d = res.data || {};
      setSuggestion(d);
      const top = d.suggested_supplier;
      setAllocRows(top ? [{
        component_type: "kit",
        sku_code: ord.kit_name,
        qty: ord.qty || 1,
        supplier_id: String(top.supplier_id),
        priority: top.priority || "primary",
        rate_card_id: top.best_rate_card_id || "",
        agreed_rate: top.agreed_rate ?? ""
      }] : [{
        component_type: "kit",
        sku_code: ord.kit_name,
        qty: ord.qty || 1,
        supplier_id: "",
        priority: "primary",
        rate_card_id: "",
        agreed_rate: ""
      }]);
    } catch (err) {
      notify?.(err?.response?.data?.message || "Suggestion failed", "error");
    }
  };

  const handleConfirmAllocation = async (e) => {
    e.preventDefault();
    if (!selectedOrder) return;
    try {
      await axios.post(`${MGMT_API}/allocations/confirm`, {
        order_id: selectedOrder.order_id,
        order_model: selectedOrder.order_model,
        order_number: selectedOrder.order_number,
        po_number: selectedOrder.po_number,
        warehouse_id: selectedOrder.warehouse_id,
        warehouse_name: selectedOrder.warehouse_name,
        delivery_state: selectedOrder.delivery_state,
        delivery_district: selectedOrder.delivery_district,
        combo_kit_id: selectedOrder.combo_kit_id,
        kit_name: selectedOrder.kit_name,
        kit_supplier_type: suggestion?.kit_supplier_type || "multi_brand",
        order_type: selectedOrder.order_type,
        cross_region_enabled: crossRegion,
        component_allocations: allocRows,
        selection_reason: selectionReason || "Dynamic preselection confirmed",
        create_pos: createPos,
        is_emergency_reassignment: isEmergency
      }, { headers: authHeaderObj() });
      notify?.(createPos ? "Allocation saved & Supply PO(s) created!" : "Supplier allocation confirmed!");
      setSelectedOrder(null);
      setSuggestion(null);
      loadData();
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to confirm allocation", "error");
    }
  };

  const handleSaveKitType = async (kitId, supplierType) => {
    try {
      await axios.patch(`${MGMT_API}/kits/${kitId}/supplier-config`, { supplier_type: supplierType }, { headers: authHeaderObj() });
      notify?.("Kit supplier type updated & version incremented");
      loadData();
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to update kit", "error");
    }
  };

  const handleOpenDatasheet = async (kitId) => {
    try {
      const res = await axios.get(`${MGMT_API}/kits/${kitId}/datasheet-pdf`, {
        headers: authHeaderObj(),
        responseType: "blob"
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to generate datasheet PDF", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs">
        <div className="flex items-center gap-2 text-xs">
          <button type="button" onClick={() => setSubView("allocation")} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold cursor-pointer ${subView === "allocation" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"}`}>
            <FaTruckLoading /> Order Production Allocation ({orders.length})
          </button>
          <button type="button" onClick={() => setSubView("kits")} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold cursor-pointer ${subView === "kits" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"}`}>
            <FaLayerGroup /> Multi-Brand Kits &amp; Datasheet PDF ({kits.length})
          </button>
        </div>
        <button type="button" onClick={loadData} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
          <FaSyncAlt className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {subView === "allocation" && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
                <tr>
                  <th className="px-4 py-3">Order / Type</th>
                  <th className="px-4 py-3">Warehouse / District</th>
                  <th className="px-4 py-3">Kit / Qty</th>
                  <th className="px-4 py-3">Allocation Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No orders available for production allocation yet.</td></tr>
                ) : orders.map((o) => (
                  <tr key={`${o.order_model}-${o.order_id}`} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{o.order_number}</p>
                      <p className="text-[10px] uppercase text-indigo-700 font-bold">{o.order_model} · {o.order_type}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{o.warehouse_name || "—"}</p>
                      <p className="text-[10px] text-slate-500">{[o.delivery_district, o.delivery_state].filter(Boolean).join(", ") || "—"}</p>
                    </td>
                    <td className="px-4 py-3">{o.kit_name} <span className="font-bold text-slate-700">×{o.qty}</span></td>
                    <td className="px-4 py-3">
                      {o.allocation ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold uppercase">
                          <FaCheckCircle /> {o.allocation.allocation_status} ({o.allocation.component_allocations?.length || 0} supplier{o.allocation.component_allocations?.length === 1 ? "" : "s"})
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">Pending Allocation</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => handleSuggest(o, false)} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer">
                        {o.allocation ? "Reassign / Split" : "Suggest & Allocate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subView === "kits" && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
                <tr>
                  <th className="px-4 py-3">Kit / Capacity</th>
                  <th className="px-4 py-3">Approved Brands</th>
                  <th className="px-4 py-3">Supplier Type</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3 text-right">Datasheet / History</th>
                </tr>
              </thead>
              <tbody>
                {kits.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No combo kits found.</td></tr>
                ) : kits.map((k) => (
                  <tr key={k._id} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{k.name}</p>
                      <p className="text-[10px] text-slate-500">{k.capacity} kW · {k.warehouse_name || "Global"}</p>
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-700">
                      <div><strong>Main:</strong> {(k.component_brands || []).join(", ") || "—"}</div>
                      <div><strong>BOS:</strong> {(k.bos_brands || []).join(", ") || "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={k.supplier_type || "multi_brand"}
                        onChange={(e) => handleSaveKitType(k._id, e.target.value)}
                        className="px-2.5 py-1.5 bg-slate-50 border rounded-lg text-[11px] font-semibold"
                      >
                        <option value="oem_partner">OEM Partner</option>
                        <option value="brand_authorized">Brand Authorized</option>
                        <option value="solarkits_own_kit">SOLARKITS Own Kit</option>
                        <option value="multi_brand">Multi-Brand</option>
                        <option value="kit_assembly">Kit Assembly</option>
                        <option value="component_supplier">Component Supplier</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">v{k.datasheet_version || 1}</td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => handleOpenDatasheet(k._id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer">
                        <FaFilePdf /> PDF Datasheet
                      </button>
                      <button type="button" onClick={() => setHistoryKit(k)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer">
                        <FaHistory /> ({(k.brand_version_history || []).length})
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmAllocation} className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">Supplier Allocation — {selectedOrder.order_number}</h3>
                <p className="text-[11px] text-slate-500">{selectedOrder.kit_name} · Qty {selectedOrder.qty} · WH: {selectedOrder.warehouse_name || "N/A"} · Kit Type: <strong>{suggestion?.kit_supplier_type || "—"}</strong></p>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)} className="text-slate-400 font-bold text-base cursor-pointer">×</button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border rounded-xl p-2.5">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="checkbox" checked={crossRegion} onChange={(e) => { setCrossRegion(e.target.checked); handleSuggest(selectedOrder, e.target.checked); }} />
                Enable Cross-Region Suppliers
              </label>
              <span className="text-[11px] font-bold">
                {suggestion?.candidates?.length > 0
                  ? <span className="text-emerald-700">{suggestion.candidates.length} eligible supplier(s) found</span>
                  : <span className="text-rose-700 inline-flex items-center gap-1"><FaExclamationTriangle /> No eligible supplier (Alert raised!)</span>}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-bold text-slate-700">Supplier Split / Component Rows</p>
                <button type="button" onClick={() => setAllocRows((p) => [...p, { component_type: "kit", sku_code: selectedOrder.kit_name, qty: 1, supplier_id: "", priority: "backup", rate_card_id: "", agreed_rate: "" }])} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10px] cursor-pointer">
                  <FaPlus /> Split Supplier
                </button>
              </div>
              {allocRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-xl border">
                  <select className="col-span-2 px-2 py-1.5 bg-white border rounded-lg" value={row.component_type} onChange={(e) => setAllocRows((p) => p.map((r, i) => (i === idx ? { ...r, component_type: e.target.value } : r)))}>
                    <option value="kit">Full Kit</option>
                    <option value="panel">Panel</option>
                    <option value="inverter">Inverter</option>
                    <option value="bos">BOS</option>
                  </select>
                  <select required className="col-span-5 px-2 py-1.5 bg-white border rounded-lg font-semibold" value={row.supplier_id} onChange={(e) => setAllocRows((p) => p.map((r, i) => (i === idx ? { ...r, supplier_id: e.target.value } : r)))}>
                    <option value="">Select Supplier *</option>
                    {(suggestion?.candidates || []).map((c) => <option key={c.supplier_id} value={String(c.supplier_id)}>{c.supplier_name} ({c.priority}{c.agreed_rate ? ` · ₹${c.agreed_rate}` : ""})</option>)}
                    {suppliers.filter((s) => !(suggestion?.candidates || []).some((c) => String(c.supplier_id) === String(s._id))).map((s) => (
                      <option key={s._id} value={String(s._id)}>{s.company_name} (Override)</option>
                    ))}
                  </select>
                  <input required type="number" min="1" className="col-span-2 px-2 py-1.5 bg-white border rounded-lg" placeholder="Qty" value={row.qty} onChange={(e) => setAllocRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} />
                  <input type="number" step="0.01" className="col-span-2 px-2 py-1.5 bg-white border rounded-lg" placeholder="Rate ₹" value={row.agreed_rate} onChange={(e) => setAllocRows((p) => p.map((r, i) => (i === idx ? { ...r, agreed_rate: e.target.value } : r)))} />
                  <button type="button" onClick={() => setAllocRows((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : p))} className="col-span-1 text-rose-600 font-bold cursor-pointer">×</button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 font-semibold cursor-pointer"><input type="checkbox" checked={createPos} onChange={(e) => setCreatePos(e.target.checked)} /> Auto-create Supply PO(s) with immutable rate snapshot</label>
              <label className="flex items-center gap-2 font-semibold text-rose-700 cursor-pointer"><input type="checkbox" checked={isEmergency} onChange={(e) => setIsEmergency(e.target.checked)} /> Mark as Emergency Reassignment</label>
            </div>
            <input placeholder="Selection / override reason (recorded in audit history)" value={selectionReason} onChange={(e) => setSelectionReason(e.target.value)} className="w-full px-3 py-2 border rounded-xl" />

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSelectedOrder(null)} className="px-4 py-2 border rounded-xl font-bold cursor-pointer">Cancel</button>
              <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"><FaSave /> Confirm Allocation</button>
            </div>
          </form>
        </div>
      )}

      {historyKit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-3 text-xs shadow-xl">
            <div className="flex justify-between"><h3 className="font-black text-sm">Version History — {historyKit.name}</h3><button onClick={() => setHistoryKit(null)} className="cursor-pointer font-bold">×</button></div>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {(historyKit.brand_version_history || []).length === 0 ? <p className="text-slate-400">No changes logged yet.</p> : historyKit.brand_version_history.map((h, i) => (
                <div key={i} className="bg-slate-50 border rounded-xl p-2.5">
                  <p className="font-bold">v{h.version} · {h.supplier_type} · {h.changed_by_name}</p>
                  <p className="text-slate-600">{h.note} ({h.changed_at ? new Date(h.changed_at).toLocaleString("en-IN") : ""})</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function OverallSettingsTab({ notify }) {
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${MGMT_API}/overall-settings`, { headers: authHeaderObj() });
      setSettings(res.data?.data || {});
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to load overall settings", "error");
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await axios.put(`${MGMT_API}/overall-settings`, settings, { headers: authHeaderObj() });
      setSettings(res.data?.data || settings);
      notify?.("Overall Settings saved!");
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <div className="bg-white border rounded-2xl p-8 text-center text-xs text-slate-400">Loading centralized settings...</div>;

  const toggles = [
    ["onboarding_approval_mandatory", "Mandatory Admin approval for Supplier/OEM onboarding"],
    ["director_approval_enabled", "Enable Director commercial approval workflow"],
    ["allow_multiple_supplier_allocation", "Allow multiple suppliers per warehouse / kit"],
    ["allow_split_supply_orders", "Allow split supply orders across suppliers"],
    ["allow_cross_region_allocation", "Allow cross-region allocation by default"],
    ["qr_service_enabled_default", "Enable QR service tracking by default for Supplier products"],
    ["replacement_stock_mandatory_for_oem", "Mandatory dedicated replacement stock for OEM products"],
    ["separate_invoice_and_payment_roles", "Enforce separate Invoice Approval & Payment Release roles"],
    ["profitability_admin_only", "Keep Profitability strictly Admin-only"],
    ["tat_cron_enabled", "Enable Automated TAT Alert Cron (every 2 hours)"]
  ];

  return (
    <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-xs text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex items-center gap-2"><FaCog className="text-indigo-600" /><div><h3 className="text-sm font-black text-slate-900">Overall Supplier &amp; OEM Settings (Master Control)</h3><p className="text-[11px] text-slate-500">All commercial, allocation, TAT, QR &amp; notification rules configured dynamically.</p></div></div>
        <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer disabled:opacity-60"><FaSave /> {saving ? "Saving..." : "Save Settings"}</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {toggles.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer font-semibold text-slate-800">
            <input type="checkbox" checked={Boolean(settings[key])} onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Default Rate Mode</label>
          <select value={settings.default_rate_mode || "fixed"} onChange={(e) => setSettings({ ...settings, default_rate_mode: e.target.value })} className="w-full px-3 py-2 border rounded-xl font-semibold">
            <option value="fixed">Fixed Unit Rate</option>
            <option value="quantity_slab">Quantity Slab</option>
            <option value="order_time">Order-Time OEM Rate</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Audit Retention (Days)</label>
          <input type="number" min="30" value={settings.audit_log_retention_days ?? 365} onChange={(e) => setSettings({ ...settings, audit_log_retention_days: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Notification Channels</label>
          <div className="flex items-center gap-3 pt-2 font-semibold">
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={settings.channels?.in_app !== false} onChange={(e) => setSettings({ ...settings, channels: { ...(settings.channels || {}), in_app: e.target.checked } })} /> In-App</label>
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={Boolean(settings.channels?.email)} onChange={(e) => setSettings({ ...settings, channels: { ...(settings.channels || {}), email: e.target.checked } })} /> Email</label>
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={Boolean(settings.channels?.whatsapp)} onChange={(e) => setSettings({ ...settings, channels: { ...(settings.channels || {}), whatsapp: e.target.checked } })} /> WhatsApp</label>
          </div>
        </div>
      </div>
    </form>
  );
}
