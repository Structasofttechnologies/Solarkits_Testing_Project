import React, { useState, useEffect } from "react";
import {
  FaCoins,
  FaSyncAlt,
  FaExclamationTriangle,
  FaCheckCircle,
  FaSlidersH,
  FaRedo
} from "react-icons/fa";
import { getQuotas, updateQuotaConfig, resetQuotaUsage } from "../../api/emailManagementApi";
import ProviderQuotaCards from "../../components/email/ProviderQuotaCards";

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
    </div>
  );
}
