import React, { useEffect, useState, useCallback } from 'react';
import { FaPaperPlane, FaEye, FaUsers, FaPlus, FaDesktop, FaMobileAlt } from 'react-icons/fa';
import {
  fetchSettingsAndMasters,
  fetchTemplates,
  previewCampaignAudience,
  fetchCampaigns,
  createAndSendCampaign
} from '../services/leadMarketingApi';

export default function EmailCampaignsPage() {
  const [masters, setMasters] = useState({ subgroups: [], settings: {}, email_senders: [] });
  const [templates, setTemplates] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [eligibleCount, setEligibleCount] = useState(0);
  const [previewMode, setPreviewMode] = useState('desktop');
  const [sending, setSending] = useState(false);

  const [form, setForm] = useState({
    campaign_name: '',
    campaign_objective: 'Lead Conversion',
    primary_segments: ['epc_sales'],
    subgroup_ids: [],
    states: '',
    clusters: '',
    lead_statuses: [],
    sender_id: '',
    template_id: '',
    email_subject: '',
    preview_text: '',
    cta_text: 'Explore Solarkits Offer',
    landing_page: 'https://solarkits.in',
    email_html: '<p>Hello {{contact_person}},</p><p>Discover Solarkits solutions for {{company_name}}.</p>',
    schedule_mode: 'immediate',
    scheduled_at: ''
  });

  const loadAll = useCallback(async () => {
    const [mRes, tRes, cRes] = await Promise.all([fetchSettingsAndMasters(), fetchTemplates(), fetchCampaigns()]);
    setMasters(mRes?.data || { subgroups: [], settings: {}, email_senders: [] });
    setTemplates(tRes?.data || []);
    setCampaigns(cRes?.data || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshAudienceCount = useCallback(async () => {
    try {
      const res = await previewCampaignAudience({
        primary_segments: form.primary_segments,
        subgroup_ids: form.subgroup_ids,
        states: form.states ? form.states.split(',').map((s) => s.trim()).filter(Boolean) : [],
        clusters: form.clusters ? form.clusters.split(',').map((s) => s.trim()).filter(Boolean) : [],
        lead_statuses: form.lead_statuses
      });
      setEligibleCount(res?.eligible_count ?? 0);
    } catch {
      setEligibleCount(0);
    }
  }, [form.primary_segments, form.subgroup_ids, form.states, form.clusters, form.lead_statuses]);

  useEffect(() => {
    refreshAudienceCount();
  }, [refreshAudienceCount]);

  const handleSelectTemplate = (tplId) => {
    const tpl = templates.find((t) => t._id === tplId);
    if (!tpl) return;
    setForm((prev) => ({
      ...prev,
      template_id: tplId,
      email_subject: tpl.subject,
      preview_text: tpl.preview_text || '',
      email_html: tpl.html_content,
      cta_text: tpl.cta_text || prev.cta_text,
      landing_page: tpl.landing_page || prev.landing_page
    }));
  };

  const handleLaunch = async (e) => {
    e.preventDefault();
    if (!form.campaign_name || !form.email_subject) return;
    setSending(true);
    try {
      await createAndSendCampaign({
        ...form,
        states: form.states ? form.states.split(',').map((s) => s.trim()).filter(Boolean) : [],
        clusters: form.clusters ? form.clusters.split(',').map((s) => s.trim()).filter(Boolean) : []
      });
      alert('Campaign saved & queued/dispatched successfully!');
      setForm((prev) => ({ ...prev, campaign_name: '', email_subject: '' }));
      await loadAll();
    } catch (err) {
      alert(err?.response?.data?.message || 'Failed to launch campaign');
    } finally {
      setSending(false);
    }
  };

  const availableSubgroups = (masters.subgroups || []).filter((sg) => form.primary_segments.includes(sg.segment_key));

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700">
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">Email Campaign Management</h1>
        <p className="text-xs text-slate-500 mt-1">
          Target by Primary Segment, Sub-groups, Geography & Lead Status. Live eligible count automatically excludes unsubscribed/suppressed leads.
        </p>
      </div>

      {/* Campaign Builder */}
      <form onSubmit={handleLaunch} className="bg-white dark:bg-slate-800 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <h2 className="text-base font-bold flex items-center gap-2"><FaPlus className="text-indigo-600" /> Create New Email Campaign</h2>
          <div className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 font-bold flex items-center gap-2">
            <FaUsers /> Eligible Recipients: <span className="text-base font-black">{eligibleCount.toLocaleString('en-IN')}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input required placeholder="Campaign Name *" value={form.campaign_name} onChange={(e) => setForm({ ...form, campaign_name: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
          <select value={form.campaign_objective} onChange={(e) => setForm({ ...form, campaign_objective: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900">
            {(masters.settings?.campaign_categories || ['Lead Conversion', 'Trial Kit Promotion', 'EPC Onboarding', 'Franchise Opportunity']).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select value={form.sender_id} onChange={(e) => setForm({ ...form, sender_id: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-semibold">
            <option value="">Auto-Select Default Marketing Email Account</option>
            {(masters.email_senders || []).map((s) => (
              <option key={s._id} value={s._id}>{s.name || s.sender_name} ({s.sender_email} • {s.purpose})</option>
            ))}
          </select>
        </div>

        {/* Segment & Sub-group Targeting */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="font-bold uppercase text-slate-500 block mb-1.5">Primary Segments</label>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'franchisee', label: 'Franchisee Leads' },
                { key: 'epc_signup', label: 'EPC Signup Leads' },
                { key: 'epc_sales', label: 'EPC Sales Leads' }
              ].map((s) => {
                const active = form.primary_segments.includes(s.key);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setForm({
                      ...form,
                      primary_segments: active ? form.primary_segments.filter((x) => x !== s.key) : [...form.primary_segments, s.key]
                    })}
                    className={`px-3 py-1.5 rounded-xl border font-bold cursor-pointer ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 dark:bg-slate-900'}`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="font-bold uppercase text-slate-500 block mb-1.5">Target States / Clusters (comma-separated)</label>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="States (e.g. Gujarat, Maharashtra)" value={form.states} onChange={(e) => setForm({ ...form, states: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
              <input placeholder="Clusters (e.g. Ahmedabad)" value={form.clusters} onChange={(e) => setForm({ ...form, clusters: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
            </div>
          </div>
        </div>

        <div>
          <label className="font-bold uppercase text-slate-500 block mb-1.5">Sub-groups (Optional — leave empty for all)</label>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {availableSubgroups.map((sg) => {
              const active = form.subgroup_ids.includes(sg._id);
              return (
                <button
                  key={sg._id}
                  type="button"
                  onClick={() => setForm({
                    ...form,
                    subgroup_ids: active ? form.subgroup_ids.filter((id) => id !== sg._id) : [...form.subgroup_ids, sg._id]
                  })}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${active ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 dark:bg-slate-900'}`}
                >
                  {sg.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Template & Email Content */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <select value={form.template_id} onChange={(e) => handleSelectTemplate(e.target.value)} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-semibold">
            <option value="">-- Choose Branded Template --</option>
            {templates.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
          </select>
          <input required placeholder="Email Subject * (supports {{company_name}})" value={form.email_subject} onChange={(e) => setForm({ ...form, email_subject: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 md:col-span-2" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="font-bold uppercase text-slate-500 block mb-1">HTML Email Builder (Personalization: &#123;&#123;company_name&#125;&#125;, &#123;&#123;contact_person&#125;&#125;, &#123;&#123;state&#125;&#125;)</label>
            <textarea rows={8} value={form.email_html} onChange={(e) => setForm({ ...form, email_html: e.target.value })} className="w-full p-3 rounded-xl border bg-slate-50 dark:bg-slate-900 font-mono text-[11px]" />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold uppercase text-slate-500 flex items-center gap-1"><FaEye /> Live Preview</span>
              <div className="flex gap-1">
                <button type="button" onClick={() => setPreviewMode('desktop')} className={`p-1.5 rounded ${previewMode === 'desktop' ? 'bg-indigo-600 text-white' : 'bg-slate-100'}`}><FaDesktop /></button>
                <button type="button" onClick={() => setPreviewMode('mobile')} className={`p-1.5 rounded ${previewMode === 'mobile' ? 'bg-indigo-600 text-white' : 'bg-slate-100'}`}><FaMobileAlt /></button>
              </div>
            </div>
            <div className={`border rounded-xl p-3 bg-white text-slate-800 overflow-auto max-h-52 mx-auto ${previewMode === 'mobile' ? 'max-w-[320px]' : 'w-full'}`} dangerouslySetInnerHTML={{ __html: form.email_html }} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t">
          <div className="flex items-center gap-3">
            <select value={form.schedule_mode} onChange={(e) => setForm({ ...form, schedule_mode: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 font-bold">
              <option value="immediate">Send Immediately</option>
              <option value="scheduled">Schedule for Later</option>
            </select>
            {form.schedule_mode === 'scheduled' && (
              <input type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} className="px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900" />
            )}
          </div>
          <button type="submit" disabled={sending} className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50">
            <FaPaperPlane /> {sending ? 'Dispatching...' : form.schedule_mode === 'scheduled' ? 'Schedule Campaign' : `Launch to ${eligibleCount} Leads`}
          </button>
        </div>
      </form>

      {/* Campaigns History Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <h3 className="font-bold text-sm mb-3">Campaigns List ({campaigns.length})</h3>
        <table className="w-full text-left">
          <thead className="border-b text-[11px] uppercase text-slate-500">
            <tr><th className="p-2">Campaign ID</th><th className="p-2">Name</th><th className="p-2">Segments</th><th className="p-2">Eligible / Sent / Delivered</th><th className="p-2">Status</th></tr>
          </thead>
          <tbody className="divide-y">
            {campaigns.map((c) => (
              <tr key={c._id}>
                <td className="p-2 font-mono font-bold text-indigo-600">{c.campaign_id}</td>
                <td className="p-2 font-bold">{c.campaign_name}</td>
                <td className="p-2">{(c.primary_segments || []).join(', ')}</td>
                <td className="p-2">{c.eligible_count} / {c.stats?.sent ?? 0} / {c.stats?.delivered ?? 0}</td>
                <td className="p-2"><span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold uppercase text-[10px]">{c.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
