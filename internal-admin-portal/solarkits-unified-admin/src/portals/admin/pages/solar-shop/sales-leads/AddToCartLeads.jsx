import React, { useState, useEffect } from "react";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import { FiShoppingCart, FiSend, FiUserCheck, FiPhoneCall, FiTag, FiRefreshCw } from "react-icons/fi";

const API_URL = import.meta.env.VITE_API_URL || "/admin-api";

export default function AddToCartLeads() {
  const [cards, setCards] = useState({});
  const [leads, setLeads] = useState([]);
  const [settingsApplied, setSettingsApplied] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedLead, setSelectedLead] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [followupForm, setFollowupForm] = useState({ channel: "call", remarks: "" });
  const [bdeName, setBdeName] = useState("");
  const [offerForm, setOfferForm] = useState({ discount_type: "flat", discount_value: "", validity_days: 7, order_tier: "loose", send_channels: ["email", "whatsapp"] });
  const [offerResult, setOfferResult] = useState(null);

  const fetchLeads = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search) params.set("search", search);
      const res = await axios.get(`${API_URL}/solarshop/cart-leads?${params.toString()}`, { headers: authHeaderObj() });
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
  };

  useEffect(() => {
    fetchLeads();
  }, [statusFilter]);

  const openLead = async (lead) => {
    setSelectedLead(lead);
    setOfferResult(null);
    setBdeName(lead.assigned_bde_name || "");
    try {
      const res = await axios.get(`${API_URL}/solarshop/cart-leads/${lead._id}`, { headers: authHeaderObj() });
      if (res.data?.success) setDetailData(res.data);
    } catch {
      setDetailData({ lead });
    }
  };

  const handleAssignBde = async () => {
    if (!selectedLead || !bdeName.trim()) return;
    await axios.post(`${API_URL}/solarshop/cart-leads/${selectedLead._id}/assign`, { bde_name: bdeName.trim() }, { headers: authHeaderObj() });
    await openLead(selectedLead);
    await fetchLeads();
  };

  const handleAddFollowup = async (e) => {
    e.preventDefault();
    if (!selectedLead || !followupForm.remarks.trim()) return;
    await axios.post(`${API_URL}/solarshop/cart-leads/${selectedLead._id}/followup`, followupForm, { headers: authHeaderObj() });
    setFollowupForm({ channel: "call", remarks: "" });
    await openLead(selectedLead);
    await fetchLeads();
  };

  const handleQuickOffer = async (e) => {
    e.preventDefault();
    if (!selectedLead || !offerForm.discount_value) return;
    try {
      const res = await axios.post(`${API_URL}/solarshop/cart-leads/${selectedLead._id}/quick-offer`, offerForm, { headers: authHeaderObj() });
      setOfferResult(res.data);
      await openLead(selectedLead);
      await fetchLeads();
    } catch (err) {
      alert(err.response?.data?.message || "Failed to create quick offer");
    }
  };

  const cardItems = [
    { label: "Total Leads", val: cards.total_leads || 0, key: "all" },
    { label: "Today's New", val: cards.today_new_leads || 0, key: "new_cart_lead" },
    { label: "Active Carts", val: cards.active_carts || 0, key: "all" },
    { label: "High-Value Carts", val: cards.high_value_carts || 0, key: "all" },
    { label: "Abandoned Carts", val: cards.abandoned_carts || 0, key: "abandoned" },
    { label: "Follow-up Pending", val: cards.followup_pending || 0, key: "contact_pending" },
    { label: "Coupons Sent", val: cards.coupons_sent || 0, key: "offer_sent" },
    { label: "Checkout Requests", val: cards.checkout_requests || 0, key: "checkout_initiated" },
    { label: "Converted Orders", val: cards.converted_orders || 0, key: "order_converted" },
    { label: "Lost Leads", val: cards.lost_leads || 0, key: "lost" },
  ];

  return (
    <div className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-text-primary flex items-center gap-2">
            <FiShoppingCart className="text-primary" /> Add-to-Cart Sales Lead Centre
          </h1>
          <p className="text-xs text-text-secondary">
            Convert EPC shopping-cart activity into actionable sales leads with 1-click personalized coupons.
          </p>
          {settingsApplied && (
            <div className="mt-1.5 inline-flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                BDE Visibility:{" "}
                {settingsApplied.cart_leads_bde_visibility_mode === "admin_assign_only"
                  ? "Admin Assigns Only (Hidden from direct BDE view)"
                  : "Auto-Visible to BDE"}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                High-Value ≥ ₹{Number(settingsApplied.high_value_cart_threshold || 200000).toLocaleString("en-IN")}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-500/10 text-text-secondary border border-border">
                Abandoned: {settingsApplied.abandoned_cart_hours || 24}h
              </span>
            </div>
          )}
        </div>
        <button type="button" onClick={fetchLeads} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface border border-border text-xs font-bold cursor-pointer">
          <FiRefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {cardItems.map((c) => (
          <button
            type="button"
            key={c.label}
            onClick={() => setStatusFilter(c.key)}
            className="text-left p-3.5 rounded-2xl bg-surface border border-border hover:border-primary/50 transition cursor-pointer"
          >
            <div className="text-[11px] font-semibold text-text-secondary">{c.label}</div>
            <div className="text-xl font-black text-text-primary mt-1">{c.val}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center bg-surface p-3 rounded-2xl border border-border">
        <input
          placeholder="Search lead code, EPC, phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && fetchLeads()}
          className="px-3 py-1.5 rounded-xl border border-border bg-background text-xs w-64"
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border border-border bg-background text-xs">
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
        <button type="button" onClick={fetchLeads} className="px-3.5 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer">
          Apply
        </button>
      </div>

      <div className="bg-surface rounded-2xl border border-border overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-surface-hover text-text-secondary">
            <tr>
              <th className="p-3 text-left">Lead ID</th>
              <th className="p-3 text-left">EPC Company</th>
              <th className="p-3 text-left">State / District</th>
              <th className="p-3 text-left">Items / Cart Value</th>
              <th className="p-3 text-left">BDE</th>
              <th className="p-3 text-left">Status</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="p-6 text-center text-text-secondary">Loading leads...</td></tr>
            ) : leads.length === 0 ? (
              <tr><td colSpan={7} className="p-6 text-center text-text-secondary">No add-to-cart leads found.</td></tr>
            ) : (
              leads.map((l) => (
                <tr key={l._id} className="border-t border-border hover:bg-surface-hover/50">
                  <td className="p-3 font-bold text-primary">
                    {l.lead_code}
                    {l.high_value_flag && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">HIGH</span>}
                  </td>
                  <td className="p-3">
                    <div className="font-bold text-text-primary">{l.epc_company || l.contact_person}</div>
                    <div className="text-[11px] text-text-secondary">{l.epc_type} &bull; {l.mobile}</div>
                  </td>
                  <td className="p-3">{l.state_name || "—"} {l.district_name ? `/ ${l.district_name}` : ""}</td>
                  <td className="p-3">
                    <div className="font-bold">&#8377;{Number(l.cart_value || 0).toLocaleString("en-IN")}</div>
                    <div className="text-[11px] text-text-secondary">{(l.items || []).length} item(s)</div>
                  </td>
                  <td className="p-3">{l.assigned_bde_name || "Unassigned"}</td>
                  <td className="p-3"><span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold uppercase text-[10px]">{l.status.replace(/_/g, " ")}</span></td>
                  <td className="p-3 text-right">
                    <button type="button" onClick={() => openLead(l)} className="px-3 py-1 rounded-lg bg-primary text-white text-[11px] font-bold cursor-pointer">
                      Open &amp; Quick Offer
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedLead && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-end">
          <div className="bg-surface w-full max-w-xl h-full overflow-y-auto p-5 space-y-4 border-l border-border">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div>
                <h2 className="text-base font-black">{selectedLead.lead_code} — {selectedLead.epc_company}</h2>
                <p className="text-xs text-text-secondary">{selectedLead.contact_person} &bull; {selectedLead.mobile} &bull; {selectedLead.email}</p>
              </div>
              <button type="button" onClick={() => setSelectedLead(null)} className="text-xs font-bold text-text-secondary cursor-pointer">Close</button>
            </div>

            <div className="p-3 rounded-xl bg-background border border-border space-y-2">
              <div className="text-xs font-bold flex items-center gap-1.5"><FiUserCheck /> Assign BDE</div>
              <div className="flex gap-2">
                <input value={bdeName} onChange={(e) => setBdeName(e.target.value)} placeholder="BDE Name" className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                <button type="button" onClick={handleAssignBde} className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">Assign</button>
              </div>
            </div>

            <form onSubmit={handleQuickOffer} className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2.5">
              <div className="text-xs font-black text-blue-900 flex items-center gap-1.5"><FiTag /> Quick Offer (Auto-Populated from Cart)</div>
              <div className="grid grid-cols-3 gap-2">
                <select value={offerForm.discount_type} onChange={(e) => setOfferForm({ ...offerForm, discount_type: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs">
                  <option value="flat">Flat &#8377;</option>
                  <option value="percent">Percent %</option>
                </select>
                <input required type="number" placeholder="Discount Value" value={offerForm.discount_value} onChange={(e) => setOfferForm({ ...offerForm, discount_value: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                <input type="number" placeholder="Validity (days)" value={offerForm.validity_days} onChange={(e) => setOfferForm({ ...offerForm, validity_days: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs" />
              </div>
              <button type="submit" className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer">
                <FiSend size={12} /> Generate &amp; Send Personal Coupon
              </button>
              {offerResult?.offer && (
                <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Created Code: <strong>{offerResult.offer.coupon_code}</strong> &bull; {offerResult.whatsapp_preview}
                </div>
              )}
            </form>

            <form onSubmit={handleAddFollowup} className="p-3 rounded-xl bg-background border border-border space-y-2">
              <div className="text-xs font-bold flex items-center gap-1.5"><FiPhoneCall /> Log Sales Follow-up</div>
              <div className="flex gap-2">
                <select value={followupForm.channel} onChange={(e) => setFollowupForm({ ...followupForm, channel: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs">
                  <option value="call">Call</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                  <option value="remark">Remark</option>
                </select>
                <input required placeholder="Follow-up remarks..." value={followupForm.remarks} onChange={(e) => setFollowupForm({ ...followupForm, remarks: e.target.value })} className="flex-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">Save</button>
              </div>
            </form>

            <div className="space-y-1.5">
              <div className="text-xs font-bold">Activity &amp; Follow-up Timeline</div>
              {(detailData?.lead?.followups || []).map((f, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-background border border-border text-[11px]">
                  <span className="font-bold uppercase">{f.channel}</span> &bull; {f.remarks} <span className="text-text-muted">({new Date(f.created_at).toLocaleString()})</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
