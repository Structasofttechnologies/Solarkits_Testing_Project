const mongoose = require('mongoose');
const NodeCache = require('node-cache');
const audienceSnapshotCache = new NodeCache({ stdTTL: 900, checkperiod: 120, useClones: false, maxKeys: 50 });
const SNAPSHOT_TTL_MS = 300_000; // 5-minute stale-while-revalidate window
const BASE_SNAPSHOT_TTL_MS = 120_000; // 2-minute filter-independent base snapshot TTL
let epcCompaniesSnapshotInFlight = null;
let geoStatesSnapshotInFlight = null;
let geoAreaClassificationInFlight = null;
let unsubsSnapshotInFlight = null;
let orderAggSnapshotInFlight = null;
let websiteLeadsSnapshotInFlight = null;
let convertedLeadMasterSnapshotInFlight = null;
const epcCandidatesSnapshotInFlight = new Map();
const prefsConsentsSnapshotInFlight = new Map();

const logQueryWarn = (queryName, fallback = []) => (err) => {
  console.warn(`[AudienceService] ${queryName} failed:`, err?.message || err);
  return fallback;
};

const fetchByEpcIdsInChunks = async (Model, baseFilter, epcIds, selectFields, queryName, chunkSize = 2000) => {
  if (!Model || !Array.isArray(epcIds) || epcIds.length === 0) return [];
  const chunks = [];
  for (let i = 0; i < epcIds.length; i += chunkSize) {
    chunks.push(epcIds.slice(i, i + chunkSize));
  }
  const batches = await Promise.all(
    chunks.map((ids) =>
      Model.find({ ...baseFilter, epc_id: { $in: ids } })
        .select(selectFields)
        .lean()
        .catch(logQueryWarn(queryName, []))
    )
  );
  return batches.flat();
};

const { EpcAccount, WebsiteEpcLead, EpcOrder, FranchiseeCluster, EpcType } = require('../../models/india_solarshop_db');
const { EpcCompany } = require('../../models/india_core_db');
const { LeadMaster } = require('../../lead-marketing/models');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const EpcPreference = require('../../../solarshop-india/models/india_solarshop_db/epc_preferences.schema');
const EpcMarketingConsent = require('../../../solarshop-india/models/india_solarshop_db/epc_marketing_consents.schema');
const CompanyWarehouse = require('../../models/company_warehouse_db/company_warehouses.schema');
const WarehouseClusterMapping = require('../../models/core_db/warehouse_cluster_mapping.schema');
const {
  MarketingUnsubscribe,
  MarketingSegmentContact,
  MarketingAudienceSegment
} = require('../models');

const EPC_COMPANY_SELECT = 'name contact_person mobile_number email state_name working_states district_id district_name cluster_id cluster_name cluster_code gst_number epc_type epc_type_code epc_type_id source group_ids group_names kit_capacity_kw';

const refreshGeoStatesSnapshot = () => {
  if (geoStatesSnapshotInFlight) return geoStatesSnapshotInFlight;
  geoStatesSnapshotInFlight = (GeoLevel1
    ? GeoLevel1.find({ deleted_at: null }).select('_id name').lean()
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('geo_states_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .catch((err) => {
      console.warn('[AudienceService] refreshGeoStatesSnapshot failed:', err?.message || err);
      return audienceSnapshotCache.get('geo_states_all')?.docs || [];
    })
    .finally(() => {
      geoStatesSnapshotInFlight = null;
    });
  return geoStatesSnapshotInFlight;
};

const getCachedGeoStates = async () => {
  const cached = audienceSnapshotCache.get('geo_states_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > SNAPSHOT_TTL_MS) {
      refreshGeoStatesSnapshot();
    }
    return cached.docs;
  }
  return refreshGeoStatesSnapshot();
};

const refreshEpcCompaniesSnapshot = () => {
  if (epcCompaniesSnapshotInFlight) return epcCompaniesSnapshotInFlight;
  epcCompaniesSnapshotInFlight = (EpcCompany
    ? EpcCompany.find({ deleted_at: null }).select(EPC_COMPANY_SELECT).lean()
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('epc_companies_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .catch((err) => {
      console.warn('[AudienceService] refreshEpcCompaniesSnapshot failed:', err?.message || err);
      return audienceSnapshotCache.get('epc_companies_all')?.docs || [];
    })
    .finally(() => {
      epcCompaniesSnapshotInFlight = null;
    });
  return epcCompaniesSnapshotInFlight;
};

const filterEpcCompanySnapshot = (docs, filterMeta = {}) => {
  const { leadSourceRegexes = [], companyEpcTypeIdStrs = [], typeNamesLower = [], typeCodesLower = [], hasGovType = false } = filterMeta;
  const hasSourceFilter = leadSourceRegexes.length > 0;
  const hasTypeFilter = companyEpcTypeIdStrs.length > 0 || typeNamesLower.length > 0 || typeCodesLower.length > 0 || hasGovType;
  if (!hasSourceFilter && !hasTypeFilter) return docs;

  const idSet = new Set(companyEpcTypeIdStrs);
  const nameSet = new Set(typeNamesLower);
  const codeSet = new Set(typeCodesLower);

  return docs.filter((comp) => {
    if (hasSourceFilter) {
      const srcVal = String(comp.source || '');
      if (!leadSourceRegexes.some((rx) => rx.test(srcVal))) return false;
    }
    if (hasTypeFilter) {
      const matchId = comp.epc_type_id && idSet.has(String(comp.epc_type_id));
      const matchName = comp.epc_type && nameSet.has(String(comp.epc_type).trim().toLowerCase());
      const matchCode = comp.epc_type_code && codeSet.has(String(comp.epc_type_code).trim().toLowerCase());
      const matchGov = hasGovType && /^government/i.test(String(comp.source || ''));
      if (!matchId && !matchName && !matchCode && !matchGov) return false;
    }
    return true;
  });
};

const getCachedEpcCompanies = async (companyQuery, filterMeta = null) => {
  if (filterMeta?.import_batch_id || !EpcCompany) {
    return EpcCompany
      ? EpcCompany.find(companyQuery)
        .select(EPC_COMPANY_SELECT)
        .lean()
        .catch(logQueryWarn('getCachedEpcCompanies.importBatchQuery', []))
      : [];
  }

  let docs;
  const cached = audienceSnapshotCache.get('epc_companies_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > SNAPSHOT_TTL_MS) {
      refreshEpcCompaniesSnapshot();
    }
    docs = cached.docs;
  } else {
    docs = await refreshEpcCompaniesSnapshot();
  }

  return filterMeta ? filterEpcCompanySnapshot(docs, filterMeta) : docs;
};

const refreshUnsubscribesSnapshot = () => {
  if (unsubsSnapshotInFlight) return unsubsSnapshotInFlight;
  unsubsSnapshotInFlight = (MarketingUnsubscribe
    ? MarketingUnsubscribe.find({ is_active: true }).select('email phone channel').lean()
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('unsubs_active_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .catch((err) => {
      console.warn('[AudienceService] refreshUnsubscribesSnapshot failed:', err?.message || err);
      return audienceSnapshotCache.get('unsubs_active_all')?.docs || [];
    })
    .finally(() => {
      unsubsSnapshotInFlight = null;
    });
  return unsubsSnapshotInFlight;
};

const getCachedUnsubscribes = async () => {
  const cached = audienceSnapshotCache.get('unsubs_active_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > SNAPSHOT_TTL_MS) {
      refreshUnsubscribesSnapshot();
    }
    return cached.docs;
  }
  return refreshUnsubscribesSnapshot();
};

const refreshGeoAreaClassificationSnapshot = () => {
  if (geoAreaClassificationInFlight) return geoAreaClassificationInFlight;
  geoAreaClassificationInFlight = (GeoLevel2
    ? GeoLevel2.aggregate([
      { $match: { deleted_at: null } },
      {
        $project: {
          _id: 1,
          name: 1,
          area_type: 1,
          pincodes: {
            $map: {
              input: { $ifNull: ['$pincodes', []] },
              as: 'p',
              in: { pincode: '$$p.pincode', area_type: '$$p.area_type' }
            }
          }
        }
      }
    ])
      .allowDiskUse(true)
      .catch(logQueryWarn('refreshGeoAreaClassification.GeoLevel2', []))
    : Promise.resolve([])
  )
    .then((districts) => {
      const districtAreaById = new Map();
      const districtAreaByName = new Map();
      const pincodeAreaMap = new Map();
      const validTypes = new Set(['urban', 'rural', 'mixed']);

      for (const d of districts) {
        const dType = String(d.area_type || '').trim().toLowerCase();
        if (validTypes.has(dType)) {
          if (d._id) districtAreaById.set(String(d._id), dType);
          const tok = String(d.name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
          if (tok) districtAreaByName.set(tok, dType);
        }
        for (const p of d.pincodes || []) {
          const pType = String(p?.area_type || '').trim().toLowerCase();
          const pin = String(p?.pincode || '').trim();
          if (pin && validTypes.has(pType)) {
            pincodeAreaMap.set(pin, pType);
          }
        }
      }

      const value = { districtAreaById, districtAreaByName, pincodeAreaMap };
      audienceSnapshotCache.set('geo_area_classification', { value, fetchedAt: Date.now() });
      return value;
    })
    .finally(() => {
      geoAreaClassificationInFlight = null;
    });
  return geoAreaClassificationInFlight;
};

const getCachedGeoAreaClassification = async (forceRefresh = false) => {
  if (forceRefresh) return refreshGeoAreaClassificationSnapshot();
  const cached = audienceSnapshotCache.get('geo_area_classification');
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) {
      refreshGeoAreaClassificationSnapshot();
    }
    return cached.value;
  }
  return refreshGeoAreaClassificationSnapshot();
};

const resolveEffectiveLocationCategory = (epc, geoAreaLookup) => {
  if (!epc) return 'unclassified';
  const validTypes = ['urban', 'rural', 'mixed'];
  const pin = String(epc.pincode || '').trim();
  if (pin && geoAreaLookup?.pincodeAreaMap?.has(pin)) {
    return geoAreaLookup.pincodeAreaMap.get(pin);
  }
  const explicit = String(epc.location_category || '').trim().toLowerCase();
  if (validTypes.includes(explicit)) {
    return explicit;
  }
  if (geoAreaLookup) {
    for (const dId of epc.districts || []) {
      const dType = geoAreaLookup.districtAreaById.get(String(dId));
      if (dType) return dType;
    }
    const dTok = String(epc.district_name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (dTok && geoAreaLookup.districtAreaByName.has(dTok)) {
      return geoAreaLookup.districtAreaByName.get(dTok);
    }
  }
  return 'unclassified';
};

const refreshOrderAggSnapshot = () => {
  if (orderAggSnapshotInFlight) return orderAggSnapshotInFlight;
  orderAggSnapshotInFlight = (EpcOrder
    ? EpcOrder.aggregate([
      { $match: { order_status: { $nin: ['cancelled', 'rejected'] } } },
      { $sort: { epc_id: 1, created_at: -1 } },
      {
        $group: {
          _id: '$epc_id',
          epc_id: { $first: '$epc_id' },
          created_at: { $first: '$created_at' },
          customer_phone: { $first: '$customer_phone' },
          delivery_address: { $first: '$delivery_address' },
          delivery_addresses: {
            $push: {
              $cond: [{ $ne: [{ $ifNull: ['$delivery_address', null] }, null] }, '$delivery_address', '$$REMOVE']
            }
          },
          order_phones: {
            $push: {
              phone: { $ifNull: ['$delivery_address.contact_phone', '$customer_phone'] },
              created_at: '$created_at'
            }
          }
        }
      }
    ])
      .allowDiskUse(true)
      .catch(logQueryWarn('resolveAudience.EpcOrder', []))
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('order_agg_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .finally(() => {
      orderAggSnapshotInFlight = null;
    });
  return orderAggSnapshotInFlight;
};

const getCachedOrderAgg = async (forceRefresh = false) => {
  if (forceRefresh) return refreshOrderAggSnapshot();
  const cached = audienceSnapshotCache.get('order_agg_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) {
      refreshOrderAggSnapshot();
    }
    return cached.docs;
  }
  return refreshOrderAggSnapshot();
};

const refreshEpcCandidatesSnapshot = (epcQuery, key) => {
  if (epcCandidatesSnapshotInFlight.has(key)) return epcCandidatesSnapshotInFlight.get(key);
  const promise = (EpcAccount
    ? EpcAccount.aggregate([
      { $match: epcQuery || { deleted_at: null } },
      {
        $project: {
          name: 1,
          company_name: 1,
          email: 1,
          whatsapp: 1,
          phone: 1,
          states: 1,
          districts: 1,
          state_name: 1,
          district_name: 1,
          gstin: 1,
          gst_verification_status: 1,
          is_gstin_active: 1,
          epc_type: 1,
          epc_type_id: 1,
          group_ids: 1,
          group_names: 1,
          kit_capacity_kw: 1,
          created_at: 1,
          primary_location: 1,
          country_name: 1,
          location_category: 1,
          pincode: 1
        }
      }
    ])
      .allowDiskUse(true)
      .catch(logQueryWarn('resolveAudience.EpcAccount', []))
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set(key, { docs, fetchedAt: Date.now() });
      return docs;
    })
    .finally(() => {
      epcCandidatesSnapshotInFlight.delete(key);
    });
  epcCandidatesSnapshotInFlight.set(key, promise);
  return promise;
};

const getCachedEpcCandidates = async (epcQuery, forceRefresh = false) => {
  const key = `epc_cand:${JSON.stringify(epcQuery || {})}`;
  if (forceRefresh) return refreshEpcCandidatesSnapshot(epcQuery, key);
  const cached = audienceSnapshotCache.get(key);
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) {
      refreshEpcCandidatesSnapshot(epcQuery, key);
    }
    return cached.docs;
  }
  return refreshEpcCandidatesSnapshot(epcQuery, key);
};

const refreshPrefsConsentsSnapshot = (allEpcIds, key) => {
  if (prefsConsentsSnapshotInFlight.has(key)) return prefsConsentsSnapshotInFlight.get(key);
  const promise = (allEpcIds.length > 0
    ? Promise.all([
      fetchByEpcIdsInChunks(
        EpcPreference,
        { deleted_at: null },
        allEpcIds,
        'epc_id country_name status selected_category_ids selected_project_type_ids selected_industry_ids selected_subcategory_ids selected_kit_ids email_marketing_consent whatsapp_marketing_consent',
        'resolveAudience.EpcPreference'
      ),
      fetchByEpcIdsInChunks(
        EpcMarketingConsent,
        { is_active: true, withdrawn_at: null },
        allEpcIds,
        'epc_id email_consent email_marketing_consent whatsapp_consent whatsapp_marketing_consent',
        'resolveAudience.EpcMarketingConsent'
      )
    ])
    : Promise.resolve([[], []])
  )
    .then(([prefDocs, consentDocs]) => {
      const prefMap = new Map();
      for (const p of prefDocs) prefMap.set(String(p.epc_id), p);
      const consentMap = new Map();
      for (const c of consentDocs) consentMap.set(String(c.epc_id), c);
      const value = { prefMap, consentMap };
      audienceSnapshotCache.set(key, { value, fetchedAt: Date.now() });
      return value;
    })
    .finally(() => {
      prefsConsentsSnapshotInFlight.delete(key);
    });
  prefsConsentsSnapshotInFlight.set(key, promise);
  return promise;
};

const getCachedPrefsAndConsents = async (allEpcIds, epcQuery, forceRefresh = false) => {
  const key = `epc_pc:${JSON.stringify(epcQuery || {})}:${allEpcIds.length}`;
  if (forceRefresh) return refreshPrefsConsentsSnapshot(allEpcIds, key);
  const cached = audienceSnapshotCache.get(key);
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) {
      refreshPrefsConsentsSnapshot(allEpcIds, key);
    }
    return cached.value;
  }
  return refreshPrefsConsentsSnapshot(allEpcIds, key);
};

const warmAudienceSnapshots = async () => {
  await Promise.all([
    getCachedGeoStates(),
    getCachedUnsubscribes(),
    getCachedEpcCompanies({ deleted_at: null })
  ]);
};

const invalidateAudienceSnapshotCache = () => {
  audienceSnapshotCache.flushAll();
};

const invalidateUnsubscribeCache = () => {
  audienceSnapshotCache.del('unsubs_active_all');
};

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]/i;

const CONVERTED_EPC_LEAD_MATCH = {
  deleted_at: null,
  is_unsubscribed: { $ne: true },
  $or: [
    { 'milestones.epc_registered.is_registered': true },
    { 'milestones.epc_sales_converted.has_order': true },
    { 'milestones.epc_registered.epc_account_id': { $ne: null } },
    { linked_epc_id: { $ne: null } }
  ]
};

const isConvertedEpcLead = (lm) => Boolean(
  lm && (
    lm.milestones?.epc_registered?.is_registered === true ||
    lm.milestones?.epc_sales_converted?.has_order === true ||
    lm.milestones?.epc_registered?.epc_account_id != null ||
    lm.linked_epc_id != null
  )
);

const normalizeGroupTokenSet = (groupIds = [], groupNames = []) => {
  const tokens = new Set();
  for (const gid of Array.isArray(groupIds) ? groupIds : []) {
    const s = String(gid || '').trim().toLowerCase();
    if (s) tokens.add(s);
  }
  for (const gname of Array.isArray(groupNames) ? groupNames : []) {
    const s = String(gname || '').trim().toLowerCase();
    if (s) tokens.add(s);
  }
  return tokens;
};

const matchesGroupTokens = (doc = {}, groupTokens = new Set()) => {
  if (!groupTokens || groupTokens.size === 0) return true;
  const docTokens = new Set();
  for (const gid of Array.isArray(doc.group_ids) ? doc.group_ids : []) {
    const s = String(gid || '').trim().toLowerCase();
    if (s) docTokens.add(s);
  }
  for (const gname of Array.isArray(doc.group_names) ? doc.group_names : []) {
    const s = String(gname || '').trim().toLowerCase();
    if (s) docTokens.add(s);
  }
  for (const sgname of Array.isArray(doc.subgroup_names) ? doc.subgroup_names : []) {
    const s = String(sgname || '').trim().toLowerCase();
    if (s) docTokens.add(s);
  }
  if (doc.group) docTokens.add(String(doc.group).trim().toLowerCase());
  if (doc.dynamic_fields?.group_name) docTokens.add(String(doc.dynamic_fields.group_name).trim().toLowerCase());
  if (doc.dynamic_fields?.group) docTokens.add(String(doc.dynamic_fields.group).trim().toLowerCase());
  if (Array.isArray(doc.dynamic_fields?.group_names)) {
    doc.dynamic_fields.group_names.forEach((n) => n && docTokens.add(String(n).trim().toLowerCase()));
  }
  if (doc.kit_capacity_kw !== null && doc.kit_capacity_kw !== undefined && doc.kit_capacity_kw !== '') {
    const kwNum = Number(doc.kit_capacity_kw);
    if (Number.isFinite(kwNum) && kwNum > 0) docTokens.add(`${kwNum} kw group`);
  }
  for (const tok of groupTokens) {
    if (docTokens.has(tok)) return true;
  }
  return false;
};
const {
  normalizeEmail,
  normalizePhone10,
  reconcileSegmentLeadsWithVerifiedEpcs
} = require('./segmentPromotion.service');
const { cleanGeoToken, cleanStateToken } = require('./segmentGeo.service');
const { isValidLeadEmail } = require('../../../../utils/leadValidation');

const escapeRegex = (val) => String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isValidEmail = (email) => isValidLeadEmail(email);

const matchesCaseInsensitive = (actual, expected) => {
  const target = String(expected || '').trim().toLowerCase();
  if (!target) return true;
  return String(actual || '').trim().toLowerCase() === target;
};

/**
 * Safely parse valid ObjectIds and resolve EPC + Lead + Segment Group audience with deduplication and consent checks.
 */
const toObjectIds = (arr = []) =>
  (Array.isArray(arr) ? arr : [])
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

/**
 * Expand clusters & warehouses into target state IDs, state tokens, district IDs, and district tokens.
 */
const expandAreaFilters = async ({
  area_type = 'all_india',
  state_ids = [],
  state_names = [],
  district_ids = [],
  district_names = [],
  cluster_ids = [],
  cluster_names = [],
  cluster_codes = [],
  warehouse_ids = []
}) => {
  const hasExplicitArea =
    (state_ids && state_ids.length > 0) ||
    (state_names && state_names.length > 0) ||
    (district_ids && district_ids.length > 0) ||
    (district_names && district_names.length > 0) ||
    (cluster_ids && cluster_ids.length > 0) ||
    (cluster_names && cluster_names.length > 0) ||
    (cluster_codes && cluster_codes.length > 0) ||
    (warehouse_ids && warehouse_ids.length > 0);

  if (!area_type || area_type === 'all_india' || (['imported_batch', 'custom_selection'].includes(area_type) && !hasExplicitArea)) {
    return { isAllIndia: true };
  }

  const stateIdList = toObjectIds(state_ids);
  const districtIdList = toObjectIds(district_ids);
  const clusterIdList = toObjectIds(cluster_ids);
  const warehouseIdList = toObjectIds(warehouse_ids);

  const stateIdStrSet = new Set(stateIdList.map(String));
  const districtIdStrSet = new Set(districtIdList.map(String));
  const stateTokenSet = new Set((state_names || []).map((s) => cleanStateToken(s)).filter(Boolean));
  const districtTokenSet = new Set((district_names || []).map((d) => cleanGeoToken(d)).filter(Boolean));
  const clusterCodesSet = new Set((cluster_codes || []).map((c) => String(c || '').trim().toUpperCase()).filter(Boolean));
  const clusterNameTokenSet = new Set((cluster_names || []).map((c) => cleanGeoToken(c)).filter(Boolean));
  const rawStateNames = new Set((state_names || []).map((s) => String(s || '').trim()).filter(Boolean));
  const rawDistrictNames = new Set((district_names || []).map((d) => String(d || '').trim()).filter(Boolean));
  const rawClusterNames = new Set((cluster_names || []).map((c) => String(c || '').trim()).filter(Boolean));

  // Symmetrically resolve GeoLevel1 state IDs <-> state tokens
  if (stateIdList.length > 0 || stateTokenSet.size > 0) {
    const geoStates = await getCachedGeoStates();
    for (const gs of geoStates) {
      const idStr = String(gs._id);
      const tok = cleanStateToken(gs.name);
      if (stateIdStrSet.has(idStr) || (tok && stateTokenSet.has(tok))) {
        stateIdStrSet.add(idStr);
        if (tok) stateTokenSet.add(tok);
        if (gs.name) rawStateNames.add(String(gs.name).trim());
      }
    }
  }

  if (districtIdList.length > 0) {
    const geoDistricts = await GeoLevel2.find({ _id: { $in: districtIdList }, deleted_at: null })
      .select('_id name')
      .lean()
      .catch(logQueryWarn('expandAreaFilters.GeoLevel2', []));
    for (const gd of geoDistricts) {
      districtIdStrSet.add(String(gd._id));
      const tok = cleanGeoToken(gd.name);
      if (tok) districtTokenSet.add(tok);
      if (gd.name) rawDistrictNames.add(String(gd.name).trim());
    }
  }

  if (clusterIdList.length > 0 || (cluster_names && cluster_names.length > 0) || clusterCodesSet.size > 0) {
    const clusterQuery = { deleted_at: null };
    const orConds = [];
    if (clusterIdList.length > 0) orConds.push({ _id: { $in: clusterIdList } });
    if (clusterCodesSet.size > 0) orConds.push({ cluster_code: { $in: Array.from(clusterCodesSet) } });
    if (cluster_names && cluster_names.length > 0) {
      const cnameRegexes = cluster_names.filter(Boolean).map((n) => new RegExp(`^${escapeRegex(String(n).trim())}$`, 'i'));
      if (cnameRegexes.length > 0) orConds.push({ cluster_name: { $in: cnameRegexes } });
    }
    if (orConds.length > 0) {
      clusterQuery.$or = orConds;
      const clusters = await FranchiseeCluster.find(clusterQuery)
        .select('cluster_name cluster_code state_id state_name district_ids district_names')
        .lean()
        .catch(logQueryWarn('expandAreaFilters.FranchiseeCluster', []));
      for (const cl of clusters) {
        if (cl.state_id) stateIdStrSet.add(String(cl.state_id));
        if (cl.state_name) {
          const stTok = cleanStateToken(cl.state_name);
          if (stTok) stateTokenSet.add(stTok);
          rawStateNames.add(String(cl.state_name).trim());
        }
        if (cl.cluster_code) clusterCodesSet.add(String(cl.cluster_code).trim().toUpperCase());
        if (cl.cluster_name) {
          const clTok = cleanGeoToken(cl.cluster_name);
          if (clTok) clusterNameTokenSet.add(clTok);
          rawClusterNames.add(String(cl.cluster_name).trim());
        }
        for (const did of cl.district_ids || []) districtIdStrSet.add(String(did));
        for (const dname of cl.district_names || []) {
          const dTok = cleanGeoToken(dname);
          if (dTok) districtTokenSet.add(dTok);
          if (dname) rawDistrictNames.add(String(dname).trim());
        }
      }
    }
  }

  const hasClusterOrStateSelection =
    stateIdStrSet.size > 0 ||
    stateTokenSet.size > 0 ||
    districtIdStrSet.size > 0 ||
    districtTokenSet.size > 0 ||
    clusterIdList.length > 0 ||
    clusterCodesSet.size > 0 ||
    clusterNameTokenSet.size > 0;

  if (warehouseIdList.length > 0 && (area_type === 'warehouse' || !hasClusterOrStateSelection)) {
    const [mappings, warehouses] = await Promise.all([
      WarehouseClusterMapping.find({ warehouse_id: { $in: warehouseIdList }, deleted_at: null, status: { $ne: 'Inactive' } })
        .select('state_ids states franchise_clusters')
        .lean()
        .catch(logQueryWarn('expandAreaFilters.WarehouseClusterMapping', [])),
      CompanyWarehouse.find({ _id: { $in: warehouseIdList }, deleted_at: null, is_active: true })
        .select('level_1 level_2')
        .lean()
        .catch(logQueryWarn('expandAreaFilters.CompanyWarehouse', []))
    ]);

    for (const m of mappings) {
      for (const sid of m.state_ids || []) stateIdStrSet.add(String(sid));
      for (const sname of m.states || []) {
        const stTok = cleanStateToken(sname);
        if (stTok) stateTokenSet.add(stTok);
        if (sname) rawStateNames.add(String(sname).trim());
      }
      for (const fc of m.franchise_clusters || []) {
        if (fc.state_name) {
          const stTok = cleanStateToken(fc.state_name);
          if (stTok) stateTokenSet.add(stTok);
          rawStateNames.add(String(fc.state_name).trim());
        }
        for (const dname of fc.district_names || []) {
          const dTok = cleanGeoToken(dname);
          if (dTok) districtTokenSet.add(dTok);
          if (dname) rawDistrictNames.add(String(dname).trim());
        }
      }
    }

    for (const wh of warehouses) {
      if (wh.level_1) stateIdStrSet.add(String(wh.level_1));
      if (wh.level_2) districtIdStrSet.add(String(wh.level_2));
    }
  }

  const hasDistrictConstraint =
    districtIdStrSet.size > 0 ||
    districtTokenSet.size > 0 ||
    clusterCodesSet.size > 0 ||
    clusterNameTokenSet.size > 0 ||
    clusterIdList.length > 0;

  return {
    isAllIndia: false,
    hasDistrictConstraint,
    stateIdStrSet,
    stateTokenSet,
    districtIdStrSet,
    districtTokenSet,
    clusterCodesSet,
    clusterNameTokenSet,
    rawStateNames,
    rawDistrictNames,
    rawClusterNames
  };
};

const toFlexibleRegex = (val) =>
  new RegExp(`^\\s*${escapeRegex(String(val || '').trim()).replace(/\\s+/g, '\\s*')}\\s*$`, 'i');

const buildTerritoryMongoMatch = (area, fields = {}) => {
  if (!area || area.isAllIndia) return null;
  const {
    stateIdField,
    stateNameField,
    districtIdField,
    districtNameField,
    clusterCodeField,
    clusterNameField
  } = fields;

  const orConds = [];
  if (area.hasDistrictConstraint) {
    if (districtIdField && area.districtIdStrSet?.size > 0) {
      const distObjIds = toObjectIds(Array.from(area.districtIdStrSet));
      if (distObjIds.length > 0) orConds.push({ [districtIdField]: { $in: distObjIds } });
    }
    if (districtNameField && (area.rawDistrictNames?.size > 0 || area.rawClusterNames?.size > 0)) {
      const distNames = Array.from(new Set([...(area.rawDistrictNames || []), ...(area.rawClusterNames || [])]));
      orConds.push({ [districtNameField]: { $in: distNames.map(toFlexibleRegex) } });
    }
    if (clusterCodeField && area.clusterCodesSet?.size > 0) {
      orConds.push({ [clusterCodeField]: { $in: Array.from(area.clusterCodesSet) } });
    }
    if (clusterNameField && area.rawClusterNames?.size > 0) {
      orConds.push({ [clusterNameField]: { $in: Array.from(area.rawClusterNames).map(toFlexibleRegex) } });
    }
  } else {
    if (stateIdField && area.stateIdStrSet?.size > 0) {
      const stObjIds = toObjectIds(Array.from(area.stateIdStrSet));
      if (stObjIds.length > 0) orConds.push({ [stateIdField]: { $in: stObjIds } });
    }
    if (stateNameField && area.rawStateNames?.size > 0) {
      orConds.push({ [stateNameField]: { $in: Array.from(area.rawStateNames).map(toFlexibleRegex) } });
    }
  }

  return orConds.length > 0 ? { $or: orConds } : null;
};

const WEBSITE_LEAD_PROJECT = {
  name: 1, company_name: 1, contact_person: 1, phone: 1, mobile_number: 1, email: 1,
  state_id: 1, state_name: 1, district_id: 1, district_name: 1, cluster_name: 1, cluster_code: 1,
  pincode: 1, location_category: 1, gst_number: 1, gst_verification_status: 1,
  lead_source: 1, source: 1, import_batch_id: 1, lifetime_orders: 1, marketing_consent: 1,
  group_ids: 1, group_names: 1, kit_capacity_kw: 1, created_at: 1
};

const CONVERTED_LM_PROJECT = {
  lead_id: 1, company_name: 1, contact_person: 1, mobile_number: 1, email: 1,
  state_id: 1, state_name: 1, district_id: 1, district_name: 1, cluster_name: 1, cluster_code: 1,
  pincode: 1, location_category: 1, gst_number: 1, primary_segment_key: 1,
  lead_source: 1, group_ids: 1, group_names: 1, subgroup_names: 1, kit_capacity_kw: 1,
  linked_epc_id: 1, milestones: 1, created_at: 1
};

const refreshWebsiteLeadsSnapshot = () => {
  if (websiteLeadsSnapshotInFlight) return websiteLeadsSnapshotInFlight;
  websiteLeadsSnapshotInFlight = (WebsiteEpcLead
    ? WebsiteEpcLead.aggregate([{ $match: { deleted_at: null } }, { $project: WEBSITE_LEAD_PROJECT }])
      .allowDiskUse(true)
      .catch(logQueryWarn('refreshWebsiteLeadsSnapshot', []))
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('website_leads_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .finally(() => { websiteLeadsSnapshotInFlight = null; });
  return websiteLeadsSnapshotInFlight;
};

const getCachedWebsiteLeadsSnapshot = async (forceRefresh = false) => {
  if (forceRefresh) return refreshWebsiteLeadsSnapshot();
  const cached = audienceSnapshotCache.get('website_leads_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) refreshWebsiteLeadsSnapshot();
    return cached.docs;
  }
  return refreshWebsiteLeadsSnapshot();
};

const refreshConvertedLeadMasterSnapshot = () => {
  if (convertedLeadMasterSnapshotInFlight) return convertedLeadMasterSnapshotInFlight;
  convertedLeadMasterSnapshotInFlight = (LeadMaster
    ? LeadMaster.aggregate([{ $match: CONVERTED_EPC_LEAD_MATCH }, { $project: CONVERTED_LM_PROJECT }])
      .allowDiskUse(true)
      .then((rows) => rows.filter(isConvertedEpcLead))
      .catch(logQueryWarn('refreshConvertedLeadMasterSnapshot', []))
    : Promise.resolve([])
  )
    .then((docs) => {
      audienceSnapshotCache.set('converted_lm_all', { docs, fetchedAt: Date.now() });
      return docs;
    })
    .finally(() => { convertedLeadMasterSnapshotInFlight = null; });
  return convertedLeadMasterSnapshotInFlight;
};

const getCachedConvertedLeadMasterSnapshot = async (forceRefresh = false) => {
  if (forceRefresh) return refreshConvertedLeadMasterSnapshot();
  const cached = audienceSnapshotCache.get('converted_lm_all');
  if (cached) {
    if (Date.now() - cached.fetchedAt > BASE_SNAPSHOT_TTL_MS) refreshConvertedLeadMasterSnapshot();
    return cached.docs;
  }
  return refreshConvertedLeadMasterSnapshot();
};

const matchesTerritoryFields = (
  area,
  { stateIds = [], stateName = '', districtIds = [], districtName = '', clusterName = '', clusterCode = '' }
) => {
  if (!area || area.isAllIndia) return true;
  const stTok = cleanStateToken(stateName);
  const dTok = cleanGeoToken(districtName);
  const cTok = cleanGeoToken(clusterName);
  const cCode = String(clusterCode || '').trim().toUpperCase();

  if (area.hasDistrictConstraint) {
    if (Array.isArray(districtIds) && districtIds.some((d) => area.districtIdStrSet.has(String(d)))) return true;
    if (dTok && (area.districtTokenSet.has(dTok) || area.clusterNameTokenSet.has(dTok))) return true;
    if (cCode && area.clusterCodesSet.has(cCode)) return true;
    if (cTok && area.clusterNameTokenSet.has(cTok)) return true;
    return false;
  }

  if (Array.isArray(stateIds) && stateIds.some((s) => area.stateIdStrSet.has(String(s)))) return true;
  if (stTok && area.stateTokenSet.has(stTok)) return true;
  return false;
};

/**
 * Resolve deduplicated EPC & Lead audience with area, classification, preference, opt-out, and consent controls.
 */
const resolveAudience = async (inputConfig = {}) => {
  let filterConfig = { ...inputConfig };

  if (inputConfig.segment_id && mongoose.Types.ObjectId.isValid(String(inputConfig.segment_id))) {
    const seg = await MarketingAudienceSegment.findById(inputConfig.segment_id).lean().catch(() => null);
    if (seg && seg.filters) {
      filterConfig = { ...seg.filters, ...inputConfig };
    }
  }

  const {
    epc_groups: rawEpcGroups,
    audience_matching = 'any',
    verified_experience = 'all',
    exclude_groups = [],
    epc_types = [],
    area_type = 'all_india',
    state_ids = [],
    state_names = [],
    district_ids = [],
    district_names = [],
    cluster_ids = [],
    cluster_names = [],
    cluster_codes = [],
    warehouse_ids = [],
    location_categories = [],
    selected_pincodes = [],
    location_basis = 'registered',
    purchase_activity = 'all',
    last_order_days_condition = 'any',
    last_order_days = 90,
    segment_ids = [],
    segment_state_filter = '',
    segment_cluster_filter = '',
    segment_district_filter = '',
    channel = null, // 'email' | 'whatsapp' | 'both'
    country_names = [],
    preference_status = '',
    project_type_ids = [],
    industry_ids = [],
    kit_ids = [],
    subcategory_ids = [],
    include_imported_leads = true,
    lead_sources = [],
    group_ids = [],
    group_names = [],
    subgroup_ids = [],
    import_batch_id = null,
    require_consent = true,
    selected_recipient_emails = [],
    selected_recipient_phones = [],
    recipient_limit = null,
    audience_search = '',
    scope = '',
    panel = ''
  } = filterConfig;

  const groupTokens = normalizeGroupTokenSet(group_ids, group_names);

  const rawSelectedList = [
    ...(Array.isArray(selected_recipient_emails) ? selected_recipient_emails : []),
    ...(Array.isArray(selected_recipient_phones) ? selected_recipient_phones : [])
  ];
  const selectedEmailSet = new Set(
    rawSelectedList.map((e) => normalizeEmail(e)).filter(isValidEmail)
  );
  const selectedPhoneSet = new Set(
    rawSelectedList
      .filter((v) => !String(v || '').includes('@'))
      .map((v) => normalizePhone10(v))
      .filter((p) => p.length >= 10)
  );
  const matchesSelectedFilter = (emailVal, phone10Val) => {
    if (selectedEmailSet.size === 0 && selectedPhoneSet.size === 0) return true;
    const matchEmail = isValidEmail(emailVal) && selectedEmailSet.has(emailVal);
    const matchPhone = String(phone10Val || '').length >= 10 && selectedPhoneSet.has(phone10Val);
    return matchEmail || matchPhone;
  };

  if (scope === 'lead_marketing' || panel === 'lead_marketing') {
    const lmQuery = {
      deleted_at: null,
      is_archived: { $ne: true },
      $and: [
        {
          $or: [
            { source_panel: 'lead_marketing' },
            { lead_source: { $in: ['upload', 'manual', 'csv', 'excel', 'bulk_upload', 'csv_import', 'excel_import'] } },
            { 'import_batch_ids.0': { $exists: true } }
          ]
        },
        {
          lead_source: { $nin: ['epc_signup', 'store_signup', 'admin_panel', 'admin_epc', 'website_epc', 'epc_sales'] }
        }
      ]
    };

    if (Array.isArray(state_names) && state_names.length > 0) {
      lmQuery.state_name = { $in: state_names.map((s) => new RegExp(`^${escapeRegex(String(s).trim())}$`, 'i')) };
    }
    if (Array.isArray(district_names) && district_names.length > 0) {
      lmQuery.district_name = { $in: district_names.map((d) => new RegExp(`^${escapeRegex(String(d).trim())}$`, 'i')) };
    }
    const lmClusterOr = [];
    if (Array.isArray(cluster_names) && cluster_names.length > 0) {
      const cRegexes = cluster_names.map((c) => String(c || '').trim()).filter(Boolean).map((c) => new RegExp(`^${escapeRegex(c)}$`, 'i'));
      if (cRegexes.length > 0) {
        lmClusterOr.push({ cluster_name: { $in: cRegexes } }, { cluster_code: { $in: cRegexes } });
      }
    }
    if (Array.isArray(cluster_codes) && cluster_codes.length > 0) {
      const codeRegexes = cluster_codes.map((c) => String(c || '').trim()).filter(Boolean).map((c) => new RegExp(`^${escapeRegex(c)}$`, 'i'));
      if (codeRegexes.length > 0) {
        lmClusterOr.push({ cluster_code: { $in: codeRegexes } }, { cluster_name: { $in: codeRegexes } });
      }
    }
    const validLmClusterOids = toObjectIds(cluster_ids);
    if (validLmClusterOids.length > 0) {
      lmClusterOr.push({ cluster_id: { $in: validLmClusterOids } });
    }
    if (lmClusterOr.length > 0) {
      lmQuery.$and.push({ $or: lmClusterOr });
    }
    if (Array.isArray(epc_types) && epc_types.length > 0) {
      const cleanTypes = epc_types.map((t) => String(t || '').trim()).filter(Boolean);
      if (cleanTypes.length > 0) {
        lmQuery.epc_type = { $in: cleanTypes.map((t) => new RegExp(`^${escapeRegex(t)}$`, 'i')) };
      }
    }
    const validSubgroupOids = toObjectIds(subgroup_ids);
    if (validSubgroupOids.length > 0) {
      lmQuery.subgroup_ids = { $in: validSubgroupOids };
    }

    const lmDocs = LeadMaster
      ? await LeadMaster.find(lmQuery)
        .select('lead_id company_name contact_person mobile_number whatsapp_number email state_id state_name district_id district_name cluster_name cluster_code pincode gst_number primary_segment_key lead_source group_ids group_names subgroup_names kit_capacity_kw custom_fields epc_type is_unsubscribed wa_opted_out is_active created_at')
        .lean()
        .catch(() => [])
      : [];

    const lmRecipients = [];
    const lmSeen = new Set();
    let lmExcluded = 0;
    let lmUnsubSkipped = 0;
    let lmEmailCount = 0;
    let lmWaCount = 0;

    for (const lm of lmDocs) {
      if (!matchesGroupTokens(lm, groupTokens)) {
        lmExcluded++;
        continue;
      }
      if (lm.is_unsubscribed) {
        lmUnsubSkipped++;
        lmExcluded++;
        continue;
      }
      const cleanEmail = lm.email && isValidEmail(lm.email) ? String(lm.email).trim().toLowerCase() : null;
      const cleanPhone10 = normalizePhone10(lm.mobile_number);
      const chLower = String(channel || 'both').toLowerCase();
      if (chLower === 'email' && !cleanEmail) {
        lmExcluded++;
        continue;
      }
      if (chLower === 'whatsapp' && (!cleanPhone10 || lm.wa_opted_out)) {
        lmExcluded++;
        continue;
      }
      if (chLower === 'both' && !cleanEmail && (!cleanPhone10 || lm.wa_opted_out)) {
        lmExcluded++;
        continue;
      }

      const dedupKey = chLower === 'whatsapp' ? `p:${cleanPhone10}` : (cleanEmail ? `e:${cleanEmail}` : `p:${cleanPhone10}`);
      if (lmSeen.has(dedupKey)) continue;
      lmSeen.add(dedupKey);

      if (cleanEmail) lmEmailCount++;
      if (cleanPhone10 && !lm.wa_opted_out) lmWaCount++;

      const primaryGroupName = (Array.isArray(lm.group_names) && lm.group_names[0]) ? String(lm.group_names[0]).trim() : '';
      const rawCustom = (lm.custom_fields && typeof lm.custom_fields === 'object' && !Array.isArray(lm.custom_fields))
        ? lm.custom_fields
        : {};
      lmRecipients.push({
        recipient_id: String(lm._id),
        epc_id: null,
        lead_id: lm._id,
        name: lm.company_name || lm.contact_person || 'Uploaded Lead',
        email: cleanEmail,
        phone: cleanPhone10 ? `+91${cleanPhone10}` : null,
        state_name: lm.state_name || '',
        district_name: lm.district_name || '',
        cluster_name: lm.cluster_name || '',
        epc_tier: lm.epc_type || 'Lead',
        source_type: 'lead',
        lead_source: lm.lead_source || 'upload',
        group_names: lm.group_names || [],
        subgroup_names: lm.subgroup_names || [],
        custom_fields: {
          ...rawCustom,
          group_name: primaryGroupName,
          group_title: primaryGroupName,
          subgroup_name: (lm.subgroup_names || []).join(', '),
          company_name: lm.company_name || rawCustom.company_name || '',
          contact_person: lm.contact_person || rawCustom.contact_person || '',
          state: lm.state_name || rawCustom.state || '',
          state_name: lm.state_name || rawCustom.state_name || '',
          district: lm.district_name || rawCustom.district || '',
          district_name: lm.district_name || rawCustom.district_name || '',
          cluster_name: lm.cluster_name || rawCustom.cluster_name || '',
          cluster_code: lm.cluster_code || rawCustom.cluster_code || '',
          gst_number: lm.gst_number || rawCustom.gst_number || '',
          pincode: lm.pincode || rawCustom.pincode || '',
          kit_capacity_kw: lm.kit_capacity_kw ?? rawCustom.kit_capacity_kw ?? ''
        },
        has_email_consent: Boolean(cleanEmail),
        has_whatsapp_consent: Boolean(cleanPhone10 && !lm.wa_opted_out),
        status: 'queued'
      });
    }

    let finalLmRecipients = lmRecipients;
    if (audience_search && String(audience_search).trim()) {
      const q = String(audience_search).trim().toLowerCase();
      finalLmRecipients = finalLmRecipients.filter((r) =>
        [r.name, r.email, r.phone, r.state_name, r.district_name, r.epc_tier, r.source_type]
          .some((v) => String(v || '').toLowerCase().includes(q))
      );
    }

    if (selectedEmailSet.size > 0 || selectedPhoneSet.size > 0) {
      finalLmRecipients = finalLmRecipients.filter((r) => {
        const em = normalizeEmail(r.email);
        const ph = normalizePhone10(r.phone);
        return matchesSelectedFilter(em, ph);
      });
    }

    const uncappedLm = finalLmRecipients.length;
    const parsedLmLimit = recipient_limit !== null && recipient_limit !== '' ? parseInt(recipient_limit, 10) : null;
    const cappedLmRecipients = (parsedLmLimit && parsedLmLimit > 0)
      ? finalLmRecipients.slice(0, parsedLmLimit)
      : finalLmRecipients;

    return {
      total_eligible: cappedLmRecipients.length,
      deduplicatedTotal: cappedLmRecipients.length,
      uncapped_total: uncappedLm,
      epcCount: 0,
      segmentCount: cappedLmRecipients.length,
      segment_breakdown: {},
      tier_breakdown: {},
      total_excluded: lmExcluded,
      unsubscribed_skipped: lmUnsubSkipped,
      consent_skipped: 0,
      sample_preview: cappedLmRecipients.slice(0, 500),
      recipients: cappedLmRecipients,
      source_breakdown: {
        epc_accounts: 0,
        leads_and_imports: cappedLmRecipients.length,
        segment_groups: 0
      },
      consent_breakdown: {
        email_consented: lmEmailCount,
        whatsapp_consented: lmWaCount
      },
      industry_breakdown: {
        all: cappedLmRecipients.length,
        solar_pv: 0,
        solar_agri: 0,
        commercial: 0,
        solar_ev: 0,
        energy_storage: 0
      }
    };
  }

  const cleanLeadSources = Array.isArray(lead_sources)
    ? lead_sources.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const validSegmentIds = Array.isArray(segment_ids)
    ? segment_ids.filter((id) => id && mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)))
    : [];

  const epc_groups = rawEpcGroups || (
    validSegmentIds.length > 0
      ? { registered_epc: false, verified_epc: false, buyer_epc: false }
      : { registered_epc: true, verified_epc: true, buyer_epc: true }
  );

  const hasAnyEpcGroup = Boolean(
    epc_groups.registered_epc || epc_groups.verified_epc || epc_groups.buyer_epc
  );

  const cutoffDate = new Date(Date.now() - (Number(last_order_days) || 90) * 24 * 60 * 60 * 1000);

  const isLegacySegmentOnlyMode = validSegmentIds.length > 0 && !hasAnyEpcGroup;
  const needsOrderData = hasAnyEpcGroup || Boolean(import_batch_id) || (include_imported_leads && !isLegacySegmentOnlyMode);
  const needsEpcAccounts = Boolean(hasAnyEpcGroup && !import_batch_id);
  const area = await expandAreaFilters({
    area_type,
    state_ids,
    state_names,
    district_ids,
    district_names,
    cluster_ids,
    cluster_names,
    cluster_codes,
    warehouse_ids
  });

  const epcQuery = {
    deleted_at: null,
    is_marketing_unsubscribed: { $ne: true }
  };
  let dynamicVerifiedStatuses = ['verified_admin'];
  let dynamicExperiencedDays = 365;
  try {
    const cls = require('../../services/epc.classification.service');
    const ruleCfg = await cls.getActiveRuleConfig();
    if (Array.isArray(ruleCfg?.verifiedStatuses) && ruleCfg.verifiedStatuses.length > 0) {
      dynamicVerifiedStatuses = ruleCfg.verifiedStatuses;
    }
    if (ruleCfg?.experiencedMinDays > 0) {
      dynamicExperiencedDays = ruleCfg.experiencedMinDays;
    }
  } catch (_) {}

  const epcTypeObjIds = toObjectIds(epc_types);
  if (epcTypeObjIds.length > 0) {
    epcQuery.$or = [
      { epc_type_id: { $in: epcTypeObjIds } },
      { epc_tag_ids: { $in: epcTypeObjIds } },
    ];
  }
  if (Array.isArray(selected_pincodes) && selected_pincodes.length > 0) {
    const cleanPins = selected_pincodes.map((p) => String(p || '').trim()).filter(Boolean);
    if (cleanPins.length > 0) {
      epcQuery.pincode = { $in: cleanPins };
    }
  }
  if (!area.isAllIndia && location_basis !== 'delivery') {
    const epcTerritoryMatch = buildTerritoryMongoMatch(area, {
      stateIdField: 'states',
      stateNameField: 'state_name',
      districtIdField: 'districts',
      districtNameField: 'district_name'
    });
    if (epcTerritoryMatch) {
      epcQuery.$and = epcQuery.$and ? [...epcQuery.$and, epcTerritoryMatch] : [epcTerritoryMatch];
    }
  }

  const [unsubs, orders, allCandidates, geoAreaLookup] = await Promise.all([
    getCachedUnsubscribes(),
    needsOrderData
      ? getCachedOrderAgg(Boolean(inputConfig.refresh))
      : Promise.resolve([]),
    needsEpcAccounts
      ? getCachedEpcCandidates(epcQuery, Boolean(inputConfig.refresh))
      : Promise.resolve([]),
    needsEpcAccounts || (Array.isArray(location_categories) && location_categories.length > 0)
      ? getCachedGeoAreaClassification(Boolean(inputConfig.refresh))
      : Promise.resolve(null)
  ]);

  const unsubscribedEmailSet = new Set();
  const unsubscribedPhoneSet = new Set();
  for (const u of unsubs) {
    const e = normalizeEmail(u.email);
    const p = normalizePhone10(u.phone);
    if (e) unsubscribedEmailSet.add(e);
    if (p) unsubscribedPhoneSet.add(p);
  }

  const eligibleMap = new Map();
  const dedupContactSet = new Set();
  let leadSourceCount = 0;

  let excludedCount = 0;
  let unsubscribedSkipped = 0;
  let consentSkipped = 0;
  let emailConsentedCount = 0;
  let whatsappConsentedCount = 0;
  const seenEmails = new Set();
  const seenPhones = new Set();
  let solarPvCount = 0;
  let solarAgriCount = 0;
  let commercialCount = 0;
  let solarEvCount = 0;
  let energyStorageCount = 0;
  const tierBreakdown = {
    registered_epc: 0,
    verified_epc: 0,
    buyer_epc: 0
  };

  if (needsOrderData) {
    const buyerEpcIdSet = new Set();
    const buyerPhoneSet = new Set();
    const buyerLastOrderMap = new Map();
    const deliveryAddressesByEpcId = new Map();

    for (const ord of orders) {
      const ordDate = ord.created_at ? new Date(ord.created_at) : null;
      if (ord.epc_id) {
        const strId = String(ord.epc_id);
        buyerEpcIdSet.add(strId);
        if (ordDate && (!buyerLastOrderMap.has(strId) || ordDate > buyerLastOrderMap.get(strId))) {
          buyerLastOrderMap.set(strId, ordDate);
        }
        const delivSources = Array.isArray(ord.delivery_addresses)
          ? ord.delivery_addresses
          : (ord.delivery_address ? [ord.delivery_address] : []);
        for (const da of delivSources) {
          if (da && (da.state_id || da.state_name || da.district_id || da.district_name)) {
            if (!deliveryAddressesByEpcId.has(strId)) {
              deliveryAddressesByEpcId.set(strId, []);
            }
            deliveryAddressesByEpcId.get(strId).push(da);
          }
        }
      }
      const phoneRecords = Array.isArray(ord.order_phones) && ord.order_phones.length > 0
        ? ord.order_phones
        : [{ phone: ord.delivery_address?.contact_phone || ord.customer_phone, created_at: ord.created_at }];
      for (const pr of phoneRecords) {
        if (!pr?.phone) continue;
        const p10 = normalizePhone10(pr.phone);
        const pDate = pr.created_at ? new Date(pr.created_at) : ordDate;
        if (p10) {
          buyerPhoneSet.add(p10);
          if (pDate && (!buyerLastOrderMap.has(p10) || pDate > buyerLastOrderMap.get(p10))) {
            buyerLastOrderMap.set(p10, pDate);
          }
        }
      }
    }

    if (needsEpcAccounts) {
      const cleanLocCats = Array.isArray(location_categories)
        ? location_categories.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const filteredCandidates = cleanLocCats.length > 0
        ? allCandidates.filter((epc) => cleanLocCats.includes(resolveEffectiveLocationCategory(epc, geoAreaLookup)))
        : allCandidates;

      const allEpcIds = filteredCandidates.map((c) => c._id).filter(Boolean);
      const prefsQueryKey = cleanLocCats.length > 0 ? { ...epcQuery, _loc: cleanLocCats } : epcQuery;
      const { prefMap, consentMap } = await getCachedPrefsAndConsents(allEpcIds, prefsQueryKey, Boolean(inputConfig.refresh));

      for (const epc of filteredCandidates) {
        const epcIdStr = String(epc._id);
        const cleanEmail = normalizeEmail(epc.email);
        const rawPhone = epc.whatsapp || epc.phone || '';
        const cleanPhone10 = normalizePhone10(rawPhone);

        if (Array.isArray(selected_pincodes) && selected_pincodes.length > 0) {
          const pinSet = new Set(selected_pincodes.map((p) => String(p).trim()).filter(Boolean));
          if (pinSet.size > 0 && !pinSet.has(String(epc.pincode || '').trim())) continue;
        }

        if (!area.isAllIndia) {
          const delivList = deliveryAddressesByEpcId.get(epcIdStr) || [];
          const territoryOk =
            location_basis === 'delivery' && delivList.length > 0
              ? delivList.some((da) =>
                matchesTerritoryFields(area, {
                  stateIds: da.state_id ? [da.state_id] : [],
                  stateName: da.state_name || '',
                  districtIds: da.district_id ? [da.district_id] : [],
                  districtName: da.district_name || ''
                })
              )
              : matchesTerritoryFields(area, {
                stateIds: epc.states || [],
                stateName: epc.state_name || '',
                districtIds: epc.districts || [],
                districtName: epc.district_name || ''
              });
          if (!territoryOk) continue;
        }

        if (!matchesSelectedFilter(cleanEmail, cleanPhone10)) {
          excludedCount++;
          continue;
        }

        const isBuyer = buyerEpcIdSet.has(epcIdStr) || (cleanPhone10 && buyerPhoneSet.has(cleanPhone10));
        const hasVerifiedFlag =
          dynamicVerifiedStatuses.includes(String(epc.gst_verification_status || '').trim().toLowerCase()) &&
          epc.is_gstin_active === true &&
          Boolean(epc.gstin && String(epc.gstin).trim().length >= 10);
        const isVerified = !isBuyer && hasVerifiedFlag;
        const isRegistered = !isBuyer && !isVerified;

        if (exclude_groups.includes('buyer_epc') && isBuyer) {
          excludedCount++;
          continue;
        }
        if (exclude_groups.includes('verified_epc') && isVerified) {
          excludedCount++;
          continue;
        }
        if (exclude_groups.includes('registered_epc') && isRegistered) {
          excludedCount++;
          continue;
        }

        if ((cleanEmail && unsubscribedEmailSet.has(cleanEmail)) || (cleanPhone10 && unsubscribedPhoneSet.has(cleanPhone10))) {
          excludedCount++;
          unsubscribedSkipped++;
          continue;
        }

        let isIncluded = false;
        if (audience_matching === 'all') {
          const checks = [];
          if (epc_groups.registered_epc) checks.push(true); // all EpcAccount records are registered
          if (epc_groups.verified_epc) checks.push(hasVerifiedFlag);
          if (epc_groups.buyer_epc) checks.push(isBuyer);
          isIncluded = checks.length > 0 && checks.every(Boolean);
        } else {
          if (epc_groups.buyer_epc && isBuyer) isIncluded = true;
          if (epc_groups.verified_epc && isVerified) isIncluded = true;
          if (epc_groups.registered_epc && isRegistered) isIncluded = true;
        }
        if (!isIncluded) continue;

        const lastOrd = buyerLastOrderMap.get(epcIdStr) || (cleanPhone10 ? buyerLastOrderMap.get(cleanPhone10) : null);
        if (purchase_activity === 'never_purchased' && isBuyer) {
          excludedCount++;
          continue;
        }
        if (purchase_activity === 'active_buyer' && (!isBuyer || !lastOrd || lastOrd < cutoffDate)) {
          excludedCount++;
          continue;
        }
        if (purchase_activity === 'inactive_buyer' && (!isBuyer || (lastOrd && lastOrd >= cutoffDate))) {
          excludedCount++;
          continue;
        }
        if (last_order_days_condition === 'within' && (!isBuyer || !lastOrd || lastOrd < cutoffDate)) {
          excludedCount++;
          continue;
        }
        if (last_order_days_condition === 'more_than' && (!isBuyer || (lastOrd && lastOrd >= cutoffDate))) {
          excludedCount++;
          continue;
        }

        const pref = prefMap.get(epcIdStr);
        if (Array.isArray(country_names) && country_names.length > 0) {
          const epcCountry = String(pref?.country_name || epc.primary_location?.country || epc.country_name || 'India').trim().toLowerCase();
          if (!country_names.some((cn) => String(cn).trim().toLowerCase() === epcCountry)) {
            excludedCount++;
            continue;
          }
        }
        if (preference_status && preference_status !== 'all') {
          const st = pref?.status || 'not_prompted';
          if (preference_status === 'pending' && st === 'submitted') {
            excludedCount++;
            continue;
          }
          if (preference_status !== 'pending' && st !== preference_status) {
            excludedCount++;
            continue;
          }
        }
        if (project_type_ids && project_type_ids.length > 0) {
          const epcPts = [
            ...(pref?.selected_category_ids || []).map(String),
            ...(pref?.selected_project_type_ids || []).map(String),
          ];
          if (!project_type_ids.some((id) => epcPts.includes(String(id)))) {
            excludedCount++;
            continue;
          }
        }
        if (industry_ids && industry_ids.length > 0) {
          const epcInds = (pref?.selected_industry_ids || []).map(String);
          if (!industry_ids.some((id) => epcInds.includes(String(id)))) {
            excludedCount++;
            continue;
          }
        }

        if (subcategory_ids && subcategory_ids.length > 0) {
          const epcSubs = (pref?.selected_subcategory_ids || []).map(String);
          if (!subcategory_ids.some((id) => epcSubs.includes(String(id)))) {
            excludedCount++;
            continue;
          }
        }

        if (kit_ids && kit_ids.length > 0) {
          const epcKits = (pref?.selected_kit_ids || []).map(String);
          if (!kit_ids.some((id) => epcKits.includes(String(id)))) {
            excludedCount++;
            continue;
          }
        }

        if (!matchesGroupTokens(epc, groupTokens)) {
          excludedCount++;
          continue;
        }

        const hasValidEmail = isValidEmail(cleanEmail);
        const hasValidPhone = cleanPhone10.length >= 10;
        if (channel === 'email' && !hasValidEmail) {
          excludedCount++;
          continue;
        }
        if (channel === 'whatsapp' && !hasValidPhone) {
          excludedCount++;
          continue;
        }
        if (!hasValidEmail && !hasValidPhone) {
          excludedCount++;
          continue;
        }

        const consent = consentMap.get(epcIdStr);
        const hasEmailConsent = Boolean(
          hasValidEmail &&
          ((consent && (consent.email_consent || consent.email_marketing_consent)) ||
            (pref && pref.email_marketing_consent))
        );
        const hasWhatsappConsent = Boolean(
          hasValidPhone &&
          ((consent && (consent.whatsapp_consent || consent.whatsapp_marketing_consent)) ||
            (pref && pref.whatsapp_marketing_consent))
        );

        if (hasEmailConsent) emailConsentedCount++;
        if (hasWhatsappConsent) whatsappConsentedCount++;

        if (require_consent && channel) {
          if (channel === 'email' && !hasEmailConsent) {
            excludedCount++;
            consentSkipped++;
            continue;
          }
          if (channel === 'whatsapp' && !hasWhatsappConsent) {
            excludedCount++;
            consentSkipped++;
            continue;
          }
          if (channel === 'both' && !hasEmailConsent && !hasWhatsappConsent) {
            excludedCount++;
            consentSkipped++;
            continue;
          }
        }

        if (hasValidEmail) {
          dedupContactSet.add(`e:${cleanEmail}`);
          seenEmails.add(cleanEmail);
        }
        if (hasValidPhone) {
          dedupContactSet.add(`p:${cleanPhone10}`);
          seenPhones.add(cleanPhone10);
        }

        const epcTier = isBuyer ? 'Buyer EPC' : isVerified ? 'Verified EPC' : 'Registered EPC';
        if (isBuyer) tierBreakdown.buyer_epc++;
        else if (isVerified) tierBreakdown.verified_epc++;
        else tierBreakdown.registered_epc++;

        const gstRegDate = epc.gstin_registered_at || epc.gst_registration_date || null;
        const verifiedExperience = epc.verified_epc_subtype || (isVerified
          ? (gstRegDate ? ((Date.now() - new Date(gstRegDate).getTime()) >= dynamicExperiencedDays * 86400 * 1000 ? 'experienced' : 'new') : 'pending_gst_date')
          : null);

        if (verified_experience === 'experienced' || verified_experience === 'new') {
          if (!isVerified || verifiedExperience !== verified_experience) {
            excludedCount++;
            continue;
          }
        }

        eligibleMap.set(`epc_${epcIdStr}`, {
          epc_id: epc._id,
          lead_id: null,
          segment_id: null,
          segment_contact_id: null,
          custom_fields: {},
          source_type: 'epc_account',
          epc_tier: epcTier,
          verified_experience: verifiedExperience,
          name: epc.company_name || epc.name || 'Solar EPC Partner',
          phone: rawPhone,
          email: cleanEmail,
          state_name: epc.state_name || '',
          district_name: epc.district_name || '',
          is_verified: isVerified,
          is_buyer: isBuyer,
          has_email_consent: hasEmailConsent,
          has_whatsapp_consent: hasWhatsappConsent,
          status: 'queued'
        });
      }
    }

    // 2. Include deduplicated website / BDE / CSV EPC leads, Admin-uploaded EPC companies, and EPC-converted Lead Marketing leads
    if (include_imported_leads) {
      const leadSourceRegexes = cleanLeadSources.map((s) => new RegExp(`^${escapeRegex(s)}$`, 'i'));
      const leadQuery = { deleted_at: null };
      if (import_batch_id) {
        leadQuery.import_batch_id = String(import_batch_id).trim();
      }
      if (leadSourceRegexes.length > 0) {
        leadQuery.$or = [
          { lead_source: { $in: leadSourceRegexes } },
          { source: { $in: leadSourceRegexes } }
        ];
      }

      const companyQuery = { deleted_at: null };
      if (import_batch_id) {
        companyQuery['custom_attributes.import_batch_id'] = String(import_batch_id).trim();
      }
      if (leadSourceRegexes.length > 0) {
        companyQuery.source = { $in: leadSourceRegexes };
      }
      const companyFilterMeta = {
        import_batch_id: import_batch_id ? String(import_batch_id).trim() : null,
        leadSourceRegexes,
        companyEpcTypeIdStrs: [],
        typeNamesLower: [],
        typeCodesLower: [],
        hasGovType: false
      };
      const companyEpcTypeIds = toObjectIds(epc_types);
      if (companyEpcTypeIds.length > 0) {
        const matchedTypes = EpcType
          ? await EpcType.find({ _id: { $in: companyEpcTypeIds } })
            .select('name code')
            .lean()
            .catch(logQueryWarn('resolveAudience.EpcType', []))
          : [];
        const typeNames = matchedTypes.map((t) => String(t.name || '').trim()).filter(Boolean);
        const typeCodes = matchedTypes.map((t) => String(t.code || '').trim()).filter(Boolean);
        const hasGovType = matchedTypes.some(
          (t) => /government/i.test(String(t.name || '')) || /government/i.test(String(t.code || ''))
        );

        companyFilterMeta.companyEpcTypeIdStrs = companyEpcTypeIds.map(String);
        companyFilterMeta.typeNamesLower = typeNames.map((n) => n.toLowerCase());
        companyFilterMeta.typeCodesLower = typeCodes.map((c) => c.toLowerCase());
        companyFilterMeta.hasGovType = hasGovType;

        const typeOr = [
          { epc_type_id: { $in: companyEpcTypeIds } },
          { epc_tag_ids: { $in: companyEpcTypeIds } },
        ];
        typeNames.forEach((n) => {
          typeOr.push({ epc_type: new RegExp(`^${escapeRegex(n)}$`, 'i') });
          typeOr.push({ epc_tags: new RegExp(`^${escapeRegex(n)}$`, 'i') });
        });
        typeCodes.forEach((c) => typeOr.push({ epc_type_code: new RegExp(`^${escapeRegex(c)}$`, 'i') }));
        if (hasGovType) {
          typeOr.push({ source: /^government/i });
        }
        companyQuery.$or = typeOr;

        const leadTypeOr = [...typeOr];
        if (hasGovType) {
          leadTypeOr.push({ lead_source: /^government/i });
        }
        if (leadQuery.$or) {
          leadQuery.$and = [{ $or: leadQuery.$or }, { $or: leadTypeOr }];
          delete leadQuery.$or;
        } else {
          leadQuery.$or = leadTypeOr;
        }
      }

      const cleanPinList = Array.isArray(selected_pincodes)
        ? selected_pincodes.map((p) => String(p || '').trim()).filter(Boolean)
        : [];
      if (cleanPinList.length > 0) {
        leadQuery.pincode = { $in: cleanPinList };
      }

      const leadTerritoryMatch = buildTerritoryMongoMatch(area, {
        stateIdField: 'state_id',
        stateNameField: 'state_name',
        districtIdField: 'district_id',
        districtNameField: 'district_name',
        clusterCodeField: 'cluster_code',
        clusterNameField: 'cluster_name'
      });
      if (leadTerritoryMatch) {
        leadQuery.$and = leadQuery.$and ? [...leadQuery.$and, leadTerritoryMatch] : [leadTerritoryMatch];
      }

      const isUnfilteredLeadQuery =
        !import_batch_id &&
        leadSourceRegexes.length === 0 &&
        companyEpcTypeIds.length === 0 &&
        cleanPinList.length === 0 &&
        !leadTerritoryMatch;

      let lmPromise = Promise.resolve([]);
      if (LeadMaster && !import_batch_id) {
        if (!leadTerritoryMatch && cleanPinList.length === 0) {
          lmPromise = getCachedConvertedLeadMasterSnapshot(Boolean(inputConfig.refresh));
        } else {
          const lmAnd = [CONVERTED_EPC_LEAD_MATCH];
          if (leadTerritoryMatch) lmAnd.push(leadTerritoryMatch);
          if (cleanPinList.length > 0) lmAnd.push({ pincode: { $in: cleanPinList } });
          lmPromise = LeadMaster.aggregate([
            { $match: lmAnd.length === 1 ? lmAnd[0] : { $and: lmAnd } },
            { $project: CONVERTED_LM_PROJECT }
          ])
            .allowDiskUse(true)
            .then((rows) => rows.filter(isConvertedEpcLead))
            .catch(logQueryWarn('resolveAudience.LeadMaster', []));
        }
      }

      const [leads, adminEpcCompanies, convertedMarketingLeads, geoStatesAll] = await Promise.all([
        isUnfilteredLeadQuery
          ? getCachedWebsiteLeadsSnapshot(Boolean(inputConfig.refresh))
          : WebsiteEpcLead.aggregate([{ $match: leadQuery }, { $project: WEBSITE_LEAD_PROJECT }])
            .allowDiskUse(true)
            .catch(logQueryWarn('resolveAudience.WebsiteEpcLead', [])),
        getCachedEpcCompanies(companyQuery, companyFilterMeta),
        lmPromise,
        getCachedGeoStates()
      ]);

      const geoStateByIdMap = new Map(geoStatesAll.map((s) => [String(s._id), s.name]));

      const ingestEpcCandidate = (candidate) => {
        if (!matchesGroupTokens(candidate, groupTokens)) {
          excludedCount++;
          return;
        }

        if (Array.isArray(location_categories) && location_categories.length > 0) {
          const cleanLocCats = location_categories.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
          if (cleanLocCats.length > 0) {
            const candLocCat = resolveEffectiveLocationCategory({
              pincode: candidate.pincode || '',
              location_category: candidate.location_category || '',
              districts: candidate.districtIds || [],
              district_name: candidate.district_name || ''
            }, geoAreaLookup);
            if (!cleanLocCats.includes(candLocCat)) return;
          }
        }
        if (Array.isArray(selected_pincodes) && selected_pincodes.length > 0) {
          const pinSet = new Set(selected_pincodes.map((p) => String(p).trim()).filter(Boolean));
          if (pinSet.size > 0 && !pinSet.has(String(candidate.pincode || '').trim())) return;
        }

        if (!area.isAllIndia) {
          const territoryOk = matchesTerritoryFields(area, {
            stateIds: candidate.stateIds || [],
            stateName: candidate.state_name || '',
            districtIds: candidate.districtIds || [],
            districtName: candidate.district_name || '',
            clusterName: candidate.cluster_name || '',
            clusterCode: candidate.cluster_code || ''
          });
          if (!territoryOk) return;
        }

        const cleanEmail = normalizeEmail(candidate.email);
        const rawPhone = candidate.phone || '';
        const cleanPhone10 = normalizePhone10(rawPhone);

        if (!matchesSelectedFilter(cleanEmail, cleanPhone10)) {
          excludedCount++;
          return;
        }

        if ((cleanEmail && dedupContactSet.has(`e:${cleanEmail}`)) || (cleanPhone10 && dedupContactSet.has(`p:${cleanPhone10}`))) {
          return;
        }

        if ((cleanEmail && unsubscribedEmailSet.has(cleanEmail)) || (cleanPhone10 && unsubscribedPhoneSet.has(cleanPhone10))) {
          excludedCount++;
          unsubscribedSkipped++;
          return;
        }

        if (candidate.marketing_consent === false) {
          excludedCount++;
          consentSkipped++;
          return;
        }

        const ordersCount = Number(candidate.lifetime_orders || 0);
        const isBuyer = Boolean(candidate.force_buyer) || ordersCount > 0 || (cleanPhone10 && buyerPhoneSet.has(cleanPhone10));
        const hasVerifiedFlag =
          Boolean(candidate.force_verified) ||
          ['verified_automatic', 'verified_admin'].includes(candidate.gst_verification_status);
        const isVerified = !isBuyer && hasVerifiedFlag;
        const isRegistered = !isBuyer && !isVerified;

        if (exclude_groups.includes('buyer_epc') && isBuyer) { excludedCount++; return; }
        if (exclude_groups.includes('verified_epc') && isVerified) { excludedCount++; return; }
        if (exclude_groups.includes('registered_epc') && isRegistered) { excludedCount++; return; }

        if (!import_batch_id && (hasAnyEpcGroup || isLegacySegmentOnlyMode)) {
          let isIncluded = false;
          if (epc_groups.buyer_epc && isBuyer) isIncluded = true;
          if (epc_groups.verified_epc && isVerified) isIncluded = true;
          if (epc_groups.registered_epc && isRegistered) isIncluded = true;
          if (!isIncluded) return;
        }

        const lastOrd = cleanPhone10 ? buyerLastOrderMap.get(cleanPhone10) : null;
        if (purchase_activity === 'never_purchased' && isBuyer) { excludedCount++; return; }
        if (purchase_activity === 'active_buyer' && (!isBuyer || (lastOrd && lastOrd < cutoffDate))) { excludedCount++; return; }
        if (purchase_activity === 'inactive_buyer' && (!isBuyer || (lastOrd && lastOrd >= cutoffDate))) { excludedCount++; return; }
        if (last_order_days_condition === 'within' && (!isBuyer || (lastOrd && lastOrd < cutoffDate))) { excludedCount++; return; }
        if (last_order_days_condition === 'more_than' && (!isBuyer || (lastOrd && lastOrd >= cutoffDate))) { excludedCount++; return; }

        const hasValidEmail = isValidEmail(cleanEmail);
        const hasValidPhone = cleanPhone10.length >= 10;
        if (channel === 'email' && !hasValidEmail) { excludedCount++; return; }
        if (channel === 'whatsapp' && !hasValidPhone) { excludedCount++; return; }
        if (!hasValidEmail && !hasValidPhone) { excludedCount++; return; }

        if (hasValidEmail) {
          dedupContactSet.add(`e:${cleanEmail}`);
          seenEmails.add(cleanEmail);
          emailConsentedCount++;
        }
        if (hasValidPhone) {
          dedupContactSet.add(`p:${cleanPhone10}`);
          seenPhones.add(cleanPhone10);
          whatsappConsentedCount++;
        }
        leadSourceCount++;

        const epcTier = isBuyer ? 'Buyer EPC' : isVerified ? 'Verified EPC' : 'Registered EPC';
        if (isBuyer) tierBreakdown.buyer_epc++;
        else if (isVerified) tierBreakdown.verified_epc++;
        else tierBreakdown.registered_epc++;

        const candRegDate = candidate.gstin_registered_at || candidate.gst_registration_date || null;
        const verifiedExperience = candidate.verified_epc_subtype || (isVerified
          ? (candRegDate ? ((Date.now() - new Date(candRegDate).getTime()) >= dynamicExperiencedDays * 86400 * 1000 ? 'experienced' : 'new') : 'pending_gst_date')
          : null);

        if (verified_experience === 'experienced' || verified_experience === 'new') {
          if (!isVerified || verifiedExperience !== verified_experience) {
            excludedCount++;
            return;
          }
        }

        eligibleMap.set(candidate.key, {
          epc_id: candidate.epc_id || null,
          lead_id: candidate.lead_id || null,
          segment_id: null,
          segment_contact_id: null,
          custom_fields: candidate.custom_fields || {},
          source_type: candidate.source_type,
          epc_tier: epcTier,
          verified_experience: verifiedExperience,
          name: candidate.name || 'Solar EPC Partner',
          phone: rawPhone,
          email: cleanEmail,
          state_name: candidate.state_name || '',
          district_name: candidate.district_name || '',
          is_verified: isVerified,
          is_buyer: isBuyer,
          has_email_consent: hasValidEmail,
          has_whatsapp_consent: hasValidPhone,
          status: 'queued'
        });
      };

      for (const lead of leads) {
        ingestEpcCandidate({
          key: `lead_${String(lead._id)}`,
          epc_id: null,
          lead_id: lead._id,
          source_type: lead.lead_source === 'csv_dynamic_import' || lead.import_batch_id
            ? 'csv_import'
            : String(lead.lead_source || '').toLowerCase().includes('bde')
              ? 'bde_epc_lead'
              : 'website_lead',
          name: lead.company_name || lead.name || lead.contact_person || 'Solar Lead Partner',
          phone: lead.phone || lead.mobile_number || '',
          email: lead.email,
          stateIds: lead.state_id ? [lead.state_id] : [],
          state_name: lead.state_name || '',
          districtIds: lead.district_id ? [lead.district_id] : [],
          district_name: lead.district_name || '',
          cluster_name: lead.cluster_name || '',
          cluster_code: lead.cluster_code || '',
          gst_number: lead.gst_number,
          gst_verification_status: lead.gst_verification_status,
          lifetime_orders: lead.lifetime_orders,
          marketing_consent: lead.marketing_consent,
          group_ids: lead.group_ids,
          group_names: lead.group_names,
          kit_capacity_kw: lead.kit_capacity_kw,
          custom_fields: {
            ...(lead.custom_attributes && typeof lead.custom_attributes === 'object' ? lead.custom_attributes : {}),
            upload_source: lead.lead_source || lead.source || 'website_lead',
            group_name: (Array.isArray(lead.group_names) && lead.group_names[0]) || '',
            group_title: (Array.isArray(lead.group_names) && lead.group_names[0]) || '',
            state: lead.state_name || '',
            district: lead.district_name || '',
            cluster_name: lead.cluster_name || '',
            gst_number: lead.gst_number || '',
            kit_capacity_kw: lead.kit_capacity_kw ?? ''
          }
        });
      }

      for (const comp of adminEpcCompanies) {
        const resolvedStateName =
          comp.state_name ||
          (Array.isArray(comp.working_states) && comp.working_states[0]
            ? geoStateByIdMap.get(String(comp.working_states[0])) || ''
            : '');
        ingestEpcCandidate({
          key: `epc_comp_${String(comp._id)}`,
          epc_id: comp._id,
          lead_id: null,
          source_type: 'epc_company',
          name: comp.name || comp.contact_person || 'Uploaded EPC Partner',
          phone: comp.mobile_number || '',
          email: comp.email,
          stateIds: comp.working_states || [],
          state_name: resolvedStateName,
          districtIds: comp.district_id ? [comp.district_id] : [],
          district_name: comp.district_name || '',
          cluster_name: comp.cluster_name || '',
          cluster_code: comp.cluster_code || '',
          pincode: comp.pincode || '',
          location_category: comp.location_category || '',
          gst_number: comp.gst_number,
          force_buyer: comp.epc_type_code === 'buyer',
          force_verified: comp.epc_type_code === 'verified_epc' || comp.source === 'verified' || /verified/i.test(String(comp.epc_type || '')),
          marketing_consent: true,
          group_ids: comp.group_ids,
          group_names: comp.group_names,
          kit_capacity_kw: comp.kit_capacity_kw,
          custom_fields: { upload_source: comp.source || 'admin_upload' }
        });
      }

      for (const lm of convertedMarketingLeads) {
        if (cleanLeadSources.length > 0) {
          const lmSrc = String(lm.lead_source || '').toLowerCase();
          const hasMatch = cleanLeadSources.some((s) => {
            const sl = s.toLowerCase();
            return sl === 'lead_marketing_converted_epc' || sl === lmSrc;
          });
          if (!hasMatch) continue;
        }
        ingestEpcCandidate({
          key: `lm_epc_${String(lm._id)}`,
          epc_id: lm.milestones?.epc_registered?.epc_account_id || null,
          lead_id: lm._id,
          source_type: 'converted_lead',
          name: lm.company_name || lm.contact_person || 'Converted EPC Partner',
          phone: lm.mobile_number || '',
          email: lm.email,
          stateIds: lm.state_id ? [lm.state_id] : [],
          state_name: lm.state_name || '',
          districtIds: lm.district_id ? [lm.district_id] : [],
          district_name: lm.district_name || '',
          cluster_name: lm.cluster_name || '',
          cluster_code: lm.cluster_code || '',
          pincode: lm.pincode || '',
          location_category: lm.location_category || '',
          gst_number: lm.gst_number,
          force_buyer: Boolean(lm.milestones?.epc_sales_converted?.has_order),
          force_verified: Boolean(lm.milestones?.epc_registered?.gst_verified === true),
          lifetime_orders: lm.milestones?.epc_sales_converted?.total_orders || 0,
          marketing_consent: true,
          group_ids: lm.group_ids,
          group_names: lm.group_names,
          subgroup_names: lm.subgroup_names,
          kit_capacity_kw: lm.kit_capacity_kw
        });
      }
    }
  }

  // 3. Resolve Selected Segment Group Leads (reconciling already-verified EPCs out first)
  const segmentRecipients = [];
  const segmentBreakdown = {};

  if (validSegmentIds.length > 0) {
    await reconcileSegmentLeadsWithVerifiedEpcs(validSegmentIds);

    const segQuery = {
      segment_id: { $in: validSegmentIds },
      deleted_at: null,
      promotion_status: { $ne: 'promoted_to_verified_epc' }
    };

    const [segContacts, segMetaDocs] = await Promise.all([
      MarketingSegmentContact.find(segQuery).lean(),
      MarketingSegment.find({ _id: { $in: validSegmentIds } }).select('_id name').lean().catch(() => [])
    ]);
    const segNameById = new Map((segMetaDocs || []).map((sm) => [String(sm._id), String(sm.name || '').trim()]));
    const cleanStateFilter = String(segment_state_filter || '').trim();
    const cleanClusterFilter = String(segment_cluster_filter || '').trim();
    const cleanDistrictFilter = String(segment_district_filter || '').trim();

    for (const contact of segContacts) {
      const cState = contact.state || contact.dynamic_fields?.state || contact.dynamic_fields?.state_name || '';
      const cCluster = contact.cluster_name || contact.cluster_code || '';
      const cDistrict = contact.district || contact.dynamic_fields?.district || contact.dynamic_fields?.district_name || contact.dynamic_fields?.city || '';

      if (cleanStateFilter && !matchesCaseInsensitive(cState, cleanStateFilter)) {
        excludedCount++;
        continue;
      }
      if (cleanClusterFilter && !matchesCaseInsensitive(contact.cluster_name, cleanClusterFilter) && !matchesCaseInsensitive(contact.cluster_code, cleanClusterFilter)) {
        excludedCount++;
        continue;
      }
      if (cleanDistrictFilter && !matchesCaseInsensitive(cDistrict, cleanDistrictFilter)) {
        excludedCount++;
        continue;
      }

      if (!matchesGroupTokens(contact, groupTokens)) {
        excludedCount++;
        continue;
      }

      const cleanEmail = normalizeEmail(contact.email);
      const cleanPhone10 = normalizePhone10(contact.phone_normalized || contact.phone);

      if (!matchesSelectedFilter(cleanEmail, cleanPhone10)) {
        excludedCount++;
        continue;
      }

      if ((cleanEmail && unsubscribedEmailSet.has(cleanEmail)) || (cleanPhone10 && unsubscribedPhoneSet.has(cleanPhone10))) {
        excludedCount++;
        unsubscribedSkipped++;
        continue;
      }

      if (channel === 'email' && !isValidEmail(cleanEmail)) { excludedCount++; continue; }
      if (channel === 'whatsapp' && !cleanPhone10) { excludedCount++; continue; }
      if (!isValidEmail(cleanEmail) && !cleanPhone10) { excludedCount++; continue; }

      // Deduplicate against selected EPCs, leads, and other selected segments
      if (
        (cleanEmail && (dedupContactSet.has(`e:${cleanEmail}`) || seenEmails.has(cleanEmail))) ||
        (cleanPhone10 && (dedupContactSet.has(`p:${cleanPhone10}`) || seenPhones.has(cleanPhone10)))
      ) {
        excludedCount++;
        continue;
      }

      if (cleanEmail) seenEmails.add(cleanEmail);
      if (cleanPhone10) seenPhones.add(cleanPhone10);
      if (isValidEmail(cleanEmail)) emailConsentedCount++;
      if (cleanPhone10) whatsappConsentedCount++;

      const segIdStr = String(contact.segment_id);
      const segName = segNameById.get(segIdStr) || '';
      const rawDyn = (contact.dynamic_fields && typeof contact.dynamic_fields === 'object' && !Array.isArray(contact.dynamic_fields))
        ? contact.dynamic_fields
        : {};
      segmentBreakdown[segIdStr] = (segmentBreakdown[segIdStr] || 0) + 1;

      segmentRecipients.push({
        epc_id: null,
        lead_id: null,
        source_type: 'segment',
        epc_tier: 'Segment Contact',
        segment_id: contact.segment_id,
        segment_contact_id: contact._id,
        custom_fields: {
          ...rawDyn,
          group_name: segName || rawDyn.group_name || '',
          group_title: segName || rawDyn.group_title || '',
          segment_name: segName,
          state: cState,
          state_name: cState,
          district: cDistrict,
          district_name: cDistrict,
          cluster_name: contact.cluster_name || '',
          cluster_code: contact.cluster_code || '',
          kit_capacity_kw: contact.kit_capacity_kw ?? rawDyn.kit_capacity_kw ?? ''
        },
        name: contact.name || contact.dynamic_fields?.name || contact.dynamic_fields?.company || 'Solar Partner',
        phone: cleanPhone10 || contact.phone || '',
        email: cleanEmail || '',
        state_name: cState,
        district_name: cDistrict,
        is_verified: false,
        is_buyer: false,
        has_email_consent: Boolean(isValidEmail(cleanEmail)),
        has_whatsapp_consent: Boolean(cleanPhone10),
        status: 'queued'
      });
    }
  }

  const baseRecipients = Array.from(eligibleMap.values());
  let allRecipients = [...baseRecipients, ...segmentRecipients];

  if (audience_search && String(audience_search).trim()) {
    const q = String(audience_search).trim().toLowerCase();
    allRecipients = allRecipients.filter((r) =>
      [r.name, r.email, r.phone, r.state_name, r.district_name, r.epc_tier, r.source_type]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }

  const uncappedTotal = allRecipients.length;
  const parsedLimit = recipient_limit !== null && recipient_limit !== '' ? parseInt(recipient_limit, 10) : null;
  const recipients = (parsedLimit && parsedLimit > 0)
    ? allRecipients.slice(0, parsedLimit)
    : allRecipients;
  const previewOnly = Boolean(inputConfig.previewOnly);

  return {
    total_eligible: recipients.length,
    deduplicatedTotal: recipients.length,
    uncapped_total: uncappedTotal,
    epcCount: baseRecipients.length - leadSourceCount,
    segmentCount: segmentRecipients.length,
    segment_breakdown: segmentBreakdown,
    tier_breakdown: tierBreakdown,
    total_excluded: excludedCount,
    unsubscribed_skipped: unsubscribedSkipped,
    consent_skipped: consentSkipped,
    sample_preview: recipients.slice(0, 500),
    recipients: previewOnly ? [] : recipients,
    source_breakdown: {
      epc_accounts: baseRecipients.length - leadSourceCount,
      leads_and_imports: leadSourceCount,
      segment_groups: segmentRecipients.length
    },
    consent_breakdown: {
      email_consented: emailConsentedCount,
      whatsapp_consented: whatsappConsentedCount
    },
    industry_breakdown: {
      all: recipients.length,
      solar_pv: solarPvCount,
      solar_agri: solarAgriCount,
      commercial: commercialCount,
      solar_ev: solarEvCount,
      energy_storage: energyStorageCount
    }
  };
};

module.exports = {
  resolveAudience,
  escapeRegex,
  CONVERTED_EPC_LEAD_MATCH,
  isConvertedEpcLead,
  normalizeGroupTokenSet,
  matchesGroupTokens,
  warmAudienceSnapshots,
  invalidateAudienceSnapshotCache,
  invalidateUnsubscribeCache
};
