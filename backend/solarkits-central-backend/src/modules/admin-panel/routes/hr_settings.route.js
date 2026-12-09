const express = require('express');
const router = express.Router();
const check_auth = require('../middlewares/check.auth');
const handler = require('../controller/temporary.incharge.handler');

router.get('/staff-options', check_auth, handler.list_staff_options);
router.get('/temporary-incharge', check_auth, handler.list_settings);
router.post('/temporary-incharge', check_auth, handler.create_setting);
router.put('/temporary-incharge/:id', check_auth, handler.update_setting);
router.delete('/temporary-incharge/:id', check_auth, handler.delete_setting);

module.exports = router;

