import { useState } from "react";
import axios from "axios";
import { FileText, Upload, CheckCircle2, Clock, AlertCircle, X, RefreshCw, ShieldCheck, Plus, Trash2, Award } from "lucide-react";

const STATUS_META = {
  sent_to_supplier: { label: "Action Required — Sign PDF(s)", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  revision_requested: { label: "Revision Requested — Re-Sign", cls: "bg-amber-50 text-amber-800 border-amber-300" },
  signed_by_supplier: { label: "Submitted — Awaiting Admin Approval", cls: "bg-blue-50 text-[#1e3a8a] border-blue-200" },
  approved: { label: "Approved — Confirmed OEM Badge", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected by Admin", cls: "bg-rose-50 text-rose-800 border-rose-200" }
};

const getDraftDocs = (agr) => {
  if (Array.isArray(agr.draft_documents) && agr.draft_documents.length > 0) return agr.draft_documents;
  if (agr.draft_pdf_url) return [{ title: agr.title || "Agreement PDF", file_url: agr.draft_pdf_url, filename: agr.draft_pdf_filename || "agreement.pdf" }];
  return [];
};

const getSignedDocs = (agr) => {
  if (Array.isArray(agr.signed_documents) && agr.signed_documents.length > 0) return agr.signed_documents;
  if (agr.signed_pdf_url) return [{ title: agr.signed_pdf_filename || "Signed PDF", file_url: agr.signed_pdf_url, filename: agr.signed_pdf_filename || "signed.pdf" }];
  return [];
};

export default function OemAgreementsPanel({ agreements = [], rootApi, portalApi, authHeaders, notify, onReload, profile }) {
  const [signingAgr, setSigningAgr] = useState(null);
  const [signerName, setSignerName] = useState("");
  const [signerDesig, setSignerDesig] = useState("");
  const [remarks, setRemarks] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [signedItems, setSignedItems] = useState([]); // [{ id, title, file }]
  const [submitting, setSubmitting] = useState(false);

  const openSignModal = (agr) => {
    setSigningAgr(agr);
    setSignerName(profile?.company_name || "");
    setSignerDesig("Authorized Signatory");
    setRemarks("");
    setAccepted(false);
    setSignedItems([]);
  };

  const addSignedFiles = (fileList) => {
    const picked = Array.from(fileList || []).filter((f) => f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name)));
    if (picked.length === 0) return;
    setSignedItems((prev) => [
      ...prev,
      ...picked.map((file, i) => ({
        id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        title: file.name.replace(/\.pdf$/i, ""),
        file
      }))
    ]);
  };

  const handleSignSubmit = async (e) => {
    e.preventDefault();
    if (!signingAgr) return;
    if (signedItems.length === 0) {
      notify("Please attach at least one signed Agreement PDF file.", "error");
      return;
    }
    if (!accepted) {
      notify("Please confirm that you accept all terms and covered products/SKUs.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("supplier_signer_name", signerName.trim());
      fd.append("supplier_signer_designation", signerDesig.trim());
      fd.append("supplier_remarks", remarks.trim());
      fd.append("terms_accepted", "true");
      fd.append("signed_doc_titles", JSON.stringify(signedItems.map((it) => it.title.trim() || it.file.name)));
      signedItems.forEach((it) => fd.append("signed_pdfs", it.file));
      await axios.post(`${portalApi}/oem-agreements/${signingAgr._id}/sign`, fd, { headers: authHeaders() });
      notify(`${signedItems.length} signed PDF(s) submitted! Awaiting Admin approval for your OEM badge.`);
      setSigningAgr(null);
      onReload?.();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to submit signed agreement", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1e3a8a]" /> OEM Partner Agreements
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Download all agreement PDFs sent by Admin, sign &amp; stamp them, and upload your signed copies back. Admin approval grants your <strong>Confirmed OEM Partner</strong> badge.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
          {agreements.length} Agreement(s)
        </span>
      </div>

      {agreements.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2 shadow-xs">
          <FileText className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-xs font-bold text-slate-600">No OEM Partner Agreements sent yet.</p>
          <p className="text-[11px] text-slate-400">When SOLARKITS Admin sends an OEM partnership agreement, it will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {agreements.map((agr) => {
            const st = STATUS_META[agr.status] || { label: agr.status, cls: "bg-slate-100 text-slate-700 border-slate-200" };
            const canSign = ["sent_to_supplier", "revision_requested"].includes(agr.status);
            const draftDocs = getDraftDocs(agr);
            const signedDocs = getSignedDocs(agr);
            return (
              <div key={agr._id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-900">{agr.agreement_number}</span>
                      <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold inline-flex items-center gap-1 ${st.cls}`}>
                        {agr.status === "approved" && <Award className="w-3 h-3" />} {st.label}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 mt-1">{agr.title}</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Validity: {agr.valid_from ? new Date(agr.valid_from).toLocaleDateString("en-IN") : "—"} to {agr.valid_to ? new Date(agr.valid_to).toLocaleDateString("en-IN") : "—"}
                    </p>
                  </div>
                  {canSign && (
                    <button
                      type="button"
                      onClick={() => openSignModal(agr)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-xs font-bold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Sign &amp; Upload PDF(s)
                    </button>
                  )}
                </div>

                {/* All Admin PDFs */}
                {draftDocs.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase text-slate-500">Agreement PDF(s) from Admin ({draftDocs.length})</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {draftDocs.map((d, idx) => (
                        <a
                          key={`${d.file_url}-${idx}`}
                          href={`${rootApi}${d.file_url}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                        >
                          <span className="flex items-center gap-2 truncate"><FileText className="w-4 h-4 text-rose-600 shrink-0" /> {d.title || d.filename}</span>
                          <span className="text-[10px] text-[#1e3a8a] shrink-0">Download</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* All Supplier Signed PDFs */}
                {signedDocs.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase text-emerald-700">Your Uploaded Signed PDF(s) ({signedDocs.length})</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {signedDocs.map((d, idx) => (
                        <a
                          key={`${d.file_url}-${idx}`}
                          href={`${rootApi}${d.file_url}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-900"
                        >
                          <span className="flex items-center gap-2 truncate"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> {d.title || d.filename}</span>
                          <span className="text-[10px] shrink-0">View</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {(agr.terms_summary || agr.review_remarks) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {agr.terms_summary && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                        <p className="text-[10px] font-bold uppercase text-slate-500 mb-1">Key Terms</p>
                        <p className="text-slate-700 whitespace-pre-wrap">{agr.terms_summary}</p>
                      </div>
                    )}
                    {agr.review_remarks && (
                      <div className={`p-3 rounded-xl border ${agr.status === "approved" ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                        <p className="text-[10px] font-bold uppercase mb-1 flex items-center gap-1">
                          {agr.status === "approved" ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />} Admin Status Note
                        </p>
                        <p>{agr.review_remarks}</p>
                      </div>
                    )}
                  </div>
                )}

                {(agr.sku_items || []).length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Covered Products &amp; SKUs ({agr.sku_items.length})</p>
                    <div className="flex flex-wrap gap-1.5">
                      {agr.sku_items.map((item, idx) => (
                        <span key={`${item.sku_id || idx}`} className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px] font-bold text-slate-700">
                          <span className="font-mono">{item.sku_code || "SKU"}</span>
                          {item.product_name && <span className="font-normal text-slate-500"> · {item.product_name}</span>}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-PDF Sign & Upload Modal */}
      {signingAgr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3"
          onClick={(e) => { if (e.target === e.currentTarget) setSigningAgr(null); }}
        >
          <form onSubmit={handleSignSubmit} className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b bg-gradient-to-r from-[#1e3a8a] to-[#0f172a] text-white flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-black">Sign &amp; Upload Agreement PDF(s)</h3>
                <p className="text-[11px] text-slate-200">{signingAgr.agreement_number} · {signingAgr.title}</p>
              </div>
              <button type="button" onClick={() => setSigningAgr(null)} className="p-1.5 text-slate-200 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Authorized Signer Name *</label>
                  <input required className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl" value={signerName} onChange={(e) => setSignerName(e.target.value)} />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Designation</label>
                  <input className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl" value={signerDesig} onChange={(e) => setSignerDesig(e.target.value)} placeholder="Director / Proprietor" />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Remarks (Optional)</label>
                <textarea rows={2} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Any comments for SOLARKITS Admin..." />
              </div>
              <div className="border-2 border-dashed border-[#1e3a8a]/30 bg-slate-50 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-[#1e3a8a]">Signed &amp; Stamped PDF(s) ({signedItems.length} attached)</span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-black cursor-pointer">
                    <Plus className="w-3.5 h-3.5" /> Add Signed PDF(s)
                    <input type="file" accept="application/pdf,.pdf" multiple onChange={(e) => { addSignedFiles(e.target.files); e.target.value = ""; }} className="hidden" />
                  </label>
                </div>
                {signedItems.map((it) => (
                  <div key={it.id} className="flex items-center gap-2 p-2 rounded-lg bg-white border border-emerald-200">
                    <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                    <input value={it.title} onChange={(e) => setSignedItems((p) => p.map((x) => (x.id === it.id ? { ...x, title: e.target.value } : x)))} className="flex-1 px-2 py-1 border border-slate-200 rounded-lg text-[11px] font-bold" />
                    <button type="button" onClick={() => setSignedItems((p) => p.filter((x) => x.id !== it.id))} className="text-rose-500 hover:text-rose-700 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
              <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input type="checkbox" className="mt-0.5 w-4 h-4 accent-[#1e3a8a]" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                <span className="text-[11px] text-slate-700 font-semibold">
                  I confirm that I have reviewed and accepted all agreement terms and covered products/SKUs on behalf of {profile?.company_name || "my organization"}.
                </span>
              </label>
            </div>
            <div className="px-5 py-3.5 border-t bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setSigningAgr(null)} className="px-4 py-2 rounded-xl border bg-white text-xs font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-xs font-bold cursor-pointer disabled:opacity-60">
                {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {submitting ? "Uploading..." : `Submit Signed PDF(s) (${signedItems.length})`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
