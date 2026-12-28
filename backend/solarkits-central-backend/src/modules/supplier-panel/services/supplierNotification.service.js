const SupplierNotification = require('../models/management/supplier_notifications.schema');
const SupplierOverallSettings = require('../models/management/supplier_overall_settings.schema');
const Supplier = require('../models/supplier.schema');
const { bump: bumpSyncScope } = require('../../../utils/syncVersion.util');

/**
 * Non-blocking unified notification emitter (Admin ↔ Supplier).
 * Supports deduplication via dedup_key, SSE instant refresh, and optional
 * Email (nodemailer) / WhatsApp (twilio) dispatch gated by Overall Settings.
 */
const emitNotification = async ({ recipient_type, supplier_id = null, event_key, title, message, meta = {}, dedup_key = null }) => {
    try {
        if (dedup_key) {
            const exists = await SupplierNotification.findOne({ dedup_key }).select('_id').lean();
            if (exists) return exists;
        }

        const doc = await SupplierNotification.create({
            recipient_type,
            supplier_id,
            event_key,
            title,
            message,
            dedup_key,
            meta
        });
        bumpSyncScope(['suppliers']);

        // Best-effort Email / WhatsApp hooks driven dynamically by Overall Settings
        setImmediate(async () => {
            try {
                const settings = await SupplierOverallSettings.findOne({ config_key: 'GLOBAL' }).lean();
                if (!settings?.channels?.email && !settings?.channels?.whatsapp) return;
                if (recipient_type !== 'supplier' || !supplier_id) return;
                const sup = await Supplier.findById(supplier_id).select('email phone phone_code company_name').lean();
                if (!sup) return;
                if (settings.channels?.email && sup.email) {
                    const mailer = require('../../solarshop-india/utils/nodemailer');
                    if (typeof mailer?.sendMail === 'function') {
                        await mailer.sendMail({ to: sup.email, subject: `[SOLARKITS] ${title}`, text: message }).catch(() => {});
                    }
                }
                if (settings.channels?.whatsapp && sup.phone && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_FROM) {
                    const twilio = require('twilio');
                    const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
                    const toPhone = `${sup.phone_code || '+91'}${String(sup.phone).replace(/\D/g, '').slice(-10)}`;
                    await client.messages.create({
                        from: process.env.TWILIO_WHATSAPP_FROM,
                        to: `whatsapp:${toPhone}`,
                        body: `*SOLARKITS:* ${title}\n${message}`
                    }).catch(() => {});
                }
            } catch (_) { /* non-blocking */ }
        });

        return doc;
    } catch (err) {
        console.error('[supplierNotification] emitNotification error:', err?.message || err);
        return null;
    }
};

module.exports = { emitNotification };
