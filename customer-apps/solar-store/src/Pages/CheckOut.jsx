import React, { useState, useEffect, useMemo, useRef } from "react";
import { trackEvent } from "../utils/ga4";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "@/utils/axiosInstance";
import {
  FiClock, FiTag, FiCheckCircle, FiAlertTriangle, FiShoppingCart,
  FiLock, FiAward, FiMapPin, FiUsers, FiUploadCloud, FiCopy,
  FiFileText, FiDollarSign, FiCalendar, FiCreditCard, FiCheck, FiTrash2
} from "react-icons/fi";
import { clearCart, removeFromCart, removeItemsFromCart, syncCartWithBackend, getCartItemOrderType } from "@/features/slice";
import { setAlert } from "@/features/alert.slice";
import Button from "@/Components/Button";
import Loader from "@/Components/Loader";
import CustomInput from "@/Components/CustomInput";
import DistrictPincodeSelect from "@/Components/DistrictPincodeSelect";
import GstVerificationDialog from "@/Components/GstVerificationDialog";
import EpcStateWarehouseSelector from "@/Components/checkout/EpcStateWarehouseSelector";
import { hasPermission } from "@/utils/permissions";
import useSmartAutoRefresh from "../hooks/useSmartAutoRefresh";
import { useLanguage } from "../i18n/LanguageContext";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const IFSC_BANK_LOOKUP = {
  ICIC: "ICICI Bank",
  HDFC: "HDFC Bank",
  SBIN: "State Bank of India",
  UTIB: "Axis Bank",
  KKBK: "Kotak Mahindra Bank",
  PUNB: "Punjab National Bank",
  BARB: "Bank of Baroda",
  YESB: "Yes Bank",
  IDIB: "Indian Bank",
  UBIN: "Union Bank of India",
  CANR: "Canara Bank",
  CNRB: "Canara Bank",
  INDB: "IndusInd Bank",
  MAHB: "Bank of Maharashtra",
  IDFB: "IDFC First Bank",
  FDRL: "Federal Bank",
  IOBA: "Indian Overseas Bank",
  UCBA: "UCO Bank",
  BKID: "Bank of India",
  CBIN: "Central Bank of India",
  PSIB: "Punjab & Sind Bank",
  RATN: "RBL Bank",
  KVBL: "Karur Vysya Bank",
  SIBL: "South Indian Bank",
  SCBL: "Standard Chartered Bank",
  CITI: "Citibank",
  HSBC: "HSBC Bank",
  AUBL: "AU Small Finance Bank",
  ESFB: "Equitas Small Finance Bank",
  UTKS: "Utkarsh Small Finance Bank",
  UJVN: "Ujjivan Small Finance Bank",
  JAKA: "Jammu & Kashmir Bank",
  BDBL: "Bandhan Bank",
};

const resolveBankFromIfsc = (code) => {
  if (!code || typeof code !== "string") return "";
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return IFSC_BANK_LOOKUP[clean.substring(0, 4)] || "";
};

export default function CheckOut() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const milestoneGroupParam = searchParams.get("milestone_group");
  const quoteIdParam = searchParams.get("quote_id");
  const approvalIdParam = searchParams.get("approval_id");
  const [approvedCheckout, setApprovedCheckout] = useState(false);
  const [epcDeliveryStateId, setEpcDeliveryStateId] = useState("");
  const [epcStatesList, setEpcStatesList] = useState([]);
  const [epcWarehouseValidation, setEpcWarehouseValidation] = useState(null);
  const cart = useSelector((state) => state.slice.cart);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const selectedPincode = useSelector((state) => state.slice.selectedPincode);
  const { user } = useSelector((state) => state.auth_slice);

  useEffect(() => {
    axios
      .get(`${API_URL}/india/v1/geo/states`, { withCredentials: true })
      .then((r) => {
        const allStates = r.data?.states || r.data?.data || [];
        if (user && (user.parent_account_id || user.is_owner === false) && Array.isArray(user.registeredStates) && user.registeredStates.length > 0) {
          const allowedIds = new Set(user.registeredStates.map((s) => String(s._id || s.id || s)));
          const filtered = allStates.filter((s) => allowedIds.has(String(s._id || s.id)));
          setEpcStatesList(filtered.length > 0 ? filtered : user.registeredStates);
        } else {
          setEpcStatesList(allStates);
        }
      })
      .catch(() => {
        if (Array.isArray(user?.registeredStates) && user.registeredStates.length > 0) {
          setEpcStatesList(user.registeredStates);
        }
      });
  }, [user]);

  useEffect(() => {
    if (!approvalIdParam) {
      setApprovedCheckout(false);
      return;
    }
    let cancelled = false;
    axios
      .post(`${API_URL}/india/v1/shop/epc/cart-approvals/${approvalIdParam}/revalidate`, {}, { withCredentials: true })
      .then((res) => {
        if (cancelled) return;
        if (res.data?.success) {
          setApprovedCheckout(true);
          if (res.data.approval?.state_id) {
            setEpcDeliveryStateId((prev) => prev || res.data.approval.state_id);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setApprovedCheckout(false);
        const isAlreadyPaid = err.response?.data?.code === "APPROVAL_ALREADY_PAID";
        dispatch(
          setAlert({
            type: isAlreadyPaid ? "info" : "error",
            message: err.response?.data?.message || "Cart approval is invalid or expired. Please re-submit for EPC Admin approval.",
          })
        );
        navigate(isAlreadyPaid ? "/profile?tab=cart_approvals" : "/cart");
      });
    return () => {
      cancelled = true;
    };
  }, [approvalIdParam, dispatch, navigate]);

  // Official Quotation State
  const [quoteData, setQuoteData] = useState(null);
  const [_loadingQuote, setLoadingQuote] = useState(Boolean(quoteIdParam));

  // Fetch Quotation data if checking out from an official BDE proposal
  useEffect(() => {
    if (!quoteIdParam) return;
    let isMounted = true;
    const fetchQuoteForCheckout = async () => {
      setLoadingQuote(true);
      try {
        const res = await axios.get(`${API_URL}/india/v1/shop/quotes/${quoteIdParam}`, { withCredentials: true });
        if (res.data?.status === "success" && res.data.data) {
          const q = res.data.data;
          if (q.status === "converted") {
            dispatch(setAlert({ type: "warning", message: `Quotation ${q.quote_number || ""} has already been converted to an order.` }));
            navigate("/my-quotes");
            return;
          }
          if (q.status === "expired") {
            dispatch(setAlert({ type: "error", message: `Quotation ${q.quote_number || ""} has expired. Please contact your BDE for a revision.` }));
            navigate("/my-quotes");
            return;
          }
          if (isMounted) {
            setQuoteData(q);
            if (q.delivery_address_snapshot) {
              const das = q.delivery_address_snapshot;
              setDeliveryAddress({
                line: das.shipping_address_line1 || das.address_line || das.address || "",
                pincode: das.pincode || "",
                district_name: das.district_name || q.territory?.district_name || "",
                state_name: das.state_name || q.territory?.state_name || "",
                contact_name: das.contact_person || q.epc_snapshot?.contact_person || "EPC Contractor",
                contact_phone: das.mobile || q.epc_snapshot?.mobile || "",
              });
            }
          }
        } else {
          dispatch(setAlert({ type: "error", message: "Quotation details could not be retrieved." }));
          navigate("/my-quotes");
        }
      } catch (err) {
        console.error("Failed to load quotation for checkout:", err);
        dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to load quotation for checkout." }));
        navigate("/my-quotes");
      } finally {
        if (isMounted) {
          setLoadingQuote(false);
          setLoading(false);
        }
      }
    };
    fetchQuoteForCheckout();
    return () => { isMounted = false; };
  }, [quoteIdParam, navigate, dispatch]);

  // Construct items payload from quotation if in quote checkout mode
  const quoteItems = useMemo(() => {
    if (!quoteData) return null;
    const kitSnap = quoteData.combo_kit_snapshot || {};
    const pricePerKit = Math.round((quoteData.price_per_kit_paise || 0) / 100);
    const deliveryCharge = Math.round((quoteData.delivery_charges_paise || 0) / 100);
    const isTrial = Boolean(quoteData.is_trial_kit || quoteData.quote_type === "trial_kit");

    return [{
      id: quoteData.combo_kit_id,
      cartItemId: `quote_${quoteData._id}`,
      kit_id: quoteData.combo_kit_id,
      combo_kit_id: quoteData.combo_kit_id,
      title: kitSnap.name || `${quoteData.kit_capacity_kw || 0} kW Solar Combo Kit`,
      kitName: kitSnap.name || `${quoteData.kit_capacity_kw || 0} kW Solar Combo Kit`,
      name: kitSnap.name || `${quoteData.kit_capacity_kw || 0} kW Solar Combo Kit`,
      description: kitSnap.description || "Pre-engineered, tested and authorized complete solar kit with guaranteed electrical compatibility.",
      qty: quoteData.quantity || 1,
      ourPrice: pricePerKit,
      selling_price_inr: pricePerKit,
      marketPrice: Math.round(pricePerKit * 1.15),
      gstRate: Number(quoteData.gst_rate != null ? quoteData.gst_rate : 5),
      delivery_cost: deliveryCharge,
      capacityKW: quoteData.kit_capacity_kw || kitSnap.capacity_kw || 0,
      kw: quoteData.kit_capacity_kw || kitSnap.capacity_kw || 0,
      capacity: `${quoteData.kit_capacity_kw || 0} kW`,
      image: kitSnap.kit_image_url || kitSnap.image || null,
      is_trial_kit: isTrial,
      trial_kit_quantity: isTrial ? (quoteData.trial_kit_quantity || quoteData.quantity) : null,
      quote_id: quoteData._id,
      quote_number: quoteData.quote_number,
      districtId: quoteData.territory?.district_id || null,
      districtName: quoteData.territory?.district_name || null,
    }];
  }, [quoteData]);

  // Filter items if checking out a specific milestone group / card (or quotation)
  const checkoutItems = useMemo(() => {
    if (quoteItems) return quoteItems;
    if (!cart || cart.length === 0) return [];
    if (!milestoneGroupParam) return cart;
    const filtered = cart.filter((item) => (item.milestone_group_key || `adv_${item.payment_milestones?.advance_percentage || 30}_rem_${item.payment_milestones?.remaining_percentage || 70}`) === milestoneGroupParam);
    return filtered.length > 0 ? filtered : cart;
  }, [quoteItems, cart, milestoneGroupParam]);

  const checkoutOrderTypes = useMemo(
    () => Array.from(new Set((checkoutItems || []).map(getCartItemOrderType))),
    [checkoutItems]
  );
  const hasMixedCheckoutTypes = checkoutOrderTypes.length > 1;
  const isRestrictedTrial = Boolean(
    checkoutItems &&
    checkoutItems.length > 0 &&
    checkoutItems.some((it) => Boolean(it.is_trial_kit || it.isTrialKit || it.order_type === "trial_order"))
  );
  const isLooseCheckout = Boolean(
    !isRestrictedTrial &&
    checkoutItems &&
    checkoutItems.length > 0 &&
    !checkoutItems.some((it) => it && (it.order_type === "po_order" || it.order_type === "po" || it.order_type === "bulk_po")) &&
    (
      checkoutItems.some((it) => it && (it.order_type === "loose_order" || it.order_type === "loose" || it.is_loose_order || it.productTier === "loose")) ||
      (!quoteData && checkoutOrderTypes.length === 1 && checkoutOrderTypes[0] === "loose_order")
    )
  );
  const [looseEligibility, setLooseEligibility] = useState(null);
  const [_looseEligLoading, setLooseEligLoading] = useState(false);
  const [looseStateDistricts, setLooseStateDistricts] = useState([]);
  const [looseDistrictsLoading, setLooseDistrictsLoading] = useState(false);

  // Settings & Status
  const [loading, setLoading] = useState(true);
  const [_reserving, setReserving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // GST State Verification
  const selectedState = useSelector((state) => state.slice.selectedState);
  const [showGstDialog, setShowGstDialog] = useState(false);
  const [gstStateId, setGstStateId] = useState("");
  const [gstPendingAdmin, setGstPendingAdmin] = useState(false);
  const [gstPendingMsg, setGstPendingMsg] = useState("");
  const [verifiedGstInfo, setVerifiedGstInfo] = useState(null);

  // Company Bank Details
  const [bankDetails, setBankDetails] = useState({
    account_name: "SUNNOVATIVE SOLAR ENERGY SOLUTION PRIVATE LIMITED",
    bank_name: "ICICI Bank",
    account_number: "624805017426",
    ifsc_code: "ICICI0006248",
    branch_name: "Corporate Financial Center, Mumbai",
    account_type: "Current Account",
    upi_id: "solarkits.pay@icici",
  });
  const [copiedField, setCopiedField] = useState("");
  const [iciciVanDetails, setIciciVanDetails] = useState(null);

  // ── Region Payment Configuration ──────────────────────────────────────────
  const [regionConfig, setRegionConfig] = useState(null);
  const [effectivePaymentMode, setEffectivePaymentMode] = useState("offline"); // 'offline' | 'online' | 'both'
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("offline"); // 'offline' | 'online'
  const [_loadingConfig, setLoadingConfig] = useState(false);

  // Offline Payment Form State
  const [utrNumber, setUtrNumber] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [senderBankName, setSenderBankName] = useState("");
  const [accountHolderName, _setAccountHolderName] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState(null);

  // ── Payment Milestone Configuration ───────────────────────────────────────
  const [milestoneConfig, setMilestoneConfig] = useState(null);

  // Detect whether current checkout contains a trial kit order
  const isTrialOrder = useMemo(() => {
    return Boolean(checkoutItems?.some((item) => item?.is_trial_kit));
  }, [checkoutItems]);

  // Timer State
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [timeLeft, setTimeLeft] = useState(0);
  const [expiryTime, setExpiryTime] = useState(null);

  // Checkout Settings (dynamic from API with fallback)
  const [checkoutSettings, setCheckoutSettings] = useState({
    enable_checkout_timer: true,
    checkout_timer_duration: 20,
    gst_rate: 12,
  });

  // Offers and Coupons
  const [activeOffers, setActiveOffers] = useState([]);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [couponsError, setCouponsError] = useState("");
  const offersReqIdRef = useRef(0);
  const [couponCodeInput, setCouponCodeInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState("");
  const [showCouponInput, setShowCouponInput] = useState(true); // visible by default so EPC can easily apply coupons

  // Fetch dynamic Checkout Settings (GST rate, timer, etc.)
  const fetchCheckoutSettings = async () => {
    try {
      const res = await axios.get(`${API_URL}/india/v1/shop/checkout-settings`);
      if (res.data?.success && res.data.data) {
        setCheckoutSettings(res.data.data);
      }
    } catch (err) {
      console.error("Failed to load checkout settings:", err);
    }
  };

  useEffect(() => {
    fetchCheckoutSettings();
  }, []);

  // Never allow a coupon to stay applied or linger in the URL on Trial Kit orders
  useEffect(() => {
    if (!isTrialOrder) return;
    if (appliedCoupon) {
      setAppliedCoupon(null);
      setScratchCongrats(null);
      setCouponCodeInput("");
    }
    if (searchParams.has("coupon")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("coupon");
      setSearchParams(nextParams, { replace: true });
    }
  }, [isTrialOrder, appliedCoupon, searchParams, setSearchParams]);

  // Fetch dynamic Active Offers
  const refreshActiveOffers = async () => {
    const reqId = ++offersReqIdRef.current;
    setCouponsLoading(true);
    setCouponsError("");
    try {
      const distId = selectedDistrict?._id || selectedDistrict?.id || "";
      const epcId = user?._id || user?.id || user?.account_id || "";
      const res = await axios.get(
        `${API_URL}/india/v1/shop/active-offers?district_id=${encodeURIComponent(distId)}${epcId ? `&epc_id=${encodeURIComponent(epcId)}` : ""}`,
        { withCredentials: true, timeout: 15000 }
      );
      if (reqId !== offersReqIdRef.current) return;
      if (res.data?.success) {
        const offers = Array.isArray(res.data.data) ? res.data.data : [];
        setActiveOffers(offers);
        const urlCoupon = new URLSearchParams(window.location.search).get("coupon");
        if (urlCoupon && !appliedCoupon && !isTrialOrder) {
          const matched = offers.find(
            (o) => o.offer_type === "coupon" && o.coupon_code?.toUpperCase() === urlCoupon.trim().toUpperCase()
          );
          if (matched && !(matched.single_use_per_epc && matched.already_used_by_me)) {
            setAppliedCoupon(matched);
          } else if (urlCoupon) {
            setShowCouponInput(true);
            setCouponCodeInput(urlCoupon.trim().toUpperCase());
          }
        }
      } else {
        setCouponsError(res.data?.message || "Failed to load coupons.");
      }
    } catch (error) {
      if (reqId !== offersReqIdRef.current) return;
      console.error("Error loading offers in checkout:", error);
      const isTimeout = error.code === "ECONNABORTED" || /timeout/i.test(error.message || "");
      setCouponsError(
        isTimeout
          ? "Coupons request timed out. Please retry."
          : error.response?.data?.message || "Failed to load coupons."
      );
    } finally {
      if (reqId === offersReqIdRef.current) {
        setCouponsLoading(false);
      }
    }
  };

  useEffect(() => {
    refreshActiveOffers();
  }, [selectedDistrict, user?._id, user?.id, user?.account_id]);

  useSmartAutoRefresh(
    ["coupons", "kits", "variants", "cluster_pricing", "feature_flags", "warehouses", "orders", "epcs", "kyc", "accounts"],
    () => {
      refreshActiveOffers();
      fetchCheckoutSettings();
      loadEpcProfileWarehouses();
    },
    10000
  );

  // Submission State
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [orderConfirmed, setOrderConfirmed] = useState(false);
  const [confirmedOrderData, setConfirmedOrderData] = useState(null);

  // GA4 checkout refs (ensure begin_checkout & purchase fire once cleanly, even on SSE instant credit)
  const beginCheckoutSentRef = useRef(false);
  const purchaseSentRef = useRef(false);
  const latestCheckoutRef = useRef({ items: [], finalTotal: 0 });

  // Multi-district delivery addresses
  const _groupedCart = useMemo(() => {
    const groups = {};
    cart.forEach((item) => {
      const distId = item.districtId || "default";
      const distName = item.districtName || "Standard";
      if (!groups[distId]) {
        groups[distId] = {
          districtId: distId,
          districtName: distName,
          items: [],
        };
      }
      groups[distId].items.push(item);
    });
    return Object.values(groups);
  }, [cart]);

  // Delivery Address State
  const [deliveryAddress, setDeliveryAddress] = useState({
    line: "",
    pincode: "",
    district_name: "",
    state_name: "",
    contact_name: "",
    contact_phone: "",
  });
  const [districtPincodeMeta, setDistrictPincodeMeta] = useState({
    pincodes: [],
    district: null,
    hasConfiguredPincodes: false,
    loading: false,
  });

  // Restore Checkout Draft Continuity (deliveryAddress, utrNumber)
  const draftKey = `checkout_draft_${user?._id || user?.id || "guest"}`;
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.deliveryAddress && !quoteData?.delivery_address_snapshot) {
        setDeliveryAddress((prev) => ({
          ...prev,
          ...saved.deliveryAddress,
        }));
      }
      if (saved.utrNumber) setUtrNumber(saved.utrNumber);
    } catch (_) { }
  }, [draftKey]);

  useEffect(() => {
    if (orderConfirmed) {
      try { sessionStorage.removeItem(draftKey); } catch (_) { }
      return;
    }
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ deliveryAddress, utrNumber }));
    } catch (_) { }
  }, [draftKey, deliveryAddress, utrNumber, orderConfirmed]);

  // ── Module 1.1: Fulfillment Modes & Live Warehouse Capacity Check ──────────
  const [fulfillmentMode, setFulfillmentMode] = useState("direct_site"); // 'direct_site' | 'epc_warehouse'
  const [capacityChecking, setCapacityChecking] = useState(false);
  const [capacityResult, setCapacityResult] = useState(null);
  const [servingWarehouses, setServingWarehouses] = useState([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [epcProfileWarehouses, setEpcProfileWarehouses] = useState([]);
  const [epcWarehousesLoading, setEpcWarehousesLoading] = useState(false);
  const [selectedEpcWarehouseId, setSelectedEpcWarehouseId] = useState("");
  const [scratchCongrats, setScratchCongrats] = useState(null);

  const loadEpcProfileWarehouses = () => {
    setEpcWarehousesLoading(true);
    axios
      .get(`${API_URL}/india/v1/shop/epc/warehouses`, { withCredentials: true })
      .then((res) => {
        const list = Array.isArray(res.data?.warehouses) ? res.data.warehouses : [];
        setEpcProfileWarehouses(list);
      })
      .catch(() => setEpcProfileWarehouses([]))
      .finally(() => setEpcWarehousesLoading(false));
  };

  useEffect(() => {
    loadEpcProfileWarehouses();
  }, [user?._id, user?.id, user?.account_id]);

  useEffect(() => {
    if (isLooseCheckout) return;
    const distId = selectedDistrict?._id || selectedDistrict?.id || "";
    const stateId = selectedDistrict?.state_id || selectedDistrict?.state || "";
    axios
      .get(`${API_URL}/india/v1/shop/epc/assigned-warehouses?district_id=${distId}&state_id=${stateId}`, { withCredentials: true })
      .then((res) => {
        const selected = Array.isArray(res.data?.selected) ? res.data.selected : [];
        const available = Array.isArray(res.data?.available) ? res.data.available : [];
        const list = selected.length > 0 ? selected : (res.data?.data || available);
        if (Array.isArray(list)) {
          setServingWarehouses(list);
          if (list.length > 0 && !selectedWarehouseId) {
            setSelectedWarehouseId(String(list[0].warehouse_id || list[0]._id || list[0].id || list[0].warehouse_code || ""));
          }
        }
      })
      .catch(() => { });
  }, [selectedDistrict, isLooseCheckout]);

  // Compute Order Load Metrics — must use item.qty (Redux cart field), NOT item.quantity (undefined for EPC catalogue items)
  const orderLoadMetrics = useMemo(() => {
    return checkoutItems.reduce((acc, item) => {
      const qty = Number(item.qty || 1);  // ← item.qty is the Redux cart quantity field
      let kw = Number(item.kw || item.capacity_kw || (item.capacity ? parseFloat(item.capacity) : 0) || (item.capacityKW || 0)) || 0;
      if (kw === 0) {
        const m = (item.kitName || item.name || item.title || '').match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
        if (m) kw = parseFloat(m[1]) || 0;
      }
      const weight = Number(item.weight_kg || item.weight) || (kw > 0 ? Math.round(kw * 75) : 150);
      acc.total_kits += qty;
      acc.total_kw += qty * kw;
      acc.total_weight_kg += qty * weight;
      return acc;
    }, { total_kits: 0, total_kw: 0, total_weight_kg: 0 });
  }, [checkoutItems]);

  // Live Warehouse Capacity Check
  useEffect(() => {
    if (checkoutItems.length === 0) return;
    if (fulfillmentMode === "direct_site") {
      setCapacityResult({ allowed: true, message: "Direct site delivery: no warehouse capacity limits apply." });
      return;
    }

    const verifyCapacity = async () => {
      setCapacityChecking(true);
      try {
        const cartItemsParam = checkoutItems.map(item => {
          let kw = Number(item.kw || item.capacity_kw || (item.capacity ? parseFloat(item.capacity) : 0) || (item.capacityKW || 0)) || 0;
          if (kw === 0) {
            const m = (item.kitName || item.name || item.title || '').match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
            if (m) kw = parseFloat(m[1]) || 0;
          }
          return {
            quantity: item.qty || 1,  // ← use item.qty (Redux cart field), not item.quantity
            kw_per_kit: kw,
            weight_kg_per_kit: Number(item.weight_kg || item.weight) || (kw > 0 ? Math.round(kw * 75) : 250),
          };
        });

        const res = await axios.get(
          `${API_URL}/india/v1/shop/checkout/warehouse-capacity-check`,
          {
            params: {
              fulfillment_mode: fulfillmentMode,
              cart_items: JSON.stringify(cartItemsParam),
              district_id: selectedDistrict?.id || selectedDistrict?._id,
              franchisee_id: user?.primary_reseller_id || user?.reseller_id || undefined,
            },
            withCredentials: true,
          }
        );

        if (res.data?.success && res.data?.data) {
          setCapacityResult(res.data.data);
        } else {
          setCapacityResult({ allowed: true });
        }
      } catch (err) {
        console.warn("Capacity check warning:", err);
        setCapacityResult({ allowed: true, note: "Offline capacity check fallback" });
      } finally {
        setCapacityChecking(false);
      }
    };

    verifyCapacity();
  }, [cart, fulfillmentMode, selectedDistrict]);

  useEffect(() => {
    if (quoteData && quoteData.delivery_address_snapshot) return; // Keep official quotation delivery address
    if (user || selectedState || selectedDistrict || cart.length > 0) {
      const pinFromCart = cart.find((k) => k.delivery_pincode)?.delivery_pincode;
      const defaultPin = selectedPincode || pinFromCart || user?.pincode || user?.primaryLocation?.pincode || "";
      const cartLooseStateObj = isLooseCheckout
        ? (checkoutItems || cart || []).find((k) => k?.state_name || k?.stateName || k?.delivery_state)
        : null;
      const cartLooseStateStr = (cartLooseStateObj?.state_name || cartLooseStateObj?.stateName || cartLooseStateObj?.delivery_state || "").trim();
      setDeliveryAddress((prev) => ({
        line: prev.line || user?.address || "",
        pincode: prev.pincode || defaultPin,
        district_name: selectedDistrict?.name || prev.district_name || user?.district_name || "",
        state_name: cartLooseStateStr || selectedState?.name || prev.state_name || user?.state_name || "",
        contact_name: prev.contact_name || user?.name || "EPC Contractor",
        contact_phone: prev.contact_phone || user?.whatsapp || user?.mobile || "",
      }));
    }
  }, [user, selectedState, selectedDistrict, selectedPincode, cart, checkoutItems, isLooseCheckout, quoteData]);

  // Helper: validate UTR / Transaction Reference Number (12-22 alphanumeric, >=1 digit, not repeated chars)
  const utrValidationError = useMemo(() => {
    const clean = (utrNumber || "").trim().toUpperCase();
    if (!clean) return null;
    if (!/^[A-Z0-9]{12,22}$/.test(clean)) {
      return "UTR / Ref No. must be 12 to 22 alphanumeric characters (no spaces or special characters).";
    }
    if (!/\d/.test(clean)) {
      return "UTR / Ref No. must contain digits (e.g., HDFC0001928374 or 239847192834).";
    }
    if (/^(.)\1+$/.test(clean)) {
      return "Please enter a valid bank UTR / Transaction Reference Number.";
    }
    return null;
  }, [utrNumber]);

  // Active checkout districtId for fetching Admin-configured pincodes
  const checkoutDistrictId = useMemo(() => {
    const knownName = (
      quoteData?.territory?.district_name ||
      selectedDistrict?.name ||
      checkoutItems.find((k) => k.districtName)?.districtName ||
      ""
    ).trim().toLowerCase();
    const currentName = (deliveryAddress.district_name || "").trim().toLowerCase();
    // If user typed a different district name, resolve by district_name + state_name instead
    if (knownName && currentName && knownName !== currentName) {
      return null;
    }
    return (
      quoteData?.territory?.district_id ||
      selectedDistrict?.id ||
      selectedDistrict?._id ||
      checkoutItems.find((k) => k.districtId && k.districtId !== "default")?.districtId ||
      null
    );
  }, [quoteData, selectedDistrict, checkoutItems, deliveryAddress.district_name]);

  const checkoutStateId = useMemo(() => {
    const knownState = (quoteData?.territory?.state_name || selectedState?.name || "").trim().toLowerCase();
    const currentState = (deliveryAddress.state_name || "").trim().toLowerCase();
    if (knownState && currentState && knownState !== currentState) {
      return null;
    }
    return quoteData?.territory?.state_id || selectedState?.id || selectedState?._id || null;
  }, [quoteData, selectedState, deliveryAddress.state_name]);

  const looseCartState = useMemo(() => {
    if (!isLooseCheckout) return { state_id: null, state_name: "", gstin: null };
    const itemWithState = (checkoutItems || []).find(
      (it) => it && (it.state_id || it.stateId || it.state_name || it.stateName || it.delivery_state)
    );
    let stId = itemWithState?.state_id || itemWithState?.stateId || null;
    let stName = (itemWithState?.state_name || itemWithState?.stateName || itemWithState?.delivery_state || "").trim();

    if (!stName && !stId && selectedState) {
      stId = selectedState.id || selectedState._id || null;
      stName = (selectedState.name || "").trim();
    }
    if (!stName && !stId && selectedDistrict) {
      stId = selectedDistrict.state_id || selectedDistrict.parent_id || null;
      stName = (selectedDistrict.state_name || "").trim();
    }
    if (!stName && !stId && looseEligibility?.active_gst_state) {
      stId = looseEligibility.active_gst_state.state_id || null;
      stName = (looseEligibility.active_gst_state.state_name || "").trim();
    }

    const matchedInEpcStates = (epcStatesList || []).find(
      (s) =>
        (stId && String(s._id || s.id) === String(stId)) ||
        (stName && String(s.name || "").trim().toLowerCase() === stName.toLowerCase())
    );
    const matchedInGst = (looseEligibility?.registered_gst_states || []).find(
      (s) =>
        (stId && String(s.state_id) === String(stId)) ||
        (stName && String(s.state_name || "").trim().toLowerCase() === stName.toLowerCase())
    );
    return {
      state_id: stId || matchedInEpcStates?._id || matchedInEpcStates?.id || matchedInGst?.state_id || null,
      state_name: matchedInEpcStates?.name || matchedInGst?.state_name || stName || "",
      gstin: matchedInGst?.gstin || null,
    };
  }, [isLooseCheckout, checkoutItems, selectedState, selectedDistrict, epcStatesList, looseEligibility]);

  const activeLooseStateId = isLooseCheckout
    ? (looseCartState?.state_id || checkoutStateId || epcDeliveryStateId || selectedState?.id || selectedState?._id || "")
    : (epcDeliveryStateId || checkoutStateId || selectedState?.id || selectedState?._id || "");
  const activeLooseStateName = isLooseCheckout
    ? (looseCartState?.state_name || deliveryAddress?.state_name || selectedState?.name || "").trim()
    : (deliveryAddress?.state_name || selectedState?.name || "").trim();

  // Keep Loose checkout locked strictly to the state from which the cart item was added
  useEffect(() => {
    if (!isLooseCheckout || !looseCartState?.state_name) return;
    if (looseCartState.state_id && String(epcDeliveryStateId) !== String(looseCartState.state_id)) {
      setEpcDeliveryStateId(String(looseCartState.state_id));
    }
    setDeliveryAddress((prev) => {
      if ((prev.state_name || "").trim().toLowerCase() === looseCartState.state_name.trim().toLowerCase()) {
        return prev;
      }
      return {
        ...prev,
        state_name: looseCartState.state_name,
        district_name: "",
        pincode: "",
      };
    });
  }, [isLooseCheckout, looseCartState?.state_id, looseCartState?.state_name]);

  // Load all districts belonging to the loose add-to-cart state
  useEffect(() => {
    if (!isLooseCheckout) {
      setLooseStateDistricts([]);
      return;
    }
    const stateParam = activeLooseStateId || activeLooseStateName;
    if (!stateParam) {
      setLooseStateDistricts([]);
      return;
    }
    let cancelled = false;
    setLooseDistrictsLoading(true);
    axios
      .get(`${API_URL}/india/v1/geo/districts`, {
        params: { state_id: stateParam, scope: "all" },
        withCredentials: true,
      })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data?.districts)
          ? res.data.districts
          : Array.isArray(res.data?.data)
            ? res.data.data
            : [];
        setLooseStateDistricts(list);
      })
      .catch(() => {
        if (!cancelled) setLooseStateDistricts([]);
      })
      .finally(() => {
        if (!cancelled) setLooseDistrictsLoading(false);
      });
    return () => { cancelled = true; };
  }, [isLooseCheckout, activeLooseStateId, activeLooseStateName]);

  const selectedLooseDistrictObj = useMemo(() => {
    if (!isLooseCheckout || looseStateDistricts.length === 0) return null;
    const curDist = (deliveryAddress.district_name || "").trim().toLowerCase();
    if (!curDist) return null;
    return looseStateDistricts.find((d) => (d.name || "").trim().toLowerCase() === curDist) || null;
  }, [isLooseCheckout, looseStateDistricts, deliveryAddress.district_name]);

  // Ensure initial/draft district belongs to the loose add-to-cart state
  useEffect(() => {
    if (!isLooseCheckout || looseDistrictsLoading || looseStateDistricts.length === 0) return;
    const curDist = (deliveryAddress.district_name || "").trim().toLowerCase();
    const matchesCur = curDist && looseStateDistricts.some((d) => (d.name || "").trim().toLowerCase() === curDist);
    if (matchesCur) return;
    const navDist = (selectedDistrict?.name || "").trim().toLowerCase();
    const matchedNav = navDist && looseStateDistricts.find((d) => (d.name || "").trim().toLowerCase() === navDist);
    if (matchedNav) {
      setDeliveryAddress((prev) => ({
        ...prev,
        district_name: matchedNav.name,
      }));
    } else if (curDist) {
      setDeliveryAddress((prev) => ({ ...prev, district_name: "", pincode: "" }));
    }
  }, [isLooseCheckout, looseDistrictsLoading, looseStateDistricts, selectedDistrict?.name]);

  const stateMatchedEpcWarehouses = useMemo(() => {
    const nonInactive = (epcProfileWarehouses || []).filter((w) => w && w.status !== "inactive");
    if (!activeLooseStateId && !activeLooseStateName) return nonInactive;
    const stLower = activeLooseStateName.toLowerCase();
    return nonInactive.filter((w) => {
      const wStId = w.state_id ? String(w.state_id) : "";
      const wStName = (w.state_name || "").trim().toLowerCase();
      if (activeLooseStateId && wStId && wStId === String(activeLooseStateId)) return true;
      if (stLower && wStName && wStName === stLower) return true;
      return false;
    });
  }, [epcProfileWarehouses, activeLooseStateId, activeLooseStateName]);

  useEffect(() => {
    if (stateMatchedEpcWarehouses.length === 0) {
      setSelectedEpcWarehouseId("");
      return;
    }
    setSelectedEpcWarehouseId((prev) => {
      if (prev && stateMatchedEpcWarehouses.some((w) => String(w._id || w.id) === String(prev))) {
        return prev;
      }
      const def = stateMatchedEpcWarehouses.find((w) => w.is_default) || stateMatchedEpcWarehouses[0];
      return String(def._id || def.id || "");
    });
  }, [stateMatchedEpcWarehouses]);

  useEffect(() => {
    if (!isLooseCheckout) {
      setLooseEligibility(null);
      return;
    }
    const stId = activeLooseStateId || "";
    const stName = activeLooseStateName || "";
    setLooseEligLoading(true);
    axios
      .get(`${API_URL}/india/v1/shop/delivery-eligibility/loose`, {
        params: {
          ...(stId ? { state_id: stId } : {}),
          ...(stName ? { state_name: stName } : {}),
        },
        withCredentials: true,
      })
      .then((res) => {
        const d = res.data?.data || null;
        setLooseEligibility(d);
        if (d?.active_gst_state?.state_name && !deliveryAddress.state_name && !looseCartState?.state_name) {
          setDeliveryAddress((prev) => ({
            ...prev,
            state_name: d.active_gst_state.state_name,
          }));
        }
      })
      .catch(() => setLooseEligibility(null))
      .finally(() => setLooseEligLoading(false));
  }, [isLooseCheckout, activeLooseStateId, activeLooseStateName]);

  const handleDistrictPincodesLoaded = useMemo(
    () => (meta) => {
      setDistrictPincodeMeta(meta);
      if (!meta.loading && meta.hasConfiguredPincodes && meta.pincodes.length > 0) {
        setDeliveryAddress((prev) => {
          const currentPin = (prev.pincode || "").trim();
          if (!currentPin) return prev;
          const isValidForDistrict = meta.pincodes.some((p) => String(p.pincode).trim() === currentPin);
          return isValidForDistrict ? prev : { ...prev, pincode: "" };
        });
      }
    },
    []
  );

  // Helper: validate 6-digit PIN code against Admin district pincodes (or fallback to state prefix ranges)
  const pincodeValidationError = useMemo(() => {
    const pin = (deliveryAddress.pincode || "").trim();
    if (!pin) return null;
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      return "Enter a valid 6-digit Indian PIN code.";
    }
    if (districtPincodeMeta.hasConfiguredPincodes) {
      const isAllowed = districtPincodeMeta.pincodes.some((p) => String(p.pincode).trim() === pin);
      if (!isAllowed) {
        const distLabel = districtPincodeMeta.district?.name || deliveryAddress.district_name || selectedDistrict?.name || "selected district";
        return `PIN code ${pin} does not belong to ${distLabel}. Please select from the district's PIN codes.`;
      }
      return null;
    }
    const stateLower = (deliveryAddress.state_name || selectedState?.name || "").trim().toLowerCase();
    const prefix2 = parseInt(pin.slice(0, 2), 10);
    const STATE_PIN_RANGES = {
      "delhi": [[11, 11]],
      "haryana": [[12, 13]],
      "punjab": [[14, 16]],
      "himachal pradesh": [[17, 17]],
      "jammu and kashmir": [[18, 19]],
      "ladakh": [[19, 19]],
      "uttar pradesh": [[20, 28]],
      "uttarakhand": [[24, 26]],
      "rajasthan": [[30, 34]],
      "gujarat": [[36, 39]],
      "dadra and nagar haveli and daman and diu": [[39, 39]],
      "maharashtra": [[40, 44]],
      "goa": [[40, 40]],
      "madhya pradesh": [[45, 48]],
      "chhattisgarh": [[49, 49]],
      "andhra pradesh": [[51, 53]],
      "telangana": [[50, 50]],
      "karnataka": [[56, 59]],
      "tamil nadu": [[60, 64]],
      "puducherry": [[60, 60]],
      "kerala": [[67, 69]],
      "west bengal": [[70, 74]],
      "odisha": [[75, 77]],
      "assam": [[78, 78]],
      "bihar": [[80, 85]],
      "jharkhand": [[81, 83]],
    };
    const ranges = STATE_PIN_RANGES[stateLower];
    if (ranges && !ranges.some(([min, max]) => prefix2 >= min && prefix2 <= max)) {
      return `PIN code ${pin} does not belong to ${deliveryAddress.state_name || selectedState?.name}.`;
    }
    return null;
  }, [deliveryAddress.pincode, deliveryAddress.state_name, deliveryAddress.district_name, selectedState?.name, selectedDistrict?.name, districtPincodeMeta]);

  // Fetch ICICI Virtual Account details
  useEffect(() => {
    const rawApiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000";
    const baseUrl = rawApiUrl.replace(/\/api\/?$/, "").replace(/\/+$/, "");
    const userPhone = user?.whatsapp || user?.registered_whatsapp || user?.mobile || "7777939842";

    axios.get(`${baseUrl}/api/v1/payments/icici/van-details?phone=${userPhone}`, { timeout: 15000 })
      .then((res) => {
        if (res.data?.success) setIciciVanDetails(res.data.data);
      })
      .catch((err) => console.warn("Could not load ICICI VAN details:", err));
  }, [user]);

  // Listen for real-time ICICI payment confirmation ONLY when online payment mode is active
  // (avoids holding an unnecessary persistent HTTP/1.1 SSE slot during offline bank transfer checkout)
  const isOnlinePaymentActive =
    effectivePaymentMode === "online" ||
    (effectivePaymentMode === "both" && selectedPaymentMethod === "online");

  useEffect(() => {
    if (!isOnlinePaymentActive) return;
    const rawApiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000";
    const baseUrl = rawApiUrl.replace(/\/api\/?$/, "").replace(/\/+$/, "");
    const epcId = user?._id || user?.id;
    const streamUrl = `${baseUrl}/api/v1/payments/icici/stream?role=epc&epc_id=${epcId || ""}`;
    const es = new EventSource(streamUrl);

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "ICICI_PAYMENT_CREDITED") {
          console.log("⚡ Auto-detected ICICI Payment credit during checkout!", data);
          dispatch(setAlert({
            type: "success",
            message: t("co_alert_icici_credited", {
              amt: data.amountFormatted || ('₹' + data.amount),
              utr: data.utr,
            }),
          }));
          setUtrNumber(data.utr);
          setAmountPaid(String(data.amount));
          if (!purchaseSentRef.current) {
            purchaseSentRef.current = true;
            trackEvent("purchase", {
              transaction_id: String(data.orderNumber || data.utr || ""),
              currency: "INR",
              value: Number(data.amount || latestCheckoutRef.current.finalTotal || 0),
              items: latestCheckoutRef.current.items,
            });
          }
          setOrderConfirmed(true);
          setConfirmedOrderData((prev) => ({
            ...(prev || {}),
            order_number: data.orderNumber || "CONFIRMED",
            utr_number: data.utr,
            status: "confirmed",
            order_status: "confirmed",
            payment_status: "captured",
            payment_method: "icici_ecollection",
            payment_gateway_used: "icici_ecollection",
            is_online: true,
          }));
          dispatch(clearCart());
        }
      } catch (err) {
        console.error(err);
      }
    };

    return () => es.close();
  }, [isOnlinePaymentActive, user, dispatch]);

  // ── Fetch Region-wise Payment Gateway Configuration ───────────────────────
  useEffect(() => {
    const distId =
      selectedDistrict?.id ||
      selectedDistrict?._id ||
      (cart[0]?.districtId && cart[0].districtId !== "default" ? cart[0].districtId : null);
    const stateId = selectedState?.id || selectedState?._id;

    if (!distId && !stateId) return;

    const params = new URLSearchParams();
    if (distId) params.append("district_id", distId);
    if (stateId) params.append("state_id", stateId);
    params.append("order_type", "epc_order");

    setLoadingConfig(true);
    axios
      .get(`${API_URL}/payment-config/resolve?${params.toString()}`)
      .then((res) => {
        const cfg = res.data?.config;
        if (cfg) {
          setRegionConfig(cfg);
          const mode = cfg.payment_mode || "offline";
          setEffectivePaymentMode(mode);
          if (mode === "online") {
            setSelectedPaymentMethod("online");
          } else {
            setSelectedPaymentMethod("offline");
          }
          if (cfg.offline_bank_details?.account_number) {
            const ifsc = cfg.offline_bank_details.ifsc_code || "";
            const bName = cfg.offline_bank_details.bank_name || resolveBankFromIfsc(ifsc) || "";
            setBankDetails((prev) => ({
              ...prev,
              account_name: cfg.offline_bank_details.account_holder_name || prev.account_name,
              account_number: cfg.offline_bank_details.account_number,
              ifsc_code: ifsc || prev.ifsc_code,
              bank_name: bName || prev.bank_name,
            }));
          }
        }
      })
      .catch((err) => {
        console.warn("Could not resolve region payment config, defaulting to offline:", err);
      })
      .finally(() => setLoadingConfig(false));
  }, [selectedDistrict, selectedState, cart]);

  // ── Fetch Configured Company Bank Details Dynamically on Mount ─────────────
  useEffect(() => {
    axios
      .get(`${API_URL}/payment-config/bank-account`)
      .then((res) => {
        if (res.data?.status === "success" && res.data?.data) {
          const d = res.data.data;
          if (d.account_number) {
            const ifsc = d.ifsc_code || "";
            const bName = d.bank_name || resolveBankFromIfsc(ifsc) || "";
            setBankDetails((prev) => ({
              ...prev,
              account_name: d.account_holder_name || d.account_name || prev.account_name,
              account_number: d.account_number,
              ifsc_code: ifsc || prev.ifsc_code,
              bank_name: bName || prev.bank_name,
            }));
          }
        }
      })
      .catch((err) => {
        console.warn("Could not fetch offline bank account details, using default fallback:", err.message);
      });
  }, []);

  // ── Resolve Product Payment Milestone Configuration ───────────────────────
  useEffect(() => {
    if (!checkoutItems || checkoutItems.length === 0) return;
    const primaryKit = checkoutItems.find((item) => item.id || item.kit_id);

    // If kit already carries payment_milestones metadata, pre-fill instantly
    if (primaryKit?.payment_milestones) {
      const pm = primaryKit.payment_milestones;
      setMilestoneConfig({
        ...pm,
        milestones: pm.milestones || [
          { milestone_number: 1, title: "Milestone 1 — Advance Payment", percentage: pm.advance_percentage },
          { milestone_number: 2, title: "Milestone 2 — Final Payment", percentage: pm.remaining_percentage },
        ],
      });
    }

    const kitId = primaryKit?.kit_id || primaryKit?.id;
    const url = kitId
      ? `${API_URL}/india/v1/shop/payment-milestones/resolve?kit_id=${kitId}`
      : `${API_URL}/india/v1/shop/payment-milestones/resolve`;

    axios
      .get(url)
      .then((res) => {
        if (res.data?.success && res.data?.milestone_config) {
          setMilestoneConfig(res.data.milestone_config);
        }
      })
      .catch((err) => {
        console.warn("Could not resolve payment milestones, defaulting:", err);
      });
  }, [checkoutItems]);

  const checkGstStatus = async () => {
    const stateId = epcDeliveryStateId || selectedState?.id || selectedState?._id || selectedDistrict?.parent_id || selectedDistrict?.state_id || selectedDistrict?.stateId || user?.primaryLocation?.state?._id || user?.primaryLocation?.state || "";
    try {
      const res = await axios.get(`${API_URL}/india/v1/shop/gst/status?state_id=${encodeURIComponent(stateId)}`, { withCredentials: true, timeout: 15000 });
      if (res.data?.success && !res.data.verified) {
        setGstStateId(stateId);
        if (res.data.pending_admin) {
          setGstPendingAdmin(true);
          setGstPendingMsg(res.data.message || "Wait, your GSTIN verification for checkout is pending. After Admin verifies it, you will be able to checkout.");
          setShowGstDialog(false);
        } else {
          setGstPendingAdmin(false);
          setGstPendingMsg("");
          setShowGstDialog(true);
        }
      } else if (res.data?.verified) {
        setGstPendingAdmin(false);
        setGstPendingMsg("");
      }
    } catch (err) {
      console.error("Failed to check GST status:", err);
    }
  };

  // Stock reservation on mount
  const handleReserveStock = async () => {
    if (orderConfirmed || !checkoutItems || checkoutItems.length === 0) return;
    setReserving(true);
    setErrorMsg("");
    try {
      const payloadItems = checkoutItems.map((item) => ({
        id: item.id,
        qty: item.qty,
        is_custom: item.is_custom || false,
      }));

      if (payloadItems.length === 0) {
        setReserving(false);
        setLoading(false);
        return;
      }

      const res = await axios.post(
        `${API_URL}/india/v1/shop/reserve-stock`,
        { items: payloadItems },
        { withCredentials: true }
      );

      if (res.data?.success) {
        if (res.data.timer_enabled || res.data.expiry_time) {
          setTimerEnabled(true);
          const expTime = new Date(res.data.expiry_time);
          setExpiryTime(expTime);
          const diffSeconds = Math.max(0, Math.floor((expTime.getTime() - Date.now()) / 1000));
          setTimeLeft(diffSeconds);
        } else {
          setTimerEnabled(false);
        }
      }
    } catch (error) {
      console.error("Reservation failed:", error);
      if (!orderConfirmed) {
        setErrorMsg(error.response?.data?.message || "Stock reservation failed. Some items may no longer be available in warehouse.");
      }
    } finally {
      setReserving(false);
      setLoading(false);
    }
  };

  const fetchActiveOffers = () => refreshActiveOffers();

  const fetchBankDetails = async () => {
    try {
      const res = await axios.get(`${API_URL}/india/v1/shop/bank-details`);
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        const ifsc = d.ifsc_code || "";
        const bName = d.bank_name || resolveBankFromIfsc(ifsc) || "";
        setBankDetails((prev) => ({
          ...prev,
          ...d,
          bank_name: bName || d.bank_name || prev.bank_name,
        }));
      }
    } catch (err) {
      console.error("Error fetching bank details:", err);
    }
  };

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await axios.get(`${API_URL}/india/v1/shop/checkout-settings`);
        if (res.data?.success && res.data.data) {
          setCheckoutSettings(res.data.data);
        }
      } catch (err) {
        console.error("Failed to load checkout settings", err);
      }
    };
    fetchSettings();
    fetchBankDetails();
  }, []);

  useEffect(() => {
    if (orderConfirmed) return;
    if (user && !hasPermission(user, "can_checkout") && !approvalIdParam) {
      dispatch(
        setAlert({
          type: "error",
          message: "Your sub-user account is not authorized to checkout orders. Please contact your EPC Administrator.",
        })
      );
      navigate("/cart");
      return;
    }
    if (!quoteIdParam && cart.length === 0) {
      navigate("/cart");
      return;
    }
    if (!quoteIdParam) {
      handleReserveStock();
    }
    fetchActiveOffers();
    checkGstStatus();
  }, [cart, navigate, selectedDistrict, selectedState, orderConfirmed, user, dispatch, quoteIdParam]);

  // Countdown timer logic
  useEffect(() => {
    if (!timerEnabled || !expiryTime || timeLeft <= 0) return;

    const interval = setInterval(() => {
      const diff = Math.max(0, Math.floor((expiryTime.getTime() - Date.now()) / 1000));
      setTimeLeft(diff);

      if (diff <= 0) {
        clearInterval(interval);
        dispatch(setAlert({ type: "warning", message: t("co_alert_session_expired") }));
        navigate("/cart");
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [timerEnabled, expiryTime, timeLeft, navigate]);

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const getTaxBreakdown = (amount) => {
    const fallbackRate = Number(checkoutSettings.gst_rate ?? 12);
    let taxable = 0;
    let gstAmount = 0;

    cart.forEach((item) => {
      const itemValue = item.qty * item.ourPrice;
      const itemGstRate = Number(item.gstRate ?? item.gst_rate ?? item.pricing?.gstRate ?? item.pricing?.gst_rate ?? item.tax_pct ?? fallbackRate);
      const itemTaxable = Math.round(itemValue / (1 + itemGstRate / 100));
      const itemGst = Math.max(0, itemValue - itemTaxable);
      taxable += itemTaxable;
      gstAmount += itemGst;
    });

    const effectiveRate = taxable > 0 ? Number(((gstAmount / taxable) * 100).toFixed(2)) : fallbackRate;
    const computedTaxable = Math.round(amount > 0 ? amount / (1 + effectiveRate / 100) : taxable);
    const computedGstAmount = Math.max(0, amount - computedTaxable);

    return {
      taxable: computedTaxable,
      gstAmount: computedGstAmount,
      gstRate: effectiveRate,
    };
  };

  const subtotal = useMemo(() => {
    return checkoutItems.reduce((sum, item) => sum + item.qty * item.ourPrice, 0);
  }, [checkoutItems]);

  const totalKitsQuantity = useMemo(() => {
    return checkoutItems.reduce((sum, item) => sum + item.qty, 0);
  }, [checkoutItems]);

  const totalCapacityKW = useMemo(() => {
    return checkoutItems.reduce((sum, item) => sum + (item.capacityKW || 0) * item.qty, 0);
  }, [checkoutItems]);

  // Dynamic Discounts & Priority Logic Calculations
  const calculatedDiscounts = useMemo(() => {
    let flashSaleDiscount = 0;
    let bundleDiscount = 0;
    let couponDiscount = 0;
    let standardDiscount = 0;

    let activeOfferName = "None";
    let activeOfferType = "";

    const activeFlashSales = checkoutItems.map((item) => item.flashSale).filter(Boolean);
    if (activeFlashSales.length > 0) {
      const fs = activeFlashSales[0];
      activeOfferName = fs.name;
      activeOfferType = "Flash Sale";
      checkoutItems.forEach((item) => {
        if (item.flashSale) {
          if (fs.discountType === "percent") {
            flashSaleDiscount += Math.round(item.qty * item.ourPrice * (fs.discountValue / 100));
          } else {
            flashSaleDiscount += item.qty * fs.discountValue;
          }
        }
      });
    }

    const bundleOffer = activeOffers.find((o) => o.offer_type === "bundle");
    const minQty = bundleOffer && bundleOffer.max_qty ? bundleOffer.max_qty : 5;
    const bundleCartItems =
      bundleOffer && bundleOffer.products_applicable && bundleOffer.products_applicable.length > 0
        ? checkoutItems.filter((item) => bundleOffer.products_applicable.some((pId) => pId.toString() === item.id.toString()))
        : checkoutItems;
    const bundleKitsQuantity = bundleCartItems.reduce((sum, item) => sum + item.qty, 0);
    const bundleCapacityKW = bundleCartItems.reduce((sum, item) => sum + (item.capacityKW || 0) * item.qty, 0);

    if (bundleOffer && bundleKitsQuantity >= minQty) {
      bundleDiscount = bundleCapacityKW * bundleOffer.discount_value;
    }
    // NOTE: No fallback hardcoded discount — only apply when admin has configured a Bundle Offer

    if (appliedCoupon && !isTrialOrder) {
      if (appliedCoupon.validated_discount_amount !== undefined) {
        couponDiscount = Number(appliedCoupon.validated_discount_amount || 0);
      } else {
        const applicableItems =
          appliedCoupon.products_applicable && appliedCoupon.products_applicable.length > 0
            ? checkoutItems.filter((item) =>
              appliedCoupon.products_applicable.some((pId) => pId.toString() === item.id.toString())
            )
            : checkoutItems;
        const applicableSubtotal = applicableItems.reduce((sum, item) => sum + item.qty * item.ourPrice, 0);
        const applicableQty = applicableItems.reduce((sum, item) => sum + item.qty, 0);

        if (applicableSubtotal > 0) {
          if (appliedCoupon.discount_type === "percent") {
            couponDiscount = Math.round(applicableSubtotal * (appliedCoupon.discount_value / 100));
          } else if (appliedCoupon.discount_type === "per_kit") {
            couponDiscount = applicableQty * appliedCoupon.discount_value;
          } else {
            couponDiscount = appliedCoupon.discount_value;
          }
        }
      }
    }

    const discountOffers = activeOffers.filter((o) => o.offer_type === "discount");
    checkoutItems.forEach((item) => {
      const itemOffer = discountOffers.find(
        (o) => o.products_applicable && o.products_applicable.some((pId) => pId.toString() === item.id.toString())
      );
      if (itemOffer) {
        if (itemOffer.discount_type === "percent") {
          standardDiscount += Math.round(item.qty * item.ourPrice * (itemOffer.discount_value / 100));
        } else {
          standardDiscount += item.qty * itemOffer.discount_value;
        }
      }
    });

    // If checking out an official BDE quotation, honor the agreed commercial totals
    if (quoteData) {
      const qTotal = Math.round((quoteData.total_amount_paise || 0) / 100);
      const qDelivery = Math.round((quoteData.delivery_charges_paise || 0) / 100);
      const qGst = Math.round((quoteData.gst_amount_paise || 0) / 100);
      const qTaxable = Math.round((quoteData.taxable_amount_paise || 0) / 100);
      const qSubtotal = Math.round((quoteData.product_subtotal_paise || 0) / 100);

      return {
        discountAmount: 0,
        offersApplied: [`Official Quotation Rate Applied (${quoteData.quote_number || 'Proposal'})`],
        offerName: `Quotation: ${quoteData.quote_number || 'Locked Pricing'}`,
        offerType: 'Quotation',
        totalDeliveryFreight: qDelivery,
        discountedSubtotal: qSubtotal,
        baseSubtotalExclGst: qTaxable,
        computedGst: qGst,
        gstRate: Number(quoteData.gst_rate != null ? quoteData.gst_rate : 5),
        finalTotal: qTotal,
      };
    }

    let appliedDiscountValue = 0;
    let selectedOffers = [];

    const hasFlashSale = flashSaleDiscount > 0;
    const hasBundle = bundleDiscount > 0;
    const hasCoupon = couponDiscount > 0;
    const hasStandard = standardDiscount > 0;

    if (hasFlashSale) {
      appliedDiscountValue += flashSaleDiscount;
      selectedOffers.push(`Flash Sale: -₹${flashSaleDiscount.toLocaleString("en-IN")}`);
      activeOfferName = activeFlashSales[0].name;
      activeOfferType = "Flash Sale";
    } else if (hasBundle) {
      appliedDiscountValue += bundleDiscount;
      selectedOffers.push(`Buy Pack Offer: -₹${bundleDiscount.toLocaleString("en-IN")}`);
      activeOfferName = bundleOffer?.offer_name || "Buy Pack Offer";
      activeOfferType = "Bundle";
    } else {
      if (hasStandard) {
        appliedDiscountValue += standardDiscount;
        selectedOffers.push(`Standard Discount: -₹${standardDiscount.toLocaleString("en-IN")}`);
        activeOfferName = "Standard Discount";
        activeOfferType = "Discount";
      }
      if (hasCoupon) {
        appliedDiscountValue += couponDiscount;
        selectedOffers.push(`Coupon (${appliedCoupon.coupon_code}): -₹${couponDiscount.toLocaleString("en-IN")}`);
        activeOfferName = hasStandard
          ? `Standard Discount + ${appliedCoupon.coupon_code}`
          : `Coupon: ${appliedCoupon.coupon_code}`;
        activeOfferType = "Coupon";
      }
    }

    const totalDeliveryFreight = checkoutItems.reduce((sum, item) => sum + (Number(item.delivery_cost) || 0), 0);
    const discountedSubtotal = Math.max(0, subtotal - appliedDiscountValue);

    // Selling price (ourPrice) is already GST-inclusive, extract exact base and GST amounts
    const { taxable: productTaxable, gstAmount: productGst, gstRate: dynamicGstRate } = getTaxBreakdown(discountedSubtotal);
    const finalTotal = discountedSubtotal + totalDeliveryFreight;

    // Freight taxable & GST breakdown aligned with commercial quotation taxation
    const freightTaxable = totalDeliveryFreight > 0 ? Math.round(totalDeliveryFreight / (1 + dynamicGstRate / 100)) : 0;
    const freightGst = Math.max(0, totalDeliveryFreight - freightTaxable);

    return {
      discountAmount: appliedDiscountValue,
      offersApplied: selectedOffers,
      offerName: activeOfferName,
      offerType: activeOfferType,
      totalDeliveryFreight,
      discountedSubtotal,
      baseSubtotalExclGst: productTaxable + freightTaxable,
      computedGst: productGst + freightGst,
      gstRate: dynamicGstRate,
      finalTotal,
    };
  }, [checkoutItems, totalKitsQuantity, totalCapacityKW, appliedCoupon, activeOffers, subtotal, checkoutSettings, quoteData, isTrialOrder]);

  // ── Calculate Milestone Breakdown ──────────────────────────────────────────
  const milestoneBreakdown = useMemo(() => {
    const m1 = milestoneConfig?.milestones?.[0] || {
      percentage: 30,
      title: "Milestone 1 — Advance Payment",
      description: "Advance payment to confirm order & reserve inventory",
    };
    const m2 = milestoneConfig?.milestones?.[1] || {
      percentage: 70,
      title: "Milestone 2 — Final Payment",
      description: "Remaining balance payable before warehouse dispatch clearance",
    };
    const total = calculatedDiscounts.finalTotal || 0;

    // Trial kits require 100% upfront payment (zero remaining balance)
    const m1Pct = isTrialOrder ? 100 : (Number(m1.percentage) || 30);
    const m2Pct = isTrialOrder ? 0 : (Number(m2.percentage) || (100 - m1Pct));
    const advanceAmount = isTrialOrder ? total : Math.round((total * m1Pct) / 100);
    const remainingAmount = isTrialOrder ? 0 : Math.max(0, total - advanceAmount);

    return {
      m1Pct,
      m1Title: isTrialOrder ? "100% Full Payment (Trial Kit)" : (m1.title || "Milestone 1 — Advance Payment"),
      m1Desc: isTrialOrder ? "Full order payment at checkout for trial kit" : (m1.description || "Advance payment at order placement"),
      advanceAmount,
      m2Pct,
      m2Title: m2.title || "Milestone 2 — Final Payment",
      m2Desc: m2.description || "Payable before warehouse dispatch",
      remainingAmount,
      totalAmount: total,
      stages: milestoneConfig?.order_stages_config || [],
    };
  }, [milestoneConfig, calculatedDiscounts.finalTotal, isTrialOrder]);

  // Sync latest checkout snapshot & fire GA4 begin_checkout once per visit
  useEffect(() => {
    const items = (checkoutItems || []).map((item) => ({
      item_id: String(item.id || item.kit_id || ""),
      item_name: item.kitName || item.name || item.title || "Solar Kit",
      item_category: item.is_trial_kit ? "trial_kit" : (item.is_custom ? "custom" : "solar_kit"),
      price: Number(item.ourPrice || item.price_per_kit || item.price || 0),
      quantity: Number(item.qty || 1),
    }));
    const computedValue = Number(
      calculatedDiscounts.finalTotal ||
      items.reduce((sum, i) => sum + i.price * i.quantity, 0)
    );
    latestCheckoutRef.current = { items, finalTotal: computedValue };

    if (beginCheckoutSentRef.current || orderConfirmed || items.length === 0) return;
    beginCheckoutSentRef.current = true;
    trackEvent("begin_checkout", {
      currency: "INR",
      value: computedValue,
      items,
    });
  }, [checkoutItems, calculatedDiscounts.finalTotal, orderConfirmed]);

  // Set default amount paid based on milestone advance (or 100% for trial orders)
  useEffect(() => {
    if (calculatedDiscounts.finalTotal > 0) {
      if (isTrialOrder) {
        setAmountPaid(String(calculatedDiscounts.finalTotal));
      } else if (milestoneBreakdown.advanceAmount > 0) {
        setAmountPaid(String(milestoneBreakdown.advanceAmount));
      }
    }
  }, [calculatedDiscounts.finalTotal, milestoneBreakdown.advanceAmount, isTrialOrder]);

  const handleCopyText = (text, fieldName) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(""), 2000);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        dispatch(setAlert({ type: "error", message: "File size exceeds 10MB limit." }));
        return;
      }
      setReceiptFile(file);
      if (file.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = (ev) => setReceiptPreview(ev.target.result);
        reader.readAsDataURL(file);
      } else {
        setReceiptPreview(null);
      }
    }
  };

  const handleApplyCoupon = async (overrideCode = null) => {
    setCouponError("");
    const code = String(overrideCode ?? couponCodeInput ?? "").trim().toUpperCase();
    if (isTrialOrder) {
      setAppliedCoupon(null);
      setScratchCongrats(null);
      dispatch(setAlert({ type: "error", message: t("pkc_coupons_trial_na") }));
      return;
    }
    if (!code) return;

    const orderSubtotal = checkoutItems.reduce(
      (sum, it) => sum + Number(it.ourPrice || it.price || 0) * Number(it.qty || 1),
      0
    );
    try {
      const res = await axios.post(
        `${API_URL}/india/v1/shop/coupons/validate`,
        {
          coupon_code: code,
          cluster_id: selectedDistrict?.cluster_id || selectedDistrict?.cluster || null,
          district_id: selectedDistrict?._id || selectedDistrict?.id || null,
          order_subtotal: orderSubtotal,
          total_qty: totalKitsQuantity,
          kit_ids: checkoutItems.map((it) => it.kit_id || it.id).filter(Boolean),
          variant_ids: checkoutItems.map((it) => it.variant_id).filter(Boolean),
          kit_types: checkoutItems.map((it) => it.kit_type || it.system_type || it.systemType).filter(Boolean),
          capacities: checkoutItems.map((it) => it.capacity || it.kw).filter(Boolean),
          is_trial_kit: isTrialOrder,
          order_type: isTrialOrder ? "trial_order" : null
        },
        { withCredentials: true }
      );
      if (res.data?.valid) {
        const isSpecialOffer = ["welcome_offer", "profile_completion_coupon", "welcome_coupon"].includes(res.data.offer_type);
        if (isSpecialOffer && res.data.offer_id) {
          axios
            .post(`${API_URL}/india/v1/shop/epc/my-offers/${res.data.offer_id}/scratch`, {}, { withCredentials: true })
            .catch(() => { });
          setScratchCongrats({
            coupon_code: res.data.coupon_code,
            offer_name: res.data.offer_name,
            discount_amount: res.data.discount_amount
          });
        } else {
          setScratchCongrats(null);
        }
        setAppliedCoupon({
          _id: res.data.offer_id,
          coupon_code: res.data.coupon_code,
          offer_name: res.data.offer_name,
          offer_type: res.data.offer_type,
          discount_type: res.data.discount_type,
          discount_value: res.data.discount_value,
          campaign_id: res.data.campaign_id,
          validated_discount_amount: res.data.discount_amount
        });
        setCouponCodeInput("");
      } else {
        setCouponError(res.data?.message || t("co_err_invalid_coupon"));
      }
    } catch (err) {
      setCouponError(err.response?.data?.message || t("co_err_expired_coupon"));
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setScratchCongrats(null);
    if (searchParams.has("coupon")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("coupon");
      setSearchParams(nextParams, { replace: true });
    }
  };

  // Submit Offline Bank Transfer Checkout
  const handleSubmitOfflineOrder = async (e) => {
    e.preventDefault();
    setSubmitError("");

    const failSubmit = (message) => {
      setSubmitError(message);
      dispatch(setAlert({ type: "error", message }));
    };

    if (user && !hasPermission(user, "can_checkout") && !approvedCheckout) {
      failSubmit(t("co_err_sub_checkout"));
      return;
    }

    if (fulfillmentMode === "direct_site") {
      if (!deliveryAddress.line || !deliveryAddress.line.trim()) {
        failSubmit(t("co_err_site_addr"));
        return;
      }

      if (isLooseCheckout && looseStateDistricts.length > 0 && !deliveryAddress.district_name?.trim()) {
        failSubmit(`Please select a delivery district in ${activeLooseStateName || "your state"}.`);
        return;
      }

      if (!deliveryAddress.pincode || deliveryAddress.pincode.trim().length < 6 || pincodeValidationError) {
        failSubmit(pincodeValidationError || t("co_err_valid_pin"));
        return;
      }

      if (!deliveryAddress.contact_phone || !deliveryAddress.contact_phone.trim()) {
        failSubmit("Please enter a valid site contact phone number.");
        return;
      }
    }

    if (!utrNumber.trim() || utrValidationError) {
      failSubmit(utrValidationError || t("co_err_valid_utr"));
      return;
    }

    if (!amountPaid || Number(amountPaid) <= 0) {
      failSubmit(t("co_err_valid_amt"));
      return;
    }

    if (!paymentDate) {
      failSubmit("Please select the payment date.");
      return;
    }

    if (!receiptFile) {
      failSubmit(t("co_err_upload_receipt"));
      return;
    }

    // Capacity Guard Validation
    if (fulfillmentMode === "epc_warehouse" && capacityResult && capacityResult.allowed === false) {
      failSubmit(t("co_err_wh_capacity"));
      return;
    }

    if (hasMixedCheckoutTypes) {
      failSubmit("Loose Order, Bulk Order, and Trial Kit orders cannot be checked out together. Please keep only one order type in your cart.");
      return;
    }

    if (isLooseCheckout && stateMatchedEpcWarehouses.length === 0) {
      failSubmit(
        `No EPC warehouse found in your Profile for ${activeLooseStateName || "selected state"}. Please add a warehouse in your EPC Profile before placing a loose quantity order.`
      );
      return;
    }

    setSubmitting(true);
    try {
      // Re-verify GST status (fail-closed: never allow checkout when check fails or state is unverified)
      const stateId = epcDeliveryStateId || selectedState?.id || selectedState?._id || selectedDistrict?.parent_id || selectedDistrict?.state_id || selectedDistrict?.stateId || user?.primaryLocation?.state?._id || user?.primaryLocation?.state || "";
      try {
        const res = await axios.get(`${API_URL}/india/v1/shop/gst/status?state_id=${encodeURIComponent(stateId)}`, {
          withCredentials: true,
          timeout: 20000,
        });
        if (!res.data?.success || !res.data.verified) {
          setGstStateId(stateId);
          if (res.data?.pending_admin) {
            setGstPendingAdmin(true);
            setGstPendingMsg(res.data.message || t("co_gst_paused_default"));
            setShowGstDialog(false);
          } else {
            setGstPendingAdmin(false);
            setGstPendingMsg("");
            setShowGstDialog(true);
          }
          failSubmit(res.data?.message || "GST verification is required for this delivery state before placing an order.");
          return;
        }
      } catch (err) {
        console.error("GST confirm re-check failed:", err);
        const isTimeout = err.code === "ECONNABORTED" || /timeout/i.test(err.message || "");
        failSubmit(
          isTimeout
            ? "GST verification timed out. Please check your connection and try again."
            : err.response?.data?.message || t("co_err_gst_verify")
        );
        return;
      }

      const itemsPayload = checkoutItems.map((item) => ({
        scope_type: item.is_custom ? "product" : "kit",
        product_id: item.is_custom ? item.id : null,
        kit_id: item.is_custom ? null : item.id,
        item_name: item.kitName || item.name || "Solar Kit",
        image: item.image || item.kit_image || item.img || (item.images && item.images[0]) || null,
        capacity: (() => {
          if (item.capacity) return String(item.capacity).includes('kW') ? String(item.capacity) : `${item.capacity} kW`;
          if (item.capacity_kw) return `${item.capacity_kw} kW`;
          if (item.kw) return `${item.kw} kW`;
          if (item.capacityKW) return `${item.capacityKW} kW`;
          const m = (item.kitName || item.name || item.title || '').match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
          return m ? `${m[1]} kW` : null;
        })(),
        description: item.description || null,
        quantity: item.qty || 1,
        ourPrice: item.ourPrice,
        gstRate: Number(item.gstRate ?? item.gst_rate ?? item.pricing?.gstRate ?? item.pricing?.gst_rate ?? checkoutSettings.gst_rate ?? 12),
        districtId: item.districtId,
        is_trial_kit: Boolean(item.is_trial_kit),
        trial_source_order_type: item.trial_source_order_type || null,
        linked_po_quote_request_id: item.linked_po_quote_request_id || null,
        order_type: item.is_trial_kit ? "trial_order" : (item.order_type || null),
        future_intent: item.future_intent || null,
        delivery_cost: Number(item.delivery_cost || 0),
        delivery_pincode: item.delivery_pincode || null,
        warehouse_name: item.warehouse_name || null,
        fulfillment_source: item.fulfillment_source || null,
      }));


      if (user && !hasPermission(user, "can_checkout") && !approvedCheckout) {
        dispatch(
          setAlert({
            type: "error",
            message: t("co_err_sub_checkout"),
          })
        );
        return;
      }

      if (fulfillmentMode === "direct_site") {
        if (!deliveryAddress.line || !deliveryAddress.line.trim()) {
          dispatch(setAlert({ type: "error", message: t("co_err_site_addr") }));
          return;
        }
        if (!deliveryAddress.pincode || deliveryAddress.pincode.trim().length < 6 || pincodeValidationError) {
          dispatch(setAlert({ type: "error", message: pincodeValidationError || t("co_err_valid_pin") }));
          return;
        }
      }

      if (hasMixedCheckoutTypes) {
        dispatch(
          setAlert({
            type: "error",
            message: "Loose Order, Bulk Order, and Trial Kit orders cannot be checked out together. Please keep only one order type in your cart.",
          })
        );
        return;
      }

      if (isLooseCheckout && looseEligibility && !looseEligibility.is_requested_state_allowed) {
        dispatch(
          setAlert({
            type: "error",
            message: `Loose Quantity orders are available for your registered GST state(s). Onboard "${deliveryAddress.state_name || selectedState?.name || "this state"}" + GSTIN in your EPC Profile first.`,
          })
        );
        return;
      }

      if (isLooseCheckout && stateMatchedEpcWarehouses.length === 0) {
        dispatch(
          setAlert({
            type: "error",
            message: `No EPC warehouse found in your Profile for ${activeLooseStateName || "selected state"}. Please add a warehouse in your EPC Profile first.`,
          })
        );
        return;
      }


      const activeSelectedEpcWh = isLooseCheckout
        ? (stateMatchedEpcWarehouses.find((w) => String(w._id || w.id) === String(selectedEpcWarehouseId)) || stateMatchedEpcWarehouses[0] || null)
        : null;
      const activeSelectedServingWh = !isLooseCheckout
        ? (servingWarehouses.find((w) => String(w.warehouse_id || w._id || w.id || w.warehouse_code) === String(selectedWarehouseId)) || servingWarehouses[0] || null)
        : null;
      const useWarehouseAddress = fulfillmentMode === "epc_warehouse";

      const addressData = {
        line: (useWarehouseAddress
          ? (activeSelectedEpcWh?.full_address || activeSelectedServingWh?.address || deliveryAddress.line || "")
          : (deliveryAddress.line || "")).trim(),
        address_line: (useWarehouseAddress
          ? (activeSelectedEpcWh?.full_address || activeSelectedServingWh?.address || deliveryAddress.line || "")
          : (deliveryAddress.line || "")).trim(),
        pincode: (useWarehouseAddress
          ? (activeSelectedEpcWh?.pincode || activeSelectedServingWh?.pincode || deliveryAddress.pincode || "")
          : (deliveryAddress.pincode || "")).trim(),
        district_name: (useWarehouseAddress
          ? (activeSelectedEpcWh?.city || activeSelectedServingWh?.city || deliveryAddress.district_name || districtPincodeMeta.district?.name || selectedDistrict?.name || "")
          : (deliveryAddress.district_name || districtPincodeMeta.district?.name || selectedDistrict?.name || "")).trim(),
        district_id: (isLooseCheckout && (selectedLooseDistrictObj?._id || selectedLooseDistrictObj?.id))
          ? (selectedLooseDistrictObj._id || selectedLooseDistrictObj.id)
          : (districtPincodeMeta.district?.id || selectedDistrict?.id || selectedDistrict?._id || null),
        state_name: isLooseCheckout
          ? (activeLooseStateName || activeSelectedEpcWh?.state_name || deliveryAddress.state_name?.trim() || "")
          : (useWarehouseAddress
            ? (activeSelectedServingWh?.state_name || deliveryAddress.state_name?.trim() || districtPincodeMeta.district?.state_name || selectedState?.name || "")
            : (deliveryAddress.state_name?.trim() || districtPincodeMeta.district?.state_name || selectedState?.name || "")),
        state_id: isLooseCheckout
          ? (activeLooseStateId || districtPincodeMeta.district?.state_id || null)
          : (epcDeliveryStateId || districtPincodeMeta.district?.state_id || selectedState?.id || selectedState?._id || null),
        contact_name: (useWarehouseAddress
          ? (activeSelectedEpcWh?.contact_person || activeSelectedServingWh?.manager_name || deliveryAddress.contact_name || user?.name || "EPC Contractor")
          : (deliveryAddress.contact_name || user?.name || "EPC Contractor")).trim(),
        contact_phone: (useWarehouseAddress
          ? (activeSelectedEpcWh?.mobile || activeSelectedServingWh?.manager_phone || deliveryAddress.contact_phone || user?.whatsapp || user?.mobile || "")
          : (deliveryAddress.contact_phone || user?.whatsapp || user?.mobile || "")).trim(),
      };

      const formData = new FormData();
      formData.append("items", JSON.stringify(itemsPayload));
      formData.append("delivery_address", JSON.stringify(addressData));
      formData.append("fulfillment_mode", fulfillmentMode);
      if (isLooseCheckout) {
        const chosenEpcWh =
          stateMatchedEpcWarehouses.find((w) => String(w._id || w.id) === String(selectedEpcWarehouseId)) ||
          stateMatchedEpcWarehouses[0];
        if (chosenEpcWh) {
          formData.append("epc_warehouse_id", String(chosenEpcWh._id || chosenEpcWh.id));
          formData.append("epc_warehouse_name", chosenEpcWh.warehouse_name || "");
        }
      } else if (selectedWarehouseId) {
        formData.append("warehouse_id", selectedWarehouseId);
        const matchedWh = servingWarehouses.find((w) => String(w._id || w.id || w.warehouse_code) === String(selectedWarehouseId));
        if (matchedWh?.warehouse_code) formData.append("warehouse_code", matchedWh.warehouse_code);
      }
      formData.append("order_load_metrics", JSON.stringify(orderLoadMetrics));
      formData.append(
        "offline_payment_data",
        JSON.stringify({
          utr_number: utrNumber.trim().toUpperCase(),
          amount_paid: Number(amountPaid),
          payment_date: paymentDate,
          sender_bank_name: senderBankName,
          account_holder_name: accountHolderName,
          payment_method: selectedPaymentMethod === "online" ? "icici_ecollection" : "offline_bank_transfer",
          payment_gateway_used: selectedPaymentMethod === "online" ? "icici_ecollection" : "bank_transfer",
        })
      );
      formData.append("payment_method", selectedPaymentMethod === "online" ? "icici_ecollection" : "offline_bank_transfer");
      formData.append("payment_gateway_used", selectedPaymentMethod === "online" ? "icici_ecollection" : "bank_transfer");
      formData.append("payment_receipt", receiptFile);
      if (approvalIdParam) {
        formData.append("approval_id", approvalIdParam);
      }
      if (quoteData) {
        formData.append("quote_id", quoteData._id);
        formData.append("quote_number", quoteData.quote_number || "");
      }
      if (appliedCoupon && !isTrialOrder) {
        const sub = checkoutItems.reduce(
          (sum, it) => sum + Number(it.ourPrice || it.price || 0) * Number(it.qty || 1),
          0
        );
        formData.append("coupon_code", appliedCoupon.coupon_code || "");
        formData.append("coupon_offer_id", appliedCoupon._id || "");
        formData.append("order_subtotal", String(sub));
        if (selectedDistrict?.cluster_id || selectedDistrict?.cluster) {
          formData.append("cluster_id", selectedDistrict.cluster_id || selectedDistrict.cluster);
        }
      }

      const res = await axios.post(`${API_URL}/india/v1/shop/offline-checkout/create`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
        withCredentials: true,
        timeout: 30000,
      });

      if (res.data?.success) {
        const orderData = res.data.data?.order || res.data.data;
        setConfirmedOrderData(orderData);
        setOrderConfirmed(true);
        setErrorMsg("");
        if (!purchaseSentRef.current) {
          purchaseSentRef.current = true;
          trackEvent("purchase", {
            transaction_id: String(orderData?.order_number || orderData?._id || orderData?.id || ""),
            currency: "INR",
            value: Number(calculatedDiscounts.finalTotal || amountPaid || 0),
            items: (checkoutItems || []).map((item) => ({
              item_id: String(item.id || item.kit_id || ""),
              item_name: item.kitName || item.name || item.title || "Solar Kit",
              item_category: item.is_trial_kit ? "trial_kit" : (item.is_custom ? "custom" : "solar_kit"),
              price: Number(item.ourPrice || item.price_per_kit || item.price || 0),
              quantity: Number(item.qty || 1),
            })),
          });
        }
        setLoading(false);
        const isOnlineOrder = selectedPaymentMethod === "online" ||
          orderData.payment_method === "icici_ecollection" ||
          orderData.payment_gateway_used === "icici_ecollection";

        // Remove only the checked-out items from cart, keeping other milestone cards safe (skip for quote checkouts)!
        if (!quoteData) {
          const orderedIds = checkoutItems.map(it => it.cartItemId);
          dispatch(removeItemsFromCart(orderedIds));
          dispatch(syncCartWithBackend());
        }

        dispatch(
          setAlert({
            type: "success",
            message: quoteData
              ? t("co_alert_quote_converted", { qnum: quoteData.quote_number || "", onum: orderData.order_number || "" })
              : t("co_alert_order_submitted"),
          })
        );
      } else {
        throw new Error(res.data?.message || "Failed to place offline order.");
      }
    } catch (err) {
      console.error("Offline order creation error:", err);
      const isTimeout = err.code === "ECONNABORTED" || /timeout/i.test(err.message || "");
      const msg = isTimeout
        ? "Order submission timed out. Please check your Orders page before retrying to avoid duplicate submission."
        : err.response?.data?.message || err.message || "Failed to submit offline order. Please check inputs.";
      setSubmitError(msg);
      dispatch(
        setAlert({
          type: "error",
          message: msg,
        })
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ── Success State: Order Submitted (Render First) ──────────────
  if (orderConfirmed && confirmedOrderData) {
    const isVerifiedSuccess =
      confirmedOrderData.payment_status === "captured" ||
      confirmedOrderData.offline_payment?.verification_status === "approved" ||
      confirmedOrderData.order_status === "confirmed" ||
      confirmedOrderData.status === "confirmed";

    const isOnlineSuccess = Boolean(
      (confirmedOrderData.payment_method === "icici_ecollection" ||
        confirmedOrderData.payment_gateway_used === "icici_ecollection" ||
        confirmedOrderData.is_online ||
        confirmedOrderData.payment_mode === "online" ||
        selectedPaymentMethod === "online") &&
      isVerifiedSuccess
    );

    return (
      <div className="max-w-xl mx-auto my-10 bg-surface p-8 rounded-3xl border border-border shadow-2xl text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
        <div className="w-20 h-20 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto shadow-inner border border-emerald-500/20">
          <FiCheckCircle size={44} />
        </div>

        <div>
          <span className="inline-block px-3 py-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-full text-xs font-black uppercase tracking-wider mb-2">
            {t("order_placed_badge")}
          </span>
          <h2 className="text-3xl font-black text-text-primary dark:text-white">{t("order_confirmed")}</h2>
          <p className="text-sm text-text-secondary mt-1.5 max-w-md mx-auto">
            {isVerifiedSuccess
              ? t("co_order_confirmed_verified")
              : t("co_order_confirmed_accounts")}
          </p>
        </div>

        <div className="bg-surface-hover p-5 rounded-2xl border border-border text-left space-y-3 text-sm">
          <div className="flex justify-between items-center pb-2 border-b border-border">
            <span className="text-text-secondary font-medium">{t("co_order_number")}</span>
            <span className="font-mono font-black text-primary text-base">{confirmedOrderData.order_number}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-text-secondary">{t("co_utr_ref")}</span>
            <span className="font-mono font-bold text-text-primary dark:text-white">
              {confirmedOrderData.offline_payment?.utr_number || utrNumber}
            </span>
          </div>
          {isTrialOrder || confirmedOrderData?.is_trial_order ? (
            <>
              <div className="flex justify-between items-center">
                <span className="text-text-secondary">{t("co_total_paid")}</span>
                <span className="font-black text-emerald-600 dark:text-emerald-400">
                  ₹{(confirmedOrderData.offline_payment?.amount_paid || calculatedDiscounts.finalTotal).toLocaleString("en-IN")} {t("co_full_payment_tag")}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-secondary">{t("co_payment_terms")}</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {t("co_trial_terms_val")}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between items-center">
                <span className="text-text-secondary">{t("co_m1_adv_paid")}</span>
                <span className="font-black text-emerald-600 dark:text-emerald-400">
                  ₹{(confirmedOrderData.offline_payment?.amount_paid || milestoneBreakdown.advanceAmount).toLocaleString("en-IN")} ({milestoneBreakdown.m1Pct}%)
                </span>
              </div>
              {milestoneBreakdown.remainingAmount > 0 && (
                <div className="flex justify-between items-center text-xs">
                  <span className="text-text-secondary">{t("co_m2_due_dispatch")}</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    ₹{milestoneBreakdown.remainingAmount.toLocaleString("en-IN")} ({milestoneBreakdown.m2Pct}%)
                  </span>
                </div>
              )}
            </>
          )}
          <div className="flex justify-between items-center">
            <span className="text-text-secondary">{t("co_verification_status")}</span>
            {isOnlineSuccess ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <FiCheckCircle size={12} /> {t("co_status_icici")}
              </span>
            ) : isVerifiedSuccess ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <FiCheckCircle size={12} /> {t("co_status_verified")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <FiClock size={12} /> {t("co_status_pending")}
              </span>
            )}
          </div>
          <div className="flex justify-between items-center">
            <span className="text-text-secondary">{t("co_wh_stock")}</span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{t("co_reserved_assembly")}</span>
          </div>
          {deliveryAddress.pincode && (
            <div className="flex justify-between items-center pt-2 border-t border-border text-xs">
              <span className="text-text-secondary flex items-center gap-1">
                <FiMapPin size={12} className="text-primary" /> {t("co_delivery_pin")}
              </span>
              <span className="font-mono font-bold text-text-primary dark:text-white">
                {deliveryAddress.pincode}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <Button
            onClick={() =>
              navigate("/track-status", {
                state: {
                  orderNumber: confirmedOrderData?.order_number,
                  orderId: confirmedOrderData?._id || confirmedOrderData?.id,
                },
              })
            }
            variant="primary"
            className="py-3.5 shadow-md font-bold text-sm"
          >
            {t("co_track_delivery_btn")}
          </Button>
          <Button
            onClick={() => navigate(quoteData ? "/my-quotes" : "/preconfigured-combo-kit")}
            variant="secondary"
            className="py-3.5 text-sm font-semibold"
          >
            {quoteData ? t("co_back_quotes_btn") : t("co_return_catalog_btn")}
          </Button>
        </div>

        {cart.length > 0 && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-left space-y-2.5 mt-4">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse"></span>
              <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                {t("co_more_cards_notice", {
                  count: cart.length,
                  unit: cart.length === 1 ? t("kc_kit_singular", { count: cart.length }) : t("kc_kit_plural", { count: cart.length }),
                })}
              </p>
            </div>
            <Button
              onClick={() => navigate('/cart')}
              variant="primary"
              size="md"
              fullWidth
              className="py-3 font-bold text-xs"
            >
              {t("co_proceed_next_card")}
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (loading) {
    return <Loader text={quoteIdParam ? t("co_loading_quote") : t("co_loading_default")} />;
  }

  if (errorMsg) {
    return (
      <div className="max-w-md mx-auto my-12 bg-surface p-8 rounded-2xl border border-border shadow-lg text-center space-y-4">
        <div className="w-16 h-16 bg-red-100 dark:bg-red-950/40 text-red-500 rounded-full flex items-center justify-center mx-auto">
          <FiAlertTriangle size={32} />
        </div>
        <h3 className="text-xl font-bold text-text-primary dark:text-white">{t("co_inv_blocked_title")}</h3>
        <p className="text-sm text-text-secondary">{errorMsg}</p>
        <Button onClick={() => navigate("/cart")} variant="secondary" className="w-full">
          {t("co_return_cart")}
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Official Quotation Checkout Header Banner */}
      {quoteData && (
        <div className="bg-gradient-to-r from-primary via-primary-end to-primary rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-sm text-xs font-semibold text-white/90 mb-2">
                <FiFileText className="text-accent" /> {t("co_quote_badge")}
              </div>
              <h1 className="text-2xl font-black">
                {t("co_quote_ref", { ref: quoteData.quote_number || `DRAFT-${quoteData._id.slice(-6).toUpperCase()}` })}
              </h1>
              <p className="text-xs text-white/80 max-w-2xl mt-1">
                {t("co_quote_meta", {
                  bde: quoteData.bde_snapshot?.full_name || t("co_quote_assigned_bde"),
                  qty: quoteData.quantity || 1,
                  kw: quoteData.total_kw || 0,
                  date: new Date(quoteData.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
                })}
              </p>
            </div>
            <div className="text-left md:text-right shrink-0 bg-white/10 p-3.5 rounded-xl backdrop-blur-xs border border-white/15">
              <span className="text-[11px] text-white/80 font-medium block">{t("co_quote_total_commercials")}</span>
              <div className="text-2xl font-black text-white">
                ₹{Math.round((quoteData.total_amount_paise || 0) / 100).toLocaleString('en-IN')}
              </div>
              <span className="text-[10px] text-emerald-300 font-semibold block">
                {t("co_quote_incl_gst_del", { rate: quoteData.gst_rate != null ? quoteData.gst_rate : 5 })}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Checkout timer bar */}
      {timerEnabled && (
        <div className="bg-amber-500/10 border border-amber-500/25 p-4 rounded-2xl flex items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400 text-sm font-semibold">
            <FiClock size={18} className="shrink-0" />
            <span>{t("co_timer_notice")}</span>
          </div>
          <span className="bg-amber-500 text-white font-mono font-extrabold px-3 py-1.5 rounded-xl text-xs shrink-0 shadow">
            {t("co_remaining_time", { time: formatTime(timeLeft) })}
          </span>
        </div>
      )}

      {/* Franchise Attribution Banner */}
      {user?.reseller?.business_name && (
        <div className="bg-emerald-500/10 border border-emerald-500/25 p-4 rounded-2xl flex items-center gap-3 text-emerald-700 dark:text-emerald-300 shadow-sm">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
            <FiUsers size={20} />
          </div>
          <div className="text-xs">
            <p className="font-extrabold text-sm text-emerald-800 dark:text-emerald-200">
              {t("co_franchise_network", { name: user.reseller.business_name })}
            </p>
            <p className="mt-0.5 opacity-90">
              {t("co_franchise_attribution", { name: user.reseller.business_name })}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Order Review & Official Bank Transfer Upload Form */}
        <div className="lg:col-span-2 space-y-6">
          {/* Milestone Card Separation Notice */}
          {cart.length > checkoutItems.length && (
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-primary/10 border border-amber-500/30 flex items-center justify-between gap-4 shadow-xs">
              <div className="flex items-center gap-3.5">
                <span className="px-3 py-1.5 rounded-xl bg-amber-500 text-white font-black text-xs uppercase tracking-wider shrink-0 shadow-xs">
                  {t("co_card_adv_chip", { pct: milestoneBreakdown.m1Pct })}
                </span>
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                    {t("co_checking_out_card", {
                      count: checkoutItems.length,
                      unit: checkoutItems.length === 1 ? t("kc_kit_singular", { count: checkoutItems.length }) : t("kc_kit_plural", { count: checkoutItems.length }),
                      pct: milestoneBreakdown.m1Pct,
                    })}
                  </h4>
                  <p className="text-xs text-text-secondary mt-0.5">
                    {t("co_other_cards_remain", { count: cart.length - checkoutItems.length })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/cart')}
                className="px-3.5 py-1.5 rounded-xl border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-bold hover:bg-amber-500/10 transition-colors shrink-0"
              >
                {t("co_view_cart_cards")}
              </button>
            </div>
          )}

          {/* Order Items Review */}
          <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm">
            <h3 className="text-lg font-black text-text-primary dark:text-white mb-4 flex items-center gap-2 border-b border-border pb-3">
              <FiShoppingCart className="text-primary" /> {t("co_review_kits", { count: totalKitsQuantity })}
            </h3>

            <div className="divide-y divide-border">
              {checkoutItems.map((item) => (
                <div key={item.cartItemId} className="py-4 flex gap-4 items-center">
                  <div className="w-16 h-16 bg-surface-hover border border-border rounded-xl flex items-center justify-center overflow-hidden shrink-0">
                    <img src={item.kitImage} alt={item.kitName} className="object-contain w-12 h-12" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-bold text-sm text-text-primary dark:text-white truncate">{item.kitName}</h4>
                      {item.is_trial_kit && (
                        <>
                          <span className="inline-block bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-black px-2 py-0.5 rounded-md border border-amber-500/30">
                            {t("co_trial_order_chip", { qty: item.qty, pin: item.delivery_pincode || 'Specified' })}
                          </span>
                          {item.trial_source_order_type === "po_order" && (
                            <span className="inline-block bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wide">
                              {t("kc_for_po_order")}
                            </span>
                          )}
                          {item.trial_source_order_type === "loose_order" && (
                            <span className="inline-block bg-blue-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wide">
                              {t("kc_for_loose_order")}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>{item.is_custom ? t("co_custom_configured") : t("co_tier_kit", { tier: item.productTier || "Standard" })} • {item.capacityKW} kW</span>
                      {item.districtName && (
                        <span className="inline-flex items-center gap-0.5 ml-1">
                          • <FiMapPin size={11} className="text-primary" /> {item.districtName}
                        </span>
                      )}
                    </p>
                    {item.flashSale && (
                      <span className="inline-block bg-amber-500/15 text-amber-600 text-[10px] font-bold px-2 py-0.5 rounded-md border border-amber-500/20 mt-1">
                        {t("co_flash_sale_applied")}
                      </span>
                    )}
                  </div>
                  <div className="text-right shrink-0 flex flex-col items-end gap-1">
                    <div className="font-black text-text-primary dark:text-white">
                      ₹{(item.qty * item.ourPrice).toLocaleString("en-IN")}
                    </div>
                    <div className="text-xs text-text-muted">{t("co_qty_val", { qty: item.qty })}</div>
                    {!quoteData && item.cartItemId && (
                      <button
                        type="button"
                        onClick={() => {
                          dispatch(removeFromCart(item.cartItemId));
                          dispatch(setAlert({ type: "success", message: t("co_alert_item_removed", { name: item.kitName || "Item" }) }));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                        title={t("kc_remove_from_cart")}
                      >
                        <FiTrash2 size={11} />
                        <span>{t("co_remove_btn")}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── Region-wise Payment Gateway Selection ───────────────────────────── */}
          {gstPendingAdmin ? (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-6 text-center space-y-3 shadow-sm">
              <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                <FiAlertTriangle size={24} />
              </div>
              <h3 className="text-base font-black text-amber-900">
                {t("co_gst_paused_title")}
              </h3>
              <p className="text-xs text-amber-800 max-w-md mx-auto leading-relaxed">
                {gstPendingMsg || t("co_gst_paused_default")}
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={checkGstStatus}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                >
                  {t("co_refresh_verification")}
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/cart")}
                  className="px-4 py-2 rounded-xl border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-bold cursor-pointer"
                >
                  {t("co_back_to_cart")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-4">
                {/* Mode Switcher Tabs (Shown when mode is 'both') */}
                {effectivePaymentMode === "both" && (
                  <div className="bg-surface p-2 rounded-2xl border border-border shadow-sm flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPaymentMethod("online")}
                      className={`flex-1 py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${selectedPaymentMethod === "online"
                        ? "bg-[#264baa] text-white shadow-md shadow-[#264baa]/30"
                        : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
                    >
                      <FiDollarSign className="text-base" />
                      <span>{t("co_pay_tab_online")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPaymentMethod("offline")}
                      className={`flex-1 py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${selectedPaymentMethod === "offline"
                        ? "bg-primary text-white shadow-md shadow-primary/30"
                        : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
                    >
                      <FiUploadCloud className="text-base" />
                      <span>{t("co_pay_tab_offline")}</span>
                    </button>
                  </div>
                )}

                {/* Online ICICI Virtual Account (VAN) Details Card */}
                {(effectivePaymentMode === "online" || (effectivePaymentMode === "both" && selectedPaymentMethod === "online")) && (
                  <div className="bg-gradient-to-br from-[#264baa]/10 via-surface to-[#264baa]/5 p-5 sm:p-6 rounded-2xl border-2 border-[#264baa]/40 shadow-md space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#264baa]/20 pb-3.5">
                      <div>
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 bg-[#264baa]/15 text-[#264baa] dark:text-blue-300 rounded-md border border-[#264baa]/25">
                          <span className="flex h-1.5 w-1.5 relative">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#264baa] opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#264baa]"></span>
                          </span>
                          {t("co_van_badge")}
                        </span>
                        <h3 className="text-lg sm:text-xl font-black text-text-primary dark:text-white mt-1.5 flex items-center gap-2">
                          <FiDollarSign className="text-[#264baa] dark:text-blue-400" /> {t("co_van_title")}
                        </h3>
                      </div>
                      <span className="text-xs font-bold text-[#264baa] dark:text-blue-300 bg-[#264baa]/10 px-3 py-1.5 rounded-lg border border-[#264baa]/30 shadow-sm">
                        {t("co_van_fees_note")}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                      <div className="bg-surface p-3.5 rounded-xl border border-border flex justify-between items-center">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_beneficiary_name")}</span>
                          <span className="font-bold text-text-primary dark:text-white text-sm">
                            {iciciVanDetails?.beneficiary_name || "SolarKits Technologies Pvt Ltd"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(iciciVanDetails?.beneficiary_name || "SolarKits Technologies Pvt Ltd", "name")}
                          className="p-1.5 text-text-secondary hover:text-[#264baa] rounded-lg hover:bg-surface-hover transition-colors"
                          title={t("co_beneficiary_name")}
                        >
                          {copiedField === "name" ? <FiCheck className="text-emerald-500" /> : <FiCopy />}
                        </button>
                      </div>

                      <div className="bg-surface p-3.5 rounded-xl border border-border flex justify-between items-center">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_bank_branch")}</span>
                          <span className="font-bold text-text-primary dark:text-white text-sm">
                            {iciciVanDetails?.bank_name || "ICICI Bank"}, {iciciVanDetails?.branch_name || "CMS Branch, Mumbai"}
                          </span>
                        </div>
                      </div>

                      <div className="bg-[#264baa]/10 dark:bg-[#264baa]/20 p-4 rounded-xl border-2 border-[#264baa]/50 flex justify-between items-center shadow-sm md:col-span-2">
                        <div>
                          <span className="text-[#264baa] dark:text-blue-300 block text-[11px] font-extrabold uppercase tracking-wide">
                            {t("co_unique_van")}
                          </span>
                          <span className="font-mono font-black text-[#264baa] dark:text-blue-200 text-lg tracking-wider">
                            {iciciVanDetails?.virtual_account_number || `SLRK${(user?.whatsapp || user?.mobile || '7777939842').slice(-10)}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(iciciVanDetails?.virtual_account_number || `SLRK${(user?.whatsapp || user?.mobile || '7777939842').slice(-10)}`, "van")}
                          className="px-3 py-2 bg-[#264baa] hover:bg-[#1f3f91] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-md shadow-[#264baa]/30 transition-all active:scale-95"
                        >
                          {copiedField === "van" ? <FiCheck /> : <FiCopy />}
                          <span>{copiedField === "van" ? t("co_copied") : t("co_copy_van")}</span>
                        </button>
                      </div>

                      <div className="bg-surface p-3.5 rounded-xl border border-border flex justify-between items-center md:col-span-2">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_ifsc_code")}</span>
                          <span className="font-mono font-black text-text-primary dark:text-white text-base">
                            {iciciVanDetails?.ifsc_code || "ICIC0000104"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(iciciVanDetails?.ifsc_code || "ICIC0000104", "ifsc")}
                          className="p-1.5 text-text-secondary hover:text-[#264baa] rounded-lg hover:bg-surface-hover transition-colors"
                          title={t("co_ifsc_code")}
                        >
                          {copiedField === "ifsc" ? <FiCheck className="text-emerald-500" /> : <FiCopy />}
                        </button>
                      </div>
                    </div>

                    {/* Real-time SSE Listening Notice */}
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-3 text-xs text-emerald-800 dark:text-emerald-300">
                      <span className="flex h-2.5 w-2.5 relative shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600"></span>
                      </span>
                      <span>
                        {t("co_van_listener_note", { amt: calculatedDiscounts.finalTotal.toLocaleString("en-IN") })}
                      </span>
                    </div>
                  </div>
                )}

                {/* Offline Company Bank Transfer Details Card */}
                {(effectivePaymentMode === "offline" || (effectivePaymentMode === "both" && selectedPaymentMethod === "offline")) && (
                  <div className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                      <div>
                        <h3 className="text-lg font-black text-text-primary dark:text-white flex items-center gap-2">
                          <FiUploadCloud className="text-primary" /> {t("co_escrow_title")}
                        </h3>
                        <p className="text-xs text-text-secondary mt-0.5">
                          {t("co_escrow_sub")}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3 py-1 rounded-lg border border-amber-500/20">
                        {t("co_accounts_verif_req")}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                      <div className="bg-surface-hover p-3.5 rounded-xl border border-border flex justify-between items-center">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_acc_holder_label")}</span>
                          <span className="font-bold text-text-primary dark:text-white text-sm">{bankDetails.account_name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(bankDetails.account_name, "acc_name")}
                          className="p-1.5 text-text-secondary hover:text-primary rounded-lg transition-colors"
                        >
                          {copiedField === "acc_name" ? <FiCheck className="text-emerald-500" /> : <FiCopy />}
                        </button>
                      </div>

                      {bankDetails.bank_name ? (
                        <div className="bg-surface-hover p-3.5 rounded-xl border border-border flex justify-between items-center">
                          <div>
                            <span className="text-text-muted block text-[11px] font-medium">{t("co_bank_name_label")}</span>
                            <span className="font-bold text-text-primary dark:text-white text-sm">{bankDetails.bank_name}</span>
                          </div>
                        </div>
                      ) : null}

                      <div className="bg-surface-hover p-3.5 rounded-xl border border-border flex justify-between items-center">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_acc_number_label")}</span>
                          <span className="font-mono font-black text-text-primary dark:text-white text-base">
                            {bankDetails.account_number}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(bankDetails.account_number, "acc_no")}
                          className="p-1.5 text-text-secondary hover:text-primary rounded-lg transition-colors"
                        >
                          {copiedField === "acc_no" ? <FiCheck className="text-emerald-500" /> : <FiCopy />}
                        </button>
                      </div>

                      <div className="bg-surface-hover p-3.5 rounded-xl border border-border flex justify-between items-center">
                        <div>
                          <span className="text-text-muted block text-[11px] font-medium">{t("co_ifsc_code")}</span>
                          <span className="font-mono font-black text-text-primary dark:text-white text-base">
                            {bankDetails.ifsc_code}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(bankDetails.ifsc_code, "ifsc_offline")}
                          className="p-1.5 text-text-secondary hover:text-primary rounded-lg transition-colors"
                        >
                          {copiedField === "ifsc_offline" ? <FiCheck className="text-emerald-500" /> : <FiCopy />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Checkout Submission Form */}
              <form onSubmit={handleSubmitOfflineOrder} noValidate className="space-y-6">
                {/* Step 1: Delivery & Installation Site Address */}
                <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4">
                  <div className="border-b border-border pb-3 flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-black text-text-primary dark:text-white flex items-center gap-2">
                        <FiMapPin className="text-primary" /> {t("co_step1_title")}
                      </h3>
                      <p className="text-xs text-text-secondary mt-0.5">
                        {t("co_step1_sub")}
                      </p>
                    </div>
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 bg-primary/10 text-primary rounded-md">
                      {t("co_required_badge")}
                    </span>
                  </div>

                  <div className="space-y-4">
                    {/* ── Module 1.1: Fulfillment Modes Selection ── */}
                    <div className="space-y-3 pb-3 border-b border-border">
                      <label className="block text-xs font-black uppercase tracking-wider text-text-secondary">
                        {t("co_select_fulfillment")} <span className="text-red-500">*</span>
                      </label>
                      {/* Loose Qty Order: Show EPC's Own Profile Warehouse Card ONLY when Warehouse mode is selected */}
                      {fulfillmentMode === "epc_warehouse" && (isLooseCheckout ? (
                        <div className="space-y-2.5">
                          {epcWarehousesLoading ? (
                            <div className="p-3.5 rounded-xl border border-border bg-surface-hover/50 text-xs text-text-secondary font-semibold">
                              Loading warehouses from your EPC profile...
                            </div>
                          ) : stateMatchedEpcWarehouses.length > 0 ? (() => {
                            const activeEpcWh =
                              stateMatchedEpcWarehouses.find((w) => String(w._id || w.id) === String(selectedEpcWarehouseId)) ||
                              stateMatchedEpcWarehouses[0];
                            return (
                              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="text-xs">
                                    <span className="font-bold text-blue-900 dark:text-blue-200 block">
                                      {t("co_wh_profile_title")}
                                    </span>
                                    <span className="text-[11px] text-blue-700 dark:text-blue-300 block mt-0.5">
                                      {activeEpcWh.warehouse_name}
                                      {activeEpcWh.city ? ` • ${activeEpcWh.city}` : ""}
                                      {activeEpcWh.pincode ? ` - ${activeEpcWh.pincode}` : ""}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-900 dark:text-blue-200 text-xs font-bold">
                                      {activeEpcWh.state_name || activeLooseStateName || "Profile"}
                                    </span>
                                    {activeEpcWh.status === "pending_approval" && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        Pending Approval
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {stateMatchedEpcWarehouses.length > 1 && (
                                  <div className="pt-1">
                                    <select
                                      value={selectedEpcWarehouseId}
                                      onChange={(e) => setSelectedEpcWarehouseId(e.target.value)}
                                      className="w-full px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-surface text-xs font-semibold text-text-primary"
                                    >
                                      {stateMatchedEpcWarehouses.map((w) => (
                                        <option key={w._id || w.id} value={w._id || w.id}>
                                          {w.warehouse_name} ({w.city}{w.pincode ? ` - ${w.pincode}` : ""}) {w.is_default ? "★ Default" : ""}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                                <div className="text-[11px] text-blue-800 dark:text-blue-200 pt-1.5 border-t border-blue-200/60 dark:border-blue-800/60 flex flex-wrap gap-x-3 gap-y-0.5">
                                  {activeEpcWh.contact_person && (
                                    <span><strong>{t("co_wh_manager")}</strong> {activeEpcWh.contact_person}</span>
                                  )}
                                  {activeEpcWh.mobile && <span>• {activeEpcWh.mobile}</span>}
                                  {activeEpcWh.gstin && <span>• GSTIN: {activeEpcWh.gstin}</span>}
                                  {activeEpcWh.full_address && <span className="w-full opacity-90">{activeEpcWh.full_address}</span>}
                                </div>
                              </div>
                            );
                          })() : (
                            <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs">
                                  <span className="font-black text-amber-900 dark:text-amber-200 block">
                                    No Warehouse Added in Your EPC Profile{activeLooseStateName ? ` (${activeLooseStateName})` : ""}
                                  </span>
                                  <span className="text-[11px] text-amber-800 dark:text-amber-300 block mt-0.5">
                                    Loose quantity procurement uses your EPC profile warehouse for own-state delivery. Please add a warehouse in your profile first.
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => navigate("/profile?tab=epc_warehouses")}
                                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black cursor-pointer shrink-0"
                                >
                                  Add Warehouse in Profile →
                                </button>
                              </div>
                            </div>
                          )}

                          {looseEligibility && !looseEligibility.is_requested_state_allowed && (
                            <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 font-bold flex flex-wrap items-center justify-between gap-2">
                              <span>Own-state GST verification is required for {activeLooseStateName || "this state"} loose orders.</span>
                              <button
                                type="button"
                                onClick={() => navigate("/profile")}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black cursor-pointer"
                              >
                                Onboard State in Profile →
                              </button>
                            </div>
                          )}
                        </div>
                      ) : servingWarehouses.length > 0 && (() => {
                        const activeWh = servingWarehouses.find((w) => String(w.warehouse_id || w._id || w.id || w.warehouse_code) === String(selectedWarehouseId)) || servingWarehouses[0];
                        return (
                          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-1.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="text-xs">
                                <span className="font-bold text-blue-900 dark:text-blue-200 block">
                                  {t("co_wh_profile_title")} 🔒
                                </span>
                                <span className="text-[11px] text-blue-700 dark:text-blue-300">
                                  {activeWh ? `${activeWh.warehouse_code || ""} ${activeWh.warehouse_name || ""}` : t("co_wh_profile_sub")}
                                </span>
                              </div>
                              <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-900 dark:text-blue-200 text-xs font-bold">
                                {activeWh?.warehouse_code || activeWh?.warehouse_name} {activeWh?.state_name ? `(${activeWh.state_name})` : ""}
                              </span>
                            </div>
                            {activeWh && (activeWh.manager_name || activeWh.manager_phone) && (
                              <div className="text-[11px] text-blue-800 dark:text-blue-200 pt-1 border-t border-blue-200/60 dark:border-blue-800/60">
                                <strong>{t("co_wh_manager")}</strong> {activeWh.manager_name || "—"} {activeWh.manager_phone ? `• ${activeWh.manager_phone}` : ""} {activeWh.address ? `• ${activeWh.address}` : ""}
                              </div>
                            )}
                          </div>
                        );
                      })())}
                      {fulfillmentMode === "epc_warehouse" && !isLooseCheckout && (
                        <EpcStateWarehouseSelector
                          statesList={epcStatesList}
                          selectedStateId={epcDeliveryStateId || selectedState?.id || selectedState?._id || ""}
                          onStateChange={(sid) => setEpcDeliveryStateId(sid)}
                          cartItems={checkoutItems || cart || []}
                          pricingSnapshot={{ grand_total: calculatedDiscounts?.finalTotal || 0 }}
                          approvalId={approvalIdParam}
                          onValidationResult={(res) => setEpcWarehouseValidation(res)}
                        />
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Mode 1: Direct Site Address / Pincode Delivery */}
                        <div
                          onClick={() => setFulfillmentMode("direct_site")}
                          className={`p-4 rounded-2xl border-2 transition-all cursor-pointer relative flex flex-col justify-between ${fulfillmentMode === "direct_site"
                            ? "border-primary bg-primary/5 shadow-md ring-2 ring-primary/20"
                            : "border-border bg-surface hover:border-primary/50"
                            }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-2xl">🚚</span>
                              <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${fulfillmentMode === "direct_site" ? "border-primary bg-primary text-white" : "border-border"
                                }`}>
                                {fulfillmentMode === "direct_site" && <FiCheck size={10} />}
                              </span>
                            </div>
                            <h4 className="font-extrabold text-sm text-text-primary">{t("co_mode_direct_title")}</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              {t("co_mode_direct_desc")}
                            </p>
                          </div>
                          <div className="mt-3 pt-2 border-t border-border/60 text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                            <FiCheckCircle /> {t("co_mode_direct_badge")}
                          </div>
                        </div>

                        {/* Mode 2: EPC Warehouse / Self Warehouse */}
                        <div
                          onClick={() => setFulfillmentMode("epc_warehouse")}
                          className={`p-4 rounded-2xl border-2 transition-all cursor-pointer relative flex flex-col justify-between ${fulfillmentMode === "epc_warehouse"
                            ? "border-primary bg-primary/5 shadow-md ring-2 ring-primary/20"
                            : "border-border bg-surface hover:border-primary/50"
                            }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-2xl">🏭</span>
                              <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${fulfillmentMode === "epc_warehouse" ? "border-primary bg-primary text-white" : "border-border"
                                }`}>
                                {fulfillmentMode === "epc_warehouse" && <FiCheck size={10} />}
                              </span>
                            </div>
                            <h4 className="font-extrabold text-sm text-text-primary">{t("co_mode_wh_title")}</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              {t("co_mode_wh_desc")}
                            </p>
                          </div>
                          <div className="mt-3 pt-2 border-t border-border/60 text-[10px] text-text-muted">
                            {t("co_mode_wh_badge")}
                          </div>
                        </div>
                      </div>

                      {/* Capacity Warning Banner if EPC Warehouse is full */}
                      {fulfillmentMode === "epc_warehouse" && capacityResult?.allowed === false && (
                        <div className="p-3 bg-amber-500/10 border-2 border-amber-500/30 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2 animate-in fade-in duration-200">
                          <FiAlertTriangle className="text-amber-600 text-base shrink-0 mt-0.5" />
                          <div>
                            <strong className="block font-bold">{t("co_wh_capacity_warn_title")}</strong>
                            <span>
                              {capacityResult?.reason || t("co_wh_capacity_warn_desc")}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Order Load Metrics Pill */}
                      <div className="bg-surface-hover/60 p-2.5 rounded-xl border border-border flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-text-muted font-medium">{t("co_order_load_metrics")}</span>
                        <div className="flex items-center gap-3 font-semibold text-text-primary">
                          <span>📦 <strong>{orderLoadMetrics.total_kits}</strong> {t("pkc_stat_total_kits")}</span>
                          <span>⚡ <strong>{orderLoadMetrics.total_kw.toFixed(1)}</strong> kW</span>
                          <span>⚖️ <strong>{orderLoadMetrics.total_weight_kg.toFixed(0)}</strong> {t("co_payload_label")}</span>
                        </div>
                      </div>
                    </div>

                    {fulfillmentMode === "direct_site" && (
                      <>
                    <div>
                      <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                        {t("co_site_street_label")} <span className="text-red-500">*</span>
                      </label>
                      <CustomInput
                        placeholder={t("co_site_street_placeholder")}
                        value={deliveryAddress.line}
                        onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, line: e.target.value }))}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                          {t("co_state_label")}
                        </label>
                        {isLooseCheckout && activeLooseStateName ? (
                          <select
                            value={activeLooseStateName}
                            onChange={() => {}}
                            className="w-full px-3 py-2.5 rounded-xl border border-border bg-surface-hover/60 text-text-primary text-xs font-bold outline-none cursor-not-allowed"
                            disabled
                            title="Loose order delivery is restricted to the state selected when adding to cart."
                          >
                            <option value={activeLooseStateName}>
                              {activeLooseStateName}
                              {looseCartState?.gstin ? ` (GST: ${looseCartState.gstin})` : ""}
                            </option>
                          </select>
                        ) : (
                          <CustomInput
                            placeholder="e.g. Gujarat"
                            value={deliveryAddress.state_name}
                            onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, state_name: e.target.value }))}
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                          {t("co_district_city_label")} {isLooseCheckout ? <span className="text-red-500">*</span> : null}
                        </label>
                        {isLooseCheckout && (looseDistrictsLoading || looseStateDistricts.length > 0) ? (
                          <select
                            value={deliveryAddress.district_name || ""}
                            onChange={(e) => {
                              setDeliveryAddress((prev) => ({
                                ...prev,
                                district_name: e.target.value,
                                pincode: "",
                              }));
                            }}
                            disabled={looseDistrictsLoading}
                            required
                            className="w-full px-3 py-2.5 rounded-xl border border-border bg-surface text-text-primary text-xs font-bold outline-none focus:border-primary"
                          >
                            <option value="">
                              {looseDistrictsLoading
                                ? "Loading districts..."
                                : `Select District in ${activeLooseStateName || "State"}`}
                            </option>
                            {looseStateDistricts.map((d) => (
                              <option key={d._id || d.id || d.name} value={d.name}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <CustomInput
                            placeholder="e.g. Ahmedabad"
                            value={deliveryAddress.district_name}
                            onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, district_name: e.target.value }))}
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                          {t("co_delivery_pin_label")} <span className="text-red-500">*</span>
                        </label>
                        <DistrictPincodeSelect
                          value={deliveryAddress.pincode}
                          onChange={(pin) => setDeliveryAddress((prev) => ({ ...prev, pincode: pin }))}
                          districtId={
                            isLooseCheckout
                              ? (selectedLooseDistrictObj?._id || selectedLooseDistrictObj?.id || null)
                              : checkoutDistrictId
                          }
                          districtName={deliveryAddress.district_name || selectedDistrict?.name || ""}
                          stateId={isLooseCheckout ? (activeLooseStateId || null) : checkoutStateId}
                          stateName={isLooseCheckout ? activeLooseStateName : (deliveryAddress.state_name || selectedState?.name || "")}
                          warehouseId={isLooseCheckout ? null : (selectedWarehouseId || null)}
                          orderType={null}
                          onPincodesLoaded={handleDistrictPincodesLoaded}
                          error={pincodeValidationError}
                          required
                        />
                        {pincodeValidationError && (
                          <p className="text-[11px] font-bold text-red-600 mt-1">{pincodeValidationError}</p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                          {t("co_contact_person_label")}
                        </label>
                        <CustomInput
                          placeholder={t("co_contact_person_placeholder")}
                          value={deliveryAddress.contact_name}
                          onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, contact_name: e.target.value }))}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                          {t("co_contact_phone_label")} <span className="text-red-500">*</span>
                        </label>
                        <CustomInput
                          placeholder="e.g. 7777939842"
                          value={deliveryAddress.contact_phone}
                          onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, contact_phone: e.target.value }))}
                          required
                        />
                      </div>
                    </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Step 2: Payment Receipt Upload & UTR Submission Form */}
                <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-5">
                  <div className="border-b border-border pb-3">
                    <h3 className="text-lg font-black text-text-primary dark:text-white flex items-center gap-2">
                      <FiUploadCloud className="text-primary" /> {isTrialOrder ? t("co_step2_trial_title") : t("co_step2_milestone_title")}
                    </h3>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {isTrialOrder ? t("co_step2_trial_sub") : t("co_step2_milestone_sub")}
                    </p>
                  </div>

                  {/* ── Payment Policy Card: Trial Kit (100% Full) vs Milestone Breakdown ── */}
                  {isTrialOrder ? (
                    <div className="bg-gradient-to-br from-emerald-500/10 via-surface to-amber-500/10 p-4 sm:p-5 rounded-2xl border border-emerald-500/30 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 rounded-md border border-emerald-500/30 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            {t("co_trial_policy_badge")}
                          </span>
                        </div>
                        <span className="text-xs font-bold text-text-secondary bg-surface px-3 py-1 rounded-lg border border-border">
                          {t("co_total_order_val")} <strong className="text-text-primary dark:text-white">₹{milestoneBreakdown.totalAmount.toLocaleString("en-IN")}</strong>
                        </span>
                      </div>

                      <div className="p-4 rounded-xl bg-surface border border-emerald-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-extrabold text-text-primary dark:text-white flex items-center gap-1.5">
                            <span className="text-emerald-600 dark:text-emerald-400">✓</span> {t("co_single_full_title")}
                          </h4>
                          <p className="text-xs text-text-secondary mt-1 max-w-xl">
                            {t("co_single_full_desc")}
                          </p>
                        </div>
                        <div className="text-right shrink-0 bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 rounded-xl">
                          <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300 block">{t("co_payable_today")}</span>
                          <span className="text-base font-black text-emerald-800 dark:text-emerald-200">
                            ₹{milestoneBreakdown.totalAmount.toLocaleString("en-IN")}
                          </span>
                          <span className="text-[10px] text-text-muted block">{t("co_zero_balance_later")}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-gradient-to-br from-amber-500/10 via-surface to-blue-500/10 p-4 sm:p-5 rounded-2xl border border-amber-500/30 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-md">
                            {t("co_milestone_policy_badge")}
                          </span>
                          <h4 className="text-sm font-black text-text-primary dark:text-white mt-1">
                            {milestoneConfig?.rule_name || t("co_milestone_schedule_default")}
                          </h4>
                        </div>
                        <span className="text-xs font-bold text-text-secondary bg-surface px-2.5 py-1 rounded-lg border border-border">
                          {t("co_total_order_val")} <strong className="text-text-primary dark:text-white">₹{milestoneBreakdown.totalAmount.toLocaleString("en-IN")}</strong>
                        </span>
                      </div>

                      {/* Milestone Stepper */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        {/* Milestone 1 (Advance) */}
                        <div className="p-3.5 rounded-xl border-2 transition-all bg-amber-500/10 border-amber-500 ring-2 ring-amber-500/20 shadow-sm">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="font-extrabold uppercase tracking-wider text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                              {milestoneBreakdown.m1Title} ({milestoneBreakdown.m1Pct}%)
                            </span>
                            <span className="font-black text-amber-800 dark:text-amber-200 text-sm">
                              ₹{milestoneBreakdown.advanceAmount.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <p className="text-[11px] text-text-secondary leading-relaxed">
                            {milestoneBreakdown.m1Desc}
                          </p>
                          <div className="mt-2 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                            {t("co_status_due_now")}
                          </div>
                        </div>

                        {/* Milestone 2 (Before Dispatch — Strictly locked until order reaches Ready for Dispatch) */}
                        <div className="relative select-none pointer-events-none">
                          <div className="p-3.5 rounded-xl border transition-all bg-surface border-border blur-[2.5px] opacity-55">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="font-extrabold uppercase tracking-wider text-[11px] text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                {milestoneBreakdown.m2Title} ({milestoneBreakdown.m2Pct}%)
                              </span>
                              <span className="font-black text-blue-800 dark:text-blue-200 text-sm">
                                ₹{milestoneBreakdown.remainingAmount.toLocaleString("en-IN")}
                              </span>
                            </div>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              {milestoneBreakdown.m2Desc}
                            </p>
                            <div className="mt-2 text-[10px] font-bold text-blue-700 dark:text-blue-400">
                              {t("co_status_due_dispatch")}
                            </div>
                          </div>
                          <div className="absolute inset-0 flex items-center justify-center">
                            <span className="px-3 py-1.5 rounded-full bg-slate-900/85 text-white text-[11px] font-bold shadow-md flex items-center gap-1.5">
                              <FiLock size={12} className="text-amber-400 shrink-0" />
                              {t("co_unlocks_2nd_payment")}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Milestone Checkout Payment Policy Summary (2nd Payment Locked Until Dispatch) */}
                      <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row gap-3">
                        <div className="flex-1 flex items-center gap-2.5 p-3 rounded-xl border border-amber-500 bg-amber-500/5 font-bold text-amber-900 dark:text-amber-200">
                          <span className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                            <FiCheck size={10} />
                          </span>
                          <div className="text-xs">
                            <span className="block font-bold">{t("co_pay_adv_now", { pct: milestoneBreakdown.m1Pct, amt: milestoneBreakdown.advanceAmount.toLocaleString("en-IN") })}</span>
                            <span className="text-[10px] font-normal opacity-80">{t("co_pay_adv_now_sub")}</span>
                          </div>
                        </div>

                        <div
                          aria-disabled="true"
                          className="flex-1 flex items-center gap-2.5 p-3 rounded-xl border border-border bg-surface-hover/70 text-text-muted cursor-not-allowed opacity-80 select-none"
                          title={t("co_2nd_pay_locked_title")}
                        >
                          <FiLock size={15} className="text-amber-500 shrink-0" />
                          <div className="text-xs">
                            <span className="block font-bold text-text-secondary">
                              {t("co_2nd_pay_locked", { pct: milestoneBreakdown.m2Pct, amt: milestoneBreakdown.remainingAmount.toLocaleString("en-IN") })}
                            </span>
                            <span className="text-[10px] font-normal opacity-85">
                              {t("co_2nd_pay_locked_sub")}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                        {t("co_utr_label")} <span className="text-red-500">*</span>
                      </label>
                      <CustomInput
                        placeholder={t("co_utr_placeholder")}
                        value={utrNumber}
                        maxLength={22}
                        onChange={(e) => setUtrNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                        required
                        className={`font-mono uppercase font-bold ${utrValidationError ? "border-red-500" : ""}`}
                      />
                      {utrValidationError && (
                        <p className="text-[11px] font-bold text-red-600 mt-1">{utrValidationError}</p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-bold text-text-primary dark:text-white">
                          {t("co_amount_paid_label")} <span className="text-red-500">*</span>
                        </label>
                        <span className="text-[10px] text-text-muted font-bold flex items-center gap-1">
                          {t("co_amount_locked_badge")}
                        </span>
                      </div>
                      <CustomInput
                        type="number"
                        placeholder={t("co_total_order_val")}
                        value={amountPaid}
                        readOnly
                        className="font-bold font-mono"
                      />
                      <p className="text-[10px] text-text-secondary mt-1">
                        {isTrialOrder
                          ? t("co_amount_trial_note")
                          : t("co_amount_milestone_note", { m1: milestoneBreakdown.m1Pct, m2: milestoneBreakdown.m2Pct })}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                        {t("co_payment_date_label")} <span className="text-red-500">*</span>
                      </label>
                      <CustomInput
                        type="date"
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-text-primary dark:text-white mb-1.5">
                        {t("co_sender_bank_label")}
                      </label>
                      <CustomInput
                        placeholder={t("co_sender_bank_placeholder")}
                        value={senderBankName}
                        onChange={(e) => setSenderBankName(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Receipt Upload Box */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-text-primary dark:text-white">
                      {t("co_upload_receipt_label")} <span className="text-red-500">*</span>
                    </label>

                    <div className="border-2 border-dashed border-border hover:border-primary rounded-2xl p-5 text-center transition-colors bg-surface-hover cursor-pointer relative">
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={handleFileChange}
                        required={!receiptFile}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      {receiptPreview ? (
                        <div className="space-y-2">
                          <img src={receiptPreview} alt="Receipt preview" className="max-h-36 mx-auto rounded-lg object-contain border border-border" />
                          <p className="text-xs font-bold text-primary">{receiptFile?.name}</p>
                          <p className="text-[11px] text-text-muted">{t("co_click_change_receipt")}</p>
                        </div>
                      ) : receiptFile ? (
                        <div className="flex items-center justify-center gap-2 text-primary font-bold text-sm">
                          <FiFileText size={24} />
                          <span>{t("co_receipt_ready", { name: receiptFile.name })}</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <FiUploadCloud size={32} className="mx-auto text-primary" />
                          <p className="text-xs font-bold text-text-primary dark:text-white">
                            {t("co_drop_receipt_prefix")} <span className="text-primary underline">{t("co_browse")}</span>
                          </p>
                          <p className="text-[11px] text-text-muted">{t("co_receipt_formats")}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {submitError && (
                    <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 font-semibold">
                      <FiAlertTriangle className="shrink-0 mt-0.5" size={15} />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    className="py-4 shadow-lg font-black text-base"
                  >
                    {t("co_submit_payment_btn")}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Right Column: Totals Summary & Coupon */}
        <div className="space-y-6">
          <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4">
            <h3 className="text-lg font-black text-text-primary dark:text-white border-b border-border pb-3">
              {t("co_pricing_summary_title")}
            </h3>

            {/* Items in this order */}
            <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1 divide-y divide-border/60 border-b border-border pb-3">
              {checkoutItems.map((item) => (
                <div key={item.cartItemId || item.id} className="pt-2 first:pt-0 flex items-center justify-between text-xs">
                  <div className="flex-1 pr-2">
                    <p className="font-bold text-text-primary dark:text-white truncate">{item.kitName || item.title || "Solar Kit"}</p>
                    <p className="text-[11px] text-text-muted font-medium">
                      {item.qty} {item.qty === 1 ? t("kc_kit_singular", { count: item.qty }) : t("kc_kit_plural", { count: item.qty })} × ₹{Number(item.ourPrice || 0).toLocaleString("en-IN")} {t("kc_per_kit")}
                    </p>
                  </div>
                  <span className="font-black text-text-primary dark:text-white">
                    ₹{(Number(item.qty || 1) * Number(item.ourPrice || 0)).toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2 text-sm border-b border-border pb-3">
              <div className="flex justify-between text-text-secondary">
                <span>{t("co_base_subtotal")}</span>
                <span className="font-semibold text-text-primary dark:text-white">
                  ₹{(calculatedDiscounts.baseSubtotalExclGst || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{t("pkc_gst_row", { rate: calculatedDiscounts.gstRate })}</span>
                <span className="font-semibold text-text-primary dark:text-white">
                  +₹{(calculatedDiscounts.computedGst || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary border-t border-border pt-2">
                <span>{t("co_subtotal_incl_gst")}</span>
                <span className="font-black text-text-primary dark:text-white">
                  ₹{(subtotal || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{t("co_total_capacity")}</span>
                <span className="font-bold text-text-primary dark:text-white">{totalCapacityKW} KW</span>
              </div>

              {calculatedDiscounts.discountAmount > 0 && (
                <div className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl border border-emerald-500/20 space-y-1.5 mt-2">
                  <div className="text-xs font-bold flex items-center gap-1">
                    <FiAward /> {t("co_applied_discounts")}
                  </div>
                  {calculatedDiscounts.offersApplied.map((offerStr, idx) => (
                    <div key={idx} className="flex justify-between text-xs">
                      <span>{offerStr.split(":")[0]}</span>
                      <span className="font-bold">{offerStr.split(":")[1]}</span>
                    </div>
                  ))}
                </div>
              )}
              {calculatedDiscounts.totalDeliveryFreight > 0 && (
                <div className="flex justify-between text-text-secondary text-emerald-600 dark:text-emerald-400 font-bold border-t border-dashed border-border pt-2">
                  <span>{t("pkc_delivery_charge")}:</span>
                  <span>+₹{calculatedDiscounts.totalDeliveryFreight.toLocaleString("en-IN")}</span>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-border">
              <div className="flex justify-between items-baseline">
                <span className="text-xs text-text-secondary">{t("co_total_order_val")}</span>
                <span className="text-sm font-bold text-text-primary dark:text-white">
                  ₹{calculatedDiscounts.finalTotal.toLocaleString("en-IN")}
                </span>
              </div>
              {isTrialOrder ? (
                <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/20 space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-emerald-800 dark:text-emerald-300">
                      {t("co_trial_plan_label")}
                    </span>
                    <span className="font-black text-emerald-800 dark:text-emerald-300 text-xs uppercase">
                      {t("co_trial_plan_val")}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-text-secondary pt-1 border-t border-emerald-500/10">
                    <span>{t("co_balance_dispatch_label")}</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{t("co_zero_inr")}</span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-amber-500/10 rounded-xl border border-amber-500/20 space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-200">
                      {t("co_m1_adv_due_now", { pct: milestoneBreakdown.m1Pct })}
                    </span>
                    <span className="font-black text-amber-800 dark:text-amber-200 text-sm">
                      ₹{milestoneBreakdown.advanceAmount.toLocaleString("en-IN")}
                    </span>
                  </div>
                  {milestoneBreakdown.remainingAmount > 0 && (
                    <div className="flex justify-between items-center text-[11px] text-text-secondary pt-1 border-t border-amber-500/10">
                      <span>{t("co_m2_before_dispatch", { pct: milestoneBreakdown.m2Pct })}</span>
                      <span className="font-bold text-text-primary dark:text-white">
                        ₹{milestoneBreakdown.remainingAmount.toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1">
                <span className="font-black text-text-primary dark:text-white">{t("co_amount_due_today")}</span>
                <span className="text-2xl font-black text-primary">
                  ₹{(isTrialOrder ? calculatedDiscounts.finalTotal : milestoneBreakdown.advanceAmount).toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>

          {/* Prominent Coupon Code & Live Available Coupons Card (disabled on Trial Kit orders) */}
          {isTrialOrder ? (
            <div className="bg-surface px-4 py-3 rounded-2xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                <FiTag size={14} className="shrink-0" />
                <span>{t("pkc_coupons_trial_na")}</span>
              </div>
            </div>
          ) : (
            <div className="bg-surface px-5 py-4 rounded-2xl border-2 border-dashed border-primary/40 bg-primary/[0.03] shadow-sm space-y-2.5">
              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
                {t("co_one_coupon_note")}
              </div>
              {appliedCoupon ? (
                /* Applied state — always visible when active with Change & Revert options */
                <div className="space-y-2.5">
                  {scratchCongrats && (
                    <div className="p-3 rounded-xl bg-gradient-to-r from-blue-900 via-indigo-900 to-orange-600 text-white text-xs shadow-sm flex items-center justify-between gap-2">
                      <div>
                        <div className="font-black text-sm">
                          {t("co_scratch_congrats_title", { amt: Number(scratchCongrats.discount_amount || 0).toLocaleString("en-IN") })}
                        </div>
                        <div className="text-blue-100 text-[11px]">
                          {t("co_scratch_congrats_sub", { name: scratchCongrats.offer_name, code: scratchCongrats.coupon_code })}
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm">
                      <FiTag className="text-emerald-600" />
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono">{appliedCoupon.coupon_code}</span>
                      <span className="text-emerald-600 text-xs font-semibold">{t("co_coupon_applied")}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { handleRemoveCoupon(); }}
                        className="px-2.5 py-1 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold cursor-pointer"
                      >
                        {t("co_change_coupon")}
                      </button>
                      <button
                        type="button"
                        onClick={() => { handleRemoveCoupon(); }}
                        className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold cursor-pointer"
                        title={t("co_revert")}
                      >
                        {t("co_revert")}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {(() => {
                    const cartKitIds = new Set(checkoutItems.map((it) => String(it.kit_id || it.id || "")).filter(Boolean));
                    const availCoupons = activeOffers.filter((o) => {
                      if (!["coupon", "welcome_coupon"].includes(o.offer_type) || !o.coupon_code || o.already_used_by_me) return false;
                      if (Array.isArray(o.products_applicable) && o.products_applicable.length > 0) {
                        const allowedSet = new Set(o.products_applicable.map((id) => String(id._id || id)));
                        const hasKitMatch = Array.from(cartKitIds).some((kid) => allowedSet.has(kid));
                        if (!hasKitMatch) return false;
                      }
                      if (o.min_order_qty && Number(totalKitsQuantity || 0) < Number(o.min_order_qty)) {
                        return false;
                      }
                      return true;
                    });
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowCouponInput((v) => !v)}
                          className="flex items-center gap-2 text-sm text-text-primary hover:text-primary transition-colors w-full text-left cursor-pointer"
                        >
                          <FiTag size={15} className="text-primary animate-bounce" />
                          <span className="font-bold">{t("co_apply_promo_btn")}</span>
                          {availCoupons.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 animate-pulse">
                              {t("co_avail_count", { count: availCoupons.length })}
                            </span>
                          )}
                          <span className="ml-auto text-xs text-text-muted">{showCouponInput ? t("co_hide") : t("co_show")}</span>
                        </button>

                        {showCouponInput && (
                          <div className="mt-3 space-y-3">
                            <div className="flex gap-2">
                              <CustomInput
                                placeholder={t("co_coupon_placeholder")}
                                value={couponCodeInput}
                                onChange={(e) => setCouponCodeInput(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleApplyCoupon(); } }}
                                className="flex-1 uppercase font-mono"
                              />
                              <Button onClick={() => handleApplyCoupon()} variant="primary" className="py-2.5 px-4 shadow-sm">
                                {t("co_apply_btn")}
                              </Button>
                            </div>
                            {couponError && (
                              <div className="text-xs text-red-500 font-semibold bg-red-500/10 p-2.5 rounded-lg border border-red-500/20 flex items-center gap-1">
                                <FiAlertTriangle /> {couponError}
                              </div>
                            )}
                            {couponsLoading && availCoupons.length === 0 && (
                              <div className="text-[11px] text-text-muted pt-2 border-t border-border/60">
                                Loading available coupons...
                              </div>
                            )}
                            {!couponsLoading && couponsError && (
                              <div className="text-xs text-red-500 font-semibold bg-red-500/10 p-2.5 rounded-lg border border-red-500/20 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1 min-w-0">
                                  <FiAlertTriangle className="shrink-0" /> {couponsError}
                                </span>
                                <button
                                  type="button"
                                  onClick={refreshActiveOffers}
                                  className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                                >
                                  Retry
                                </button>
                              </div>
                            )}
                            {!couponsLoading && !couponsError && availCoupons.length === 0 && (
                              <div className="text-[11px] text-text-muted pt-2 border-t border-border/60">
                                No coupons available for this order.
                              </div>
                            )}
                            {availCoupons.length > 0 && (
                              <div className="pt-2 border-t border-border/60 space-y-1.5">
                                <div className="text-[11px] font-bold text-text-secondary uppercase tracking-wider">
                                  {t("co_avail_coupons_heading")}
                                </div>
                                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                  {[...availCoupons]
                                    .sort((a, b) => Number(Boolean(b.is_personal_epc_offer || b.offer_type === "welcome_coupon")) - Number(Boolean(a.is_personal_epc_offer || a.offer_type === "welcome_coupon")))
                                    .map((cpn) => {
                                      const isHighlighted = cpn.is_personal_epc_offer || cpn.offer_type === "welcome_coupon";
                                      return (
                                        <div
                                          key={cpn._id || cpn.coupon_code}
                                          className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl transition ${isHighlighted
                                            ? "bg-amber-500/10 border-2 border-amber-500 shadow-sm ring-1 ring-amber-400/40"
                                            : "bg-surface border border-border hover:border-primary/60"
                                            }`}
                                        >
                                          <div className="min-w-0">
                                            {cpn.is_personal_epc_offer && (
                                              <span className="inline-block mb-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-amber-500 text-white animate-pulse">
                                                {t("co_special_coupon_tag")}
                                              </span>
                                            )}
                                            {cpn.offer_type === "welcome_coupon" && !cpn.is_personal_epc_offer && (
                                              <span className="inline-block mb-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-emerald-600 text-white animate-pulse">
                                                {t("co_welcome_coupon_tag")}
                                              </span>
                                            )}
                                            <div className="flex items-center gap-2">
                                              <span className="font-mono font-bold text-xs text-primary">{cpn.coupon_code}</span>
                                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                                {cpn.discount_type === "percent"
                                                  ? `${cpn.discount_value}% OFF`
                                                  : cpn.discount_type === "per_kit"
                                                    ? `₹${cpn.discount_value}/Kit OFF`
                                                    : `₹${Number(cpn.discount_value || 0).toLocaleString("en-IN")} OFF`}
                                              </span>
                                            </div>
                                            <div className="text-[11px] text-text-muted truncate">{cpn.offer_name}</div>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setCouponCodeInput(cpn.coupon_code);
                                              handleApplyCoupon(cpn.coupon_code);
                                            }}
                                            className={`px-2.5 py-1.5 rounded-lg text-white text-[11px] font-bold hover:opacity-90 shrink-0 cursor-pointer ${isHighlighted ? "bg-amber-600" : "bg-primary"
                                              }`}
                                          >
                                            {t("co_apply_btn")}
                                          </button>
                                        </div>
                                      );
                                    })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <GstVerificationDialog
        isOpen={showGstDialog}
        onClose={() => {
          setShowGstDialog(false);
          checkGstStatus();
        }}
        stateId={gstStateId}
        onVerified={() => {
          setShowGstDialog(false);
          checkGstStatus();
        }}
      />
    </div>
  );
}
