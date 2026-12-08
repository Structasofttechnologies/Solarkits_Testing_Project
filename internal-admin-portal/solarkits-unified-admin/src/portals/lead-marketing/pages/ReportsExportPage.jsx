import React, { useState, useEffect, useCallback } from 'react';
import { FaFileExcel, FaFilePdf, FaSyncAlt } from 'react-icons/fa';
import { fetchReportData } from '../services/leadMarketingApi';
import { exportRowsToExcelCsv } from '../utils/spreadsheetUtils';

const REPORT_TYPES = [
  { key: 'lead_master', label: '01. Complete Lead Master Database' },
  { key: 'primary_segment', label: '02. Primary Segment-Wise Database' },
  { key: 'subgroup_wise', label: '03. Sub-group-Wise Database' },
  { key: 'geo_wise', label: '04. Country / State / District / Cluster Leads' },
  { key: 'bde_allocation', label: '05. BDE-Wise Lead Allocation' },
  { key: 'campaign_performance', label: '06. Campaign-Wise Performance' },
  { key: 'campaign_geo', label: '07. Campaign-Wise Geographical Analytics' },
  { key: 'lead_engagement', label: '08. Lead Engagement Report' },
  { key: 'inquiry_quotation', label: '09. Inquiry & Quotation Report' },
  { key: 'lead_to_order', label: '10. Lead-to-Order Conversion Report' },
  { key: 'franchisee_conversion', label: '11. Franchisee Conversion Report' },
  { key: 'epc_registration', label: '12. EPC Registration Report' },
  { key: 'epc_sales_revenue', label: '13. EPC Sales & Revenue Report' },
  { key: 'combined_marketing', label: '14. Combined Marketing Performance Report' }
];

export default function ReportsExportPage() {
  const [reportType, setReportType] = useState('lead_master');
  const [segmentFilter, setSegmentFilter] = useState('all');
  const [dateRange, setDateRange] = useState('all');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchReportData({
        report_type: reportType,
        primary_segment: segmentFilter,
        date_range: dateRange
      });
      setRows(res?.data || []);
    } finally {
      setLoading(false);
    }
  }, [reportType, segmentFilter, dateRange]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportExcel = () => {
    if (rows.length === 0) return alert('No records to export.');
    const flat = rows.map((r) => ({
      ID: r.lead_id || r.campaign_id || r.order_id || r._id,
      Name_Company: r.company_name || r.campaign_name || r.order_category || '',
      Segment: r.primary_segment || (r.primary_segments || []).join(', '),
      Email: r.email || '',
      Mobile: r.mobile || '',
      State: r.state || '',
      District: r.district || '',
      Cluster: r.cluster || '',
      Status: r.lead_status || r.status || r.order_status || '',
      Value_INR: r.order_value ?? '',
      Capacity_kW: r.order_capacity_kw ?? '',
      Date: r.created_at || r.converted_at || ''
    }));
    exportRowsToExcelCsv(flat, `solarkits_${reportType}_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">Reports & Export Management</h1>
          <p className="text-xs text-slate-500 mt-1">All 14 FRD marketing, conversion, geo, and revenue reports in Excel & PDF.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleExportExcel} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
            <FaFileExcel /> Download Excel
          </button>
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white font-bold cursor-pointer">
            <FaFilePdf /> Print / Save PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 grid grid-cols-1 md:grid-cols-4 gap-3">
        <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="md:col-span-2 px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
          {REPORT_TYPES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        <select value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
          <option value="all">All Segments</option>
          <option value="franchisee">Franchisee Leads</option>
          <option value="epc_signup">EPC Signup Leads</option>
          <option value="epc_sales">EPC Sales Leads</option>
        </select>
        <div className="flex gap-2">
          <select value={dateRange} onChange={(e) => setDateRange(e.target.value)} className="flex-1 px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="current_month">Current Month</option>
            <option value="financial_year">Financial Year</option>
          </select>
          <button onClick={loadReport} className="px-3 py-2 rounded-xl border cursor-pointer"><FaSyncAlt className={loading ? 'animate-spin' : ''} /></button>
        </div>
      </div>

      {/* Preview Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <p className="font-bold mb-3">Preview ({rows.length} records)</p>
        <table className="w-full text-left">
          <thead className="border-b text-[11px] uppercase text-slate-500">
            <tr><th className="p-2">Ref ID</th><th className="p-2">Company / Name</th><th className="p-2">Segment</th><th className="p-2">Location</th><th className="p-2">Status / Value</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.slice(0, 100).map((r) => (
              <tr key={r._id}>
                <td className="p-2 font-mono font-bold text-indigo-600">{r.lead_id || r.campaign_id || r.order_id || r._id}</td>
                <td className="p-2 font-bold">{r.company_name || r.campaign_name || r.order_category || '—'}</td>
                <td className="p-2">{r.primary_segment || (r.primary_segments || []).join(', ')}</td>
                <td className="p-2">{[r.district, r.state, r.country].filter(Boolean).join(', ') || '—'}</td>
                <td className="p-2">{r.lead_status || r.status || r.order_status || ''} {r.order_value ? `• ₹${r.order_value}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
