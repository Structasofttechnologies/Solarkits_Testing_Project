const express = require('express');
const router = express.Router();
const {
  get_operational_dashboard,
  update_operational_issue
} = require('../../controller/solarshop/operational_dashboard.handler');

router.get('/', get_operational_dashboard);
router.post('/issues/action', update_operational_issue);

module.exports = router;
