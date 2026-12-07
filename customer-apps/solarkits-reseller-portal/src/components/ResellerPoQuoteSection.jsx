import { useEffect, useState } from "react";
import { FiLock, FiRefreshCw, FiSend } from "react-icons/fi";
import api from "../services/api";

export default function ResellerPoQuoteSection() {
  const [epcs, setEpcs] = useState([]);
  const [kits, setKits] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  const [form, setForm] = useState({
    epc_id: "",
    combo_kit_id: "",
    expected_quantity: 100,
    project_name: "",
    tender_reference: "",
    required_delivery_timeline: "",
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [epcRes, kitRes, reqRes] = await Promise.all([
        api.get("/india/v1/reseller/quotes/eligible-epcs").catch(() => ({ data: { data: [] } })),
        api.get("/india/v1/reseller/quotes/eligible-kits").catch(() => ({ data: { data: [] } })),
        api.get("/india/v1/reseller/po-quotes", { params: { limit: 50 } }).catch(() => ({ data: { data: { items: [] } } })),
      ]);
      const epcList = epcRes.data?.data?.epcs || epcRes.data?.data || [];
      const kitList = kitRes.data?.data?.kits || kitRes.data?.data || [];
      setEpcs(Array.isArray(epcList) ? epcList : []);
      setKits(Array.isArray(kitList) ? kitList : []);
      setRequests(reqRes.data?.data?.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.epc_id || !form.combo_kit_id || !form.expected_quantity) {
      setMessage({ type: "error", text: "Please select EPC, Combo Kit, and Quantity." });
      return;
    }
    const selectedEpc = epcs.find((x) => (x._id || x.id) === form.epc_id);
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await api.post("/india/v1/reseller/po-quotes/request", {
        epc_id: form.epc_id,
        combo_kit_id: form.combo_kit_id,
        expected_quantity: Number(form.expected_quantity),
        company_name: selectedEpc?.company_name || selectedEpc?.name || "",
        contact_person: selectedEpc?.name || "",
        mobile: selectedEpc?.whatsapp || selectedEpc?.mobile || "",
        email: selectedEpc?.email || "",
        gstin: selectedEpc?.gstin || "",
        project_name: form.project_name.trim(),
        tender_reference: form.tender_reference.trim() || null,
        required_delivery_timeline: form.required_delivery_timeline.trim() || null,
      });
      setMessage({ type: "success", text: res.data?.message || "PO Quote Request submitted!" });
      setForm({
        epc_id: "",
        combo_kit_id: "",
        expected_quantity: 100,
        project_name: "",
        tender_reference: "",
        required_delivery_timeline: "",
      });
      loadAll();
    } catch (err) {
      setMessage({ type: "error", text: err.response?.data?.message || "Failed to submit PO quote request" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div
          className={`p-3 rounded-xl text-xs font-bold ${
            message.type === "error" ? "bg-red-50 text-red-700 border border-red-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"
          }`}
        >
          {message.text}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FiLock className="text-amber-500" /> Request Bulk PO Quote (Franchisee Channel)
          </h3>
          <button type="button" onClick={loadAll} className="text-xs font-bold text-slate-600 flex items-center gap-1 cursor-pointer">
            <FiRefreshCw className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Onboarded EPC *</label>
            <select
              required
              value={form.epc_id}
              onChange={(e) => setForm({ ...form, epc_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            >
              <option value="">Select EPC...</option>
              {epcs.map((epc) => (
                <option key={epc._id || epc.id} value={epc._id || epc.id}>
                  {epc.company_name || epc.name} ({epc.email || epc.whatsapp || ""})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Combo Kit *</label>
            <select
              required
              value={form.combo_kit_id}
              onChange={(e) => setForm({ ...form, combo_kit_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            >
              <option value="">Select Kit...</option>
              {kits.map((k) => (
                <option key={k._id || k.id} value={k._id || k.id}>
                  {k.kit_name || k.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Expected Quantity *</label>
            <input
              type="number"
              min={1}
              required
              value={form.expected_quantity}
              onChange={(e) => setForm({ ...form, expected_quantity: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Project / Tender Name</label>
            <input
              value={form.project_name}
              onChange={(e) => setForm({ ...form, project_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Tender Reference</label>
            <input
              value={form.tender_reference}
              onChange={(e) => setForm({ ...form, tender_reference: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Delivery Timeline</label>
            <input
              value={form.required_delivery_timeline}
              onChange={(e) => setForm({ ...form, required_delivery_timeline: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <FiSend /> {submitting ? "Submitting..." : "Submit PO Quote Request"}
        </button>
      </form>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-black text-slate-800 dark:text-white">
          Submitted Franchisee PO Quote Requests ({requests.length})
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {requests.length === 0 ? (
            <p className="p-6 text-center text-slate-400">No PO quote requests yet.</p>
          ) : (
            requests.map((r) => (
              <div key={r._id} className="p-4 flex flex-wrap justify-between items-center gap-3">
                <div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{r.request_id}</span>
                  <span className="ml-2 text-slate-600 dark:text-slate-300">{r.company_name || r.epc_id?.name}</span>
                  <div className="text-[11px] text-slate-500">
                    {r.kit_name} • Qty: {r.commercial?.approved_quantity || r.expected_quantity}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                  {r.status?.replace(/_/g, " ")}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
