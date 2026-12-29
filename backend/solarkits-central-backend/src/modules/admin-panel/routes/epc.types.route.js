/**
 * epc.types.route.js
 *
 * Routes for Dynamic EPC Classification Categories, Types, Sub-types & Rule Engine.
 * Mounted at:
 *   - /admin-api/epc-types
 *   - /api/epc-types
 */

const express = require('express');
const router = express.Router();

const check_auth = require('../middlewares/check.auth');
const handler = require('../controller/epc.types.handler');

// ─── Public / Client Portal Route (Dropdown options for BDE, Franchisee & Admin) ─
router.get('/active', handler.list_active_epc_types);

// ─── Static Admin Routes (MUST stay above /:id routes) ───────────────────────
router.get('/list', check_auth, handler.list_epc_types);
router.get('/rule-schema', check_auth, handler.get_rule_schema);
router.post('/preview-rule', check_auth, handler.preview_rule);
router.get('/region-breakdown', check_auth, handler.get_region_breakdown);
router.post('/sync', check_auth, handler.sync_all);
router.put('/assign-tags', check_auth, handler.assign_tags);

// ─── Categories CRUD ──────────────────────────────────────────────────────────
router.get('/categories', check_auth, handler.list_categories);
router.post('/categories', check_auth, handler.create_category);
router.put('/categories/:id', check_auth, handler.update_category);
router.delete('/categories/:id', check_auth, handler.delete_category);

// ─── Types & Sub-types CRUD ───────────────────────────────────────────────────
router.post('/add', check_auth, handler.add_epc_type);
router.post('/create', check_auth, handler.add_epc_type);
router.put('/update/:id', check_auth, handler.update_epc_type);
router.put('/toggle/:id', check_auth, handler.toggle_epc_type_status);
router.delete('/delete/:id', check_auth, handler.delete_epc_type);

// ─── Drill-Down Records & Audit History ───────────────────────────────────────
router.get('/:id/records', check_auth, handler.get_type_records);
router.get('/:id/audit-history', check_auth, handler.get_audit_history);

module.exports = router;
