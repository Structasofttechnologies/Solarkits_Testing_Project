const mongoose = require('mongoose');
const { OfferMaster, FranchiseeCluster } = require('../models/india_solarshop_db');
const EpcOfferNotification = require('../models/india_solarshop_db/epc_offer_notifications.schema');
const EpcAccount = require('../../solarshop-india/models/india_solarshop_db/epc_accounts.schema');
const { createSmtpTransporter, getOtpFromHeader } = require('../../../utils/smtpTransporter');
const whatsappService = require('../marketing/services/whatsapp.service');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

function formatDiscountLabel(offer) {
  if (offer.discount_type === 'percent') return `${offer.discount_value}% OFF`;
  if (offer.discount_type === 'per_kit') return `₹${offer.discount_value}/kit OFF`;
  return `₹${offer.discount_value} OFF`;
}

function buildOfferReminderText(offer, daysRemaining) {
  const custom = (offer.notification_settings?.custom_message || '').trim();
  const codePart = offer.coupon_code ? ` (Code: ${offer.coupon_code})` : '';
  const expiryText = daysRemaining === 0
    ? 'expires today'
    : daysRemaining === 1
      ? 'expires tomorrow'
      : `expires in ${daysRemaining} days`;

  if (custom) {
    return `${custom} — ${offer.offer_name}${codePart} (${expiryText}).`;
  }
  return `Reminder: Your SolarKits offer "${offer.offer_name}"${codePart} (${formatDiscountLabel(offer)}) ${expiryText}. Apply it before ${new Date(offer.end_date).toLocaleDateString('en-IN')}.`;
}

async function resolveEligibleEpcsForOffer(offer) {
  const query = {
    deleted_at: null,
    is_archived: { $ne: true },
    parent_account_id: null,
  };

  if (Array.isArray(offer.target_epc_ids) && offer.target_epc_ids.length > 0) {
    query._id = { $in: offer.target_epc_ids };
  }
  if (Array.isArray(offer.redeemed_epc_ids) && offer.redeemed_epc_ids.length > 0) {
    query._id = query._id
      ? { ...query._id, $nin: offer.redeemed_epc_ids }
      : { $nin: offer.redeemed_epc_ids };
  }
  if (Array.isArray(offer.applicable_states) && offer.applicable_states.length > 0) {
    query.states = { $in: offer.applicable_states };
  }
  if (Array.isArray(offer.applicable_clusters) && offer.applicable_clusters.length > 0) {
    const clusters = await FranchiseeCluster.find({ _id: { $in: offer.applicable_clusters } })
      .select('district_ids')
      .lean()
      .catch(() => []);
    const districtIds = clusters.flatMap((c) => c.district_ids || []).filter(Boolean);
    if (districtIds.length > 0) {
      query.districts = { $in: districtIds };
    }
  }

  return EpcAccount.find(query)
    .select('_id name email whatsapp')
    .limit(500)
    .lean();
}

async function processOfferNotifications() {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const now = new Date();
    const activeOffers = await OfferMaster.find({
      deleted_at: null,
      is_active: true,
      status: { $nin: ['draft', 'disabled', 'expired'] },
      'notification_settings.enabled': true,
      start_date: { $lte: now },
      end_date: { $gte: now },
    }).lean();

    if (!activeOffers.length) return;

    let transporter = null;
    const getTransporter = () => {
      if (!transporter) transporter = createSmtpTransporter();
      return transporter;
    };

    for (const offer of activeOffers) {
      const settings = offer.notification_settings || {};
      const channels = Array.isArray(settings.channels) ? settings.channels : [];
      if (channels.length === 0) continue;

      const repeatDays = Math.max(1, Number(settings.repeat_interval_days) || 3);
      const expiryAlerts = Array.isArray(settings.expiry_alert_days_before) ? settings.expiry_alert_days_before : [];
      const daysRemaining = Math.max(0, Math.ceil((new Date(offer.end_date).getTime() - now.getTime()) / ONE_DAY_MS));
      const isExpiryAlertDay = expiryAlerts.includes(daysRemaining);

      const epcs = await resolveEligibleEpcsForOffer(offer);
      if (!epcs.length) continue;

      const title = `${offer.offer_name} — ${daysRemaining <= 1 ? 'Expiring Soon!' : `${daysRemaining} days left`}`;
      const message = buildOfferReminderText(offer, daysRemaining);

      for (const epc of epcs) {
        for (const channel of channels) {
          const lastLog = await EpcOfferNotification.findOne({
            offer_id: offer._id,
            epc_id: epc._id,
            channel,
          })
            .sort({ sent_at: -1 })
            .lean();

          if (lastLog) {
            const elapsedMs = now.getTime() - new Date(lastLog.sent_at).getTime();
            const alreadySentTodayForThreshold = isExpiryAlertDay && elapsedMs < ONE_DAY_MS && lastLog.days_remaining === daysRemaining;
            if (alreadySentTodayForThreshold) continue;
            if (!isExpiryAlertDay && elapsedMs < repeatDays * ONE_DAY_MS) continue;
          }

          let deliveryStatus = 'sent';
          let errorMessage = null;

          if (channel === 'email') {
            if (!epc.email) {
              deliveryStatus = 'skipped';
            } else {
              try {
                await getTransporter().sendMail({
                  from: getOtpFromHeader('SolarKits Offers'),
                  to: epc.email,
                  subject: title,
                  text: message,
                });
              } catch (mailErr) {
                deliveryStatus = 'failed';
                errorMessage = mailErr.message;
              }
            }
          } else if (channel === 'whatsapp') {
            if (!epc.whatsapp) {
              deliveryStatus = 'skipped';
            } else {
              try {
                await whatsappService.sendTextMessage({ to: epc.whatsapp, text: message });
              } catch (waErr) {
                deliveryStatus = 'failed';
                errorMessage = waErr.message;
              }
            }
          }

          await EpcOfferNotification.create({
            offer_id: offer._id,
            epc_id: epc._id,
            channel,
            coupon_code: offer.coupon_code || null,
            offer_name: offer.offer_name,
            title,
            message,
            days_remaining: daysRemaining,
            offer_end_date: offer.end_date,
            is_read: false,
            delivery_status: deliveryStatus,
            error_message: errorMessage,
            sent_at: now,
          });
        }
      }
    }
  } catch (err) {
    console.error('[OfferNotificationScheduler] error:', err.message);
  }
}

let timer = null;
function initOfferNotificationScheduler() {
  if (timer) return;
  setTimeout(() => { processOfferNotifications().catch(() => {}); }, 30 * 1000);
  timer = setInterval(() => { processOfferNotifications().catch(() => {}); }, CHECK_INTERVAL_MS);
}

module.exports = {
  initOfferNotificationScheduler,
  processOfferNotifications,
};
