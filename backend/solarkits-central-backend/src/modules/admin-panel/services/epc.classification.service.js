/**
 * epc.classification.service.js
 *
 * Central Dynamic EPC Classification & Rule Engine.
 * Single source of truth for:
 *   - Category taxonomy (Tagging & Source, Database & GST, Region Urban/Rural, + custom categories)
 *   - Hierarchical Types & Sub-types (e.g. Verified EPC -> Experienced EPC / New EPC)
 *   - Safe JSON AST Rule Builder & Evaluator (NO eval)
 *   - Real-DB unified deduplicated EPC loader across all collections
 *   - GST Registration Age & GST-area Urban/Rural resolution (strictly post-GST verification by default)
 *   - Region Area Numbering breakdown (State GST Code -> District -> Urban/Rural -> Counts)
 *   - Cached snapshot summaries & single-EPC classification sync
 */

const mongoose = require('mongoose');
const {
  EpcType,
  EpcTypeCategory,
  EpcAccount,
  EpcSignupRequest,
  EPCLead,
  EpcOrder,
  GstVerificationLog,
} = require('../models/india_solarshop_db');
const { EpcCompany } = require('../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');
const { getGstStateCodesForState, getStateNameFromGstCode } = require('../../../utils/gstStateCodes');
const { parseValidDate, extractPincode } = require('./gst.verification.service');

let EpcOffice = null;
try {
  EpcOffice = require('../../solarshop-india/models/india_solarshop_db/epc_offices.schema');
} catch (_) {
  EpcOffice = null;
}

let LeadMaster = null;
try {
  ({ LeadMaster } = require('../lead-marketing/models'));
} catch (_) {
  LeadMaster = null;
}

let syncVersion = null;
try {
  syncVersion = require('../../../utils/syncVersion.util');
} catch (_) {
  syncVersion = null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const DAY_MS = 86400 * 1000;
const MAX_RULE_DEPTH = 2;
const MAX_PARENT_DEPTH = 3;

const slugify = (str) =>
  String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

const escapeRegex = (text) => String(text || '').replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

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

const toLowerSet = (arr) =>
  new Set(
    (Array.isArray(arr) ? arr : [arr])
      .map((x) => String(x || '').trim().toLowerCase())
      .filter(Boolean)
  );

// ─── Safe Field & Operator Registry ──────────────────────────────────────────

const OPERATORS_BY_TYPE = {
  boolean: ['eq'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'],
  string: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'in', 'not_in'],
  enum: ['eq', 'neq', 'in', 'not_in', 'exists', 'not_exists'],
  array: ['in', 'not_in', 'contains', 'exists', 'not_exists'],
};

const OPERATOR_LABELS = {
  eq: 'equals',
  neq: 'does not equal',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  between: 'is between',
  contains: 'contains',
  not_contains: 'does not contain',
  starts_with: 'starts with',
  in: 'is in',
  not_in: 'is not in',
  exists: 'exists',
  not_exists: 'is empty',
};

const RULE_FIELDS = [
  // Identity & DB
  { key: 'exists_in_db', group: 'Database & Identity', label: 'Exists in Database', type: 'boolean' },
  {
    key: 'entity_sources',
    group: 'Database & Identity',
    label: 'Record Origin Source',
    type: 'array',
    options: [
      { value: 'epc_account', label: 'EPC Account (Store/App)' },
      { value: 'epc_company', label: 'EPC Directory (CSV/PDF/Gov)' },
      { value: 'epc_lead', label: 'BDE / Website EPC Lead' },
      { value: 'lead_master_epc', label: 'EPC Marketing Upload' },
    ],
  },
  { key: 'has_account', group: 'Database & Identity', label: 'Has Onboarded Account', type: 'boolean' },
  {
    key: 'account_status',
    group: 'Database & Identity',
    label: 'Account Approval Status',
    type: 'enum',
    options: [
      { value: 'pending', label: 'Pending' },
      { value: 'approved', label: 'Approved' },
      { value: 'rejected', label: 'Rejected' },
      { value: 'none', label: 'No Account' },
    ],
  },
  { key: 'is_archived', group: 'Database & Identity', label: 'Is Archived', type: 'boolean' },
  { key: 'account_age_days', group: 'Database & Identity', label: 'Account Age (Days)', type: 'number' },

  // GST & Verification
  { key: 'has_gstin', group: 'GST & Verification', label: 'Has Valid GSTIN', type: 'boolean' },
  { key: 'is_gstin_active', group: 'GST & Verification', label: 'GSTIN Active', type: 'boolean' },
  {
    key: 'gst_verification_status',
    group: 'GST & Verification',
    label: 'GST Verification Status',
    type: 'enum',
    options: [
      { value: 'verified_admin', label: 'Verified by Admin' },
      { value: 'verified_automatic', label: 'Verified Automatically' },
      { value: 'pending_admin', label: 'Pending Admin Approval' },
      { value: 'unverified', label: 'Unverified' },
    ],
  },
  { key: 'gst_age_known', group: 'GST & Verification', label: 'GST Registration Date Known', type: 'boolean' },
  { key: 'gst_age_days', group: 'GST & Verification', label: 'GST Registration Age (Days)', type: 'number' },
  { key: 'gst_age_years', group: 'GST & Verification', label: 'GST Registration Age (Years)', type: 'number' },
  { key: 'gst_state_code', group: 'GST & Verification', label: 'GST State Code (01-38)', type: 'string' },
  {
    key: 'gst_taxpayer_type',
    group: 'GST & Verification',
    label: 'GST Taxpayer Type',
    type: 'enum',
    options: [
      { value: 'Regular', label: 'Regular' },
      { value: 'Composition', label: 'Composition' },
      { value: 'Input Service Distributor', label: 'Input Service Distributor' },
    ],
  },

  // Orders & Buying
  { key: 'lifetime_orders_count', group: 'Orders & Buying', label: 'Lifetime Orders Count', type: 'number' },
  { key: 'recent_orders_count_30d', group: 'Orders & Buying', label: 'Orders in Last 30 Days', type: 'number' },
  { key: 'days_since_last_order', group: 'Orders & Buying', label: 'Days Since Last Order', type: 'number' },
  { key: 'lifetime_order_value_inr', group: 'Orders & Buying', label: 'Lifetime Order Value (INR)', type: 'number' },

  // Region / Area
  {
    key: 'gst_area_type',
    group: 'Region (Urban / Rural)',
    label: 'GST-Registered Area Type',
    type: 'enum',
    options: [
      { value: 'urban', label: 'Urban' },
      { value: 'rural', label: 'Rural' },
      { value: 'mixed', label: 'Mixed' },
      { value: 'unclassified', label: 'Unclassified' },
    ],
  },
  {
    key: 'area_type',
    group: 'Region (Urban / Rural)',
    label: 'Resolved Area Type (GST/Office/District)',
    type: 'enum',
    options: [
      { value: 'urban', label: 'Urban' },
      { value: 'rural', label: 'Rural' },
      { value: 'mixed', label: 'Mixed' },
      { value: 'unclassified', label: 'Unclassified' },
    ],
  },
  { key: 'state_name', group: 'Region (Urban / Rural)', label: 'State Name', type: 'string' },
  { key: 'district_name', group: 'Region (Urban / Rural)', label: 'District Name', type: 'string' },
  { key: 'cluster_name', group: 'Region (Urban / Rural)', label: 'Cluster Name', type: 'string' },
  { key: 'pincode', group: 'Region (Urban / Rural)', label: 'Pincode', type: 'string' },

  // Source & Tagging
  {
    key: 'onboarding_source',
    group: 'Source & Tagging',
    label: 'Onboarding Source',
    type: 'enum',
    options: [
      { value: 'direct', label: 'Direct' },
      { value: 'reseller', label: 'Franchisee / Reseller' },
      { value: 'bde', label: 'BDE' },
      { value: 'portal', label: 'Portal' },
      { value: 'lead', label: 'Lead' },
      { value: 'government', label: 'Government' },
      { value: 'verified', label: 'Verified' },
      { value: 'database', label: 'Database' },
      { value: 'website', label: 'Website' },
    ],
  },
  { key: 'upload_sources', group: 'Source & Tagging', label: 'Upload / Record Source', type: 'array' },
  {
    key: 'source_file_types',
    group: 'Source & Tagging',
    label: 'Source File Type',
    type: 'array',
    options: [
      { value: 'pdf', label: 'PDF' },
      { value: 'csv', label: 'CSV' },
      { value: 'xlsx', label: 'Excel (XLSX)' },
      { value: 'manual', label: 'Manual' },
    ],
  },
  { key: 'manual_tags', group: 'Source & Tagging', label: 'Manual / Onboarding Tag', type: 'array' },
  { key: 'epc_type_text', group: 'Source & Tagging', label: 'Legacy EPC Type / Remarks Text', type: 'string' },
  { key: 'kit_capacity_kw', group: 'Source & Tagging', label: 'Kit Capacity (kW)', type: 'number' },
];

const FIELD_MAP = new Map(RULE_FIELDS.map((f) => [f.key, f]));

// ─── Default Seeded Taxonomy (Matches Boss's 3 Categories + Strict GST Rule) ─

const DEFAULT_CATEGORIES = [
  {
    code: 'tagging_source',
    name: 'Tagging & Source',
    description: 'Tags assigned during onboarding or derived from upload/PDF/file sources (e.g., Government Contractor, Tender Bidder, Electrical Contractor, Industrial EPC).',
    icon: 'tag',
    badge_color: 'purple',
    match_mode: 'multi_match',
    default_classification_mode: 'manual_tag',
    is_system: true,
    is_active: true,
    show_as_filter: true,
    show_in_onboarding: true,
    display_order: 1,
  },
  {
    code: 'database_gst',
    name: 'Database & GST',
    description: 'Internal lifecycle & GST-verified classification: Registered EPC, Verified EPC (sub-types: Experienced EPC / New EPC by GST age), and Buyer EPC.',
    icon: 'database',
    badge_color: 'blue',
    match_mode: 'multi_match',
    default_classification_mode: 'rule',
    is_system: true,
    is_active: true,
    show_as_filter: true,
    show_in_onboarding: false,
    display_order: 2,
  },
  {
    code: 'region',
    name: 'Region (Urban / Rural)',
    description: 'Geographic area classification strictly for GST-confirmed & Admin-verified EPCs mapped to Urban/Rural districts and pincodes in Setup Location.',
    icon: 'map',
    badge_color: 'emerald',
    match_mode: 'highest_priority',
    default_classification_mode: 'rule',
    is_system: true,
    is_active: true,
    show_as_filter: true,
    show_in_onboarding: false,
    display_order: 3,
  },
];

const STRICT_GST_VERIFIED_CONDITIONS = () => ([
  { id: 'v_acc', field: 'has_account', operator: 'eq', value: true, enabled: true, note: 'Must have an onboarded EPC account' },
  { id: 'v_status', field: 'account_status', operator: 'eq', value: 'approved', enabled: true, note: 'Account must be approved by Admin' },
  { id: 'v_gst', field: 'has_gstin', operator: 'eq', value: true, enabled: true, note: 'Valid 15-char GSTIN saved' },
  { id: 'v_active', field: 'is_gstin_active', operator: 'eq', value: true, enabled: true, note: 'GSTIN is active' },
  { id: 'v_ver', field: 'gst_verification_status', operator: 'in', value: ['verified_admin'], enabled: true, note: 'GST verified & confirmed by Admin' },
]);

const DEFAULT_TYPES = [
  // Category 2: Database & GST
  {
    code: 'registered_epc',
    system_key: 'registered_epc',
    name: 'Registered EPC',
    category_code: 'database_gst',
    description: 'Any EPC record present in our database (Accounts, Directory Companies, Leads, or Uploads).',
    badge_color: 'amber',
    classification_mode: 'rule',
    priority: 100,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 1,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        { id: 'reg_exists', field: 'exists_in_db', operator: 'eq', value: true, enabled: true, note: 'Present in any platform EPC collection' },
      ],
      groups: [],
    },
  },
  {
    code: 'verified_epc',
    system_key: 'verified_epc',
    name: 'Verified EPC',
    category_code: 'database_gst',
    description: 'EPC with active GSTIN verified & confirmed by Admin.',
    badge_color: 'blue',
    classification_mode: 'rule',
    priority: 200,
    sub_type_match_mode: 'exclusive',
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 2,
    rule_group: {
      combinator: 'ALL',
      conditions: STRICT_GST_VERIFIED_CONDITIONS(),
      groups: [],
    },
  },
  {
    code: 'experienced_epc',
    system_key: 'experienced_epc',
    name: 'Experienced EPC',
    category_code: 'database_gst',
    parent_code: 'verified_epc',
    inherit_parent_rules: true,
    description: 'Verified EPC whose GSTIN registration age is 1 year (365 days) or more.',
    badge_color: 'indigo',
    classification_mode: 'rule',
    priority: 220,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 3,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        { id: 'exp_known', field: 'gst_age_known', operator: 'eq', value: true, enabled: true, note: 'Real GST registration date available' },
        { id: 'exp_age', field: 'gst_age_days', operator: 'gte', value: 365, enabled: true, note: '1 year or older' },
      ],
      groups: [],
    },
  },
  {
    code: 'new_epc',
    system_key: 'new_epc',
    name: 'New EPC',
    category_code: 'database_gst',
    parent_code: 'verified_epc',
    inherit_parent_rules: true,
    description: 'Verified EPC whose GSTIN registration age is less than 1 year (365 days).',
    badge_color: 'teal',
    classification_mode: 'rule',
    priority: 210,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 4,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        { id: 'new_known', field: 'gst_age_known', operator: 'eq', value: true, enabled: true, note: 'Real GST registration date available' },
        { id: 'new_age', field: 'gst_age_days', operator: 'lt', value: 365, enabled: true, note: 'Less than 1 year old' },
      ],
      groups: [],
    },
  },
  {
    code: 'buyer',
    system_key: 'buyer',
    name: 'Buyer EPC',
    category_code: 'database_gst',
    description: 'EPC that has placed at least 1 non-cancelled order.',
    badge_color: 'emerald',
    classification_mode: 'rule',
    priority: 300,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 5,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        { id: 'buy_acc', field: 'has_account', operator: 'eq', value: true, enabled: true },
        { id: 'buy_ord', field: 'lifetime_orders_count', operator: 'gte', value: 1, enabled: true, note: 'At least 1 non-cancelled order' },
      ],
      groups: [],
    },
  },

  // Category 3: Region (Urban / Rural) — Strictly post-GST verification
  {
    code: 'urban_epc',
    system_key: 'urban_epc',
    name: 'Urban EPC',
    category_code: 'region',
    description: 'GST-confirmed & Admin-verified EPC whose GST-registered district/pincode is marked Urban in Location Settings.',
    badge_color: 'teal',
    classification_mode: 'rule',
    priority: 100,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 1,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        ...STRICT_GST_VERIFIED_CONDITIONS().map((c) => ({ ...c, id: `urb_${c.id}` })),
        { id: 'urb_area', field: 'gst_area_type', operator: 'eq', value: 'urban', enabled: true, note: 'GST area marked Urban in Setup Location' },
      ],
      groups: [],
    },
  },
  {
    code: 'rural_epc',
    system_key: 'rural_epc',
    name: 'Rural EPC',
    category_code: 'region',
    description: 'GST-confirmed & Admin-verified EPC whose GST-registered district/pincode is marked Rural in Location Settings.',
    badge_color: 'amber',
    classification_mode: 'rule',
    priority: 100,
    is_system: true,
    allow_manual_assign: false,
    show_in_onboarding: false,
    display_order: 2,
    rule_group: {
      combinator: 'ALL',
      conditions: [
        ...STRICT_GST_VERIFIED_CONDITIONS().map((c) => ({ ...c, id: `rur_${c.id}` })),
        { id: 'rur_area', field: 'gst_area_type', operator: 'eq', value: 'rural', enabled: true, note: 'GST area marked Rural in Setup Location' },
      ],
      groups: [],
    },
  },

  // Category 1: Tagging & Source
  {
    code: 'government_contractor',
    system_key: 'government_contractor',
    name: 'Government Contractor',
    category_code: 'tagging_source',
    description: 'EPC sourced from government lists/PDFs or tagged manually as a government contractor.',
    badge_color: 'purple',
    classification_mode: 'hybrid',
    priority: 100,
    is_system: false,
    allow_manual_assign: true,
    show_in_onboarding: true,
    display_order: 1,
    rule_group: {
      combinator: 'ANY',
      conditions: [
        { id: 'gov_src', field: 'upload_sources', operator: 'in', value: ['government', 'govt', 'government_pdf'], enabled: true, note: 'Uploaded/sourced from Government file' },
        { id: 'gov_onb', field: 'onboarding_source', operator: 'in', value: ['government'], enabled: true },
        { id: 'gov_tag', field: 'manual_tags', operator: 'in', value: ['government_contractor', 'government contractor', 'government epc'], enabled: true },
      ],
      groups: [],
    },
  },
  {
    code: 'tender_bidder',
    system_key: 'tender_bidder',
    name: 'Tender Bidder',
    category_code: 'tagging_source',
    description: 'EPC participating in solar tenders — tagged manually or matched from tender import source.',
    badge_color: 'indigo',
    classification_mode: 'hybrid',
    priority: 100,
    is_system: false,
    allow_manual_assign: true,
    show_in_onboarding: true,
    display_order: 2,
    rule_group: {
      combinator: 'ANY',
      conditions: [
        { id: 'ten_src', field: 'upload_sources', operator: 'in', value: ['tender', 'govt_tender', 'government_tender'], enabled: true },
        { id: 'ten_txt', field: 'epc_type_text', operator: 'contains', value: 'tender', enabled: true },
        { id: 'ten_tag', field: 'manual_tags', operator: 'in', value: ['tender_bidder', 'tender bidder'], enabled: true },
      ],
      groups: [],
    },
  },
  {
    code: 'electrical_contractor',
    system_key: 'electrical_contractor',
    name: 'Electrical Contractor',
    category_code: 'tagging_source',
    description: 'Tagged manually during EPC onboarding or lead import.',
    badge_color: 'rose',
    classification_mode: 'manual_tag',
    priority: 100,
    is_system: false,
    allow_manual_assign: true,
    show_in_onboarding: true,
    display_order: 3,
    rule_group: {
      combinator: 'ANY',
      conditions: [
        { id: 'elec_tag', field: 'manual_tags', operator: 'in', value: ['electrical_contractor', 'electrical contractor'], enabled: true },
      ],
      groups: [],
    },
  },
  {
    code: 'industrial_epc',
    system_key: 'industrial_epc',
    name: 'Industrial EPC',
    category_code: 'tagging_source',
    description: 'EPC executing industrial solar projects — manual tag or upload source match.',
    badge_color: 'teal',
    classification_mode: 'hybrid',
    priority: 100,
    is_system: false,
    allow_manual_assign: true,
    show_in_onboarding: true,
    display_order: 4,
    rule_group: {
      combinator: 'ANY',
      conditions: [
        { id: 'ind_src', field: 'upload_sources', operator: 'in', value: ['industrial', 'industrial_epc'], enabled: true },
        { id: 'ind_txt', field: 'epc_type_text', operator: 'contains', value: 'industrial', enabled: true },
        { id: 'ind_tag', field: 'manual_tags', operator: 'in', value: ['industrial_epc', 'industrial epc'], enabled: true },
      ],
      groups: [],
    },
  },
];

// ─── Safe Rule Validation & Summary Builder ──────────────────────────────────

function normalizeRuleGroup(ruleGroup, depth = 0) {
  if (!ruleGroup || typeof ruleGroup !== 'object') {
    return { combinator: 'ALL', conditions: [], groups: [] };
  }
  const combinator = String(ruleGroup.combinator || 'ALL').toUpperCase() === 'ANY' ? 'ANY' : 'ALL';
  const rawConds = Array.isArray(ruleGroup.conditions) ? ruleGroup.conditions : [];
  const conditions = rawConds.map((c, idx) => ({
    id: String(c.id || `c_${Date.now()}_${depth}_${idx}`),
    field: String(c.field || '').trim(),
    operator: String(c.operator || 'eq').trim(),
    value: c.value !== undefined ? c.value : null,
    enabled: c.enabled !== false,
    note: c.note ? String(c.note).trim() : '',
  }));

  const rawGroups = depth < MAX_RULE_DEPTH && Array.isArray(ruleGroup.groups) ? ruleGroup.groups : [];
  const groups = rawGroups.map((g) => normalizeRuleGroup(g, depth + 1));

  return { combinator, conditions, groups };
}

function validateRuleGroup(ruleGroup, depth = 0) {
  const errors = [];
  if (depth > MAX_RULE_DEPTH) {
    errors.push(`Rule nesting depth cannot exceed ${MAX_RULE_DEPTH}.`);
    return { valid: false, errors, normalized: { combinator: 'ALL', conditions: [], groups: [] } };
  }
  const normalized = normalizeRuleGroup(ruleGroup, depth);

  for (const cond of normalized.conditions) {
    const fieldDef = FIELD_MAP.get(cond.field);
    if (!fieldDef) {
      errors.push(`Unknown rule field "${cond.field}".`);
      continue;
    }
    const allowedOps = OPERATORS_BY_TYPE[fieldDef.type] || ['eq'];
    if (!allowedOps.includes(cond.operator)) {
      errors.push(`Operator "${cond.operator}" is not valid for field "${fieldDef.label}".`);
    }
    if (cond.operator === 'between') {
      if (!Array.isArray(cond.value) || cond.value.length !== 2) {
        errors.push(`"between" operator for "${fieldDef.label}" requires [min, max].`);
      }
    }
  }

  for (const g of normalized.groups) {
    const childCheck = validateRuleGroup(g, depth + 1);
    if (!childCheck.valid) errors.push(...childCheck.errors);
  }

  return { valid: errors.length === 0, errors, normalized };
}

function formatConditionValue(val) {
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (val === null || val === undefined || val === '') return '—';
  return String(val);
}

function buildRuleSummary(ruleGroup) {
  if (!ruleGroup || typeof ruleGroup !== 'object') return '';
  const joiner = String(ruleGroup.combinator || 'ALL').toUpperCase() === 'ANY' ? ' OR ' : ' AND ';
  const parts = [];

  for (const c of ruleGroup.conditions || []) {
    if (c.enabled === false) continue;
    const f = FIELD_MAP.get(c.field);
    const label = f?.label || c.field;
    const op = OPERATOR_LABELS[c.operator] || c.operator;
    if (c.operator === 'exists' || c.operator === 'not_exists') {
      parts.push(`${label} ${op}`);
    } else {
      parts.push(`${label} ${op} ${formatConditionValue(c.value)}`);
    }
  }

  for (const g of ruleGroup.groups || []) {
    const sub = buildRuleSummary(g);
    if (sub) parts.push(`(${sub})`);
  }

  return parts.join(joiner);
}

// ─── Pure Deterministic Rule Evaluator (Zero eval) ───────────────────────────

function evaluateCondition(cond, ctx = {}) {
  if (!cond || cond.enabled === false) return null; // disabled = ignored
  const { field, operator, value } = cond;
  const actual = ctx[field];
  const fieldDef = FIELD_MAP.get(field);
  const fType = fieldDef?.type || 'string';

  if (operator === 'exists') {
    if (Array.isArray(actual)) return actual.length > 0;
    return actual !== null && actual !== undefined && String(actual).trim() !== '';
  }
  if (operator === 'not_exists') {
    if (Array.isArray(actual)) return actual.length === 0;
    return actual === null || actual === undefined || String(actual).trim() === '';
  }

  if (fType === 'boolean') {
    const expectedBool = value === true || value === 'true' || value === 1 || value === '1';
    const actualBool = Boolean(actual);
    return operator === 'eq' ? actualBool === expectedBool : actualBool !== expectedBool;
  }

  if (fType === 'number') {
    if (actual === null || actual === undefined || actual === '' || Number.isNaN(Number(actual))) {
      return false;
    }
    const aNum = Number(actual);
    if (operator === 'between') {
      const [minRaw, maxRaw] = Array.isArray(value) ? value : [null, null];
      const min = Number(minRaw);
      const max = Number(maxRaw);
      if (Number.isNaN(min) || Number.isNaN(max)) return false;
      return aNum >= min && aNum <= max;
    }
    const vNum = Number(value);
    if (Number.isNaN(vNum)) return false;
    switch (operator) {
      case 'eq': return aNum === vNum;
      case 'neq': return aNum !== vNum;
      case 'gt': return aNum > vNum;
      case 'gte': return aNum >= vNum;
      case 'lt': return aNum < vNum;
      case 'lte': return aNum <= vNum;
      default: return false;
    }
  }

  if (fType === 'array') {
    const actualSet = toLowerSet(actual);
    const valSet = toLowerSet(value);
    if (valSet.size === 0) return false;
    switch (operator) {
      case 'in':
      case 'contains':
        for (const v of valSet) {
          if (actualSet.has(v)) return true;
        }
        return false;
      case 'not_in':
        for (const v of valSet) {
          if (actualSet.has(v)) return false;
        }
        return true;
      default:
        return false;
    }
  }

  // string / enum
  const actualStr = actual === null || actual === undefined ? '' : String(actual).trim().toLowerCase();
  const valStr = value === null || value === undefined ? '' : String(value).trim().toLowerCase();

  switch (operator) {
    case 'eq': return actualStr === valStr;
    case 'neq': return actualStr !== valStr;
    case 'contains': return Boolean(valStr) && actualStr.includes(valStr);
    case 'not_contains': return !valStr || !actualStr.includes(valStr);
    case 'starts_with': return Boolean(valStr) && actualStr.startsWith(valStr);
    case 'in': return toLowerSet(value).has(actualStr);
    case 'not_in': return !toLowerSet(value).has(actualStr);
    default: return false;
  }
}

function evaluateRuleGroup(ruleGroup, ctx = {}) {
  if (!ruleGroup || typeof ruleGroup !== 'object') {
    return { matched: false, reasons: [] };
  }
  const combinator = String(ruleGroup.combinator || 'ALL').toUpperCase() === 'ANY' ? 'ANY' : 'ALL';
  const results = [];
  const reasons = [];

  for (const cond of ruleGroup.conditions || []) {
    const r = evaluateCondition(cond, ctx);
    if (r === null) continue;
    results.push(r);
    if (r) {
      const f = FIELD_MAP.get(cond.field);
      reasons.push(`${f?.label || cond.field} ${OPERATOR_LABELS[cond.operator] || cond.operator} ${formatConditionValue(cond.value)}`);
    }
  }

  for (const grp of ruleGroup.groups || []) {
    const sub = evaluateRuleGroup(grp, ctx);
    if (sub.hasActiveRules) {
      results.push(sub.matched);
      if (sub.matched) reasons.push(...sub.reasons);
    }
  }

  if (results.length === 0) {
    return { matched: false, hasActiveRules: false, reasons: [] };
  }

  const matched = combinator === 'ANY' ? results.some(Boolean) : results.every(Boolean);
  return { matched, hasActiveRules: true, reasons: matched ? reasons : [] };
}

function evaluateTypeAgainstEntity(typeDoc, typeById, ctx, visited = new Set()) {
  if (!typeDoc) return { matched: false, reasons: [] };
  const idKey = String(typeDoc._id || typeDoc.id || typeDoc.code);
  if (visited.has(idKey)) return { matched: false, reasons: [] };
  visited.add(idKey);

  // 1. Check parent rules if inherit_parent_rules is enabled
  let inheritedReasons = [];
  if (typeDoc.parent_type_id && typeDoc.inherit_parent_rules !== false) {
    const parentDoc = typeById.get(String(typeDoc.parent_type_id));
    if (parentDoc) {
      const parentRes = evaluateTypeAgainstEntity(parentDoc, typeById, ctx, visited);
      if (!parentRes.matched) {
        return { matched: false, reasons: [] };
      }
      inheritedReasons = parentRes.reasons || [];
    }
  }

  // 2. Check manual tag match for 'manual_tag' or 'hybrid' types
  const mode = typeDoc.classification_mode || 'manual_tag';
  const typeIdStr = typeDoc._id ? String(typeDoc._id) : '';
  const manualSet = toLowerSet(ctx.manual_tags);
  const manualIdSet = new Set((ctx.manual_tag_ids || []).map(String));
  const codeLower = String(typeDoc.code || '').trim().toLowerCase();
  const nameLower = String(typeDoc.name || '').trim().toLowerCase();
  const hasExplicitManualTag = Boolean(
    (typeIdStr && manualIdSet.has(typeIdStr)) ||
    (codeLower && manualSet.has(codeLower)) ||
    (nameLower && manualSet.has(nameLower))
  );

  if (mode === 'manual_tag') {
    return hasExplicitManualTag
      ? { matched: true, reasons: [...inheritedReasons, `Manually tagged as ${typeDoc.name}`] }
      : { matched: false, reasons: [] };
  }

  const ruleRes = evaluateRuleGroup(typeDoc.rule_group, ctx);
  if (mode === 'hybrid' && hasExplicitManualTag) {
    return {
      matched: true,
      reasons: [...inheritedReasons, `Tagged as ${typeDoc.name}`, ...ruleRes.reasons],
    };
  }

  if (ruleRes.matched) {
    return {
      matched: true,
      reasons: [...inheritedReasons, ...ruleRes.reasons],
    };
  }

  return { matched: false, reasons: [] };
}

/**
 * Pure multi-dimensional classification for one unified EPC context record.
 */
function evaluateEntityAllTypes(ctx, categories = [], types = []) {
  const activeTypes = types.filter((t) => t.is_active !== false && !t.deleted_at);
  const typeById = new Map(activeTypes.map((t) => [String(t._id || t.id), t]));
  const childrenByParent = new Map();
  activeTypes.forEach((t) => {
    if (t.parent_type_id) {
      const pk = String(t.parent_type_id);
      if (!childrenByParent.has(pk)) childrenByParent.set(pk, []);
      childrenByParent.get(pk).push(t);
    }
  });

  const matchedTypeIds = new Set();
  const reasonsByTypeId = new Map();

  // Pass 1: evaluate each active type independently
  for (const t of activeTypes) {
    const res = evaluateTypeAgainstEntity(t, typeById, ctx);
    if (res.matched) {
      const idStr = String(t._id || t.id);
      matchedTypeIds.add(idStr);
      reasonsByTypeId.set(idStr, res.reasons);
    }
  }

  // Pass 2: enforce sub_type_match_mode === 'exclusive' (highest priority child wins)
  for (const [parentId, children] of childrenByParent.entries()) {
    const parentDoc = typeById.get(parentId);
    if (!parentDoc || parentDoc.sub_type_match_mode !== 'exclusive') continue;
    const matchedChildren = children
      .filter((c) => matchedTypeIds.has(String(c._id || c.id)))
      .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
    if (matchedChildren.length > 1) {
      for (let i = 1; i < matchedChildren.length; i++) {
        const dropId = String(matchedChildren[i]._id || matchedChildren[i].id);
        matchedTypeIds.delete(dropId);
        reasonsByTypeId.delete(dropId);
      }
    }
  }

  // Pass 3: compute exclusive winner per category (used when count_mode === 'exclusive' or category.match_mode === 'highest_priority')
  const exclusiveByCategory = new Map();
  const matchedByCategory = new Map();

  for (const cat of categories) {
    if (cat.is_active === false || cat.deleted_at) continue;
    const catCode = cat.code;
    const catMatched = activeTypes
      .filter((t) => (t.category_code === catCode || String(t.category_id) === String(cat._id)) && matchedTypeIds.has(String(t._id || t.id)))
      .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));

    matchedByCategory.set(catCode, catMatched);
    const rootMatched = catMatched.filter((t) => !t.parent_type_id);
    exclusiveByCategory.set(catCode, rootMatched[0] || catMatched[0] || null);

    // If category itself is configured as highest_priority, keep only highest priority root (+ its matched children)
    if (cat.match_mode === 'highest_priority' && rootMatched.length > 1) {
      const winnerId = String(rootMatched[0]._id || rootMatched[0].id);
      for (let i = 1; i < rootMatched.length; i++) {
        const loserId = String(rootMatched[i]._id || rootMatched[i].id);
        matchedTypeIds.delete(loserId);
        reasonsByTypeId.delete(loserId);
        // drop losers' children too
        (childrenByParent.get(loserId) || []).forEach((ch) => {
          const cid = String(ch._id || ch.id);
          if (cid !== winnerId) {
            matchedTypeIds.delete(cid);
            reasonsByTypeId.delete(cid);
          }
        });
      }
    }
  }

  const matchedTypes = activeTypes.filter((t) => matchedTypeIds.has(String(t._id || t.id)));

  return {
    matchedTypeIds,
    matchedTypes,
    matchedTypeCodes: matchedTypes.map((t) => t.code),
    reasonsByTypeId,
    exclusiveByCategory,
    matchedByCategory,
  };
}

// ─── Caching & Taxonomy Seeding ──────────────────────────────────────────────

const TAXONOMY_TTL_MS = 60 * 1000;
const SNAPSHOT_TTL_MS = 120 * 1000;

let taxonomyCache = { loadedAt: 0, categories: [], types: [] };
let snapshotCache = { loadedAt: 0, key: '', payload: null };
let seedPromise = null;

function invalidateClassificationCache() {
  taxonomyCache = { loadedAt: 0, categories: [], types: [] };
  snapshotCache = { loadedAt: 0, key: '', payload: null };
  if (syncVersion && typeof syncVersion.bump === 'function') {
    try { syncVersion.bump(['epc_types', 'epcs']); } catch (_) {}
  }
}

async function ensureDefaultTaxonomy({ force = false } = {}) {
  if (!force && seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      // 1. Upsert the 3 core system categories
      const catByCode = new Map();
      for (const catDef of DEFAULT_CATEGORIES) {
        const doc = await EpcTypeCategory.findOneAndUpdate(
          { code: catDef.code, deleted_at: null },
          { $setOnInsert: catDef },
          { upsert: true, new: true, lean: true }
        );
        catByCode.set(catDef.code, doc);
      }

      // 2. Load ALL existing types (including soft-deleted rows so unique `code` collisions restore cleanly!)
      const allDbTypes = await EpcType.find({}).lean();
      const activeByCode = new Map();
      const activeByName = new Map();
      const anyByCode = new Map();
      for (const t of allDbTypes) {
        const cKey = slugify(t.code || t.name);
        const nKey = String(t.name || '').trim().toLowerCase();
        if (cKey && !anyByCode.has(cKey)) anyByCode.set(cKey, t);
        if (!t.deleted_at) {
          if (cKey && !activeByCode.has(cKey)) activeByCode.set(cKey, t);
          if (nKey && !activeByName.has(nKey)) activeByName.set(nKey, t);
        }
      }
      const typeByCode = new Map();

      const upsertDefaultType = async (def, parentDoc = null) => {
        const catDoc = catByCode.get(def.category_code);
        const codeKey = slugify(def.code);
        const nameKey = String(def.name || '').trim().toLowerCase();
        // Match active by code first, then active by exact name (avoids duplicates like govt_contractor vs government_contractor)
        const existing = activeByCode.get(codeKey) || activeByName.get(nameKey) || null;
        // Fallback: soft-deleted doc holding the same unique code
        const softDeleted = !existing ? anyByCode.get(codeKey) || null : null;
        const ruleSummary = buildRuleSummary(def.rule_group);

        if (!existing && !softDeleted) {
          const created = await EpcType.create({
            name: def.name,
            code: def.code,
            description: def.description,
            badge_color: def.badge_color,
            display_order: def.display_order,
            category_id: catDoc?._id || null,
            category_code: def.category_code,
            parent_type_id: parentDoc?._id || null,
            depth: parentDoc ? 1 : 0,
            classification_mode: def.classification_mode,
            priority: def.priority,
            sub_type_match_mode: def.sub_type_match_mode || 'exclusive',
            inherit_parent_rules: parentDoc ? (def.inherit_parent_rules !== false) : false,
            rule_group: def.rule_group,
            rule_summary: ruleSummary,
            is_system: def.is_system,
            system_key: def.system_key,
            allow_manual_assign: def.allow_manual_assign,
            show_in_onboarding: def.show_in_onboarding,
            show_in_filters: true,
            is_active: true,
          });
          const obj = created.toObject();
          typeByCode.set(def.code, obj);
          activeByCode.set(codeKey, obj);
          activeByName.set(nameKey, obj);
          return obj;
        }

        if (softDeleted) {
          // Restore soft-deleted system/default type cleanly instead of crashing on unique index E11000
          const restored = await EpcType.findByIdAndUpdate(
            softDeleted._id,
            {
              $set: {
                name: def.name,
                description: def.description,
                badge_color: def.badge_color,
                display_order: def.display_order,
                category_id: catDoc?._id || null,
                category_code: def.category_code,
                parent_type_id: parentDoc?._id || null,
                depth: parentDoc ? 1 : 0,
                classification_mode: def.classification_mode,
                priority: def.priority,
                sub_type_match_mode: def.sub_type_match_mode || 'exclusive',
                inherit_parent_rules: parentDoc ? (def.inherit_parent_rules !== false) : false,
                rule_group: def.rule_group,
                rule_summary: ruleSummary,
                is_system: def.is_system,
                system_key: def.system_key,
                allow_manual_assign: def.allow_manual_assign,
                show_in_onboarding: def.show_in_onboarding,
                show_in_filters: true,
                is_active: true,
                deleted_at: null,
              },
            },
            { new: true, lean: true }
          );
          typeByCode.set(def.code, restored);
          activeByCode.set(codeKey, restored);
          activeByName.set(nameKey, restored);
          return restored;
        }

        // Non-destructive upgrade of existing active row only where taxonomy/rule fields are missing
        const patch = {};
        if (!existing.category_id && catDoc?._id) patch.category_id = catDoc._id;
        if (!existing.category_code || (def.is_system && existing.category_code !== def.category_code && !existing.system_key)) {
          patch.category_code = def.category_code;
        }
        if (parentDoc && !existing.parent_type_id) {
          patch.parent_type_id = parentDoc._id;
          patch.depth = 1;
          patch.inherit_parent_rules = true;
        }
        if (!existing.system_key && def.system_key) patch.system_key = def.system_key;
        if (existing.is_system === undefined && def.is_system) patch.is_system = true;
        const hasRules = existing.rule_group && ((existing.rule_group.conditions?.length || 0) > 0 || (existing.rule_group.groups?.length || 0) > 0);
        if (!hasRules && def.rule_group?.conditions?.length > 0) {
          patch.rule_group = def.rule_group;
          patch.rule_summary = ruleSummary;
          patch.classification_mode = def.classification_mode;
          patch.priority = def.priority;
          patch.sub_type_match_mode = def.sub_type_match_mode || 'exclusive';
        }
        if (existing.allow_manual_assign === undefined) patch.allow_manual_assign = def.allow_manual_assign;
        if (existing.show_in_onboarding === undefined) patch.show_in_onboarding = def.show_in_onboarding;

        if (Object.keys(patch).length > 0) {
          const updated = await EpcType.findByIdAndUpdate(existing._id, { $set: patch }, { new: true, lean: true });
          typeByCode.set(def.code, updated);
          return updated;
        }
        typeByCode.set(def.code, existing);
        return existing;
      };

      // First pass: root types (no parent_code)
      for (const def of DEFAULT_TYPES.filter((d) => !d.parent_code)) {
        await upsertDefaultType(def, null);
      }

      // Second pass: child sub-types
      for (const def of DEFAULT_TYPES.filter((d) => d.parent_code)) {
        const parentDoc = typeByCode.get(def.parent_code) || null;
        await upsertDefaultType(def, parentDoc);
      }

      // Third pass: assign any uncategorized custom legacy types to Tagging & Source
      const tagCat = catByCode.get('tagging_source');
      if (tagCat?._id) {
        await EpcType.updateMany(
          {
            deleted_at: null,
            $or: [{ category_id: null }, { category_id: { $exists: false } }],
          },
          {
            $set: {
              category_id: tagCat._id,
              category_code: 'tagging_source',
              classification_mode: 'manual_tag',
              allow_manual_assign: true,
              show_in_onboarding: true,
            },
          }
        );
      }
    } catch (err) {
      console.warn('[epc.classification.service] ensureDefaultTaxonomy warn:', err.message);
    } finally {
      seedPromise = null;
    }
  })();
  return seedPromise;
}

async function loadTaxonomy({ force = false } = {}) {
  const now = Date.now();
  if (!force && taxonomyCache.loadedAt && now - taxonomyCache.loadedAt < TAXONOMY_TTL_MS && taxonomyCache.categories.length > 0) {
    return taxonomyCache;
  }

  await ensureDefaultTaxonomy();

  const [categories, types] = await Promise.all([
    EpcTypeCategory.find({ deleted_at: null }).sort({ display_order: 1, created_at: 1 }).lean(),
    EpcType.find({ deleted_at: null }).sort({ depth: 1, display_order: 1, created_at: 1 }).lean(),
  ]);

  taxonomyCache = { loadedAt: now, categories, types };
  return taxonomyCache;
}

// ─── Real-DB Unified Entity Loader & Deduplicator ────────────────────────────

function buildGeoResolverMaps(states = [], districts = []) {
  const stateById = new Map();
  const stateByName = new Map();
  states.forEach((s) => {
    stateById.set(String(s._id), s);
    if (s.name) stateByName.set(String(s.name).trim().toLowerCase(), s);
  });

  const districtById = new Map();
  const districtByStateName = new Map();
  const districtByName = new Map();
  const pinLookup = new Map();

  districts.forEach((d) => {
    districtById.set(String(d._id), d);
    const dn = String(d.name || '').trim().toLowerCase();
    if (dn) {
      if (d.level_1) districtByStateName.set(`${String(d.level_1)}::${dn}`, d);
      if (!districtByName.has(dn)) districtByName.set(dn, d);
    }
    if (Array.isArray(d.pincodes)) {
      d.pincodes.forEach((p) => {
        const pin = String(p.pincode || '').trim();
        if (pin && !pinLookup.has(pin)) {
          pinLookup.set(pin, { district: d, pinAreaType: p.area_type || 'unassigned' });
        }
      });
    }
  });

  const resolveArea = ({ stateId = null, stateName = null, districtId = null, districtName = null, pincode = null }) => {
    const cleanPin = pincode ? String(pincode).trim() : '';
    const cleanDistName = districtName ? String(districtName).trim().toLowerCase() : '';
    const cleanStateName = stateName ? String(stateName).trim().toLowerCase() : '';

    let stateDoc = (stateId && stateById.get(String(stateId))) || (cleanStateName && stateByName.get(cleanStateName)) || null;
    let distDoc = null;
    let pinArea = null;

    if (cleanPin && pinLookup.has(cleanPin)) {
      const hit = pinLookup.get(cleanPin);
      distDoc = hit.district;
      pinArea = hit.pinAreaType;
    }
    if (!distDoc && districtId && districtById.has(String(districtId))) {
      distDoc = districtById.get(String(districtId));
    }
    if (!distDoc && cleanDistName) {
      if (stateDoc?._id) distDoc = districtByStateName.get(`${String(stateDoc._id)}::${cleanDistName}`) || null;
      if (!distDoc) distDoc = districtByName.get(cleanDistName) || null;
    }
    if (distDoc && !stateDoc && distDoc.level_1) {
      stateDoc = stateById.get(String(distDoc.level_1)) || null;
    }

    let areaType = 'unclassified';
    if (distDoc) {
      if (!pinArea && cleanPin && Array.isArray(distDoc.pincodes)) {
        const found = distDoc.pincodes.find((p) => String(p.pincode || '').trim() === cleanPin);
        if (found) pinArea = found.area_type;
      }
      if (pinArea === 'urban' || pinArea === 'rural') {
        areaType = pinArea;
      } else if (distDoc.area_type === 'urban' || distDoc.area_type === 'rural') {
        areaType = distDoc.area_type;
      } else if (distDoc.area_type === 'mixed') {
        areaType = 'mixed';
      }
    }

    const resolvedStateName = stateDoc?.name || (stateName ? String(stateName).trim() : '');
    const resolvedDistrictName = distDoc?.name || (districtName ? String(districtName).trim() : '');
    const stateCodes = resolvedStateName ? getGstStateCodesForState(resolvedStateName) : [];

    return {
      state_id: stateDoc?._id || stateId || null,
      state_name: resolvedStateName,
      district_id: distDoc?._id || districtId || null,
      district_name: resolvedDistrictName,
      pincode: cleanPin || null,
      area_type: areaType,
      gst_state_code: stateCodes[0] || null,
    };
  };

  return { stateById, districtById, resolveArea };
}

function buildOrderTelemetry(orders = [], now = new Date()) {
  const cutoff30 = new Date(now.getTime() - 30 * DAY_MS);
  const byId = new Map();
  const byPhone = new Map();

  const ensure = (map, k) => {
    let e = map.get(k);
    if (!e) {
      e = { lifetime: 0, recent30: 0, valuePaise: 0, lastOrderAt: null };
      map.set(k, e);
    }
    return e;
  };

  for (const o of orders || []) {
    if (!o || o.order_status === 'cancelled' || o.order_status === 'rejected') continue;
    const ts = o.created_at ? new Date(o.created_at) : null;
    const validTs = ts && !Number.isNaN(ts.getTime()) ? ts : null;

    const apply = (entry) => {
      entry.lifetime += 1;
      entry.valuePaise += Number(o.grand_total_paise) || 0;
      if (validTs) {
        if (!entry.lastOrderAt || validTs > entry.lastOrderAt) entry.lastOrderAt = validTs;
        if (validTs >= cutoff30) entry.recent30 += 1;
      }
    };

    if (o.epc_id) apply(ensure(byId, String(o.epc_id)));
    const p10 = normalizePhone10(o.delivery_address?.contact_phone || o.customer_phone);
    if (p10) apply(ensure(byPhone, p10));
  }

  return { byId, byPhone };
}

/**
 * Loads and deduplicates ALL real platform EPC records with live GST age,
 * order telemetry, manual tags, upload sources, and GST-area resolution.
 */
async function loadUnifiedEpcRecords({ state_id, district_id, reseller_id, area_type } = {}) {
  const now = new Date();

  const [
    accounts,
    companies,
    epcLeads,
    signupRequests,
    marketingLeads,
    orders,
    gstLogs,
    offices,
    geoStates,
    geoDistricts,
  ] = await Promise.all([
    EpcAccount.find(
      { deleted_at: null, is_archived: { $ne: true } },
      '_id name company_name email whatsapp registered_whatsapp company_id states districts state_name district_name pincode status gstin gstin_registered_at gstin_verified_at gst_verification_status is_gstin_active gst_state_code gst_district_id gst_pincode gst_location_category location_category epc_type epc_type_id epc_tag_ids epc_tags onboarding_source primary_reseller_id onboarded_by_reseller_id kit_capacity_kw onboarding_gstin_log_id verified_epc_subtype created_at updated_at is_archived'
    ).lean().catch(() => []),
    EpcCompany
      ? EpcCompany.find(
          { deleted_at: null, is_archived: { $ne: true } },
          '_id name contact_person email mobile_number gst_number state_name working_states district_id district_name cluster_id cluster_name pincode epc_type epc_type_code epc_type_id epc_tag_ids epc_tags source source_file_type remarks kit_capacity_kw gstin_registered_at gst_state_code location_category created_at is_archived'
        ).lean().catch(() => [])
      : [],
    EPCLead
      ? EPCLead.find(
          { deleted_at: null, is_archived: { $ne: true } },
          '_id lead_id company_name contact_person name email mobile_number phone gst_number gst_verified state_id state_name district_id district_name cluster_id cluster_name pincode epc_type epc_type_code epc_type_id epc_tag_ids epc_tags lead_source source remarks kit_capacity_kw assigned_franchisee_id onboarded_epc_account_id location_category created_at is_archived'
        ).lean().catch(() => [])
      : [],
    EpcSignupRequest
      ? EpcSignupRequest.find(
          { deleted_at: null },
          '_id account_id company_name email whatsapp state_id district_id state_name district_name gstin epc_type epc_type_id status onboarding_source assigned_reseller_id onboarded_by_reseller_id created_at'
        ).lean().catch(() => [])
      : [],
    LeadMaster
      ? LeadMaster.find(
          {
            deleted_at: null,
            is_archived: { $ne: true },
            source_panel: { $ne: 'lead_marketing' },
            $or: [
              { source_panel: 'epc_marketing' },
              { lead_source: { $in: ['epc_upload', 'epc_marketing'] } },
              { 'milestones.epc_registered.is_registered': true },
              { 'milestones.epc_sales_converted.has_order': true },
              { linked_epc_id: { $ne: null } },
            ],
          },
          '_id lead_id company_name contact_person email mobile_number gst_number state_id state_name district_id district_name cluster_id cluster_name epc_type lead_source source_panel linked_epc_id created_at'
        ).lean().catch(() => [])
      : [],
    EpcOrder
      ? EpcOrder.find(
          { order_status: { $nin: ['cancelled', 'rejected'] } },
          'epc_id grand_total_paise order_status created_at customer_phone delivery_address.contact_phone'
        ).lean().catch(() => [])
      : [],
    GstVerificationLog
      ? GstVerificationLog.find(
          { is_valid: true },
          '_id gstin entity_id entity_type registration_date derived_state_id derived_district_id principal_address taxpayer_type response_snapshot verified_at'
        ).sort({ verified_at: -1 }).lean().catch(() => [])
      : [],
    EpcOffice
      ? EpcOffice.find(
          { deleted_at: null },
          'account_id district_id district_name state_id state_name pincode location_category is_home_office'
        ).lean().catch(() => [])
      : [],
    GeoLevel1.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }, '_id name').lean().catch(() => []),
    GeoLevel2.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }, '_id name level_1 area_type pincodes').lean().catch(() => []),
  ]);

  const geo = buildGeoResolverMaps(geoStates, geoDistricts);
  const orderStats = buildOrderTelemetry(orders, now);

  // Index latest valid GST log by GSTIN and by _id
  const gstLogById = new Map();
  const gstLogByGstin = new Map();
  for (const log of gstLogs) {
    gstLogById.set(String(log._id), log);
    const g = normalizeGstin(log.gstin);
    if (g && !gstLogByGstin.has(g)) gstLogByGstin.set(g, log);
  }

  // Index home office by account_id
  const homeOfficeByAccId = new Map();
  for (const off of offices) {
    if (!off.account_id) continue;
    const key = String(off.account_id);
    if (!homeOfficeByAccId.has(key) || off.is_home_office) {
      homeOfficeByAccId.set(key, off);
    }
  }

  // Optional geo filter doc resolution
  let filterStateName = null;
  let filterDistrictName = null;
  if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
    filterStateName = geo.stateById.get(String(state_id))?.name?.toLowerCase() || null;
  }
  if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
    filterDistrictName = geo.districtById.get(String(district_id))?.name?.toLowerCase() || null;
  }

  // Deduplicated canonical entity list
  const unified = [];
  const byAccountId = new Map();
  const byCompanyId = new Map();
  const byEmail = new Map();
  const byPhone = new Map();
  const byGst = new Map();

  const indexRec = (rec) => {
    if (rec.account_id) byAccountId.set(String(rec.account_id), rec);
    if (rec.company_id) byCompanyId.set(String(rec.company_id), rec);
    if (rec._emailNorm) byEmail.set(rec._emailNorm, rec);
    rec._phonesNorm.forEach((p) => byPhone.set(p, rec));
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

  const pushManualTags = (target, doc) => {
    if (Array.isArray(doc.epc_tag_ids)) {
      doc.epc_tag_ids.forEach((id) => {
        if (id && !target.manual_tag_ids.includes(String(id))) target.manual_tag_ids.push(String(id));
      });
    }
    if (Array.isArray(doc.epc_tags)) {
      doc.epc_tags.forEach((t) => {
        const clean = String(t || '').trim();
        if (clean && !target.manual_tags.includes(clean)) target.manual_tags.push(clean);
      });
    }
    if (doc.epc_type) {
      const t = String(doc.epc_type).trim();
      const lower = t.toLowerCase();
      // Do not treat generic lifecycle labels as explicit custom manual tags
      if (t && !['registered epc', 'verified epc', 'buyer epc', 'new epc', 'experienced epc', 'solar epc contractor'].includes(lower)) {
        if (!target.manual_tags.includes(t)) target.manual_tags.push(t);
        if (doc.epc_type_id && !target.manual_tag_ids.includes(String(doc.epc_type_id))) {
          target.manual_tag_ids.push(String(doc.epc_type_id));
        }
      }
    }
  };

  const pushUnique = (arr, v) => {
    const clean = String(v || '').trim();
    if (clean && !arr.includes(clean)) arr.push(clean);
  };

  // 1. EpcAccounts (authoritative for approval, GST verification & orders)
  for (const a of accounts) {
    const gstNorm = normalizeGstin(a.gstin);
    const gstLog = (a.onboarding_gstin_log_id && gstLogById.get(String(a.onboarding_gstin_log_id)))
      || (gstNorm && gstLogByGstin.get(gstNorm))
      || null;
    const homeOff = homeOfficeByAccId.get(String(a._id)) || null;

    const regDate = parseValidDate(
      a.gstin_registered_at ||
      gstLog?.registration_date ||
      gstLog?.response_snapshot?.data?.date_of_registration ||
      gstLog?.response_snapshot?.data?.rgdt ||
      null
    );

    const gstPin = a.gst_pincode || extractPincode({ principal_address: gstLog?.principal_address }) || null;
    const gstDistName = gstLog?.principal_address?.addr?.dst || gstLog?.principal_address?.dst || null;
    const gstStateName = gstLog?.principal_address?.addr?.stcd || gstLog?.principal_address?.stcd || null;
    const gstCodeFromNum = gstNorm.length >= 2 ? gstNorm.substring(0, 2) : null;

    const gstAreaResolved = gstNorm
      ? geo.resolveArea({
          stateId: gstLog?.derived_state_id || null,
          stateName: gstStateName || (gstCodeFromNum ? getStateNameFromGstCode(gstCodeFromNum) : null) || a.state_name,
          districtId: a.gst_district_id || gstLog?.derived_district_id || (Array.isArray(a.districts) && a.districts[0]) || homeOff?.district_id || null,
          districtName: gstDistName || a.district_name || homeOff?.district_name || null,
          pincode: gstPin || homeOff?.pincode || a.pincode || null,
        })
      : null;

    const baseAreaResolved = geo.resolveArea({
      stateId: (Array.isArray(a.states) && a.states[0]) || homeOff?.state_id || null,
      stateName: a.state_name || homeOff?.state_name || null,
      districtId: (Array.isArray(a.districts) && a.districts[0]) || homeOff?.district_id || null,
      districtName: a.district_name || homeOff?.district_name || null,
      pincode: a.pincode || homeOff?.pincode || null,
    });

    const p10 = normalizePhone10(a.whatsapp);
    const phones = [p10, normalizePhone10(a.registered_whatsapp)].filter(Boolean);
    const oStat = orderStats.byId.get(String(a._id)) || (p10 && orderStats.byPhone.get(p10)) || { lifetime: 0, recent30: 0, valuePaise: 0, lastOrderAt: null };
    const gstAgeDays = regDate ? Math.max(0, Math.floor((now.getTime() - regDate.getTime()) / DAY_MS)) : null;

    const rec = {
      id: String(a._id),
      primary_entity_type: 'epc_account',
      primary_entity_id: a._id,
      account_id: a._id,
      company_id: a.company_id || null,
      entity_sources: ['epc_account'],
      company_name: a.company_name || a.name || 'EPC Account',
      contact_person: a.name || '',
      email: a.email || null,
      phone: a.whatsapp || a.registered_whatsapp || null,
      gstin: gstNorm || null,
      exists_in_db: true,
      has_account: true,
      account_status: a.status || 'pending',
      is_archived: Boolean(a.is_archived),
      account_age_days: a.created_at ? Math.max(0, Math.floor((now.getTime() - new Date(a.created_at).getTime()) / DAY_MS)) : 0,
      has_gstin: Boolean(gstNorm),
      is_gstin_active: Boolean(a.is_gstin_active),
      gst_verification_status: String(a.gst_verification_status || 'unverified').toLowerCase(),
      gstin_registered_at: regDate,
      gst_age_known: gstAgeDays !== null,
      gst_age_days: gstAgeDays,
      gst_age_years: gstAgeDays !== null ? Number((gstAgeDays / 365.25).toFixed(2)) : null,
      gst_state_code: a.gst_state_code || gstCodeFromNum || baseAreaResolved.gst_state_code || null,
      gst_taxpayer_type: gstLog?.taxpayer_type || null,
      lifetime_orders_count: oStat.lifetime,
      recent_orders_count_30d: oStat.recent30,
      days_since_last_order: oStat.lastOrderAt ? Math.max(0, Math.floor((now.getTime() - oStat.lastOrderAt.getTime()) / DAY_MS)) : null,
      lifetime_order_value_inr: Math.round(oStat.valuePaise / 100),
      gst_area_type: gstAreaResolved?.area_type || 'unclassified',
      area_type: (gstAreaResolved && gstAreaResolved.area_type !== 'unclassified') ? gstAreaResolved.area_type : baseAreaResolved.area_type,
      state_id: gstAreaResolved?.state_id || baseAreaResolved.state_id || null,
      state_name: gstAreaResolved?.state_name || baseAreaResolved.state_name || '',
      district_id: gstAreaResolved?.district_id || baseAreaResolved.district_id || null,
      district_name: gstAreaResolved?.district_name || baseAreaResolved.district_name || '',
      cluster_name: '',
      pincode: gstAreaResolved?.pincode || baseAreaResolved.pincode || '',
      onboarding_source: String(a.onboarding_source || 'direct').toLowerCase(),
      upload_sources: a.onboarding_source ? [String(a.onboarding_source).toLowerCase()] : [],
      source_file_types: [],
      manual_tags: [],
      manual_tag_ids: [],
      epc_type_text: String(a.epc_type || ''),
      kit_capacity_kw: a.kit_capacity_kw ?? null,
      reseller_ids: [a.primary_reseller_id, a.onboarded_by_reseller_id].filter(Boolean).map(String),
      created_at: a.created_at || null,
      _has_signup_request: false,
      _emailNorm: normalizeEmail(a.email),
      _phonesNorm: phones,
      _gstNorm: gstNorm,
    };
    pushManualTags(rec, a);
    unified.push(rec);
    indexRec(rec);
  }

  // 2. EpcCompany (Admin directory / CSV / PDF / Government uploads)
  for (const c of companies) {
    const emailNorm = normalizeEmail(c.email);
    const phones = [normalizePhone10(c.mobile_number)].filter(Boolean);
    const gstNorm = normalizeGstin(c.gst_number);
    const existing = findExisting({ companyId: c._id, email: emailNorm, phones, gst: gstNorm });

    if (existing) {
      pushUnique(existing.entity_sources, 'epc_company');
      if (!existing.company_id) {
        existing.company_id = c._id;
        byCompanyId.set(String(c._id), existing);
      }
      if (c.source) pushUnique(existing.upload_sources, String(c.source).toLowerCase());
      if (c.source_file_type) pushUnique(existing.source_file_types, String(c.source_file_type).toLowerCase());
      if (c.remarks) existing.epc_type_text = `${existing.epc_type_text} ${c.remarks}`.trim();
      if (!existing.cluster_name && c.cluster_name) existing.cluster_name = c.cluster_name;
      if (!existing.district_name && c.district_name) existing.district_name = c.district_name;
      if (!existing.state_name && c.state_name) existing.state_name = c.state_name;
      if (!existing.gstin && gstNorm) {
        existing.gstin = gstNorm;
        existing.has_gstin = true;
        existing.gst_state_code = existing.gst_state_code || gstNorm.substring(0, 2);
      }
      if (existing.kit_capacity_kw === null && c.kit_capacity_kw !== null) existing.kit_capacity_kw = c.kit_capacity_kw;
      pushManualTags(existing, c);
      continue;
    }

    const resolvedArea = geo.resolveArea({
      stateId: (Array.isArray(c.working_states) && c.working_states[0]) || null,
      stateName: c.state_name || null,
      districtId: c.district_id || null,
      districtName: c.district_name || null,
      pincode: c.pincode || null,
    });
    const gstLog = gstNorm ? gstLogByGstin.get(gstNorm) : null;
    const regDate = parseValidDate(c.gstin_registered_at || gstLog?.registration_date || null);
    const gstAgeDays = regDate ? Math.max(0, Math.floor((now.getTime() - regDate.getTime()) / DAY_MS)) : null;

    const rec = {
      id: String(c._id),
      primary_entity_type: 'epc_company',
      primary_entity_id: c._id,
      account_id: null,
      company_id: c._id,
      entity_sources: ['epc_company'],
      company_name: c.name || 'EPC Company',
      contact_person: c.contact_person || '',
      email: c.email || null,
      phone: c.mobile_number || null,
      gstin: gstNorm || null,
      exists_in_db: true,
      has_account: false,
      account_status: 'none',
      is_archived: Boolean(c.is_archived),
      account_age_days: c.created_at ? Math.max(0, Math.floor((now.getTime() - new Date(c.created_at).getTime()) / DAY_MS)) : 0,
      has_gstin: Boolean(gstNorm),
      is_gstin_active: false,
      gst_verification_status: 'unverified',
      gstin_registered_at: regDate,
      gst_age_known: gstAgeDays !== null,
      gst_age_days: gstAgeDays,
      gst_age_years: gstAgeDays !== null ? Number((gstAgeDays / 365.25).toFixed(2)) : null,
      gst_state_code: c.gst_state_code || (gstNorm.length >= 2 ? gstNorm.substring(0, 2) : null) || resolvedArea.gst_state_code || null,
      gst_taxpayer_type: gstLog?.taxpayer_type || null,
      lifetime_orders_count: 0,
      recent_orders_count_30d: 0,
      days_since_last_order: null,
      lifetime_order_value_inr: 0,
      gst_area_type: gstNorm ? resolvedArea.area_type : 'unclassified',
      area_type: resolvedArea.area_type,
      state_id: resolvedArea.state_id,
      state_name: resolvedArea.state_name,
      district_id: resolvedArea.district_id,
      district_name: resolvedArea.district_name,
      cluster_name: c.cluster_name || '',
      pincode: resolvedArea.pincode || c.pincode || '',
      onboarding_source: c.source ? String(c.source).toLowerCase() : 'database',
      upload_sources: c.source ? [String(c.source).toLowerCase()] : [],
      source_file_types: c.source_file_type ? [String(c.source_file_type).toLowerCase()] : [],
      manual_tags: [],
      manual_tag_ids: [],
      epc_type_text: `${c.epc_type || ''} ${c.remarks || ''}`.trim(),
      kit_capacity_kw: c.kit_capacity_kw ?? null,
      reseller_ids: [],
      created_at: c.created_at || null,
      _has_signup_request: false,
      _emailNorm: emailNorm,
      _phonesNorm: phones,
      _gstNorm: gstNorm,
    };
    pushManualTags(rec, c);
    unified.push(rec);
    indexRec(rec);
  }

  // 3. EPCLead (includes website_epc_leads since they share collection 'epc_leads')
  for (const l of epcLeads) {
    const emailNorm = normalizeEmail(l.email);
    const phones = [normalizePhone10(l.mobile_number), normalizePhone10(l.phone)].filter(Boolean);
    const gstNorm = normalizeGstin(l.gst_number);
    const existing = findExisting({ accountId: l.onboarded_epc_account_id, email: emailNorm, phones, gst: gstNorm });

    if (existing) {
      pushUnique(existing.entity_sources, 'epc_lead');
      if (l.lead_source) pushUnique(existing.upload_sources, String(l.lead_source).toLowerCase());
      if (l.source) pushUnique(existing.upload_sources, String(l.source).toLowerCase());
      if (l.assigned_franchisee_id) pushUnique(existing.reseller_ids, String(l.assigned_franchisee_id));
      if (!existing.cluster_name && l.cluster_name) existing.cluster_name = l.cluster_name;
      if (!existing.district_name && l.district_name) existing.district_name = l.district_name;
      if (!existing.state_name && l.state_name) existing.state_name = l.state_name;
      if (l.remarks) existing.epc_type_text = `${existing.epc_type_text} ${l.remarks}`.trim();
      pushManualTags(existing, l);
      continue;
    }

    const resolvedArea = geo.resolveArea({
      stateId: l.state_id || null,
      stateName: l.state_name || null,
      districtId: l.district_id || null,
      districtName: l.district_name || null,
      pincode: l.pincode || null,
    });

    const rec = {
      id: String(l._id),
      primary_entity_type: 'epc_lead',
      primary_entity_id: l._id,
      account_id: l.onboarded_epc_account_id || null,
      company_id: null,
      entity_sources: ['epc_lead'],
      company_name: l.company_name || l.name || l.contact_person || 'EPC Lead',
      contact_person: l.contact_person || l.name || '',
      email: l.email || null,
      phone: l.mobile_number || l.phone || null,
      gstin: gstNorm || null,
      exists_in_db: true,
      has_account: false,
      account_status: 'none',
      is_archived: Boolean(l.is_archived),
      account_age_days: l.created_at ? Math.max(0, Math.floor((now.getTime() - new Date(l.created_at).getTime()) / DAY_MS)) : 0,
      has_gstin: Boolean(gstNorm),
      is_gstin_active: false,
      gst_verification_status: 'unverified',
      gstin_registered_at: null,
      gst_age_known: false,
      gst_age_days: null,
      gst_age_years: null,
      gst_state_code: (gstNorm.length >= 2 ? gstNorm.substring(0, 2) : null) || resolvedArea.gst_state_code || null,
      gst_taxpayer_type: null,
      lifetime_orders_count: 0,
      recent_orders_count_30d: 0,
      days_since_last_order: null,
      lifetime_order_value_inr: 0,
      gst_area_type: gstNorm ? resolvedArea.area_type : 'unclassified',
      area_type: resolvedArea.area_type,
      state_id: resolvedArea.state_id,
      state_name: resolvedArea.state_name,
      district_id: resolvedArea.district_id,
      district_name: resolvedArea.district_name,
      cluster_name: l.cluster_name || '',
      pincode: resolvedArea.pincode || l.pincode || '',
      onboarding_source: String(l.lead_source || l.source || 'lead').toLowerCase(),
      upload_sources: [l.lead_source, l.source].filter(Boolean).map((x) => String(x).toLowerCase()),
      source_file_types: [],
      manual_tags: [],
      manual_tag_ids: [],
      epc_type_text: `${l.epc_type || ''} ${l.remarks || ''}`.trim(),
      kit_capacity_kw: l.kit_capacity_kw ?? null,
      reseller_ids: l.assigned_franchisee_id ? [String(l.assigned_franchisee_id)] : [],
      created_at: l.created_at || null,
      _has_signup_request: false,
      _emailNorm: emailNorm,
      _phonesNorm: phones,
      _gstNorm: gstNorm,
    };
    pushManualTags(rec, l);
    unified.push(rec);
    indexRec(rec);
  }

  // 4. EPC-scoped LeadMaster records
  for (const lm of marketingLeads) {
    const emailNorm = normalizeEmail(lm.email);
    const phones = [normalizePhone10(lm.mobile_number)].filter(Boolean);
    const gstNorm = normalizeGstin(lm.gst_number);
    const existing = findExisting({ accountId: lm.linked_epc_id, email: emailNorm, phones, gst: gstNorm });

    if (existing) {
      pushUnique(existing.entity_sources, 'lead_master_epc');
      if (lm.lead_source) pushUnique(existing.upload_sources, String(lm.lead_source).toLowerCase());
      pushManualTags(existing, lm);
      continue;
    }

    const resolvedArea = geo.resolveArea({
      stateId: lm.state_id || null,
      stateName: lm.state_name || null,
      districtId: lm.district_id || null,
      districtName: lm.district_name || null,
    });

    const rec = {
      id: String(lm._id),
      primary_entity_type: 'lead_master_epc',
      primary_entity_id: lm._id,
      account_id: lm.linked_epc_id || null,
      company_id: null,
      entity_sources: ['lead_master_epc'],
      company_name: lm.company_name || lm.contact_person || 'Uploaded EPC',
      contact_person: lm.contact_person || '',
      email: lm.email || null,
      phone: lm.mobile_number || null,
      gstin: gstNorm || null,
      exists_in_db: true,
      has_account: false,
      account_status: 'none',
      is_archived: false,
      account_age_days: lm.created_at ? Math.max(0, Math.floor((now.getTime() - new Date(lm.created_at).getTime()) / DAY_MS)) : 0,
      has_gstin: Boolean(gstNorm),
      is_gstin_active: false,
      gst_verification_status: 'unverified',
      gstin_registered_at: null,
      gst_age_known: false,
      gst_age_days: null,
      gst_age_years: null,
      gst_state_code: (gstNorm.length >= 2 ? gstNorm.substring(0, 2) : null) || resolvedArea.gst_state_code || null,
      gst_taxpayer_type: null,
      lifetime_orders_count: 0,
      recent_orders_count_30d: 0,
      days_since_last_order: null,
      lifetime_order_value_inr: 0,
      gst_area_type: gstNorm ? resolvedArea.area_type : 'unclassified',
      area_type: resolvedArea.area_type,
      state_id: resolvedArea.state_id,
      state_name: resolvedArea.state_name,
      district_id: resolvedArea.district_id,
      district_name: resolvedArea.district_name,
      cluster_name: lm.cluster_name || '',
      pincode: '',
      onboarding_source: String(lm.lead_source || 'epc_upload').toLowerCase(),
      upload_sources: lm.lead_source ? [String(lm.lead_source).toLowerCase()] : [],
      source_file_types: [],
      manual_tags: [],
      manual_tag_ids: [],
      epc_type_text: String(lm.epc_type || ''),
      kit_capacity_kw: null,
      reseller_ids: [],
      created_at: lm.created_at || null,
      _has_signup_request: false,
      _emailNorm: emailNorm,
      _phonesNorm: phones,
      _gstNorm: gstNorm,
    };
    pushManualTags(rec, lm);
    unified.push(rec);
    indexRec(rec);
  }

  // 5. Flag signup requests linked to unified records
  for (const sr of signupRequests) {
    const target = findExisting({
      accountId: sr.account_id,
      email: normalizeEmail(sr.email),
      phones: [normalizePhone10(sr.whatsapp)].filter(Boolean),
      gst: normalizeGstin(sr.gstin),
    });
    if (target) {
      target._has_signup_request = true;
      pushManualTags(target, sr);
      if (sr.assigned_reseller_id) pushUnique(target.reseller_ids, String(sr.assigned_reseller_id));
      if (sr.onboarded_by_reseller_id) pushUnique(target.reseller_ids, String(sr.onboarded_by_reseller_id));
    }
  }

  // Apply optional request filters
  let filtered = unified;
  if (state_id) {
    filtered = filtered.filter((r) =>
      String(r.state_id || '') === String(state_id) ||
      (filterStateName && String(r.state_name || '').toLowerCase() === filterStateName)
    );
  }
  if (district_id) {
    filtered = filtered.filter((r) =>
      String(r.district_id || '') === String(district_id) ||
      (filterDistrictName && String(r.district_name || '').toLowerCase() === filterDistrictName)
    );
  }
  if (reseller_id) {
    const rid = String(reseller_id);
    filtered = filtered.filter((r) => r.reseller_ids.includes(rid));
  }
  if (area_type && area_type !== 'all') {
    const at = String(area_type).toLowerCase();
    filtered = filtered.filter((r) => r.gst_area_type === at || (at === 'unclassified' && !r.has_gstin));
  }

  return {
    records: filtered,
    rawTotals: {
      total_accounts: accounts.length,
      total_companies: companies.length,
      total_leads: epcLeads.length,
      total_requests: signupRequests.length,
      total_marketing_epcs: marketingLeads.length,
    },
    geoStates,
    geoDistricts,
    computedAt: now,
  };
}

// ─── Region Area Numbering Breakdown ─────────────────────────────────────────

function buildRegionBreakdown(records = [], types = []) {
  const verifiedType = types.find((t) => t.system_key === 'verified_epc' || t.code === 'verified_epc');
  const verifiedId = verifiedType ? String(verifiedType._id) : null;

  const isGstVerifiedRec = (rec) => {
    if (verifiedId && rec._classification?.matchedTypeIds?.has(verifiedId)) return true;
    return rec.has_account && rec.account_status === 'approved' && rec.has_gstin && rec.is_gstin_active && rec.gst_verification_status === 'verified_admin';
  };

  const stateMap = new Map();
  let urbanTotal = 0;
  let ruralTotal = 0;
  let needsLocationTagTotal = 0;
  let pendingGstTotal = 0;

  for (const rec of records) {
    if (!isGstVerifiedRec(rec)) {
      pendingGstTotal += 1;
      continue;
    }

    const areaType = rec.gst_area_type || 'unclassified';
    if (areaType === 'urban') urbanTotal += 1;
    else if (areaType === 'rural') ruralTotal += 1;
    else needsLocationTagTotal += 1;

    const stCode = rec.gst_state_code || '00';
    const stName = rec.state_name || getStateNameFromGstCode(stCode) || 'Unspecified State';
    const stKey = `${stCode}::${stName.toLowerCase()}`;
    if (!stateMap.has(stKey)) {
      stateMap.set(stKey, {
        gst_state_code: stCode,
        state_name: stName,
        urban_count: 0,
        rural_count: 0,
        unclassified_count: 0,
        total_verified_epcs: 0,
        districts: new Map(),
      });
    }
    const st = stateMap.get(stKey);
    st.total_verified_epcs += 1;
    if (areaType === 'urban') st.urban_count += 1;
    else if (areaType === 'rural') st.rural_count += 1;
    else st.unclassified_count += 1;

    const distName = rec.district_name || 'Unassigned District';
    const dKey = `${distName.toLowerCase()}::${areaType}`;
    if (!st.districts.has(dKey)) {
      st.districts.set(dKey, {
        district_id: rec.district_id || null,
        district_name: distName,
        area_type: areaType,
        count: 0,
        accounts_count: 0,
        companies_count: 0,
        leads_count: 0,
      });
    }
    const dist = st.districts.get(dKey);
    dist.count += 1;
    if (rec.entity_sources.includes('epc_account')) dist.accounts_count += 1;
    if (rec.entity_sources.includes('epc_company')) dist.companies_count += 1;
    if (rec.entity_sources.includes('epc_lead')) dist.leads_count += 1;
  }

  const states = Array.from(stateMap.values())
    .sort((a, b) => a.gst_state_code.localeCompare(b.gst_state_code) || a.state_name.localeCompare(b.state_name))
    .map((st) => {
      let uSeq = 1;
      let rSeq = 1;
      let mSeq = 1;
      const districts = Array.from(st.districts.values())
        .sort((a, b) => b.count - a.count || a.district_name.localeCompare(b.district_name))
        .map((d) => {
          const prefix = d.area_type === 'urban' ? 'U' : d.area_type === 'rural' ? 'R' : 'X';
          const seq = d.area_type === 'urban' ? uSeq++ : d.area_type === 'rural' ? rSeq++ : mSeq++;
          return {
            ...d,
            area_code: `${prefix}-${st.gst_state_code}-${String(seq).padStart(2, '0')}`,
          };
        });
      return {
        ...st,
        districts,
      };
    });

  return {
    summary: {
      urban_total: urbanTotal,
      rural_total: ruralTotal,
      needs_location_tag_total: needsLocationTagTotal,
      pending_gst_verification_total: pendingGstTotal,
      total_gst_verified: urbanTotal + ruralTotal + needsLocationTagTotal,
    },
    states,
  };
}

// ─── Full Enriched Dashboard Summary (Cached) ────────────────────────────────

function buildHierarchyTree(flatTypes = []) {
  const map = new Map(flatTypes.map((t) => [String(t._id || t.id), { ...t, children: [] }]));
  const roots = [];
  for (const node of map.values()) {
    if (node.parent_type_id && map.has(String(node.parent_type_id))) {
      map.get(String(node.parent_type_id)).children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

async function computeEnrichedTaxonomy(filters = {}, { force = false } = {}) {
  const cacheKey = JSON.stringify({
    state_id: filters.state_id || '',
    district_id: filters.district_id || '',
    reseller_id: filters.reseller_id || '',
    area_type: filters.area_type || '',
    category_code: filters.category_code || '',
    count_mode: filters.count_mode || 'multi',
  });

  if (!force && snapshotCache.payload && snapshotCache.key === cacheKey && Date.now() - snapshotCache.loadedAt < SNAPSHOT_TTL_MS) {
    return snapshotCache.payload;
  }

  const [{ categories, types }, loaded] = await Promise.all([
    loadTaxonomy({ force }),
    loadUnifiedEpcRecords(filters),
  ]);

  const { records, rawTotals, computedAt } = loaded;
  const countMode = filters.count_mode === 'exclusive' ? 'exclusive' : 'multi';

  // Counters per type ID
  const counters = new Map();
  const getBucket = (id) => {
    let b = counters.get(id);
    if (!b) {
      b = { accounts: 0, companies: 0, leads: 0, requests: 0, unique: 0 };
      counters.set(id, b);
    }
    return b;
  };

  let gstDatePendingCount = 0;
  const verifiedType = types.find((t) => t.system_key === 'verified_epc' || t.code === 'verified_epc');
  const verifiedId = verifiedType ? String(verifiedType._id) : null;

  for (const rec of records) {
    const cls = evaluateEntityAllTypes(rec, categories, types);
    rec._classification = cls;

    if (verifiedId && cls.matchedTypeIds.has(verifiedId) && !rec.gst_age_known) {
      gstDatePendingCount += 1;
    }

    const activeIds = new Set();
    if (countMode === 'exclusive') {
      // Pick single highest-priority root type per category + its matched children
      for (const cat of categories) {
        const winner = cls.exclusiveByCategory.get(cat.code);
        if (winner) {
          const wId = String(winner._id);
          activeIds.add(wId);
          // Also count winner's matched children so sub-types remain visible
          for (const mt of cls.matchedByCategory.get(cat.code) || []) {
            if (mt.parent_type_id && String(mt.parent_type_id) === wId) {
              activeIds.add(String(mt._id));
            }
          }
        }
      }
    } else {
      for (const id of cls.matchedTypeIds) activeIds.add(id);
    }

    for (const id of activeIds) {
      const b = getBucket(id);
      b.unique += 1;
      if (rec.entity_sources.includes('epc_account')) b.accounts += 1;
      if (rec.entity_sources.includes('epc_company')) b.companies += 1;
      if (rec.entity_sources.includes('epc_lead')) b.leads += 1;
      if (rec._has_signup_request) b.requests += 1;
    }
  }

  const catById = new Map(categories.map((c) => [String(c._id), c]));

  const enrichedTypes = types.map((t) => {
    const idKey = String(t._id);
    const b = counters.get(idKey) || { accounts: 0, companies: 0, leads: 0, requests: 0, unique: 0 };
    const cat = t.category_id ? catById.get(String(t.category_id)) : categories.find((c) => c.code === t.category_code);
    return {
      id: t._id,
      _id: t._id,
      name: t.name,
      code: t.code,
      description: t.description || '',
      badge_color: t.badge_color || 'blue',
      display_order: t.display_order || 0,
      category_id: cat?._id || t.category_id || null,
      category_code: cat?.code || t.category_code || 'tagging_source',
      category_name: cat?.name || 'Tagging & Source',
      parent_type_id: t.parent_type_id || null,
      depth: t.depth || 0,
      classification_mode: t.classification_mode || 'manual_tag',
      priority: t.priority ?? 100,
      sub_type_match_mode: t.sub_type_match_mode || 'exclusive',
      inherit_parent_rules: t.inherit_parent_rules !== false,
      rule_group: normalizeRuleGroup(t.rule_group),
      rule_summary: t.rule_summary || buildRuleSummary(t.rule_group),
      is_system: Boolean(t.is_system),
      system_key: t.system_key || null,
      allow_manual_assign: t.allow_manual_assign !== false,
      show_in_onboarding: Boolean(t.show_in_onboarding),
      show_in_filters: t.show_in_filters !== false,
      version: t.version || 1,
      is_active: t.is_active !== false,
      // Backward-compatible count fields
      accounts_count: b.accounts,
      companies_count: b.companies,
      requests_count: b.requests,
      leads_count: b.leads,
      total_unique_epcs: b.unique,
      total_associated_epcs: b.accounts + b.requests + b.companies,
      created_at: t.created_at,
      updated_at: t.updated_at,
    };
  });

  const enrichedCategories = categories.map((c) => {
    const cTypes = enrichedTypes.filter((t) => t.category_code === c.code);
    return {
      id: c._id,
      _id: c._id,
      name: c.name,
      code: c.code,
      description: c.description || '',
      icon: c.icon || 'layers',
      badge_color: c.badge_color || 'blue',
      match_mode: c.match_mode || 'multi_match',
      default_classification_mode: c.default_classification_mode || 'manual_tag',
      is_system: Boolean(c.is_system),
      is_active: c.is_active !== false,
      show_as_filter: c.show_as_filter !== false,
      show_in_onboarding: Boolean(c.show_in_onboarding),
      display_order: c.display_order || 0,
      types_count: cTypes.length,
      root_types_count: cTypes.filter((t) => !t.parent_type_id).length,
      sub_types_count: cTypes.filter((t) => Boolean(t.parent_type_id)).length,
      active_types_count: cTypes.filter((t) => t.is_active).length,
    };
  });

  const regionBreakdown = buildRegionBreakdown(records, types);

  const verifiedRow = enrichedTypes.find((t) => t.system_key === 'verified_epc' || t.code === 'verified_epc');
  const expRow = enrichedTypes.find((t) => t.system_key === 'experienced_epc' || t.code === 'experienced_epc');
  const newRow = enrichedTypes.find((t) => t.system_key === 'new_epc' || t.code === 'new_epc');
  const buyerRow = enrichedTypes.find((t) => t.system_key === 'buyer' || t.code === 'buyer');
  const registeredRow = enrichedTypes.find((t) => t.system_key === 'registered_epc' || t.code === 'registered_epc');

  const payload = {
    categories: enrichedCategories,
    data: enrichedTypes,
    tree: buildHierarchyTree(enrichedTypes),
    region_breakdown: regionBreakdown,
    summary: {
      total_categories: enrichedCategories.length,
      active_categories: enrichedCategories.filter((c) => c.is_active).length,
      total_types: enrichedTypes.length,
      active_types: enrichedTypes.filter((t) => t.is_active).length,
      total_unique_epcs: records.length,
      total_accounts: rawTotals.total_accounts,
      total_companies: rawTotals.total_companies,
      total_leads: rawTotals.total_leads,
      total_requests: rawTotals.total_requests,
      registered_epcs: registeredRow?.total_unique_epcs || records.length,
      verified_epcs: verifiedRow?.total_unique_epcs || 0,
      experienced_epcs: expRow?.total_unique_epcs || 0,
      new_verified_epcs: newRow?.total_unique_epcs || 0,
      gst_date_pending_epcs: gstDatePendingCount,
      buyer_epcs: buyerRow?.total_unique_epcs || 0,
      urban_epcs: regionBreakdown.summary.urban_total,
      rural_epcs: regionBreakdown.summary.rural_total,
      pending_gst_region_epcs: regionBreakdown.summary.pending_gst_verification_total,
      needs_location_tag_epcs: regionBreakdown.summary.needs_location_tag_total,
      total_classified_epcs: enrichedTypes.reduce((acc, curr) => acc + (curr.parent_type_id ? 0 : curr.total_unique_epcs), 0),
      total_unclassified_epcs: 0,
      count_mode: countMode,
    },
    last_synced_at: computedAt.toISOString(),
  };

  snapshotCache = { loadedAt: Date.now(), key: cacheKey, payload };
  return payload;
}

// ─── Live Dry-Run Rule Preview ───────────────────────────────────────────────

async function previewRuleMatches({ rule_group, parent_type_id = null, inherit_parent_rules = true, classification_mode = 'rule', type_id = null, code = '', name = '' }) {
  const { valid, errors, normalized } = validateRuleGroup(rule_group);
  if (!valid) {
    return { valid: false, errors };
  }

  const [{ types }, loaded] = await Promise.all([
    loadTaxonomy(),
    loadUnifiedEpcRecords({}),
  ]);

  const typeById = new Map(types.map((t) => [String(t._id), t]));
  const syntheticType = {
    _id: type_id || 'preview_synthetic',
    code: code || slugify(name) || 'preview',
    name: name || 'Preview Type',
    parent_type_id: parent_type_id && mongoose.Types.ObjectId.isValid(parent_type_id) ? parent_type_id : null,
    inherit_parent_rules: inherit_parent_rules !== false,
    classification_mode,
    rule_group: normalized,
  };

  let matchedAccounts = 0;
  let matchedCompanies = 0;
  let matchedLeads = 0;
  let totalUnique = 0;
  const sampleRecords = [];

  for (const rec of loaded.records) {
    const res = evaluateTypeAgainstEntity(syntheticType, typeById, rec);
    if (!res.matched) continue;
    totalUnique += 1;
    if (rec.entity_sources.includes('epc_account')) matchedAccounts += 1;
    if (rec.entity_sources.includes('epc_company')) matchedCompanies += 1;
    if (rec.entity_sources.includes('epc_lead')) matchedLeads += 1;
    if (sampleRecords.length < 10) {
      sampleRecords.push({
        id: rec.id,
        company_name: rec.company_name,
        entity_sources: rec.entity_sources,
        gstin: rec.gstin,
        gst_verification_status: rec.gst_verification_status,
        gst_age_days: rec.gst_age_days,
        state_name: rec.state_name,
        district_name: rec.district_name,
        gst_area_type: rec.gst_area_type,
        lifetime_orders_count: rec.lifetime_orders_count,
        manual_tags: rec.manual_tags,
        reasons: res.reasons,
      });
    }
  }

  return {
    valid: true,
    rule_summary: buildRuleSummary(normalized),
    matched_accounts: matchedAccounts,
    matched_companies: matchedCompanies,
    matched_leads: matchedLeads,
    total_unique: totalUnique,
    total_db_epcs: loaded.records.length,
    sample_records: sampleRecords,
  };
}

// ─── Drill-Down Records per Type / Special Bucket / Area ─────────────────────

async function getMatchedRecords({ typeId = null, bucket = null, state_name = '', district_name = '', area_type = '', source = '', search = '', page = 1, limit = 25 } = {}) {
  const [{ categories, types }, loaded] = await Promise.all([
    loadTaxonomy(),
    loadUnifiedEpcRecords({}),
  ]);

  const targetType = typeId && mongoose.Types.ObjectId.isValid(typeId)
    ? types.find((t) => String(t._id) === String(typeId))
    : types.find((t) => t.code === typeId || t.system_key === typeId);

  const verifiedType = types.find((t) => t.system_key === 'verified_epc' || t.code === 'verified_epc');
  const verifiedId = verifiedType ? String(verifiedType._id) : null;

  let matched = [];
  for (const rec of loaded.records) {
    const cls = evaluateEntityAllTypes(rec, categories, types);
    let hit = false;
    let reasons = [];

    if (bucket === 'gst_date_pending') {
      if (verifiedId && cls.matchedTypeIds.has(verifiedId) && !rec.gst_age_known) {
        hit = true;
        reasons = ['GST verified by Admin, but registration date is missing'];
      }
    } else if (bucket === 'pending_gst_region') {
      if (!verifiedId || !cls.matchedTypeIds.has(verifiedId)) {
        hit = true;
        reasons = ['Awaiting GST confirmation & Admin verification'];
      }
    } else if (bucket === 'needs_location_tag') {
      if (verifiedId && cls.matchedTypeIds.has(verifiedId) && !['urban', 'rural'].includes(rec.gst_area_type)) {
        hit = true;
        reasons = [`GST district/pincode area is marked "${rec.gst_area_type}"`];
      }
    } else if (targetType) {
      const tid = String(targetType._id);
      if (cls.matchedTypeIds.has(tid)) {
        hit = true;
        reasons = cls.reasonsByTypeId.get(tid) || [];
      }
    } else if (!typeId && !bucket) {
      hit = true;
    }

    if (!hit) continue;

    if (state_name && String(rec.state_name || '').toLowerCase() !== String(state_name).trim().toLowerCase()) continue;
    if (district_name && String(rec.district_name || '').toLowerCase() !== String(district_name).trim().toLowerCase()) continue;
    if (area_type && area_type !== 'all' && String(rec.gst_area_type || 'unclassified').toLowerCase() !== String(area_type).toLowerCase()) continue;
    if (source && source !== 'all' && !rec.entity_sources.includes(source)) continue;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = [rec.company_name, rec.contact_person, rec.email, rec.phone, rec.gstin, rec.state_name, rec.district_name, ...rec.manual_tags].join(' ').toLowerCase();
      if (!hay.includes(q)) continue;
    }

    matched.push({
      id: rec.id,
      primary_entity_type: rec.primary_entity_type,
      primary_entity_id: rec.primary_entity_id,
      company_name: rec.company_name,
      contact_person: rec.contact_person,
      email: rec.email,
      phone: rec.phone,
      gstin: rec.gstin,
      gst_verification_status: rec.gst_verification_status,
      gstin_registered_at: rec.gstin_registered_at,
      gst_age_days: rec.gst_age_days,
      gst_age_known: rec.gst_age_known,
      gst_state_code: rec.gst_state_code,
      state_name: rec.state_name,
      district_name: rec.district_name,
      pincode: rec.pincode,
      gst_area_type: rec.gst_area_type,
      area_type: rec.area_type,
      entity_sources: rec.entity_sources,
      upload_sources: rec.upload_sources,
      manual_tags: rec.manual_tags,
      lifetime_orders_count: rec.lifetime_orders_count,
      matched_type_names: cls.matchedTypes.map((t) => ({ name: t.name, code: t.code, category_code: t.category_code, badge_color: t.badge_color })),
      matched_reasons: reasons,
      created_at: rec.created_at,
    });
  }

  matched.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  const pg = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const total = matched.length;
  const start = (pg - 1) * lim;

  return {
    type: targetType ? { id: targetType._id, name: targetType.name, code: targetType.code, rule_summary: targetType.rule_summary } : null,
    bucket: bucket || null,
    data: matched.slice(start, start + lim),
    pagination: {
      page: pg,
      limit: lim,
      total,
      pages: Math.max(1, Math.ceil(total / lim)),
    },
  };
}

// ─── Single-Account Sync Helper (For GST Approval / Orders / Onboarding) ─────

async function classifyAndSyncAccount(accountId) {
  if (!accountId || !mongoose.Types.ObjectId.isValid(accountId)) return null;
  const account = await EpcAccount.findById(accountId).lean();
  if (!account) return null;

  const [{ categories, types }, loadedGeo] = await Promise.all([
    loadTaxonomy(),
    Promise.all([
      GeoLevel1.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }, '_id name').lean().catch(() => []),
      GeoLevel2.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }, '_id name level_1 area_type pincodes').lean().catch(() => []),
    ]),
  ]);

  const geo = buildGeoResolverMaps(loadedGeo[0], loadedGeo[1]);
  const gstNorm = normalizeGstin(account.gstin);

  let gstLog = null;
  if (account.onboarding_gstin_log_id) {
    gstLog = await GstVerificationLog.findById(account.onboarding_gstin_log_id).lean().catch(() => null);
  }
  if (!gstLog && gstNorm) {
    gstLog = await GstVerificationLog.findOne({ gstin: gstNorm, is_valid: true }).sort({ verified_at: -1 }).lean().catch(() => null);
  }

  const orderAgg = EpcOrder
    ? await EpcOrder.aggregate([
        { $match: { epc_id: account._id, order_status: { $nin: ['cancelled', 'rejected'] } } },
        { $group: { _id: null, count: { $sum: 1 }, value: { $sum: '$grand_total_paise' }, lastAt: { $max: '$created_at' } } },
      ]).catch(() => [])
    : [];

  const ord = orderAgg[0] || { count: 0, value: 0, lastAt: null };
  const regDate = parseValidDate(
    account.gstin_registered_at ||
    gstLog?.registration_date ||
    gstLog?.response_snapshot?.data?.date_of_registration ||
    gstLog?.response_snapshot?.data?.rgdt ||
    null
  );
  const gstAgeDays = regDate ? Math.max(0, Math.floor((Date.now() - regDate.getTime()) / DAY_MS)) : null;
  const gstPin = account.gst_pincode || extractPincode({ principal_address: gstLog?.principal_address }) || null;

  const gstArea = gstNorm
    ? geo.resolveArea({
        stateId: gstLog?.derived_state_id || null,
        stateName: gstLog?.principal_address?.addr?.stcd || gstLog?.principal_address?.stcd || (gstNorm.length >= 2 ? getStateNameFromGstCode(gstNorm.substring(0, 2)) : null) || account.state_name,
        districtId: account.gst_district_id || gstLog?.derived_district_id || (Array.isArray(account.districts) && account.districts[0]) || null,
        districtName: gstLog?.principal_address?.addr?.dst || gstLog?.principal_address?.dst || account.district_name || null,
        pincode: gstPin || account.pincode || null,
      })
    : null;

  const ctx = {
    exists_in_db: true,
    entity_sources: ['epc_account'],
    has_account: true,
    account_status: account.status || 'pending',
    is_archived: Boolean(account.is_archived),
    account_age_days: account.created_at ? Math.max(0, Math.floor((Date.now() - new Date(account.created_at).getTime()) / DAY_MS)) : 0,
    has_gstin: Boolean(gstNorm),
    is_gstin_active: Boolean(account.is_gstin_active),
    gst_verification_status: String(account.gst_verification_status || 'unverified').toLowerCase(),
    gst_age_known: gstAgeDays !== null,
    gst_age_days: gstAgeDays,
    gst_age_years: gstAgeDays !== null ? Number((gstAgeDays / 365.25).toFixed(2)) : null,
    gst_state_code: gstNorm.length >= 2 ? gstNorm.substring(0, 2) : gstArea?.gst_state_code || null,
    gst_taxpayer_type: gstLog?.taxpayer_type || null,
    lifetime_orders_count: ord.count,
    recent_orders_count_30d: 0,
    days_since_last_order: ord.lastAt ? Math.max(0, Math.floor((Date.now() - new Date(ord.lastAt).getTime()) / DAY_MS)) : null,
    lifetime_order_value_inr: Math.round((ord.value || 0) / 100),
    gst_area_type: gstArea?.area_type || 'unclassified',
    area_type: gstArea?.area_type || account.location_category || 'unclassified',
    state_name: gstArea?.state_name || account.state_name || '',
    district_name: gstArea?.district_name || account.district_name || '',
    pincode: gstPin || account.pincode || '',
    onboarding_source: String(account.onboarding_source || 'direct').toLowerCase(),
    upload_sources: account.onboarding_source ? [String(account.onboarding_source).toLowerCase()] : [],
    source_file_types: [],
    manual_tags: Array.isArray(account.epc_tags) ? account.epc_tags : [],
    manual_tag_ids: Array.isArray(account.epc_tag_ids) ? account.epc_tag_ids.map(String) : [],
    epc_type_text: String(account.epc_type || ''),
    kit_capacity_kw: account.kit_capacity_kw ?? null,
  };

  const cls = evaluateEntityAllTypes(ctx, categories, types);
  const dbGstWinner = cls.exclusiveByCategory.get('database_gst');
  const regionWinner = cls.exclusiveByCategory.get('region');

  const isExperienced = cls.matchedTypeCodes.includes('experienced_epc');
  const isNew = cls.matchedTypeCodes.includes('new_epc');
  const isVerified = cls.matchedTypeCodes.includes('verified_epc');
  const verifiedSubtype = isVerified
    ? (isExperienced ? 'experienced' : isNew ? 'new' : 'pending_gst_date')
    : null;

  const snapshot = {
    computed_at: new Date(),
    primary_db_gst_code: dbGstWinner?.code || null,
    verified_subtype_code: verifiedSubtype,
    region_code: regionWinner?.code || null,
    matched_type_codes: cls.matchedTypeCodes,
  };

  const patch = {
    verified_epc_subtype: verifiedSubtype,
    classification_snapshot: snapshot,
  };
  if (regDate && !account.gstin_registered_at) patch.gstin_registered_at = regDate;
  if (ctx.gst_state_code) patch.gst_state_code = ctx.gst_state_code;
  if (gstArea?.district_id) patch.gst_district_id = gstArea.district_id;
  if (gstPin) patch.gst_pincode = gstPin;
  if (gstArea?.area_type) patch.gst_location_category = gstArea.area_type;
  if (dbGstWinner && !account.epc_tags?.length) {
    // Only update legacy epc_type/epc_type_id if no manual tags are overriding display
    patch.epc_type = dbGstWinner.name;
    patch.epc_type_id = dbGstWinner._id;
  }

  await EpcAccount.updateOne({ _id: account._id }, { $set: patch });
  invalidateClassificationCache();
  return { snapshot, patch };
}

/**
 * Full snapshot sync: writes computed classification_snapshot + GST area/date fields
 * onto all EPC accounts without overwriting manual epc_tag_ids/epc_tags.
 */
async function syncAllClassificationSnapshots() {
  const [{ categories, types }, loaded] = await Promise.all([
    loadTaxonomy({ force: true }),
    loadUnifiedEpcRecords({}),
  ]);

  const accBulkOps = [];
  const compBulkOps = [];
  let updatedAccounts = 0;
  let updatedCompanies = 0;

  for (const rec of loaded.records) {
    const cls = evaluateEntityAllTypes(rec, categories, types);
    const dbGstWinner = cls.exclusiveByCategory.get('database_gst');
    const regionWinner = cls.exclusiveByCategory.get('region');
    const isVerified = cls.matchedTypeCodes.includes('verified_epc');
    const verifiedSubtype = isVerified
      ? (cls.matchedTypeCodes.includes('experienced_epc') ? 'experienced' : cls.matchedTypeCodes.includes('new_epc') ? 'new' : 'pending_gst_date')
      : null;

    const snapshot = {
      computed_at: new Date(),
      primary_db_gst_code: dbGstWinner?.code || null,
      verified_subtype_code: verifiedSubtype,
      region_code: regionWinner?.code || null,
      matched_type_codes: cls.matchedTypeCodes,
    };

    if (rec.account_id) {
      const patch = {
        verified_epc_subtype: verifiedSubtype,
        gst_location_category: rec.gst_area_type || 'unclassified',
        classification_snapshot: snapshot,
      };
      if (rec.gstin_registered_at) patch.gstin_registered_at = rec.gstin_registered_at;
      if (rec.gst_state_code) patch.gst_state_code = rec.gst_state_code;
      if (rec.district_id && rec.has_gstin) patch.gst_district_id = rec.district_id;
      if (rec.pincode && rec.has_gstin) patch.gst_pincode = rec.pincode;
      accBulkOps.push({ updateOne: { filter: { _id: rec.account_id }, update: { $set: patch } } });
      updatedAccounts += 1;
    }

    if (rec.company_id && EpcCompany) {
      compBulkOps.push({
        updateOne: {
          filter: { _id: rec.company_id },
          update: {
            $set: {
              location_category: rec.area_type || 'unclassified',
              ...(rec.gst_state_code ? { gst_state_code: rec.gst_state_code } : {}),
              ...(rec.gstin_registered_at ? { gstin_registered_at: rec.gstin_registered_at } : {}),
              classification_snapshot: snapshot,
            },
          },
        },
      });
      updatedCompanies += 1;
    }
  }

  if (accBulkOps.length > 0) {
    await EpcAccount.bulkWrite(accBulkOps, { ordered: false }).catch((e) => console.warn('[syncAll] accBulkOps warn:', e.message));
  }
  if (compBulkOps.length > 0 && EpcCompany) {
    await EpcCompany.bulkWrite(compBulkOps, { ordered: false }).catch((e) => console.warn('[syncAll] compBulkOps warn:', e.message));
  }

  invalidateClassificationCache();
  const fresh = await computeEnrichedTaxonomy({}, { force: true });

  return {
    updated_accounts: updatedAccounts,
    updated_companies: updatedCompanies,
    total_unique_epcs: fresh.summary.total_unique_epcs,
    summary: fresh.summary,
    last_synced_at: fresh.last_synced_at,
  };
}

/**
 * Returns live rule config thresholds (e.g. verified GST statuses & experienced days)
 * so legacy helpers (dashboard.epc.helper, audience.service) stay synced with Admin UI rules!
 */
async function getActiveRuleConfig() {
  const { types } = await loadTaxonomy();
  const verifiedDoc = types.find((t) => t.system_key === 'verified_epc' || t.code === 'verified_epc');
  const expDoc = types.find((t) => t.system_key === 'experienced_epc' || t.code === 'experienced_epc');
  const buyerDoc = types.find((t) => t.system_key === 'buyer' || t.code === 'buyer');

  let verifiedStatuses = ['verified_admin'];
  const statusCond = verifiedDoc?.rule_group?.conditions?.find((c) => c.field === 'gst_verification_status' && c.enabled !== false);
  if (statusCond) {
    const rawVals = Array.isArray(statusCond.value) ? statusCond.value : [statusCond.value];
    const clean = rawVals.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
    if (clean.length > 0) verifiedStatuses = clean;
  }

  let experiencedMinDays = 365;
  const ageCond = expDoc?.rule_group?.conditions?.find((c) => (c.field === 'gst_age_days' || c.field === 'gst_age_years') && c.enabled !== false);
  if (ageCond && !Number.isNaN(Number(ageCond.value))) {
    experiencedMinDays = ageCond.field === 'gst_age_years' ? Math.round(Number(ageCond.value) * 365.25) : Math.round(Number(ageCond.value));
  }

  let buyerMinOrders = 1;
  const ordCond = buyerDoc?.rule_group?.conditions?.find((c) => c.field === 'lifetime_orders_count' && c.enabled !== false);
  if (ordCond && !Number.isNaN(Number(ordCond.value))) {
    buyerMinOrders = Math.max(1, Math.round(Number(ordCond.value)));
  }

  return {
    verifiedStatuses,
    experiencedMinDays,
    buyerMinOrders,
  };
}

module.exports = {
  // Constants & registry
  RULE_FIELDS,
  OPERATORS_BY_TYPE,
  OPERATOR_LABELS,
  DEFAULT_CATEGORIES,
  DEFAULT_TYPES,
  // Pure rule helpers (unit-testable)
  slugify,
  normalizeRuleGroup,
  validateRuleGroup,
  buildRuleSummary,
  evaluateCondition,
  evaluateRuleGroup,
  evaluateTypeAgainstEntity,
  evaluateEntityAllTypes,
  buildHierarchyTree,
  buildRegionBreakdown,
  // DB / service methods
  ensureDefaultTaxonomy,
  loadTaxonomy,
  loadUnifiedEpcRecords,
  computeEnrichedTaxonomy,
  previewRuleMatches,
  getMatchedRecords,
  classifyAndSyncAccount,
  syncAllClassificationSnapshots,
  getActiveRuleConfig,
  invalidateClassificationCache,
};
