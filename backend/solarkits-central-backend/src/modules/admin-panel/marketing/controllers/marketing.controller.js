const mongoose = require('mongoose');
const axios = require('axios');
const NodeCache = require('node-cache');
const syncVersion = require('../../../../utils/syncVersion.util');
const campaignsListCache = new NodeCache({ stdTTL: 45, checkperiod: 15, useClones: false, maxKeys: -1 });
const automationPipelinesCache = new NodeCache({ stdTTL: 20, checkperiod: 10, useClones: false, maxKeys: -1 });
const marketingAnalyticsCache = new NodeCache({ stdTTL: 120, checkperiod: 30, useClones: false, maxKeys: -1 });
const marketingResourcesCache = new NodeCache({ stdTTL: 600, checkperiod: 120, useClones: false, maxKeys: -1 });
const audiencePreviewCache = new NodeCache({ stdTTL: 90, checkperiod: 30, useClones: false, maxKeys: -1 });
const marketingTemplatesCache = new NodeCache({ stdTTL: 600, checkperiod: 120, useClones: false, maxKeys: -1 });
const marketingGeoAnalyticsCache = new NodeCache({ stdTTL: 300, checkperiod: 60, useClones: false, maxKeys: -1 });
const campaignCtasCache = new NodeCache({ stdTTL: 60, checkperiod: 20, useClones: false, maxKeys: -1 });
const indiaStatesCache = new NodeCache({ stdTTL: 3600, checkperiod: 600, useClones: false, maxKeys: -1 });
const audienceListSnapshotCache = new NodeCache({ stdTTL: 300, checkperiod: 60, useClones: false, maxKeys: -1 });
let audienceListInFlight = null;
const formatFastDateIN = (val, fallback = '') => {
  if (!val) return fallback;
  const d = val instanceof Date ? val : new Date(val);
  const t = d.getTime();
  if (Number.isNaN(t)) return fallback;
  const ist = new Date(t + 330 * 60 * 1000);
  const dd = ist.getUTCDate();
  const mm = ist.getUTCMonth() + 1;
  const yy = ist.getUTCFullYear();
  return `${dd}/${mm}/${yy}`;
};
const fetchChunkedByEpcIds = async (Model, epcIds, extraFilter = {}, chunkSize = 2000) => {
  if (!Model || !Array.isArray(epcIds) || epcIds.length === 0) return [];
  const out = [];
  for (let i = 0; i < epcIds.length; i += chunkSize) {
    const slice = epcIds.slice(i, i + chunkSize);
    const rows = await Model.find({ epc_id: { $in: slice }, ...extraFilter }).lean().catch(() => []);
    if (Array.isArray(rows) && rows.length > 0) out.push(...rows);
  }
  return out;
};
const READ_SWR_TTL_MS = 60_000;
const GEO_SWR_TTL_MS = 120_000;
const resourcesRefreshInFlight = new Map();
const templatesRefreshInFlight = new Map();
const geoAnalyticsInFlight = new Map();
let campaignCtasInFlight = null;
const audiencePreviewInFlight = new Map();
let indiaStatesInFlight = null;
let unlinkedWaTemplatesDraftedOnce = false;
let draftWaTemplatesInFlight = null;

const safeBoundedSet = (cache, maxEntries, key, val) => {
  try {
    if (cache.getStats().keys >= maxEntries - 1) {
      const firstKey = cache.keys()[0];
      if (firstKey) cache.del(firstKey);
    }
    cache.set(key, val);
  } catch (err) {
    console.warn('[MarketingController] Bounded cache set failed:', err?.message || err);
  }
};

const normalizePreviewKeyValue = (val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (Array.isArray(val)) {
    const cleaned = val.map(normalizePreviewKeyValue).filter((v) => v !== undefined);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof val === 'object' && !(val instanceof Date)) {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      const normalized = normalizePreviewKeyValue(val[k]);
      if (normalized !== undefined) out[k] = normalized;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return val;
};

const invalidateAudiencePreviewCache = () => {
  audiencePreviewCache.flushAll();
};

const ensureUnlinkedWaTemplatesDrafted = async () => {
  if (unlinkedWaTemplatesDraftedOnce) return;
  if (draftWaTemplatesInFlight) return draftWaTemplatesInFlight;
  draftWaTemplatesInFlight = MarketingTemplate.updateMany(
    { channel: 'whatsapp', wa_status: 'APPROVED', $or: [{ meta_template_id: null }, { meta_template_id: '' }, { meta_template_id: { $exists: false } }] },
    { $set: { wa_status: 'DRAFT' } }
  )
    .then(() => { unlinkedWaTemplatesDraftedOnce = true; })
    .catch((err) => { console.warn('[MarketingController] ensureUnlinkedWaTemplatesDrafted failed:', err?.message || err); })
    .finally(() => { draftWaTemplatesInFlight = null; });
  return draftWaTemplatesInFlight;
};
const { validateLeadEmail, validateLeadPhone } = require('../../../../utils/leadValidation');
const {
  MarketingCampaign,
  MarketingCampaignRecipient,
  MarketingSender,
  MarketingTemplate,
  WebsiteFormMapping,
  UtmVisit,
  MarketingUnsubscribe,
  MarketingDeliveryLog,
  MarketingSegment,
  MarketingAudienceSegment,
  MarketingTrackingLink,
  MarketingPlatformConfig
} = require('../models');

const {
  EpcAccount,
  WebsiteEpcLead,
  EpcOrder,
  EpcQuote,
  EpcCartActivityLog,
  OfferMaster,
  FranchiseeCluster,
  WarehouseComboKit,
  ComboKitVariant,
  EpcType
} = require('../../models/india_solarshop_db');
const { EpcCompany } = require('../../models/india_core_db');
const { LeadMaster } = require('../../lead-marketing/models');

const {
  WarehouseComboKit: CoreWarehouseComboKit,
  SolarKit,
  Brand,
  ProductTemplate,
  ProductSubtype,
  ProductSku,
  ProjectRange,
  ProjectCategory,
  ProjectSubcategory
} = require('../../models/core_db');

const CompanyWarehouse = require('../../models/company_warehouse_db/company_warehouses.schema');
const GeoLevel1 = require('../../models/geolocation_db/geolocation_level_1.schema');
const GeoLevel2 = require('../../models/geolocation_db/geolocation_level_2.schema');
const GeoLevel0 = require('../../models/geolocation_db/geolocation_level_0.schema');
const CmsUser = require('../../models/user_db/cms_users.schema');
const { resolveGroupAssignments } = require('../services/groupCatalog.service');
const IndustryType = require('../../models/core_db/industry_types.schema');
const WarehouseClusterMapping = require('../../models/core_db/warehouse_cluster_mapping.schema');
const EpcPreference = require('../../../solarshop-india/models/india_solarshop_db/epc_preferences.schema');
const EpcMarketingConsent = require('../../../solarshop-india/models/india_solarshop_db/epc_marketing_consents.schema');

const {
  SENDER_SECRET_FIELDS,
  isMaskedSecret,
  encryptSecret,
  sanitizeSenderForClient
} = require('../utils/crypto.util');

const audienceService = require('../services/audience.service');
const { CONVERTED_EPC_LEAD_MATCH, isConvertedEpcLead, normalizeGroupTokenSet, matchesGroupTokens } = audienceService;
const campaignService = require('../services/campaign.service');
const emailService = require('../services/email.service');
const whatsappService = require('../services/whatsapp.service');
const emailQueueService = require('../services/emailQueue.service');
const purposeConfigService = require('../services/purposeConfig.service');
const webTelemetryService = require('../services/webTelemetry.service');
const { buildCookieOptions, signCookieJson } = require('../../../../utils/cookieConfig.util');
const { buildGeoAndClusterResolver, cleanStateToken, cleanGeoToken } = require('../services/segmentGeo.service');
const { computeDynamicSegmentAnalytics } = require('../services/segmentAnalytics.service');
const segmentGroupsController = require('./segmentGroups.controller');
const { sendAdminNotification } = require('../../services/admin.notification.service');
const {
  MAX_CAMPAIGN_RECIPIENTS,
  ARCHIVABLE_CAMPAIGN_STATUSES,
  buildPanelFilter,
  getPanelMeta,
  normalizePanelKey,
  parseIstDateTime,
  computeNextRunAtUtc,
  mapCampaignRecipientDocs,
  replaceExternalRecipients,
  recomputeCampaignStatsViaAgg,
  computeConversionRatios
} = require('../utils/campaignHelpers');
const {
  slugifyFieldKey,
  humanizeFieldKey,
  isNonEmptyVal,
  compactCustomFields,
  normalizeCustomFields
} = require('../utils/dynamicFields.util');

const flushMarketingCampaignCaches = () => {
  try {
    campaignsListCache.flushAll();
    marketingAnalyticsCache.flushAll();
    marketingGeoAnalyticsCache.flushAll();
    campaignCtasCache.flushAll();
    syncVersion.bump('campaigns');
  } catch (_) {}
};

const isPdfDestination = (url = '') => /\.pdf(\?|$)/i.test(String(url || ''));

/**
 * Shared aggregator: computes per-campaign and global CTA button click analytics from UtmVisit logs.
 */
const aggregateCtaVisits = (campaigns = [], ctaVisits = []) => {
  const campaignById = new Map(campaigns.map((c) => [String(c._id), c]));
  const perCampaignMap = new Map();
  const globalCtaMap = new Map();
  const globalUniqueUsers = new Set();
  let pdfDownloadsCount = 0;

  const recentClicks = ctaVisits.slice(0, 100).map((v) => {
    const camp = campaignById.get(String(v.campaign_id));
    return {
      _id: v._id,
      campaign_id: v.campaign_id,
      campaign_name: camp?.campaign_name || 'Campaign',
      campaign_code: camp?.campaign_code || '',
      campaign_type: camp?.campaign_type || '',
      channel: v.channel || camp?.campaign_type || '',
      recipient_id: v.recipient_id || null,
      recipient_name: v.recipient_name || 'Unknown Partner',
      recipient_email: v.recipient_email || '',
      recipient_phone: v.recipient_phone || '',
      cta_label: v.cta_label,
      cta_slot: v.cta_slot || '',
      target_url: v.target_url || v.landing_url || '',
      device_type: v.device_type || 'desktop',
      is_pdf: isPdfDestination(v.target_url || v.landing_url),
      clicked_at: v.created_at || v.first_touch_at
    };
  });

  for (const v of ctaVisits) {
    const cid = String(v.campaign_id || '');
    const label = String(v.cta_label || '').trim();
    if (!cid || !label) continue;

    const userKey = String(v.recipient_id || v.recipient_email || v.visitor_id || v.ip_address || v._id);
    const targetUrl = v.target_url || v.landing_url || '';
    const isPdf = isPdfDestination(targetUrl);
    const clickedAt = v.created_at || v.first_touch_at || new Date();

    globalUniqueUsers.add(`${cid}::${userKey}`);
    if (isPdf) pdfDownloadsCount += 1;

    if (!perCampaignMap.has(cid)) {
      perCampaignMap.set(cid, {
        totalClicks: 0,
        uniqueUsers: new Set(),
        byLabel: new Map()
      });
    }
    const campEntry = perCampaignMap.get(cid);
    campEntry.totalClicks += 1;
    campEntry.uniqueUsers.add(userKey);

    if (!campEntry.byLabel.has(label)) {
      campEntry.byLabel.set(label, {
        cta_label: label,
        cta_slot: v.cta_slot || '',
        target_url: targetUrl,
        is_pdf: isPdf,
        clicks: 0,
        uniqueUserSet: new Set(),
        last_clicked_at: clickedAt
      });
    }
    const labelEntry = campEntry.byLabel.get(label);
    labelEntry.clicks += 1;
    labelEntry.uniqueUserSet.add(userKey);
    if (new Date(clickedAt) > new Date(labelEntry.last_clicked_at)) {
      labelEntry.last_clicked_at = clickedAt;
    }

    if (!globalCtaMap.has(label)) {
      globalCtaMap.set(label, {
        cta_label: label,
        cta_slot: v.cta_slot || '',
        target_url: targetUrl,
        is_pdf: isPdf,
        clicks: 0,
        uniqueUserSet: new Set(),
        campaignSet: new Set(),
        last_clicked_at: clickedAt
      });
    }
    const gEntry = globalCtaMap.get(label);
    gEntry.clicks += 1;
    gEntry.uniqueUserSet.add(`${cid}::${userKey}`);
    gEntry.campaignSet.add(cid);
    if (new Date(clickedAt) > new Date(gEntry.last_clicked_at)) {
      gEntry.last_clicked_at = clickedAt;
    }
  }

  const campaignBreakdownMap = new Map();
  for (const [cid, campEntry] of perCampaignMap.entries()) {
    const ctaBreakdown = Array.from(campEntry.byLabel.values())
      .map((item) => ({
        cta_label: item.cta_label,
        cta_slot: item.cta_slot,
        target_url: item.target_url,
        is_pdf: item.is_pdf,
        clicks: item.clicks,
        unique_users: item.uniqueUserSet.size,
        last_clicked_at: item.last_clicked_at
      }))
      .sort((a, b) => b.clicks - a.clicks);

    campaignBreakdownMap.set(cid, {
      totalCtaClicks: campEntry.totalClicks,
      uniqueClickers: campEntry.uniqueUsers.size,
      topCta: ctaBreakdown[0]?.cta_label || null,
      ctaBreakdown
    });
  }

  const topCtasGlobal = Array.from(globalCtaMap.values())
    .map((item) => ({
      cta_label: item.cta_label,
      cta_slot: item.cta_slot,
      target_url: item.target_url,
      is_pdf: item.is_pdf,
      clicks: item.clicks,
      unique_users: item.uniqueUserSet.size,
      campaigns_count: item.campaignSet.size,
      last_clicked_at: item.last_clicked_at
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 20);

  return {
    campaignBreakdownMap,
    totalCtaClicks: ctaVisits.length,
    uniqueClickers: globalUniqueUsers.size,
    pdfDownloadsCount,
    topCtasGlobal,
    recentClicks
  };
};

/**
 * Unified EPC Classification Engine:
 * 1. Buyer EPC: Placed at least 1 active order
 * 2. Verified EPC: Verified GSTIN provided, 0 orders placed
 * 3. Registered EPC: Registered without verified GSTIN or orders
 */
const classifyEpcPartner = ({ gstin, lifetimeOrders, ordersCount, is_buyer, is_verified }) => {
  const orders = Number(lifetimeOrders || ordersCount || 0);
  if (orders > 0 || is_buyer) return 'Buyer EPC';
  if (is_verified) return 'Verified EPC';
  return 'Registered EPC';
};

/**
 * Fetch India GeoLevel1 filter (falls back to all active states if level_0 not found).
 */
const getIndiaStates = async () => {
  const cached = indiaStatesCache.get('india_states');
  if (cached) return cached;
  if (indiaStatesInFlight) return indiaStatesInFlight;

  indiaStatesInFlight = (async () => {
    const indiaCountry = await GeoLevel0.findOne({ name: /india/i, deleted_at: null })
      .select('_id')
      .lean()
      .catch((err) => {
        console.warn('[MarketingController] GeoLevel0 India lookup failed:', err?.message || err);
        return null;
      });
    const query = { deleted_at: null, is_active: true };
    if (indiaCountry?._id) {
      query.level_0 = indiaCountry._id;
    }
    const docs = await GeoLevel1.find(query).select('name is_active level_0').sort({ name: 1 }).lean();
    safeBoundedSet(indiaStatesCache, 2, 'india_states', docs);
    return docs;
  })().finally(() => {
    indiaStatesInFlight = null;
  });

  return indiaStatesInFlight;
};

/**
 * Derive an uppercase state code from state name for map visualization.
 */
const STATE_CODE_MAP = {
  'Andhra Pradesh': 'AP', 'Arunachal Pradesh': 'AR', 'Assam': 'AS', 'Bihar': 'BR',
  'Chhattisgarh': 'CG', 'Goa': 'GA', 'Gujarat': 'GJ', 'Haryana': 'HR',
  'Himachal Pradesh': 'HP', 'Jharkhand': 'JH', 'Karnataka': 'KA', 'Kerala': 'KL',
  'Madhya Pradesh': 'MP', 'Maharashtra': 'MH', 'Manipur': 'MN', 'Meghalaya': 'ML',
  'Mizoram': 'MZ', 'Nagaland': 'NL', 'Odisha': 'OD', 'Punjab': 'PB',
  'Rajasthan': 'RJ', 'Sikkim': 'SK', 'Tamil Nadu': 'TN', 'Telangana': 'TS',
  'Tripura': 'TR', 'Uttar Pradesh': 'UP', 'Uttarakhand': 'UK', 'West Bengal': 'WB',
  'Delhi': 'DL', 'Jammu and Kashmir': 'JK', 'Chandigarh': 'CH', 'Puducherry': 'PY'
};

// ── 0. Dynamic Marketing Master Resources ──────────────────────────────────
const fetchMarketingResourcesPayload = async ({ state_id, cluster_id, warehouse_id, source_panel, skipKitsFlag, skipDistrictsFlag, reqOrigin }) => {
    const fallbackOrigin = `${(process.env.IPV4 || 'http://localhost').replace(/\/+$/, '')}:${process.env.PORT || 5000}`;
    const resolvedReqOrigin = reqOrigin || process.env.BACKEND_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || fallbackOrigin;

    const districtQuery = { deleted_at: null, is_active: true };
    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      districtQuery.level_1 = state_id;
    }

    const clusterQuery = { deleted_at: null, is_active: true };
    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      clusterQuery.state_id = state_id;
    }

    const kitQuery = { deleted_at: null, is_active: { $ne: false } };
    if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) {
      kitQuery.warehouse_id = warehouse_id;
    } else if (cluster_id && mongoose.Types.ObjectId.isValid(cluster_id)) {
      kitQuery.cluster_id = cluster_id;
    } else if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      kitQuery.state_id = state_id;
    }

    const resolveKitAssetUrl = (rawUrl) => {
      const val = String(rawUrl || '').trim().replace(/\\/g, '/');
      if (!val) return '';
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(val)) {
        return val.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, resolvedReqOrigin);
      }
      if (/^https?:\/\//i.test(val)) return val;
      const origin = process.env.BACKEND_PUBLIC_URL || resolvedReqOrigin;
      return `${String(origin).replace(/\/+$/, '')}/${val.replace(/^\/+/, '')}`;
    };

    const kitSelectFields = 'name description capacity kit_image datasheet solar_kit_id project_range_id brand_id selling_price_cached base_price_cached loose_order_quantities order_quantities base_components bos_kits state_id cluster_id warehouse_id is_active';
    const warnRes = (qName, fallback = []) => (err) => {
      console.warn(`[MarketingResources] ${qName} failed:`, err?.message || err);
      return fallback;
    };

    const [states, districts, clusters, warehouses, warehouseMappings, kitsIndia, kitsCore, industries, epcTypes, owners, coupons, purposes, subHeadings, platformProfile, platformConfig, step3SourceCounts] =
      await Promise.all([
        getIndiaStates(),
        skipDistrictsFlag ? Promise.resolve([]) : GeoLevel2.find(districtQuery).select('name level_1 cluster area_type').sort({ name: 1 }).lean().catch(warnRes('GeoLevel2', [])),
        FranchiseeCluster.find(clusterQuery).select('cluster_name cluster_code state_id state_name district_ids district_names status').sort({ cluster_name: 1 }).lean().catch(warnRes('FranchiseeCluster', [])),
        CompanyWarehouse.find({ deleted_at: null, is_active: true })
          .select('warehouse_name warehouse_code warehouse_type level_1 level_2 address status_code is_active')
          .sort({ warehouse_name: 1 })
          .lean()
          .catch(warnRes('CompanyWarehouse', [])),
        WarehouseClusterMapping.find({ deleted_at: null, status: { $ne: 'Inactive' } }).select('warehouse_id warehouse_code warehouse_name states state_ids franchise_clusters status').lean().catch(warnRes('WarehouseClusterMapping', [])),
        skipKitsFlag
          ? Promise.resolve([])
          : WarehouseComboKit.find(kitQuery)
            .select(kitSelectFields)
            .sort({ name: 1 })
            .limit(250)
            .lean()
            .catch(warnRes('WarehouseComboKit', [])),
        !skipKitsFlag && CoreWarehouseComboKit
          ? CoreWarehouseComboKit.find(kitQuery).select(kitSelectFields).sort({ name: 1 }).limit(250).lean().catch(warnRes('CoreWarehouseComboKit', []))
          : Promise.resolve([]),
        IndustryType.find({ deleted_at: null, is_active: true }).select('name code slug icon for_epc').sort({ sort_order: 1, name: 1 }).lean().catch(warnRes('IndustryType', [])),
        EpcType.find({ deleted_at: null, is_active: true }).select('name code badge_color').sort({ display_order: 1, name: 1 }).lean().catch(warnRes('EpcType', [])),
        CmsUser.find({ is_deleted: false, deleted_at: null, is_active: true })
          .select('name email phone department_name state_name cluster_name')
          .sort({ name: 1 })
          .lean()
          .catch(warnRes('CmsUser', [])),
        OfferMaster.find({
          deleted_at: null,
          is_active: true,
          status: { $ne: 'disabled' },
          is_campaign_only: true,
          ...(source_panel && ['epc_marketing', 'lead_marketing'].includes(String(source_panel))
            ? { source_panel: String(source_panel) }
            : {}),
          $or: [{ offer_type: 'coupon' }, { coupon_code: { $ne: null } }]
        })
          .select('offer_name offer_type discount_type discount_value coupon_code start_date end_date is_active status source_panel is_campaign_only products_applicable cluster_id applicable_clusters customer_category customer_type min_order_value max_discount_cap total_usage_limit per_user_limit min_order_qty single_use_per_epc')
          .sort({ created_at: -1 })
          .lean()
          .catch(warnRes('OfferMaster', [])),
        purposeConfigService.getPurposeConfigs({ activeOnly: false }).catch(warnRes('getPurposeConfigs', [])),
        purposeConfigService.getSubHeadingCatalog().catch(warnRes('getSubHeadingCatalog', [])),
        purposeConfigService.getPlatformMarketingProfile().catch(warnRes('getPlatformMarketingProfile', null)),
        purposeConfigService.getPlatformConfig().catch(warnRes('getPlatformConfig', null)),
        purposeConfigService.getStep3DataSourceCounts().catch(warnRes('getStep3DataSourceCounts', {}))
      ]);

    const kitsMap = new Map();
    [...(kitsCore || []), ...(kitsIndia || [])].forEach((k) => {
      if (k?._id) kitsMap.set(String(k._id), k);
    });
    const rawKits = Array.from(kitsMap.values()).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    const toValidIds = (arr = []) =>
      Array.from(new Set(arr.filter(Boolean).map(String))).filter((id) => mongoose.Types.ObjectId.isValid(id));

    const solarKitIds = toValidIds(rawKits.map((k) => k.solar_kit_id));
    const projectRangeIds = toValidIds(rawKits.map((k) => k.project_range_id));
    const brandIds = toValidIds([
      ...rawKits.map((k) => k.brand_id),
      ...rawKits.flatMap((k) => (k.base_components || []).map((bc) => bc.brand_id)),
      ...rawKits.flatMap((k) => (k.base_components || []).flatMap((bc) => bc.brand_ids || [])),
      ...rawKits.flatMap((k) => (k.bos_kits || []).map((bk) => bk.brand_id))
    ]);
    const templateIds = toValidIds([
      ...rawKits.flatMap((k) => (k.base_components || []).map((bc) => bc.template_id)),
      ...rawKits.flatMap((k) => (k.bos_kits || []).flatMap((bk) => bk.template_ids || []))
    ]);
    const subtypeIds = toValidIds([
      ...rawKits.flatMap((k) => (k.base_components || []).map((bc) => bc.subtype_id)),
      ...rawKits.flatMap((k) => (k.bos_kits || []).flatMap((bk) => bk.subtype_ids || []))
    ]);
    const skuIds = toValidIds([
      ...rawKits.flatMap((k) => (k.base_components || []).map((bc) => bc.sku_id)),
      ...rawKits.flatMap((k) => (k.bos_kits || []).map((bk) => bk.sku_id))
    ]);

    const [solarKitsDocs, brandsDocs, templatesDocs, subtypesDocs, skusDocs, projectRangesDocs] = rawKits.length === 0
      ? [[], [], [], [], [], []]
      : await Promise.all([
        solarKitIds.length && SolarKit
          ? SolarKit.find({ _id: { $in: solarKitIds } })
            .select('name category_id subcategory_id type_id')
            .populate('category_id', 'name')
            .populate('subcategory_id', 'name')
            .populate({ path: 'type_id', populate: { path: 'type', model: 'sys_filter_types' } })
            .lean()
            .catch(warnRes('SolarKit', []))
          : [],
        brandIds.length && Brand ? Brand.find({ _id: { $in: brandIds } }).select('brand_name name logo').lean().catch(warnRes('Brand', [])) : [],
        templateIds.length && ProductTemplate ? ProductTemplate.find({ _id: { $in: templateIds } }).select('name qty_unit_id').populate('qty_unit_id', 'symbol name').lean().catch(warnRes('ProductTemplate', [])) : [],
        subtypeIds.length && ProductSubtype ? ProductSubtype.find({ _id: { $in: subtypeIds } }).select('name').lean().catch(warnRes('ProductSubtype', [])) : [],
        skuIds.length && ProductSku ? ProductSku.find({ _id: { $in: skuIds } }).select('sku_code product_id').populate('product_id', 'name image').lean().catch(warnRes('ProductSku', [])) : [],
        projectRangeIds.length && ProjectRange ? ProjectRange.find({ _id: { $in: projectRangeIds } }).select('min_value max_value unit_id').populate('unit_id', 'symbol').lean().catch(warnRes('ProjectRange', [])) : []
      ]);

    const solarKitMap = new Map(solarKitsDocs.map((s) => [String(s._id), s]));
    const brandMap = new Map(brandsDocs.map((b) => [String(b._id), b]));
    const templateMap = new Map(templatesDocs.map((t) => [String(t._id), t]));
    const subtypeMap = new Map(subtypesDocs.map((st) => [String(st._id), st]));
    const skuMap = new Map(skusDocs.map((sk) => [String(sk._id), sk]));
    const projectRangeMap = new Map(projectRangesDocs.map((pr) => [String(pr._id), pr]));

    const kits = rawKits.map((k) => {
      const sk = k.solar_kit_id ? solarKitMap.get(String(k.solar_kit_id)) : null;
      const pr = k.project_range_id ? projectRangeMap.get(String(k.project_range_id)) : null;
      const kitBrand = k.brand_id ? brandMap.get(String(k.brand_id)) : null;
      const coverUrl = resolveKitAssetUrl(k.kit_image);

      const baseComponentsDetails = (k.base_components || []).map((bc) => {
        const tpl = bc.template_id ? templateMap.get(String(bc.template_id)) : null;
        const sub = bc.subtype_id ? subtypeMap.get(String(bc.subtype_id)) : null;
        const br = bc.brand_id ? brandMap.get(String(bc.brand_id)) : null;
        const sku = bc.sku_id ? skuMap.get(String(bc.sku_id)) : null;
        const prodImg = resolveKitAssetUrl(sku?.product_id?.image);
        return {
          template_name: tpl?.name || 'Component',
          unit_symbol: tpl?.qty_unit_id?.symbol || 'Nos',
          subtype_name: sub?.name || '',
          brand_name: br?.brand_name || br?.name || '',
          brand_logo: resolveKitAssetUrl(br?.logo),
          sku_code: sku?.sku_code || '',
          product_name: sku?.product_id?.name || '',
          product_image: prodImg,
          quantity: bc.quantity || 1
        };
      });

      const bosKitsDetails = (k.bos_kits || []).map((bk) => {
        const br = bk.brand_id ? brandMap.get(String(bk.brand_id)) : null;
        const sku = bk.sku_id ? skuMap.get(String(bk.sku_id)) : null;
        const bkImg = resolveKitAssetUrl(bk.image);
        const tplNames = (bk.template_ids || []).map((id) => templateMap.get(String(id))?.name).filter(Boolean);
        const subNames = (bk.subtype_ids || []).map((id) => subtypeMap.get(String(id))?.name).filter(Boolean);
        return {
          name: bk.name || 'BOS Kit Bundle',
          brand_name: br?.brand_name || br?.name || '',
          sku_code: sku?.sku_code || '',
          quantity: bk.quantity || 1,
          image: bkImg,
          template_names: tplNames,
          subtype_names: subNames
        };
      });

      const photoMap = new Map();
      if (coverUrl) photoMap.set(coverUrl, { label: 'Kit Cover Photo', url: coverUrl });
      bosKitsDetails.forEach((bk) => {
        if (bk.image && !photoMap.has(bk.image)) {
          photoMap.set(bk.image, { label: `BOS: ${bk.name}`, url: bk.image });
        }
      });
      baseComponentsDetails.forEach((bc) => {
        if (bc.product_image && !photoMap.has(bc.product_image)) {
          photoMap.set(bc.product_image, { label: bc.product_name || bc.template_name, url: bc.product_image });
        }
      });

      const categoryName = sk?.category_id?.name || '';
      const subcategoryName = sk?.subcategory_id?.name || '';
      const systemType = sk?.type_id?.type?.name || sk?.type_id?.name || '';
      const rangeLabel = pr ? `${pr.min_value}–${pr.max_value} ${pr.unit_id?.symbol || 'kW'}` : '';
      const baseSummaryParts = baseComponentsDetails
        .slice(0, 3)
        .map((bc) => `${bc.quantity}× ${bc.brand_name ? `${bc.brand_name} ` : ''}${bc.product_name || bc.template_name}`.trim());
      if (bosKitsDetails.length > 0) {
        baseSummaryParts.push(`${bosKitsDetails.length} BOS Bundle${bosKitsDetails.length > 1 ? 's' : ''}`);
      }

      return {
        ...k,
        id: String(k._id),
        kit_image: coverUrl,
        datasheet: resolveKitAssetUrl(k.datasheet),
        brand_name: kitBrand?.brand_name || kitBrand?.name || baseComponentsDetails[0]?.brand_name || '',
        solar_kit_name: sk?.name || '',
        category_name: categoryName,
        subcategory_name: subcategoryName,
        system_type: systemType,
        project_range: rangeLabel,
        base_components_details: baseComponentsDetails,
        bos_kits_details: bosKitsDetails,
        available_photos: Array.from(photoMap.values()),
        components_summary: baseSummaryParts.join(' • ') || k.description || `${k.capacity || ''} kW Solar Combo Kit`.trim()
      };
    });

    const stateNameById = new Map(states.map((s) => [String(s._id), s.name]));
    const mappingByWhId = new Map(warehouseMappings.map((m) => [String(m.warehouse_id), m]));

    const enrichedWarehouses = warehouses.map((wh) => {
      const m = mappingByWhId.get(String(wh._id));
      return {
        ...wh,
        state_name: (wh.level_1 && stateNameById.get(String(wh.level_1))) || (m?.states && m.states[0]) || '',
        clusters: (m?.franchise_clusters || []).map((c) => c.cluster_name).filter(Boolean)
      };
    });

    const distById = new Map();
    const distsByClusterId = new Map();
    (districts || []).forEach((d) => {
      if (d?._id) distById.set(String(d._id), d);
      if (d?.cluster) {
        const ck = String(d.cluster);
        if (!distsByClusterId.has(ck)) distsByClusterId.set(ck, []);
        distsByClusterId.get(ck).push(d);
      }
    });

    const enrichedClusters = (clusters || []).map((c) => {
      const ck = String(c._id || c.id || '');
      const fromGeo = distsByClusterId.get(ck) || [];
      const fromIds = (c.district_ids || []).map((id) => distById.get(String(id))).filter(Boolean);
      const mergedMap = new Map();
      [...fromGeo, ...fromIds].forEach((d) => {
        const key = String(d.name || '').trim().toLowerCase();
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, { id: String(d._id || d.id), name: d.name, area_type: d.area_type || 'unassigned' });
        }
      });
      (c.district_names || []).forEach((nm) => {
        const clean = String(nm || '').trim();
        const key = clean.toLowerCase();
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, { id: clean, name: clean, area_type: 'unassigned' });
        }
      });
      return {
        ...c,
        districts: Array.from(mergedMap.values()).sort((a, b) => a.name.localeCompare(b.name))
      };
    });

    return {
      success: true,
      data: {
        states,
        districts,
        clusters: enrichedClusters,
        warehouses: enrichedWarehouses,
        kits,
        industries,
        epcTypes,
        owners,
        coupons,
        purposes,
        subHeadings,
        platformProfile,
        platformLinks: platformConfig?.platform_links || [],
        platformConfig,
        step3SourceCounts
      }
    };
};

const getMarketingResources = async (req, res) => {
  try {
    const { state_id, cluster_id, warehouse_id, source_panel, skip_kits, skip_districts, refresh } = req.query;
    const skipKitsFlag = skip_kits === '1' || skip_kits === 'true';
    const skipDistrictsFlag = skip_districts === '1' || skip_districts === 'true';
    const sv = syncVersion.getSnapshot();
    const cacheKey = `mkt_res:${state_id || ''}:${cluster_id || ''}:${warehouse_id || ''}:${source_panel || ''}:${skipKitsFlag}:${skipDistrictsFlag}:${sv.coupons || 0}:${sv.kits || 0}:${sv.clusters || 0}`;
    const reqOrigin = `${req.protocol}://${req.get('host')}`;

    const refreshFresh = () => {
      if (resourcesRefreshInFlight.has(cacheKey)) return resourcesRefreshInFlight.get(cacheKey);
      const p = fetchMarketingResourcesPayload({ state_id, cluster_id, warehouse_id, source_panel, skipKitsFlag, skipDistrictsFlag, reqOrigin })
        .then((payload) => {
          safeBoundedSet(marketingResourcesCache, 30, cacheKey, { payload, fetchedAt: Date.now() });
          return payload;
        })
        .finally(() => resourcesRefreshInFlight.delete(cacheKey));
      resourcesRefreshInFlight.set(cacheKey, p);
      return p;
    };

    if (refresh !== 'true') {
      const cached = marketingResourcesCache.get(cacheKey);
      if (cached) {
        if (Date.now() - cached.fetchedAt > READ_SWR_TTL_MS) {
          refreshFresh().catch((err) => console.warn('[MarketingController] SWR resources refresh failed:', err?.message || err));
        }
        return res.json(cached.payload);
      }
    }

    const payload = await refreshFresh();
    res.json(payload);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 1. Dashboard Analytics (100% Real MongoDB Aggregation) ─────────────────
const getDashboardAnalytics = async (req, res) => {
  try {
    const requestedPanel = normalizePanelKey(req.query?.panel || req.query?.scope || '');
    const ctaCampaignId = req.query?.cta_campaign_id && mongoose.Types.ObjectId.isValid(String(req.query.cta_campaign_id))
      ? String(req.query.cta_campaign_id)
      : '';
    const ctaChannel = String(req.query?.cta_channel || '').trim().toLowerCase();
    const ctaClickType = String(req.query?.cta_click_type || '').trim().toLowerCase();
    const ctaDatePreset = String(req.query?.cta_date_preset || '').trim().toLowerCase();
    const ctaStartDate = String(req.query?.cta_start_date || '').trim();
    const ctaEndDate = String(req.query?.cta_end_date || '').trim();
    const ctaSearch = String(req.query?.cta_search || '').trim();
    const hasCtaFilter = Boolean(
      ctaCampaignId ||
      (ctaChannel && ctaChannel !== 'all') ||
      (ctaClickType && ctaClickType !== 'all') ||
      (ctaDatePreset && ctaDatePreset !== 'all') ||
      ctaStartDate ||
      ctaEndDate ||
      ctaSearch
    );

    const cacheKey = `mkt_dashboard_analytics_v2:${requestedPanel || 'all'}:${syncVersion.getSnapshot().campaigns || 0}`;
    if (!hasCtaFilter && req.query.refresh !== 'true') {
      const cached = marketingAnalyticsCache.get(cacheKey);
      if (cached) return res.json(cached);
    }

    const ctaVisitDbQuery = {
      cta_label: { $nin: [null, ''] },
      is_test_click: { $ne: true },
      is_suspected_bot_prefetch: { $ne: true }
    };
    if (ctaCampaignId) {
      ctaVisitDbQuery.campaign_id = new mongoose.Types.ObjectId(ctaCampaignId);
    }
    if (ctaDatePreset && ctaDatePreset !== 'all') {
      const now = new Date();
      if (ctaDatePreset === 'today') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        ctaVisitDbQuery.created_at = { $gte: start };
      } else if (ctaDatePreset === '7d') {
        ctaVisitDbQuery.created_at = { $gte: new Date(Date.now() - 7 * 86400000) };
      } else if (ctaDatePreset === '30d') {
        ctaVisitDbQuery.created_at = { $gte: new Date(Date.now() - 30 * 86400000) };
      } else if (ctaDatePreset === 'custom') {
        const range = {};
        if (ctaStartDate) {
          const sd = new Date(ctaStartDate);
          if (!Number.isNaN(sd.getTime())) range.$gte = sd;
        }
        if (ctaEndDate) {
          const ed = new Date(ctaEndDate);
          if (!Number.isNaN(ed.getTime())) {
            ed.setHours(23, 59, 59, 999);
            range.$lte = ed;
          }
        }
        if (Object.keys(range).length > 0) ctaVisitDbQuery.created_at = range;
      }
    }
    const campBaseFilter = {
      ...buildPanelFilter(requestedPanel),
      is_archived: { $ne: true }
    };
    const [
      campaigns,
      epcs,
      leads,
      adminEpcCompanies,
      convertedMarketingLeads,
      orders,
      offers,
      geoResolver,
      segmentAnalytics,
      ctaVisits
    ] = await Promise.all([
      MarketingCampaign.find(campBaseFilter).select('-recipients').sort({ created_at: -1 }).lean(),
      EpcAccount.find({ deleted_at: null })
        .select('_id email whatsapp gstin gst_verification_status is_gstin_active states districts state_name district_name')
        .lean()
        .catch(() => []),
      WebsiteEpcLead.find({ deleted_at: null })
        .select('_id email phone mobile_number gst_number state_name district_name lifetime_orders')
        .lean()
        .catch(() => []),
      EpcCompany
        ? EpcCompany.find({ deleted_at: null })
          .select('_id email mobile_number gst_number state_name working_states district_name epc_type epc_type_code source')
          .lean()
          .catch(() => [])
        : [],
      LeadMaster
        ? LeadMaster.find(CONVERTED_EPC_LEAD_MATCH)
          .select('_id email mobile_number gst_number state_name district_name linked_epc_id milestones')
          .lean()
          .then((rows) => rows.filter(isConvertedEpcLead))
          .catch((err) => { console.warn('[MarketingController] dashboard LeadMaster failed:', err?.message || err); return []; })
        : [],
      EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] } })
        .select('_id epc_id customer_phone grand_total_paise state_name cluster_id created_at')
        .lean()
        .catch(() => []),
      OfferMaster.find({
        deleted_at: null,
        is_campaign_only: true,
        ...(req.query?.panel && ['epc_marketing', 'lead_marketing'].includes(String(req.query.panel))
          ? { source_panel: String(req.query.panel) }
          : {}),
        $or: [{ offer_type: 'coupon' }, { coupon_code: { $nin: [null, ''] } }]
      })
        .populate('products_applicable', 'name')
        .sort({ created_at: -1 })
        .lean()
        .catch(() => []),
      buildGeoAndClusterResolver().catch(() => ({
        franchiseeClusters: [],
        districtById: new Map(),
        stateById: new Map(),
        resolve: ({ stateName, districtName }) => ({ state: stateName || '', district: districtName || '', cluster_name: '', cluster_code: '' })
      })),
      computeDynamicSegmentAnalytics().catch(() => ({
        summary: { total_segments: 0, total_leads_uploaded: 0, total_registered: 0, total_verified: 0, total_buyers: 0, total_revenue_inr: 0 },
        segments: []
      })),
      UtmVisit.find(ctaVisitDbQuery)
        .sort({ created_at: -1 })
        .limit(hasCtaFilter ? 5000 : 2000)
        .lean()
        .catch(() => [])
    ]);

    const campaignTypeById = new Map(campaigns.map((c) => [String(c._id), String(c.campaign_type || '').toLowerCase()]));
    const allowedCampIdSet = new Set(campaigns.map((c) => String(c._id)));
    let scopedCtaVisits = requestedPanel
      ? ctaVisits.filter((v) => allowedCampIdSet.has(String(v.campaign_id)))
      : ctaVisits;
    if (ctaChannel && ctaChannel !== 'all') {
      scopedCtaVisits = scopedCtaVisits.filter((v) => {
        const cType = campaignTypeById.get(String(v.campaign_id)) || String(v.channel || '').toLowerCase();
        if (ctaChannel === 'email') return cType === 'email' || cType === 'both';
        if (ctaChannel === 'whatsapp') return cType === 'whatsapp' || cType === 'both';
        return cType === ctaChannel;
      });
    }
    if (ctaClickType === 'pdf') {
      scopedCtaVisits = scopedCtaVisits.filter((v) => isPdfDestination(v.target_url || v.landing_url));
    } else if (ctaClickType === 'cta') {
      scopedCtaVisits = scopedCtaVisits.filter((v) => !isPdfDestination(v.target_url || v.landing_url));
    }
    if (ctaSearch) {
      const qLower = ctaSearch.toLowerCase();
      const campLabelById = new Map(campaigns.map((c) => [String(c._id), `${c.campaign_name || ''} ${c.campaign_code || ''}`.toLowerCase()]));
      scopedCtaVisits = scopedCtaVisits.filter((v) => (
        String(v.recipient_name || '').toLowerCase().includes(qLower) ||
        String(v.recipient_email || '').toLowerCase().includes(qLower) ||
        String(v.recipient_phone || '').toLowerCase().includes(qLower) ||
        String(v.cta_label || '').toLowerCase().includes(qLower) ||
        (campLabelById.get(String(v.campaign_id)) || '').includes(qLower)
      ));
    }
    const ctaAgg = aggregateCtaVisits(campaigns, scopedCtaVisits);

    const totalCampaigns = campaigns.length;
    const activeCampaigns = campaigns.filter((c) => ['running', 'scheduled'].includes(c.status)).length;
    const completedCampaigns = campaigns.filter((c) => c.status === 'completed').length;
    const campaignStatusCounts = {
      draft: campaigns.filter((c) => c.status === 'draft').length,
      scheduled: campaigns.filter((c) => c.status === 'scheduled').length,
      running: campaigns.filter((c) => c.status === 'running').length,
      paused: campaigns.filter((c) => c.status === 'paused').length,
      completed: completedCampaigns,
      cancelled: campaigns.filter((c) => c.status === 'cancelled').length
    };

    let totalSent = 0;
    let totalDelivered = 0;
    let totalRead = 0;
    let totalClicks = 0;
    let totalVisits = 0;
    let totalLeads = 0;
    let totalQualified = 0;
    let totalConversions = 0;
    let totalRevenue = 0;
    let totalCost = 0;
    let totalFailed = 0;

    const emailMetrics = { sent: 0, delivered: 0, read: 0, clicks: 0, visits: 0, leads: 0, conversions: 0, failed: 0 };
    const waMetrics = { sent: 0, delivered: 0, read: 0, clicks: 0, visits: 0, leads: 0, conversions: 0, failed: 0 };

    const addChannelTelemetry = (target, s) => {
      target.sent += Number(s.messages_sent || 0);
      target.delivered += Number(s.delivered || 0);
      target.read += Number(s.opened_or_read || 0);
      target.clicks += Number(s.link_clicks || 0);
      target.visits += Number(s.website_visits || 0);
      target.leads += Number(s.form_submissions || 0);
      target.conversions += Number(s.conversions || 0);
      target.failed += Number(s.failed || 0);
    };

    for (const c of campaigns) {
      const s = c.stats || {};
      const ds = c.delivery_summary || {};
      totalSent += Number(s.messages_sent || 0);
      totalDelivered += Number(s.delivered || 0);
      totalRead += Number(s.opened_or_read || 0);
      totalClicks += Number(s.link_clicks || 0);
      totalVisits += Number(s.website_visits || 0);
      totalLeads += Number(s.form_submissions || 0);
      totalQualified += Number(s.qualified_leads || 0);
      totalConversions += Number(s.conversions || 0);
      totalRevenue += Number(s.revenue_generated || 0);
      totalCost += Number(c.actual_spent || c.budget || 0);
      totalFailed += Number(s.failed || 0);

      if (c.campaign_type === 'email') {
        addChannelTelemetry(emailMetrics, s);
      } else if (c.campaign_type === 'whatsapp') {
        addChannelTelemetry(waMetrics, s);
      } else {
        const eSent = Number(ds.email_sent || 0);
        const wSent = Number(ds.wa_sent || 0);
        emailMetrics.sent += eSent;
        emailMetrics.failed += Number(ds.email_failed || 0);
        const totSentBoth = eSent + wSent;
        const campDelivered = Number(s.delivered || 0);
        if (totSentBoth > 0) {
          const eRatio = eSent / totSentBoth;
          const wRatio = wSent / totSentBoth;
          emailMetrics.delivered += Math.round(campDelivered * eRatio);
          waMetrics.delivered += Math.round(campDelivered * wRatio);
          emailMetrics.read += Math.round(Number(s.opened_or_read || 0) * eRatio);
          waMetrics.read += Math.round(Number(s.opened_or_read || 0) * wRatio);
          emailMetrics.clicks += Math.round(Number(s.link_clicks || 0) * eRatio);
          waMetrics.clicks += Math.round(Number(s.link_clicks || 0) * wRatio);
          emailMetrics.visits += Math.round(Number(s.website_visits || 0) * eRatio);
          waMetrics.visits += Math.round(Number(s.website_visits || 0) * wRatio);
          emailMetrics.leads += Math.round(Number(s.form_submissions || 0) * eRatio);
          waMetrics.leads += Math.round(Number(s.form_submissions || 0) * wRatio);
          emailMetrics.conversions += Math.round(Number(s.conversions || 0) * eRatio);
          waMetrics.conversions += Math.round(Number(s.conversions || 0) * wRatio);
        }
      }
    }

    const effectiveTotalRead = Math.max(totalRead, ctaAgg.uniqueClickers || 0);
    const readToCtaUniqueRate = effectiveTotalRead > 0 ? ((ctaAgg.uniqueClickers / effectiveTotalRead) * 100).toFixed(1) : '0.0';
    const readToCtaTotalRate = effectiveTotalRead > 0 ? ((ctaAgg.totalCtaClicks / effectiveTotalRead) * 100).toFixed(1) : '0.0';
    const deliveryRate = totalSent > 0 ? ((Math.min(totalDelivered, totalSent) / totalSent) * 100).toFixed(1) : '0.0';
    const clickRate = totalDelivered > 0 ? ((totalClicks / totalDelivered) * 100).toFixed(1) : (totalSent > 0 ? ((totalClicks / totalSent) * 100).toFixed(1) : '0.0');
    const leadConversionRate = totalVisits > 0 ? ((totalLeads / totalVisits) * 100).toFixed(1) : '0.0';
    const qualifiedLeadRate = totalLeads > 0 ? ((totalQualified / totalLeads) * 100).toFixed(1) : '0.0';
    const salesConversionRate = totalQualified > 0 ? ((totalConversions / totalQualified) * 100).toFixed(1) : '0.0';
    const roi = totalCost > 0 ? (((totalRevenue - totalCost) / totalCost) * 100).toFixed(1) : '0.0';

    const campaignsRanking = campaigns
      .map((c) => {
        const s = c.stats || {};
        const sent = Number(s.messages_sent || 0);
        const del = Number(s.delivered ?? 0);
        const delRate = sent > 0 ? ((Math.min(del, sent) / sent) * 100).toFixed(1) : '0.0';
        const convRate = s.website_visits > 0 ? ((s.conversions / s.website_visits) * 100).toFixed(1) : '0.0';
        const rev = Number(s.revenue_generated || 0);
        const spend = Number(c.actual_spent || c.budget || 0);
        const roiVal = spend > 0 ? (((rev - spend) / spend) * 100).toFixed(1) : '0.0';

        const ctaInfo = ctaAgg.campaignBreakdownMap.get(String(c._id)) || {
          totalCtaClicks: 0,
          uniqueClickers: 0,
          topCta: null,
          ctaBreakdown: []
        };
        const readCount = Number(s.opened_or_read || 0);
        const ratios = computeConversionRatios({
          sent,
          delivered: del,
          read: readCount,
          uniqueClickers: ctaInfo.uniqueClickers,
          totalClicks: ctaInfo.totalCtaClicks || Number(s.link_clicks || 0),
          leads: Number(s.form_submissions || 0),
          conversions: Number(s.conversions || 0)
        });

        return {
          _id: c._id,
          panel: c.panel || 'epc_marketing',
          name: c.campaign_name,
          code: c.campaign_code,
          channel: c.campaign_type,
          objective: c.campaign_objective,
          status: c.status,
          send_mode: c.send_mode || 'one_time',
          repeat_frequency: c.repeat_frequency || 'daily',
          send_time: c.send_time || '10:00',
          next_run_at: c.next_run_at || (c.status === 'scheduled' ? c.start_date : null),
          is_archived: Boolean(c.is_archived),
          run_count: Number(c.run_count || (sent > 0 ? 1 : 0)),
          last_run_at: c.last_run_at || c.start_date || c.created_at,
          created_at: c.created_at,
          owner_name: c.owner_name || '',
          owner_email: c.owner_email || '',
          sender_email: c.sender_email || '',
          state_names: c.state_names || [],
          cluster_names: c.cluster_names || [],
          sent,
          delivered: del,
          read: readCount,
          failed: Number(s.failed || 0),
          clicks: Number(s.link_clicks || 0),
          visits: Number(s.website_visits || 0),
          uniqueClickers: ctaInfo.uniqueClickers,
          topCta: ctaInfo.topCta,
          ctaBreakdown: ctaInfo.ctaBreakdown,
          leads: Number(s.form_submissions || 0),
          conversions: Number(s.conversions || 0),
          buyers_count: Number(s.conversions || 0),
          revenue: rev,
          conversionRate: `${convRate}%`,
          conversion_ratios: ratios,
          readToCtaPct: `${ratios.read_to_cta_unique_pct}%`,
          deliveryRate: `${delRate}%`,
          roi: `${roiVal}%`
        };
      })
      .sort((a, b) => (b.revenue || b.sent || 0) - (a.revenue || a.sent || 0))
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const couponsList = offers.map((o) => {
      const linkedCampaigns = campaigns.filter((c) => c.coupon_code && o.coupon_code && c.coupon_code === o.coupon_code);
      const conversions = linkedCampaigns.reduce((acc, c) => acc + (c.stats?.conversions || 0), 0);
      const rev = linkedCampaigns.reduce((acc, c) => acc + (c.stats?.revenue_generated || 0), 0);
      return {
        _id: o._id,
        code: o.coupon_code || o.offer_name,
        title: o.offer_name,
        discount: o.discount_type === 'percent' ? `${o.discount_value}% Off` : `₹${Number(o.discount_value || 0).toLocaleString('en-IN')} Flat`,
        type: o.discount_type,
        value: o.discount_value,
        applicableKits: (o.products_applicable || []).map((k) => k.name).filter(Boolean).join(', ') || 'All Solar Kits',
        redemptionsCount: conversions,
        uniqueEpcsRedeemed: conversions,
        revenueGenerated: rev,
        start_date: o.start_date,
        end_date: o.end_date,
        status: o.is_active ? 'Active' : 'Paused'
      };
    });

    const buyerIdSet = new Set();
    const buyerPhoneSet = new Set();
    const orderCountMap = new Map();
    const orderRevenueMap = new Map();
    for (const o of orders) {
      const revInr = Number(o.grand_total_paise || 0) / 100;
      if (o.epc_id) {
        const sid = String(o.epc_id);
        buyerIdSet.add(sid);
        orderCountMap.set(sid, (orderCountMap.get(sid) || 0) + 1);
        orderRevenueMap.set(sid, (orderRevenueMap.get(sid) || 0) + revInr);
      }
      if (o.customer_phone) {
        const p10 = String(o.customer_phone).replace(/\D/g, '').slice(-10);
        if (p10) {
          buyerPhoneSet.add(p10);
          orderCountMap.set(p10, (orderCountMap.get(p10) || 0) + 1);
          orderRevenueMap.set(p10, (orderRevenueMap.get(p10) || 0) + revInr);
        }
      }
    }

    const territoryClusterBuckets = new Map();
    for (const clu of geoResolver.franchiseeClusters || []) {
      const cluKey = clu.cluster_code || String(clu._id);
      territoryClusterBuckets.set(cluKey, {
        cluster: clu.cluster_name,
        cluster_code: clu.cluster_code,
        state: clu.state_name,
        warehouse: `${clu.cluster_name} (${(clu.district_names || []).slice(0, 3).join(', ')})`,
        totalEpcs: 0,
        buyerEpcs: 0,
        verifiedEpcs: 0,
        registeredEpcs: 0,
        ordersPlaced: 0,
        revenueInr: 0
      });
    }

    const seenPartners = new Map();
    for (const epc of epcs) {
      const p10 = String(epc.whatsapp || '').replace(/\D/g, '').slice(-10);
      const em = String(epc.email || '').toLowerCase().trim();
      const key = p10 || em || String(epc._id);
      if (seenPartners.has(key)) continue;
      const eid = String(epc._id);
      const ordCount = orderCountMap.get(eid) || orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(eid) || orderRevenueMap.get(p10) || 0;
      const isBuyer = buyerIdSet.has(eid) || (p10 && buyerPhoneSet.has(p10));
      const isVerified =
        ['verified_automatic', 'verified_admin'].includes(epc.gst_verification_status) &&
        epc.is_gstin_active === true;
      let dName = epc.district_name || '';
      let sName = epc.state_name || '';
      if (!dName && epc.districts?.[0]) dName = geoResolver.districtById.get(String(epc.districts[0]))?.name || '';
      if (!sName && epc.states?.[0]) sName = geoResolver.stateById.get(String(epc.states[0]))?.name || '';
      seenPartners.set(key, {
        state: sName || 'Unassigned',
        district: dName || 'Unassigned',
        orders: ordCount,
        revenueInr: ordRev,
        type: classifyEpcPartner({ gstin: epc.gstin, lifetimeOrders: ordCount, is_buyer: isBuyer, is_verified: isVerified })
      });
    }
    for (const lead of leads) {
      const p10 = String(lead.phone || lead.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(lead.email || '').toLowerCase().trim();
      const key = p10 || em || String(lead._id);
      if (seenPartners.has(key)) continue;
      const ordCount = Number(lead.lifetime_orders || 0) || orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(p10) || 0;
      seenPartners.set(key, {
        state: lead.state_name || 'Unassigned',
        district: lead.district_name || 'Unassigned',
        orders: ordCount,
        revenueInr: ordRev,
        type: classifyEpcPartner({ gstin: lead.gst_number, lifetimeOrders: ordCount })
      });
    }
    for (const comp of adminEpcCompanies) {
      const p10 = String(comp.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(comp.email || '').toLowerCase().trim();
      const key = p10 || em || String(comp._id);
      if (seenPartners.has(key)) continue;
      const sName =
        comp.state_name ||
        (comp.working_states?.[0] ? geoResolver.stateById.get(String(comp.working_states[0]))?.name || '' : '') ||
        'Unassigned';
      const ordCount = orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(p10) || 0;
      const isVerified =
        comp.epc_type_code === 'verified_epc' ||
        comp.source === 'verified' ||
        /verified/i.test(String(comp.epc_type || ''));
      const isBuyer = comp.epc_type_code === 'buyer' || ordCount > 0;
      seenPartners.set(key, {
        state: sName,
        district: comp.district_name || 'Unassigned',
        orders: ordCount,
        revenueInr: ordRev,
        type: classifyEpcPartner({ gstin: comp.gst_number, lifetimeOrders: ordCount, is_buyer: isBuyer, is_verified: isVerified })
      });
    }
    for (const lm of convertedMarketingLeads) {
      const p10 = String(lm.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(lm.email || '').toLowerCase().trim();
      const key = p10 || em || String(lm._id);
      if (seenPartners.has(key)) continue;
      const ordCount = Number(lm.milestones?.epc_sales_converted?.total_orders || 0) || orderCountMap.get(p10) || 0;
      const ordRev = Number(lm.milestones?.epc_sales_converted?.total_revenue_inr || 0) || orderRevenueMap.get(p10) || 0;
      seenPartners.set(key, {
        state: lm.state_name || 'Unassigned',
        district: lm.district_name || 'Unassigned',
        orders: ordCount,
        revenueInr: ordRev,
        type: classifyEpcPartner({
          gstin: lm.gst_number,
          lifetimeOrders: ordCount,
          is_buyer: Boolean(lm.milestones?.epc_sales_converted?.has_order),
          is_verified: Boolean(lm.milestones?.epc_registered?.gst_verified === true)
        })
      });
    }

    const partners = Array.from(seenPartners.values());
    const buyerEpcs = partners.filter((p) => p.type === 'Buyer EPC').length;
    const verifiedEpcs = partners.filter((p) => p.type === 'Verified EPC').length;
    const registeredEpcs = partners.filter((p) => p.type === 'Registered EPC').length;

    for (const p of partners) {
      const resolved = geoResolver.resolve({ stateName: p.state === 'Unassigned' ? '' : p.state, districtName: p.district === 'Unassigned' ? '' : p.district });
      const bKey = resolved.cluster_code || (resolved.state ? `UNCLU::${resolved.state}` : 'UNSPECIFIED');
      if (!territoryClusterBuckets.has(bKey)) {
        territoryClusterBuckets.set(bKey, {
          cluster: resolved.cluster_name || (resolved.state ? `${resolved.state} (Other Districts)` : 'Unspecified'),
          cluster_code: resolved.cluster_code || '',
          state: resolved.state || 'Unspecified',
          warehouse: resolved.state || 'Direct Region',
          totalEpcs: 0,
          buyerEpcs: 0,
          verifiedEpcs: 0,
          registeredEpcs: 0,
          ordersPlaced: 0,
          revenueInr: 0
        });
      }
      const b = territoryClusterBuckets.get(bKey);
      b.totalEpcs += 1;
      if (p.type === 'Buyer EPC') b.buyerEpcs += 1;
      else if (p.type === 'Verified EPC') b.verifiedEpcs += 1;
      else b.registeredEpcs += 1;
      b.ordersPlaced += p.orders;
      b.revenueInr += p.revenueInr || 0;
    }

    const epcTerritoryPerformance = Array.from(territoryClusterBuckets.values())
      .filter((b) => b.totalEpcs > 0 || b.ordersPlaced > 0)
      .map((b) => {
        const convPct = b.totalEpcs > 0 ? ((b.buyerEpcs / b.totalEpcs) * 100).toFixed(1) : '0.0';
        let dominantType = 'Registered EPC';
        if (b.buyerEpcs >= b.verifiedEpcs && b.buyerEpcs >= b.registeredEpcs && b.buyerEpcs > 0) dominantType = 'Buyer EPC';
        else if (b.verifiedEpcs >= b.registeredEpcs && b.verifiedEpcs > 0) dominantType = 'Verified EPC';
        return {
          ...b,
          revenueInr: Math.round(b.revenueInr),
          conversionRatio: `${convPct}%`,
          dominantType
        };
      })
      .sort((a, b) => b.totalEpcs - a.totalEpcs || b.ordersPlaced - a.ordersPlaced);

    const activeStatesSet = new Set(partners.map((p) => p.state).filter((s) => s && s !== 'Unassigned' && s !== 'Unspecified'));

    const backendBase = campaignService.resolveBackendBaseUrl(req);
    const campaignById = new Map(campaigns.map((c) => [String(c._id), c]));
    const campaignByCode = new Map(
      campaigns
        .filter((c) => c.campaign_code || c.utm_campaign)
        .flatMap((c) => [
          c.campaign_code ? [String(c.campaign_code).toUpperCase(), c] : null,
          c.utm_campaign ? [String(c.utm_campaign).toLowerCase(), c] : null
        ])
        .filter(Boolean)
    );

    const attributedLeadsRaw = await WebsiteEpcLead.find({
      deleted_at: null,
      $or: [{ campaign_id: { $ne: null } }, { utm_campaign: { $nin: [null, ''] } }]
    })
      .select('lead_id name company_name phone email state_name gst_number lead_status status campaign_id campaign_code utm_source utm_campaign clicked_cta_label submitted_ip created_at')
      .sort({ created_at: -1 })
      .limit(200)
      .lean()
      .catch(() => []);

    const leadCountByCampaign = new Map();
    const campaignAttributedLeads = attributedLeadsRaw.map((l) => {
      const matchedCamp =
        (l.campaign_id ? campaignById.get(String(l.campaign_id)) : null) ||
        (l.campaign_code ? campaignByCode.get(String(l.campaign_code).toUpperCase()) : null) ||
        (l.utm_campaign ? campaignByCode.get(String(l.utm_campaign).toLowerCase()) : null);
      if (matchedCamp) {
        const cid = String(matchedCamp._id);
        leadCountByCampaign.set(cid, (leadCountByCampaign.get(cid) || 0) + 1);
      }
      return {
        _id: l._id,
        lead_id: l.lead_id,
        name: l.name || l.company_name || 'EPC Lead',
        company_name: l.company_name || l.name || '',
        phone: l.phone || '',
        email: l.email || '',
        state_name: l.state_name || '',
        gst_number: l.gst_number || '',
        lead_status: l.lead_status || l.status || 'New',
        campaign_id: matchedCamp?._id || l.campaign_id || null,
        campaign_name: matchedCamp?.campaign_name || l.utm_campaign || 'Campaign Lead',
        campaign_code: matchedCamp?.campaign_code || l.campaign_code || '',
        clicked_cta_label: l.clicked_cta_label || 'Fill Form',
        utm_source: l.utm_source || '',
        submitted_ip: l.submitted_ip || '',
        created_at: l.created_at
      };
    });

    const uniqueLinksReport = campaigns
      .filter((c) => c.tracking_short_code || c.tracking_full_url || c.destination_url)
      .map((c) => {
        const s = c.stats || {};
        const ctaInfo = ctaAgg.campaignBreakdownMap.get(String(c._id)) || {
          totalCtaClicks: 0,
          uniqueClickers: 0
        };
        const clicks = Math.max(Number(s.link_clicks || 0), Number(ctaInfo.totalCtaClicks || 0));
        const leads = Math.max(Number(s.form_submissions || 0), leadCountByCampaign.get(String(c._id)) || 0);
        const clickToLeadRate = clicks > 0 ? ((leads / clicks) * 100).toFixed(1) : '0.0';
        return {
          campaign_id: c._id,
          campaign_name: c.campaign_name,
          campaign_code: c.campaign_code,
          objective: c.campaign_objective || c.purpose || '',
          channel: c.campaign_type,
          status: c.status,
          short_code: c.tracking_short_code || '',
          short_url: c.tracking_short_code ? `${backendBase}/api/marketing/t/${c.tracking_short_code}` : '',
          full_url: c.tracking_full_url || campaignService.buildUtmDestinationUrl(c),
          clicks,
          unique_clickers: ctaInfo.uniqueClickers || 0,
          website_visits: Number(s.website_visits || 0),
          leads_generated: leads,
          conversions: Number(s.conversions || 0),
          click_to_lead_rate: `${clickToLeadRate}%`,
          created_at: c.created_at
        };
      });

    const payload = {
      success: true,
      data: {
        summary: {
          totalCampaigns,
          activeCampaigns,
          successfulCampaignsCount: completedCampaigns,
          campaignStatusCounts,
          totalSent,
          totalDelivered,
          totalFailed,
          totalRead,
          totalClicks,
          totalVisits,
          totalLeads,
          totalQualified,
          totalConversions,
          totalRevenue: Math.round(totalRevenue),
          totalCost: Math.round(totalCost),
          deliveryRate,
          clickRate,
          readToCtaUniqueRate,
          readToCtaTotalRate,
          leadConversionRate,
          qualifiedLeadRate,
          salesConversionRate,
          roi,
          totalEpcs: partners.length,
          buyerEpcs,
          verifiedEpcs,
          registeredEpcs,
          activeCouponsCount: couponsList.filter((c) => c.status === 'Active').length,
          totalCouponsCount: couponsList.length,
          activeClustersCount: (geoResolver.franchiseeClusters || []).length || epcTerritoryPerformance.length,
          activeStatesCount: activeStatesSet.size,
          segmentGroupsCount: segmentAnalytics?.summary?.total_segments || 0,
          segmentLeadsUploaded: segmentAnalytics?.summary?.total_leads_uploaded || 0,
          segmentRegistered: segmentAnalytics?.summary?.total_registered || 0,
          segmentVerified: segmentAnalytics?.summary?.total_verified || 0,
          segmentBuyers: segmentAnalytics?.summary?.total_buyers || 0,
          segmentRevenueInr: segmentAnalytics?.summary?.total_revenue_inr || 0
        },
        channels: {
          email: emailMetrics,
          whatsapp: waMetrics
        },
        funnel: [
          { stage: '1. Messages Sent', count: totalSent, desc: 'Emails & WhatsApp dispatched via configured providers' },
          { stage: '2. Messages Failed', count: totalFailed, desc: 'Bounces, credential or provider errors logged' },
          { stage: '3. Tracking Clicks', count: totalClicks, desc: 'Clicks captured through /api/marketing/t short links' },
          { stage: '4. Website Visits', count: totalVisits, desc: 'Attributed campaign landing sessions' },
          { stage: '5. Form Submissions', count: totalLeads, desc: 'Enquiries & bulk kit requests attributed' },
          { stage: '6. Confirmed Conversions', count: totalConversions, desc: 'Paid Kit orders attributed to campaigns' }
        ],
        campaignsRanking,
        couponsList,
        epcTerritoryPerformance,
        segmentAnalytics,
        ctaAnalytics: {
          totalCtaClicks: ctaAgg.totalCtaClicks,
          uniqueClickers: ctaAgg.uniqueClickers,
          pdfDownloadsCount: ctaAgg.pdfDownloadsCount,
          topCtasGlobal: ctaAgg.topCtasGlobal,
          recentClicks: ctaAgg.recentClicks
        },
        uniqueLinksReport,
        campaignAttributedLeads
      }
    };
    if (!hasCtaFilter) {
      marketingAnalyticsCache.set(cacheKey, payload);
    }
    res.json(payload);
  } catch (error) {
    console.error('❌ [Marketing] getDashboardAnalytics error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 1B. Live India Territory Map Analytics (100% Dynamic from MongoDB) ───
const getTerritoryMapAnalytics = async (req, res) => {
  const { refresh, ...queryRest } = req.query;
  const cacheKey = `territory:${JSON.stringify(queryRest)}`;
  if (refresh !== 'true') {
    const cached = marketingGeoAnalyticsCache.get(cacheKey);
    if (cached) {
      if (Date.now() - cached.fetchedAt > GEO_SWR_TTL_MS && !geoAnalyticsInFlight.has(cacheKey)) {
        const fakeRes = { json: (body) => safeBoundedSet(marketingGeoAnalyticsCache, 40, cacheKey, { body, fetchedAt: Date.now() }), status: () => ({ json: () => {} }) };
        const bg = _getTerritoryMapAnalyticsCore(req, fakeRes).finally(() => geoAnalyticsInFlight.delete(cacheKey));
        geoAnalyticsInFlight.set(cacheKey, bg);
      }
      return res.json(cached.body);
    }
    if (geoAnalyticsInFlight.has(cacheKey)) {
      const body = await geoAnalyticsInFlight.get(cacheKey);
      if (body) return res.json(body);
    }
  }
  let capturedBody = null;
  const captureRes = {
    json: (body) => {
      capturedBody = body;
      if (body?.success) safeBoundedSet(marketingGeoAnalyticsCache, 40, cacheKey, { body, fetchedAt: Date.now() });
      return res.json(body);
    },
    status: (code) => ({ json: (body) => res.status(code).json(body) })
  };
  const p = _getTerritoryMapAnalyticsCore(req, captureRes)
    .then(() => capturedBody)
    .finally(() => geoAnalyticsInFlight.delete(cacheKey));
  geoAnalyticsInFlight.set(cacheKey, p);
  return p;
};

const _getTerritoryMapAnalyticsCore = async (req, res) => {
  try {
    const { type, objective, state: filterState, cluster: filterCluster, group: filterGroup, segment_id } = req.query;
    const groupTokens =
      filterGroup && filterGroup !== 'ALL' && filterGroup !== 'all'
        ? normalizeGroupTokenSet([], [filterGroup])
        : new Set();

    const campQuery = {
      ...buildPanelFilter(req.query?.panel || req.query?.scope || ''),
      is_archived: { $ne: true }
    };
    if (type && type !== 'ALL' && type !== 'all') campQuery.campaign_type = type;
    if (objective && objective !== 'ALL' && objective !== 'all') {
      campQuery.$or = [{ campaign_objective: objective }, { purpose: objective }];
    }

    const [geoResolver, campaigns, segmentAnalytics, epcs, websiteLeads, adminEpcCompanies, convertedMarketingLeads, epcOrders] = await Promise.all([
      buildGeoAndClusterResolver(),
      MarketingCampaign.find(campQuery)
        .select('_id campaign_name campaign_code campaign_type campaign_objective purpose status area_type state_ids state_names cluster_ids cluster_names district_ids segment_ids segment_state_filter stats created_at')
        .sort({ created_at: -1 })
        .lean(),
      computeDynamicSegmentAnalytics({ state: filterState || '', segment_id: segment_id || '' }),
      EpcAccount.find({ deleted_at: null })
        .select('_id email whatsapp gstin gst_verification_status is_gstin_active state_name district_name states districts group_ids group_names kit_capacity_kw')
        .lean()
        .catch(() => []),
      WebsiteEpcLead.find({ deleted_at: null })
        .select('_id email phone mobile_number gst_number state_name district_name cluster_name cluster_code lifetime_orders group_ids group_names kit_capacity_kw')
        .lean()
        .catch(() => []),
      EpcCompany
        ? EpcCompany.find({ deleted_at: null })
          .select('_id email mobile_number gst_number state_name working_states district_name cluster_name cluster_code epc_type epc_type_code source group_ids group_names kit_capacity_kw')
          .lean()
          .catch(() => [])
        : [],
      LeadMaster
        ? LeadMaster.find(CONVERTED_EPC_LEAD_MATCH)
          .select('_id email mobile_number gst_number state_name district_name cluster_name cluster_code linked_epc_id milestones group_ids group_names subgroup_names kit_capacity_kw')
          .lean()
          .then((rows) => rows.filter(isConvertedEpcLead))
          .catch((err) => { console.warn('[MarketingController] reports LeadMaster failed:', err?.message || err); return []; })
        : [],
      EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] } })
        .select('_id epc_id customer_phone grand_total_paise state_name')
        .lean()
        .catch(() => [])
    ]);

    const stateCampaignData = {};
    const ensureState = (stateName, stateId = null) => {
      const clean = String(stateName || '').trim();
      if (!clean || clean === 'Unspecified') return null;
      const keyTok = cleanStateToken(clean);
      let existingKey = Object.keys(stateCampaignData).find((k) => cleanStateToken(k) === keyTok);
      if (!existingKey) {
        existingKey = clean;
        stateCampaignData[existingKey] = {
          state_name: existingKey,
          state_id: stateId || null,
          state_code: STATE_CODE_MAP[existingKey] || existingKey.slice(0, 2).toUpperCase(),
          epc_count: 0,
          platform_total_epcs: 0,
          platform_registered_epcs: 0,
          platform_verified_epcs: 0,
          platform_buyer_epcs: 0,
          platform_orders: 0,
          platform_revenue_inr: 0,
          unclustered_epcs: 0,
          unclustered_registered_epcs: 0,
          unclustered_verified_epcs: 0,
          unclustered_buyer_epcs: 0,
          unclustered_orders: 0,
          unclustered_revenue_inr: 0,
          has_active: false,
          campaign_count: 0,
          campaign_type: 'none',
          channels: [],
          delivered: 0,
          leads: 0,
          conversions: 0,
          revenue: 0,
          clusters: [],
          cluster_details: [],
          running_campaigns: [],
          segment_leads_uploaded: 0,
          segment_registered: 0,
          segment_verified: 0,
          segment_buyers: 0,
          segment_orders: 0,
          segment_revenue_inr: 0,
          segment_conversion_rate_pct: 0,
          post_campaign_conversions: 0,
          post_campaign_revenue_inr: 0,
          segments: []
        };
      } else if (stateId && !stateCampaignData[existingKey].state_id) {
        stateCampaignData[existingKey].state_id = stateId;
      }
      return stateCampaignData[existingKey];
    };

    for (const s of geoResolver.states || []) {
      if (filterState && filterState !== 'ALL' && cleanStateToken(s.name) !== cleanStateToken(filterState)) continue;
      ensureState(s.name, s._id);
    }

    for (const clu of geoResolver.franchiseeClusters || []) {
      const stObj = ensureState(clu.state_name, clu.state_id);
      if (!stObj) continue;
      if (!stObj.clusters.includes(clu.cluster_name)) {
        stObj.clusters.push(clu.cluster_name);
      }
      stObj.cluster_details.push({
        cluster_id: clu._id,
        cluster_name: clu.cluster_name,
        cluster_code: clu.cluster_code,
        color_code: clu.color_code || '#2563eb',
        status: clu.status || 'available',
        districts: clu.district_names || [],
        leads_uploaded: 0,
        registered_count: 0,
        verified_count: 0,
        buyers_count: 0,
        platform_total_epcs: 0,
        platform_registered_epcs: 0,
        platform_verified_epcs: 0,
        platform_buyer_epcs: 0,
        platform_orders: 0,
        platform_revenue_inr: 0,
        post_campaign_conversions: 0
      });
    }

    // Aggregate deduplicated live Platform EPCs (Registered / Verified / Buyer) across State -> Cluster -> District
    const buyerIdSet = new Set();
    const buyerPhoneSet = new Set();
    const orderCountMap = new Map();
    const orderRevenueMap = new Map();
    for (const o of epcOrders) {
      const revInr = Number(o.grand_total_paise || 0) / 100;
      if (o.epc_id) {
        const sid = String(o.epc_id);
        buyerIdSet.add(sid);
        orderCountMap.set(sid, (orderCountMap.get(sid) || 0) + 1);
        orderRevenueMap.set(sid, (orderRevenueMap.get(sid) || 0) + revInr);
      }
      if (o.customer_phone) {
        const p10 = String(o.customer_phone).replace(/\D/g, '').slice(-10);
        if (p10) {
          buyerPhoneSet.add(p10);
          orderCountMap.set(p10, (orderCountMap.get(p10) || 0) + 1);
          orderRevenueMap.set(p10, (orderRevenueMap.get(p10) || 0) + revInr);
        }
      }
    }

    const platformPartners = new Map();
    for (const epc of epcs) {
      if (groupTokens.size > 0 && !matchesGroupTokens(epc, groupTokens)) continue;
      const p10 = String(epc.whatsapp || '').replace(/\D/g, '').slice(-10);
      const em = String(epc.email || '').toLowerCase().trim();
      const key = p10 || em || String(epc._id);
      if (platformPartners.has(key)) continue;
      const eid = String(epc._id);
      const ordCount = orderCountMap.get(eid) || orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(eid) || orderRevenueMap.get(p10) || 0;
      const isBuyer = buyerIdSet.has(eid) || (p10 && buyerPhoneSet.has(p10));
      const isVerified =
        ['verified_automatic', 'verified_admin'].includes(epc.gst_verification_status) &&
        epc.is_gstin_active === true;
      let dName = epc.district_name || '';
      let sName = epc.state_name || '';
      if (!dName && epc.districts?.[0]) dName = geoResolver.districtById.get(String(epc.districts[0]))?.name || '';
      if (!sName && epc.states?.[0]) sName = geoResolver.stateById.get(String(epc.states[0]))?.name || '';
      platformPartners.set(key, {
        state_name: sName,
        district_name: dName,
        orders: ordCount,
        revenue_inr: ordRev,
        type: classifyEpcPartner({ gstin: epc.gstin, lifetimeOrders: ordCount, is_buyer: isBuyer, is_verified: isVerified })
      });
    }
    for (const lead of websiteLeads) {
      if (groupTokens.size > 0 && !matchesGroupTokens(lead, groupTokens)) continue;
      const p10 = String(lead.phone || lead.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(lead.email || '').toLowerCase().trim();
      const key = p10 || em || String(lead._id);
      if (platformPartners.has(key)) continue;
      const ordCount = Number(lead.lifetime_orders || 0) || orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(p10) || 0;
      platformPartners.set(key, {
        state_name: lead.state_name || '',
        district_name: lead.district_name || '',
        cluster_name: lead.cluster_name || '',
        cluster_code: lead.cluster_code || '',
        orders: ordCount,
        revenue_inr: ordRev,
        type: classifyEpcPartner({ gstin: lead.gst_number, lifetimeOrders: ordCount })
      });
    }
    for (const comp of adminEpcCompanies) {
      if (groupTokens.size > 0 && !matchesGroupTokens(comp, groupTokens)) continue;
      const p10 = String(comp.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(comp.email || '').toLowerCase().trim();
      const key = p10 || em || String(comp._id);
      if (platformPartners.has(key)) continue;
      let sName = comp.state_name || '';
      if (!sName && comp.working_states?.[0]) sName = geoResolver.stateById.get(String(comp.working_states[0]))?.name || '';
      const ordCount = orderCountMap.get(p10) || 0;
      const ordRev = orderRevenueMap.get(p10) || 0;
      const isBuyer = comp.epc_type_code === 'buyer' || ordCount > 0;
      const isVerified =
        comp.epc_type_code === 'verified_epc' ||
        comp.source === 'verified' ||
        /verified/i.test(String(comp.epc_type || ''));
      platformPartners.set(key, {
        state_name: sName,
        district_name: comp.district_name || '',
        cluster_name: comp.cluster_name || '',
        cluster_code: comp.cluster_code || '',
        orders: ordCount,
        revenue_inr: ordRev,
        type: classifyEpcPartner({ gstin: comp.gst_number, lifetimeOrders: ordCount, is_buyer: isBuyer, is_verified: isVerified })
      });
    }
    for (const lm of convertedMarketingLeads) {
      if (groupTokens.size > 0 && !matchesGroupTokens(lm, groupTokens)) continue;
      const p10 = String(lm.mobile_number || '').replace(/\D/g, '').slice(-10);
      const em = String(lm.email || '').toLowerCase().trim();
      const key = p10 || em || String(lm._id);
      if (platformPartners.has(key)) continue;
      const ordCount = Number(lm.milestones?.epc_sales_converted?.total_orders || 0) || orderCountMap.get(p10) || 0;
      const ordRev = Number(lm.milestones?.epc_sales_converted?.total_revenue_inr || 0) || orderRevenueMap.get(p10) || 0;
      platformPartners.set(key, {
        state_name: lm.state_name || '',
        district_name: lm.district_name || '',
        cluster_name: lm.cluster_name || '',
        cluster_code: lm.cluster_code || '',
        orders: ordCount,
        revenue_inr: ordRev,
        type: classifyEpcPartner({
          gstin: lm.gst_number,
          lifetimeOrders: ordCount,
          is_buyer: Boolean(lm.milestones?.epc_sales_converted?.has_order),
          is_verified: Boolean(lm.milestones?.epc_registered?.gst_verified === true)
        })
      });
    }

    const districtPlatformMap = new Map();
    const ensureDistrictNode = (stName, distName, extra = {}) => {
      const dk = `${cleanStateToken(stName)}::${cleanGeoToken(distName)}`;
      if (!districtPlatformMap.has(dk)) {
        districtPlatformMap.set(dk, {
          state_name: stName,
          district_name: distName,
          cluster_name: extra.cluster_name || '',
          cluster_code: extra.cluster_code || '',
          cluster_status: extra.cluster_status || '',
          platform_total_epcs: 0,
          platform_registered_epcs: 0,
          platform_verified_epcs: 0,
          platform_buyer_epcs: 0,
          platform_orders: 0,
          platform_revenue_inr: 0,
          leads_uploaded: 0,
          registered_count: 0,
          verified_count: 0,
          buyers_count: 0
        });
      }
      const dNode = districtPlatformMap.get(dk);
      if (extra.cluster_name && !dNode.cluster_name) {
        dNode.cluster_name = extra.cluster_name;
        dNode.cluster_code = extra.cluster_code || '';
        dNode.cluster_status = extra.cluster_status || '';
      }
      return dNode;
    };

    for (const clu of geoResolver.franchiseeClusters || []) {
      for (const dn of clu.district_names || []) {
        ensureDistrictNode(clu.state_name, dn, {
          cluster_name: clu.cluster_name,
          cluster_code: clu.cluster_code,
          cluster_status: clu.status || 'available'
        });
      }
    }

    let platformTotalEpcs = 0;
    let platformRegisteredEpcs = 0;
    let platformVerifiedEpcs = 0;
    let platformBuyerEpcs = 0;
    let platformTotalOrders = 0;
    let platformTotalRevenueInr = 0;

    for (const p of platformPartners.values()) {
      const resolved = geoResolver.resolve({
        stateName: p.state_name,
        districtName: p.district_name,
        clusterName: p.cluster_code || p.cluster_name || ''
      });
      const stName = resolved.state || p.state_name || '';
      const distName = resolved.district || p.district_name || '';
      const cluCode = resolved.cluster_code || p.cluster_code || '';
      const cluName = resolved.cluster_name || p.cluster_name || '';
      const isUnclusteredFilter = filterCluster && ['UNCLUSTERED', 'UNMAPPED', 'UNASSIGNED'].includes(String(filterCluster).toUpperCase());

      if (filterState && filterState !== 'ALL' && cleanStateToken(stName) !== cleanStateToken(filterState)) continue;

      const stObjForMatch = stName ? ensureState(stName) : null;
      const matchedCluObj = stObjForMatch && (cluCode || cluName)
        ? stObjForMatch.cluster_details.find((cd) => {
            if (cd.is_unclustered) return false;
            if (cluCode && cd.cluster_code && String(cd.cluster_code).trim().toUpperCase() === String(cluCode).trim().toUpperCase()) return true;
            if (cluName && cd.cluster_name && cleanGeoToken(cd.cluster_name) === cleanGeoToken(cluName)) return true;
            return false;
          })
        : null;

      if (filterCluster && filterCluster !== 'ALL') {
        if (isUnclusteredFilter) {
          if (matchedCluObj) continue;
        } else {
          const fcTok = cleanGeoToken(filterCluster);
          const matchFilter =
            (cluName && cleanGeoToken(cluName) === fcTok) ||
            (cluCode && String(cluCode).toUpperCase() === String(filterCluster).toUpperCase()) ||
            (matchedCluObj && (cleanGeoToken(matchedCluObj.cluster_name) === fcTok || String(matchedCluObj.cluster_code).toUpperCase() === String(filterCluster).toUpperCase()));
          if (!matchFilter) continue;
        }
      }

      platformTotalEpcs += 1;
      if (p.type === 'Buyer EPC') platformBuyerEpcs += 1;
      else if (p.type === 'Verified EPC') platformVerifiedEpcs += 1;
      else platformRegisteredEpcs += 1;
      platformTotalOrders += p.orders || 0;
      platformTotalRevenueInr += p.revenue_inr || 0;

      if (stObjForMatch) {
        const stObj = stObjForMatch;
        stObj.epc_count += 1;
        stObj.platform_total_epcs += 1;
        if (p.type === 'Buyer EPC') stObj.platform_buyer_epcs += 1;
        else if (p.type === 'Verified EPC') stObj.platform_verified_epcs += 1;
        else stObj.platform_registered_epcs += 1;
        stObj.platform_orders += p.orders || 0;
        stObj.platform_revenue_inr = Math.round((stObj.platform_revenue_inr || 0) + (p.revenue_inr || 0));
        stObj.has_active = true;

        if (matchedCluObj) {
          matchedCluObj.platform_total_epcs += 1;
          if (p.type === 'Buyer EPC') matchedCluObj.platform_buyer_epcs += 1;
          else if (p.type === 'Verified EPC') matchedCluObj.platform_verified_epcs += 1;
          else matchedCluObj.platform_registered_epcs += 1;
          matchedCluObj.platform_orders += p.orders || 0;
          matchedCluObj.platform_revenue_inr = Math.round((matchedCluObj.platform_revenue_inr || 0) + (p.revenue_inr || 0));
        } else {
          // Keep unclustered / missing-district EPCs visible so SUM(clusters) === State Total
          stObj.unclustered_epcs += 1;
          if (p.type === 'Buyer EPC') stObj.unclustered_buyer_epcs += 1;
          else if (p.type === 'Verified EPC') stObj.unclustered_verified_epcs += 1;
          else stObj.unclustered_registered_epcs += 1;
          stObj.unclustered_orders += p.orders || 0;
          stObj.unclustered_revenue_inr = Math.round((stObj.unclustered_revenue_inr || 0) + (p.revenue_inr || 0));
        }
      }

      if (stName) {
        const effectiveDistName = distName || 'Unspecified / Missing District';
        const dn = ensureDistrictNode(stName, effectiveDistName, {
          cluster_name: matchedCluObj?.cluster_name || (distName ? cluName : 'Unassigned / Missing District'),
          cluster_code: matchedCluObj?.cluster_code || cluCode || '',
          cluster_status: matchedCluObj?.status || (matchedCluObj ? 'available' : 'unclustered')
        });
        if (!distName) dn.is_unspecified_district = true;
        dn.platform_total_epcs += 1;
        if (p.type === 'Buyer EPC') dn.platform_buyer_epcs += 1;
        else if (p.type === 'Verified EPC') dn.platform_verified_epcs += 1;
        else dn.platform_registered_epcs += 1;
        dn.platform_orders += p.orders || 0;
        dn.platform_revenue_inr = Math.round((dn.platform_revenue_inr || 0) + (p.revenue_inr || 0));
      }
    }

    // Append explicit Unassigned / Outside Cluster row inside cluster_details so cluster sums ALWAYS equal state totals
    Object.values(stateCampaignData).forEach((stObj) => {
      if (stObj.unclustered_epcs > 0) {
        stObj.cluster_details.push({
          cluster_id: `unclustered_${stObj.state_code || stObj.state_name}`,
          cluster_name: 'Unassigned / Missing District',
          cluster_code: 'UNCLUSTERED',
          color_code: '#94a3b8',
          status: 'unclustered',
          is_unclustered: true,
          districts: [],
          leads_uploaded: 0,
          registered_count: 0,
          verified_count: 0,
          buyers_count: 0,
          platform_total_epcs: stObj.unclustered_epcs,
          platform_registered_epcs: stObj.unclustered_registered_epcs,
          platform_verified_epcs: stObj.unclustered_verified_epcs,
          platform_buyer_epcs: stObj.unclustered_buyer_epcs,
          platform_orders: stObj.unclustered_orders,
          platform_revenue_inr: stObj.unclustered_revenue_inr,
          post_campaign_conversions: 0
        });
      }
    });

    for (const segDist of segmentAnalytics.map_territory?.districts || []) {
      const dn = ensureDistrictNode(segDist.state_name, segDist.district_name, {
        cluster_name: segDist.cluster_name,
        cluster_code: segDist.cluster_code
      });
      dn.leads_uploaded = segDist.leads_uploaded || 0;
      dn.registered_count = segDist.registered_count || 0;
      dn.verified_count = segDist.verified_count || 0;
      dn.buyers_count = segDist.buyers_count || 0;
    }

    const segByStateToken = new Map(
      (segmentAnalytics.map_territory?.states || []).map((st) => [cleanStateToken(st.state_name), st])
    );

    Object.values(stateCampaignData).forEach((stObj) => {
      const segSt = segByStateToken.get(cleanStateToken(stObj.state_name));
      if (!segSt) return;
      stObj.segment_leads_uploaded = segSt.leads_uploaded;
      stObj.segment_registered = segSt.registered_count;
      stObj.segment_verified = segSt.verified_count;
      stObj.segment_buyers = segSt.buyers_count;
      stObj.segment_orders = segSt.orders_count;
      stObj.segment_revenue_inr = segSt.revenue_inr;
      stObj.segment_conversion_rate_pct = segSt.registration_rate_pct;
      stObj.post_campaign_conversions = segSt.post_campaign_conversions;
      stObj.post_campaign_revenue_inr = segSt.post_campaign_revenue_inr;
      stObj.segments = segSt.segments || [];

      if (segSt.leads_uploaded > 0 || segSt.post_campaign_conversions > 0) {
        stObj.has_active = true;
      }

      const segCluMap = new Map((segSt.clusters || []).map((c) => [c.cluster_code || c.cluster_name, c]));
      stObj.cluster_details = stObj.cluster_details.map((cd) => {
        const sc = segCluMap.get(cd.cluster_code) || segCluMap.get(cd.cluster_name);
        if (!sc) return cd;
        return {
          ...cd,
          leads_uploaded: sc.leads_uploaded,
          registered_count: sc.registered_count,
          verified_count: sc.verified_count,
          buyers_count: sc.buyers_count,
          orders_count: sc.orders_count,
          revenue_inr: sc.revenue_inr,
          post_campaign_conversions: sc.post_campaign_conversions,
          district_breakdown: sc.districts || []
        };
      });
    });

    const segStatesLookup = new Map();
    for (const seg of segmentAnalytics.segments || []) {
      const stNames = (seg.state_breakdown || []).map((sb) => sb.state).filter((s) => s && s !== 'Unspecified');
      segStatesLookup.set(String(seg._id), stNames);
    }

    const chanSets = new Map();
    for (const c of campaigns) {
      const targetStateNames = new Set();
      for (const sid of c.state_ids || []) {
        const sDoc = geoResolver.stateById.get(String(sid));
        if (sDoc?.name) targetStateNames.add(sDoc.name);
      }
      for (const sn of c.state_names || []) {
        const resSt = geoResolver.resolve({ stateName: sn });
        if (resSt.state) targetStateNames.add(resSt.state);
      }
      for (const did of c.district_ids || []) {
        const dDoc = geoResolver.districtById.get(String(did));
        const sDoc = dDoc ? geoResolver.stateById.get(String(dDoc.level_1)) : null;
        if (sDoc?.name) targetStateNames.add(sDoc.name);
      }
      if (c.segment_state_filter) {
        const resSt = geoResolver.resolve({ stateName: c.segment_state_filter });
        if (resSt.state) targetStateNames.add(resSt.state);
      }
      for (const segId of c.segment_ids || []) {
        const stList = segStatesLookup.get(String(segId)) || [];
        for (const sName of stList) targetStateNames.add(sName);
      }
      if (targetStateNames.size === 0 && c.area_type === 'all_india' && ['running', 'scheduled', 'completed'].includes(c.status)) {
        Object.keys(stateCampaignData).forEach((sName) => {
          if (stateCampaignData[sName].cluster_details.length > 0 || stateCampaignData[sName].segment_leads_uploaded > 0) {
            targetStateNames.add(sName);
          }
        });
      }

      const s = c.stats || {};
      const divisor = Math.max(1, targetStateNames.size);
      for (const sName of targetStateNames) {
        const stObj = ensureState(sName);
        if (!stObj) continue;
        if (['running', 'scheduled', 'completed'].includes(c.status)) {
          stObj.has_active = true;
        }
        stObj.campaign_count += 1;
        stObj.delivered += Math.round(Number(s.delivered || s.messages_sent || 0) / divisor);
        stObj.leads += Math.round(Number(s.form_submissions || 0) / divisor);
        stObj.conversions += Math.round(Number(s.conversions || 0) / divisor);
        stObj.revenue += Math.round(Number(s.revenue_generated || 0) / divisor);

        if (!chanSets.has(stObj.state_name)) chanSets.set(stObj.state_name, new Set());
        const cs = chanSets.get(stObj.state_name);
        if (c.campaign_type === 'both') {
          cs.add('whatsapp');
          cs.add('email');
        } else if (c.campaign_type) {
          cs.add(c.campaign_type);
        }

        stObj.running_campaigns.push({
          _id: c._id,
          name: c.campaign_name,
          code: c.campaign_code,
          type: c.campaign_type,
          objective: c.campaign_objective || c.purpose,
          status: c.status,
          delivered: Number(s.delivered || s.messages_sent || 0),
          leads: Number(s.form_submissions || 0),
          conversions: Number(s.conversions || 0),
          revenue: Number(s.revenue_generated || 0)
        });
      }
    }

    let totalLiveStates = 0;
    let totalLiveClusters = 0;
    let totalTerritoryDelivered = 0;
    let totalTerritoryLeads = 0;
    let totalTerritoryConversions = 0;
    let totalTerritoryRevenue = 0;

    Object.values(stateCampaignData).forEach((st) => {
      const ch = Array.from(chanSets.get(st.state_name) || []);
      st.channels = ch;
      if (ch.includes('whatsapp') && ch.includes('email')) st.campaign_type = 'both';
      else if (ch.length === 1) st.campaign_type = ch[0];
      else st.campaign_type = st.has_active ? 'segment_only' : 'none';

      if (st.has_active || st.clusters.length > 0) {
        if (st.has_active) totalLiveStates += 1;
        totalLiveClusters += st.clusters.length;
        totalTerritoryDelivered += st.delivered;
        totalTerritoryLeads += st.leads;
        totalTerritoryConversions += st.conversions;
        totalTerritoryRevenue += st.revenue;
      }
    });

    res.json({
      success: true,
      data: {
        summary: {
          total_live_states: totalLiveStates,
          total_live_clusters: totalLiveClusters,
          total_territory_delivered: totalTerritoryDelivered,
          total_territory_leads: totalTerritoryLeads,
          total_territory_conversions: totalTerritoryConversions,
          total_territory_revenue: Math.round(totalTerritoryRevenue),
          total_segment_leads: segmentAnalytics.summary.total_leads_uploaded,
          total_segment_registered: segmentAnalytics.summary.total_registered,
          total_segment_verified: segmentAnalytics.summary.total_verified,
          total_segment_buyers: segmentAnalytics.summary.total_buyers,
          total_segment_orders: segmentAnalytics.summary.total_orders,
          total_segment_revenue_inr: segmentAnalytics.summary.total_revenue_inr,
          total_post_campaign_conversions: segmentAnalytics.summary.post_campaign_registered + segmentAnalytics.summary.post_campaign_buyers,
          platform_totals: {
            total_epcs: platformTotalEpcs,
            registered_epcs: platformRegisteredEpcs,
            verified_epcs: platformVerifiedEpcs,
            buyer_epcs: platformBuyerEpcs,
            total_orders: platformTotalOrders,
            revenue_inr: Math.round(platformTotalRevenueInr),
            total_clusters: (geoResolver.franchiseeClusters || []).length,
            total_states: Object.values(stateCampaignData).filter((s) => s.platform_total_epcs > 0 || s.cluster_details.length > 0).length,
            total_districts: Array.from(districtPlatformMap.values()).filter((d) => d.platform_total_epcs > 0).length
          }
        },
        states: stateCampaignData,
        districts_lookup: Array.from(districtPlatformMap.values()),
        segment_analytics_summary: segmentAnalytics.summary
      }
    });
  } catch (error) {
    console.error('❌ [Marketing] getTerritoryMapAnalytics error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 2. Campaigns CRUD & Lifecycle ──────────────────────────────────────────
const getCampaigns = async (req, res) => {
  try {
    const { type, objective, status, manager, panel, archived, view } = req.query;
    const filter = {
      ...buildPanelFilter(panel)
    };
    if (archived === 'true' || archived === '1' || view === 'archived') {
      filter.is_archived = true;
    } else if (archived !== 'all') {
      filter.is_archived = { $ne: true };
    }
    if (type) {
      const cleanType = String(type).trim().toLowerCase();
      if (cleanType === 'ai_voice') {
        filter.campaign_type = { $in: ['ai_voice', 'voice', 'ai_calling'] };
      } else if (cleanType !== 'all') {
        filter.campaign_type = cleanType;
      }
    }
    if (objective) filter.campaign_objective = objective;
    if (view === 'scheduled') {
      filter.status = 'scheduled';
    } else if (status) {
      filter.status = status;
    }
    if (manager) filter.assigned_manager = manager;

    const ver = syncVersion.getSnapshot().campaigns || 0;
    const cacheKey = `${ver}:${view || ''}:${archived || ''}:${JSON.stringify(filter)}`;
    const cachedList = campaignsListCache.get(cacheKey);
    if (cachedList) {
      return res.json({ success: true, count: cachedList.length, data: cachedList });
    }

    const sortSpec = view === 'scheduled'
      ? { next_run_at: 1, start_date: 1, created_at: -1 }
      : { created_at: -1 };

    const campaigns = await MarketingCampaign.find(filter)
      .select('-recipients -email_html_content -email_html_override')
      .populate('assigned_manager', 'name email phone')
      .populate('email_sender_id', 'name sender_email email_provider status')
      .populate('whatsapp_sender_id', 'name wa_business_name wa_number status')
      .populate('email_template_id', 'name subject')
      .populate('whatsapp_template_id', 'name wa_template_name wa_status')
      .sort(sortSpec)
      .maxTimeMS(15000)
      .lean();

    let ctaGroups = [];
    let recipientRollups = [];
    let pendingArchiveMap = new Map();

    if (campaigns.length > 0) {
      const campaignIds = campaigns.map((c) => c._id);
      const extCampaignIds = campaigns.filter((c) => c.recipients_storage === 'external').map((c) => c._id);
      const embCampaignIds = campaigns.filter((c) => c.recipients_storage !== 'external').map((c) => c._id);
      const { ArchiveRequest } = require('../../models/india_solarshop_db');

      const [ctaAggRows, extAggRows, embAggRows, pendingReqs] = await Promise.all([
        UtmVisit.aggregate([
          {
            $match: {
              campaign_id: { $in: campaignIds },
              cta_label: { $nin: [null, ''] },
              is_test_click: { $ne: true },
              is_suspected_bot_prefetch: { $ne: true }
            }
          },
          {
            $group: {
              _id: { campaign_id: '$campaign_id', cta_label: '$cta_label' },
              clicks: { $sum: 1 },
              users: { $addToSet: { $ifNull: ['$recipient_id', { $ifNull: ['$recipient_email', '$ip_address'] }] } }
            }
          },
          { $sort: { clicks: -1 } }
        ])
          .option({ maxTimeMS: 4000 })
          .catch(() => []),
        extCampaignIds.length > 0 && MarketingCampaignRecipient
          ? MarketingCampaignRecipient.aggregate([
            { $match: { campaign_id: { $in: extCampaignIds } } },
            {
              $group: {
                _id: '$campaign_id',
                queued_count: { $sum: { $cond: [{ $eq: ['$status', 'queued'] }, 1, 0] } },
                read_count: {
                  $sum: {
                    $cond: [
                      { $or: [{ $in: ['$status', ['read', 'opened']] }, { $ne: [{ $ifNull: ['$read_at', null] }, null] }] },
                      1,
                      0
                    ]
                  }
                },
                sent_count: {
                  $sum: {
                    $cond: [
                      { $in: ['$status', ['sent', 'delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] },
                      1,
                      0
                    ]
                  }
                },
                delivered_count: {
                  $sum: {
                    $cond: [
                      { $or: [{ $in: ['$status', ['delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] }, { $ne: [{ $ifNull: ['$delivered_at', null] }, null] }] },
                      1,
                      0
                    ]
                  }
                },
                failed_count: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } }
              }
            }
          ])
            .option({ maxTimeMS: 8000 })
            .catch(() => [])
          : [],
        embCampaignIds.length > 0
          ? MarketingCampaign.aggregate([
            { $match: { _id: { $in: embCampaignIds } } },
            {
              $project: {
                queued_count: {
                  $size: {
                    $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $eq: ['$$r.status', 'queued'] } }
                  }
                },
                read_count: {
                  $size: {
                    $filter: {
                      input: { $ifNull: ['$recipients', []] },
                      as: 'r',
                      cond: { $or: [{ $in: ['$$r.status', ['read', 'opened']] }, { $ne: [{ $ifNull: ['$$r.read_at', null] }, null] }] }
                    }
                  }
                },
                sent_count: {
                  $size: {
                    $filter: {
                      input: { $ifNull: ['$recipients', []] },
                      as: 'r',
                      cond: { $in: ['$$r.status', ['sent', 'delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] }
                    }
                  }
                },
                delivered_count: {
                  $size: {
                    $filter: {
                      input: { $ifNull: ['$recipients', []] },
                      as: 'r',
                      cond: { $or: [{ $in: ['$$r.status', ['delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] }, { $ne: [{ $ifNull: ['$$r.delivered_at', null] }, null] }] }
                    }
                  }
                },
                failed_count: {
                  $size: {
                    $filter: { input: { $ifNull: ['$recipients', []] }, as: 'r', cond: { $eq: ['$$r.status', 'failed'] } }
                  }
                }
              }
            }
          ])
            .option({ maxTimeMS: 5000 })
            .catch(() => [])
          : [],
        ArchiveRequest
          ? ArchiveRequest.find({
              entity_type: 'marketing_campaign',
              entity_id: { $in: campaignIds },
              status: 'pending'
            })
              .select('_id entity_id requested_by_name reason created_at')
              .lean()
              .catch(() => [])
          : []
      ]);

      ctaGroups = ctaAggRows || [];
      recipientRollups = [...(extAggRows || []), ...(embAggRows || [])];
      for (const reqDoc of pendingReqs || []) {
        pendingArchiveMap.set(String(reqDoc.entity_id), {
          _id: reqDoc._id,
          requested_by_name: reqDoc.requested_by_name,
          reason: reqDoc.reason,
          created_at: reqDoc.created_at
        });
      }
    }

    const ctasByCampaign = new Map();
    const uniqueClickersByCamp = new Map();
    const totalClicksByCamp = new Map();
    for (const row of ctaGroups) {
      const cid = String(row._id.campaign_id);
      if (!ctasByCampaign.has(cid)) ctasByCampaign.set(cid, []);
      ctasByCampaign.get(cid).push({ cta_label: row._id.cta_label, clicks: row.clicks });
      if (!uniqueClickersByCamp.has(cid)) uniqueClickersByCamp.set(cid, new Set());
      for (const u of row.users || []) {
        if (u != null) uniqueClickersByCamp.get(cid).add(String(u));
      }
      totalClicksByCamp.set(cid, (totalClicksByCamp.get(cid) || 0) + Number(row.clicks || 0));
    }

    const rollupByCamp = new Map(recipientRollups.map((r) => [String(r._id), r]));

    const enriched = campaigns.map((c) => {
      const cid = String(c._id);
      const roll = rollupByCamp.get(cid);
      const s = c.stats || {};
      const liveSent = Math.max(Number(s.messages_sent || 0), Number(roll?.sent_count || 0));
      const liveDelivered = Math.max(Number(s.delivered || 0), Number(roll?.delivered_count || 0));
      const liveRead = Math.max(Number(s.opened_or_read || 0), Number(roll?.read_count || 0));
      const liveFailed = Math.max(Number(s.failed || 0), Number(roll?.failed_count || 0));
      const uniqueClickers = uniqueClickersByCamp.get(cid)?.size || 0;
      const totalCtaClicks = totalClicksByCamp.get(cid) || Number(s.link_clicks || 0);
      const ratios = computeConversionRatios({
        sent: liveSent,
        delivered: liveDelivered,
        read: liveRead,
        uniqueClickers,
        totalClicks: totalCtaClicks,
        leads: Number(s.form_submissions || 0),
        conversions: Number(s.conversions || 0)
      });

      return {
        ...c,
        stats: {
          ...s,
          messages_sent: liveSent,
          delivered: liveDelivered,
          opened_or_read: liveRead,
          failed: liveFailed
        },
        queued_count: Number(roll?.queued_count || 0),
        unique_clickers: uniqueClickers,
        conversion_ratios: ratios,
        next_run_at: c.next_run_at || (c.status === 'scheduled' ? c.start_date : null),
        pending_archive_request: pendingArchiveMap.get(cid) || null,
        can_request_archive: !c.is_archived && ARCHIVABLE_CAMPAIGN_STATUSES.includes(c.status),
        top_ctas: (ctasByCampaign.get(cid) || []).slice(0, 5)
      };
    });

    safeBoundedSet(campaignsListCache, 30, cacheKey, enriched);
    res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getCampaignById = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findById(req.params.id)
      .populate('assigned_manager', 'name email phone')
      .populate('email_sender_id', 'name sender_name sender_email email_provider status')
      .populate('whatsapp_sender_id', 'name wa_business_name wa_number status')
      .populate('email_template_id')
      .populate('whatsapp_template_id')
      .lean();

    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }
    if (campaign.recipients_storage === 'external') {
      const previewLimit = Math.min(500, Math.max(50, parseInt(req.query.recipients_limit || '200', 10) || 200));
      const extRecs = await MarketingCampaignRecipient.find({ campaign_id: campaign._id })
        .sort({ _id: 1 })
        .limit(previewLimit)
        .lean()
        .catch(() => []);
      campaign.recipients = extRecs;
    }
    res.json({ success: true, data: campaign });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const syncCampaignCouponToOfferMaster = async (data) => {
  if (!OfferMaster) return null;
  const rawCode = String(data.coupon_code || '').trim().toUpperCase();
  if (!rawCode) return null;

  const dType =
    data.discount_type === 'percent' || data.discount_type === 'percentage'
      ? 'percent'
      : data.discount_type === 'per_kit'
        ? 'per_kit'
        : 'flat';
  const dVal = Math.max(0, Number(data.discount_value || 0));
  const minQty = Math.max(1, Number(data.min_order_qty || 1));
  const singleUse = Boolean(data.single_use_per_epc);
  const endDate = data.coupon_expiry
    ? new Date(data.coupon_expiry)
    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const startDate = data.coupon_start_date ? new Date(data.coupon_start_date) : new Date();
  const applicableProducts = Array.isArray(data.selected_kits)
    ? data.selected_kits.filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    : [];
  const applicableVariants = Array.isArray(data.selected_variants)
    ? data.selected_variants.filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    : [];
  const applicableBos = Array.isArray(data.selected_bos_offers)
    ? data.selected_bos_offers.filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    : [];
  const applicableClusters = Array.isArray(data.target_cluster_ids)
    ? data.target_cluster_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    : [];
  const totalUsageLimit = data.total_usage_limit ? Number(data.total_usage_limit) : null;
  const perUserLimit = data.per_user_limit ? Number(data.per_user_limit) : (singleUse ? 1 : 1);
  const minOrderValue = Number(data.min_order_value || 0);
  const maxDiscountCap = data.max_discount_cap ? Number(data.max_discount_cap) : null;
  const customerType = data.customer_type || 'all';

  let offer = null;
  if (data.coupon_offer_id && mongoose.Types.ObjectId.isValid(String(data.coupon_offer_id))) {
    offer = await OfferMaster.findOne({ _id: data.coupon_offer_id, deleted_at: null });
  }
  if (!offer) {
    offer = await OfferMaster.findOne({ coupon_code: rawCode, deleted_at: null });
  }

  if (offer) {
    offer.single_use_per_epc = singleUse;
    offer.min_order_qty = minQty;
    offer.min_order_value = minOrderValue;
    offer.max_discount_cap = maxDiscountCap;
    offer.total_usage_limit = totalUsageLimit;
    offer.per_user_limit = perUserLimit;
    offer.customer_type = customerType;
    if (applicableClusters.length > 0) offer.applicable_clusters = applicableClusters;
    if (applicableVariants.length > 0) offer.applicable_variants = applicableVariants;
    if (applicableBos.length > 0) offer.applicable_bos_offers = applicableBos;
    if (data.coupon_start_date) offer.start_date = startDate;
    if (data.coupon_expiry) offer.end_date = endDate;
    if (dVal > 0 && !data.coupon_offer_id) {
      offer.discount_type = dType;
      offer.discount_value = dVal;
    }
    offer.is_active = true;
    offer.status = startDate > new Date() ? 'scheduled' : 'active';
    await offer.save().catch(() => { });
    syncVersion.bump('coupons');
    return offer._id;
  }

  const created = await OfferMaster.create({
    offer_name: String(data.name || `Campaign Coupon ${rawCode}`).trim(),
    offer_type: 'coupon',
    discount_type: dType,
    discount_value: dVal,
    min_order_value: minOrderValue,
    max_discount_cap: maxDiscountCap,
    start_date: startDate,
    end_date: endDate,
    applicable_scope: applicableVariants.length > 0 ? 'selected_variants' : (applicableProducts.length > 0 ? 'selected_kits' : 'all_kits'),
    products_applicable: applicableProducts,
    applicable_variants: applicableVariants,
    applicable_bos_offers: applicableBos,
    applicable_clusters: applicableClusters,
    customer_type: customerType,
    customer_category: 'all',
    coupon_code: rawCode,
    source_panel: ['lead_marketing', 'epc_marketing'].includes(String(data.panel || data.source_panel || ''))
      ? String(data.panel || data.source_panel)
      : 'epc_marketing',
    is_campaign_only: true,
    display_settings: {
      display_outside_login: false,
      display_inside_epc_login: false,
      display_as_banner: false,
      display_in_coupon_listing: false
    },
    cluster_id: applicableClusters[0] || null,
    priority: 3,
    stackable: false,
    is_active: true,
    status: startDate > new Date() ? 'scheduled' : 'active',
    max_qty: null,
    min_order_qty: minQty,
    total_usage_limit: totalUsageLimit,
    per_user_limit: perUserLimit,
    single_use_per_epc: singleUse,
    redeemed_epc_ids: []
  });
  syncVersion.bump('coupons');
  return created._id;
};

const createCampaign = async (req, res) => {
  try {
    const { launch_immediately, ...data } = req.body;
    if (req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id))) {
      data.created_by = req.user.id;
    }

    if (data.campaign_type) {
      data.campaign_type = String(data.campaign_type).toLowerCase();
    }

    // Check custom short code uniqueness if provided
    if (data.tracking_short_code) {
      const conflict = await MarketingCampaign.findOne({ tracking_short_code: data.tracking_short_code }).lean();
      if (conflict) {
        return res.status(400).json({ success: false, message: `Tracking short code "${data.tracking_short_code}" is already used by another campaign.` });
      }
    }

    // Auto-resolve EPC + Leads + isolated Segment Group audience with channel consent & industry preferences
    const audience = await audienceService.resolveAudience({
      panel: data.panel || 'epc_marketing',
      scope: data.panel || data.scope || 'epc_marketing',
      segment_id: data.segment_id || null,
      epc_groups: data.epc_groups,
      exclude_groups: data.exclude_groups,
      epc_types: data.epc_types,
      area_type: data.area_type,
      state_ids: data.state_ids,
      state_names: data.state_names,
      cluster_ids: data.cluster_ids,
      cluster_names: data.cluster_names,
      cluster_codes: data.cluster_codes,
      district_ids: data.district_ids,
      district_names: data.district_names,
      warehouse_ids: data.warehouse_ids,
      warehouse_names: data.warehouse_names,
      location_basis: data.location_basis,
      purchase_activity: data.purchase_activity,
      last_order_days_condition: data.last_order_days_condition,
      last_order_days: data.last_order_days,
      segment_ids: data.segment_ids || [],
      segment_state_filter: data.segment_state_filter || '',
      segment_district_filter: data.segment_district_filter || '',
      channel: data.campaign_type || null,
      industry_ids: data.industry_ids || [],
      kit_ids: Array.isArray(data.audience_kit_ids) ? data.audience_kit_ids : [],
      subcategory_ids: data.subcategory_ids || [],
      include_imported_leads: data.include_imported_leads !== false,
      lead_sources: Array.isArray(data.lead_sources) ? data.lead_sources : [],
      group_ids: Array.isArray(data.group_ids) ? data.group_ids : [],
      group_names: Array.isArray(data.group_names) ? data.group_names : [],
      import_batch_id: data.import_batch_id || null,
      require_consent: data.require_consent !== false,
      selected_recipient_emails: data.selected_recipient_emails || [],
      recipient_limit: data.recipient_limit || null
    });

    if (Array.isArray(data.selected_recipient_emails) && data.selected_recipient_emails.length > 0) {
      data.audience_refresh_on_send = false;
    }

    if (audience.recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
      return res.status(400).json({
        success: false,
        message: `Audience size (${audience.recipients.length.toLocaleString('en-IN')}) exceeds the max single-campaign limit of ${MAX_CAMPAIGN_RECIPIENTS.toLocaleString('en-IN')} recipients. Please apply filters or set a recipient limit.`
      });
    }

    data.total_recipients = audience.recipients.length;
    data.recipients_storage = 'external';
    data.recipients = [];
    const pendingRecipientList = audience.recipients;

    // Auto-sync any custom coupon / voucher code into OfferMaster so EPCs can redeem it at Store Checkout
    if (data.coupon_code && String(data.coupon_code).trim()) {
      data.coupon_code = String(data.coupon_code).trim().toUpperCase();
      data.has_coupon = true;
      const syncedOfferId = await syncCampaignCouponToOfferMaster(data).catch((e) => {
        console.warn('[CouponSync] Warning:', e.message);
        return null;
      });
      if (syncedOfferId) data.coupon_offer_id = syncedOfferId;
    }

    // Sanitize ObjectId array fields so string names never trigger Mongoose CastError 400
    const sanitizeObjIdArr = (arr) =>
      Array.isArray(arr) ? arr.filter((id) => id && mongoose.Types.ObjectId.isValid(String(id))) : arr;
    ['group_ids', 'state_ids', 'cluster_ids', 'district_ids', 'warehouse_ids', 'epc_types', 'industry_ids', 'subcategory_ids', 'kit_ids', 'segment_ids'].forEach((k) => {
      if (data[k] !== undefined) data[k] = sanitizeObjIdArr(data[k]);
    });

    // Ensure scheduled_at / next_run_at use explicit IST math and NEVER schedule a past timestamp to fire immediately
    if (data.status === 'scheduled') {
      let schedDate = data.scheduled_at ? new Date(data.scheduled_at) : (data.start_date ? new Date(data.start_date) : null);
      if ((!schedDate || Number.isNaN(schedDate.getTime())) && data.scheduled_date) {
        schedDate = parseIstDateTime(data.scheduled_date, data.send_time || '10:00');
      }
      const nowMs = Date.now();
      if (!schedDate || Number.isNaN(schedDate.getTime()) || schedDate.getTime() <= nowMs) {
        if (data.send_mode === 'recurring') {
          schedDate = computeNextRunAtUtc({
            repeatFrequency: data.repeat_frequency || 'daily',
            repeatDay: data.repeat_day || 'Monday',
            sendTime: data.send_time || '10:00',
            baseDate: new Date(),
            allowSameDay: false
          });
        } else if (!schedDate || Number.isNaN(schedDate.getTime())) {
          schedDate = computeNextRunAtUtc({
            repeatFrequency: 'daily',
            repeatDay: 'Monday',
            sendTime: data.send_time || '10:00',
            baseDate: new Date(),
            allowSameDay: false
          });
        } else {
          return res.status(400).json({
            success: false,
            error_code: 'SCHEDULE_IN_PAST',
            message: 'Selected scheduled date/time (IST) is already in the past. Please choose a future time or click "Run Now Instead".'
          });
        }
      }
      data.scheduled_at = schedDate;
      data.next_run_at = schedDate;
      data.start_date = schedDate;
    } else if (data.send_mode === 'recurring' && !launch_immediately) {
      const nextRun = computeNextRunAtUtc({
        repeatFrequency: data.repeat_frequency || 'daily',
        repeatDay: data.repeat_day || 'Monday',
        sendTime: data.send_time || '10:00',
        baseDate: new Date(),
        allowSameDay: true
      });
      data.next_run_at = nextRun;
    }

    const campaign = await MarketingCampaign.create(data);

    // Store up to 45,000+ recipients in externalized collection (chunked insertMany, zero 16MB limit!)
    const mappedRecDocs = mapCampaignRecipientDocs(campaign._id, pendingRecipientList, data.campaign_type || 'both', compactCustomFields);
    if (mappedRecDocs.length > 0) {
      await replaceExternalRecipients(MarketingCampaignRecipient, campaign._id, mappedRecDocs, 1000);
    }

    // Ensure tracking_full_url uses campaign code + UTM parameters without re-saving all recipients
    if (!campaign.tracking_full_url) {
      const trackingFullUrl = campaignService.buildUtmDestinationUrl(campaign);
      if (trackingFullUrl) {
        await MarketingCampaign.updateOne(
          { _id: campaign._id },
          { $set: { tracking_full_url: trackingFullUrl } }
        );
      }
    }

    let launchResult = null;
    if (launch_immediately === true) {
      launchResult = await campaignService.launchCampaign(campaign._id, { req, skipInitialAudienceRefresh: true });
    }
    flushMarketingCampaignCaches();

    const fresh = await MarketingCampaign.findById(campaign._id).select('-recipients').lean();
    const pMeta = getPanelMeta(fresh.panel);
    sendAdminNotification({
      title: `${pMeta.label} Created: ${fresh.campaign_name}`,
      message: `${req.user?.name || 'Admin'} created "${fresh.campaign_name}" (${fresh.campaign_code || ''}) for ${fresh.total_recipients || 0} recipients [${fresh.status}].`,
      category: 'marketing',
      priority: 'normal',
      action_url: pMeta.campaignsUrl,
      metadata: {
        panel: pMeta.panelKey,
        event: 'campaign_created',
        campaign_id: String(fresh._id),
        campaign_code: fresh.campaign_code,
        status: fresh.status
      }
    }).catch(() => { });

    res.status(201).json({
      success: true,
      data: fresh,
      launchResult,
      audienceSummary: {
        total_eligible: audience.total_eligible,
        total_excluded: audience.total_excluded,
        consent_breakdown: audience.consent_breakdown
      }
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const updateCampaign = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }

    const previousStatus = String(campaign.status || 'draft').toLowerCase();
    const wasRunning = previousStatus === 'running';
    const wasPausedOrRunning = wasRunning || previousStatus === 'paused';

    const { launch_immediately, resume_after_save, refresh_audience, edit_note, ...updateFields } = req.body || {};
    if (updateFields.campaign_type) {
      updateFields.campaign_type = String(updateFields.campaign_type).toLowerCase();
    }

    // Track meaningful changed fields for audit trail
    const TRACKED_EDIT_FIELDS = [
      'campaign_name', 'campaign_type', 'campaign_objective', 'purpose',
      'email_sender_id', 'whatsapp_sender_id', 'sender_email',
      'email_template_id', 'whatsapp_template_id',
      'email_subject', 'email_subject_override', 'email_html_content', 'email_html_override',
      'whatsapp_body_override', 'dynamic_data_config',
      'destination_url', 'cta_buttons', 'coupon_code',
      'send_mode', 'repeat_frequency', 'repeat_day', 'send_time', 'scheduled_at', 'start_date',
      'state_names', 'cluster_names', 'group_names', 'budget', 'target_leads', 'target_conversions',
      'automation_steps', 'followup_rules', 'goal_event', 'owner_name'
    ];
    const changedFields = [];
    for (const key of TRACKED_EDIT_FIELDS) {
      if (updateFields[key] === undefined) continue;
      const beforeStr = JSON.stringify(campaign[key] ?? null);
      const afterStr = JSON.stringify(updateFields[key] ?? null);
      if (beforeStr !== afterStr) changedFields.push(key);
    }

    // If currently running, safely pause queue jobs first so in-flight recipients never get mixed/duplicate state
    if (wasRunning) {
      emailQueueService.clearCampaignJobs(campaign._id);
      if (typeof campaignService.invalidateCampaignMetaCache === 'function') {
        campaignService.invalidateCampaignMetaCache(campaign._id);
      }
      campaign.status = 'paused';
      campaign.paused_at = new Date();
    }

    // Never allow client edit payload to overwrite protected status directly on a running/paused campaign
    const requestedStatus = updateFields.status;
    delete updateFields.status;
    delete updateFields.recipients;
    delete updateFields.recipients_storage;
    delete updateFields.run_history;
    delete updateFields.edit_history;
    Object.assign(campaign, updateFields);

    if (!wasPausedOrRunning && requestedStatus && ['draft', 'scheduled'].includes(String(requestedStatus).toLowerCase())) {
      campaign.status = String(requestedStatus).toLowerCase();
    } else if (wasPausedOrRunning && String(requestedStatus || '').toLowerCase() === 'scheduled' && !resume_after_save && !launch_immediately) {
      campaign.status = 'scheduled';
    } else if (wasPausedOrRunning) {
      campaign.status = 'paused';
    }

    // Check if any recipients were already dispatched so we NEVER wipe delivery progress during mid-run edits
    const hasDispatchedRecipients = campaign.recipients_storage === 'external'
      ? (await MarketingCampaignRecipient.countDocuments({
        campaign_id: campaign._id,
        status: { $in: ['sent', 'delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted'] }
      }).catch(() => 0)) > 0
      : (Number(campaign.stats?.messages_sent || 0) > 0);

    // Recompute audience ONLY for unstarted draft/scheduled campaigns (never wipe live running/paused progress!)
    if (!wasPausedOrRunning && !hasDispatchedRecipients && ['draft', 'scheduled'].includes(campaign.status) && refresh_audience !== false) {
      const audience = await audienceService.resolveAudience({
        segment_id: campaign.segment_id || null,
        epc_groups: campaign.epc_groups,
        exclude_groups: campaign.exclude_groups,
        epc_types: campaign.epc_types,
        area_type: campaign.area_type,
        state_ids: campaign.state_ids,
        state_names: campaign.state_names,
        cluster_ids: campaign.cluster_ids,
        cluster_names: campaign.cluster_names,
        cluster_codes: campaign.cluster_codes,
        district_ids: campaign.district_ids,
        district_names: campaign.district_names,
        warehouse_ids: campaign.warehouse_ids,
        warehouse_names: campaign.warehouse_names,
        location_basis: campaign.location_basis,
        purchase_activity: campaign.purchase_activity,
        last_order_days_condition: campaign.last_order_days_condition,
        last_order_days: campaign.last_order_days,
        segment_ids: campaign.segment_ids || [],
        segment_state_filter: campaign.segment_state_filter || '',
        segment_district_filter: campaign.segment_district_filter || '',
        channel: campaign.campaign_type,
        industry_ids: campaign.industry_ids || [],
        kit_ids: Array.isArray(campaign.audience_kit_ids) ? campaign.audience_kit_ids : [],
        subcategory_ids: campaign.subcategory_ids || [],
        include_imported_leads: campaign.include_imported_leads !== false,
        lead_sources: Array.isArray(campaign.lead_sources) ? campaign.lead_sources : [],
        group_ids: Array.isArray(campaign.group_ids) ? campaign.group_ids : [],
        group_names: Array.isArray(campaign.group_names) ? campaign.group_names : [],
        import_batch_id: campaign.import_batch_id || null,
        require_consent: campaign.require_consent !== false,
        selected_recipient_emails: campaign.selected_recipient_emails || []
      });

      if (audience.recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
        return res.status(400).json({
          success: false,
          message: `Audience size (${audience.recipients.length.toLocaleString('en-IN')}) exceeds the max single-campaign limit of ${MAX_CAMPAIGN_RECIPIENTS.toLocaleString('en-IN')} recipients.`
        });
      }
      const mappedRecDocs = mapCampaignRecipientDocs(campaign._id, audience.recipients, campaign.campaign_type || 'both', compactCustomFields);
      await replaceExternalRecipients(MarketingCampaignRecipient, campaign._id, mappedRecDocs, 1000);
      campaign.total_recipients = mappedRecDocs.length;
      campaign.recipients_storage = 'external';
      campaign.recipients = [];
    }

    if (campaign.status === 'scheduled' && (updateFields.start_date || updateFields.scheduled_at || updateFields.send_time || updateFields.repeat_frequency)) {
      let parsed = updateFields.scheduled_at
        ? new Date(updateFields.scheduled_at)
        : updateFields.start_date
          ? new Date(updateFields.start_date)
          : computeNextRunAtUtc({
              repeatFrequency: campaign.repeat_frequency || 'daily',
              repeatDay: campaign.repeat_day || 'Monday',
              sendTime: campaign.send_time || '10:00',
              baseDate: new Date(),
              allowSameDay: true
            });
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        if (campaign.send_mode === 'recurring') {
          parsed = computeNextRunAtUtc({
            repeatFrequency: campaign.repeat_frequency || 'daily',
            repeatDay: campaign.repeat_day || 'Monday',
            sendTime: campaign.send_time || '10:00',
            baseDate: new Date(),
            allowSameDay: false
          });
        } else {
          return res.status(400).json({
            success: false,
            error_code: 'SCHEDULE_IN_PAST',
            message: 'Selected scheduled date/time (IST) is already in the past. Please choose a future time.'
          });
        }
      }
      if (parsed && !Number.isNaN(parsed.getTime())) {
        campaign.scheduled_at = parsed;
        campaign.next_run_at = parsed;
        campaign.start_date = parsed;
      }
    }

    const shouldResume = Boolean(resume_after_save === true || launch_immediately === true);
    campaign.edit_history = Array.isArray(campaign.edit_history) ? campaign.edit_history : [];
    campaign.edit_history.push({
      edited_at: new Date(),
      edited_by_id: req.user?.id ? String(req.user.id) : null,
      edited_by_name: req.user?.name || req.user?.email || 'Admin',
      previous_status: previousStatus,
      new_status: shouldResume ? 'running' : campaign.status,
      auto_paused: wasRunning,
      resumed_after_edit: shouldResume && wasPausedOrRunning,
      changed_fields: changedFields.slice(0, 30),
      note: String(edit_note || (wasRunning ? 'Auto-paused for live edit' : (wasPausedOrRunning ? 'Edited while paused (already-sent recipients preserved)' : 'Campaign updated'))).slice(0, 240)
    });

    await campaign.save();
    if (typeof campaignService.invalidateCampaignMetaCache === 'function') {
      campaignService.invalidateCampaignMetaCache(campaign._id);
    }

    let launchResult = null;
    if (shouldResume) {
      launchResult = await campaignService.launchCampaign(campaign._id, {
        req,
        skipInitialAudienceRefresh: wasPausedOrRunning || hasDispatchedRecipients
      });
    }
    flushMarketingCampaignCaches();

    const fresh = await MarketingCampaign.findById(campaign._id).select('-recipients').lean();
    res.json({
      success: true,
      data: fresh,
      launchResult,
      auto_paused: wasRunning,
      preserved_sent_recipients: wasPausedOrRunning || hasDispatchedRecipients,
      message: shouldResume
        ? (wasPausedOrRunning ? 'Campaign updated & resumed safely (already-sent recipients skipped).' : 'Campaign updated and launched.')
        : (wasRunning ? 'Running campaign paused & updated safely. Click Resume when ready.' : 'Campaign updated safely.')
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const deleteCampaign = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }
    if (campaign.status === 'running') {
      return res.status(400).json({ success: false, message: 'Cannot delete a running campaign. Pause or cancel it first.' });
    }

    emailQueueService.clearCampaignJobs(campaign._id);
    await MarketingCampaignRecipient.deleteMany({ campaign_id: campaign._id }).catch(() => {});
    await MarketingCampaign.deleteOne({ _id: campaign._id });
    flushMarketingCampaignCaches();
    const pMeta = getPanelMeta(campaign.panel);
    sendAdminNotification({
      title: `${pMeta.label} Deleted: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} deleted "${campaign.campaign_name}" (${campaign.campaign_code || ''}).`,
      category: 'marketing',
      priority: 'normal',
      action_url: pMeta.campaignsUrl,
      metadata: { panel: pMeta.panelKey, event: 'campaign_deleted', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, message: 'Campaign deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const verifyWhatsAppWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.META_WEBHOOK_VERIFY_TOKEN || 'solarkits_wa_verify_token';

  if (mode === 'subscribe' && token === expectedToken) {
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ success: false, message: 'Webhook verification failed' });
};

const handleWhatsAppWebhook = async (req, res) => {
  const sig = req.headers['x-hub-signature-256'];
  if (process.env.META_APP_SECRET) {
    if (!sig) {
      if (process.env.NODE_ENV === 'production') {
        return res.status(401).json({ success: false, message: 'Missing Meta webhook signature' });
      }
    } else {
      const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody : JSON.stringify(req.body || {});
      if (!whatsappService.verifyMetaWebhookSignature(raw, sig)) {
        return res.status(401).json({ success: false, message: 'Invalid Meta webhook signature' });
      }
    }
  }
  // Acknowledge Meta immediately to prevent retries
  res.status(200).send('EVENT_RECEIVED');
  try {
    console.log('📩 [WA_WEBHOOK_RAW]', JSON.stringify(req.body || {}));
    await whatsappService.processWhatsAppWebhookPayload(req.body || {});
  } catch (err) {
    console.error('❌ [WA_WEBHOOK_ERROR]', err.message);
  }
};

const triggerLaunchCampaign = async (req, res) => {
  try {
    const result = await campaignService.launchCampaign(req.params.id, { req });
    res.json(result);
  } catch (error) {
    res.status(error.statusCode || 400).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const pauseCampaign = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['running', 'scheduled'] } },
      { $set: { status: 'paused', paused_at: new Date() } },
      { new: true }
    ).select('-recipients');
    if (!campaign) {
      return res.status(400).json({ success: false, message: 'Only running or scheduled campaigns can be paused.' });
    }
    emailQueueService.clearCampaignJobs(campaign._id);
    flushMarketingCampaignCaches();
    const pMeta = getPanelMeta(campaign.panel);
    sendAdminNotification({
      title: `${pMeta.label} Paused: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} paused "${campaign.campaign_name}" (${campaign.campaign_code || ''}).`,
      category: 'marketing',
      priority: 'normal',
      action_url: pMeta.campaignsUrl,
      metadata: { panel: pMeta.panelKey, event: 'campaign_paused', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, message: 'Campaign paused', data: campaign });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const cancelCampaign = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['draft', 'scheduled', 'running', 'paused'] } },
      { $set: { status: 'cancelled', cancelled_at: new Date(), end_date: new Date(), next_run_at: null } },
      { new: true }
    ).select('-recipients');
    if (!campaign) {
      return res.status(400).json({ success: false, message: 'Campaign cannot be cancelled (already completed or cancelled).' });
    }
    emailQueueService.clearCampaignJobs(campaign._id);
    flushMarketingCampaignCaches();
    const pMeta = getPanelMeta(campaign.panel);
    sendAdminNotification({
      title: `${pMeta.label} Stopped/Cancelled: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} stopped/cancelled "${campaign.campaign_name}" (${campaign.campaign_code || ''}).`,
      category: 'marketing',
      priority: 'high',
      action_url: pMeta.campaignsUrl,
      metadata: { panel: pMeta.panelKey, event: 'campaign_cancelled', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, message: 'Campaign stopped/cancelled', data: campaign });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const draftCampaign = async (req, res) => {
  try {
    const existing = await MarketingCampaign.findById(req.params.id).select('_id campaign_name campaign_code status panel').lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }
    emailQueueService.clearCampaignJobs(existing._id);
    const campaign = await MarketingCampaign.findByIdAndUpdate(
      existing._id,
      { $set: { status: 'draft', paused_at: null, cancelled_at: null } },
      { new: true }
    ).select('-recipients');
    flushMarketingCampaignCaches();
    const pMeta = getPanelMeta(campaign.panel);
    sendAdminNotification({
      title: `${pMeta.label} Moved to Draft: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} moved "${campaign.campaign_name}" (${campaign.campaign_code || ''}) to Draft.`,
      category: 'marketing',
      priority: 'normal',
      action_url: pMeta.campaignsUrl,
      metadata: { panel: pMeta.panelKey, event: 'campaign_drafted', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, message: 'Campaign saved as Draft', data: campaign });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * Submit a campaign archive request requiring Admin approval in Admin Login.
 * POST /api/marketing/campaigns/:id/request-archive
 */
const requestArchiveCampaign = async (req, res) => {
  try {
    const campaignId = req.params.id;
    const { reason } = req.body || {};
    const campaign = await MarketingCampaign.findById(campaignId).select('_id campaign_name campaign_code panel status is_archived').lean();
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }
    if (campaign.is_archived) {
      return res.status(400).json({ success: false, message: 'Campaign is already archived.' });
    }
    if (!ARCHIVABLE_CAMPAIGN_STATUSES.includes(String(campaign.status || '').toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: 'Running or scheduled campaigns cannot be archived. Pause or stop the campaign first.'
      });
    }

    const { createArchiveRequestForEntity } = require('../../controller/archive.management.handler');
    const pMeta = getPanelMeta(campaign.panel);
    const result = await createArchiveRequestForEntity({
      entityType: 'marketing_campaign',
      id: campaign._id,
      requestedById: req.user?.id || null,
      requestedByRole: pMeta.panelKey === 'lead_marketing' ? 'lead_marketing' : 'epc_marketing',
      requestedByName: req.user?.name || req.user?.email || pMeta.shortLabel,
      reason: reason ? String(reason).trim() : `Archive requested for ${campaign.campaign_code || campaign.campaign_name}`
    });

    flushMarketingCampaignCaches();
    if (!result.alreadyPending) {
      sendAdminNotification({
        title: `Archive Approval Needed: ${campaign.campaign_name}`,
        message: `${req.user?.name || pMeta.shortLabel} requested to archive "${campaign.campaign_name}" (${campaign.campaign_code || ''}) [${pMeta.shortLabel}]. Approve or reject in Admin Login → Archived Users → Archive Requests.`,
        category: 'marketing',
        priority: 'high',
        action_url: '/admin-panel/manage-users/archived',
        metadata: {
          panel: pMeta.panelKey,
          event: 'campaign_archive_requested',
          campaign_id: String(campaign._id),
          request_id: String(result.request?._id || '')
        }
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      already_pending: result.alreadyPending,
      data: result.request,
      message: result.alreadyPending
        ? 'An archive request for this campaign is already pending Admin approval.'
        : 'Archive request submitted for Admin approval in Admin Login.'
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to submit campaign archive request'
    });
  }
};

const rerunCampaign = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findById(req.params.id).select('_id campaign_name recipients_storage');
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }
    emailQueueService.clearCampaignJobs(campaign._id);

    if (campaign.recipients_storage === 'external') {
      await MarketingCampaignRecipient.updateMany(
        { campaign_id: campaign._id },
        {
          $set: {
            status: 'queued',
            sent_at: null,
            delivered_at: null,
            read_at: null,
            wa_message_id: null,
            email_message_id: null,
            error_code: null,
            error_message: null
          }
        }
      );
      await MarketingCampaign.findByIdAndUpdate(campaign._id, {
        $set: {
          status: 'draft',
          paused_at: null,
          cancelled_at: null,
          end_date: null,
          next_run_at: null,
          last_error: null,
          'stats.messages_sent': 0,
          'stats.delivered': 0,
          'stats.opened_or_read': 0,
          'stats.failed': 0
        }
      });
    } else {
      const embCamp = await MarketingCampaign.findById(campaign._id);
      const updatedRecipients = (embCamp?.recipients || []).map((r) => ({
        ...r.toObject(),
        status: 'queued',
        sent_at: null,
        delivered_at: null,
        error_code: null,
        error_message: null
      }));
      await MarketingCampaign.findByIdAndUpdate(campaign._id, {
        $set: {
          status: 'draft',
          paused_at: null,
          cancelled_at: null,
          end_date: null,
          next_run_at: null,
          last_error: null,
          recipients: updatedRecipients,
          'stats.messages_sent': 0,
          'stats.delivered': 0,
          'stats.opened_or_read': 0,
          'stats.failed': 0
        }
      });
    }
    flushMarketingCampaignCaches();
    const result = await campaignService.launchCampaign(campaign._id, { req, isRerun: true });
    res.json({ ...result, message: `Campaign "${campaign.campaign_name}" rerun started.` });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const testCampaignSend = async (req, res) => {
  try {
    const {
      channel = 'email',
      email_sender_id,
      sender_email,
      whatsapp_sender_id,
      email_template_id,
      whatsapp_template_id,
      test_email,
      test_phone,
      subject,
      html_content,
      whatsapp_body,
      variables = {}
    } = req.body;

    const results = {};

    if ((channel === 'email' || channel === 'both') && test_email) {
      let tmpl = null;
      if (email_template_id && mongoose.Types.ObjectId.isValid(email_template_id)) {
        tmpl = await MarketingTemplate.findById(email_template_id).lean();
      }
      const backendBase = campaignService.resolveBackendBaseUrl(req);
      const unsubUrl = `${backendBase}/api/marketing/unsubscribe?email=${encodeURIComponent(test_email)}`;
      const testVars = {
        ...variables,
        unsubscribe_url: unsubUrl
      };
      const rawHtml = html_content || tmpl?.html_content || '<p>Test campaign preview email from SolarKits Marketing.</p>';
      const trackedTestHtml = campaignService.prepareEmailHtmlWithTracking(rawHtml, {
        variables: testVars,
        backendBase,
        isTest: true
      });
      results.email = await emailService.sendEmail({
        senderId: email_sender_id || null,
        fromEmailOverride: sender_email || null,
        purpose: 'marketing',
        to: test_email,
        subject: subject || tmpl?.subject || 'SolarKits Campaign Preview Test',
        htmlContent: trackedTestHtml,
        variables: testVars,
        unsubscribeUrl: unsubUrl,
        allowInactiveSender: true,
        sourceType: 'campaign_test',
        templateId: tmpl?._id || null
      });
    }

    if ((channel === 'whatsapp' || channel === 'both') && test_phone) {
      let waTmpl = null;
      if (whatsapp_template_id && mongoose.Types.ObjectId.isValid(whatsapp_template_id)) {
        waTmpl = await MarketingTemplate.findById(whatsapp_template_id).lean();
      }
      if (waTmpl?.wa_template_name) {
        const waTrackVars = campaignService.buildWaTrackingVars({
          waTemplate: waTmpl,
          backendBase: campaignService.resolveBackendBaseUrl(req),
          fullDestinationUrl: 'https://store.solarkits.in',
          isTest: true
        });
        results.whatsapp = await whatsappService.sendTemplateMessage({
          senderId: whatsapp_sender_id || null,
          to: test_phone,
          templateName: waTmpl.wa_template_name,
          language: waTmpl.language || 'en_US',
          components: whatsappService.buildWhatsAppComponents(waTmpl, {
            name: 'Test Solar Partner',
            company: 'Test EPC Enterprises',
            company_name: 'Test EPC Enterprises',
            kit_name: '5kW Commercial Solar Kit',
            price: '₹1,85,000',
            campaign_price: '₹1,85,000',
            coupon_code: 'SOLAR2026',
            state: 'Gujarat',
            tracking_url: 'https://solarkits.in',
            ...(variables || {}),
            ...waTrackVars
          }),
          bypassGuardrails: true,
          allowInactiveSender: true,
          sourceType: 'campaign_test',
          templateId: waTmpl._id
        });
      } else {
        results.whatsapp = await whatsappService.sendTextMessage({
          senderId: whatsapp_sender_id || null,
          to: test_phone,
          text: emailService.interpolate(whatsapp_body || waTmpl?.body_text || 'SolarKits Campaign WhatsApp Preview Test', variables),
          allowInactiveSender: true,
          sourceType: 'campaign_test'
        });
      }
    }

    if (!results.email && !results.whatsapp) {
      return res.status(400).json({ success: false, message: 'Provide test_email or test_phone for the selected channel.' });
    }

    const emailOk = !results.email || (results.email.success && !results.email.simulated);
    const waOk = !results.whatsapp || (results.whatsapp.success && !results.whatsapp.simulated);
    res.status(emailOk && waOk ? 200 : 400).json({
      success: emailOk && waOk,
      message:
        emailOk && waOk
          ? 'Test campaign dispatch completed successfully.'
          : results.email?.error || results.whatsapp?.error || 'Test send did not complete via live provider.',
      results
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getCampaignLogs = async (req, res) => {
  try {
    const [campaign, logs, allVisits] = await Promise.all([
      MarketingCampaign.findById(req.params.id)
        .select('campaign_name campaign_code panel campaign_type campaign_objective coupon_code status send_mode repeat_frequency send_time scheduled_at next_run_at is_archived recipients_storage stats delivery_summary last_error total_recipients recipients run_count last_run_at run_history edit_history owner_name owner_email sender_email state_names cluster_names start_date end_date created_at')
        .lean(),
      MarketingDeliveryLog.find({ campaign_id: req.params.id })
        .sort({ dispatched_at: -1 })
        .limit(300)
        .lean(),
      UtmVisit.find({
        campaign_id: req.params.id,
        is_test_click: { $ne: true },
        is_suspected_bot_prefetch: { $ne: true }
      })
        .sort({ created_at: -1 })
        .limit(2000)
        .lean()
        .catch(() => [])
    ]);

    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }

    const ctaVisits = allVisits.filter((v) => v.cta_label && String(v.cta_label).trim() !== '');
    const ctaAgg = aggregateCtaVisits([campaign], ctaVisits);
    const campBreakdown = ctaAgg.campaignBreakdownMap.get(String(campaign._id))?.ctaBreakdown || [];

    // Load bounded recipient window (500) for externalized 45k campaigns so logs never blow RAM
    const isExtCamp = campaign.recipients_storage === 'external';
    const recipients = isExtCamp
      ? await MarketingCampaignRecipient.find({ campaign_id: campaign._id })
        .sort({ click_count: -1, last_clicked_at: -1, sent_at: -1, _id: 1 })
        .limit(500)
        .lean()
        .catch(() => [])
      : (Array.isArray(campaign.recipients) ? campaign.recipients : []);
    const objective = String(campaign.campaign_objective || '').toLowerCase();
    const epcIds = Array.from(new Set(recipients.map((r) => r.epc_id).filter((id) => id && mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)))));
    const phones10 = Array.from(new Set(recipients.map((r) => String(r.phone || '').replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10)));
    const emailsLower = Array.from(new Set(recipients.map((r) => String(r.email || '').trim().toLowerCase()).filter(Boolean)));
    const convertedOrderIds = Array.from(new Set(allVisits.map((v) => v.order_id || v.converted_order_id).filter((id) => id && mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)))));
    const sinceDate = campaign.start_date || campaign.created_at || new Date(Date.now() - 90 * 86400000);

    const orderOr = [];
    if (convertedOrderIds.length > 0) orderOr.push({ _id: { $in: convertedOrderIds } });
    if (epcIds.length > 0) orderOr.push({ epc_id: { $in: epcIds }, created_at: { $gte: sinceDate } });
    if (phones10.length > 0) orderOr.push({ 'delivery_address.contact_phone': { $in: phones10 }, created_at: { $gte: sinceDate } });

    const epcAccountOr = [];
    if (epcIds.length > 0) epcAccountOr.push({ _id: { $in: epcIds } });
    if (phones10.length > 0) epcAccountOr.push({ whatsapp: { $in: phones10 } });
    if (emailsLower.length > 0) epcAccountOr.push({ email: { $in: emailsLower } });

    const [matchedOrders, cartActivities, quoteRequests, matchedEpcAccounts] = await Promise.all([
      orderOr.length > 0 && objective !== 'epc_onboarding'
        ? EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] }, $or: orderOr })
          .select('_id order_number epc_id delivery_address.contact_phone applied_coupon_code grand_total_paise order_status created_at')
          .sort({ created_at: -1 })
          .lean()
          .catch(() => [])
        : [],
      epcIds.length > 0 && EpcCartActivityLog && objective !== 'epc_onboarding'
        ? EpcCartActivityLog.find({ epc_id: { $in: epcIds }, created_at: { $gte: sinceDate } })
          .select('_id epc_id action_type kit_id created_at')
          .sort({ created_at: -1 })
          .limit(500)
          .lean()
          .catch(() => [])
        : [],
      epcIds.length > 0 && EpcQuote && objective !== 'epc_onboarding'
        ? EpcQuote.find({ epc_id: { $in: epcIds }, created_at: { $gte: sinceDate } })
          .select('_id epc_id quote_number status created_at')
          .sort({ created_at: -1 })
          .limit(300)
          .lean()
          .catch(() => [])
        : [],
      objective === 'epc_onboarding' && epcAccountOr.length > 0
        ? EpcAccount.find({ deleted_at: null, created_at: { $gte: sinceDate }, $or: epcAccountOr })
          .select('_id email whatsapp status gstin is_gstin_active gst_verification_status created_at')
          .lean()
          .catch(() => [])
        : []
    ]);

    const ordersByEpcId = new Map();
    const ordersByPhone = new Map();
    const ordersById = new Map();
    for (const o of matchedOrders) {
      ordersById.set(String(o._id), o);
      if (o.epc_id) {
        const k = String(o.epc_id);
        if (!ordersByEpcId.has(k)) ordersByEpcId.set(k, []);
        ordersByEpcId.get(k).push(o);
      }
      const p10 = String(o.delivery_address?.contact_phone || '').replace(/\D/g, '').slice(-10);
      if (p10) {
        if (!ordersByPhone.has(p10)) ordersByPhone.set(p10, []);
        ordersByPhone.get(p10).push(o);
      }
    }

    const epcByEmail = new Map();
    const epcByPhone = new Map();
    const epcById = new Map();
    for (const acc of matchedEpcAccounts) {
      epcById.set(String(acc._id), acc);
      if (acc.email) epcByEmail.set(String(acc.email).trim().toLowerCase(), acc);
      const p10 = String(acc.whatsapp || '').replace(/\D/g, '').slice(-10);
      if (p10) epcByPhone.set(p10, acc);
    }

    const cartByEpcId = new Map();
    for (const c of cartActivities) {
      const k = String(c.epc_id);
      if (!cartByEpcId.has(k)) cartByEpcId.set(k, []);
      cartByEpcId.get(k).push(c);
    }

    const quotesByEpcId = new Map();
    for (const q of quoteRequests) {
      const k = String(q.epc_id);
      if (!quotesByEpcId.has(k)) quotesByEpcId.set(k, []);
      quotesByEpcId.get(k).push(q);
    }

    const visitsByRecipKey = new Map();
    for (const v of allVisits) {
      const keys = [];
      if (v.recipient_id) keys.push(`id:${String(v.recipient_id)}`);
      if (v.recipient_email) keys.push(`em:${String(v.recipient_email).toLowerCase().trim()}`);
      const vp10 = String(v.recipient_phone || '').replace(/\D/g, '').slice(-10);
      if (vp10) keys.push(`ph:${vp10}`);
      for (const k of keys) {
        if (!visitsByRecipKey.has(k)) visitsByRecipKey.set(k, []);
        visitsByRecipKey.get(k).push(v);
      }
    }

    const userClicksMap = new Map();
    const userJourneys = [];
    const seenJourneyKeys = new Set();

    const buildJourneyEntry = (r) => {
      const rid = r._id ? String(r._id) : null;
      const eid = r.epc_id ? String(r.epc_id) : null;
      const em = String(r.email || '').toLowerCase().trim();
      const p10 = String(r.phone || '').replace(/\D/g, '').slice(-10);

      const recipVisits = [
        ...(rid ? visitsByRecipKey.get(`id:${rid}`) || [] : []),
        ...(em ? visitsByRecipKey.get(`em:${em}`) || [] : []),
        ...(p10 ? visitsByRecipKey.get(`ph:${p10}`) || [] : [])
      ];
      const uniqueVisitsMap = new Map();
      recipVisits.forEach((v) => uniqueVisitsMap.set(String(v._id), v));
      const visitsList = Array.from(uniqueVisitsMap.values());

      // CTA clicks summary
      const summaryByLabel = new Map();
      for (const clk of r.cta_clicks || []) {
        const lbl = clk.cta_label || 'Action Button';
        if (!summaryByLabel.has(lbl)) {
          summaryByLabel.set(lbl, {
            cta_label: lbl,
            cta_slot: clk.cta_slot || '',
            target_url: clk.target_url || '',
            is_pdf: isPdfDestination(clk.target_url),
            count: 0,
            last_clicked_at: clk.clicked_at
          });
        }
        const entry = summaryByLabel.get(lbl);
        entry.count += 1;
        if (new Date(clk.clicked_at) > new Date(entry.last_clicked_at)) {
          entry.last_clicked_at = clk.clicked_at;
        }
      }
      for (const v of visitsList) {
        if (!v.cta_label) continue;
        if ((r.cta_clicks || []).length > 0) continue; // avoid double counting when inline subdoc already has them
        const lbl = v.cta_label;
        if (!summaryByLabel.has(lbl)) {
          summaryByLabel.set(lbl, {
            cta_label: lbl,
            cta_slot: v.cta_slot || '',
            target_url: v.target_url || v.landing_url || '',
            is_pdf: isPdfDestination(v.target_url || v.landing_url),
            count: 0,
            last_clicked_at: v.created_at
          });
        }
        const entry = summaryByLabel.get(lbl);
        entry.count += 1;
      }
      const clickedCtasSummary = Array.from(summaryByLabel.values()).sort((a, b) => b.count - a.count);
      const ctaClickCount = Number(r.click_count || 0) || clickedCtasSummary.reduce((acc, c) => acc + c.count, 0);

      // Orders
      const recipOrdersMap = new Map();
      if (eid && ordersByEpcId.has(eid)) ordersByEpcId.get(eid).forEach((o) => recipOrdersMap.set(String(o._id), o));
      if (p10 && ordersByPhone.has(p10)) ordersByPhone.get(p10).forEach((o) => recipOrdersMap.set(String(o._id), o));
      visitsList.forEach((v) => {
        if (v.converted_order_id && ordersById.has(String(v.converted_order_id))) {
          const o = ordersById.get(String(v.converted_order_id));
          recipOrdersMap.set(String(o._id), o);
        }
      });
      const ordersList = Array.from(recipOrdersMap.values()).map((o) => ({
        order_id: o._id,
        order_number: o.order_number || String(o._id).slice(-6).toUpperCase(),
        amount_inr: Math.round(Number(o.grand_total_paise || 0) / 100),
        order_status: o.order_status,
        created_at: o.created_at
      }));
      const totalRevenueInr = ordersList.reduce((acc, o) => acc + o.amount_inr, 0);
      const matchedAcc = objective === 'epc_onboarding'
        ? ((eid && epcById.get(eid)) || (em && epcByEmail.get(em)) || (p10 && epcByPhone.get(p10)) || null)
        : null;
      const signedUpEpc = Boolean(matchedAcc) || (objective === 'epc_onboarding' && r.status === 'converted');
      const verifiedEpc = Boolean(
        matchedAcc &&
        matchedAcc.status === 'approved' &&
        String(matchedAcc.gstin || '').trim().length >= 10 &&
        matchedAcc.is_gstin_active === true &&
        String(matchedAcc.gst_verification_status || '').toLowerCase() === 'verified_admin'
      );
      const purchased = objective === 'epc_onboarding'
        ? signedUpEpc
        : (ordersList.length > 0 || r.status === 'converted');

      const cartList = eid ? cartByEpcId.get(eid) || [] : [];
      const quoteList = eid ? quotesByEpcId.get(eid) || [] : [];
      const hasFormSubmit = r.status === 'submitted_form' || visitsList.some((v) => v.lead_id || v.form_submitted);

      const actionsTaken = [];
      if (r.delivered_at || ['delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted'].includes(r.status)) {
        actionsTaken.push('Message Delivered');
      } else if (r.status === 'sent') {
        actionsTaken.push('Message Sent');
      }
      if (r.read_at || ['read', 'opened'].includes(r.status)) actionsTaken.push('Opened / Read');
      if (ctaClickCount > 0) actionsTaken.push(`Clicked CTA (${ctaClickCount}×)`);
      if (visitsList.length > 0 || r.visited_at) actionsTaken.push(`Visited Website (${Math.max(1, visitsList.length)}×)`);
      if (cartList.length > 0) actionsTaken.push(`Cart Activity (${cartList.length})`);
      if (quoteList.length > 0) actionsTaken.push(`Requested Quote (${quoteList.length})`);
      if (hasFormSubmit) actionsTaken.push('Submitted Form');
      if (purchased) actionsTaken.push(`Purchased (${ordersList.length} Order${ordersList.length > 1 ? 's' : ''})`);

      let journeyStage = 'Queued';
      if (purchased) journeyStage = 'Purchased';
      else if (cartList.length > 0 || quoteList.length > 0 || hasFormSubmit) journeyStage = 'Cart / Quote';
      else if (visitsList.length > 0 || r.visited_at) journeyStage = 'Visited Site';
      else if (ctaClickCount > 0) journeyStage = 'Clicked CTA';
      else if (r.read_at || ['read', 'opened'].includes(r.status)) journeyStage = 'Opened / Read';
      else if (['sent', 'delivered'].includes(r.status) || r.delivered_at) journeyStage = 'Delivered';
      else if (r.status === 'failed') journeyStage = 'Failed';

      const pagesVisited = Array.from(
        new Set(visitsList.map((v) => v.landing_url || v.target_url).filter(Boolean))
      ).slice(0, 5);

      return {
        recipient_id: r._id || null,
        epc_id: r.epc_id || null,
        lead_id: r.lead_id || null,
        name: r.name || 'Solar Partner',
        email: r.email || '',
        phone: r.phone || '',
        source_type: r.source_type || 'epc_account',
        delivery_status: r.status || 'queued',
        error_code: r.error_code || null,
        error_message: r.error_message || null,
        wa_message_id: r.wa_message_id || null,
        sent_at: r.sent_at || null,
        delivered_at: r.delivered_at || null,
        read_at: r.read_at || null,
        cta_click_count: ctaClickCount,
        clicked_ctas_summary: clickedCtasSummary,
        last_clicked_at: r.last_clicked_at || r.clicked_at || visitsList[0]?.created_at || null,
        visit_count: visitsList.length,
        pages_visited: pagesVisited,
        cart_count: cartList.length,
        quote_count: quoteList.length,
        actions_taken: actionsTaken,
        purchased,
        orders: ordersList,
        total_revenue_inr: totalRevenueInr,
        journey_stage: journeyStage
      };
    };

    for (const r of recipients) {
      const entry = buildJourneyEntry(r);
      const dedupKey = String(r._id || r.email || r.phone);
      seenJourneyKeys.add(dedupKey);
      userJourneys.push(entry);

      if (entry.cta_click_count > 0) {
        userClicksMap.set(String(r._id), {
          recipient_id: r._id,
          name: entry.name,
          email: entry.email,
          phone: entry.phone,
          status: r.status,
          click_count: entry.cta_click_count,
          first_clicked_at: r.clicked_at,
          last_clicked_at: entry.last_clicked_at,
          cta_clicks: [...(r.cta_clicks || [])].sort((a, b) => new Date(b.clicked_at) - new Date(a.clicked_at)),
          clicked_ctas_summary: entry.clicked_ctas_summary
        });
      }
    }

    // Merge any UtmVisit clicks without an inline recipient subdoc record
    for (const v of ctaVisits) {
      const ridKey = v.recipient_id ? String(v.recipient_id) : (v.recipient_email || String(v._id));
      if (!seenJourneyKeys.has(ridKey) && !seenJourneyKeys.has(String(v.recipient_email || '').toLowerCase())) {
        seenJourneyKeys.add(ridKey);
        const pseudoRecip = {
          _id: v.recipient_id || v._id,
          name: v.recipient_name || 'External / Tracked Visitor',
          email: v.recipient_email || '',
          phone: v.recipient_phone || '',
          status: v.converted_order_id ? 'converted' : 'clicked',
          clicked_at: v.created_at,
          last_clicked_at: v.created_at,
          click_count: 1,
          cta_clicks: [{
            cta_label: v.cta_label,
            cta_slot: v.cta_slot || '',
            target_url: v.target_url || v.landing_url || '',
            device_type: v.device_type || 'desktop',
            clicked_at: v.created_at
          }]
        };
        userJourneys.push(buildJourneyEntry(pseudoRecip));
      }

      if (userClicksMap.has(ridKey)) continue;
      const visitedAt = v.created_at || v.first_touch_at || new Date();
      userClicksMap.set(ridKey, {
        recipient_id: v.recipient_id || null,
        name: v.recipient_name || 'External / Tracked Visitor',
        email: v.recipient_email || '',
        phone: v.recipient_phone || '',
        status: 'clicked',
        click_count: 1,
        first_clicked_at: visitedAt,
        last_clicked_at: visitedAt,
        cta_clicks: [{
          cta_label: v.cta_label,
          cta_slot: v.cta_slot || '',
          target_url: v.target_url || v.landing_url || '',
          device_type: v.device_type || 'desktop',
          clicked_at: visitedAt
        }],
        clicked_ctas_summary: [{
          cta_label: v.cta_label,
          cta_slot: v.cta_slot || '',
          target_url: v.target_url || v.landing_url || '',
          is_pdf: isPdfDestination(v.target_url || v.landing_url),
          count: 1,
          last_clicked_at: visitedAt
        }]
      });
    }

    // Sort userJourneys: Purchased first, then Cart/Quote, Visited, Clicked, Delivered, Failed
    const stageRank = { Purchased: 6, 'Cart / Quote': 5, 'Visited Site': 4, 'Clicked CTA': 3, 'Opened / Read': 2, Delivered: 1, Queued: 0, Failed: -1 };
    userJourneys.sort((a, b) => (stageRank[b.journey_stage] || 0) - (stageRank[a.journey_stage] || 0) || b.cta_click_count - a.cta_click_count);

    const userClicks = Array.from(userClicksMap.values()).sort(
      (a, b) => new Date(b.last_clicked_at || 0) - new Date(a.last_clicked_at || 0)
    );

    const extStatsAgg = isExtCamp
      ? await recomputeCampaignStatsViaAgg(MarketingCampaign, campaign._id, MarketingCampaignRecipient, true).catch(() => null)
      : null;

    const liveJourneySent = userJourneys.filter((u) => !['queued', 'failed', 'unsubscribed', 'skipped_unsubscribed'].includes(u.delivery_status)).length;
    const liveJourneyDelivered = userJourneys.filter((u) => Boolean(u.delivered_at) || ['delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted'].includes(u.delivery_status)).length;
    const liveJourneyRead = userJourneys.filter((u) => Boolean(u.read_at) || ['read', 'opened'].includes(u.delivery_status)).length;

    // Unified stats: ALWAYS reconcile live recipient state with persisted campaign.stats (fixes recurring reset showing SENT=6 / READ=0 / CTR=100%)
    const sentCount = Math.max(Number(extStatsAgg?.messages_sent || 0), liveJourneySent, Number(campaign.stats?.messages_sent || 0));
    const deliveredCount = Math.max(Number(extStatsAgg?.delivered || 0), liveJourneyDelivered, Number(campaign.stats?.delivered || 0));
    const readCount = Math.max(Number(extStatsAgg?.opened_or_read || 0), liveJourneyRead, Number(campaign.stats?.opened_or_read || 0));
    const clickedUsersCount = Math.max(userClicks.length, userJourneys.filter((u) => u.cta_click_count > 0).length);
    const totalCtaClicksCount = Math.max(ctaVisits.length, Number(campaign.stats?.link_clicks || 0));
    const failedCount = Math.max(Number(extStatsAgg?.failed || 0), userJourneys.filter((u) => u.delivery_status === 'failed').length, Number(campaign.stats?.failed || 0));
    const queuedCount = isExtCamp
      ? Number(extStatsAgg?.queued || 0)
      : userJourneys.filter((u) => u.delivery_status === 'queued').length;
    const buyersCount = userJourneys.filter((u) => u.purchased).length;
    const leadsCount = userJourneys.filter((u) => u.actions_taken?.includes('Submitted Form')).length;

    const conversionRatios = computeConversionRatios({
      sent: sentCount,
      delivered: deliveredCount,
      read: readCount,
      uniqueClickers: clickedUsersCount,
      totalClicks: totalCtaClicksCount,
      leads: leadsCount,
      conversions: buyersCount
    });

    const journeySummary = {
      total_recipients: isExtCamp ? Math.max(Number(campaign.total_recipients || 0), userJourneys.length) : userJourneys.length,
      sent: sentCount,
      failed: failedCount,
      queued: queuedCount,
      delivered: deliveredCount,
      read: readCount,
      queued: isExtCamp ? Number(extStatsAgg?.queued || 0) : userJourneys.filter((u) => u.delivery_status === 'queued').length,
      preview_capped: isExtCamp && Number(campaign.total_recipients || 0) > recipients.length,
      clicked_users: clickedUsersCount,
      total_cta_clicks: totalCtaClicksCount,
      conversion_ratios: conversionRatios,
      visited_users: userJourneys.filter((u) => u.visit_count > 0 || ['Visited Site', 'Cart / Quote', 'Purchased'].includes(u.journey_stage)).length,
      buyers_count: buyersCount,
      non_buyers_count: userJourneys.filter((u) => !u.purchased).length,
      total_revenue_inr: userJourneys.reduce((acc, u) => acc + u.total_revenue_inr, 0),
      epc_signups_count: objective === 'epc_onboarding' ? buyersCount : 0,
      verified_epcs_count: objective === 'epc_onboarding'
        ? matchedEpcAccounts.filter((acc) =>
            acc.status === 'approved' &&
            String(acc.gstin || '').trim().length >= 10 &&
            acc.is_gstin_active === true &&
            String(acc.gst_verification_status || '').toLowerCase() === 'verified_admin'
          ).length
        : 0,
      coupon_redemptions_count: objective === 'seasonal_coupon' && campaign.coupon_code
        ? matchedOrders.filter((o) => String(o.applied_coupon_code || '').toUpperCase() === String(campaign.coupon_code).toUpperCase()).length
        : buyersCount,
      leads_submitted_count: leadsCount
    };

    res.json({
      success: true,
      data: {
        campaign: {
          _id: campaign._id,
          panel: campaign.panel || 'epc_marketing',
          campaign_name: campaign.campaign_name,
          campaign_code: campaign.campaign_code,
          campaign_type: campaign.campaign_type,
          campaign_objective: campaign.campaign_objective,
          status: campaign.status,
          stats: campaign.stats,
          conversion_ratios: conversionRatios,
          delivery_summary: campaign.delivery_summary,
          last_error: campaign.last_error,
          total_recipients: campaign.total_recipients,
          run_count: Number(campaign.run_count || (campaign.stats?.messages_sent > 0 ? 1 : 0)),
          last_run_at: campaign.last_run_at || campaign.start_date || campaign.created_at,
          run_history: campaign.run_history || [],
          edit_history: campaign.edit_history || [],
          owner_name: campaign.owner_name || '',
          owner_email: campaign.owner_email || '',
          sender_email: campaign.sender_email || '',
          state_names: campaign.state_names || [],
          cluster_names: campaign.cluster_names || [],
          start_date: campaign.start_date,
          end_date: campaign.end_date,
          created_at: campaign.created_at
        },
        recipients: recipients.slice(0, 200),
        deliveryLogs: logs,
        userJourneys: userJourneys.slice(0, 500),
        journeySummary,
        ctaAnalytics: {
          total_clicks: ctaVisits.length || campaign.stats?.link_clicks || 0,
          unique_clickers: userClicks.length,
          by_cta: campBreakdown,
          user_clicks: userClicks,
          recent_events: ctaAgg.recentClicks
        }
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getDeliveryLogs = async (req, res) => {
  try {
    const { campaign_id, sender_id, channel, status, limit = 100 } = req.query;
    const filter = {};
    if (campaign_id && mongoose.Types.ObjectId.isValid(campaign_id)) filter.campaign_id = campaign_id;
    if (sender_id && mongoose.Types.ObjectId.isValid(sender_id)) filter.sender_id = sender_id;
    if (channel) filter.channel = channel;
    if (status) filter.status = status;

    const logs = await MarketingDeliveryLog.find(filter)
      .populate('campaign_id', 'campaign_name campaign_code')
      .populate('sender_id', 'name sender_email wa_number')
      .sort({ dispatched_at: -1 })
      .limit(Math.min(500, parseInt(limit, 10) || 100))
      .lean();

    res.json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 3. Live Audience Preview ───────────────────────────────────────────────
const previewAudience = async (req, res) => {
  try {
    const body = req.body || {};
    const normalized = normalizePreviewKeyValue(body) || {};
    const cacheKey = `aud_prev:${JSON.stringify(normalized)}`;
    const forceRefresh = req.query?.refresh === 'true';

    if (!forceRefresh) {
      const cached = audiencePreviewCache.get(cacheKey);
      if (cached) return res.json(cached);
    }

    if (audiencePreviewInFlight.has(cacheKey)) {
      const payload = await audiencePreviewInFlight.get(cacheKey);
      return res.json(payload);
    }

    const promise = audienceService.resolveAudience({ ...body, previewOnly: true })
      .then((result) => {
        const payload = { success: true, data: result };
        safeBoundedSet(audiencePreviewCache, 100, cacheKey, payload);
        return payload;
      })
      .finally(() => {
        audiencePreviewInFlight.delete(cacheKey);
      });

    audiencePreviewInFlight.set(cacheKey, promise);
    const payload = await promise;
    res.json(payload);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 4. Senders (Email & WhatsApp Accounts — Encrypted & Masked) ────────────
const prepareSenderPayload = (rawBody, isUpdate = false) => {
  const data = { ...rawBody };
  for (const field of SENDER_SECRET_FIELDS) {
    if (!(field in data)) continue;
    const val = data[field];
    if (isUpdate && isMaskedSecret(val)) {
      delete data[field];
      continue;
    }
    if (val === '' || val === null || val === undefined) {
      delete data[field];
      continue;
    }
    data[field] = encryptSecret(val);
  }
  return data;
};

const getSenders = async (req, res) => {
  try {
    const { type } = req.query;
    const filter = {};
    if (type) filter.type = type;
    const senders = await MarketingSender.find(filter).sort({ is_default: -1, created_at: -1 }).lean();
    const resendEnvReady = Boolean(String(process.env.RESEND_API_KEY || '').trim());
    res.json({
      success: true,
      data: senders.map(sanitizeSenderForClient),
      meta: {
        resend_env_configured: resendEnvReady,
        resend_from_email: process.env.RESEND_FROM_EMAIL || null
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createSender = async (req, res) => {
  try {
    const data = prepareSenderPayload(req.body, false);
    const resendEnvReady = Boolean(String(process.env.RESEND_API_KEY || '').trim());
    if (data.type === 'email' && (data.email_provider === 'resend' || data.provider === 'resend')) {
      data.status = (resendEnvReady || data.resend_api_key) ? 'active' : 'verification_pending';
    }
    if (req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id))) {
      data.created_by = req.user.id;
    }
    if (data.is_default) {
      await MarketingSender.updateMany({ type: data.type }, { $set: { is_default: false } });
    }
    const sender = await MarketingSender.create(data);
    res.status(201).json({ success: true, data: sanitizeSenderForClient(sender) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const updateSender = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await MarketingSender.findById(id).lean();
    if (!existing) return res.status(404).json({ success: false, message: 'Sender not found' });

    const data = prepareSenderPayload(req.body, true);
    const effectiveType = data.type || existing.type;
    const effectiveProvider = data.email_provider || data.provider || existing.email_provider || existing.provider;
    const resendEnvReady = Boolean(String(process.env.RESEND_API_KEY || '').trim());
    if (effectiveType === 'email' && effectiveProvider === 'resend') {
      const hasResendKey = resendEnvReady || Boolean(data.resend_api_key) || Boolean(existing.resend_api_key);
      data.status = hasResendKey ? 'active' : 'verification_pending';
    }
    if (data.is_default && effectiveType) {
      await MarketingSender.updateMany({ type: effectiveType, _id: { $ne: id } }, { $set: { is_default: false } });
    }
    const sender = await MarketingSender.findByIdAndUpdate(id, { $set: data }, { new: true });
    if (!sender) return res.status(404).json({ success: false, message: 'Sender not found' });
    res.json({ success: true, data: sanitizeSenderForClient(sender) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deleteSender = async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await MarketingSender.findByIdAndDelete(id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Sender not found' });
    res.json({ success: true, message: 'Sender deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const testSender = async (req, res) => {
  try {
    const { sender_id, test_target, verify_only = false } = req.body;
    const sender = await MarketingSender.findById(sender_id);
    if (!sender) return res.status(404).json({ success: false, message: 'Sender not found' });

    let result;
    if (sender.type === 'email') {
      if (verify_only) {
        result = await emailService.verifyEmailSenderConnection(sender.toObject());
      } else {
        result = await emailService.sendEmail({
          senderId: sender._id,
          to: test_target || sender.sender_email,
          subject: 'SolarKits Marketing - Test Verification Email',
          htmlContent: `<div style="font-family:Arial,sans-serif;padding:20px;"><h2>SolarKits Verification Test</h2><p>This is a live verification email from <strong>${sender.name}</strong> (${sender.email_provider?.toUpperCase()}).</p><p>Timestamp: ${new Date().toISOString()}</p></div>`,
          allowInactiveSender: true,
          sourceType: 'sender_test'
        });
      }
      sender.last_tested_at = new Date();
      sender.status = (result.success && !result.simulated) ? 'active' : 'verification_pending';
      sender.last_error = (result.success && !result.simulated) ? null : (result.error || (result.simulated ? 'Only simulated; live credentials missing' : 'Verification failed'));
      await sender.save();
    } else {
      const targetPhone = test_target ? String(test_target).trim() : '';
      if (!verify_only && targetPhone) {
        result = await whatsappService.sendTextMessage({
          senderId: sender._id,
          to: targetPhone,
          text: 'SolarKits Marketing - Live test message from connected WhatsApp Business API.',
          allowInactiveSender: true,
          sourceType: 'sender_test'
        });
      } else {
        result = await whatsappService.verifyWhatsAppConnection({ senderId: sender._id, allowInactive: true });
      }
      sender.last_tested_at = new Date();
      sender.status = (result.success && !result.simulated) ? 'connected' : 'disconnected';
      sender.last_error = (result.success && !result.simulated) ? null : (result.error || 'Meta Cloud API connection failed');
      await sender.save();
    }

    return res.json({
      ...result,
      sender: sanitizeSenderForClient(sender)
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 5. Templates CRUD & Live Test ──────────────────────────────────────────
const purposeLightCache = new Map();

const getPurposeConfigs = async (req, res) => {
  try {
    const activeOnly = req.query.active_only === 'true';
    const panel = String(req.query.panel || '').trim();
    const segment = String(req.query.segment || '').trim();
    const isLight = req.query.light === 'true';
    const lightKey = `${activeOnly}:${panel}:${segment}`;
    if (isLight) {
      const cached = purposeLightCache.get(lightKey);
      if (cached && Date.now() - cached.fetchedAt < 60000) {
        return res.json(cached.payload);
      }
    }
    const [purposes, subHeadings, platformProfile, platformConfig, step3SourceCounts] = await Promise.all([
      purposeConfigService.getPurposeConfigs({ activeOnly, panel, segment }),
      purposeConfigService.getSubHeadingCatalog(),
      purposeConfigService.getPlatformMarketingProfile(),
      purposeConfigService.getPlatformConfig(),
      isLight ? Promise.resolve({}) : purposeConfigService.getStep3DataSourceCounts()
    ]);
    const payload = {
      success: true,
      data: purposes,
      subHeadings,
      platformProfile,
      platformLinks: platformConfig?.platform_links || [],
      platformConfig,
      step3SourceCounts
    };
    if (isLight) {
      purposeLightCache.set(lightKey, { payload, fetchedAt: Date.now() });
    }
    res.json(payload);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const upsertPurposeConfig = async (req, res) => {
  try {
    const payload = {
      ...req.body,
      purpose_id: req.params.purposeId || req.body.purpose_id
    };
    const doc = await purposeConfigService.upsertPurposeConfig(payload);
    marketingResourcesCache.flushAll();
    purposeLightCache.clear();
    res.json({ success: true, data: doc, message: 'Purpose configuration saved successfully.' });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deletePurposeConfig = async (req, res) => {
  try {
    const panel = String(req.query.panel || '').trim();
    const result = await purposeConfigService.deletePurposeConfig(req.params.purposeId, { panel });
    marketingResourcesCache.flushAll();
    purposeLightCache.clear();
    const msg = result?.removedPanelOnly
      ? `Removed "${result.doc?.label}" from ${panel === 'epc_marketing' ? 'EPC Marketing' : 'Lead Marketing'} panel (kept in other panel).`
      : `Purpose "${result?.doc?.label || result?.label}" deleted permanently.`;
    res.json({ success: true, data: result?.doc || result, removedPanelOnly: Boolean(result?.removedPanelOnly), message: msg });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const getPlatformConfig = async (_req, res) => {
  try {
    const [config, profile, sourceCounts] = await Promise.all([
      purposeConfigService.getPlatformConfig(),
      purposeConfigService.getPlatformMarketingProfile(),
      purposeConfigService.getStep3DataSourceCounts()
    ]);
    res.json({ success: true, data: config, platformProfile: profile, step3SourceCounts: sourceCounts });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updatePlatformConfig = async (req, res) => {
  try {
    const updated = await purposeConfigService.upsertPlatformConfig(req.body || {}, req.user?.id || null);
    marketingResourcesCache.flushAll();
    const profile = await purposeConfigService.getPlatformMarketingProfile();
    res.json({ success: true, data: updated, platformProfile: profile, message: 'Platform settings & links updated cleanly.' });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const getAutomations = async (req, res) => {
  try {
    const isLeadPanel = String(req.query?.panel || '').trim() === 'lead_marketing';
    const [config, sentLogsCount, formSubmissionsCount] = await Promise.all([
      purposeConfigService.getPlatformConfig(),
      MarketingDeliveryLog.countDocuments({}).catch(() => 0),
      WebsiteEpcLead.countDocuments({ deleted_at: null }).catch(() => 0)
    ]);
    const rules = isLeadPanel
      ? (Array.isArray(config?.lead_automation_rules) && config.lead_automation_rules.length > 0
          ? config.lead_automation_rules
          : (config?.automation_rules || []))
      : (config?.automation_rules || []);
    res.json({
      success: true,
      panel: isLeadPanel ? 'lead_marketing' : 'epc_marketing',
      data: rules,
      telemetry: { total_dispatches: sentLogsCount, website_form_leads: formSubmissionsCount }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateAutomations = async (req, res) => {
  try {
    const isLeadPanel = String(req.body?.panel || req.query?.panel || '').trim() === 'lead_marketing';
    const rules = Array.isArray(req.body?.rules) ? req.body.rules : [];
    const payload = isLeadPanel ? { lead_automation_rules: rules } : { automation_rules: rules };
    const updated = await purposeConfigService.upsertPlatformConfig(payload, req.user?.id || null);
    res.json({
      success: true,
      panel: isLeadPanel ? 'lead_marketing' : 'epc_marketing',
      data: isLeadPanel ? (updated.lead_automation_rules || []) : (updated.automation_rules || []),
      message: isLeadPanel
        ? 'Lead Marketing automation rules saved to MongoDB.'
        : 'Automation rules saved to MongoDB.'
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const getNotificationsConfig = async (_req, res) => {
  try {
    const config = await purposeConfigService.getPlatformConfig();
    res.json({ success: true, data: config?.notification_configs || [] });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateNotificationsConfig = async (req, res) => {
  try {
    const alerts = Array.isArray(req.body?.alerts) ? req.body.alerts : [];
    const updated = await purposeConfigService.upsertPlatformConfig({ notification_configs: alerts }, req.user?.id || null);
    res.json({ success: true, data: updated.notification_configs || [], message: 'Notification settings saved to MongoDB.' });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const testNotificationPing = async (req, res) => {
  try {
    await sendAdminNotification({
      title: 'Marketing Alert Test Ping',
      message: `Live alert test triggered by ${req.user?.name || 'Admin'} from Campaign Notifications.`,
      category: 'marketing',
      priority: 'normal',
      action_url: '/marketing-panel/notifications'
    });
    res.json({ success: true, message: 'Live Admin Bell notification dispatched.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getActivityLogs = async (_req, res) => {
  try {
    const [campaigns, templates, senders, formMappings] = await Promise.all([
      MarketingCampaign.find({})
        .populate('created_by', 'name role')
        .sort({ updated_at: -1 })
        .limit(40)
        .select('campaign_name campaign_code campaign_type campaign_objective status total_recipients delivery_summary updated_at created_at created_by')
        .lean(),
      MarketingTemplate.find({})
        .populate('created_by', 'name role')
        .sort({ updated_at: -1 })
        .limit(25)
        .select('name channel purpose updated_at created_at created_by')
        .lean(),
      MarketingSender.find({})
        .sort({ updated_at: -1 })
        .limit(20)
        .select('name channel sender_email wa_number status updated_at created_at')
        .lean(),
      WebsiteFormMapping.find({})
        .sort({ updated_at: -1 })
        .limit(15)
        .select('form_name form_code sla_hours updated_at')
        .lean()
    ]);

    const items = [];
    for (const c of campaigns) {
      const actor = c.created_by?.name || 'Campaign Admin';
      items.push({
        _id: `cmp_${c._id}`,
        timestamp: c.updated_at || c.created_at,
        user: { name: actor, role: c.created_by?.role || 'Admin', initials: actor.slice(0, 2).toUpperCase() },
        action: `Campaign ${String(c.status || 'updated').toUpperCase()}`,
        target: `${c.campaign_name} (${c.campaign_code || ''})`,
        category: 'LAUNCH',
        status: c.status === 'cancelled' || c.status === 'failed' ? 'Warning' : 'Success',
        details: `Channel: ${c.campaign_type} | Purpose: ${c.campaign_objective} | Audience: ${c.total_recipients || 0} | Sent E:${c.delivery_summary?.email_sent || 0} / WA:${c.delivery_summary?.wa_sent || 0}`
      });
    }
    for (const t of templates) {
      const actor = t.created_by?.name || 'Marketing User';
      items.push({
        _id: `tpl_${t._id}`,
        timestamp: t.updated_at || t.created_at,
        user: { name: actor, role: t.created_by?.role || 'Staff', initials: actor.slice(0, 2).toUpperCase() },
        action: 'Template Saved / Updated',
        target: `${t.name} (${t.channel})`,
        category: 'TEMPLATE',
        status: 'Success',
        details: `Purpose: ${t.purpose || 'general'}`
      });
    }
    for (const s of senders) {
      items.push({
        _id: `snd_${s._id}`,
        timestamp: s.updated_at || s.created_at,
        user: { name: 'System Admin', role: 'Admin', initials: 'SA' },
        action: 'Sender Updated',
        target: `${s.name || s.sender_email || s.wa_number}`,
        category: 'SENDER',
        status: s.status === 'active' || s.status === 'connected' ? 'Success' : 'Warning',
        details: `Channel: ${s.channel} | Status: ${s.status || 'pending'}`
      });
    }
    for (const f of formMappings) {
      items.push({
        _id: `frm_${f._id}`,
        timestamp: f.updated_at || new Date(),
        user: { name: 'System Admin', role: 'Admin', initials: 'SA' },
        action: 'Form Mapping Updated',
        target: `${f.form_name} (${f.form_code || ''})`,
        category: 'FORM',
        status: 'Success',
        details: `SLA Hours: ${f.sla_hours || 4}`
      });
    }

    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    res.json({ success: true, data: items.slice(0, 80) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const fetchMarketingTemplatesList = async ({ channel, wa_status, is_active, purpose, sub_heading, summary } = {}) => {
  if (!channel || channel === 'whatsapp') {
    await ensureUnlinkedWaTemplatesDrafted();
  }
  const filter = {};
  if (channel) filter.channel = channel;
  if (wa_status) filter.wa_status = wa_status;
  if (is_active !== undefined) filter.is_active = is_active === 'true';
  if (purpose) filter.purpose = purpose;
  if (sub_heading) filter.sub_heading = sub_heading;

  const query = MarketingTemplate.find(filter).sort({ created_at: -1 });
  if (summary === 'true' || summary === true) {
    query.select('-html_content');
  }
  const rawTemplates = await query.lean();
  return rawTemplates.map((t) =>
    t.channel === 'whatsapp' && t.wa_status === 'APPROVED' && !t.meta_template_id
      ? { ...t, wa_status: 'DRAFT' }
      : t
  );
};

const getTemplateById = async (req, res) => {
  try {
    const template = await MarketingTemplate.findById(req.params.id).lean();
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }
    const normalized =
      template.channel === 'whatsapp' && template.wa_status === 'APPROVED' && !template.meta_template_id
        ? { ...template, wa_status: 'DRAFT' }
        : template;
    return res.json({ success: true, data: normalized, template: normalized });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

const getTemplates = async (req, res) => {
  try {
    const { channel, wa_status, is_active, purpose, sub_heading, summary, refresh } = req.query;
    const cacheKey = `templates:${JSON.stringify({ channel, wa_status, is_active, purpose, sub_heading, summary })}`;
    const refreshFresh = () => {
      if (templatesRefreshInFlight.has(cacheKey)) return templatesRefreshInFlight.get(cacheKey);
      const p = fetchMarketingTemplatesList({ channel, wa_status, is_active, purpose, sub_heading, summary })
        .then((templates) => {
          safeBoundedSet(marketingTemplatesCache, 30, cacheKey, { templates, fetchedAt: Date.now() });
          return templates;
        })
        .finally(() => templatesRefreshInFlight.delete(cacheKey));
      templatesRefreshInFlight.set(cacheKey, p);
      return p;
    };

    if (refresh !== 'true') {
      const cached = marketingTemplatesCache.get(cacheKey);
      if (cached) {
        if (Date.now() - cached.fetchedAt > READ_SWR_TTL_MS) {
          refreshFresh().catch((err) => console.warn('[MarketingController] SWR templates refresh failed:', err?.message || err));
        }
        return res.json({ success: true, data: cached.templates });
      }
    }

    const templates = await refreshFresh();
    res.json({ success: true, data: templates });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const warmMarketingCaches = async () => {
  const resKey = 'mkt_res::::false:false';
  const tplKey = `templates:${JSON.stringify({})}`;
  await Promise.all([
    fetchMarketingResourcesPayload({ state_id: undefined, cluster_id: undefined, warehouse_id: undefined, skipKitsFlag: false, skipDistrictsFlag: false })
      .then((payload) => safeBoundedSet(marketingResourcesCache, 30, resKey, { payload, fetchedAt: Date.now() }))
      .catch((err) => console.warn('[MarketingWarmup] resources failed:', err?.message || err)),
    fetchMarketingTemplatesList({})
      .then((templates) => safeBoundedSet(marketingTemplatesCache, 30, tplKey, { templates, fetchedAt: Date.now() }))
      .catch((err) => console.warn('[MarketingWarmup] templates failed:', err?.message || err)),
    // Pre-warm audience snapshot in background so first visitor never waits 60s+ on a cold cache
    new Promise((resolve) => {
      const noopRes = { json: () => resolve(), status: () => ({ json: () => resolve() }) };
      Promise.resolve(getAudienceList({ query: {} }, noopRes))
        .catch((err) => console.warn('[MarketingWarmup] audienceList failed:', err?.message || err))
        .finally(resolve);
    })
  ]);
};

const validateWhatsAppTemplatePayload = async (payload = {}, excludeId = null) => {
  if (payload.channel !== 'whatsapp') return null;

  const metaName = String(payload.wa_template_name || '').trim();
  if (!metaName || !/^[a-z0-9_]+$/.test(metaName)) {
    return 'Meta Template Name sirf lowercase letters, numbers aur underscore (_) me hona chahiye (snake_case).';
  }

  const bodyText = String(payload.body_text || '');
  if (!bodyText.trim()) {
    return 'WhatsApp template body text zaroori hai.';
  }
  if (bodyText.length > 1024) {
    return `Meta WhatsApp body limit 1024 characters hai (abhi ${bodyText.length} chars hain).`;
  }

  // Check malformed / half-written variables like {name}, {{name}, {name}}, {{}}
  const strippedValid = bodyText.replace(/\{\{[a-zA-Z0-9_]+\}\}/g, '');
  if (strippedValid.includes('{') || strippedValid.includes('}')) {
    return 'Message me variable format galat/adhoora hai — sirf {{variable_name}} ya {{1}} format use karein.';
  }

  for (const btn of Array.isArray(payload.buttons) ? payload.buttons : []) {
    if (btn.type === 'URL') {
      const u = String(btn.url || '').trim();
      const isVarUrl = /^\{\{(tracking_url|checkout_link)\}\}$/i.test(u);
      if (!isVarUrl && !/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(u)) {
        return `Button "${btn.text || 'URL'}" ka URL valid https:// se start hona chahiye.`;
      }
    }
    if (btn.type === 'PHONE_NUMBER') {
      const p = String(btn.phone_number || '').replace(/[\s-]/g, '');
      if (!/^\+[1-9]\d{9,14}$/.test(p)) {
        return `Button "${btn.text || 'Call'}" me country code ke sath phone number daalein (e.g. +917777939842).`;
      }
    }
  }

  const lang = String(payload.language || 'en_US').trim();
  const dupFilter = {
    channel: 'whatsapp',
    wa_template_name: metaName,
    language: lang,
    ...(excludeId ? { _id: { $ne: excludeId } } : {})
  };
  const existing = await MarketingTemplate.findOne(dupFilter).select('_id wa_status').lean();
  if (existing) {
    return `Template name "${metaName}" (${lang}) pehle se save hai (${existing.wa_status || 'DRAFT'}). Naya unique snake_case naam use karein.`;
  }
  return null;
};

const createTemplate = async (req, res) => {
  try {
    const payload = { ...req.body };
    const waValidationErr = await validateWhatsAppTemplatePayload(payload, null);
    if (waValidationErr) {
      return res.status(400).json({ success: false, message: waValidationErr });
    }
    if (payload.channel === 'whatsapp' && !payload.meta_template_id) {
      payload.wa_status = 'DRAFT';
    }
    if (req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id))) {
      payload.created_by = req.user.id;
    }
    const template = await MarketingTemplate.create(payload);
    marketingTemplatesCache.flushAll();
    res.status(201).json({ success: true, data: template });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const updateTemplate = async (req, res) => {
  try {
    const updatePayload = { ...req.body };
    const waValidationErr = await validateWhatsAppTemplatePayload(updatePayload, req.params.id);
    if (waValidationErr) {
      return res.status(400).json({ success: false, message: waValidationErr });
    }
    if (updatePayload.channel === 'whatsapp' && !updatePayload.meta_template_id && updatePayload.wa_status === 'APPROVED') {
      updatePayload.wa_status = 'DRAFT';
    }
    if (updatePayload.channel === 'whatsapp') {
      updatePayload.last_error = null;
      updatePayload.last_error_source = null;
    }
    const template = await MarketingTemplate.findByIdAndUpdate(
      req.params.id,
      { $set: updatePayload },
      { new: true, runValidators: true }
    );
    if (!template) return res.status(404).json({ success: false, message: 'Template not found' });
    marketingTemplatesCache.flushAll();
    res.json({ success: true, data: template });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deleteTemplate = async (req, res) => {
  try {
    const template = await MarketingTemplate.findByIdAndDelete(req.params.id);
    if (!template) return res.status(404).json({ success: false, message: 'Template not found' });
    marketingTemplatesCache.flushAll();
    res.json({ success: true, message: 'Template deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const patchTemplateStatus = async (req, res) => {
  try {
    const { wa_status, is_active } = req.body;
    const existing = await MarketingTemplate.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Template not found' });
    if (existing.channel === 'whatsapp' && wa_status === 'APPROVED' && !existing.meta_template_id) {
      return res.status(400).json({
        success: false,
        message: 'WhatsApp templates can only be marked APPROVED after Meta approval & sync.'
      });
    }
    const updateSet = {};
    if (wa_status) updateSet.wa_status = wa_status;
    if (is_active !== undefined) updateSet.is_active = Boolean(is_active);
    const template = await MarketingTemplate.findByIdAndUpdate(
      req.params.id,
      { $set: updateSet },
      { new: true, runValidators: true }
    );
    marketingTemplatesCache.flushAll();
    res.json({ success: true, data: template });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const testTemplate = async (req, res) => {
  try {
    const { test_target, sender_id, variables = {} } = req.body;
    const template = await MarketingTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false, message: 'Template not found' });
    if (!test_target) return res.status(400).json({ success: false, message: 'Test recipient email or phone is required.' });

    const sampleVars = {
      name: 'Test Solar Partner',
      first_name: 'Aarav',
      company: 'Test EPC Enterprises',
      company_name: 'Test EPC Enterprises',
      kit_name: '5kW Commercial Solar Kit',
      product_name: '3 kW On-Grid DCR Solar PV Kit',
      price: 'Rs 1,85,000',
      campaign_price: 'Rs 1,85,000',
      discount_value: 'Rs 5,000 OFF',
      coupon_code: 'SOLAR2026',
      warehouse_name: 'Bhiwandi Super Depot',
      tracking_url: 'https://store.solarkits.in',
      checkout_link: 'https://store.solarkits.in/preconfigured-combo-kit',
      expiry_date: '31st Dec 2026',
      unsubscribe_url: `${campaignService.resolveBackendBaseUrl(req)}/api/marketing/unsubscribe?email=${encodeURIComponent(test_target)}`,
      ...variables
    };

    let result;
    if (template.channel === 'email') {
      result = await emailService.sendEmail({
        senderId: sender_id || null,
        to: test_target,
        subject: template.subject || template.name,
        htmlContent: template.html_content || `<p>${template.body_text || template.name}</p>`,
        variables: sampleVars,
        unsubscribeUrl: sampleVars.unsubscribe_url,
        allowInactiveSender: true,
        sourceType: 'template_test',
        templateId: template._id
      });
    } else {
      if (template.wa_template_name && template.wa_status === 'APPROVED') {
        const waTrackVars = campaignService.buildWaTrackingVars({
          waTemplate: template,
          backendBase: campaignService.resolveBackendBaseUrl(req),
          fullDestinationUrl: 'https://store.solarkits.in',
          isTest: true
        });
        result = await whatsappService.sendTemplateMessage({
          senderId: sender_id || null,
          to: test_target,
          templateName: template.wa_template_name,
          language: template.language || 'en_US',
          components: whatsappService.buildWhatsAppComponents(template, { ...sampleVars, ...waTrackVars }),
          allowInactiveSender: true,
          sourceType: 'template_test',
          templateId: template._id,
          bypassGuardrails: true
        });
      } else {
        const bodyText = emailService.interpolate(template.body_text || template.name, sampleVars);
        result = await whatsappService.sendTextMessage({
          senderId: sender_id || null,
          to: test_target,
          text: bodyText,
          allowInactiveSender: true,
          sourceType: 'template_test',
          bypassGuardrails: true
        });
      }
    }

    template.last_tested_at = new Date();
    template.last_test_target = test_target;
    template.last_error = result.success ? null : (result.error || 'Template test failed');
    template.last_error_source = result.success ? null : 'test';
    await template.save();

    res.json({ ...result, template });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const submitTemplateToMeta = async (req, res) => {
  try {
    const template = await MarketingTemplate.findById(req.params.id);
    if (!template || template.channel !== 'whatsapp') {
      return res.status(404).json({ success: false, message: 'WhatsApp template not found.' });
    }
    const { sender_id = null } = req.body || {};
    const result = await whatsappService.submitTemplateToMeta({ template: template.toObject(), senderId: sender_id });
    if (result.success) {
      template.wa_template_name = result.name;
      template.language = result.language;
      template.category = result.category;
      template.wa_status = result.status || 'PENDING';
      template.meta_template_id = result.metaTemplateId || template.meta_template_id;
      template.last_synced_at = new Date();
      template.last_error = null;
      template.last_error_source = null;
      if (Array.isArray(result.trackedButtonsMeta) && result.trackedButtonsMeta.length > 0 && Array.isArray(template.buttons)) {
        for (const tb of result.trackedButtonsMeta) {
          if (template.buttons[tb.index]) {
            template.buttons[tb.index].is_tracked = true;
            template.buttons[tb.index].meta_url = tb.meta_url;
          }
        }
        template.markModified('buttons');
      }
      await template.save();
    } else {
      template.last_error = result.error || 'Meta template submission failed';
      template.last_error_source = 'submit';
      await template.save();
    }
    marketingTemplatesCache.flushAll();
    res.status(result.success ? 200 : 400).json({ ...result, template });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const syncMetaTemplates = async (req, res) => {
  try {
    const { sender_id = null } = req.body || {};
    const result = await whatsappService.syncTemplatesFromMeta({ senderId: sender_id });
    marketingTemplatesCache.flushAll();
    res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getRegionLanguages = (req, res) => {
  res.json({ success: true, data: whatsappService.REGION_LANGUAGE_CATALOG });
};

const suggestTemplateTranslation = async (req, res) => {
  try {
    const { body_text = '', target_language = 'hi', button_texts = [] } = req.body || {};
    const result = await whatsappService.suggestTemplateTranslation({
      bodyText: body_text,
      targetLanguage: target_language,
      buttonTexts: button_texts
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 6. Form Mappings ───────────────────────────────────────────────────────
const PLATFORM_WEBSITE_FORMS = [
  { form_key: 'epc_registration', form_name: 'EPC Registration Form', page_route: 'store.solarkits.in/auth/signup', target_team: 'BDE Onboarding Team', sla_hours: 4, prevent_duplicate_days: 30 },
  { form_key: 'campaign_fill_form', form_name: 'EPC Campaign Lead Form', page_route: 'store.solarkits.in/epc-lead-form', target_team: 'BDE Onboarding Team', sla_hours: 4, prevent_duplicate_days: 30 },
  { form_key: 'store_expert_help', form_name: 'Store Expert Help Modal', page_route: 'store.solarkits.in (Expert Help)', target_team: 'Sales Desk', sla_hours: 4, prevent_duplicate_days: 15 },
  { form_key: 'store_bulk_banner', form_name: 'Store EPC Bulk Lead Form', page_route: 'store.solarkits.in (Bulk Enquiry)', target_team: 'Commercial Kit Sales', sla_hours: 2, prevent_duplicate_days: 30 },
  { form_key: 'store_bulk_popup', form_name: 'Store Bulk Lead Popup', page_route: 'store.solarkits.in (Popup)', target_team: 'Commercial Kit Sales', sla_hours: 2, prevent_duplicate_days: 30 },
  { form_key: 'franchise_apply', form_name: 'Franchisee Application Form', page_route: 'franchisee.solarkits.in/apply', target_team: 'Franchisee Expansion Team', sla_hours: 2, prevent_duplicate_days: 60 },
  { form_key: 'franchise_consultation', form_name: 'Franchisee Consultation Form', page_route: 'franchisee.solarkits.in/consultation', target_team: 'Franchisee Expansion Team', sla_hours: 4, prevent_duplicate_days: 60 },
  { form_key: 'franchise_consultation_popup', form_name: 'Franchisee Consultation Popup', page_route: 'franchisee.solarkits.in (Popup)', target_team: 'Franchisee Expansion Team', sla_hours: 4, prevent_duplicate_days: 60 },
  { form_key: 'franchise_modal', form_name: 'Franchisee Lead Capture Modal', page_route: 'franchisee.solarkits.in (Modal)', target_team: 'Franchisee Expansion Team', sla_hours: 4, prevent_duplicate_days: 60 },
  { form_key: 'industry_rfp', form_name: 'Industry Inquiry Form', page_route: 'solarkits.in/industries', target_team: 'Commercial & Industrial Team', sla_hours: 4, prevent_duplicate_days: 30 }
];

const getFormMappings = async (req, res) => {
  try {
    const validFormKeys = PLATFORM_WEBSITE_FORMS.map((f) => f.form_key);

    // Remove legacy/dummy forms that do not exist on the platform and ensure all real platform forms exist
    await Promise.all([
      WebsiteFormMapping.deleteMany({ form_key: { $nin: validFormKeys } }),
      ...PLATFORM_WEBSITE_FORMS.map((formDef) =>
        WebsiteFormMapping.updateOne(
          { form_key: formDef.form_key },
          {
            $setOnInsert: {
              ...formDef,
              total_leads_created: 0,
              total_submissions: 0
            }
          },
          { upsert: true }
        )
      )
    ]);

    let mappings = await WebsiteFormMapping.find({ form_key: { $in: validFormKeys } })
      .sort({ created_at: 1 })
      .lean();

    const [utmFormStats, epcLeadStats, lmSourceStats, lmFranchiseeCount] = await Promise.all([
      UtmVisit
        ? UtmVisit.aggregate([
            { $match: { form_key: { $nin: [null, ''] }, is_test_click: { $ne: true } } },
            {
              $group: {
                _id: { $toLower: { $trim: { input: '$form_key' } } },
                hits: { $sum: { $ifNull: ['$visit_count', 1] } },
                leads: {
                  $sum: {
                    $cond: [
                      { $or: [{ $eq: ['$has_form_submitted', true] }, { $ne: ['$lead_id', null] }] },
                      1,
                      0
                    ]
                  }
                }
              }
            }
          ]).catch(() => [])
        : [],
      WebsiteEpcLead
        ? WebsiteEpcLead.aggregate([
            { $match: { deleted_at: null } },
            {
              $group: {
                _id: { $toLower: { $trim: { input: { $ifNull: ['$source', 'epc_registration'] } } } },
                count: { $sum: 1 }
              }
            }
          ]).catch(() => [])
        : [],
      LeadMaster
        ? LeadMaster.aggregate([
            { $match: { deleted_at: null, is_archived: { $ne: true }, lead_source: { $nin: [null, ''] } } },
            {
              $group: {
                _id: { $toLower: { $trim: { input: '$lead_source' } } },
                count: { $sum: 1 }
              }
            }
          ]).catch(() => [])
        : [],
      LeadMaster
        ? LeadMaster.countDocuments({
            deleted_at: null,
            is_archived: { $ne: true },
            $or: [{ primary_segment_key: 'franchisee_leads' }, { lead_source: /franchise/i }]
          }).catch(() => 0)
        : 0
    ]);

    const utmByFormKey = new Map();
    (Array.isArray(utmFormStats) ? utmFormStats : []).forEach((row) => {
      if (row?._id) utmByFormKey.set(row._id, { hits: row.hits || 0, leads: row.leads || 0 });
    });

    const epcLeadsBySource = new Map();
    let totalEpcLeads = 0;
    (Array.isArray(epcLeadStats) ? epcLeadStats : []).forEach((row) => {
      if (row?._id) {
        epcLeadsBySource.set(row._id, row.count || 0);
        totalEpcLeads += row.count || 0;
      }
    });

    const lmBySource = new Map();
    (Array.isArray(lmSourceStats) ? lmSourceStats : []).forEach((row) => {
      if (row?._id) lmBySource.set(row._id, row.count || 0);
    });

    mappings = mappings.map((m) => {
      const fKey = String(m.form_key || '').trim().toLowerCase();
      const utmRow = utmByFormKey.get(fKey) || { hits: 0, leads: 0 };
      const epcSrcCount = epcLeadsBySource.get(fKey) || 0;
      const lmSrcCount = lmBySource.get(fKey) || 0;

      let liveLeads = Math.max(utmRow.leads, epcSrcCount, lmSrcCount);
      if (fKey === 'epc_registration') {
        liveLeads = Math.max(liveLeads, totalEpcLeads);
      } else if (fKey === 'franchise_apply' && liveLeads === 0 && lmFranchiseeCount > 0) {
        liveLeads = lmFranchiseeCount;
      }

      const liveHits = Math.max(utmRow.hits || 0, liveLeads);
      return {
        ...m,
        total_leads_created: liveLeads,
        total_submissions: liveHits
      };
    });

    res.json({ success: true, data: mappings });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateFormMapping = async (req, res) => {
  try {
    const mapping = await WebsiteFormMapping.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json({ success: true, data: mapping });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const bulkUpdateFormMappings = async (req, res) => {
  try {
    const { mappings } = req.body;
    if (!Array.isArray(mappings)) {
      return res.status(400).json({ success: false, message: 'Mappings array required' });
    }
    const updatePromises = mappings
      .map((item) => {
        const targetId = item._id || item.id;
        if (!targetId) return null;
        const { _id, id, ...updateData } = item;
        return WebsiteFormMapping.findByIdAndUpdate(targetId, { $set: updateData }, { new: true });
      })
      .filter(Boolean);
    const results = await Promise.all(updatePromises);
    res.json({ success: true, data: results, message: 'Form mappings saved successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 7. Public Short URL Redirection & Tracking Links CRUD ──────────────────
const handleShortUrl = async (req, res) => {
  try {
    const { code } = req.params;
    const { redirectUrl, attrCookiePayload } = await campaignService.handleShortUrlClick(code, req);
    if (attrCookiePayload) {
      res.cookie(
        'sk_mkt_attr',
        signCookieJson(attrCookiePayload),
        buildCookieOptions(req, 30 * 24 * 60 * 60 * 1000, { httpOnly: true, crossSite: true })
      );
    }
    res.redirect(redirectUrl);
  } catch (error) {
    res.redirect('https://solarkits.in');
  }
};

// Public signed per-CTA click redirect & PDF attachment download handler
const handleCtaClick = async (req, res) => {
  try {
    const result = await campaignService.recordCtaClick(req.query, req);
    if (result.headOnly) {
      return res.status(200).end();
    }
    if (result.attrCookiePayload) {
      res.cookie(
        'sk_mkt_attr',
        signCookieJson(result.attrCookiePayload),
        buildCookieOptions(req, 30 * 24 * 60 * 60 * 1000, { httpOnly: true, crossSite: true })
      );
    }
    if (result.streamPdfUrl) {
      try {
        const upstream = await axios.get(result.streamPdfUrl, {
          responseType: 'stream',
          timeout: 20000
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${result.downloadFilename || 'SolarKits_Datasheet.pdf'}"`);
        if (upstream.headers['content-length']) {
          res.setHeader('Content-Length', upstream.headers['content-length']);
        }
        return upstream.data.pipe(res);
      } catch (streamErr) {
        console.warn('PDF stream fallback to redirect:', streamErr.message);
        return res.redirect(result.redirectUrl);
      }
    }
    return res.redirect(result.redirectUrl || 'https://solarkits.in');
  } catch (error) {
    return res.redirect('https://solarkits.in');
  }
};

const getTrackingLinks = async (req, res) => {
  try {
    const [standaloneLinks, campaignLinks] = await Promise.all([
      MarketingTrackingLink.find({}).populate('campaign_id', 'campaign_name campaign_code').sort({ created_at: -1 }).lean(),
      MarketingCampaign.find({ tracking_short_code: { $ne: null } })
        .select('campaign_name campaign_code tracking_short_code tracking_full_url destination_url utm_source utm_medium utm_campaign utm_content stats created_at')
        .sort({ created_at: -1 })
        .lean()
    ]);

    const backendBase = campaignService.resolveBackendBaseUrl(req);
    const formattedStandalone = standaloneLinks.map((l) => ({
      ...l,
      source: 'custom_link',
      short_url: `${backendBase}/api/marketing/t/${l.short_code}`
    }));

    const formattedCampaigns = campaignLinks.map((c) => {
      const clicks = Number(c.stats?.link_clicks || 0);
      const leads = Number(c.stats?.form_submissions || 0);
      return {
        _id: `camp_${c._id}`,
        campaign_id: c._id,
        title: c.campaign_name,
        short_code: c.tracking_short_code,
        short_url: `${backendBase}/api/marketing/t/${c.tracking_short_code}`,
        base_url: c.destination_url || 'https://solarkits.in',
        full_url: c.tracking_full_url || campaignService.buildUtmDestinationUrl(c),
        utm_source: c.utm_source,
        utm_medium: c.utm_medium,
        utm_campaign: c.utm_campaign,
        utm_content: c.utm_content,
        clicks,
        website_visits: Number(c.stats?.website_visits || 0),
        leads_generated: leads,
        conversions: Number(c.stats?.conversions || 0),
        click_to_lead_rate: clicks > 0 ? `${((leads / clicks) * 100).toFixed(1)}%` : '0.0%',
        source: 'campaign',
        created_at: c.created_at
      };
    });

    res.json({ success: true, data: [...formattedStandalone, ...formattedCampaigns] });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createTrackingLink = async (req, res) => {
  try {
    const payload = { ...req.body };
    if (req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id))) {
      payload.created_by = req.user.id;
    }

    if (payload.short_code) {
      const cleanCode = String(payload.short_code).trim();
      const [existsLink, existsCamp] = await Promise.all([
        MarketingTrackingLink.findOne({ short_code: cleanCode }).lean(),
        MarketingCampaign.findOne({ tracking_short_code: cleanCode }).lean()
      ]);
      if (existsLink || existsCamp) {
        return res.status(409).json({ success: false, message: `Short code "${cleanCode}" is already taken.` });
      }
      payload.short_code = cleanCode;
    }

    const link = await MarketingTrackingLink.create(payload);
    const backendBase = campaignService.resolveBackendBaseUrl(req);
    res.status(201).json({
      success: true,
      data: {
        ...link.toObject(),
        source: 'custom_link',
        short_url: `${backendBase}/api/marketing/t/${link.short_code}`
      }
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deleteTrackingLink = async (req, res) => {
  try {
    const deleted = await MarketingTrackingLink.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Tracking link not found' });
    res.json({ success: true, message: 'Tracking link deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 8. Reports Generation ──────────────────────────────────────────────────
const getAutomationStepEpcs = async (req, res) => {
  try {
    const { campaignId, stepOrder } = req.params;
    const panelParam = String(req.query?.panel || '').trim();
    const isLeadPanel = panelParam === 'lead_marketing';
    const stageNum = Number(stepOrder || 1);
    const camp = await MarketingCampaign.findById(campaignId)
      .select('campaign_name campaign_code panel recipients_storage recipients')
      .lean();
    if (!camp) {
      return res.status(404).json({ success: false, message: 'Campaign not found.' });
    }
    if (panelParam === 'lead_marketing' && camp.panel !== 'lead_marketing') {
      return res.status(404).json({ success: false, message: 'Lead Marketing campaign not found.' });
    }
    if (panelParam === 'epc_marketing' && camp.panel === 'lead_marketing') {
      return res.status(404).json({ success: false, message: 'EPC Marketing campaign not found.' });
    }
    const matched = camp.recipients_storage === 'external'
      ? await MarketingCampaignRecipient.find({
        campaign_id: camp._id,
        ...(stageNum > 1 ? { current_step: { $gte: stageNum } } : {})
      })
        .limit(500)
        .lean()
      : (Array.isArray(camp.recipients) ? camp.recipients : []).filter((r) => {
        if (stageNum <= 1) return true;
        const curr = Number(r.current_step || 1);
        if (curr >= stageNum) return true;
        const evs = Array.isArray(r.completed_events) ? r.completed_events : [];
        return evs.some((ev) => Number(ev?.step_order) === stageNum);
      });
    const list = matched.map((r) => ({
      _id: r._id,
      epc_id: r.epc_id || r.account_id || null,
      lead_id: r.lead_id || null,
      name: r.name || r.epc_name || r.company_name || (isLeadPanel ? 'Lead' : 'EPC Partner'),
      company_name: r.company_name || r.epc_name || '',
      email: r.email || '',
      phone: r.phone || r.whatsapp || '',
      status: r.status || 'pending',
      current_step: Number(r.current_step || 1),
      sent_at: r.sent_at || null,
      opened_at: r.opened_at || null,
      clicked_at: r.clicked_at || null,
      converted_at: r.converted_at || null,
      goal_completed_at: r.goal_completed_at || null
    }));
    return res.json({ success: true, count: list.length, data: list });
  } catch (err) {
    console.error('getAutomationStepEpcs error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

const getAutomationPipelines = async (req, res) => {
  try {
    const { status, goal_event, channel, search, panel } = req.query;
    const panelFilter = String(panel || '').trim();
    const filter = {
      $or: [
        { goal_event: { $nin: [null, '', 'none'] } },
        { 'automation_steps.0': { $exists: true } },
        { 'followup_rules.0': { $exists: true } }
      ]
    };
    if (panelFilter === 'lead_marketing') {
      filter.panel = 'lead_marketing';
    } else if (panelFilter === 'epc_marketing') {
      filter.panel = { $ne: 'lead_marketing' };
    }
    if (status && status !== 'all') filter.status = status;
    if (goal_event && goal_event !== 'all') filter.goal_event = goal_event;
    if (channel && channel !== 'all') filter.campaign_type = channel.toLowerCase();
    if (search && search.trim()) {
      const s = search.trim();
      filter.$and = [
        {
          $or: [
            { campaign_name: { $regex: s, $options: 'i' } },
            { campaign_code: { $regex: s, $options: 'i' } }
          ]
        }
      ];
    }

    const ver = syncVersion.getSnapshot().campaigns || 0;
    const pipeCacheKey = `${ver}:${panelFilter || 'all'}:${status || 'all'}:${goal_event || 'all'}:${channel || 'all'}:${(search || '').trim()}`;
    const cachedPipes = automationPipelinesCache.get(pipeCacheKey);
    if (cachedPipes) {
      return res.json({ success: true, count: cachedPipes.length, data: cachedPipes });
    }

    const campaigns = await MarketingCampaign.find(filter)
      .select('campaign_name campaign_code campaign_type status recipients_storage total_recipients goal_event suppress_if_goal_completed stop_on_purchase automation_steps.step_order automation_steps.step_name automation_steps.channel automation_steps.required_previous_step_event automation_steps.delay_value automation_steps.delay_minutes automation_steps.delay_unit automation_steps.trigger_time_mode automation_steps.trigger_time_hhmm followup_rules stats created_at launched_at recipients._id recipients.status recipients.sent_at recipients.delivered_at recipients.opened_at recipients.open_count recipients.clicked_at recipients.click_count recipients.converted_at recipients.goal_completed_at recipients.suppressed_reason recipients.current_step recipients.next_step_due_at recipients.completed_events')
      .sort({ created_at: -1 })
      .maxTimeMS(15000)
      .lean();

    const extPipeIds = campaigns.filter((c) => c.recipients_storage === 'external').map((c) => c._id);
    const extPipeStatsMap = new Map();
    if (extPipeIds.length > 0 && MarketingCampaignRecipient) {
      const pipeRows = await MarketingCampaignRecipient.aggregate([
        { $match: { campaign_id: { $in: extPipeIds } } },
        {
          $group: {
            _id: '$campaign_id',
            total: { $sum: 1 },
            sent: { $sum: { $cond: [{ $or: [{ $ne: [{ $ifNull: ['$sent_at', null] }, null] }, { $in: ['$status', ['sent', 'delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] }] }, 1, 0] } },
            delivered: { $sum: { $cond: [{ $or: [{ $ne: [{ $ifNull: ['$delivered_at', null] }, null] }, { $ne: [{ $ifNull: ['$read_at', null] }, null] }, { $ne: [{ $ifNull: ['$opened_at', null] }, null] }, { $ne: [{ $ifNull: ['$clicked_at', null] }, null] }, { $ne: [{ $ifNull: ['$converted_at', null] }, null] }, { $in: ['$status', ['delivered', 'read', 'opened', 'clicked', 'visited', 'submitted_form', 'converted']] }] }, 1, 0] } },
            opened: { $sum: { $cond: [{ $or: [{ $ne: [{ $ifNull: ['$opened_at', null] }, null] }, { $gt: [{ $ifNull: ['$open_count', 0] }, 0] }] }, 1, 0] } },
            clicked: { $sum: { $cond: [{ $or: [{ $ne: [{ $ifNull: ['$clicked_at', null] }, null] }, { $gt: [{ $ifNull: ['$click_count', 0] }, 0] }] }, 1, 0] } },
            converted: { $sum: { $cond: [{ $or: [{ $ne: [{ $ifNull: ['$converted_at', null] }, null] }, { $ne: [{ $ifNull: ['$goal_completed_at', null] }, null] }] }, 1, 0] } },
            goal_completed: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$goal_completed_at', null] }, null] }, 1, 0] } },
            suppressed: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$suppressed_reason', null] }, null] }, 1, 0] } }
          }
        }
      ]).catch(() => []);
      for (const r of pipeRows) extPipeStatsMap.set(String(r._id), r);
    }

    const enriched = campaigns.map((camp) => {
      const isExt = camp.recipients_storage === 'external';
      const extSt = isExt ? extPipeStatsMap.get(String(camp._id)) : null;
      const recs = isExt ? [] : (Array.isArray(camp.recipients) ? camp.recipients : []);
      const totalAudience = isExt
        ? (extSt?.total || Number(camp.total_recipients || camp.stats?.total_recipients || 0))
        : (recs.length || Number(camp.stats?.total_recipients || 0));
      const sentCount = isExt
        ? (extSt?.sent || Number(camp.stats?.messages_sent || camp.stats?.sent || 0))
        : (recs.filter((r) => r.sent_at || (r.status && r.status !== 'pending')).length || Number(camp.stats?.sent || 0));
      const deliveredCount = isExt
        ? (extSt?.delivered || Number(camp.stats?.delivered || 0))
        : (recs.filter((r) => r.delivered_at || r.opened_at || r.clicked_at || r.converted_at || r.status === 'delivered').length || Number(camp.stats?.delivered || 0));
      const openedCount = isExt
        ? (extSt?.opened || Number(camp.stats?.opened_or_read || camp.stats?.opened || 0))
        : (recs.filter((r) => r.opened_at || Number(r.open_count || 0) > 0).length || Number(camp.stats?.opened || 0));
      const clickedCount = isExt
        ? (extSt?.clicked || Number(camp.stats?.link_clicks || camp.stats?.clicked || 0))
        : (recs.filter((r) => r.clicked_at || Number(r.click_count || 0) > 0).length || Number(camp.stats?.clicked || 0));
      const convertedCount = isExt
        ? (extSt?.converted || Number(camp.stats?.conversions || camp.stats?.converted || 0))
        : (recs.filter((r) => r.converted_at || r.goal_completed_at).length || Number(camp.stats?.converted || 0));
      const goalCompletedCount = isExt ? (extSt?.goal_completed || 0) : recs.filter((r) => r.goal_completed_at).length;
      const suppressedCount = isExt ? (extSt?.suppressed || 0) : recs.filter((r) => r.suppressed_reason).length;

      const sortedSteps = Array.isArray(camp.automation_steps)
        ? [...camp.automation_steps].sort((a, b) => Number(a.step_order) - Number(b.step_order))
        : [];

      const funnelStages = [
        {
          stage_order: 1,
          stage_name: `Step 1: Initial Blast (${String(camp.campaign_type || 'email').toUpperCase()})`,
          channel: camp.campaign_type || 'email',
          trigger: 'Campaign Launch',
          delay_label: 'Immediate',
          entered: totalAudience,
          sent: sentCount,
          delivered: deliveredCount,
          opened: openedCount,
          clicked: clickedCount,
          at_stage_now: recs.filter((r) => Number(r.current_step || 1) === 1 && !r.goal_completed_at).length,
          waiting: recs.filter((r) => Number(r.current_step || 1) === 1 && r.next_step_due_at && !r.goal_completed_at).length,
          goal_completed_here: recs.filter((r) => Number(r.current_step || 1) === 1 && r.goal_completed_at).length,
          conversion_pct: totalAudience > 0 ? Number(((clickedCount / totalAudience) * 100).toFixed(1)) : 0,
          drop_off_pct: totalAudience > 0 ? Number((((totalAudience - clickedCount) / totalAudience) * 100).toFixed(1)) : 0
        }
      ];

      sortedSteps.forEach((st) => {
        const ord = Number(st.step_order);
        const trig = st.required_previous_step_event || 'none';
        const entered = recs.filter((r) =>
          Number(r.current_step || 1) >= ord ||
          (trig !== 'none' && Array.isArray(r.completed_events) && r.completed_events.includes(trig))
        ).length;
        const atStageNow = recs.filter((r) => Number(r.current_step || 1) === ord && !r.goal_completed_at).length;
        const waiting = recs.filter((r) => Number(r.current_step || 1) === ord && !r.goal_completed_at && r.next_step_due_at && r.status !== 'sent').length;
        const dispatched = recs.filter((r) => Number(r.current_step || 1) > ord || (Number(r.current_step || 1) === ord && (r.status === 'sent' || !r.next_step_due_at))).length;
        const goalHere = recs.filter((r) => Number(r.current_step || 1) === ord && r.goal_completed_at).length;
        const prevEntered = funnelStages[funnelStages.length - 1]?.entered || 0;

        const dVal = st.delay_value ?? st.delay_minutes ?? 0;
        const dUnit = st.delay_unit || 'min';
        const tMode = st.trigger_time_mode && st.trigger_time_mode !== 'any'
          ? ` @ ${st.trigger_time_mode === 'night' ? 'Night' : st.trigger_time_mode === 'day' ? 'Day' : 'Time'} ${st.trigger_time_hhmm || ''}`.trim()
          : '';

        const stepRecipients = recs.filter((r) =>
          Number(r.current_step || 1) >= ord ||
          (trig !== 'none' && Array.isArray(r.completed_events) && r.completed_events.includes(trig))
        );
        const stepOpened = stepRecipients.filter((r) => r.opened_at || Number(r.open_count || 0) > 0).length;
        const stepClicked = stepRecipients.filter((r) => r.clicked_at || Number(r.click_count || 0) > 0).length;

        funnelStages.push({
          stage_order: ord,
          stage_name: st.step_name || `Step ${ord}: Follow-up`,
          channel: st.channel || camp.campaign_type || 'email',
          trigger: trig === 'none' ? 'Previous Step' : `After ${trig}`,
          delay_label: `${dVal} ${dUnit}${tMode}`,
          entered,
          sent: dispatched,
          delivered: dispatched,
          opened: stepOpened,
          clicked: stepClicked,
          at_stage_now: atStageNow,
          waiting,
          goal_completed_here: goalHere,
          conversion_pct: prevEntered > 0 ? Number(((entered / prevEntered) * 100).toFixed(1)) : 0,
          drop_off_pct: prevEntered > 0 ? Number((((prevEntered - entered) / prevEntered) * 100).toFixed(1)) : 0
        });
      });

      funnelStages.push({
        stage_order: sortedSteps.length + 2,
        stage_name: `Goal Completed (${camp.goal_event && camp.goal_event !== 'none' ? camp.goal_event : 'Converted'})`,
        channel: 'goal',
        trigger: camp.goal_event || 'conversion',
        delay_label: camp.suppress_if_goal_completed !== false ? 'Auto-Suppressed' : 'Completed',
        entered: convertedCount,
        sent: convertedCount,
        delivered: convertedCount,
        opened: convertedCount,
        clicked: convertedCount,
        at_stage_now: goalCompletedCount,
        waiting: 0,
        goal_completed_here: goalCompletedCount,
        conversion_pct: totalAudience > 0 ? Number(((convertedCount / totalAudience) * 100).toFixed(1)) : 0,
        drop_off_pct: totalAudience > 0 ? Number((((totalAudience - convertedCount) / totalAudience) * 100).toFixed(1)) : 0
      });

      const { recipients: _omit, ...rest } = camp;
      return {
        ...rest,
        funnel: {
          total_audience: totalAudience,
          sent: sentCount,
          delivered: deliveredCount,
          opened: openedCount,
          clicked: clickedCount,
          converted: convertedCount,
          goal_completed: goalCompletedCount,
          suppressed: suppressedCount,
          conversion_rate: totalAudience > 0 ? Number(((convertedCount / totalAudience) * 100).toFixed(1)) : 0,
          stages: funnelStages
        }
      };
    });

    automationPipelinesCache.set(pipeCacheKey, enriched);
    res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getReports = async (req, res) => {
  try {
    const { report_type = 'performance', period = 'all_time', panel } = req.query;
    const requestedPanel = normalizePanelKey(panel || '');
    const query = {
      ...buildPanelFilter(requestedPanel),
      is_archived: { $ne: true }
    };
    const now = Date.now();
    if (period === 'today') {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      query.created_at = { $gte: start };
    } else if (period === 'last_7_days') {
      query.created_at = { $gte: new Date(now - 7 * 24 * 60 * 60 * 1000) };
    } else if (period === 'last_30_days') {
      query.created_at = { $gte: new Date(now - 30 * 24 * 60 * 60 * 1000) };
    } else if (period === 'this_quarter') {
      query.created_at = { $gte: new Date(now - 90 * 24 * 60 * 60 * 1000) };
    }

    if (report_type === 'email_delivery') {
      query.campaign_type = { $in: ['email', 'both'] };
    } else if (report_type === 'wa_delivery') {
      query.campaign_type = { $in: ['whatsapp', 'both'] };
    } else if (report_type === 'delivery_errors') {
      query['stats.failed'] = { $gt: 0 };
    } else if (report_type === 'url_tracking') {
      query['stats.link_clicks'] = { $gt: 0 };
    } else if (report_type === 'form_submissions' || report_type === 'lead_generation') {
      query.$or = [{ 'stats.form_submissions': { $gt: 0 } }, { 'stats.qualified_leads': { $gt: 0 } }];
    } else if (report_type === 'conversion_revenue') {
      query.$or = [{ 'stats.conversions': { $gt: 0 } }, { 'stats.revenue_generated': { $gt: 0 } }];
    } else if (report_type === 'budget_roi') {
      query.budget = { $gt: 0 };
    } else if (report_type === 'manager_perf') {
      query.assigned_manager = { $ne: null };
    }

    const campaigns = await MarketingCampaign.find(query)
      .select('-recipients')
      .populate('assigned_manager', 'name')
      .sort({ created_at: -1 })
      .maxTimeMS(15000)
      .lean();

    const campaignIds = campaigns.map((c) => c._id);
    const ctaVisits = campaignIds.length > 0
      ? await UtmVisit.find({
        campaign_id: { $in: campaignIds },
        cta_label: { $nin: [null, ''] },
        is_test_click: { $ne: true },
        is_suspected_bot_prefetch: { $ne: true }
      })
        .select('campaign_id recipient_id recipient_email visitor_id ip_address cta_label cta_slot target_url landing_url created_at')
        .lean()
        .catch(() => [])
      : [];
    const allowedCampIdSet = new Set(campaigns.map((c) => String(c._id)));
    const scopedCtaVisits = requestedPanel
      ? ctaVisits.filter((v) => allowedCampIdSet.has(String(v.campaign_id)))
      : ctaVisits;
    const ctaAgg = aggregateCtaVisits(campaigns, scopedCtaVisits);

    const reportRows = campaigns.map((c) => {
      const s = c.stats || {};
      const sent = Number(s.messages_sent || 0);
      const delivered = Number(s.delivered ?? 0);
      const delRate = sent > 0 ? ((Math.min(delivered, sent) / sent) * 100).toFixed(1) : '0.0';
      const clickRate = sent > 0 ? ((s.link_clicks / sent) * 100).toFixed(1) : '0.0';
      const convRate = s.website_visits > 0 ? ((s.conversions / s.website_visits) * 100).toFixed(1) : '0.0';
      const roi = c.budget > 0 ? (((s.revenue_generated - c.budget) / c.budget) * 100).toFixed(1) : '0.0';
      const ctaInfo = ctaAgg.campaignBreakdownMap.get(String(c._id));
      const readCount = Number(s.opened_or_read || 0);
      const ratios = computeConversionRatios({
        sent,
        delivered,
        read: readCount,
        uniqueClickers: ctaInfo?.uniqueClickers || 0,
        totalClicks: ctaInfo?.totalCtaClicks || Number(s.link_clicks || 0),
        leads: s.form_submissions || 0,
        conversions: s.conversions || 0
      });
      const ctaSummaryStr = ctaInfo?.ctaBreakdown?.length
        ? ctaInfo.ctaBreakdown.slice(0, 4).map((b) => `${b.cta_label} (${b.clicks})`).join(', ')
        : '';

      return {
        campaign_name: c.campaign_name,
        campaign_code: c.campaign_code,
        panel: c.panel || 'epc_marketing',
        channel: c.campaign_type,
        objective: c.campaign_objective,
        status: c.status,
        manager: c.assigned_manager?.name || 'Unassigned',
        budget: c.budget || 0,
        messages_sent: sent,
        delivered,
        failed: s.failed || 0,
        delivery_rate: `${delRate}%`,
        opened_or_read: readCount,
        read_to_cta_pct: `${ratios.read_to_cta_unique_pct}%`,
        read_to_cta_total_pct: `${ratios.read_to_cta_total_pct}%`,
        conversion_ratios: ratios,
        clicks: s.link_clicks || 0,
        unique_clickers: ctaInfo?.uniqueClickers || 0,
        top_cta: ctaInfo?.topCta || '',
        cta_breakdown_summary: ctaSummaryStr,
        click_rate: `${clickRate}%`,
        website_visits: s.website_visits || 0,
        leads_generated: s.form_submissions || 0,
        conversions: s.conversions || 0,
        conversion_rate: `${convRate}%`,
        revenue: s.revenue_generated || 0,
        roi: `${roi}%`
      };
    });

    res.json({ success: true, count: reportRows.length, data: reportRows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 9. Live EPC Audience Hub List (100% Real DB — Zero Mock/Offsets) ──────
const getAudienceList = async (req, res) => {
  try {
    const { search, epc_type, epc_subtype, state, cluster, district, group, warehouse, include_unsubscribed, refresh } = req.query;
    const groupTokens =
      group && group !== 'ALL' && group !== 'all'
        ? normalizeGroupTokenSet([], [group])
        : new Set();

    const loadAudienceSnapshot = async () => {
      if (refresh !== 'true') {
        const cached = audienceListSnapshotCache.get('snapshot');
        if (cached) return cached;
        if (audienceListInFlight) return audienceListInFlight;
      }

      const promise = (async () => {
        const [orders, dbEpcs, dbLeads, adminEpcCompanies, convertedMarketingLeads, clusters, unsubs, geoResolver, activeWarehouses, warehouseMappings] = await Promise.all([
      EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] } })
        .select('epc_id delivery_address customer_phone customer_email created_at')
        .lean()
        .catch(() => []),
      EpcAccount.find({ deleted_at: null })
        .select('name company_name email whatsapp phone state_name district_name gstin gst_verification_status is_gstin_active is_marketing_unsubscribed group_ids group_names kit_capacity_kw created_at updated_at')
        .sort({ created_at: -1 })
        .lean()
        .catch(() => []),
      WebsiteEpcLead.find({ deleted_at: null })
        .select('lead_id name company_name contact_person phone mobile_number email state_name district_id district_name cluster_id cluster_name cluster_code gst_number lead_source custom_attributes warehouse_name lifetime_orders marketing_consent group_ids group_names kit_capacity_kw created_at')
        .sort({ created_at: -1 })
        .lean()
        .catch(() => []),
      EpcCompany
        ? EpcCompany.find({ deleted_at: null })
          .select('name contact_person mobile_number email state_name working_states district_name cluster_name cluster_code gst_number epc_type epc_type_code source remarks custom_attributes group_ids group_names kit_capacity_kw created_at')
          .sort({ created_at: -1 })
          .lean()
          .catch(() => [])
        : [],
      LeadMaster
        ? LeadMaster.find(CONVERTED_EPC_LEAD_MATCH)
          .select('lead_id company_name contact_person mobile_number email state_name district_name cluster_name cluster_code gst_number primary_segment_key lead_source group_ids group_names subgroup_names kit_capacity_kw linked_epc_id milestones created_at')
          .sort({ created_at: -1 })
          .lean()
          .then((rows) => rows.filter(isConvertedEpcLead))
          .catch((err) => { console.warn('[MarketingController] audienceList LeadMaster failed:', err?.message || err); return []; })
        : [],
      FranchiseeCluster.find({ deleted_at: null, is_active: true }).select('cluster_name state_name district_names').lean().catch(() => []),
      MarketingUnsubscribe.find({ is_active: true }).select('email phone').lean().catch(() => []),
      buildGeoAndClusterResolver().catch(() => null),
      CompanyWarehouse.find({ deleted_at: null, is_active: true })
        .select('_id warehouse_name warehouse_code warehouse_type level_1 level_2 address status_code is_active')
        .sort({ warehouse_name: 1 })
        .lean()
        .catch(() => []),
      WarehouseClusterMapping.find({ deleted_at: null, status: { $ne: 'Inactive' } })
        .select('warehouse_id warehouse_code warehouse_name states state_ids franchise_clusters status')
        .lean()
        .catch(() => [])
    ]);

    const activeWhById = new Map();
    const activeWhByCode = new Map();
    const activeWhByName = new Map();
    for (const wh of activeWarehouses) {
      const normalized = {
        _id: String(wh._id),
        id: String(wh._id),
        warehouse_name: wh.warehouse_name || wh.warehouse_code || '',
        warehouse_code: wh.warehouse_code || '',
        warehouse_type: wh.warehouse_type || 'company',
        level_1: wh.level_1 ? String(wh.level_1) : null,
        state_name: (wh.level_1 && geoResolver?.stateById?.get(String(wh.level_1))?.name) || '',
        address: wh.address || '',
        status_code: wh.status_code || 'active',
        is_active: true,
        clusters: []
      };
      activeWhById.set(normalized._id, normalized);
      if (normalized.warehouse_code) activeWhByCode.set(normalized.warehouse_code.toLowerCase().trim(), normalized);
      if (normalized.warehouse_name) activeWhByName.set(normalized.warehouse_name.toLowerCase().trim(), normalized);
    }

    const whByClusterCode = new Map();
    const whByClusterName = new Map();
    const whByDistrict = new Map();
    const whByState = new Map();

    for (const m of warehouseMappings) {
      const wh =
        (m.warehouse_id && activeWhById.get(String(m.warehouse_id))) ||
        (m.warehouse_code && activeWhByCode.get(String(m.warehouse_code).toLowerCase().trim())) ||
        (m.warehouse_name && activeWhByName.get(String(m.warehouse_name).toLowerCase().trim())) ||
        null;
      if (!wh) continue; // Ignore mappings pointing to inactive/deleted warehouses

      for (const st of m.states || []) {
        const stTok = cleanStateToken(st);
        if (stTok && !whByState.has(stTok)) whByState.set(stTok, wh);
        if (!wh.state_name && st) wh.state_name = String(st).trim();
      }
      for (const fc of m.franchise_clusters || []) {
        if (fc.cluster_name && !wh.clusters.includes(fc.cluster_name)) {
          wh.clusters.push(fc.cluster_name);
        }
        const ccTok = cleanGeoToken(fc.cluster_code || '');
        if (ccTok && !whByClusterCode.has(ccTok)) whByClusterCode.set(ccTok, wh);
        const cnTok = cleanGeoToken(fc.cluster_name || '');
        if (cnTok && !whByClusterName.has(cnTok)) whByClusterName.set(cnTok, wh);
        if (fc.state_name) {
          const stTok = cleanStateToken(fc.state_name);
          if (stTok && !whByState.has(stTok)) whByState.set(stTok, wh);
        }
        for (const dn of fc.district_names || []) {
          const dTok = cleanGeoToken(dn);
          if (dTok && !whByDistrict.has(dTok)) whByDistrict.set(dTok, wh);
        }
      }
    }

    const resolveActiveWarehouse = ({ stateName = '', districtName = '', clusterName = '', clusterCode = '', rawWarehouseName = '' } = {}) => {
      const ccTok = cleanGeoToken(clusterCode);
      if (ccTok && whByClusterCode.has(ccTok)) return whByClusterCode.get(ccTok);

      const cnTok = cleanGeoToken(clusterName);
      if (cnTok && whByClusterName.has(cnTok)) return whByClusterName.get(cnTok);
      // Also try raw clusterName in case it actually holds a cluster code like 'RJ-01'
      if (cnTok && whByClusterCode.has(cnTok)) return whByClusterCode.get(cnTok);

      const dTok = cleanGeoToken(districtName);
      if (dTok && whByDistrict.has(dTok)) return whByDistrict.get(dTok);

      const stTok = cleanStateToken(stateName);
      if (stTok && whByState.has(stTok)) return whByState.get(stTok);

      const rawKey = String(rawWarehouseName || '').toLowerCase().trim();
      if (rawKey) {
        if (activeWhByName.has(rawKey)) return activeWhByName.get(rawKey);
        if (activeWhByCode.has(rawKey)) return activeWhByCode.get(rawKey);
      }
      return null;
    };

    const activeWarehousesSummary = Array.from(activeWhById.values());

    const epcIds = dbEpcs.map((e) => e._id);
    const [prefs, consents] = epcIds.length > 0
      ? await Promise.all([
        fetchChunkedByEpcIds(EpcPreference, epcIds, { deleted_at: null }),
        fetchChunkedByEpcIds(EpcMarketingConsent, epcIds, { is_active: true, withdrawn_at: null })
      ])
      : [[], []];

    const prefMap = new Map(prefs.map((p) => [String(p.epc_id), p]));
    const consentMap = new Map(consents.map((c) => [String(c.epc_id), c]));

    const unsubEmailSet = new Set(unsubs.filter((u) => u.email).map((u) => u.email.toLowerCase().trim()));
    const unsubPhoneSet = new Set(unsubs.filter((u) => u.phone).map((u) => String(u.phone).replace(/\D/g, '').slice(-10)));

    const districtToCluster = new Map();
    for (const cl of clusters) {
      for (const dn of cl.district_names || []) {
        districtToCluster.set(String(dn).toLowerCase().trim(), cl.cluster_name);
      }
    }

    const orderCountMap = new Map();
    for (const ord of orders) {
      if (ord.epc_id) {
        const idStr = String(ord.epc_id);
        orderCountMap.set(idStr, (orderCountMap.get(idStr) || 0) + 1);
      }
      const orderPhone = ord.delivery_address?.contact_phone || ord.customer_phone;
      if (orderPhone) {
        const ph = String(orderPhone).replace(/\D/g, '').slice(-10);
        if (ph.length >= 10) orderCountMap.set(ph, (orderCountMap.get(ph) || 0) + 1);
      }
    }

    const combined = [];

    for (const acc of dbEpcs) {
      const ph = String(acc.whatsapp || acc.phone || '').replace(/\D/g, '').slice(-10);
      const em = (acc.email || '').toLowerCase().trim();
      const ordersCount = orderCountMap.get(String(acc._id)) || orderCountMap.get(ph) || 0;
      const isUnsub = Boolean(acc.is_marketing_unsubscribed || (em && unsubEmailSet.has(em)) || (ph && unsubPhoneSet.has(ph)));
      const consent = consentMap.get(String(acc._id));
      const pref = prefMap.get(String(acc._id));
      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: acc.state_name || '', districtName: acc.district_name || '' })
        : { state: acc.state_name || '', district: acc.district_name || '', cluster_name: '' };
      const clusterName = resolved.cluster_name || districtToCluster.get(String(acc.district_name || '').toLowerCase().trim()) || acc.district_name || 'Unmapped';
      const resolvedWh = resolveActiveWarehouse({
        stateName: resolved.state || acc.state_name || '',
        districtName: resolved.district || acc.district_name || '',
        clusterName,
        clusterCode: resolved.cluster_code || ''
      });

      combined.push({
        _id: String(acc._id),
        epc_id: acc._id,
        source: 'epc_account',
        recordSource: 'epc_account',
        name: acc.company_name || acc.name || 'Solar Partner',
        contactPerson: acc.name || 'Contractor',
        phone: acc.whatsapp || acc.phone || '',
        email: em,
        state: resolved.state || acc.state_name || 'Not Specified',
        district: resolved.district || acc.district_name || '',
        cluster: clusterName,
        warehouse: resolvedWh?.warehouse_name || '',
        warehouse_name: resolvedWh?.warehouse_name || '',
        warehouse_code: resolvedWh?.warehouse_code || '',
        warehouse_id: resolvedWh?._id || '',
        gstin: acc.gstin || null,
        lifetimeOrders: ordersCount,
        lastActive: acc.updated_at ? formatFastDateIN(acc.updated_at, 'Registered') : 'Registered',
        whatsappOptIn: Boolean((consent?.whatsapp_consent || consent?.whatsapp_marketing_consent || pref?.whatsapp_marketing_consent) && !isUnsub),
        emailVerified: Boolean((consent?.email_consent || consent?.email_marketing_consent || pref?.email_marketing_consent) && !isUnsub),
        isUnsubscribed: isUnsub,
        isVerifiedFlag: ['verified_automatic', 'verified_admin'].includes(acc.gst_verification_status) || acc.is_gstin_active === true,
        epc_subtype: acc.epc_type || '',
        group_ids: acc.group_ids || [],
        group_names: acc.group_names || [],
        kit_capacity_kw: acc.kit_capacity_kw || null
      });
    }

    for (const lead of dbLeads) {
      const rawPh = lead.phone || lead.mobile_number || '';
      const ph = String(rawPh).replace(/\D/g, '').slice(-10);
      const em = (lead.email || '').toLowerCase().trim();
      const ordersCount = Number(lead.lifetime_orders || 0) || orderCountMap.get(ph) || 0;
      const isUnsub = Boolean((em && unsubEmailSet.has(em)) || (ph && unsubPhoneSet.has(ph)) || lead.marketing_consent === false);
      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: lead.state_name || '', districtName: lead.district_name || '', clusterName: lead.cluster_code || lead.cluster_name || '' })
        : { state: lead.state_name || '', district: lead.district_name || '', cluster_name: '' };
      const clusterName = lead.cluster_name || resolved.cluster_name || districtToCluster.get(String(lead.district_name || '').toLowerCase().trim()) || lead.district_name || 'Unmapped';
      const resolvedWh = resolveActiveWarehouse({
        stateName: resolved.state || lead.state_name || '',
        districtName: resolved.district || lead.district_name || '',
        clusterName,
        clusterCode: lead.cluster_code || resolved.cluster_code || '',
        rawWarehouseName: lead.warehouse_name || ''
      });

      combined.push({
        _id: String(lead._id),
        lead_id: lead._id,
        source: lead.lead_source === 'csv_dynamic_import' ? 'csv_import' : String(lead.lead_source || '').toLowerCase().includes('bde') ? 'bde_epc_lead' : 'website_lead',
        recordSource: 'website_epc_lead',
        uploadSource: lead.lead_source || 'website',
        name: lead.company_name || lead.name || 'Lead Contractor',
        contactPerson: lead.contact_person || lead.name || 'Lead Contact',
        phone: rawPh,
        email: em,
        state: resolved.state || lead.state_name || 'Not Specified',
        district: resolved.district || lead.district_name || '',
        cluster: clusterName,
        cluster_code: lead.cluster_code || resolved.cluster_code || '',
        warehouse: resolvedWh?.warehouse_name || '',
        warehouse_name: resolvedWh?.warehouse_name || '',
        warehouse_code: resolvedWh?.warehouse_code || '',
        warehouse_id: resolvedWh?._id || '',
        gstin: lead.gst_number || null,
        lifetimeOrders: ordersCount,
        lastActive: lead.lead_source === 'csv_dynamic_import' ? 'CSV Imported' : 'Lead Captured',
        whatsappOptIn: Boolean(ph.length >= 10 && !isUnsub),
        emailVerified: Boolean(em && !isUnsub),
        isUnsubscribed: isUnsub,
        epc_subtype: lead.epc_type || lead.custom_attributes?.epc_type || '',
        customFields: lead.custom_attributes || {},
        group_ids: lead.group_ids || [],
        group_names: lead.group_names || [],
        kit_capacity_kw: lead.kit_capacity_kw || null
      });
    }

    for (const comp of adminEpcCompanies) {
      const rawPh = comp.mobile_number || '';
      const ph = String(rawPh).replace(/\D/g, '').slice(-10);
      const em = (comp.email || '').toLowerCase().trim();
      const ordersCount = orderCountMap.get(ph) || 0;
      const isUnsub = Boolean((em && unsubEmailSet.has(em)) || (ph && unsubPhoneSet.has(ph)));
      const stateNameRaw =
        comp.state_name ||
        (comp.working_states?.[0] && geoResolver?.stateById?.get(String(comp.working_states[0]))?.name) ||
        '';
      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: stateNameRaw, districtName: comp.district_name || '', clusterName: comp.cluster_code || comp.cluster_name || '' })
        : { state: stateNameRaw, district: comp.district_name || '', cluster_name: '' };
      const clusterName = comp.cluster_name || resolved.cluster_name || districtToCluster.get(String(comp.district_name || '').toLowerCase().trim()) || comp.district_name || 'Unmapped';
      const resolvedWh = resolveActiveWarehouse({
        stateName: resolved.state || stateNameRaw || '',
        districtName: resolved.district || comp.district_name || '',
        clusterName,
        clusterCode: comp.cluster_code || resolved.cluster_code || ''
      });

      combined.push({
        _id: String(comp._id),
        epc_id: comp._id,
        source: 'epc_company',
        recordSource: 'epc_company',
        uploadSource: comp.source || 'admin_upload',
        name: comp.name || comp.contact_person || 'Uploaded EPC Contractor',
        contactPerson: comp.contact_person || comp.name || 'Contractor',
        phone: rawPh,
        email: em,
        state: resolved.state || stateNameRaw || 'Not Specified',
        district: resolved.district || comp.district_name || '',
        cluster: clusterName,
        cluster_code: comp.cluster_code || resolved.cluster_code || '',
        warehouse: resolvedWh?.warehouse_name || '',
        warehouse_name: resolvedWh?.warehouse_name || '',
        warehouse_code: resolvedWh?.warehouse_code || '',
        warehouse_id: resolvedWh?._id || '',
        gstin: comp.gst_number || null,
        lifetimeOrders: ordersCount,
        lastActive: comp.created_at ? formatFastDateIN(comp.created_at, comp.source || 'Admin Upload') : (comp.source || 'Admin Upload'),
        whatsappOptIn: Boolean(ph.length >= 10 && !isUnsub),
        emailVerified: Boolean(em && !isUnsub),
        isUnsubscribed: isUnsub,
        isVerifiedFlag: comp.epc_type_code === 'verified_epc' || comp.source === 'verified' || /verified/i.test(String(comp.epc_type || '')),
        epc_subtype: comp.epc_type || '',
        customFields: comp.custom_attributes || {},
        group_ids: comp.group_ids || [],
        group_names: comp.group_names || [],
        kit_capacity_kw: comp.kit_capacity_kw || null
      });
    }

    for (const lm of convertedMarketingLeads) {
      const rawPh = lm.mobile_number || '';
      const ph = String(rawPh).replace(/\D/g, '').slice(-10);
      const em = (lm.email || '').toLowerCase().trim();
      const ordersCount = Number(lm.milestones?.epc_sales_converted?.total_orders || 0) || orderCountMap.get(ph) || 0;
      const isUnsub = Boolean((em && unsubEmailSet.has(em)) || (ph && unsubPhoneSet.has(ph)));
      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: lm.state_name || '', districtName: lm.district_name || '', clusterName: lm.cluster_code || lm.cluster_name || '' })
        : { state: lm.state_name || '', district: lm.district_name || '', cluster_name: '' };
      const clusterName = lm.cluster_name || resolved.cluster_name || districtToCluster.get(String(lm.district_name || '').toLowerCase().trim()) || lm.district_name || 'Unmapped';
      const resolvedWh = resolveActiveWarehouse({
        stateName: resolved.state || lm.state_name || '',
        districtName: resolved.district || lm.district_name || '',
        clusterName,
        clusterCode: lm.cluster_code || resolved.cluster_code || ''
      });

      combined.push({
        _id: String(lm._id),
        epc_id: lm.milestones?.epc_registered?.epc_account_id || null,
        lead_id: lm._id,
        source: 'converted_lead',
        recordSource: 'converted_lead_marketing',
        uploadSource: 'lead_marketing_converted_epc',
        name: lm.company_name || lm.contact_person || 'Converted EPC Partner',
        contactPerson: lm.contact_person || lm.company_name || 'Partner',
        phone: rawPh,
        email: em,
        state: resolved.state || lm.state_name || 'Not Specified',
        district: resolved.district || lm.district_name || '',
        cluster: clusterName,
        cluster_code: lm.cluster_code || resolved.cluster_code || '',
        warehouse: resolvedWh?.warehouse_name || '',
        warehouse_name: resolvedWh?.warehouse_name || '',
        warehouse_code: resolvedWh?.warehouse_code || '',
        warehouse_id: resolvedWh?._id || '',
        gstin: lm.gst_number || null,
        lifetimeOrders: ordersCount,
        lastActive: 'Converted EPC',
        whatsappOptIn: Boolean(ph.length >= 10 && !isUnsub),
        emailVerified: Boolean(em && !isUnsub),
        isUnsubscribed: isUnsub,
        isVerifiedFlag: Boolean(lm.milestones?.epc_registered?.gst_verified === true),
        epc_subtype: lm.epc_type || '',
        group_ids: lm.group_ids || [],
        group_names: lm.group_names || lm.subgroup_names || [],
        subgroup_names: lm.subgroup_names || [],
        kit_capacity_kw: lm.kit_capacity_kw || null
      });
    }

    // Strict deduplication by normalized phone or email
    const seenMap = new Map();
    for (const item of combined) {
      const ph = String(item.phone || '').replace(/\D/g, '').slice(-10);
      const em = String(item.email || '').toLowerCase().trim();
      const key = ph || em || String(item._id);
      if (!seenMap.has(key)) {
        const type = classifyEpcPartner({
          gstin: item.gstin,
          lifetimeOrders: item.lifetimeOrders,
          is_verified: item.isVerifiedFlag
        });
        seenMap.set(key, { ...item, type });
      }
    }

    const fullList = Array.from(seenMap.values());
    const buyerEpcs = fullList.filter((i) => i.type === 'Buyer EPC').length;
    const verifiedEpcs = fullList.filter((i) => i.type === 'Verified EPC').length;
    const registeredEpcs = fullList.filter((i) => i.type === 'Registered EPC').length;
    const eligibleEpcs = fullList.filter((i) => !i.isUnsubscribed).length;
    const totalKitsOrdered = fullList.reduce((acc, i) => acc + (Number(i.lifetimeOrders) || 0), 0);

    const clusterMap = new Map();
    for (const item of fullList) {
      const cName = item.cluster || 'Unmapped';
      if (!clusterMap.has(cName)) {
        clusterMap.set(cName, {
          name: cName,
          state: item.state || '',
          warehouse: item.warehouse || '',
          buyer_epcs: 0,
          verified_epcs: 0,
          registered_epcs: 0,
          total_epcs: 0,
          total_orders: 0,
        });
      }
      const cObj = clusterMap.get(cName);
      cObj.total_epcs++;
      cObj.total_orders += Number(item.lifetimeOrders) || 0;
      if (item.type === 'Buyer EPC') cObj.buyer_epcs++;
      else if (item.type === 'Verified EPC') cObj.verified_epcs++;
      else cObj.registered_epcs++;
    }

    const clusterSummary = Array.from(clusterMap.values()).map((c) => {
      let dominant = 'Registered EPC';
      if (c.buyer_epcs >= c.verified_epcs && c.buyer_epcs >= c.registered_epcs) dominant = 'Buyer EPC';
      else if (c.verified_epcs >= c.registered_epcs) dominant = 'Verified EPC';
      return { ...c, dominant_type: dominant };
    });

    const stats = {
      total_epc_database: fullList.length,
      unique_eligible_epcs: eligibleEpcs,
      unsubscribed_epcs: fullList.length - eligibleEpcs,
      buyer_epcs: buyerEpcs,
      verified_epcs: verifiedEpcs,
      registered_epcs: registeredEpcs,
      lifetime_kits_ordered: totalKitsOrdered,
      active_clusters_count: clusterSummary.length,
      active_states_count: new Set(fullList.map((i) => i.state).filter((s) => s && s !== 'Not Specified')).size
    };

    const snapshot = { fullList, stats, clusters: clusterSummary, warehouses: activeWarehousesSummary };
    audienceListSnapshotCache.set('snapshot', snapshot);
    return snapshot;
      })().finally(() => {
        audienceListInFlight = null;
      });

      audienceListInFlight = promise;
      return promise;
    };

    const { fullList, stats, clusters: clusterSummary, warehouses: activeWarehousesSummary } = await loadAudienceSnapshot();
    let filteredList = include_unsubscribed === 'true' ? fullList : fullList.filter((i) => !i.isUnsubscribed);

    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      filteredList = filteredList.filter(
        (item) =>
          (item.name || '').toLowerCase().includes(q) ||
          (item.contactPerson || '').toLowerCase().includes(q) ||
          (item.phone || '').includes(q) ||
          (item.email || '').toLowerCase().includes(q) ||
          (item.gstin || '').toLowerCase().includes(q)
      );
    }

    if (epc_type && epc_type !== 'ALL') {
      filteredList = filteredList.filter((item) => item.type === epc_type);
    }
    if (epc_subtype && epc_subtype !== 'ALL') {
      const subTarget = String(epc_subtype).toLowerCase().trim();
      filteredList = filteredList.filter((item) => (item.epc_subtype || '').toLowerCase().trim() === subTarget);
    }
    if (state && state !== 'ALL') {
      const stTok = cleanStateToken(state);
      filteredList = filteredList.filter(
        (item) => (item.state || '').toLowerCase() === state.toLowerCase() || (stTok && cleanStateToken(item.state) === stTok)
      );
    }
    if (cluster && cluster !== 'ALL') {
      const cTok = cleanGeoToken(cluster);
      filteredList = filteredList.filter(
        (item) => (item.cluster || '').toLowerCase().includes(cluster.toLowerCase()) || (cTok && cleanGeoToken(item.cluster) === cTok)
      );
    }
    if (district && district !== 'ALL') {
      const dTok = cleanGeoToken(district);
      filteredList = filteredList.filter(
        (item) => (item.district || '').toLowerCase().includes(district.toLowerCase()) || (dTok && cleanGeoToken(item.district) === dTok)
      );
    }
    if (groupTokens.size > 0) {
      filteredList = filteredList.filter((item) => matchesGroupTokens(item, groupTokens));
    }
    if (warehouse && warehouse !== 'ALL') {
      const whTarget = String(warehouse).toLowerCase().trim();
      filteredList = filteredList.filter((item) => {
        const wName = (item.warehouse_name || item.warehouse || '').toLowerCase();
        const wCode = (item.warehouse_code || '').toLowerCase();
        const wId = (item.warehouse_id || '').toLowerCase();
        return wId === whTarget || wCode === whTarget || wName === whTarget || wName.includes(whTarget);
      });
    }

    res.json({
      success: true,
      audiences: (() => {
        const pageNum = parseInt(req.query.page, 10);
        const limitNum = parseInt(req.query.limit, 10);
        if (pageNum > 0 && limitNum > 0) {
          const start = (pageNum - 1) * limitNum;
          return filteredList.slice(start, start + limitNum);
        }
        return filteredList;
      })(),
      total: filteredList.length,
      stats,
      clusters: clusterSummary,
      warehouses: activeWarehousesSummary || []
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 10. Dynamic Bulk Lead Import to MongoDB (Zero In-Memory Dummy Data + Option B Duplicates) ──
const importDynamicCsvLeads = async (req, res) => {
  try {
    const { leads = [], default_settings = {} } = req.body;
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, message: 'No lead rows provided for import.' });
    }
    if (!WebsiteEpcLead) {
      return res.status(500).json({ success: false, message: 'WebsiteEpcLead database model unavailable.' });
    }

    const batchPhones = [];
    const batchEmails = [];
    for (const raw of leads) {
      const p10 = String(raw.mobile_number || raw.phone || raw.mobile || raw.whatsapp || raw.whatsapp_number || '').replace(/\D/g, '').slice(-10);
      const em = raw.email ? String(raw.email).trim().toLowerCase() : '';
      if (p10.length === 10) batchPhones.push(p10);
      if (em && em.includes('@')) batchEmails.push(em);
    }

    const existingLeadPhoneSet = new Set();
    const existingLeadEmailSet = new Set();
    const existingAccPhoneSet = new Set();
    const existingAccEmailSet = new Set();

    if (batchPhones.length > 0 || batchEmails.length > 0) {
      const leadOr = [];
      if (batchPhones.length > 0) leadOr.push({ phone: { $in: batchPhones } }, { mobile_number: { $in: batchPhones } });
      if (batchEmails.length > 0) leadOr.push({ email: { $in: batchEmails } });

      const [existingLeads, existingEpcs] = await Promise.all([
        leadOr.length > 0 ? WebsiteEpcLead.find({ deleted_at: null, $or: leadOr }).select('phone mobile_number email').lean() : [],
        EpcAccount
          ? EpcAccount.find({
            deleted_at: null,
            $or: [
              ...(batchPhones.length > 0 ? [{ whatsapp: { $in: batchPhones } }, { phone: { $in: batchPhones } }] : []),
              ...(batchEmails.length > 0 ? [{ email: { $in: batchEmails } }] : []),
            ]
          }).select('whatsapp phone email').lean()
          : [],
      ]);

      for (const l of existingLeads) {
        const p10 = String(l.mobile_number || l.phone || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10) existingLeadPhoneSet.add(p10);
        if (l.email) existingLeadEmailSet.add(String(l.email).toLowerCase());
      }
      for (const a of existingEpcs) {
        const p10 = String(a.whatsapp || a.phone || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10) existingAccPhoneSet.add(p10);
        if (a.email) existingAccEmailSet.add(String(a.email).toLowerCase());
      }
    }

    const { createGroupAssignmentResolver } = require('../services/groupCatalog.service');
    const [geoResolver, resolveGroups] = await Promise.all([
      buildGeoAndClusterResolver().catch(() => null),
      createGroupAssignmentResolver(),
    ]);
    const reqFieldsArr = Array.isArray(default_settings.required_fields) && default_settings.required_fields.length > 0
      ? default_settings.required_fields
      : ['company_name', 'mobile_number', 'state_name'];
    const reqSet = new Set(reqFieldsArr);

    let importedCount = 0;
    let duplicatesSkipped = 0;
    let skippedInvalid = 0;
    let buyerCount = 0;
    let verifiedCount = 0;
    let registeredCount = 0;
    const skippedDetails = [];
    const seenPhones = new Set();
    const seenEmails = new Set();
    const clusterSummary = {};
    const stateSummary = {};
    const year = new Date().getFullYear();
    const docsToInsert = [];

    for (let idx = 0; idx < leads.length; idx++) {
      const raw = leads[idx] || {};
      const name = String(raw.company_name || raw.name || raw.firm_name || '').trim();
      const contactPerson = String(raw.contact_person || raw.contactPerson || raw.person || name).trim();
      const rawPhoneInput = String(raw.mobile_number || raw.phone || raw.mobile || raw.whatsapp || raw.whatsapp_number || '').trim();
      const phoneCheck = validateLeadPhone(rawPhoneInput, { country: 'india' });
      const phone10 = phoneCheck.valid ? phoneCheck.phone10 : '';
      const emailCheck = validateLeadEmail(raw.email);
      const email = emailCheck.valid ? emailCheck.email : '';

      const rawState = String(raw.state_name || raw.state || default_settings.default_state || '').trim();
      const rawDistrict = String(raw.district_name || raw.district || raw.cluster || default_settings.default_district || default_settings.default_cluster || '').trim();
      const rawCluster = String(raw.cluster_name || raw.cluster || default_settings.default_cluster || '').trim();

      const resolvedGeo = geoResolver
        ? geoResolver.resolve({ stateName: rawState, districtName: rawDistrict, clusterName: rawCluster })
        : { state_id: null, state: rawState, district_id: null, district: rawDistrict, cluster_id: null, cluster_name: rawCluster, cluster_code: '' };
      const finalState = resolvedGeo.state || rawState;
      const finalDistrict = resolvedGeo.district || rawDistrict;
      const finalClusterName = resolvedGeo.cluster_name || rawCluster || null;

      let invalidReason = '';
      if (!name && !phone10 && !email && emailCheck.isEmpty && phoneCheck.isEmpty) {
        invalidReason = 'Empty row (missing Name, Phone & Email)';
      } else if (reqSet.has('company_name') && !name) {
        invalidReason = 'Missing required Company / Firm Name';
      } else if (reqSet.has('mobile_number') && !phone10) {
        invalidReason = phoneCheck.reason || 'Missing required 10-digit Mobile Number';
      } else if (!phoneCheck.isEmpty && !phoneCheck.valid) {
        invalidReason = phoneCheck.reason || 'Invalid / fake Mobile Number';
      } else if (reqSet.has('email') && !email) {
        invalidReason = emailCheck.reason || 'Missing or invalid Email Address';
      } else if (!emailCheck.isEmpty && !emailCheck.valid) {
        invalidReason = emailCheck.reason || 'Invalid / fake Email Address';
      } else if (reqSet.has('state_name') && !finalState) {
        invalidReason = 'Missing required State (no state/district match or Default State)';
      } else if (reqSet.has('district_name') && !finalDistrict) {
        invalidReason = 'Missing required District / City';
      }

      if (invalidReason) {
        skippedInvalid++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: idx + 1,
            name: name || `Row ${idx + 1}`,
            phone: phone10 || rawPhoneInput,
            email: email || emailCheck.email,
            reason: invalidReason,
          });
        }
        continue;
      }

      if ((phone10 && existingAccPhoneSet.has(phone10)) || (email && existingAccEmailSet.has(email))) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({ row_number: idx + 1, name, phone: phone10, email, reason: 'Already registered Platform EPC' });
        }
        continue;
      }
      if ((phone10 && existingLeadPhoneSet.has(phone10)) || (email && existingLeadEmailSet.has(email))) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({ row_number: idx + 1, name, phone: phone10, email, reason: 'Already exists in Website / Audience Leads' });
        }
        continue;
      }
      if ((phone10 && seenPhones.has(phone10)) || (email && seenEmails.has(email))) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({ row_number: idx + 1, name, phone: phone10, email, reason: 'Duplicate entry in same uploaded file' });
        }
        continue;
      }

      if (phone10) seenPhones.add(phone10);
      if (email) seenEmails.add(email);

      const gstin = raw.gst_number || raw.gstin || raw.gst ? String(raw.gst_number || raw.gstin || raw.gst).trim().toUpperCase() : null;
      const lifetimeOrders = Number(raw.lifetime_orders || raw.lifetimeOrders || raw.orders || 0);
      const explicitType = String(raw.epc_type || default_settings.default_epc_type || '').trim();
      const type = explicitType || classifyEpcPartner({ gstin, lifetimeOrders });

      if (type === 'Buyer EPC') buyerCount++;
      else if (type === 'Verified EPC') verifiedCount++;
      else registeredCount++;

      const leadSource = String(raw.lead_source || raw.source || default_settings.default_lead_source || 'audience_dynamic_import').trim();
      const rowGroupText = String(raw.group || raw.group_name || raw.kit_group || raw.groups || '').trim();
      const groupMeta = await resolveGroups({
        defaultGroupIds: default_settings.default_group_ids || (default_settings.default_group_id ? [default_settings.default_group_id] : []),
        defaultGroupNames: default_settings.default_group_names || (default_settings.default_group_name ? [default_settings.default_group_name] : []),
        rowGroupText
      });

      docsToInsert.push({
        lead_id: `IMP-${year}-${Date.now().toString().slice(-4)}${Math.floor(1000 + Math.random() * 9000)}-${idx}`,
        name: name || email || phone10,
        company_name: name || email || phone10,
        contact_person: contactPerson || name || email || phone10,
        phone: phone10 || null,
        mobile_number: phone10 || null,
        email: email || null,
        state_id: resolvedGeo.state_id || null,
        state_name: finalState || '',
        district_id: resolvedGeo.district_id || null,
        district_name: finalDistrict || null,
        cluster_id: resolvedGeo.cluster_id || null,
        cluster_name: finalClusterName,
        cluster_code: resolvedGeo.cluster_code || null,
        pincode: raw.pincode ? String(raw.pincode).replace(/\D/g, '').slice(0, 6) || null : null,
        address_line: raw.address_line ? String(raw.address_line).trim() : null,
        project_type: raw.interested_products || 'Bulk Solar Combo Kits',
        interested_products: raw.interested_products || null,
        follow_up_date: raw.follow_up_date || null,
        remarks: raw.remarks || default_settings.default_remarks || null,
        gst_number: gstin,
        gst_verification_status: gstin ? 'verified_admin' : 'unverified',
        epc_type: type,
        group_ids: groupMeta.group_ids,
        group_names: groupMeta.group_names,
        kit_capacity_kw: groupMeta.kit_capacity_kw,
        lifetime_orders: lifetimeOrders,
        status: 'new',
        lead_status: 'New',
        lead_source: leadSource,
        source: leadSource,
        source_panel: 'epc_marketing',
        marketing_consent: raw.marketing_consent !== false,
        custom_attributes: raw.custom_attributes || raw.customFields || raw.custom_fields || {},
      });

      if (finalState) stateSummary[finalState] = (stateSummary[finalState] || 0) + 1;
      if (finalClusterName) clusterSummary[finalClusterName] = (clusterSummary[finalClusterName] || 0) + 1;
      importedCount++;
    }

    if (docsToInsert.length > 0) {
      for (let i = 0; i < docsToInsert.length; i += 500) {
        await WebsiteEpcLead.insertMany(docsToInsert.slice(i, i + 500), { ordered: false });
      }
      invalidateAudiencePreviewCache();
      segmentGroupsController.invalidateLeadSourcesCache?.();
    }

    res.json({
      success: importedCount > 0 || duplicatesSkipped > 0,
      message: `Imported ${importedCount} lead(s) to MongoDB across States & Clusters. Skipped ${duplicatesSkipped} duplicate(s) and ${skippedInvalid} invalid row(s).`,
      count: importedCount,
      imported_count: importedCount,
      importedCount,
      duplicates_skipped: duplicatesSkipped,
      skipped_invalid: skippedInvalid,
      cluster_summary: clusterSummary,
      state_summary: stateSummary,
      skipped_details: skippedDetails,
      breakdown: {
        buyer_epcs: buyerCount,
        verified_epcs: verifiedCount,
        registered_epcs: registeredCount,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 10B. Audience Custom Filter Segments CRUD (MarketingAudienceSegment) ──
const getAudienceSegments = async (req, res) => {
  try {
    const segments = await MarketingAudienceSegment.find({ is_active: true }).sort({ created_at: -1 }).lean();
    res.json({ success: true, data: segments });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createAudienceSegment = async (req, res) => {
  try {
    const { name, description = '', filters = {} } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Segment name is required.' });
    }
    const preview = await audienceService.resolveAudience({ ...filters, require_consent: Boolean(filters.require_consent) });
    const segment = await MarketingAudienceSegment.create({
      name: String(name).trim(),
      description,
      filters,
      cached_count: preview.total_eligible,
      last_computed_at: new Date(),
      created_by: req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id)) ? req.user.id : null
    });
    invalidateAudiencePreviewCache();
    res.status(201).json({ success: true, data: segment });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const updateAudienceSegment = async (req, res) => {
  try {
    const { name, description, filters } = req.body;
    const updateSet = {};
    if (name !== undefined) updateSet.name = name;
    if (description !== undefined) updateSet.description = description;
    if (filters !== undefined) {
      updateSet.filters = filters;
      const preview = await audienceService.resolveAudience({ ...filters, require_consent: Boolean(filters.require_consent) });
      updateSet.cached_count = preview.total_eligible;
      updateSet.last_computed_at = new Date();
    }
    const segment = await MarketingAudienceSegment.findByIdAndUpdate(req.params.id, { $set: updateSet }, { new: true });
    if (!segment) return res.status(404).json({ success: false, message: 'Segment not found' });
    invalidateAudiencePreviewCache();
    res.json({ success: true, data: segment });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deleteAudienceSegment = async (req, res) => {
  try {
    const deleted = await MarketingAudienceSegment.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Segment not found' });
    invalidateAudiencePreviewCache();
    res.json({ success: true, message: 'Segment deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 11. Clusters Summary ───────────────────────────────────────────────────
const getAudienceClustersSummary = async (req, res) => {
  try {
    return getAudienceList(req, res);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 12. Campaign-Only Seasonal Coupons (Backed by OfferMaster, Hidden from Main Store) ──
const HIDDEN_CAMPAIGN_DISPLAY_SETTINGS = {
  display_outside_login: false,
  display_inside_epc_login: false,
  display_as_banner: false,
  display_in_coupon_listing: false
};

const getCouponCatalogOptions = async (req, res) => {
  try {
    const [states, clusters, warehouses, warehouseMappings, kitsIndia, kitsCore, variantDocs] = await Promise.all([
      getIndiaStates().catch(() => []),
      FranchiseeCluster.find({ deleted_at: null, is_active: { $ne: false } })
        .select('_id cluster_name cluster_code state_id state_name district_names status')
        .sort({ cluster_name: 1 })
        .lean()
        .catch(() => []),
      CompanyWarehouse.find({ deleted_at: null, is_active: true })
        .select('_id warehouse_name warehouse_code warehouse_type level_1 level_2 address status_code is_active')
        .sort({ warehouse_name: 1 })
        .lean()
        .catch(() => []),
      WarehouseClusterMapping.find({ deleted_at: null, status: { $ne: 'Inactive' } })
        .select('warehouse_id warehouse_code warehouse_name states state_ids franchise_clusters status')
        .lean()
        .catch(() => []),
      WarehouseComboKit.find({ deleted_at: null, is_active: { $ne: false } })
        .select('_id name capacity capacity_kw description selling_price_cached base_price_cached loose_order_quantities order_quantities state_id cluster_id warehouse_id kit_type system_type')
        .sort({ name: 1 })
        .limit(400)
        .lean()
        .catch(() => []),
      CoreWarehouseComboKit
        ? CoreWarehouseComboKit.find({ deleted_at: null, is_active: { $ne: false } })
            .select('_id name capacity capacity_kw description selling_price_cached base_price_cached loose_order_quantities order_quantities state_id cluster_id warehouse_id kit_type system_type')
            .sort({ name: 1 })
            .limit(400)
            .lean()
            .catch(() => [])
        : Promise.resolve([]),
      ComboKitVariant
        ? ComboKitVariant.find({ deleted_at: null, is_active: { $ne: false } })
            .select('_id variants')
            .lean()
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const mapByWh = new Map();
    (warehouseMappings || []).forEach((m) => {
      if (!m?.warehouse_id) return;
      const k = String(m.warehouse_id);
      if (!mapByWh.has(k)) mapByWh.set(k, { state_ids: new Set(), state_names: new Set(), cluster_ids: new Set() });
      const entry = mapByWh.get(k);
      (m.state_ids || []).forEach((sid) => sid && entry.state_ids.add(String(sid)));
      (m.states || []).forEach((sn) => sn && entry.state_names.add(String(sn).trim()));
      (m.franchise_clusters || []).forEach((fc) => {
        const cid = typeof fc === 'object' ? (fc?.cluster_id || fc?._id) : fc;
        if (cid) entry.cluster_ids.add(String(cid));
      });
    });

    const enrichedWarehouses = (warehouses || []).map((w) => {
      const m = mapByWh.get(String(w._id));
      const stIds = m ? Array.from(m.state_ids) : (w.level_1 ? [String(w.level_1)] : []);
      if (w.level_1 && !stIds.includes(String(w.level_1))) stIds.push(String(w.level_1));
      return {
        _id: String(w._id),
        id: String(w._id),
        warehouse_name: w.warehouse_name || w.warehouse_code,
        warehouse_code: w.warehouse_code || '',
        warehouse_type: w.warehouse_type || 'company',
        state_id: w.level_1 ? String(w.level_1) : null,
        state_ids: stIds,
        state_names: m ? Array.from(m.state_names) : [],
        cluster_ids: m ? Array.from(m.cluster_ids) : []
      };
    });

    const kitsMap = new Map();
    [...(kitsCore || []), ...(kitsIndia || [])].forEach((k) => {
      if (!k?._id) return;
      const id = String(k._id);
      const oq = Array.isArray(k.order_quantities) ? k.order_quantities : [];
      const lq = Array.isArray(k.loose_order_quantities) ? k.loose_order_quantities : [];
      kitsMap.set(id, {
        _id: id,
        id,
        name: k.name || 'Solar Combo Kit',
        capacity: k.capacity_kw || k.capacity || '',
        kit_type: k.kit_type || k.system_type || '',
        base_price: Number(k.selling_price_cached || k.base_price_cached || 0),
        state_id: k.state_id ? String(k.state_id) : null,
        cluster_id: k.cluster_id ? String(k.cluster_id) : null,
        warehouse_id: k.warehouse_id ? String(k.warehouse_id) : null,
        order_quantities: oq,
        loose_moq: lq[0] ?? oq[0] ?? null,
        bulk_po_quantities: oq.slice(1)
      });
    });

    const variants = [];
    (variantDocs || []).forEach((doc) => {
      (doc.variants || []).forEach((v) => {
        if (!v || v.is_active === false || !v._id) return;
        variants.push({
          _id: String(v._id),
          id: String(v._id),
          parent_doc_id: String(doc._id),
          combo_kit_id: v.combo_kit_id ? String(v.combo_kit_id) : null,
          variant_code: v.variant_code || '',
          name: v.name || 'Variant',
          color: v.color || '',
          capacity_kw: v.capacity_kw || null,
          additional_price: Number(v.additional_price || 0),
          worth_price: Number(v.worth_price || 0),
          warehouse_ids: (v.warehouse_ids || []).map(String),
          cluster_ids: (v.cluster_ids || []).map(String)
        });
      });
    });

    res.json({
      success: true,
      data: {
        states: (states || []).map((s) => ({ _id: String(s._id || s.id), id: String(s._id || s.id), name: s.name })),
        warehouses: enrichedWarehouses,
        clusters: (clusters || []).map((c) => ({
          _id: String(c._id),
          id: String(c._id),
          cluster_name: c.cluster_name,
          cluster_code: c.cluster_code || '',
          state_id: c.state_id ? String(c.state_id) : null,
          state_name: c.state_name || '',
          district_names: c.district_names || []
        })),
        kits: Array.from(kitsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
        variants
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const toValidOidList = (arr) =>
  Array.isArray(arr) ? arr.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map(String) : [];

const getCoupons = async (req, res) => {
  try {
    const requestedPanel = String(req.query?.source_panel || req.query?.panel || '').trim();
    const panelFilter = ['epc_marketing', 'lead_marketing'].includes(requestedPanel)
      ? { source_panel: requestedPanel }
      : {};
    const [offers, campaigns] = await Promise.all([
      OfferMaster.find({
        deleted_at: null,
        is_campaign_only: true,
        ...panelFilter,
        $or: [{ offer_type: 'coupon' }, { coupon_code: { $ne: null } }]
      })
        .populate('products_applicable', 'name capacity selling_price_cached')
        .sort({ created_at: -1 })
        .lean(),
      MarketingCampaign.find({ coupon_code: { $ne: null } }).select('coupon_code stats').lean()
    ]);

    const statsByCode = new Map();
    for (const c of campaigns) {
      const code = String(c.coupon_code).toUpperCase().trim();
      const prev = statsByCode.get(code) || { redemptions: 0, revenue: 0 };
      prev.redemptions += c.stats?.conversions || 0;
      prev.revenue += c.stats?.revenue_generated || 0;
      statsByCode.set(code, prev);
    }

    const enriched = offers.map((o) => {
      const code = String(o.coupon_code || '').toUpperCase().trim();
      const s = statsByCode.get(code) || { redemptions: 0, revenue: 0 };
      return {
        ...o,
        redemptions_count: s.redemptions,
        revenue_generated: s.revenue
      };
    });

    res.json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createCoupon = async (req, res) => {
  try {
    const {
      offer_name,
      coupon_code,
      discount_type = 'flat',
      discount_value,
      start_date,
      end_date,
      applicable_scope = 'all_kits',
      products_applicable = [],
      applicable_variants = [],
      applicable_warehouses = [],
      applicable_states = [],
      applicable_clusters = [],
      applicable_kit_types = [],
      applicable_capacities = [],
      cluster_id = null,
      customer_category = 'all',
      customer_type = 'all',
      order_tier = 'all',
      min_order_qty = 1,
      min_order_value = 0,
      max_discount_cap = null,
      total_usage_limit = null,
      per_user_limit = 1,
      single_use_per_epc = false,
      single_use_scope = 'per_order',
      priority = 3,
      max_qty = null,
      stackable = false,
      is_active = true,
      source_panel = 'epc_marketing'
    } = req.body;

    if (!offer_name || !coupon_code) {
      return res.status(400).json({ success: false, message: 'Offer name and coupon code are required.' });
    }
    const cleanCode = String(coupon_code).trim().toUpperCase();
    const dup = await OfferMaster.findOne({ coupon_code: cleanCode, deleted_at: null }).lean();
    if (dup) {
      return res.status(409).json({ success: false, message: `Coupon code "${cleanCode}" already exists.` });
    }

    const resolvedPanel = ['lead_marketing', 'epc_marketing'].includes(String(source_panel))
      ? String(source_panel)
      : 'epc_marketing';
    const startDt = start_date ? new Date(start_date) : new Date();
    const endDt = end_date ? new Date(end_date) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const activeFlag = Boolean(is_active);
    const statusVal = activeFlag ? (startDt > new Date() ? 'scheduled' : 'active') : 'disabled';

    const cleanProducts = toValidOidList(products_applicable);
    const cleanVariants = toValidOidList(applicable_variants);
    const cleanWarehouses = toValidOidList(applicable_warehouses);
    const cleanStates = toValidOidList(applicable_states);
    const cleanClusters = toValidOidList(applicable_clusters);
    const resolvedScope = ['all_kits', 'selected_kits', 'selected_variants'].includes(applicable_scope)
      ? applicable_scope
      : (cleanVariants.length > 0 ? 'selected_variants' : cleanProducts.length > 0 ? 'selected_kits' : 'all_kits');

    const offer = await OfferMaster.create({
      offer_name: String(offer_name).trim(),
      offer_type: 'coupon',
      discount_type: discount_type === 'percentage' ? 'percent' : discount_type,
      discount_value: Number(discount_value || 0),
      min_order_value: Number(min_order_value || 0),
      max_discount_cap: max_discount_cap ? Number(max_discount_cap) : null,
      total_usage_limit: total_usage_limit ? Number(total_usage_limit) : null,
      per_user_limit: per_user_limit ? Number(per_user_limit) : 1,
      single_use_per_epc: Boolean(single_use_per_epc),
      single_use_scope: ['none', 'per_epc_per_kit', 'per_epc_per_variant', 'per_order', 'per_offer_global', 'multiple_allowed'].includes(single_use_scope)
        ? single_use_scope
        : 'per_order',
      min_order_qty: min_order_qty ? Number(min_order_qty) : 1,
      order_tier: ['all', 'loose', 'bulk_po'].includes(order_tier) ? order_tier : 'all',
      start_date: startDt,
      end_date: endDt,
      applicable_scope: resolvedScope,
      products_applicable: cleanProducts,
      applicable_variants: cleanVariants,
      applicable_warehouses: cleanWarehouses,
      applicable_states: cleanStates,
      applicable_clusters: cleanClusters,
      applicable_kit_types: Array.isArray(applicable_kit_types) ? applicable_kit_types.map((v) => String(v).trim()).filter(Boolean) : [],
      applicable_capacities: Array.isArray(applicable_capacities) ? applicable_capacities.map((v) => String(v).trim()).filter(Boolean) : [],
      customer_category,
      customer_type: customer_type || 'all',
      coupon_code: cleanCode,
      source_panel: resolvedPanel,
      is_campaign_only: true,
      display_settings: HIDDEN_CAMPAIGN_DISPLAY_SETTINGS,
      cluster_id: (cluster_id && mongoose.Types.ObjectId.isValid(String(cluster_id)) ? cluster_id : null) || cleanClusters[0] || null,
      priority: Number(priority || 3),
      stackable: Boolean(stackable),
      is_active: activeFlag,
      status: statusVal,
      max_qty: max_qty ? Number(max_qty) : null
    });

    marketingResourcesCache.flushAll();
    syncVersion.bump('coupons');
    res.status(201).json({ success: true, data: offer });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const updateCoupon = async (req, res) => {
  try {
    const existing = await OfferMaster.findOne({ _id: req.params.id, deleted_at: null }).lean();
    if (!existing) return res.status(404).json({ success: false, message: 'Coupon offer not found' });
    if (existing.source_panel === 'admin_store' && !existing.is_campaign_only) {
      return res.status(403).json({ success: false, message: 'Store coupons can only be edited from Admin Panel Offers.' });
    }

    const payload = { ...req.body };
    if (payload.coupon_code) payload.coupon_code = String(payload.coupon_code).trim().toUpperCase();
    if (payload.discount_type === 'percentage') payload.discount_type = 'percent';
    if (payload.products_applicable) payload.products_applicable = toValidOidList(payload.products_applicable);
    if (payload.applicable_variants) payload.applicable_variants = toValidOidList(payload.applicable_variants);
    if (payload.applicable_warehouses) payload.applicable_warehouses = toValidOidList(payload.applicable_warehouses);
    if (payload.applicable_states) payload.applicable_states = toValidOidList(payload.applicable_states);
    if (payload.applicable_clusters) {
      payload.applicable_clusters = toValidOidList(payload.applicable_clusters);
      if (!payload.cluster_id && payload.applicable_clusters.length > 0) {
        payload.cluster_id = payload.applicable_clusters[0];
      }
    }
    // Always keep marketing coupons strictly campaign-only & hidden from main store
    payload.is_campaign_only = true;
    if (payload.source_panel && !['lead_marketing', 'epc_marketing'].includes(String(payload.source_panel))) {
      delete payload.source_panel;
    }
    payload.display_settings = HIDDEN_CAMPAIGN_DISPLAY_SETTINGS;
    if (payload.is_active !== undefined) {
      const startDt = payload.start_date ? new Date(payload.start_date) : existing.start_date;
      payload.status = payload.is_active
        ? (startDt && new Date(startDt) > new Date() ? 'scheduled' : 'active')
        : 'disabled';
    }

    const offer = await OfferMaster.findOneAndUpdate(
      { _id: req.params.id, deleted_at: null },
      { $set: payload },
      { new: true }
    );
    marketingResourcesCache.flushAll();
    syncVersion.bump('coupons');
    res.json({ success: true, data: offer });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const toggleCoupon = async (req, res) => {
  try {
    const offer = await OfferMaster.findOne({ _id: req.params.id, deleted_at: null });
    if (!offer) return res.status(404).json({ success: false, message: 'Coupon offer not found' });
    if (offer.source_panel === 'admin_store' && !offer.is_campaign_only) {
      return res.status(403).json({ success: false, message: 'Store coupons can only be toggled from Admin Panel Offers.' });
    }
    offer.is_active = !offer.is_active;
    offer.status = offer.is_active
      ? (offer.start_date && new Date(offer.start_date) > new Date() ? 'scheduled' : 'active')
      : 'disabled';
    offer.is_campaign_only = true;
    offer.display_settings = HIDDEN_CAMPAIGN_DISPLAY_SETTINGS;
    await offer.save();
    marketingResourcesCache.flushAll();
    syncVersion.bump('coupons');
    res.json({ success: true, data: offer });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteCoupon = async (req, res) => {
  try {
    const offer = await OfferMaster.findOneAndUpdate(
      { _id: req.params.id, deleted_at: null, is_campaign_only: true },
      { $set: { deleted_at: new Date(), is_active: false, status: 'disabled' } },
      { new: true }
    );
    if (!offer) return res.status(404).json({ success: false, message: 'Campaign coupon offer not found' });
    marketingResourcesCache.flushAll();
    syncVersion.bump('coupons');
    res.json({ success: true, message: 'Coupon deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 13. Cloudinary Media Upload Handler ────────────────────────────────────
const uploadMarketingMedia = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No media file uploaded.' });
    }
    const uploadedFile = req.files[0];
    return res.json({
      success: true,
      url: uploadedFile.path,
      public_id: uploadedFile.filename,
      original_name: uploadedFile.originalname,
      size: uploadedFile.size
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Discover dynamic group title, uploaded CSV/Excel fields, fill rates, and sample rows
 * for optional personalization in Email & WhatsApp templates and Campaign Wizard.
 * GET /api/marketing/dynamic-variables?panel=...&group_ids=...&group_names=...&segment_ids=...
 */
const getDynamicVariables = async (req, res) => {
  try {
    const parseList = (v) =>
      Array.isArray(v)
        ? v.map((s) => String(s || '').trim()).filter(Boolean)
        : String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

    const panel = normalizePanelKey(req.query?.panel || '');
    const groupIdsRaw = parseList(req.query?.group_ids);
    const groupNamesRaw = parseList(req.query?.group_names);
    const segmentIdsRaw = parseList(req.query?.segment_ids);
    const includeSamples = req.query?.include_samples !== 'false';

    const validGroupIds = groupIdsRaw.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
    const validSegmentIds = segmentIdsRaw.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));

    const { MarketingGroup, MarketingSegmentContact } = require('../models');

    // Load available groups & segments for selector dropdowns
    const groupScopeFilter = panel === 'lead_marketing'
      ? { deleted_at: null, scope: { $in: ['all', 'lead'] } }
      : { deleted_at: null, scope: { $in: ['all', 'epc'] } };

    const [availableGroups, availableSegments] = await Promise.all([
      MarketingGroup
        ? MarketingGroup.find(groupScopeFilter).select('_id name display_title group_type scope field_definitions last_uploaded_at').sort({ name: 1 }).lean().catch(() => [])
        : [],
      MarketingSegment.find({ deleted_at: null, status: { $ne: 'archived' } })
        .select('_id name purpose contact_count field_definitions last_uploaded_at')
        .sort({ name: 1 })
        .lean()
        .catch(() => [])
    ]);

    // Filter selected groups & segments
    const selectedGroups = availableGroups.filter((g) =>
      validGroupIds.some((id) => String(id) === String(g._id)) ||
      groupNamesRaw.some((n) => n.toLowerCase() === String(g.name || '').trim().toLowerCase())
    );
    const selectedSegments = availableSegments.filter((s) =>
      validSegmentIds.some((id) => String(id) === String(s._id))
    );

    const standardFields = [
      { key: 'name', label: 'Recipient / Company Name', role: 'name', category: 'standard' },
      { key: 'company_name', label: 'Company Name', role: 'custom', category: 'standard' },
      { key: 'contact_person', label: 'Contact Person', role: 'name', category: 'standard' },
      { key: 'phone', label: 'Phone / WhatsApp Number', role: 'phone', category: 'standard' },
      { key: 'email', label: 'Email Address', role: 'email', category: 'standard' },
      { key: 'state_name', label: 'State', role: 'state', category: 'standard' },
      { key: 'district_name', label: 'District', role: 'district', category: 'standard' },
      { key: 'cluster_name', label: 'Cluster', role: 'cluster', category: 'standard' },
      { key: 'gst_number', label: 'GST Number', role: 'custom', category: 'standard' },
      { key: 'pincode', label: 'Pincode', role: 'custom', category: 'standard' },
      { key: 'kit_capacity_kw', label: 'Kit Capacity (kW)', role: 'custom', category: 'standard' }
    ];
    const standardKeySet = new Set(standardFields.map((f) => f.key));

    const uploadedMap = new Map();
    const registerField = (key, label, role = 'custom', sampleValue = '', fillRate = 0) => {
      const slug = slugifyFieldKey(key);
      if (!slug || ['group_name', 'group_title', 'segment_name', 'subgroup_name'].includes(slug)) return;
      const prev = uploadedMap.get(slug);
      uploadedMap.set(slug, {
        key: slug,
        label: String(label || prev?.label || humanizeFieldKey(slug)).trim(),
        role: role || prev?.role || 'custom',
        sample_value: prev?.sample_value || String(sampleValue || '').trim().slice(0, 120),
        fill_rate: Math.max(Number(prev?.fill_rate || 0), Number(fillRate || 0)),
        category: standardKeySet.has(slug) ? 'standard' : 'uploaded'
      });
    };

    for (const g of selectedGroups) {
      for (const fd of Array.isArray(g.field_definitions) ? g.field_definitions : []) {
        registerField(fd.key, fd.label, fd.role, fd.sample_value, fd.fill_rate);
      }
    }
    for (const seg of selectedSegments) {
      for (const fd of Array.isArray(seg.field_definitions) ? seg.field_definitions : []) {
        registerField(fd.key, fd.label, fd.role, fd.sample_value, fd.fill_rate);
      }
    }

    const sampleRecords = [];
    const scannedRows = [];

    // Live scan up to 50 real LeadMaster docs for selected groups (covers already-uploaded groups too!)
    if ((selectedGroups.length > 0 || groupNamesRaw.length > 0 || validGroupIds.length > 0) && LeadMaster) {
      const gNames = [...new Set([...selectedGroups.map((g) => g.name), ...groupNamesRaw].filter(Boolean))];
      const gIds = [...new Set([...selectedGroups.map((g) => g._id), ...validGroupIds])];
      const orConds = [];
      if (gIds.length > 0) orConds.push({ group_ids: { $in: gIds } });
      if (gNames.length > 0) orConds.push({ group_names: { $in: gNames } });
      if (orConds.length > 0) {
        const docs = await LeadMaster.find({ deleted_at: null, is_archived: { $ne: true }, $or: orConds })
          .select('company_name contact_person mobile_number email state_name district_name cluster_name gst_number pincode kit_capacity_kw group_names subgroup_names custom_fields remarks')
          .limit(50)
          .lean()
          .catch(() => []);
        for (const doc of docs) {
          const cf = normalizeCustomFields(doc.custom_fields || {});
          const rowVals = {
            ...cf,
            group_name: (doc.group_names && doc.group_names[0]) || gNames[0] || '',
            group_title: (doc.group_names && doc.group_names[0]) || gNames[0] || '',
            subgroup_name: (doc.subgroup_names || []).join(', '),
            name: doc.company_name || doc.contact_person || 'Solar Partner',
            company_name: doc.company_name || '',
            contact_person: doc.contact_person || '',
            phone: doc.mobile_number || '',
            email: doc.email || '',
            state: doc.state_name || '',
            state_name: doc.state_name || '',
            district: doc.district_name || '',
            district_name: doc.district_name || '',
            cluster_name: doc.cluster_name || '',
            gst_number: doc.gst_number || '',
            pincode: doc.pincode || '',
            kit_capacity_kw: doc.kit_capacity_kw ?? ''
          };
          scannedRows.push(rowVals);
          if (includeSamples && sampleRecords.length < 3) {
            sampleRecords.push({
              label: rowVals.name || rowVals.company_name || `Sample ${sampleRecords.length + 1}`,
              values: rowVals
            });
          }
        }
      }
    }

    // Live scan up to 50 real MarketingSegmentContact docs for selected segments
    if (selectedSegments.length > 0 && MarketingSegmentContact) {
      const segNameById = new Map(selectedSegments.map((s) => [String(s._id), s.name]));
      const cDocs = await MarketingSegmentContact.find({
        segment_id: { $in: selectedSegments.map((s) => s._id) },
        deleted_at: null
      })
        .select('segment_id name email phone state district cluster_name kit_capacity_kw dynamic_fields')
        .limit(50)
        .lean()
        .catch(() => []);
      for (const cd of cDocs) {
        const df = normalizeCustomFields(cd.dynamic_fields || {});
        const sName = segNameById.get(String(cd.segment_id)) || '';
        const rowVals = {
          ...df,
          group_name: sName,
          group_title: sName,
          segment_name: sName,
          name: cd.name || df.name || df.company || 'Solar Partner',
          company_name: df.company_name || df.company || cd.name || '',
          contact_person: df.contact_person || cd.name || '',
          phone: cd.phone || '',
          email: cd.email || '',
          state: cd.state || df.state || '',
          state_name: cd.state || df.state || '',
          district: cd.district || df.district || '',
          district_name: cd.district || df.district || '',
          cluster_name: cd.cluster_name || df.cluster || '',
          kit_capacity_kw: cd.kit_capacity_kw ?? df.kit_capacity_kw ?? ''
        };
        scannedRows.push(rowVals);
        if (includeSamples && sampleRecords.length < 3) {
          sampleRecords.push({
            label: rowVals.name || `Sample ${sampleRecords.length + 1}`,
            values: rowVals
          });
        }
      }
    }

    // Populate fill_rate & sample_value from scanned real docs
    if (scannedRows.length > 0) {
      const keyCounts = new Map();
      const keySample = new Map();
      for (const r of scannedRows) {
        for (const [k, v] of Object.entries(r)) {
          if (['group_name', 'group_title', 'segment_name', 'subgroup_name'].includes(k)) continue;
          if (!isNonEmptyVal(v)) continue;
          const slug = slugifyFieldKey(k);
          keyCounts.set(slug, (keyCounts.get(slug) || 0) + 1);
          if (!keySample.has(slug)) keySample.set(slug, String(v).trim().slice(0, 120));
        }
      }
      for (const [slug, cnt] of keyCounts.entries()) {
        const rate = Math.round((cnt / scannedRows.length) * 100);
        registerField(slug, humanizeFieldKey(slug), 'custom', keySample.get(slug) || '', rate);
      }
    }

    const uploadedFieldsList = Array.from(uploadedMap.values()).filter((f) => !standardKeySet.has(f.key));
    const enrichedStandard = standardFields.map((sf) => {
      const seen = uploadedMap.get(sf.key);
      return {
        ...sf,
        sample_value: seen?.sample_value || (sampleRecords[0]?.values?.[sf.key] ? String(sampleRecords[0].values[sf.key]) : ''),
        fill_rate: seen?.fill_rate || 0
      };
    });

    const primaryTitle =
      selectedGroups[0]?.display_title ||
      selectedGroups[0]?.name ||
      groupNamesRaw[0] ||
      selectedSegments[0]?.name ||
      '';

    return res.json({
      success: true,
      data: {
        group_title: primaryTitle,
        selected_groups: selectedGroups.map((g) => ({ _id: g._id, name: g.name, display_title: g.display_title || g.name })),
        selected_segments: selectedSegments.map((s) => ({ _id: s._id, name: s.name })),
        available_groups: availableGroups.map((g) => ({
          _id: g._id,
          name: g.name,
          display_title: g.display_title || g.name,
          fields_count: Array.isArray(g.field_definitions) ? g.field_definitions.length : 0
        })),
        available_segments: availableSegments.map((s) => ({
          _id: s._id,
          name: s.name,
          contact_count: s.contact_count || 0,
          fields_count: Array.isArray(s.field_definitions) ? s.field_definitions.length : 0
        })),
        categories: {
          group: [
            { key: 'group_title', label: 'Group Title (Editable)', sample_value: primaryTitle || 'Campaign Title', fill_rate: 100 },
            { key: 'group_name', label: 'Group / Segment Name', sample_value: primaryTitle || 'Uploaded Group', fill_rate: 100 },
            { key: 'subgroup_name', label: 'Subgroup Name', sample_value: sampleRecords[0]?.values?.subgroup_name || '', fill_rate: 0 }
          ],
          standard: enrichedStandard,
          uploaded_fields: uploadedFieldsList,
          campaign: [
            { key: 'kit_name', label: 'Kit Name', sample_value: 'Solar Combo Kit' },
            { key: 'campaign_price', label: 'Campaign Price', sample_value: '₹1,45,000' },
            { key: 'coupon_code', label: 'Coupon Code', sample_value: 'SOLAR2026' },
            { key: 'warehouse_name', label: 'Warehouse Name', sample_value: 'Regional Warehouse' },
            { key: 'tracking_url', label: 'Tracking URL', sample_value: 'https://store.solarkits.in' },
            { key: 'unsubscribe_url', label: 'Unsubscribe URL', sample_value: 'https://api.solarkits.in/unsubscribe' }
          ]
        },
        sample_records: sampleRecords
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 14. Queue Status ───────────────────────────────────────────────────────
const getMarketingQueueStatus = async (req, res) => {
  try {
    const stats = await emailQueueService.getLiveStats();
    return res.json({ success: true, queue: stats });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const clearMarketingQueue = async (req, res) => {
  try {
    const result = emailQueueService.clearQueue();
    return res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── 15. Unsubscribe & Suppression Engine ───────────────────────────────────
const handleUnsubscribe = async (req, res) => {
  try {
    const rawEmail = req.query.email || req.body?.email;
    const rawPhone = req.query.phone || req.body?.phone;
    const campaignId = req.query.c || req.body?.campaign_id;
    const action = req.query.action || 'unsubscribe';
    const channel = req.query.channel || 'email';

    if (!rawEmail && !rawPhone) {
      return res.status(400).send(`
        <!DOCTYPE html><html><head><title>Unsubscribe | SolarKits</title></head>
        <body style="font-family: Arial, sans-serif; text-align: center; padding: 40px; background: #f8fafc;">
          <h2>Invalid Request</h2><p>No email address or phone specified.</p>
        </body></html>
      `);
    }

    const email = rawEmail ? String(rawEmail).toLowerCase().trim() : null;
    const phone = rawPhone ? String(rawPhone).trim() : null;
    const matchFilter = email ? { email } : { phone };

    if (action === 'resubscribe') {
      await MarketingUnsubscribe.updateMany(matchFilter, { $set: { is_active: false } });
      audienceService.invalidateUnsubscribeCache();
      invalidateAudiencePreviewCache();
      if (email && EpcAccount) {
        await EpcAccount.updateMany({ email }, { $set: { is_marketing_unsubscribed: false, marketing_unsubscribed_at: null } });
      }
      return res.send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Resubscribed | SolarKits India</title>
          <style>body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f1f5f9; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 15px; box-sizing: border-box; }</style>
        </head>
        <body>
          <div style="max-width: 460px; width: 100%; background: #ffffff; border-radius: 12px; padding: 35px 25px; box-shadow: 0 4px 20px rgba(0,0,0,0.06); text-align: center; border: 1px solid #e2e8f0;">
            <img src="https://res.cloudinary.com/dggmbagax/image/upload/v1795252066/solarkits/branding/solarkits_official_logo.png" width="160" style="margin-bottom: 20px;" />
            <div style="font-size: 40px; margin-bottom: 10px;">✅</div>
            <h2 style="color: #263880; margin: 0 0 10px;">Preferences Updated!</h2>
            <p style="color: #475569; font-size: 14px; line-height: 22px;"><strong>${email || phone}</strong> has been re-subscribed to SolarKits B2B offers and wholesale updates.</p>
            <a href="https://solarkits.in" style="display: inline-block; margin-top: 15px; padding: 10px 24px; background: #263880; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px;">Return to SolarKits.in</a>
          </div>
        </body>
        </html>
      `);
    }

    const ip = req.ip || req.connection?.remoteAddress || null;
    const ua = req.headers?.['user-agent'] || null;

    await MarketingUnsubscribe.findOneAndUpdate(
      matchFilter,
      {
        $set: {
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          channel,
          campaign_id: campaignId && mongoose.Types.ObjectId.isValid(campaignId) ? campaignId : null,
          source: 'email_footer_click',
          ip_address: ip,
          user_agent: ua,
          is_active: true,
          unsubscribed_at: new Date()
        }
      },
      { upsert: true, new: true }
    );

    if (email && EpcAccount) {
      await EpcAccount.updateMany({ email }, { $set: { is_marketing_unsubscribed: true, marketing_unsubscribed_at: new Date() } });
    }
    audienceService.invalidateUnsubscribeCache();
    invalidateAudiencePreviewCache();

    const resubscribeUrl = `/api/marketing/unsubscribe?${email ? `email=${encodeURIComponent(email)}` : `phone=${encodeURIComponent(phone)}`}&action=resubscribe`;

    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Unsubscribe Confirmed | SolarKits India</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
        </style>
      </head>
      <body>
        <div style="max-width: 480px; width: 100%; background: #ffffff; border-radius: 14px; padding: 40px 30px; box-shadow: 0 4px 25px rgba(15, 23, 42, 0.08); text-align: center; border: 1px solid #e2e8f0;">
          <img src="https://res.cloudinary.com/dggmbagax/image/upload/v1795252066/solarkits/branding/solarkits_official_logo.png" alt="SolarKits" width="170" style="margin-bottom: 22px;" />
          <div style="display: inline-block; width: 56px; height: 56px; line-height: 56px; border-radius: 50%; background: #fee2e2; color: #dc2626; font-size: 26px; margin-bottom: 16px;">🔕</div>
          <h2 style="color: #1e293b; margin: 0 0 10px; font-size: 22px; font-weight: 800;">You're Unsubscribed</h2>
          <p style="color: #475569; font-size: 14px; line-height: 22px; margin: 0 0 18px;">
            <strong>${email || phone}</strong> has been successfully removed from SolarKits promotional marketing lists.
          </p>
          <div style="background: #f1f5f9; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; font-size: 12px; color: #64748b; line-height: 18px; text-align: left;">
            ℹ️ Important transactional messages (order confirmations, delivery tracking, and invoices) will still be sent when you place orders.
          </div>
          <p style="font-size: 12px; color: #94a3b8; margin: 0 0 10px;">Clicked by accident?</p>
          <a href="${resubscribeUrl}" style="display: inline-block; padding: 8px 20px; background: #ffffff; color: #263880; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 700; font-size: 12px; text-decoration: none;">
            ↩ Re-subscribe to SolarKits Offers
          </a>
        </div>
      </body>
      </html>
    `);
  } catch (error) {
    res.status(500).send(`<h2>Error processing request</h2><p>${error.message}</p>`);
  }
};

const getUnsubscribedList = async (req, res) => {
  try {
    const includeInactive = req.query.include_inactive === 'true';
    const filter = includeInactive ? {} : { is_active: true };
    const list = await MarketingUnsubscribe.find(filter)
      .populate('campaign_id', 'campaign_name campaign_code')
      .sort({ unsubscribed_at: -1 })
      .lean();
    res.json({ success: true, total: list.length, unsubscribes: list });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const suppressContact = async (req, res) => {
  try {
    const { email, phone, channel = 'all', reason = 'Admin suppression' } = req.body;
    const cleanEmail = email ? String(email).toLowerCase().trim() : null;
    const cleanPhone = phone ? String(phone).trim() : null;

    if (!cleanEmail && !cleanPhone) {
      return res.status(400).json({ success: false, message: 'Email or phone number is required to suppress contact.' });
    }

    const matchFilter = cleanEmail ? { email: cleanEmail } : { phone: cleanPhone };
    const record = await MarketingUnsubscribe.findOneAndUpdate(
      matchFilter,
      {
        $set: {
          ...(cleanEmail ? { email: cleanEmail } : {}),
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          channel,
          source: 'admin_manual',
          reason,
          is_active: true,
          unsubscribed_at: new Date()
        }
      },
      { upsert: true, new: true }
    );

    if (cleanEmail && EpcAccount) {
      await EpcAccount.updateMany({ email: cleanEmail }, { $set: { is_marketing_unsubscribed: true, marketing_unsubscribed_at: new Date() } });
    }
    audienceService.invalidateUnsubscribeCache();
    invalidateAudiencePreviewCache();

    res.status(201).json({ success: true, data: record });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const resubscribeContact = async (req, res) => {
  try {
    const { id, email, phone } = req.body;
    let doc = null;
    if (id && mongoose.Types.ObjectId.isValid(String(id))) {
      doc = await MarketingUnsubscribe.findByIdAndUpdate(id, { $set: { is_active: false } }, { new: true });
    } else if (email) {
      doc = await MarketingUnsubscribe.findOneAndUpdate({ email: String(email).toLowerCase().trim() }, { $set: { is_active: false } }, { new: true });
    } else if (phone) {
      doc = await MarketingUnsubscribe.findOneAndUpdate({ phone: String(phone).trim() }, { $set: { is_active: false } }, { new: true });
    }

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Suppression record not found.' });
    }

    if (doc.email && EpcAccount) {
      await EpcAccount.updateMany({ email: doc.email }, { $set: { is_marketing_unsubscribed: false, marketing_unsubscribed_at: null } });
    }
    audienceService.invalidateUnsubscribeCache();
    invalidateAudiencePreviewCache();

    res.json({ success: true, message: 'Contact removed from suppression list.', data: doc });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const getKitDemandGeo = async (req, res) => {
  const { refresh, ...queryRest } = req.query;
  const cacheKey = `kit_demand:${JSON.stringify(queryRest)}`;
  if (refresh !== 'true') {
    const cached = marketingGeoAnalyticsCache.get(cacheKey);
    if (cached) {
      if (Date.now() - cached.fetchedAt > GEO_SWR_TTL_MS && !geoAnalyticsInFlight.has(cacheKey)) {
        const fakeRes = { json: (body) => safeBoundedSet(marketingGeoAnalyticsCache, 40, cacheKey, { body, fetchedAt: Date.now() }), status: () => ({ json: () => {} }) };
        const bg = _getKitDemandGeoCore(req, fakeRes).finally(() => geoAnalyticsInFlight.delete(cacheKey));
        geoAnalyticsInFlight.set(cacheKey, bg);
      }
      return res.json(cached.body);
    }
    if (geoAnalyticsInFlight.has(cacheKey)) {
      const body = await geoAnalyticsInFlight.get(cacheKey);
      if (body) return res.json(body);
    }
  }
  let capturedBody = null;
  const captureRes = {
    json: (body) => {
      capturedBody = body;
      if (body?.success) safeBoundedSet(marketingGeoAnalyticsCache, 40, cacheKey, { body, fetchedAt: Date.now() });
      return res.json(body);
    },
    status: (code) => ({ json: (body) => res.status(code).json(body) })
  };
  const p = _getKitDemandGeoCore(req, captureRes)
    .then(() => capturedBody)
    .finally(() => geoAnalyticsInFlight.delete(cacheKey));
  geoAnalyticsInFlight.set(cacheKey, p);
  return p;
};

const _getKitDemandGeoCore = async (req, res) => {
  try {
    const {
      industry_id = '',
      category_id = '',
      subcategory_id = '',
      kit_id = '',
      country_name = '',
      state_name = '',
      cluster_name = '',
      district_name = '',
      consent_only = '',
      epc_segment = 'all',
      interest_group = 'all',
      preference_status = 'submitted'
    } = req.query;

    const [allPrefs, allRegisteredEpcs, activeOrders, clusters, geoResolver, masterCategories, masterSubcategories] = await Promise.all([
      EpcPreference.find({ deleted_at: null }).lean(),
      EpcAccount.find({ deleted_at: null })
        .select('_id name company_name email whatsapp phone country_name primary_location state_name district_name epc_type is_verified verification_status kyc_status status')
        .lean()
        .catch(() => []),
      EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] } })
        .select('epc_id buyer_phone')
        .lean()
        .catch(() => []),
      FranchiseeCluster.find({ deleted_at: null, is_active: true })
        .select('cluster_name cluster_code state_name district_names')
        .lean()
        .catch(() => []),
      buildGeoAndClusterResolver().catch(() => null),
      ProjectCategory ? ProjectCategory.find({ deleted_at: null }).select('_id name industry_type_id').lean().catch(() => []) : [],
      ProjectSubcategory ? ProjectSubcategory.find({ deleted_at: null }).select('_id name category').lean().catch(() => []) : []
    ]);

    const catToIndustryMap = new Map();
    for (const c of masterCategories || []) {
      if (c?._id && c?.industry_type_id) {
        catToIndustryMap.set(String(c._id), String(c.industry_type_id));
      }
    }
    const subToCategoryMap = new Map();
    for (const s of masterSubcategories || []) {
      if (s?._id && s?.category) {
        subToCategoryMap.set(String(s._id), String(s.category));
      }
    }

    const buyerEpcIdSet = new Set();
    const buyerPhoneSet = new Set();
    for (const ord of activeOrders) {
      if (ord.epc_id) buyerEpcIdSet.add(String(ord.epc_id));
      const p10 = String(ord.buyer_phone || '').replace(/\D/g, '').slice(-10);
      if (p10.length >= 10) buyerPhoneSet.add(p10);
    }

    const prefByEpcId = new Map(allPrefs.map((p) => [String(p.epc_id), p]));
    const isSubmittedPref = (p) =>
      Boolean(p && (p.status === 'submitted' || (p.selected_industry_ids || []).length > 0 || (p.selected_kit_ids || []).length > 0));

    const epcMap = new Map(allRegisteredEpcs.map((e) => [String(e._id), e]));
    const countryOptionsSet = new Set();
    const countryRegisteredMap = new Map();
    for (const acc of allRegisteredEpcs) {
      const cName = (acc.primary_location?.country || acc.country_name || 'India').trim() || 'India';
      countryOptionsSet.add(cName);
      countryRegisteredMap.set(cName, (countryRegisteredMap.get(cName) || 0) + 1);
    }
    const districtToCluster = new Map();
    const districtClusterMap = {};
    for (const cl of clusters) {
      for (const dn of cl.district_names || []) {
        const key = String(dn || '').trim().toLowerCase();
        if (key) {
          districtToCluster.set(key, cl.cluster_name);
          districtClusterMap[key] = cl.cluster_name;
        }
      }
    }

    const industryOptionsMap = new Map();
    const categoryOptionsMap = new Map();
    const subcategoryOptionsMap = new Map();
    const kitOptionsMap = new Map();
    const stateOptionsSet = new Set();
    const clusterOptionsMap = new Map();
    const districtOptionsMap = new Map();

    const enriched = [];
    const submittedCountAll = allRegisteredEpcs.filter((acc) => isSubmittedPref(prefByEpcId.get(String(acc._id)))).length;

    for (const acc of allRegisteredEpcs) {
      const pref = prefByEpcId.get(String(acc._id)) || null;
      const submitted = isSubmittedPref(pref);
      if (preference_status === 'submitted' && !submitted) continue;
      if (preference_status === 'pending' && submitted) continue;

      const phone10 = String(acc.whatsapp || acc.phone || '').replace(/\D/g, '').slice(-10);
      const isBuyer = buyerEpcIdSet.has(String(acc._id)) || (phone10.length >= 10 && buyerPhoneSet.has(phone10));
      const hasVerified = Boolean(
        acc.is_verified ||
        String(acc.verification_status || '').toLowerCase() === 'verified' ||
        String(acc.kyc_status || '').toLowerCase() === 'verified' ||
        String(acc.status || '').toLowerCase() === 'verified'
      );
      const seg = isBuyer ? 'buyer' : hasVerified ? 'verified' : 'registered';

      const resolved = geoResolver
        ? geoResolver.resolve({ stateName: acc.state_name || '', districtName: acc.district_name || '' })
        : { state: acc.state_name || '', district: acc.district_name || '', cluster_name: '' };

      const st = resolved.state || acc.state_name || 'Unspecified State';
      const dist = resolved.district || acc.district_name || 'Unspecified District';
      const clu =
        resolved.cluster_name ||
        districtToCluster.get(String(dist).trim().toLowerCase()) ||
        'Unassigned Cluster';

      const indIds = (pref?.selected_industry_ids || []).map(String);
      const indNames = pref?.selected_industry_names || [];
      const catIds = (pref?.selected_category_ids || []).map(String);
      const catNames = pref?.selected_category_names || [];
      const subIds = (pref?.selected_subcategory_ids || []).map(String);
      const subNames = pref?.selected_subcategory_names || [];
      const kitIds = (pref?.selected_kit_ids || []).map(String);
      const kitNames = pref?.selected_kit_names || [];

      indIds.forEach((id, i) => {
        if (id && !industryOptionsMap.has(id)) {
          industryOptionsMap.set(id, { _id: id, name: indNames[i] || id });
        }
      });
      catIds.forEach((id, i) => {
        if (id && !categoryOptionsMap.has(id)) {
          categoryOptionsMap.set(id, { _id: id, name: catNames[i] || id, industry_id: catToIndustryMap.get(id) || null });
        }
      });
      subIds.forEach((id, i) => {
        if (id && !subcategoryOptionsMap.has(id)) {
          subcategoryOptionsMap.set(id, { _id: id, name: subNames[i] || id, category_id: subToCategoryMap.get(id) || null });
        }
      });
      kitIds.forEach((id, i) => {
        if (id && !kitOptionsMap.has(id)) {
          kitOptionsMap.set(id, { _id: id, name: kitNames[i] || id });
        }
      });

      if (st && st !== 'Unspecified State') stateOptionsSet.add(st);
      if (clu && clu !== 'Unassigned Cluster') {
        clusterOptionsMap.set(`${st}::${clu}`, { name: clu, state_name: st });
      }
      if (dist && dist !== 'Unspecified District') {
        districtOptionsMap.set(`${st}::${dist}`, { name: dist, state_name: st, cluster_name: clu });
      }

      const cName = (pref?.country_name || acc.primary_location?.country || acc.country_name || 'India').trim() || 'India';
      countryOptionsSet.add(cName);

      enriched.push({
        epc_id: String(acc._id),
        company_name: acc.company_name || acc.name || 'Solar EPC',
        contact_name: acc.name || '',
        email: (acc.email || '').trim().toLowerCase(),
        phone: acc.whatsapp || acc.phone || '',
        epc_type: acc.epc_type || '',
        epc_segment: seg,
        preference_status: submitted ? 'submitted' : 'pending',
        country_name: cName,
        state_name: st,
        district_name: dist,
        cluster_name: clu,
        email_marketing_consent: Boolean(pref?.email_marketing_consent),
        whatsapp_marketing_consent: Boolean(pref?.whatsapp_marketing_consent),
        selected_industry_ids: indIds,
        selected_industry_names: indNames,
        selected_category_ids: catIds,
        selected_category_names: catNames,
        selected_subcategory_ids: subIds,
        selected_subcategory_names: subNames,
        selected_project_type_ids: (pref?.selected_project_type_ids || []).map(String),
        selected_project_type_names: pref?.selected_project_type_names || [],
        selected_kit_ids: kitIds,
        selected_kit_names: kitNames,
        submitted_at: pref?.submitted_at || pref?.updated_at || pref?.created_at || acc.created_at
      });
    }

    const hasInterest = (r, keywords) => {
      const hay = [...r.selected_industry_names, ...r.selected_category_names, ...r.selected_kit_names]
        .join(' ')
        .toLowerCase();
      return keywords.some((kw) => hay.includes(kw));
    };

    const norm = (v) => String(v || '').trim().toLowerCase();
    const filtered = enriched.filter((r) => {
      if (industry_id && !r.selected_industry_ids.includes(String(industry_id))) return false;
      if (category_id && !r.selected_category_ids.includes(String(category_id))) return false;
      if (subcategory_id && !r.selected_subcategory_ids.includes(String(subcategory_id))) return false;
      if (kit_id && !r.selected_kit_ids.includes(String(kit_id))) return false;
      if (country_name && country_name !== 'ALL' && norm(r.country_name) !== norm(country_name)) return false;
      if (state_name && state_name !== 'ALL' && norm(r.state_name) !== norm(state_name)) return false;
      if (cluster_name && cluster_name !== 'ALL' && norm(r.cluster_name) !== norm(cluster_name)) return false;
      if (district_name && district_name !== 'ALL' && norm(r.district_name) !== norm(district_name)) return false;
      if (epc_segment && epc_segment !== 'all' && r.epc_segment !== epc_segment) return false;
      if (interest_group && interest_group !== 'all') {
        const isRes = hasInterest(r, ['residential', 'home', 'rooftop']);
        const isCom = hasInterest(r, ['commercial', 'business', 'office']);
        const isInd = hasInterest(r, ['industrial', 'factory', 'warehouse']);
        if (interest_group === 'residential' && !isRes) return false;
        if (interest_group === 'commercial' && !isCom) return false;
        if (interest_group === 'industrial' && !isInd) return false;
        if (interest_group === 'other' && (isRes || isCom || isInd)) return false;
      }
      if (['true', '1'].includes(String(consent_only).toLowerCase())) {
        if (!r.email_marketing_consent && !r.whatsapp_marketing_consent) return false;
      }
      return true;
    });

    const industryStats = new Map();
    const categoryStats = new Map();
    const subcategoryStats = new Map();
    const kitStats = new Map();
    const countryStats = new Map();
    const projectTypeStats = new Map();
    const stateStats = new Map();
    const clusterStats = new Map();
    const districtStats = new Map();

    const bumpSeg = (obj, seg) => {
      if (seg === 'buyer') obj.buyer_count = (obj.buyer_count || 0) + 1;
      else if (seg === 'verified') obj.verified_count = (obj.verified_count || 0) + 1;
      else obj.registered_count = (obj.registered_count || 0) + 1;
    };

    const bumpCount = (mapObj, key) => {
      mapObj.set(key, (mapObj.get(key) || 0) + 1);
    };
    const topEntries = (mapObj, limit = 5) =>
      Array.from(mapObj.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([name, count]) => ({ name, count }));

    for (const r of filtered) {
      r.selected_industry_ids.forEach((id, i) => {
        const name = r.selected_industry_names[i] || id;
        if (!industryStats.has(id)) {
          industryStats.set(id, { id, name, epc_count: 0, registered_count: 0, verified_count: 0, buyer_count: 0, states: new Set(), kits: new Map() });
        }
        const stObj = industryStats.get(id);
        stObj.epc_count += 1;
        bumpSeg(stObj, r.epc_segment);
        if (r.state_name !== 'Unspecified State') stObj.states.add(r.state_name);
        r.selected_kit_names.forEach((kn) => bumpCount(stObj.kits, kn));
      });

      r.selected_category_ids.forEach((id, i) => {
        const mappedIndId = catToIndustryMap.get(id) || null;
        if (industry_id && mappedIndId && mappedIndId !== String(industry_id)) return;
        const name = r.selected_category_names[i] || id;
        if (!categoryStats.has(id)) {
          categoryStats.set(id, {
            id, name,
            industry_ids: new Set(),
            epc_count: 0, registered_count: 0, verified_count: 0, buyer_count: 0,
            kits: new Map()
          });
        }
        const cObj = categoryStats.get(id);
        cObj.epc_count += 1;
        bumpSeg(cObj, r.epc_segment);
        if (mappedIndId) {
          cObj.industry_ids.add(mappedIndId);
        } else {
          r.selected_industry_ids.forEach((iid) => cObj.industry_ids.add(iid));
        }
        r.selected_kit_names.forEach((kn) => bumpCount(cObj.kits, kn));
      });

      r.selected_subcategory_ids.forEach((id, i) => {
        const mappedCatId = subToCategoryMap.get(id) || null;
        if (category_id && mappedCatId && mappedCatId !== String(category_id)) return;
        if (industry_id && mappedCatId) {
          const mappedIndId = catToIndustryMap.get(mappedCatId) || null;
          if (mappedIndId && mappedIndId !== String(industry_id)) return;
        }
        const name = r.selected_subcategory_names[i] || id;
        if (!subcategoryStats.has(id)) {
          subcategoryStats.set(id, {
            id, name,
            category_ids: new Set(),
            epc_count: 0, registered_count: 0, verified_count: 0, buyer_count: 0
          });
        }
        const subObj = subcategoryStats.get(id);
        subObj.epc_count += 1;
        bumpSeg(subObj, r.epc_segment);
        if (mappedCatId) {
          subObj.category_ids.add(mappedCatId);
        } else {
          r.selected_category_ids.forEach((cid) => subObj.category_ids.add(cid));
        }
      });

      r.selected_kit_ids.forEach((id, i) => {
        const name = r.selected_kit_names[i] || id;
        if (!kitStats.has(id)) {
          kitStats.set(id, { id, name, epc_count: 0, registered_count: 0, verified_count: 0, buyer_count: 0, states: new Map(), clusters: new Map(), industries: new Map() });
        }
        const kObj = kitStats.get(id);
        kObj.epc_count += 1;
        bumpSeg(kObj, r.epc_segment);
        if (r.state_name !== 'Unspecified State') bumpCount(kObj.states, r.state_name);
        if (r.cluster_name !== 'Unassigned Cluster') bumpCount(kObj.clusters, r.cluster_name);
        r.selected_industry_names.forEach((inm) => bumpCount(kObj.industries, inm));
      });

      if (!stateStats.has(r.state_name)) {
        stateStats.set(r.state_name, { name: r.state_name, country_name: r.country_name, epc_count: 0, registered_count: 0, verified_count: 0, buyer_count: 0, industries: new Map(), kits: new Map(), kit_ids: new Set() });
      }
      const sEntry = stateStats.get(r.state_name);
      sEntry.epc_count += 1;
      bumpSeg(sEntry, r.epc_segment);
      r.selected_industry_names.forEach((inm) => bumpCount(sEntry.industries, inm));
      r.selected_kit_names.forEach((kn) => bumpCount(sEntry.kits, kn));
      r.selected_kit_ids.forEach((kid) => sEntry.kit_ids.add(kid));

      // Country stats
      if (!countryStats.has(r.country_name)) {
        countryStats.set(r.country_name, { name: r.country_name, epc_count: 0, industries: new Map(), kits: new Map() });
      }
      const countryEntry = countryStats.get(r.country_name);
      countryEntry.epc_count += 1;
      r.selected_industry_names.forEach((inm) => bumpCount(countryEntry.industries, inm));
      r.selected_kit_names.forEach((kn) => bumpCount(countryEntry.kits, kn));

      // Project Type (Category) breakdown stats
      const ptNames = r.selected_category_names.length > 0 ? r.selected_category_names : r.selected_project_type_names;
      ptNames.forEach((ptName) => {
        const indLabel = r.selected_industry_names[0] || 'General';
        const ptKey = `${indLabel}::${ptName}::${r.country_name}::${r.state_name}`;
        if (!projectTypeStats.has(ptKey)) {
          projectTypeStats.set(ptKey, {
            industry_name: indLabel,
            project_type_name: ptName,
            country_name: r.country_name,
            state_name: r.state_name,
            epc_count: 0,
            kits: new Map(),
          });
        }
        const ptEntry = projectTypeStats.get(ptKey);
        ptEntry.epc_count += 1;
        r.selected_kit_names.forEach((kn) => bumpCount(ptEntry.kits, kn));
      });

      const clKey = `${r.state_name}::${r.cluster_name}`;
      if (!clusterStats.has(clKey)) {
        const clMaster = clusters.find((c) => norm(c.cluster_name) === norm(r.cluster_name));
        clusterStats.set(clKey, {
          name: r.cluster_name,
          state_name: r.state_name,
          district_names: clMaster?.district_names || [],
          epc_count: 0,
          registered_count: 0,
          verified_count: 0,
          buyer_count: 0,
          industries: new Map(),
          kits: new Map(),
          kit_ids: new Set()
        });
      }
      const cEntry = clusterStats.get(clKey);
      cEntry.epc_count += 1;
      bumpSeg(cEntry, r.epc_segment);
      r.selected_industry_names.forEach((inm) => bumpCount(cEntry.industries, inm));
      r.selected_kit_names.forEach((kn) => bumpCount(cEntry.kits, kn));
      r.selected_kit_ids.forEach((kid) => cEntry.kit_ids.add(kid));

      const dKey = `${r.state_name}::${r.district_name}`;
      if (!districtStats.has(dKey)) {
        districtStats.set(dKey, {
          name: r.district_name,
          state_name: r.state_name,
          cluster_name: r.cluster_name,
          epc_count: 0,
          registered_count: 0,
          verified_count: 0,
          buyer_count: 0,
          industries: new Map(),
          kits: new Map(),
          kit_ids: new Set()
        });
      }
      const dEntry = districtStats.get(dKey);
      dEntry.epc_count += 1;
      bumpSeg(dEntry, r.epc_segment);
      r.selected_industry_names.forEach((inm) => bumpCount(dEntry.industries, inm));
      r.selected_kit_names.forEach((kn) => bumpCount(dEntry.kits, kn));
      r.selected_kit_ids.forEach((kid) => dEntry.kit_ids.add(kid));
    }

    const statesList = Array.from(stateStats.values())
      .map((s) => ({
        name: s.name,
        country_name: s.country_name,
        epc_count: s.epc_count,
        registered_count: s.registered_count || 0,
        verified_count: s.verified_count || 0,
        buyer_count: s.buyer_count || 0,
        unique_leads: s.epc_count,
        top_industries: topEntries(s.industries, 4),
        top_kits: topEntries(s.kits, 4),
        kit_ids: Array.from(s.kit_ids)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const clustersList = Array.from(clusterStats.values())
      .map((c) => ({
        name: c.name,
        state_name: c.state_name,
        district_names: c.district_names,
        epc_count: c.epc_count,
        registered_count: c.registered_count || 0,
        verified_count: c.verified_count || 0,
        buyer_count: c.buyer_count || 0,
        unique_leads: c.epc_count,
        top_industries: topEntries(c.industries, 4),
        top_kits: topEntries(c.kits, 4),
        kit_ids: Array.from(c.kit_ids)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const districtsList = Array.from(districtStats.values())
      .map((d) => ({
        name: d.name,
        state_name: d.state_name,
        cluster_name: d.cluster_name,
        epc_count: d.epc_count,
        registered_count: d.registered_count || 0,
        verified_count: d.verified_count || 0,
        buyer_count: d.buyer_count || 0,
        unique_leads: d.epc_count,
        top_industries: topEntries(d.industries, 4),
        top_kits: topEntries(d.kits, 4),
        kit_ids: Array.from(d.kit_ids)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const byIndustry = Array.from(industryStats.values())
      .map((ind) => ({
        id: ind.id,
        name: ind.name,
        epc_count: ind.epc_count,
        registered_count: ind.registered_count || 0,
        verified_count: ind.verified_count || 0,
        buyer_count: ind.buyer_count || 0,
        state_count: ind.states.size,
        top_kits: topEntries(ind.kits, 4)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const byCategory = Array.from(categoryStats.values())
      .map((cat) => ({
        id: cat.id,
        name: cat.name,
        industry_ids: Array.from(cat.industry_ids),
        epc_count: cat.epc_count,
        registered_count: cat.registered_count || 0,
        verified_count: cat.verified_count || 0,
        buyer_count: cat.buyer_count || 0,
        top_kits: topEntries(cat.kits, 4)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const bySubcategory = Array.from(subcategoryStats.values())
      .map((sub) => ({
        id: sub.id,
        name: sub.name,
        category_ids: Array.from(sub.category_ids),
        epc_count: sub.epc_count,
        registered_count: sub.registered_count || 0,
        verified_count: sub.verified_count || 0,
        buyer_count: sub.buyer_count || 0
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const byKit = Array.from(kitStats.values())
      .map((k) => ({
        id: k.id,
        name: k.name,
        epc_count: k.epc_count,
        registered_count: k.registered_count || 0,
        verified_count: k.verified_count || 0,
        buyer_count: k.buyer_count || 0,
        state_count: k.states.size,
        top_states: topEntries(k.states, 4),
        top_clusters: topEntries(k.clusters, 4),
        top_industries: topEntries(k.industries, 3)
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    // Ensure every registered country appears in countriesList for Registered vs Submitted comparison
    for (const [cName] of countryRegisteredMap.entries()) {
      if (!countryStats.has(cName)) {
        countryStats.set(cName, { name: cName, epc_count: 0, industries: new Map(), kits: new Map() });
      }
    }
    const countriesList = Array.from(countryStats.values())
      .map((c) => {
        const regCount = countryRegisteredMap.get(c.name) || c.epc_count;
        return {
          name: c.name,
          epc_count: c.epc_count,
          registered_epcs: regCount,
          submitted_epcs: c.epc_count,
          pending_epcs: Math.max(0, regCount - c.epc_count),
          unique_leads: c.epc_count,
          top_industries: topEntries(c.industries, 4),
          top_kits: topEntries(c.kits, 4),
        };
      })
      .sort((a, b) => b.epc_count - a.epc_count);

    const byProjectType = Array.from(projectTypeStats.values())
      .map((p) => ({
        industry_name: p.industry_name,
        project_type_name: p.project_type_name,
        kit_types: topEntries(p.kits, 3).map((k) => k.name),
        epc_count: p.epc_count,
        country_name: p.country_name,
        state_name: p.state_name,
      }))
      .sort((a, b) => b.epc_count - a.epc_count);

    const totalRegistered = allRegisteredEpcs.length;
    const totalSubmittedAll = submittedCountAll;
    const totalIndPrefs = filtered.reduce((sum, r) => sum + (r.selected_industry_ids?.length || 0), 0);
    const totalPtPrefs = filtered.reduce(
      (sum, r) => sum + ((r.selected_category_ids?.length || 0) + (r.selected_project_type_ids?.length || 0)),
      0
    );
    const totalKitPrefs = filtered.reduce((sum, r) => sum + (r.selected_kit_ids?.length || 0), 0);

    let residentialEpcs = 0;
    let commercialEpcs = 0;
    let industrialEpcs = 0;
    let otherEpcs = 0;
    for (const r of filtered) {
      const labels = [
        ...(r.selected_category_names || []),
        ...(r.selected_industry_names || []),
      ]
        .join(' ')
        .toLowerCase();
      const hasRes = labels.includes('residential');
      const hasCom = labels.includes('commercial');
      const hasInd = labels.includes('industrial');
      if (hasRes) residentialEpcs += 1;
      if (hasCom) commercialEpcs += 1;
      if (hasInd) industrialEpcs += 1;
      if (!hasRes && !hasCom && !hasInd) otherEpcs += 1;
    }

    const segmentCounts = {
      all: filtered.length,
      registered: filtered.filter((r) => r.epc_segment === 'registered').length,
      verified: filtered.filter((r) => r.epc_segment === 'verified').length,
      buyer: filtered.filter((r) => r.epc_segment === 'buyer').length,
    };

    return res.json({
      success: true,
      data: {
        kpis: {
          total_registered_epcs: totalRegistered,
          preferences_submitted: totalSubmittedAll,
          preferences_pending: Math.max(0, totalRegistered - totalSubmittedAll),
          total_epcs_with_prefs: filtered.length,
          total_industry_preferences: totalIndPrefs,
          total_project_type_preferences: totalPtPrefs,
          total_kit_preferences: totalKitPrefs,
          residential_epcs: residentialEpcs,
          commercial_epcs: commercialEpcs,
          industrial_epcs: industrialEpcs,
          other_epcs: otherEpcs,
          segment_counts: segmentCounts,
          total_industries: byIndustry.length,
          total_kits_demanded: byKit.length,
          states_covered: statesList.filter((s) => s.name !== 'Unspecified State').length,
          clusters_covered: clustersList.filter((c) => c.name !== 'Unassigned Cluster').length,
          districts_covered: districtsList.filter((d) => d.name !== 'Unspecified District').length,
          email_consented: filtered.filter((r) => r.email_marketing_consent).length,
          whatsapp_consented: filtered.filter((r) => r.whatsapp_marketing_consent).length
        },
        filter_options: {
          industries: Array.from(industryOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
          categories: Array.from(categoryOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
          subcategories: Array.from(subcategoryOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
          kits: Array.from(kitOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
          countries: Array.from(countryOptionsSet).sort(),
          states: Array.from(stateOptionsSet).sort(),
          clusters: Array.from(clusterOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
          districts: Array.from(districtOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name))
        },
        by_industry: byIndustry,
        by_category: byCategory,
        by_subcategory: bySubcategory,
        by_kit: byKit,
        by_project_type: byProjectType,
        countries: countriesList,
        states: statesList,
        clusters: clustersList,
        districts: districtsList,
        district_cluster_map: districtClusterMap,
        epcs: filtered
      }
    });
  } catch (err) {
    console.error('[marketing.getKitDemandGeo] Error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

const requestCampaignCredits = async (req, res) => {
  try {
    const { id } = req.params;
    const campaign = await MarketingCampaign.findById(id).lean();
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }

    const stats = campaign.stats || {};
    const clicks = Number(stats.link_clicks || 0);
    const conversions = Number(stats.conversions || 0);
    const leads = Number(stats.qualified_leads || stats.form_submissions || 0);
    const sent = Number(stats.messages_sent || 0);

    await sendAdminNotification({
      title: `Priority Credit Request · ${campaign.campaign_name}`,
      message: `EPC Marketing campaign "${campaign.campaign_name}" (${campaign.campaign_code || id}) achieved strong MIS performance (${clicks} clicks, ${conversions} buyers/conversions, ${leads} leads, ${sent} emails used). Please review and allocate priority credits to EPC Marketing Panel.`,
      category: 'marketing',
      priority: 'high',
      action_url: '/admin-panel/email-management',
      metadata: {
        campaign_id: String(campaign._id),
        campaign_code: campaign.campaign_code || '',
        campaign_name: campaign.campaign_name,
        panel: 'epc_marketing',
        clicks,
        conversions,
        leads,
        messages_sent: sent
      }
    });

    return res.json({
      success: true,
      message: `Credit request notification sent to Admin for "${campaign.campaign_name}".`
    });
  } catch (err) {
    console.error('[marketing.requestCampaignCredits] Error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Live WhatsApp Quota & Usage Overview (100% real MongoDB delivery logs + Admin Top-Up ledger).
 */
let waQuotaCache = null;
let waQuotaInFlight = null;
const WA_QUOTA_TTL_MS = 60000;

const buildWhatsAppQuotaSnapshot = async (forceRefresh = false) => {
  if (!forceRefresh && waQuotaCache && Date.now() - waQuotaCache.fetchedAt < WA_QUOTA_TTL_MS) {
    return waQuotaCache.data;
  }
  if (!forceRefresh && waQuotaInFlight) {
    return waQuotaInFlight;
  }
  waQuotaInFlight = (async () => {
    const cfg = await MarketingPlatformConfig.findOneAndUpdate(
      { config_key: 'global' },
      { $setOnInsert: { config_key: 'global' } },
      { new: true, upsert: true }
    ).lean();

  const wq = cfg?.wa_quota || {};
  const now = new Date();
  const istDayStart = new Date(now.getTime() + 5.5 * 3600000);
  istDayStart.setUTCHours(0, 0, 0, 0);
  const todayStart = new Date(istDayStart.getTime() - 5.5 * 3600000);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const effectiveSince = wq.last_reset_at && new Date(wq.last_reset_at) > monthStart
    ? new Date(wq.last_reset_at)
    : monthStart;

  const [epcPeriodAgg, epcTodayCount, epcAllTimeAgg] = await Promise.all([
    MarketingDeliveryLog.aggregate([
      { $match: { channel: 'whatsapp', status: { $in: ['sent', 'delivered', 'opened', 'clicked'] }, dispatched_at: { $gte: effectiveSince } } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    MarketingDeliveryLog.countDocuments({
      channel: 'whatsapp',
      status: { $in: ['sent', 'delivered', 'opened', 'clicked'] },
      dispatched_at: { $gte: todayStart }
    }),
    MarketingDeliveryLog.aggregate([
      { $match: { channel: 'whatsapp' } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ])
  ]);

  let leadPeriodCount = 0;
  let leadTodayCount = 0;
  let leadAllTimeCount = 0;
  try {
    const { LeadCampaignRecipient } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema');
    [leadPeriodCount, leadTodayCount, leadAllTimeCount] = await Promise.all([
      LeadCampaignRecipient.countDocuments({ channel: 'whatsapp', status: { $in: ['sent', 'delivered', 'clicked', 'converted'] }, sent_at: { $gte: effectiveSince } }),
      LeadCampaignRecipient.countDocuments({ channel: 'whatsapp', status: { $in: ['sent', 'delivered', 'clicked', 'converted'] }, sent_at: { $gte: todayStart } }),
      LeadCampaignRecipient.countDocuments({ channel: 'whatsapp', status: { $in: ['sent', 'delivered', 'clicked', 'converted'] } })
    ]);
  } catch (_) {
    // Lead marketing optional
  }

  const epcPeriodTotal = epcPeriodAgg.reduce((s, r) => s + Number(r.count || 0), 0);
  const epcAllTimeSent = epcAllTimeAgg
    .filter((r) => ['sent', 'delivered', 'opened', 'clicked'].includes(r._id))
    .reduce((s, r) => s + Number(r.count || 0), 0);
  const epcDelivered = epcAllTimeAgg
    .filter((r) => ['delivered', 'opened', 'clicked'].includes(r._id))
    .reduce((s, r) => s + Number(r.count || 0), 0);
  const epcFailed = epcAllTimeAgg
    .filter((r) => r._id === 'failed')
    .reduce((s, r) => s + Number(r.count || 0), 0);

  const usedThisPeriod = epcPeriodTotal + Number(leadPeriodCount || 0);
  const usedToday = Number(epcTodayCount || 0) + Number(leadTodayCount || 0);
  const totalAllTime = epcAllTimeSent + Number(leadAllTimeCount || 0);
  const allocatedLimit = Number(wq.allocated_limit || 0);
  const remainingCredits = allocatedLimit > 0 ? Math.max(0, allocatedLimit - usedThisPeriod) : null;
  const usagePct = allocatedLimit > 0 ? Math.min(100, Math.round((usedThisPeriod / allocatedLimit) * 100)) : 0;

  const snapshot = {
    provider: 'meta_cloud_api',
    plan_name: wq.plan_name || 'Meta WhatsApp Cloud API',
    allocated_limit: allocatedLimit,
    daily_limit: Number(wq.daily_limit || 0),
    monthly_limit: Number(wq.monthly_limit || allocatedLimit || 0),
    low_quota_threshold: Number(wq.low_quota_threshold ?? 100),
    topup_url: (wq.topup_url && !/example\.com/i.test(wq.topup_url)) ? wq.topup_url : 'https://business.facebook.com/billing_hub/accounts',
    last_reset_at: wq.last_reset_at || null,
    is_panel_split_enabled: Boolean(wq.is_panel_split_enabled),
    panel_allocations: {
      epc_marketing: {
        allocated_limit: Number(wq.panel_allocations?.epc_marketing?.allocated_limit || 0),
        used_count: epcPeriodTotal
      },
      lead_marketing: {
        allocated_limit: Number(wq.panel_allocations?.lead_marketing?.allocated_limit || 0),
        used_count: Number(leadPeriodCount || 0)
      }
    },
    used_this_period: usedThisPeriod,
    used_today: usedToday,
    total_all_time: totalAllTime,
    delivered_all_time: epcDelivered,
    failed_all_time: epcFailed,
    remaining_credits: remainingCredits,
    usage_percentage: usagePct,
    is_low_quota: allocatedLimit > 0 && remainingCredits <= Number(wq.low_quota_threshold ?? 100),
    topup_history: Array.isArray(wq.topup_history) ? [...wq.topup_history].reverse().slice(0, 20) : []
  };
  waQuotaCache = { data: snapshot, fetchedAt: Date.now() };
  return snapshot;
  })().finally(() => {
    waQuotaInFlight = null;
  });
  return waQuotaInFlight;
};

const getWhatsAppQuotaOverview = async (req, res) => {
  try {
    const data = await buildWhatsAppQuotaSnapshot();
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateWhatsAppQuotaConfig = async (req, res) => {
  try {
    const {
      plan_name,
      allocated_limit,
      daily_limit,
      monthly_limit,
      low_quota_threshold,
      topup_url,
      is_panel_split_enabled,
      panel_allocations
    } = req.body || {};

    const updateSet = {};
    if (plan_name !== undefined) updateSet['wa_quota.plan_name'] = String(plan_name || 'Meta WhatsApp Cloud API').trim();
    if (allocated_limit !== undefined && allocated_limit !== '') updateSet['wa_quota.allocated_limit'] = Math.max(0, Number(allocated_limit));
    if (daily_limit !== undefined && daily_limit !== '') updateSet['wa_quota.daily_limit'] = Math.max(0, Number(daily_limit));
    if (monthly_limit !== undefined && monthly_limit !== '') updateSet['wa_quota.monthly_limit'] = Math.max(0, Number(monthly_limit));
    if (low_quota_threshold !== undefined && low_quota_threshold !== '') updateSet['wa_quota.low_quota_threshold'] = Math.max(0, Number(low_quota_threshold));
    if (topup_url !== undefined) updateSet['wa_quota.topup_url'] = String(topup_url || '').trim();
    if (is_panel_split_enabled !== undefined) updateSet['wa_quota.is_panel_split_enabled'] = Boolean(is_panel_split_enabled);
    if (panel_allocations && typeof panel_allocations === 'object') {
      updateSet['wa_quota.panel_allocations.epc_marketing.allocated_limit'] = Math.max(0, Number(panel_allocations.epc_marketing?.allocated_limit || 0));
      updateSet['wa_quota.panel_allocations.lead_marketing.allocated_limit'] = Math.max(0, Number(panel_allocations.lead_marketing?.allocated_limit || 0));
    }

    await MarketingPlatformConfig.findOneAndUpdate(
      { config_key: 'global' },
      { $set: updateSet },
      { new: true, upsert: true }
    );
    const data = await buildWhatsAppQuotaSnapshot(true);
    res.json({ success: true, message: 'WhatsApp quota settings updated.', data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const topUpWhatsAppQuota = async (req, res) => {
  try {
    const amount = Number(req.body?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive top-up credits amount required.' });
    }
    const note = String(req.body?.note || 'Admin WhatsApp Credits Top-Up').trim();
    const addedBy = String(req.user?.name || req.user?.email || 'Admin');

    await MarketingPlatformConfig.findOneAndUpdate(
      { config_key: 'global' },
      {
        $inc: { 'wa_quota.allocated_limit': amount, 'wa_quota.monthly_limit': amount },
        $push: {
          'wa_quota.topup_history': {
            amount,
            note,
            added_by: addedBy,
            added_at: new Date()
          }
        }
      },
      { new: true, upsert: true }
    );
    const data = await buildWhatsAppQuotaSnapshot(true);
    res.json({ success: true, message: `Added +${amount.toLocaleString()} WhatsApp credits.`, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const resetWhatsAppQuotaUsage = async (req, res) => {
  try {
    await MarketingPlatformConfig.findOneAndUpdate(
      { config_key: 'global' },
      { $set: { 'wa_quota.last_reset_at': new Date() } },
      { new: true, upsert: true }
    );
    const data = await buildWhatsAppQuotaSnapshot(true);
    res.json({ success: true, message: 'WhatsApp period usage counter reset.', data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Export CSV of ONLY recipients who clicked a link/CTA or performed an action in a campaign.
 */
const exportCampaignClickedCsv = async (req, res) => {
  try {
    const campaign = await MarketingCampaign.findById(req.params.id)
      .select('campaign_name campaign_code campaign_type channel tracking_short_code recipients_storage recipients')
      .lean();
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign not found.' });
    }

    const visitOr = [{ campaign_id: campaign._id }];
    if (campaign.campaign_code) visitOr.push({ utm_campaign: campaign.campaign_code });
    if (campaign.tracking_short_code) visitOr.push({ short_code: campaign.tracking_short_code });

    const [ctaVisits, deliveryClicks, externalClickedRecs] = await Promise.all([
      UtmVisit.find({
        $or: visitOr,
        is_suspected_bot_prefetch: { $ne: true }
      }).sort({ created_at: -1 }).lean(),
      MarketingDeliveryLog.find({
        campaign_id: campaign._id,
        $or: [{ status: 'clicked' }, { clicked_at: { $ne: null } }]
      }).sort({ clicked_at: -1, dispatched_at: -1 }).lean(),
      campaign.recipients_storage === 'external'
        ? MarketingCampaignRecipient.find({
          campaign_id: campaign._id,
          $or: [
            { click_count: { $gt: 0 } },
            { clicked_at: { $ne: null } },
            { status: { $in: ['clicked', 'converted', 'submitted_form'] } }
          ]
        }).lean().catch(() => [])
        : Promise.resolve([])
    ]);

    const sourceRecipients = campaign.recipients_storage === 'external'
      ? externalClickedRecs
      : (Array.isArray(campaign.recipients) ? campaign.recipients : []);

    const recipByKey = new Map();
    for (const r of sourceRecipients) {
      if (r._id) recipByKey.set(`id:${String(r._id)}`, r);
      if (r.epc_id) recipByKey.set(`epc:${String(r.epc_id)}`, r);
      if (r.email) recipByKey.set(`em:${String(r.email).toLowerCase().trim()}`, r);
      const p10 = String(r.phone || '').replace(/\D/g, '').slice(-10);
      if (p10.length === 10) recipByKey.set(`ph:${p10}`, r);
    }

    const resolveRecip = (obj = {}) => {
      if (obj.recipient_id && recipByKey.has(`id:${String(obj.recipient_id)}`)) return recipByKey.get(`id:${String(obj.recipient_id)}`);
      if (obj.epc_id && recipByKey.has(`epc:${String(obj.epc_id)}`)) return recipByKey.get(`epc:${String(obj.epc_id)}`);
      if (obj.recipient_email && recipByKey.has(`em:${String(obj.recipient_email).toLowerCase().trim()}`)) {
        return recipByKey.get(`em:${String(obj.recipient_email).toLowerCase().trim()}`);
      }
      const p10 = String(obj.recipient_phone || '').replace(/\D/g, '').slice(-10);
      if (p10.length === 10 && recipByKey.has(`ph:${p10}`)) return recipByKey.get(`ph:${p10}`);
      return null;
    };

    const rowsMap = new Map();
    const putRow = (key, row) => {
      if (!rowsMap.has(key)) rowsMap.set(key, row);
    };

    for (const r of sourceRecipients) {
      const hasCtaClicks = Array.isArray(r.cta_clicks) && r.cta_clicks.length > 0;
      if (hasCtaClicks || Number(r.click_count || 0) > 0 || r.clicked || r.clicked_at || r.status === 'clicked' || r.converted || r.replied) {
        const latestClk = hasCtaClicks ? r.cta_clicks[r.cta_clicks.length - 1] : null;
        const k = String(r._id || r.epc_id || r.email || r.phone || Math.random());
        putRow(k, {
          name: r.name || 'Solar Partner',
          company: r.company_name || r.company || '',
          email: r.email || '',
          phone: r.phone || '',
          state: r.state_name || r.state || '',
          channel: campaign.channel || 'email',
          action_type: r.converted ? 'Converted' : r.replied ? 'Replied' : latestClk?.cta_label ? 'CTA Click' : 'Clicked',
          cta_label: latestClk?.cta_label || '',
          clicked_url: latestClk?.target_url || '',
          timestamp: latestClk?.clicked_at || r.clicked_at || r.updated_at || ''
        });
      }
    }

    for (const v of ctaVisits) {
      const matched = resolveRecip(v);
      const k = String(v.recipient_id || v.epc_id || v.recipient_email || v.recipient_phone || v.visitor_id || v._id);
      putRow(k, {
        name: matched?.name || v.recipient_name || 'Solar Partner',
        company: matched?.company_name || matched?.company || '',
        email: matched?.email || v.recipient_email || '',
        phone: matched?.phone || v.recipient_phone || '',
        state: matched?.state_name || matched?.state || v.state_name || '',
        channel: v.channel || campaign.channel || 'email',
        action_type: v.has_ordered ? 'Ordered' : v.has_form_submitted ? 'Form Submitted' : v.cta_label ? 'CTA Click' : 'Link Visit',
        cta_label: v.cta_label || v.cta_slot || '',
        clicked_url: v.target_url || v.landing_url || '',
        timestamp: v.created_at || v.first_touch_at || ''
      });
    }

    for (const d of deliveryClicks) {
      const matched = resolveRecip(d);
      const k = String(d.recipient_email || d.recipient_phone || d._id);
      putRow(k, {
        name: matched?.name || d.recipient_name || 'Solar Partner',
        company: matched?.company_name || matched?.company || d.company_name || '',
        email: matched?.email || d.recipient_email || '',
        phone: matched?.phone || d.recipient_phone || '',
        state: matched?.state_name || matched?.state || d.state || '',
        channel: d.channel || campaign.channel || 'email',
        action_type: 'Message / Email Click',
        cta_label: '',
        clicked_url: '',
        timestamp: d.clicked_at || d.dispatched_at || ''
      });
    }

    const csvEscape = (val) => {
      const s = String(val ?? '').replace(/\r?\n/g, ' ');
      return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = ['Name', 'Company', 'Email', 'Phone', 'State', 'Channel', 'Action Performed', 'CTA Label', 'Clicked URL', 'Action Timestamp'];
    const lines = [headers.join(',')];
    for (const row of rowsMap.values()) {
      lines.push([
        csvEscape(row.name),
        csvEscape(row.company),
        csvEscape(row.email),
        csvEscape(row.phone),
        csvEscape(row.state),
        csvEscape(row.channel),
        csvEscape(row.action_type),
        csvEscape(row.cta_label),
        csvEscape(row.clicked_url),
        csvEscape(row.timestamp ? new Date(row.timestamp).toISOString() : '')
      ].join(','));
    }

    const safeCode = String(campaign.campaign_code || campaign._id).replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeCode}_clicked_leads.csv"`);
    res.status(200).send(lines.join('\n'));
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getWhatsAppQuotaOverview,
  updateWhatsAppQuotaConfig,
  topUpWhatsAppQuota,
  resetWhatsAppQuotaUsage,
  exportCampaignClickedCsv,
  getMarketingResources,
  getDashboardAnalytics,
  getTerritoryMapAnalytics,
  getKitDemandGeo,
  requestCampaignCredits,
  getCampaigns,
  getCampaignById,
  createCampaign,
  updateCampaign,
  deleteCampaign,
  triggerLaunchCampaign,
  pauseCampaign,
  cancelCampaign,
  draftCampaign,
  rerunCampaign,
  testCampaignSend,
  getCampaignLogs,
  getDeliveryLogs,
  previewAudience,
  getSenders,
  createSender,
  updateSender,
  deleteSender,
  testSender,
  getPurposeConfigs,
  upsertPurposeConfig,
  deletePurposeConfig,
  getPlatformConfig,
  updatePlatformConfig,
  getAutomations,
  updateAutomations,
  getNotificationsConfig,
  updateNotificationsConfig,
  testNotificationPing,
  getActivityLogs,
  getTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  patchTemplateStatus,
  testTemplate,
  submitTemplateToMeta,
  syncMetaTemplates,
  getRegionLanguages,
  suggestTemplateTranslation,
  getFormMappings,
  updateFormMapping,
  bulkUpdateFormMappings,
  handleShortUrl,
  handleCtaClick,
  getTrackingLinks,
  createTrackingLink,
  deleteTrackingLink,
  getVisitorCookies: async (req, res) => {
    try {
      const data = await webTelemetryService.getVisitorCookieProfiles(req.query);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  },
  getCookieConfig: async (req, res) => {
    try {
      const data = await webTelemetryService.getCookieConsentConfig();
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  },
  updateCookieConfig: async (req, res) => {
    try {
      const data = await webTelemetryService.updateCookieConsentConfig(req.body);
      res.json({ success: true, data, message: 'Cookie Gate & silent identification policy updated in MongoDB.' });
    } catch (error) {
      res.status(400).json({ success: false, message: error.message });
    }
  },
  getReports,
  getAutomationPipelines,
  getAutomationStepEpcs,
  getAudienceList,
  importDynamicCsvLeads,
  getAudienceSegments,
  createAudienceSegment,
  updateAudienceSegment,
  deleteAudienceSegment,
  getAudienceClustersSummary,
  classifyEpcPartner,
  getCoupons,
  getCouponCatalogOptions,
  createCoupon,
  updateCoupon,
  toggleCoupon,
  deleteCoupon,
  uploadMarketingMedia,
  getMarketingQueueStatus,
  clearMarketingQueue,
  getDynamicVariables,
  requestArchiveCampaign,
  flushMarketingCampaignCaches,
  handleUnsubscribe,
  getUnsubscribedList,
  suppressContact,
  resubscribeContact,
  verifyWhatsAppWebhook,
  handleWhatsAppWebhook,
  warmMarketingCaches,
  invalidateAudiencePreviewCache,
  ...segmentGroupsController
};
