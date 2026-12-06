import React, { useState, useEffect } from 'react';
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
  FaShieldAlt
} from 'react-icons/fa';
import { fetchMarketingAutomations, saveMarketingAutomations } from './services/marketingDataService';

export default function AutomationsPage() {
  const [automations, setAutomations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetchMarketingAutomations();
        const rules = Array.isArray(res) ? res : (res?.rules || res?.data || []);
        if (mounted) setAutomations(rules);
      } catch (err) {
        console.error('Failed to load automations:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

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

  const totalTriggered = automations.reduce((sum, a) => sum + Number(a.stats?.triggered || 0), 0);
  const totalConverted = automations.reduce((sum, a) => sum + Number(a.stats?.converted || 0), 0);
  const avgConvRate = totalTriggered > 0 ? `${((totalConverted / totalTriggered) * 100).toFixed(1)}%` : '0.0%';

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaBolt className="w-3.5 h-3.5" />
            <span>Smart Automation Engine</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Automation & Follow-up Rules</h1>
          <p className="text-sm text-slate-500">Configure behavior-driven drip marketing, abandoned cart recovery, SLA escalations, and automated WhatsApp follow-ups.</p>
        </div>

        <button
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try { await saveMarketingAutomations(automations); } finally { setSaving(false); }
          }}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md shadow-blue-500/20 transition-all disabled:opacity-50"
        >
          <FaCheckCircle />
          <span>{saving ? 'Saving...' : 'Sync Rules to DB'}</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Active Rules</div>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
            {loading ? '...' : `${automations.filter(isRuleActive).length} of ${automations.length}`}
          </div>
          <span className="text-[11px] text-slate-500">Auto-evaluating live events</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Automated Dispatches</div>
          <div className="text-2xl font-black">{loading ? '...' : totalTriggered.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-slate-500">Messages sent via rules</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Converted Leads</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{loading ? '...' : totalConverted.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-emerald-600 font-semibold">From live rule triggers</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Avg Conversion Rate</div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{loading ? '...' : avgConvRate}</div>
          <span className="text-[11px] text-slate-500">Omnichannel follow-ups</span>
        </div>
      </div>

      {/* Automation Rules List */}
      <div className="space-y-4">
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

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6">
                    <div>
                      <span className="text-slate-400 font-medium">Trigger Condition: </span>
                      <strong className="text-slate-700 dark:text-slate-200 font-semibold">{item.triggerEvent || item.trigger_event}</strong>
                    </div>
                    <div className="hidden sm:block text-slate-300">|</div>
                    <div>
                      <span className="text-slate-400 font-medium">Automated Action: </span>
                      <strong className="text-slate-700 dark:text-slate-200 font-semibold">{item.action}</strong>
                    </div>
                  </div>
                </div>

                {/* Performance Metrics & Toggle */}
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
                      onClick={() => alert(`Editing configuration for ${item.title}`)}
                      className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-600 dark:text-slate-200 text-xs"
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
    </div>
  );
}
