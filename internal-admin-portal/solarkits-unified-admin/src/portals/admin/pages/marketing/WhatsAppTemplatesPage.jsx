import React, { useState, useEffect } from 'react';
import {
  FaWhatsapp, FaPlus, FaCheckCircle, FaMobileAlt, FaDesktop,
  FaTimes, FaTrash, FaEdit, FaPaperPlane, FaExclamationTriangle,
  FaSync, FaCloudUploadAlt, FaDownload, FaUpload
} from 'react-icons/fa';
import WhatsAppStudio from './components/WhatsAppStudio';
import DynamicGroupDataPanel, { DEFAULT_DYNAMIC_DATA_CONFIG } from './components/DynamicGroupDataPanel';
import { buildCreativeFromPurposeSubHeading } from './services/emailTemplateGenerator';
import { fetchPurposeConfigs } from './services/marketingDataService';
import { marketingHttp, extractApiError } from './services/marketingApi';
import { cachedGet } from '../../utils/cachedGet';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';

const DEFAULT_WA_MODAL = {
  templateDisplayName: '',
  waTemplateName: '',
  purpose: 'product_promotion',
  sub_heading: 'Marketing & Promotional',
  language: 'en_US',
  category: 'MARKETING',
  waStatus: 'DRAFT',
  ctaText: 'View Solar Kits',
  couponCode: '',
  discountValue: 0,
  destinationUrl: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_whatsapp',
  dynamic_data_config: {
    ...DEFAULT_DYNAMIC_DATA_CONFIG,
    include_in_email: false,
    include_in_whatsapp: true
  },
  customCreative: {
    whatsapp: {
      body: 'Hello {{name}},\n\nExplore wholesale pricing on {{kit_name}} from SolarKits India.\n\nWhatsApp Desk: +91 77779 39842\nVisit: {{tracking_url}}',
      mediaType: 'none',
      mediaDetails: null,
      buttons: [
        { id: 'btn_1', type: 'url', text: 'View Kit Online', url: '{{tracking_url}}' },
        { id: 'btn_2', type: 'call', text: 'Call SolarKits Desk', phone: '+917777939842' }
      ]
    }
  }
};

export default function WhatsAppTemplatesPage() {
  const [templates, setTemplates] = useState([]);
  const [purposeConfigs, setPurposeConfigs] = useState([]);
  const [subHeadingCatalog, setSubHeadingCatalog] = useState([]);
  const [platformProfile, setPlatformProfile] = useState(null);
  const [purposeFilter, setPurposeFilter] = useState('');
  const [subHeadingFilter, setSubHeadingFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [autoFillOnSwitch, setAutoFillOnSwitch] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [previewDevice, setPreviewDevice] = useState('mobile');
  const [showBuilderModal, setShowBuilderModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [modalFormData, setModalFormData] = useState(DEFAULT_WA_MODAL);

  const [testTargetPhone, setTestTargetPhone] = useState('');
  const [testingId, setTestingId] = useState(null);
  const [syncingMeta, setSyncingMeta] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [banner, setBanner] = useState(null);

  const REGION_LANGUAGES = [
    { code: 'en_US', label: 'English (Pan-India Default)' },
    { code: 'hi', label: 'Hindi (North & Central India)' },
    { code: 'gu', label: 'Gujarati (Gujarat)' },
    { code: 'mr', label: 'Marathi (Maharashtra & Goa)' },
    { code: 'ta', label: 'Tamil (Tamil Nadu)' },
    { code: 'te', label: 'Telugu (Telangana & AP)' },
    { code: 'kn', label: 'Kannada (Karnataka)' },
    { code: 'ml', label: 'Malayalam (Kerala)' },
    { code: 'bn', label: 'Bengali (West Bengal)' },
    { code: 'pa', label: 'Punjabi (Punjab)' }
  ];

  const loadTemplates = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [resData, meta] = await Promise.all([
        cachedGet('/templates', { params: { channel: 'whatsapp', summary: 'true' }, client: marketingHttp, ttlMs: 120000, force: silent }),
        fetchPurposeConfigs(silent)
      ]);
      if (resData?.success) {
        setTemplates(resData.data || []);
        if (!silent) setSelectedIdx(0);
      }
      if (Array.isArray(meta?.purposes)) setPurposeConfigs(meta.purposes);
      if (Array.isArray(meta?.subHeadings)) setSubHeadingCatalog(meta.subHeadings);
      if (meta?.platformProfile) setPlatformProfile(meta.platformProfile);
    } catch (err) {
      if (!silent) setBanner({ type: 'error', text: extractApiError(err, 'Failed to load WhatsApp templates') });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates(false);
  }, []);

  useSmartAutoRefresh(['campaigns'], () => {
    loadTemplates(true);
  });

  const availablePurposes = purposeConfigs.length > 0
    ? purposeConfigs
    : [{ purpose_id: 'product_promotion', label: 'Product Promotion' }];

  const purposeLabelMap = Object.fromEntries(
    availablePurposes.map((p) => [p.purpose_id, p.label])
  );

  const subHeadingOptions = Array.from(
    new Set([
      ...subHeadingCatalog.map((s) => s.label),
      ...templates.map((t) => t.sub_heading).filter(Boolean)
    ])
  );

  const regionLabelMap = Object.fromEntries(REGION_LANGUAGES.map((rl) => [rl.code, rl.label]));
  const languageOptions = Array.from(
    new Set(templates.map((t) => t.language || 'en_US').filter(Boolean))
  );

  const filteredTemplates = templates.filter((t) => {
    const okP = !purposeFilter || t.purpose === purposeFilter;
    const okS = !subHeadingFilter || t.sub_heading === subHeadingFilter;
    const okL = !languageFilter || (t.language || 'en_US') === languageFilter;
    return okP && okS && okL;
  });

  const curr = filteredTemplates[selectedIdx] || filteredTemplates[0] || null;

  const applyWaContextualPreset = (nextPurpose, nextSubHeading, prevState, forceApply = false) => {
    const built = buildCreativeFromPurposeSubHeading(
      nextPurpose,
      nextSubHeading,
      purposeConfigs,
      subHeadingCatalog,
      platformProfile
    );
    if (!forceApply && !autoFillOnSwitch) {
      return {
        ...prevState,
        purpose: nextPurpose,
        sub_heading: built.resolvedSubHeading
      };
    }
    const baseName = `${nextPurpose}_${built.resolvedSubHeading}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const suffix = `v${Math.floor(Date.now() / 1000) % 10000}`;
    return {
      ...prevState,
      purpose: nextPurpose,
      sub_heading: built.resolvedSubHeading,
      waTemplateName: prevState.waTemplateName || `sk_${baseName.slice(0, 32)}_${suffix}`,
      ctaText: built.ctaText,
      destinationUrl: built.destinationUrl,
      customCreative: {
        ...(prevState.customCreative || {}),
        whatsapp: built.whatsappCreative
      }
    };
  };

  const openCreateModal = () => {
    setEditingId(null);
    setAutoFillOnSwitch(true);
    setModalFormData(applyWaContextualPreset('product_promotion', 'Marketing & Promotional', DEFAULT_WA_MODAL, true));
    setShowBuilderModal(true);
  };

  const openEditModal = (tmpl) => {
    setEditingId(tmpl._id);
    setAutoFillOnSwitch(false);
    setModalFormData({
      ...DEFAULT_WA_MODAL,
      ...(tmpl.blocks_json || {}),
      templateDisplayName: tmpl.name || '',
      waTemplateName: tmpl.wa_template_name || '',
      purpose: tmpl.purpose || tmpl.blocks_json?.purpose || 'product_promotion',
      sub_heading: tmpl.sub_heading || tmpl.blocks_json?.sub_heading || 'Marketing & Promotional',
      language: tmpl.language || 'en',
      category: tmpl.category || 'MARKETING',
      waStatus: tmpl.wa_status || 'APPROVED',
      dynamic_data_config: tmpl.dynamic_data_config && typeof tmpl.dynamic_data_config === 'object'
        ? { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: false, include_in_whatsapp: true, ...tmpl.dynamic_data_config }
        : { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: false, include_in_whatsapp: true },
      customCreative: {
        whatsapp: {
          body: tmpl.body_text || '',
          mediaType: tmpl.header_type === 'IMAGE' ? 'image' : tmpl.header_type === 'DOCUMENT' ? 'document' : 'none',
          mediaDetails: tmpl.header_media_url ? { url: tmpl.header_media_url, name: 'Uploaded Header' } : null,
          buttons: (tmpl.buttons || []).map((b, i) => ({
            id: `btn_${i}`,
            type: b.type === 'PHONE_NUMBER' ? 'call' : b.type === 'QUICK_REPLY' ? 'quick_reply' : 'url',
            text: b.text,
            url: b.url,
            phone: b.phone_number
          }))
        }
      }
    });
    setShowBuilderModal(true);
  };

  const handleSaveTemplate = async () => {
    const wa = modalFormData.customCreative?.whatsapp || {};
    const displayName = modalFormData.templateDisplayName?.trim() || 'WhatsApp Campaign Template';
    const rawMetaName = modalFormData.waTemplateName?.trim() || '';
    if (!rawMetaName || !/^[a-z0-9_]+$/.test(rawMetaName)) {
      setBanner({ type: 'error', text: 'Meta Template Name sirf lowercase letters, numbers aur underscore (_) me hona chahiye (snake_case).' });
      return;
    }
    const bodyText = wa.body || '';
    if (!bodyText.trim()) {
      setBanner({ type: 'error', text: 'WhatsApp template body text likhna zaroori hai.' });
      return;
    }
    if (bodyText.length > 1024) {
      setBanner({ type: 'error', text: `Meta WhatsApp limit 1024 characters hai (abhi ${bodyText.length} chars hain).` });
      return;
    }
    const strippedVars = bodyText.replace(/\{\{[a-zA-Z0-9_]+\}\}/g, '');
    if (strippedVars.includes('{') || strippedVars.includes('}')) {
      setBanner({ type: 'error', text: 'Message me variable format galat/adhoora hai — sirf {{variable_name}} ya {{1}} format use karein.' });
      return;
    }
    for (const b of wa.buttons || []) {
      if (b.type === 'url') {
        const u = String(b.url || '').trim();
        const isVarUrl = /^\{\{(tracking_url|checkout_link)\}\}$/i.test(u);
        if (!isVarUrl && !/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(u)) {
          setBanner({ type: 'error', text: `Button "${b.text || 'URL'}" ka URL https:// se start hona chahiye.` });
          return;
        }
      }
      if (b.type === 'call') {
        const p = String(b.phone || '').replace(/[\s-]/g, '');
        if (!/^\+[1-9]\d{9,14}$/.test(p)) {
          setBanner({ type: 'error', text: `Button "${b.text || 'Call'}" me country code (+91...) ke sath valid phone number daalein.` });
          return;
        }
      }
    }
    const lang = modalFormData.language || 'en_US';
    const dupFound = templates.find(
      (t) => t._id !== editingId && String(t.wa_template_name || '') === rawMetaName && String(t.language || 'en_US') === lang
    );
    if (dupFound) {
      setBanner({ type: 'error', text: `Template name "${rawMetaName}" (${lang}) pehle se save hai. Naya unique snake_case naam daalein.` });
      return;
    }
    const metaName = rawMetaName;

    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        name: displayName,
        channel: 'whatsapp',
        purpose: modalFormData.purpose || 'product_promotion',
        sub_heading: modalFormData.sub_heading || 'Marketing & Promotional',
        type: /transactional/i.test(modalFormData.sub_heading || '') ? 'utility' : 'marketing',
        wa_template_name: metaName,
        language: modalFormData.language || 'en_US',
        category: modalFormData.category || 'MARKETING',
        wa_status: 'DRAFT',
        header_type: wa.mediaType === 'image' ? 'IMAGE' : wa.mediaType === 'document' ? 'DOCUMENT' : 'NONE',
        header_media_url: wa.mediaDetails?.url || '',
        body_text: wa.body || '',
        footer_text: wa.footerText || platformProfile?.contactPhone ? `SolarKits India | WhatsApp: ${platformProfile?.contactPhone || '+91 77779 39842'}` : 'SolarKits India | WhatsApp: +91 77779 39842',
        buttons: (wa.buttons || []).map((b) => ({
          type: b.type === 'call' ? 'PHONE_NUMBER' : b.type === 'quick_reply' ? 'QUICK_REPLY' : 'URL',
          text: String(b.text || '').slice(0, 25),
          url: b.type === 'url' ? (b.url || undefined) : undefined,
          phone_number: b.type === 'call' ? (b.phone || undefined) : undefined
        })),
        blocks_json: modalFormData,
        dynamic_data_config: modalFormData.dynamic_data_config || { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: false, include_in_whatsapp: true }
      };

      if (editingId) {
        await marketingHttp.put(`/templates/${editingId}`, payload);
        setBanner({ type: 'success', text: `WhatsApp template "${metaName}" updated in MongoDB.` });
      } else {
        await marketingHttp.post('/templates', payload);
        setBanner({ type: 'success', text: `WhatsApp template "${metaName}" saved to MongoDB.` });
      }
      setShowBuilderModal(false);
      setEditingId(null);
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save WhatsApp template') });
    } finally {
      setSaving(false);
    }
  };

  const handleStatusToggle = () => {
    setBanner({
      type: 'info',
      text: 'Approval status sirf Meta se aata hai — "Submit to Meta" aur "Sync from Meta" buttons use karein.'
    });
  };

  const handleDelete = async (tmpl) => {
    if (!window.confirm(`Delete WhatsApp template "${tmpl.name}"?`)) return;
    try {
      await marketingHttp.delete(`/templates/${tmpl._id}`);
      setBanner({ type: 'success', text: 'WhatsApp template deleted.' });
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to delete template') });
    }
  };

  const handleTestTemplate = async (tmpl) => {
    const phone = testTargetPhone.trim() || window.prompt('Enter 10+ digit WhatsApp number for live test dispatch:');
    if (!phone) return;
    setTestTargetPhone(phone);
    setTestingId(tmpl._id);
    setBanner({ type: 'info', text: `Sending test WhatsApp message using "${tmpl.wa_template_name}" to ${phone}...` });
    try {
      const res = await marketingHttp.post(`/templates/${tmpl._id}/test`, { test_target: phone });
      const data = res.data || {};
      if (data.success) {
        setBanner({ type: 'success', text: `WhatsApp test sent to ${phone} (MessageId: ${data.messageId})` });
      } else {
        setBanner({ type: 'error', text: `WhatsApp Test FAILED [${data.errorCode || 'META_ERROR'}]: ${data.error}` });
      }
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'WhatsApp template test failed') });
    } finally {
      setTestingId(null);
    }
  };

  const handleSyncFromMeta = async () => {
    setSyncingMeta(true);
    setBanner({ type: 'info', text: 'Syncing WhatsApp templates & live approval statuses from Meta...' });
    try {
      const res = await marketingHttp.post('/templates/sync-meta');
      const d = res.data || {};
      if (d.success) {
        setBanner({ type: 'success', text: `Synced ${d.totalMetaTemplates} Meta templates (${d.created} new, ${d.updated} updated).` });
        await loadTemplates();
      } else {
        setBanner({ type: 'error', text: d.error || 'Meta sync failed' });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Meta template sync failed') });
    } finally {
      setSyncingMeta(false);
    }
  };

  const handleSuggestTranslation = async () => {
    const wa = modalFormData.customCreative?.whatsapp || {};
    if (!wa.body?.trim()) {
      setBanner({ type: 'error', text: 'Pehle template body text likhein, fir translate karein.' });
      return;
    }
    if (!modalFormData.language || modalFormData.language.startsWith('en')) {
      setBanner({ type: 'info', text: 'Pehle koi regional language (Hindi, Gujarati, Marathi, etc.) select karein.' });
      return;
    }
    setTranslating(true);
    try {
      const res = await marketingHttp.post('/templates/suggest-translation', {
        body_text: wa.body,
        target_language: modalFormData.language,
        button_texts: (wa.buttons || []).map((b) => b.text || '')
      });
      const d = res.data || {};
      if (d.success) {
        setModalFormData((prev) => ({
          ...prev,
          customCreative: {
            ...prev.customCreative,
            whatsapp: {
              ...(prev.customCreative?.whatsapp || {}),
              body: d.translatedBody || wa.body,
              buttons: (wa.buttons || []).map((b, i) => ({
                ...b,
                text: d.translatedButtons?.[i] || b.text
              }))
            }
          }
        }));
        const warnNote = Array.isArray(d.buttonWarnings) && d.buttonWarnings.length > 0
          ? ` (Note: ${d.buttonWarnings.join('; ')})`
          : '';
        setBanner({ type: d.buttonWarnings?.length ? 'info' : 'success', text: `${d.languageLabel} me translation suggest ho gaya hai — review/edit karke Save & Submit to Meta karein.${warnNote}` });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Translation suggestion failed') });
    } finally {
      setTranslating(false);
    }
  };

  const handleSubmitToMeta = async (tmpl) => {
    setSubmittingId(tmpl._id);
    setBanner({ type: 'info', text: `Submitting "${tmpl.wa_template_name || tmpl.name}" directly to Meta for approval...` });
    try {
      const res = await marketingHttp.post(`/templates/${tmpl._id}/submit-meta`);
      const d = res.data || {};
      if (d.success) {
        setBanner({ type: 'success', text: `Submitted "${d.name}" to Meta! Live status: ${d.status}.` });
        await loadTemplates();
      } else {
        setBanner({ type: 'error', text: `Meta Submit Failed [${d.errorCode || 'META_ERROR'}]: ${d.error}` });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Meta template submit failed') });
    } finally {
      setSubmittingId(null);
    }
  };

  const handleExportTemplatesJson = () => {
    const exportList = templates.map((t) => ({
      name: t.name,
      channel: 'whatsapp',
      purpose: t.purpose,
      sub_heading: t.sub_heading,
      type: t.type,
      wa_template_name: t.wa_template_name,
      language: t.language,
      category: t.category,
      wa_status: t.wa_status,
      meta_template_id: t.meta_template_id || null,
      header_type: t.header_type || 'NONE',
      header_text: t.header_text || '',
      header_media_url: t.header_media_url || '',
      body_text: t.body_text || '',
      footer_text: t.footer_text || '',
      buttons: t.buttons || [],
      is_active: t.is_active !== false
    }));
    const blob = new Blob([JSON.stringify(exportList, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solarkits_whatsapp_templates_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBanner({ type: 'success', text: `Exported ${exportList.length} WhatsApp templates as JSON!` });
  };

  const handleImportTemplatesJson = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      let imported = 0;
      for (const item of list) {
        if (!item?.name && !item?.wa_template_name) continue;
        await marketingHttp.post('/templates', {
          ...item,
          channel: 'whatsapp'
        });
        imported += 1;
      }
      setBanner({ type: 'success', text: `Imported ${imported} WhatsApp templates into this database! Click "Sync from Meta" to verify live Meta statuses.` });
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Invalid JSON file or import failed') });
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaWhatsapp className="w-3.5 h-3.5" />
            <span>Meta Cloud Message Templates</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">WhatsApp Message Templates</h1>
          <p className="text-sm text-slate-500">Create, edit, approve internally, and test live WhatsApp templates stored in MongoDB.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportTemplatesJson}
            disabled={templates.length === 0}
            className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FaDownload /> Export JSON
          </button>
          <label className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <FaUpload /> Import JSON
            <input type="file" accept=".json,application/json" onChange={handleImportTemplatesJson} className="hidden" />
          </label>
          <button
            type="button"
            disabled={syncingMeta}
            onClick={handleSyncFromMeta}
            className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <FaSync className={syncingMeta ? 'animate-spin' : ''} /> {syncingMeta ? 'Syncing...' : 'Sync from Meta'}
          </button>
          <button
            onClick={openCreateModal}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md shadow-emerald-500/20"
          >
            <FaPlus /> Design New Meta Template
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-sm font-semibold flex items-center gap-2 ${banner.type === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            : banner.type === 'info'
              ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
              : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
        >
          {banner.type === 'error' ? <FaExclamationTriangle className="shrink-0" /> : <FaCheckCircle className="shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-400 py-10 text-center">Loading WhatsApp templates from MongoDB...</div>
      ) : templates.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-10 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
          <div className="text-sm font-bold text-slate-600 dark:text-slate-300">No WhatsApp templates saved yet</div>
          <p className="text-xs text-slate-500">Design a Meta template matching your Meta Business Manager approved template name & variables.</p>
          <button onClick={openCreateModal} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            + Create First WhatsApp Template
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
              <select
                value={purposeFilter}
                onChange={(e) => { setPurposeFilter(e.target.value); setSelectedIdx(0); }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
              >
                <option value="">All Purposes ({templates.length})</option>
                {availablePurposes.map((p) => (
                  <option key={p.purpose_id} value={p.purpose_id}>{p.label}</option>
                ))}
              </select>
              <select
                value={subHeadingFilter}
                onChange={(e) => { setSubHeadingFilter(e.target.value); setSelectedIdx(0); }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
              >
                <option value="">All Sub-Headings</option>
                {subHeadingOptions.map((sh) => (
                  <option key={sh} value={sh}>{sh}</option>
                ))}
              </select>
              <select
                value={languageFilter}
                onChange={(e) => { setLanguageFilter(e.target.value); setSelectedIdx(0); }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
              >
                <option value="">All Languages ({templates.length})</option>
                {languageOptions.map((code) => (
                  <option key={code} value={code}>
                    {regionLabelMap[code] ? `${regionLabelMap[code]} (${code})` : code}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Test phone (e.g. +917777939842)"
                value={testTargetPhone}
                onChange={(e) => setTestTargetPhone(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Saved Templates ({filteredTemplates.length})</div>
            </div>

            <div className="space-y-3">
              {filteredTemplates.map((t, idx) => (
                <div
                  key={t._id}
                  onClick={() => setSelectedIdx(idx)}
                  className={`p-5 rounded-3xl border transition-all cursor-pointer ${selectedIdx === idx
                    ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/30 shadow-md ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                    }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
                        {purposeLabelMap[t.purpose] || t.purpose || 'General'}
                      </span>
                      {t.sub_heading && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700">
                          {t.sub_heading}
                        </span>
                      )}
                    </div>
                    <span
                      title={t.meta_template_id ? `Meta ID: ${t.meta_template_id}` : 'Not submitted to Meta yet'}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${t.wa_status === 'APPROVED' && t.meta_template_id
                        ? 'bg-emerald-100 text-emerald-800'
                        : t.wa_status === 'PENDING'
                          ? 'bg-blue-100 text-blue-800'
                          : t.wa_status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                    >
                      <FaCheckCircle className="w-2.5 h-2.5" />
                      {t.wa_status === 'APPROVED' && t.meta_template_id
                        ? 'APPROVED (Meta)'
                        : t.wa_status === 'PENDING'
                          ? 'PENDING (Meta)'
                          : t.wa_status === 'REJECTED'
                            ? 'REJECTED'
                            : 'DRAFT (Not on Meta)'}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] font-bold text-slate-400 mb-1">{t.wa_template_name || t.name}</div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">{t.name}</h3>
                  <p className="text-xs text-slate-500 line-clamp-2 mb-3">{t.body_text}</p>
                  {t.rejection_reason && <p className="text-[11px] text-rose-600 mb-1">Meta Rejection: {t.rejection_reason}</p>}
                  {t.last_error && (
                    <p className="text-[11px] text-rose-600 mb-2">
                      {t.last_error_source === 'submit' ? 'Last Meta Submit Error:' : 'Last Test Error:'} {t.last_error}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
                    {!(t.wa_status === 'APPROVED' && t.meta_template_id) && (
                      <button
                        type="button"
                        disabled={submittingId === t._id}
                        onClick={() => handleSubmitToMeta(t)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <FaCloudUploadAlt className="w-3.5 h-3.5" /> {submittingId === t._id ? 'Submitting...' : 'Submit to Meta'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={testingId === t._id}
                      onClick={() => handleTestTemplate(t)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FaPaperPlane className="w-3 h-3" /> {testingId === t._id ? '...' : 'Test'}
                    </button>
                    <button type="button" onClick={() => openEditModal(t)} className="p-1.5 text-slate-400 hover:text-indigo-600 cursor-pointer"><FaEdit /></button>
                    <button type="button" onClick={() => handleDelete(t)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"><FaTrash /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {curr && (
            <div className="lg:col-span-5">
              <div className="sticky top-6 space-y-3">
                <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-800 p-2 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 ml-2">Preview Mode:</span>
                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl">
                    <button type="button" onClick={() => setPreviewDevice('mobile')} className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${previewDevice === 'mobile' ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}>
                      <FaMobileAlt /> Mobile
                    </button>
                    <button type="button" onClick={() => setPreviewDevice('desktop')} className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${previewDevice === 'desktop' ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}>
                      <FaDesktop /> Desktop
                    </button>
                  </div>
                </div>

                <div className={`mx-auto transition-all ${previewDevice === 'mobile' ? 'w-[320px]' : 'w-full'}`}>
                  <div className={`border-4 border-slate-800 bg-slate-900 p-3 shadow-2xl ${previewDevice === 'mobile' ? 'rounded-[42px]' : 'rounded-2xl'}`}>
                    {previewDevice === 'mobile' && <div className="w-28 h-4 bg-slate-800 rounded-b-xl mx-auto mb-2"></div>}
                    <div className="bg-[#075E54] text-white p-3 rounded-2xl flex items-center gap-2 mb-3">
                      <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs">SK</div>
                      <div>
                        <div className="text-xs font-bold leading-tight">SolarKits B2B Official</div>
                        <div className="text-[10px] text-emerald-200">WhatsApp Business Account</div>
                      </div>
                    </div>

                    <div className="bg-[#e5ddd5] dark:bg-[#0b141a] rounded-2xl p-3 min-h-[360px] flex flex-col justify-end text-xs">
                      <div className="bg-[#DCF8C6] dark:bg-[#005c4b] rounded-2xl p-3 shadow-md space-y-2">
                        {curr.header_type === 'IMAGE' && curr.header_media_url && (
                          <div className="rounded-xl overflow-hidden h-28 bg-slate-200">
                            <img src={curr.header_media_url} alt="Header" className="w-full h-full object-cover" />
                          </div>
                        )}
                        <div className="text-[11px] whitespace-pre-line leading-relaxed text-slate-800 dark:text-slate-100">
                          {(curr.body_text || '')
                            .replace(/\{\{\s*(1|name)\s*\}\}/gi, 'Aarav Patel')
                            .replace(/\{\{\s*(2|kit_name)\s*\}\}/gi, '3 kW Commercial Kit')
                            .replace(/\{\{\s*(3|campaign_price|price)\s*\}\}/gi, '₹1,35,000')}
                        </div>
                        {curr.footer_text && <div className="text-[9px] text-slate-500 border-t border-black/10 pt-1">{curr.footer_text}</div>}
                        {curr.buttons?.length > 0 && (
                          <div className="pt-1 space-y-1.5 border-t border-black/10">
                            {curr.buttons.map((b, i) => (
                              <div key={i} className="py-1.5 px-3 rounded-xl bg-white dark:bg-slate-800 text-emerald-700 font-bold text-[11px] text-center">
                                {b.text}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-center text-[10px] text-slate-400 mt-2 font-mono truncate">
                      Meta Template: {curr.wa_template_name}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {showBuilderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-5xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <FaWhatsapp className="text-emerald-600" /> {editingId ? 'Edit WhatsApp Template' : 'WhatsApp Template Studio'}
                </h3>
                <p className="text-xs text-slate-500">Ensure the Meta template name matches your approved WhatsApp Manager template.</p>
              </div>
              <button type="button" onClick={() => setShowBuilderModal(false)} className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer">
                <FaTimes />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Display Name *</label>
                <input type="text" value={modalFormData.templateDisplayName} onChange={(e) => setModalFormData({ ...modalFormData, templateDisplayName: e.target.value })} placeholder="e.g. PM Surya Ghar DCR WhatsApp Alert" className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Campaign Purpose *</label>
                <select
                  value={modalFormData.purpose || 'product_promotion'}
                  onChange={(e) => {
                    const nextP = e.target.value;
                    const pDoc = availablePurposes.find((p) => p.purpose_id === nextP);
                    const nextSub = pDoc?.default_sub_heading || modalFormData.sub_heading;
                    setModalFormData((prev) => applyWaContextualPreset(nextP, nextSub, prev));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {availablePurposes.map((p) => (
                    <option key={p.purpose_id} value={p.purpose_id}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600">Sub-Heading / Theme *</label>
                  <button
                    type="button"
                    onClick={() => setModalFormData((prev) => applyWaContextualPreset(prev.purpose, prev.sub_heading, prev, true))}
                    className="text-[10px] font-bold text-emerald-600 hover:underline cursor-pointer"
                  >
                    Auto-Fill Content
                  </button>
                </div>
                <select
                  value={modalFormData.sub_heading || 'Marketing & Promotional'}
                  onChange={(e) => setModalFormData((prev) => applyWaContextualPreset(prev.purpose, e.target.value, prev))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {subHeadingOptions.map((sh) => (
                    <option key={sh} value={sh}>{sh}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Meta Template Name (snake_case) *</label>
                {(() => {
                  const nm = modalFormData.waTemplateName || '';
                  const badSnake = Boolean(nm) && !/^[a-z0-9_]+$/.test(nm);
                  const lang = modalFormData.language || 'en_US';
                  const dupExists = Boolean(nm) && templates.some((t) => t._id !== editingId && t.wa_template_name === nm && (t.language || 'en_US') === lang);
                  return (
                    <>
                      <input
                        type="text"
                        value={nm}
                        onChange={(e) => setModalFormData({ ...modalFormData, waTemplateName: e.target.value })}
                        placeholder="e.g. solarkits_5kw_promo"
                        className={`w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-900 text-xs font-mono outline-none ${badSnake || dupExists ? 'border-rose-500 ring-2 ring-rose-500/20' : 'border-slate-300 dark:border-slate-700'
                          }`}
                      />
                      {badSnake && <p className="text-[10px] font-semibold text-rose-600 mt-1">Sirf lowercase (a-z), numbers (0-9) aur _ allowed hai.</p>}
                      {!badSnake && dupExists && <p className="text-[10px] font-semibold text-rose-600 mt-1">Ye naam ({lang}) pehle se maujood hai — unique naam daalein.</p>}
                    </>
                  );
                })()}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Category</label>
                <select value={modalFormData.category} onChange={(e) => setModalFormData({ ...modalFormData, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold">
                  <option value="MARKETING">MARKETING</option>
                  <option value="UTILITY">UTILITY</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600">Region / Language *</label>
                  <button
                    type="button"
                    disabled={translating}
                    onClick={handleSuggestTranslation}
                    className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {translating ? 'Translating...' : '✨ Suggest Translation'}
                  </button>
                </div>
                <select
                  value={modalFormData.language || 'en_US'}
                  onChange={(e) => setModalFormData({ ...modalFormData, language: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {REGION_LANGUAGES.map((rl) => (
                    <option key={rl.code} value={rl.code}>{rl.label} ({rl.code})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 text-[11px]">
              <label className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFillOnSwitch}
                  onChange={(e) => setAutoFillOnSwitch(e.target.checked)}
                  className="accent-emerald-600"
                />
                Auto-load matching banner media, copy &amp; WhatsApp buttons when Purpose or Sub-Heading changes
              </label>
            </div>

            <DynamicGroupDataPanel
              panelMode={typeof window !== 'undefined' && window.location.pathname.includes('lead-marketing') ? 'lead_marketing' : 'epc_marketing'}
              channel="whatsapp"
              value={modalFormData.dynamic_data_config}
              onChange={(nextCfg) => setModalFormData((prev) => ({ ...prev, dynamic_data_config: nextCfg }))}
              waTemplateBody={modalFormData.customCreative?.whatsapp?.body || ''}
              onApplyTitle={(titleText) => setModalFormData((prev) => {
                const prevWa = prev.customCreative?.whatsapp || {};
                const curBody = prevWa.body || '';
                const nextBody = curBody.startsWith(`*${titleText}*`) ? curBody : `*${titleText}*\n\n${curBody}`;
                return {
                  ...prev,
                  customCreative: { ...(prev.customCreative || {}), whatsapp: { ...prevWa, body: nextBody } }
                };
              })}
              onInsertToken={(tok) => setBanner({ type: 'info', text: `Copied token ${tok} — paste where needed (use {{1}}, {{2}} for Meta-approved templates).` })}
            />

            <WhatsAppStudio
              formData={modalFormData}
              setFormData={setModalFormData}
              selectedKitObjects={[]}
              purpose={modalFormData.purpose}
              subHeading={modalFormData.sub_heading}
              purposeConfigs={purposeConfigs}
              subHeadingCatalog={subHeadingCatalog}
              platformProfile={platformProfile}
            />

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setShowBuilderModal(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={saving} onClick={handleSaveTemplate} className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                {saving ? 'Saving...' : editingId ? 'Update WhatsApp Template' : 'Save WhatsApp Template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
