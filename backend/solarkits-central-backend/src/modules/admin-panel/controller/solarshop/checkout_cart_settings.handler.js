const { SolarShopSettings, InventoryReservation, WarehouseComboKit } = require('../../models/india_solarshop_db');
const WarehouseStock = require('../../models/company_warehouse_db/WarehouseStock.schema') || null;

// Helper to ensure settings exist
const getOrCreateSettings = async () => {
  let settings = await SolarShopSettings.findOne({});
  if (!settings) {
    settings = await SolarShopSettings.create({
      enable_checkout_timer: true,
      checkout_timer_duration: 20,
      combokit_bulk_panels_limit: 30,
      gst_rate: 12
    });
  }
  return settings;
};

const get_settings = async (req, res) => {
  try {
    const settings = await getOrCreateSettings();
    return res.status(200).json({ status: 'success', data: settings });
  } catch (error) {
    console.error("get_settings error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const update_settings = async (req, res) => {
  try {
    const settings = await getOrCreateSettings();
    const updatedData = req.body;

    // Update setting fields
    if (updatedData.enable_checkout_timer !== undefined) settings.enable_checkout_timer = updatedData.enable_checkout_timer;
    if (updatedData.checkout_timer_duration !== undefined) settings.checkout_timer_duration = updatedData.checkout_timer_duration;
    if (updatedData.combokit_bulk_panels_limit !== undefined) settings.combokit_bulk_panels_limit = updatedData.combokit_bulk_panels_limit;
    if (updatedData.gst_rate !== undefined) settings.gst_rate = updatedData.gst_rate;

    // Boss Decision Points & Cart / Coupon / Dashboard Rules
    if (updatedData.epc_cart_approval_validity_hours !== undefined) {
      settings.epc_cart_approval_validity_hours = Math.max(1, Math.min(720, Number(updatedData.epc_cart_approval_validity_hours) || 48));
    }
    if (['super_admin_with_reason', 'strict_block'].includes(updatedData.duplicate_coupon_override_mode)) {
      settings.duplicate_coupon_override_mode = updatedData.duplicate_coupon_override_mode;
    }
    if (updatedData.high_value_cart_threshold !== undefined) {
      settings.high_value_cart_threshold = Math.max(0, Number(updatedData.high_value_cart_threshold) || 0);
    }
    if (updatedData.abandoned_cart_hours !== undefined) {
      settings.abandoned_cart_hours = Math.max(1, Math.min(720, Number(updatedData.abandoned_cart_hours) || 24));
    }
    if (['transactional_all_promo_consent', 'marketing_consent_only'].includes(updatedData.cart_reminder_consent_mode)) {
      settings.cart_reminder_consent_mode = updatedData.cart_reminder_consent_mode;
    }
    if (['phase1_core_only', 'all_sections'].includes(updatedData.dashboard_phase_mode)) {
      settings.dashboard_phase_mode = updatedData.dashboard_phase_mode;
    }
    if (['admin_assign_only', 'auto_visible_to_bde'].includes(updatedData.cart_leads_bde_visibility_mode)) {
      settings.cart_leads_bde_visibility_mode = updatedData.cart_leads_bde_visibility_mode;
    }

    settings.updated_at = new Date();
    await settings.save();

    return res.status(200).json({ status: 'success', data: settings });
  } catch (error) {
    console.error("update_settings error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

const get_reservation_metrics = async (req, res) => {
  try {
    const now = new Date();

    // Fetch active reservations
    const activeReservations = await InventoryReservation.find({
      status: 'reserved',
      expiry_time: { $gt: now }
    }).populate('product_id').lean();

    // Fetch booked reservations
    const bookedReservations = await InventoryReservation.find({
      status: 'booked'
    }).populate('product_id').lean();

    const activeReservedQty = activeReservations.reduce((sum, r) => sum + r.quantity, 0);
    const bookedQty = bookedReservations.reduce((sum, r) => sum + r.quantity, 0);
    const activeTimersCount = activeReservations.length;

    // Get list of unique product IDs and their details
    const reservedProductsMap = {};
    activeReservations.forEach(r => {
      if (r.product_id) {
        const idStr = r.product_id._id.toString();
        if (!reservedProductsMap[idStr]) {
          reservedProductsMap[idStr] = {
            id: idStr,
            name: r.product_id.name || 'Unnamed Kit',
            reservedQty: 0,
            bookedQty: 0
          };
        }
        reservedProductsMap[idStr].reservedQty += r.quantity;
      }
    });

    bookedReservations.forEach(r => {
      if (r.product_id) {
        const idStr = r.product_id._id.toString();
        if (!reservedProductsMap[idStr]) {
          reservedProductsMap[idStr] = {
            id: idStr,
            name: r.product_id.name || 'Unnamed Kit',
            reservedQty: 0,
            bookedQty: 0
          };
        }
        reservedProductsMap[idStr].bookedQty += r.quantity;
      }
    });

    const productMetrics = Object.values(reservedProductsMap);

    // Fallback or actual available stock estimate (total active kits count)
    const totalActiveKitsCount = await WarehouseComboKit.countDocuments({ is_active: true, deleted_at: null });

    return res.status(200).json({
      status: 'success',
      data: {
        activeReservedQty,
        bookedQty,
        activeTimersCount,
        productMetrics,
        totalActiveKitsCount
      }
    });
  } catch (error) {
    console.error("get_reservation_metrics error:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

module.exports = {
  get_settings,
  update_settings,
  get_reservation_metrics
};
