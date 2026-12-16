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

export default function AutomationsPage() {
  const navigate = useNavigate();
  const panelPrefix = window.location.pathname.startsWith('/admin-panel')
    ? '/admin-panel/marketing'
    : '/marketing-panel';
  const [automations, setAutomations] = useState([]);
  const [automationCampaigns, setAutomationCampaigns] = useState([]);
  const [expandedCampId, setExpandedCampId] = useState(null);
  const [showGlobalRules, setShowGlobalRules] = useState(false);
  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    goal_event: 'all',
    channel: 'all'
  });
  const [editingRule, setEditingRule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    try {
      const [res, pipeRes] = await Promise.all([
        fetchMarketingAutomations(),
        marketingHttp.get('/automations/pipelines').catch(() => ({ data: { data: [] } }))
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
  }, []);

  useSmartAutoRefresh(['campaigns'], loadAll, 10000);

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
      await saveMarketingAutomations(next);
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
          <span className="text-[11px] text-slate-500">Sent vs enrolled EPCs</span>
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

                  {/* Visual Stage-by-Stage Funnel Breakdown */}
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

                      <div className="space-y-3">
                        {stages.map((st, sIdx) => {
                          const widthPct = Math.max(24, Math.round(((st.entered || 0) / maxEntered) * 100));
                          const isGoalStage = st.channel === 'goal';
                          const barColor = isGoalStage
                            ? 'from-emerald-500 to-teal-600'
                            : sIdx === 0
                            ? 'from-blue-600 to-indigo-600'
                            : 'from-amber-500 to-orange-500';

                          return (
                            <div key={sIdx} className="space-y-1.5">
                              <div className="flex flex-col items-center">
                                <div
                                  style={{ width: `${widthPct}%` }}
                                  className={`bg-gradient-to-r ${barColor} text-white rounded-xl px-4 py-2.5 shadow-xs transition-all`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="font-bold flex items-center gap-2">
                                      <span>{st.stage_name}</span>
                                      <span className="px-2 py-0.5 rounded bg-white/20 text-[10px] uppercase">
                                        {st.channel} • {st.delay_label}
                                      </span>
                                    </div>
                                    <div className="font-black text-sm">
                                      {st.entered} Leads ({st.conversion_pct}% conv | {st.drop_off_pct}% drop)
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/60 rounded-xl px-3 py-2">
                                <div><span className="text-slate-400">Entered:</span> <strong>{st.entered}</strong></div>
                                <div><span className="text-slate-400">At Stage Now:</span> <strong className="text-indigo-600">{st.at_stage_now}</strong></div>
                                <div><span className="text-slate-400">Waiting Queue:</span> <strong className="text-amber-600">{st.waiting}</strong></div>
                                <div><span className="text-slate-400">Sent/Dispatched:</span> <strong className="text-blue-600">{st.sent}</strong></div>
                                <div><span className="text-slate-400">Clicked:</span> <strong>{st.clicked}</strong></div>
                                <div><span className="text-slate-400">Goal Met Here:</span> <strong className="text-emerald-600">{st.goal_completed_here}</strong></div>
                              </div>
                            </div>
                          );
                        })}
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
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Global Event Trigger Rules</h2>
            <button
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try { await saveMarketingAutomations(automations); } finally { setSaving(false); }
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <FaCheckCircle />
              <span>{saving ? 'Saving...' : 'Sync Rules to DB'}</span>
            </button>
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
                        onClick={() => setEditingRule({ ...item })}
                        className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-600 dark:text-slate-200 text-xs cursor-pointer"
                        title="Edit Rule"
                      >
                        <FaEdit />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Global Rule Modal */}
      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-800 w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base">Edit Automation Rule</h3>
              <button onClick={() => setEditingRule(null)} className="text-slate-400 cursor-pointer">✕</button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Rule Title</label>
                <input
                  type="text"
                  value={editingRule.title || ''}
                  onChange={(e) => setEditingRule({ ...editingRule, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingRule.description || ''}
                  onChange={(e) => setEditingRule({ ...editingRule, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Delay</label>
                  <input
                    type="text"
                    value={editingRule.delay || ''}
                    onChange={(e) => setEditingRule({ ...editingRule, delay: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Channel</label>
                  <input
                    type="text"
                    value={editingRule.channel || ''}
                    onChange={(e) => setEditingRule({ ...editingRule, channel: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
              <button onClick={() => setEditingRule(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const id = getRuleId(editingRule);
                  const next = automations.map((a) => (getRuleId(a) === id ? editingRule : a));
                  setAutomations(next);
                  setEditingRule(null);
                  setSaving(true);
                  try { await saveMarketingAutomations(next); } finally { setSaving(false); }
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
              >
                Save Rule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
