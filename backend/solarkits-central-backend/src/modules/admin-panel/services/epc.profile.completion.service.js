const EpcProfileCompletionConfig = require('../models/india_solarshop_db/epc_profile_completion_config.schema');
const EpcAccount = require('../../solarshop-india/models/india_solarshop_db/epc_accounts.schema');
const EpcCompanyGst = require('../../solarshop-india/models/india_core_db/epc_company_gst.schema');
const EpcOffice = require('../../solarshop-india/models/india_solarshop_db/epc_offices.schema');
const EpcPreference = require('../../solarshop-india/models/india_solarshop_db/epc_preferences.schema');

const DEFAULT_PROFILE_STEPS = [
  {
    step_key: 'basic_info',
    step_number: 1,
    title: 'Company & Contact Details',
    description: 'EPC company name, primary email address, and WhatsApp number registered.',
    data_source: 'epc_accounts (name, email, whatsapp)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'otp_verification',
    step_number: 2,
    title: 'Email & WhatsApp OTP Verification',
    description: 'Both registered email and WhatsApp number verified via OTP.',
    data_source: 'epc_accounts (is_email_verified, is_whatsapp_verified)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'primary_state_gstin',
    step_number: 3,
    title: 'Primary State & GSTIN Entry',
    description: 'Operating state selected and valid 15-character GSTIN entered.',
    data_source: 'epc_accounts (states, gstin)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'gstin_ekyc_verified',
    step_number: 4,
    title: 'GSTIN eKYC / Admin Verification',
    description: 'GSTIN verified via eKYC lookup or approved by Admin.',
    data_source: 'epc_accounts (is_gstin_active, gst_verification_status) / epc_company_gst',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'legal_trade_details',
    step_number: 5,
    title: 'Legal & Trade Name Confirmation',
    description: 'GSTIN legal name and trade name synced and confirmed on profile.',
    data_source: 'epc_accounts (gstin_legal_name, gstin_trade_name)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'home_office_address',
    step_number: 6,
    title: 'Home Office Address & Pincode',
    description: 'Primary/Home office address and pincode saved in EPC Profile.',
    data_source: 'epc_offices (is_home_office, address, pincode)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'office_geo_photo',
    step_number: 7,
    title: 'Office District Tagging & Photo',
    description: 'Office mapped to district/state with office photo uploaded.',
    data_source: 'epc_offices (district_id, photo_url)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'business_preferences',
    step_number: 8,
    title: 'Business & Kit Preferences',
    description: 'Industry verticals, categories, and preferred solar kits submitted.',
    data_source: 'epc_preferences (status = submitted)',
    is_required: true,
    is_active: true
  },
  {
    step_key: 'authorized_contacts',
    step_number: 9,
    title: 'Authorized Contact / Sub-User Setup',
    description: 'Office contact person & phone added, or team sub-user configured.',
    data_source: 'epc_offices (contact_person, contact_phone) / epc_accounts (parent_account_id)',
    is_required: false,
    is_active: true
  }
];

function isValidGstinValue(gstin) {
  if (!gstin) return false;
  const cleaned = String(gstin).trim().toUpperCase();
  if (!cleaned || ['PENDING', 'UNREGISTERED', 'N/A', 'NA', 'NONE'].includes(cleaned)) {
    return false;
  }
  return cleaned.length === 15;
}

async function ensureProfileCompletionSteps() {
  const count = await EpcProfileCompletionConfig.countDocuments();
  if (count === 0) {
    await EpcProfileCompletionConfig.insertMany(DEFAULT_PROFILE_STEPS);
  }
  return EpcProfileCompletionConfig.find({}).sort({ step_number: 1 }).lean();
}

async function getProfileCompletionSteps() {
  return ensureProfileCompletionSteps();
}

function isCustomQuestionAnswered(stepKey, answers = []) {
  const entry = (answers || []).find((a) => a.step_key === stepKey);
  if (!entry || entry.answer === null || entry.answer === undefined) return false;
  if (Array.isArray(entry.answer)) return entry.answer.length > 0;
  if (typeof entry.answer === 'boolean') return true;
  return String(entry.answer).trim().length > 0;
}

function evaluateStepAgainstData(step, { epc, gstDocs, offices, pref, subUserCount }) {
  if (step.is_custom_question) {
    return isCustomQuestionAnswered(step.step_key, epc?.profile_question_answers || []);
  }
  const stepKey = step.step_key;
  switch (stepKey) {
    case 'basic_info':
      return Boolean(epc?.name && epc?.email && epc?.whatsapp);
    case 'otp_verification':
      return Boolean(epc?.is_email_verified && epc?.is_whatsapp_verified);
    case 'primary_state_gstin':
      return Boolean((epc?.states?.length > 0 || gstDocs.length > 0) && isValidGstinValue(epc?.gstin));
    case 'gstin_ekyc_verified':
      return Boolean(
        epc?.is_gstin_active === true ||
        ['verified_automatic', 'verified_admin'].includes(epc?.gst_verification_status) ||
        gstDocs.some((g) => g.verification_status === 'verified_admin')
      );
    case 'legal_trade_details':
      return Boolean(
        epc?.gstin_legal_name ||
        epc?.gstin_trade_name ||
        gstDocs.some((g) => g.legal_name || g.trade_name)
      );
    case 'home_office_address':
      return offices.some((o) => o.is_home_office && o.address && o.pincode);
    case 'office_geo_photo':
      return offices.some((o) => o.district_id && o.photo_url);
    case 'business_preferences':
      return pref?.status === 'submitted';
    case 'authorized_contacts':
      return Boolean(
        subUserCount > 0 ||
        offices.some((o) => o.contact_person && o.contact_phone)
      );
    default:
      return false;
  }
}

async function evaluateEpcProfileCompletion(epcId, preloadedSteps = null, options = {}) {
  const steps = preloadedSteps || (await ensureProfileCompletionSteps());
  const activeSteps = steps.filter((s) => s.is_active !== false && s.visibility !== 'hide');

  const epc = await EpcAccount.findById(epcId).lean();
  if (!epc) {
    return {
      epc_id: epcId,
      completed_steps: 0,
      total_active_steps: activeSteps.length,
      completed_required_steps: 0,
      total_required_steps: activeSteps.filter((s) => s.is_required).length,
      completion_percent: 0,
      is_profile_complete: false,
      steps_status: [],
      missing_steps: activeSteps.map((s) => ({ step_key: s.step_key, title: s.title, is_required: s.is_required }))
    };
  }

  const [gstDocs, offices, pref, subUserCount] = await Promise.all([
    epc.company_id
      ? EpcCompanyGst.find({ company_id: epc.company_id }).lean()
      : Promise.resolve([]),
    EpcOffice.find({ account_id: epc._id, deleted_at: null, is_active: true }).lean(),
    EpcPreference.findOne({ epc_id: epc._id }).lean(),
    EpcAccount.countDocuments({ parent_account_id: epc._id })
  ]);

  const context = { epc, gstDocs, offices, pref, subUserCount };
  const answerMap = new Map((epc.profile_question_answers || []).map((a) => [a.step_key, a.answer]));
  const stepsStatus = activeSteps.map((step) => {
    const completed = evaluateStepAgainstData(step, context);
    return {
      step_key: step.step_key,
      step_number: step.step_number,
      title: step.title,
      description: step.description || '',
      is_required: step.is_required !== false,
      is_custom_question: Boolean(step.is_custom_question),
      question_type: step.question_type || 'system_step',
      field_category: step.field_category || 'business',
      completion_weight: Number(step.completion_weight ?? 1),
      editable_by: step.editable_by || 'epc',
      verification_required: Boolean(step.verification_required),
      options: step.options || [],
      answer: answerMap.has(step.step_key) ? answerMap.get(step.step_key) : null,
      completed
    };
  });

  const requiredSteps = stepsStatus.filter((s) => s.is_required);
  const completedRequired = requiredSteps.filter((s) => s.completed);
  const completedAll = stepsStatus.filter((s) => s.completed);
  const missingSteps = stepsStatus
    .filter((s) => s.is_required && !s.completed)
    .map((s) => ({ step_key: s.step_key, title: s.title, step_number: s.step_number }));

  const totalReq = requiredSteps.length || activeSteps.length;
  const completedReqCount = requiredSteps.length > 0 ? completedRequired.length : completedAll.length;

  // Weighted completion calculation (falls back to equal-weight mandatory ratio when weights are 1)
  const useWeighted = options.scoring_mode === 'weighted' || activeSteps.some((s) => Number(s.completion_weight ?? 1) !== 1);
  let completionPercent = 0;
  if (useWeighted) {
    const totalWeight = stepsStatus.reduce((sum, s) => sum + Math.max(0, Number(s.completion_weight ?? 1)), 0);
    const completedWeight = stepsStatus
      .filter((s) => s.completed)
      .reduce((sum, s) => sum + Math.max(0, Number(s.completion_weight ?? 1)), 0);
    completionPercent = totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0;
  } else {
    completionPercent = totalReq > 0 ? Math.round((completedReqCount / totalReq) * 100) : 0;
  }

  const isProfileComplete = totalReq > 0 && completedReqCount >= totalReq;
  const hasPendingGstVerification = epc?.gst_verification_status === 'pending_admin';
  let profileStatus = epc?.profile_status;
  if (profileStatus !== 'rejected_rework') {
    if (completedAll.length === 0) profileStatus = 'not_started';
    else if (isProfileComplete) profileStatus = 'completed';
    else if (hasPendingGstVerification) profileStatus = 'under_verification';
    else profileStatus = 'in_progress';
  }

  return {
    epc_id: epc._id,
    completed_steps: completedAll.length,
    total_active_steps: activeSteps.length,
    completed_required_steps: completedReqCount,
    total_required_steps: totalReq,
    completion_percent: completionPercent,
    is_profile_complete: isProfileComplete,
    profile_status: profileStatus,
    steps_status: stepsStatus,
    missing_steps: missingSteps
  };
}

module.exports = {
  DEFAULT_PROFILE_STEPS,
  ensureProfileCompletionSteps,
  getProfileCompletionSteps,
  evaluateEpcProfileCompletion,
  isValidGstinValue
};
