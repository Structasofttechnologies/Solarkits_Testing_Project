const mongoose = require('mongoose');
const NodeCache = require('node-cache');
const {
  FranchiseeCluster,
  WarehouseComboKit,
  KitClusterAuthorization
} = require('../../models/india_solarshop_db');
const {
  WarehouseClusterMapping,
  WarehouseKitActivation
} = require('../../models/core_db');
const { CompanyWarehouse } = require('../../../warehouse-panel/models/company_warehouse_db');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { normalizeGeoName } = require('../../../../utils/geoNormalize.util');

const clusterAuthCache = new NodeCache({ stdTTL: 60, checkperiod: 30, useClones: false });
const flushClusterAuthCache = () => {
  try { clusterAuthCache.flushAll(); } catch {}
};

/**
 * 1. GET /filter-options
 * Returns cascading filter masters: States (with active clusters),
 * Franchise Clusters, and associated Districts (projected aggregations + 60s cache).
 */
exports.get_filter_options = async (req, res) => {
  try {
    const cached = clusterAuthCache.get('filter_options');
    if (cached && req.query.fresh !== '1') {
      return res.status(200).json({ status: 'success', data: cached, cached: true });
    }

    const [states, clusters, districts, mappings, companyWarehouses] = await Promise.all([
      GeoLevel1.aggregate([
        {
          $match: {
            $and: [
              { $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] },
              { $or: [{ is_active: true }, { is_active: { $exists: false } }] }
            ]
          }
        },
        { $sort: { name: 1 } },
        { $project: { _id: 1, name: 1, iso2: 1 } }
      ]),

      FranchiseeCluster.aggregate([
        {
          $match: {
            deleted_at: null,
            $or: [{ is_active: true }, { is_active: { $exists: false } }]
          }
        },
        { $sort: { cluster_code: 1, cluster_name: 1 } },
        {
          $project: {
            _id: 1, cluster_code: 1, cluster_name: 1, state_id: 1,
            state_name: 1, district_ids: 1, district_names: 1, status: 1, color_code: 1
          }
        }
      ]),

      GeoLevel2.aggregate([
        {
          $match: {
            deleted_at: null,
            $or: [{ is_active: true }, { is_active: { $exists: false } }]
          }
        },
        { $project: { _id: 1, name: 1, level_1: 1, cluster: 1 } }
      ]),

      WarehouseClusterMapping.aggregate([
        { $match: { status: 'Active', deleted_at: null } },
        { $project: { warehouse_id: 1, warehouse_code: 1, warehouse_name: 1, states: 1, franchise_cluster_ids: 1 } }
      ]),

      CompanyWarehouse.aggregate([
        { $match: { is_active: true, deleted_at: null } },
        { $project: { _id: 1, warehouse_code: 1, warehouse_name: 1, name: 1 } }
      ])
    ]);

    // Build lookup of CompanyWarehouses by _id and warehouse_code
    const cwById = new Map();
    const cwByCode = new Map();
    companyWarehouses.forEach(cw => {
      const idStr = cw._id.toString();
      cwById.set(idStr, cw);
      if (cw.warehouse_code) {
        cwByCode.set(cw.warehouse_code.trim().toUpperCase(), cw);
      }
    });

    const activeClusterIdSet = new Set(clusters.map(c => c._id.toString()));
    const clusterToWarehouseIds = new Map();
    const warehouseMap = new Map();

    mappings.forEach(m => {
      const cwDoc =
        (m.warehouse_id && cwById.get(m.warehouse_id.toString())) ||
        (m.warehouse_code && cwByCode.get(m.warehouse_code.trim().toUpperCase())) ||
        null;

      const whId = (cwDoc?._id || m.warehouse_id)?.toString();
      if (!whId) return;

      const whCode = cwDoc?.warehouse_code || m.warehouse_code || '';
      const whName = cwDoc?.warehouse_name || cwDoc?.name || m.warehouse_name || whCode || 'Warehouse';

      if (!warehouseMap.has(whId)) {
        warehouseMap.set(whId, {
          id: whId,
          warehouse_id: whId,
          warehouse_code: whCode,
          warehouse_name: whName,
          states: new Set(),
          franchise_cluster_ids: new Set()
        });
      }
      const whEntry = warehouseMap.get(whId);

      (m.states || []).forEach(st => {
        if (st && typeof st === 'string') whEntry.states.add(st.trim());
      });

      (m.franchise_cluster_ids || []).forEach(fcId => {
        const fcIdStr = fcId?.toString();
        if (!fcIdStr || !activeClusterIdSet.has(fcIdStr)) return;
        whEntry.franchise_cluster_ids.add(fcIdStr);
        if (!clusterToWarehouseIds.has(fcIdStr)) {
          clusterToWarehouseIds.set(fcIdStr, new Set());
        }
        clusterToWarehouseIds.get(fcIdStr).add(whId);
      });
    });

    // Map clusters by state name / state id
    const clustersByStateName = {};
    const clustersByStateId = {};
    const allClustersFormatted = [];

    clusters.forEach(fc => {
      const stateNameKey = (fc.state_name || '').trim().toLowerCase();
      const stateIdKey = fc.state_id ? fc.state_id.toString() : '';
      const fcIdStr = fc._id.toString();
      const whIds = Array.from(clusterToWarehouseIds.get(fcIdStr) || []);

      // Ensure warehouse entry also carries the state_name of its mapped active clusters
      whIds.forEach(whId => {
        const whEntry = warehouseMap.get(whId);
        if (whEntry && fc.state_name) {
          whEntry.states.add(fc.state_name.trim());
        }
      });

      const normalizedDistricts = Array.from(
        new Set((fc.district_names || []).map((dn) => normalizeGeoName(dn)).filter(Boolean))
      );
      const fcData = {
        id: fcIdStr,
        cluster_id: fcIdStr,
        cluster_code: fc.cluster_code,
        cluster_name: normalizeGeoName(fc.cluster_name),
        state_id: fc.state_id ? fc.state_id.toString() : null,
        state_name: normalizeGeoName(fc.state_name),
        district_ids: (fc.district_ids || []).map(id => id.toString()),
        district_names: normalizedDistricts,
        district_count: normalizedDistricts.length || (fc.district_ids || []).length,
        warehouse_ids: whIds,
        status: fc.status || 'available',
        color_code: fc.color_code || '#2563eb'
      };

      allClustersFormatted.push(fcData);

      if (stateNameKey) {
        if (!clustersByStateName[stateNameKey]) clustersByStateName[stateNameKey] = [];
        clustersByStateName[stateNameKey].push(fcData);
      }
      if (stateIdKey) {
        if (!clustersByStateId[stateIdKey]) clustersByStateId[stateIdKey] = [];
        clustersByStateId[stateIdKey].push(fcData);
      }
    });

    const formattedWarehouses = Array.from(warehouseMap.values())
      .map(w => ({
        id: w.id,
        warehouse_id: w.warehouse_id,
        warehouse_code: w.warehouse_code,
        warehouse_name: w.warehouse_name,
        states: Array.from(new Set(Array.from(w.states).map((st) => normalizeGeoName(st)).filter(Boolean))),
        franchise_cluster_ids: Array.from(w.franchise_cluster_ids)
      }))
      .sort((a, b) => (a.warehouse_code || a.warehouse_name).localeCompare(b.warehouse_code || b.warehouse_name));

    // Format states and filter only those with active franchise clusters
    const formattedStates = states.map(s => {
      const sName = normalizeGeoName((s.name || '').trim());
      const sKey = sName.toLowerCase();
      const sIdKey = s._id.toString();
      const stateClusters = clustersByStateName[sKey] || clustersByStateId[sIdKey] || [];

      return {
        id: s._id.toString(),
        name: sName,
        iso2: s.iso2 || '',
        clusters: stateClusters,
        cluster_count: stateClusters.length
      };
    }).filter(s => s.cluster_count > 0);

    const payload = {
      warehouses: formattedWarehouses,
      states: formattedStates,
      clusters: allClustersFormatted,
      districts: districts.map(d => ({
        id: d._id.toString(),
        name: normalizeGeoName(d.name),
        state_id: d.level_1 ? d.level_1.toString() : null,
        cluster_id: d.cluster ? d.cluster.toString() : null
      }))
    };
    clusterAuthCache.set('filter_options', payload);

    return res.status(200).json({
      status: 'success',
      data: payload
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in get_filter_options:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * 2. GET /cluster-kits
 * Resolves active warehouse kits for the selected State & Franchise Cluster,
 * and attaches their KitClusterAuthorization visibility state (ON / OFF).
 */
exports.get_cluster_kits = async (req, res) => {
  try {
    const { state_id, state_name, cluster_id, district_id, warehouse_id } = req.query;

    if (!cluster_id && !state_name && !state_id) {
      return res.status(400).json({
        status: 'error',
        message: 'At least cluster_id or state_name/state_id is required'
      });
    }

    let resolvedStateName = state_name || '';
    if (!resolvedStateName && state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      const stDoc = await GeoLevel1.findById(state_id).lean();
      if (stDoc) resolvedStateName = stDoc.name;
    }

    const isAllClusters = !cluster_id || String(cluster_id).toLowerCase() === 'all';
    if (isAllClusters && !resolvedStateName && !state_id) {
      return res.status(400).json({
        status: 'error',
        message: 'At least cluster_id or state_name/state_id is required'
      });
    }

    // Resolve target clusters when "All Clusters" is selected
    let targetClusters = [];
    if (isAllClusters && resolvedStateName) {
      const stateClusterDocs = await FranchiseeCluster.find({
        deleted_at: null,
        $or: [{ is_active: true }, { is_active: { $exists: false } }],
        state_name: { $regex: new RegExp(`^${resolvedStateName.trim()}$`, 'i') }
      }).select('_id cluster_code cluster_name state_id state_name').lean();

      if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) {
        const whMappings = await WarehouseClusterMapping.find({
          status: 'Active',
          deleted_at: null,
          warehouse_id: new mongoose.Types.ObjectId(warehouse_id)
        }).select('franchise_cluster_ids').lean();
        const mappedClusterSet = new Set();
        whMappings.forEach(m => (m.franchise_cluster_ids || []).forEach(id => mappedClusterSet.add(id.toString())));
        targetClusters = mappedClusterSet.size > 0
          ? stateClusterDocs.filter(c => mappedClusterSet.has(c._id.toString()))
          : stateClusterDocs;
      } else {
        targetClusters = stateClusterDocs;
      }
    }

    // 1. Find mapped fulfillment warehouses for this cluster or state
    let mappingQuery = { status: 'Active', deleted_at: null };
    let candidateMappings = [];

    if (!isAllClusters && mongoose.Types.ObjectId.isValid(cluster_id)) {
      candidateMappings = await WarehouseClusterMapping.find({
        ...mappingQuery,
        franchise_cluster_ids: new mongoose.Types.ObjectId(cluster_id)
      }).lean();
    } else if (isAllClusters && targetClusters.length > 0) {
      candidateMappings = await WarehouseClusterMapping.find({
        ...mappingQuery,
        franchise_cluster_ids: { $in: targetClusters.map(c => c._id) }
      }).lean();
    }

    // Fallback to state level mapping if no specific cluster mapping found
    if (candidateMappings.length === 0 && resolvedStateName) {
      candidateMappings = await WarehouseClusterMapping.find({
        ...mappingQuery,
        states: { $regex: new RegExp(`^${resolvedStateName.trim()}$`, 'i') }
      }).lean();
    }

    // If still no mappings, look up all active company warehouses in that state
    let warehouseIds = [];
    const warehouseInfoMap = {};

    if (candidateMappings.length > 0) {
      candidateMappings.forEach(m => {
        if (m.warehouse_id) {
          const wIdStr = m.warehouse_id.toString();
          warehouseIds.push(m.warehouse_id);
          warehouseInfoMap[wIdStr] = {
            id: wIdStr,
            code: m.warehouse_code,
            name: m.warehouse_name
          };
        }
      });
    }

    // Also include company warehouses that have the warehouse_code from candidateMappings
    const mappingCodes = candidateMappings.map(m => m.warehouse_code).filter(Boolean);
    if (mappingCodes.length > 0) {
      const cwDocs = await CompanyWarehouse.find({
        warehouse_code: { $in: mappingCodes },
        deleted_at: null
      }).lean();

      cwDocs.forEach(cw => {
        const cwIdStr = cw._id.toString();
        warehouseIds.push(cw._id);
        warehouseInfoMap[cwIdStr] = {
          id: cwIdStr,
          code: cw.warehouse_code,
          name: cw.warehouse_name || cw.name || cw.warehouse_code
        };
      });
    }

    // Ensure unique ObjectId instances (optionally filtered to a specific warehouse_id)
    let uniqueWhIdStrings = Array.from(new Set(warehouseIds.map(id => id.toString())));
    if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) {
      const targetWhStr = warehouse_id.toString();
      uniqueWhIdStrings = uniqueWhIdStrings.filter(id => id === targetWhStr);
      // Clean warehouseInfoMap to only the selected warehouse
      Object.keys(warehouseInfoMap).forEach(k => {
        if (k !== targetWhStr) delete warehouseInfoMap[k];
      });
    }
    const uniqueWhIds = uniqueWhIdStrings.map(id => new mongoose.Types.ObjectId(id));

    if (uniqueWhIds.length === 0) {
      return res.status(200).json({
        status: 'success',
        data: {
          kits: [],
          warehouses: [],
          total_count: 0,
          authorized_count: 0,
          restricted_count: 0,
          message: 'No fulfillment warehouses mapped to this cluster/state.'
        }
      });
    }

    // 2. Aggregate unique activated kits & their warehouses directly in MongoDB
    const activationAgg = await WarehouseKitActivation.aggregate([
      {
        $match: {
          warehouse_id: { $in: uniqueWhIds },
          is_combokit_active: true,
          is_active: true,
          deleted_at: null
        }
      },
      {
        $group: {
          _id: '$combo_kit_id',
          warehouse_ids: { $addToSet: '$warehouse_id' }
        }
      }
    ]);

    if (!activationAgg || activationAgg.length === 0) {
      return res.status(200).json({
        status: 'success',
        data: {
          kits: [],
          warehouses: Object.values(warehouseInfoMap),
          total_count: 0,
          authorized_count: 0,
          restricted_count: 0,
          message: 'Warehouses are mapped, but no kits are currently activated under Warehouse Kit Activations.'
        }
      });
    }

    const kitWarehousesMap = new Map();
    const activatedKitIdSet = new Set();
    activationAgg.forEach(row => {
      const kIdStr = (row._id?._id || row._id)?.toString();
      if (!kIdStr) return;
      activatedKitIdSet.add(kIdStr);
      kitWarehousesMap.set(
        kIdStr,
        (row.warehouse_ids || []).map(w => w?.toString()).filter(Boolean)
      );
    });
    const activatedKitObjectIds = Array.from(activatedKitIdSet)
      .filter(id => mongoose.Types.ObjectId.isValid(id))
      .map(id => new mongoose.Types.ObjectId(id));

    // 3. Run Kit Blueprint lookup + projected Auth lookup IN PARALLEL (no history[] bloat!)
    const CoreComboKit = require('../../../solarshop-india/models/india_core_db/combo_kits.schema');

    let authQuery = { deleted_at: null };
    if (!isAllClusters && mongoose.Types.ObjectId.isValid(cluster_id)) {
      authQuery.cluster_id = new mongoose.Types.ObjectId(cluster_id);
    } else if (isAllClusters && targetClusters.length > 0) {
      authQuery.cluster_id = { $in: targetClusters.map(c => c._id) };
    }
    const hasDistrictFilter = Boolean(!isAllClusters && district_id && mongoose.Types.ObjectId.isValid(district_id));
    if (hasDistrictFilter) {
      authQuery.$or = [
        { district_id: new mongoose.Types.ObjectId(district_id) },
        { district_id: null }
      ];
    } else {
      authQuery.district_id = null;
    }

    const kitProjection = {
      _id: 1, kit_name: 1, name: 1, kit_code: 1, sku_code: 1, capacity: 1, capacity_kw: 1,
      system_type: 1, project_range: 1, projectRange: 1, kit_image: 1, image: 1,
      base_price_cached: 1, base_price: 1, selling_price_cached: 1, price: 1,
      order_quantities: 1, loose_moq: 1, bulk_po_quantities: 1
    };

    const [shopKits, coreKits, authDocs] = await Promise.all([
      WarehouseComboKit.find({ _id: { $in: activatedKitObjectIds }, deleted_at: null }).select(kitProjection).lean().catch(() => []),
      CoreComboKit.find({ _id: { $in: activatedKitObjectIds }, deleted_at: null }).select(kitProjection).lean().catch(() => []),
      KitClusterAuthorization.aggregate([
        { $match: { ...authQuery, combo_kit_id: { $in: activatedKitObjectIds } } },
        { $project: { _id: 1, cluster_id: 1, combo_kit_id: 1, district_id: 1, is_authorized: 1, notes: 1, updated_at: 1 } }
      ])
    ]);

    const kitMap = new Map();
    [...shopKits, ...coreKits].forEach(k => {
      if (k && k._id) {
        kitMap.set(k._id.toString(), k);
      }
    });

    const authMap = new Map();
    const authByKitCluster = new Map();
    if (isAllClusters) {
      authDocs.forEach(ad => {
        const kIdStr = ad.combo_kit_id?.toString();
        const cIdStr = ad.cluster_id?.toString();
        if (!kIdStr || !cIdStr) return;
        if (!authByKitCluster.has(kIdStr)) authByKitCluster.set(kIdStr, new Map());
        authByKitCluster.get(kIdStr).set(cIdStr, ad);
      });
    } else {
      // Apply cluster-level defaults first, then district-level overrides if district_id is filtered
      authDocs
        .filter(ad => !ad.district_id)
        .forEach(ad => {
          const kIdStr = ad.combo_kit_id?.toString();
          if (kIdStr) authMap.set(kIdStr, ad);
        });
      if (hasDistrictFilter) {
        authDocs
          .filter(ad => ad.district_id && ad.district_id.toString() === district_id.toString())
          .forEach(ad => {
            const kIdStr = ad.combo_kit_id?.toString();
            if (kIdStr) authMap.set(kIdStr, ad);
          });
      }
    }

    // 5. Build enriched list of kits with live toggle state
    let authorizedCount = 0;
    let restrictedCount = 0;

    const enrichedKits = Array.from(activatedKitIdSet).map(kitIdStr => {
      const kitDoc = kitMap.get(kitIdStr) || {};
      const authDoc = authMap.get(kitIdStr);

      let isAuthorized = true;
      let clusterScopeSummary = null;
      if (isAllClusters && targetClusters.length > 0) {
        const perCluster = authByKitCluster.get(kitIdStr) || new Map();
        let onCount = 0;
        let offCount = 0;
        targetClusters.forEach(tc => {
          const rec = perCluster.get(tc._id.toString());
          const st = rec ? Boolean(rec.is_authorized) : true;
          if (st) onCount++;
          else offCount++;
        });
        isAuthorized = onCount > 0;
        clusterScopeSummary = {
          total_clusters: targetClusters.length,
          authorized_clusters: onCount,
          restricted_clusters: offCount,
          all_authorized: offCount === 0,
          all_restricted: onCount === 0
        };
      } else {
        // Default: If active in warehouse and no explicit suppression, it is AUTHORIZED (true)
        isAuthorized = authDoc ? Boolean(authDoc.is_authorized) : true;
      }
      if (isAuthorized) authorizedCount++;
      else restrictedCount++;

      // Find which warehouses activate this kit (from pre-grouped MongoDB aggregation)
      const activatingWhs = (kitWarehousesMap.get(kitIdStr) || []).map(wIdStr =>
        warehouseInfoMap[wIdStr] || { id: wIdStr, code: 'WH', name: 'Warehouse' }
      );

      return {
        id: kitIdStr,
        combo_kit_id: kitIdStr,
        kit_name: kitDoc.kit_name || kitDoc.name || 'Solar Combo Kit',
        kit_code: kitDoc.kit_code || kitDoc.sku_code || 'KIT-DCR',
        capacity: kitDoc.capacity || kitDoc.capacity_kw || 1,
        capacity_kw: kitDoc.capacity_kw || kitDoc.capacity || 1,
        system_type: kitDoc.system_type || 'On-Grid',
        project_range: kitDoc.project_range || kitDoc.projectRange || 'Residential',
        image: kitDoc.kit_image || kitDoc.image || null,
        base_price: kitDoc.base_price_cached || kitDoc.base_price || 0,
        selling_price: kitDoc.selling_price_cached || kitDoc.price || kitDoc.base_price_cached || 0,
        order_quantities: Array.isArray(kitDoc.order_quantities) ? kitDoc.order_quantities : [],
        loose_moq: kitDoc.loose_moq ?? (Array.isArray(kitDoc.order_quantities) ? kitDoc.order_quantities[0] : null) ?? null,
        bulk_po_quantities: Array.isArray(kitDoc.bulk_po_quantities) && kitDoc.bulk_po_quantities.length > 0
          ? kitDoc.bulk_po_quantities
          : (Array.isArray(kitDoc.order_quantities) ? kitDoc.order_quantities.slice(1) : []),
        warehouses: activatingWhs,
        is_authorized: isAuthorized,
        cluster_scope_summary: clusterScopeSummary,
        auth_rule_id: authDoc?._id?.toString() || null,
        notes: authDoc?.notes || null,
        updated_at: authDoc?.updated_at || null
      };
    });

    return res.status(200).json({
      status: 'success',
      data: {
        kits: enrichedKits,
        warehouses: Object.values(warehouseInfoMap),
        is_all_clusters: isAllClusters,
        cluster_count: isAllClusters ? targetClusters.length : 1,
        total_count: enrichedKits.length,
        authorized_count: authorizedCount,
        restricted_count: restrictedCount
      }
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in get_cluster_kits:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

async function resolveTargetClustersForBulk({ cluster_ids, state_name, warehouse_id }) {
  if (Array.isArray(cluster_ids) && cluster_ids.length > 0) {
    const validIds = cluster_ids.filter(id => mongoose.Types.ObjectId.isValid(id)).map(id => new mongoose.Types.ObjectId(id));
    if (validIds.length > 0) {
      return FranchiseeCluster.find({ _id: { $in: validIds }, deleted_at: null }).lean();
    }
  }
  const query = { deleted_at: null, $or: [{ is_active: true }, { is_active: { $exists: false } }] };
  if (state_name) query.state_name = { $regex: new RegExp(`^${String(state_name).trim()}$`, 'i') };
  const stateDocs = await FranchiseeCluster.find(query).lean();
  if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) {
    const whMaps = await WarehouseClusterMapping.find({
      status: 'Active',
      deleted_at: null,
      warehouse_id: new mongoose.Types.ObjectId(warehouse_id)
    }).select('franchise_cluster_ids').lean();
    const mappedSet = new Set();
    whMaps.forEach(m => (m.franchise_cluster_ids || []).forEach(id => mappedSet.add(id.toString())));
    return mappedSet.size > 0 ? stateDocs.filter(c => mappedSet.has(c._id.toString())) : stateDocs;
  }
  return stateDocs;
}

/**
 * 3. POST /toggle-auth
 * Toggles kit authorization (ON / OFF) for a given State & Franchise Cluster (or all clusters).
 */
exports.toggle_kit_auth = async (req, res) => {
  try {
    const {
      state_id,
      state_name,
      cluster_id,
      cluster_ids,
      apply_to_all_clusters,
      warehouse_id,
      cluster_code,
      cluster_name,
      district_id,
      district_name,
      combo_kit_id,
      is_authorized,
      notes
    } = req.body;

    const isAllMode = Boolean(apply_to_all_clusters) || String(cluster_id || '').toLowerCase() === 'all';
    if (!combo_kit_id || (!isAllMode && !cluster_id)) {
      return res.status(400).json({
        status: 'error',
        message: 'cluster_id (or apply_to_all_clusters) and combo_kit_id are required.'
      });
    }

    const targetKitId = new mongoose.Types.ObjectId(combo_kit_id);
    const targetDistrictId = !isAllMode && district_id && mongoose.Types.ObjectId.isValid(district_id)
      ? new mongoose.Types.ObjectId(district_id)
      : null;

    if (isAllMode) {
      const targetClusters = await resolveTargetClustersForBulk({ cluster_ids, state_name, warehouse_id });
      if (targetClusters.length === 0) {
        return res.status(400).json({ status: 'error', message: 'No active clusters found for this selection.' });
      }
      const ops = targetClusters.map(tc => ({
        updateOne: {
          filter: { cluster_id: tc._id, combo_kit_id: targetKitId, district_id: null, deleted_at: null },
          update: {
            $set: {
              state_id: tc.state_id || (state_id && mongoose.Types.ObjectId.isValid(state_id) ? new mongoose.Types.ObjectId(state_id) : null),
              state_name: tc.state_name || state_name || 'India',
              cluster_code: tc.cluster_code || 'CLU',
              cluster_name: tc.cluster_name || 'Franchise Cluster',
              district_name: null,
              is_authorized: Boolean(is_authorized),
              notes: notes || null,
              updated_by: req.user?._id || null
            }
          },
          upsert: true
        }
      }));
      await KitClusterAuthorization.bulkWrite(ops);
      flushClusterAuthCache();
      return res.status(200).json({
        status: 'success',
        message: `Kit ${is_authorized ? 'authorized (visible)' : 'deauthorized (hidden)'} across all ${targetClusters.length} clusters`,
        count: targetClusters.length
      });
    }

    const targetClusterId = new mongoose.Types.ObjectId(cluster_id);

    // Resolve Cluster details if missing
    let cCode = cluster_code;
    let cName = cluster_name;
    let sName = state_name;
    let sId = state_id && mongoose.Types.ObjectId.isValid(state_id) ? new mongoose.Types.ObjectId(state_id) : null;

    if (!cCode || !cName || !sName || !sId) {
      const cDoc = await FranchiseeCluster.findById(targetClusterId).lean();
      if (cDoc) {
        cCode = cCode || cDoc.cluster_code;
        cName = cName || cDoc.cluster_name;
        sName = sName || cDoc.state_name;
        sId = sId || (cDoc.state_id ? new mongoose.Types.ObjectId(cDoc.state_id) : null);
      }
    }

    if (!sId) {
      // Find state by name
      const sDoc = await GeoLevel1.findOne({ name: { $regex: new RegExp(`^${(sName || '').trim()}$`, 'i') } }).lean();
      if (sDoc) sId = sDoc._id;
    }

    const filter = {
      cluster_id: targetClusterId,
      combo_kit_id: targetKitId,
      district_id: targetDistrictId,
      deleted_at: null
    };

    const update = {
      $set: {
        state_id: sId,
        state_name: sName || 'India',
        cluster_code: cCode || 'CLU',
        cluster_name: cName || 'Franchise Cluster',
        district_name: district_name || null,
        is_authorized: Boolean(is_authorized),
        notes: notes || null,
        updated_by: req.user?._id || null
      }
    };

    const doc = await KitClusterAuthorization.findOneAndUpdate(
      filter,
      update,
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    flushClusterAuthCache();

    return res.status(200).json({
      status: 'success',
      message: `Kit ${is_authorized ? 'authorized (visible)' : 'deauthorized (hidden)'} for ${cName}`,
      data: doc
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in toggle_kit_auth:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * 4. POST /bulk-toggle-auth
 * Authorizes or deauthorizes all kits in a selected cluster (or all clusters in state/warehouse).
 */
exports.bulk_toggle_auth = async (req, res) => {
  try {
    const {
      state_id,
      state_name,
      cluster_id,
      cluster_ids,
      apply_to_all_clusters,
      warehouse_id,
      cluster_code,
      cluster_name,
      district_id,
      district_name,
      is_authorized,
      combo_kit_ids
    } = req.body;

    const isAllMode = Boolean(apply_to_all_clusters) || String(cluster_id || '').toLowerCase() === 'all';
    if (!isAllMode && !cluster_id) {
      return res.status(400).json({ status: 'error', message: 'cluster_id or apply_to_all_clusters is required.' });
    }

    if (isAllMode) {
      const targetClusters = await resolveTargetClustersForBulk({ cluster_ids, state_name, warehouse_id });
      if (targetClusters.length === 0) {
        return res.status(400).json({ status: 'error', message: 'No active clusters found for this selection.' });
      }
      const kitIds = Array.isArray(combo_kit_ids)
        ? combo_kit_ids.filter(id => mongoose.Types.ObjectId.isValid(id))
        : [];
      if (kitIds.length === 0) {
        return res.status(200).json({ status: 'success', message: 'No kits found to update.', count: 0 });
      }
      const ops = [];
      targetClusters.forEach(tc => {
        kitIds.forEach(kId => {
          ops.push({
            updateOne: {
              filter: { cluster_id: tc._id, combo_kit_id: new mongoose.Types.ObjectId(kId), district_id: null, deleted_at: null },
              update: {
                $set: {
                  state_id: tc.state_id || (state_id && mongoose.Types.ObjectId.isValid(state_id) ? new mongoose.Types.ObjectId(state_id) : null),
                  state_name: tc.state_name || state_name || 'India',
                  cluster_code: tc.cluster_code || 'CLU',
                  cluster_name: tc.cluster_name || 'Franchise Cluster',
                  district_name: null,
                  is_authorized: Boolean(is_authorized),
                  updated_by: req.user?._id || null
                }
              },
              upsert: true
            }
          });
        });
      });
      await KitClusterAuthorization.bulkWrite(ops);
      flushClusterAuthCache();
      return res.status(200).json({
        status: 'success',
        message: `Successfully set ${kitIds.length} kits to ${is_authorized ? 'Authorized' : 'Deauthorized'} across all ${targetClusters.length} clusters`,
        count: kitIds.length * targetClusters.length
      });
    }

    const targetClusterId = new mongoose.Types.ObjectId(cluster_id);
    let kitIds = Array.isArray(combo_kit_ids) && combo_kit_ids.length > 0 ? combo_kit_ids : [];

    // If combo_kit_ids not sent, resolve all activated kits for this cluster
    if (kitIds.length === 0) {
      const mappings = await WarehouseClusterMapping.find({
        status: 'Active',
        deleted_at: null,
        $or: [
          { franchise_cluster_ids: targetClusterId },
          { states: { $regex: new RegExp(`^${(state_name || '').trim()}$`, 'i') } }
        ]
      }).lean();

      const whIds = mappings.map(m => m.warehouse_id).filter(Boolean);
      const acts = await WarehouseKitActivation.find({
        warehouse_id: { $in: whIds },
        is_combokit_active: true,
        is_active: true,
        deleted_at: null
      }).lean();

      kitIds = Array.from(new Set(acts.map(a => (a.combo_kit_id?._id || a.combo_kit_id)?.toString()).filter(Boolean)));
    }

    if (kitIds.length === 0) {
      return res.status(200).json({
        status: 'success',
        message: 'No kits found to update.',
        count: 0
      });
    }

    // Resolve Cluster details
    let cCode = cluster_code;
    let cName = cluster_name;
    let sName = state_name;
    let sId = state_id && mongoose.Types.ObjectId.isValid(state_id) ? new mongoose.Types.ObjectId(state_id) : null;

    if (!cCode || !cName || !sName || !sId) {
      const cDoc = await FranchiseeCluster.findById(targetClusterId).lean();
      if (cDoc) {
        cCode = cCode || cDoc.cluster_code;
        cName = cName || cDoc.cluster_name;
        sName = sName || cDoc.state_name;
        sId = sId || (cDoc.state_id ? new mongoose.Types.ObjectId(cDoc.state_id) : null);
      }
    }

    const targetDistrictId = district_id && mongoose.Types.ObjectId.isValid(district_id)
      ? new mongoose.Types.ObjectId(district_id)
      : null;

    const operations = kitIds.map(kId => {
      const kitObjectId = new mongoose.Types.ObjectId(kId);
      return {
        updateOne: {
          filter: {
            cluster_id: targetClusterId,
            combo_kit_id: kitObjectId,
            district_id: targetDistrictId,
            deleted_at: null
          },
          update: {
            $set: {
              state_id: sId,
              state_name: sName || 'India',
              cluster_code: cCode || 'CLU',
              cluster_name: cName || 'Franchise Cluster',
              district_name: district_name || null,
              is_authorized: Boolean(is_authorized),
              updated_by: req.user?._id || null
            }
          },
          upsert: true
        }
      };
    });

    await KitClusterAuthorization.bulkWrite(operations);
    flushClusterAuthCache();

    return res.status(200).json({
      status: 'success',
      message: `Successfully set ${kitIds.length} kits to ${is_authorized ? 'Authorized' : 'Deauthorized'} for ${cName}`,
      count: kitIds.length
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in bulk_toggle_auth:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * 5. GET /map-coverage-summary
 * Returns cluster-wise stats (total kits, authorized kits, coverage status)
 * for rendering visual thematic colors on the map.
 */
exports.get_map_coverage_summary = async (req, res) => {
  try {
    const cached = clusterAuthCache.get('map_coverage_summary');
    if (cached && req.query.fresh !== '1') {
      return res.status(200).json({ status: 'success', data: cached, cached: true });
    }

    const [clusters, mappings, activationAgg, authAgg] = await Promise.all([
      FranchiseeCluster.aggregate([
        {
          $match: {
            deleted_at: null,
            $or: [{ is_active: true }, { is_active: { $exists: false } }]
          }
        },
        { $project: { _id: 1, cluster_code: 1, cluster_name: 1, state_id: 1, state_name: 1, district_names: 1 } }
      ]),

      WarehouseClusterMapping.aggregate([
        { $match: { status: 'Active', deleted_at: null } },
        { $project: { warehouse_id: 1, franchise_cluster_ids: 1, states: 1 } }
      ]),

      WarehouseKitActivation.aggregate([
        { $match: { is_combokit_active: true, is_active: true, deleted_at: null } },
        { $group: { _id: '$warehouse_id', kit_ids: { $addToSet: '$combo_kit_id' } } }
      ]),

      KitClusterAuthorization.aggregate([
        { $match: { deleted_at: null, district_id: null } },
        { $project: { cluster_id: 1, combo_kit_id: 1, is_authorized: 1 } }
      ])
    ]);

    // Build warehouse_id -> Set(kitId) map from MongoDB $group result
    const whKitsMap = new Map();
    activationAgg.forEach(row => {
      const wIdStr = row._id?.toString();
      if (!wIdStr) return;
      whKitsMap.set(
        wIdStr,
        new Set((row.kit_ids || []).map(k => (k?._id || k)?.toString()).filter(Boolean))
      );
    });

    // Build cluster_id -> Map(kitId -> is_authorized)
    const clusterAuthMap = new Map();
    authAgg.forEach(ad => {
      const cIdStr = ad.cluster_id?.toString();
      const kIdStr = ad.combo_kit_id?.toString();
      if (!cIdStr || !kIdStr) return;
      if (!clusterAuthMap.has(cIdStr)) clusterAuthMap.set(cIdStr, new Map());
      clusterAuthMap.get(cIdStr).set(kIdStr, ad.is_authorized);
    });

    // Pre-index mappings by cluster_id AND lowercase state_name for O(1) lookup!
    const whByCluster = new Map();
    const whByState = new Map();
    mappings.forEach(m => {
      const wIdStr = m.warehouse_id?.toString();
      if (!wIdStr) return;
      (m.franchise_cluster_ids || []).forEach(cid => {
        const key = cid?.toString();
        if (!key) return;
        if (!whByCluster.has(key)) whByCluster.set(key, []);
        whByCluster.get(key).push(wIdStr);
      });
      (m.states || []).forEach(st => {
        const key = String(st || '').trim().toLowerCase();
        if (!key) return;
        if (!whByState.has(key)) whByState.set(key, []);
        whByState.get(key).push(wIdStr);
      });
    });

    const summary = clusters.map(fc => {
      const fcIdStr = fc._id.toString();
      const stateKey = String(fc.state_name || '').trim().toLowerCase();

      const clusterKitIds = new Set();
      const mappedWhIds = [
        ...(whByCluster.get(fcIdStr) || []),
        ...(stateKey ? (whByState.get(stateKey) || []) : [])
      ];
      mappedWhIds.forEach(wId => {
        const kitSet = whKitsMap.get(wId);
        if (kitSet) kitSet.forEach(kId => clusterKitIds.add(kId));
      });

      const totalKits = clusterKitIds.size;
      let authorizedCount = 0;
      let restrictedCount = 0;
      const perClusterAuth = clusterAuthMap.get(fcIdStr);

      clusterKitIds.forEach(kId => {
        if (perClusterAuth?.get(kId) === false) restrictedCount++;
        else authorizedCount++;
      });

      let status = 'unconfigured';
      let color = '#94a3b8';
      if (totalKits > 0) {
        if (restrictedCount === 0) {
          status = 'full';
          color = '#10b981';
        } else if (authorizedCount === 0) {
          status = 'restricted';
          color = '#f43f5e';
        } else {
          status = 'partial';
          color = '#f59e0b';
        }
      }

      return {
        cluster_id: fcIdStr,
        cluster_code: fc.cluster_code,
        cluster_name: fc.cluster_name,
        state_id: fc.state_id ? fc.state_id.toString() : null,
        state_name: fc.state_name,
        district_names: fc.district_names || [],
        total_kits: totalKits,
        authorized_kits: authorizedCount,
        restricted_kits: restrictedCount,
        coverage_status: status,
        color: color
      };
    });

    clusterAuthCache.set('map_coverage_summary', summary);

    return res.status(200).json({
      status: 'success',
      data: summary
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in get_map_coverage_summary:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * 6. GET /cluster-pricing
 * Lists cluster-wise kit/variant/BOS pricing rules & audit history.
 */
exports.get_cluster_pricing = async (req, res) => {
  try {
    const { cluster_id, combo_kit_id, state_id } = req.query;
    const filter = { deleted_at: null };
    if (cluster_id && mongoose.Types.ObjectId.isValid(cluster_id)) filter.cluster_id = cluster_id;
    if (combo_kit_id && mongoose.Types.ObjectId.isValid(combo_kit_id)) filter.combo_kit_id = combo_kit_id;
    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) filter.state_id = state_id;

    const { ComboKitVariant } = require('../../models/india_solarshop_db');
    const BosKit = require('../../../solarshop-india/models/india_solarshop_db/bos_kits.schema');

    const [rules, variantConfigs, bosGroups] = await Promise.all([
      KitClusterAuthorization.find(filter)
        .populate({ path: 'combo_kit_id', select: 'name selling_price_cached base_price_cached' })
        .populate({ path: 'warehouse_id', select: 'warehouse_name warehouse_code name' })
        .sort({ updated_at: -1 })
        .lean(),
      combo_kit_id && mongoose.Types.ObjectId.isValid(combo_kit_id)
        ? ComboKitVariant.find({ deleted_at: null, is_active: { $ne: false } }).select('variants').lean()
        : Promise.resolve([]),
      BosKit.find({ deleted_at: null, is_active: { $ne: false } }).select('_id name').sort({ name: 1 }).lean()
    ]);

    const available_variants = [];
    if (combo_kit_id && mongoose.Types.ObjectId.isValid(combo_kit_id)) {
      const targetKitId = String(combo_kit_id);
      for (const cfg of variantConfigs) {
        for (const v of (cfg.variants || [])) {
          if (v.is_active === false) continue;
          if (!v.combo_kit_id || String(v.combo_kit_id) === targetKitId) {
            available_variants.push({
              _id: v._id,
              name: v.name,
              capacity_kw: v.capacity_kw || null,
              variant_code: v.variant_code || null
            });
          }
        }
      }
    }

    return res.status(200).json({
      status: 'success',
      data: rules,
      meta: { available_variants, available_bos_groups: bosGroups }
    });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in get_cluster_pricing:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * 7. POST /upsert-cluster-pricing
 * Upserts cluster-wise pricing + separate kit/variant/BOS authorization and logs history.
 */
exports.upsert_cluster_pricing = async (req, res) => {
  try {
    const {
      state_id,
      state_name,
      cluster_id,
      cluster_ids,
      apply_to_all_clusters,
      cluster_code,
      cluster_name,
      district_id = null,
      district_name = null,
      warehouse_id = null,
      routing_priority = 1,
      combo_kit_id,
      variant_id = null,
      bos_group_id = null,
      is_authorized = true,
      is_variant_authorized = true,
      is_bos_authorized = true,
      standard_price = null,
      cluster_selling_price = null,
      special_price = null,
      valid_from = null,
      valid_to = null,
      is_price_mandatory = false,
      notes = ''
    } = req.body;

    const isAllMode = Boolean(apply_to_all_clusters) || String(cluster_id || '').toLowerCase() === 'all';
    if (!combo_kit_id || (!isAllMode && (!state_id || !cluster_id))) {
      return res.status(400).json({
        status: 'error',
        message: 'state_id, cluster_id (or apply_to_all_clusters), and combo_kit_id are required.'
      });
    }

    if (isAllMode) {
      const targetClusters = await resolveTargetClustersForBulk({ cluster_ids, state_name, warehouse_id });
      if (targetClusters.length === 0) {
        return res.status(400).json({ status: 'error', message: 'No active clusters found for this selection.' });
      }
      const adminId = req.user?.id || req.user?._id || null;
      const adminName = req.user?.name || req.user?.email || 'Admin';
      const ops = targetClusters.map(tc => ({
        updateOne: {
          filter: {
            cluster_id: tc._id,
            combo_kit_id,
            district_id: null,
            variant_id: variant_id || null,
            warehouse_id: warehouse_id || null,
            deleted_at: null
          },
          update: {
            $set: {
              state_id: tc.state_id || null,
              state_name: tc.state_name || state_name || 'State',
              cluster_code: tc.cluster_code || 'CL',
              cluster_name: tc.cluster_name || 'Cluster',
              district_name: null,
              routing_priority: Number(routing_priority || 1),
              bos_group_id: bos_group_id || null,
              is_authorized: Boolean(is_authorized),
              is_variant_authorized: Boolean(is_variant_authorized),
              is_bos_authorized: Boolean(is_bos_authorized),
              standard_price: standard_price != null ? Number(standard_price) : null,
              cluster_selling_price: cluster_selling_price != null ? Number(cluster_selling_price) : null,
              special_price: special_price != null ? Number(special_price) : null,
              valid_from: valid_from ? new Date(valid_from) : null,
              valid_to: valid_to ? new Date(valid_to) : null,
              is_price_mandatory: Boolean(is_price_mandatory),
              notes: notes || null,
              updated_by: adminId
            },
            $inc: { pricing_version: 1 },
            $push: {
              history: {
                changed_at: new Date(),
                changed_by: adminId,
                changed_by_name: adminName,
                field: 'bulk_all_clusters_upsert',
                old_value: null,
                new_value: { cluster_selling_price, special_price, is_authorized, is_variant_authorized, is_bos_authorized },
                note: notes || `Applied to all ${targetClusters.length} clusters`
              }
            }
          },
          upsert: true
        }
      }));
      await KitClusterAuthorization.bulkWrite(ops);
      flushClusterAuthCache();
      try { require('../../../../utils/syncVersion.util').bump(['cluster_pricing', 'kits', 'variants']); } catch {}
      return res.status(200).json({
        status: 'success',
        message: `Cluster pricing & authorization saved across all ${targetClusters.length} clusters!`,
        count: targetClusters.length
      });
    }

    const lookup = {
      cluster_id,
      combo_kit_id,
      district_id: district_id || null,
      variant_id: variant_id || null,
      warehouse_id: warehouse_id || null,
      deleted_at: null
    };

    const existing = await KitClusterAuthorization.findOne(lookup);
    const adminId = req.user?.id || req.user?._id || null;
    const adminName = req.user?.name || req.user?.email || 'Admin';

    if (existing) {
      const trackedFields = [
        'cluster_selling_price',
        'special_price',
        'standard_price',
        'is_authorized',
        'is_variant_authorized',
        'is_bos_authorized',
        'routing_priority'
      ];
      const nextValues = {
        cluster_selling_price: cluster_selling_price != null ? Number(cluster_selling_price) : null,
        special_price: special_price != null ? Number(special_price) : null,
        standard_price: standard_price != null ? Number(standard_price) : null,
        is_authorized: Boolean(is_authorized),
        is_variant_authorized: Boolean(is_variant_authorized),
        is_bos_authorized: Boolean(is_bos_authorized),
        routing_priority: Number(routing_priority || 1)
      };

      const historyEntries = [];
      for (const f of trackedFields) {
        if (existing[f] !== nextValues[f]) {
          historyEntries.push({
            changed_at: new Date(),
            changed_by: adminId,
            changed_by_name: adminName,
            field: f,
            old_value: existing[f],
            new_value: nextValues[f],
            note: notes || ''
          });
          existing[f] = nextValues[f];
        }
      }

      existing.bos_group_id = bos_group_id || null;
      existing.valid_from = valid_from ? new Date(valid_from) : null;
      existing.valid_to = valid_to ? new Date(valid_to) : null;
      existing.is_price_mandatory = Boolean(is_price_mandatory);
      existing.notes = notes || existing.notes;
      existing.updated_by = adminId;

      if (historyEntries.length > 0) {
        existing.pricing_version = Number(existing.pricing_version || 1) + 1;
        existing.history = [...(existing.history || []), ...historyEntries];
      }

      await existing.save();
      flushClusterAuthCache();
      try { require('../../../../utils/syncVersion.util').bump(['cluster_pricing', 'kits', 'variants']); } catch {}
      return res.status(200).json({ status: 'success', data: existing });
    }

    const created = await KitClusterAuthorization.create({
      state_id,
      state_name: state_name || 'State',
      cluster_id,
      cluster_code: cluster_code || 'CL',
      cluster_name: cluster_name || 'Cluster',
      district_id: district_id || null,
      district_name: district_name || null,
      warehouse_id: warehouse_id || null,
      routing_priority: Number(routing_priority || 1),
      combo_kit_id,
      variant_id: variant_id || null,
      bos_group_id: bos_group_id || null,
      is_authorized: Boolean(is_authorized),
      is_variant_authorized: Boolean(is_variant_authorized),
      is_bos_authorized: Boolean(is_bos_authorized),
      standard_price: standard_price != null ? Number(standard_price) : null,
      cluster_selling_price: cluster_selling_price != null ? Number(cluster_selling_price) : null,
      special_price: special_price != null ? Number(special_price) : null,
      valid_from: valid_from ? new Date(valid_from) : null,
      valid_to: valid_to ? new Date(valid_to) : null,
      is_price_mandatory: Boolean(is_price_mandatory),
      pricing_version: 1,
      notes: notes || null,
      updated_by: adminId,
      history: [{
        changed_at: new Date(),
        changed_by: adminId,
        changed_by_name: adminName,
        field: 'created',
        old_value: null,
        new_value: { cluster_selling_price, special_price, is_authorized, is_variant_authorized, is_bos_authorized },
        note: notes || 'Initial cluster pricing & authorization rule'
      }]
    });

    flushClusterAuthCache();
    return res.status(201).json({ status: 'success', data: created });
  } catch (err) {
    console.error('[kit_cluster_auth] Error in upsert_cluster_pricing:', err);
    return res.status(500).json({ status: 'error', message: err.message });
  }
};
