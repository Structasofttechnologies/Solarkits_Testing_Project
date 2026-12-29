const express = require('express');
const router = express.Router();
const check_auth = require('../../middlewares/check.auth');
const check_permissions = require('../../middlewares/check.permissions');
const handler = require('../../controller/solarshop/cart_leads.handler');

const check_view = check_permissions([{ unique_code: 'ADM_ORDER_SETTINGS', permissions: ['view'] }]);
const check_edit = check_permissions([
  { unique_code: 'ADM_ORDER_SETTINGS', permissions: ['add'] },
  { unique_code: 'ADM_ORDER_SETTINGS', permissions: ['edit'] }
]);

router.get('/', check_auth, check_view, handler.get_cart_leads_dashboard);
router.get('/:id', check_auth, check_view, handler.get_cart_lead_detail);
router.post('/:id/assign', check_auth, check_edit, handler.assign_cart_lead_bde);
router.post('/:id/followup', check_auth, check_edit, handler.add_cart_lead_followup);
router.post('/:id/quick-offer', check_auth, check_edit, handler.create_quick_offer_from_lead);

module.exports = router;
