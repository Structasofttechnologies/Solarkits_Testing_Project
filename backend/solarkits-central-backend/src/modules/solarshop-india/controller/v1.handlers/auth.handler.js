const india_core_db = require("../../config/databases").india_core_db;
const india_solarshop_db = require("../../config/databases").india_solarshop_db;
const { buildCookieOptions, buildClearCookieOptions, setKnownUserCookie, clearKnownUserCookie } = require("../../../../utils/cookieConfig.util");
const { handleDuplicateKeyError } = require("../../../../utils/identity.util");

const setEpcAuthCookies = (req, res, accessToken, refreshToken, includeAliases = false, accountMeta = null) => {
    const accessOpts = buildCookieOptions(req, 3 * 60 * 60 * 1000);
    const refreshOpts = buildCookieOptions(req, 3 * 60 * 60 * 1000);
    res.cookie("epc_access_token", accessToken, accessOpts);
    res.cookie("epc_refresh_token", refreshToken, refreshOpts);
    res.cookie("access_token", accessToken, accessOpts);
    if (includeAliases) {
        res.cookie("token", accessToken, accessOpts);
        res.cookie("refreshToken", refreshToken, refreshOpts);
    }
    if (accountMeta) {
        setKnownUserCookie(req, res, {
            email: accountMeta.email,
            phone: accountMeta.whatsapp,
            name: accountMeta.name,
            epc_id: accountMeta._id,
            source: "auth_session"
        });
    }
};

// Models - India Core DB
const EpcCompany = require("../../models/india_core_db/epc_companies.schema");
const EpcCompanyGst = require("../../models/india_core_db/epc_company_gst.schema");

// Models - Solar Shop DB
const EpcAccount = require("../../models/india_solarshop_db/epc_accounts.schema");
const EpcAccountLocation = require("../../models/india_solarshop_db/epc_account_locations.schema");
const EpcSignupRequest = require("../../models/india_solarshop_db/epc_signup_requests.schema");
const SignupVerification = require("../../models/india_solarshop_db/signup_verifications.schema");
const UserRefreshToken = require("../../models/india_solarshop_db/user_refresh_tokens.schema");
const Otp = require("../../models/india_solarshop_db/otps.schema");
const EpcPreference = require("../../models/india_solarshop_db/epc_preferences.schema");
const EpcMarketingConsent = require("../../models/india_solarshop_db/epc_marketing_consents.schema");
const GeoLevel1 = require("../../models/geolocation_db/geo_level_1.schema");
const GeoLevel2 = require("../../models/geolocation_db/geo_level_2.schema");

// Utils
const { sendOTP } = require("../../utils/nodemailer");
const { sendPinResetOtpEmail } = require("../../utils/brevo");
const { sendWhatsAppOTP } = require("../../utils/whatsapp");
const yourbulksms = require("../../../admin-panel/utils/yourbulksms");
const { sign_token, decode_token } = require("../../utils/jsonwebtoken");
const { performGstVerification } = require("../../../admin-panel/services/gst.verification.service");
const GstVerificationLog = require("../../../admin-panel/models/india_solarshop_db/gst_verification_logs.schema");
const SignupLead = require("../../../admin-panel/models/india_solarshop_db/signup_leads.schema");
const { promoteMatchingSegmentLeads } = require("../../../admin-panel/marketing/services/segmentPromotion.service");
const { sendAdminNotification } = require("../../../admin-panel/services/admin.notification.service");
const { resolveEpcRegisteredGeoAndGst } = require("../../utils/epcGeoScope.util");
const syncVersion = require("../../../../utils/syncVersion.util");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");

// ✅ 1. GET EPCS BY STATE
const get_epcs_by_state = async (req, res) => {
    try {
        const { state_id } = req.query;

        let query = { deleted_at: null };
        if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
            query.working_states = state_id;
        }

        let epcs = await EpcCompany.find(query).sort({ name: 1 }).select('_id name').lean();

        if (!epcs || epcs.length === 0) {
            return res.status(200).json({ epcs: [] });
        }

        const companyIds = epcs.map(ec => ec._id);
        const gstRecords = await EpcCompanyGst.find({
            company_id: { $in: companyIds },
            deleted_at: null
        }).select('company_id').lean();

        const gstSet = new Set(gstRecords.map(g => String(g.company_id)));

        const formattedEpcs = epcs.map(ec => ({
            id: ec._id,
            name: ec.name,
            has_gstin: gstSet.has(String(ec._id))
        }));

        return res.status(200).json({ epcs: formattedEpcs });

    } catch (error) {
        console.error("get_epcs_by_state error:", error);
        return res.status(500).json({ error: "Internal Server Error" });
    }
};

const getSignupOtpConfig = () => {
    const parsedExpiry = parseInt(process.env.SIGNUP_OTP_EXPIRY_MINUTES, 10);
    const expiryMinutes = Number.isFinite(parsedExpiry) && parsedExpiry > 0 ? parsedExpiry : 30;
    const parsedCooldown = parseInt(process.env.SIGNUP_OTP_RESEND_COOLDOWN_SECONDS, 10);
    const resendCooldownSeconds = Number.isFinite(parsedCooldown) && parsedCooldown > 0 ? parsedCooldown : 30;
    return {
        expiryMinutes,
        expiryMs: expiryMinutes * 60 * 1000,
        expirySeconds: expiryMinutes * 60,
        resendCooldownSeconds,
    };
};

const withDispatchTimeout = (promise, timeoutMs, label) => {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
        })
    ]).finally(() => clearTimeout(timer));
};

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;

const hasVerifiedDbGstin = async (companyId) => {
    if (!companyId || !mongoose.Types.ObjectId.isValid(String(companyId))) return false;
    try {
        const rec = await EpcCompanyGst.findOne({
            company_id: companyId,
            deleted_at: null,
            verification_status: { $in: ["verified_automatic", "verified_admin"] },
        }).select("_id gst_number").lean();
        return Boolean(rec && rec.gst_number);
    } catch {
        return false;
    }
};

const generateSignupLeadId = async () => {
    const year = new Date().getFullYear();
    const prefix = `SUL-${year}-`;
    try {
        const count = await SignupLead.countDocuments({ lead_id: { $regex: `^${prefix}` } });
        return `${prefix}${String(count + 1).padStart(4, "0")}${Math.floor(100 + Math.random() * 900)}`;
    } catch {
        return `${prefix}${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;
    }
};

const normalizeSignupOtpChannel = (channel) => {
    const val = String(channel || 'both').trim().toLowerCase();
    if (val === 'email') return 'email';
    if (['mobile', 'sms', 'whatsapp', 'phone'].includes(val)) return 'mobile';
    return 'both';
};

/**
 * Checks whether an active/pending EpcAccount already exists with the same
 * email, mobile/whatsapp number (including +91/91/10-digit variants), or GSTIN.
 * Returns a specific user-facing conflict message, or null if no duplicate exists.
 */
const findDuplicateEpcAccount = async ({ email, phones = [], gstin = null }) => {
    const cleanEmail = email ? String(email).trim().toLowerCase() : null;
    const phoneVariants = new Set();
    const tenDigitPhones = new Set();

    for (const raw of phones) {
        if (!raw) continue;
        const trimmed = String(raw).trim();
        if (trimmed) phoneVariants.add(trimmed);
        const digits = trimmed.replace(/\D/g, '').slice(-10);
        if (digits && digits.length === 10) {
            tenDigitPhones.add(digits);
            phoneVariants.add(digits);
            phoneVariants.add(`+91${digits}`);
            phoneVariants.add(`91${digits}`);
        }
    }

    const phoneList = Array.from(phoneVariants);
    const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : null;

    const dupOr = [];
    if (cleanEmail) dupOr.push({ email: cleanEmail });
    if (phoneList.length > 0) {
        dupOr.push(
            { whatsapp: { $in: phoneList } },
            { mobile: { $in: phoneList } },
            { registered_whatsapp: { $in: phoneList } }
        );
    }
    if (cleanGstin) dupOr.push({ gstin: cleanGstin });

    if (dupOr.length === 0) return null;

    const existing = await EpcAccount.findOne({
        $or: dupOr,
        status: { $in: ['approved', 'pending'] },
        deleted_at: null,
    }).lean();

    if (!existing) {
        // Also block duplicates sitting in pending EpcSignupRequest (even if orphaned from EpcAccount)
        const reqDupOr = [];
        if (cleanEmail) reqDupOr.push({ email: cleanEmail });
        if (phoneList.length > 0) reqDupOr.push({ whatsapp: { $in: phoneList } });
        if (cleanGstin) reqDupOr.push({ gstin: cleanGstin });
        if (reqDupOr.length > 0) {
            const pendingReq = await EpcSignupRequest.findOne({
                $or: reqDupOr,
                status: 'pending',
                deleted_at: null,
            }).lean();
            if (pendingReq) {
                const reqEmailMatched = Boolean(cleanEmail && pendingReq.email && pendingReq.email.toLowerCase() === cleanEmail);
                const reqDigits = pendingReq.whatsapp ? String(pendingReq.whatsapp).replace(/\D/g, '').slice(-10) : '';
                const reqPhoneMatched = Boolean(reqDigits && tenDigitPhones.has(reqDigits));
                const reqGstMatched = Boolean(cleanGstin && pendingReq.gstin && pendingReq.gstin.toUpperCase() === cleanGstin);
                if (reqEmailMatched && reqPhoneMatched) {
                    return "A signup request with this email and mobile number is already pending Admin approval.";
                }
                if (reqEmailMatched) {
                    return "A signup request with this email is already pending Admin approval.";
                }
                if (reqPhoneMatched) {
                    return "A signup request with this mobile number is already pending Admin approval.";
                }
                if (reqGstMatched) {
                    return "A signup request with this GSTIN is already pending Admin approval.";
                }
                return "A signup request with these details is already pending Admin approval.";
            }
        }

        if (cleanGstin) {
            const existingGst = await EpcCompanyGst.findOne({
                gst_number: cleanGstin,
                deleted_at: null,
            }).lean();
            if (existingGst && existingGst.company_id) {
                const ownerCompany = await EpcCompany.findOne({
                    _id: existingGst.company_id,
                    deleted_at: null,
                }).lean();
                if (ownerCompany) {
                    if (ownerCompany.is_archived) {
                        return "This GSTIN is already in our system and the account is currently archived/inactive. You cannot use this account right now — please contact the Admin team.";
                    }
                    return "This GSTIN is already registered. Please use a different GSTIN.";
                }
            }
        }
        return null;
    }

    if (existing.is_archived) {
        return "This account (email, mobile number, or GSTIN) is already in our system and is currently archived/inactive. You cannot use or re-register this account right now — please contact the Admin team.";
    }

    const emailMatched = Boolean(cleanEmail && existing.email && existing.email.toLowerCase() === cleanEmail);
    const existingDigits = [existing.whatsapp, existing.mobile, existing.registered_whatsapp]
        .filter(Boolean)
        .map((p) => String(p).replace(/\D/g, '').slice(-10))
        .filter((d) => d.length === 10);
    const phoneMatched = Array.from(tenDigitPhones).some((d) => existingDigits.includes(d));
    const gstinMatched = Boolean(cleanGstin && existing.gstin && existing.gstin.toUpperCase() === cleanGstin);

    if (emailMatched && phoneMatched) {
        return "This email and mobile number are already registered. Please change the email and mobile number.";
    }
    if (emailMatched) {
        return "This email is already registered. Please change the email.";
    }
    if (phoneMatched) {
        return "This mobile number is already registered. Please change the mobile number.";
    }
    if (gstinMatched) {
        return "This GSTIN is already registered. Please use a different GSTIN.";
    }
    return "Account already exists with this email, mobile number, or GSTIN.";
};

/**
 * Validates that a predefined EPC company_id claim matches the user's email
 * (checking sibling active records with the exact same name in case of duplicate names,
 * since get_epcs_by_state does not expose emails publicly).
 */
const resolvePredefinedCompanyClaim = async ({ companyId, email, session = null }) => {
    if (!companyId || !mongoose.Types.ObjectId.isValid(String(companyId))) {
        return { ok: true, companyId: null, company: null };
    }

    const cleanEmail = String(email || "").trim().toLowerCase();

    const selectedCompany = await EpcCompany.findOne({ _id: companyId, deleted_at: null })
        .select("_id name email is_archived")
        .lean();

    if (!selectedCompany) {
        return { ok: true, companyId: null, company: null };
    }

    let matchedCompany = null;
    const selectedEmail = String(selectedCompany.email || "").trim().toLowerCase();

    if (selectedEmail && selectedEmail === cleanEmail) {
        matchedCompany = selectedCompany;
    } else if (selectedCompany.name) {
        // Handle duplicate company names in epc_companies where frontend picked the first entry
        const escapedName = String(selectedCompany.name).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const siblingMatch = await EpcCompany.findOne({
            name: { $regex: `^${escapedName}$`, $options: "i" },
            email: cleanEmail,
            deleted_at: null,
        })
            .select("_id name email is_archived")
            .lean();
        if (siblingMatch) {
            matchedCompany = siblingMatch;
        }
    }

    if (!matchedCompany) {
        if (!selectedEmail) {
            // Legacy record with missing email on file: fall back to Admin approval rather than deadlocking or auto-approving
            return { ok: true, companyId: null, company: null };
        }
        return {
            ok: false,
            status: 403,
            message: "This email does not match our registered record for the selected company. Please enter the registered email or tick 'My EPC is not in the list' to submit for Admin approval.",
        };
    }

    if (matchedCompany.is_archived) {
        return {
            ok: false,
            status: 409,
            message: "This company account is currently archived/inactive. You cannot use or re-register this account right now — please contact the Admin team.",
        };
    }

    const existingOwnerQuery = EpcAccount.findOne({
        company_id: matchedCompany._id,
        deleted_at: null,
        status: { $in: ["approved", "pending"] },
    }).select("_id");
    if (session) existingOwnerQuery.session(session);
    const existingOwner = await existingOwnerQuery.lean();

    if (existingOwner) {
        return {
            ok: false,
            status: 409,
            message: "This company is already claimed by an existing EPC account.",
        };
    }

    return {
        ok: true,
        companyId: matchedCompany._id,
        company: matchedCompany,
    };
};

const dispatchSignupOtps = async (req, res, requestedChannel = 'both') => {
    try {
        let {
            email,
            whatsapp,
            mobile,
            phone,
            registered_whatsapp,
            registered_number,
            use_registered_as_whatsapp,
            use_same_whatsapp
        } = req.body;

        // Sync with frontend names across all variations
        if (!whatsapp && (mobile || phone || registered_number || registered_whatsapp)) {
            whatsapp = mobile || phone || registered_number || registered_whatsapp;
        }
        if (!registered_whatsapp && (registered_number || mobile || phone || whatsapp)) {
            registered_whatsapp = registered_number || mobile || phone || whatsapp;
        }
        if (use_registered_as_whatsapp === undefined && use_same_whatsapp !== undefined) {
            use_registered_as_whatsapp = use_same_whatsapp;
        }

        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Email is required",
            });
        }

        email = email.trim().toLowerCase();

        // 🔥 Decide final phone / mobile number
        const rawPhone = use_registered_as_whatsapp
            ? (registered_whatsapp || whatsapp || registered_number || mobile || phone)
            : (whatsapp || registered_whatsapp || registered_number || mobile || phone);

        if (!rawPhone) {
            return res.status(400).json({
                success: false,
                message: "Mobile number is required",
            });
        }

        const finalWhatsapp = String(rawPhone).trim();
        const cleanMobile = finalWhatsapp.replace(/\D/g, '').slice(-10);

        if (!cleanMobile || cleanMobile.length !== 10) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid 10-digit Indian mobile number",
            });
        }

        const normalizedChannel = normalizeSignupOtpChannel(requestedChannel);
        const shouldSendEmail = normalizedChannel === 'both' || normalizedChannel === 'email';
        const shouldSendMobile = normalizedChannel === 'both' || normalizedChannel === 'mobile';
        const ip = req.ip;
        const cleanGstinInput = req.body?.gstin ? String(req.body.gstin).trim().toUpperCase().replace(/\s+/g, '') : null;
        const companyIdInput = req.body?.company_id || null;

        // Validate predefined company ownership (email must match DB record) before GSTIN bypass or OTP dispatch
        let effectiveCompanyId = null;
        if (companyIdInput) {
            const claimResult = await resolvePredefinedCompanyClaim({
                companyId: companyIdInput,
                email,
            });
            if (!claimResult.ok) {
                return res.status(claimResult.status).json({
                    success: false,
                    message: claimResult.message,
                });
            }
            effectiveCompanyId = claimResult.companyId;
        }

        // Enforce mandatory GSTIN + server-side QuickeKYC verification + GSTIN-registered mobile match on OTP dispatch
        if (cleanGstinInput && !GSTIN_REGEX.test(cleanGstinInput)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid 15-character GSTIN (e.g. 24AAAAA0000A1Z5)."
            });
        }
        const dbGstExists = await hasVerifiedDbGstin(effectiveCompanyId);
        if (normalizedChannel === 'both' && !cleanGstinInput && !dbGstExists) {
            return res.status(400).json({
                success: false,
                message: "GSTIN is required to sign up. Please enter a valid 15-character GSTIN."
            });
        }

        if (cleanGstinInput && !dbGstExists) {
            const { GstVerificationLog } = require('../../../admin-panel/models/india_solarshop_db');
            const {
                extractRegisteredMobileInfo,
                doesMobileMatchGstRecord
            } = require('../../../admin-panel/utils/gst.providers/quickekyc.provider');

            const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
            const gstLog = await GstVerificationLog.findOne({
                gstin: cleanGstinInput,
                entity_type: 'epc_buyer',
                is_valid: true,
                verified_at: { $gte: twoHoursAgo }
            }).sort({ verified_at: -1 }).lean().catch(() => null);

            if (!gstLog) {
                return res.status(400).json({
                    success: false,
                    error_code: 'GST_NOT_VERIFIED',
                    message: "Please verify your GSTIN before requesting OTP."
                });
            }

            const gstMobileRecord = gstLog.has_registered_mobile
                ? gstLog
                : extractRegisteredMobileInfo(gstLog.response_snapshot || {}, gstLog.response_snapshot?.data || {});

            const mobileCheck = doesMobileMatchGstRecord(cleanMobile, gstMobileRecord);
            if (mobileCheck.checked && !mobileCheck.matched) {
                const last3Text = mobileCheck.last3 ? ` ending in ${mobileCheck.last3}` : '';
                return res.status(400).json({
                    success: false,
                    error_code: 'GST_MOBILE_MISMATCH',
                    registered_mobile_last3: mobileCheck.last3 || null,
                    message: `The mobile number you entered is not registered with this GSTIN. Please enter the GSTIN-registered mobile number${last3Text}.`
                });
            }
        }

        // 🔥 Duplicate check across email, mobile/whatsapp, registered_whatsapp (and GSTIN)
        const dupMessage = await findDuplicateEpcAccount({
            email,
            phones: [finalWhatsapp, registered_whatsapp, registered_number, whatsapp, mobile, phone],
            gstin: cleanGstinInput || null,
        });

        if (dupMessage) {
            return res.status(409).json({
                success: false,
                message: dupMessage
            });
        }

        // 🔥 Per-channel rate limit (last 5 minutes, counting distinct sends per channel)
        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
        const [recentEmailCount, recentMobileCount] = await Promise.all([
            shouldSendEmail
                ? SignupVerification.countDocuments({ target: email, channel: 'email', created_at: { $gt: fiveMinutesAgo } })
                : 0,
            shouldSendMobile
                ? SignupVerification.countDocuments({ target: cleanMobile, channel: 'sms', created_at: { $gt: fiveMinutesAgo } })
                : 0,
        ]);

        if (recentEmailCount >= 5 || recentMobileCount >= 5) {
            return res.status(429).json({
                success: false,
                message: "Too many OTP requests. Please wait a few minutes and try again.",
            });
        }

        const { expiryMinutes, expiryMs, expirySeconds, resendCooldownSeconds } = getSignupOtpConfig();
        const expiresAt = new Date(Date.now() + expiryMs);

        const emailOtp = shouldSendEmail ? Math.floor(100000 + Math.random() * 900000).toString() : null;
        const mobileOtp = shouldSendMobile ? Math.floor(100000 + Math.random() * 900000).toString() : null;

        let smsSent = false;
        let waSent = false;

        // Dispatch requested channel(s) concurrently with bounded timeouts so slow providers never hang
        const dispatchTasks = [];
        if (shouldSendEmail) {
            dispatchTasks.push(
                withDispatchTimeout(
                    sendOTP(email, "Email Verification", "Use this OTP to verify your account:", "", emailOtp, expiryMinutes),
                    15000,
                    "Email SMTP"
                ).catch((emailErr) => {
                    console.warn(`[SIGNUP OTP FALLBACK] Email SMTP failed (${emailErr.message}). Using generated console OTP for ${email}: [${emailOtp}]`);
                })
            );
        }
        if (shouldSendMobile) {
            dispatchTasks.push(
                withDispatchTimeout(yourbulksms.sendOTP('91', cleanMobile, mobileOtp), 15000, "YourBulkSMS")
                    .then((smsRes) => {
                        smsSent = true;
                        console.log(`[SIGNUP OTP DISPATCH] SMS successfully sent to +91 ${cleanMobile}, response:`, smsRes?.response);
                    })
                    .catch((smsErr) => {
                        console.warn(`[SIGNUP OTP DISPATCH] YourBulkSMS warning for ${cleanMobile}:`, smsErr.message || String(smsErr));
                    }),
                withDispatchTimeout(sendWhatsAppOTP(cleanMobile, mobileOtp, expiryMinutes), 15000, "WhatsApp")
                    .then(() => {
                        waSent = true;
                        console.log(`[SIGNUP OTP DISPATCH] WhatsApp sent to +91 ${cleanMobile}`);
                    })
                    .catch((waErr) => {
                        console.warn(`[SIGNUP OTP DISPATCH] WhatsApp optional dispatch note:`, waErr.message || waErr);
                    })
            );
        }

        await Promise.allSettled(dispatchTasks);

        console.log(`\n=================================================`);
        console.log(`[SIGNUP OTP DISPATCH SUMMARY] (Channel: ${normalizedChannel}, Expiry: ${expiryMinutes}m)`);
        if (shouldSendEmail) console.log(`  To Email       : ${email} -> OTP: [${emailOtp}]`);
        if (shouldSendMobile) console.log(`  To Mobile (SMS): ${cleanMobile} -> OTP: [${mobileOtp}] (SMS Sent: ${smsSent}, WA Sent: ${waSent})`);
        console.log(`=================================================\n`);

        const recordsToCreate = [];
        if (shouldSendEmail) {
            const emailHash = await bcrypt.hash(emailOtp, 10);
            recordsToCreate.push({
                otp: emailHash,
                channel: 'email',
                target: email,
                ip_address: ip,
                expires_at: expiresAt
            });
        }
        if (shouldSendMobile) {
            const mobileHash = await bcrypt.hash(mobileOtp, 10);
            recordsToCreate.push(
                {
                    otp: mobileHash,
                    channel: 'sms',
                    target: cleanMobile,
                    ip_address: ip,
                    expires_at: expiresAt
                },
                {
                    otp: mobileHash,
                    channel: 'whatsapp',
                    target: cleanMobile,
                    ip_address: ip,
                    expires_at: expiresAt
                }
            );
            if (finalWhatsapp !== cleanMobile) {
                recordsToCreate.push(
                    {
                        otp: mobileHash,
                        channel: 'sms',
                        target: finalWhatsapp,
                        ip_address: ip,
                        expires_at: expiresAt
                    },
                    {
                        otp: mobileHash,
                        channel: 'whatsapp',
                        target: finalWhatsapp,
                        ip_address: ip,
                        expires_at: expiresAt
                    }
                );
            }
        }

        // 🔥 Store OTPs in DB
        await SignupVerification.create(recordsToCreate);

        // Non-blocking incomplete Sign-Up Lead capture when Step 1 completes & OTP is sent
        if (normalizedChannel === 'both') {
            try {
                const rawFwdIp = req.headers?.['x-forwarded-for'];
                const cleanIp = String((rawFwdIp && typeof rawFwdIp === 'string' ? rawFwdIp.split(',')[0].trim() : (req.ip || req.connection?.remoteAddress || '')) || '').replace(/^::ffff:/, '').trim() || null;
                const regPhoneDigits = String(registered_number || registered_whatsapp || cleanMobile).replace(/\D/g, '').slice(-10);
                const stateIdVal = req.body?.state_id && mongoose.Types.ObjectId.isValid(String(req.body.state_id)) ? req.body.state_id : null;
                const districtIdVal = req.body?.district_id && mongoose.Types.ObjectId.isValid(String(req.body.district_id)) ? req.body.district_id : null;
                const rawGstStatus = String(req.body?.gst_verification_status || '').trim().toLowerCase();
                const normalizedGstStatus = ['verified', 'failed', 'pending', 'on_file', 'unverified'].includes(rawGstStatus)
                    ? rawGstStatus
                    : (cleanGstinInput ? 'pending' : 'unverified');
                const leadName = String(req.body?.company_name || req.body?.name || '').trim();
                const existingLead = await SignupLead.findOne({
                    deleted_at: null,
                    is_converted: false,
                    $or: [
                        { email },
                        ...(cleanMobile ? [{ phone: cleanMobile }] : []),
                    ],
                });

                const leadFields = {
                    name: leadName || email.split('@')[0],
                    company_name: String(req.body?.company_name || leadName || '').trim(),
                    email,
                    phone: cleanMobile,
                    registered_number: regPhoneDigits || cleanMobile,
                    whatsapp: cleanMobile,
                    user_type: ['predefined', 'manual'].includes(req.body?.user_type) ? req.body.user_type : null,
                    state_id: stateIdVal,
                    state_name: String(req.body?.state_name || '').trim(),
                    district_id: districtIdVal,
                    district_name: String(req.body?.district_name || '').trim(),
                    gstin: cleanGstinInput || null,
                    gst_verification_status: normalizedGstStatus,
                    gst_trade_name: req.body?.gst_trade_name ? String(req.body.gst_trade_name).trim() : null,
                    signup_status: 'otp_sent',
                    last_step_reached: 1,
                    is_converted: false,
                    otp_sent_at: new Date(),
                    submitted_ip: cleanIp,
                };

                if (existingLead) {
                    await SignupLead.updateOne({ _id: existingLead._id }, { $set: leadFields });
                } else {
                    const leadId = await generateSignupLeadId();
                    await SignupLead.create({
                        lead_id: leadId,
                        source: 'epc_signup_step1',
                        status: 'new',
                        ...leadFields,
                    });
                }
                syncVersion.bump(['leads']);
            } catch (leadErr) {
                console.warn('[dispatchSignupOtps] SignupLead capture warning:', leadErr.message);
            }
        }

        const message = normalizedChannel === 'email'
            ? "Email OTP resent successfully"
            : normalizedChannel === 'mobile'
                ? "Mobile SMS OTP resent successfully"
                : "OTP sent successfully to Email and Mobile SMS";

        return res.json({
            success: true,
            channel: normalizedChannel,
            message,
            expires_in_seconds: expirySeconds,
            expires_in_minutes: expiryMinutes,
            expires_at: expiresAt.toISOString(),
            resend_cooldown_seconds: resendCooldownSeconds,
            sms_sent: smsSent,
            whatsapp_sent: waSent
        });

    } catch (error) {
        console.error("send_signup_otp error:", error.message || error);
        return res.status(500).json({
            success: false,
            message: "Failed to send OTP",
        });
    }
};

const send_signup_otp = async (req, res) => {
    return dispatchSignupOtps(req, res, 'both');
};

const verify_signup_otp = async (req, res) => {
    try {
        let {
            email,
            emailOtp,
            whatsapp,
            mobile,
            phone,
            registered_whatsapp,
            registered_number,
            use_registered_as_whatsapp,
            use_same_whatsapp,
            whatsappOtp,
            smsOtp,
            mobileOtp
        } = req.body;

        if (use_registered_as_whatsapp === undefined && use_same_whatsapp !== undefined) {
            use_registered_as_whatsapp = use_same_whatsapp;
        }

        const mobileCode = smsOtp || mobileOtp || whatsappOtp;

        if (!email || !emailOtp || !mobileCode) {
            return res.status(400).json({
                success: false,
                message: "Email OTP and Mobile SMS OTP are required"
            });
        }

        email = email.trim().toLowerCase();

        // 🔥 Decide final phone
        let finalWhatsapp;
        if (use_registered_as_whatsapp) {
            finalWhatsapp = registered_whatsapp || registered_number || whatsapp || mobile || phone;
        } else {
            finalWhatsapp = whatsapp || mobile || phone || registered_whatsapp || registered_number;
        }

        if (!finalWhatsapp) {
            return res.status(400).json({
                success: false,
                message: "Mobile number is required"
            });
        }

        const cleanMobile = String(finalWhatsapp).replace(/\D/g, '').slice(-10);
        const now = new Date();

        // 🔥 Get latest active OTPs
        const records = await SignupVerification.find({
            target: { $in: [email, finalWhatsapp, cleanMobile] },
            verified_at: null,
            expires_at: { $gt: now }
        }).sort({ _id: -1 });

        let emailRecord = records.find(r => r.channel === "email");
        let mobileRecord = records.find(r => ['sms', 'mobile', 'whatsapp'].includes(r.channel));

        if (!emailRecord || !mobileRecord) {
            let expiredMsg = "Invalid or expired OTP. Please request a new OTP.";
            if (!emailRecord && !mobileRecord) {
                expiredMsg = "Both Email and Mobile OTPs have expired or are missing. Please resend OTPs.";
            } else if (!emailRecord) {
                expiredMsg = "Email OTP has expired or was not found. Please resend Email OTP.";
            } else if (!mobileRecord) {
                expiredMsg = "Mobile SMS OTP has expired or was not found. Please resend Mobile OTP.";
            }
            return res.status(400).json({
                success: false,
                message: expiredMsg
            });
        }

        // 🔐 Compare
        const isEmailValid = await bcrypt.compare(String(emailOtp).trim(), emailRecord.otp);
        const isMobileValid = await bcrypt.compare(String(mobileCode).trim(), mobileRecord.otp);

        if (!isEmailValid || !isMobileValid) {
            const invalidMsg = !isEmailValid && !isMobileValid
                ? "Invalid Email and Mobile OTPs entered. Please check and try again."
                : !isEmailValid
                    ? "Invalid Email OTP entered. Please check and try again."
                    : "Invalid Mobile SMS OTP entered. Please check and try again.";
            return res.status(400).json({
                success: false,
                message: invalidMsg
            });
        }

        // ✅ Mark verified
        await SignupVerification.updateMany(
            { target: { $in: [email, finalWhatsapp, cleanMobile] }, verified_at: null },
            { verified_at: new Date() }
        );

        // Non-blocking: advance incomplete signup lead to Step 2 (OTP verified, pending Step 3)
        try {
            await SignupLead.updateMany(
                {
                    deleted_at: null,
                    is_converted: false,
                    $or: [
                        { email },
                        ...(cleanMobile ? [{ phone: cleanMobile }] : []),
                    ],
                },
                {
                    $set: {
                        signup_status: 'otp_verified',
                        last_step_reached: 2,
                        otp_verified_at: new Date(),
                    },
                }
            );
            syncVersion.bump(['leads']);
        } catch (leadErr) {
            console.warn('[verify_signup_otp] SignupLead update warning:', leadErr.message);
        }

        return res.json({
            success: true,
            message: "OTP verified successfully"
        });

    } catch (error) {
        console.error("verify_signup_otp error:", error);
        return res.status(500).json({
            success: false,
            message: "OTP verification failed"
        });
    }
};

const resend_signup_otp = async (req, res) => {
    const requestedChannel = req.body?.channel || req.body?.type || 'both';
    return dispatchSignupOtps(req, res, requestedChannel);
};

const create_account = async (req, res) => {
    // Start session for transaction
    const session = await india_solarshop_db.startSession();
    session.startTransaction();

    try {
        let {
            name,
            email,
            whatsapp,
            registered_whatsapp,
            registered_number,
            use_registered_as_whatsapp,
            use_same_whatsapp,
            password,
            state,
            district,
            company_id,
            company_name,
            gstin,
            epc_type,
            epc_type_id
        } = req.body;

        // Sync with frontend names
        if (!whatsapp && (registered_number || registered_whatsapp)) {
            whatsapp = registered_number || registered_whatsapp;
        }
        if (!registered_whatsapp && (registered_number || whatsapp)) {
            registered_whatsapp = registered_number || whatsapp;
        }
        if (use_registered_as_whatsapp === undefined && use_same_whatsapp !== undefined) {
            use_registered_as_whatsapp = use_same_whatsapp;
        }

        // ⚡ If predefined EPC (company_id exists), we only have one phone field
        if (company_id && !registered_whatsapp) {
            registered_whatsapp = whatsapp;
        }

        // ✅ Validation
        if (!name || !email || !password || !state || !district) {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "All fields are required"
            });
        }

        email = email.trim().toLowerCase();

        // 🔥 Decide final phone
        const rawPhone = use_registered_as_whatsapp
            ? (registered_whatsapp || whatsapp || registered_number)
            : (whatsapp || registered_whatsapp || registered_number);

        if (!rawPhone) {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Mobile number is required",
            });
        }
        const finalWhatsapp = String(rawPhone).trim();

        // 🔥 OTP Verification Check
        const cleanWhatsapp = finalWhatsapp ? String(finalWhatsapp).replace(/\D/g, '').slice(-10) : null;
        const emailVerified = await SignupVerification.findOne({
            target: email,
            channel: 'email',
            verified_at: { $ne: null }
        }).sort({ _id: -1 });

        const waVerified = await SignupVerification.findOne({
            target: { $in: [finalWhatsapp, cleanWhatsapp].filter(Boolean) },
            channel: { $in: ['whatsapp', 'sms', 'mobile'] },
            verified_at: { $ne: null }
        }).sort({ _id: -1 });

        if (!emailVerified || !waVerified) {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "OTP verification required"
            });
        }

        // Defense-in-depth: re-verify server-side GSTIN & registered mobile match before creating account
        const cleanGstinCreate = gstin ? String(gstin).trim().toUpperCase() : '';
        let verifiedGstLog = null;
        if (cleanGstinCreate && !(await hasVerifiedDbGstin(company_id || null))) {
            const { GstVerificationLog } = require('../../../admin-panel/models/india_solarshop_db');
            const {
                extractRegisteredMobileInfo,
                doesMobileMatchGstRecord
            } = require('../../../admin-panel/utils/gst.providers/quickekyc.provider');
            const gstLog = await GstVerificationLog.findOne({
                gstin: cleanGstinCreate,
                entity_type: 'epc_buyer',
                is_valid: true,
            }).sort({ verified_at: -1 }).lean().catch(() => null);
            if (!gstLog) {
                await session.abortTransaction();
                return res.status(400).json({
                    success: false,
                    error_code: 'GST_NOT_VERIFIED',
                    message: "Valid GSTIN verification is required to complete signup."
                });
            }
            verifiedGstLog = gstLog;
            const gstMobileRecord = gstLog.has_registered_mobile
                ? gstLog
                : extractRegisteredMobileInfo(gstLog.response_snapshot || {}, gstLog.response_snapshot?.data || {});
            const mobileCheck = doesMobileMatchGstRecord(cleanWhatsapp, gstMobileRecord);
            if (mobileCheck.checked && !mobileCheck.matched) {
                await session.abortTransaction();
                return res.status(400).json({
                    success: false,
                    error_code: 'GST_MOBILE_MISMATCH',
                    registered_mobile_last3: mobileCheck.last3 || null,
                    message: `The mobile number is not registered with this GSTIN. Please use the registered number${mobileCheck.last3 ? ` ending in ${mobileCheck.last3}` : ''}.`
                });
            }
        }

        // 🔥 Duplicate check across email, mobile/whatsapp, registered_whatsapp, and GSTIN
        const dupMessage = await findDuplicateEpcAccount({
            email,
            phones: [finalWhatsapp, registered_whatsapp, registered_number, whatsapp],
            gstin,
        });

        if (dupMessage) {
            await session.abortTransaction();
            return res.status(409).json({
                success: false,
                message: dupMessage
            });
        }

        const password_hash = await bcrypt.hash(password, 10);
        const cleanPin = (req.body.pin || (/^\d{4}$/.test(String(password).trim()) ? String(password).trim() : null));
        const cleanGstin = gstin ? String(gstin).trim().toUpperCase().replace(/\s+/g, '') : null;

        // Validate predefined company ownership (email must match DB record) before GSTIN check or auto-approval
        const claimResult = await resolvePredefinedCompanyClaim({
            companyId: company_id,
            email,
            session,
        });
        if (!claimResult.ok) {
            await session.abortTransaction();
            return res.status(claimResult.status).json({
                success: false,
                message: claimResult.message,
            });
        }
        const effectiveCompanyId = claimResult.companyId;

        // Enforce mandatory GSTIN at account creation (unless predefined company already has verified GSTIN in DB)
        const dbHasVerifiedGst = await hasVerifiedDbGstin(effectiveCompanyId);
        if (!cleanGstin && !dbHasVerifiedGst) {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "GSTIN is required to complete signup."
            });
        }
        if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Please enter a valid 15-character GSTIN (e.g. 24AAAAA0000A1Z5)."
            });
        }

        let onboarding_source = effectiveCompanyId ? "database" : "portal";
        let gst_verification_status = "unverified";
        let gst_verification_context = null;
        let is_gstin_active = false;
        let finalGstin = cleanGstin;

        if (effectiveCompanyId) {
            // Check if company already has an Admin-verified GSTIN in database
            const dbGst = await EpcCompanyGst.findOne({
                company_id: effectiveCompanyId,
                deleted_at: null,
                verification_status: { $in: ["verified_automatic", "verified_admin"] }
            }).lean();
            if (dbGst && dbGst.gst_number) {
                gst_verification_status = "verified_admin";
                is_gstin_active = true;
                finalGstin = dbGst.gst_number;
            } else if (cleanGstin) {
                // No auto-verify: even database EPCs submitting GSTIN at signup go to Admin review
                gst_verification_status = "pending_admin";
                gst_verification_context = "signup";
                is_gstin_active = false;
                await EpcCompanyGst.create([{
                    company_id: effectiveCompanyId,
                    state_id: state,
                    gst_number: cleanGstin,
                    verification_status: "pending_admin",
                    verification_context: "signup",
                    deleted_at: null
                }], { session });
            } else {
                gst_verification_status = "unverified";
                is_gstin_active = false;
            }
        } else {
            // New EPC not in database: Admin must verify
            onboarding_source = "portal";
            gst_verification_status = cleanGstin ? "pending_admin" : "unverified";
            gst_verification_context = cleanGstin ? "signup" : null;
            is_gstin_active = false;
        }

        let status = effectiveCompanyId ? "approved" : "pending";

        const rawFwdIp = req.headers?.['x-forwarded-for'];
        const signupIp = String((rawFwdIp && typeof rawFwdIp === 'string' ? rawFwdIp.split(',')[0].trim() : (req.ip || req.connection?.remoteAddress || '')) || '').replace(/^::ffff:/, '').trim() || null;

        // Derive New vs Experienced EPC classification from verified GST registration date (365-day rule)
        let resolvedEpcType = epc_type || "New EPC";
        let resolvedEpcTypeId = (epc_type_id && mongoose.Types.ObjectId.isValid(epc_type_id)) ? epc_type_id : null;
        let resolvedVerifiedSubtype = null;
        let resolvedGstRegDate = null;
        let resolvedGstPincode = null;
        let resolvedGstStateCode = (finalGstin && finalGstin.length >= 2) ? finalGstin.slice(0, 2) : null;

        if (!verifiedGstLog && finalGstin) {
            try {
                const { GstVerificationLog } = require('../../../admin-panel/models/india_solarshop_db');
                verifiedGstLog = await GstVerificationLog.findOne({
                    gstin: finalGstin,
                    is_valid: true,
                }).sort({ verified_at: -1 }).lean();
            } catch (_) {}
        }

        if (verifiedGstLog) {
            const {
                parseGstRegistrationDate,
                classifyEpcFromGstDate
            } = require('../../../admin-panel/utils/gst.providers/quickekyc.provider');
            const { extractPincode } = require('../../../admin-panel/services/gst.verification.service');
            let experiencedMinDays = 365;
            try {
                const clsService = require('../../../admin-panel/services/epc.classification.service');
                const ruleCfg = await clsService.getActiveRuleConfig();
                if (ruleCfg?.experiencedMinDays) experiencedMinDays = ruleCfg.experiencedMinDays;
            } catch (_) {}

            const rawRegDt = verifiedGstLog.registration_date
                || verifiedGstLog.response_snapshot?.data?.date_of_registration
                || verifiedGstLog.response_snapshot?.data?.rgdt
                || null;
            resolvedGstRegDate = parseGstRegistrationDate(rawRegDt);
            const gstCls = classifyEpcFromGstDate(resolvedGstRegDate, experiencedMinDays);
            resolvedVerifiedSubtype = gstCls.verified_epc_subtype;
            resolvedGstPincode = extractPincode({
                principal_address: verifiedGstLog.principal_address,
                address: verifiedGstLog.response_snapshot?.data?.address,
            }) || null;

            if (gstCls.epc_type_code) {
                resolvedEpcType = gstCls.epc_experience_label;
                try {
                    const EpcType = require('../../../admin-panel/models/india_solarshop_db/epc_types.schema');
                    const matchedType = await EpcType.findOne({
                        $or: [{ system_key: gstCls.epc_type_code }, { code: gstCls.epc_type_code }],
                        deleted_at: null,
                    }).select('_id name').lean();
                    if (matchedType?._id) {
                        resolvedEpcTypeId = matchedType._id;
                        resolvedEpcType = matchedType.name || resolvedEpcType;
                    }
                } catch (_) {}
            }
        }

        // ✅ Insert into epc_accounts
        const [account] = await EpcAccount.create([
            {
                name,
                email,
                whatsapp: finalWhatsapp,
                registered_whatsapp: registered_whatsapp || null,
                is_registered_same_as_whatsapp: use_registered_as_whatsapp ? true : false,
                password_hash,
                security_pin: cleanPin,
                company_id: effectiveCompanyId || null,
                states: [state],
                districts: [district],
                is_email_verified: true,
                is_whatsapp_verified: true,
                epc_type: resolvedEpcType,
                epc_type_id: resolvedEpcTypeId,
                verified_epc_subtype: resolvedVerifiedSubtype,
                gstin_registered_at: resolvedGstRegDate,
                onboarding_gstin_log_id: verifiedGstLog?._id || null,
                gst_state_code: resolvedGstStateCode,
                gst_pincode: resolvedGstPincode,
                status, onboarding_source, gst_verification_status, gst_verification_context, gstin: finalGstin, is_gstin_active,
                signup_ip: signupIp
            }
        ], { session });

        // ✅ Insert default location
        await EpcAccountLocation.create([
            {
                account_id: account._id,
                state_id: state,
                district_id: district,
                is_primary: true
            }
        ], { session });

        // 🔥 Manual EPC request (unchanged logic)
        if (!effectiveCompanyId && (company_name || name)) {
            await EpcSignupRequest.create([
                {
                    account_id: account._id,
                    company_name: company_name || name,
                    gstin: finalGstin,
                    email,
                    whatsapp: finalWhatsapp,
                    state_id: state,
                    district_id: district,
                    epc_type: resolvedEpcType,
                    epc_type_id: resolvedEpcTypeId,
                    status: 'pending',
                    signup_ip: signupIp
                }
            ], { session });
        }

        // ⚡ Record Marketing Consents provided during Sign Up
        const emailConsent = req.body.email_marketing_consent === true;
        const whatsappConsent = req.body.whatsapp_marketing_consent === true;

        await EpcPreference.create([
            {
                epc_id: account._id,
                company_name: name,
                email: email,
                mobile: finalWhatsapp,
                status: 'not_prompted', // Keep not_prompted so first login modal triggers for industry/subcat selection!
                email_marketing_consent: emailConsent,
                whatsapp_marketing_consent: whatsappConsent,
                consent_source: 'signup',
                consent_timestamp: new Date()
            }
        ], { session });

        await EpcMarketingConsent.create([
            {
                epc_id: account._id,
                company_name: name,
                registered_email: email,
                registered_mobile: finalWhatsapp,
                email_consent: emailConsent,
                whatsapp_consent: whatsappConsent,
                consent_source: 'signup',
                consent_wording: 'I agree to receive promotional communication about relevant solar kits, discounts, product updates and marketing campaigns.',
                consent_version: 'v1.0',
                is_active: true
            }
        ], { session });

        await session.commitTransaction();
        syncVersion.bump(['epcs', 'kyc', 'leads', 'accounts']);

        // Non-blocking post-commit side effects so signup response returns immediately
        setImmediate(async () => {
            // Mark any matching incomplete Sign-Up Lead as converted so it no longer appears in Sign Up Leads tab
            try {
                await SignupLead.updateMany(
                    {
                        deleted_at: null,
                        is_converted: false,
                        $or: [
                            { email },
                            ...(cleanWhatsapp ? [{ phone: cleanWhatsapp }] : []),
                        ],
                    },
                    {
                        $set: {
                            is_converted: true,
                            signup_status: 'completed',
                            last_step_reached: 3,
                            completed_at: new Date(),
                            completed_account_id: account._id,
                        },
                    }
                );
                syncVersion.bump(['leads']);
            } catch (leadErr) {
                console.warn("[create_account] SignupLead conversion warning:", leadErr.message);
            }

            // Immediately sync any matching Lead Marketing lead -> Registered/Verified EPC
            try {
                const { syncLiveConversions } = require("../../../admin-panel/lead-marketing/services/leadAttribution.service");
                await syncLiveConversions({ force: true });
            } catch (lmSyncErr) {
                console.warn("[create_account] Lead Marketing conversion sync warning:", lmSyncErr.message);
            }

            // Recompute classification snapshot for already-verified EPCs (preserve pending signup's GST-derived Experienced/New label until Admin approval)
            if (gst_verification_status === "verified_admin" || gst_verification_status === "verified_automatic") {
                try {
                    const { classifyAndSyncAccount } = require("../../../admin-panel/services/epc.classification.service");
                    await classifyAndSyncAccount(account._id);
                } catch (clsErr) {
                    console.warn("[create_account] EPC classification sync warning:", clsErr.message);
                }
            }

            if (status === "pending") {
                try {
                    await sendAdminNotification({
                        title: "New EPC Approval Request",
                        message: `${company_name || name} (${email}) registered and is pending admin approval${finalGstin ? ` (GSTIN: ${finalGstin})` : ""}.`,
                        category: "epc",
                        priority: "high",
                        action_url: "/admin-panel/solar-shop/india/approve-new-epc",
                        metadata: {
                            account_id: account._id,
                            company_name: company_name || name,
                            email,
                            whatsapp: finalWhatsapp,
                            gstin: finalGstin || null,
                        },
                    });
                } catch (notifErr) {
                    console.warn("[create_account] Admin notification warning:", notifErr.message);
                }
            }

            // Note: Do NOT auto-promote to verified_automatic at signup;
            // EPCs remain pending until Admin explicitly approves & verifies GSTIN.
        });

        return res.json({
            success: true,
            status,
            message: status === "approved"
                ? "Account created successfully"
                : "Account verification pending for approval",
            user_id: account._id
        });

    } catch (error) {
        await session.abortTransaction();
        console.error("create_account error:", error);
        if (handleDuplicateKeyError(res, error)) return;
        return res.status(500).json({
            success: false,
            message: error.message || "Account creation failed"
        });
    } finally {
        session.endSession();
    }
};

const recordEpcStoreLogin = async (accountId, refreshToken = null, req = null) => {
    if (!accountId) return;
    const now = new Date();
    try {
        await EpcAccount.updateOne(
            { _id: accountId },
            { $set: { last_login_at: now, last_activity_at: now } }
        );
    } catch (actErr) {
        console.warn("EpcAccount login timestamp update notice:", actErr.message);
    }
    if (refreshToken) {
        try {
            await UserRefreshToken.create({
                user_id: accountId,
                token: refreshToken,
                expires_at: new Date(Date.now() + 3 * 60 * 60 * 1000),
                ip_address: req?.ip || null,
                user_agent: req?.headers?.["user-agent"] || null
            });
        } catch (tErr) {
            console.warn("UserRefreshToken insert notice:", tErr.message);
        }
    }
};

const issueEpcLoginSession = async (req, res, account, { includeAliases = false, message = "Login successful" } = {}) => {
    const sessionExp = Date.now() + 3 * 60 * 60 * 1000;
    const accessToken = sign_token(
        {
            account_id: account._id,
            company_id: account.company_id,
            session_exp: sessionExp,
            jti: Math.random().toString(36).substring(2) + Date.now()
        },
        { expiresIn: "3h" }
    );

    const refreshToken = sign_token(
        {
            account_id: account._id,
            company_id: account.company_id,
            session_exp: sessionExp,
            jti: Math.random().toString(36).substring(2) + (Date.now() + 1)
        },
        { expiresIn: "3h" }
    );

    setEpcAuthCookies(req, res, accessToken, refreshToken, includeAliases, account);

    const resId = account.onboarded_by_reseller_id || account.primary_reseller_id;
    const fetchReseller = async () => {
        if (!resId) return null;
        try {
            const { Reseller } = require('../../../admin-panel/models/india_solarshop_db');
            const resDoc = await Reseller.findById(resId).select('business_name email mobile commercial_mode').lean();
            if (!resDoc) return null;
            return {
                id: resDoc._id,
                business_name: resDoc.business_name,
                commercial_mode: resDoc.commercial_mode,
                email: resDoc.email,
                mobile: resDoc.mobile
            };
        } catch (rErr) {
            console.error("Reseller populate error in login:", rErr.message);
            return null;
        }
    };

    const [
        ,
        {
            primaryLocation,
            registeredStates,
            registeredDistricts,
            gstNumbers,
            gstCount,
            gstin: resolvedGstin,
            stateDoc,
            districtDoc
        },
        resellerData
    ] = await Promise.all([
        recordEpcStoreLogin(account._id, refreshToken, req),
        resolveEpcRegisteredGeoAndGst(account),
        fetchReseller()
    ]);

    return res.json({
        success: true,
        message,
        accessToken,
        refreshToken,
        account: {
            id: account._id,
            name: account.name,
            email: account.email,
            epc_type: account.epc_type || "New EPC",
            status: account.status || "approved",
            company_id: account.company_id,
            role: account.role || (account.parent_account_id ? "shopper" : "owner"),
            is_owner: !account.parent_account_id,
            parent_account_id: account.parent_account_id || null,
            permissions: Array.isArray(account.permissions) ? account.permissions : [],
            assigned_districts: Array.isArray(account.assigned_districts) ? account.assigned_districts : [],
            gstin: resolvedGstin,
            is_gstin_active: Boolean(account.is_gstin_active),
            gst_verification_status: account.gst_verification_status || "unverified",
            gstNumbers,
            gstCount,
            state_name: stateDoc ? stateDoc.name : account.state_name,
            district_name: districtDoc ? districtDoc.name : account.district_name,
            onboarding_source: account.onboarding_source || 'direct',
            reseller: resellerData,
            primaryLocation,
            registeredStates,
            registeredDistricts
        }
    });
};

// Direct 4-digit Security PIN login (no email or password required)
const login_pin = async (req, res) => {
    try {
        const rawPin = req.body?.pin ?? req.body?.security_pin ?? "";
        const cleanPin = String(rawPin).trim();

        if (!/^\d{4}$/.test(cleanPin)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid 4-digit Security PIN."
            });
        }

        const account = await EpcAccount.findOne({
            security_pin: cleanPin,
            deleted_at: null
        })
            .sort({ status: 1, last_login_at: -1, created_at: -1 })
            .lean();

        if (!account) {
            return res.status(401).json({
                success: false,
                message: "No EPC account found matching this 4-digit Security PIN. Please check your PIN or sign in with email & password."
            });
        }

        if (account.is_archived) {
            return res.status(403).json({
                success: false,
                message: "Your account is already in our system and is currently archived/inactive. You cannot use this account right now — please contact the Admin team."
            });
        }

        if (account.status !== "approved") {
            return res.status(403).json({
                success: false,
                message: `Account verification ${account.status}`
            });
        }

        return issueEpcLoginSession(req, res, account, {
            includeAliases: true,
            message: "Instant PIN login successful."
        });
    } catch (error) {
        console.error("login_pin error:", error);
        return res.status(500).json({
            success: false,
            message: "PIN login failed"
        });
    }
};

const login = async (req, res) => {
    try {
        let { email, whatsapp, password, pin } = req.body || {};

        // Route standalone PIN requests directly to PIN-only login
        if (pin && !email && !whatsapp && !password) {
            return login_pin(req, res);
        }

        email = email ? email.trim().toLowerCase() : null;
        whatsapp = whatsapp ? whatsapp.trim() : null;
        const cleanPassword = password !== undefined && password !== null ? String(password).trim() : "";

        if ((!email && !whatsapp) || !cleanPassword) {
            return res.status(400).json({
                success: false,
                message: "Email or WhatsApp number and password are required"
            });
        }

        const normalizedEmail = email ? email.trim().toLowerCase() : null;
        let account = null;
        if (normalizedEmail) {
            account = await EpcAccount.findOne({ email: normalizedEmail, deleted_at: null }).lean();
            if (!account) {
                const escaped = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                account = await EpcAccount.findOne({
                    email: new RegExp(`^${escaped}$`, 'i'),
                    deleted_at: null
                }).lean();
            }
        } else if (whatsapp) {
            const p10 = String(whatsapp).replace(/\D/g, '').slice(-10);
            const phoneCandidates = p10 ? [whatsapp, p10, `+91${p10}`, `91${p10}`] : [whatsapp];
            account = await EpcAccount.findOne({
                $or: [{ whatsapp: { $in: phoneCandidates } }, { registered_whatsapp: { $in: phoneCandidates } }],
                deleted_at: null
            }).lean();
        }

        if (!account) {
            return res.status(401).json({
                success: false,
                message: `Invalid ${email ? "Email" : "WhatsApp"} or account not found`
            });
        }

        if (account.is_archived) {
            return res.status(403).json({
                success: false,
                message: "Your account is already in our system and is currently archived/inactive. You cannot use this account right now — please contact the Admin team."
            });
        }

        const isMatch = account.password_hash
            ? await bcrypt.compare(cleanPassword, account.password_hash)
            : false;

        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid credentials"
            });
        }

        if (account.status !== "approved") {
            return res.status(403).json({
                success: false,
                message: `Account verification ${account.status}`
            });
        }

        return issueEpcLoginSession(req, res, account, {
            includeAliases: false,
            message: "Login successful"
        });
    } catch (error) {
        console.error("login error:", error);
        return res.status(500).json({
            success: false,
            message: "Login failed"
        });
    }
};

const refresh_token = async (req, res) => {
    try {
        const token = req.headers['x-refresh-token'] || req.body?.refreshToken || req.cookies?.epc_refresh_token || req.cookies?.refresh_token;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Refresh token missing"
            });
        }

        let decoded;
        try {
            decoded = decode_token(token);
        } catch (err) {
            return res.status(401).json({
                success: false,
                message: "Invalid refresh token"
            });
        }

        const storedToken = await UserRefreshToken.findOne({
            token: token,
            revoked_at: null,
            expires_at: { $gt: new Date() }
        });

        if (!storedToken) {
            return res.status(401).json({
                success: false,
                message: "Refresh token expired or revoked"
            });
        }

        const { account_id, company_id } = decoded;
        const sessionExp = decoded.session_exp || (decoded.exp ? decoded.exp * 1000 : Date.now() + 3 * 60 * 60 * 1000);
        const remainingMs = sessionExp - Date.now();
        if (remainingMs <= 0) {
            await UserRefreshToken.updateOne({ _id: storedToken._id }, { revoked_at: new Date() });
            return res.status(401).json({
                success: false,
                message: "Your 3-hour session has expired. Please log in again."
            });
        }
        const remainingSec = Math.max(1, Math.floor(remainingMs / 1000));

        // 🔄 ROTATE TOKEN (strictly capped at original 3h login deadline)
        const newRefreshToken = sign_token(
            { account_id, company_id, session_exp: sessionExp },
            { expiresIn: remainingSec }
        );

        await UserRefreshToken.updateOne(
            { _id: storedToken._id },
            { revoked_at: new Date() }
        );

        await UserRefreshToken.create({
            user_id: account_id,
            token: newRefreshToken,
            expires_at: new Date(sessionExp)
        });

        await recordEpcStoreLogin(account_id);

        const newAccessToken = sign_token(
            { account_id, company_id, session_exp: sessionExp },
            { expiresIn: remainingSec }
        );

        setEpcAuthCookies(req, res, newAccessToken, newRefreshToken, false);

        return res.json({
            success: true,
            message: "Token refreshed",
            accessToken: newAccessToken,
            refreshToken: newRefreshToken
        });

    } catch (error) {
        console.error("refresh error:", error);
        return res.status(500).json({
            success: false,
            message: "Refresh failed"
        });
    }
};

const logout = async (req, res) => {
    try {
        const token = req.cookies?.epc_refresh_token || req.headers['x-refresh-token'] || req.body?.refreshToken || req.cookies?.refresh_token;

        if (token) {
            await UserRefreshToken.updateOne(
                { token: token },
                { revoked_at: new Date() }
            );
        }

        const clearOpts = buildClearCookieOptions(req);
        res.clearCookie("epc_access_token", clearOpts);
        res.clearCookie("epc_refresh_token", clearOpts);
        res.clearCookie("refresh_token", clearOpts);
        res.clearCookie("access_token", clearOpts);
        res.clearCookie("token", clearOpts);
        res.clearCookie("refreshToken", clearOpts);
        clearKnownUserCookie(req, res);

        return res.json({
            success: true,
            message: "Logged out"
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Logout failed"
        });
    }
};

const send_forgot_password_otp = async (req, res) => {
    try {
        let { email, whatsapp } = req.body;

        if (!email && !whatsapp) {
            return res.status(400).json({
                success: false,
                message: "Email or WhatsApp required"
            });
        }

        email = email ? email.trim().toLowerCase() : null;
        whatsapp = whatsapp ? whatsapp.trim() : null;

        // ✅ Find user
        const filter = email ? { email: email.toLowerCase() } : { whatsapp: whatsapp };
        const user = await EpcAccount.findOne({
            ...filter,
            deleted_at: null
        }).lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Account not found"
            });
        }

        // 🔥 Get OTP
        let otpVal;
        if (email) {
            otpVal = await sendOTP(email);
        } else if (whatsapp) {
            const cleanMobile = String(whatsapp).replace(/\D/g, '').slice(-10);
            const genOtp = Math.floor(100000 + Math.random() * 900000).toString();
            try {
                await yourbulksms.sendOTP('91', cleanMobile, genOtp);
                otpVal = genOtp;
                console.log(`[FORGOT PASSWORD OTP] Dispatched SMS to +91 ${cleanMobile}`);
            } catch (smsErr) {
                console.warn('[FORGOT PASSWORD OTP] YourBulkSMS dispatch note:', smsErr.message);
            }
            try {
                await sendWhatsAppOTP(cleanMobile, genOtp);
                otpVal = genOtp;
                console.log(`[FORGOT PASSWORD OTP] Dispatched WhatsApp to +91 ${cleanMobile}`);
            } catch (waErr) {
                console.warn('[FORGOT PASSWORD OTP] WhatsApp optional dispatch note:', waErr.message);
            }
            if (!otpVal) otpVal = genOtp;
        }

        if (!otpVal) {
            return res.status(500).json({
                success: false,
                message: "Failed to generate OTP"
            });
        }

        const hashedOtp = await bcrypt.hash(otpVal.toString(), 10);
        const expiresAt = new Date(Date.now() + 3 * 60 * 1000);

        // 🔥 Store OTP
        await Otp.create({
            otp: hashedOtp,
            channel: email ? "email" : "whatsapp",
            target: email || whatsapp,
            user_id: user._id,
            reference_type: 'forgot_password',
            ip_address: req.ip,
            expires_at: expiresAt
        });

        return res.json({
            success: true,
            message: "OTP sent"
        });

    } catch (err) {
        console.error("Forgot Password OTP Error:", err);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

const verify_forgot_password_otp = async (req, res) => {
    try {
        const { email, whatsapp, otp } = req.body;

        if (!otp || (!email && !whatsapp)) {
            return res.status(400).json({
                success: false,
                message: "Missing fields"
            });
        }

        const target = email ? email.toLowerCase() : whatsapp;

        const record = await Otp.findOne({
            target: target,
            reference_type: 'forgot_password',
            verified_at: null,
            expires_at: { $gt: new Date() }
        }).sort({ _id: -1 });

        if (!record) {
            return res.status(400).json({
                success: false,
                message: "Invalid or expired OTP"
            });
        }

        const isValid = await bcrypt.compare(otp, record.otp);
        if (!isValid) {
            // Logic for tries can be added here if schema has it, 
            // but user said don't change logic and SQL had it.
            // My schema didn't have 'tries' yet, let's keep it simple or update schema.
            return res.status(400).json({
                success: false,
                message: "Invalid OTP"
            });
        }

        // ✅ Mark OTP verified
        await Otp.updateOne({ _id: record._id }, { verified_at: new Date() });

        // 🔥 Generate reset token (JWT)
        const resetToken = sign_token(
            {
                user_id: record.user_id,
                type: "forgot_password"
            },
            { expiresIn: "10m" }
        );

        res.cookie("forgot_password_token", resetToken, buildCookieOptions(req, 10 * 60 * 1000));

        return res.json({
            success: true,
            message: "OTP verified. You can reset password now."
        });

    } catch (err) {
        console.error(err);
        return res.status(500).json({ success: false });
    }
};

const reset_password = async (req, res) => {
    try {
        const { newPassword } = req.body;
        const token = req.cookies?.forgot_password_token;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized or token expired"
            });
        }

        let decoded;
        try {
            decoded = decode_token(token);
        } catch (err) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        if (decoded.type !== "forgot_password") {
            return res.status(403).json({
                success: false,
                message: "Invalid token type"
            });
        }

        if (!newPassword) {
            return res.status(400).json({
                success: false,
                message: "New password required"
            });
        }

        const hash = await bcrypt.hash(newPassword, 10);
        await EpcAccount.updateOne(
            { _id: decoded.user_id },
            { password_hash: hash }
        );

        res.clearCookie("forgot_password_token", buildClearCookieOptions(req));

        return res.json({
            success: true,
            message: "Password reset successful"
        });

    } catch (err) {
        console.error(err);
        return res.status(500).json({ success: false });
    }
};

const get_me = async (req, res) => {
    try {
        let token = req.cookies?.epc_access_token || req.cookies?.access_token;
        if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized - No token"
            });
        }

        let decoded;
        try {
            decoded = decode_token(token);
        } catch (err) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        const user = await EpcAccount.findOne({
            _id: decoded.account_id,
            deleted_at: null
        }).lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Account not found"
            });
        }

        // 🚫 STATUS CHECK
        if (user.status === "pending") {
            return res.status(403).json({
                success: false,
                status: "pending",
                message: "Account under verification"
            });
        }

        if (user.status === "rejected") {
            return res.status(403).json({
                success: false,
                status: "rejected",
                message: "Account rejected"
            });
        }

        const {
            primaryLocation,
            registeredStates,
            registeredDistricts,
            gstNumbers,
            gstCount,
            gstin: resolvedGstin,
            stateDoc,
            districtDoc
        } = await resolveEpcRegisteredGeoAndGst(user);

        let resellerData = null;
        if (user.onboarded_by_reseller_id) {
            try {
                const { Reseller } = require('../../../admin-panel/models/india_solarshop_db');
                const resDoc = await Reseller.findById(user.onboarded_by_reseller_id).select('business_name email mobile commercial_mode').lean();
                if (resDoc) {
                    resellerData = {
                        id: resDoc._id,
                        business_name: resDoc.business_name,
                        commercial_mode: resDoc.commercial_mode,
                        email: resDoc.email,
                        mobile: resDoc.mobile
                    };
                }
            } catch (rErr) {
                console.error("Reseller populate error in get_me:", rErr.message);
            }
        }

        let pendingGstCount = 0;
        if (user.company_id) {
            pendingGstCount = await EpcCompanyGst.countDocuments({
                company_id: user.company_id,
                verification_status: 'pending_admin',
                deleted_at: null
            }).catch(() => 0);
        }
        const hasPendingGst = pendingGstCount > 0 || user.gst_verification_status === 'pending_admin';

        // ✅ SUCCESS
        return res.json({
            success: true,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                epc_type: user.epc_type || 'New EPC',
                status: user.status || 'approved',
                whatsapp: user.whatsapp,
                company_id: user.company_id,
                role: user.role || (user.parent_account_id ? 'shopper' : 'owner'),
                is_owner: !user.parent_account_id,
                parent_account_id: user.parent_account_id || null,
                permissions: Array.isArray(user.permissions) ? user.permissions : [],
                assigned_districts: Array.isArray(user.assigned_districts) ? user.assigned_districts : [],
                gstin: resolvedGstin,
                is_gstin_active: Boolean(user.is_gstin_active),
                gst_verification_status: user.gst_verification_status || 'unverified',
                pending_gst_count: pendingGstCount,
                has_pending_gst: hasPendingGst,
                gstNumbers,
                gstCount,
                state_name: stateDoc ? stateDoc.name : user.state_name,
                district_name: districtDoc ? districtDoc.name : user.district_name,
                onboarding_source: user.onboarding_source || 'direct',
                reseller: resellerData,
                primaryLocation,
                registeredStates,
                registeredDistricts
            }
        });

    } catch (error) {
        console.error("get_me error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// --- Real EPC Email OTP Store ---
const epcOtpMemoryStore = new Map();
const pinResetOtpStore = new Map();

const send_epc_email_otp = async (req, res) => {
    try {
        const { email, company_name } = req.body;
        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Email is required"
            });
        }

        const targetEmail = email.trim().toLowerCase();
        const companyName = company_name || "EPC Company";

        // Generate 4-digit OTP
        const generatedOtp = Math.floor(1000 + Math.random() * 9000).toString();
        const expiresAt = Date.now() + 5 * 60 * 1000; // Valid for 5 minutes

        epcOtpMemoryStore.set(targetEmail, {
            otp: generatedOtp,
            expiresAt,
            companyName
        });

        // Send real email using sendOTP util
        await sendOTP(
            targetEmail,
            "EPC Account Login Verification Code",
            `Your 4-digit verification code to log in as <strong>${companyName}</strong> is:`,
            companyName,
            generatedOtp
        );

        console.log(`[EPC OTP EMAIL] Sent real OTP ${generatedOtp} to ${targetEmail} for company "${companyName}"`);

        return res.status(200).json({
            success: true,
            message: `OTP sent successfully to registered Email: ${targetEmail}`,
            otp: process.env.NODE_ENV === 'development' ? generatedOtp : undefined
        });

    } catch (error) {
        console.error("send_epc_email_otp error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to send OTP email: " + (error.message || error)
        });
    }
};

const verify_epc_email_otp = async (req, res) => {
    try {
        const { email, otp } = req.body;
        if (!email || !otp) {
            return res.status(400).json({
                success: false,
                message: "Email and OTP code are required"
            });
        }

        const targetEmail = email.trim().toLowerCase();
        const enteredOtp = otp.toString().trim();

        const record = epcOtpMemoryStore.get(targetEmail);
        if (!record) {
            return res.status(400).json({
                success: false,
                message: "OTP expired or not found. Please click 'Resend Email OTP'."
            });
        }

        if (Date.now() > record.expiresAt) {
            epcOtpMemoryStore.delete(targetEmail);
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new OTP code."
            });
        }

        if (record.otp !== enteredOtp) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code. Please check your email for the correct code."
            });
        }

        // Verified successfully! Clean store.
        epcOtpMemoryStore.delete(targetEmail);
        return res.status(200).json({
            success: true,
            message: "OTP verified successfully!"
        });

    } catch (error) {
        console.error("verify_epc_email_otp error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * 📧 Send PIN Reset OTP to Registered Email via Brevo API
 * POST /api/india/v1/auth/reset-pin/send-otp
 */
const send_reset_pin_otp = async (req, res) => {
    try {
        const { identifier } = req.body;
        if (!identifier || !String(identifier).trim()) {
            return res.status(400).json({
                success: false,
                message: "Registered Email or 10-Digit Mobile Number is required"
            });
        }

        const cleanId = String(identifier).trim();
        const isEmail = cleanId.includes("@");
        const filter = isEmail
            ? { email: cleanId.toLowerCase(), deleted_at: null }
            : { whatsapp: cleanId.replace(/\D/g, "").slice(-10), deleted_at: null };

        let account = await EpcAccount.findOne(filter);
        if (!account) {
            account = await EpcAccount.findOne({
                $or: [
                    { email: cleanId.toLowerCase() },
                    { whatsapp: { $regex: cleanId.slice(-10) } },
                    { phone: { $regex: cleanId.slice(-10) } },
                    { mobile: { $regex: cleanId.slice(-10) } },
                ],
                deleted_at: null
            });
        }

        let companyName = "Solar EPC Partner";
        let targetEmail = null;

        if (account) {
            companyName = account.name || "Solar EPC Partner";
            targetEmail = account.email ? account.email.trim().toLowerCase() : null;
        } else if (isEmail) {
            const epcCompany = await EpcCompany.findOne({
                email: cleanId.toLowerCase(),
                deleted_at: null
            }).lean();
            if (epcCompany) {
                companyName = epcCompany.name || epcCompany.legal_name || "Solar EPC Contractor";
                targetEmail = epcCompany.email.trim().toLowerCase();
            }
        }

        if (!targetEmail) {
            return res.status(404).json({
                success: false,
                message: "No registered EPC account found with this Email or Mobile Number. Please verify and try again."
            });
        }

        // Generate 6-digit secure OTP code
        const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

        pinResetOtpStore.set(targetEmail, {
            otp: generatedOtp,
            expiresAt,
            companyName,
            identifier: cleanId
        });
        pinResetOtpStore.set(cleanId.toLowerCase(), {
            otp: generatedOtp,
            expiresAt,
            companyName,
            targetEmail
        });

        // Send OTP using Brevo API
        const mailResult = await sendPinResetOtpEmail(targetEmail, generatedOtp, companyName);
        console.log(`[PIN RESET OTP] Dispatched OTP ${generatedOtp} via Brevo to ${targetEmail} (Provider: ${mailResult.provider})`);

        // Mask email for user privacy (e.g. ra***@gmail.com)
        const parts = targetEmail.split("@");
        const maskedLocal = parts[0].length > 2 ? parts[0].slice(0, 2) + "***" : parts[0] + "***";
        const maskedEmail = `${maskedLocal}@${parts[1]}`;

        return res.json({
            success: true,
            message: `OTP sent successfully to registered email: ${maskedEmail}`,
            masked_email: maskedEmail,
            target_email: targetEmail,
            provider: mailResult.provider,
            otp: process.env.NODE_ENV === 'development' ? generatedOtp : undefined
        });

    } catch (err) {
        console.error("send_reset_pin_otp error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to send OTP: " + (err.message || err)
        });
    }
};

/**
 * 🔒 Verify PIN Reset OTP
 * POST /api/india/v1/auth/reset-pin/verify-otp
 */
const verify_reset_pin_otp = async (req, res) => {
    try {
        const { identifier, otp } = req.body;
        if (!identifier || !otp) {
            return res.status(400).json({
                success: false,
                message: "Identifier and OTP code are required"
            });
        }

        const cleanId = String(identifier).trim().toLowerCase();
        const cleanOtp = String(otp).trim();

        const record = pinResetOtpStore.get(cleanId);
        if (!record) {
            return res.status(400).json({
                success: false,
                message: "OTP expired or not requested. Please click 'Send OTP' first."
            });
        }

        if (Date.now() > record.expiresAt) {
            pinResetOtpStore.delete(cleanId);
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new OTP code."
            });
        }

        if (record.otp !== cleanOtp) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code entered. Please check your registered email."
            });
        }

        return res.json({
            success: true,
            message: "OTP verified successfully! You can now set your new 4-digit PIN."
        });

    } catch (err) {
        console.error("verify_reset_pin_otp error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to verify OTP"
        });
    }
};

/**
 * 🔒 Reset 4-Digit Security PIN (Protected by OTP)
 * POST /api/india/v1/auth/reset-pin
 */
const reset_pin = async (req, res) => {
    try {
        const { identifier, otp, pin, confirm_pin } = req.body;
        if (!identifier || !pin) {
            return res.status(400).json({
                success: false,
                message: "Identifier (Email/Phone) and 4-digit Security PIN are required"
            });
        }

        if (!otp) {
            return res.status(400).json({
                success: false,
                message: "Email verification OTP is required to reset PIN. Please click 'Send OTP' and enter the code."
            });
        }

        const cleanPin = String(pin).trim();
        if (!/^\d{4}$/.test(cleanPin)) {
            return res.status(400).json({
                success: false,
                message: "PIN must be exactly 4 numeric digits (e.g. 1234)"
            });
        }

        if (confirm_pin && String(confirm_pin).trim() !== cleanPin) {
            return res.status(400).json({
                success: false,
                message: "PIN and Confirm PIN do not match"
            });
        }

        const cleanId = String(identifier).trim();
        const cleanOtp = String(otp).trim();
        const isEmail = cleanId.includes("@");
        const filter = isEmail
            ? { email: cleanId.toLowerCase(), deleted_at: null }
            : { whatsapp: cleanId.replace(/\D/g, "").slice(-10), deleted_at: null };

        let account = await EpcAccount.findOne(filter);
        if (!account) {
            account = await EpcAccount.findOne({
                $or: [
                    { email: cleanId.toLowerCase() },
                    { whatsapp: { $regex: cleanId.slice(-10) } },
                    { phone: { $regex: cleanId.slice(-10) } },
                    { mobile: { $regex: cleanId.slice(-10) } },
                ],
                deleted_at: null
            });
        }

        if (!account) {
            return res.status(404).json({
                success: false,
                message: "No registered EPC account found with this Email or Mobile Number"
            });
        }

        // 🔐 Validate OTP
        const record = pinResetOtpStore.get(cleanId.toLowerCase()) ||
            (account.email && pinResetOtpStore.get(account.email.toLowerCase()));
        if (!record) {
            return res.status(400).json({
                success: false,
                message: "OTP expired or not requested. Please click 'Send OTP' first."
            });
        }
        if (Date.now() > record.expiresAt) {
            pinResetOtpStore.delete(cleanId.toLowerCase());
            if (account.email) pinResetOtpStore.delete(account.email.toLowerCase());
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new OTP code."
            });
        }
        if (record.otp !== cleanOtp) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code entered. Please check your registered email."
            });
        }

        const hash = await bcrypt.hash(cleanPin, 10);
        await EpcAccount.updateOne(
            { _id: account._id },
            { $set: { security_pin: cleanPin, password_hash: hash } }
        );

        // Clear OTP after successful reset
        pinResetOtpStore.delete(cleanId.toLowerCase());
        if (account.email) pinResetOtpStore.delete(account.email.toLowerCase());

        return res.json({
            success: true,
            message: "4-Digit Security PIN reset successfully! You can now sign in using your new PIN."
        });
    } catch (err) {
        console.error("reset_pin error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to reset PIN",
            error: err.message
        });
    }
};

const verifyGstIpHits = new Map();
const VERIFY_GST_WINDOW_MS = 10 * 60 * 1000;
const VERIFY_GST_MAX_PER_IP = 10;

const verify_gstin = async (req, res) => {
    try {
        const rawFwd = req.headers?.['x-forwarded-for'];
        const clientIp = String((rawFwd && typeof rawFwd === 'string' ? rawFwd.split(',')[0].trim() : (req.ip || req.connection?.remoteAddress || 'unknown'))).replace(/^::ffff:/, '').trim() || 'unknown';
        const now = Date.now();
        if (verifyGstIpHits.size > 2000) {
            for (const [k, entry] of verifyGstIpHits.entries()) {
                if (now - entry.start > VERIFY_GST_WINDOW_MS) verifyGstIpHits.delete(k);
            }
        }
        const hit = verifyGstIpHits.get(clientIp);
        if (!hit || now - hit.start > VERIFY_GST_WINDOW_MS) {
            verifyGstIpHits.set(clientIp, { start: now, count: 1 });
        } else if (hit.count >= VERIFY_GST_MAX_PER_IP) {
            return res.status(429).json({
                success: false,
                is_valid: false,
                message: "Too many GSTIN verification attempts. Please wait a few minutes and try again."
            });
        } else {
            hit.count += 1;
        }

        const gstin = (req.body.gstin || req.query.gstin || '').trim().toUpperCase();
        if (!gstin) {
            return res.status(400).json({ success: false, message: "GSTIN is required" });
        }

        const dupMessage = await findDuplicateEpcAccount({ gstin });
        if (dupMessage) {
            return res.status(409).json({
                success: false,
                is_valid: false,
                already_registered: true,
                message: dupMessage
            });
        }

        const result = await performGstVerification({
            gstin,
            entity_type: 'epc_buyer',
            verified_by: 'epc_signup'
        });

        const { classifyEpcFromGstDate } = require("../../../admin-panel/utils/gst.providers/quickekyc.provider");
        let experiencedMinDays = 365;
        try {
            const clsService = require("../../../admin-panel/services/epc.classification.service");
            const ruleCfg = await clsService.getActiveRuleConfig();
            if (ruleCfg?.experiencedMinDays) experiencedMinDays = ruleCfg.experiencedMinDays;
        } catch (_) {}
        const expCls = classifyEpcFromGstDate(
            result?.registration_date || result?.date_of_registration || null,
            experiencedMinDays
        );

        // Security: redact raw_response, hashes, suffixes, and CA email; expose clean 10-digit registered_mobile only on valid GSTIN for signup autofill (rate-limited above)
        const {
            raw_response: _rawRedacted,
            registered_mobile_hash: _hashRedacted,
            registered_mobile_suffix: _suffixRedacted,
            registered_mobile_last3: _last3Redacted,
            registered_mobile_masked: _maskedRedacted,
            registered_mobile_clean: _cleanRedacted,
            email_id: _emailRedacted,
            ...safeResult
        } = result || {};
        const isValidGst = Boolean(safeResult.is_valid);
        return res.json({
            success: isValidGst,
            is_valid: isValidGst,
            data: {
                ...safeResult,
                has_registered_mobile: Boolean(result?.has_registered_mobile),
                registered_mobile: (isValidGst && _cleanRedacted) ? _cleanRedacted : null,
                registered_mobile_last3: (isValidGst && _last3Redacted) ? _last3Redacted : null,
                date_of_registration: isValidGst ? expCls.date_of_registration_iso : null,
                gst_age_days: isValidGst ? expCls.gst_age_days : null,
                gst_age_years: isValidGst ? expCls.gst_age_years : null,
                verified_epc_subtype: isValidGst ? expCls.verified_epc_subtype : null,
                epc_experience_label: isValidGst ? expCls.epc_experience_label : null,
            }
        });
    } catch (err) {
        console.error("verify_gstin error:", err);
        return res.status(500).json({ success: false, message: err.message || "Failed to verify GSTIN" });
    }
};

module.exports = {
    reset_pin,
    send_reset_pin_otp,
    verify_reset_pin_otp,
    get_epcs_by_state,
    send_signup_otp,
    verify_signup_otp,
    resend_signup_otp,
    create_account,
    login,
    login_pin,
    refresh_token,
    logout,
    send_forgot_password_otp,
    verify_forgot_password_otp,
    reset_password,
    get_me,
    send_epc_email_otp,
    verify_epc_email_otp,
    verify_gstin
};