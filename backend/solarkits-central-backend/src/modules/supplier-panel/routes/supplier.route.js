const express = require('express');
const router = express.Router();
const check_auth = require('../middlewares/check.auth');
const { requirePortalPermission } = require('../middlewares/check.portal_permission');
const warehouses = require('../controller/warehouse.handler');
const supplier = require('../controller/supplier.handler');
const catalog = require('../controller/catalog.handler');
const orders = require('../controller/orders.handler');
const portal = require('../controller/supplier_portal.handler');

const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Multer storage for supplier invoice PDFs
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(__dirname, '../../../../public/uploads/supplier_invoices');
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const unique = Date.now() + "_" + Math.round(Math.random() * 1e9);
        cb(null, `invoice_${unique}${path.extname(file.originalname)}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 20 * 1024 * 1024 } // 20MB max
});

// Placeholder for supplier profile/management routes
router.get('/profile', (req, res) => res.json({ message: 'Supplier profile' }));
router.patch('/profile', check_auth, supplier.update_profile);

// Warehouse routes
router.get('/warehouses/check-coverage', check_auth, warehouses.check_coverage);
router.post('/warehouses',               check_auth, warehouses.create_warehouse);
router.get('/warehouses',                check_auth, warehouses.get_warehouses);
router.patch('/warehouses/:id',          check_auth, warehouses.update_warehouse);

// State Request, GST & Office routes
router.post('/state-requests',             check_auth, supplier.create_state_request);
router.get('/state-requests',              check_auth, supplier.get_state_requests);
router.post('/add-gst',                    check_auth, supplier.add_gst);
router.patch('/office-locations/:officeId', check_auth, supplier.update_office_location);

// Catalog, supply setup & pricing routes
router.get('/catalog/templates',                   check_auth, catalog.listTemplates);
router.get('/catalog/brands',                      check_auth, catalog.listBrandsForTemplates);
router.get('/warehouses/:warehouseId/supply-config', check_auth, catalog.getSupplyConfig);
router.post('/warehouses/:warehouseId/supply-config', check_auth, catalog.updateSupplyConfig);
router.get('/warehouses/:warehouseId/skus',          check_auth, catalog.listWarehouseSkus);
router.post('/warehouses/:warehouseId/prices',         check_auth, catalog.updateWarehousePrices);

// Purchase Orders (POs)
router.get('/orders', check_auth, orders.get_supplier_orders);
router.post('/orders/:id/accept-invoice', check_auth, upload.single('invoice_pdf'), orders.accept_and_invoice);

// Plan A v3: Supplier / OEM Portal (strictly scoped, role-enforced & profit/benchmark-stripped)
router.get('/portal/dashboard',           check_auth, portal.getDashboard);
router.get('/portal/orders',              check_auth, requirePortalPermission('orders', 'view'), portal.getOrders);
router.patch('/portal/orders/:poId/action', check_auth, requirePortalPermission('dispatch', 'manage'), portal.updateSupplierPoDispatch);
router.get('/portal/rates',               check_auth, requirePortalPermission('rates', 'view'), portal.getRates);
router.post('/portal/rates',              check_auth, requirePortalPermission('rates', 'manage'), portal.submitRate);
router.post('/portal/rates/:id/negotiate',check_auth, requirePortalPermission('rates', 'view'), portal.negotiateRateFromSupplier);
router.get('/portal/payment-terms',       check_auth, requirePortalPermission('payments', 'view'), portal.getPaymentTerms);
router.get('/portal/product-catalog',     check_auth, portal.getProductCatalog);
router.get('/portal/permissions',         check_auth, portal.getRolePermissions);
router.get('/portal/service-tickets',     check_auth, requirePortalPermission('service', 'view'), portal.getSupplierServiceTickets);
router.patch('/portal/service-tickets/:ticketId', check_auth, requirePortalPermission('service', 'manage'), portal.updateSupplierServiceTicket);
router.get('/portal/replacement-stock',   check_auth, requirePortalPermission('service', 'view'), portal.getSupplierReplacementStock);
router.get('/portal/invoices',            check_auth, requirePortalPermission('billing', 'view'), portal.getSupplierInvoices);
router.post('/portal/invoices',           check_auth, requirePortalPermission('billing', 'manage'), upload.single('document'), portal.submitSupplierInvoice);
router.get('/portal/approvals',           check_auth, requirePortalPermission('approvals', 'approve'), portal.getSupplierApprovals);
router.patch('/portal/approvals/:id/review', check_auth, requirePortalPermission('approvals', 'approve'), portal.reviewSupplierApproval);

// Plan A v4: Supplier Portal (Dashboard, My Products, Profile/Factory, First-to-Accept, Ready-to-Dispatch)
const v4 = require('../controller/plan_v4.handler');
router.get('/portal/v4/dashboard',                  check_auth, v4.getMyV4Dashboard);
router.get('/portal/v4/my-products',                check_auth, v4.getMyAssignedProducts);
router.put('/portal/v4/my-products',                check_auth, requirePortalPermission('rates', 'manage'), v4.saveMySelectedProducts);
router.get('/portal/v4/profile',                    check_auth, v4.getMyProfileAndFactory);
router.put('/portal/v4/profile/factories',          check_auth, requirePortalPermission('staff', 'manage'), v4.saveMyFactoryAddresses);
router.post('/portal/v4/orders/:poId/accept',       check_auth, requirePortalPermission('orders', 'manage'), v4.acceptOrderFirstLock);
router.post('/portal/v4/orders/:poId/ready-to-dispatch', check_auth, requirePortalPermission('dispatch', 'manage'), v4.markOrderReadyToDispatch);

// Supplier OEM Agreements (view Admin PDF, upload signed PDF)
const oemAgr = require('../controller/oem_agreement.handler');
router.get('/portal/oem-agreements',                check_auth, oemAgr.listMyOemAgreements);
router.post('/portal/oem-agreements/:id/sign',      check_auth, requirePortalPermission('staff', 'manage'), oemAgr.uploadAgreementPdf.fields([{ name: 'signed_pdfs', maxCount: 15 }, { name: 'signed_pdf', maxCount: 1 }]), oemAgr.signOemAgreement);

// SKU-wise Rate Template CSV & Bulk Import
router.get('/portal/rates/sku-template-csv',        check_auth, requirePortalPermission('rates', 'view'), portal.downloadSkuRateTemplateCsv);
router.post('/portal/rates/bulk-import',            check_auth, requirePortalPermission('rates', 'manage'), portal.bulkImportSkuRates);

// Supplier Staff (per-warehouse RBAC) & Live Notifications
router.get('/portal/staff',                   check_auth, requirePortalPermission('staff', 'view'), portal.getStaff);
router.post('/portal/staff',                  check_auth, requirePortalPermission('staff', 'manage'), portal.addStaff);
router.patch('/portal/staff/:id',             check_auth, requirePortalPermission('staff', 'manage'), portal.updateStaff);
router.delete('/portal/staff/:id',            check_auth, requirePortalPermission('staff', 'manage'), portal.deleteStaff);
router.get('/portal/notifications',           check_auth, portal.getNotifications);
router.post('/portal/notifications/mark-read', check_auth, portal.markNotificationsRead);

// Explicit guard: Suppliers can NEVER change their own partner_type (Boss SS 3)
router.patch('/portal/partner-type', check_auth, (_req, res) => {
    return res.status(403).json({
        success: false,
        message: 'Only SOLARKITS Admin can assign or change supplier/OEM partner type.'
    });
});

module.exports = router;

