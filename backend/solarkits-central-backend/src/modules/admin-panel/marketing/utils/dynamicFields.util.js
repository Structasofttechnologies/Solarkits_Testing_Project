/**
 * Shared helpers for OPTIONAL dynamic group title & bulk-uploaded column
 * personalization across Email & WhatsApp templates and campaigns.
 *
 * When `dynamic_data_config.enabled` is false (default), zero dynamic blocks
 * or title overrides are injected — messages behave identically to legacy mode.
 */

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeHtml = (val = '') =>
  String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const slugifyFieldKey = (raw, idx = 0) => {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || `field_${idx + 1}`;
};

const humanizeFieldKey = (key = '') =>
  String(key || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const isNonEmptyVal = (v) => v !== undefined && v !== null && String(v).trim() !== '';

/**
 * Drop blank/null/undefined keys from custom_fields before embedding into
 * MarketingCampaign.recipients so 4,000–5,000 lead campaigns stay safely under
 * MongoDB's 16MB BSON document limit.
 */
const compactCustomFields = (rawObj) => {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(rawObj)) {
    if (!isNonEmptyVal(v)) continue;
    if (typeof v === 'object' && !(v instanceof Date)) continue;
    out[k] = v instanceof Date ? v.toISOString().slice(0, 10) : (typeof v === 'string' ? v.trim() : v);
  }
  return out;
};

/**
 * Normalize a recipient custom_fields / dynamic_fields object so both original
 * keys and slugified lowercase aliases are resolvable.
 */
const normalizeCustomFields = (rawObj) => {
  const out = {};
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return out;
  for (const [k, v] of Object.entries(rawObj)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'object' && !(v instanceof Date)) continue;
    const strVal = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
    out[k] = strVal;
    const slug = slugifyFieldKey(k);
    if (slug && !(slug in out)) out[slug] = strVal;
  }
  return out;
};

/**
 * Build merged personalization variable map without letting generic defaults
 * overwrite non-empty uploaded custom fields.
 */
const buildMergedVars = ({ customFields = {}, baseVars = {}, dynamicConfig = null } = {}) => {
  const normCustom = normalizeCustomFields(customFields);
  const merged = { ...normCustom };

  for (const [k, v] of Object.entries(baseVars || {})) {
    const existing = merged[k];
    if (isNonEmptyVal(v)) {
      if (!isNonEmptyVal(existing) || ['tracking_url', 'destination_url', 'unsubscribe_url', 'checkout_link', 'kyc_verification_link', 'bde_name', 'bde_phone', 'bde_email'].includes(k)) {
        merged[k] = v;
      }
    } else if (!(k in merged)) {
      merged[k] = '';
    }
  }

  // Ensure group_name / group_title aliases always resolve cleanly
  const resolvedGroupName = normCustom.group_name || normCustom.segment_name || baseVars.group_name || '';
  if (resolvedGroupName && !isNonEmptyVal(merged.group_name)) {
    merged.group_name = resolvedGroupName;
  }
  const titleOverride = dynamicConfig?.enabled && dynamicConfig?.title_override
    ? String(dynamicConfig.title_override).trim()
    : '';
  merged.group_title = titleOverride || merged.group_title || merged.group_name || '';
  if (!isNonEmptyVal(merged.segment_name) && isNonEmptyVal(merged.group_name)) {
    merged.segment_name = merged.group_name;
  }

  // Apply explicit per-column fallbacks from dynamic_data_config when enabled
  if (dynamicConfig?.enabled && Array.isArray(dynamicConfig.columns)) {
    for (const col of dynamicConfig.columns) {
      if (!col || !col.key) continue;
      if (!isNonEmptyVal(merged[col.key]) && isNonEmptyVal(col.fallback)) {
        merged[col.key] = String(col.fallback).trim();
      }
    }
  }

  return merged;
};

/**
 * Interpolate `{{key}}` and `{{key | fallback}}` safely with regex-escaped keys,
 * optional HTML escaping (for HTML email bodies), fallback lookup, and optional
 * cleanup of unresolved placeholders so customers never see raw `{{field}}`.
 */
const interpolateWithFallbacks = (
  text,
  variables = {},
  { htmlEscape = false, fallbacks = {}, cleanUnresolved = true } = {}
) => {
  if (!text) return '';
  let result = String(text);

  // Build case-insensitive lookup of variables + slug keys
  const lookup = new Map();
  for (const [k, v] of Object.entries(variables || {})) {
    const lk = String(k).trim().toLowerCase();
    lookup.set(lk, v);
    const slug = slugifyFieldKey(k);
    if (slug && !lookup.has(slug)) lookup.set(slug, v);
  }
  const fbLookup = new Map();
  for (const [k, v] of Object.entries(fallbacks || {})) {
    fbLookup.set(String(k).trim().toLowerCase(), v);
  }

  result = result.replace(/\{\{\s*([^{}|]+?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g, (match, rawKey, inlineFallback) => {
    const keyTrim = String(rawKey || '').trim();
    const keyLower = keyTrim.toLowerCase();
    const keySlug = slugifyFieldKey(keyTrim);

    // Keep numeric Meta tokens untouched if someone asks not to strip unresolved
    if (/^\d+$/.test(keyTrim) && !lookup.has(keyLower)) {
      return cleanUnresolved ? '' : match;
    }

    let val = lookup.has(keyLower) ? lookup.get(keyLower) : (lookup.has(keySlug) ? lookup.get(keySlug) : undefined);
    if (!isNonEmptyVal(val)) {
      if (isNonEmptyVal(inlineFallback)) val = inlineFallback;
      else if (fbLookup.has(keyLower) && isNonEmptyVal(fbLookup.get(keyLower))) val = fbLookup.get(keyLower);
      else if (fbLookup.has(keySlug) && isNonEmptyVal(fbLookup.get(keySlug))) val = fbLookup.get(keySlug);
      else if (cleanUnresolved) val = '';
      else return match;
    }

    const strVal = String(val);
    const isUrlToken = /(_url|_link|url|link)$/i.test(keyTrim) && /^https?:\/\//i.test(strVal.trim());
    return htmlEscape && !isUrlToken ? escapeHtml(strVal) : strVal;
  });

  return result;
};

/**
 * Render an optional mobile-friendly HTML title/data card for Email campaigns.
 * Returns '' when disabled or when neither title nor selected columns exist.
 */
const renderEmailDynamicBlock = (dynamicConfig, vars = {}) => {
  if (!dynamicConfig || !dynamicConfig.enabled || dynamicConfig.include_in_email === false) {
    return '';
  }

  const showTitle = Boolean(dynamicConfig.use_group_name_as_title);
  const rawTitle = showTitle
    ? String(dynamicConfig.title_override || vars.group_title || vars.group_name || '').trim()
    : '';
  const titleText = rawTitle ? escapeHtml(interpolateWithFallbacks(rawTitle, vars, { htmlEscape: false })) : '';

  const selectedCols = (Array.isArray(dynamicConfig.columns) ? dynamicConfig.columns : [])
    .filter((c) => c && c.key && c.selected !== false)
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  const rows = [];
  for (const col of selectedCols) {
    const rawVal = isNonEmptyVal(vars[col.key])
      ? vars[col.key]
      : (isNonEmptyVal(vars[slugifyFieldKey(col.key)]) ? vars[slugifyFieldKey(col.key)] : col.fallback);
    if (!isNonEmptyVal(rawVal)) continue;
    const label = String(col.label || humanizeFieldKey(col.key)).trim();
    rows.push({
      label: escapeHtml(label),
      value: escapeHtml(String(rawVal).trim())
    });
  }

  if (!titleText && rows.length === 0) return '';

  const rowsHtml = rows.length > 0
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;margin-top:${titleText ? '10px' : '0'};">
        ${rows.map((r, i) => `
          <tr>
            <td style="padding:8px 12px;font-size:12px;font-weight:700;color:#475569;border-top:${i === 0 ? '1px solid #e2e8f0' : '1px solid #f1f5f9'};width:42%;vertical-align:top;">${r.label}</td>
            <td style="padding:8px 12px;font-size:13px;font-weight:600;color:#0f172a;border-top:${i === 0 ? '1px solid #e2e8f0' : '1px solid #f1f5f9'};vertical-align:top;">${r.value}</td>
          </tr>`).join('')}
      </table>`
    : '';

  return `<div style="margin:18px 0;border:1px solid #dbeafe;border-radius:12px;background:#f8fafc;overflow:hidden;font-family:Arial,sans-serif;">
    ${titleText ? `<div style="padding:10px 14px;background:#eff6ff;border-bottom:1px solid #dbeafe;font-size:14px;font-weight:800;color:#1e3a8a;">${titleText}</div>` : ''}
    ${rowsHtml}
  </div>`;
};

/**
 * Inject optional Email dynamic data block ONLY when:
 * 1. The template explicitly contains `{{dynamic_data_table}}`, OR
 * 2. `dynamicConfig.include_table_card === true` (default false — inline `{{variable}}`
 *    interpolation inside the email body description is the primary mode).
 */
const injectEmailDynamicBlock = (html, dynamicConfig, vars = {}) => {
  const src = String(html || '');
  const hasPlaceholder = /\{\{\s*dynamic_data_table\s*\}\}/i.test(src);
  const wantsAutoTable = Boolean(dynamicConfig?.include_table_card);

  if (!hasPlaceholder && !wantsAutoTable) {
    return src;
  }

  const blockHtml = renderEmailDynamicBlock(dynamicConfig, vars);
  if (!blockHtml) {
    return src.replace(/\{\{\s*dynamic_data_table\s*\}\}/gi, '');
  }
  if (hasPlaceholder) {
    return src.replace(/\{\{\s*dynamic_data_table\s*\}\}/gi, () => blockHtml);
  }
  const unsubIdx = src.search(/<hr\b|<p[^>]*>[\s\S]{0,120}unsubscribe/i);
  if (unsubIdx > -1) {
    return `${src.slice(0, unsubIdx)}${blockHtml}${src.slice(unsubIdx)}`;
  }
  const closeBodyIdx = src.search(/<\/body>/i);
  if (closeBodyIdx > -1) {
    return `${src.slice(0, closeBodyIdx)}${blockHtml}${src.slice(closeBodyIdx)}`;
  }
  return `${src}${blockHtml}`;
};

/**
 * Render optional dynamic title + selected column lines for WhatsApp session text messages.
 */
const renderWhatsAppDynamicLines = (dynamicConfig, vars = {}) => {
  if (!dynamicConfig || !dynamicConfig.enabled || !dynamicConfig.include_in_whatsapp) {
    return '';
  }

  const lines = [];
  if (dynamicConfig.use_group_name_as_title) {
    const rawTitle = String(dynamicConfig.title_override || vars.group_title || vars.group_name || '').trim();
    const title = rawTitle ? interpolateWithFallbacks(rawTitle, vars) : '';
    if (title) lines.push(`*${title}*`);
  }

  const selectedCols = (Array.isArray(dynamicConfig.columns) ? dynamicConfig.columns : [])
    .filter((c) => c && c.key && c.selected !== false)
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  for (const col of selectedCols) {
    const rawVal = isNonEmptyVal(vars[col.key])
      ? vars[col.key]
      : (isNonEmptyVal(vars[slugifyFieldKey(col.key)]) ? vars[slugifyFieldKey(col.key)] : col.fallback);
    if (!isNonEmptyVal(rawVal)) continue;
    const label = String(col.label || humanizeFieldKey(col.key)).trim();
    lines.push(`• *${label}:* ${String(rawVal).trim()}`);
  }

  return lines.join('\n');
};

/**
 * Merge newly uploaded CSV/Excel column stats into a MarketingGroup / MarketingSegment
 * `field_definitions` array without dropping previously known fields.
 */
const mergeFieldDefinitionsWithStats = (existingDefs = [], incomingDefs = [], sampleRows = []) => {
  const map = new Map();
  for (const d of Array.isArray(existingDefs) ? existingDefs : []) {
    if (!d || !d.key) continue;
    const slug = slugifyFieldKey(d.key);
    map.set(slug, {
      key: slug,
      label: String(d.label || humanizeFieldKey(slug)).trim(),
      role: d.role || 'custom',
      sample_value: d.sample_value || '',
      fill_rate: Number(d.fill_rate ?? 0)
    });
  }

  for (const d of Array.isArray(incomingDefs) ? incomingDefs : []) {
    if (!d || (!d.key && !d.label)) continue;
    const slug = slugifyFieldKey(d.key || d.label);
    const prev = map.get(slug);
    map.set(slug, {
      key: slug,
      label: String(d.label || prev?.label || humanizeFieldKey(slug)).trim(),
      role: d.role || prev?.role || 'custom',
      sample_value: prev?.sample_value || String(d.sample_value || '').trim(),
      fill_rate: prev?.fill_rate ?? Number(d.fill_rate ?? 0)
    });
  }

  if (Array.isArray(sampleRows) && sampleRows.length > 0) {
    for (const [slug, entry] of map.entries()) {
      let filled = 0;
      let sample = entry.sample_value || '';
      for (const row of sampleRows) {
        const val = row?.[slug];
        if (isNonEmptyVal(val)) {
          filled += 1;
          if (!sample) sample = String(val).trim().slice(0, 120);
        }
      }
      if (filled > 0) {
        entry.sample_value = sample;
        entry.fill_rate = Math.round((filled / sampleRows.length) * 100);
      }
    }
  }

  return Array.from(map.values());
};

/**
 * Sync uploaded LeadMaster CSV/Excel column definitions onto MarketingGroup docs.
 */
const syncGroupFieldDefinitions = async (MarketingGroupModel, { groupIds = [], groupNames = [], rows = [], fileName = '' } = {}) => {
  if (!MarketingGroupModel || !Array.isArray(rows) || rows.length === 0) return;
  try {
    const validIds = groupIds.filter(Boolean);
    const cleanNames = groupNames.map((n) => String(n || '').trim()).filter(Boolean);
    if (validIds.length === 0 && cleanNames.length === 0) return;

    const flatRows = rows.map((r) => normalizeCustomFields(r?.custom_fields || r?.dynamic_fields || r || {}));
    const discoveredKeys = new Map();
    for (const fr of flatRows) {
      for (const [k, v] of Object.entries(fr)) {
        const slug = slugifyFieldKey(k);
        if (!discoveredKeys.has(slug)) {
          discoveredKeys.set(slug, { key: slug, label: humanizeFieldKey(k), role: 'custom', sample_value: isNonEmptyVal(v) ? String(v).slice(0, 120) : '' });
        }
      }
    }
    if (discoveredKeys.size === 0) return;

    const conds = [];
    if (validIds.length > 0) conds.push({ _id: { $in: validIds } });
    if (cleanNames.length > 0) conds.push({ name: { $in: cleanNames } });
    const groups = await MarketingGroupModel.find({ $or: conds }).lean();

    for (const grp of groups) {
      const mergedDefs = mergeFieldDefinitionsWithStats(
        grp.field_definitions || [],
        Array.from(discoveredKeys.values()),
        flatRows
      );
      await MarketingGroupModel.updateOne(
        { _id: grp._id },
        {
          $set: {
            field_definitions: mergedDefs,
            last_uploaded_at: new Date(),
            ...(fileName ? { source_file_name: String(fileName).trim() } : {}),
            ...(!grp.display_title ? { display_title: grp.name } : {})
          }
        }
      ).catch(() => {});
    }
  } catch (err) {
    console.warn('[DynamicFields] syncGroupFieldDefinitions warning:', err?.message || err);
  }
};

module.exports = {
  escapeRegex,
  escapeHtml,
  slugifyFieldKey,
  humanizeFieldKey,
  isNonEmptyVal,
  compactCustomFields,
  normalizeCustomFields,
  buildMergedVars,
  interpolateWithFallbacks,
  renderEmailDynamicBlock,
  injectEmailDynamicBlock,
  renderWhatsAppDynamicLines,
  mergeFieldDefinitionsWithStats,
  syncGroupFieldDefinitions
};
