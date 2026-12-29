const SupplierTatConfig = require('../models/management/supplier_tat_config.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const ServiceTicket = require('../../solarshop-india/models/india_solarshop_db/solarkits_service_tickets.schema');
const { emitNotification } = require('./supplierNotification.service');

/**
 * Automated TAT Tracker & Trigger Evaluator (Plan A — Section 10)
 * Evaluates live open PurchaseOrders & routed ServiceTickets against saved
 * supplier_tat_configs and emits real-time alerts for all 7 triggers.
 */
const resolveTatConfig = (configs, po) => {
    const supId = po.supplier_id?.toString();
    const whId = po.warehouse_id?.toString();
    const ot = po.order_type || 'all';
    return configs.find(c => c.scope === 'supplier' && c.supplier_id?.toString() === supId && (c.order_type === ot || c.order_type === 'all'))
        || configs.find(c => c.scope === 'warehouse' && c.warehouse_id?.toString() === whId && (c.order_type === ot || c.order_type === 'all'))
        || configs.find(c => c.scope === 'global' && (c.order_type === ot || c.order_type === 'all'))
        || null;
};

const runTatChecks = async () => {
    const now = Date.now();
    const [configs, openPos, openTickets] = await Promise.all([
        SupplierTatConfig.find({ is_active: true }).lean(),
        PurchaseOrder.find({ status: { $in: ['pending', 'accepted', 'invoiced'] } }).lean(),
        ServiceTicket.find({
            deleted_at: null,
            assigned_supplier_id: { $ne: null },
            ticket_status: { $nin: ['closed', 'resolved', 'rejected'] }
        }).lean().catch(() => [])
    ]);

    const alertsEmitted = [];
    const delayCountsBySupplier = new Map();
    const todayKey = new Date().toISOString().slice(0, 10);

    for (const po of openPos) {
        const cfg = resolveTatConfig(configs, po);
        const triggers = cfg?.triggers || [];
        const findTrig = (key) => triggers.find(t => t.event_key === key && t.is_enabled);
        const createdMs = new Date(po.created_at || now).getTime();
        const ageHours = (now - createdMs) / 3600000;
        const expDelivMs = po.expected_delivery_date
            ? new Date(po.expected_delivery_date).getTime()
            : (po.timeline ? new Date(po.timeline).getTime() : createdMs + ((cfg?.expected_tat_days ?? 7) * 86400000));
        const hoursToDeliv = (expDelivMs - now) / 3600000;

        let newTatStatus = po.tat_status || 'on_track';

        // 1. Acceptance Pending Reminder
        const accTrig = findTrig('acceptance_pending');
        if (po.status === 'pending' && accTrig && ageHours >= (Number(accTrig.threshold_value) || 24)) {
            alertsEmitted.push({ type: 'acceptance_pending', po_number: po.po_number, supplier_id: po.supplier_id });
            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: po.supplier_id,
                event_key: 'acceptance_pending',
                title: `Acceptance Pending: ${po.po_number}`,
                message: `PO ${po.po_number} has been waiting for acceptance for ${Math.round(ageHours)} hours.`,
                dedup_key: `acceptance_pending:${po._id}:${todayKey}`,
                meta: { po_id: po._id, po_number: po.po_number }
            });
        }

        // 2. Dispatch Approaching
        const appTrig = findTrig('dispatch_approaching');
        if (['accepted', 'invoiced'].includes(po.status) && !po.actual_dispatch_date && appTrig && hoursToDeliv > 0 && hoursToDeliv <= (Number(appTrig.threshold_value) || 24)) {
            newTatStatus = 'approaching';
            alertsEmitted.push({ type: 'dispatch_approaching', po_number: po.po_number, supplier_id: po.supplier_id });
            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: po.supplier_id,
                event_key: 'dispatch_approaching',
                title: `Dispatch Deadline Approaching: ${po.po_number}`,
                message: `Dispatch for ${po.po_number} is due in ${Math.round(hoursToDeliv)} hours.`,
                dedup_key: `dispatch_approaching:${po._id}:${todayKey}`,
                meta: { po_id: po._id, po_number: po.po_number }
            });
        }

        // 3. Dispatch / Delivery Overdue
        if (hoursToDeliv < 0) {
            const delayDays = Math.max(1, Math.ceil(Math.abs(hoursToDeliv) / 24));
            newTatStatus = po.actual_dispatch_date ? 'delivery_overdue' : 'dispatch_overdue';
            const sid = po.supplier_id?.toString();
            if (sid) delayCountsBySupplier.set(sid, (delayCountsBySupplier.get(sid) || 0) + 1);

            const overdueKey = po.actual_dispatch_date ? 'delivery_overdue' : 'dispatch_overdue';
            if (findTrig(overdueKey)) {
                alertsEmitted.push({ type: overdueKey, po_number: po.po_number, delay_days: delayDays });
                await emitNotification({
                    recipient_type: 'admin',
                    event_key: overdueKey,
                    title: `TAT Overdue (${delayDays}d): ${po.po_number}`,
                    message: `PO ${po.po_number} is ${delayDays} day(s) overdue (${overdueKey.replace('_', ' ')}).`,
                    dedup_key: `${overdueKey}:${po._id}:${todayKey}`,
                    meta: { po_id: po._id, po_number: po.po_number, delay_days: delayDays }
                });
            }
            if (po.tat_status !== newTatStatus || po.delay_days !== delayDays) {
                await PurchaseOrder.findByIdAndUpdate(po._id, { $set: { tat_status: newTatStatus, delay_days: delayDays } });
            }
        } else if (po.tat_status !== newTatStatus) {
            await PurchaseOrder.findByIdAndUpdate(po._id, { $set: { tat_status: newTatStatus } });
        }
    }

    // 4. Repeated Delays Escalation
    for (const [sid, count] of delayCountsBySupplier.entries()) {
        const cfg = configs.find(c => c.scope === 'supplier' && c.supplier_id?.toString() === sid)
            || configs.find(c => c.scope === 'global');
        const repTrig = cfg?.triggers?.find(t => t.event_key === 'repeated_delay_escalation' && t.is_enabled);
        if (repTrig && count >= (Number(repTrig.threshold_value) || 3)) {
            alertsEmitted.push({ type: 'repeated_delay_escalation', supplier_id: sid, delayed_count: count });
            await emitNotification({
                recipient_type: 'admin',
                event_key: 'repeated_delay_escalation',
                title: `Repeated Delay Escalation (${count} POs)`,
                message: `Supplier ${sid} currently has ${count} overdue purchase orders.`,
                dedup_key: `repeated_delay:${sid}:${todayKey}`,
                meta: { supplier_id: sid, delayed_count: count }
            });
        }
    }

    // 5. Service TAT Overdue
    for (const t of openTickets) {
        const deadline = t.tat_deadline ? new Date(t.tat_deadline).getTime() : (new Date(t.created_at || now).getTime() + (t.resolution_tat_hours || 48) * 3600000);
        if (now > deadline) {
            if (!t.is_overdue) {
                await ServiceTicket.findByIdAndUpdate(t._id, { $set: { is_overdue: true } });
            }
            alertsEmitted.push({ type: 'service_tat_overdue', ticket_number: t.ticket_number });
            await emitNotification({
                recipient_type: 'admin',
                event_key: 'service_tat_overdue',
                title: `Service TAT Overdue: ${t.ticket_number}`,
                message: `Service ticket ${t.ticket_number} has crossed its SLA resolution deadline.`,
                dedup_key: `service_tat_overdue:${t._id}:${todayKey}`,
                meta: { ticket_id: t._id, ticket_number: t.ticket_number }
            });
        }
    }

    return {
        checked_pos: openPos.length,
        checked_tickets: openTickets.length,
        alerts_emitted: alertsEmitted.length,
        details: alertsEmitted
    };
};

module.exports = { runTatChecks };
