import React, { useState, useEffect } from "react";
import axiosInstance from "@/utils/axiosInstance";
import { useNavigate } from "react-router-dom";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import { FiCheckCircle, FiXCircle, FiClock, FiArrowRight, FiEye, FiX, FiPackage } from "react-icons/fi";
import { useLanguage } from "@/i18n/LanguageContext";

export default function EpcCartApprovalsTab() {
  const { t } = useLanguage();
  const [approvals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [remarksMap, setRemarksMap] = useState({});
  const [validityHours, setValidityHours] = useState(48);
  const [inspectReq, setInspectReq] = useState(null);
  const navigate = useNavigate();

  const loadApprovals = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/epc/cart-approvals");
      if (res.data?.success) setApprovals(res.data.approvals || []);
    } catch {
      // ignore
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useSmartAutoRefresh(["epcs", "orders", "notifications", "warehouses", "accounts"], () => {
    loadApprovals(true);
  });

  useEffect(() => {
    loadApprovals();
  }, []);

  const handleReview = async (id, decision) => {
    const trimmedRemarks = String(remarksMap[id] || "").trim();
    if (decision === "rejected" && !trimmedRemarks) {
      alert(t("ca_remarks_required"));
      return;
    }
    try {
      await axiosInstance.post(`/india/v1/shop/epc/cart-approvals/${id}/review`, {
        decision,
        remarks: trimmedRemarks || t("ca_default_approved"),
        validity_hours: validityHours,
      });
      await loadApprovals(true);
    } catch (err) {
      alert(err.response?.data?.message || t("ca_review_failed"));
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface p-5 rounded-2xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-text-primary">{t("ca_title")}</h2>
          <p className="text-xs text-text-secondary">{t("ca_subtitle")}</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-text-secondary">{t("ca_validity_hrs")}</span>
          <input
            type="number"
            min={1}
            max={720}
            value={validityHours}
            onChange={(e) => setValidityHours(Number(e.target.value) || 48)}
            className="w-20 px-2.5 py-1.5 rounded-xl border border-border bg-background text-xs font-bold"
          />
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-text-secondary">{t("ca_loading")}</div>
      ) : approvals.length === 0 ? (
        <div className="p-6 text-center text-xs text-text-secondary bg-surface rounded-2xl border border-border">
          {t("ca_empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {approvals.map((req) => (
            <div key={req._id} className="bg-surface p-4 rounded-2xl border border-border space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-text-primary">
                    {req.requested_by_name} &bull; {req.state_name} ({req.warehouse_name})
                  </h3>
                  <p className="text-xs text-text-secondary">
                    {t("ca_items_lbl")} {(req.cart_snapshot || []).length} &bull; {t("ca_total_lbl")} &#8377;{Number(req.pricing_snapshot?.grand_total || 0).toLocaleString("en-IN")} &bull; {t("ca_gstin_lbl")} {req.gst_snapshot?.gstin || "N/A"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectReq(req)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-primary/40 bg-primary/10 text-primary dark:text-info text-xs font-bold hover:bg-primary/20 transition cursor-pointer"
                  >
                    <FiEye size={13} /> {t("ca_view_cart_btn")}
                  </button>
                  <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                    req.status === "converted" ? "bg-indigo-100 text-indigo-700" :
                    req.status === "approved" ? "bg-emerald-100 text-emerald-700" :
                    req.status === "rejected" || req.status === "expired" ? "bg-red-100 text-red-700" :
                    "bg-amber-100 text-amber-700"
                  }`}>
                    {req.status === "converted" || req.status === "approved" ? <FiCheckCircle size={12} /> : req.status === "rejected" ? <FiXCircle size={12} /> : <FiClock size={12} />}
                    {req.status === "converted" ? t("ca_st_payment_done") : req.status}
                  </span>
                </div>
              </div>

              {req.status === "pending" && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                  <input
                    placeholder={t("ca_remarks_ph")}
                    value={remarksMap[req._id] || ""}
                    onChange={(e) => setRemarksMap({ ...remarksMap, [req._id]: e.target.value })}
                    className="flex-1 px-3 py-1.5 rounded-xl border border-border bg-background text-xs"
                  />
                  <button type="button" onClick={() => handleReview(req._id, "approved")} className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                    {t("ca_approve_btn")}
                  </button>
                  <button type="button" onClick={() => handleReview(req._id, "rejected")} className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer">
                    {t("ca_reject_btn")}
                  </button>
                </div>
              )}

              {req.status === "converted" && (() => {
                const paidByAdmin = req.converted_by_role === "epc_admin";
                const actorLabel = paidByAdmin ? t("ca_epc_admin") : t("ca_staff");
                const actorName = req.converted_by_name ? ` (${req.converted_by_name})` : "";
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300">
                        <FiCheckCircle size={13} />
                        {t("ca_checkout_done_by", { actor: `${actorLabel}${actorName}` })}
                        {req.converted_order_number ? t("ca_order_hash", { num: req.converted_order_number }) : ""}
                      </span>
                      {req.converted_at && (
                        <div className="text-[11px] text-text-muted">
                          {t("ca_completed_on", { date: new Date(req.converted_at).toLocaleString("en-IN") })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300 text-xs font-bold cursor-not-allowed opacity-80"
                    >
                      <FiCheckCircle size={12} />
                      {paidByAdmin ? t("ca_done_by_admin") : t("ca_done_by_staff")}
                    </button>
                  </div>
                );
              })()}

              {req.status === "approved" && (() => {
                const isExpired = req.expires_at && new Date(req.expires_at) < new Date();
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
                    <span className={isExpired ? "text-red-600 font-semibold" : "text-text-secondary"}>
                      {isExpired
                        ? t("ca_expired_on", { date: new Date(req.expires_at).toLocaleString() })
                        : t("ca_valid_until", { date: req.expires_at ? new Date(req.expires_at).toLocaleString() : "—" })}
                    </span>
                    {isExpired ? (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300 text-xs font-bold cursor-not-allowed opacity-80"
                      >
                        {t("ca_approval_expired")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(`/checkout?approval_id=${req._id}`)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                      >
                        {t("ca_proceed_pay")} <FiArrowRight size={12} />
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      {/* Cart Inspection Modal */}
      {inspectReq && (() => {
        const items = Array.isArray(inspectReq.cart_snapshot) ? inspectReq.cart_snapshot : [];
        const ps = inspectReq.pricing_snapshot || {};
        const computedItemsTotal = items.reduce((sum, item) => {
          const qty = Number(item.qty || item.quantity || 1);
          const unitRate = Number(item.ourPrice || item.finalPrice || item.price || item.unitPrice || item.selling_price_inr || 0);
          const delivery = Number(item.delivery_cost || 0);
          return sum + qty * unitRate + delivery;
        }, 0);
        const grandTotal = Number(ps.grand_total || computedItemsTotal || 0);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-surface-hover/50">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-primary/10 text-primary">
                    <FiPackage size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-text-primary">{t("ca_modal_title")}</h3>
                    <p className="text-xs text-text-secondary">
                      {t("ca_requested_by")} <span className="font-bold text-text-primary">{inspectReq.requested_by_name}</span> &bull; {inspectReq.state_name} ({inspectReq.warehouse_name})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectReq(null)}
                  className="p-2 rounded-xl hover:bg-surface-hover text-text-secondary cursor-pointer"
                >
                  <FiX size={18} />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {/* GST & Warehouse Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-background border border-border">
                    <span className="text-text-muted block">{t("ca_col_del_state_wh")}</span>
                    <span className="font-bold text-text-primary">{inspectReq.state_name} &bull; {inspectReq.warehouse_name}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-background border border-border">
                    <span className="text-text-muted block">{t("ca_col_wh_gstin")}</span>
                    <span className="font-bold text-text-primary font-mono">{inspectReq.gst_snapshot?.gstin || "N/A"}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-background border border-border">
                    <span className="text-text-muted block">{t("ca_col_submitted_at")}</span>
                    <span className="font-bold text-text-primary">
                      {inspectReq.createdAt ? new Date(inspectReq.createdAt).toLocaleString("en-IN") : "—"}
                    </span>
                  </div>
                </div>

                {/* Kit & Rate Table */}
                <div className="border border-border rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-hover text-text-secondary uppercase text-[11px]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-bold">{t("ca_th_kit")}</th>
                        <th className="px-3.5 py-2.5 font-bold">{t("ca_th_tier_spec")}</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">{t("ca_th_qty")}</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">{t("ca_th_mkt_rate")}</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">{t("ca_th_our_rate")}</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">{t("ca_th_freight")}</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">{t("ca_th_line_total")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {items.map((item, idx) => {
                        const qty = Number(item.qty || item.quantity || 1);
                        const unitRate = Number(item.ourPrice || item.finalPrice || item.price || item.unitPrice || item.selling_price_inr || 0);
                        const marketRate = Number(item.marketPrice || unitRate);
                        const freight = Number(item.delivery_cost || 0);
                        const lineTotal = qty * unitRate + freight;
                        const kitTitle = item.kitName || item.name || item.title || `Solar Kit #${idx + 1}`;
                        const cap = item.capacityKW || item.capacity_kw;
                        return (
                          <tr key={item.cartItemId || item.id || idx} className="hover:bg-surface-hover/40">
                            <td className="px-3.5 py-2.5">
                              <div className="font-bold text-text-primary">{kitTitle}</div>
                              {item.systemType && <div className="text-[11px] text-text-muted">{item.systemType}</div>}
                            </td>
                            <td className="px-3.5 py-2.5 text-text-secondary">
                              {item.productTier || t("ca_std_tier")}{cap ? ` • ${cap} kW` : ""}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-text-primary">{qty}</td>
                            <td className="px-3.5 py-2.5 text-right text-text-muted line-through">
                              &#8377;{marketRate.toLocaleString("en-IN")}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-primary dark:text-info">
                              &#8377;{unitRate.toLocaleString("en-IN")}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-text-secondary">
                              {freight > 0 ? `₹${freight.toLocaleString("en-IN")}` : t("ca_free")}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-black text-text-primary">
                              &#8377;{lineTotal.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Financial Totals */}
                <div className="p-4 rounded-xl bg-background border border-border flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex flex-wrap gap-5">
                    {ps.subtotal_excl_gst > 0 && (
                      <div>
                        <span className="text-text-muted block">{t("ca_sub_excl_gst")}</span>
                        <span className="font-bold text-text-primary">&#8377;{Number(ps.subtotal_excl_gst).toLocaleString("en-IN")}</span>
                      </div>
                    )}
                    {ps.gst_amount > 0 && (
                      <div>
                        <span className="text-text-muted block">{t("ca_gst_lbl", { rate: ps.gst_rate || 5 })}</span>
                        <span className="font-bold text-text-primary">&#8377;{Number(ps.gst_amount).toLocaleString("en-IN")}</span>
                      </div>
                    )}
                    {ps.total_savings > 0 && (
                      <div>
                        <span className="text-text-muted block">{t("ca_total_savings")}</span>
                        <span className="font-bold text-emerald-600">&#8377;{Number(ps.total_savings).toLocaleString("en-IN")}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="text-text-muted block">{t("ca_grand_total")}</span>
                    <span className="text-lg font-black text-primary dark:text-info">&#8377;{grandTotal.toLocaleString("en-IN")}</span>
                  </div>
                </div>
              </div>

              {/* Modal Footer Actions */}
              {inspectReq.status === "converted" && (
                <div className="px-5 py-3.5 border-t border-border bg-indigo-50/70 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300">
                    <FiCheckCircle size={14} />
                    {t("ca_checkout_done_by", {
                      actor: `${inspectReq.converted_by_role === "epc_admin" ? t("ca_epc_admin") : t("ca_staff")}${inspectReq.converted_by_name ? ` (${inspectReq.converted_by_name})` : ""}`,
                    })}
                    {inspectReq.converted_order_number ? t("ca_order_hash", { num: inspectReq.converted_order_number }) : ""}
                  </span>
                  <span className="text-[11px] text-text-muted">
                    {inspectReq.converted_at ? new Date(inspectReq.converted_at).toLocaleString("en-IN") : ""}
                  </span>
                </div>
              )}

              {inspectReq.status === "pending" && (
                <div className="px-5 py-3.5 border-t border-border bg-surface-hover/50 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    placeholder={t("ca_remarks_req_ph")}
                    value={remarksMap[inspectReq._id] || ""}
                    onChange={(e) => setRemarksMap({ ...remarksMap, [inspectReq._id]: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-xl border border-border bg-background text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await handleReview(inspectReq._id, "approved");
                      setInspectReq(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {t("ca_approve_btn")}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = String(remarksMap[inspectReq._id] || "").trim();
                      if (!r) {
                        alert(t("ca_remarks_required"));
                        return;
                      }
                      await handleReview(inspectReq._id, "rejected");
                      setInspectReq(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {t("ca_reject_btn")}
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
