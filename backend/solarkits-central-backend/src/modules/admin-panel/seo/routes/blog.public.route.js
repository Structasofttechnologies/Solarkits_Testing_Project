const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const BlogController = require('../controllers/seo.blog.controller');

const publicBlogLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(publicBlogLimiter);

router.get('/', BlogController.getPublicBlogs);
router.get('/:slug', BlogController.getPublicBlogBySlug);

module.exports = router;
