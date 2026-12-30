import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaGlobeAsia,
  FaMapMarkedAlt,
  FaFileExport,
  FaFilter,
  FaSyncAlt,
  FaTimes,
  FaBuilding,
  FaCheckCircle,
  FaArrowRight,
  FaBullhorn
} from 'react-icons/fa';
import LeadGeoMapVisualizer from '../components/LeadGeoMapVisualizer';
import {
  leadMarketingHttp,
  extractError,
  SEGMENT_LABELS,
  SEGMENT_BADGE_COLORS,
  downloadLeadMarketingReport
} from '../services/leadMarketingApi';

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'current_month', label: 'Current Month' },
  { id: 'previous_month', label: 'Previous Month' },
  { id: 'financial_year', label: 'Financial Year' }
];

export default function GeographicalLeadMapPage() {
  const navigate = useNavigate();
  const [meta, setMeta] = useState({
    subgroups: [],
    countries: [],
    states: [],
    districts: [],
    clusters: [],
    bdes: [],
    settings: { lead_statuses: [] }
  });

  const [filters, setFilters] = useState({
    primary_segment_key: 'ALL',
    subgroup_id: '',
    group: 'ALL',
    country_name: 'ALL',
    state_name: 'ALL',
    district_name: 'ALL',
    cluster_name: 'ALL',
    assigned_bde_id: 'ALL',
    lead_status: 'ALL',
    date_preset: 'all'
  });

  const [groupsCatalog, setGroupsCatalog] = useState([]);
  const [mapMode, setMapMode] = useState('india'); // 'world' | 'india' | 'district'
  const [activeTab, setActiveTab] = useState('states'); // 'states' | 'countries' | 'districts' | 'clusters' | 'leads'
  const [geoData, setGeoData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(null);
  const [leadModalInfo, setLeadModalInfo] = useState(null);

  useEffect(() => {
    Promise.all([
      leadMarketingHttp.get('/meta?scope=lead_marketing').catch(() => null),
      leadMarketingHttp.get('/groups').catch(() => null)
    ]).then(([metaRes, grpRes]) => {
      if (metaRes?.data?.success && metaRes.data?.data) setMeta(metaRes.data.data);
      if (grpRes?.data?.success && Array.isArray(grpRes.data.data)) setGroupsCatalog(grpRes.data.data);
    });
  }, []);

  const fetchGeoMap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ scope: 'lead_marketing' });
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'ALL') qs.append(k, v);
      });
      const res = await leadMarketingHttp.get(`/geo-map?${qs.toString()}`);
      if (res.data?.success) setGeoData(res.data.data);
    } catch (err) {
      setError(extractError(err, 'Failed to load geographical lead analytics'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchGeoMap();
  }, [fetchGeoMap]);

  const availableSubgroups = useMemo(() => {
    if (filters.primary_segment_key === 'ALL') return meta.subgroups;
    return meta.subgroups.filter((sg) => sg.primary_segment_key === filters.primary_segment_key);
  }, [meta.subgroups, filters.primary_segment_key]);

  const cascadingDistricts = useMemo(() => {
    let list = meta.districts || [];
    if (filters.state_name && filters.state_name !== 'ALL') {
      const targetSt = filters.state_name.trim().toLowerCase();
      const stObj = (meta.states || []).find((s) => String(s.name || '').trim().toLowerCase() === targetSt);
      if (stObj) {
        list = list.filter((d) => {
          const parentId = d.level_1 || d.state_id;
          if (parentId) return String(parentId) === String(stObj._id);
          return String(d.state_name || '').trim().toLowerCase() === targetSt;
        });
      } else {
        list = list.filter((d) => String(d.state_name || '').trim().toLowerCase() === targetSt);
      }
      // Fallback to geo-map districts returned by backend if meta.districts lacked parent mapping
      if (list.length === 0 && Array.isArray(geoData?.districts)) {
        list = geoData.districts.filter((d) => String(d.state_name || '').trim().toLowerCase() === targetSt);
      }
    }
    if (filters.cluster_name && filters.cluster_name !== 'ALL') {
      const clObj = (geoData?.all_clusters || geoData?.clusters || meta.clusters || []).find(
        (c) => String(c.name || c.cluster_name || '').trim().toLowerCase() === filters.cluster_name.trim().toLowerCase()
      );
      if (Array.isArray(clObj?.district_names) && clObj.district_names.length > 0) {
        const dSet = new Set(clObj.district_names.map((dn) => String(dn).toLowerCase().trim()));
        list = list.filter((d) => dSet.has(String(d.name || '').toLowerCase().trim()));
      }
    }
    return list;
  }, [filters.state_name, filters.cluster_name, meta.states, meta.districts, meta.clusters, geoData]);

  const cascadingClusterOptions = useMemo(() => {
    const all = (geoData?.all_clusters?.length ? geoData.all_clusters : (meta.clusters || [])).map((c) => ({
      ...c,
      name: c.cluster_name || c.name
    }));
    if (!filters.state_name || filters.state_name === 'ALL') return all;
    return all.filter((c) => String(c.state_name || '').trim().toLowerCase() === filters.state_name.trim().toLowerCase());
  }, [filters.state_name, geoData, meta.clusters]);

  const selectStateDrill = (stateName) => {
    const cleanSt = stateName || 'ALL';
    setFilters((f) => ({ ...f, state_name: cleanSt, cluster_name: 'ALL', district_name: 'ALL' }));
    if (cleanSt !== 'ALL') {
      setMapMode('district');
      setActiveTab('clusters');
    } else {
      setMapMode('india');
      setActiveTab('states');
    }
  };

  const selectClusterDrill = (clusterName, stateHint = '') => {
    const cleanClu = clusterName || 'ALL';
    setFilters((f) => ({
      ...f,
      state_name: stateHint || f.state_name,
      cluster_name: cleanClu,
      district_name: 'ALL'
    }));
    if (cleanClu !== 'ALL') {
      setMapMode('district');
      setActiveTab('districts');
    }
  };

  const selectedStateStats = useMemo(() => {
    if (!geoData?.states || filters.state_name === 'ALL') return null;
    return geoData.states.find(
      (s) => s.name?.toLowerCase() === filters.state_name.toLowerCase()
    ) || {
      name: filters.state_name,
      unique_leads: 0,
      franchisee_leads: 0,
      epc_signup_leads: 0,
      epc_sales_leads: 0,
      active_leads: 0,
      inactive_leads: 0,
      registered_epcs: 0,
      converted_franchisees: 0,
      buyer_epcs: 0,
      subgroups: {}
    };
  }, [geoData, filters.state_name]);

  const handleResetFilters = () => {
    setFilters({
      primary_segment_key: 'ALL',
      subgroup_id: '',
      group: 'ALL',
      country_name: 'ALL',
      state_name: 'ALL',
      district_name: 'ALL',
      cluster_name: 'ALL',
      assigned_bde_id: 'ALL',
      lead_status: 'ALL',
      date_preset: 'all'
    });
    setActiveTab('states');
    setMapMode('india');
  };

  const handleExport = async (format) => {
    setExporting(true);
    try {
      await downloadLeadMarketingReport('geo_wise', format, filters);
    } catch (err) {
      setError(extractError(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const openDistrictLeadModal = (title, matchingPredicate, scopeOverride = null) => {
    const allLeads = geoData?.filtered_leads || [];
    const matched = matchingPredicate ? allLeads.filter(matchingPredicate) : allLeads;
    setLeadModalInfo({ title, leads: matched, scope: scopeOverride });
  };

  const handleRunCampaignForScope = (scopeOverrides = {}, label = '', leadsOverride = null) => {
    const cleanVal = (v) => (v && v !== 'ALL' && !['Unspecified State', 'Unassigned Cluster', 'Unspecified District', 'Unspecified Country'].includes(v) ? v : '');
    const countryName = cleanVal(scopeOverrides.country_name !== undefined ? scopeOverrides.country_name : filters.country_name);
    const stateName = cleanVal(scopeOverrides.state_name !== undefined ? scopeOverrides.state_name : filters.state_name);
    const clusterName = cleanVal(scopeOverrides.cluster_name !== undefined ? scopeOverrides.cluster_name : filters.cluster_name);
    const districtName = cleanVal(scopeOverrides.district_name !== undefined ? scopeOverrides.district_name : filters.district_name);
    const segKey = cleanVal(scopeOverrides.primary_segment_key !== undefined ? scopeOverrides.primary_segment_key : filters.primary_segment_key);
    const subgroupId = scopeOverrides.subgroup_id !== undefined ? scopeOverrides.subgroup_id : filters.subgroup_id;
    const groupName = cleanVal(scopeOverrides.group !== undefined ? scopeOverrides.group : filters.group);
    const leadStatus = cleanVal(scopeOverrides.lead_status !== undefined ? scopeOverrides.lead_status : filters.lead_status);
    const bdeId = cleanVal(scopeOverrides.assigned_bde_id !== undefined ? scopeOverrides.assigned_bde_id : filters.assigned_bde_id);

    const matchedGroup = groupName
      ? groupsCatalog.find((g) => String(g.name || '').trim().toLowerCase() === groupName.trim().toLowerCase())
      : null;

    const targetLeads = Array.isArray(leadsOverride)
      ? leadsOverride
      : (geoData?.filtered_leads || []).filter((l) => {
          if (countryName && String(l.country_name || '').toLowerCase() !== countryName.toLowerCase()) return false;
          if (stateName && String(l.state_name || '').toLowerCase() !== stateName.toLowerCase()) return false;
          if (clusterName && String(l.cluster_name || '').toLowerCase() !== clusterName.toLowerCase()) return false;
          if (districtName && String(l.district_name || '').toLowerCase() !== districtName.toLowerCase()) return false;
          return true;
        });

    const recipientEmails = Array.from(
      new Set(targetLeads.map((r) => String(r.email || '').trim().toLowerCase()).filter(Boolean))
    );
    const recipientLeadIds = targetLeads.map((r) => r._id || r.lead_id).filter(Boolean);

    const autoLabel =
      label ||
      [districtName, clusterName, stateName, countryName].filter(Boolean).join(', ') ||
      'Geo Filtered';

    const prefill = {
      country_name: countryName,
      state_name: stateName,
      cluster_name: clusterName,
      district_name: districtName,
      primary_segment_key: segKey,
      subgroup_id: subgroupId || '',
      group: groupName,
      group_id: matchedGroup?._id || '',
      group_name: matchedGroup?.name || groupName,
      lead_status: leadStatus,
      assigned_bde_id: bdeId,
      recipient_emails: recipientEmails,
      lead_ids: recipientLeadIds,
      label: autoLabel
    };

    const qs = new URLSearchParams();
    qs.set('from_territory', '1');
    if (prefill.country_name) qs.set('country_name', prefill.country_name);
    if (prefill.state_name) qs.set('state_name', prefill.state_name);
    if (prefill.cluster_name) qs.set('cluster_name', prefill.cluster_name);
    if (prefill.district_name) qs.set('district_name', prefill.district_name);
    if (prefill.primary_segment_key) qs.set('segment', prefill.primary_segment_key);
    if (prefill.group_name) qs.set('group', prefill.group_name);

    setLeadModalInfo(null);
    navigate(`/lead-marketing-panel/create-campaign?${qs.toString()}`, {
      state: { territoryPrefill: prefill }
    });
  };

  const countriesList = geoData?.countries || [];
  const statesList = geoData?.states || [];
  const districtsList = geoData?.districts || [];
  const clustersList = geoData?.clusters || [];
  const filteredLeads = geoData?.filtered_leads || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaGlobeAsia className="text-teal-600" />
            <span>07 · Geographical Lead Map</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Interactive Country → India State → District → SolarKits Cluster distribution with de-duplicated unique lead totals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 cursor-pointer"
          >
            <FaSyncAlt /> Reset Filters
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-60"
          >
            <FaFileExport /> Export Geo Excel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white cursor-pointer disabled:opacity-60"
          >
            <FaFileExport /> Export PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Multi-Dimensional Filter Bar */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
          <FaFilter className="text-teal-600" /> Geographical &amp; Segmentation Filters
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <select
            value={filters.primary_segment_key}
            onChange={(e) => setFilters((f) => ({ ...f, primary_segment_key: e.target.value, subgroup_id: '' }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Primary Segments</option>
            <option value="franchisee_leads">Franchisee Leads</option>
            <option value="epc_signup_leads">EPC Signup Leads</option>
            <option value="epc_sales_leads">EPC Sales Leads</option>
            <option value="custom_segment">Segment</option>
          </select>

          <select
            value={filters.subgroup_id}
            onChange={(e) => setFilters((f) => ({ ...f, subgroup_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Sub-Groups</option>
            {availableSubgroups.map((sg) => (
              <option key={sg._id} value={sg._id}>{sg.name}</option>
            ))}
          </select>

          <select
            value={filters.group}
            onChange={(e) => setFilters((f) => ({ ...f, group: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-bold text-indigo-700 dark:text-indigo-300"
          >
            <option value="ALL">All Kit / Lead Groups</option>
            {groupsCatalog.map((g) => (
              <option key={g._id || g.name} value={g.name}>{g.name}</option>
            ))}
          </select>

          <select
            value={filters.country_name}
            onChange={(e) => {
              const cn = e.target.value;
              setFilters((f) => ({ ...f, country_name: cn, state_name: 'ALL', district_name: 'ALL' }));
              if (cn === 'ALL' || cn.toLowerCase() === 'india') setMapMode('india');
              else setMapMode('world');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Countries</option>
            {meta.countries.map((c) => (
              <option key={c._id || c.name} value={c.name}>{c.name}</option>
            ))}
          </select>

          <select
            value={filters.state_name}
            onChange={(e) => selectStateDrill(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All States</option>
            {meta.states.map((s) => (
              <option key={s._id || s.name} value={s.name}>{s.name}</option>
            ))}
          </select>

          <select
            value={filters.district_name}
            onChange={(e) => {
              const dn = e.target.value;
              setFilters((f) => ({ ...f, district_name: dn }));
              if (dn !== 'ALL') {
                setMapMode('district');
                setActiveTab('districts');
              }
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Districts</option>
            {cascadingDistricts.map((d) => (
              <option key={d._id || d.name} value={d.name}>{d.name}</option>
            ))}
          </select>

          <select
            value={filters.cluster_name}
            onChange={(e) => selectClusterDrill(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-bold text-teal-700 dark:text-teal-300"
          >
            <option value="ALL">All SolarKits Clusters ({cascadingClusterOptions.length})</option>
            {cascadingClusterOptions.map((cl) => {
              const label = cl.cluster_name || cl.name;
              return <option key={cl._id || label} value={label}>{label}</option>;
            })}
          </select>

          <select
            value={filters.assigned_bde_id}
            onChange={(e) => setFilters((f) => ({ ...f, assigned_bde_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Assigned BDEs</option>
            {meta.bdes.map((b) => (
              <option key={b._id} value={b._id}>{b.full_name || b.name || b.email}</option>
            ))}
          </select>

          <select
            value={filters.lead_status}
            onChange={(e) => setFilters((f) => ({ ...f, lead_status: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Lead Statuses</option>
            {(meta.settings?.lead_statuses || []).map((st) => {
              const name = typeof st === 'string' ? st : st.name;
              return <option key={name} value={name}>{name}</option>;
            })}
          </select>

          <select
            value={filters.date_preset}
            onChange={(e) => setFilters((f) => ({ ...f, date_preset: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            {DATE_PRESETS.map((dp) => (
              <option key={dp.id} value={dp.id}>{dp.label}</option>
            ))}
          </select>

          <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => openDistrictLeadModal('Currently Filtered Marketing Leads', null, {})}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              View Leads ({filteredLeads.length}) <FaArrowRight />
            </button>
            <button
              type="button"
              onClick={() => handleRunCampaignForScope({}, 'Geo Filtered Leads', filteredLeads)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              title="Run Campaign on currently filtered leads"
            >
              <FaBullhorn /> Run Campaign
            </button>
          </div>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Unique Leads', val: geoData?.total_unique_leads ?? 0, sub: 'De-duplicated Master' },
          { label: 'Countries Reached', val: countriesList.length, sub: 'Global Distribution' },
          { label: 'States Covered', val: statesList.length, sub: 'Active Lead Footprint' },
          { label: 'Districts Covered', val: districtsList.length, sub: 'Granular Regions' },
          { label: 'Clusters Active', val: (geoData?.cluster_masters || []).length || clustersList.length, sub: 'Live Franchisee Clusters' }
        ].map((card) => (
          <div key={card.label} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{card.label}</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {loading ? '—' : Number(card.val).toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* LEFT: State Summary & Ranking | RIGHT: Interactive Geo Map */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 xl:order-2 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs font-bold">
              {[
                { id: 'world', label: 'World View' },
                { id: 'india', label: 'India State Map' },
                { id: 'district', label: filters.state_name !== 'ALL' ? `${filters.state_name} Districts` : 'All India Districts' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMapMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    mapMode === m.id
                      ? 'bg-teal-600 text-white shadow-xs'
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
                ← Back to All States
              </button>
            )}
          </div>

          <LeadGeoMapVisualizer
            countriesData={countriesList}
            statesData={statesList}
            clustersData={clustersList}
            districtsData={districtsList}
            districtClusterMap={geoData?.district_cluster_map || {}}
            mode={mapMode}
            selectedStateName={filters.state_name !== 'ALL' ? filters.state_name : ''}
            selectedClusterName={filters.cluster_name !== 'ALL' ? filters.cluster_name : ''}
            selectedDistrictName={filters.district_name !== 'ALL' ? filters.district_name : ''}
            selectedSegment={filters.primary_segment_key}
            onSelectCountry={(countryName) => {
              if (!countryName) return;
              setFilters((f) => ({ ...f, country_name: countryName, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }));
              if (countryName.toLowerCase() === 'india') setMapMode('india');
            }}
            onSelectState={(stateName) => {
              if (!stateName) return;
              selectStateDrill(stateName);
            }}
            onSelectCluster={(clusterName, stateName) => {
              if (!clusterName) return;
              selectClusterDrill(clusterName, stateName);
            }}
            onSelectDistrict={(districtName, stateName) => {
              if (!districtName) return;
              setFilters((f) => ({
                ...f,
                state_name: stateName || f.state_name,
                district_name: districtName
              }));
              setMapMode('district');
              setActiveTab('districts');
              openDistrictLeadModal(
                `${districtName}${stateName ? `, ${stateName}` : ''} — Leads`,
                (l) =>
                  String(l.district_name || '').toLowerCase() === String(districtName).toLowerCase() &&
                  (!stateName || String(l.state_name || '').toLowerCase() === String(stateName).toLowerCase()),
                { state_name: stateName || filters.state_name, district_name: districtName }
              );
            }}
          />
        </div>

        {/* Left Side State Summary & Quick State Leaderboard */}
        <div className="xl:col-span-5 xl:order-1 space-y-4">
          {selectedStateStats ? (
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border-2 border-amber-400/60 dark:border-amber-600/60 space-y-4 shadow-xs">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Selected State Intelligence</span>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-1.5 mt-0.5">
                    <FaMapMarkedAlt className="text-amber-500" />
                    <span>{selectedStateStats.name}</span>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setMapMode('district')}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold cursor-pointer"
                >
                  Zoom Districts
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900">
                  <div className="text-slate-500">Unique Leads</div>
                  <div className="text-lg font-black text-slate-900 dark:text-white">{selectedStateStats.unique_leads}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/30">
                  <div className="text-violet-600 dark:text-violet-300">Franchisee Leads</div>
                  <div className="text-lg font-black">{selectedStateStats.franchisee_leads}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30">
                  <div className="text-blue-600 dark:text-blue-300">EPC Signup Leads</div>
                  <div className="text-lg font-black">{selectedStateStats.epc_signup_leads}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
                  <div className="text-emerald-600 dark:text-emerald-300">EPC Sales Leads</div>
                  <div className="text-lg font-black">{selectedStateStats.epc_sales_leads}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 col-span-2 flex items-center justify-between">
                  <div className="text-amber-700 dark:text-amber-300 font-semibold">Segment (Custom Groups)</div>
                  <div className="text-lg font-black text-amber-800 dark:text-amber-200">{selectedStateStats.custom_segment || 0}</div>
                </div>
              </div>

              <div className="text-xs space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-700">
                <div className="flex justify-between">
                  <span className="text-slate-500">Active / Inactive Leads</span>
                  <span className="font-bold">{selectedStateStats.active_leads} / {selectedStateStats.inactive_leads}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Converted Franchisees</span>
                  <span className="font-bold text-violet-600">{selectedStateStats.converted_franchisees}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Registered EPCs</span>
                  <span className="font-bold text-blue-600">{selectedStateStats.registered_epcs}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Buyer EPCs</span>
                  <span className="font-bold text-emerald-600">{selectedStateStats.buyer_epcs}</span>
                </div>
              </div>

              {selectedStateStats.subgroups && Object.keys(selectedStateStats.subgroups).length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700">
                  <div className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">Top Sub-Groups in State</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(selectedStateStats.subgroups)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 6)
                      .map(([sgName, cnt]) => (
                        <span key={sgName} className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-[11px] font-semibold">
                          {sgName}: {cnt}
                        </span>
                      ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openDistrictLeadModal(
                      `${selectedStateStats.name} — Matching Leads`,
                      (l) => String(l.state_name || '').toLowerCase() === String(selectedStateStats.name).toLowerCase(),
                      { state_name: selectedStateStats.name }
                    )
                  }
                  className="w-full py-2 rounded-xl bg-slate-900 dark:bg-teal-600 hover:opacity-90 text-white text-xs font-bold cursor-pointer"
                >
                  Inspect State Leads ({selectedStateStats.unique_leads})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleRunCampaignForScope(
                      { state_name: selectedStateStats.name, cluster_name: 'ALL', district_name: 'ALL' },
                      selectedStateStats.name
                    )
                  }
                  className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <FaBullhorn /> Run Campaign on State
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs text-slate-500">
              <div className="font-bold text-slate-800 dark:text-slate-200 text-sm mb-1">Tip: Click Any Region on the Map</div>
              Click a country in <strong>World View</strong> or any state in <strong>India State Map</strong> to view its segment summary, registered EPCs, buyers, and drill into district-level leads.
            </div>
          )}

          {/* Interactive Drilldown Card: State -> Clusters -> Districts */}
          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold uppercase tracking-wider text-slate-500">
                {filters.cluster_name !== 'ALL'
                  ? `${filters.cluster_name} Districts (${districtsList.filter((d) => !filters.cluster_name || filters.cluster_name === 'ALL' || String(d.cluster_name || '').toLowerCase() === filters.cluster_name.toLowerCase()).length})`
                  : filters.state_name !== 'ALL'
                    ? `${filters.state_name} Clusters (${clustersList.filter((c) => !filters.state_name || filters.state_name === 'ALL' || String(c.state_name || '').toLowerCase() === filters.state_name.toLowerCase()).length})`
                    : 'States (Click to view Clusters)'}
              </div>
              <div className="flex items-center gap-2">
                {(filters.cluster_name !== 'ALL' || filters.district_name !== 'ALL' || filters.state_name !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() =>
                      handleRunCampaignForScope(
                        {},
                        filters.district_name !== 'ALL'
                          ? `${filters.district_name} (${filters.state_name})`
                          : filters.cluster_name !== 'ALL'
                            ? filters.cluster_name
                            : filters.state_name
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <FaBullhorn /> Run Campaign
                  </button>
                )}
                {(filters.state_name !== 'ALL' || filters.cluster_name !== 'ALL') && (
                  <button type="button" onClick={handleResetFilters} className="text-[11px] font-bold text-teal-600 hover:underline cursor-pointer">
                    All India
                  </button>
                )}
              </div>
            </div>

            {filters.cluster_name !== 'ALL' ? (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {districtsList
                  .filter((d) => String(d.cluster_name || '').toLowerCase() === filters.cluster_name.toLowerCase())
                  .map((d) => (
                    <button
                      key={`${d.state_name}-${d.name}`}
                      type="button"
                      onClick={() => {
                        setFilters((f) => ({ ...f, state_name: d.state_name || f.state_name, district_name: d.name }));
                        setMapMode('district');
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition cursor-pointer ${
                        filters.district_name.toLowerCase() === d.name.toLowerCase()
                          ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 font-bold'
                          : 'bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                      }`}
                    >
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{d.name}</span>
                      <span className="font-black text-teal-700 dark:text-teal-400 ml-2">{d.unique_leads} leads</span>
                    </button>
                  ))}
              </div>
            ) : filters.state_name !== 'ALL' ? (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {clustersList
                  .filter((c) => String(c.state_name || '').toLowerCase() === filters.state_name.toLowerCase())
                  .map((c) => (
                    <button
                      key={c.cluster_code || c.name}
                      type="button"
                      onClick={() => selectClusterDrill(c.name, c.state_name)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition cursor-pointer"
                    >
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {c.name} <span className="text-[10px] text-slate-400">({(c.district_names || []).length} dist)</span>
                      </span>
                      <span className="font-black text-teal-700 dark:text-teal-400 ml-2">{c.unique_leads} leads</span>
                    </button>
                  ))}
              </div>
            ) : statesList.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">No state geo data available for active filters.</div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {statesList.slice(0, 12).map((st) => (
                  <button
                    key={st.name}
                    type="button"
                    onClick={() => selectStateDrill(st.name)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition cursor-pointer ${
                      filters.state_name.toLowerCase() === st.name.toLowerCase()
                        ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 font-bold'
                        : 'bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{st.name}</span>
                    <span className="font-black text-teal-700 dark:text-teal-400 ml-2">{st.unique_leads}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Geo Drilldown Data Tables */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-xs font-bold">
          {[
            { id: 'states', label: `State Distribution (${statesList.length})` },
            { id: 'districts', label: `District Distribution (${districtsList.length})` },
            { id: 'clusters', label: `Cluster Breakdown (${clustersList.length})` },
            { id: 'countries', label: `Country Distribution (${countriesList.length})` },
            { id: 'leads', label: `Filtered Leads (${filteredLeads.length})` }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl cursor-pointer transition ${
                activeTab === tab.id
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {activeTab !== 'leads' ? (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Region / Cluster</th>
                  {activeTab === 'districts' || activeTab === 'clusters' ? <th className="px-4 py-3">State</th> : null}
                  <th className="px-4 py-3 text-right">Unique Leads</th>
                  <th className="px-4 py-3 text-right">Franchisee</th>
                  <th className="px-4 py-3 text-right">EPC Signup</th>
                  <th className="px-4 py-3 text-right">EPC Sales</th>
                  <th className="px-4 py-3 text-right">Registered EPCs</th>
                  <th className="px-4 py-3 text-right">Converted Franch.</th>
                  <th className="px-4 py-3 text-right">Buyers</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {(activeTab === 'states'
                  ? statesList
                  : activeTab === 'districts'
                    ? districtsList
                    : activeTab === 'clusters'
                      ? clustersList
                      : countriesList
                ).map((row) => (
                  <tr key={`${activeTab}-${row.state_name || ''}-${row.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{row.name}</td>
                    {(activeTab === 'districts' || activeTab === 'clusters') && (
                      <td className="px-4 py-2.5 text-slate-500">{row.state_name || '—'}</td>
                    )}
                    <td className="px-4 py-2.5 text-right font-black text-teal-700 dark:text-teal-400">{row.unique_leads}</td>
                    <td className="px-4 py-2.5 text-right">{row.franchisee_leads}</td>
                    <td className="px-4 py-2.5 text-right">{row.epc_signup_leads}</td>
                    <td className="px-4 py-2.5 text-right">{row.epc_sales_leads}</td>
                    <td className="px-4 py-2.5 text-right">{row.registered_epcs}</td>
                    <td className="px-4 py-2.5 text-right">{row.converted_franchisees}</td>
                    <td className="px-4 py-2.5 text-right">{row.buyer_epcs}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeTab === 'states') {
                              handleRunCampaignForScope({ state_name: row.name, cluster_name: 'ALL', district_name: 'ALL' }, row.name);
                            } else if (activeTab === 'districts') {
                              handleRunCampaignForScope({ state_name: row.state_name || filters.state_name, district_name: row.name }, row.name);
                            } else if (activeTab === 'clusters') {
                              handleRunCampaignForScope({ state_name: row.state_name || filters.state_name, cluster_name: row.name, district_name: 'ALL' }, row.name);
                            } else {
                              handleRunCampaignForScope({ country_name: row.name, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }, row.name);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 font-bold cursor-pointer"
                        >
                          <FaBullhorn className="text-[10px]" /> Run Campaign
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeTab === 'states') {
                              selectStateDrill(row.name);
                            } else if (activeTab === 'districts') {
                              setFilters((f) => ({ ...f, state_name: row.state_name || f.state_name, district_name: row.name }));
                              setMapMode('district');
                            } else if (activeTab === 'clusters') {
                              selectClusterDrill(row.name, row.state_name);
                            } else {
                              setFilters((f) => ({ ...f, country_name: row.name }));
                            }
                          }}
                          className="text-teal-600 dark:text-teal-400 font-bold hover:underline cursor-pointer"
                        >
                          Drilldown →
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {((activeTab === 'states' && statesList.length === 0) ||
                  (activeTab === 'districts' && districtsList.length === 0) ||
                  (activeTab === 'clusters' && clustersList.length === 0) ||
                  (activeTab === 'countries' && countriesList.length === 0)) && (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                      No matching regional lead records found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Lead ID</th>
                  <th className="px-4 py-3">Company / Contact</th>
                  <th className="px-4 py-3">Segment</th>
                  <th className="px-4 py-3">Country / State / District</th>
                  <th className="px-4 py-3">Cluster</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {filteredLeads.slice(0, 100).map((lead) => (
                  <tr key={lead._id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-700 dark:text-slate-300">{lead.lead_id}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-slate-900 dark:text-white">{lead.company_name}</div>
                      <div className="text-[11px] text-slate-400">{lead.contact_person || lead.email || lead.mobile_number}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${SEGMENT_BADGE_COLORS[lead.primary_segment_key] || ''}`}>
                        {SEGMENT_LABELS[lead.primary_segment_key] || lead.primary_segment_key}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {[lead.country_name, lead.state_name, lead.district_name].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-2.5">{lead.cluster_name || '—'}</td>
                    <td className="px-4 py-2.5 font-semibold">{lead.lead_status}</td>
                  </tr>
                ))}
                {filteredLeads.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No leads matched these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Modal for District / State Lead Inspection */}
      {leadModalInfo && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 w-full max-w-4xl max-h-[85vh] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <FaBuilding className="text-teal-600" />
                  <span>{leadModalInfo.title}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Showing {leadModalInfo.leads.length} matched unique leads
                </p>
              </div>
              <div className="flex items-center gap-2">
                {leadModalInfo.leads.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleRunCampaignForScope(
                        leadModalInfo.scope || {},
                        leadModalInfo.title,
                        leadModalInfo.leads
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <FaBullhorn /> Run Campaign on These Leads
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLeadModalInfo(null)}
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
                    <th className="px-4 py-2.5">Lead ID</th>
                    <th className="px-4 py-2.5">Company</th>
                    <th className="px-4 py-2.5">Email / Mobile</th>
                    <th className="px-4 py-2.5">Segment</th>
                    <th className="px-4 py-2.5">Sub-Groups</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Milestone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {leadModalInfo.leads.map((l) => (
                    <tr key={l._id}>
                      <td className="px-4 py-2.5 font-mono font-bold">{l.lead_id}</td>
                      <td className="px-4 py-2.5 font-bold">{l.company_name}</td>
                      <td className="px-4 py-2.5 text-slate-500">
                        <div>{l.email || '—'}</div>
                        <div>{l.mobile_number || ''}</div>
                      </td>
                      <td className="px-4 py-2.5">{SEGMENT_LABELS[l.primary_segment_key] || l.primary_segment_key}</td>
                      <td className="px-4 py-2.5">{(l.subgroup_names || []).join(', ') || '—'}</td>
                      <td className="px-4 py-2.5">{l.lead_status}</td>
                      <td className="px-4 py-2.5 text-emerald-600 font-bold">
                        {l.milestones?.epc_sales_converted?.has_order
                          ? 'Buyer EPC'
                          : l.milestones?.epc_registered?.is_registered
                            ? 'Registered EPC'
                            : l.milestones?.franchisee_converted?.is_converted
                              ? 'Converted Franchisee'
                              : <FaCheckCircle className="inline text-slate-300" />}
                      </td>
                    </tr>
                  ))}
                  {leadModalInfo.leads.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No leads found in this region.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
