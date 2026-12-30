const mongoose = require('mongoose');
const NodeCache = require('node-cache');
const epcListCache = new NodeCache({ stdTTL: 30, checkperiod: 10 });
const {
  LeadMaster,
  LeadPrimarySegment,
  LeadSubgroup,
  LeadSegmentMapping,
  LeadCustomField,
  LeadImportHistory,
  LeadImportMapping,
  LeadActivity,
  LeadBdeMapping,
  LeadMarketingSettings,
  LeadAuditLog,
  LeadCampaignRecipient,
  LeadConversion
} = require('../models');
const {
  MarketingSender,
  MarketingTemplate,
  MarketingUnsubscribe,
  WebsiteFormMapping
} = require('../../marketing/models');
const {
  BDEFollowUp,
  BDELead,
  WarehouseComboKit,
  GovtTenderKit,
  OfferMaster
} = require('../../models/india_solarshop_db');
const { WarehouseComboKit: CoreWarehouseComboKit } = require('../../models/core_db');
const CompanyWarehouse = require('../../models/company_warehouse_db/company_warehouses.schema');
const purposeConfigService = require('../../marketing/services/purposeConfig.service');
const {
  normalizeEmail,
  isValidEmail,
  validateLeadEmail,
  validateLeadPhone,
  normalizePhone10,
  slugify,
  buildDateRangeFilter,
  generateUniqueCode,
  buildMasterLookups,
  reserveLeadCodeSequence
} = require('../services/leadGeoResolver.service');
const { syncLiveConversions } = require('../services/leadAttribution.service');
const { listAllGroups, createGroupAssignmentResolver } = require('../../marketing/services/groupCatalog.service');
const { fetchUnifiedPlatformEpcs, getMultiStateEpcGroupSummary } = require('../services/epcUnifiedCatalog.service');

const VALID_PRIMARY_SEGMENTS = ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads', 'custom_segment'];

const escapeRegex = (val) => String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Build canonical group bucket keys for same-group duplicate checks.
 * Prefixing avoids ID/name collisions; ungrouped leads are scoped by primary_segment_key.
 */
const buildLeadGroupKeys = ({ groupIds = [], groupNames = [], primarySegmentKey = '' } = {}) => {
  const keys = [];
  const labelByKey = new Map();
  const ids = Array.isArray(groupIds) ? groupIds : [];
  const names = Array.isArray(groupNames) ? groupNames : [];
  ids.forEach((id, idx) => {
    const s = String(id || '').trim();
    if (!s) return;
    const key = `id:${s}`;
    keys.push(key);
    if (!labelByKey.has(key)) labelByKey.set(key, String(names[idx] || s).trim());
  });
  names.forEach((nm) => {
    const clean = String(nm || '').trim();
    if (!clean) return;
    const key = `name:${clean.toLowerCase()}`;
    keys.push(key);
    labelByKey.set(key, clean);
  });
  const uniqueKeys = Array.from(new Set(keys));
  if (uniqueKeys.length === 0) {
    const fallbackKey = `ungrouped:${String(primarySegmentKey || 'default').trim()}`;
    labelByKey.set(fallbackKey, `Ungrouped (${primarySegmentKey || 'default'})`);
    return { keys: [fallbackKey], labelByKey };
  }
  return { keys: uniqueKeys, labelByKey };
};

const registerLeadInGroupBuckets = (bucketMap, groupKeys, email, phone10, meta = null) => {
  if (!email && !phone10) return;
  for (const gk of groupKeys) {
    if (!bucketMap.has(gk)) {
      bucketMap.set(gk, { emails: new Map(), phones: new Map() });
    }
    const bucket = bucketMap.get(gk);
    if (email && !bucket.emails.has(email)) bucket.emails.set(email, meta);
    if (phone10 && !bucket.phones.has(phone10)) bucket.phones.set(phone10, meta);
  }
};

const findGroupBucketConflict = (bucketMap, groupKeys, labelByKey, email, phone10) => {
  for (const gk of groupKeys) {
    const bucket = bucketMap.get(gk);
    if (!bucket) continue;
    const groupLabel = labelByKey?.get(gk) || gk.replace(/^(id|name|ungrouped):/, '');
    if (email && bucket.emails.has(email)) {
      return { matched_on: 'email', group_key: gk, group_label: groupLabel, existing: bucket.emails.get(email) };
    }
    if (phone10 && bucket.phones.has(phone10)) {
      return { matched_on: 'mobile', group_key: gk, group_label: groupLabel, existing: bucket.phones.get(phone10) };
    }
  }
  return null;
};

const buildSameGroupMongoMatch = ({ groupIds = [], groupNames = [], primarySegmentKey = '' } = {}) => {
  const validOids = (Array.isArray(groupIds) ? groupIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  const cleanNames = (Array.isArray(groupNames) ? groupNames : [])
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  const groupOr = [];
  if (validOids.length > 0) groupOr.push({ group_ids: { $in: validOids } });
  if (cleanNames.length > 0) {
    groupOr.push({
      group_names: { $in: cleanNames.map((n) => new RegExp(`^${escapeRegex(n)}$`, 'i')) }
    });
  }
  if (groupOr.length === 0) {
    return {
      primary_segment_key: primarySegmentKey,
      $and: [
        { $or: [{ group_ids: { $exists: false } }, { group_ids: { $size: 0 } }] },
        { $or: [{ group_names: { $exists: false } }, { group_names: { $size: 0 } }] }
      ]
    };
  }
  return { $or: groupOr };
};

const logAudit = async (req, { action, entity_type, entity_id = null, summary = '', metadata = {} }) => {
  try {
    await LeadAuditLog.create({
      actor_id: req.user?._id || null,
      actor_name: req.user?.name || 'Admin',
      action,
      entity_type,
      entity_id: entity_id ? String(entity_id) : null,
      summary,
      metadata,
      ip_address: req.ip || null
    });
  } catch (err) {
    console.warn('⚠️ [LeadAuditLog] notice:', err.message);
  }
};

const syncLeadSubgroupMappings = async (leadDoc, subgroupIds = [], actorName = 'Admin') => {
  const validIds = (Array.isArray(subgroupIds) ? subgroupIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  await LeadSegmentMapping.deleteMany({ lead_id: leadDoc._id });
  if (validIds.length === 0) {
    leadDoc.subgroup_ids = [];
    leadDoc.subgroup_names = [];
    await leadDoc.save();
    return [];
  }

  const subgroups = await LeadSubgroup.find({
    _id: { $in: validIds },
    primary_segment_key: leadDoc.primary_segment_key,
    deleted_at: null
  }).lean();

  if (subgroups.length > 0) {
    await LeadSegmentMapping.insertMany(
      subgroups.map((sg) => ({
        lead_id: leadDoc._id,
        primary_segment_key: leadDoc.primary_segment_key,
        subgroup_id: sg._id,
        assigned_by_name: actorName
      })),
      { ordered: false }
    ).catch(() => { });
  }

  leadDoc.subgroup_ids = subgroups.map((s) => s._id);
  leadDoc.subgroup_names = subgroups.map((s) => s.name);
  await leadDoc.save();
  return subgroups;
};

/**
 * GET /meta — Single live endpoint returning all dynamic dropdowns, masters, RBAC & settings
 */
const getLeadMarketingMeta = async (req, res) => {
  try {
    const isLmScope = req.query.scope === 'lead_marketing';
    const lmScopeMatch = isLmScope
      ? {
          source_panel: { $ne: 'epc_marketing' },
          lead_source: { $nin: ['epc_signup', 'store_signup', 'admin_panel', 'admin_epc', 'website_epc', 'epc_sales', 'epc_upload', 'epc_marketing'] }
        }
      : {};
    const [
      primarySegments,
      subgroups,
      groups,
      lmUploadedGroupNames,
      lmUploadedEpcTypes,
      settings,
      customFields,
      lookups,
      senders,
      templates,
      purposes,
      platformConfig,
      platformProfile,
      indiaKits,
      coreKits,
      tenderKits,
      coupons,
      warehouses,
      websiteForms,
      groupAreaAgg
    ] = await Promise.all([
      LeadPrimarySegment.updateOne(
        { key: 'custom_segment' },
        {
          $setOnInsert: {
            key: 'custom_segment',
            name: 'Segment',
            description: 'Standalone custom groups where the group name itself is the segment and secondary group.',
            color: '#D97706',
            conversion_event_label: 'Converted',
            sort_order: 4,
            is_locked: true,
            is_active: true
          }
        },
        { upsert: true }
      )
        .then(() => LeadPrimarySegment.find({ is_active: true }).sort({ sort_order: 1 }).lean())
        .catch(() => LeadPrimarySegment.find({ is_active: true }).sort({ sort_order: 1 }).lean()),
      LeadSubgroup.find({ deleted_at: null, is_active: true }).sort({ sort_order: 1, name: 1 }).lean(),
      listAllGroups({ scope: 'all' }).catch(() => []),
      LeadMaster.distinct('group_names', {
        deleted_at: null,
        is_archived: { $ne: true },
        ...lmScopeMatch,
        $or: [
          ...(isLmScope ? [{ source_panel: 'lead_marketing' }] : []),
          { lead_source: { $in: ['upload', 'manual', 'csv', 'excel', 'bulk_upload', 'csv_import', 'excel_import'] } },
          { 'import_batch_ids.0': { $exists: true } }
        ]
      }).catch(() => []),
      LeadMaster.distinct('epc_type', {
        deleted_at: null,
        is_archived: { $ne: true },
        ...lmScopeMatch,
        epc_type: { $nin: [null, ''] }
      }).catch(() => []),
      LeadMarketingSettings.findOne({ key: 'global' }).lean(),
      LeadCustomField.find({ is_active: true }).sort({ created_at: 1 }).lean(),
      buildMasterLookups(),
      MarketingSender ? MarketingSender.find({}).select('name email_provider sender_email sender_name from_email from_name wa_business_name wa_number phone_number_id type status is_active is_default').lean().catch(() => []) : [],
      MarketingTemplate ? MarketingTemplate.find({ is_active: true }).select('channel name subject preview_text wa_template_name language body_text type tags purpose sub_heading html_content banner_url brochure_pdf_url blocks_json').sort({ created_at: -1 }).lean().catch(() => []) : [],
      purposeConfigService.getPurposeConfigs({ activeOnly: true, panel: 'lead_marketing' }).catch(() => []),
      purposeConfigService.getPlatformConfig().catch(() => null),
      purposeConfigService.getPlatformMarketingProfile().catch(() => null),
      WarehouseComboKit ? WarehouseComboKit.find({ deleted_at: null, is_active: true }).select('name capacity mrp selling_price wholesale_price warehouse_id state_id description image').sort({ name: 1 }).limit(150).lean().catch(() => []) : [],
      CoreWarehouseComboKit ? CoreWarehouseComboKit.find({ deleted_at: null, is_active: true }).select('name capacity mrp selling_price wholesale_price warehouse_id state_id description image').sort({ name: 1 }).limit(150).lean().catch(() => []) : [],
      GovtTenderKit ? GovtTenderKit.find({ deleted_at: null, is_active: true }).select('name tender_name scheme_name capacity state_name state_id price description').sort({ name: 1 }).limit(150).lean().catch(() => []) : [],
      OfferMaster ? OfferMaster.find({
        deleted_at: null,
        is_active: true,
        status: { $ne: 'disabled' },
        is_campaign_only: true,
        source_panel: 'lead_marketing',
        $or: [{ offer_type: 'coupon' }, { coupon_code: { $ne: null } }]
      }).select('offer_name coupon_code discount_type discount_value end_date is_active status source_panel is_campaign_only').sort({ created_at: -1 }).lean().catch(() => []) : [],
      CompanyWarehouse ? CompanyWarehouse.find({ deleted_at: null, status_code: { $ne: 'inactive' } }).select('warehouse_name warehouse_code level_1 address').sort({ warehouse_name: 1 }).lean().catch(() => []) : [],
      WebsiteFormMapping ? WebsiteFormMapping.find({}).select('form_name form_code target_url').lean().catch(() => []) : [],
      LeadMaster.aggregate([
        { $match: { deleted_at: null, is_archived: { $ne: true }, ...lmScopeMatch } },
        {
          $project: {
            state_name: 1,
            cluster_name: 1,
            district_name: 1,
            groups: {
              $setUnion: [
                { $ifNull: ['$group_names', []] },
                { $ifNull: ['$subgroup_names', []] }
              ]
            }
          }
        },
        { $unwind: '$groups' },
        { $match: { groups: { $nin: [null, ''] } } },
        {
          $group: {
            _id: { $toLower: { $trim: { input: '$groups' } } },
            states: { $addToSet: '$state_name' },
            clusters: { $addToSet: '$cluster_name' },
            districts: { $addToSet: '$district_name' }
          }
        }
      ]).catch(() => [])
    ]);

    const cleanAreaList = (arr, ignoreVals = []) =>
      Array.from(
        new Set(
          (Array.isArray(arr) ? arr : [])
            .map((v) => String(v || '').trim())
            .filter((v) => v && !ignoreVals.includes(v.toLowerCase()))
        )
      );

    const areaByGroupKey = new Map();
    (Array.isArray(groupAreaAgg) ? groupAreaAgg : []).forEach((row) => {
      if (!row?._id) return;
      areaByGroupKey.set(String(row._id).trim().toLowerCase(), {
        state_names: cleanAreaList(row.states, ['unspecified state', 'all']),
        cluster_names: cleanAreaList(row.clusters, ['unassigned cluster', 'all']),
        district_names: cleanAreaList(row.districts, ['unspecified district', 'all'])
      });
    });

    const kitsMap = new Map();
    [...(coreKits || []), ...(indiaKits || [])].forEach((k) => {
      if (k?._id) kitsMap.set(String(k._id), { ...k, id: String(k._id), source_type: 'combo_kit' });
    });

    const mergedGroupsMap = new Map();
    (Array.isArray(groups) ? groups : [])
      .filter((g) => g?.group_type !== 'kit')
      .forEach((g) => {
        const name = String(g?.name || g || '').trim();
        if (name && !mergedGroupsMap.has(name.toLowerCase())) {
          mergedGroupsMap.set(name.toLowerCase(), typeof g === 'object' ? g : { _id: name, name });
        }
      });
    (Array.isArray(lmUploadedGroupNames) ? lmUploadedGroupNames : []).forEach((gName) => {
      const name = String(gName || '').trim();
      if (name && !mergedGroupsMap.has(name.toLowerCase())) {
        mergedGroupsMap.set(name.toLowerCase(), { _id: name, name, source: 'uploaded' });
      }
    });

    for (const [key, grpObj] of mergedGroupsMap.entries()) {
      const areaMeta = areaByGroupKey.get(key) || { state_names: [], cluster_names: [], district_names: [] };
      mergedGroupsMap.set(key, {
        ...grpObj,
        state_names: Array.from(new Set([...(grpObj.state_names || []), ...areaMeta.state_names])),
        cluster_names: Array.from(new Set([...(grpObj.cluster_names || []), ...areaMeta.cluster_names])),
        district_names: Array.from(new Set([...(grpObj.district_names || []), ...areaMeta.district_names]))
      });
    }

    const epcTypesList = (Array.isArray(lmUploadedEpcTypes) ? lmUploadedEpcTypes : [])
      .map((t) => String(t || '').trim())
      .filter(Boolean)
      .map((name) => ({ _id: name, name }));

    res.json({
      success: true,
      data: {
        primary_segments: primarySegments,
        subgroups,
        groups: Array.from(mergedGroupsMap.values()),
        epc_types: epcTypesList,
        settings,
        custom_fields: customFields,
        countries: lookups.countries,
        states: lookups.states,
        districts: lookups.districts,
        clusters: lookups.clusters,
        bdes: lookups.bdes,
        email_senders: senders.filter((s) => s.type === 'email' || !s.type),
        email_templates: templates.filter((t) => t.channel === 'email' || !t.channel),
        whatsapp_senders: senders.filter((s) => s.type === 'whatsapp'),
        whatsapp_templates: templates.filter((t) => t.channel === 'whatsapp'),
        purposes,
        platform_links: platformConfig?.platform_links || [],
        platform_profile: platformProfile,
        kits: Array.from(kitsMap.values()),
        tender_kits: tenderKits || [],
        coupons: coupons || [],
        warehouses: warehouses || [],
        website_forms: websiteForms || []
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Build reusable Mongo filter from query/body parameters (shared across leads list, campaigns & exports)
 */
const buildLeadFilterQuery = (params = {}) => {
  const q = {
    deleted_at: null,
    ...(params.include_archived === 'true' ? {} : { is_archived: { $ne: true } }),
  };
  if (params.primary_segment_key && VALID_PRIMARY_SEGMENTS.includes(params.primary_segment_key)) {
    q.primary_segment_key = params.primary_segment_key;
  }
  if (Array.isArray(params.primary_segments) && params.primary_segments.length > 0) {
    q.primary_segment_key = { $in: params.primary_segments.filter((k) => VALID_PRIMARY_SEGMENTS.includes(k)) };
  }
  if (params.subgroup_id && mongoose.Types.ObjectId.isValid(String(params.subgroup_id))) {
    q.subgroup_ids = new mongoose.Types.ObjectId(String(params.subgroup_id));
  }
  if (Array.isArray(params.subgroup_ids) && params.subgroup_ids.length > 0) {
    const validSub = params.subgroup_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)));
    if (validSub.length > 0) q.subgroup_ids = { $in: validSub };
  }
  const groupParam = params.group_id || params.group;
  if (groupParam && groupParam !== 'ALL' && groupParam !== 'all') {
    const gStr = String(groupParam).trim();
    const gOr = [
      { group_names: new RegExp(`^${gStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      { subgroup_names: new RegExp(`^${gStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    ];
    if (mongoose.Types.ObjectId.isValid(gStr)) {
      const oid = new mongoose.Types.ObjectId(gStr);
      gOr.push({ group_ids: oid }, { subgroup_ids: oid });
    }
    q.$and = [...(q.$and || []), { $or: gOr }];
  }
  if (params.country_name && params.country_name !== 'ALL') {
    q.country_name = new RegExp(`^${String(params.country_name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (params.state_name && params.state_name !== 'ALL') {
    q.state_name = new RegExp(`^${String(params.state_name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (params.district_name && params.district_name !== 'ALL') {
    q.district_name = new RegExp(`^${String(params.district_name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (params.cluster_name && params.cluster_name !== 'ALL') {
    q.cluster_name = new RegExp(`^${String(params.cluster_name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (params.lead_status && params.lead_status !== 'ALL') {
    q.lead_status = params.lead_status;
  }
  if (params.lead_source && params.lead_source !== 'ALL') {
    q.lead_source = params.lead_source;
  }
  if (params.epc_type && params.epc_type !== 'ALL') {
    q.epc_type = new RegExp(`^${String(params.epc_type).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (params.assigned_bde_id && params.assigned_bde_id !== 'ALL') {
    if (params.assigned_bde_id === 'UNASSIGNED') {
      q.assigned_bde_id = null;
    } else if (mongoose.Types.ObjectId.isValid(String(params.assigned_bde_id))) {
      q.assigned_bde_id = new mongoose.Types.ObjectId(String(params.assigned_bde_id));
    }
  }
  if (params.is_active === 'true' || params.is_active === true) q.is_active = true;
  if (params.is_active === 'false' || params.is_active === false) q.is_active = false;
  if (params.is_unsubscribed === 'true') q.is_unsubscribed = true;

  const dateRange = buildDateRangeFilter(params.date_preset, params.start_date, params.end_date);
  if (dateRange) q.created_at = dateRange;

  if (params.scope === 'lead_marketing') {
    q.$and = [
      ...(q.$and || []),
      { source_panel: { $ne: 'epc_marketing' } },
      {
        $or: [
          { source_panel: 'lead_marketing' },
          { lead_source: { $in: ['upload', 'manual', 'csv', 'excel', 'bulk_upload', 'csv_import', 'excel_import'] } },
          { 'import_batch_ids.0': { $exists: true } }
        ]
      },
      {
        lead_source: { $nin: ['epc_signup', 'store_signup', 'admin_panel', 'admin_epc', 'website_epc', 'epc_sales', 'epc_upload', 'epc_marketing'] }
      }
    ];
  }
  if (params.search && String(params.search).trim()) {
    const rx = new RegExp(String(params.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [
      { lead_id: rx },
      { company_name: rx },
      { contact_person: rx },
      { email: rx },
      { mobile_number: rx },
      { gst_number: rx }
    ];
  }
  return q;
};

/**
 * GET /leads — Central Lead Database (search, multi-filter, paginate)
 */
const listLeads = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));

    if (req.query.scope === 'epc_marketing') {
      const { page: _p, limit: _l, ...filterParams } = req.query;
      const cacheKey = `epc_mkt_${JSON.stringify(filterParams)}`;
      let allEpcs = req.query.refresh === 'true' ? null : epcListCache.get(cacheKey);
      if (!allEpcs) {
        allEpcs = await fetchUnifiedPlatformEpcs(req.query);
        epcListCache.set(cacheKey, allEpcs);
      }
      const multiStateKey = 'epc_mkt_multi_state_summary';
      let multiStateGroup = req.query.refresh === 'true' ? null : epcListCache.get(multiStateKey);
      if (!multiStateGroup) {
        multiStateGroup = await getMultiStateEpcGroupSummary();
        epcListCache.set(multiStateKey, multiStateGroup);
      }
      const total = allEpcs.length;
      const paged = allEpcs.slice((page - 1) * limit, page * limit);
      return res.json({
        success: true,
        data: {
          leads: paged,
          pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
          segment_summary: [],
          multi_state_group: multiStateGroup
        }
      });
    }

    const filter = buildLeadFilterQuery(req.query);

    const [leads, total, segmentCounts] = await Promise.all([
      LeadMaster.find(filter)
        .sort({ created_at: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      LeadMaster.countDocuments(filter),
      LeadMaster.aggregate([
        { $match: filter },
        {
          $group: {
            _id: '$primary_segment_key',
            count: { $sum: 1 },
            active: { $sum: { $cond: ['$is_active', 1, 0] } },
            unsubscribed: { $sum: { $cond: ['$is_unsubscribed', 1, 0] } }
          }
        }
      ])
    ]);

    res.json({
      success: true,
      data: {
        leads,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
        segment_summary: segmentCounts
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /leads — Create a single lead with mandatory Primary Segment + Duplicate Detection
 */
const createLead = async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.company_name || !String(body.company_name).trim()) {
      return res.status(400).json({ success: false, message: 'Company Name is mandatory.' });
    }
    if (!VALID_PRIMARY_SEGMENTS.includes(body.primary_segment_key)) {
      return res.status(400).json({ success: false, message: 'Valid Primary Segment (Franchisee Leads / EPC Signup Leads / EPC Sales Leads) is mandatory.' });
    }

    const email = normalizeEmail(body.email);
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Invalid email format.' });
    }
    const mobileNormalized = normalizePhone10(body.mobile_number);
    const gstNumber = body.gst_number ? String(body.gst_number).trim().toUpperCase() : null;

    const leadIdInput = body.lead_id ? String(body.lead_id).trim() : null;

    // 1. Keep lead_id globally unique
    if (leadIdInput) {
      const existingById = await LeadMaster.findOne({ deleted_at: null, lead_id: leadIdInput }).lean();
      if (existingById) {
        return res.status(409).json({
          success: false,
          message: `Duplicate Lead ID detected (${existingById.lead_id} - ${existingById.company_name}).`,
          duplicate: existingById
        });
      }
    }

    // 2. Resolve target groups & enforce SINGLE DB document per email/mobile in lm_marketing_leads:
    //    - Existing candidate + NEW group(s) -> merge new group(s) into the existing doc (no duplicate DB doc).
    //    - Existing candidate + SAME group(s) -> block with 409.
    const resolveGroups = await createGroupAssignmentResolver();
    const rowGroupText = String(body.group || body.group_name || body.kit_group || body.groups || '').trim();
    const rawGroupIds = Array.isArray(body.group_ids) ? body.group_ids : (body.group_id ? [body.group_id] : []);
    const rawGroupNames = Array.isArray(body.group_names) ? body.group_names : (body.group_name ? [body.group_name] : []);
    const groupMeta = await resolveGroups({
      defaultGroupIds: rawGroupIds,
      defaultGroupNames: rawGroupNames,
      rowGroupText
    });

    const dupOr = [];
    if (email) dupOr.push({ email });
    if (mobileNormalized && mobileNormalized.length >= 10) dupOr.push({ mobile_normalized: mobileNormalized });
    if (dupOr.length > 0) {
      const existingGlobal = await LeadMaster.findOne({
        deleted_at: null,
        $or: dupOr
      });
      if (existingGlobal) {
        const existingIdSet = new Set((existingGlobal.group_ids || []).map((id) => String(id)));
        const existingNameSet = new Set((existingGlobal.group_names || []).map((n) => String(n || '').trim().toLowerCase()));
        const newIds = (groupMeta.group_ids || []).filter((id) => !existingIdSet.has(String(id)));
        const newNames = (groupMeta.group_names || []).filter((n) => !existingNameSet.has(String(n || '').trim().toLowerCase()));

        if (newIds.length === 0 && newNames.length === 0) {
          const matchedOn = email && existingGlobal.email === email ? 'Email' : 'Mobile number';
          const grpLabel = groupMeta.group_names.length > 0 ? groupMeta.group_names.join(', ') : body.primary_segment_key;
          return res.status(409).json({
            success: false,
            message: `${matchedOn} already exists in group "${grpLabel}" (${existingGlobal.lead_id} - ${existingGlobal.company_name}). Each group can have only one lead per email/mobile.`,
            duplicate: existingGlobal
          });
        }

        const actorName = req.user?.name || 'Admin';
        const addToSet = {};
        if (newIds.length > 0) addToSet.group_ids = { $each: newIds };
        if (newNames.length > 0) addToSet.group_names = { $each: newNames };
        const setBlank = {};
        if (!existingGlobal.email && email) setBlank.email = email;
        if (!existingGlobal.mobile_normalized && mobileNormalized) {
          setBlank.mobile_normalized = mobileNormalized;
          setBlank.mobile_number = String(body.mobile_number || '').trim();
        }
        if (!existingGlobal.contact_person && body.contact_person) setBlank.contact_person = String(body.contact_person).trim();
        if (!existingGlobal.gst_number && gstNumber) setBlank.gst_number = gstNumber;
        if (!existingGlobal.kit_capacity_kw && groupMeta.kit_capacity_kw) setBlank.kit_capacity_kw = groupMeta.kit_capacity_kw;

        const updateOps = {
          $addToSet: addToSet,
          $push: {
            source_histories: {
              source: String(body.lead_source || 'manual').trim(),
              primary_segment_key: body.primary_segment_key,
              subgroup_names: newNames,
              recorded_at: new Date()
            }
          }
        };
        if (Object.keys(setBlank).length > 0) updateOps.$set = setBlank;

        const mergedLead = await LeadMaster.findByIdAndUpdate(existingGlobal._id, updateOps, { new: true });
        if (Array.isArray(body.subgroup_ids) && body.subgroup_ids.length > 0) {
          await syncLeadSubgroupMappings(mergedLead, Array.from(new Set([...(mergedLead.subgroup_ids || []).map(String), ...body.subgroup_ids.map(String)])), actorName);
        }
        await logAudit(req, {
          action: 'MERGE_LEAD_GROUP',
          entity_type: 'lm_marketing_leads',
          entity_id: mergedLead.lead_id,
          summary: `Merged existing lead ${mergedLead.lead_id} into group(s): ${newNames.join(', ') || newIds.join(', ')}`
        });
        return res.status(200).json({
          success: true,
          merged: true,
          message: `Existing lead ${mergedLead.lead_id} updated with new group(s): ${newNames.join(', ') || 'assigned'}. No duplicate DB record created.`,
          data: mergedLead
        });
      }
    }

    const lookups = await buildMasterLookups();
    const resolved = lookups.resolve({
      country: body.country_name,
      state: body.state_name,
      district: body.district_name,
      cluster: body.cluster_name,
      bde: body.assigned_bde_id || body.assigned_bde_name
    });

    const leadCode = await generateUniqueCode(LeadMaster, 'lead_id', 'LD');
    const actorName = req.user?.name || 'Admin';

    // Check global MarketingUnsubscribe
    const isGloballyUnsubscribed =
      MarketingUnsubscribe && email
        ? Boolean(await MarketingUnsubscribe.exists({ email, is_active: true }))
        : false;

    const leadDoc = await LeadMaster.create({
      lead_id: leadCode,
      company_name: String(body.company_name).trim(),
      contact_person: String(body.contact_person || '').trim(),
      email: email || null,
      country_code: String(body.country_code || '+91').trim(),
      mobile_number: body.mobile_number ? String(body.mobile_number).trim() : null,
      mobile_normalized: mobileNormalized || null,
      ...resolved,
      pincode: body.pincode ? String(body.pincode).trim() : null,
      primary_segment_key: body.primary_segment_key,
      group_ids: groupMeta.group_ids,
      group_names: groupMeta.group_names,
      kit_capacity_kw: groupMeta.kit_capacity_kw,
      lead_source: String(body.lead_source || 'manual').trim(),
      source_panel: ['epc_marketing', 'lead_marketing'].includes(body.source_panel) ? body.source_panel : 'lead_marketing',
      source_histories: [
        {
          source: String(body.lead_source || 'manual').trim(),
          primary_segment_key: body.primary_segment_key,
          recorded_at: new Date()
        }
      ],
      gst_number: gstNumber,
      lead_status: isGloballyUnsubscribed ? 'Unsubscribed' : String(body.lead_status || 'New').trim(),
      remarks: String(body.remarks || '').trim(),
      custom_fields: body.custom_fields || {},
      is_unsubscribed: isGloballyUnsubscribed,
      unsubscribed_at: isGloballyUnsubscribed ? new Date() : null,
      created_by: req.user?._id || null
    });

    await syncLeadSubgroupMappings(leadDoc, body.subgroup_ids || [], actorName);

    if (leadDoc.assigned_bde_id) {
      await LeadBdeMapping.create({
        lead_id: leadDoc._id,
        bde_id: leadDoc.assigned_bde_id,
        bde_name: leadDoc.assigned_bde_name || '',
        assigned_by_name: actorName
      });
    }

    await LeadActivity.create({
      lead_id: leadDoc._id,
      lead_code: leadDoc.lead_id,
      activity_type: 'note',
      notes: `Lead created under segment "${leadDoc.primary_segment_key}" (${leadDoc.lead_source}).`,
      actor_name: actorName
    });

    await logAudit(req, {
      action: 'CREATE_LEAD',
      entity_type: 'lm_marketing_leads',
      entity_id: leadDoc.lead_id,
      summary: `Created lead ${leadDoc.company_name} (${leadDoc.lead_id})`
    });

    res.status(201).json({ success: true, data: leadDoc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET /leads/:id — Complete Lead Profile + Campaigns + Activities + Conversions + Merge History
 */
const getLeadDetail = async (req, res) => {
  try {
    const id = req.params.id;
    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id, deleted_at: null } : { lead_id: id, deleted_at: null };
    const lead = await LeadMaster.findOne(query).lean();
    if (!lead) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const [activities, campaignHistory, conversions, bdeHistory] = await Promise.all([
      LeadActivity.find({ lead_id: lead._id }).sort({ occurred_at: -1 }).limit(100).lean(),
      LeadCampaignRecipient.find({ lead_id: lead._id })
        .populate('campaign_id', 'campaign_code campaign_name subject status started_at')
        .sort({ created_at: -1 })
        .lean(),
      LeadConversion.find({ lead_id: lead._id })
        .populate('first_touch_campaign_id', 'campaign_code campaign_name')
        .populate('last_touch_campaign_id', 'campaign_code campaign_name')
        .sort({ converted_at: -1 })
        .lean(),
      LeadBdeMapping.find({ lead_id: lead._id }).sort({ assigned_at: -1 }).lean()
    ]);

    res.json({
      success: true,
      data: {
        lead,
        activities,
        campaign_history: campaignHistory,
        conversions,
        bde_history: bdeHistory
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * PUT /leads/:id — Update lead fields, primary segment, subgroups, BDE, status, suppression
 */
const updateLead = async (req, res) => {
  try {
    const lead = await LeadMaster.findOne({ _id: req.params.id, deleted_at: null });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const body = req.body || {};
    const actorName = req.user?.name || 'Admin';
    const prevStatus = lead.lead_status;
    const prevBdeId = lead.assigned_bde_id ? String(lead.assigned_bde_id) : null;
    const prevSeg = lead.primary_segment_key;
    const prevEmail = normalizeEmail(lead.email);
    const prevMobile = lead.mobile_normalized || normalizePhone10(lead.mobile_number);

    if (body.company_name) lead.company_name = String(body.company_name).trim();
    if (body.contact_person !== undefined) lead.contact_person = String(body.contact_person || '').trim();
    if (body.email !== undefined) {
      const cleanEm = normalizeEmail(body.email);
      if (cleanEm && !isValidEmail(cleanEm)) {
        return res.status(400).json({ success: false, message: 'Invalid Email ID format' });
      }
      lead.email = cleanEm || null;
    }
    if (body.country_code !== undefined) lead.country_code = String(body.country_code || '+91').trim();
    if (body.mobile_number !== undefined) {
      lead.mobile_number = body.mobile_number ? String(body.mobile_number).trim() : null;
      lead.mobile_normalized = normalizePhone10(body.mobile_number) || null;
    }
    if (body.gst_number !== undefined) {
      lead.gst_number = body.gst_number ? String(body.gst_number).trim().toUpperCase() : null;
    }

    // Strict ownership lock on edit: a lead's email or mobile cannot be changed to match ANY other lead (same group or cross group).
    if (body.email !== undefined && lead.email && lead.email !== prevEmail) {
      const existingEmailOwner = await LeadMaster.findOne({
        _id: { $ne: lead._id },
        deleted_at: null,
        email: lead.email
      }).lean();
      if (existingEmailOwner) {
        return res.status(409).json({
          success: false,
          message: `Cannot change email: "${lead.email}" already belongs to another lead (${existingEmailOwner.lead_id} - ${existingEmailOwner.company_name}).`
        });
      }
    }
    if (body.mobile_number !== undefined && lead.mobile_normalized && lead.mobile_normalized.length >= 10 && lead.mobile_normalized !== prevMobile) {
      const existingMobileOwner = await LeadMaster.findOne({
        _id: { $ne: lead._id },
        deleted_at: null,
        mobile_normalized: lead.mobile_normalized
      }).lean();
      if (existingMobileOwner) {
        return res.status(409).json({
          success: false,
          message: `Cannot change mobile number: "${lead.mobile_normalized}" already belongs to another lead (${existingMobileOwner.lead_id} - ${existingMobileOwner.company_name}).`
        });
      }
    }

    // If groups are being modified on edit, prevent moving/assigning a duplicate email/mobile into a group that already contains it.
    if (body.group_ids !== undefined || body.group_names !== undefined || body.group_name !== undefined || body.group !== undefined) {
      const resolveGroups = await createGroupAssignmentResolver();
      const rawGroupIds = Array.isArray(body.group_ids) ? body.group_ids : [];
      const rawGroupNames = Array.isArray(body.group_names) ? body.group_names : (body.group_name ? [body.group_name] : []);
      const rowGroupText = String(body.group || '').trim();
      const nextGroupMeta = await resolveGroups({
        defaultGroupIds: rawGroupIds,
        defaultGroupNames: rawGroupNames,
        rowGroupText
      });
      const grpDupOr = [];
      if (lead.email) grpDupOr.push({ email: lead.email });
      if (lead.mobile_normalized && lead.mobile_normalized.length >= 10) grpDupOr.push({ mobile_normalized: lead.mobile_normalized });
      if (grpDupOr.length > 0) {
        const nextSegKey = (body.primary_segment_key && VALID_PRIMARY_SEGMENTS.includes(body.primary_segment_key))
          ? body.primary_segment_key
          : lead.primary_segment_key;
        const sameGroupMatch = buildSameGroupMongoMatch({
          groupIds: nextGroupMeta.group_ids,
          groupNames: nextGroupMeta.group_names,
          primarySegmentKey: nextSegKey
        });
        const conflictInGroup = await LeadMaster.findOne({
          _id: { $ne: lead._id },
          deleted_at: null,
          $and: [sameGroupMatch, { $or: grpDupOr }]
        }).lean();
        if (conflictInGroup) {
          const matchedOn = lead.email && conflictInGroup.email === lead.email ? 'Email' : 'Mobile number';
          const grpLabel = nextGroupMeta.group_names.length > 0 ? nextGroupMeta.group_names.join(', ') : nextSegKey;
          return res.status(409).json({
            success: false,
            message: `${matchedOn} already exists in target group "${grpLabel}" (${conflictInGroup.lead_id} - ${conflictInGroup.company_name}).`
          });
        }
      }
      lead.group_ids = nextGroupMeta.group_ids;
      lead.group_names = nextGroupMeta.group_names;
      lead.kit_capacity_kw = nextGroupMeta.kit_capacity_kw;
    }
    if (body.lead_source !== undefined) lead.lead_source = String(body.lead_source || 'manual').trim();
    if (body.remarks !== undefined) lead.remarks = String(body.remarks || '').trim();
    if (body.custom_fields !== undefined) lead.custom_fields = { ...(lead.custom_fields || {}), ...(body.custom_fields || {}) };
    if (body.is_active !== undefined) lead.is_active = Boolean(body.is_active);
    if (body.is_unsubscribed !== undefined) {
      lead.is_unsubscribed = Boolean(body.is_unsubscribed);
      lead.unsubscribed_at = lead.is_unsubscribed ? (lead.unsubscribed_at || new Date()) : null;
      if (lead.is_unsubscribed) lead.lead_status = 'Unsubscribed';
    }
    if (body.lead_status && !lead.is_unsubscribed) {
      lead.lead_status = String(body.lead_status).trim();
    }
    if (body.primary_segment_key && VALID_PRIMARY_SEGMENTS.includes(body.primary_segment_key)) {
      lead.primary_segment_key = body.primary_segment_key;
    }

    if (
      body.country_name !== undefined ||
      body.state_name !== undefined ||
      body.district_name !== undefined ||
      body.cluster_name !== undefined ||
      body.assigned_bde_id !== undefined
    ) {
      const lookups = await buildMasterLookups();
      const resolved = lookups.resolve({
        country: body.country_name ?? lead.country_name,
        state: body.state_name ?? lead.state_name,
        district: body.district_name ?? lead.district_name,
        cluster: body.cluster_name ?? lead.cluster_name,
        bde: body.assigned_bde_id !== undefined ? body.assigned_bde_id : lead.assigned_bde_id
      });
      Object.assign(lead, resolved);
    }

    await lead.save();

    if (Array.isArray(body.subgroup_ids)) {
      await syncLeadSubgroupMappings(lead, body.subgroup_ids, actorName);
    }

    if (prevStatus !== lead.lead_status) {
      await LeadActivity.create({
        lead_id: lead._id,
        lead_code: lead.lead_id,
        activity_type: 'status_change',
        old_value: prevStatus,
        new_value: lead.lead_status,
        notes: `Status changed from "${prevStatus}" to "${lead.lead_status}"`,
        actor_name: actorName
      });
    }
    if (prevSeg !== lead.primary_segment_key) {
      await LeadActivity.create({
        lead_id: lead._id,
        lead_code: lead.lead_id,
        activity_type: 'segment_change',
        old_value: prevSeg,
        new_value: lead.primary_segment_key,
        notes: `Primary segment switched from "${prevSeg}" to "${lead.primary_segment_key}"`,
        actor_name: actorName
      });
    }
    const newBdeId = lead.assigned_bde_id ? String(lead.assigned_bde_id) : null;
    if (newBdeId && newBdeId !== prevBdeId) {
      await LeadBdeMapping.updateMany({ lead_id: lead._id, is_current: true }, { $set: { is_current: false, unassigned_at: new Date() } });
      await LeadBdeMapping.create({
        lead_id: lead._id,
        bde_id: lead.assigned_bde_id,
        bde_name: lead.assigned_bde_name || '',
        assigned_by_name: actorName
      });
      await LeadActivity.create({
        lead_id: lead._id,
        lead_code: lead.lead_id,
        activity_type: 'bde_assigned',
        bde_id: lead.assigned_bde_id,
        bde_name: lead.assigned_bde_name,
        notes: `Lead assigned to BDE: ${lead.assigned_bde_name}`,
        actor_name: actorName
      });
    }

    await logAudit(req, {
      action: 'UPDATE_LEAD',
      entity_type: 'lm_marketing_leads',
      entity_id: lead.lead_id,
      summary: `Updated lead ${lead.company_name}`
    });

    res.json({ success: true, data: lead });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /leads/bulk-action — Assign BDE, update status, tag subgroups, enable/disable, suppress
 */
const bulkUpdateLeads = async (req, res) => {
  try {
    const { lead_ids = [], items = [], action, value, scope = '' } = req.body || {};
    const normalizedItems = Array.isArray(items) && items.length > 0
      ? items
        .filter((it) => it && mongoose.Types.ObjectId.isValid(String(it.id || it._id)))
        .map((it) => ({
          id: new mongoose.Types.ObjectId(String(it.id || it._id)),
          entity_type: String(it.entity_type || 'marketing_lead')
        }))
      : (Array.isArray(lead_ids) ? lead_ids : [])
        .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
        .map((id) => ({
          id: new mongoose.Types.ObjectId(String(id)),
          entity_type: 'marketing_lead'
        }));

    const validIds = normalizedItems.map((it) => it.id);
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one record.' });
    }
    const actorName = req.user?.name || 'Admin';
    let modified = 0;

    if (action === 'assign_bde') {
      const lookups = await buildMasterLookups();
      const resolved = lookups.resolve({ bde: value });
      if (!resolved.assigned_bde_id) {
        return res.status(400).json({ success: false, message: 'Invalid BDE selected.' });
      }
      const r = await LeadMaster.updateMany(
        { _id: { $in: validIds }, deleted_at: null },
        { $set: { assigned_bde_id: resolved.assigned_bde_id, assigned_bde_name: resolved.assigned_bde_name } }
      );
      modified = r.modifiedCount;
      await LeadBdeMapping.updateMany({ lead_id: { $in: validIds }, is_current: true }, { $set: { is_current: false, unassigned_at: new Date() } });
      await LeadBdeMapping.insertMany(
        validIds.map((lid) => ({
          lead_id: lid,
          bde_id: resolved.assigned_bde_id,
          bde_name: resolved.assigned_bde_name,
          assigned_by_name: actorName
        }))
      );
    } else if (action === 'update_status' && value) {
      const r = await LeadMaster.updateMany(
        { _id: { $in: validIds }, deleted_at: null },
        { $set: { lead_status: String(value).trim() } }
      );
      modified = r.modifiedCount;
    } else if (action === 'enable') {
      const r = await LeadMaster.updateMany({ _id: { $in: validIds } }, { $set: { is_active: true } });
      modified = r.modifiedCount;
    } else if (action === 'disable') {
      const r = await LeadMaster.updateMany({ _id: { $in: validIds } }, { $set: { is_active: false } });
      modified = r.modifiedCount;
    } else if (action === 'unsubscribe') {
      const r = await LeadMaster.updateMany(
        { _id: { $in: validIds } },
        { $set: { is_unsubscribed: true, unsubscribed_at: new Date(), lead_status: 'Unsubscribed' } }
      );
      modified = r.modifiedCount;
    } else if (action === 'archive') {
      const { createArchiveRequestForEntity } = require('../../controller/archive.management.handler');
      const reason = value ? String(value).trim() : 'Archived from Central Lead Database';
      const reqRole = scope === 'epc_marketing' ? 'epc_marketing' : 'lead_marketing';
      for (const it of normalizedItems) {
        await createArchiveRequestForEntity({
          entityType: it.entity_type || 'marketing_lead',
          id: it.id,
          requestedById: req.user?.id || null,
          requestedByRole: reqRole,
          requestedByName: actorName,
          reason,
        }).catch(() => null);
        modified += 1;
      }
    } else if (action === 'delete') {
      const { EpcAccount, WebsiteEpcLead, ArchiveRequest } = require('../../models/india_solarshop_db');
      const { EpcCompany } = require('../../models/india_core_db');
      const byType = {
        marketing_lead: [],
        epc_account: [],
        epc_company: [],
        epc_lead: []
      };
      for (const it of normalizedItems) {
        if (byType[it.entity_type]) byType[it.entity_type].push(it.id);
        else byType.marketing_lead.push(it.id);
      }

      if (byType.marketing_lead.length > 0) {
        const delRes = await LeadMaster.deleteMany({ _id: { $in: byType.marketing_lead } });
        await Promise.all([
          LeadSegmentMapping.deleteMany({ lead_id: { $in: byType.marketing_lead } }).catch(() => { }),
          LeadBdeMapping.deleteMany({ lead_id: { $in: byType.marketing_lead } }).catch(() => { }),
          LeadActivityLog.deleteMany({ lead_id: { $in: byType.marketing_lead } }).catch(() => { })
        ]);
        modified += delRes.deletedCount || 0;
      }
      const { cascadeCleanupEpcGst } = require('../../controller/archive.management.handler');
      if (byType.epc_account.length > 0 && EpcAccount) {
        const acctsToDelete = await EpcAccount.find({ _id: { $in: byType.epc_account } })
          .select('_id company_id gstin')
          .lean();
        const delRes = await EpcAccount.deleteMany({ _id: { $in: byType.epc_account } });
        modified += delRes.deletedCount || 0;
        await cascadeCleanupEpcGst({
          accountIds: byType.epc_account,
          companyIds: acctsToDelete.map((a) => a.company_id).filter(Boolean),
          gstins: acctsToDelete.map((a) => a.gstin).filter(Boolean),
        });
      }
      if (byType.epc_company.length > 0 && EpcCompany) {
        const delRes = await EpcCompany.deleteMany({ _id: { $in: byType.epc_company } });
        modified += delRes.deletedCount || 0;
        await cascadeCleanupEpcGst({
          companyIds: byType.epc_company,
          deletingCompanyDirectly: true,
        });
      }
      if (byType.epc_lead.length > 0 && WebsiteEpcLead) {
        const delRes = await WebsiteEpcLead.deleteMany({ _id: { $in: byType.epc_lead } });
        modified += delRes.deletedCount || 0;
      }
      if (ArchiveRequest) {
        await ArchiveRequest.deleteMany({ entity_id: { $in: validIds } }).catch(() => { });
      }
    } else if (action === 'add_subgroups' && Array.isArray(value)) {
      const docs = await LeadMaster.find({ _id: { $in: validIds }, deleted_at: null });
      for (const d of docs) {
        const merged = Array.from(new Set([...(d.subgroup_ids || []).map(String), ...value.map(String)]));
        await syncLeadSubgroupMappings(d, merged, actorName);
        modified += 1;
      }
    } else if (action === 'change_segment' && VALID_PRIMARY_SEGMENTS.includes(value)) {
      const r = await LeadMaster.updateMany(
        { _id: { $in: validIds }, deleted_at: null },
        { $set: { primary_segment_key: value, subgroup_ids: [], subgroup_names: [] } }
      );
      await LeadSegmentMapping.deleteMany({ lead_id: { $in: validIds } });
      modified = r.modifiedCount;
    }

    await logAudit(req, {
      action: `BULK_${String(action || 'UPDATE').toUpperCase()}`,
      entity_type: 'lm_marketing_leads',
      summary: `Bulk updated ${modified} leads (${action})`
    });

    res.json({ success: true, modified_count: modified });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /leads/:id/merge — Merges duplicate lead into target master lead retaining campaign & source history
 */
const mergeLeads = async (req, res) => {
  try {
    const targetId = req.params.id;
    const { duplicate_lead_id } = req.body || {};
    if (!targetId || !duplicate_lead_id || targetId === duplicate_lead_id) {
      return res.status(400).json({ success: false, message: 'Provide distinct target and duplicate lead IDs.' });
    }
    const [target, dup] = await Promise.all([
      LeadMaster.findOne({ _id: targetId, deleted_at: null }),
      LeadMaster.findOne({ _id: duplicate_lead_id, deleted_at: null })
    ]);
    if (!target || !dup) {
      return res.status(404).json({ success: false, message: 'Lead record not found for merge.' });
    }

    const actorName = req.user?.name || 'Admin';
    target.source_histories = [...(target.source_histories || []), ...(dup.source_histories || [])];
    target.import_batch_ids = Array.from(new Set([...(target.import_batch_ids || []), ...(dup.import_batch_ids || [])]));
    target.merge_history.push({
      merged_from_id: dup._id,
      merged_from_lead_id: dup.lead_id,
      matched_on: 'admin_merge',
      merged_by_name: actorName,
      notes: `Merged ${dup.lead_id} (${dup.company_name}) into ${target.lead_id}`
    });
    if (!target.email && dup.email) target.email = dup.email;
    if (!target.mobile_number && dup.mobile_number) {
      target.mobile_number = dup.mobile_number;
      target.mobile_normalized = dup.mobile_normalized;
    }
    if (!target.gst_number && dup.gst_number) target.gst_number = dup.gst_number;
    await target.save();

    // Reparent activities, conversions, recipients
    await Promise.all([
      LeadActivity.updateMany({ lead_id: dup._id }, { $set: { lead_id: target._id, lead_code: target.lead_id } }),
      LeadConversion.updateMany({ lead_id: dup._id }, { $set: { lead_id: target._id, lead_code: target.lead_id } }),
      LeadBdeMapping.updateMany({ lead_id: dup._id }, { $set: { lead_id: target._id } })
    ]);
    const dupRecipients = await LeadCampaignRecipient.find({ lead_id: dup._id }).lean();
    for (const r of dupRecipients) {
      const existsInTarget = await LeadCampaignRecipient.exists({ campaign_id: r.campaign_id, lead_id: target._id });
      if (!existsInTarget) {
        await LeadCampaignRecipient.updateOne({ _id: r._id }, { $set: { lead_id: target._id, lead_code: target.lead_id } });
      }
    }

    dup.deleted_at = new Date();
    dup.is_active = false;
    await dup.save();

    await LeadActivity.create({
      lead_id: target._id,
      lead_code: target.lead_id,
      activity_type: 'merge',
      notes: `Merged duplicate lead ${dup.lead_id} into this master record.`,
      actor_name: actorName
    });

    res.json({ success: true, data: target });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /leads/:id/activities & GET /bde-tracking
 */
const addLeadActivity = async (req, res) => {
  try {
    const lead = await LeadMaster.findOne({ _id: req.params.id, deleted_at: null });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const { activity_type = 'call', notes = '', outcome = '', next_followup_at = null, new_status = null } = req.body || {};
    const actorName = req.user?.name || 'Admin';

    const activity = await LeadActivity.create({
      lead_id: lead._id,
      lead_code: lead.lead_id,
      activity_type,
      bde_id: lead.assigned_bde_id || null,
      bde_name: lead.assigned_bde_name || actorName,
      notes,
      outcome,
      next_followup_at: next_followup_at ? new Date(next_followup_at) : null,
      new_value: new_status || null,
      actor_name: actorName,
      occurred_at: new Date()
    });

    lead.last_followup_at = new Date();
    if (next_followup_at) lead.next_followup_at = new Date(next_followup_at);
    if (new_status && !lead.is_unsubscribed) lead.lead_status = new_status;
    await lead.save();

    res.status(201).json({ success: true, data: activity });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getBdeTracking = async (req, res) => {
  try {
    if (req.query.sync === 'true') {
      await syncLiveConversions().catch(() => { });
    }

    const lookups = await buildMasterLookups();
    const filter = buildLeadFilterQuery({
      primary_segment_key: req.query.primary_segment_key,
      assigned_bde_id: req.query.bde_id,
      lead_status: req.query.lead_status
    });

    const [leads, recentActivities, liveBdeFollowups, liveBdeLeads] = await Promise.all([
      LeadMaster.find(filter).sort({ last_followup_at: 1, created_at: -1 }).limit(300).lean(),
      LeadActivity.find({}).sort({ occurred_at: -1 }).limit(80).lean(),
      BDEFollowUp ? BDEFollowUp.find({}).sort({ follow_up_date: -1 }).limit(50).lean().catch(() => []) : [],
      BDELead ? BDELead.find({}).select('lead_id company_name prospect_name mobile_number email lead_status current_bde_id created_at').limit(100).lean().catch(() => []) : []
    ]);

    const workloadByBde = new Map();
    for (const b of lookups.bdes) {
      workloadByBde.set(String(b._id), {
        bde_id: b._id,
        bde_code: b.bde_id,
        full_name: b.full_name,
        state_name: b.state_name || '',
        total_leads: 0,
        franchisee_leads: 0,
        epc_signup_leads: 0,
        epc_sales_leads: 0,
        custom_segment: 0,
        pending_followups: 0,
        converted_leads: 0
      });
    }

    for (const l of leads) {
      if (!l.assigned_bde_id) continue;
      const entry = workloadByBde.get(String(l.assigned_bde_id));
      if (!entry) continue;
      entry.total_leads += 1;
      if (entry[l.primary_segment_key] !== undefined) entry[l.primary_segment_key] += 1;
      if (['New', 'Not Contacted', 'Follow-up Required'].includes(l.lead_status)) entry.pending_followups += 1;
      if (
        l.lead_status === 'Converted' ||
        l.milestones?.franchisee_converted?.is_converted ||
        l.milestones?.epc_registered?.is_registered ||
        l.milestones?.epc_sales_converted?.has_order
      ) {
        entry.converted_leads += 1;
      }
    }

    res.json({
      success: true,
      data: {
        bde_workload: Array.from(workloadByBde.values()),
        leads,
        recent_activities: recentActivities,
        live_bde_followups: liveBdeFollowups,
        live_bde_leads_count: liveBdeLeads.length
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /imports/preview & POST /imports/execute — Multi-sheet Excel/CSV Dynamic Upload
 */
const previewLeadImport = async (req, res) => {
  try {
    const {
      rows = [],
      primary_segment_key,
      default_group_ids = [],
      default_group_names = []
    } = req.body || {};
    if (!VALID_PRIMARY_SEGMENTS.includes(primary_segment_key)) {
      return res.status(400).json({ success: false, message: 'Select a valid Primary Segment first.' });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No rows uploaded for preview.' });
    }

    // Single DB doc per candidate in lm_marketing_leads:
    // - If email/mobile already exists in DB in a DIFFERENT group -> merge_into_existing_group (no duplicate doc).
    // - If email/mobile already exists in the SAME group -> duplicate_db / duplicate_file.
    const existingLeads = await LeadMaster.find({ deleted_at: null })
      .select('_id lead_id company_name email mobile_normalized group_ids group_names primary_segment_key')
      .lean();

    const dbByEmail = new Map();
    const dbByPhone = new Map();
    for (const l of existingLeads) {
      const entry = {
        _id: l._id,
        lead_id: l.lead_id,
        company_name: l.company_name,
        groupKeys: new Set(buildLeadGroupKeys({ groupIds: l.group_ids, groupNames: l.group_names, primarySegmentKey: l.primary_segment_key }).keys)
      };
      const normEm = normalizeEmail(l.email);
      const normPh = l.mobile_normalized || normalizePhone10(l.mobile_number);
      if (normEm && !dbByEmail.has(normEm)) dbByEmail.set(normEm, entry);
      if (normPh && !dbByPhone.has(normPh)) dbByPhone.set(normPh, entry);
    }

    const fileGroupBuckets = new Map();
    let newValid = 0;
    let mergeCount = 0;
    let duplicatesDb = 0;
    let duplicatesFile = 0;
    let invalidCount = 0;

    const previewRows = rows.slice(0, 2500).map((row, idx) => {
      const company = String(row.company_name || '').trim();
      const emailCheck = validateLeadEmail(row.email);
      const email = emailCheck.valid ? emailCheck.email : '';
      const rawPhone = String(row.mobile_number || '').trim();
      const phoneCheck = validateLeadPhone(rawPhone, { country: row.country_name || 'India' });
      const phone10 = phoneCheck.valid ? phoneCheck.phone10 : '';

      const errors = [];
      if (!company) errors.push('Missing Company Name');
      if (!emailCheck.isEmpty && !emailCheck.valid) errors.push(emailCheck.reason || 'Invalid / Fake Email');
      if (!phoneCheck.isEmpty && !phoneCheck.valid) errors.push(phoneCheck.reason || 'Invalid / Fake Mobile Number');
      if (!email && !phone10) errors.push('Provide valid Email or Mobile Number');

      const rowGroupText = String(row.group || row.group_name || row.kit_group || row.groups || '').trim();
      const rowGroupNames = rowGroupText ? rowGroupText.split(/[,;|]+/).map((s) => s.trim()).filter(Boolean) : [];
      const mergedGroupNames = [...(Array.isArray(default_group_names) ? default_group_names : []), ...rowGroupNames];
      const { keys: targetGroupKeys, labelByKey } = buildLeadGroupKeys({
        groupIds: Array.isArray(default_group_ids) ? default_group_ids : [],
        groupNames: mergedGroupNames,
        primarySegmentKey: primary_segment_key
      });

      let status = 'valid_new';
      let duplicateMatch = null;
      if (errors.length > 0) {
        status = 'invalid';
        invalidCount += 1;
      } else {
        const existingDb = (email && dbByEmail.get(email)) || (phone10 && dbByPhone.get(phone10)) || null;
        const fileConflict = findGroupBucketConflict(fileGroupBuckets, targetGroupKeys, labelByKey, email, phone10);
        if (fileConflict) {
          status = 'duplicate_file';
          duplicatesFile += 1;
          duplicateMatch = {
            lead_id: '',
            company_name: fileConflict.group_label,
            matched_on: `${fileConflict.matched_on} repeated in file for "${fileConflict.group_label}"`
          };
        } else if (existingDb) {
          const newTargetKeys = targetGroupKeys.filter((k) => !existingDb.groupKeys.has(k));
          const matchedOn = email && dbByEmail.get(email) === existingDb ? 'email' : 'mobile';
          if (newTargetKeys.length === 0) {
            status = 'duplicate_db';
            duplicatesDb += 1;
            duplicateMatch = {
              lead_id: existingDb.lead_id || '',
              company_name: existingDb.company_name || '',
              matched_on: `${matchedOn} already in "${targetGroupKeys.map((k) => labelByKey.get(k) || k).join(', ')}"`
            };
          } else {
            status = 'valid_new';
            mergeCount += 1;
            duplicateMatch = {
              lead_id: existingDb.lead_id || '',
              company_name: existingDb.company_name || '',
              matched_on: `Will merge into existing ${existingDb.lead_id} (add group: ${newTargetKeys.map((k) => labelByKey.get(k) || k.replace(/^(id|name|ungrouped):/, '')).join(', ')})`
            };
            registerLeadInGroupBuckets(fileGroupBuckets, targetGroupKeys, email, phone10, {
              lead_id: existingDb.lead_id,
              company_name: existingDb.company_name
            });
          }
        } else {
          newValid += 1;
          registerLeadInGroupBuckets(fileGroupBuckets, targetGroupKeys, email, phone10, {
            lead_id: '',
            company_name: company
          });
        }
      }

      return {
        row_index: idx + 1,
        status,
        errors,
        duplicate_match: duplicateMatch,
        company_name: company,
        contact_person: String(row.contact_person || '').trim(),
        email,
        mobile_number: phone10 || String(row.mobile_number || '').trim()
      };
    });

    res.json({
      success: true,
      data: {
        summary: {
          total_rows: rows.length,
          valid_new: newValid,
          merge_into_existing: mergeCount,
          duplicates_in_db: duplicatesDb,
          duplicates_in_file: duplicatesFile,
          invalid_rows: invalidCount
        },
        preview_rows: previewRows
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const executeLeadImport = async (req, res) => {
  try {
    const {
      rows = [],
      file_name = 'upload.xlsx',
      sheet_names = ['Sheet1'],
      primary_segment_key,
      subgroup_ids = [],
      lead_source = 'upload',
      duplicate_rule = 'skip',
      column_mapping = {},
      default_country = 'India',
      default_state = '',
      default_district = '',
      default_cluster = '',
      default_cluster_id = '',
      default_cluster_code = '',
      override_geo = false,
      default_bde_id = '',
      default_status = 'New',
      default_remarks = '',
      default_group_ids = [],
      default_group_names = [],
      required_fields = null,
      upload_scope = 'lead_marketing'
    } = req.body || {};

    const isEpcMarketingUpload = upload_scope === 'epc_marketing';
    const effectivePrimarySegment = isEpcMarketingUpload
      ? (VALID_PRIMARY_SEGMENTS.includes(primary_segment_key) ? primary_segment_key : 'epc_signup_leads')
      : primary_segment_key;
    const effectiveLeadSource = isEpcMarketingUpload
      ? ((!lead_source || lead_source === 'upload') ? 'epc_upload' : lead_source)
      : lead_source;

    if (!isEpcMarketingUpload && !VALID_PRIMARY_SEGMENTS.includes(effectivePrimarySegment)) {
      return res.status(400).json({ success: false, message: 'Mandatory Primary Segment missing.' });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No rows supplied to import.' });
    }

    const reqSet = Array.isArray(required_fields) ? new Set(required_fields) : null;
    const batchId = await generateUniqueCode(LeadImportHistory, 'batch_id', 'IMP');
    const actorName = req.user?.name || 'Admin';
    const nextLeadCode = await reserveLeadCodeSequence(rows.length);
    const lookups = await buildMasterLookups();

    const validSubgroupIds = isEpcMarketingUpload
      ? []
      : (Array.isArray(subgroup_ids) ? subgroup_ids : [])
          .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
          .map((id) => new mongoose.Types.ObjectId(String(id)));
    const subgroups = validSubgroupIds.length
      ? await LeadSubgroup.find({ _id: { $in: validSubgroupIds }, primary_segment_key: effectivePrimarySegment, deleted_at: null }).lean()
      : [];
    const subgroupNames = subgroups.map((s) => s.name);

    // For `custom_segment`, automatically mirror every Group Name as a Secondary Group (`LeadSubgroup`)
    const customSubgroupCache = new Map();
    const ensureCustomSubgroups = async (groupNamesArr = []) => {
      if (effectivePrimarySegment !== 'custom_segment' || !Array.isArray(groupNamesArr) || groupNamesArr.length === 0) {
        return subgroups;
      }
      const combined = [...subgroups];
      const seenIds = new Set(combined.map((s) => String(s._id)));
      for (const rawName of groupNamesArr) {
        const cleanName = String(rawName || '').trim().slice(0, 150);
        if (!cleanName) continue;
        const slug = slugify(cleanName) || cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!slug) continue;
        let sgDoc = customSubgroupCache.get(slug);
        if (!sgDoc) {
          sgDoc = await LeadSubgroup.findOneAndUpdate(
            { primary_segment_key: 'custom_segment', slug },
            {
              $setOnInsert: {
                primary_segment_key: 'custom_segment',
                name: cleanName,
                slug,
                description: `Auto-created segment group for "${cleanName}"`,
                color: '#D97706',
                sort_order: 20,
                is_active: true,
                created_by: req.user?._id || null,
                deleted_at: null
              }
            },
            { upsert: true, new: true }
          ).lean().catch(() => null);
          if (sgDoc) customSubgroupCache.set(slug, sgDoc);
        }
        if (sgDoc && !seenIds.has(String(sgDoc._id))) {
          seenIds.add(String(sgDoc._id));
          combined.push(sgDoc);
        }
      }
      return combined;
    };

    // Panel-scoped deduplication:
    // - EPC Marketing (upload_scope === 'epc_marketing'): STATE-WISE UNIQUE!
    //     Same email/phone inside the SAME state is blocked; across DIFFERENT states is ALLOWED
    //     so multi-state EPCs appear in each state & automatically populate the "Multi-State EPCs" group.
    // - Lead Marketing: 1 DB document per lead globally, auto-merged across multiple groups.
    const existingFilter = isEpcMarketingUpload
      ? { deleted_at: null, source_panel: { $ne: 'lead_marketing' } }
      : { deleted_at: null, source_panel: { $ne: 'epc_marketing' } };

    const [resolveGroups, existingLeadsForGroups] = await Promise.all([
      createGroupAssignmentResolver(),
      LeadMaster.find(existingFilter)
        .select('_id lead_id company_name email mobile_normalized state_id state_name district_id district_name cluster_id cluster_name cluster_code group_ids group_names primary_segment_key contact_person gst_number kit_capacity_kw')
        .lean()
    ]);

    const cleanStateKey = (st) => String(st || '').trim().toLowerCase() || 'unspecified';
    const dbLeadByEmail = new Map();
    const dbLeadByPhone = new Map();
    for (const l of existingLeadsForGroups) {
      const entry = {
        _id: l._id,
        lead_id: l.lead_id,
        company_name: l.company_name,
        email: normalizeEmail(l.email) || '',
        mobile_normalized: l.mobile_normalized || normalizePhone10(l.mobile_number) || '',
        state_key: cleanStateKey(l.state_name),
        state_name: l.state_name || '',
        district_name: l.district_name || '',
        cluster_name: l.cluster_name || '',
        contact_person: l.contact_person || '',
        gst_number: l.gst_number || null,
        kit_capacity_kw: l.kit_capacity_kw || null,
        groupIdSet: new Set((l.group_ids || []).map((id) => String(id))),
        groupNameSet: new Set((l.group_names || []).map((n) => String(n || '').trim().toLowerCase())),
        groupKeys: new Set(buildLeadGroupKeys({ groupIds: l.group_ids, groupNames: l.group_names, primarySegmentKey: l.primary_segment_key }).keys)
      };
      const emailMapKey = isEpcMarketingUpload && entry.email ? `${entry.state_key}::${entry.email}` : entry.email;
      const phoneMapKey = isEpcMarketingUpload && entry.mobile_normalized ? `${entry.state_key}::${entry.mobile_normalized}` : entry.mobile_normalized;
      if (emailMapKey && !dbLeadByEmail.has(emailMapKey)) dbLeadByEmail.set(emailMapKey, entry);
      if (phoneMapKey && !dbLeadByPhone.has(phoneMapKey)) dbLeadByPhone.set(phoneMapKey, entry);
    }

    const unsubEmails = new Set(
      MarketingUnsubscribe
        ? (await MarketingUnsubscribe.find({ is_active: true }).select('email').lean()).map((u) => normalizeEmail(u.email)).filter(Boolean)
        : []
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let duplicatesSkipped = 0;
    let invalidCount = 0;
    const errorsSample = [];
    const skippedDetails = [];
    const bdeAssignmentsToInsert = [];

    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i] || {};
      const rawCompany = String(raw.company_name || '').trim();
      const contactPerson = String(raw.contact_person || '').trim();
      const emailCheck = validateLeadEmail(raw.email);
      const email = emailCheck.valid ? emailCheck.email : '';
      const phoneRaw = raw.mobile_number ? String(raw.mobile_number).trim() : '';
      const phoneCheck = validateLeadPhone(phoneRaw, { country: raw.country_name || default_country || 'India' });
      const phone10 = phoneCheck.valid ? phoneCheck.phone10 : '';
      const gst = raw.gst_number ? String(raw.gst_number).trim().toUpperCase() : null;
      const pincode = raw.pincode ? String(raw.pincode).replace(/\D/g, '').slice(0, 6) || null : null;
      const addressLine = raw.address_line ? String(raw.address_line).trim() : null;

      const geoOverrideActive = Boolean(override_geo);
      const effectiveStateInput = geoOverrideActive && default_state ? default_state : (raw.state_name || default_state);
      const effectiveDistrictInput = geoOverrideActive && default_district ? default_district : (raw.district_name || default_district);
      const effectiveClusterInput = geoOverrideActive && (default_cluster || default_cluster_id || default_cluster_code)
        ? (default_cluster_id || default_cluster || default_cluster_code)
        : (raw.cluster_name || raw.cluster_id || raw.cluster_code || default_cluster_id || default_cluster || default_cluster_code);

      const geo = lookups.resolve({
        country: raw.country_name || default_country,
        state: effectiveStateInput,
        district: effectiveDistrictInput,
        cluster: effectiveClusterInput,
        bde: raw.assigned_bde || raw.assigned_bde_id || raw.assigned_bde_name || default_bde_id
      });

      let invalidReason = '';
      if (reqSet) {
        if (reqSet.has('company_name') && !rawCompany) invalidReason = 'Missing Company Name';
        else if (reqSet.has('contact_person') && !contactPerson) invalidReason = 'Missing Contact Person';
        else if (reqSet.has('mobile_number') && !phoneCheck.valid) invalidReason = phoneCheck.reason || 'Missing valid Mobile Number';
        else if (reqSet.has('email') && !emailCheck.valid) invalidReason = emailCheck.reason || 'Missing or invalid / fake Email';
        else if (reqSet.has('gst_number') && !gst) invalidReason = 'Missing GSTIN / GST Number';
        else if (reqSet.has('state_name') && !geo.state_name) invalidReason = 'Missing State';
        else if (reqSet.has('district_name') && !geo.district_name) invalidReason = 'Missing District / City';
      } else if (!rawCompany) {
        invalidReason = 'Missing Company Name';
      }

      if (!invalidReason) {
        if (!emailCheck.isEmpty && !emailCheck.valid) invalidReason = emailCheck.reason || 'Invalid / fake Email';
        else if (!phoneCheck.isEmpty && !phoneCheck.valid) invalidReason = phoneCheck.reason || 'Invalid / fake Mobile Number';
        else if (!email && !phone10) invalidReason = 'Missing valid Email/Phone';
        else if (!rawCompany && !contactPerson && !email && !phone10) invalidReason = 'Empty lead row';
      }

      const company = rawCompany || contactPerson || email || phone10 || phoneRaw;

      if (invalidReason) {
        invalidCount += 1;
        if (errorsSample.length < 100) {
          errorsSample.push({
            row_number: i + 1,
            company_name: company || '(empty)',
            email,
            reason: invalidReason
          });
        }
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: i + 1,
            name: company || `Row ${i + 1}`,
            phone: phone10 || phoneRaw,
            email,
            reason: invalidReason,
            status: 'invalid'
          });
        }
        continue;
      }

      const sheetLabel = String(raw.__sheet || sheet_names[0] || 'Sheet1');
      const sourceEntry = {
        source: String(raw.lead_source || effectiveLeadSource || (isEpcMarketingUpload ? 'epc_upload' : 'upload')).trim(),
        batch_id: batchId,
        file_name,
        sheet_name: sheetLabel,
        primary_segment_key: effectivePrimarySegment,
        subgroup_names: subgroupNames,
        recorded_at: new Date()
      };

      const rowGroupText = isEpcMarketingUpload
        ? ''
        : String(raw.group || raw.group_name || raw.kit_group || raw.groups || '').trim();
      const groupMeta = isEpcMarketingUpload
        ? { group_ids: [], group_names: [], kit_capacity_kw: null }
        : await resolveGroups({
            defaultGroupIds: default_group_ids,
            defaultGroupNames: default_group_names,
            rowGroupText
          });
      const rowSubgroups = effectivePrimarySegment === 'custom_segment'
        ? await ensureCustomSubgroups(groupMeta.group_names)
        : subgroups;
      const rowSubgroupNames = rowSubgroups.map((s) => s.name);

      const rowStateKey = cleanStateKey(geo.state_name);
      const emailLookupKey = isEpcMarketingUpload && email ? `${rowStateKey}::${email}` : email;
      const phoneLookupKey = isEpcMarketingUpload && phone10 ? `${rowStateKey}::${phone10}` : phone10;

      const existingEntry = (emailLookupKey && dbLeadByEmail.get(emailLookupKey)) || (phoneLookupKey && dbLeadByPhone.get(phoneLookupKey)) || null;
      if (existingEntry) {
        if (isEpcMarketingUpload) {
          duplicatesSkipped += 1;
          if (skippedDetails.length < 300) {
            const matchedOn = emailLookupKey && dbLeadByEmail.get(emailLookupKey) === existingEntry ? 'email' : 'mobile';
            skippedDetails.push({
              row_number: i + 1,
              name: company,
              phone: phone10 || phoneRaw,
              email,
              reason: `Duplicate ${matchedOn} already registered in state "${geo.state_name || 'Unspecified'}" (${existingEntry.lead_id} - ${existingEntry.company_name})`,
              status: 'duplicate_skipped'
            });
          }
          continue;
        }
        const newIds = (groupMeta.group_ids || []).filter((id) => !existingEntry.groupIdSet.has(String(id)));
        const newNames = (groupMeta.group_names || []).filter((n) => !existingEntry.groupNameSet.has(String(n || '').trim().toLowerCase()));
        const { keys: targetGroupKeys, labelByKey } = buildLeadGroupKeys({
          groupIds: groupMeta.group_ids,
          groupNames: groupMeta.group_names,
          primarySegmentKey: effectivePrimarySegment
        });
        const newKeys = targetGroupKeys.filter((k) => !existingEntry.groupKeys.has(k));

        if (newIds.length === 0 && newNames.length === 0 && newKeys.length === 0) {
          duplicatesSkipped += 1;
          if (skippedDetails.length < 300) {
            const matchedOn = email && dbLeadByEmail.get(email) === existingEntry ? 'email' : 'mobile';
            const grpLabel = targetGroupKeys.map((k) => labelByKey.get(k) || k.replace(/^(id|name|ungrouped):/, '')).join(', ');
            skippedDetails.push({
              row_number: i + 1,
              name: company,
              phone: phone10 || phoneRaw,
              email,
              reason: `Duplicate ${matchedOn} already exists in group "${grpLabel}" (${existingEntry.lead_id} - ${existingEntry.company_name})`,
              status: 'duplicate_skipped'
            });
          }
          continue;
        }

        // Merge new group(s) into the EXISTING single DB document (zero duplicate doc!)
        const addToSet = { import_batch_ids: batchId };
        if (newIds.length > 0) addToSet.group_ids = { $each: newIds };
        if (newNames.length > 0) addToSet.group_names = { $each: newNames };
        if (rowSubgroups.length > 0) {
          addToSet.subgroup_ids = { $each: rowSubgroups.map((s) => s._id) };
          addToSet.subgroup_names = { $each: rowSubgroupNames };
        }
        const setBlank = {};
        if (!existingEntry.email && email) setBlank.email = email;
        if (!existingEntry.mobile_normalized && phone10) {
          setBlank.mobile_normalized = phone10;
          setBlank.mobile_number = phoneRaw || phone10;
        }
        if (!existingEntry.contact_person && contactPerson) setBlank.contact_person = contactPerson;
        if (!existingEntry.gst_number && gst) setBlank.gst_number = gst;
        if (!existingEntry.kit_capacity_kw && groupMeta.kit_capacity_kw) setBlank.kit_capacity_kw = groupMeta.kit_capacity_kw;
        if ((geoOverrideActive && default_state && geo.state_name) || (!existingEntry.state_name && geo.state_name)) {
          setBlank.state_id = geo.state_id || null;
          setBlank.state_name = geo.state_name;
        }
        if ((geoOverrideActive && default_district && geo.district_name) || (!existingEntry.district_name && geo.district_name)) {
          setBlank.district_id = geo.district_id || null;
          setBlank.district_name = geo.district_name;
        }
        if ((geoOverrideActive && (default_cluster || default_cluster_id || default_cluster_code) && geo.cluster_name) || (!existingEntry.cluster_name && geo.cluster_name)) {
          setBlank.cluster_id = geo.cluster_id || null;
          setBlank.cluster_name = geo.cluster_name;
          setBlank.cluster_code = geo.cluster_code || null;
        }
        // Merge non-empty uploaded custom CSV/Excel columns onto existing leads as well
        if (raw.custom_fields && typeof raw.custom_fields === 'object') {
          for (const [ck, cv] of Object.entries(raw.custom_fields)) {
            if (cv === undefined || cv === null || String(cv).trim() === '') continue;
            const safeKey = String(ck).trim();
            if (!safeKey || safeKey.includes('$') || safeKey.includes('.')) continue;
            setBlank[`custom_fields.${safeKey}`] = typeof cv === 'string' ? cv.trim() : cv;
          }
        }

        const mergeUpdate = {
          $addToSet: addToSet,
          $push: { source_histories: sourceEntry }
        };
        if (Object.keys(setBlank).length > 0) mergeUpdate.$set = setBlank;

        await LeadMaster.updateOne({ _id: existingEntry._id }, mergeUpdate);
        newIds.forEach((id) => existingEntry.groupIdSet.add(String(id)));
        newNames.forEach((n) => existingEntry.groupNameSet.add(String(n || '').trim().toLowerCase()));
        targetGroupKeys.forEach((k) => existingEntry.groupKeys.add(k));
        if (email && !existingEntry.email) { existingEntry.email = email; dbLeadByEmail.set(email, existingEntry); }
        if (phone10 && !existingEntry.mobile_normalized) { existingEntry.mobile_normalized = phone10; dbLeadByPhone.set(phone10, existingEntry); }

        if (rowSubgroups.length > 0) {
          await LeadSegmentMapping.insertMany(
            rowSubgroups.map((sg) => ({
              lead_id: existingEntry._id,
              primary_segment_key: effectivePrimarySegment,
              subgroup_id: sg._id,
              assigned_by_name: actorName
            })),
            { ordered: false }
          ).catch(() => { });
        }

        updatedCount += 1;
        continue;
      }

      const { keys: targetGroupKeys } = buildLeadGroupKeys({
        groupIds: groupMeta.group_ids,
        groupNames: groupMeta.group_names,
        primarySegmentKey: effectivePrimarySegment
      });

      const leadCode = nextLeadCode();
      const isUnsub = email ? unsubEmails.has(email) : false;
      const finalRemarks = String(raw.remarks || default_remarks || '').trim();

      const created = await LeadMaster.create({
        lead_id: leadCode,
        company_name: company,
        contact_person: contactPerson,
        email: email || null,
        country_code: String(raw.country_code || '+91').trim(),
        mobile_number: phoneRaw || null,
        mobile_normalized: phone10 || null,
        ...geo,
        pincode,
        address_line: addressLine,
        primary_segment_key: effectivePrimarySegment,
        subgroup_ids: rowSubgroups.map((s) => s._id),
        subgroup_names: rowSubgroupNames,
        group_ids: groupMeta.group_ids,
        group_names: groupMeta.group_names,
        kit_capacity_kw: groupMeta.kit_capacity_kw,
        lead_source: sourceEntry.source,
        source_panel: isEpcMarketingUpload ? 'epc_marketing' : 'lead_marketing',
        source_histories: [sourceEntry],
        import_batch_ids: [batchId],
        gst_number: gst,
        lead_status: isUnsub ? 'Unsubscribed' : String(raw.lead_status || default_status || 'New').trim(),
        remarks: finalRemarks,
        custom_fields: raw.custom_fields || {},
        is_unsubscribed: isUnsub,
        unsubscribed_at: isUnsub ? new Date() : null,
        created_by: req.user?._id || null
      });

      const newEntry = {
        _id: created._id,
        lead_id: created.lead_id,
        company_name: created.company_name,
        email: normalizeEmail(created.email) || '',
        mobile_normalized: created.mobile_normalized || '',
        state_key: rowStateKey,
        contact_person: created.contact_person || '',
        gst_number: created.gst_number || null,
        kit_capacity_kw: created.kit_capacity_kw || null,
        groupIdSet: new Set((created.group_ids || []).map((id) => String(id))),
        groupNameSet: new Set((created.group_names || []).map((n) => String(n || '').trim().toLowerCase())),
        groupKeys: new Set(targetGroupKeys)
      };
      const newEmailKey = isEpcMarketingUpload && newEntry.email ? `${rowStateKey}::${newEntry.email}` : newEntry.email;
      const newPhoneKey = isEpcMarketingUpload && newEntry.mobile_normalized ? `${rowStateKey}::${newEntry.mobile_normalized}` : newEntry.mobile_normalized;
      if (newEmailKey && !dbLeadByEmail.has(newEmailKey)) dbLeadByEmail.set(newEmailKey, newEntry);
      if (newPhoneKey && !dbLeadByPhone.has(newPhoneKey)) dbLeadByPhone.set(newPhoneKey, newEntry);

      if (created.assigned_bde_id) {
        bdeAssignmentsToInsert.push({
          lead_id: created._id,
          bde_id: created.assigned_bde_id,
          bde_name: created.assigned_bde_name || '',
          assigned_by_name: actorName
        });
      }

      if (rowSubgroups.length > 0) {
        await LeadSegmentMapping.insertMany(
          rowSubgroups.map((sg) => ({
            lead_id: created._id,
            primary_segment_key: effectivePrimarySegment,
            subgroup_id: sg._id,
            assigned_by_name: actorName
          })),
          { ordered: false }
        ).catch(() => { });
      }

      insertedCount += 1;
    }

    if (bdeAssignmentsToInsert.length > 0) {
      await LeadBdeMapping.insertMany(bdeAssignmentsToInsert, { ordered: false }).catch(() => { });
    }

    // Sync uploaded CSV/Excel column definitions onto MarketingGroup docs for optional template personalization
    try {
      const { MarketingGroup } = require('../../marketing/models');
      const { syncGroupFieldDefinitions } = require('../../marketing/utils/dynamicFields.util');
      const defaultGrpIds = Array.isArray(req.body?.default_group_ids) ? req.body.default_group_ids : [];
      const defaultGrpNames = Array.isArray(req.body?.default_group_names) ? req.body.default_group_names : [];
      const rowGroupNames = rows
        .map((r) => String(r?.group || r?.group_name || r?.custom_fields?.group || '').trim())
        .filter(Boolean);
      const uniqueGrpNames = [...new Set([...defaultGrpNames, ...rowGroupNames])];
      if (defaultGrpIds.length > 0 || uniqueGrpNames.length > 0) {
        await syncGroupFieldDefinitions(MarketingGroup, {
          groupIds: defaultGrpIds,
          groupNames: uniqueGrpNames,
          rows: rows.slice(0, 200),
          fileName: file_name
        });
      }
    } catch (_) {}

    const history = await LeadImportHistory.create({
      batch_id: batchId,
      file_name,
      sheet_names,
      primary_segment_key: effectivePrimarySegment,
      subgroup_ids: subgroups.map((s) => s._id),
      subgroup_names: subgroupNames,
      lead_source: effectiveLeadSource,
      duplicate_rule,
      column_mapping,
      total_rows: rows.length,
      inserted_count: insertedCount,
      updated_count: updatedCount,
      duplicates_skipped: duplicatesSkipped,
      invalid_count: invalidCount,
      errors_sample: errorsSample,
      uploaded_by_id: req.user?._id || null,
      uploaded_by_name: actorName
    });

    if (isEpcMarketingUpload) {
      epcListCache.flushAll();
    }
    try {
      require('./leadAnalyticsAndCampaigns.controller').flushLeadSegmentCache?.();
    } catch (_) {}

    const summaryMsg = isEpcMarketingUpload
      ? `Batch ${batchId}: ${insertedCount} state-wise Registered EPC(s) imported${duplicatesSkipped ? `, ${duplicatesSkipped} same-state duplicate(s) skipped` : ''}${invalidCount ? `, ${invalidCount} invalid` : ''}.`
      : `Batch ${batchId}: ${insertedCount} new lead(s) created${updatedCount ? `, ${updatedCount} existing lead(s) merged into new group(s)` : ''}${duplicatesSkipped ? `, ${duplicatesSkipped} same-group duplicate(s) skipped` : ''}${invalidCount ? `, ${invalidCount} invalid` : ''}.`;

    await logAudit(req, {
      action: 'IMPORT_LEADS',
      entity_type: 'lm_import_histories',
      entity_id: batchId,
      summary: `Imported ${insertedCount} new${updatedCount ? `, merged ${updatedCount} into new group(s)` : ''}${duplicatesSkipped ? `, ${duplicatesSkipped} same-group duplicate(s) skipped` : ''}${invalidCount ? `, ${invalidCount} invalid` : ''} (${file_name})`
    });

    res.json({
      success: true,
      message: summaryMsg,
      data: history,
      skipped_details: skippedDetails
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getImportHistory = async (req, res) => {
  try {
    const [histories, mappings] = await Promise.all([
      LeadImportHistory.find({}).sort({ imported_at: -1 }).limit(50).lean(),
      LeadImportMapping.find({}).sort({ created_at: -1 }).lean()
    ]);
    res.json({ success: true, data: { histories, mappings } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const saveImportMapping = async (req, res) => {
  try {
    const { template_name, primary_segment_key = 'all', column_mapping, custom_field_keys = [], duplicate_rule = 'skip' } = req.body || {};
    if (!template_name || !column_mapping) {
      return res.status(400).json({ success: false, message: 'Template name and column mapping are required.' });
    }
    const doc = await LeadImportMapping.create({
      template_name: String(template_name).trim(),
      primary_segment_key,
      column_mapping,
      custom_field_keys,
      duplicate_rule,
      created_by_name: req.user?.name || 'Admin'
    });
    res.status(201).json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteImportMapping = async (req, res) => {
  try {
    await LeadImportMapping.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Subgroups, Custom Fields & Settings Management (FRD Section 16.1)
 */
const createSubgroup = async (req, res) => {
  try {
    const { primary_segment_key, name, color = '#4F46E5', description = '' } = req.body || {};
    if (!VALID_PRIMARY_SEGMENTS.includes(primary_segment_key) || !name) {
      return res.status(400).json({ success: false, message: 'Primary segment and sub-group name are required.' });
    }
    const slug = slugify(name);
    const exists = await LeadSubgroup.findOne({ primary_segment_key, slug, deleted_at: null }).lean();
    if (exists) {
      return res.status(409).json({ success: false, message: 'Sub-group with this name already exists in this segment.' });
    }
    const doc = await LeadSubgroup.create({
      primary_segment_key,
      name: String(name).trim(),
      slug,
      color,
      description,
      is_starter: false,
      created_by: req.user?._id || null
    });
    await logAudit(req, { action: 'CREATE_SUBGROUP', entity_type: 'lm_subgroups', entity_id: doc._id, summary: `Created subgroup "${doc.name}" under ${primary_segment_key}` });
    res.status(201).json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteSubgroup = async (req, res) => {
  try {
    const doc = await LeadSubgroup.findByIdAndUpdate(req.params.id, { deleted_at: new Date(), is_active: false }, { new: true });
    if (!doc) return res.status(404).json({ success: false, message: 'Sub-group not found' });
    res.json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createCustomField = async (req, res) => {
  try {
    const { label, field_type = 'text', options = [], applicable_segments = VALID_PRIMARY_SEGMENTS, is_required = false } = req.body || {};
    if (!label) return res.status(400).json({ success: false, message: 'Field label is required.' });
    const field_key = slugify(label);
    const doc = await LeadCustomField.findOneAndUpdate(
      { field_key },
      { label: String(label).trim(), field_key, field_type, options, applicable_segments, is_required, is_active: true, created_by: req.user?._id || null },
      { upsert: true, new: true }
    );
    res.status(201).json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteCustomField = async (req, res) => {
  try {
    await LeadCustomField.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateSettings = async (req, res) => {
  try {
    const doc = await LeadMarketingSettings.findOne({ key: 'global' });
    const body = req.body || {};
    if (Array.isArray(body.lead_statuses)) doc.lead_statuses = body.lead_statuses;
    if (Array.isArray(body.lead_sources)) doc.lead_sources = body.lead_sources;
    if (Array.isArray(body.campaign_categories)) doc.campaign_categories = body.campaign_categories;
    if (body.attribution_config) doc.attribution_config = { ...doc.attribution_config, ...body.attribution_config };
    if (body.email_sending_controls) doc.email_sending_controls = { ...doc.email_sending_controls, ...body.email_sending_controls };
    if (body.data_retention_policy) doc.data_retention_policy = { ...doc.data_retention_policy, ...body.data_retention_policy };
    if (Array.isArray(body.rbac_permissions)) doc.rbac_permissions = body.rbac_permissions;
    await doc.save();

    await logAudit(req, { action: 'UPDATE_SETTINGS', entity_type: 'lm_settings', summary: 'Updated Lead Marketing System Settings & RBAC Matrix' });
    res.json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getAuditLogs = async (req, res) => {
  try {
    const logs = await LeadAuditLog.find({}).sort({ created_at: -1 }).limit(100).lean();
    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  VALID_PRIMARY_SEGMENTS,
  buildLeadFilterQuery,
  logAudit,
  getLeadMarketingMeta,
  listLeads,
  createLead,
  getLeadDetail,
  updateLead,
  bulkUpdateLeads,
  mergeLeads,
  addLeadActivity,
  getBdeTracking,
  previewLeadImport,
  executeLeadImport,
  getImportHistory,
  saveImportMapping,
  deleteImportMapping,
  createSubgroup,
  deleteSubgroup,
  createCustomField,
  deleteCustomField,
  updateSettings,
  getAuditLogs
};
