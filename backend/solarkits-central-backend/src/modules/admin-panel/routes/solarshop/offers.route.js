const express = require('express');
const router = express.Router();

const check_auth = require('../../middlewares/check.auth');
const check_permissions = require('../../middlewares/check.permissions');
const handler = require('../../controller/solarshop/offers.handler');

const check_view_perms = check_permissions([{ unique_code: 'ADM_ORDER_SETTINGS', permissions: ['view'] }]);
const check_edit_perms = check_permissions([
  { unique_code: 'ADM_ORDER_SETTINGS', permissions: ['add'] },
  { unique_code: 'ADM_ORDER_SETTINGS', permissions: ['edit'] }
]);

router.get('/', check_auth, check_view_perms, handler.get_offers);
router.get('/tab-counts', check_auth, check_view_perms, handler.get_offer_tab_counts);
router.get('/dashboard-stats', check_auth, check_view_perms, handler.get_coupon_dashboard_stats);
router.get('/live-epc-carts', check_auth, check_view_perms, handler.get_live_epc_carts);
router.get('/particular-epc-coupons', check_auth, check_view_perms, handler.get_particular_epc_coupons);
router.get('/particular-epc-rule', check_auth, check_view_perms, handler.get_particular_epc_rule);
router.put('/particular-epc-rule', check_auth, check_edit_perms, handler.update_particular_epc_rule);
router.get('/profile-steps', check_auth, check_view_perms, handler.get_profile_steps);
router.put('/profile-steps', check_auth, check_edit_perms, handler.update_profile_steps);
router.post('/profile-steps/question', check_auth, check_edit_perms, handler.add_profile_question);
router.put('/profile-steps/question/:step_key', check_auth, check_edit_perms, handler.update_profile_question);
router.delete('/profile-steps/question/:step_key', check_auth, check_edit_perms, handler.delete_profile_question);
router.get('/welcome-epc-status', check_auth, check_view_perms, handler.get_welcome_epc_status);
router.post('/validate', check_auth, handler.validate_coupon);
router.post('/check-conflict', check_auth, check_view_perms, handler.check_coupon_conflict);
router.post('/', check_auth, check_edit_perms, handler.create_offer);
router.put('/:id', check_auth, check_edit_perms, handler.update_offer);
router.delete('/:id', check_auth, check_edit_perms, handler.delete_offer);

module.exports = router;
