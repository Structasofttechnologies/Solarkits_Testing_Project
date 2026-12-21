const express = require('express');
const router = express.Router();
const check_auth = require('../../middlewares/check.auth');

const DashboardController = require('../controllers/seo.dashboard.controller');
const WebsiteController = require('../controllers/seo.website.controller');
const GoalController = require('../controllers/seo.goal.controller');
const IntegrationController = require('../controllers/seo.integration.controller');
const PageSpeedController = require('../controllers/seo.pagespeed.controller');

router.use(check_auth);

// 1. SEO Overview Dashboard & Health Score
router.get('/dashboard/overview', DashboardController.getOverview);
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

module.exports = router;