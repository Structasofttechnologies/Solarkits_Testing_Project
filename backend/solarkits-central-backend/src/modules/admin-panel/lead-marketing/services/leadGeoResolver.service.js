const mongoose = require('mongoose');
const { GeoLevel0, GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { FranchiseeCluster, BDEProfile } = require('../../models/india_solarshop_db');
const { LeadMaster } = require('../models');

const {
  cleanStateToken: segCleanStateToken,
  cleanGeoToken: segCleanGeoToken,
  extractGeoCandidateTokens
} = require('../../marketing/services/segmentGeo.service');

const {
  normalizeEmailInput,
  validateLeadEmail,
  isValidLeadEmail,
  validateLeadPhone
} = require('../../../../utils/leadValidation');

const normalizeEmail = (val) => normalizeEmailInput(val);
const isValidEmail = (email) => isValidLeadEmail(email);

const normalizeDigits = (val) => String(val || '').replace(/\D/g, '');
const normalizePhone10 = (val) => {
  const digits = normalizeDigits(val);
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const STATE_ALIASES = {
  mh: 'maharashtra',
  mah: 'maharashtra',
  maha: 'maharashtra',
  maharastra: 'maharashtra',
  maharashtrs: 'maharashtra',
  mharashtra: 'maharashtra',
  maharasha: 'maharashtra',
  maharana: 'maharashtra',
  mahatrashtra: 'maharashtra',
  gj: 'gujarat',
  guj: 'gujarat',
  gujrat: 'gujarat',
  rj: 'rajasthan',
  raj: 'rajasthan',
  ka: 'karnataka',
  kar: 'karnataka',
  banglore: 'karnataka',
  bangalore: 'karnataka',
  bengaluru: 'karnataka',
  up: 'uttarpradesh',
  mp: 'madhyapradesh',
  tn: 'tamilnadu',
  dl: 'delhi',
  nctofdelhi: 'delhi',
  newdelhi: 'delhi',
  wb: 'westbengal',
  tg: 'telangana',
  ts: 'telangana',
  ap: 'andhrapradesh',
  pb: 'punjab',
  hr: 'haryana',
  kl: 'kerala',
  or: 'odisha',
  od: 'odisha',
  orissa: 'odisha',
  br: 'bihar',
  jh: 'jharkhand',
  cg: 'chhattisgarh',
  as: 'assam',
  uk: 'uttarakhand',
  uttaranchal: 'uttarakhand',
  hp: 'himachalpradesh',
  ga: 'goa',
  jk: 'jammuandkashmir',
  jammukashmir: 'jammuandkashmir',
  la: 'ladakh',
  ch: 'chandigarh',
  py: 'puducherry',
  pondicherry: 'puducherry',
  ld: 'lakshadweep',
  thedadraandnagarhavelianddamananddiu: 'dadraandnagarhavelianddamananddiu',
  dadranagarhaveli: 'dadraandnagarhavelianddamananddiu',
  damandiu: 'dadraandnagarhavelianddamananddiu',
  andamanandnicobar: 'andamanandnicobarislands',
  andamannicobar: 'andamanandnicobarislands'
};

const cleanToken = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\b(district|dist|state|cluster|india)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');

const cleanStateToken = (val) => {
  const tok = cleanToken(val);
  return STATE_ALIASES[tok] || tok;
};

const slugify = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const buildDateRangeFilter = (datePreset = 'all', startDate = null, endDate = null) => {
  const now = new Date();
  let start = null;
  let end = null;

  switch (datePreset) {
    case 'today': {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      break;
    }
    case '7d': {
      start = new Date(now.getTime() - 7 * 86400000);
      end = now;
      break;
    }
    case '30d': {
      start = new Date(now.getTime() - 30 * 86400000);
      end = now;
      break;
    }
    case 'current_month': {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end = now;
      break;
    }
    case 'previous_month': {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      break;
    }
    case 'financial_year': {
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      start = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
      end = now;
      break;
    }
    case 'custom': {
      if (startDate) {
        const s = new Date(startDate);
        if (!Number.isNaN(s.getTime())) start = s;
      }
      if (endDate) {
        const e = new Date(endDate);
        if (!Number.isNaN(e.getTime())) {
          e.setHours(23, 59, 59, 999);
          end = e;
        }
      }
      break;
    }
    default:
      break;
  }

  if (!start && !end) return null;
  const range = {};
  if (start) range.$gte = start;
  if (end) range.$lte = end;
  return range;
};

/**
 * Generates unique sequential/collision-safe identifiers: LD-2026-000001
 */
const generateUniqueCode = async (Model, field, prefix) => {
  const year = new Date().getFullYear();
  const base = `${prefix}-${year}-`;
  const latest = await Model.findOne({ [field]: new RegExp(`^${base}\\d+$`) })
    .sort({ [field]: -1 })
    .select(field)
    .lean()
    .catch(() => null);

  let nextNum = 1;
  if (latest && latest[field]) {
    const parts = String(latest[field]).split('-');
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }

  let candidate = `${base}${String(nextNum).padStart(6, '0')}`;
  // Guard concurrent inserts cleanly
  while (await Model.exists({ [field]: candidate })) {
    nextNum += 1;
    candidate = `${base}${String(nextNum).padStart(6, '0')}`;
  }
  return candidate;
};

/**
 * Builds an in-memory geo + BDE resolver backed strictly by live MongoDB collections
 * so bulk Excel imports & manual lead creation resolve exact ObjectIds and cluster links fast.
 */
const buildMasterLookups = async () => {
  const [countries, states, districts, clusters, bdes] = await Promise.all([
    GeoLevel0 ? GeoLevel0.find({ deleted_at: null }).select('_id name iso2 phone_code').lean().catch(() => []) : [],
    GeoLevel1 ? GeoLevel1.find({ deleted_at: null }).select('_id name level_0 country_id').lean().catch(() => []) : [],
    GeoLevel2 ? GeoLevel2.find({ deleted_at: null }).select('_id name level_1 state_id').lean().catch(() => []) : [],
    FranchiseeCluster ? FranchiseeCluster.find({ deleted_at: null, is_active: true }).select('_id cluster_name cluster_code state_id state_name district_ids district_names status color_code').sort({ cluster_name: 1 }).lean().catch(() => []) : [],
    BDEProfile ? BDEProfile.find({}).select('_id bde_id full_name email mobile_number state_name district_name').lean().catch(() => []) : []
  ]);

  const countryByToken = new Map();
  for (const c of countries) {
    countryByToken.set(cleanToken(c.name), c);
    if (c.iso2) countryByToken.set(String(c.iso2).toLowerCase(), c);
  }

  const stateByToken = new Map();
  const stateById = new Map();
  for (const s of states) {
    stateById.set(String(s._id), s);
    const tok = segCleanStateToken(s.name) || cleanStateToken(s.name);
    // Prefer canonical name without 'the ' prefix if both exist
    if (!stateByToken.has(tok) || !/^the\s+/i.test(String(s.name || ''))) {
      stateByToken.set(tok, s);
    }
  }

  const districtByStateAndToken = new Map();
  const districtByToken = new Map();
  for (const d of districts) {
    const dt = segCleanGeoToken(d.name) || cleanToken(d.name);
    const rawDt = cleanToken(d.name);
    const parentStateId = d.level_1 || d.state_id;
    if (parentStateId) {
      if (dt) districtByStateAndToken.set(`${String(parentStateId)}_${dt}`, d);
      if (rawDt && rawDt !== dt) districtByStateAndToken.set(`${String(parentStateId)}_${rawDt}`, d);
    }
    if (dt && !districtByToken.has(dt)) districtByToken.set(dt, d);
    if (rawDt && !districtByToken.has(rawDt)) districtByToken.set(rawDt, d);
  }

  const clusterByToken = new Map();
  const clusterById = new Map();
  const clusterByDistrictToken = new Map();
  for (const cl of clusters) {
    clusterById.set(String(cl._id), cl);
    if (cl.cluster_name) {
      clusterByToken.set(cleanToken(cl.cluster_name), cl);
      const cnameTok = segCleanGeoToken(cl.cluster_name);
      if (cnameTok) clusterByToken.set(cnameTok, cl);
    }
    if (cl.cluster_code) clusterByToken.set(cleanToken(cl.cluster_code), cl);
    const stTok = segCleanStateToken(cl.state_name) || cleanStateToken(cl.state_name);
    for (const dn of cl.district_names || []) {
      const dt = segCleanGeoToken(dn) || cleanToken(dn);
      const rawDt = cleanToken(dn);
      if (dt) {
        const key = `${stTok}_${dt}`;
        if (!clusterByDistrictToken.has(key)) clusterByDistrictToken.set(key, cl);
      }
      if (rawDt && rawDt !== dt) {
        const key = `${stTok}_${rawDt}`;
        if (!clusterByDistrictToken.has(key)) clusterByDistrictToken.set(key, cl);
      }
    }
  }

  const bdeByToken = new Map();
  for (const b of bdes) {
    if (b.full_name) bdeByToken.set(cleanToken(b.full_name), b);
    if (b.email) bdeByToken.set(normalizeEmail(b.email), b);
    if (b.bde_id) bdeByToken.set(cleanToken(b.bde_id), b);
    if (b.mobile_number) bdeByToken.set(normalizePhone10(b.mobile_number), b);
  }

  const resolve = ({ country, state, district, cluster, bde } = {}) => {
    let countryDoc = countryByToken.get(cleanToken(country || 'India')) || null;
    if (!countryDoc && !country) {
      countryDoc = countryByToken.get('india') || countries[0] || null;
    }

    let stateDoc = state ? (stateByToken.get(segCleanStateToken(state)) || stateByToken.get(cleanStateToken(state)) || null) : null;
    let inferredDistrictFromState = null;
    if (!stateDoc && state) {
      const distMatch = districtByToken.get(segCleanGeoToken(state)) || districtByToken.get(cleanToken(state)) || null;
      const parentStateId = distMatch?.level_1 || distMatch?.state_id;
      if (distMatch && parentStateId) {
        stateDoc = stateById.get(String(parentStateId)) || null;
        if (!district) inferredDistrictFromState = distMatch;
      }
    }

    let districtDoc = inferredDistrictFromState;
    if (district) {
      const candidates = [...extractGeoCandidateTokens(district), cleanToken(district)].filter(Boolean);
      for (const dt of candidates) {
        districtDoc =
          (stateDoc && districtByStateAndToken.get(`${String(stateDoc._id)}_${dt}`)) ||
          districtByToken.get(dt) ||
          null;
        if (districtDoc) break;
      }
    }
    if (!stateDoc && districtDoc) {
      const parentStateId = districtDoc.level_1 || districtDoc.state_id;
      if (parentStateId) stateDoc = stateById.get(String(parentStateId)) || null;
    }

    // Always prefer canonical DB GeoLevel2 district name (e.g. Broach -> Bharuch, Dohad -> Dahod, Baroda -> Vadodara)
    const resolvedStateName = stateDoc?.name || '';
    const resolvedDistrictName = districtDoc?.name || String(district || '').trim();

    let clusterDoc = null;
    if (cluster) {
      if (mongoose.Types.ObjectId.isValid(String(cluster))) {
        clusterDoc = clusterById.get(String(cluster)) || null;
      }
      if (!clusterDoc) {
        clusterDoc =
          clusterByToken.get(cleanToken(cluster)) ||
          clusterByToken.get(segCleanGeoToken(cluster)) ||
          null;
      }
    }
    if (!clusterDoc && resolvedStateName && resolvedDistrictName) {
      const stKey = segCleanStateToken(resolvedStateName) || cleanStateToken(resolvedStateName);
      const distCandidates = [
        segCleanGeoToken(resolvedDistrictName),
        ...extractGeoCandidateTokens(district || ''),
        cleanToken(resolvedDistrictName)
      ].filter(Boolean);
      for (const dt of distCandidates) {
        clusterDoc = clusterByDistrictToken.get(`${stKey}_${dt}`) || null;
        if (clusterDoc) break;
      }
    }

    let bdeDoc = null;
    if (bde) {
      if (mongoose.Types.ObjectId.isValid(String(bde))) {
        bdeDoc = bdes.find((x) => String(x._id) === String(bde)) || null;
      } else {
        const bStr = String(bde).trim();
        bdeDoc =
          bdeByToken.get(cleanToken(bStr)) ||
          bdeByToken.get(normalizeEmail(bStr)) ||
          bdeByToken.get(normalizePhone10(bStr)) ||
          null;
      }
    }

    const parentStateId = districtDoc?.level_1 || districtDoc?.state_id || null;
    return {
      country_id: countryDoc?._id || null,
      country_name: countryDoc?.name || String(country || 'India').trim() || 'India',
      state_id: stateDoc?._id || parentStateId,
      state_name: resolvedStateName || (parentStateId ? stateById.get(String(parentStateId))?.name || '' : ''),
      district_id: districtDoc?._id || null,
      district_name: resolvedDistrictName,
      cluster_id: clusterDoc?._id || null,
      cluster_name: clusterDoc?.cluster_name || String(cluster || '').trim(),
      cluster_code: clusterDoc?.cluster_code || null,
      assigned_bde_id: bdeDoc?._id || null,
      assigned_bde_name: bdeDoc?.full_name || null
    };
  };

  return {
    countries,
    states,
    districts,
    clusters,
    bdes,
    resolve
  };
};

/**
 * Generates unique Lead ID for batch imports smoothly without hitting DB inside a tight loop.
 */
const reserveLeadCodeSequence = async (count = 1) => {
  const year = new Date().getFullYear();
  const base = `LD-${year}-`;
  const latest = await LeadMaster.findOne({ lead_id: new RegExp(`^${base}\\d+$`) })
    .sort({ lead_id: -1 })
    .select('lead_id')
    .lean()
    .catch(() => null);

  let nextNum = 1;
  if (latest?.lead_id) {
    const parsed = parseInt(String(latest.lead_id).split('-').pop(), 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }

  return () => {
    const code = `${base}${String(nextNum).padStart(6, '0')}`;
    nextNum += 1;
    return code;
  };
};

module.exports = {
  normalizeEmail,
  isValidEmail,
  validateLeadEmail,
  validateLeadPhone,
  normalizeDigits,
  normalizePhone10,
  cleanToken,
  slugify,
  buildDateRangeFilter,
  generateUniqueCode,
  buildMasterLookups,
  reserveLeadCodeSequence
};
