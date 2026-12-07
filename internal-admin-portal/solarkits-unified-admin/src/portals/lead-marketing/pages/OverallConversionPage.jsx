import React, { useEffect, useState, useCallback } from 'react';
import { FaFunnelDollar, FaSyncAlt } from 'react-icons/fa';
import { fetchOverallConversion } from '../services/leadMarketingApi';

const SEGMENT_NAMES = {
  franchisee: 'Franchisee Leads',
  epc_signup: 'EPC Signup Leads',
  epc_sales: 'EPC Sales Leads'
};

export default function OverallConversionPage() {
  const [data, setData] = useState(null);
  const [attributionModel, setAttributionModel] = useState('last_touch');
  const [dateRange, setDateRange] = useState('30d');
  const [primarySegment, setPrimarySegment] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchOverallConversion({
        attribution_model: attributionModel,
        date_range: dateRange,
        primary_segment: primarySegment
      });
      setData(res?.data || null);
    } finally {
      setLoading(false);
    }
  }, [attributionModel, dateRange, primarySegment]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaFunnelDollar className="text-emerald-600" /> Overall Combined Conversion Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Consolidated cross-segment performance, attribution model switching, and combined geo intelligence.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select value={attributionModel} onChange={(e) => setAttributionModel(e.target.value)} className="px-3 py-2 rounded-xl border bg-indigo-50 text-indigo-700 font-bold">
            <option value="last_touch">Attribution: Last-Touch</option>
            <option value="first_touch">Attribution: First-Touch</option>
          </select>
          <select value={dateRange} onChange={(e) => setDateRange(e.target.value)} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-semibold">
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="current_month">Current Month</option>
            <option value="previous_month">Previous Month</option>
            <option value="financial_year">Financial Year</option>
            <option value="all">All Time</option>
          </select>
          <select value={primarySegment} onChange={(e) => setPrimarySegment(e.target.value)} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-semibold">
            <option value="all">All Segments Combined</option>
            <option value="franchisee">Franchisee Only</option>
            <option value="epc_signup">EPC Signup Only</option>
            <option value="epc_sales">EPC Sales Only</option>
          </select>
          <button onClick={load} className="px-3 py-2 rounded-xl border font-bold cursor-pointer">
            <FaSyncAlt className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Revenue & Orders Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border">
          <p className="text-[11px] uppercase font-bold text-slate-500">Total Commercial Orders</p>
          <p className="text-3xl font-black mt-1">{(data?.total_orders ?? 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border">
          <p className="text-[11px] uppercase font-bold text-slate-500">Total Sales Value</p>
          <p className="text-3xl font-black mt-1 text-emerald-600">₹ {(data?.total_sales_value ?? 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border">
          <p className="text-[11px] uppercase font-bold text-slate-500">Total Converted Capacity</p>
          <p className="text-3xl font-black mt-1 text-indigo-600">{(data?.total_converted_kw ?? 0).toLocaleString('en-IN')} kW</p>
        </div>
      </div>

      {/* Segment-wise Comparison Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-sm">Segment-Wise Performance Comparison</h3>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px] uppercase">
            Model: {attributionModel.replace('_', '-')}
          </span>
        </div>
        <table className="w-full text-left">
          <thead className="border-b text-[11px] uppercase text-slate-500">
            <tr>
              <th className="p-3">Segment</th>
              <th className="p-3">Total Leads</th>
              <th className="p-3">Campaigns Sent</th>
              <th className="p-3">Interested Leads</th>
              <th className="p-3">Follow-ups</th>
              <th className="p-3">Unique Converted</th>
              <th className="p-3">Conversion Ratio</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {(data?.comparison || []).map((row) => (
              <tr key={row.segment}>
                <td className="p-3 font-bold">{SEGMENT_NAMES[row.segment] || row.segment}</td>
                <td className="p-3">{row.total_leads.toLocaleString('en-IN')}</td>
                <td className="p-3">{row.campaigns_sent.toLocaleString('en-IN')}</td>
                <td className="p-3">{row.interested_leads.toLocaleString('en-IN')}</td>
                <td className="p-3">{row.followups.toLocaleString('en-IN')}</td>
                <td className="p-3 font-bold text-emerald-600">{row.converted.toLocaleString('en-IN')}</td>
                <td className="p-3 font-black">{row.conversion_ratio}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Combined Geo Breakdown */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <h3 className="font-bold text-sm mb-3">Combined State-Wise Distribution</h3>
        <table className="w-full text-left">
          <thead className="border-b text-[11px] uppercase text-slate-500">
            <tr><th className="p-2">State</th><th className="p-2">Total Unique Leads</th><th className="p-2">Franchisee</th><th className="p-2">EPC Signup</th><th className="p-2">EPC Sales</th></tr>
          </thead>
          <tbody className="divide-y">
            {(data?.geo_states || []).map((g) => (
              <tr key={g._id}>
                <td className="p-2 font-bold">{g._id}</td>
                <td className="p-2 font-bold">{g.total_leads}</td>
                <td className="p-2 text-purple-600">{g.franchisee}</td>
                <td className="p-2 text-blue-600">{g.epc_signup}</td>
                <td className="p-2 text-emerald-600">{g.epc_sales}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
