const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { EpcAccount, EpcSignupRequest, EPCLead } = require("../../../models/india_solarshop_db");
const { EpcCompany } = require("../../../models/india_core_db");
const EpcCompanyGst = require("../../../../solarshop-india/models/india_core_db/epc_company_gst.schema");
const EpcWarehouse = require("../../../../solarshop-india/models/india_solarshop_db/epc_warehouses.schema");
const EpcNotification = require("../../../models/india_solarshop_db/epc_notifications.schema");
const EpcType = require("../../../models/india_solarshop_db/epc_types.schema");
const { GeoLevel0, GeoLevel1 } = require("../../../models/geolocation_db");
const { delete_uploaded_files } = require("../../../utils/upload.files");
const { promoteMatchingSegmentLeads } = require("../../../marketing/services/segmentPromotion.service");
const { send_mail } = require("../../../../solarshop-india/utils/nodemailer");
const { sendTextMessage } = require("../../../marketing/services/whatsapp.service");
const syncVersion = require("../../../../../utils/syncVersion.util");

const isSystemPlaceholderEmail = (val) => {
    if (!val) return true;
    const e = String(val).trim().toLowerCase();
    if (!e || !e.includes('@')) return true;
    return e.endsWith('@lead.solarkits.in') || e.endsWith('@epc.solarkits.in');
};

const getValidEpcEmail = (...candidates) => {
    for (const candidate of candidates) {
        if (!isSystemPlaceholderEmail(candidate)) {
            return String(candidate).trim().toLowerCase();
        }
    }
    return '';
};

const sendEpcApprovalCredentials = async ({ email, whatsapp, name, companyName, password, securityPin, gstin, epcId = null }) => {
    const rawBase = (process.env.SOLARSHOP_INDIA_URL || 'https://store.solarkits.in').replace(/\/+$/, '');
    const loginUrl = /\/login(\?|$)/.test(rawBase) ? rawBase : `${rawBase}/auth/login`;
    const displayName = companyName || name || 'EPC Partner';
    const validEmail = getValidEpcEmail(email);
    const cleanPhone = String(whatsapp || '').replace(/\D/g, '').slice(-10);

    const pinLine = securityPin ? `<p><strong>4-Digit Security PIN:</strong> ${securityPin}</p>` : '';
    const passLine = password ? `<p><strong>Login Password:</strong> ${password}</p>` : '';
    const gstLine = gstin ? `<p><strong>Verified GSTIN:</strong> ${gstin}</p>` : '';

    const result = {
        email: validEmail || null,
        phone: cleanPhone || null,
        email_sent: false,
        email_error: null,
        whatsapp_sent: false,
        whatsapp_provider: null,
        whatsapp_error: null,
        whatsapp_url: null,
    };

    const plainTextLines = [
        `Congratulations ${displayName}! Your SolarKits EPC account has been verified & approved.`,
        ``,
        `Login URL: ${loginUrl}`,
        validEmail ? `Registered Email: ${validEmail}` : null,
        cleanPhone ? `Registered Mobile / WhatsApp: ${cleanPhone}` : null,
        password ? `Login Password: ${password}` : null,
        securityPin ? `4-Digit Security PIN: ${securityPin}` : null,
        gstin ? `Verified GSTIN: ${gstin}` : null,
        ``,
        `Please keep these credentials safe. You can also reset your password anytime from the login page.`,
    ].filter((l) => l !== null).join('\n');

    const jobs = [];
    if (validEmail) {
        const subject = `SolarKits EPC Account Approved - Your Login Credentials`;
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
            <h2 style="color: #1e3a8a; margin-bottom: 8px;">Welcome to SolarKits, ${displayName}!</h2>
            <p style="color: #475569; font-size: 14px;">Your EPC account has been verified and approved by our Admin team. You can now log in using your credentials below:</p>
            <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0; font-size: 14px; color: #0f172a;">
              <p><strong>Login URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
              <p><strong>Registered Email:</strong> ${validEmail}</p>
              ${whatsapp ? `<p><strong>Registered Mobile / WhatsApp:</strong> ${whatsapp}</p>` : ''}
              ${passLine}
              ${pinLine}
              ${gstLine}
            </div>
            <p style="color: #64748b; font-size: 12px;">Please keep these credentials safe. You can also reset your password anytime from the login page.</p>
          </div>
        `;
        jobs.push(
            send_mail(validEmail, subject, html, plainTextLines)
                .then(() => {
                    result.email_sent = true;
                })
                .catch((e) => {
                    result.email_error = e.message || 'Email send failed';
                    console.warn('[EPC Approval Email] Failed:', result.email_error);
                })
        );
    } else {
        result.email_error = 'No valid email address on account';
    }

    if (cleanPhone.length === 10) {
        const waLines = [
            `Congratulations ${displayName}! Your SolarKits EPC account has been verified & approved.`,
            ``,
            `Login URL: ${loginUrl}`,
            validEmail ? `Email: ${validEmail}` : null,
            `Mobile: ${cleanPhone}`,
            password ? `Password: ${password}` : null,
            securityPin ? `Security PIN: ${securityPin}` : null,
            gstin ? `Verified GSTIN: ${gstin}` : null,
            ``,
            `Please keep these login details safe.`
        ].filter((l) => l !== null).join('\n');

        result.whatsapp_url = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(waLines)}`;

        // Send via real Meta WhatsApp Cloud API (instead of Twilio Sandbox)
        jobs.push(
            sendTextMessage({
                to: cleanPhone,
                text: waLines,
                sourceType: 'manual',
                epcId: epcId || null,
                recipientName: displayName,
                bypassGuardrails: true,
            })
                .then((waRes) => {
                    result.whatsapp_provider = waRes?.provider || 'meta_cloud_api';
                    if (waRes?.success) {
                        result.whatsapp_sent = true;
                    } else {
                        const code = waRes?.errorCode || '';
                        result.whatsapp_error =
                            code === 'META_131047'
                                ? 'Outside 24h Meta window — click "Send via WhatsApp" button or approve a UTILITY credentials template.'
                                : (waRes?.error || 'WhatsApp send failed');
                        console.warn('[EPC Approval WhatsApp] Failed:', code, result.whatsapp_error);
                    }
                })
                .catch((e) => {
                    result.whatsapp_error = e.message || 'WhatsApp send failed';
                    console.warn('[EPC Approval WhatsApp] Failed:', result.whatsapp_error);
                })
        );
    } else {
        result.whatsapp_error = 'No valid 10-digit WhatsApp number on account';
    }

    if (jobs.length > 0) {
        await Promise.allSettled(jobs);
    }
    return result;
};

const get_epc_requests = async (req, res) => {
    try {
        let { page = 1, limit = 10, search = "", state = "", status = "pending", epc_type = "" } = req.query;
        page = Math.max(1, parseInt(page) || 1);
        limit = Math.min(100, Math.max(1, parseInt(limit) || 10));
        const skip = (page - 1) * limit;

        let baseFilter = { deleted_at: null };
        if (status && status !== "all") baseFilter.status = status;
        if (search && search.trim()) {
            const s = search.trim();
            baseFilter.$or = [
                { company_name: { $regex: s, $options: 'i' } },
                { email: { $regex: s, $options: 'i' } },
                { whatsapp: { $regex: s, $options: 'i' } }
            ];
        }
        if (state && state !== "all") baseFilter.state_id = state;

        let filter = { ...baseFilter };
        if (epc_type && epc_type !== "all") filter.epc_type = new RegExp('^' + epc_type.trim() + '$', 'i');

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - today.getDay());

        // 🚀 Parallel optimized query execution with MongoDB index utilization
        const [total, requests, epcTypeAgg, pendingCount, todayCount, weekCount] = await Promise.all([
            EpcSignupRequest.countDocuments(filter),
            EpcSignupRequest.find(filter)
                .populate({
                    path: 'account_id',
                    select: 'name email whatsapp registered_whatsapp is_registered_same_as_whatsapp security_pin gstin gst_verification_status is_gstin_active onboarding_source epc_type epc_type_id'
                })
                .sort({ created_at: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            EpcSignupRequest.aggregate([
                { $match: baseFilter },
                { $group: { _id: { $ifNull: ["$epc_type", "New EPC"] }, count: { $sum: 1 } } }
            ]),
            EpcSignupRequest.countDocuments({ deleted_at: null, status: 'pending' }),
            EpcSignupRequest.countDocuments({ deleted_at: null, created_at: { $gte: today } }),
            EpcSignupRequest.countDocuments({ deleted_at: null, created_at: { $gte: weekStart } })
        ]);

        // 🚀 Targeted Geographic batch lookup: fetch ONLY referenced states and districts on the page
        const stateIds = [...new Set(requests.map(r => r.state_id?.toString()).filter(Boolean))];
        const districtIds = [...new Set(requests.map(r => r.district_id?.toString()).filter(Boolean))];
        const { GeoLevel2 } = require("../../../models/geolocation_db");

        const [states, districts] = await Promise.all([
            stateIds.length > 0 ? GeoLevel1.find({ _id: { $in: stateIds } }).select('_id name').lean() : [],
            districtIds.length > 0 ? GeoLevel2.find({ _id: { $in: districtIds } }).select('_id name').lean() : []
        ]);

        const stateMap = new Map(states.map(s => [s._id.toString(), s.name]));
        const districtMap = new Map(districts.map(d => [d._id.toString(), d.name]));

        const data = requests.map(r => ({
            ...r,
            id: r._id,
            account_name: r.account_id?.name,
            registered_whatsapp: r.account_id?.registered_whatsapp,
            is_registered_same_as_whatsapp: r.account_id?.is_registered_same_as_whatsapp,
            security_pin: r.account_id?.security_pin || null,
            state_name: r.state_name || (r.state_id ? stateMap.get(r.state_id.toString()) : null),
            district_name: r.district_name || (r.district_id ? districtMap.get(r.district_id.toString()) : null),
            gst_number: r.gstin || r.account_id?.gstin,
            gst_verification_status: r.account_id?.gst_verification_status || null,
            is_gstin_active: r.account_id?.is_gstin_active ?? false,
            onboarding_source: r.onboarding_source || r.account_id?.onboarding_source || 'direct',
            bde_name: r.bde_name || null,
            onboarded_by_bde_id: r.onboarded_by_bde_id || null,
            assigned_reseller_id: r.assigned_reseller_id || null,
            assigned_reseller_name: r.assigned_reseller_name || null,
            is_direct_store_epc: r.is_direct_store_epc || false,
            auto_assigned: r.auto_assigned || false,
            epc_type: r.epc_type || r.account_id?.epc_type || 'New EPC',
            epc_type_id: r.epc_type_id || r.account_id?.epc_type_id || null
        }));

        const byEpcType = {};
        epcTypeAgg.forEach(item => { if (item._id) byEpcType[item._id] = item.count; });

        const summary = {
            total_requests: total,
            pending_requests: pendingCount,
            by_epc_type: byEpcType,
            today_requests: todayCount,
            this_week_requests: weekCount,
            this_week_reqests: weekCount // Fallback for frontend typo
        };

        return res.json({
            status: "success",
            message: "EPC requests fetched successfully",
            data,
            summary,
            pagination: { total, page, limit, total_pages: Math.max(1, Math.ceil(total / limit)) }
        });
    } catch (error) {
        console.error("get_epc_requests error:", error.message);
        return res.status(500).json({ status: "error", message: "Failed to fetch requests" });
    }
};

const update_epc_request_status = async (req, res) => {
    try {
        const { request_id, action, status, admin_set_password, gst_verified } = req.body;
        const resolvedAction = action || (status === 'approved' ? 'approve' : (status === 'rejected' ? 'reject' : status));
        if (!request_id || !resolvedAction) {
            if (req.files) delete_uploaded_files(req.files);
            return res.status(400).json({ status: "error", message: "request_id and action are required" });
        }

        const request = await EpcSignupRequest.findOne({ _id: request_id });
        if (!request) {
            if (req.files) delete_uploaded_files(req.files);
            return res.status(404).json({ status: "error", message: "Request not found" });
        }

        const referenceImage = req.files?.[0]?.path;
        // Require reference image only for self-service signups if desired, but make it optional for BDE verified onboarding
        if (resolvedAction === "approve" && !referenceImage && request.onboarding_source !== 'bde' && !request.reference_image) {
            return res.status(400).json({ status: "error", message: "Reference image is required for approval" });
        }

        if (resolvedAction === "approve") {
            const cleanGstin = request.gstin ? String(request.gstin).trim().toUpperCase() : null;

            // ⚡ Find or Create the EPC Company in core DB (dedup by email, phone variants, and GSTIN)
            const { findExistingEpcCompany } = require("../../../../solarshop-india/utils/epcDedup.util");
            let epcCompany = await findExistingEpcCompany(EpcCompany, {
                email: request.email,
                phone: request.whatsapp || request.mobile,
                gstin: cleanGstin,
            });

            // Check for existing GST record before upserting to prevent E11000 duplicate key 500 errors
            let existingGstDoc = null;
            if (cleanGstin) {
                existingGstDoc = await EpcCompanyGst.findOne({ gst_number: cleanGstin }).lean();
                if (existingGstDoc && !existingGstDoc.deleted_at && existingGstDoc.company_id) {
                    const isSameCompany = epcCompany && String(existingGstDoc.company_id) === String(epcCompany._id);
                    if (!isSameCompany) {
                        const ownerCompany = await EpcCompany.findOne({
                            _id: existingGstDoc.company_id,
                            deleted_at: null
                        }).lean();
                        if (ownerCompany) {
                            if (req.files) delete_uploaded_files(req.files);
                            return res.status(409).json({
                                status: "error",
                                message: `GSTIN ${cleanGstin} is already registered with another company (${ownerCompany.name || 'Existing EPC'}).`
                            });
                        }
                    }
                }
            }

            if (!epcCompany) {
                epcCompany = await EpcCompany.create({
                    name: request.company_name,
                    email: request.email,
                    source: "verified",
                    working_states: request.state_id ? [request.state_id] : []
                });
            }

            // ⚡ Build Account Update Object
            const accountUpdate = {
                status: 'approved',
                company_id: epcCompany._id
            };
            const cleanAdminPassword = admin_set_password ? String(admin_set_password).trim() : '';
            if (cleanAdminPassword.length >= 4) {
                accountUpdate.password_hash = await bcrypt.hash(cleanAdminPassword, 10);
            }
            const allowGstVerify = cleanGstin && String(gst_verified) !== 'false';
            if (allowGstVerify) {
                accountUpdate.gst_verification_status = 'verified_admin';
                accountUpdate.gst_verification_context = null;
                accountUpdate.is_gstin_active = true;
                accountUpdate.gstin_verified_at = new Date();
                accountUpdate.gst_state_code = cleanGstin.length >= 2 ? cleanGstin.substring(0, 2) : null;

                // Pull real GST registration date from request body or latest valid GstVerificationLog
                let regDt = req.body?.gstin_registered_at || req.body?.gst_registration_date || null;
                if (!regDt) {
                    try {
                        const { GstVerificationLog } = require("../../../models/india_solarshop_db");
                        const latestLog = await GstVerificationLog.findOne({ gstin: cleanGstin, is_valid: true })
                            .sort({ verified_at: -1 })
                            .select('registration_date response_snapshot')
                            .lean();
                        regDt = latestLog?.registration_date
                            || latestLog?.response_snapshot?.data?.date_of_registration
                            || latestLog?.response_snapshot?.data?.rgdt
                            || null;
                    } catch (_) {}
                }
                if (regDt) {
                    accountUpdate.gstin_registered_at = new Date(regDt);
                }

                // Compute verified_epc_subtype dynamically from active rule thresholds (strict: missing date -> 'pending_gst_date')
                let experiencedMinDays = 365;
                try {
                    const clsService = require("../../../services/epc.classification.service");
                    const ruleCfg = await clsService.getActiveRuleConfig();
                    if (ruleCfg?.experiencedMinDays) experiencedMinDays = ruleCfg.experiencedMinDays;
                } catch (_) {}
                accountUpdate.verified_epc_subtype = regDt
                    ? ((Date.now() - new Date(regDt).getTime()) >= experiencedMinDays * 86400 * 1000 ? 'experienced' : 'new')
                    : 'pending_gst_date';

                if (request.state_id) {
                    const gstFilter = existingGstDoc
                        ? { _id: existingGstDoc._id }
                        : { company_id: epcCompany._id, state_id: request.state_id };
                    await EpcCompanyGst.findOneAndUpdate(
                        gstFilter,
                        {
                            company_id: epcCompany._id,
                            state_id: request.state_id,
                            gst_number: cleanGstin,
                            verification_status: 'verified_admin',
                            verified_at: new Date(),
                            deleted_at: null
                        },
                        { upsert: true, new: true }
                    );
                    await EpcCompanyGst.updateMany(
                        {
                            company_id: epcCompany._id,
                            deleted_at: null,
                            verification_status: 'pending_admin',
                            $or: [
                                { state_id: request.state_id },
                                { gst_number: cleanGstin }
                            ]
                        },
                        {
                            $set: {
                                verification_status: 'verified_admin',
                                verified_at: new Date(),
                                gst_number: cleanGstin,
                                state_id: request.state_id
                            }
                        }
                    );
                }

                // Preserve any manual onboarding tag (e.g. Government Contractor / Electrical Contractor)
                const existingAccForTags = await EpcAccount.findById(request.account_id).select('epc_type epc_type_id epc_tags epc_tag_ids').lean();
                const legacyTag = existingAccForTags?.epc_type ? String(existingAccForTags.epc_type).trim() : '';
                const isGenericLegacy = !legacyTag || ['registered epc', 'verified epc', 'buyer epc', 'new epc', 'experienced epc'].includes(legacyTag.toLowerCase());
                if (!isGenericLegacy) {
                    accountUpdate.epc_tags = Array.from(new Set([...(existingAccForTags?.epc_tags || []), legacyTag]));
                    if (existingAccForTags?.epc_type_id) {
                        accountUpdate.epc_tag_ids = Array.from(new Set([...(existingAccForTags?.epc_tag_ids || []).map(String), String(existingAccForTags.epc_type_id)]));
                    }
                } else {
                    const verifiedTypeDoc = await EpcType.findOne({ $or: [{ system_key: 'verified_epc' }, { code: 'verified_epc' }], deleted_at: null }).lean();
                    if (verifiedTypeDoc) {
                        accountUpdate.epc_type = verifiedTypeDoc.name;
                        accountUpdate.epc_type_id = verifiedTypeDoc._id;
                    } else {
                        accountUpdate.epc_type = 'Verified EPC';
                    }
                }

                const verifiedTypeDocForComp = await EpcType.findOne({ $or: [{ system_key: 'verified_epc' }, { code: 'verified_epc' }], deleted_at: null }).lean();
                await EpcCompany.updateOne(
                    { _id: epcCompany._id },
                    {
                        $set: {
                            epc_type: verifiedTypeDocForComp?.name || 'Verified EPC',
                            epc_type_code: 'verified_epc',
                            ...(verifiedTypeDocForComp?._id ? { epc_type_id: verifiedTypeDocForComp._id } : {}),
                            source: 'verified'
                        }
                    }
                );
            }

            // If an operational franchisee was assigned (via BDE district auto-match or selection)
            if (request.assigned_reseller_id) {
                accountUpdate.primary_reseller_id = request.assigned_reseller_id;
                accountUpdate.onboarded_by_reseller_id = request.assigned_reseller_id;
                accountUpdate.reseller_assigned_date = new Date();

                // Activate or create EpcResellerRelationship
                const { EpcResellerRelationship } = require("../../../models/india_solarshop_db");
                await EpcResellerRelationship.findOneAndUpdate(
                    { epc_id: request.account_id, reseller_id: request.assigned_reseller_id },
                    {
                        epc_id: request.account_id,
                        reseller_id: request.assigned_reseller_id,
                        effective_from: new Date(),
                        status: 'active',
                        assigned_by_bde_id: request.onboarded_by_bde_id || null,
                        assigned_by_bde_name: request.bde_name || null,
                        transfer_reason: `Admin Approved BDE Assignment to District Franchisee`
                    },
                    { upsert: true }
                );
            } else {
                // Direct Solar Store EPC (No franchise available in district)
                accountUpdate.primary_reseller_id = null;
            }

            // ⚡ Update EPC Account status to approved
            await EpcAccount.updateOne({ _id: request.account_id }, { $set: accountUpdate });
            try {
                const clsService = require("../../../services/epc.classification.service");
                clsService.classifyAndSyncAccount(request.account_id).catch(() => {});
            } catch (_) {}

            const reviewerId = (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id))
                ? req.user.id
                : null;

            // ⚡ Mark request as approved
            await EpcSignupRequest.updateOne({ _id: request_id }, {
                $set: {
                    status: 'approved',
                    reference_image: referenceImage || request.reference_image || null,
                    reviewed_by: reviewerId,
                    reviewed_at: new Date()
                }
            });

            // ⚡ Sync linked EPCLead if exists
            const approvalLeadStatus = accountUpdate.primary_reseller_id ? 'Assigned to Franchisee' : 'Onboarded';
            await EPCLead.updateOne(
                {
                    deleted_at: null,
                    $or: [
                        { onboarded_epc_account_id: request.account_id },
                        ...(request.gstin ? [{ gst_number: request.gstin }] : []),
                    ],
                },
                {
                    $set: {
                        lead_status: approvalLeadStatus,
                        assigned_franchisee_id: accountUpdate.primary_reseller_id || undefined,
                    },
                    $push: {
                        history: {
                            activity_type: 'status_change',
                            notes: `EPC Account approved by Admin`,
                            actor_id: reviewerId,
                            actor_name: req.user?.full_name || 'Admin',
                            new_status: approvalLeadStatus,
                        },
                    },
                }
            );

            try {
                const approvedAccount = await EpcAccount.findById(request.account_id);
                const verifiedGstin = request.gstin || approvedAccount?.gstin || '';
                if (allowGstVerify || approvedAccount?.is_gstin_active) {
                    await promoteMatchingSegmentLeads({
                        email: approvedAccount?.email || request.email,
                        phone: approvedAccount?.whatsapp || request.whatsapp,
                        gstin: verifiedGstin,
                        epcAccount: approvedAccount,
                        legalName: request.company_name,
                        tradeName: request.company_name,
                        stateId: request.state_id,
                        districtId: request.district_id,
                        verificationStatus: 'verified_admin'
                    });
                }
            } catch (promoErr) {
                console.warn('[update_epc_request_status] Segment promotion notice:', promoErr.message);
            }

            try {
                const { syncLiveConversions } = require('../../../lead-marketing/services/leadAttribution.service');
                syncLiveConversions({ force: true }).catch(() => {});
            } catch (_) {}

            // Send login credentials via Email (SMTP) & WhatsApp (Meta Cloud API) and report real delivery outcome
            let credentialDelivery = null;
            const approvedAcc = await EpcAccount.findById(request.account_id)
                .select('name company_name gstin_trade_name gstin_legal_name email whatsapp security_pin gstin is_gstin_active gst_verification_status')
                .lean();
            if (approvedAcc) {
                const resolvedEmail = getValidEpcEmail(approvedAcc.email, request.email, epcCompany?.email);
                const resolvedCompanyName =
                    request.company_name ||
                    approvedAcc.company_name ||
                    approvedAcc.gstin_trade_name ||
                    approvedAcc.gstin_legal_name ||
                    epcCompany?.name ||
                    approvedAcc.name;
                credentialDelivery = await sendEpcApprovalCredentials({
                    email: resolvedEmail,
                    whatsapp: approvedAcc.whatsapp || request.whatsapp,
                    name: approvedAcc.name,
                    companyName: resolvedCompanyName,
                    password: cleanAdminPassword || null,
                    securityPin: approvedAcc.security_pin || null,
                    gstin: approvedAcc.is_gstin_active ? approvedAcc.gstin : null,
                    epcId: approvedAcc._id,
                });
            }

            syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
            const deliveryParts = [];
            if (credentialDelivery) {
                deliveryParts.push(credentialDelivery.email_sent ? 'Email sent' : `Email failed`);
                deliveryParts.push(credentialDelivery.whatsapp_sent ? 'WhatsApp sent' : `WhatsApp pending`);
            }
            return res.json({
                status: "success",
                message: deliveryParts.length
                    ? `Request approved! ${deliveryParts.join(' • ')}`
                    : `Request approved successfully`,
                delivery: credentialDelivery,
            });
        } else if (resolvedAction === "reject") {
            if (req.files) delete_uploaded_files(req.files);
            await EpcAccount.updateOne({ _id: request.account_id }, { $set: { status: 'rejected' } });
            await EpcSignupRequest.updateOne({ _id: request_id }, { $set: { status: 'rejected' } });

            // ⚡ Sync linked EPCLead to Closed if exists
            await EPCLead.updateOne(
                {
                    deleted_at: null,
                    $or: [
                        { onboarded_epc_account_id: request.account_id },
                        ...(request.gstin ? [{ gst_number: request.gstin }] : []),
                    ],
                },
                {
                    $set: { lead_status: 'Closed' },
                    $push: {
                        history: {
                            activity_type: 'status_change',
                            notes: `EPC Registration rejected by Admin`,
                            actor_id: req.user?.id || null,
                            actor_name: req.user?.full_name || 'Admin',
                            new_status: 'Closed',
                        },
                    },
                }
            );
        } else {
            if (req.files) delete_uploaded_files(req.files);
            return res.status(400).json({ status: "error", message: "Invalid action" });
        }

        syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
        return res.json({ status: "success", message: `Request ${resolvedAction}d successfully` });
    } catch (error) {
        if (req.files) delete_uploaded_files(req.files);
        console.error("❌ update_epc_request_status Error:", error);
        return res.status(500).json({
            status: "error",
            message: "Failed to update request",
            error: error.message
        });
    }
};

/**
 * Helper to cleanly promote an EPC Account + Company from Registered EPC -> Verified EPC
 * without breaking any existing fields.
 */
async function promoteToVerifiedEpc({ account, companyId, stateId, gstNumber, legalName, tradeName, reviewerId, gstRegisteredAt }) {
    const verifiedTypeDoc = await EpcType.findOne({
        $or: [{ code: 'verified_epc' }, { name: /^Verified EPC$/i }],
        deleted_at: null
    }).lean();

    const verifiedLabel = verifiedTypeDoc?.name || 'Verified EPC';
    const verifiedTypeId = verifiedTypeDoc?._id || null;

    if (account) {
        account.gst_verification_status = 'verified_admin';
        account.gst_verification_context = null;
        account.is_gstin_active = true;
        account.status = 'approved';
        if (!account.gstin && gstNumber) account.gstin = gstNumber;
        if (!account.gstin_verified_at) account.gstin_verified_at = new Date();
        let regDt = gstRegisteredAt || account.gstin_registered_at || account.gst_registration_date || null;
        if (!regDt && (gstNumber || account.gstin)) {
            try {
                const { GstVerificationLog } = require("../../../models/india_solarshop_db");
                const latestLog = await GstVerificationLog.findOne({ gstin: String(gstNumber || account.gstin).toUpperCase(), is_valid: true })
                    .sort({ verified_at: -1 })
                    .select('registration_date response_snapshot')
                    .lean();
                regDt = latestLog?.registration_date
                    || latestLog?.response_snapshot?.data?.date_of_registration
                    || latestLog?.response_snapshot?.data?.rgdt
                    || null;
            } catch (_) {}
        }
        if (regDt && !account.gstin_registered_at) account.gstin_registered_at = new Date(regDt);
        if ((gstNumber || account.gstin) && !account.gst_state_code) {
            account.gst_state_code = String(gstNumber || account.gstin).trim().substring(0, 2);
        }
        let experiencedMinDays = 365;
        try {
            const clsService = require("../../../services/epc.classification.service");
            const ruleCfg = await clsService.getActiveRuleConfig();
            if (ruleCfg?.experiencedMinDays) experiencedMinDays = ruleCfg.experiencedMinDays;
        } catch (_) {}
        account.verified_epc_subtype = regDt
            ? ((Date.now() - new Date(regDt).getTime()) >= experiencedMinDays * 86400 * 1000 ? 'experienced' : 'new')
            : 'pending_gst_date';
        if (legalName && !account.gstin_legal_name) account.gstin_legal_name = legalName;
        if (tradeName && !account.gstin_trade_name) account.gstin_trade_name = tradeName;
        if (stateId && !account.states.some(s => String(s) === String(stateId))) {
            account.states.push(stateId);
        }
        // Preserve manual onboarding tag (e.g. Government Contractor) in epc_tags instead of overwriting it!
        const currentTypeStr = String(account.epc_type || '').trim();
        const currentTypeLower = currentTypeStr.toLowerCase();
        const isGenericCurrent = !currentTypeStr || ['registered epc', 'verified epc', 'new epc', 'experienced epc'].includes(currentTypeLower);
        if (!isGenericCurrent && !currentTypeLower.includes('buyer')) {
            const existingTags = Array.isArray(account.epc_tags) ? account.epc_tags : [];
            if (!existingTags.some(t => String(t).toLowerCase() === currentTypeLower)) {
                account.epc_tags = [...existingTags, currentTypeStr];
            }
            if (account.epc_type_id) {
                const existingIds = Array.isArray(account.epc_tag_ids) ? account.epc_tag_ids.map(String) : [];
                if (!existingIds.includes(String(account.epc_type_id))) {
                    account.epc_tag_ids = [...(account.epc_tag_ids || []), account.epc_type_id];
                }
            }
        } else if (!currentTypeLower.includes('buyer')) {
            account.epc_type = verifiedLabel;
            if (verifiedTypeId) account.epc_type_id = verifiedTypeId;
        }
        if (companyId && !account.company_id) {
            account.company_id = companyId;
        }
        await account.save();
        try {
            const clsService = require("../../../services/epc.classification.service");
            clsService.classifyAndSyncAccount(account._id).catch(() => {});
        } catch (_) {}
    }

    if (companyId) {
        const company = await EpcCompany.findById(companyId);
        if (company) {
            if (stateId && !company.working_states.some(s => String(s) === String(stateId))) {
                company.working_states.push(stateId);
            }
            const compTypeLower = String(company.epc_type_code || company.epc_type || '').toLowerCase();
            if (!compTypeLower.includes('buyer')) {
                company.epc_type = verifiedLabel;
                company.epc_type_code = 'verified_epc';
                if (verifiedTypeId) company.epc_type_id = verifiedTypeId;
            }
            if (legalName && !company.legal_name) company.legal_name = legalName;
            if (tradeName && !company.brand_name) company.brand_name = tradeName;
            await company.save();
        }
    }

    if (account) {
        try {
            await promoteMatchingSegmentLeads({
                email: account.email,
                phone: account.whatsapp,
                gstin: gstNumber || account.gstin || '',
                epcAccount: account,
                legalName: legalName || account.gstin_legal_name || account.name,
                tradeName: tradeName || account.gstin_trade_name || account.name,
                stateId: stateId || account.states?.[0] || null,
                verificationStatus: 'verified_admin'
            });
        } catch (promoErr) {
            console.warn('[promoteToVerifiedEpc] Segment promotion notice:', promoErr.message);
        }
        try {
            const { syncLiveConversions } = require('../../../lead-marketing/services/leadAttribution.service');
            syncLiveConversions({ force: true }).catch(() => {});
        } catch (_) {}
    }
}

/**
 * GET /india/v1/admin/solarshop/epcs/gst-verifications
 * Returns all pending GST verification requests (Checkout urgent, Signup, Multi-State Profile)
 */
const get_pending_gst_verifications = async (req, res) => {
    try {
        const { context = 'all' } = req.query;

        const [pendingAccounts, pendingCompanyGsts, pendingWarehouses] = await Promise.all([
            EpcAccount.find({
                deleted_at: null,
                gst_verification_status: 'pending_admin',
                gstin: { $nin: [null, ''] }
            })
                .select('name email whatsapp gstin gstin_legal_name gstin_trade_name gst_verification_context states state_name district_name company_id epc_type onboarding_source created_at updated_at')
                .sort({ updated_at: -1 })
                .lean(),
            EpcCompanyGst.find({
                deleted_at: null,
                verification_status: 'pending_admin'
            })
                .sort({ created_at: -1 })
                .lean(),
            EpcWarehouse.find({
                deleted_at: null,
                gst_verification_status: 'pending',
                gstin: { $nin: [null, ''] }
            })
                .sort({ created_at: -1 })
                .lean()
        ]);

        const stateIds = new Set();
        const companyIds = new Set();
        const accountIds = new Set();

        for (const a of pendingAccounts) {
            if (a.states?.[0]) stateIds.add(String(a.states[0]));
            if (a.company_id) companyIds.add(String(a.company_id));
        }
        for (const g of pendingCompanyGsts) {
            if (g.state_id) stateIds.add(String(g.state_id));
            if (g.company_id) companyIds.add(String(g.company_id));
            if (g.requested_by_account_id) accountIds.add(String(g.requested_by_account_id));
        }
        for (const w of pendingWarehouses) {
            if (w.state_id) stateIds.add(String(w.state_id));
            if (w.company_id) companyIds.add(String(w.company_id));
            if (w.account_id) accountIds.add(String(w.account_id));
        }

        const [states, companies, reqAccounts] = await Promise.all([
            stateIds.size > 0 ? GeoLevel1.find({ _id: { $in: [...stateIds] } }).select('name').lean() : [],
            companyIds.size > 0 ? EpcCompany.find({ _id: { $in: [...companyIds] } }).select('name email legal_name brand_name epc_type').lean() : [],
            accountIds.size > 0 ? EpcAccount.find({ _id: { $in: [...accountIds] } }).select('name email whatsapp epc_type state_name states').lean() : []
        ]);

        const stateMap = new Map(states.map(s => [String(s._id), s.name]));
        const companyMap = new Map(companies.map(c => [String(c._id), c]));
        const reqAcctMap = new Map(reqAccounts.map(a => [String(a._id), a]));

        const items = [];
        const seenCompanyGstKeys = new Set();
        const seenAccountGstKeys = new Set();
        const seenGstNumbers = new Set();

        for (const g of pendingCompanyGsts) {
            const comp = companyMap.get(String(g.company_id));
            const acct = reqAcctMap.get(String(g.requested_by_account_id));
            const cleanGst = String(g.gst_number || '').trim().toUpperCase();
            if (!cleanGst) continue;
            const companyGstKey = `${String(g.company_id || '')}_${cleanGst}`;
            if (seenCompanyGstKeys.has(companyGstKey)) continue;
            seenCompanyGstKeys.add(companyGstKey);
            if (g.requested_by_account_id) {
                seenAccountGstKeys.add(`${String(g.requested_by_account_id)}_${cleanGst}`);
            }
            seenGstNumbers.add(cleanGst);

            const ctx = g.verification_context || 'multi_state_profile';

            items.push({
                target_type: 'company_gst',
                target_id: String(g._id),
                account_id: acct ? String(acct._id) : (g.requested_by_account_id ? String(g.requested_by_account_id) : null),
                company_id: String(g.company_id),
                epc_name: acct?.name || comp?.name || g.trade_name || g.legal_name || 'EPC Partner',
                company_name: comp?.name || g.legal_name || acct?.name || '',
                email: acct?.email || comp?.email || '',
                whatsapp: acct?.whatsapp || '',
                epc_type: acct?.epc_type || comp?.epc_type || 'Registered EPC',
                state_id: String(g.state_id),
                state_name: stateMap.get(String(g.state_id)) || 'Unknown State',
                gst_number: cleanGst,
                legal_name: g.legal_name || comp?.legal_name || null,
                trade_name: g.trade_name || comp?.brand_name || null,
                context: ctx,
                is_checkout_urgent: ctx === 'checkout',
                created_at: g.created_at
            });
        }

        for (const a of pendingAccounts) {
            const firstStateId = a.states?.[0] ? String(a.states[0]) : '';
            const cleanGst = String(a.gstin || '').trim().toUpperCase();
            if (!cleanGst) continue;
            const companyGstKey = a.company_id ? `${String(a.company_id)}_${cleanGst}` : '';
            const accountGstKey = `${String(a._id)}_${cleanGst}`;
            // Deduplicate even if account.states[0] differs from EpcCompanyGst.state_id (e.g. legacy multi-state dual-writes)
            if (
                (companyGstKey && seenCompanyGstKeys.has(companyGstKey)) ||
                seenAccountGstKeys.has(accountGstKey) ||
                seenGstNumbers.has(cleanGst)
            ) {
                continue;
            }
            seenAccountGstKeys.add(accountGstKey);
            if (companyGstKey) seenCompanyGstKeys.add(companyGstKey);
            seenGstNumbers.add(cleanGst);

            const ctx = a.gst_verification_context || 'signup';
            items.push({
                target_type: 'account',
                target_id: String(a._id),
                account_id: String(a._id),
                company_id: a.company_id ? String(a.company_id) : null,
                epc_name: a.name,
                company_name: a.gstin_trade_name || a.gstin_legal_name || a.name,
                email: a.email,
                whatsapp: a.whatsapp,
                epc_type: a.epc_type || 'Registered EPC',
                state_id: firstStateId || null,
                state_name: a.state_name || (firstStateId ? stateMap.get(firstStateId) : null) || 'India',
                gst_number: cleanGst,
                legal_name: a.gstin_legal_name || null,
                trade_name: a.gstin_trade_name || null,
                context: ctx,
                is_checkout_urgent: ctx === 'checkout',
                created_at: a.updated_at || a.created_at
            });
        }

        for (const w of pendingWarehouses) {
            const comp = w.company_id ? companyMap.get(String(w.company_id)) : null;
            const acct = w.account_id ? reqAcctMap.get(String(w.account_id)) : null;
            const whStateName = w.state_name || stateMap.get(String(w.state_id)) || 'Unknown State';
            const primaryStateName =
                acct?.state_name ||
                (acct?.states?.[0] ? stateMap.get(String(acct.states[0])) : null) ||
                null;
            const isMultiState = Boolean(
                primaryStateName &&
                whStateName &&
                primaryStateName.trim().toLowerCase() !== whStateName.trim().toLowerCase()
            );

            items.push({
                target_type: 'warehouse_gst',
                target_id: String(w._id),
                account_id: acct ? String(acct._id) : (w.account_id ? String(w.account_id) : null),
                company_id: w.company_id ? String(w.company_id) : null,
                epc_name: acct?.name || comp?.name || w.contact_person || 'EPC Partner',
                company_name: comp?.name || comp?.legal_name || acct?.name || '',
                email: acct?.email || w.email || comp?.email || '',
                whatsapp: acct?.whatsapp || w.mobile || '',
                epc_type: acct?.epc_type || comp?.epc_type || 'Registered EPC',
                state_id: w.state_id ? String(w.state_id) : null,
                state_name: whStateName,
                district_name: w.district_name || '',
                city: w.city || '',
                warehouse_name: w.warehouse_name || 'Warehouse',
                primary_state_name: primaryStateName,
                is_multi_state_epc: isMultiState,
                gst_number: w.gstin,
                legal_name: comp?.legal_name || null,
                trade_name: comp?.brand_name || null,
                context: 'multi_state_warehouse',
                is_checkout_urgent: false,
                created_at: w.created_at || w.updated_at
            });
        }

        // Sort checkout-urgent items first, then newest
        items.sort((a, b) => {
            if (a.is_checkout_urgent !== b.is_checkout_urgent) return a.is_checkout_urgent ? -1 : 1;
            return new Date(b.created_at) - new Date(a.created_at);
        });

        const filtered = context !== 'all' ? items.filter(i => i.context === context) : items;
        const checkoutUrgentCount = items.filter(i => i.is_checkout_urgent).length;

        return res.json({
            status: 'success',
            data: filtered,
            summary: {
                total_pending: items.length,
                checkout_urgent_count: checkoutUrgentCount,
                signup_count: items.filter(i => i.context === 'signup').length,
                multi_state_count: items.filter(i => i.context === 'multi_state_profile').length,
                multi_state_warehouse_count: items.filter(i => i.context === 'multi_state_warehouse').length
            }
        });
    } catch (error) {
        console.error('❌ get_pending_gst_verifications error:', error);
        return res.status(500).json({ status: 'error', message: 'Failed to fetch pending GST verifications' });
    }
};

/**
 * POST /india/v1/admin/solarshop/epcs/gst-verifications/action
 * Approve or reject a pending GSTIN submission from Signup, Checkout, or Multi-State Profile
 */
const verify_or_reject_gst = async (req, res) => {
    try {
        const { target_type, target_id, action, admin_set_password } = req.body;
        const cleanAdminPassword = admin_set_password ? String(admin_set_password).trim() : '';
        if (!target_type || !target_id || !['approve', 'reject'].includes(action)) {
            return res.status(400).json({ status: 'error', message: 'target_type, target_id, and valid action (approve|reject) are required' });
        }

        const reviewerId = (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) ? req.user.id : null;

        if (target_type === 'warehouse_gst') {
            const wh = await EpcWarehouse.findOne({ _id: target_id, deleted_at: null });
            if (!wh) {
                return res.status(404).json({ status: 'error', message: 'Warehouse GST verification record not found' });
            }

            if (action === 'approve') {
                wh.gst_verification_status = 'verified';
                wh.status = 'active';
                wh.gst_registered_state = wh.state_name || wh.gst_registered_state;
                wh.gst_verification_history.push({
                    status: 'verified',
                    gstin_snapshot: wh.gstin,
                    registered_state: wh.state_name,
                    remarks: req.body?.remarks || 'Approved by Admin via GST Verification queue.',
                    verified_by: req.user?.name || req.user?.email || 'Admin',
                    verified_at: new Date()
                });
                await wh.save();

                // Sync verified warehouse GSTIN & state into EpcCompanyGst + EpcCompany + EpcAccount so Multi-State Onboarding card shows automatically
                const resolvedCompanyId = wh.company_id || (wh.account_id ? (await EpcAccount.findById(wh.account_id).select('company_id').lean())?.company_id : null);
                if (resolvedCompanyId && wh.state_id && wh.gstin) {
                    const existingStateGst = await EpcCompanyGst.findOne({
                        company_id: resolvedCompanyId,
                        state_id: wh.state_id,
                        deleted_at: null,
                        verification_status: { $in: ['verified_automatic', 'verified_admin'] }
                    }).lean();
                    if (!existingStateGst) {
                        await EpcCompanyGst.findOneAndUpdate(
                            { company_id: resolvedCompanyId, state_id: wh.state_id, deleted_at: null },
                            {
                                $set: {
                                    gst_number: wh.gstin,
                                    verification_status: 'verified_admin',
                                    verification_context: 'multi_state_warehouse',
                                    requested_by_account_id: wh.account_id || null,
                                    verified_at: new Date(),
                                    verified_by: reviewerId
                                }
                            },
                            { upsert: true }
                        ).catch(() => {});
                    }
                    await EpcCompany.updateOne(
                        { _id: resolvedCompanyId },
                        { $addToSet: { working_states: wh.state_id } }
                    ).catch(() => {});
                }
                if (wh.account_id && wh.state_id) {
                    await EpcAccount.updateOne(
                        { _id: wh.account_id },
                        { $addToSet: { states: wh.state_id } }
                    ).catch(() => {});
                }

                if (EpcNotification && wh.account_id) {
                    await EpcNotification.create({
                        epc_id: wh.account_id,
                        title: `Warehouse Approved (${wh.state_name})`,
                        message: `Your warehouse "${wh.warehouse_name}" (${wh.gstin}) in ${wh.state_name} is now Approved and active.`,
                        type: 'warehouse_gst_verified',
                        category: 'profile',
                        priority: 'high',
                        action_label: 'View Warehouses',
                        action_path: '/profile?tab=epc_warehouses',
                        metadata: { warehouse_id: wh._id, status: 'verified' }
                    }).catch(() => {});
                }

                syncVersion.bump(['warehouses', 'epcs', 'kyc', 'notifications', 'accounts']);
                return res.json({
                    status: 'success',
                    message: `Warehouse "${wh.warehouse_name}" (${wh.gstin}) approved & activated.`,
                    warehouse: wh
                });
            } else {
                const rejectReason = String(req.body?.remarks || 'GSTIN / Warehouse details rejected by Admin. Please review and update.').trim();
                wh.gst_verification_status = 'rejected';
                wh.status = 'pending_approval';
                wh.gst_verification_history.push({
                    status: 'rejected',
                    gstin_snapshot: wh.gstin,
                    registered_state: wh.state_name,
                    remarks: rejectReason,
                    verified_by: req.user?.name || req.user?.email || 'Admin',
                    verified_at: new Date()
                });
                await wh.save();

                if (EpcNotification && wh.account_id) {
                    await EpcNotification.create({
                        epc_id: wh.account_id,
                        title: `Warehouse Verification Pending Action (${wh.state_name})`,
                        message: `Your warehouse "${wh.warehouse_name}" (${wh.gstin}) was rejected: ${rejectReason}`,
                        type: 'warehouse_gst_rejected',
                        category: 'profile',
                        priority: 'high',
                        action_label: 'Update Warehouse',
                        action_path: '/profile?tab=epc_warehouses',
                        metadata: { warehouse_id: wh._id, status: 'rejected' }
                    }).catch(() => {});
                }

                syncVersion.bump(['warehouses', 'epcs', 'kyc', 'notifications', 'accounts']);
                return res.json({
                    status: 'success',
                    message: `Warehouse "${wh.warehouse_name}" (${wh.gstin}) rejected.`,
                    warehouse: wh
                });
            }
        }

        if (target_type === 'company_gst') {
            const gstDoc = await EpcCompanyGst.findById(target_id);
            if (!gstDoc || gstDoc.deleted_at) {
                return res.status(404).json({ status: 'error', message: 'GST verification record not found' });
            }

            if (action === 'approve') {
                gstDoc.verification_status = 'verified_admin';
                gstDoc.verified_at = new Date();
                gstDoc.verified_by = reviewerId;
                await gstDoc.save();

                if (gstDoc.company_id) {
                    await EpcCompanyGst.updateMany(
                        {
                            _id: { $ne: gstDoc._id },
                            company_id: gstDoc.company_id,
                            deleted_at: null,
                            verification_status: 'pending_admin',
                            $or: [
                                ...(gstDoc.state_id ? [{ state_id: gstDoc.state_id }] : []),
                                ...(gstDoc.gst_number ? [{ gst_number: gstDoc.gst_number }] : [])
                            ]
                        },
                        {
                            $set: {
                                verification_status: 'verified_admin',
                                verified_at: new Date(),
                                verified_by: reviewerId
                            }
                        }
                    );
                }

                let account = null;
                if (gstDoc.requested_by_account_id) {
                    account = await EpcAccount.findById(gstDoc.requested_by_account_id);
                }
                if (!account && gstDoc.company_id) {
                    account = await EpcAccount.findOne({ company_id: gstDoc.company_id, deleted_at: null, parent_account_id: null });
                }

                if (cleanAdminPassword.length >= 4 && account) {
                    account.password_hash = await bcrypt.hash(cleanAdminPassword, 10);
                    await account.save();
                }

                await promoteToVerifiedEpc({
                    account,
                    companyId: gstDoc.company_id,
                    stateId: gstDoc.state_id,
                    gstNumber: gstDoc.gst_number,
                    legalName: gstDoc.legal_name,
                    tradeName: gstDoc.trade_name,
                    reviewerId
                });

                if (account) {
                    if (EpcNotification) {
                        const stateDoc = gstDoc.state_id ? await GeoLevel1.findById(gstDoc.state_id).select('name').lean().catch(() => null) : null;
                        await EpcNotification.create({
                            epc_id: account._id,
                            title: `GSTIN Verified${stateDoc?.name ? ` (${stateDoc.name})` : ''}`,
                            message: `Your GSTIN ${gstDoc.gst_number}${stateDoc?.name ? ` for ${stateDoc.name}` : ''} has been verified and activated by Admin.`,
                            type: 'state_gst_verified',
                            category: 'profile',
                            priority: 'high',
                            action_label: 'View States & GST',
                            action_path: '/profile?tab=states',
                            metadata: { company_gst_id: gstDoc._id, gst_number: gstDoc.gst_number, status: 'verified_admin' }
                        }).catch(() => {});
                    }
                    const gstDelivery = await sendEpcApprovalCredentials({
                        email: account.email,
                        whatsapp: account.whatsapp,
                        name: account.name,
                        companyName: gstDoc.trade_name || gstDoc.legal_name || account.name,
                        password: cleanAdminPassword || null,
                        securityPin: account.security_pin || null,
                        gstin: gstDoc.gst_number,
                        epcId: account._id,
                    });

                    syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
                    return res.json({
                        status: 'success',
                        message: `GSTIN ${gstDoc.gst_number} verified and activated!`,
                        delivery: gstDelivery,
                    });
                }

                syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
                return res.json({ status: 'success', message: `GSTIN ${gstDoc.gst_number} verified and activated!` });
            } else {
                gstDoc.verification_status = 'rejected';
                gstDoc.deleted_at = new Date();
                await gstDoc.save();

                const cleanGst = String(gstDoc.gst_number || '').trim().toUpperCase();
                if (gstDoc.requested_by_account_id) {
                    const acct = await EpcAccount.findById(gstDoc.requested_by_account_id);
                    if (
                        acct &&
                        acct.gst_verification_status === 'pending_admin' &&
                        String(acct.gstin || '').trim().toUpperCase() === cleanGst
                    ) {
                        acct.gst_verification_status = 'unverified';
                        acct.gst_verification_context = null;
                        acct.is_gstin_active = false;
                        await acct.save();
                    }
                    if (EpcNotification && acct) {
                        await EpcNotification.create({
                            epc_id: acct._id,
                            title: `GSTIN Verification Rejected`,
                            message: `Your GSTIN ${gstDoc.gst_number} was rejected by Admin. Please review and resubmit.`,
                            type: 'state_gst_rejected',
                            category: 'profile',
                            priority: 'high',
                            action_label: 'Update GSTIN',
                            action_path: '/profile?tab=states',
                            metadata: { company_gst_id: gstDoc._id, gst_number: gstDoc.gst_number, status: 'rejected' }
                        }).catch(() => {});
                    }
                }
                syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
                return res.json({ status: 'success', message: `GSTIN ${gstDoc.gst_number} rejected.` });
            }
        } else if (target_type === 'account') {
            const account = await EpcAccount.findById(target_id);
            if (!account || account.deleted_at) {
                return res.status(404).json({ status: 'error', message: 'EPC account not found' });
            }

            if (action === 'approve') {
                let companyId = account.company_id;
                if (!companyId) {
                    const { findExistingEpcCompany } = require("../../../../solarshop-india/utils/epcDedup.util");
                    const existingComp = await findExistingEpcCompany(EpcCompany, {
                        email: account.email,
                        phone: account.whatsapp || account.mobile || account.registered_whatsapp,
                        gstin: account.gstin,
                    });
                    if (existingComp) {
                        companyId = existingComp._id;
                    } else {
                        const newComp = await EpcCompany.create({
                            name: account.gstin_trade_name || account.gstin_legal_name || account.name,
                            legal_name: account.gstin_legal_name || account.name,
                            brand_name: account.gstin_trade_name || null,
                            email: account.email,
                            mobile_number: account.whatsapp || account.mobile || null,
                            gst_number: account.gstin || null,
                            source: 'verified',
                            working_states: account.states || []
                        });
                        companyId = newComp._id;
                    }
                }

                const primaryStateId = account.states?.[0] || null;
                if (primaryStateId && account.gstin) {
                    await EpcCompanyGst.findOneAndUpdate(
                        { company_id: companyId, state_id: primaryStateId },
                        {
                            gst_number: account.gstin,
                            verification_status: 'verified_admin',
                            verified_at: new Date(),
                            verified_by: reviewerId,
                            legal_name: account.gstin_legal_name || account.name,
                            trade_name: account.gstin_trade_name || account.name,
                            requested_by_account_id: account._id,
                            deleted_at: null
                        },
                        { upsert: true, new: true }
                    );
                }

                if (cleanAdminPassword.length >= 4) {
                    account.password_hash = await bcrypt.hash(cleanAdminPassword, 10);
                    await account.save();
                }

                await promoteToVerifiedEpc({
                    account,
                    companyId,
                    stateId: primaryStateId,
                    gstNumber: account.gstin,
                    legalName: account.gstin_legal_name,
                    tradeName: account.gstin_trade_name,
                    reviewerId
                });

                if (EpcNotification) {
                    await EpcNotification.create({
                        epc_id: account._id,
                        title: `GSTIN Verified`,
                        message: `Your GSTIN ${account.gstin} has been verified and your account is now upgraded to Verified EPC.`,
                        type: 'gst_verified',
                        category: 'profile',
                        priority: 'high',
                        action_label: 'View Profile',
                        action_path: '/profile?tab=states',
                        metadata: { gst_number: account.gstin, status: 'verified_admin' }
                    }).catch(() => {});
                }

                const accDelivery = await sendEpcApprovalCredentials({
                    email: account.email,
                    whatsapp: account.whatsapp,
                    name: account.name,
                    companyName: account.gstin_trade_name || account.gstin_legal_name || account.name,
                    password: cleanAdminPassword || null,
                    securityPin: account.security_pin || null,
                    gstin: account.gstin,
                    epcId: account._id,
                });

                syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
                return res.json({
                    status: 'success',
                    message: `EPC ${account.name} GSTIN verified and upgraded to Verified EPC!`,
                    delivery: accDelivery,
                });
            } else {
                account.gst_verification_status = 'unverified';
                account.gst_verification_context = null;
                account.is_gstin_active = false;
                await account.save();

                if (account.company_id && account.gstin) {
                    await EpcCompanyGst.updateMany(
                        { company_id: account.company_id, gst_number: account.gstin, verification_status: 'pending_admin' },
                        { $set: { verification_status: 'rejected', deleted_at: new Date() } }
                    );
                }
                if (EpcNotification) {
                    await EpcNotification.create({
                        epc_id: account._id,
                        title: `GSTIN Verification Rejected`,
                        message: `Your GSTIN ${account.gstin} verification was rejected by Admin. Please review and resubmit.`,
                        type: 'gst_rejected',
                        category: 'profile',
                        priority: 'high',
                        action_label: 'View Profile',
                        action_path: '/profile?tab=states',
                        metadata: { gst_number: account.gstin, status: 'rejected' }
                    }).catch(() => {});
                }
                syncVersion.bump(['epcs', 'kyc', 'warehouses', 'notifications', 'accounts']);
                return res.json({ status: 'success', message: `GSTIN verification rejected for ${account.name}.` });
            }
        }

        return res.status(400).json({ status: 'error', message: 'Invalid target_type' });
    } catch (error) {
        console.error('❌ verify_or_reject_gst error:', error);
        return res.status(500).json({ status: 'error', message: error.message || 'Failed to process GST verification' });
    }
};

module.exports = {
    get_epc_requests,
    update_epc_request_status,
    get_pending_gst_verifications,
    verify_or_reject_gst
};