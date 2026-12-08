import React, { useEffect, useState, useCallback } from 'react';
import { FaUserTie, FaShoppingCart, FaCheckCircle, FaSyncAlt } from 'react-icons/fa';
import { fetchLeads, fetchConversions, recordConversion } from '../services/leadMarketingApi';

export default function BdeFollowupOrdersPage() {
  const [leads, setLeads] = useState([]);
  const [conversions, setConversions] = useState([]);
  const [loading, setLoading] = useState(true);

  const [convForm, setConvForm] = useState({
    lead_ref: '',
    conversion_type: 'commercial_order',
    order_category: 'Trial Kit',
    order_id: '',
    epc_id: '',
    order_value: '',
    order_capacity_kw: '',
    order_status: 'Confirmed'
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [lRes, cRes] = await Promise.all([fetchLeads({ limit: 100 }), fetchConversions()]);
      setLeads(lRes?.data || []);
      setConversions(cRes?.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRecordConversion = async (e) => {
    e.preventDefault();
    if (!convForm.lead_ref) return alert('Select a Lead ID first.');
    await recordConversion(convForm);
    setConvForm({
      lead_ref: '', conversion_type: 'commercial_order', order_category: 'Trial Kit',
      order_id: '', epc_id: '', order_value: '', order_capacity_kw: '', order_status: 'Confirmed'
    });
    await load();
    alert('Conversion & order attribution recorded!');
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaUserTie className="text-indigo-600" /> BDE Follow-up & Commercial Order Integration
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Track independent segment milestones (Franchisee Activation, EPC Registration, Commercial Order) linked to Lead IDs & Campaigns.
          </p>
        </div>
        <button onClick={load} className="px-3.5 py-2 rounded-xl border font-bold cursor-pointer">
          <FaSyncAlt className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Record / Link Order or Milestone Conversion */}
      <form onSubmit={handleRecordConversion} className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
        <h3 className="font-bold text-sm flex items-center gap-2"><FaShoppingCart className="text-emerald-600" /> Link Verified Commercial Order / Segment Milestone</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select required value={convForm.lead_ref} onChange={(e) => setConvForm({ ...convForm, lead_ref: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
            <option value="">Select Lead ID *</option>
            {leads.map((l) => <option key={l._id} value={l._id}>{l.lead_id} — {l.company_name} ({l.primary_segment})</option>)}
          </select>
          <select value={convForm.conversion_type} onChange={(e) => setConvForm({ ...convForm, conversion_type: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-semibold">
            <option value="commercial_order">EPC Sales: Confirmed Commercial Order</option>
            <option value="epc_registered">EPC Signup: EPC Registered & Verified</option>
            <option value="franchisee_activated">Franchisee: Payment & Activation Completed</option>
          </select>
          <select value={convForm.order_category} onChange={(e) => setConvForm({ ...convForm, order_category: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
            <option value="Trial Kit">Trial Kit Order</option>
            <option value="Loose Quantity">Loose Quantity Order</option>
            <option value="Bulk PO">Bulk PO Order</option>
            <option value="Government Tender">Government Tender Order</option>
            <option value="Repeat Order">Repeat Order</option>
            <option value="Franchise">Franchise Activation</option>
            <option value="EPC Registration">EPC Registration</option>
          </select>
          <input placeholder="Order ID / Ref (e.g. ORD-2026-101)" value={convForm.order_id} onChange={(e) => setConvForm({ ...convForm, order_id: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <input placeholder="EPC Account ID (Optional)" value={convForm.epc_id} onChange={(e) => setConvForm({ ...convForm, epc_id: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <input type="number" placeholder="Order Value (₹)" value={convForm.order_value} onChange={(e) => setConvForm({ ...convForm, order_value: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <input type="number" placeholder="Capacity (kW)" value={convForm.order_capacity_kw} onChange={(e) => setConvForm({ ...convForm, order_capacity_kw: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">
            <FaCheckCircle className="inline mr-1" /> Record Attributed Conversion
          </button>
        </div>
      </form>

      {/* Attributed Orders & Conversions Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <h3 className="font-bold text-sm mb-3">Attributed Conversions & Commercial Orders ({conversions.length})</h3>
        <table className="w-full text-left">
          <thead className="border-b text-[11px] uppercase text-slate-500">
            <tr>
              <th className="p-2">Lead ID</th>
              <th className="p-2">Segment</th>
              <th className="p-2">Order / Event</th>
              <th className="p-2">Value / kW</th>
              <th className="p-2">First-Touch Campaign</th>
              <th className="p-2">Last-Touch Campaign</th>
              <th className="p-2">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {conversions.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">No attributed conversions recorded yet.</td></tr>
            ) : (
              conversions.map((c) => (
                <tr key={c._id}>
                  <td className="p-2 font-mono font-bold text-indigo-600">{c.lead_id}</td>
                  <td className="p-2 font-semibold">{c.primary_segment}</td>
                  <td className="p-2">
                    <span className="font-bold">{c.order_category}</span>
                    {c.order_id && <span className="block text-[10px] text-slate-400">Ref: {c.order_id}</span>}
                  </td>
                  <td className="p-2">₹ {(c.order_value || 0).toLocaleString('en-IN')} • {c.order_capacity_kw || 0} kW</td>
                  <td className="p-2 text-[11px]">{c.first_touch_campaign_id?.campaign_id || '—'}</td>
                  <td className="p-2 text-[11px]">{c.last_touch_campaign_id?.campaign_id || '—'}</td>
                  <td className="p-2 text-slate-400">{new Date(c.converted_at).toLocaleDateString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
