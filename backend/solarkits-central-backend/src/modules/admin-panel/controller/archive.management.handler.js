const mongoose = require('mongoose');
const {
  EpcAccount,
  EpcOrder,
  FpoOrder,
  BDEProfile,
  Reseller,
  BDELead,
  EPCLead,
  EpcSignupRequest,
  ArchiveRequest,
} = require('../models/india_solarshop_db');
const { EpcCompany, EpcCompanyGst } = require('../models/india_core_db');
const { CmsUser } = require('../models/user_db');
const Supplier = require('../../supplier-panel/models/supplier.schema');
const LeadMaster = require('../lead-marketing/models/LeadMaster.schema');
const { MarketingCampaign } = require('../marketing/models');
const { buildArchiveUpdate, buildRestoreUpdate } = require('../../../utils/archiveFilter');

// Lazily resolve BOSKIT models if registered on mongoose
const getBoskitDealer = () => {
  try { return require('../../boskit/models/boskit_dealers.schema'); } catch { return null; }
};
const getBoskitDistributor = () => {
  try { return require('../../boskit/models/boskit_distributors.schema'); } catch { return null; }
};

const ENTITY_CONFIG = {
  epc_account: {
    label: 'EPC Account',
    getModel: () => EpcAccount,
    nameField: 'name',
    emailField: 'email',
    phoneField: 'whatsapp',
    hasIsActive: true,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  epc_company: {
    label: 'EPC Directory',
    getModel: () => EpcCompany,
    nameField: 'name',
    emailField: 'email',
    phoneField: 'mobile_number',
    hasIsActive: false,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  bde: {
    label: 'BDE',
    getModel: () => BDEProfile,
    nameField: 'full_name',
    emailField: 'email',
    phoneField: 'mobile_number',
    hasIsActive: false,
    hasTokenVersion: true,
    statusField: 'status',
    activeStatus: 'active',
    inactiveStatus: 'inactive',
  },
  reseller: {
    label: 'Franchisee / Reseller',
    getModel: () => Reseller,
    nameField: 'business_name',
    emailField: 'email',
    phoneField: 'mobile',
    hasIsActive: true,
    hasTokenVersion: true,
    statusField: 'activation_status',
    activeStatus: 'active',
    inactiveStatus: 'suspended',
  },
  cms_user: {
    label: 'Staff / Admin User',
    getModel: () => CmsUser,
    nameField: 'name',
    emailField: 'email',
    phoneField: 'phone',
    hasIsActive: true,
    hasTokenVersion: true,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  supplier: {
    label: 'Supplier',
    getModel: () => Supplier,
    nameField: 'company_name',
    emailField: 'email',
    phoneField: 'phone',
    hasIsActive: true,
    hasTokenVersion: true,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  boskit_dealer: {
    label: 'BOSKIT Dealer',
    getModel: getBoskitDealer,
    nameField: 'business_name',
    emailField: 'email',
    phoneField: 'mobile',
    hasIsActive: false,
    hasTokenVersion: true,
    statusField: 'activation_status',
    activeStatus: 'active',
    inactiveStatus: 'deactivated',
  },
  boskit_distributor: {
    label: 'BOSKIT Distributor',
    getModel: getBoskitDistributor,
    nameField: 'business_name',
    emailField: 'email',
    phoneField: 'mobile',
    hasIsActive: true,
    hasTokenVersion: true,
    statusField: 'activation_status',
    activeStatus: 'active',
    inactiveStatus: 'deactivated',
  },
  bde_lead: {
    label: 'Franchisee Lead',
    getModel: () => BDELead,
    nameField: 'company_name',
    emailField: 'email',
    phoneField: 'mobile_number',
    hasIsActive: false,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  epc_lead: {
    label: 'EPC Lead',
    getModel: () => EPCLead,
    nameField: 'company_name',
    emailField: 'email',
    phoneField: 'mobile_number',
    hasIsActive: false,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  marketing_lead: {
    label: 'Marketing Lead',
    getModel: () => LeadMaster,
    nameField: 'company_name',
    emailField: 'email',
    phoneField: 'mobile_number',
    hasIsActive: true,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
  marketing_campaign: {
    label: 'Marketing Campaign',
    getModel: () => MarketingCampaign,
    nameField: 'campaign_name',
    emailField: 'owner_email',
    phoneField: null,
    hasIsActive: false,
    hasTokenVersion: false,
    statusField: null,
    activeStatus: null,
    inactiveStatus: null,
  },
};

function normalizeArchivedDoc(doc, entityType, cfg) {
  const name = doc[cfg.nameField] || doc.name || doc.full_name || doc.business_name || doc.company_name || 'N/A';
  const email = (cfg.emailField ? doc[cfg.emailField] : null) || doc.email || '—';
  const phone = (cfg.phoneField ? doc[cfg.phoneField] : null) || (entityType === 'marketing_campaign' ? (doc.campaign_code || '—') : (doc.whatsapp || doc.mobile || doc.mobile_number || doc.phone || '—'));
  const gstin = doc.gstin || doc.gst_number || '—';
  const state = entityType === 'marketing_campaign'
    ? (doc.panel === 'lead_marketing' ? 'Lead Marketing' : 'EPC Marketing')
    : (doc.state_name || doc.shop_address?.state_name || '—');
  const district = entityType === 'marketing_campaign'
    ? (doc.status || 'completed').toUpperCase()
    : (doc.district_name || doc.shop_address?.district_name || '—');

  return {
    _id: doc._id,
    id: String(doc._id),
    entity_type: entityType,
    entity_label: cfg.label,
    name,
    email,
    phone,
    gstin,
    state_name: state,
    district_name: district,
    epc_type: doc.epc_type || doc.onboarding_source || null,
    archived_at: doc.archived_at || doc.updated_at || null,
    archived_by: doc.archived_by || null,
    archived_by_type: doc.archived_by_type || null,
    archived_by_name: doc.archived_by_name || 'System / Admin',
    archive_reason: doc.archive_reason || 'No reason provided',
    created_at: doc.created_at || null,
  };
}

/**
 * GET /admin-api/manage-users/archived
 * Lists archived records across all supported user/EPC types.
 */
exports.list_archived_entities = async (req, res) => {
  try {
    const {
      entity_type = 'all',
      search = '',
      from_date = '',
      to_date = '',
      page = 1,
      limit = 25,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));

    const typesToQuery = entity_type && entity_type !== 'all' && ENTITY_CONFIG[entity_type]
      ? [entity_type]
      : Object.keys(ENTITY_CONFIG);

    const baseQuery = { is_archived: true };
    if (from_date || to_date) {
      baseQuery.archived_at = {};
      if (from_date) baseQuery.archived_at.$gte = new Date(from_date);
      if (to_date) {
        const end = new Date(to_date);
        end.setHours(23, 59, 59, 999);
        baseQuery.archived_at.$lte = end;
      }
    }

    const countsByType = {};
    let combined = [];

    await Promise.all(
      Object.keys(ENTITY_CONFIG).map(async (typeKey) => {
        const cfg = ENTITY_CONFIG[typeKey];
        const Model = cfg.getModel();
        if (!Model) {
          countsByType[typeKey] = 0;
          return;
        }
        const count = await Model.countDocuments({ is_archived: true });
        countsByType[typeKey] = count;

        if (!typesToQuery.includes(typeKey)) return;

        const q = { ...baseQuery };
        if (search && search.trim()) {
          const rx = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          q.$or = [
            { [cfg.nameField]: rx },
            { [cfg.emailField]: rx },
            { [cfg.phoneField]: rx },
            { gstin: rx },
            { gst_number: rx },
            { archive_reason: rx },
          ];
        }

        const docs = await Model.find(q)
          .select('-password_hash -passcode -token')
          .sort({ archived_at: -1, _id: -1 })
          .limit(500)
          .lean();

        for (const doc of docs) {
          combined.push(normalizeArchivedDoc(doc, typeKey, cfg));
        }
      })
    );

    combined.sort((a, b) => new Date(b.archived_at || 0) - new Date(a.archived_at || 0));

    const total = combined.length;
    const totalAllArchived = Object.values(countsByType).reduce((acc, c) => acc + c, 0);
    const startIdx = (pageNum - 1) * limitNum;
    const items = combined.slice(startIdx, startIdx + limitNum);

    return res.status(200).json({
      status: 'success',
      data: {
        items,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          total_pages: Math.max(1, Math.ceil(total / limitNum)),
        },
        counts_by_type: countsByType,
        total_all_archived: totalAllArchived,
      },
    });
  } catch (error) {
    console.error('[list_archived_entities Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to list archived records' });
  }
};

/**
 * GET /admin-api/manage-users/archived/:entityType/:id
 * Returns full recovery & printable details for a specific archived record.
 */
exports.get_archived_entity_detail = async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const cfg = ENTITY_CONFIG[entityType];
    if (!cfg) {
      return res.status(400).json({ status: 'error', message: `Unsupported entity type: ${entityType}` });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid record ID' });
    }

    const Model = cfg.getModel();
    const doc = await Model.findById(id).select('-password_hash -passcode -token').lean();
    if (!doc) {
      return res.status(404).json({ status: 'error', message: 'Record not found' });
    }

    let orderSummary = null;
    let onboardedBy = {};

    if (entityType === 'epc_account') {
      const [orderAgg, bdeDoc, resellerDoc] = await Promise.all([
        EpcOrder.aggregate([
          { $match: { epc_id: new mongoose.Types.ObjectId(id), order_status: { $ne: 'cancelled' } } },
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              total_paise: { $sum: { $ifNull: ['$grand_total_paise', 0] } },
            },
          },
        ]),
        doc.onboarded_by_bde_id ? BDEProfile.findById(doc.onboarded_by_bde_id).select('full_name bde_id email mobile_number').lean() : null,
        (doc.primary_reseller_id || doc.onboarded_by_reseller_id)
          ? Reseller.findById(doc.primary_reseller_id || doc.onboarded_by_reseller_id).select('business_name email mobile').lean()
          : null,
      ]);
      orderSummary = {
        total_orders: orderAgg[0]?.count || 0,
        total_order_value_inr: Math.round((orderAgg[0]?.total_paise || 0) / 100),
      };
      onboardedBy = { bde: bdeDoc, reseller: resellerDoc };
    } else if (entityType === 'reseller') {
      const [fpoAgg, epcCount, bdeDoc] = await Promise.all([
        FpoOrder.aggregate([
          { $match: { reseller_id: new mongoose.Types.ObjectId(id), deleted_at: null } },
          { $group: { _id: null, count: { $sum: 1 }, total_amount: { $sum: { $ifNull: ['$total_amount', 0] } } } },
        ]),
        EpcAccount.countDocuments({
          $or: [{ primary_reseller_id: id }, { onboarded_by_reseller_id: id }],
          deleted_at: null,
        }),
        doc.bde_id ? BDEProfile.findById(doc.bde_id).select('full_name bde_id email mobile_number').lean() : null,
      ]);
      orderSummary = {
        total_fpo_orders: fpoAgg[0]?.count || 0,
        total_fpo_value_inr: fpoAgg[0]?.total_amount || 0,
        epc_buyers_count: epcCount,
      };
      onboardedBy = { bde: bdeDoc };
    } else if (entityType === 'bde') {
      const [epcCount, resellerCount] = await Promise.all([
        EpcAccount.countDocuments({ onboarded_by_bde_id: id, deleted_at: null }),
        Reseller.countDocuments({ bde_id: id, deleted_at: null }),
      ]);
      orderSummary = {
        epcs_onboarded: epcCount,
        franchisees_managed: resellerCount,
      };
    }

    return res.status(200).json({
      status: 'success',
      data: {
        summary: normalizeArchivedDoc(doc, entityType, cfg),
        profile: doc,
        order_summary: orderSummary,
        onboarded_by: onboardedBy,
      },
    });
  } catch (error) {
    console.error('[get_archived_entity_detail Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to fetch archived detail' });
  }
};

/**
 * POST /admin-api/manage-users/archived/archive/:entityType/:id
 * Archives an active user / EPC / BDE / Reseller / Supplier / Dealer / Distributor.
 */
exports.archive_entity = async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const { reason } = req.body || {};
    const cfg = ENTITY_CONFIG[entityType];
    if (!cfg) {
      return res.status(400).json({ status: 'error', message: `Unsupported entity type: ${entityType}` });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid record ID' });
    }

    const Model = cfg.getModel();
    const doc = await Model.findById(id).lean();
    if (!doc) {
      return res.status(404).json({ status: 'error', message: `${cfg.label} not found` });
    }
    if (entityType === 'cms_user' && String(doc.email || '').toLowerCase() === 'ravi@sunnovative.com') {
      return res.status(403).json({ status: 'error', message: 'System or protected admin accounts cannot be archived.' });
    }
    if (entityType === 'cms_user' && String(doc._id) === String(req.user?.id)) {
      return res.status(400).json({ status: 'error', message: 'You cannot archive your own active session.' });
    }
    if (entityType === 'marketing_campaign' && ['running', 'scheduled'].includes(String(doc.status || '').toLowerCase())) {
      return res.status(400).json({ status: 'error', message: 'Running or scheduled campaigns cannot be archived. Pause or stop the campaign first.' });
    }

    let actorName = 'Admin';
    if (req.user?.id) {
      const adminUser = await CmsUser.findById(req.user.id).select('name email').lean();
      if (adminUser) actorName = adminUser.name || adminUser.email || 'Admin';
    }

    const update = buildArchiveUpdate({
      actorId: req.user?.id || null,
      actorType: 'cms_user',
      actorName,
      reason: reason || 'Archived by Admin',
      hasIsActive: cfg.hasIsActive,
      hasTokenVersion: cfg.hasTokenVersion,
      statusField: cfg.statusField,
      inactiveStatus: cfg.inactiveStatus,
    });

    await Model.updateOne({ _id: id }, update);
    try {
      const { invalidateDashboardCaches } = require('./main.dashboard.controller');
      if (typeof invalidateDashboardCaches === 'function') invalidateDashboardCaches();
    } catch (_) {}
    if (entityType === 'marketing_campaign') {
      try {
        const mktCtrl = require('../marketing/controllers/marketing.controller');
        if (typeof mktCtrl.flushMarketingCampaignCaches === 'function') mktCtrl.flushMarketingCampaignCaches();
      } catch (_) {}
    }

    return res.status(200).json({
      status: 'success',
      message: `${cfg.label} archived successfully. Account is now inactive and excluded from all panels and dashboards.`,
    });
  } catch (error) {
    console.error('[archive_entity Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to archive record' });
  }
};

/**
 * POST /admin-api/manage-users/archived/restore/:entityType/:id
 * Restores an archived user / EPC back to active status.
 */
exports.restore_entity = async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const cfg = ENTITY_CONFIG[entityType];
    if (!cfg) {
      return res.status(400).json({ status: 'error', message: `Unsupported entity type: ${entityType}` });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid record ID' });
    }

    const Model = cfg.getModel();
    const doc = await Model.findById(id).lean();
    if (!doc) {
      return res.status(404).json({ status: 'error', message: `${cfg.label} not found` });
    }

    const update = buildRestoreUpdate({
      hasIsActive: cfg.hasIsActive,
      statusField: cfg.statusField,
      activeStatus: cfg.activeStatus,
    });

    await Model.updateOne({ _id: id }, update);
    try {
      const { invalidateDashboardCaches } = require('./main.dashboard.controller');
      if (typeof invalidateDashboardCaches === 'function') invalidateDashboardCaches();
    } catch (_) {}
    if (entityType === 'marketing_campaign') {
      try {
        const mktCtrl = require('../marketing/controllers/marketing.controller');
        if (typeof mktCtrl.flushMarketingCampaignCaches === 'function') mktCtrl.flushMarketingCampaignCaches();
      } catch (_) {}
    }

    return res.status(200).json({
      status: 'success',
      message: `${cfg.label} restored and re-activated successfully.`,
    });
  } catch (error) {
    console.error('[restore_entity Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to restore record' });
  }
};

/**
 * DELETE /admin-api/manage-users/archived/permanent/:entityType/:id
 * Admin-only permanent deletion of an archived record.
 */
exports.permanent_delete_entity = async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const cfg = ENTITY_CONFIG[entityType];
    if (!cfg) {
      return res.status(400).json({ status: 'error', message: `Unsupported entity type: ${entityType}` });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid record ID' });
    }

    // Strictly verify Admin role from check_auth context
    if (!req.user || !req.user.id) {
      return res.status(403).json({ status: 'error', message: 'Only authenticated Admin users can permanently delete records.' });
    }

    const Model = cfg.getModel();
    const doc = await Model.findById(id).lean();
    if (!doc) {
      return res.status(404).json({ status: 'error', message: `${cfg.label} not found` });
    }
    if (!doc.is_archived) {
      return res.status(400).json({ status: 'error', message: 'Only archived records can be permanently deleted. Please archive it first.' });
    }
    if (entityType === 'cms_user' && String(doc.email || '').toLowerCase() === 'ravi@sunnovative.com') {
      return res.status(403).json({ status: 'error', message: 'System or protected admin accounts cannot be deleted.' });
    }

    await Model.deleteOne({ _id: id });
    if (entityType === 'epc_account') {
      await exports.cascadeCleanupEpcGst({
        accountIds: [id],
        companyIds: doc.company_id ? [doc.company_id] : [],
        gstins: doc.gstin ? [doc.gstin] : [],
      });
    } else if (entityType === 'epc_company') {
      await exports.cascadeCleanupEpcGst({
        companyIds: [id],
        deletingCompanyDirectly: true,
      });
    }
    try {
      const { invalidateDashboardCaches } = require('./main.dashboard.controller');
      if (typeof invalidateDashboardCaches === 'function') invalidateDashboardCaches();
    } catch (_) {}
    if (entityType === 'marketing_campaign') {
      try {
        const mktCtrl = require('../marketing/controllers/marketing.controller');
        if (typeof mktCtrl.flushMarketingCampaignCaches === 'function') mktCtrl.flushMarketingCampaignCaches();
      } catch (_) {}
    }

    return res.status(200).json({
      status: 'success',
      message: `${cfg.label} permanently deleted from the database.`,
    });
  } catch (error) {
    console.error('[permanent_delete_entity Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to permanently delete record' });
  }
};

/**
 * Cascade-cleanup all EPC-linked records across collections when an EPC Account or EPC Company is permanently deleted.
 */
exports.cascadeCleanupEpcGst = async ({
  accountIds = [],
  companyIds = [],
  gstins = [],
  deletingCompanyDirectly = false,
} = {}) => {
  try {
    const safeRequire = (p) => {
      try { return require(p); } catch { return null; }
    };
    const EpcOffice = safeRequire('../../solarshop-india/models/india_solarshop_db/epc_offices.schema');
    const EpcPreference = safeRequire('../../solarshop-india/models/india_solarshop_db/epc_preferences.schema');
    const EpcAccountLocation = safeRequire('../../solarshop-india/models/india_solarshop_db/epc_account_locations.schema');
    const EpcCart = safeRequire('../../solarshop-india/models/india_solarshop_db/epc_carts.schema');
    const UserRefreshToken = safeRequire('../../solarshop-india/models/india_solarshop_db/user_refresh_tokens.schema');
    const GstVerificationLog = safeRequire('../../solarshop-india/models/india_solarshop_db/gst_verification_logs.schema');

    const validAccountIds = [...new Set(accountIds.map((a) => a && String(a)).filter(Boolean))];
    let allAccountIds = [...validAccountIds];

    if (validAccountIds.length > 0) {
      // Also find and remove any sub-accounts created under these EPC accounts
      const subAccounts = await EpcAccount.find({ parent_account_id: { $in: validAccountIds } })
        .select('_id company_id gstin')
        .lean()
        .catch(() => []);
      if (subAccounts.length > 0) {
        allAccountIds.push(...subAccounts.map((s) => String(s._id)));
        await EpcAccount.deleteMany({ _id: { $in: subAccounts.map((s) => s._id) } }).catch(() => {});
      }

      if (EpcSignupRequest) {
        await EpcSignupRequest.deleteMany({ account_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (EpcOffice) {
        await EpcOffice.deleteMany({ account_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (EpcPreference) {
        await EpcPreference.deleteMany({ epc_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (EpcAccountLocation) {
        await EpcAccountLocation.deleteMany({ epc_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (EpcCart) {
        await EpcCart.deleteMany({ epc_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (UserRefreshToken) {
        await UserRefreshToken.deleteMany({ account_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (GstVerificationLog) {
        await GstVerificationLog.deleteMany({ epc_account_id: { $in: allAccountIds } }).catch(() => {});
      }
      if (ArchiveRequest) {
        await ArchiveRequest.deleteMany({ entity_id: { $in: allAccountIds }, entity_type: 'epc_account' }).catch(() => {});
      }
    }

    const validCompanyIds = [...new Set(companyIds.map((c) => c && String(c)).filter(Boolean))];
    let orphanCompanyIds = validCompanyIds;

    if (!deletingCompanyDirectly && validCompanyIds.length > 0) {
      const stillReferenced = await EpcAccount.distinct('company_id', {
        company_id: { $in: validCompanyIds },
        deleted_at: null,
      });
      const activeSet = new Set(stillReferenced.map(String));
      orphanCompanyIds = validCompanyIds.filter((cid) => !activeSet.has(cid));
    }

    if (orphanCompanyIds.length > 0) {
      if (EpcCompanyGst) {
        await EpcCompanyGst.deleteMany({ company_id: { $in: orphanCompanyIds } }).catch(() => {});
      }
      if (EpcOffice) {
        await EpcOffice.deleteMany({ company_id: { $in: orphanCompanyIds } }).catch(() => {});
      }
      if (EpcCompany) {
        await EpcCompany.deleteMany({ _id: { $in: orphanCompanyIds } }).catch(() => {});
      }
      if (ArchiveRequest) {
        await ArchiveRequest.deleteMany({ entity_id: { $in: orphanCompanyIds }, entity_type: 'epc_company' }).catch(() => {});
      }
    }

    const normalizedGstins = [...new Set(
      gstins.map((g) => (g ? String(g).trim().toUpperCase() : '')).filter(Boolean)
    )];
    if (normalizedGstins.length > 0 && EpcCompanyGst) {
      const stillUsedGstins = await EpcAccount.distinct('gstin', {
        gstin: { $in: normalizedGstins },
        deleted_at: null,
      });
      const usedSet = new Set(stillUsedGstins.map((g) => String(g).trim().toUpperCase()));
      const orphanGstins = normalizedGstins.filter((g) => !usedSet.has(g));
      if (orphanGstins.length > 0) {
        await EpcCompanyGst.deleteMany({ gst_number: { $in: orphanGstins } }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[cascadeCleanupEpcGst warning]:', err.message);
  }
};

/**
 * Shared helper to create a pending ArchiveRequest from any portal (BDE, Reseller, Lead Marketing, Accounts).
 * Does NOT deactivate or archive the record until Admin approves.
 */
exports.createArchiveRequestForEntity = async ({
  entityType,
  id,
  requestedById = null,
  requestedByRole = 'staff',
  requestedByName = 'Portal User',
  reason = 'Archive requested',
}) => {
  const cfg = ENTITY_CONFIG[entityType];
  if (!cfg) {
    const err = new Error(`Unsupported entity type: ${entityType}`);
    err.statusCode = 400;
    throw err;
  }
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid record ID');
    err.statusCode = 400;
    throw err;
  }
  const Model = cfg.getModel();
  if (!Model) {
    const err = new Error(`Model unavailable for ${entityType}`);
    err.statusCode = 500;
    throw err;
  }
  const doc = await Model.findById(id).lean();
  if (!doc) {
    const err = new Error(`${cfg.label} not found`);
    err.statusCode = 404;
    throw err;
  }
  if (doc.is_archived) {
    const err = new Error(`${cfg.label} is already archived`);
    err.statusCode = 400;
    throw err;
  }
  if (entityType === 'marketing_campaign' && ['running', 'scheduled'].includes(String(doc.status || '').toLowerCase())) {
    const err = new Error('Running or scheduled campaigns cannot be archived. Pause or stop the campaign first.');
    err.statusCode = 400;
    throw err;
  }

  const existingPending = await ArchiveRequest.findOne({
    entity_type: entityType,
    entity_id: id,
    status: 'pending',
  }).lean();

  if (existingPending) {
    return { alreadyPending: true, request: existingPending };
  }

  const entityName = doc[cfg.nameField] || doc.full_name || doc.business_name || doc.company_name || doc.name || 'Record';
  const entityEmail = (cfg.emailField ? doc[cfg.emailField] : null) || doc.email || null;
  const entityPhone = cfg.phoneField ? (doc[cfg.phoneField] || doc.mobile_number || doc.mobile || doc.whatsapp || doc.phone || null) : null;
  const locationParts = entityType === 'marketing_campaign'
    ? [doc.panel === 'lead_marketing' ? 'Lead Marketing' : 'EPC Marketing', doc.campaign_code, String(doc.status || '').toUpperCase()].filter(Boolean)
    : [doc.district_name || doc.address?.district_name, doc.state_name || doc.address?.state_name].filter(Boolean);

  const created = await ArchiveRequest.create({
    entity_type: entityType,
    entity_id: id,
    entity_name: String(entityName),
    entity_email: entityEmail ? String(entityEmail) : null,
    entity_phone: entityPhone ? String(entityPhone) : null,
    location_summary: locationParts.join(', ') || null,
    requested_by_id: requestedById ? String(requestedById) : null,
    requested_by_role: requestedByRole,
    requested_by_name: requestedByName ? String(requestedByName) : 'Portal User',
    reason: reason ? String(reason).trim() : 'Archive requested',
    status: 'pending',
  });

  return { alreadyPending: false, request: created };
};

/**
 * POST /admin-api/manage-users/archived/request/:entityType/:id
 */
exports.request_archive = async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const { reason, requested_by_role } = req.body || {};

    let actorName = req.user?.name || req.user?.email || 'Portal User';
    if (req.user?.id && !req.user?.name) {
      const adminUser = await CmsUser.findById(req.user.id).select('name email').lean().catch(() => null);
      if (adminUser) actorName = adminUser.name || adminUser.email || actorName;
    }

    const result = await exports.createArchiveRequestForEntity({
      entityType,
      id,
      requestedById: req.user?.id || null,
      requestedByRole: requested_by_role || 'staff',
      requestedByName: actorName,
      reason: reason || 'Requested from portal',
    });

    return res.status(200).json({
      status: 'success',
      already_pending: result.alreadyPending,
      data: result.request,
      message: result.alreadyPending
        ? 'An archive request for this record is already pending Admin approval.'
        : 'Archive request submitted for Admin approval. The record will remain active until approved.',
    });
  } catch (error) {
    console.error('[request_archive Error]:', error);
    return res.status(error.statusCode || 500).json({
      status: 'error',
      message: error.message || 'Failed to submit archive request',
    });
  }
};

/**
 * GET /admin-api/manage-users/archived/requests
 */
exports.list_archive_requests = async (req, res) => {
  try {
    const { status = 'pending', entity_type = 'all' } = req.query;
    const query = {};
    if (status && status !== 'all') query.status = status;
    if (entity_type && entity_type !== 'all') query.entity_type = entity_type;

    const [requests, pendingCount] = await Promise.all([
      ArchiveRequest.find(query).sort({ created_at: -1 }).limit(200).lean(),
      ArchiveRequest.countDocuments({ status: 'pending' }),
    ]);

    return res.status(200).json({
      status: 'success',
      data: {
        requests,
        pending_count: pendingCount,
      },
    });
  } catch (error) {
    console.error('[list_archive_requests Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to fetch archive requests' });
  }
};

/**
 * POST /admin-api/manage-users/archived/requests/:requestId/approve
 */
exports.approve_archive_request = async (req, res) => {
  try {
    const { requestId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid request ID' });
    }
    const reqDoc = await ArchiveRequest.findById(requestId);
    if (!reqDoc) {
      return res.status(404).json({ status: 'error', message: 'Archive request not found' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ status: 'error', message: `Request is already ${reqDoc.status}` });
    }

    const cfg = ENTITY_CONFIG[reqDoc.entity_type];
    if (!cfg) {
      return res.status(400).json({ status: 'error', message: `Unsupported entity type: ${reqDoc.entity_type}` });
    }

    let adminName = 'Admin';
    if (req.user?.id) {
      const adminUser = await CmsUser.findById(req.user.id).select('name email').lean().catch(() => null);
      if (adminUser) adminName = adminUser.name || adminUser.email || 'Admin';
    }

    const Model = cfg.getModel();
    const update = buildArchiveUpdate({
      actorId: req.user?.id || null,
      actorType: 'cms_user',
      actorName: `${adminName} (Approved request from ${reqDoc.requested_by_name})`,
      reason: reqDoc.reason || 'Approved by Admin',
      hasIsActive: cfg.hasIsActive,
      hasTokenVersion: cfg.hasTokenVersion,
      statusField: cfg.statusField,
      inactiveStatus: cfg.inactiveStatus,
    });

    await Model.updateOne({ _id: reqDoc.entity_id }, update);
    try {
      const { invalidateDashboardCaches } = require('./main.dashboard.controller');
      if (typeof invalidateDashboardCaches === 'function') invalidateDashboardCaches();
    } catch (_) {}
    if (reqDoc.entity_type === 'marketing_campaign') {
      try {
        const mktCtrl = require('../marketing/controllers/marketing.controller');
        if (typeof mktCtrl.flushMarketingCampaignCaches === 'function') mktCtrl.flushMarketingCampaignCaches();
      } catch (_) {}
    }

    reqDoc.status = 'approved';
    reqDoc.reviewed_by_id = req.user?.id ? String(req.user.id) : null;
    reqDoc.reviewed_by_name = adminName;
    reqDoc.reviewed_at = new Date();
    await reqDoc.save();

    return res.status(200).json({
      status: 'success',
      message: `${cfg.label} approved and archived successfully.`,
    });
  } catch (error) {
    console.error('[approve_archive_request Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to approve archive request' });
  }
};

/**
 * POST /admin-api/manage-users/archived/requests/:requestId/reject
 */
exports.reject_archive_request = async (req, res) => {
  try {
    const { requestId } = req.params;
    const { rejection_reason } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid request ID' });
    }
    const reqDoc = await ArchiveRequest.findById(requestId);
    if (!reqDoc) {
      return res.status(404).json({ status: 'error', message: 'Archive request not found' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ status: 'error', message: `Request is already ${reqDoc.status}` });
    }

    let adminName = 'Admin';
    if (req.user?.id) {
      const adminUser = await CmsUser.findById(req.user.id).select('name email').lean().catch(() => null);
      if (adminUser) adminName = adminUser.name || adminUser.email || 'Admin';
    }

    reqDoc.status = 'rejected';
    reqDoc.reviewed_by_id = req.user?.id ? String(req.user.id) : null;
    reqDoc.reviewed_by_name = adminName;
    reqDoc.reviewed_at = new Date();
    reqDoc.rejection_reason = rejection_reason ? String(rejection_reason).trim() : 'Rejected by Admin';
    await reqDoc.save();

    return res.status(200).json({
      status: 'success',
      message: 'Archive request rejected. Record remains active.',
    });
  } catch (error) {
    console.error('[reject_archive_request Error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to reject archive request' });
  }
};
