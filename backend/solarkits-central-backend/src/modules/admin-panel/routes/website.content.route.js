const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const check_auth = require('../middlewares/check.auth');
const handler = require('../controller/website.content.handler');
const { upload_any_files } = require('../utils/upload.files');

// Multer upload middleware for website content (images up to 10MB)
const websiteImageUpload = upload_any_files('public/uploads/website_content', 10);

// Strict lightweight festival animation upload (PNG / GIF / WebP / WebM up to 1MB; no raw SVG)
const festivalAnimUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (['.png', '.gif', '.webp', '.webm'].includes(ext)) {
      return cb(null, true);
    }
    return cb(new Error('Only PNG, GIF, WebP, or WebM animation files (max 1MB) are allowed.'), false);
  },
}).single('animation');

const handleAnimUpload = (req, res, next) => {
  festivalAnimUpload(req, res, (err) => {
    if (err) {
      return res.status(400).json({ status: 'error', message: err.message });
    }
    next();
  });
};

// Public route for storefront landing pages
router.get('/public/industry-hierarchy', require('../controller/project.types.handler').get_all_project_hierarchy);
router.get('/public/active-festival', handler.get_public_active_festival);
router.get('/public/:websiteKey', handler.get_content);

// Admin-authenticated routes
router.get('/festival-config', check_auth, handler.get_festival_config);
router.put('/festival-config', check_auth, handler.update_festival_config);
router.post('/upload-image', check_auth, websiteImageUpload, handler.upload_image);
router.post('/upload-animation', check_auth, handleAnimUpload, handler.upload_animation);
router.get('/:websiteKey', check_auth, handler.get_content);
router.put('/:websiteKey', check_auth, handler.update_content);
router.post('/:websiteKey/reset', check_auth, handler.reset_content);

module.exports = router;
