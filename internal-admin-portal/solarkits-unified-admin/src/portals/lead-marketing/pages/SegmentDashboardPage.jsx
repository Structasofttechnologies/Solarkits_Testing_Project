import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaStore,
  FaUserPlus,
  FaShoppingCart,
  FaSyncAlt,
  FaFileExport,
  FaFileUpload,
  FaEnvelopeOpenText,
  FaBullhorn,
  FaEye,
  FaTimes,
  FaLayerGroup,
  FaMapMarkedAlt,
  FaCheckCircle,
  FaUsers
} from 'react-icons/fa';
import {
  leadMarketingHttp,
  extractError,
  SEGMENT_LABELS,
  downloadLeadMarketingReport
} from '../services/leadMarketingApi';
import LeadMarketingBulkUploadModal from '../components/LeadMarketingBulkUploadModal';

const SEGMENT_ICON = {
  franchisee_leads: FaStore,
  epc_signup_leads: FaUserPlus,
  epc_sales_leads: FaShoppingCart,
  custom_segment: FaLayerGroup
};

const norm = (v) => String(v || '').trim().toLowerCase();

export default function SegmentDashboardPage({ segmentKey }) {
  const navigate = useNavigate();
  const [meta, setMeta] = useState({
    groups: [],
    settings: { lead_statuses: [] },
    states: [],
    bdes: [],
    countries: []
  });
  const [data, setData] = useState({
    kpis: {},
    secondary_segments: [],
    cluster_masters: [],
    leads: []
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showBulkUploadModal, setShowBulkUploadModal] = useState(false);

  const [filters, setFilters] = useState({
    group: 'ALL',
    campaign_filter: 'ALL',
    conversion_filter: 'ALL',
    lead_status: 'ALL',
    assigned_bde_id: 'ALL',
    country_name: 'ALL',
    state_name: 'ALL',
    cluster_name: 'ALL',
    date_preset: 'all'
  });

  // Drill-down explorer state: Secondary Segment -> State -> Cluster -> District
  const [drillLevel, setDrillLevel] = useState('secondary_segments'); // 'secondary_segments' | 'states' | 'clusters' | 'districts'
  const [drillScope, setDrillScope] = useState({
    secondary_segment: '',
    group_id: '',
    state_name: '',
    cluster_name: '',
    district_name: ''
  });

  // View Details modal state
  const [detailsModal, setDetailsModal] = useState({
    open: false,
    title: '',
    scope: null,
    rows: [],
    campaigns: []
  });

  useEffect(() => {
    setFilters({
      group: 'ALL',
      campaign_filter: 'ALL',
      conversion_filter: 'ALL',
      lead_status: 'ALL',
      assigned_bde_id: 'ALL',
      country_name: 'ALL',
      state_name: 'ALL',
      cluster_name: 'ALL',
      date_preset: 'all'
    });
    setDrillLevel('secondary_segments');
    setDrillScope({
      secondary_segment: '',
      group_id: '',
      state_name: '',
      cluster_name: '',
      district_name: ''
    });
  }, [segmentKey]);

  useEffect(() => {
    leadMarketingHttp
      .get('/meta?scope=lead_marketing')
      .then((r) => {
        if (r.data?.success && r.data?.data) setMeta(r.data.data);
      })
      .catch(() => {});
  }, []);

  const loadSegmentData = useCallback(
    async (sync = false, refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ scope: 'lead_marketing' });
        if (sync) qs.append('sync', 'true');
        if (refresh) qs.append('refresh', 'true');
        Object.entries(filters).forEach(([k, v]) => {
          if (v && v !== 'ALL') qs.append(k, v);
        });
        const res = await leadMarketingHttp.get(`/dashboards/segment/${segmentKey}?${qs.toString()}`);
        if (res.data?.success) setData(res.data.data);
      } catch (err) {
        setError(extractError(err, 'Failed loading segment dashboard'));
      } finally {
        setLoading(false);
      }
    },
    [segmentKey, filters]
  );

  useEffect(() => {
    loadSegmentData(false);
  }, [loadSegmentData]);

  const allLeads = useMemo(() => (Array.isArray(data.leads) ? data.leads : []), [data.leads]);

  const filterLeadsByScope = useCallback(
    (scope) => {
      return allLeads.filter((l) => {
        if (scope?.secondary_segment) {
          const gNames = Array.isArray(l.group_names) ? l.group_names : [];
          if (!gNames.some((n) => norm(n) === norm(scope.secondary_segment))) return false;
        }
        if (scope?.state_name && norm(l.state_name) !== norm(scope.state_name)) return false;
        if (scope?.cluster_name && norm(l.cluster_name) !== norm(scope.cluster_name)) return false;
        if (scope?.district_name && norm(l.district_name) !== norm(scope.district_name)) return false;
        return true;
      });
    },
    [allLeads]
  );

  // Scoped leads for current drill breadcrumb
  const scopedLeads = useMemo(() => filterLeadsByScope(drillScope), [filterLeadsByScope, drillScope]);

  // Available clusters for filter dropdown (live masters + distinct lead clusters)
  const clusterFilterOptions = useMemo(() => {
    const map = new Map();
    (data.cluster_masters || []).forEach((c) => {
      const name = String(c?.cluster_name || '').trim();
      if (name && !map.has(norm(name))) {
        map.set(norm(name), { name, state_name: c.state_name || '' });
      }
    });
    allLeads.forEach((l) => {
      const name = String(l?.cluster_name || '').trim();
      if (name && !map.has(norm(name))) {
        map.set(norm(name), { name, state_name: l.state_name || '' });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [data.cluster_masters, allLeads]);

  const collectCampaignsFromLeads = useCallback((rows) => {
    const cMap = new Map();
    (rows || []).forEach((l) => {
      (Array.isArray(l.campaigns) ? l.campaigns : []).forEach((c) => {
        const key = c?.campaign_key || `${c?.source || 'c'}:${c?._id || c?.campaign_code || c?.campaign_name}`;
        if (!key) return;
        if (!cMap.has(key)) {
          cMap.set(key, { ...c, campaign_key: key, matched_leads_count: 1 });
        } else {
          cMap.get(key).matched_leads_count += 1;
        }
      });
    });
    return Array.from(cMap.values()).sort(
      (a, b) => new Date(b.last_run_at || 0) - new Date(a.last_run_at || 0)
    );
  }, []);

  // Level 1: Secondary Segments (merged with accurate backend campaign counts across LeadCampaign & MarketingCampaign)
  const secondarySegmentRows = useMemo(() => {
    const backendSegMap = new Map();
    (Array.isArray(data.secondary_segments) ? data.secondary_segments : []).forEach((bs) => {
      const k = norm(bs?.name);
      if (k) backendSegMap.set(k, bs);
    });

    const map = new Map();
    allLeads.forEach((l) => {
      const gNames = Array.isArray(l.group_names) ? l.group_names : [];
      const gIds = Array.isArray(l.group_ids) ? l.group_ids : [];
      gNames.forEach((name, idx) => {
        const clean = String(name || '').trim();
        if (!clean) return;
        const key = norm(clean);
        if (!map.has(key)) {
          const bs = backendSegMap.get(key);
          map.set(key, {
            name: clean,
            group_id: gIds[idx] ? String(gIds[idx]) : (bs?.group_id || clean),
            count: 0,
            with_campaign: 0,
            converted: 0,
            states: new Set(),
            clusters: new Set(),
            campaignKeys: new Set(),
            backendCampaigns: Array.isArray(bs?.campaigns) ? bs.campaigns : [],
            backendCampaignRunCount: Number(bs?.campaign_run_count || 0),
            backendCampaignRunsTotal: Number(bs?.campaign_runs_total || 0),
            leads: []
          });
        }
        const entry = map.get(key);
        entry.count += 1;
        if (l.has_campaign) entry.with_campaign += 1;
        if (l.is_converted_any) entry.converted += 1;
        if (l.state_name) entry.states.add(String(l.state_name).trim());
        if (l.cluster_name) entry.clusters.add(String(l.cluster_name).trim());
        (Array.isArray(l.campaign_ids) ? l.campaign_ids : []).forEach((cid) => entry.campaignKeys.add(cid));
        entry.leads.push(l);
      });
    });

    return Array.from(map.values())
      .map((entry) => {
        const leadCamps = collectCampaignsFromLeads(entry.leads);
        const mergedCampMap = new Map();
        (entry.backendCampaigns || []).forEach((c) => {
          const k = c.campaign_key || `${c.source || 'c'}:${c._id}`;
          mergedCampMap.set(k, { ...c, campaign_key: k });
        });
        leadCamps.forEach((c) => {
          if (!mergedCampMap.has(c.campaign_key)) {
            mergedCampMap.set(c.campaign_key, c);
          } else if (!mergedCampMap.get(c.campaign_key).matched_leads_count) {
            mergedCampMap.get(c.campaign_key).matched_leads_count = c.matched_leads_count;
          }
        });
        const campaigns = Array.from(mergedCampMap.values()).sort(
          (a, b) => new Date(b.last_run_at || 0) - new Date(a.last_run_at || 0)
        );
        const campaignRunCount = Math.max(campaigns.length, entry.backendCampaignRunCount, entry.campaignKeys.size);
        const campaignRunsTotal = Math.max(
          entry.backendCampaignRunsTotal,
          campaigns.reduce((s, c) => s + Math.max(1, Number(c.run_count || 1)), 0)
        );
        return {
          ...entry,
          state_count: entry.states.size,
          cluster_count: entry.clusters.size,
          campaign_run_count: campaignRunCount,
          campaign_runs_total: campaignRunsTotal,
          campaigns
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [allLeads, data.secondary_segments, collectCampaignsFromLeads]);

  // Level 2: State-wise breakdown (respecting selected secondary_segment)
  const stateRows = useMemo(() => {
    const base = filterLeadsByScope({ secondary_segment: drillScope.secondary_segment });
    const map = new Map();
    base.forEach((l) => {
      const st = String(l.state_name || '').trim() || 'Unspecified State';
      const key = norm(st);
      if (!map.has(key)) {
        map.set(key, { name: st, count: 0, with_campaign: 0, converted: 0, clusters: new Set(), campaignKeys: new Set() });
      }
      const entry = map.get(key);
      entry.count += 1;
      if (l.has_campaign) entry.with_campaign += 1;
      if (l.is_converted_any) entry.converted += 1;
      if (l.cluster_name) entry.clusters.add(String(l.cluster_name).trim());
      (Array.isArray(l.campaign_ids) ? l.campaign_ids : []).forEach((cid) => entry.campaignKeys.add(cid));
    });
    return Array.from(map.values())
      .map((s) => ({ ...s, cluster_count: s.clusters.size, campaign_run_count: s.campaignKeys.size }))
      .sort((a, b) => b.count - a.count);
  }, [filterLeadsByScope, drillScope.secondary_segment]);

  // Level 3: Cluster-wise breakdown (respecting secondary_segment + state_name)
  const clusterRows = useMemo(() => {
    const base = filterLeadsByScope({
      secondary_segment: drillScope.secondary_segment,
      state_name: drillScope.state_name
    });
    const map = new Map();
    base.forEach((l) => {
      const cl = String(l.cluster_name || '').trim() || 'Unassigned Cluster';
      const st = String(l.state_name || '').trim();
      const key = `${norm(st)}__${norm(cl)}`;
      if (!map.has(key)) {
        map.set(key, { name: cl, state_name: st, count: 0, with_campaign: 0, converted: 0, districts: new Set(), campaignKeys: new Set() });
      }
      const entry = map.get(key);
      entry.count += 1;
      if (l.has_campaign) entry.with_campaign += 1;
      if (l.is_converted_any) entry.converted += 1;
      if (l.district_name) entry.districts.add(String(l.district_name).trim());
      (Array.isArray(l.campaign_ids) ? l.campaign_ids : []).forEach((cid) => entry.campaignKeys.add(cid));
    });
    return Array.from(map.values())
      .map((c) => ({ ...c, district_count: c.districts.size, campaign_run_count: c.campaignKeys.size }))
      .sort((a, b) => b.count - a.count);
  }, [filterLeadsByScope, drillScope.secondary_segment, drillScope.state_name]);

  // Level 4: District-wise breakdown (respecting secondary_segment + state_name + cluster_name)
  const districtRows = useMemo(() => {
    const base = filterLeadsByScope({
      secondary_segment: drillScope.secondary_segment,
      state_name: drillScope.state_name,
      cluster_name: drillScope.cluster_name
    });
    const map = new Map();
    base.forEach((l) => {
      const dist = String(l.district_name || '').trim() || 'Unspecified District';
      const st = String(l.state_name || '').trim();
      const cl = String(l.cluster_name || '').trim();
      const key = `${norm(st)}__${norm(dist)}`;
      if (!map.has(key)) {
        map.set(key, { name: dist, state_name: st, cluster_name: cl, count: 0, with_campaign: 0, converted: 0, campaignKeys: new Set() });
      }
      const entry = map.get(key);
      entry.count += 1;
      if (l.has_campaign) entry.with_campaign += 1;
      if (l.is_converted_any) entry.converted += 1;
      (Array.isArray(l.campaign_ids) ? l.campaign_ids : []).forEach((cid) => entry.campaignKeys.add(cid));
    });
    return Array.from(map.values())
      .map((d) => ({ ...d, campaign_run_count: d.campaignKeys.size }))
      .sort((a, b) => b.count - a.count);
  }, [filterLeadsByScope, drillScope.secondary_segment, drillScope.state_name, drillScope.cluster_name]);

  const openScopeDetails = (scope, title, campaignsOverride = null) => {
    const matched = filterLeadsByScope(scope);
    const campaigns = Array.isArray(campaignsOverride)
      ? campaignsOverride
      : collectCampaignsFromLeads(matched);
    setDetailsModal({
      open: true,
      title,
      scope,
      rows: matched,
      campaigns
    });
  };

  const handleRunCampaignForScope = (scope, label, rowsOverride = null) => {
    const targetRows = rowsOverride || filterLeadsByScope(scope);
    const recipientEmails = Array.from(
      new Set(
        targetRows
          .map((r) => String(r.email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const recipientLeadIds = targetRows.map((r) => r._id || r.lead_id).filter(Boolean);

    const matchedGroup = (meta.groups || []).find(
      (g) => norm(g.name) === norm(scope?.secondary_segment || '')
    );

    const prefill = {
      primary_segment_key: segmentKey,
      group: scope?.secondary_segment || '',
      group_id: scope?.group_id || matchedGroup?._id || '',
      group_name: scope?.secondary_segment || matchedGroup?.name || '',
      state_name: scope?.state_name && scope.state_name !== 'Unspecified State' ? scope.state_name : '',
      cluster_name: scope?.cluster_name && scope.cluster_name !== 'Unassigned Cluster' ? scope.cluster_name : '',
      district_name: scope?.district_name && scope.district_name !== 'Unspecified District' ? scope.district_name : '',
      lead_status: filters.lead_status !== 'ALL' ? filters.lead_status : '',
      assigned_bde_id: filters.assigned_bde_id !== 'ALL' ? filters.assigned_bde_id : '',
      recipient_emails: recipientEmails,
      lead_ids: recipientLeadIds,
      label: label || SEGMENT_LABELS[segmentKey] || segmentKey
    };

    const qs = new URLSearchParams();
    qs.set('from_territory', '1');
    qs.set('segment', segmentKey);
    if (prefill.group_name) qs.set('group', prefill.group_name);
    if (prefill.state_name) qs.set('state_name', prefill.state_name);
    if (prefill.cluster_name) qs.set('cluster_name', prefill.cluster_name);
    if (prefill.district_name) qs.set('district_name', prefill.district_name);

    setDetailsModal((prev) => ({ ...prev, open: false }));
    navigate(`/lead-marketing-panel/create-campaign?${qs.toString()}`, {
      state: { territoryPrefill: prefill }
    });
  };

  const Icon = SEGMENT_ICON[segmentKey] || FaStore;
  const kpis = data.kpis || {};
  const convBreakdown = kpis.conversion_breakdown || {};
  const clusterStats = kpis.cluster_wise_leads || { cluster_count: 0, lead_count: 0 };
  const stateStats = kpis.state_wise_leads || { state_count: 0, lead_count: 0 };

  const currentScopeLabel = [
    drillScope.secondary_segment || null,
    drillScope.state_name || null,
    drillScope.cluster_name || null,
    drillScope.district_name || null
  ]
    .filter(Boolean)
    .join(' / ') || (SEGMENT_LABELS[segmentKey] || segmentKey);

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Icon className="text-teal-600" /> {SEGMENT_LABELS[segmentKey] || segmentKey} Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live segment KPIs, Secondary Segments, State / Cluster drill-down &amp; direct campaign launch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadSegmentData(true, true)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FaSyncAlt /> Sync Live Conversions
          </button>
          <button
            type="button"
            onClick={() => downloadLeadMarketingReport('segment_wise', 'xlsx', { ...filters, primary_segment_key: segmentKey })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FaFileExport /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => setShowBulkUploadModal(true)}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FaFileUpload /> Bulk Upload Leads
          </button>
          <button
            type="button"
            onClick={() => handleRunCampaignForScope(drillScope, currentScopeLabel, scopedLeads)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FaEnvelopeOpenText /> Launch Email Campaign
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">{error}</div>
      )}

      {/* 6 Live KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {/* Card 1: Total Leads */}
        <button
          type="button"
          onClick={() => setFilters((p) => ({ ...p, campaign_filter: 'ALL', conversion_filter: 'ALL' }))}
          className={`text-left bg-white dark:bg-slate-800 p-4 rounded-2xl border transition-all cursor-pointer ${
            filters.campaign_filter === 'ALL' && filters.conversion_filter === 'ALL'
              ? 'border-teal-500 ring-1 ring-teal-500/30'
              : 'border-slate-200 dark:border-slate-700 hover:border-teal-400'
          }`}
        >
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>Total Leads</span>
            <FaUsers className="text-teal-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1.5">
            {Number(kpis.total_leads || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">Click to show all leads</div>
        </button>

        {/* Card 2: Campaign Run vs No Campaign */}
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>Campaign Coverage</span>
            <FaBullhorn className="text-indigo-500" />
          </div>
          <div className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 mt-0.5">
            {Number(kpis.total_campaigns_run || 0)} campaign(s) run
          </div>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  conversion_filter: 'ALL',
                  campaign_filter: p.campaign_filter === 'with_campaign' ? 'ALL' : 'with_campaign'
                }))
              }
              className={`p-2 rounded-xl border text-left cursor-pointer transition-colors ${
                filters.campaign_filter === 'with_campaign'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 hover:border-indigo-400'
              }`}
            >
              <div className={`text-[9.5px] font-bold uppercase ${filters.campaign_filter === 'with_campaign' ? 'text-indigo-100' : 'text-indigo-600 dark:text-indigo-300'}`}>
                Campaign Run
              </div>
              <div className="text-lg font-black mt-0.5">
                {Number(kpis.with_campaign_count || 0).toLocaleString('en-IN')}
              </div>
            </button>
            <button
              type="button"
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  conversion_filter: 'ALL',
                  campaign_filter: p.campaign_filter === 'without_campaign' ? 'ALL' : 'without_campaign'
                }))
              }
              className={`p-2 rounded-xl border text-left cursor-pointer transition-colors ${
                filters.campaign_filter === 'without_campaign'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 hover:border-amber-400'
              }`}
            >
              <div className={`text-[9.5px] font-bold uppercase ${filters.campaign_filter === 'without_campaign' ? 'text-amber-100' : 'text-amber-700 dark:text-amber-300'}`}>
                No Campaign
              </div>
              <div className="text-lg font-black mt-0.5">
                {Number(kpis.without_campaign_count || 0).toLocaleString('en-IN')}
              </div>
            </button>
          </div>
        </div>

        {/* Card 3: Conversion Ratio + Login/Signup, GSTIN, Buy */}
        <button
          type="button"
          onClick={() =>
            setFilters((p) => ({
              ...p,
              campaign_filter: 'ALL',
              conversion_filter: p.conversion_filter === 'converted' ? 'ALL' : 'converted'
            }))
          }
          className={`text-left bg-white dark:bg-slate-800 p-4 rounded-2xl border transition-all cursor-pointer ${
            filters.conversion_filter === 'converted'
              ? 'border-emerald-500 ring-1 ring-emerald-500/30'
              : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400'
          }`}
        >
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>Conversion Ratio</span>
            <FaCheckCircle className="text-emerald-500" />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {Number(kpis.conversion_ratio || 0)}%
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              ({Number(kpis.converted_leads_count || 0)} converted)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 mt-2 pt-2 border-t border-slate-100 dark:border-slate-700 text-[10px]">
            <div>
              <div className="text-slate-400 font-semibold">Login/Sign</div>
              <div className="font-black text-slate-800 dark:text-slate-100">{Number(convBreakdown.login_signup || 0)}</div>
            </div>
            <div>
              <div className="text-slate-400 font-semibold">GSTIN</div>
              <div className="font-black text-slate-800 dark:text-slate-100">{Number(convBreakdown.gstin || 0)}</div>
            </div>
            <div>
              <div className="text-slate-400 font-semibold">Buy</div>
              <div className="font-black text-slate-800 dark:text-slate-100">{Number(convBreakdown.buy || 0)}</div>
            </div>
          </div>
        </button>

        {/* Card 4: Total Groups (Secondary Segments) */}
        <button
          type="button"
          onClick={() => setDrillLevel('secondary_segments')}
          className="text-left bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 transition-all cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>Total Groups</span>
            <FaLayerGroup className="text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1.5">
            {Number(kpis.total_groups_count || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">Secondary Segments created</div>
        </button>

        {/* Card 5: Cluster-wise Leads */}
        <button
          type="button"
          onClick={() => setDrillLevel('clusters')}
          className="text-left bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-teal-400 transition-all cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>Cluster-wise Leads</span>
            <FaMapMarkedAlt className="text-teal-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1.5">
            {Number(clusterStats.lead_count || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">
            Across {Number(clusterStats.cluster_count || 0)} cluster(s)
          </div>
        </button>

        {/* Card 6: State-wise Leads */}
        <button
          type="button"
          onClick={() => setDrillLevel('states')}
          className="text-left bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-teal-400 transition-all cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase text-slate-400 flex items-center justify-between">
            <span>State-wise Leads</span>
            <FaMapMarkedAlt className="text-sky-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1.5">
            {Number(stateStats.lead_count || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">
            Across {Number(stateStats.state_count || 0)} state(s)
          </div>
        </button>
      </div>

      {/* Filters (No Sub-Groups) */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2.5 text-xs">
        <select
          value={filters.group}
          onChange={(e) => setFilters((p) => ({ ...p, group: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold text-indigo-700 dark:text-indigo-300"
        >
          <option value="ALL">All Secondary Segments</option>
          {(data.secondary_segments || []).map((sg) => (
            <option key={sg.name} value={sg.name}>
              {sg.name} ({sg.count})
            </option>
          ))}
        </select>
        <select
          value={filters.campaign_filter}
          onChange={(e) => setFilters((p) => ({ ...p, campaign_filter: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All Campaign Statuses</option>
          <option value="with_campaign">Campaign Run</option>
          <option value="without_campaign">No Campaign</option>
        </select>
        <select
          value={filters.lead_status}
          onChange={(e) => setFilters((p) => ({ ...p, lead_status: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All Statuses</option>
          {(meta.settings?.lead_statuses || []).map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={filters.assigned_bde_id}
          onChange={(e) => setFilters((p) => ({ ...p, assigned_bde_id: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All BDEs</option>
          {(meta.bdes || []).map((b) => (
            <option key={b._id} value={b._id}>
              {b.full_name}
            </option>
          ))}
        </select>
        <select
          value={filters.country_name}
          onChange={(e) => setFilters((p) => ({ ...p, country_name: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All Countries</option>
          {(meta.countries || []).map((c) => (
            <option key={c._id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={filters.state_name}
          onChange={(e) => setFilters((p) => ({ ...p, state_name: e.target.value, cluster_name: 'ALL' }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All States</option>
          {(meta.states || []).map((s) => (
            <option key={s._id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={filters.cluster_name}
          onChange={(e) => setFilters((p) => ({ ...p, cluster_name: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="ALL">All Clusters</option>
          {clusterFilterOptions
            .filter((c) => filters.state_name === 'ALL' || !c.state_name || norm(c.state_name) === norm(filters.state_name))
            .map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}{filters.state_name === 'ALL' && c.state_name ? ` (${c.state_name})` : ''}
              </option>
            ))}
        </select>
        <select
          value={filters.date_preset}
          onChange={(e) => setFilters((p) => ({ ...p, date_preset: e.target.value }))}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="all">All Dates</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="current_month">Current Month</option>
          <option value="financial_year">Financial Year</option>
        </select>
      </div>

      {/* Interactive Secondary Segment -> State -> Cluster -> District Drill-Down */}
      <div
        id="segment-drilldown-panel"
        className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-700 pb-3">
          <div className="flex items-center flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setDrillScope({ secondary_segment: '', group_id: '', state_name: '', cluster_name: '', district_name: '' });
                setDrillLevel('secondary_segments');
              }}
              className={`font-bold px-2 py-1 rounded-lg cursor-pointer ${
                !drillScope.secondary_segment && !drillScope.state_name
                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              All Secondary Segments ({allLeads.length})
            </button>
            {drillScope.secondary_segment && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setDrillScope((p) => ({ ...p, state_name: '', cluster_name: '', district_name: '' }));
                    setDrillLevel('states');
                  }}
                  className="font-bold px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer"
                >
                  {drillScope.secondary_segment}
                </button>
              </>
            )}
            {drillScope.state_name && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setDrillScope((p) => ({ ...p, cluster_name: '', district_name: '' }));
                    setDrillLevel('clusters');
                  }}
                  className="font-bold px-2 py-1 rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 cursor-pointer"
                >
                  {drillScope.state_name}
                </button>
              </>
            )}
            {drillScope.cluster_name && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setDrillScope((p) => ({ ...p, district_name: '' }));
                    setDrillLevel('districts');
                  }}
                  className="font-bold px-2 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                >
                  {drillScope.cluster_name}
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => openScopeDetails(drillScope, currentScopeLabel)}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FaEye /> View Details ({scopedLeads.length})
            </button>
            <button
              type="button"
              onClick={() => handleRunCampaignForScope(drillScope, currentScopeLabel, scopedLeads)}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FaBullhorn /> Run Campaign
            </button>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setDrillLevel('secondary_segments')}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  drillLevel === 'secondary_segments' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Segments ({secondarySegmentRows.length})
              </button>
              <button
                type="button"
                onClick={() => setDrillLevel('states')}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  drillLevel === 'states' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                States ({stateRows.length})
              </button>
              <button
                type="button"
                onClick={() => setDrillLevel('clusters')}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  drillLevel === 'clusters' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Clusters ({clusterRows.length})
              </button>
              <button
                type="button"
                onClick={() => setDrillLevel('districts')}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  drillLevel === 'districts' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Districts ({districtRows.length})
              </button>
            </div>
          </div>
        </div>

        {/* Drilldown Table */}
        <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-x-auto max-h-[360px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
              <tr>
                <th className="px-3 py-2.5">
                  {drillLevel === 'secondary_segments'
                    ? 'Secondary Segment (Click for States)'
                    : drillLevel === 'states'
                      ? 'State (Click for Clusters)'
                      : drillLevel === 'clusters'
                        ? 'Cluster (Click for Districts)'
                        : 'District'}
                </th>
                <th className="px-3 py-2.5 text-right">Leads</th>
                <th className="px-3 py-2.5 text-right">Campaigns Run</th>
                <th className="px-3 py-2.5 text-right">Converted</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {drillLevel === 'secondary_segments' && (
                secondarySegmentRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      No Secondary Segments created yet. Upload leads with a Secondary Segment name to group them here.
                    </td>
                  </tr>
                ) : (
                  secondarySegmentRows.map((sg) => (
                    <tr key={sg.name} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                      <td
                        onClick={() => {
                          setDrillScope({
                            secondary_segment: sg.name,
                            group_id: sg.group_id,
                            state_name: '',
                            cluster_name: '',
                            district_name: ''
                          });
                          setDrillLevel('states');
                        }}
                        className="px-3 py-2.5 font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer hover:underline"
                      >
                        {sg.name}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold">{sg.count}</td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => openScopeDetails({ secondary_segment: sg.name, group_id: sg.group_id }, sg.name, sg.campaigns)}
                          className="inline-flex flex-col items-end cursor-pointer hover:opacity-80"
                          title="Click to view all campaigns run and leads in this group"
                        >
                          <span className={`font-black ${sg.campaign_run_count > 0 ? 'text-indigo-600 dark:text-indigo-400 underline decoration-dotted' : 'text-slate-600 dark:text-slate-300'}`}>
                            {sg.campaign_run_count}
                          </span>
                          {(sg.with_campaign > 0 || sg.campaign_runs_total > sg.campaign_run_count) && (
                            <span className="text-[9.5px] text-slate-400 leading-tight">
                              {sg.with_campaign > 0 ? `${sg.with_campaign}/${sg.count} leads` : ''}
                              {sg.campaign_runs_total > sg.campaign_run_count ? `${sg.with_campaign > 0 ? ' • ' : ''}${sg.campaign_runs_total} runs` : ''}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-600 font-bold">{sg.converted}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openScopeDetails({ secondary_segment: sg.name, group_id: sg.group_id }, sg.name, sg.campaigns)}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-[10px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRunCampaignForScope({ secondary_segment: sg.name, group_id: sg.group_id }, sg.name)}
                            className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                          >
                            Run Campaign
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )
              )}

              {drillLevel === 'states' && (
                stateRows.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No state data found.</td></tr>
                ) : (
                  stateRows.map((st) => {
                    const rowScope = { secondary_segment: drillScope.secondary_segment, group_id: drillScope.group_id, state_name: st.name };
                    const rowLabel = [drillScope.secondary_segment, st.name].filter(Boolean).join(' / ');
                    return (
                      <tr key={st.name} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                        <td
                          onClick={() => {
                            setDrillScope((p) => ({ ...p, state_name: st.name, cluster_name: '', district_name: '' }));
                            setDrillLevel('clusters');
                          }}
                          className="px-3 py-2.5 font-bold text-teal-700 dark:text-teal-300 cursor-pointer hover:underline"
                        >
                          {st.name} <span className="text-[10px] font-normal text-slate-400">({st.cluster_count} clusters)</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">{st.count}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex flex-col items-end">
                            <span className={`font-black ${st.campaign_run_count > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}>
                              {st.campaign_run_count}
                            </span>
                            {st.with_campaign > 0 && (
                              <span className="text-[9.5px] text-slate-400 leading-tight">{st.with_campaign}/{st.count} leads</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right text-emerald-600 font-bold">{st.converted}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openScopeDetails(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-[10px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRunCampaignForScope(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                            >
                              Run Campaign
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )
              )}

              {drillLevel === 'clusters' && (
                clusterRows.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No cluster data found.</td></tr>
                ) : (
                  clusterRows.map((cl) => {
                    const rowScope = {
                      secondary_segment: drillScope.secondary_segment,
                      group_id: drillScope.group_id,
                      state_name: cl.state_name || drillScope.state_name,
                      cluster_name: cl.name
                    };
                    const rowLabel = [drillScope.secondary_segment, cl.state_name, cl.name].filter(Boolean).join(' / ');
                    return (
                      <tr key={`${cl.state_name}-${cl.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                        <td
                          onClick={() => {
                            setDrillScope((p) => ({
                              ...p,
                              state_name: cl.state_name || p.state_name,
                              cluster_name: cl.name,
                              district_name: ''
                            }));
                            setDrillLevel('districts');
                          }}
                          className="px-3 py-2.5 font-bold text-amber-700 dark:text-amber-300 cursor-pointer hover:underline"
                        >
                          {cl.name} {cl.state_name && <span className="text-[10px] font-normal text-slate-400">({cl.state_name})</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">{cl.count}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex flex-col items-end">
                            <span className={`font-black ${cl.campaign_run_count > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}>
                              {cl.campaign_run_count}
                            </span>
                            {cl.with_campaign > 0 && (
                              <span className="text-[9.5px] text-slate-400 leading-tight">{cl.with_campaign}/{cl.count} leads</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right text-emerald-600 font-bold">{cl.converted}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openScopeDetails(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-[10px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRunCampaignForScope(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                            >
                              Run Campaign
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )
              )}

              {drillLevel === 'districts' && (
                districtRows.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No district data found.</td></tr>
                ) : (
                  districtRows.map((d) => {
                    const rowScope = {
                      secondary_segment: drillScope.secondary_segment,
                      group_id: drillScope.group_id,
                      state_name: d.state_name || drillScope.state_name,
                      cluster_name: d.cluster_name || drillScope.cluster_name,
                      district_name: d.name
                    };
                    const rowLabel = [drillScope.secondary_segment, d.state_name, d.cluster_name, d.name].filter(Boolean).join(' / ');
                    return (
                      <tr key={`${d.state_name}-${d.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                        <td className="px-3 py-2.5 font-bold text-slate-800 dark:text-slate-100">
                          {d.name} {d.state_name && <span className="text-[10px] font-normal text-slate-400">({d.state_name})</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">{d.count}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex flex-col items-end">
                            <span className={`font-black ${d.campaign_run_count > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}>
                              {d.campaign_run_count}
                            </span>
                            {d.with_campaign > 0 && (
                              <span className="text-[9.5px] text-slate-400 leading-tight">{d.with_campaign}/{d.count} leads</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right text-emerald-600 font-bold">{d.converted}</td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openScopeDetails(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-[10px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRunCampaignForScope(rowScope, rowLabel)}
                              className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                            >
                              Run Campaign
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact Secondary Segment Group Cards (Below Table — Leads Open Inside View Details) */}
      {secondarySegmentRows.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-1">
            <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <FaLayerGroup className="text-indigo-500" />
              <span>Secondary Segment Group Cards ({secondarySegmentRows.length})</span>
            </h2>
            <span className="text-[11px] text-slate-500">
              Click View Details to inspect leads &amp; campaign history or launch a campaign
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {secondarySegmentRows.map((sg) => (
              <div
                key={sg.name}
                className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 shadow-xs flex flex-col justify-between gap-2.5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-black text-indigo-700 dark:text-indigo-300 truncate" title={sg.name}>
                      {sg.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold shrink-0">
                      {sg.count} Leads
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      Campaigns Run:{' '}
                      <strong className={sg.campaign_run_count > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-700 dark:text-slate-200'}>
                        {sg.campaign_run_count}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      States: <strong className="text-slate-700 dark:text-slate-200">{sg.state_count}</strong>
                    </span>
                    <span>•</span>
                    <span>
                      Clusters: <strong className="text-slate-700 dark:text-slate-200">{sg.cluster_count}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setDrillScope({
                        secondary_segment: sg.name,
                        group_id: sg.group_id,
                        state_name: '',
                        cluster_name: '',
                        district_name: ''
                      });
                      setDrillLevel('states');
                      document.getElementById('segment-drilldown-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 text-[10.5px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Drill States
                  </button>
                  <button
                    type="button"
                    onClick={() => openScopeDetails({ secondary_segment: sg.name, group_id: sg.group_id }, sg.name, sg.campaigns)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-teal-200 dark:border-teal-700 text-teal-700 dark:text-teal-300 text-[10.5px] font-bold hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer text-center"
                  >
                    View Details
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunCampaignForScope({ secondary_segment: sg.name, group_id: sg.group_id }, sg.name)}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-[10.5px] font-bold hover:bg-indigo-700 cursor-pointer shrink-0"
                  >
                    Run Campaign
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Segment Lead Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-900/50 text-[10px] uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-3">Lead ID</th>
              <th className="py-2.5 px-3">Company</th>
              <th className="py-2.5 px-3">Contact / Email / Mobile</th>
              <th className="py-2.5 px-3">Secondary Segment</th>
              <th className="py-2.5 px-3">Geography / Cluster</th>
              <th className="py-2.5 px-3">Campaign</th>
              <th className="py-2.5 px-3">BDE</th>
              <th className="py-2.5 px-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {scopedLeads.map((l) => (
              <tr key={l._id}>
                <td className="py-2.5 px-3 font-mono font-bold text-[11px]">{l.lead_id}</td>
                <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{l.company_name}</td>
                <td className="py-2.5 px-3 text-[11px]">
                  <div>{l.contact_person || '—'}</div>
                  <div className="text-slate-500">{l.email || l.mobile_number}</div>
                </td>
                <td className="py-2.5 px-3">
                  <div className="flex flex-wrap gap-1">
                    {(l.group_names || []).length > 0 ? (
                      l.group_names.map((n) => (
                        <span key={n} className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                          {n}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-400 text-[10px]">—</span>
                    )}
                  </div>
                </td>
                <td className="py-2.5 px-3 text-[11px]">{[l.district_name, l.state_name, l.cluster_name].filter(Boolean).join(', ') || '—'}</td>
                <td className="py-2.5 px-3">
                  <span
                    title={(l.campaigns || []).map((c) => `${c.campaign_name} (${c.campaign_code || c.status})`).join('\n') || 'No campaign run yet'}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      l.has_campaign
                        ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {l.has_campaign
                      ? `${l.campaign_count || 1} Campaign${(l.campaign_count || 1) > 1 ? 's' : ''}`
                      : 'No Campaign'}
                  </span>
                </td>
                <td className="py-2.5 px-3">{l.assigned_bde_name || 'Unassigned'}</td>
                <td className="py-2.5 px-3 font-semibold">{l.lead_status}</td>
              </tr>
            ))}
            {scopedLeads.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">
                  {loading ? 'Loading segment database...' : 'No leads in this segment matching current filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* View Details Modal */}
      {detailsModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-5xl max-h-[85vh] flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">{detailsModal.title}</h3>
                <p className="text-xs text-slate-500">
                  {detailsModal.rows.length} lead(s) matched in {SEGMENT_LABELS[segmentKey] || segmentKey}
                  {Array.isArray(detailsModal.campaigns) && detailsModal.campaigns.length > 0
                    ? ` • ${detailsModal.campaigns.length} campaign(s) run`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRunCampaignForScope(detailsModal.scope, detailsModal.title, detailsModal.rows)}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FaBullhorn /> Run Campaign on These Leads
                </button>
                <button
                  type="button"
                  onClick={() => setDetailsModal((p) => ({ ...p, open: false }))}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <FaTimes />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex-1 space-y-3">
              {Array.isArray(detailsModal.campaigns) && detailsModal.campaigns.length > 0 && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/25 p-3 space-y-2">
                  <div className="text-[11px] font-black text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                    <FaBullhorn className="w-3 h-3" />
                    <span>Campaigns Run ({detailsModal.campaigns.length})</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto pr-1">
                    {detailsModal.campaigns.map((c) => (
                      <div
                        key={c.campaign_key || c._id}
                        className="rounded-lg border border-indigo-100 dark:border-indigo-900 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] flex flex-col gap-0.5"
                      >
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={c.campaign_name}>
                          {c.campaign_name}
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                          <span className="font-mono">{c.campaign_code || c.source}</span>
                          <span className="uppercase font-bold text-indigo-600 dark:text-indigo-300">
                            {c.channel} • {c.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>
                            {c.matched_leads_count > 0 ? `${c.matched_leads_count} lead(s)` : 'Targeted group'}
                            {Number(c.run_count || 1) > 1 ? ` • ${c.run_count} runs` : ''}
                          </span>
                          <span>{c.last_run_at ? new Date(c.last_run_at).toLocaleDateString('en-IN') : ''}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase text-slate-500 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Lead ID</th>
                    <th className="py-2 px-3">Company</th>
                    <th className="py-2 px-3">Contact / Email / Mobile</th>
                    <th className="py-2 px-3">Secondary Segment</th>
                    <th className="py-2 px-3">State / Cluster / District</th>
                    <th className="py-2 px-3">Campaigns</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {detailsModal.rows.map((l) => (
                    <tr key={l._id}>
                      <td className="py-2 px-3 font-mono font-bold text-[11px]">{l.lead_id}</td>
                      <td className="py-2 px-3 font-bold">{l.company_name}</td>
                      <td className="py-2 px-3 text-[11px]">
                        <div>{l.contact_person || '—'}</div>
                        <div className="text-slate-500">{l.email || l.mobile_number}</div>
                      </td>
                      <td className="py-2 px-3">{(l.group_names || []).join(', ') || '—'}</td>
                      <td className="py-2 px-3 text-[11px]">{[l.state_name, l.cluster_name, l.district_name].filter(Boolean).join(' / ') || '—'}</td>
                      <td className="py-2 px-3">
                        <span
                          title={(l.campaigns || []).map((c) => `${c.campaign_name} (${c.campaign_code || c.status})`).join('\n') || 'No campaign run'}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            l.has_campaign
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {l.has_campaign ? `${l.campaign_count || 1}` : '0'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-semibold">{l.lead_status}</td>
                    </tr>
                  ))}
                  {detailsModal.rows.length === 0 && (
                    <tr><td colSpan={7} className="py-8 text-center text-slate-400">No leads found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <LeadMarketingBulkUploadModal
        isOpen={showBulkUploadModal}
        onClose={() => setShowBulkUploadModal(false)}
        meta={meta}
        defaultSegmentKey={segmentKey}
        lockPrimarySegment={true}
        onImportSuccess={() => loadSegmentData(false, true)}
      />
    </div>
  );
}
