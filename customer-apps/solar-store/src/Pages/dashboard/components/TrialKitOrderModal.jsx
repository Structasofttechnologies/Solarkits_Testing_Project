import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaTruck,
  FaMapMarkerAlt,
  FaBoxOpen,
  FaRupeeSign,
  FaCheckCircle,
  FaExclamationCircle,
  FaClock,
  FaShoppingCart,
  FaShieldAlt,
  FaTag,
  FaWarehouse,
  FaClipboardList,
  FaLayerGroup,
  FaCalendarAlt,
  FaBoxes,
} from "react-icons/fa";
import { useDispatch, useSelector } from "react-redux";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import Dialog from "@/Components/Dialog";
import Button from "@/Components/Button";
import DistrictPincodeSelect from "@/Components/DistrictPincodeSelect";
import axiosInstance from "@/utils/axiosInstance";
import { addToCart, setShowAuthDialog, getCartConflictMessage } from "@/features/slice";
import { setAlert } from "@/features/alert.slice";
import { useLanguage } from "@/i18n/LanguageContext";

export default function TrialKitOrderModal({
  isOpen,
  onClose,
  kit,
  currentVariant,
  selectedVariantIndex = 0,
  trialSourceOrderType = null,
  initialSelectedQty = null,
  trialKitForPo = null,
  trialKitForLoose = null,
  linkedPoQuoteRequestId = null,
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isAuthenticated, user } = useSelector((state) => state.auth_slice);
  const { selectedState, selectedDistrict, selectedPincode, cart = [] } = useSelector((state) => state.slice || {});

  const activeStateId = selectedState?.id || selectedState?._id || user?.primaryLocation?.state?.id || user?.primaryLocation?.state?._id || null;
  const activeStateName = selectedState?.name || user?.primaryLocation?.state?.name || user?.state_name || "";
  const activeDistrictId = selectedDistrict?.id || selectedDistrict?._id || user?.primaryLocation?.district?.id || user?.primaryLocation?.district?._id || null;
  const activeDistrictName = selectedDistrict?.name || user?.primaryLocation?.district?.name || user?.district_name || "";
  const defaultHeaderPin = selectedPincode || user?.primaryLocation?.pincode || user?.pincode || "";

  // Trial kit default quantity (typically 1 Kit)
  const defaultTrialQty = kit?.trial_kit_quantity !== undefined && kit?.trial_kit_quantity !== null
    ? Math.max(1, Number(kit.trial_kit_quantity) || 1)
    : 1;
  const [trialQty, setTrialQty] = useState(defaultTrialQty);

  const trialLimit = Number(kit?.trial_kit_max_orders_per_buyer ?? kit?.trialKitMaxOrdersPerBuyer ?? 1);
  const purchasedTrialCount = Number(kit?.trial_kit_purchased_count ?? kit?.trialKitPurchasedCount ?? 0);
  const isTrialLimitReached = Boolean(kit?.trial_kit_limit_reached ?? kit?.trialKitLimitReached) ||
    (trialLimit > 0 && purchasedTrialCount >= trialLimit);

  // Live buffer stock from TrialKitInventory
  const trialStock = Number(
    kit?.trial_kit_available_stock ??
    kit?.trialKitAvailableStock ??
    kit?.available_stock ??
    0
  );
  const isTrialInStock = Boolean(
    (kit?.is_trial_in_stock ?? kit?.isTrialInStock) !== undefined
      ? (kit?.is_trial_in_stock ?? kit?.isTrialInStock)
      : (trialStock >= trialQty && trialStock > 0)
  );

  // Pincode input & calculation state (synced with Header's active State/District/PIN)
  const [pincode, setPincode] = useState(defaultHeaderPin);
  const [loading, setLoading] = useState(false);
  const [deliveryData, setDeliveryData] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Regional Feedback Policy (Admin-configured state/district mode: 'loose_only' | 'po_only' | 'both')
  const [regionalConfig, setRegionalConfig] = useState(null);
  const [loadingConfig, setLoadingConfig] = useState(false);

  // Effective kit-level allowed order modes (default: PO = ON, Loose = OFF)
  const allowForPo =
    trialKitForPo !== null
      ? Boolean(trialKitForPo)
      : kit?.trial_kit_for_po !== undefined
        ? Boolean(kit.trial_kit_for_po)
        : true;
  const allowForLoose =
    trialKitForLoose !== null
      ? Boolean(trialKitForLoose)
      : Boolean(kit?.trial_kit_for_loose);

  // Strict locked mode: never show disabled mode or let regional feedback override kit/PO origin
  const lockedMode = useMemo(() => {
    if (trialSourceOrderType === "po_order" || (allowForPo && !allowForLoose)) {
      return "bulk_po";
    }
    if (trialSourceOrderType === "loose_order" || (allowForLoose && !allowForPo)) {
      return "loose";
    }
    if (regionalConfig?.feedback_mode === "po_only") return "bulk_po";
    if (regionalConfig?.feedback_mode === "loose_only") return "loose";
    return null;
  }, [trialSourceOrderType, allowForPo, allowForLoose, regionalConfig?.feedback_mode]);

  const parsedInitialQty =
    initialSelectedQty !== null && initialSelectedQty !== undefined && Number(initialSelectedQty) > 0
      ? Number(initialSelectedQty)
      : null;

  // Admin-configured loose order quantities (includes card's pre-selected qty if missing)
  const looseOrderQuantities = useMemo(() => {
    const rawLoose = kit?.looseOrderQuantities || kit?.loose_order_quantities || [];
    const fromPricing = (kit?.loose_order_pricing || []).map((t) => Number(t.quantity)).filter((n) => !isNaN(n) && n > 0);
    const extras = parsedInitialQty && (lockedMode === "loose" || trialSourceOrderType === "loose_order") ? [parsedInitialQty] : [];
    const combined = [...new Set([...(Array.isArray(rawLoose) ? rawLoose.map(Number) : []), ...fromPricing, ...extras])]
      .filter((n) => !isNaN(n) && n > 0)
      .sort((a, b) => a - b);
    return combined.length > 0 ? combined : [25, 50, 100];
  }, [kit?.looseOrderQuantities, kit?.loose_order_quantities, kit?.loose_order_pricing, parsedInitialQty, lockedMode, trialSourceOrderType]);

  // Admin-configured Bulk PO quantities (includes card's pre-selected qty e.g. 500 if missing)
  const poOrderQuantities = useMemo(() => {
    const rawPo = kit?.orderQuantities || kit?.order_quantities || [];
    const fromPricing = (kit?.po_order_pricing || []).map((t) => Number(t.quantity)).filter((n) => !isNaN(n) && n > 0);
    const extras = parsedInitialQty && (lockedMode === "bulk_po" || trialSourceOrderType === "po_order") ? [parsedInitialQty] : [];
    const combined = [...new Set([...(Array.isArray(rawPo) ? rawPo.map(Number) : []), ...fromPricing, ...extras])]
      .filter((n) => !isNaN(n) && n > 0)
      .sort((a, b) => a - b);
    return combined.length > 0 ? combined : [200, 500, 1000];
  }, [kit?.orderQuantities, kit?.order_quantities, kit?.po_order_pricing, parsedInitialQty, lockedMode, trialSourceOrderType]);

  // Future Purchase Intent Questionnaire State (Trial Kit Special Form - 'loose' | 'bulk_po')
  const [purchaseMode, setPurchaseMode] = useState(() =>
    lockedMode || (trialSourceOrderType === "po_order" || (allowForPo && !allowForLoose) ? "bulk_po" : "loose")
  );
  const [selectedQuantity, setSelectedQuantity] = useState(() => {
    if (parsedInitialQty) return parsedInitialQty;
    return lockedMode === "bulk_po" ? (poOrderQuantities[0] || 200) : (looseOrderQuantities[0] || 25);
  });
  const [timeline, setTimeline] = useState("within_15_days");
  const [remarks, setRemarks] = useState("");

  // Sync mode & pre-selected card quantity whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    if (lockedMode) {
      setPurchaseMode(lockedMode);
    } else if (trialSourceOrderType === "po_order") {
      setPurchaseMode("bulk_po");
    } else if (trialSourceOrderType === "loose_order") {
      setPurchaseMode("loose");
    }
    if (parsedInitialQty) {
      setSelectedQuantity(parsedInitialQty);
    }
  }, [isOpen, lockedMode, trialSourceOrderType, parsedInitialQty]);

  // Fetch regional feedback policy
  const fetchRegionalFeedbackConfig = useCallback(async (stateName, districtName, pin) => {
    try {
      setLoadingConfig(true);
      const params = {};
      if (stateName) params.state_name = stateName;
      if (districtName) params.district_name = districtName;
      if (pin) params.pincode = pin;

      const res = await axiosInstance.get('/india/v1/shop/trial-kits/feedback-config', { params });
      if (res.data?.success && res.data?.data) {
        setRegionalConfig(res.data.data);
      }
    } catch (err) {
      console.warn("Could not fetch regional feedback config, using defaults:", err.message);
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  // Trigger regional config fetch when modal opens or location updates
  useEffect(() => {
    if (isOpen) {
      const sName = deliveryData?.state_name || activeStateName || user?.state || "";
      const dName = deliveryData?.district_name || activeDistrictName || user?.district || "";
      const pin = pincode || defaultHeaderPin || "";
      fetchRegionalFeedbackConfig(sName, dName, pin);
    }
  }, [
    isOpen,
    deliveryData?.state_name,
    deliveryData?.district_name,
    activeStateName,
    activeDistrictName,
    user?.state,
    user?.district,
    defaultHeaderPin,
    pincode,
    fetchRegionalFeedbackConfig,
  ]);

  useSmartAutoRefresh(["kits", "feature_flags", "warehouses", "orders"], () => {
    if (isOpen) {
      const sName = deliveryData?.state_name || activeStateName || user?.state || "";
      const dName = deliveryData?.district_name || activeDistrictName || user?.district || "";
      const pin = pincode || defaultHeaderPin || "";
      fetchRegionalFeedbackConfig(sName, dName, pin);
    }
  });

  // Enforce locked mode (kit toggle / order origin takes priority over regional default)
  useEffect(() => {
    if (lockedMode) {
      setPurchaseMode(lockedMode);
    } else if (regionalConfig?.feedback_mode === "loose_only") {
      setPurchaseMode("loose");
    } else if (regionalConfig?.feedback_mode === "po_only") {
      setPurchaseMode("bulk_po");
    }
  }, [lockedMode, regionalConfig?.feedback_mode]);

  const handleSelectMode = (mode) => {
    if (lockedMode && mode !== lockedMode) return;
    if (regionalConfig?.feedback_mode === "loose_only" && mode !== "loose") return;
    if (regionalConfig?.feedback_mode === "po_only" && mode !== "bulk_po") return;

    setPurchaseMode(mode);
    if (mode === "loose") {
      setSelectedQuantity(parsedInitialQty && looseOrderQuantities.includes(parsedInitialQty) ? parsedInitialQty : (looseOrderQuantities[0] || 25));
    } else {
      setSelectedQuantity(parsedInitialQty && poOrderQuantities.includes(parsedInitialQty) ? parsedInitialQty : (poOrderQuantities[0] || 200));
    }
  };

  useEffect(() => {
    if (purchaseMode === "loose") {
      if (!looseOrderQuantities.includes(selectedQuantity)) {
        setSelectedQuantity(
          parsedInitialQty && looseOrderQuantities.includes(parsedInitialQty)
            ? parsedInitialQty
            : (looseOrderQuantities[0] || 25)
        );
      }
    } else {
      if (!poOrderQuantities.includes(selectedQuantity)) {
        setSelectedQuantity(
          parsedInitialQty && poOrderQuantities.includes(parsedInitialQty)
            ? parsedInitialQty
            : (poOrderQuantities[0] || 200)
        );
      }
    }
  }, [purchaseMode, looseOrderQuantities, poOrderQuantities, parsedInitialQty]);

  // Sync trial quantity when kit changes
  useEffect(() => {
    if (kit?.trial_kit_quantity !== undefined && kit?.trial_kit_quantity !== null) {
      setTrialQty(Math.max(1, Number(kit.trial_kit_quantity) || 1));
    }
  }, [kit?.trial_kit_quantity, kit?.id]);

  // Derived variant pricing
  const unitPrice = useMemo(() => {
    return Number(
      currentVariant?.ourPrice ||
      kit?.ourPrice ||
      kit?.selling_price_inr ||
      kit?.price ||
      0
    );
  }, [currentVariant, kit]);

  const kitSubtotal = useMemo(() => {
    return unitPrice * trialQty;
  }, [unitPrice, trialQty]);

  // Function to calculate delivery cost from backend
  const handleCalculateFreight = useCallback(
    async (pinToUse) => {
      const pin = String(pinToUse || pincode).trim();
      if (!/^\d{6}$/.test(pin)) {
        setErrorMsg("Please enter a valid 6-digit PIN code.");
        setDeliveryData(null);
        return;
      }

      setErrorMsg("");
      setLoading(true);
      setDeliveryData(null);
      try {
        const res = await axiosInstance.get(
          `/india/v1/shop/delivery-cost/calculate`,
          {
            params: {
              pincode: pin,
              kit_id: kit?._id || kit?.id,
              quantity: trialQty,
              order_type: "trial",
              unit_price: unitPrice,
              gst_rate:
                currentVariant?.gstRate ??
                currentVariant?.gst_rate ??
                kit?.gstRate ??
                kit?.gst_rate ??
                kit?.pricing?.gstRate ??
                kit?.pricing?.gst_rate,
            },
          }
        );

        if (res.data?.success && res.data?.data) {
          setDeliveryData(res.data.data);
        } else {
          setErrorMsg(res.data?.message || "Failed to fetch freight calculation.");
        }
      } catch (err) {
        console.error("Delivery freight calculation error:", err);
        setErrorMsg(
          err.response?.data?.message ||
          "Could not compute freight for this PIN. Please check internet connection."
        );
      } finally {
        setLoading(false);
      }
    },
    [pincode, kit, trialQty, unitPrice, currentVariant]
  );

  // Sync default PIN from Header's selected location & auto-calculate freight when modal opens or PIN changes
  useEffect(() => {
    if (!isOpen) return;
    const cleanDefault = String(defaultHeaderPin || "").trim();
    if (/^\d{6}$/.test(cleanDefault)) {
      setPincode(cleanDefault);
      handleCalculateFreight(cleanDefault);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultHeaderPin, isOpen]);

  const handleSelectPincode = (val) => {
    const cleanPin = String(val || "").replace(/\D/g, "").slice(0, 6);
    setPincode(cleanPin);
    setDeliveryData(null);
    setErrorMsg("");
    if (cleanPin.length === 6) {
      handleCalculateFreight(cleanPin);
    }
  };

  // Grand total calculation (freight + product aligned with commercial quotation taxation)
  const rawDeliveryCost = deliveryData ? Number(deliveryData.delivery_cost || 0) : 0;
  const gstRate = useMemo(() => {
    const rawRate =
      deliveryData?.pricing?.gst_rate ??
      currentVariant?.gstRate ??
      currentVariant?.gst_rate ??
      kit?.gstRate ??
      kit?.gst_rate ??
      kit?.pricing?.gstRate ??
      kit?.pricing?.gst_rate;
    return rawRate !== undefined && rawRate !== null && !isNaN(Number(rawRate))
      ? Number(rawRate)
      : 5;
  }, [deliveryData, currentVariant, kit]);

  const deliveryFreight = rawDeliveryCost > 0
    ? Math.round(rawDeliveryCost * (1 + gstRate / 100))
    : 0;
  const grandTotal = kitSubtotal + deliveryFreight;

  const gstIncludedAmount =
    grandTotal > 0 ? Math.round(grandTotal - grandTotal / (1 + gstRate / 100)) : 0;

  // Handle Add to Cart / Checkout
  const handleConfirmAddToCart = (goToCheckout = false) => {
    if (!isAuthenticated) {
      dispatch(setShowAuthDialog(true));
      return;
    }

    if (isTrialLimitReached) {
      setErrorMsg(`Only 1 trial kit per product is permitted per registered GST number. You have already ordered a trial kit for "${kit?.name || kit?.kitName || 'this combo kit'}".`);
      return;
    }

    if (!isTrialInStock) {
      setErrorMsg("Trial kit is currently out of stock in warehouse buffer. Please contact your BDE or SolarKits support.");
      return;
    }

    if (!deliveryData) {
      setErrorMsg("Please calculate delivery freight with a valid PIN code first.");
      return;
    }

    const trialConflictMsg = getCartConflictMessage(cart, "trial_order");
    if (trialConflictMsg) {
      setErrorMsg(trialConflictMsg);
      dispatch(setAlert({ type: "error", message: trialConflictMsg }));
      return;
    }

    const effectiveQty = Number(selectedQuantity) || (purchaseMode === "loose" ? looseOrderQuantities[0] : poOrderQuantities[0]) || 25;

    const futureIntentPayload = {
      future_purchase_mode: purchaseMode,
      expected_quantity: effectiveQty,
      loose_quantity: purchaseMode === "loose" ? effectiveQty : 0,
      po_quantity: purchaseMode === "bulk_po" ? effectiveQty : 0,
      estimated_timeline:
        timeline === "within_15_days"
          ? "Within 15 Days"
          : timeline === "15_to_30_days"
            ? "15 - 30 Days"
            : timeline === "1_to_3_months"
              ? "1 - 3 Months"
              : "3+ Months",
      remarks: remarks.trim(),
    };

    dispatch(
      addToCart({
        id: kit.id || kit._id,
        variantIndex: selectedVariantIndex,
        qty: trialQty,
        is_trial_kit: true,
        order_type: "trial_order",
        trial_kit_quantity: trialQty,
        trial_source_order_type: trialSourceOrderType || null,
        linked_po_quote_request_id: linkedPoQuoteRequestId || null,
        future_intent: futureIntentPayload,
        delivery_cost: deliveryFreight,
        delivery_pincode: pincode,
        delivery_district: deliveryData.district_name || selectedDistrict?.name || "",
        delivery_state: deliveryData.state_name || "",
        delivery_estimated_days: deliveryData.estimated_timeline || "3-5 Business Days",
        suppressPopup: Boolean(goToCheckout),
      })
    );

    dispatch(
      setAlert({
        type: "success",
        message: `${trialQty} Trial Kits added for PIN ${pincode}! Proceeding to trial checkout.`,
      })
    );

    onClose();
    if (goToCheckout) {
      navigate("/checkout");
    }
  };

  if (!isOpen) return null;

  const trialUnitText = trialQty === 1 ? t("kc_kit_singular", { count: trialQty }) : t("kc_kit_plural", { count: trialQty });

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t("tk_modal_title", { unit: trialUnitText, name: kit?.kitName || "Solar Kit" })}
      size="lg"
    >
      <div className="p-4 sm:p-6 space-y-5 text-text-primary">
        {/* Banner Card */}
        <div className="bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 rounded-2xl border border-primary/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-primary text-white flex items-center justify-center shrink-0 shadow-md">
              <FaBoxOpen size={24} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-primary bg-primary/10 px-2.5 py-0.5 rounded-full">
                  {t("tk_badge_package")}
                </span>
                {trialSourceOrderType === "po_order" && (
                  <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500 text-white px-2.5 py-0.5 rounded-full shadow-xs">
                    {t("kc_for_po_order")}
                  </span>
                )}
                {trialSourceOrderType === "loose_order" && (
                  <span className="text-[10px] font-black uppercase tracking-wider bg-blue-600 text-white px-2.5 py-0.5 rounded-full shadow-xs">
                    {t("kc_for_loose_order")}
                  </span>
                )}
                <span className="text-xs font-bold text-text-muted">
                  {currentVariant?.productTier || "Tier-1 Efficiency"}
                </span>
              </div>
              <h3 className="text-lg font-black text-text-primary mt-0.5">
                {kit?.kitName}
              </h3>
            </div>
          </div>

          <div className="text-left md:text-right">
            <span className="text-[10px] text-text-muted font-bold uppercase tracking-wider block">
              {t("tk_unit_price_label")}
            </span>
            <span className="text-xl font-extrabold text-primary">
              ₹{unitPrice.toLocaleString("en-IN")}
            </span>
            <span className="text-[10px] text-text-muted block">{t("tk_per_single_kit")}</span>
          </div>
        </div>

        {/* GSTIN & Strict Policy Notice */}
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/40 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 text-blue-900 dark:text-blue-300 font-semibold">
            <FaShieldAlt className="text-blue-600 dark:text-blue-400 shrink-0 text-sm" />
            <span>{t("tk_policy_notice")}</span>
          </div>
          <div className="font-mono text-xs font-bold text-blue-800 dark:text-blue-200 bg-blue-100/80 dark:bg-blue-900/50 px-3 py-1 rounded-xl border border-blue-200 dark:border-blue-800 self-start sm:self-auto">
            {user?.gstin ? t("tk_epc_gstin", { gstin: user.gstin }) : t("tk_verified_at_checkout")}
          </div>
        </div>

        {/* 1 Trial Kit Per Product Limit Reached Warning */}
        {isTrialLimitReached && (
          <div className="bg-amber-500/15 border border-amber-500/40 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs animate-in fade-in">
            <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 font-semibold">
              <FaShieldAlt className="text-amber-600 dark:text-amber-400 shrink-0 text-base" />
              <div>
                <span className="block font-black text-amber-900 dark:text-amber-200 uppercase tracking-wide">
                  {t("tk_limit_title")}
                </span>
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  {t("tk_limit_desc")}
                </span>
              </div>
            </div>
            <span className="font-mono text-xs font-black text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 px-3 py-1 rounded-xl border border-amber-300 dark:border-amber-700 shrink-0">
              {t("tk_limit_badge")}
            </span>
          </div>
        )}

        {/* Warehouse Buffer Stock Status */}
        {isTrialInStock ? (
          <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/40 p-3 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-semibold">
              <FaCheckCircle className="text-emerald-600 dark:text-emerald-400 shrink-0 text-sm" />
              <span>{t("tk_stock_available", { stock: trialStock })}</span>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/50 px-2.5 py-0.5 rounded-lg border border-emerald-300 dark:border-emerald-700">
              {t("tk_in_stock")}
            </span>
          </div>
        ) : (
          <div className="bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 p-3.5 rounded-2xl flex items-center justify-between text-xs">
            <div className="flex items-center gap-2.5 text-rose-800 dark:text-rose-300 font-semibold">
              <FaExclamationCircle className="text-rose-600 dark:text-rose-400 shrink-0 text-base" />
              <div>
                <span className="block font-black text-rose-900 dark:text-rose-200">{t("tk_oos_title")}</span>
                <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                  {t("tk_oos_desc")}
                </span>
              </div>
            </div>
            <span className="font-mono text-xs font-black text-rose-800 dark:text-rose-200 bg-rose-100 dark:bg-rose-900/60 px-3 py-1 rounded-xl border border-rose-300 dark:border-rose-700 shrink-0">
              {t("tk_oos_badge")}
            </span>
          </div>
        )}

        {/* Configuration Row: Quantity & Pincode */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Trial Quantity Section */}
          <div className="bg-surface-hover/60 border border-border p-4 rounded-2xl">
            <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-2">
              {t("tk_qty_label")}
            </label>
            <div className="flex items-center gap-3">
              <div className="flex-1 bg-surface border border-border rounded-xl px-4 py-2.5 flex items-center justify-between shadow-xs">
                <span className="font-extrabold text-lg text-text-primary">
                  {trialUnitText}
                </span>
                <span className="text-[11px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                  {t("tk_admin_preset")}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-text-muted mt-2">
              {t("tk_qty_help", { unit: trialUnitText })}
            </p>
          </div>

          {/* Delivery Pincode Selector (Dynamic from Admin Location Setup — same as Checkout) */}
          <div className="bg-surface-hover/60 border border-border p-4 rounded-2xl">
            <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-2">
              {t("tk_pincode_label")} {activeDistrictName ? `(${activeDistrictName}${activeStateName ? `, ${activeStateName}` : ""})` : t("tk_freight_note")}
            </label>
            <div className="flex flex-col sm:flex-row sm:items-start gap-2">
              <div className="flex-1 min-w-0">
                <DistrictPincodeSelect
                  value={pincode}
                  onChange={handleSelectPincode}
                  districtId={activeDistrictId}
                  districtName={activeDistrictName}
                  stateId={activeStateId}
                  stateName={activeStateName}
                  compact
                  placeholder={t("tk_select_pin_placeholder")}
                />
              </div>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => handleCalculateFreight(pincode)}
                disabled={loading || pincode.length !== 6}
                leftIcon={<FaTruck className={loading ? "animate-bounce" : ""} />}
                className="shrink-0 font-bold px-4"
              >
                {loading ? t("tk_checking") : t("tk_check_cost")}
              </Button>
            </div>
            <p className="text-[11px] text-text-muted mt-2">
              {t("tk_pin_loaded_note")}
            </p>
          </div>
        </div>

        {/* Loading feedback directly under Pincode row */}
        {loading && (
          <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 p-3.5 rounded-xl flex items-center gap-2.5 text-blue-700 dark:text-blue-300 text-xs font-semibold">
            <FaTruck className="animate-bounce shrink-0" size={14} />
            <span>{t("tk_calculating_freight", { pin: pincode })}</span>
          </div>
        )}

        {/* Error message (placed directly under Pincode row so Check Cost feedback is immediately visible) */}
        {errorMsg && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 p-3.5 rounded-xl flex items-center gap-2.5 text-rose-600 dark:text-rose-400 text-xs font-semibold">
            <FaExclamationCircle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Freight & Location Result (placed directly under Pincode row so Check Cost feedback is immediately visible) */}
        {deliveryData && (
          <div className="bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-5 space-y-4 animate-in fade-in duration-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-emerald-200/60 dark:border-emerald-800/30">
              <div className="flex items-center gap-2.5">
                <FaCheckCircle className="text-emerald-500 text-lg shrink-0" />
                <div>
                  <span className="text-xs font-black text-emerald-800 dark:text-emerald-300 block">
                    {t("tk_serviceable_loc")}
                  </span>
                  <span className="text-sm font-bold text-text-primary">
                    {deliveryData.district_name ? `${deliveryData.district_name}, ` : ""}
                    {deliveryData.state_name || t("pincode_india_fallback")} ({deliveryData.pincode})
                  </span>
                  {deliveryData.warehouse && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                      <FaWarehouse size={10} className="shrink-0" />
                      <span>{t("tk_fulfillment_wh", { wh: deliveryData.warehouse.name })}</span>
                      {deliveryData.distance_km > 0 && (
                        <span className="font-mono text-[10px] bg-emerald-500/20 px-1.5 py-0.2 rounded font-bold">
                          ~{deliveryData.distance_km} km
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 bg-surface px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-text-secondary shadow-xs self-start sm:self-auto">
                <FaClock className="text-primary text-xs" />
                <span>{deliveryData.estimated_timeline || t("tk_est_timeline_default")}</span>
              </div>
            </div>

            {/* Price Breakdown Table */}
            <div className="space-y-2 text-xs">
              <div className="flex justify-between items-center text-text-secondary">
                <span>
                  {t("tk_kits_subtotal", { qty: trialQty, price: unitPrice.toLocaleString("en-IN") })}
                </span>
                <span className="font-bold text-text-primary">
                  ₹{kitSubtotal.toLocaleString("en-IN")}
                </span>
              </div>

              <div className="flex justify-between items-center text-text-secondary">
                <span className="flex items-center gap-1.5">
                  <FaTruck className="text-primary text-xs" />
                  {t("tk_delivery_charge_pin", { pin: deliveryData.pincode })}
                </span>
                <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-sm">
                  {deliveryFreight > 0
                    ? `+₹${deliveryFreight.toLocaleString("en-IN")}`
                    : t("tk_free_delivery")}
                </span>
              </div>

              <div className="flex justify-between items-center text-text-secondary pt-1 border-t border-dashed border-border">
                <span>{t("tk_est_gst_incl", { rate: gstRate })}</span>
                <span className="font-medium text-text-muted">
                  ₹{gstIncludedAmount.toLocaleString("en-IN")}
                </span>
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-emerald-300 dark:border-emerald-800 text-sm">
                <span className="font-black text-text-primary">{t("tk_grand_total")}</span>
                <span className="text-xl font-black text-primary">
                  ₹{grandTotal.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── Future Purchase Intent Questionnaire (Trial Kits Exclusive) ── */}
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-amber-500/20">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
                <FaClipboardList size={18} />
              </span>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-black text-text-primary flex flex-wrap items-center gap-2">
                  <span>{t("tk_intent_heading")}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white uppercase tracking-wider">
                    {t("tk_intent_badge")}
                  </span>
                </h4>
                <p className="text-[11px] text-text-muted mt-0.5">
                  {t("tk_intent_sub")}
                </p>
              </div>
            </div>
            <div className="text-right hidden sm:block">
              <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 uppercase block">
                {t("tk_planned_stock")}
              </span>
              <span className="text-sm font-black text-amber-600 dark:text-amber-400">
                {selectedQuantity === 1 ? t("kc_kit_singular", { count: selectedQuantity }) : t("kc_kit_plural", { count: selectedQuantity })}
              </span>
            </div>
          </div>

          {/* Question 1: Loose vs Bulk PO */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-2">
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                <FaLayerGroup className="text-amber-500" />
                {t("tk_q1_label")}
              </label>
              {regionalConfig?.feedback_mode === "loose_only" && lockedMode !== "bulk_po" && (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  {t("tk_policy_loose_only", { region: regionalConfig.district_name || regionalConfig.state_name || t("pq_your_state") })}
                </span>
              )}
              {regionalConfig?.feedback_mode === "po_only" && lockedMode !== "loose" && (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                  {t("tk_policy_po_only", { region: regionalConfig.district_name || regionalConfig.state_name || t("pq_your_state") })}
                </span>
              )}
            </div>

            {lockedMode === "loose" ? (
              /* Locked Loose Only Card */
              <div className="p-3.5 rounded-xl border bg-amber-500/15 border-amber-500 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20 shadow-xs flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-xs">{t("tk_loose_model")}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500 text-white uppercase">
                      {trialSourceOrderType === "loose_order" ? t("tk_selected_flow") : t("tk_admin_policy")}
                    </span>
                  </div>
                  <p className="text-[10px] text-text-muted mt-1">
                    {t("tk_loose_model_desc", { min: looseOrderQuantities[0], max: looseOrderQuantities[looseOrderQuantities.length - 1] })}
                  </p>
                </div>
                <FaCheckCircle className="text-amber-600 dark:text-amber-400 text-base shrink-0" />
              </div>
            ) : lockedMode === "bulk_po" ? (
              /* Locked Bulk PO Only Card */
              <div className="p-3.5 rounded-xl border bg-blue-500/15 border-blue-500 text-blue-900 dark:text-blue-200 ring-2 ring-blue-500/20 shadow-xs flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-xs">{t("tk_po_model")}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-blue-600 text-white uppercase">
                      {trialSourceOrderType === "po_order" ? t("kc_for_po_order") : t("tk_admin_policy")}
                    </span>
                  </div>
                  <p className="text-[10px] text-text-muted mt-1">
                    {t("tk_po_model_desc", { min: poOrderQuantities[0] })}
                  </p>
                </div>
                <FaCheckCircle className="text-blue-600 dark:text-blue-400 text-base shrink-0" />
              </div>
            ) : (
              /* Both Options Selectable */
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectMode("loose")}
                  className={`p-3 rounded-xl border text-left transition-all ${purchaseMode === "loose"
                      ? "bg-amber-500/15 border-amber-500 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20 shadow-xs"
                      : "bg-surface border-border hover:bg-surface-hover text-text-secondary"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs">{t("tk_loose_kits")}</span>
                    {purchaseMode === "loose" && <FaCheckCircle className="text-amber-600 dark:text-amber-400 text-xs" />}
                  </div>
                  <p className="text-[10px] text-text-muted mt-1">
                    {t("tk_loose_short_desc", { min: looseOrderQuantities[0], max: looseOrderQuantities[looseOrderQuantities.length - 1] })}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectMode("bulk_po")}
                  className={`p-3 rounded-xl border text-left transition-all ${purchaseMode === "bulk_po"
                      ? "bg-amber-500/15 border-amber-500 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20 shadow-xs"
                      : "bg-surface border-border hover:bg-surface-hover text-text-secondary"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs">{t("tk_bulk_po")}</span>
                    {purchaseMode === "bulk_po" && <FaCheckCircle className="text-amber-600 dark:text-amber-400 text-xs" />}
                  </div>
                  <p className="text-[10px] text-text-muted mt-1">
                    {t("tk_po_short_desc", { min: poOrderQuantities[0] })}
                  </p>
                </button>
              </div>
            )}
          </div>

          {/* Question 2: Expected Quantity (Locked read-only when pre-selected from card/PO Quote) */}
          <div className="space-y-3 pt-1">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="text-xs font-black text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                  <FaBoxes className="text-amber-500" />
                  {t("tk_q2_label", {
                    action: parsedInitialQty ? t("tk_selected_word") : t("tk_select_word"),
                    mode: purchaseMode === "loose" ? t("tk_loose_order_word") : t("tk_bulk_po_word"),
                  })}
                </label>
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {t("tk_selected_colon", {
                    unit: selectedQuantity === 1 ? t("kc_kit_singular", { count: selectedQuantity }) : t("kc_kit_plural", { count: selectedQuantity }),
                  })}
                </span>
              </div>
              {parsedInitialQty ? (
                <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-500 text-white border border-amber-600 ring-2 ring-amber-500/30 shadow-xs">
                  <span className="font-black text-xs">{selectedQuantity === 1 ? t("kc_kit_singular", { count: selectedQuantity }) : t("kc_kit_plural", { count: selectedQuantity })}</span>
                  <FaCheckCircle className="text-white text-xs" />
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-md">
                    {t("tk_locked_badge")}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {(purchaseMode === "loose" ? looseOrderQuantities : poOrderQuantities).map((qty) => {
                    const isSelected = selectedQuantity === qty;
                    return (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setSelectedQuantity(qty)}
                        className={`px-4 py-2.5 rounded-xl font-black text-xs transition-all flex items-center gap-2 border shadow-xs ${isSelected
                            ? "bg-amber-500 text-white border-amber-600 ring-2 ring-amber-500/30 scale-[1.02]"
                            : "bg-surface hover:bg-surface-hover text-text-primary border-border"
                          }`}
                      >
                        <span>{qty === 1 ? t("kc_kit_singular", { count: qty }) : t("kc_kit_plural", { count: qty })}</span>
                        {isSelected && <FaCheckCircle className="text-white text-xs" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[10px] text-text-muted mt-1.5">
                {parsedInitialQty
                  ? t("tk_locked_qty_note")
                  : purchaseMode === "loose"
                    ? t("tk_loose_qty_note")
                    : t("tk_po_qty_note")}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
                  <FaCalendarAlt className="text-amber-500" />
                  {t("tk_timeline_label")}
                </label>
                <select
                  value={timeline}
                  onChange={(e) => setTimeline(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all"
                >
                  <option value="within_15_days">{t("tk_timeline_15")}</option>
                  <option value="15_to_30_days">{t("tk_timeline_15_30")}</option>
                  <option value="1_to_3_months">{t("tk_timeline_1_3m")}</option>
                  <option value="3_plus_months">{t("tk_timeline_3m_plus")}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                  {t("tk_remarks_label")}
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={t("tk_remarks_placeholder")}
                  className="w-full px-3 py-2 bg-surface border border-border rounded-xl text-xs font-medium text-text-primary focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Benefits Note */}
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 text-center text-[11px] text-text-muted font-semibold">
          <div className="bg-surface-hover/40 p-2.5 rounded-xl border border-border flex items-center justify-center gap-1.5">
            <FaShieldAlt className="text-primary" /> {t("tk_perk_tier1")}
          </div>
          <div className="bg-surface-hover/40 p-2.5 rounded-xl border border-border flex items-center justify-center gap-1.5">
            <FaTruck className="text-emerald-500" /> {t("tk_perk_dispatch")}
          </div>
          <div className="bg-surface-hover/40 p-2.5 rounded-xl border border-border flex items-center justify-center gap-1.5">
            <FaTag className="text-amber-500" /> {t("tk_perk_b2b")}
          </div>
          <div className="bg-emerald-500/10 p-2.5 rounded-xl border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 font-bold">
            <FaCheckCircle className="text-emerald-500" /> {t("tk_perk_full_pay")}
          </div>
        </div>

        {/* Modal Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-4 border-t border-border">
          <Button variant="ghost" size="md" onClick={onClose} className="font-bold">
            {t("auth_cancel")}
          </Button>
          <Button
            variant="outline"
            size="md"
            onClick={() => handleConfirmAddToCart(false)}
            disabled={!deliveryData || loading || isTrialLimitReached || !isTrialInStock}
            leftIcon={<FaShoppingCart />}
            className="font-bold px-4 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t("kit_add_to_cart")}
          </Button>
          <Button
            variant="primary"
            size="lg"
            onClick={() => handleConfirmAddToCart(true)}
            disabled={!deliveryData || loading || isTrialLimitReached || !isTrialInStock}
            leftIcon={<FaTruck className="text-white" />}
            className="font-black px-6 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-700 hover:to-amber-600 text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isTrialLimitReached
              ? t("tk_btn_already_ordered")
              : !isTrialInStock
                ? t("tk_btn_oos")
                : t("tk_btn_checkout")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
