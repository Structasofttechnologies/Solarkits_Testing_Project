import React, { useEffect, useState, useCallback } from 'react';
import { FaMapMarkedAlt, FaGlobe, FaDownload, FaSyncAlt } from 'react-icons/fa';
import { fetchGeoMapAnalytics, fetchLeads, fetchSettingsAndMasters } from '../services/leadMarketingApi';
import { exportRowsToExcelCsv } from '../utils/spreadsheetUtils';

export default function GeoLeadMapPage() {
  const [geoData, setGeoData] = useState({ countries: [], states: [], districts: [], clusters: [] });
  const [masters, setMasters] = useState({ subgroups: [], settings: {} });
  const [filters, setFilters] = useState({ primary_segment: 'all', subgroup_id: '', country: '', state: '', district: '', cluster: '', lead_status: '' });
  const [selectedState, setSelectedState] = useState(null);
  const [selectedDistrict, setSelectedDistrict] = useState(null);
  const [districtLeads, setDistrictLeads] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadGeo = useCallback(async () => {
    setLoading(true);
    try {
      const params = { ...filters };
      Object.keys(params).forEach((k) => { if (!params[k] || params[k] === 'all') delete params[k]; });
      const res = await fetchGeoMapAnalytics(params);
      setGeoData(res?.data || { countries: [], states: [], districts: [], clusters: [] });
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchSettingsAndMasters().then((r) => setMasters(r?.data || { subgroups: [], settings: {} }));
  }, []);

  useEffect(() => {
    loadGeo();
  }, [loadGeo]);

  const handleStateClick = (st) => {
    setSelectedState(st);
    setSelectedDistrict(null);
    setDistrictLeads([]);
  };

  const handleDistrictClick = async (dist) => {
    setSelectedDistrict(dist);
    const res = await fetchLeads({ state: dist.state, district: dist.district, limit: 200 });
    setDistrictLeads(res?.data || []);
  };

  const handleExportDistrict = () => {
    if (districtLeads.length === 0) return;
    exportRowsToExcelCsv(
      districtLeads.map((l) => ({
        Lead_ID: l.lead_id, Company: l.company_name, Contact: l.contact_person,
        Email: l.email, Mobile: l.mobile, Segment: l.primary_segment,
        State: l.state, District: l.district, Cluster: l.cluster, Status: l.lead_status
      })),
      `${selectedDistrict?.district || 'district'}_leads.csv`
    );
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaMapMarkedAlt className="text-indigo-600" /> Geographical Lead Map & State-Cluster Intelligence
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Interactive Country → State → District → Solarkits Cluster drill-down based on unique Lead IDs.
          </p>
        </div>
        <button onClick={loadGeo} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer">
          <FaSyncAlt className={loading ? 'animate-spin' : ''} /> Refresh Map Data
        </button>
      </div>

      {/* Map Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 grid grid-cols-2 md:grid-cols-5 gap-3">
        <select value={filters.primary_segment} onChange={(e) => setFilters({ ...filters, primary_segment: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
          <option value="all">All Primary Segments</option>
          <option value="franchisee">Franchisee Leads</option>
          <option value="epc_signup">EPC Signup Leads</option>
          <option value="epc_sales">EPC Sales Leads</option>
        </select>
        <select value={filters.subgroup_id} onChange={(e) => setFilters({ ...filters, subgroup_id: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
          <option value="">All Sub-groups</option>
          {(masters.subgroups || []).map((sg) => <option key={sg._id} value={sg._id}>{sg.name}</option>)}
        </select>
        <input placeholder="Country..." value={filters.country} onChange={(e) => setFilters({ ...filters, country: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
        <input placeholder="Cluster..." value={filters.cluster} onChange={(e) => setFilters({ ...filters, cluster: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
        <select value={filters.lead_status} onChange={(e) => setFilters({ ...filters, lead_status: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
          <option value="">All Lead Statuses</option>
          {(masters.settings?.lead_statuses || []).map((st) => <option key={st} value={st}>{st}</option>)}
        </select>
      </div>

      {/* World / Country Distribution */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
        <h3 className="font-bold text-sm mb-3 flex items-center gap-2"><FaGlobe className="text-blue-600" /> Country-Wise Distribution</h3>
        <div className="flex flex-wrap gap-3">
          {geoData.countries.length === 0 ? (
            <p className="text-slate-400">No geographical data available yet.</p>
          ) : (
            geoData.countries.map((c) => (
              <button
                key={c._id}
                onClick={() => setFilters({ ...filters, country: c._id === filters.country ? '' : c._id })}
                className={`p-3 rounded-xl border text-left cursor-pointer ${filters.country === c._id ? 'border-indigo-600 bg-indigo-50/40' : 'border-slate-200'}`}
              >
                <p className="font-bold text-sm">{c._id}</p>
                <p className="text-slate-500">Unique Leads: <strong>{c.total_leads}</strong></p>
                <div className="flex gap-2 mt-1 text-[10px]">
                  <span className="text-purple-600">F: {c.franchisee}</span>
                  <span className="text-blue-600">S: {c.epc_signup}</span>
                  <span className="text-emerald-600">O: {c.epc_sales}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* State Interactive Grid + State Details Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
          <h3 className="font-bold text-sm mb-3">State-Wise Unique Lead Intelligence (Click any state)</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
            {geoData.states.map((st) => (
              <button
                key={st._id}
                onClick={() => handleStateClick(st)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  selectedState?._id === st._id ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30' : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                }`}
              >
                <p className="font-bold text-sm truncate">{st._id}</p>
                <p className="text-xl font-black text-indigo-600 mt-0.5">{st.total_leads}</p>
                <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] font-semibold">
                  <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">Fr: {st.franchisee}</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">Sig: {st.epc_signup}</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Sal: {st.epc_sales}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Selected State Breakdown & Districts */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
          {!selectedState ? (
            <div className="py-16 text-center text-slate-400">Select a State to view segment breakdown & districts.</div>
          ) : (
            <>
              <div>
                <h3 className="text-lg font-black">{selectedState._id}</h3>
                <p className="text-slate-500">Total Unique Leads: <strong>{selectedState.total_leads}</strong></p>
                <div className="grid grid-cols-2 gap-2 mt-3 text-[11px]">
                  <div className="p-2 rounded-lg bg-purple-50 text-purple-700 font-bold">Franchisee: {selectedState.franchisee}</div>
                  <div className="p-2 rounded-lg bg-blue-50 text-blue-700 font-bold">EPC Signup: {selectedState.epc_signup}</div>
                  <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700 font-bold">EPC Sales: {selectedState.epc_sales}</div>
                  <div className="p-2 rounded-lg bg-amber-50 text-amber-700 font-bold">Converted: {selectedState.converted}</div>
                  <div className="p-2 rounded-lg bg-slate-100 text-slate-700">Active: {selectedState.active_leads}</div>
                  <div className="p-2 rounded-lg bg-rose-50 text-rose-700">Inactive: {selectedState.inactive_leads}</div>
                </div>
              </div>

              <div>
                <h4 className="font-bold mb-2">Districts in {selectedState._id} (Click to open DB)</h4>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {geoData.districts
                    .filter((d) => d.state === selectedState._id)
                    .map((d) => (
                      <button
                        key={d.district}
                        onClick={() => handleDistrictClick(d)}
                        className="w-full p-2.5 rounded-lg border border-slate-200 hover:border-indigo-500 flex items-center justify-between cursor-pointer"
                      >
                        <span className="font-bold">{d.district}</span>
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">{d.total_leads}</span>
                      </button>
                    ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* District Database Table */}
      {selectedDistrict && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">{selectedDistrict.district}, {selectedDistrict.state} — Lead Database ({districtLeads.length})</h3>
            <button onClick={handleExportDistrict} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
              <FaDownload /> Export District Leads
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b text-[11px] uppercase text-slate-500">
                <tr><th className="p-2">Lead ID</th><th className="p-2">Company</th><th className="p-2">Contact</th><th className="p-2">Segment</th><th className="p-2">Cluster</th><th className="p-2">Status</th></tr>
              </thead>
              <tbody className="divide-y">
                {districtLeads.map((l) => (
                  <tr key={l._id}>
                    <td className="p-2 font-mono font-bold text-indigo-600">{l.lead_id}</td>
                    <td className="p-2 font-bold">{l.company_name}</td>
                    <td className="p-2">{l.contact_person} • {l.email}</td>
                    <td className="p-2">{l.primary_segment}</td>
                    <td className="p-2">{l.cluster || '—'}</td>
                    <td className="p-2">{l.lead_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
