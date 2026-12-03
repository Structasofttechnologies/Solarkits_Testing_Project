const { BDEProfile } = require('../../models/india_solarshop_db');

const DEFAULT_KYC_URL = 'https://store.solarkits.in/auth/signup';

const norm = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const escapeHtml = (str = '') =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Parse Step-3 `onboarding_kyc_incentives` payload.
 * Both features remain inactive unless explicitly checked ON by the admin.
 */
const parseOnboardingChecklistConfig = (step3Payload = {}) => {
  const widgetState = step3Payload?.onboarding_kyc_incentives || {};
  const items = Array.isArray(widgetState.items) ? widgetState.items : [];

  const isKycEnabled = items.some(
    (it) =>
      Boolean(it?.checked) &&
      (it.key === 'kyc_gst_verification' || /kyc.*gst|gst.*verification/i.test(String(it?.label || '')))
  );

  const isBdeEnabled = items.some(
    (it) =>
      Boolean(it?.checked) &&
      (it.key === 'regional_bde_support' || /bde/i.test(String(it?.label || '')))
  );

  const rawUrl = String(widgetState.kyc_verification_url || '').trim();
  const kycVerificationUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : DEFAULT_KYC_URL;

  return { isKycEnabled, isBdeEnabled, kycVerificationUrl };
};

/**
 * Load active BDE profiles once per batch and resolve the best regional BDE for a recipient.
 */
const buildBdeLookup = async () => {
  const bdes = BDEProfile
    ? await BDEProfile.find({})
        .select('_id bde_id full_name email mobile_number state_name district_name')
        .lean()
        .catch(() => [])
    : [];

  const byId = new Map();
  const byStateDistrict = new Map();
  const byState = new Map();

  for (const b of bdes) {
    byId.set(String(b._id), b);
    const st = norm(b.state_name);
    const dt = norm(b.district_name);
    if (st && dt && !byStateDistrict.has(`${st}::${dt}`)) {
      byStateDistrict.set(`${st}::${dt}`, b);
    }
    if (st && !byState.has(st)) {
      byState.set(st, b);
    }
  }

  const resolveRecipientBde = ({ assigned_bde_id, state_name, district_name } = {}) => {
    let doc = assigned_bde_id ? byId.get(String(assigned_bde_id)) || null : null;
    const st = norm(state_name);
    const dt = norm(district_name);
    if (!doc && st && dt) doc = byStateDistrict.get(`${st}::${dt}`) || null;
    if (!doc && st) doc = byState.get(st) || null;
    if (!doc) return null;

    return {
      bde_id: doc._id,
      bde_name: doc.full_name || '',
      bde_phone: doc.mobile_number || '',
      bde_email: doc.email || ''
    };
  };

  return { resolveRecipientBde };
};

/**
 * Inject Step-3 KYC Verification CTA and Regional BDE Support blocks into raw email HTML
 * when the corresponding checkboxes are enabled.
 */
const injectOnboardingStep3Blocks = (
  rawHtml = '',
  { isKycEnabled = false, kycVerificationUrl = DEFAULT_KYC_URL, isBdeEnabled = false, bdeInfo = null } = {}
) => {
  const blocks = [];

  if (isKycEnabled && kycVerificationUrl && !String(rawHtml).includes('data-step3-kyc-block')) {
    const safeUrl = escapeHtml(kycVerificationUrl);
    blocks.push(
      `<div data-step3-kyc-block="1" style="margin:18px 0;padding:16px;border:1px solid #a7f3d0;background:#ecfdf5;border-radius:10px;">
        <p style="margin:0 0 8px 0;font-size:14px;font-weight:700;color:#065f46;">Automated KYC &amp; GST Verification</p>
        <p style="margin:0 0 12px 0;font-size:13px;color:#047857;">Verify your GSTIN &amp; complete EPC onboarding to unlock verified B2B partner pricing.</p>
        <a href="${safeUrl}" data-cta-label="Complete KYC & GST Verification" data-cta-slot="kyc_verification_cta" style="display:inline-block;padding:10px 18px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:700;">Verify GSTIN &amp; Complete KYC</a>
      </div>`
    );
  }

  if (isBdeEnabled && bdeInfo && bdeInfo.bde_name && !String(rawHtml).includes('data-step3-bde-block')) {
    const phoneLine = bdeInfo.bde_phone
      ? ` &nbsp;|&nbsp; <strong>Phone:</strong> ${escapeHtml(bdeInfo.bde_phone)}`
      : '';
    const emailLine = bdeInfo.bde_email
      ? ` &nbsp;|&nbsp; <strong>Email:</strong> ${escapeHtml(bdeInfo.bde_email)}`
      : '';
    blocks.push(
      `<div data-step3-bde-block="1" style="margin:18px 0;padding:14px 16px;border:1px solid #c7d2fe;background:#eef2ff;border-radius:10px;">
        <p style="margin:0 0 4px 0;font-size:13px;font-weight:700;color:#312e81;">Dedicated Regional Cluster BDE Support</p>
        <p style="margin:0;font-size:13px;color:#3730a3;"><strong>${escapeHtml(bdeInfo.bde_name)}</strong>${phoneLine}${emailLine}</p>
      </div>`
    );
  }

  if (blocks.length === 0) return rawHtml;

  const combined = blocks.join('\n');
  const html = String(rawHtml || '');
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${combined}\n</body>`);
  }
  return `${html}\n${combined}`;
};

module.exports = {
  DEFAULT_KYC_URL,
  parseOnboardingChecklistConfig,
  buildBdeLookup,
  injectOnboardingStep3Blocks
};
