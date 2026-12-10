/**
 * Shared identity normalization & duplicate-key error handling utilities.
 */

function normalizeEmail(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  return cleaned || null;
}

function normalizePhone10(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

function buildPhoneVariants(raw) {
  const p10 = normalizePhone10(raw);
  if (!p10) {
    const trimmed = raw ? String(raw).trim() : '';
    return trimmed ? [trimmed] : [];
  }
  const set = new Set([p10, `+91${p10}`, `91${p10}`, `0${p10}`, `+91 ${p10}`, `+91-${p10}`]);
  if (raw && String(raw).trim()) set.add(String(raw).trim());
  return Array.from(set);
}

function normalizeGstin(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  return cleaned || null;
}

function extractPanFromGstin(gstin) {
  const clean = normalizeGstin(gstin);
  if (!clean || clean.length < 12) return null;
  return clean.slice(2, 12);
}

function normalizePan(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  return cleaned || null;
}

function handleDuplicateKeyError(res, err, fallbackMessage = 'Duplicate record already exists.') {
  if (!err || (err.code !== 11000 && !String(err.message || '').includes('E11000'))) {
    return false;
  }
  const keyPattern = err.keyPattern || {};
  const msgStr = String(err.message || '').toLowerCase();
  let fieldLabel = 'record';
  if (keyPattern.email || msgStr.includes('email')) fieldLabel = 'email';
  else if (keyPattern.whatsapp || keyPattern.mobile || keyPattern.phone || msgStr.includes('whatsapp') || msgStr.includes('mobile') || msgStr.includes('phone')) fieldLabel = 'phone number';
  else if (keyPattern.gstin || keyPattern.gst_number || msgStr.includes('gst')) fieldLabel = 'GSTIN';
  else if (keyPattern.pan_number || keyPattern.pan || msgStr.includes('pan')) fieldLabel = 'PAN number';
  else if (keyPattern.aadhaar_number || msgStr.includes('aadhaar')) fieldLabel = 'Aadhaar number';

  res.status(409).json({
    success: false,
    status: 'error',
    code: 'DUPLICATE_RECORD',
    message: `This ${fieldLabel} is already registered.`,
  });
  return true;
}

module.exports = {
  normalizeEmail,
  normalizePhone10,
  buildPhoneVariants,
  normalizeGstin,
  extractPanFromGstin,
  normalizePan,
  handleDuplicateKeyError,
};

