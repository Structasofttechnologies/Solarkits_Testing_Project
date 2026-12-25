const SupplierNotification = require('../models/management/supplier_notifications.schema');
const { bump: bumpSyncScope } = require('../../../utils/syncVersion.util');

/**
 * Non-blocking notification emitter (Admin ↔ Supplier).
 * Also bumps 'suppliers' SSE scope so both open portals refresh instantly.
 */
const emitNotification = async ({ recipient_type, supplier_id = null, event_key, title, message, meta = {} }) => {
    try {
        const doc = await SupplierNotification.create({
            recipient_type,
            supplier_id,
            event_key,
            title,
            message,
            meta
        });
        bumpSyncScope(['suppliers']);
        return doc;
    } catch (err) {
        console.error('[supplierNotification] emitNotification error:', err?.message || err);
        return null;
    }
};

module.exports = { emitNotification };
