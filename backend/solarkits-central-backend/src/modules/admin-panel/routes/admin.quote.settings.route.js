/**
 * admin.quote.settings.route.js
 * Prefix: /admin-api/quote-settings
 * Auth: check_auth + check_permissions
 * Permission code: QUOTE_MGMT
 */
'use strict';

const express = require('express');
const router  = express.Router();
const check_auth = require('../middlewares/check.auth');
const check_permissions = require('../middlewares/check.permissions');
const h = require('../controller/admin.quote.settings.handler');

const PERM_VIEW = [{ unique_code: 'ADM_SOLAR_SHOP', permissions: ['view'] }];
const PERM_EDIT = [{ unique_code: 'ADM_SOLAR_SHOP', permissions: ['edit'] }];
const PERM_ADD  = [{ unique_code: 'ADM_SOLAR_SHOP', permissions: ['add'] }];
const PERM_DEL  = [{ unique_code: 'ADM_SOLAR_SHOP', permissions: ['delete'] }];

/* ── Quote Settings ─────────────────────────────────────────────────────── */
router.get('/',                              check_auth, check_permissions(PERM_VIEW), h.get_settings);
router.put('/',                              check_auth, check_permissions(PERM_EDIT), h.update_settings);

/* ── Warranty Options ────────────────────────────────────────────────────── */
router.get('/warranty-options',              check_auth, check_permissions(PERM_VIEW), h.list_warranty_options);
router.post('/warranty-options',             check_auth, check_permissions(PERM_ADD),  h.create_warranty_option);
router.get('/warranty-options/:id',          check_auth, check_permissions(PERM_VIEW), h.get_warranty_option);
router.put('/warranty-options/:id',          check_auth, check_permissions(PERM_EDIT), h.update_warranty_option);
router.delete('/warranty-options/:id',       check_auth, check_permissions(PERM_DEL),  h.delete_warranty_option);

/* ── Analytics ───────────────────────────────────────────────────────────── */
router.get('/analytics',                     check_auth, check_permissions(PERM_VIEW), h.get_analytics);

/* ── Admin Quote List ─────────────────────────────────────────────────────── */
router.get('/quotes',                        check_auth, check_permissions(PERM_VIEW), h.list_all_quotes);
router.get('/quotes/:id',                    check_auth, check_permissions(PERM_VIEW), h.get_admin_quote);
router.get('/quotes/:id/pdf',                check_auth, check_permissions(PERM_VIEW), h.get_quote_pdf);

/* ── Admin Bulk PO Quote Requests ────────────────────────────────────────── */
const poQuotesH = require('../../solarshop-india/controller/v1.handlers/epc.po.quotes.handler');
router.get('/po-quotes',                     check_auth, check_permissions(PERM_VIEW), poQuotesH.list_po_quote_requests);
router.get('/po-quotes/:id',                 check_auth, check_permissions(PERM_VIEW), poQuotesH.get_po_quote_request);
router.get('/po-quotes/:id/pdf',             check_auth, check_permissions(PERM_VIEW), poQuotesH.download_po_quote_pdf);
router.post('/po-quotes/:id/configure',      check_auth, check_permissions(PERM_EDIT), poQuotesH.configure_po_quote);
router.put('/po-quotes/:id/status',          check_auth, check_permissions(PERM_EDIT), poQuotesH.update_po_quote_status);
router.post('/po-quotes/:id/extend-validity',check_auth, check_permissions(PERM_EDIT), poQuotesH.extend_po_quote_validity);
router.post('/po-quotes/transactions/:txId/verify', check_auth, check_permissions(PERM_EDIT), poQuotesH.verify_po_token_payment);

/* ── Plan B v2: Warehouse PIN Lookup & Delivery Amendments / Address Reviews ─ */
const deliveryEligibilityAdminH = require('../../solarshop-india/controller/v1.handlers/delivery.eligibility.handler');
router.get('/delivery-eligibility/warehouses',        check_auth, check_permissions(PERM_VIEW), deliveryEligibilityAdminH.get_po_warehouses);
router.get('/delivery-eligibility/pincodes',          check_auth, check_permissions(PERM_VIEW), deliveryEligibilityAdminH.get_warehouse_pincodes);
router.get('/delivery-amendments',                    check_auth, check_permissions(PERM_VIEW), deliveryEligibilityAdminH.admin_list_po_amendments);
router.post('/delivery-amendments/:amendmentId/review', check_auth, check_permissions(PERM_EDIT), deliveryEligibilityAdminH.admin_review_po_amendment);
router.get('/address-change-requests',                check_auth, check_permissions(PERM_VIEW), deliveryEligibilityAdminH.admin_list_address_changes);
router.post('/address-change-requests/:requestId/review', check_auth, check_permissions(PERM_EDIT), deliveryEligibilityAdminH.admin_review_address_change);

module.exports = router;
