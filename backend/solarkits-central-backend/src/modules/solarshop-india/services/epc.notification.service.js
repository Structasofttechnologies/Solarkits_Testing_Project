'use strict';

const mongoose = require('mongoose');
const EpcNotification = require('../../admin-panel/models/india_solarshop_db/epc_notifications.schema');
const EpcAccount = require('../models/india_solarshop_db/epc_accounts.schema');
const { sendWhatsAppMessage } = require('../utils/whatsapp');

/**
 * Persists an EPC transactional notification (shown in the EPC Notification Bell)
 * and optionally dispatches a WhatsApp message to the EPC's registered number.
 * Non-fatal: never throws to avoid breaking payment/order flows.
 */
const notifyEpcTransaction = async ({
  epcId,
  title,
  message,
  type = 'payment_update',
  category = 'payment',
  priority = 'high',
  action_label = 'View Orders',
  action_path = '/po-orders',
  metadata = {},
  sendWhatsapp = true,
  whatsappMessage = null,
}) => {
  try {
    if (!epcId || !mongoose.Types.ObjectId.isValid(epcId) || !title || !message) {
      return null;
    }

    let whatsappPhone = null;
    let whatsappSent = false;

    const account = await EpcAccount.findById(epcId)
      .select('whatsapp registered_whatsapp full_name company_name')
      .lean()
      .catch(() => null);

    if (account && sendWhatsapp) {
      const targetPhone = account.registered_whatsapp || account.whatsapp;
      if (targetPhone) {
        const waBody = whatsappMessage || `*SolarKits Payment Update*\n${title}\n\n${message}`;
        const waRes = await sendWhatsAppMessage(targetPhone, waBody);
        whatsappSent = Boolean(waRes?.sent);
        whatsappPhone = waRes?.phone || String(targetPhone).replace(/\D/g, '').slice(-10) || null;
      }
    }

    const doc = await EpcNotification.create({
      epc_id: epcId,
      title,
      message,
      type,
      category,
      priority,
      action_label,
      action_path,
      metadata,
      whatsapp_sent: whatsappSent,
      whatsapp_phone: whatsappPhone,
      is_read: false,
      read_at: null,
      deleted_at: null,
    });

    return doc;
  } catch (err) {
    console.warn('[notifyEpcTransaction Warning]:', err.message);
    return null;
  }
};

module.exports = { notifyEpcTransaction };
