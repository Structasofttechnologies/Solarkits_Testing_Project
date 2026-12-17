import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaUsers, FaStore, FaUserPlus, FaShoppingBag, FaEnvelopeOpenText,
  FaFunnelDollar, FaSyncAlt, FaFileUpload, FaMapMarkedAlt, FaBullhorn
} from 'react-icons/fa';
import { fetchOverviewDashboard } from '../services/leadMarketingApi';
import useSmartAutoRefresh from '../../../hooks/useSmartAutoRefresh';

export default function OverviewDashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchOverviewDashboard();
      setData(res?.data || null);
    } catch (e) {
      console.error('Overview load failed:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useSmartAutoRefresh(['leads', 'campaigns', 'epcs'], () => {
    fetchOverviewDashboard().then((res) => setData(res?.data || null)).catch(() => {});
  });

  const kpis = [
    { label: 'Total Unique Leads', value: data?.total_leads ?? 0, icon: FaUsers, color: 'text-blue-600 bg-blue-50' },
    { label: 'Franchisee Leads', value: data?.segment_counts?.franchisee ?? 0, icon: FaStore, color: 'text-purple-600 bg-purple-50' },
    { label: 'EPC Signup Leads', value: data?.segment_counts?.epc_signup ?? 0, icon: FaUserPlus, color: 'text-indigo-600 bg-indigo-50' },
    { label: 'EPC Sales Leads', value: data?.segment_counts?.epc_sales ?? 0, icon: FaShoppingBag, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'Total Campaigns', value: data?.total_campaigns ?? 0, icon: FaBullhorn, color: 'text-amber-600 bg-amber-50' },
    { label: 'Emails Delivered', value: data?.email_stats?.delivered ?? 0, icon: FaEnvelopeOpenText, color: 'text-sky-600 bg-sky-50' },
    { label: 'Unique Converted Leads', value: data?.unique_converted_leads ?? 0, icon: FaFunnelDollar, color: 'text-teal-600 bg-teal-50' },
    { label: 'Overall Conversion Ratio', value: `${data?.conversion_ratio ?? 0}%`, icon: FaFunnelDollar, color: 'text-rose-600 bg-rose-50' }
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">Lead Marketing Overview Dashboard</h1>
          <p className="text-xs text-slate-500 mt-1">
            Centralized lead intelligence across Franchisee, EPC Signup & EPC Sales segments, campaigns, and actual conversions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate('/lead-marketing-panel/upload')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
          >
            <FaFileUpload /> Upload Leads
          </button>
          <button
            onClick={() => navigate('/lead-marketing-panel/geo-map')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
          >
            <FaMapMarkedAlt /> Geo Map
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            <FaSyncAlt className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase text-slate-500">{k.label}</span>
                <span className={`p-2 rounded-xl ${k.color}`}><Icon className="w-4 h-4" /></span>
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {loading ? '...' : typeof k.value === 'number' ? k.value.toLocaleString('en-IN') : k.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Commercial Impact Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-5">
          <p className="text-xs uppercase font-bold opacity-80">Total Commercial Orders</p>
          <p className="text-3xl font-black mt-1">{(data?.total_orders ?? 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-5">
          <p className="text-xs uppercase font-bold opacity-80">Total Sales Value</p>
          <p className="text-3xl font-black mt-1">₹ {(data?.total_sales_value ?? 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5">
          <p className="text-xs uppercase font-bold opacity-80">Total Converted Capacity</p>
          <p className="text-3xl font-black mt-1">{(data?.total_converted_kw ?? 0).toLocaleString('en-IN')} kW</p>
        </div>
      </div>

      {/* Recent Imports & Recent Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
          <h3 className="text-sm font-bold mb-3">Recent Lead Imports (Live DB)</h3>
          {(data?.recent_imports || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No Excel/CSV uploads recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.recent_imports.map((imp) => (
                <div key={imp._id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">{imp.file_name} ({imp.sheet_name})</p>
                    <p className="text-[11px] text-slate-400">Segment: {imp.primary_segment} • By {imp.uploaded_by}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-emerald-600">+{imp.inserted_count} New</span>
                    <span className="block text-[10px] text-slate-400">{imp.updated_count} Updated • {imp.skipped_count} Skipped</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
          <h3 className="text-sm font-bold mb-3">Recent Email Campaigns (Live DB)</h3>
          {(data?.recent_campaigns || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No campaigns created yet.</p>
          ) : (
            <div className="space-y-2">
              {data.recent_campaigns.map((c) => (
                <div key={c._id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">{c.campaign_name}</p>
                    <p className="text-[11px] text-slate-400">{c.campaign_id} • {c.eligible_count} Eligible Leads</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold uppercase">
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
