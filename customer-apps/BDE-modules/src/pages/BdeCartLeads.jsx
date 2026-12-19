import React, { useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import {
  ShoppingCart,
  Send,
  PhoneCall,
  Tag,
  RefreshCw,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export default function BdeCartLeads() {
  const [cards, setCards] = useState({});
  const [leads, setLeads] = useState([]);
  const [settingsApplied, setSettingsApplied] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [highValueOnly, setHighValueOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedLead, setSelectedLead] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [followupForm, setFollowupForm] = useState({ channel: 'call', remarks: '', next_followup_at: '', new_status: '' });

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (highValueOnly) params.set('high_value', 'true');
      if (search.trim()) params.set('search', search.trim());
      const res = await api.get(`/cart-leads?${params.toString()}`);
      if (res.data?.success) {
        setCards(res.data.cards || {});
        setLeads(res.data.leads || []);
        setSettingsApplied(res.data.settings_applied || null);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [statusFilter, highValueOnly, search]);

  useEffect(() => {
    fetchLeads();
    const timer = setInterval(fetchLeads, 25000);
    return () => clearInterval(timer);
  }, [fetchLeads]);

  const openLead = async (lead) => {
    setSelectedLead(lead);
    try {
      const res = await api.get(`/cart-leads/${lead._id}`);
      if (res.data?.success) setDetailData(res.data);
    } catch {
      setDetailData({ lead });
    }
  };

  const handleAddFollowup = async (e) => {
    e.preventDefault();
    if (!selectedLead || !followupForm.remarks.trim()) return;
    await api.post(`/cart-leads/${selectedLead._id}/followup`, {
      channel: followupForm.channel,
      remarks: followupForm.remarks.trim(),
      next_followup_at: followupForm.next_followup_at || null,
      new_status: followupForm.new_status || null,
    });
    setFollowupForm({ channel: 'call', remarks: '', next_followup_at: '', new_status: '' });
    await openLead(selectedLead);
    await fetchLeads();
  };

  const cardItems = [
    { label: 'Total Leads', val: cards.total_leads || 0, key: 'all', hv: false },
    { label: "Today's New", val: cards.today_new_leads || 0, key: 'new_cart_lead', hv: false },
    { label: 'Active Carts', val: cards.active_carts || 0, key: 'all', hv: false },
    { label: 'High-Value Carts', val: cards.high_value_carts || 0, key: 'all', hv: true },
    { label: 'Abandoned Carts', val: cards.abandoned_carts || 0, key: 'abandoned', hv: false },
    { label: 'Follow-up Pending', val: cards.followup_pending || 0, key: 'contact_pending', hv: false },
    { label: 'Coupons Sent', val: cards.coupons_sent || 0, key: 'offer_sent', hv: false },
    { label: 'Checkout Requests', val: cards.checkout_requests || 0, key: 'checkout_initiated', hv: false },
    { label: 'Converted Orders', val: cards.converted_orders || 0, key: 'order_converted', hv: false },
    { label: 'Lost Leads', val: cards.lost_leads || 0, key: 'lost', hv: false },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-blue-600" /> Add-to-Cart Sales Leads
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track EPC shopping-cart leads, log follow-ups, and send personalized coupons.
          </p>
          {settingsApplied && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                Visibility:{' '}
                {settingsApplied.cart_leads_bde_visibility_mode === 'admin_assign_only'
                  ? 'Assigned by Admin Only'
                  : 'Auto-Visible Territory Leads'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                High-Value ≥ ₹{Number(settingsApplied.high_value_cart_threshold || 200000).toLocaleString('en-IN')}
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={fetchLeads}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* 10 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {cardItems.map((c) => (
          <button
            type="button"
            key={c.label}
            onClick={() => {
              setStatusFilter(c.key);
              setHighValueOnly(c.hv);
            }}
            className="text-left p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-xs"
          >
            <div className="text-[11px] font-semibold text-slate-500">{c.label}</div>
            <div className="text-xl font-black text-slate-900 mt-1">{c.val}</div>
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2.5 items-center bg-white p-3.5 rounded-2xl border border-slate-200">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            placeholder="Search lead code, EPC, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchLeads()}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="new_cart_lead">New Cart Lead</option>
          <option value="assigned">Assigned</option>
          <option value="contact_pending">Contact Pending</option>
          <option value="contacted">Contacted</option>
          <option value="offer_created">Offer Created</option>
          <option value="offer_sent">Offer Sent</option>
          <option value="checkout_initiated">Checkout Initiated</option>
          <option value="order_converted">Order Converted</option>
          <option value="abandoned">Abandoned</option>
          <option value="lost">Lost</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer px-2">
          <input
            type="checkbox"
            checked={highValueOnly}
            onChange={(e) => setHighValueOnly(e.target.checked)}
          />
          High-Value Only
        </label>
        <button
          type="button"
          onClick={fetchLeads}
          className="px-4 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer hover:bg-blue-700"
        >
          Apply
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="p-3 text-left">Lead ID</th>
              <th className="p-3 text-left">EPC Company</th>
              <th className="p-3 text-left">State / District</th>
              <th className="p-3 text-left">Items / Cart Value</th>
              <th className="p-3 text-left">Status</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="p-6 text-center text-slate-500">Loading cart leads...</td></tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  No cart leads visible yet.
                  {settingsApplied?.cart_leads_bde_visibility_mode === 'admin_assign_only' && (
                    <span className="block text-[11px] text-slate-400 mt-1">
                      Admin Assigns Only mode is active — leads appear here once Admin assigns them to you.
                    </span>
                  )}
                </td>
              </tr>
            ) : (
              leads.map((l) => (
                <tr key={l._id} className="border-t border-slate-100 hover:bg-slate-50/70">
                  <td className="p-3 font-bold text-blue-700">
                    {l.lead_code}
                    {l.high_value_flag && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">HIGH</span>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="font-bold text-slate-900">{l.epc_company || l.contact_person}</div>
                    <div className="text-[11px] text-slate-500">{l.epc_type} &bull; {l.mobile}</div>
                  </td>
                  <td className="p-3 text-slate-600">{l.state_name || '—'} {l.district_name ? `/ ${l.district_name}` : ''}</td>
                  <td className="p-3">
                    <div className="font-bold text-slate-900">₹{Number(l.cart_value || 0).toLocaleString('en-IN')}</div>
                    <div className="text-[11px] text-slate-500">{(l.items || []).length} item(s)</div>
                  </td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold uppercase text-[10px]">
                      {String(l.status || 'new_cart_lead').replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => openLead(l)}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      View Details &amp; Follow-up
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Detail & Operations Drawer */}
      {selectedLead && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto p-5 space-y-4 border-l border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  {selectedLead.lead_code} — {selectedLead.epc_company}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedLead.contact_person} &bull; {selectedLead.mobile} &bull; {selectedLead.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cart Items & Value Details */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span>Cart Items ({(selectedLead.items || []).length})</span>
                <span className="text-blue-700">Total: ₹{Number(selectedLead.cart_value || 0).toLocaleString('en-IN')}</span>
              </div>
              {(selectedLead.items || []).length === 0 ? (
                <div className="text-[11px] text-slate-400">No cart item details recorded.</div>
              ) : (
                <div className="space-y-1.5">
                  {(selectedLead.items || []).map((it, i) => (
                    <div key={i} className="flex items-center justify-between text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                      <span className="font-semibold text-slate-800">{it.kit_name || 'Solar Kit'}</span>
                      <span className="text-slate-600">
                        {it.qty || 1} kits &bull; ₹{Number(it.line_total || (it.unit_price || 0) * (it.qty || 1)).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Sent Personal Offers (Read-Only from Admin) */}
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
              <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Personal Coupons Sent by Admin
              </div>
              {(detailData?.linked_offers || []).length === 0 ? (
                <div className="text-[11px] text-emerald-700/80">No personal coupon sent by Admin yet.</div>
              ) : (
                (detailData?.linked_offers || []).map((o) => (
                  <div key={o._id} className="flex items-center justify-between text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-emerald-200">
                    <span className="font-mono font-bold text-blue-700">{o.coupon_code}</span>
                    <span>{o.discount_type === 'percent' ? `${o.discount_value}%` : `₹${o.discount_value}`} OFF</span>
                    <span className="uppercase font-bold text-emerald-700">{o.status || 'active'}</span>
                  </div>
                ))
              )}
            </div>

            {/* Follow-up Form */}
            <form onSubmit={handleAddFollowup} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <PhoneCall className="w-3.5 h-3.5 text-blue-600" /> Log Sales Follow-up &amp; Update Status
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">Channel</label>
                  <select value={followupForm.channel} onChange={(e) => setFollowupForm({ ...followupForm, channel: e.target.value })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option value="call">Call</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="remark">Remark</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">Update Lead Status</label>
                  <select value={followupForm.new_status} onChange={(e) => setFollowupForm({ ...followupForm, new_status: e.target.value })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option value="">Auto (Contacted)</option>
                    <option value="contact_pending">Contact Pending</option>
                    <option value="contacted">Contacted</option>
                    <option value="offer_sent">Offer Sent</option>
                    <option value="checkout_initiated">Checkout Initiated</option>
                    <option value="lost">Lost</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">Next Follow-up Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    value={followupForm.next_followup_at}
                    onChange={(e) => setFollowupForm({ ...followupForm, next_followup_at: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Interested — Requested Discount',
                  'Callback Scheduled',
                  'Call Not Answered',
                  'Will Place Order Soon',
                  'Not Interested',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setFollowupForm((prev) => ({ ...prev, remarks: preset }))}
                    className="px-2 py-0.5 rounded-full border border-slate-200 bg-white hover:border-blue-400 text-[10px] font-medium cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input required placeholder="Enter follow-up remarks or pick a preset..." value={followupForm.remarks} onChange={(e) => setFollowupForm({ ...followupForm, remarks: e.target.value })} className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs" />
                <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold shrink-0 cursor-pointer">Save &amp; Update</button>
              </div>
            </form>

            {/* Timeline */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-800">Activity &amp; Follow-up Timeline</div>
              {(detailData?.lead?.followups || []).length === 0 ? (
                <div className="text-[11px] text-slate-400">No follow-ups logged yet.</div>
              ) : (
                (detailData?.lead?.followups || []).map((f, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                    <span className="font-bold uppercase text-blue-700">{f.channel}</span> &bull; {f.remarks}{' '}
                    <span className="text-slate-400">({new Date(f.created_at).toLocaleString('en-IN')})</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
