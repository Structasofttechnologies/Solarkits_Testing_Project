/**
 * gst.verification.service.js
 *
 * Provider-agnostic GST verification service.
 * Performs format validation, calls provider adapter, resolves geolocation references,
 * and writes audit log to gst_verification_logs.
 *
 * Phase R2 — Reseller Management System
 */

const { verifyGstin } = require('../utils/gst.adapter');
const { GstVerificationLog } = require('../models/india_solarshop_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');

const escapeRegex = (s = '') => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseValidDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  const s = String(raw).trim();
  if (!s) return null;
  // Handle DD/MM/YYYY or DD-MM-YYYY returned by some GST APIs
  const dmyMatch = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmyMatch) {
    const dt = new Date(`${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}T00:00:00.000Z`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function extractPincode(result = {}) {
  if (result.pincode && /^\d{6}$/.test(String(result.pincode).trim())) {
    return String(result.pincode).trim();
  }
  if (result.principal_address?.addr?.pncd) {
    return String(result.principal_address.addr.pncd).trim();
  }
  if (result.principal_address?.pncd) {
    return String(result.principal_address.pncd).trim();
  }
  const rawAddr = typeof result.address === 'string'
    ? result.address
    : (typeof result.principal_address === 'string' ? result.principal_address : '');
  const m = rawAddr.match(/\b([1-9]\d{5})\b/);
  return m ? m[1] : null;
}

async function resolveGstGeoRefs(result = {}) {
  let derivedStateId = null;
  let derivedDistrictId = null;
  try {
    const stateName = String(result.registration_state || result.state_name || '').trim();
    const districtName = String(result.district_name || result.district || '').trim();
    const pincode = extractPincode(result);

    if (stateName) {
      const stateDoc = await GeoLevel1.findOne({
        name: new RegExp(`^${escapeRegex(stateName)}$`, 'i'),
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
      }).select('_id').lean();
      if (stateDoc?._id) derivedStateId = stateDoc._id;
    }

    if (pincode) {
      const pinDistrict = await GeoLevel2.findOne({
        'pincodes.pincode': pincode,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
      }).select('_id level_1').lean();
      if (pinDistrict?._id) {
        derivedDistrictId = pinDistrict._id;
        if (!derivedStateId && pinDistrict.level_1) derivedStateId = pinDistrict.level_1;
      }
    }

    if (!derivedDistrictId && districtName) {
      const distQuery = {
        name: new RegExp(`^${escapeRegex(districtName)}$`, 'i'),
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
      };
      if (derivedStateId) distQuery.level_1 = derivedStateId;
      const distDoc = await GeoLevel2.findOne(distQuery).select('_id level_1').lean();
      if (distDoc?._id) {
        derivedDistrictId = distDoc._id;
        if (!derivedStateId && distDoc.level_1) derivedStateId = distDoc.level_1;
      }
    }
  } catch (geoErr) {
    console.warn('[gst.verification.service] Geo resolution warn:', geoErr.message);
  }
  return { derivedStateId, derivedDistrictId };
}

/**
 * Perform GST verification and save result log.
 *
 * @param {object} params
 * @param {string} params.gstin - 15 character GSTIN string
 * @param {string} [params.entity_type] - 'reseller' | 'epc_buyer'
 * @param {string|ObjectId} [params.entity_id] - Target entity ID
 * @param {string|ObjectId} [params.verified_by] - 'system' or cms_user ID / reseller ID
 * @param {object} [params.options] - Provider override options
 */
async function performGstVerification({
  gstin,
  entity_type = 'reseller',
  entity_id = null,
  verified_by = 'system',
  options = {},
}) {
  const result = await verifyGstin(gstin, options);

  const registrationDate = parseValidDate(
    result.registration_date ||
    result.date_of_registration ||
    result.raw_response?.data?.date_of_registration ||
    result.raw_response?.data?.rgdt ||
    null
  );
  const pincode = extractPincode(result);
  const { derivedStateId, derivedDistrictId } = result.is_valid
    ? await resolveGstGeoRefs({ ...result, pincode })
    : { derivedStateId: null, derivedDistrictId: null };

  const principalAddressObj = (result.principal_address && typeof result.principal_address === 'object')
    ? result.principal_address
    : (result.address || result.principal_address || pincode
      ? {
          addr: typeof result.address === 'string' ? result.address : (result.principal_address || null),
          pncd: pincode || null,
          dst: result.district_name || result.district || null,
          stcd: result.registration_state || result.state_name || null,
        }
      : null);

  let logId = null;
  try {
    // Save structured verification log
    const logDoc = await GstVerificationLog.create({
      entity_type,
      entity_id,
      gstin: result.gstin,
      provider: result.provider,
      request_payload: { gstin, entity_type, entity_id },
      response_snapshot: result.raw_response || {},
      legal_name: result.legal_name,
      trade_name: result.trade_name,
      business_status: result.business_status,
      registration_state: result.registration_state,
      derived_state_id: derivedStateId,
      derived_district_id: derivedDistrictId,
      is_valid: result.is_valid,
      error_message: result.error_message,
      verified_by: String(verified_by),
      verified_at: new Date(),
      provider_reference_id: result.provider_reference_id || null,
      registration_date: registrationDate,
      principal_address: principalAddressObj,
      taxpayer_type: result.taxpayer_type || null,
      normalized_status: result.normalized_status || (result.is_valid ? 'active' : 'inactive'),
      has_registered_mobile: Boolean(result.has_registered_mobile),
      registered_mobile_masked: result.registered_mobile_masked || null,
      registered_mobile_last3: result.registered_mobile_last3 || null,
      registered_mobile_suffix: result.registered_mobile_suffix || null,
      registered_mobile_hash: result.registered_mobile_hash || null,
    });
    logId = logDoc?._id || null;
  } catch (logErr) {
    console.warn('[gst.verification.service] Error saving log:', logErr.message);
  }

  return {
    ...result,
    registration_date: registrationDate,
    date_of_registration: registrationDate,
    pincode: pincode || result.pincode || null,
    derived_state_id: derivedStateId,
    derived_district_id: derivedDistrictId,
    log_id: logId,
  };
}

module.exports = {
  performGstVerification,
  parseValidDate,
  extractPincode,
  resolveGstGeoRefs,
};
