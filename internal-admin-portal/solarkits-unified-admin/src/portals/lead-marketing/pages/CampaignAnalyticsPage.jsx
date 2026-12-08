import React, { useEffect, useState, useCallback } from 'react';
import { FaChartBar, FaGlobeAsia } from 'react-icons/fa';
import { fetchCampaigns, fetchCampaignAnalytics } from '../services/leadMarketingApi';

export default function CampaignAnalyticsPage({ defaultTab = 'overview' }) {
  const [campaigns, setCampaigns] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [tab, setTab] = useState(defaultTab);
  const [geoFilter, setGeoFilter] = useState({ primary_segment: '', state: '', district: '' });

  useEffect(() => {
    fetchCampaigns().then((res) => {
      const list = res?.data || [];
      setCampaigns(list);
      if (list.length > 0) setSelectedId(list[0]._id);
    });
  }, []);

  const loadAnalytics = useCallback(async () => {
    if (!selectedId) return;
    const params = { ...geoFilter };
    Object.keys(params).forEach((k) => { if (!params[k]) delete params[k]; });
    const res = await fetchCampaignAnalytics(selectedId, params);
    setAnalytics(res?.data || null);
  }, [selectedId, geoFilter]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const kpis = analytics?.kpis || {};

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">
            {tab === 'geo' ? 'Campaign Geographical Analytics' : 'Individual Campaign Analytics'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Independent campaign KPIs, conversion funnel, and country/state/district engagement tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
            {campaigns.length === 0 && <option value="">No Campaigns Available</option>}
            {campaigns.map((c) => <option key={c._id} value={c._id}>{c.campaign_id} — {c.campaign_name}</option>)}
          </select>
          <button onClick={() => setTab('overview')} className={`px-3 py-2 rounded-xl font-bold cursor-pointer ${tab === 'overview' ? 'bg-indigo-600 text-white' : 'border'}`}>
            <FaChartBar className="inline mr-1" /> KPIs & Funnel
          </button>
          <button onClick={() => setTab('geo')} className={`px-3 py-2 rounded-xl font-bold cursor-pointer ${tab === 'geo' ? 'bg-indigo-600 text-white' : 'border'}`}>
            <FaGlobeAsia className="inline mr-1" /> Geo Breakdown
          </button>
        </div>
      </div>

      {!analytics ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-12 text-center text-slate-400 border">
          Create and launch a campaign to view live individual campaign analytics.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Target Leads', val: kpis.target_leads ?? 0 },
              { label: 'Emails Sent', val: kpis.emails_sent ?? 0 },
              { label: 'Delivered', val: `${kpis.delivered ?? 0} (${kpis.delivery_rate ?? 0}%)` },
              { label: 'Unique Opens', val: `${kpis.unique_opens ?? 0} (${kpis.open_rate ?? 0}%)` },
              { label: 'Unique Clicks', val: `${kpis.unique_clicks ?? 0} (${kpis.click_rate ?? 0}%)` },
              { label: 'Converted Leads', val: `${kpis.converted_leads ?? 0} (${kpis.conversion_ratio ?? 0}%)` }
            ].map((m) => (
              <div key={m.label} className="bg-white dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
                <p className="text-[10px] font-bold uppercase text-slate-500">{m.label}</p>
                <p className="text-lg font-black mt-1">{m.val}</p>
              </div>
            ))}
          </div>

          {tab === 'overview' ? (
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-3">
              <h3 className="font-bold text-sm">Campaign Conversion Funnel</h3>
              {(analytics.funnel || []).map((step, idx) => {
                const max = Math.max(1, analytics.funnel?.[0]?.count || 1);
                const pct = Math.round((step.count / max) * 100);
                return (
                  <div key={step.stage} className="space-y-1">
                    <div className="flex justify-between font-bold">
                      <span>{idx + 1}. {step.stage}</span>
                      <span>{step.count.toLocaleString('en-IN')} ({pct}%)</span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
              <div className="flex flex-wrap gap-3">
                <select value={geoFilter.primary_segment} onChange={(e) => setGeoFilter({ ...geoFilter, primary_segment: e.target.value })} className="px-3 py-1.5 rounded-lg border">
                  <option value="">All Segments</option>
                  <option value="franchisee">Franchisee</option>
                  <option value="epc_signup">EPC Signup</option>
                  <option value="epc_sales">EPC Sales</option>
                </select>
                <input placeholder="Filter State..." value={geoFilter.state} onChange={(e) => setGeoFilter({ ...geoFilter, state: e.target.value })} className="px-3 py-1.5 rounded-lg border" />
              </div>

              <table className="w-full text-left">
                <thead className="border-b text-[11px] uppercase text-slate-500">
                  <tr><th className="p-2">State</th><th className="p-2">Targeted</th><th className="p-2">Delivered</th><th className="p-2">Opens</th><th className="p-2">Clicks</th><th className="p-2">Inquiries</th><th className="p-2">Converted</th></tr>
                </thead>
                <tbody className="divide-y">
                  {(analytics.geo_states || []).map((s) => (
                    <tr key={s._id}>
                      <td className="p-2 font-bold">{s._id}</td>
                      <td className="p-2">{s.targeted}</td>
                      <td className="p-2">{s.delivered}</td>
                      <td className="p-2">{s.opens}</td>
                      <td className="p-2">{s.clicks}</td>
                      <td className="p-2">{s.inquiries}</td>
                      <td className="p-2 font-bold text-emerald-600">{s.converted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
