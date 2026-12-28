import { useState, useMemo } from "react";
import axios from "axios";
import { Save, RefreshCw, Plus, Download, Upload, Warehouse, Layers, CheckCircle2, AlertCircle, X } from "lucide-react";

const fmtINR = (val) =>
  val === null || val === undefined || val === ""
    ? "—"
    : `₹${Number(val).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Lightweight RFC-4180 CSV parser (handles quoted commas & newlines)
function parseCsv(text) {
  const rows = [];
  let cur = "";
  let inQuotes = false;
  let row = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cur += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur); cur = "";
    } else if (ch === "\n") {
      row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur.replace(/\r$/, ""));
    rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || "").trim());
  return rows.slice(1)
    .filter((r) => r.some((cell) => String(cell || "").trim() !== ""))
    .map((r) => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = r[idx] !== undefined ? String(r[idx]).trim() : ""; });
      return obj;
    });
}

export function MyProductsPanel({ myProducts, setMyProducts, productsLoaded, busy, onSave }) {
  const [whFilter, setWhFilter] = useState("all");
  const [kitFilter, setKitFilter] = useState("all");

  const warehouses = myProducts.warehouses || [];
  const kits = myProducts.combo_kits || [];
  const tpls = myProducts.templates || [];
  const subs = myProducts.subtypes || [];
  const prods = myProducts.products || [];
  const skus = myProducts.skus || [];

  const toggleItem = (bucket, id) => {
    setMyProducts((prev) => ({
      ...prev,
      [bucket]: (prev[bucket] || []).map((x) => (String(x._id) === String(id) ? { ...x, is_selected: !x.is_selected } : x))
    }));
  };

  const setAllVisibleSkus = (skuIdSet, checked) => {
    setMyProducts((prev) => ({
      ...prev,
      skus: (prev.skus || []).map((sk) => (skuIdSet.has(String(sk._id)) ? { ...sk, is_selected: checked } : sk))
    }));
  };

  const visibleKits = useMemo(() => (
    whFilter === "all" ? kits : kits.filter((k) => (k.warehouse_ids || []).map(String).includes(whFilter))
  ), [kits, whFilter]);

  const visibleSkus = useMemo(() => skus.filter((sk) => {
    if (whFilter !== "all" && !(sk.warehouse_ids || []).map(String).includes(whFilter)) return false;
    if (kitFilter !== "all" && !(sk.kit_ids || []).map(String).includes(kitFilter)) return false;
    return true;
  }), [skus, whFilter, kitFilter]);

  const visibleProdIds = useMemo(() => new Set(visibleSkus.map((s) => String(s.product_id))), [visibleSkus]);
  const visibleProds = useMemo(() => (
    whFilter === "all" && kitFilter === "all" ? prods : prods.filter((p) => visibleProdIds.has(String(p._id)))
  ), [prods, visibleProdIds, whFilter, kitFilter]);

  const selKitCount = kits.filter((x) => x.is_selected).length;
  const selProdCount = prods.filter((x) => x.is_selected).length;
  const selSkuCount = skus.filter((x) => x.is_selected).length;

  return (
    <div className="space-y-4">
      {/* Header + Save */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-slate-900">Admin-Assigned Kits, Products &amp; Exact SKUs</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select the exact Combo Kits, Models &amp; SKU codes you supply. Only checked SKUs appear in your rate template CSV.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-[#1e3a8a] text-[11px] font-bold">
              {selKitCount} Kits · {selProdCount} Products · {selSkuCount} SKUs
            </span>
            <button onClick={onSave} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Save className="w-3.5 h-3.5" /> Save Selection
            </button>
          </div>
        </div>

        {/* Hierarchy Filter Badges */}
        {(warehouses.length > 0 || (myProducts.industry_types || []).length > 0 || (myProducts.project_categories || []).length > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-[11px]">
            {warehouses.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Warehouse className="w-3.5 h-3.5 text-slate-400" />
                <select value={whFilter} onChange={(e) => { setWhFilter(e.target.value); setKitFilter("all"); }} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold">
                  <option value="all">All Assigned Warehouses ({warehouses.length})</option>
                  {warehouses.map((w) => <option key={w.warehouse_id} value={String(w.warehouse_id)}>{w.name}</option>)}
                </select>
              </div>
            )}
            {(myProducts.industry_types || []).map((i) => (
              <span key={i._id} className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">{i.name}</span>
            ))}
            {(myProducts.project_categories || []).map((c) => (
              <span key={c._id} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">{c.name}</span>
            ))}
          </div>
        )}

        {/* Active Combo Kits Pills */}
        {visibleKits.length > 0 && (
          <div className="space-y-1.5 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-black uppercase tracking-wider text-amber-800 flex items-center gap-1">
                <Layers className="w-3 h-3" /> Assigned Combo Kits ({visibleKits.length})
              </p>
              {kitFilter !== "all" && (
                <button type="button" onClick={() => setKitFilter("all")} className="text-[10px] font-bold text-[#1e3a8a] hover:underline cursor-pointer">Show All Kits</button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {visibleKits.map((k) => {
                const isFilt = kitFilter === String(k._id);
                return (
                  <div key={k._id} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold ${k.is_selected ? "bg-amber-50 border-amber-400 text-amber-900" : "bg-slate-50 border-slate-200 text-slate-700"}`}>
                    <input type="checkbox" className="w-3.5 h-3.5 accent-amber-600 cursor-pointer" checked={Boolean(k.is_selected)} onChange={() => toggleItem("combo_kits", k._id)} />
                    <button type="button" onClick={() => setKitFilter(isFilt ? "all" : String(k._id))} className={`cursor-pointer ${isFilt ? "underline text-[#1e3a8a]" : ""}`}>
                      {k.name}{k.capacity ? ` (${k.capacity} kW)` : ""}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Nested Tree: Template -> Sub-Type -> Product -> Exact SKUs */}
      {!productsLoaded && busy ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-12 text-center text-xs font-semibold text-[#1e3a8a] flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" /> Loading assigned hierarchy &amp; SKUs...
        </div>
      ) : tpls.length === 0 && visibleProds.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-10 text-center text-xs text-slate-400">
          No kits or products assigned yet by SOLARKITS Admin.
        </div>
      ) : (
        <div className="space-y-4">
          {tpls.map((tpl) => {
            const tplSubs = subs.filter((s) => String(s.template_id) === String(tpl._id));
            const tplProds = visibleProds.filter((p) => String(p.template_id) === String(tpl._id));
            const tplSkus = visibleSkus.filter((sk) => String(sk.template_id) === String(tpl._id));
            if (tplProds.length === 0 && tplSkus.length === 0 && (whFilter !== "all" || kitFilter !== "all")) return null;
            const tplSkuSet = new Set(tplSkus.map((s) => String(s._id)));
            const tplProdsNoSub = tplProds.filter((p) => !tplSubs.some((s) => String(s._id) === String(p.subtype_id)));

            return (
              <div key={tpl._id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b ${tpl.is_selected ? "bg-sky-50" : "bg-slate-50"}`}>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-[#1e3a8a]" checked={Boolean(tpl.is_selected)} onChange={() => toggleItem("templates", tpl._id)} />
                    <span className="text-sm font-black text-slate-900">{tpl.name}</span>
                  </label>
                  <div className="flex items-center gap-2 text-[10px] font-bold">
                    <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">{tplProds.length} Models · {tplSkus.length} SKUs</span>
                    {tplSkus.length > 0 && (
                      <>
                        <button type="button" onClick={() => setAllVisibleSkus(tplSkuSet, true)} className="text-[#1e3a8a] hover:underline cursor-pointer">Select All SKUs</button>
                        <button type="button" onClick={() => setAllVisibleSkus(tplSkuSet, false)} className="text-slate-500 hover:underline cursor-pointer">Clear</button>
                      </>
                    )}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {tplSubs.map((st) => {
                    const stProds = tplProds.filter((p) => String(p.subtype_id) === String(st._id));
                    if (stProds.length === 0 && (whFilter !== "all" || kitFilter !== "all")) return null;
                    return (
                      <div key={st._id} className="border border-slate-200 rounded-xl overflow-hidden">
                        <label className={`flex items-center justify-between px-3.5 py-2 border-b cursor-pointer ${st.is_selected ? "bg-indigo-50" : "bg-slate-50/70"}`}>
                          <div className="flex items-center gap-2">
                            <input type="checkbox" className="w-3.5 h-3.5 accent-indigo-600" checked={Boolean(st.is_selected)} onChange={() => toggleItem("subtypes", st._id)} />
                            <span className="text-xs font-extrabold text-indigo-800">{st.name}</span>
                          </div>
                          <span className="text-[10px] font-bold text-slate-500">{stProds.length} model(s)</span>
                        </label>
                        {stProds.length > 0 && (
                          <div className="p-3 space-y-2.5 bg-white">
                            {stProds.map((p) => {
                              const pSkus = tplSkus.filter((sk) => String(sk.product_id) === String(p._id));
                              return (
                                <div key={p._id} className={`rounded-xl border p-3 space-y-2 ${p.is_selected ? "bg-emerald-50/40 border-emerald-300" : "bg-slate-50/40 border-slate-200"}`}>
                                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                                    <span className="flex items-center gap-2">
                                      <input type="checkbox" className="w-3.5 h-3.5 accent-emerald-600" checked={Boolean(p.is_selected)} onChange={() => toggleItem("products", p._id)} />
                                      <span className="text-xs font-bold text-slate-900">{p.name}</span>
                                    </span>
                                    <span className="text-[10px] font-bold text-slate-500">{pSkus.length} SKU(s)</span>
                                  </label>
                                  {pSkus.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 pl-6">
                                      {pSkus.map((sk) => (
                                        <label
                                          key={sk._id}
                                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition ${
                                            sk.is_selected ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
                                          }`}
                                        >
                                          <input type="checkbox" className="hidden" checked={Boolean(sk.is_selected)} onChange={() => toggleItem("skus", sk._id)} />
                                          <span className="font-mono">{sk.sku_code}</span>
                                          {sk.kit_names?.length > 0 && (
                                            <span className={`font-normal ${sk.is_selected ? "text-amber-300" : "text-amber-700"}`}>· {sk.kit_names[0]}</span>
                                          )}
                                        </label>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {tplProdsNoSub.map((p) => {
                    const pSkus = tplSkus.filter((sk) => String(sk.product_id) === String(p._id));
                    return (
                      <div key={p._id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" className="w-3.5 h-3.5 accent-emerald-600" checked={Boolean(p.is_selected)} onChange={() => toggleItem("products", p._id)} />
                          <span className="text-xs font-bold text-slate-900">{p.name}</span>
                        </label>
                        {pSkus.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pl-6">
                            {pSkus.map((sk) => (
                              <label key={sk._id} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${sk.is_selected ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"}`}>
                                <input type="checkbox" className="hidden" checked={Boolean(sk.is_selected)} onChange={() => toggleItem("skus", sk._id)} />
                                <span className="font-mono">{sk.sku_code}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RatesPanel({ myProducts, profile, rates, portalApi, authHeaders, notify, onReload }) {
  const warehouses = profile?.assigned_warehouses || [];
  const allKits = myProducts.combo_kits || [];
  const allSkus = myProducts.skus || [];

  const [form, setForm] = useState({
    warehouse_id: "",
    combo_kit_id: "",
    template_id: "",
    sku_id: "",
    rate_mode: "fixed",
    asking_rate: "",
    supply_capacity: "",
    moq: "",
    gst_percent: "18",
    freight_charge: "0",
    other_charges: "0",
    valid_from: "",
    valid_to: "",
    delivery_conditions: ""
  });
  const [slabs, setSlabs] = useState([{ min_qty: "1", max_qty: "50", asking_rate: "" }]);
  const [submitting, setSubmitting] = useState(false);
  const [replyCard, setReplyCard] = useState(null);
  const [replyMsg, setReplyMsg] = useState("");
  const [replyRate, setReplyRate] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);

  // Bulk CSV state
  const [downloading, setDownloading] = useState(false);
  const [csvPreview, setCsvPreview] = useState(null);
  const [importing, setImporting] = useState(false);

  const availKits = useMemo(() => (
    form.warehouse_id ? allKits.filter((k) => (k.warehouse_ids || []).map(String).includes(form.warehouse_id)) : allKits
  ), [allKits, form.warehouse_id]);

  const availSkus = useMemo(() => allSkus.filter((sk) => {
    if (form.warehouse_id && !(sk.warehouse_ids || []).map(String).includes(form.warehouse_id)) return false;
    if (form.combo_kit_id && !(sk.kit_ids || []).map(String).includes(form.combo_kit_id)) return false;
    if (form.template_id && String(sk.template_id) !== form.template_id) return false;
    return true;
  }), [allSkus, form.warehouse_id, form.combo_kit_id, form.template_id]);

  const availTemplates = useMemo(() => {
    const map = new Map();
    allSkus.forEach((sk) => {
      if (form.combo_kit_id && !(sk.kit_ids || []).map(String).includes(form.combo_kit_id)) return;
      if (sk.template_id && sk.template_name) map.set(String(sk.template_id), sk.template_name);
    });
    return [...map.entries()].map(([_id, name]) => ({ _id, name }));
  }, [allSkus, form.combo_kit_id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const sk = allSkus.find((x) => String(x._id) === String(form.sku_id));
    const kit = allKits.find((x) => String(x._id) === String(form.combo_kit_id));
    if (!form.warehouse_id || !sk) {
      notify("Please select a Warehouse and an exact SKU.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const cleanSlabs = form.rate_mode === "quantity_slab"
        ? slabs.filter((s) => Number(s.min_qty) >= 1 && Number(s.asking_rate) > 0).map((s) => ({
            min_qty: Number(s.min_qty),
            max_qty: s.max_qty === "" ? null : Number(s.max_qty),
            asking_rate: Number(s.asking_rate)
          }))
        : [];
      await axios.post(`${portalApi}/rates`, {
        warehouse_id: form.warehouse_id,
        combo_kit_id: form.combo_kit_id || sk.kit_ids?.[0] || null,
        kit_name: kit?.name || sk.kit_names?.[0] || null,
        template_id: sk.template_id,
        subtype_id: sk.subtype_id,
        product_id: sk.product_id,
        sku_id: sk._id,
        sku_code: sk.sku_code,
        project_type: kit?.name || sk.kit_names?.[0] || "Standard",
        product_type: sk.template_name || "Product",
        product_name: sk.product_name || sk.sku_code,
        rate_mode: form.rate_mode,
        quantity_slabs: cleanSlabs,
        asking_rate: Number(form.asking_rate),
        supply_capacity: Number(form.supply_capacity || 0),
        moq: Number(form.moq || 0),
        gst_percent: form.gst_percent === "" ? null : Number(form.gst_percent),
        freight_charge: Number(form.freight_charge || 0),
        other_charges: Number(form.other_charges || 0),
        valid_from: form.valid_from || null,
        valid_to: form.valid_to || null,
        delivery_conditions: form.delivery_conditions || null
      }, { headers: authHeaders() });
      notify(`Rate submitted for SKU ${sk.sku_code}`);
      setForm((p) => ({ ...p, sku_id: "", asking_rate: "" }));
      setSlabs([{ min_qty: "1", max_qty: "50", asking_rate: "" }]);
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to submit rate", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadCsv = async () => {
    setDownloading(true);
    try {
      const res = await axios.get(`${portalApi}/rates/sku-template-csv`, {
        headers: authHeaders(),
        responseType: "blob"
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8;" }));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "solarkits_sku_rate_template.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      notify("SKU Rate CSV template downloaded!");
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to download CSV template", "error");
    } finally {
      setDownloading(false);
    }
  };

  const handleCsvFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.length === 0) {
        notify("CSV file is empty or invalid.", "error");
        return;
      }
      const whSet = new Set(warehouses.map((w) => String(w.warehouse_id)));
      const skuSet = new Set(allSkus.map((s) => String(s._id)));
      const skuCodeSet = new Set(allSkus.map((s) => String(s.sku_code || "").toUpperCase()));
      const preview = parsed.map((row, idx) => {
        const rateNum = Number(row.asking_rate);
        const whOk = row.warehouse_id && whSet.has(String(row.warehouse_id));
        const skuOk = (row.sku_id && skuSet.has(String(row.sku_id))) || (row.sku_code && skuCodeSet.has(String(row.sku_code).toUpperCase()));
        const rateOk = row.asking_rate !== "" && Number.isFinite(rateNum) && rateNum > 0;
        const errs = [];
        if (!whOk) errs.push("Invalid/unassigned warehouse");
        if (!skuOk) errs.push("SKU not assigned");
        if (!rateOk) errs.push("Missing/invalid rate");
        return { ...row, _rowNum: idx + 2, _valid: errs.length === 0, _err: errs.join(", ") };
      });
      setCsvPreview({ fileName: file.name, rows: preview });
    } catch {
      notify("Failed to read CSV file.", "error");
    }
  };

  const handleConfirmImport = async () => {
    const validRows = (csvPreview?.rows || []).filter((r) => r._valid);
    if (validRows.length === 0) {
      notify("No valid rows found to import.", "error");
      return;
    }
    setImporting(true);
    try {
      const res = await axios.post(`${portalApi}/rates/bulk-import`, { rows: validRows }, { headers: authHeaders() });
      const { imported = 0, updated = 0, errors = [] } = res.data || {};
      notify(`Imported ${imported} new, updated ${updated} SKU rate(s)${errors.length ? ` (${errors.length} skipped)` : ""}.`);
      setCsvPreview(null);
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Bulk CSV import failed", "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Bulk CSV Bar */}
      <div className="bg-gradient-to-r from-[#1e3a8a] via-[#172f66] to-[#0f172a] text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <h3 className="text-sm font-black">Bulk SKU-Wise Rate Upload (CSV)</h3>
          <p className="text-[11px] text-sky-100 mt-0.5">Download your pre-filled SKU template, enter your rates, and upload back to update all SKUs at once.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleDownloadCsv} disabled={downloading} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-bold cursor-pointer">
            <Download className="w-3.5 h-3.5" /> {downloading ? "Generating..." : "Download SKU Template CSV"}
          </button>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Import Rates CSV
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
          </label>
        </div>
      </div>

      {/* CSV Preview Modal */}
      {csvPreview && (
        <div className="bg-white border-2 border-indigo-200 rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-black text-slate-900">CSV Preview: {csvPreview.fileName}</p>
              <p className="text-[11px] text-slate-500">
                Valid: <strong className="text-emerald-700">{csvPreview.rows.filter((r) => r._valid).length}</strong> ·
                Errors: <strong className="text-rose-700">{csvPreview.rows.filter((r) => !r._valid).length}</strong>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setCsvPreview(null)} className="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer inline-flex items-center gap-1"><X className="w-3 h-3" /> Cancel</button>
              <button type="button" disabled={importing} onClick={handleConfirmImport} className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60">
                {importing ? "Importing..." : `Confirm Import (${csvPreview.rows.filter((r) => r._valid).length})`}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-56 border border-slate-200 rounded-xl">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-50 sticky top-0 text-[10px] uppercase text-slate-500">
                <tr><th className="p-2">Row</th><th className="p-2">SKU Code</th><th className="p-2">Warehouse</th><th className="p-2 text-right">Rate (₹)</th><th className="p-2">Status</th></tr>
              </thead>
              <tbody>
                {csvPreview.rows.map((r) => (
                  <tr key={r._rowNum} className={`border-t ${r._valid ? "" : "bg-rose-50/70"}`}>
                    <td className="p-2">{r._rowNum}</td>
                    <td className="p-2 font-mono font-bold">{r.sku_code || r.sku_id}</td>
                    <td className="p-2">{r.warehouse_name || r.warehouse_id}</td>
                    <td className="p-2 text-right font-bold">{r.asking_rate}</td>
                    <td className="p-2">
                      {r._valid ? <span className="text-emerald-700 font-bold inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Ready</span>
                        : <span className="text-rose-700 font-bold inline-flex items-center gap-1"><AlertCircle className="w-3 h-3" /> {r._err}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cascading Single SKU Rate Form */}
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xs">
        <h2 className="text-sm font-black text-slate-900">Submit Individual SKU Rate &amp; Capacity</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <select required value={form.warehouse_id} onChange={(e) => setForm({ ...form, warehouse_id: e.target.value, combo_kit_id: "", sku_id: "" })} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold">
            <option value="">1. Select Warehouse *</option>
            {warehouses.map((w) => <option key={w.warehouse_id} value={String(w.warehouse_id)}>{w.name}</option>)}
          </select>
          <select value={form.combo_kit_id} onChange={(e) => setForm({ ...form, combo_kit_id: e.target.value, template_id: "", sku_id: "" })} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold">
            <option value="">2. Filter by Kit (Optional)</option>
            {availKits.map((k) => <option key={k._id} value={String(k._id)}>{k.name}</option>)}
          </select>
          <select value={form.template_id} onChange={(e) => setForm({ ...form, template_id: e.target.value, sku_id: "" })} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold">
            <option value="">3. Filter by Template (Optional)</option>
            {availTemplates.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
          </select>
          <select required value={form.sku_id} onChange={(e) => setForm({ ...form, sku_id: e.target.value })} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold">
            <option value="">4. Select Exact SKU *</option>
            {availSkus.map((sk) => <option key={sk._id} value={String(sk._id)}>{sk.sku_code} — {sk.product_name || ""}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Rate Mode</label>
            <select value={form.rate_mode} onChange={(e) => setForm({ ...form, rate_mode: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold">
              <option value="fixed">Fixed Unit Rate</option>
              <option value="quantity_slab">Quantity Slab</option>
              <option value="order_time">Order-Time OEM Rate</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Unit Rate (₹) *</label>
            <input required type="number" step="0.01" min="0.01" value={form.asking_rate} onChange={(e) => setForm({ ...form, asking_rate: e.target.value })} placeholder="e.g. 10000" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Supply Capacity (units)</label>
            <input type="number" min="0" value={form.supply_capacity} onChange={(e) => setForm({ ...form, supply_capacity: e.target.value })} placeholder="e.g. 4000" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">MOQ (Min. Order Qty)</label>
            <input type="number" min="0" value={form.moq} onChange={(e) => setForm({ ...form, moq: e.target.value })} placeholder="e.g. 200" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">GST %</label>
            <input type="number" step="0.1" min="0" max="100" value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Freight (₹)</label>
            <input type="number" step="0.01" min="0" value={form.freight_charge} onChange={(e) => setForm({ ...form, freight_charge: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Valid From</label>
            <input type="date" value={form.valid_from} onChange={(e) => setForm({ ...form, valid_from: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Valid To</label>
            <input type="date" value={form.valid_to} onChange={(e) => setForm({ ...form, valid_to: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Delivery Conditions</label>
            <input value={form.delivery_conditions} onChange={(e) => setForm({ ...form, delivery_conditions: e.target.value })} placeholder="Ex-works / FOR WH" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl" />
          </div>
        </div>
        {form.rate_mode === "quantity_slab" && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold text-slate-700">Quantity Slab Pricing (e.g. 1–50, 51–100, 101+)</p>
              <button type="button" onClick={() => setSlabs((p) => [...p, { min_qty: "", max_qty: "", asking_rate: "" }])} className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10px] cursor-pointer">+ Add Slab</button>
            </div>
            {slabs.map((s, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input type="number" min="1" placeholder="Min Qty" value={s.min_qty} onChange={(e) => setSlabs((p) => p.map((x, i) => (i === idx ? { ...x, min_qty: e.target.value } : x)))} className="col-span-3 px-2.5 py-1.5 bg-white border rounded-lg" />
                <input type="number" min="1" placeholder="Max (blank=above)" value={s.max_qty} onChange={(e) => setSlabs((p) => p.map((x, i) => (i === idx ? { ...x, max_qty: e.target.value } : x)))} className="col-span-4 px-2.5 py-1.5 bg-white border rounded-lg" />
                <input type="number" step="0.01" min="0.01" placeholder="Rate (₹)" value={s.asking_rate} onChange={(e) => setSlabs((p) => p.map((x, i) => (i === idx ? { ...x, asking_rate: e.target.value } : x)))} className="col-span-4 px-2.5 py-1.5 bg-white border rounded-lg font-semibold" />
                <button type="button" onClick={() => setSlabs((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : p))} className="col-span-1 text-rose-600 font-bold cursor-pointer">×</button>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-slate-500">
            {allSkus.length === 0 ? "Tip: Ask Admin to assign Kits & SKUs first in Onboarding." : `${availSkus.length} assigned SKU(s) available for current filter.`}
          </p>
          <button type="submit" disabled={submitting || allSkus.length === 0} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-xs font-bold cursor-pointer disabled:opacity-50">
            <Plus className="w-3.5 h-3.5" /> {submitting ? "Submitting..." : "Submit SKU Rate"}
          </button>
        </div>
      </form>

      {/* Submitted Rates Table — NO Admin Benchmark / Margin Fields */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
                <th className="px-4 py-3">Warehouse</th>
                <th className="px-4 py-3">Kit / Product</th>
                <th className="px-4 py-3">SKU Code</th>
                <th className="px-4 py-3 text-right">Capacity</th>
                <th className="px-4 py-3 text-right">Submitted Rate</th>
                <th className="px-4 py-3 text-right">Agreed Rate</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Remarks / Reply</th>
              </tr>
            </thead>
            <tbody>
              {rates.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No SKU rates submitted yet.</td></tr>
              ) : rates.map((r) => (
                <tr key={r._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-700">{r.warehouse_name || "—"}</td>
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">{r.product_name || r.product_type}</p>
                    <p className="text-[10px] text-slate-500">
                      {r.kit_name || r.project_type}
                      {r.rate_mode === "quantity_slab" && Array.isArray(r.quantity_slabs) && r.quantity_slabs.length > 0 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">{r.quantity_slabs.length} slabs</span>
                      )}
                      {r.rate_mode === "order_time" && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-bold">Order-Time</span>}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-slate-800">{r.sku_code || "—"}</td>
                  <td className="px-4 py-3 text-right">{r.supply_capacity || r.capacity_kw || "—"}</td>
                  <td className="px-4 py-3 text-right font-semibold">{fmtINR(r.asking_rate)}</td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-700">{fmtINR(r.agreed_rate)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      r.approval_status === "approved" ? "bg-emerald-100 text-emerald-700"
                        : r.approval_status === "rejected" ? "bg-rose-100 text-rose-700"
                        : r.approval_status === "returned" ? "bg-orange-100 text-orange-800"
                        : "bg-amber-100 text-amber-800"
                    }`}>{r.approval_status}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => { setReplyCard(r); setReplyMsg(""); setReplyRate(""); }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-indigo-700 text-[10px] font-bold cursor-pointer"
                    >
                      {r.approval_status === "returned" ? "Revise / Reply" : "History / Reply"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Supplier Rate Negotiation / History Modal (Sanitized — NO Benchmark/Margin) */}
      {replyCard && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">Rate History &amp; Reply</h3>
                <p className="text-[11px] text-slate-500">{replyCard.sku_code || replyCard.product_name} · {replyCard.warehouse_name}</p>
              </div>
              <button type="button" onClick={() => setReplyCard(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {Array.isArray(replyCard.quantity_slabs) && replyCard.quantity_slabs.length > 0 && (
              <div className="bg-slate-50 border rounded-xl p-2.5 text-[11px]">
                <p className="font-bold text-slate-700 mb-1">Quantity Slabs</p>
                {replyCard.quantity_slabs.map((s, idx) => (
                  <p key={idx}>{s.min_qty} – {s.max_qty ?? "above"} units: <strong>{fmtINR(s.asking_rate)}</strong>{s.agreed_rate ? ` (Agreed: ${fmtINR(s.agreed_rate)})` : ""}</p>
                ))}
              </div>
            )}
            <div className="max-h-44 overflow-y-auto space-y-2 border rounded-xl p-3 bg-slate-50 text-[11px]">
              {(replyCard.negotiation_notes || []).length === 0 && (replyCard.approval_history || []).length === 0 ? (
                <p className="text-slate-400">No messages or remarks yet.</p>
              ) : (
                <>
                  {(replyCard.approval_history || []).map((h, i) => (
                    <div key={`h-${i}`} className="bg-white border border-slate-200 rounded-lg p-2">
                      <span className="font-bold uppercase text-[10px] text-indigo-700">{h.action}</span> · {h.actor_name || h.actor_type}
                      {h.new_rate ? ` · ₹${Number(h.new_rate).toLocaleString("en-IN")}` : ""}
                      {h.remarks && <p className="text-slate-600 mt-0.5">{h.remarks}</p>}
                    </div>
                  ))}
                  {(replyCard.negotiation_notes || []).map((n, i) => (
                    <div key={`n-${i}`} className={`border rounded-lg p-2 ${n.sender_role === "supplier" ? "bg-indigo-50 border-indigo-200" : "bg-amber-50 border-amber-200"}`}>
                      <span className="font-bold text-[10px] uppercase">{n.sender_role}</span> · {n.sender_name || ""}
                      {n.proposed_rate ? ` · Counter: ₹${Number(n.proposed_rate).toLocaleString("en-IN")}` : ""}
                      <p className="text-slate-700 mt-0.5">{n.message}</p>
                    </div>
                  ))}
                </>
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!replyMsg.trim()) return;
                setReplyBusy(true);
                try {
                  await axios.post(`${portalApi}/rates/${replyCard._id}/negotiate`, {
                    message: replyMsg.trim(),
                    proposed_rate: replyRate === "" ? null : Number(replyRate)
                  }, { headers: authHeaders() });
                  notify("Reply sent to SOLARKITS Admin");
                  setReplyCard(null);
                  onReload?.();
                } catch (err) {
                  notify(err?.response?.data?.message || "Failed to send reply", "error");
                } finally {
                  setReplyBusy(false);
                }
              }}
              className="space-y-2.5 text-xs"
            >
              <input type="number" step="0.01" min="0.01" placeholder="Revised Unit Rate ₹ (Optional)" value={replyRate} onChange={(e) => setReplyRate(e.target.value)} className="w-full px-3 py-2 border rounded-xl" />
              <textarea required rows={2} placeholder="Message / remarks for Admin..." value={replyMsg} onChange={(e) => setReplyMsg(e.target.value)} className="w-full px-3 py-2 border rounded-xl" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReplyCard(null)} className="px-4 py-2 border rounded-xl font-bold cursor-pointer">Close</button>
                <button type="submit" disabled={replyBusy} className="px-4 py-2 rounded-xl bg-[#1e3a8a] text-white font-bold cursor-pointer disabled:opacity-60">{replyBusy ? "Sending..." : "Send Reply"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
