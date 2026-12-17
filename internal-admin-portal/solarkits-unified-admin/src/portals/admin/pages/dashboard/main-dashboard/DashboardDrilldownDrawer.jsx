import React, { useState, useEffect } from 'react';
import {
  FiX,
  FiDownload,
  FiChevronLeft,
  FiChevronRight,
  FiSearch,
  FiFilter,
  FiExternalLink,
  FiArchive,
} from 'react-icons/fi';
import { mainDashboardApi } from '../../../api/mainDashboardApi';
import ArchiveEntityModal from '../../../components/ArchiveEntityModal';

const getArchiveTargetForRecord = (section, r) => {
  if (!r) return null;
  if (section === 'revenue' || section === 'orders') {
    if (!r.epc_id) return null;
    return {
      entityType: 'epc_account',
      entityId: r.epc_id,
      entityName: r.epc_company_name || r.epc_name || r.order_number,
      entityLabel: 'EPC Account',
    };
  }
  if (section === 'epcs') {
    if (r.source_category === 'database_epc') {
      return {
        entityType: 'epc_company',
        entityId: r.company_id || r._id,
        entityName: r.company_name || r.name,
        entityLabel: 'EPC Directory',
      };
    }
    if (r.source_category === 'epc_lead') {
      return {
        entityType: 'epc_lead',
        entityId: r._id,
        entityName: r.company_name || r.name,
        entityLabel: 'EPC Lead',
      };
    }
    if (r.source_category === 'marketing_lead') {
      return {
        entityType: 'marketing_lead',
        entityId: r._id,
        entityName: r.company_name || r.name,
        entityLabel: 'Marketing Lead',
      };
    }
    const id = r.account_id || r._id;
    return id
      ? {
          entityType: 'epc_account',
          entityId: id,
          entityName: r.company_name || r.name,
          entityLabel: 'EPC Account',
        }
      : null;
  }
  if (section === 'quotes' || section === 'demand') {
    if (!r.epc_id) return null;
    return {
      entityType: 'epc_account',
      entityId: r.epc_id,
      entityName: r.customer_name || r.quote_number,
      entityLabel: 'EPC Account',
    };
  }
  if (section === 'enquiries') {
    return r._id
      ? {
          entityType: 'epc_lead',
          entityId: r._id,
          entityName: r.company_name || r.name || r.lead_id,
          entityLabel: 'EPC Lead',
        }
      : null;
  }
  if (section === 'pipeline' || section === 'leads') {
    if (!r._id) return null;
    const isBde = r.lead_type === 'BDE Sales Lead';
    return {
      entityType: isBde ? 'bde_lead' : 'epc_lead',
      entityId: r._id,
      entityName: r.company_name || r.contact_name || r.prospect_name || r.lead_id,
      entityLabel: isBde ? 'Franchisee Lead' : 'EPC Lead',
    };
  }
  return null;
};

export default function DashboardDrilldownDrawer({
  isOpen,
  onClose,
  section = 'enquiries',
  kpiId = null,
  title = 'Detailed Records',
  filters = {},
  activeEpcDays = 30,
  bootstrapData = null,
  onArchived = null,
}) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [visitorState, setVisitorState] = useState('all');
  const [visitorCluster, setVisitorCluster] = useState('all');
  const [visitorDistrict, setVisitorDistrict] = useState('all');
  const [geoMasters, setGeoMasters] = useState({ states: [], districts: [] });
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      if (section === 'website') setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, section]);

  useEffect(() => {
    if (!isOpen || section !== 'website') return;
    if (bootstrapData?.states?.length || bootstrapData?.districts?.length) {
      setGeoMasters({
        states: bootstrapData.states || [],
        districts: bootstrapData.districts || [],
      });
      return;
    }
    mainDashboardApi.getBootstrap()
      .then((res) => {
        if (res?.success && res?.data) {
          setGeoMasters({
            states: res.data.states || [],
            districts: res.data.districts || [],
          });
        }
      })
      .catch(() => { });
  }, [isOpen, section, bootstrapData]);

  // Fetch detailed records when open, section, kpiId, page, or filters change
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setLoading(true);

    mainDashboardApi
      .getDrillDownRecords({
        section,
        kpiId,
        page,
        limit: 15,
        dateRange: filters.dateRange,
        startDate: filters.startDate,
        endDate: filters.endDate,
        state: section === 'website' ? visitorState : filters.state,
        cluster: section === 'website' ? visitorCluster : filters.cluster,
        district: section === 'website' ? visitorDistrict : filters.district,
        website: filters.website,
        search: (section === 'website' || section === 'quotes' || section === 'demand') && debouncedSearch.trim() ? debouncedSearch.trim() : undefined,
        epcStatus: filters.epcStatus,
        activeEpcDays: filters.activeEpcDays || activeEpcDays,
        refresh: refreshKey > 0 ? 'true' : undefined,
      })
      .then((res) => {
        if (!isMounted) return;
        if (res?.success) {
          setRecords(res.records || []);
          setTotalPages(res.totalPages || 1);
          setTotalCount(res.totalCount || 0);
        }
      })
      .catch((err) => {
        console.warn('Drill-down error:', err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, section, kpiId, page, filters.dateRange, filters.startDate, filters.endDate, filters.state, filters.cluster, filters.district, filters.website, filters.epcStatus, filters.activeEpcDays, activeEpcDays, visitorState, visitorCluster, visitorDistrict, debouncedSearch, refreshKey]);

  if (!isOpen) return null;

  const renderArchiveAction = (r) => {
    const target = getArchiveTargetForRecord(section, r);
    if (!target) return <span className="text-[11px] text-text-secondary">—</span>;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setArchiveTarget(target);
        }}
        className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
        title={`Archive ${target.entityLabel} (removes from dashboard metrics)`}
      >
        <FiArchive className="w-3 h-3" />
        <span>Archive</span>
      </button>
    );
  };

  // Filter records locally by search term
  const filteredRecords = records.filter((r) => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (
      (r.lead_id && r.lead_id.toLowerCase().includes(s)) ||
      (r.name && r.name.toLowerCase().includes(s)) ||
      (r.company_name && r.company_name.toLowerCase().includes(s)) ||
      (r.prospect_name && r.prospect_name.toLowerCase().includes(s)) ||
      (r.contact_name && r.contact_name.toLowerCase().includes(s)) ||
      (r.customer_name && r.customer_name.toLowerCase().includes(s)) ||
      (r.mobile_number && r.mobile_number.toLowerCase().includes(s)) ||
      (r.phone && r.phone.toLowerCase().includes(s)) ||
      (r.order_number && r.order_number.toLowerCase().includes(s)) ||
      (r.quote_number && r.quote_number.toLowerCase().includes(s)) ||
      (r.state_name && r.state_name.toLowerCase().includes(s)) ||
      (r.cluster_name && r.cluster_name.toLowerCase().includes(s)) ||
      (r.district_name && r.district_name.toLowerCase().includes(s)) ||
      (r.city_name && r.city_name.toLowerCase().includes(s)) ||
      (r.last_search_query && r.last_search_query.toLowerCase().includes(s)) ||
      (r.site_domain && r.site_domain.toLowerCase().includes(s)) ||
      (r.landing_url && r.landing_url.toLowerCase().includes(s)) ||
      (r.traffic_source_label && r.traffic_source_label.toLowerCase().includes(s)) ||
      (r.utm_source && r.utm_source.toLowerCase().includes(s)) ||
      (r.utm_campaign && r.utm_campaign.toLowerCase().includes(s)) ||
      (r.gstin && r.gstin.toLowerCase().includes(s)) ||
      (r.epc_company_name && r.epc_company_name.toLowerCase().includes(s)) ||
      (r.epc_name && r.epc_name.toLowerCase().includes(s)) ||
      (r._id && String(r._id).toLowerCase().includes(s))
    );
  });

  // Export to CSV
  const handleExportCsv = () => {
    if (records.length === 0) return;
    const headers = Object.keys(records[0]).filter(k => typeof records[0][k] !== 'object');
    const csvContent = [
      headers.join(','),
      ...records.map(row => headers.map(h => `"${String(row[h] || '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${section}_report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <>
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-xs flex justify-end animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl bg-white dark:bg-card-dark h-full shadow-2xl flex flex-col justify-between border-l border-border dark:border-border-dark animate-in slide-in-from-right duration-300">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-border/70 dark:border-border-dark flex items-center justify-between bg-bg-light/40 dark:bg-bg-dark/40">
          <div>
            <h2 className="text-lg font-bold text-text-primary dark:text-text-primary-dark">{title}</h2>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
              Total {totalCount.toLocaleString()} matching records in selected date & location filters
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 transition-colors"
            >
              <FiDownload className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-text-secondary hover:bg-bg-light dark:hover:bg-bg-dark transition-colors"
            >
              <FiX className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter and Search Bar inside Drawer */}
        <div className="px-6 py-3 border-b border-border/50 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <FiSearch className="absolute left-3 top-2.5 w-4 h-4 text-text-secondary" />
            <input
              type="text"
              placeholder="Search by ID, name, company or location..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border/80 dark:border-border-dark bg-bg-light/60 dark:bg-bg-dark focus:outline-hidden focus:ring-1 focus:ring-primary"
            />
          </div>
          {section === 'website' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={visitorState}
                onChange={(e) => {
                  setVisitorState(e.target.value);
                  setVisitorCluster('all');
                  setVisitorDistrict('all');
                  setPage(1);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-border/80 dark:border-border-dark bg-bg-light/60 dark:bg-bg-dark font-medium"
              >
                <option value="all">All States</option>
                {geoMasters.states.map((st) => (
                  <option key={st.id || st.name} value={st.name}>{st.name}</option>
                ))}
              </select>
              <select
                value={visitorCluster}
                onChange={(e) => {
                  setVisitorCluster(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-border/80 dark:border-border-dark bg-bg-light/60 dark:bg-bg-dark font-medium"
              >
                <option value="all">All Clusters</option>
                {Array.from(
                  new Set(
                    geoMasters.districts
                      .filter((d) => {
                        const dState = d.stateName || d.state_name || '';
                        return visitorState === 'all' || dState.toLowerCase() === visitorState.toLowerCase();
                      })
                      .map((d) => d.clusterName || d.cluster_name)
                      .filter(Boolean)
                  )
                ).sort().map((cl) => (
                  <option key={cl} value={cl}>{cl}</option>
                ))}
              </select>
              <select
                value={visitorDistrict}
                onChange={(e) => {
                  setVisitorDistrict(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-border/80 dark:border-border-dark bg-bg-light/60 dark:bg-bg-dark font-medium"
              >
                <option value="all">All Districts</option>
                {geoMasters.districts
                  .filter((d) => {
                    const dState = d.stateName || d.state_name || '';
                    return visitorState === 'all' || dState.toLowerCase() === visitorState.toLowerCase();
                  })
                  .filter((d) => {
                    const dCluster = d.clusterName || d.cluster_name || '';
                    return visitorCluster === 'all' || dCluster.toLowerCase() === visitorCluster.toLowerCase();
                  })
                  .map((d) => (
                    <option key={d.id || d.name} value={d.name}>{d.name}</option>
                  ))}
              </select>
            </div>
          )}
          <div className="text-xs text-text-secondary">
            Page {page} of {totalPages}
          </div>
        </div>

        {/* Table Content Area */}
        <div className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="h-64 flex flex-col items-center justify-center gap-2 text-text-secondary">
              <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
              <span className="text-xs font-semibold">Loading detailed records...</span>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-text-secondary text-xs">
              No matching records found for this view.
            </div>
          ) : (
            <div className="border border-border/80 dark:border-border-dark rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-bg-light/70 dark:bg-bg-dark/70 text-text-secondary border-b border-border/60">
                  {section === 'website' && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">Website</th>
                      <th className="py-2.5 px-3 font-semibold">Visitor / Session</th>
                      <th className="py-2.5 px-3 font-semibold">Location (State / Cluster / District)</th>
                      <th className="py-2.5 px-3 font-semibold">Traffic Source</th>
                      <th className="py-2.5 px-3 font-semibold">Landing Page</th>
                      <th className="py-2.5 px-3 font-semibold">Engagement</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Form Submitted</th>
                    </tr>
                  )}
                  {section === 'enquiries' && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Enquiry ID</th>
                      <th className="py-2.5 px-3 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">Customer / Company</th>
                      <th className="py-2.5 px-3 font-semibold">Source</th>
                      <th className="py-2.5 px-3 font-semibold">State & District</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  )}
                  {section === 'epcs' && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">EPC ID</th>
                      <th className="py-2.5 px-3 font-semibold">Company / Lead Name</th>
                      <th className="py-2.5 px-3 font-semibold">GSTIN</th>
                      <th className="py-2.5 px-3 font-semibold">State</th>
                      <th className="py-2.5 px-3 font-semibold">GST Verification</th>
                      <th className="py-2.5 px-3 font-semibold">Orders / Active ({activeEpcDays}d)</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  )}
                  {(section === 'revenue' || section === 'orders') && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Order Number</th>
                      <th className="py-2.5 px-3 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">State / Location</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Order Value</th>
                      <th className="py-2.5 px-3 font-semibold">Order Status</th>
                      <th className="py-2.5 px-3 font-semibold">Payment Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  )}
                  {(section === 'quotes' || section === 'demand') && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Quote Number</th>
                      <th className="py-2.5 px-3 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">Customer / EPC</th>
                      <th className="py-2.5 px-3 font-semibold">Location</th>
                      <th className="py-2.5 px-3 font-semibold">Capacity</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Quantity</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Total Amount</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  )}
                  {(section === 'pipeline' || section === 'leads') && (
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Lead ID</th>
                      <th className="py-2.5 px-3 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">Type</th>
                      <th className="py-2.5 px-3 font-semibold">Prospect / Company</th>
                      <th className="py-2.5 px-3 font-semibold">Contact</th>
                      <th className="py-2.5 px-3 font-semibold">State & District</th>
                      <th className="py-2.5 px-3 font-semibold">Source</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  )}
                </thead>
                <tbody className="divide-y divide-border/40">
                  {filteredRecords.map((r, i) => (
                    <tr key={r._id || i} className="hover:bg-primary/5 transition-colors">
                      {section === 'website' && (
                        <>
                          <td className="py-2.5 px-3 whitespace-nowrap">{new Date(r.created_at || Date.now()).toLocaleDateString()}</td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                              {r.site_domain || 'solarkits.in'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            <div>{(r.visitor_session_id || 'Direct').slice(0, 14)}</div>
                            <span className="text-[10px] text-text-secondary font-sans">
                              {r.is_returning ? 'Returning' : 'New'} • {r.device_type || 'desktop'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">
                            {r.city_name || r.district_name || r.state_name || r.cluster_name ? (
                              <div className="space-y-0.5">
                                <div className="font-semibold text-text-primary dark:text-text-primary-dark">
                                  {Array.from(
                                    new Set(
                                      [r.city_name, r.district_name, r.state_name]
                                        .filter(Boolean)
                                        .map((v) => String(v).trim())
                                    )
                                  ).join(', ')}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                  {r.city_name && (
                                    <span className="text-text-secondary">City: {r.city_name}</span>
                                  )}
                                  {r.district_name && (
                                    <span className="text-text-secondary">Dist: {r.district_name}</span>
                                  )}
                                  {r.state_name && (
                                    <span className="text-text-secondary">State: {r.state_name}</span>
                                  )}
                                  {r.cluster_name && (
                                    <span className="text-primary font-semibold">Cluster: {r.cluster_name}</span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-text-muted">Local / Private IP</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-medium">
                            <div>{r.traffic_source_label || r.utm_source || r.referrer || 'Direct'}</div>
                            {r.last_search_query && (
                              <div className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-0.5 truncate max-w-[160px]" title={r.last_search_query}>
                                Search: "{r.last_search_query}"
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">{r.landing_url || '/'}</td>
                          <td className="py-2.5 px-3 text-text-secondary whitespace-nowrap">
                            {r.page_views || 1} pg • {Math.floor((r.duration_seconds || 0) / 60)}m {(r.duration_seconds || 0) % 60}s
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {r.has_form_submitted ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">Yes</span>
                            ) : (
                              <span className="text-text-secondary">No</span>
                            )}
                          </td>
                        </>
                      )}
                      {section === 'enquiries' && (
                        <>
                          <td className="py-2.5 px-3 font-bold text-primary">{r.lead_id}</td>
                          <td className="py-2.5 px-3 text-text-secondary">{new Date(r.created_at || Date.now()).toLocaleDateString()}</td>
                          <td className="py-2.5 px-3 font-semibold">{r.company_name || r.name || 'Contractor'}</td>
                          <td className="py-2.5 px-3">{r.lead_source || 'website'}</td>
                          <td className="py-2.5 px-3 text-text-secondary">{r.state_name || 'N/A'}, {r.district_name || ''}</td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
                              {r.lead_status || 'New'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">{renderArchiveAction(r)}</td>
                        </>
                      )}
                      {section === 'epcs' && (
                        <>
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{String(r._id || '').slice(-6).toUpperCase()}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-text-primary dark:text-text-primary-dark">{r.company_name || r.name || 'Contractor'}</div>
                            {r.source_label && <div className="text-[10px] text-text-secondary">{r.source_label}</div>}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{r.gstin || 'Pending'}</td>
                          <td className="py-2.5 px-3 text-text-secondary">{r.state_name || 'All India'}</td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-col gap-0.5">
                              {r.is_verified ? (
                                <span className="inline-block w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                                  {r.verification_label || 'Verified by Admin'}
                                </span>
                              ) : r.is_verification_pending ? (
                                <span className="inline-block w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  {r.verification_label || 'GST Onboarding Pending'}
                                </span>
                              ) : (
                                <span className="inline-block w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                                  {r.verification_label || 'Pending Verification'}
                                </span>
                              )}
                              {r.last_store_login_at && (
                                <span className="text-[10px] text-text-secondary">
                                  Store Login: {new Date(r.last_store_login_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-medium">
                            <div className="flex flex-col gap-0.5">
                              <span className={`inline-block w-fit px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.is_behavior_active
                                  ? 'bg-primary/10 text-primary'
                                  : r.is_buyer
                                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                                  : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                              }`}>
                                {r.is_behavior_active
                                  ? `Active (${r.recent_orders || 1} in ${r.active_epc_days || activeEpcDays}d)`
                                  : r.is_buyer
                                  ? `Buyer (${r.lifetime_orders || 1} total)`
                                  : 'No Orders'}
                              </span>
                              {r.last_order_at && (
                                <span className="text-[10px] text-text-secondary">
                                  Last: {new Date(r.last_order_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">{renderArchiveAction(r)}</td>
                        </>
                      )}
                      {(section === 'revenue' || section === 'orders') && (
                        <>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-primary">{r.order_number}</div>
                            {(r.epc_company_name || r.epc_name) && (
                              <div className="text-[10px] text-text-secondary">
                                {r.epc_company_name || r.epc_name}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">{new Date(r.created_at || Date.now()).toLocaleDateString()}</td>
                          <td className="py-2.5 px-3">{r.delivery_address?.state_name || 'Regional'}</td>
                          <td className="py-2.5 px-3 text-right font-black text-emerald-600">
                            ₹{Math.round((r.grand_total_paise || 0) / 100).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary">
                              {r.order_status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">{r.payment_status || 'pending'}</td>
                          <td className="py-2.5 px-3 text-right">{renderArchiveAction(r)}</td>
                        </>
                      )}
                      {(section === 'quotes' || section === 'demand') && (
                        <>
                          <td className="py-2.5 px-3 font-bold text-primary font-mono">{r.quote_number || 'N/A'}</td>
                          <td className="py-2.5 px-3 text-text-secondary whitespace-nowrap">{new Date(r.created_at || Date.now()).toLocaleDateString()}</td>
                          <td className="py-2.5 px-3 font-semibold text-text-primary dark:text-text-primary-dark">
                            {r.customer_name || r.epc_snapshot?.company_name || r.epc_snapshot?.contact_person || 'EPC Contractor'}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">
                            {r.location || r.territory?.state_name || r.epc_snapshot?.state_name || 'N/A'}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">{r.capacity_display || (r.kit_capacity_kw ? `${r.kit_capacity_kw} kW` : (r.total_kw ? `${r.total_kw} kW` : 'N/A'))}</td>
                          <td className="py-2.5 px-3 text-right font-bold">{r.quantity || 1}</td>
                          <td className="py-2.5 px-3 text-right font-black text-emerald-600">
                            ₹{(r.total_amount || Math.round((r.total_amount_paise || 0) / 100)).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 capitalize">
                              {r.status || 'generated'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">{renderArchiveAction(r)}</td>
                        </>
                      )}
                      {(section === 'pipeline' || section === 'leads') && (
                        <>
                          <td className="py-2.5 px-3 font-bold text-primary font-mono">{r.lead_id}</td>
                          <td className="py-2.5 px-3 text-text-secondary whitespace-nowrap">{new Date(r.created_at || Date.now()).toLocaleDateString()}</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.lead_type === 'BDE Sales Lead'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                              : 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400'
                              }`}>
                              {r.lead_type || 'Sales Lead'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-text-primary dark:text-text-primary-dark">
                            {r.company_name || r.contact_name || r.prospect_name || r.name || 'Prospect'}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary font-mono text-[11px]">
                            {r.mobile_number || r.phone || 'N/A'}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary">
                            {[r.state_name, r.district_name].filter(Boolean).join(', ') || 'N/A'}
                          </td>
                          <td className="py-2.5 px-3 text-text-secondary capitalize">
                            {(r.lead_source || 'direct').replace(/_/g, ' ')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-400 capitalize">
                              {r.status_label || r.lead_status || 'New'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">{renderArchiveAction(r)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Drawer Footer with Pagination */}
        <div className="px-6 py-3.5 border-t border-border/70 dark:border-border-dark flex items-center justify-between bg-bg-light/40 dark:bg-bg-dark/40 text-xs">
          <div className="text-text-secondary">
            Showing records {(page - 1) * 15 + 1} to {Math.min(page * 15, totalCount)} of {totalCount}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-border/70 hover:bg-bg-light disabled:opacity-40 transition-colors"
            >
              <FiChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 font-bold text-text-primary dark:text-text-primary-dark">{page} / {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-border/70 hover:bg-bg-light disabled:opacity-40 transition-colors"
            >
              <FiChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <ArchiveEntityModal
      open={!!archiveTarget}
      onClose={() => setArchiveTarget(null)}
      entityType={archiveTarget?.entityType}
      entityId={archiveTarget?.entityId}
      entityName={archiveTarget?.entityName}
      entityLabel={archiveTarget?.entityLabel || 'EPC Account'}
      onArchived={() => {
        setRefreshKey((k) => k + 1);
        onArchived?.();
      }}
    />
    </>
  );
}
