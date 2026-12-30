import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  FaWhatsapp, FaSync, FaCheckCircle, FaExclamationTriangle, FaPaperPlane, FaClock, FaTimesCircle
} from 'react-icons/fa';
import { authHeaderObj } from '../../app/authHeader';
import { extractApiError } from './services/marketingApi';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';

const ADMIN_API_BASE = (
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:5000/admin-api'
).replace(/\/+$/, '');

export default function WhatsAppQuotaPage({ panelLabel = 'EPC Marketing' }) {
  const isLeadOnly = panelLabel === 'Lead Marketing';
  const [quota, setQuota] = useState(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);
  const [creditRequests, setCreditRequests] = useState([]);
  const [requestCreditsInput, setRequestCreditsInput] = useState('5000');
  const [requestReasonInput, setRequestReasonInput] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestBanner, setRequestBanner] = useState(null);

  const quotaEndpoint = isLeadOnly
    ? `${ADMIN_API_BASE}/lead-marketing/whatsapp-quota`
    : `${ADMIN_API_BASE}/marketing/whatsapp-quota`;
  const requestsEndpoint = isLeadOnly
    ? `${ADMIN_API_BASE}/lead-marketing/whatsapp-quota/requests`
    : `${ADMIN_API_BASE}/marketing/whatsapp-quota/requests`;

  const loadRequests = async () => {
    try {
      const res = await axios.get(requestsEndpoint, { headers: authHeaderObj() });
      if (res.data?.success) {
        setCreditRequests(res.data.data || []);
      }
    } catch (_) {
      // Non-fatal
    }
  };

  const loadQuota = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axios.get(quotaEndpoint, { headers: authHeaderObj() });
      if (res.data?.success && res.data?.data) {
        setQuota(res.data.data);
      }
    } catch (err) {
      if (!silent) setBanner({ type: 'error', text: extractApiError(err, 'Failed to load WhatsApp quota') });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadQuota(false);
    loadRequests();
  }, [panelLabel]);

  useSmartAutoRefresh(['campaigns', 'accounts', 'notifications'], () => {
    loadQuota(true);
    loadRequests();
  });

  const handleRequestCredits = async (e) => {
    e.preventDefault();
    const credits = Math.floor(Number(requestCreditsInput || 0));
    if (!Number.isFinite(credits) || credits <= 0) {
      setRequestBanner({ type: 'error', text: 'Please enter a valid positive number of credits.' });
      return;
    }
    try {
      setSubmittingRequest(true);
      setRequestBanner(null);
      const res = await axios.post(
        requestsEndpoint,
        {
          channel: 'whatsapp',
          provider: 'meta_cloud_api',
          requested_credits: credits,
          reason: requestReasonInput.trim()
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        setRequestBanner({
          type: 'success',
          text: res.data.message || 'WhatsApp credit request sent to Admin.'
        });
        setRequestReasonInput('');
        await loadRequests();
      } else {
        setRequestBanner({ type: 'error', text: res.data?.message || 'Failed to send request.' });
      }
    } catch (err) {
      setRequestBanner({ type: 'error', text: extractApiError(err, 'Failed to send request.') });
    } finally {
      setSubmittingRequest(false);
    }
  };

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
          onClick={() => {
            loadQuota();
            loadRequests();
          }}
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

      {/* Request WhatsApp Credits from Admin */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Request Additional WhatsApp (Meta) Credits from Admin
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Credits sirf Admin allocate kar sakte hain. Yahan se request bhejein, Admin approve karke aapke {panelLabel} panel me credits add kar denge.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[1000, 5000, 10000, 25000, 45000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setRequestCreditsInput(String(amt))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                  Number(requestCreditsInput) === amt
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                +{amt.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        {requestBanner && (
          <div className={`p-3 rounded-xl text-xs font-semibold border ${
            requestBanner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}>
            {requestBanner.text}
          </div>
        )}

        <form onSubmit={handleRequestCredits} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Credits to Request
            </label>
            <input
              type="number"
              min="1"
              required
              value={requestCreditsInput}
              onChange={(e) => setRequestCreditsInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Reason / Campaign Note (Optional)
            </label>
            <input
              type="text"
              value={requestReasonInput}
              onChange={(e) => setRequestReasonInput(e.target.value)}
              placeholder="e.g. Meta WhatsApp outreach campaign credits needed"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={submittingRequest}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <FaPaperPlane className="w-3 h-3" />
            {submittingRequest ? 'Sending...' : 'Request Admin'}
          </button>
        </form>

        {creditRequests.length > 0 && (
          <div className="pt-2">
            <h3 className="text-[11px] font-black uppercase text-slate-500 mb-2">
              Recent WhatsApp Credit Requests ({panelLabel})
            </h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase text-slate-500 font-bold">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Requested</th>
                    <th className="px-3 py-2">Approved</th>
                    <th className="px-3 py-2">Reason / Admin Note</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {creditRequests.slice(0, 10).map((req) => (
                    <tr key={req._id || req.id}>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                        {req.created_at ? new Date(req.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">
                        +{Number(req.requested_credits || 0).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-bold text-emerald-600">
                        {req.status === 'approved' ? `+${Number(req.approved_credits || 0).toLocaleString()}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        <div>{req.reason || '—'}</div>
                        {req.admin_note && (
                          <div className="text-[11px] text-indigo-600 font-semibold mt-0.5">
                            Admin: {req.admin_note}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {req.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                            <FaClock className="w-2.5 h-2.5" /> Pending Admin
                          </span>
                        )}
                        {req.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            <FaCheckCircle className="w-2.5 h-2.5" /> Approved
                          </span>
                        )}
                        {req.status === 'rejected' && (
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
