import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";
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
  const [followupForm, setFollowupForm] = useState({ channel: "call", remarks: "", next_followup_at: "", new_status: "" });
  const [bdeId, setBdeId] = useState("");
  const [bdeName, setBdeName] = useState("");
  const navigate = useNavigate();
  const [offerForm, setOfferForm] = useState({
    offer_name: "",
    coupon_code: "",
    discount_type: "flat",
    discount_value: "",
    max_discount_cap: "",
    min_order_value: "",
    min_order_qty: "1",
    validity_days: 7,
    order_tier: "all",
    single_use_scope: "per_epc_per_kit",
    display_in_coupon_listing: true,
    display_as_banner: false,
    selected_kit_ids: [],
    send_channels: ["email", "whatsapp", "platform_profile"]
  });
  const [offerResult, setOfferResult] = useState(null);

  const fetchLeads = useCallback(async () => {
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
  }, [statusFilter, search]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useSmartAutoRefresh(["cart_leads", "orders", "epcs", "coupons"], fetchLeads);

  const openLead = async (lead) => {
    setSelectedLead(lead);
    setOfferResult(null);
    setBdeId(lead.assigned_bde_id ? String(lead.assigned_bde_id) : "");
    setBdeName(lead.assigned_bde_name || "");
    const leadQty = (lead.items || []).reduce((s, it) => s + Number(it.qty || 1), 0) || 1;
    const leadKitIds = (lead.items || []).map((it) => String(it.kit_id || "")).filter(Boolean);
    setOfferForm({
      offer_name: `Personal Offer - ${lead.epc_company || lead.contact_person || lead.lead_code}`,
      coupon_code: "",
      discount_type: "flat",
      discount_value: "",
      max_discount_cap: "",
      min_order_value: "",
      min_order_qty: String(leadQty),
      validity_days: 7,
      order_tier: "all",
      single_use_scope: "per_epc_per_kit",
      display_in_coupon_listing: true,
      display_as_banner: false,
      selected_kit_ids: leadKitIds,
      send_channels: ["email", "whatsapp", "platform_profile"]
    });
    try {
      const res = await axios.get(`${API_URL}/solarshop/cart-leads/${lead._id}`, { headers: authHeaderObj() });
      if (res.data?.success) setDetailData(res.data);
    } catch {
      setDetailData({ lead });
    }
  };

  const handleAssignBde = async () => {
    if (!selectedLead || (!bdeId && !bdeName.trim())) return;
    await axios.post(
      `${API_URL}/solarshop/cart-leads/${selectedLead._id}/assign`,
      { bde_id: bdeId || null, bde_name: bdeName.trim() },
      { headers: authHeaderObj() }
    );
    await openLead(selectedLead);
    await fetchLeads();
  };

  const handleAddFollowup = async (e) => {
    e.preventDefault();
    if (!selectedLead || !followupForm.remarks.trim()) return;
    await axios.post(
      `${API_URL}/solarshop/cart-leads/${selectedLead._id}/followup`,
      {
        channel: followupForm.channel,
        remarks: followupForm.remarks.trim(),
        next_followup_at: followupForm.next_followup_at || null,
        new_status: followupForm.new_status || null,
      },
      { headers: authHeaderObj() }
    );
    setFollowupForm({ channel: "call", remarks: "", next_followup_at: "", new_status: "" });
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
                  <td className="p-3"><span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold uppercase text-[10px]">{String(l.status || "new_cart_lead").replace(/_/g, " ")}</span></td>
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
          <div className="bg-surface w-full max-w-xl h-full overflow-y-auto px-5 pb-5 pt-14 space-y-4 border-l border-border">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div>
                <h2 className="text-base font-black">{selectedLead.lead_code} — {selectedLead.epc_company}</h2>
                <p className="text-xs text-text-secondary">{selectedLead.contact_person} &bull; {selectedLead.mobile} &bull; {selectedLead.email}</p>
              </div>
              <button type="button" onClick={() => setSelectedLead(null)} className="px-2.5 py-1 rounded-lg border border-border text-xs font-bold text-text-secondary hover:bg-surface-hover cursor-pointer">Close</button>
            </div>

            <div className="p-3 rounded-xl bg-background border border-border space-y-2">
              <div className="text-xs font-bold flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5"><FiUserCheck /> Assign Area BDE</span>
                {selectedLead.state_name && (
                  <span className="text-[11px] font-normal text-text-secondary">
                    Area: {selectedLead.state_name}{selectedLead.district_name ? ` / ${selectedLead.district_name}` : ""}
                  </span>
                )}
              </div>
              <div className="flex gap-2 items-center">
                <select
                  value={bdeId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBdeId(id);
                    const found = (detailData?.eligible_bdes || []).find((b) => String(b._id) === String(id));
                    setBdeName(found ? found.full_name : "");
                  }}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs truncate"
                >
                  <option value="">-- Select BDE ({(detailData?.eligible_bdes || []).filter((b) => b.is_area_match).length} in EPC Area) --</option>
                  {(detailData?.eligible_bdes || []).map((b) => {
                    const stParts = String(b.state_name || "").split(",").map((s) => s.trim()).filter(Boolean);
                    const stateTag = stParts.length > 2 ? `Pan India (${stParts.length} states)` : stParts.join(", ");
                    return (
                      <option key={b._id} value={b._id}>
                        {b.is_area_match ? "★ [Area Match] " : ""}
                        {b.full_name}
                        {b.bde_code ? ` (${b.bde_code})` : ""}
                        {stateTag ? ` — ${stateTag}` : ""}
                      </option>
                    );
                  })}
                </select>
                <button type="button" onClick={handleAssignBde} className="px-3.5 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shrink-0 cursor-pointer">
                  {selectedLead.assigned_bde_name ? "Update BDE" : "Assign"}
                </button>
              </div>
            </div>

            {/* Linked Personal Offers (Synced with Offers Management -> Particular EPC Coupons) */}
            {((detailData?.linked_offers || []).length > 0 || (selectedLead.linked_coupons || []).length > 0) && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <span>Personal Coupons Already Sent / Linked</span>
                  <button
                    type="button"
                    onClick={() => navigate("/admin-panel/solar-shop/india/order-management-settings/offers?tab=particular_epc")}
                    className="text-[11px] underline cursor-pointer"
                  >
                    Open in Offers Management →
                  </button>
                </div>
                <div className="space-y-1.5">
                  {(detailData?.linked_offers || []).map((o) => {
                    const cs = o.claim_status || "sent";
                    const badgeClass =
                      cs === "claimed"
                        ? "bg-emerald-100 text-emerald-700"
                        : cs === "accepted"
                        ? "bg-purple-100 text-purple-700"
                        : cs === "expired"
                        ? "bg-amber-100 text-amber-700"
                        : cs === "disabled"
                        ? "bg-slate-100 text-slate-600"
                        : "bg-blue-100 text-blue-700";
                    const badgeLabel =
                      cs === "claimed"
                        ? "Order Placed / Claimed"
                        : cs === "accepted"
                        ? "Accepted by EPC (In Cart)"
                        : cs === "expired"
                        ? "Expired"
                        : cs === "disabled"
                        ? "Disabled"
                        : "Sent (Waiting for Accept)";
                    return (
                      <div key={o._id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-surface px-2.5 py-1.5 rounded-lg border border-emerald-200/70">
                        <span className="font-mono font-bold text-primary">{o.coupon_code}</span>
                        <span>{o.discount_type === "percent" ? `${o.discount_value}%` : `₹${o.discount_value}`} OFF</span>
                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${badgeClass}`}>{badgeLabel}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <form onSubmit={handleQuickOffer} className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-black text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                  <FiTag /> Personal EPC Offer Form (Auto-Populated from Cart)
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600/10 text-blue-700">
                  Synced with Offers Management
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Offer Name *</label>
                  <input
                    required
                    value={offerForm.offer_name}
                    onChange={(e) => setOfferForm({ ...offerForm, offer_name: e.target.value })}
                    placeholder="Personal Offer Name"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Coupon Code (Blank = Auto SK...)</label>
                  <input
                    value={offerForm.coupon_code}
                    onChange={(e) => setOfferForm({ ...offerForm, coupon_code: e.target.value.toUpperCase() })}
                    placeholder="Auto-generate SK..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs uppercase font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Discount Type</label>
                  <select value={offerForm.discount_type} onChange={(e) => setOfferForm({ ...offerForm, discount_type: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs">
                    <option value="flat">Flat &#8377;</option>
                    <option value="percent">Percent %</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Discount Value *</label>
                  <input required type="number" min="1" placeholder="e.g. 5000" value={offerForm.discount_value} onChange={(e) => setOfferForm({ ...offerForm, discount_value: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Max Cap (&#8377;)</label>
                  <input type="number" placeholder="Optional" value={offerForm.max_discount_cap} onChange={(e) => setOfferForm({ ...offerForm, max_discount_cap: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Validity (Days)</label>
                  <input type="number" min="1" value={offerForm.validity_days} onChange={(e) => setOfferForm({ ...offerForm, validity_days: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Order Type / Tier</label>
                  <select value={offerForm.order_tier} onChange={(e) => setOfferForm({ ...offerForm, order_tier: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs">
                    <option value="all">All Orders (Loose &amp; Bulk)</option>
                    <option value="loose">Loose Orders Only</option>
                    <option value="bulk_po">Bulk PO Orders Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Min Order Qty (Kits)</label>
                  <input type="number" min="1" value={offerForm.min_order_qty} onChange={(e) => setOfferForm({ ...offerForm, min_order_qty: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Single-Use Rule</label>
                  <select value={offerForm.single_use_scope} onChange={(e) => setOfferForm({ ...offerForm, single_use_scope: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs">
                    <option value="per_epc_per_kit">One use per EPC per kit</option>
                    <option value="per_offer_global">One use total (Global)</option>
                    <option value="per_order">One use per order</option>
                  </select>
                </div>
              </div>

              {(selectedLead.items || []).length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-text-secondary uppercase">Applicable Cart Kits (Target EPC):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(selectedLead.items || []).map((it, i) => {
                      const kid = String(it.kit_id || "");
                      const checked = kid && (offerForm.selected_kit_ids || []).includes(kid);
                      return (
                        <label key={i} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${checked ? "bg-primary/10 border-primary text-primary font-bold" : "bg-surface border-border text-text-secondary"}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(checked)}
                            onChange={(e) => {
                              if (!kid) return;
                              setOfferForm((prev) => ({
                                ...prev,
                                selected_kit_ids: e.target.checked
                                  ? [...new Set([...(prev.selected_kit_ids || []), kid])]
                                  : (prev.selected_kit_ids || []).filter((x) => x !== kid),
                              }));
                            }}
                          />
                          <span>{it.kit_name || "Solar Kit"} ({it.qty || 1} kits)</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  {[
                    { key: "whatsapp", label: "WhatsApp" },
                    { key: "email", label: "Email" },
                    { key: "platform_profile", label: "EPC Profile" }
                  ].map((ch) => (
                    <label key={ch.key} className="inline-flex items-center gap-1 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={(offerForm.send_channels || []).includes(ch.key)}
                        onChange={(e) =>
                          setOfferForm((prev) => ({
                            ...prev,
                            send_channels: e.target.checked
                              ? [...new Set([...(prev.send_channels || []), ch.key])]
                              : (prev.send_channels || []).filter((c) => c !== ch.key),
                          }))
                        }
                      />
                      <span>{ch.label}</span>
                    </label>
                  ))}
                  <label className="inline-flex items-center gap-1 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={offerForm.display_in_coupon_listing}
                      onChange={(e) => setOfferForm({ ...offerForm, display_in_coupon_listing: e.target.checked })}
                    />
                    <span>Show in Listing</span>
                  </label>
                </div>
                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer">
                  <FiSend size={12} /> Generate &amp; Send Personal Coupon
                </button>
              </div>
              {offerResult?.offer && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-1">
                  <div>Created Code: <strong>{offerResult.offer.coupon_code}</strong> &bull; {offerResult.whatsapp_preview}</div>
                  {offerResult.delivery_status && (
                    <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold">
                      <span className={offerResult.delivery_status.whatsapp?.sent ? "text-emerald-700" : "text-amber-700"}>
                        WhatsApp: {offerResult.delivery_status.whatsapp?.sent ? "Sent ✓" : `Skipped (${offerResult.delivery_status.whatsapp?.reason || "failed"})`}
                      </span>
                      <span className={offerResult.delivery_status.email?.sent ? "text-emerald-700" : "text-amber-700"}>
                        Email: {offerResult.delivery_status.email?.sent ? "Sent ✓" : `Skipped (${offerResult.delivery_status.email?.reason || "failed"})`}
                      </span>
                      {offerResult.delivery_status.platform_profile && (
                        <span className={offerResult.delivery_status.platform_profile?.sent ? "text-emerald-700" : "text-amber-700"}>
                          EPC Profile: {offerResult.delivery_status.platform_profile?.sent ? "Sent ✓" : `Skipped (${offerResult.delivery_status.platform_profile?.reason || "failed"})`}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </form>

            <form onSubmit={handleAddFollowup} className="p-3.5 rounded-xl bg-background border border-border space-y-2.5">
              <div className="text-xs font-bold flex items-center gap-1.5"><FiPhoneCall /> Log Sales Follow-up &amp; Update Status</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Channel</label>
                  <select value={followupForm.channel} onChange={(e) => setFollowupForm({ ...followupForm, channel: e.target.value })} className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs">
                    <option value="call">Call</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="remark">Remark</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Update Lead Status</label>
                  <select value={followupForm.new_status} onChange={(e) => setFollowupForm({ ...followupForm, new_status: e.target.value })} className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs">
                    <option value="">Auto (Contacted)</option>
                    <option value="contact_pending">Contact Pending</option>
                    <option value="contacted">Contacted</option>
                    <option value="offer_sent">Offer Sent</option>
                    <option value="checkout_initiated">Checkout Initiated</option>
                    <option value="lost">Lost</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-text-secondary mb-1">Next Follow-up Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    value={followupForm.next_followup_at}
                    onChange={(e) => setFollowupForm({ ...followupForm, next_followup_at: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Interested — Requested Discount",
                  "Callback Scheduled",
                  "Call Not Answered",
                  "Will Place Order Soon",
                  "Not Interested"
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setFollowupForm((prev) => ({ ...prev, remarks: preset }))}
                    className="px-2 py-0.5 rounded-full border border-border bg-surface hover:border-primary text-[10px] font-medium cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input required placeholder="Enter follow-up remarks or pick a quick preset above..." value={followupForm.remarks} onChange={(e) => setFollowupForm({ ...followupForm, remarks: e.target.value })} className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs" />
                <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shrink-0 cursor-pointer">Save &amp; Update</button>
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
