import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FaArrowDown,
  FaArrowUp,
  FaCheck,
  FaCopy,
  FaDatabase,
  FaEnvelope,
  FaEye,
  FaInfoCircle,
  FaLayerGroup,
  FaPlus,
  FaSync,
  FaTrash,
  FaWhatsapp
} from 'react-icons/fa';
import { marketingHttp } from '../services/marketingApi';

export const DEFAULT_DYNAMIC_DATA_CONFIG = {
  enabled: false,
  user_configured: false,
  source_panel: 'epc_marketing',
  group_ids: [],
  group_names: [],
  segment_ids: [],
  use_group_name_as_title: false,
  title_override: '',
  include_in_email: true,
  include_table_card: false,
  include_in_whatsapp: false,
  columns: [],
  wa_variable_mappings: []
};

const slugifyKey = (raw = '') =>
  String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const humanizeKey = (key = '') =>
  String(key || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const isNonEmpty = (v) => v !== undefined && v !== null && String(v).trim() !== '';

const extractWaTokens = (body = '') => {
  const seen = new Set();
  const list = [];
  const regex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let match;
  while ((match = regex.exec(String(body || ''))) !== null) {
    const token = match[1];
    if (!seen.has(token)) {
      seen.add(token);
      list.push(token);
    }
  }
  return list;
};

const normalizeConfig = (raw, panelMode, channel) => {
  const base = {
    ...DEFAULT_DYNAMIC_DATA_CONFIG,
    source_panel: panelMode || 'epc_marketing',
    include_in_email: channel !== 'whatsapp',
    include_in_whatsapp: channel === 'whatsapp'
  };
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    source_panel: raw.source_panel || panelMode || 'epc_marketing',
    group_ids: Array.isArray(raw.group_ids) ? raw.group_ids : [],
    group_names: Array.isArray(raw.group_names) ? raw.group_names : [],
    segment_ids: Array.isArray(raw.segment_ids) ? raw.segment_ids : [],
    columns: Array.isArray(raw.columns) ? raw.columns : [],
    wa_variable_mappings: Array.isArray(raw.wa_variable_mappings) ? raw.wa_variable_mappings : []
  };
};

export default function DynamicGroupDataPanel({
  panelMode = 'epc_marketing',
  value = null,
  onChange,
  channel = 'both',
  selectedGroupIds = [],
  selectedGroupNames = [],
  selectedSegmentIds = [],
  waTemplateBody = '',
  onInsertToken = null,
  onApplyTitle = null,
  onPreviewChange = null
}) {
  const cfg = useMemo(() => normalizeConfig(value, panelMode, channel), [value, panelMode, channel]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [apiData, setApiData] = useState(null);
  const [copiedToken, setCopiedToken] = useState('');
  const [sampleIdx, setSampleIdx] = useState(0);
  const [customKey, setCustomKey] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [customFallback, setCustomFallback] = useState('');
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [tokenTab, setTokenTab] = useState('uploaded');

  const emitChange = useCallback(
    (patch) => {
      if (typeof onChange !== 'function') return;
      onChange({
        ...cfg,
        ...patch,
        source_panel: panelMode || cfg.source_panel || 'epc_marketing',
        user_configured: true
      });
    },
    [cfg, onChange, panelMode]
  );

  // Merge caller-supplied groups/segments with any saved picker selections
  const effectiveGroupIds = useMemo(() => {
    const ext = Array.isArray(selectedGroupIds) ? selectedGroupIds.map(String).filter(Boolean) : [];
    return ext.length > 0 ? ext : (cfg.group_ids || []).map(String).filter(Boolean);
  }, [selectedGroupIds, cfg.group_ids]);

  const effectiveGroupNames = useMemo(() => {
    const ext = Array.isArray(selectedGroupNames) ? selectedGroupNames.map(String).filter(Boolean) : [];
    return ext.length > 0 ? ext : (cfg.group_names || []).map(String).filter(Boolean);
  }, [selectedGroupNames, cfg.group_names]);

  const effectiveSegmentIds = useMemo(() => {
    const ext = Array.isArray(selectedSegmentIds) ? selectedSegmentIds.map(String).filter(Boolean) : [];
    return ext.length > 0 ? ext : (cfg.segment_ids || []).map(String).filter(Boolean);
  }, [selectedSegmentIds, cfg.segment_ids]);

  const hasExternalSelection =
    (Array.isArray(selectedGroupIds) && selectedGroupIds.length > 0) ||
    (Array.isArray(selectedGroupNames) && selectedGroupNames.length > 0) ||
    (Array.isArray(selectedSegmentIds) && selectedSegmentIds.length > 0);

  const queryKey = `${panelMode}|${effectiveGroupIds.join(',')}|${effectiveGroupNames.join(',')}|${effectiveSegmentIds.join(',')}`;
  const lastFetchedRef = useRef('');

  const fetchDynamicVars = useCallback(
    async (force = false) => {
      if (!force && lastFetchedRef.current === queryKey && apiData) return;
      setLoading(true);
      setError('');
      try {
        const params = {
          panel: panelMode || 'epc_marketing',
          include_samples: 'true'
        };
        if (effectiveGroupIds.length > 0) params.group_ids = effectiveGroupIds.join(',');
        if (effectiveGroupNames.length > 0) params.group_names = effectiveGroupNames.join(',');
        if (effectiveSegmentIds.length > 0) params.segment_ids = effectiveSegmentIds.join(',');
        const res = await marketingHttp.get('/dynamic-variables', { params });
        const data = res?.data?.data || res?.data || null;
        setApiData(data);
        setSampleIdx(0);
        const hasUploaded = Array.isArray(data?.categories?.uploaded_fields) && data.categories.uploaded_fields.length > 0;
        if (!hasUploaded) setTokenTab((prev) => (prev === 'uploaded' ? 'standard' : prev));
        else setTokenTab('uploaded');
        lastFetchedRef.current = queryKey;
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || 'Failed to load dynamic group fields');
      } finally {
        setLoading(false);
      }
    },
    [panelMode, effectiveGroupIds, effectiveGroupNames, effectiveSegmentIds, queryKey, apiData]
  );

  // Fetch metadata whenever enabled or selection changes while enabled
  useEffect(() => {
    if (!cfg.enabled) return;
    fetchDynamicVars(false);
  }, [cfg.enabled, queryKey, fetchDynamicVars]);

  // All discovered fields flattened for dropdowns & restore bar
  const uploadedFields = useMemo(() => apiData?.categories?.uploaded_fields || [], [apiData]);
  const standardFields = useMemo(() => apiData?.categories?.standard || [], [apiData]);
  const groupFields = useMemo(() => apiData?.categories?.group || [], [apiData]);
  const campaignFields = useMemo(() => apiData?.categories?.campaign || [], [apiData]);

  const fieldMetaByKey = useMemo(() => {
    const map = new Map();
    [...groupFields, ...uploadedFields, ...standardFields, ...campaignFields].forEach((f) => {
      if (f && f.key) map.set(f.key, f);
    });
    return map;
  }, [groupFields, uploadedFields, standardFields, campaignFields]);

  const activeColumnKeySet = useMemo(
    () => new Set((cfg.columns || []).map((c) => slugifyKey(c.key))),
    [cfg.columns]
  );

  const removedOrAvailableFields = useMemo(() => {
    const candidates = [...uploadedFields, ...standardFields.filter((f) => !['email', 'phone'].includes(f.key))];
    const seen = new Set();
    const skipAliases = new Set(['state', 'district']);
    return candidates.filter((f) => {
      const k = slugifyKey(f.key);
      if (!k || seen.has(k) || activeColumnKeySet.has(k) || (skipAliases.has(k) && seen.has(`${k}_name`))) return false;
      if (k === 'state' && candidates.some((x) => slugifyKey(x.key) === 'state_name')) return false;
      if (k === 'district' && candidates.some((x) => slugifyKey(x.key) === 'district_name')) return false;
      seen.add(k);
      return true;
    });
  }, [uploadedFields, standardFields, activeColumnKeySet]);

  const sampleRecords = useMemo(() => apiData?.sample_records || [], [apiData]);
  const activeSample = sampleRecords[sampleIdx]?.values || null;
  const detectedTitle = apiData?.group_title || effectiveGroupNames[0] || '';

  const showEmailControls = channel === 'email' || channel === 'both';
  const showWaControls = channel === 'whatsapp' || channel === 'both';

  // Detect WhatsApp template placeholders ({{1}}, {{2}}, {{name}}, etc.)
  const waTokens = useMemo(() => (showWaControls ? extractWaTokens(waTemplateBody) : []), [showWaControls, waTemplateBody]);
  const numericWaTokens = useMemo(() => waTokens.filter((t) => /^\d+$/.test(t)), [waTokens]);

  // Handlers
  const handleToggleMaster = () => {
    const nextEnabled = !cfg.enabled;
    emitChange({
      enabled: nextEnabled,
      include_in_email: nextEnabled ? (showEmailControls ? (cfg.include_in_email ?? true) : false) : cfg.include_in_email,
      include_in_whatsapp: nextEnabled ? (showWaControls ? (channel === 'whatsapp' ? true : Boolean(cfg.include_in_whatsapp)) : false) : cfg.include_in_whatsapp
    });
  };

  const handleSelectPickerGroup = (val) => {
    if (!val) {
      emitChange({ group_ids: [], group_names: [] });
      return;
    }
    const found = (apiData?.available_groups || []).find((g) => String(g._id) === String(val));
    if (found) {
      emitChange({
        group_ids: [String(found._id)],
        group_names: [found.name],
        title_override: cfg.title_override || found.display_title || found.name || ''
      });
    }
  };

  const handleSelectPickerSegment = (val) => {
    if (!val) {
      emitChange({ segment_ids: [] });
      return;
    }
    const found = (apiData?.available_segments || []).find((s) => String(s._id) === String(val));
    emitChange({
      segment_ids: [String(val)],
      ...(found && !cfg.title_override ? { title_override: found.name } : {})
    });
  };

  const handleLoadDetectedColumns = () => {
    const existingKeys = new Set((cfg.columns || []).map((c) => slugifyKey(c.key)));
    const nextCols = [...(cfg.columns || [])];
    const source = uploadedFields.length > 0 ? uploadedFields : standardFields.filter((f) => ['company_name', 'state_name', 'district_name', 'kit_capacity_kw'].includes(f.key));
    source.forEach((f) => {
      const k = slugifyKey(f.key);
      if (!k || existingKeys.has(k)) return;
      existingKeys.add(k);
      nextCols.push({
        key: k,
        label: f.label || humanizeKey(k),
        selected: true,
        fallback: '',
        order: nextCols.length
      });
    });
    emitChange({ columns: nextCols.map((c, idx) => ({ ...c, order: idx })) });
  };

  const handleAddColumn = (fieldObj) => {
    const k = slugifyKey(fieldObj.key);
    if (!k || activeColumnKeySet.has(k)) return;
    const nextCols = [
      ...(cfg.columns || []),
      {
        key: k,
        label: String(fieldObj.label || humanizeKey(k)).trim(),
        selected: true,
        fallback: String(fieldObj.fallback || '').trim(),
        order: (cfg.columns || []).length
      }
    ];
    emitChange({ columns: nextCols.map((c, idx) => ({ ...c, order: idx })) });
  };

  const handleAddCustomColumn = () => {
    const k = slugifyKey(customKey || customLabel);
    if (!k) return;
    handleAddColumn({
      key: k,
      label: customLabel.trim() || humanizeKey(k),
      fallback: customFallback.trim()
    });
    setCustomKey('');
    setCustomLabel('');
    setCustomFallback('');
    setShowAddCustom(false);
  };

  const handleUpdateColumn = (idx, patch) => {
    const nextCols = (cfg.columns || []).map((c, i) => (i === idx ? { ...c, ...patch } : c));
    emitChange({ columns: nextCols });
  };

  const handleMoveColumn = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= (cfg.columns || []).length) return;
    const nextCols = [...(cfg.columns || [])];
    const [item] = nextCols.splice(idx, 1);
    nextCols.splice(target, 0, item);
    emitChange({ columns: nextCols.map((c, i) => ({ ...c, order: i })) });
  };

  const handleRemoveColumn = (idx) => {
    const nextCols = (cfg.columns || []).filter((_, i) => i !== idx).map((c, i) => ({ ...c, order: i }));
    emitChange({ columns: nextCols });
  };

  const handleSetAllSelected = (val) => {
    const nextCols = (cfg.columns || []).map((c) => ({ ...c, selected: val }));
    emitChange({ columns: nextCols });
  };

  const handleTokenClick = (key) => {
    const token = `{{${key}}}`;
    if (typeof onInsertToken === 'function') {
      onInsertToken(token);
    }
    try {
      navigator.clipboard?.writeText(token);
    } catch {
      // Clipboard optional in non-HTTPS contexts
    }
    setCopiedToken(key);
    setTimeout(() => setCopiedToken((prev) => (prev === key ? '' : prev)), 1500);
  };

  const handleUpdateWaMapping = (posNum, patch) => {
    const existing = Array.isArray(cfg.wa_variable_mappings) ? [...cfg.wa_variable_mappings] : [];
    const idx = existing.findIndex((m) => Number(m.position) === Number(posNum));
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], ...patch, position: Number(posNum) };
    } else {
      existing.push({
        position: Number(posNum),
        key: '',
        label: '',
        fallback: '',
        ...patch
      });
    }
    existing.sort((a, b) => Number(a.position) - Number(b.position));
    emitChange({ wa_variable_mappings: existing });
  };

  const selectedCols = useMemo(
    () =>
      (cfg.columns || [])
        .filter((c) => c && c.key && c.selected !== false)
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0)),
    [cfg.columns]
  );

  // Build preview values
  const previewTitle = cfg.use_group_name_as_title
    ? String(cfg.title_override || activeSample?.group_title || activeSample?.group_name || detectedTitle || '').trim()
    : '';

  const previewRows = useMemo(
    () =>
      selectedCols
        .map((col) => {
          const meta = fieldMetaByKey.get(slugifyKey(col.key));
          const val = activeSample
            ? (isNonEmpty(activeSample[col.key]) ? activeSample[col.key] : (isNonEmpty(activeSample[slugifyKey(col.key)]) ? activeSample[slugifyKey(col.key)] : col.fallback))
            : (meta?.sample_value || col.fallback || `[${col.label || col.key}]`);
          if (!isNonEmpty(val)) return null;
          return { label: col.label || humanizeKey(col.key), value: String(val).trim() };
        })
        .filter(Boolean),
    [selectedCols, activeSample, fieldMetaByKey]
  );

  // Sync rendered preview & real Row sample values into parent so EmailStudio inserts
  // inline {{variable}} chips & live-resolves them directly inside the Email Body!
  useEffect(() => {
    if (typeof onPreviewChange !== 'function') return;
    if (!cfg.enabled) {
      onPreviewChange(null);
      return;
    }
    const fallbacks = {};
    (cfg.columns || []).forEach((c) => {
      if (c?.key && isNonEmpty(c.fallback)) {
        fallbacks[slugifyKey(c.key)] = String(c.fallback).trim();
      }
    });
    const tokens = [
      { key: 'group_title', label: 'Group Title', sample: previewTitle || detectedTitle || '' },
      ...selectedCols.map((c) => {
        const meta = fieldMetaByKey.get(slugifyKey(c.key));
        const val = activeSample
          ? (isNonEmpty(activeSample[c.key]) ? activeSample[c.key] : (isNonEmpty(activeSample[slugifyKey(c.key)]) ? activeSample[slugifyKey(c.key)] : c.fallback))
          : (meta?.sample_value || c.fallback || '');
        return { key: slugifyKey(c.key), label: c.label || humanizeKey(c.key), sample: val ? String(val).trim() : '' };
      })
    ];
    onPreviewChange({
      enabled: true,
      includeTableCard: Boolean(cfg.include_table_card && cfg.include_in_email !== false),
      title: previewTitle,
      rows: previewRows,
      sampleValues: {
        ...(activeSample || {}),
        group_title: previewTitle || detectedTitle || activeSample?.group_title || ''
      },
      fallbacks,
      tokens
    });
  }, [cfg.enabled, cfg.include_in_email, cfg.include_table_card, cfg.columns, previewTitle, previewRows, activeSample, detectedTitle, selectedCols, fieldMetaByKey, onPreviewChange]);

  const mappableFields = useMemo(() => {
    const out = [...groupFields, ...uploadedFields, ...standardFields, ...campaignFields];
    const seen = new Set();
    return out.filter((f) => {
      if (!f?.key || seen.has(f.key)) return false;
      seen.add(f.key);
      return true;
    });
  }, [groupFields, uploadedFields, standardFields, campaignFields]);

  const tokenListForActiveTab =
    tokenTab === 'group'
      ? groupFields
      : tokenTab === 'standard'
        ? standardFields
        : tokenTab === 'campaign'
          ? campaignFields
          : uploadedFields;

  return (
    <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-800/70 bg-gradient-to-br from-indigo-50/40 via-white to-slate-50/60 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/20 overflow-hidden">
      {/* Master Header / Optional Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-indigo-100/80 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${cfg.enabled ? 'bg-indigo-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
            <FaDatabase className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                Optional: Group Title &amp; Uploaded Data Columns
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                  cfg.enabled
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {cfg.enabled ? `ON • ${selectedCols.length} col${selectedCols.length === 1 ? '' : 's'}` : 'OFF — Normal Message'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {cfg.enabled
                ? 'Choose which bulk-uploaded columns & group title appear in Email / WhatsApp. Remove or clear all anytime.'
                : 'Leave OFF to send normal messages exactly as before. Turn ON to attach group title & uploaded CSV/Excel fields.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          onClick={handleToggleMaster}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
            cfg.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition ${
              cfg.enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Expanded Controls when ON */}
      {cfg.enabled && (
        <div className="p-4 space-y-4">
          {error && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Simple 3-Step Visual Guide */}
          <div className="px-3 py-2 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/60 text-[11px] text-blue-900 dark:text-blue-200 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-extrabold">Kaise use karein:</span>
            <span><strong>1.</strong> Group chunein</span>
            <span>→ <strong>2.</strong> Neeche <code>+</code> button se columns add / tick karein</span>
            <span>→ <strong>3.</strong> Live Preview dekh kar Save karein</span>
          </div>

          {/* 1. Source Group / Segment Selector & Refresh */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            {hasExternalSelection ? (
              <div className="md:col-span-9 p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 flex flex-wrap items-center gap-1.5 text-[11px]">
                <FaLayerGroup className="text-indigo-600 shrink-0" />
                <span className="font-bold text-indigo-900 dark:text-indigo-200 mr-1">Synced from Audience:</span>
                {effectiveGroupNames.map((n) => (
                  <span key={`gn_${n}`} className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-semibold text-indigo-700 dark:text-indigo-300">
                    {n}
                  </span>
                ))}
                {(apiData?.selected_segments || []).map((s) => (
                  <span key={`sg_${s._id}`} className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-teal-200 dark:border-teal-700 font-semibold text-teal-700 dark:text-teal-300">
                    Seg: {s.name}
                  </span>
                ))}
                {effectiveGroupNames.length === 0 && (apiData?.selected_segments || []).length === 0 && (
                  <span className="text-indigo-700/80 dark:text-indigo-300/80">Selected groups loaded</span>
                )}
              </div>
            ) : (
              <>
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Fetch Fields from Group ({panelMode === 'lead_marketing' ? 'Lead Marketing' : 'EPC Marketing'})
                  </label>
                  <select
                    value={(cfg.group_ids && cfg.group_ids[0]) || ''}
                    onChange={(e) => handleSelectPickerGroup(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                  >
                    <option value="">-- Optional: Select uploaded group --</option>
                    {(apiData?.available_groups || []).map((g) => (
                      <option key={g._id} value={g._id}>
                        {g.name} ({g.fields_count > 0 ? `${g.fields_count} custom cols` : 'Standard fields'})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Or Segment CSV Upload
                  </label>
                  <select
                    value={(cfg.segment_ids && cfg.segment_ids[0]) || ''}
                    onChange={(e) => handleSelectPickerSegment(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                  >
                    <option value="">-- Optional: Select CSV segment --</option>
                    {(apiData?.available_segments || []).map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name} ({s.contact_count || 0} contacts • {s.fields_count || 0} fields)
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="md:col-span-3 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => fetchDynamicVars(true)}
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FaSync className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Loading...' : 'Refresh Fields'}
              </button>
            </div>
          </div>

          {/* 2. Group Title Toggle & Channel Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
            <div className="md:col-span-8 space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.use_group_name_as_title)}
                  onChange={(e) =>
                    emitChange({
                      use_group_name_as_title: e.target.checked,
                      title_override: e.target.checked && !cfg.title_override ? detectedTitle : cfg.title_override
                    })
                  }
                  className="accent-indigo-600"
                />
                Use Group Name as Message Title / Heading
              </label>
              {cfg.use_group_name_as_title && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={cfg.title_override || ''}
                    onChange={(e) => emitChange({ title_override: e.target.value })}
                    placeholder={detectedTitle ? `Auto: ${detectedTitle}` : 'Editable title (blank = auto group name)'}
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                  />
                  {typeof onApplyTitle === 'function' && (cfg.title_override || detectedTitle) && (
                    <button
                      type="button"
                      onClick={() => onApplyTitle(cfg.title_override || detectedTitle)}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Apply to Subject / Heading
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="md:col-span-4 flex flex-col justify-center gap-1.5 border-t md:border-t-0 md:border-l border-slate-100 dark:border-slate-800 pt-2 md:pt-0 md:pl-3">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Attach Block In</span>
              <div className="flex flex-col gap-1.5 text-xs font-semibold">
                {showEmailControls && (
                  <>
                    <label className="flex items-center gap-1.5 cursor-pointer text-blue-700 dark:text-blue-300">
                      <input
                        type="checkbox"
                        checked={cfg.include_in_email !== false}
                        onChange={(e) => emitChange({ include_in_email: e.target.checked })}
                        className="accent-blue-600"
                      />
                      <FaEnvelope className="w-3 h-3" /> Email Inline Variables
                    </label>
                    {cfg.include_in_email !== false && (
                      <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-500 dark:text-slate-400 pl-4">
                        <input
                          type="checkbox"
                          checked={Boolean(cfg.include_table_card)}
                          onChange={(e) => emitChange({ include_table_card: e.target.checked })}
                          className="accent-slate-600"
                        />
                        Also attach bottom table card (optional)
                      </label>
                    )}
                  </>
                )}
                {showWaControls && (
                  <label className="flex items-center gap-1.5 cursor-pointer text-emerald-700 dark:text-emerald-300">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.include_in_whatsapp)}
                      onChange={(e) => emitChange({ include_in_whatsapp: e.target.checked })}
                      className="accent-emerald-600"
                    />
                    <FaWhatsapp className="w-3 h-3" /> WhatsApp
                  </label>
                )}
              </div>
            </div>
          </div>

          {uploadedFields.length === 0 && (effectiveGroupIds.length > 0 || effectiveGroupNames.length > 0) && !loading && (
            <div className="px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <FaInfoCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Is group ke leads me abhi koi <strong>extra Excel/CSV custom column</strong> saved nahi hai — sirf <strong>Standard fields</strong> (Company Name, Contact Person, State, District, GST, kW) available hain. Custom columns (jaise Subsidy, Scheme, Capacity) tab auto-dikhenge jab aap extra columns wali nayi Excel/CSV upload karenge, ya upar <strong>+ Add Custom</strong> se manually jod sakte hain.
              </span>
            </div>
          )}

          {/* 3. Columns Manager (Select / Edit / Reorder / Remove / Restore / Add Custom) */}
          <div className="rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  Columns to Show ({selectedCols.length} selected of {(cfg.columns || []).length})
                </div>
                <p className="text-[11px] text-slate-500">
                  Uncheck or remove columns you do not want in the message. 0 selected = normal message (no table). Removing never deletes DB data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {uploadedFields.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleLoadDetectedColumns}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
                  >
                    + Load Custom CSV ({uploadedFields.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLoadDetectedColumns}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
                  >
                    + Add Standard Fields (Company, State, District)
                  </button>
                )}
                {(cfg.columns || []).length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSetAllSelected(true)}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllSelected(false)}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      Clear All
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddCustom((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FaPlus className="w-2.5 h-2.5" /> Add Custom
                </button>
              </div>
            </div>

            {showAddCustom && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70">
                <input
                  type="text"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value)}
                  placeholder="Column key (e.g. scheme_name)"
                  className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                />
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Display label (e.g. Scheme)"
                  className="md:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="text"
                  value={customFallback}
                  onChange={(e) => setCustomFallback(e.target.value)}
                  placeholder="Fallback if blank (optional)"
                  className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddCustomColumn}
                  className="md:col-span-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Add Column
                </button>
              </div>
            )}

            {(cfg.columns || []).length === 0 ? (
              <div className="px-3 py-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                No columns added yet. Pick columns from the chips below or click <strong>+ Load Detected</strong> to auto-add uploaded Excel/CSV columns.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 pr-2 w-8">Show</th>
                      <th className="py-1.5 pr-2">Field Key &amp; Fill %</th>
                      <th className="py-1.5 pr-2">Display Label (Editable)</th>
                      <th className="py-1.5 pr-2">Fallback (If Blank)</th>
                      <th className="py-1.5 text-right w-24">Order / Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(cfg.columns || []).map((col, idx) => {
                      const meta = fieldMetaByKey.get(slugifyKey(col.key));
                      const fillRate = meta?.fill_rate;
                      const isLowFill = typeof fillRate === 'number' && fillRate > 0 && fillRate < 60;
                      return (
                        <tr key={`${col.key}_${idx}`} className={col.selected === false ? 'opacity-50' : ''}>
                          <td className="py-1.5 pr-2">
                            <input
                              type="checkbox"
                              checked={col.selected !== false}
                              onChange={(e) => handleUpdateColumn(idx, { selected: e.target.checked })}
                              className="accent-indigo-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-1.5 pr-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                                {`{{${col.key}}}`}
                              </code>
                              {typeof fillRate === 'number' && fillRate > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                    fillRate >= 80
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : isLowFill
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                  title={isLowFill ? 'Many rows are blank — consider adding a fallback value' : 'Percent of scanned rows having this value'}
                                >
                                  {fillRate}%{isLowFill ? ' ⚠' : ''}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="text"
                              value={col.label || ''}
                              onChange={(e) => handleUpdateColumn(idx, { label: e.target.value })}
                              placeholder={humanizeKey(col.key)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                            />
                          </td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="text"
                              value={col.fallback || ''}
                              onChange={(e) => handleUpdateColumn(idx, { fallback: e.target.value })}
                              placeholder="Skip if blank"
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                            />
                          </td>
                          <td className="py-1.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveColumn(idx, -1)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30 cursor-pointer"
                                title="Move Up"
                              >
                                <FaArrowUp className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === cfg.columns.length - 1}
                                onClick={() => handleMoveColumn(idx, 1)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30 cursor-pointer"
                                title="Move Down"
                              >
                                <FaArrowDown className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveColumn(idx)}
                                className="p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/60 text-rose-500 cursor-pointer"
                                title="Remove from this template/campaign (data stays in DB)"
                              >
                                <FaTrash className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Available / Removed Columns Restore Bar */}
            {removedOrAvailableFields.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">
                  Available / Removed Columns — Click + Add to include
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {removedOrAvailableFields.map((f) => (
                    <button
                      key={`avail_${f.key}`}
                      type="button"
                      onClick={() => handleAddColumn(f)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 hover:bg-indigo-100 dark:bg-slate-800 dark:hover:bg-indigo-950/60 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                      title={f.sample_value ? `Sample: ${f.sample_value}` : f.label}
                    >
                      <FaPlus className="w-2 h-2 text-indigo-600" />
                      <span>{f.label || humanizeKey(f.key)}</span>
                      {typeof f.fill_rate === 'number' && f.fill_rate > 0 && (
                        <span className="text-[9px] text-slate-400">{f.fill_rate}%</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 4. Meta WhatsApp Positional Variable Mapper ({{1}}, {{2}}, ...) */}
          {showWaControls && numericWaTokens.length > 0 && (
            <div className="rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/70 p-3 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                <FaWhatsapp className="text-emerald-600" /> Meta WhatsApp Positional Mapping ({numericWaTokens.length} variables)
              </div>
              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 flex items-center gap-1">
                <FaInfoCircle className="w-3 h-3 shrink-0" />
                Meta templates accept <code>{'{{1}}'}</code>, <code>{'{{2}}'}</code> at runtime — map each position to a group/uploaded field with a non-empty fallback.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {numericWaTokens.map((tok) => {
                  const posNum = Number(tok);
                  const existing = (cfg.wa_variable_mappings || []).find((m) => Number(m.position) === posNum) || {};
                  return (
                    <div key={`wa_map_${tok}`} className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/60">
                      <span className="px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] font-bold shrink-0">
                        {`{{${tok}}}`}
                      </span>
                      <select
                        value={existing.key || ''}
                        onChange={(e) => {
                          const f = mappableFields.find((x) => x.key === e.target.value);
                          handleUpdateWaMapping(posNum, { key: e.target.value, label: f?.label || '' });
                        }}
                        className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                      >
                        <option value="">Default auto-map</option>
                        {mappableFields.map((f) => (
                          <option key={`opt_${f.key}`} value={f.key}>
                            {f.label} ({`{{${f.key}}}`})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={existing.fallback || ''}
                        onChange={(e) => handleUpdateWaMapping(posNum, { fallback: e.target.value })}
                        placeholder="Fallback"
                        className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. Clickable Merge Tag Chips */}
          <div className="rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {[
                  { id: 'uploaded', label: `Uploaded Fields (${uploadedFields.length})` },
                  { id: 'group', label: 'Group' },
                  { id: 'standard', label: 'Standard EPC / Lead' },
                  { id: 'campaign', label: 'Campaign & Links' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTokenTab(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      tokenTab === tab.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-slate-400">
                {typeof onInsertToken === 'function' ? 'Click tag to insert & copy' : 'Click tag to copy'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {tokenTab === 'uploaded' && showEmailControls && (
                <button
                  type="button"
                  onClick={() => handleTokenClick('dynamic_data_table')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700 font-mono text-[11px] font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer"
                  title="Place the selected columns card at this exact spot in Email HTML"
                >
                  {copiedToken === 'dynamic_data_table' ? <FaCheck className="w-2.5 h-2.5" /> : <FaCopy className="w-2.5 h-2.5" />}
                  {'{{dynamic_data_table}}'}
                </button>
              )}
              {tokenListForActiveTab.length === 0 ? (
                <span className="text-[11px] text-slate-400 italic py-1">
                  {tokenTab === 'uploaded'
                    ? 'Select a group/segment above to see its custom CSV/Excel column tags.'
                    : 'No fields available.'}
                </span>
              ) : (
                tokenListForActiveTab.map((f) => (
                  <button
                    key={`tok_${f.key}`}
                    type="button"
                    onClick={() => handleTokenClick(f.key)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 cursor-pointer"
                    title={f.sample_value ? `${f.label} — e.g. "${f.sample_value}"` : f.label}
                  >
                    {copiedToken === f.key ? <FaCheck className="w-2.5 h-2.5 text-emerald-600" /> : <FaCopy className="w-2.5 h-2.5 opacity-50" />}
                    {`{{${f.key}}}`}
                  </button>
                ))
              )}
            </div>
          </div>

          {/* 6. Live Real-Row Preview */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <FaEye className="text-indigo-500" />
                Live Preview {sampleRecords.length > 0 ? `(Sample ${sampleIdx + 1} of ${sampleRecords.length} — sabhi leads ko apna row jaayega)` : '(Sample)'}
              </button>
              {showPreview && sampleRecords.length > 1 && (
                <div className="flex items-center gap-1">
                  {sampleRecords.map((rec, i) => (
                    <button
                      key={`smp_${i}`}
                      type="button"
                      onClick={() => setSampleIdx(i)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                        sampleIdx === i
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Row {i + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showPreview && (
              previewTitle === '' && previewRows.length === 0 ? (
                <p className="text-[11px] text-slate-500 italic">
                  Nothing will be injected (0 selected columns &amp; title OFF) — message renders in normal mode.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {showEmailControls && cfg.include_in_email !== false && (
                    cfg.include_table_card ? (
                    <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-3 py-1 bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-500">
                        Optional Bottom Table Preview
                      </div>
                      {previewTitle && (
                        <div className="px-3 py-2 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-100 dark:border-blue-900 text-xs font-extrabold text-blue-900 dark:text-blue-200">
                          {previewTitle}
                        </div>
                      )}
                      {previewRows.length > 0 && (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {previewRows.map((r, i) => (
                            <div key={`er_${i}`} className="grid grid-cols-12 gap-2 px-3 py-1.5 text-[11px]">
                              <span className="col-span-5 font-bold text-slate-500">{r.label}</span>
                              <span className="col-span-7 font-semibold text-slate-900 dark:text-slate-100 break-words">{r.value}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    ) : (
                      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-300">
                          Email Inline Variable Mode (No Separate Table)
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          Separate table band hai. Neeche <strong>Email Studio → Email Body Typography / Pitch Description</strong> ke upar aapke saare selected <code>{'{{column}}'}</code> buttons dikhenge — click karke description me daalein aur Email Preview me live values dekhein!
                        </p>
                        {previewRows.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {previewRows.map((r, i) => (
                              <span key={`in_${i}`} className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                <strong>{r.label}:</strong> {r.value}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {showWaControls && cfg.include_in_whatsapp && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/30 overflow-hidden">
                      <div className="px-3 py-1 bg-emerald-100/70 dark:bg-emerald-950/70 text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                        WhatsApp Snippet Preview
                      </div>
                      <div className="p-3 text-xs text-slate-800 dark:text-slate-100 whitespace-pre-line font-sans space-y-1">
                        {previewTitle && <div className="font-extrabold">*{previewTitle}*</div>}
                        {previewRows.map((r, i) => (
                          <div key={`wr_${i}`}>
                            • <strong>{r.label}:</strong> {r.value}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
