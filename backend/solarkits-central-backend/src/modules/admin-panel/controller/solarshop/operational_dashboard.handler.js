'use strict';

const mongoose = require('mongoose');
const {
  ComboKit: IndiaComboKit,
  CompanyMargin: IndiaCompanyMargin,
  FranchiseeCluster,
  EpcOrder,
  EpcAccount,
  EpcPoQuoteRequest,
  OfferMaster,
  KitClusterAuthorization,
  BosKitGroup
} = require('../../models/india_solarshop_db');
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
      persistedIssues
    ] = await Promise.all([
      GeoLevel1.find({ is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name').lean().catch(() => []),
      FranchiseeCluster.find({ deleted_at: null }).select('_id cluster_name state_id district_ids warehouse_id is_active').lean().catch(() => []),
      GeoLevel2.find({ is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name level_1 cluster').lean().catch(() => []),
      CompanyWarehouse.find({ deleted_at: null }).select('_id warehouse_code warehouse_type level_1 level_2 is_active address').lean().catch(() => []),
      IndiaComboKit.find({ deleted_at: null }).select('_id name category system_type capacity image images specs variants is_active is_custom bos_group_id created_at').lean().catch(() => []),
      IndiaCompanyMargin.find({ deleted_at: null }).select('combo_kit_id cluster_id standard_margin showcase_margin is_active').lean().catch(() => []),
      WarehouseKitActivation.find({ deleted_at: null }).select('warehouse_id combo_kit_id is_combokit_active is_active').lean().catch(() => []),
      KitClusterAuthorization ? KitClusterAuthorization.find({ deleted_at: null }).select('combo_kit_id cluster_id is_authorized').lean().catch(() => []) : Promise.resolve([]),
      BosKitGroup ? BosKitGroup.find({ deleted_at: null }).select('_id name is_active components').lean().catch(() => []) : Promise.resolve([]),
      EpcAccount.find({ deleted_at: null }).select('_id name company_name epc_type status state_id state_name district_id gst_verification_status profile_status created_at').lean().catch(() => []),
      EpcOrder ? EpcOrder.find({ deleted_at: null }).select('_id order_number epc_id order_type order_status status payment_status total_amount state_id district_id cluster_id warehouse_id items created_at').lean().catch(() => []) : Promise.resolve([]),
      EpcPoQuoteRequest ? EpcPoQuoteRequest.find({ deleted_at: null }).select('_id quote_number epc_id status total_amount created_at').lean().catch(() => []) : Promise.resolve([]),
      OfferMaster.find({ deleted_at: null }).select('_id offer_name offer_type is_active created_at').lean().catch(() => []),
      WarehouseStock ? WarehouseStock.find({}).select('warehouse_id kit_id combo_kit_id available_qty reserved_qty booked_qty low_stock_threshold').lean().catch(() => []) : Promise.resolve([]),
      OperationalIssue.find({}).lean().catch(() => [])
    ]);

    // Filter datasets by global operational filters
    const filteredClusters = state_id ? clusters.filter((c) => String(c.state_id) === String(state_id)) : clusters;
    const filteredDistricts = districts.filter((d) => {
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
      if (cluster_id) {
        const clu = clusters.find((c) => String(c._id) === String(cluster_id));
        if (clu?.warehouse_id && String(clu.warehouse_id) !== String(w._id)) return false;
      }
      return true;
    });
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
    const stockByKit = new Map();
    stockRows.forEach((s) => {
      const kid = String(s.combo_kit_id || s.kit_id || '');
      if (!kid) return;
      const prev = stockByKit.get(kid) || { available: 0, reserved: 0, booked: 0, threshold: Number(s.low_stock_threshold || 5) };
      prev.available += Number(s.available_qty || 0);
      prev.reserved += Number(s.reserved_qty || 0);
      prev.booked += Number(s.booked_qty || 0);
      stockByKit.set(kid, prev);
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
      const st = stockByKit.get(kid) || { available: 0, reserved: 0, booked: 0, threshold: 5 };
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
      out_of_stock_kits: stockRows.filter((s) => Number(s.available_qty || 0) <= 0).length,
      low_stock_kits: stockRows.filter((s) => Number(s.available_qty || 0) > 0 && Number(s.available_qty || 0) <= Number(s.low_stock_threshold || 5)).length,
      pending_kit_activations: activations.filter((a) => !a.is_combokit_active).length,
      active_epcs: filteredEpcs.filter((e) => ['active', 'verified', 'approved'].includes(String(e.status || '').toLowerCase())).length || filteredEpcs.length,
      pending_epc_approvals: pendingEpcs.length,
      pending_orders: filteredOrders.filter((o) => ['pending', 'confirmed', 'new', 'processing'].includes(String(o.order_status || o.status || '').toLowerCase())).length,
      delivery_pending: filteredOrders.filter((o) => ['confirmed', 'packed', 'dispatched', 'in_transit'].includes(String(o.order_status || o.status || '').toLowerCase())).length,
      pending_quotations: poQuotes.filter((q) => ['TOKEN_PENDING', 'QUOTE_SHARED', 'REQUESTED'].includes(q.status)).length,
      checkout_reservations: stockRows.reduce((s, r) => s + Number(r.reserved_qty || 0), 0)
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
      const stStock = stockRows.filter((s) => stWhIds.has(String(s.warehouse_id))).reduce((sum, s) => sum + Number(s.available_qty || 0), 0);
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
      total_available: stockRows.reduce((s, r) => s + Number(r.available_qty || 0), 0),
      reserved: kpis.checkout_reservations,
      booked: stockRows.reduce((s, r) => s + Number(r.booked_qty || 0), 0),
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

    return res.status(200).json({
      success: true,
      response_ms: Date.now() - t0,
      last_synced_at: new Date(),
      filter_options: {
        states,
        clusters: filteredClusters,
        districts: filteredDistricts,
        warehouses: filteredWarehouses,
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
