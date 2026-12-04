import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaBullhorn,
  FaFilter,
  FaGlobeAsia,
  FaIndustry,
  FaBoxes,
  FaSyncAlt,
  FaMapMarkedAlt,
  FaUsers,
  FaCheckCircle,
  FaTimes
} from 'react-icons/fa';
import LeadGeoMapVisualizer from '../../../lead-marketing/components/LeadGeoMapVisualizer';
import { marketingHttp, extractApiError } from './services/marketingApi';

export default function KitIndustryDemandSection({ onOpenTerritoryMap }) {
  const navigate = useNavigate();

  const [filters, setFilters] = useState({
    industry_id: '',
    category_id: '',
    subcategory_id: '',
    kit_id: '',
    state_name: 'ALL',
    cluster_name: 'ALL',
    district_name: 'ALL',
    consent_only: false
  });

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mapMode, setMapMode] = useState('india'); // 'india' | 'district'
  const [activeTab, setActiveTab] = useState('kits'); // 'kits' | 'industries' | 'states' | 'clusters' | 'districts' | 'epcs'
  const [inspectModal, setInspectModal] = useState(null);

  const fetchDemandGeo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (filters.industry_id) qs.set('industry_id', filters.industry_id);
      if (filters.category_id) qs.set('category_id', filters.category_id);
      if (filters.subcategory_id) qs.set('subcategory_id', filters.subcategory_id);
      if (filters.kit_id) qs.set('kit_id', filters.kit_id);
      if (filters.state_name && filters.state_name !== 'ALL') qs.set('state_name', filters.state_name);
      if (filters.cluster_name && filters.cluster_name !== 'ALL') qs.set('cluster_name', filters.cluster_name);
      if (filters.district_name && filters.district_name !== 'ALL') qs.set('district_name', filters.district_name);
      if (filters.consent_only) qs.set('consent_only', 'true');

      const res = await marketingHttp.get(`/kit-demand-geo?${qs.toString()}`);
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err) {
      setError(extractApiError(err, 'Failed to load EPC kit & industry preference demand'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchDemandGeo();
  }, [fetchDemandGeo]);

  const opts = data?.filter_options || {
    industries: [],
    categories: [],
    subcategories: [],
    kits: [],
    states: [],
    clusters: [],
    districts: []
  };

  const cascadingClusters = useMemo(() => {
    const list = opts.clusters || [];
    if (!filters.state_name || filters.state_name === 'ALL') return list;
    return list.filter((c) => String(c.state_name || '').toLowerCase() === filters.state_name.toLowerCase());
  }, [opts.clusters, filters.state_name]);

  const cascadingDistricts = useMemo(() => {
    let list = opts.districts || [];
    if (filters.state_name && filters.state_name !== 'ALL') {
      list = list.filter((d) => String(d.state_name || '').toLowerCase() === filters.state_name.toLowerCase());
    }
    if (filters.cluster_name && filters.cluster_name !== 'ALL') {
      list = list.filter((d) => String(d.cluster_name || '').toLowerCase() === filters.cluster_name.toLowerCase());
    }
    return list;
  }, [opts.districts, filters.state_name, filters.cluster_name]);

  const handleResetFilters = () => {
    setFilters({
      industry_id: '',
      category_id: '',
      subcategory_id: '',
      kit_id: '',
      state_name: 'ALL',
      cluster_name: 'ALL',
      district_name: 'ALL',
      consent_only: false
    });
    setMapMode('india');
  };

  const handleRunCampaign = (scope = {}, label = '') => {
    const cleanVal = (v) =>
      v && v !== 'ALL' && !['Unspecified State', 'Unassigned Cluster', 'Unspecified District'].includes(v) ? v : '';

    const stateName = cleanVal(scope.state_name !== undefined ? scope.state_name : filters.state_name);
    const clusterName = cleanVal(scope.cluster_name !== undefined ? scope.cluster_name : filters.cluster_name);
    const districtName = cleanVal(scope.district_name !== undefined ? scope.district_name : filters.district_name);
    const kitId = scope.kit_id !== undefined ? scope.kit_id : filters.kit_id;
    const industryId = scope.industry_id !== undefined ? scope.industry_id : filters.industry_id;

    const allEpcs = data?.epcs || [];
    const matchedEpcs = allEpcs.filter((e) => {
      if (stateName && String(e.state_name || '').toLowerCase() !== stateName.toLowerCase()) return false;
      if (clusterName && String(e.cluster_name || '').toLowerCase() !== clusterName.toLowerCase()) return false;
      if (districtName && String(e.district_name || '').toLowerCase() !== districtName.toLowerCase()) return false;
      if (kitId && !(e.selected_kit_ids || []).includes(String(kitId))) return false;
      if (industryId && !(e.selected_industry_ids || []).includes(String(industryId))) return false;
      return true;
    });

    const recipientEmails = Array.from(
      new Set(matchedEpcs.map((e) => String(e.email || '').trim().toLowerCase()).filter(Boolean))
    );

    const kitIdsToPrefill = Array.isArray(scope.kit_ids) && scope.kit_ids.length > 0
      ? scope.kit_ids
      : kitId
        ? [String(kitId)]
        : Array.from(new Set(matchedEpcs.flatMap((e) => e.selected_kit_ids || []))).slice(0, 10);

    const autoLabel =
      label ||
      [districtName, clusterName, stateName].filter(Boolean).join(', ') ||
      'Kit & Industry Demand';

    const prefill = {
      state_name: stateName,
      cluster_name: clusterName,
      district_name: districtName,
      selected_kit_ids: kitIdsToPrefill,
      recipient_emails: recipientEmails,
      label: autoLabel
    };

    const qs = new URLSearchParams();
    qs.set('from_territory', '1');
    if (prefill.state_name) qs.set('state_name', prefill.state_name);
    if (prefill.cluster_name) qs.set('cluster_name', prefill.cluster_name);
    if (prefill.district_name) qs.set('district_name', prefill.district_name);

    setInspectModal(null);
    navigate(`/marketing-panel/create-campaign?${qs.toString()}`, {
      state: { territoryPrefill: prefill }
    });
  };

  const kpis = data?.kpis || {};
  const statesList = data?.states || [];
  const clustersList = data?.clusters || [];
  const districtsList = data?.districts || [];
  const byKit = data?.by_kit || [];
  const byIndustry = data?.by_industry || [];
  const epcsList = data?.epcs || [];

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaBoxes className="text-indigo-600" />
            <span>EPC Marketing Preferences · Kit &amp; Industry Demand Map</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live state, cluster, and district-wise demand from EPC industry &amp; kit preferences. Launch targeted campaigns directly on high-demand territories and kits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenTerritoryMap && (
            <button
              type="button"
              onClick={onOpenTerritoryMap}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
            >
              <FaMapMarkedAlt /> Live Territory Map
            </button>
          )}
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 cursor-pointer"
          >
            <FaSyncAlt /> Reset Filters
          </button>
          <button
            type="button"
            onClick={() => handleRunCampaign({}, 'Filtered Kit & Industry Demand')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
          >
            <FaBullhorn /> Run Campaign ({epcsList.length} EPCs)
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Dynamic DB Filters */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
            <FaFilter className="text-indigo-600" /> Dynamic Industry, Kit &amp; Geo Filters
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.consent_only}
              onChange={(e) => setFilters((f) => ({ ...f, consent_only: e.target.checked }))}
              className="rounded border-slate-300 text-indigo-600"
            />
            Marketing Opt-in Only
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <select
            value={filters.industry_id}
            onChange={(e) => setFilters((f) => ({ ...f, industry_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Industry Types ({opts.industries.length})</option>
            {opts.industries.map((ind) => (
              <option key={ind._id} value={ind._id}>{ind.name}</option>
            ))}
          </select>

          <select
            value={filters.category_id}
            onChange={(e) => setFilters((f) => ({ ...f, category_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Categories ({opts.categories.length})</option>
            {opts.categories.map((c) => (
              <option key={c._id} value={c._id}>{c.name}</option>
            ))}
          </select>

          <select
            value={filters.subcategory_id}
            onChange={(e) => setFilters((f) => ({ ...f, subcategory_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Sub-Categories ({opts.subcategories.length})</option>
            {opts.subcategories.map((sc) => (
              <option key={sc._id} value={sc._id}>{sc.name}</option>
            ))}
          </select>

          <select
            value={filters.kit_id}
            onChange={(e) => setFilters((f) => ({ ...f, kit_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-bold text-indigo-700 dark:text-indigo-300"
          >
            <option value="">All Demanded Kits ({opts.kits.length})</option>
            {opts.kits.map((k) => (
              <option key={k._id} value={k._id}>{k.name}</option>
            ))}
          </select>

          <select
            value={filters.state_name}
            onChange={(e) => {
              const st = e.target.value;
              setFilters((f) => ({ ...f, state_name: st, cluster_name: 'ALL', district_name: 'ALL' }));
              setMapMode(st !== 'ALL' ? 'district' : 'india');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All States ({opts.states.length})</option>
            {opts.states.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={filters.cluster_name}
            onChange={(e) => {
              const cl = e.target.value;
              setFilters((f) => ({ ...f, cluster_name: cl, district_name: 'ALL' }));
              if (cl !== 'ALL') setMapMode('district');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-bold text-teal-700 dark:text-teal-300"
          >
            <option value="ALL">All Clusters ({cascadingClusters.length})</option>
            {cascadingClusters.map((c) => (
              <option key={`${c.state_name}-${c.name}`} value={c.name}>{c.name}</option>
            ))}
          </select>

          <select
            value={filters.district_name}
            onChange={(e) => {
              const dn = e.target.value;
              setFilters((f) => ({ ...f, district_name: dn }));
              if (dn !== 'ALL') setMapMode('district');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Districts ({cascadingDistricts.length})</option>
            {cascadingDistricts.map((d) => (
              <option key={`${d.state_name}-${d.name}`} value={d.name}>{d.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setInspectModal({ title: 'Matching EPC Preferences', epcs: epcsList })}
            className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-teal-600 hover:opacity-90 text-white font-bold cursor-pointer flex items-center justify-center gap-1.5"
          >
            <FaUsers /> View Matching EPCs ({epcsList.length})
          </button>
        </div>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'EPCs with Preferences', val: kpis.total_epcs_with_prefs ?? 0, sub: 'Submitted Profiles' },
          { label: 'Industries Demanded', val: kpis.total_industries ?? 0, sub: 'Active Verticals' },
          { label: 'Kits Demanded', val: kpis.total_kits_demanded ?? 0, sub: 'Unique Combo Kits' },
          { label: 'States Covered', val: kpis.states_covered ?? 0, sub: 'Geo Footprint' },
          { label: 'Clusters Covered', val: kpis.clusters_covered ?? 0, sub: 'Active Clusters' },
          { label: 'Opt-in (Email / WA)', val: `${kpis.email_consented ?? 0} / ${kpis.whatsapp_consented ?? 0}`, sub: 'Marketing Consent', raw: true }
        ].map((card) => (
          <div key={card.label} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{card.label}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
              {loading ? '—' : card.raw ? card.val : Number(card.val).toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Interactive Geo Map + Top Demand Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 xl:order-2 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs font-bold">
              {[
                { id: 'india', label: 'India State Demand Map' },
                { id: 'district', label: filters.state_name !== 'ALL' ? `${filters.state_name} Districts` : 'All India Districts' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMapMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    mapMode === m.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {filters.state_name !== 'ALL' && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
              >
                ← Reset to All India
              </button>
            )}
          </div>

          <LeadGeoMapVisualizer
            countriesData={[]}
            statesData={statesList}
            clustersData={clustersList}
            districtsData={districtsList}
            districtClusterMap={data?.district_cluster_map || {}}
            mode={mapMode}
            selectedStateName={filters.state_name !== 'ALL' ? filters.state_name : ''}
            selectedClusterName={filters.cluster_name !== 'ALL' ? filters.cluster_name : ''}
            selectedDistrictName={filters.district_name !== 'ALL' ? filters.district_name : ''}
            onSelectState={(st) => {
              if (!st) return;
              setFilters((f) => ({ ...f, state_name: st, cluster_name: 'ALL', district_name: 'ALL' }));
              setMapMode('district');
            }}
            onSelectCluster={(cl, st) => {
              if (!cl) return;
              setFilters((f) => ({ ...f, state_name: st || f.state_name, cluster_name: cl, district_name: 'ALL' }));
              setMapMode('district');
            }}
            onSelectDistrict={(dist, st) => {
              if (!dist) return;
              setFilters((f) => ({ ...f, state_name: st || f.state_name, district_name: dist }));
              setMapMode('district');
            }}
          />
        </div>

        {/* Left: Top Demanded Kits & Industries */}
        <div className="xl:col-span-5 xl:order-1 space-y-4">
          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <FaBoxes className="text-indigo-500" /> Top Demanded Kits
              </div>
              <span className="text-[11px] text-slate-400">{byKit.length} total</span>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {byKit.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">No kit preference data for current filters.</div>
              ) : (
                byKit.slice(0, 8).map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700/60"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{k.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {k.state_count} states · Top: {(k.top_states || []).slice(0, 2).map((s) => `${s.name} (${s.count})`).join(', ') || '—'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-black">
                        {k.epc_count} EPCs
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRunCampaign({ kit_id: k.id, kit_ids: [k.id] }, k.name)}
                        className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] cursor-pointer"
                        title={`Run Campaign for ${k.name}`}
                      >
                        <FaBullhorn />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <FaIndustry className="text-emerald-500" /> Top Demanded Industry Types
              </div>
              <span className="text-[11px] text-slate-400">{byIndustry.length} total</span>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {byIndustry.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">No industry preference data for current filters.</div>
              ) : (
                byIndustry.slice(0, 8).map((ind) => (
                  <div
                    key={ind.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700/60"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{ind.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {ind.state_count} states · Kits: {(ind.top_kits || []).slice(0, 2).map((k) => k.name).join(', ') || '—'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-black">
                        {ind.epc_count} EPCs
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRunCampaign({ industry_id: ind.id }, ind.name)}
                        className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] cursor-pointer"
                        title={`Run Campaign for ${ind.name}`}
                      >
                        <FaBullhorn />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Breakdown Tables with Run Campaign on Every Row */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-xs font-bold">
          {[
            { id: 'kits', label: `Kit Demand (${byKit.length})` },
            { id: 'industries', label: `Industry Demand (${byIndustry.length})` },
            { id: 'states', label: `State Demand (${statesList.length})` },
            { id: 'clusters', label: `Cluster Demand (${clustersList.length})` },
            { id: 'districts', label: `District Demand (${districtsList.length})` },
            { id: 'epcs', label: `Matching EPCs (${epcsList.length})` }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl cursor-pointer transition ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {activeTab === 'kits' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Kit Name</th>
                  <th className="px-4 py-3 text-right">EPC Demand</th>
                  <th className="px-4 py-3 text-right">States</th>
                  <th className="px-4 py-3">Top States</th>
                  <th className="px-4 py-3">Top Clusters</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {byKit.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{k.name}</td>
                    <td className="px-4 py-2.5 text-right font-black text-indigo-600">{k.epc_count}</td>
                    <td className="px-4 py-2.5 text-right">{k.state_count}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {(k.top_states || []).map((s) => `${s.name} (${s.count})`).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {(k.top_clusters || []).map((c) => `${c.name} (${c.count})`).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRunCampaign({ kit_id: k.id, kit_ids: [k.id] }, k.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                      >
                        <FaBullhorn className="text-[10px]" /> Run Campaign
                      </button>
                    </td>
                  </tr>
                ))}
                {byKit.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No kit demand records found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'industries' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Industry Type</th>
                  <th className="px-4 py-3 text-right">EPC Demand</th>
                  <th className="px-4 py-3 text-right">States</th>
                  <th className="px-4 py-3">Top Demanded Kits</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {byIndustry.map((ind) => (
                  <tr key={ind.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{ind.name}</td>
                    <td className="px-4 py-2.5 text-right font-black text-emerald-600">{ind.epc_count}</td>
                    <td className="px-4 py-2.5 text-right">{ind.state_count}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {(ind.top_kits || []).map((k) => `${k.name} (${k.count})`).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRunCampaign({ industry_id: ind.id }, ind.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                      >
                        <FaBullhorn className="text-[10px]" /> Run Campaign
                      </button>
                    </td>
                  </tr>
                ))}
                {byIndustry.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">No industry demand records found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {(activeTab === 'states' || activeTab === 'clusters' || activeTab === 'districts') && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Region</th>
                  {activeTab !== 'states' && <th className="px-4 py-3">State</th>}
                  {activeTab === 'districts' && <th className="px-4 py-3">Cluster</th>}
                  <th className="px-4 py-3 text-right">EPCs</th>
                  <th className="px-4 py-3">Top Industries</th>
                  <th className="px-4 py-3">Top Demanded Kits</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {(activeTab === 'states' ? statesList : activeTab === 'clusters' ? clustersList : districtsList).map((row) => (
                  <tr key={`${activeTab}-${row.state_name || ''}-${row.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{row.name}</td>
                    {activeTab !== 'states' && <td className="px-4 py-2.5 text-slate-500">{row.state_name || '—'}</td>}
                    {activeTab === 'districts' && <td className="px-4 py-2.5 text-slate-500">{row.cluster_name || '—'}</td>}
                    <td className="px-4 py-2.5 text-right font-black text-indigo-600">{row.epc_count}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {(row.top_industries || []).map((i) => `${i.name} (${i.count})`).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {(row.top_kits || []).map((k) => `${k.name} (${k.count})`).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeTab === 'states') {
                            handleRunCampaign({ state_name: row.name, cluster_name: 'ALL', district_name: 'ALL', kit_ids: row.kit_ids }, row.name);
                          } else if (activeTab === 'clusters') {
                            handleRunCampaign({ state_name: row.state_name || filters.state_name, cluster_name: row.name, district_name: 'ALL', kit_ids: row.kit_ids }, row.name);
                          } else {
                            handleRunCampaign({ state_name: row.state_name || filters.state_name, cluster_name: row.cluster_name || filters.cluster_name, district_name: row.name, kit_ids: row.kit_ids }, row.name);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                      >
                        <FaBullhorn className="text-[10px]" /> Run Campaign
                      </button>
                    </td>
                  </tr>
                ))}
                {((activeTab === 'states' && statesList.length === 0) ||
                  (activeTab === 'clusters' && clustersList.length === 0) ||
                  (activeTab === 'districts' && districtsList.length === 0)) && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No regional demand data found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'epcs' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Company / Contact</th>
                  <th className="px-4 py-3">State / Cluster / District</th>
                  <th className="px-4 py-3">Preferred Industries</th>
                  <th className="px-4 py-3">Preferred Kits</th>
                  <th className="px-4 py-3">Consent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {epcsList.slice(0, 100).map((e) => (
                  <tr key={e.epc_id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-slate-900 dark:text-white">{e.company_name}</div>
                      <div className="text-[11px] text-slate-400">{e.email || e.phone || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {[e.state_name, e.cluster_name, e.district_name].filter(Boolean).join(' · ')}
                    </td>
                    <td className="px-4 py-2.5">{(e.selected_industry_names || []).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5">{(e.selected_kit_names || []).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                        <FaCheckCircle />
                        {[e.email_marketing_consent ? 'Email' : '', e.whatsapp_marketing_consent ? 'WA' : ''].filter(Boolean).join(' + ') || 'None'}
                      </span>
                    </td>
                  </tr>
                ))}
                {epcsList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">No EPC preferences matched these filters.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Inspect Matching EPCs Modal */}
      {inspectModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 w-full max-w-4xl max-h-[85vh] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">{inspectModal.title}</h3>
                <p className="text-xs text-slate-500 mt-0.5">Showing {inspectModal.epcs.length} matched EPCs</p>
              </div>
              <div className="flex items-center gap-2">
                {inspectModal.epcs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleRunCampaign({}, inspectModal.title)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <FaBullhorn /> Run Campaign on These EPCs
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectModal(null)}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <FaTimes />
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5">Company</th>
                    <th className="px-4 py-2.5">Email / Phone</th>
                    <th className="px-4 py-2.5">State / Cluster / District</th>
                    <th className="px-4 py-2.5">Industries</th>
                    <th className="px-4 py-2.5">Kits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {inspectModal.epcs.map((e) => (
                    <tr key={e.epc_id}>
                      <td className="px-4 py-2.5 font-bold">{e.company_name}</td>
                      <td className="px-4 py-2.5 text-slate-500">
                        <div>{e.email || '—'}</div>
                        <div>{e.phone || ''}</div>
                      </td>
                      <td className="px-4 py-2.5">{[e.state_name, e.cluster_name, e.district_name].filter(Boolean).join(' · ')}</td>
                      <td className="px-4 py-2.5">{(e.selected_industry_names || []).join(', ') || '—'}</td>
                      <td className="px-4 py-2.5">{(e.selected_kit_names || []).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
