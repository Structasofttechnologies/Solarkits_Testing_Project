import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { MdMenu, MdSettings, MdLogin, MdLogout } from "react-icons/md";
import { FaWarehouse, FaLock, FaExclamationTriangle } from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";
import { HiUser, HiUserAdd } from "react-icons/hi";
import { FiSun, FiMoon, FiShoppingCart, FiTrash2, FiChevronRight, FiMapPin, FiUsers, FiBriefcase, FiExternalLink, FiBell, FiCheckCircle, FiAlertCircle, FiX, FiArrowUpRight, FiGlobe } from "react-icons/fi";
import { useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "@/features/auth.slice";
import { setAlert } from "@/features/alert.slice";
import {
  setSelectedLocation,
  setPendingLocationChange,
  setShowAuthDialog,
  selectCartTotalItems,
  selectCartGroupedByMilestones,
  removeFromCart,
} from "@/features/slice";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "../i18n/LanguageContext";
import { useEpcTour } from "../context/EpcTourContext";
import { isAnyBlockingOverlayOpen } from "../utils/overlayGuard";
import Button from "./Button";
import IconButton from "./IconButton";
import DropdownWithSearchInput from "./DropdownWithSearchInput";
import PincodeLocationModal from "./PincodeLocationModal";
import useNotificationReminder from "../hooks/useNotificationReminder";
import useSmartAutoRefresh from "../hooks/useSmartAutoRefresh";
import axios from "axios";

export default function Header({ isOpen, setIsOpen, isMobile }) {
  const { toggleTheme, isDark } = useTheme();
  const { language, setLanguage, supportedLanguages, t } = useLanguage();
  const { activeTourId, isLanguagePickerOpen, hasActiveOnboardingModal, isBlockedByOverlay } = useEpcTour();
  const { cart, selectedState, selectedDistrict, selectedPincode, locationSource, locationPopupDismissCount } = useSelector((state) => state.slice);
  const [pincodeModalOpen, setPincodeModalOpen] = useState(false);
  const totalCartItems = useSelector(selectCartTotalItems);
  const milestoneGroups = useSelector(selectCartGroupedByMilestones);
  const { user, isAuthenticated, loading } = useSelector((state) => state.auth_slice);
  const [showPopup, setShowPopup] = useState(false);
  const [showCartDropdown, setShowCartDropdown] = useState(false);
  const [showBellDropdown, setShowBellDropdown] = useState(false);
  const [showBellHover, setShowBellHover] = useState(false);
  const [epcNotifications, setEpcNotifications] = useState({
    suggestions: [],
    notifications: [],
    unread_count: 0,
    is_multi_state_registered: false,
    pending_registered_states: [],
  });
  const [statesList, setStatesList] = useState([]);
  const [districtsList, setDistrictsList] = useState([]);
  const [showLocationWarning, setShowLocationWarning] = useState(false);
  const [profileComp, setProfileComp] = useState(null);
  const [showProfileOfferPopup, setShowProfileOfferPopup] = useState(false);
  const [showWarehouseGuidePopup, setShowWarehouseGuidePopup] = useState(false);
  const [pendingCartApprovalsCount, setPendingCartApprovalsCount] = useState(0);
  const [profileAnchorRect, setProfileAnchorRect] = useState(null);
  const popupRef = useRef(null);
  const cartDropdownRef = useRef(null);
  const bellDropdownRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const prevCartItemsRef = useRef(totalCartItems);
  const lastCartActivityRef = useRef(0);

  // Track active Add-to-Cart / cart quantity changes so post-login popups never interrupt the buyer
  useEffect(() => {
    if (totalCartItems !== prevCartItemsRef.current) {
      if (totalCartItems > prevCartItemsRef.current) {
        lastCartActivityRef.current = Date.now();
      }
      prevCartItemsRef.current = totalCartItems;
    }
  }, [totalCartItems]);

  // Also track active clicks on shopping/ordering CTAs (Add to Cart, Order Trial Kit, Request Quote, Checkout, etc.)
  useEffect(() => {
    const onPointerDown = (e) => {
      const btn = e.target?.closest?.("button, a");
      if (!btn) return;
      const text = String(btn.innerText || btn.getAttribute("aria-label") || "").toLowerCase();
      if (
        text.includes("add to cart") ||
        text.includes("order trial") ||
        text.includes("request po quote") ||
        text.includes("request quote") ||
        text.includes("checkout") ||
        text.includes("place order") ||
        text.includes("reorder") ||
        text.includes("buy now") ||
        text.includes("accept quote") ||
        text.includes("submit token") ||
        text.includes("pay token")
      ) {
        lastCartActivityRef.current = Date.now();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  const isEpcBusyInOrderFlow = () => {
    const path = String(pathnameRef.current || "").toLowerCase();
    const busyPrefixes = [
      "/profile",
      "/cart",
      "/checkout",
      "/request-order",
      "/bulk-cart",
      "/bulk-order-cart",
      "/po-orders",
      "/my-quotes",
      "/trial-kits",
    ];
    if (busyPrefixes.some((prefix) => path.startsWith(prefix))) {
      return true;
    }
    if (
      isLanguagePickerOpen ||
      hasActiveOnboardingModal ||
      Boolean(activeTourId) ||
      isAnyBlockingOverlayOpen() ||
      document.querySelector('[data-active-tour="true"]')
    ) {
      return true;
    }
    // 45-second grace period after any add-to-cart or order CTA interaction
    if (Date.now() - lastCartActivityRef.current < 45000) {
      return true;
    }
    return false;
  };

  const isEpcAdminOrOwner = Boolean(user && (!user.parent_account_id || user.role === "admin" || user.role === "owner"));

  useEffect(() => {
    if (!isAuthenticated || !isEpcAdminOrOwner) {
      setProfileComp(null);
      setShowProfileOfferPopup(false);
      return;
    }
    const API_URL = import.meta.env.VITE_API_URL;
    let cancelled = false;

    const ONE_HOUR_MS = 60 * 60 * 1000;

    const checkProfileAndNotify = async () => {
      try {
        const res = await axios.get(`${API_URL}/india/v1/shop/epc/profile-completion`, { withCredentials: true });
        if (cancelled || !res.data?.success) return;
        const data = res.data.data;
        setProfileComp(data);

        const prefStep = (data.steps_status || []).find((s) => s.step_key === "business_preferences");
        const isPreferencesSubmitted = prefStep ? Boolean(prefStep.completed) : true;
        const shouldNotify =
          isPreferencesSubmitted &&
          !data.is_profile_complete &&
          (data.available_welcome_offers || []).length > 0;

        if (!shouldNotify) {
          setShowProfileOfferPopup(false);
          return;
        }
        const storageKey = `epc_profile_offer_popup_ts_${user?._id || user?.id || "epc"}`;
        const lastShown = Number(localStorage.getItem(storageKey) || 0);
        if (Date.now() - lastShown >= ONE_HOUR_MS && !isEpcBusyInOrderFlow()) {
          localStorage.setItem(storageKey, String(Date.now()));
          setShowProfileOfferPopup(true);
        }
      } catch {
        // silent fail
      }
    };

    checkProfileAndNotify();
    const intervalId = setInterval(checkProfileAndNotify, 5 * 60 * 1000);
    const handlePrefsSubmitted = () => checkProfileAndNotify();
    window.addEventListener("epc:preferences-submitted", handlePrefsSubmitted);
    window.addEventListener("epc-profile-updated", handlePrefsSubmitted);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener("epc:preferences-submitted", handlePrefsSubmitted);
      window.removeEventListener("epc-profile-updated", handlePrefsSubmitted);
    };
  }, [isAuthenticated, isEpcAdminOrOwner, user?._id, user?.id]);

  // 2-minute post-login reminder: prompt EPC Owner/Admin to add state-wise warehouses & assign staff in Profile
  useEffect(() => {
    if (!isAuthenticated || !user || !isEpcAdminOrOwner) {
      setShowWarehouseGuidePopup(false);
      return;
    }
    const uid = user?._id || user?.id || "epc";
    const shownKey = `epc_warehouse_guide_shown_${uid}`;
    const loginTsKey = `epc_login_ts_${uid}`;

    try {
      if (sessionStorage.getItem(shownKey) === "1") return;
      if (!sessionStorage.getItem(loginTsKey)) {
        sessionStorage.setItem(loginTsKey, String(Date.now()));
      }
    } catch {
      // ignore storage errors
    }

    const TWO_MINUTES_MS = 2 * 60 * 1000;
    let loginTs = Date.now();
    try {
      loginTs = Number(sessionStorage.getItem(loginTsKey) || Date.now());
    } catch {
      // ignore
    }
    const remainingMs = Math.max(0, TWO_MINUTES_MS - (Date.now() - loginTs));
    let cancelled = false;
    let timerId = null;

    const tryShowGuide = async () => {
      if (cancelled) return;
      // Defer if EPC is on cart/checkout/order/profile pages, has a modal open, or is actively adding kits to cart
      if (isEpcBusyInOrderFlow()) {
        timerId = setTimeout(tryShowGuide, 10000);
        return;
      }
      try {
        const res = await axios.get(`${apiBase}/india/v1/shop/epc/warehouses`, { withCredentials: true });
        if (cancelled) return;
        const warehouses = res.data?.warehouses || [];
        if (warehouses.length === 0) {
          // Re-check right before displaying in case a modal opened or EPC clicked Add to Cart during the API call
          if (isEpcBusyInOrderFlow()) {
            timerId = setTimeout(tryShowGuide, 10000);
            return;
          }
          try {
            sessionStorage.setItem(shownKey, "1");
          } catch {
            // ignore
          }
          setShowWarehouseGuidePopup(true);
        }
      } catch {
        // silent fail
      }
    };

    timerId = setTimeout(tryShowGuide, remainingMs);

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [isAuthenticated, user?._id, user?.id, apiBase]);

  // Track Profile button coordinates so the guide arrow points directly at it
  useEffect(() => {
    if (!showWarehouseGuidePopup) {
      setProfileAnchorRect(null);
      return;
    }
    const updateRect = () => {
      if (popupRef.current) {
        const r = popupRef.current.getBoundingClientRect();
        setProfileAnchorRect({
          top: r.top,
          left: r.left,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        });
      }
    };
    updateRect();
    const rafId = requestAnimationFrame(updateRect);
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [showWarehouseGuidePopup]);


  const isEpcUser = Boolean(user && (user.gstin || user.primaryLocation || (user.registeredStates && user.registeredStates.length > 0) || (user.gstNumbers && user.gstNumbers.length > 0)));
  const activeSelStateId = (selectedState?.id || selectedState?._id || "").toString();
  const activeSelDistId = (selectedDistrict?.id || selectedDistrict?._id || "").toString();

  const epcStatePool = (user?.registeredStates && user.registeredStates.length > 0)
    ? user.registeredStates
    : (user?.primaryLocation?.state ? [user.primaryLocation.state] : []);

  const matchedSelectedStateInEpc = epcStatePool.find(
    (s) => (s.id || s._id || "").toString() === activeSelStateId
  );
  const epcRegisteredState = matchedSelectedStateInEpc || user?.primaryLocation?.state || epcStatePool[0] || null;
  const activeEpcStateId = (epcRegisteredState?.id || epcRegisteredState?._id || "").toString();

  const epcDistrictPool = (user?.registeredDistricts && user.registeredDistricts.length > 0)
    ? user.registeredDistricts.filter((d) => !d.state_id || !activeEpcStateId || String(d.state_id) === activeEpcStateId)
    : (user?.primaryLocation?.district ? [user.primaryLocation.district] : []);

  const matchedSelectedDistInEpc = epcDistrictPool.find(
    (d) => (d.id || d._id || "").toString() === activeSelDistId
  );
  const epcRegisteredDistrict =
    matchedSelectedDistInEpc ||
    (epcDistrictPool.length > 0
      ? epcDistrictPool[0]
      : (selectedDistrict && (!selectedDistrict.state_id || String(selectedDistrict.state_id) === activeEpcStateId)
        ? selectedDistrict
        : (user?.primaryLocation?.district && (!user.primaryLocation.district.state_id || String(user.primaryLocation.district.state_id) === activeEpcStateId)
          ? user.primaryLocation.district
          : null)));

  // 🔒 Lock EPC contractor state strictly to their registered GSTIN state(s),
  // while allowing any district within that registered state for ordering
  useEffect(() => {
    if (isEpcUser && epcRegisteredState) {
      const regStateId = (epcRegisteredState.id || epcRegisteredState._id || "").toString();
      const selStateId = (selectedState?.id || selectedState?._id || "").toString();
      const stateMatches = selStateId === regStateId;

      const selDistStateId = (selectedDistrict?.state_id || "").toString();
      const hasValidDistrictForState = Boolean(
        selectedDistrict && (!selDistStateId || selDistStateId === regStateId)
      );

      if (!stateMatches || (!hasValidDistrictForState && epcRegisteredDistrict)) {
        const targetDist = hasValidDistrictForState ? selectedDistrict : epcRegisteredDistrict;
        const targetDistId = (targetDist?.id || targetDist?._id || "").toString();
        const primaryDistId = (user?.primaryLocation?.district?.id || user?.primaryLocation?.district?._id || "").toString();
        const defaultPin = targetDistId && targetDistId === primaryDistId
          ? (user?.primaryLocation?.pincode || null)
          : null;
        dispatch(setSelectedLocation({
          selectedState: epcRegisteredState,
          selectedDistrict: targetDist,
          selectedPincode: defaultPin,
          source: "account"
        }));
      }
    } else if (user && user.primaryLocation && locationSource !== "account" && locationSource !== "manual") {
      const { state, district, pincode } = user.primaryLocation;
      if (state && district) {
        dispatch(setSelectedLocation({ selectedState: state, selectedDistrict: district, selectedPincode: pincode || null, source: "account" }));
      }
    }
  }, [isEpcUser, epcRegisteredState, epcRegisteredDistrict, user, selectedState, selectedDistrict, locationSource, dispatch]);

  // Keep account pincode synced: clear stale pincode from another state/district and auto-fill assigned district/warehouse pincode
  useEffect(() => {
    if (!isEpcUser && locationSource !== "account") return;
    if (!activeSelDistId) return;
    const primaryDistId = (user?.primaryLocation?.district?.id || user?.primaryLocation?.district?._id || "").toString();
    const accountPin = activeSelDistId === primaryDistId ? (user?.primaryLocation?.pincode || null) : null;

    if (!selectedPincode && accountPin) {
      dispatch(setSelectedLocation({
        selectedState,
        selectedDistrict,
        selectedPincode: accountPin,
        source: locationSource || "account",
      }));
      return;
    }

    if (selectedPincode && accountPin && String(selectedPincode) === String(accountPin)) {
      return;
    }

    let cancelled = false;
    axios
      .get(`${apiBase}/india/v1/geo/district-pincodes`, {
        params: { district_id: activeSelDistId },
        withCredentials: true,
      })
      .then((res) => {
        if (cancelled) return;
        const pins = (res.data?.pincodes || [])
          .map((p) => (typeof p === "string" ? p : p?.pincode))
          .filter(Boolean)
          .map(String);
        if (!selectedPincode && pins.length > 0) {
          dispatch(setSelectedLocation({
            selectedState,
            selectedDistrict,
            selectedPincode: accountPin && pins.includes(String(accountPin)) ? String(accountPin) : pins[0],
            source: locationSource || "account",
          }));
        } else if (selectedPincode && pins.length > 0 && !pins.includes(String(selectedPincode))) {
          dispatch(setSelectedLocation({
            selectedState,
            selectedDistrict,
            selectedPincode: accountPin && pins.includes(String(accountPin)) ? String(accountPin) : pins[0],
            source: locationSource || "account",
          }));
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [isEpcUser, locationSource, activeSelDistId, selectedPincode, apiBase, selectedState, selectedDistrict, user?.primaryLocation?.district?.id, user?.primaryLocation?.district?._id, user?.primaryLocation?.pincode, dispatch]);

  // Auto-open region/pincode selector up to 2 times until user manually sets or logs in
  const hasPromptedRef = useRef(false);
  useEffect(() => {
    if (
      loading ||
      locationSource === "manual" ||
      locationSource === "account" ||
      locationPopupDismissCount >= 2
    ) {
      hasPromptedRef.current = false;
      return;
    }
    if (isEpcUser && epcRegisteredDistrict) return;
    if (user?.primaryLocation?.district) return;
    if (hasPromptedRef.current) return;
    const timer = setTimeout(() => {
      hasPromptedRef.current = true;
      setPincodeModalOpen(true);
    }, 450);
    return () => clearTimeout(timer);
  }, [loading, locationSource, locationPopupDismissCount, isEpcUser, epcRegisteredDistrict, user]);

  // Fetch or set states list
  useEffect(() => {
    // If EPC is logged in, restrict states strictly to their registered GST state
    if (isEpcUser && epcRegisteredState) {
      const userStates = (user.registeredStates && user.registeredStates.length > 0)
        ? user.registeredStates
        : [epcRegisteredState];
      setStatesList(userStates);
      return;
    }

    const fetchStates = async () => {
      try {
        const response = await axios.get(`${apiBase}/india/v1/geo/states`);
        if (response.data?.states) {
          setStatesList(response.data.states);
        }
      } catch (error) {
        console.error("Error fetching states in Header:", error);
      }
    };
    fetchStates();
  }, [isEpcUser, epcRegisteredState, user?.registeredStates, apiBase]);

  // Fetch all districts for the selected state (including all districts in EPC's GST-registered state)
  useEffect(() => {
    const activeStateId = (selectedState?.id || selectedState?._id || "").toString();

    const fetchDistricts = async () => {
      if (!activeStateId) {
        setDistrictsList([]);
        return;
      }
      try {
        const response = await axios.get(`${apiBase}/india/v1/geo/districts?state_id=${activeStateId}&scope=all`, { withCredentials: true });
        if (response.data?.districts) {
          setDistrictsList(response.data.districts);
          if (!selectedDistrict && response.data.districts.length > 0) {
            const preferredDist = (isEpcUser && epcRegisteredDistrict)
              ? (response.data.districts.find(d => (d.id || d._id) === (epcRegisteredDistrict.id || epcRegisteredDistrict._id)) || response.data.districts[0])
              : response.data.districts[0];
            dispatch(setSelectedLocation({ selectedState, selectedDistrict: preferredDist, selectedPincode: null }));
          }
        }
      } catch (error) {
        console.error("Error fetching districts in Header:", error);
      }
    };
    fetchDistricts();
  }, [isEpcUser, epcRegisteredDistrict, selectedState?.id, selectedState?._id, apiBase, dispatch, selectedDistrict]);

  const handleLocationChange = (newSelectedState, newSelectedDistrict) => {
    // For registered EPCs, allow switching within their GST-registered states & districts, and forbid unregistered locations
    if (isEpcUser) {
      const targetStateId = (newSelectedState?.id || newSelectedState?._id || "").toString();
      const stateAllowed = !targetStateId || epcStatePool.length === 0 || epcStatePool.some((s) => (s.id || s._id || "").toString() === targetStateId);
      if (!stateAllowed) {
        return;
      }
    }
    if (cart && cart.length > 0 && selectedState && newSelectedState) {
      const currentId = (selectedState.id || selectedState._id || '').toString();
      const newId = (newSelectedState.id || newSelectedState._id || '').toString();
      if (currentId && newId && currentId !== newId) {
        dispatch(setAlert({
          type: "warning",
          message: t("header_location_conflict_msg")
        }));
        setShowLocationWarning(true);
        return;
      }
    }
    dispatch(setSelectedLocation({ selectedState: newSelectedState, selectedDistrict: newSelectedDistrict }));
  };

  const handleLogout = async () => {
    try {
      await dispatch(logout());
    } catch {
      // Proceed with local cleanup even if backend logout request fails
    } finally {
      localStorage.removeItem("user");
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("token");
      localStorage.removeItem("epc_token");
      localStorage.removeItem("userLocationConfigured");
      localStorage.removeItem("selectedState");
      localStorage.removeItem("selectedDistrict");
      localStorage.removeItem("selectedPincode");
      localStorage.removeItem("locationSource");
      localStorage.removeItem("locationPopupDismissCount");
      sessionStorage.removeItem("user");
      sessionStorage.removeItem("access_token");
      sessionStorage.removeItem("refresh_token");
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("epc_token");
      try {
        const uid = user?._id || user?.id || "epc";
        sessionStorage.removeItem(`epc_warehouse_guide_shown_${uid}`);
        sessionStorage.removeItem(`epc_login_ts_${uid}`);
      } catch {
        // ignore
      }
      dispatch(setSelectedLocation({ selectedState: null, selectedDistrict: null, selectedPincode: null }));
      dispatch(setAlert({ type: "success", message: t("header_logged_out_alert") }));
      navigate("/auth/login");
    }
  };

  const menuItems = [
    { icon: <HiUser />, name: t("nav_profile"), action: () => { navigate("/profile"); } },
    // { icon: <HiUserAdd />, name: "Create Users", action: () => { navigate("/users/create"); } },
    // { icon: <MdSettings />, name: "Settings", action: () => { navigate("/settings"); } },
    // { icon: <FaWarehouse />, name: "Add Warehouse", action: () => { navigate("/warehouse/add"); } },
    { icon: <MdLogout />, name: t("nav_logout"), action: handleLogout },
  ];

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (popupRef.current && !popupRef.current.contains(event.target)) {
        setShowPopup(false);
      }
      if (cartDropdownRef.current && !cartDropdownRef.current.contains(event.target)) {
        setShowCartDropdown(false);
      }
      if (bellDropdownRef.current && !bellDropdownRef.current.contains(event.target)) {
        setShowBellDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch dynamic EPC notifications & multi-state suggestions
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    let mounted = true;
    const fetchEpcNotifications = async () => {
      try {
        const res = await axios.get(`${apiBase}/india/v1/shop/epc/notifications`, {
          withCredentials: true,
        });
        if (mounted && res.data?.success) {
          const rawSuggestions = res.data.suggestions || [];
          const filteredSuggestions = isEpcAdminOrOwner ? rawSuggestions : [];
          const filteredNotifications = isEpcAdminOrOwner
            ? (res.data.notifications || [])
            : (res.data.notifications || []).filter((n) => n.type !== "profile_completion" && n.category !== "setup");
          setEpcNotifications({
            suggestions: filteredSuggestions,
            notifications: filteredNotifications,
            unread_count: isEpcAdminOrOwner
              ? (res.data.unread_count || 0)
              : filteredNotifications.filter((n) => !n.is_read).length,
            is_multi_state_registered: Boolean(res.data.is_multi_state_registered),
            pending_registered_states: isEpcAdminOrOwner ? (res.data.pending_registered_states || []) : [],
          });
        }
      } catch (err) {
        // Silent fail to avoid disrupting header
      }
    };
    fetchEpcNotifications();
    const fetchPendingApprovals = async () => {
      if (!isEpcAdminOrOwner) {
        setPendingCartApprovalsCount(0);
        return;
      }
      try {
        const apprRes = await axios.get(`${apiBase}/india/v1/shop/epc/cart-approvals?status=pending`, {
          withCredentials: true,
        });
        if (mounted && apprRes.data?.success) {
          const pending = (apprRes.data.approvals || []).filter((a) => a.status === "pending");
          setPendingCartApprovalsCount(pending.length);
        }
      } catch {
        // silent fail
      }
    };
    fetchPendingApprovals();

    const onRefresh = () => {
      fetchEpcNotifications();
      fetchPendingApprovals();
    };
    window.addEventListener("epc-notifications-refresh", onRefresh);
    return () => {
      mounted = false;
      window.removeEventListener("epc-notifications-refresh", onRefresh);
    };
  }, [isAuthenticated, user, apiBase, isEpcAdminOrOwner]);

  useSmartAutoRefresh(["epcs", "kyc", "warehouses", "notifications", "orders", "quotes", "coupons", "accounts"], () => {
    if (isAuthenticated && user) {
      window.dispatchEvent(new Event("epc-notifications-refresh"));
      window.dispatchEvent(new Event("epc-profile-updated"));
    }
  });

  useNotificationReminder(
    isAuthenticated ? (epcNotifications.unread_count || 0) : 0,
    () => setShowBellDropdown(true),
    `epc_store_${user?._id || user?.id || "epc"}`
  );

  if (loading) {
    return (
      <header className="flex items-center justify-between px-6 py-3 bg-surface border-b border-border shadow-sm relative z-30">
        <div className="flex items-center space-x-6">
          <div className="animate-pulse h-9 w-9 bg-gray-300 rounded-full"></div>
        </div>
      </header>
    );
  }

  const stateOptions = (isEpcUser && epcStatePool.length > 0 ? epcStatePool : statesList).map(s => ({ text: s.name, value: s.id || s._id }));
  const filteredDistrictsForState = districtsList.filter(d => !d.state_id || !activeSelStateId || String(d.state_id) === activeSelStateId);
  const districtOptions = filteredDistrictsForState.map(d => ({ text: d.name, value: d.id || d._id }));

  return (
    <>
      <header className="flex items-center justify-between gap-2 px-3 sm:px-6 py-2.5 sm:py-3 bg-surface border-b border-border shadow-sm relative z-30 transition-colors duration-200">
        {/* Left side - Mobile Menu Toggle */}
        {isMobile ? (
          <IconButton
            variant="ghost"
            size="md"
            onClick={() => setIsOpen(!isOpen)}
            className="text-text-primary dark:text-info hover:bg-surface-hover"
          >
            <MdMenu />
          </IconButton>
        ) : (
          <span></span>
        )}

        {/* Middle - Geolocation Selector */}
        <div
          data-tour="header-location"
          className="flex items-center gap-1.5 md:space-x-2.5 bg-surface-hover px-2.5 md:px-4 py-1 md:py-1.5 rounded-full border border-border shadow-inner min-w-0"
        >
          <div
            onClick={() => setPincodeModalOpen(true)}
            className="flex items-center space-x-1 md:space-x-1.5 text-text-secondary cursor-pointer hover:opacity-80 shrink-0"
            title={t("header_click_enter_pin")}
          >
            <FiMapPin size={13} className="text-primary dark:text-info shrink-0" />
            {!selectedPincode && (
              <span className="hidden xl:inline text-xs font-semibold uppercase tracking-wider opacity-90 whitespace-nowrap">
                {t("header_location_label")}
              </span>
            )}
            <span className="md:hidden text-[11px] font-semibold truncate max-w-[95px]">
              {selectedPincode ? t("header_pin_badge", { pin: selectedPincode }) : (selectedDistrict?.name || selectedState?.name || t("header_enter_pin"))}
            </span>
          </div>

          <div className="hidden md:flex items-center space-x-2.5 min-w-0">
            {/* State Dropdown */}
            <DropdownWithSearchInput
              value={selectedState?.id || selectedState?._id || ""}
              onChange={(val) => {
                if (isEpcUser && stateOptions.length <= 1) return;
                const found = statesList.find(s => (s.id || s._id) === val);
                if (found) {
                  handleLocationChange(found, null);
                } else {
                  handleLocationChange(null, null);
                }
              }}
              options={stateOptions}
              disabled={isEpcUser && stateOptions.length <= 1}
              placeholder={t("header_select_state")}
              searchPlaceholder={t("header_search_state")}
              className="w-28 xl:w-36 text-xs text-text-primary dark:text-info !"
              forceDown={true}
            />

            <span className="text-text-muted/30 text-xs">|</span>

            {/* District Dropdown */}
            <DropdownWithSearchInput
              value={selectedDistrict?.id || selectedDistrict?._id || ""}
              onChange={(val) => {
                const found = districtsList.find(d => (d.id || d._id) === val);
                if (found) {
                  handleLocationChange(selectedState, found);
                } else {
                  handleLocationChange(selectedState, null);
                }
              }}
              options={districtOptions}
              disabled={!selectedState}
              placeholder={t("header_select_district")}
              searchPlaceholder={t("header_search_district")}
              className="w-28 xl:w-36 text-xs text-text-primary dark:text-info !"
              forceDown={true}
            />
          </div>
          <button
            type="button"
            onClick={() => setPincodeModalOpen(true)}
            className="hidden md:inline-block text-[10px] font-bold px-2 py-1 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 border border-amber-500/30 cursor-pointer shrink-0 transition-colors"
            title={t("header_enter_6digit_pin")}
          >
            {selectedPincode ? t("header_pin_chip", { pin: selectedPincode }) : t("header_enter_pin")}
          </button>

          {isEpcUser && (() => {
            const isValidGstStr = (g) => {
              const s = String(g || "").trim().toUpperCase();
              return Boolean(s) && !["PENDING", "UNREGISTERED", "N/A", "NA", "NONE", "NULL"].includes(s) && /^[0-9]{2}[A-Z0-9]{13}$/.test(s);
            };
            const isAccountVerified =
              Boolean(user?.is_gstin_active) ||
              ["verified_automatic", "verified_admin"].includes(user?.gst_verification_status);
            const rawGstList = Array.isArray(user?.gstNumbers) ? user.gstNumbers : [];
            const validGstList = rawGstList.filter((g) => isValidGstStr(g?.gstin));
            const gstList = validGstList.length > 0
              ? validGstList
              : (isValidGstStr(user?.gstin) && isAccountVerified
                ? [{ gstin: String(user.gstin).trim().toUpperCase(), state_name: user?.state_name || epcRegisteredState?.name || "", is_verified: true }]
                : []);
            const gstCount = gstList.length;

            if (gstCount > 0) {
              const gstSummaryTitle = gstList.length > 0
                ? t("header_gst_verified_title", {
                    count: gstCount,
                    list: gstList.map(g => `${g.gstin}${g.state_name ? ` (${g.state_name})` : ''}`).join(', '),
                  })
                : t("header_gst_contractor_title");
              return (
                <button
                  type="button"
                  onClick={() => navigate("/profile")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  title={gstSummaryTitle}
                >
                  <span className="hidden sm:inline">{t("header_gst_registered")}</span>
                  <span className="sm:hidden">{t("header_gst_short")}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[9px] font-black leading-tight">
                    {gstCount}
                  </span>
                </button>
              );
            }

            const isPendingAdmin = Boolean(user?.has_pending_gst) || user?.gst_verification_status === "pending_admin" || isValidGstStr(user?.gstin);
            return (
              <button
                type="button"
                onClick={() => navigate("/profile")}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title={isPendingAdmin ? t("header_gst_pending_title") : t("header_gst_unverified_title")}
              >
                <span className="hidden sm:inline">{isPendingAdmin ? t("header_gst_pending") : t("header_gst_unverified")}</span>
                <span className="sm:hidden">{t("header_gst_short")}</span>
              </button>
            );
          })()}
        </div>

        {/* Franchisee Partner Badge */}
        {user?.reseller?.business_name && (
          <div
            className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold shadow-xs max-w-[210px] shrink-0"
            title={t("header_partner_title", {
              name: user.reseller.business_name,
              mode: user.reseller.commercial_mode || t("header_partner_mode_default"),
            })}
          >
            <FiUsers className="text-emerald-500 shrink-0" size={12} />
            <span className="truncate">{t("header_partner_prefix")} <strong className="text-emerald-700 dark:text-emerald-300">{user.reseller.business_name}</strong></span>
          </div>
        )}

        {/* Right side - Actions */}
        <div className="flex items-center space-x-2 shrink-0">

          {/* Find Nearby Store */}
          {/* <button
            onClick={() => navigate("/store-locator")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary-soft border border-secondary/30 text-secondary hover:bg-secondary/15 text-xs font-bold shadow-xs transition-colors cursor-pointer"
            title="Find Nearby Authorized SolarKits Stores"
          >
            <FiMapPin size={13} className="text-secondary" />
            <span className="hidden sm:inline">Find Store</span>
          </button> */}

          {/* Language Switcher */}
          <div
            data-tour="header-language"
            className="flex items-center gap-1 px-2 py-1 rounded-xl border border-border bg-surface-hover/60"
          >
            <FiGlobe size={14} className="text-primary shrink-0" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-transparent text-xs font-bold text-text-primary outline-none cursor-pointer"
              title={t('language_label')}
            >
              {supportedLanguages.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-surface text-text-primary">
                  {lang.nativeName}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Toggle */}
          <IconButton
            variant="ghost"
            size="md"
            onClick={toggleTheme}
            className="text-text-primary dark:text-info hover:bg-surface-hover transition-colors duration-200"
            title={isDark ? t("header_switch_light") : t("header_switch_dark")}
          >
            {isDark ? <FiSun className="text-warning text-lg" /> : <FiMoon className="text-primary dark:text-info text-lg" />}
          </IconButton>

          {/* EPC Bell Notification & Multi-State Suggestion Center */}
          {isAuthenticated && user && (
            <div
              className="relative flex items-center gap-1.5"
              ref={bellDropdownRef}
              onMouseEnter={() => setShowBellHover(true)}
              onMouseLeave={() => setShowBellHover(false)}
            >
              {epcNotifications.suggestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBellDropdown((prev) => !prev)}
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 text-[10px] font-extrabold transition-colors cursor-pointer animate-pulse"
                  title={t("header_multistate_title")}
                >
                  <span>{t("header_multistate_badge")}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[9px] font-black">
                    {epcNotifications.pending_registered_states.length}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowBellHover(false);
                  setShowBellDropdown((prev) => !prev);
                }}
                className="relative flex items-center justify-center w-9 h-9 rounded-xl hover:bg-surface-hover transition-colors text-text-primary dark:text-info cursor-pointer"
                aria-label={t("header_notifications_aria")}
              >
                <FiBell size={19} />
                {epcNotifications.unread_count > 0 && (
                  <span className="absolute -top-1 -right-1 bg-indigo-600 text-white text-[10px] font-bold rounded-full min-w-4.5 h-4.5 px-1 flex items-center justify-center border-2 border-surface shadow-sm">
                    {epcNotifications.unread_count > 9 ? "9+" : epcNotifications.unread_count}
                  </span>
                )}
              </button>

              {/* Hover Quick Suggestion Preview */}
              {showBellHover && !showBellDropdown && (epcNotifications.suggestions.length > 0 || epcNotifications.notifications.length > 0) && (
                <div className="hidden sm:block absolute right-0 top-[calc(100%+10px)] w-80 bg-surface border border-indigo-200 dark:border-indigo-800 rounded-2xl shadow-xl p-3.5 z-50 animate-in fade-in duration-150">
                  {epcNotifications.suggestions.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                        <FiBell size={12} />
                        <span>{t("header_multistate_hover")}</span>
                      </div>
                      <p className="text-xs font-bold text-text-primary">
                        {epcNotifications.suggestions[0].title}
                      </p>
                      <p className="text-[11px] text-text-secondary leading-relaxed">
                        {epcNotifications.suggestions[0].message}
                      </p>
                      <p className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {t("header_bell_hover_hint")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-text-primary">
                        {epcNotifications.notifications[0]?.title}
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        {epcNotifications.notifications[0]?.message}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Click Dropdown: Suggestions + Guided Steps + All Notifications */}
              {showBellDropdown && (
                <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-[calc(100%+10px)] w-[min(24rem,calc(100vw-1.5rem))] bg-surface border border-border rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="px-4 py-3 border-b border-border bg-surface-hover flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-text-primary flex items-center gap-1.5">
                      <FiBell className="text-indigo-600" />
                      {t("header_notif_header")}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                      {t("header_notif_total", { count: epcNotifications.suggestions.length + epcNotifications.notifications.length })}
                    </span>
                  </div>

                  <div className="max-h-96 overflow-y-auto divide-y divide-border">
                    {/* Multi-State Suggestions & Step-by-Step Checklist */}
                    {epcNotifications.suggestions.map((sug) => (
                      <div key={sug.id} className="p-4 bg-indigo-50/60 dark:bg-indigo-950/25 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                            {sug.badge || t("header_notif_suggestion_fallback")}
                          </span>
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-text-primary">{sug.title}</h4>
                          <p className="text-[11px] text-text-secondary mt-0.5 leading-relaxed">{sug.message}</p>
                        </div>
                        {Array.isArray(sug.steps) && sug.steps.length > 0 && (
                          <div className="bg-surface rounded-xl border border-indigo-200/70 dark:border-indigo-800/50 p-2.5 space-y-1.5">
                            <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                              {t("header_notif_steps_heading")}
                            </p>
                            {sug.steps.map((st) => (
                              <div key={st.step} className="flex items-start gap-2 text-[11px] text-text-secondary">
                                <span className="w-4 h-4 rounded-full bg-indigo-600 text-white text-[9px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                  {st.step}
                                </span>
                                <span>{st.title}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowBellDropdown(false);
                            navigate(sug.action_path || "/profile?onboardState=1");
                          }}
                          className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          {sug.action_label || t("header_notif_onboard_cta")}
                        </button>
                      </div>
                    ))}

                    {/* Other Dynamic EPC Notifications */}
                    {epcNotifications.notifications.length > 0 ? (
                      epcNotifications.notifications.map((notif) => (
                        <div key={notif.id} className="p-3.5 hover:bg-surface-hover transition-colors space-y-1.5">
                          <div className="flex items-start gap-2">
                            {notif.priority === "high" ? (
                              <FiAlertCircle className="text-amber-600 shrink-0 mt-0.5" size={14} />
                            ) : (
                              <FiCheckCircle className="text-primary shrink-0 mt-0.5" size={14} />
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-text-primary">{notif.title}</p>
                              <p className="text-[11px] text-text-secondary mt-0.5 leading-relaxed">{notif.message}</p>
                            </div>
                          </div>
                          {notif.action_path && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowBellDropdown(false);
                                navigate(notif.action_path);
                              }}
                              className="text-[11px] font-bold text-primary hover:underline cursor-pointer pl-5"
                            >
                              {notif.action_label || t("header_notif_view_details")} →
                            </button>
                          )}
                        </div>
                      ))
                    ) : epcNotifications.suggestions.length === 0 ? (
                      <div className="p-6 text-center text-xs text-text-muted">
                        {t("header_notif_empty")}
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cart Button + Dropdown */}
          <div data-tour="header-cart" className="relative" ref={cartDropdownRef}>
            <button
              onClick={() => {
                if (!isAuthenticated) {
                  dispatch(setShowAuthDialog(true));
                } else {
                  setShowCartDropdown(prev => !prev);
                }
              }}
              className="relative flex items-center justify-center w-9 h-9 rounded-xl hover:bg-surface-hover transition-colors text-text-primary dark:text-info"
            >
              <FiShoppingCart size={20} />
              {/* Badge */}
              {!isAuthenticated ? (
                <span className="absolute -top-1 -right-1 bg-warning text-white text-[8px] rounded-full w-3.5 h-3.5 flex items-center justify-center border border-surface shadow-sm">
                  <FaLock size={6} />
                </span>
              ) : totalCartItems > 0 ? (
                <span className="absolute -top-1.5 -right-1.5 bg-danger text-white text-[10px] font-bold rounded-full min-w-5 h-5 px-1 flex items-center justify-center border-2 border-surface shadow-sm animate-in zoom-in-95 duration-200">
                  {totalCartItems > 99 ? "99+" : totalCartItems}
                </span>
              ) : null}
            </button>

            {/* Cart Dropdown Panel */}
            {showCartDropdown && isAuthenticated && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-[calc(100%+10px)] w-[min(20rem,calc(100vw-1.5rem))] bg-surface border border-border rounded-2xl shadow-2xl z-50 animate-in fade-in slide-in-from-top-2 duration-200 overflow-hidden">
                {/* Dropdown Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-gradient-to-r from-primary/5 to-primary/10 dark:from-info/5 dark:to-info/10">
                  <div className="flex items-center gap-2">
                    <FiShoppingCart className="text-primary dark:text-info" size={16} />
                    <span className="font-semibold text-sm text-text-primary">
                      {t("header_cart_title")}
                      {totalCartItems > 0 && (
                        <span className="ml-2 bg-primary dark:bg-info text-white text-[10px] font-bold rounded-full px-1.5 py-0.5">
                          {totalCartItems === 1
                            ? t("header_cart_unit_one", { count: totalCartItems })
                            : t("header_cart_unit_other", { count: totalCartItems })}
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                {milestoneGroups.length > 1 && (
                  <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[10px] text-amber-700 dark:text-amber-300 font-semibold flex items-center gap-1.5">
                    <span>⚡</span>
                    <span>{t("header_cart_milestone_banner", { count: milestoneGroups.length })}</span>
                  </div>
                )}

                {/* Cart Items */}
                {cart.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <FiShoppingCart className="text-text-muted mx-auto mb-2 opacity-30" size={32} />
                    <p className="text-sm text-text-muted">{t("header_cart_empty")}</p>
                    <p className="text-xs text-text-muted opacity-60 mt-1">{t("header_cart_empty_hint")}</p>
                  </div>
                ) : (
                  <>
                    <ul className="max-h-64 overflow-y-auto divide-y divide-border">
                      {cart.map((item) => (
                        <li key={item.cartItemId} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-hover transition-colors group">
                          {/* Kit image or placeholder */}
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-primary/10 dark:bg-info/10 flex items-center justify-center shrink-0">
                            {item.kitImage ? (
                              <img src={item.kitImage} alt={item.kitName} className="w-full h-full object-cover" />
                            ) : (
                              <FiShoppingCart className="text-primary dark:text-info opacity-50" size={16} />
                            )}
                          </div>

                          {/* Kit info */}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-text-primary truncate">
                              {item.kitName}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span
                                className="text-[10px] font-medium px-1.5 py-0.5 rounded-full border"
                                style={item.tierColor ? {
                                  color: item.tierColor,
                                  borderColor: `${item.tierColor}40`,
                                  backgroundColor: `${item.tierColor}12`
                                } : {}}
                              >
                                {item.productTier}
                              </span>
                              {item.payment_milestones?.advance_percentage && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                  {t("header_cart_adv_badge", { pct: item.payment_milestones.advance_percentage })}
                                </span>
                              )}
                              <span className="text-[10px] text-text-muted">×{item.qty}</span>
                            </div>
                            {!item.inStock && (
                              <span className="text-[10px] text-danger font-medium">{t("header_cart_out_of_stock")}</span>
                            )}
                          </div>

                          {/* Price + remove */}
                          <div className="text-right shrink-0">
                            <p className="text-xs font-bold text-text-primary">
                              ₹{(item.ourPrice * item.qty).toLocaleString("en-IN")}
                            </p>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                dispatch(removeFromCart(item.cartItemId));
                              }}
                              className="text-text-muted opacity-0 group-hover:opacity-100 hover:text-danger transition-all mt-0.5"
                            >
                              <FiTrash2 size={12} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>

                    {/* Dropdown Footer */}
                    <div className="p-3 border-t border-border bg-surface-hover">
                      <Button
                        onClick={() => {
                          setShowCartDropdown(false);
                          navigate("/cart");
                        }}
                        variant="primary"
                        size="md"
                        fullWidth
                        rightIcon={<FiChevronRight size={16} />}
                      >
                        {t("header_cart_view_full")}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* User Info or Sign In Button */}
          {isAuthenticated && user ? (
            <div
              data-tour="header-profile"
              className="flex items-center space-x-3 cursor-pointer group relative"
              onClick={() => {
                if (showWarehouseGuidePopup) {
                  setShowWarehouseGuidePopup(false);
                }
                setShowPopup(!showPopup);
              }}
              ref={popupRef}
            >
              <img
                src={`https://ui-avatars.com/api/?name=${user?.name}&background=253880&color=ffffff`}
                alt={user?.name}
                className="w-9 h-9 rounded-full border-2 border-border group-hover:border-primary/55 transition-all"
              />
              <div className="hidden sm:block max-w-[185px]">
                {isEpcAdminOrOwner && (profileComp || pendingCartApprovalsCount > 0) && (
                  <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                    {profileComp && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate("/profile");
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition cursor-pointer ${profileComp.is_profile_complete
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25"
                          }`}
                        title={
                          profileComp.is_profile_complete
                            ? t("header_profile_complete_title")
                            : t("header_profile_incomplete_title", {
                                pct: profileComp.completion_percent,
                                left: 100 - (profileComp.completion_percent || 0),
                              })
                        }
                      >
                        <span>{t("header_profile_pct", { pct: profileComp.completion_percent })}</span>
                        {!profileComp.is_profile_complete && (
                          <span className="opacity-80">{t("header_profile_pct_left", { left: 100 - (profileComp.completion_percent || 0) })}</span>
                        )}
                      </button>
                    )}
                    {pendingCartApprovalsCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate("/profile?tab=cart_approvals");
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-600 text-white shadow-sm animate-pulse cursor-pointer"
                        title={t("header_approval_title", { count: pendingCartApprovalsCount })}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                        <span>{t("header_approval_badge", { count: pendingCartApprovalsCount })}</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-text-primary dark:text-info truncate max-w-[125px]">{user?.name}</p>
                  <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${user?.is_owner !== false && !user?.parent_account_id
                    ? "bg-purple-500/10 text-purple-600 border-purple-500/20"
                    : user?.role === "admin"
                      ? "bg-indigo-500/10 text-indigo-600 border-indigo-500/20"
                      : user?.role === "account"
                        ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                        : "bg-blue-500/10 text-blue-600 border-blue-500/20"
                    }`}>
                    {user?.is_owner !== false && !user?.parent_account_id
                      ? t("header_role_owner")
                      : user?.role === "admin"
                        ? t("header_role_co_admin")
                        : user?.role === "account"
                          ? t("header_role_finance")
                          : t("header_role_shopper")}
                  </span>
                </div>
                <p className="text-xs text-text-secondary truncate">{user?.email}</p>
                {user?.reseller?.business_name && (
                  <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                    <FiUsers size={10} /> {t("header_partner_prefix")} {user.reseller.business_name}
                  </p>
                )}
              </div>

              {/* User Menu Popup */}
              {showPopup && (
                <ul className="absolute right-0 top-[calc(100%+12px)] bg-surface border border-border shadow-xl rounded-lg w-56 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                  {menuItems.map((item, idx) => (
                    <li key={idx}>
                      <button
                        onClick={item.action}
                        className="flex items-center gap-3 w-full px-4 py-2.5 text-sm transition-colors text-text-secondary hover:bg-surface-hover hover:text-text-primary dark:text-info"
                      >
                        <span className="text-lg text-primary dark:text-info">{item.icon}</span>
                        <span>{item.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate("/auth/login")}
              leftIcon={<MdLogin />}
            >
              {t("header_sign_in")}
            </Button>
          )}
        </div>
      </header>
      {createPortal(
        <AnimatePresence>
          {showLocationWarning && (
            <div
              className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
              style={{ zIndex: 99999 }}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: "spring", duration: 0.4 }}
                className="bg-surface border border-border shadow-2xl rounded-2xl max-w-sm w-full overflow-hidden p-6 text-center space-y-4"
              >
                <div className="mx-auto flex items-center justify-center h-14 w-14 rounded-full bg-warning/10 text-warning">
                  <FaExclamationTriangle className="h-6 w-6 animate-pulse" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-base font-extrabold text-text-primary">
                    {t("header_location_conflict_title")}
                  </h3>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {t("header_location_conflict_msg")}
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    onClick={() => setShowLocationWarning(false)}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-warning to-amber-500 hover:from-warning-hover hover:to-amber-600 text-white text-xs font-bold rounded-xl shadow-md hover:shadow-lg transition-all duration-200 cursor-pointer"
                  >
                    {t("header_ok")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
      <PincodeLocationModal
        isOpen={pincodeModalOpen}
        onClose={() => setPincodeModalOpen(false)}
      />

      {/* 1-Hour Welcome / Profile Completion Coupon Reminder Popup (only after Preferences are submitted) */}
      {showProfileOfferPopup &&
        !isLanguagePickerOpen &&
        !hasActiveOnboardingModal &&
        !activeTourId &&
        profileComp &&
        !profileComp.is_profile_complete &&
        (profileComp.available_welcome_offers || []).length > 0 &&
        ((profileComp.steps_status || []).find((s) => s.step_key === "business_preferences")?.completed ?? true) &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-modal="true"
            className="fixed inset-0 z-[950] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-surface border-2 border-amber-400 shadow-2xl rounded-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
                  {t("header_reward_badge")}
                </span>
                <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                  {t("header_reward_progress", {
                    pct: profileComp.completion_percent,
                    left: 100 - (profileComp.completion_percent || 0),
                  })}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-text-primary">
                {t("header_reward_title")}
              </h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                {t("header_reward_desc", {
                  steps: profileComp.missing_steps?.length || 0,
                  offers: profileComp.available_welcome_offers
                    .map((ao) =>
                      ao.discount_type === "percent"
                        ? t("header_reward_percent_off", { val: ao.discount_value })
                        : ao.discount_type === "per_kit"
                          ? t("header_reward_per_kit_off", { val: ao.discount_value })
                          : t("header_reward_flat_off", { val: ao.discount_value })
                    )
                    .join(" / "),
                })}
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProfileOfferPopup(false)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-surface-hover cursor-pointer"
                >
                  {t("header_remind_later")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileOfferPopup(false);
                    navigate("/profile?focus=completion");
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-extrabold shadow-md hover:shadow-lg cursor-pointer"
                >
                  {t("header_complete_profile_cta")}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 2-Minute Post-Login Warehouse & Staff Setup Guide Popup with Razor-Sharp Profile Spotlight & Exact Arrow */}
      {showWarehouseGuidePopup &&
        !isLanguagePickerOpen &&
        !hasActiveOnboardingModal &&
        !activeTourId &&
        !isBlockedByOverlay &&
        createPortal(
          (() => {
            const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
            const vh = typeof window !== "undefined" ? window.innerHeight : 720;
            const pad = 6;
            const hasRect = Boolean(profileAnchorRect && profileAnchorRect.width > 0);
            const spotTop = hasRect ? Math.max(0, profileAnchorRect.top - pad) : 0;
            const spotLeft = hasRect ? Math.max(0, profileAnchorRect.left - pad) : 0;
            const spotRight = hasRect ? Math.min(vw, profileAnchorRect.right + pad) : 0;
            const spotBottom = hasRect ? Math.min(vh, profileAnchorRect.bottom + pad) : 0;
            const spotWidth = Math.max(0, spotRight - spotLeft);
            const spotHeight = Math.max(0, spotBottom - spotTop);
            const centerX = spotLeft + spotWidth / 2;
            const calloutWidth = Math.min(250, vw - 24);
            const calloutLeft = Math.min(Math.max(12, centerX - calloutWidth / 2), vw - calloutWidth - 12);
            const arrowTop = Math.min(vh - 110, spotBottom + 6);
            const arrowLeft = Math.min(Math.max(12, centerX - 16), vw - 44);

            return (
              <div className="fixed inset-0 z-[9999] pointer-events-none">
                {/* 4-Panel Spotlight Backdrop: blurs/dims everywhere EXCEPT the exact Profile button hole */}
                {hasRect ? (
                  <>
                    <div
                      onClick={() => setShowWarehouseGuidePopup(false)}
                      style={{ top: 0, left: 0, width: "100%", height: `${spotTop}px` }}
                      className="fixed bg-black/60 backdrop-blur-[2px] pointer-events-auto"
                    />
                    <div
                      onClick={() => setShowWarehouseGuidePopup(false)}
                      style={{ top: `${spotBottom}px`, left: 0, width: "100%", bottom: 0 }}
                      className="fixed bg-black/60 backdrop-blur-[2px] pointer-events-auto"
                    />
                    <div
                      onClick={() => setShowWarehouseGuidePopup(false)}
                      style={{ top: `${spotTop}px`, left: 0, width: `${spotLeft}px`, height: `${spotHeight}px` }}
                      className="fixed bg-black/60 backdrop-blur-[2px] pointer-events-auto"
                    />
                    <div
                      onClick={() => setShowWarehouseGuidePopup(false)}
                      style={{ top: `${spotTop}px`, left: `${spotRight}px`, right: 0, height: `${spotHeight}px` }}
                      className="fixed bg-black/60 backdrop-blur-[2px] pointer-events-auto"
                    />
                    {/* Crisp glowing highlight ring around the unblurred Profile button (clicks pass straight through!) */}
                    <div
                      style={{
                        top: `${spotTop}px`,
                        left: `${spotLeft}px`,
                        width: `${spotWidth}px`,
                        height: `${spotHeight}px`,
                      }}
                      className="fixed z-[10002] rounded-xl border-2 border-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.28),0_0_24px_rgba(251,191,36,0.45)] pointer-events-none transition-all"
                    />
                    {/* Exact Arrow centered under Profile button pointing straight up at it */}
                    <div
                      style={{ top: `${arrowTop}px`, left: `${arrowLeft}px` }}
                      className="fixed z-[10003] pointer-events-none text-amber-400 drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)] animate-bounce"
                    >
                      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M16 28V6" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
                        <path d="M8 14L16 5.5L24 14" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    {/* Callout Badge centered directly beneath the arrow, clamped inside viewport */}
                    <div
                      style={{
                        top: `${Math.min(vh - 70, arrowTop + 34)}px`,
                        left: `${calloutLeft}px`,
                        width: `${calloutWidth}px`,
                      }}
                      className="fixed z-[10003] pointer-events-none bg-amber-400 text-slate-950 px-3.5 py-2 rounded-xl shadow-2xl border-2 border-white text-xs font-extrabold flex items-center gap-2"
                    >
                      <FiArrowUpRight className="shrink-0 text-base" />
                      <span>{t("header_wh_spotlight_cta")}</span>
                    </div>
                  </>
                ) : (
                  <div
                    onClick={() => setShowWarehouseGuidePopup(false)}
                    className="fixed inset-0 bg-black/60 backdrop-blur-[2px] pointer-events-auto"
                  />
                )}

                {/* Center Instruction Modal */}
                <div className="fixed inset-0 z-[10001] flex items-center justify-center p-4 pointer-events-none">
                  <div className="relative pointer-events-auto bg-surface border-2 border-amber-400 shadow-2xl rounded-2xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-4 sm:p-6 space-y-4">
                    <button
                      type="button"
                      onClick={() => setShowWarehouseGuidePopup(false)}
                      className="absolute top-3.5 right-3.5 p-1.5 rounded-lg text-text-secondary hover:bg-surface-hover cursor-pointer"
                      aria-label={t("header_wh_close_aria")}
                    >
                      <FiX size={18} />
                    </button>

                    <div className="flex flex-wrap items-center gap-2 pr-7">
                      <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
                        {t("header_wh_important_setup")}
                      </span>
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-300">
                        {t("header_wh_badge")}
                      </span>
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-text-primary leading-snug">
                      {t("header_wh_title")}
                    </h3>

                    <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
                      {t("header_wh_desc_prefix")}{" "}
                      <strong className="text-text-primary">{t("header_wh_desc_mid")}</strong>{" "}
                      {t("header_wh_desc_mid2")}{" "}
                      <strong className="text-text-primary">{t("header_wh_desc_staff")}</strong>.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                        <FaWarehouse className="text-amber-500 mt-0.5 shrink-0" size={16} />
                        <div>
                          <p className="text-xs font-bold text-text-primary">{t("header_wh_card1_title")}</p>
                          <p className="text-[11px] text-text-secondary mt-0.5">
                            {t("header_wh_card1_desc")}
                          </p>
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 flex items-start gap-2.5">
                        <FiUsers className="text-primary mt-0.5 shrink-0" size={16} />
                        <div>
                          <p className="text-xs font-bold text-text-primary">{t("header_wh_card2_title")}</p>
                          <p className="text-[11px] text-text-secondary mt-0.5">
                            {t("header_wh_card2_desc")}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowWarehouseGuidePopup(false)}
                        className="px-3.5 py-2 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-surface-hover cursor-pointer"
                      >
                        {t("header_remind_later")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowWarehouseGuidePopup(false);
                          navigate("/users");
                        }}
                        className="px-3.5 py-2 rounded-xl border border-primary/30 bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 cursor-pointer"
                      >
                        {t("header_wh_assign_staff_btn")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowWarehouseGuidePopup(false);
                          navigate("/profile?tab=epc_warehouses");
                        }}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-extrabold shadow-md hover:shadow-lg cursor-pointer"
                      >
                        {t("header_wh_open_profile_btn")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </>
  );
}