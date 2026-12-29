import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaShoppingCart, FaPhoneAlt, FaEnvelope, FaGift,
  FaCheckCircle, FaClock, FaSearch, FaSyncAlt, FaTimesCircle
} from "react-icons/fa";
import Button from "@/components/Button";
import Loader from "@/components/Loader";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL;
const MODULE_UNIQUE_ID = "ADM_ORDER_SETTINGS";

export default function ParticularEpcCouponsTab({
  stateFilterIds = [],
  clusterFilter = "",
  districtFilter = "",
  onCreatePersonalOffer,
  refreshTrigger = 0
}) {
  const [liveCarts, setLiveCarts] = useState([]);
  const [issuedCoupons, setIssuedCoupons] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [rule, setRule] = useState({ mode: "exact", order_count: 0 });
  const [customCount, setCustomCount] = useState("0");
  const [savingRule, setSavingRule] = useState(false);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({
        unique_id: MODULE_UNIQUE_ID,
        req_for: "view"
      });
      if (stateFilterIds.length > 0) params.set("state_ids", stateFilterIds.join(","));
      if (clusterFilter && clusterFilter !== "ALL") params.set("cluster_id", clusterFilter);
      if (districtFilter && districtFilter !== "ALL") params.set("district_id", districtFilter);
      if (search.trim()) params.set("search", search.trim());

      const [cartsRes, couponsRes] = await Promise.all([
        axios.get(`${API_URL}/solarshop/offers/live-epc-carts?${params.toString()}`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/solarshop/offers/particular-epc-coupons?unique_id=${MODULE_UNIQUE_ID}&req_for=view`, { headers: authHeaderObj() })
      ]);

      setLiveCarts(cartsRes.data?.data || []);
      if (cartsRes.data?.rule) {
        setRule(cartsRes.data.rule);
        setCustomCount(String(cartsRes.data.rule.order_count ?? 0));
      }
      setIssuedCoupons(couponsRes.data?.data || []);
    } catch (err) {
      console.error("Error loading particular EPC carts/coupons:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [stateFilterIds.join(","), clusterFilter, districtFilter, search]);

  useEffect(() => {
    fetchData(false);
  }, [fetchData]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      fetchData(true);
    }
  }, [refreshTrigger, fetchData]);

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        fetchData(true);
      }
    }, 6000);
    return () => clearInterval(id);
  }, [fetchData]);

  const handleRuleChange = async (nextRule) => {
    setSavingRule(true);
    try {
      const res = await axios.put(
        `${API_URL}/solarshop/offers/particular-epc-rule?unique_id=${MODULE_UNIQUE_ID}&req_for=edit`,
        nextRule,
        { headers: authHeaderObj() }
      );
      const saved = res.data?.data || nextRule;
      setRule(saved);
      setCustomCount(String(saved.order_count ?? 0));
      await fetchData(true);
    } catch (err) {
      console.error("Error updating particular EPC eligibility rule:", err);
    } finally {
      setSavingRule(false);
    }
  };

  const ruleSummaryText =
    rule.mode === "all"
      ? "All EPCs (No order limit)"
      : rule.mode === "up_to"
        ? `Range: 0 to ${rule.order_count} Order${rule.order_count === 1 ? "" : "s"}`
        : `Exact: ${rule.order_count} Order${rule.order_count === 1 ? "" : "s"} only`;

  const awaitingCarts = liveCarts.filter((r) => {
    if (typeof r.has_active_personal_offer === "boolean") {
      return !r.has_active_personal_offer;
    }
    return !(r.sent_coupons || []).some((o) => ["sent", "accepted"].includes(o.claim_status));
  });

  const kpis = {
    inCart: liveCarts.length,
    awaitingOffer: awaitingCarts.length,
    sentPending: issuedCoupons.filter((c) => c.claim_status === "sent").length,
    appliedAccepted: issuedCoupons.filter((c) => c.claim_status === "accepted").length,
    orderedClaimed: issuedCoupons.filter((c) => c.claim_status === "claimed").length
  };

  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          { label: "EPCs Added to Cart", val: kpis.inCart, tone: "text-primary" },
          { label: "Offer Not Sent Yet", val: kpis.awaitingOffer, tone: "text-amber-600" },
          { label: "Sent (Not Applied Yet)", val: kpis.sentPending, tone: "text-blue-600" },
          { label: "Applied / Accepted", val: kpis.appliedAccepted, tone: "text-purple-600" },
          { label: "Order Placed / Claimed", val: kpis.orderedClaimed, tone: "text-emerald-600" }
        ].map((card) => (
          <div key={card.label} className="bg-surface p-4 rounded-xl border border-border shadow-xs">
            <div className="text-[11px] font-bold text-text-secondary uppercase">{card.label}</div>
            <div className={`text-2xl font-black mt-1 ${card.tone}`}>{card.val}</div>
          </div>
        ))}
      </div>

      {/* Live EPC Carts Section */}
      <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-text-primary flex items-center gap-2">
              <FaShoppingCart className="text-primary" />
              Live EPCs with Kits in Cart ({awaitingCarts.length})
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              EPCs awaiting a personal offer ({ruleSummaryText}) appear here. Once an offer is sent, they move to the Issued list below until expired or claimed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-xs" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search EPC name, phone, email..."
                className="pl-8 pr-3 py-1.5 text-sm rounded-lg border border-border bg-surface text-text-primary focus:outline-none focus:border-primary w-64"
              />
            </div>
            <Button variant="secondary" onClick={() => fetchData(false)} leftIcon={<FaSyncAlt />}>
              Auto-Refreshing
            </Button>
          </div>
        </div>

        {/* Dynamic Eligibility Rule Control Bar */}
        <div className="px-6 py-3 bg-surface-hover/60 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wide">
              Eligibility Rule:
            </span>
            <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
              {[
                { id: "exact", label: "Exact (=)" },
                { id: "up_to", label: "Range (0–N)" },
                { id: "all", label: "All EPCs" }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={savingRule}
                  onClick={() => handleRuleChange({ ...rule, mode: m.id })}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    rule.mode === m.id
                      ? "bg-primary text-white"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {rule.mode !== "all" && (
              <div className="flex flex-wrap items-center gap-1.5 ml-1">
                {[0, 1, 2, 3].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={savingRule}
                    onClick={() => handleRuleChange({ ...rule, order_count: cnt })}
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors ${
                      Number(rule.order_count) === cnt
                        ? "bg-primary/15 border-primary text-primary"
                        : "bg-surface border-border text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {cnt === 0 ? "0 Orders" : `${rule.mode === "up_to" ? "≤ " : ""}${cnt} Order${cnt > 1 ? "s" : ""}`}
                  </button>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Math.max(0, Math.floor(Number(customCount) || 0));
                    handleRuleChange({ ...rule, order_count: parsed });
                  }}
                  className="inline-flex items-center gap-1 ml-1"
                >
                  <input
                    type="number"
                    min="0"
                    value={customCount}
                    onChange={(e) => setCustomCount(e.target.value)}
                    className="w-14 px-2 py-1 text-xs rounded-lg border border-border bg-surface text-text-primary focus:outline-none focus:border-primary"
                    aria-label="Custom order count"
                  />
                  <button
                    type="submit"
                    disabled={savingRule}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-border bg-surface hover:bg-surface-hover text-text-primary"
                  >
                    {savingRule ? "Saving..." : "Apply"}
                  </button>
                </form>
              </div>
            )}
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-primary/10 text-primary">
            {ruleSummaryText}
          </span>
        </div>

        {loading ? (
          <Loader text="Loading live EPC carts..." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase">
                  <th className="px-5 py-3">EPC Details</th>
                  <th className="px-5 py-3">Orders Placed</th>
                  <th className="px-5 py-3">Contact (Phone & Email)</th>
                  <th className="px-5 py-3">Kits in Cart</th>
                  <th className="px-5 py-3">Cart Value</th>
                  <th className="px-5 py-3">Personal Offer Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {awaitingCarts.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center py-8 text-text-secondary">
                      {liveCarts.length > 0
                        ? "All eligible EPC carts already have an active offer sent (see Issued Particular EPC Coupons below)."
                        : "No EPCs currently have items in their cart matching the selected filters and eligibility rule."}
                    </td>
                  </tr>
                ) : (
                  awaitingCarts.map((row) => {
                    const latestOffer = row.sent_coupons?.[0] || null;
                    return (
                      <tr key={row.epc_id} className="hover:bg-surface-hover/50 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-text-primary">{row.epc_name || "Unnamed EPC"}</div>
                          <div className="text-xs text-text-muted mt-0.5">
                            Updated: {row.updated_at ? new Date(row.updated_at).toLocaleString() : "—"}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                            Number(row.order_count || 0) === 0
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-blue-100 text-blue-700"
                          }`}>
                            {Number(row.order_count || 0)} {Number(row.order_count || 0) === 1 ? "Order" : "Orders"}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-text-primary">
                            <FaPhoneAlt className="text-primary" size={11} />
                            {row.whatsapp || "—"}
                          </div>
                          <div className="flex items-center gap-1.5 text-text-secondary">
                            <FaEnvelope size={11} />
                            {row.email || "—"}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="space-y-1">
                            {(row.cart_items || []).map((item, idx) => (
                              <div key={idx} className="text-xs bg-surface-hover px-2.5 py-1 rounded border border-border inline-flex items-center gap-2 mr-1.5">
                                <span className="font-semibold text-text-primary">{item.kit_name}</span>
                                {item.capacity_kw ? <span className="text-text-muted">({item.capacity_kw} kW)</span> : null}
                                <span className="px-1.5 py-0.2 bg-primary/10 text-primary rounded font-bold">Qty: {item.qty}</span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-text-primary">
                          ₹{Number(row.cart_subtotal || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="px-5 py-3.5">
                          {!latestOffer ? (
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                              Awaiting Offer
                            </span>
                          ) : latestOffer.claim_status === "claimed" || latestOffer.is_claimed ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
                                <FaCheckCircle size={10} /> Previous Claimed ({latestOffer.coupon_code})
                              </span>
                              <div className="text-[11px] text-text-muted">
                                {latestOffer.claimed_at ? new Date(latestOffer.claimed_at).toLocaleString() : ""}
                                {latestOffer.order_number ? ` • #${latestOffer.order_number}` : ""}
                              </div>
                            </div>
                          ) : latestOffer.claim_status === "expired" || latestOffer.claim_status === "disabled" ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">
                                <FaTimesCircle size={10} /> Previous {latestOffer.claim_status === "disabled" ? "Disabled" : "Expired"} ({latestOffer.coupon_code})
                              </span>
                              <div className="text-[11px] text-text-muted">
                                Ready for a new offer
                              </div>
                            </div>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                              Awaiting Offer
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Button
                            variant="primary"
                            leftIcon={<FaGift />}
                            onClick={() => onCreatePersonalOffer(row)}
                          >
                            Send Offer
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Issued & Claimed Particular EPC Coupons History */}
      <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border font-bold text-text-primary">
          Issued Particular EPC Coupons & Claim History ({issuedCoupons.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase">
                <th className="px-5 py-3">Coupon</th>
                <th className="px-5 py-3">Target EPC</th>
                <th className="px-5 py-3">Locked Kit(s)</th>
                <th className="px-5 py-3">Discount</th>
                <th className="px-5 py-3">Validity & Usage Limit</th>
                <th className="px-5 py-3">Claim Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {issuedCoupons.length === 0 ? (
                <tr>
                  <td colSpan="6" className="text-center py-6 text-text-secondary">
                    No personal EPC coupons have been issued yet.
                  </td>
                </tr>
              ) : (
                issuedCoupons.map((c) => (
                  <tr key={c._id} className="hover:bg-surface-hover/50">
                    <td className="px-5 py-3">
                      <div className="font-bold text-text-primary">{c.offer_name}</div>
                      <span className="inline-block mt-1 px-2 py-0.5 text-xs font-mono font-bold bg-primary-soft text-primary rounded border border-primary/20">
                        {c.coupon_code}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs">
                      {(c.target_epcs || []).map((e) => (
                        <div key={e._id}>
                          <div className="font-semibold text-text-primary">{e.name}</div>
                          <div className="text-text-muted">{e.whatsapp} • {e.email}</div>
                        </div>
                      ))}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      {(c.target_kits || []).length > 0
                        ? c.target_kits.map((k) => (
                            <span key={k._id} className="inline-block mr-1 mb-1 px-2 py-0.5 rounded bg-surface-hover border border-border">
                              {k.name}
                            </span>
                          ))
                        : <span className="text-text-muted italic">All Cart Kits</span>}
                    </td>
                    <td className="px-5 py-3 font-semibold">
                      {c.discount_type === "percent" ? `${c.discount_value}%` : `₹${c.discount_value}`} OFF
                    </td>
                    <td className="px-5 py-3 text-xs text-text-secondary">
                      <div>
                        {c.start_date ? new Date(c.start_date).toLocaleDateString() : "—"} → {c.end_date ? new Date(c.end_date).toLocaleDateString() : "—"}
                      </div>
                      <div className="text-text-muted mt-0.5">
                        Used: {c.total_used_count || 0} / {c.per_user_limit || 1} per EPC
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      {c.claim_status === "claimed" ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
                            <FaCheckCircle size={10} /> Order Placed / Claimed
                          </span>
                          <div className="text-[11px] text-text-muted mt-0.5">
                            {c.claimed_at ? new Date(c.claimed_at).toLocaleString() : ""}
                            {c.claimed_order_number ? ` • #${c.claimed_order_number}` : ""}
                          </div>
                        </div>
                      ) : c.claim_status === "accepted" ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-700">
                            <FaCheckCircle size={10} /> Accepted by EPC (In Cart)
                          </span>
                          <div className="text-[11px] text-text-muted mt-0.5">
                            {c.accepted_at ? new Date(c.accepted_at).toLocaleString() : ""}
                          </div>
                        </div>
                      ) : c.claim_status === "expired" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">
                          <FaTimesCircle size={10} /> Expired
                        </span>
                      ) : c.claim_status === "disabled" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                          <FaTimesCircle size={10} /> Disabled
                        </span>
                      ) : (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">
                            <FaClock size={10} /> Sent (Waiting for EPC Accept)
                          </span>
                          <div className="text-[11px] text-text-muted mt-0.5">
                            Pending claim in cart / checkout
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
