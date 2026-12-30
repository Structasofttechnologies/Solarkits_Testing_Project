import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaDatabase,
  FaSearch,
  FaPlus,
  FaFileExport,
  FaFileUpload,
  FaCheck,
  FaTimes,
  FaUserTie,
  FaBan,
  FaPowerOff,
  FaCodeBranch,
  FaPhoneAlt,
  FaEnvelope,
  FaMapMarkedAlt,
  FaLayerGroup,
  FaMapMarkerAlt,
  FaDownload,
  FaBullhorn
} from 'react-icons/fa';
import {
  leadMarketingHttp,
  extractError,
  SEGMENT_LABELS,
  SEGMENT_BADGE_COLORS,
  downloadLeadMarketingReport,
  ADMIN_API_BASE
} from '../services/leadMarketingApi';
import LeadMarketingBulkUploadModal from '../components/LeadMarketingBulkUploadModal';
import IndiaChoroplethMap from '../../admin/pages/solar-shop/franchisee-clusters/components/IndiaChoroplethMap';
import useSmartAutoRefresh from '../../../hooks/useSmartAutoRefresh';

const DISTRICT_KEY_ALIASES = {
  ahmadabad: 'ahmedabad',
  amd: 'ahmedabad',
  baroda: 'vadodara',
  broach: 'bharuch',
  dohad: 'dahod',
  thedangs: 'dang',
  dangs: 'dang',
  panchmahals: 'panchmahal',
  kutch: 'kachchh',
  mahesana: 'mehsana',
  arvalli: 'aravalli',
  chhotaudepur: 'chhotaudaipur',
  bangalore: 'bengaluru',
  bengaluru: 'bengaluruurban',
  gurgaon: 'gurugram',
  mysore: 'mysuru',
  belgaum: 'belagavi',
  gulbarga: 'kalaburagi',
  shimoga: 'shivamogga',
  allahabad: 'prayagraj',
  faizabad: 'ayodhya',
  calicut: 'kozhikode',
  trivandrum: 'thiruvananthapuram',
  pondicherry: 'puducherry',
  tuticorin: 'thoothukudi',
  thoothukkudi: 'thoothukudi'
};

const normStateKey = (v) =>
  String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\b(state|ut)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');

const normDistrictKey = (v) => {
  const base = String(v || '')
    .trim()
    .toLowerCase()
    .replace(/bhoomi/g, 'bhumi')
    .replace(/\b(district|dist|city|urban|rural|division|taluka|tehsil)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
  return DISTRICT_KEY_ALIASES[base] || base;
};

export default function CentralLeadDatabasePage() {
  const navigate = useNavigate();
  const isEpcMarketingPanel =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/marketing-panel');
  const [meta, setMeta] = useState({
    primary_segments: [],
    subgroups: [],
    groups: [],
    settings: { lead_statuses: [], lead_sources: [] },
    custom_fields: [],
    countries: [],
    states: [],
    districts: [],
    clusters: [],
    bdes: []
  });

  const [leads, setLeads] = useState([]);
  const [epcTypesCatalog, setEpcTypesCatalog] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [multiStateGroup, setMultiStateGroup] = useState({
    group_key: 'MULTI_STATE_EPC',
    group_name: 'Multi-State EPCs',
    unique_count: 0,
    state_record_count: 0
  });

  // Territory Map & Drill-Down State
  const [showTerritoryMap, setShowTerritoryMap] = useState(true);
  const [geoTab, setGeoTab] = useState('states'); // 'states' | 'clusters' | 'districts'
  const [geoLoading, setGeoLoading] = useState(false);
  const [epcDetailsModalOpen, setEpcDetailsModalOpen] = useState(false);
  const [epcDetailsTitle, setEpcDetailsTitle] = useState('');
  const [epcDetailsRows, setEpcDetailsRows] = useState([]);
  const [epcDetailsTotal, setEpcDetailsTotal] = useState(0);
  const [epcDetailsLoading, setEpcDetailsLoading] = useState(false);
  const [epcDetailsScope, setEpcDetailsScope] = useState({
    state_name: 'ALL',
    cluster_name: 'ALL',
    district_name: 'ALL'
  });
  const [downloadingDetails, setDownloadingDetails] = useState(false);
  const [geoSummary, setGeoSummary] = useState({
    total_unique_leads: 0,
    states: [],
    clusters: [],
    districts: [],
    cluster_masters: []
  });

  // Filters
  const [filters, setFilters] = useState({
    search: '',
    primary_segment_key: 'ALL',
    subgroup_id: '',
    group: 'ALL',
    country_name: 'ALL',
    state_name: 'ALL',
    district_name: 'ALL',
    cluster_name: 'ALL',
    lead_status: 'ALL',
    epc_type: 'ALL',
    assigned_bde_id: 'ALL',
    is_active: ''
  });

  // Bulk Action Controls
  const [bulkAction, setBulkAction] = useState('assign_bde');
  const [bulkValue, setBulkValue] = useState('');

  // Add Lead Modal & Dynamic Bulk Upload Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkUploadModal, setShowBulkUploadModal] = useState(false);
  const [newLead, setNewLead] = useState({
    company_name: '',
    contact_person: '',
    email: '',
    country_code: '+91',
    mobile_number: '',
    country_name: 'India',
    state_name: '',
    district_name: '',
    cluster_name: '',
    primary_segment_key: 'franchisee_leads',
    subgroup_ids: [],
    lead_source: 'manual',
    gst_number: '',
    assigned_bde_id: '',
    lead_status: 'New',
    epc_type: '',
    remarks: '',
    custom_fields: {}
  });
  const [savingLead, setSavingLead] = useState(false);

  // Lead Profile Drawer
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeDetail, setActiveDetail] = useState(null);
  const [activityForm, setActivityForm] = useState({
    activity_type: 'call',
    notes: '',
    outcome: '',
    next_followup_at: '',
    new_status: ''
  });
  const [mergeTargetId, setMergeTargetId] = useState('');

  useEffect(() => {
    leadMarketingHttp.get(`/meta${isEpcMarketingPanel ? '' : '?scope=lead_marketing'}`).then((r) => {
      if (r.data?.success && r.data?.data) setMeta(r.data.data);
    }).catch(() => { });
    leadMarketingHttp.get(`${ADMIN_API_BASE}/epc-types/active`).then((r) => {
      const list = r.data?.data || r.data?.types || [];
      if (Array.isArray(list)) setEpcTypesCatalog(list);
    }).catch(() => { });
  }, []);

  const loadLeads = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '50' });
      qs.append('scope', isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing');
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'ALL') qs.append(k, v);
      });
      const res = await leadMarketingHttp.get(`/leads?${qs.toString()}`);
      if (res.data?.success) {
        setLeads(res.data.data.leads || []);
        setPagination(res.data.data.pagination || { page: 1, total: 0, totalPages: 1 });
        if (res.data.data.multi_state_group) {
          setMultiStateGroup(res.data.data.multi_state_group);
        }
        window.dispatchEvent(new CustomEvent('lead-marketing-counts-refresh'));
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err, 'Failed to fetch central lead database') });
    } finally {
      setLoading(false);
    }
  }, [filters, isEpcMarketingPanel]);

  const loadGeoSummary = useCallback(async () => {
    setGeoLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.append('scope', isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing');
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'ALL' && !['state_name', 'cluster_name', 'district_name'].includes(k)) {
          qs.append(k, v);
        }
      });
      const res = await leadMarketingHttp.get(`/geo-map?${qs.toString()}`);
      if (res.data?.success && res.data?.data) {
        setGeoSummary({
          total_unique_leads: res.data.data.total_unique_leads || 0,
          states: res.data.data.states || [],
          clusters: res.data.data.clusters || [],
          districts: res.data.data.districts || [],
          cluster_masters: res.data.data.cluster_masters || []
        });
      }
    } catch {
      // keep silent so table continues working
    } finally {
      setGeoLoading(false);
    }
  }, [
    isEpcMarketingPanel,
    filters.search,
    filters.primary_segment_key,
    filters.subgroup_id,
    filters.group,
    filters.country_name,
    filters.lead_status,
    filters.epc_type,
    filters.assigned_bde_id,
    filters.is_active
  ]);

  useEffect(() => {
    const t = setTimeout(() => loadLeads(1), 200);
    return () => clearTimeout(t);
  }, [loadLeads]);

  useEffect(() => {
    const t = setTimeout(() => loadGeoSummary(), 250);
    return () => clearTimeout(t);
  }, [loadGeoSummary]);

  useSmartAutoRefresh(['leads', 'epcs', 'campaigns'], () => {
    loadLeads(pagination.page || 1);
    loadGeoSummary();
  });

  const openTerritoryDetailsModal = async ({ stateName = 'ALL', clusterName = 'ALL', districtName = 'ALL', groupOverride = null, label = 'All India' }) => {
    const nextGroup = groupOverride || filters.group;
    setFilters((p) => ({
      ...p,
      state_name: stateName,
      cluster_name: clusterName,
      district_name: districtName,
      ...(groupOverride ? { group: groupOverride } : {})
    }));
    setEpcDetailsScope({ state_name: stateName, cluster_name: clusterName, district_name: districtName, group: nextGroup });
    setEpcDetailsTitle(label);
    setEpcDetailsModalOpen(true);
    setEpcDetailsLoading(true);
    try {
      const qs = new URLSearchParams({ page: '1', limit: '200' });
      qs.append('scope', isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing');
      const merged = {
        ...filters,
        state_name: stateName,
        cluster_name: clusterName,
        district_name: districtName,
        group: nextGroup
      };
      Object.entries(merged).forEach(([k, v]) => {
        if (v && v !== 'ALL') qs.append(k, v);
      });
      const res = await leadMarketingHttp.get(`/leads?${qs.toString()}`);
      const rows = res.data?.data?.leads || [];
      setEpcDetailsRows(rows);
      setEpcDetailsTotal(Number(res.data?.data?.pagination?.total ?? rows.length));
    } catch {
      setEpcDetailsRows([]);
      setEpcDetailsTotal(0);
    } finally {
      setEpcDetailsLoading(false);
    }
  };

  const handleDownloadTerritoryDetails = async () => {
    setDownloadingDetails(true);
    try {
      const exportParams = {
        ...filters,
        ...epcDetailsScope,
        ...(isEpcMarketingPanel ? { scope: 'epc_marketing' } : {})
      };
      await downloadLeadMarketingReport('lead_master', 'xlsx', exportParams);
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err, 'Failed to download territory records') });
    } finally {
      setDownloadingDetails(false);
    }
  };

  const handleRunCampaignOnTerritory = () => {
    const allRowsLoaded = epcDetailsTotal <= (epcDetailsRows || []).length;
    const recipientEmails = allRowsLoaded
      ? Array.from(
        new Set(
          (epcDetailsRows || [])
            .map((r) => String(r.email || '').trim().toLowerCase())
            .filter(Boolean)
        )
      )
      : [];
    const recipientLeadIds = allRowsLoaded
      ? (epcDetailsRows || []).map((r) => r._id || r.lead_id).filter(Boolean)
      : [];

    const prefill = {
      state_name: epcDetailsScope.state_name !== 'ALL' ? epcDetailsScope.state_name : '',
      cluster_name: epcDetailsScope.cluster_name !== 'ALL' ? epcDetailsScope.cluster_name : '',
      district_name: epcDetailsScope.district_name !== 'ALL' ? epcDetailsScope.district_name : '',
      epc_type: filters.epc_type !== 'ALL' ? filters.epc_type : '',
      group: filters.group !== 'ALL' ? filters.group : '',
      primary_segment_key: filters.primary_segment_key !== 'ALL' ? filters.primary_segment_key : '',
      subgroup_id: filters.subgroup_id || '',
      lead_status: filters.lead_status !== 'ALL' ? filters.lead_status : '',
      assigned_bde_id: filters.assigned_bde_id !== 'ALL' ? filters.assigned_bde_id : '',
      recipient_emails: recipientEmails,
      lead_ids: recipientLeadIds,
      label: epcDetailsTitle
    };

    const qs = new URLSearchParams();
    if (isEpcMarketingPanel) {
      qs.set('from_territory', '1');
    } else {
      qs.set('create', '1');
    }
    if (prefill.state_name) qs.set('state_name', prefill.state_name);
    if (prefill.cluster_name) qs.set('cluster_name', prefill.cluster_name);
    if (prefill.district_name) qs.set('district_name', prefill.district_name);
    if (prefill.epc_type) qs.set('epc_type', prefill.epc_type);

    setEpcDetailsModalOpen(false);
    if (isEpcMarketingPanel) {
      navigate(`/marketing-panel/create-campaign?${qs.toString()}`, { state: { territoryPrefill: prefill } });
    } else {
      qs.set('from_territory', '1');
      navigate(`/lead-marketing-panel/create-campaign?${qs.toString()}`, { state: { territoryPrefill: prefill } });
    }
  };

  const filteredDistricts = useMemo(() => {
    if (!filters.state_name || filters.state_name === 'ALL') return meta.districts;
    const stObj = meta.states.find((s) => s.name?.toLowerCase() === filters.state_name.toLowerCase());
    if (!stObj) return meta.districts;
    return meta.districts.filter((d) => String(d.level_1 || d.state_id) === String(stObj._id));
  }, [filters.state_name, meta.states, meta.districts]);

  const newLeadSubgroups = useMemo(
    () => meta.subgroups.filter((sg) => sg.primary_segment_key === newLead.primary_segment_key),
    [meta.subgroups, newLead.primary_segment_key]
  );

  const newLeadClusters = useMemo(() => {
    if (!newLead.state_name) return meta.clusters || [];
    const stObj = (meta.states || []).find(
      (s) => s.name?.toLowerCase() === newLead.state_name.toLowerCase()
    );
    return (meta.clusters || []).filter((cl) => {
      if (cl.state_name && cl.state_name.toLowerCase() === newLead.state_name.toLowerCase()) {
        return true;
      }
      if (stObj && cl.state_id && String(cl.state_id) === String(stObj._id)) {
        return true;
      }
      return false;
    });
  }, [meta.clusters, meta.states, newLead.state_name]);

  const newLeadDistricts = useMemo(() => {
    if (newLead.cluster_name) {
      const clObj = newLeadClusters.find(
        (cl) => cl.cluster_name?.toLowerCase() === newLead.cluster_name.toLowerCase()
      );
      if (clObj && Array.isArray(clObj.district_names) && clObj.district_names.length > 0) {
        return clObj.district_names.map((name) => ({ _id: name, name }));
      }
    }
    if (!newLead.state_name) return meta.districts || [];
    const stObj = (meta.states || []).find(
      (s) => s.name?.toLowerCase() === newLead.state_name.toLowerCase()
    );
    if (!stObj) return [];
    return (meta.districts || []).filter((d) => String(d.level_1 || d.state_id) === String(stObj._id));
  }, [newLead.cluster_name, newLead.state_name, newLeadClusters, meta.states, meta.districts]);

  const openLeadDetail = async (id) => {
    setDetailLoading(true);
    try {
      const res = await leadMarketingHttp.get(`/leads/${id}`);
      if (res.data?.success) {
        setActiveDetail(res.data.data);
        setActivityForm({ activity_type: 'call', notes: '', outcome: '', next_followup_at: '', new_status: res.data.data.lead.lead_status || 'New' });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err) });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreateLead = async (e) => {
    e.preventDefault();
    setSavingLead(true);
    setBanner(null);
    try {
      const res = await leadMarketingHttp.post('/leads', {
        ...newLead,
        source_panel: isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing',
        lead_source: isEpcMarketingPanel ? 'epc_upload' : newLead.lead_source,
        primary_segment_key: isEpcMarketingPanel ? 'epc_signup_leads' : newLead.primary_segment_key,
      });
      if (res.data?.success) {
        setShowAddModal(false);
        setNewLead((p) => ({ ...p, company_name: '', contact_person: '', email: '', mobile_number: '', gst_number: '', remarks: '', subgroup_ids: [] }));
        setBanner({ type: 'success', text: `Created lead ${res.data.data.lead_id} (${res.data.data.company_name})` });
        loadLeads(1);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err, 'Failed creating lead') });
    } finally {
      setSavingLead(false);
    }
  };

  const handleBulkAction = async () => {
    if (selectedIds.length === 0) return;
    if (bulkAction === 'delete') {
      const ok = window.confirm(
        `Permanently delete ${selectedIds.length} selected ${isEpcMarketingPanel ? 'EPC' : 'lead'}(s) from all databases? This cannot be undone.`
      );
      if (!ok) return;
    }
    try {
      const selectedItems = selectedIds.map((id) => {
        const row = leads.find((l) => String(l._id) === String(id));
        return { id, entity_type: row?.entity_type || 'marketing_lead' };
      });
      const res = await leadMarketingHttp.post('/leads/bulk-action', {
        lead_ids: selectedIds,
        items: selectedItems,
        action: bulkAction,
        value: bulkValue,
        scope: isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing'
      });
      const msg = bulkAction === 'archive'
        ? `Archive approval request(s) sent to Admin Panel for ${res.data?.modified_count ?? selectedIds.length} record(s).`
        : bulkAction === 'delete'
          ? `Permanently deleted ${res.data?.modified_count ?? selectedIds.length} record(s).`
          : `Bulk action applied to ${res.data?.modified_count ?? selectedIds.length} record(s).`;
      setBanner({ type: 'success', text: msg });
      setSelectedIds([]);
      loadLeads(pagination.page);
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err) });
    }
  };

  const handleLogActivity = async (e) => {
    e.preventDefault();
    if (!activeDetail?.lead?._id) return;
    try {
      await leadMarketingHttp.post(`/leads/${activeDetail.lead._id}/activities`, activityForm);
      await openLeadDetail(activeDetail.lead._id);
      loadLeads(pagination.page);
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err) });
    }
  };

  const handleMerge = async () => {
    if (!activeDetail?.lead?._id || !mergeTargetId) return;
    try {
      await leadMarketingHttp.post(`/leads/${activeDetail.lead._id}/merge`, { duplicate_lead_id: mergeTargetId });
      setBanner({ type: 'success', text: 'Duplicate lead merged cleanly retaining source & campaign histories.' });
      setMergeTargetId('');
      await openLeadDetail(activeDetail.lead._id);
      loadLeads(pagination.page);
    } catch (err) {
      setBanner({ type: 'error', text: extractError(err) });
    }
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaDatabase className="text-teal-600" />
            {isEpcMarketingPanel ? 'Central EPC Database (All Platform EPCs)' : 'Central Lead Database'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEpcMarketingPanel
              ? 'State-wise unique Registered EPCs across Admin Panel, BDE, Store Signups, Website & EPC Uploads. Multi-state EPCs are automatically grouped.'
              : 'Unified Lead Marketing repository with State -> Cluster -> District Territory Map, BDE assignment & suppression controls.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTerritoryMap((p) => !p)}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${showTerritoryMap
              ? 'bg-teal-600 text-white border-teal-600'
              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
          >
            <FaMapMarkedAlt /> {showTerritoryMap ? 'Hide Territory Map' : 'Show Territory Map'}
          </button>
          <button
            type="button"
            onClick={() => downloadLeadMarketingReport('lead_master', 'xlsx', { ...filters, ...(isEpcMarketingPanel ? { scope: 'epc_marketing' } : {}) })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <FaFileExport /> Export Filtered Excel
          </button>
          <button
            type="button"
            onClick={() => setShowBulkUploadModal(true)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <FaFileUpload /> {isEpcMarketingPanel ? 'Bulk Upload EPCs' : 'Bulk Upload Leads'}
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FaPlus /> {isEpcMarketingPanel ? 'Add EPC' : 'Add Lead'}
          </button>
        </div>
      </div>

      {/* Automatic Default Group: Multi-State EPCs (EPC Marketing only) */}
      {isEpcMarketingPanel && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-r from-indigo-50 via-white to-teal-50 dark:from-indigo-950/30 dark:via-slate-800 dark:to-teal-950/20 p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
              <FaLayerGroup />
            </span>
            <div>
              <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>Multi-State EPCs (Auto-Group)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white">
                  {multiStateGroup.unique_count} EPCs
                </span>
                {filters.group === 'MULTI_STATE_EPC' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-300">
                    Active Filter
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Automatically groups Registered EPCs operating in more than 1 state ({multiStateGroup.state_record_count} state-wise entries).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {filters.group === 'MULTI_STATE_EPC' && (
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, group: 'ALL' }))}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Show All State-Wise EPCs
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                openTerritoryDetailsModal({
                  stateName: 'ALL',
                  clusterName: 'ALL',
                  districtName: 'ALL',
                  groupOverride: 'MULTI_STATE_EPC',
                  label: 'Multi-State EPCs (Auto-Group)',
                })
              }
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <FaLayerGroup /> View Multi-State EPCs ({multiStateGroup.unique_count})
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between border ${banner.type === 'error' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer"><FaTimes /></button>
        </div>
      )}

      {/* Search & Multi-Filter Matrix */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative lg:col-span-2">
            <FaSearch className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
              placeholder="Search Company, Contact, Email, Mobile, GST, or Lead ID..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
          <select
            value={filters.primary_segment_key}
            onChange={(e) => setFilters((p) => ({ ...p, primary_segment_key: e.target.value, subgroup_id: '' }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Primary Segments</option>
            {meta.primary_segments.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
          <select
            value={filters.subgroup_id}
            onChange={(e) => setFilters((p) => ({ ...p, subgroup_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="">All Sub-Groups</option>
            {meta.subgroups
              .filter((sg) => filters.primary_segment_key === 'ALL' || sg.primary_segment_key === filters.primary_segment_key)
              .map((sg) => <option key={sg._id} value={sg._id}>{sg.name}</option>)}
          </select>
          <select
            value={filters.lead_status}
            onChange={(e) => setFilters((p) => ({ ...p, lead_status: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All Lead Statuses</option>
            {(meta.settings?.lead_statuses || []).map((st) => <option key={st.name} value={st.name}>{st.name}</option>)}
          </select>
          <select
            value={filters.epc_type || 'ALL'}
            onChange={(e) => setFilters((p) => ({ ...p, epc_type: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
          >
            <option value="ALL">All EPC Types (Sub-Filter)</option>
            {epcTypesCatalog.map((et) => (
              <option key={et._id || et.id || et.name} value={et.name}>{et.name}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
          <select
            value={filters.group || 'ALL'}
            onChange={(e) => setFilters((p) => ({ ...p, group: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold text-indigo-700 dark:text-indigo-300"
          >
            <option value="ALL">All Kit / Custom Groups</option>
            {(meta.groups || []).map((g) => (
              <option key={g._id} value={g._id}>
                {g.name}
              </option>
            ))}
          </select>
          <select
            value={filters.country_name}
            onChange={(e) => setFilters((p) => ({ ...p, country_name: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ALL">All Countries</option>
            {meta.countries.map((c) => <option key={c._id} value={c.name}>{c.name}</option>)}
          </select>
          <select
            value={filters.state_name}
            onChange={(e) => setFilters((p) => ({ ...p, state_name: e.target.value, district_name: 'ALL' }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ALL">All States</option>
            {meta.states.map((s) => <option key={s._id} value={s.name}>{s.name}</option>)}
          </select>
          <select
            value={filters.district_name}
            onChange={(e) => setFilters((p) => ({ ...p, district_name: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ALL">All Districts</option>
            {filteredDistricts.map((d) => <option key={d._id} value={d.name}>{d.name}</option>)}
          </select>
          <select
            value={filters.cluster_name}
            onChange={(e) => setFilters((p) => ({ ...p, cluster_name: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ALL">All Solarkits Clusters</option>
            {meta.clusters.map((cl) => <option key={cl._id} value={cl.cluster_name}>{cl.cluster_name}</option>)}
          </select>
          <select
            value={filters.assigned_bde_id}
            onChange={(e) => setFilters((p) => ({ ...p, assigned_bde_id: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ALL">All BDE Owners</option>
            <option value="UNASSIGNED">Unassigned Only</option>
            {meta.bdes.map((b) => <option key={b._id} value={b._id}>{b.full_name}</option>)}
          </select>
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-slate-900 text-white px-4 py-3 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-bold">{selectedIds.length} Lead(s) Selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkAction}
              onChange={(e) => { setBulkAction(e.target.value); setBulkValue(''); }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white"
            >
              <option value="assign_bde">Assign BDE</option>
              <option value="update_status">Update Status</option>
              <option value="change_segment">Switch Primary Segment</option>
              <option value="enable">Enable Leads</option>
              <option value="disable">Disable Leads</option>
              <option value="unsubscribe">Unsubscribe / Suppress</option>
              <option value="archive">Archive (Admin Approval)</option>
              <option value="delete">Delete Permanently</option>
            </select>
            {bulkAction === 'archive' && (
              <input
                type="text"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                placeholder="Reason (optional)"
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-400"
              />
            )}
            {bulkAction === 'assign_bde' && (
              <select value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white">
                <option value="">-- Choose BDE --</option>
                {meta.bdes.map((b) => <option key={b._id} value={b._id}>{b.full_name}</option>)}
              </select>
            )}
            {bulkAction === 'update_status' && (
              <select value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white">
                <option value="">-- Choose Status --</option>
                {(meta.settings?.lead_statuses || []).map((st) => <option key={st.name} value={st.name}>{st.name}</option>)}
              </select>
            )}
            {bulkAction === 'change_segment' && (
              <select value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white">
                <option value="">-- Segment --</option>
                {meta.primary_segments.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
              </select>
            )}
            <button type="button" onClick={handleBulkAction} className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 font-bold cursor-pointer">
              Apply
            </button>
          </div>
        </div>
      )}

      {/* Territory Map & State -> Cluster -> District Drill-Down */}
      {showTerritoryMap && (() => {
        const visibleClusters = filters.state_name && filters.state_name !== 'ALL'
          ? geoSummary.clusters.filter((c) => String(c.state_name || '').trim().toLowerCase() === filters.state_name.trim().toLowerCase())
          : geoSummary.clusters;

        const visibleDistricts = geoSummary.districts.filter((d) => {
          const matchState = !filters.state_name || filters.state_name === 'ALL'
            || String(d.state_name || '').trim().toLowerCase() === filters.state_name.trim().toLowerCase();
          const matchCluster = !filters.cluster_name || filters.cluster_name === 'ALL'
            || String(d.cluster_name || '').trim().toLowerCase() === filters.cluster_name.trim().toLowerCase();
          return matchState && matchCluster;
        });

        const districtMap = new Map();
        const clusterMasterByName = new Map();
        (geoSummary.cluster_masters || []).forEach((cm) => {
          const cName = cm.cluster_name || cm.name || '';
          const cId = cm._id || cm.id || cName;
          const stName = cm.state_name || '';
          if (cName) clusterMasterByName.set(normDistrictKey(cName), cm);
          if (cm.cluster_code) clusterMasterByName.set(String(cm.cluster_code).trim().toLowerCase(), cm);
          (cm.district_names || []).forEach((dn) => {
            const key = `${normStateKey(stName)}__${normDistrictKey(dn)}`;
            districtMap.set(key, {
              name: dn,
              district_name: dn,
              state_name: stName,
              cluster_id: cId,
              cluster_name: cName,
              cluster_code: cm.cluster_code || '',
              cluster_color: cm.color_code || '',
              status: 'available',
              epc_count: 0
            });
          });
        });

        geoSummary.districts.forEach((d) => {
          const stName = d.state_name || '';
          const dName = d.name || '';
          const key = `${normStateKey(stName)}__${normDistrictKey(dName)}`;
          const existing = districtMap.get(key) || {};
          const cm =
            (d.cluster_name ? clusterMasterByName.get(normDistrictKey(d.cluster_name)) : null) ||
            (d.cluster_code ? clusterMasterByName.get(String(d.cluster_code).trim().toLowerCase()) : null);
          const mergedCount = (Number(existing.epc_count || 0)) + (Number(d.unique_leads || 0));
          districtMap.set(key, {
            ...existing,
            name: existing.name || dName,
            district_name: existing.district_name || dName,
            state_name: existing.state_name || stName,
            cluster_id: existing.cluster_id || d.cluster_id || cm?._id || (d.cluster_name ? d.cluster_name : ''),
            cluster_name: existing.cluster_name || d.cluster_name || cm?.cluster_name || '',
            cluster_code: existing.cluster_code || d.cluster_code || cm?.cluster_code || '',
            cluster_color: existing.cluster_color || d.color_code || cm?.color_code || '',
            status: 'available',
            epc_count: mergedCount
          });
        });

        const mapDistrictsData = Array.from(districtMap.values());

        return (
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs space-y-3">
            {/* Breadcrumb & Tab Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-700 pb-3">
              <div className="flex items-center flex-wrap gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFilters((p) => ({ ...p, state_name: 'ALL', cluster_name: 'ALL', district_name: 'ALL' }));
                    setGeoTab('states');
                  }}
                  className={`font-bold px-2 py-1 rounded-lg cursor-pointer ${filters.state_name === 'ALL' ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300' : 'text-slate-500 hover:bg-slate-100'
                    }`}
                >
                  All India ({geoSummary.total_unique_leads.toLocaleString('en-IN')})
                </button>
                {filters.state_name !== 'ALL' && (
                  <>
                    <span className="text-slate-400">/</span>
                    <button
                      type="button"
                      onClick={() => {
                        setFilters((p) => ({ ...p, cluster_name: 'ALL', district_name: 'ALL' }));
                        setGeoTab('clusters');
                      }}
                      className="font-bold px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer"
                    >
                      {filters.state_name}
                    </button>
                  </>
                )}
                {filters.cluster_name !== 'ALL' && (
                  <>
                    <span className="text-slate-400">/</span>
                    <button
                      type="button"
                      onClick={() => {
                        setFilters((p) => ({ ...p, district_name: 'ALL' }));
                        setGeoTab('districts');
                      }}
                      className="font-bold px-2 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                    >
                      {filters.cluster_name}
                    </button>
                  </>
                )}
                {filters.district_name !== 'ALL' && (
                  <>
                    <span className="text-slate-400">/</span>
                    <span className="font-bold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      {filters.district_name}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => openTerritoryDetailsModal({
                    stateName: filters.state_name,
                    clusterName: filters.cluster_name,
                    districtName: filters.district_name,
                    label: [
                      filters.state_name !== 'ALL' ? filters.state_name : null,
                      filters.cluster_name !== 'ALL' ? filters.cluster_name : null,
                      filters.district_name !== 'ALL' ? filters.district_name : null
                    ].filter(Boolean).join(' / ') || 'All India'
                  })}
                  className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-2xs"
                >
                  View All {isEpcMarketingPanel ? 'EPC' : 'Lead'} Details
                </button>
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs">
                  <button
                    type="button"
                    onClick={() => setGeoTab('states')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${geoTab === 'states' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'}`}
                  >
                    States ({geoSummary.states.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoTab('clusters')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${geoTab === 'clusters' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'}`}
                  >
                    Clusters ({visibleClusters.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoTab('districts')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${geoTab === 'districts' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'}`}
                  >
                    Districts ({visibleDistricts.length})
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left: State -> Cluster -> District Drilldown List */}
              <div className="lg:col-span-5 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden max-h-[420px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                    <tr>
                      <th className="px-3 py-2">
                        {geoTab === 'states' ? 'State (Click for Clusters)' : geoTab === 'clusters' ? 'Cluster (Click for Districts)' : 'District (Click to Filter)'}
                      </th>
                      <th className="px-3 py-2 text-right">{isEpcMarketingPanel ? 'EPCs' : 'Leads'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {geoLoading ? (
                      <tr><td colSpan="2" className="px-3 py-8 text-center text-slate-400">Loading territory counts...</td></tr>
                    ) : geoTab === 'states' ? (
                      geoSummary.states.length === 0 ? (
                        <tr><td colSpan="2" className="px-3 py-8 text-center text-slate-400">No state data found</td></tr>
                      ) : geoSummary.states.map((st) => (
                        <tr
                          key={st.name}
                          onClick={() => {
                            setFilters((p) => ({ ...p, state_name: st.name, cluster_name: 'ALL', district_name: 'ALL' }));
                            setGeoTab('clusters');
                          }}
                          className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${filters.state_name === st.name ? 'bg-teal-50 dark:bg-teal-950/30 font-bold' : ''
                            }`}
                        >
                          <td className="px-3 py-2 flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                            <FaMapMarkerAlt className="text-teal-600 shrink-0" /> {st.name}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-teal-700 dark:text-teal-300">
                            <div className="flex items-center justify-end gap-2">
                              <span>{(st.unique_leads || 0).toLocaleString('en-IN')}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTerritoryDetailsModal({ stateName: st.name, label: st.name });
                                }}
                                className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold hover:bg-teal-700 cursor-pointer"
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : geoTab === 'clusters' ? (
                      visibleClusters.length === 0 ? (
                        <tr><td colSpan="2" className="px-3 py-8 text-center text-slate-400">No clusters found for selection</td></tr>
                      ) : visibleClusters.map((cl) => (
                        <tr
                          key={`${cl.state_name}-${cl.name}`}
                          onClick={() => {
                            setFilters((p) => ({
                              ...p,
                              state_name: cl.state_name || p.state_name,
                              cluster_name: cl.name,
                              district_name: 'ALL'
                            }));
                            setGeoTab('districts');
                          }}
                          className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${filters.cluster_name === cl.name ? 'bg-teal-50 dark:bg-teal-950/30 font-bold' : ''
                            }`}
                        >
                          <td className="px-3 py-2">
                            <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                              <FaLayerGroup className="text-indigo-500 shrink-0" /> {cl.name}
                            </div>
                            <div className="text-[10px] text-slate-400">{cl.state_name}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-indigo-600 dark:text-indigo-300">
                            <div className="flex items-center justify-end gap-2">
                              <span>{(cl.unique_leads || 0).toLocaleString('en-IN')}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTerritoryDetailsModal({
                                    stateName: cl.state_name || filters.state_name,
                                    clusterName: cl.name,
                                    label: `${cl.state_name || filters.state_name} / ${cl.name}`
                                  });
                                }}
                                className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      visibleDistricts.length === 0 ? (
                        <tr><td colSpan="2" className="px-3 py-8 text-center text-slate-400">No districts found for selection</td></tr>
                      ) : visibleDistricts.map((dist) => (
                        <tr
                          key={`${dist.state_name}-${dist.name}`}
                          onClick={() => {
                            setFilters((p) => ({
                              ...p,
                              state_name: dist.state_name || p.state_name,
                              cluster_name: dist.cluster_name || p.cluster_name,
                              district_name: dist.name
                            }));
                          }}
                          className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${filters.district_name === dist.name ? 'bg-teal-50 dark:bg-teal-950/30 font-bold' : ''
                            }`}
                        >
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">{dist.name}</div>
                            <div className="text-[10px] text-slate-400">{dist.cluster_name ? `${dist.cluster_name} • ` : ''}{dist.state_name}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-600 dark:text-emerald-300">
                            <div className="flex items-center justify-end gap-2">
                              <span>{(dist.unique_leads || 0).toLocaleString('en-IN')}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTerritoryDetailsModal({
                                    stateName: dist.state_name || filters.state_name,
                                    clusterName: dist.cluster_name || filters.cluster_name,
                                    districtName: dist.name,
                                    label: `${dist.state_name || ''} / ${dist.name}`
                                  });
                                }}
                                className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Right: Interactive India Choropleth Map */}
              <div className="lg:col-span-7 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden h-[420px] bg-slate-50 dark:bg-slate-900">
                <IndiaChoroplethMap
                  districtsData={mapDistrictsData}
                  clustersList={
                    filters.state_name !== 'ALL'
                      ? geoSummary.cluster_masters.filter((c) => String(c.state_name || '').trim().toLowerCase() === filters.state_name.trim().toLowerCase())
                      : geoSummary.cluster_masters
                  }
                  mapViewMode="clusters"
                  selectedState={filters.state_name !== 'ALL' ? filters.state_name : ''}
                  selectedCluster={filters.cluster_name !== 'ALL' ? filters.cluster_name : ''}
                  searchDistrict={filters.district_name !== 'ALL' ? filters.district_name : ''}
                  showTerritoryCounts={true}
                  countLabel={isEpcMarketingPanel ? 'EPCs' : 'Leads'}
                  stateCounts={geoSummary.states}
                  clusterCounts={geoSummary.clusters}
                  activeTerritoryTab={geoTab}
                  onDistrictClick={(distInfo) => {
                    const stName = distInfo?.state_name || '';
                    const dName = distInfo?.district_name || distInfo?.name || '';
                    const clName = distInfo?.cluster_name || '';
                    if (dName) {
                      setFilters((p) => ({
                        ...p,
                        state_name: stName || p.state_name,
                        cluster_name: clName || p.cluster_name,
                        district_name: dName
                      }));
                      setGeoTab('districts');
                    } else if (clName) {
                      setFilters((p) => ({
                        ...p,
                        state_name: stName || p.state_name,
                        cluster_name: clName,
                        district_name: 'ALL'
                      }));
                      setGeoTab('districts');
                    } else if (stName) {
                      setFilters((p) => ({ ...p, state_name: stName, cluster_name: 'ALL', district_name: 'ALL' }));
                      setGeoTab('clusters');
                    }
                  }}
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Territory EPC / Lead Details Modal */}
      {epcDetailsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isEpcMarketingPanel ? 'EPC Details' : 'Lead Details'} — {epcDetailsTitle}
                </h3>
                <p className="text-xs text-slate-500">
                  Showing {epcDetailsRows.length} matching records
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTerritoryDetails}
                  disabled={downloadingDetails || epcDetailsLoading || epcDetailsRows.length === 0}
                  className="px-3 py-1.5 rounded-xl border border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <FaDownload /> {downloadingDetails ? 'Downloading...' : 'Download Excel'}
                </button>
                <button
                  type="button"
                  onClick={handleRunCampaignOnTerritory}
                  disabled={epcDetailsLoading || epcDetailsRows.length === 0}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                >
                  <FaBullhorn /> Run Campaign
                </button>
                <button
                  type="button"
                  onClick={() => setEpcDetailsModalOpen(false)}
                  className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                >
                  <FaTimes />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4">
              {epcDetailsLoading ? (
                <div className="py-12 text-center text-xs text-slate-400">Loading details...</div>
              ) : epcDetailsRows.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">No records found for this territory.</div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                    <tr>
                      <th className="p-2.5 border-b">ID / Source</th>
                      <th className="p-2.5 border-b">Company / Contact</th>
                      <th className="p-2.5 border-b">Email &amp; Phone</th>
                      <th className="p-2.5 border-b">GST / Type</th>
                      <th className="p-2.5 border-b">State / Cluster / District</th>
                      <th className="p-2.5 border-b">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {epcDetailsRows.map((row) => (
                      <tr key={row._id || row.lead_id} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                        <td className="p-2.5 font-mono">
                          <div className="font-bold text-slate-800 dark:text-slate-100">{row.lead_id}</div>
                          <div className="text-[10px] text-teal-600 font-sans font-bold">
                            {isEpcMarketingPanel
                              ? (row.source_label === 'Lead Marketing' ? 'Registered EPC Upload' : (row.source_label || 'Registered EPC'))
                              : (row.source_label || 'Lead Marketing')}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white">{row.company_name}</div>
                          <div className="text-[11px] text-slate-500">{row.contact_person || '—'}</div>
                        </td>
                        <td className="p-2.5">
                          <div>{row.email || '—'}</div>
                          <div className="text-[11px] text-slate-500">{row.mobile_number || '—'}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-mono">{row.gst_number || '—'}</div>
                          <div className="text-[10px] text-slate-500">{row.epc_type || 'Standard'}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold">{row.state_name || '—'}</div>
                          {isEpcMarketingPanel && row.is_multi_state && Array.isArray(row.operating_states) && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {row.operating_states.map((st) => (
                                <span
                                  key={st}
                                  className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold"
                                >
                                  {st}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {[row.cluster_name, row.district_name].filter(Boolean).join(' • ') || '—'}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {row.lead_status || 'Active'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Leads Master Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between text-xs">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            {loading ? 'Loading leads...' : `${pagination.total.toLocaleString('en-IN')} Total Matching Leads`}
          </span>
          <span className="text-slate-400">Page {pagination.page} of {pagination.totalPages}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/50 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-3">
                  <input
                    type="checkbox"
                    checked={leads.length > 0 && selectedIds.length === leads.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? leads.map((l) => l._id) : [])}
                  />
                </th>
                <th className="py-2.5 px-3">Lead ID</th>
                <th className="py-2.5 px-3">Company / Contact</th>
                <th className="py-2.5 px-3">Email &amp; Phone</th>
                <th className="py-2.5 px-3">Segment &amp; Sub-Groups</th>
                <th className="py-2.5 px-3">Geography / Cluster</th>
                <th className="py-2.5 px-3">BDE &amp; Status</th>
                <th className="py-2.5 px-3">Milestones</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {leads.map((lead) => (
                <tr key={lead._id} className={`hover:bg-slate-50 dark:hover:bg-slate-700/40 ${!lead.is_active ? 'opacity-60' : ''}`}>
                  <td className="py-2.5 px-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(lead._id)}
                      onChange={(e) => setSelectedIds((p) => e.target.checked ? [...p, lead._id] : p.filter((x) => x !== lead._id))}
                    />
                  </td>
                  <td className="py-2.5 px-3 font-mono font-bold text-[11px]">{lead.lead_id}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900 dark:text-white">{lead.company_name}</div>
                    <div className="text-[11px] text-slate-500">{lead.contact_person || '—'} {lead.gst_number && `• GST: ${lead.gst_number}`}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <div className="font-mono">{lead.email || '—'}</div>
                    <div className="font-mono text-slate-500">{lead.mobile_number ? `${lead.country_code || '+91'} ${lead.mobile_number}` : '—'}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${SEGMENT_BADGE_COLORS[lead.primary_segment_key] || ''}`}>
                      {SEGMENT_LABELS[lead.primary_segment_key] || lead.primary_segment_key}
                    </span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(lead.subgroup_names || []).map((sg) => (
                        <span key={sg} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[9.5px] font-semibold">
                          {sg}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <div>{[lead.district_name, lead.state_name].filter(Boolean).join(', ') || '—'}</div>
                    <div className="text-[10px] text-slate-500">{lead.country_name} {lead.cluster_name && `• ${lead.cluster_name}`}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">{lead.lead_status}</div>
                    <div className="text-[10px] text-slate-500">{lead.assigned_bde_name || 'Unassigned'}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[10px] space-y-0.5">
                    {lead.milestones?.franchisee_converted?.is_converted && (
                      <div className="text-violet-600 font-bold">✓ Franchise Converted</div>
                    )}
                    {lead.milestones?.epc_registered?.is_registered && (
                      <div className="text-blue-600 font-bold">✓ Registered EPC</div>
                    )}
                    {lead.milestones?.epc_sales_converted?.has_order && (
                      <div className="text-emerald-600 font-bold">
                        ✓ {lead.milestones.epc_sales_converted.total_orders} Order(s)
                      </div>
                    )}
                    {lead.is_unsubscribed && <div className="text-rose-600 font-bold">Suppressed</div>}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openLeadDetail(lead._id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-teal-600 hover:text-white text-[11px] font-bold cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const reason = window.prompt(`Send archive approval request for "${lead.company_name}" to Admin Panel? Enter reason (optional):`, 'Not interested');
                          if (reason === null) return;
                          try {
                            await leadMarketingHttp.post('/leads/bulk-action', {
                              lead_ids: [lead._id],
                              items: [{ id: lead._id, entity_type: lead.entity_type || 'marketing_lead' }],
                              action: 'archive',
                              value: reason || (isEpcMarketingPanel ? 'Archived from EPC Marketing' : 'Archived from Lead Management'),
                              scope: isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing'
                            });
                            setBanner({ type: 'success', text: `Archive request sent to Admin Panel for "${lead.company_name}" (pending approval).` });
                            loadLeads(pagination.page);
                          } catch (err) {
                            setBanner({ type: 'error', text: extractError(err, 'Failed to request archive') });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-600 hover:text-white text-[11px] font-bold cursor-pointer"
                        title="Send archive request for Admin approval"
                      >
                        Archive
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = window.confirm(`Permanently delete "${lead.company_name}" from all databases? This cannot be undone.`);
                          if (!ok) return;
                          try {
                            await leadMarketingHttp.post('/leads/bulk-action', {
                              lead_ids: [lead._id],
                              items: [{ id: lead._id, entity_type: lead.entity_type || 'marketing_lead' }],
                              action: 'delete',
                              scope: isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing'
                            });
                            setBanner({ type: 'success', text: `"${lead.company_name}" permanently deleted.` });
                            loadLeads(pagination.page);
                          } catch (err) {
                            setBanner({ type: 'error', text: extractError(err, 'Failed to delete record') });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-600 hover:text-white text-[11px] font-bold cursor-pointer"
                        title="Permanently delete from all databases"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {leads.length === 0 && !loading && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    No leads matched the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="p-3 border-t border-slate-100 dark:border-slate-700 flex justify-end gap-2 text-xs">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => loadLeads(pagination.page - 1)}
              className="px-3 py-1 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => loadLeads(pagination.page + 1)}
              className="px-3 py-1 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateLead} autoComplete="off" className="bg-white dark:bg-slate-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-700">
              <h3 className="text-base font-black">Add Marketing Lead (Unique Lead ID Auto-Generated)</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="cursor-pointer"><FaTimes /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Company Name *</label>
                <input required value={newLead.company_name} onChange={(e) => setNewLead((p) => ({ ...p, company_name: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              </div>
              <div>
                <label className="font-bold block mb-1">Contact Person</label>
                <input value={newLead.contact_person} onChange={(e) => setNewLead((p) => ({ ...p, contact_person: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              </div>
              <div>
                <label className="font-bold block mb-1">Email ID</label>
                <input type="email" value={newLead.email} onChange={(e) => setNewLead((p) => ({ ...p, email: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              </div>
              <div className="flex gap-2">
                <div className="w-24">
                  <label className="font-bold block mb-1">Code</label>
                  <input value={newLead.country_code} onChange={(e) => setNewLead((p) => ({ ...p, country_code: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                </div>
                <div className="flex-1">
                  <label className="font-bold block mb-1">Mobile Number</label>
                  <input value={newLead.mobile_number} onChange={(e) => setNewLead((p) => ({ ...p, mobile_number: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                </div>
              </div>
              <div>
                <label className="font-bold block mb-1">Primary Segment *</label>
                <select value={newLead.primary_segment_key} onChange={(e) => setNewLead((p) => ({ ...p, primary_segment_key: e.target.value, subgroup_ids: [] }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold">
                  {meta.primary_segments.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Lead Source</label>
                <select value={newLead.lead_source} onChange={(e) => setNewLead((p) => ({ ...p, lead_source: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  {(meta.settings?.lead_sources || []).map((ls) => <option key={ls.key} value={ls.key}>{ls.label}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">EPC Type</label>
                <select value={newLead.epc_type} onChange={(e) => setNewLead((p) => ({ ...p, epc_type: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  <option value="">-- Select EPC Type --</option>
                  {epcTypesCatalog.map((et) => (
                    <option key={et._id || et.id || et.name} value={et.name}>{et.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Country</label>
                <select value={newLead.country_name} onChange={(e) => setNewLead((p) => ({ ...p, country_name: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  {meta.countries.map((c) => <option key={c._id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">State</label>
                <select
                  value={newLead.state_name}
                  onChange={(e) =>
                    setNewLead((p) => ({
                      ...p,
                      state_name: e.target.value,
                      cluster_name: '',
                      district_name: '',
                    }))
                  }
                  className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="">Select State</option>
                  {meta.states.map((s) => <option key={s._id} value={s.name}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Solarkits Cluster</label>
                <select
                  value={newLead.cluster_name}
                  onChange={(e) =>
                    setNewLead((p) => ({
                      ...p,
                      cluster_name: e.target.value,
                      district_name: '',
                    }))
                  }
                  disabled={!newLead.state_name}
                  className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 disabled:opacity-50"
                >
                  <option value="">
                    {!newLead.state_name
                      ? 'Select State first'
                      : newLeadClusters.length > 0
                        ? 'Select Cluster (optional)'
                        : 'No clusters in this state'}
                  </option>
                  {newLeadClusters.map((cl) => (
                    <option key={cl._id} value={cl.cluster_name}>
                      {cl.cluster_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">District</label>
                <select
                  value={newLead.district_name}
                  onChange={(e) => setNewLead((p) => ({ ...p, district_name: e.target.value }))}
                  disabled={!newLead.state_name}
                  className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 disabled:opacity-50"
                >
                  <option value="">
                    {!newLead.state_name ? 'Select State first' : 'Select District'}
                  </option>
                  {newLeadDistricts.map((d) => (
                    <option key={d._id || d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">GST Number</label>
                <input value={newLead.gst_number} onChange={(e) => setNewLead((p) => ({ ...p, gst_number: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 uppercase font-mono" />
              </div>
              <div>
                <label className="font-bold block mb-1">Assigned BDE</label>
                <select value={newLead.assigned_bde_id} onChange={(e) => setNewLead((p) => ({ ...p, assigned_bde_id: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  <option value="">Unassigned</option>
                  {meta.bdes.map((b) => <option key={b._id} value={b._id}>{b.full_name}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1.5">Sub-Groups (Multi-Select Tags)</label>
              <div className="flex flex-wrap gap-1.5">
                {newLeadSubgroups.map((sg) => {
                  const checked = newLead.subgroup_ids.includes(sg._id);
                  return (
                    <button
                      key={sg._id}
                      type="button"
                      onClick={() => setNewLead((p) => ({
                        ...p,
                        subgroup_ids: checked ? p.subgroup_ids.filter((x) => x !== sg._id) : [...p.subgroup_ids, sg._id]
                      }))}
                      className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${checked ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'}`}
                    >
                      {checked && <FaCheck className="inline mr-1 text-[9px]" />}{sg.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1">Remarks</label>
              <textarea rows={2} value={newLead.remarks} onChange={(e) => setNewLead((p) => ({ ...p, remarks: e.target.value }))} className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
              <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={savingLead} className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer">
                {savingLead ? 'Saving...' : 'Create Lead'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Slide-Over Lead 360 Drawer */}
      {(activeDetail || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-800 h-full overflow-y-auto p-6 shadow-2xl space-y-5 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
              <div>
                <span className="font-mono font-bold text-teal-600">{activeDetail?.lead?.lead_id}</span>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">{activeDetail?.lead?.company_name}</h3>
              </div>
              <button type="button" onClick={() => setActiveDetail(null)} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><FaTimes /></button>
            </div>

            {activeDetail?.lead && (
              <>
                <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900/50 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <div><span className="text-slate-400">Contact:</span> <strong>{activeDetail.lead.contact_person || '—'}</strong></div>
                  <div><span className="text-slate-400">Email:</span> <strong>{activeDetail.lead.email || '—'}</strong></div>
                  <div><span className="text-slate-400">Mobile:</span> <strong>{activeDetail.lead.mobile_number || '—'}</strong></div>
                  <div><span className="text-slate-400">GSTIN:</span> <strong>{activeDetail.lead.gst_number || '—'}</strong></div>
                  <div><span className="text-slate-400">Segment:</span> <strong>{SEGMENT_LABELS[activeDetail.lead.primary_segment_key]}</strong></div>
                  <div><span className="text-slate-400">BDE:</span> <strong>{activeDetail.lead.assigned_bde_name || 'Unassigned'}</strong></div>
                  <div className="col-span-2"><span className="text-slate-400">Geography:</span> <strong>{[activeDetail.lead.district_name, activeDetail.lead.state_name, activeDetail.lead.country_name, activeDetail.lead.cluster_name, activeDetail.lead.pincode].filter(Boolean).join(' • ')}</strong></div>
                  {activeDetail.lead.address_line && (
                    <div className="col-span-2"><span className="text-slate-400">Address:</span> <strong>{activeDetail.lead.address_line}</strong></div>
                  )}
                </div>

                {activeDetail.lead.custom_fields && Object.keys(activeDetail.lead.custom_fields).length > 0 && (
                  <div className="bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 space-y-1.5">
                    <div className="font-bold text-indigo-800 dark:text-indigo-300">Dynamic &amp; Custom Fields</div>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(activeDetail.lead.custom_fields).map(([k, v]) => (
                        <div key={k} className="truncate">
                          <span className="text-slate-500">{k.replace(/_/g, ' ')}:</span>{' '}
                          <strong className="text-slate-900 dark:text-white">{String(v || '—')}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Controls */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await leadMarketingHttp.put(`/leads/${activeDetail.lead._id}`, { is_active: !activeDetail.lead.is_active });
                      openLeadDetail(activeDetail.lead._id);
                      loadLeads(pagination.page);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FaPowerOff /> {activeDetail.lead.is_active ? 'Disable Lead' : 'Enable Lead'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await leadMarketingHttp.put(`/leads/${activeDetail.lead._id}`, { is_unsubscribed: !activeDetail.lead.is_unsubscribed });
                      openLeadDetail(activeDetail.lead._id);
                      loadLeads(pagination.page);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FaBan /> {activeDetail.lead.is_unsubscribed ? 'Remove Suppression' : 'Suppress / Unsubscribe'}
                  </button>
                </div>

                {/* Log BDE Activity */}
                <form onSubmit={handleLogActivity} className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div className="font-extrabold flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <FaPhoneAlt className="text-teal-600" /> Log Follow-up Activity
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <select value={activityForm.activity_type} onChange={(e) => setActivityForm((p) => ({ ...p, activity_type: e.target.value }))} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                      <option value="call">Phone Call</option>
                      <option value="meeting">Meeting</option>
                      <option value="proposal_shared">Proposal Shared</option>
                      <option value="quotation_shared">Quotation Shared</option>
                      <option value="note">Internal Note</option>
                    </select>
                    <select value={activityForm.new_status} onChange={(e) => setActivityForm((p) => ({ ...p, new_status: e.target.value }))} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                      {(meta.settings?.lead_statuses || []).map((st) => <option key={st.name} value={st.name}>{st.name}</option>)}
                    </select>
                    <input type="date" value={activityForm.next_followup_at} onChange={(e) => setActivityForm((p) => ({ ...p, next_followup_at: e.target.value }))} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  </div>
                  <div className="flex gap-2">
                    <input value={activityForm.notes} onChange={(e) => setActivityForm((p) => ({ ...p, notes: e.target.value }))} placeholder="Follow-up notes..." className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                    <button type="submit" className="px-4 py-2 rounded-lg bg-teal-600 text-white font-bold cursor-pointer">Save</button>
                  </div>
                </form>

                {/* Merge Duplicate */}
                <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="font-extrabold flex items-center gap-1.5"><FaCodeBranch className="text-amber-600" /> Merge Another Duplicate Lead Into This Record</div>
                  <div className="flex gap-2">
                    <select value={mergeTargetId} onChange={(e) => setMergeTargetId(e.target.value)} className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                      <option value="">Select duplicate lead from current page to merge...</option>
                      {leads.filter((x) => x._id !== activeDetail.lead._id).map((x) => (
                        <option key={x._id} value={x._id}>{x.lead_id} - {x.company_name}</option>
                      ))}
                    </select>
                    <button type="button" onClick={handleMerge} className="px-3 py-2 rounded-lg bg-amber-600 text-white font-bold cursor-pointer">Merge</button>
                  </div>
                  {(activeDetail.lead.merge_history || []).length > 0 && (
                    <div className="text-[11px] text-slate-500">
                      Merged: {activeDetail.lead.merge_history.map((m) => m.merged_from_lead_id).join(', ')}
                    </div>
                  )}
                </div>

                {/* Source History & Campaign Participation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="font-bold">Multi-Sheet Source History ({(activeDetail.lead.source_histories || []).length})</div>
                    {(activeDetail.lead.source_histories || []).map((sh, i) => (
                      <div key={i} className="text-[10.5px] bg-slate-50 dark:bg-slate-900 p-2 rounded">
                        <strong>{sh.source}</strong> • {sh.file_name || 'CRM'} {sh.sheet_name && `(${sh.sheet_name})`}
                      </div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="font-bold flex items-center gap-1"><FaEnvelope className="text-indigo-500" /> Campaign Participation ({(activeDetail.campaign_history || []).length})</div>
                    {(activeDetail.campaign_history || []).map((ch) => (
                      <div key={ch._id} className="text-[10.5px] bg-slate-50 dark:bg-slate-900 p-2 rounded">
                        <strong>{ch.campaign_id?.campaign_name || 'Campaign'}</strong> • {ch.status} • Opens: {ch.open_count || 0} • Clicks: {ch.click_count || 0}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Activity Timeline */}
                <div className="space-y-2">
                  <div className="font-extrabold">Complete Activity History ({(activeDetail.activities || []).length})</div>
                  {(activeDetail.activities || []).map((act) => (
                    <div key={act._id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 flex justify-between">
                      <div>
                        <span className="font-bold uppercase text-[10px] text-teal-600">{act.activity_type}</span> — {act.notes}
                        <div className="text-[10px] text-slate-400">By {act.actor_name}</div>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">{new Date(act.occurred_at).toLocaleString('en-IN')}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* BDE-Style Dynamic Bulk Upload Modal */}
      <LeadMarketingBulkUploadModal
        isOpen={showBulkUploadModal}
        onClose={() => setShowBulkUploadModal(false)}
        meta={meta}
        panelScope={isEpcMarketingPanel ? 'epc_marketing' : 'lead_marketing'}
        defaultSegmentKey={
          isEpcMarketingPanel
            ? 'epc_signup_leads'
            : (filters.primary_segment_key !== 'ALL' ? filters.primary_segment_key : 'franchisee_leads')
        }
        onImportSuccess={(res) => {
          setBanner({
            type: 'success',
            text: res?.message || (isEpcMarketingPanel
              ? 'State-wise Registered EPCs imported successfully.'
              : 'Bulk leads imported into Central Lead Database.'),
          });
          loadLeads(1);
        }}
      />
    </div>
  );
}
