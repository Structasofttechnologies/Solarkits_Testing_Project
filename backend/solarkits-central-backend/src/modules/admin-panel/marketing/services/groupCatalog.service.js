const mongoose = require('mongoose');
const { MarketingGroup } = require('../models');
const { WarehouseComboKit: IndiaComboKit, EpcAccount, EPCLead, WebsiteEpcLead } = require('../../models/india_solarshop_db');
const { WarehouseComboKit: CoreComboKit } = require('../../models/core_db');
const { EpcCompany } = require('../../models/india_core_db');
const { USER_DB } = require('../../config/databases');
const { buildGeoAndClusterResolver } = require('./segmentGeo.service');

const slugifyGroup = (name = '') =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const formatCapacityLabel = (cap) => {
  const num = Number(cap);
  if (!Number.isFinite(num) || num <= 0) return '';
  const cleanNum = Number.isInteger(num) ? String(num) : String(num);
  return `${cleanNum} kW Group`;
};

const parseCapacityKw = (text = '') => {
  const m = String(text || '').match(/(\d+(?:\.\d+)?)\s*(?:kw|k\.w\.)/i);
  return m ? Number(m[1]) : null;
};

let lastKitSyncAt = 0;
let kitSyncPromise = null;
const KIT_SYNC_TTL_MS = 60 * 1000;

/**
 * Sync kit-wise groups dynamically from live MongoDB Combo Kits (pc_comobo_kit / warehouse combo kits).
 * Zero static capacity hardcoding. Uses a 60s TTL to avoid redundant DB scans during bulk operations.
 */
async function ensureKitGroupsSynced({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastKitSyncAt < KIT_SYNC_TTL_MS) {
    return;
  }
  if (kitSyncPromise) {
    return kitSyncPromise;
  }
  kitSyncPromise = (async () => {
    try {
      const capacities = new Set();

      const [rawKits, rawDefs, coreKits, indiaKits] = await Promise.all([
        USER_DB?.db?.collection('pc_comobo_kit')?.find({ is_active: { $ne: false } }).project({ name: 1, capacity: 1 }).toArray().catch(() => []) || [],
        USER_DB?.db?.collection('pc_combo_kit_definitions')?.find({}).project({ name: 1, capacity: 1 }).toArray().catch(() => []) || [],
        CoreComboKit ? CoreComboKit.find({ is_active: { $ne: false } }).select('name capacity').lean().catch(() => []) : [],
        IndiaComboKit ? IndiaComboKit.find({ is_active: { $ne: false } }).select('name capacity').lean().catch(() => []) : []
      ]);

      for (const kit of [...rawKits, ...coreKits, ...indiaKits]) {
        const cap = Number(kit?.capacity) || parseCapacityKw(kit?.name);
        if (cap && Number.isFinite(cap) && cap > 0) capacities.add(cap);
      }
      for (const def of rawDefs) {
        const cap = Number(def?.capacity) || parseCapacityKw(def?.name);
        if (cap && Number.isFinite(cap) && cap > 0) capacities.add(cap);
      }

      for (const cap of capacities) {
        const name = formatCapacityLabel(cap);
        const slug = slugifyGroup(`${cap}_kw_group`);
        if (!name || !slug) continue;

        await MarketingGroup.updateOne(
          { slug },
          {
            $setOnInsert: {
              name,
              slug,
              group_type: 'kit',
              kit_capacity_kw: cap,
              scope: 'all',
              description: `Auto-synced from active ${cap} kW Solar Combo Kits`,
              is_active: true,
              deleted_at: null
            }
          },
          { upsert: true }
        ).catch(() => { });
      }
      lastKitSyncAt = Date.now();
    } catch (err) {
      console.warn('⚠️ [groupCatalog] ensureKitGroupsSynced warning:', err.message);
    } finally {
      kitSyncPromise = null;
    }
  })();
  return kitSyncPromise;
}

/**
 * List all active kit-wise + custom groups with dynamic sorting.
 */
async function listAllGroups({ scope = 'all' } = {}) {
  await ensureKitGroupsSynced();

  const query = { deleted_at: null, is_active: true };
  if (scope && scope !== 'all') {
    query.scope = { $in: ['all', scope] };
  }

  const groups = await MarketingGroup.find(query).lean();

  // Aggregate distinct state/cluster/district coverage per group across LeadMaster, WebsiteEpcLead, and EpcCompany
  const areaByGroupId = new Map();
  const areaByGroupName = new Map();
  const ensureBucket = (map, key) => {
    if (!map.has(key)) {
      map.set(key, { states: new Set(), clusters: new Set(), districts: new Set() });
    }
    return map.get(key);
  };

  try {
    let LeadMaster = null;
    try {
      ({ LeadMaster } = require('../../lead-marketing/models'));
    } catch (_) {
      LeadMaster = null;
    }

    const [geoResolver, lmRows, webRows, compRows] = await Promise.all([
      buildGeoAndClusterResolver().catch(() => null),
      LeadMaster
        ? LeadMaster.find({
            deleted_at: null,
            is_archived: { $ne: true },
            $or: [{ 'group_names.0': { $exists: true } }, { 'subgroup_names.0': { $exists: true } }, { 'group_ids.0': { $exists: true } }]
          })
            .select('group_ids group_names subgroup_names state_name cluster_name district_name')
            .lean()
            .catch(() => [])
        : [],
      WebsiteEpcLead
        ? WebsiteEpcLead.find({
            deleted_at: null,
            $or: [{ 'group_names.0': { $exists: true } }, { 'group_ids.0': { $exists: true } }]
          })
            .select('group_ids group_names state_name cluster_name district_name')
            .lean()
            .catch(() => [])
        : [],
      EpcCompany
        ? EpcCompany.find({
            deleted_at: null,
            $or: [{ 'group_names.0': { $exists: true } }, { 'group_ids.0': { $exists: true } }]
          })
            .select('group_ids group_names state_name cluster_name district_name')
            .lean()
            .catch(() => [])
        : []
    ]);

    const ignoreArea = new Set(['unspecified state', 'unassigned cluster', 'unspecified district', 'all', '']);
    const recordRow = (row) => {
      const rawSt = String(row.state_name || '').trim();
      const rawDist = String(row.district_name || '').trim();
      const rawClu = String(row.cluster_name || '').trim();

      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: rawSt, districtName: rawDist })
        : { state: rawSt, district: rawDist, cluster_name: rawClu };

      const st = String(resolved?.state || rawSt || '').trim();
      const dist = String(resolved?.district || rawDist || '').trim();
      const clu = String(rawClu || resolved?.cluster_name || '').trim();

      const addAreas = (bucket) => {
        if (st && !ignoreArea.has(st.toLowerCase())) bucket.states.add(st);
        if (clu && !ignoreArea.has(clu.toLowerCase())) bucket.clusters.add(clu);
        if (dist && !ignoreArea.has(dist.toLowerCase())) bucket.districts.add(dist);
      };

      (row.group_ids || []).forEach((gid) => {
        if (gid) addAreas(ensureBucket(areaByGroupId, String(gid)));
      });
      [...(row.group_names || []), ...(row.subgroup_names || [])].forEach((gn) => {
        const key = String(gn || '').trim().toLowerCase();
        if (key) addAreas(ensureBucket(areaByGroupName, key));
      });
    };

    [...lmRows, ...webRows, ...compRows].forEach(recordRow);
  } catch (areaErr) {
    console.warn('[GroupCatalog] area aggregation skipped:', areaErr?.message || areaErr);
  }

  const enrichedGroups = groups.map((g) => {
    const byIdBucket = g._id ? areaByGroupId.get(String(g._id)) : null;
    const byNameBucket = g.name ? areaByGroupName.get(String(g.name).trim().toLowerCase()) : null;
    const states = new Set([...(byIdBucket?.states || []), ...(byNameBucket?.states || [])]);
    const clusters = new Set([...(byIdBucket?.clusters || []), ...(byNameBucket?.clusters || [])]);
    const districts = new Set([...(byIdBucket?.districts || []), ...(byNameBucket?.districts || [])]);
    return {
      ...g,
      state_names: Array.from(states),
      cluster_names: Array.from(clusters),
      district_names: Array.from(districts)
    };
  });

  enrichedGroups.sort((a, b) => {
    if (a.group_type === 'kit' && b.group_type === 'kit') {
      return Number(a.kit_capacity_kw || 0) - Number(b.kit_capacity_kw || 0);
    }
    if (a.group_type === 'kit') return -1;
    if (b.group_type === 'kit') return 1;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  return enrichedGroups;
}

/**
 * Create (or reactivate/return existing) custom or kit-wise group cleanly.
 */
async function createOrGetGroup({ name, kit_capacity_kw = null, description = '', scope = 'all', created_by = null } = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Group name is required.');
  }

  const detectedCap = kit_capacity_kw !== null && kit_capacity_kw !== ''
    ? Number(kit_capacity_kw)
    : parseCapacityKw(cleanName);

  const canonicalSlug = detectedCap
    ? slugifyGroup(`${detectedCap}_kw_group`)
    : slugifyGroup(cleanName);

  if (!canonicalSlug) {
    throw new Error('Invalid group name.');
  }

  let doc = await MarketingGroup.findOne({
    $or: [
      { slug: canonicalSlug },
      { name: { $regex: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }
    ]
  });

  if (doc) {
    if (doc.deleted_at || !doc.is_active) {
      doc.deleted_at = null;
      doc.is_active = true;
      await doc.save();
    }
    return { group: doc.toObject(), created: false };
  }

  doc = await MarketingGroup.create({
    name: detectedCap && /^\d+(\.\d+)?\s*k\.?w\.?(\s+group)?$/i.test(cleanName)
      ? formatCapacityLabel(detectedCap)
      : cleanName,
    slug: canonicalSlug,
    group_type: detectedCap ? 'kit' : 'custom',
    kit_capacity_kw: detectedCap || null,
    scope: ['all', 'epc', 'lead'].includes(scope) ? scope : 'all',
    description: String(description || '').trim(),
    is_active: true,
    created_by: mongoose.Types.ObjectId.isValid(String(created_by || '')) ? created_by : null
  });

  return { group: doc.toObject(), created: true };
}

/**
 * Create a batch-scoped group assignment resolver that loads MarketingGroup once
 * and resolves thousands of rows in-memory with zero per-row DB queries.
 */
async function createGroupAssignmentResolver() {
  await ensureKitGroupsSynced();
  const allGroups = await MarketingGroup.find({ deleted_at: null, is_active: true }).lean();
  const byId = new Map(allGroups.map((g) => [String(g._id), g]));
  const bySlug = new Map(allGroups.map((g) => [g.slug, g]));
  const byLowerName = new Map(allGroups.map((g) => [String(g.name).trim().toLowerCase(), g]));
  const byKw = new Map(
    allGroups.filter((g) => Number(g.kit_capacity_kw) > 0).map((g) => [Number(g.kit_capacity_kw), g])
  );

  const registerInCache = (g) => {
    if (!g || !g._id) return;
    byId.set(String(g._id), g);
    if (g.slug) bySlug.set(g.slug, g);
    if (g.name) byLowerName.set(String(g.name).trim().toLowerCase(), g);
    if (Number(g.kit_capacity_kw) > 0) byKw.set(Number(g.kit_capacity_kw), g);
  };

  return async function resolve({
    defaultGroupIds = [],
    defaultGroupNames = [],
    rowGroupText = ''
  } = {}) {
    const selectedMap = new Map();
    const addGroupDoc = (g) => {
      if (g && g._id) selectedMap.set(String(g._id), g);
    };

    for (const id of Array.isArray(defaultGroupIds) ? defaultGroupIds : [defaultGroupIds].filter(Boolean)) {
      const g = byId.get(String(id));
      if (g) addGroupDoc(g);
    }

    for (const nm of Array.isArray(defaultGroupNames) ? defaultGroupNames : [defaultGroupNames].filter(Boolean)) {
      const clean = String(nm).trim();
      if (!clean) continue;
      const match = byLowerName.get(clean.toLowerCase()) || bySlug.get(slugifyGroup(clean));
      if (match) {
        addGroupDoc(match);
      } else {
        const cap = parseCapacityKw(clean);
        if (cap && byKw.has(cap)) addGroupDoc(byKw.get(cap));
        else {
          const res = await createOrGetGroup({ name: clean });
          if (res?.group) {
            registerInCache(res.group);
            addGroupDoc(res.group);
          }
        }
      }
    }

    if (rowGroupText && String(rowGroupText).trim()) {
      const tokens = String(rowGroupText)
        .split(/[,;|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const tok of tokens) {
        const cap = parseCapacityKw(tok);
        const match =
          (cap && byKw.get(cap)) ||
          byLowerName.get(tok.toLowerCase()) ||
          bySlug.get(slugifyGroup(tok));
        if (match) {
          addGroupDoc(match);
        } else {
          const res = await createOrGetGroup({ name: tok });
          if (res?.group) {
            registerInCache(res.group);
            addGroupDoc(res.group);
          }
        }
      }
    }

    const finalDocs = Array.from(selectedMap.values());
    const firstCap = finalDocs.find((g) => Number(g.kit_capacity_kw) > 0)?.kit_capacity_kw || null;

    return {
      group_ids: finalDocs.map((g) => g._id),
      group_names: finalDocs.map((g) => g.name),
      kit_capacity_kw: firstCap
    };
  };
}

/**
 * Resolve batch default groups + optional CSV row group text into canonical ObjectIds & names.
 */
async function resolveGroupAssignments(opts = {}) {
  const resolver = await createGroupAssignmentResolver();
  return resolver(opts);
}

module.exports = {
  ensureKitGroupsSynced,
  listAllGroups,
  createOrGetGroup,
  createGroupAssignmentResolver,
  resolveGroupAssignments,
  slugifyGroup,
  parseCapacityKw
};
