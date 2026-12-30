import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FiX,
  FiCheckSquare,
  FiUploadCloud,
  FiDownload,
  FiChevronDown,
  FiChevronUp,
  FiCheckCircle,
  FiAlertTriangle,
  FiTrash2,
  FiPlus,
  FiSliders,
  FiFileText,
  FiArrowRight,
  FiRefreshCw,
} from 'react-icons/fi';
import {
  parseSpreadsheetFile,
  autoMapFileHeaders,
  buildValidatedPreviewRows,
  revalidateSingleRow,
  downloadDynamicSampleTemplate,
  slugifyHeaderKey,
  buildClientClusterResolver,
  cleanClientStateToken,
  cleanClientDistrictToken,
} from './parseSpreadsheetFile';
import {
  fetchBulkUploadStates,
  fetchBulkUploadDistricts,
  fetchBulkUploadClusters,
  fetchBulkUploadAllClusters,
  fetchBulkUploadEpcTypes,
  fetchBulkUploadLeadSources,
  fetchBulkUploadGroups,
  createBulkUploadGroup,
} from './fetchBulkUploadMetadata';

const MATCH_BADGE_MAP = {
  exact_key: { label: 'Matched (DB Field)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  exact_label: { label: 'Matched (DB Field)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  auto_alias: { label: 'Auto-Guessed (Check)', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  smart_rename: { label: 'Auto-Guessed (Check)', cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800' },
  manual: { label: 'Manually Selected', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' },
  extra_custom: { label: 'Custom Field (New)', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  unmapped: { label: 'Skipped (Not Saved)', cls: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' },
};

/**
 * Unified BDE-Parity 3-Step Dynamic Bulk Upload Modal.
 * Features:
 * - Step 1: Selectable Field Checkboxes + Quick Presets (+ optional extra custom column capture)
 * - Step 2: Live MongoDB Batch Defaults (States, cascading Districts & Clusters, EPC Types, Lead Sources)
 * - Smart Column Translator: Automatically detects, renames & maps varying file column headers to DB fields on upload
 * - Step 3: Interactive Review & Inline Editing Grid + Option B Duplicate Conflict Report
 */
export default function DynamicBulkUploadModal({
  isOpen,
  onClose,
  title = 'Bulk Upload Leads & EPCs',
  subtitle = 'Import leads in bulk via Excel (.xlsx) or CSV with dynamic batch defaults, automatic column renaming, and live inline correction',
  badgeText = '100–200+ Leads Support',
  fieldOptions = [],
  presets = [],
  defaultSelectedKeys = [],
  enableDefaultFields = {
    state: true,
    district: true,
    cluster: false,
    epcType: false,
    leadSource: false,
    remarks: false,
    groups: false,
  },
  allowCustomColumns = true,
  customColumnsDefaultOn = false,
  sampleFileName = 'dynamic_upload_template.csv',
  sampleRows = [],
  submitLabel = 'Import Leads',
  initialBatchDefaults = {},
  leadSourcesOptions = null,
  renderExtraBatchDefaults = null,
  allowGeoOverride = true,
  fallbackStates = null,
  fallbackDistricts = null,
  fallbackClusters = null,
  onSubmitImport,
}) {
  const fileInputRef = useRef(null);
  const userTouchedGeoRef = useRef({ state: false, district: false, cluster: false });
  const autoAppliedGeoFileRef = useRef('');

  // Step 1: Managed field schema (supports dynamic Add / Delete fields) & active keys
  const [managedFieldOptions, setManagedFieldOptions] = useState(fieldOptions);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldNotice, setNewFieldNotice] = useState('');
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [captureCustomColumns, setCaptureCustomColumns] = useState(customColumnsDefaultOn);
  const [showDefaultsPanel, setShowDefaultsPanel] = useState(true);

  // Step 2: Live MongoDB metadata for Batch Defaults
  const [statesList, setStatesList] = useState([]);
  const [districtsList, setDistrictsList] = useState([]);
  const [clustersList, setClustersList] = useState([]);
  const [allIndiaClusters, setAllIndiaClusters] = useState([]);
  const [epcTypesList, setEpcTypesList] = useState([]);
  const [leadSourcesList, setLeadSourcesList] = useState([]);
  const [groupsList, setGroupsList] = useState([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [loadingMeta, setLoadingMeta] = useState(false);

  const [batchDefaults, setBatchDefaults] = useState({
    default_state_id: '',
    default_state: '',
    default_district: '',
    default_cluster_id: '',
    default_cluster: '',
    default_cluster_code: '',
    override_geo: false,
    default_epc_type: '',
    default_lead_source: '',
    default_remarks: '',
    default_group_ids: [],
    default_group_names: [],
  });

  // Uploaded spreadsheet state + Dynamic Auto-Mapping
  const [fileName, setFileName] = useState('');
  const [rawHeaders, setRawHeaders] = useState([]);
  const [rawRecords, setRawRecords] = useState([]);
  const [headerMappings, setHeaderMappings] = useState([]);
  const [parseError, setParseError] = useState('');
  const [parsingFile, setParsingFile] = useState(false);

  // Step 3: Editable preview rows + filter + bulk selection
  const [previewRows, setPreviewRows] = useState([]);
  const [reviewFilter, setReviewFilter] = useState('all'); // 'all' | 'valid' | 'errors'
  const [selectedImportFilter, setSelectedImportFilter] = useState({ states: [], clusters: [] }); // Case 1B multi-select filter-to-import
  const [previewPage, setPreviewPage] = useState(1);
  const PREVIEW_PAGE_SIZE = 50;
  const [selectedRowIndices, setSelectedRowIndices] = useState(() => new Set());
  const [showColumnMapper, setShowColumnMapper] = useState(true);

  // Submission & Option B duplicate result state
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [submitResult, setSubmitResult] = useState(null);

  // Initialize Step 1 defaults & fetch live DB metadata when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setManagedFieldOptions(fieldOptions);
    setNewFieldLabel('');
    setNewFieldNotice('');
    const reqKeys = fieldOptions.filter((f) => f.required).map((f) => f.key);
    const initial = Array.from(new Set([...reqKeys, ...defaultSelectedKeys]));
    setSelectedKeys(initial.length > 0 ? initial : fieldOptions.map((f) => f.key));
    setCaptureCustomColumns(customColumnsDefaultOn);
    setFileName('');
    setRawHeaders([]);
    setRawRecords([]);
    setHeaderMappings([]);
    setPreviewRows([]);
    setSelectedRowIndices(new Set());
    setParseError('');
    setSubmitResult(null);
    setReviewFilter('all');
    setSelectedImportFilter({ states: [], clusters: [] });
    userTouchedGeoRef.current = { state: false, district: false, cluster: false };
    autoAppliedGeoFileRef.current = '';
    setBatchDefaults({
      default_state_id: '',
      default_state: '',
      default_district: '',
      default_cluster_id: '',
      default_cluster: '',
      default_cluster_code: '',
      override_geo: false,
      default_epc_type: '',
      default_lead_source: '',
      default_remarks: '',
      default_group_ids: [],
      default_group_names: [],
      ...(initialBatchDefaults || {}),
    });

    const hasLeadSourceOverride = Array.isArray(leadSourcesOptions);
    setLoadingMeta(true);
    Promise.all([
      enableDefaultFields?.state ? fetchBulkUploadStates() : Promise.resolve([]),
      enableDefaultFields?.epcType ? fetchBulkUploadEpcTypes() : Promise.resolve([]),
      enableDefaultFields?.leadSource
        ? (hasLeadSourceOverride ? Promise.resolve(leadSourcesOptions) : fetchBulkUploadLeadSources())
        : Promise.resolve([]),
      fetchBulkUploadAllClusters(),
      fetchBulkUploadGroups(),
    ])
      .then(([states, epcTypes, sources, allClus, groups]) => {
        const resolvedStates = (states && states.length > 0)
          ? states
          : (Array.isArray(fallbackStates) ? fallbackStates : []);
        const resolvedClusters = (allClus && allClus.length > 0)
          ? allClus
          : (Array.isArray(fallbackClusters) ? fallbackClusters : []);
        setStatesList(resolvedStates);
        setEpcTypesList(epcTypes || []);
        setLeadSourcesList(sources || []);
        setAllIndiaClusters(resolvedClusters);
        setGroupsList(groups || []);
      })
      .finally(() => setLoadingMeta(false));
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && Array.isArray(leadSourcesOptions) && leadSourcesOptions.length > 0) {
      setLeadSourcesList(leadSourcesOptions);
    }
  }, [isOpen, leadSourcesOptions]);

  const clusterResolver = useMemo(
    () => buildClientClusterResolver(allIndiaClusters),
    [allIndiaClusters]
  );

  // Detect unique States / Districts / Clusters already present in uploaded file (for auto-selection & Case 1B filter-to-import)
  const detectedGeoSummary = useMemo(() => {
    if (!rawRecords.length || !headerMappings.length) {
      return {
        states: [],
        districts: [],
        clusters: [],
        matchedClusters: [],
        unmatchedGeoCount: 0,
        noGeoCount: 0,
        hasAny: false,
      };
    }
    const stateHeaders = headerMappings
      .filter((m) => !m.skip && !m.isCustom && (m.targetKey === 'state_name' || m.targetKey === 'state'))
      .map((m) => m.rawHeader);
    const distHeaders = headerMappings
      .filter((m) => !m.skip && !m.isCustom && (m.targetKey === 'district_name' || m.targetKey === 'district'))
      .map((m) => m.rawHeader);
    const cluHeaders = headerMappings
      .filter((m) => !m.skip && !m.isCustom && (m.targetKey === 'cluster_name' || m.targetKey === 'cluster'))
      .map((m) => m.rawHeader);

    const stateByToken = new Map();
    statesList.forEach((s) => {
      const tk = cleanClientStateToken(s?.name);
      if (tk && !stateByToken.has(tk)) stateByToken.set(tk, s);
    });

    const stateCounts = new Map();
    const distCounts = new Map();
    const clusterCounts = new Map();
    let unmatchedGeoCount = 0;
    let noGeoCount = 0;

    rawRecords.forEach((rec) => {
      const rawSt = stateHeaders.map((h) => String(rec?.[h] || '').trim()).find(Boolean) || '';
      const rawDist = distHeaders.map((h) => String(rec?.[h] || '').trim()).find(Boolean) || '';
      const rawClu = cluHeaders.map((h) => String(rec?.[h] || '').trim()).find(Boolean) || '';

      const firstSt = rawSt.split(',')[0].trim();
      const resolvedClu = (rawDist || rawClu)
        ? clusterResolver({ stateName: firstSt, districtName: rawDist, clusterName: rawClu })
        : null;

      if (!firstSt && !rawDist && !rawClu) {
        noGeoCount += 1;
      } else if ((rawDist || rawClu) && !resolvedClu) {
        unmatchedGeoCount += 1;
      }

      // Resolve canonical State from file value or inferred cluster
      const candidateStName = firstSt || resolvedClu?.state_name || '';
      if (candidateStName) {
        const stTok = cleanClientStateToken(candidateStName);
        const matchedSt = stateByToken.get(stTok);
        const key = matchedSt ? String(matchedSt._id || matchedSt.id) : stTok;
        if (key) {
          if (!stateCounts.has(key)) {
            stateCounts.set(key, {
              id: matchedSt ? String(matchedSt._id || matchedSt.id) : '',
              token: stTok,
              name: matchedSt?.name || candidateStName,
              count: 0,
            });
          }
          stateCounts.get(key).count += 1;
        }
      }

      if (rawDist) {
        const dKey = cleanClientDistrictToken(rawDist) || rawDist.toLowerCase();
        if (!distCounts.has(dKey)) distCounts.set(dKey, { name: rawDist, count: 0 });
        distCounts.get(dKey).count += 1;
      }

      // Always prefer canonical resolved DB cluster so stale/alias cluster strings collapse cleanly
      if (resolvedClu?.cluster_name) {
        const cKey = resolvedClu.cluster_id
          ? String(resolvedClu.cluster_id)
          : (cleanClientDistrictToken(resolvedClu.cluster_name) || resolvedClu.cluster_name.toLowerCase());
        if (!clusterCounts.has(cKey)) {
          clusterCounts.set(cKey, {
            key: cKey,
            id: resolvedClu.cluster_id || '',
            name: resolvedClu.cluster_name,
            code: resolvedClu.cluster_code || '',
            state_name: resolvedClu.state_name || firstSt || '',
            state_id: resolvedClu.state_id || '',
            unmatched: false,
            inferredFromDistrict: !resolvedClu.matched_directly,
            count: 0,
          });
        }
        clusterCounts.get(cKey).count += 1;
      } else if (rawClu) {
        const uTok = cleanClientDistrictToken(rawClu) || rawClu.toLowerCase();
        const cKey = `unmatched::${uTok}`;
        if (!clusterCounts.has(cKey)) {
          clusterCounts.set(cKey, {
            key: uTok,
            id: '',
            name: rawClu,
            code: '',
            state_name: firstSt || '',
            state_id: '',
            unmatched: true,
            inferredFromDistrict: false,
            count: 0,
          });
        }
        clusterCounts.get(cKey).count += 1;
      }
    });

    const states = Array.from(stateCounts.values()).sort((a, b) => b.count - a.count);
    const districts = Array.from(distCounts.values()).sort((a, b) => b.count - a.count);
    const clusters = Array.from(clusterCounts.values()).sort((a, b) => {
      if (Boolean(a.unmatched) !== Boolean(b.unmatched)) return a.unmatched ? 1 : -1;
      return b.count - a.count;
    });
    const matchedClusters = clusters.filter((c) => !c.unmatched);
    return {
      states,
      districts,
      clusters,
      matchedClusters,
      unmatchedGeoCount,
      noGeoCount,
      hasAny: states.length > 0 || districts.length > 0 || clusters.length > 0,
    };
  }, [rawRecords, headerMappings, statesList, clusterResolver]);

  // Auto-select unique State / District / Cluster from the uploaded file in Step 2 dropdowns
  useEffect(() => {
    if (!isOpen || !rawRecords.length || !fileName) return;
    if (!detectedGeoSummary.hasAny) return;
    const fileSig = `${fileName}__${rawRecords.length}__${statesList.length}__${allIndiaClusters.length}__${detectedGeoSummary.states.map((s) => s.name).join(',')}__${detectedGeoSummary.districts.map((d) => d.name).join(',')}__${detectedGeoSummary.matchedClusters.map((c) => c.name).join(',')}`;
    if (autoAppliedGeoFileRef.current === fileSig) return;

    const patch = {};
    if (!userTouchedGeoRef.current.state && detectedGeoSummary.states.length === 1) {
      const onlySt = detectedGeoSummary.states[0];
      if (onlySt.id && batchDefaults.default_state_id !== onlySt.id) {
        patch.default_state_id = onlySt.id;
        patch.default_state = onlySt.name;
      } else if (!onlySt.id && onlySt.name && batchDefaults.default_state !== onlySt.name) {
        patch.default_state = onlySt.name;
      }
    }
    if (!userTouchedGeoRef.current.district && detectedGeoSummary.districts.length === 1) {
      const onlyDist = detectedGeoSummary.districts[0];
      if (onlyDist.name && batchDefaults.default_district !== onlyDist.name) {
        patch.default_district = onlyDist.name;
      }
    }
    if (!userTouchedGeoRef.current.cluster && detectedGeoSummary.matchedClusters.length === 1) {
      const onlyClu = detectedGeoSummary.matchedClusters[0];
      if (onlyClu.name && batchDefaults.default_cluster !== onlyClu.name) {
        patch.default_cluster = onlyClu.name;
        patch.default_cluster_id = onlyClu.id || '';
        patch.default_cluster_code = onlyClu.code || '';
      }
      if (!userTouchedGeoRef.current.state && !patch.default_state_id && !batchDefaults.default_state_id && onlyClu.state_name) {
        const matchedSt = statesList.find(
          (s) =>
            (onlyClu.state_id && String(s._id || s.id) === String(onlyClu.state_id)) ||
            cleanClientStateToken(s.name) === cleanClientStateToken(onlyClu.state_name)
        );
        if (matchedSt) {
          patch.default_state_id = String(matchedSt._id || matchedSt.id);
          patch.default_state = matchedSt.name;
        }
      }
    }

    autoAppliedGeoFileRef.current = fileSig;
    if (Object.keys(patch).length > 0) {
      handleBatchDefaultChange(patch);
    }
  }, [isOpen, fileName, rawRecords.length, detectedGeoSummary, statesList.length, allIndiaClusters.length]);

  // Re-evaluate loaded preview rows whenever live Franchisee Clusters finish loading
  useEffect(() => {
    if (isOpen && rawRecords.length > 0 && allIndiaClusters.length > 0) {
      recomputeRows(rawRecords, headerMappings, selectedKeys, batchDefaults, captureCustomColumns, managedFieldOptions);
    }
  }, [allIndiaClusters]);

  // Also hydrate fallback states/clusters if parent meta finishes loading after modal opens
  useEffect(() => {
    if (!isOpen) return;
    if (statesList.length === 0 && Array.isArray(fallbackStates) && fallbackStates.length > 0) {
      setStatesList(fallbackStates);
    }
    if (allIndiaClusters.length === 0 && Array.isArray(fallbackClusters) && fallbackClusters.length > 0) {
      setAllIndiaClusters(fallbackClusters);
    }
  }, [isOpen, fallbackStates, fallbackClusters, statesList.length, allIndiaClusters.length]);

  // Cascading live Districts & Clusters whenever Default State changes
  useEffect(() => {
    if (!isOpen) return;
    if (!batchDefaults.default_state_id && !batchDefaults.default_state) {
      setDistrictsList([]);
      setClustersList([]);
      return;
    }
    const query = { stateId: batchDefaults.default_state_id, stateName: batchDefaults.default_state };
    Promise.all([
      enableDefaultFields?.district ? fetchBulkUploadDistricts(query) : Promise.resolve([]),
      enableDefaultFields?.cluster ? fetchBulkUploadClusters(query) : Promise.resolve([]),
    ]).then(([dists, clus]) => {
      const resolvedDists = (dists && dists.length > 0)
        ? dists
        : (Array.isArray(fallbackDistricts) ? fallbackDistricts : []).filter((d) => {
            const stId = String(d?.level_1 || d?.state_id || '');
            return (batchDefaults.default_state_id && stId === String(batchDefaults.default_state_id));
          });
      const resolvedClus = (clus && clus.length > 0)
        ? clus
        : (allIndiaClusters.length > 0 ? allIndiaClusters : (Array.isArray(fallbackClusters) ? fallbackClusters : [])).filter((c) => {
            const matchId = batchDefaults.default_state_id && String(c?.state_id || '') === String(batchDefaults.default_state_id);
            const matchName = batchDefaults.default_state && String(c?.state_name || '').trim().toLowerCase() === String(batchDefaults.default_state).trim().toLowerCase();
            return matchId || matchName;
          });
      setDistrictsList(resolvedDists);
      setClustersList(resolvedClus);
    });
  }, [isOpen, batchDefaults.default_state_id, batchDefaults.default_state]);

  // Re-evaluate rows cleanly whenever Step 1 checkboxes, schema, header mappings, or Step 2 defaults change
  const recomputeRows = (
    recordsToUse,
    mappingsToUse,
    activeKeysToUse,
    defaultsToUse,
    allowCustom,
    fieldOptionsToUse = managedFieldOptions
  ) => {
    if (!recordsToUse || recordsToUse.length === 0) {
      setPreviewRows([]);
      return;
    }
    const { rows } = buildValidatedPreviewRows({
      records: recordsToUse,
      headerMappings: mappingsToUse,
      activeFieldKeys: activeKeysToUse,
      fieldOptions: fieldOptionsToUse,
      batchDefaults: defaultsToUse,
      allowCustomColumns: allowCustom,
      clusterResolver,
    });
    setPreviewRows(rows);
  };

  const remapLoadedHeadersForSchema = (nextFieldOptions, currentSelectedKeys) => {
    if (rawHeaders.length === 0 || rawRecords.length === 0) return;
    const { headerMappings: freshMappings, autoActivatedKeys } = autoMapFileHeaders(
      rawHeaders,
      nextFieldOptions,
      rawRecords,
      { allowCustomColumns: captureCustomColumns }
    );
    const existingByHeader = new Map(headerMappings.map((m) => [m.rawHeader, m]));
    const nextKeySet = new Set(nextFieldOptions.map((f) => f.key));

    const mergedMappings = freshMappings.map((freshM) => {
      const prevM = existingByHeader.get(freshM.rawHeader);
      if (prevM && prevM.matchedVia === 'manual' && !prevM.skip && !prevM.isCustom && nextKeySet.has(prevM.targetKey)) {
        return prevM;
      }
      if (prevM && prevM.skip && (freshM.skip || freshM.isCustom)) {
        return prevM;
      }
      return freshM;
    });

    const reqKeys = nextFieldOptions.filter((f) => f.required).map((f) => f.key);
    const nextSelected = Array.from(
      new Set([...reqKeys, ...currentSelectedKeys, ...autoActivatedKeys].filter((k) => nextKeySet.has(k)))
    );

    setHeaderMappings(mergedMappings);
    setSelectedKeys(nextSelected);
    recomputeRows(rawRecords, mergedMappings, nextSelected, batchDefaults, captureCustomColumns, nextFieldOptions);
  };

  const handleToggleField = (fieldKey) => {
    const target = managedFieldOptions.find((f) => f.key === fieldKey);
    if (target?.required) return;
    setSelectedKeys((prev) => {
      const exists = prev.includes(fieldKey);
      const next = exists ? prev.filter((k) => k !== fieldKey) : [...prev, fieldKey];
      if (rawRecords.length > 0) {
        recomputeRows(rawRecords, headerMappings, next, batchDefaults, captureCustomColumns, managedFieldOptions);
      }
      return next;
    });
  };

  // Toggle whether a Step 1 field is Required vs Optional
  const handleToggleRequired = (fieldKey) => {
    const nextFieldOptions = managedFieldOptions.map((f) =>
      f.key === fieldKey ? { ...f, required: !f.required } : f
    );
    const updatedTarget = nextFieldOptions.find((f) => f.key === fieldKey);
    const nextSelected =
      updatedTarget?.required && !selectedKeys.includes(fieldKey)
        ? [...selectedKeys, fieldKey]
        : selectedKeys;

    setManagedFieldOptions(nextFieldOptions);
    if (nextSelected !== selectedKeys) {
      setSelectedKeys(nextSelected);
    }
    if (rawRecords.length > 0) {
      recomputeRows(rawRecords, headerMappings, nextSelected, batchDefaults, captureCustomColumns, nextFieldOptions);
    }
  };

  const handleAddCustomField = () => {
    const trimmedLabel = newFieldLabel.trim();
    if (!trimmedLabel) {
      setNewFieldNotice('Please enter a field name first.');
      return;
    }

    const baseKey = slugifyHeaderKey(trimmedLabel, managedFieldOptions.length);
    const existingMatch = managedFieldOptions.find(
      (f) => f.label.trim().toLowerCase() === trimmedLabel.toLowerCase() || f.key === baseKey
    );

    if (existingMatch) {
      if (!selectedKeys.includes(existingMatch.key) && !existingMatch.required) {
        const nextSelected = [...selectedKeys, existingMatch.key];
        setSelectedKeys(nextSelected);
        if (rawRecords.length > 0) {
          recomputeRows(rawRecords, headerMappings, nextSelected, batchDefaults, captureCustomColumns, managedFieldOptions);
        }
      }
      setNewFieldLabel('');
      setNewFieldNotice(`"${existingMatch.label}" already exists — activated in Step 1.`);
      return;
    }

    let uniqueKey = baseKey;
    let suffix = 2;
    const usedKeys = new Set(managedFieldOptions.map((f) => f.key));
    while (usedKeys.has(uniqueKey) || uniqueKey === '__skip__' || uniqueKey === '__custom__') {
      uniqueKey = `${baseKey}_${suffix}`;
      suffix += 1;
    }

    const newField = {
      key: uniqueKey,
      label: trimmedLabel,
      description: 'Custom field (editable & DB synced)',
      required: false,
      category: 'Custom',
      isCustomField: true,
      aliases: [trimmedLabel, uniqueKey],
    };

    const nextFieldOptions = [...managedFieldOptions, newField];
    const nextSelected = Array.from(new Set([...selectedKeys, uniqueKey]));

    setManagedFieldOptions(nextFieldOptions);
    setSelectedKeys(nextSelected);
    setNewFieldLabel('');
    setNewFieldNotice('');

    if (rawHeaders.length > 0 && rawRecords.length > 0) {
      remapLoadedHeadersForSchema(nextFieldOptions, nextSelected);
    }
  };

  const handleDeleteField = (fieldKey) => {
    const target = managedFieldOptions.find((f) => f.key === fieldKey);
    if (!target || target.required) return;

    const nextFieldOptions = managedFieldOptions.filter((f) => f.key !== fieldKey);
    const nextSelected = selectedKeys.filter((k) => k !== fieldKey);

    setManagedFieldOptions(nextFieldOptions);
    setSelectedKeys(nextSelected);
    setNewFieldNotice('');

    if (rawRecords.length > 0) {
      const nextMappings = headerMappings.map((m, idx) => {
        if (!m.skip && !m.isCustom && m.targetKey === fieldKey) {
          return {
            ...m,
            targetKey: slugifyHeaderKey(m.rawHeader, idx),
            targetLabel: m.rawHeader,
            skip: !captureCustomColumns,
            isCustom: captureCustomColumns,
            matchedVia: captureCustomColumns ? 'extra_custom' : 'unmapped',
          };
        }
        return m;
      });
      setHeaderMappings(nextMappings);
      recomputeRows(rawRecords, nextMappings, nextSelected, batchDefaults, captureCustomColumns, nextFieldOptions);
    }
  };

  const handleResetDefaultFields = () => {
    const reqKeys = fieldOptions.filter((f) => f.required).map((f) => f.key);
    const initial = Array.from(new Set([...reqKeys, ...defaultSelectedKeys]));
    const nextSelected = initial.length > 0 ? initial : fieldOptions.map((f) => f.key);
    setManagedFieldOptions(fieldOptions);
    setSelectedKeys(nextSelected);
    setNewFieldNotice('');

    if (rawHeaders.length > 0 && rawRecords.length > 0) {
      remapLoadedHeadersForSchema(fieldOptions, nextSelected);
    }
  };

  const handleApplyPreset = (preset) => {
    const existingKeySet = new Set(managedFieldOptions.map((f) => f.key));
    const reqKeys = managedFieldOptions.filter((f) => f.required).map((f) => f.key);
    const targetPresetKeys =
      preset.id === 'all'
        ? managedFieldOptions.map((f) => f.key)
        : (preset.keys || []).filter((k) => existingKeySet.has(k));
    const next = Array.from(new Set([...reqKeys, ...targetPresetKeys]));
    setSelectedKeys(next);
    if (rawRecords.length > 0) {
      recomputeRows(rawRecords, headerMappings, next, batchDefaults, captureCustomColumns, managedFieldOptions);
    }
  };

  const handleBatchDefaultChange = (patch) => {
    setBatchDefaults((prev) => {
      const next = { ...prev, ...patch };
      if (rawRecords.length > 0) {
        recomputeRows(rawRecords, headerMappings, selectedKeys, next, captureCustomColumns, managedFieldOptions);
      }
      return next;
    });
  };

  const handleFileSelected = async (file) => {
    if (!file) return;
    setParsingFile(true);
    setParseError('');
    setSubmitResult(null);

    try {
      const { headers, records, fileName: parsedName } = await parseSpreadsheetFile(file);
      if (headers.length === 0 || records.length === 0) {
        setParseError('The uploaded file appears empty or contains only headers.');
        setParsingFile(false);
        return;
      }

      const { headerMappings: autoMappings, autoActivatedKeys } = autoMapFileHeaders(
        headers,
        managedFieldOptions,
        records,
        { allowCustomColumns: captureCustomColumns }
      );

      // Dynamically enable Step 1 checkboxes for every DB field found inside the uploaded file
      const reqKeys = managedFieldOptions.filter((f) => f.required).map((f) => f.key);
      const nextSelected = Array.from(new Set([...reqKeys, ...selectedKeys, ...autoActivatedKeys]));

      setFileName(parsedName);
      setRawHeaders(headers);
      setRawRecords(records);
      setHeaderMappings(autoMappings);
      setSelectedKeys(nextSelected);
      setShowColumnMapper(true);
      setSelectedImportFilter({ states: [], clusters: [] });
      userTouchedGeoRef.current = { state: false, district: false, cluster: false };
      autoAppliedGeoFileRef.current = '';

      const clearedGeoDefaults = {
        ...batchDefaults,
        default_state_id: '',
        default_state: '',
        default_district: '',
        default_cluster_id: '',
        default_cluster: '',
        default_cluster_code: '',
        override_geo: false,
      };
      setBatchDefaults(clearedGeoDefaults);
      recomputeRows(records, autoMappings, nextSelected, clearedGeoDefaults, captureCustomColumns, managedFieldOptions);
    } catch (err) {
      setParseError(err.message || 'Failed to parse spreadsheet file.');
    } finally {
      setParsingFile(false);
    }
  };

  // Allows user to dynamically change which Database field an uploaded file column maps into
  const handleReassignColumnMapping = (rawHeader, newTargetValue) => {
    const nextMappings = headerMappings.map((m, idx) => {
      if (m.rawHeader !== rawHeader) return m;
      if (newTargetValue === '__skip__') {
        return { ...m, skip: true, isCustom: false, matchedVia: 'unmapped' };
      }
      if (newTargetValue === '__custom__') {
        const customKey = slugifyHeaderKey(rawHeader, idx);
        return {
          ...m,
          targetKey: customKey,
          targetLabel: rawHeader,
          skip: false,
          isCustom: true,
          matchedVia: 'extra_custom',
        };
      }
      const fieldMeta = managedFieldOptions.find((f) => f.key === newTargetValue);
      return {
        ...m,
        targetKey: newTargetValue,
        targetLabel: fieldMeta?.label || newTargetValue,
        skip: false,
        isCustom: false,
        matchedVia: 'manual',
      };
    });

    let nextSelected = [...selectedKeys];
    if (newTargetValue !== '__skip__' && newTargetValue !== '__custom__' && !nextSelected.includes(newTargetValue)) {
      nextSelected.push(newTargetValue);
      setSelectedKeys(nextSelected);
    }

    setHeaderMappings(nextMappings);
    recomputeRows(rawRecords, nextMappings, nextSelected, batchDefaults, captureCustomColumns, managedFieldOptions);
  };

  const handleToggleCustomMode = (checked) => {
    setCaptureCustomColumns(checked);
    const nextMappings = headerMappings.map((m) => {
      if (m.matchedVia === 'extra_custom' || m.matchedVia === 'unmapped') {
        return {
          ...m,
          skip: !checked,
          isCustom: checked,
          matchedVia: checked ? 'extra_custom' : 'unmapped',
        };
      }
      return m;
    });
    setHeaderMappings(nextMappings);
    if (rawRecords.length > 0) {
      recomputeRows(rawRecords, nextMappings, selectedKeys, batchDefaults, checked);
    }
  };

  const handleInlineCellEdit = (rowIndex, fieldKey, value) => {
    setPreviewRows((prev) =>
      prev.map((r) => {
        if (r._rowIndex !== rowIndex) return r;
        const updated = { ...r, [fieldKey]: value };
        return revalidateSingleRow(updated, managedFieldOptions, selectedKeys, batchDefaults, clusterResolver);
      })
    );
  };

  const handleRemovePreviewRow = (rowIndex) => {
    setPreviewRows((prev) => prev.filter((r) => r._rowIndex !== rowIndex));
    setSelectedRowIndices((prev) => {
      if (!prev.has(rowIndex)) return prev;
      const next = new Set(prev);
      next.delete(rowIndex);
      return next;
    });
  };

  const handleToggleSelectRow = (rowIndex) => {
    setSelectedRowIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    const visibleIds = filteredPreviewRows.map((r) => r._rowIndex);
    if (visibleIds.length === 0) return;
    const allVisibleSelected = visibleIds.every((id) => selectedRowIndices.has(id));
    setSelectedRowIndices((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleSelectAllInvalid = () => {
    setSelectedRowIndices(new Set(errorRows.map((r) => r._rowIndex)));
    if (errorRows.length > 0) setReviewFilter('errors');
  };

  const handleDeleteSelectedRows = () => {
    if (selectedRowIndices.size === 0) return;
    setPreviewRows((prev) => prev.filter((r) => !selectedRowIndices.has(r._rowIndex)));
    setSelectedRowIndices(new Set());
  };

  const handleDeleteAllInvalid = () => {
    if (errorRows.length === 0) return;
    const invalidIds = new Set(errorRows.map((r) => r._rowIndex));
    setPreviewRows((prev) => prev.filter((r) => !invalidIds.has(r._rowIndex)));
    setSelectedRowIndices((prev) => {
      const next = new Set(prev);
      invalidIds.forEach((id) => next.delete(id));
      return next;
    });
    if (reviewFilter === 'errors') setReviewFilter('all');
  };

  const activeFieldList = useMemo(
    () => managedFieldOptions.filter((f) => f.required || selectedKeys.includes(f.key)),
    [managedFieldOptions, selectedKeys]
  );

  const isFieldSchemaCustomized = useMemo(
    () =>
      managedFieldOptions.length !== fieldOptions.length ||
      managedFieldOptions.some(
        (f, idx) =>
          fieldOptions[idx]?.key !== f.key ||
          Boolean(fieldOptions[idx]?.required) !== Boolean(f.required)
      ),
    [managedFieldOptions, fieldOptions]
  );

  const customMappedColumns = useMemo(
    () => (captureCustomColumns ? headerMappings.filter((m) => !m.skip && m.isCustom) : []),
    [captureCustomColumns, headerMappings]
  );

  const mappedColumnsCount = useMemo(
    () => headerMappings.filter((m) => !m.skip).length,
    [headerMappings]
  );

  const renamedCount = useMemo(
    () => headerMappings.filter((m) => !m.skip && ['auto_alias', 'smart_rename'].includes(m.matchedVia)).length,
    [headerMappings]
  );

  const validRows = useMemo(() => previewRows.filter((r) => r._isValid), [previewRows]);
  const errorRows = useMemo(() => previewRows.filter((r) => !r._isValid), [previewRows]);

  const hasImportFilter =
    selectedImportFilter.states.length > 0 || selectedImportFilter.clusters.length > 0;

  const rowMatchesImportFilter = (row) => {
    if (!hasImportFilter) return true;
    const rowStateTok = cleanClientStateToken(
      row.state_name || row.state || row._resolvedCluster?.state_name || ''
    );
    const rowCluKey = row._resolvedCluster?.cluster_id
      ? String(row._resolvedCluster.cluster_id)
      : (cleanClientDistrictToken(
          row._resolvedCluster?.cluster_name || row.cluster_name || row.cluster || ''
        ) || '');
    const rowCluRawTok = cleanClientDistrictToken(
      row._resolvedCluster?.cluster_name || row.cluster_name || row.cluster || ''
    );
    if (selectedImportFilter.states.length > 0 && rowStateTok && selectedImportFilter.states.includes(rowStateTok)) {
      return true;
    }
    if (
      selectedImportFilter.clusters.length > 0 &&
      ((rowCluKey && selectedImportFilter.clusters.includes(rowCluKey)) ||
        (rowCluRawTok && selectedImportFilter.clusters.includes(rowCluRawTok)))
    ) {
      return true;
    }
    return false;
  };

  const importableRows = useMemo(
    () => (hasImportFilter ? validRows.filter(rowMatchesImportFilter) : validRows),
    [validRows, hasImportFilter, selectedImportFilter]
  );

  const filteredPreviewRows = useMemo(() => {
    if (reviewFilter === 'valid') return validRows;
    if (reviewFilter === 'errors') return errorRows;
    return previewRows;
  }, [previewRows, validRows, errorRows, reviewFilter]);

  const previewTotalPages = Math.max(1, Math.ceil(filteredPreviewRows.length / PREVIEW_PAGE_SIZE));
  const safePreviewPage = Math.min(previewPage, previewTotalPages);
  const paginatedPreviewRows = useMemo(() => {
    const start = (safePreviewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredPreviewRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredPreviewRows, safePreviewPage]);

  useEffect(() => {
    setPreviewPage(1);
  }, [reviewFilter, previewRows.length]);

  const handleConfirmImport = async () => {
    if (importableRows.length === 0 || typeof onSubmitImport !== 'function') return;
    setSubmitting(true);
    setUploadProgress(null);
    setParseError('');
    try {
      const customFieldsMeta = managedFieldOptions.filter((f) => f.isCustomField);
      const requiredFields = managedFieldOptions.filter((f) => f.required).map((f) => f.key);
      const preparedValidRows = importableRows.map((row) => {
        const mergedCustom = { ...(row._customFields || {}) };
        customFieldsMeta.forEach((f) => {
          if (selectedKeys.includes(f.key) && row[f.key] !== undefined && String(row[f.key]).trim() !== '') {
            mergedCustom[f.key] = String(row[f.key]).trim();
          }
        });
        return {
          ...row,
          cluster_id: row._resolvedCluster?.cluster_id || row.cluster_id || null,
          cluster_name: row._resolvedCluster?.cluster_name || row.cluster_name || row.cluster || '',
          cluster_code: row._resolvedCluster?.cluster_code || row.cluster_code || '',
          _customFields: mergedCustom,
        };
      });

      const res = await onSubmitImport(preparedValidRows, {
        allRows: previewRows,
        fileName,
        rawHeaders,
        headerMappings,
        activeFieldKeys: selectedKeys,
        activeFields: activeFieldList,
        requiredFields,
        fieldOptions: managedFieldOptions,
        batchDefaults,
        captureCustomColumns,
        onProgress: (done, total) => setUploadProgress({ done, total }),
      });
      setSubmitResult(res || { success: true, message: `Imported ${preparedValidRows.length} record(s).` });
    } catch (err) {
      setParseError(err?.response?.data?.message || err?.message || 'Bulk upload failed.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-6xl max-h-[93vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 bg-white dark:bg-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 shrink-0">
              <FiFileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black text-slate-900 dark:text-white truncate">{title}</h2>
                {badgeText && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {badgeText}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40 dark:bg-slate-900/20">
          {/* STEP 1: CHOOSE FIELDS CHECKBOXES + QUICK PRESETS */}
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-800 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-indigo-600 text-white text-xs font-bold">
                  <FiCheckSquare className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                    Step 1: Choose Fields to Extract from CSV / Excel
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tick fields to extract. Click any field&apos;s <span className="font-bold text-emerald-700 dark:text-emerald-300">Required</span> / <span className="font-bold text-slate-600 dark:text-slate-300">Optional</span> pill to choose what is mandatory, or add/delete fields below.
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {activeFieldList.length} of {managedFieldOptions.length} Active • {managedFieldOptions.filter((f) => f.required).length} Required
                </span>
              </div>

              {presets.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Presets:</span>
                  {presets.map((p) => {
                    const existingKeySet = new Set(managedFieldOptions.map((f) => f.key));
                    const targetKeys =
                      p.id === 'all'
                        ? managedFieldOptions.map((f) => f.key)
                        : (p.keys || []).filter((k) => existingKeySet.has(k));
                    const isMatch =
                      targetKeys.every((k) => selectedKeys.includes(k)) &&
                      selectedKeys.filter((k) => !managedFieldOptions.find((f) => f.key === k)?.required).length ===
                        targetKeys.filter((k) => !managedFieldOptions.find((f) => f.key === k)?.required).length;
                    return (
                      <button
                        key={p.id || p.label}
                        type="button"
                        onClick={() => handleApplyPreset(p)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                          isMatch
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {managedFieldOptions.map((field) => {
                const isChecked = field.required || selectedKeys.includes(field.key);
                return (
                  <div
                    key={field.key}
                    onClick={() => !field.required && handleToggleField(field.key)}
                    className={`p-2.5 rounded-xl border transition-all flex items-start gap-2.5 select-none ${
                      field.required ? 'cursor-default' : 'cursor-pointer'
                    } ${
                      isChecked
                        ? field.highlight
                          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
                          : 'bg-indigo-50/40 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700'
                        : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={field.required}
                      onChange={() => handleToggleField(field.key)}
                      onClick={(e) => e.stopPropagation()}
                      className="mt-0.5 rounded-sm accent-indigo-600 cursor-pointer disabled:cursor-default"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight truncate">
                            {field.label}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleRequired(field.key);
                            }}
                            title={field.required ? 'Required — click to make Optional' : 'Optional — click to mark Required'}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer shrink-0 ${
                              field.required
                                ? 'bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-600 border-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {field.required ? 'Required ✓' : 'Optional'}
                          </button>
                          {!field.required && field.category && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                                field.isCustomField
                                  ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300'
                                  : 'bg-slate-100/80 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400'
                              }`}
                            >
                              {field.category}
                            </span>
                          )}
                        </div>
                        {!field.required && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteField(field.key);
                            }}
                            title={`Delete "${field.label}" field`}
                            aria-label={`Delete ${field.label}`}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0"
                          >
                            <FiTrash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {field.description && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {field.description}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Step 1 Custom Field Creator & Reset Controls */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={newFieldLabel}
                    onChange={(e) => {
                      setNewFieldLabel(e.target.value);
                      if (newFieldNotice) setNewFieldNotice('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomField();
                      }
                    }}
                    placeholder="Add custom field name (e.g., Tender Name, WhatsApp No, Capacity)..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomField}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                  >
                    <FiPlus className="w-3.5 h-3.5" />
                    Add Field
                  </button>
                </div>

                {isFieldSchemaCustomized && (
                  <button
                    type="button"
                    onClick={handleResetDefaultFields}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <FiRefreshCw className="w-3 h-3" />
                    Reset Default Fields
                  </button>
                )}
              </div>

              {newFieldNotice && (
                <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">{newFieldNotice}</p>
              )}

              {allowCustomColumns && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={captureCustomColumns}
                      onChange={(e) => handleToggleCustomMode(e.target.checked)}
                      className="rounded-sm accent-amber-600"
                    />
                    <span>
                      Auto-Capture Unmapped Extra Columns (e.g., Meta Lead Ads custom survey questions) as Custom DB Fields
                    </span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* STEP 2: DYNAMIC BATCH DEFAULTS (100% Live MongoDB Dropdowns) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FiSliders className="text-indigo-600 w-4 h-4" />
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                    Step 2: Dynamic Batch Defaults (Fallback for Missing / Unticked Fields)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Fetched dynamically from live database — automatically applied only where file rows omit these values
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDefaultsPanel((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-600 dark:text-indigo-300 flex items-center gap-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                {showDefaultsPanel ? (
                  <>
                    Collapse <FiChevronUp />
                  </>
                ) : (
                  <>
                    Expand <FiChevronDown />
                  </>
                )}
              </button>
            </div>

            {showDefaultsPanel && (
              <div className="space-y-3 pt-1">
                {typeof renderExtraBatchDefaults === 'function' &&
                  renderExtraBatchDefaults({
                    batchDefaults,
                    handleBatchDefaultChange,
                    setBatchDefaults,
                  })}

                {rawRecords.length > 0 && (enableDefaultFields?.state || enableDefaultFields?.cluster) && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/50 px-3 py-2.5 text-[11px] space-y-2">
                    {detectedGeoSummary.hasAny || detectedGeoSummary.unmatchedGeoCount > 0 || detectedGeoSummary.noGeoCount > 0 ? (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-600 dark:text-slate-300 mr-1">
                            Detected in file (click to filter import):
                          </span>
                          {detectedGeoSummary.states.slice(0, 12).map((st) => {
                            const tok = st.token || cleanClientStateToken(st.name);
                            const isSel = selectedImportFilter.states.includes(tok);
                            return (
                              <button
                                key={`det-st-${st.name}`}
                                type="button"
                                onClick={() => {
                                  setSelectedImportFilter((prev) => {
                                    const exists = prev.states.includes(tok);
                                    return {
                                      ...prev,
                                      states: exists ? prev.states.filter((x) => x !== tok) : [...prev.states, tok],
                                    };
                                  });
                                }}
                                title="Click to toggle filter-to-import for this State (leave none selected to import ALL detected rows with their own geo)"
                                className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold cursor-pointer transition-colors ${
                                  isSel
                                    ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                                    : 'bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800 hover:border-teal-400'
                                }`}
                              >
                                State: {st.name} ({st.count})
                              </button>
                            );
                          })}
                          {detectedGeoSummary.clusters.slice(0, 15).map((cl) => {
                            const cKey = cl.id ? String(cl.id) : (cleanClientDistrictToken(cl.name) || cl.name.toLowerCase());
                            const isSel = selectedImportFilter.clusters.includes(cKey);
                            return (
                              <button
                                key={`det-cl-${cl.unmatched ? 'u-' : ''}${cl.name}`}
                                type="button"
                                onClick={() => {
                                  setSelectedImportFilter((prev) => {
                                    const exists = prev.clusters.includes(cKey);
                                    return {
                                      ...prev,
                                      clusters: exists ? prev.clusters.filter((x) => x !== cKey) : [...prev.clusters, cKey],
                                    };
                                  });
                                }}
                                title={
                                  cl.unmatched
                                    ? 'Cluster text in file did not match any active DB cluster'
                                    : cl.inferredFromDistrict
                                    ? `Auto-resolved from District to DB Cluster ${cl.name}${cl.code ? ` (${cl.code})` : ''}`
                                    : `Matched DB Cluster ${cl.name}${cl.code ? ` (${cl.code})` : ''}`
                                }
                                className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold cursor-pointer transition-colors ${
                                  cl.unmatched
                                    ? isSel
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:border-amber-500'
                                    : isSel
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                    : 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:border-indigo-400'
                                }`}
                              >
                                {cl.unmatched ? 'Unmatched Cluster' : 'Cluster'}: {cl.name}
                                {cl.code && cl.code !== cl.name ? ` [${cl.code}]` : ''} ({cl.count})
                              </button>
                            );
                          })}
                          {detectedGeoSummary.unmatchedGeoCount > 0 && (
                            <span
                              title="Rows that have a District or Cluster string which could not be matched to any active Franchisee Cluster in the connected DB"
                              className="px-2 py-0.5 rounded-full border text-[10.5px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                            >
                              Unmatched District/Cluster ({detectedGeoSummary.unmatchedGeoCount})
                            </span>
                          )}
                          {detectedGeoSummary.noGeoCount > 0 && (
                            <span
                              title="Rows with blank State, District, and Cluster (will use Step 2 fallback defaults if selected below)"
                              className="px-2 py-0.5 rounded-full border text-[10.5px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                            >
                              No Geo ({detectedGeoSummary.noGeoCount})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                          {hasImportFilter ? (
                            <>
                              <span className="text-[10.5px] font-bold text-indigo-700 dark:text-indigo-300">
                                Filtered Import: {importableRows.length} of {validRows.length} valid row(s) matching selected State/Cluster(s)
                              </span>
                              <button
                                type="button"
                                onClick={() => setSelectedImportFilter({ states: [], clusters: [] })}
                                className="px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 text-[10.5px] font-bold hover:bg-indigo-50 cursor-pointer"
                              >
                                Import All Detected
                              </button>
                            </>
                          ) : (
                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              All detected rows included — each row keeps its own State, District &amp; resolved DB Cluster. Click chip(s) above to import only specific State/Cluster(s).
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        No State / Cluster found in file — select manually below to assign to uploaded rows.
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {enableDefaultFields?.state && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Default State {loadingMeta ? '(Loading...)' : ''}
                    </label>
                    <select
                      value={batchDefaults.default_state_id}
                      onChange={(e) => {
                        userTouchedGeoRef.current.state = true;
                        const sid = e.target.value;
                        const matched = statesList.find((s) => String(s._id || s.id) === sid);
                        handleBatchDefaultChange({
                          default_state_id: sid,
                          default_state: matched?.name || '',
                          default_district: '',
                          default_cluster_id: '',
                          default_cluster: '',
                          default_cluster_code: '',
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                    >
                      <option value="">
                        {detectedGeoSummary.states.length > 1
                          ? `-- Multiple (${detectedGeoSummary.states.length}) states detected — auto-matched per row --`
                          : '-- Auto-detect from file --'}
                      </option>
                      {statesList.map((st) => (
                        <option key={st._id || st.id} value={st._id || st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {enableDefaultFields?.district && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Default District / City
                    </label>
                    <select
                      value={batchDefaults.default_district}
                      disabled={!batchDefaults.default_state_id}
                      onChange={(e) => {
                        userTouchedGeoRef.current.district = true;
                        handleBatchDefaultChange({ default_district: e.target.value });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white disabled:opacity-50"
                    >
                      <option value="">
                        {batchDefaults.default_state_id ? '-- Auto-detect from file --' : 'Select Default State first'}
                      </option>
                      {districtsList.map((d) => (
                        <option key={d._id || d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {enableDefaultFields?.cluster && (() => {
                  const hasStateSelected = Boolean(batchDefaults.default_state_id || batchDefaults.default_state);
                  const availableClusters = hasStateSelected
                    ? (clustersList.length > 0 ? clustersList : allIndiaClusters.filter((c) =>
                        String(c?.state_id || '') === String(batchDefaults.default_state_id || '') ||
                        String(c?.state_name || '').trim().toLowerCase() === String(batchDefaults.default_state || '').trim().toLowerCase()
                      ))
                    : allIndiaClusters;
                  return (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Default Franchisee Cluster
                      </label>
                      <select
                        value={batchDefaults.default_cluster}
                        onChange={(e) => {
                          userTouchedGeoRef.current.cluster = true;
                          const cName = e.target.value;
                          const matchedCluster = availableClusters.find((c) => c.cluster_name === cName) ||
                            allIndiaClusters.find((c) => c.cluster_name === cName);
                          const patch = {
                            default_cluster: matchedCluster?.cluster_name || cName,
                            default_cluster_id: matchedCluster?._id ? String(matchedCluster._id) : '',
                            default_cluster_code: matchedCluster?.cluster_code || '',
                          };
                          if (!hasStateSelected && matchedCluster?.state_name) {
                            const matchedState = statesList.find(
                              (s) =>
                                (matchedCluster.state_id && String(s._id || s.id) === String(matchedCluster.state_id)) ||
                                String(s.name || '').trim().toLowerCase() === String(matchedCluster.state_name).trim().toLowerCase()
                            );
                            if (matchedState) {
                              patch.default_state_id = String(matchedState._id || matchedState.id);
                              patch.default_state = matchedState.name;
                            } else {
                              patch.default_state = matchedCluster.state_name;
                            }
                          }
                          handleBatchDefaultChange(patch);
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                      >
                        <option value="">
                          {detectedGeoSummary.matchedClusters.length > 1
                            ? `-- Multiple (${detectedGeoSummary.matchedClusters.length}) clusters detected — auto-matched per row --`
                            : hasStateSelected
                            ? '-- Auto-match from DB --'
                            : (availableClusters.length > 0 ? '-- Select Cluster (all states) --' : 'No clusters loaded')}
                        </option>
                        {availableClusters.map((c) => (
                          <option key={c._id || c.cluster_name} value={c.cluster_name}>
                            {c.cluster_name}
                            {c.cluster_code && c.cluster_code !== c.cluster_name ? ` (${c.cluster_code})` : ''}
                            {!hasStateSelected && c.state_name ? ` — ${c.state_name}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })()}

                {enableDefaultFields?.epcType && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Default EPC Classification Type
                    </label>
                    <select
                      value={batchDefaults.default_epc_type}
                      onChange={(e) => handleBatchDefaultChange({ default_epc_type: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                    >
                      <option value="">-- Auto-classify from GST / Orders --</option>
                      {epcTypesList.map((t) => (
                        <option key={t._id || t.name} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {enableDefaultFields?.leadSource && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Default Lead Source
                    </label>
                    <select
                      value={batchDefaults.default_lead_source}
                      onChange={(e) => handleBatchDefaultChange({ default_lead_source: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                    >
                      <option value="">-- Use file column / auto --</option>
                      {leadSourcesList.map((src) => (
                        <option key={src.value || src} value={src.value || src}>
                          {src.label || src}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {enableDefaultFields?.remarks && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Default Campaign Note / Remarks
                    </label>
                    <input
                      type="text"
                      value={batchDefaults.default_remarks}
                      onChange={(e) => handleBatchDefaultChange({ default_remarks: e.target.value })}
                      placeholder="Optional fallback note for missing rows"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                    />
                  </div>
                )}
                </div>

                {allowGeoOverride && (enableDefaultFields?.state || enableDefaultFields?.cluster) && (
                  <label className="flex items-start gap-2 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/25 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(batchDefaults.override_geo)}
                      onChange={(e) => handleBatchDefaultChange({ override_geo: e.target.checked })}
                      className="mt-0.5 rounded-sm accent-indigo-600 cursor-pointer"
                    />
                    <span>
                      <strong className="text-indigo-800 dark:text-indigo-300">
                        Upload State / Cluster-wise (Apply selected State / District / Cluster to ALL rows)
                      </strong>
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        When checked, overrides file State/District/Cluster values with your Step 2 selection so you can run campaigns directly on that State or Cluster.
                      </span>
                    </span>
                  </label>
                )}

                {/* Kit-wise & Custom Group Assignment + Inline Create (Lead Marketing only) */}
                {enableDefaultFields.groups && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                        Assign Kit-wise / Custom Group(s) to Uploaded Batch
                      </span>
                      <p className="text-[10px] text-slate-500">
                        Select existing Kit groups (1 kW, 2 kW, 3 kW, etc.) or create a new group to filter later across EPCs, Maps &amp; Campaigns
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const trimmed = newGroupName.trim();
                            if (!trimmed || creatingGroup) return;
                            try {
                              setCreatingGroup(true);
                              const res = await createBulkUploadGroup({ name: trimmed });
                              const created = res?.data;
                              if (created?._id) {
                                setGroupsList((prev) =>
                                  prev.some((g) => String(g._id) === String(created._id)) ? prev : [...prev, created]
                                );
                                handleBatchDefaultChange({
                                  default_group_ids: Array.from(new Set([...(batchDefaults.default_group_ids || []), created._id])),
                                  default_group_names: Array.from(new Set([...(batchDefaults.default_group_names || []), created.name])),
                                });
                                setNewGroupName('');
                              }
                            } catch (_) {} finally {
                              setCreatingGroup(false);
                            }
                          }
                        }}
                        placeholder="New group name (e.g. 2 kW Group / Subsidy EPCs)"
                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs w-56"
                      />
                      <button
                        type="button"
                        disabled={!newGroupName.trim() || creatingGroup}
                        onClick={async () => {
                          const trimmed = newGroupName.trim();
                          if (!trimmed || creatingGroup) return;
                          try {
                            setCreatingGroup(true);
                            const res = await createBulkUploadGroup({ name: trimmed });
                            const created = res?.data;
                            if (created?._id) {
                              setGroupsList((prev) =>
                                prev.some((g) => String(g._id) === String(created._id)) ? prev : [...prev, created]
                              );
                              handleBatchDefaultChange({
                                default_group_ids: Array.from(new Set([...(batchDefaults.default_group_ids || []), created._id])),
                                default_group_names: Array.from(new Set([...(batchDefaults.default_group_names || []), created.name])),
                              });
                              setNewGroupName('');
                            }
                          } catch (_) {} finally {
                            setCreatingGroup(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <FiPlus className="w-3 h-3" /> {creatingGroup ? 'Creating...' : 'Create Group'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {groupsList.map((g) => {
                      const selectedIds = batchDefaults.default_group_ids || [];
                      const isChecked = selectedIds.some((id) => String(id) === String(g._id));
                      return (
                        <button
                          key={g._id}
                          type="button"
                          onClick={() => {
                            const nextIds = isChecked
                              ? selectedIds.filter((id) => String(id) !== String(g._id))
                              : [...selectedIds, g._id];
                            const nextNames = groupsList
                              .filter((item) => nextIds.some((id) => String(id) === String(item._id)))
                              .map((item) => item.name);
                            handleBatchDefaultChange({
                              default_group_ids: nextIds,
                              default_group_names: nextNames,
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition inline-flex items-center gap-1.5 ${
                            isChecked
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          <span>{g.name}</span>
                          {g.group_type === 'kit' && (
                            <span
                              className={`text-[9px] px-1.5 py-0.2 rounded-full uppercase ${
                                isChecked ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              }`}
                            >
                              Kit
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {groupsList.length === 0 && (
                      <span className="text-[11px] text-slate-400">Loading dynamic kit &amp; custom groups...</span>
                    )}
                  </div>
                </div>
                )}
              </div>
            )}
          </div>

          {/* FILE DROPZONE + DYNAMIC TEMPLATE DOWNLOAD */}
          <div className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-5 text-center space-y-3">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-left flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600">
                  <FiUploadCloud className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {fileName ? `Loaded: ${fileName} (${previewRows.length} rows)` : 'Upload Excel (.xlsx) or CSV File'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Supports Meta Lead Ads UTF-16 exports, standard CSV/TSV & Excel `.xlsx`. Column headers auto-rename to match DB fields.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={parsingFile}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                >
                  <FiUploadCloud className="w-4 h-4" />
                  {parsingFile ? 'Reading File...' : fileName ? 'Change File' : 'Choose Excel / CSV'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() =>
                    downloadDynamicSampleTemplate({
                      fileName: sampleFileName,
                      fieldOptions: managedFieldOptions,
                      activeFieldKeys: selectedKeys,
                      sampleRows,
                    })
                  }
                  className="px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FiDownload className="w-3.5 h-3.5" />
                  Download Dynamic Sample ({activeFieldList.length} cols)
                </button>
              </div>
            </div>

            {parseError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold text-left flex items-center gap-2">
                <FiAlertTriangle className="shrink-0" /> {parseError}
              </div>
            )}
          </div>

          {/* DYNAMIC COLUMN AUTO-RENAMING & MAPPING TRANSLATOR */}
          {rawHeaders.length > 0 && (
            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-800 p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <FiRefreshCw className="text-indigo-600 w-4 h-4" />
                    Auto-Matched & Renamed Columns (File Column → Database Field)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {mappedColumnsCount} of {rawHeaders.length} file columns mapped to database fields
                    {renamedCount > 0 ? ` • ${renamedCount} column name(s) automatically translated` : ''}.
                    Adjust any dropdown below to re-map live before saving.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowColumnMapper((v) => !v)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                >
                  {showColumnMapper ? 'Hide Column Translator' : 'Show Column Translator'}
                </button>
              </div>

              {showColumnMapper && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                  {headerMappings.map((m) => {
                    const badge = MATCH_BADGE_MAP[m.matchedVia] || MATCH_BADGE_MAP.unmapped;
                    const selectVal = m.skip ? '__skip__' : m.isCustom ? '__custom__' : m.targetKey;
                    return (
                      <div
                        key={m.rawHeader}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate" title={m.rawHeader}>
                            File: {m.rawHeader}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        {m.sampleValue && (
                          <p className="text-[10px] text-slate-400 truncate">e.g., "{m.sampleValue}"</p>
                        )}
                        <div className="flex items-center gap-1.5">
                          <FiArrowRight className="text-indigo-500 w-3 h-3 shrink-0" />
                          <select
                            value={selectVal}
                            onChange={(e) => handleReassignColumnMapping(m.rawHeader, e.target.value)}
                            className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-900 dark:text-white"
                          >
                            {managedFieldOptions.map((f) => (
                              <option key={f.key} value={f.key}>
                                DB: {f.label} [{f.key}]
                              </option>
                            ))}
                            {allowCustomColumns && (
                              <option value="__custom__">
                                Custom Field [{slugifyHeaderKey(m.rawHeader)}]
                              </option>
                            )}
                            <option value="__skip__">-- Skip Column --</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: INTERACTIVE REVIEW & INLINE CORRECTION GRID */}
          {previewRows.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                    Step 3: Review & Inline Correction Grid
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Showing canonical Database column names. Click any cell to fix missing/invalid values before saving.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setReviewFilter('all')}
                    className={`px-3 py-1 rounded-lg border cursor-pointer ${
                      reviewFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    All ({previewRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('valid')}
                    className={`px-3 py-1 rounded-lg border cursor-pointer ${
                      reviewFilter === 'valid'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    }`}
                  >
                    Ready ({validRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('errors')}
                    className={`px-3 py-1 rounded-lg border cursor-pointer ${
                      reviewFilter === 'errors'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    Needs Fix ({errorRows.length})
                  </button>
                </div>
              </div>

              {(errorRows.length > 0 || selectedRowIndices.size > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {errorRows.length > 0 && (
                      <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                        <FiAlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {errorRows.length} invalid / fake / incomplete lead(s) filtered for review
                      </span>
                    )}
                    {selectedRowIndices.size > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black">
                        {selectedRowIndices.size} selected
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {errorRows.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSelectAllInvalid}
                        className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 text-[11px] font-bold hover:bg-rose-100/70 cursor-pointer"
                      >
                        Select All Needs Fix ({errorRows.length})
                      </button>
                    )}
                    {selectedRowIndices.size > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedRowIndices(new Set())}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-[11px] font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteSelectedRows}
                          className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                        >
                          <FiTrash2 className="w-3 h-3" /> Delete Selected ({selectedRowIndices.size})
                        </button>
                      </>
                    )}
                    {reviewFilter === 'errors' && errorRows.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDeleteAllInvalid}
                        className="px-3 py-1 rounded-lg border border-rose-600 bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FiTrash2 className="w-3 h-3" /> Remove All Invalid ({errorRows.length})
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-auto max-h-80">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-900/80 text-[10px] uppercase font-bold text-slate-600 dark:text-slate-300 sticky top-0 z-10">
                    <tr>
                      <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 w-9 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredPreviewRows.length > 0 &&
                            filteredPreviewRows.every((r) => selectedRowIndices.has(r._rowIndex))
                          }
                          ref={(el) => {
                            if (el) {
                              const some = filteredPreviewRows.some((r) => selectedRowIndices.has(r._rowIndex));
                              const all =
                                filteredPreviewRows.length > 0 &&
                                filteredPreviewRows.every((r) => selectedRowIndices.has(r._rowIndex));
                              el.indeterminate = some && !all;
                            }
                          }}
                          onChange={handleToggleSelectAllVisible}
                          title="Select or unselect all rows in current view"
                          className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                        />
                      </th>
                      <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 w-10">#</th>
                      <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 w-24">Status</th>
                      <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 min-w-[165px]">
                        Auto Cluster & State
                      </th>
                      {activeFieldList.map((f) => {
                        const sourceMapping = headerMappings.find((m) => !m.skip && !m.isCustom && m.targetKey === f.key);
                        const wasRenamed = sourceMapping && sourceMapping.rawHeader.toLowerCase() !== f.label.toLowerCase();
                        return (
                          <th key={f.key} className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 min-w-[140px]">
                            <div>{f.label}</div>
                            {wasRenamed && (
                              <div className="text-[9px] font-normal normal-case text-indigo-600 dark:text-indigo-400">
                                from "{sourceMapping.rawHeader}"
                              </div>
                            )}
                          </th>
                        );
                      })}
                      {customMappedColumns.length > 0 && (
                        <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 min-w-[180px]">
                          Extra Custom Fields ({customMappedColumns.length})
                        </th>
                      )}
                      <th className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 text-right w-12">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                    {paginatedPreviewRows.map((row) => (
                      <tr
                        key={row._rowIndex}
                        className={`${
                          selectedRowIndices.has(row._rowIndex)
                            ? 'bg-rose-100/50 dark:bg-rose-950/30'
                            : row._isValid
                            ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                            : 'bg-rose-50/30 dark:bg-rose-950/10'
                        }`}
                      >
                        <td className="px-2.5 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedRowIndices.has(row._rowIndex)}
                            onChange={() => handleToggleSelectRow(row._rowIndex)}
                            className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-[11px] font-mono text-slate-400">{row._rowIndex}</td>
                        <td className="px-2.5 py-1.5">
                          {row._isValid ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                              <FiCheckCircle className="w-3 h-3" /> Ready
                            </span>
                          ) : (
                            <span
                              title={Object.values(row._errors || {}).join(' | ')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                            >
                              <FiAlertTriangle className="w-3 h-3" /> Fix ({Object.keys(row._errors || {}).length})
                            </span>
                          )}
                        </td>

                        <td className="px-2.5 py-1.5">
                          {row._resolvedCluster ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold">
                                {row._resolvedCluster.cluster_name}
                                {row._resolvedCluster.cluster_code && row._resolvedCluster.cluster_code !== row._resolvedCluster.cluster_name
                                  ? ` (${row._resolvedCluster.cluster_code})`
                                  : ''}
                              </span>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {row._resolvedCluster.state_name}
                                {!row._resolvedCluster.matched_directly ? ' • from District' : ''}
                              </div>
                            </div>
                          ) : (row.state_name || row.state) ? (
                            <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                              {row.state_name || row.state} (No Cluster Match)
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400">—</span>
                          )}
                          {hasImportFilter && row._isValid && !rowMatchesImportFilter(row) && (
                            <div className="mt-0.5">
                              <span className="inline-block px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px] font-bold">
                                Excluded by filter
                              </span>
                            </div>
                          )}
                        </td>

                        {activeFieldList.map((f) => {
                          const errMsg = row._errors?.[f.key];
                          return (
                            <td key={f.key} className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row[f.key] ?? ''}
                                onChange={(e) => handleInlineCellEdit(row._rowIndex, f.key, e.target.value)}
                                placeholder={f.required ? 'Required' : '—'}
                                className={`w-full px-2 py-1 rounded-lg border text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-1 ${
                                  errMsg
                                    ? 'border-rose-400 ring-rose-300 focus:ring-rose-500'
                                    : 'border-slate-200 dark:border-slate-700 focus:ring-indigo-500'
                                }`}
                              />
                              {errMsg && (
                                <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 leading-tight">{errMsg}</p>
                              )}
                            </td>
                          );
                        })}

                        {customMappedColumns.length > 0 && (
                          <td className="px-2.5 py-1.5 text-[10px] text-slate-600 dark:text-slate-300">
                            {Object.entries(row._customFields || {})
                              .filter(([, v]) => String(v || '').trim() !== '')
                              .slice(0, 3)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(' • ') || '—'}
                          </td>
                        )}

                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemovePreviewRow(row._rowIndex)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove row"
                          >
                            <FiTrash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredPreviewRows.length > PREVIEW_PAGE_SIZE && (
                <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>
                    Showing {((safePreviewPage - 1) * PREVIEW_PAGE_SIZE) + 1}–{Math.min(safePreviewPage * PREVIEW_PAGE_SIZE, filteredPreviewRows.length)} of {filteredPreviewRows.length} rows
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePreviewPage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <span className="font-semibold">
                      Page {safePreviewPage} / {previewTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePreviewPage >= previewTotalPages}
                      onClick={() => setPreviewPage((p) => Math.min(previewTotalPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* UPLOAD RESULT & OPTION B DUPLICATE / CONFLICT BREAKDOWN */}
          {submitResult && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <FiCheckCircle className="w-4 h-4 shrink-0" />
                  {submitResult.message || 'Bulk upload completed successfully.'}
                </p>
              </div>

              {Array.isArray(submitResult.skippedDetails) && submitResult.skippedDetails.length > 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <FiAlertTriangle /> Option B Duplicate / Conflict Report — {submitResult.skippedDetails.length} record(s) skipped while valid leads uploaded cleanly:
                  </p>
                  <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] uppercase font-bold text-slate-500">
                        <tr>
                          <th className="px-2.5 py-1.5">Name</th>
                          <th className="px-2.5 py-1.5">Phone / Email</th>
                          <th className="px-2.5 py-1.5">Reason / Conflict</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {submitResult.skippedDetails.map((d, i) => (
                          <tr key={i}>
                            <td className="px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-100">{d.name || 'Lead'}</td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                              {[d.phone, d.email].filter(Boolean).join(' • ') || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-amber-700 dark:text-amber-300 font-semibold">{d.reason || d.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {previewRows.length === 0
              ? 'No file chosen yet. Download sample template above or drop your Excel / CSV file.'
              : hasImportFilter
              ? `Filtered Import: ${importableRows.length} of ${validRows.length} ready row(s) selected${errorRows.length > 0 ? ` • ${errorRows.length} need inline fix` : ''}`
              : errorRows.length > 0
              ? `${validRows.length} ready to import • ${errorRows.length} row(s) need inline fix (only ready rows will import)`
              : `All ${validRows.length} row(s) validated cleanly and ready for import`}
          </p>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              {submitResult ? 'Done / Close' : 'Cancel'}
            </button>

            <button
              type="button"
              disabled={submitting || importableRows.length === 0 || Boolean(submitResult?.success)}
              onClick={handleConfirmImport}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <FiUploadCloud className="w-4 h-4" />
              {submitting
                ? uploadProgress
                  ? `Importing (${uploadProgress.done}/${uploadProgress.total})...`
                  : 'Importing...'
                : submitResult?.success
                ? 'Import Done ✓'
                : `${submitLabel} (${importableRows.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
