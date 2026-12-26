import { useEffect, useState } from "react";
import { FiLock, FiRefreshCw, FiSend } from "react-icons/fi";
import api from "../services/api";

export default function ResellerPoQuoteSection() {
  const [epcs, setEpcs] = useState([]);
  const [kits, setKits] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [epcGstSnapshot, setEpcGstSnapshot] = useState(null);
  const [warehousePincodes, setWarehousePincodes] = useState([]);
  const [hasStrictPins, setHasStrictPins] = useState(false);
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
    warehouse_id: "",
    state_id: "",
    state_name: "",
    district_name: "",
    pincode: "",
    address: "",
    site_type: "project_site",
    contact_person: "",
    contact_phone: "",
    map_link: "",
    delivery_instructions: "",
    supporting_doc_url: "",
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [epcRes, kitRes, whRes, reqRes] = await Promise.all([
        api.get("/india/v1/reseller/quotes/eligible-epcs").catch(() => ({ data: { data: [] } })),
        api.get("/india/v1/reseller/quotes/eligible-kits").catch(() => ({ data: { data: [] } })),
        api.get("/india/v1/reseller/delivery-eligibility/warehouses", { params: { order_type: "po" } }).catch(() => ({ data: { data: {} } })),
        api.get("/india/v1/reseller/po-quotes", { params: { limit: 50 } }).catch(() => ({ data: { data: { items: [] } } })),
      ]);
      const epcList = epcRes.data?.data?.epcs || epcRes.data?.data || [];
      const kitList = kitRes.data?.data?.kits || kitRes.data?.data || [];
      setEpcs(Array.isArray(epcList) ? epcList : []);
      setKits(Array.isArray(kitList) ? kitList : []);
      setWarehouses(Array.isArray(whRes.data?.data?.warehouses) ? whRes.data.data.warehouses : []);
      setRequests(reqRes.data?.data?.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!form.epc_id) {
      setEpcGstSnapshot(null);
      return;
    }
    api
      .get("/india/v1/reseller/delivery-eligibility/warehouses", { params: { order_type: "po", epc_id: form.epc_id } })
      .then((res) => setEpcGstSnapshot(res.data?.data?.epc_gst_snapshot || null))
      .catch(() => setEpcGstSnapshot(null));
  }, [form.epc_id]);

  useEffect(() => {
    if (!form.warehouse_id) {
      setWarehousePincodes([]);
      setHasStrictPins(false);
      return;
    }
    api
      .get("/india/v1/reseller/delivery-eligibility/pincodes", { params: { warehouse_id: form.warehouse_id, order_type: "po" } })
      .then((res) => {
        const d = res.data?.data || {};
        setWarehousePincodes(Array.isArray(d.pincodes) ? d.pincodes : []);
        setHasStrictPins(Boolean(d.has_strict_pincodes));
      })
      .catch(() => {
        setWarehousePincodes([]);
        setHasStrictPins(false);
      });
  }, [form.warehouse_id]);

  const selectedWh = warehouses.find((w) => String(w._id || w.id) === String(form.warehouse_id)) || null;
  const targetStateName = form.state_name || selectedWh?.state_name || "";
  const targetStateId = form.state_id || selectedWh?.state_id || "";
  const isCrossState = Boolean(
    targetStateName &&
      epcGstSnapshot &&
      ((epcGstSnapshot.registered_states?.length > 0 &&
        !epcGstSnapshot.registered_states.some(
          (s) =>
            (targetStateId && s.state_id && String(s.state_id) === String(targetStateId)) ||
            (s.state_name && s.state_name.trim().toLowerCase() === targetStateName.trim().toLowerCase())
        )) ||
        (!epcGstSnapshot.registered_states?.length &&
          epcGstSnapshot.primary_state_name &&
          epcGstSnapshot.primary_state_name.trim().toLowerCase() !== targetStateName.trim().toLowerCase()))
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.epc_id || !form.combo_kit_id || !form.expected_quantity) {
      setMessage({ type: "error", text: "Please select EPC, Combo Kit, and Quantity." });
      return;
    }
    if (warehouses.length > 0 && !form.warehouse_id) {
      setMessage({ type: "error", text: "Please select target Delivery Warehouse for this PO quote." });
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
        contact_person: form.contact_person.trim() || selectedEpc?.name || "",
        mobile: form.contact_phone.trim() || selectedEpc?.whatsapp || selectedEpc?.mobile || "",
        email: selectedEpc?.email || "",
        gstin: selectedEpc?.gstin || "",
        project_name: form.project_name.trim(),
        tender_reference: form.tender_reference.trim() || null,
        required_delivery_timeline: form.required_delivery_timeline.trim() || null,
        warehouse_id: form.warehouse_id || null,
        delivery_location: {
          warehouse_id: form.warehouse_id || null,
          warehouse_name: selectedWh?.warehouse_name || null,
          warehouse_code: selectedWh?.warehouse_code || null,
          state_id: targetStateId || null,
          state_name: targetStateName || null,
          district_name: form.district_name.trim() || null,
          pincode: form.pincode.trim() || null,
          address: form.address.trim() || null,
          site_type: form.site_type || "project_site",
          contact_person: form.contact_person.trim() || selectedEpc?.name || "",
          contact_phone: form.contact_phone.trim() || selectedEpc?.whatsapp || selectedEpc?.mobile || "",
          map_link: form.map_link.trim() || null,
          delivery_instructions: form.delivery_instructions.trim() || null,
          supporting_doc_url: form.supporting_doc_url.trim() || null,
        },
        project_location: {
          state_id: targetStateId || null,
          state_name: targetStateName || null,
          district_name: form.district_name.trim() || null,
          pincode: form.pincode.trim() || null,
        },
      });
      setMessage({ type: "success", text: res.data?.message || "PO Quote Request submitted!" });
      setForm({
        epc_id: "",
        combo_kit_id: "",
        expected_quantity: 100,
        project_name: "",
        tender_reference: "",
        required_delivery_timeline: "",
        warehouse_id: "",
        state_id: "",
        state_name: "",
        district_name: "",
        pincode: "",
        address: "",
        site_type: "project_site",
        contact_person: "",
        contact_phone: "",
        map_link: "",
        delivery_instructions: "",
        supporting_doc_url: "",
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FiLock className="text-amber-500" /> Request Bulk PO Quote (Franchisee Channel)
          </h3>
          <div className="flex items-center gap-2">
            {epcGstSnapshot?.primary_state_name && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                EPC GST State: {epcGstSnapshot.primary_state_name}
              </span>
            )}
            {isCrossState && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                CROSS-STATE DELIVERY
              </span>
            )}
            <button type="button" onClick={loadAll} className="text-xs font-bold text-slate-600 flex items-center gap-1 cursor-pointer">
              <FiRefreshCw className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Onboarded EPC *</label>
            <select
              required
              value={form.epc_id}
              onChange={(e) => {
                const epc = epcs.find((x) => (x._id || x.id) === e.target.value);
                setForm({
                  ...form,
                  epc_id: e.target.value,
                  contact_person: epc?.name || "",
                  contact_phone: epc?.whatsapp || epc?.mobile || "",
                });
              }}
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

        {/* Plan B v2: Quote-Time Target Delivery Warehouse & Cross-State Location */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
          <div className="font-black text-slate-800 dark:text-white flex items-center gap-1.5">
            <FiLock className="text-amber-600" /> Target Delivery Warehouse & Site Details (Locked on PO Initiation)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Target Delivery Warehouse {warehouses.length > 0 ? "*" : ""}
              </label>
              <select
                required={warehouses.length > 0}
                value={form.warehouse_id}
                onChange={(e) => {
                  const wh = warehouses.find((w) => String(w._id || w.id) === e.target.value);
                  setForm({
                    ...form,
                    warehouse_id: e.target.value,
                    state_id: wh?.state_id || "",
                    state_name: wh?.state_name || "",
                    pincode: "",
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Select delivery warehouse...</option>
                {warehouses.map((w) => (
                  <option key={w._id || w.id} value={w._id || w.id}>
                    {w.warehouse_name || w.warehouse_code} ({w.warehouse_code}){w.state_name ? ` — ${w.state_name}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Target Delivery State</label>
              <input
                value={form.state_name}
                onChange={(e) => setForm({ ...form, state_name: e.target.value })}
                placeholder="e.g. Uttar Pradesh / Gujarat"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">District / City</label>
              <input
                value={form.district_name}
                onChange={(e) => setForm({ ...form, district_name: e.target.value })}
                placeholder="e.g. Lucknow"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Delivery PIN Code {hasStrictPins ? "(Warehouse Scoped)" : ""}
              </label>
              {hasStrictPins ? (
                <select
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Select warehouse serviceable PIN...</option>
                  {warehousePincodes.map((p) => (
                    <option key={p.pincode} value={p.pincode}>
                      {p.pincode}{p.district_name ? ` (${p.district_name})` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                  placeholder="6-digit PIN code"
                  maxLength={6}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              )}
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Site Type</label>
              <select
                value={form.site_type}
                onChange={(e) => setForm({ ...form, site_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="project_site">Project Site</option>
                <option value="epc_warehouse">EPC Warehouse</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Site Contact Phone</label>
              <input
                value={form.contact_phone}
                onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                placeholder="10-digit phone"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Full Site Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Plot / Industrial Estate / Landmark"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Google Map Link (Optional)</label>
              <input
                value={form.map_link}
                onChange={(e) => setForm({ ...form, map_link: e.target.value })}
                placeholder="https://maps.google.com/..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Delivery Instructions (Optional)</label>
              <input
                value={form.delivery_instructions}
                onChange={(e) => setForm({ ...form, delivery_instructions: e.target.value })}
                placeholder="Unloading / site timings..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Supporting Doc URL (Optional)</label>
              <input
                value={form.supporting_doc_url}
                onChange={(e) => setForm({ ...form, supporting_doc_url: e.target.value })}
                placeholder="PO / Site doc URL"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{r.request_id}</span>
                    <span className="text-slate-600 dark:text-slate-300">{r.company_name || r.epc_id?.name}</span>
                    {r.is_cross_state_delivery && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                        CROSS-STATE
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {r.kit_name} • Qty: {r.commercial?.approved_quantity || r.expected_quantity}
                    {r.delivery_location?.warehouse_name ? ` • WH: ${r.delivery_location.warehouse_name} (${r.delivery_location.state_name || ""})` : ""}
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
