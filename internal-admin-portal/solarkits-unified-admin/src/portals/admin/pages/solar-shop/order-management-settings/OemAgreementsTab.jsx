import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaFileContract,
  FaFilePdf,
  FaUpload,
  FaPaperPlane,
  FaCheckCircle,
  FaTimes,
  FaSyncAlt,
  FaEdit,
  FaSearch,
  FaPlus,
  FaTrash,
  FaEye,
  FaAward
} from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";

const RAW_API = import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api";
export const ROOT_API = RAW_API.replace(/\/admin-api\/?$/, "");
export const MGMT_API = `${ROOT_API}/supplier-api/admin/mgmt`;

export const OEM_STATUS_META = {
  not_oem: { label: "Not OEM", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  agreement_pending: { label: "Agreement Pending", cls: "bg-amber-50 text-amber-800 border-amber-300" },
  sent_to_supplier: { label: "Agreement Sent", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  signed_pending_approval: { label: "Signed — View & Approve", cls: "bg-blue-100 text-blue-900 border-blue-300" },
  confirmed_oem: { label: "Confirmed OEM Partner", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  rejected: { label: "Rejected", cls: "bg-rose-100 text-rose-700 border-rose-200" }
};

export const AGR_STATUS_META = {
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  sent_to_supplier: { label: "Awaiting Signature", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  signed_by_supplier: { label: "Signed — View & Approve", cls: "bg-blue-100 text-blue-900 border-blue-300" },
  revision_requested: { label: "Revision Requested", cls: "bg-amber-100 text-amber-800 border-amber-300" },
  approved: { label: "Approved — OEM Active", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  rejected: { label: "Rejected", cls: "bg-rose-100 text-rose-700 border-rose-200" }
};

const getDraftDocs = (agr) => {
  if (!agr) return [];
  if (Array.isArray(agr.draft_documents) && agr.draft_documents.length > 0) return agr.draft_documents;
  if (agr.draft_pdf_url) return [{ title: agr.title || "Agreement PDF", file_url: agr.draft_pdf_url, filename: agr.draft_pdf_filename || "agreement.pdf" }];
  return [];
};

const getSignedDocs = (agr) => {
  if (!agr) return [];
  if (Array.isArray(agr.signed_documents) && agr.signed_documents.length > 0) return agr.signed_documents;
  if (agr.signed_pdf_url) return [{ title: agr.signed_pdf_filename || "Signed Agreement PDF", file_url: agr.signed_pdf_url, filename: agr.signed_pdf_filename || "signed.pdf" }];
  return [];
};

export function OemAgreementModal({ open, onClose, supplier, existingAgreement = null, catalog = {}, notify, onSaved }) {
  const [title, setTitle] = useState("");
  const [requestedType, setRequestedType] = useState("oem_partner");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [termsSummary, setTermsSummary] = useState("");
  const [commercialNotes, setCommercialNotes] = useState("");
  const [selectedSkuIds, setSelectedSkuIds] = useState([]);
  // Multi-PDF support: existing docs kept + newly added { id, title, file } items
  const [keptDocs, setKeptDocs] = useState([]);
  const [newPdfItems, setNewPdfItems] = useState([]);
  const [saving, setSaving] = useState(false);

  const skuLookup = new Map((catalog.skus || []).map((s) => [String(s._id), s]));
  const prodLookup = new Map((catalog.products || []).map((p) => [String(p._id), p]));

  useEffect(() => {
    if (!open || !supplier) return;
    if (existingAgreement) {
      setTitle(existingAgreement.title || `OEM Partner Agreement — ${supplier.company_name}`);
      setRequestedType(existingAgreement.requested_partner_type || "oem_partner");
      setValidFrom(existingAgreement.valid_from ? String(existingAgreement.valid_from).slice(0, 10) : "");
      setValidTo(existingAgreement.valid_to ? String(existingAgreement.valid_to).slice(0, 10) : "");
      setTermsSummary(existingAgreement.terms_summary || "");
      setCommercialNotes(existingAgreement.commercial_notes || "");
      setSelectedSkuIds((existingAgreement.sku_items || []).map((i) => String(i.sku_id)).filter(Boolean));
      setKeptDocs(getDraftDocs(existingAgreement));
    } else {
      setTitle(`OEM Partner Agreement — ${supplier.company_name}`);
      setRequestedType(supplier.requested_partner_type === "both" || supplier.partner_type === "both" ? "both" : "oem_partner");
      setValidFrom(new Date().toISOString().slice(0, 10));
      const nextYear = new Date();
      nextYear.setFullYear(nextYear.getFullYear() + 1);
      setValidTo(nextYear.toISOString().slice(0, 10));
      setTermsSummary("");
      setCommercialNotes("");
      setSelectedSkuIds((supplier.assigned_sku_ids || []).map(String));
      setKeptDocs([]);
    }
    setNewPdfItems([]);
  }, [open, supplier, existingAgreement]);

  if (!open || !supplier) return null;

  const candidateSkuIds = Array.from(new Set([
    ...((supplier.assigned_sku_ids || []).map(String)),
    ...((existingAgreement?.sku_items || []).map((i) => String(i.sku_id)).filter(Boolean))
  ]));

  const toggleSku = (id) => {
    setSelectedSkuIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAddFiles = (fileList) => {
    const picked = Array.from(fileList || []).filter((f) => f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name)));
    if (picked.length === 0) return;
    const additions = picked.map((file, i) => ({
      id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
      title: file.name.replace(/\.pdf$/i, ""),
      file
    }));
    setNewPdfItems((prev) => [...prev, ...additions]);
  };

  const handleSubmit = async (sendNow) => {
    if (!title.trim()) {
      notify?.("Agreement title is required.", "error");
      return;
    }
    const totalDocs = keptDocs.length + newPdfItems.length;
    if (sendNow && totalDocs === 0) {
      notify?.("Please upload at least one Agreement PDF before sending to the supplier.", "error");
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("supplier_id", supplier._id);
      fd.append("title", title.trim());
      fd.append("requested_partner_type", requestedType);
      fd.append("valid_from", validFrom || "");
      fd.append("valid_to", validTo || "");
      fd.append("terms_summary", termsSummary.trim());
      fd.append("commercial_notes", commercialNotes.trim());
      fd.append("send_now", String(Boolean(sendNow)));
      fd.append("warehouse_ids", JSON.stringify((supplier.assigned_warehouses || []).map((w) => String(w.warehouse_id))));
      fd.append("industry_type_ids", JSON.stringify((supplier.industry_type_ids || []).map(String)));
      fd.append("combo_kit_ids", JSON.stringify((supplier.assigned_combo_kit_ids || []).map(String)));
      fd.append("template_ids", JSON.stringify((supplier.assigned_template_ids || []).map(String)));
      fd.append("subtype_ids", JSON.stringify((supplier.assigned_subtype_ids || []).map(String)));
      fd.append("product_ids", JSON.stringify((supplier.assigned_product_ids || []).map(String)));

      const skuItems = selectedSkuIds.map((sid) => {
        const ex = (existingAgreement?.sku_items || []).find((x) => String(x.sku_id) === sid);
        const sk = skuLookup.get(sid);
        const pr = sk ? prodLookup.get(String(sk.product_id)) : null;
        return {
          sku_id: sid,
          sku_code: sk?.sku_code || ex?.sku_code || "",
          product_name: pr?.name || ex?.product_name || "",
          kit_name: ex?.kit_name || ""
        };
      });
      fd.append("sku_items", JSON.stringify(skuItems));
      fd.append("keep_draft_documents", JSON.stringify(keptDocs));
      fd.append("draft_doc_titles", JSON.stringify(newPdfItems.map((it) => it.title.trim() || it.file.name)));
      newPdfItems.forEach((it) => fd.append("agreement_pdfs", it.file));

      if (existingAgreement?._id) {
        await axios.put(`${MGMT_API}/oem-agreements/${existingAgreement._id}`, fd, { headers: authHeaderObj() });
      } else {
        await axios.post(`${MGMT_API}/oem-agreements`, fd, { headers: authHeaderObj() });
      }

      notify?.(sendNow ? `${totalDocs} Agreement PDF(s) sent to supplier for signature!` : "OEM Agreement draft saved.");
      onSaved?.();
      onClose?.();
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to save OEM agreement", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-gradient-to-r from-[#1e3a8a] to-[#0f172a] text-white">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <FaFileContract className="text-amber-400" />
              {existingAgreement ? `Manage OEM Agreement (${existingAgreement.agreement_number})` : `Make OEM Partner — ${supplier.company_name}`}
            </h2>
            <p className="text-xs text-slate-200 mt-0.5">
              Upload one or multiple Agreement PDFs (Master Agreement, SLA, Addendum, Price Schedule). Supplier signs &amp; uploads back; approve once to grant the OEM Badge.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-200 hover:text-white hover:bg-white/10 cursor-pointer"><FaTimes /></button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold text-slate-600">Agreement Title *</label>
              <input
                className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl font-semibold focus:border-[#1e3a8a] outline-none"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Bilateral OEM Partner Supply Agreement 2026"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600">Target Partner Type *</label>
              <select
                className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
                value={requestedType}
                onChange={(e) => setRequestedType(e.target.value)}
              >
                <option value="oem_partner">OEM Partner (SOLARKITS Brand — Bulk PO + Loose)</option>
                <option value="both">Both (OEM + Own Brand Supplier)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold text-slate-600">Valid From</label>
                <input type="date" className="w-full mt-1 px-2.5 py-2 border border-slate-200 rounded-xl" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Valid To</label>
                <input type="date" className="w-full mt-1 px-2.5 py-2 border border-slate-200 rounded-xl" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold text-slate-600">Key Terms Summary</label>
              <textarea rows={2} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl" value={termsSummary} onChange={(e) => setTermsSummary(e.target.value)} placeholder="Warranty SLA, dispatch timelines, quality clauses..." />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600">Commercial Notes / Remarks</label>
              <textarea rows={2} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl" value={commercialNotes} onChange={(e) => setCommercialNotes(e.target.value)} placeholder="MOQ commitments, pricing review cycle..." />
            </div>
          </div>

          {/* Covered Products / SKUs */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                Covered Products &amp; SKUs ({selectedSkuIds.length} / {candidateSkuIds.length})
              </span>
              {candidateSkuIds.length > 0 && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => setSelectedSkuIds(candidateSkuIds)} className="text-[10px] font-bold text-[#1e3a8a] hover:underline cursor-pointer">Select All</button>
                  <button type="button" onClick={() => setSelectedSkuIds([])} className="text-[10px] font-bold text-slate-500 hover:underline cursor-pointer">Clear</button>
                </div>
              )}
            </div>
            {candidateSkuIds.length === 0 ? (
              <p className="text-[11px] text-amber-700 font-medium">No SKUs assigned yet — you can still upload agreement PDFs.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                {candidateSkuIds.map((sid) => {
                  const sk = skuLookup.get(sid);
                  const ex = (existingAgreement?.sku_items || []).find((x) => String(x.sku_id) === sid);
                  const pr = sk ? prodLookup.get(String(sk.product_id)) : null;
                  const checked = selectedSkuIds.includes(sid);
                  return (
                    <label
                      key={sid}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                        checked ? "bg-[#1e3a8a] text-white border-[#1e3a8a]" : "bg-white text-slate-700 border-slate-200"
                      }`}
                    >
                      <input type="checkbox" className="hidden" checked={checked} onChange={() => toggleSku(sid)} />
                      <span className="font-mono">{sk?.sku_code || ex?.sku_code || sid.slice(-6)}</span>
                      {(pr?.name || ex?.product_name) && (
                        <span className={`font-normal ${checked ? "text-blue-100" : "text-slate-400"}`}>· {pr?.name || ex?.product_name}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Multi-PDF Agreement Documents Section */}
          <div className="border-2 border-dashed border-[#1e3a8a]/30 bg-slate-50 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-black text-[#1e3a8a] flex items-center gap-2">
                  <FaUpload /> Agreement PDF Documents ({keptDocs.length + newPdfItems.length} attached)
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">Select multiple PDFs at once or click again to keep adding more (max 15 PDFs, 20 MB each).</p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-black cursor-pointer shadow-xs">
                <FaPlus /> Add PDF Document(s)
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  onChange={(e) => { handleAddFiles(e.target.files); e.target.value = ""; }}
                  className="hidden"
                />
              </label>
            </div>

            {keptDocs.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-slate-500">Already Uploaded PDFs</p>
                {keptDocs.map((d, idx) => (
                  <div key={`${d.file_url}-${idx}`} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white border border-slate-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <FaFilePdf className="text-rose-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">{d.title || d.filename}</p>
                        <p className="text-[10px] text-slate-400 truncate">{d.filename}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a href={`${ROOT_API}${d.file_url}`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-[#1e3a8a] hover:underline">View</a>
                      <button type="button" onClick={() => setKeptDocs((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-500 hover:text-rose-700 cursor-pointer"><FaTrash /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {newPdfItems.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-emerald-700">New PDFs Ready to Upload</p>
                {newPdfItems.map((it) => (
                  <div key={it.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-lg bg-white border border-emerald-200">
                    <FaFilePdf className="text-emerald-600 shrink-0" />
                    <input
                      value={it.title}
                      onChange={(e) => setNewPdfItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, title: e.target.value } : x)))}
                      placeholder="Document label (e.g. Warranty Addendum)"
                      className="flex-1 min-w-[160px] px-2.5 py-1 border border-slate-200 rounded-lg text-[11px] font-bold"
                    />
                    <span className="text-[10px] text-slate-400 shrink-0">{(it.file.size / 1024).toFixed(0)} KB</span>
                    <button type="button" onClick={() => setNewPdfItems((prev) => prev.filter((x) => x.id !== it.id))} className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"><FaTrash /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSubmit(false)}
            className="px-4 py-2 rounded-xl border border-[#1e3a8a]/30 bg-white hover:bg-slate-100 text-[#1e3a8a] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {saving ? <FaSyncAlt className="animate-spin" /> : <FaPaperPlane />}
            {saving ? "Uploading..." : `Save & Send (${keptDocs.length + newPdfItems.length} PDF)`}
          </button>
        </div>
      </div>
    </div>
  );
}

// Reusable Admin View & Single-Click Approve Modal (grants Confirmed OEM Badge immediately)
export function OemReviewModal({ agreement, onClose, notify, onApproved }) {
  const [approving, setApproving] = useState(false);

  if (!agreement) return null;
  const adminDocs = getDraftDocs(agreement);
  const signedDocs = getSignedDocs(agreement);

  const handleApprove = async () => {
    setApproving(true);
    try {
      const res = await axios.patch(
        `${MGMT_API}/oem-agreements/${agreement._id}/review`,
        { action: "approve", remarks: "Reviewed signed documents and granted Confirmed OEM Partner badge." },
        { headers: authHeaderObj() }
      );
      notify?.(res.data?.message || "Approved! Confirmed OEM Partner badge granted.");
      onApproved?.();
      onClose?.();
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to approve agreement", "error");
    } finally {
      setApproving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b bg-gradient-to-r from-[#1e3a8a] to-[#0f172a] text-white flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <FaAward className="text-amber-400" /> View Signed Submission &amp; Approve OEM
            </h3>
            <p className="text-xs text-slate-200 mt-0.5">
              {agreement.agreement_number} · {agreement.supplier?.company_name || "Supplier"}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-200 hover:text-white cursor-pointer"><FaTimes /></button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Supplier & Signer Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 rounded-xl p-4 border border-slate-200">
            <div><p className="text-[10px] font-bold uppercase text-slate-400">Company / Brand</p><p className="font-bold text-slate-900">{agreement.supplier?.company_name || "—"} {agreement.supplier?.brand_name ? `(${agreement.supplier.brand_name})` : ""}</p></div>
            <div><p className="text-[10px] font-bold uppercase text-slate-400">GSTIN</p><p className="font-mono font-bold text-slate-900">{agreement.supplier?.gst_number || "—"}</p></div>
            <div><p className="text-[10px] font-bold uppercase text-slate-400">Signed By</p><p className="font-bold text-slate-900">{agreement.supplier_signer_name || "—"} {agreement.supplier_signer_designation ? `(${agreement.supplier_signer_designation})` : ""}</p></div>
            <div><p className="text-[10px] font-bold uppercase text-slate-400">Signed Date &amp; Target Role</p><p className="font-bold text-slate-900">{agreement.signed_at ? new Date(agreement.signed_at).toLocaleString("en-IN") : "—"} · {(agreement.requested_partner_type || "oem_partner").replace("_", " ").toUpperCase()}</p></div>
            {agreement.supplier_remarks && (
              <div className="sm:col-span-2"><p className="text-[10px] font-bold uppercase text-slate-400">Supplier Remarks</p><p className="text-slate-700 mt-0.5">{agreement.supplier_remarks}</p></div>
            )}
            <div className="sm:col-span-2 flex items-center gap-1.5 text-emerald-700 font-bold">
              <FaCheckCircle /> Supplier confirmed acceptance of all terms &amp; covered products/SKUs.
            </div>
          </div>

          {/* Supplier Signed PDFs */}
          <div className="space-y-2">
            <p className="text-[11px] font-black uppercase tracking-wider text-emerald-800">Supplier Signed PDF Document(s) ({signedDocs.length})</p>
            {signedDocs.length === 0 ? (
              <p className="text-slate-400">No signed PDF attached.</p>
            ) : signedDocs.map((d, idx) => (
              <a
                key={`${d.file_url}-${idx}`}
                href={`${ROOT_API}${d.file_url}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between p-3 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold transition"
              >
                <span className="flex items-center gap-2 truncate"><FaFilePdf className="text-emerald-600 text-base shrink-0" /> {d.title || d.filename}</span>
                <span className="inline-flex items-center gap-1 text-[11px] shrink-0"><FaEye /> View PDF</span>
              </a>
            ))}
          </div>

          {/* Admin Original PDFs */}
          {adminDocs.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-600">Sent Admin Agreement PDF(s) ({adminDocs.length})</p>
              {adminDocs.map((d, idx) => (
                <a
                  key={`${d.file_url}-${idx}`}
                  href={`${ROOT_API}${d.file_url}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold transition"
                >
                  <span className="flex items-center gap-2 truncate"><FaFilePdf className="text-rose-600 shrink-0" /> {d.title || d.filename}</span>
                  <span className="text-[11px] text-[#1e3a8a] font-bold shrink-0">Open</span>
                </a>
              ))}
            </div>
          )}

          {/* Covered SKUs */}
          {(agreement.sku_items || []).length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-600">Covered SKUs ({agreement.sku_items.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {agreement.sku_items.map((it, i) => (
                  <span key={`${it.sku_id || i}`} className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-700">
                    {it.sku_code || "SKU"}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t bg-slate-50 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer">
            Close
          </button>
          {agreement.status !== "approved" && (
            <button
              type="button"
              disabled={approving}
              onClick={handleApprove}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {approving ? <FaSyncAlt className="animate-spin" /> : <FaAward />}
              {approving ? "Approving..." : "Approve & Grant OEM Badge"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OemAgreementsTab({ suppliers = [], catalog = {}, notify, onCountChange }) {
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [pickSupplierId, setPickSupplierId] = useState("");
  const [modalSupplier, setModalSupplier] = useState(null);
  const [modalAgreement, setModalAgreement] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${MGMT_API}/oem-agreements`, {
        headers: authHeaderObj(),
        params: { status: statusFilter, search }
      });
      setRows(res.data?.data || []);
      const s = res.data?.summary || {};
      setSummary(s);
      onCountChange?.((s.signed_by_supplier || 0));
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to load OEM agreements", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, notify, onCountChange]);

  useEffect(() => { load(); }, [load]);

  const handleSendDraft = async (agr) => {
    try {
      await axios.post(`${MGMT_API}/oem-agreements/${agr._id}/send`, {}, { headers: authHeaderObj() });
      notify?.(`Agreement ${agr.agreement_number} sent to supplier!`);
      await load();
    } catch (err) {
      notify?.(err?.response?.data?.message || "Failed to send agreement", "error");
    }
  };

  const openForEdit = (agr) => {
    setModalSupplier(agr.supplier || { _id: agr.supplier_id, company_name: "Supplier", assigned_sku_ids: [] });
    setModalAgreement(agr);
    setShowCreateModal(true);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { k: "all", l: "Total Agreements", v: summary.total || 0, cls: "text-slate-900" },
          { k: "draft", l: "Drafts", v: summary.draft || 0, cls: "text-slate-600" },
          { k: "sent_to_supplier", l: "Awaiting Sign", v: summary.sent_to_supplier || 0, cls: "text-sky-700" },
          { k: "signed_by_supplier", l: "Ready to Approve", v: summary.signed_by_supplier || 0, cls: "text-[#1e3a8a]" },
          { k: "approved", l: "Approved OEM", v: summary.approved || 0, cls: "text-emerald-700" }
        ].map((c) => (
          <button
            type="button"
            key={c.k}
            onClick={() => setStatusFilter(c.k)}
            className={`text-left bg-white border rounded-2xl p-3.5 shadow-xs cursor-pointer transition ${
              statusFilter === c.k ? "border-[#1e3a8a] ring-2 ring-blue-100" : "border-slate-200 hover:border-slate-300"
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{c.l}</p>
            <p className={`text-2xl font-black mt-1 ${c.cls}`}>{c.v}</p>
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-64">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agreement #, supplier, GST..." className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium" />
        </div>
        <div className="flex items-center gap-2">
          <select value={pickSupplierId} onChange={(e) => setPickSupplierId(e.target.value)} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold max-w-[200px]">
            <option value="">Pick supplier...</option>
            {suppliers.map((s) => <option key={s._id} value={s._id}>{s.company_name}</option>)}
          </select>
          <button
            type="button"
            disabled={!pickSupplierId}
            onClick={() => {
              const sup = suppliers.find((x) => String(x._id) === String(pickSupplierId));
              if (!sup) return;
              setModalSupplier(sup);
              setModalAgreement(null);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
          >
            <FaPlus /> New Agreement
          </button>
          <button type="button" onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"><FaSyncAlt className={loading ? "animate-spin" : ""} /></button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                <th className="px-4 py-3">Agreement #</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Target Type</th>
                <th className="px-4 py-3">PDF Documents</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-[#1e3a8a] font-semibold"><FaSyncAlt className="inline animate-spin mr-2" /> Loading agreements...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No OEM partner agreements yet.</td></tr>
              ) : rows.map((r) => {
                const st = AGR_STATUS_META[r.status] || { label: r.status, cls: "bg-slate-100 text-slate-700" };
                const dDocs = getDraftDocs(r);
                const sDocs = getSignedDocs(r);
                return (
                  <tr key={r._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{r.agreement_number}</p>
                      <p className="text-[10px] text-slate-500 truncate max-w-[220px]">{r.title}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{r.supplier?.company_name || r.supplier_id}</p>
                      <p className="text-[10px] text-slate-500 font-mono">{r.supplier?.gst_number || ""}</p>
                    </td>
                    <td className="px-4 py-3 uppercase font-bold text-[#1e3a8a] text-[10px]">
                      {(r.requested_partner_type || "oem_partner").replace("_", " ")}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <p className="text-[11px] font-bold text-slate-700">{dDocs.length} Sent PDF(s)</p>
                      {sDocs.length > 0 && <p className="text-[11px] font-bold text-emerald-700">{sDocs.length} Signed PDF(s)</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-1 rounded-full border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                      {r.status !== "approved" && !sDocs.length && (
                        <button type="button" onClick={() => openForEdit(r)} className="px-2.5 py-1.5 rounded-lg border bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] cursor-pointer inline-flex items-center gap-1"><FaEdit /> Edit / Add PDF</button>
                      )}
                      {r.status === "draft" && (
                        <button type="button" onClick={() => handleSendDraft(r)} className="px-2.5 py-1.5 rounded-lg bg-[#1e3a8a] hover:bg-[#172f66] text-white font-bold text-[10px] cursor-pointer inline-flex items-center gap-1"><FaPaperPlane /> Send</button>
                      )}
                      {r.status !== "approved" && sDocs.length > 0 && (
                        <button type="button" onClick={() => setReviewTarget(r)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer inline-flex items-center gap-1">
                          <FaEye /> View &amp; Approve
                        </button>
                      )}
                      {r.status === "approved" && (
                        <button type="button" onClick={() => setReviewTarget(r)} className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold text-[10px] cursor-pointer inline-flex items-center gap-1">
                          <FaAward /> View Signed Docs
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <OemAgreementModal open={showCreateModal} onClose={() => setShowCreateModal(false)} supplier={modalSupplier} existingAgreement={modalAgreement} catalog={catalog} notify={notify} onSaved={load} />
      <OemReviewModal agreement={reviewTarget} onClose={() => setReviewTarget(null)} notify={notify} onApproved={load} />
    </div>
  );
}
