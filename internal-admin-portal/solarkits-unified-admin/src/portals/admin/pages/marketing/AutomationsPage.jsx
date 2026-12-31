import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaBolt,
  FaPlus,
  FaWhatsapp,
  FaEnvelope,
  FaClock,
  FaCheckCircle,
  FaToggleOn,
  FaToggleOff,
  FaEdit,
  FaTrash,
  FaExclamationCircle,
  FaShoppingCart,
  FaUserCheck,
  FaShieldAlt,
  FaSearch,
  FaFilter,
  FaChartBar,
  FaChevronDown,
  FaChevronUp,
  FaUsers
} from 'react-icons/fa';
import { fetchMarketingAutomations, saveMarketingAutomations } from './services/marketingDataService';
import { marketingHttp } from './services/marketingApi';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';

export default function AutomationsPage({ panelMode = 'epc_marketing' }) {
  const navigate = useNavigate();
  const isLeadMode =
    panelMode === 'lead_marketing' ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/lead-marketing-panel'));
  const resolvedPanel = isLeadMode ? 'lead_marketing' : 'epc_marketing';
  const entityLabel = isLeadMode ? 'Lead' : 'EPC';
  const entityLabelPlural = isLeadMode ? 'Leads' : 'EPCs';
  const panelPrefix = isLeadMode
    ? '/lead-marketing-panel'
    : (window.location.pathname.startsWith('/admin-panel')
        ? '/admin-panel/marketing'
        : '/marketing-panel');
  const [automations, setAutomations] = useState([]);
  const [automationCampaigns, setAutomationCampaigns] = useState([]);
  const [expandedCampId, setExpandedCampId] = useState(null);
  const [showGlobalRules, setShowGlobalRules] = useState(true);
  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    goal_event: 'all',
    channel: 'all'
  });
  const [editingRule, setEditingRule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedStageInfo, setSelectedStageInfo] = useState(null); // { campaignId, stage }
  const [stageEpcs, setStageEpcs] = useState([]);
  const [loadingEpcs, setLoadingEpcs] = useState(false);

  const handleSelectFunnelStage = async (campaignId, stage) => {
    setSelectedStageInfo({ campaignId, stage });
    setLoadingEpcs(true);
    try {
      const stepOrd = stage.stage_order || 1;
      const qs = isLeadMode ? '?panel=lead_marketing' : '?panel=epc_marketing';
      const res = await marketingHttp.get(`/automations/pipelines/${campaignId}/step/${stepOrd}/epcs${qs}`);
      setStageEpcs(res?.data?.data || []);
    } catch (err) {
      console.error(`Failed to fetch stage ${entityLabelPlural}:`, err);
      setStageEpcs([]);
    } finally {
      setLoadingEpcs(false);
    }
  };

  const loadAll = async () => {
    try {
      const pipeQs = isLeadMode ? '?panel=lead_marketing' : '?panel=epc_marketing';
      const [res, pipeRes] = await Promise.all([
        fetchMarketingAutomations(resolvedPanel),
        marketingHttp.get(`/automations/pipelines${pipeQs}`).catch(() => ({ data: { data: [] } }))
      ]);
      const rules = Array.isArray(res) ? res : (res?.rules || res?.data || []);
      setAutomations(rules);
      const camps = pipeRes?.data?.data || [];
      setAutomationCampaigns(camps);
      if (camps.length > 0 && !expandedCampId) {
        setExpandedCampId(camps[0]._id);
      }
    } catch (err) {
      console.error('Failed to load automations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [resolvedPanel]);

  useSmartAutoRefresh(['campaigns'], loadAll);

  const getRuleId = (item) => item._id || item.rule_id || item.id;
  const isRuleActive = (item) => (item.isActive !== undefined ? item.isActive : Boolean(item.is_active));

  const toggleStatus = async (id) => {
    const next = automations.map(item => {
      if (getRuleId(item) !== id) return item;
      const nextActive = !isRuleActive(item);
      return { ...item, isActive: nextActive, is_active: nextActive };
    });
    setAutomations(next);
    setSaving(true);
    try {
      await saveMarketingAutomations(next, resolvedPanel);
    } catch (err) {
      console.error('Failed to save automation toggle:', err);
    } finally {
      setSaving(false);
    }
  };

  const filteredCampaigns = automationCampaigns.filter((camp) => {
    if (filters.status !== 'all' && String(camp.status || '').toLowerCase() !== filters.status) return false;
    if (filters.goal_event !== 'all' && String(camp.goal_event || 'none') !== filters.goal_event) return false;
    if (filters.channel !== 'all' && String(camp.campaign_type || '').toLowerCase() !== filters.channel) return false;
    if (filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      const nameMatch = String(camp.campaign_name || '').toLowerCase().includes(q);
      const codeMatch = String(camp.campaign_code || '').toLowerCase().includes(q);
      if (!nameMatch && !codeMatch) return false;
    }
    return true;
  });

  const totalAudienceAll = filteredCampaigns.reduce((sum, c) => sum + Number(c.funnel?.total_audience || 0), 0);
  const totalDispatchedAll = filteredCampaigns.reduce((sum, c) => sum + Number(c.funnel?.sent || 0), 0);
  const totalConvertedAll = filteredCampaigns.reduce((sum, c) => sum + Number(c.funnel?.converted || 0), 0);
  const avgConvRate = totalAudienceAll > 0 ? `${((totalConvertedAll / totalAudienceAll) * 100).toFixed(1)}%` : '0.0%';

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaBolt className="w-3.5 h-3.5" />
            <span>Automation Pipelines &amp; Funnel Analytics</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Automation Campaigns &amp; Stage Funnel</h1>
          <p className="text-sm text-slate-500">Track multi-step automation campaigns, stage-by-stage user drop-offs, waiting queues, and goal conversions.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowGlobalRules((v) => !v)}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <FaBolt className="text-amber-500" />
            <span>{showGlobalRules ? 'Hide Global Rules' : `Global Rules (${automations.filter(isRuleActive).length}/${automations.length})`}</span>
          </button>
          <button
            onClick={() => navigate(`${panelPrefix}/create-campaign`)}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md transition-all"
          >
            <FaPlus />
            <span>New Automation Campaign</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Automation Pipelines</div>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
            {loading ? '...' : filteredCampaigns.length}
          </div>
          <span className="text-[11px] text-slate-500">Multi-step &amp; goal-tracked</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Audience / Dispatches</div>
          <div className="text-2xl font-black">
            {loading ? '...' : `${totalDispatchedAll.toLocaleString('en-IN')} / ${totalAudienceAll.toLocaleString('en-IN')}`}
          </div>
          <span className="text-[11px] text-slate-500">Sent vs enrolled {entityLabelPlural}</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Converted / Goal Met</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{loading ? '...' : totalConvertedAll.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-emerald-600 font-semibold">Auto-suppressed on goal</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Avg Funnel Conversion</div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{loading ? '...' : avgConvRate}</div>
          <span className="text-[11px] text-slate-500">Across filtered pipelines</span>
        </div>
      </div>

      {/* Filters Bar for Automation Campaigns */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 uppercase mr-1">
          <FaFilter className="text-indigo-500" />
          <span>Filters:</span>
        </div>
        <div className="relative flex-1 min-w-[200px]">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
          <input
            type="text"
            placeholder="Search automation campaign name or code..."
            value={filters.search}
            onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
          />
        </div>
        <select
          value={filters.status}
          onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
        >
          <option value="all">All Statuses</option>
          <option value="running">Running</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
          <option value="draft">Draft</option>
        </select>
        <select
          value={filters.goal_event}
          onChange={(e) => setFilters((p) => ({ ...p, goal_event: e.target.value }))}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
        >
          <option value="all">All Goal Events</option>
          <option value="epc_signup">Goal: EPC Signup</option>
          <option value="order_completed">Goal: Order Completed</option>
          <option value="add_to_cart">Goal: Add to Cart</option>
          <option value="lead_submitted">Goal: Lead Submitted</option>
        </select>
        <select
          value={filters.channel}
          onChange={(e) => setFilters((p) => ({ ...p, channel: e.target.value }))}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
        >
          <option value="all">All Channels</option>
          <option value="email">Email</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="both">Omnichannel</option>
          <option value="ai_voice">AI Voice</option>
        </select>
      </div>

      {/* Live Campaign Automation Pipelines & Stage-Wise Funnel */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FaChartBar className="text-emerald-500" />
              Campaign Automation Pipelines &amp; Funnel Analytics ({filteredCampaigns.length})
            </h2>
            <p className="text-xs text-slate-500">
              Click any automation campaign to inspect stage-by-stage funnel metrics, waiting queue, clicks, and goal conversions.
            </p>
          </div>
        </div>

        {filteredCampaigns.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
            No automation campaigns match your filters. Click <strong>"New Automation Campaign"</strong> to create a multi-step pipeline.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredCampaigns.map((camp) => {
              const isExpanded = expandedCampId === camp._id;
              const funnel = camp.funnel || {};
              const stages = funnel.stages || [];
              const maxEntered = Math.max(1, funnel.total_audience || 1);

              return (
                <div
                  key={camp._id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 overflow-hidden"
                >
                  <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{camp.campaign_name}</span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                          {camp.campaign_code}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                          {camp.status}
                        </span>
                        {camp.goal_event && camp.goal_event !== 'none' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                            Goal: {camp.goal_event} {camp.suppress_if_goal_completed !== false ? '(Auto-Suppress ON)' : ''}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold">
                          Step 1: Initial Blast ({camp.campaign_type})
                        </span>
                        {(camp.automation_steps || []).map((st, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                            → Step {st.step_order}: After {st.required_previous_step_event} → {st.channel} ({st.delay_value ?? st.delay_minutes ?? 0} {st.delay_unit || 'm'}{st.trigger_time_mode && st.trigger_time_mode !== 'any' ? ` @ ${st.trigger_time_hhmm || st.trigger_time_mode}` : ''})
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 shrink-0">
                      <div className="grid grid-cols-4 gap-3 text-center text-xs bg-white dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold">Audience</div>
                          <div className="font-black">{funnel.total_audience || 0}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold">Sent</div>
                          <div className="font-black text-blue-600">{funnel.sent || 0}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold">Clicks</div>
                          <div className="font-black text-indigo-600">{funnel.clicked || 0}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold">Conv.</div>
                          <div className="font-black text-emerald-600">{funnel.converted || 0} ({funnel.conversion_rate || 0}%)</div>
                        </div>
                      </div>

                      <button
                        onClick={() => setExpandedCampId(isExpanded ? null : camp._id)}
                        className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <FaChartBar />
                        <span>{isExpanded ? 'Hide Funnel' : 'Funnel Analytics'}</span>
                        {isExpanded ? <FaChevronUp /> : <FaChevronDown />}
                      </button>

                      <button
                        onClick={() => navigate(`${panelPrefix}/create-campaign?edit=${camp._id}`)}
                        className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Edit Pipeline
                      </button>
                    </div>
                  </div>

                  {/* Visual Stage-by-Stage Funnel Breakdown (Left: SVG Funnel, Right: Stage Metrics & Clicked EPC List) */}
                  {isExpanded && (
                    <div className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-2">
                          <FaUsers className="text-indigo-500" />
                          Stage-by-Stage Conversion Funnel ({stages.filter((s) => s.channel !== 'goal').length} Steps{stages.some((s) => s.channel === 'goal') ? ' + Goal' : ''})
                        </h3>
                        <span className="text-[11px] text-slate-500">
                          Suppressed on Goal: <strong>{funnel.suppressed || 0}</strong> | Opened: <strong>{funnel.opened || 0}</strong> | Delivered: <strong>{funnel.delivered || 0}</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        {/* Left Column: Interactive SVG Funnel */}
                        <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4">
                          <div className="text-[11px] font-bold text-slate-500 mb-3">
                            Click any funnel stage to view {entityLabelPlural} at that step
                          </div>
                          <div className="space-y-1.5">
                            {stages.map((st, sIdx) => {
                              const totalCount = Math.max(1, stages.length);
                              const topW = Math.max(38, 100 - sIdx * (52 / totalCount));
                              const botW = Math.max(28, 100 - (sIdx + 1) * (52 / totalCount));
                              const isGoalStage = st.channel === 'goal';
                              const palette = ['#ea580c', '#1e293b', '#2563eb', '#16a34a', '#7c3aed'];
                              const fill = isGoalStage ? '#16a34a' : palette[sIdx % palette.length];
                              const isSelected =
                                selectedStageInfo?.campaignId === camp._id &&
                                (selectedStageInfo?.stage?.stage_order || sIdx + 1) === (st.stage_order || sIdx + 1);

                              return (
                                <button
                                  key={sIdx}
                                  type="button"
                                  onClick={() => handleSelectFunnelStage(camp._id, { ...st, stage_order: st.stage_order || sIdx + 1 })}
                                  className={`w-full flex items-center gap-3 p-1.5 rounded-xl transition cursor-pointer text-left ${isSelected
                                    ? 'ring-2 ring-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                    }`}
                                >
                                  <div className="w-40 shrink-0">
                                    <svg viewBox="0 0 200 44" className="w-full h-10 drop-shadow-xs">
                                      <polygon
                                        points={`${100 - topW},2 ${100 + topW},2 ${100 + botW},42 ${100 - botW},42`}
                                        fill={fill}
                                        rx="4"
                                      />
                                      <text x="100" y="21" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="800">
                                        {st.conversion_pct ?? 0}%
                                      </text>
                                      <text x="100" y="35" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="600">
                                        {st.entered || 0} {entityLabelPlural}
                                      </text>
                                    </svg>
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                      {st.stage_name}
                                    </div>
                                    <div className="text-[10px] text-slate-500 flex flex-wrap gap-2 mt-0.5">
                                      <span>Sent: <strong>{st.sent || 0}</strong></span>
                                      <span>Clicked: <strong>{st.clicked || 0}</strong></span>
                                      <span className="text-emerald-600">Goal: <strong>{st.goal_completed_here || 0}</strong></span>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Right Column: Stage Metrics & Live EPC List on Click */}
                        <div className="lg:col-span-7 space-y-3">
                          {selectedStageInfo?.campaignId === camp._id ? (
                            <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <div className="text-xs font-extrabold text-slate-800 dark:text-white">
                                    {entityLabelPlural} at: {selectedStageInfo.stage.stage_name}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Showing {stageEpcs.length} {entityLabel}(s) • Entered: {selectedStageInfo.stage.entered || 0} • Conv: {selectedStageInfo.stage.conversion_pct ?? 0}%
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedStageInfo(null)}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                                >
                                  Show All Stage Metrics
                                </button>
                              </div>

                              {loadingEpcs ? (
                                <div className="py-6 text-center text-xs text-slate-500">Loading {entityLabel} list...</div>
                              ) : stageEpcs.length === 0 ? (
                                <div className="py-6 text-center text-xs text-slate-500">No {entityLabelPlural} recorded at this stage yet.</div>
                              ) : (
                                <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                                  {stageEpcs.map((epc, eIdx) => (
                                    <div key={epc._id || eIdx} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <div>
                                        <div className="font-bold text-slate-900 dark:text-white">{epc.name}</div>
                                        <div className="text-[11px] text-slate-500">
                                          {epc.email || '—'} {epc.phone ? `• ${epc.phone}` : ''}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 text-[10px]">
                                        <span className="px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                          Step {epc.current_step}
                                        </span>
                                        <span className={`px-2 py-0.5 rounded-full font-bold uppercase ${epc.goal_completed_at || epc.converted_at
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : epc.clicked_at
                                            ? 'bg-blue-100 text-blue-700'
                                            : 'bg-amber-100 text-amber-700'
                                          }`}>
                                          {epc.goal_completed_at || epc.converted_at ? 'Converted' : epc.clicked_at ? 'Clicked' : epc.opened_at ? 'Opened' : epc.status}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              {stages.map((st, sIdx) => (
                                <div
                                  key={sIdx}
                                  onClick={() => handleSelectFunnelStage(camp._id, { ...st, stage_order: st.stage_order || sIdx + 1 })}
                                  className="cursor-pointer bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl px-3.5 py-2.5 transition"
                                >
                                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100 mb-1.5">
                                    <span>{st.stage_name}</span>
                                    <span className="text-indigo-600 text-[11px]">{st.conversion_pct}% conv • Click for EPCs →</span>
                                  </div>
                                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                                    <div><span className="text-slate-400">Entered:</span> <strong>{st.entered}</strong></div>
                                    <div><span className="text-slate-400">At Stage:</span> <strong className="text-indigo-600">{st.at_stage_now}</strong></div>
                                    <div><span className="text-slate-400">Waiting:</span> <strong className="text-amber-600">{st.waiting}</strong></div>
                                    <div><span className="text-slate-400">Sent:</span> <strong className="text-blue-600">{st.sent}</strong></div>
                                    <div><span className="text-slate-400">Clicked:</span> <strong>{st.clicked}</strong></div>
                                    <div><span className="text-slate-400">Goal:</span> <strong className="text-emerald-600">{st.goal_completed_here}</strong></div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Global Trigger Rules (Collapsible) */}
      {showGlobalRules && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Global Event Trigger Rules</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingRule({
                  __isNew: true,
                  rule_id: `custom_journey_${Date.now()}`,
                  title: '',
                  description: '',
                  delay: 'Instant — 2 min',
                  channel: 'Email + WhatsApp',
                  goal_event: 'order_completed',
                  is_active: true,
                  status: 'ACTIVE',
                  steps: [
                    {
                      step_order: 2,
                      step_name: 'Follow-Up Reminder',
                      delay_value: 2,
                      delay_unit: 'minutes',
                      delay_minutes: 2,
                      channel: 'both',
                      required_previous_step_event: 'cta_clicked',
                      is_enabled: true
                    }
                  ]
                })}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FaPlus />
                <span>New Automation Journey</span>
              </button>
              <button
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try { await saveMarketingAutomations(automations, resolvedPanel); } finally { setSaving(false); }
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <FaCheckCircle />
                <span>{saving ? 'Saving...' : 'Sync Rules to DB'}</span>
              </button>
            </div>
          </div>
          {automations.map((item, idx) => {
            const ruleId = getRuleId(item) || idx;
            const active = isRuleActive(item);
            return (
              <div
                key={ruleId}
                className={`bg-white dark:bg-slate-800 p-5 rounded-2xl border transition-all ${active
                  ? 'border-slate-200 dark:border-slate-700/60 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 opacity-60 bg-slate-50/50'
                  }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${active
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                        : 'bg-slate-500/10 text-slate-600 border border-slate-500/20'
                        }`}>
                        {active ? 'Active & Monitoring' : 'Paused'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-bold border border-blue-500/20 flex items-center gap-1">
                        <FaClock className="w-2.5 h-2.5" /> Delay: {item.delay}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 text-[10px] font-bold border border-purple-500/20">
                        {item.channel}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{item.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{item.description}</p>

                    {Array.isArray(item.steps) && item.steps.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Follow-Up Steps (Tick to include in Campaign):
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {item.steps.map((st, sIdx) => {
                            const isEnabled = st.is_enabled !== false;
                            return (
                              <label
                                key={sIdx}
                                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${isEnabled
                                    ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-slate-800 dark:text-slate-100'
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 line-through'
                                  }`}
                              >
                                <span className="flex items-center gap-2 font-semibold">
                                  <input
                                    type="checkbox"
                                    checked={isEnabled}
                                    onChange={async () => {
                                      const next = automations.map((a) => {
                                        if (getRuleId(a) !== ruleId) return a;
                                        const nextSteps = (a.steps || []).map((x, xi) =>
                                          xi === sIdx ? { ...x, is_enabled: !isEnabled } : x
                                        );
                                        return { ...a, steps: nextSteps };
                                      });
                                      setAutomations(next);
                                      setSaving(true);
                                      try { await saveMarketingAutomations(next, resolvedPanel); } finally { setSaving(false); }
                                    }}
                                    className="accent-emerald-600"
                                  />
                                  Step {st.step_order}: {st.step_name}
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                                  {st.delay_value} {st.delay_unit} • {(st.channel || 'both').toUpperCase()}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-4 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-4 text-center">
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Triggered</div>
                        <div className="text-sm font-bold">{item.stats?.triggered ?? 0}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Converted</div>
                        <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{item.stats?.converted ?? 0}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Rate</div>
                        <div className="text-sm font-bold text-blue-600 dark:text-blue-400">{item.stats?.conversionRate ?? '0.0%'}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => toggleStatus(ruleId)}
                        className="cursor-pointer text-2xl transition-transform active:scale-95"
                        title={active ? 'Deactivate rule' : 'Activate rule'}
                      >
                        {active ? (
                          <FaToggleOn className="text-emerald-500" />
                        ) : (
                          <FaToggleOff className="text-slate-400" />
                        )}
                      </button>
                      <button
                        onClick={() => setEditingRule({
                          ...item,
                          steps: Array.isArray(item.steps) ? item.steps.map((s) => ({ ...s })) : []
                        })}
                        className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-600 dark:text-slate-200 text-xs cursor-pointer"
                        title="Edit Journey & Steps"
                      >
                        <FaEdit />
                      </button>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Delete "${item.title}"?`)) return;
                          const next = automations.filter((a) => getRuleId(a) !== ruleId);
                          setAutomations(next);
                          setSaving(true);
                          try { await saveMarketingAutomations(next, resolvedPanel); } finally { setSaving(false); }
                        }}
                        className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 text-xs cursor-pointer"
                        title="Delete Journey"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Global Journey & Steps Modal */}
      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-800 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base">
                {editingRule.__isNew ? 'Create New Automation Journey' : 'Edit Automation Journey & Timing'}
              </h3>
              <button onClick={() => setEditingRule(null)} className="text-slate-400 cursor-pointer">✕</button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Journey Title *</label>
                <input
                  type="text"
                  placeholder="e.g. 5. Monsoon Solar Drive"
                  value={editingRule.title || ''}
                  onChange={(e) => setEditingRule({ ...editingRule, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Description</label>
                <textarea
                  rows={2}
                  placeholder="Describe this automation journey..."
                  value={editingRule.description || ''}
                  onChange={(e) => setEditingRule({ ...editingRule, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Timing Summary Badge</label>
                  <input
                    type="text"
                    placeholder="e.g. Day 0 → 2m → 5m"
                    value={editingRule.delay || ''}
                    onChange={(e) => setEditingRule({ ...editingRule, delay: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Channel Label</label>
                  <input
                    type="text"
                    placeholder="e.g. Email + WhatsApp"
                    value={editingRule.channel || ''}
                    onChange={(e) => setEditingRule({ ...editingRule, channel: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Goal Event (Stop on Goal)</label>
                  <select
                    value={editingRule.goal_event || 'order_completed'}
                    onChange={(e) => setEditingRule({ ...editingRule, goal_event: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  >
                    <option value="order_completed">order_completed</option>
                    <option value="kyc_completed">kyc_completed</option>
                    <option value="cart_recovered">cart_recovered</option>
                    <option value="cta_clicked">cta_clicked</option>
                  </select>
                </div>
              </div>

              {/* Dynamic Follow-Up Steps Builder */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    Follow-Up Steps ({(editingRule.steps || []).length}) — Set Minutes / Hours / Days
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const prevSteps = editingRule.steps || [];
                      const nextOrd = prevSteps.length + 2;
                      setEditingRule({
                        ...editingRule,
                        steps: [
                          ...prevSteps,
                          {
                            step_order: nextOrd,
                            step_name: `Step ${nextOrd} Follow-Up`,
                            delay_value: 2,
                            delay_unit: 'minutes',
                            delay_minutes: 2,
                            channel: 'both',
                            required_previous_step_event: 'cta_clicked',
                            is_enabled: true
                          }
                        ]
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold cursor-pointer hover:bg-emerald-100"
                  >
                    + Add Step
                  </button>
                </div>

                {(editingRule.steps || []).map((st, sIdx) => (
                  <div key={sIdx} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[11px] text-indigo-600">Step {sIdx + 2}</span>
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={st.is_enabled !== false}
                            onChange={(e) => {
                              const nextSteps = (editingRule.steps || []).map((x, xi) =>
                                xi === sIdx ? { ...x, is_enabled: e.target.checked } : x
                              );
                              setEditingRule({ ...editingRule, steps: nextSteps });
                            }}
                          />
                          <span>Enabled</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextSteps = (editingRule.steps || [])
                              .filter((_, xi) => xi !== sIdx)
                              .map((x, xi) => ({ ...x, step_order: xi + 2 }));
                            setEditingRule({ ...editingRule, steps: nextSteps });
                          }}
                          className="text-rose-600 font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="Step name"
                        value={st.step_name || ''}
                        onChange={(e) => {
                          const nextSteps = (editingRule.steps || []).map((x, xi) =>
                            xi === sIdx ? { ...x, step_name: e.target.value } : x
                          );
                          setEditingRule({ ...editingRule, steps: nextSteps });
                        }}
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                      />
                      <div className="flex gap-1">
                        <input
                          type="number"
                          min={0}
                          value={st.delay_value ?? 0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value || 0));
                            const unit = st.delay_unit || 'hours';
                            const mult = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
                            const nextSteps = (editingRule.steps || []).map((x, xi) =>
                              xi === sIdx ? { ...x, delay_value: val, delay_minutes: val * mult } : x
                            );
                            setEditingRule({ ...editingRule, steps: nextSteps });
                          }}
                          className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        />
                        <select
                          value={st.delay_unit || 'hours'}
                          onChange={(e) => {
                            const unit = e.target.value;
                            const val = Number(st.delay_value ?? 0);
                            const mult = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
                            const nextSteps = (editingRule.steps || []).map((x, xi) =>
                              xi === sIdx ? { ...x, delay_unit: unit, delay_minutes: val * mult } : x
                            );
                            setEditingRule({ ...editingRule, steps: nextSteps });
                          }}
                          className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        >
                          <option value="minutes">minutes</option>
                          <option value="hours">hours</option>
                          <option value="days">days</option>
                        </select>
                      </div>
                      <select
                        value={st.channel || 'both'}
                        onChange={(e) => {
                          const nextSteps = (editingRule.steps || []).map((x, xi) =>
                            xi === sIdx ? { ...x, channel: e.target.value } : x
                          );
                          setEditingRule({ ...editingRule, steps: nextSteps });
                        }}
                        className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                      >
                        <option value="both">BOTH (Email + WA)</option>
                        <option value="email">EMAIL</option>
                        <option value="whatsapp">WHATSAPP</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
              <button onClick={() => setEditingRule(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!String(editingRule.title || '').trim()) return;
                  const cleanRule = { ...editingRule };
                  const isNew = Boolean(cleanRule.__isNew);
                  delete cleanRule.__isNew;
                  cleanRule.steps = (cleanRule.steps || []).map((s, idx) => {
                    const unit = s.delay_unit || 'hours';
                    const val = Math.max(0, Number(s.delay_value ?? 0));
                    const mult = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
                    return { ...s, step_order: idx + 2, delay_value: val, delay_unit: unit, delay_minutes: val * mult };
                  });
                  const id = getRuleId(cleanRule);
                  const next = isNew
                    ? [...automations, cleanRule]
                    : automations.map((a) => (getRuleId(a) === id ? cleanRule : a));
                  setAutomations(next);
                  setEditingRule(null);
                  setSaving(true);
                  try { await saveMarketingAutomations(next, resolvedPanel); } finally { setSaving(false); }
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
              >
                {editingRule.__isNew ? 'Create Journey' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
