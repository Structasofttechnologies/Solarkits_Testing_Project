const express = require('express');
const router = express.Router();
const controller = require('../controllers/marketing.controller');
const QuotaController = require('../../email-management/controllers/quota.controller');
const GroupCatalogController = require('../controllers/groupCatalog.controller');
const check_auth = require('../../middlewares/check.auth');
const { upload_files } = require('../../../account-panel/utils/upload.files');

// Strict JWT auth; optional dev bypass ONLY when explicitly opted in via MARKETING_AUTH_DEV_BYPASS=true
const marketing_auth = async (req, res, next) => {
  const authHeader = req.headers['authorization'] || (req.query.token ? `Bearer ${req.query.token}` : null);
  const allowDevBypass = process.env.MARKETING_AUTH_DEV_BYPASS === 'true' && process.env.NODE_ENV !== 'production';

  if (!authHeader) {
    if (allowDevBypass) {
      req.user = { is_super_admin: true, name: 'Admin', role_id: 'super_admin' };
      return next();
    }
    return res.status(401).json({ status: 'error', message: 'Authorization header missing', auth: false });
  }

  return check_auth(req, res, (err) => {
    if (err) {
      if (allowDevBypass) {
        req.user = { is_super_admin: true, name: 'Admin', role_id: 'super_admin' };
        return next();
      }
      return next(err);
    }
    next();
  });
};

// ── Public Routes (Tracking Redirect, One-Click Unsubscribe & Meta WhatsApp Webhook) ──
router.get('/t/:code', controller.handleShortUrl);
router.get('/c/:payload', controller.handleCtaClick);
router.head('/c/:payload', controller.handleCtaClick);
router.get('/unsubscribe', controller.handleUnsubscribe);
router.post('/unsubscribe', controller.handleUnsubscribe);
router.get('/whatsapp/webhook', controller.verifyWhatsAppWebhook);
router.post('/whatsapp/webhook', controller.handleWhatsAppWebhook);

// ── Protected Admin Marketing Endpoints ──
router.use(marketing_auth);

// Dynamic Reference Resources (States, Clusters, Warehouses, Kits, Owners, Industries, Coupons)
router.get('/resources', controller.getMarketingResources);
router.get('/dynamic-variables', controller.getDynamicVariables);

// Media Upload to Cloudinary
router.post('/media/upload', upload_files('marketing-creatives', 10, 'file', 1), controller.uploadMarketingMedia);

// Queue & Delivery Logs Monitoring
router.get('/queue/status', controller.getMarketingQueueStatus);
router.post('/queue/clear', controller.clearMarketingQueue);
router.get('/delivery-logs', controller.getDeliveryLogs);

// Dashboard & Analytics
router.get('/analytics', controller.getDashboardAnalytics);
router.get('/territory-map', controller.getTerritoryMapAnalytics);
router.get('/kit-demand-geo', controller.getKitDemandGeo);
router.get('/reports', controller.getReports);

// Campaigns Lifecycle & Test Dispatch
router.get('/campaigns', controller.getCampaigns);
router.post('/campaigns', controller.createCampaign);
router.post('/campaigns/test-send', controller.testCampaignSend);
router.get('/campaigns/:id', controller.getCampaignById);
router.get('/campaigns/:id/logs', controller.getCampaignLogs);
router.put('/campaigns/:id', controller.updateCampaign);
router.delete('/campaigns/:id', controller.deleteCampaign);
router.post('/campaigns/:id/launch', controller.triggerLaunchCampaign);
router.post('/campaigns/:id/resume', controller.triggerLaunchCampaign);
router.post('/campaigns/:id/pause', controller.pauseCampaign);
router.post('/campaigns/:id/cancel', controller.cancelCampaign);
router.post('/campaigns/:id/draft', controller.draftCampaign);
router.post('/campaigns/:id/rerun', controller.rerunCampaign);
router.post('/campaigns/:id/request-archive', controller.requestArchiveCampaign);
router.post('/campaigns/:id/request-credits', controller.requestCampaignCredits);

// Audience Hub, CSV Import, Segments & Suppression
router.get('/audience/list', controller.getAudienceList);
router.post('/audience/import-leads', controller.importDynamicCsvLeads);
router.post('/audience/import', controller.importDynamicCsvLeads);
router.get('/audience/clusters-summary', controller.getAudienceClustersSummary);
router.post('/audience/preview', controller.previewAudience);
router.get('/audience/unsubscribed', controller.getUnsubscribedList);
router.post('/audience/unsubscribed/suppress', controller.suppressContact);
router.post('/audience/unsubscribed/resubscribe', controller.resubscribeContact);

router.get('/audience/segments', controller.getAudienceSegments);
router.post('/audience/segments', controller.createAudienceSegment);
router.put('/audience/segments/:id', controller.updateAudienceSegment);
router.delete('/audience/segments/:id', controller.deleteAudienceSegment);

// Email & WhatsApp Senders & Quotas
router.get('/email-quota', QuotaController.getOverview);
router.get('/email-quota/requests', QuotaController.listCreditRequests);
router.post('/email-quota/requests', QuotaController.createCreditRequest);
router.get('/whatsapp-quota', controller.getWhatsAppQuotaOverview);
router.get('/whatsapp-quota/requests', QuotaController.listCreditRequests);
router.post('/whatsapp-quota/requests', QuotaController.createCreditRequest);
router.put('/whatsapp-quota/config', controller.updateWhatsAppQuotaConfig);
router.post('/whatsapp-quota/topup', controller.topUpWhatsAppQuota);
router.post('/whatsapp-quota/reset', controller.resetWhatsAppQuotaUsage);
router.get('/campaigns/:id/clicked-csv', controller.exportCampaignClickedCsv);
router.get('/senders', controller.getSenders);
router.post('/senders', controller.createSender);
router.put('/senders/:id', controller.updateSender);
router.delete('/senders/:id', controller.deleteSender);
router.post('/senders/test', controller.testSender);

// Purposes, CTA, Step-3 Widgets & Platform Config (Single Source of Truth controlled by Admin Panel)
router.get('/purposes', controller.getPurposeConfigs);
router.post('/purposes', controller.upsertPurposeConfig);
router.put('/purposes/:purposeId', controller.upsertPurposeConfig);
router.delete('/purposes/:purposeId', controller.deletePurposeConfig);

router.get('/platform-config', controller.getPlatformConfig);
router.put('/platform-config', controller.updatePlatformConfig);

router.get('/automations', controller.getAutomations);
router.put('/automations', controller.updateAutomations);
router.get('/automations/pipelines', controller.getAutomationPipelines);
router.get('/automations/pipelines/:campaignId/step/:stepOrder/epcs', controller.getAutomationStepEpcs);

router.get('/notifications-config', controller.getNotificationsConfig);
router.put('/notifications-config', controller.updateNotificationsConfig);
router.post('/notifications-config/test', controller.testNotificationPing);

router.get('/activity-logs', controller.getActivityLogs);

// Templates CRUD & Testing
router.get('/whatsapp/region-languages', controller.getRegionLanguages);
router.get('/templates', controller.getTemplates);
router.get('/templates/:id', controller.getTemplateById);
router.post('/templates', controller.createTemplate);
router.post('/templates/sync-meta', controller.syncMetaTemplates);
router.post('/templates/suggest-translation', controller.suggestTemplateTranslation);
router.put('/templates/:id', controller.updateTemplate);
router.delete('/templates/:id', controller.deleteTemplate);
router.patch('/templates/:id/status', controller.patchTemplateStatus);
router.post('/templates/:id/test', controller.testTemplate);
router.post('/templates/:id/submit-meta', controller.submitTemplateToMeta);

// Tracking Links, Visitor Cookie Profiles & UTM Manager
router.get('/tracking-links', controller.getTrackingLinks);
router.post('/tracking-links', controller.createTrackingLink);
router.delete('/tracking-links/:id', controller.deleteTrackingLink);
router.get('/visitor-cookies', controller.getVisitorCookies);
router.get('/cookie-config', controller.getCookieConfig);
router.put('/cookie-config', controller.updateCookieConfig);

// Seasonal Coupons (Backed by OfferMaster)
router.get('/coupon-catalog', controller.getCouponCatalogOptions);
router.get('/coupons', controller.getCoupons);
router.post('/coupons', controller.createCoupon);
router.put('/coupons/:id', controller.updateCoupon);
router.patch('/coupons/:id/toggle', controller.toggleCoupon);
router.delete('/coupons/:id', controller.deleteCoupon);

// Website Form Mappings
router.get('/form-mappings', controller.getFormMappings);
router.put('/form-mappings/bulk-update', controller.bulkUpdateFormMappings);
router.put('/form-mappings/:id', controller.updateFormMapping);

// Live MongoDB GeoLocation & Kit Configuration Masters for Marketing
router.get('/lead-sources', controller.getLeadSources);
router.get('/locations/states', controller.getLocationStates);
router.get('/locations/districts', controller.getLocationDistricts);
router.get('/locations/clusters', controller.getLocationClusters);
router.get('/kits', controller.getConfiguredKits);
router.get('/groups', GroupCatalogController.getGroups);
router.post('/groups', GroupCatalogController.createGroup);

// Isolated Segment Groups & Dynamic CSV Leads
router.get('/segments', controller.getSegments);
router.get('/segments/territory-summary', controller.getSegmentTerritorySummary);
router.get('/segments/analytics', controller.getSegmentAnalytics);
router.post('/segments', controller.createSegment);
router.post('/segments/sync-verified-epcs', controller.syncVerifiedEpcsWithSegments);
router.put('/segments/:id', controller.updateSegment);
router.delete('/segments/:id', controller.deleteSegment);
router.get('/segments/:id/contacts', controller.getSegmentContacts);
router.post('/segments/:id/upload-csv', controller.uploadSegmentCsv);
router.delete('/segments/:id/contacts', controller.clearSegmentContacts);
router.delete('/segments/:id/contacts/:contactId', controller.deleteSegmentContact);

module.exports = router;
