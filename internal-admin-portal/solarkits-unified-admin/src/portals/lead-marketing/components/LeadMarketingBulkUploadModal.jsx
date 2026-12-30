import React, { useEffect, useMemo, useState } from 'react';
import DynamicBulkUploadModal from '../../admin/components/bulk-upload/DynamicBulkUploadModal';
import {
  LEAD_MARKETING_FIELD_OPTIONS,
  LEAD_MARKETING_PRESETS,
} from '../../admin/components/bulk-upload/bulkUploadSchemas';
import { leadMarketingHttp, SEGMENT_LABELS } from '../services/leadMarketingApi';

const DEFAULT_SEGMENT_KEY = 'franchisee_leads';

export default function LeadMarketingBulkUploadModal({
  isOpen,
  onClose,
  meta: externalMeta = null,
  defaultSegmentKey = DEFAULT_SEGMENT_KEY,
  lockPrimarySegment = false,
  panelScope = 'lead_marketing',
  onImportSuccess,
}) {
  const isEpcMarketing = panelScope === 'epc_marketing';
  const [fetchedMeta, setFetchedMeta] = useState(null);
  const [segmentDraft, setSegmentDraft] = useState('');

  useEffect(() => {
    if (externalMeta?.primary_segments?.length > 0) return;
    leadMarketingHttp
      .get('/meta')
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          setFetchedMeta(res.data.data);
        }
      })
      .catch(() => {});
  }, [isOpen, externalMeta]);

  const activeMeta = useMemo(() => {
    if (externalMeta?.primary_segments?.length > 0) return externalMeta;
    return fetchedMeta || {
      primary_segments: [],
      subgroups: [],
      settings: { lead_sources: [], lead_statuses: [] },
      custom_fields: [],
      countries: [],
      bdes: [],
    };
  }, [externalMeta, fetchedMeta]);

  const fieldOptions = useMemo(() => {
    const existingKeys = new Set(LEAD_MARKETING_FIELD_OPTIONS.map((f) => f.key));
    const customSettingFields = (activeMeta.custom_fields || [])
      .filter((cf) => cf?.field_key && !existingKeys.has(cf.field_key))
      .map((cf) => ({
        key: cf.field_key,
        label: cf.label || cf.field_key,
        description: 'Custom Lead Marketing field (from Settings)',
        required: Boolean(cf.is_required),
        category: 'Custom Setting',
        isCustomField: true,
        aliases: [cf.field_key, cf.label].filter(Boolean),
      }));
    return [...LEAD_MARKETING_FIELD_OPTIONS, ...customSettingFields];
  }, [activeMeta.custom_fields]);

  const presets = useMemo(() => {
    const allKeys = fieldOptions.map((f) => f.key);
    return LEAD_MARKETING_PRESETS.map((p) => (p.id === 'all' ? { ...p, keys: allKeys } : p));
  }, [fieldOptions]);

  const leadSourcesOptions = useMemo(() => {
    const list = activeMeta.settings?.lead_sources || [];
    if (list.length === 0) {
      return [{ value: 'upload', label: 'Excel / CSV Upload' }];
    }
    return list
      .filter((ls) => ls.is_active !== false)
      .map((ls) => ({ value: ls.key, label: ls.label }));
  }, [activeMeta.settings?.lead_sources]);

  const validInitialSegment = useMemo(() => {
    const validKeys = ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'];
    return validKeys.includes(defaultSegmentKey) ? defaultSegmentKey : DEFAULT_SEGMENT_KEY;
  }, [defaultSegmentKey]);

  const initialBatchDefaults = useMemo(
    () => ({
      primary_segment_key: validInitialSegment,
      subgroup_ids: [],
      default_country: 'India',
      default_lead_source: 'upload',
      default_lead_status: 'New',
      default_bde_id: '',
      default_bde_name: '',
      duplicate_rule: 'skip',
    }),
    [validInitialSegment]
  );

  const handleBulkSubmit = async (validRows, context) => {
    const defaults = context?.batchDefaults || {};
    const targetSegment = defaults.primary_segment_key || validInitialSegment;
    const subgroupIds = Array.isArray(defaults.subgroup_ids) ? defaults.subgroup_ids : [];
    const duplicateRule = defaults.duplicate_rule || 'skip';
    const defaultSource = defaults.default_lead_source || 'upload';
    const defaultCountry = defaults.default_country || 'India';
    const defaultStatus = defaults.default_lead_status || 'New';

    const columnMappingObj = {};
    (context?.headerMappings || []).forEach((m) => {
      if (!m || m.skip) return;
      columnMappingObj[m.rawHeader] = m.isCustom ? '__custom__' : m.targetKey;
    });

    const rowsPayload = validRows.map((row) => {
      const rowBde = String(row.assigned_bde || '').trim();
      const resolvedBde =
        defaults.default_bde_id && (!rowBde || rowBde === String(defaults.default_bde_name || '').trim())
          ? defaults.default_bde_id
          : rowBde || defaults.default_bde_id || '';

      return {
        company_name: row.company_name || '',
        contact_person: row.contact_person || '',
        email: row.email || '',
        country_code: row.country_code || '+91',
        mobile_number: row.mobile_number || '',
        country_name: row.country_name || defaultCountry,
        state_name: (defaults.override_geo && defaults.default_state) ? defaults.default_state : (row.state_name || defaults.default_state || ''),
        district_name: (defaults.override_geo && defaults.default_district) ? defaults.default_district : (row.district_name || defaults.default_district || ''),
        cluster_id: (defaults.override_geo && defaults.default_cluster_id)
          ? defaults.default_cluster_id
          : (row.cluster_id || (!row.cluster_name && defaults.default_cluster_id ? defaults.default_cluster_id : null)),
        cluster_name: (defaults.override_geo && defaults.default_cluster) ? defaults.default_cluster : (row.cluster_name || defaults.default_cluster || ''),
        cluster_code: (defaults.override_geo && defaults.default_cluster_code)
          ? defaults.default_cluster_code
          : (row.cluster_code || (!row.cluster_name && defaults.default_cluster_code ? defaults.default_cluster_code : '')),
        pincode: row.pincode || '',
        address_line: row.address_line || '',
        gst_number: row.gst_number || '',
        assigned_bde: resolvedBde,
        lead_source: row.lead_source || defaultSource,
        lead_status: row.lead_status || defaultStatus,
        remarks: row.remarks || defaults.default_remarks || '',
        group: row.group || '',
        custom_fields: row._customFields || {},
      };
    });

    const rawDefaultGroups = Array.isArray(defaults.default_group_names)
      ? defaults.default_group_names.map((g) => String(g || '').trim()).filter(Boolean)
      : [];
    const hasRowGroup = rowsPayload.some((r) => String(r.group || '').trim());
    const fileFallbackSegment = String(context?.fileName || '')
      .replace(/\.(csv|xlsx|xls)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    const finalDefaultGroupNames = isEpcMarketing
      ? []
      : rawDefaultGroups.length > 0
        ? rawDefaultGroups
        : !hasRowGroup && fileFallbackSegment
        ? [fileFallbackSegment]
        : [];

    const effectiveLeadSource = isEpcMarketing
      ? (!defaultSource || defaultSource === 'upload' ? 'epc_upload' : defaultSource)
      : defaultSource;

    const res = await leadMarketingHttp.post('/imports/execute', {
      rows: rowsPayload,
      file_name: context?.fileName || 'bulk_upload.xlsx',
      sheet_names: ['Sheet1'],
      primary_segment_key: isEpcMarketing ? 'epc_signup_leads' : targetSegment,
      subgroup_ids: isEpcMarketing ? [] : subgroupIds,
      default_group_ids: isEpcMarketing ? [] : (defaults.default_group_ids || []),
      default_group_names: finalDefaultGroupNames,
      lead_source: effectiveLeadSource,
      upload_scope: isEpcMarketing ? 'epc_marketing' : 'lead_marketing',
      duplicate_rule: duplicateRule,
      column_mapping: columnMappingObj,
      default_country: defaultCountry,
      default_state: defaults.default_state || '',
      default_district: defaults.default_district || '',
      default_cluster: defaults.default_cluster || '',
      default_cluster_id: defaults.default_cluster_id || '',
      default_cluster_code: defaults.default_cluster_code || '',
      override_geo: Boolean(defaults.override_geo),
      default_bde_id: defaults.default_bde_id || '',
      default_status: defaultStatus,
      default_remarks: defaults.default_remarks || '',
      required_fields: context?.requiredFields || [],
    });

    if (res.data?.success && typeof onImportSuccess === 'function') {
      await onImportSuccess(res.data);
    }

    const hist = res.data?.data;
    const fallbackMsg = hist
      ? `Batch ${hist.batch_id}: Imported ${hist.inserted_count} new, ${hist.updated_count} updated, ${hist.duplicates_skipped} skipped.`
      : `Imported ${rowsPayload.length} lead(s).`;

    return {
      success: Boolean(res.data?.success),
      message: res.data?.message || fallbackMsg,
      skippedDetails: res.data?.skipped_details || [],
    };
  };

  return (
    <DynamicBulkUploadModal
      isOpen={isOpen}
      onClose={onClose}
      title={isEpcMarketing ? 'Bulk Upload Registered EPCs (Dynamic Field Engine)' : 'Bulk Upload Leads (Dynamic Field Engine)'}
      subtitle={
        isEpcMarketing
          ? 'Upload state-wise Registered EPCs — duplicates within the same state are skipped; same EPC in different states is auto-grouped under Multi-State EPCs.'
          : 'Choose fields dynamically, auto-fetch & rename Excel/CSV columns to DB fields, resolve State/District/Cluster & BDE, and fix rows inline'
      }
      badgeText={isEpcMarketing ? 'State-Wise Unique EPC • Multi-State Auto-Group' : '1 DB Record per Lead • Auto-Merged Across Groups'}
      fieldOptions={fieldOptions}
      presets={presets}
      defaultSelectedKeys={[
        'company_name',
        'contact_person',
        'mobile_number',
        'email',
        'state_name',
        'district_name',
        'cluster_name',
      ]}
      enableDefaultFields={{
        state: true,
        district: true,
        cluster: true,
        epcType: false,
        leadSource: !isEpcMarketing,
        remarks: true,
        groups: false,
      }}
      allowCustomColumns={true}
      customColumnsDefaultOn={true}
      sampleFileName={isEpcMarketing ? 'registered_epc_statewise_template.csv' : 'central_lead_database_template.csv'}
      submitLabel={isEpcMarketing ? 'Import EPCs' : 'Import Leads'}
      initialBatchDefaults={initialBatchDefaults}
      leadSourcesOptions={leadSourcesOptions}
      allowGeoOverride={true}
      fallbackStates={activeMeta.states || []}
      fallbackDistricts={activeMeta.districts || []}
      fallbackClusters={activeMeta.clusters || []}
      onSubmitImport={handleBulkSubmit}
      renderExtraBatchDefaults={({ batchDefaults, handleBatchDefaultChange }) => {
        const selectedSegment = lockPrimarySegment
          ? validInitialSegment
          : (batchDefaults.primary_segment_key || validInitialSegment);
        const allPrimarySegments = activeMeta.primary_segments?.length
          ? activeMeta.primary_segments
          : Object.entries(SEGMENT_LABELS).map(([key, name]) => ({ key, name }));
        const primarySegments = lockPrimarySegment
          ? allPrimarySegments.filter((seg) => seg.key === validInitialSegment)
          : allPrimarySegments;
        const leadStatuses = activeMeta.settings?.lead_statuses || [{ name: 'New' }];
        const bdes = activeMeta.bdes || [];

        return (
          <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 p-3 space-y-3">
            {isEpcMarketing ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Default Assigned BDE
                  </label>
                  <select
                    value={batchDefaults.default_bde_id || ''}
                    onChange={(e) => {
                      const bdeId = e.target.value;
                      const matchedBde = bdes.find((b) => String(b._id) === bdeId);
                      handleBatchDefaultChange({
                        default_bde_id: bdeId,
                        default_bde_name: matchedBde?.full_name || '',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                  >
                    <option value="">-- From file / Unassigned --</option>
                    {bdes.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.full_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Default EPC Status
                  </label>
                  <select
                    value={batchDefaults.default_lead_status || 'New'}
                    onChange={(e) => handleBatchDefaultChange({ default_lead_status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                  >
                    {leadStatuses.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
            <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Primary Segment (Mandatory) *
                </label>
                <select
                  value={selectedSegment}
                  disabled={lockPrimarySegment}
                  onChange={(e) =>
                    handleBatchDefaultChange({
                      primary_segment_key: e.target.value,
                      subgroup_ids: [],
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white disabled:opacity-90 disabled:cursor-not-allowed"
                >
                  {primarySegments.map((seg) => (
                    <option key={seg.key} value={seg.key}>
                      {seg.name}
                    </option>
                  ))}
                </select>
                {selectedSegment === 'custom_segment' && (
                  <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 mt-1">
                    Group Name automatically Secondary Group ban jaayega &amp; sidebar ke <strong>Segment Groups</strong> tab me dikhega.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Default Assigned BDE
                </label>
                <select
                  value={batchDefaults.default_bde_id || ''}
                  onChange={(e) => {
                    const bdeId = e.target.value;
                    const matchedBde = bdes.find((b) => String(b._id) === bdeId);
                    handleBatchDefaultChange({
                      default_bde_id: bdeId,
                      default_bde_name: matchedBde?.full_name || '',
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                >
                  <option value="">-- From file / Unassigned --</option>
                  {bdes.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Default Lead Status
                </label>
                <select
                  value={batchDefaults.default_lead_status || 'New'}
                  onChange={(e) => handleBatchDefaultChange({ default_lead_status: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                >
                  {leadStatuses.map((st) => (
                    <option key={st.name} value={st.name}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                Secondary Segment (Create / Select Group for this Tab)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={segmentDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSegmentDraft(val);
                    const trimmed = val.trim();
                    const existing = (batchDefaults.default_group_names || []).filter(
                      (n) => n !== segmentDraft.trim()
                    );
                    handleBatchDefaultChange({
                      default_group_names: trimmed ? [...existing, trimmed] : existing,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = segmentDraft.trim();
                      if (!clean) return;
                      const current = Array.isArray(batchDefaults.default_group_names)
                        ? batchDefaults.default_group_names
                        : [];
                      const exists = current.some(
                        (n) => String(n).trim().toLowerCase() === clean.toLowerCase()
                      );
                      handleBatchDefaultChange({
                        default_group_names: exists ? current : [...current, clean],
                      });
                      setSegmentDraft('');
                    }
                  }}
                  placeholder="Type new segment name (e.g. Gujarat Solar Expo Batch 1)"
                  className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = segmentDraft.trim();
                    if (!clean) return;
                    const current = Array.isArray(batchDefaults.default_group_names)
                      ? batchDefaults.default_group_names
                      : [];
                    const exists = current.some(
                      (n) => String(n).trim().toLowerCase() === clean.toLowerCase()
                    );
                    handleBatchDefaultChange({
                      default_group_names: exists ? current : [...current, clean],
                    });
                    setSegmentDraft('');
                  }}
                  className="px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  + Add Segment
                </button>
              </div>
              {(() => {
                const selectedNames = Array.isArray(batchDefaults.default_group_names)
                  ? batchDefaults.default_group_names
                  : [];
                const catalogNames = (activeMeta.groups || [])
                  .filter((g) => g?.group_type !== 'kit')
                  .map((g) => String(g?.name || g || '').trim())
                  .filter(Boolean);
                const chipMap = new Map();
                [...selectedNames, ...catalogNames].forEach((n) => {
                  const clean = String(n || '').trim();
                  if (clean && !chipMap.has(clean.toLowerCase())) {
                    chipMap.set(clean.toLowerCase(), clean);
                  }
                });
                const allChips = Array.from(chipMap.values());
                if (allChips.length === 0) return null;
                return (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {allChips.map((gName) => {
                      const isSelected = selectedNames.some(
                        (n) => String(n).trim().toLowerCase() === gName.toLowerCase()
                      );
                      return (
                        <button
                          key={gName}
                          type="button"
                          onClick={() => {
                            const next = isSelected
                              ? selectedNames.filter(
                                  (n) => String(n).trim().toLowerCase() !== gName.toLowerCase()
                                )
                              : [...selectedNames, gName];
                            handleBatchDefaultChange({ default_group_names: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          {gName}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
            </>
            )}
          </div>
        );
      }}
    />
  );
}
