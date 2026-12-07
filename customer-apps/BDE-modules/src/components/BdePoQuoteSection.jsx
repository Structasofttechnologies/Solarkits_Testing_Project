import React, { useState, useEffect, useCallback } from 'react';
import { Plus, RotateCw, Lock, Shield, Download, X, ArrowRight } from 'lucide-react';
import api from '../services/api';

const fmtINR = (paise) => (paise == null || isNaN(paise) ? '₹0' : '₹' + Math.round(paise / 100).toLocaleString('en-IN'));
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function BdePoQuoteSection() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [epcs, setEpcs] = useState([]);
  const [kits, setKits] = useState([]);
  const [terms, setTerms] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    epc_id: '',
    combo_kit_id: '',
    expected_quantity: 100,
    project_name: '',
    state_name: '',
    district_name: '',
    tender_reference_number: '',
  });

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/po-quotes');
      if (res.data?.success) setRequests(res.data.data || []);
    } catch (err) {
      console.error('Failed to fetch BDE PO quotes:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const openRequestModal = async () => {
    setStep(1);
    setModalOpen(true);
    try {
      const [epcRes, kitRes, termsRes] = await Promise.all([
        api.get('/quotes/eligible-epcs'),
        api.get('/quotes/eligible-kits'),
        api.get('/po-quotes/preview-terms', { params: { qty: 100 } }),
      ]);
      setEpcs(epcRes.data?.data || []);
      setKits(kitRes.data?.data || []);
      setTerms(termsRes.data?.data || null);
    } catch (err) {
      console.error('Failed to load BDE PO quote prerequisites:', err);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.epc_id || !form.combo_kit_id || !form.project_name.trim()) {
      alert('Please select EPC, ComboKit, and enter Project Name.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post('/po-quotes/request', {
        ...form,
        expected_quantity: Number(form.expected_quantity),
        project_location: { state_name: form.state_name, district_name: form.district_name },
      });
      if (res.data?.success) {
        setModalOpen(false);
        fetchList();
        alert(`PO Quote Request ${res.data.data?.request_id || ''} submitted for Admin approval!`);
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to submit PO Quote Request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async (doc) => {
    try {
      const res = await api.get(`/po-quotes/${doc._id}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `SolarKits-PO-Quote-${doc.request_id}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      alert('Failed to download PDF');
    }
  };

  const contract = terms?.contract_terms || {};
  const validityMonths = contract.price_lock_validity_months || 3;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
        <div>
          <h3 className="text-base font-bold text-slate-900">BDE PO Quote Requests (Admin Approval)</h3>
          <p className="text-xs text-slate-500">
            Submit bulk PO quotation requests for your EPCs. Admin reviews and approves special PO pricing, 3-month price lock & dynamic token terms.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchList} className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50">
            <RotateCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={openRequestModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Request Admin PO Quote</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-xs text-slate-500">Loading PO Quote Requests...</div>
      ) : requests.length === 0 ? (
        <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500">
          No BDE PO Quote Requests submitted yet.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r._id} className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-indigo-600">{r.request_id}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                    {r.status?.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="font-bold text-sm text-slate-900">
                  {r.epc_snapshot?.company_name} • {r.project_name}
                </div>
                <div className="text-slate-500">
                  {r.kit_snapshot?.kit_name} ({r.commercial?.approved_quantity || r.expected_quantity} Kits) • Requested {fmtDate(r.created_at)}
                  {r.quote_shared_at && (
                    <> • Special Rate: <strong>{fmtINR(r.commercial?.special_po_kit_price_paise)}</strong> • Token: <strong>{fmtINR(r.token_settings?.token_amount_paise)}</strong></>
                  )}
                </div>
              </div>
              {r.quote_shared_at && (
                <button
                  onClick={() => handleDownloadPdf(r)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-indigo-600" />
                <span>{step === 1 ? `Bulk PO Contract Terms (${validityMonths}-Month Lock)` : 'Submit PO Quote Request to Admin'}</span>
              </h4>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            {step === 1 ? (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                  <div className="font-bold text-amber-800 flex items-center gap-2">
                    <Shield className="w-4 h-4" />
                    <span>Admin-Approved PO Quotation & Token Policy</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    PO Quotes are valid for <strong>{validityMonths} months ({contract.price_lock_validity_days || 90} days)</strong> once approved by Admin. After Admin sets the special PO rate and token terms, the EPC pays the token amount to initiate the PO Order.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Default Lock Validity</span>
                    <strong className="text-slate-900">{validityMonths} Months ({contract.price_lock_validity_days || 90}d)</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Token Rule</span>
                    <strong className="text-amber-600">
                      {contract.token_type === 'PERCENTAGE'
                        ? `${contract.token_value}% of Quote`
                        : contract.token_value > 0
                          ? `₹${Number(contract.token_value).toLocaleString('en-IN')} Fixed`
                          : 'Configured by Admin'}
                    </strong>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-bold">Cancel</button>
                  <button
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold"
                  >
                    <span>Proceed to Request Form</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold mb-1">Select EPC Buyer *</label>
                  <select
                    required
                    value={form.epc_id}
                    onChange={(e) => setForm({ ...form, epc_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Choose EPC</option>
                    {epcs.map((e) => (
                      <option key={e._id} value={e._id}>{e.company_name || e.name} ({e.mobile})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Select ComboKit *</label>
                  <select
                    required
                    value={form.combo_kit_id}
                    onChange={(e) => setForm({ ...form, combo_kit_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Choose Kit</option>
                    {kits.map((k) => (
                      <option key={k._id} value={k._id}>{k.name} ({k.capacity || 0} kW)</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Expected Quantity *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={form.expected_quantity}
                      onChange={(e) => setForm({ ...form, expected_quantity: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Tender Ref Number</label>
                    <input
                      type="text"
                      value={form.tender_reference_number}
                      onChange={(e) => setForm({ ...form, tender_reference_number: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Project / Tender Name *</label>
                  <input
                    type="text"
                    required
                    value={form.project_name}
                    onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">State</label>
                    <input
                      type="text"
                      value={form.state_name}
                      onChange={(e) => setForm({ ...form, state_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">District</label>
                    <input
                      type="text"
                      value={form.district_name}
                      onChange={(e) => setForm({ ...form, district_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setStep(1)} className="px-4 py-2 rounded-xl border border-slate-200 font-bold">Back</button>
                  <button type="submit" disabled={submitting} className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold">
                    {submitting ? 'Submitting...' : 'Submit to Admin'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
