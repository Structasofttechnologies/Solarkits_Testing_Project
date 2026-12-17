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
    country_name: 'ALL',
    state_name: 'ALL',
    cluster_name: 'ALL',
    district_name: 'ALL',
    consent_only: false,
    epc_segment: 'all',
    interest_group: 'all',
    preference_status: 'submitted'
  });

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mapMode, setMapMode] = useState('india'); // 'world' | 'india' | 'district'
  const [tableMode, setTableMode] = useState('epcs'); // 'epcs' | 'geo'
  const [leftGeoMode, setLeftGeoMode] = useState(false);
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
      if (filters.country_name && filters.country_name !== 'ALL') qs.set('country_name', filters.country_name);
      if (filters.state_name && filters.state_name !== 'ALL') qs.set('state_name', filters.state_name);
      if (filters.cluster_name && filters.cluster_name !== 'ALL') qs.set('cluster_name', filters.cluster_name);
      if (filters.district_name && filters.district_name !== 'ALL') qs.set('district_name', filters.district_name);
      if (filters.consent_only) qs.set('consent_only', 'true');
      if (filters.epc_segment && filters.epc_segment !== 'all') qs.set('epc_segment', filters.epc_segment);
      if (filters.interest_group && filters.interest_group !== 'all') qs.set('interest_group', filters.interest_group);
      if (filters.preference_status) qs.set('preference_status', filters.preference_status);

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
    countries: [],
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

  const filteredCategoryOptions = useMemo(() => {
    const list = opts.categories || [];
    if (!filters.industry_id) return list;
    return list.filter((c) => !c.industry_id || String(c.industry_id) === String(filters.industry_id));
  }, [opts.categories, filters.industry_id]);

  const filteredSubcategoryOptions = useMemo(() => {
    const list = opts.subcategories || [];
    if (filters.category_id) {
      return list.filter((sc) => !sc.category_id || String(sc.category_id) === String(filters.category_id));
    }
    if (filters.industry_id) {
      const validCatIds = new Set(filteredCategoryOptions.map((c) => String(c._id)));
      return list.filter((sc) => !sc.category_id || validCatIds.has(String(sc.category_id)));
    }
    return list;
  }, [opts.subcategories, filters.category_id, filters.industry_id, filteredCategoryOptions]);

  const handleResetFilters = () => {
    setFilters({
      industry_id: '',
      category_id: '',
      subcategory_id: '',
      kit_id: '',
      country_name: 'ALL',
      state_name: 'ALL',
      cluster_name: 'ALL',
      district_name: 'ALL',
      consent_only: false,
      epc_segment: 'all',
      interest_group: 'all',
      preference_status: 'submitted'
    });
    setMapMode('india');
    setTableMode('epcs');
    setLeftGeoMode(false);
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
      country_name: cleanVal(scope.country_name !== undefined ? scope.country_name : filters.country_name),
      state_name: stateName,
      cluster_name: clusterName,
      district_name: districtName,
      selected_industry_ids: industryId ? [String(industryId)] : [],
      selected_category_id: scope.category_id !== undefined ? scope.category_id : filters.category_id,
      selected_subcategory_id: scope.subcategory_id !== undefined ? scope.subcategory_id : filters.subcategory_id,
      epc_segment: scope.epc_segment !== undefined ? scope.epc_segment : filters.epc_segment,
      preference_status: scope.preference_status !== undefined ? scope.preference_status : filters.preference_status,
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
  const countriesList = data?.countries || [];
  const statesList = data?.states || [];
  const clustersList = data?.clusters || [];
  const districtsList = data?.districts || [];
  const byKit = data?.by_kit || [];
  const byIndustry = data?.by_industry || [];
  const byCategory = data?.by_category || [];
  const bySubcategory = data?.by_subcategory || [];
  const byProjectType = data?.by_project_type || [];
  const epcsList = data?.epcs || [];
  const segCounts = kpis.segment_counts || { all: epcsList.length, registered: 0, verified: 0, buyer: 0 };

  const activeIndustryObj = byIndustry.find((i) => String(i.id) === String(filters.industry_id))
    || opts.industries.find((i) => String(i._id) === String(filters.industry_id));
  const activeCategoryObj = byCategory.find((c) => String(c.id) === String(filters.category_id))
    || opts.categories.find((c) => String(c._id) === String(filters.category_id));
  const drillCategories = filters.industry_id
    ? byCategory.filter((c) => (c.industry_ids || []).includes(String(filters.industry_id)))
    : [];
  const drillSubcategories = filters.category_id
    ? bySubcategory.filter((s) => (s.category_ids || []).includes(String(filters.category_id)))
    : [];

  const openViewModal = (title, predicate, runScope = {}) => {
    const matched = predicate ? epcsList.filter(predicate) : epcsList;
    setInspectModal({ title, epcs: matched, runScope });
  };

  const downloadEpcsCsv = (rows, filename = 'epc_preferences.csv') => {
    const headers = ['Company', 'Contact', 'Email', 'Phone', 'Segment', 'State', 'Cluster', 'District', 'Industries', 'Kits', 'Email Consent', 'WhatsApp Consent'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...rows.map((e) => [
        esc(e.company_name),
        esc(e.contact_name),
        esc(e.email),
        esc(e.phone),
        esc(e.epc_segment || 'registered'),
        esc(e.state_name),
        esc(e.cluster_name),
        esc(e.district_name),
        esc((e.selected_industry_names || []).join('; ')),
        esc((e.selected_kit_names || []).join('; ')),
        esc(e.email_marketing_consent ? 'Yes' : 'No'),
        esc(e.whatsapp_marketing_consent ? 'Yes' : 'No'),
      ].join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <select
            value={filters.country_name}
            onChange={(e) => setFilters((f) => ({ ...f, country_name: e.target.value, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }))}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-semibold"
          >
            <option value="ALL">All Countries ({(opts.countries || []).length})</option>
            {(opts.countries || []).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filters.industry_id}
            onChange={(e) => setFilters((f) => ({ ...f, industry_id: e.target.value, category_id: '', subcategory_id: '' }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Industry Types ({opts.industries.length})</option>
            {opts.industries.map((ind) => (
              <option key={ind._id} value={ind._id}>{ind.name}</option>
            ))}
          </select>

          <select
            value={filters.category_id}
            onChange={(e) => setFilters((f) => ({ ...f, category_id: e.target.value, subcategory_id: '' }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Categories ({filteredCategoryOptions.length})</option>
            {filteredCategoryOptions.map((c) => (
              <option key={c._id} value={c._id}>{c.name}</option>
            ))}
          </select>

          <select
            value={filters.subcategory_id}
            onChange={(e) => setFilters((f) => ({ ...f, subcategory_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Sub-Categories ({filteredSubcategoryOptions.length})</option>
            {filteredSubcategoryOptions.map((sc) => (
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

      {/* KPI Summary Row (Clickable Filter Cards) */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        {[
          { label: 'Total Registered EPCs', val: kpis.total_registered_epcs ?? 0, sub: 'Click to show all', onClick: () => setFilters((f) => ({ ...f, preference_status: 'all', epc_segment: 'all', interest_group: 'all' })), active: filters.preference_status === 'all' && filters.epc_segment === 'all' },
          { label: 'Preferences Submitted', val: kpis.preferences_submitted ?? 0, sub: 'Click to filter submitted', onClick: () => setFilters((f) => ({ ...f, preference_status: 'submitted' })), active: filters.preference_status === 'submitted' },
          { label: 'Preferences Pending', val: kpis.preferences_pending ?? 0, sub: 'Click to filter pending', onClick: () => setFilters((f) => ({ ...f, preference_status: f.preference_status === 'pending' ? 'submitted' : 'pending', industry_id: '', category_id: '', subcategory_id: '', kit_id: '', interest_group: 'all' })), active: filters.preference_status === 'pending' },
          { label: 'Industry Preferences', val: kpis.total_industry_preferences ?? 0, sub: 'Total Industry Selections' },
          { label: 'Project Type Prefs', val: kpis.total_project_type_preferences ?? 0, sub: 'Total Project Selections' },
          { label: 'Total Kit Preferences', val: kpis.total_kit_preferences ?? 0, sub: 'Total Kit Selections' },
          { label: 'Residential Kit EPCs', val: kpis.residential_epcs ?? 0, sub: 'Click to filter Residential', onClick: () => setFilters((f) => ({ ...f, interest_group: f.interest_group === 'residential' ? 'all' : 'residential' })), active: filters.interest_group === 'residential' },
          { label: 'Commercial Kit EPCs', val: kpis.commercial_epcs ?? 0, sub: 'Click to filter Commercial', onClick: () => setFilters((f) => ({ ...f, interest_group: f.interest_group === 'commercial' ? 'all' : 'commercial' })), active: filters.interest_group === 'commercial' },
          { label: 'Industrial Kit EPCs', val: kpis.industrial_epcs ?? 0, sub: 'Click to filter Industrial', onClick: () => setFilters((f) => ({ ...f, interest_group: f.interest_group === 'industrial' ? 'all' : 'industrial' })), active: filters.interest_group === 'industrial' },
          { label: 'Other Kit EPCs', val: kpis.other_epcs ?? 0, sub: 'Click to filter Other', onClick: () => setFilters((f) => ({ ...f, interest_group: f.interest_group === 'other' ? 'all' : 'other' })), active: filters.interest_group === 'other' },
          { label: 'States / Clusters', val: `${kpis.states_covered ?? 0} / ${kpis.clusters_covered ?? 0}`, sub: 'Geo Coverage', raw: true },
          { label: 'Opt-in (Email / WA)', val: `${kpis.email_consented ?? 0} / ${kpis.whatsapp_consented ?? 0}`, sub: 'Channel Consent', raw: true }
        ].map((card) => (
          <div
            key={card.label}
            onClick={card.onClick}
            className={`p-4 rounded-2xl border transition-all ${
              card.onClick ? 'cursor-pointer hover:shadow-md' : ''
            } ${
              card.active
                ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500 ring-1 ring-indigo-500/40'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{card.label}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
              {loading ? '—' : card.raw ? card.val : Number(card.val).toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* EPC Segment Bar + Active Drill-Down Breadcrumb */}
      <div className="bg-white dark:bg-slate-800 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
          <span className="text-slate-400 mr-1">EPC Segment:</span>
          {[
            { id: 'all', label: `All (${segCounts.all ?? 0})` },
            { id: 'registered', label: `Registered (${segCounts.registered ?? 0})` },
            { id: 'verified', label: `Verified (${segCounts.verified ?? 0})` },
            { id: 'buyer', label: `Buyers (${segCounts.buyer ?? 0})` },
          ].map((seg) => (
            <button
              key={seg.id}
              type="button"
              onClick={() => setFilters((f) => ({ ...f, epc_segment: seg.id }))}
              className={`px-3 py-1 rounded-xl cursor-pointer transition ${
                filters.epc_segment === seg.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {seg.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
          <button type="button" onClick={handleResetFilters} className="hover:text-indigo-600 cursor-pointer font-bold">
            All Industries
          </button>
          {activeIndustryObj && (
            <>
              <span>›</span>
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, category_id: '', subcategory_id: '' }))}
                className="text-indigo-600 font-bold cursor-pointer hover:underline"
              >
                {activeIndustryObj.name}
              </button>
            </>
          )}
          {activeCategoryObj && (
            <>
              <span>›</span>
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, subcategory_id: '' }))}
                className="text-emerald-600 font-bold cursor-pointer hover:underline"
              >
                {activeCategoryObj.name}
              </button>
            </>
          )}
          {filters.state_name !== 'ALL' && <span>› <strong className="text-slate-700 dark:text-slate-200">{filters.state_name}</strong></span>}
          {filters.cluster_name !== 'ALL' && <span>› <strong className="text-slate-700 dark:text-slate-200">{filters.cluster_name}</strong></span>}
        </div>
      </div>

      {/* Interactive Geo Map + Top Demand Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 xl:order-2 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs font-bold">
              {[
                { id: 'world', label: 'Country Map' },
                { id: 'india', label: 'India State Map' },
                { id: 'district', label: filters.state_name !== 'ALL' ? `${filters.state_name} Districts` : 'All Districts' }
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
            countriesData={countriesList}
            statesData={statesList}
            clustersData={clustersList}
            districtsData={districtsList}
            districtClusterMap={data?.district_cluster_map || {}}
            mode={mapMode}
            selectedCountryName={filters.country_name !== 'ALL' ? filters.country_name : ''}
            selectedStateName={filters.state_name !== 'ALL' ? filters.state_name : ''}
            selectedClusterName={filters.cluster_name !== 'ALL' ? filters.cluster_name : ''}
            selectedDistrictName={filters.district_name !== 'ALL' ? filters.district_name : ''}
            onSelectCountry={(cn) => {
              if (!cn) return;
              setFilters((f) => ({ ...f, country_name: cn, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }));
              if (String(cn).toLowerCase() === 'india') setMapMode('india');
            }}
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

        {/* Left: Single Progressive Drill-Down Card (Industry -> Category -> Sub-Category -> Kits -> State -> Cluster -> District) */}
        <div className="xl:col-span-5 xl:order-1">
          {(() => {
            const leftLevel = (() => {
              if (filters.cluster_name !== 'ALL') return 'districts';
              if (filters.state_name !== 'ALL') return 'clusters';
              if (leftGeoMode || filters.kit_id) return 'states';
              if (filters.subcategory_id) return 'kits';
              if (filters.category_id) return 'subcategories';
              if (filters.industry_id) return 'categories';
              return 'industries';
            })();

            const handleLeftBack = () => {
              if (leftLevel === 'districts') setFilters((f) => ({ ...f, cluster_name: 'ALL', district_name: 'ALL' }));
              else if (leftLevel === 'clusters') {
                setFilters((f) => ({ ...f, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }));
                setMapMode('india');
              }
              else if (leftLevel === 'states') {
                setLeftGeoMode(false);
                setFilters((f) => ({ ...f, kit_id: '' }));
              }
              else if (leftLevel === 'kits') setFilters((f) => ({ ...f, subcategory_id: '' }));
              else if (leftLevel === 'subcategories') setFilters((f) => ({ ...f, category_id: '', subcategory_id: '', kit_id: '' }));
              else if (leftLevel === 'categories') setFilters((f) => ({ ...f, industry_id: '', category_id: '', subcategory_id: '', kit_id: '' }));
            };

            const leftTitle = {
              industries: `Industry Types (${byIndustry.length})`,
              categories: `Categories in ${activeIndustryObj?.name || 'Industry'} (${drillCategories.length})`,
              subcategories: `Sub-Categories in ${activeCategoryObj?.name || 'Category'} (${drillSubcategories.length})`,
              kits: `Kits (${byKit.length})`,
              states: `States (${statesList.length})`,
              clusters: `Clusters in ${filters.state_name} (${clustersList.length})`,
              districts: `Districts in ${filters.cluster_name} (${districtsList.length})`,
            }[leftLevel];

            return (
              <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 h-full flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <FaIndustry className="text-emerald-500" /> {leftTitle}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {leftLevel !== 'industries' && (
                      <button
                        type="button"
                        onClick={handleLeftBack}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                      >
                        ← Back
                      </button>
                    )}
                    {(leftLevel === 'categories' || leftLevel === 'subcategories' || leftLevel === 'kits') && (
                      <button
                        type="button"
                        onClick={() => setLeftGeoMode(true)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 text-indigo-600 text-[11px] font-bold hover:bg-indigo-50 cursor-pointer"
                      >
                        By State →
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRunCampaign({}, leftTitle)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                      title="Run Campaign on current filtered level"
                    >
                      <FaBullhorn className="text-[10px]" /> Run Campaign ({epcsList.length})
                    </button>
                  </div>
                </div>

                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1 flex-1">
                  {leftLevel === 'industries' && byIndustry.map((ind) => (
                    <div
                      key={ind.id}
                      onClick={() => setFilters((f) => ({ ...f, industry_id: ind.id, category_id: '', subcategory_id: '', kit_id: '' }))}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-emerald-400 cursor-pointer transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{ind.name} →</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {ind.state_count} states · Reg: {ind.registered_count ?? 0} · Ver: {ind.verified_count ?? 0} · Buy: {ind.buyer_count ?? 0}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">{ind.epc_count}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(`EPC Details — ${ind.name}`, (r) => r.selected_industry_ids.includes(String(ind.id)), { industry_id: ind.id });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))}

                  {leftLevel === 'categories' && drillCategories.map((cat) => (
                    <div
                      key={cat.id}
                      onClick={() => setFilters((f) => ({ ...f, category_id: cat.id, subcategory_id: '', kit_id: '' }))}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-indigo-400 cursor-pointer transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{cat.name} →</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          Reg: {cat.registered_count ?? 0} · Ver: {cat.verified_count ?? 0} · Buy: {cat.buyer_count ?? 0}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">{cat.epc_count}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(`EPC Details — ${cat.name}`, (r) => r.selected_category_ids.includes(String(cat.id)), { category_id: cat.id });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))}

                  {leftLevel === 'subcategories' && (
                    <>
                      {drillSubcategories.map((sub) => (
                        <div
                          key={sub.id}
                          onClick={() => setFilters((f) => ({ ...f, subcategory_id: sub.id, kit_id: '' }))}
                          className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-emerald-400 cursor-pointer transition"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{sub.name} →</div>
                            <div className="text-[11px] text-slate-400">Reg: {sub.registered_count ?? 0} · Ver: {sub.verified_count ?? 0} · Buy: {sub.buyer_count ?? 0}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">{sub.epc_count}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openViewModal(`EPC Details — ${sub.name}`, (r) => r.selected_subcategory_ids.includes(String(sub.id)), { subcategory_id: sub.id });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              View
                            </button>
                          </div>
                        </div>
                      ))}
                      {drillSubcategories.length === 0 && (
                        <div className="text-xs text-slate-400 py-4 text-center">No sub-categories found.</div>
                      )}
                    </>
                  )}

                  {leftLevel === 'kits' && (
                    <>
                      {byKit.map((k) => (
                        <div
                          key={k.id}
                          onClick={() => setFilters((f) => ({ ...f, kit_id: k.id }))}
                          className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-indigo-400 cursor-pointer transition"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{k.name} →</div>
                            <div className="text-[11px] text-slate-400">{k.state_count} states · Reg: {k.registered_count ?? 0} · Ver: {k.verified_count ?? 0} · Buy: {k.buyer_count ?? 0}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">{k.epc_count}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openViewModal(`EPC Details — ${k.name}`, (r) => r.selected_kit_ids.includes(String(k.id)), { kit_id: k.id, kit_ids: [k.id] });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              View
                            </button>
                          </div>
                        </div>
                      ))}
                      {byKit.length === 0 && (
                        <div className="text-xs text-slate-400 py-4 text-center">No kits found for this selection.</div>
                      )}
                    </>
                  )}

                  {leftLevel === 'states' && statesList.map((st) => (
                    <div
                      key={st.name}
                      onClick={() => {
                        setFilters((f) => ({ ...f, state_name: st.name, cluster_name: 'ALL', district_name: 'ALL' }));
                        setMapMode('district');
                      }}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-indigo-400 cursor-pointer transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{st.name} →</div>
                        <div className="text-[11px] text-slate-400">Reg: {st.registered_count ?? 0} · Ver: {st.verified_count ?? 0} · Buy: {st.buyer_count ?? 0}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">{st.epc_count}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(`EPC Details — ${st.name}`, (r) => r.state_name === st.name, { state_name: st.name });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))}

                  {leftLevel === 'clusters' && clustersList.map((cl) => (
                    <div
                      key={`${cl.state_name}-${cl.name}`}
                      onClick={() => {
                        setFilters((f) => ({ ...f, cluster_name: cl.name, district_name: 'ALL' }));
                        setMapMode('district');
                      }}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-indigo-400 cursor-pointer transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{cl.name} →</div>
                        <div className="text-[11px] text-slate-400">Reg: {cl.registered_count ?? 0} · Ver: {cl.verified_count ?? 0} · Buy: {cl.buyer_count ?? 0}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">{cl.epc_count}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(`EPC Details — ${cl.state_name} / ${cl.name}`, (r) => r.cluster_name === cl.name, { state_name: cl.state_name, cluster_name: cl.name });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))}

                  {leftLevel === 'districts' && districtsList.map((d) => (
                    <div
                      key={`${d.state_name}-${d.name}`}
                      onClick={() => {
                        setFilters((f) => ({ ...f, district_name: filters.district_name === d.name ? 'ALL' : d.name }));
                        setMapMode('district');
                      }}
                      className={`flex items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition ${
                        filters.district_name === d.name
                          ? 'bg-amber-50 border-amber-500'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-700/60 hover:border-amber-400'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{d.name}</div>
                        <div className="text-[11px] text-slate-400">Reg: {d.registered_count ?? 0} · Ver: {d.verified_count ?? 0} · Buy: {d.buyer_count ?? 0}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-amber-700">{d.epc_count}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(`EPC Details — ${d.name}`, (r) => r.district_name === d.name, { state_name: d.state_name, cluster_name: d.cluster_name, district_name: d.name });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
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
                  <>
                    <button
                      type="button"
                      onClick={() => downloadEpcsCsv(inspectModal.epcs)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer hover:bg-emerald-50"
                    >
                      Download CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRunCampaign(inspectModal.runScope || {}, inspectModal.title)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <FaBullhorn /> Run Campaign ({inspectModal.epcs.length})
                    </button>
                  </>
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
                    <th className="px-4 py-2.5">Company / Contact</th>
                    <th className="px-4 py-2.5">Email &amp; Phone</th>
                    <th className="px-4 py-2.5">Segment</th>
                    <th className="px-4 py-2.5">State / Cluster / District</th>
                    <th className="px-4 py-2.5">Preferred Industries &amp; Kits</th>
                    <th className="px-4 py-2.5">Consent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {inspectModal.epcs.map((e) => (
                    <tr key={e.epc_id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-white">{e.company_name}</div>
                        <div className="text-[11px] text-slate-400">{e.contact_name || ''}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">
                        <div>{e.email || '—'}</div>
                        <div>{e.phone || ''}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          e.epc_segment === 'buyer'
                            ? 'bg-emerald-100 text-emerald-700'
                            : e.epc_segment === 'verified'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-slate-100 text-slate-700'
                        }`}>
                          {e.epc_segment || 'registered'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{[e.state_name, e.cluster_name, e.district_name].filter(Boolean).join(' · ')}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{(e.selected_industry_names || []).join(', ') || '—'}</div>
                        <div className="text-[11px] text-slate-400">{(e.selected_kit_names || []).join(', ') || ''}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                          <FaCheckCircle />
                          {[e.email_marketing_consent ? 'Email' : '', e.whatsapp_marketing_consent ? 'WA' : ''].filter(Boolean).join(' + ') || 'None'}
                        </span>
                      </td>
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
