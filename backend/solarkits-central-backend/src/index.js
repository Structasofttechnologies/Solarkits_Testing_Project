// Nodemon reload timestamp: 2026-11-14T19:30:00
require('dotenv').config();
require('./keys/config/databases'); // Initialize database connections
// Register SolarKits Service Tickets model
require('./modules/solarshop-india/models/india_solarshop_db/solarkits_service_tickets.schema');

const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const path = require('path');
const zlib = require('zlib');

const app = express();
app.set('trust proxy', 1);
const port = process.env.PORT || 5000;
const ipv4 = process.env.IPV4 || 'http://localhost';

// CORS Configuration
const rawOrigins = `${process.env.FRONTEND_URLS || ''},${process.env.CORS_ORIGIN || ''}`;
const FRONTEND_URLS = rawOrigins
  .split(',')
  .map(url => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, server-to-server)
    if (!origin) return callback(null, true);

    const cleanOrigin = origin.replace(/\/+$/, '');

    // Check exact whitelist or pattern matches
    const isWhitelisted =
      FRONTEND_URLS.includes(cleanOrigin) ||
      cleanOrigin.includes('localhost') ||
      cleanOrigin.includes('127.0.0.1') ||
      cleanOrigin.includes('192.168.') ||
      cleanOrigin.endsWith('.onrender.com') ||
      cleanOrigin.includes('.onrender.com') ||
      cleanOrigin.includes('onrender.com') ||
      cleanOrigin.includes('solar-store') ||
      cleanOrigin.includes('solarkits') ||
      cleanOrigin.includes('bde');

    if (isWhitelisted) {
      return callback(null, true);
    }

    const strictCors = process.env.STRICT_CORS !== undefined
      ? process.env.STRICT_CORS === 'true'
      : process.env.NODE_ENV === 'production';

    if (strictCors && FRONTEND_URLS.length > 0) {
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`), false);
    }

    return callback(null, true);
  },
  credentials: true,
}));

// Global Middlewares
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Lightweight gzip compression for JSON responses > 1KB (safe for SSE streams)
app.use((req, res, next) => {
  const acceptEncoding = req.headers['accept-encoding'] || '';
  if (!acceptEncoding.includes('gzip')) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (res.headersSent) return origJson(body);
    try {
      const jsonStr = JSON.stringify(body);
      if (Buffer.byteLength(jsonStr) <= 1024) {
        return origJson(body);
      }
      zlib.gzip(jsonStr, (err, compressed) => {
        if (err || res.headersSent) {
          return origJson(body);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(compressed);
      });
    } catch (_) {
      return origJson(body);
    }
  };
  next();
});

// Phase R1: NoSQL injection guard — strips keys containing '$' or '.' from
// req.body, req.params and req.query before reaching any controller.
app.use(require('./modules/admin-panel/middlewares/mongo.sanitize'));

// Event-driven smart auto-refresh: unified global SSE broadcaster (see single middleware below)

// Static uploads folder
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));
app.use('/public/uploads', express.static(path.join(__dirname, '../public/uploads')));

// Phase 0: No-DB health check, DB readiness check, & optional slow-request timing logger
app.get('/health', (req, res) => res.json({ ok: true }));
app.get('/ready', async (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  if (!ready) {
    return res.status(503).json({ ok: false, db: 'disconnected' });
  }
  return res.json({ ok: true, db: 'connected' });
});

if (process.env.LOG_SLOW_REQUESTS === 'true') {
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const tag = ms > 500 ? '[SLOW] ' : '';
      console.log(`${tag}${req.method} ${req.originalUrl || req.url} ${res.statusCode} ${ms.toFixed(1)}ms`);
    });
    next();
  });

  const memTimer = setInterval(() => {
    const m = process.memoryUsage();
    const toMb = (b) => `${(b / 1048576).toFixed(1)}MB`;
    console.log(`[Memory] rss=${toMb(m.rss)} heapUsed=${toMb(m.heapUsed)} heapTotal=${toMb(m.heapTotal)}`);
  }, 60 * 1000);
  if (typeof memTimer.unref === 'function') memTimer.unref();
}

// Global event-driven syncVersion broadcaster: automatically notifies subscribed SSE clients
// whenever a data-mutating POST/PUT/PATCH/DELETE request succeeds (2xx).
const { bump: bumpSyncScope } = require('./utils/syncVersion.util');
app.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const url = String(req.originalUrl || req.url || '').toLowerCase();
  if (
    url.includes('/telemetry') ||
    url.includes('/analytics/track') ||
    url.includes('/track-activity') ||
    url.includes('/track/unsubscribe') ||
    url.includes('/tracking-links') ||
    url.includes('/login') ||
    url.includes('/refresh') ||
    url.includes('/logout') ||
    url.includes('/offers/validate') ||
    url.includes('/checkout/validate') ||
    url.includes('/validate-eligibility') ||
    url.includes('/validate-quantity') ||
    url.includes('/validate-benchmark') ||
    url.includes('/validate-coupon') ||
    url.includes('/check-conflict') ||
    url.includes('/calculate') ||
    url.includes('/preview')
  ) {
    return next();
  }
  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    const scopes = new Set();
    const isMarketingRoute =
      url.includes('/marketing/') ||
      url.includes('/whatsapp') ||
      url.includes('/senders') ||
      url.includes('/purposes') ||
      url.includes('/platform-config') ||
      url.includes('/notifications-config');

    if (url.includes('/epc') || url.includes('/profile') || url.includes('/gst') || url.includes('/kyc') || url.includes('/signup') || url.includes('/role')) {
      scopes.add('epcs');
      scopes.add('kyc');
      scopes.add('accounts');
    }
    if (
      url.includes('/order') ||
      url.includes('/po-') ||
      url.includes('/po/') ||
      url.includes('/checkout') ||
      url.includes('/cart') ||
      url.includes('/dispatch') ||
      url.includes('/allocation') ||
      url.includes('/allocate') ||
      url.includes('/approval') ||
      url.includes('/milestone') ||
      url.includes('/payment-config')
    ) {
      scopes.add('orders');
      scopes.add('feature_flags');
    }
    if (
      url.includes('/po-') ||
      url.includes('/po/') ||
      url.includes('/pay-token') ||
      url.includes('/verify-epc-receipt') ||
      url.includes('/contract-otp') ||
      url.includes('/epc-po-payments') ||
      url.includes('/approval')
    ) {
      scopes.add('orders');
      scopes.add('quotes');
      scopes.add('accounts');
      scopes.add('notifications');
    }
    if (url.includes('/cart-lead') || url.includes('/cart/lead-event')) {
      scopes.add('cart_leads');
      scopes.add('leads');
    }
    if (url.includes('/quote') || url.includes('/po-quote') || url.includes('/estimat')) {
      scopes.add('quotes');
      scopes.add('orders');
      scopes.add('notifications');
      if (url.includes('/transactions/') || url.includes('/verify')) {
        scopes.add('accounts');
      }
    }
    if (url.includes('/lead') || url.includes('/bde') || url.includes('/reseller') || url.includes('/franchisee')) {
      scopes.add('leads');
      scopes.add('epcs');
      scopes.add('clusters');
    }
    if (url.includes('/funnel/')) {
      scopes.add('leads');
      scopes.add('orders');
      scopes.add('quotes');
      scopes.add('notifications');
    }
    if (
      url.includes('/warehouse') ||
      url.includes('/inventory') ||
      url.includes('/stock') ||
      url.includes('/inward') ||
      url.includes('/delivery') ||
      url.includes('/tracking/') ||
      url.includes('/stops/') ||
      url.includes('/pincode') ||
      url.includes('/geo') ||
      url.includes('/setup-location') ||
      url.includes('/route') ||
      url.includes('/fleet') ||
      url.includes('/3pl') ||
      url.includes('/boskit')
    ) {
      scopes.add('warehouses');
      scopes.add('kits');
      scopes.add('cluster_pricing');
      scopes.add('orders');
    }
    if (url.includes('/account') || url.includes('/payment') || url.includes('/invoice') || url.includes('/ledger')) {
      scopes.add('accounts');
      scopes.add('orders');
    }
    if (url.includes('/followup') || url.includes('/record-payment') || url.includes('/franchise-plans') || url.includes('/franchise-commissions')) {
      scopes.add('accounts');
      scopes.add('notifications');
      if (url.includes('/franchise-')) scopes.add('epcs');
    }
    if (
      url.includes('/margin') ||
      url.includes('/pric') ||
      url.includes('/moq') ||
      url.includes('/loose') ||
      url.includes('/bulk') ||
      url.includes('/commission') ||
      url.includes('/reseller-plan')
    ) {
      scopes.add('kits');
      scopes.add('variants');
      scopes.add('bos');
      scopes.add('cluster_pricing');
    }
    if (url.includes('/offer') || url.includes('/coupon')) scopes.add('coupons');
    if (isMarketingRoute || url.includes('/campaign') || url.includes('/automation') || url.includes('/segment') || url.includes('/email')) {
      scopes.add('campaigns');
      if (url.includes('/webhook')) {
        scopes.add('leads');
        scopes.add('notifications');
      }
    }
    if (url.includes('/trial-kit')) {
      scopes.add('kits');
      scopes.add('variants');
      scopes.add('cluster_pricing');
      scopes.add('orders');
      scopes.add('accounts');
      scopes.add('warehouses');
      scopes.add('quotes');
      scopes.add('leads');
      scopes.add('notifications');
    }
    if (
      url.includes('/kit') ||
      url.includes('/combo') ||
      url.includes('/combokit') ||
      url.includes('/best-seller') ||
      url.includes('/govt-tender') ||
      url.includes('/datasheet') ||
      url.includes('/product') ||
      (url.includes('/template') && !isMarketingRoute) ||
      url.includes('/brand') ||
      url.includes('/unit') ||
      url.includes('/industry')
    ) {
      scopes.add('kits');
      scopes.add('variants');
      scopes.add('cluster_pricing');
    }
    if (url.includes('/variant')) scopes.add('variants');
    if (url.includes('/bos')) scopes.add('bos');
    if (url.includes('/cluster')) {
      scopes.add('clusters');
      scopes.add('cluster_pricing');
    }
    if (url.includes('/website-content') || url.includes('/website-configurations')) {
      scopes.add('website_config');
    }
    if (url.includes('/feature-flag') || url.includes('/flag') || url.includes('/setting') || url.includes('/config')) {
      scopes.add('feature_flags');
      if (!isMarketingRoute) {
        scopes.add('kits');
        scopes.add('orders');
      }
    }
    if (url.includes('/notification') || url.includes('/knowledge')) {
      scopes.add('notifications');
      scopes.add('feature_flags');
    }
    if (url.includes('/archive') || url.includes('/manage-users')) {
      scopes.add('epcs');
      scopes.add('leads');
      scopes.add('accounts');
    }
    if (url.includes('/supplier-api/')) {
      scopes.add('suppliers');
      scopes.add('orders');
      scopes.add('warehouses');
      scopes.add('feature_flags');
    }
    // Catch-all for any other Admin Panel / Solar Shop mutation so no new route is ever missed
    if (scopes.size === 0 && (url.includes('/admin-api/') || url.includes('/api/admin/') || url.includes('/solarshop/'))) {
      scopes.add('kits');
      scopes.add('orders');
      scopes.add('feature_flags');
    }
    if (scopes.size > 0) {
      bumpSyncScope([...scopes]);
    }
  });
  next();
});

// 1. CMS Auth routes (Mounted across all aliases to ensure 100% path coverage)
const authRouter = require('./modules/cms-auth/routes/auth.route');
app.use('/auth-api', authRouter);
app.use('/api/auth-api', authRouter);
app.use('/admin-api/auth', authRouter);
app.use('/auth', authRouter);

// 2. Admin Panel routes
const adminRouter = express.Router();
adminRouter.use('/', require('./modules/admin-panel/routes/root.route'));
adminRouter.use('/customers', require('./modules/admin-panel/routes/customers.route'));
adminRouter.use('/panels', require('./modules/admin-panel/routes/panels.route'));
adminRouter.use('/departments', require('./modules/admin-panel/routes/departments.route'));
adminRouter.use('/geolocation', require('./modules/admin-panel/routes/geolocation.route'));
adminRouter.use('/warehouses', require('./modules/admin-panel/routes/warehouses.route'));
adminRouter.use('/3pl-vendors', require('./modules/admin-panel/routes/3pl_vendors.route'));
adminRouter.use('/roles', require('./modules/admin-panel/routes/roles.route'));
adminRouter.use('/modules', require('./modules/admin-panel/routes/modules.route'));
adminRouter.use('/tasks', require('./modules/admin-panel/routes/task.route'));
adminRouter.use('/cms/users', require('./modules/admin-panel/routes/cms.users.route'));
adminRouter.use('/manage-users/archived', require('./modules/admin-panel/routes/archive.management.route'));
adminRouter.use('/epcs', require('./modules/admin-panel/routes/epcs.route'));
adminRouter.use('/project-types', require('./modules/admin-panel/routes/project.types.route'));
adminRouter.use('/product-templates', require('./modules/admin-panel/routes/product.templates.route'));
adminRouter.use('/units', require('./modules/admin-panel/routes/units.route'));
adminRouter.use('/brand-manufacturer', require('./modules/admin-panel/routes/brand.manufacturer.route'));
adminRouter.use('/products', require('./modules/admin-panel/routes/products.route'));
adminRouter.use('/solar-kits', require('./modules/admin-panel/routes/solar_kits.route'));
adminRouter.use('/solarshop', require('./modules/admin-panel/routes/solarshop.route'));
adminRouter.use('/saas-products', require('./modules/admin-panel/routes/saas_products.route'));
adminRouter.use('/combo-kits', require('./modules/admin-panel/routes/combo_kits.route'));
adminRouter.use('/combo-kit-variants', require('./modules/admin-panel/routes/combo_kit_variants.route'));
adminRouter.use('/datasheet-settings', require('./modules/admin-panel/routes/datasheet_settings.route'));
adminRouter.use('/pincode-delivery-costs', require('./modules/admin-panel/routes/pincode_delivery_costs.route'));
adminRouter.use('/best-seller-configs', require('./modules/admin-panel/routes/best_seller_kits.route'));
adminRouter.use('/govt-tender-configs', require('./modules/admin-panel/routes/govt_tender_kits.route'));

adminRouter.use('/product-sku-prices', require('./modules/admin-panel/routes/product_sku_prices.route'));
adminRouter.use('/price-requests', require('./modules/admin-panel/routes/price_requests.route'));
adminRouter.use('/industry-types', require('./modules/admin-panel/routes/industry.types.route'));
adminRouter.use('/reseller-mgmt/types', require('./modules/admin-panel/routes/reseller.types.route'));
adminRouter.use('/reseller-mgmt/territories', require('./modules/admin-panel/routes/reseller.territory.route'));
adminRouter.use('/reseller-mgmt/product-auth', require('./modules/admin-panel/routes/reseller.prodauth.route'));
adminRouter.use('/reseller-mgmt/epc-buyers', require('./modules/admin-panel/routes/reseller.epc.route'));
adminRouter.use('/reseller-mgmt/orders', require('./modules/admin-panel/routes/reseller.orders.route'));
adminRouter.use('/reseller-mgmt/wallet', require('./modules/admin-panel/routes/reseller.wallet.route'));
adminRouter.use('/reseller-mgmt/plans', require('./modules/admin-panel/routes/reseller.plans.route'));
adminRouter.use('/resellers/plans', require('./modules/admin-panel/routes/reseller.plans.route'));

// ─── Store Management Module ──────────────────────────────────────────────────
adminRouter.use('/store-management/subtypes', require('./modules/admin-panel/routes/franchisee.subtypes.route'));
adminRouter.use('/reseller-mgmt/subtypes', require('./modules/admin-panel/routes/franchisee.subtypes.route'));
adminRouter.use('/store-management/onboarding', require('./modules/admin-panel/routes/store.management.onboarding.route'));
adminRouter.use('/reseller-mgmt/onboarding', require('./modules/admin-panel/routes/store.management.onboarding.route'));
adminRouter.use('/store-management/payments', require('./modules/admin-panel/routes/store.management.payment.route'));
adminRouter.use('/reseller-mgmt/payments', require('./modules/admin-panel/routes/store.management.payment.route'));
adminRouter.use('/store-management/bde', require('./modules/admin-panel/routes/store.management.bde.route'));
adminRouter.use('/reseller-mgmt/bde', require('./modules/admin-panel/routes/store.management.bde.route'));
adminRouter.use('/store-management/warehouses', require('./modules/admin-panel/routes/store.management.warehouse.route'));
adminRouter.use('/reseller-mgmt/warehouses', require('./modules/admin-panel/routes/store.management.warehouse.route'));
adminRouter.use('/reseller-mgmt/leads', require('./modules/admin-panel/routes/reseller.leads.route'));
adminRouter.use('/resellers/leads', require('./modules/admin-panel/routes/reseller.leads.route'));
adminRouter.use('/reseller-mgmt', require('./modules/admin-panel/routes/reseller.admin.route'));
adminRouter.use('/resellers', require('./modules/admin-panel/routes/reseller.admin.route'));
adminRouter.use('/reseller-mgmt/procurement', require('./modules/admin-panel/routes/reseller.procurement.route'));
adminRouter.use('/reseller-mgmt/pricing-rules', require('./modules/admin-panel/routes/reseller.pricing.route'));
adminRouter.use('/reseller-mgmt/analytics', require('./modules/admin-panel/routes/reseller.analytics.route'));
// Phase R1: Platform-wide settings (exclusivity policy, settlement config, activation requirements)
adminRouter.use('/reseller-mgmt/settings', require('./modules/admin-panel/routes/reseller.settings.route'));
adminRouter.use('/reseller-mgmt/franchise-form-fields', require('./modules/admin-panel/routes/franchise.form.fields.route'));
adminRouter.use('/franchise-form-fields', require('./modules/admin-panel/routes/franchise.form.fields.route'));
// Industry Content Management System
adminRouter.use('/industry-content', require('./modules/admin-panel/routes/industry.content.route'));
adminRouter.use('/industry-themes', require('./modules/admin-panel/routes/industry.theme.route'));
// Website Landing Pages Content Management System
adminRouter.use('/website-content', require('./modules/admin-panel/routes/website.content.route'));
adminRouter.use('/website-configurations', require('./modules/admin-panel/routes/website.content.route'));
adminRouter.use('/website-leads', require('./modules/admin-panel/routes/website.epc.lead.route'));

// ─── Phase FPO: Franchisee PO Ordering, Commission, Goal & Performance ───────
adminRouter.use('/franchisee/po-settings', require('./modules/admin-panel/routes/franchisee.po.settings.route'));
adminRouter.use('/franchisee/commission-rules', require('./modules/admin-panel/routes/franchisee.commission.rules.route'));
adminRouter.use('/franchisee/moq-rules', require('./modules/admin-panel/routes/franchisee.moq.rules.route'));
adminRouter.use('/franchisee/kit-targets', require('./modules/admin-panel/routes/franchisee.kit.targets.route'));
adminRouter.use('/franchisee/po', require('./modules/admin-panel/routes/franchisee.po.route'));
adminRouter.use('/franchisee/performance', require('./modules/admin-panel/routes/franchisee.performance.route'));
adminRouter.use('/franchisee/goals', require('./modules/admin-panel/routes/franchisee.goal.route'));

// ─── Phase BDE: SolarKits BDE Management System ──────────────────────────────
adminRouter.use('/bde-mgmt', require('./modules/admin-panel/routes/bde.admin.route'));
adminRouter.use('/bde', require('./modules/admin-panel/routes/bde.admin.route'));

// ─── Step 3: Franchisee Store Setup & Operations ─────────────────────────────
adminRouter.use('/store-setup', require('./modules/admin-panel/routes/store.setup.admin.route'));

// ─── Margin & Commission Settings Module ─────────────────────────────────────
adminRouter.use('/company/margin-goals', require('./modules/admin-panel/routes/company_margin_goals.route'));

// ─── Service Ticket / Kit Item Replacement Module ─────────────────────────────
adminRouter.use('/service-tickets', require('./modules/admin-panel/routes/service_ticket.admin.route'));

// ─── EPC Quotation Management Settings ─────────────────────────────────────
adminRouter.use('/quote-settings', require('./modules/admin-panel/routes/admin.quote.settings.route'));

// ─── Know My Margin (KMM) Estimator & BOM Settings ───────────────────────────
adminRouter.use('/estimator', require('./modules/admin-panel/routes/estimator.admin.route'));
adminRouter.use('/project-boms', require('./modules/admin-panel/routes/estimator.admin.route'));

// ─── Delivery Management & Route Consolidation System ─────────────────────────
adminRouter.use('/delivery-management', require('./modules/admin-panel/routes/delivery.management.route'));

// ─── Warehouse Panel routes accessible via Admin API ─────────────────────────
adminRouter.use('/warehouse', require('./modules/warehouse-panel/routes/warehouse.route'));

// ─── Core Accounting Module (Dynamic Heads, Vouchers, Ledgers & Statements) ───
adminRouter.use('/accounts/accounting', require('./modules/account-panel/routes/accounting.module.route'));
adminRouter.use('/accounting', require('./modules/account-panel/routes/accounting.module.route'));
adminRouter.use('/accounts/gst', require('./modules/account-panel/routes/gst.module.route'));
adminRouter.use('/gst', require('./modules/account-panel/routes/gst.module.route'));
adminRouter.use('/accounts/compliance', require('./modules/account-panel/routes/compliance.module.route'));
adminRouter.use('/compliance', require('./modules/account-panel/routes/compliance.module.route'));
adminRouter.use('/accounts/expenses', require('./modules/account-panel/routes/expense.module.route'));
adminRouter.use('/expenses', require('./modules/account-panel/routes/expense.module.route'));
adminRouter.use('/accounts/warehouse-finance', require('./modules/account-panel/routes/warehouse_finance.module.route'));
adminRouter.use('/warehouse-finance', require('./modules/account-panel/routes/warehouse_finance.module.route'));
adminRouter.use('/accounts/executive-finance', require('./modules/account-panel/routes/executive.module.route'));
adminRouter.use('/executive-finance', require('./modules/account-panel/routes/executive.module.route'));

// ─── Admin Notification System & Real-Time Stream ────────────────────────────
adminRouter.use('/notifications', require('./modules/admin-panel/routes/admin.notifications.route'));

// ─── Region-wise Payment Gateway Configuration & Order Processing ─────────
adminRouter.use('/payment-config', require('./modules/admin-panel/routes/region.payment.config.route'));

// ─── Product-Wise Payment Milestone Configuration & Checkout Resolution ───
adminRouter.use('/payment-milestones', require('./modules/admin-panel/routes/product.payment.milestones.route'));

// ─── Order Stages & Turnaround Time (TAT) Configuration ──────────────────
{
  const tatRouter = express.Router();
  const check_auth = require('./modules/admin-panel/middlewares/check.auth');
  const pmHandler = require('./modules/admin-panel/controller/product.payment.milestones.handler');

  tatRouter.get('/', check_auth, pmHandler.get_order_stages_tat);
  tatRouter.put('/', check_auth, pmHandler.update_order_stages_tat);
  tatRouter.post('/', check_auth, pmHandler.update_order_stages_tat);
  tatRouter.get('/stages-tat', check_auth, pmHandler.get_order_stages_tat);
  tatRouter.put('/stages-tat', check_auth, pmHandler.update_order_stages_tat);

  adminRouter.use('/order-stages-tat', tatRouter);
  adminRouter.use('/order-overdue-settings', tatRouter);
}

// ─── Centralized Order & Stage Approval Workflow Engine ───────────────────────
adminRouter.use('/order-approvals', require('./modules/admin-panel/routes/order.approval.route'));
adminRouter.use('/epc-types', require('./modules/admin-panel/routes/epc.types.route'));
adminRouter.use('/business-profiles', require('./modules/admin-panel/routes/business.profiles.route'));
adminRouter.use('/operations-dashboard', require('./modules/admin-panel/routes/operations.dashboard.route'));
adminRouter.use('/store-dashboard', require('./modules/admin-panel/routes/store.dashboard.route'));
adminRouter.use('/epc-analytics', require('./modules/admin-panel/routes/epc.analytics.route'));
adminRouter.use('/main-dashboard', require('./modules/admin-panel/routes/main.dashboard.route'));
adminRouter.use('/knowledge-center', require('./modules/solarshop-india/routes/v1.routes/knowledge_center.route'));

// ─── Franchisee Cluster & Business Model Module ───
adminRouter.use('/franchise-clusters', require('./modules/admin-panel/routes/franchisee.cluster.route'));

// ─── Dynamic Invoice & Delivery Order (DO) Settings ────────────────────────
adminRouter.use('/invoice-do-settings', require('./modules/admin-panel/routes/invoice.do.settings.route'));
// ─── Dynamic Delivery Documents Settings & Dual Verification (OTP + Manual Photo) ───
adminRouter.use('/delivery-document-settings', require('./modules/admin-panel/routes/delivery.document.settings.route'));
adminRouter.use('/registers', require('./modules/account-panel/routes/registers.route'));

// ─── SOLARKITS: Trial Kit Management Module ───
adminRouter.use('/trial-kits', require('./modules/admin-panel/routes/trial_kits.admin.route'));


// ─── SOLARKITS: Email & WhatsApp Marketing & Campaign Automation Engine ───
const marketingRouter = require('./modules/admin-panel/marketing/routes/marketing.route');
adminRouter.use('/marketing', marketingRouter);
app.use('/api/admin/marketing', marketingRouter);
adminRouter.use('/telemetry', require('./modules/admin-panel/marketing/routes/webTelemetry.route'));

// ─── SOLARKITS: Lead Marketing & Multi-Segment Attribution Panel ───
const leadMarketingRouter = require('./modules/admin-panel/lead-marketing/routes/leadMarketing.route');
adminRouter.use('/lead-marketing', leadMarketingRouter);
app.use('/api/admin/lead-marketing', leadMarketingRouter);
try {
  const { initScheduler } = require('./modules/admin-panel/marketing/services/scheduler.service');
  initScheduler();
} catch (schedErr) {
  console.warn('⚠️ Marketing scheduler startup notice:', schedErr.message);
}

// ─── SOLARKITS: Central Email Management & Monitoring Engine ───
const emailManagementRouter = require('./modules/admin-panel/email-management/routes/emailManagement.routes');
adminRouter.use('/email-management', emailManagementRouter);
app.use('/api/admin/email-management', emailManagementRouter);
app.use('/api/email-management', emailManagementRouter);

// ─── SOLARKITS: SEO Management Panel & SSR Blogs ───
const seoRouter = require('./modules/admin-panel/seo/routes/seo.route');
const blogPublicRouter = require('./modules/admin-panel/seo/routes/blog.public.route');
const blogController = require('./modules/admin-panel/seo/controllers/seo.blog.controller');
adminRouter.use('/seo', seoRouter);
app.use('/api/admin/seo', seoRouter);
app.use('/seo-api', seoRouter);
app.use('/api/seo', seoRouter);
app.use('/api/public/blogs', blogPublicRouter);
app.use('/api/india/v1/blogs', blogPublicRouter);
app.use('/api/blogs', blogPublicRouter);
app.get('/blog-sitemap.xml', blogController.serveBlogSitemapXml);
app.use('/blog/assets', express.static(path.join(__dirname, 'modules/admin-panel/seo/assets'), { maxAge: '7d' }));
app.get('/blog', blogController.serveBlogIndexHtml);
app.get('/blog/:slug', blogController.serveBlogDetailHtml);
try {
  const { initSeoSyncScheduler } = require('./modules/admin-panel/seo/services/seoSyncScheduler.service');
  initSeoSyncScheduler();
} catch (seoSchedErr) {
  console.warn('⚠️ SEO sync scheduler notice:', seoSchedErr.message);
}

// ─── SOLARKITS: HR Settings (Temporary In-Charge) ───
adminRouter.use('/hr-settings', require('./modules/admin-panel/routes/hr_settings.route'));



// Mount specific /api/india/v1, /api/v1, and /api/boskit/v1 prefixes BEFORE /api adminRouter
// so store/EPC/BOSKIT requests do not walk ~150 admin route layers.
app.use('/api/india/v1/business-profiles', require('./modules/admin-panel/routes/business.profiles.route'));
app.use('/india/v1/business-profiles', require('./modules/admin-panel/routes/business.profiles.route'));
app.use('/api/india/v1/reseller/leads/form-config', require('./modules/admin-panel/controller/franchise.form.fields.handler').get_public_franchise_form_fields);
app.use('/india/v1/reseller/leads/form-config', require('./modules/admin-panel/controller/franchise.form.fields.handler').get_public_franchise_form_fields);
app.use('/api/india/v1/website-leads', require('./modules/admin-panel/routes/website.epc.lead.route'));
app.use('/india/v1/website-leads', require('./modules/admin-panel/routes/website.epc.lead.route'));
app.use('/api/website-leads', require('./modules/admin-panel/routes/website.epc.lead.route'));
app.use('/api/india/v1/shop/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.epc.route'));
app.use('/api/v1/shop/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.epc.route'));
app.use('/india/v1/shop/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.epc.route'));
app.use('/api/shop/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.epc.route'));
app.use('/api/india/v1', require('./modules/solarshop-india/routes/v1.routes'));
app.use('/api/v1', require('./modules/solarshop-india/routes/v1.routes'));
app.use('/india/v1', require('./modules/solarshop-india/routes/v1.routes'));

const boskitModule = require('./modules/boskit/index');
app.use('/api/boskit/v1', boskitModule);

app.use('/admin-api', adminRouter);
app.use('/api', adminRouter);
app.use('/api/admin-api', adminRouter);
app.use('/admin-api/boskit/v1', boskitModule);

// 3. Developer Panel routes
const developerRouter = express.Router();
developerRouter.use('/', require('./modules/developer-panel/routes/root.route'));
developerRouter.use('/panels', require('./modules/developer-panel/routes/user_panels.route'));
developerRouter.use('/dashboard', require('./modules/developer-panel/routes/dashboard.route'));
developerRouter.use('/modules', require('./modules/developer-panel/routes/modules.route'));
app.use('/developer-api', developerRouter);

// 4. Operation Management Panel routes
const opRouter = express.Router();
opRouter.use('/', require('./modules/operation-management/routes/root.route'));
app.use('/operation-management-api', opRouter);

// 5. Warehouse Panel routes
const warehouseRouter = express.Router();
warehouseRouter.use('/trial-kits', require('./modules/admin-panel/routes/trial_kits.admin.route'));
warehouseRouter.use('/', require('./modules/warehouse-panel/routes/root.route'));
warehouseRouter.use('/auth', require('./modules/warehouse-panel/routes/auth.route'));
warehouseRouter.use('/warehouse', require('./modules/warehouse-panel/routes/warehouse.route'));
warehouseRouter.use('/', require('./modules/warehouse-panel/routes/warehouse.route'));
app.use('/warehouse-api', warehouseRouter);

// 6. Account Panel routes
const accountRouter = express.Router();
accountRouter.use('/trial-kits', require('./modules/admin-panel/routes/trial_kits.admin.route'));
accountRouter.use('/franchise-clusters', require('./modules/admin-panel/routes/franchisee.cluster.route'));
accountRouter.use('/', require('./modules/account-panel/routes/root.route'));
app.use('/account-api', accountRouter);

// 7.1 BDE Self-Service Portal routes
app.use('/api/bde/v1/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.bde.route'));
app.use('/api/bde/trial-kits', require('./modules/solarshop-india/routes/v1.routes/trial_kit.bde.route'));
app.use('/api/bde/v1', require('./modules/solarshop-india/routes/v1.routes/bde.portal.route'));
app.use('/api/bde', require('./modules/solarshop-india/routes/v1.routes/bde.portal.route'));

// 10. BOSKIT Platform routes (mounted above /api adminRouter)

// 8. Supplier Panel routes
const supplierRouter = express.Router();
supplierRouter.use('/auth', require('./modules/supplier-panel/routes/auth.route'));
supplierRouter.use('/supplier', require('./modules/supplier-panel/routes/supplier.route'));
supplierRouter.use('/plans', require('./modules/supplier-panel/routes/plans.route'));
supplierRouter.use('/admin', require('./modules/supplier-panel/routes/admin.route'));
supplierRouter.use('/admin/mgmt', require('./modules/supplier-panel/routes/supplier_mgmt.route'));
supplierRouter.use('/admin/mgmt', require('./modules/supplier-panel/routes/plan_a_ext.route'));
// Public QR Scan lookup & front-end service ticket submission (Plan A — Section 9C)
const rateLimit = require('express-rate-limit');
const qrLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many QR lookup requests. Please try again in a few minutes.' }
});
const qrTicketLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many service ticket submissions from this network. Please try again later.' }
});
const planAExtCtrl = require('./modules/supplier-panel/controller/plan_a_ext.handler');
supplierRouter.get('/public/qr/:qrCode', qrLookupLimiter, planAExtCtrl.publicLookupQr);
supplierRouter.post('/public/qr/:qrCode/ticket', qrTicketLimiter, planAExtCtrl.publicRaiseQrTicket);
app.use('/supplier-api', supplierRouter);


// 11. ICICI Bank E-Collection Webhooks & Real-Time Stream
const iciciEcollectionRouter = require('./modules/icici-ecollection/routes/iciciEcollection.route');
app.use('/api/v1/payments/icici', iciciEcollectionRouter);
app.use('/api/icici/payment', iciciEcollectionRouter);
app.use('/admin-api/payments/icici', iciciEcollectionRouter);
app.use('/account-api/payments/icici', iciciEcollectionRouter);
app.use('/admin-api/api/v1/payments/icici', iciciEcollectionRouter);
app.use('/account-api/api/v1/payments/icici', iciciEcollectionRouter);

// Initialize Schedulers / Cron routines
require('./modules/solarshop-india/utils/scheduler');
require('./modules/warehouse-panel/utils/scheduler');
try {
  const { initOfferNotificationScheduler } = require('./modules/admin-panel/services/offer.notification.scheduler');
  initOfferNotificationScheduler();
} catch (offerSchedErr) {
  console.warn('⚠️ Offer notification scheduler notice:', offerSchedErr.message);
}

// Automated Supplier / OEM TAT Check Cron (every 2 hours, dynamically gated by Overall Settings)
try {
  const cron = require('node-cron');
  const { runTatChecks } = require('./modules/supplier-panel/services/tatAlertRunner.service');
  const SupplierOverallSettings = require('./modules/supplier-panel/models/management/supplier_overall_settings.schema');
  cron.schedule('0 */2 * * *', async () => {
    try {
      const cfg = await SupplierOverallSettings.findOne({ config_key: 'GLOBAL' }).lean();
      if (cfg && cfg.tat_cron_enabled === false) return;
      const result = await runTatChecks();
      console.log(`[TAT Cron] checked_pos=${result.checked_pos} checked_tickets=${result.checked_tickets} alerts=${result.alerts_emitted}`);
    } catch (e) {
      console.warn('[TAT Cron] notice:', e?.message || e);
    }
  });
} catch (tatCronErr) {
  console.warn('⚠️ Supplier TAT cron notice:', tatCronErr.message);
}

// Global Error Handler (catches JSON parse errors, CORS, and unhandled exceptions)
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ success: false, message: 'Invalid JSON payload' });
  }
  console.error('❌ Server error:', err.message || err);
  return res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error'
  });
});

// Process-level safety guards & graceful shutdown
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

const gracefulShutdown = (signal, exitCode = 0) => {
  console.log(`[Shutdown] Received ${signal}. Closing HTTP server and DB connections...`);
  try {
    const emailQueueService = require('./modules/admin-panel/marketing/services/emailQueue.service');
    if (emailQueueService && typeof emailQueueService.requestShutdown === 'function') {
      emailQueueService.requestShutdown();
    }
  } catch (_) {}
  const forceTimer = setTimeout(() => {
    console.error('[Shutdown] Forced exit after 10s timeout');
    process.exit(exitCode || 1);
  }, 10000);
  if (typeof forceTimer.unref === 'function') forceTimer.unref();

  try {
    if (typeof server !== 'undefined' && server && typeof server.close === 'function') {
      server.close(async () => {
        try {
          await mongoose.disconnect();
        } catch (_) { }
        process.exit(exitCode);
      });
    } else {
      process.exit(exitCode);
    }
  } catch (_) {
    process.exit(exitCode || 1);
  }
};

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception thrown:', err);
  gracefulShutdown('uncaughtException', 1);
});

process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));

// Start Express unified server
const server = app.listen(port, '0.0.0.0', () => {
  const queueTarget = process.env.REDIS_URL || (process.env.REDIS_HOST ? `${process.env.REDIS_HOST}:${process.env.REDIS_PORT || 6379}` : 'In-Memory');
  console.log(`[Server]    Listening on ${ipv4}:${port}`);
  console.log(`[Queue]     Marketing email queue ready (${queueTarget})`);
  console.log('[Scheduler] Active: marketing campaigns, inventory reservations, warehouse auto-submit');

  // Sequential non-blocking cache warm-up (wait until MongoDB is connected to avoid 30s buffering timeouts)
  let warmupStarted = false;
  const runWarmup = async () => {
    if (warmupStarted) return;
    warmupStarted = true;
    const t0 = Date.now();
    try {
      const { warmAudienceSnapshots } = require('./modules/admin-panel/marketing/services/audience.service');
      const { warmMarketingCaches, warmLeadSourcesCache } = require('./modules/admin-panel/marketing/controllers/marketing.controller');
      await warmMarketingCaches().catch((err) => console.warn('[MarketingWarmup] warmMarketingCaches failed:', err?.message || err));
      await warmLeadSourcesCache().catch((err) => console.warn('[MarketingWarmup] warmLeadSourcesCache failed:', err?.message || err));
      await warmAudienceSnapshots().catch((err) => console.warn('[MarketingWarmup] warmAudienceSnapshots failed:', err?.message || err));
      console.log(`⚡ [MarketingWarmup] Caches warmed sequentially in ${Date.now() - t0}ms`);
    } catch (err) {
      console.warn('[MarketingWarmup] Error:', err?.message || err);
    }
  };

  if (mongoose.connection.readyState === 1) {
    const warmTimer = setTimeout(runWarmup, 1000);
    if (typeof warmTimer.unref === 'function') warmTimer.unref();
  } else {
    console.log('[MarketingWarmup] Waiting for MongoDB connection before warming caches...');
    mongoose.connection.once('connected', () => {
      const warmTimer = setTimeout(runWarmup, 500);
      if (typeof warmTimer.unref === 'function') warmTimer.unref();
    });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ Port ${port} is already in use by another running process.`);
    console.error(`💡 Tip: Check task manager or kill previous node instance occupying port ${port}.`);
    process.exit(1);
  } else {
    console.error(`❌ Server error:`, err);
  }
});

