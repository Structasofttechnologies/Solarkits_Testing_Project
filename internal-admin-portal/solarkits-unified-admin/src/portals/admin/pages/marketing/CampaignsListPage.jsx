import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL } from './services/marketingDataService';
import {
  FaBullhorn, FaPlus, FaTrash, FaCopy,
  FaEnvelope, FaWhatsapp, FaFilter, FaSearch, FaCheckCircle,
  FaClock, FaBan, FaListAlt, FaTimes, FaExclamationTriangle, FaMousePointer,
  FaTrophy, FaCoins, FaRedo, FaDownload
} from 'react-icons/fa';
import { marketingHttp, buildShortTrackingUrl, extractApiError } from './services/marketingApi';
import CampaignLifecycleButtons from './CampaignLifecycleButtons';
import CampaignFullDetailModal from './components/CampaignFullDetailModal';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';

export default function CampaignsListPage({ panelMode = 'epc_marketing' }) {
  const isLeadMode = panelMode === 'lead_marketing';
  const panelPrefix = isLeadMode
    ? '/lead-marketing-panel'
    : window.location.pathname.startsWith('/admin-panel')
      ? '/admin-panel/marketing'
      : '/marketing-panel';
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [campaigns, setCampaigns] = useState([]);
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterObjective, setFilterObjective] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [banner, setBanner] = useState(null);
  const [actingId, setActingId] = useState(null);
  const [logsModal, setLogsModal] = useState(null);
  const [logsModalTab, setLogsModalTab] = useState('delivery'); // 'delivery' | 'cta'
  const [logsLoading, setLogsLoading] = useState(false);
  const [requestingCreditsId, setRequestingCreditsId] = useState(null);
  const [exportingCsvId, setExportingCsvId] = useState(null);

  const handleExportClickedCsv = async (campaign) => {
    setExportingCsvId(campaign._id);
    try {
      const res = await marketingHttp.get(`/campaigns/${campaign._id}/clicked-csv`, {
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeCode = String(campaign.campaign_code || campaign._id).replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `${safeCode}_clicked_leads.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: `Clicked / action-performed leads CSV downloaded for "${campaign.campaign_name}".` });
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to export clicked leads CSV') });
    } finally {
      setExportingCsvId(null);
    }
  };

  const isGoalAchieved = (c) => {
    const s = c?.stats || {};
    const conv = Number(s.conversions || 0);
    const leads = Number(s.qualified_leads || s.form_submissions || 0);
    const rev = Number(s.revenue_generated || 0);
    const visits = Number(s.website_visits || 0);
    const sent = Number(s.messages_sent || 0);
    const clicks = Number(s.link_clicks || 0);

    if (Number(c?.target_conversions || 0) > 0) return conv >= Number(c.target_conversions);
    if (Number(c?.target_leads || 0) > 0) return leads >= Number(c.target_leads);
    if (Number(c?.target_revenue || 0) > 0) return rev >= Number(c.target_revenue);
    if (Number(c?.target_website_visits || 0) > 0) return visits >= Number(c.target_website_visits);
    if (Number(c?.target_messages || 0) > 0) return sent >= Number(c.target_messages);

    return conv > 0 || leads > 0 || (c?.status === 'completed' && sent > 0 && clicks > 0);
  };

  const kpiSummary = useMemo(() => {
    const runningCount = campaigns.filter((c) => c.status === 'running').length;
    const pausedCount = campaigns.filter((c) => c.status === 'paused').length;
    const rerunCount = campaigns.filter((c) => Number(c.run_count || 0) > 1).length;
    const goalAchievedCount = campaigns.filter((c) => isGoalAchieved(c)).length;
    const totalEmailsUsed = campaigns.reduce((sum, c) => sum + Number(c.stats?.messages_sent || 0), 0);
    const mostClicked = campaigns.reduce((best, c) => {
      const clicks = Number(c.stats?.link_clicks || 0);
      if (!best || clicks > best.clicks) {
        return { name: c.campaign_name, clicks };
      }
      return best;
    }, null);

    return {
      runningCount,
      pausedCount,
      rerunCount,
      goalAchievedCount,
      totalEmailsUsed,
      mostClicked: mostClicked && mostClicked.clicks > 0 ? mostClicked : null
    };
  }, [campaigns]);

  const handleRequestCredits = async (c) => {
    setRequestingCreditsId(c._id);
    setBanner(null);
    try {
      const res = await marketingHttp.post(`/campaigns/${c._id}/request-credits`);
      if (res.data?.success) {
        setBanner({ type: 'success', text: res.data.message || `Credit request sent to Admin for "${c.campaign_name}".` });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to send credit request to Admin') });
    } finally {
      setRequestingCreditsId(null);
    }
  };

  const fetchCampaigns = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await marketingHttp.get(isLeadMode ? '/campaigns?panel=lead_marketing' : '/campaigns');
      if (res.data?.success) {
        const list = res.data.data || [];
        setCampaigns(isLeadMode ? list : list.filter((c) => c.panel !== 'lead_marketing'));
      }
    } catch (err) {
      if (!silent) setBanner({ type: 'error', text: extractApiError(err, 'Failed to fetch campaigns') });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  useSmartAutoRefresh(['campaigns'], () => fetchCampaigns({ silent: true }), 10000);

  const hasRunning = campaigns.some((c) => c.status === 'running');
  useEffect(() => {
    if (!hasRunning) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) fetchCampaigns({ silent: true });
    }, 5000);
    return () => clearInterval(timer);
  }, [hasRunning]);

  const handleLifecycleAction = async (id, action) => {
    if (action === 'edit') {
      navigate(`${panelPrefix}/create-campaign?edit=${id}`);
      return;
    }
    if (action === 'rerun' && !window.confirm('Rerun this campaign to all eligible recipients now?')) return;
    if (action === 'delete' && !window.confirm('Delete this campaign?')) return;
    setActingId(id);
    setBanner(null);
    try {
      let res;
      if (action === 'launch') res = await marketingHttp.post(`/campaigns/${id}/launch`);
      else if (action === 'resume') res = await marketingHttp.post(`/campaigns/${id}/resume`);
      else if (action === 'pause') res = await marketingHttp.post(`/campaigns/${id}/pause`);
      else if (action === 'cancel') res = await marketingHttp.post(`/campaigns/${id}/cancel`);
      else if (action === 'draft') {
        res = await marketingHttp.post(`/campaigns/${id}/draft`);
        navigate(`${panelPrefix}/create-campaign?edit=${id}`);
        return;
      } else if (action === 'rerun') res = await marketingHttp.post(`/campaigns/${id}/rerun`);
      else if (action === 'delete') res = await marketingHttp.delete(`/campaigns/${id}`);
      setBanner({ type: 'success', text: res?.data?.message || `Campaign ${action} executed.` });
      await fetchCampaigns();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, `Failed to ${action} campaign`) });
    } finally {
      setActingId(null);
    }
  };

  const openLogsDrawer = async (campaign, initialTab = 'delivery') => {
    setLogsLoading(true);
    setLogsModalTab(initialTab);
    setLogsModal({ campaign, recipients: [], deliveryLogs: [], ctaAnalytics: null });
    try {
      const res = await marketingHttp.get(`/campaigns/${campaign._id}/logs`);
      if (res.data?.success) {
        setLogsModal(res.data.data);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to load campaign delivery logs') });
      setLogsModal(null);
    } finally {
      setLogsLoading(false);
    }
  };

  const handleCopyLink = (code) => {
    const url = buildShortTrackingUrl(code);
    navigator.clipboard.writeText(url);
    setCopiedId(code);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const filtered = campaigns.filter((c) => {
    if (filterType !== 'all' && c.campaign_type !== filterType) return false;
    if (filterStatus !== 'all' && c.status !== filterStatus) return false;
    if (filterObjective !== 'all' && c.campaign_objective !== filterObjective) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        (c.campaign_name || '').toLowerCase().includes(q) ||
        (c.campaign_code || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const getStatusBadge = (status) => {
    switch (status) {
      case 'running':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center gap-1 w-max"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Running</span>;
      case 'scheduled':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20 flex items-center gap-1 w-max"><FaClock className="w-2.5 h-2.5" /> Scheduled</span>;
      case 'completed':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20 flex items-center gap-1 w-max"><FaCheckCircle className="w-2.5 h-2.5" /> Completed</span>;
      case 'paused':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 border border-amber-500/20 w-max">Paused</span>;
      case 'cancelled':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-600 border border-rose-500/20 w-max">Cancelled</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300 w-max capitalize">{status}</span>;
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Campaign Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create, launch, pause, cancel, and inspect live delivery logs for every campaign in MongoDB.
          </p>
        </div>

        <button
          onClick={() => navigate(`${panelPrefix}/create-campaign`)}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-sm font-bold shadow-md shadow-indigo-500/20 cursor-pointer flex items-center gap-2 w-max"
        >
          <FaPlus />
          <span>New Campaign</span>
        </button>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-sm font-semibold flex items-center gap-2 ${banner.type === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 text-rose-800'
            : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 text-emerald-800'
            }`}
        >
          {banner.type === 'error' ? <FaExclamationTriangle className="shrink-0" /> : <FaCheckCircle className="shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Top Live KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaBullhorn className="text-emerald-500" /> Running
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {kpiSummary.runningCount}
          </div>
          <div className="text-[11px] text-slate-400">of {campaigns.length} total campaigns</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaMousePointer className="text-indigo-500" /> Most Clicked
          </div>
          <div className="text-sm font-black text-indigo-600 dark:text-indigo-400 mt-1 truncate" title={kpiSummary.mostClicked?.name || ''}>
            {kpiSummary.mostClicked ? kpiSummary.mostClicked.name : '—'}
          </div>
          <div className="text-[11px] text-slate-400">
            {kpiSummary.mostClicked ? `${kpiSummary.mostClicked.clicks.toLocaleString()} clicks` : 'No clicks yet'}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaClock className="text-amber-500" /> Paused
          </div>
          <div className="text-2xl font-black text-amber-600 mt-1">{kpiSummary.pausedCount}</div>
          <div className="text-[11px] text-slate-400">Temporarily paused</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaRedo className="text-blue-500" /> Rerun Campaigns
          </div>
          <div className="text-2xl font-black text-blue-600 mt-1">{kpiSummary.rerunCount}</div>
          <div className="text-[11px] text-slate-400">Ran more than once</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaTrophy className="text-emerald-600" /> Goal Achieved
          </div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{kpiSummary.goalAchievedCount}</div>
          <div className="text-[11px] text-slate-400">MIS targets achieved</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <FaEnvelope className="text-violet-500" /> Emails Used
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {kpiSummary.totalEmailsUsed.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-400">Total messages sent</div>
        </div>
      </div>

      {/* Live Status Summary Filter Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        {[
          { id: 'all', label: `All Campaigns (${campaigns.length})` },
          { id: 'running', label: `Running (${campaigns.filter((c) => c.status === 'running').length})` },
          { id: 'scheduled', label: `Scheduled (${campaigns.filter((c) => c.status === 'scheduled').length})` },
          { id: 'paused', label: `Paused (${campaigns.filter((c) => c.status === 'paused').length})` },
          { id: 'draft', label: `Draft (${campaigns.filter((c) => c.status === 'draft').length})` },
          { id: 'completed', label: `Completed (${campaigns.filter((c) => c.status === 'completed').length})` },
          { id: 'cancelled', label: `Stopped / Cancelled (${campaigns.filter((c) => c.status === 'cancelled').length})` }
        ].map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => setFilterStatus(st.id)}
            className={`px-3 py-1.5 rounded-full border cursor-pointer transition ${filterStatus === st.id
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
          >
            {st.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <FaSearch className="text-slate-400" />
          <input
            type="text"
            placeholder="Search campaign name or code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent border-none outline-hidden text-sm placeholder:text-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <FaFilter className="w-3 h-3" />
            <span>Filters:</span>
          </div>
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 cursor-pointer">
            <option value="all">All Channels</option>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="both">Both</option>
          </select>

          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 cursor-pointer">
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="running">Running</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select value={filterObjective} onChange={(e) => setFilterObjective(e.target.value)} className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 cursor-pointer">
            <option value="all">All Objectives</option>
            <option value="lead_generation">Lead Generation</option>
            <option value="sales">Sales & Orders</option>
            <option value="seasonal_coupon">Seasonal Coupon Offer</option>
            <option value="add_to_cart">Add to Cart Push</option>
            <option value="epc_onboarding">EPC Onboarding</option>
            <option value="epc_activation">EPC Activation</option>
            <option value="product_promotion">Product Promotion</option>
            <option value="govt_tender_promotion">Govt Tender Promotion</option>
            <option value="store_visits">Store Visits</option>
          </select>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading campaigns from MongoDB...</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <div className="text-sm font-bold text-slate-600 dark:text-slate-300">No campaigns matched</div>
            <button onClick={() => navigate(`${panelPrefix}/create-campaign`)} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">
              + Create First Campaign
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs md:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase font-bold text-[11px] tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Campaign Name & ID</th>
                  <th className="py-3.5 px-4">Channel</th>
                  <th className="py-3.5 px-4">Audience / Sent / Failed</th>
                  <th className="py-3.5 px-4">Schedule</th>
                  <th className="py-3.5 px-4">Emails Used</th>
                  <th className="py-3.5 px-4">Owner</th>
                  <th className="py-3.5 px-4">Status &amp; Goal</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                {filtered.map((c) => (
                  <tr key={c._id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30 transition-colors">
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => openLogsDrawer(c, 'journey')}
                        className="text-left group cursor-pointer"
                        title="Click to view full campaign details, user clicks & purchases"
                      >
                        <div className="font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 group-hover:underline">
                          {c.campaign_name}
                        </div>
                        <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{c.campaign_code}</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-sans font-bold text-[10px]">
                            Ran {c.run_count || 0}×
                          </span>
                        </div>
                      </button>
                      {c.last_error && (
                        <div className="text-[11px] text-rose-600 font-semibold mt-1 line-clamp-1" title={c.last_error}>
                          Error: {c.last_error}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {c.campaign_type === 'email' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-600 font-semibold text-xs">
                          <FaEnvelope className="w-3 h-3" /> Email
                        </span>
                      )}
                      {c.campaign_type === 'whatsapp' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-600 font-semibold text-xs">
                          <FaWhatsapp className="w-3 h-3" /> WhatsApp
                        </span>
                      )}
                      {c.campaign_type === 'both' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-600 font-semibold text-xs">
                          <FaBullhorn className="w-3 h-3" /> Both
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-bold text-slate-800 dark:text-slate-200">{c.total_recipients || 0} targeted</div>
                      <div className="text-[11px] space-x-2">
                        <span className="text-emerald-600">{c.stats?.messages_sent || 0} sent</span>
                        <span className="text-rose-600">{c.stats?.failed || 0} failed</span>
                        <span className="text-indigo-600 font-bold">{c.stats?.link_clicks || 0} clicks</span>
                      </div>
                      {Array.isArray(c.top_ctas) && c.top_ctas.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {c.top_ctas.slice(0, 2).map((cta, cIdx) => (
                            <span
                              key={`${cta.cta_label}_${cIdx}`}
                              className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"
                            >
                              {cta.cta_label}: {cta.clicks}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <div>{c.start_date ? new Date(c.start_date).toLocaleDateString('en-IN') : 'Immediate'}</div>
                      <div className="text-slate-400 text-[10px]">to {c.end_date ? new Date(c.end_date).toLocaleDateString('en-IN') : 'No End'}</div>
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-bold text-slate-800 dark:text-slate-200">
                        {Number(c.stats?.messages_sent || 0).toLocaleString('en-IN')} used
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {Number(c.stats?.delivered || 0).toLocaleString('en-IN')} delivered
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {c.assigned_manager?.name || 'Admin'}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-1 items-start">
                        {getStatusBadge(c.status)}
                        {isGoalAchieved(c) ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 w-max">
                            ✓ Goal Achieved
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 w-max">
                            Not Achieved
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <CampaignLifecycleButtons
                          campaignId={c._id}
                          status={c.status}
                          disabled={actingId === c._id}
                          onAction={handleLifecycleAction}
                        />
                        {(isGoalAchieved(c) || Number(c.stats?.link_clicks || 0) > 0 || Number(c.stats?.conversions || 0) > 0) && (
                          <button
                            type="button"
                            disabled={requestingCreditsId === c._id}
                            onClick={() => handleRequestCredits(c)}
                            title="Notify Admin to allocate priority credits for this high-performing campaign"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <FaCoins className="w-2.5 h-2.5 shrink-0" />
                            <span>{requestingCreditsId === c._id ? 'Sending...' : 'Request Credits'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openLogsDrawer(c, 'cta')}
                          title="Inspect Per-CTA & User Click Analytics"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <FaMousePointer className="w-2.5 h-2.5 shrink-0" />
                          <span>CTA Clicks ({c.stats?.link_clicks || 0})</span>
                        </button>
                        <button
                          type="button"
                          disabled={exportingCsvId === c._id}
                          onClick={() => handleExportClickedCsv(c)}
                          title="Download CSV of recipients who clicked or performed an action"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <FaDownload className="w-2.5 h-2.5 shrink-0" />
                          <span>{exportingCsvId === c._id ? 'Exporting...' : 'Clicked CSV'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openLogsDrawer(c, 'delivery')}
                          title="View Delivery & Error Logs"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <FaListAlt className="w-2.5 h-2.5 shrink-0" />
                          <span>Logs</span>
                        </button>
                        {c.tracking_short_code && (
                          <button
                            type="button"
                            onClick={() => handleCopyLink(c.tracking_short_code)}
                            title="Copy Tracking Link"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600 text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            {copiedId === c.tracking_short_code ? (
                              <span className="text-emerald-600 dark:text-emerald-300">✓ Copied</span>
                            ) : (
                              <>
                                <FaCopy className="w-2.5 h-2.5 shrink-0" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>
                        )}
                        {c.status !== 'running' && (
                          <button
                            type="button"
                            disabled={actingId === c._id}
                            onClick={() => handleLifecycleAction(c._id, 'delete')}
                            title="Delete Campaign"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <FaTrash className="w-2.5 h-2.5 shrink-0" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Campaign Detail, User Journey, CTA & Purchase Analytics Modal */}
      {logsModal && (
        <CampaignFullDetailModal
          modalState={{ ...logsModal, loading: logsLoading }}
          onClose={() => setLogsModal(null)}
          initialTab={logsModalTab || 'journey'}
        />
      )}
    </div>
  );
}
