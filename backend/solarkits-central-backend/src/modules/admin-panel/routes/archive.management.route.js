const express = require('express');
const router = express.Router();
const check_auth = require('../middlewares/check.auth');
const archiveHandler = require('../controller/archive.management.handler');

router.use(check_auth);

router.get('/', archiveHandler.list_archived_entities);
router.get('/requests', archiveHandler.list_archive_requests);
router.post('/request/:entityType/:id', archiveHandler.request_archive);
router.post('/requests/:requestId/approve', archiveHandler.approve_archive_request);
router.post('/requests/:requestId/reject', archiveHandler.reject_archive_request);
router.get('/:entityType/:id', archiveHandler.get_archived_entity_detail);
router.post('/archive/:entityType/:id', archiveHandler.archive_entity);
router.post('/restore/:entityType/:id', archiveHandler.restore_entity);
router.delete('/permanent/:entityType/:id', archiveHandler.permanent_delete_entity);

module.exports = router;
