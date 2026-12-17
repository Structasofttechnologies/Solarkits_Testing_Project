import React, { useState, useEffect } from "react";
import {
  FaCoins,
  FaSyncAlt,
  FaExclamationTriangle,
  FaCheckCircle,
  FaSlidersH,
  FaRedo,
  FaWhatsapp,
  FaPlusCircle,
  FaExternalLinkAlt,
  FaCreditCard,
  FaClock,
  FaTimesCircle
} from "react-icons/fa";
import { getQuotas, updateQuotaConfig, resetQuotaUsage, getQuotaCreditRequests, reviewQuotaCreditRequest } from "../../api/emailManagementApi";
import ProviderQuotaCards from "../../components/email/ProviderQuotaCards";
import { marketingHttp } from "../marketing/services/marketingApi";

export default function QuotaManagement() {
  const [quotas, setQuotas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [editingQuota, setEditingQuota] = useState(null);
  const [totalCapInput, setTotalCapInput] = useState("");
  const [leadAllocInput, setLeadAllocInput] = useState("");
  const [epcAllocInput, setEpcAllocInput] = useState("");
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [savingSplit, setSavingSplit] = useState(false);
  const [waQuota, setWaQuota] = useState(null);
  const [waTopupAmount, setWaTopupAmount] = useState("1000");
  const [waTopupNote, setWaTopupNote] = useState("Meta WhatsApp Credits Top-Up");
  const [waLimitInput, setWaLimitInput] = useState("0");
  const [waDailyLimitInput, setWaDailyLimitInput] = useState("0");
  const [waSplitEnabled, setWaSplitEnabled] = useState(false);
  const [waEpcAllocInput, setWaEpcAllocInput] = useState("0");
  const [waLeadAllocInput, setWaLeadAllocInput] = useState("0");
  const [waTopupUrlInput, setWaTopupUrlInput] = useState("https://business.facebook.com/billing_hub/accounts");
  const [waSaving, setWaSaving] = useState(false);
  const [waPack, setWaPack] = useState("5000");
  const [creditRequests, setCreditRequests] = useState([]);
  const [reviewDrafts, setReviewDrafts] = useState({});
  const [reviewingId, setReviewingId] = useState(null);
  const [form, setForm] = useState({
    daily_limit: "",
    monthly_limit: "",
    low_quota_threshold: "",
    reset_period: "monthly",
    plan_tier: "free",
    topup_url: "",
    plan_name: ""
  });

  const fetchQuotas = async () => {
    try {
      setLoading(true);
      const res = await getQuotas();
      if (res?.success) {
        const list = res.data || [];
        setQuotas(list);
        const primary =
          list.find((c) => c.is_primary_active || (c.is_default && c.is_configured)) ||
          list.find((c) => c.provider === "resend") ||
          list[0];
        if (primary) {
          setTotalCapInput(String(primary.global_monthly_limit ?? primary.monthly?.limit ?? 0));
          setLeadAllocInput(String(primary.panel_allocations?.lead_marketing?.allocated_limit ?? 0));
          setEpcAllocInput(String(primary.panel_allocations?.epc_marketing?.allocated_limit ?? 0));
          setSplitEnabled(Boolean(primary.is_panel_split_enabled));
        }
      }
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
    try {
      const reqRes = await getQuotaCreditRequests();
      if (reqRes?.success) {
        const reqList = reqRes.data || [];
        setCreditRequests(reqList);
        const drafts = {};
        reqList.forEach((r) => {
          const rid = r._id || r.id;
          drafts[rid] = {
            approved_credits: String(r.requested_credits || 0),
            admin_note: ""
          };
        });
        setReviewDrafts(drafts);
      }
    } catch (_) {
      // Optional credit requests
    }
    try {
      const wRes = await marketingHttp.get("/whatsapp-quota");
      if (wRes.data?.success && wRes.data?.data) {
        const wq = wRes.data.data;
        setWaQuota(wq);
        setWaLimitInput(String(wq.allocated_limit ?? 0));
        setWaDailyLimitInput(String(wq.daily_limit ?? 0));
        setWaSplitEnabled(Boolean(wq.is_panel_split_enabled));
        setWaEpcAllocInput(String(wq.panel_allocations?.epc_marketing?.allocated_limit ?? 0));
        setWaLeadAllocInput(String(wq.panel_allocations?.lead_marketing?.allocated_limit ?? 0));
        const safeWaUrl = (wq.topup_url && !/example\.com/i.test(wq.topup_url)) ? wq.topup_url : "https://business.facebook.com/billing_hub/accounts";
        setWaTopupUrlInput(safeWaUrl);
      }
    } catch (_) {
      // Optional WhatsApp quota
    }
  };

  const handleWaTopUp = async (e) => {
    e.preventDefault();
    const amt = Number(waTopupAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setMessage({ type: "error", text: "Valid positive WhatsApp top-up credits required." });
      return;
    }
    try {
      setWaSaving(true);
      const res = await marketingHttp.post("/whatsapp-quota/topup", { amount: amt, note: waTopupNote });
      if (res.data?.success) {
        setWaQuota(res.data.data);
        setWaLimitInput(String(res.data.data.allocated_limit ?? 0));
        setMessage({ type: "success", text: res.data.message });
      }
    } catch (err) {
      setMessage({ type: "error", text: err?.response?.data?.message || err.message });
    } finally {
      setWaSaving(false);
    }
  };

  const handleWaConfigSave = async (e) => {
    e.preventDefault();
    const totalWa = Math.max(0, Number(waLimitInput || 0));
    const epcWa = Math.max(0, Number(waEpcAllocInput || 0));
    const leadWa = Math.max(0, Number(waLeadAllocInput || 0));
    if (waSplitEnabled && totalWa > 0 && epcWa + leadWa > totalWa) {
      setMessage({
        type: "error",
        text: `WhatsApp EPC (${epcWa.toLocaleString()}) + Lead (${leadWa.toLocaleString()}) cannot exceed total limit (${totalWa.toLocaleString()}).`
      });
      return;
    }
    try {
      setWaSaving(true);
      const res = await marketingHttp.put("/whatsapp-quota/config", {
        allocated_limit: totalWa,
        monthly_limit: totalWa,
        daily_limit: Math.max(0, Number(waDailyLimitInput || 0)),
        is_panel_split_enabled: waSplitEnabled,
        panel_allocations: {
          epc_marketing: { allocated_limit: epcWa },
          lead_marketing: { allocated_limit: leadWa }
        },
        topup_url: waTopupUrlInput
      });
      if (res.data?.success) {
        setWaQuota(res.data.data);
        setMessage({ type: "success", text: "WhatsApp quota config & panel split updated." });
      }
    } catch (err) {
      setMessage({ type: "error", text: err?.response?.data?.message || err.message });
    } finally {
      setWaSaving(false);
    }
  };

  useEffect(() => {
    fetchQuotas();
  }, []);

  const openEdit = (q) => {
    setEditingQuota(q);
    setForm({
      daily_limit: q.daily?.limit ?? q.daily_limit ?? 0,
      monthly_limit: q.monthly?.limit ?? q.monthly_limit ?? q.allocated_limit ?? 0,
      low_quota_threshold: q.low_quota_threshold ?? 20,
      reset_period: q.reset_period || "monthly",
      plan_tier: q.plan_tier || "free",
      topup_url: q.topup_url || "",
      plan_name: q.plan_name || ""
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const res = await updateQuotaConfig(editingQuota.provider, form);
      if (res.success) {
        setMessage({ type: "success", text: `Quota limits updated for ${editingQuota.provider_name}.` });
        setEditingQuota(null);
        fetchQuotas();
      }
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const handleReset = async (provider, name) => {
    if (!window.confirm(`Are you sure you want to reset the usage counter for ${name}?`)) return;
    try {
      const res = await resetQuotaUsage(provider);
      if (res.success) {
        setMessage({ type: "success", text: `Usage counter for ${name} reset to 0.` });
        fetchQuotas();
      }
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const activePrimary =
    quotas.find((c) => c.is_primary_active || (c.is_default && c.is_configured)) ||
    quotas.find((c) => c.provider === "resend") ||
    quotas[0];

  const pendingRequests = creditRequests.filter((r) => r.status === "pending");

  const handleReviewRequest = async (reqId, action) => {
    const draft = reviewDrafts[reqId] || {};
    try {
      setReviewingId(reqId);
      const res = await reviewQuotaCreditRequest(reqId, {
        action,
        approved_credits: action === "approve" ? Number(draft.approved_credits || 0) : undefined,
        admin_note: draft.admin_note || ""
      });
      if (res?.success) {
        setMessage({ type: "success", text: res.message || `Request ${action}d.` });
        await fetchQuotas();
      } else {
        setMessage({ type: "error", text: res?.message || `Failed to ${action} request.` });
      }
    } catch (err) {
      setMessage({ type: "error", text: err?.response?.data?.message || err.message || `Failed to ${action} request.` });
    } finally {
      setReviewingId(null);
    }
  };

  const handleSaveSplit = async (e) => {
    e.preventDefault();
    if (!activePrimary?.provider) return;
    const totalCap = Math.max(0, Number(totalCapInput || 0));
    const lmAlloc = Math.max(0, Number(leadAllocInput || 0));
    const epcAlloc = Math.max(0, Number(epcAllocInput || 0));
    if (totalCap > 0 && lmAlloc + epcAlloc > totalCap) {
      setMessage({
        type: "error",
        text: `Lead Marketing (${lmAlloc.toLocaleString()}) + EPC Marketing (${epcAlloc.toLocaleString()}) cannot exceed total limit (${totalCap.toLocaleString()}).`
      });
      return;
    }
    try {
      setSavingSplit(true);
      const res = await updateQuotaConfig(activePrimary.provider, {
        is_panel_split_enabled: splitEnabled,
        panel_allocations: {
          lead_marketing: { allocated_limit: lmAlloc },
          epc_marketing: { allocated_limit: epcAlloc }
        }
      });
      if (res?.success) {
        setMessage({ type: "success", text: `Panel quota split saved for ${activePrimary.provider_name}.` });
        await fetchQuotas();
      } else {
        setMessage({ type: "error", text: res?.message || "Failed to save panel quota split." });
      }
    } catch (err) {
      setMessage({ type: "error", text: err?.response?.data?.message || err.message || "Failed to save panel quota split." });
    } finally {
      setSavingSplit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Email Quota & Consumption Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor real-time remaining sending credits, set low-quota trigger thresholds, and audit period cycles.
          </p>
        </div>
        <button
          onClick={fetchQuotas}
          className="flex items-center gap-2 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition"
        >
          <FaSyncAlt className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          Refresh Quotas
        </button>
      </div>

      {/* Message Banner */}
      {message && (
        <div
          className={`p-4 rounded-xl text-xs font-semibold flex items-center justify-between ${message.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-red-50 text-red-800 border border-red-200"
            }`}
        >
          <span>{message.text}</span>
          <button onClick={() => setMessage(null)} className="text-slate-400 hover:text-slate-600">×</button>
        </div>
      )}

      {/* Panel Credit Requests (Admin Approval) */}
      {creditRequests.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                Panel Credit Requests (Email &amp; WhatsApp)
                {pendingRequests.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-extrabold">
                    {pendingRequests.length} Pending
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                Approve or reject Email and WhatsApp (Meta) credit allocation requests submitted from EPC Marketing or Lead Marketing panels.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {creditRequests.slice(0, 10).map((req) => {
              const rid = req._id || req.id;
              const draft = reviewDrafts[rid] || { approved_credits: String(req.requested_credits || 0), admin_note: "" };
              const isPending = req.status === "pending";
              const panelName = req.panel === "epc_marketing" ? "EPC Marketing Panel" : "Lead Marketing Panel";
              return (
                <div
                  key={rid}
                  className={`p-4 rounded-xl border ${
                    isPending ? "border-amber-200 bg-amber-50/40" : "border-slate-200 bg-slate-50/50"
                  } flex flex-col lg:flex-row lg:items-center justify-between gap-3`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        req.panel === "epc_marketing"
                          ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                          : "bg-teal-50 text-teal-700 border-teal-200"
                      }`}>
                        {panelName}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        req.channel === "whatsapp"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }`}>
                        {req.channel === "whatsapp" ? "WhatsApp (Meta)" : "Email"}
                      </span>
                      <span className="text-xs font-black text-slate-900">
                        Requested: +{Number(req.requested_credits || 0).toLocaleString()} credits
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ({String(req.provider || "resend").toUpperCase()})
                      </span>
                      {!isPending && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          req.status === "approved"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}>
                          {req.status === "approved" ? <FaCheckCircle className="w-2.5 h-2.5" /> : <FaTimesCircle className="w-2.5 h-2.5" />}
                          {req.status === "approved"
                            ? `Approved (+${Number(req.approved_credits || 0).toLocaleString()})`
                            : "Rejected"}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600">
                      {req.reason ? `Reason: "${req.reason}"` : "No reason provided"}
                      {req.requested_by?.name || req.requested_by?.email ? (
                        <span className="text-slate-400">
                          {" "}• By {req.requested_by.name || req.requested_by.email}
                        </span>
                      ) : null}
                      {req.created_at ? (
                        <span className="text-slate-400">
                          {" "}• {new Date(req.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                      ) : null}
                    </div>
                    {!isPending && req.admin_note && (
                      <div className="text-[11px] text-indigo-700 font-semibold">
                        Admin Note: {req.admin_note}
                      </div>
                    )}
                  </div>

                  {isPending && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min="1"
                        value={draft.approved_credits}
                        onChange={(e) =>
                          setReviewDrafts((prev) => ({
                            ...prev,
                            [rid]: { ...draft, approved_credits: e.target.value }
                          }))
                        }
                        className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                        title="Credits to allocate"
                      />
                      <input
                        type="text"
                        value={draft.admin_note}
                        onChange={(e) =>
                          setReviewDrafts((prev) => ({
                            ...prev,
                            [rid]: { ...draft, admin_note: e.target.value }
                          }))
                        }
                        placeholder="Optional note..."
                        className="w-40 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="button"
                        disabled={reviewingId === rid}
                        onClick={() => handleReviewRequest(rid, "approve")}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <FaCheckCircle className="w-3 h-3" />
                        {reviewingId === rid ? "Working..." : "Approve & Allocate"}
                      </button>
                      <button
                        type="button"
                        disabled={reviewingId === rid}
                        onClick={() => handleReviewRequest(rid, "reject")}
                        className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <FaTimesCircle className="w-3 h-3" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Panel-Wise Quota Split & Analytics */}
      {activePrimary && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Panel-Wise Email Quota Allocation &amp; Analytics ({activePrimary.provider_name})
              </h3>
              <p className="text-xs text-slate-500">
                Allocate purchased {activePrimary.provider_name} credits separately between Lead Marketing and EPC Marketing. Each panel tracks its own usage and stops with a pop-up when exhausted.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={splitEnabled}
                onChange={(e) => setSplitEnabled(e.target.checked)}
                className="rounded text-blue-600"
              />
              <span>Enforce Panel Quota Split</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { key: "lead_marketing", title: "Lead Marketing Panel", badge: "bg-teal-50 text-teal-700 border-teal-200" },
              { key: "epc_marketing", title: "EPC Marketing Panel", badge: "bg-indigo-50 text-indigo-700 border-indigo-200" }
            ].map((p) => {
              const pData = activePrimary.panel_allocations?.[p.key] || {
                allocated_limit: 0,
                used_count: 0,
                remaining_count: 0,
                today_used: 0
              };
              return (
                <div key={p.key} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${p.badge}`}>
                      {p.title}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      Today: {(pData.today_used || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                    <div className="bg-white p-2 rounded-lg border border-slate-200">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Allocated</div>
                      <div className="text-sm font-black text-slate-900">{(pData.allocated_limit || 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white p-2 rounded-lg border border-slate-200">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Used</div>
                      <div className="text-sm font-black text-amber-600">{(pData.used_count || 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white p-2 rounded-lg border border-slate-200">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Remaining</div>
                      <div className={`text-sm font-black ${splitEnabled && (pData.remaining_count || 0) <= 0 ? "text-rose-600" : "text-emerald-600"}`}>
                        {(pData.remaining_count || 0).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSaveSplit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-2 border-t border-slate-100">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Total Purchased Credits (Fixed)</label>
              <input
                type="number"
                value={totalCapInput}
                readOnly
                disabled
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-slate-500 text-xs font-bold cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-teal-700 mb-1">Lead Marketing Quota</label>
              <input
                type="number"
                min="0"
                value={leadAllocInput}
                onChange={(e) => setLeadAllocInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-indigo-700 mb-1">EPC Marketing Quota</label>
              <input
                type="number"
                min="0"
                value={epcAllocInput}
                onChange={(e) => setEpcAllocInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              />
            </div>
            <button
              type="submit"
              disabled={savingSplit}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {savingSplit ? "Saving..." : "Save Quota Split"}
            </button>
          </form>
        </div>
      )}

      {/* Live Quota Cards */}
      <ProviderQuotaCards
        providers={quotas}
        onAdjustQuota={openEdit}
        onResetUsage={handleReset}
      />

      {/* Edit Quota Limit Modal */}
      {editingQuota && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-base text-slate-900">
                Adjust Quota: {editingQuota.provider_name}
              </h3>
              <button onClick={() => setEditingQuota(null)} className="text-slate-400 hover:text-slate-600">×</button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              {editingQuota.provider === "resend" && (
                <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5">
                  <div className="font-bold text-blue-900 text-[11px]">Quick Resend Plan Presets</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "Free (100/d • 3k/mo)", plan_name: "Resend Free Plan (100/day • 3,000/month)", plan_tier: "free", daily_limit: 100, monthly_limit: 3000, low_quota_threshold: 20 },
                      { label: "Pro (50k/mo)", plan_name: "Resend Pro Plan (50,000/month)", plan_tier: "paid", daily_limit: 0, monthly_limit: 50000, low_quota_threshold: 1000 },
                      { label: "Scale (100k/mo)", plan_name: "Resend Scale Plan (100,000/month)", plan_tier: "paid", daily_limit: 0, monthly_limit: 100000, low_quota_threshold: 2000 }
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            plan_name: preset.plan_name,
                            plan_tier: preset.plan_tier,
                            daily_limit: preset.daily_limit,
                            monthly_limit: preset.monthly_limit,
                            low_quota_threshold: preset.low_quota_threshold,
                            reset_period: "monthly"
                          }))
                        }
                        className="px-2 py-1 rounded-lg bg-white hover:bg-blue-100 border border-blue-200 text-blue-800 font-semibold text-[11px] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Plan Label</label>
                <input
                  type="text"
                  value={form.plan_name}
                  onChange={(e) => setForm({ ...form, plan_name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Daily Limit (24h)</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={form.daily_limit}
                    onChange={(e) => setForm({ ...form, daily_limit: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Monthly Limit</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={form.monthly_limit}
                    onChange={(e) => setForm({ ...form, monthly_limit: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Low Quota Alert Threshold</label>
                <input
                  type="number"
                  required
                  value={form.low_quota_threshold}
                  onChange={(e) => setForm({ ...form, low_quota_threshold: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Top-Up / Billing Website URL</label>
                <input
                  type="url"
                  value={form.topup_url}
                  onChange={(e) => setForm({ ...form, topup_url: e.target.value })}
                  placeholder="https://resend.com/settings/billing"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Active Plan Mode</label>
                  <select
                    value={form.plan_tier}
                    onChange={(e) => setForm({ ...form, plan_tier: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="free">Free / Sandbox Plan</option>
                    <option value="paid">Paid / Upgraded Plan</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Reset Period</label>
                  <select
                    value={form.reset_period}
                    onChange={(e) => setForm({ ...form, reset_period: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="rolling_24h">Rolling 24h</option>
                    <option value="unlimited">Unlimited / Manual</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingQuota(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 shadow-md transition"
                >
                  Save Limit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin-Only WhatsApp Quota & Top-Up Management */}
      {waQuota && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <FaWhatsapp className="text-emerald-600" /> WhatsApp Quota &amp; Credits Management (Admin)
              </h3>
              <p className="text-xs text-slate-500">
                Allocated: <strong>{waQuota.allocated_limit > 0 ? waQuota.allocated_limit.toLocaleString() : "Unlimited"}</strong> • Used This Period:{" "}
                <strong>{(waQuota.used_this_period ?? 0).toLocaleString()}</strong> • Remaining:{" "}
                <strong>{waQuota.remaining_credits !== null ? waQuota.remaining_credits.toLocaleString() : "Unlimited"}</strong>
              </p>
            </div>
            <button
              type="button"
              disabled={waSaving}
              onClick={async () => {
                if (!window.confirm("Reset WhatsApp period usage counter?")) return;
                setWaSaving(true);
                try {
                  const res = await marketingHttp.post("/whatsapp-quota/reset");
                  if (res.data?.success) {
                    setWaQuota(res.data.data);
                    setMessage({ type: "success", text: res.data.message });
                  }
                } finally {
                  setWaSaving(false);
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5"
            >
              <FaRedo className="w-3 h-3" /> Reset WA Period
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form onSubmit={handleWaTopUp} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="text-xs font-bold text-slate-800">Record Purchased Meta WhatsApp Credits (Top-Up)</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="1"
                  value={waTopupAmount}
                  onChange={(e) => setWaTopupAmount(e.target.value)}
                  placeholder="Credits e.g. 5000"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                />
                <input
                  type="text"
                  value={waTopupNote}
                  onChange={(e) => setWaTopupNote(e.target.value)}
                  placeholder="Reference / Payment note"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={waSaving}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FaPlusCircle /> {waSaving ? "Adding..." : "Add WhatsApp Top-Up"}
              </button>
            </form>

            <form onSubmit={handleWaConfigSave} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">WhatsApp Limits, Panel Split &amp; Meta Billing URL</div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waSplitEnabled}
                    onChange={(e) => setWaSplitEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Panel Split
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Monthly / Total Limit (0 = Unlimited)</label>
                  <input
                    type="number"
                    min="0"
                    value={waLimitInput}
                    onChange={(e) => setWaLimitInput(e.target.value)}
                    placeholder="Total Limit (0 = Unlimited)"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Daily Cap (0 = Unlimited)</label>
                  <input
                    type="number"
                    min="0"
                    value={waDailyLimitInput}
                    onChange={(e) => setWaDailyLimitInput(e.target.value)}
                    placeholder="Daily Limit"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  />
                </div>
              </div>
              {waSplitEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">EPC Marketing Allocation</label>
                    <input
                      type="number"
                      min="0"
                      value={waEpcAllocInput}
                      onChange={(e) => setWaEpcAllocInput(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Lead Marketing Allocation</label>
                    <input
                      type="number"
                      min="0"
                      value={waLeadAllocInput}
                      onChange={(e) => setWaLeadAllocInput(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                    />
                  </div>
                </div>
              )}
              <input
                type="url"
                value={waTopupUrlInput}
                onChange={(e) => setWaTopupUrlInput(e.target.value)}
                placeholder="Meta Billing URL"
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs"
              />
              <button
                type="submit"
                disabled={waSaving}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                Save WhatsApp Config
              </button>
            </form>
          </div>

          {/* Direct Meta Billing Payment Card (Moved to Admin Panel) */}
          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                <FaCreditCard className="text-emerald-600" /> Buy WhatsApp Credits via Meta Billing (Official Meta Payment)
              </div>
              <span className="text-[11px] text-slate-500">Selected: {Number(waPack).toLocaleString()} messages</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { val: "1000", label: "1,000 Messages" },
                  { val: "5000", label: "5,000 Messages" },
                  { val: "10000", label: "10,000 Messages" },
                  { val: "25000", label: "25,000 Messages" }
                ].map((pack) => (
                  <button
                    key={pack.val}
                    type="button"
                    onClick={() => setWaPack(pack.val)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                      waPack === pack.val
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-slate-700 border-slate-200"
                    }`}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>
              <a
                href={
                  (waQuota.topup_url && !/example\.com/i.test(waQuota.topup_url))
                    ? waQuota.topup_url
                    : (waTopupUrlInput && !/example\.com/i.test(waTopupUrlInput))
                    ? waTopupUrlInput
                    : "https://business.facebook.com/billing_hub/accounts"
                }
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FaExternalLinkAlt className="w-3 h-3" /> Proceed to Meta Payment
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
