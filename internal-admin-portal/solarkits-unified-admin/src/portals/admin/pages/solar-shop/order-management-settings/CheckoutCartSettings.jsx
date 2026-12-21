import { useState, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import {
  FaSlidersH, FaSave, FaHourglassHalf, FaPercent
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import Loader from "@/components/Loader";
import CustomInput from "@/components/CustomInput";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL;

export default function CheckoutCartSettings() {
  const dispatch = useDispatch();
  const token = useSelector((state) => state.auth.token);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState({
    enable_checkout_timer: true,
    checkout_timer_duration: 20,
    gst_rate: 12,
    epc_cart_approval_validity_hours: 48,
    duplicate_coupon_override_mode: "super_admin_with_reason",
    high_value_cart_threshold: 200000,
    abandoned_cart_hours: 24,
    cart_reminder_consent_mode: "transactional_all_promo_consent",
    dashboard_phase_mode: "phase1_core_only",
    cart_leads_bde_visibility_mode: "admin_assign_only",
  });

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/solarshop/checkout-cart-settings?req_for=view&unique_id=ADM_ORDER_SETTINGS`, { headers: authHeaderObj() });
      if (res.data?.status === "success" && res.data.data) {
        setSettings(res.data.data);
      }
    } catch (error) {
      console.error("Error loading checkout settings:", error);
      dispatch(setAlert({ type: "error", message: "Failed to load checkout settings." }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchSettings();
    }
  }, [token]);

  const handleSave = async (e) => {
    e.preventDefault();

    // Validations
    if (settings.checkout_timer_duration < 5 || settings.checkout_timer_duration > 60) {
      dispatch(setAlert({ type: "warning", message: "Checkout timer duration must be between 5 and 60 minutes." }));
      return;
    }
    if (settings.gst_rate !== undefined && (settings.gst_rate < 0 || settings.gst_rate > 28)) {
      dispatch(setAlert({ type: "warning", message: "Default GST rate must be between 0% and 28%." }));
      return;
    }

    setSaving(true);
    try {
      const res = await axios.put(`${API_URL}/solarshop/checkout-cart-settings?req_for=edit&unique_id=ADM_ORDER_SETTINGS`, settings, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Checkout settings saved successfully!" }));
        setSettings(res.data.data);
      }
    } catch (error) {
      console.error("Error saving checkout settings:", error);
      dispatch(setAlert({ type: "error", message: "Failed to save checkout settings." }));
    } finally {
      setSaving(false);
    }
  };

  const handleChange = (key, val) => {
    setSettings(prev => ({
      ...prev,
      [key]: val
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-surface p-6 rounded-xl border border-border shadow-sm">
        <h2 className="text-2xl font-bold text-text-primary flex items-center gap-2">
          <FaSlidersH className="text-primary" /> Checkout, Cart Leads &amp; Business Rule Settings
        </h2>
        <p className="text-text-secondary text-sm">
          Configure checkout reservation timers, GST fallback, cart approval validity, coupon conflict rules, abandoned/high-value cart alerts, BDE lead assignment visibility, and dashboard phase mode.
        </p>
      </div>

      {loading ? (
        <Loader text="Loading settings..." />
      ) : (
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 max-w-4xl">

          {/* Checkout Reservation Settings */}
          <div className="bg-surface p-6 rounded-xl border border-border shadow-sm space-y-4">
            <h3 className="font-bold text-text-primary text-lg flex items-center gap-2 border-b border-border pb-3">
              <FaHourglassHalf className="text-primary" /> Checkout Reservation Settings
            </h3>

            <CustomInput
              label="Reservation Duration (Minutes) *"
              type="number"
              value={settings.checkout_timer_duration}
              onChange={(e) => handleChange("checkout_timer_duration", Number(e.target.value))}
              min="5"
              max="60"
              required
              helperText="Minimum 5 minutes, Maximum 60 minutes."
            />

          </div>

          {/* Platform Default GST Tax Settings */}
          <div className="bg-surface p-6 rounded-xl border border-border shadow-sm space-y-4">
            <h3 className="font-bold text-text-primary text-lg flex items-center gap-2 border-b border-border pb-3">
              <FaPercent className="text-primary" /> Platform Default GST Tax Settings
            </h3>

            <CustomInput
              label="Default Platform GST Rate (%) *"
              type="number"
              step="0.1"
              value={settings.gst_rate !== undefined ? settings.gst_rate : 12}
              onChange={(e) => handleChange("gst_rate", Number(e.target.value))}
              min="0"
              max="28"
              required
              helperText="Fallback GST rate for equipment/kits when no specific warehouse margin GST rate is defined. Standard goods: 12% | Concessional: 5% | Composite Turnkey: 13.8% | Standard Service: 18%."
            />
          </div>

          {/* Boss Decision Points & Business Rules */}
          <div className="bg-surface p-6 rounded-xl border border-border shadow-sm space-y-5">
            <div className="border-b border-border pb-3">
              <h3 className="font-bold text-text-primary text-lg flex items-center gap-2">
                <FaSlidersH className="text-primary" /> Cart, Coupon, BDE Lead &amp; Dashboard Rules
              </h3>
              <p className="text-xs text-text-secondary mt-0.5">
                Choose your preferred policy or customize thresholds anytime. Changes apply immediately.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* 1. EPC Admin Cart Approval Validity */}
              <CustomInput
                label="1. EPC Admin Cart Approval Validity (Hours) *"
                type="number"
                value={settings.epc_cart_approval_validity_hours ?? 48}
                onChange={(e) => handleChange("epc_cart_approval_validity_hours", Number(e.target.value))}
                min="1"
                max="720"
                required
                helperText="Default: 24 to 48 hours. Approval expires after this duration."
              />

              {/* 2. Duplicate Coupon Override */}
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-text-primary">
                  2. Duplicate / Overlapping Coupon Rule
                </label>
                <select
                  value={settings.duplicate_coupon_override_mode || "super_admin_with_reason"}
                  onChange={(e) => handleChange("duplicate_coupon_override_mode", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-background text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="super_admin_with_reason">Allow Super Admin Override with Reason</option>
                  <option value="strict_block">Strict Block (No Override Allowed)</option>
                </select>
                <p className="text-xs text-text-secondary">
                  Controls whether overlapping coupons can be overridden with a reason or strictly blocked.
                </p>
              </div>

              {/* 3. High-Value Cart Alert Threshold */}
              <CustomInput
                label="3. High-Value Cart Alert Threshold (₹) *"
                type="number"
                value={settings.high_value_cart_threshold ?? 200000}
                onChange={(e) => handleChange("high_value_cart_threshold", Number(e.target.value))}
                min="0"
                step="5000"
                required
                helperText="Carts at or above this ₹ amount trigger an immediate High-Value Cart alert (default: ₹2,00,000)."
              />

              {/* 4. Abandoned Cart Time */}
              <CustomInput
                label="4. Abandoned Cart Inactive Time (Hours) *"
                type="number"
                value={settings.abandoned_cart_hours ?? 24}
                onChange={(e) => handleChange("abandoned_cart_hours", Number(e.target.value))}
                min="1"
                max="720"
                required
                helperText="Carts inactive for this many hours are marked Abandoned and queued for reminders (default: 24h)."
              />

              {/* 5. WhatsApp / Email Consent */}
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-text-primary">
                  5. WhatsApp / Email Cart Reminder Consent
                </label>
                <select
                  value={settings.cart_reminder_consent_mode || "transactional_all_promo_consent"}
                  onChange={(e) => handleChange("cart_reminder_consent_mode", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-background text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="transactional_all_promo_consent">
                    Transactional Alerts to All + Promotional with Consent
                  </option>
                  <option value="marketing_consent_only">
                    Only EPCs with Marketing Permission
                  </option>
                </select>
                <p className="text-xs text-text-secondary">
                  Choose whether transactional cart alerts go to all EPCs or only those with marketing consent.
                </p>
              </div>

              {/* 6. Dashboard Phase 1 Priority */}
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-text-primary">
                  6. Main Dashboard Display Mode
                </label>
                <select
                  value={settings.dashboard_phase_mode || "phase1_core_only"}
                  onChange={(e) => handleChange("dashboard_phase_mode", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-background text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="phase1_core_only">
                    Phase 1 Core Priority (Global Filters + Urgent Actions + KPIs + Live Status)
                  </option>
                  <option value="all_sections">
                    Show All Dashboard Sections &amp; Extended Reports
                  </option>
                </select>
                <p className="text-xs text-text-secondary">
                  Switch between Phase 1 core view and full multi-section dashboard anytime.
                </p>
              </div>

              {/* 7. Add-to-Cart Leads -> BDE Visibility */}
              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-sm font-semibold text-text-primary">
                  7. Add-to-Cart Leads → BDE Assignment &amp; Visibility
                </label>
                <select
                  value={settings.cart_leads_bde_visibility_mode || "admin_assign_only"}
                  onChange={(e) => handleChange("cart_leads_bde_visibility_mode", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-background text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="admin_assign_only">
                    Admin Assigns to BDE Only (Direct BDE auto-visibility disabled)
                  </option>
                  <option value="auto_visible_to_bde">
                    Auto-Visible to Territory BDE Immediately
                  </option>
                </select>
                <p className="text-xs text-text-secondary">
                  By default, Add-to-Cart leads are NOT shown directly to BDEs until an Admin assigns them.
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              leftIcon={<FaSave />}
              loading={saving}
              className="px-8 py-3 shadow-md"
            >
              Save Configurations
            </Button>
          </div>

        </form>
      )}
    </div>
  );
}
