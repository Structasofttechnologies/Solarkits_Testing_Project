const mongoose = require('mongoose');
const ProductTemplate = require('../models/core_db/product_templates.schema');

const parseIdList = (val) => {
  if (!val) return [];
  const raw = Array.isArray(val) ? val : String(val).split(',');
  return [...new Set(raw.map((x) => String(x || '').trim()).filter((x) => mongoose.Types.ObjectId.isValid(x)))];
};
const toOids = (ids) => ids.map((id) => new mongoose.Types.ObjectId(id));

/**
 * Pure MongoDB Aggregation Pipeline Resolver (ZERO Promise.all, ZERO static data):
 *  Pipeline 1 (warehouse_kit_activations): resolves active kits per selected warehouse
 *    along with joined definition, industry map, category, subcategory, system type & capacity range.
 *  Pipeline 2 (pc_comobo_kit): runs strictly for SELECTED comboKitIds and returns
 *    kit_sections[] grouped per kit (each kit gets ONLY its own templates, subtypes, products & SKUs).
 */
async function resolveWarehouseKitCascade({
  warehouseIds = [],
  industryTypeIds = [],
  categoryIds = [],
  subcategoryIds = [],
  systemTypeIds = [],
  capacityRangeIds = [],
  comboKitIds = [],
  includeUnmapped = true,
  includeBenchmarks = true
} = {}) {
  const db = ProductTemplate.db.db;
  const whIds = parseIdList(warehouseIds);

  if (whIds.length === 0) {
    return {
      warehouses_with_kits: [],
      industry_types: [],
      project_categories: [],
      subcategories: [],
      system_types: [],
      capacity_ranges: [],
      kits: [],
      kit_sections: [],
      templates: [],
      subtypes: [],
      products: [],
      skus: [],
      unmapped_kit_count: 0
    };
  }

  const whOids = toOids(whIds);

  // Lookup warehouse metadata via single aggregation
  const whDocs = await db.collection('company_warehouses').aggregate([
    { $match: { _id: { $in: whOids }, deleted_at: null } },
    {
      $lookup: {
        from: 'geolocation_level_1',
        localField: 'state_id',
        foreignField: '_id',
        as: '_state'
      }
    },
    {
      $project: {
        name: { $ifNull: ['$name', '$warehouse_name'] },
        state_name: { $ifNull: [{ $arrayElemAt: ['$_state.name', 0] }, '$state_name'] }
      }
    }
  ]).toArray().catch(() => []);
  const whMap = new Map(whDocs.map((w) => [String(w._id), w]));

  // Pipeline 1: Warehouse -> Active Combo Kits -> Full Hierarchy (single aggregation!)
  const kitAgg = await db.collection('warehouse_kit_activations').aggregate([
    {
      $match: {
        deleted_at: null,
        is_deleted: { $ne: true },
        warehouse_id: { $in: whOids },
        $or: [{ is_active: true }, { is_combokit_active: true }]
      }
    },
    {
      $group: {
        _id: { $ifNull: ['$combo_kit_id', '$kit_id'] },
        warehouse_ids: { $addToSet: '$warehouse_id' }
      }
    },
    { $match: { _id: { $ne: null } } },
    {
      $lookup: {
        from: 'pc_comobo_kit',
        let: { kid: '$_id' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$_id', '$$kid'] }, { $eq: ['$deleted_at', null] }, { $eq: ['$is_active', true] }] } } },
          { $project: { name: 1, capacity: 1, solar_kit_id: 1, project_range_id: 1 } }
        ],
        as: 'kit'
      }
    },
    { $unwind: '$kit' },
    {
      $lookup: {
        from: 'pc_combo_kit_definitions',
        let: { skid: '$kit.solar_kit_id' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$_id', '$$skid'] }, { $eq: ['$deleted_at', null] }] } } },
          { $project: { category_id: 1, subcategory_id: 1, type_id: 1 } }
        ],
        as: 'def'
      }
    },
    { $addFields: { def: { $arrayElemAt: ['$def', 0] } } },
    {
      $lookup: {
        from: 'sys_kit_industry_maps',
        let: { kid: '$kit._id', skid: '$kit.solar_kit_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $or: [{ $eq: ['$kit_id', '$$kid'] }, { $eq: ['$kit_id', '$$skid'] }] },
                  { $eq: ['$deleted_at', null] },
                  { $eq: ['$is_active', true] }
                ]
              }
            }
          },
          { $project: { industry_type_id: 1 } }
        ],
        as: 'ind_maps'
      }
    },
    {
      $lookup: {
        from: 'sys_filter_categories',
        localField: 'def.category_id',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null, is_active: true } }, { $project: { name: 1, industry_type_id: 1 } }],
        as: 'cat'
      }
    },
    { $addFields: { cat: { $arrayElemAt: ['$cat', 0] } } },
    {
      $lookup: {
        from: 'sys_filter_subcategories',
        localField: 'def.subcategory_id',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null, is_active: true } }, { $project: { name: 1, category: 1 } }],
        as: 'subcat'
      }
    },
    { $addFields: { subcat: { $arrayElemAt: ['$subcat', 0] } } },
    {
      $lookup: {
        from: 'sys_filter_type_maps',
        localField: 'def.type_id',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null } }, { $project: { type: 1, type_id: 1, filter_type_id: 1 } }],
        as: 'type_map'
      }
    },
    { $addFields: { type_map: { $arrayElemAt: ['$type_map', 0] } } },
    {
      $addFields: {
        resolved_type_id: {
          $ifNull: [
            '$type_map.type',
            { $ifNull: ['$type_map.type_id', { $ifNull: ['$type_map.filter_type_id', '$def.type_id'] }] }
          ]
        }
      }
    },
    {
      $lookup: {
        from: 'sys_filter_types',
        localField: 'resolved_type_id',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null, is_active: true } }, { $project: { name: 1 } }],
        as: 'sys_type'
      }
    },
    { $addFields: { sys_type: { $arrayElemAt: ['$sys_type', 0] } } },
    {
      $lookup: {
        from: 'sys_filter_ranges',
        localField: 'kit.project_range_id',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null, is_active: true } }, { $project: { min_value: 1, max_value: 1, name: 1 } }],
        as: 'range'
      }
    },
    { $addFields: { range: { $arrayElemAt: ['$range', 0] } } },
    {
      $addFields: {
        industry_ids: {
          $cond: [
            { $gt: [{ $size: '$ind_maps' }, 0] },
            '$ind_maps.industry_type_id',
            { $cond: [{ $ifNull: ['$cat.industry_type_id', false] }, ['$cat.industry_type_id'], []] }
          ]
        }
      }
    },
    {
      $lookup: {
        from: 'sys_industry_types',
        localField: 'industry_ids',
        foreignField: '_id',
        pipeline: [{ $match: { deleted_at: null, is_active: true } }, { $project: { name: 1 } }],
        as: 'industries'
      }
    },
    { $sort: { 'kit.capacity': 1, 'kit.name': 1 } },
    {
      $project: {
        _id: '$kit._id',
        name: '$kit.name',
        capacity: { $ifNull: ['$kit.capacity', 0] },
        solar_kit_id: '$kit.solar_kit_id',
        warehouse_ids: 1,
        industries: 1,
        cat: 1,
        subcat: 1,
        sys_type: 1,
        range: 1
      }
    }
  ]).toArray().catch(() => []);

  // Build available hierarchy dropdown options & enriched kit objects
  const indOptMap = new Map();
  const catOptMap = new Map();
  const subCatOptMap = new Map();
  const sysTypeOptMap = new Map();
  const rangeOptMap = new Map();
  let unmappedKitCount = 0;

  const enrichedKits = kitAgg.map((row) => {
    const inds = (row.industries || []).map((i) => ({ _id: String(i._id), name: i.name }));
    const isUnmapped = inds.length === 0;
    if (isUnmapped) unmappedKitCount += 1;
    inds.forEach((i) => indOptMap.set(i._id, i));

    const cat = row.cat ? { _id: String(row.cat._id), name: row.cat.name, industry_type_id: row.cat.industry_type_id ? String(row.cat.industry_type_id) : null } : null;
    if (cat) catOptMap.set(cat._id, cat);

    const subcat = row.subcat ? { _id: String(row.subcat._id), name: row.subcat.name, category: row.subcat.category ? String(row.subcat.category) : null } : null;
    if (subcat) subCatOptMap.set(subcat._id, subcat);

    const sysType = row.sys_type ? { _id: String(row.sys_type._id), name: row.sys_type.name } : null;
    if (sysType) sysTypeOptMap.set(sysType._id, sysType);

    const range = row.range ? { _id: String(row.range._id), min_value: row.range.min_value, max_value: row.range.max_value, name: row.range.name || `${row.range.min_value}–${row.range.max_value}` } : null;
    if (range) rangeOptMap.set(range._id, range);

    return {
      _id: String(row._id),
      name: row.name,
      capacity: row.capacity || 0,
      solar_kit_id: row.solar_kit_id ? String(row.solar_kit_id) : null,
      warehouse_ids: (row.warehouse_ids || []).map(String),
      industry_type_ids: inds.map((i) => i._id),
      is_unmapped_industry: isUnmapped,
      category_id: cat?._id || null,
      category_name: cat?.name || null,
      subcategory_id: subcat?._id || null,
      subcategory_name: subcat?.name || null,
      system_type_id: sysType?._id || null,
      system_type_name: sysType?.name || null,
      capacity_range_id: range?._id || null,
      capacity_range_name: range?.name || null
    };
  });

  // Apply hierarchy filters strictly
  const rawIndList = Array.isArray(industryTypeIds) ? industryTypeIds : String(industryTypeIds || '').split(',').filter(Boolean);
  const wantUnmapped = rawIndList.includes('unmapped');
  const selIndIds = new Set(parseIdList(rawIndList.filter((x) => x !== 'unmapped')));
  const selCatIds = new Set(parseIdList(categoryIds));
  const selSubCatIds = new Set(parseIdList(subcategoryIds));
  const selSysTypeIds = new Set(parseIdList(systemTypeIds));
  const selRangeIds = new Set(parseIdList(capacityRangeIds));

  const filteredKits = enrichedKits.filter((ek) => {
    if (selIndIds.size > 0 || wantUnmapped) {
      const matchMapped = ek.industry_type_ids.some((id) => selIndIds.has(id));
      const matchUnmapped = wantUnmapped && ek.is_unmapped_industry;
      if (!matchMapped && !matchUnmapped) return false;
    } else if (!includeUnmapped && ek.is_unmapped_industry) {
      return false;
    }
    if (selCatIds.size > 0 && (!ek.category_id || !selCatIds.has(ek.category_id))) return false;
    if (selSubCatIds.size > 0 && (!ek.subcategory_id || !selSubCatIds.has(ek.subcategory_id))) return false;
    if (selSysTypeIds.size > 0 && (!ek.system_type_id || !selSysTypeIds.has(ek.system_type_id))) return false;
    if (selRangeIds.size > 0 && (!ek.capacity_range_id || !selRangeIds.has(ek.capacity_range_id))) return false;
    return true;
  });

  const warehousesWithKits = whIds.map((wid) => ({
    warehouse_id: wid,
    warehouse_name: whMap.get(wid)?.name || wid,
    state_name: whMap.get(wid)?.state_name || null,
    kits: filteredKits.filter((ek) => ek.warehouse_ids.includes(wid))
  }));

  // Pipeline 2: Strictly Per-Kit Grouped Products, Templates, Sub-Types & Exact SKUs (ZERO Promise.all!)
  const selKitIds = parseIdList(comboKitIds).filter((id) => filteredKits.some((fk) => fk._id === id));
  const kitSections = [];
  const unionTplMap = new Map();
  const unionSubMap = new Map();
  const unionProdMap = new Map();
  const unionSkuMap = new Map();

  if (selKitIds.length > 0) {
    const kitDetailRows = await db.collection('pc_comobo_kit').aggregate([
      { $match: { _id: { $in: toOids(selKitIds) }, deleted_at: null, is_active: true } },
      {
        $addFields: {
          base_sku_ids: {
            $filter: {
              input: { $map: { input: { $ifNull: ['$base_components', []] }, as: 'bc', in: '$$bc.sku_id' } },
              as: 'sid',
              cond: { $ne: ['$$sid', null] }
            }
          },
          bos_sku_ids: {
            $filter: {
              input: { $map: { input: { $ifNull: ['$bos_kits', []] }, as: 'bos', in: '$$bos.sku_id' } },
              as: 'sid',
              cond: { $ne: ['$$sid', null] }
            }
          }
        }
      },
      {
        $addFields: {
          all_sku_ids: { $setUnion: ['$base_sku_ids', '$bos_sku_ids'] }
        }
      },
      {
        $lookup: {
          from: 'pc_product_skus',
          let: { sids: '$all_sku_ids' },
          pipeline: [
            { $match: { $expr: { $and: [{ $in: ['$_id', '$$sids'] }, { $eq: ['$deleted_at', null] }] } } },
            { $project: { sku_code: 1, product_id: 1, attributes: 1 } }
          ],
          as: 'sku_docs'
        }
      },
      {
        $lookup: {
          from: 'products',
          let: { pids: { $setUnion: [{ $map: { input: '$sku_docs', as: 's', in: '$$s.product_id' } }, []] } },
          pipeline: [
            { $match: { $expr: { $and: [{ $in: ['$_id', '$$pids'] }, { $eq: ['$deleted_at', null] }, { $ne: ['$is_active', false] }] } } },
            { $project: { name: 1, template_id: 1, subtype_id: 1 } }
          ],
          as: 'product_docs'
        }
      },
      {
        $lookup: {
          from: 'pc_product_templates',
          let: { tids: { $setUnion: [{ $map: { input: '$product_docs', as: 'p', in: '$$p.template_id' } }, []] } },
          pipeline: [
            { $match: { $expr: { $and: [{ $in: ['$_id', '$$tids'] }, { $eq: ['$deleted_at', null] }] } } },
            { $project: { name: 1 } },
            { $sort: { name: 1 } }
          ],
          as: 'template_docs'
        }
      },
      {
        $lookup: {
          from: 'pc_product_subtypes',
          let: { stids: { $setUnion: [{ $map: { input: '$product_docs', as: 'p', in: '$$p.subtype_id' } }, []] } },
          pipeline: [
            { $match: { $expr: { $and: [{ $in: ['$_id', '$$stids'] }, { $eq: ['$deleted_at', null] }] } } },
            { $project: { name: 1, template_id: 1 } },
            { $sort: { name: 1 } }
          ],
          as: 'subtype_docs'
        }
      },
      ...(includeBenchmarks ? [{
        $lookup: {
          from: 'product_sku_prices',
          let: { sids: '$all_sku_ids' },
          pipeline: [
            { $match: { $expr: { $and: [{ $in: ['$sku_id', '$$sids'] }, { $ne: ['$is_active', false] }] } } },
            { $project: { sku_id: 1, benchmark_price: 1, base_price: 1, price: 1 } }
          ],
          as: 'price_docs'
        }
      }] : []),
      { $sort: { capacity: 1, name: 1 } },
      {
        $project: {
          name: 1,
          capacity: { $ifNull: ['$capacity', 0] },
          base_components: { $ifNull: ['$base_components', []] },
          bos_kits: { $ifNull: ['$bos_kits', []] },
          sku_docs: 1,
          product_docs: 1,
          template_docs: 1,
          subtype_docs: 1,
          price_docs: 1
        }
      }
    ]).toArray().catch(() => []);

    const filteredKitMetaMap = new Map(filteredKits.map((fk) => [fk._id, fk]));

    for (const kr of kitDetailRows) {
      const kitId = String(kr._id);
      const meta = filteredKitMetaMap.get(kitId);
      const tplNameMap = new Map((kr.template_docs || []).map((t) => [String(t._id), t.name]));
      const subNameMap = new Map((kr.subtype_docs || []).map((st) => [String(st._id), st.name]));
      const prodMap = new Map((kr.product_docs || []).map((p) => [String(p._id), p]));

      const qtyBySku = new Map();
      const sourceBySku = new Map();
      for (const bc of (kr.base_components || [])) {
        if (bc?.sku_id) {
          const k = String(bc.sku_id);
          qtyBySku.set(k, Number(bc.quantity || 1));
          sourceBySku.set(k, 'base');
        }
      }
      for (const bos of (kr.bos_kits || [])) {
        if (bos?.sku_id) {
          const k = String(bos.sku_id);
          qtyBySku.set(k, Number(bos.quantity || 1));
          sourceBySku.set(k, 'bos');
        }
      }

      const priceMap = new Map();
      for (const pr of (kr.price_docs || [])) {
        const val = Number(pr.benchmark_price || pr.base_price || pr.price || 0);
        if (pr.sku_id && val > 0) priceMap.set(String(pr.sku_id), val);
      }

      const templates = (kr.template_docs || []).map((t) => {
        const item = { _id: String(t._id), name: t.name };
        unionTplMap.set(item._id, item);
        return item;
      });

      const subtypes = (kr.subtype_docs || []).map((st) => {
        const tid = st.template_id ? String(st.template_id) : null;
        const item = { _id: String(st._id), name: st.name, template_id: tid, template_name: tid ? (tplNameMap.get(tid) || null) : null };
        unionSubMap.set(item._id, item);
        return item;
      });

      const products = (kr.product_docs || [])
        .map((p) => {
          const tid = p.template_id ? String(p.template_id) : null;
          const sid = p.subtype_id ? String(p.subtype_id) : null;
          const item = {
            _id: String(p._id),
            name: p.name,
            template_id: tid,
            subtype_id: sid,
            template_name: tid ? (tplNameMap.get(tid) || null) : null,
            subtype_name: sid ? (subNameMap.get(sid) || null) : null
          };
          unionProdMap.set(item._id, item);
          return item;
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const skus = (kr.sku_docs || [])
        .map((sk) => {
          const sid = String(sk._id);
          const pr = prodMap.get(String(sk.product_id || ''));
          const tid = pr?.template_id ? String(pr.template_id) : null;
          const stid = pr?.subtype_id ? String(pr.subtype_id) : null;
          const item = {
            _id: sid,
            sku_code: sk.sku_code,
            product_id: sk.product_id ? String(sk.product_id) : null,
            product_name: pr?.name || null,
            template_id: tid,
            template_name: tid ? (tplNameMap.get(tid) || null) : null,
            subtype_id: stid,
            subtype_name: stid ? (subNameMap.get(stid) || null) : null,
            attributes: sk.attributes || [],
            quantity: qtyBySku.get(sid) || 1,
            source: sourceBySku.get(sid) || 'base',
            ...(includeBenchmarks ? { benchmark_rate: priceMap.get(sid) || null } : {})
          };

          if (unionSkuMap.has(sid)) {
            const existing = unionSkuMap.get(sid);
            if (!existing.kit_ids.includes(kitId)) {
              existing.kit_ids.push(kitId);
              existing.kit_names.push(kr.name);
            }
          } else {
            unionSkuMap.set(sid, {
              ...item,
              kit_ids: [kitId],
              kit_names: [kr.name],
              warehouse_ids: meta?.warehouse_ids || []
            });
          }
          return item;
        })
        .sort((a, b) => String(a.sku_code || '').localeCompare(String(b.sku_code || '')));

      kitSections.push({
        kit_id: kitId,
        kit_name: kr.name,
        capacity: kr.capacity || 0,
        warehouse_ids: meta?.warehouse_ids || [],
        templates,
        subtypes,
        products,
        skus
      });
    }
  }

  const industryOptions = [...indOptMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (unmappedKitCount > 0) {
    industryOptions.push({ _id: 'unmapped', name: `Unmapped Industry (${unmappedKitCount} kit${unmappedKitCount > 1 ? 's' : ''})`, is_unmapped: true });
  }

  return {
    warehouses_with_kits: warehousesWithKits,
    industry_types: industryOptions,
    project_categories: [...catOptMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    subcategories: [...subCatOptMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    system_types: [...sysTypeOptMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    capacity_ranges: [...rangeOptMap.values()],
    kits: filteredKits,
    kit_sections: kitSections,
    templates: [...unionTplMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    subtypes: [...unionSubMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    products: [...unionProdMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    skus: [...unionSkuMap.values()].sort((a, b) => String(a.sku_code || '').localeCompare(String(b.sku_code || ''))),
    unmapped_kit_count: unmappedKitCount
  };
}

const getCatalogCascade = async (req, res) => {
  try {
    const q = req.query || {};
    const data = await resolveWarehouseKitCascade({
      warehouseIds: q.warehouse_ids,
      industryTypeIds: q.industry_type_ids,
      categoryIds: q.category_ids,
      subcategoryIds: q.subcategory_ids,
      systemTypeIds: q.system_type_ids,
      capacityRangeIds: q.capacity_range_ids,
      comboKitIds: q.combo_kit_ids,
      includeUnmapped: q.include_unmapped !== 'false',
      includeBenchmarks: true
    });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[catalogCascade] getCatalogCascade:', err);
    return res.status(500).json({ success: false, message: err?.message || 'Failed to load cascading catalog' });
  }
};

module.exports = {
  resolveWarehouseKitCascade,
  getCatalogCascade
};
