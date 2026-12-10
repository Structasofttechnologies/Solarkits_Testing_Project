import React, { useEffect, useState } from 'react';
import {
  FaWhatsapp, FaSync, FaCheckCircle, FaExclamationTriangle
} from 'react-icons/fa';
import { marketingHttp, extractApiError } from './services/marketingApi';

export default function WhatsAppQuotaPage({ panelLabel = 'EPC Marketing' }) {
  const [quota, setQuota] = useState(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);

  const loadQuota = async () => {
    setLoading(true);
    try {
      const res = await marketingHttp.get('/whatsapp-quota');
      if (res.data?.success && res.data?.data) {
        setQuota(res.data.data);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to load WhatsApp quota') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuota();
  }, []);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 mb-2">
            <FaWhatsapp /> {panelLabel.toUpperCase()} • LIVE WHATSAPP CREDITS &amp; QUOTA
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            WhatsApp Quota &amp; Usage Overview
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Real-time MongoDB WhatsApp message consumption &amp; remaining balance. Top-Up aur Quota Limits Admin Panel → Email &amp; WhatsApp Management → Quota &amp; Limits se manage hote hain.
          </p>
        </div>
        <button
          type="button"
          onClick={loadQuota}
          className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start md:self-auto"
        >
          <FaSync className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'error' ? <FaExclamationTriangle /> : <FaCheckCircle />} {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {quota?.is_low_quota && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2">
          <FaExclamationTriangle className="text-amber-600 shrink-0" />
          Low WhatsApp Credits Alert: Sirf {quota.remaining_credits?.toLocaleString()} credits bache hain. Super Admin se Email &amp; WhatsApp Management → Quota &amp; Limits me top-up karwayein.
        </div>
      )}

      {/* Live KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Allocated Credits</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {quota?.allocated_limit > 0 ? quota.allocated_limit.toLocaleString() : 'Unlimited'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{quota?.plan_name || 'Meta Cloud API'}</div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Used This Period</div>
          <div className="text-2xl font-black text-indigo-600 mt-1">
            {(quota?.used_this_period ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{quota?.usage_percentage ?? 0}% consumed</div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Remaining Balance</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">
            {quota?.remaining_credits !== null && quota?.remaining_credits !== undefined
              ? quota.remaining_credits.toLocaleString()
              : 'Unlimited'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Used today: {(quota?.used_today ?? 0).toLocaleString()}</div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="text-[11px] font-bold text-slate-400 uppercase">All-Time Sent</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {(quota?.total_all_time ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-emerald-600 mt-1">Delivered: {(quota?.delivered_all_time ?? 0).toLocaleString()}</div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Failed (All-Time)</div>
          <div className="text-2xl font-black text-rose-600 mt-1">
            {(quota?.failed_all_time ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Top-Up by Super Admin</div>
        </div>
      </div>

      {/* Panel-Wise Usage */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
          Panel-Wise WhatsApp Usage (Live DB)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500">EPC Marketing Panel</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
              {(quota?.panel_allocations?.epc_marketing?.used_count ?? 0).toLocaleString()} sent
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Limit: {quota?.panel_allocations?.epc_marketing?.allocated_limit > 0
                ? quota.panel_allocations.epc_marketing.allocated_limit.toLocaleString()
                : 'Shared'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500">Lead Generation Panel</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
              {(quota?.panel_allocations?.lead_marketing?.used_count ?? 0).toLocaleString()} sent
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Limit: {quota?.panel_allocations?.lead_marketing?.allocated_limit > 0
                ? quota.panel_allocations.lead_marketing.allocated_limit.toLocaleString()
                : 'Shared'}
            </div>
          </div>
        </div>
      </div>

      {/* Top-Up History (Read-Only) */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white mb-3">Admin Top-Up History</h2>
        {(!quota?.topup_history || quota.topup_history.length === 0) ? (
          <p className="text-xs text-slate-400">Abhi tak koi admin top-up entry record nahi hui hai.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-400 uppercase text-[10px]">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Credits Added</th>
                  <th className="py-2 pr-4">Added By</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody>
                {quota.topup_history.map((item, idx) => (
                  <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-4 text-slate-500">{item.added_at ? new Date(item.added_at).toLocaleString() : '—'}</td>
                    <td className="py-2 pr-4 font-bold text-emerald-600">+{Number(item.amount || 0).toLocaleString()}</td>
                    <td className="py-2 pr-4 font-semibold">{item.added_by || 'Admin'}</td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{item.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
