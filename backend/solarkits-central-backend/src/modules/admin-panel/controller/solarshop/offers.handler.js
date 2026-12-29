const mongoose = require('mongoose');
const { OfferMaster, EpcAccount, EpcOrder, FranchiseeCluster, WarehouseComboKit, ComboKitVariant, SolarShopSettings } = require('../../models/india_solarshop_db');
const Cart = require('../../../solarshop-india/models/india_solarshop_db/cart.schema');
const SolarShopEpcAccount = require('../../../solarshop-india/models/india_solarshop_db/epc_accounts.schema');
const EpcProfileCompletionConfig = require('../../models/india_solarshop_db/epc_profile_completion_config.schema');
const {
  getProfileCompletionSteps,
  evaluateEpcProfileCompletion,
  isValidGstinValue
} = require('../../services/epc.profile.completion.service');
const MarketingCampaign = require('../../marketing/models/MarketingCampaign.schema');
const syncVersion = require('../../../../utils/syncVersion.util');

const PROFILE_COMPLETION_OFFER_TYPES = ['profile_completion_coupon', 'welcome_coupon'];
const isProfileCompletionOffer = (type) => PROFILE_COMPLETION_OFFER_TYPES.includes(type);

const DEFAULT_PARTICULAR_EPC_RULE = { mode: 'exact', order_count: 0 };

const normalizeParticularEpcRule = (raw) => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PARTICULAR_EPC_RULE };
  const mode = ['exact', 'up_to', 'all'].includes(raw.mode) ? raw.mode : 'exact';
  const parsedCount = Number(raw.order_count);
  const order_count = Number.isFinite(parsedCount) && parsedCount >= 0 ? Math.floor(parsedCount) : 0;
  return { mode, order_count };
};

const matchesParticularEpcRule = (epcOrderCount, rule) => {
  const count = Number(epcOrderCount || 0);
  if (!rule || rule.mode === 'all') return true;
  if (rule.mode === 'up_to') return count <= Number(rule.order_count || 0);
  return count === Number(rule.order_count || 0);
};

const getActiveParticularEpcRule = async () => {
  if (!SolarShopSettings) return { ...DEFAULT_PARTICULAR_EPC_RULE };
  const settings = await SolarShopSettings.findOne().select('particular_epc_offer_rule').lean().catch(() => null);
  return normalizeParticularEpcRule(settings?.particular_epc_offer_rule);
};

const sanitizeNotificationSettings = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const validChannels = ['whatsapp', 'email', 'platform_profile'];
  const channels = Array.isArray(raw.channels)
    ? Array.from(new Set(raw.channels.filter((c) => validChannels.includes(c))))
    : [];
  const expiryDays = Array.isArray(raw.expiry_alert_days_before)
    ? Array.from(new Set(raw.expiry_alert_days_before.map((d) => Number(d)).filter((d) => Number.isFinite(d) && d >= 0)))
    : [];
  return {
    enabled: Boolean(raw.enabled),
    channels,
    repeat_interval_days: Math.max(1, Number(raw.repeat_interval_days) || 3),
    expiry_alert_days_before: expiryDays,
    custom_message: String(raw.custom_message || '').trim(),
  };
};

const computeEffectiveStatus = (offer) => {
  if (!offer) return 'disabled';
  if (offer.status === 'draft') return 'draft';
  if (offer.status === 'disabled' || offer.is_active === false) return 'disabled';
  const now = new Date();
  if (offer.start_date && new Date(offer.start_date) > now) return 'scheduled';
  if (offer.end_date && new Date(offer.end_date) < now) return 'expired';
  return 'active';
};

const computeClaimStatus = (offer, epcId = null) => {
  const eff = computeEffectiveStatus(offer);
  const epcIdStr = epcId ? String(epcId) : null;
  const claims = Array.isArray(offer?.claim_history) ? offer.claim_history : [];
  const accepts = Array.isArray(offer?.accepted_history) ? offer.accepted_history : [];
  const redeemedIds = Array.isArray(offer?.redeemed_epc_ids) ? offer.redeemed_epc_ids.map(String) : [];

  const matchingClaims = epcIdStr ? claims.filter((ch) => String(ch.epc_id) === epcIdStr) : claims;
  const latestClaim = matchingClaims.length > 0 ? matchingClaims[matchingClaims.length - 1] : null;
  const matchingAccepts = epcIdStr ? accepts.filter((ah) => String(ah.epc_id) === epcIdStr) : accepts;
  const latestAccept = matchingAccepts.length > 0 ? matchingAccepts[matchingAccepts.length - 1] : null;

  const isClaimed = epcIdStr
    ? (Boolean(latestClaim) || redeemedIds.includes(epcIdStr))
    : (Boolean(latestClaim) || Number(offer?.total_used_count || 0) > 0 || redeemedIds.length > 0);

  const claimStatus = isClaimed
    ? 'claimed'
    : eff === 'expired'
    ? 'expired'
    : eff === 'disabled'
    ? 'disabled'
    : latestAccept
    ? 'accepted'
    : 'sent';

  return {
    effective_status: eff,
    claim_status: claimStatus,
    is_claimed: isClaimed,
    is_accepted: Boolean(latestAccept),
    accepted_at: latestAccept?.accepted_at || null,
    claimed_at: latestClaim?.claimed_at || null,
    claimed_order_number: latestClaim?.order_number || null
  };
};

const DEFAULT_PERSONAL_OFFER_CHANNELS = ['email', 'whatsapp', 'platform_profile'];

const normalizePersonalOfferChannels = (rawChannels) => {
  if (!Array.isArray(rawChannels)) return [...DEFAULT_PERSONAL_OFFER_CHANNELS];
  const valid = new Set(['email', 'whatsapp', 'platform_profile']);
  return Array.from(new Set(rawChannels.filter((c) => valid.has(c))));
};

const dispatchPersonalOfferNotifications = async ({
  offer,
  epcId,
  leadId = null,
  targetPhone = '',
  targetEmail = '',
  recipientName = '',
  send_channels
}) => {
  const channels = normalizePersonalOfferChannels(send_channels);
  const code = offer.coupon_code;
  const endDate = offer.end_date ? new Date(offer.end_date) : new Date(Date.now() + 7 * 86400000);
  const discLabel = offer.discount_type === 'percent'
    ? `${offer.discount_value}% OFF`
    : `₹${Number(offer.discount_value || 0).toLocaleString('en-IN')} OFF`;
  const whatsappText = `Your selected SOLARKITS products are waiting in your cart. We have a special offer available for your selected kit. Use coupon code ${code} before ${endDate.toLocaleDateString('en-IN')} to avail the eligible discount. Visit your SOLARKITS Store to complete your order.`;

  const deliveryStatus = {
    whatsapp: { sent: false, reason: 'not_selected' },
    email: { sent: false, reason: 'not_selected' },
    platform_profile: { sent: false, reason: 'not_selected' }
  };

  if (channels.includes('platform_profile') && epcId) {
    try {
      const EpcNotification = require('../../models/india_solarshop_db/epc_notifications.schema');
      await EpcNotification.create({
        epc_id: epcId,
        title: `Special Offer Unlocked: ${code}`,
        message: whatsappText,
        type: 'personal_cart_offer',
        category: 'general',
        priority: 'high',
        action_label: 'Apply & Checkout',
        action_path: `/checkout?coupon=${code}`,
        metadata: { lead_id: leadId || offer.source_lead_id || null, offer_id: offer._id, coupon_code: code }
      });
      deliveryStatus.platform_profile = { sent: true };
    } catch (notifErr) {
      console.error('Personal offer in-app notification error:', notifErr.message);
      deliveryStatus.platform_profile = { sent: false, reason: notifErr.message || 'notification_failed' };
    }
  }

  if (channels.includes('whatsapp')) {
    if (targetPhone) {
      const { sendWhatsAppMessage } = require('../../../solarshop-india/utils/whatsapp');
      deliveryStatus.whatsapp = await sendWhatsAppMessage(targetPhone, whatsappText)
        .catch((e) => ({ sent: false, reason: e.message }));
    } else {
      deliveryStatus.whatsapp = { sent: false, reason: 'no_phone_on_lead' };
    }
  }

  if (channels.includes('email')) {
    if (targetEmail) {
      try {
        const { createSmtpTransporter, getOtpFromHeader } = require('../../../../utils/smtpTransporter');
        const transporter = createSmtpTransporter();
        await transporter.sendMail({
          from: getOtpFromHeader('SolarKits Offers'),
          to: targetEmail,
          subject: `Special Personal Solar Offer Unlocked: ${code} (${discLabel})`,
          text: whatsappText,
          html: `
            <div style="font-family: 'Segoe UI', sans-serif; background:#f8fafc; padding:24px; color:#0f172a;">
              <div style="max-width:540px; margin:0 auto; background:#fff; border-radius:14px; border:1px solid #e2e8f0; overflow:hidden;">
                <div style="background:#1e3a8a; color:#fff; padding:20px 24px;">
                  <h2 style="margin:0; font-size:20px;">SolarKits — Exclusive EPC Offer</h2>
                  <p style="margin:4px 0 0; font-size:12px; color:#cbd5e1;">Personalized discount for ${recipientName || 'your account'}</p>
                </div>
                <div style="padding:24px;">
                  <p style="font-size:14px; line-height:1.6;">${whatsappText}</p>
                  <div style="margin:18px 0; padding:14px; border-radius:10px; background:#eff6ff; border:1px dashed #3b82f6; text-align:center;">
                    <div style="font-size:11px; color:#475569; text-transform:uppercase; font-weight:700;">Your Personal Coupon Code</div>
                    <div style="font-size:26px; font-weight:900; color:#1d4ed8; letter-spacing:3px; margin-top:4px;">${code}</div>
                    <div style="font-size:12px; color:#059669; font-weight:700; margin-top:4px;">${discLabel} • Valid till ${endDate.toLocaleDateString('en-IN')}</div>
                  </div>
                </div>
              </div>
            </div>`
        });
        deliveryStatus.email = { sent: true, email: targetEmail };
      } catch (mailErr) {
        console.error('Personal offer email error:', mailErr.message);
        deliveryStatus.email = { sent: false, reason: mailErr.message || 'smtp_failed' };
      }
    } else {
      deliveryStatus.email = { sent: false, reason: 'no_email_on_lead' };
    }
  }

  return { whatsappText, deliveryStatus, channels };
};

const evaluateCouponEligibility = async ({
  coupon_code,
  epc_id = null,
  customer_email = null,
  cluster_id = null,
  state_id = null,
  warehouse_id = null,
  order_subtotal = 0,
  total_qty = 1,
  kit_ids = [],
  variant_ids = [],
  kit_types = [],
  capacities = [],
  is_trial_kit = false,
  order_type = null,
  items = [],
  campaign_id = null,
  allow_campaign_coupon = false
}) => {
  const isTrialRequest =
    Boolean(is_trial_kit) ||
    String(order_type || '').toLowerCase().includes('trial') ||
    (Array.isArray(items) && items.some((it) => Boolean(it?.is_trial_kit) || String(it?.order_type || '').toLowerCase().includes('trial')));
  if (isTrialRequest) {
    return { valid: false, statusCode: 400, message: 'Coupons are not applicable on Trial Kit orders.' };
  }

  const normalizedCode = String(coupon_code || '').trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, statusCode: 400, message: 'Please enter a coupon code.' };
  }

  const offer = await OfferMaster.findOne({
    coupon_code: normalizedCode,
    deleted_at: null
  }).lean();

  if (!offer) {
    return { valid: false, statusCode: 404, message: `Coupon "${normalizedCode}" does not exist.` };
  }

  const effectiveStatus = computeEffectiveStatus(offer);
  if (effectiveStatus === 'disabled' || effectiveStatus === 'draft') {
    return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is currently inactive or disabled.` };
  }
  if (effectiveStatus === 'scheduled') {
    return {
      valid: false,
      statusCode: 400,
      message: `Coupon "${normalizedCode}" will be active from ${new Date(offer.start_date).toLocaleString()}.`
    };
  }
  if (effectiveStatus === 'expired') {
    return {
      valid: false,
      statusCode: 400,
      message: `Coupon "${normalizedCode}" expired on ${new Date(offer.end_date).toLocaleDateString()}.`
    };
  }

  // Campaign-only coupon isolation: Lead Marketing & EPC Marketing coupons cannot be redeemed directly on the main store
  const isCampaignRestricted =
    offer.is_campaign_only === true ||
    ['lead_marketing', 'epc_marketing'].includes(String(offer.source_panel || ''));
  if (isCampaignRestricted && !allow_campaign_coupon) {
    let validCampaignMatch = false;
    if (campaign_id && mongoose.Types.ObjectId.isValid(String(campaign_id))) {
      if (offer.campaign_id && String(offer.campaign_id) === String(campaign_id)) {
        validCampaignMatch = true;
      } else {
        try {
          if (MarketingCampaign) {
            const mc = await MarketingCampaign.findOne({ _id: campaign_id, coupon_code: normalizedCode }).select('_id').lean();
            if (mc) validCampaignMatch = true;
          }
          if (!validCampaignMatch) {
            const { LeadCampaign } = require('../../lead-marketing/models');
            if (LeadCampaign) {
              const lc = await LeadCampaign.findOne({ _id: campaign_id, coupon_code: normalizedCode }).select('_id').lean();
              if (lc) validCampaignMatch = true;
            }
          }
        } catch (_) {}
      }
    }
    if (!validCampaignMatch) {
      return {
        valid: false,
        statusCode: 403,
        message: `Coupon "${normalizedCode}" is restricted to marketing campaigns and cannot be used directly on the main store.`
      };
    }
  }

  // Personal EPC isolation check
  if (Array.isArray(offer.target_epc_ids) && offer.target_epc_ids.length > 0) {
    const allowedEpcSet = new Set(offer.target_epc_ids.map(String));
    if (!epc_id || !allowedEpcSet.has(String(epc_id))) {
      return {
        valid: false,
        statusCode: 403,
        message: `Coupon "${normalizedCode}" is a personal offer and is not valid for your account.`
      };
    }
  }

  // Total usage limit check
  if (offer.total_usage_limit !== null && offer.total_usage_limit !== undefined && Number(offer.total_usage_limit) > 0) {
    if (Number(offer.total_used_count || 0) >= Number(offer.total_usage_limit)) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" has reached its maximum usage limit.` };
    }
  }

  // Per-user usage limit check
  const perUserLimit = offer.per_user_limit !== null && offer.per_user_limit !== undefined
    ? Number(offer.per_user_limit)
    : (offer.single_use_per_epc ? 1 : 0);

  if (perUserLimit > 0 && (epc_id || customer_email)) {
    const uidStr = epc_id ? String(epc_id) : null;
    const emailNorm = customer_email ? String(customer_email).trim().toLowerCase() : null;
    const redemptions = Array.isArray(offer.user_redemptions) ? offer.user_redemptions : [];
    const userEntry = redemptions.find((r) =>
      (uidStr && r.user_id && String(r.user_id) === uidStr) ||
      (emailNorm && r.email && String(r.email).toLowerCase() === emailNorm)
    );
    const legacyUsed = uidStr && Array.isArray(offer.redeemed_epc_ids)
      ? offer.redeemed_epc_ids.some((id) => String(id) === uidStr)
      : false;
    const usedByThisUser = userEntry ? Number(userEntry.count || 0) : (legacyUsed ? 1 : 0);
    if (usedByThisUser >= perUserLimit) {
      return {
        valid: false,
        statusCode: 400,
        message: `You have already used coupon "${normalizedCode}" the maximum allowed (${perUserLimit}) time(s).`
      };
    }

    // Kit-wise & Variant-wise Single-Use Restriction
    const singleUseScope = offer.single_use_scope || 'per_order';
    const kitHist = Array.isArray(offer.kit_redemption_history) ? offer.kit_redemption_history : [];
    if (uidStr && singleUseScope === 'per_epc_per_kit' && Array.isArray(kit_ids) && kit_ids.length > 0) {
      const kitSet = new Set(kit_ids.map(String));
      const alreadyUsedKit = kitHist.find((h) => String(h.epc_id) === uidStr && h.kit_id && kitSet.has(String(h.kit_id)));
      if (alreadyUsedKit) {
        return { valid: false, statusCode: 400, message: 'Already used for this kit.' };
      }
    }
    if (uidStr && singleUseScope === 'per_epc_per_variant' && Array.isArray(variant_ids) && variant_ids.length > 0) {
      const varSet = new Set(variant_ids.map(String));
      const alreadyUsedVar = kitHist.find((h) => String(h.epc_id) === uidStr && h.variant_id && varSet.has(String(h.variant_id)));
      if (alreadyUsedVar) {
        return { valid: false, statusCode: 400, message: 'Already used for this kit variant.' };
      }
    }
    if (uidStr && singleUseScope === 'per_offer_global' && usedByThisUser >= 1) {
      return { valid: false, statusCode: 400, message: 'This offer can only be redeemed once per EPC.' };
    }
  }

  // Customer type & Welcome/Profile completion check
  const cType = offer.customer_type || 'all';
  const needsEpcLookup = cType !== 'all' || isProfileCompletionOffer(offer.offer_type) || offer.requires_profile_completion;
  let epcDoc = null;
  let priorOrdersCount = 0;

  if (needsEpcLookup && epc_id && mongoose.Types.ObjectId.isValid(String(epc_id))) {
    [epcDoc, priorOrdersCount] = await Promise.all([
      SolarShopEpcAccount.findById(epc_id)
        .select('epc_type gstin gst_verification_status is_gstin_active status')
        .lean()
        .catch(() => null),
      EpcOrder ? EpcOrder.countDocuments({ epc_id, deleted_at: null, order_status: { $ne: 'cancelled' } }).catch(() => 0) : Promise.resolve(0)
    ]);
  }

  if (cType !== 'all') {
    if (cType === 'verified_epc') {
      const isVerified = epcDoc &&
        epcDoc.status === 'approved' &&
        isValidGstinValue(epcDoc.gstin) &&
        epcDoc.is_gstin_active === true &&
        ['verified_admin', 'verified_automatic', 'verified'].includes(epcDoc.gst_verification_status);
      if (!isVerified) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for Verified EPC accounts.' };
      }
    } else if (cType === 'new_epc') {
      if (epcDoc && priorOrdersCount > 0) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for New EPC / first-time buyers.' };
      }
    } else if (cType === 'epc_buyer') {
      if (!epcDoc || priorOrdersCount === 0) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for existing EPC Buyers.' };
      }
    } else if (cType === 'epc') {
      if (!epcDoc) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for registered EPC accounts.' };
      }
    } else if (cType === 'registered_no_gstin') {
      const hasNoValidGstin = epcDoc && (!isValidGstinValue(epcDoc.gstin) || epcDoc.is_gstin_active === false);
      if (!hasNoValidGstin) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for Registered EPCs without an active GSTIN.' };
      }
    } else if (cType === 'lead') {
      if (epcDoc && priorOrdersCount > 0) {
        return { valid: false, statusCode: 403, message: 'This coupon is valid only for Leads / new prospects.' };
      }
    }
  }

  // Welcome Offer gate: strictly once per EPC and only when priorOrdersCount === 0
  if (offer.offer_type === 'welcome_offer') {
    if (!epc_id || !epcDoc) {
      return { valid: false, statusCode: 403, message: 'Please sign in with an EPC account to claim this Welcome Offer.' };
    }
    if (priorOrdersCount > 0) {
      return { valid: false, statusCode: 403, message: 'Welcome Offer is valid only for your first order (0 prior orders).' };
    }
    if ((offer.redeemed_epc_ids || []).map(String).includes(String(epc_id))) {
      return { valid: false, statusCode: 403, message: 'Welcome Offer can only be redeemed once.' };
    }
  }

  // Profile Completion gate: applies whenever EPC completes their profile (no 0-order restriction)
  if (isProfileCompletionOffer(offer.offer_type) || offer.requires_profile_completion) {
    if (!epc_id || !epcDoc) {
      return { valid: false, statusCode: 403, message: 'Please sign in with an EPC account to claim this Profile Completion Coupon.' };
    }
    const alreadyIssued = (offer.issued_epc_coupons || []).some((ic) => String(ic.epc_id) === String(epc_id));
    if (!alreadyIssued) {
      const completion = await evaluateEpcProfileCompletion(epc_id);
      const minPct = Number(offer.min_completion_percent ?? 100);
      const meetsThreshold = minPct >= 100 ? completion.is_profile_complete : completion.completion_percent >= minPct;
      if (!meetsThreshold) {
        return {
          valid: false,
          statusCode: 403,
          missing_steps: completion.missing_steps,
          completion_percent: completion.completion_percent,
          message: `Complete your EPC profile (${completion.completion_percent}% / ${minPct}% required) to unlock "${normalizedCode}".`
        };
      }
    }
  }

  // Warehouse / State / Cluster eligibility check
  const allowedClusters = [
    ...(Array.isArray(offer.applicable_clusters) ? offer.applicable_clusters : []),
    ...(offer.cluster_id ? [offer.cluster_id] : [])
  ].map(String);

  if (allowedClusters.length > 0 && cluster_id) {
    if (!allowedClusters.includes(String(cluster_id))) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not valid for your delivery cluster.` };
    }
  }

  if (Array.isArray(offer.applicable_states) && offer.applicable_states.length > 0 && state_id) {
    if (!offer.applicable_states.map(String).includes(String(state_id))) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not valid for your selected state.` };
    }
  }

  if (Array.isArray(offer.applicable_warehouses) && offer.applicable_warehouses.length > 0 && warehouse_id) {
    if (!offer.applicable_warehouses.map(String).includes(String(warehouse_id))) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not valid for the assigned warehouse.` };
    }
  }

  // Product / Variant eligibility check
  const scope = offer.applicable_scope || (offer.products_applicable?.length ? 'selected_kits' : 'all_kits');
  if (scope === 'selected_kits' && Array.isArray(offer.products_applicable) && offer.products_applicable.length > 0) {
    const allowedKits = new Set(offer.products_applicable.map(String));
    const hasMatch = (kit_ids || []).some((kid) => allowedKits.has(String(kid)));
    if (!hasMatch) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not applicable to the selected kit(s).` };
    }
  } else if (scope === 'selected_variants' && Array.isArray(offer.applicable_variants) && offer.applicable_variants.length > 0) {
    const allowedVars = new Set(offer.applicable_variants.map(String));
    const hasMatch = (variant_ids || []).some((vid) => allowedVars.has(String(vid)));
    if (!hasMatch) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not applicable to the selected kit variant(s).` };
    }
  }

  // Kit Type & Capacity eligibility check (1 coupon per kit type & capacity)
  if (Array.isArray(offer.applicable_kit_types) && offer.applicable_kit_types.length > 0 && Array.isArray(kit_types) && kit_types.length > 0) {
    const allowedTypes = new Set(offer.applicable_kit_types.map((t) => String(t).trim().toLowerCase()));
    const hasTypeMatch = kit_types.some((t) => allowedTypes.has(String(t || '').trim().toLowerCase()));
    if (!hasTypeMatch) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not applicable to the selected kit type(s).` };
    }
  }
  if (Array.isArray(offer.applicable_capacities) && offer.applicable_capacities.length > 0 && Array.isArray(capacities) && capacities.length > 0) {
    const normCap = (c) => String(c || '').replace(/kw/gi, '').trim().toLowerCase();
    const allowedCaps = new Set(offer.applicable_capacities.map(normCap));
    const hasCapMatch = capacities.some((c) => allowedCaps.has(normCap(c)));
    if (!hasCapMatch) {
      return { valid: false, statusCode: 400, message: `Coupon "${normalizedCode}" is not applicable to the selected kit capacity.` };
    }
  }

  // Minimum order quantity check
  const minQtyReq = Number(offer.min_order_qty || 1);
  if (minQtyReq > 1 && Number(total_qty || 0) < minQtyReq) {
    return {
      valid: false,
      statusCode: 400,
      message: `Minimum ${minQtyReq} kit(s) required to apply coupon "${normalizedCode}".`
    };
  }

  // Minimum order value check
  const subtotal = Math.max(0, Number(order_subtotal || 0));
  const minOrderVal = Number(offer.min_order_value || 0);
  if (minOrderVal > 0 && subtotal < minOrderVal) {
    return {
      valid: false,
      statusCode: 400,
      message: `Minimum order value of ₹${minOrderVal.toLocaleString('en-IN')} is required to use "${normalizedCode}".`
    };
  }

  // Calculate discount
  let discountAmount = 0;
  const val = Number(offer.discount_value || 0);
  if (offer.discount_type === 'percent') {
    discountAmount = (subtotal * val) / 100;
    if (offer.max_discount_cap !== null && offer.max_discount_cap !== undefined && Number(offer.max_discount_cap) > 0) {
      discountAmount = Math.min(discountAmount, Number(offer.max_discount_cap));
    }
  } else if (offer.discount_type === 'per_kit') {
    discountAmount = val * Math.max(1, Number(total_qty || 1));
  } else {
    discountAmount = val;
  }

  discountAmount = Math.round(Math.min(discountAmount, subtotal) * 100) / 100;
  const finalPayable = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);

  return {
    valid: true,
    statusCode: 200,
    coupon_code: normalizedCode,
    offer_id: offer._id,
    offer_type: offer.offer_type,
    is_personal_epc_offer: Boolean(offer.is_personal_epc_offer),
    campaign_id: offer.campaign_id || null,
    offer_name: offer.offer_name,
    discount_type: offer.discount_type,
    discount_value: offer.discount_value,
    discount_amount: discountAmount,
    final_payable: finalPayable,
    message: `Coupon "${normalizedCode}" applied! You save ₹${discountAmount.toLocaleString('en-IN')}.`
  };
};

const get_offers = async (req, res) => {
  try {
    const { cluster_id, warehouse_id, state_ids, offer_type, status, is_personal_epc_offer, include_campaign_coupons, source_panel } = req.query;
    const filter = { deleted_at: null };
    const andConditions = [];

    if (source_panel && ['admin_store', 'epc_marketing', 'lead_marketing'].includes(String(source_panel))) {
      filter.source_panel = String(source_panel);
    } else if (include_campaign_coupons !== 'true') {
      filter.is_campaign_only = { $ne: true };
      filter.source_panel = { $nin: ['lead_marketing', 'epc_marketing'] };
    }

    if (is_personal_epc_offer === 'true') {
      filter.is_personal_epc_offer = true;
    } else if (is_personal_epc_offer === 'false') {
      filter.is_personal_epc_offer = { $ne: true };
    }

    if (cluster_id && cluster_id !== 'ALL') {
      andConditions.push({
        $or: [
          { cluster_id },
          { applicable_clusters: cluster_id },
          { cluster_id: null, applicable_clusters: { $size: 0 }, applicable_warehouses: { $size: 0 }, applicable_states: { $size: 0 } }
        ]
      });
    }

    if (warehouse_id && warehouse_id !== 'ALL') {
      andConditions.push({
        $or: [
          { applicable_warehouses: warehouse_id },
          { applicable_warehouses: { $size: 0 } },
          { applicable_warehouses: { $exists: false } }
        ]
      });
    }

    if (state_ids && state_ids !== 'ALL') {
      const stateList = String(state_ids).split(',').map((s) => s.trim()).filter(Boolean);
      if (stateList.length > 0) {
        andConditions.push({
          $or: [
            { applicable_states: { $in: stateList } },
            { applicable_states: { $size: 0 } },
            { applicable_states: { $exists: false } }
          ]
        });
      }
    }

    if (andConditions.length > 0) {
      filter.$and = andConditions;
    }
    if (offer_type) {
      filter.offer_type = isProfileCompletionOffer(offer_type)
        ? { $in: PROFILE_COMPLETION_OFFER_TYPES }
        : offer_type;
    }

    const offers = await OfferMaster.find(filter)
      .sort({ priority: 1, created_at: -1 })
      .lean();

    const kitIds = Array.from(new Set(offers.flatMap((o) => (o.products_applicable || []).map(String))));
    const kitDocs = kitIds.length
      ? await WarehouseComboKit.find({ _id: { $in: kitIds } }).select('name capacity_kw capacity').lean().catch(() => [])
      : [];
    const kitMap = new Map(kitDocs.map((k) => [String(k._id), k]));

    const enriched = offers
      .map((o) => ({
        ...o,
        effective_status: computeEffectiveStatus(o),
        target_kits: (o.products_applicable || []).map((kid) => kitMap.get(String(kid))).filter(Boolean)
      }))
      .filter((o) => (!status || status === 'all' ? true : o.effective_status === status));

    return res.status(200).json({ status: 'success', data: enriched });
  } catch (error) {
    console.error("get_offers error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

function arraysOverlap(arrA = [], arrB = []) {
  if (!arrA.length || !arrB.length) return true; // empty = global scope, overlaps with any
  const setA = new Set(arrA.map(String));
  return arrB.some((x) => setA.has(String(x)));
}

async function findOverlappingCouponConflict(offerData, excludeId = null) {
  if (offerData.is_personal_epc_offer) return null;
  if (['expired', 'disabled', 'draft'].includes(offerData.status)) return null;

  const start = new Date(offerData.start_date);
  const end = new Date(offerData.end_date);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;

  const query = {
    deleted_at: null,
    is_personal_epc_offer: { $ne: true },
    is_campaign_only: { $ne: true },
    source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
    status: { $in: ['active', 'scheduled'] },
    is_active: true,
    start_date: { $lte: end },
    end_date: { $gte: start }
  };
  if (excludeId && mongoose.Types.ObjectId.isValid(String(excludeId))) {
    query._id = { $ne: excludeId };
  }

  const candidates = await OfferMaster.find(query).lean();
  const newOrderTier = offerData.order_tier || 'all';
  const newCustType = offerData.customer_type || 'all';
  const newScope = offerData.applicable_scope || 'all_kits';

  for (const ex of candidates) {
    // 1. Order type overlap
    const exOrderTier = ex.order_tier || 'all';
    if (newOrderTier !== 'all' && exOrderTier !== 'all' && newOrderTier !== exOrderTier) continue;

    // 2. Customer/EPC segment overlap
    const exCustType = ex.customer_type || 'all';
    if (newCustType !== 'all' && exCustType !== 'all' && newCustType !== exCustType) continue;

    // 3. Region overlap (states, clusters, warehouses)
    const stateOverlap = arraysOverlap(offerData.applicable_states || [], ex.applicable_states || []);
    const clusterOverlap = arraysOverlap(offerData.applicable_clusters || [], ex.applicable_clusters || []);
    const whOverlap = arraysOverlap(offerData.applicable_warehouses || [], ex.applicable_warehouses || []);
    if (!stateOverlap || !clusterOverlap || !whOverlap) continue;

    // 4. Kit / Variant overlap
    const exScope = ex.applicable_scope || 'all_kits';
    if (newScope !== 'all_kits' && exScope !== 'all_kits') {
      const kitOverlap = arraysOverlap(offerData.products_applicable || [], ex.products_applicable || []);
      const varOverlap = arraysOverlap(offerData.applicable_variants || [], ex.applicable_variants || []);
      if (!kitOverlap && !varOverlap) continue;
    }

    const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const overlapReasons = [
      `Dates (${fmtDate(start)}–${fmtDate(end)} vs ${fmtDate(ex.start_date)}–${fmtDate(ex.end_date)})`,
      `Order Tier (${newOrderTier === exOrderTier ? newOrderTier : `${newOrderTier} / ${exOrderTier}`})`,
      `Customer (${newCustType === exCustType ? newCustType : `${newCustType} / ${exCustType}`})`,
      `Region (${!(offerData.applicable_states?.length) && !(offerData.applicable_warehouses?.length) ? 'All India' : !(ex.applicable_states?.length) && !(ex.applicable_warehouses?.length) ? 'Existing Offer is All India' : 'Same State/Warehouse/Cluster'})`,
      `Kit (${newScope === 'all_kits' || exScope === 'all_kits' ? 'All Kits' : 'Same Kit/Variant'})`
    ];

    return {
      _id: ex._id,
      offer_name: ex.offer_name,
      coupon_code: ex.coupon_code,
      offer_type: ex.offer_type,
      order_tier: exOrderTier,
      customer_type: exCustType,
      start_date: ex.start_date,
      end_date: ex.end_date,
      status: ex.status,
      overlap_reasons: overlapReasons
    };
  }
  return null;
}

async function resolveCouponConflictOrOverride(offerData, req, excludeId = null) {
  const conflict = await findOverlappingCouponConflict(offerData, excludeId);
  if (!conflict) return { blocked: false };

  const shopSettings = SolarShopSettings
    ? await SolarShopSettings.findOne().select('duplicate_coupon_override_mode').lean().catch(() => null)
    : null;
  const overrideMode = shopSettings?.duplicate_coupon_override_mode || 'super_admin_with_reason';

  if (
    overrideMode === 'super_admin_with_reason' &&
    offerData.override_conflict === true &&
    String(offerData.override_reason || '').trim()
  ) {
    offerData.conflict_override = {
      overridden: true,
      reason: String(offerData.override_reason).trim(),
      overridden_by: req.user?.name || req.user?.email || 'Admin',
      overridden_at: new Date()
    };
    return { blocked: false };
  }

  const reasonText = Array.isArray(conflict.overlap_reasons) && conflict.overlap_reasons.length
    ? ` | Overlap in: ${conflict.overlap_reasons.join(', ')}`
    : '';
  return {
    blocked: true,
    payload: {
      status: 'error',
      code: 'COUPON_CONFLICT',
      message:
        overrideMode === 'strict_block'
          ? `Strict block enabled: Overlapping coupon "${conflict.offer_name}" (${conflict.coupon_code || conflict.offer_type}).${reasonText}`
          : `Overlapping coupon detected: "${conflict.offer_name}" (${conflict.coupon_code || conflict.offer_type}).${reasonText}`,
      conflicting_offer: conflict,
      overlap_reasons: conflict.overlap_reasons || [],
      override_allowed: overrideMode === 'super_admin_with_reason'
    }
  };
}

const create_offer = async (req, res) => {
  try {
    const offerData = { ...req.body };
    const requestedSendChannels = offerData.send_channels;
    delete offerData.send_channels;
    if (!offerData.source_panel || offerData.source_panel === 'admin_store') {
      offerData.source_panel = 'admin_store';
      offerData.is_campaign_only = false;
    }
    if (!offerData.offer_name || !offerData.offer_type || offerData.discount_value === undefined || !offerData.start_date || !offerData.end_date) {
      return res.status(400).json({ status: 'error', message: 'Name, type, discount value, start date, and end date are required.' });
    }

    if (new Date(offerData.end_date) <= new Date(offerData.start_date)) {
      return res.status(400).json({ status: 'error', message: 'End date must be after the start date.' });
    }

    if (offerData.coupon_code) {
      offerData.coupon_code = String(offerData.coupon_code).trim().toUpperCase();
      const dup = await OfferMaster.findOne({ coupon_code: offerData.coupon_code, deleted_at: null }).select('_id').lean();
      if (dup) {
        return res.status(409).json({ status: 'error', message: `Coupon code "${offerData.coupon_code}" already exists.` });
      }
    }

    if (!offerData.priority) {
      offerData.priority = ['coupon', 'welcome_offer', ...PROFILE_COMPLETION_OFFER_TYPES].includes(offerData.offer_type) ? 3 : 4;
    }
    if (isProfileCompletionOffer(offerData.offer_type)) {
      offerData.requires_profile_completion = offerData.requires_profile_completion !== false;
    }
    if (offerData.offer_type === 'welcome_offer') {
      offerData.single_use_per_epc = true;
    }
    if (offerData.is_personal_epc_offer && Array.isArray(offerData.target_epc_ids) && offerData.target_epc_ids.length > 0 && EpcOrder) {
      const activeRule = await getActiveParticularEpcRule();
      if (activeRule.mode !== 'all') {
        const targetIds = offerData.target_epc_ids
          .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
          .map((id) => new mongoose.Types.ObjectId(String(id)));
        if (targetIds.length > 0) {
          const orderCounts = await EpcOrder.aggregate([
            { $match: { epc_id: { $in: targetIds }, deleted_at: null, order_status: { $ne: 'cancelled' } } },
            { $group: { _id: '$epc_id', count: { $sum: 1 } } }
          ]).catch(() => []);
          const countMap = new Map(orderCounts.map((o) => [String(o._id), Number(o.count || 0)]));
          const ineligible = targetIds.find((tid) => !matchesParticularEpcRule(countMap.get(String(tid)) || 0, activeRule));
          if (ineligible) {
            const actualCount = countMap.get(String(ineligible)) || 0;
            const ruleLabel = activeRule.mode === 'up_to'
              ? `up to ${activeRule.order_count} order(s)`
              : `exactly ${activeRule.order_count} order(s)`;
            return res.status(400).json({
              status: 'error',
              message: `This EPC has ${actualCount} order(s), which does not match the active Personal Offer eligibility rule (${ruleLabel}).`
            });
          }
        }
      }
    }
    const cleanNotif = sanitizeNotificationSettings(offerData.notification_settings);
    if (cleanNotif) offerData.notification_settings = cleanNotif;
    if (!offerData.status) {
      offerData.status = new Date(offerData.start_date) > new Date() ? 'scheduled' : 'active';
    }
    offerData.is_active = offerData.status !== 'disabled' && offerData.status !== 'draft';

    // Server-side duplicate / overlapping coupon conflict check
    const conflictCheck = await resolveCouponConflictOrOverride(offerData, req, null);
    if (conflictCheck.blocked) {
      return res.status(409).json(conflictCheck.payload);
    }

    const newOffer = await OfferMaster.create(offerData);
    let deliveryStatus = null;
    let whatsappPreview = null;
    if (newOffer.is_personal_epc_offer && Array.isArray(newOffer.target_epc_ids) && newOffer.target_epc_ids.length > 0) {
      const dispatchChannels = normalizePersonalOfferChannels(requestedSendChannels);
      const StoreCartLead = require('../../models/india_solarshop_db/store_cart_leads.schema');
      const matchingLeads = await StoreCartLead.find({
        epc_id: { $in: newOffer.target_epc_ids },
        deleted_at: null,
        status: { $nin: ['order_converted', 'lost'] }
      }).sort({ created_at: -1 }).lean().catch(() => []);

      const leadByEpc = new Map();
      matchingLeads.forEach((l) => {
        const key = String(l.epc_id);
        if (!leadByEpc.has(key)) leadByEpc.set(key, l);
      });

      if (!newOffer.source_lead_id && matchingLeads.length > 0) {
        newOffer.source_lead_id = matchingLeads[0]._id;
        await OfferMaster.updateOne({ _id: newOffer._id }, { $set: { source_lead_id: matchingLeads[0]._id } }).catch(() => {});
      }

      const targetEpcDocs = await SolarShopEpcAccount.find({ _id: { $in: newOffer.target_epc_ids } })
        .select('name company_name whatsapp mobile email')
        .lean()
        .catch(() => []);
      const targetEpcMap = new Map(targetEpcDocs.map((e) => [String(e._id), e]));

      for (const targetEpcId of newOffer.target_epc_ids) {
        const epcDoc = targetEpcMap.get(String(targetEpcId)) || null;
        const leadDoc = leadByEpc.get(String(targetEpcId)) || null;
        const dispatched = await dispatchPersonalOfferNotifications({
          offer: newOffer,
          epcId: targetEpcId,
          leadId: leadDoc?._id || newOffer.source_lead_id || null,
          targetPhone: epcDoc?.whatsapp || epcDoc?.mobile || leadDoc?.mobile || '',
          targetEmail: epcDoc?.email || leadDoc?.email || '',
          recipientName: epcDoc?.company_name || epcDoc?.name || leadDoc?.epc_company || leadDoc?.contact_person || '',
          send_channels: dispatchChannels
        });
        if (!deliveryStatus) deliveryStatus = dispatched.deliveryStatus;
        if (!whatsappPreview) whatsappPreview = dispatched.whatsappText;
      }

      const followUpChannel = dispatchChannels.includes('whatsapp') ? 'whatsapp' : (dispatchChannels.includes('email') ? 'email' : 'remark');
      const discText = newOffer.discount_type === 'percent' ? `${newOffer.discount_value}%` : `₹${newOffer.discount_value}`;
      await StoreCartLead.updateMany(
        {
          epc_id: { $in: newOffer.target_epc_ids },
          deleted_at: null,
          status: { $nin: ['order_converted', 'lost'] }
        },
        {
          $set: {
            status: dispatchChannels.length > 0 ? 'offer_sent' : 'offer_created',
            last_activity_at: new Date()
          },
          $push: {
            linked_coupons: {
              offer_id: newOffer._id,
              coupon_code: newOffer.coupon_code,
              discount_type: newOffer.discount_type,
              discount_value: newOffer.discount_value,
              sent_via: dispatchChannels.length > 0 ? dispatchChannels : ['offers_management'],
              sent_at: new Date()
            },
            followups: {
              channel: followUpChannel,
              remarks: `Sent personalized coupon ${newOffer.coupon_code} (${discText}) from Offers Management.${whatsappPreview ? ` Msg: ${whatsappPreview}` : ''}`,
              created_by: req.user?.name || req.user?.email || 'Admin',
              created_at: new Date()
            },
            activity_history: {
              event_type: dispatchChannels.length > 0 ? 'offer_sent' : 'offer_created',
              summary: `Personal coupon ${newOffer.coupon_code} created & linked from Offers Management`,
              actor: req.user?.name || req.user?.email || 'Admin',
              timestamp: new Date()
            }
          }
        }
      ).catch(() => {});
      syncVersion.bump('cart_leads');
    }
    syncVersion.bump('coupons');
    return res.status(201).json({
      status: 'success',
      data: newOffer,
      ...(deliveryStatus ? { delivery_status: deliveryStatus, whatsapp_preview: whatsappPreview } : {})
    });
  } catch (error) {
    console.error("create_offer error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const update_offer = async (req, res) => {
  try {
    const { id } = req.params;
    const offerData = { ...req.body };

    if (offerData.start_date && offerData.end_date && new Date(offerData.end_date) <= new Date(offerData.start_date)) {
      return res.status(400).json({ status: 'error', message: 'End date must be after the start date.' });
    }

    if (offerData.coupon_code) {
      offerData.coupon_code = String(offerData.coupon_code).trim().toUpperCase();
      const dup = await OfferMaster.findOne({
        coupon_code: offerData.coupon_code,
        _id: { $ne: id },
        deleted_at: null
      }).select('_id').lean();
      if (dup) {
        return res.status(409).json({ status: 'error', message: `Coupon code "${offerData.coupon_code}" already exists.` });
      }
    }

    if (offerData.status) {
      offerData.is_active = !['disabled', 'draft'].includes(offerData.status);
    }

    if (offerData.start_date && offerData.end_date) {
      const conflictCheck = await resolveCouponConflictOrOverride(offerData, req, id);
      if (conflictCheck.blocked) {
        return res.status(409).json(conflictCheck.payload);
      }
    }
    if (offerData.notification_settings !== undefined) {
      const cleanNotif = sanitizeNotificationSettings(offerData.notification_settings);
      if (cleanNotif) offerData.notification_settings = cleanNotif;
    }
    if (isProfileCompletionOffer(offerData.offer_type)) {
      offerData.requires_profile_completion = offerData.requires_profile_completion !== false;
    }
    if (offerData.offer_type === 'welcome_offer') {
      offerData.single_use_per_epc = true;
    }
    if (offerData.is_personal_epc_offer && Array.isArray(offerData.target_epc_ids) && offerData.target_epc_ids.length > 0 && EpcOrder) {
      const activeRule = await getActiveParticularEpcRule();
      if (activeRule.mode !== 'all') {
        const targetIds = offerData.target_epc_ids
          .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
          .map((id) => new mongoose.Types.ObjectId(String(id)));
        if (targetIds.length > 0) {
          const orderCounts = await EpcOrder.aggregate([
            { $match: { epc_id: { $in: targetIds }, deleted_at: null, order_status: { $ne: 'cancelled' } } },
            { $group: { _id: '$epc_id', count: { $sum: 1 } } }
          ]).catch(() => []);
          const countMap = new Map(orderCounts.map((o) => [String(o._id), Number(o.count || 0)]));
          const ineligible = targetIds.find((tid) => !matchesParticularEpcRule(countMap.get(String(tid)) || 0, activeRule));
          if (ineligible) {
            const actualCount = countMap.get(String(ineligible)) || 0;
            const ruleLabel = activeRule.mode === 'up_to'
              ? `up to ${activeRule.order_count} order(s)`
              : `exactly ${activeRule.order_count} order(s)`;
            return res.status(400).json({
              status: 'error',
              message: `This EPC has ${actualCount} order(s), which does not match the active Personal Offer eligibility rule (${ruleLabel}).`
            });
          }
        }
      }
    }

    const updatedOffer = await OfferMaster.findByIdAndUpdate(id, offerData, { new: true });
    if (!updatedOffer) {
      return res.status(404).json({ status: 'error', message: 'Offer not found.' });
    }
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', data: updatedOffer });
  } catch (error) {
    console.error("update_offer error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const delete_offer = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedOffer = await OfferMaster.findByIdAndUpdate(id, { deleted_at: new Date(), is_active: false, status: 'disabled' }, { new: true });
    if (!deletedOffer) {
      return res.status(404).json({ status: 'error', message: 'Offer not found.' });
    }
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', message: 'Offer deleted successfully.' });
  } catch (error) {
    console.error("delete_offer error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const validate_coupon = async (req, res) => {
  try {
    const {
      coupon_code,
      cluster_id,
      district_id,
      order_subtotal,
      total_qty,
      kit_ids,
      variant_ids
    } = req.body || {};

    let resolvedClusterId = cluster_id || null;
    if (!resolvedClusterId && district_id && mongoose.Types.ObjectId.isValid(String(district_id))) {
      const { FranchiseeCluster } = require('../../models/india_solarshop_db');
      const fc = await FranchiseeCluster.findOne({
        deleted_at: null,
        is_active: true,
        district_ids: district_id
      }).select('_id').lean().catch(() => null);
      if (fc?._id) resolvedClusterId = fc._id;
    }

    const epc_id = req.user?.account_id || req.user?.id || req.body?.epc_id || null;
    const customer_email = req.user?.email || req.body?.customer_email || null;

    const result = await evaluateCouponEligibility({
      coupon_code,
      epc_id,
      customer_email,
      cluster_id: resolvedClusterId,
      order_subtotal,
      total_qty,
      kit_ids,
      variant_ids,
      kit_types: req.body?.kit_types || [],
      capacities: req.body?.capacities || [],
      is_trial_kit: Boolean(req.body?.is_trial_kit),
      order_type: req.body?.order_type || null,
      items: Array.isArray(req.body?.items) ? req.body.items : [],
      campaign_id: req.body?.campaign_id || req.query?.campaign_id || null
    });

    if (result.valid && epc_id && mongoose.Types.ObjectId.isValid(String(epc_id)) && result.offer_id) {
      const updatedAccept = await OfferMaster.updateOne(
        { _id: result.offer_id, 'accepted_history.epc_id': epc_id },
        { $set: { 'accepted_history.$.accepted_at': new Date() } }
      ).catch(() => ({ matchedCount: 0 }));
      if (!updatedAccept?.matchedCount) {
        await OfferMaster.updateOne(
          { _id: result.offer_id },
          { $push: { accepted_history: { epc_id, accepted_at: new Date() } } }
        ).catch(() => {});
        if (result.is_personal_epc_offer) {
          try {
            const epcInfo = await SolarShopEpcAccount.findById(epc_id).select('name email whatsapp').lean().catch(() => null);
            const { sendAdminNotification } = require('../../services/admin.notification.service');
            sendAdminNotification({
              title: `EPC Accepted Coupon: ${result.coupon_code}`,
              message: `${epcInfo?.name || 'An EPC'} applied coupon ${result.coupon_code} in their cart!`,
              category: 'epc',
              priority: 'high',
              action_url: '/admin-panel/solar-shop/india/order-management-settings/offers?tab=particular_epc',
              metadata: {
                alert_type: 'EPC_COUPON_ACCEPTED',
                epc_id: String(epc_id),
                epc_name: epcInfo?.name || '',
                coupon_code: result.coupon_code
              }
            }).catch(() => {});
          } catch {}
        }
      }
      if (result.is_personal_epc_offer) {
        syncVersion.bump('cart_leads');
      }
      syncVersion.bump('coupons');
    }

    return res.status(result.statusCode || 200).json({
      success: result.valid,
      ...result
    });
  } catch (error) {
    console.error("validate_coupon error:", error);
    return res.status(500).json({ success: false, valid: false, message: error.message });
  }
};

const get_coupon_dashboard_stats = async (req, res) => {
  try {
    const [offers, campaigns] = await Promise.all([
      OfferMaster.find({
        deleted_at: null,
        is_campaign_only: { $ne: true },
        source_panel: { $nin: ['lead_marketing', 'epc_marketing'] }
      }).lean(),
      MarketingCampaign
        ? MarketingCampaign.find({ coupon_code: { $nin: [null, ''] } })
            .select('_id campaign_name campaign_code coupon_code status stats target_states')
            .lean()
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const counts = { total: offers.length, active: 0, scheduled: 0, expired: 0, disabled: 0, draft: 0 };
    let totalRedemptions = 0;
    let totalOrders = 0;
    let totalDiscountGiven = 0;
    let totalRevenueGenerated = 0;

    const clusterUsageMap = new Map();
    const kitUsageMap = new Map();

    const couponRows = offers.map((o) => {
      const st = computeEffectiveStatus(o);
      if (counts[st] !== undefined) counts[st] += 1;
      const used = Number(o.total_used_count || (o.redeemed_epc_ids || []).length || 0);
      const orders = Number(o.orders_count || used || 0);
      const disc = Number(o.total_discount_given || 0);
      const rev = Number(o.total_revenue_generated || 0);
      totalRedemptions += used;
      totalOrders += orders;
      totalDiscountGiven += disc;
      totalRevenueGenerated += rev;

      const cIds = [...(o.applicable_clusters || []), ...(o.cluster_id ? [o.cluster_id] : [])].map(String);
      cIds.forEach((cid) => {
        clusterUsageMap.set(cid, (clusterUsageMap.get(cid) || 0) + used);
      });
      (o.products_applicable || []).map(String).forEach((kid) => {
        kitUsageMap.set(kid, (kitUsageMap.get(kid) || 0) + used);
      });

      return {
        _id: o._id,
        offer_name: o.offer_name,
        coupon_code: o.coupon_code,
        offer_type: o.offer_type,
        discount_type: o.discount_type,
        discount_value: o.discount_value,
        effective_status: st,
        used_count: used,
        total_usage_limit: o.total_usage_limit,
        orders_count: orders,
        total_discount_given: disc,
        total_revenue_generated: rev,
        start_date: o.start_date,
        end_date: o.end_date
      };
    });

    let totalSent = 0;
    let totalDelivered = 0;
    const campaignDistribution = campaigns.map((c) => {
      const sent = Number(c.stats?.messages_sent || 0);
      const delivered = Number(c.stats?.messages_delivered || sent || 0);
      const conv = Number(c.stats?.conversions || 0);
      const rev = Number(c.stats?.revenue_generated || 0);
      totalSent += sent;
      totalDelivered += delivered;
      return {
        campaign_id: c._id,
        campaign_name: c.campaign_name,
        campaign_code: c.campaign_code,
        coupon_code: c.coupon_code,
        status: c.status,
        sent,
        delivered,
        redemptions: conv,
        revenue_generated: rev
      };
    });

    const conversionRate = totalDelivered > 0
      ? Math.round((totalRedemptions / totalDelivered) * 10000) / 100
      : 0;

    return res.status(200).json({
      status: 'success',
      success: true,
      data: {
        summary: {
          total_coupons: counts.total,
          active_coupons: counts.active,
          scheduled_coupons: counts.scheduled,
          expired_coupons: counts.expired,
          disabled_coupons: counts.disabled,
          draft_coupons: counts.draft,
          coupons_sent: totalSent,
          coupons_delivered: totalDelivered,
          total_redemptions: totalRedemptions,
          orders_generated: totalOrders,
          total_discount_given: totalDiscountGiven,
          revenue_generated: totalRevenueGenerated,
          conversion_rate: conversionRate
        },
        campaign_distribution: campaignDistribution,
        cluster_usage: Array.from(clusterUsageMap.entries()).map(([cluster_id, redemptions]) => ({ cluster_id, redemptions })),
        kit_usage: Array.from(kitUsageMap.entries()).map(([kit_id, redemptions]) => ({ kit_id, redemptions })),
        coupons: couponRows
      }
    });
  } catch (error) {
    console.error("get_coupon_dashboard_stats error:", error);
    return res.status(500).json({ status: 'error', success: false, message: error.message });
  }
};

const get_particular_epc_rule = async (req, res) => {
  try {
    const rule = await getActiveParticularEpcRule();
    return res.status(200).json({ status: 'success', data: rule });
  } catch (error) {
    console.error('get_particular_epc_rule error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const update_particular_epc_rule = async (req, res) => {
  try {
    const normalized = normalizeParticularEpcRule(req.body);
    if (!SolarShopSettings) {
      return res.status(500).json({ status: 'error', message: 'Settings model unavailable.' });
    }
    await SolarShopSettings.findOneAndUpdate(
      {},
      {
        $set: {
          particular_epc_offer_rule: { ...normalized, updated_at: new Date() },
          updated_at: new Date()
        }
      },
      { upsert: true, new: true }
    );
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', data: normalized });
  } catch (error) {
    console.error('update_particular_epc_rule error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_live_epc_carts = async (req, res) => {
  try {
    const { state_ids, cluster_id, district_id, search, include_all } = req.query;
    const [carts, activeRule] = await Promise.all([
      Cart.find({ 'cart.0': { $exists: true } })
        .sort({ updated_at: -1 })
        .lean(),
      getActiveParticularEpcRule()
    ]);

    if (!carts.length) {
      return res.status(200).json({ status: 'success', data: [], rule: activeRule });
    }

    const accountIds = carts.map((c) => c.account_id).filter(Boolean);
    const allKitIds = new Set();
    const allVariantIds = new Set();

    carts.forEach((c) => {
      (c.cart || []).forEach((item) => {
        const kid = item.kit_id || item.combo_kit_id || item.product_id || item._id || item.id;
        if (kid && mongoose.Types.ObjectId.isValid(String(kid))) allKitIds.add(String(kid));
        const vid = item.variant_id || item.selected_variant_id;
        if (vid && mongoose.Types.ObjectId.isValid(String(vid))) allVariantIds.add(String(vid));
      });
    });

    const [epcAccounts, kitsDocs, variantDocs, personalOffers, orderCounts] = await Promise.all([
      SolarShopEpcAccount.find({ _id: { $in: accountIds } })
        .select('name email whatsapp states districts gstin gst_verification_status status is_gstin_active')
        .lean(),
      allKitIds.size > 0
        ? WarehouseComboKit.find({ _id: { $in: Array.from(allKitIds) } }).select('name capacity_kw capacity').lean().catch(() => [])
        : Promise.resolve([]),
      allVariantIds.size > 0
        ? ComboKitVariant.find({ _id: { $in: Array.from(allVariantIds) } }).select('variant_name capacity_kw').lean().catch(() => [])
        : Promise.resolve([]),
      OfferMaster.find({
        deleted_at: null,
        is_personal_epc_offer: true,
        target_epc_ids: { $in: accountIds }
      })
        .sort({ created_at: -1 })
        .lean(),
      EpcOrder
        ? EpcOrder.aggregate([
            { $match: { epc_id: { $in: accountIds }, deleted_at: null, order_status: { $ne: 'cancelled' } } },
            { $group: { _id: '$epc_id', count: { $sum: 1 } } }
          ]).catch(() => [])
        : Promise.resolve([])
    ]);

    const epcMap = new Map(epcAccounts.map((e) => [String(e._id), e]));
    const kitMap = new Map(kitsDocs.map((k) => [String(k._id), k]));
    const varMap = new Map(variantDocs.map((v) => [String(v._id), v]));
    const orderCountMap = new Map(orderCounts.map((o) => [String(o._id), Number(o.count || 0)]));

    let allowedDistrictIds = null;
    if (cluster_id && cluster_id !== 'ALL' && mongoose.Types.ObjectId.isValid(String(cluster_id))) {
      const fc = await FranchiseeCluster.findById(cluster_id).select('district_ids').lean().catch(() => null);
      if (fc?.district_ids?.length) {
        allowedDistrictIds = new Set(fc.district_ids.map(String));
      }
    }
    const stateFilterSet = state_ids && state_ids !== 'ALL'
      ? new Set(String(state_ids).split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    const searchLower = search ? String(search).trim().toLowerCase() : '';

    const rows = [];
    for (const c of carts) {
      const epc = epcMap.get(String(c.account_id));
      if (!epc) continue;

      const epcOrderCount = orderCountMap.get(String(epc._id)) || 0;
      if (include_all !== 'true' && !matchesParticularEpcRule(epcOrderCount, activeRule)) {
        continue;
      }

      if (stateFilterSet && stateFilterSet.size > 0) {
        const epcStates = (epc.states || []).map(String);
        if (!epcStates.some((st) => stateFilterSet.has(st))) continue;
      }
      if (allowedDistrictIds) {
        const epcDists = (epc.districts || []).map(String);
        if (!epcDists.some((d) => allowedDistrictIds.has(d))) continue;
      }
      if (district_id && district_id !== 'ALL') {
        const epcDists = (epc.districts || []).map(String);
        if (!epcDists.includes(String(district_id))) continue;
      }

      if (searchLower) {
        const haystack = `${epc.name || ''} ${epc.email || ''} ${epc.whatsapp || ''}`.toLowerCase();
        if (!haystack.includes(searchLower)) continue;
      }

      const cartItems = (c.cart || []).map((item) => {
        const rawKitId = item.kit_id || item.combo_kit_id || item.product_id || item._id || item.id;
        const kitDoc = rawKitId ? kitMap.get(String(rawKitId)) : null;
        const rawVarId = item.variant_id || item.selected_variant_id;
        const varDoc = rawVarId ? varMap.get(String(rawVarId)) : null;
        const qty = Number(item.qty || item.quantity || 1);
        const unitPrice = Number(
          item.selling_price_inr ??
          item.ourPrice ??
          item.unit_price ??
          item.price ??
          item.final_price ??
          0
        );
        const rawLineTotal = item.batchTotal ?? item.totalPrice ?? (qty * unitPrice);
        return {
          kit_id: rawKitId ? String(rawKitId) : null,
          variant_id: rawVarId ? String(rawVarId) : null,
          kit_name: kitDoc?.name || item.kitName || item.name || item.kit_name || item.title || 'Solar Kit',
          variant_name: varDoc?.variant_name || item.variant_name || null,
          capacity_kw: kitDoc?.capacity_kw || kitDoc?.capacity || varDoc?.capacity_kw || item.capacityKW || item.capacity || null,
          qty,
          unit_price: unitPrice,
          line_total: Math.round(Number(rawLineTotal || 0) * 100) / 100,
          order_tier: item.order_tier || item.purchase_type || (qty > 1 ? 'bulk_po' : 'loose')
        };
      });

      const cartKitIdSet = new Set(
        cartItems.map((it) => it.kit_id).filter(Boolean).map(String)
      );

      const epcPersonalOffers = personalOffers
        .filter((o) => {
          if (!(o.target_epc_ids || []).map(String).includes(String(epc._id))) return false;
          const offerKits = (o.products_applicable || []).map(String);
          if (offerKits.length > 0 && cartKitIdSet.size > 0) {
            return offerKits.some((kid) => cartKitIdSet.has(kid));
          }
          return true;
        })
        .map((o) => {
          const st = computeClaimStatus(o, epc._id);
          return {
            _id: o._id,
            offer_name: o.offer_name,
            coupon_code: o.coupon_code,
            discount_type: o.discount_type,
            discount_value: o.discount_value,
            start_date: o.start_date,
            end_date: o.end_date,
            effective_status: st.effective_status,
            claim_status: st.claim_status,
            is_accepted: st.is_accepted,
            accepted_at: st.accepted_at,
            is_claimed: st.is_claimed,
            claimed_at: st.claimed_at,
            order_number: st.claimed_order_number
          };
        });

      const hasActivePersonalOffer = epcPersonalOffers.some((o) => ['sent', 'accepted'].includes(o.claim_status));
      const cartSubtotal = cartItems.reduce((sum, it) => sum + Number(it.line_total || 0), 0);

      rows.push({
        cart_id: c._id,
        epc_id: epc._id,
        epc_name: epc.name,
        email: epc.email,
        whatsapp: epc.whatsapp,
        gstin: epc.gstin || null,
        gst_verification_status: epc.gst_verification_status,
        states: epc.states || [],
        districts: epc.districts || [],
        cart_items: cartItems,
        cart_subtotal: cartSubtotal,
        total_qty: cartItems.reduce((sum, it) => sum + Number(it.qty || 0), 0),
        order_count: epcOrderCount,
        is_rule_eligible: matchesParticularEpcRule(epcOrderCount, activeRule),
        has_active_personal_offer: hasActivePersonalOffer,
        updated_at: c.updated_at || c.created_at,
        sent_coupons: epcPersonalOffers
      });
    }

    return res.status(200).json({ status: 'success', data: rows, rule: activeRule });
  } catch (error) {
    console.error('get_live_epc_carts error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_particular_epc_coupons = async (req, res) => {
  try {
    const offers = await OfferMaster.find({
      deleted_at: null,
      is_personal_epc_offer: true
    })
      .sort({ created_at: -1 })
      .lean();

    const epcIds = Array.from(new Set(offers.flatMap((o) => (o.target_epc_ids || []).map(String))));
    const kitIds = Array.from(new Set(offers.flatMap((o) => (o.products_applicable || []).map(String))));

    const [epcs, kits] = await Promise.all([
      epcIds.length ? SolarShopEpcAccount.find({ _id: { $in: epcIds } }).select('name email whatsapp').lean() : Promise.resolve([]),
      kitIds.length ? WarehouseComboKit.find({ _id: { $in: kitIds } }).select('name capacity_kw capacity').lean().catch(() => []) : Promise.resolve([])
    ]);

    const epcMap = new Map(epcs.map((e) => [String(e._id), e]));
    const kitMap = new Map(kits.map((k) => [String(k._id), k]));

    const rows = offers.map((o) => {
      const st = computeClaimStatus(o);
      const targetEpcs = (o.target_epc_ids || []).map((id) => epcMap.get(String(id))).filter(Boolean);
      const targetKits = (o.products_applicable || []).map((id) => kitMap.get(String(id))).filter(Boolean);

      return {
        ...o,
        effective_status: st.effective_status,
        claim_status: st.claim_status,
        accepted_at: st.accepted_at,
        claimed_at: st.claimed_at,
        claimed_order_number: st.claimed_order_number,
        target_epcs: targetEpcs,
        target_kits: targetKits
      };
    });

    return res.status(200).json({ status: 'success', data: rows });
  } catch (error) {
    console.error('get_particular_epc_coupons error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_profile_steps = async (req, res) => {
  try {
    const steps = await getProfileCompletionSteps();
    return res.status(200).json({ status: 'success', data: steps });
  } catch (error) {
    console.error('get_profile_steps error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const update_profile_steps = async (req, res) => {
  try {
    const { steps } = req.body || {};
    if (!Array.isArray(steps) || steps.length === 0) {
      return res.status(400).json({ status: 'error', message: 'steps array is required.' });
    }

    await Promise.all(
      steps.map((s) =>
        EpcProfileCompletionConfig.findOneAndUpdate(
          { step_key: s.step_key },
          {
            $set: {
              ...(s.title !== undefined ? { title: String(s.title).trim() } : {}),
              ...(s.description !== undefined ? { description: String(s.description).trim() } : {}),
              ...(s.step_number !== undefined ? { step_number: Number(s.step_number) } : {}),
              ...(s.is_required !== undefined ? { is_required: Boolean(s.is_required) } : {}),
              ...(s.is_active !== undefined ? { is_active: Boolean(s.is_active) } : {}),
              ...(s.completion_weight !== undefined ? { completion_weight: Math.max(0, Number(s.completion_weight) || 0) } : {}),
              ...(s.field_category !== undefined ? { field_category: s.field_category } : {}),
              ...(s.visibility !== undefined ? { visibility: s.visibility } : {}),
              ...(s.editable_by !== undefined ? { editable_by: s.editable_by } : {}),
              ...(s.verification_required !== undefined ? { verification_required: Boolean(s.verification_required) } : {}),
              updated_at: new Date()
            }
          },
          { new: true }
        )
      )
    );

    const updated = await getProfileCompletionSteps();
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    console.error('update_profile_steps error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_welcome_epc_status = async (req, res) => {
  try {
    const { state_ids, cluster_id, district_id } = req.query;
    const steps = await getProfileCompletionSteps();

    let allowedDistrictIds = null;
    if (cluster_id && cluster_id !== 'ALL' && mongoose.Types.ObjectId.isValid(String(cluster_id))) {
      const fc = await FranchiseeCluster.findById(cluster_id).select('district_ids').lean().catch(() => null);
      if (fc?.district_ids?.length) {
        allowedDistrictIds = new Set(fc.district_ids.map(String));
      }
    }
    const stateFilterSet = state_ids && state_ids !== 'ALL'
      ? new Set(String(state_ids).split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    const epcQuery = { parent_account_id: null, deleted_at: null, is_archived: { $ne: true } };
    if (stateFilterSet && stateFilterSet.size > 0) {
      epcQuery.states = { $in: Array.from(stateFilterSet) };
    }
    if (district_id && district_id !== 'ALL') {
      epcQuery.districts = district_id;
    } else if (allowedDistrictIds && allowedDistrictIds.size > 0) {
      epcQuery.districts = { $in: Array.from(allowedDistrictIds) };
    }

    const [epcs, welcomeOffers] = await Promise.all([
      SolarShopEpcAccount.find(epcQuery)
        .sort({ created_at: -1 })
        .limit(200)
        .select('name email whatsapp gstin gst_verification_status is_gstin_active states districts location_category profile_status created_at')
        .lean(),
      OfferMaster.find({ deleted_at: null, offer_type: { $in: PROFILE_COMPLETION_OFFER_TYPES } })
        .select('offer_name coupon_code end_date is_active redeemed_epc_ids user_redemptions claim_history accepted_history issued_epc_coupons')
        .lean()
    ]);

    const epcIds = epcs.map((e) => e._id);
    const orderCounts = await EpcOrder.aggregate([
      { $match: { epc_id: { $in: epcIds }, deleted_at: null, order_status: { $ne: 'cancelled' } } },
      { $group: { _id: '$epc_id', count: { $sum: 1 } } }
    ]).catch(() => []);
    const orderCountMap = new Map(orderCounts.map((o) => [String(o._id), o.count]));

    const evaluations = await Promise.all(
      epcs.map(async (epc) => {
        const comp = await evaluateEpcProfileCompletion(epc._id, steps);
        const ordersCount = orderCountMap.get(String(epc._id)) || 0;
        const epcIdStr = String(epc._id);
        const claimedOffer = welcomeOffers.find((wo) =>
          (wo.redeemed_epc_ids || []).map(String).includes(epcIdStr) ||
          (wo.claim_history || []).some((ch) => String(ch.epc_id) === epcIdStr)
        );
        const claimRecord = claimedOffer
          ? (claimedOffer.claim_history || []).find((ch) => String(ch.epc_id) === epcIdStr) || null
          : null;
        const appliedOffer = !claimedOffer
          ? welcomeOffers.find((wo) => (wo.accepted_history || []).some((ah) => String(ah.epc_id) === epcIdStr))
          : null;
        const appliedRecord = appliedOffer
          ? (appliedOffer.accepted_history || []).find((ah) => String(ah.epc_id) === epcIdStr) || null
          : null;

        const welcomeStatus = claimedOffer
          ? 'claimed'
          : appliedOffer
          ? 'applied'
          : (comp.is_profile_complete && ordersCount === 0)
          ? 'unlocked'
          : ordersCount > 0
          ? 'buyer'
          : 'incomplete';

        return {
          epc_id: epc._id,
          name: epc.name,
          email: epc.email,
          whatsapp: epc.whatsapp,
          gstin: epc.gstin || null,
          location_category: epc.location_category || 'unclassified',
          profile_status: comp.profile_status || epc.profile_status || 'in_progress',
          orders_count: ordersCount,
          completed_steps: comp.completed_required_steps,
          total_steps: comp.total_required_steps,
          completion_percent: comp.completion_percent,
          is_profile_complete: comp.is_profile_complete,
          steps_status: comp.steps_status,
          missing_steps: comp.missing_steps,
          welcome_status: welcomeStatus,
          welcome_applied: Boolean(appliedOffer),
          applied_coupon_code: appliedOffer?.coupon_code || null,
          applied_at: appliedRecord?.accepted_at || null,
          welcome_claimed: Boolean(claimedOffer),
          claimed_coupon_code: claimedOffer?.coupon_code || null,
          claimed_at: claimRecord?.claimed_at || null,
          claimed_order_number: claimRecord?.order_number || null,
          created_at: epc.created_at
        };
      })
    );

    const now = new Date();
    const totalEpcs = evaluations.length;
    const completedProfiles = evaluations.filter((e) => e.is_profile_complete).length;
    const pendingVerificationProfiles = evaluations.filter((e) => e.profile_status === 'under_verification').length;
    const inProgressProfiles = evaluations.filter((e) => !e.is_profile_complete && e.profile_status !== 'under_verification').length;
    const avgCompletionPercent = totalEpcs > 0
      ? Math.round(evaluations.reduce((s, e) => s + (e.completion_percent || 0), 0) / totalEpcs)
      : 0;
    const eligibleForOfferCount = evaluations.filter((e) => e.welcome_status === 'unlocked').length;
    const couponsRedeemed = evaluations.filter((e) => e.welcome_claimed).length;
    const couponsGenerated = welcomeOffers.reduce((s, o) => s + ((o.issued_epc_coupons || []).length || 0), 0) || eligibleForOfferCount + couponsRedeemed;
    const expiredOrUnusedCount = welcomeOffers
      .filter((o) => o.end_date && new Date(o.end_date) < now)
      .reduce((s, o) => s + Math.max(0, (o.issued_epc_coupons || []).filter((ic) => !ic.redeemed_at).length), 0);

    return res.status(200).json({
      status: 'success',
      summary: {
        total_epcs: totalEpcs,
        completed_profiles: completedProfiles,
        in_progress_profiles: inProgressProfiles,
        pending_verification_profiles: pendingVerificationProfiles,
        avg_completion_percent: avgCompletionPercent,
        eligible_for_offer_count: eligibleForOfferCount,
        coupons_generated: couponsGenerated,
        coupons_redeemed: couponsRedeemed,
        expired_or_unused_count: expiredOrUnusedCount
      },
      data: evaluations
    });
  } catch (error) {
    console.error('get_welcome_epc_status error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_offer_tab_counts = async (req, res) => {
  try {
    const [masterCount, welcomeCouponsCount, nonEmptyCarts, personalOffers, activeRule] = await Promise.all([
      OfferMaster.countDocuments({
        deleted_at: null,
        is_personal_epc_offer: { $ne: true },
        is_campaign_only: { $ne: true },
        source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
        offer_type: { $nin: PROFILE_COMPLETION_OFFER_TYPES }
      }),
      OfferMaster.countDocuments({
        deleted_at: null,
        offer_type: { $in: PROFILE_COMPLETION_OFFER_TYPES }
      }),
      Cart.find({ 'cart.0': { $exists: true } }).select('account_id cart').lean(),
      OfferMaster.find({
        deleted_at: null,
        is_personal_epc_offer: true
      }).select('target_epc_ids products_applicable status is_active start_date end_date accepted_history claim_history redeemed_epc_ids total_used_count').lean(),
      getActiveParticularEpcRule()
    ]);

    const cartAccountIds = nonEmptyCarts.map((c) => c.account_id).filter(Boolean);
    const [validEpcs, orderCounts] = await Promise.all([
      cartAccountIds.length > 0
        ? SolarShopEpcAccount.find({ _id: { $in: cartAccountIds } }).select('_id').lean()
        : Promise.resolve([]),
      cartAccountIds.length > 0 && EpcOrder
        ? EpcOrder.aggregate([
            { $match: { epc_id: { $in: cartAccountIds }, deleted_at: null, order_status: { $ne: 'cancelled' } } },
            { $group: { _id: '$epc_id', count: { $sum: 1 } } }
          ]).catch(() => [])
        : Promise.resolve([])
    ]);

    const validEpcIdSet = new Set(validEpcs.map((e) => String(e._id)));
    const orderCountMap = new Map(orderCounts.map((o) => [String(o._id), Number(o.count || 0)]));

    const eligibleCarts = nonEmptyCarts.filter((c) => {
      const uid = String(c.account_id || '');
      if (!validEpcIdSet.has(uid)) return false;
      const epcOrderCount = orderCountMap.get(uid) || 0;
      return matchesParticularEpcRule(epcOrderCount, activeRule);
    });

    const validEpcCount = eligibleCarts.length;

    const awaitingOfferCount = eligibleCarts.filter((c) => {
      const uid = String(c.account_id || '');
      const cartKitIds = new Set(
        (c.cart || [])
          .map((it) => it.kit_id || it.combo_kit_id || it.product_id || it._id || it.id)
          .filter(Boolean)
          .map(String)
      );
      const hasMatchingOffer = personalOffers.some((po) => {
        if (!(po.target_epc_ids || []).map(String).includes(uid)) return false;
        const offerKits = (po.products_applicable || []).map(String);
        const kitMatches = offerKits.length === 0 || cartKitIds.size === 0 || offerKits.some((kid) => cartKitIds.has(kid));
        if (!kitMatches) return false;
        return ['sent', 'accepted'].includes(computeClaimStatus(po, uid).claim_status);
      });
      return !hasMatchingOffer;
    }).length;

    return res.status(200).json({
      status: 'success',
      data: {
        master_count: masterCount,
        particular_epc_carts_count: validEpcCount,
        particular_epc_awaiting_count: awaitingOfferCount,
        welcome_coupons_count: welcomeCouponsCount
      }
    });
  } catch (error) {
    console.error('get_offer_tab_counts error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const add_profile_question = async (req, res) => {
  try {
    const {
      title,
      description = '',
      question_type = 'text',
      field_category = 'business',
      completion_weight = 1,
      options = [],
      is_required = true,
      is_active = true
    } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ status: 'error', message: 'Question title is required.' });
    }
    const allowedTypes = ['text', 'textarea', 'number', 'yes_no', 'single_select', 'multi_select'];
    const cleanType = allowedTypes.includes(question_type) ? question_type : 'text';
    const allowedCategories = ['company', 'contact', 'business', 'location', 'documents', 'preferences'];
    const cleanCategory = allowedCategories.includes(field_category) ? field_category : 'business';
    const parsedWeight = Number(completion_weight);
    const cleanWeight = Number.isFinite(parsedWeight) && parsedWeight >= 0 ? Math.min(100, parsedWeight) : 1;
    const cleanOptions = Array.isArray(options)
      ? options.map((o) => String(o).trim()).filter(Boolean)
      : [];

    if (['single_select', 'multi_select'].includes(cleanType) && cleanOptions.length === 0) {
      return res.status(400).json({ status: 'error', message: 'At least one option is required for select questions.' });
    }

    const existingSteps = await getProfileCompletionSteps();
    const maxStepNum = existingSteps.reduce((m, s) => Math.max(m, Number(s.step_number) || 0), 0);
    const stepKey = `custom_q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    await EpcProfileCompletionConfig.create({
      step_key: stepKey,
      step_number: Math.min(100, maxStepNum + 1),
      title: String(title).trim(),
      description: String(description || '').trim(),
      data_source: 'epc_accounts (profile_question_answers)',
      is_custom_question: true,
      question_type: cleanType,
      field_category: cleanCategory,
      completion_weight: cleanWeight,
      options: cleanOptions,
      is_required: Boolean(is_required),
      is_active: Boolean(is_active),
      updated_at: new Date(),
    });

    const updated = await getProfileCompletionSteps();
    syncVersion.bump('coupons');
    return res.status(201).json({ status: 'success', data: updated });
  } catch (error) {
    console.error('add_profile_question error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const update_profile_question = async (req, res) => {
  try {
    const { step_key } = req.params;
    const { title, description, question_type, field_category, completion_weight, options, is_required, is_active, step_number } = req.body || {};
    const existing = await EpcProfileCompletionConfig.findOne({ step_key });
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Profile step/question not found.' });
    }

    if (title !== undefined) existing.title = String(title).trim();
    if (description !== undefined) existing.description = String(description || '').trim();
    if (is_required !== undefined) existing.is_required = Boolean(is_required);
    if (is_active !== undefined) existing.is_active = Boolean(is_active);
    if (step_number !== undefined && Number.isFinite(Number(step_number))) existing.step_number = Number(step_number);
    if (completion_weight !== undefined && Number.isFinite(Number(completion_weight))) {
      existing.completion_weight = Math.min(100, Math.max(0, Number(completion_weight)));
    }
    const allowedCategories = ['company', 'contact', 'business', 'location', 'documents', 'preferences'];
    if (field_category && allowedCategories.includes(field_category)) {
      existing.field_category = field_category;
    }

    if (existing.is_custom_question) {
      const allowedTypes = ['text', 'textarea', 'number', 'yes_no', 'single_select', 'multi_select'];
      if (question_type && allowedTypes.includes(question_type)) {
        existing.question_type = question_type;
      }
      if (Array.isArray(options)) {
        existing.options = options.map((o) => String(o).trim()).filter(Boolean);
      }
    }
    existing.updated_at = new Date();
    await existing.save();

    const updated = await getProfileCompletionSteps();
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    console.error('update_profile_question error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const delete_profile_question = async (req, res) => {
  try {
    const { step_key } = req.params;
    const existing = await EpcProfileCompletionConfig.findOne({ step_key });
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Question not found.' });
    }
    if (!existing.is_custom_question) {
      return res.status(400).json({ status: 'error', message: 'Core system profile steps cannot be deleted; disable them instead.' });
    }
    await EpcProfileCompletionConfig.deleteOne({ step_key });
    const updated = await getProfileCompletionSteps();
    syncVersion.bump('coupons');
    return res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    console.error('delete_profile_question error:', error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const check_coupon_conflict = async (req, res) => {
  try {
    const conflict = await findOverlappingCouponConflict(req.body || {}, req.body?.exclude_id || null);
    return res.status(200).json({ success: true, has_conflict: Boolean(conflict), conflicting_offer: conflict });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

const get_coupon_banners = async (req, res) => {
  try {
    const isLoggedIn = Boolean(req.user?.account_id || req.user?.id || req.user?._id);
    const now = new Date();
    const filter = {
      deleted_at: null,
      is_active: true,
      status: 'active',
      is_campaign_only: { $ne: true },
      source_panel: { $nin: ['lead_marketing', 'epc_marketing'] },
      start_date: { $lte: now },
      end_date: { $gte: now },
      'display_settings.display_as_banner': true
    };
    if (isLoggedIn) {
      filter['display_settings.display_inside_epc_login'] = true;
    } else {
      filter['display_settings.display_outside_login'] = true;
    }
    const banners = await OfferMaster.find(filter)
      .sort({ 'display_settings.display_priority': 1, priority: 1, created_at: -1 })
      .lean();
    return res.status(200).json({ success: true, is_logged_in: isLoggedIn, banners });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  get_offers,
  get_offer_tab_counts,
  create_offer,
  update_offer,
  delete_offer,
  validate_coupon,
  check_coupon_conflict,
  get_coupon_banners,
  get_coupon_dashboard_stats,
  evaluateCouponEligibility,
  get_live_epc_carts,
  get_particular_epc_coupons,
  get_particular_epc_rule,
  update_particular_epc_rule,
  getActiveParticularEpcRule,
  matchesParticularEpcRule,
  computeClaimStatus,
  dispatchPersonalOfferNotifications,
  get_profile_steps,
  update_profile_steps,
  add_profile_question,
  update_profile_question,
  delete_profile_question,
  get_welcome_epc_status
};
