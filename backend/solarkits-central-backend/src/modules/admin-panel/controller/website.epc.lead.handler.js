/**
 * website.epc.lead.handler.js
 *
 * Controller for:
 * 1. Public submission of Bulk Solar Kit inquiries by EPCs from the website banner
 * 2. Admin dashboard listing with state-wise, BDE-wise and status filters
 * 3. Multi-lead selection and bulk assignment to BDEs
 * 4. Status tracking and audit
 */

const mongoose = require('mongoose');
const { WebsiteEpcLead, BDEProfile, BDENotification, BDETerritoryAssignment, EpcAccount, EpcSignupRequest } = require('../models/india_solarshop_db');
const bcrypt = require('bcrypt');
const { sendAdminNotification } = require('../services/admin.notification.service');
const { GeoLevel1 } = require('../models/geolocation_db');
const { promoteMatchingSegmentLeads } = require('../marketing/services/segmentPromotion.service');
const { linkLeadToVisit } = require('../marketing/services/webTelemetry.service');
const { attributeConversionToCampaign } = require('../marketing/services/campaign.service');
const { MarketingCampaign } = require('../marketing/models');
const { resolveWebsiteInfo } = require('../marketing/constants/websiteRegistry');
const { setKnownUserCookie, verifyCookieJson } = require('../../../utils/cookieConfig.util');
const { resolveGroupAssignments } = require('../marketing/services/groupCatalog.service');
const { validateLeadEmail, validateLeadPhone } = require('../../../utils/leadValidation');
const syncVersion = require('../../../utils/syncVersion.util');

const extractClientIpClean = (req = {}) => {
  const fwd = req.headers?.['x-forwarded-for'];
  const raw = (fwd && typeof fwd === 'string') ? fwd.split(',')[0].trim() : (req.ip || req.connection?.remoteAddress || '');
  return String(raw || '').replace(/^::ffff:/, '').trim() || null;
};

const isLoopbackIp = (ip) => !ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';

// Helper to generate unique Lead ID
const generateLeadId = async () => {
  const year = new Date().getFullYear();
  const prefix = `WEB-${year}-`;
  try {
    const count = await WebsiteEpcLead.countDocuments({
      lead_id: { $regex: `^${prefix}` }
    });
    const sequence = String(count + 1).padStart(4, '0');
    const randomSuffix = Math.floor(100 + Math.random() * 900);
    return `${prefix}${sequence}${randomSuffix}`;
  } catch (e) {
    return `${prefix}${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;
  }
};

/**
 * 1. PUBLIC: Submit Bulk Solar Kit Inquiry from Website Banner
 * POST /api/india/v1/website-leads/submit
 */
exports.submit_website_lead = async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      state_name,
      state_id,
      district_name,
      pincode,
      estimated_quantity,
      query_message,
      project_type,
      gst_number,
      gstin,
      source,
      website_key,
      tracking,
    } = req.body;

    // Validation
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Please enter your name or company name.' });
    }

    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    }
    const finalPhone = cleanPhone.slice(-10);

    if (!state_name || !state_name.trim()) {
      return res.status(400).json({ success: false, message: 'Please select your state.' });
    }

    // Auto-resolve state_id if not sent
    let resolvedStateId = state_id && mongoose.Types.ObjectId.isValid(state_id) ? state_id : null;
    if (!resolvedStateId && GeoLevel1) {
      try {
        const foundState = await GeoLevel1.findOne({
          name: { $regex: new RegExp(`^${state_name.trim()}$`, 'i') },
          deleted_at: null,
        }).select('_id');
        if (foundState) resolvedStateId = foundState._id;
      } catch (e) { }
    }

    const leadId = await generateLeadId();
    const trimmedName = name.trim();
    const finalGst = (gst_number || gstin) ? String(gst_number || gstin).trim().toUpperCase() : null;
    const providedEmail = email && email.trim() ? email.trim().toLowerCase() : null;
    const clientIp = extractClientIpClean(req);
    const phoneSuffixRegex = new RegExp(`${finalPhone}$`);

    // 1. Check if already a registered EPC Account (prevent duplicate lead if account exists)
    const epcAccountOr = [
      { whatsapp: phoneSuffixRegex },
      { registered_whatsapp: phoneSuffixRegex },
    ];
    if (providedEmail) epcAccountOr.push({ email: providedEmail });
    if (finalGst) epcAccountOr.push({ gstin: finalGst });

    const existingEpcAccount = await EpcAccount.findOne({
      deleted_at: null,
      $or: epcAccountOr,
    }).select('_id name email whatsapp status').lean();

    if (existingEpcAccount) {
      return res.status(409).json({
        success: false,
        already_exists: true,
        reason: 'account_exists',
        message: 'Aapka EPC account pehle se humare system mein maujood hai! Kripya naya lead form bharne ke bajay apne account mein login karein.',
      });
    }

    // 2. Check if an EPC Signup Request is already pending/registered
    const signupOr = [{ whatsapp: phoneSuffixRegex }];
    if (providedEmail) signupOr.push({ email: providedEmail });
    const existingSignupReq = await EpcSignupRequest.findOne({
      deleted_at: null,
      $or: signupOr,
    }).select('_id company_name status').lean();

    if (existingSignupReq) {
      return res.status(409).json({
        success: false,
        already_exists: true,
        reason: 'signup_exists',
        message: 'Aapki EPC signup request pehle se humare paas registered hai. Humari team jald hi aapka account verify karegi.',
      });
    }

    // 3. Duplicate check across WebsiteEpcLead by mobile, email, GSTIN, or visitor IP (one lead per person)
    const dupOr = [{ phone: phoneSuffixRegex }, { mobile_number: phoneSuffixRegex }];
    if (providedEmail) dupOr.push({ email: providedEmail });
    if (finalGst) dupOr.push({ gst_number: finalGst });
    if (clientIp && !isLoopbackIp(clientIp)) {
      dupOr.push({ submitted_ip: clientIp });
    }

    const existingWebsiteLead = await WebsiteEpcLead.findOne({ deleted_at: null, $or: dupOr }).lean();
    if (existingWebsiteLead) {
      return res.status(409).json({
        success: false,
        already_exists: true,
        reason: 'lead_exists',
        message: `Aapki inquiry (${existingWebsiteLead.lead_id || existingWebsiteLead.name}) pehle se humare paas maujood hai. Ek person sirf ek baar hi lead bhej sakta hai — humari BDE team aapse jald sampark karegi.`,
      });
    }

    // Resolve signed marketing attribution cookie + tracking params
    const signedAttr = req.cookies?.sk_mkt_attr ? verifyCookieJson(req.cookies.sk_mkt_attr) : null;
    const rawCampaignId = req.body.campaign_id || tracking?.campaign_id || signedAttr?.campaign_id || null;
    let resolvedCampaignId = rawCampaignId && mongoose.Types.ObjectId.isValid(String(rawCampaignId)) ? rawCampaignId : null;
    let resolvedCampaignCode = tracking?.campaign_code || signedAttr?.campaign_code || null;
    const resolvedUtmSource = tracking?.utm_source || signedAttr?.utm_source || null;
    const resolvedUtmMedium = tracking?.utm_medium || signedAttr?.utm_medium || null;
    const resolvedUtmCampaign = tracking?.utm_campaign || signedAttr?.utm_campaign || null;
    const resolvedUtmContent = tracking?.utm_content || signedAttr?.utm_content || null;
    const resolvedCtaLabel = req.body.clicked_cta_label || tracking?.cta_label || signedAttr?.cta_label || resolvedUtmContent || null;
    const resolvedRecipientId = tracking?.recipient_id || signedAttr?.recipient_id || null;

    if (!resolvedCampaignId && resolvedUtmCampaign) {
      const matchedCamp = await MarketingCampaign.findOne({
        $or: [
          { campaign_code: String(resolvedUtmCampaign).trim().toUpperCase() },
          { utm_campaign: String(resolvedUtmCampaign).trim() },
        ],
      }).select('_id campaign_code').lean();
      if (matchedCamp) {
        resolvedCampaignId = matchedCamp._id;
        if (!resolvedCampaignCode) resolvedCampaignCode = matchedCamp.campaign_code;
      }
    } else if (resolvedCampaignId && !resolvedCampaignCode) {
      const matchedCamp = await MarketingCampaign.findById(resolvedCampaignId).select('campaign_code').lean();
      if (matchedCamp) resolvedCampaignCode = matchedCamp.campaign_code;
    }

    const siteInfo = resolveWebsiteInfo({
      website_key: tracking?.website_key || website_key,
      site_domain: tracking?.site_domain,
      site_url: tracking?.site_url,
      origin: req.headers?.origin,
      referer: req.headers?.referer,
    });
    const resolvedSource = source || (resolvedCampaignId ? 'marketing-campaign-lead-form' : (siteInfo.website_key === 'solarkits_main' ? 'solarkits-in-website' : 'solar-store-bulk-banner'));

    const newLead = await WebsiteEpcLead.create({
      lead_id: leadId,
      name: trimmedName,
      company_name: trimmedName,
      contact_person: trimmedName,
      phone: finalPhone,
      mobile_number: finalPhone,
      email: email && email.trim() ? email.trim().toLowerCase() : `${finalPhone}@lead.solarkits.in`,
      state_id: resolvedStateId,
      state_name: state_name.trim(),
      district_name: district_name ? district_name.trim() : null,
      pincode: pincode ? pincode.trim() : null,
      project_type: project_type || 'Bulk Solar Combo Kits',
      estimated_quantity: estimated_quantity || 'Bulk Order (5+ Kits)',
      query_message: query_message ? query_message.trim() : null,
      status: 'new',
      lead_status: 'New',
      lead_source: 'portal',
      source: resolvedSource,
      source_panel: 'website',
      website_key: siteInfo.website_key,
      site_domain: siteInfo.site_domain,
      visitor_session_id: tracking?.visitor_session_id || null,
      campaign_id: resolvedCampaignId,
      campaign_code: resolvedCampaignCode,
      utm_source: resolvedUtmSource,
      utm_medium: resolvedUtmMedium,
      utm_campaign: resolvedUtmCampaign,
      utm_content: resolvedUtmContent,
      clicked_cta_label: resolvedCtaLabel,
      submitted_ip: clientIp,
      gst_number: finalGst,
      gst_verification_status: finalGst ? 'pending_admin' : 'unverified',
    });

    // Attribute lead conversion directly to MarketingCampaign stats
    const attrResult = await attributeConversionToCampaign({
      campaignId: resolvedCampaignId,
      utmCampaign: resolvedUtmCampaign,
      email: providedEmail,
      phone: finalPhone,
      eventType: 'lead',
      recipientId: resolvedRecipientId,
    });
    if (attrResult?.attributed_campaign_id && !resolvedCampaignId) {
      await WebsiteEpcLead.updateOne(
        { _id: newLead._id },
        { $set: { campaign_id: attrResult.attributed_campaign_id } }
      ).catch(() => { });
    }

    // Bridge inquiry conversion to Website Performance session telemetry
    await linkLeadToVisit(
      {
        ...(tracking || {}),
        email: newLead.email && !newLead.email.endsWith('@lead.solarkits.in') ? newLead.email : tracking?.email,
        phone: newLead.phone,
        name: newLead.name
      },
      {
        lead_id: newLead._id,
        lead_model: 'website_epc_leads',
        form_key: tracking?.form_key || resolvedSource,
        website_key_fallback: siteInfo.website_key,
      },
      req
    );

    if (newLead.email && !newLead.email.endsWith('@lead.solarkits.in')) {
      setKnownUserCookie(req, res, {
        email: newLead.email,
        phone: newLead.phone,
        name: newLead.name,
        lead_id: newLead._id,
        source: 'lead_submit'
      });
    }

    // Real-time notification to Admin bell icon
    try {
      await sendAdminNotification({
        title: 'New Website EPC Lead Received',
        message: `${newLead.name} (${newLead.state_name}${newLead.district_name ? ', ' + newLead.district_name : ''}) submitted a new bulk inquiry for ${newLead.estimated_quantity}.`,
        category: 'epc',
        priority: 'high',
        action_url: '/admin-panel/solar-shop/india/approve-new-epc',
        metadata: {
          lead_id: newLead.lead_id,
          phone: newLead.phone,
          state: newLead.state_name,
        },
      });
    } catch (notifErr) {
      console.warn('Failed to send admin notification for new EPC lead:', notifErr.message);
    }

    syncVersion.bump(['leads']);
    return res.status(201).json({
      success: true,
      message: 'Thank you! Your bulk solar kit inquiry has been received. Our regional BDE will contact you shortly.',
      data: {
        lead_id: newLead.lead_id,
        name: newLead.name,
        phone: newLead.phone,
        state_name: newLead.state_name,
        created_at: newLead.created_at,
      },
    });
  } catch (error) {
    console.error('Error submitting website EPC lead:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to submit inquiry. Please try again or call our hotline.',
      error: error.message,
    });
  }
};

/**
 * 2. PUBLIC / ADMIN: Get Active States (from Setup Location)
 * GET /api/india/v1/website-leads/active-states
 */
exports.get_active_states = async (req, res) => {
  try {
    let states = [];
    if (GeoLevel1) {
      states = await GeoLevel1.find({
        is_active: { $ne: false },
        deleted_at: null,
      })
        .select('_id name state_code')
        .sort({ name: 1 })
        .lean();
    }

    // Fallback if none found
    if (!states || states.length === 0) {
      const fallback = [
        'Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa',
        'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand',
        'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha',
        'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Uttar Pradesh',
        'Uttarakhand', 'West Bengal'
      ];
      states = fallback.map(name => ({ name, state_code: name.slice(0, 2).toUpperCase() }));
    }

    return res.json({
      success: true,
      states,
    });
  } catch (error) {
    console.error('Error fetching active states for leads:', error);
    return res.status(500).json({ success: false, message: 'Failed to load states' });
  }
};

/**
 * 2b. PUBLIC: Get Live Configured Kits by Type (Combo Kits, Govt Tender Kits, Customize Kits)
 * GET /api/india/v1/website-leads/kit-options
 */
exports.get_kit_options = async (req, res) => {
  try {
    const db = mongoose.connection.db;
    const { GovtTenderKit } = require('../models/india_solarshop_db');

    const [k1, k2, customKits, govtKits] = await Promise.all([
      db.collection('pc_comobo_kit').find({ deleted_at: null, is_active: { $ne: false } }).toArray().catch(() => []),
      db.collection('pc_combo_kits').find({ deleted_at: null, is_active: { $ne: false } }).toArray().catch(() => []),
      db.collection('pc_customize_kits').find({ deleted_at: null, is_active: { $ne: false } }).toArray().catch(() => []),
      GovtTenderKit ? GovtTenderKit.find({ deleted_at: null, is_active: { $ne: false } }).lean().catch(() => []) : [],
    ]);

    const comboMap = new Map();
    [...k1, ...k2].forEach((k) => {
      if (k && k._id) comboMap.set(k._id.toString(), k);
    });

    const kits = [];
    comboMap.forEach((k) => {
      kits.push({
        id: k._id.toString(),
        name: k.name || k.kit_name || 'Solar Combo Kit',
        capacity: k.capacity || '',
        kit_type: 'Combo Kits',
      });
    });

    (customKits || []).forEach((k) => {
      if (!k || !k._id) return;
      kits.push({
        id: k._id.toString(),
        name: k.name || k.kit_name || 'Customize Solar Kit',
        capacity: k.capacity || '',
        kit_type: 'Customize Kits',
      });
    });

    (govtKits || []).forEach((g) => {
      const baseKit = g.combo_kit_id ? comboMap.get(g.combo_kit_id.toString()) : null;
      const gName = g.display_name || baseKit?.name || 'Govt Tender Kit';
      kits.push({
        id: g._id.toString(),
        name: g.state_name ? `${gName} (${g.state_name})` : gName,
        capacity: baseKit?.capacity || '',
        kit_type: 'Government Tender Kits',
      });
    });

    const kitTypes = Array.from(new Set(kits.map((k) => k.kit_type)));
    return res.json({
      success: true,
      kit_types: kitTypes,
      kits,
    });
  } catch (error) {
    console.error('Error fetching live kit options:', error);
    return res.status(500).json({ success: false, message: 'Failed to load kit options' });
  }
};

/**
 * 3. ADMIN: Get Live BDE List for Assignment Dropdown
 * GET /admin-api/website-leads/bdes
 */
exports.get_active_bdes = async (req, res) => {
  try {
    const bdes = await BDEProfile.find({
      status: { $ne: 'inactive' },
      deleted_at: null,
    })
      .select('_id bde_id full_name mobile_number email state_name')
      .sort({ full_name: 1 })
      .lean();

    return res.json({
      success: true,
      bdes,
    });
  } catch (error) {
    console.error('Error fetching BDEs:', error);
    return res.status(500).json({ success: false, message: 'Failed to load BDEs' });
  }
};

/**
 * 4. ADMIN: List Website EPC Leads with Filters & Stats
 * GET /admin-api/website-leads/list
 */
exports.list_website_leads = async (req, res) => {
  try {
    const {
      search,
      state_name,
      cluster_name,
      status,
      bde_id,
      group,
      page = 1,
      limit = 20,
    } = req.query;

    // Exclude EPC Marketing panel CSV bulk uploads (keep Website EPC Leads focused on website inquiries)
    const WEBSITE_BASE_FILTER = {
      deleted_at: null,
      source_panel: { $ne: 'epc_marketing' },
      lead_source: { $ne: 'audience_dynamic_import' },
      lead_id: { $not: /^IMP-/i },
    };
    const query = { ...WEBSITE_BASE_FILTER };

    // Search filter
    if (search && search.trim()) {
      const s = search.trim();
      query.$or = [
        { lead_id: { $regex: s, $options: 'i' } },
        { name: { $regex: s, $options: 'i' } },
        { company_name: { $regex: s, $options: 'i' } },
        { contact_person: { $regex: s, $options: 'i' } },
        { phone: { $regex: s, $options: 'i' } },
        { mobile_number: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { state_name: { $regex: s, $options: 'i' } },
        { district_name: { $regex: s, $options: 'i' } },
        { cluster_name: { $regex: s, $options: 'i' } },
        { cluster_code: { $regex: s, $options: 'i' } },
        { pincode: { $regex: s, $options: 'i' } },
      ];
    }

    // State filter
    if (state_name && state_name !== 'all' && state_name.trim()) {
      query.state_name = state_name.trim();
    }

    // Cluster filter
    if (cluster_name && cluster_name !== 'all' && cluster_name.trim()) {
      if (cluster_name === 'unassigned') {
        query.$and = (query.$and || []).concat([
          { $or: [{ cluster_name: null }, { cluster_name: '' }] }
        ]);
      } else {
        query.cluster_name = cluster_name.trim();
      }
    }

    // Status filter
    if (status && status !== 'all' && status.trim()) {
      if (status === 'unassigned') {
        query.$and = (query.$and || []).concat([
          { $or: [{ status: 'new' }, { status: null }, { assigned_bde_id: null }] }
        ]);
      } else if (status === 'assigned') {
        query.assigned_bde_id = { $ne: null };
      } else {
        query.$or = [{ status: status.trim() }, { lead_status: { $regex: new RegExp(`^${status.trim()}$`, 'i') } }];
      }
    }

    // BDE filter
    if (bde_id && bde_id !== 'all' && bde_id.trim()) {
      if (bde_id === 'unassigned') {
        query.assigned_bde_id = null;
      } else if (mongoose.Types.ObjectId.isValid(bde_id)) {
        query.$or = [{ assigned_bde_id: bde_id }, { current_bde_id: bde_id }];
      }
    }

    if (group && group !== 'all' && group !== 'ALL' && group.trim()) {
      const gStr = group.trim();
      const gOr = [{ group_names: new RegExp(`^${gStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }];
      if (mongoose.Types.ObjectId.isValid(gStr)) {
        gOr.push({ group_ids: new mongoose.Types.ObjectId(gStr) });
      }
      query.$and = (query.$and || []).concat([{ $or: gOr }]);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    // 🚀 Parallel optimized query execution with indexed scans
    const [rawLeads, totalCount, totalAll, unassignedCount, assignedCount, onboardedCount, availableStates, availableClusters, clusterBreakdown, rawBdes] = await Promise.all([
      WebsiteEpcLead.find(query)
        .populate('assigned_bde_id', 'full_name bde_id mobile_number email')
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      WebsiteEpcLead.countDocuments(query),
      WebsiteEpcLead.countDocuments(WEBSITE_BASE_FILTER),
      WebsiteEpcLead.countDocuments({
        ...WEBSITE_BASE_FILTER,
        $or: [
          { assigned_bde_id: null, current_bde_id: null },
          { status: 'new' },
        ],
      }),
      WebsiteEpcLead.countDocuments({
        ...WEBSITE_BASE_FILTER,
        $or: [{ assigned_bde_id: { $ne: null } }, { current_bde_id: { $ne: null } }],
      }),
      WebsiteEpcLead.countDocuments({
        ...WEBSITE_BASE_FILTER,
        $or: [
          { status: { $in: ['onboarded', 'converted'] } },
          { lead_status: { $in: ['Onboarded', 'Assigned to Franchisee', 'Converted'] } },
        ],
      }),
      WebsiteEpcLead.distinct('state_name', { ...WEBSITE_BASE_FILTER, state_name: { $nin: [null, ''] } }),
      WebsiteEpcLead.distinct('cluster_name', { ...WEBSITE_BASE_FILTER, cluster_name: { $nin: [null, ''] } }),
      WebsiteEpcLead.aggregate([
        { $match: WEBSITE_BASE_FILTER },
        {
          $group: {
            _id: {
              state_name: { $ifNull: ['$state_name', ''] },
              cluster_name: { $ifNull: ['$cluster_name', ''] },
              cluster_code: { $ifNull: ['$cluster_code', ''] },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]),
      BDEProfile.find({
        status: { $ne: 'inactive' },
        deleted_at: null,
      })
        .select('_id bde_id full_name mobile_number email')
        .sort({ full_name: 1 })
        .lean(),
    ]);

    const leads = rawLeads.map(l => {
      const gstin = l.gst_number || l.gstin;
      const orders = Number(l.lifetime_orders || l.orders_count || 0);
      let calculatedType = 'Registered EPC';
      if (orders > 0) {
        calculatedType = 'Buyer EPC';
      } else if (gstin && String(gstin).trim().length >= 10) {
        calculatedType = 'Verified EPC';
      }

      return {
        ...l,
        name: l.name || l.contact_person || l.company_name || 'EPC Contractor',
        phone: l.phone || l.mobile_number || 'N/A',
        status: l.status || (l.assigned_bde_id ? 'assigned' : 'new'),
        epc_type: l.epc_type || calculatedType,
      };
    });

    // Active BDE territory assignments lookup
    const bdeIds = rawBdes.map((b) => b._id);
    const territories = bdeIds.length > 0 ? await BDETerritoryAssignment.find({
      bde_id: { $in: bdeIds },
      status: 'active',
    }).lean() : [];

    const territoryMap = new Map();
    territories.forEach((t) => {
      const bId = t.bde_id.toString();
      if (!territoryMap.has(bId)) territoryMap.set(bId, []);
      territoryMap.get(bId).push({
        state_id: t.state_id,
        state_name: t.state_name,
        district_names: t.district_names || [],
      });
    });

    const availableBdes = rawBdes.map((b) => {
      const bTerritories = territoryMap.get(b._id.toString()) || [];
      const stateNames = [...new Set(bTerritories.map((t) => t.state_name).filter(Boolean))];
      const districtNames = [...new Set(bTerritories.flatMap((t) => t.district_names || []).filter(Boolean))];
      return {
        ...b,
        territories: bTerritories,
        state_names: stateNames,
        district_names: districtNames,
        display_label: `${b.full_name} (${b.bde_id}) - ${stateNames.length > 0 ? stateNames.join(', ') : 'No Territory Assigned'}`,
      };
    });

    return res.json({
      success: true,
      leads,
      pagination: {
        total: totalCount,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(totalCount / limitNum),
      },
      stats: {
        total_leads: totalAll,
        unassigned_count: unassignedCount,
        assigned_count: assignedCount,
        onboarded_count: onboardedCount,
        converted_count: onboardedCount,
      },
      available_states: availableStates.filter(Boolean).sort(),
      available_clusters: availableClusters.filter(Boolean).sort(),
      cluster_summary: clusterBreakdown.map((c) => ({
        state_name: c._id?.state_name || 'Unspecified',
        cluster_name: c._id?.cluster_name || '',
        cluster_code: c._id?.cluster_code || '',
        count: c.count,
      })),
      available_bdes: availableBdes,
    });
  } catch (error) {
    console.error('Error listing website EPC leads:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch leads', error: error.message });
  }
};

/**
 * 5. ADMIN: Multi-Select Bulk Assign Leads to a BDE
 * POST /admin-api/website-leads/bulk-assign
 */
exports.bulk_assign_leads = async (req, res) => {
  try {
    const { lead_ids, bde_id } = req.body;

    if (!Array.isArray(lead_ids) || lead_ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Please select at least one lead to assign.' });
    }

    if (!bde_id || !mongoose.Types.ObjectId.isValid(bde_id)) {
      return res.status(400).json({ success: false, message: 'Please select a valid BDE.' });
    }

    const bde = await BDEProfile.findById(bde_id).select('_id bde_id full_name mobile_number email');
    if (!bde) {
      return res.status(404).json({ success: false, message: 'Selected BDE not found in system.' });
    }

    const assignedBy = req.user?.full_name || req.user?.name || 'Admin';
    const now = new Date();

    // Map lead_ids to either ObjectIds or lead_id strings
    const idFilters = lead_ids.map(id => {
      if (mongoose.Types.ObjectId.isValid(id)) {
        return { _id: id };
      }
      return { lead_id: id };
    });

    // Verify BDE active territory matches the leads' states
    const bdeTerritories = await BDETerritoryAssignment.find({
      bde_id: bde._id,
      status: 'active',
    }).lean();
    const bdeStates = [...new Set(bdeTerritories.map((t) => t.state_name?.trim().toLowerCase()).filter(Boolean))];

    if (bdeStates.length > 0 && !req.body.override_territory) {
      const leadsToAssign = await WebsiteEpcLead.find({ $or: idFilters, deleted_at: null }).lean();
      const mismatchedLeads = leadsToAssign.filter((l) => {
        const leadState = (l.state_name || l.state || '').trim().toLowerCase();
        return leadState && !bdeStates.includes(leadState);
      });

      if (mismatchedLeads.length > 0) {
        const mismatchNames = [...new Set(mismatchedLeads.map((l) => l.state_name || l.state))];
        return res.status(400).json({
          success: false,
          message: `Territory Mismatch: BDE ${bde.full_name} is assigned to ${bdeStates.map(s => s.toUpperCase()).join(', ')}, but ${mismatchedLeads.length} selected lead(s) are from ${mismatchNames.join(', ')}. Please select a BDE covering that state.`,
        });
      }
    }

    const result = await WebsiteEpcLead.updateMany(
      { $or: idFilters, deleted_at: null },
      {
        $set: {
          assigned_bde_id: bde._id,
          current_bde_id: bde._id,
          assigned_bde_name: bde.full_name,
          assigned_bde_phone: bde.mobile_number,
          assigned_at: now,
          assigned_by: assignedBy,
          status: 'assigned',
          lead_status: 'New',
          lead_source: 'head_office_assigned',
        },
      }
    );

    // Real-time notification to Admin bell icon
    try {
      await sendAdminNotification({
        title: 'EPC Leads Assigned to BDE',
        message: `${result.modifiedCount} EPC lead(s) assigned to BDE ${bde.full_name}.`,
        category: 'bde',
        priority: 'normal',
        action_url: '/admin-panel/solar-shop/india/approve-new-epc',
        metadata: {
          bde_id: bde._id,
          count: result.modifiedCount,
        },
      });
    } catch (notifErr) {
      console.warn('Failed to send admin notification for bulk assignment:', notifErr.message);
    }

    // Real-time notification to BDE portal bell icon
    try {
      if (BDENotification) {
        await BDENotification.create({
          bde_id: bde._id,
          title: 'New EPC Leads Assigned',
          message: `Head Office assigned ${result.modifiedCount} new EPC contractor lead(s) to you. Please follow up.`,
          type: 'epc_lead',
          link: '/epc-leads',
          action_label: 'View EPC Leads',
          entity_type: 'website_epc_leads',
        });
      }
    } catch (bdeNotifErr) {
      console.warn('Failed to send BDE notification:', bdeNotifErr.message);
    }

    syncVersion.bump(['leads']);
    return res.json({
      success: true,
      message: `Successfully assigned ${result.modifiedCount} lead(s) to BDE ${bde.full_name}.`,
      modified_count: result.modifiedCount,
      assigned_bde: {
        _id: bde._id,
        bde_id: bde.bde_id,
        full_name: bde.full_name,
      },
    });
  } catch (error) {
    console.error('Error bulk assigning leads:', error);
    return res.status(500).json({ success: false, message: 'Failed to assign leads', error: error.message });
  }
};

/**
 * 6. ADMIN: Update Single Lead Status or Remarks
 * PATCH /admin-api/website-leads/:id
 */
exports.update_lead = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, remarks, assigned_bde_id } = req.body;

    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { lead_id: id };
    const lead = await WebsiteEpcLead.findOne(query);

    if (!lead) {
      return res.status(404).json({ success: false, message: 'Lead not found.' });
    }

    if (status) {
      lead.status = (status === 'approved' || status === 'converted') ? 'converted' : status;
      if (status === 'approved' || status === 'converted') {
        lead.lead_status = 'Converted';
        try {
          const cleanPhone = String(lead.phone || '').replace(/\D/g, '').slice(-10);
          const epcEmail = (lead.email && lead.email.trim() && !lead.email.includes('@lead.solarkits.in'))
            ? lead.email.trim().toLowerCase()
            : `${cleanPhone}@epc.solarkits.in`;

          if (EpcAccount) {
            const leadGstNormalized = lead.gst_number ? String(lead.gst_number).trim().toUpperCase() : null;
            const hasCheckableGst = Boolean(leadGstNormalized && leadGstNormalized.length >= 10 && leadGstNormalized !== 'PENDING');
            const phoneVariants = cleanPhone.length === 10
              ? [cleanPhone, `+91${cleanPhone}`, `91${cleanPhone}`]
              : (cleanPhone ? [cleanPhone] : []);
            const epcDupOr = [{ email: epcEmail }];
            if (phoneVariants.length > 0) {
              epcDupOr.push(
                { whatsapp: { $in: phoneVariants } },
                { mobile: { $in: phoneVariants } },
                { registered_whatsapp: { $in: phoneVariants } }
              );
            }
            if (hasCheckableGst) {
              epcDupOr.push({ gstin: leadGstNormalized });
            }

            let existingAccount = await EpcAccount.findOne({
              $or: epcDupOr,
              deleted_at: null
            });

            let targetAccount = existingAccount;
            if (!existingAccount) {
              const defaultPassword = cleanPhone.slice(-4) || '1234';
              const passwordHash = await bcrypt.hash(defaultPassword, 10);
              const leadGst = hasCheckableGst ? leadGstNormalized : null;
              const hasValidGst = hasCheckableGst;
              lead.gst_verification_status = hasValidGst ? 'pending_admin' : 'unverified';
              const createdAcc = await EpcAccount.create({
                name: lead.name,
                company_name: lead.company_name || lead.name,
                email: epcEmail,
                whatsapp: cleanPhone,
                password_hash: passwordHash,
                status: 'approved',
                epc_type: 'Registered EPC',
                onboarding_source: 'website',
                gstin: leadGst,
                is_gstin_active: false,
                gst_verification_status: hasValidGst ? 'pending_admin' : 'unverified',
                state_name: lead.state_name,
                district_name: lead.district_name,
                pincode: lead.pincode,
                is_whatsapp_verified: true,
                is_email_verified: Boolean(lead.email && !lead.email.includes('@lead.solarkits.in'))
              });
              targetAccount = createdAcc;
              console.log(`Auto-created approved EpcAccount for lead: ${lead.name} (${epcEmail})`);
            } else {
              existingAccount.status = 'approved';
              const leadGstExisting = lead.gst_number ? String(lead.gst_number).trim().toUpperCase() : null;
              if (leadGstExisting && !existingAccount.is_gstin_active) {
                existingAccount.gstin = leadGstExisting;
                existingAccount.is_gstin_active = false;
                existingAccount.gst_verification_status = 'pending_admin';
                lead.gst_verification_status = 'pending_admin';
              }
              await existingAccount.save();
              console.log(`Updated existing EpcAccount status to approved for lead: ${lead.name}`);
            }

            const verifiedLeadGst = lead.gst_number ? String(lead.gst_number).trim().toUpperCase() : '';
            if (verifiedLeadGst) {
              try {
                await promoteMatchingSegmentLeads({
                  email: epcEmail,
                  phone: cleanPhone,
                  gstin: verifiedLeadGst,
                  epcAccount: targetAccount,
                  legalName: lead.company_name || lead.name,
                  tradeName: lead.company_name || lead.name,
                  stateName: lead.state_name,
                  districtName: lead.district_name,
                  verificationStatus: 'verified_admin'
                });
              } catch (promoErr) {
                console.warn('[update_epc_lead] Segment promotion notice:', promoErr.message);
              }
            }
          }
        } catch (accErr) {
          console.warn('Auto-create EpcAccount error on lead approval:', accErr.message);
        }
      }
    }
    if (remarks !== undefined) lead.remarks = remarks;

    if (assigned_bde_id) {
      if (mongoose.Types.ObjectId.isValid(assigned_bde_id)) {
        const bde = await BDEProfile.findById(assigned_bde_id);
        if (bde) {
          // Check state territory match
          const leadState = (lead.state_name || lead.state || '').trim().toLowerCase();
          if (leadState && !req.body.override_territory) {
            const bdeTerritories = await BDETerritoryAssignment.find({
              bde_id: bde._id,
              status: 'active',
            }).lean();
            const bdeStates = [...new Set(bdeTerritories.map((t) => t.state_name?.trim().toLowerCase()).filter(Boolean))];
            if (bdeStates.length > 0 && !bdeStates.includes(leadState)) {
              return res.status(400).json({
                success: false,
                message: `Territory Mismatch: BDE ${bde.full_name} is assigned to ${bdeStates.map(s => s.toUpperCase()).join(', ')}, but this lead is from ${lead.state_name || lead.state}. Please choose a BDE covering ${lead.state_name || lead.state}.`,
              });
            }
          }

          lead.assigned_bde_id = bde._id;
          lead.assigned_bde_name = bde.full_name;
          lead.assigned_bde_phone = bde.mobile_number;
          lead.assigned_at = new Date();
          lead.assigned_by = req.user?.full_name || 'Admin';
          if (lead.status === 'new') lead.status = 'assigned';
        }
      } else if (assigned_bde_id === 'unassign') {
        lead.assigned_bde_id = null;
        lead.assigned_bde_name = null;
        lead.assigned_bde_phone = null;
        lead.assigned_at = null;
        lead.status = 'new';
      }
    }

    await lead.save();

    if (assigned_bde_id && assigned_bde_id !== 'unassign' && lead.assigned_bde_id) {
      try {
        if (BDENotification) {
          await BDENotification.create({
            bde_id: lead.assigned_bde_id,
            title: 'New EPC Lead Assigned',
            message: `Head Office assigned lead ${lead.lead_id} (${lead.name}, ${lead.state_name}) to you.`,
            type: 'epc_lead',
            link: '/epc-leads',
            action_label: 'View Lead',
            entity_type: 'website_epc_leads',
            entity_id: lead.lead_id,
          });
        }
        await sendAdminNotification({
          title: 'EPC Lead Assigned to BDE',
          message: `Lead ${lead.lead_id} assigned to BDE ${lead.assigned_bde_name || 'BDE'}.`,
          category: 'bde',
          priority: 'normal',
          action_url: '/admin-panel/solar-shop/india/approve-new-epc',
          metadata: { lead_id: lead.lead_id },
        });
      } catch (bdeErr) {
        console.warn('Failed to create notification for single lead assignment:', bdeErr.message);
      }
    }

    syncVersion.bump(['leads', 'epcs', 'kyc']);
    return res.json({
      success: true,
      message: 'Lead updated successfully.',
      lead,
    });
  } catch (error) {
    console.error('Error updating lead:', error);
    return res.status(500).json({ success: false, message: 'Failed to update lead', error: error.message });
  }
};

/**
 * 6. ADMIN: Import Leads with Dynamic BDE-Style Mapping, Batch Defaults & Option B Duplicate Prevention
 * POST /admin-api/website-leads/import
 */
exports.import_leads = async (req, res) => {
  try {
    const { leads = [], default_settings = {} } = req.body;
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, message: 'No leads provided in payload.' });
    }

    const { cleanStateToken, buildGeoAndClusterResolver } = require('../marketing/services/segmentGeo.service');
    const { createGroupAssignmentResolver } = require('../marketing/services/groupCatalog.service');
    const year = new Date().getFullYear();

    // Load live Indian states, Franchisee Clusters, and Group Catalog once per batch
    const [allStates, geoResolver, resolveGroups] = await Promise.all([
      GeoLevel1 ? GeoLevel1.find({ is_active: true, deleted_at: null }).select('_id name').lean() : [],
      buildGeoAndClusterResolver().catch(() => null),
      createGroupAssignmentResolver(),
    ]);
    const stateLookup = new Map();
    for (const s of allStates) {
      stateLookup.set(String(s.name).toLowerCase(), s);
      const tok = cleanStateToken(s.name);
      if (tok) stateLookup.set(tok, s);
    }

    const reqFieldsArr = Array.isArray(default_settings.required_fields) && default_settings.required_fields.length > 0
      ? default_settings.required_fields
      : ['company_name', 'mobile_number', 'state_name'];
    const reqSet = new Set(reqFieldsArr);

    // Extract phones/emails/GSTs across batch for Option B cross-DB duplicate checking
    const batchPhones = [];
    const batchEmails = [];
    const batchGsts = [];
    for (const item of leads) {
      const p10 = String(item.mobile_number || item.phone || item.mobile || item.whatsapp || item.whatsapp_number || '').replace(/\D/g, '').slice(-10);
      const em = item.email ? String(item.email).trim().toLowerCase() : '';
      const gstVal = (item.gst_number || item.gstin) ? String(item.gst_number || item.gstin).trim().toUpperCase() : '';
      if (p10.length === 10) batchPhones.push(p10);
      if (em && em.includes('@')) batchEmails.push(em);
      if (gstVal && gstVal.length >= 10) batchGsts.push(gstVal);
    }

    const existingLeadPhoneSet = new Set();
    const existingLeadEmailMap = new Map();
    const existingLeadGstSet = new Set();
    const existingAccountPhoneSet = new Set();
    const existingAccountEmailMap = new Map();
    const existingAccountGstSet = new Set();

    if (batchPhones.length > 0 || batchEmails.length > 0 || batchGsts.length > 0) {
      const leadOr = [];
      if (batchPhones.length > 0) leadOr.push({ phone: { $in: batchPhones } }, { mobile_number: { $in: batchPhones } });
      if (batchEmails.length > 0) leadOr.push({ email: { $in: batchEmails } });
      if (batchGsts.length > 0) leadOr.push({ gst_number: { $in: batchGsts } });

      const [existingLeads, existingAccounts] = await Promise.all([
        leadOr.length > 0 ? WebsiteEpcLead.find({ deleted_at: null, $or: leadOr }).select('name company_name phone mobile_number email gst_number').lean() : [],
        EpcAccount && (batchPhones.length > 0 || batchEmails.length > 0 || batchGsts.length > 0)
          ? EpcAccount.find({
            deleted_at: null,
            $or: [
              ...(batchPhones.length > 0 ? [{ whatsapp: { $in: batchPhones } }, { phone: { $in: batchPhones } }, { registered_whatsapp: { $in: batchPhones } }] : []),
              ...(batchEmails.length > 0 ? [{ email: { $in: batchEmails } }] : []),
              ...(batchGsts.length > 0 ? [{ gstin: { $in: batchGsts } }] : []),
            ]
          }).select('name company_name whatsapp phone registered_whatsapp email gstin status').lean()
          : [],
      ]);

      for (const l of existingLeads) {
        const p10 = String(l.mobile_number || l.phone || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10) existingLeadPhoneSet.add(p10);
        if (l.email) existingLeadEmailMap.set(String(l.email).toLowerCase(), l.company_name || l.name || 'Website Lead');
        if (l.gst_number) existingLeadGstSet.add(String(l.gst_number).trim().toUpperCase());
      }
      for (const acc of existingAccounts) {
        const p10 = String(acc.whatsapp || acc.phone || acc.registered_whatsapp || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10) existingAccountPhoneSet.add(p10);
        if (acc.email) existingAccountEmailMap.set(String(acc.email).toLowerCase(), acc.company_name || acc.name || 'Platform EPC');
        if (acc.gstin) existingAccountGstSet.add(String(acc.gstin).trim().toUpperCase());
      }
    }

    let createdCount = 0;
    let duplicatesSkipped = 0;
    let skippedInvalid = 0;
    const skippedDetails = [];
    const seenInFilePhones = new Set();
    const seenInFileEmails = new Set();
    const seenInFileGsts = new Set();
    const clusterSummary = {};
    const stateSummary = {};
    const docsToInsert = [];

    for (let idx = 0; idx < leads.length; idx++) {
      const item = leads[idx] || {};
      const trimmedName = String(item.company_name || item.name || item.firm_name || '').trim();
      const rawPhoneInput = String(item.mobile_number || item.phone || item.mobile || item.whatsapp || item.whatsapp_number || '').trim();
      const phoneCheck = validateLeadPhone(rawPhoneInput, { country: 'india' });
      const finalPhone = phoneCheck.valid ? phoneCheck.phone10 : '';
      const emailCheck = validateLeadEmail(item.email);
      const cleanEmail = emailCheck.valid ? emailCheck.email : '';

      const rawStateInput = String(item.state_name || item.state || default_settings.default_state || '').trim();
      const rawDistrictInput = String(item.district_name || item.district || default_settings.default_district || '').trim();
      const rawClusterInput = String(item.cluster_name || item.cluster || default_settings.default_cluster || '').trim();

      const resolvedGeo = geoResolver
        ? geoResolver.resolve({ stateName: rawStateInput, districtName: rawDistrictInput, clusterName: rawClusterInput })
        : null;
      const resolvedStateDoc = rawStateInput
        ? stateLookup.get(rawStateInput.toLowerCase()) || stateLookup.get(cleanStateToken(rawStateInput)) || null
        : null;
      const finalStateId = resolvedGeo?.state_id || resolvedStateDoc?._id || null;
      const finalStateName = resolvedGeo?.state || resolvedStateDoc?.name || rawStateInput;
      const resolvedDistrictName = resolvedGeo?.district || rawDistrictInput || null;
      const finalClusterId = resolvedGeo?.cluster_id || null;
      const finalClusterName = resolvedGeo?.cluster_name || rawClusterInput || null;
      const finalClusterCode = resolvedGeo?.cluster_code || null;

      let invalidReason = '';
      if (!trimmedName && !finalPhone && !cleanEmail && emailCheck.isEmpty && phoneCheck.isEmpty) {
        invalidReason = 'Empty row (missing Name, Phone & Email)';
      } else if (reqSet.has('company_name') && !trimmedName) {
        invalidReason = 'Missing required Company / Firm Name';
      } else if (reqSet.has('mobile_number') && !finalPhone) {
        invalidReason = phoneCheck.reason || 'Missing required 10-digit Mobile Number';
      } else if (!phoneCheck.isEmpty && !phoneCheck.valid) {
        invalidReason = phoneCheck.reason || 'Invalid / fake Mobile Number';
      } else if (reqSet.has('email') && !cleanEmail) {
        invalidReason = emailCheck.reason || 'Missing or invalid Email Address';
      } else if (!emailCheck.isEmpty && !emailCheck.valid) {
        invalidReason = emailCheck.reason || 'Invalid / fake Email Address';
      } else if (reqSet.has('state_name') && !finalStateName) {
        invalidReason = 'Missing required State (no state/district match or Default State selected)';
      } else if (reqSet.has('district_name') && !resolvedDistrictName) {
        invalidReason = 'Missing required District / City';
      }

      if (invalidReason) {
        skippedInvalid++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: idx + 1,
            name: trimmedName || `Row ${idx + 1}`,
            phone: finalPhone || rawPhoneInput,
            email: cleanEmail || emailCheck.email,
            reason: invalidReason,
          });
        }
        continue;
      }

      const cleanGst = (item.gst_number || item.gstin) ? String(item.gst_number || item.gstin).trim().toUpperCase() : null;

      // Option B Cross-DB + Intra-File Duplicate Check (never block whole file)
      if (
        (finalPhone && existingAccountPhoneSet.has(finalPhone)) ||
        (cleanEmail && existingAccountEmailMap.has(cleanEmail)) ||
        (cleanGst && existingAccountGstSet.has(cleanGst))
      ) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: idx + 1,
            name: trimmedName,
            phone: finalPhone,
            email: cleanEmail,
            reason: 'Already registered on SolarKits Platform (EpcAccount)',
          });
        }
        continue;
      }

      if (
        (finalPhone && existingLeadPhoneSet.has(finalPhone)) ||
        (cleanEmail && existingLeadEmailMap.has(cleanEmail)) ||
        (cleanGst && existingLeadGstSet.has(cleanGst))
      ) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: idx + 1,
            name: trimmedName,
            phone: finalPhone,
            email: cleanEmail,
            reason: 'Already exists in Website EPC Leads',
          });
        }
        continue;
      }

      if (
        (finalPhone && seenInFilePhones.has(finalPhone)) ||
        (cleanEmail && seenInFileEmails.has(cleanEmail)) ||
        (cleanGst && seenInFileGsts.has(cleanGst))
      ) {
        duplicatesSkipped++;
        if (skippedDetails.length < 300) {
          skippedDetails.push({
            row_number: idx + 1,
            name: trimmedName,
            phone: finalPhone,
            email: cleanEmail,
            reason: 'Duplicate entry in same uploaded file',
          });
        }
        continue;
      }

      if (finalPhone) seenInFilePhones.add(finalPhone);
      if (cleanEmail) seenInFileEmails.add(cleanEmail);
      if (cleanGst) seenInFileGsts.add(cleanGst);
      const lifetimeOrders = Number(item.lifetime_orders || item.lifetimeOrders || item.orders || 0);

      let epcType = String(item.epc_type || default_settings.default_epc_type || '').trim();
      if (!epcType) {
        if (lifetimeOrders > 0) epcType = 'Buyer EPC';
        else if (cleanGst && cleanGst.length >= 10) epcType = 'Verified EPC';
        else epcType = 'Registered EPC';
      }

      const finalDistrict = resolvedDistrictName;
      const finalSource = String(item.lead_source || item.source || default_settings.default_lead_source || 'csv_dynamic_import').trim();
      const finalRemarks = String(item.remarks || default_settings.default_remarks || '').trim() || null;
      const finalProducts = String(item.interested_products || item.project_type || '').trim() || 'Bulk Solar Combo Kits';

      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const leadId = `WEB-${year}-${Date.now().toString().slice(-4)}${randomSuffix}-${idx}`;
      const rowGroupText = String(item.group || item.group_name || item.kit_group || item.groups || '').trim();
      const groupMeta = await resolveGroups({
        defaultGroupIds: default_settings.default_group_ids || (default_settings.default_group_id ? [default_settings.default_group_id] : []),
        defaultGroupNames: default_settings.default_group_names || (default_settings.default_group_name ? [default_settings.default_group_name] : []),
        rowGroupText
      });

      docsToInsert.push({
        lead_id: leadId,
        name: trimmedName || cleanEmail || finalPhone,
        company_name: trimmedName || cleanEmail || finalPhone,
        contact_person: String(item.contact_person || trimmedName || cleanEmail || finalPhone).trim(),
        phone: finalPhone || null,
        mobile_number: finalPhone || null,
        email: cleanEmail || null,
        state_id: finalStateId,
        state_name: finalStateName || '',
        district_id: resolvedGeo?.district_id || null,
        district_name: finalDistrict,
        cluster_id: finalClusterId,
        cluster_name: finalClusterName,
        cluster_code: finalClusterCode,
        pincode: item.pincode ? String(item.pincode).replace(/\D/g, '').slice(0, 6) || null : null,
        address_line: item.address_line ? String(item.address_line).trim() : null,
        project_type: finalProducts,
        interested_products: finalProducts,
        estimated_quantity: item.estimated_quantity || (lifetimeOrders > 0 ? `${lifetimeOrders} Kits` : ''),
        follow_up_date: item.follow_up_date || null,
        remarks: finalRemarks,
        status: 'new',
        lead_status: 'New',
        lead_source: finalSource,
        source: finalSource,
        gst_number: cleanGst,
        gst_verification_status: cleanGst ? 'verified_admin' : 'unverified',
        epc_type: epcType,
        group_ids: groupMeta.group_ids,
        group_names: groupMeta.group_names,
        kit_capacity_kw: groupMeta.kit_capacity_kw,
        lifetime_orders: lifetimeOrders,
        custom_attributes: item.custom_attributes || item.custom_fields || {},
      });

      if (finalStateName) stateSummary[finalStateName] = (stateSummary[finalStateName] || 0) + 1;
      if (finalClusterName) clusterSummary[finalClusterName] = (clusterSummary[finalClusterName] || 0) + 1;
      createdCount++;
    }

    if (docsToInsert.length > 0) {
      for (let i = 0; i < docsToInsert.length; i += 500) {
        await WebsiteEpcLead.insertMany(docsToInsert.slice(i, i + 500), { ordered: false });
      }
    }

    syncVersion.bump(['leads']);
    return res.status(201).json({
      success: true,
      message: `Imported ${createdCount} lead(s) across States & Clusters. Skipped ${duplicatesSkipped} duplicate(s) and ${skippedInvalid} invalid row(s).`,
      count: createdCount,
      imported_count: createdCount,
      duplicates_skipped: duplicatesSkipped,
      skipped_invalid: skippedInvalid,
      cluster_summary: clusterSummary,
      state_summary: stateSummary,
      skipped_details: skippedDetails,
    });
  } catch (error) {
    console.error('Error importing leads in WebsiteEpcLead handler:', error);
    return res.status(500).json({ success: false, message: 'Failed to import leads', error: error.message });
  }
};

/**
 * 7. ADMIN: List Incomplete Sign-Up Leads (Only users who sent OTP / verified OTP
 *    and did NOT finish Step 3 account creation)
 * GET /admin-api/website-leads/signup-leads
 */
exports.list_signup_leads = async (req, res) => {
  try {
    const SignupLead = require('../models/india_solarshop_db/signup_leads.schema');
    const {
      search,
      state_name,
      signup_status,
      status,
      page = 1,
      limit = 20,
    } = req.query;

    const baseIncomplete = {
      deleted_at: null,
      is_converted: false,
      signup_status: { $in: ['otp_sent', 'otp_verified'] },
    };

    const query = { ...baseIncomplete };

    if (search && search.trim()) {
      const s = search.trim();
      query.$or = [
        { lead_id: { $regex: s, $options: 'i' } },
        { name: { $regex: s, $options: 'i' } },
        { company_name: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { phone: { $regex: s, $options: 'i' } },
        { gstin: { $regex: s, $options: 'i' } },
        { state_name: { $regex: s, $options: 'i' } },
        { district_name: { $regex: s, $options: 'i' } },
      ];
    }

    if (state_name && state_name !== 'all' && state_name.trim()) {
      query.state_name = state_name.trim();
    }

    if (signup_status && ['otp_sent', 'otp_verified'].includes(signup_status.trim())) {
      query.signup_status = signup_status.trim();
    }

    if (status && status !== 'all' && ['new', 'contacted', 'assigned', 'closed'].includes(status.trim())) {
      query.status = status.trim();
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [leads, totalCount, totalIncomplete, otpSentCount, otpVerifiedCount, availableStates] = await Promise.all([
      SignupLead.find(query)
        .sort({ updated_at: -1, created_at: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      SignupLead.countDocuments(query),
      SignupLead.countDocuments(baseIncomplete),
      SignupLead.countDocuments({ ...baseIncomplete, signup_status: 'otp_sent' }),
      SignupLead.countDocuments({ ...baseIncomplete, signup_status: 'otp_verified' }),
      SignupLead.distinct('state_name', { ...baseIncomplete, state_name: { $nin: [null, ''] } }),
    ]);

    return res.json({
      success: true,
      leads,
      pagination: {
        total: totalCount,
        page: pageNum,
        limit: limitNum,
        pages: Math.max(1, Math.ceil(totalCount / limitNum)),
      },
      stats: {
        total_incomplete: totalIncomplete,
        otp_sent_count: otpSentCount,
        otp_verified_count: otpVerifiedCount,
      },
      available_states: availableStates.filter(Boolean).sort(),
    });
  } catch (error) {
    console.error('Error listing incomplete signup leads:', error);
    return res.status(500).json({ success: false, message: 'Failed to load sign-up leads', error: error.message });
  }
};

/**
 * 8. ADMIN: Update Follow-Up Status or Remarks on an Incomplete Sign-Up Lead
 * PATCH /admin-api/website-leads/signup-leads/:id
 */
exports.update_signup_lead = async (req, res) => {
  try {
    const SignupLead = require('../models/india_solarshop_db/signup_leads.schema');
    const { id } = req.params;
    const { status, remarks } = req.body;

    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { lead_id: id };
    const lead = await SignupLead.findOne({ ...query, deleted_at: null });
    if (!lead) {
      return res.status(404).json({ success: false, message: 'Sign-up lead not found.' });
    }

    if (status && ['new', 'contacted', 'assigned', 'closed'].includes(status)) {
      lead.status = status;
    }
    if (remarks !== undefined) {
      lead.remarks = remarks ? String(remarks).trim() : null;
    }

    await lead.save();
    syncVersion.bump(['leads']);

    return res.json({
      success: true,
      message: 'Sign-up lead updated successfully.',
      lead,
    });
  } catch (error) {
    console.error('Error updating signup lead:', error);
    return res.status(500).json({ success: false, message: 'Failed to update sign-up lead', error: error.message });
  }
};

