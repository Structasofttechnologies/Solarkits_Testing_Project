const express = require('express');
const router = express.Router();
const check_auth = require('../../middlewares/check.auth');
const { upload_any_files } = require('../../utils/upload.files');

const DashboardController = require('../controllers/seo.dashboard.controller');
const WebsiteController = require('../controllers/seo.website.controller');
const GoalController = require('../controllers/seo.goal.controller');
const IntegrationController = require('../controllers/seo.integration.controller');
const PageSpeedController = require('../controllers/seo.pagespeed.controller');
const BlogController = require('../controllers/seo.blog.controller');

const blogImageUpload = upload_any_files('public/uploads/seo_blogs', 10);

router.use(check_auth);

// 1. SEO Overview Dashboard & Health Score
router.get('/dashboard/overview', DashboardController.getOverview);
router.get('/dashboard/keywords', DashboardController.getKeywords);
router.get('/health/history', DashboardController.getHealthHistory);
router.put('/health/weights', DashboardController.updateHealthWeights);

// 2. Websites, Countries & Pages
router.get('/websites', WebsiteController.getWebsites);
router.post('/websites', WebsiteController.createWebsite);
router.put('/websites/:id', WebsiteController.updateWebsite);
router.delete('/websites/:id', WebsiteController.deleteWebsite);
router.post('/websites/:id/import-sitemap', WebsiteController.importSitemap);

router.get('/countries', WebsiteController.getCountries);
router.post('/countries', WebsiteController.createCountry);
router.put('/countries/:id', WebsiteController.updateCountry);

router.get('/pages', WebsiteController.getPages);
router.post('/pages', WebsiteController.createPage);
router.put('/pages/:id', WebsiteController.updatePage);
router.delete('/pages/:id', WebsiteController.deletePage);

// 3. SEO Goals & Target Settings
router.get('/goals', GoalController.getGoals);
router.post('/goals', GoalController.createGoal);
router.put('/goals/:id', GoalController.updateGoal);
router.delete('/goals/:id', GoalController.deleteGoal);

// 4. Integrations & Sync Logs
router.get('/integrations', IntegrationController.getIntegrations);
router.put('/integrations', IntegrationController.upsertIntegration);
router.post('/integrations/:id/disconnect', IntegrationController.disconnectIntegration);
router.post('/integrations/:id/sync', IntegrationController.triggerSync);
router.get('/integrations/logs', IntegrationController.getSyncLogs);

// 5. PageSpeed / Core Web Vitals results
router.get('/pagespeed', PageSpeedController.getPageSpeed);

// 6. SEO Blogs Management
router.get('/blogs/categories', BlogController.getAdminCategories);
router.post('/blogs/categories', BlogController.createCategory);
router.put('/blogs/categories/reorder', BlogController.reorderCategories);
router.put('/blogs/categories/:id', BlogController.updateCategory);
router.delete('/blogs/categories/:id', BlogController.deleteCategory);
router.get('/blogs', BlogController.getAdminBlogs);
router.post('/blogs/audit', BlogController.auditBlogDraft);
router.post('/blogs/upload-image', blogImageUpload, BlogController.uploadBlogImage);
router.get('/blogs/:id', BlogController.getAdminBlog);
router.post('/blogs', BlogController.createBlog);
router.put('/blogs/:id', BlogController.updateBlog);
router.delete('/blogs/:id', BlogController.deleteBlog);

module.exports = router;