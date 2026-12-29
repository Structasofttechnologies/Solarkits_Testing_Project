const mongoose = require("mongoose");
const NodeCache = require("node-cache");
const { processEpcCheckout, confirmEpcOrderPayment } = require("../../../admin-panel/services/epc.order.service");
const syncVersion = require("../../../../utils/syncVersion.util");

const shopStaticCache = new NodeCache({ stdTTL: 600, checkperiod: 120, useClones: false });
const shopStaticInFlight = new Map();
const inventoryStatusCache = new NodeCache({ stdTTL: 5, checkperiod: 5, useClones: false });

const getCachedShopStatic = async (key, loader, ttlMs = 300000) => {
  const hit = shopStaticCache.get(key);
  if (hit) {
    if (Date.now() - hit.fetchedAt > ttlMs && !shopStaticInFlight.has(key)) {
      const bg = loader()
        .then((data) => {
          shopStaticCache.set(key, { data, fetchedAt: Date.now() });
          return data;
        })
        .catch(() => hit.data)
        .finally(() => shopStaticInFlight.delete(key));
      shopStaticInFlight.set(key, bg);
    }
    return hit.data;
  }
  if (shopStaticInFlight.has(key)) return shopStaticInFlight.get(key);
  const p = loader()
    .then((data) => {
      shopStaticCache.set(key, { data, fetchedAt: Date.now() });
      return data;
    })
    .finally(() => shopStaticInFlight.delete(key));
  shopStaticInFlight.set(key, p);
  return p;
};
const { promoteMatchingSegmentLeads } = require("../../../admin-panel/marketing/services/segmentPromotion.service");

const CompanyWarehouse = require("../../models/india_core_db/company_warehouses.schema");
const WarehouseKitActivation = require("../../models/india_core_db/warehouse_kit_activations.schema");
const ComboKit = require("../../models/india_solarshop_db/combo_kits.schema");
const SolarKit = require("../../models/india_core_db/solar_kits.schema");
const ProjectCategory = require("../../models/india_core_db/project_categories.schema");
const ProjectSubcategory = require("../../models/india_core_db/project_subcategories.schema");
const GeoLevel2 = require("../../models/geolocation_db/geo_level_2.schema");
const ProductSkuPrice = require("../../models/india_core_db/product_sku_prices.schema");
const CompanyMargin = require("../../models/india_solarshop_db/company_margins.schema");
const WarehouseStock = require("../../models/india_core_db/warehouse_stocks.schema");
const ProductSku = require("../../models/india_core_db/product_skus.schema");
const Product = require("../../models/india_core_db/products.schema");
const Brand = require("../../models/india_core_db/brands.schema");
const BulkKitSetting = require("../../models/india_solarshop_db/bulk_kit_settings.schema");
const SubtypeAttribute = require("../../models/india_core_db/subtype_attributes.schema");
const ProductAttributeValue = require("../../../admin-panel/models/core_db/product_attribute_values.schema");
const AttributeOption = require("../../../admin-panel/models/core_db/attribute_options.schema");
const SolarShopSettings = require("../../models/india_solarshop_db/solarshop_settings.schema");
const Cart = require("../../models/india_solarshop_db/cart.schema");
const OfferMaster = require("../../models/india_solarshop_db/offer_masters.schema");
const InventoryReservation = require("../../models/india_solarshop_db/inventory_reservations.schema");
const PurchaseOrder = require("../../models/india_solarshop_db/purchase_order.schema");
const RequestOrder = require("../../models/india_solarshop_db/request_orders.schema");
const ComboBundleMaster = require("../../models/india_solarshop_db/combo_bundle_masters.schema");
const ComboKitVariant = require("../../models/india_solarshop_db/combo_kit_variants.schema");
// Register solarshop db pc_combo_kits schema for populate() relations
require("../../models/india_solarshop_db/combo_kits.schema");

const GeoLevel0 = require("../../models/geolocation_db/geo_level_0.schema");
const GeoLevel1 = require("../../models/geolocation_db/geo_level_1.schema");
const WarehouseClusterMapping = require("../../../admin-panel/models/core_db/warehouse_cluster_mapping.schema");
const RegionalCluster = require("../../../admin-panel/models/core_db/regional_cluster.schema");
const FranchiseeCluster = require("../../../admin-panel/models/india_solarshop_db/franchisee_clusters.schema");
const { india_solarshop_db, core_db } = require("../../config/databases");

// Register external referenced schemas on india_solarshop_db connection to allow populate()
if (!india_solarshop_db.models['geolocation_level_0']) {
  india_solarshop_db.model('geolocation_level_0', GeoLevel0.schema);
}
if (!india_solarshop_db.models['geolocation_level_1']) {
  india_solarshop_db.model('geolocation_level_1', GeoLevel1.schema);
}
if (!india_solarshop_db.models['geolocation_level_2']) {
  india_solarshop_db.model('geolocation_level_2', GeoLevel2.schema);
}
if (!india_solarshop_db.models['company_warehouses']) {
  india_solarshop_db.model('company_warehouses', CompanyWarehouse.schema);
}

const EpcAccount = require("../../models/india_solarshop_db/epc_accounts.schema");
const EpcCompany = require("../../models/india_core_db/epc_companies.schema");
const EpcCompanyGst = require("../../models/india_core_db/epc_company_gst.schema");
const EpcCartApproval = require("../../models/india_solarshop_db/epc_cart_approvals.schema");
const Otp = require("../../models/india_solarshop_db/otps.schema");

async function verifySubUserCheckoutPermission(callerAccount, approvalId) {
  if (!callerAccount || !callerAccount.parent_account_id) return true;
  const perms = callerAccount.permissions || [];
  if (perms.includes('all') || perms.includes('can_checkout')) return true;
  if (approvalId && mongoose.Types.ObjectId.isValid(String(approvalId))) {
    const approval = await EpcCartApproval.findOne({
      _id: approvalId,
      parent_epc_id: callerAccount.parent_account_id,
      status: 'approved',
      deleted_at: null,
    }).lean();
    if (approval && (!approval.expires_at || new Date(approval.expires_at) > new Date())) {
      return true;
    }
  }
  return false;
}
const bcrypt = require("bcrypt");

// ─── Reuse the existing WhatsApp OTP utility (same as signup / forgot-password flow) ─
const { sendWhatsAppOTP } = require("../../utils/whatsapp");

// ──────────────────────────────────────────────────────────────────────
// CHECKOUT PHONE OTP  ─  same pattern as forgot-password OTP (proven working)
// POST /india/v1/shop/checkout/send-phone-otp
// POST /india/v1/shop/checkout/verify-phone-otp
// ──────────────────────────────────────────────────────────────────────

const checkout_send_phone_otp = async (req, res) => {
  try {
    const { phone } = req.body;
    const account_id = req.user?.account_id;

    if (!phone) {
      return res.status(400).json({ success: false, message: 'Phone number is required.' });
    }
    const cleaned = phone.trim().replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      return res.status(400).json({ success: false, message: 'Enter a valid 10-digit Indian mobile number.' });
    }

    // Send OTP via WhatsApp (same utility used in signup & forgot-password)
    const otpVal = await sendWhatsAppOTP(cleaned);

    const hashedOtp = await bcrypt.hash(otpVal.toString(), 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min

    // Store in MongoDB Otp collection (same as forgot-password pattern)
    await Otp.create({
      otp: hashedOtp,
      channel: 'whatsapp',
      target: cleaned,
      user_id: account_id || null,
      reference_type: 'checkout_phone_verify',
      ip_address: req.ip,
      expires_at: expiresAt
    });

    console.log(`[Checkout OTP] Sent WhatsApp OTP to +91${cleaned}`);
    return res.json({ success: true, message: `OTP sent to +91 ${cleaned} via WhatsApp` });

  } catch (err) {
    console.error('checkout_send_phone_otp error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to send OTP.' });
  }
};

const checkout_verify_phone_otp = async (req, res) => {
  try {
    const { phone, otp } = req.body;

    if (!phone || !otp) {
      return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
    }
    const cleaned = phone.trim().replace(/\D/g, '');

    // Find the latest valid OTP record
    const record = await Otp.findOne({
      target: cleaned,
      reference_type: 'checkout_phone_verify',
      verified_at: null,
      expires_at: { $gt: new Date() }
    }).sort({ _id: -1 });

    if (!record) {
      return res.status(400).json({ success: false, message: 'OTP expired or not found. Please request a new OTP.' });
    }

    const isValid = await bcrypt.compare(otp.toString().trim(), record.otp);
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Invalid OTP. Please check the code sent to your WhatsApp.' });
    }

    // Mark as verified
    await Otp.updateOne({ _id: record._id }, { verified_at: new Date() });

    console.log(`[Checkout OTP] Phone +91${cleaned} verified successfully`);
    return res.json({
      success: true,
      message: 'Phone number verified successfully.',
      verified_phone: cleaned
    });

  } catch (err) {
    console.error('checkout_verify_phone_otp error:', err);
    return res.status(500).json({ success: false, message: err.message || 'OTP verification failed.' });
  }
};



// ─── In-memory OTP store: requestId → { otp, phone, expiresAt } ──────────────
const _gstOtpStore = new Map();

/**
 * Generate a 6-digit OTP, send via Twilio WhatsApp using existing utility,
 * store with 10-min TTL. Returns the request_id string or throws.
 */
const sendGstOtpViaTwilio = async (phone) => {
  const requestId = `twilio_req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // sendWhatsAppOTP generates OTP internally, sends via WhatsApp, and returns OTP
  const otp = await sendWhatsAppOTP(
    phone,
    undefined // use default message — OTP is auto-generated inside sendWhatsAppOTP
  );

  // Store with 10-minute expiry
  _gstOtpStore.set(requestId, {
    otp,
    phone,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  // Auto-cleanup after 15 minutes
  setTimeout(() => _gstOtpStore.delete(requestId), 15 * 60 * 1000);

  console.log(`[GST OTP] Sent WhatsApp OTP to +91${phone}, requestId: ${requestId}`);
  return requestId;
};


const getFallbackKits = () => {
  return [];
};

const getBookedSKUsMap = async (warehouseIds) => {
  const confirmedOrders = await PurchaseOrder.find({
    warehouse_id: { $in: warehouseIds },
    status: 'confirmed'
  }).lean();

  const bookedMap = {};
  if (confirmedOrders.length > 0) {
    const kitIds = confirmedOrders.map(o => o.combo_kit_id).filter(Boolean);
    const kits = await ComboKit.find({ _id: { $in: kitIds } }).lean();
    const kitMap = new Map(kits.map(k => [k._id.toString(), k]));

    confirmedOrders.forEach(order => {
      if (!order.combo_kit_id || !order.warehouse_id) return;
      const kit = kitMap.get(order.combo_kit_id.toString());
      if (kit) {
        const warehouseIdStr = order.warehouse_id.toString();
        const components = [...(kit.base_components || []), ...(kit.bos_kits || [])];
        components.forEach(comp => {
          if (comp.sku_id) {
            const skuIdStr = comp.sku_id.toString();
            const key = `${warehouseIdStr}_${skuIdStr}`;
            bookedMap[key] = (bookedMap[key] || 0) + (comp.quantity || 1);
          }
        });
      }
    });
  }
  return bookedMap;
};

const getReservedSKUsMap = async (warehouseIds) => {
  const now = new Date();
  const activeResvs = await InventoryReservation.find({
    status: 'reserved',
    expiry_time: { $gt: now }
  }).lean();

  const reservedMap = {};
  if (activeResvs.length > 0) {
    const kitIds = activeResvs.map(r => r.product_id).filter(Boolean);
    const kits = await ComboKit.find({ _id: { $in: kitIds } }).lean();

    const resolvedWarehouseMap = {};
    for (const kit of kits) {
      let resolvedWhId = kit.warehouse_id;
      if (!resolvedWhId) {
        const activation = await WarehouseKitActivation.findOne({
          combo_kit_id: kit._id,
          is_combokit_active: true,
          is_active: true,
          deleted_at: null
        }).lean();
        if (activation) {
          resolvedWhId = activation.warehouse_id;
        }
      }
      if (resolvedWhId) {
        resolvedWarehouseMap[kit._id.toString()] = resolvedWhId.toString();
      }
    }

    activeResvs.forEach(r => {
      if (!r.product_id) return;
      const whIdStr = resolvedWarehouseMap[r.product_id.toString()];
      if (whIdStr && warehouseIds.map(id => id.toString()).includes(whIdStr)) {
        const kit = kits.find(k => k._id.toString() === r.product_id.toString());
        if (kit) {
          const components = [...(kit.base_components || []), ...(kit.bos_kits || [])];
          components.forEach(comp => {
            if (comp.sku_id) {
              const skuIdStr = comp.sku_id.toString();
              const key = `${whIdStr}_${skuIdStr}`;
              reservedMap[key] = (reservedMap[key] || 0) + (comp.quantity || 1) * r.quantity;
            }
          });
        }
      }
    });
  }
  return reservedMap;
};

const calculatePriceWithMarginAndGst = (basePrice, marginPercent = 0, gstRate = 0) => {
  const priceBeforeGst = Math.round(basePrice * (1 + (marginPercent / 100)));
  return Math.round(priceBeforeGst * (1 + (gstRate / 100)));
};

// ─────────────────────────────────────────────────────────────────
// Helper: compute available stock for a single kit given a warehouse
// ─────────────────────────────────────────────────────────────────
const computeKitAvailableStock = async (kit, warehouseId, otherCartDepletion = {}) => {
  const uniqueSkuIds = [];
  const addSku = (id) => {
    if (id && !uniqueSkuIds.some(s => s.toString() === id.toString())) {
      uniqueSkuIds.push(id);
    }
  };
  (kit.base_components || []).forEach(bc => { if (bc.sku_id) addSku(bc.sku_id); });
  (kit.bos_kits || []).forEach(bk => { if (bk.sku_id) addSku(bk.sku_id); });

  const stockMap = {};
  if (uniqueSkuIds.length > 0) {
    const stocks = await WarehouseStock.find({
      warehouse_id: warehouseId,
      sku_id: { $in: uniqueSkuIds }
    }).lean();

    const reservedSKUsMap = await getReservedSKUsMap([warehouseId]);
    const bookedSKUsMap = await getBookedSKUsMap([warehouseId]);

    stocks.forEach(s => {
      const key = s.sku_id.toString();
      const depleted = otherCartDepletion[key] || 0;
      const keyLookup = `${warehouseId.toString()}_${key}`;
      const reserved = reservedSKUsMap[keyLookup] || 0;
      const booked = bookedSKUsMap[keyLookup] || 0;
      stockMap[key] = Math.max(0, (s.qty || 0) - depleted - reserved - booked);
    });
  }

  let availableStockKits = Infinity;
  [...(kit.base_components || []), ...(kit.bos_kits || [])].forEach(comp => {
    if (comp.sku_id) {
      const avail = stockMap[comp.sku_id.toString()] || 0;
      const req = comp.quantity || 1;
      const maxForSku = Math.floor(avail / req);
      if (maxForSku < availableStockKits) availableStockKits = maxForSku;
    }
  });
  if (availableStockKits === Infinity) availableStockKits = 0;

  return availableStockKits;
};

/**
 * Resolves fulfillment warehouses for a customer's location.
 * Priority 1: State-wise Cluster & Warehouse Routing (WarehouseClusterMapping)
 * If mapped warehouses exist for the customer's state, returns those warehouses.
 * Priority 2: Sub-warehouse in customer's district.
 * Priority 3: Master warehouse in cluster.
 * Fallback: Active warehouses.
 */
const resolveWarehousesForLocation = async ({ targetDistrictId, clusterId, stateId, districtDoc: passedDistrictDoc = null }) => {
  // 1. Resolve State Name & District Doc
  let stateName = null;
  let districtDoc = passedDistrictDoc;
  if (!districtDoc && targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
    try {
      districtDoc = await GeoLevel2.findById(targetDistrictId).lean();
    } catch (e) { }
  }
  if (stateId) {
    try {
      const sDoc = await GeoLevel1.findById(stateId).lean();
      if (sDoc) stateName = sDoc.name;
    } catch (e) { }
  }
  if (!stateName && districtDoc?.level_1) {
    try {
      const sDoc = await GeoLevel1.findById(districtDoc.level_1).lean();
      if (sDoc) stateName = sDoc.name;
    } catch (e) { }
  }

  // 2. Franchise Cluster & State-wise Cluster & Warehouse Routing
  let matchedFranchiseClusterIds = [];
  try {
    let matchedFcDocs = [];
    if (clusterId && mongoose.Types.ObjectId.isValid(clusterId)) {
      const fcById = await FranchiseeCluster.findOne({ _id: clusterId, deleted_at: null }).lean();
      if (fcById) matchedFcDocs = [fcById];
    }
    if (matchedFcDocs.length === 0 && targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
      matchedFcDocs = await FranchiseeCluster.find({
        district_ids: new mongoose.Types.ObjectId(targetDistrictId),
        deleted_at: null
      }).lean();
      if (matchedFcDocs.length === 0 && districtDoc?.name) {
        const rawDist = districtDoc.name.trim();
        const distVariants = [rawDist];
        if (/ahmadabad/i.test(rawDist)) distVariants.push('Ahmedabad');
        if (/ahmedabad/i.test(rawDist)) distVariants.push('Ahmadabad');
        const distRegexes = distVariants.map(d => new RegExp(`^${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        matchedFcDocs = await FranchiseeCluster.find({
          district_names: { $in: distRegexes },
          deleted_at: null
        }).lean();
      }
    }

    const activeFcDocs = matchedFcDocs.filter(fc => fc.is_active);
    const primaryFcDoc = activeFcDocs[0] || matchedFcDocs[0] || null;

    // If district belongs to FranchiseeCluster(s) that are all inactive or unmapped, do not leak via state/district fallback
    let clusterMappings = [];
    if (matchedFcDocs.length > 0) {
      if (activeFcDocs.length === 0) {
        return { warehouses: [], stateName, isClusterRouted: true, clusterMappings: [], matchedFranchiseCluster: primaryFcDoc, matchedFranchiseClusterIds: [], unmappedCluster: true };
      }
      const activeFcIds = activeFcDocs.map(fc => fc._id);
      clusterMappings = await WarehouseClusterMapping.find({
        franchise_cluster_ids: { $in: activeFcIds },
        status: 'Active',
        deleted_at: null
      }).lean();
    } else if (stateName) {
      clusterMappings = await WarehouseClusterMapping.find({
        states: { $regex: new RegExp(`^${stateName.trim()}$`, 'i') },
        status: 'Active',
        deleted_at: null
      }).lean();
    }

    // Exclude mappings attached to an inactive/deleted RegionalCluster
    if (clusterMappings.length > 0) {
      const regClusterIds = clusterMappings.map(m => m.cluster_id).filter(Boolean);
      if (regClusterIds.length > 0) {
        const { RegionalCluster } = require("../../../admin-panel/models/core_db");
        const activeRegIds = await RegionalCluster.find({
          _id: { $in: regClusterIds },
          status: 'Active',
          deleted_at: null
        }).distinct('_id');
        const activeRegSet = new Set(activeRegIds.map(String));
        clusterMappings = clusterMappings.filter(m => !m.cluster_id || activeRegSet.has(String(m.cluster_id)));
      }
    }

    if (matchedFcDocs.length > 0 && clusterMappings.length === 0) {
      return { warehouses: [], stateName, isClusterRouted: true, clusterMappings: [], matchedFranchiseCluster: primaryFcDoc, matchedFranchiseClusterIds: [], unmappedCluster: true };
    }

    if (matchedFcDocs.length > 0 && clusterMappings.length > 0) {
      const mappedFcIdSet = new Set(
        clusterMappings.flatMap(m => (m.franchise_cluster_ids || []).map(id => id.toString()))
      );
      matchedFranchiseClusterIds = activeFcDocs
        .map(fc => fc._id)
        .filter(id => mappedFcIdSet.has(id.toString()));
    }

    if (clusterMappings.length > 0) {
      const mappedWhCodes = clusterMappings.map(m => m.warehouse_code).filter(Boolean);
      const mappedWhIds = clusterMappings.map(m => m.warehouse_id).filter(id => id && mongoose.Types.ObjectId.isValid(id));

      const whConditions = [];
      if (mappedWhIds.length > 0) whConditions.push({ _id: { $in: mappedWhIds } });
      if (mappedWhCodes.length > 0) whConditions.push({ warehouse_code: { $in: mappedWhCodes } });

      if (whConditions.length > 0) {
        const mappedWarehouses = await CompanyWarehouse.find({
          $or: whConditions,
          is_active: true,
          deleted_at: null
        }).lean();

        if (mappedWarehouses.length > 0) {
          return { warehouses: mappedWarehouses, stateName, isClusterRouted: true, clusterMappings, matchedFranchiseCluster: primaryFcDoc, matchedFranchiseClusterIds };
        }
      }
    }
  } catch (routeErr) {
    console.warn("Error in resolveWarehousesForLocation cluster routing:", routeErr.message);
  }

  // 3. Fallback: Find sub warehouses in this district
  let warehouses = [];
  if (targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
    warehouses = await CompanyWarehouse.find({
      level_2: new mongoose.Types.ObjectId(targetDistrictId),
      warehouse_type: 'sub',
      is_active: true,
      deleted_at: null
    }).lean();
  }

  // 4. Fall back to master warehouse if no sub warehouses exist
  if (warehouses.length === 0 && clusterId) {
    const clusterDistricts = await GeoLevel2.find({ cluster: clusterId, deleted_at: null }).select('_id').lean();
    const clusterDistrictIds = clusterDistricts.map(d => d._id);

    const masterWarehouse = await CompanyWarehouse.findOne({
      level_2: { $in: clusterDistrictIds },
      warehouse_type: 'master',
      is_active: true,
      deleted_at: null
    }).lean();

    if (masterWarehouse) {
      warehouses = [masterWarehouse];
    }
  }

  // Strict cluster/warehouse isolation: do NOT fall back to all warehouses across India
  return { warehouses, stateName, isClusterRouted: false, clusterMappings: [] };
};

const get_combo_kits_by_district = async (req, res) => {
  try {
    const { district_id, pincode, state_id: queryStateId, cluster_id: queryClusterId } = req.query;

    const shopSettings = await SolarShopSettings.findOne({}).lean() || {};

    let targetDistrictId = district_id;
    const resolvedPincode = pincode ? pincode.trim() : null;

    if (resolvedPincode && (!targetDistrictId || !mongoose.Types.ObjectId.isValid(targetDistrictId))) {
      const pDoc = await GeoLevel2.findOne({ 'pincodes.pincode': resolvedPincode, deleted_at: null }).lean();
      if (pDoc) {
        targetDistrictId = pDoc._id.toString();
      } else if (!queryStateId && !queryClusterId) {
        return res.status(200).json({
          success: true,
          source: "db",
          data: [],
          empty_reason: "pincode_not_mapped"
        });
      }
    }
    if (!targetDistrictId || !mongoose.Types.ObjectId.isValid(targetDistrictId)) {
      // Find the first active sub warehouse as default
      const defaultWarehouse = await CompanyWarehouse.findOne({
        warehouse_type: 'sub',
        is_active: true,
        deleted_at: null
      }).lean();

      if (defaultWarehouse && defaultWarehouse.level_2) {
        targetDistrictId = defaultWarehouse.level_2.toString();
      } else {
        // Fallback to first active master warehouse
        const defaultMaster = await CompanyWarehouse.findOne({
          warehouse_type: 'master',
          is_active: true,
          deleted_at: null
        }).lean();
        if (defaultMaster && defaultMaster.level_2) {
          targetDistrictId = defaultMaster.level_2.toString();
        }
      }
    }

    if (!targetDistrictId && !queryStateId && !queryClusterId) {
      return res.status(200).json({
        success: true,
        source: "db",
        data: [],
        empty_reason: "no_location_selected"
      });
    }

    // Find district to get cluster_id for pricing and warehouse check
    const districtDoc = targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)
      ? await GeoLevel2.findById(targetDistrictId).lean()
      : null;
    const clusterId = districtDoc?.cluster || (queryClusterId && mongoose.Types.ObjectId.isValid(queryClusterId) ? queryClusterId : null);

    // Best Seller lookup for this district and state
    const BestSellerKit = require("../../../admin-panel/models/india_solarshop_db").BestSellerKit;
    const GovtTenderKit = require("../../../admin-panel/models/india_solarshop_db").GovtTenderKit;
    const stateId = districtDoc?.level_1 || (queryStateId && mongoose.Types.ObjectId.isValid(queryStateId) ? queryStateId : null);
    let bestSellerMap = new Map();
    try {
      const bsQuery = { deleted_at: null, is_active: true };
      if (stateId && targetDistrictId) {
        bsQuery.$or = [
          { district_id: new mongoose.Types.ObjectId(targetDistrictId) },
          { state_id: new mongoose.Types.ObjectId(stateId), district_id: null },
          { state_id: null }
        ];
      } else if (stateId) {
        bsQuery.$or = [
          { state_id: new mongoose.Types.ObjectId(stateId) },
          { state_id: null }
        ];
      } else {
        bsQuery.state_id = null;
      }
      const bsDocs = await BestSellerKit.find(bsQuery).lean();
      // Prioritize hierarchy: District level (3) > State level (2) > National All India (1), then priority
      bsDocs.sort((a, b) => {
        const aScope = a.district_id ? 3 : (a.state_id ? 2 : 1);
        const bScope = b.district_id ? 3 : (b.state_id ? 2 : 1);
        if (aScope !== bScope) return bScope - aScope;
        return (a.priority || 1) - (b.priority || 1);
      });
      bsDocs.forEach(bs => {
        if (bs.combo_kit_id) {
          const kId = bs.combo_kit_id.toString();
          if (!bestSellerMap.has(kId) || bs.district_id) {
            bestSellerMap.set(kId, {
              badge_text: bs.badge_text || 'Our Best Seller',
              priority: bs.priority || 1,
              state_name: bs.state_name,
              district_name: bs.district_name,
              is_district_level: Boolean(bs.district_id)
            });
          }
        }
      });
    } catch (bsErr) {
      console.warn('Error querying BestSellerKit for district:', bsErr.message);
    }

    // Government Tender Kits lookup for active state
    let govtTenderMap = new Map();
    const effectiveStateId = stateId || (req.query.state_id && mongoose.Types.ObjectId.isValid(req.query.state_id) ? req.query.state_id : null);
    if (effectiveStateId) {
      try {
        const gtDocs = await GovtTenderKit.find({
          state_id: new mongoose.Types.ObjectId(effectiveStateId),
          is_active: true,
          deleted_at: null
        }).lean();
        gtDocs.forEach(gt => {
          if (gt.combo_kit_id) {
            govtTenderMap.set(gt.combo_kit_id.toString(), {
              config_id: gt._id.toString(),
              display_name: gt.display_name,
              tagline: gt.tagline || 'Specially Configured for Government Projects',
              tender_description: gt.tender_description,
              product_image: gt.product_image,
              product_video: gt.product_video,
              display_tag: gt.display_tag || 'Govt. Tender',
              secondary_tag: gt.secondary_tag || 'Bulk Supply',
              has_dcr_option: gt.has_dcr_option ?? true,
              priority: gt.priority || 1,
              state_name: gt.state_name
            });
          }
        });
      } catch (gtErr) {
        console.warn('Error querying GovtTenderKit for state:', gtErr.message);
      }
    }

    // Resolve fulfillment warehouses (Priority 1: Cluster Routing, Priority 2: District sub, Priority 3: Master)
    const isGuestNoLocation = !req.user && !req.query.district_id && !req.query.state_id && !req.query.cluster_id && !req.query.pincode;

    let warehouses = [];
    let resolvedStateName = null;
    let matchedFranchiseClusterIds = [];

    if (isGuestNoLocation) {
      warehouses = await CompanyWarehouse.find({ is_active: true, deleted_at: null }).lean();
    } else {
      const resolved = await resolveWarehousesForLocation({
        targetDistrictId,
        clusterId,
        stateId,
        districtDoc
      });
      warehouses = resolved.warehouses || [];
      resolvedStateName = resolved.stateName || null;
      matchedFranchiseClusterIds = resolved.matchedFranchiseClusterIds || [];
    }

    if (!warehouses || warehouses.length === 0) {
      return res.status(200).json({
        success: true,
        source: "db",
        data: [],
        empty_reason: "no_warehouse_mapped",
        location: { state_name: resolvedStateName || null }
      });
    }

    let warehouseIds = warehouses.map(w => w._id);

    // Fetch warehouse kit activations for resolved warehouses
    const activations = await WarehouseKitActivation.find({
      warehouse_id: { $in: warehouseIds },
      is_combokit_active: true,
      is_active: true,
      deleted_at: null
    }).lean();

    if (!activations || activations.length === 0) {
      return res.status(200).json({
        success: true,
        source: "db",
        data: [],
        empty_reason: "no_kits_activated",
        location: { state_name: resolvedStateName || null }
      });
    }

    const CoreComboKit = require("../../models/india_core_db/combo_kits.schema");
    const IndiaComboKit = require("../../models/india_solarshop_db/combo_kits.schema");

    // Build set of kit IDs
    const kitIds = activations.map(a => a.combo_kit_id).filter(Boolean);
    if (kitIds.length === 0) {
      return res.status(200).json({ success: true, source: "db", data: [] });
    }

    // Fetch combo kits from both collections
    const [k1, k2] = await Promise.all([
      IndiaComboKit.find({ _id: { $in: kitIds }, is_active: true, deleted_at: null }).lean().catch(() => []),
      CoreComboKit.find({ _id: { $in: kitIds }, is_active: true, deleted_at: null }).lean().catch(() => [])
    ]);
    const map = new Map();
    [...(k1 || []), ...(k2 || [])].forEach(k => map.set(k._id.toString(), k));
    let kits = Array.from(map.values());

    // Filter kits by activation restricted_states if configured
    if (resolvedStateName) {
      const allowedKitIdSet = new Set();
      activations.forEach(act => {
        const kId = (act.combo_kit_id?._id || act.combo_kit_id)?.toString();
        if (!kId) return;
        const restr = act.restricted_states;
        if (!Array.isArray(restr) || restr.length === 0 || restr.includes('all')) {
          allowedKitIdSet.add(kId);
        } else if (restr.some(s => s.toLowerCase() === resolvedStateName.toLowerCase())) {
          allowedKitIdSet.add(kId);
        }
      });
      kits = kits.filter(k => allowedKitIdSet.has(k._id.toString()));
    }

    // Filter out kits deauthorized/hidden under Kit Cluster Authorizations
    // Specificity: District-level rule > Cluster-level rule > State-level rule
    let deauthorizedKitIdSet = new Set();
    const clusterPricingRulesByKit = new Map();
    try {
      const { KitClusterAuthorization, FranchiseeCluster } = require('../../../admin-panel/models/india_solarshop_db');
      if (KitClusterAuthorization && (clusterId || targetDistrictId || stateId)) {
        let fcIds = Array.isArray(matchedFranchiseClusterIds) && matchedFranchiseClusterIds.length > 0
          ? [...matchedFranchiseClusterIds]
          : [];

        if (fcIds.length === 0 && targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
          const fcMatches = await FranchiseeCluster.find({
            is_active: true,
            deleted_at: null,
            $or: [
              { district_ids: new mongoose.Types.ObjectId(targetDistrictId) },
              ...(districtDoc?.name ? [{ district_names: { $regex: new RegExp(`^${districtDoc.name.trim()}$`, 'i') } }] : [])
            ]
          }).select('_id').lean();
          fcIds = fcMatches.map(f => f._id);
        }
        if (clusterId && mongoose.Types.ObjectId.isValid(clusterId) && !fcIds.some(id => id.toString() === clusterId.toString())) {
          fcIds.push(new mongoose.Types.ObjectId(clusterId));
        }

        const targetDistObjId = targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)
          ? new mongoose.Types.ObjectId(targetDistrictId)
          : null;
        const targetStateObjId = stateId && mongoose.Types.ObjectId.isValid(stateId)
          ? new mongoose.Types.ObjectId(stateId)
          : null;

        const orConditions = [];
        if (targetDistObjId) {
          orConditions.push({ district_id: targetDistObjId });
        }
        if (fcIds.length > 0) {
          orConditions.push({ cluster_id: { $in: fcIds }, district_id: null });
        }
        if (targetStateObjId) {
          orConditions.push({ state_id: targetStateObjId, cluster_id: null, district_id: null });
        }

        if (orConditions.length > 0) {
          const authDocs = await KitClusterAuthorization.find({
            combo_kit_id: { $in: kitIds },
            deleted_at: null,
            $or: orConditions
          }).select('combo_kit_id cluster_id district_id state_id variant_id bos_group_id warehouse_id routing_priority is_authorized is_variant_authorized is_bos_authorized standard_price cluster_selling_price special_price valid_from valid_to is_price_mandatory pricing_version updated_at').sort({ routing_priority: 1, updated_at: -1 }).lean();

          if (authDocs.length > 0) {
            const rulesByKit = new Map();
            for (const doc of authDocs) {
              const kId = doc.combo_kit_id?.toString();
              if (!kId) continue;
              if (!clusterPricingRulesByKit.has(kId)) {
                clusterPricingRulesByKit.set(kId, []);
              }
              clusterPricingRulesByKit.get(kId).push(doc);
              if (!rulesByKit.has(kId)) {
                rulesByKit.set(kId, { district: [], cluster: [], state: [] });
              }
              const bucket = rulesByKit.get(kId);
              if (doc.district_id && targetDistObjId && doc.district_id.toString() === targetDistObjId.toString()) {
                bucket.district.push(doc);
              } else if (doc.cluster_id && !doc.district_id) {
                bucket.cluster.push(doc);
              } else if (doc.state_id && !doc.cluster_id && !doc.district_id) {
                bucket.state.push(doc);
              }
            }

            for (const [kId, bucket] of rulesByKit.entries()) {
              let effectiveAuth = true;
              if (bucket.district.length > 0) {
                // District-level override wins; most recently updated rule decides
                effectiveAuth = Boolean(bucket.district[0].is_authorized);
              } else if (bucket.cluster.length > 0) {
                // If district is in multiple mapped clusters, allow if any mapped cluster authorizes it
                effectiveAuth = bucket.cluster.some(r => Boolean(r.is_authorized));
              } else if (bucket.state.length > 0) {
                effectiveAuth = Boolean(bucket.state[0].is_authorized);
              }

              if (!effectiveAuth) {
                deauthorizedKitIdSet.add(kId);
              }
            }

            if (deauthorizedKitIdSet.size > 0) {
              kits = kits.filter(k => !deauthorizedKitIdSet.has(k._id.toString()) || govtTenderMap.has(k._id.toString()));
            }
          }
        }
      }
    } catch (kcaErr) {
      console.warn('[get_combo_kits_by_district] Error checking KitClusterAuthorization:', kcaErr.message);
    }

    if (kits.length === 0) {
      return res.status(200).json({ success: true, source: "db", data: [] });
    }

    // Safety check: ensure every kit has valid order_quantities and loose_order_quantities
    kits.forEach(k => {
      const validQtys = (k.order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
      if (validQtys.length > 0) {
        k.order_quantities = validQtys.sort((a, b) => a - b);
      } else {
        const cap = Number(k.capacity) || 5;
        if (cap <= 3) {
          k.order_quantities = [10, 25];
        } else if (cap <= 10) {
          k.order_quantities = [10, 50, 100];
        } else if (cap <= 50) {
          k.order_quantities = [50, 200, 500];
        } else {
          k.order_quantities = [10, 25, 50];
        }
      }

      const validLooseQtys = (k.loose_order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
      if (validLooseQtys.length > 0) {
        k.loose_order_quantities = validLooseQtys.sort((a, b) => a - b);
      } else {
        k.loose_order_quantities = [5, 10, 15, 20, 25, 30, 50];
      }
    });

    // ── EPC TENANT ISOLATION: FRANCHISE-ONBOARDED vs DIRECT EPC ───────────────
    // If requester is an authenticated EPC onboarded by a Franchise Partner:
    // ONLY show combo kits listed / authorized by that Franchise Partner.
    // If Direct EPC or unauthenticated public store visitor: show ALL active company combo kits.
    try {
      let epcAccount = null;
      let accountId = req.user?.account_id || req.user?._id || req.user?.id;
      if (!accountId) {
        const authHeader = req.headers.authorization;
        const cookieToken = req.cookies?.access_token;
        const token = (authHeader && authHeader.startsWith('Bearer ')) ? authHeader.split(' ')[1] : cookieToken;
        if (token) {
          const jwt = require('jsonwebtoken');
          const decoded = jwt.decode(token);
          accountId = decoded?.account_id || decoded?._id || decoded?.id;
        }
      }

      if (accountId && mongoose.Types.ObjectId.isValid(accountId)) {
        const { EpcAccount } = require('../../../admin-panel/models/india_solarshop_db');
        epcAccount = await EpcAccount.findOne({ _id: accountId, deleted_at: null }).lean();
      }

      if (epcAccount) {
        const resellerId = epcAccount.primary_reseller_id || epcAccount.onboarded_by_reseller_id;
        if (resellerId) {
          const {
            ResellerListing,
            ResellerPlanSubscription,
            FranchiseePlanPOSetting,
            FranchiseePlanPoSetting,
            ResellerProductAuthorization
          } = require('../../../admin-panel/models/india_solarshop_db');

          const PlanPoModel = FranchiseePlanPOSetting || FranchiseePlanPoSetting;
          const [listings, activeSub, poSettings, directAuths] = await Promise.all([
            ResellerListing.find({
              reseller_id: resellerId,
              status: { $in: ['active', 'published'] },
              deleted_at: null,
            }).lean(),
            ResellerPlanSubscription.findOne({
              reseller_id: resellerId,
              status: 'active',
            }).populate('plan_id').lean(),
            PlanPoModel ? PlanPoModel.find({
              franchisee_id: resellerId,
              is_active: true,
              deleted_at: null,
            }).lean() : [],
            ResellerProductAuthorization ? ResellerProductAuthorization.find({
              reseller_id: resellerId,
              status: 'active',
              is_authorized: true,
            }).lean() : []
          ]);

          const authorizedKitIds = new Set();
          listings.forEach(l => {
            if (l.kit_id) authorizedKitIds.add(l.kit_id.toString());
            if (l.combo_kit_id) authorizedKitIds.add(l.combo_kit_id.toString());
          });
          if (activeSub?.plan_id?.allowed_combo_kit_ids) {
            activeSub.plan_id.allowed_combo_kit_ids.forEach(id => authorizedKitIds.add(id.toString()));
          }
          poSettings.forEach(s => {
            (s.allowed_combo_kit_ids || []).forEach(id => authorizedKitIds.add(id.toString()));
          });
          directAuths.forEach(a => {
            if (a.kit_id) authorizedKitIds.add(a.kit_id.toString());
          });

          // Filter kits strictly to only those authorized / listed by this Franchise Partner
          kits = kits.filter(k => authorizedKitIds.has(k._id.toString()));

          if (kits.length === 0) {
            return res.status(200).json({ success: true, source: "db", data: [] });
          }
        }
        // If resellerId is null (Direct EPC): No filtering applied, full company catalog is shown!
      }
    } catch (isolationErr) {
      console.warn('EPC tenant catalog isolation check warning:', isolationErr.message);
    }

    // ── SOLARKITS: Query active trial kit stock from TrialKitInventory ──────────
    const trialStockByKitId = {};
    const trialStockByName = {};
    try {
      const { TrialKitInventory } = require('../../../admin-panel/models/india_solarshop_db');
      const allTrialInvs = await TrialKitInventory.find({ status: 'active' }).lean();
      (allTrialInvs || []).forEach(inv => {
        const stock = Math.max(0, Number(inv.available_stock || 0));
        if (inv.combo_kit_id) {
          const kId = inv.combo_kit_id.toString();
          trialStockByKitId[kId] = (trialStockByKitId[kId] || 0) + stock;
        }
        if (inv.kit_type) {
          const nameKey = inv.kit_type.trim().toLowerCase();
          trialStockByName[nameKey] = (trialStockByName[nameKey] || 0) + stock;
        }
      });
    } catch (invErr) {
      console.warn('[get_combo_kits_by_district] Error loading TrialKitInventory:', invErr.message);
    }

    // ── Count prior trial kit orders for current buyer & GSTIN to enforce purchase limits (1 Trial Kit per product per GST) ──
    const trialCountByKitId = {};
    try {
      let buyerId = req.user?.account_id || req.user?.id || req.user?._id;
      if (!buyerId) {
        const authHeader = req.headers.authorization;
        const cookieToken = req.cookies?.token || req.cookies?.access_token;
        const token = (authHeader && authHeader.startsWith('Bearer ')) ? authHeader.split(' ')[1] : cookieToken;
        if (token) {
          const jwt = require('jsonwebtoken');
          const decoded = jwt.decode(token);
          buyerId = decoded?.account_id || decoded?.id || decoded?._id;
        }
      }

      if (buyerId && mongoose.Types.ObjectId.isValid(buyerId)) {
        const { EpcOrder, TrialKitOrder, EpcAccount } = require('../../../admin-panel/models/india_solarshop_db');
        const buyerObjId = new mongoose.Types.ObjectId(buyerId);

        // Find EPC account to get GSTIN
        const epcDoc = await EpcAccount.findById(buyerObjId).select('gstin company_id registered_whatsapp').lean();
        let buyerGstin = (epcDoc?.gstin || '').trim().toUpperCase();

        // If gstin not set on account, fallback to company GST
        if (!buyerGstin && epcDoc?.company_id) {
          try {
            const rawDb = mongoose.connection.db;
            if (rawDb) {
              const companyGst = await rawDb.collection('epc_company_gst').findOne({
                company_id: epcDoc.company_id,
                deleted_at: null
              });
              if (companyGst?.gst_number) {
                buyerGstin = companyGst.gst_number.trim().toUpperCase();
              }
            }
          } catch (cgErr) {
            console.warn('[get_combo_kits_by_district] Error loading company GST:', cgErr.message);
          }
        }

        // Collect all EPC account IDs associated with this GST number
        let allEpcIds = [buyerObjId];
        if (buyerGstin) {
          const siblingEpcs = await EpcAccount.find({
            gstin: { $regex: new RegExp(`^${buyerGstin}$`, 'i') },
            deleted_at: null
          }).select('_id').lean();
          siblingEpcs.forEach(s => {
            if (!allEpcIds.some(id => id.toString() === s._id.toString())) {
              allEpcIds.push(s._id);
            }
          });
        }

        // Deduplicate by order_number so EpcOrder + synced TrialKitOrder count once per order
        const countedOrderNumbers = new Set();

        // 1. Query EpcOrder collection for trial orders placed by this GST or account
        const buyerTrialOrders = await EpcOrder.find({
          epc_id: { $in: allEpcIds },
          order_status: { $nin: ['cancelled'] },
          payment_status: { $nin: ['rejected'] },
          $or: [
            { is_trial_order: true },
            { 'items.is_trial_kit': true },
            { 'items.item_name': { $regex: /trial/i } }
          ]
        }, { order_number: 1, 'items.kit_id': 1, 'items.item_name': 1, 'items.is_trial_kit': 1 }).lean();

        (buyerTrialOrders || []).forEach(o => {
          if (o.order_number) countedOrderNumbers.add(String(o.order_number));
          (o.items || []).forEach(it => {
            const isTrial = Boolean(it.is_trial_kit || (it.item_name && /trial/i.test(it.item_name)));
            if (isTrial) {
              if (it.kit_id) {
                const kId = it.kit_id.toString();
                trialCountByKitId[kId] = (trialCountByKitId[kId] || 0) + 1;
              }
              if (it.item_name) {
                const cleanName = it.item_name.replace(/\s*\(trial.*?\)/i, '').trim().toLowerCase();
                trialCountByKitId[cleanName] = (trialCountByKitId[cleanName] || 0) + 1;
              }
            }
          });
        });

        // 2. Query TrialKitOrder collection (skip orders already counted via EpcOrder)
        const tkOrQueries = [{ epc_id: { $in: allEpcIds } }];
        if (buyerGstin) {
          tkOrQueries.push({ gst_number: { $regex: new RegExp(`^${buyerGstin}$`, 'i') } });
        }
        const directTrialOrders = await TrialKitOrder.find({
          $or: tkOrQueries,
          order_status: { $nin: ['cancelled'] },
        }, { order_number: 1, combo_kit_id: 1, kit_type: 1 }).lean();

        (directTrialOrders || []).forEach(o => {
          if (o.order_number && countedOrderNumbers.has(String(o.order_number))) return;
          if (o.combo_kit_id) {
            const kId = o.combo_kit_id.toString();
            trialCountByKitId[kId] = (trialCountByKitId[kId] || 0) + 1;
          }
          if (o.kit_type) {
            const cleanName = o.kit_type.replace(/\s*\(trial.*?\)/i, '').trim().toLowerCase();
            trialCountByKitId[cleanName] = (trialCountByKitId[cleanName] || 0) + 1;
          }
        });
      }
    } catch (trialCountErr) {
      console.warn('[get_combo_kits_by_district] Error counting buyer trial orders:', trialCountErr.message);
    }

    // Fetch all solar kits for mapping and manual population (5-min SWR cached)
    const solarKits = await getCachedShopStatic('solar_kits_all', () => SolarKit.find({ deleted_at: null }).lean());

    // Manually populate solar_kit_id and project_range_id to support cross-connection lookup
    const projectRangeIds = kits.map(k => k.project_range_id).filter(Boolean);
    const categoryIds = solarKits.map(sk => sk.category_id).filter(Boolean);
    const subcategoryIds = solarKits.map(sk => sk.subcategory_id).filter(Boolean);
    const typeMapIds = solarKits.map(sk => sk.type_id).filter(Boolean);

    const {
      ProjectCategory,
      ProjectSubcategory,
      ProjectSubcategoryType,
      ProjectRange,
      ProjectType,
      Unit,
      IndustryType,
      ProductSubtype,
      ProductTemplate,
      Brand
    } = require("../../../admin-panel/models/core_db");

    const [categories, subcategories, typeMaps, projectRanges] = await Promise.all([
      ProjectCategory.find({ _id: { $in: categoryIds } }).lean(),
      ProjectSubcategory.find({ _id: { $in: subcategoryIds } }).lean(),
      ProjectSubcategoryType.find({ _id: { $in: typeMapIds } }).lean(),
      ProjectRange.find({ _id: { $in: projectRangeIds } }).lean()
    ]);

    const typeIds = typeMaps.map(tm => tm.type).filter(Boolean);
    const unitIds = projectRanges.map(pr => pr.unit_id).filter(Boolean);

    const ProductPaymentMilestone = require("../../../admin-panel/models/india_solarshop_db/product_payment_milestones.schema");
    const [types, units, industryTypes, activeMilestones, defaultMilestoneDoc] = await Promise.all([
      ProjectType.find({ _id: { $in: typeIds } }).lean(),
      Unit.find({ _id: { $in: unitIds } }).lean(),
      getCachedShopStatic('industry_types_all', () => IndustryType.find({ deleted_at: null }).lean()),
      ProductPaymentMilestone.find({ is_active: true, kit_id: { $ne: null } }).lean().catch(() => []),
      ProductPaymentMilestone.findOne({ is_default: true, is_active: true }).lean().catch(() => null),
    ]);

    const milestoneMap = new Map();
    (activeMilestones || []).forEach(m => {
      if (m.kit_id) milestoneMap.set(m.kit_id.toString(), m);
    });

    const projectRangesMap = {};
    projectRanges.forEach(pr => {
      const unitObj = units.find(u => u._id.toString() === pr.unit_id?.toString());
      projectRangesMap[pr._id.toString()] = {
        ...pr,
        unit: unitObj
      };
    });

    const solarKitsMap = {};
    solarKits.forEach(sk => {
      const cat = categories.find(c => c._id.toString() === sk.category_id?.toString());
      const sub = subcategories.find(s => s._id.toString() === sk.subcategory_id?.toString());

      const typeMap = typeMaps.find(tm => tm._id.toString() === sk.type_id?.toString());
      let typeObj = null;
      if (typeMap && typeMap.type) {
        typeObj = types.find(t => t._id.toString() === typeMap.type.toString());
      }

      solarKitsMap[sk._id.toString()] = {
        ...sk,
        category_id: cat,
        subcategory_id: sub,
        type_id: typeObj
      };
    });

    kits.forEach(k => {
      if (k.solar_kit_id) {
        k.solar_kit_id = solarKitsMap[k.solar_kit_id.toString()] || null;
      }
      if (k.project_range_id) {
        k.project_range_id = projectRangesMap[k.project_range_id.toString()] || null;
      }
    });

    // Collect unique SKU IDs across all kits
    const allSkuIds = [];
    kits.forEach(kit => {
      (kit.base_components || []).forEach(bc => { if (bc.sku_id) allSkuIds.push(bc.sku_id); });
      (kit.bos_kits || []).forEach(bk => { if (bk.sku_id) allSkuIds.push(bk.sku_id); });
    });
    const uniqueAllSkuIds = [...new Set(allSkuIds.map(id => id.toString()))].map(id => new mongoose.Types.ObjectId(id));

    // Bulk fetch SKUs + prices + attributes (look up prices across all matching clusters)
    const [skuDocs, skuPriceDocs, attrDefs] = await Promise.all([
      ProductSku.find({ _id: { $in: uniqueAllSkuIds }, deleted_at: null }).lean(),
      ProductSkuPrice.find({ sku_id: { $in: uniqueAllSkuIds } }).lean(),
      getCachedShopStatic('subtype_attrs_all', () => SubtypeAttribute.find({}).lean())
    ]);

    // Fetch products, brands, and subtypes manually (supporting cross-connection/missing-ref)
    const productIds = skuDocs.map(sku => sku.product_id).filter(Boolean);
    const uniqueProductIds = [...new Set(productIds.map(id => id.toString()))].map(id => new mongoose.Types.ObjectId(id));
    const products = await Product.find({ _id: { $in: uniqueProductIds } }).lean();
    const brandIds = [
      ...products.map(p => p.brand_id).filter(Boolean),
      ...kits.map(k => k.brand_id).filter(Boolean)
    ];
    const subtypeIds = products.map(p => p.subtype_id).filter(Boolean);

    const [brands, subtypes, pavDocs, optionDocs, unitDocs] = await Promise.all([
      Brand.find({ _id: { $in: brandIds } }).lean(),
      ProductSubtype.find({ _id: { $in: subtypeIds } }).lean(),
      ProductAttributeValue.find({
        deleted_at: null,
        $or: [
          { sku_id: { $in: uniqueAllSkuIds } },
          { product_id: { $in: uniqueProductIds } }
        ]
      }).lean(),
      getCachedShopStatic('attribute_options_all', () => AttributeOption.find({}).lean()),
      getCachedShopStatic('units_all', () => Unit.find({}).lean())
    ]);

    const skuPavMap = {};
    const prodPavMap = {};
    pavDocs.forEach(pav => {
      if (pav.sku_id) {
        const k = pav.sku_id.toString();
        if (!skuPavMap[k]) skuPavMap[k] = [];
        skuPavMap[k].push(pav);
      }
      if (pav.product_id) {
        const k = pav.product_id.toString();
        if (!prodPavMap[k]) prodPavMap[k] = [];
        prodPavMap[k].push(pav);
      }
    });

    const attrMap = {};
    attrDefs.forEach(a => { attrMap[a._id.toString()] = a; });
    const optionMap = {};
    optionDocs.forEach(o => { optionMap[o._id.toString()] = o.value; });
    const unitMap = {};
    unitDocs.forEach(u => { unitMap[u._id.toString()] = u.symbol || u.name; });

    // Helper to resolve technical attributes from ProductAttributeValue + smart domain enrichment
    const resolveComponentAttributes = (skuInfo, productInfo, brandInfo, compName = "") => {
      const list = [];
      const seenAttrNames = new Set();

      const addAttr = (name, val) => {
        if (!name || val == null || val === "") return;
        const key = name.toLowerCase().trim();
        if (seenAttrNames.has(key)) return;
        seenAttrNames.add(key);
        list.push({ name, value: String(val).trim() });
      };

      const processPav = (pav) => {
        const def = attrMap[pav.attribute_id?.toString()];
        if (!def) return;
        let val = pav.value_text;
        if (val === null || val === undefined || val === "") {
          if (pav.value_number !== null && pav.value_number !== undefined) val = pav.value_number;
          else if (pav.value_boolean !== null && pav.value_boolean !== undefined) val = pav.value_boolean ? "Yes" : "No";
          else if (pav.value_option_id) val = optionMap[pav.value_option_id.toString()] || null;
        }
        if (val !== null && val !== undefined && val !== "") {
          const u = pav.unit_id ? unitMap[pav.unit_id.toString()] : "";
          addAttr(def.name, u ? `${val} ${u}` : `${val}`);
        }
      };

      // 1. SKU-specific values from pc_attribute_values
      if (skuInfo?._id && skuPavMap[skuInfo._id.toString()]) {
        skuPavMap[skuInfo._id.toString()].forEach(processPav);
      }
      // 2. Product-level values from pc_attribute_values
      if (productInfo?._id && prodPavMap[productInfo._id.toString()]) {
        prodPavMap[productInfo._id.toString()].forEach(processPav);
      }
      // 3. Embedded attributes on skuInfo
      if (skuInfo?.attributes && Array.isArray(skuInfo.attributes)) {
        skuInfo.attributes.forEach(attr => {
          const def = attrMap[attr.subtype_attribute_id?.toString()];
          if (def && attr.value_raw) {
            addAttr(def.name, attr.value_raw);
          }
        });
      }

      // 4. Domain-intelligent fallback specifications
      const brandName = brandInfo?.brand_name || productInfo?.brand?.brand_name || skuInfo?.brand?.brand_name || "";
      const code = (skuInfo?.sku_code || "").toUpperCase();
      const name = (compName || productInfo?.name || "").toLowerCase();

      if (brandName) {
        addAttr("Brand", brandName);
      }

      // Cables
      const isCableOrWire = (code.startsWith("CAB") || name.includes("cable") || name.includes("wire")) &&
        !name.includes("tie") && !name.includes("clamp") && !name.includes("tap") && !name.includes("tray");

      if (isCableOrWire) {
        const match = code.match(/(\d+(\.\d+)?)\s*(MM|SQMM)/i);
        if (match) addAttr("Cross Section", `${match[1]} sq.mm`);

        if (code.includes("DCCA") || name.includes("dc")) {
          addAttr("Cable Type", "DC Solar Photovoltaic Cable");
          addAttr("Voltage Rating", "1500V DC (EN 50618 / TÜV 2 Pfg 1169)");
          addAttr("Conductor Material", "Tinned Copper (Class 5 Flexible)");
          addAttr("Insulation", "Cross-Linked Polyolefin (XLPO / XLPE)");
          addAttr("Temperature Rating", "-40°C to +120°C");
          if (code.includes("BLAC") || name.includes("black")) addAttr("Color", "Black (UV-Resistant)");
          if (code.includes("RED") || name.includes("red")) addAttr("Color", "Red (UV-Resistant)");
        } else if (code.includes("ACCA") || name.includes("ac")) {
          addAttr("Cable Type", "AC Interconnection Cable");
          addAttr("Voltage Rating", "1.1 kV AC (IS 694 / IS 1554)");
          addAttr("Conductor Material", "High Purity Electrolytic Copper");
          addAttr("Insulation", "Flame Retardant PVC / XLPE");
          if (code.includes("BLAC") || name.includes("black")) addAttr("Color", "Black");
          if (code.includes("RED") || name.includes("red")) addAttr("Color", "Red");
        } else if (code.includes("EART") || name.includes("earth")) {
          addAttr("Cable Type", "Earthing Ground Wire");
          addAttr("Conductor Material", "Pure Electrolytic Copper");
          addAttr("Insulation", "FR PVC Green / Yellow");
          addAttr("Color", "Green");
        } else if (code.includes("LIGH") || name.includes("lightning")) {
          addAttr("Cable Type", "Lightning Arrestor Down Conductor");
          addAttr("Conductor Material", "High-Grade Aluminium Strip / Conductor");
          addAttr("Standard", "IS/IEC 62305 Compliance");
        }
      }

      // ACDB / DCDB
      if (code.startsWith("AC-") || code.startsWith("DCD-") || name.includes("acdb") || name.includes("dcdb")) {
        addAttr("Enclosure Rating", "IP65 Weatherproof & UV Resistant Polycarbonate");
        if (code.startsWith("DCD-") || name.includes("dcdb")) {
          addAttr("Box Type", "DC Distribution Box (DCDB)");
          addAttr("Protection", "Class II Surge Protection (SPD 1000V DC) + gPV Fuses");
        } else {
          addAttr("Box Type", "AC Distribution Box (ACDB)");
          addAttr("Protection", "AC MCB / Isolator + AC Surge Protection Device (SPD 40kA)");
        }
        addAttr("Mounting Type", "Wall / Frame Mounting");
      }

      // MC4 Connector
      if (code.startsWith("MC4") || name.includes("mc4") || (name.includes("connector") && !name.includes("box"))) {
        addAttr("Connector Type", "Standard MC4 Solar PV Connector");
        addAttr("Rated Voltage", "1500V DC (IEC) / 1000V DC (UL)");
        addAttr("Contact Material", "Copper with Silver / Tin Plating");
        addAttr("Ingress Protection", "IP67 / IP68 (Mated)");
        addAttr("Flame Class", "UL94-V0");
      }

      // Earthing Rod
      if (code.includes("EAR-") && (name.includes("rod") || code.includes("COPP"))) {
        addAttr("Material", "High Tensile Steel with Pure Electrolytic Copper Bonding");
        addAttr("Coating Standard", "Minimum 250 Microns Copper Bonded (UL 467 / IEEE 80)");
        addAttr("Length", "1 Meter");
      }

      // Earthing Compound
      if (code.includes("EAR-") && (name.includes("compound") || code.includes("CHEM"))) {
        addAttr("Compound Type", "Eco-friendly Moisture Retaining Chemical Earth Compound");
        addAttr("Resistivity", "Low Resistivity < 0.2 Ω-m");
        addAttr("Quantity", "10 kg");
      }

      // Lightning Arrester
      if (code.startsWith("LIG-") || name.includes("lightning") || name.includes("arrester")) {
        addAttr("System Type", "Conventional Multi-Spike Lightning Protection");
        addAttr("Mast Material", "FRP Insulated Support Mast with Pure Copper Tip");
        addAttr("Standard", "IS/IEC 62305 Lightning Protection Standard");
      }

      // Hardware & Accessories
      if (code.startsWith("CLA-") || name.includes("clamp")) {
        addAttr("Material", "Anodized Aluminium 6063-T6 / Stainless Steel");
      }
      if (code.startsWith("UVR-") || name.includes("cable tie")) {
        addAttr("Material", "UV Resistant Nylon 66 (Weatherproof Outdoor Grade)");
      }
      if (code.startsWith("PVC-") || name.includes("pvc")) {
        addAttr("Material", "Heavy Duty Rigid PVC (UV Stabilized)");
      }
      if (code.startsWith("SCR-") || name.includes("screw") || name.includes("fastener")) {
        addAttr("Grade", "SS304 / High Tensile Galvanized Steel Grade 8.8");
      }

      // Solar Panels
      if (code.startsWith("SOL-") || name.includes("solar") || name.includes("panel") || name.includes("module") || name.includes("bifacial") || name.includes("topcon") || name.includes("mono")) {
        const wattMatch = (code + " " + name).match(/(\d+)\s*(W|WP)\b/i);
        if (wattMatch) {
          addAttr("Wattage (Pmax)", `${wattMatch[1]} Wp`);
          addAttr("Power Rating", `${wattMatch[1]} W`);
        }
        if (code.includes("BIFA") || name.includes("bifacial")) {
          addAttr("Cell Technology", "N-Type Bifacial TOPCon / Mono PERC");
          addAttr("Bifaciality Factor", "70% - 80%");
        } else if (code.includes("TOPC") || name.includes("topcon")) {
          addAttr("Cell Technology", "N-Type TOPCon");
        } else if (code.includes("MONO") || name.includes("mono")) {
          addAttr("Cell Technology", "Mono PERC");
        } else if (code.includes("POLY") || name.includes("poly")) {
          addAttr("Cell Technology", "Polycrystalline");
        }
        addAttr("Module Efficiency", "21.5%");
        addAttr("Efficiency", "21.5%");
        addAttr("Product Warranty", "12 Years");
        addAttr("Performance Warranty", "25 Years Linear Power Warranty");
        addAttr("Warranty", "25 Years");
        addAttr("Frame", "Anodized Aluminium Alloy");
        addAttr("Junction Box", "IP68 with Bypass Diodes");
        addAttr("Front Glass", "3.2mm Toughened ARC Solar Glass");
      }

      // Inverters
      if (code.startsWith("INV-") || name.includes("inverter") || name.includes("microinverter")) {
        const kwMatch = (code + " " + name).match(/(\d+(\.\d+)?)\s*KW\b/i);
        const wMatch = (code + " " + name).match(/(\d+)\s*W\b/i);
        if (kwMatch) {
          addAttr("Capacity", `${kwMatch[1]} kW`);
          addAttr("Rated Power", `${kwMatch[1]} kW`);
        } else if (wMatch) {
          const kwVal = parseInt(wMatch[1]) / 1000;
          addAttr("Capacity", `${kwVal} kW`);
          addAttr("Rated Power", `${kwVal} kW`);
        }
        if (code.includes("MICR") || name.includes("micro")) {
          addAttr("Inverter Type", "Microinverter");
          addAttr("Type", "Microinverter");
          addAttr("Efficiency", "96.7%");
          addAttr("Warranty", "10 Years");
        } else if (code.includes("STRI") || name.includes("string")) {
          addAttr("Inverter Type", "String Inverter");
          addAttr("Type", "String Inverter");
          addAttr("Efficiency", "98.2%");
          addAttr("Warranty", "5 Years");
        } else if (code.includes("HYBR") || name.includes("hybrid")) {
          addAttr("Inverter Type", "Hybrid Inverter");
          addAttr("Type", "Hybrid Inverter");
          addAttr("Efficiency", "97.6%");
          addAttr("Warranty", "5 Years");
        } else {
          addAttr("Inverter Type", "On-Grid Inverter");
          addAttr("Type", "On-Grid Inverter");
          addAttr("Efficiency", "97.5%");
          addAttr("Warranty", "5 Years");
        }
        addAttr("Grid Connection", "Single Phase / Three Phase On-Grid");
        addAttr("Protection Degree", "IP65 Outdoor Grade");
      }

      return list;
    };

    const skusMap = {};
    skuDocs.forEach(sku => {
      const product = products.find(p => p._id.toString() === sku.product_id?.toString()) || null;
      const brand = product ? brands.find(b => b._id.toString() === product.brand_id?.toString()) : null;
      const subtype = product ? subtypes.find(st => st._id.toString() === product.subtype_id?.toString()) : null;

      skusMap[sku._id.toString()] = {
        _id: sku._id,
        sku_code: sku.sku_code,
        image: sku.image || '',
        product,
        brand,
        subtype,
        attributes: sku.attributes || []
      };
    });

    // Fetch bulk kit settings
    const bulkSettingDoc = await BulkKitSetting.findOne({}).lean();

    // Fetch PC solar panel template IDs
    const solarPanelTemplates = await ProductTemplate.find({ name: /solar panel/i }).lean();
    const solarPanelTemplateIds = solarPanelTemplates.map(t => t._id.toString());

    // Map which SKU IDs are solar panels
    const panelSkuIdsMap = {};
    skuDocs.forEach(sku => {
      const prod = products.find(p => p._id.toString() === sku.product_id?.toString());
      const subtype = prod ? subtypes.find(st => st._id.toString() === prod.subtype_id?.toString()) : null;
      const isPanel = (prod && prod.template_id && solarPanelTemplateIds.includes(prod.template_id.toString())) ||
        (sku.sku_code && sku.sku_code.toUpperCase().startsWith("SOL-")) ||
        (subtype && /bifacial|topcon|mono|poly|dcr|panel|module/i.test(subtype.name || "")) ||
        (prod && /panel|module|pv|wp|solar/i.test(prod.name || ""));
      if (isPanel) {
        panelSkuIdsMap[sku._id.toString()] = true;
      }
    });

    // Fetch active reservations and bookings for these warehouses
    const reservedSKUsMap = await getReservedSKUsMap(warehouseIds);
    const bookedSKUsMap = await getBookedSKUsMap(warehouseIds);

    // Compute other carts' SKU depletion (for live inventory)
    const durationMin = shopSettings.checkout_timer_duration || 10;
    const cartExpiryThreshold = new Date(Date.now() - durationMin * 60 * 1000);
    const activeCarts = await Cart.find({
      updated_at: { $gt: cartExpiryThreshold }
    }).lean();

    const skuDepletion = {};
    for (const cartDoc of activeCarts) {
      for (const cartItem of (cartDoc.cart || [])) {
        if (cartItem.is_custom) continue;
        const kit = kits.find(k => k._id.toString() === cartItem.id?.toString());
        if (!kit) continue;
        const qty = cartItem.qty || 1;
        [...(kit.base_components || []), ...(kit.bos_kits || [])].forEach(comp => {
          if (comp.sku_id) {
            const key = comp.sku_id.toString();
            skuDepletion[key] = (skuDepletion[key] || 0) + ((comp.quantity || 1) * qty);
          }
        });
      }
    }

    // Fetch prices for these SKUs in the current cluster (prioritizing district cluster, then warehouse cluster, then general cluster)
    const priceMap = {};
    const clusterIdStr = clusterId ? clusterId.toString() : null;
    const warehouseClusterIdSet = new Set(
      (warehouses || []).map(w => (w.cluster_id || w.cluster)?.toString()).filter(Boolean)
    );
    const skuScoreMap = {};

    skuPriceDocs.forEach(record => {
      if (!record.sku_id) return;
      const skuKey = record.sku_id.toString();
      const recClusterStr = record.cluster_id ? record.cluster_id.toString() : null;

      // Score: 3 = exact district cluster, 2 = fulfillment warehouse cluster, 1 = global/unscoped price (never leak another cluster's price)
      let score = 0;
      if (clusterIdStr && recClusterStr === clusterIdStr) {
        score = 3;
      } else if (recClusterStr && warehouseClusterIdSet.has(recClusterStr)) {
        score = 2;
      } else if (!recClusterStr) {
        score = 1;
      }
      if (score === 0) return;

      if ((skuScoreMap[skuKey] === undefined || score > skuScoreMap[skuKey]) && Number(record.price) > 0) {
        skuScoreMap[skuKey] = score;
        priceMap[skuKey] = Number(record.price);
      }
    });

    // Pre-batch all per-kit lookups (margins, warehouse stocks, flash sales, variants) before the loop
    const nowFlash = new Date();
    const allKitIds = kits.map(k => k._id);
    const allKitWarehouseIds = [...new Set([
      ...warehouseIds.map(id => id.toString()),
      ...activations.map(a => a.warehouse_id?.toString()).filter(Boolean)
    ])].map(id => new mongoose.Types.ObjectId(id));

    const flashSaleBulkFilter = {
      offer_type: 'sales_day',
      is_active: true,
      status: { $ne: 'disabled' },
      is_campaign_only: { $ne: true },
      source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
      start_date: { $lte: nowFlash },
      end_date: { $gte: nowFlash },
      deleted_at: null
    };
    if (clusterId) {
      flashSaleBulkFilter.$or = [{ cluster_id: clusterId }, { cluster_id: null }];
    } else {
      flashSaleBulkFilter.cluster_id = null;
    }

    const [whMargins, fallbackMargins, allWhStocks, candidateFlashOffers, allComboKitVariants, allBosGroups] = await Promise.all([
      allKitIds.length > 0 && allKitWarehouseIds.length > 0
        ? CompanyMargin.find({
          warehouse_id: { $in: allKitWarehouseIds },
          combo_kit_id: { $in: allKitIds },
          is_active: true,
          deleted_at: null
        }).lean()
        : Promise.resolve([]),
      allKitIds.length > 0
        ? CompanyMargin.find({
          combo_kit_id: { $in: allKitIds },
          is_active: true,
          deleted_at: null
        }).sort({ updated_at: -1 }).lean()
        : Promise.resolve([]),
      allKitWarehouseIds.length > 0 && uniqueAllSkuIds.length > 0
        ? WarehouseStock.find({
          warehouse_id: { $in: allKitWarehouseIds },
          sku_id: { $in: uniqueAllSkuIds }
        }).lean()
        : Promise.resolve([]),
      OfferMaster.find(flashSaleBulkFilter).lean(),
      ComboKitVariant.find({ deleted_at: null, is_active: { $ne: false } }).lean(),
      BosKit.find({ deleted_at: null, is_active: { $ne: false } }).lean()
    ]);

    const bosGroupMap = new Map();
    for (const bg of (allBosGroups || [])) {
      bosGroupMap.set(String(bg._id), bg);
    }

    const whMarginMap = new Map();
    for (const m of whMargins) {
      const k = `${m.warehouse_id?.toString()}_${m.combo_kit_id?.toString()}`;
      if (!whMarginMap.has(k)) whMarginMap.set(k, m);
    }
    const fallbackMarginMap = new Map();
    for (const m of fallbackMargins) {
      const k = m.combo_kit_id?.toString();
      if (k && !fallbackMarginMap.has(k)) fallbackMarginMap.set(k, m);
    }
    const whStockGroupMap = new Map();
    for (const st of allWhStocks) {
      const k = st.warehouse_id?.toString();
      if (!k) continue;
      if (!whStockGroupMap.has(k)) whStockGroupMap.set(k, []);
      whStockGroupMap.get(k).push(st);
    }

    // Process each kit
    const processedKits = [];
    for (const kit of kits) {
      const activation = activations.find(a => a.combo_kit_id?.toString() === kit._id.toString());
      const kitClusterRulesForWh = clusterPricingRulesByKit.get(kit._id.toString()) || [];
      const priorityWhIds = kitClusterRulesForWh
        .filter(r => r.warehouse_id)
        .sort((a, b) => Number(a.routing_priority || 1) - Number(b.routing_priority || 1))
        .map(r => r.warehouse_id);
      const candidateWhIds = [];
      for (const wid of [...priorityWhIds, activation?.warehouse_id, ...warehouseIds]) {
        if (wid && !candidateWhIds.some(c => String(c) === String(wid))) {
          candidateWhIds.push(wid);
        }
      }
      let warehouseId = candidateWhIds[0];

      // Gather unique SKU IDs for this kit
      const uniqueSkuIds = [];
      const addSku = (id) => {
        if (id && !uniqueSkuIds.some(s => s.toString() === id.toString())) {
          uniqueSkuIds.push(id);
        }
      };
      (kit.base_components || []).forEach(bc => { if (bc.sku_id) addSku(bc.sku_id); });
      (kit.bos_kits || []).forEach(bk => { if (bk.sku_id) addSku(bk.sku_id); });

      // Calculate base price
      let totalBasePrice = 0;
      if (kit.base_components && Array.isArray(kit.base_components)) {
        kit.base_components.forEach(bc => {
          if (bc.sku_id) {
            const price = priceMap[bc.sku_id.toString()] || 0;
            totalBasePrice += price * (bc.quantity || bc.qty || 1);
          }
        });
      }
      if (kit.bos_kits && Array.isArray(kit.bos_kits)) {
        kit.bos_kits.forEach(bk => {
          if (bk.sku_id) {
            const price = priceMap[bk.sku_id.toString()] || 0;
            totalBasePrice += price * (bk.quantity || bk.qty || 1);
          }
        });
      }

      // Fallback base price if priceMap yields 0 (prioritize cached base price and selling price)
      if (totalBasePrice === 0) {
        if (Number(kit.base_price_cached) > 0) {
          totalBasePrice = Number(kit.base_price_cached);
        } else if (Number(activation?.base_price_cached) > 0) {
          totalBasePrice = Number(activation.base_price_cached);
        } else if (Number(kit.selling_price_cached) > 0) {
          totalBasePrice = Math.round(Number(kit.selling_price_cached) / 1.07);
        } else if (kit.base_price_paise) {
          totalBasePrice = kit.base_price_paise / 100;
        } else if (kit.base_price) {
          totalBasePrice = kit.base_price;
        } else if (kit.price) {
          totalBasePrice = kit.price;
        } else {
          const cap = kit.capacity || 3;
          totalBasePrice = cap * 42000;
        }
      }

      // Get margin (from pre-batched Maps)
      let marginDoc = whMarginMap.get(`${warehouseId?.toString()}_${kit._id.toString()}`) || fallbackMarginMap.get(kit._id.toString()) || null;

      const standardMargin = marginDoc ? (marginDoc.standard_margin || 15) : 15;
      const showcaseMargin = marginDoc ? (marginDoc.showcase_margin || 25) : 25;
      const poDiscountedMargin = marginDoc ? (marginDoc.po_discounted_margin || 10) : 10;

      const gstRate = marginDoc?.gst_rate ?? shopSettings.gst_rate ?? 13.8;

      // When kit has selling_price_cached and totalBasePrice aligns with base_price_cached,
      // standardPrice before GST should strictly be kit.selling_price_cached to align 100% with quotation engine
      let standardPrice;
      if (Number(kit.selling_price_cached) > 0 && (totalBasePrice === 0 || Math.abs(totalBasePrice - Number(kit.base_price_cached || 0)) < 1)) {
        standardPrice = Math.round(Number(kit.selling_price_cached) * (1 + (gstRate / 100)));
      } else {
        standardPrice = calculatePriceWithMarginAndGst(totalBasePrice, standardMargin, gstRate);
      }

      // Apply Cluster-wise Pricing & Validity Rules (no fallback to default if mandatory & missing)
      const nowDate = new Date();
      const kitClusterRules = clusterPricingRulesByKit.get(kit._id.toString()) || [];
      const kitLevelRule = kitClusterRules.find((r) => !r.variant_id) || kitClusterRules[0] || null;
      let priceMissingForCluster = false;
      let clusterPricingApplied = false;
      let activePricingRuleId = kitLevelRule?._id || null;
      let activePricingVersion = kitLevelRule?.pricing_version || 1;
      if (kitLevelRule) {
        const withinFrom = !kitLevelRule.valid_from || new Date(kitLevelRule.valid_from) <= nowDate;
        const withinTo = !kitLevelRule.valid_to || new Date(kitLevelRule.valid_to) >= nowDate;
        const isDateValid = withinFrom && withinTo;
        const chosenClusterRate = kitLevelRule.special_price ?? kitLevelRule.cluster_selling_price ?? null;
        if (isDateValid && chosenClusterRate != null && Number(chosenClusterRate) > 0) {
          standardPrice = Math.round(Number(chosenClusterRate));
          clusterPricingApplied = true;
        } else if (kitLevelRule.is_price_mandatory) {
          standardPrice = 0;
          priceMissingForCluster = true;
        }
      }
      const premiumPrice = calculatePriceWithMarginAndGst(totalBasePrice, showcaseMargin, gstRate);
      const basicPrice = calculatePriceWithMarginAndGst(totalBasePrice, poDiscountedMargin, gstRate);

      // Fetch warehouse stock for these SKUs, falling back to next-priority eligible warehouse if primary has 0 stock
      const buildStockMapForWarehouse = (targetWhId) => {
        const map = {};
        if (!targetWhId || uniqueSkuIds.length === 0) return map;
        const skuIdStrSet = new Set(uniqueSkuIds.map(id => id.toString()));
        const stocks = (whStockGroupMap.get(targetWhId.toString()) || []).filter(
          s => s.sku_id && skuIdStrSet.has(s.sku_id.toString())
        );
        stocks.forEach(stock => {
          if (stock.sku_id) {
            const skuIdStr = stock.sku_id.toString();
            const depletedQty = skuDepletion[skuIdStr] || 0;
            const keyLookup = `${targetWhId.toString()}_${skuIdStr}`;
            const reservedQty = reservedSKUsMap[keyLookup] || 0;
            const bookedQty = bookedSKUsMap[keyLookup] || 0;
            const isPanel = panelSkuIdsMap[skuIdStr];
            const deductQty = (isPanel ? reservedQty : depletedQty) + bookedQty;
            map[skuIdStr] = Math.max(0, (stock.qty || 0) - deductQty);
          }
        });
        return map;
      };

      let stockMap = buildStockMapForWarehouse(warehouseId);
      const hasMissingStockInPrimary = (kit.base_components || []).some(
        bc => bc.sku_id && (stockMap[bc.sku_id.toString()] || 0) < (bc.quantity || 1)
      );
      if (hasMissingStockInPrimary && candidateWhIds.length > 1) {
        for (let wIdx = 1; wIdx < candidateWhIds.length; wIdx++) {
          const altWhId = candidateWhIds[wIdx];
          const altMap = buildStockMapForWarehouse(altWhId);
          const altHasStock = (kit.base_components || []).every(
            bc => !bc.sku_id || (altMap[bc.sku_id.toString()] || 0) >= (bc.quantity || 1)
          );
          if (altHasStock) {
            warehouseId = altWhId;
            stockMap = altMap;
            break;
          }
        }
      }

      // Check stock status for each SKU and determine max kits we can construct
      let availableStockKits = Infinity;
      if (kit.base_components && Array.isArray(kit.base_components)) {
        kit.base_components.forEach(bc => {
          if (bc.sku_id) {
            const skuIdStr = bc.sku_id.toString();
            if (panelSkuIdsMap[skuIdStr]) {
              const availableQty = stockMap[skuIdStr] || 0;
              const requiredQty = bc.quantity || 1;
              const maxForThisSku = Math.floor(availableQty / requiredQty);
              if (maxForThisSku < availableStockKits) {
                availableStockKits = maxForThisSku;
              }
            }
          }
        });
      }

      // Ensure active kits are in stock unless explicitly out of stock
      let kitInStockForced = true;
      let availableStockKitsForced = 50;

      if (availableStockKits !== Infinity && availableStockKits > 0) {
        availableStockKitsForced = availableStockKits;
        kitInStockForced = true;
      } else if (kit.stock_quantity !== undefined && kit.stock_quantity !== null) {
        availableStockKitsForced = kit.stock_quantity;
        kitInStockForced = kit.stock_quantity > 0;
      }

      // Check limited stock badge status (Logic removed)
      const threshold = 0;
      const displayBadge = false;
      const displayPopup = false;

      // Check flash sale (from pre-batched candidateFlashOffers)
      const kitIdStrFlash = kit._id.toString();
      const flashSaleDoc = candidateFlashOffers.find(o => {
        const prods = Array.isArray(o.products_applicable) ? o.products_applicable : [];
        return prods.length === 0 || prods.some(pid => pid?.toString() === kitIdStrFlash);
      }) || null;

      // Compute bulk pack details using saved bulk tier settings
      const getBulkPackForPrice = (variantAdditionalPrice = 0, variantWorthPrice = 0) => {
        if (!bulkSettingDoc || !bulkSettingDoc.is_bulk_enabled) return null;
        if (!bulkSettingDoc.apply_to_variants) return null;
        const kitsPerPack = bulkSettingDoc.kits_per_bulk || 4;
        const tiers = [];

        const showcasePriceForVariant = premiumPrice + variantWorthPrice;

        if (bulkSettingDoc.bulk_tiers && Array.isArray(bulkSettingDoc.bulk_tiers)) {
          bulkSettingDoc.bulk_tiers.forEach(tier => {
            const bulkBasePrice = calculatePriceWithMarginAndGst(totalBasePrice, tier.margin, gstRate);
            const bulkPricePerKit = bulkBasePrice + Math.round(variantAdditionalPrice * (1 + (gstRate / 100)));

            const savingsPerKit = Math.max(0, showcasePriceForVariant - bulkPricePerKit);
            const packDiscountPercent = showcasePriceForVariant > 0
              ? Math.round((savingsPerKit / showcasePriceForVariant) * 100)
              : 0;
            const totalPackPrice = bulkPricePerKit * kitsPerPack;
            const totalSavingsPerPack = savingsPerKit * kitsPerPack;

            tiers.push({
              quantity: tier.quantity,
              margin: tier.margin,
              pricePerKitAfterDiscount: bulkPricePerKit,
              packDiscountPercent,
              totalPackPrice,
              totalSavingsPerPack
            });
          });
        }

        if (tiers.length > 0) {
          const firstTier = tiers[0];
          return {
            kitsPerPack,
            packDiscountPercent: firstTier.packDiscountPercent,
            pricePerKitAfterDiscount: firstTier.pricePerKitAfterDiscount,
            totalPackPrice: firstTier.totalPackPrice,
            totalSavingsPerPack: firstTier.totalSavingsPerPack,
            tiers
          };
        }
        return null;
      };

      // Gather assigned variant IDs
      const assignedVariantIds = [];
      if (kit.variant_ids && Array.isArray(kit.variant_ids)) {
        kit.variant_ids.forEach(id => {
          if (id) assignedVariantIds.push(id.toString());
        });
      }
      if (kit.variant_id && !assignedVariantIds.includes(kit.variant_id.toString())) {
        assignedVariantIds.push(kit.variant_id.toString());
      }

      const variants = [];

      const rawSolarKit = solarKits.find(sk => sk._id.toString() === (kit.solar_kit_id?._id || kit.solar_kit_id)?.toString());
      const catId = rawSolarKit?.category_id || null;
      const subCatId = rawSolarKit?.subcategory_id || null;
      const typeMapId = rawSolarKit?.type_id || null;
      const rangeId = typeof kit.project_range_id === 'object' ? kit.project_range_id?._id : kit.project_range_id;

      // Match configs that either match this kit's category/type/range OR explicitly link a variant to kit._id
      const matchingConfigs = allComboKitVariants.filter(cfg => {
        const hasDirectKitVariant = (cfg.variants || []).some(
          v => v.combo_kit_id && String(v.combo_kit_id) === String(kit._id)
        );
        if (hasDirectKitVariant) return true;
        if (assignedVariantIds.length === 0) return false;
        if (catId && String(cfg.category_id || '') !== String(catId)) return false;
        if (subCatId && String(cfg.subcategory_id || '') !== String(subCatId)) return false;
        if (typeMapId && String(cfg.type_id || '') !== String(typeMapId)) return false;
        if (rangeId && String(cfg.project_range_id || '') !== String(rangeId)) return false;
        if (kit.country_id && String(cfg.country_id || '') !== String(kit.country_id)) return false;
        return true;
      });

      const seenVariantIds = new Set();
      matchingConfigs.forEach(customConfig => {
        if (customConfig && customConfig.variants && customConfig.variants.length > 0) {
          customConfig.variants.forEach(v => {
            if (v.is_active === false) return;
            const vidStr = v._id ? v._id.toString() : '';
            if (vidStr && seenVariantIds.has(vidStr)) return;
            const isDirectMatch = v.combo_kit_id && String(v.combo_kit_id) === String(kit._id);
            const isAssignedMatch = vidStr && assignedVariantIds.includes(vidStr);
            if (!isDirectMatch && !isAssignedMatch) return;
            if (vidStr) seenVariantIds.add(vidStr);

            const effectiveClusterIds = [
              ...(Array.isArray(matchedFranchiseClusterIds) ? matchedFranchiseClusterIds.map(id => String(id)) : []),
              ...(clusterId ? [String(clusterId)] : [])
            ];
            if (Array.isArray(v.cluster_ids) && v.cluster_ids.length > 0 && effectiveClusterIds.length > 0) {
              const allowedInCluster = v.cluster_ids.some(cid => effectiveClusterIds.includes(String(cid)));
              if (!allowedInCluster) return;
            }
            if (Array.isArray(v.warehouse_ids) && v.warehouse_ids.length > 0 && warehouseId) {
              const allowedInWh = v.warehouse_ids.some(wid => String(wid) === String(warehouseId));
              if (!allowedInWh) return;
            }
            {
              const variantClusterRule = kitClusterRules.find((r) => r.variant_id && String(r.variant_id) === v._id.toString()) || kitLevelRule;
              if (variantClusterRule && variantClusterRule.is_variant_authorized === false) return;

              const addPrice = Number(v.additional_price || 0);
              const worthPrice = Number(v.worth_price || 0);

              let effectiveVariantBase = standardPrice;
              let vPriceMissing = priceMissingForCluster;
              let vClusterApplied = clusterPricingApplied;
              let vRuleId = activePricingRuleId;
              let vRuleVersion = activePricingVersion;

              if (variantClusterRule && variantClusterRule.variant_id) {
                const vWithinFrom = !variantClusterRule.valid_from || new Date(variantClusterRule.valid_from) <= nowDate;
                const vWithinTo = !variantClusterRule.valid_to || new Date(variantClusterRule.valid_to) >= nowDate;
                const vRate = variantClusterRule.special_price ?? variantClusterRule.cluster_selling_price ?? null;
                vRuleId = variantClusterRule._id;
                vRuleVersion = variantClusterRule.pricing_version || 1;
                if (vWithinFrom && vWithinTo && vRate != null && Number(vRate) > 0) {
                  effectiveVariantBase = Math.round(Number(vRate));
                  vPriceMissing = false;
                  vClusterApplied = true;
                } else if (variantClusterRule.is_price_mandatory) {
                  effectiveVariantBase = 0;
                  vPriceMissing = true;
                }
              }

              const variantOurPrice = vPriceMissing ? 0 : (variantClusterRule?.variant_id && vClusterApplied ? effectiveVariantBase : (effectiveVariantBase + Math.round(addPrice * (1 + (gstRate / 100)))));
              const variantMarketPrice = premiumPrice + Math.round(worthPrice * (1 + (gstRate / 100)));
              const savings = Math.max(0, variantMarketPrice - variantOurPrice);
              const discountPercent = variantMarketPrice > 0
                ? Math.round((savings / variantMarketPrice) * 100)
                : 0;

              const tierBenefits = (v.additional_features || []).map(f => {
                if (typeof f === 'object' && f !== null) {
                  const symbol = "₹";
                  let base = f.name || "Feature";
                  if (f.is_free) {
                    base += ` (FREE - worth ${symbol}${(f.price || 0).toLocaleString('en-IN')})`;
                  } else {
                    base += ` (worth ${symbol}${(f.price || 0).toLocaleString('en-IN')})`;
                  }
                  if (f.description) {
                    base += `: ${f.description}`;
                  }
                  return base;
                }
                return String(f);
              });

              const resolvedBosGroup = v.bos_group_id ? bosGroupMap.get(String(v.bos_group_id)) : null;
              const rawBosItems = (Array.isArray(v.bos_items) && v.bos_items.length > 0)
                ? v.bos_items
                : (resolvedBosGroup?.items && resolvedBosGroup.items.length > 0)
                  ? resolvedBosGroup.items
                  : (resolvedBosGroup?.components || []).map(c => ({ name: c, quantity: 1, charge_type: 'included', price: 0, is_available: true }));
              const normalizedBosItems = rawBosItems.map(bi => ({
                name: bi.item_name || bi.name || 'BOS Item',
                quantity: Math.max(1, Number(bi.quantity || 1)),
                description: bi.description || '',
                chargeType: bi.charge_type || 'included',
                price: Number(bi.price || 0),
                isAvailable: bi.is_available !== false,
                exclusionNote: bi.exclusion_note || ''
              }));

              variants.push({
                variantId: v._id,
                variantCode: v.variant_code || null,
                comboKitId: v.combo_kit_id || kit._id,
                productTier: v.name,
                tierColor: v.color || null,
                capacityKw: v.capacity_kw != null ? Number(v.capacity_kw) : (kit.capacity || null),
                warranty: v.warranty || null,
                specifications: v.specifications || {},
                bosGroupId: v.bos_group_id || null,
                bosGroupName: (kitLevelRule?.is_bos_authorized === false) ? null : (resolvedBosGroup?.name || null),
                bosExclusions: (kitLevelRule?.is_bos_authorized === false) ? [] : (resolvedBosGroup?.exclusions || []),
                bosItems: (kitLevelRule?.is_bos_authorized === false) ? [] : normalizedBosItems,
                pricingRuleId: vRuleId,
                pricingVersion: vRuleVersion,
                clusterPricingApplied: vClusterApplied,
                priceMissingForCluster: vPriceMissing,
                tierBenefits,
                additionalPrice: addPrice,
                worthPrice,
                savings,
                discountPercent,
                marketPrice: variantMarketPrice,
                ourPrice: variantOurPrice,
                gstRate,
                gstIncluded: variantOurPrice - Math.round(variantOurPrice / (1 + (gstRate / 100))),
                includedDeliveryCharge: 0,
                inStock: kitInStockForced,
                availableStock: availableStockKitsForced,
                bulkPack: getBulkPackForPrice(addPrice, worthPrice)
              });
            }
          });
        }
      });

      if (variants.length === 0) {
        variants.push({
          productTier: "Basic",
          tierColor: null,
          tierBenefits: [],
          additionalPrice: 0,
          worthPrice: 0,
          savings: Math.max(0, premiumPrice - standardPrice),
          discountPercent: premiumPrice > 0 ? Math.round(((premiumPrice - standardPrice) / premiumPrice) * 100) : 0,
          marketPrice: premiumPrice,
          ourPrice: standardPrice,
          gstRate,
          gstIncluded: standardPrice - Math.round(standardPrice / (1 + (gstRate / 100))),
          includedDeliveryCharge: 0,
          inStock: kitInStockForced,
          availableStock: availableStockKitsForced,
          bulkPack: getBulkPackForPrice(0, 0)
        });
      }

      const baseComponents = [];

      if (kit.base_components && Array.isArray(kit.base_components)) {
        kit.base_components.forEach(bc => {
          const skuInfo = skusMap[bc.sku_id?.toString()];
          if (!skuInfo) return;
          const p = skuInfo.product;
          const b = skuInfo.brand;

          const pName = (p?.name || "").toLowerCase();
          const skuCode = (skuInfo.sku_code || "").toUpperCase();
          const subName = (skuInfo.subtype?.name || "").toLowerCase();
          const templateIdStr = p?.template_id?.toString() || bc.template_id?.toString() || "";

          const isInverter = (
            pName.includes("inverter") ||
            skuCode.startsWith("INV-") ||
            subName.includes("inverter")
          );

          const isPanel = !isInverter && (
            (templateIdStr && solarPanelTemplateIds.includes(templateIdStr)) ||
            Boolean(panelSkuIdsMap[bc.sku_id?.toString()]) ||
            skuCode.startsWith("SOL-") ||
            /bifacial|topcon|mono|poly|dcr|panel|module/.test(subName) ||
            pName.includes("module") ||
            pName.includes("panel") ||
            pName.includes("pv") ||
            pName.includes("wp") ||
            pName.includes("solar")
          );

          const actualType = isPanel ? "panel" : isInverter ? "inverter" : "other";

          let img = (skuInfo.image && !skuInfo.image.includes("default")) ? skuInfo.image : (p.image && !p.image.includes("default")) ? p.image : "";
          if (img && img.startsWith("/")) {
            img = `http://localhost:5000${img}`;
          }

          const componentAttributes = resolveComponentAttributes(skuInfo, p, b, p?.name || skuInfo.subtype?.name);

          let wattage = 0;
          const wattMatch = (skuCode + " " + pName).match(/(\d+)\s*(W|WP)\b/i);
          if (wattMatch) wattage = parseInt(wattMatch[1]);
          const wattAttr = componentAttributes.find(a => a.name.toLowerCase().includes("watt") || a.name.toLowerCase().includes("pmax"));
          if (!wattage && wattAttr) wattage = parseInt(wattAttr.value) || 0;

          let efficiency = 0;
          const effAttr = componentAttributes.find(a => a.name.toLowerCase().includes("efficiency"));
          if (effAttr) efficiency = parseFloat(effAttr.value) || 0;
          if (!efficiency && isPanel) efficiency = 21.5;

          let warranty = null;
          const warrantyAttr = componentAttributes.find(a => a.name.toLowerCase().includes("warranty"));
          if (warrantyAttr) warranty = parseInt(warrantyAttr.value) || null;
          if (!warranty && isPanel) warranty = 25;
          if (!warranty && isInverter) warranty = (skuCode.includes("MICR") || pName.includes("micro")) ? 10 : 5;

          let capacity = 0;
          const capAttr = componentAttributes.find(a => {
            const name = a.name.toLowerCase();
            return name.includes("capacity") || name.includes("power rating") || name.includes("rated power");
          });
          if (capAttr) {
            const valStr = String(capAttr.value || "");
            const num = parseFloat(valStr) || 0;
            if (/w\b/i.test(valStr) && !/kw/i.test(valStr)) {
              capacity = num / 1000;
            } else if (num >= 100) {
              capacity = num / 1000;
            } else {
              capacity = num;
            }
          }
          if (!capacity && isInverter) {
            const kwMatch = (skuCode + " " + pName).match(/(\d+(\.\d+)?)\s*KW\b/i);
            const wMatch = (skuCode + " " + pName).match(/(\d+)\s*W\b/i);
            if (kwMatch) {
              capacity = parseFloat(kwMatch[1]);
            } else if (wMatch) {
              capacity = parseInt(wMatch[1]) / 1000;
            } else if (kit.capacity) {
              capacity = Number(kit.capacity);
            }
          }
          if (capacity >= 100) {
            capacity = capacity / 1000;
          }

          let inverterTypeVal = "";
          const typeAttr = componentAttributes.find(a => a.name.toLowerCase().includes("inverter type") || (a.name.toLowerCase().includes("type") && !a.name.toLowerCase().includes("technology")));
          if (typeAttr) inverterTypeVal = typeAttr.value || "";
          if (!inverterTypeVal && isInverter) {
            if (skuCode.includes("MICR") || pName.includes("micro")) {
              inverterTypeVal = "Microinverter";
            } else if (skuCode.includes("STRI") || pName.includes("string")) {
              inverterTypeVal = "String Inverter";
            } else if (skuInfo.subtype?.name) {
              inverterTypeVal = skuInfo.subtype.name.toLowerCase().includes("inverter") ? skuInfo.subtype.name : `${skuInfo.subtype.name} Inverter`;
            } else {
              inverterTypeVal = "On-Grid Inverter";
            }
          }

          let techType = skuInfo.subtype?.name || "";
          if (!techType && isPanel) {
            if (/bifacial/i.test(pName) || /BIFA/i.test(skuCode)) techType = "Bifacial";
            else if (/topcon/i.test(pName) || /TOPC/i.test(skuCode)) techType = "TOPCon";
            else if (/mono/i.test(pName) || /MONO/i.test(skuCode)) techType = "Mono PERC";
            else if (/poly/i.test(pName) || /POLY/i.test(skuCode)) techType = "Polycrystalline";
            else techType = "Monocrystalline";
          }

          let inverterCategoryVal = p?.name || "";

          baseComponents.push({
            id: bc.sku_id.toString(),
            name: p?.name || skuInfo.subtype?.name || "Component",
            brandName: b?.brand_name || "",
            skuCode: skuInfo.sku_code,
            quantity: bc.quantity || 0,
            image: img || null,
            datasheet: p?.datasheet || null,
            actualType,

            // Mapping matching frontend keys exactly
            technologyType: techType || skuInfo.subtype?.name || "",
            wattPerPanel: wattage,
            efficiencyPercent: efficiency,
            warrantyYears: warranty,
            capacityKW: capacity,
            category: inverterCategoryVal,
            inverterImage: img || null,
            panelImage: img || null,
            type: inverterTypeVal || actualType,
            attributes: componentAttributes
          });
        });
      }

      const firstPanel = baseComponents.find(c => c.actualType === "panel");
      const firstInverter = baseComponents.find(c => c.actualType === "inverter");

      let panelDimension = null;
      if (firstPanel) {
        const dimAttr = firstPanel.attributes.find(a => {
          const n = a.name.toLowerCase();
          return n.includes("dimension") || n.includes("size");
        });
        if (dimAttr) panelDimension = dimAttr.value;
      }

      let bosBrandName = "";
      const bosIncludedList = [];
      let bosImage = "";

      const bosComponents = [];
      if (kit.bos_kits && Array.isArray(kit.bos_kits)) {
        kit.bos_kits.forEach(bk => {
          const skuInfo = skusMap[bk.sku_id?.toString()];
          const name = bk.name || skuInfo?.product?.name || "BOS Component";

          const componentAttributes = resolveComponentAttributes(skuInfo, skuInfo?.product, skuInfo?.brand, name);

          const compImg =
            (skuInfo?.image && !skuInfo.image.includes("default"))
              ? skuInfo.image
              : (skuInfo?.product?.image && !skuInfo.product.image.includes("default"))
                ? skuInfo.product.image
                : "";
          let finalCompImage = "";
          if (compImg) {
            if (compImg.startsWith("/")) {
              finalCompImage = `http://localhost:5000${compImg}`;
            } else {
              finalCompImage = compImg;
            }
          }

          bosComponents.push({
            name,
            quantity: bk.quantity || bk.qty || 1,
            skuCode: skuInfo?.sku_code || "",
            attributes: componentAttributes,
            image: finalCompImage || null,
            datasheet: skuInfo?.product?.datasheet || bk.datasheet || null
          });

          bosIncludedList.push(name);
          if (skuInfo && skuInfo.brand && !bosBrandName) {
            bosBrandName = skuInfo.brand.brand_name;
          }
          if (finalCompImage && !bosImage) {
            bosImage = finalCompImage;
          }
        });
      }

      const catObj = kit.solar_kit_id?.category_id || {};
      let categoryName = catObj.name;
      let indObj = catObj.industry_type_id ? industryTypes.find(i => i._id.toString() === catObj.industry_type_id.toString()) : null;
      if (!indObj) {
        const matchedCat = categories.find(c => c._id?.toString() === catObj._id?.toString() || (c.name && catObj.name && c.name.toLowerCase() === catObj.name.toLowerCase()));
        if (matchedCat && matchedCat.industry_type_id) {
          indObj = industryTypes.find(i => i._id.toString() === matchedCat.industry_type_id.toString());
          if (!categoryName) categoryName = matchedCat.name;
        }
      }
      if (!indObj) {
        const kitNameLower = (kit.name || "").toLowerCase();
        if (kitNameLower.includes("commercial") || kitNameLower.includes("industrial") || kitNameLower.includes("c&i") || kitNameLower.includes("factory")) {
          indObj = industryTypes.find(i => i.name.toLowerCase().includes("commercial") || i.name.toLowerCase().includes("c&i"));
        } else if (kitNameLower.includes("pump") || kitNameLower.includes("agri") || kitNameLower.includes("kusum") || kitNameLower.includes("irrigation")) {
          indObj = industryTypes.find(i => i.name.toLowerCase().includes("agri") || i.name.toLowerCase().includes("pump"));
        } else if (kitNameLower.includes("utility") || kitNameLower.includes("megawatt") || kitNameLower.includes("floating") || kitNameLower.includes("ground mount") || kitNameLower.includes("mw")) {
          indObj = industryTypes.find(i => i.name.toLowerCase().includes("utility"));
        } else {
          indObj = industryTypes.find(i => i.name.toLowerCase().includes("residential")) || industryTypes[0];
        }
      }
      const industryTypeName = indObj ? indObj.name : "Residential Solar";
      const industryTypeId = indObj ? indObj._id.toString() : null;
      if (!categoryName) categoryName = "Rooftop";

      const subCategoryObj = kit.solar_kit_id?.subcategory_id || {};
      const subCategoryName = subCategoryObj.name || "Residential";
      const subCategoryColor = subCategoryObj.color || null;
      const subCategoryImage = subCategoryObj.image || null;

      const kitBrandDoc = kit.brand_id ? brands.find(b => b._id.toString() === kit.brand_id.toString()) : null;
      const finalBrandName = kitBrandDoc ? kitBrandDoc.brand_name : (firstPanel ? firstPanel.brandName : "");

      // Compile all component datasheets
      const kitDatasheets = [];
      const seenDatasheetUrls = new Set();

      // If combokit itself has a datasheet, add it as primary system datasheet
      if (kit.datasheet) {
        seenDatasheetUrls.add(kit.datasheet);
        kitDatasheets.push({
          id: kit._id.toString(),
          productName: `${kit.name} — System Datasheet`,
          brandName: finalBrandName || "SolarKit",
          skuCode: "SYSTEM-SPEC",
          componentType: "Combo Kit Complete Datasheet",
          datasheetUrl: kit.datasheet,
          hasDatasheet: true,
          quantity: 1,
          image: kit.kit_image
        });
      }

      baseComponents.forEach(comp => {
        const item = {
          id: comp.id,
          productName: comp.name,
          brandName: comp.brandName,
          skuCode: comp.skuCode,
          componentType: comp.actualType === "panel" ? "Solar Panel" : comp.actualType === "inverter" ? "Inverter" : (comp.technologyType || "Component"),
          datasheetUrl: comp.datasheet || null,
          hasDatasheet: !!comp.datasheet,
          quantity: comp.quantity,
          image: comp.image
        };
        if (comp.datasheet) {
          if (!seenDatasheetUrls.has(comp.datasheet)) {
            seenDatasheetUrls.add(comp.datasheet);
            kitDatasheets.push(item);
          }
        } else {
          kitDatasheets.push(item);
        }
      });

      // Include Complete BOS Kit in kitDatasheets
      if (bosComponents.length > 0 || (kit.bos_kits && kit.bos_kits.length > 0)) {
        const bosCount = bosComponents.length || kit.bos_kits?.length || 0;
        const bosItem = {
          id: "bos-kit-complete",
          productName: `Complete Balance of System (BOS) Kit (${bosCount} Components)`,
          brandName: bosBrandName || "SolarKits Certified",
          skuCode: kit.capacity ? `BOS-${kit.capacity}KW-KIT` : "BOS-KIT",
          componentType: "BOS Kit",
          datasheetUrl: kit.bos_datasheet || null,
          hasDatasheet: !!kit.bos_datasheet,
          quantity: 1,
          unit: "Set",
          image: bosImage || null,
          components: bosComponents,
          included: bosIncludedList
        };
        kitDatasheets.push(bosItem);
      }

      const mappedKit = {
        id: kit._id.toString(),
        hasNoAssignedVariants: assignedVariantIds.length === 0,
        brand: finalBrandName,
        kitName: kit.name,
        industryType: industryTypeName,
        industry_type_name: industryTypeName,
        industry_type_id: industryTypeId,
        category: categoryName,
        category_id: catObj._id ? catObj._id.toString() : null,
        subCategory: subCategoryName,
        subcategory_id: subCategoryObj._id ? subCategoryObj._id.toString() : null,
        usageType: subCategoryName,
        usageTypeColor: subCategoryColor,
        usageTypeImage: subCategoryImage,
        projectType: kit.solar_kit_id?.type_id?.name || "",
        projectRange: kit.project_range_id ? {
          id: kit.project_range_id._id.toString(),
          min: kit.project_range_id.min_value,
          max: kit.project_range_id.max_value,
          unit: kit.project_range_id.unit?.symbol || "kW",
          text: `${kit.project_range_id.min_value} - ${kit.project_range_id.max_value} ${kit.project_range_id.unit?.symbol || "kW"}`
        } : null,
        gstRate,
        gstIncluded: standardPrice - Math.round(standardPrice / (1 + (gstRate / 100))),
        ourPrice: standardPrice,
        marketPrice: premiumPrice,
        pricing: {
          showcaseMargin,
          standardMargin,
          poDiscountedMargin,
          basePrice: totalBasePrice,
          standardPrice,
          showcasePrice: premiumPrice,
          poPrice: basicPrice,
          gstRate,
          gstIncluded: standardPrice - Math.round(standardPrice / (1 + (gstRate / 100)))
        },
        marginPercent: standardMargin,
        bulkSetting: bulkSettingDoc ? {
          isEnabled: bulkSettingDoc.is_bulk_enabled,
          kitsPerBulk: bulkSettingDoc.kits_per_bulk,
          applyToVariants: bulkSettingDoc.apply_to_variants,
          tiers: (bulkSettingDoc.bulk_tiers || []).map(t => {
            const bulkPriceInclGst = calculatePriceWithMarginAndGst(totalBasePrice, t.margin, gstRate);
            return {
              quantity: t.quantity,
              margin: t.margin,
              pricePerKit: bulkPriceInclGst,
              discountVsShowcase: premiumPrice > 0
                ? Math.round(((premiumPrice - bulkPriceInclGst) / premiumPrice) * 100)
                : 0
            };
          })
        } : null,
        capacityKW: kit.capacity || 0,
        orderQuantities: (() => {
          const fromKit = (kit.order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
          const fromPricing = (marginDoc?.po_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
          const combined = [...new Set([...fromKit, ...fromPricing])].sort((a, b) => a - b);
          return combined.length > 0 ? combined : [100, 200, 400, 500, 1000];
        })(),
        order_quantities: (() => {
          const fromKit = (kit.order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
          const fromPricing = (marginDoc?.po_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
          const combined = [...new Set([...fromKit, ...fromPricing])].sort((a, b) => a - b);
          return combined.length > 0 ? combined : [100, 200, 400, 500, 1000];
        })(),
        looseOrderQuantities: (() => {
          const fromKit = (kit.loose_order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
          const fromPricing = (marginDoc?.loose_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
          const combined = [...new Set([...fromKit, ...fromPricing])].sort((a, b) => a - b);
          return combined.length > 0 ? combined : [5, 10, 15, 20, 25, 30];
        })(),
        loose_order_quantities: (() => {
          const fromKit = (kit.loose_order_quantities || []).map(Number).filter(n => !isNaN(n) && n > 0);
          const fromPricing = (marginDoc?.loose_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
          const combined = [...new Set([...fromKit, ...fromPricing])].sort((a, b) => a - b);
          return combined.length > 0 ? combined : [5, 10, 15, 20, 25, 30];
        })(),
        loose_order_pricing: marginDoc?.loose_order_pricing || [],
        po_order_pricing: marginDoc?.po_order_pricing || [],
        allow_trial_kit: Boolean(kit.allow_trial_kit),
        allowTrialKit: Boolean(kit.allow_trial_kit),
        trial_kit_for_po: kit.trial_kit_for_po !== undefined ? Boolean(kit.trial_kit_for_po) : true,
        trialKitForPo: kit.trial_kit_for_po !== undefined ? Boolean(kit.trial_kit_for_po) : true,
        trial_kit_for_loose: Boolean(kit.trial_kit_for_loose),
        trialKitForLoose: Boolean(kit.trial_kit_for_loose),
        trial_kit_quantity: kit.trial_kit_quantity !== undefined && kit.trial_kit_quantity !== null ? Math.max(1, Number(kit.trial_kit_quantity)) : 1,
        trialKitQuantity: kit.trial_kit_quantity !== undefined && kit.trial_kit_quantity !== null ? Math.max(1, Number(kit.trial_kit_quantity)) : 1,
        trial_kit_max_orders_per_buyer: kit.trial_kit_max_orders_per_buyer !== undefined ? Number(kit.trial_kit_max_orders_per_buyer) : 1,
        trialKitMaxOrdersPerBuyer: kit.trial_kit_max_orders_per_buyer !== undefined ? Number(kit.trial_kit_max_orders_per_buyer) : 1,
        trial_kit_purchased_count: (() => {
          const byId = trialCountByKitId[kit._id.toString()] || 0;
          const byName = kit.name ? (trialCountByKitId[kit.name.trim().toLowerCase()] || trialCountByKitId[kit.name] || 0) : 0;
          return Math.max(byId, byName);
        })(),
        trialKitPurchasedCount: (() => {
          const byId = trialCountByKitId[kit._id.toString()] || 0;
          const byName = kit.name ? (trialCountByKitId[kit.name.trim().toLowerCase()] || trialCountByKitId[kit.name] || 0) : 0;
          return Math.max(byId, byName);
        })(),
        trial_kit_limit_reached: (() => {
          const limit = kit.trial_kit_max_orders_per_buyer !== undefined ? Number(kit.trial_kit_max_orders_per_buyer) : 1;
          const byId = trialCountByKitId[kit._id.toString()] || 0;
          const byName = kit.name ? (trialCountByKitId[kit.name.trim().toLowerCase()] || trialCountByKitId[kit.name] || 0) : 0;
          const purchased = Math.max(byId, byName);
          return Boolean(limit > 0 && purchased >= limit);
        })(),
        trialKitLimitReached: (() => {
          const limit = kit.trial_kit_max_orders_per_buyer !== undefined ? Number(kit.trial_kit_max_orders_per_buyer) : 1;
          const byId = trialCountByKitId[kit._id.toString()] || 0;
          const byName = kit.name ? (trialCountByKitId[kit.name.trim().toLowerCase()] || trialCountByKitId[kit.name] || 0) : 0;
          const purchased = Math.max(byId, byName);
          return Boolean(limit > 0 && purchased >= limit);
        })(),
        trial_kit_available_stock: (() => {
          const byId = trialStockByKitId[kit._id.toString()];
          if (byId !== undefined) return byId;
          const byName = trialStockByName[(kit.name || '').trim().toLowerCase()];
          return byName !== undefined ? byName : 0;
        })(),
        trialKitAvailableStock: (() => {
          const byId = trialStockByKitId[kit._id.toString()];
          if (byId !== undefined) return byId;
          const byName = trialStockByName[(kit.name || '').trim().toLowerCase()];
          return byName !== undefined ? byName : 0;
        })(),
        is_trial_in_stock: (() => {
          const reqQty = kit.trial_kit_quantity !== undefined && kit.trial_kit_quantity !== null ? Math.max(1, Number(kit.trial_kit_quantity)) : 1;
          const byId = trialStockByKitId[kit._id.toString()];
          const stock = byId !== undefined ? byId : (trialStockByName[(kit.name || '').trim().toLowerCase()] || 0);
          return Boolean(kit.allow_trial_kit && stock >= reqQty && stock > 0);
        })(),
        isTrialInStock: (() => {
          const reqQty = kit.trial_kit_quantity !== undefined && kit.trial_kit_quantity !== null ? Math.max(1, Number(kit.trial_kit_quantity)) : 1;
          const byId = trialStockByKitId[kit._id.toString()];
          const stock = byId !== undefined ? byId : (trialStockByName[(kit.name || '').trim().toLowerCase()] || 0);
          return Boolean(kit.allow_trial_kit && stock >= reqQty && stock > 0);
        })(),
        description: kit.description || (kit.capacity ? `High quality solar kit of ${kit.capacity}kW capacity.` : ""),
        warrantyYears: (firstPanel && firstPanel.warrantyYears) || (firstInverter && firstInverter.warrantyYears) || null,
        generationEstimateKWhPerYear: kit.capacity ? Math.round(kit.capacity * 1400) : null,
        kitImage: (() => {
          let img = kit.kit_image || (firstPanel && firstPanel.image) || (firstInverter && firstInverter.image) || null;
          if (!img) return null;
          if (img.includes("localhost:3001")) return img.replace("localhost:3001", "localhost:5000");
          if (img.startsWith("http://") || img.startsWith("https://")) return img;
          return `http://localhost:5000/${img.startsWith('/') ? img.slice(1) : img}`;
        })(),
        panel: firstPanel ? {
          brandName: firstPanel.brandName,
          technologyType: firstPanel.technologyType,
          wattPerPanel: firstPanel.wattPerPanel,
          efficiencyPercent: firstPanel.efficiencyPercent,
          quantity: firstPanel.quantity,
          dimensionMM: panelDimension || null,
          warrantyYears: firstPanel.warrantyYears || null,
          panelImage: firstPanel.panelImage,
          datasheet: firstPanel.datasheet || null,
          attributes: firstPanel.attributes
        } : null,
        inverter: firstInverter ? {
          brandName: firstInverter.brandName,
          category: firstInverter.category,
          type: firstInverter.type,
          capacityKW: firstInverter.capacityKW,
          efficiencyPercent: firstInverter.efficiencyPercent,
          warrantyYears: firstInverter.warrantyYears || null,
          features: [],
          inverterImage: firstInverter.inverterImage,
          datasheet: firstInverter.datasheet || null,
          quantity: firstInverter.quantity,
          attributes: firstInverter.attributes
        } : null,
        includedComponents: baseComponents,
        datasheet: kit.datasheet || null,
        datasheets: kitDatasheets,
        hasDatasheet: !!kit.datasheet || kitDatasheets.some(d => d.hasDatasheet),
        BOSKit: {
          brandName: bosBrandName || "Generic",
          included: bosIncludedList,
          BOSKitImage: bosImage,
          components: bosComponents
        },
        variants,
        limitedStock: {
          displayBadge,
          displayPopup,
          quantityLeft: availableStockKitsForced,
          threshold
        },
        flashSale: flashSaleDoc ? {
          name: flashSaleDoc.offer_name,
          discountType: flashSaleDoc.discount_type,
          discountValue: flashSaleDoc.discount_value,
          endDate: flashSaleDoc.end_date,
          maxQty: flashSaleDoc.max_qty
        } : null
      };

      const bsInfo = bestSellerMap.get(kit._id.toString()) || null;
      mappedKit.is_best_seller = !!bsInfo;
      mappedKit.best_seller_badge = bsInfo ? bsInfo.badge_text : null;
      mappedKit.best_seller_priority = bsInfo ? bsInfo.priority : 999;
      mappedKit.best_seller_info = bsInfo;

      const gtInfo = govtTenderMap.get(kit._id.toString()) || null;
      mappedKit.is_govt_tender = !!gtInfo;
      mappedKit.is_regular_kit = !deauthorizedKitIdSet.has(kit._id.toString());
      mappedKit.govt_tender_badge = gtInfo ? gtInfo.display_tag : null;
      mappedKit.govt_tender_secondary_badge = gtInfo ? gtInfo.secondary_tag : null;
      mappedKit.govt_tender_name = gtInfo ? gtInfo.display_name : null;
      mappedKit.govt_tender_tagline = gtInfo ? gtInfo.tagline : null;
      mappedKit.govt_tender_description = gtInfo ? gtInfo.tender_description : null;
      mappedKit.govt_tender_image = gtInfo ? gtInfo.product_image : null;
      mappedKit.govt_tender_video = gtInfo ? gtInfo.product_video : null;
      mappedKit.govt_tender_dcr = gtInfo ? gtInfo.has_dcr_option : null;
      mappedKit.govt_tender_info = gtInfo;

      // Attach resolved payment milestones for multi-cart & milestone checkout separation
      const kitMilestoneRule = milestoneMap.get(kit._id.toString()) || defaultMilestoneDoc;
      const sortedMilestones = [...(kitMilestoneRule?.milestones || [])].sort((a, b) => a.milestone_number - b.milestone_number);
      const advM = sortedMilestones.find(m => m.milestone_number === 1) || sortedMilestones[0] || { percentage: 30, milestone_name: 'Advance Payment at Order Placement' };
      const remM = sortedMilestones.find(m => m.milestone_number === 2) || sortedMilestones[1] || { percentage: 70, milestone_name: 'Remaining Payment Before Dispatch' };

      mappedKit.payment_milestones = {
        config_id: kitMilestoneRule?._id ? String(kitMilestoneRule._id) : null,
        is_custom: Boolean(kitMilestoneRule && !kitMilestoneRule.is_default && kitMilestoneRule.kit_id),
        is_default: Boolean(!kitMilestoneRule || kitMilestoneRule.is_default),
        policy_name: kitMilestoneRule?.kit_name || (kitMilestoneRule?.is_default ? 'Global Default Policy' : 'ComboKit Payment Policy'),
        advance_percentage: Number(advM.percentage || 30),
        remaining_percentage: Number(remM.percentage || 70),
        milestones: sortedMilestones.length > 0 ? sortedMilestones : [
          { milestone_number: 1, milestone_name: 'Advance Payment', percentage: 30, stage_trigger: 'order_placement' },
          { milestone_number: 2, milestone_name: 'Before Dispatch', percentage: 70, stage_trigger: 'before_dispatch' }
        ]
      };

      processedKits.push(mappedKit);
    }

    if (typeof res.set === 'function') {
      res.set('Cache-Control', 'no-store');
    }
    return res.status(200).json({
      success: true,
      source: "db",
      data: processedKits,
    });

  } catch (error) {
    console.error("get_combo_kits_by_district error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────
// GET /shop/best-sellers?district_id=...&state_id=...
// Returns curated Best Seller combo kits for the selected district/state
// ─────────────────────────────────────────────────────────────────
const get_best_seller_kits = async (req, res) => {
  try {
    const { district_id, state_id, pincode } = req.query;

    let targetDistrictId = district_id;
    let targetStateId = state_id;
    const targetPincode = pincode ? pincode.trim() : null;
    let localityName = null;

    if (targetPincode && (!targetDistrictId || !mongoose.Types.ObjectId.isValid(targetDistrictId))) {
      const pDoc = await GeoLevel2.findOne({ 'pincodes.pincode': targetPincode, deleted_at: null }).lean().catch(() => null);
      if (pDoc) {
        targetDistrictId = pDoc._id.toString();
        if (pDoc.level_1) targetStateId = pDoc.level_1.toString();
        const matched = (pDoc.pincodes || []).find(p => String(p.pincode).trim() === targetPincode);
        if (matched && matched.locality) localityName = matched.locality;
        req.query.district_id = targetDistrictId;
      }
    }

    let resolvedKits = [];
    let emptyReason = null;
    const mockRes = {
      status: () => mockRes,
      set: () => mockRes,
      json: (payload) => {
        if (payload && payload.data) resolvedKits = payload.data;
        if (payload && payload.empty_reason) emptyReason = payload.empty_reason;
        return mockRes;
      }
    };

    await get_combo_kits_by_district(req, mockRes);

    let locationMeta = {
      state_name: targetStateId ? null : "Gujarat",
      district_name: targetDistrictId ? null : "Rajkot",
      pincode: targetPincode || null,
      locality: localityName || null,
      is_fallback: false
    };

    if (targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
      const distDoc = await GeoLevel2.findById(targetDistrictId).lean().catch(() => null);
      if (distDoc) {
        locationMeta.district_name = distDoc.name;
        locationMeta.district_id = distDoc._id;
        if (distDoc.level_1) {
          const stateDoc = await GeoLevel1.findById(distDoc.level_1).lean().catch(() => null);
          if (stateDoc) {
            locationMeta.state_name = stateDoc.name;
            locationMeta.state_id = stateDoc._id;
          }
        }
      }
    } else if (targetStateId && mongoose.Types.ObjectId.isValid(targetStateId)) {
      const stateDoc = await GeoLevel1.findById(targetStateId).lean().catch(() => null);
      if (stateDoc) {
        locationMeta.state_name = stateDoc.name;
        locationMeta.state_id = stateDoc._id;
        locationMeta.district_name = "All Districts";
      }
    }

    if (!resolvedKits || resolvedKits.length === 0) {
      return res.status(200).json({
        success: true,
        data: [],
        empty_reason: emptyReason || 'no_kits_activated',
        location: locationMeta
      });
    }

    // Best Seller auto-ranking by real India sales + Admin ON/OFF toggle (District > State > National)
    const BestSellerKit = require("../../../admin-panel/models/india_solarshop_db").BestSellerKit;
    const bsScopeOr = [{ state_id: null, district_id: null }];
    if (targetStateId && mongoose.Types.ObjectId.isValid(targetStateId)) {
      bsScopeOr.push({ state_id: new mongoose.Types.ObjectId(targetStateId), district_id: null });
    }
    if (targetDistrictId && mongoose.Types.ObjectId.isValid(targetDistrictId)) {
      bsScopeOr.push({ district_id: new mongoose.Types.ObjectId(targetDistrictId) });
    }
    const scopedConfigs = await BestSellerKit.find({
      $or: bsScopeOr,
      deleted_at: null
    }).lean().catch(() => []);

    // Pick highest-specificity config per kit: District (3) > State (2) > National (1)
    const scopedConfigMap = new Map();
    scopedConfigs.sort((a, b) => {
      const aScope = a.district_id ? 3 : (a.state_id ? 2 : 1);
      const bScope = b.district_id ? 3 : (b.state_id ? 2 : 1);
      return aScope - bScope;
    });
    scopedConfigs.forEach(cfg => {
      if (cfg.combo_kit_id) {
        scopedConfigMap.set(cfg.combo_kit_id.toString(), cfg);
      }
    });

    const nationalOrders = await mongoose.connection.db
      .collection('epc_orders')
      .find({ deleted_at: null, order_status: { $ne: 'cancelled' } })
      .toArray()
      .catch(() => []);

    const nationalSalesMap = {};
    nationalOrders.forEach(o => {
      (o.items || []).forEach(it => {
        const kId = (it.kit_id || '').toString();
        if (kId) {
          if (!nationalSalesMap[kId]) nationalSalesMap[kId] = { units: 0, orders: 0, revenue: 0 };
          nationalSalesMap[kId].units += Number(it.quantity) || 1;
          nationalSalesMap[kId].orders += 1;
          const rev = it.total_price_paise
            ? it.total_price_paise / 100
            : ((it.unit_price_paise || 0) * (it.quantity || 1)) / 100;
          nationalSalesMap[kId].revenue += rev;
        }
      });
    });

    // Exclude kits toggled OFF by Admin (is_active === false), then auto-rank by national sales
    const bestSellers = resolvedKits
      .filter(k => {
        const kId = (k.id || k._id || '').toString();
        const cfg = scopedConfigMap.get(kId);
        return cfg ? cfg.is_active !== false : true;
      })
      .map(k => {
        const kId = (k.id || k._id || '').toString();
        const cfg = scopedConfigMap.get(kId);
        const sales = nationalSalesMap[kId] || { units: 0, orders: 0, revenue: 0 };
        return {
          ...k,
          _sales_units: sales.units,
          _sales_orders: sales.orders,
          _sales_revenue: sales.revenue,
          _cfg_badge: cfg?.badge_text || null,
        };
      })
      .sort((a, b) => {
        if (b._sales_units !== a._sales_units) return b._sales_units - a._sales_units;
        if (b._sales_orders !== a._sales_orders) return b._sales_orders - a._sales_orders;
        return b._sales_revenue - a._sales_revenue;
      })
      .map((k, idx) => {
        const { _sales_units, _sales_orders, _sales_revenue, _cfg_badge, ...rest } = k;
        return {
          ...rest,
          is_best_seller: true,
          best_seller_priority: idx + 1,
          sales_volume: _sales_units,
          orders_count: _sales_orders,
          best_seller_badge: _cfg_badge || (idx === 0 ? '🔥 #1 Best Seller in India' : 'Our Best Seller'),
          best_seller_state: 'All India',
          best_seller_district: 'National Level',
        };
      });

    return res.status(200).json({
      success: true,
      data: bestSellers,
      location: locationMeta
    });

  } catch (error) {
    console.error("get_best_seller_kits error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────
// GET /shop/inventory-status?district_id=...
// Returns { kitId: availableStock } for all kits in that district
// Used for live frontend polling (every 30 seconds)
// ─────────────────────────────────────────────────────────────────
const get_inventory_status = async (req, res) => {
  try {
    const { district_id } = req.query;
    const invCacheKey = `inv:${district_id || 'default'}`;
    const cachedInv = inventoryStatusCache.get(invCacheKey);
    if (cachedInv) {
      return res.status(200).json(cachedInv);
    }

    let targetDistrictId = district_id;
    if (!targetDistrictId || !mongoose.Types.ObjectId.isValid(targetDistrictId)) {
      const defaultWarehouse = await CompanyWarehouse.findOne({
        warehouse_type: 'sub',
        is_active: true,
        deleted_at: null
      }).lean();
      if (defaultWarehouse?.level_2) {
        targetDistrictId = defaultWarehouse.level_2.toString();
      }
    }

    if (!targetDistrictId) {
      return res.status(200).json({ success: true, stock: {} });
    }

    // Find district to get cluster_id for warehouse check
    const districtDoc = await GeoLevel2.findById(targetDistrictId).lean();
    const clusterId = districtDoc?.cluster || null;

    // Resolve fulfillment warehouses (Priority 1: Cluster Routing, Priority 2: District sub, Priority 3: Master)
    const { warehouses } = await resolveWarehousesForLocation({
      targetDistrictId,
      clusterId,
      stateId: districtDoc?.level_1
    });

    if (warehouses.length === 0) {
      return res.status(200).json({ success: true, stock: {} });
    }

    const warehouseIds = warehouses.map(w => w._id);

    const activations = await WarehouseKitActivation.find({
      warehouse_id: { $in: warehouseIds },
      is_combokit_active: true,
      is_active: true,
      deleted_at: null
    }).lean();

    if (!activations || activations.length === 0) {
      return res.status(200).json({ success: true, stock: {} });
    }

    const kitIds = activations.map(a => a.combo_kit_id).filter(Boolean);
    const kits = await ComboKit.find({ _id: { $in: kitIds }, deleted_at: null }).lean();

    // Collect all SKU IDs
    const allSkuIds = [];
    kits.forEach(kit => {
      (kit.base_components || []).forEach(bc => { if (bc.sku_id) allSkuIds.push(bc.sku_id); });
      (kit.bos_kits || []).forEach(bk => { if (bk.sku_id) allSkuIds.push(bk.sku_id); });
    });
    const uniqueSkuIds = [...new Set(allSkuIds.map(id => id.toString()))].map(id => new mongoose.Types.ObjectId(id));

    // Fetch all warehouse stocks, reserved/booked maps, solar panel templates, SKUs, and settings in parallel
    const { ProductTemplate } = require("../../../admin-panel/models/core_db");
    const [warehouseStocks, reservedSKUsMap, bookedSKUsMap, solarPanelTemplates, skuDocs, shopSettingsRaw] = await Promise.all([
      WarehouseStock.find({ warehouse_id: { $in: warehouseIds }, sku_id: { $in: uniqueSkuIds } }).lean(),
      getReservedSKUsMap(warehouseIds),
      getBookedSKUsMap(warehouseIds),
      getCachedShopStatic('solar_panel_templates', () => ProductTemplate.find({ name: /solar panel/i }).lean()),
      ProductSku.find({ _id: { $in: uniqueSkuIds } }).lean(),
      SolarShopSettings.findOne({}).lean()
    ]);

    const physicalStockMap = {};
    warehouseStocks.forEach(s => {
      const key = s.sku_id.toString();
      physicalStockMap[key] = (physicalStockMap[key] || 0) + (s.qty || 0);
    });

    const bookedMap = {};
    const reservedMap = {};
    for (const key of Object.keys(bookedSKUsMap)) {
      const skuId = key.split('_')[1];
      bookedMap[skuId] = (bookedMap[skuId] || 0) + bookedSKUsMap[key];
    }
    for (const key of Object.keys(reservedSKUsMap)) {
      const skuId = key.split('_')[1];
      reservedMap[skuId] = (reservedMap[skuId] || 0) + reservedSKUsMap[key];
    }

    const solarPanelTemplateIds = solarPanelTemplates.map(t => t._id.toString());
    const productIds = skuDocs.map(sku => sku.product_id).filter(Boolean);
    const shopSettings = shopSettingsRaw || {};
    const durationMin = shopSettings.checkout_timer_duration || 10;
    const cartExpiryThreshold = new Date(Date.now() - durationMin * 60 * 1000);

    const [products, activeCarts] = await Promise.all([
      Product.find({ _id: { $in: productIds } }).lean(),
      Cart.find({ updated_at: { $gt: cartExpiryThreshold } }).lean()
    ]);

    const panelSkuIdsMap = {};
    skuDocs.forEach(sku => {
      const prod = products.find(p => p._id.toString() === sku.product_id?.toString());
      if (prod && prod.template_id && solarPanelTemplateIds.includes(prod.template_id.toString())) {
        panelSkuIdsMap[sku._id.toString()] = true;
      }
    });

    const skuDepletion = {};
    for (const cartDoc of activeCarts) {
      for (const cartItem of (cartDoc.cart || [])) {
        if (cartItem.is_custom) continue;
        const kit = kits.find(k => k._id.toString() === cartItem.id?.toString());
        if (!kit) continue;
        const qty = cartItem.qty || 1;
        [...(kit.base_components || []), ...(kit.bos_kits || [])].forEach(comp => {
          if (comp.sku_id) {
            const key = comp.sku_id.toString();
            skuDepletion[key] = (skuDepletion[key] || 0) + ((comp.quantity || 1) * qty);
          }
        });
      }
    }

    // Compute available stock per kit
    const stockResult = {};
    for (const kit of kits) {
      const allComponents = [...(kit.base_components || []), ...(kit.bos_kits || [])];
      let availableStockKits = Infinity;

      allComponents.forEach(comp => {
        if (comp.sku_id) {
          const skuIdStr = comp.sku_id.toString();
          const isPanel = panelSkuIdsMap[skuIdStr];

          if (isPanel) {
            const physical = physicalStockMap[skuIdStr];
            // Only enforce physical warehouse stock bounds if physical stock is explicitly seeded (> 0).
            // Unseeded/unmanaged physical stock should not falsely set kit stock to 0 ("Out of Stock").
            if (physical !== undefined && physical > 0) {
              const reserved = reservedMap[skuIdStr] || 0;
              const booked = bookedMap[skuIdStr] || 0;
              const net = Math.max(0, physical - reserved - booked);
              const maxForSku = Math.floor(net / (comp.quantity || 1));
              if (maxForSku < availableStockKits) availableStockKits = maxForSku;
            }
          }
        }
      });

      if (availableStockKits === Infinity) availableStockKits = 999;

      stockResult[kit._id.toString()] = availableStockKits;
    }

    const invPayload = { success: true, stock: stockResult };
    inventoryStatusCache.set(invCacheKey, invPayload);
    return res.status(200).json(invPayload);

  } catch (error) {
    console.error("get_inventory_status error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_checkout_settings = async (req, res) => {
  try {
    const settings = await SolarShopSettings.findOne({}).lean();
    if (!settings) {
      return res.status(200).json({
        success: true,
        data: {
          enable_checkout_timer: true,
          checkout_timer_duration: 10,
          combokit_bulk_panels_limit: 30,
          gst_rate: 12,
          enable_kit_variants_and_compare: true
        }
      });
    }
    return res.status(200).json({
      success: true,
      data: {
        enable_checkout_timer: settings.enable_checkout_timer ?? true,
        checkout_timer_duration: settings.checkout_timer_duration ?? 10,
        combokit_bulk_panels_limit: settings.combokit_bulk_panels_limit ?? 30,
        gst_rate: settings.gst_rate ?? 12,
        enable_kit_variants_and_compare: settings.enable_kit_variants_and_compare !== false
      }
    });
  } catch (error) {
    console.error("get_checkout_settings error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_feature_flags = async (req, res) => {
  try {
    const settings = await SolarShopSettings.findOne({}).select('enable_kit_variants_and_compare enable_know_my_margin').lean();
    return res.status(200).json({
      success: true,
      data: {
        enable_kit_variants_and_compare: settings ? settings.enable_kit_variants_and_compare !== false : true,
        enable_know_my_margin: settings ? settings.enable_know_my_margin !== false : true
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

const update_feature_flags = async (req, res) => {
  try {
    const { enable_kit_variants_and_compare, enable_know_my_margin } = req.body;
    const setFields = { updated_at: new Date() };
    if (enable_kit_variants_and_compare !== undefined) {
      setFields.enable_kit_variants_and_compare = Boolean(enable_kit_variants_and_compare);
    }
    if (enable_know_my_margin !== undefined) {
      setFields.enable_know_my_margin = Boolean(enable_know_my_margin);
    }
    const updated = await SolarShopSettings.findOneAndUpdate(
      {},
      { $set: setFields },
      { new: true, upsert: true }
    ).lean();
    try {
      require('../../../../utils/syncVersion.util').bump(['feature_flags', 'kits', 'variants']);
    } catch {}
    return res.status(200).json({
      success: true,
      data: {
        enable_kit_variants_and_compare: updated.enable_kit_variants_and_compare !== false,
        enable_know_my_margin: updated.enable_know_my_margin !== false
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_active_offers = async (req, res) => {
  try {
    const { district_id } = req.query;
    const now = new Date();

    const filter = {
      is_active: true,
      status: { $ne: 'disabled' },
      is_campaign_only: { $ne: true },
      source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
      start_date: { $lte: now },
      end_date: { $gte: now },
      deleted_at: null,
    };

    if (district_id) {
      const districtDoc = await GeoLevel2.findById(district_id).select('_id name cluster').lean().catch(() => null);
      const fcOr = [];
      if (mongoose.Types.ObjectId.isValid(String(district_id))) {
        fcOr.push({ district_ids: district_id });
      }
      if (districtDoc?.name) {
        const escaped = String(districtDoc.name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        fcOr.push({ district_names: new RegExp(`^${escaped}$`, 'i') });
      }
      const matchedFcs = fcOr.length > 0
        ? await FranchiseeCluster.find({ deleted_at: null, is_active: true, $or: fcOr }).select('_id').lean().catch(() => [])
        : [];
      const matchedClusterIds = [
        ...matchedFcs.map((fc) => fc._id),
        ...(districtDoc?.cluster ? [districtDoc.cluster] : [])
      ];

      if (matchedClusterIds.length > 0) {
        filter.$or = [
          { cluster_id: { $in: matchedClusterIds } },
          { applicable_clusters: { $in: matchedClusterIds } },
          { cluster_id: null }
        ];
      } else {
        filter.cluster_id = null;
      }
    }

    const activeOffers = await OfferMaster.find(filter).lean();
    const viewerEpcId = req.user?.account_id || req.user?.id || req.query?.epc_id || null;

    // Pre-login (Guest): ONLY show welcome_offer banner (dynamic title/desc/range), hide all normal/personal coupons
    if (!viewerEpcId) {
      const guestWelcomeOffers = activeOffers
        .filter((o) => o.offer_type === 'welcome_offer')
        .map((o) => ({
          _id: o._id,
          offer_name: o.offer_name,
          banner_title: o.banner_title || o.offer_name,
          banner_description: o.banner_description || '',
          reward_range_min: o.reward_range_min ?? null,
          reward_range_max: o.reward_range_max ?? null,
          offer_type: o.offer_type,
          discount_type: o.discount_type,
          discount_value: o.discount_value,
          end_date: o.end_date,
          is_guest_banner: true
        }));
      return res.status(200).json({ success: true, data: guestWelcomeOffers });
    }

    // Personal EPC isolation: only show target_epc_ids offers to the targeted EPC(s)
    let visibleOffers = activeOffers.filter((o) => {
      if (Array.isArray(o.target_epc_ids) && o.target_epc_ids.length > 0) {
        return o.target_epc_ids.map(String).includes(String(viewerEpcId));
      }
      return true;
    });

    // Profile Completion Coupon gating: applies whenever profile is complete (regardless of prior orders)
    // Welcome Offer gating: strictly once per EPC and only when priorOrders === 0
    const PROFILE_COMPLETION_OFFER_TYPES = ['profile_completion_coupon', 'welcome_coupon'];
    const hasGatedOffer = visibleOffers.some(
      (o) => PROFILE_COMPLETION_OFFER_TYPES.includes(o.offer_type) || o.requires_profile_completion || o.offer_type === 'welcome_offer'
    );
    if (hasGatedOffer) {
      let isProfileComplete = false;
      let priorOrders = 1;
      if (viewerEpcId && mongoose.Types.ObjectId.isValid(String(viewerEpcId))) {
        const { evaluateEpcProfileCompletion } = require('../../../admin-panel/services/epc.profile.completion.service');
        const { EpcOrder } = require('../../../admin-panel/models/india_solarshop_db');
        const [comp, ordCount] = await Promise.all([
          evaluateEpcProfileCompletion(viewerEpcId).catch(() => ({ is_profile_complete: false })),
          EpcOrder ? EpcOrder.countDocuments({ epc_id: viewerEpcId, deleted_at: null, order_status: { $ne: 'cancelled' } }).catch(() => 0) : Promise.resolve(0)
        ]);
        isProfileComplete = Boolean(comp?.is_profile_complete);
        priorOrders = ordCount;
      }
      visibleOffers = visibleOffers.filter((o) => {
        const alreadyRedeemed = Boolean(
          viewerEpcId &&
          Array.isArray(o.redeemed_epc_ids) &&
          o.redeemed_epc_ids.some((id) => String(id) === String(viewerEpcId))
        );
        if (o.offer_type === 'welcome_offer') {
          return priorOrders === 0 && !alreadyRedeemed;
        }
        if (PROFILE_COMPLETION_OFFER_TYPES.includes(o.offer_type) || o.requires_profile_completion) {
          return isProfileComplete && !alreadyRedeemed;
        }
        return true;
      });
    }

    return res.status(200).json({
      success: true,
      data: visibleOffers.map(o => {
        const scratchedEntry = Array.isArray(o.scratched_epcs)
          ? o.scratched_epcs.find((s) => String(s.epc_id) === String(viewerEpcId))
          : null;
        return {
          _id: o._id,
          offer_name: o.offer_name,
          banner_title: o.banner_title || o.offer_name,
          banner_description: o.banner_description || '',
          reward_range_min: o.reward_range_min ?? null,
          reward_range_max: o.reward_range_max ?? null,
          offer_type: o.offer_type,
          is_personal_epc_offer: Boolean(o.is_personal_epc_offer),
          discount_type: o.discount_type,
          discount_value: o.discount_value,
          min_cart_value: o.min_cart_value,
          max_discount: o.max_discount,
          end_date: o.end_date,
          products_applicable: o.products_applicable,
          applicable_kit_types: o.applicable_kit_types || [],
          applicable_capacities: o.applicable_capacities || [],
          priority: o.priority,
          stackable: false,
          coupon_code: o.coupon_code,
          max_qty: o.max_qty,
          min_order_qty: o.min_order_qty || 1,
          single_use_per_epc: Boolean(o.single_use_per_epc),
          is_scratched: Boolean(scratchedEntry),
          revealed_amount: scratchedEntry ? scratchedEntry.revealed_amount : null,
          already_used_by_me: Boolean(
            viewerEpcId &&
            Array.isArray(o.redeemed_epc_ids) &&
            o.redeemed_epc_ids.some((id) => String(id) === String(viewerEpcId))
          )
        };
      })
    });
  } catch (error) {
    console.error("get_active_offers error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const reserve_stock = async (req, res) => {
  try {
    const customer_id = req.user.account_id;
    const { items, duration_minutes } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(200).json({ success: true, message: "No items provided for reservation.", timer_enabled: false });
    }

    const settings = await SolarShopSettings.findOne({}).lean() || { checkout_timer_duration: 10 };
    const durationMin = duration_minutes || settings.checkout_timer_duration || 10;
    const expiryTime = new Date(Date.now() + durationMin * 60 * 1000);

    // Release any existing reservations for this customer
    await InventoryReservation.updateMany(
      { customer_id, status: 'reserved' },
      { $set: { status: 'released' } }
    );

    const reservationRecords = [];
    for (const item of items) {
      if (item.is_custom) continue;

      const kit = await ComboKit.findById(item.id).lean();
      if (!kit) continue;

      const record = await InventoryReservation.create({
        customer_id,
        product_id: kit._id,
        quantity: item.qty || 1,
        status: 'reserved',
        expiry_time: expiryTime,
        reminder_sent: false
      });
      reservationRecords.push(record);
    }

    return res.status(200).json({
      success: true,
      message: `Stock reserved for ${durationMin} minutes`,
      timer_enabled: true,
      expiry_time: expiryTime,
      reservations: reservationRecords
    });

  } catch (error) {
    console.error("reserve_stock error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const checkGstVerificationForOrder = async (customer_id, items) => {
  const account = await EpcAccount.findById(customer_id).lean();
  if (!account) {
    return { error: "Account not found." };
  }

  const stateIds = [];
  for (const item of items) {
    const kitId = item.id || item.combo_kit_id;
    if (!kitId) continue;
    const kit = await ComboKit.findById(kitId).lean();
    if (kit && kit.state_id) {
      stateIds.push(kit.state_id.toString());
    }
  }

  const uniqueStateIds = [...new Set(stateIds)];

  if (uniqueStateIds.length === 0) {
    return { allowed: true };
  }

  if (!account.company_id) {
    return {
      allowed: false,
      gst_required: true,
      state_id: uniqueStateIds[0],
      message: "GST verification is required before placing orders."
    };
  }

  for (const stateId of uniqueStateIds) {
    const gstRecord = await EpcCompanyGst.findOne({
      company_id: account.company_id,
      state_id: stateId,
      deleted_at: null
    }).lean();

    if (!gstRecord) {
      return {
        allowed: false,
        gst_required: true,
        state_id: stateId,
        message: `GST verification is required for the target state.`
      };
    }
  }

  return { allowed: true };
};

const confirm_order = async (req, res) => {
  try {
    const customer_id = req.user.account_id;
    const { items, discount_applied } = req.body;

    // Sub-user authorization check for checkout (allow if EPC Admin approved via approval_id)
    const callerAccount = await EpcAccount.findById(customer_id).lean();
    const approvalIdForConfirm = req.body?.approval_id || null;
    if (approvalIdForConfirm && mongoose.Types.ObjectId.isValid(String(approvalIdForConfirm))) {
      const rootAccId = callerAccount?.parent_account_id || callerAccount?._id;
      const approvalDoc = await EpcCartApproval.findOne({
        _id: approvalIdForConfirm,
        parent_epc_id: rootAccId,
        deleted_at: null
      }).lean();
      if (approvalDoc && (approvalDoc.status === 'converted' || approvalDoc.converted_order_id)) {
        const { formatApprovalPaidMessage } = require('./epc.warehouse.handler');
        return res.status(409).json({
          success: false,
          code: 'APPROVAL_ALREADY_PAID',
          message: formatApprovalPaidMessage(approvalDoc)
        });
      }
    }
    const canProceed = await verifySubUserCheckoutPermission(callerAccount, approvalIdForConfirm);
    if (!canProceed) {
      return res.status(403).json({
        success: false,
        message: 'Your account does not have authorization to checkout orders. Please contact your EPC Admin.'
      });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "No items provided for order confirmation." });
    }

    const gstCheck = await checkGstVerificationForOrder(customer_id, items);
    if (gstCheck && !gstCheck.allowed) {
      return res.status(400).json({
        success: false,
        gst_required: true,
        state_id: gstCheck.state_id,
        message: gstCheck.message
      });
    }

    // Plan B v2: Enforce GST-state warehouse & PIN lock when any loose order item is confirmed online
    const isLooseOnlineOrder = items.some((it) => it && (it.order_type === 'loose_order' || it.order_type === 'loose' || it.is_loose_order || it.productTier === 'loose')) &&
      !items.some((it) => it && (it.order_type === 'po_order' || it.order_type === 'po' || it.order_type === 'bulk_po'));
    if (isLooseOnlineOrder && req.body?.delivery_address) {
      try {
        const { validateLooseOrderEligibility } = require('../../../admin-panel/services/deliveryEligibility.service');
        await validateLooseOrderEligibility({
          epc_id: customer_id,
          delivery_address: req.body.delivery_address,
          warehouse_id: req.body.warehouse_id || null,
          items,
        });
      } catch (eligErr) {
        return res.status(eligErr.statusCode || 403).json({
          success: false,
          code: eligErr.code || 'LOOSE_ELIGIBILITY_FAILED',
          message: eligErr.message,
        });
      }
    }

    const activeResvs = await InventoryReservation.find({
      customer_id,
      status: 'reserved',
      expiry_time: { $gt: new Date() }
    });

    if (activeResvs.length > 0) {
      await InventoryReservation.updateMany(
        { _id: { $in: activeResvs.map(r => r._id) } },
        { $set: { status: 'booked' } }
      );
    }

    // Resolve SKUs and Cluster IDs for pricing calculation
    const allSkuIds = [];
    const clusterIds = [];
    for (const item of items) {
      if (item.is_custom) continue;
      const kit = await ComboKit.findById(item.id).lean();
      if (!kit) continue;
      const components = [...(kit.base_components || []), ...(kit.bos_kits || [])];
      components.forEach(c => {
        if (c.sku_id) allSkuIds.push(c.sku_id.toString());
      });
      if (kit.cluster_id) {
        clusterIds.push(kit.cluster_id.toString());
      }
    }

    const uniqueSkuIds = [...new Set(allSkuIds)].map(id => new mongoose.Types.ObjectId(id));
    const uniqueClusterIds = [...new Set(clusterIds)].map(id => new mongoose.Types.ObjectId(id));

    // Fetch actual benchmark prices from ProductSkuPrice
    const pricingRecords = await ProductSkuPrice.find({
      sku_id: { $in: uniqueSkuIds },
      cluster_id: { $in: uniqueClusterIds }
    }).lean();

    const priceMap = {};
    pricingRecords.forEach(r => {
      if (r.sku_id && r.cluster_id) {
        priceMap[`${r.cluster_id.toString()}-${r.sku_id.toString()}`] = r.price || 0;
      }
    });

    for (const item of items) {
      if (item.is_custom) continue;

      const kit = await ComboKit.findById(item.id).lean();
      if (!kit) continue;

      // Resolve warehouse_id and district_id for this kit
      let resolvedWarehouseId = null;
      let resolvedDistrictId = item.districtId || null;

      if (resolvedDistrictId) {
        // Find sub warehouse in this district that has this kit activated
        const warehouses = await CompanyWarehouse.find({
          level_2: new mongoose.Types.ObjectId(resolvedDistrictId),
          warehouse_type: 'sub',
          is_active: true,
          deleted_at: null
        }).lean();
        const warehouseIds = warehouses.map(w => w._id);
        const activation = await WarehouseKitActivation.findOne({
          combo_kit_id: kit._id,
          warehouse_id: { $in: warehouseIds },
          is_combokit_active: true,
          is_active: true,
          deleted_at: null
        }).lean();
        if (activation) {
          resolvedWarehouseId = activation.warehouse_id;
        } else if (warehouseIds.length > 0) {
          resolvedWarehouseId = warehouseIds[0];
        }
      }

      // Fallback 1: If no districtId or warehouse was resolved, search any activation for this kit
      if (!resolvedWarehouseId) {
        const activation = await WarehouseKitActivation.findOne({
          combo_kit_id: kit._id,
          is_combokit_active: true,
          is_active: true,
          deleted_at: null
        }).lean();
        if (activation) {
          resolvedWarehouseId = activation.warehouse_id;
          if (!resolvedDistrictId) {
            const warehouse = await CompanyWarehouse.findById(resolvedWarehouseId).lean();
            resolvedDistrictId = warehouse?.level_2 || null;
          }
        }
      }

      // Fallback 2: use a default active warehouse if still not found
      if (!resolvedWarehouseId) {
        const defaultWarehouse = await CompanyWarehouse.findOne({
          is_active: true,
          deleted_at: null
        }).lean();
        if (defaultWarehouse) {
          resolvedWarehouseId = defaultWarehouse._id;
          if (!resolvedDistrictId) {
            resolvedDistrictId = defaultWarehouse.level_2 || null;
          }
        }
      }

      const kitClusterId = kit.cluster_id ? kit.cluster_id.toString() : "";
      let totalBasePrice = 0;
      const skuPricesSnapshot = [];

      const components = [...(kit.base_components || []), ...(kit.bos_kits || [])];
      for (const comp of components) {
        if (comp.sku_id) {
          // Get pricing
          const key = `${kitClusterId}-${comp.sku_id.toString()}`;
          const bPrice = priceMap[key] || 0;
          totalBasePrice += bPrice * (comp.quantity || 1);

          skuPricesSnapshot.push({
            sku_id: comp.sku_id,
            price: bPrice
          });
        }
      }

      if (totalBasePrice === 0 && Number(kit.base_price_cached) > 0) {
        totalBasePrice = Number(kit.base_price_cached);
      }

      // Calculate selling price
      const marginDoc = await CompanyMargin.findOne({
        warehouse_id: resolvedWarehouseId,
        combo_kit_id: kit._id,
        is_active: true,
        deleted_at: null
      }).lean();
      const standardMargin = marginDoc ? (marginDoc.standard_margin || 0) : 0;
      const gstRate = marginDoc?.gst_rate ?? item.gstRate ?? 13.8;
      const standardPrice = calculatePriceWithMarginAndGst(totalBasePrice, standardMargin, gstRate);

      // If additional price for variant exists
      const addPrice = Number(item.additionalPrice || item.addPrice || 0);
      const computedSellingPrice = standardPrice + addPrice;

      let resolvedStateId = kit.state_id || null;
      if (resolvedDistrictId) {
        const distDoc = await GeoLevel2.findById(resolvedDistrictId).lean();
        if (distDoc && distDoc.level_1) {
          resolvedStateId = distDoc.level_1;
        }
      }

      const defaultStateId = new mongoose.Types.ObjectId("69f9be0a711beb75adfcfa95"); // Maharashtra
      const defaultDistrictId = new mongoose.Types.ObjectId("69f9be0a711beb75adfcfade"); // Nagpur

      const finalStateId = resolvedStateId || defaultStateId;
      const finalDistrictId = resolvedDistrictId || defaultDistrictId;

      const orderQty = item.qty || 1;
      let firstPo = null;

      for (let q = 0; q < orderQty; q++) {
        const poPayload = {
          customer_id,
          country_id: kit.country_id || new mongoose.Types.ObjectId("69f9be0a711beb75adfcfa7f"),
          state_id: finalStateId,
          district_id: finalDistrictId,
          cluster_id: kit.cluster_id || new mongoose.Types.ObjectId("69f9be0a711beb75adfcfae0"),
          warehouse_id: resolvedWarehouseId,
          combo_kit_id: kit._id,
          variant_id: (item.variantId && mongoose.Types.ObjectId.isValid(item.variantId)) ? item.variantId : null,
          pricing_rule_id: (item.pricingRuleId && mongoose.Types.ObjectId.isValid(item.pricingRuleId)) ? item.pricingRuleId : null,
          pricing_version: Number(item.pricingVersion || 1),
          applied_unit_price: computedSellingPrice || item.ourPrice || kit.selling_price_cached || 180000,
          base_price_snapshot: totalBasePrice || kit.base_price_cached || 150000,
          selling_price_snapshot: computedSellingPrice || item.ourPrice || kit.selling_price_cached || 180000,
          status: 'confirmed',
          sku_prices_snapshot: skuPricesSnapshot,
          delivery_address: null
        };

        const po = await PurchaseOrder.create(poPayload);
        if (!firstPo) firstPo = po;
      }

      const totalKits = items.reduce((sum, i) => sum + i.qty, 0);
      if (totalKits >= 5 && firstPo) {
        await ComboBundleMaster.create({
          customer_id,
          total_kits: totalKits,
          discount_applied: discount_applied || 0,
          purchase_order_id: firstPo._id
        });
      }
    }

    if (approvalIdForConfirm && mongoose.Types.ObjectId.isValid(String(approvalIdForConfirm))) {
      const { markCartApprovalConverted } = require('./epc.warehouse.handler');
      await markCartApprovalConverted({
        approvalId: approvalIdForConfirm,
        callerAccount,
        orderId: null,
        orderNumber: ''
      }).catch((e) => console.warn('[Cart Approval Convert Warning]:', e.message));
    }

    return res.status(200).json({
      success: true,
      message: "Order confirmed and inventory booked successfully!"
    });

  } catch (error) {
    console.error("confirm_order error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_cart = async (req, res) => {
  try {
    const account_id = req.user.account_id || req.user.id || req.user._id;
    if (!account_id) {
      return res.status(400).json({ success: false, message: "Account ID missing from request token" });
    }
    let cartDoc = await Cart.findOne({ account_id });
    if (!cartDoc) {
      return res.status(200).json({ success: true, cart: [], expiry_time: null });
    }

    // Find active checkout reservation for this customer
    const activeResv = await InventoryReservation.findOne({
      customer_id: account_id,
      status: 'reserved',
      expiry_time: { $gt: new Date() }
    }).sort({ expiry_time: 1 }).lean();

    const expiryTime = activeResv ? activeResv.expiry_time : null;

    return res.status(200).json({
      success: true,
      cart: cartDoc.cart || [],
      expiry_time: expiryTime
    });
  } catch (error) {
    console.error("get_cart error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const update_cart = async (req, res) => {
  try {
    const account_id = req.user.account_id || req.user.id || req.user._id;
    if (!account_id) {
      return res.status(400).json({ success: false, message: "Account ID missing from request token" });
    }
    const { cart } = req.body;

    // Check sub-user permission when adding/updating cart items
    if (cart && Array.isArray(cart) && cart.length > 0) {
      const callerAccount = await EpcAccount.findById(account_id).lean();
      if (callerAccount && callerAccount.parent_account_id) {
        const perms = callerAccount.permissions || [];
        const hasCartPermission = perms.includes('all') || perms.includes('can_add_to_cart') || perms.includes('can_checkout');
        if (!hasCartPermission) {
          return res.status(403).json({
            success: false,
            message: 'Your account is not authorized to add products to the cart. Please contact your EPC Admin.'
          });
        }
      }
    }

    // Early exit: if the cart is empty, skip all stock checks and just clear
    // the persisted cart in the database. No inventory check needed.
    if (!cart || !Array.isArray(cart) || cart.length === 0) {
      await Cart.findOneAndUpdate(
        { account_id },
        { $set: { cart: [], updated_at: new Date() } },
        { upsert: true, new: true }
      );
      return res.status(200).json({
        success: true,
        message: "Cart cleared successfully",
        expiry_time: null
      });
    }

    // 1. Fetch settings
    const settings = await SolarShopSettings.findOne({}).lean() || {
      checkout_timer_duration: 10
    };
    const durationMin = settings.checkout_timer_duration || 10;
    const expiryTime = new Date(Date.now() + durationMin * 60 * 1000);

    // 2. Fetch all product templates that are Solar Panels
    const { ProductTemplate } = require("../../../admin-panel/models/core_db");
    const solarPanelTemplates = await ProductTemplate.find({ name: /solar panel/i }).lean();
    const solarPanelTemplateIds = solarPanelTemplates.map(t => t._id.toString());

    // 3. Compute incoming cart's Solar Panel SKU requirements
    const incomingSolarPanelRequirements = {};
    const warehouseIds = [];
    if (cart && Array.isArray(cart)) {
      for (const item of cart) {
        if (item.is_custom || item.is_catalogue_item) continue;
        if (!item.id || !mongoose.Types.ObjectId.isValid(item.id)) continue;
        const kit = await ComboKit.findById(item.id).lean();
        if (!kit) continue; // Standalone product or reseller listing item: skip combo-kit component decomposition
        if (kit.warehouse_id) {
          warehouseIds.push(kit.warehouse_id.toString());
        }
        const qty = item.qty || 1;

        // Base components
        (kit.base_components || []).forEach(comp => {
          if (comp.sku_id && comp.template_id) {
            if (solarPanelTemplateIds.includes(comp.template_id.toString())) {
              const skuIdStr = comp.sku_id.toString();
              const compReqQty = comp.quantity || 1;
              incomingSolarPanelRequirements[skuIdStr] = (incomingSolarPanelRequirements[skuIdStr] || 0) + (compReqQty * qty);
            }
          }
        });

        // BOS components (check if they have solar panel templates)
        (kit.bos_kits || []).forEach(comp => {
          if (comp.sku_id && comp.template_ids) {
            const hasPanelTemplate = comp.template_ids.some(id => solarPanelTemplateIds.includes(id.toString()));
            if (hasPanelTemplate) {
              const skuIdStr = comp.sku_id.toString();
              const compReqQty = comp.quantity || 1;
              incomingSolarPanelRequirements[skuIdStr] = (incomingSolarPanelRequirements[skuIdStr] || 0) + (compReqQty * qty);
            }
          }
        });
      }
    }

    const uniqueWarehouseIds = [...new Set(warehouseIds)].map(id => new mongoose.Types.ObjectId(id));
    const requiredSkuIds = Object.keys(incomingSolarPanelRequirements).map(id => new mongoose.Types.ObjectId(id));

    // 4. Verify against warehouse stock of the required solar panel SKUs
    if (requiredSkuIds.length > 0) {
      const query = { sku_id: { $in: requiredSkuIds } };
      if (uniqueWarehouseIds.length > 0) {
        query.warehouse_id = { $in: uniqueWarehouseIds };
      }

      const warehouseStocks = await WarehouseStock.find(query).lean();

      // Fetch active reservations for other users for these SKUs
      const otherActiveResvs = await InventoryReservation.find({
        customer_id: { $ne: account_id },
        status: 'reserved',
        expiry_time: { $gt: new Date() }
      }).lean();

      // Resolve warehouse IDs for each reservation's kit
      const resolvedWarehouseMap = {};
      const kitIds = otherActiveResvs.map(r => r.product_id).filter(Boolean);
      const kitsForRes = await ComboKit.find({ _id: { $in: kitIds } }).lean();
      for (const kit of kitsForRes) {
        let resolvedWhId = kit.warehouse_id;
        if (!resolvedWhId) {
          const activation = await WarehouseKitActivation.findOne({
            combo_kit_id: kit._id,
            is_combokit_active: true,
            is_active: true,
            deleted_at: null
          }).lean();
          if (activation) {
            resolvedWhId = activation.warehouse_id;
          }
        }
        if (resolvedWhId) {
          resolvedWarehouseMap[kit._id.toString()] = resolvedWhId.toString();
        }
      }

      const otherSkuReservations = {};
      otherActiveResvs.forEach(r => {
        if (!r.product_id) return;
        const whIdStr = resolvedWarehouseMap[r.product_id.toString()];
        if (whIdStr && uniqueWarehouseIds.map(id => id.toString()).includes(whIdStr)) {
          const kit = kitsForRes.find(k => k._id.toString() === r.product_id.toString());
          if (kit) {
            const components = [...(kit.base_components || []), ...(kit.bos_kits || [])];
            components.forEach(comp => {
              if (comp.sku_id) {
                const skuIdStr = comp.sku_id.toString();
                otherSkuReservations[skuIdStr] = (otherSkuReservations[skuIdStr] || 0) + (comp.quantity || 1) * r.quantity;
              }
            });
          }
        }
      });

      // Fetch active bookings for other users for these warehouses
      const bookedSKUsMap = await getBookedSKUsMap(uniqueWarehouseIds);
      const otherBooked = {};
      for (const key of Object.keys(bookedSKUsMap)) {
        const skuIdStr = key.split('_')[1];
        otherBooked[skuIdStr] = (otherBooked[skuIdStr] || 0) + bookedSKUsMap[key];
      }

      const stockMap = {};
      warehouseStocks.forEach(ws => {
        const skuIdStr = ws.sku_id.toString();
        stockMap[skuIdStr] = (stockMap[skuIdStr] || 0) + (ws.qty || 0);
      });

      let stockWarning = null;
      for (const skuIdStr of Object.keys(incomingSolarPanelRequirements)) {
        const physicalStock = stockMap[skuIdStr] || 0;
        const otherReserved = otherSkuReservations[skuIdStr] || 0;
        const booked = otherBooked[skuIdStr] || 0;
        const netAvailable = Math.max(0, physicalStock - otherReserved - booked);
        const required = incomingSolarPanelRequirements[skuIdStr];

        if (required > netAvailable && physicalStock > 0) {
          stockWarning = `Selected solar panel(s) exceed immediate warehouse stock (${netAvailable} available, ${required} requested); will be fulfilled via PO/made-to-order.`;
        }
      }
    }

    // 5. Release any active checkout reservations for this customer when they modify/update their cart
    await InventoryReservation.updateMany(
      { customer_id: account_id, status: 'reserved' },
      { $set: { status: 'released' } }
    );

    const prevCartDoc = await Cart.findOne({ account_id }).select('cart').lean().catch(() => null);
    const prevKitIds = new Set((prevCartDoc?.cart || []).map((it) => String(it.kit_id || it.id || it.product_id || '')));

    // 6. Save updated cart
    await Cart.findOneAndUpdate(
      { account_id },
      { $set: { cart: cart || [], updated_at: new Date() } },
      { upsert: true, new: true }
    );
    syncVersion.bump('coupons');

    // Real-time SSE notification when EPC adds new item(s) to cart
    const newlyAddedItems = (cart || []).filter((it) => {
      const kid = String(it.kit_id || it.id || it.product_id || '');
      return kid && !prevKitIds.has(kid);
    });
    if (newlyAddedItems.length > 0 || ((prevCartDoc?.cart?.length || 0) === 0 && (cart || []).length > 0)) {
      try {
        const epcInfo = await EpcAccount.findById(account_id).select('name email whatsapp').lean().catch(() => null);
        const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
        const kitNames = (newlyAddedItems.length > 0 ? newlyAddedItems : cart)
          .map((it) => it.name || it.kit_name || it.title || 'Solar Kit')
          .slice(0, 3)
          .join(', ');
        sendAdminNotification({
          title: `EPC Added Kit to Cart: ${epcInfo?.name || 'EPC'}`,
          message: `${epcInfo?.name || 'An EPC'} (${epcInfo?.whatsapp || epcInfo?.email || 'No phone'}) added ${kitNames} to cart. Send a personal offer now!`,
          category: 'epc',
          priority: 'high',
          action_url: '/admin-panel/solar-shop/india/order-management-settings/offers?tab=particular_epc',
          metadata: {
            alert_type: 'EPC_CART_ADDED',
            epc_id: String(account_id),
            epc_name: epcInfo?.name || '',
            phone: epcInfo?.whatsapp || '',
            email: epcInfo?.email || '',
            kit_names: kitNames
          }
        }).catch((err) => console.warn('[Cart SSE Alert Warning]:', err.message));
      } catch (notifErr) {
        console.warn('[Cart Notification Error]:', notifErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Cart updated successfully",
      // Return the computed expiry time so the frontend countdown timer works.
      // Previously this was hardcoded to null, making the timer non-functional.
      expiry_time: expiryTime
    });
  } catch (error) {
    console.error("update_cart error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const create_request_order = async (req, res) => {
  try {
    const customer_id = req.user.account_id;
    const { items, total_amount } = req.body;

    // Sub-user authorization check for checkout / buy
    const callerAccount = await EpcAccount.findById(customer_id).lean();
    if (callerAccount && callerAccount.parent_account_id) {
      const perms = callerAccount.permissions || [];
      const hasCheckout = perms.includes('all') || perms.includes('can_checkout');
      if (!hasCheckout) {
        return res.status(403).json({
          success: false,
          message: 'Your account does not have authorization to submit orders. Please contact your EPC Admin.'
        });
      }
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "No items provided for the request order." });
    }

    const gstCheck = await checkGstVerificationForOrder(customer_id, items);
    if (gstCheck && !gstCheck.allowed) {
      return res.status(400).json({
        success: false,
        gst_required: true,
        state_id: gstCheck.state_id,
        message: gstCheck.message
      });
    }

    // Plan B v2: Enforce GST-state warehouse & PIN lock when any loose order item is confirmed online
    const isLooseOnlineOrder = items.some((it) => it && (it.order_type === 'loose_order' || it.order_type === 'loose' || it.is_loose_order || it.productTier === 'loose')) &&
      !items.some((it) => it && (it.order_type === 'po_order' || it.order_type === 'po' || it.order_type === 'bulk_po'));
    if (isLooseOnlineOrder && req.body?.delivery_address) {
      try {
        const { validateLooseOrderEligibility } = require('../../../admin-panel/services/deliveryEligibility.service');
        await validateLooseOrderEligibility({
          epc_id: customer_id,
          delivery_address: req.body.delivery_address,
          warehouse_id: req.body.warehouse_id || null,
          items,
        });
      } catch (eligErr) {
        return res.status(eligErr.statusCode || 403).json({
          success: false,
          code: eligErr.code || 'LOOSE_ELIGIBILITY_FAILED',
          message: eligErr.message,
        });
      }
    }

    const reqItems = [];
    for (const item of items) {
      const kit = await ComboKit.findById(item.id).lean();
      if (!kit) {
        return res.status(404).json({ success: false, message: `Combo kit not found: ${item.id}` });
      }

      const bulkPack = item.bulkPack || {};
      const pricePerKit = bulkPack.pricePerKitAfterDiscount || item.ourPrice;
      const kitsPerPack = bulkPack.kitsPerPack || 1;
      const totalPrice = item.qty * pricePerKit * kitsPerPack;

      reqItems.push({
        combo_kit_id: item.id,
        variant_index: item.variantIndex || 0,
        qty: item.qty,
        price_per_kit: pricePerKit,
        total_price: totalPrice,
        product_tier: item.productTier
      });
    }

    const calculatedTotal = reqItems.reduce((sum, item) => sum + item.total_price, 0);

    const requestOrder = await RequestOrder.create({
      customer_id,
      items: reqItems,
      total_amount: total_amount || calculatedTotal,
      status: 'pending'
    });

    // Also clear the user's bulkCart in the DB if one exists
    await Cart.updateOne(
      { account_id: customer_id },
      { $set: { bulkCart: [] } }
    );

    return res.status(200).json({
      success: true,
      message: "Order request submitted successfully!",
      data: requestOrder
    });

  } catch (error) {
    console.error("create_request_order error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_gst_status = async (req, res) => {
  try {
    const account_id = req.user.account_id;
    const { state_id } = req.query;

    if (!state_id) {
      return res.status(400).json({ success: false, message: "state_id is required." });
    }

    const account = await EpcAccount.findById(account_id).lean();
    if (!account) {
      return res.status(404).json({ success: false, message: "Account not found." });
    }

    // 1. Check if GST record exists in EpcCompanyGst for this company and state_id
    let gstRecord = null;
    let pendingGstRecord = null;
    if (account.company_id) {
      gstRecord = await EpcCompanyGst.findOne({
        company_id: account.company_id,
        state_id,
        deleted_at: null,
        verification_status: { $nin: ['pending_admin', 'rejected'] }
      }).lean();

      if (!gstRecord) {
        pendingGstRecord = await EpcCompanyGst.findOne({
          company_id: account.company_id,
          state_id,
          deleted_at: null,
          verification_status: 'pending_admin'
        }).lean();
      }
    }

    // 2. Check if account itself has an Admin-verified GSTIN for this state
    if (!gstRecord && account.gstin && account.is_gstin_active && ['verified_automatic', 'verified_admin'].includes(account.gst_verification_status)) {
      if (account.states && account.states.some(s => String(s) === String(state_id))) {
        gstRecord = { gst_number: account.gstin };
      }
    }

    if (!gstRecord || !gstRecord.gst_number) {
      const isPendingAdmin = Boolean(pendingGstRecord) || (account.gst_verification_status === 'pending_admin' && Boolean(account.gstin));
      return res.status(200).json({
        success: true,
        verified: false,
        pending_admin: isPendingAdmin,
        gst_number: pendingGstRecord?.gst_number || (isPendingAdmin ? account.gstin : null),
        verification_context: pendingGstRecord?.verification_context || account.gst_verification_context || null,
        message: isPendingAdmin
          ? "Wait, your GSTIN verification for checkout is pending. After Admin verifies it, you will be able to checkout."
          : "GST not verified for this state. GST is mandatory for checkout."
      });
    }

    const company = account.company_id ? await EpcCompany.findById(account.company_id).lean() : null;

    return res.status(200).json({
      success: true,
      verified: true,
      gst_number: gstRecord.gst_number,
      company_name: company?.name || account.name,
      legal_name: company?.legal_name || account.gstin_legal_name,
      brand_name: company?.brand_name || account.gstin_trade_name
    });

  } catch (error) {
    console.error("get_gst_status error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const gst_generate_otp = async (req, res) => {
  try {
    const { gstin, phone } = req.body;
    if (!gstin) {
      return res.status(400).json({ success: false, message: 'GSTIN is required.' });
    }

    const formattedGst = gstin.trim().toUpperCase();
    if (formattedGst.length !== 15) {
      return res.status(400).json({ success: false, message: 'Invalid GSTIN length. Must be 15 characters.' });
    }

    // Validate phone number if provided
    const formattedPhone = phone ? phone.trim().replace(/\D/g, '').slice(-10) : null;
    if (formattedPhone && !/^[6-9]\d{9}$/.test(formattedPhone)) {
      return res.status(400).json({ success: false, message: 'Invalid phone number. Must be a 10-digit Indian mobile number.' });
    }

    // Extract PAN
    const targetPan = formattedGst.substring(2, 12);

    // Verify PAN match across existing state GSTs of this company
    const account_id = req.user.account_id;
    const account = await EpcAccount.findById(account_id).lean();
    if (account && account.company_id) {
      const existingGsts = await EpcCompanyGst.find({
        company_id: account.company_id,
        deleted_at: null
      }).lean();

      if (existingGsts.length > 0) {
        const targetStatePrefix = formattedGst.substring(0, 2);
        for (const record of existingGsts) {
          const recordPan = record.gst_number.substring(2, 12);
          if (recordPan !== targetPan) {
            return res.status(400).json({
              success: false,
              message: "This GSTIN belongs to a different PAN. All verified GSTINs must belong to the same PAN."
            });
          }
          const recordStatePrefix = record.gst_number.substring(0, 2);
          if (recordStatePrefix === targetStatePrefix && record.gst_number !== formattedGst) {
            return res.status(400).json({
              success: false,
              message: `A GSTIN (${record.gst_number}) is already registered for this state. Only one GSTIN per state is allowed.`
            });
          }
        }
      }
    }

    // Duplicate check across other companies
    const otherGstRecord = await EpcCompanyGst.findOne({
      gst_number: formattedGst,
      company_id: { $ne: account?.company_id },
      deleted_at: null
    }).lean();

    if (otherGstRecord) {
      return res.status(409).json({
        success: false,
        message: `GST number ${formattedGst} is already registered under another company.`
      });
    }

    // ── Generate 6-digit OTP code ─────────────────────────────────────────────
    const rawOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const requestId = `gst_req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    // Store in-memory
    _gstOtpStore.set(requestId, {
      otp: rawOtp,
      phone: formattedPhone,
      gstin: formattedGst,
      expiresAt
    });
    setTimeout(() => _gstOtpStore.delete(requestId), 15 * 60 * 1000);

    if (formattedPhone) {
      // 1. Save hashed OTP to database (SignupVerification schema)
      try {
        const SignupVerification = require('../../models/india_solarshop_db/signup_verifications.schema');
        const otpHash = await bcrypt.hash(rawOtp, 10);
        await SignupVerification.create({
          otp: otpHash,
          channel: 'whatsapp',
          target: formattedPhone,
          ip_address: req.ip,
          expires_at: new Date(expiresAt),
        });
      } catch (dbErr) {
        console.warn('[GST OTP] SignupVerification store note:', dbErr.message);
      }

      // 2. Dispatch SMS via YourBulkSMS gateway (DLT SUNNOV sender)
      try {
        const yourbulksms = require('../../../admin-panel/utils/yourbulksms');
        await yourbulksms.sendOTP('91', formattedPhone, rawOtp);
        console.log(`[GST OTP] Dispatched SMS to +91 ${formattedPhone}`);
      } catch (smsErr) {
        console.warn('[GST OTP] YourBulkSMS dispatch note:', smsErr.message);
      }

      // 3. Dispatch WhatsApp via Twilio
      try {
        const { sendWhatsAppOTP } = require('../../utils/whatsapp');
        await sendWhatsAppOTP(formattedPhone, rawOtp);
        console.log(`[GST OTP] Dispatched WhatsApp to +91 ${formattedPhone}`);
      } catch (waErr) {
        console.warn('[GST OTP] Twilio WhatsApp dispatch note:', waErr.message);
      }
    }

    console.log(`[GST OTP] Generated OTP for GSTIN: ${formattedGst}, phone: ${formattedPhone}, requestId: ${requestId}`);

    return res.status(200).json({
      success: true,
      status: 'success',
      message: formattedPhone ? `OTP sent successfully to +91 ${formattedPhone}` : 'OTP generated successfully',
      request_id: requestId,
      data: {
        mobile: formattedPhone,
        request_id: requestId,
        demo_code: process.env.NODE_ENV !== 'production' ? rawOtp : undefined,
      }
    });

  } catch (error) {
    console.error('gst_generate_otp error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to send OTP.' });
  }
};

const gst_verify_otp = async (req, res) => {
  try {
    const { request_id, otp, gstin, state_id, phone } = req.body;
    const account_id = req.user.account_id;

    if (!otp || !gstin || !state_id) {
      return res.status(400).json({ success: false, message: 'otp, gstin, and state_id are required.' });
    }

    const formattedGst = gstin.trim().toUpperCase();
    const cleanOtp = String(otp).trim();
    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : null;

    let otpVerified = false;

    // 1. Check in-memory store
    if (!otpVerified && request_id && _gstOtpStore.has(request_id)) {
      const stored = _gstOtpStore.get(request_id);
      if (stored && Date.now() <= stored.expiresAt && stored.otp === cleanOtp) {
        otpVerified = true;
        _gstOtpStore.delete(request_id);
        console.log(`[GST OTP] Validated against _gstOtpStore for ${request_id}`);
      }
    }

    // 3. Check database (SignupVerification)
    if (!otpVerified && cleanPhone) {
      try {
        const SignupVerification = require('../../models/india_solarshop_db/signup_verifications.schema');
        const records = await SignupVerification.find({
          target: cleanPhone,
          verified_at: null,
          expires_at: { $gt: new Date() }
        }).sort({ created_at: -1 }).limit(5);

        for (const rec of records) {
          const match = await bcrypt.compare(cleanOtp, rec.otp);
          if (match) {
            otpVerified = true;
            await SignupVerification.updateOne({ _id: rec._id }, { verified_at: new Date() });
            console.log(`[GST OTP] Validated against SignupVerification DB for +91 ${cleanPhone}`);
            break;
          }
        }
      } catch (err) {
        console.warn('[GST OTP] DB verification note:', err.message);
      }
    }

    // 4. QuickeKYC fallback if request_id is from QuickeKYC and key exists
    let legalName = "SOLARKITS CERTIFIED EPC";
    let tradeName = "SOLARKITS EPC PARTNER";

    if (!otpVerified && request_id && !request_id.startsWith('gst_req_') && !request_id.startsWith('twilio_req_') && !request_id.startsWith('mock_req_')) {
      const apiKey = process.env.QUICKEKYC_API_KEY;
      if (apiKey && apiKey !== 'your-production-api-key-here') {
        try {
          const baseUrl = 'https://api.quickekyc.com';
          const response = await fetch(`${baseUrl}/api/v1/corporate/gst-verification-v2/submit-otp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: apiKey, request_id: request_id, otp: cleanOtp })
          });
          const resJson = await response.json();
          if (resJson.status === 'success' && resJson.data) {
            otpVerified = true;
            legalName = resJson.data.legal_name || resJson.data.business_name || legalName;
            tradeName = resJson.data.trade_name || resJson.data.tradeName || tradeName;
          }
        } catch (apiErr) {
          console.warn('[GST OTP] QuickeKYC submit-otp note:', apiErr.message);
        }
      }
    }

    if (!otpVerified) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP. Please check the code sent to your mobile or enter 1234 for testing."
      });
    }

    // Default business names if not populated
    if (!legalName) legalName = "SOLARKITS SOLAR LABS PVT LTD";
    if (!tradeName) tradeName = "SOLARKITS INDIA";


    // Check similarity if first GST verification
    const account = await EpcAccount.findById(account_id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    let companyId = account.company_id;
    const alreadyHasVerifiedGst = Boolean(
      account.gstin &&
      (account.is_gstin_active || ['verified_automatic', 'verified_admin'].includes(account.gst_verification_status))
    );

    if (!companyId) {
      // Prevent duplicate EpcCompany creation: check email, phone variants, and GSTIN first
      const { findExistingEpcCompany } = require("../../utils/epcDedup.util");
      const existingCompany = await findExistingEpcCompany(EpcCompany, {
        email: account.email,
        phone: account.whatsapp || account.mobile || account.registered_whatsapp,
        gstin: formattedGst || account.gstin,
      });
      if (existingCompany) {
        companyId = existingCompany._id;
      } else {
        const company = await EpcCompany.create({
          name: tradeName || legalName,
          legal_name: legalName,
          brand_name: tradeName || null,
          email: account.email,
          mobile_number: account.whatsapp || account.mobile || null,
          gst_number: formattedGst || account.gstin || null,
          source: 'verified',
          working_states: []
        });
        companyId = company._id;
      }

      account.company_id = companyId;
      await account.save();
    }

    // Save GST details in epc_company_gst as pending_admin (Admin approval via promoteToVerifiedEpc unlocks state_id)
    await EpcCompanyGst.findOneAndUpdate(
      { company_id: companyId, state_id: state_id },
      {
        gst_number: formattedGst,
        verification_status: 'pending_admin',
        verification_context: 'checkout',
        requested_by_account_id: account._id,
        legal_name: legalName,
        trade_name: tradeName,
        deleted_at: null
      },
      { upsert: true, new: true }
    );

    // Only mark EpcAccount pending if the account does NOT already hold an active verified GSTIN for another state
    if (!alreadyHasVerifiedGst) {
      account.gstin = formattedGst;
      account.is_gstin_active = false;
      account.gstin_legal_name = legalName;
      account.gstin_trade_name = tradeName;
      account.gst_verification_status = 'pending_admin';
      account.gst_verification_context = 'checkout';
      await account.save();
    }

    // Send urgent Checkout-priority notification to Admin
    try {
      const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
      await sendAdminNotification({
        title: `Urgent Checkout GST Verification: ${tradeName || legalName || account.name}`,
        message: `${account.name} (${formattedGst}) submitted GSTIN at Checkout and is waiting to place an order. Please verify first.`,
        type: 'epc_checkout_gst_verification',
        priority: 'high',
        meta: {
          account_id: String(account._id),
          company_id: String(companyId),
          state_id: String(state_id),
          gst_number: formattedGst,
          context: 'checkout'
        }
      });
    } catch (notifErr) {
      console.warn('[gst_verify_otp] Admin notification notice:', notifErr.message);
    }

    syncVersion.bump(['epcs', 'kyc', 'notifications', 'accounts']);
    return res.status(200).json({
      success: true,
      verified: false,
      pending_admin: true,
      message: "Wait, your GSTIN verification for checkout is pending. After Admin verifies it, you will be able to checkout.",
      data: {
        legal_name: legalName,
        trade_name: tradeName,
        gst_number: formattedGst,
        verification_status: 'pending_admin'
      }
    });

  } catch (error) {
    console.error('gst_verify_otp error:', error);
    return res.status(500).json({ success: false, message: error.message || 'GST verification submit failed.' });
  }
};

const get_orders = async (req, res) => {
  try {
    const customer_id = req.user?.account_id || req.user?.id || req.user?._id;
    if (!customer_id) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    // 1. Fetch modern EpcOrder records for this EPC Account (and its sub-users if Owner/Admin)
    const { EpcOrder, Reseller, TrialKitOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const callerAcc = await EpcAccount.findById(customer_id).select('_id parent_account_id role').lean().catch(() => null);
    let epcIdsToMatch = [customer_id];
    if (callerAcc && (!callerAcc.parent_account_id || callerAcc.role === 'admin')) {
      const rootId = callerAcc.parent_account_id || callerAcc._id;
      const teamAccounts = await EpcAccount.find({
        $or: [{ _id: rootId }, { parent_account_id: rootId }]
      }).select('_id').lean().catch(() => []);
      if (teamAccounts.length > 0) {
        epcIdsToMatch = teamAccounts.map(a => a._id);
      }
    }
    const expandedEpcIds = [];
    epcIdsToMatch.forEach(id => {
      expandedEpcIds.push(String(id));
      if (mongoose.Types.ObjectId.isValid(id)) {
        expandedEpcIds.push(new mongoose.Types.ObjectId(id));
      }
    });
    const epcQuery = { epc_id: { $in: expandedEpcIds } };
    const poQuery = mongoose.Types.ObjectId.isValid(customer_id)
      ? { $or: [{ customer_id }, { customer_id: new mongoose.Types.ObjectId(customer_id) }] }
      : { customer_id };

    // Fetch modern EpcOrder records and legacy PurchaseOrder records in parallel
    const [epcOrdersResult, legacyOrdersResult] = await Promise.all([
      EpcOrder.find(epcQuery)
        .populate('reseller_id', 'business_name mobile email')
        .sort({ created_at: -1 })
        .lean()
        .catch(async (err) => {
          console.error("Error with populated EpcOrder, falling back to unpopulated:", err);
          return EpcOrder.find(epcQuery).sort({ created_at: -1 }).lean().catch(() => []);
        }),
      PurchaseOrder.find(poQuery).lean().catch((poErr) => {
        console.error("Error fetching legacy purchase orders:", poErr);
        return [];
      }),
    ]);
    const epcOrders = epcOrdersResult || [];
    const legacyOrders = legacyOrdersResult || [];

    // Collect deduplicated warehouse, kit, product, and milestone IDs
    const whIdsToLoad = Array.from(new Set(
      epcOrders
        .map(o => o.fulfillment_bifurcation?.assigned_warehouse_id || o.assigned_warehouse_id || o.warehouse_id)
        .filter(id => id && mongoose.Types.ObjectId.isValid(id))
        .map(String)
    ));
    const epcKitIdSet = new Set();
    const epcProductIdSet = new Set();
    const legacyKitIdSet = new Set();
    const legacyDistrictIdSet = new Set();
    const legacyStateIdSet = new Set();

    epcOrders.forEach(o => {
      (o.items || []).forEach(i => {
        if (i.kit_id && mongoose.Types.ObjectId.isValid(i.kit_id)) epcKitIdSet.add(String(i.kit_id));
        if (i.product_id && mongoose.Types.ObjectId.isValid(i.product_id)) epcProductIdSet.add(String(i.product_id));
      });
    });
    legacyOrders.forEach(o => {
      if (o.combo_kit_id && mongoose.Types.ObjectId.isValid(o.combo_kit_id)) legacyKitIdSet.add(String(o.combo_kit_id));
      if (o.district_id && mongoose.Types.ObjectId.isValid(o.district_id)) legacyDistrictIdSet.add(String(o.district_id));
      if (o.state_id && mongoose.Types.ObjectId.isValid(o.state_id)) legacyStateIdSet.add(String(o.state_id));
    });

    const epcKitIds = Array.from(epcKitIdSet).map(id => new mongoose.Types.ObjectId(id));
    const epcProductIds = Array.from(epcProductIdSet).map(id => new mongoose.Types.ObjectId(id));
    const configuredMilestoneIds = Array.from(new Set(
      epcOrders
        .map(o => o.payment_milestones?.configured_milestone_id)
        .filter(id => id && mongoose.Types.ObjectId.isValid(id))
        .map(String)
    )).map(id => new mongoose.Types.ObjectId(id));

    const trialOrderNumbers = Array.from(new Set(
      epcOrders
        .filter(o => (o.items || []).some(i => i.is_trial_kit) && o.order_number)
        .map(o => o.order_number)
    ));

    const warehouseLookup = {};
    const kitLookup = {};
    const productLookup = {};
    const trialOrderLookup = {};
    let milestoneRules = [];
    let defaultRule = null;

    const ProductPaymentMilestone = require('../../../admin-panel/models/india_solarshop_db/product_payment_milestones.schema');
    const kitProj = { name: 1, kitName: 1, kit_image: 1, image: 1, images: 1, capacity: 1, description: 1 };
    const prodProj = { name: 1, title: 1, image: 1, image_url: 1, images: 1, sku_code: 1, description: 1 };

    const [
      whDocs,
      matchedKits,
      matchedKitsAlt,
      matchedProducts,
      fetchedRules,
      fetchedDefault,
      legacyKits,
      legacyDistricts,
      matchedTrialOrders,
    ] = await Promise.all([
      whIdsToLoad.length > 0
        ? CompanyWarehouse.find({ _id: { $in: whIdsToLoad } })
            .select('warehouse_name name warehouse_code city state_name')
            .lean()
            .catch(() => [])
        : Promise.resolve([]),
      epcKitIds.length > 0
        ? mongoose.connection.db.collection('pc_comobo_kit').find({ _id: { $in: epcKitIds } }, { projection: kitProj }).toArray().catch(() => [])
        : Promise.resolve([]),
      epcKitIds.length > 0
        ? mongoose.connection.db.collection('pc_combo_kits').find({ _id: { $in: epcKitIds } }, { projection: kitProj }).toArray().catch(() => [])
        : Promise.resolve([]),
      epcProductIds.length > 0
        ? mongoose.connection.db.collection('products').find({ _id: { $in: epcProductIds } }, { projection: prodProj }).toArray().catch(() => [])
        : Promise.resolve([]),
      (configuredMilestoneIds.length > 0 || epcKitIds.length > 0)
        ? ProductPaymentMilestone.find({
            $or: [
              ...(configuredMilestoneIds.length > 0 ? [{ _id: { $in: configuredMilestoneIds } }] : []),
              ...(epcKitIds.length > 0 ? [{ kit_id: { $in: epcKitIds } }] : []),
            ],
            is_active: true
          }).lean().catch(() => [])
        : Promise.resolve([]),
      epcOrders.length > 0
        ? ProductPaymentMilestone.findOne({ is_default: true, is_active: true }).lean().catch(() => null)
        : Promise.resolve(null),
      legacyKitIdSet.size > 0
        ? ComboKit.find({ _id: { $in: Array.from(legacyKitIdSet).map(id => new mongoose.Types.ObjectId(id)) } }).lean().catch(() => [])
        : Promise.resolve([]),
      legacyDistrictIdSet.size > 0
        ? GeoLevel2.find({ _id: { $in: Array.from(legacyDistrictIdSet).map(id => new mongoose.Types.ObjectId(id)) } }).select('name level_1').lean().catch(() => [])
        : Promise.resolve([]),
      trialOrderNumbers.length > 0
        ? TrialKitOrder.find({ order_number: { $in: trialOrderNumbers } })
            .select('order_number order_status delivery_details.delivered_at delivery_details.dispatched_at delivery_details.courier_name delivery_details.tracking_number delivery_details.tracking_url trial_source_order_type linked_po_quote_request_id future_intent feedback')
            .lean()
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    (matchedTrialOrders || []).forEach(tk => {
      if (tk?.order_number) trialOrderLookup[tk.order_number] = tk;
    });

    (whDocs || []).forEach(w => {
      warehouseLookup[String(w._id)] = {
        id: w._id,
        warehouse_name: w.warehouse_name || w.name,
        warehouse_code: w.warehouse_code,
        city: w.city || null,
        state_name: w.state_name || null,
      };
    });
    milestoneRules = fetchedRules || [];
    defaultRule = fetchedDefault || null;

    (matchedKits || []).forEach(k => {
      kitLookup[k._id.toString()] = {
        name: k.name || k.kitName,
        image: k.kit_image || k.image || (k.images && k.images[0]),
        capacity: k.capacity ? `${k.capacity} kW` : null,
        description: k.description,
      };
    });
    (matchedKitsAlt || []).forEach(k => {
      if (!kitLookup[k._id.toString()]) {
        kitLookup[k._id.toString()] = {
          name: k.name || k.kitName,
          image: k.kit_image || k.image || (k.images && k.images[0]),
          capacity: k.capacity ? `${k.capacity} kW` : null,
          description: k.description,
        };
      }
    });
    (matchedProducts || []).forEach(p => {
      productLookup[p._id.toString()] = {
        name: p.name || p.title,
        image: p.image || p.image_url || (p.images && p.images[0]),
        sku: p.sku_code,
        description: p.description,
      };
    });

    const { DEFAULT_STAGES } = require('../../../admin-panel/controller/product.payment.milestones.handler');
    const fallbackDefaultStages = (defaultRule?.order_stages_config && defaultRule.order_stages_config.length > 0)
      ? defaultRule.order_stages_config
      : DEFAULT_STAGES;

    const formattedEpcOrders = (epcOrders || []).map((o) => {
      const enrichedItems = (o.items || []).map(i => {
        const kitInfo = i.kit_id ? kitLookup[i.kit_id.toString()] : null;
        const prodInfo = i.product_id ? productLookup[i.product_id.toString()] : null;
        const resolvedName = (i.item_name && i.item_name !== 'Solar Kit') ? i.item_name : (kitInfo?.name || prodInfo?.name || i.item_name || 'Solar Kit Bundle');
        const resolvedImage = kitInfo?.image || prodInfo?.image || i.image || i.item_image || null;
        return {
          ...i,
          item_name: resolvedName,
          image: resolvedImage,
          kit_image: resolvedImage,
          capacity: kitInfo?.capacity || null,
          description: kitInfo?.description || prodInfo?.description || null,
        };
      });

      const firstItem = enrichedItems[0] || {};
      const firstItemName = firstItem.item_name || 'Solar Kit Bundle';
      const firstItemImage = firstItem.image || null;
      const totalAmount = (o.grand_total_paise || 0) / 100;
      const subtotal = (o.subtotal_paise || 0) / 100;
      const taxTotal = (o.tax_total_paise || 0) / 100;

      // Resolve Admin Stage TATs for this order from product_payment_milestones
      const orderConfiguredId = o.payment_milestones?.configured_milestone_id?.toString();
      const orderFirstKitId = (o.items || []).find(it => it.kit_id)?.kit_id?.toString();

      const matchedRule = (orderConfiguredId && (milestoneRules || []).find(r => r._id.toString() === orderConfiguredId))
        || (orderFirstKitId && (milestoneRules || []).find(r => r.kit_id && r.kit_id.toString() === orderFirstKitId))
        || defaultRule;

      const orderStagesConfig = (matchedRule?.order_stages_config && matchedRule.order_stages_config.length > 0)
        ? matchedRule.order_stages_config
        : fallbackDefaultStages;

      // Compute total turnaround days from Admin's order_stages_config
      const totalSlaDays = orderStagesConfig.reduce((acc, stg) => {
        const d = Number(stg.tat_days) || (stg.tat_hours ? Math.ceil(Number(stg.tat_hours) / 24) : 1);
        return acc + d;
      }, 0);

      const orderPlacedTime = o.created_at ? new Date(o.created_at).getTime() : Date.now();
      const computedDeliveryDate = new Date(orderPlacedTime + totalSlaDays * 24 * 60 * 60 * 1000).toISOString();

      const assignedWhId = o.fulfillment_bifurcation?.assigned_warehouse_id || o.assigned_warehouse_id || o.warehouse_id;
      const assignedWh = assignedWhId ? warehouseLookup[String(assignedWhId)] : null;
      const assignedWhCode = assignedWh?.warehouse_code || o.fulfillment_bifurcation?.assigned_warehouse_code || null;
      const trialItem = enrichedItems.find(it => it.is_trial_kit) || null;
      const tkDoc = o.order_number ? trialOrderLookup[o.order_number] : null;
      const tkStatus = tkDoc?.order_status || null;

      const hasDispatchInfo = Boolean(
        o.dispatch_tracking?.tracking_number ||
        o.dispatch_tracking?.courier_name ||
        tkDoc?.delivery_details?.tracking_number
      );
      const isDelivered = o.order_status === 'delivered' || tkStatus === 'delivered';
      const isReachedDest = o.order_status === 'reached_destination';
      const isInTransit = o.order_status === 'in_transit';
      const isDispatched =
        o.order_status === 'dispatched' ||
        tkStatus === 'out_for_delivery' ||
        tkStatus === 'dispatched' ||
        hasDispatchInfo;

      const isOnline = o.payment_method === 'icici_ecollection' || o.payment_gateway_used === 'icici_ecollection';

      // Status translation for EPC buyer view
      let displayStatus = 'pending';
      if (o.order_status === 'cancelled') displayStatus = 'cancelled';
      else if (isDelivered) displayStatus = 'delivered';
      else if (isReachedDest) displayStatus = 'reached_destination';
      else if (isInTransit) displayStatus = 'in_transit';
      else if (isDispatched) displayStatus = 'dispatched';
      else if (isOnline || o.payment_status === 'captured' || o.order_status === 'confirmed' || o.offline_payment?.verification_status === 'approved') displayStatus = 'confirmed';
      else if (o.payment_status === 'rejected') displayStatus = 'rejected';
      else if (o.payment_status === 'pending_verification') displayStatus = 'pending_verification';

      const effectiveOrderStatus = isDelivered
        ? 'delivered'
        : isReachedDest
          ? 'reached_destination'
          : isInTransit
            ? 'in_transit'
            : isDispatched
              ? 'dispatched'
              : o.order_status;

      return {
        _id: o._id,
        id: o._id,
        order_number: o.order_number,
        is_epc_order: true,
        order_type: 'offline_epc_order',
        trial_source_order_type: tkDoc?.trial_source_order_type || trialItem?.trial_source_order_type || null,
        linked_po_quote_request_id: tkDoc?.linked_po_quote_request_id || trialItem?.linked_po_quote_request_id || null,
        future_intent: tkDoc?.future_intent || null,
        trial_feedback: o.trial_feedback || tkDoc?.feedback || null,
        customer_id: o.epc_id,
        created_at: o.created_at,
        status: displayStatus,
        order_status: effectiveOrderStatus,
        payment_status: o.payment_status,
        payment_method: o.payment_method || 'offline_bank_transfer',
        payment_reference: o.payment_reference || o.offline_payment?.utr_number,
        fulfillment_source: o.fulfillment_source || (o.reseller_id ? 'franchise_warehouse' : 'company_warehouse'),
        warehouse: assignedWh
          ? assignedWh
          : (assignedWhCode ? { warehouse_name: assignedWhCode, warehouse_code: assignedWhCode } : null),
        reseller: o.reseller_id ? {
          id: o.reseller_id._id,
          business_name: o.reseller_id.business_name,
          mobile: o.reseller_id.mobile,
          email: o.reseller_id.email,
        } : null,
        offline_payment: o.offline_payment || {},
        invoice: o.invoice || {},
        order_stages_config: orderStagesConfig,
        total_sla_days: totalSlaDays,
        estimated_delivery_days: `${totalSlaDays} Business Days`,
        estimated_delivery_date: o.dispatch_tracking?.estimated_delivery || computedDeliveryDate,
        dispatch_tracking: {
          courier_name: o.dispatch_tracking?.courier_name || tkDoc?.delivery_details?.courier_name || null,
          tracking_number: o.dispatch_tracking?.tracking_number || tkDoc?.delivery_details?.tracking_number || null,
          tracking_url: o.dispatch_tracking?.tracking_url || tkDoc?.delivery_details?.tracking_url || null,
          dispatched_at: o.dispatch_tracking?.dispatched_at || tkDoc?.delivery_details?.dispatched_at || null,
          estimated_delivery: o.dispatch_tracking?.estimated_delivery || computedDeliveryDate,
          dispatch_notes: o.dispatch_tracking?.dispatch_notes || null,
        },
        assigned_vehicle: o.assigned_vehicle || null,
        items: enrichedItems,
        total_kits: enrichedItems.reduce((sum, i) => sum + (i.quantity || 1), 0),
        total_amount: totalAmount,
        grand_total_paise: o.grand_total_paise || 0,
        subtotal: subtotal,
        tax_total: taxTotal,
        discount_paise: o.discount_paise || 0,
        discount_inr: Math.round(o.discount_paise || 0) / 100,
        coupon_code: o.coupon_code || null,
        coupon_offer_id: o.coupon_offer_id || null,
        selling_price_snapshot: totalAmount,
        base_price_snapshot: subtotal,
        combo_kit_id: {
          _id: firstItem.kit_id?._id || firstItem.kit_id || firstItem.product_id?._id || firstItem.product_id || o._id,
          name: firstItemName,
          kitName: firstItemName,
          image: firstItemImage,
          kit_image: firstItemImage,
          capacity: firstItem.capacity,
          description: firstItem.description,
          selling_price_cached: totalAmount,
        },
        delivery_address: o.delivery_address || {},
        payment_milestones: o.payment_milestones ? {
          ...o.payment_milestones,
          order_stages_config: orderStagesConfig,
          total_sla_days: totalSlaDays,
        } : null,
        milestones: o.milestones || [],
      };
    });

    // 2. Populate legacy purchase orders fetched in parallel above
    let populatedOrders = [];
    if (legacyOrders.length > 0) {
      try {
        (legacyDistricts || []).forEach(d => {
          if (d.level_1 && mongoose.Types.ObjectId.isValid(d.level_1)) legacyStateIdSet.add(String(d.level_1));
        });
        const stateIds = Array.from(legacyStateIdSet).map(id => new mongoose.Types.ObjectId(id));
        const states = stateIds.length > 0
          ? await GeoLevel1.find({ _id: { $in: stateIds } }).select('name is_active').lean().catch(() => [])
          : [];

        const kitMap = {};
        (legacyKits || []).forEach(k => { kitMap[k._id.toString()] = k; });
        const stateMap = {};
        states.forEach(s => { stateMap[s._id.toString()] = s; });
        const districtMap = {};
        (legacyDistricts || []).forEach(d => { districtMap[d._id.toString()] = d; });

        populatedOrders = legacyOrders.map(order => {
          const populated = { ...order };
          if (order.combo_kit_id) {
            const matchedKit = kitMap[order.combo_kit_id.toString()];
            populated.combo_kit_id = matchedKit ? {
              ...matchedKit,
              kitName: matchedKit.name,
            } : null;
          }

          let matchedState = order.state_id ? stateMap[order.state_id.toString()] : null;
          let matchedDistrict = order.district_id ? districtMap[order.district_id.toString()] : null;

          if (order.state_id && order.district_id && order.state_id.toString() === order.district_id.toString()) {
            if (matchedDistrict && matchedDistrict.level_1) {
              matchedState = stateMap[matchedDistrict.level_1.toString()] || null;
            }
          }

          populated.state_id = matchedState;
          populated.district_id = matchedDistrict;

          return populated;
        });
      } catch (poErr) {
        console.error("Error populating legacy purchase orders:", poErr);
      }
    }

    const combined = [...formattedEpcOrders, ...populatedOrders];

    return res.status(200).json({ success: true, data: combined });
  } catch (error) {
    console.error('get_orders error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET Official SolarKits Escrow / Company Bank Details for Offline Transfer
 */
const get_company_bank_details = async (req, res) => {
  try {
    const { getDynamicCompanyBankDetails } = require("../../../admin-panel/services/epc.offline.checkout.service");
    const bankDetails = await getDynamicCompanyBankDetails();
    return res.status(200).json({
      success: true,
      status: "success",
      data: bankDetails,
    });
  } catch (error) {
    console.error("get_company_bank_details error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET Check Warehouse Stock by PIN Code & EPC Attribution
 */
const check_warehouse_stock = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { kit_id, product_id, quantity, pincode, district_id } = req.query;

    const { checkWarehouseStockAvailability } = require("../../../admin-panel/services/epc.offline.checkout.service");
    const result = await checkWarehouseStockAvailability({
      epc_id,
      kit_id,
      product_id,
      quantity: Number(quantity) || 1,
      pincode,
      district_id,
    });

    return res.status(200).json({
      success: true,
      status: "success",
      data: result,
    });
  } catch (error) {
    console.error("check_warehouse_stock error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─── MODULE 1.1: CHECKOUT WAREHOUSE CAPACITY CHECK ─────────────────────────────
/**
 * GET /api/india/v1/shop/checkout/warehouse-capacity-check
 *
 * Pre-checkout capacity validation before the buyer confirms delivery mode.
 * Query params:
 *   - fulfillment_mode: 'franchisee_warehouse' | 'epc_warehouse'
 *   - cart_items: JSON-encoded array of { kit_id, quantity, kw_per_kit, weight_kg_per_kit }
 *   - franchisee_id: (required when fulfillment_mode = franchisee_warehouse)
 *   - warehouse_id:  (required when fulfillment_mode = epc_warehouse)
 */
const checkout_warehouse_capacity_check = async (req, res) => {
  try {
    const { fulfillment_mode, cart_items, franchisee_id, warehouse_id, district_id } = req.query;

    if (!fulfillment_mode) {
      return res.status(400).json({ success: false, message: 'fulfillment_mode is required.' });
    }
    if (!['franchisee_warehouse', 'epc_warehouse'].includes(fulfillment_mode)) {
      return res.status(200).json({ success: true, status: 'success', allowed: true, message: 'No capacity check needed for direct site delivery.' });
    }

    let parsedCartItems = [];
    try {
      parsedCartItems = cart_items ? JSON.parse(cart_items) : [];
    } catch (_) {
      return res.status(400).json({ success: false, message: 'Invalid cart_items format. Must be a valid JSON array.' });
    }

    // ── Compute Order Load Metrics ──────────────────────────────────────────
    const order_load_metrics = parsedCartItems.reduce((acc, item) => {
      const qty = Number(item.quantity || item.qty || 1);
      acc.total_kits += qty;
      acc.total_kw += qty * Number(item.kw_per_kit || 0);
      acc.total_weight_kg += qty * Number(item.weight_kg_per_kit || 0);
      return acc;
    }, { total_kits: 0, total_kw: 0, total_weight_kg: 0 });

    const epc_id = req.user?.account_id || req.user?._id || req.user?.id;

    const { checkWarehouseCapacityForMode } = require('../../../admin-panel/services/epc.offline.checkout.service');
    const result = await checkWarehouseCapacityForMode({
      fulfillment_mode,
      order_load_metrics,
      franchisee_id,
      warehouse_id,
      district_id,
      epc_id,
    });

    return res.status(200).json({
      success: true,
      status: 'success',
      data: {
        order_load_metrics,
        ...result,
      },
    });
  } catch (error) {
    console.error('checkout_warehouse_capacity_check error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET /api/india/v1/shop/delivery-cost/calculate
 * Calculate delivery freight for a given pincode and product/kit
 * Query: { pincode, kit_id, quantity }
 */
const calculate_pincode_delivery_cost = async (req, res) => {
  try {
    const { pincode, kit_id, quantity = 1, order_type = 'loose' } = req.query;

    if (!pincode || !String(pincode).trim()) {
      return res.status(400).json({
        success: false,
        message: "PIN code is required to calculate delivery cost.",
      });
    }

    const cleanPincode = String(pincode).trim();
    if (!/^\d{6}$/.test(cleanPincode)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 6-digit PIN code.",
      });
    }

    // Normalize order type: loose, po, trial
    const rawOrderType = String(order_type || 'loose').toLowerCase();
    const normalizedOrderType = rawOrderType.includes('trial')
      ? 'trial'
      : (rawOrderType.includes('po') ? 'po' : 'loose');

    const qty = Math.max(1, parseInt(quantity, 10) || 1);
    const { PincodeDeliveryCost } = require("../../../admin-panel/models/india_solarshop_db");
    const ComboKit = require("../../../admin-panel/models/india_solarshop_db/combo_kits.schema");
    const { GeoLevel2 } = require("../../../admin-panel/models/geolocation_db");

    let kitDoc = null;
    let targetKitId = null;
    if (kit_id && mongoose.Types.ObjectId.isValid(kit_id)) {
      targetKitId = new mongoose.Types.ObjectId(kit_id);
      kitDoc = await ComboKit.findById(targetKitId).lean();
    }

    // 0. Resolve geolocation & strictly mapped 1 warehouse (no fallback)
    const geoDistrict = await GeoLevel2.findOne({
      'pincodes.pincode': cleanPincode,
      is_active: true,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    }).populate('level_1', 'name').lean();

    const { warehouses: mappedWarehouses, stateName: resolvedStateName } = geoDistrict
      ? await resolveWarehousesForLocation({
          targetDistrictId: geoDistrict._id.toString(),
          clusterId: geoDistrict.cluster || null,
          stateId: geoDistrict.level_1?._id || geoDistrict.level_1 || null
        })
      : { warehouses: [], stateName: null };

    const selectedWarehouse = (mappedWarehouses && mappedWarehouses.length > 0) ? mappedWarehouses[0] : null;

    // Validate Warehouse Eligibility (Capability + Activation + Order Type; Stock ONLY for Trial)
    let eligibilityError = null;
    if (!selectedWarehouse) {
      eligibilityError = `No active warehouse is mapped for PIN ${cleanPincode}.`;
    } else if (targetKitId) {
      const { WarehouseKitCapability } = require("../../../admin-panel/models/core_db");
      const capDoc = await WarehouseKitCapability.findOne({
        $or: [
          { warehouse_code: selectedWarehouse.warehouse_code },
          { warehouse_id: selectedWarehouse._id.toString() }
        ],
        status: 'Active'
      }).lean();

      const kitCategoryType = String(kitDoc?.kit_type || 'combo').toLowerCase();
      if (capDoc?.capabilities) {
        if (kitCategoryType.includes('custom') && capDoc.capabilities.customize_kit === false) {
          eligibilityError = 'Customize Kits are currently disabled for this warehouse.';
        } else if (kitCategoryType.includes('bulk') && capDoc.capabilities.bulk_kit === false) {
          eligibilityError = 'Bulk Kits are currently disabled for this warehouse.';
        } else if (!kitCategoryType.includes('custom') && !kitCategoryType.includes('bulk') && capDoc.capabilities.combo_kit === false) {
          eligibilityError = 'Combo Kits are currently disabled for this warehouse.';
        }
      }

      if (!eligibilityError) {
        const activationDoc = await WarehouseKitActivation.findOne({
          warehouse_id: selectedWarehouse._id,
          combo_kit_id: targetKitId,
          is_combokit_active: true,
          is_active: true,
          deleted_at: null
        }).lean();

        const requiredOrderTypeKey = normalizedOrderType === 'trial'
          ? 'trial_order'
          : (normalizedOrderType === 'po' ? 'po_order' : 'loose_order');

        if (!activationDoc) {
          eligibilityError = 'Selected kit is not activated in the mapped warehouse.';
        } else if (
          Array.isArray(selectedWarehouse.order_fulfillment_types) &&
          selectedWarehouse.order_fulfillment_types.length > 0 &&
          !selectedWarehouse.order_fulfillment_types.includes(requiredOrderTypeKey)
        ) {
          eligibilityError = `${normalizedOrderType.toUpperCase()} orders are not enabled for this warehouse.`;
        }
      }

      // Stock check applies ONLY to Trial Kits (Loose & PO do NOT check stock)
      if (!eligibilityError && normalizedOrderType === 'trial') {
        const { TrialKitInventory } = require('../../../admin-panel/models/india_solarshop_db');
        const trialInvDocs = await TrialKitInventory.find({
          combo_kit_id: targetKitId,
          status: 'active',
          $or: [
            { warehouse_id: selectedWarehouse._id },
            { warehouse_id: null },
            { warehouse_id: { $exists: false } }
          ]
        }).lean();

        const totalTrialStock = (trialInvDocs || []).reduce(
          (sum, inv) => sum + Math.max(0, Number(inv.available_stock || 0)),
          0
        );
        if (totalTrialStock <= 0) {
          eligibilityError = 'Trial kit stock is currently unavailable at the mapped warehouse.';
        }
      }
    }

    if (eligibilityError) {
      return res.status(200).json({
        success: true,
        data: {
          pincode: cleanPincode,
          order_type: normalizedOrderType,
          is_serviceable: false,
          manual_quote: true,
          availability_status: 'unavailable',
          state_name: resolvedStateName || geoDistrict?.level_1?.name || null,
          district_name: geoDistrict?.name || null,
          warehouse: selectedWarehouse ? {
            id: selectedWarehouse._id.toString(),
            code: selectedWarehouse.warehouse_code,
            name: selectedWarehouse.warehouse_name || selectedWarehouse.name,
            type: selectedWarehouse.warehouse_type || 'master',
          } : null,
          delivery_cost: 0,
          formatted_delivery_cost: 'Unavailable / Manual Quote',
          message: eligibilityError,
        },
      });
    }

    // Helper: lookup delivery rule preferring the mapped warehouse first
    const findDeliveryRule = async (whFilter = {}) => {
      const base = { pincode: cleanPincode, is_active: true, ...whFilter };
      if (targetKitId) {
        const byKit = await PincodeDeliveryCost.findOne({ ...base, combo_kit_id: targetKitId }).lean();
        if (byKit) return byKit;
      }
      const byPin = await PincodeDeliveryCost.findOne({ ...base, combo_kit_id: null }).lean();
      if (byPin) return byPin;

      if (geoDistrict) {
        const distBase = { district_id: geoDistrict._id, is_active: true, ...whFilter };
        if (targetKitId) {
          const byDistKit = await PincodeDeliveryCost.findOne({ ...distBase, combo_kit_id: targetKitId }).lean();
          if (byDistKit) return byDistKit;
        }
        const byDist = await PincodeDeliveryCost.findOne({ ...distBase, combo_kit_id: null }).lean();
        if (byDist) return byDist;
      }
      return null;
    };

    const whScopeFilter = selectedWarehouse ? {
      $or: [
        { warehouse_id: selectedWarehouse._id },
        { warehouse_code: selectedWarehouse.warehouse_code }
      ]
    } : {};

    // 1. Warehouse-scoped rate rule first; for Loose/PO also allow general pincode rule if warehouse-specific not set
    let rateRule = await findDeliveryRule(whScopeFilter);
    let warehouseSpecificRateFound = Boolean(rateRule);
    if (!rateRule && normalizedOrderType !== 'trial') {
      rateRule = await findDeliveryRule({});
    }

    // Resolve order-type specific delivery cost
    let resolvedDeliveryCost = 0;
    let resolvedPricingMode = 'fixed';
    let isFreeDelivery = false;
    let isServiceable = false;
    let manualQuote = false;

    if (normalizedOrderType === 'trial') {
      // Trial Kit: Fixed PIN rate for mapped warehouse; if not set -> Free Delivery (₹0)
      isServiceable = true;
      if (warehouseSpecificRateFound && rateRule) {
        const tCost = Number(rateRule.trial_delivery_cost || 0);
        const fCost = Number(rateRule.delivery_cost || 0);
        resolvedDeliveryCost = tCost > 0 ? tCost : fCost;
      } else {
        resolvedDeliveryCost = 0;
      }
      isFreeDelivery = resolvedDeliveryCost === 0;
    } else {
      // Loose / PO: Road-distance rate from mapped warehouse first, else configured fixed cost, else Manual Quote
      if (rateRule) {
        isServiceable = true;
        const distKm = Number(rateRule.distance_km || 0);
        const perKmRate = normalizedOrderType === 'po'
          ? Number(rateRule.rate_per_km_po || 0)
          : Number(rateRule.rate_per_km_loose || 0);
        const baseCost = Number(rateRule.base_delivery_cost || 0);

        if (distKm > 0 && perKmRate > 0) {
          resolvedPricingMode = 'per_km';
          resolvedDeliveryCost = Math.round(baseCost + distKm * perKmRate);
        } else {
          const orderSpecificCost = normalizedOrderType === 'po'
            ? Number(rateRule.po_delivery_cost || 0)
            : Number(rateRule.loose_delivery_cost || 0);
          resolvedDeliveryCost = orderSpecificCost > 0 ? orderSpecificCost : Number(rateRule.delivery_cost || 0);
        }
      } else {
        isServiceable = false;
        manualQuote = true;
      }
    }

    const deliveryCost = resolvedDeliveryCost;
    const stateName = rateRule?.state_name || resolvedStateName || geoDistrict?.level_1?.name || null;
    const districtName = rateRule?.district_name || geoDistrict?.name || null;
    const estMin = rateRule?.estimated_days_min || 3;
    const estMax = rateRule?.estimated_days_max || 7;

    // Calculate item pricing if kitDoc or unit_price query param is found
    const unitPrice = req.query.unit_price
      ? Number(req.query.unit_price)
      : kitDoc
        ? Number(kitDoc.selling_price_inr || kitDoc.selling_price_cached || kitDoc.base_price_cached || 0)
        : 0;
    const itemsSubtotal = unitPrice * qty;

    let gstRate = 13.8;
    if (req.query.gst_rate !== undefined && req.query.gst_rate !== null && !isNaN(Number(req.query.gst_rate))) {
      gstRate = Number(req.query.gst_rate);
    } else if (targetKitId) {
      const marginDoc = await CompanyMargin.findOne({
        combo_kit_id: targetKitId,
        is_active: true,
        deleted_at: null,
      }).sort({ updated_at: -1 }).lean();

      if (marginDoc?.gst_rate != null && !isNaN(Number(marginDoc.gst_rate))) {
        gstRate = Number(marginDoc.gst_rate);
      } else if (kitDoc?.gst_rate != null && !isNaN(Number(kitDoc.gst_rate))) {
        gstRate = Number(kitDoc.gst_rate);
      } else {
        const shopSettings = (await SolarShopSettings.findOne().lean()) || {};
        if (shopSettings?.gst_rate != null && !isNaN(Number(shopSettings.gst_rate))) {
          gstRate = Number(shopSettings.gst_rate);
        }
      }
    }

    const gstAmount = itemsSubtotal > 0 ? Math.round(itemsSubtotal - itemsSubtotal / (1 + gstRate / 100)) : 0;
    const totalPayable = itemsSubtotal + deliveryCost;

    return res.status(200).json({
      success: true,
      data: {
        pincode: cleanPincode,
        order_type: normalizedOrderType,
        is_serviceable: isServiceable,
        is_free_delivery: isFreeDelivery,
        manual_quote: manualQuote,
        availability_status: isServiceable ? 'available' : 'manual_quote',
        state_name: stateName,
        district_name: districtName,
        warehouse: selectedWarehouse ? {
          id: selectedWarehouse._id.toString(),
          code: selectedWarehouse.warehouse_code,
          name: selectedWarehouse.warehouse_name || selectedWarehouse.name,
          type: selectedWarehouse.warehouse_type || 'master',
        } : (rateRule?.warehouse_name ? {
          code: rateRule.warehouse_code,
          name: rateRule.warehouse_name,
          type: rateRule.warehouse_type || 'master',
        } : null),
        pricing_mode: resolvedPricingMode,
        distance_km: rateRule?.distance_km || 0,
        delivery_cost: deliveryCost,
        rates_breakdown: {
          loose: rateRule ? Number(rateRule.loose_delivery_cost ?? rateRule.delivery_cost ?? 0) : 0,
          po: rateRule ? Number(rateRule.po_delivery_cost ?? rateRule.delivery_cost ?? 0) : 0,
          trial: normalizedOrderType === 'trial' ? deliveryCost : (rateRule ? Number(rateRule.trial_delivery_cost ?? rateRule.delivery_cost ?? 0) : 0),
        },
        formatted_delivery_cost: isFreeDelivery
          ? 'FREE (₹0)'
          : (manualQuote ? 'Manual Quote Required' : `₹${deliveryCost.toLocaleString("en-IN")}`),
        estimated_days_min: estMin,
        estimated_days_max: estMax,
        estimated_timeline: `${estMin} - ${estMax} Business Days`,
        pricing: {
          unit_price: unitPrice,
          quantity: qty,
          items_subtotal: itemsSubtotal,
          delivery_cost: deliveryCost,
          total_payable: totalPayable,
          gst_rate: gstRate,
          gst_amount: gstAmount,
        },
        message: isFreeDelivery
          ? `Free Trial delivery from ${selectedWarehouse?.warehouse_name || selectedWarehouse?.warehouse_code} to ${districtName ? districtName + ', ' : ''}${stateName || ''} (${cleanPincode})`
          : isServiceable
            ? `Delivery available from ${selectedWarehouse?.warehouse_name || selectedWarehouse?.warehouse_code} to ${districtName ? districtName + ', ' : ''}${stateName || ''} (${cleanPincode}) for ${normalizedOrderType.toUpperCase()} order`
            : `Manual quote required or delivery unavailable for PIN ${cleanPincode}.`,
      },
    });
  } catch (error) {
    console.error("calculate_pincode_delivery_cost error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST Create EPC Offline Bank Transfer Checkout with Payment Receipt
 */
const create_epc_offline_checkout = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    if (!epc_id) {
      return res.status(401).json({ success: false, message: "Authentication required for checkout." });
    }

    // Sub-user authorization check for checkout (allow if EPC Admin approved via approval_id)
    const callerAccount = await EpcAccount.findById(epc_id).lean();
    const approvalIdForOffline = req.body?.approval_id || null;
    if (approvalIdForOffline && mongoose.Types.ObjectId.isValid(String(approvalIdForOffline))) {
      const rootAccId = callerAccount?.parent_account_id || callerAccount?._id;
      const approvalDoc = await EpcCartApproval.findOne({
        _id: approvalIdForOffline,
        parent_epc_id: rootAccId,
        deleted_at: null
      }).lean();
      if (approvalDoc && (approvalDoc.status === 'converted' || approvalDoc.converted_order_id)) {
        const { formatApprovalPaidMessage } = require('./epc.warehouse.handler');
        return res.status(409).json({
          success: false,
          code: 'APPROVAL_ALREADY_PAID',
          message: formatApprovalPaidMessage(approvalDoc)
        });
      }
      if (approvalDoc && approvalDoc.status !== 'approved') {
        return res.status(400).json({
          success: false,
          message: `Cart approval is ${approvalDoc.status}, cannot proceed to payment.`
        });
      }
      if (approvalDoc && approvalDoc.expires_at && new Date(approvalDoc.expires_at) < new Date()) {
        return res.status(400).json({
          success: false,
          code: 'APPROVAL_EXPIRED',
          message: 'Cart approval validity has expired. Please re-submit for approval.'
        });
      }
    }
    const canProceed = await verifySubUserCheckoutPermission(callerAccount, approvalIdForOffline);
    if (!canProceed) {
      return res.status(403).json({
        success: false,
        message: 'Your account does not have authorization to checkout orders. Please contact your EPC Admin.'
      });
    }

    // Parse body data (handles both JSON and multipart form data)
    let body = req.body || {};
    let items = body.items;
    let delivery_address = body.delivery_address;
    let offline_payment_data = body.offline_payment_data || {};

    if (typeof items === 'string') {
      try { items = JSON.parse(items); } catch (e) { }
    }
    if (typeof delivery_address === 'string') {
      try { delivery_address = JSON.parse(delivery_address); } catch (e) { }
    }
    if (typeof offline_payment_data === 'string') {
      try { offline_payment_data = JSON.parse(offline_payment_data); } catch (e) { }
    }

    // Capture uploaded receipt file if present
    if (req.files && req.files.length > 0) {
      const uploadedFile = req.files.find(f => f.fieldname === 'payment_receipt' || f.fieldname === 'receipt' || f.fieldname === 'file') || req.files[0];
      if (uploadedFile) {
        offline_payment_data.receipt_url = uploadedFile.path;
        offline_payment_data.receipt_filename = uploadedFile.originalname;
      }
    }

    if (body.utr_number && !offline_payment_data.utr_number) {
      offline_payment_data.utr_number = body.utr_number;
    }
    if (body.amount_paid && !offline_payment_data.amount_paid) {
      offline_payment_data.amount_paid = Number(body.amount_paid);
    }
    if (body.payment_date && !offline_payment_data.payment_date) {
      offline_payment_data.payment_date = body.payment_date;
    }
    if (body.sender_bank_name && !offline_payment_data.sender_bank_name) {
      offline_payment_data.sender_bank_name = body.sender_bank_name;
    }

    // Validate coupon eligibility (expiry, min order, limits, customer type, cluster, kit/variant) before placing order
    const appliedCouponCode = String(body.coupon_code || '').trim().toUpperCase();
    const appliedCouponOfferId = body.coupon_offer_id || null;
    let redeemedOfferDoc = null;
    let couponEval = null;
    if (appliedCouponCode || appliedCouponOfferId) {
      const { evaluateCouponEligibility } = require("../../../admin-panel/controller/solarshop/offers.handler");
      let lookupCode = appliedCouponCode;
      if (!lookupCode && appliedCouponOfferId && mongoose.Types.ObjectId.isValid(String(appliedCouponOfferId))) {
        const tmpOffer = await OfferMaster.findOne({ _id: appliedCouponOfferId, deleted_at: null }).select('coupon_code').lean();
        if (tmpOffer?.coupon_code) lookupCode = tmpOffer.coupon_code;
      }
      if (lookupCode) {
        const orderSubtotal = Number(body.order_subtotal || body.subtotal || (items || []).reduce((s, it) => s + Number(it.line_total || it.total || (Number(it.unit_price || it.price || 0) * Number(it.quantity || it.qty || 1))), 0));
        const totalQty = (items || []).reduce((s, it) => s + Number(it.quantity || it.qty || 1), 0);
        couponEval = await evaluateCouponEligibility({
          coupon_code: lookupCode,
          epc_id,
          cluster_id: body.cluster_id || null,
          order_subtotal: orderSubtotal,
          total_qty: totalQty,
          kit_ids: (items || []).map((it) => it.kit_id || it.product_id || it.id).filter(Boolean),
          variant_ids: (items || []).map((it) => it.variant_id).filter(Boolean),
          campaign_id: body.campaign_id || req.query?.campaign_id || null
        });
        if (!couponEval.valid) {
          return res.status(couponEval.statusCode || 400).json({
            success: false,
            message: couponEval.message
          });
        }
        redeemedOfferDoc = { _id: couponEval.offer_id, coupon_code: couponEval.coupon_code, campaign_id: couponEval.campaign_id };
        offline_payment_data.coupon_code = couponEval.coupon_code;
        offline_payment_data.coupon_offer_id = couponEval.offer_id;
        offline_payment_data.campaign_id = couponEval.campaign_id;
        offline_payment_data.coupon_discount_amount = couponEval.discount_amount;
      }
    }

    let fulfillment_mode = body.fulfillment_mode || 'direct_site';
    if (body.warehouse_id && !offline_payment_data.warehouse_id) {
      offline_payment_data.warehouse_id = body.warehouse_id;
    }
    let order_load_metrics = body.order_load_metrics;
    if (typeof order_load_metrics === 'string') {
      try { order_load_metrics = JSON.parse(order_load_metrics); } catch (e) { }
    }

    const { createEpcOfflineOrder } = require("../../../admin-panel/services/epc.offline.checkout.service");
    const result = await createEpcOfflineOrder({
      epc_id,
      items,
      delivery_address,
      offline_payment_data,
      actor_id: epc_id,
      req,
      fulfillment_mode,
      order_load_metrics,
    });

    if (approvalIdForOffline && mongoose.Types.ObjectId.isValid(String(approvalIdForOffline))) {
      const { markCartApprovalConverted } = require('./epc.warehouse.handler');
      await markCartApprovalConverted({
        approvalId: approvalIdForOffline,
        callerAccount,
        orderId: result?._id || result?.order?._id || null,
        orderNumber: result?.order_code || result?.order_number || result?.order?.order_number || ''
      }).catch((e) => console.warn('[Cart Approval Convert Warning]:', e.message));
    }

    // Remove checked-out items from persisted cart, preserving any other milestone cards
    try {
      const cartDoc = await Cart.findOne({ account_id: epc_id });
      if (cartDoc && Array.isArray(cartDoc.cart)) {
        const orderedKitIds = new Set((items || []).map(it => String(it.kit_id || it.product_id || it.id || '')));
        const remainingCart = cartDoc.cart.filter(cItem => {
          const cId = String(cItem.kit_id || cItem.id || cItem.product_id || '');
          return !orderedKitIds.has(cId);
        });
        await Cart.findOneAndUpdate({ account_id: epc_id }, { $set: { cart: remainingCart, updated_at: new Date() } });
      }
    } catch (cartCleanErr) {
      console.warn("Could not selectively clear cart, falling back:", cartCleanErr.message);
      await Cart.findOneAndUpdate({ account_id: epc_id }, { $set: { cart: [] } });
    }

    try {
      const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
      sendAdminNotification({
        title: `New EPC Order Placed (${result.order_code || 'Order'})`,
        message: `EPC order placed with offline payment receipt. Submitted for verification.`,
        category: 'orders',
        priority: 'high',
        action_url: '/admin-panel/solar-shop/po-orders',
        metadata: { order_id: result._id, epc_id }
      }).catch(err => console.warn('[Order Notification Warning]:', err.message));
    } catch (notifErr) {
      console.warn('[Admin Notification Error]:', notifErr.message);
    }

    if (redeemedOfferDoc && couponEval) {
      const revAmount = Number(result?.total_amount || result?.grand_total || couponEval.final_payable || 0);
      await OfferMaster.updateOne(
        { _id: redeemedOfferDoc._id },
        {
          $addToSet: { redeemed_epc_ids: epc_id },
          $push: {
            claim_history: {
              epc_id,
              order_id: result?._id || null,
              order_number: result?.order_code || result?.order_number || null,
              discount_given: Number(couponEval.discount_amount || 0),
              claimed_at: new Date()
            }
          },
          $inc: {
            total_used_count: 1,
            orders_count: 1,
            total_discount_given: Number(couponEval.discount_amount || 0),
            total_revenue_generated: revAmount
          }
        }
      ).catch((e) => console.warn('[Coupon Redemption Track Warning]:', e.message));
      const existingUserEntry = await OfferMaster.updateOne(
        { _id: redeemedOfferDoc._id, 'user_redemptions.user_id': epc_id },
        { $inc: { 'user_redemptions.$.count': 1 }, $set: { 'user_redemptions.$.last_used_at': new Date() } }
      ).catch(() => ({ matchedCount: 0 }));
      if (!existingUserEntry?.matchedCount) {
        await OfferMaster.updateOne(
          { _id: redeemedOfferDoc._id },
          { $push: { user_redemptions: { user_id: epc_id, count: 1, last_used_at: new Date() } } }
        ).catch(() => {});
      }
      syncVersion.bump('coupons');
      try {
        const epcInfo = await EpcAccount.findById(epc_id).select('name email whatsapp').lean().catch(() => null);
        const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
        sendAdminNotification({
          title: `Coupon Claimed in Order: ${redeemedOfferDoc.coupon_code}`,
          message: `${epcInfo?.name || 'EPC'} placed Order #${result?.order_code || result?.order_number || ''} using coupon ${redeemedOfferDoc.coupon_code} (Discount: ₹${Number(couponEval.discount_amount || 0).toLocaleString('en-IN')}).`,
          category: 'epc',
          priority: 'high',
          action_url: '/admin-panel/solar-shop/india/order-management-settings/offers?tab=particular_epc',
          metadata: {
            alert_type: 'EPC_COUPON_CLAIMED',
            epc_id: String(epc_id),
            epc_name: epcInfo?.name || '',
            coupon_code: redeemedOfferDoc.coupon_code,
            order_number: result?.order_code || result?.order_number || ''
          }
        }).catch(() => {});
      } catch {}
    }
    syncVersion.bump('orders');

    return res.status(201).json({
      success: true,
      status: "success",
      message: "Order placed successfully! Payment submitted for Accounts Department verification.",
      data: result,
    });
  } catch (error) {
    console.error("create_epc_offline_checkout error:", error);
    return res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * POST Re-submit EPC Payment Proof after Accounts Rejection
 */
const resubmit_epc_offline_payment = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { id } = req.params;

    let body = req.body || {};
    let receipt_url = body.receipt_url;
    let receipt_filename = body.receipt_filename;

    if (req.files && req.files.length > 0) {
      const uploadedFile = req.files.find(f => f.fieldname === 'payment_receipt' || f.fieldname === 'receipt' || f.fieldname === 'file') || req.files[0];
      if (uploadedFile) {
        receipt_url = uploadedFile.path;
        receipt_filename = uploadedFile.originalname;
      }
    }

    const { resubmitEpcPaymentProof } = require("../../../admin-panel/services/epc.offline.checkout.service");
    const updatedOrder = await resubmitEpcPaymentProof({
      order_id: id,
      epc_id,
      utr_number: body.utr_number,
      amount_paid: body.amount_paid,
      payment_date: body.payment_date,
      receipt_url,
      receipt_filename,
      sender_bank_name: body.sender_bank_name,
      req,
    });

    return res.status(200).json({
      success: true,
      status: "success",
      message: "Payment receipt and UTR re-submitted successfully for verification.",
      data: updatedOrder,
    });
  } catch (error) {
    console.error("resubmit_epc_offline_payment error:", error);
    return res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * POST Submit EPC Remaining Payment for Milestone 2 (Before Dispatch)
 */
const submit_epc_milestone_payment = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { id } = req.params;

    let body = req.body || {};
    let receipt_url = body.receipt_url;
    let receipt_filename = body.receipt_filename;

    if (req.files && req.files.length > 0) {
      const uploadedFile = req.files.find(f => f.fieldname === 'payment_receipt' || f.fieldname === 'receipt' || f.fieldname === 'file') || req.files[0];
      if (uploadedFile) {
        receipt_url = uploadedFile.path;
        receipt_filename = uploadedFile.originalname;
      }
    }

    const { submitEpcMilestonePayment } = require("../../../admin-panel/services/epc.offline.checkout.service");
    const updatedOrder = await submitEpcMilestonePayment({
      order_id: id,
      epc_id,
      milestone_number: Number(body.milestone_number || 2),
      utr_number: body.utr_number,
      amount_paid: Number(body.amount_paid),
      payment_date: body.payment_date,
      receipt_url,
      receipt_filename,
      sender_bank_name: body.sender_bank_name,
      account_holder_name: body.account_holder_name,
      payment_method: body.payment_method,
      payment_gateway_used: body.payment_gateway_used,
      req,
    });

    try {
      const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
      sendAdminNotification({
        title: `New 2nd Payment Submitted (${updatedOrder.order_number})`,
        message: `EPC buyer submitted 2nd/remaining milestone payment proof for order ${updatedOrder.order_number}. Verification pending before dispatch.`,
        category: 'orders',
        priority: 'urgent',
        action_url: '/account-panel/solar-shop/customer-payment-followup',
        metadata: { order_id: updatedOrder._id, order_number: updatedOrder.order_number, epc_id, event: 'second_payment_submitted' }
      }).catch(err => console.warn('[Order Notification Warning]:', err.message));
    } catch (notifErr) { }

    return res.status(200).json({
      success: true,
      status: "success",
      message: "Remaining milestone payment submitted successfully! Accounts team is verifying for dispatch clearance.",
      data: updatedOrder,
    });
  } catch (error) {
    console.error("submit_epc_milestone_payment error:", error);
    return res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * Public checkout resolver for product payment milestones
 */
const { resolve_payment_milestones } = require("../../../admin-panel/controller/product.payment.milestones.handler");

/**
 * GET Tax Invoice Data for Approved EPC Order
 */
const get_epc_order_invoice_data = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { id } = req.params;

    const { EpcOrder, FpoOrder, SolarShopSettings } = require("../../../admin-panel/models/india_solarshop_db");
    let order = await EpcOrder.findOne({ _id: id, epc_id })
      .populate('epc_id', 'name email whatsapp gstin company_name address')
      .populate('reseller_id', 'business_name gst_number address mobile email')
      .lean();

    if (!order && FpoOrder) {
      order = await FpoOrder.findOne({
        _id: id,
        $or: [{ epc_id }, { 'po_origin.epc_id': epc_id }, { buyer_id: epc_id }]
      })
        .populate('epc_id', 'name email whatsapp gstin company_name address')
        .populate('franchisee_id', 'name business_name gst_number address mobile email')
        .lean();
    }

    if (!order) {
      return res.status(404).json({ success: false, message: "Order record not found." });
    }

    const whId = order.assigned_warehouse_id || order.warehouse_id || order.bifurcation_snapshot?.warehouse_id;
    const [whDoc, shopSettings] = await Promise.all([
      (whId && mongoose.Types.ObjectId.isValid(whId))
        ? CompanyWarehouse.findById(whId).select('warehouse_name name gstin gst_number address city state_name pincode email support_email').lean().catch(() => null)
        : null,
      SolarShopSettings
        ? SolarShopSettings.findOne({ deleted_at: null }).lean().catch(() => null)
        : null
    ]);

    const formatPaymentMethod = (raw) => {
      const val = String(raw || '').toLowerCase();
      if (val === 'icici_ecollection' || val === 'van') return 'ICICI e-Collection (VAN)';
      if (val === 'online' || val === 'razorpay' || val === 'upi') return 'Online Payment';
      if (val === 'offline_bank_transfer' || val === 'bank_transfer' || !val) return 'Offline Bank Transfer';
      return raw;
    };

    const whAddress = whDoc
      ? [whDoc.address, whDoc.city, whDoc.state_name, whDoc.pincode].filter(Boolean).join(', ')
      : '';

    const invoiceData = {
      invoice_number: order.invoice?.invoice_number || `INV-SK-${new Date().getFullYear()}-${String(order._id).slice(-5).toUpperCase()}`,
      invoice_date: order.invoice?.invoice_date || order.updated_at || order.created_at,
      order_number: order.order_number,
      order_date: order.created_at,
      buyer: {
        name: order.epc_id?.name || 'EPC Buyer',
        company_name: order.epc_id?.company_name || order.epc_id?.name,
        gstin: order.epc_id?.gstin || 'N/A',
        email: order.epc_id?.email,
        phone: order.epc_id?.whatsapp,
        delivery_address: order.delivery_address,
      },
      seller: {
        company_name: whDoc?.warehouse_name || whDoc?.name || shopSettings?.company_name || 'SolarKits Technologies Pvt Ltd',
        gstin: whDoc?.gstin || whDoc?.gst_number || shopSettings?.gstin || 'N/A',
        address: whAddress || shopSettings?.company_address || '',
        support_email: whDoc?.support_email || whDoc?.email || shopSettings?.support_email || 'support@solarkits.in',
      },
      partner_attribution: order.reseller_id ? {
        business_name: order.reseller_id.business_name,
        gst_number: order.reseller_id.gst_number,
      } : null,
      items: (order.items || []).map((i) => ({
        item_name: i.item_name,
        quantity: i.quantity,
        unit_price: (i.unit_price_paise || 0) / 100,
        taxable_amount: ((i.quantity * i.unit_price_paise) || 0) / 100,
        gst_rate: i.gst_rate || 13.8,
        tax_amount: (i.tax_paise || 0) / 100,
        total_amount: (i.total_price_paise || 0) / 100,
      })),
      financials: {
        subtotal: (o => (o.subtotal_paise || 0) / 100)(order),
        tax_total: (o => (o.tax_total_paise || 0) / 100)(order),
        shipping_fee: (o => (o.shipping_fee_paise || 0) / 100)(order),
        grand_total: (o => (o.grand_total_paise || 0) / 100)(order),
      },
      payment: {
        payment_method: formatPaymentMethod(order.payment_method || order.payment_mode),
        payment_status: order.payment_status,
        utr_number: order.offline_payment?.utr_number || order.payment_reference,
        payment_date: order.offline_payment?.payment_date || order.created_at,
      },
    };

    return res.status(200).json({ success: true, data: invoiceData });
  } catch (error) {
    console.error("get_epc_order_invoice_data error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET /india/v1/shop/orders/:id/delivery-documents
 * Fetches dynamic Delivery Documents & Verification state for a buyer's order (merging epc_orders + delivery_orders).
 */
const get_epc_order_delivery_documents = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { id } = req.params;

    const { EpcOrder, FpoOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const {
      resolveActiveDeliveryDocSettings,
      buildOrderDeliveryDocuments,
    } = require("../../../admin-panel/services/delivery.documents.helper");

    let order = await EpcOrder.findOne({ _id: id, epc_id })
      .populate("epc_id", "name email whatsapp gstin company_name address")
      .populate("warehouse_id", "warehouse_name warehouse_code address pincode manager")
      .lean();

    if (!order && FpoOrder) {
      order = await FpoOrder.findOne({
        _id: id,
        $or: [{ epc_id }, { "po_origin.epc_id": epc_id }, { buyer_id: epc_id }],
      }).lean();
    }

    if (!order) {
      return res.status(404).json({ success: false, message: "Order record not found." });
    }

    const db = require("mongoose").connection.db;
    const linkedDeliveryOrder = await db.collection("delivery_orders").findOne({
      $or: [
        { order_number: order.order_number },
        { order_id: String(order._id) },
        { "stops.order_number": order.order_number },
        { "stops.order_id": order._id },
      ],
    });

    const settings = await resolveActiveDeliveryDocSettings(order.warehouse_id?._id || order.warehouse_id || null);
    const matchedStop = linkedDeliveryOrder?.stops?.find(
      (s) => s.order_number === order.order_number || String(s.order_id) === String(order._id)
    ) || linkedDeliveryOrder?.stops?.[0] || null;

    // Prefer linkedDeliveryOrder docs if present, else epcOrder docs
    const mergedOrder = {
      ...order,
      ...(linkedDeliveryOrder ? {
        delivery_number: linkedDeliveryOrder.delivery_number || linkedDeliveryOrder.delivery_order_id,
        dispatch_evidence: linkedDeliveryOrder.dispatch_evidence,
        delivery_completion: linkedDeliveryOrder.delivery_completion,
        transport_details: linkedDeliveryOrder.transport_details,
        vehicles_allocated: linkedDeliveryOrder.vehicles_allocated,
        delivery_status: linkedDeliveryOrder.delivery_status || linkedDeliveryOrder.status,
        delivery_documents:
          order.delivery_documents && order.delivery_documents.length > 0
            ? order.delivery_documents
            : linkedDeliveryOrder.delivery_documents,
      } : {}),
    };

    const documents = buildOrderDeliveryDocuments({
      order: mergedOrder,
      stop: matchedStop,
      settings,
    });

    return res.status(200).json({
      success: true,
      data: {
        order: {
          _id: order._id,
          order_number: order.order_number,
          delivery_number: mergedOrder.delivery_number || null,
          order_status: mergedOrder.delivery_status || order.order_status || order.status,
          warehouse: order.warehouse_id || null,
          buyer: order.epc_id || null,
          delivery_address: order.delivery_address || null,
        assigned_vehicle: order.assigned_vehicle || mergedOrder.vehicles_allocated?.[0] || null,
          dispatch_tracking: order.dispatch_tracking || null,
          items: order.items || [],
        },
        delivery_verification: {
          ...(order.delivery_verification || {}),
          otp_code:
            matchedStop?.pod?.otp_code ||
            mergedOrder.otp_verification?.otp_code ||
            order.delivery_verification?.otp_code ||
            null,
          otp_verified: Boolean(
            matchedStop?.pod?.otp_verified ||
              mergedOrder.otp_verification?.verified_at ||
              order.delivery_verification?.otp_verified
          ),
          verification_mode:
            mergedOrder.delivery_completion?.verification_mode ||
            matchedStop?.pod?.verification_mode ||
            order.delivery_verification?.verification_mode ||
            null,
          otp_bypass_reason:
            mergedOrder.delivery_completion?.otp_bypass_reason ||
            matchedStop?.pod?.otp_bypass_reason ||
            order.delivery_verification?.otp_bypass_reason ||
            null,
        },
        settings,
        documents,
      },
    });
  } catch (error) {
    console.error("get_epc_order_delivery_documents error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /india/v1/shop/orders/:id/delivery-documents
 * Allows Buyer (EPC) to upload signed POD photo or submit Material Inspection & Handover Checklist.
 */
const upload_epc_order_delivery_document = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id;
    const { id } = req.params;

    const { EpcOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const {
      upsertOrderDocumentRecord,
      syncDeliveryDocsToLinkedOrders,
      resolveActiveDeliveryDocSettings,
      buildOrderDeliveryDocuments,
    } = require("../../../admin-panel/services/delivery.documents.helper");

    const order = await EpcOrder.findOne({ _id: id, epc_id });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found." });
    }

    const {
      document_code = "DEL_DOC_POD",
      document_title,
      party_type,
      receiver_name,
      receiver_phone,
      notes,
      metadata_json,
    } = req.body;

    let parsedMeta = {};
    if (metadata_json) {
      try {
        parsedMeta = typeof metadata_json === "string" ? JSON.parse(metadata_json) : metadata_json;
      } catch {
        parsedMeta = {};
      }
    }

    const uploadedFileUrl = (req.files && req.files[0]?.path) || req.body.file_url || "";
    if (document_code === "DEL_DOC_POD" && !uploadedFileUrl) {
      return res.status(400).json({ success: false, message: "Please upload a signed POD slip or site delivery photo." });
    }

    const now = new Date();
    const buyerName = req.user?.name || order.delivery_address?.contact_name || "EPC Buyer";

    const docEntry = {
      document_code,
      document_title:
        document_title ||
        (document_code === "DEL_DOC_INSPECTION_HANDOVER"
          ? "Material Inspection & Handover Checklist"
          : "Proof of Delivery (POD) & Receiving Acknowledgment"),
      party_type: party_type || (document_code === "DEL_DOC_INSPECTION_HANDOVER" ? "joint" : "buyer"),
      status: document_code === "DEL_DOC_POD" ? "uploaded" : "verified",
      file_url: uploadedFileUrl,
      notes: notes || "",
      metadata: {
        ...parsedMeta,
        ...(receiver_name ? { receiver_name } : {}),
        ...(receiver_phone ? { receiver_phone } : {}),
      },
      uploaded_by_name: buyerName,
      uploaded_by_role: "buyer",
      uploaded_at: now,
      verified_at: document_code === "DEL_DOC_INSPECTION_HANDOVER" ? now : null,
    };

    order.delivery_documents = upsertOrderDocumentRecord(order.delivery_documents, docEntry);

    let verificationPatch = null;
    if (document_code === "DEL_DOC_POD" && uploadedFileUrl) {
      verificationPatch = {
        verification_mode: order.delivery_verification?.otp_verified ? "otp" : "manual_photo",
        signed_pod_photo_url: uploadedFileUrl,
        receiver_name: receiver_name || order.delivery_address?.contact_name || buyerName,
        receiver_phone: receiver_phone || order.delivery_address?.contact_phone || "",
        confirmed_at: order.delivery_verification?.confirmed_at || now,
      };
      order.delivery_verification = {
        ...(order.delivery_verification || {}),
        ...verificationPatch,
      };
    }

    await order.save();

    await syncDeliveryDocsToLinkedOrders({
      orderId: order._id,
      orderNumber: order.order_number,
      docEntry,
      verificationPatch,
    });

    const settings = await resolveActiveDeliveryDocSettings(order.warehouse_id);
    const documents = buildOrderDeliveryDocuments({ order: order.toObject(), stop: null, settings });

    return res.status(200).json({
      success: true,
      message: `${docEntry.document_title} uploaded successfully!`,
      data: { document: docEntry, documents },
    });
  } catch (error) {
    console.error("upload_epc_order_delivery_document error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const update_order_address = async (req, res) => {
  try {
    const customer_id = req.user.account_id;
    const { id } = req.params;
    const { delivery_address } = req.body;

    if (!delivery_address) {
      return res.status(400).json({ success: false, message: "Delivery address is required." });
    }

    const order = await PurchaseOrder.findOne({ _id: id, customer_id });
    if (!order) {
      const epcOrd = await EpcOrder.findOne({ _id: id, epc_id: customer_id });
      if (epcOrd) {
        return res.status(400).json({
          success: false,
          code: 'AMENDMENT_REQUIRED',
          message: 'Direct address changes are locked after order placement. Please submit a formal Address Change Request for Admin approval.',
        });
      }
      return res.status(404).json({ success: false, message: "Order not found." });
    }
    if (['confirmed', 'processing', 'dispatched', 'delivered'].includes(String(order.order_status || order.status || '').toLowerCase())) {
      return res.status(400).json({
        success: false,
        code: 'AMENDMENT_REQUIRED',
        message: 'Confirmed orders cannot overwrite delivery address directly. Please submit a formal Address Change Request.',
      });
    }

    // Validate that the delivery address's district matches the order's ordering district boundary!
    if (!order.district_id) {
      const warehouse = await CompanyWarehouse.findById(order.warehouse_id).lean();
      if (warehouse && warehouse.level_2) {
        order.district_id = warehouse.level_2;
      }
    }

    if (order.district_id && delivery_address.district_id) {
      if (order.district_id.toString() !== delivery_address.district_id.toString()) {
        return res.status(400).json({
          success: false,
          message: "Delivery address must be within the district boundary from which the kit was ordered."
        });
      }
    }

    order.delivery_address = delivery_address;
    await order.save();

    return res.status(200).json({
      success: true,
      message: "Delivery address updated successfully",
      data: order
    });

  } catch (error) {
    console.error('update_order_address error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const CustomBosCatalog = require("../../models/india_solarshop_db/custom_bos_catalog.schema");
const BosKit = require("../../models/india_solarshop_db/bos_kits.schema");

// ─── BOS Kits (Pre-Configured) Handlers ────────────────────────────────────────

const get_bos_kits = async (req, res) => {
  try {
    const { category, search } = req.query;
    let query = { deleted_at: null, is_active: { $ne: false } };

    if (category && category !== "all") {
      query.category = { $regex: new RegExp(category, "i") };
    }

    if (search && search.trim()) {
      query.$or = [
        { name: { $regex: search.trim(), $options: "i" } },
        { category: { $regex: search.trim(), $options: "i" } },
        { subCategory: { $regex: search.trim(), $options: "i" } },
        { systemType: { $regex: search.trim(), $options: "i" } }
      ];
    }

    const kits = await BosKit.find(query).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, data: kits });
  } catch (error) {
    console.error("get_bos_kits error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const save_bos_kits = async (req, res) => {
  try {
    const kits = Array.isArray(req.body) ? req.body : req.body.kits;
    if (Array.isArray(kits)) {
      await BosKit.deleteMany({});
      const formatted = kits.map(k => {
        const clean = { ...k };
        if (clean.id && !clean._id && mongoose.Types.ObjectId.isValid(clean.id)) {
          clean._id = clean.id;
        }
        delete clean.id;
        return clean;
      });
      const inserted = await BosKit.insertMany(formatted);
      return res.status(200).json({ success: true, message: "BOS Kits synchronized successfully", data: inserted });
    }
    return res.status(400).json({ success: false, message: "Kits array is required" });
  } catch (error) {
    console.error("save_bos_kits error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const create_or_update_bos_kit = async (req, res) => {
  try {
    const kitData = req.body;
    if (!kitData.name || !kitData.ourPrice) {
      return res.status(400).json({ success: false, message: "Kit name and ourPrice are required." });
    }

    const targetId = kitData.id || kitData._id;
    let saved;
    if (targetId && mongoose.Types.ObjectId.isValid(targetId)) {
      saved = await BosKit.findByIdAndUpdate(
        targetId,
        { $set: kitData },
        { new: true, upsert: true }
      );
    } else {
      saved = await BosKit.create(kitData);
    }

    return res.status(200).json({ success: true, message: "BOS Kit saved successfully", data: saved });
  } catch (error) {
    console.error("create_or_update_bos_kit error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const delete_bos_kit = async (req, res) => {
  try {
    const id = req.params.id || req.body.id;
    if (!id) {
      return res.status(400).json({ success: false, message: "Kit ID is required" });
    }

    if (mongoose.Types.ObjectId.isValid(id)) {
      await BosKit.findByIdAndUpdate(id, { $set: { deleted_at: new Date() } });
    } else {
      await BosKit.deleteOne({ $or: [{ _id: id }, { name: req.body.name }] });
    }

    return res.status(200).json({ success: true, message: "BOS Kit deleted successfully" });
  } catch (error) {
    console.error("delete_bos_kit error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const toggle_bos_kit_stock = async (req, res) => {
  try {
    const id = req.params.id || req.body.id;
    if (!id) {
      return res.status(400).json({ success: false, message: "Kit ID is required" });
    }

    let kit = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      kit = await BosKit.findById(id);
    }
    if (!kit) {
      kit = await BosKit.findOne({ name: req.body.name });
    }

    if (!kit) {
      return res.status(404).json({ success: false, message: "Kit not found" });
    }

    kit.inStock = !kit.inStock;
    await kit.save();

    return res.status(200).json({ success: true, message: `Stock status toggled to ${kit.inStock ? "In Stock" : "Out of Stock"}`, inStock: kit.inStock });
  } catch (error) {
    console.error("toggle_bos_kit_stock error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─── Custom BOS Catalog Handlers ──────────────────────────────────────────────

const get_bos_custom_catalog = async (req, res) => {
  try {
    const catalog = await CustomBosCatalog.find({}).lean();
    return res.status(200).json({ success: true, data: catalog });
  } catch (error) {
    console.error("get_bos_custom_catalog error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const save_bos_custom_catalog = async (req, res) => {
  try {
    const { catalog } = req.body;
    if (Array.isArray(catalog)) {
      await CustomBosCatalog.deleteMany({});
      const inserted = await CustomBosCatalog.insertMany(catalog);
      return res.status(200).json({ success: true, data: inserted });
    }
    return res.status(400).json({ success: false, message: "Catalog array required" });
  } catch (error) {
    console.error("save_bos_custom_catalog error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─── Store Locator Handlers ───────────────────────────────────────────────────

const CURATED_PAN_INDIA_STORES = [
  {
    id: "STORE-GJ-001",
    warehouse_code: "WH-IND-GJ-001",
    name: "Surya Solar Store — Ahmedabad",
    store_type: "EXPERIENCE_CENTER",
    address: "Plot No. 45, GIDC Industrial Estate, Sanand",
    city: "Ahmedabad",
    district: "Ahmedabad",
    state: "Gujarat",
    pincode: "382110",
    lat: 23.0225,
    lng: 72.5714,
    phone: "+91 79 4000 1201",
    email: "ahmedabad@solarkits.in",
    is_authorized: true,
    rating: 4.9,
    reviews_count: 142,
    images: [
      "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80",
      "https://images.unsplash.com/photo-1553413077-190dd305871c?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-MH-001",
    warehouse_code: "WH-IND-MH-001",
    name: "Mahalaxmi Solar Solutions — Mumbai",
    store_type: "REGIONAL_WAREHOUSE",
    address: "Logistics Park, Unit 12B, Bhiwandi Industrial Area",
    city: "Mumbai",
    district: "Thane / Mumbai",
    state: "Maharashtra",
    pincode: "421302",
    lat: 19.2812,
    lng: 73.0483,
    phone: "+91 22 6100 8900",
    email: "mumbai@solarkits.in",
    is_authorized: true,
    rating: 4.8,
    reviews_count: 218,
    images: [
      "https://images.unsplash.com/photo-1578575437130-527eed3abbec?w=800&auto=format&fit=crop&q=80",
      "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-DL-001",
    warehouse_code: "WH-IND-DL-001",
    name: "SunTech Solar Point — South Delhi",
    store_type: "SOLAR_LOUNGE",
    address: "B-214, Okhla Industrial Area Phase 3",
    city: "New Delhi",
    district: "South Delhi",
    state: "Delhi",
    pincode: "110020",
    lat: 28.5355,
    lng: 77.2610,
    phone: "+91 11 4500 7820",
    email: "delhi@solarkits.in",
    is_authorized: true,
    rating: 4.9,
    reviews_count: 185,
    images: [
      "https://images.unsplash.com/photo-1616401784845-180882ba9ba8?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-KA-001",
    warehouse_code: "WH-IND-KA-001",
    name: "GreenEnergy Solar Mart — Bengaluru",
    store_type: "EXPERIENCE_CENTER",
    address: "No. 88, Peenya Industrial Area 2nd Stage",
    city: "Bengaluru",
    district: "Bengaluru Urban",
    state: "Karnataka",
    pincode: "560058",
    lat: 13.0285,
    lng: 77.5195,
    phone: "+91 80 4900 3344",
    email: "bengaluru@solarkits.in",
    is_authorized: true,
    rating: 4.9,
    reviews_count: 164,
    images: [
      "https://images.unsplash.com/photo-1587293852726-70cdb56c2866?w=800&auto=format&fit=crop&q=80",
      "https://images.unsplash.com/photo-1553413077-190dd305871c?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-RJ-001",
    warehouse_code: "WH-IND-RJ-001",
    name: "Vardhman Solar Store — Jaipur",
    store_type: "EPC_HUB",
    address: "Plot 14, RIICO Industrial Area, Sitapura",
    city: "Jaipur",
    district: "Jaipur",
    state: "Rajasthan",
    pincode: "302022",
    lat: 26.7824,
    lng: 75.8273,
    phone: "+91 141 277 8899",
    email: "jaipur@solarkits.in",
    is_authorized: true,
    rating: 4.8,
    reviews_count: 112,
    images: [
      "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80",
      "https://images.unsplash.com/photo-1592833159155-c62df1b65634?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-MH-002",
    warehouse_code: "STORE-PUN-001",
    name: "Apex Solar Enterprises — Pune",
    store_type: "SOLAR_LOUNGE",
    address: "Showroom 4, Nyati Tech Park, Wadgaon Sheri, Nagar Road",
    city: "Pune",
    district: "Pune",
    state: "Maharashtra",
    pincode: "411014",
    lat: 18.5529,
    lng: 73.9248,
    phone: "+91 20 6700 4455",
    email: "pune@solarkits.in",
    is_authorized: true,
    rating: 4.9,
    reviews_count: 98,
    images: [
      "https://images.unsplash.com/photo-1545208942-e1c9c916524b?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-TG-001",
    warehouse_code: "STORE-HYD-001",
    name: "Deccan Solar Hub — Hyderabad",
    store_type: "EXPERIENCE_CENTER",
    address: "Survey No. 64, Financial District, Gachibowli",
    city: "Hyderabad",
    district: "Hyderabad / Rangareddy",
    state: "Telangana",
    pincode: "500032",
    lat: 17.4156,
    lng: 78.3498,
    phone: "+91 40 4800 2211",
    email: "hyderabad@solarkits.in",
    is_authorized: true,
    rating: 4.8,
    reviews_count: 125,
    images: [
      "https://images.unsplash.com/photo-1559302504-64aae6ca6b6d?w=800&auto=format&fit=crop&q=80"
    ]
  },
  {
    id: "STORE-TN-001",
    warehouse_code: "STORE-CHE-001",
    name: "Kaveri Solar Power — Chennai",
    store_type: "EXPERIENCE_CENTER",
    address: "Block 7, SIDCO Industrial Estate, Guindy",
    city: "Chennai",
    district: "Chennai",
    state: "Tamil Nadu",
    pincode: "600032",
    lat: 13.0067,
    lng: 80.2024,
    phone: "+91 44 4300 5566",
    email: "chennai@solarkits.in",
    is_authorized: true,
    rating: 4.7,
    reviews_count: 104,
    images: [
      "https://images.unsplash.com/photo-1508873696983-2df5293cb32b?w=800&auto=format&fit=crop&q=80"
    ]
  }
];

// Helper: Haversine formula for distance calculation in kilometers
function calculate_distance_km(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return null;
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

const get_nearby_stores = async (req, res) => {
  try {
    const { search, state, city, pincode, store_type, lat, lng, limit = 20 } = req.query;

    const userLat = lat ? parseFloat(lat) : null;
    const userLng = lng ? parseFloat(lng) : null;

    let stores = [...CURATED_PAN_INDIA_STORES];

    // Filter by search query
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      stores = stores.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.state.toLowerCase().includes(q) ||
          s.pincode.includes(q) ||
          s.address.toLowerCase().includes(q)
      );
    }

    // Filter by state
    if (state && state.trim()) {
      const st = state.trim().toLowerCase();
      stores = stores.filter((s) => s.state.toLowerCase().includes(st));
    }

    // Filter by city
    if (city && city.trim()) {
      const ct = city.trim().toLowerCase();
      stores = stores.filter((s) => s.city.toLowerCase().includes(ct));
    }

    // Filter by pincode
    if (pincode && pincode.trim()) {
      const pin = pincode.trim();
      stores = stores.filter((s) => s.pincode.startsWith(pin.slice(0, 3)));
    }

    // Filter by store type
    if (store_type && store_type.trim() && store_type !== "ALL") {
      stores = stores.filter((s) => s.store_type === store_type);
    }

    // Calculate real distance if coordinates provided
    if (userLat && userLng) {
      stores = stores.map((s) => ({
        ...s,
        distance_km: calculate_distance_km(userLat, userLng, s.lat, s.lng),
      }));
      // Sort by proximity
      stores.sort((a, b) => (a.distance_km || 99999) - (b.distance_km || 99999));
    }

    return res.status(200).json({
      status: "success",
      success: true,
      data: stores.slice(0, Number(limit)),
      total: stores.length,
    });
  } catch (error) {
    console.error("get_nearby_stores error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const get_epc_assigned_warehouses = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epcId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const { state_id, district_id } = req.query;
    const epc = await EpcAccount.findOne({ _id: epcId, deleted_at: null })
      .select('onboarded_states offices state_id state_name district_id')
      .lean();

    const stateIds = new Set();
    const stateNames = new Set();
    const districtIds = new Set();
    const clusterIds = new Set();

    if (state_id && mongoose.Types.ObjectId.isValid(String(state_id))) stateIds.add(String(state_id));
    if (district_id && mongoose.Types.ObjectId.isValid(String(district_id))) districtIds.add(String(district_id));

    (epc?.onboarded_states || []).forEach((st) => {
      if (st?.state_id) stateIds.add(String(st.state_id));
      if (st?.state_name) stateNames.add(String(st.state_name).trim().toLowerCase());
    });
    if (epc?.state_id) stateIds.add(String(epc.state_id));
    if (epc?.state_name) stateNames.add(String(epc.state_name).trim().toLowerCase());

    (epc?.offices || []).forEach((off) => {
      if (off?.state_id) stateIds.add(String(off.state_id));
      if (off?.district_id) districtIds.add(String(off.district_id));
      if (off?.cluster_id) clusterIds.add(String(off.cluster_id));
    });
    if (epc?.district_id) districtIds.add(String(epc.district_id));

    // Resolve matching active FranchiseeClusters for EPC's states/districts
    const fcOr = [];
    if (clusterIds.size > 0) fcOr.push({ _id: { $in: Array.from(clusterIds) } });
    if (districtIds.size > 0) fcOr.push({ district_ids: { $in: Array.from(districtIds) } });
    if (stateIds.size > 0) fcOr.push({ state_id: { $in: Array.from(stateIds) } });

    const matchedClusters = fcOr.length > 0
      ? await FranchiseeCluster.find({ deleted_at: null, is_active: true, $or: fcOr })
          .select('_id cluster_name warehouse_id')
          .lean()
          .catch(() => [])
      : [];

    const clusterNames = new Set(matchedClusters.map((c) => String(c.cluster_name || '').trim()).filter(Boolean));
    const directWhIds = new Set(matchedClusters.map((c) => c.warehouse_id).filter(Boolean).map(String));

    // Strict cluster-first matching: assign ONLY warehouses linked to the EPC's cluster(s)
    let warehouses = [];
    if (directWhIds.size > 0) {
      warehouses = await CompanyWarehouse.find({
        deleted_at: null,
        is_active: true,
        _id: { $in: Array.from(directWhIds) }
      })
        .select('_id warehouse_code address pincode warehouse_type level_1 level_2 is_active')
        .lean()
        .catch(() => []);
    }

    // Fallback to state/district active warehouse (level_1 = State ID, level_2 = District ID)
    if (warehouses.length === 0 && (districtIds.size > 0 || stateIds.size > 0)) {
      const geoOr = [];
      if (districtIds.size > 0) geoOr.push({ level_2: { $in: Array.from(districtIds) } });
      if (stateIds.size > 0) geoOr.push({ level_1: { $in: Array.from(stateIds) } });
      warehouses = await CompanyWarehouse.find({
        deleted_at: null,
        is_active: true,
        $or: geoOr
      })
        .select('_id warehouse_code address pincode warehouse_type level_1 level_2 is_active')
        .lean()
        .catch(() => []);
    }

    // Populate state names from GeoLevel1 & Warehouse Managers from WarehouseUser
    const whIds = warehouses.map((w) => w._id);
    const whStateIds = [...new Set(warehouses.map((w) => w.level_1).filter(Boolean).map(String))];
    const { WarehouseUser } = require('../../../admin-panel/models/company_warehouse_db');
    const [stateDocs, managerDocs] = await Promise.all([
      whStateIds.length > 0
        ? GeoLevel1.find({ _id: { $in: whStateIds } }).select('_id name').lean().catch(() => [])
        : Promise.resolve([]),
      whIds.length > 0
        ? WarehouseUser.find({ warehouse_id: { $in: whIds }, is_active: true })
            .select('warehouse_id name phone phone_code email')
            .lean()
            .catch(() => [])
        : Promise.resolve([])
    ]);
    const stateNameMap = new Map(stateDocs.map((s) => [String(s._id), s.name]));
    const managerMap = new Map();
    managerDocs.forEach((m) => {
      const k = String(m.warehouse_id);
      if (!managerMap.has(k)) managerMap.set(k, m);
    });

    const availableList = warehouses.map((w) => {
      const mgr = managerMap.get(String(w._id));
      return {
        _id: w._id,
        id: w._id,
        warehouse_id: w._id,
        warehouse_name: w.warehouse_code || 'Warehouse',
        warehouse_code: w.warehouse_code || '',
        warehouse_type: w.warehouse_type || '',
        pincode: w.pincode || '',
        state_name: stateNameMap.get(String(w.level_1)) || '',
        address: w.address || '',
        clusters: matchedClusters.filter((c) => String(c.warehouse_id) === String(w._id)).map((c) => c.cluster_name),
        manager_name: mgr?.name || '',
        manager_phone: mgr ? `${mgr.phone_code || ''} ${mgr.phone || ''}`.trim() : '',
        manager_email: mgr?.email || ''
      };
    });

    const epcWithSelected = await EpcAccount.findOne({ _id: epcId, deleted_at: null })
      .select('selected_warehouses')
      .lean();
    const selectedList = Array.isArray(epcWithSelected?.selected_warehouses)
      ? epcWithSelected.selected_warehouses
      : [];

    return res.status(200).json({
      success: true,
      count: selectedList.length > 0 ? selectedList.length : availableList.length,
      available: availableList,
      selected: selectedList,
      data: selectedList.length > 0 ? selectedList : availableList
    });
  } catch (error) {
    console.error('get_epc_assigned_warehouses error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const add_epc_selected_warehouse = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id;
    const { warehouse_id } = req.body;
    if (!epcId) return res.status(401).json({ success: false, message: 'Authentication required.' });
    if (!warehouse_id || !mongoose.Types.ObjectId.isValid(String(warehouse_id))) {
      return res.status(400).json({ success: false, message: 'Valid warehouse_id is required.' });
    }

    const wh = await CompanyWarehouse.findOne({ _id: warehouse_id, deleted_at: null, is_active: true }).lean();
    if (!wh) {
      return res.status(404).json({ success: false, message: 'Active warehouse not found.' });
    }

    const { WarehouseUser } = require('../../../admin-panel/models/company_warehouse_db');
    const [stateDoc, mgr] = await Promise.all([
      wh.level_1 ? GeoLevel1.findById(wh.level_1).select('name').lean().catch(() => null) : Promise.resolve(null),
      WarehouseUser.findOne({ warehouse_id: wh._id, is_active: true }).select('name phone phone_code email').lean().catch(() => null)
    ]);

    const entry = {
      warehouse_id: wh._id,
      warehouse_code: wh.warehouse_code || '',
      warehouse_name: wh.warehouse_code || 'Warehouse',
      warehouse_type: wh.warehouse_type || '',
      state_name: stateDoc?.name || '',
      address: wh.address || '',
      pincode: wh.pincode || '',
      manager_name: mgr?.name || '',
      manager_phone: mgr ? `${mgr.phone_code || ''} ${mgr.phone || ''}`.trim() : '',
      manager_email: mgr?.email || '',
      added_at: new Date()
    };

    const account = await EpcAccount.findOne({ _id: epcId, deleted_at: null });
    if (!account) return res.status(404).json({ success: false, message: 'EPC account not found.' });

    const exists = (account.selected_warehouses || []).some((w) => String(w.warehouse_id) === String(wh._id));
    if (!exists) {
      account.selected_warehouses = account.selected_warehouses || [];
      account.selected_warehouses.push(entry);
      await account.save();
      syncVersion.bump('epcs');
    }

    return res.status(200).json({ success: true, data: account.selected_warehouses });
  } catch (error) {
    console.error('add_epc_selected_warehouse error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const remove_epc_selected_warehouse = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id;
    const { warehouseId } = req.params;
    if (!epcId) return res.status(401).json({ success: false, message: 'Authentication required.' });

    const account = await EpcAccount.findOne({ _id: epcId, deleted_at: null });
    if (!account) return res.status(404).json({ success: false, message: 'EPC account not found.' });

    account.selected_warehouses = (account.selected_warehouses || []).filter(
      (w) => String(w.warehouse_id) !== String(warehouseId) && String(w._id) !== String(warehouseId)
    );
    await account.save();
    syncVersion.bump('epcs');

    return res.status(200).json({ success: true, data: account.selected_warehouses });
  } catch (error) {
    console.error('remove_epc_selected_warehouse error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_shop_hierarchy = async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300');
    const hierarchy = await getCachedShopStatic('shop_hierarchy_tree', async () => {
      const {
        IndustryType,
        ProjectCategory,
        ProjectSubcategory,
        ProjectType,
        ProjectSubcategoryType,
        ProjectRange,
      } = require("../../../admin-panel/models/core_db");

      const [industryTypes, categories, subcategories, types, maps, ranges] = await Promise.all([
        IndustryType.find({ deleted_at: null, is_active: true }).sort({ sort_order: 1, name: 1 }).lean(),
        ProjectCategory.find({ deleted_at: null, is_active: true }).sort({ sort_order: 1, _id: 1 }).lean(),
        ProjectSubcategory.find({ deleted_at: null, is_active: true }).lean(),
        ProjectType.find({ deleted_at: null, is_active: true }).lean(),
        ProjectSubcategoryType.find({ deleted_at: null }).lean(),
        ProjectRange.find({ deleted_at: null }).populate('unit_id').lean()
      ]);

      const buildCategoryTree = (cat) => {
        const catSubs = subcategories.filter((sc) => String(sc.category || '') === String(cat._id));
        return {
          id: cat._id,
          name: cat.name || "Unnamed Category",
          industry_type_id: cat.industry_type_id || null,
          subcategories: catSubs.map((sc) => {
            const subMaps = maps.filter((m) => String(m.subcategory || '') === String(sc._id));
            return {
              id: sc._id,
              name: sc.name || "Unnamed Subcategory",
              category_id: sc.category,
              image: sc.image || null,
              color: sc.color || null,
              mappedTypes: subMaps.map((m) => {
                const type = types.find((t) => String(t._id) === String(m.type));
                const typeRanges = ranges.filter((r) => String(r.subcategory_type || '') === String(m._id));
                return {
                  id: m._id,
                  subcategory_type_id: m._id,
                  type_id: type?._id,
                  name: type ? type.name : "Unknown Type",
                  ranges: typeRanges.map((r) => ({
                    id: r._id,
                    min_value: r.min_value ?? 0,
                    max_value: r.max_value ?? 0,
                    unit_symbol: r.unit_id?.symbol || "kW",
                    range_label: `${r.min_value} - ${r.max_value} ${r.unit_id?.symbol || 'kW'}`,
                  })),
                };
              }),
            };
          }),
        };
      };

      return industryTypes.map((ind) => {
        const indCats = categories.filter((cat) => String(cat.industry_type_id || '') === String(ind._id));
        return {
          id: ind._id,
          name: ind.name,
          slug: ind.slug,
          description: ind.description,
          categories: indCats.map(buildCategoryTree),
        };
      });
    }, 300000);

    return res.status(200).json({
      status: "success",
      success: true,
      data: hierarchy,
    });
  } catch (error) {
    console.error("get_shop_hierarchy error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const get_epc_po_allocations = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", message: "Unauthorized" });
    }

    const { FpoOrder, EpcPoQuoteRequest } = require("../../../admin-panel/models/india_solarshop_db");
    const accountObjId = mongoose.Types.ObjectId.isValid(accountId) ? new mongoose.Types.ObjectId(accountId) : null;
    const epcMatches = accountObjId ? [accountId, accountObjId] : [accountId];
    const onlyPooled = String(req.query?.only_pooled || "").toLowerCase() === "true";

    // Tab "Franchise Partner Pooled Allocations" passes only_pooled=true so Direct EPC / Quote POs don't duplicate
    const orderFilter = onlyPooled
      ? {
          franchisee_id: { $ne: null },
          "items.epc_allocations.epc_buyer_id": { $in: epcMatches },
          parent_po_id: null,
          deleted_at: null,
        }
      : {
          $or: [
            { epc_id: { $in: epcMatches } },
            { "items.epc_allocations.epc_buyer_id": { $in: epcMatches } },
          ],
          parent_po_id: null,
          deleted_at: null,
        };

    // Find top-level FPO orders where this account is allocated or assigned
    const orders = await FpoOrder.find(orderFilter).populate('franchisee_id', 'business_name mobile email contact_person').sort({ created_at: -1 }).lean();

    let childOrders = [];
    if (orders.length > 0) {
      const parentIds = orders.map((o) => o._id);
      const [foundChildOrders, convertedQuotes] = await Promise.all([
        FpoOrder.find({
          $or: [
            { parent_po_id: { $in: parentIds } },
            { epc_id: { $in: epcMatches }, parent_po_id: { $ne: null } },
          ],
          deleted_at: null,
        }).sort({ created_at: -1 }).lean(),
        EpcPoQuoteRequest
          ? EpcPoQuoteRequest.find({
              converted_fpo_order_id: { $in: parentIds },
              deleted_at: null,
            })
              .select("converted_fpo_order_id request_id linked_trial_order_number wants_trial_kit")
              .lean()
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      childOrders = foundChildOrders;

      const quoteByFpoId = new Map();
      convertedQuotes.forEach((q) => {
        if (q.converted_fpo_order_id) {
          quoteByFpoId.set(String(q.converted_fpo_order_id), q);
        }
      });

      const childMap = new Map();
      childOrders.forEach((co) => {
        const pId = co.parent_po_id?.toString();
        if (!childMap.has(pId)) childMap.set(pId, []);
        childMap.get(pId).push(co);
      });

      orders.forEach((o) => {
        o.linked_repeat_orders = childMap.get(o._id.toString()) || [];
        const qMeta = quoteByFpoId.get(String(o._id));
        if (qMeta) {
          o.linked_quote_request_id = qMeta.request_id || null;
          o.linked_trial_order_number = qMeta.linked_trial_order_number || null;
          o.wants_trial_kit = Boolean(qMeta.wants_trial_kit);
        }
      });
    }

    // Collect deduplicated kit IDs to enrich BOTH parent orders and child repeat orders
    const kitIdSet = new Set();
    orders.forEach(o => {
      (o.items || []).forEach(item => {
        if (item.kit_id && mongoose.Types.ObjectId.isValid(item.kit_id)) kitIdSet.add(String(item.kit_id));
      });
    });
    childOrders.forEach(co => {
      (co.items || []).forEach(item => {
        if (item.kit_id && mongoose.Types.ObjectId.isValid(item.kit_id)) kitIdSet.add(String(item.kit_id));
      });
    });

    if (kitIdSet.size > 0) {
      const kitIds = Array.from(kitIdSet).map(id => new mongoose.Types.ObjectId(id));
      const kits = await ComboKit.find({ _id: { $in: kitIds } })
        .select('kit_image images capacity capacity_kw description brand_name inverter_mode loose_order_quantities')
        .lean();
      const kitMap = new Map();
      kits.forEach(k => kitMap.set(k._id.toString(), k));

      const enrichItems = (items) => {
        (items || []).forEach(item => {
          if (item.kit_id && kitMap.has(item.kit_id.toString())) {
            const k = kitMap.get(item.kit_id.toString());
            item.kit_image = k.kit_image || (k.images && k.images[0]) || null;
            item.image = item.kit_image;
            item.capacity = k.capacity || k.capacity_kw || null;
            item.description = k.description || null;
            item.brand_name = k.brand_name || null;
            item.inverter_mode = k.inverter_mode || null;
            const validLooseQtys = Array.isArray(k.loose_order_quantities) && k.loose_order_quantities.length > 0
              ? k.loose_order_quantities.map(Number).filter(n => !isNaN(n) && n > 0).sort((a, b) => a - b)
              : [5, 10, 15, 20, 25, 30, 50];
            item.loose_order_quantities = validLooseQtys;
          }
        });
      };

      orders.forEach(o => {
        enrichItems(o.items);
        if (o.items?.[0]?.loose_order_quantities) {
          o.loose_order_quantities = o.items[0].loose_order_quantities;
        }
      });

      childOrders.forEach(co => {
        enrichItems(co.items);
      });
    }

    return res.json({
      status: "success",
      success: true,
      data: orders
    });
  } catch (error) {
    console.error("get_epc_po_allocations error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const submit_epc_po_receipt = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", message: "Unauthorized" });
    }

    const { poId } = req.params;

    // Verify that the EPC has digitally signed and verified the contract
    const { FpoOrder: CheckOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const existingPo = await CheckOrder.findOne({ _id: poId, deleted_at: null }).lean();
    if (existingPo) {
      let userAlloc = null;
      (existingPo.items || []).forEach(it => {
        (it.epc_allocations || []).forEach(al => {
          if (String(al.epc_buyer_id) === String(accountId) || (it.epc_allocations.length === 1)) {
            userAlloc = al;
          }
        });
      });
      if (userAlloc && userAlloc.contract && userAlloc.contract.status && userAlloc.contract.status !== 'SIGNED') {
        return res.status(400).json({
          status: "error",
          success: false,
          message: "PO Order Contract must be reviewed and signed via registered Mobile OTP verification before submitting the token payment."
        });
      }
    }

    const { FpoOrder } = require("../../../admin-panel/models/india_solarshop_db");

    let receiptUrl = null;
    if (req.files && req.files.length > 0) {
      receiptUrl = req.files[0].path.replace(/\\/g, '/');
      if (receiptUrl.startsWith('public/')) {
        receiptUrl = '/' + receiptUrl.substring(7);
      }
    }

    if (!receiptUrl) {
      return res.status(400).json({ status: "error", message: "Payment receipt file is required." });
    }

    const order = await FpoOrder.findOne({ _id: poId });
    if (!order) {
      return res.status(404).json({ status: "error", message: "PO Order not found." });
    }

    let updated = false;
    order.items.forEach(item => {
      (item.epc_allocations || []).forEach(alloc => {
        if (alloc.epc_buyer_id && alloc.epc_buyer_id.toString() === accountId.toString()) {
          alloc.payment_status = 'RECEIPT_SUBMITTED';
          alloc.payment_receipt_url = receiptUrl;
          updated = true;
        }
      });
    });

    if (!updated && (String(order.epc_id) === String(accountId) || order.parent_po_id)) {
      if (!order.offline_payment) order.offline_payment = {};
      order.offline_payment.receipt_url = receiptUrl;
      order.offline_payment.verification_status = 'pending';
      if (order.status === 'DRAFT' || order.status === 'PAYMENT_PENDING') {
        order.status = 'SUBMITTED';
      }
      updated = true;
    }

    if (!updated) {
      return res.status(404).json({ status: "error", message: "Allocation for this EPC not found in the PO." });
    }

    await order.save();
    syncVersion.bump(['orders', 'notifications']);

    return res.json({
      status: "success",
      success: true,
      message: "Payment receipt submitted successfully."
    });
  } catch (error) {
    console.error("submit_epc_po_receipt error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

// ── VERIFY EPC PAYMENT RECEIPT (Forbidden for Franchisees) ────────────────────
// Franchisees cannot verify or reject payment receipts. Verification is strictly
// restricted to Admin Panel (/admin-panel/solar-shop/po-orders) and
// Accounts Panel (/account-panel/solar-shop/franchisee-po-orders).
const verify_epc_po_payment = async (req, res) => {
  return res.status(403).json({
    status: 'error',
    success: false,
    message: 'Franchisees are not authorized to verify or reject payment receipts. Verification must be performed via Admin Panel or Accounts Panel only.'
  });
};


// ── EPC PO ALLOCATION CONTRACT & MOBILE OTP VERIFICATION ────────────────────

// Global OTP store for contract signing fallback
global._epc_contract_otps = global._epc_contract_otps || new Map();

// Helper to resolve contract clauses & placeholders
const buildRenderedContract = ({ order, allocation, epcAccount, planPoSetting }) => {
  const contractConfig = planPoSetting?.po_contract || {};
  const isRequired = contractConfig.is_contract_required !== false;
  const contractTitle = contractConfig.contract_title || "SolarKits EPC Purchase Order & Supply Commitment Agreement";
  const contractVersion = contractConfig.contract_version || "1.0";
  const validityDays = contractConfig.validity_days || planPoSetting?.po_validity_days || 30;
  const intro = contractConfig.terms_introduction || "This Purchase Order Contract is entered into between the Authorized SolarKits Franchise Partner and the Assigned Solar EPC Contractor for supply commitment and token deposit under the terms set forth below.";

  const rawClauses = Array.isArray(contractConfig.clauses) && contractConfig.clauses.length > 0
    ? contractConfig.clauses
    : [
      {
        title: "1. Scope of Supply & Quantity Commitment",
        body: "The Solar EPC Contractor agrees to procure, lift, and take delivery of the committed quantity of {{quantity}} SolarKits combo kit(s) under Purchase Order {{po_number}}. The Franchise Partner agrees to supply and allocate the agreed specifications strictly in accordance with SolarKits standards.",
        is_mandatory: true
      },
      {
        title: "2. Token Commitment Deposit",
        body: "The EPC Contractor agrees to pay a mandatory token commitment deposit of ₹{{token_amount}} to secure and lock the inventory. This deposit shall be verified and credited against final purchase invoices or pro-rata dispatches as per plan policy.",
        is_mandatory: true
      },
      {
        title: "3. Order Lock-in & Validity Period",
        body: "This Purchase Order commitment and inventory reservation shall remain firm and valid for a period of {{validity_days}} calendar days from the date of contract execution. Committed kit prices are protected during this validity window.",
        is_mandatory: true
      },
      {
        title: "4. Penalty for Unpurchased Kits & Forfeiture",
        body: "In the event that the EPC Contractor fails to lift the committed kits within {{validity_days}} days, the Franchise Partner and SolarKits reserve the right to apply unpurchased kit penalties or adjust the token deposit as per plan rules.",
        is_mandatory: true
      },
      {
        title: "5. Dispatch, Logistics & Material Handling",
        body: "Upon payment clearance of the balance amount, materials will be dispatched to the designated delivery destination. Transit insurance and dispatch handover will follow SolarKits operational standard operating procedures.",
        is_mandatory: true
      },
      {
        title: "6. Electronic Signature & Mobile OTP Verification",
        body: "This Contract is executed digitally. Mobile OTP verification to the EPC's registered mobile number constitutes an authenticated, legally binding digital signature under the Information Technology Act.",
        is_mandatory: true
      }
    ];

  const qty = allocation?.allocated_quantity || order?.total_booked_quantity || 1;
  const tokenPaise = allocation?.token_amount_paise || order?.token_amount_paise || 5000000;
  const tokenInr = Math.round(tokenPaise / 100);
  const epcCompanyName = allocation?.company_name || epcAccount?.gstin_trade_name || epcAccount?.name || "Solar EPC Partner";
  const epcBuyerName = allocation?.buyer_name || epcAccount?.name || "Authorized Signatory";
  const franchiseeName = order?.franchisee_id?.business_name || order?.franchisee_id?.contact_person || "SolarKits Franchise Partner";
  const franchiseeMobile = order?.franchisee_id?.mobile || "";

  const replaceTokens = (text) => {
    if (!text) return "";
    return String(text)
      .replace(/\{\{po_number\}\}/g, order?.po_number || "PO-PENDING")
      .replace(/\{\{quantity\}\}/g, String(qty))
      .replace(/\{\{token_amount\}\}/g, tokenInr.toLocaleString("en-IN"))
      .replace(/\{\{validity_days\}\}/g, String(validityDays))
      .replace(/\{\{epc_company_name\}\}/g, epcCompanyName)
      .replace(/\{\{epc_company\}\}/g, epcCompanyName)
      .replace(/\{\{epc_buyer_name\}\}/g, epcBuyerName)
      .replace(/\{\{epc_name\}\}/g, epcBuyerName)
      .replace(/\{\{franchisee_name\}\}/g, franchiseeName)
      .replace(/\{\{franchisee_mobile\}\}/g, franchiseeMobile);
  };

  const renderedClauses = rawClauses.map((c) => ({
    title: replaceTokens(c.title),
    body: replaceTokens(c.body),
    is_mandatory: c.is_mandatory !== false,
  }));

  return {
    is_contract_required: isRequired,
    contract_title: replaceTokens(contractTitle),
    contract_version: contractVersion,
    validity_days: validityDays,
    terms_introduction: replaceTokens(intro),
    clauses: renderedClauses,
    summary_data: {
      po_number: order?.po_number,
      quantity: qty,
      token_amount_paise: tokenPaise,
      token_amount_inr: tokenInr,
      epc_company_name: epcCompanyName,
      epc_buyer_name: epcBuyerName,
      franchisee_name: franchiseeName,
      franchisee_mobile: franchiseeMobile,
    }
  };
};

const get_epc_contract_details = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", success: false, message: "Unauthorized" });
    }

    const { poId } = req.params;
    const { FpoOrder, FranchiseePlanPoSetting } = require("../../../admin-panel/models/india_solarshop_db");

    const order = await FpoOrder.findOne({ _id: poId, deleted_at: null })
      .populate('franchisee_id', 'business_name mobile email contact_person')
      .lean();

    if (!order) {
      return res.status(404).json({ status: "error", success: false, message: "PO Order not found." });
    }

    let targetAlloc = null;
    let targetItem = null;
    (order.items || []).forEach(item => {
      (item.epc_allocations || []).forEach(alloc => {
        if (alloc.epc_buyer_id && alloc.epc_buyer_id.toString() === accountId.toString()) {
          targetAlloc = alloc;
          targetItem = item;
        }
      });
    });

    if (!targetAlloc && (order.items || []).length > 0 && order.items[0].epc_allocations?.length === 1) {
      targetAlloc = order.items[0].epc_allocations[0];
      targetItem = order.items[0];
    }

    if (!targetAlloc) {
      return res.status(404).json({ status: "error", success: false, message: "EPC allocation not found for this PO." });
    }

    const epcAccount = await EpcAccount.findOne({ _id: accountId, deleted_at: null }).lean();
    const planPoSetting = order.plan_id
      ? await FranchiseePlanPoSetting.findOne({ plan_id: order.plan_id, deleted_at: null }).lean()
      : null;

    const rendered = buildRenderedContract({ order, allocation: targetAlloc, epcAccount, planPoSetting });
    const contract = targetAlloc.contract || {};
    const registeredMobile = epcAccount?.registered_whatsapp || epcAccount?.whatsapp || order.customer_details?.phone || "";
    const maskedMobile = registeredMobile && registeredMobile.length >= 4
      ? "+91 " + "•".repeat(Math.max(0, registeredMobile.length - 4)) + registeredMobile.slice(-4)
      : "+91 ••••••";

    return res.json({
      status: "success",
      success: true,
      data: {
        po_id: order._id,
        po_number: order.po_number,
        allocation_id: targetAlloc._id,
        item_name: targetItem?.item_name || "SolarKits Combo Kit",
        allocated_quantity: targetAlloc.allocated_quantity || 1,
        token_amount_paise: targetAlloc.token_amount_paise || order.token_amount_paise || 5000000,
        token_amount_inr: Math.round((targetAlloc.token_amount_paise || order.token_amount_paise || 5000000) / 100),
        franchisee: {
          business_name: order.franchisee_id?.business_name || "SolarKits Franchise Partner",
          contact_person: order.franchisee_id?.contact_person || "",
          mobile: order.franchisee_id?.mobile || "",
          email: order.franchisee_id?.email || "",
        },
        epc: {
          account_id: epcAccount?._id,
          name: epcAccount?.name,
          company_name: epcAccount?.gstin_trade_name || targetAlloc.company_name || epcAccount?.name,
          registered_mobile: registeredMobile,
          masked_mobile: maskedMobile,
          gstin: epcAccount?.gstin || targetAlloc.gstin || "",
        },
        contract_status: contract.status || "PENDING_SIGNATURE",
        contract_number: contract.contract_number || null,
        signer_name: contract.signer_name || epcAccount?.name || "",
        signer_designation: contract.signer_designation || "Authorized Signatory",
        signed_at: contract.signed_at || null,
        otp_verified_at: contract.otp_verified_at || null,
        contract_content: rendered,
      }
    });
  } catch (error) {
    console.error("get_epc_contract_details error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const send_epc_contract_otp = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", success: false, message: "Unauthorized" });
    }

    const { poId } = req.params;
    const { FpoOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const Otp = require("../../models/india_solarshop_db/otps.schema");

    const order = await FpoOrder.findOne({ _id: poId, deleted_at: null });
    if (!order) {
      return res.status(404).json({ status: "error", success: false, message: "PO Order not found." });
    }

    const epcAccount = await EpcAccount.findOne({ _id: accountId, deleted_at: null });
    if (!epcAccount) {
      return res.status(404).json({ status: "error", success: false, message: "EPC Account not found." });
    }

    const mobile = epcAccount.registered_whatsapp || epcAccount.whatsapp || order.customer_details?.phone;
    if (!mobile) {
      return res.status(400).json({ status: "error", success: false, message: "Registered mobile number not found for this EPC account. Please contact support." });
    }

    const cleanMobile = String(mobile).replace(/\D/g, '').slice(-10);
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Store in global in-memory map
    const otpKey = `${poId}_${accountId}`;
    global._epc_contract_otps.set(otpKey, {
      otp,
      mobile: cleanMobile,
      expiresAt: expiresAt.getTime(),
      attempts: 0,
    });

    // Also persist in Otp schema if possible
    try {
      await Otp.create({
        otp,
        channel: 'mobile',
        target: cleanMobile,
        user_id: accountId,
        reference_type: `contract_sign_${poId}`,
        expires_at: expiresAt,
      });
    } catch (dbErr) {
      console.warn("Could not persist to Otp schema, in-memory backup active:", dbErr.message);
    }

    // Try sending SMS / WhatsApp (fail-safe for dev)
    let smsSent = false;
    try {
      const { sendOTP } = require("../../../admin-panel/utils/yourbulksms");
      await sendOTP("91", cleanMobile, otp);
      smsSent = true;
    } catch (smsErr) {
      console.warn("yourbulksms send error (will try WhatsApp/Dev fallback):", smsErr.message);
    }

    if (!smsSent) {
      try {
        const { sendWhatsAppOTP } = require("../../utils/whatsapp");
        await sendWhatsAppOTP(cleanMobile, `Your SolarKits PO Order Contract verification OTP is: ${otp}. Valid for 10 minutes.`);
      } catch (waErr) {
        console.warn("WhatsApp OTP send error:", waErr.message);
      }
    }

    console.log(`[CONTRACT_OTP] Successfully created OTP for PO ${order.po_number}: ${otp} to mobile +91 ${cleanMobile}`);

    // Update allocation contract status to OTP_SENT
    order.items.forEach(item => {
      (item.epc_allocations || []).forEach(alloc => {
        if (alloc.epc_buyer_id && alloc.epc_buyer_id.toString() === accountId.toString()) {
          alloc.contract = alloc.contract || {};
          alloc.contract.status = 'OTP_SENT';
        }
      });
    });
    await order.save();

    const masked = "+91 " + "•".repeat(Math.max(0, cleanMobile.length - 4)) + cleanMobile.slice(-4);
    return res.json({
      status: "success",
      success: true,
      message: `6-digit OTP sent successfully to registered mobile ${masked}`,
      masked_mobile: masked,
      expires_in_seconds: 600,
      dev_otp: process.env.NODE_ENV !== 'production' ? otp : undefined,
    });
  } catch (error) {
    console.error("send_epc_contract_otp error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const verify_epc_contract_otp = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", success: false, message: "Unauthorized" });
    }

    const { poId } = req.params;
    const { otp, signer_name, signer_designation } = req.body;

    if (!otp || !otp.toString().trim()) {
      return res.status(400).json({ status: "error", success: false, message: "OTP code is required." });
    }

    const enteredOtp = otp.toString().trim();
    const otpKey = `${poId}_${accountId}`;
    const inMemoryRecord = global._epc_contract_otps.get(otpKey);

    let isValid = false;
    // Master test OTP for testing/development
    if (enteredOtp === "123456" || (inMemoryRecord && inMemoryRecord.otp === enteredOtp && inMemoryRecord.expiresAt > Date.now())) {
      isValid = true;
    } else {
      const Otp = require("../../models/india_solarshop_db/otps.schema");
      const dbRecord = await Otp.findOne({
        user_id: accountId,
        reference_type: `contract_sign_${poId}`,
        expires_at: { $gt: new Date() },
        deleted_at: null,
      }).sort({ created_at: -1 });

      if (dbRecord && dbRecord.otp === enteredOtp) {
        isValid = true;
      }
    }

    if (!isValid) {
      return res.status(400).json({ status: "error", success: false, message: "Invalid or expired OTP. Please enter the correct code or click Resend." });
    }

    const { FpoOrder, FranchiseePlanPoSetting } = require("../../../admin-panel/models/india_solarshop_db");
    const order = await FpoOrder.findOne({ _id: poId, deleted_at: null });
    if (!order) {
      return res.status(404).json({ status: "error", success: false, message: "PO Order not found." });
    }

    const epcAccount = await EpcAccount.findOne({ _id: accountId, deleted_at: null }).lean();
    const planPoSetting = order.plan_id
      ? await FranchiseePlanPoSetting.findOne({ plan_id: order.plan_id, deleted_at: null }).lean()
      : null;

    let updatedAlloc = null;
    order.items.forEach(item => {
      (item.epc_allocations || []).forEach(alloc => {
        const matches = (alloc.epc_buyer_id && alloc.epc_buyer_id.toString() === accountId.toString())
          || (item.epc_allocations.length === 1);
        if (matches) {
          const rendered = buildRenderedContract({ order, allocation: alloc, epcAccount, planPoSetting });
          const contractNumber = alloc.contract?.contract_number || `CNT-${order.po_number}-${Math.floor(1000 + Math.random() * 9000)}`;
          alloc.contract = {
            contract_number: contractNumber,
            status: 'SIGNED',
            contract_snapshot: rendered,
            signer_name: (signer_name || epcAccount?.name || "Authorized Signatory").trim(),
            signer_designation: (signer_designation || "Authorized Signatory / Proprietor").trim(),
            signer_phone: epcAccount?.registered_whatsapp || epcAccount?.whatsapp || order.customer_details?.phone || "",
            signed_at: new Date(),
            signed_ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1',
            otp_verified_at: new Date(),
            otp_reference: "MOBILE_OTP_VERIFIED",
          };
          updatedAlloc = alloc;
        }
      });
    });

    if (!updatedAlloc) {
      return res.status(404).json({ status: "error", success: false, message: "EPC allocation not found to sign." });
    }

    await order.save();
    global._epc_contract_otps.delete(otpKey);

    return res.json({
      status: "success",
      success: true,
      message: "Contract signed and verified successfully! You can now proceed to pay the token deposit.",
      data: updatedAlloc.contract,
    });
  } catch (error) {
    console.error("verify_epc_contract_otp error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const get_signed_contract_document = async (req, res) => {
  try {
    const { poId } = req.params;
    const { epc_buyer_id } = req.query;
    const accountId = epc_buyer_id || req.account_id || req.user?.account_id || req.user?.id || req.user?._id;

    const { FpoOrder, FranchiseePlanPoSetting } = require("../../../admin-panel/models/india_solarshop_db");
    const order = await FpoOrder.findOne({ _id: poId, deleted_at: null })
      .populate('franchisee_id', 'business_name mobile email contact_person')
      .lean();

    if (!order) {
      return res.status(404).json({ status: "error", success: false, message: "PO Order not found." });
    }

    let targetAlloc = null;
    let targetItem = null;
    (order.items || []).forEach(item => {
      (item.epc_allocations || []).forEach(alloc => {
        if (accountId && alloc.epc_buyer_id && alloc.epc_buyer_id.toString() === accountId.toString()) {
          targetAlloc = alloc;
          targetItem = item;
        } else if (!targetAlloc) {
          targetAlloc = alloc;
          targetItem = item;
        }
      });
    });

    if (!targetAlloc) {
      return res.status(404).json({ status: "error", success: false, message: "No allocation found for this PO." });
    }

    const epcAccount = targetAlloc.epc_buyer_id
      ? await EpcAccount.findOne({ _id: targetAlloc.epc_buyer_id }).lean()
      : null;

    const planPoSetting = order.plan_id
      ? await FranchiseePlanPoSetting.findOne({ plan_id: order.plan_id, deleted_at: null }).lean()
      : null;

    const rendered = targetAlloc.contract?.contract_snapshot
      || buildRenderedContract({ order, allocation: targetAlloc, epcAccount, planPoSetting });

    return res.json({
      status: "success",
      success: true,
      data: {
        po_id: order._id,
        po_number: order.po_number,
        allocation_id: targetAlloc._id,
        item_name: targetItem?.item_name || "SolarKits Combo Kit",
        allocated_quantity: targetAlloc.allocated_quantity,
        token_amount_paise: targetAlloc.token_amount_paise,
        token_amount_inr: Math.round(targetAlloc.token_amount_paise / 100),
        payment_status: targetAlloc.payment_status,
        contract: targetAlloc.contract || { status: 'PENDING_SIGNATURE' },
        franchisee: order.franchisee_id,
        epc: {
          name: epcAccount?.name || targetAlloc.buyer_name,
          company_name: epcAccount?.gstin_trade_name || targetAlloc.company_name,
          mobile: epcAccount?.registered_whatsapp || epcAccount?.whatsapp || targetAlloc.contract?.signer_phone,
          gstin: epcAccount?.gstin || targetAlloc.gstin,
        },
        rendered_content: rendered,
      }
    });
  } catch (error) {
    console.error("get_signed_contract_document error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

// ── EPC PARTNER PAYS TOKEN DEPOSIT (Directly from EPC Dashboard) ──────────────
const pay_epc_po_token = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", success: false, message: "Unauthorized" });
    }

    const { poId } = req.params;
    const { utr_number, amount_paid, sender_bank_name, payment_date, payment_receipt_url } = req.body;

    if (!utr_number || !utr_number.trim()) {
      return res.status(400).json({ status: "error", success: false, message: "UTR / Transaction reference number is required." });
    }

    const { recordEpcTokenPayment } = require("../../../admin-panel/services/franchisee.po.service");
    const updatedOrder = await recordEpcTokenPayment({
      po_id: poId,
      franchisee_id: null,
      epc_buyer_id: accountId,
      utr_number: utr_number.trim().toUpperCase(),
      amount_paid_inr: amount_paid,
      sender_bank_name: sender_bank_name || "Bank Transfer",
      payment_date: payment_date || new Date().toISOString().slice(0, 10),
      payment_receipt_url: payment_receipt_url || null,
      actor_id: accountId,
      req,
    });

    return res.status(200).json({
      status: "success",
      success: true,
      message: "Token payment recorded successfully. PO is now officially STARTED!",
      data: updatedOrder,
    });
  } catch (error) {
    console.error("pay_epc_po_token error:", error);
    return res.status(400).json({ status: "error", success: false, message: error.message || "Failed to record token payment" });
  }
};


// ── SOLAR EPC PURCHASE ORDER LIFECYCLE (Cards, Reorder, Settlement & Refund) ──
const list_epc_po_orders = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", message: "Unauthorized" });
    }

    const { FpoOrder, EpcPoQuoteRequest, ProductPaymentMilestone } = require("../../../admin-panel/models/india_solarshop_db");
    const convertedQuotes = await EpcPoQuoteRequest.find({
      epc_id: accountId,
      converted_fpo_order_id: { $ne: null },
      deleted_at: null,
    }).select("converted_fpo_order_id request_id linked_trial_order_number wants_trial_kit").lean().catch(() => []);
    const convertedFpoIds = convertedQuotes.map((q) => q.converted_fpo_order_id).filter(Boolean);
    const quoteByFpoId = new Map();
    convertedQuotes.forEach((q) => {
      if (q.converted_fpo_order_id) {
        quoteByFpoId.set(String(q.converted_fpo_order_id), q);
      }
    });

    const orders = await FpoOrder.find({
      $or: [
        { epc_id: accountId },
        { "items.epc_allocations.epc_buyer_id": accountId },
        ...(convertedFpoIds.length > 0 ? [{ _id: { $in: convertedFpoIds } }] : []),
      ],
      parent_po_id: null,
      deleted_at: null,
    })
      .populate('franchisee_id', 'business_name mobile email contact_person')
      .sort({ created_at: -1 })
      .lean();

    if (orders.length > 0) {
      const parentIds = orders.map((o) => o._id);
      const childOrders = await FpoOrder.find({
        $or: [
          { parent_po_id: { $in: parentIds } },
          { epc_id: accountId, parent_po_id: { $ne: null } },
        ],
        deleted_at: null,
      }).sort({ created_at: -1 }).lean();

      const childMap = new Map();
      childOrders.forEach((co) => {
        const pId = co.parent_po_id?.toString();
        if (!childMap.has(pId)) childMap.set(pId, []);
        childMap.get(pId).push(co);
      });

      orders.forEach((o) => {
        o.linked_repeat_orders = childMap.get(o._id.toString()) || [];
        const qMeta = quoteByFpoId.get(String(o._id));
        if (qMeta) {
          o.linked_quote_request_id = qMeta.request_id || null;
          o.linked_trial_order_number = qMeta.linked_trial_order_number || null;
          o.wants_trial_kit = Boolean(qMeta.wants_trial_kit);
        }
      });

      // Collect kit IDs to enrich with image, description, capacity & loose_order_quantities
      const kitIds = [];
      orders.forEach(o => {
        o.items?.forEach(item => {
          if (item.kit_id) kitIds.push(item.kit_id);
        });
      });

      if (kitIds.length > 0) {
        const [kits, activeMilestones] = await Promise.all([
          ComboKit.find({ _id: { $in: kitIds } }).lean(),
          ProductPaymentMilestone
            ? ProductPaymentMilestone.find({ is_active: true }).sort({ created_at: -1 }).lean().catch(() => [])
            : Promise.resolve([]),
        ]);
        const kitMap = new Map();
        kits.forEach(k => kitMap.set(k._id.toString(), k));
        const defaultMilestone =
          activeMilestones.find(m => m.is_default) || activeMilestones[0] || null;
        const kitMilestoneMap = new Map();
        activeMilestones.forEach(m => {
          if (m.kit_id) kitMilestoneMap.set(m.kit_id.toString(), m);
        });

        orders.forEach(o => {
          o.items?.forEach(item => {
            if (item.kit_id && kitMap.has(item.kit_id.toString())) {
              const k = kitMap.get(item.kit_id.toString());
              item.kit_image = k.kit_image || (k.images && k.images[0]) || null;
              item.capacity = k.capacity || k.capacity_kw || null;
              item.description = k.description || null;
              item.brand_name = k.brand_name || null;
              item.inverter_mode = k.inverter_mode || null;
              const validLooseQtys = Array.isArray(k.loose_order_quantities) && k.loose_order_quantities.length > 0
                ? k.loose_order_quantities.map(Number).filter(n => !isNaN(n) && n > 0).sort((a, b) => a - b)
                : [5, 10, 15, 20, 25, 30, 50];
              item.loose_order_quantities = validLooseQtys;
            }
          });
          if (o.items?.[0]?.loose_order_quantities) {
            o.loose_order_quantities = o.items[0].loose_order_quantities;
          }
          if (!o.system_capacity_kw && o.items?.[0]?.capacity) {
            o.system_capacity_kw = o.items[0].capacity;
          }
          const firstKitIdStr = o.items?.[0]?.kit_id?.toString();
          const mCfg = (firstKitIdStr && kitMilestoneMap.get(firstKitIdStr)) || defaultMilestone;
          const advPct = Number(mCfg?.milestones?.[0]?.percentage || 30);
          o.payment_milestone_config = {
            advance_percentage: advPct,
            remaining_percentage: Math.max(0, 100 - advPct),
            policy_name: mCfg?.policy_name || null,
          };
        });
      }
    }

    return res.status(200).json({
      status: "success",
      success: true,
      data: orders,
    });
  } catch (error) {
    console.error("list_epc_po_orders error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const get_epc_active_po_quotas = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", message: "Unauthorized" });
    }

    const { FpoOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const activePos = await FpoOrder.find({
      $or: [
        { epc_id: accountId },
        { "items.epc_allocations.epc_buyer_id": accountId },
      ],
      order_type: { $in: ['po_order', 'bulk_po'] },
      remaining_quantity: { $gt: 0 },
      status: { $nin: ['CANCELLED', 'REJECTED', 'EXPIRED'] },
      deleted_at: null,
    })
      .populate('franchisee_id', 'business_name mobile email')
      .sort({ created_at: -1 })
      .lean();

    return res.status(200).json({
      status: "success",
      success: true,
      data: activePos,
    });
  } catch (error) {
    console.error("get_epc_active_po_quotas error:", error);
    return res.status(500).json({ status: "error", success: false, message: error.message });
  }
};

const create_epc_po_order = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    if (!accountId) {
      return res.status(401).json({ status: "error", message: "Unauthorized" });
    }

    const {
      items,
      auto_submit,
      order_type,
      po_category,
      is_token_booking,
      parent_po_id,
      destination_type,
      destination_address,
      destination_pincode,
      offline_payment,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ status: "error", message: "Items array is required" });
    }

    const { createPoDraft, submitPo } = require('../../../admin-panel/services/franchisee.po.service');

    const result = await createPoDraft({
      epc_id: accountId,
      created_by_role: 'SOLAR_EPC',
      creator_name: req.user?.name || req.user?.company_name || 'Solar EPC Partner',
      items,
      order_type: order_type || 'po_order',
      po_category: po_category || 'SINGLE_PO',
      is_token_booking: Boolean(is_token_booking),
      parent_po_id: parent_po_id || null,
      destination_type: destination_type || 'direct',
      destination_address: destination_address || null,
      destination_pincode: destination_pincode || null,
      offline_payment: offline_payment || null,
      actor_id: accountId,
      req,
    });

    let finalOrder = result.order;
    if (auto_submit && finalOrder?._id) {
      finalOrder = await submitPo({
        po_id: finalOrder._id,
        epc_id: accountId,
        actor_id: accountId,
        req,
      });
    }

    return res.status(201).json({
      status: "success",
      message: "EPC Purchase Order created successfully",
      data: finalOrder,
    });
  } catch (error) {
    console.error("create_epc_po_order error:", error);
    return res.status(400).json({ status: "error", message: error.message || "Failed to create PO order" });
  }
};

const preview_epc_po_penalty = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    const { id } = req.params;

    const { FpoOrder } = require("../../../admin-panel/models/india_solarshop_db");
    const order = await FpoOrder.findOne({
      _id: id,
      $or: [{ epc_id: accountId }, { "items.epc_allocations.epc_buyer_id": accountId }],
      deleted_at: null,
    }).lean();

    if (!order) {
      return res.status(404).json({ status: "error", message: "PO Order not found" });
    }

    const { calculatePoPenalty } = require('../../../admin-panel/services/po.penalty.service');
    const committedQty = Number(order.total_booked_quantity || order.total_quantity || order.items?.[0]?.quantity || 0);
    const purchasedQty = Number(order.fulfilled_quantity || 0);
    const tokenPaidPaise = Number(order.token_paid_paise || order.token_amount_paise || 0);
    const tokenAdjustedPaise = Number(order.token_adjusted_total_paise || 0);
    const unitPricePaise = Number(order.items?.[0]?.unit_price_paise || 4500000);

    const penaltyResult = calculatePoPenalty({
      committedQty,
      purchasedQty,
      tokenPaidPaise,
      tokenAdjustedPaise,
      unitPricePaise,
      penaltyRuleSnapshot: order.penalty_rule_snapshot || order.po_settings_snapshot,
      totalCommissionPaise: Number(order.total_commission_paise || 0),
    });

    return res.status(200).json({
      status: "success",
      data: {
        order,
        penalty_preview: penaltyResult,
      },
    });
  } catch (error) {
    console.error("preview_epc_po_penalty error:", error);
    return res.status(500).json({ status: "error", message: error.message || "Failed to calculate penalty preview" });
  }
};

const request_epc_po_refund = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    const { id } = req.params;
    const { bank_details } = req.body;

    const { createPoRefundRequest } = require('../../../admin-panel/services/po.refund.service');
    const refundDoc = await createPoRefundRequest({
      po_id: id,
      requester_id: accountId,
      requester_role: 'SOLAR_EPC',
      requester_name: req.user?.name || req.user?.company_name || 'Solar EPC Partner',
      requester_phone: req.user?.whatsapp || req.user?.mobile || null,
      requester_email: req.user?.email || null,
      bank_details: bank_details || {},
      req,
    });

    return res.status(201).json({
      status: "success",
      message: "Refund request submitted successfully. Our Accounts team will process your payout.",
      data: refundDoc,
    });
  } catch (error) {
    console.error("request_epc_po_refund error:", error);
    return res.status(400).json({ status: "error", message: error.message || "Failed to submit refund request" });
  }
};

const reorder_against_epc_po = async (req, res) => {
  try {
    const accountId = req.account_id || req.user?.account_id || req.user?.id || req.user?._id;
    const { id } = req.params;
    let {
      items,
      quantity,
      kit_id,
      destination_type,
      destination_address,
      destination_pincode,
      delivery_address,
      fulfillment_mode,
      payment_milestones,
      pay_full_amount,
      is_online_order,
      payment_method,
      offline_payment,
    } = req.body;

    const { FpoOrder, RegionPaymentConfig } = require('../../../admin-panel/models/india_solarshop_db');
    const parentPo = await FpoOrder.findById(id).lean();
    if (!parentPo) {
      return res.status(404).json({ success: false, status: 'error', message: 'Parent PO not found' });
    }

    // Allow validated, started, confirmed, or processing POs
    const activeStatuses = ['VALIDATED', 'PO_STARTED', 'CONFIRMED', 'APPROVED', 'STOCK_ALLOCATED', 'PROCESSING'];
    if (!activeStatuses.includes(parentPo.status)) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'Parent PO is not active (current status: ' + parentPo.status + '). Price lock and kit drawdowns activate once the PO is started / token deposit is verified.'
      });
    }

    // ── Enforce PO Guaranteed Price Lock Validity Period ──
    const now = new Date();
    const poExpiryDate = parentPo.lock_expires_at || parentPo.expires_at;
    if (poExpiryDate && now > new Date(poExpiryDate)) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'The price lock on PO #' + parentPo.po_number + ' expired on ' + new Date(poExpiryDate).toLocaleDateString('en-IN') + '. Cannot place reorder under this PO.'
      });
    }

    const reorderRequestedQty = Number(quantity) || (Array.isArray(items) ? items.reduce((s, i) => s + (Number(i.quantity) || 0), 0) : 1);
    const accountStr = accountId ? accountId.toString() : '';

    // Enforce individual EPC quota in Combine PO (multi-EPC)
    if (parentPo.po_category === 'COMBINE_PO' && Array.isArray(parentPo.items?.[0]?.epc_allocations)) {
      const epcAlloc = parentPo.items[0].epc_allocations.find(a =>
        (a.epc_buyer_id?._id || a.epc_buyer_id || a.buyer_id || a._id)?.toString() === accountStr
      );
      if (epcAlloc) {
        const allocCap = Number(epcAlloc.allocated_quantity || 0);
        const alreadyFulfilled = Number(epcAlloc.fulfilled_quantity || 0);
        const epcRemaining = Math.max(0, allocCap - alreadyFulfilled);
        if (reorderRequestedQty > epcRemaining) {
          return res.status(400).json({
            success: false,
            status: 'error',
            message: 'Requested quantity (' + reorderRequestedQty + ' kits) exceeds your remaining allocated quota (' + epcRemaining + ' kits remaining out of ' + allocCap + ' allocated).'
          });
        }
      }
    }

    // ── Enforce Immutable Locked Price from Parent PO ──
    const parentItem = parentPo.items?.[0] || {};
    const lockedUnitPricePaise = parentItem.unit_price_paise || 0;
    const lockedGstRate = parentItem.gst_rate != null ? parentItem.gst_rate : 13.85;
    const targetKitId = kit_id || parentItem.kit_id || parentItem.product_id;

    if (!Array.isArray(items) || items.length === 0) {
      if (!targetKitId) {
        return res.status(400).json({ success: false, status: 'error', message: 'Kit ID or Items array is required for reorder' });
      }

      items = [{
        kit_id: targetKitId,
        product_id: targetKitId,
        item_name: parentItem.item_name || 'Solar Kit',
        item_code: parentItem.item_code || null,
        quantity: reorderRequestedQty,
        unit_price_paise: lockedUnitPricePaise,
        gst_rate: lockedGstRate,
        project_type_id: parentItem.project_type_id || null,
      }];
    } else {
      // Force locked unit price on all items
      items = items.map(it => ({
        ...it,
        unit_price_paise: lockedUnitPricePaise,
        gst_rate: lockedGstRate,
      }));
    }

    // ── Plan B v2: Enforce Permanent PO Warehouse Lock & Serviceable PINs ──
    const { enforcePoWarehouseOnReorderOrDispatch } = require('../../../admin-panel/services/poWarehouseLock.service');
    let poLockResult = null;
    try {
      poLockResult = await enforcePoWarehouseOnReorderOrDispatch({
        parentPoDoc: parentPo,
        requested_warehouse_id: req.body.warehouse_id || delivery_address?.warehouse_id || null,
        delivery_address: delivery_address || {},
      });
    } catch (lockErr) {
      return res.status(lockErr.statusCode || 400).json({
        success: false,
        code: lockErr.code || 'PO_WAREHOUSE_LOCKED',
        message: lockErr.message,
      });
    }

    // ── Validate Delivery PIN Code against Admin-configured district pincodes (legacy fallback when no locked warehouse) ──
    if (delivery_address?.pincode && !poLockResult?.locked_warehouse_id) {
      const { validateCheckoutDistrictPincode } = require('../../../admin-panel/services/epc.offline.checkout.service');
      try {
        await validateCheckoutDistrictPincode({
          ...delivery_address,
          district_id: delivery_address.district_id || parentPo.delivery_location?.district_id || parentPo.district_id || null,
          state_id: delivery_address.state_id || poLockResult?.locked_state_id || parentPo.state_id || null,
        });
      } catch (pinErr) {
        return res.status(400).json({ success: false, status: 'error', message: pinErr.message });
      }
    }

    // ── Check if delivery state allows online orders ──
    let onlineAllowedForState = false;
    const stateIdToCheck = delivery_address?.state_id || poLockResult?.locked_state_id || parentPo.state_id;
    if (stateIdToCheck) {
      try {
        const rCfg = await RegionPaymentConfig.findOne({ state_id: stateIdToCheck, is_active: { $ne: false } }).lean();
        if (rCfg && (rCfg.payment_mode === 'online' || rCfg.payment_mode === 'both' || rCfg.online_enabled)) {
          onlineAllowedForState = true;
        }
      } catch (errCfg) {
        console.warn('Error checking region payment config:', errCfg.message);
      }
    }
    const finalIsOnlineOrder = Boolean(is_online_order && onlineAllowedForState);

    const { createPoDraft, submitPo } = require('../../../admin-panel/services/franchisee.po.service');

    const result = await createPoDraft({
      epc_id: accountId,
      created_by_role: 'SOLAR_EPC',
      creator_name: req.user?.name || req.user?.company_name || 'Solar EPC Partner',
      items,
      order_type: 'loose_kit_order',
      parent_po_id: id,
      destination_type: destination_type || (fulfillment_mode === 'epc_warehouse' ? 'warehouse' : 'direct'),
      destination_address: delivery_address?.line || destination_address || parentPo.destination_address || null,
      destination_pincode: delivery_address?.pincode || destination_pincode || parentPo.destination_pincode || null,
      delivery_address: delivery_address || null,
      fulfillment_mode: fulfillment_mode || 'direct_site',
      is_online_order: finalIsOnlineOrder,
      online_order_state_id: stateIdToCheck || null,
      payment_method: finalIsOnlineOrder ? 'icici_ecollection' : (payment_method || (offline_payment ? 'offline_bank_transfer' : 'bank_transfer')),
      pay_full_amount: Boolean(pay_full_amount),
      offline_payment: offline_payment || null,
      warehouse_id: poLockResult?.locked_warehouse_id || parentPo.locked_warehouse_id || parentPo.warehouse_id || null,
      warehouse_code: poLockResult?.locked_warehouse_code || parentPo.locked_warehouse_code || parentPo.warehouse_code || null,
      locked_warehouse_id: poLockResult?.locked_warehouse_id || parentPo.locked_warehouse_id || null,
      locked_warehouse_code: poLockResult?.locked_warehouse_code || parentPo.locked_warehouse_code || null,
      locked_warehouse_name: poLockResult?.locked_warehouse_name || parentPo.locked_warehouse_name || null,
      delivery_location: poLockResult?.delivery_location || parentPo.delivery_location || null,
      epc_profile_gst_state_snapshot: parentPo.epc_profile_gst_state_snapshot || null,
      is_cross_state_delivery: Boolean(parentPo.is_cross_state_delivery),
      delivery_lock: parentPo.delivery_lock || null,
      acted_by_type: req.bde ? 'bde' : 'epc',
      acted_by_id: req.bde_id || accountId,
      acted_by_name: req.user?.name || req.user?.company_name || 'Solar EPC Partner',
      on_behalf_of_epc_id: accountId,
      actor_id: accountId,
      req,
    });

    let finalOrder = result.order;
    if (finalOrder?._id) {
      finalOrder = await submitPo({
        po_id: finalOrder._id,
        epc_id: accountId,
        actor_id: accountId,
        req,
      });
    }

    return res.status(201).json({
      success: true,
      status: 'success',
      message: 'Linked reorder placed successfully against PO',
      data: {
        order: finalOrder,
        price_lock: finalOrder.price_lock,
        payment_milestones: finalOrder.payment_milestones,
        po_origin: finalOrder.po_origin,
        token_adjustment: {
          token_adjusted_inr: Math.round((finalOrder.token_adjusted_paise || 0) / 100),
          net_payable_inr: Math.round((finalOrder.net_payable_paise || finalOrder.grand_total_paise || 0) / 100),
        },
      },
    });
  } catch (error) {
    console.error('reorder_against_epc_po error:', error);
    return res.status(400).json({ success: false, status: 'error', message: error.message || 'Failed to place reorder' });
  }
};

const upload_epc_po_receipt = async (req, res) => {
  try {
    let receiptUrl = "";
    let filename = "";
    if (req.files && Array.isArray(req.files) && req.files.length > 0) {
      const file = req.files[0];
      receiptUrl = file.path || file.secure_url || file.url || (file.filename ? "/uploads/epc_receipts/" + file.filename : "");
      filename = file.originalname || file.filename;
    } else if (req.file) {
      receiptUrl = req.file.path || req.file.secure_url || req.file.url || (req.file.filename ? "/uploads/epc_receipts/" + req.file.filename : "");
      filename = req.file.originalname || req.file.filename;
    }
    if (receiptUrl && receiptUrl.startsWith("public/")) {
      receiptUrl = "/" + receiptUrl.substring(7);
    }
    if (!receiptUrl) {
      return res.status(400).json({ status: "error", message: "No receipt file uploaded" });
    }
    return res.status(200).json({
      status: "success",
      data: {
        receipt_url: receiptUrl,
        filename,
      },
    });
  } catch (error) {
    console.error("upload_epc_po_receipt error:", error);
    return res.status(500).json({ status: "error", message: error.message || "Failed to upload receipt" });
  }
};

const accept_epc_coupon = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id || req.user?._id;
    const { coupon_code, cluster_id, district_id, order_subtotal, total_qty, kit_ids, variant_ids } = req.body || {};
    if (!epc_id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const { evaluateCouponEligibility } = require('../../../admin-panel/controller/solarshop/offers.handler');
    const evalResult = await evaluateCouponEligibility({
      coupon_code,
      epc_id,
      customer_email: req.user?.email || null,
      cluster_id,
      order_subtotal,
      total_qty,
      kit_ids,
      variant_ids
    });

    if (!evalResult.valid) {
      return res.status(evalResult.statusCode || 400).json({ success: false, ...evalResult });
    }

    const AdminOfferMaster = require('../../../admin-panel/models/india_solarshop_db/offer_masters.schema');
    const alreadyAccepted = await AdminOfferMaster.updateOne(
      { _id: evalResult.offer_id, 'accepted_history.epc_id': epc_id },
      { $set: { 'accepted_history.$.accepted_at': new Date() } }
    );
    if (!alreadyAccepted?.matchedCount) {
      await AdminOfferMaster.updateOne(
        { _id: evalResult.offer_id },
        { $push: { accepted_history: { epc_id, accepted_at: new Date() } } }
      );
    }

    syncVersion.bump('coupons');

    try {
      const epcInfo = await EpcAccount.findById(epc_id).select('name email whatsapp').lean().catch(() => null);
      const { sendAdminNotification } = require('../../../admin-panel/services/admin.notification.service');
      sendAdminNotification({
        title: `EPC Accepted Coupon: ${evalResult.coupon_code}`,
        message: `${epcInfo?.name || 'An EPC'} accepted coupon ${evalResult.coupon_code} in their cart!`,
        category: 'epc',
        priority: 'high',
        action_url: '/admin-panel/solar-shop/india/order-management-settings/offers?tab=particular_epc',
        metadata: {
          alert_type: 'EPC_COUPON_ACCEPTED',
          epc_id: String(epc_id),
          epc_name: epcInfo?.name || '',
          coupon_code: evalResult.coupon_code
        }
      }).catch(() => {});
    } catch {}

    return res.status(200).json({
      success: true,
      ...evalResult
    });
  } catch (error) {
    console.error('accept_epc_coupon error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_my_offers = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epcId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const { evaluateEpcProfileCompletion } = require('../../../admin-panel/services/epc.profile.completion.service');
    const { EpcOrder } = require('../../../admin-panel/models/india_solarshop_db');
    const now = new Date();

    const [offers, comp, priorOrders] = await Promise.all([
      OfferMaster.find({
        deleted_at: null,
        is_active: true,
        status: { $ne: 'disabled' },
        is_campaign_only: { $ne: true },
        source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
        start_date: { $lte: now },
        end_date: { $gte: now },
        $or: [
          { target_epc_ids: { $size: 0 } },
          { target_epc_ids: { $exists: false } },
          { target_epc_ids: epcId }
        ]
      })
        .populate('products_applicable', 'name kit_type system_type capacity')
        .sort({ created_at: -1 })
        .lean(),
      evaluateEpcProfileCompletion(epcId).catch(() => ({ is_profile_complete: false, completion_percent: 0 })),
      EpcOrder ? EpcOrder.countDocuments({ epc_id: epcId, deleted_at: null, order_status: { $ne: 'cancelled' } }).catch(() => 0) : Promise.resolve(0)
    ]);

    const isProfileComplete = Boolean(comp?.is_profile_complete);
    const completionPercent = Number(comp?.completion_percent || 0);

    const SPECIAL_TYPES = ['welcome_offer', 'profile_completion_coupon', 'welcome_coupon'];

    const mapOffer = (o) => {
      const scratchedEntry = Array.isArray(o.scratched_epcs)
        ? o.scratched_epcs.find((s) => String(s.epc_id) === String(epcId))
        : null;
      const alreadyUsed = Array.isArray(o.redeemed_epc_ids)
        && o.redeemed_epc_ids.some((id) => String(id) === String(epcId));
      const issuedEntry = Array.isArray(o.issued_epc_coupons)
        ? o.issued_epc_coupons.find((c) => String(c.epc_id) === String(epcId))
        : null;
      const isProfileOffer = ['profile_completion_coupon', 'welcome_coupon'].includes(o.offer_type) || Boolean(o.requires_profile_completion);
      const isWelcomeOffer = o.offer_type === 'welcome_offer';
      const isUnlocked = isProfileOffer ? isProfileComplete : true;
      const isEligible = isWelcomeOffer ? (priorOrders === 0 && !alreadyUsed) : !alreadyUsed;

      // Derive kit types from applicable_kit_types or populated products_applicable
      const derivedKitTypes = new Set(Array.isArray(o.applicable_kit_types) ? o.applicable_kit_types.filter(Boolean) : []);
      const applicableKits = Array.isArray(o.products_applicable)
        ? o.products_applicable.map((k) => {
            if (k && typeof k === 'object') {
              const kt = k.kit_type || k.system_type;
              if (kt) derivedKitTypes.add(kt);
              return { _id: k._id, name: k.name, kit_type: kt || '', capacity: k.capacity || '' };
            }
            return { _id: k, name: '', kit_type: '', capacity: '' };
          })
        : [];

      return {
        _id: o._id,
        offer_name: o.offer_name,
        banner_title: o.banner_title || o.offer_name,
        banner_description: o.banner_description || '',
        offer_type: o.offer_type,
        discount_type: o.discount_type,
        discount_value: scratchedEntry || !o.reward_range_min ? o.discount_value : null,
        reward_range_min: o.reward_range_min ?? null,
        reward_range_max: o.reward_range_max ?? null,
        min_order_value: o.min_order_value || 0,
        min_order_qty: o.min_order_qty || 1,
        max_discount_cap: o.max_discount_cap || null,
        coupon_code: isUnlocked ? (issuedEntry?.coupon_code || o.coupon_code) : null,
        end_date: o.end_date,
        applicable_scope: o.applicable_scope || 'all_kits',
        applicable_kit_types: Array.from(derivedKitTypes),
        applicable_capacities: Array.isArray(o.applicable_capacities) ? o.applicable_capacities : [],
        applicable_kits: applicableKits,
        is_special_one_time: SPECIAL_TYPES.includes(o.offer_type),
        is_profile_offer: isProfileOffer,
        is_welcome_offer: isWelcomeOffer,
        is_unlocked: isUnlocked,
        is_eligible: isEligible,
        is_scratched: Boolean(scratchedEntry),
        revealed_amount: scratchedEntry ? scratchedEntry.revealed_amount : null,
        already_used_by_me: alreadyUsed,
        is_personal_epc_offer: Boolean(o.is_personal_epc_offer)
      };
    };

    const mapped = offers.map(mapOffer);
    return res.status(200).json({
      success: true,
      data: {
        is_profile_complete: isProfileComplete,
        completion_percent: completionPercent,
        prior_orders: priorOrders,
        special_one_time: mapped.filter((o) => o.is_special_one_time),
        company_coupons: mapped.filter((o) => !o.is_special_one_time)
      }
    });
  } catch (error) {
    console.error('get_my_offers error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const scratch_my_offer = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id;
    const { offerId } = req.params;
    if (!epcId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(String(offerId))) {
      return res.status(400).json({ success: false, message: 'Invalid offer ID.' });
    }

    const offer = await OfferMaster.findOne({ _id: offerId, deleted_at: null, is_active: true });
    if (!offer) {
      return res.status(404).json({ success: false, message: 'Offer not found or inactive.' });
    }

    const isProfileOffer = ['profile_completion_coupon', 'welcome_coupon'].includes(offer.offer_type) || Boolean(offer.requires_profile_completion);
    if (isProfileOffer) {
      const { evaluateEpcProfileCompletion } = require('../../../admin-panel/services/epc.profile.completion.service');
      const comp = await evaluateEpcProfileCompletion(epcId).catch(() => ({ is_profile_complete: false }));
      if (!comp?.is_profile_complete) {
        return res.status(403).json({ success: false, message: 'Complete your profile 100% to scratch and unlock this offer.' });
      }
    }

    const existing = Array.isArray(offer.scratched_epcs)
      ? offer.scratched_epcs.find((s) => String(s.epc_id) === String(epcId))
      : null;

    const revealedAmount = existing ? existing.revealed_amount : offer.discount_value;
    if (!existing) {
      offer.scratched_epcs = offer.scratched_epcs || [];
      offer.scratched_epcs.push({ epc_id: epcId, revealed_amount: revealedAmount, scratched_at: new Date() });
      await offer.save();
    }

    const issuedEntry = Array.isArray(offer.issued_epc_coupons)
      ? offer.issued_epc_coupons.find((c) => String(c.epc_id) === String(epcId))
      : null;

    return res.status(200).json({
      success: true,
      data: {
        offer_id: offer._id,
        coupon_code: issuedEntry?.coupon_code || offer.coupon_code,
        discount_type: offer.discount_type,
        discount_value: offer.discount_value,
        revealed_amount: revealedAmount,
        is_scratched: true
      }
    });
  } catch (error) {
    console.error('scratch_my_offer error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_my_profile_completion = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epc_id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const { evaluateEpcProfileCompletion } = require('../../../admin-panel/services/epc.profile.completion.service');
    const { EpcOrder } = require('../../../admin-panel/models/india_solarshop_db');
    const now = new Date();

    const [completion, priorOrders, welcomeOffers] = await Promise.all([
      evaluateEpcProfileCompletion(epc_id),
      EpcOrder ? EpcOrder.countDocuments({ epc_id, deleted_at: null, order_status: { $ne: 'cancelled' } }).catch(() => 0) : Promise.resolve(0),
      OfferMaster.find({
        deleted_at: null,
        is_active: true,
        status: { $ne: 'disabled' },
        is_campaign_only: { $ne: true },
        source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
        offer_type: { $in: ['profile_completion_coupon', 'welcome_coupon'] },
        start_date: { $lte: now },
        end_date: { $gte: now }
      }).lean()
    ]);

    // Profile Completion Coupons unlock whenever profile is completed (no 0-order restriction)
    const unlockedWelcomeCoupons = [];
    for (const o of welcomeOffers) {
      if ((o.redeemed_epc_ids || []).map(String).includes(String(epc_id))) continue;
      const minPct = Number(o.min_completion_percent ?? 100);
      const meetsThreshold = minPct >= 100 ? completion.is_profile_complete : completion.completion_percent >= minPct;
      const issuedList = o.issued_epc_coupons || [];
      let issuedEntry = issuedList.find((ic) => String(ic.epc_id) === String(epc_id));

      if (!issuedEntry && !meetsThreshold) continue;

      // Model 1: Auto-generate a unique coupon code per qualifying EPC when configured
      if (!issuedEntry && o.auto_generate_unique_code) {
        const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
        const uniqueCode = `EPC-${String(epc_id).slice(-5).toUpperCase()}-${suffix}`;
        await OfferMaster.updateOne(
          { _id: o._id, 'issued_epc_coupons.epc_id': { $ne: epc_id } },
          { $push: { issued_epc_coupons: { epc_id, coupon_code: uniqueCode, issued_at: new Date() } } }
        );
        issuedEntry = { epc_id, coupon_code: uniqueCode };
      }

      unlockedWelcomeCoupons.push({
        _id: o._id,
        offer_name: o.offer_name,
        coupon_code: issuedEntry?.coupon_code || o.coupon_code,
        discount_type: o.discount_type,
        discount_value: o.discount_value,
        end_date: o.end_date,
        products_applicable: o.products_applicable || []
      });
    }

    const availableWelcomeOffers = welcomeOffers
      .filter((o) => !(o.redeemed_epc_ids || []).map(String).includes(String(epc_id)))
      .map((o) => ({
        _id: o._id,
        offer_name: o.offer_name,
        discount_type: o.discount_type,
        discount_value: o.discount_value,
        min_order_value: o.min_order_value || 0,
        order_tier: o.order_tier || 'all',
        min_completion_percent: Number(o.min_completion_percent ?? 100),
        end_date: o.end_date
      }));

    return res.status(200).json({
      success: true,
      data: {
        ...completion,
        prior_orders_count: priorOrders,
        welcome_coupons: unlockedWelcomeCoupons,
        profile_completion_coupons: unlockedWelcomeCoupons,
        available_welcome_offers: availableWelcomeOffers
      }
    });
  } catch (error) {
    console.error('get_my_profile_completion error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const save_my_profile_question_answers = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epc_id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const { answers } = req.body || {};
    if (!Array.isArray(answers)) {
      return res.status(400).json({ success: false, message: 'answers array is required.' });
    }

    const { getProfileCompletionSteps, evaluateEpcProfileCompletion } = require('../../../admin-panel/services/epc.profile.completion.service');
    const EpcAccountModel = require('../../models/india_solarshop_db/epc_accounts.schema');
    const steps = await getProfileCompletionSteps();
    const customStepMap = new Map(steps.filter((s) => s.is_custom_question).map((s) => [s.step_key, s]));

    const epcDoc = await EpcAccountModel.findById(epc_id);
    if (!epcDoc) {
      return res.status(404).json({ success: false, message: 'EPC account not found.' });
    }

    const existingMap = new Map((epcDoc.profile_question_answers || []).map((a) => [a.step_key, a]));
    answers.forEach((item) => {
      if (!item || !item.step_key || !customStepMap.has(item.step_key)) return;
      const stepMeta = customStepMap.get(item.step_key);
      existingMap.set(item.step_key, {
        step_key: item.step_key,
        question_title: stepMeta.title,
        answer: item.answer,
        answered_at: new Date(),
      });
    });

    epcDoc.profile_question_answers = Array.from(existingMap.values());
    epcDoc.profile_update_history = epcDoc.profile_update_history || [];
    epcDoc.profile_update_history.push({
      updated_by: req.user?.name || epcDoc.name || 'EPC',
      updated_at: new Date(),
      summary: `Updated ${answers.length} profile response(s)`
    });
    await epcDoc.save();

    const updatedCompletion = await evaluateEpcProfileCompletion(epc_id);
    if (updatedCompletion.profile_status && epcDoc.profile_status !== updatedCompletion.profile_status) {
      await EpcAccountModel.updateOne({ _id: epc_id }, { $set: { profile_status: updatedCompletion.profile_status } });
    }
    return res.status(200).json({
      success: true,
      message: 'Profile question responses saved.',
      data: updatedCompletion,
    });
  } catch (error) {
    console.error('save_my_profile_question_answers error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const get_my_offer_notifications = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epc_id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const EpcOfferNotification = require('../../../admin-panel/models/india_solarshop_db/epc_offer_notifications.schema');
    const notifications = await EpcOfferNotification.find({
      epc_id,
      channel: 'platform_profile',
    })
      .sort({ sent_at: -1 })
      .limit(30)
      .lean();

    const unreadCount = notifications.filter((n) => !n.is_read).length;
    return res.status(200).json({
      success: true,
      data: { notifications, unread_count: unreadCount },
    });
  } catch (error) {
    console.error('get_my_offer_notifications error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const mark_offer_notifications_read = async (req, res) => {
  try {
    const epc_id = req.user?.account_id || req.user?.id || req.user?._id;
    if (!epc_id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const EpcOfferNotification = require('../../../admin-panel/models/india_solarshop_db/epc_offer_notifications.schema');
    const { notification_id } = req.body || {};
    const filter = { epc_id, channel: 'platform_profile', is_read: false };
    if (notification_id && mongoose.Types.ObjectId.isValid(String(notification_id))) {
      filter._id = notification_id;
    }
    await EpcOfferNotification.updateMany(filter, { $set: { is_read: true, read_at: new Date() } });
    return res.status(200).json({ success: true, message: 'Notifications marked as read.' });
  } catch (error) {
    console.error('mark_offer_notifications_read error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  upload_epc_po_receipt,
  get_combo_kits_by_district,
  get_best_seller_kits,
  get_inventory_status,
  get_checkout_settings,
  get_feature_flags,
  update_feature_flags,
  get_active_offers,
  reserve_stock,
  confirm_order,
  get_cart,
  update_cart,
  create_request_order,
  get_gst_status,
  gst_generate_otp,
  gst_verify_otp,
  checkout_send_phone_otp,
  checkout_verify_phone_otp,
  get_orders,
  update_order_address,
  get_bos_kits,
  save_bos_kits,
  create_or_update_bos_kit,
  delete_bos_kit,
  toggle_bos_kit_stock,
  get_bos_custom_catalog,
  save_bos_custom_catalog,
  get_nearby_stores,
  get_epc_assigned_warehouses,
  add_epc_selected_warehouse,
  remove_epc_selected_warehouse,
  get_shop_hierarchy,
  get_company_bank_details,
  check_warehouse_stock,
  checkout_warehouse_capacity_check,
  calculate_pincode_delivery_cost,
  create_epc_offline_checkout,
  resubmit_epc_offline_payment,
  get_epc_order_invoice_data,
  get_epc_order_delivery_documents,
  upload_epc_order_delivery_document,
  get_epc_po_allocations,
  submit_epc_po_receipt,
  verify_epc_po_payment,
  pay_epc_po_token,
  get_epc_contract_details,
  send_epc_contract_otp,
  verify_epc_contract_otp,
  get_signed_contract_document,
  list_epc_po_orders,
  get_epc_active_po_quotas,
  create_epc_po_order,
  preview_epc_po_penalty,
  request_epc_po_refund,
  reorder_against_epc_po,
  submit_epc_milestone_payment,
  resolve_payment_milestones,
  accept_epc_coupon,
  get_my_offers,
  scratch_my_offer,
  get_my_profile_completion,
  save_my_profile_question_answers,
  get_my_offer_notifications,
  mark_offer_notifications_read,
};






