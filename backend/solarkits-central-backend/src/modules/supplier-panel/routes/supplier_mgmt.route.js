const express = require('express');
const router = express.Router();
const check_auth = require('../../admin-panel/middlewares/check.auth');
const ctrl = require('../controller/supplier_mgmt.handler');

// All endpoints under /supplier-api/admin/mgmt are strictly ADMIN-ONLY
router.use(check_auth);

// Phase 0: Demand & Supply Alerts (Last-Order Baseline + Surge + No-Supplier)
router.get('/demand-alerts',                        ctrl.listDemandAlerts);
router.post('/demand-alerts/recalculate',           ctrl.recalculateAlerts);
router.patch('/demand-alerts/:id/status',           ctrl.updateAlertStatus);
router.get('/demand-alerts/:id/eligible-suppliers', ctrl.getEligibleSuppliersForAlert);
router.post('/demand-alerts/:id/create-po',         ctrl.createPoFromAlert);
router.get('/demand-rules',                         ctrl.listDemandRules);
router.post('/demand-rules',                        ctrl.upsertDemandRule);

// Order-Type Eligibility Matrix (Loose vs Bulk PO)
router.get('/eligibility-rules',        ctrl.listEligibilityRules);
router.post('/eligibility-rules',       ctrl.upsertEligibilityRule);

// Warehouse-First Supplier Mapping & Regional Kit Listing
router.get('/warehouses',                       ctrl.listWarehouses);
router.get('/suppliers-lite',                   ctrl.listSuppliersLite);
router.get('/product-catalog',                  ctrl.getProductCatalog);
router.get('/warehouse-mappings',               ctrl.listWarehouseMappings);
router.post('/warehouse-mappings',              ctrl.upsertWarehouseMapping);
router.delete('/warehouse-mappings/:id',        ctrl.deleteWarehouseMapping);
router.get('/warehouses/:warehouseId/kits',     ctrl.getWarehouseRegionalKits);

// Admin-ONLY Partner Type Control (Boss SS 3)
router.patch('/suppliers/:id/partner-type',     ctrl.updateSupplierPartnerType);

// Rate Cards + Live Benchmark Highlight (Boss SS 4)
router.get('/benchmarks/master',        ctrl.getMasterBenchmarks);
router.get('/rate-cards',               ctrl.listRateCards);
router.post('/rate-cards',              ctrl.createOrUpdateRateCard);
router.patch('/rate-cards/:id/review',    ctrl.reviewRateCard);
router.post('/rate-cards/:id/negotiate',  ctrl.negotiateRateCard);

// General + Supplier-Wise Payment Settings (Boss SS 1)
router.get('/payment-settings/general',                 ctrl.getGeneralPaymentSettings);
router.put('/payment-settings/general',                 ctrl.saveGeneralPaymentSettings);
router.get('/payment-settings/overrides',               ctrl.listSupplierPaymentOverrides);
router.get('/payment-settings/suppliers/:supplierId',   ctrl.getSupplierPaymentSettings);
router.put('/payment-settings/suppliers/:supplierId',   ctrl.saveSupplierPaymentSettings);

// Dynamic TAT Tracker & Triggers (Boss SS 3)
router.get('/tat-configs',              ctrl.listTatConfigs);
router.post('/tat-configs',             ctrl.upsertTatConfig);

// ADMIN-ONLY Profitability % (Loose per-order + 3-Mo PO Weighted Avg) (Boss SS 5)
router.get('/profitability/orders',                  ctrl.getOrderProfitabilitySummary);
router.post('/profitability/orders/:poId/batch',     ctrl.addPoSupplyBatch);
router.patch('/profitability/orders/:poId/net-sales', ctrl.updatePoNetSalesValue);

// Dynamic Auth & OTP Settings (Email / Phone toggles)
router.get('/auth-settings',                    ctrl.getAuthSettings);
router.put('/auth-settings',                    ctrl.saveAuthSettings);

// Admin Notifications & Supplier Staff Overview
router.get('/notifications',                    ctrl.listAdminNotifications);
router.post('/notifications/mark-read',         ctrl.markAdminNotificationsRead);
router.get('/staff',                            ctrl.listAllSupplierStaff);

module.exports = router;
