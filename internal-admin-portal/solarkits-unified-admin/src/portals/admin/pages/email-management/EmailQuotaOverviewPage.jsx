import React, { useEffect, useState } from "react";
import axios from "axios";
import { FaCoins, FaExclamationTriangle, FaExternalLinkAlt, FaPaperPlane, FaSyncAlt, FaClock, FaCheckCircle, FaTimesCircle } from "react-icons/fa";
import { authHeaderObj } from "../../app/authHeader";
import ProviderQuotaCards from "../../components/email/ProviderQuotaCards";

const ADMIN_API_BASE = (
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/admin-api"
).replace(/\/+$/, "");

export default function EmailQuotaOverviewPage({ panelLabel = "Marketing" }) {
  const isLeadOnly = panelLabel === "Lead Marketing";
  const isEpcOnly = panelLabel === "EPC Marketing";
  const isPanelOnly = isLeadOnly || isEpcOnly;
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [totalPurchasedInput, setTotalPurchasedInput] = useState("");
  const [leadAllocInput, setLeadAllocInput] = useState("");
  const [epcAllocInput, setEpcAllocInput] = useState("");
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [savingAlloc, setSavingAlloc] = useState(false);
  const [allocBanner, setAllocBanner] = useState(null);

  // Panel-only credit request state
  const [creditRequests, setCreditRequests] = useState([]);
  const [requestCreditsInput, setRequestCreditsInput] = useState("5000");
  const [requestReasonInput, setRequestReasonInput] = useState("");
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestBanner, setRequestBanner] = useState(null);

  const requestsEndpoint = isLeadOnly
    ? `${ADMIN_API_BASE}/lead-marketing/email-quota/requests`
    : `${ADMIN_API_BASE}/marketing/email-quota/requests`;

  const loadCreditRequests = async () => {
    if (!isPanelOnly) return;
    try {
      const res = await axios.get(requestsEndpoint, { headers: authHeaderObj() });
      if (res.data?.success) {
        setCreditRequests(res.data.data || []);
      }
    } catch (_) {
      // Non-fatal if requests fail to load
    }
  };

  const loadQuotas = async () => {
    try {
      setLoading(true);
      setError(null);
      const endpoint =
        panelLabel === "Lead Marketing"
          ? `${ADMIN_API_BASE}/lead-marketing/email-quota`
          : `${ADMIN_API_BASE}/marketing/email-quota`;
      const res = await axios.get(endpoint, { headers: authHeaderObj() });
      if (res.data?.success) {
        const list = res.data.data || [];
        setCards(list);
        const primary =
          list.find((c) => c.is_primary_active || (c.is_default && c.is_configured)) ||
          list.find((c) => c.provider === "resend") ||
          list[0];
        if (primary) {
          setTotalPurchasedInput(String(primary.global_monthly_limit ?? primary.monthly?.limit ?? 0));
          setLeadAllocInput(String(primary.panel_allocations?.lead_marketing?.allocated_limit ?? 0));
          setEpcAllocInput(String(primary.panel_allocations?.epc_marketing?.allocated_limit ?? 0));
          setSplitEnabled(Boolean(primary.is_panel_split_enabled));
        }
      } else {
        setError(res.data?.message || "Failed to load email quota overview.");
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to fetch email quota overview.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuotas();
    if (isPanelOnly) {
      loadCreditRequests();
    }
  }, [panelLabel]);

  const handleRequestCredits = async (e) => {
    e.preventDefault();
    const credits = Math.floor(Number(requestCreditsInput || 0));
    if (!Number.isFinite(credits) || credits <= 0) {
      setRequestBanner({ type: "error", text: "Please enter a valid positive number of credits." });
      return;
    }
    try {
      setSubmittingRequest(true);
      setRequestBanner(null);
      const res = await axios.post(
        requestsEndpoint,
        {
          provider: activePrimary?.provider || "resend",
          requested_credits: credits,
          reason: requestReasonInput.trim()
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        setRequestBanner({
          type: "success",
          text: res.data.message || "Credit request sent to Admin. Admin will review and allocate credits."
        });
        setRequestReasonInput("");
        await loadCreditRequests();
      } else {
        setRequestBanner({ type: "error", text: res.data?.message || "Failed to send credit request." });
      }
    } catch (err) {
      setRequestBanner({ type: "error", text: err.response?.data?.message || err.message || "Failed to send credit request." });
    } finally {
      setSubmittingRequest(false);
    }
  };

  // Show ONLY the active primary dispatcher's real current plan in the Top 4 Summary Cards
  const activePrimary =
    cards.find((c) => c.is_primary_active || (c.is_default && c.is_configured)) ||
    cards.find((c) => c.status === "active" && c.is_configured) ||
    cards.find((c) => c.provider === "resend" && c.is_configured) ||
    cards.find((c) => c.is_configured) ||
    cards[0] ||
    null;

  const hasDailyCap = activePrimary?.has_daily_cap !== false;
  const hasMonthlyCap = activePrimary?.has_monthly_cap !== false && Number(activePrimary?.monthly?.limit || 0) > 0;

  const totalDailyUsed = activePrimary?.daily?.used || 0;
  const totalDailyLimit = activePrimary?.daily?.limit || 0;
  const totalDailyRemaining = activePrimary?.daily?.remaining || 0;

  const totalMonthlyUsed = hasMonthlyCap ? activePrimary?.monthly?.used || 0 : totalDailyUsed;
  const totalMonthlyLimit = hasMonthlyCap ? activePrimary?.monthly?.limit || 0 : totalDailyLimit;
  const totalMonthlyRemaining = hasMonthlyCap ? activePrimary?.monthly?.remaining || 0 : totalDailyRemaining;

  const exhaustedProviders = cards.filter((c) => c.is_configured && c.is_exhausted);

  const handleSavePanelAllocation = async (e) => {
    e.preventDefault();
    if (!activePrimary?.provider) return;
    const totalCap = Math.max(0, Number(totalPurchasedInput || 0));
    const lmAlloc = Math.max(0, Number(leadAllocInput || 0));
    const epcAlloc = Math.max(0, Number(epcAllocInput || 0));
    if (totalCap > 0 && lmAlloc + epcAlloc > totalCap) {
      setAllocBanner({
        type: "error",
        text: `Lead Marketing (${lmAlloc.toLocaleString()}) + EPC Marketing (${epcAlloc.toLocaleString()}) cannot exceed total limit (${totalCap.toLocaleString()}).`
      });
      return;
    }
    try {
      setSavingAlloc(true);
      setAllocBanner(null);
      const res = await axios.put(
        `${ADMIN_API_BASE}/email-management/quotas/${activePrimary.provider}`,
        {
          is_panel_split_enabled: splitEnabled,
          panel_allocations: {
            lead_marketing: { allocated_limit: lmAlloc },
            epc_marketing: { allocated_limit: epcAlloc }
          }
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        setAllocBanner({ type: "success", text: `Panel quota allocation saved for ${activePrimary.provider_name}.` });
        await loadQuotas();
      } else {
        setAllocBanner({ type: "error", text: res.data?.message || "Failed to save panel allocation." });
      }
    } catch (err) {
      setAllocBanner({ type: "error", text: err.response?.data?.message || err.message || "Failed to save panel allocation." });
    } finally {
      setSavingAlloc(false);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <FaCoins className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black text-slate-900">
                Email Quota, Usage &amp; Top-Up Overview
              </h1>
              {activePrimary && (
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                  activePrimary.plan_tier === "paid"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-indigo-50 text-indigo-700 border-indigo-200"
                }`}>
                  Active Plan: {activePrimary.provider_name} ({activePrimary.plan_tier === "paid" ? "Paid Plan" : "Free Plan"})
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing currently active {activePrimary?.provider_name || panelLabel} plan quota below, plus individual Free vs Paid upgrade previews per provider.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            loadQuotas();
            if (isPanelOnly) loadCreditRequests();
          }}
          className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-2 transition cursor-pointer self-start sm:self-auto"
        >
          <FaSyncAlt className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} /> Refresh Live Quota
        </button>
      </div>

      {/* Exhausted Alert Banner */}
      {exhaustedProviders.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-rose-800 text-xs">
            <FaExclamationTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-black text-sm">
                Email Quota Exhausted ({exhaustedProviders.map((x) => x.provider_name).join(", ")})
              </div>
              <p className="mt-0.5">
                Remaining quota has reached 0. Top up or upgrade your API plan directly on the provider website to continue dispatching campaigns.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {exhaustedProviders.map((ep) => (
              <a
                key={ep.provider}
                href={ep.topup_url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
              >
                Top Up {ep.provider_name} <FaExternalLinkAlt className="w-2.5 h-2.5" />
              </a>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Active Plan Quota Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            Daily Used ({activePrimary?.provider_name || "Active"})
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {hasDailyCap ? (
              <>
                {totalDailyUsed.toLocaleString()}{" "}
                <span className="text-xs font-semibold text-slate-400">/ {totalDailyLimit.toLocaleString()}</span>
              </>
            ) : (
              <span className="text-emerald-600">No Daily Cap</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activePrimary?.plan_tier === "paid" ? "Paid daily allowance used today" : "Free daily cap used today (IST)"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Daily Remaining</div>
          <div className={`text-2xl font-black mt-1 ${hasDailyCap && totalDailyRemaining <= 0 ? "text-rose-600" : "text-emerald-600"}`}>
            {hasDailyCap ? totalDailyRemaining.toLocaleString() : "Unlimited"}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activePrimary ? `${activePrimary.provider_name} (${activePrimary.plan_tier === "paid" ? "Paid" : "Free"}) available today` : "Available today"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            {hasMonthlyCap ? `Monthly Used (${activePrimary?.provider_name || "Active"})` : "Cycle Sent"}
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {totalMonthlyUsed.toLocaleString()} <span className="text-xs font-semibold text-slate-400">/ {totalMonthlyLimit.toLocaleString()}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {hasMonthlyCap ? "Emails dispatched this month" : "Active 24h free testing allowance"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            {hasMonthlyCap ? "Monthly Remaining" : "Plan Cycle Balance"}
          </div>
          <div className={`text-2xl font-black mt-1 ${totalMonthlyRemaining <= 0 ? "text-rose-600" : "text-indigo-600"}`}>
            {totalMonthlyRemaining.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activePrimary?.plan_tier === "paid" ? "Paid plan balance left" : "Free tier balance left"}
          </div>
        </div>
      </div>

      {/* Panel-Wise Quota Split & Analytics */}
      {activePrimary && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                {isPanelOnly
                  ? `${panelLabel} Panel Quota & Credit Request (${activePrimary.provider_name})`
                  : `Panel-Wise Email Quota Allocation & Analytics (${activePrimary.provider_name})`}
              </h2>
              <p className="text-xs text-slate-500">
                {isPanelOnly
                  ? `View your ${panelLabel} allocated email credits below. Only Admin can allocate credits — submit a request below if you need more credits.`
                  : `Define separate send limits for Lead Marketing and EPC Marketing from your purchased ${activePrimary.provider_name} credits. When a panel's quota reaches 0, sending is blocked with a pop-up alert.`}
              </p>
            </div>
            {!isPanelOnly && (
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={splitEnabled}
                  onChange={(e) => setSplitEnabled(e.target.checked)}
                  className="rounded text-indigo-600"
                />
                <span>Enforce Panel Quota Split</span>
              </label>
            )}
          </div>

          <div className={`grid grid-cols-1 ${(isLeadOnly || isEpcOnly) ? "" : "md:grid-cols-2"} gap-4`}>
            {[
              { key: "lead_marketing", title: "Lead Marketing Panel", badge: "bg-teal-50 text-teal-700 border-teal-200" },
              { key: "epc_marketing", title: "EPC Marketing Panel", badge: "bg-indigo-50 text-indigo-700 border-indigo-200" }
            ]
              .filter((p) => {
                if (isLeadOnly) return p.key === "lead_marketing";
                if (isEpcOnly) return p.key === "epc_marketing";
                return true;
              })
              .map((p) => {
              const pData = activePrimary.panel_allocations?.[p.key] || {
                allocated_limit: 0,
                used_count: 0,
                remaining_count: 0,
                today_used: 0,
                usage_pct: 0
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

          {isPanelOnly ? (
            <div className="pt-3 border-t border-slate-100 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wide text-slate-800">
                    Request Additional Email Credits from Admin
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Credits are allocated exclusively by Admin. Submit a request and Admin will review &amp; top-up your {panelLabel} quota.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[1000, 5000, 10000, 25000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setRequestCreditsInput(String(amt))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                        Number(requestCreditsInput) === amt
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      +{amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              {requestBanner && (
                <div className={`p-3 rounded-xl text-xs font-semibold border ${requestBanner.type === "error" ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                  {requestBanner.text}
                </div>
              )}

              <form onSubmit={handleRequestCredits} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Credits to Request</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={requestCreditsInput}
                    onChange={(e) => setRequestCreditsInput(e.target.value)}
                    placeholder="e.g. 5000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Reason / Campaign Note (Optional)</label>
                  <input
                    type="text"
                    value={requestReasonInput}
                    onChange={(e) => setRequestReasonInput(e.target.value)}
                    placeholder="e.g. Upcoming EPC B2B outreach campaign"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <FaPaperPlane className="w-3 h-3" />
                  {submittingRequest ? "Sending..." : "Request Admin"}
                </button>
              </form>

              {creditRequests.length > 0 && (
                <div className="pt-2">
                  <h4 className="text-[11px] font-black uppercase text-slate-500 mb-2">
                    Recent Credit Requests ({panelLabel})
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Requested</th>
                          <th className="px-3 py-2">Approved</th>
                          <th className="px-3 py-2">Reason / Admin Note</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {creditRequests.slice(0, 10).map((req) => (
                          <tr key={req._id || req.id} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                              {req.created_at ? new Date(req.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}
                            </td>
                            <td className="px-3 py-2 font-bold text-slate-900">
                              +{Number(req.requested_credits || 0).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 font-bold text-emerald-700">
                              {req.status === "approved" ? `+${Number(req.approved_credits || 0).toLocaleString()}` : "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              <div>{req.reason || "—"}</div>
                              {req.admin_note && (
                                <div className="text-[11px] text-indigo-600 font-semibold mt-0.5">
                                  Admin: {req.admin_note}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {req.status === "pending" && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                  <FaClock className="w-2.5 h-2.5" /> Pending Admin
                                </span>
                              )}
                              {req.status === "approved" && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                  <FaCheckCircle className="w-2.5 h-2.5" /> Approved
                                </span>
                              )}
                              {req.status === "rejected" && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                  <FaTimesCircle className="w-2.5 h-2.5" /> Rejected
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {allocBanner && (
                <div className={`p-3 rounded-xl text-xs font-semibold border ${allocBanner.type === "error" ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                  {allocBanner.text}
                </div>
              )}

              <form onSubmit={handleSavePanelAllocation} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Total Purchased Credits (Fixed)</label>
                  <input
                    type="number"
                    value={totalPurchasedInput}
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
                  disabled={savingAlloc}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {savingAlloc ? "Saving..." : "Save Quota Split"}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Per-Provider Quota Cards (Admin only) */}
      {!isLeadOnly && !isEpcOnly && <ProviderQuotaCards providers={cards} />}
    </div>
  );
}
