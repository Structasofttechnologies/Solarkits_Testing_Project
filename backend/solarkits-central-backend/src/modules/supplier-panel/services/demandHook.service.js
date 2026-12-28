const { recalculateDemandAlerts } = require('./demandSupplyEngine.service');

// Debounce map: prevents duplicate recalculations during rapid bursts
const pendingTimers = new Map();
const DEBOUNCE_MS = 4000;

/**
 * Non-blocking, fire-and-forget demand alert trigger.
 * Safe to call from any EpcOrder, FpoOrder, PurchaseOrder, or WarehouseStock flow
 * without ever blocking or failing the caller.
 */
const triggerDemandRecalcAsync = ({ warehouseId = null, orderType = null } = {}) => {
    const key = `${warehouseId || 'ALL'}::${orderType || 'all'}`;
    if (pendingTimers.has(key)) return;

    const timer = setTimeout(async () => {
        pendingTimers.delete(key);
        try {
            await recalculateDemandAlerts({ warehouseId, orderTypeFilter: orderType });
        } catch (err) {
            console.error('[demandHook] async recalc failed:', err?.message || err);
        }
    }, DEBOUNCE_MS);

    if (typeof timer.unref === 'function') timer.unref();
    pendingTimers.set(key, timer);
};

module.exports = { triggerDemandRecalcAsync };
