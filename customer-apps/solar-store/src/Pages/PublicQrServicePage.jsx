import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import axios from "axios";

const RAW_API = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/+$/, "");
const ROOT_API = RAW_API.replace(/\/api\/?$/, "");
const SUPPLIER_API = (import.meta.env.VITE_SUPPLIER_API_URL || `${ROOT_API}/supplier-api`).replace(/\/+$/, "");

export default function PublicQrServicePage() {
  const { qrCode } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [product, setProduct] = useState(null);
  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "",
    installation_location: "",
    problem_category: "product",
    priority: "medium",
    issue_description: ""
  });
  const [submitting, setSubmitting] = useState(false);
  const [createdTicket, setCreatedTicket] = useState(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const res = await axios.get(`${SUPPLIER_API}/public/qr/${encodeURIComponent(qrCode || "")}`);
        if (active) setProduct(res.data?.data || null);
      } catch (err) {
        if (active) setError(err?.response?.data?.message || "Invalid or unregistered QR code.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [qrCode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await axios.post(`${SUPPLIER_API}/public/qr/${encodeURIComponent(qrCode || "")}/ticket`, form);
      setCreatedTicket(res.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to submit service ticket. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-white to-blue-50 py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-[#0b1f3a] text-white rounded-2xl p-5 shadow-md border-b-4 border-amber-400">
          <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">SOLARKITS • QR Product &amp; Service</p>
          <h1 className="text-xl font-black mt-1">Inverter Support Portal</h1>
          <p className="text-xs text-slate-300 mt-0.5">QR Code: <span className="font-mono font-bold text-white">{qrCode}</span></p>
        </div>

        {loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            Fetching product &amp; warranty details...
          </div>
        )}

        {!loading && error && !product && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-5 text-sm font-semibold space-y-3">
            <p>{error}</p>
            <Link to="/" className="inline-block px-4 py-2 rounded-xl bg-[#0b1f3a] text-white text-xs font-bold">Back to Store</Link>
          </div>
        )}

        {!loading && product && (
          <>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-black text-slate-900">{product.brand_name} {product.model_name}</h2>
                  <p className="text-xs text-slate-500">{product.inverter_type} • {product.capacity_kw} kW</p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                  product.warranty_status === "in_warranty" ? "bg-emerald-100 text-emerald-700"
                    : product.warranty_status === "out_of_warranty" ? "bg-rose-100 text-rose-700"
                    : "bg-slate-100 text-slate-600"
                }`}>
                  {product.warranty_status === "in_warranty" ? "In Warranty" : product.warranty_status === "out_of_warranty" ? "Out of Warranty" : "Warranty N/A"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs pt-2 border-t border-slate-100">
                <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Serial Number</span><span className="font-mono font-bold text-slate-800">{product.serial_number}</span></div>
                <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Service Partner</span><span className="font-bold text-slate-800">{product.supplier_name || "SOLARKITS Support"}</span></div>
                <div><span className="text-slate-400 block text-[10px] uppercase font-bold">PO / Invoice</span><span className="font-semibold text-slate-700">{product.po_number || "—"} {product.invoice_no ? `/ ${product.invoice_no}` : ""}</span></div>
                <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Warranty Till</span><span className="font-semibold text-slate-700">{product.warranty_end_date ? new Date(product.warranty_end_date).toLocaleDateString("en-IN") : "—"}</span></div>
              </div>
            </div>

            {createdTicket ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-emerald-900 space-y-2 shadow-xs">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Service Ticket Registered</p>
                <p className="text-lg font-black font-mono">{createdTicket.ticket_number}</p>
                <p className="text-xs">Assigned to <strong>{createdTicket.assigned_supplier_name || "SOLARKITS Service Team"}</strong>. Our engineer will contact you shortly.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3 text-xs">
                <h3 className="text-sm font-black text-slate-900">Raise Service Ticket</h3>
                {error && <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input required placeholder="Your Name / EPC *" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                  <input required placeholder="Mobile Number *" value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                </div>
                <input placeholder="Installation Site / City / State" value={form.installation_location} onChange={(e) => setForm({ ...form, installation_location: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
                <div className="grid grid-cols-2 gap-2.5">
                  <select value={form.problem_category} onChange={(e) => setForm({ ...form, problem_category: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl font-semibold">
                    <option value="product">Inverter Fault / Issue</option>
                    <option value="replacement">Replacement Request</option>
                    <option value="service">Routine Service</option>
                  </select>
                  <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl font-semibold">
                    <option value="low">Low Priority</option>
                    <option value="medium">Medium Priority</option>
                    <option value="high">High Priority</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <textarea required rows={3} placeholder="Describe the problem in detail *" value={form.issue_description} onChange={(e) => setForm({ ...form, issue_description: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
                <button type="submit" disabled={submitting} className="w-full py-2.5 rounded-xl bg-[#0b1f3a] hover:bg-[#163761] text-white font-bold text-sm cursor-pointer disabled:opacity-60">
                  {submitting ? "Submitting Ticket..." : "Submit Service Ticket"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
