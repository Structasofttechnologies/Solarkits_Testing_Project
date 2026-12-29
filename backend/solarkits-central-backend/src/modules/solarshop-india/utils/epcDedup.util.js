/**
 * Shared EPC duplicate lookup helpers (email, phone variants, GSTIN).
 * Ensures main registered EPC collections (epc_accounts, epc_companies) never create duplicates.
 */
const {
  normalizeEmail,
  normalizeGstin,
  buildPhoneVariants,
} = require('../../../utils/identity.util');

const escapeRegex = (val) => String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildEpcAccountDupFilter({ email, phone, whatsapp, mobile, gstin, excludeId = null } = {}) {
  const or = [];
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail) {
    or.push({ email: new RegExp(`^${escapeRegex(cleanEmail)}$`, 'i') });
  }
  const phoneSet = new Set();
  for (const rawPhone of [phone, whatsapp, mobile]) {
    if (!rawPhone) continue;
    buildPhoneVariants(rawPhone).forEach((v) => phoneSet.add(v));
  }
  if (phoneSet.size > 0) {
    const variants = Array.from(phoneSet);
    or.push(
      { whatsapp: { $in: variants } },
      { mobile: { $in: variants } },
      { registered_whatsapp: { $in: variants } }
    );
  }
  const cleanGst = normalizeGstin(gstin);
  if (cleanGst) {
    or.push({ gstin: new RegExp(`^${escapeRegex(cleanGst)}$`, 'i') });
  }
  if (or.length === 0) return null;
  const filter = { deleted_at: null, $or: or };
  if (excludeId) filter._id = { $ne: excludeId };
  return filter;
}

function buildEpcCompanyDupFilter({ email, phone, mobile_number, gstin, gst_number, excludeId = null } = {}) {
  const or = [];
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail) {
    or.push({ email: new RegExp(`^${escapeRegex(cleanEmail)}$`, 'i') });
  }
  const phoneSet = new Set();
  for (const rawPhone of [phone, mobile_number]) {
    if (!rawPhone) continue;
    buildPhoneVariants(rawPhone).forEach((v) => phoneSet.add(v));
  }
  if (phoneSet.size > 0) {
    const variants = Array.from(phoneSet);
    or.push({ mobile_number: { $in: variants } });
  }
  const cleanGst = normalizeGstin(gstin || gst_number);
  if (cleanGst) {
    or.push({ gst_number: new RegExp(`^${escapeRegex(cleanGst)}$`, 'i') });
  }
  if (or.length === 0) return null;
  const filter = { deleted_at: null, $or: or };
  if (excludeId) filter._id = { $ne: excludeId };
  return filter;
}

async function findExistingEpcAccount(EpcAccount, criteria = {}, options = {}) {
  const filter = buildEpcAccountDupFilter(criteria);
  if (!filter) return null;
  let query = EpcAccount.findOne(filter);
  if (options.select) query = query.select(options.select);
  if (options.lean) query = query.lean();
  return query;
}

async function findExistingEpcCompany(EpcCompany, criteria = {}, options = {}) {
  const filter = buildEpcCompanyDupFilter(criteria);
  if (!filter) return null;
  let query = EpcCompany.findOne(filter);
  if (options.select) query = query.select(options.select);
  if (options.lean) query = query.lean();
  return query;
}

module.exports = {
  buildEpcAccountDupFilter,
  buildEpcCompanyDupFilter,
  findExistingEpcAccount,
  findExistingEpcCompany,
};
