const mongoose = require('mongoose');
const StoreCartLead = require('../../models/india_solarshop_db/store_cart_leads.schema');
const OfferMaster = require('../../models/india_solarshop_db/offer_masters.schema');
const EpcAccount = require('../../models/india_solarshop_db/EpcAccount.schema');
const EpcOrder = require('../../models/india_solarshop_db/epc_orders.schema');
const EpcNotification = require('../../models/india_solarshop_db/epc_notifications.schema');
const SolarShopSettings = require('../../models/india_solarshop_db/solarshop_settings.schema');
const { BDEProfile, FranchiseeCluster } = require('../../models/india_solarshop_db');
const { sendWhatsAppMessage } = require('../../../solarshop-india/utils/whatsapp');
const { createSmtpTransporter, getOtpFromHeader } = require('../../../../utils/smtpTransporter');

const DEFAULT_HIGH_VALUE_THRESHOLD = 200000; // ₹2,00,000 default configurable threshold

function generateLeadCode() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `CL-${ymd}-${rand}`;
}

// ─── POST /api/india/v1/shop/cart/lead-event ─────────────────────────────────
const record_cart_lead_event = async (req, res) => {
  try {
    const epcId = req.user?.account_id || req.user?.id || req.user?._id || req.body?.epc_id;
    if (!epcId || !mongoose.Types.ObjectId.isValid(String(epcId))) {
      return res.status(400).json({ success: false, message: 'Valid EPC ID is required.' });
    }

    const {
      event_type = 'cart_updated',
      cart_session_id = 'default',
      items: rawItems,
      cart_items: rawCartItems,
      cart_value = 0,
      state_id = null,
      state_name = '',
      cluster_id = null,
      cluster_name = '',
      district_id = null,
      district_name = '',
      order_id = null
    } = req.body || {};
    const items = Array.isArray(rawItems) && rawItems.length > 0
      ? rawItems
      : (Array.isArray(rawCartItems) ? rawCartItems : []);

    const epc = await EpcAccount.findById(epcId).lean();
    if (!epc) return res.status(404).json({ success: false, message: 'EPC account not found.' });

    // One active lead per EPC cart/session to avoid duplicate leads
    let lead = await StoreCartLead.findOne({
      epc_id: epc._id,
      deleted_at: null,
      status: { $nin: ['order_converted', 'lost'] }
    }).sort({ created_at: -1 });

    const shopSettings = await SolarShopSettings.findOne()
      .select('high_value_cart_threshold')
      .lean()
      .catch(() => null);
    const highValueThreshold = Number(shopSettings?.high_value_cart_threshold ?? DEFAULT_HIGH_VALUE_THRESHOLD);
    const numericValue = Number(cart_value || 0);
    const isHighValue = numericValue >= highValueThreshold;

    if (!lead) {
      if (event_type === 'cart_cleared' || items.length === 0) {
        return res.status(200).json({ success: true, lead: null });
      }
      lead = await StoreCartLead.create({
        lead_code: generateLeadCode(),
        epc_id: epc._id,
        epc_company: epc.company_name || epc.name || '',
        epc_type: epc.epc_type || 'Company',
        contact_person: epc.name || '',
        mobile: epc.whatsapp || '',
        email: epc.email || '',
        state_id: state_id || (epc.states?.[0] || null),
        state_name: state_name || epc.state_name || '',
        cluster_id: cluster_id || null,
        cluster_name,
        district_id: district_id || (epc.districts?.[0] || null),
        district_name: district_name || epc.district_name || '',
        cart_session_id,
        items,
        cart_value: numericValue,
        high_value_flag: isHighValue,
        last_activity_at: new Date(),
        status: event_type === 'checkout_initiated' ? 'checkout_initiated' : 'new_cart_lead',
        alert_flags: {
          first_cart_alerted: true,
          high_value_alerted: isHighValue,
          inactive_alerted: false
        },
        activity_history: [{
          event_type,
          summary: `Cart created with ${items.length} item(s) worth ₹${numericValue.toLocaleString('en-IN')}`,
          cart_value: numericValue,
          actor: epc.name || 'EPC',
          timestamp: new Date()
        }]
      });
    } else {
      lead.items = items;
      lead.cart_value = numericValue;
      lead.last_activity_at = new Date();
      if (isHighValue) lead.high_value_flag = true;
      if (state_id) lead.state_id = state_id;
      if (state_name) lead.state_name = state_name;
      if (district_id) lead.district_id = district_id;
      if (district_name) lead.district_name = district_name;

      if (event_type === 'checkout_initiated') {
        lead.status = 'checkout_initiated';
      } else if (event_type === 'order_converted') {
        lead.status = 'order_converted';
        lead.converted_order_id = order_id || null;
        lead.converted_at = new Date();
      } else if (event_type === 'cart_cleared' || items.length === 0) {
        lead.status = 'abandoned';
      }

      lead.activity_history.push({
        event_type,
        summary: `Cart ${event_type.replace(/_/g, ' ')} — ${items.length} item(s), ₹${numericValue.toLocaleString('en-IN')}`,
        cart_value: numericValue,
        actor: epc.name || 'EPC',
        timestamp: new Date()
      });
      await lead.save();
    }

    return res.status(200).json({ success: true, lead });
  } catch (err) {
    console.error('record_cart_lead_event error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET /admin-api/solarshop/cart-leads ─────────────────────────────────────
const get_cart_leads_dashboard = async (req, res) => {
  try {
    const { status, state_id, bde_id, epc_type, high_value, search } = req.query;
    const shopSettings = await SolarShopSettings.findOne()
      .select('cart_leads_bde_visibility_mode abandoned_cart_hours cart_reminder_consent_mode high_value_cart_threshold')
      .lean()
      .catch(() => null);
    const bdeVisibilityMode = shopSettings?.cart_leads_bde_visibility_mode || 'admin_assign_only';
    const userRole = String(req.user?.role || req.user?.user_type || '').toLowerCase();
    const isBdeRequester = userRole === 'bde' || userRole.includes('bde');

    let queryFilter = { deleted_at: null };
    if (isBdeRequester) {
      const requesterId = req.bde?._id || req.user?.id || req.user?._id;
      const requesterName = String(req.bde?.full_name || req.user?.full_name || '').trim();
      const assignedConds = [];
      if (requesterId) assignedConds.push({ assigned_bde_id: requesterId });
      if (requesterName) assignedConds.push({ assigned_bde_name: new RegExp(`^${requesterName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });

      if (bdeVisibilityMode === 'admin_assign_only') {
        queryFilter = {
          deleted_at: null,
          ...(assignedConds.length > 0 ? { $or: assignedConds } : { assigned_bde_id: null })
        };
      } else {
        // auto_visible_to_bde: assigned leads + territory state/district/cluster leads
        const bdeClusters = await FranchiseeCluster.find({
          deleted_at: null,
          is_active: true,
          $or: [{ bde_id: requesterId }, { assigned_bde_id: requesterId }]
        }).select('state_id district_ids').lean().catch(() => []);

        const bdeStates = [req.bde?.state_id, ...(req.bde?.assigned_states || []), ...bdeClusters.map((c) => c.state_id)].filter(Boolean);
        const bdeDistricts = [req.bde?.district_id, ...(req.bde?.assigned_districts || []), ...bdeClusters.flatMap((c) => c.district_ids || [])].filter(Boolean);
        const bdeStateNames = String(req.bde?.state_name || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const territoryConds = [...assignedConds];
        if (bdeDistricts.length > 0) territoryConds.push({ district_id: { $in: bdeDistricts } });
        if (bdeStates.length > 0) territoryConds.push({ state_id: { $in: bdeStates } });
        if (bdeStateNames.length > 0) {
          territoryConds.push({
            state_name: { $in: bdeStateNames.map((n) => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) }
          });
        }

        queryFilter = {
          deleted_at: null,
          ...(territoryConds.length > 0 ? { $or: territoryConds } : {})
        };
      }
    }

    const allLeads = await StoreCartLead.find(queryFilter).sort({ last_activity_at: -1 }).lean();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const cards = {
      total_leads: allLeads.length,
      today_new_leads: allLeads.filter((l) => new Date(l.created_at) >= startOfToday).length,
      active_carts: allLeads.filter((l) => !['order_converted', 'abandoned', 'lost'].includes(l.status)).length,
      high_value_carts: allLeads.filter((l) => l.high_value_flag && !['order_converted', 'lost'].includes(l.status)).length,
      abandoned_carts: allLeads.filter((l) => l.status === 'abandoned').length,
      followup_pending: allLeads.filter((l) => ['new_cart_lead', 'assigned', 'contact_pending'].includes(l.status)).length,
      coupons_sent: allLeads.filter((l) => (l.linked_coupons || []).length > 0).length,
      checkout_requests: allLeads.filter((l) => l.status === 'checkout_initiated').length,
      converted_orders: allLeads.filter((l) => l.status === 'order_converted').length,
      lost_leads: allLeads.filter((l) => l.status === 'lost').length
    };

    let filtered = allLeads;
    if (status && status !== 'all') filtered = filtered.filter((l) => l.status === status);
    if (state_id) filtered = filtered.filter((l) => String(l.state_id) === String(state_id));
    if (bde_id) filtered = filtered.filter((l) => String(l.assigned_bde_id) === String(bde_id));
    if (epc_type && epc_type !== 'all') filtered = filtered.filter((l) => l.epc_type === epc_type);
    if (high_value === 'true') filtered = filtered.filter((l) => l.high_value_flag);
    if (search) {
      const q = String(search).toLowerCase();
      filtered = filtered.filter((l) =>
        (l.lead_code || '').toLowerCase().includes(q) ||
        (l.epc_company || '').toLowerCase().includes(q) ||
        (l.contact_person || '').toLowerCase().includes(q) ||
        (l.mobile || '').includes(q)
      );
    }

    return res.status(200).json({
      success: true,
      cards,
      leads: filtered,
      settings_applied: {
        cart_leads_bde_visibility_mode: bdeVisibilityMode,
        abandoned_cart_hours: Number(shopSettings?.abandoned_cart_hours || 24),
        cart_reminder_consent_mode: shopSettings?.cart_reminder_consent_mode || 'transactional_all_promo_consent',
        high_value_cart_threshold: Number(shopSettings?.high_value_cart_threshold ?? DEFAULT_HIGH_VALUE_THRESHOLD)
      }
    });
  } catch (err) {
    console.error('get_cart_leads_dashboard error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET /admin-api/solarshop/cart-leads/:id ─────────────────────────────────
const get_cart_lead_detail = async (req, res) => {
  try {
    const lead = await StoreCartLead.findOne({ _id: req.params.id, deleted_at: null }).lean();
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found.' });

    const [epc, recentOrders, linkedOffers, allBdes, matchingClusters] = await Promise.all([
      EpcAccount.findById(lead.epc_id).select('name company_name epc_type email whatsapp status profile_completion_percent states districts').lean().catch(() => null),
      EpcOrder.find({ epc_id: lead.epc_id, deleted_at: null }).sort({ created_at: -1 }).limit(5).select('order_number total_amount order_status created_at').lean().catch(() => []),
      OfferMaster.find({ is_personal_epc_offer: true, target_epc_ids: lead.epc_id, deleted_at: null }).sort({ created_at: -1 }).select('offer_name coupon_code discount_type discount_value start_date end_date status is_active created_at').lean().catch(() => []),
      BDEProfile.find({ deleted_at: null }).sort({ full_name: 1 }).select('_id bde_id employee_id full_name name mobile_number mobile email state_id district_id state_name district_name assigned_states assigned_districts').lean().catch(() => []),
      FranchiseeCluster.find({
        deleted_at: null,
        is_active: true,
        ...(lead.state_id ? { state_id: lead.state_id } : {})
      }).select('_id bde_id assigned_bde_id district_ids state_id').lean().catch(() => [])
    ]);

    const clusterBdeIds = new Set();
    matchingClusters.forEach((c) => {
      const distMatch = !lead.district_id || (c.district_ids || []).map(String).includes(String(lead.district_id));
      if (distMatch) {
        if (c.bde_id) clusterBdeIds.add(String(c.bde_id));
        if (c.assigned_bde_id) clusterBdeIds.add(String(c.assigned_bde_id));
      }
    });

    const leadStateStr = lead.state_id ? String(lead.state_id) : '';
    const leadDistStr = lead.district_id ? String(lead.district_id) : '';
    const leadStateName = String(lead.state_name || '').trim().toLowerCase();
    const leadDistName = String(lead.district_name || '').trim().toLowerCase();
    const eligibleBdes = allBdes.map((b) => {
      const bStates = [b.state_id, ...(b.assigned_states || [])].filter(Boolean).map(String);
      const bDists = [b.district_id, ...(b.assigned_districts || [])].filter(Boolean).map(String);
      const bStateTokens = String(b.state_name || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const bDistTokens = String(b.district_name || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const isAreaMatch =
        clusterBdeIds.has(String(b._id)) ||
        (leadDistStr && bDists.includes(leadDistStr)) ||
        (leadStateStr && bStates.includes(leadStateStr)) ||
        (leadDistName && bDistTokens.includes(leadDistName)) ||
        (leadStateName && bStateTokens.includes(leadStateName));
      return {
        _id: b._id,
        full_name: b.full_name || b.name || 'BDE',
        bde_code: b.bde_id || b.employee_id || '',
        mobile: b.mobile_number || b.mobile || '',
        state_name: b.state_name || '',
        district_name: b.district_name || '',
        is_area_match: Boolean(isAreaMatch)
      };
    }).sort((a, b) => Number(b.is_area_match) - Number(a.is_area_match));

    return res.status(200).json({
      success: true,
      lead,
      epc,
      recent_orders: recentOrders,
      linked_offers: linkedOffers,
      eligible_bdes: eligibleBdes
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /admin-api/solarshop/cart-leads/:id/assign ──────────────────────────
const assign_cart_lead_bde = async (req, res) => {
  try {
    const { bde_id, bde_name } = req.body;
    const lead = await StoreCartLead.findOne({ _id: req.params.id, deleted_at: null });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found.' });

    lead.assigned_bde_id = bde_id || null;
    lead.assigned_bde_name = bde_name || '';
    if (lead.status === 'new_cart_lead') lead.status = 'assigned';
    lead.activity_history.push({
      event_type: 'assigned',
      summary: `Assigned to BDE ${bde_name || bde_id}`,
      cart_value: lead.cart_value,
      actor: req.user?.name || 'Admin',
      timestamp: new Date()
    });
    await lead.save();
    return res.status(200).json({ success: true, lead });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /admin-api/solarshop/cart-leads/:id/followup ────────────────────────
const add_cart_lead_followup = async (req, res) => {
  try {
    const { channel = 'remark', remarks = '', next_followup_at = null, new_status = null } = req.body;
    const lead = await StoreCartLead.findOne({ _id: req.params.id, deleted_at: null });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found.' });

    lead.followups.push({
      channel,
      remarks,
      next_followup_at: next_followup_at ? new Date(next_followup_at) : null,
      created_by: req.user?.name || req.user?.email || 'Admin',
      created_at: new Date()
    });
    if (new_status) lead.status = new_status;
    else if (['new_cart_lead', 'assigned', 'contact_pending'].includes(lead.status)) {
      lead.status = 'contacted';
    }
    await lead.save();
    return res.status(200).json({ success: true, lead });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─── POST /admin-api/solarshop/cart-leads/:id/quick-offer ─────────────────────
const create_quick_offer_from_lead = async (req, res) => {
  try {
    const lead = await StoreCartLead.findOne({ _id: req.params.id, deleted_at: null });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found.' });

    const {
      offer_name = '',
      coupon_code = '',
      discount_type = 'flat',
      discount_value,
      min_order_value = 0,
      min_order_qty = 1,
      max_discount_cap = null,
      validity_days = 7,
      order_tier = 'all',
      single_use_scope = 'per_offer_global',
      display_in_coupon_listing = true,
      display_as_banner = false,
      cta_label = '',
      cta_destination = '',
      selected_kit_ids = null,
      send_channels = ['email', 'whatsapp']
    } = req.body;

    if (!discount_value || Number(discount_value) <= 0) {
      return res.status(400).json({ success: false, message: 'Valid discount value is required.' });
    }

    const code = coupon_code && String(coupon_code).trim()
      ? String(coupon_code).trim().toUpperCase()
      : `SK${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const startDate = new Date();
    const endDate = new Date(Date.now() + (Number(validity_days) || 7) * 86400000);

    const leadKitIds = (lead.items || []).map((i) => i.kit_id).filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));
    const kitIds = Array.isArray(selected_kit_ids)
      ? selected_kit_ids.filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
      : leadKitIds;
    const variantIds = (lead.items || []).map((i) => i.variant_id).filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));

    const offer = await OfferMaster.create({
      offer_name: offer_name && String(offer_name).trim()
        ? String(offer_name).trim()
        : `Personal Offer for ${lead.epc_company || lead.contact_person} (${lead.lead_code})`,
      offer_type: 'coupon',
      coupon_code: code,
      discount_type,
      discount_value: Number(discount_value),
      min_order_value: Number(min_order_value || 0),
      min_order_qty: Number(min_order_qty || 1),
      max_discount_cap: max_discount_cap ? Number(max_discount_cap) : null,
      start_date: startDate,
      end_date: endDate,
      applicable_scope: kitIds.length > 0 ? 'selected_kits' : 'all_kits',
      products_applicable: kitIds,
      applicable_variants: variantIds,
      applicable_states: lead.state_id ? [lead.state_id] : [],
      order_tier,
      single_use_per_epc: single_use_scope !== 'multiple_allowed',
      single_use_scope,
      per_user_limit: 1,
      is_personal_epc_offer: true,
      target_epc_ids: [lead.epc_id],
      source_lead_id: lead._id,
      status: 'active',
      is_active: true,
      display_settings: {
        display_outside_login: false,
        display_inside_epc_login: true,
        display_as_banner: Boolean(display_as_banner),
        display_in_coupon_listing: display_in_coupon_listing !== false,
        cta_label: cta_label || '',
        cta_destination: cta_destination || ''
      }
    });

    lead.linked_coupons.push({
      offer_id: offer._id,
      coupon_code: code,
      discount_type,
      discount_value: Number(discount_value),
      sent_via: send_channels,
      sent_at: new Date()
    });
    lead.status = send_channels.length > 0 ? 'offer_sent' : 'offer_created';

    const whatsappText = `Your selected SOLARKITS products are waiting in your cart. We have a special offer available for your selected kit. Use coupon code ${code} before ${endDate.toLocaleDateString('en-IN')} to avail the eligible discount. Visit your SOLARKITS Store to complete your order.`;

    lead.followups.push({
      channel: send_channels.includes('whatsapp') ? 'whatsapp' : 'email',
      remarks: `Sent personalized coupon ${code} (${discount_type === 'percent' ? `${discount_value}%` : `₹${discount_value}`}). Msg: ${whatsappText}`,
      created_by: req.user?.name || 'Admin',
      created_at: new Date()
    });
    await lead.save();

    await EpcNotification.create({
      epc_id: lead.epc_id,
      title: `Special Offer Unlocked: ${code}`,
      message: whatsappText,
      type: 'personal_cart_offer',
      category: 'general',
      priority: 'high',
      action_label: 'Apply & Checkout',
      action_path: `/checkout?coupon=${code}`,
      metadata: { lead_id: lead._id, offer_id: offer._id, coupon_code: code }
    });

    // Dispatch actual WhatsApp & Email when selected
    const epcContact = (!lead.mobile || !lead.email)
      ? await EpcAccount.findById(lead.epc_id).select('whatsapp mobile email name company_name').lean().catch(() => null)
      : null;
    const targetPhone = lead.mobile || epcContact?.whatsapp || epcContact?.mobile || '';
    const targetEmail = lead.email || epcContact?.email || '';
    const deliveryStatus = { whatsapp: { sent: false, reason: 'not_selected' }, email: { sent: false, reason: 'not_selected' } };

    if (send_channels.includes('whatsapp')) {
      if (targetPhone) {
        deliveryStatus.whatsapp = await sendWhatsAppMessage(targetPhone, whatsappText).catch((e) => ({ sent: false, reason: e.message }));
      } else {
        deliveryStatus.whatsapp = { sent: false, reason: 'no_phone_on_lead' };
      }
    }

    if (send_channels.includes('email')) {
      if (targetEmail) {
        try {
          const transporter = createSmtpTransporter();
          const discLabel = discount_type === 'percent' ? `${discount_value}% OFF` : `₹${Number(discount_value).toLocaleString('en-IN')} OFF`;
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
                    <p style="margin:4px 0 0; font-size:12px; color:#cbd5e1;">Personalized discount for ${lead.epc_company || lead.contact_person || 'your account'}</p>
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
          console.error('Quick offer email error:', mailErr.message);
          deliveryStatus.email = { sent: false, reason: mailErr.message || 'smtp_failed' };
        }
      } else {
        deliveryStatus.email = { sent: false, reason: 'no_email_on_lead' };
      }
    }

    return res.status(201).json({
      success: true,
      message: `Personalized coupon ${code} created and dispatched.`,
      offer,
      lead,
      whatsapp_preview: whatsappText,
      delivery_status: deliveryStatus
    });
  } catch (err) {
    console.error('create_quick_offer_from_lead error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  record_cart_lead_event,
  get_cart_leads_dashboard,
  get_cart_lead_detail,
  assign_cart_lead_bde,
  add_cart_lead_followup,
  create_quick_offer_from_lead
};
