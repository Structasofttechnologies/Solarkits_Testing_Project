import React, { useState } from "react";
import {
  FaCheckCircle,
  FaExclamationTriangle,
  FaExternalLinkAlt,
  FaEnvelope,
  FaServer,
  FaSlidersH,
  FaRedo,
  FaWhatsapp
} from "react-icons/fa";

export default function ProviderQuotaCards({
  providers = [],
  onAdjustQuota = null,
  onResetUsage = null,
  compact = false
}) {
  const [dismissedPopup, setDismissedPopup] = useState(false);
  if (!Array.isArray(providers) || providers.length === 0) {
    return null;
  }

  const exhaustedProviders = providers.filter((p) => {
    if (!p.is_configured) return false;
    const daily = p.daily || { remaining: 0 };
    const monthly = p.monthly || { limit: 0, remaining: 0 };
    const hasDailyCap = p.has_daily_cap !== false;
    const hasMonthlyCap = p.has_monthly_cap !== false && Number(monthly.limit || 0) > 0;
    return Boolean(p.is_exhausted || (hasDailyCap && daily.remaining <= 0) || (hasMonthlyCap && monthly.remaining <= 0));
  });

  return (
    <>
    {exhaustedProviders.length > 0 && !dismissedPopup && (
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-rose-200 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <FaExclamationTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Credits Exhausted — Recharge Required</h3>
                <p className="text-[11px] text-slate-500">
                  Sending is paused on {exhaustedProviders.map((x) => x.provider_name).join(", ")}.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissedPopup(true)}
              className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="space-y-2">
            {exhaustedProviders.map((ep) => (
              <div key={ep.provider} className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{ep.provider_name}</div>
                  <div className="text-[11px] text-rose-700">{ep.plan_name}</div>
                </div>
                {ep.topup_url && (
                  <a
                    href={ep.topup_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    Recharge <FaExternalLinkAlt className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDismissedPopup(true)}
              className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    )}
    <div className={`grid grid-cols-1 md:grid-cols-2 ${providers.length >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"} gap-4`}>
      {providers.map((p) => {
        const daily = p.daily || { limit: 0, used: 0, remaining: 0, failed: 0, usage_pct: 0 };
        const monthly = p.monthly || { limit: 0, used: 0, remaining: 0, failed: 0, usage_pct: 0 };
        const hasDailyCap = p.has_daily_cap !== false;
        const hasMonthlyCap = p.has_monthly_cap !== false && Number(monthly.limit || 0) > 0;
        const isPaid = p.plan_tier === "paid";
        const isExhausted = Boolean(
          p.is_exhausted || (hasDailyCap && daily.remaining <= 0) || (hasMonthlyCap && monthly.remaining <= 0)
        );
        const isLow = Boolean(p.is_low);

        const cardBorder = isExhausted
          ? "border-rose-300 ring-2 ring-rose-500/15"
          : p.is_primary_active
          ? "border-indigo-300 ring-2 ring-indigo-500/10"
          : isLow
          ? "border-amber-300"
          : p.is_configured
          ? "border-slate-200"
          : "border-dashed border-slate-300 bg-slate-50/50";

        return (
          <div
            key={p.provider}
            className={`bg-white rounded-2xl border ${cardBorder} p-5 shadow-xs flex flex-col justify-between transition`}
          >
            <div>
              {/* Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      p.is_whatsapp
                        ? "bg-emerald-50 text-emerald-600"
                        : p.provider === "resend"
                        ? "bg-indigo-50 text-indigo-600"
                        : p.provider === "aws_ses"
                        ? "bg-amber-50 text-amber-600"
                        : "bg-blue-50 text-blue-600"
                    }`}
                  >
                    {p.is_whatsapp ? <FaWhatsapp className="w-4 h-4" /> : <FaServer className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">{p.provider_name}</h3>
                      {p.is_primary_active && (
                        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase bg-indigo-600 text-white">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">{p.plan_name}</p>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      isPaid
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-100 text-slate-700 border-slate-200"
                    }`}
                  >
                    {isPaid ? "Paid Plan Active" : p.provider === "aws_ses" ? "Free Sandbox (₹0)" : "Free Plan"}
                  </span>
                  {p.is_configured ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                      <FaCheckCircle className="w-2.5 h-2.5" /> {p.is_primary_active ? "Primary Sender" : "Backup Ready"}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                      Not Configured
                    </span>
                  )}
                </div>
              </div>

              {/* Active Sender / Number */}
              <div className="mt-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5 shrink-0">
                    {p.is_whatsapp ? <FaWhatsapp className="w-3 h-3 text-emerald-500" /> : <FaEnvelope className="w-3 h-3 text-slate-400" />}
                    {p.is_whatsapp ? "Active Number:" : "Active Sender:"}
                  </span>
                  <span className="font-bold text-slate-800 truncate">
                    {p.sender_email || "Not set in Developer Panel"}
                  </span>
                </div>
                {p.is_whatsapp && (p.phone_number_id || p.quality_rating) && (
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="truncate">ID: {p.phone_number_id || "-"}</span>
                    {p.quality_rating && (
                      <span className={`font-bold px-1.5 py-0.5 rounded ${
                        p.quality_rating === "GREEN" ? "bg-emerald-100 text-emerald-700" :
                        p.quality_rating === "YELLOW" ? "bg-amber-100 text-amber-700" :
                        "bg-rose-100 text-rose-700"
                      }`}>
                        Quality: {p.quality_rating}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Zero-Quota Warning */}
              {isExhausted && (
                <div className="mt-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold flex items-center gap-2">
                  <FaExclamationTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>
                    Quota Zero Reached! Upgrade / top up {p.provider_name} plan to resume sending.
                  </span>
                </div>
              )}

              {/* Day-Wise Quota Meter */}
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700">
                    {isPaid ? "Daily Limit (24h)" : "Free Daily Limit (24h)"}
                  </span>
                  {hasDailyCap ? (
                    <span className="font-semibold text-slate-600">
                      Used <strong className="text-slate-900">{daily.used.toLocaleString()}</strong> /{" "}
                      <strong>{daily.limit.toLocaleString()}</strong> •{" "}
                      <span className={daily.remaining <= 0 ? "text-rose-600 font-extrabold" : "text-emerald-600 font-extrabold"}>
                        {daily.remaining.toLocaleString()} left
                      </span>
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-bold">No Daily Cap (Paid Plan)</span>
                  )}
                </div>
                {hasDailyCap && (
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all ${
                        daily.remaining <= 0
                          ? "bg-rose-500"
                          : daily.usage_pct > 80
                          ? "bg-amber-500"
                          : "bg-indigo-600"
                      }`}
                      style={{ width: `${Math.min(100, daily.usage_pct)}%` }}
                    />
                  </div>
                )}
              </div>

              {/* Month-Wise Quota Meter (shown when plan has a real monthly allowance) */}
              {hasMonthlyCap ? (
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-700">
                      {isPaid ? "Paid Monthly Limit" : "Free Monthly Limit"}
                    </span>
                    <span className="font-semibold text-slate-600">
                      Used <strong className="text-slate-900">{monthly.used.toLocaleString()}</strong> /{" "}
                      <strong>{monthly.limit.toLocaleString()}</strong> •{" "}
                      <span className={monthly.remaining <= 0 ? "text-rose-600 font-extrabold" : "text-emerald-600 font-extrabold"}>
                        {monthly.remaining.toLocaleString()} left
                      </span>
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all ${
                        monthly.remaining <= 0
                          ? "bg-rose-500"
                          : monthly.usage_pct > 80
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.min(100, monthly.usage_pct)}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-3 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-[10.5px] text-slate-600">
                  No paid monthly plan active — only free {daily.limit.toLocaleString()}/day limit applies.
                </div>
              )}

              {/* Paid Plan Upgrade Preview (Shown clearly while user is on Free / Sandbox plan) */}
              {!isPaid && p.paid_plan_preview && (
                <div className="mt-3 p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200/80 text-[10.5px] space-y-1">
                  <div className="font-extrabold text-indigo-800">{p.paid_plan_preview.title}</div>
                  <ul className="space-y-0.5 text-slate-600 list-disc pl-3.5">
                    {(p.paid_plan_preview.lines || []).map((ln, idx) => (
                      <li key={idx}>{ln}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Where Credits Used (Panel Breakdown) */}
              {p.panel_allocations && (
                <div className="mt-3 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/70 text-[10.5px]">
                  <span className="text-slate-500 font-semibold">Where Used:</span>
                  <div className="flex items-center gap-2 font-bold">
                    <span className="text-indigo-700">
                      EPC: {(p.panel_allocations.epc_marketing?.used_count || 0).toLocaleString()}
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="text-teal-700">
                      Lead: {(p.panel_allocations.lead_marketing?.used_count || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              )}

              {/* Live Send Summary */}
              {!compact && (
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="bg-slate-50 rounded-lg py-1.5 px-2">
                    <div className="text-slate-400 font-semibold">Total Sent</div>
                    <div className="font-extrabold text-slate-800">{(p.all_time?.sent || 0).toLocaleString()}</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg py-1.5 px-2">
                    <div className="text-slate-400 font-semibold">Failed</div>
                    <div className="font-extrabold text-rose-600">{(p.all_time?.failed || 0).toLocaleString()}</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg py-1.5 px-2">
                    <div className="text-slate-400 font-semibold">Delivery</div>
                    <div className="font-extrabold text-emerald-600">{p.all_time?.delivery_rate_pct ?? 100}%</div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Buttons: External Provider Top-Up Website + Optional Admin Adjust */}
            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
              {p.topup_url && (
                <a
                  href={p.topup_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition shadow-xs ${
                    isExhausted
                      ? "bg-rose-600 hover:bg-rose-700 text-white"
                      : "bg-slate-900 hover:bg-slate-800 text-white"
                  }`}
                >
                  <span>{isExhausted ? "Quota Zero — Top Up Plan" : p.topup_label || "Provider Plan / Recharge"}</span>
                  <FaExternalLinkAlt className="w-2.5 h-2.5" />
                </a>
              )}

              {typeof onAdjustQuota === "function" && !p.is_whatsapp && (
                <button
                  type="button"
                  onClick={() => onAdjustQuota(p)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  title="Edit Daily / Monthly Quota Limit"
                >
                  <FaSlidersH className="w-3 h-3" /> Edit
                </button>
              )}

              {typeof onResetUsage === "function" && !p.is_whatsapp && (
                <button
                  type="button"
                  onClick={() => onResetUsage(p.provider, p.provider_name)}
                  className="px-2.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
                  title="Reset period counter"
                >
                  <FaRedo className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
    </>
  );
}
