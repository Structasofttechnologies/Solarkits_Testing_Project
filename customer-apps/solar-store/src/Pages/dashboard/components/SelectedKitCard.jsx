import { useRef, useState, memo, useCallback, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaPlus, FaMinus, FaSolarPanel, FaBolt, FaBatteryFull, FaCogs,
  FaLayerGroup, FaBoxOpen, FaRupeeSign, FaCheck, FaCheckCircle, FaBan, FaShoppingCart, FaPiggyBank,
  FaGem, FaStar, FaHome, FaInfoCircle, FaTruck, FaTag, FaChevronDown, FaChevronUp,
  FaBalanceScale, FaAward, FaMapMarkerAlt, FaFilePdf, FaLandmark
} from "react-icons/fa";
import { useDispatch, useSelector } from "react-redux";
import Button from "@/Components/Button";
import IconButton from "@/Components/IconButton";
import Dialog from "@/Components/Dialog";
import { addToCart, decreaseQty, increaseQty, removeFromCart, setShowAuthDialog, getCartItemOrderType, getCartConflictMessage } from "@/features/slice";
import { setAlert } from "@/features/alert.slice";
import { hasPermission } from "@/utils/permissions";
import TrialKitOrderModal from "./TrialKitOrderModal";
import DatasheetModal from "@/Components/storefront/DatasheetModal";
import CombinedKitDatasheetSection from "@/Components/storefront/CombinedKitDatasheetSection";
import PoQuoteRequestModal from "@/Components/PoQuoteRequestModal";
import { useLanguage } from "@/i18n/LanguageContext";

const DEFAULT_KIT_IMAGE = null;

const resolveImageUrl = (url) => {
  if (!url) return DEFAULT_KIT_IMAGE;
  if (typeof url !== 'string') return DEFAULT_KIT_IMAGE;
  if (url.includes("localhost:3001")) {
    return url.replace("localhost:3001", "localhost:5000");
  }
  if (url.startsWith("/")) {
    return `http://localhost:5000${url}`;
  }
  return url;
};

const resolveComponentImageUrl = (url) => {
  if (!url || typeof url !== 'string' || url.trim() === "" || url.includes("default")) {
    return null;
  }
  if (url.includes("localhost:3001")) {
    return url.replace("localhost:3001", "localhost:5000");
  }
  if (url.startsWith("/")) {
    return `http://localhost:5000${url}`;
  }
  return url;
};

const ImageWithPlaceholder = ({ src, alt }) => {
  const getInitial = useCallback(() => {
    return resolveComponentImageUrl(src) || null;
  }, [src]);

  const [imgSrc, setImgSrc] = useState(getInitial);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const next = getInitial();
    setImgSrc(next);
    setHasError(!next);
  }, [getInitial]);

  const handleImgError = () => {
    setHasError(true);
  };

  if (hasError || !imgSrc) {
    return (
      <div className="flex items-center justify-center bg-surface-hover rounded-xl p-3 w-[200px] h-[120px] mx-auto border border-dashed border-border">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-gray-300">
          <rect x="2" y="2" width="20" height="20" rx="4" fill="#F3F4F6" stroke="#E5E7EB" strokeWidth="1" />
          <circle cx="8.5" cy="8.5" r="1.5" fill="#D1D5DB" />
          <path d="M4 20L9 13L14 17L17 14L20 18" stroke="#D1D5DB" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={imgSrc}
      alt={alt}
      className="max-w-[200px] max-h-[120px] mx-auto object-contain rounded-lg transition-transform hover:scale-105"
      loading="lazy"
      onError={handleImgError}
    />
  );
};

const SelectedKitCard = memo(({ kit, initialVariantIndex = 0, isCart = false, activeOffers = [] }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const cart = useSelector((state) => state.slice.cart);
  const { isAuthenticated, user } = useSelector((state) => state.auth_slice);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const [selectedVariant, setSelectedVariant] = useState(initialVariantIndex);
  const [selectedOrderQty, setSelectedOrderQty] = useState(null);
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const hasTrialKit = Boolean(kit?.allow_trial_kit || kit?.allowTrialKit);
  const trialKitForPo = kit?.trial_kit_for_po !== undefined ? Boolean(kit.trial_kit_for_po) : true;
  const trialKitForLoose = Boolean(kit?.trial_kit_for_loose);
  const trialKitQty = Math.max(1, Number(kit?.trial_kit_quantity || 1));
  const trialUnitLabel = `${trialKitQty} ${trialKitQty === 1 ? t("skc_unit_kit") : t("skc_unit_kits")}`;
  const trialLimit = Number(kit?.trial_kit_max_orders_per_buyer ?? kit?.trialKitMaxOrdersPerBuyer ?? 1);
  const purchasedTrialCount = Number(kit?.trial_kit_purchased_count ?? kit?.trialKitPurchasedCount ?? 0);
  const isTrialLimitReached = Boolean(kit?.trial_kit_limit_reached ?? kit?.trialKitLimitReached) ||
    (trialLimit > 0 && purchasedTrialCount >= trialLimit);
  const trialStock = Number(kit?.trial_kit_available_stock ?? kit?.trialKitAvailableStock ?? 0);
  const isTrialInStock = Boolean((kit?.is_trial_in_stock ?? kit?.isTrialInStock) ?? (trialStock >= trialKitQty && trialStock > 0));

  const canShowTrialButton = hasTrialKit && !isTrialLimitReached && isTrialInStock && !isCart;
  const canShowTrialForPo = canShowTrialButton && trialKitForPo;
  const canShowTrialForLoose = canShowTrialButton && trialKitForLoose;
  const canShowOutOfStockTrial = hasTrialKit && !isTrialLimitReached && !isTrialInStock && !isCart;
  const canShowOrderedBadge = hasTrialKit && isTrialLimitReached && !isCart;

  // Loose order quantities (e.g. 5, 10, 15, 20, 25 kits)
  const looseOrderQuantities = useMemo(() => {
    const rawLoose = kit?.looseOrderQuantities || kit?.loose_order_quantities || [];
    const fromPricing = (kit?.loose_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
    const combined = [...new Set([...(Array.isArray(rawLoose) ? rawLoose.map(Number) : []), ...fromPricing])]
      .filter(n => !isNaN(n) && n > 0)
      .sort((a, b) => a - b);
    return combined;
  }, [kit?.looseOrderQuantities, kit?.loose_order_quantities, kit?.loose_order_pricing]);

  // PO (Purchase Order) bulk quantities (e.g. 100, 200, 400, 500 kits)
  const poOrderQuantities = useMemo(() => {
    const rawPo = kit?.orderQuantities || kit?.order_quantities || [];
    const fromPricing = (kit?.po_order_pricing || []).map(t => Number(t.quantity)).filter(n => !isNaN(n) && n > 0);
    const combined = [...new Set([...(Array.isArray(rawPo) ? rawPo.map(Number) : []), ...fromPricing])]
      .filter(n => !isNaN(n) && n > 0)
      .sort((a, b) => a - b);
    return combined;
  }, [kit?.orderQuantities, kit?.order_quantities, kit?.po_order_pricing]);

  const hasLooseQuantities = looseOrderQuantities.length > 0;
  const hasPoQuantities = poOrderQuantities.length > 0;
  const hasOrderQuantities = hasLooseQuantities || hasPoQuantities;

  // Active pricing category tab: 'loose' | 'po'
  const [activeTierType, setActiveTierType] = useState(() => (hasLooseQuantities ? "loose" : "po"));
  const [poQuoteModalOpen, setPoQuoteModalOpen] = useState(false);
  const [showPoCartPrompt, setShowPoCartPrompt] = useState(false);
  const [showLooseCartPrompt, setShowLooseCartPrompt] = useState(false);
  const [trialSourceOrderType, setTrialSourceOrderType] = useState(null);
  const [linkedPoQuoteRequestId, setLinkedPoQuoteRequestId] = useState(null);

  // Active quantities array for the selected tab
  const currentCategoryQuantities = useMemo(() => {
    if (activeTierType === "loose") {
      return hasLooseQuantities ? looseOrderQuantities : poOrderQuantities;
    }
    return hasPoQuantities ? poOrderQuantities : looseOrderQuantities;
  }, [activeTierType, hasLooseQuantities, hasPoQuantities, looseOrderQuantities, poOrderQuantities]);

  const orderQuantities = useMemo(() => {
    const all = [...new Set([...looseOrderQuantities, ...poOrderQuantities])].sort((a, b) => a - b);
    return all.length > 0 ? all : (currentCategoryQuantities.length > 0 ? currentCategoryQuantities : [10, 25]);
  }, [looseOrderQuantities, poOrderQuantities, currentCategoryQuantities]);

  useEffect(() => {
    setSelectedVariant(initialVariantIndex);
    if (currentCategoryQuantities.length > 0) {
      setSelectedOrderQty(currentCategoryQuantities[0]);
    }
  }, [kit?.id, activeTierType, currentCategoryQuantities, initialVariantIndex]);

  const [showVariants, setShowVariants] = useState(false);
  const [showVariantComparison, setShowVariantComparison] = useState(false);
  const [showDatasheetModal, setShowDatasheetModal] = useState(false);
  const [showBosPopup, setShowBosPopup] = useState(false);
  const [selectedBosComp, setSelectedBosComp] = useState(null);
  const scrollRef = useRef(null);
  const [isScrolling, setIsScrolling] = useState(false);
  const [startX, setStartX] = useState(0);

  const currentVariant = useMemo(() => {
    if (kit?.variants && kit.variants.length > 0) {
      return kit.variants[selectedVariant] || kit.variants[0];
    }
    const ourP = Number(kit?.ourPrice || kit?.selling_price_inr || kit?.price || kit?.discounted_price || kit?.mrp || 0);
    const mktP = Number(kit?.marketPrice || kit?.mrp || (ourP > 0 ? Math.round(ourP * 1.15) : 0));
    const gstR = Number(kit?.gstRate ?? kit?.gst_rate ?? kit?.pricing?.gstRate ?? kit?.pricing?.gst_rate ?? 13.8);
    const cap = kit?.capacityKW || (kit?.wattage ? (kit.wattage >= 100 ? (kit.wattage / 1000) : kit.wattage) : 0.55);
    return {
      productTier: kit?.productTier || kit?.tier || kit?.sku_code || "Tier-1 High Efficiency",
      ourPrice: ourP,
      marketPrice: mktP,
      gstRate: gstR,
      availableStock: kit?.availableStock ?? kit?.stock_quantity ?? 999,
      inStock: kit?.inStock !== false,
      capacityKW: cap,
      tierColor: kit?.tierColor || null,
      tierBenefits: kit?.tierBenefits || [t("skc_tier_benefit_1"), t("skc_tier_benefit_2")],
      includedDeliveryCharge: kit?.includedDeliveryCharge || 0,
      image: kit?.govt_tender_image || kit?.kitImage || kit?.image_url || kit?.image || kit?.product_image || DEFAULT_KIT_IMAGE,
    };
  }, [kit, selectedVariant]);

  const cartItemId = kit ? (isCart && kit.cartItemId ? kit.cartItemId : `${kit.id}-${selectedVariant}`) : "";
  const cartItem = kit ? cart.find((item) => item.cartItemId === cartItemId) : null;

  const isMaxStockReached = useMemo(() => {
    const stockLimit = currentVariant?.availableStock !== undefined ? currentVariant.availableStock : 999;
    return cartItem && cartItem.qty >= stockLimit;
  }, [cartItem, currentVariant?.availableStock]);

  // Memoize type class function for usageType
  const getUsageTypeClass = useCallback(() => {
    return "bg-primary/5 text-primary border border-primary/15";
  }, []);

  // Memoize tier styling and icon
  const getTierConfig = useCallback((tier, color, benefits = []) => {
    const tierLabel = tier || t("skc_tier_standard");
    const hasCustomColor = !!color;
    const iconColor = hasCustomColor ? color : undefined;

    // Create a dynamic description from the first benefit or a default placeholder
    const firstBenefit = benefits && benefits.length > 0 ? benefits[0] : "";
    const description = firstBenefit || t("skc_tier_desc_default");

    return {
      bg: hasCustomColor ? "" : "bg-primary/5 dark:bg-primary/10",
      text: hasCustomColor ? "" : "text-primary dark:text-info",
      border: hasCustomColor ? "" : "border-primary/15 dark:border-info/20",
      gradient: hasCustomColor ? "" : "bg-gradient-to-r from-primary/5 to-primary/10",
      icon: <FaAward className={hasCustomColor ? "" : "text-primary dark:text-info"} style={iconColor ? { color: iconColor } : undefined} />,
      label: tierLabel,
      customColor: color || null,
      description: description
    };
  }, [t]);

  const usageTypeClass = useMemo(() => getUsageTypeClass(kit?.usageType), [getUsageTypeClass, kit?.usageType]);
  const tierConfig = useMemo(() => getTierConfig(currentVariant?.productTier, currentVariant?.tierColor, currentVariant?.tierBenefits), [getTierConfig, currentVariant?.productTier, currentVariant?.tierColor, currentVariant?.tierBenefits]);

  const isBundleEligible = useMemo(() => {
    if (!activeOffers || activeOffers.length === 0) return false;
    const bundleOffer = activeOffers.find(o => o.offer_type === 'bundle');
    if (!bundleOffer) return false;
    if (!bundleOffer.products_applicable || bundleOffer.products_applicable.length === 0) {
      return true;
    }
    return bundleOffer.products_applicable.some(pId => pId.toString() === kit.id.toString());
  }, [activeOffers, kit?.id]);

  const cardBaseClasses = "bg-surface p-3 rounded-lg border border-border min-w-[260px] flex-shrink-0 shadow-sm hover:shadow-md transition-all duration-300";

  // Scroll handlers
  const handleStart = useCallback((e) => {
    setIsScrolling(true);
    let pageX = e.type === "touchstart" ? e.touches[0].pageX : e.pageX;
    setStartX(pageX + scrollRef.current.scrollLeft);
  }, []);

  const handleMove = useCallback((e) => {
    if (!isScrolling) return;
    e.preventDefault();
    let pageX = e.type === "touchmove" ? e.touches[0].pageX : e.pageX;
    scrollRef.current.scrollLeft = startX - pageX;
  }, [isScrolling, startX]);

  const handleEnd = useCallback(() => {
    setIsScrolling(false);
  }, []);

  // Look up quantity tier pricing for current selection (tab-aware + nearest lower slab fallback)
  const activeTierPricing = useMemo(() => {
    const qty = Number(selectedOrderQty);
    if (!qty) return null;

    const looseList = Array.isArray(kit?.loose_order_pricing) ? kit.loose_order_pricing : [];
    const poList = Array.isArray(kit?.po_order_pricing) ? kit.po_order_pricing : [];

    const findBestMatch = (list) => {
      const valid = list.filter((t) => Number(t.quantity) > 0 && Number(t.price_per_kit) > 0);
      if (valid.length === 0) return null;
      const exact = valid.find((t) => Number(t.quantity) === qty);
      if (exact) return exact;
      const lowerSlabs = valid
        .filter((t) => Number(t.quantity) <= qty)
        .sort((a, b) => Number(b.quantity) - Number(a.quantity));
      return lowerSlabs[0] || null;
    };

    const primaryType = activeTierType === "po" ? "po" : "loose";
    const primaryList = primaryType === "po" ? poList : looseList;
    const secondaryType = primaryType === "po" ? "loose" : "po";
    const secondaryList = primaryType === "po" ? looseList : poList;

    const matchedPrimary = findBestMatch(primaryList);
    if (matchedPrimary) {
      return {
        type: primaryType,
        quantity: qty,
        price_per_kit: Number(matchedPrimary.price_per_kit),
        discount_amount: Number(matchedPrimary.discount_amount || 0),
      };
    }

    const matchedSecondary = findBestMatch(secondaryList);
    if (matchedSecondary) {
      return {
        type: secondaryType,
        quantity: qty,
        price_per_kit: Number(matchedSecondary.price_per_kit),
        discount_amount: Number(matchedSecondary.discount_amount || 0),
      };
    }

    return null;
  }, [selectedOrderQty, activeTierType, kit?.loose_order_pricing, kit?.po_order_pricing]);

  // Memoize formatted prices and calculations
  const formattedPrices = useMemo(() => {
    const baselineOurPrice = Number(currentVariant?.ourPrice || kit?.ourPrice || kit?.selling_price_inr || 0);
    const ourPriceNum = activeTierPricing?.price_per_kit > 0
      ? activeTierPricing.price_per_kit
      : baselineOurPrice;

    const baseMarketPrice = Number(currentVariant?.marketPrice || kit?.marketPrice || (baselineOurPrice > 0 ? Math.round(baselineOurPrice * 1.15) : 0));
    const marketPriceNum = (activeTierPricing?.discount_amount > 0)
      ? (ourPriceNum + activeTierPricing.discount_amount)
      : baseMarketPrice;

    const gstRate = Number(
      currentVariant?.gstRate ??
      currentVariant?.gst_rate ??
      kit?.gstRate ??
      kit?.gst_rate ??
      kit?.pricing?.gstRate ??
      kit?.pricing?.gst_rate ??
      13.8
    );
    const gstIncludedAmount = ourPriceNum > 0 && !isNaN(ourPriceNum)
      ? Math.max(0, ourPriceNum - Math.round(ourPriceNum / (1 + (gstRate / 100))))
      : 0;

    const orderQtyNum = Number(selectedOrderQty) || 1;
    const totalOrderValue = ourPriceNum * orderQtyNum;

    return {
      marketPrice: marketPriceNum > 0 ? marketPriceNum.toLocaleString("en-IN") : "",
      ourPrice: ourPriceNum > 0 ? ourPriceNum.toLocaleString("en-IN") : "0",
      rawOurPrice: ourPriceNum,
      rawMarketPrice: marketPriceNum,
      totalOrderValue: totalOrderValue > 0 ? totalOrderValue.toLocaleString("en-IN") : "0",
      rawTotalOrderValue: totalOrderValue,
      gstIncluded: gstIncludedAmount > 0 ? gstIncludedAmount.toLocaleString("en-IN") : "0",
      gstRate: !isNaN(gstRate) ? gstRate : 13.8,
    };
  }, [currentVariant?.marketPrice, currentVariant?.ourPrice, currentVariant?.gstRate, kit, activeTierPricing, selectedOrderQty]);

  // Cart actions
  const desiredOrderType = hasOrderQuantities ? (activeTierType === "po" ? "po_order" : "loose_order") : "loose_order";
  const isSameModeInCart = Boolean(cartItem && getCartItemOrderType(cartItem) === desiredOrderType);

  const proceedAddToCart = useCallback(() => {
    const conflictMsg = getCartConflictMessage(cart, desiredOrderType);
    if (conflictMsg) {
      dispatch(setAlert({ type: "error", message: conflictMsg }));
      return;
    }
    const qtyToAdd = hasOrderQuantities ? (selectedOrderQty || currentCategoryQuantities[0] || 1) : 1;

    dispatch(addToCart({
      id: kit.id,
      variantIndex: selectedVariant,
      qty: qtyToAdd,
      order_type: desiredOrderType,
      price_per_kit: activeTierPricing?.price_per_kit || formattedPrices.rawOurPrice,
    }));
  }, [dispatch, cart, desiredOrderType, kit?.id, selectedVariant, hasOrderQuantities, activeTierType, selectedOrderQty, currentCategoryQuantities, activeTierPricing, formattedPrices?.rawOurPrice]);

  const handleAddToCart = useCallback(() => {
    if (!isAuthenticated) {
      dispatch(setShowAuthDialog(true));
      return;
    }
    const conflictMsg = getCartConflictMessage(cart, desiredOrderType);
    if (hasOrderQuantities && activeTierType === "po") {
      setShowPoCartPrompt(true);
      return;
    }
    if (conflictMsg) {
      dispatch(setAlert({ type: "error", message: conflictMsg }));
      return;
    }
    if (hasOrderQuantities && activeTierType === "loose" && canShowTrialForLoose) {
      setShowLooseCartPrompt(true);
      return;
    }
    proceedAddToCart();
  }, [dispatch, isAuthenticated, cart, desiredOrderType, hasOrderQuantities, activeTierType, canShowTrialForLoose, proceedAddToCart]);

  const handleDecreaseQty = useCallback(() => {
    if (hasOrderQuantities) {
      const currentQty = cartItem?.qty || 0;
      const prevQty = [...currentCategoryQuantities].reverse().find(q => q < currentQty);
      if (prevQty) {
        dispatch(addToCart({
          id: kit.id,
          variantIndex: selectedVariant,
          qty: prevQty,
          replace: true,
          price_per_kit: activeTierPricing?.price_per_kit || formattedPrices.rawOurPrice,
        }));
      } else {
        dispatch(removeFromCart(cartItemId));
      }
    } else {
      if (cartItem?.qty > 1) {
        dispatch(decreaseQty(cartItemId));
      } else {
        dispatch(removeFromCart(cartItemId));
      }
    }
  }, [dispatch, cartItemId, cartItem?.qty, hasOrderQuantities, currentCategoryQuantities, kit?.id, selectedVariant, activeTierPricing, formattedPrices?.rawOurPrice]);

  const handleIncreaseQty = useCallback(() => {
    if (hasOrderQuantities) {
      const currentQty = cartItem?.qty || 0;
      const nextQty = currentCategoryQuantities.find(q => q > currentQty);
      if (nextQty) {
        dispatch(addToCart({
          id: kit.id,
          variantIndex: selectedVariant,
          qty: nextQty,
          replace: true,
          price_per_kit: activeTierPricing?.price_per_kit || formattedPrices.rawOurPrice,
        }));
      }
    } else {
      dispatch(increaseQty(cartItemId));
    }
  }, [dispatch, cartItemId, hasOrderQuantities, currentCategoryQuantities, kit?.id, selectedVariant, cartItem?.qty, activeTierPricing, formattedPrices?.rawOurPrice]);

  const handleVariantChange = useCallback((index) => {
    setSelectedVariant(index);
    setShowVariants(false);
    setShowVariantComparison(false);
  }, []);

  const discountPercentage = useMemo(() => {
    const mkt = formattedPrices.rawMarketPrice || 0;
    const our = formattedPrices.rawOurPrice || 0;
    if (!mkt || !our || mkt <= our) return 0;
    return Math.round(((mkt - our) / mkt) * 100);
  }, [formattedPrices.rawMarketPrice, formattedPrices.rawOurPrice]);

  // Safe display variables
  const displayKitName = useMemo(() => {
    return kit?.kitName || kit?.title || kit?.name || t("skc_default_name");
  }, [kit?.kitName, kit?.title, kit?.name, t]);

  const displayImage = useMemo(() => {
    return resolveImageUrl(
      kit?.govt_tender_image ||
      kit?.kitImage ||
      kit?.image_url ||
      kit?.image ||
      kit?.product_image ||
      currentVariant?.image ||
      kit?.panel?.panelImage ||
      DEFAULT_KIT_IMAGE
    );
  }, [kit, currentVariant]);

  const displayDescription = useMemo(() => {
    return kit?.description || kit?.summary || currentVariant?.description || t("skc_default_desc");
  }, [kit?.description, kit?.summary, currentVariant?.description, t]);

  const displayCapacity = useMemo(() => {
    if (kit?.capacityKW !== undefined && kit.capacityKW !== null && kit.capacityKW !== "") {
      return `${kit.capacityKW} kW`;
    }
    if (currentVariant?.capacityKW !== undefined && currentVariant.capacityKW !== null && currentVariant.capacityKW !== "") {
      return `${currentVariant.capacityKW} kW`;
    }
    if (kit?.wattage) {
      return kit.wattage >= 100 ? `${(kit.wattage / 1000).toFixed(2)} kW` : `${kit.wattage} kW`;
    }
    return "0.55 kW";
  }, [kit?.capacityKW, currentVariant?.capacityKW, kit?.wattage]);

  // Cart calculations
  const cartCalculations = useMemo(() => {
    if (!cartItem || !currentVariant) {
      return {
        totalSavings: 0,
        totalAmount: 0,
        totalItems: 0,
        quantity: 0
      };
    }

    const quantity = cartItem.qty;
    const totalMarketPrice = quantity * currentVariant.marketPrice;
    const totalOurPrice = quantity * currentVariant.ourPrice;
    const savings = totalMarketPrice - totalOurPrice;
    const totalDeliverySavings = quantity * (currentVariant.includedDeliveryCharge || 0);
    const totalSavings = savings + totalDeliverySavings;

    return {
      savings,
      totalSavings,
      totalDeliverySavings,
      totalAmount: totalOurPrice,
      totalItems: quantity,
      quantity,
      totalMarketPrice
    };
  }, [cartItem, currentVariant]);

  const formattedCalculations = useMemo(() => ({
    savings: cartCalculations.savings?.toLocaleString("en-IN"),
    totalSavings: cartCalculations.totalSavings?.toLocaleString("en-IN"),
    totalDeliverySavings: cartCalculations.totalDeliverySavings?.toLocaleString("en-IN"),
    totalAmount: cartCalculations.totalAmount?.toLocaleString("en-IN"),
    totalMarketPrice: cartCalculations.totalMarketPrice?.toLocaleString("en-IN"),
  }), [cartCalculations]);

  // Handle variant selection from comparison modal
  const handleCompareVariantSelect = useCallback((index) => {
    setSelectedVariant(index);
    setShowVariantComparison(false);
    setShowVariants(false);
  }, []);

  // Variant comparison content
  const VariantComparisonContent = useCallback(() => (
    <div className="p-2">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {kit.variants.map((variant, index) => {
          const variantTierConfig = getTierConfig(variant.productTier, variant.tierColor, variant.tierBenefits);
          const variantDiscount = variant.marketPrice > variant.ourPrice
            ? Math.round(((variant.marketPrice - variant.ourPrice) / variant.marketPrice) * 100)
            : 0;

          return (
            <div key={index} className={`flex flex-col border rounded-lg p-4 ${index === selectedVariant ? 'border-primary ring-2 ring-primary/20' : 'border-border'}`}
              style={index === selectedVariant && variant.tierColor ? { borderColor: variant.tierColor, boxShadow: `0 0 0 2px ${variant.tierColor}30` } : undefined}
            >
              <div
                className={`flex items-center gap-2 mb-3 ${variantTierConfig.gradient} p-2 rounded-lg`}
                style={variant.tierColor ? { background: `${variant.tierColor}15` } : undefined}
              >
                {variantTierConfig.icon}
                <span
                  className={`font-bold ${variantTierConfig.text}`}
                  style={variant.tierColor ? { color: variant.tierColor } : undefined}
                >{variant.productTier}</span>
              </div>

              <div className="space-y-3 flex-1 flex flex-col justify-between">
                <div>
                  {/* Price */}
                  <div>
                    <div className="text-xs text-text-secondary">{t("skc_cmp_our_price")}</div>
                    <div
                      className="text-2xl font-bold text-primary"
                      style={variant.tierColor ? { color: variant.tierColor } : undefined}
                    >₹{variant.ourPrice?.toLocaleString("en-IN")}</div>
                    <div className="flex items-center gap-2 text-sm">
                      {variant.marketPrice > variant.ourPrice && (
                        <span className="text-text-secondary line-through">₹{variant.marketPrice?.toLocaleString("en-IN")}</span>
                      )}
                      {variantDiscount > 0 && (
                        <span className="bg-success/10 text-success text-xs font-semibold px-2 py-0.5 rounded-full">
                          {t("skc_cmp_pct_off", { pct: variantDiscount })}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Benefits */}
                  {variant.tierBenefits && variant.tierBenefits.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-text-primary mb-2">{t("skc_cmp_benefits")}</div>
                      <ul className="space-y-1">
                        {variant.tierBenefits.map((benefit, i) => (
                          <li key={i} className="text-xs flex items-start gap-1">
                            <FaCheck className="text-success text-xs mt-0.5 flex-shrink-0" />
                            <span>{benefit}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Delivery */}
                  {variant.includedDeliveryCharge > 0 && (
                    <div className="text-xs flex items-center gap-1 text-success">
                      <FaTruck />
                      {t("skc_cmp_free_delivery", { amount: variant.includedDeliveryCharge.toLocaleString("en-IN") })}
                    </div>
                  )}

                  {/* Stock Status */}
                  <div className="text-sm">
                    {variant.inStock ? (
                      <span className="text-success flex items-center gap-1">
                        <FaCheck className="text-xs" /> {t("skc_cmp_in_stock")}
                      </span>
                    ) : (
                      <span className="text-red-500">{t("skc_cmp_out_stock")}</span>
                    )}
                  </div>
                </div>
                {/* Select Button */}
                {index !== selectedVariant && variant.inStock && (
                  <Button
                    onClick={() => handleCompareVariantSelect(index)}
                    variant="outline"
                    size="sm"
                    className="w-full"
                  >
                    {t("skc_cmp_select_variant")}
                  </Button>
                )}
                {index === selectedVariant && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full"
                    onClick={() => setShowVariantComparison(false)}
                  >
                    {t("skc_cmp_curr_selected")}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  ), [kit, selectedVariant, getTierConfig, handleCompareVariantSelect]);

  // Component sections
  const componentSections = useMemo(() => {
    const sections = [];

    if (kit.includedComponents && kit.includedComponents.length > 0) {
      kit.includedComponents.forEach(comp => {
        const isPanel = comp.actualType === "panel";
        const isInverter = comp.actualType === "inverter";
        sections.push({
          icon: isPanel ? <FaSolarPanel className="text-amber-500" /> : isInverter ? <FaBolt className="text-blue-600" /> : <FaCogs className="text-purple-600" />,
          title: isPanel ? t("skc_comp_panel") : isInverter ? t("skc_comp_inverter") : comp.name || t("skc_comp_default"),
          isBos: false,
          data: comp,
          fields: isPanel
            ? ["brandName", "technologyType", "wattPerPanel", "quantity", "efficiencyPercent", "warrantyYears"]
            : isInverter
              ? ["brandName", "type", "category", "capacityKW", "efficiencyPercent", "warrantyYears", "quantity"]
              : ["brandName", "skuCode", "quantity"],
          imageField: "image"
        });
      });
    } else {
      if (kit.panel) {
        sections.push({
          icon: <FaSolarPanel className="text-amber-500" />,
          title: t("skc_comp_panel"),
          isBos: false,
          data: kit.panel,
          fields: ["brandName", "technologyType", "wattPerPanel", "quantity", "efficiencyPercent", "warrantyYears"],
          imageField: "panelImage"
        });
      }
      if (kit.inverter) {
        sections.push({
          icon: <FaBolt className="text-blue-600" />,
          title: t("skc_comp_inverter"),
          isBos: false,
          data: kit.inverter,
          fields: ["brandName", "type", "category", "capacityKW", "efficiencyPercent", "warrantyYears", "quantity"],
          imageField: "inverterImage"
        });
      }
    }

    if (kit.BOSKit) {
      sections.push({
        icon: <FaCogs className="text-purple-600" />,
        title: t("skc_comp_bos"),
        isBos: true,
        data: kit.BOSKit,
        fields: ["brandName"],
        imageField: "BOSKitImage"
      });
    }

    return sections.filter(Boolean);
  }, [kit, t]);

  // Field label configuration
  const getFieldConfig = useCallback((field) => {
    const configs = {
      wattPerPanel: { label: t("skc_fld_watt"), unit: "W" },
      capacityKW: { label: t("skc_fld_capacity"), unit: "kW" },
      capacityKWh: { label: t("skc_fld_battery_cap"), unit: "kWh" },
      efficiencyPercent: { label: t("skc_fld_efficiency"), unit: "%" },
      installationAngle: { label: t("skc_fld_angle"), unit: "" },
      windResistanceKmph: { label: t("skc_fld_wind"), unit: "km/h" },
      warrantyYears: { label: t("skc_fld_warranty"), unit: t("skc_unit_yrs") },
      cycles: { label: t("skc_fld_cycles"), unit: "" },
      brandName: { label: t("skc_fld_brand"), unit: "" },
      type: { label: t("skc_fld_type"), unit: "" },
      technologyType: { label: t("skc_fld_tech"), unit: "" },
      category: { label: t("skc_fld_category"), unit: "" },
      quantity: { label: t("skc_fld_qty"), unit: "" }
    };
    return configs[field] || { label: field, unit: "" };
  }, [t]);

  if (!kit) return null;

  return (
    <div className="bg-surface rounded-2xl shadow-md p-6 border border-border max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6 border-b border-border pb-5">
        <div className="flex-1">
          {kit.variants && kit.variants.length > 0 ? (
            <div className={`inline-flex items-center gap-3 p-3 rounded-2xl border ${tierConfig.border} bg-gradient-to-tr ${tierConfig.gradient} shadow-xs`}
              style={currentVariant?.tierColor ? {
                borderColor: `${currentVariant.tierColor}30`,
                background: `linear-gradient(135deg, ${currentVariant.tierColor}05, ${currentVariant.tierColor}15)`
              } : undefined}
            >
              <div className="p-2.5 rounded-xl bg-surface shadow-xs">
                {tierConfig.icon}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className={`font-black text-base ${tierConfig.text}`}
                    style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : undefined}
                  >{kit.brand} • {tierConfig.label}</span>
                  <span className="text-[10px] font-bold text-text-muted bg-surface px-2 py-0.5 rounded-full border border-border">
                    {currentVariant?.productTier}
                  </span>
                </div>
                <p className="text-xs text-text-secondary font-medium mt-0.5 max-w-md leading-tight">{currentVariant?.tierBenefits?.[0] || tierConfig.description}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-3 rounded-2xl border border-border bg-surface-hover shadow-xs">
              <div className="p-2.5 rounded-xl bg-surface shadow-xs text-text-muted">
                <FaHome />
              </div>
              <div>
                <span className="font-black text-base text-text-primary">{kit.brand}</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-3.5 py-1 text-xs font-bold rounded-full shadow-xs ${!kit?.usageTypeColor ? usageTypeClass : ""}`}
            style={kit?.usageTypeColor ? {
              backgroundColor: `${kit.usageTypeColor}15`,
              color: kit.usageTypeColor,
              borderColor: `${kit.usageTypeColor}35`
            } : undefined}
          >
            {kit?.usageTypeImage && (
              <img
                src={kit.usageTypeImage.startsWith("http") ? kit.usageTypeImage : `http://localhost:5000${kit.usageTypeImage}`}
                alt=""
                className="w-5 h-5 object-contain rounded-full shrink-0"
              />
            )}
            <span>{kit?.usageType}</span>
          </span>
          {kit?.is_govt_tender && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black rounded-full bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 text-white border border-blue-400/40 shadow-xs uppercase tracking-wider">
              <FaLandmark className="text-amber-300 text-[10px]" />
              <span>{kit.govt_tender_badge || t("skc_govt_tender")}</span>
            </span>
          )}
          {isBundleEligible && (
            <span className="px-3.5 py-1 text-xs font-bold rounded-full bg-blue-600 text-white shadow-xs flex items-center gap-1">
              {t("skc_bundle_eligible")}
            </span>
          )}
          {!currentVariant?.inStock && (
            <span className="px-3.5 py-1 text-xs font-bold rounded-full bg-red-50 text-red-600 border border-red-200 shadow-xs">
              {t("skc_cmp_out_stock")}
            </span>
          )}
        </div>
      </div>

      {/* Variant Selector and Compare Button */}
      {kit.variants?.length > 1 && !isCart && (
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <button
              onClick={() => setShowVariants(!showVariants)}
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-surface-hover hover:bg-surface-hover/80 rounded-xl border border-border transition-colors w-full text-left"
            >
              <span className="flex items-center gap-2">
                {tierConfig.icon}
                <span className="font-semibold text-text-primary text-sm">{t("skc_select_variant")} </span>
                <span
                  className="font-bold text-sm"
                  style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : { color: 'var(--color-primary)' }}
                >{currentVariant?.productTier}</span>
                <span
                  className="font-extrabold text-sm ml-2"
                  style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : { color: 'var(--color-primary)' }}
                >
                  ₹{currentVariant?.ourPrice?.toLocaleString("en-IN")}
                </span>
              </span>
              {showVariants ? <FaChevronUp size={12} className="text-text-muted" /> : <FaChevronDown size={12} className="text-text-muted" />}
            </button>

            {showVariants && (
              <div className="absolute top-full left-0 mt-1.5 bg-surface rounded-xl border border-border shadow-xl z-20 w-full sm:min-w-[320px] max-w-full overflow-hidden">
                {kit.variants.map((variant, index) => {
                  const variantTierConfig = getTierConfig(variant.productTier, variant.tierColor);
                  const variantDiscount = variant.marketPrice > variant.ourPrice
                    ? Math.round(((variant.marketPrice - variant.ourPrice) / variant.marketPrice) * 100)
                    : 0;
                  return (
                    <button
                      key={index}
                      onClick={() => handleVariantChange(index)}
                      className={`w-full flex items-center justify-between px-4 py-3 hover:bg-surface-hover transition-colors ${index === selectedVariant ? 'bg-primary/[0.03]' : ''
                        } ${index !== kit.variants.length - 1 ? 'border-b border-border' : ''}`}
                      style={index === selectedVariant && variant.tierColor ? { backgroundColor: `${variant.tierColor}08` } : undefined}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-2 rounded-lg ${variantTierConfig.gradient}`}
                          style={variant.tierColor ? { background: `${variant.tierColor}20` } : undefined}
                        >
                          {variantTierConfig.icon}
                        </div>
                        <div className="text-left">
                          <span
                            className="font-bold text-sm text-text-primary block"
                            style={variant.tierColor ? { color: variant.tierColor } : undefined}
                          >{variant.productTier}</span>
                          {variantDiscount > 0 && (
                            <span className="text-[10px] text-text-muted font-semibold">
                              {t("skc_save_pct", { pct: variantDiscount })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <span
                          className="font-extrabold text-sm block"
                          style={variant.tierColor ? { color: variant.tierColor } : { color: 'var(--color-primary)' }}
                        >₹{variant.ourPrice?.toLocaleString("en-IN")}</span>
                        {variant.marketPrice > variant.ourPrice && (
                          <span className="text-[10px] text-text-muted line-through font-medium">₹{variant.marketPrice?.toLocaleString("en-IN")}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <Button
            onClick={() => setShowVariantComparison(true)}
            variant="outline"
            size="md"
            className="sm:w-auto rounded-xl border-border text-text-primary dark:text-info font-bold hover:bg-surface-hover"
            leftIcon={<FaBalanceScale />}
          >
            {t("skc_compare_variants")}
          </Button>
        </div>
      )}

      {/* Variant Comparison Dialog */}
      <Dialog
        isOpen={showVariantComparison}
        onClose={() => setShowVariantComparison(false)}
        title={t("skc_compare_title", { name: kit.kitName })}
        size="lg"
      >
        <VariantComparisonContent />
      </Dialog>

      {/* Kit Image */}
      <div className="mb-6 flex justify-center items-center bg-gradient-to-tr from-surface-hover/30 to-surface-hover/60 rounded-2xl p-2 border border-border w-full h-80 overflow-hidden group">
        <img
          src={displayImage}
          alt={displayKitName}
          className="w-full h-full object-contain transition-transform duration-500 hover:scale-110"
          loading="lazy"
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = DEFAULT_KIT_IMAGE;
          }}
        />
      </div>

      {/* Kit Name */}
      <h2 className="text-2xl font-black text-text-primary text-center mb-2 tracking-tight">
        {displayKitName}
      </h2>
      {(kit.districtName || selectedDistrict?.name) && (
        <div className="flex justify-center mb-3">
          <span className="bg-primary/10 text-primary border border-primary/20 text-xs font-black px-3 py-1 rounded-full flex items-center gap-1.5">
            <FaMapMarkerAlt size={12} className="text-primary dark:text-info shrink-0" /> {t("skc_district_badge", { name: kit.districtName || selectedDistrict?.name })}
          </span>
        </div>
      )}

      {kit?.hasDatasheet && (
        <div className="flex justify-center mb-5">
          <button
            type="button"
            onClick={() => setShowDatasheetModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 text-xs font-black uppercase tracking-wider transition-all duration-200 shadow-xs cursor-pointer hover:scale-105"
          >
            <FaFilePdf size={14} className="text-red-500" />
            <span>{t("skc_view_datasheet")}</span>
          </button>
        </div>
      )}

      {/* Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2 bg-surface-hover/60 border border-border p-4 rounded-2xl flex items-center border-l-4 border-l-primary">
          <p className="text-xs md:text-sm text-text-secondary leading-relaxed font-medium">{displayDescription}</p>
        </div>
        <div className="grid grid-cols-1 gap-2.5">
          <div className="flex items-center gap-3 p-3 bg-surface-hover/60 border border-border rounded-xl">
            <div className="p-2 rounded-lg bg-primary/10 text-primary"><FaBolt size={14} /></div>
            <div>
              <div className="text-[10px] text-text-muted font-bold uppercase tracking-wider">{t("skc_spec_capacity")}</div>
              <div className="text-sm font-black text-text-primary">{displayCapacity}</div>
            </div>
          </div>
          {kit.warrantyYears && (
            <div className="flex items-center gap-3 p-3 bg-surface-hover/60 border border-border rounded-xl">
              <div className="p-2 rounded-lg bg-success/10 text-success font-semibold"><FaCheck size={14} /></div>
              <div>
                <div className="text-[10px] text-text-muted font-bold uppercase tracking-wider">{t("skc_spec_warranty")}</div>
                <div className="text-sm font-black text-text-primary">{t("skc_spec_years", { years: kit.warrantyYears })}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tier Benefits */}
      {currentVariant?.tierBenefits && currentVariant.tierBenefits.length > 0 && (
        <div
          className={`mb-6 border ${tierConfig.border} ${tierConfig.bg}/30 rounded-2xl p-5 shadow-xs`}
          style={currentVariant?.tierColor ? {
            borderColor: `${currentVariant.tierColor}40`,
            backgroundColor: `${currentVariant.tierColor}06`
          } : undefined}
        >
          <div className="flex items-center gap-2.5 mb-4">
            <span
              className={`p-2 rounded-lg bg-surface shadow-xs border ${tierConfig.border}`}
              style={currentVariant?.tierColor ? { borderColor: `${currentVariant.tierColor}40` } : undefined}
            >{tierConfig.icon}</span>
            <h4
              className="text-base font-black text-text-primary"
              style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : undefined}
            >{t("skc_tier_perks", { tier: tierConfig.label })}</h4>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {currentVariant.tierBenefits.map((benefit, index) => (
              <div key={index} className="flex items-center gap-3 bg-surface p-3 rounded-xl border border-border shadow-xs hover:shadow-sm transition-all duration-200">
                <div
                  className={`p-1 rounded-full ${tierConfig.bg} border ${tierConfig.border}`}
                  style={currentVariant?.tierColor ? {
                    backgroundColor: `${currentVariant.tierColor}15`,
                    borderColor: `${currentVariant.tierColor}40`
                  } : undefined}
                >
                  <FaCheck
                    className={`text-[10px] ${tierConfig.text}`}
                    style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : undefined}
                  />
                </div>
                <span className="text-xs font-semibold text-text-primary">{benefit}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pricing Section */}
      <div className="mb-6 bg-gradient-to-r from-surface-hover via-surface/40 to-surface-hover/30 rounded-2xl p-5 border border-border shadow-xs">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {/* Price Display */}
          <div className="lg:col-span-2 flex flex-col justify-center">
            <div className="space-y-3">
              {discountPercentage > 0 && (
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-[11px] text-text-muted font-bold uppercase tracking-wider">{t("skc_market_price")}</span>
                  <span className="text-sm text-text-muted line-through font-medium">
                    ₹{formattedPrices.marketPrice}
                  </span>
                  <span className="bg-success/10 text-success font-semibold border border-success/20 text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                    {t("skc_cmp_pct_off", { pct: discountPercentage })}
                  </span>
                </div>
              )}

              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-[11px] text-text-muted font-bold uppercase tracking-wider">{t("skc_cmp_our_price")}</span>
                <div
                  className="flex items-center text-primary"
                  style={currentVariant?.tierColor ? { color: currentVariant.tierColor } : undefined}
                >
                  <FaRupeeSign className="text-xl mr-0.5" />
                  <span className="text-3xl font-black tracking-tight">
                    {formattedPrices.ourPrice}
                  </span>
                  <span className="text-xs text-text-secondary font-semibold ml-1">{t("skc_per_kit")}</span>
                </div>
                {activeTierPricing && (
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${activeTierPricing.type === 'po'
                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                    : 'bg-primary/10 text-primary dark:text-info border border-primary/20'
                    }`}>
                    {activeTierPricing.type === 'po' ? t("skc_po_bulk_tier") : t("skc_loose_tier")}
                  </span>
                )}
                {discountPercentage > 0 && (
                  <span className="bg-emerald-500 text-white text-[11px] font-black px-2.5 py-1 rounded-full shadow-xs">
                    {t("skc_save_pct", { pct: discountPercentage })}
                  </span>
                )}
              </div>
              {selectedOrderQty > 1 && (
                <div className="text-sm font-black text-primary dark:text-info flex items-center gap-1.5 pt-1">
                  <span>{t("skc_batch_total")}</span>
                  <span>₹{formattedPrices.totalOrderValue}</span>
                  <span className="text-xs font-normal text-text-muted">{t("skc_batch_qty", { qty: selectedOrderQty })}</span>
                </div>
              )}
            </div>
          </div>

          {/* Per Item Info */}
          <div className="bg-surface rounded-xl p-4 border border-border shadow-xs flex flex-col justify-between">
            <h4 className="font-bold text-text-primary mb-2.5 flex items-center gap-1.5 text-xs uppercase tracking-wider">
              <FaTag className="text-primary text-[10px]" />
              {t("skc_summary_title")}
            </h4>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between items-center pb-1.5 border-b border-border">
                <span className="text-text-muted font-medium">{t("skc_price_per_kit")}</span>
                <span className="font-black text-text-primary">₹{formattedPrices.ourPrice}</span>
              </div>
              {selectedOrderQty > 1 && (
                <div className="flex justify-between items-center pb-1.5 border-b border-border">
                  <span className="text-text-muted font-medium">{t("skc_batch_total_qty", { qty: selectedOrderQty })}</span>
                  <span className="font-black text-primary">₹{formattedPrices.totalOrderValue}</span>
                </div>
              )}
              {currentVariant?.includedDeliveryCharge > 0 && (
                <div className="flex justify-between items-center text-success font-semibold">
                  <span className="flex items-center gap-1">
                    <FaTruck size={10} />
                    {t("skc_free_delivery_lbl")}
                  </span>
                  <span className="font-bold">{t("skc_saved_amount", { amount: ((currentVariant.includedDeliveryCharge) * (Number(selectedOrderQty) || 1)).toLocaleString("en-IN") })}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Cart Summary */}
      {cartItem && cartCalculations.quantity > 0 && (
        <div className="mb-6 bg-gradient-to-r from-primary/[0.02] via-emerald/[0.02] to-blue-50/10 rounded-2xl p-5 border border-primary/20 shadow-xs">
          <h3 className="text-base font-black text-text-primary mb-4 flex items-center gap-2">
            <FaShoppingCart className="text-primary dark:text-info text-sm" />
            {t("skc_cart_summary")}
          </h3>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Amounts */}
            <div className="space-y-2.5">
              <div className="flex justify-between items-center p-3 bg-surface border border-border rounded-xl text-xs">
                <span className="text-text-muted font-semibold">{t("skc_market_total")}</span>
                <span className="font-black text-text-primary line-through">₹{formattedCalculations.totalMarketPrice}</span>
              </div>
              <div className="flex justify-between items-center p-3 bg-primary/[0.03] border border-primary/20 rounded-xl text-xs">
                <span className="font-bold text-primary dark:text-info">{t("skc_total")}</span>
                <span className="text-base font-black text-primary dark:text-info flex items-center">
                  <FaRupeeSign className="text-xs mr-0.5" />
                  {formattedCalculations.totalAmount}
                </span>
              </div>
            </div>

            {/* Savings */}
            {cartCalculations.totalSavings > 0 && (
              <div className="bg-surface border border-border rounded-xl p-4 flex flex-col justify-between">
                <div className="flex items-center gap-1.5 mb-3">
                  <FaPiggyBank className="text-emerald-500 text-sm" />
                  <span className="font-bold text-emerald-500 text-xs uppercase tracking-wider">{t("skc_total_savings")}</span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-text-muted font-medium">{t("skc_you_save")}</span>
                    <span className="font-black text-success">₹{formattedCalculations.savings}</span>
                  </div>
                  {currentVariant?.includedDeliveryCharge > 0 && (
                    <div className="flex justify-between">
                      <span className="text-text-muted font-medium">{t("skc_free_delivery_lbl")}</span>
                      <span className="font-black text-blue-600">₹{(currentVariant.includedDeliveryCharge * cartCalculations.quantity).toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  <div className="pt-2 mt-2 border-t border-border">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-success">{t("skc_total_saved")}</span>
                      <span className="font-black text-success text-sm">₹{formattedCalculations.totalSavings}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Item Calculation */}
          <div className="mt-4 bg-surface/80 rounded-xl p-3 text-center border border-border text-xs">
            <p className="font-bold text-text-primary">
              {t("skc_in_cart_count", {
                count: cartCalculations.quantity,
                itemWord: cartCalculations.quantity === 1 ? t("skc_item_sing") : t("skc_item_plur"),
              })}
            </p>
            <p className="text-text-muted font-semibold mt-1">
              {t("skc_each_rate", { count: cartCalculations.quantity, price: formattedPrices.ourPrice })}
            </p>
          </div>
        </div>
      )}

      {/* Cart Controls */}
      <div className="mb-6 flex flex-col gap-4 border-b border-border pb-5">
        <div className="w-full">
          {hasOrderQuantities ? (
            /* Order Quantity Chips Mode */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-text-secondary uppercase tracking-wider">
                  {t("skc_avail_qty_heading")}
                </span>
                {cartItem && (
                  <span className="text-[11px] font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/20">
                    {t("skc_selected_qty", { qty: cartItem.qty })}
                  </span>
                )}
              </div>

              {/* Category Switcher Tabs (Loose vs PO) if both exist */}
              {hasLooseQuantities && hasPoQuantities && (
                <div className="flex rounded-xl bg-surface-hover p-1 border border-border text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setActiveTierType("loose")}
                    className={`flex-1 py-1.5 px-3 rounded-lg transition-all text-center ${activeTierType === "loose"
                      ? "bg-surface text-primary shadow-xs font-black"
                      : "text-text-secondary hover:text-text-primary"
                      }`}
                  >
                    {t("skc_loose_tab", { min: looseOrderQuantities[0] || 5, max: looseOrderQuantities[looseOrderQuantities.length - 1] || 25 })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTierType("po")}
                    className={`flex-1 py-1.5 px-3 rounded-lg transition-all text-center ${activeTierType === "po"
                      ? "bg-surface text-amber-600 dark:text-amber-400 shadow-xs font-black"
                      : "text-text-secondary hover:text-text-primary"
                      }`}
                  >
                    {t("skc_po_tab", { min: poOrderQuantities[0] || 100 })}
                  </button>
                </div>
              )}

              {!isSameModeInCart ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {currentCategoryQuantities.map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setSelectedOrderQty(qty)}
                        className={`px-4 py-2 rounded-xl text-xs font-black border transition-all duration-150 cursor-pointer
                          ${selectedOrderQty === qty
                            ? 'bg-primary text-white border-primary shadow-md scale-105'
                            : 'bg-surface border-border text-text-secondary hover:border-primary/50 hover:text-primary'
                          }`}
                      >
                        {t("skc_qty_kits_btn", { qty })}
                      </button>
                    ))}
                  </div>

                  <Button
                    onClick={handleAddToCart}
                    variant="primary"
                    size="lg"
                    className="w-full rounded-xl py-3 font-black bg-gradient-to-r from-primary to-primary-end shadow-md hover:shadow-lg transition-all duration-200 transform active:scale-98 mt-2"
                    leftIcon={<FaShoppingCart />}
                  >
                    {t("skc_add_kits_cart", { qty: selectedOrderQty || currentCategoryQuantities[0] || 1, amount: formattedPrices.totalOrderValue })}
                  </Button>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {currentCategoryQuantities.map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => {
                          const conflictMsg = getCartConflictMessage(cart, desiredOrderType);
                          if (conflictMsg) {
                            dispatch(setAlert({ type: "error", message: conflictMsg }));
                            return;
                          }
                          dispatch(addToCart({
                            id: kit.id,
                            variantIndex: selectedVariant,
                            qty,
                            replace: true,
                            order_type: desiredOrderType,
                            price_per_kit: activeTierPricing?.price_per_kit || formattedPrices.rawOurPrice,
                          }));
                          setSelectedOrderQty(qty);
                        }}
                        className={`px-4 py-2 rounded-xl text-xs font-black border transition-all duration-150 cursor-pointer
                          ${cartItem.qty === qty
                            ? 'bg-primary text-white border-primary shadow-md scale-105'
                            : 'bg-surface border-border text-text-secondary hover:border-primary/50 hover:text-primary'
                          }`}
                      >
                        {t("skc_qty_kits_btn", { qty })}
                      </button>
                    ))}
                  </div>

                  <Button
                    onClick={() => dispatch(removeFromCart(cartItemId))}
                    variant="outline"
                    size="md"
                    className="w-full rounded-xl py-2.5 font-bold text-rose-600 border-rose-200 hover:bg-rose-50 transition-colors"
                  >
                    {t("skc_remove_cart")}
                  </Button>
                </div>
              )}
            </div>
          ) : !currentVariant?.inStock ? (
            <Button variant="danger" size="lg" disabled className="cursor-not-allowed w-full rounded-xl py-3 font-bold">
              {t("skc_cmp_out_stock")}
            </Button>
          ) : !cartItem ? (
            <Button
              onClick={handleAddToCart}
              variant="primary"
              size="lg"
              className="w-full rounded-xl py-3 font-black bg-gradient-to-r from-primary to-primary-end shadow-md hover:shadow-lg transition-all duration-200 transform active:scale-98"
              leftIcon={<FaShoppingCart />}
            >
              {t("skc_add_to_cart")}
            </Button>
          ) : (
            <div className="space-y-2">
              <div className="flex justify-between items-center bg-gradient-to-r from-primary to-primary-end rounded-xl py-1 px-1.5 shadow-md">
                <IconButton
                  onClick={handleDecreaseQty}
                  variant="ghost"
                  size="sm"
                  className="bg-white/15 hover:bg-white/25 text-white border border-white/25 w-8 h-8 rounded-lg shadow-xs"
                >
                  <FaMinus className="text-[10px]" />
                </IconButton>
                <span className="text-sm font-black text-white px-2">
                  {t("skc_qty_in_cart", {
                    qty: cartItem.qty,
                    unit: cartItem.qty === 1 ? t("skc_unit_kit") : t("skc_unit_kits"),
                  })}
                </span>

                <IconButton
                  onClick={handleIncreaseQty}
                  variant="ghost"
                  size="sm"
                  className="bg-white/15 hover:bg-white/25 text-white border border-white/25 w-8 h-8 rounded-lg shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isMaxStockReached}
                >
                  <FaPlus className="text-[10px]" />
                </IconButton>
              </div>
              <Button
                onClick={() => dispatch(removeFromCart(cartItemId))}
                variant="outline"
                size="md"
                className="w-full rounded-xl py-2 font-bold text-rose-600 border-rose-200 hover:bg-rose-50 transition-colors"
              >
                {t("skc_remove_cart")}
              </Button>
            </div>
          )}

          {canShowOrderedBadge && (
            <button
              type="button"
              onClick={() => navigate("/track-status?tab=direct")}
              className="w-full mt-3 py-3 px-4 rounded-xl text-sm font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center justify-between shadow-xs transition-all duration-200 cursor-pointer group/trialstatus"
              title={t("skc_trial_ordered_title")}
            >
              <span className="flex items-center gap-2">
                <FaCheckCircle className="text-emerald-600 dark:text-emerald-400" />
                <span>{t("skc_trial_ordered", { count: purchasedTrialCount, limit: trialLimit })}</span>
              </span>
              <span className="text-xs font-extrabold underline group-hover/trialstatus:translate-x-0.5 transition-transform">
                {t("skc_track_status")}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Components Sections */}
      <div>
        <h3 className="text-lg font-bold text-text-primary mb-3 flex items-center gap-2">
          <FaCogs className="text-primary text-sm" />
          {t("skc_components_heading")}
        </h3>

        <div
          ref={scrollRef}
          className="flex gap-3 overflow-x-auto pb-2 cursor-grab scrollbar-hover"
          onMouseDown={handleStart}
          onMouseMove={handleMove}
          onMouseUp={handleEnd}
          onMouseLeave={handleEnd}
          onTouchStart={handleStart}
          onTouchMove={handleMove}
          onTouchEnd={handleEnd}
          style={{ cursor: isScrolling ? "grabbing" : "grab" }}
        >
          {componentSections.map((section, idx) => (
            <div key={idx} className={cardBaseClasses}>
              <h4 className="font-semibold flex items-center justify-between mb-3 text-text-primary text-base border-b border-border pb-2">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-surface-hover">{section.icon}</span>
                  {section.title}
                </div>
                {section.isBos && section.data?.components && (
                  <button
                    onClick={() => setShowBosPopup(true)}
                    className="text-primary dark:text-info hover:text-primary-dark dark:hover:text-info/80 transition-colors p-1 rounded-full hover:bg-surface-hover"
                    title={t("skc_view_comp_details")}
                  >
                    <FaInfoCircle size={16} />
                  </button>
                )}
              </h4>

              {section.data && (
                <div className="mb-3 bg-surface-hover rounded-lg p-2 flex items-center justify-center min-h-[136px]">
                  <ImageWithPlaceholder
                    src={
                      (section.imageField && section.data[section.imageField]) ||
                      section.data.image ||
                      section.data.panelImage ||
                      section.data.inverterImage ||
                      section.data.BOSKitImage ||
                      section.data.imageUrl
                    }
                    alt={section.title}
                  />
                </div>
              )}

              <div className="space-y-1">
                {section.fields.map((field, i) => {
                  const value = section.data?.[field];
                  if (value == null) return null;

                  const { label, unit } = getFieldConfig(field);

                  return (
                    <div key={i} className="flex justify-between items-center py-1 border-b border-ring last:border-b-0 text-xs">
                      <span className="text-text-secondary">{label}</span>
                      <span className="font-medium text-text-primary">
                        {value}
                        {unit && <span className="text-text-secondary text-xs ml-0.5">{unit}</span>}
                      </span>
                    </div>
                  );
                })}

                {/* Render dynamic attributes */}
                {section.data?.attributes && Array.isArray(section.data.attributes) && section.data.attributes.map((attr, i) => {
                  // Skip duplicates of system default hardcoded fields
                  const alreadyShown = section.fields.some(f => {
                    const cfg = getFieldConfig(f);
                    return cfg.label?.toLowerCase() === attr.name?.toLowerCase();
                  });
                  if (alreadyShown || attr.value == null || attr.value === "") return null;

                  return (
                    <div key={`attr-${i}`} className="flex justify-between items-center py-1 border-b border-ring last:border-b-0 text-xs">
                      <span className="text-text-secondary">{attr.name}</span>
                      <span className="font-medium text-text-primary">{attr.value}</span>
                    </div>
                  );
                })}
              </div>

              {section.isBos && section.data?.components && (
                <div className="mt-3 pt-2 border-t border-border">
                  <p className="text-xs font-semibold text-text-primary mb-2">{t("skc_bos_components")}</p>
                  <ul className="space-y-1">
                    {section.data.components.map((comp, i) => (
                      <li
                        key={i}
                        onClick={() => {
                          setSelectedBosComp(comp);
                          setShowBosPopup(true);
                        }}
                        className="text-xs text-text-primary flex items-start gap-1 cursor-pointer hover:bg-primary/5 dark:hover:bg-primary/10 hover:text-primary dark:hover:text-info dark:hover:text-info p-1.5 rounded-lg border border-transparent hover:border-primary/10 transition-all duration-200 group"
                      >
                        <FaCheck className="text-success text-xs mt-0.5 flex-shrink-0 group-hover:text-primary dark:hover:text-info dark:group-hover:text-info transition-colors" />
                        <span className="truncate font-medium underline decoration-dashed decoration-1 group-hover:decoration-solid">{comp.name}</span>
                        <span className="text-[10px] text-text-secondary ml-auto bg-surface-hover px-1.5 py-0.5 rounded-md font-semibold group-hover:bg-primary/10 dark:group-hover:bg-primary/20 group-hover:text-primary dark:group-hover:text-info dark:hover:text-info dark:group-hover:text-info transition-colors">
                          x{comp.quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {section.data?.datasheet ? (
                <div className="mt-3 pt-2.5 border-t border-border flex items-center justify-between">
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <FaFilePdf className="text-red-500" /> {t("skc_datasheet_attached")}
                  </span>
                  <a
                    href={section.data.datasheet}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold rounded-lg border border-red-500/20 transition-all cursor-pointer"
                  >
                    <FaFilePdf size={11} /> {t("skc_download_pdf")}
                  </a>
                </div>
              ) : (
                <div className="mt-3 pt-2.5 border-t border-border flex items-center justify-between">
                  <span className="text-[10px] text-text-muted flex items-center gap-1 font-medium">
                    <FaFilePdf className="text-text-muted" /> {t("skc_datasheet_lbl")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDatasheetModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-surface-hover hover:bg-surface-hover/80 text-text-primary text-xs font-bold rounded-lg border border-border transition-all cursor-pointer"
                  >
                    <FaFilePdf size={11} className="text-red-500" /> {t("skc_view_datasheet_btn")}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Combined Kit Technical Datasheet & Specification Table */}
      <CombinedKitDatasheetSection kit={kit} />

      {/* BOS Kit Components Details Dialog */}
      <Dialog
        isOpen={showBosPopup}
        onClose={() => {
          setShowBosPopup(false);
          setSelectedBosComp(null);
        }}
        title={selectedBosComp ? t("skc_comp_details_title") : t("skc_bos_included_title")}
        size="md"
      >
        {selectedBosComp ? (
          <div className="space-y-4">
            {/* Back Button */}
            <button
              onClick={() => setSelectedBosComp(null)}
              className="flex items-center gap-1 text-xs text-primary dark:text-info font-semibold hover:underline mb-2"
            >
              {t("skc_back_to_list")}
            </button>

            {/* Product Type Card */}
            <div className="bg-surface rounded-2xl overflow-hidden border border-border shadow-sm p-4 space-y-4">
              <div className="flex gap-4 items-start pb-4 border-b border-border">
                <div className="w-24 h-24 rounded-xl bg-surface-hover flex items-center justify-center border border-border flex-shrink-0 p-2">
                  <ImageWithPlaceholder
                    src={selectedBosComp.image || ""}
                    alt={selectedBosComp.name}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-primary dark:text-info bg-primary/10 px-2 py-0.5 rounded-full inline-block">
                    {t("skc_bos_comp_badge")}
                  </span>
                  <h3 className="font-bold text-text-primary text-base mt-1 line-clamp-2">
                    {selectedBosComp.name}
                  </h3>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {selectedBosComp.skuCode && (
                      <span className="text-[10px] bg-surface-hover text-text-secondary px-2 py-0.5 rounded-md font-mono">
                        SKU: {selectedBosComp.skuCode}
                      </span>
                    )}
                    <span className="text-[10px] bg-success/10 text-success font-semibold px-2 py-0.5 rounded-md font-medium">
                      {t("skc_qty_val", { qty: selectedBosComp.quantity })}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-text-secondary uppercase tracking-wider mb-2">
                  {t("skc_tech_attrs")}
                </h4>
                {selectedBosComp.attributes && selectedBosComp.attributes.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selectedBosComp.attributes.map((attr, attrIdx) => {
                      const attrName = attr.name || attr.attribute_name || t("skc_attr_fallback");
                      const attrVal = attr.value ?? attr.option_value ?? attr.value_text ?? attr.value_number ?? "";
                      if (!attrVal) return null;
                      return (
                        <div key={attrIdx} className="bg-surface-hover rounded-xl p-2.5 border border-border flex flex-col justify-center">
                          <span className="text-[10px] text-text-secondary font-semibold uppercase tracking-wider">{attrName}</span>
                          <span className="text-xs text-text-primary font-bold mt-0.5 break-words">{String(attrVal)}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-text-secondary bg-surface-hover rounded-xl p-4 text-center border border-dashed border-border">
                    {t("skc_no_tech_attrs")}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
            {kit.BOSKit?.components?.map((comp, idx) => (
              <div
                key={idx}
                onClick={() => setSelectedBosComp(comp)}
                className="bg-surface-hover hover:bg-primary/5 dark:hover:bg-primary/10 hover:border-primary/25 dark:hover:border-info/25 cursor-pointer rounded-xl p-3 border border-border transition-all duration-200 flex justify-between items-start group"
              >
                <div>
                  <h4 className="font-semibold text-text-primary text-sm group-hover:text-primary dark:hover:text-info dark:group-hover:text-info transition-colors underline decoration-dashed decoration-1 group-hover:decoration-solid">
                    {comp.name}
                  </h4>
                  {comp.skuCode && (
                    <span className="text-[10px] bg-surface text-text-secondary px-1.5 py-0.5 rounded-md font-mono mt-1 inline-block">
                      {comp.skuCode}
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-xs text-text-secondary block">{t("skc_qty_short")}</span>
                  <span className="font-bold text-primary dark:text-info text-sm">x{comp.quantity}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      {hasTrialKit && (
        <TrialKitOrderModal
          isOpen={trialModalOpen}
          onClose={() => {
            setTrialModalOpen(false);
            setLinkedPoQuoteRequestId(null);
          }}
          kit={kit}
          currentVariant={currentVariant}
          selectedVariantIndex={selectedVariant}
          trialSourceOrderType={trialSourceOrderType}
          initialSelectedQty={selectedOrderQty || currentCategoryQuantities[0] || null}
          trialKitForPo={trialKitForPo}
          trialKitForLoose={trialKitForLoose}
          linkedPoQuoteRequestId={linkedPoQuoteRequestId}
        />
      )}

      {showDatasheetModal && (
        <DatasheetModal
          isOpen={showDatasheetModal}
          onClose={() => setShowDatasheetModal(false)}
          kit={kit}
        />
      )}
      <PoQuoteRequestModal
        isOpen={poQuoteModalOpen}
        onClose={() => setPoQuoteModalOpen(false)}
        kit={kit}
        initialQuantity={selectedOrderQty || currentCategoryQuantities[0] || 100}
        trialKitInfo={{
          enabledForPo: hasTrialKit && trialKitForPo,
          canOrder: canShowTrialForPo,
          outOfStock: canShowOutOfStockTrial,
          alreadyOrdered: canShowOrderedBadge,
          trialKitQty,
          purchasedCount: purchasedTrialCount,
          trialLimit,
        }}
        onOrderTrialKit={({ linkedPoQuoteRequestId: reqId } = {}) => {
          setLinkedPoQuoteRequestId(reqId || null);
          setTrialSourceOrderType("po_order");
          setPoQuoteModalOpen(false);
          setTrialModalOpen(true);
        }}
      />
      {showPoCartPrompt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPoCartPrompt(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {t("skc_po_prompt_title", { qty: selectedOrderQty || currentCategoryQuantities[0] || 100 })}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {t("skc_po_prompt_sub")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPoCartPrompt(false)}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer px-1"
                aria-label={t("skc_close_popup")}
              >
                ×
              </button>
            </div>

            <div className="space-y-3">
              {/* Option 1: 3-Month Bulk PO Quote (Trial Kit nested inside!) */}
              <button
                type="button"
                onClick={() => {
                  setShowPoCartPrompt(false);
                  setPoQuoteModalOpen(true);
                }}
                className="w-full text-left p-4 rounded-xl bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/30 border-2 border-amber-400 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-amber-900 dark:text-amber-200">
                    {t("skc_req_bulk_po_quote")}
                  </span>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500 text-white">
                    {t("skc_recommended")}
                  </span>
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-1 font-medium">
                  {t("skc_po_quote_desc")}
                  {hasTrialKit && trialKitForPo ? t("skc_po_trial_inside", { unit: trialUnitLabel }) : ""}
                </p>
              </button>

              {/* Option 2: Direct One-Time Cart Order */}
              <button
                type="button"
                onClick={() => {
                  setShowPoCartPrompt(false);
                  proceedAddToCart();
                }}
                className="w-full text-left p-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border-2 border-slate-900 transition cursor-pointer"
              >
                <div className="text-sm font-black">
                  {t("skc_direct_cart_order", { qty: selectedOrderQty || currentCategoryQuantities[0] || 100 })}
                </div>
                <p className="text-xs text-slate-300 mt-1 font-medium">
                  {t("skc_direct_cart_desc")}
                </p>
              </button>
            </div>

            {canShowOrderedBadge && (
              <button
                type="button"
                onClick={() => {
                  setShowPoCartPrompt(false);
                  navigate("/track-status?tab=direct");
                }}
                className="w-full p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <FaCheckCircle />
                  <span>{t("skc_trial_already_ordered", { count: purchasedTrialCount, limit: trialLimit })}</span>
                </span>
                <span className="underline">{t("skc_track_status")}</span>
              </button>
            )}
          </div>
        </div>
      )}
      {showLooseCartPrompt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowLooseCartPrompt(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {t("skc_loose_prompt_title", { qty: selectedOrderQty || currentCategoryQuantities[0] || 1 })}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {t("skc_loose_prompt_desc_pre", { unit: trialUnitLabel })}<strong>{t("skc_for_loose_order")}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLooseCartPrompt(false)}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer px-1"
                aria-label={t("skc_close_popup")}
              >
                ×
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setLinkedPoQuoteRequestId(null);
                  setTrialSourceOrderType("loose_order");
                  setShowLooseCartPrompt(false);
                  setTrialModalOpen(true);
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-xs transition"
              >
                <FaTruck />
                <span>{t("skc_order_trial_loose", { unit: trialUnitLabel })}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLooseCartPrompt(false);
                  proceedAddToCart();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer shadow-xs transition"
              >
                {t("skc_continue_add_cart", { qty: selectedOrderQty || currentCategoryQuantities[0] || 1 })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

SelectedKitCard.displayName = "SelectedKitCard";

export default SelectedKitCard;