import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FaFileUpload,
  FaTable,
  FaCheckCircle,
  FaSave,
  FaTrash,
  FaHistory
} from 'react-icons/fa';
import { leadMarketingHttp, extractError, SEGMENT_LABELS } from '../services/leadMarketingApi';
import LeadMarketingBulkUploadModal from '../components/LeadMarketingBulkUploadModal';

const SYSTEM_FIELDS = [
  { key: '__ignore__', label: '-- Ignore Column --' },
  { key: '__custom__', label: '+ Save as Custom Field' },
  { key: 'company_name', label: 'Company Name *' },
  { key: 'contact_person', label: 'Contact Person' },
  { key: 'email', label: 'Email ID' },
  { key: 'country_code', label: 'Country Code' },
  { key: 'mobile_number', label: 'Mobile Number' },
  { key: 'country_name', label: 'Country' },
  { key: 'state_name', label: 'State' },
  { key: 'district_name', label: 'District / City' },
  { key: 'cluster_name', label: 'Solarkits Cluster' },
  { key: 'gst_number', label: 'GST Number' },
  { key: 'assigned_bde', label: 'Assigned BDE' },
  { key: 'lead_source', label: 'Lead Source' },
  { key: 'lead_status', label: 'Lead Status' },
  { key: 'remarks', label: 'Remarks' }
];

const HEADER_ALIAS_RULES = [
  { field: 'company_name', patterns: ['company', 'firm', 'business', 'organization', 'enterprise', 'epc'] },
  { field: 'contact_person', patterns: ['owner', 'contact', 'person', 'name', 'director'] },
  { field: 'email', patterns: ['email', 'mail', 'e-mail'] },
  { field: 'mobile_number', patterns: ['mobile', 'phone', 'whatsapp', 'cell', 'contact_no', 'number'] },
  { field: 'country_name', patterns: ['country'] },
  { field: 'state_name', patterns: ['state', 'province', 'region'] },
  { field: 'district_name', patterns: ['district', 'city', 'town'] },
  { field: 'cluster_name', patterns: ['cluster', 'zone'] },
  { field: 'gst_number', patterns: ['gst', 'gstin', 'tax'] },
  { field: 'assigned_bde', patterns: ['bde', 'sales', 'executive', 'representative', 'manager'] },
  { field: 'lead_source', patterns: ['source', 'channel', 'campaign', 'origin'] },
  { field: 'lead_status', patterns: ['status', 'stage'] },
  { field: 'remarks', patterns: ['remark', 'note', 'comment'] }
];

const autoSuggestField = (header) => {
  const clean = String(header || '').toLowerCase().trim();
  // Avoid mapping columns like "Scheme Name", "Bank Name", "Project Name" into contact_person
  const isNonPersonName = /\b(scheme|project|bank|product|kit|model|city|district|state|group|subsidy|area|village|branch|tariff|discom|plan|offer)\b/.test(clean);
  for (const rule of HEADER_ALIAS_RULES) {
    if (rule.field === 'contact_person' && isNonPersonName && !/\b(contact|owner|director)\b/.test(clean)) {
      continue;
    }
    if (rule.patterns.some((p) => clean.includes(p))) return rule.field;
  }
  // Automatically keep all extra Excel/CSV columns as Custom Fields so they are
  // immediately available in Email & WhatsApp templates (user can still Ignore manually).
  return '__custom__';
};

export default function DynamicLeadUploadPage() {
  const [meta, setMeta] = useState({ primary_segments: [], subgroups: [], settings: { lead_sources: [], lead_statuses: [] }, states: [], bdes: [], countries: [] });
  const [histories, setHistories] = useState([]);
  const [savedTemplates, setSavedTemplates] = useState([]);

  // Workbook state
  const [fileName, setFileName] = useState('');
  const [workbook, setWorkbook] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheets, setSelectedSheets] = useState([]);
  const [columnMapping, setColumnMapping] = useState({});

  // Import Config
  const [primarySegmentKey, setPrimarySegmentKey] = useState('franchisee_leads');
  const [subgroupIds, setSubgroupIds] = useState([]);
  const [groupIds, setGroupIds] = useState([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [duplicateRule, setDuplicateRule] = useState('skip');
  const [defaultSource, setDefaultSource] = useState('upload');
  const [defaultCountry, setDefaultCountry] = useState('India');
  const [defaultState, setDefaultState] = useState('');
  const [defaultBdeId, setDefaultBdeId] = useState('');
  const [templateNameInput, setTemplateNameInput] = useState('');

  // Row slice & Validation Preview
  const [rowStart, setRowStart] = useState(1);
  const [rowEnd, setRowEnd] = useState(0); // 0 = all rows
  const [previewData, setPreviewData] = useState(null);
  const [previewFilter, setPreviewFilter] = useState('all'); // 'all' | 'valid_new' | 'duplicates' | 'invalid'
  const [selectedPreviewIndices, setSelectedPreviewIndices] = useState(() => new Set());
  const [excludedRowIndices, setExcludedRowIndices] = useState(() => new Set());
  const [uploadReport, setUploadReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [showQuickBulkModal, setShowQuickBulkModal] = useState(false);

  const loadMetaAndHistory = async () => {
    try {
      const [mRes, hRes] = await Promise.all([
        leadMarketingHttp.get('/meta'),
        leadMarketingHttp.get('/imports/history')
      ]);
      if (mRes.data?.success) setMeta(mRes.data.data);
      if (hRes.data?.success) {
        setHistories(hRes.data.data.histories || []);
        setSavedTemplates(hRes.data.data.mappings || []);
      }
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    loadMetaAndHistory();
  }, []);

  const handleFilePick = async (file) => {
    if (!file) return;
    setError(null);
    setPreviewData(null);
    setPreviewFilter('all');
    setSelectedPreviewIndices(new Set());
    setExcludedRowIndices(new Set());
    setUploadReport(null);
    setFileName(file.name);
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    setWorkbook(wb);
    setSheetNames(wb.SheetNames || []);
    setSelectedSheets(wb.SheetNames?.length ? [wb.SheetNames[0]] : []);
  };

  // Combine rows across all checked workbook sheets & apply optional row range
  const rawCombinedRows = useMemo(() => {
    if (!workbook || selectedSheets.length === 0) return [];
    const list = [];
    for (const sName of selectedSheets) {
      const ws = workbook.Sheets[sName];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
      for (const r of rows) {
        list.push({ ...r, __sheet: sName });
      }
    }
    const startIdx = Math.max(0, Number(rowStart || 1) - 1);
    const endIdx = rowEnd > 0 ? Number(rowEnd) : list.length;
    return list.slice(startIdx, endIdx);
  }, [workbook, selectedSheets, rowStart, rowEnd]);

  const detectedColumns = useMemo(() => {
    const colSet = new Set();
    rawCombinedRows.slice(0, 20).forEach((r) => {
      Object.keys(r).filter((k) => k !== '__sheet').forEach((k) => colSet.add(k));
    });
    return Array.from(colSet);
  }, [rawCombinedRows]);

  // Auto-suggest mapping when columns change
  useEffect(() => {
    if (detectedColumns.length === 0) return;
    setColumnMapping((prev) => {
      const next = {};
      for (const col of detectedColumns) {
        next[col] = prev[col] || autoSuggestField(col);
      }
      return next;
    });
  }, [detectedColumns]);

  const buildMappedRows = (excludeSet = excludedRowIndices) =>
    rawCombinedRows
      .map((raw, idx) => ({ raw, rowNumber: idx + 1 }))
      .filter(({ rowNumber }) => !excludeSet.has(rowNumber))
      .map(({ raw, rowNumber }) => {
        const mapped = { __sheet: raw.__sheet, _source_row: rowNumber, custom_fields: {} };
        for (const [col, target] of Object.entries(columnMapping)) {
          const val = raw[col];
          if (!target || target === '__ignore__') continue;
          if (target === '__custom__') {
            mapped.custom_fields[col] = val;
          } else {
            mapped[target] = val;
          }
        }
        return mapped;
      });

  const handlePreviewValidation = async () => {
    setBusy(true);
    setError(null);
    setUploadReport(null);
    setSelectedPreviewIndices(new Set());
    setExcludedRowIndices(new Set());
    setPreviewFilter('all');
    try {
      const mapped = buildMappedRows(new Set());
      const res = await leadMarketingHttp.post('/imports/preview', {
        rows: mapped,
        primary_segment_key: primarySegmentKey,
        default_group_ids: groupIds,
        default_group_names: (meta.groups || []).filter((g) => groupIds.includes(g._id)).map((g) => g.name)
      });
      if (res.data?.success) setPreviewData(res.data.data);
    } catch (err) {
      setError(extractError(err, 'Preview validation failed'));
    } finally {
      setBusy(false);
    }
  };

  const recalculatePreviewSummary = (rowsList) => ({
    total_rows: rowsList.length,
    valid_new: rowsList.filter((r) => r.status === 'valid_new').length,
    duplicates_in_db: rowsList.filter((r) => r.status === 'duplicate_db').length,
    duplicates_in_file: rowsList.filter((r) => r.status === 'duplicate_file').length,
    invalid_rows: rowsList.filter((r) => r.status === 'invalid').length
  });

  const removePreviewRowIndices = (indicesToRemove) => {
    if (!previewData || !indicesToRemove || indicesToRemove.size === 0) return;
    setExcludedRowIndices((prev) => {
      const next = new Set(prev);
      indicesToRemove.forEach((id) => next.add(id));
      return next;
    });
    setSelectedPreviewIndices((prev) => {
      const next = new Set(prev);
      indicesToRemove.forEach((id) => next.delete(id));
      return next;
    });
    setPreviewData((prev) => {
      if (!prev) return prev;
      const nextRows = (prev.preview_rows || []).filter((r) => !indicesToRemove.has(r.row_index));
      return {
        ...prev,
        summary: recalculatePreviewSummary(nextRows),
        preview_rows: nextRows
      };
    });
  };

  const filteredPreviewTableRows = useMemo(() => {
    const list = previewData?.preview_rows || [];
    if (previewFilter === 'valid_new') return list.filter((r) => r.status === 'valid_new');
    if (previewFilter === 'duplicates') return list.filter((r) => r.status === 'duplicate_db' || r.status === 'duplicate_file');
    if (previewFilter === 'invalid') return list.filter((r) => r.status === 'invalid');
    return list;
  }, [previewData, previewFilter]);

  const handleConfirmImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const mapped = buildMappedRows(excludedRowIndices);
      if (mapped.length === 0) {
        setError('No rows remaining to import after deletion.');
        setBusy(false);
        return;
      }
      const res = await leadMarketingHttp.post('/imports/execute', {
        rows: mapped,
        file_name: fileName,
        sheet_names: selectedSheets,
        primary_segment_key: primarySegmentKey,
        subgroup_ids: subgroupIds,
        default_group_ids: groupIds,
        default_group_names: (meta.groups || []).filter((g) => groupIds.includes(g._id)).map((g) => g.name),
        lead_source: defaultSource,
        duplicate_rule: duplicateRule,
        column_mapping: columnMapping,
        default_country: defaultCountry,
        default_state: defaultState,
        default_bde_id: defaultBdeId
      });
      if (res.data?.success) {
        setUploadReport(res.data.data);
        setPreviewData(null);
        setSelectedPreviewIndices(new Set());
        setExcludedRowIndices(new Set());
        await loadMetaAndHistory();
      }
    } catch (err) {
      setError(extractError(err, 'Import failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMappingTemplate = async () => {
    if (!templateNameInput.trim()) return;
    await leadMarketingHttp.post('/imports/mappings', {
      template_name: templateNameInput.trim(),
      primary_segment_key: primarySegmentKey,
      column_mapping: columnMapping,
      duplicate_rule: duplicateRule
    });
    setTemplateNameInput('');
    await loadMetaAndHistory();
  };

  const segmentSubgroups = (meta.subgroups || []).filter((sg) => sg.primary_segment_key === primarySegmentKey);

  return (
    <div className="space-y-6 pb-16">
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <FaFileUpload className="text-teal-600" /> Dynamic Multi-Sheet Excel / CSV Lead Upload
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload any workbook structure without fixed templates. 1 DB Record per Lead: uploading an existing lead into a new group automatically merges that group into the existing record (no duplicate DB docs; duplicate in the same group is skipped). Campaigns auto-deduplicate on send.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowQuickBulkModal(true)}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
        >
          <FaFileUpload /> Dynamic Field Bulk Upload (BDE-Style)
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">{error}</div>
      )}

      {/* Step 1: Primary Segment, Sub-groups & Upload Workbook */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="font-bold block mb-1">1. Primary Segment (Mandatory) *</label>
            <select
              value={primarySegmentKey}
              onChange={(e) => { setPrimarySegmentKey(e.target.value); setSubgroupIds([]); }}
              className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
            >
              {(meta.primary_segments || []).map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="font-bold block mb-1">2. Lead Source Default</label>
            <select value={defaultSource} onChange={(e) => setDefaultSource(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
              {(meta.settings?.lead_sources || []).map((ls) => <option key={ls.key} value={ls.key}>{ls.label}</option>)}
            </select>
          </div>
          <div>
            <label className="font-bold block mb-1">3. Default Country / State</label>
            <div className="flex gap-1.5">
              <input value={defaultCountry} onChange={(e) => setDefaultCountry(e.target.value)} className="w-24 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" placeholder="Country" />
              <select value={defaultState} onChange={(e) => setDefaultState(e.target.value)} className="flex-1 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <option value="">State from sheet</option>
                {(meta.states || []).map((s) => <option key={s._id} value={s.name}>{s.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="font-bold block mb-1">4. Default BDE Owner</label>
            <select value={defaultBdeId} onChange={(e) => setDefaultBdeId(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
              <option value="">BDE from sheet / None</option>
              {(meta.bdes || []).map((b) => <option key={b._id} value={b._id}>{b.full_name}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label className="font-bold block mb-1.5">Sub-Groups to Apply ({SEGMENT_LABELS[primarySegmentKey]})</label>
          <div className="flex flex-wrap gap-1.5">
            {segmentSubgroups.map((sg) => {
              const active = subgroupIds.includes(sg._id);
              return (
                <button
                  key={sg._id}
                  type="button"
                  onClick={() => setSubgroupIds((p) => active ? p.filter((x) => x !== sg._id) : [...p, sg._id])}
                  className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${active ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'}`}
                >
                  {sg.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Kit-wise / Custom Groups + Inline Create */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-bold block">Kit-wise / Custom Groups (1 kW, 2 kW, 3 kW, Custom)</label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="New group name (e.g. 2 kW Group)"
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 w-52"
              />
              <button
                type="button"
                disabled={!newGroupName.trim() || creatingGroup}
                onClick={async () => {
                  const nm = newGroupName.trim();
                  if (!nm || creatingGroup) return;
                  try {
                    setCreatingGroup(true);
                    const res = await leadMarketingHttp.post('/groups', { name: nm });
                    const created = res.data?.data;
                    if (created?._id) {
                      setMeta((prev) => ({
                        ...prev,
                        groups: (prev.groups || []).some((g) => g._id === created._id) ? prev.groups : [...(prev.groups || []), created]
                      }));
                      setGroupIds((prev) => (prev.includes(created._id) ? prev : [...prev, created._id]));
                      setNewGroupName('');
                    }
                  } catch (_) {} finally {
                    setCreatingGroup(false);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold cursor-pointer"
              >
                {creatingGroup ? 'Creating...' : '+ Create Group'}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(meta.groups || []).map((g) => {
              const active = groupIds.includes(g._id);
              return (
                <button
                  key={g._id}
                  type="button"
                  onClick={() => setGroupIds((p) => (active ? p.filter((x) => x !== g._id) : [...p, g._id]))}
                  className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer inline-flex items-center gap-1 ${
                    active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span>{g.name}</span>
                  {g.group_type === 'kit' && (
                    <span className={`text-[9px] px-1 rounded ${active ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700'}`}>Kit</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* File Dropzone */}
        <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-2xl p-6 text-center space-y-2 bg-slate-50/50 dark:bg-slate-900/30">
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            id="lead-workbook-input"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0])}
          />
          <label htmlFor="lead-workbook-input" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer">
            <FaFileUpload /> {fileName ? `Loaded: ${fileName}` : 'Choose Excel (.xlsx / .xls) or CSV Workbook'}
          </label>
          <p className="text-[11px] text-slate-500">
            Supports multi-sheet Excel workbooks, dynamic header renaming, custom fields &amp; multi-group imports (duplicates allowed across Lead Marketing groups).
          </p>
        </div>

        {/* Multi-Sheet Selector + Row Range */}
        {sheetNames.length > 0 && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-bold block">Workbook Sheets Detected ({sheetNames.length}):</span>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {sheetNames.map((sn) => {
                    const checked = selectedSheets.includes(sn);
                    return (
                      <label key={sn} className={`px-2.5 py-1 rounded-lg border cursor-pointer flex items-center gap-1.5 font-semibold ${checked ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200' : 'border-slate-200'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => setSelectedSheets((p) => e.target.checked ? [...p, sn] : p.filter((x) => x !== sn))}
                        />
                        <span>{sn}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div>
                  <label className="text-[10px] font-bold block">Row From</label>
                  <input type="number" min={1} value={rowStart} onChange={(e) => setRowStart(e.target.value)} className="w-20 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold block">To (0 = All)</label>
                  <input type="number" min={0} value={rowEnd} onChange={(e) => setRowEnd(e.target.value)} className="w-24 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  1 Lead per Email/Mobile per Group • Cross-Group Allowed
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Dynamic Field Mapping + Saved Templates */}
      {detectedColumns.length > 0 && (
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <FaTable className="text-indigo-600" /> Dynamic Field Mapping ({rawCombinedRows.length} rows ready)
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {savedTemplates.length > 0 && (
                <select
                  onChange={(e) => {
                    const tpl = savedTemplates.find((t) => t._id === e.target.value);
                    if (tpl?.column_mapping) {
                      setColumnMapping((prev) => ({ ...prev, ...tpl.column_mapping }));
                      if (tpl.duplicate_rule) setDuplicateRule(tpl.duplicate_rule);
                    }
                  }}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="">-- Load Saved Mapping Template --</option>
                  {savedTemplates.map((t) => <option key={t._id} value={t._id}>{t.template_name}</option>)}
                </select>
              )}
              <input
                value={templateNameInput}
                onChange={(e) => setTemplateNameInput(e.target.value)}
                placeholder="Save mapping name..."
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <button type="button" onClick={handleSaveMappingTemplate} className="px-3 py-2 rounded-xl bg-slate-800 text-white font-bold flex items-center gap-1 cursor-pointer">
                <FaSave /> Save Template
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {detectedColumns.map((col) => (
              <div key={col} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">{col}</div>
                  <div className="text-[10px] text-slate-400 truncate">e.g. {String(rawCombinedRows[0]?.[col] ?? '')}</div>
                </div>
                <select
                  value={columnMapping[col] || '__ignore__'}
                  onChange={(e) => setColumnMapping((p) => ({ ...p, [col]: e.target.value }))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold max-w-[170px]"
                >
                  {SYSTEM_FIELDS.map((sf) => <option key={sf.key} value={sf.key}>{sf.label}</option>)}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handlePreviewValidation}
              disabled={busy}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
            >
              {busy ? 'Validating...' : 'Preview & Check Same-Group Duplicates'}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Validation Preview */}
      {previewData && (
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPreviewFilter('all')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer border ${previewFilter === 'all' ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-900 border-transparent'}`}
              >
                All: {previewData.summary.total_rows}
              </button>
              <button
                type="button"
                onClick={() => setPreviewFilter('valid_new')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer border ${previewFilter === 'valid_new' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}
              >
                Valid: {previewData.summary.valid_new}
              </button>
              {((previewData.summary.duplicates_in_db || 0) + (previewData.summary.duplicates_in_file || 0)) > 0 && (
                <button
                  type="button"
                  onClick={() => setPreviewFilter('duplicates')}
                  className={`px-3 py-1 rounded-lg font-bold cursor-pointer border ${previewFilter === 'duplicates' ? 'bg-amber-600 text-white border-amber-600' : 'bg-amber-50 text-amber-700 border-amber-200'}`}
                >
                  Duplicates: {(previewData.summary.duplicates_in_db || 0) + (previewData.summary.duplicates_in_file || 0)}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewFilter('invalid')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer border ${previewFilter === 'invalid' ? 'bg-rose-600 text-white border-rose-600' : 'bg-rose-50 text-rose-700 border-rose-200'}`}
              >
                Invalid / Fake: {previewData.summary.invalid_rows}
              </button>
            </div>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={busy || (previewData.preview_rows || []).length === 0}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {busy ? 'Importing...' : 'Confirm & Import Leads'}
            </button>
          </div>

          {(previewData.summary.invalid_rows > 0 || selectedPreviewIndices.size > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800">
              <div className="flex flex-wrap items-center gap-2">
                {previewData.summary.invalid_rows > 0 && (
                  <span className="font-bold text-rose-700 dark:text-rose-300">
                    {previewData.summary.invalid_rows} fake / invalid row(s) detected (select checkboxes to remove specific rows before import)
                  </span>
                )}
                {selectedPreviewIndices.size > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black">
                    {selectedPreviewIndices.size} selected
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {previewData.summary.invalid_rows > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const invIds = (previewData.preview_rows || []).filter((r) => r.status === 'invalid').map((r) => r.row_index);
                      setSelectedPreviewIndices(new Set(invIds));
                      setPreviewFilter('invalid');
                    }}
                    className="px-2.5 py-1 rounded-lg border border-rose-300 bg-white dark:bg-slate-900 text-rose-700 font-bold cursor-pointer"
                  >
                    Select All Invalid ({previewData.summary.invalid_rows})
                  </button>
                )}
                {selectedPreviewIndices.size > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedPreviewIndices(new Set())}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white dark:bg-slate-900 text-slate-600 font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => removePreviewRowIndices(selectedPreviewIndices)}
                      className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FaTrash /> Delete Selected ({selectedPreviewIndices.size})
                    </button>
                  </>
                )}
                {previewFilter === 'invalid' && previewData.summary.invalid_rows > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const invIds = new Set((previewData.preview_rows || []).filter((r) => r.status === 'invalid').map((r) => r.row_index));
                      removePreviewRowIndices(invIds);
                      setPreviewFilter('all');
                    }}
                    className="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FaTrash /> Remove All Invalid ({previewData.summary.invalid_rows})
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="overflow-x-auto max-h-72 border border-slate-200 dark:border-slate-700 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase sticky top-0 z-10">
                <tr>
                  <th className="py-2 px-3 w-8 text-center">
                    <input
                      type="checkbox"
                      checked={
                        filteredPreviewTableRows.length > 0 &&
                        filteredPreviewTableRows.every((r) => selectedPreviewIndices.has(r.row_index))
                      }
                      onChange={() => {
                        const visibleIds = filteredPreviewTableRows.map((r) => r.row_index);
                        if (visibleIds.length === 0) return;
                        const allSelected = visibleIds.every((id) => selectedPreviewIndices.has(id));
                        setSelectedPreviewIndices((prev) => {
                          const next = new Set(prev);
                          if (allSelected) visibleIds.forEach((id) => next.delete(id));
                          else visibleIds.forEach((id) => next.add(id));
                          return next;
                        });
                      }}
                      className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                      title="Select / deselect visible rows"
                    />
                  </th>
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Validation Status</th>
                  <th className="py-2 px-3">Company</th>
                  <th className="py-2 px-3">Email</th>
                  <th className="py-2 px-3">Mobile</th>
                  <th className="py-2 px-3">Notes / Duplicate Match</th>
                  <th className="py-2 px-3 text-right">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filteredPreviewTableRows.map((r) => (
                  <tr key={r.row_index} className={selectedPreviewIndices.has(r.row_index) ? 'bg-rose-50 dark:bg-rose-950/30' : r.status === 'invalid' ? 'bg-rose-50/30 dark:bg-rose-950/10' : ''}>
                    <td className="py-1.5 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={selectedPreviewIndices.has(r.row_index)}
                        onChange={() => {
                          setSelectedPreviewIndices((prev) => {
                            const next = new Set(prev);
                            if (next.has(r.row_index)) next.delete(r.row_index);
                            else next.add(r.row_index);
                            return next;
                          });
                        }}
                        className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-1.5 px-3">{r.row_index}</td>
                    <td className="py-1.5 px-3 font-bold">
                      {r.status === 'valid_new' && <span className="text-emerald-600">Valid New</span>}
                      {r.status === 'duplicate_db' && <span className="text-amber-600">Duplicate in DB</span>}
                      {r.status === 'duplicate_file' && <span className="text-amber-500">Duplicate in Sheet</span>}
                      {r.status === 'invalid' && <span className="text-rose-600">Invalid</span>}
                    </td>
                    <td className="py-1.5 px-3 font-semibold">{r.company_name}</td>
                    <td className="py-1.5 px-3 font-mono">{r.email}</td>
                    <td className="py-1.5 px-3 font-mono">{r.mobile_number}</td>
                    <td className="py-1.5 px-3 text-[11px] text-slate-500">
                      {r.errors.join(', ') || (r.duplicate_match ? `Matched ${r.duplicate_match.matched_on} with ${r.duplicate_match.lead_id} (${r.duplicate_match.company_name})` : 'Ready')}
                    </td>
                    <td className="py-1.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => removePreviewRowIndices(new Set([r.row_index]))}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove row from import"
                      >
                        <FaTrash />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Upload Report */}
      {uploadReport && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
          <div className="font-black text-emerald-800 dark:text-emerald-200 flex items-center gap-2 text-sm">
            <FaCheckCircle /> Import Batch {uploadReport.batch_id} Completed
          </div>
          <div className="flex flex-wrap gap-3 font-bold">
            <span>Inserted New: {uploadReport.inserted_count}</span>
            <span>Updated Existing: {uploadReport.updated_count}</span>
            <span>Duplicates Skipped: {uploadReport.duplicates_skipped}</span>
            <span>Invalid Rows: {uploadReport.invalid_count}</span>
          </div>
        </div>
      )}

      {/* Import History */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
        <h3 className="text-sm font-extrabold flex items-center gap-2"><FaHistory className="text-slate-500" /> Upload &amp; Import History Log</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/50 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2 px-3">Batch ID</th>
                <th className="py-2 px-3">File / Sheets</th>
                <th className="py-2 px-3">Primary Segment</th>
                <th className="py-2 px-3">Inserted / Updated / Skipped</th>
                <th className="py-2 px-3">Uploaded By</th>
                <th className="py-2 px-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {histories.map((h) => (
                <tr key={h._id}>
                  <td className="py-2 px-3 font-mono font-bold">{h.batch_id}</td>
                  <td className="py-2 px-3">
                    <div className="font-bold">{h.file_name}</div>
                    <div className="text-[10px] text-slate-500">{(h.sheet_names || []).join(', ')}</div>
                  </td>
                  <td className="py-2 px-3">{SEGMENT_LABELS[h.primary_segment_key]}</td>
                  <td className="py-2 px-3 font-semibold">{h.inserted_count} / {h.updated_count} / {h.duplicates_skipped} (Inv: {h.invalid_count})</td>
                  <td className="py-2 px-3">{h.uploaded_by_name}</td>
                  <td className="py-2 px-3 text-slate-500">{new Date(h.imported_at).toLocaleString('en-IN')}</td>
                </tr>
              ))}
              {histories.length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-slate-400">No uploads logged yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {savedTemplates.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700 flex flex-wrap gap-2">
            <span className="font-bold text-slate-500">Saved Mapping Templates:</span>
            {savedTemplates.map((t) => (
              <span key={t._id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700">
                <span>{t.template_name}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await leadMarketingHttp.delete(`/imports/mappings/${t._id}`);
                    loadMetaAndHistory();
                  }}
                  className="text-rose-500 cursor-pointer"
                >
                  <FaTrash className="text-[10px]" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <LeadMarketingBulkUploadModal
        isOpen={showQuickBulkModal}
        onClose={() => setShowQuickBulkModal(false)}
        meta={meta}
        defaultSegmentKey={primarySegmentKey}
        onImportSuccess={(res) => {
          if (res?.data) setUploadReport(res.data);
          loadMetaAndHistory();
        }}
      />
    </div>
  );
}
