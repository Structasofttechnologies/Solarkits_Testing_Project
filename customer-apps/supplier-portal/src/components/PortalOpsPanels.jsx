import { useState } from "react";
import axios from "axios";
import {
  Wrench,
  Boxes,
  FileText,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Upload,
  AlertTriangle,
  ExternalLink
} from "lucide-react";

const fmtINR = (v) =>
  v === null || v === undefined
    ? "—"
    : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ServiceTicketsPanel({ tickets = [], portalApi, authHeaders, canManage, notify, onReload }) {
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    assigned_engineer_name: "",
    assigned_engineer_phone: "",
    visit_status: "scheduled",
    ticket_status: "under_review",
    resolution_details: ""
  });
  const [busy, setBusy] = useState(false);

  const openEdit = (t) => {
    setEditing(t);
    setForm({
      assigned_engineer_name: t.assigned_engineer_name || "",
      assigned_engineer_phone: t.assigned_engineer_phone || "",
      visit_status: t.visit_status || "scheduled",
      ticket_status: t.ticket_status || "under_review",
      resolution_details: t.resolution_details || ""
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await axios.patch(`${portalApi}/service-tickets/${editing._id}`, form, { headers: authHeaders() });
      notify(`Ticket ${editing.ticket_number} updated`);
      setEditing(null);
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update ticket", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-[#1e3a8a]" />
          <h2 className="text-sm font-black text-slate-900">Assigned Service Tickets ({tickets.length})</h2>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-bold">
          <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700">Overdue: {tickets.filter((t) => t.is_overdue).length}</span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">Resolved: {tickets.filter((t) => ["resolved", "closed"].includes(t.ticket_status)).length}</span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
              <tr>
                <th className="px-4 py-3">Ticket / QR</th>
                <th className="px-4 py-3">Customer / Location</th>
                <th className="px-4 py-3">Issue</th>
                <th className="px-4 py-3">Engineer</th>
                <th className="px-4 py-3">Visit / Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {tickets.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No service tickets routed to your account yet.</td></tr>
              ) : tickets.map((t) => (
                <tr key={t._id} className={`border-t border-slate-100 ${t.is_overdue ? "bg-rose-50/50" : ""}`}>
                  <td className="px-4 py-3">
                    <p className="font-mono font-bold text-slate-900">{t.ticket_number}</p>
                    {t.qr_code && <p className="text-[10px] text-indigo-700 font-semibold">QR: {t.qr_code}</p>}
                    {t.is_overdue && <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-700"><AlertTriangle className="w-2.5 h-2.5" /> SLA Overdue</span>}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{t.customer_name || t.epc_name || "—"}</p>
                    <p className="text-[10px] text-slate-500">{t.installation_location || t.customer_phone || "—"}</p>
                  </td>
                  <td className="px-4 py-3 max-w-[220px]">
                    <p className="font-bold text-slate-800">{t.problem_category || t.issue_type || "General"}</p>
                    <p className="text-[10px] text-slate-500 truncate">{t.description || t.issue_description || "—"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{t.assigned_engineer_name || "Unassigned"}</p>
                    {t.assigned_engineer_phone && <p className="text-[10px] text-slate-500">{t.assigned_engineer_phone}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700">{t.ticket_status}</span>
                    {t.visit_status && <p className="text-[10px] text-slate-500 mt-0.5">Visit: {t.visit_status}</p>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManage ? (
                      <button type="button" onClick={() => openEdit(t)} className="px-3 py-1 rounded-lg bg-[#1e3a8a] text-white text-[10px] font-bold cursor-pointer">Update</button>
                    ) : (
                      <span className="text-[10px] text-slate-400">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-xl">
            <h3 className="text-sm font-black text-slate-900">Update Ticket: {editing.ticket_number}</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input placeholder="Engineer Name" value={form.assigned_engineer_name} onChange={(e) => setForm({ ...form, assigned_engineer_name: e.target.value })} className="px-3 py-2 border rounded-xl" />
              <input placeholder="Engineer Phone" value={form.assigned_engineer_phone} onChange={(e) => setForm({ ...form, assigned_engineer_phone: e.target.value })} className="px-3 py-2 border rounded-xl" />
              <select value={form.visit_status} onChange={(e) => setForm({ ...form, visit_status: e.target.value })} className="px-3 py-2 border rounded-xl font-semibold">
                <option value="pending">Pending</option>
                <option value="scheduled">Scheduled</option>
                <option value="visited">Visited</option>
                <option value="resolved">Resolved</option>
              </select>
              <select value={form.ticket_status} onChange={(e) => setForm({ ...form, ticket_status: e.target.value })} className="px-3 py-2 border rounded-xl font-semibold">
                <option value="under_review">Under Review</option>
                <option value="replacement_processing">Replacement Processing</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <textarea rows={3} placeholder="Resolution / visit remarks..." value={form.resolution_details} onChange={(e) => setForm({ ...form, resolution_details: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 border rounded-xl font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#1e3a8a] text-white font-bold cursor-pointer disabled:opacity-60">{busy ? "Saving..." : "Save Update"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function ReplacementStockPanel({ stocks = [] }) {
  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Boxes className="w-4 h-4 text-[#1e3a8a]" />
          <div>
            <h2 className="text-sm font-black text-slate-900">Dedicated OEM Replacement Stock</h2>
            <p className="text-[11px] text-slate-500">Tracked separately from regular saleable warehouse inventory.</p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
          Low Stock: {stocks.filter((s) => s.needs_replenishment).length}
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
              <tr>
                <th className="px-4 py-3">Warehouse</th>
                <th className="px-4 py-3">Brand / Model</th>
                <th className="px-4 py-3">Type / kW</th>
                <th className="px-4 py-3 text-right">Opening</th>
                <th className="px-4 py-3 text-right">Received</th>
                <th className="px-4 py-3 text-right">Reserved</th>
                <th className="px-4 py-3 text-right">Issued</th>
                <th className="px-4 py-3 text-right">Available</th>
                <th className="px-4 py-3">Alert</th>
              </tr>
            </thead>
            <tbody>
              {stocks.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No OEM replacement stock records yet.</td></tr>
              ) : stocks.map((s) => (
                <tr key={s._id} className={`border-t border-slate-100 ${s.needs_replenishment ? "bg-amber-50/70" : ""}`}>
                  <td className="px-4 py-3 font-semibold">{s.warehouse?.name || "—"}</td>
                  <td className="px-4 py-3 font-bold text-slate-900">{s.brand_name} — {s.model_name}</td>
                  <td className="px-4 py-3">{s.inverter_type} · {s.capacity_kw} kW</td>
                  <td className="px-4 py-3 text-right">{s.opening_stock ?? 0}</td>
                  <td className="px-4 py-3 text-right">{s.received_stock ?? 0}</td>
                  <td className="px-4 py-3 text-right text-amber-700 font-semibold">{s.reserved_stock ?? 0}</td>
                  <td className="px-4 py-3 text-right">{s.issued_stock ?? 0}</td>
                  <td className="px-4 py-3 text-right font-black text-emerald-700">{s.available_stock ?? 0}</td>
                  <td className="px-4 py-3">
                    {s.needs_replenishment
                      ? <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">Replenish (min {s.min_stock_level})</span>
                      : <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">OK</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function InvoicesBillingPanel({ invoices = [], orders = [], portalApi, rootApi, authHeaders, canManage, notify, onReload }) {
  const [form, setForm] = useState({
    po_number: "",
    invoice_number: "",
    invoice_date: new Date().toISOString().slice(0, 10),
    product_details: "",
    qty_supplied: "",
    rate_per_unit: "",
    discount: "0",
    gst_percent: "18",
    freight_charges: "0",
    eway_bill_no: "",
    transporter_details: ""
  });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const totalBilled = invoices.reduce((s, i) => s + Number(i.total_invoice_value || 0), 0);
  const paidTotal = invoices.filter((i) => i.payment_status === "released").reduce((s, i) => s + Number(i.paid_amount || i.total_invoice_value || 0), 0);
  const pendingAmt = Math.max(0, totalBilled - paidTotal);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ""));
      const matchPo = orders.find((o) => o.po_number === form.po_number);
      if (matchPo?._id) fd.append("po_id", matchPo._id);
      if (matchPo?.warehouse_id) fd.append("warehouse_id", matchPo.warehouse_id);
      if (file) fd.append("document", file);
      await axios.post(`${portalApi}/invoices`, fd, { headers: { ...authHeaders(), "Content-Type": "multipart/form-data" } });
      notify(`Invoice ${form.invoice_number} submitted for Accounts verification`);
      setForm((p) => ({ ...p, invoice_number: "", qty_supplied: "", rate_per_unit: "", eway_bill_no: "", transporter_details: "" }));
      setFile(null);
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to submit invoice", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border rounded-2xl p-4"><p className="text-[10px] font-bold uppercase text-slate-400">Total Billed</p><p className="text-lg font-black text-slate-900 mt-0.5">{fmtINR(totalBilled)}</p></div>
        <div className="bg-white border rounded-2xl p-4"><p className="text-[10px] font-bold uppercase text-slate-400">Payments Released</p><p className="text-lg font-black text-emerald-700 mt-0.5">{fmtINR(paidTotal)}</p></div>
        <div className="bg-white border rounded-2xl p-4"><p className="text-[10px] font-bold uppercase text-slate-400">Outstanding Payable</p><p className="text-lg font-black text-amber-700 mt-0.5">{fmtINR(pendingAmt)}</p></div>
      </div>

      {canManage && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 text-xs shadow-xs">
          <div className="flex items-center gap-2"><FileText className="w-4 h-4 text-[#1e3a8a]" /><h3 className="text-sm font-black text-slate-900">Upload Supplier Invoice</h3></div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input required list="po-list" placeholder="PO Number *" value={form.po_number} onChange={(e) => setForm({ ...form, po_number: e.target.value })} className="px-3 py-2 border rounded-xl font-semibold" />
            <datalist id="po-list">{orders.map((o) => <option key={o._id} value={o.po_number} />)}</datalist>
            <input required placeholder="Invoice Number *" value={form.invoice_number} onChange={(e) => setForm({ ...form, invoice_number: e.target.value })} className="px-3 py-2 border rounded-xl font-semibold" />
            <input type="date" value={form.invoice_date} onChange={(e) => setForm({ ...form, invoice_date: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input required type="number" min="0.01" step="0.01" placeholder="Qty Supplied *" value={form.qty_supplied} onChange={(e) => setForm({ ...form, qty_supplied: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input required type="number" min="0.01" step="0.01" placeholder="Rate per Unit (₹) *" value={form.rate_per_unit} onChange={(e) => setForm({ ...form, rate_per_unit: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input type="number" min="0" step="0.01" placeholder="Discount (₹)" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input type="number" min="0" step="0.1" placeholder="GST %" value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input type="number" min="0" step="0.01" placeholder="Freight Charges (₹)" value={form.freight_charges} onChange={(e) => setForm({ ...form, freight_charges: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <input placeholder="E-Way Bill No." value={form.eway_bill_no} onChange={(e) => setForm({ ...form, eway_bill_no: e.target.value })} className="px-3 py-2 border rounded-xl" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
            <input placeholder="Transporter Details / LR No." value={form.transporter_details} onChange={(e) => setForm({ ...form, transporter_details: e.target.value })} className="px-3 py-2 border rounded-xl" />
            <label className="inline-flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-xl bg-slate-50 cursor-pointer font-semibold text-slate-700">
              <Upload className="w-3.5 h-3.5 text-[#1e3a8a]" />
              <span className="truncate">{file ? file.name : "Attach Invoice PDF (optional, max 20 MB)"}</span>
              <input type="file" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} className="hidden" />
            </label>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white font-bold cursor-pointer disabled:opacity-60">{busy ? "Submitting..." : "Submit Invoice"}</button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
              <tr>
                <th className="px-4 py-3">Invoice / PO</th>
                <th className="px-4 py-3 text-right">Qty × Rate</th>
                <th className="px-4 py-3 text-right">Total Value</th>
                <th className="px-4 py-3">Invoice Status</th>
                <th className="px-4 py-3">Payment Status</th>
                <th className="px-4 py-3 text-right">Doc</th>
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No invoices submitted yet.</td></tr>
              ) : invoices.map((inv) => (
                <tr key={inv._id} className="border-t border-slate-100">
                  <td className="px-4 py-3"><p className="font-mono font-bold text-slate-900">{inv.invoice_number}</p><p className="text-[10px] text-slate-500">PO: {inv.po_number}</p></td>
                  <td className="px-4 py-3 text-right">{inv.qty_supplied} × {fmtINR(inv.rate_per_unit)}</td>
                  <td className="px-4 py-3 text-right font-black">{fmtINR(inv.total_invoice_value)}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${inv.invoice_status === "approved" ? "bg-emerald-100 text-emerald-700" : inv.invoice_status === "returned" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>{inv.invoice_status}</span></td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${inv.payment_status === "released" ? "bg-emerald-100 text-emerald-700" : inv.payment_status === "overdue" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-700"}`}>{inv.payment_status}</span></td>
                  <td className="px-4 py-3 text-right">
                    {inv.document_url ? (
                      <a href={inv.document_url.startsWith("http") ? inv.document_url : `${rootApi}${inv.document_url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-700 font-bold text-[10px] hover:underline">
                        View <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DirectorApprovalsPanel({ approvals = [], portalApi, authHeaders, notify, onReload }) {
  const [target, setTarget] = useState(null);
  const [decision, setDecision] = useState("approved");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!target) return;
    setBusy(true);
    try {
      await axios.patch(`${portalApi}/approvals/${target._id}/review`, { status: decision, remarks: remarks.trim() || null }, { headers: authHeaders() });
      notify(`Proposal ${decision}`);
      setTarget(null);
      setRemarks("");
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save decision", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[#1e3a8a]" />
          <h2 className="text-sm font-black text-slate-900">Director Commercial Approvals ({approvals.length})</h2>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
          Pending: {approvals.filter((a) => a.status === "pending").length}
        </span>
      </div>

      <div className="space-y-2.5">
        {approvals.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-400">No commercial approval proposals pending.</div>
        ) : approvals.map((a) => (
          <div key={a._id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
            <div className="space-y-1 flex-1 min-w-[220px]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold uppercase">{String(a.action_type || "").replace(/_/g, " ")}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${a.status === "approved" ? "bg-emerald-100 text-emerald-700" : a.status === "rejected" ? "bg-rose-100 text-rose-700" : a.status === "returned" ? "bg-orange-100 text-orange-800" : "bg-amber-100 text-amber-800"}`}>{a.status}</span>
              </div>
              <p className="font-black text-slate-900 text-sm">{a.title}</p>
              {a.remarks && <p className="text-slate-600">{a.remarks}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="bg-slate-50 border rounded-lg p-2"><span className="font-bold text-slate-400 uppercase text-[9px]">Old Value</span><pre className="whitespace-pre-wrap font-mono text-[10px] mt-0.5">{a.old_value ? JSON.stringify(a.old_value) : "—"}</pre></div>
                <div className="bg-emerald-50/50 border border-emerald-200 rounded-lg p-2"><span className="font-bold text-emerald-700 uppercase text-[9px]">Proposed Value</span><pre className="whitespace-pre-wrap font-mono text-[10px] mt-0.5">{a.new_value ? JSON.stringify(a.new_value) : "—"}</pre></div>
              </div>
            </div>
            {a.status === "pending" && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={() => { setTarget(a); setDecision("approved"); setRemarks(""); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5" /> Approve</button>
                <button type="button" onClick={() => { setTarget(a); setDecision("returned"); setRemarks(""); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-white font-bold cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /> Return</button>
                <button type="button" onClick={() => { setTarget(a); setDecision("rejected"); setRemarks(""); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"><XCircle className="w-3.5 h-3.5" /> Reject</button>
              </div>
            )}
          </div>
        ))}
      </div>

      {target && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirm} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-xl">
            <h3 className="text-sm font-black text-slate-900 capitalize">{decision} Proposal: {target.title}</h3>
            <textarea required={decision !== "approved"} rows={3} placeholder="Director remarks..." value={remarks} onChange={(e) => setRemarks(e.target.value)} className="w-full px-3 py-2 border rounded-xl" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTarget(null)} className="px-4 py-2 border rounded-xl font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#1e3a8a] text-white font-bold cursor-pointer disabled:opacity-60">{busy ? "Saving..." : "Confirm"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
