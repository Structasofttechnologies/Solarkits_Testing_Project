import React, { useEffect, useState } from "react";
import axios from "axios";
import { FaCoins, FaExclamationTriangle, FaExternalLinkAlt, FaSyncAlt } from "react-icons/fa";
import { authHeaderObj } from "../../app/authHeader";
import ProviderQuotaCards from "../../components/email/ProviderQuotaCards";

const ADMIN_API_BASE = (
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/admin-api"
).replace(/\/+$/, "");

export default function EmailQuotaOverviewPage({ panelLabel = "Marketing" }) {
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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
        setCards(res.data.data || []);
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
  }, [panelLabel]);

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
          onClick={loadQuotas}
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

      {/* Per-Provider Quota Cards */}
      <ProviderQuotaCards providers={cards} />
    </div>
  );
}
