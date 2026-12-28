const express = require('express');
const router = express.Router();
const check_auth = require('../../admin-panel/middlewares/check.auth');
const ext = require('../controller/plan_a_ext.handler');

// All routes here are mounted under /supplier-api/admin/mgmt (strictly ADMIN-ONLY)
router.use(check_auth);

// Stage 2: Service Responsibility, Dedicated OEM Replacement Stock, QR Codes & Routing
router.get('/service/configs',                        ext.listServiceConfigs);
router.post('/service/configs',                       ext.upsertServiceConfig);
router.get('/service/replacement-stocks',             ext.listReplacementStocks);
router.post('/service/replacement-stocks',            ext.upsertReplacementStock);
router.post('/service/replacement-stocks/:id/issue',  ext.issueReplacementFromStock);
router.get('/service/qr-codes',                       ext.listQrCodes);
router.post('/service/qr-codes',                      ext.createQrCode);
router.get('/service/tickets',                        ext.listAdminServiceTickets);
router.post('/service/tickets/:ticketId/assign',      ext.assignTicketToSupplier);

// Stage 3: Director Commercial Approvals
router.get('/approvals',                              ext.listApprovals);
router.post('/approvals',                             ext.createApproval);
router.patch('/approvals/:id/review',                 ext.reviewApproval);

// Stage 3: Full Billing / Invoices & Separate Payment Release
router.get('/invoices',                               ext.listInvoices);
router.post('/invoices',                              ext.createInvoice);
router.patch('/invoices/:id/verify',                  ext.verifyOrApproveInvoice);
router.post('/invoices/:id/release-payment',          ext.releaseInvoicePayment);

// Stage 3: Automated TAT Check Runner
router.post('/tat/run-check',                         ext.executeTatCheckNow);

// Stage 3: Live Admin Reports
router.get('/reports/:reportKey',                     ext.getReport);

// Unified Overall Settings (Section 12)
router.get('/overall-settings',                       ext.getOverallSettings);
router.put('/overall-settings',                       ext.saveOverallSettings);

// Plan A v4: Admin Dashboard, Onboarding (no self-apply), Product-Filtered Suppliers & Kit Blended Profit %
const v4 = require('../controller/plan_v4.handler');
router.get('/v4/dashboard',                           v4.getSupplierDashboardAnalytics);
router.get('/v4/onboarding',                          v4.listOnboardedSuppliers);
router.post('/v4/onboarding',                         v4.upsertOnboardingSupplier);
router.put('/v4/onboarding/:id',                      v4.upsertOnboardingSupplier);
router.get('/v4/suppliers-by-product',                v4.getSuppliersByProduct);
router.get('/v4/profitability/kit-blended',           v4.getKitLevelProfitability);

// OEM Partner Agreements (Admin sends PDF -> Supplier signs -> Admin approves)
const oemAgr = require('../controller/oem_agreement.handler');
router.get('/oem-agreements',                         oemAgr.listOemAgreements);
router.get('/oem-agreements/supplier/:supplierId',    oemAgr.getSupplierOemAgreements);
router.post('/oem-agreements',                        oemAgr.uploadAgreementPdf.fields([{ name: 'agreement_pdfs', maxCount: 15 }, { name: 'agreement_pdf', maxCount: 1 }]), oemAgr.createOemAgreement);
router.put('/oem-agreements/:id',                     oemAgr.uploadAgreementPdf.fields([{ name: 'agreement_pdfs', maxCount: 15 }, { name: 'agreement_pdf', maxCount: 1 }]), oemAgr.updateOemAgreement);
router.post('/oem-agreements/:id/send',               oemAgr.sendOemAgreement);
router.patch('/oem-agreements/:id/review',            oemAgr.reviewOemAgreement);

// Dynamic Warehouse -> Active Kits -> Industry/Project Hierarchy -> Kit Products -> Exact SKUs Cascade
const cascade = require('../controller/catalogCascade.handler');
router.get('/catalog/cascade',                        cascade.getCatalogCascade);

// Batch B: Multi-Brand Kit Supplier Type, Brand History, Dynamic Datasheet PDF & Order Production Allocation
const alloc = require('../controller/orderAllocation.handler');
router.get('/kits/multi-brand-config',                alloc.listMultiBrandKits);
router.patch('/kits/:kitId/supplier-config',          alloc.updateKitSupplierConfig);
router.get('/kits/:kitId/datasheet-pdf',              alloc.generateKitDatasheetPdf);
router.get('/allocations/eligible-orders',            alloc.listEligibleOrdersAndAllocations);
router.post('/allocations/suggest',                   alloc.suggestSuppliersForOrder);
router.post('/allocations/confirm',                   alloc.confirmOrderAllocation);

module.exports = router;
