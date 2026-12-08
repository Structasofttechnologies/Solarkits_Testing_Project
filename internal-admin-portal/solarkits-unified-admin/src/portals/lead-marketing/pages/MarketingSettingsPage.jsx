import React, { useEffect, useState, useCallback } from 'react';
import { FaCog, FaPlus, FaTrash, FaSave } from 'react-icons/fa';
import {
  fetchSettingsAndMasters,
  updateSettings,
  createSubgroup,
  deleteSubgroup
} from '../services/leadMarketingApi';

export default function MarketingSettingsPage() {
  const [data, setData] = useState({ segments: [], subgroups: [], settings: {} });
  const [newSubgroup, setNewSubgroup] = useState({ segment_key: 'epc_sales', name: '' });
  const [attributionDays, setAttributionDays] = useState(30);
  const [defaultModel, setDefaultModel] = useState('last_touch');

  const load = useCallback(async () => {
    const res = await fetchSettingsAndMasters();
    const d = res?.data || { segments: [], subgroups: [], settings: {} };
    setData(d);
    setAttributionDays(d.settings?.attribution_window_days ?? 30);
    setDefaultModel(d.settings?.default_attribution_model || 'last_touch');
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddSubgroup = async (e) => {
    e.preventDefault();
    if (!newSubgroup.name.trim()) return;
    await createSubgroup(newSubgroup);
    setNewSubgroup({ ...newSubgroup, name: '' });
    await load();
  };

  const handleDeleteSubgroup = async (id) => {
    await deleteSubgroup(id);
    await load();
  };

  const handleSaveAttribution = async (e) => {
    e.preventDefault();
    await updateSettings({
      attribution_window_days: Number(attributionDays),
      default_attribution_model: defaultModel
    });
    await load();
    alert('Attribution & system settings saved!');
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
        <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <FaCog className="text-indigo-600" /> Lead Marketing Settings & Master Configurations
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Configure dynamic sub-groups under the 3 standardized primary segments, attribution windows, statuses & RBAC.
        </p>
      </div>

      {/* Dynamic Sub-groups Manager */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
        <h3 className="font-bold text-sm">Dynamic Sub-groups (Unlimited Custom Sub-groups)</h3>
        <form onSubmit={handleAddSubgroup} className="flex flex-wrap gap-2">
          <select value={newSubgroup.segment_key} onChange={(e) => setNewSubgroup({ ...newSubgroup, segment_key: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
            <option value="franchisee">Franchisee Leads</option>
            <option value="epc_signup">EPC Signup Leads</option>
            <option value="epc_sales">EPC Sales Leads</option>
          </select>
          <input required placeholder="New Sub-group Name..." value={newSubgroup.name} onChange={(e) => setNewSubgroup({ ...newSubgroup, name: e.target.value })} className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">
            <FaPlus /> Add Sub-group
          </button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {['franchisee', 'epc_signup', 'epc_sales'].map((segKey) => (
            <div key={segKey} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
              <h4 className="font-bold uppercase text-[11px] text-indigo-600">{segKey.replace('_', ' ')}</h4>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(data.subgroups || []).filter((s) => s.segment_key === segKey).map((sg) => (
                  <div key={sg._id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-900">
                    <span className="font-semibold">{sg.name}</span>
                    {!sg.is_system && (
                      <button onClick={() => handleDeleteSubgroup(sg._id)} className="text-rose-500 cursor-pointer"><FaTrash /></button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Attribution Settings */}
      <form onSubmit={handleSaveAttribution} className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
        <h3 className="font-bold text-sm">Campaign Attribution & Conversion Rules</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="font-bold text-slate-500 uppercase block mb-1">Attribution Window (Days)</label>
            <input type="number" min={1} max={365} value={attributionDays} onChange={(e) => setAttributionDays(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          </div>
          <div>
            <label className="font-bold text-slate-500 uppercase block mb-1">Default Attribution Model</label>
            <select value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
              <option value="last_touch">Last-Touch Attribution</option>
              <option value="first_touch">First-Touch Attribution</option>
            </select>
          </div>
        </div>
        <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
          <FaSave /> Save Attribution Settings
        </button>
      </form>
    </div>
  );
}
