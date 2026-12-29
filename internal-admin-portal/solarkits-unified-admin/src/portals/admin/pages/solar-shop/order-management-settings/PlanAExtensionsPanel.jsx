import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { FaPlus, FaTimes, FaSave, FaDownload, FaCheckCircle, FaExclamationTriangle, FaQrcode, FaTools, FaFileInvoiceDollar, FaClipboardCheck, FaChartBar } from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";

const RAW_API = import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api";
const ROOT_API = RAW_API.replace(/\/admin-api\/?$/, "");
const MGMT_API = `${ROOT_API}/supplier-api/admin/mgmt`;

const fmtINR = (v) => (v === null || v === undefined ? "—" : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

const REPORT_LIST = [
  { key: "supply_performance", label: "Supplier Supply Performance" },
  { key: "overdue_orders", label: "Overdue Supply Orders" },
  { key: "tat_performance", label: "Delivery TAT Performance" },
  { key: "rate_comparison", label: "Supplier Rate Comparison" },
  { key: "qty_slab_rates", label: "Quantity-Slab Procurement Rates" },
  { key: "profitability_by_po", label: "PO Profitability (Admin Only)" },
  { key: "outstanding_billing", label: "Outstanding Billing & Payable" },
  { key: "payment_history", label: "Invoice & Payment History" },
  { key: "oem_replacement_inventory", label: "OEM Replacement Inventory" },
  { key: "service_tickets", label: "Supplier Service Tickets" },
  { key: "qr_service_history", label: "QR-Based Service History" },
  { key: "supplier_scorecard", label: "Supplier Allocation & Scorecard" },
  { key: "oem_procurement", label: "OEM-Wise Product Procurement" },
  { key: "state_cluster_allocation", label: "State & Cluster Allocation Matrix" },
  { key: "kit_order_type_supply", label: "Kit & Order-Type Supply" },
  { key: "inverter_profitability", label: "Inverter Type & Capacity Profitability" },
  { key: "service_resolution_tat", label: "Service Resolution TAT" }
];

function Modal({ open, onClose, title, subtitle, maxW = "max-w-3xl", children }) {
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

export default function PlanAExtensionsPanel({ section, suppliers = [], warehouses = [], notify }) {
  // Service & QR state
  const [svcSub, setSvcSub] = useState("tickets");
  const [svcConfigs, setSvcConfigs] = useState([]);
  const [repStocks, setRepStocks] = useState([]);
  const [qrCodes, setQrCodes] = useState([]);
  const [svcTickets, setSvcTickets] = useState([]);
  const [showCfgModal, setShowCfgModal] = useState(false);
  const [showStockModal, setShowStockModal] = useState(false);
  const [issueTarget, setIssueTarget] = useState(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [assignTarget, setAssignTarget] = useState(null);

  const [cfgForm, setCfgForm] = useState({ supplier_id: "", product_category: "Inverter", brand_name: "", model_name: "", service_responsibility: "front_end", qr_service_enabled: true, replacement_stock_mandatory: false, resolution_tat_hours: 48 });
  const [stockForm, setStockForm] = useState({ supplier_id: "", warehouse_id: "", brand_name: "", model_name: "", inverter_type: "On-grid", capacity_kw: 3, opening_stock: 0, received_stock: 0, min_stock_level: 2 });
  const [issueForm, setIssueForm] = useState({ ticket_id: "", old_serial_number: "", replacement_serial_number: "", qty: 1, defective_condition: "", remarks: "" });
  const [qrForm, setQrForm] = useState({ serial_number: "", supplier_id: "", warehouse_id: "", po_number: "", invoice_no: "", brand_name: "", model_name: "", inverter_type: "On-grid", capacity_kw: 3, warranty_end_date: "", service_responsibility: "front_end" });
  const [assignForm, setAssignForm] = useState({ supplier_id: "", service_owner_type: "front_end", assigned_engineer_name: "", assigned_engineer_phone: "" });

  // Approvals state
  const [approvals, setApprovals] = useState([]);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [approvalForm, setApprovalForm] = useState({ supplier_id: "", action_type: "rate", title: "", old_value: "", new_value: "", remarks: "" });

  // Billing / Invoices state
  const [invoices, setInvoices] = useState([]);
  const [invSummary, setInvSummary] = useState({ total_billed: 0, pending_verification: 0, approved_count: 0, payments_released: 0, outstanding_payable: 0 });
  const [showInvModal, setShowInvModal] = useState(false);
  const [invForm, setInvForm] = useState({ supplier_id: "", po_number: "", invoice_number: "", qty_supplied: 1, rate_per_unit: 0, discount: 0, gst_percent: 18, freight_charges: 0, eway_bill_no: "", transporter_details: "", credit_period_days: 30 });

  // Reports state
  const [reportKey, setReportKey] = useState("supply_performance");
  const [reportData, setReportData] = useState({ columns: [], data: [] });

  const loadSection = useCallback(async () => {
    const headers = authHeaderObj();
    try {
      if (section === "service") {
        const [cRes, sRes, qRes, tRes] = await Promise.all([
          axios.get(`${MGMT_API}/service/configs`, { headers }),
          axios.get(`${MGMT_API}/service/replacement-stocks`, { headers }),
          axios.get(`${MGMT_API}/service/qr-codes`, { headers }),
          axios.get(`${MGMT_API}/service/tickets`, { headers })
        ]);
        setSvcConfigs(cRes.data?.data || []);
        setRepStocks(sRes.data?.data || []);
        setQrCodes(qRes.data?.data || []);
        setSvcTickets(tRes.data?.data || []);
      } else if (section === "approvals") {
        const aRes = await axios.get(`${MGMT_API}/approvals`, { headers });
        setApprovals(aRes.data?.data || []);
      } else if (section === "billing") {
        const iRes = await axios.get(`${MGMT_API}/invoices`, { headers });
        setInvoices(iRes.data?.data || []);
        setInvSummary(iRes.data?.summary || { total_billed: 0, pending_verification: 0, approved_count: 0, payments_released: 0, outstanding_payable: 0 });
      } else if (section === "reports") {
        const rRes = await axios.get(`${MGMT_API}/reports/${reportKey}`, { headers });
        setReportData({ columns: rRes.data?.columns || [], data: rRes.data?.data || [] });
      }
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to load data", "error");
    }
  }, [section, reportKey, notify]);

  useEffect(() => { loadSection(); }, [loadSection]);

  const exportCsv = () => {
    if (!reportData.columns.length) return;
    const header = reportData.columns.join(",");
    const rows = reportData.data.map((row) => reportData.columns.map((c) => `"${String(row[c] ?? "").replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `solarkits_${reportKey}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── SECTION: SERVICE, OEM REPLACEMENT STOCK & QR ────────────────────────────
  if (section === "service") {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "tickets", label: `Service Tickets (${svcTickets.length})`, icon: FaTools },
              { id: "replacement", label: `OEM Replacement Stock (${repStocks.length})`, icon: FaExclamationTriangle },
              { id: "qr", label: `QR Codes (${qrCodes.length})`, icon: FaQrcode },
              { id: "configs", label: `Responsibility Rules (${svcConfigs.length})`, icon: FaCheckCircle }
            ].map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" onClick={() => setSvcSub(id)} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${svcSub === id ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                <Icon /> {label}
              </button>
            ))}
          </div>
          {svcSub === "replacement" && <button onClick={() => setShowStockModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"><FaPlus /> Add Replacement Stock</button>}
          {svcSub === "qr" && <button onClick={() => setShowQrModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"><FaPlus /> Generate Product QR</button>}
          {svcSub === "configs" && <button onClick={() => setShowCfgModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"><FaPlus /> Add Responsibility Rule</button>}
        </div>

        {svcSub === "tickets" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">Ticket #</th><th className="px-4 py-3">Item / Serial</th><th className="px-4 py-3">Owner</th><th className="px-4 py-3">Assigned Partner</th><th className="px-4 py-3">Warranty</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                <tbody>
                  {svcTickets.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No service tickets found.</td></tr> : svcTickets.map((t) => (
                    <tr key={t._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold">{t.ticket_number}{t.qr_code && <div className="text-[10px] text-indigo-600">{t.qr_code}</div>}</td>
                      <td className="px-4 py-3">{t.item_name}{t.serial_number && <div className="text-[10px] text-slate-500">SN: {t.serial_number}</div>}</td>
                      <td className="px-4 py-3 uppercase font-bold text-indigo-700">{t.service_owner_type || "internal"}</td>
                      <td className="px-4 py-3">{t.assigned_supplier_name || "Unassigned"}</td>
                      <td className="px-4 py-3 uppercase">{t.warranty_status || "unknown"}</td>
                      <td className="px-4 py-3 uppercase font-semibold">{t.ticket_status}</td>
                      <td className="px-4 py-3 text-right"><button onClick={() => { setAssignTarget(t); setAssignForm({ supplier_id: t.assigned_supplier_id || "", service_owner_type: t.service_owner_type || "front_end", assigned_engineer_name: t.assigned_engineer_name || "", assigned_engineer_phone: t.assigned_engineer_phone || "" }); }} className="px-3 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer">Route / Assign</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {svcSub === "replacement" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">OEM / Supplier</th><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3">Brand / Model</th><th className="px-4 py-3 text-right">Available</th><th className="px-4 py-3 text-right">Issued</th><th className="px-4 py-3 text-right">Min Level</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                <tbody>
                  {repStocks.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No dedicated OEM replacement stock added yet.</td></tr> : repStocks.map((st) => (
                    <tr key={st._id} className={`border-t ${st.needs_replenishment ? "bg-amber-50/70" : "border-slate-100"}`}>
                      <td className="px-4 py-3 font-bold">{st.supplier?.company_name || st.supplier_id}</td>
                      <td className="px-4 py-3">{st.warehouse?.name || st.warehouse_id}</td>
                      <td className="px-4 py-3">{st.brand_name} {st.model_name} ({st.capacity_kw} kW)</td>
                      <td className="px-4 py-3 text-right font-black">{st.available_stock}</td>
                      <td className="px-4 py-3 text-right">{st.issued_stock}</td>
                      <td className="px-4 py-3 text-right">{st.min_stock_level}</td>
                      <td className="px-4 py-3 text-right"><button onClick={() => setIssueTarget(st)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer">Issue Against Ticket</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {svcSub === "qr" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">QR Code</th><th className="px-4 py-3">Serial #</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">Product</th><th className="px-4 py-3">PO / Invoice</th><th className="px-4 py-3">Warranty End</th></tr></thead>
                <tbody>
                  {qrCodes.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No product QR codes generated yet.</td></tr> : qrCodes.map((q) => (
                    <tr key={q._id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-black text-indigo-700">{q.qr_code}</td>
                      <td className="px-4 py-3 font-semibold">{q.serial_number}</td>
                      <td className="px-4 py-3">{q.supplier?.company_name || "—"}</td>
                      <td className="px-4 py-3">{q.brand_name} {q.model_name} ({q.capacity_kw} kW)</td>
                      <td className="px-4 py-3">{q.po_number || "—"} / {q.invoice_no || "—"}</td>
                      <td className="px-4 py-3">{q.warranty_end_date ? new Date(q.warranty_end_date).toLocaleDateString("en-IN") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {svcSub === "configs" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">Supplier / OEM</th><th className="px-4 py-3">Category / Brand</th><th className="px-4 py-3">Responsibility</th><th className="px-4 py-3">QR Enabled</th><th className="px-4 py-3">Replacement Mandatory</th><th className="px-4 py-3 text-right">SLA TAT</th></tr></thead>
                <tbody>
                  {svcConfigs.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No service responsibility rules configured yet.</td></tr> : svcConfigs.map((c) => (
                    <tr key={c._id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-bold">{c.supplier?.company_name || "All Partners"}</td>
                      <td className="px-4 py-3">{c.product_category} {c.brand_name ? `/ ${c.brand_name}` : ""}</td>
                      <td className="px-4 py-3 uppercase font-bold text-indigo-700">{c.service_responsibility}</td>
                      <td className="px-4 py-3">{c.qr_service_enabled ? "YES" : "NO"}</td>
                      <td className="px-4 py-3">{c.replacement_stock_mandatory ? "YES" : "NO"}</td>
                      <td className="px-4 py-3 text-right font-semibold">{c.resolution_tat_hours}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modals */}
        <Modal open={showCfgModal} onClose={() => setShowCfgModal(false)} title="Add Service Responsibility Rule" subtitle="Map partner/product to Front-End (Supplier), Back-End (OEM), Both, or Internal.">
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/service/configs`, cfgForm, { headers: authHeaderObj() }); notify?.("Service rule saved"); setShowCfgModal(false); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select className="px-3 py-2 border rounded-xl text-xs" value={cfgForm.supplier_id} onChange={(e) => setCfgForm({ ...cfgForm, supplier_id: e.target.value })}><option value="">Select Supplier/OEM</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Category (e.g. Inverter)" value={cfgForm.product_category} onChange={(e) => setCfgForm({ ...cfgForm, product_category: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Brand (optional)" value={cfgForm.brand_name} onChange={(e) => setCfgForm({ ...cfgForm, brand_name: e.target.value })} />
            <select className="px-3 py-2 border rounded-xl text-xs" value={cfgForm.service_responsibility} onChange={(e) => setCfgForm({ ...cfgForm, service_responsibility: e.target.value })}><option value="front_end">Front-End (Supplier)</option><option value="back_end">Back-End (OEM Replacement)</option><option value="both">Both</option><option value="internal">Internal SOLARKITS</option></select>
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="SLA Hours" value={cfgForm.resolution_tat_hours} onChange={(e) => setCfgForm({ ...cfgForm, resolution_tat_hours: Number(e.target.value) })} />
            <div className="flex items-center gap-4 text-xs font-semibold"><label><input type="checkbox" checked={cfgForm.qr_service_enabled} onChange={(e) => setCfgForm({ ...cfgForm, qr_service_enabled: e.target.checked })} /> QR Service</label><label><input type="checkbox" checked={cfgForm.replacement_stock_mandatory} onChange={(e) => setCfgForm({ ...cfgForm, replacement_stock_mandatory: e.target.checked })} /> Repl. Stock Mandatory</label></div>
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"><FaSave className="inline mr-1" /> Save Rule</button></div>
          </form>
        </Modal>

        <Modal open={showStockModal} onClose={() => setShowStockModal(false)} title="Add Dedicated OEM Replacement Stock" subtitle="Kept strictly SEPARATE from regular saleable warehouse inventory.">
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/service/replacement-stocks`, stockForm, { headers: authHeaderObj() }); notify?.("Replacement stock updated"); setShowStockModal(false); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select required className="px-3 py-2 border rounded-xl text-xs" value={stockForm.supplier_id} onChange={(e) => setStockForm({ ...stockForm, supplier_id: e.target.value })}><option value="">Select OEM *</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <select required className="px-3 py-2 border rounded-xl text-xs" value={stockForm.warehouse_id} onChange={(e) => setStockForm({ ...stockForm, warehouse_id: e.target.value })}><option value="">Select Warehouse *</option>{warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}</select>
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Brand *" value={stockForm.brand_name} onChange={(e) => setStockForm({ ...stockForm, brand_name: e.target.value })} />
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Model *" value={stockForm.model_name} onChange={(e) => setStockForm({ ...stockForm, model_name: e.target.value })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Capacity kW" value={stockForm.capacity_kw} onChange={(e) => setStockForm({ ...stockForm, capacity_kw: Number(e.target.value) })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Min Stock Alert Level" value={stockForm.min_stock_level} onChange={(e) => setStockForm({ ...stockForm, min_stock_level: Number(e.target.value) })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Opening Stock" value={stockForm.opening_stock} onChange={(e) => setStockForm({ ...stockForm, opening_stock: Number(e.target.value) })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Received Stock" value={stockForm.received_stock} onChange={(e) => setStockForm({ ...stockForm, received_stock: Number(e.target.value) })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"><FaSave className="inline mr-1" /> Save Stock</button></div>
          </form>
        </Modal>

        <Modal open={Boolean(issueTarget)} onClose={() => setIssueTarget(null)} title="Issue Replacement Unit" subtitle={issueTarget ? `${issueTarget.brand_name} ${issueTarget.model_name} — ${issueTarget.available_stock} available` : ""}>
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/service/replacement-stocks/${issueTarget._id}/issue`, issueForm, { headers: authHeaderObj() }); notify?.("Replacement unit issued & logged"); setIssueTarget(null); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Approved Ticket ID / Number *" value={issueForm.ticket_id} onChange={(e) => setIssueForm({ ...issueForm, ticket_id: e.target.value })} />
            <input type="number" min="1" className="px-3 py-2 border rounded-xl text-xs" placeholder="Qty" value={issueForm.qty} onChange={(e) => setIssueForm({ ...issueForm, qty: Number(e.target.value) })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Old Defective Serial #" value={issueForm.old_serial_number} onChange={(e) => setIssueForm({ ...issueForm, old_serial_number: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="New Replacement Serial #" value={issueForm.replacement_serial_number} onChange={(e) => setIssueForm({ ...issueForm, replacement_serial_number: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"><FaSave className="inline mr-1" /> Issue Against Ticket</button></div>
          </form>
        </Modal>

        <Modal open={showQrModal} onClose={() => setShowQrModal(false)} title="Generate Product QR Code" subtitle="Link unique QR code to inverter serial number, supplier, PO & warranty.">
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/service/qr-codes`, qrForm, { headers: authHeaderObj() }); notify?.("QR code generated"); setShowQrModal(false); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Serial Number *" value={qrForm.serial_number} onChange={(e) => setQrForm({ ...qrForm, serial_number: e.target.value })} />
            <select required className="px-3 py-2 border rounded-xl text-xs" value={qrForm.supplier_id} onChange={(e) => setQrForm({ ...qrForm, supplier_id: e.target.value })}><option value="">Select Supplier *</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Brand *" value={qrForm.brand_name} onChange={(e) => setQrForm({ ...qrForm, brand_name: e.target.value })} />
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Model *" value={qrForm.model_name} onChange={(e) => setQrForm({ ...qrForm, model_name: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="PO Number" value={qrForm.po_number} onChange={(e) => setQrForm({ ...qrForm, po_number: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Invoice Number" value={qrForm.invoice_no} onChange={(e) => setQrForm({ ...qrForm, invoice_no: e.target.value })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Capacity kW" value={qrForm.capacity_kw} onChange={(e) => setQrForm({ ...qrForm, capacity_kw: Number(e.target.value) })} />
            <input type="date" className="px-3 py-2 border rounded-xl text-xs" value={qrForm.warranty_end_date} onChange={(e) => setQrForm({ ...qrForm, warranty_end_date: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"><FaQrcode className="inline mr-1" /> Generate QR</button></div>
          </form>
        </Modal>

        <Modal open={Boolean(assignTarget)} onClose={() => setAssignTarget(null)} title={`Route Ticket ${assignTarget?.ticket_number || ""}`}>
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/service/tickets/${assignTarget._id}/assign`, assignForm, { headers: authHeaderObj() }); notify?.("Ticket assigned to partner"); setAssignTarget(null); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select required className="px-3 py-2 border rounded-xl text-xs" value={assignForm.supplier_id} onChange={(e) => setAssignForm({ ...assignForm, supplier_id: e.target.value })}><option value="">Select Supplier/OEM *</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <select className="px-3 py-2 border rounded-xl text-xs" value={assignForm.service_owner_type} onChange={(e) => setAssignForm({ ...assignForm, service_owner_type: e.target.value })}><option value="front_end">Front-End (Supplier)</option><option value="back_end">Back-End (OEM)</option><option value="both">Both</option></select>
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Engineer Name" value={assignForm.assigned_engineer_name} onChange={(e) => setAssignForm({ ...assignForm, assigned_engineer_name: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Engineer Phone" value={assignForm.assigned_engineer_phone} onChange={(e) => setAssignForm({ ...assignForm, assigned_engineer_phone: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">Assign &amp; Notify</button></div>
          </form>
        </Modal>
      </div>
    );
  }

  // ── SECTION: DIRECTOR COMMERCIAL APPROVALS ─────────────────────────────────
  if (section === "approvals") {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900"><FaClipboardCheck className="text-indigo-600" /> Director Commercial Approval Queue ({approvals.length})</div>
          <button onClick={() => setShowApprovalModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"><FaPlus /> New Proposal</button>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <table className="w-full text-xs text-left">
            <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">Partner</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Title</th><th className="px-4 py-3">Old → New</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
            <tbody>
              {approvals.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No commercial approval proposals yet.</td></tr> : approvals.map((a) => (
                <tr key={a._id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-bold">{a.supplier?.company_name || "—"}</td>
                  <td className="px-4 py-3 uppercase text-indigo-700 font-semibold">{a.action_type?.replace("_", " ")}</td>
                  <td className="px-4 py-3">{a.title}</td>
                  <td className="px-4 py-3 text-slate-600">{String(a.old_value ?? "—")} → {String(a.new_value ?? "—")}</td>
                  <td className="px-4 py-3 uppercase font-bold">{a.status}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {a.status === "pending" && (
                      <>
                        <button onClick={async () => { await axios.patch(`${MGMT_API}/approvals/${a._id}/review`, { status: "approved" }, { headers: authHeaderObj() }); notify?.("Proposal approved"); loadSection(); }} className="px-2.5 py-1 mr-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer">Approve</button>
                        <button onClick={async () => { await axios.patch(`${MGMT_API}/approvals/${a._id}/review`, { status: "rejected", remarks: "Returned by reviewer" }, { headers: authHeaderObj() }); notify?.("Proposal rejected"); loadSection(); }} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer">Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Modal open={showApprovalModal} onClose={() => setShowApprovalModal(false)} title="Create Commercial Approval Proposal">
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/approvals`, approvalForm, { headers: authHeaderObj() }); notify?.("Proposal submitted for Director review"); setShowApprovalModal(false); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select required className="px-3 py-2 border rounded-xl text-xs" value={approvalForm.supplier_id} onChange={(e) => setApprovalForm({ ...approvalForm, supplier_id: e.target.value })}><option value="">Select Supplier *</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <select className="px-3 py-2 border rounded-xl text-xs" value={approvalForm.action_type} onChange={(e) => setApprovalForm({ ...approvalForm, action_type: e.target.value })}><option value="rate">Rate Approval</option><option value="special_pricing">Special Pricing</option><option value="bulk_rate">Bulk Supply Rate</option><option value="discount">Additional Discount</option><option value="credit_period">Credit Period</option><option value="delivery_charge">Delivery Charge</option><option value="replacement_stock">Replacement Stock</option><option value="agreement">Special Agreement</option></select>
            <input required className="sm:col-span-2 px-3 py-2 border rounded-xl text-xs" placeholder="Title *" value={approvalForm.title} onChange={(e) => setApprovalForm({ ...approvalForm, title: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="Old Value" value={approvalForm.old_value} onChange={(e) => setApprovalForm({ ...approvalForm, old_value: e.target.value })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="New Value" value={approvalForm.new_value} onChange={(e) => setApprovalForm({ ...approvalForm, new_value: e.target.value })} />
            <textarea className="sm:col-span-2 px-3 py-2 border rounded-xl text-xs" placeholder="Remarks" value={approvalForm.remarks} onChange={(e) => setApprovalForm({ ...approvalForm, remarks: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">Submit Proposal</button></div>
          </form>
        </Modal>
      </div>
    );
  }

  // ── SECTION: FULL BILLING, INVOICES & SEPARATE PAYMENT RELEASE ─────────────
  if (section === "billing") {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { l: "Total Billed", v: fmtINR(invSummary.total_billed) },
            { l: "Pending Verify", v: invSummary.pending_verification },
            { l: "Approved Invoices", v: invSummary.approved_count },
            { l: "Payments Released", v: fmtINR(invSummary.payments_released) },
            { l: "Outstanding Payable", v: fmtINR(invSummary.outstanding_payable) }
          ].map((k) => (
            <div key={k.l} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs"><p className="text-[10px] font-bold uppercase text-slate-500">{k.l}</p><p className="text-lg font-black text-slate-900 mt-1">{k.v}</p></div>
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900"><FaFileInvoiceDollar className="text-indigo-600" /> Invoices &amp; Separate Payment Release</div>
          <button onClick={() => setShowInvModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"><FaPlus /> Record Invoice</button>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b"><th className="px-4 py-3">Invoice #</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">PO #</th><th className="px-4 py-3 text-right">Qty</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Invoice Status</th><th className="px-4 py-3">Payment Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
              <tbody>
                {invoices.length === 0 ? <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No supplier invoices recorded yet.</td></tr> : invoices.map((inv) => (
                  <tr key={inv._id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-bold">{inv.invoice_number}</td>
                    <td className="px-4 py-3">{inv.supplier?.company_name || "—"}</td>
                    <td className="px-4 py-3">{inv.po_number}</td>
                    <td className="px-4 py-3 text-right">{inv.qty_supplied}</td>
                    <td className="px-4 py-3 text-right font-bold">{fmtINR(inv.total_invoice_value)}</td>
                    <td className="px-4 py-3 uppercase font-bold">{inv.invoice_status}</td>
                    <td className="px-4 py-3 uppercase font-bold text-indigo-700">{inv.payment_status}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {inv.invoice_status !== "approved" && (
                        <button onClick={async () => { await axios.patch(`${MGMT_API}/invoices/${inv._id}/verify`, { invoice_status: "approved", grn_verified_qty: inv.qty_supplied }, { headers: authHeaderObj() }); notify?.("Invoice approved"); loadSection(); }} className="px-2.5 py-1 mr-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer">Approve Inv</button>
                      )}
                      {inv.invoice_status === "approved" && inv.payment_status !== "released" && (
                        <button onClick={async () => { await axios.post(`${MGMT_API}/invoices/${inv._id}/release-payment`, {}, { headers: authHeaderObj() }); notify?.("Payment released"); loadSection(); }} className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold cursor-pointer">Release Pay</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <Modal open={showInvModal} onClose={() => setShowInvModal(false)} title="Record Supplier Invoice">
          <form onSubmit={async (e) => { e.preventDefault(); await axios.post(`${MGMT_API}/invoices`, invForm, { headers: authHeaderObj() }); notify?.("Invoice recorded"); setShowInvModal(false); loadSection(); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select required className="px-3 py-2 border rounded-xl text-xs" value={invForm.supplier_id} onChange={(e) => setInvForm({ ...invForm, supplier_id: e.target.value })}><option value="">Select Supplier *</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}</select>
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="PO Number *" value={invForm.po_number} onChange={(e) => setInvForm({ ...invForm, po_number: e.target.value })} />
            <input required className="px-3 py-2 border rounded-xl text-xs" placeholder="Invoice Number *" value={invForm.invoice_number} onChange={(e) => setInvForm({ ...invForm, invoice_number: e.target.value })} />
            <input required type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Qty Supplied" value={invForm.qty_supplied} onChange={(e) => setInvForm({ ...invForm, qty_supplied: Number(e.target.value) })} />
            <input required type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Rate per Unit (₹)" value={invForm.rate_per_unit} onChange={(e) => setInvForm({ ...invForm, rate_per_unit: Number(e.target.value) })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="GST %" value={invForm.gst_percent} onChange={(e) => setInvForm({ ...invForm, gst_percent: Number(e.target.value) })} />
            <input type="number" className="px-3 py-2 border rounded-xl text-xs" placeholder="Freight Charges (₹)" value={invForm.freight_charges} onChange={(e) => setInvForm({ ...invForm, freight_charges: Number(e.target.value) })} />
            <input className="px-3 py-2 border rounded-xl text-xs" placeholder="E-Way Bill No" value={invForm.eway_bill_no} onChange={(e) => setInvForm({ ...invForm, eway_bill_no: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">Save Invoice</button></div>
          </form>
        </Modal>
      </div>
    );
  }

  // ── SECTION: REPORTS & CSV EXPORT ──────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FaChartBar className="text-indigo-600" />
          <select className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800" value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
            {REPORT_LIST.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </div>
        <button onClick={exportCsv} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"><FaDownload /> Export CSV ({reportData.data.length})</button>
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b">{reportData.columns.map((c) => <th key={c} className="px-4 py-3 whitespace-nowrap">{c.replace(/_/g, " ")}</th>)}</tr></thead>
            <tbody>
              {reportData.data.length === 0 ? <tr><td colSpan={Math.max(1, reportData.columns.length)} className="px-4 py-8 text-center text-slate-400">No live records for this report yet.</td></tr> : reportData.data.map((row, idx) => (
                <tr key={idx} className="border-t border-slate-100 hover:bg-slate-50/70">
                  {reportData.columns.map((c) => <td key={c} className="px-4 py-2.5 whitespace-nowrap">{String(row[c] ?? "—")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
