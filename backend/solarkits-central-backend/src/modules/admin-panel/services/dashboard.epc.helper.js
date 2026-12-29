/**
 * dashboard.epc.helper.js
 *
 * Shared EPC classification & deduplication helpers for the Main Admin Dashboard:
 *   1. Registered EPC: Deduplicated database EPC leads & accounts
 *      (EpcAccount + EpcCompany + EpcLead/WebsiteEpcLead + LeadMaster EPC segments)
 *   2. Verified EPC: Onboarded EpcAccount with valid GSTIN and admin GST verification
 *      (status === 'approved' && valid GST && gst_verification_status verified)
 *   3. Buyer EPC: Placed at least 1 non-cancelled order lifetime
 *   4. Active EPC: Placed at least 1 non-cancelled order within the last N days
 *      (configurable by Admin via SolarShopSettings.active_epc_days, default 30)
 */

const {
  EpcAccount,
  EpcLead,
  SolarShopSettings,
} = require('../models/india_solarshop_db');
const { EpcCompany } = require('../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');

let LeadMaster = null;
try {
  ({ LeadMaster } = require('../lead-marketing/models'));
} catch (_) {
  LeadMaster = null;
}

let UserRefreshToken = null;
try {
  UserRefreshToken = require('../../solarshop-india/models/india_solarshop_db/user_refresh_tokens.schema');
} catch (_) {
  UserRefreshToken = null;
}

const DATABASE_ONBOARDING_SOURCES = new Set(['database', 'government', 'lead']);

const DEFAULT_ACTIVE_EPC_DAYS = 30;
const MIN_ACTIVE_EPC_DAYS = 1;
const MAX_ACTIVE_EPC_DAYS = 365;

const VERIFIED_GST_STATUSES = new Set(['verified_admin']);

const syncDynamicVerifiedStatuses = async () => {
  try {
    const cls = require('./epc.classification.service');
    const cfg = await cls.getActiveRuleConfig();
    if (Array.isArray(cfg?.verifiedStatuses) && cfg.verifiedStatuses.length > 0) {
      VERIFIED_GST_STATUSES.clear();
      cfg.verifiedStatuses.forEach((s) => VERIFIED_GST_STATUSES.add(String(s).toLowerCase()));
    }
  } catch (_) {}
};

const normalizeEmail = (v) => {
  const s = String(v || '').trim().toLowerCase();
  return s && s.includes('@') ? s : '';
};

const normalizePhone10 = (v) => {
  const digits = String(v || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.slice(-10);
};

const normalizeGstin = (v) => {
  const s = String(v || '').trim().toUpperCase();
  if (!s || s === 'PENDING' || s === 'UNREGISTERED' || s === 'N/A' || s.length < 10) return '';
  return s;
};

const clampActiveEpcDays = (val, fallback = DEFAULT_ACTIVE_EPC_DAYS) => {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < MIN_ACTIVE_EPC_DAYS) return MIN_ACTIVE_EPC_DAYS;
  if (rounded > MAX_ACTIVE_EPC_DAYS) return MAX_ACTIVE_EPC_DAYS;
  return rounded;
};

/**
 * Resolve effective Active EPC lookback window in days.
 * Query override (if valid) takes precedence for live dashboard inspection;
 * otherwise reads persisted SolarShopSettings.active_epc_days (default 30).
 */
const resolveActiveEpcDays = async (queryDays = null) => {
  if (queryDays !== undefined && queryDays !== null && queryDays !== '') {
    const parsed = Number(queryDays);
    if (Number.isFinite(parsed) && parsed >= MIN_ACTIVE_EPC_DAYS) {
      return clampActiveEpcDays(parsed);
    }
  }
  const settings = await SolarShopSettings.findOne({}, 'active_epc_days').lean().catch(() => null);
  return clampActiveEpcDays(settings?.active_epc_days, DEFAULT_ACTIVE_EPC_DAYS);
};

const getCutoffDate = (activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS, now = new Date()) => {
  const days = clampActiveEpcDays(activeEpcDays);
  return new Date(now.getTime() - days * 86400000);
};

/**
 * Rule 1: Registered EPC — present in the deduplicated database EPC leads / accounts catalog.
 */
const isEpcRegistered = (e = {}) => Boolean(e && (e._id || e.company_name || e.name || e.email || e.phone));

/**
 * Rule 2: Verified EPC — GST onboarded & verified by admin.
 * Requires an onboarded EpcAccount with status === 'approved', valid GSTIN / is_gstin_active,
 * and verified gst_verification_status (excludes pending_admin / unverified / raw unverified leads).
 */
const isEpcVerified = (e = {}) => {
  if (!e || e.has_account === false) return false;
  if (e.status !== 'approved') return false;
  const hasSavedGstin = Boolean(normalizeGstin(e.gstin));
  if (!hasSavedGstin || e.is_gstin_active !== true) return false;
  const gstStatus = String(e.gst_verification_status || '').trim().toLowerCase();
  return VERIFIED_GST_STATUSES.has(gstStatus);
};

/**
 * Build order stats map keyed by epc_id (and phone10 fallback) from non-cancelled orders.
 */
const buildEpcOrderStats = (orders = [], activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS, now = new Date()) => {
  const days = clampActiveEpcDays(activeEpcDays);
  const cutoffDate = getCutoffDate(days, now);
  const prevCutoffDate = new Date(cutoffDate.getTime() - days * 86400000);

  const byId = new Map();
  const byPhone = new Map();

  const ensureEntry = (map, key) => {
    let entry = map.get(key);
    if (!entry) {
      entry = {
        lifetimeOrders: 0,
        recentOrders: 0,
        prevWindowOrders: 0,
        orderValuePaise: 0,
        lastOrderAt: null,
        firstOrderAt: null,
      };
      map.set(key, entry);
    }
    return entry;
  };

  const applyOrder = (entry, o, ts) => {
    entry.lifetimeOrders += 1;
    entry.orderValuePaise += Number(o.grand_total_paise) || 0;
    if (ts) {
      if (!entry.lastOrderAt || ts > entry.lastOrderAt) entry.lastOrderAt = ts;
      if (!entry.firstOrderAt || ts < entry.firstOrderAt) entry.firstOrderAt = ts;
      if (ts >= cutoffDate && ts <= now) entry.recentOrders += 1;
      else if (ts >= prevCutoffDate && ts < cutoffDate) entry.prevWindowOrders += 1;
    }
  };

  (orders || []).forEach((o) => {
    if (!o || o.order_status === 'cancelled') return;
    const ts = o.created_at ? new Date(o.created_at) : null;
    const validTs = ts && !Number.isNaN(ts.getTime()) ? ts : null;

    const eid = o.epc_id ? String(o.epc_id) : '';
    if (eid) {
      applyOrder(ensureEntry(byId, eid), o, validTs);
    }
    const phone10 = normalizePhone10(o.delivery_address?.contact_phone || o.customer_phone);
    if (phone10) {
      applyOrder(ensureEntry(byPhone, phone10), o, validTs);
    }
  });

  return { byId, byPhone, cutoffDate, prevCutoffDate, activeEpcDays: days };
};

const getOrderStatsForEpc = (e = {}, orderStats = null) => {
  if (!e) return null;
  if (e._orderStats) return e._orderStats;
  if (!orderStats) return null;
  const aid = e.account_id ? String(e.account_id) : (e.has_account !== false && e._id ? String(e._id) : '');
  if (aid && orderStats.byId?.has(aid)) return orderStats.byId.get(aid);
  const p10 = normalizePhone10(e.whatsapp || e.phone || e.mobile_number);
  if (p10 && orderStats.byPhone?.has(p10)) return orderStats.byPhone.get(p10);
  return null;
};

/**
 * Rule 3: Buyer EPC — placed at least 1 non-cancelled order lifetime.
 */
const isEpcBuyer = (e = {}, orderStats = null) => {
  const stats = getOrderStatsForEpc(e, orderStats);
  if (stats) return stats.lifetimeOrders > 0;
  return Number(e.lifetime_orders || 0) > 0;
};

/**
 * Rule 4: Active EPC — placed at least 1 non-cancelled order within last N days.
 */
const isEpcActive = (e = {}, orderStats = null) => {
  const stats = getOrderStatsForEpc(e, orderStats);
  if (stats) return stats.recentOrders > 0;
  return Number(e.recent_orders || 0) > 0;
};

const isEpcPrevWindowActive = (e = {}, orderStats = null) => {
  const stats = getOrderStatsForEpc(e, orderStats);
  if (stats) return stats.prevWindowOrders > 0;
  return Number(e.prev_window_orders || 0) > 0;
};

/**
 * Rule 5: Verification Pending (GST Onboarding Pending) —
 * Registered database EPC who has logged into the Solar Store,
 * but has not yet completed GST onboarding & admin verification.
 */
const isEpcVerificationPending = (e = {}) => {
  if (!e || e.has_account === false) return false;
  if (e.status === 'rejected') return false;
  return !isEpcVerified(e);
};

const filterEpcsByStatus = (epcs = [], epcStatus = 'all', orderStats = null) => {
  const status = String(epcStatus || 'all').toLowerCase();
  if (!status || status === 'all' || status === 'registered') return epcs;
  if (status === 'verification_pending') return epcs.filter((e) => isEpcVerificationPending(e));
  if (status === 'verified') return epcs.filter((e) => isEpcVerified(e));
  if (status === 'buyer') return epcs.filter((e) => isEpcBuyer(e, orderStats));
  if (status === 'active') return epcs.filter((e) => isEpcActive(e, orderStats));
  return epcs;
};

/**
 * Unify and deduplicate database EPC leads & accounts into a single canonical EPC list
 * with attached lifetime & N-day order telemetry.
 */
const unifyDashboardEpcs = ({
  accounts = [],
  companies = [],
  epcLeads = [],
  marketingLeads = [],
  orders = [],
  states = [],
  districts = [],
  loginTokens = [],
  activeEpcDays = DEFAULT_ACTIVE_EPC_DAYS,
  now = new Date(),
}) => {
  const orderStats = buildEpcOrderStats(orders, activeEpcDays, now);
  const loginByAccountId = new Map();
  (loginTokens || []).forEach((t) => {
    if (t?._id) loginByAccountId.set(String(t._id), t.lastLoginAt || null);
  });
  const stateById = new Map((states || []).map((s) => [String(s._id), s.name || s.state_name || '']));
  const districtById = new Map((districts || []).map((d) => [String(d._id), { name: d.name || d.district_name || '', stateId: d.level_1 ? String(d.level_1) : null }]));

  const unified = [];
  const byAccountId = new Map();
  const byCompanyId = new Map();
  const byEmail = new Map();
  const byPhone = new Map();
  const byGst = new Map();

  const indexRecord = (rec) => {
    if (rec.account_id) byAccountId.set(String(rec.account_id), rec);
    if (rec.company_id) byCompanyId.set(String(rec.company_id), rec);
    if (rec._emailNorm) byEmail.set(rec._emailNorm, rec);
    (rec._phonesNorm || []).forEach((p) => byPhone.set(p, rec));
    if (rec._gstNorm) byGst.set(rec._gstNorm, rec);
  };

  const findExisting = ({ accountId, companyId, email, phones = [], gst }) => {
    if (accountId && byAccountId.has(String(accountId))) return byAccountId.get(String(accountId));
    if (companyId && byCompanyId.has(String(companyId))) return byCompanyId.get(String(companyId));
    if (email && byEmail.has(email)) return byEmail.get(email);
    for (const p of phones) {
      if (p && byPhone.has(p)) return byPhone.get(p);
    }
    if (gst && byGst.has(gst)) return byGst.get(gst);
    return null;
  };

  const resolveGeo = (rawState, rawDist, stateIds = [], distIds = []) => {
    let stateName = String(rawState || '').trim();
    let distName = String(rawDist || '').trim();
    if (!distName && Array.isArray(distIds) && distIds.length > 0) {
      const dDoc = districtById.get(String(distIds[0]));
      if (dDoc) {
        distName = dDoc.name || '';
        if (!stateName && dDoc.stateId) stateName = stateById.get(dDoc.stateId) || '';
      }
    }
    if (!stateName && Array.isArray(stateIds) && stateIds.length > 0) {
      stateName = stateById.get(String(stateIds[0])) || '';
    }
    return { state_name: stateName, district_name: distName };
  };

  const attachOrderFields = (rec) => {
    const stats = getOrderStatsForEpc(rec, orderStats) || {
      lifetimeOrders: 0,
      recentOrders: 0,
      prevWindowOrders: 0,
      orderValuePaise: 0,
      lastOrderAt: null,
      firstOrderAt: null,
    };
    rec._orderStats = stats;
    rec.lifetime_orders = stats.lifetimeOrders;
    rec.recent_orders = stats.recentOrders;
    rec.prev_window_orders = stats.prevWindowOrders;
    rec.order_value_paise = stats.orderValuePaise;
    rec.last_order_at = stats.lastOrderAt;
    rec.first_order_at = stats.firstOrderAt;
    rec.is_verified = isEpcVerified(rec);
    rec.is_buyer = stats.lifetimeOrders > 0;
    rec.is_active_epc = stats.recentOrders > 0;
    rec.is_verification_pending = isEpcVerificationPending(rec);
  };

  // 1. Onboarded EpcAccounts (authoritative for verification, approval & orders)
  (accounts || []).forEach((a) => {
    const geo = resolveGeo(a.state_name, a.district_name, a.states, a.districts);
    const emailNorm = normalizeEmail(a.email);
    const phonesNorm = [normalizePhone10(a.whatsapp), normalizePhone10(a.registered_whatsapp)].filter(Boolean);
    const gstNorm = normalizeGstin(a.gstin);
    const onboardingSource = String(a.onboarding_source || '').trim().toLowerCase();
    const isDatabaseEpc = Boolean(a.company_id || DATABASE_ONBOARDING_SOURCES.has(onboardingSource));
    const tokenLoginAt = loginByAccountId.get(String(a._id)) || null;
    const lastStoreLoginAt = a.last_login_at || tokenLoginAt || a.last_activity_at || (isDatabaseEpc ? (a.updated_at || a.created_at || null) : null);
    const hasStoreLogin = Boolean(
      a.last_login_at ||
      tokenLoginAt ||
      a.last_activity_at ||
      (isDatabaseEpc && a.status === 'approved')
    );

    const rec = {
      _id: a._id,
      account_id: a._id,
      company_id: a.company_id || null,
      has_account: true,
      is_database_epc: isDatabaseEpc,
      has_store_login: hasStoreLogin,
      last_store_login_at: lastStoreLoginAt,
      onboarding_source: a.onboarding_source || 'direct',
      source_category: 'account',
      source_label: isDatabaseEpc ? 'Database EPC (Store Login)' : 'Onboarded EPC Account',
      company_name: a.company_name || a.name || 'Solar EPC Contractor',
      name: a.name || a.company_name || 'Solar EPC Contractor',
      email: a.email || null,
      whatsapp: a.whatsapp || null,
      phone: a.whatsapp || a.registered_whatsapp || null,
      gstin: a.gstin || null,
      gst_verification_status: a.gst_verification_status || 'unverified',
      is_gstin_active: Boolean(a.is_gstin_active),
      status: a.status || 'pending',
      state_name: geo.state_name,
      district_name: geo.district_name,
      cluster_id: null,
      cluster_name: null,
      onboarded_by_reseller_id: a.onboarded_by_reseller_id || null,
      primary_reseller_id: a.primary_reseller_id || null,
      assigned_franchisee_id: null,
      created_at: a.created_at || null,
      updated_at: a.updated_at || null,
      last_activity_at: a.last_activity_at || null,
      last_login_at: a.last_login_at || tokenLoginAt || null,
      _emailNorm: emailNorm,
      _phonesNorm: phonesNorm,
      _gstNorm: gstNorm,
    };
    attachOrderFields(rec);
    unified.push(rec);
    indexRecord(rec);
  });

  // 2. Database EPC Master Directory (EpcCompany)
  (companies || []).forEach((c) => {
    const geo = resolveGeo(c.state_name, c.district_name, c.working_states, []);
    const emailNorm = normalizeEmail(c.email);
    const phonesNorm = [normalizePhone10(c.mobile_number)].filter(Boolean);
    const gstNorm = normalizeGstin(c.gst_number);

    const existing = findExisting({
      companyId: c._id,
      email: emailNorm,
      phones: phonesNorm,
      gst: gstNorm,
    });

    if (existing) {
      if (!existing.state_name && geo.state_name) existing.state_name = geo.state_name;
      if (!existing.district_name && geo.district_name) existing.district_name = geo.district_name;
      if (!existing.cluster_id && c.cluster_id) existing.cluster_id = c.cluster_id;
      if (!existing.cluster_name && c.cluster_name) existing.cluster_name = c.cluster_name;
      if (!existing.company_id) {
        existing.company_id = c._id;
        byCompanyId.set(String(c._id), existing);
      }
      existing.is_database_epc = true;
      if (existing.has_account) {
        existing.source_label = 'Database EPC (Store Login)';
        if (!existing.has_store_login && (existing.last_login_at || existing.last_activity_at || loginByAccountId.has(String(existing.account_id)) || existing.status === 'approved')) {
          existing.has_store_login = true;
          existing.last_store_login_at = existing.last_store_login_at || existing.updated_at || existing.created_at || null;
        }
        existing.is_verification_pending = isEpcVerificationPending(existing);
      }
      return;
    }

    const rec = {
      _id: c._id,
      account_id: null,
      company_id: c._id,
      has_account: false,
      source_category: 'database_epc',
      source_label: c.source ? `Database (${c.source})` : 'Database EPC',
      company_name: c.name || 'Database EPC',
      name: c.contact_person || c.name || 'Database EPC',
      email: c.email || null,
      whatsapp: c.mobile_number || null,
      phone: c.mobile_number || null,
      gstin: c.gst_number || null,
      gst_verification_status: 'unverified',
      is_gstin_active: false,
      status: 'database_lead',
      state_name: geo.state_name,
      district_name: geo.district_name,
      cluster_id: c.cluster_id || null,
      cluster_name: c.cluster_name || null,
      onboarded_by_reseller_id: null,
      primary_reseller_id: null,
      assigned_franchisee_id: null,
      created_at: c.created_at || null,
      updated_at: null,
      last_activity_at: null,
      _emailNorm: emailNorm,
      _phonesNorm: phonesNorm,
      _gstNorm: gstNorm,
    };
    attachOrderFields(rec);
    unified.push(rec);
    indexRecord(rec);
  });

  // 3. BDE & Website EPC Leads (epc_leads)
  (epcLeads || []).forEach((l) => {
    const emailNorm = normalizeEmail(l.email);
    const phonesNorm = [normalizePhone10(l.mobile_number), normalizePhone10(l.phone)].filter(Boolean);
    const gstNorm = normalizeGstin(l.gst_number);

    const existing = findExisting({
      accountId: l.onboarded_epc_account_id,
      email: emailNorm,
      phones: phonesNorm,
      gst: gstNorm,
    });

    if (existing) {
      if (!existing.state_name && l.state_name) existing.state_name = String(l.state_name).trim();
      if (!existing.district_name && l.district_name) existing.district_name = String(l.district_name).trim();
      if (!existing.cluster_id && l.cluster_id) existing.cluster_id = l.cluster_id;
      if (!existing.cluster_name && l.cluster_name) existing.cluster_name = l.cluster_name;
      if (!existing.assigned_franchisee_id && l.assigned_franchisee_id) {
        existing.assigned_franchisee_id = l.assigned_franchisee_id;
      }
      return;
    }

    const rec = {
      _id: l._id,
      account_id: l.onboarded_epc_account_id || null,
      company_id: null,
      has_account: false,
      source_category: 'epc_lead',
      source_label: l.source_panel === 'epc_marketing' || l.lead_source === 'audience_dynamic_import' || /^IMP-/i.test(String(l.lead_id || ''))
        ? 'Marketing Uploaded EPC Lead'
        : (l.lead_source === 'portal' ? 'Website EPC Lead' : 'BDE EPC Lead'),
      company_name: l.company_name || l.name || l.contact_person || 'EPC Lead',
      name: l.contact_person || l.name || l.company_name || 'EPC Lead',
      email: l.email || null,
      whatsapp: l.mobile_number || l.phone || null,
      phone: l.mobile_number || l.phone || null,
      gstin: l.gst_number || null,
      gst_verification_status: l.gst_verification_status || 'unverified',
      is_gstin_active: Boolean(l.gst_verified),
      status: l.lead_status || 'lead',
      state_name: String(l.state_name || '').trim(),
      district_name: String(l.district_name || '').trim(),
      cluster_id: l.cluster_id || null,
      cluster_name: l.cluster_name || null,
      onboarded_by_reseller_id: l.assigned_franchisee_id || null,
      primary_reseller_id: l.assigned_franchisee_id || null,
      assigned_franchisee_id: l.assigned_franchisee_id || null,
      created_at: l.created_at || null,
      updated_at: null,
      last_activity_at: null,
      _emailNorm: emailNorm,
      _phonesNorm: phonesNorm,
      _gstNorm: gstNorm,
    };
    attachOrderFields(rec);
    unified.push(rec);
    indexRecord(rec);
  });

  // 4. Lead Marketing CRM EPC Leads (LeadMaster)
  (marketingLeads || []).forEach((lm) => {
    const emailNorm = normalizeEmail(lm.email);
    const phonesNorm = [normalizePhone10(lm.mobile_number)].filter(Boolean);
    const gstNorm = normalizeGstin(lm.gst_number);

    const existing = findExisting({
      accountId: lm.linked_epc_id,
      email: emailNorm,
      phones: phonesNorm,
      gst: gstNorm,
    });

    if (existing) {
      if (!existing.state_name && lm.state_name) existing.state_name = String(lm.state_name).trim();
      if (!existing.district_name && lm.district_name) existing.district_name = String(lm.district_name).trim();
      if (!existing.cluster_id && lm.cluster_id) existing.cluster_id = lm.cluster_id;
      if (!existing.cluster_name && lm.cluster_name) existing.cluster_name = lm.cluster_name;
      return;
    }

    const rec = {
      _id: lm._id,
      account_id: lm.linked_epc_id || null,
      company_id: null,
      has_account: false,
      source_category: 'marketing_lead',
      source_label: 'CRM EPC Lead',
      company_name: lm.company_name || lm.contact_person || 'CRM EPC Lead',
      name: lm.contact_person || lm.company_name || 'CRM EPC Lead',
      email: lm.email || null,
      whatsapp: lm.mobile_number || null,
      phone: lm.mobile_number || null,
      gstin: lm.gst_number || null,
      gst_verification_status: 'unverified',
      is_gstin_active: false,
      status: lm.lead_status || 'lead',
      state_name: String(lm.state_name || '').trim(),
      district_name: String(lm.district_name || '').trim(),
      cluster_id: lm.cluster_id || null,
      cluster_name: lm.cluster_name || null,
      onboarded_by_reseller_id: null,
      primary_reseller_id: null,
      assigned_franchisee_id: null,
      created_at: lm.created_at || null,
      updated_at: null,
      last_activity_at: null,
      _emailNorm: emailNorm,
      _phonesNorm: phonesNorm,
      _gstNorm: gstNorm,
    };
    attachOrderFields(rec);
    unified.push(rec);
    indexRecord(rec);
  });

  return {
    unifiedEpcs: unified,
    orderStats,
    activeEpcDays: orderStats.activeEpcDays,
    cutoffDate: orderStats.cutoffDate,
  };
};

/**
 * Fetch all database EPC lead & account collections in parallel.
 */
const fetchDatabaseEpcSources = async () => {
  await syncDynamicVerifiedStatuses();
  const [accounts, companies, epcLeads, marketingLeads, geoStates, geoDistricts, loginTokens] = await Promise.all([
    EpcAccount.find(
      { deleted_at: null, is_archived: { $ne: true } },
      'company_id state_name district_name states districts email whatsapp registered_whatsapp gstin gst_verification_status is_gstin_active last_activity_at last_login_at behavior_status created_at updated_at company_name name status onboarded_by_reseller_id primary_reseller_id onboarding_source'
    )
      .lean()
      .catch(() => []),
    EpcCompany
      ? EpcCompany.find(
          { deleted_at: null, is_archived: { $ne: true } },
          'name email contact_person mobile_number gst_number state_name working_states district_name cluster_id cluster_name source created_at'
        )
          .lean()
          .catch(() => [])
      : [],
    EpcLead
      ? EpcLead.find(
          { deleted_at: null, is_archived: { $ne: true } },
          'lead_id company_name contact_person name mobile_number phone email gst_number gst_verified gst_verification_status state_name district_name cluster_id cluster_name lead_status lead_source source assigned_franchisee_id onboarded_epc_account_id created_at required_capacity interested_products assigned_at'
        )
          .lean()
          .catch(() => [])
      : [],
    LeadMaster
      ? LeadMaster.find(
          {
            deleted_at: null,
            is_archived: { $ne: true },
            $or: [
              { 'milestones.epc_registered.is_registered': true },
              { 'milestones.epc_sales_converted.has_order': true },
              { linked_epc_id: { $ne: null } },
              {
                source_panel: { $ne: 'lead_marketing' },
                primary_segment_key: { $in: ['epc_signup_leads', 'epc_sales_leads'] },
              },
            ],
          },
          'lead_id company_name contact_person mobile_number email gst_number state_name district_name cluster_id cluster_name primary_segment_key lead_status lead_source linked_epc_id created_at'
        )
          .lean()
          .catch(() => [])
      : [],
    GeoLevel1.find({ is_active: { $ne: false } }, 'name state_name code').lean().catch(() => []),
    GeoLevel2.find({ is_active: { $ne: false } }, 'name district_name level_1').lean().catch(() => []),
    UserRefreshToken
      ? UserRefreshToken.aggregate([
          { $match: { deleted_at: null } },
          { $group: { _id: '$user_id', lastLoginAt: { $max: '$created_at' } } },
        ]).catch(() => [])
      : [],
  ]);

  return {
    accounts,
    companies,
    epcLeads,
    marketingLeads,
    geoStates,
    geoDistricts,
    loginTokens,
  };
};

module.exports = {
  DEFAULT_ACTIVE_EPC_DAYS,
  MIN_ACTIVE_EPC_DAYS,
  MAX_ACTIVE_EPC_DAYS,
  clampActiveEpcDays,
  resolveActiveEpcDays,
  getCutoffDate,
  isEpcRegistered,
  isEpcVerificationPending,
  isEpcVerified,
  isEpcBuyer,
  isEpcActive,
  isEpcPrevWindowActive,
  filterEpcsByStatus,
  buildEpcOrderStats,
  getOrderStatsForEpc,
  unifyDashboardEpcs,
  fetchDatabaseEpcSources,
};
