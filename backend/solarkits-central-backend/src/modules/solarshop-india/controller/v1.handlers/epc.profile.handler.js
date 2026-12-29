const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const EpcAccount = require('../../models/india_solarshop_db/epc_accounts.schema');
const EpcCompany = require('../../models/india_core_db/epc_companies.schema');
const EpcCompanyGst = require('../../models/india_core_db/epc_company_gst.schema');
const EpcOffice = require('../../models/india_solarshop_db/epc_offices.schema');
const EpcWarehouse = require('../../models/india_solarshop_db/epc_warehouses.schema');
const { resolveLocationCategory, syncEpcLocationCategory } = require('../../../admin-panel/services/location.classification.service');
const { validateCheckoutDistrictPincode } = require('../../../admin-panel/services/epc.offline.checkout.service');
const GeoLevel1 = require('../../models/geolocation_db/geo_level_1.schema');
const GeoLevel2 = require('../../models/geolocation_db/geo_level_2.schema');
const EpcType = require('../../../admin-panel/models/india_solarshop_db/epc_types.schema');
const { validateGstStateMatch } = require('../../../../utils/gstStateCodes');
const syncVersion = require('../../../../utils/syncVersion.util');
const { buildPhoneVariants, normalizePhone10, handleDuplicateKeyError } = require('../../../../utils/identity.util');
const { promoteMatchingSegmentLeads } = require('../../../admin-panel/marketing/services/segmentPromotion.service');

/**
 * Helper to resolve account & company from request
 */
async function resolveAccountAndCompany(req) {
  const account_id = req.user?.account_id || req.user?.id || req.user?._id;
  if (!account_id) throw new Error('Unauthorized');

  const account = await EpcAccount.findOne({ _id: account_id, deleted_at: null });
  if (!account) throw new Error('Account not found');

  let company = null;
  if (account.company_id) {
    company = await EpcCompany.findOne({ _id: account.company_id, deleted_at: null });
  } else if (account.email) {
    const escaped = String(account.email).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    company = await EpcCompany.findOne({
      email: new RegExp(`^${escaped}$`, 'i'),
      deleted_at: null,
      is_archived: { $ne: true }
    });
  }

  return { account, company };
}

// ─── GET /api/india/v1/shop/epc/profile ──────────────────────────────────────
const get_epc_profile = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);

    // 1. Fetch all GST records for this company
    let gstRecords = [];
    if (company?._id) {
      gstRecords = await EpcCompanyGst.find({
        company_id: company._id,
        deleted_at: null,
        verification_status: { $ne: 'rejected' }
      }).lean();
    }

    // Separate verified onboarded states vs pending-admin verification states
    const onboardedStates = [];
    const pendingVerificationStates = [];
    const stateIdsFound = new Set();
    const verifiedGstNumbers = new Set();
    const pendingStateIdsFound = new Set();

    const allGeoIdsToFetch = new Set([
      ...gstRecords.map(g => g.state_id?.toString()).filter(Boolean),
      ...(company?.working_states || []).map(s => s?.toString()).filter(Boolean),
      ...(account.states || []).map(s => s?.toString()).filter(Boolean)
    ]);
    const geoDocs = allGeoIdsToFetch.size > 0
      ? await GeoLevel1.find({ _id: { $in: [...allGeoIdsToFetch] } }).select('name created_at').lean()
      : [];
    const geoMap = new Map(geoDocs.map(g => [g._id.toString(), g]));

    for (const gst of gstRecords) {
      const sIdStr = gst.state_id?.toString();
      const stateDoc = sIdStr ? geoMap.get(sIdStr) : null;
      const cleanGstNum = String(gst.gst_number || '').trim().toUpperCase();
      const isGstVerified = ['verified_automatic', 'verified_admin'].includes(gst.verification_status);
      if (isGstVerified) {
        if (sIdStr) stateIdsFound.add(sIdStr);
        if (cleanGstNum) verifiedGstNumbers.add(cleanGstNum);
        onboardedStates.push({
          id: gst._id,
          state_id: sIdStr,
          state_name: stateDoc ? stateDoc.name : 'Unknown State',
          gst_number: gst.gst_number,
          verification_status: gst.verification_status || 'verified_admin',
          created_at: gst.created_at,
          is_verified: true,
        });
      } else if (gst.verification_status === 'pending_admin') {
        if (sIdStr) pendingStateIdsFound.add(sIdStr);
        pendingVerificationStates.push({
          id: gst._id,
          state_id: sIdStr,
          state_name: stateDoc ? stateDoc.name : 'Unknown State',
          gst_number: gst.gst_number,
          verification_status: 'pending_admin',
          verification_context: gst.verification_context || 'multi_state_profile',
          created_at: gst.created_at,
          is_verified: false,
        });
      }
    }

    // Include primary account state if account GSTIN itself is Admin-verified and not yet in EpcCompanyGst
    const isAccountGstVerified =
      Boolean(account.is_gstin_active) ||
      ['verified_automatic', 'verified_admin'].includes(account.gst_verification_status);

    if (account.gstin && account.states?.length > 0) {
      const primarySid = account.states[0].toString();
      const stateDoc = geoMap.get(primarySid);
      const cleanAccGst = String(account.gstin || '').trim().toUpperCase();
      if (isAccountGstVerified && !stateIdsFound.has(primarySid) && stateDoc) {
        stateIdsFound.add(primarySid);
        if (cleanAccGst) verifiedGstNumbers.add(cleanAccGst);
        onboardedStates.push({
          id: `acct_${primarySid}`,
          state_id: primarySid,
          state_name: stateDoc.name,
          gst_number: account.gstin,
          verification_status: account.gst_verification_status || 'verified_admin',
          created_at: account.gstin_verified_at || account.created_at || new Date(),
          is_verified: true,
        });
      } else if (account.gst_verification_status === 'pending_admin' && !stateIdsFound.has(primarySid) && !pendingStateIdsFound.has(primarySid) && stateDoc) {
        pendingStateIdsFound.add(primarySid);
        pendingVerificationStates.push({
          id: `acct_pending_${primarySid}`,
          state_id: primarySid,
          state_name: stateDoc.name,
          gst_number: account.gstin,
          verification_status: 'pending_admin',
          verification_context: account.gst_verification_context || 'signup',
          created_at: account.updated_at || account.created_at || new Date(),
          is_verified: false,
        });
      }
    }

    // Also include states & districts verified via Approved EPC Warehouses
    const verifiedWarehouses = await EpcWarehouse.find({
      deleted_at: null,
      gst_verification_status: 'verified',
      status: 'active',
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    })
      .select('state_id state_name district_id district_name gstin updated_at created_at')
      .lean();

    for (const wh of verifiedWarehouses) {
      const wSid = wh.state_id ? String(wh.state_id) : '';
      const cleanWhGst = String(wh.gstin || '').trim().toUpperCase();
      if (!wSid || stateIdsFound.has(wSid) || !cleanWhGst) continue;
      stateIdsFound.add(wSid);
      verifiedGstNumbers.add(cleanWhGst);
      const stDoc = geoMap.get(wSid);
      onboardedStates.push({
        id: `wh_${wSid}`,
        state_id: wSid,
        state_name: stDoc?.name || wh.state_name || 'State',
        gst_number: cleanWhGst,
        verification_status: 'verified_admin',
        created_at: wh.updated_at || wh.created_at || new Date(),
        is_verified: true,
        source: 'warehouse',
      });
    }

    // Never show a state or GSTIN as Pending Admin if it is already Active/Verified
    const filteredPendingVerificationStates = pendingVerificationStates.filter((p) => {
      const pStateId = p.state_id ? String(p.state_id) : '';
      const pGst = String(p.gst_number || '').trim().toUpperCase();
      if (pStateId && stateIdsFound.has(pStateId)) return false;
      if (pGst && verifiedGstNumbers.has(pGst)) return false;
      return true;
    });

    // Compute Govt/Directory-registered states from company.working_states that are not yet GST-verified
    const workingStateIds = (company?.working_states || []).map(s => s.toString());
    const pendingRegisteredStates = [];
    const registeredStateNames = [];
    for (const wId of workingStateIds) {
      const stDoc = geoMap.get(wId);
      if (!stDoc) continue;
      registeredStateNames.push(stDoc.name);
      if (!stateIdsFound.has(wId) && !pendingStateIdsFound.has(wId)) {
        pendingRegisteredStates.push({
          state_id: wId,
          state_name: stDoc.name,
        });
      }
    }
    const isMultiStateRegistered = workingStateIds.length > 1;

    // 2. Fetch all offices
    const query = {
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    };

    const offices = await EpcOffice.find(query)
      .sort({ is_home_office: -1, created_at: -1 })
      .lean();

    // 3. Extract unique activated districts from offices & account
    const activatedDistrictsMap = new Map();
    for (const off of offices) {
      if (off.district_id && off.district_name) {
        activatedDistrictsMap.set(off.district_id.toString(), {
          district_id: off.district_id.toString(),
          district_name: off.district_name,
          state_id: off.state_id?.toString(),
          state_name: off.state_name
        });
      }
    }

    for (const wh of verifiedWarehouses) {
      if (wh.district_id && wh.district_name) {
        activatedDistrictsMap.set(wh.district_id.toString(), {
          district_id: wh.district_id.toString(),
          district_name: wh.district_name,
          state_id: wh.state_id?.toString(),
          state_name: wh.state_name || ''
        });
      }
    }

    if (account.districts && account.districts.length > 0) {
      for (const dId of account.districts) {
        const dIdStr = dId.toString();
        if (!activatedDistrictsMap.has(dIdStr)) {
          const dDoc = await GeoLevel2.findById(dId).populate('level_1', 'name').lean();
          if (dDoc) {
            activatedDistrictsMap.set(dIdStr, {
              district_id: dIdStr,
              district_name: dDoc.name,
              state_id: dDoc.level_1?._id?.toString() || dDoc.level_1?.toString(),
              state_name: dDoc.level_1?.name || ''
            });
          }
        }
      }
    }

    // 4. Sub-users count
    const teamUsersCount = await EpcAccount.countDocuments({
      deleted_at: null,
      $or: [
        { parent_account_id: account._id },
        ...(company?._id ? [{ company_id: company._id, _id: { $ne: account._id } }] : [])
      ]
    });

    // 5. Resolve EPC Classification Type
    let epcTypeDoc = null;
    if (account.epc_type_id) {
      epcTypeDoc = await EpcType.findById(account.epc_type_id).lean();
    } else if (account.epc_type) {
      epcTypeDoc = await EpcType.findOne({
        $or: [
          { name: new RegExp(`^${account.epc_type.trim()}$`, 'i') },
          { code: account.epc_type.trim().toLowerCase() }
        ],
        deleted_at: null
      }).lean();
    }

    return res.status(200).json({
      success: true,
      account: {
        id: account._id,
        name: account.name,
        email: account.email,
        whatsapp: account.whatsapp,
        role: account.role || 'owner',
        status: account.status,
        company_id: account.company_id,
        onboarding_source: account.onboarding_source,
        gstin: account.gstin || null,
        is_gstin_active: Boolean(account.is_gstin_active),
        gst_verification_status: account.gst_verification_status || 'unverified',
        gst_verification_context: account.gst_verification_context || null,
        epc_type: account.epc_type || epcTypeDoc?.name || 'Solar EPC Contractor',
        epc_type_id: account.epc_type_id || epcTypeDoc?._id || null,
        epc_type_details: epcTypeDoc ? {
          id: epcTypeDoc._id,
          name: epcTypeDoc.name,
          code: epcTypeDoc.code,
          badge_color: epcTypeDoc.badge_color || 'emerald',
          description: epcTypeDoc.description || '',
        } : null,
      },
      company: company ? {
        id: company._id,
        name: company.name,
        legal_name: company.legal_name,
        brand_name: company.brand_name,
        email: company.email,
      } : null,
      onboarded_states: onboardedStates,
      pending_verification_states: filteredPendingVerificationStates,
      pending_registered_states: pendingRegisteredStates,
      registered_state_names: registeredStateNames,
      is_multi_state_registered: isMultiStateRegistered,
      offices: offices.map(o => ({
        ...o,
        id: o._id.toString()
      })),
      activated_districts: Array.from(activatedDistrictsMap.values()),
      stats: {
        total_states: onboardedStates.length,
        total_offices: offices.length,
        total_home_offices: offices.filter(o => o.is_home_office).length,
        total_team_users: teamUsersCount,
      }
    });

  } catch (error) {
    console.error('get_epc_profile error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch profile' });
  }
};

// ─── POST /api/india/v1/shop/epc/gst/lookup ─────────────────────────────────
const lookup_gst_details = async (req, res) => {
  try {
    const { gst_number, state_id } = req.body;
    if (!gst_number) {
      return res.status(400).json({ success: false, message: 'GSTIN number is required' });
    }

    const cleanGst = gst_number.trim().toUpperCase();
    if (cleanGst.length !== 15) {
      return res.status(400).json({ success: false, message: 'GSTIN must be exactly 15 characters' });
    }

    // If state_id provided, cross check state code
    if (state_id) {
      const stateDoc = await GeoLevel1.findById(state_id).lean();
      if (stateDoc) {
        const stateMatch = validateGstStateMatch(stateDoc.name, cleanGst);
        if (!stateMatch.isValid) {
          return res.status(400).json({
            success: false,
            message: stateMatch.message || `GSTIN state code mismatch for ${stateDoc.name}.`
          });
        }
      }
    }

    // Call performGstVerification so GST logs, registration_date & derived geo refs are persisted
    const { performGstVerification } = require('../../../admin-panel/services/gst.verification.service');
    const result = await performGstVerification({
      gstin: cleanGst,
      entity_type: 'epc_buyer',
      entity_id: req.user?.id || null,
      verified_by: req.user?.id || 'epc_profile_lookup',
    });

    if (!result || result.is_valid === false) {
      return res.status(400).json({
        success: false,
        message: result?.error_message || 'GSTIN verification failed or status is inactive in tax portal.'
      });
    }

    return res.status(200).json({
      success: true,
      verified: true,
      gstin: cleanGst,
      legal_name: result.legal_name || result.business_name || 'REGISTERED EPC ENTITY',
      trade_name: result.trade_name || result.business_name || result.legal_name || 'SOLARKITS EPC PARTNER',
      address: result.address || result.principal_address || null,
      state_name: result.state_name || result.registration_state || null,
      district_name: result.district_name || result.district || null,
      pincode: result.pincode || null,
      registration_date: result.registration_date || result.date_of_registration || null,
      derived_state_id: result.derived_state_id || null,
      derived_district_id: result.derived_district_id || null,
      log_id: result.log_id || null,
      pan_number: result.pan_number || cleanGst.substring(2, 12),
      status: result.business_status || result.gstin_status || 'Active'
    });

  } catch (error) {
    console.error('lookup_gst_details error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to verify GST'
    });
  }
};

// ─── POST /api/india/v1/shop/epc/onboard-state ──────────────────────────────
const onboard_state_gst = async (req, res) => {
  try {
    const { state_id, gst_number, legal_name, trade_name } = req.body;
    const { account } = await resolveAccountAndCompany(req);

    // Permission check: only admin / owner can onboard new states
    const isOwnerOrAdmin = !account.parent_account_id || account.role === 'admin' || account.role === 'owner';
    if (!isOwnerOrAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only the EPC Admin / Owner has permission to onboard new states.'
      });
    }

    if (!state_id || !gst_number) {
      return res.status(400).json({ success: false, message: 'State and GST number are required' });
    }

    const formattedGst = gst_number.trim().toUpperCase();
    if (formattedGst.length !== 15) {
      return res.status(400).json({ success: false, message: 'GSTIN must be 15 characters' });
    }

    const stateDoc = await GeoLevel1.findById(state_id);
    if (!stateDoc) {
      return res.status(404).json({ success: false, message: 'State not found' });
    }

    // ── REQUIREMENT 1: Cross-check first 2 digits of GST against selected State ──
    const stateMatch = validateGstStateMatch(stateDoc.name, formattedGst);
    if (!stateMatch.isValid) {
      return res.status(400).json({
        success: false,
        message: stateMatch.message || `GST number ${formattedGst} does not belong to ${stateDoc.name}.`
      });
    }

    // Check duplicate GST across EpcCompanyGst and EpcAccount (even if account.company_id is null)
    const conflictGst = await EpcCompanyGst.findOne({
      gst_number: formattedGst,
      ...(account.company_id ? { company_id: { $ne: account.company_id } } : {}),
      deleted_at: null
    }).lean();
    if (conflictGst) {
      return res.status(409).json({
        success: false,
        message: `GST number ${formattedGst} is already registered under another entity.`
      });
    }
    const conflictAccountGst = await EpcAccount.findOne({
      gstin: formattedGst,
      _id: { $ne: account._id },
      deleted_at: null
    }).lean();
    if (conflictAccountGst) {
      return res.status(409).json({
        success: false,
        message: `GST number ${formattedGst} is already linked to another EPC account.`
      });
    }

    if (account.company_id) {
      // Enforce 1 GSTIN per state per EPC company
      const existingStateGst = await EpcCompanyGst.findOne({
        company_id: account.company_id,
        state_id: stateDoc._id,
        deleted_at: null
      }).lean();
      if (existingStateGst) {
        return res.status(409).json({
          success: false,
          message: `Only one GSTIN can be registered per state. A GSTIN (${existingStateGst.gst_number}) is already registered for ${stateDoc.name}.`
        });
      }

      // Check that GSTIN is DIFFERENT from GSTINs already registered in other states for THIS company
      const ownExistingGst = await EpcCompanyGst.findOne({
        company_id: account.company_id,
        gst_number: formattedGst,
        state_id: { $ne: state_id },
        deleted_at: null,
        verification_status: { $ne: 'rejected' }
      }).lean();
      if (ownExistingGst) {
        return res.status(400).json({
          success: false,
          message: `GSTIN ${formattedGst} is already used for another state. Please enter the unique GSTIN registered in ${stateDoc.name}.`
        });
      }
    }

    if (account.gstin && String(account.gstin).trim().toUpperCase() === formattedGst) {
      const primarySid = account.states?.[0]?.toString();
      if (primarySid && primarySid !== String(state_id)) {
        return res.status(400).json({
          success: false,
          message: `GSTIN ${formattedGst} is already registered for your primary state. Please enter a different GSTIN for ${stateDoc.name}.`
        });
      }
    }

    // If account doesn't have a company yet, find by email/phone/GSTIN or create one
    let companyId = account.company_id;
    if (!companyId) {
      const { findExistingEpcCompany } = require('../../utils/epcDedup.util');
      const existingCompany = await findExistingEpcCompany(EpcCompany, {
        email: account.email,
        phone: account.whatsapp || account.mobile || account.registered_whatsapp,
        gstin: formattedGst || account.gstin,
      });
      if (existingCompany) {
        companyId = existingCompany._id;
      } else {
        const company = await EpcCompany.create({
          name: trade_name || legal_name || account.name,
          legal_name: legal_name || account.name,
          brand_name: trade_name || null,
          email: account.email,
          mobile_number: account.whatsapp || account.mobile || null,
          gst_number: formattedGst || account.gstin || null,
          source: 'verified',
          // Do NOT add unverified state_id to working_states until Admin approves via promoteToVerifiedEpc
          working_states: []
        });
        companyId = company._id;
      }
      account.company_id = companyId;
      await account.save();
    } else {
      const company = await EpcCompany.findById(companyId);
      if (company) {
        let dirty = false;
        if (legal_name && !company.legal_name) {
          company.legal_name = legal_name;
          dirty = true;
        }
        if (trade_name && !company.brand_name) {
          company.brand_name = trade_name;
          dirty = true;
        }
        if (dirty) await company.save();
      }
    }

    // Keep multi-state GST submissions strictly in EpcCompanyGst (avoid duplicating onto EpcAccount as a second signup/pending row)
    // promoteToVerifiedEpc will populate account.gstin & mark verified_admin once Admin approves.

    // Upsert GST record as pending_admin
    const gstRecord = await EpcCompanyGst.findOneAndUpdate(
      { company_id: companyId, state_id: state_id },
      {
        gst_number: formattedGst,
        verification_status: 'pending_admin',
        verification_context: 'multi_state_profile',
        requested_by_account_id: account._id,
        legal_name: legal_name || account.name,
        trade_name: trade_name || account.name,
        deleted_at: null
      },
      { upsert: true, new: true }
    );

    try {
      const { sendAdminNotification } = require('../../../admin-panel/services/admin.notification.service');
      await sendAdminNotification({
        title: `Multi-State GST Verification: ${trade_name || legal_name || account.name}`,
        message: `${account.name} submitted GSTIN ${formattedGst} for ${stateDoc.name}. Please review and verify.`,
        type: 'epc_multi_state_gst_verification',
        priority: 'normal',
        meta: {
          account_id: String(account._id),
          company_id: String(companyId),
          state_id: String(state_id),
          gst_number: formattedGst,
          context: 'multi_state_profile'
        }
      });
    } catch (notifErr) {
      console.warn('[onboard_state_gst] Admin notification notice:', notifErr.message);
    }

    syncVersion.bump(['epcs', 'kyc', 'notifications', 'accounts']);
    return res.status(200).json({
      success: true,
      pending_admin: true,
      message: `GSTIN ${formattedGst} for ${stateDoc.name} submitted for Admin verification. Once Admin verifies it, ${stateDoc.name} will become active!`,
      data: {
        id: gstRecord._id,
        state_id: state_id,
        state_name: stateDoc.name,
        gst_number: formattedGst,
        verification_status: 'pending_admin',
        is_verified: false,
        created_at: gstRecord.created_at
      }
    });

  } catch (error) {
    console.error('onboard_state_gst error:', error);
    return res.status(500).json({ success: false, message: error.message || 'State onboarding failed' });
  }
};

// ─── GET /api/india/v1/shop/epc/offices ─────────────────────────────────────
const get_epc_offices = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);
    const { state_id } = req.query;

    const query = {
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    };

    if (state_id) {
      query.state_id = state_id;
    }

    const offices = await EpcOffice.find(query)
      .sort({ is_home_office: -1, created_at: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      offices: offices.map(o => ({
        ...o,
        id: o._id.toString()
      }))
    });

  } catch (error) {
    console.error('get_epc_offices error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch offices' });
  }
};

// ─── POST /api/india/v1/shop/epc/offices ────────────────────────────────────
const add_epc_office = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);
    let {
      state_id,
      district_id,
      office_name,
      address,
      pincode,
      photo_url,
      is_home_office,
      contact_person,
      contact_phone
    } = req.body;

    if (!state_id || !district_id || !address || !pincode) {
      return res.status(400).json({
        success: false,
        message: 'State, District, Address, and Pincode are required.'
      });
    }

    // Resolve state name & district name
    const [stateDoc, districtDoc] = await Promise.all([
      GeoLevel1.findById(state_id).lean(),
      GeoLevel2.findById(district_id).lean()
    ]);

    if (!stateDoc || !districtDoc) {
      return res.status(404).json({ success: false, message: 'Invalid state or district ID.' });
    }

    try {
      await validateCheckoutDistrictPincode({
        state_id,
        district_id,
        state_name: stateDoc.name,
        district_name: districtDoc.name,
        pincode: String(pincode).trim()
      });
    } catch (pinErr) {
      return res.status(400).json({ success: false, message: pinErr.message });
    }

    // If file was uploaded via multer (Cloudinary sets file.path to secure_url; local fallback uses filename)
    const uploadedPhoto = req.file || (Array.isArray(req.files) && req.files.length > 0 ? req.files[0] : null);
    if (uploadedPhoto) {
      photo_url = uploadedPhoto.path && String(uploadedPhoto.path).startsWith('http')
        ? uploadedPhoto.path
        : `/uploads/epc_offices/${uploadedPhoto.filename}`;
    }

    // Parse boolean
    const wantHomeOffice = String(is_home_office) === 'true' || is_home_office === true;

    // Check existing offices in this state
    const existingOfficesInState = await EpcOffice.find({
      state_id,
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    });

    let markAsHomeOffice = wantHomeOffice;

    // Rule: If this is the FIRST office in this state, it automatically becomes the Home Office
    if (existingOfficesInState.length === 0) {
      markAsHomeOffice = true;
    }

    // Rule: Exactly ONE Home Office per state. If new one is Home Office, demote all other offices in this state
    if (markAsHomeOffice) {
      await EpcOffice.updateMany(
        {
          state_id,
          deleted_at: null,
          $or: [
            { account_id: account._id },
            ...(company?._id ? [{ company_id: company._id }] : [])
          ]
        },
        { $set: { is_home_office: false } }
      );
    }

    const officeLocCategory = await resolveLocationCategory({
      districtId: district_id,
      pincode: pincode.trim()
    });

    const newOffice = await EpcOffice.create({
      account_id: account._id,
      company_id: company?._id || null,
      state_id,
      district_id,
      state_name: stateDoc.name,
      district_name: districtDoc.name,
      office_name: office_name || `${districtDoc.name} ${markAsHomeOffice ? 'Home Office' : 'Branch Office'}`,
      address,
      pincode: pincode.trim(),
      block_sub_district: req.body.block_sub_district ? String(req.body.block_sub_district).trim() : null,
      village_town: req.body.village_town ? String(req.body.village_town).trim() : null,
      location_category: officeLocCategory,
      photo_url: photo_url || null,
      is_home_office: markAsHomeOffice,
      contact_person: contact_person || account.name,
      contact_phone: contact_phone || account.whatsapp,
      is_active: true
    });

    // Also activate this district on account.districts and sync Home Office location fields
    if (!account.districts.some(d => d.toString() === district_id.toString())) {
      account.districts.push(district_id);
    }
    if (markAsHomeOffice) {
      account.state_name = stateDoc.name;
      account.district_name = districtDoc.name;
      account.pincode = pincode.trim();
      account.address = address;
    }
    await account.save();
    if (markAsHomeOffice || account.location_category === 'unclassified') {
      await syncEpcLocationCategory(account._id, {
        districtId: district_id,
        districtName: districtDoc.name,
        pincode: pincode.trim(),
        block_sub_district: req.body.block_sub_district,
        village_town: req.body.village_town
      });
    }

    syncVersion.bump(['epcs', 'accounts']);
    return res.status(201).json({
      success: true,
      message: `Office for ${districtDoc.name} added successfully${markAsHomeOffice ? ' (Tagged as State Home Office)' : ''}!`,
      office: {
        ...newOffice.toObject(),
        id: newOffice._id.toString()
      }
    });

  } catch (error) {
    console.error('add_epc_office error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to add office' });
  }
};

// ─── PUT /api/india/v1/shop/epc/offices/:id ─────────────────────────────────
const update_epc_office = async (req, res) => {
  try {
    const { id } = req.params;
    const { account, company } = await resolveAccountAndCompany(req);
    const {
      office_name,
      address,
      pincode,
      photo_url,
      is_home_office,
      contact_person,
      contact_phone,
      is_active
    } = req.body;

    const office = await EpcOffice.findOne({
      _id: id,
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    });

    if (!office) {
      return res.status(404).json({ success: false, message: 'Office not found' });
    }

    if (office_name !== undefined) office.office_name = office_name;
    if (address !== undefined) office.address = address;
    if (pincode !== undefined) {
      const cleanPin = String(pincode).trim();
      if (!cleanPin) {
        return res.status(400).json({ success: false, message: 'Pincode cannot be empty.' });
      }
      try {
        await validateCheckoutDistrictPincode({
          state_id: office.state_id,
          district_id: office.district_id,
          state_name: office.state_name,
          district_name: office.district_name,
          pincode: cleanPin
        });
      } catch (pinErr) {
        return res.status(400).json({ success: false, message: pinErr.message });
      }
      office.pincode = cleanPin;
    }
    if (photo_url !== undefined) office.photo_url = photo_url;
    if (contact_person !== undefined) office.contact_person = contact_person;
    if (contact_phone !== undefined) office.contact_phone = contact_phone;
    if (is_active !== undefined) office.is_active = is_active;

    // If file uploaded via multer (upload.any populates req.files)
    const uploadedPhoto = req.file || (Array.isArray(req.files) && req.files.length > 0 ? req.files[0] : null);
    if (uploadedPhoto) {
      office.photo_url = uploadedPhoto.path && String(uploadedPhoto.path).startsWith('http')
        ? uploadedPhoto.path
        : `/uploads/epc_offices/${uploadedPhoto.filename}`;
    }

    if (is_home_office !== undefined) {
      const wantHomeOffice = String(is_home_office) === 'true' || is_home_office === true;
      if (wantHomeOffice) {
        // Demote all other offices in same state
        await EpcOffice.updateMany(
          {
            _id: { $ne: office._id },
            state_id: office.state_id,
            deleted_at: null,
            $or: [
              { account_id: account._id },
              ...(company?._id ? [{ company_id: company._id }] : [])
            ]
          },
          { $set: { is_home_office: false } }
        );
        office.is_home_office = true;
      } else {
        office.is_home_office = false;
      }
    }

    if (req.body.block_sub_district !== undefined) {
      office.block_sub_district = req.body.block_sub_district ? String(req.body.block_sub_district).trim() : null;
    }
    if (req.body.village_town !== undefined) {
      office.village_town = req.body.village_town ? String(req.body.village_town).trim() : null;
    }
    office.location_category = await resolveLocationCategory({
      districtId: office.district_id,
      pincode: office.pincode
    });

    await office.save();
    if (office.is_home_office) {
      await EpcAccount.updateOne(
        { _id: account._id },
        {
          $set: {
            state_name: office.state_name,
            district_name: office.district_name,
            pincode: office.pincode,
            address: office.address
          }
        }
      );
      await syncEpcLocationCategory(account._id, {
        districtId: office.district_id,
        districtName: office.district_name,
        pincode: office.pincode,
        block_sub_district: office.block_sub_district,
        village_town: office.village_town
      });
    }

    syncVersion.bump(['epcs', 'accounts']);
    return res.status(200).json({
      success: true,
      message: 'Office updated successfully',
      office: {
        ...office.toObject(),
        id: office._id.toString()
      }
    });

  } catch (error) {
    console.error('update_epc_office error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to update office' });
  }
};

// ─── PATCH /api/india/v1/shop/epc/offices/:id/set-home ───────────────────────
const set_home_office = async (req, res) => {
  try {
    const { id } = req.params;
    const { account, company } = await resolveAccountAndCompany(req);

    const office = await EpcOffice.findOne({
      _id: id,
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    });

    if (!office) {
      return res.status(404).json({ success: false, message: 'Office not found' });
    }

    // Demote any other home office in this state
    await EpcOffice.updateMany(
      {
        _id: { $ne: office._id },
        state_id: office.state_id,
        deleted_at: null,
        $or: [
          { account_id: account._id },
          ...(company?._id ? [{ company_id: company._id }] : [])
        ]
      },
      { $set: { is_home_office: false } }
    );

    office.is_home_office = true;
    if (req.body.block_sub_district !== undefined) {
      office.block_sub_district = req.body.block_sub_district ? String(req.body.block_sub_district).trim() : null;
    }
    if (req.body.village_town !== undefined) {
      office.village_town = req.body.village_town ? String(req.body.village_town).trim() : null;
    }
    office.location_category = await resolveLocationCategory({
      districtId: office.district_id,
      pincode: office.pincode
    });

    await office.save();
    if (office.is_home_office) {
      await EpcAccount.updateOne(
        { _id: account._id },
        {
          $set: {
            state_name: office.state_name,
            district_name: office.district_name,
            pincode: office.pincode,
            address: office.address
          }
        }
      );
      await syncEpcLocationCategory(account._id, {
        districtId: office.district_id,
        districtName: office.district_name,
        pincode: office.pincode,
        block_sub_district: office.block_sub_district,
        village_town: office.village_town
      });
    }

    syncVersion.bump(['epcs', 'accounts']);
    return res.status(200).json({
      success: true,
      message: `${office.office_name} (${office.district_name}) tagged as Primary Home Office for ${office.state_name}!`,
      office: {
        ...office.toObject(),
        id: office._id.toString()
      }
    });

  } catch (error) {
    console.error('set_home_office error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to set home office' });
  }
};

// ─── DELETE /api/india/v1/shop/epc/offices/:id ──────────────────────────────
const delete_epc_office = async (req, res) => {
  try {
    const { id } = req.params;
    const { account, company } = await resolveAccountAndCompany(req);

    const office = await EpcOffice.findOne({
      _id: id,
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(company?._id ? [{ company_id: company._id }] : [])
      ]
    });

    if (!office) {
      return res.status(404).json({ success: false, message: 'Office not found' });
    }

    const wasHomeOffice = office.is_home_office;
    office.deleted_at = new Date();
    if (req.body?.block_sub_district !== undefined) {
      office.block_sub_district = req.body.block_sub_district ? String(req.body.block_sub_district).trim() : null;
    }
    if (req.body?.village_town !== undefined) {
      office.village_town = req.body.village_town ? String(req.body.village_town).trim() : null;
    }
    office.location_category = await resolveLocationCategory({
      districtId: office.district_id,
      pincode: office.pincode
    });

    await office.save();
    if (office.is_home_office) {
      await EpcAccount.updateOne(
        { _id: account._id },
        {
          $set: {
            state_name: office.state_name,
            district_name: office.district_name,
            pincode: office.pincode,
            address: office.address
          }
        }
      );
      await syncEpcLocationCategory(account._id, {
        districtId: office.district_id,
        districtName: office.district_name,
        pincode: office.pincode,
        block_sub_district: office.block_sub_district,
        village_town: office.village_town
      });
    }

    // If it was the home office, designate another remaining office in that state as home office
    if (wasHomeOffice) {
      const nextOffice = await EpcOffice.findOne({
        state_id: office.state_id,
        deleted_at: null,
        $or: [
          { account_id: account._id },
          ...(company?._id ? [{ company_id: company._id }] : [])
        ]
      }).sort({ created_at: 1 });

      if (nextOffice) {
        nextOffice.is_home_office = true;
        await nextOffice.save();
      }
    }

    syncVersion.bump(['epcs', 'accounts']);
    return res.status(200).json({
      success: true,
      message: 'Office deleted successfully'
    });

  } catch (error) {
    console.error('delete_epc_office error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to delete office' });
  }
};

// Helper to derive state_ids and district_ids automatically from assigned EPC warehouses
async function deriveGeoFromWarehouses(warehouseIds = []) {
  const validWhIds = (Array.isArray(warehouseIds) ? warehouseIds : [])
    .map((w) => (typeof w === 'object' ? (w?.id || w?._id) : w))
    .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validWhIds.length === 0) {
    return { warehouseIds: [], stateIds: [], districtIds: [], warehouses: [] };
  }

  const whDocs = await EpcWarehouse.find({ _id: { $in: validWhIds }, deleted_at: null })
    .select('_id warehouse_name state_id state_name district_id district_name city status gst_verification_status')
    .lean();

  const stateIdSet = new Set();
  const districtIdSet = new Set();

  for (const wh of whDocs) {
    if (wh.state_id) stateIdSet.add(String(wh.state_id));
    if (wh.district_id) {
      districtIdSet.add(String(wh.district_id));
    } else if (wh.state_id && wh.city) {
      // Fallback: match GeoLevel2 by city/district name within the warehouse's state
      const matchedDist = await GeoLevel2.findOne({
        level_1: wh.state_id,
        name: new RegExp(`^${String(wh.city).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).select('_id').lean();
      if (matchedDist?._id) districtIdSet.add(String(matchedDist._id));
    }
  }

  return {
    warehouseIds: whDocs.map((w) => w._id),
    stateIds: Array.from(stateIdSet).map((id) => new mongoose.Types.ObjectId(id)),
    districtIds: Array.from(districtIdSet).map((id) => new mongoose.Types.ObjectId(id)),
    warehouses: whDocs,
  };
}

// Helper to populate district names & warehouse details without cross-database populate errors
async function attachDistrictsToUsers(users) {
  const isArray = Array.isArray(users);
  const list = isArray ? users : [users];

  const allDistrictIds = new Set();
  const allWarehouseIds = new Set();
  list.forEach(u => {
    const arr = u.assigned_districts || u.districts || [];
    arr.forEach(d => {
      const idStr = (d?._id || d)?.toString();
      if (idStr && mongoose.Types.ObjectId.isValid(idStr)) allDistrictIds.add(idStr);
    });
    const whArr = u.assigned_warehouses || [];
    whArr.forEach(w => {
      const idStr = (w?._id || w)?.toString();
      if (idStr && mongoose.Types.ObjectId.isValid(idStr)) allWarehouseIds.add(idStr);
    });
  });

  const [districtDocs, warehouseDocs] = await Promise.all([
    allDistrictIds.size > 0
      ? GeoLevel2.find({ _id: { $in: Array.from(allDistrictIds) } }).select('_id name').lean()
      : Promise.resolve([]),
    allWarehouseIds.size > 0
      ? EpcWarehouse.find({ _id: { $in: Array.from(allWarehouseIds) }, deleted_at: null })
          .select('_id warehouse_name state_id state_name district_id district_name city status gst_verification_status')
          .lean()
      : Promise.resolve([]),
  ]);
  const districtMap = new Map(districtDocs.map(d => [d._id.toString(), d.name]));
  const warehouseMap = new Map(warehouseDocs.map(w => [w._id.toString(), w]));

  const formatted = list.map(u => {
    const rawDistricts = u.assigned_districts || u.districts || [];
    const rawWarehouses = u.assigned_warehouses || [];
    const effectiveRole = u.role || 'shopper';
    const effectivePermissions = u.permissions && u.permissions.length > 0
      ? u.permissions
      : (effectiveRole === 'admin' ? ['all'] : (effectiveRole === 'account' ? ['can_view_orders', 'can_checkout'] : ['can_view_catalog', 'can_add_to_cart']));

    return {
      id: (u._id || u.id).toString(),
      name: u.name,
      email: u.email,
      whatsapp: u.whatsapp,
      role: effectiveRole,
      permissions: effectivePermissions,
      is_active: u.is_active !== false,
      assigned_warehouses: rawWarehouses.map(w => {
        const wIdStr = (w?._id || w).toString();
        const wh = warehouseMap.get(wIdStr);
        return {
          id: wIdStr,
          warehouse_name: wh?.warehouse_name || 'Warehouse',
          state_id: wh?.state_id ? String(wh.state_id) : null,
          state_name: wh?.state_name || '',
          district_id: wh?.district_id ? String(wh.district_id) : null,
          district_name: wh?.district_name || wh?.city || '',
          status: wh?.status || 'active',
          gst_verification_status: wh?.gst_verification_status || 'pending',
        };
      }),
      assigned_districts: rawDistricts.map(d => {
        const dIdStr = (d?._id || d).toString();
        return {
          id: dIdStr,
          name: districtMap.get(dIdStr) || 'District'
        };
      }),
      created_at: u.created_at
    };
  });

  return isArray ? formatted : formatted[0];
}

// ─── GET /api/india/v1/shop/epc/users ───────────────────────────────────────
const get_epc_users = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);

    const query = {
      deleted_at: null,
      $or: [
        { parent_account_id: account._id },
        ...(company?._id ? [{ company_id: company._id, _id: { $ne: account._id } }] : [])
      ]
    };

    const subUsers = await EpcAccount.find(query)
      .sort({ created_at: -1 })
      .lean();

    const formattedUsers = await attachDistrictsToUsers(subUsers);

    return res.status(200).json({
      success: true,
      users: formattedUsers
    });

  } catch (error) {
    console.error('get_epc_users error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch users' });
  }
};

// ─── POST /api/india/v1/shop/epc/users ──────────────────────────────────────
const create_epc_user = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);

    // ── SECURITY: Only EPC Admin / Owner can create sub-users ──
    const isOwnerOrAdmin = !account.parent_account_id || account.role === 'admin' || account.role === 'owner';
    if (!isOwnerOrAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized: Only the EPC Admin / Owner can create team members.'
      });
    }

    const { name, email, whatsapp, password, role, permissions, assigned_districts, authorized_states, assigned_warehouses } = req.body;

    if (!name || !email || !password || !whatsapp) {
      return res.status(400).json({
        success: false,
        message: 'Name, Email, WhatsApp, and Password are required.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const phoneVariants = buildPhoneVariants(whatsapp);
    const cleanPhone10 = normalizePhone10(whatsapp) || whatsapp.trim();
    const existing = await EpcAccount.findOne({
      deleted_at: null,
      $or: [
        { email: cleanEmail },
        ...(phoneVariants.length ? [{ whatsapp: { $in: phoneVariants } }, { registered_whatsapp: { $in: phoneVariants } }] : []),
      ],
    });
    if (existing) {
      const isEmailDup = existing.email && existing.email.toLowerCase() === cleanEmail;
      return res.status(409).json({
        success: false,
        message: isEmailDup
          ? 'An account with this email address already exists.'
          : 'An account with this WhatsApp number already exists.'
      });
    }

    // Determine target role: default to 'shopper'
    const cleanRole = (role && ['admin', 'account', 'shopper', 'staff', 'engineer', 'manager'].includes(role))
      ? role
      : 'shopper';

    // Determine permissions (eligibility)
    let effectivePermissions = Array.isArray(permissions) && permissions.length > 0 ? permissions : [];
    if (effectivePermissions.length === 0) {
      if (cleanRole === 'admin') effectivePermissions = ['all'];
      else if (cleanRole === 'account') effectivePermissions = ['can_view_orders', 'can_checkout', 'can_view_catalog'];
      else effectivePermissions = ['can_view_catalog', 'can_add_to_cart'];
    }

    const password_hash = await bcrypt.hash(password.trim(), 10);

    const whGeo = await deriveGeoFromWarehouses(assigned_warehouses);
    const sanitizedWarehouses = whGeo.warehouseIds;

    const manualDistricts = Array.isArray(assigned_districts)
      ? assigned_districts
          .map((d) => (typeof d === 'object' ? (d?.id || d?._id) : d))
          .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id))
      : [];

    // Warehouse-first auto-assignment: merge warehouse districts with any explicit districts
    const distMap = new Map();
    [...whGeo.districtIds, ...manualDistricts].forEach((id) => distMap.set(String(id), id));
    const sanitizedDistricts = Array.from(distMap.values());

    let sanitizedStates = Array.isArray(authorized_states) && authorized_states.length > 0
      ? authorized_states
          .map((s) => (typeof s === 'object' ? (s?.id || s?._id) : s))
          .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id))
      : [];

    if (whGeo.stateIds.length > 0) {
      const stateMap = new Map();
      [...sanitizedStates, ...whGeo.stateIds].forEach((id) => stateMap.set(String(id), id));
      sanitizedStates = Array.from(stateMap.values());
    }

    if (sanitizedStates.length === 0 && sanitizedDistricts.length > 0) {
      const distRows = await GeoLevel2.find({ _id: { $in: sanitizedDistricts } }).select('level_1').lean();
      const derivedStateIds = Array.from(new Set(distRows.map((d) => d.level_1?.toString()).filter(Boolean)));
      sanitizedStates = derivedStateIds.map((id) => new mongoose.Types.ObjectId(id));
    }
    if (sanitizedStates.length === 0) {
      sanitizedStates = account.states || [];
    }

    const newUser = await EpcAccount.create({
      name: name.trim(),
      email: cleanEmail,
      whatsapp: cleanPhone10,
      password_hash,
      role: cleanRole,
      permissions: effectivePermissions,
      parent_account_id: account._id,
      company_id: company?._id || account.company_id || null,
      assigned_districts: sanitizedDistricts,
      assigned_warehouses: sanitizedWarehouses,
      states: sanitizedStates,
      districts: sanitizedDistricts.length > 0 ? sanitizedDistricts : (account.districts || []),
      is_email_verified: true,
      is_whatsapp_verified: true,
      status: 'approved',
      is_active: true
    });

    const formattedUser = await attachDistrictsToUsers(newUser.toObject());
    syncVersion.bump(['epcs', 'accounts']);

    return res.status(201).json({
      success: true,
      message: `User ${name} created successfully!`,
      user: formattedUser
    });

  } catch (error) {
    console.error('create_epc_user error:', error);
    if (handleDuplicateKeyError(res, error)) return;
    return res.status(500).json({ success: false, message: error.message || 'Failed to create user' });
  }
};

// ─── PUT /api/india/v1/shop/epc/users/:id ───────────────────────────────────
const update_epc_user = async (req, res) => {
  try {
    const { id } = req.params;
    const { account, company } = await resolveAccountAndCompany(req);

    // ── SECURITY: Only EPC Admin / Owner can edit sub-users ──
    const isOwnerOrAdmin = !account.parent_account_id || account.role === 'admin' || account.role === 'owner';
    if (!isOwnerOrAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized: Only the EPC Admin / Owner can update team members.'
      });
    }

    const { name, whatsapp, password, role, permissions, assigned_districts, assigned_warehouses, is_active } = req.body;

    const effectiveCompanyId = company?._id || account.company_id || null;
    const userToUpdate = await EpcAccount.findOne({
      _id: id,
      deleted_at: null,
      $or: [
        { parent_account_id: account._id },
        ...(effectiveCompanyId ? [{ company_id: effectiveCompanyId, _id: { $ne: account._id } }] : [])
      ]
    });

    if (!userToUpdate) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (name !== undefined) userToUpdate.name = name.trim();
    if (whatsapp !== undefined) {
      const phoneVariants = buildPhoneVariants(whatsapp);
      if (phoneVariants.length) {
        const dupPhone = await EpcAccount.findOne({
          _id: { $ne: userToUpdate._id },
          deleted_at: null,
          $or: [{ whatsapp: { $in: phoneVariants } }, { registered_whatsapp: { $in: phoneVariants } }],
        }).lean();
        if (dupPhone) {
          return res.status(409).json({ success: false, message: 'This WhatsApp number is already registered to another user.' });
        }
      }
      userToUpdate.whatsapp = normalizePhone10(whatsapp) || whatsapp.trim();
    }
    if (role !== undefined) userToUpdate.role = role;
    if (Array.isArray(permissions)) userToUpdate.permissions = permissions;
    if (is_active !== undefined) userToUpdate.is_active = is_active;
    if (Array.isArray(assigned_warehouses)) {
      const whGeo = await deriveGeoFromWarehouses(assigned_warehouses);
      userToUpdate.assigned_warehouses = whGeo.warehouseIds;
      const manualDistricts = Array.isArray(assigned_districts)
        ? assigned_districts
            .map((d) => (typeof d === 'object' ? (d?.id || d?._id) : d))
            .filter((did) => did && mongoose.Types.ObjectId.isValid(did))
            .map((did) => new mongoose.Types.ObjectId(did))
        : [];
      const distMap = new Map();
      [...whGeo.districtIds, ...manualDistricts].forEach((did) => distMap.set(String(did), did));
      const mergedDistricts = Array.from(distMap.values());
      userToUpdate.assigned_districts = mergedDistricts;
      userToUpdate.districts = mergedDistricts;
      if (whGeo.stateIds.length > 0) {
        userToUpdate.states = whGeo.stateIds;
      }
    } else if (Array.isArray(assigned_districts)) {
      userToUpdate.assigned_districts = assigned_districts;
      userToUpdate.districts = assigned_districts;
      const validDistIds = assigned_districts
        .map((d) => (typeof d === 'object' ? (d?.id || d?._id) : d))
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id));
      if (validDistIds.length > 0) {
        const distRows = await GeoLevel2.find({ _id: { $in: validDistIds } }).select('level_1').lean();
        const derivedStateIds = Array.from(new Set(distRows.map((d) => d.level_1?.toString()).filter(Boolean)));
        if (derivedStateIds.length > 0) {
          userToUpdate.states = derivedStateIds.map((sid) => new mongoose.Types.ObjectId(sid));
        }
      }
    }
    if (password && password.trim().length >= 6) {
      userToUpdate.password_hash = await bcrypt.hash(password.trim(), 10);
    }

    await userToUpdate.save();

    const formattedUser = await attachDistrictsToUsers(userToUpdate.toObject());
    syncVersion.bump(['epcs', 'accounts']);

    return res.status(200).json({
      success: true,
      message: 'User updated successfully',
      user: formattedUser
    });

  } catch (error) {
    console.error('update_epc_user error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to update user' });
  }
};

// ─── DELETE /api/india/v1/shop/epc/users/:id ────────────────────────────────
const delete_epc_user = async (req, res) => {
  try {
    const { id } = req.params;
    const { account, company } = await resolveAccountAndCompany(req);

    // ── SECURITY: Only EPC Admin / Owner can delete sub-users ──
    const isOwnerOrAdmin = !account.parent_account_id || account.role === 'admin' || account.role === 'owner';
    if (!isOwnerOrAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized: Only the EPC Admin / Owner can remove team members.'
      });
    }

    const effectiveCompanyId = company?._id || account.company_id || null;
    const userToDelete = await EpcAccount.findOne({
      _id: id,
      deleted_at: null,
      $or: [
        { parent_account_id: account._id },
        ...(effectiveCompanyId ? [{ company_id: effectiveCompanyId, _id: { $ne: account._id } }] : [])
      ]
    });

    if (!userToDelete) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    userToDelete.deleted_at = new Date();
    await userToDelete.save();

    syncVersion.bump(['epcs', 'accounts']);
    return res.status(200).json({
      success: true,
      message: 'User removed successfully'
    });

  } catch (error) {
    console.error('delete_epc_user error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to delete user' });
  }
};

/**
 * GET /api/india/v1/shop/epc/notifications
 * Dynamically builds Multi-State suggestions, guided steps, GST verification status,
 * office setup reminders, and recent order/quote updates from MongoDB.
 */
const get_epc_notifications = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);
    const EpcOrder = require('../../../admin-panel/models/india_solarshop_db/epc_orders.schema');
    const EpcQuote = require('../../../admin-panel/models/india_solarshop_db/epc_quotes.schema');
    const EpcPoQuoteRequest = require('../../../admin-panel/models/india_solarshop_db/epc_po_quote_requests.schema');
    const EpcNotification = require('../../../admin-panel/models/india_solarshop_db/epc_notifications.schema');

    const [gstRecords, offices, recentOrders, recentQuotes, recentPoQuotes, persistedNotifs] = await Promise.all([
      company?._id
        ? EpcCompanyGst.find({ company_id: company._id, deleted_at: null, verification_status: { $ne: 'rejected' } }).lean()
        : Promise.resolve([]),
      EpcOffice.find({
        deleted_at: null,
        $or: [{ account_id: account._id }, ...(company?._id ? [{ company_id: company._id }] : [])]
      }).lean(),
      EpcOrder.find({ epc_id: account._id, deleted_at: null })
        .sort({ updated_at: -1 })
        .limit(3)
        .select('order_number order_status status grand_total_paise updated_at')
        .lean()
        .catch(() => []),
      EpcQuote.find({ epc_id: account._id, deleted_at: null })
        .sort({ updated_at: -1 })
        .limit(3)
        .select('quote_number status updated_at')
        .lean()
        .catch(() => []),
      EpcPoQuoteRequest.find({ epc_id: account._id, deleted_at: null })
        .sort({ updated_at: -1 })
        .limit(5)
        .select('request_id kit_name status converted_po_number rejection_reason updated_at')
        .lean()
        .catch(() => []),
      EpcNotification.find({ epc_id: account._id, deleted_at: null })
        .sort({ created_at: -1 })
        .limit(20)
        .lean()
        .catch(() => [])
    ]);

    const workingStateIds = (company?.working_states || []).map(s => s.toString());
    const verifiedStateIds = new Set(
      gstRecords.filter(g => g.verification_status !== 'pending_admin').map(g => g.state_id?.toString())
    );
    const pendingAdminGstList = gstRecords.filter(g => g.verification_status === 'pending_admin');
    const pendingStateIds = new Set(pendingAdminGstList.map(g => g.state_id?.toString()));

    const allGeoIds = [...new Set([...workingStateIds, ...verifiedStateIds, ...pendingStateIds])];
    const geoDocs = allGeoIds.length > 0 ? await GeoLevel1.find({ _id: { $in: allGeoIds } }).select('name').lean() : [];
    const geoMap = new Map(geoDocs.map(g => [g._id.toString(), g.name]));

    const pendingRegisteredStates = workingStateIds
      .filter(wId => !verifiedStateIds.has(wId) && !pendingStateIds.has(wId))
      .map(wId => ({ state_id: wId, state_name: geoMap.get(wId) || 'Registered State' }));

    const isPrimaryVerified =
      Boolean(account.is_gstin_active) ||
      ['verified_automatic', 'verified_admin'].includes(account.gst_verification_status) ||
      verifiedStateIds.size > 0;

    const notifications = [];
    const suggestions = [];

    // 0. Persistent Transactional / Payment Notifications
    for (const pn of persistedNotifs) {
      notifications.push({
        id: String(pn._id),
        _id: pn._id,
        type: pn.type || 'payment_update',
        category: pn.category || 'payment',
        priority: pn.priority || 'high',
        title: pn.title,
        message: pn.message,
        action_label: pn.action_label || 'View Orders',
        action_path: pn.action_path || '/po-orders',
        is_read: Boolean(pn.is_read),
        whatsapp_sent: Boolean(pn.whatsapp_sent),
        created_at: pn.created_at,
      });
    }

    // 1. Primary GST Pending Admin Verification
    if (account.gst_verification_status === 'pending_admin' && account.gstin) {
      const isCheckout = account.gst_verification_context === 'checkout';
      notifications.push({
        id: `gst_pending_${account._id}`,
        type: 'gst_pending',
        priority: 'high',
        title: isCheckout ? 'Checkout GSTIN Pending Admin Verification' : 'GSTIN Verification In Progress',
        message: isCheckout
          ? `Wait, your GSTIN (${account.gstin}) verification for checkout is pending. After Admin verifies it, you will be able to checkout.`
          : `Your GSTIN (${account.gstin}) has been submitted for Admin review. Once verified, your account will upgrade to Verified EPC.`,
        action_label: isCheckout ? 'Go to Checkout' : 'View Profile',
        action_path: isCheckout ? '/checkout' : '/profile',
        created_at: account.updated_at || account.created_at
      });
    }

    const isOwnerOrAdmin = !account.parent_account_id || account.role === 'admin' || account.role === 'owner';
    const userPerms = Array.isArray(account.permissions) ? account.permissions : [];
    const canViewOrdersPerm = isOwnerOrAdmin || userPerms.includes('all') || userPerms.includes('can_view_orders');

    // 2. Multi-State Registered EPC Suggestion & Guided Steps (Owner/Admin only)
    if (isOwnerOrAdmin && workingStateIds.length > 1 && pendingRegisteredStates.length > 0) {
      const stateNamesStr = pendingRegisteredStates.map(s => s.state_name).join(', ');
      suggestions.push({
        id: `multi_state_suggestion_${account._id}`,
        type: 'multi_state_onboarding',
        badge: 'Multi-State Registered EPC',
        title: `Activate ${pendingRegisteredStates.length} More Registered State${pendingRegisteredStates.length > 1 ? 's' : ''}`,
        message: `Your company profile is registered in government records across multiple states. Pending GSTIN verification for: ${stateNamesStr}.`,
        pending_states: pendingRegisteredStates,
        is_primary_verified: isPrimaryVerified,
        steps: [
          { step: 1, title: 'Open Profile → Onboard In New State', done: false },
          { step: 2, title: `Select your govt-registered state (${stateNamesStr})`, done: false },
          { step: 3, title: 'Enter & verify that state’s unique GSTIN (Admin will approve)', done: false },
          { step: 4, title: 'Add a District Office & start placing orders in that state', done: false }
        ],
        action_label: isPrimaryVerified ? 'Onboard State Now' : 'View Profile Status',
        action_path: '/profile?onboardState=1'
      });
    }

    // 3. Pending Admin Approval for Additional States (Owner/Admin only)
    if (isOwnerOrAdmin) {
      for (const pg of pendingAdminGstList) {
        const stName = geoMap.get(pg.state_id?.toString()) || 'Selected State';
        notifications.push({
          id: `state_gst_pending_${pg._id}`,
          type: 'state_gst_pending',
          priority: 'medium',
          title: `${stName} GSTIN Pending Admin Review`,
          message: `Your GSTIN ${pg.gst_number} for ${stName} is awaiting Admin verification.`,
          action_label: 'View Profile',
          action_path: '/profile',
          created_at: pg.created_at
        });
      }
    }

    // 4. Office setup reminder (Owner/Admin only)
    if (isOwnerOrAdmin && isPrimaryVerified && offices.length === 0) {
      notifications.push({
        id: `office_reminder_${account._id}`,
        type: 'office_setup',
        priority: 'medium',
        title: 'Add Your District / Home Office',
        message: 'Tag at least one Home Office in your active state for faster delivery & BDE support.',
        action_label: 'Add Office',
        action_path: '/profile',
        created_at: account.updated_at || account.created_at
      });
    }

    // 5. Recent Orders & Quotes (only if user has order permission)
    if (canViewOrdersPerm) {
      for (const ord of recentOrders) {
        const orderStatus = ord.order_status || ord.status;
        notifications.push({
          id: `order_${ord._id}`,
          type: 'order_update',
          priority: 'normal',
          title: `Order ${ord.order_number || ''} — ${String(orderStatus || 'updated').replace(/_/g, ' ')}`,
          message: `Order status is currently "${String(orderStatus || 'pending').replace(/_/g, ' ')}".`,
          action_label: 'View Orders',
          action_path: '/po-orders',
          created_at: ord.updated_at
        });
      }
    }

    for (const qt of recentQuotes) {
      notifications.push({
        id: `quote_${qt._id}`,
        type: 'quote_update',
        priority: 'normal',
        title: `Quotation ${qt.quote_number || ''} — ${String(qt.status || 'updated').replace(/_/g, ' ')}`,
        message: `Quotation status: ${String(qt.status || 'active').replace(/_/g, ' ')}.`,
        action_label: 'View Quotes',
        action_path: '/my-quotes',
        created_at: qt.updated_at
      });
    }

    for (const pq of recentPoQuotes) {
      const st = pq.status;
      let title = `PO Quote ${pq.request_id} — ${String(st || '').replace(/_/g, ' ')}`;
      let message = `${pq.kit_name || 'Bulk PO'} status updated.`;
      let priority = 'normal';
      let action_label = 'View PO Quotes';
      let action_path = '/my-quotes';

      if (st === 'TOKEN_PENDING' || st === 'QUOTE_SHARED') {
        title = `PO Quote ${pq.request_id} Ready — Action Required`;
        message = `Admin has shared your locked-price PO quote for ${pq.kit_name || 'kits'}. Accept & submit token payment to initiate PO.`;
        priority = 'high';
      } else if (st === 'QUOTE_ACCEPTED') {
        title = `PO Quote ${pq.request_id} Accepted — Submit Token`;
        message = `Please submit your token payment (UTR & proof) so Admin can initiate your PO Order.`;
        priority = 'high';
      } else if (st === 'PAYMENT_UNDER_VERIFICATION' || st === 'PAYMENT_SUBMITTED') {
        title = `Token Payment Under Verification (${pq.request_id})`;
        message = `Your token payment has been submitted and is awaiting Admin verification.`;
      } else if (st === 'PO_INITIATED') {
        title = `PO Order ${pq.converted_po_number || ''} Initiated!`;
        message = `Your token for ${pq.request_id} is verified and your PO Order is now active.`;
        priority = 'high';
        action_label = 'Open PO Orders';
        action_path = '/po-orders';
      } else if (st === 'REJECTED') {
        title = `PO Quote ${pq.request_id} Rejected`;
        message = pq.rejection_reason || 'Please review details in Bulk PO Quote Requests.';
        priority = 'medium';
      }

      notifications.push({
        id: `po_quote_${pq._id}_${st}`,
        type: 'po_quote_update',
        priority,
        title,
        message,
        action_label,
        action_path,
        created_at: pq.updated_at
      });
    }

    const unreadPersistedCount = persistedNotifs.filter(n => !n.is_read).length;
    const dynamicUnreadCount = suggestions.length + notifications.filter(n => !n._id && n.priority !== 'normal').length;

    return res.status(200).json({
      success: true,
      is_multi_state_registered: workingStateIds.length > 1,
      pending_registered_states: pendingRegisteredStates,
      suggestions,
      notifications,
      unread_count: unreadPersistedCount + dynamicUnreadCount
    });
  } catch (error) {
    console.error('get_epc_notifications error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch notifications' });
  }
};

const get_epc_sidebar_counts = async (req, res) => {
  try {
    const { account } = await resolveAccountAndCompany(req);
    const {
      EpcAccount,
      EpcOrder,
      EpcQuote,
      EpcPoQuoteRequest,
      FpoOrder,
    } = require('../../../admin-panel/models/india_solarshop_db');

    let epcIds = [account._id];
    if (!account.parent_account_id || account.role === 'admin') {
      const rootId = account.parent_account_id || account._id;
      const teamAccounts = await EpcAccount.find({
        $or: [{ _id: rootId }, { parent_account_id: rootId }],
      }).select('_id').lean().catch(() => []);
      if (teamAccounts.length > 0) {
        epcIds = teamAccounts.map((a) => a._id);
      }
    }

    const convertedQuotes = await EpcPoQuoteRequest.find({
      epc_id: { $in: epcIds },
      converted_fpo_order_id: { $ne: null },
      deleted_at: null,
    }).select('converted_fpo_order_id').lean().catch(() => []);
    const convertedFpoIds = convertedQuotes.map((q) => q.converted_fpo_order_id).filter(Boolean);

    const [activeQuotes, activePoQuotes, activePoOrders, activeTrackOrders] = await Promise.all([
      EpcQuote.countDocuments({
        epc_id: { $in: epcIds },
        deleted_at: null,
        quote_source: { $ne: 'epc_self_service' },
        status: { $nin: ['converted', 'expired', 'lost'] },
      }).catch(() => 0),
      EpcPoQuoteRequest.countDocuments({
        epc_id: { $in: epcIds },
        deleted_at: null,
        status: { $nin: ['PO_INITIATED', 'REJECTED', 'EXPIRED'] },
      }).catch(() => 0),
      FpoOrder.countDocuments({
        $or: [
          { epc_id: { $in: epcIds } },
          { 'items.epc_allocations.epc_buyer_id': { $in: epcIds } },
          ...(convertedFpoIds.length > 0 ? [{ _id: { $in: convertedFpoIds } }] : []),
        ],
        parent_po_id: null,
        deleted_at: null,
        status: { $nin: ['COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED'] },
      }).catch(() => 0),
      EpcOrder.countDocuments({
        epc_id: { $in: epcIds },
        deleted_at: null,
        order_status: { $nin: ['delivered', 'completed', 'cancelled'] },
      }).catch(() => 0),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        quotations_count: activeQuotes + activePoQuotes,
        po_orders_count: activePoOrders,
        track_status_count: activeTrackOrders + activePoOrders,
      },
    });
  } catch (error) {
    console.error('get_epc_sidebar_counts error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch sidebar counts' });
  }
};

const mark_epc_notifications_read = async (req, res) => {
  try {
    const { account } = await resolveAccountAndCompany(req);
    const EpcNotification = require('../../../admin-panel/models/india_solarshop_db/epc_notifications.schema');
    const { notification_id } = req.body || {};
    const filter = { epc_id: account._id, is_read: false, deleted_at: null };
    if (notification_id && mongoose.Types.ObjectId.isValid(notification_id)) {
      filter._id = notification_id;
    }
    await EpcNotification.updateMany(filter, { $set: { is_read: true, read_at: new Date() } });
    syncVersion.bump('notifications');
    return res.status(200).json({ success: true, message: 'Notifications marked as read' });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Failed to mark notifications read' });
  }
};

// ─── GET /api/india/v1/shop/epc/admin-overview ──────────────────────────────
// Returns EPC Admin overview: warehouses, assigned staff per warehouse, and related active kits.
const get_epc_admin_overview = async (req, res) => {
  try {
    const { account, company } = await resolveAccountAndCompany(req);
    const effectiveCompanyId = company?._id || account.company_id || null;

    const whQuery = {
      deleted_at: null,
      $or: [
        { account_id: account._id },
        ...(effectiveCompanyId ? [{ company_id: effectiveCompanyId }] : [])
      ]
    };

    const userQuery = {
      deleted_at: null,
      $or: [
        { parent_account_id: account._id },
        ...(effectiveCompanyId ? [{ company_id: effectiveCompanyId, _id: { $ne: account._id } }] : [])
      ]
    };

    const { getCanonicalComboKits } = require('../../../admin-panel/services/kit.lifecycle.service');
    const { CompanyWarehouse } = require('../../../admin-panel/models/company_warehouse_db');
    const WarehouseKitActivation = require('../../models/india_core_db/warehouse_kit_activations.schema');

    const [epcWarehouses, rawSubUsers, canonicalKits, companyWarehouses, kitActivations] = await Promise.all([
      EpcWarehouse.find(whQuery).sort({ created_at: -1 }).lean(),
      EpcAccount.find(userQuery).sort({ created_at: -1 }).lean(),
      getCanonicalComboKits({ is_active: true, is_custom: false }),
      CompanyWarehouse.find({ deleted_at: null, is_active: true }).select('_id warehouse_code level_1 level_2').lean().catch(() => []),
      WarehouseKitActivation.find({ deleted_at: null, is_active: true, is_combokit_active: true }).select('warehouse_id combo_kit_id').lean().catch(() => []),
    ]);

    const staff = await attachDistrictsToUsers(rawSubUsers);

    // Build state -> active kit list using CompanyWarehouse + WarehouseKitActivation
    const kitMap = new Map(canonicalKits.map((k) => [String(k._id), k]));
    const whByState = new Map();
    companyWarehouses.forEach((cw) => {
      const sid = cw.level_1 ? String(cw.level_1) : null;
      if (!sid) return;
      if (!whByState.has(sid)) whByState.set(sid, new Set());
      whByState.get(sid).add(String(cw._id));
    });

    const kitsByState = new Map();
    kitActivations.forEach((act) => {
      const kit = kitMap.get(String(act.combo_kit_id));
      if (!kit) return;
      for (const [sid, whSet] of whByState.entries()) {
        if (whSet.has(String(act.warehouse_id))) {
          if (!kitsByState.has(sid)) kitsByState.set(sid, new Map());
          kitsByState.get(sid).set(String(kit._id), {
            id: String(kit._id),
            name: kit.name,
            capacity: kit.capacity || '',
            category: kit.category || kit.system_type || 'Combo Kit',
          });
        }
      }
    });

    const warehouseOverview = epcWarehouses.map((wh) => {
      const whIdStr = String(wh._id);
      const stateIdStr = wh.state_id ? String(wh.state_id) : '';
      const distIdStr = wh.district_id ? String(wh.district_id) : '';

      const assignedStaff = staff.filter((u) => {
        const hasWh = (u.assigned_warehouses || []).some((w) => String(w.id) === whIdStr);
        const hasDist = distIdStr && (u.assigned_districts || []).some((d) => String(d.id) === distIdStr);
        return hasWh || hasDist;
      });

      const stateKitsMap = kitsByState.get(stateIdStr);
      const availableKits = stateKitsMap ? Array.from(stateKitsMap.values()) : [];

      return {
        id: whIdStr,
        warehouse_name: wh.warehouse_name,
        state_id: stateIdStr,
        state_name: wh.state_name,
        district_id: distIdStr,
        district_name: wh.district_name || wh.city || '',
        city: wh.city || '',
        pincode: wh.pincode || '',
        status: wh.status || 'pending_approval',
        gst_verification_status: wh.gst_verification_status || 'pending',
        gstin: wh.gstin || '',
        assigned_staff: assignedStaff,
        staff_count: assignedStaff.length,
        available_kits: availableKits,
        kits_count: availableKits.length,
      };
    });

    return res.status(200).json({
      success: true,
      totals: {
        total_warehouses: warehouseOverview.length,
        active_warehouses: warehouseOverview.filter((w) => w.status === 'active' && w.gst_verification_status === 'verified').length,
        pending_warehouses: warehouseOverview.filter((w) => w.status !== 'active' || w.gst_verification_status !== 'verified').length,
        total_staff: staff.length,
        active_staff: staff.filter((s) => s.is_active).length,
        total_kits: canonicalKits.length,
      },
      warehouses: warehouseOverview,
      staff,
    });
  } catch (error) {
    console.error('get_epc_admin_overview error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to load EPC admin overview' });
  }
};

const update_epc_language = async (req, res) => {
  try {
    const accountId = req.user?._id || req.user?.account_id || req.user?.id;
    const { language } = req.body || {};
    const allowed = ['en', 'hi', 'gu', 'mr', 'te'];
    if (!allowed.includes(language)) {
      return res.status(400).json({ success: false, message: 'Invalid language selection' });
    }
    const updated = await EpcAccount.findByIdAndUpdate(
      accountId,
      { $set: { preferred_language: language } },
      { new: true }
    ).select('preferred_language').lean();
    return res.json({ success: true, preferred_language: updated?.preferred_language || language });
  } catch (error) {
    console.error('update_epc_language error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to save language preference' });
  }
};

module.exports = {
  get_epc_profile,
  update_epc_language,
  onboard_state_gst,
  lookup_gst_details,
  get_epc_notifications,
  mark_epc_notifications_read,
  get_epc_sidebar_counts,
  get_epc_offices,
  add_epc_office,
  update_epc_office,
  set_home_office,
  delete_epc_office,
  get_epc_users,
  create_epc_user,
  update_epc_user,
  delete_epc_user,
  get_epc_admin_overview,
};
