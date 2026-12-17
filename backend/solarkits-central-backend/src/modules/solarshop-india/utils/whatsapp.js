const twilio = require("twilio");

const client = twilio(
  process.env.TWILIO_SID,
  process.env.TWILIO_AUTH_TOKEN
);

const sendWhatsAppOTP = async (phone, customOtpOrMessage, expiryMinutes = 10) => {
  try {
    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    const validMinutes = Number.isFinite(Number(expiryMinutes)) && Number(expiryMinutes) > 0 ? Number(expiryMinutes) : 10;
    let otp;
    let body;

    if (!customOtpOrMessage) {
      otp = Math.floor(100000 + Math.random() * 900000).toString();
      body = `Your SolarKits verification OTP is: ${otp}\n\nValid for ${validMinutes} minutes. Do not share with anyone.`;
    } else if (/^\d{4,6}$/.test(String(customOtpOrMessage).trim())) {
      otp = String(customOtpOrMessage).trim();
      body = `Your SolarKits verification OTP is: ${otp}\n\nValid for ${validMinutes} minutes. Do not share with anyone.`;
    } else {
      otp = Math.floor(100000 + Math.random() * 900000).toString();
      body = String(customOtpOrMessage);
    }

    await client.messages.create({
      body,
      from: `whatsapp:${process.env.TWILIO_WHATSAPP_NUMBER}`,
      to: `whatsapp:+91${cleanPhone}`,
    });

    return otp;

  } catch (error) {
    console.error("WhatsApp OTP Error:", error.message || error);
    throw new Error("WHATSAPP_OTP_FAILED");
  }
};

/**
 * Sends a transactional WhatsApp message (payment updates, order alerts, etc.)
 * to an EPC's registered 10-digit Indian mobile/WhatsApp number.
 */
const sendWhatsAppMessage = async (phone, message) => {
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
  if (cleanPhone.length !== 10 || !message) {
    return { sent: false, reason: 'invalid_phone_or_message' };
  }
  if (!process.env.TWILIO_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_WHATSAPP_NUMBER) {
    console.warn('[WhatsApp] Twilio credentials missing; skipping WhatsApp dispatch.');
    return { sent: false, reason: 'twilio_not_configured' };
  }
  try {
    const res = await client.messages.create({
      body: String(message),
      from: `whatsapp:${process.env.TWILIO_WHATSAPP_NUMBER}`,
      to: `whatsapp:+91${cleanPhone}`,
    });
    return { sent: true, sid: res?.sid || null, phone: cleanPhone };
  } catch (error) {
    console.error('WhatsApp Message Error:', error.message || error);
    return { sent: false, reason: error.message || 'whatsapp_send_failed' };
  }
};

module.exports = { sendWhatsAppOTP, sendWhatsAppMessage };
