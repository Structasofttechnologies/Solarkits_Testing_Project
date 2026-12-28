'use strict';

const mongoose = require('mongoose');
const {
  CompanyMargin: IndiaCompanyMargin,
  FranchiseeCluster,
  EpcOrder,
  EpcAccount,
  EpcPoQuoteRequest,
  EpcSignupRequest,
  FpoOrder,
  PoRefundRequest,
  DeliveryOrder,
  ResellerPayoutRequest,
  FranchiseLead,
  WebsiteEpcLead,
  OfferMaster,
  KitClusterAuthorization,
  BosKitGroup,
  InventoryReservation,
  TrialKitOrder,
  TrialKitInventory,
  EpcQuote,
} = require('../../models/india_solarshop_db');
const { getCanonicalComboKits } = require('../../services/kit.lifecycle.service');
const EpcCompanyGst = require('../../../solarshop-india/models/india_core_db/epc_company_gst.schema');
const EpcWarehouse = require('../../../solarshop-india/models/india_solarshop_db/epc_warehouses.schema');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { CompanyWarehouse, WarehouseStock } = require('../../models/company_warehouse_db');
const WarehouseKitActivation = require('../../../solarshop-india/models/india_core_db/warehouse_kit_activations.schema');
const OperationalIssue = require('../../models/india_solarshop_db/operational_issues.schema');

const resolveDateWindow = (preset, startDate, endDate) => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'today') return { from: startOfToday, to: now };
  if (preset === 'yesterday') {
    const yStart = new Date(startOfToday);
    yStart.setDate(yStart.getDate() - 1);
    return { from: yStart, to: startOfToday };
  }
  if (preset === '7d' || preset === 'week') {
    const wStart = new Date(startOfToday);
    wStart.setDate(wStart.getDate() - 7);
    return { from: wStart, to: now };
  }
  if (preset === '30d' || preset === 'month') {
    const mStart = new Date(startOfToday);
    mStart.setDate(mStart.getDate() - 30);
    return { from: mStart, to: now };
  }
  if (preset === 'custom' && startDate && endDate) {
    return { from: new Date(startDate), to: new Date(endDate) };
  }
  return { from: null, to: null };
};

const get_operational_dashboard = async (req, res) => {
  const t0 = Date.now();
  try {
    const {
      state_id,
      cluster_id,
      district_id,
      epc_type,
      epc_status,
      warehouse_id,
      category_id,
      kit_id,
      order_type,
      date_preset = '30d',
      start_date,
      end_date
    } = req.query;

    const { from: dateFrom, to: dateTo } = resolveDateWindow(date_preset, start_date, end_date);

    const [
      states,
      clusters,
      districts,
      warehouses,
      kits,
      margins,
      activations,
      clusterAuths,
      bosGroups,
      epcs,
      orders,
      poQuotes,
      offers,
      stockRows,
      reservations,
      persistedIssues,
      pendingSignups,
      pendingCompanyGsts,
      pendingWhGsts,
      pendingWebsiteLeads,
      fpoOrders,
      poRefunds,
      deliveryOrders,
      resellerPayouts,
      franchiseLeads,
      trialOrders,
      trialStocks,
      directEpcQuotes,
    ] = await Promise.all([
      GeoLevel1.find({ is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name').lean().catch(() => []),
      FranchiseeCluster.find({ deleted_at: null }).select('_id cluster_name state_id district_ids warehouse_id is_active').lean().catch(() => []),
      GeoLevel2.find({ is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name level_1 cluster').lean().catch(() => []),
      CompanyWarehouse.find({ deleted_at: null }).select('_id warehouse_code warehouse_type level_1 level_2 is_active address').lean().catch(() => []),
      getCanonicalComboKits({}),
      IndiaCompanyMargin.find({ deleted_at: null }).select('combo_kit_id cluster_id standard_margin showcase_margin is_active').lean().catch(() => []),
      WarehouseKitActivation.find({ deleted_at: null }).select('warehouse_id combo_kit_id is_combokit_active is_active').lean().catch(() => []),
      KitClusterAuthorization ? KitClusterAuthorization.find({ deleted_at: null }).select('combo_kit_id cluster_id is_authorized').lean().catch(() => []) : Promise.resolve([]),
      BosKitGroup ? BosKitGroup.find({ deleted_at: null }).select('_id name is_active components').lean().catch(() => []) : Promise.resolve([]),
      EpcAccount.find({ deleted_at: null }).select('_id name company_name epc_type status state_id state_name district_id gst_verification_status profile_status created_at').lean().catch(() => []),
      EpcOrder ? EpcOrder.find({ deleted_at: null }).select('_id order_number epc_id order_type order_status status payment_status total_amount state_id district_id cluster_id warehouse_id items created_at').lean().catch(() => []) : Promise.resolve([]),
      EpcPoQuoteRequest ? EpcPoQuoteRequest.find({ deleted_at: null }).select('_id quote_number epc_id status total_amount created_at').lean().catch(() => []) : Promise.resolve([]),
      OfferMaster.find({ deleted_at: null }).select('_id offer_name offer_type is_active created_at').lean().catch(() => []),
      WarehouseStock ? WarehouseStock.find({}).select('warehouse_id sku_id qty').lean().catch(() => []) : Promise.resolve([]),
      InventoryReservation ? InventoryReservation.find({ status: { $in: ['reserved', 'active'] } }).select('warehouse_id qty quantity').lean().catch(() => []) : Promise.resolve([]),
      OperationalIssue.find({}).lean().catch(() => []),
      EpcSignupRequest ? EpcSignupRequest.countDocuments({ deleted_at: null, status: 'pending' }).catch(() => 0) : Promise.resolve(0),
      EpcCompanyGst ? EpcCompanyGst.countDocuments({ deleted_at: null, verification_status: 'pending_admin' }).catch(() => 0) : Promise.resolve(0),
      EpcWarehouse ? EpcWarehouse.countDocuments({ deleted_at: null, gst_verification_status: 'pending', gstin: { $nin: [null, ''] } }).catch(() => 0) : Promise.resolve(0),
      WebsiteEpcLead ? WebsiteEpcLead.countDocuments({
        deleted_at: null,
        source_panel: { $ne: 'epc_marketing' },
        lead_source: { $ne: 'audience_dynamic_import' },
        lead_id: { $not: /^IMP-/i },
        status: { $nin: ['onboarded', 'converted'] },
      }).catch(() => 0) : Promise.resolve(0),
      FpoOrder ? FpoOrder.find({ status: { $nin: ['COMPLETED', 'DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED'] } }).select('is_loose status created_at expires_at updated_at').lean().catch(() => []) : Promise.resolve([]),
      PoRefundRequest ? PoRefundRequest.countDocuments({ status: 'pending' }).catch(() => 0) : Promise.resolve(0),
      DeliveryOrder ? DeliveryOrder.countDocuments({ status: { $nin: ['delivered', 'completed', 'cancelled'] } }).catch(() => 0) : Promise.resolve(0),
      ResellerPayoutRequest ? ResellerPayoutRequest.countDocuments({ status: 'pending' }).catch(() => 0) : Promise.resolve(0),
      FranchiseLead ? FranchiseLead.countDocuments({ deleted_at: null, status: { $nin: ['converted', 'rejected', 'closed'] } }).catch(() => 0) : Promise.resolve(0),
      TrialKitOrder ? TrialKitOrder.countDocuments({ deleted_at: null, status: { $nin: ['delivered', 'completed', 'cancelled'] } }).catch(() => 0) : Promise.resolve(0),
      TrialKitInventory ? TrialKitInventory.find({ deleted_at: null }).select('available_qty qty').lean().catch(() => []) : Promise.resolve([]),
      EpcQuote ? EpcQuote.find({ deleted_at: null }).select('_id quote_number status valid_until created_at updated_at').lean().catch(() => []) : Promise.resolve([]),
    ]);

    // Filter datasets by global operational filters (Warehouse -> State -> District)
    const selectedWh = warehouse_id ? warehouses.find((w) => String(w._id) === String(warehouse_id)) : null;
    const filteredStates = selectedWh?.level_1
      ? states.filter((s) => String(s._id) === String(selectedWh.level_1))
      : states;
    const filteredClusters = (state_id || selectedWh?.level_1)
      ? clusters.filter((c) => String(c.state_id) === String(state_id || selectedWh?.level_1))
      : clusters;
    const filteredDistricts = districts.filter((d) => {
      if (selectedWh?.level_2 && String(d._id) !== String(selectedWh.level_2)) return false;
      if (state_id && String(d.level_1) !== String(state_id)) return false;
      if (cluster_id) {
        const clu = clusters.find((c) => String(c._id) === String(cluster_id));
        if (clu && Array.isArray(clu.district_ids) && clu.district_ids.length > 0) {
          return clu.district_ids.some((id) => String(id) === String(d._id));
        }
      }
      return true;
    });
    const filteredWarehouses = warehouses.filter((w) => {
      if (warehouse_id && String(w._id) !== String(warehouse_id)) return false;
      if (state_id && String(w.level_1) !== String(state_id)) return false;
      if (district_id && String(w.level_2) !== String(district_id)) return false;
      if (cluster_id) {
        const clu = clusters.find((c) => String(c._id) === String(cluster_id));
        if (clu?.warehouse_id && String(clu.warehouse_id) !== String(w._id)) return false;
      }
      return true;
    });
    const filteredWhIdSet = new Set(filteredWarehouses.map((w) => String(w._id)));
    const activeWhIds = new Set(filteredWarehouses.filter((w) => w.is_active).map((w) => String(w._id)));

    const filteredEpcs = epcs.filter((e) => {
      if (state_id && String(e.state_id) !== String(state_id)) return false;
      if (district_id && String(e.district_id) !== String(district_id)) return false;
      if (epc_type && String(e.epc_type || '').toLowerCase() !== String(epc_type).toLowerCase()) return false;
      if (epc_status && String(e.status || '').toLowerCase() !== String(epc_status).toLowerCase()) return false;
      return true;
    });
    const filteredEpcIdSet = new Set(filteredEpcs.map((e) => String(e._id)));

    const filteredOrders = orders.filter((o) => {
      if (state_id && o.state_id && String(o.state_id) !== String(state_id)) return false;
      if (district_id && o.district_id && String(o.district_id) !== String(district_id)) return false;
      if (cluster_id && o.cluster_id && String(o.cluster_id) !== String(cluster_id)) return false;
      if (warehouse_id && o.warehouse_id && String(o.warehouse_id) !== String(warehouse_id)) return false;
      if (order_type && String(o.order_type || '').toLowerCase() !== String(order_type).toLowerCase()) return false;
      if ((epc_type || epc_status) && o.epc_id && !filteredEpcIdSet.has(String(o.epc_id))) return false;
      if (dateFrom && o.created_at && new Date(o.created_at) < dateFrom) return false;
      if (dateTo && o.created_at && new Date(o.created_at) > dateTo) return false;
      return true;
    });

    const filteredKits = kits.filter((k) => {
      if (kit_id && String(k._id) !== String(kit_id)) return false;
      if (category_id && String(k.category || k.system_type || '') !== String(category_id)) return false;
      return true;
    });

    // Maps for readiness & health
    const activationByKit = new Map();
    activations.forEach((a) => {
      const kid = String(a.combo_kit_id || '');
      if (!kid) return;
      if (!activationByKit.has(kid)) activationByKit.set(kid, []);
      activationByKit.get(kid).push(a);
    });
    const marginByKit = new Map();
    margins.forEach((m) => {
      const kid = String(m.combo_kit_id || '');
      if (kid) marginByKit.set(kid, m);
    });
    const authByKit = new Map();
    clusterAuths.forEach((ca) => {
      const kid = String(ca.combo_kit_id || '');
      if (!kid) return;
      if (!authByKit.has(kid)) authByKit.set(kid, []);
      authByKit.get(kid).push(ca);
    });
    const filteredStockRows = stockRows.filter((s) => filteredWhIdSet.has(String(s.warehouse_id)));
    const totalAvailableQty = filteredStockRows.reduce((sum, s) => sum + Number(s.qty || 0), 0);
    const totalReservedQty = (reservations || [])
      .filter((r) => !r.warehouse_id || filteredWhIdSet.has(String(r.warehouse_id)))
      .reduce((sum, r) => sum + Number(r.qty || r.quantity || 1), 0);
    const stockByWarehouse = new Map();
    filteredStockRows.forEach((s) => {
      const wid = String(s.warehouse_id || '');
      if (!wid) return;
      stockByWarehouse.set(wid, (stockByWarehouse.get(wid) || 0) + Number(s.qty || 0));
    });

    // Evaluate Kit Showcase Readiness
    const kitShowcase = filteredKits.map((k) => {
      const kid = String(k._id);
      const hasImages = Boolean(k.image || (Array.isArray(k.images) && k.images.length > 0));
      const hasSpecs = Boolean(k.specs && Object.keys(k.specs).length > 0) || Boolean(k.capacity);
      const variantCount = Array.isArray(k.variants) ? k.variants.length : 0;
      const hasBos = Boolean(k.bos_group_id) || bosGroups.length > 0;
      const hasPricing = marginByKit.has(kid);
      const kitActs = activationByKit.get(kid) || [];
      const hasActiveWarehouse = kitActs.some((a) => a.is_active && a.is_combokit_active && activeWhIds.has(String(a.warehouse_id)));
      const kitAuths = authByKit.get(kid) || [];
      const hasClusterAuth = kitAuths.length === 0 || kitAuths.some((a) => a.is_authorized);
      const st = { available: totalAvailableQty, reserved: totalReservedQty, booked: 0, threshold: 5 };
      const isVisible = Boolean(k.is_active && hasActiveWarehouse && hasPricing);

      const checks = [
        Boolean(k.name),
        hasImages,
        hasSpecs,
        variantCount > 0 || Boolean(k.capacity),
        hasBos,
        hasPricing,
        hasClusterAuth,
        hasActiveWarehouse,
        st.available > 0 || hasActiveWarehouse,
        isVisible
      ];
      const score = Math.round((checks.filter(Boolean).length / checks.length) * 100);
      let readinessStatus = 'Ready to Showcase';
      if (!k.is_active) readinessStatus = 'Not Active';
      else if (!hasPricing || !hasActiveWarehouse || !hasClusterAuth) readinessStatus = 'Blocked';
      else if (!hasImages || !hasSpecs) readinessStatus = 'Needs Attention';

      return {
        _id: k._id,
        name: k.name,
        category: k.category || k.system_type || 'Solar Kit',
        capacity: k.capacity || '',
        variants_count: variantCount,
        has_images: hasImages,
        has_specs: hasSpecs,
        has_bos: hasBos,
        has_pricing: hasPricing,
        has_cluster_mapping: hasClusterAuth,
        has_warehouse: hasActiveWarehouse,
        available_stock: st.available,
        is_visible: isVisible,
        is_active: Boolean(k.is_active),
        readiness_score: score,
        readiness_status: readinessStatus
      };
    });

    // Dynamic Urgent Issues Detector
    const issueMap = new Map(persistedIssues.map((p) => [p.issue_key, p]));
    const detectedIssues = [];
    const pushIssue = (key, category, title, description, severity, affected, recAction) => {
      const saved = issueMap.get(key);
      if (saved?.status === 'closed') return;
      detectedIssues.push({
        issue_key: key,
        category,
        title,
        description,
        severity,
        affected,
        recommended_action: recAction,
        status: saved?.status || 'open',
        assigned_to: saved?.assigned_to || '',
        resolution_remarks: saved?.resolution_remarks || '',
        detected_at: saved?.updated_at || new Date()
      });
    };

    const hiddenActiveKits = kitShowcase.filter((k) => k.is_active && !k.is_visible);
    if (hiddenActiveKits.length > 0) {
      pushIssue('kits_not_visible', 'Kit Showcase', `${hiddenActiveKits.length} Active Kits Not Visible in Store`, 'Active kits missing warehouse activation or pricing.', 'Critical', `${hiddenActiveKits.length} kit(s)`, 'Configure pricing & warehouse activation');
    }
    const missingPricingKits = kitShowcase.filter((k) => k.is_active && !k.has_pricing);
    if (missingPricingKits.length > 0) {
      pushIssue('missing_cluster_pricing', 'Pricing', `${missingPricingKits.length} Kits Missing Margin/Pricing`, 'Kits cannot be priced on storefront without margin config.', 'High', `${missingPricingKits.length} kit(s)`, 'Set Company Margin');
    }
    const missingImagesKits = kitShowcase.filter((k) => k.is_active && !k.has_images);
    if (missingImagesKits.length > 0) {
      pushIssue('missing_kit_images', 'Kit Showcase', `${missingImagesKits.length} Kits Missing Product Images`, 'Upload product images for better showcase conversion.', 'Medium', `${missingImagesKits.length} kit(s)`, 'Upload images in Combo Kits');
    }
    const inactiveWhs = filteredWarehouses.filter((w) => !w.is_active);
    if (inactiveWhs.length > 0) {
      pushIssue('inactive_warehouses', 'Warehouse', `${inactiveWhs.length} Warehouses Inactive`, 'Inactive warehouses block kit visibility in mapped clusters.', 'High', inactiveWhs.map((w) => w.warehouse_code).slice(0, 3).join(', '), 'Activate warehouse');
    }
    const unmappedClusters = filteredClusters.filter((c) => c.is_active && !c.warehouse_id);
    if (unmappedClusters.length > 0) {
      pushIssue('clusters_without_warehouse', 'Cluster Authorization', `${unmappedClusters.length} Clusters Without Authorized Warehouse`, 'Clusters have no primary warehouse assigned.', 'High', unmappedClusters.map((c) => c.cluster_name).slice(0, 3).join(', '), 'Map warehouse to cluster');
    }
    const pendingEpcs = filteredEpcs.filter((e) => ['pending', 'submitted', 'under_verification'].includes(String(e.status || e.profile_status || '').toLowerCase()));
    if (pendingEpcs.length > 0) {
      pushIssue('pending_epc_approvals', 'EPC', `${pendingEpcs.length} EPCs Awaiting Approval`, 'New EPC accounts waiting for admin review.', 'Medium', `${pendingEpcs.length} EPC(s)`, 'Review in Approve New EPC');
    }
    const pendingPaymentOrders = filteredOrders.filter((o) => !['PAID', 'CAPTURED', 'VERIFIED'].includes(String(o.payment_status || '').toUpperCase()));
    if (pendingPaymentOrders.length > 0) {
      pushIssue('pending_payment_orders', 'Orders', `${pendingPaymentOrders.length} Orders Payment Pending`, 'Orders waiting for payment confirmation.', 'High', `${pendingPaymentOrders.length} order(s)`, 'Verify payment in Loose/EPC Orders');
    }

    // KPIs
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const dailySales = filteredOrders
      .filter((o) => o.created_at && new Date(o.created_at) >= startOfToday && String(o.order_status || o.status || '').toLowerCase() !== 'cancelled')
      .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

    const kpis = {
      total_active_kits: filteredKits.filter((k) => k.is_active).length,
      store_visible_kits: kitShowcase.filter((k) => k.is_visible).length,
      kits_not_visible: hiddenActiveKits.length,
      active_kit_variants: filteredKits.reduce((s, k) => s + (Array.isArray(k.variants) ? k.variants.length : 0), 0),
      bos_kit_groups: bosGroups.filter((b) => b.is_active !== false).length,
      cluster_authorized_kits: kitShowcase.filter((k) => k.has_cluster_mapping).length,
      active_warehouses: filteredWarehouses.filter((w) => w.is_active).length,
      out_of_stock_kits: filteredStockRows.filter((s) => Number(s.qty || 0) <= 0).length,
      low_stock_kits: filteredStockRows.filter((s) => Number(s.qty || 0) > 0 && Number(s.qty || 0) <= 5).length,
      pending_kit_activations: activations.filter((a) => !a.is_combokit_active).length,
      active_epcs: filteredEpcs.filter((e) => ['active', 'verified', 'approved'].includes(String(e.status || '').toLowerCase())).length || filteredEpcs.length,
      pending_epc_approvals: pendingEpcs.length,
      pending_orders: filteredOrders.filter((o) => ['pending', 'confirmed', 'new', 'processing'].includes(String(o.order_status || o.status || '').toLowerCase())).length,
      delivery_pending: filteredOrders.filter((o) => ['confirmed', 'packed', 'dispatched', 'in_transit'].includes(String(o.order_status || o.status || '').toLowerCase())).length,
      pending_quotations: poQuotes.filter((q) => ['TOKEN_PENDING', 'QUOTE_SHARED', 'REQUESTED'].includes(q.status)).length,
      checkout_reservations: totalReservedQty
    };

    // Real System Health Checks
    const healthChecks = [
      { service: 'Storefront & Combo Kits API', status: kpis.store_visible_kits > 0 ? 'Operational' : 'Degraded', detail: `${kpis.store_visible_kits} kits live` },
      { service: 'Kit Pricing & Margin Engine', status: missingPricingKits.length === 0 ? 'Operational' : 'Degraded', detail: missingPricingKits.length === 0 ? 'All active kits priced' : `${missingPricingKits.length} missing margin` },
      { service: 'Warehouse Inventory Sync', status: kpis.active_warehouses > 0 ? 'Operational' : 'Offline', detail: `${kpis.active_warehouses} active warehouses` },
      { service: 'Cluster Mapping', status: unmappedClusters.length === 0 ? 'Operational' : 'Degraded', detail: unmappedClusters.length === 0 ? 'All clusters mapped' : `${unmappedClusters.length} unmapped` },
      { service: 'Order & Checkout Processing', status: 'Operational', detail: `${filteredOrders.length} orders in range` },
      { service: 'EPC Onboarding & Auth', status: 'Operational', detail: `${kpis.active_epcs} active EPCs` }
    ];
    const opCount = healthChecks.filter((h) => h.status === 'Operational').length;
    const storeHealthPct = Math.round((opCount / healthChecks.length) * 100);

    // Location-wise Performance (by State)
    const locationPerformance = states.map((st) => {
      const sid = String(st._id);
      const stEpcs = filteredEpcs.filter((e) => String(e.state_id) === sid);
      const stOrders = filteredOrders.filter((o) => String(o.state_id) === sid);
      const stWhs = filteredWarehouses.filter((w) => String(w.level_1) === sid && w.is_active);
      const stWhIds = new Set(stWhs.map((w) => String(w._id)));
      const stStock = stWhs.reduce((sum, w) => sum + (stockByWarehouse.get(String(w._id)) || 0), 0);
      return {
        _id: st._id,
        name: st.name,
        epcs: stEpcs.length,
        active_warehouses: stWhs.length,
        orders: stOrders.length,
        sales_value: stOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0),
        available_stock: stStock
      };
    }).filter((row) => row.epcs > 0 || row.orders > 0 || row.active_warehouses > 0);

    // EPC-Type Performance
    const epcTypeMap = new Map();
    filteredEpcs.forEach((e) => {
      const t = e.epc_type || 'Unclassified';
      if (!epcTypeMap.has(t)) epcTypeMap.set(t, { epc_type: t, total_epcs: 0, active_epcs: 0, epc_ids: new Set() });
      const entry = epcTypeMap.get(t);
      entry.total_epcs += 1;
      if (['active', 'verified', 'approved'].includes(String(e.status || '').toLowerCase())) entry.active_epcs += 1;
      entry.epc_ids.add(String(e._id));
    });
    const epcTypePerformance = Array.from(epcTypeMap.values()).map((entry) => {
      const typeOrders = filteredOrders.filter((o) => entry.epc_ids.has(String(o.epc_id)));
      const salesVal = typeOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      return {
        epc_type: entry.epc_type,
        total_epcs: entry.total_epcs,
        active_epcs: entry.active_epcs,
        orders: typeOrders.length,
        sales_value: salesVal,
        avg_order_value: typeOrders.length > 0 ? Math.round(salesVal / typeOrders.length) : 0
      };
    });

    // Inventory & Order Pipeline Snapshots
    const inventorySnapshot = {
      total_available: totalAvailableQty,
      reserved: totalReservedQty,
      booked: filteredOrders.filter((o) => ['confirmed', 'processing', 'packed'].includes(String(o.order_status || o.status || '').toLowerCase())).length,
      low_stock: kpis.low_stock_kits,
      out_of_stock: kpis.out_of_stock_kits
    };
    const countOrderStage = (stages) => filteredOrders.filter((o) => stages.includes(String(o.order_status || o.status || '').toLowerCase())).length;
    const orderPipeline = {
      new_orders: countOrderStage(['new', 'pending']),
      payment_pending: pendingPaymentOrders.length,
      confirmed: countOrderStage(['confirmed', 'processing']),
      dispatch_pending: countOrderStage(['packed', 'ready_for_dispatch']),
      in_transit: countOrderStage(['dispatched', 'in_transit', 'out_for_delivery']),
      delivered: countOrderStage(['delivered', 'completed']),
      cancelled: countOrderStage(['cancelled', 'returned'])
    };

    // Recent Activities Timeline
    const recentActivities = [
      ...filteredOrders.slice(0, 5).map((o) => ({
        activity: `Order ${o.order_number || o._id} (${o.order_status || o.status || 'new'})`,
        module: 'Orders',
        status: o.payment_status || 'pending',
        timestamp: o.created_at
      })),
      ...filteredEpcs.slice(0, 4).map((e) => ({
        activity: `EPC ${e.name || e.company_name} (${e.status || 'registered'})`,
        module: 'EPC',
        status: e.status || 'active',
        timestamp: e.created_at
      })),
      ...offers.slice(0, 3).map((of) => ({
        activity: `Offer "${of.offer_name}" (${of.offer_type})`,
        module: 'Offers',
        status: of.is_active ? 'active' : 'inactive',
        timestamp: of.created_at
      }))
    ].sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0)).slice(0, 12);

    // Warehouse Activation & Readiness Breakdown (Pending vs Active vs Incomplete)
    const warehouseReadiness = filteredWarehouses.map((w) => {
      const wid = String(w._id);
      const whActs = activations.filter((a) => String(a.warehouse_id) === wid);
      const activeKitsCount = whActs.filter((a) => a.is_active && a.is_combokit_active).length;
      const whStock = stockByWarehouse.get(wid) || 0;
      const missingReasons = [];
      if (!w.is_active) missingReasons.push('Warehouse Inactive');
      if (activeKitsCount === 0) missingReasons.push('No Active Kits');
      if (whStock <= 0) missingReasons.push('Zero Stock');
      return {
        _id: w._id,
        warehouse_code: w.warehouse_code,
        is_active: Boolean(w.is_active),
        active_kits: activeKitsCount,
        total_activations: whActs.length,
        stock_qty: whStock,
        status: !w.is_active ? 'Pending Activation' : (missingReasons.length > 0 ? 'Incomplete' : 'Active & Ready'),
        missing_reasons: missingReasons
      };
    });

    // Connected Tab-by-Tab Operations Matrix (all SolarShop sidebar tabs, 100% dynamic)
    const nowMs = Date.now();
    const cutoff48hMs = nowMs - 48 * 60 * 60 * 1000;
    const cutoff7dMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const summarizeAging = (rows = [], getExpiryDate) => {
      let newCount = 0;
      let oldCount = 0;
      let overdueCount = 0;
      rows.forEach((row) => {
        const createdMs = row?.created_at ? new Date(row.created_at).getTime() : 0;
        const expVal = getExpiryDate ? getExpiryDate(row) : null;
        const expMs = expVal ? new Date(expVal).getTime() : 0;
        if ((expMs > 0 && expMs < nowMs) || (!expMs && createdMs > 0 && createdMs < cutoff7dMs)) {
          overdueCount += 1;
        } else if (createdMs >= cutoff48hMs) {
          newCount += 1;
        } else {
          oldCount += 1;
        }
      });
      return {
        total: rows.length,
        new_count: newCount,
        old_count: oldCount,
        overdue_count: overdueCount,
      };
    };

    const poFpoRows = fpoOrders.filter((o) => !o.is_loose);
    const looseFpoRows = fpoOrders.filter((o) => o.is_loose);
    const pendingPoFpoCount = poFpoRows.length;
    const pendingLooseFpoCount = looseFpoRows.length;
    const poAging = summarizeAging(poFpoRows, (o) => o.expires_at);
    const looseAging = summarizeAging(looseFpoRows, (o) => o.expires_at);
    const pendingDirectQuotes = (directEpcQuotes || []).filter(
      (q) => !['converted', 'expired', 'lost', 'revised'].includes(String(q.status || '').toLowerCase())
    );
    const convertedDirectQuotesCount = (directEpcQuotes || []).filter(
      (q) => String(q.status || '').toLowerCase() === 'converted'
    ).length;
    const quoteAging = summarizeAging(pendingDirectQuotes, (q) => q.valid_until);
    const incompleteKitsCount = kitShowcase.filter((k) => k.readiness_status !== 'Ready to Showcase').length;
    const pendingWhCount = warehouseReadiness.filter((w) => w.status !== 'Active & Ready').length;
    const tabOperationsMatrix = [
      {
        key: 'approve_new_epc',
        label: 'Approve New EPC',
        active_count: kpis.active_epcs,
        pending_count: pendingSignups + pendingCompanyGsts + pendingWhGsts + pendingWebsiteLeads,
        incomplete_count: pendingWhGsts,
        detail: `${pendingSignups} Signups • ${pendingCompanyGsts + pendingWhGsts} GST • ${pendingWebsiteLeads} Leads`,
        route: 'approve-new-epc'
      },
      {
        key: 'solar_kit_configurations',
        label: 'Solar Kit Configurations',
        active_count: kpis.total_active_kits,
        pending_count: kpis.kits_not_visible,
        incomplete_count: incompleteKitsCount,
        detail: `${kpis.store_visible_kits} Visible • ${incompleteKitsCount} Incomplete (images/specs/margin)`,
        route: 'combokit-configurations/combo-kits'
      },
      {
        key: 'warehouse_kit_activations',
        label: 'Warehouse Kit Activations',
        active_count: warehouseReadiness.filter((w) => w.status === 'Active & Ready').length,
        pending_count: kpis.pending_kit_activations + inactiveWhs.length,
        incomplete_count: pendingWhCount,
        detail: `${inactiveWhs.length} Inactive WH • ${kpis.pending_kit_activations} Pending Kit Activations`,
        route: 'warehouse-kit-activations'
      },
      {
        key: 'po_orders',
        label: 'PO Orders',
        active_count: pendingPoFpoCount,
        pending_count: pendingPoFpoCount + poRefunds + kpis.pending_quotations,
        incomplete_count: poRefunds,
        new_count: poAging.new_count,
        old_count: poAging.old_count,
        overdue_count: poAging.overdue_count,
        detail: `${pendingPoFpoCount} POs (${poAging.new_count} New • ${poAging.old_count} Old • ${poAging.overdue_count} Overdue) • ${poRefunds} Refunds • ${kpis.pending_quotations} Quotes`,
        route: 'po-orders'
      },
      {
        key: 'loose_orders',
        label: 'Loose Orders',
        active_count: pendingLooseFpoCount,
        pending_count: pendingLooseFpoCount + pendingPaymentOrders.length,
        incomplete_count: pendingPaymentOrders.length,
        new_count: looseAging.new_count,
        old_count: looseAging.old_count,
        overdue_count: looseAging.overdue_count,
        detail: `${pendingLooseFpoCount} Loose (${looseAging.new_count} New • ${looseAging.old_count} Old • ${looseAging.overdue_count} Overdue) • ${pendingPaymentOrders.length} Payment Pending`,
        route: 'loose-orders'
      },
      {
        key: 'epc_orders',
        label: 'EPC Orders & Approvals',
        active_count: filteredOrders.length,
        pending_count: kpis.pending_orders,
        incomplete_count: pendingPaymentOrders.length,
        detail: `${kpis.pending_orders} Pending Orders • ${filteredOrders.length} Total`,
        route: 'epc-orders'
      },
      {
        key: 'epc_quotes',
        label: 'EPC Quote Management',
        active_count: convertedDirectQuotesCount,
        pending_count: pendingDirectQuotes.length,
        incomplete_count: quoteAging.overdue_count,
        new_count: quoteAging.new_count,
        old_count: quoteAging.old_count,
        overdue_count: quoteAging.overdue_count,
        detail: `${pendingDirectQuotes.length} Open Quotes (${quoteAging.new_count} New • ${quoteAging.old_count} Old • ${quoteAging.overdue_count} Overdue) • ${convertedDirectQuotesCount} Converted`,
        route: 'quote-settings/po-quotes'
      },
      {
        key: 'delivery_management',
        label: 'Delivery Management',
        active_count: orderPipeline.delivered,
        pending_count: deliveryOrders + kpis.delivery_pending,
        incomplete_count: kpis.delivery_pending,
        detail: `${deliveryOrders} Active Deliveries • ${kpis.delivery_pending} Dispatch/Transit`,
        route: 'delivery-management'
      },
      {
        key: 'margin_commission',
        label: 'Margin & Commission',
        active_count: margins.filter((m) => m.is_active !== false).length,
        pending_count: resellerPayouts,
        incomplete_count: missingPricingKits.length,
        detail: `${missingPricingKits.length} Kits Missing Margin • ${resellerPayouts} Payouts Pending`,
        route: 'company-margin'
      },
      {
        key: 'order_management_settings',
        label: 'Order Management Settings',
        active_count: offers.filter((o) => o.is_active).length,
        pending_count: kpis.checkout_reservations,
        incomplete_count: unmappedClusters.length,
        detail: `${unmappedClusters.length} Unmapped Clusters • ${kpis.checkout_reservations} Reservations`,
        route: 'order-management-settings/cluster-routing'
      },
      {
        key: 'trial_kit_management',
        label: 'Trial Kit Management',
        active_count: trialStocks.reduce((s, t) => s + Number(t.available_qty ?? t.qty ?? 0), 0),
        pending_count: trialOrders,
        incomplete_count: trialStocks.filter((t) => Number(t.available_qty ?? t.qty ?? 0) <= 0).length,
        detail: `${trialOrders} Pending Trial Orders`,
        route: 'trial-kits'
      },
      {
        key: 'franchisee_service',
        label: 'Franchisee & Service Tickets',
        active_count: filteredClusters.filter((c) => c.is_active).length,
        pending_count: franchiseLeads + detectedIssues.length,
        incomplete_count: detectedIssues.filter((i) => i.severity === 'Critical' || i.severity === 'High').length,
        detail: `${franchiseLeads} Franchisee Leads • ${detectedIssues.length} Operational Issues`,
        route: 'franchisee-management'
      }
    ];

    return res.status(200).json({
      success: true,
      response_ms: Date.now() - t0,
      last_synced_at: new Date(),
      filter_options: {
        states: filteredStates,
        clusters: filteredClusters,
        districts: filteredDistricts,
        warehouses: warehouses,
        epc_types: [...new Set(epcs.map((e) => e.epc_type).filter(Boolean))],
        categories: [...new Set(kits.map((k) => k.category || k.system_type).filter(Boolean))],
        kits: kits.map((k) => ({ _id: k._id, name: k.name }))
      },
      header: {
        daily_sales: dailySales,
        active_epcs: kpis.active_epcs,
        active_orders: filteredOrders.length,
        store_health_pct: storeHealthPct,
        urgent_issues_count: detectedIssues.length
      },
      kpis,
      urgent_issues: detectedIssues,
      kit_showcase: kitShowcase,
      warehouse_readiness: warehouseReadiness,
      tab_operations_matrix: tabOperationsMatrix,
      system_health: healthChecks,
      inventory_snapshot: inventorySnapshot,
      order_pipeline: orderPipeline,
      location_performance: locationPerformance,
      epc_type_performance: epcTypePerformance,
      recent_activities: recentActivities
    });
  } catch (err) {
    console.error('get_operational_dashboard error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

const update_operational_issue = async (req, res) => {
  try {
    const { issue_key, category, severity, status, assigned_to, resolution_remarks } = req.body;
    if (!issue_key) {
      return res.status(400).json({ success: false, message: 'issue_key is required' });
    }
    const updated = await OperationalIssue.findOneAndUpdate(
      { issue_key },
      {
        $set: {
          ...(category ? { category } : {}),
          ...(severity ? { severity } : {}),
          ...(status ? { status } : {}),
          ...(assigned_to !== undefined ? { assigned_to } : {}),
          ...(resolution_remarks !== undefined ? { resolution_remarks } : {}),
          updated_by: req.user?.name || req.user?.email || 'Admin',
          updated_at: new Date()
        }
      },
      { new: true, upsert: true }
    );
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    console.error('update_operational_issue error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  get_operational_dashboard,
  update_operational_issue
};
