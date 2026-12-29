const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { withSchedulerLock } = require('../../../utils/schedulerLock');
const { bump: bumpSyncScope } = require('../../../utils/syncVersion.util');

const runWarehouseAutoSubmit = async () => {
  const now = new Date();
  // Find warehouses whose status is 2 (Awaiting Information) and due_date is in the past
  const expiredWarehouses = await CompanyWarehouse.find({
    status: 2,
    due_date: { $ne: null, $lte: now }
  });

  if (expiredWarehouses.length > 0) {
    console.log(`⏰ Found ${expiredWarehouses.length} warehouses with expired due dates. Auto-submitting...`);
    for (const warehouse of expiredWarehouses) {
      warehouse.status = 3; // In Review
      warehouse.due_date = null; // Clear due date since it's submitted
      await warehouse.save();
      console.log(`⏰ Warehouse ${warehouse.warehouse_code} has been auto-submitted.`);
    }
    bumpSyncScope(['warehouses', 'notifications']);
  }
};

const startScheduler = () => {
  const timer = setInterval(() => withSchedulerLock('warehouse_auto_submit', 55000, runWarehouseAutoSubmit), 60000); // Check every 60 seconds
  if (typeof timer.unref === 'function') timer.unref();
};

startScheduler();
