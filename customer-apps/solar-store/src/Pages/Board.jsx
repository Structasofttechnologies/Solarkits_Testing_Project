import { useEffect, useState, useMemo, useRef, useCallback, lazy, Suspense } from "react";
import useSmartAutoRefresh from "../hooks/useSmartAutoRefresh";
import axios from "axios";
import Drawer from "../Components/Drawer";
import Header from "../Components/Header";
import FestivalAnnouncementBar from "../Components/storefront/FestivalAnnouncementBar";
import ProtectedRoute from "../Components/ProtectedRoute";
import LocationChangeCartWarning from "../Components/LocationChangeCartWarning";
import EpcBusinessPreferenceModal from "../Components/EpcBusinessPreferenceModal";
import NewKitIntroductionModal from "../Components/NewKitIntroductionModal";
import { Route, Routes, Navigate, useLocation } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import Dashboard from "./dashboard/Dashboard";
import PreconfiguredComboKit from "./dashboard/PreconfiguredComboKit";
import { useDispatch, useSelector } from "react-redux";
import { checkAuth } from "@/features/auth.slice";
import { hasPermission } from "@/utils/permissions";
import { getAvailableKitData, fetchLiveInventory, getBulkKitBuyData, fetchShopHierarchy } from "../features/slice";
import { useLanguage } from "../i18n/LanguageContext";
import { useEpcTour } from "../context/EpcTourContext";
import GuidedSpotlightTour from "../Components/GuidedSpotlightTour";
import { EPC_TOUR_REGISTRY } from "../config/epcTourRegistry";

const CustomComboKit = lazy(() => import("./dashboard/CustomComboKit"));
const SolarBosKit = lazy(() => import("./dashboard/SolarBosKit"));
const Cart = lazy(() => import("./cart/Cart"));
const BulkBuy = lazy(() => import("./bulk-buy/BulkBuy"));
const BulkOrderCart = lazy(() => import("./cart/BulkOrderCart"));
const CheckOut = lazy(() => import("./CheckOut"));
const ProjectOrderStatus = lazy(() => import("./dashboard/ProjectOrderStatus"));
const EpcCatalogue = lazy(() => import("./dashboard/EpcCatalogue"));
const EpcPoAllocations = lazy(() => import("./dashboard/EpcPoAllocations"));
const StoreLocatorPage = lazy(() => import("./store-locator/StoreLocatorPage"));
const KnowMyMargin = lazy(() => import("./know-my-margin/KnowMyMargin"));
const EpcProfile = lazy(() => import("./profile/EpcProfile"));
const EpcTeamUsers = lazy(() => import("./users/EpcTeamUsers"));
const EpcQuotations = lazy(() => import("./dashboard/EpcQuotations"));
const EpcQuoteDetail = lazy(() => import("./dashboard/EpcQuoteDetail"));
const KnowledgeCenter = lazy(() => import("./dashboard/KnowledgeCenter"));
const CompareKitsPage = lazy(() => import("./dashboard/CompareKitsPage"));

const MyOffers = lazy(() => import("./offers/MyOffers"));

const NotFoundPage = lazy(() => import("./NotFoundPage"));
import { FaGraduationCap } from "react-icons/fa";
import {
  MdDashboard,
  MdShoppingCart,
  MdListAlt,
  MdSettings,
} from "react-icons/md";
import { FaBoxes, FaSolarPanel, FaShoppingBag, FaMapMarkerAlt, FaFileInvoiceDollar, FaGift } from "react-icons/fa";
import { FiTrendingUp } from "react-icons/fi";

export default function Board() {
  const { t } = useLanguage();
  const { isLanguagePickerOpen, registerOnboardingModalActive } = useEpcTour();
  const [isOpen, setIsOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const dispatch = useDispatch();
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const { user, isAuthenticated } = useSelector((state) => state.auth_slice);
  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const [showPreferenceModal, setShowPreferenceModal] = useState(false);
  const [showNewKitModal, setShowNewKitModal] = useState(false);
  const [newKitsList, setNewKitsList] = useState([]);

  // Tell global tour coordinator when Board onboarding modals are active
  useEffect(() => {
    registerOnboardingModalActive("epc_preferences", showPreferenceModal);
  }, [showPreferenceModal, registerOnboardingModalActive]);

  useEffect(() => {
    registerOnboardingModalActive("new_kit_alert", showNewKitModal);
  }, [showNewKitModal, registerOnboardingModalActive]);

  // Silent SSE auth refresh when EPC permissions, KYC/GST, sub-user state, accounts, or warehouses change
  useSmartAutoRefresh(["epcs", "kyc", "warehouses", "accounts"], () => {
    if (isAuthenticated) {
      dispatch(checkAuth());
    }
  });

  // Check EPC Industry & Kit Preferences and New Kit Launch notifications (Owner / Co-Admin only)
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const isEpcAdminOrOwner = !user.parent_account_id || user.role === "admin" || user.role === "owner";
    if (!isEpcAdminOrOwner) {
      setShowPreferenceModal(false);
      return;
    }
    const epcId = user._id || user.account_id || user.id;
    if (!epcId) return;

    const checkPreferencesStatus = async () => {
      try {
        const res = await axios.get(
          `${API_URL}/india/v1/epc/preferences/check-status?epc_id=${epcId}`,
          { withCredentials: true }
        );
        if (res.data?.status === "success" && res.data?.data) {
          const { show_first_login_popup, show_new_kits_alert, new_kits } = res.data.data;
          if (show_first_login_popup) {
            setShowPreferenceModal(true);
          } else if (show_new_kits_alert && new_kits && new_kits.length > 0) {
            setNewKitsList(new_kits);
            setShowNewKitModal(true);
          }
        }
      } catch (err) {
        console.error("Preferences status check error:", err);
      }
    };

    checkPreferencesStatus();
  }, [isAuthenticated, user, API_URL]);

  // Determine if logged-in EPC user was onboarded via a Franchisee Partner
  const isFranchiseeEpc = Boolean(
    isAuthenticated && (
      user?.reseller?.business_name ||
      user?.reseller ||
      user?.onboarding_source === 'reseller' ||
      user?.onboarding_source === 'franchisee' ||
      user?.onboarded_by_reseller_id ||
      user?.primary_reseller_id
    )
  );

  // Menu items for Direct EPC Solar Store
  const location = useLocation();
  const cart = useSelector((state) => state.slice.cart || []);
  const cartCount = cart.length;
  const [sidebarCounts, setSidebarCounts] = useState({
    quotations_count: 0,
    po_orders_count: 0,
    track_status_count: 0,
  });

  const seenStorageKey = `solarkits_epc_seen_counts_${user?._id || user?.id || "guest"}`;
  const [seenCounts, setSeenCounts] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(seenStorageKey) || "{}");
    } catch {
      return {};
    }
  });

  const lastSidebarFetchRef = useRef(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    const fetchCounts = (force = false) => {
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (!force && now - lastSidebarFetchRef.current < 10000) return;
      lastSidebarFetchRef.current = now;
      axiosInstance
        .get("/india/v1/shop/epc/sidebar-counts")
        .then((res) => {
          if (res.data?.data) setSidebarCounts(res.data.data);
        })
        .catch(() => { });
    };
    const onSidebarRefresh = () => fetchCounts(true);
    window.addEventListener("epc-sidebar-counts-refresh", onSidebarRefresh);
    const idleId = setTimeout(() => fetchCounts(true), 800);
    return () => {
      window.removeEventListener("epc-sidebar-counts-refresh", onSidebarRefresh);
      clearTimeout(idleId);
    };
  }, [isAuthenticated]);

  useSmartAutoRefresh(["orders", "epcs", "kyc", "warehouses", "quotes", "accounts", "notifications"], () => {
    if (isAuthenticated) {
      window.dispatchEvent(new Event("epc-sidebar-counts-refresh"));
    }
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    const now = Date.now();
    if (now - lastSidebarFetchRef.current < 10000) return;
    lastSidebarFetchRef.current = now;
    axiosInstance
      .get("/india/v1/shop/epc/sidebar-counts")
      .then((res) => {
        if (res.data?.data) setSidebarCounts(res.data.data);
      })
      .catch(() => { });
  }, [isAuthenticated, location.pathname]);

  useEffect(() => {
    const liveMap = {
      "/cart": cartCount,
      "/my-quotes": sidebarCounts.quotations_count,
      "/po-orders": sidebarCounts.po_orders_count,
      "/track-status": sidebarCounts.track_status_count,
    };
    const path = location.pathname;
    if (!(path in liveMap)) return;
    const liveVal = liveMap[path] || 0;
    setSeenCounts((prev) => {
      if (prev[path] === liveVal) return prev;
      const next = { ...prev, [path]: liveVal };
      try {
        localStorage.setItem(seenStorageKey, JSON.stringify(next));
      } catch { }
      return next;
    });
  }, [location.pathname, cartCount, sidebarCounts, seenStorageKey]);

  const getBadgeMeta = (path, liveCount) => {
    if (!isAuthenticated || !liveCount) return { badgeCount: 0, isNew: false };
    const seen = seenCounts[path] ?? 0;
    return {
      badgeCount: liveCount,
      isNew: liveCount > seen,
    };
  };

  const [enableKnowMyMargin, setEnableKnowMyMargin] = useState(true);

  const refreshFeatureFlags = useCallback(() => {
    axiosInstance
      .get("/india/v1/shop/feature-flags")
      .then((res) => {
        if (res.data?.data && typeof res.data.data.enable_know_my_margin === "boolean") {
          setEnableKnowMyMargin(res.data.data.enable_know_my_margin);
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    refreshFeatureFlags();
  }, [refreshFeatureFlags]);

  const menuItems = useMemo(() => {
    const canViewCatalog = !isAuthenticated || hasPermission(user, "can_view_catalog");
    const canCartOrCheckout = !isAuthenticated || hasPermission(user, "can_add_to_cart") || hasPermission(user, "can_checkout");
    const canViewOrders = !isAuthenticated || hasPermission(user, "can_view_orders");

    const defaultGroup = [
      ...(canViewCatalog ? [{ name: t("nav_combo_kit"), icon: <FaSolarPanel />, path: "/preconfigured-combo-kit" }] : []),
      ...(enableKnowMyMargin && canViewCatalog ? [{ name: t("nav_know_margin"), icon: <FiTrendingUp />, path: "/know-my-margin" }] : []),
      ...(canCartOrCheckout ? [{ name: t("nav_cart"), icon: <MdShoppingCart />, path: "/cart", requiresAuth: true, ...getBadgeMeta("/cart", cartCount) }] : []),
    ];

    if (isAuthenticated) {
      if (canCartOrCheckout) {
        defaultGroup.push({
          name: t("nav_my_offers"),
          icon: <FaGift />,
          path: "/my-offers",
          requiresAuth: true,
        });
      }
      if (canViewOrders || hasPermission(user, "can_checkout")) {
        defaultGroup.push({
          name: t("nav_quotations"),
          icon: <FaFileInvoiceDollar />,
          path: "/my-quotes",
          requiresAuth: true,
          ...getBadgeMeta("/my-quotes", sidebarCounts.quotations_count),
        });
      }
      if (canViewOrders) {
        defaultGroup.push({
          name: t("nav_po_orders"),
          icon: <FaShoppingBag />,
          path: "/po-orders",
          requiresAuth: true,
          ...getBadgeMeta("/po-orders", sidebarCounts.po_orders_count),
        });
      }
    }

    return [
      defaultGroup,
      [
        { name: t("nav_knowledge_center"), icon: <FaGraduationCap />, path: "/knowledge-center", requiresAuth: true },
        ...(!isAuthenticated || canViewOrders
          ? [{
            name: t("nav_track_status"),
            icon: <MdListAlt />,
            path: "/track-status",
            requiresAuth: true,
            ...getBadgeMeta("/track-status", sidebarCounts.track_status_count),
          }]
          : []),
      ],
    ];
  }, [isAuthenticated, user, cartCount, sidebarCounts, seenCounts, enableKnowMyMargin, t]);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
      if (mobile) setIsOpen(false);
      else setIsOpen(true);
    };
    window.addEventListener("resize", handleResize);
    handleResize();
    return () => window.removeEventListener("resize", handleResize);
  }, [dispatch]);

  const refreshAllStoreData = useCallback(() => {
    refreshFeatureFlags();
    dispatch(fetchShopHierarchy());
    if (selectedDistrict?.id) {
      dispatch(getAvailableKitData({ districtId: selectedDistrict.id }));
      dispatch(getBulkKitBuyData({ districtId: selectedDistrict.id }));
      dispatch(fetchLiveInventory({ districtId: selectedDistrict.id }));
    } else {
      dispatch(getAvailableKitData());
      dispatch(getBulkKitBuyData());
      dispatch(fetchLiveInventory({}));
    }
  }, [selectedDistrict?.id, dispatch, refreshFeatureFlags]);

  // Load hierarchy and kits when district changes
  useEffect(() => {
    refreshAllStoreData();
  }, [refreshAllStoreData]);

  // Track routes that display live stock counts
  const isStockRoute = useMemo(() => {
    const p = location.pathname;
    return (
      p === "/" ||
      p.startsWith("/dashboard") ||
      p.startsWith("/preconfigured") ||
      p.startsWith("/custom-combo-kit") ||
      p.startsWith("/solar-bos-kit") ||
      p.startsWith("/bulk-buy") ||
      p.startsWith("/cart") ||
      p.startsWith("/request-order") ||
      p.startsWith("/checkout") ||
      p.startsWith("/compare")
    );
  }, [location.pathname]);

  // Event-driven auto-refresh whenever Admin updates rates, quantities/inventory, MOQ, Bulk PO, Loose, BOS, variants, or coupons
  useSmartAutoRefresh(
    ["kits", "variants", "bos", "cluster_pricing", "coupons", "feature_flags", "warehouses", "orders"],
    () => {
      refreshAllStoreData();
    }
  );

  useEffect(() => {
    if (!isStockRoute) return;
    const poll = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (selectedDistrict?.id) {
        dispatch(fetchLiveInventory({ districtId: selectedDistrict.id }));
      } else {
        dispatch(fetchLiveInventory({}));
      }
    };

    const initialTimer = setTimeout(poll, 1200);
    const onVisibility = () => {
      if (document.visibilityState === "visible") poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(initialTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [selectedDistrict?.id, dispatch, isStockRoute]);

  return (
    <div className="flex h-screen bg-bg text-text-primary transition-colors duration-200">
      {/* Sidebar */}
      <Drawer isOpen={isOpen} setIsOpen={setIsOpen} isMobile={isMobile} menuItems={menuItems} />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <FestivalAnnouncementBar site="solar-store" isLoggedIn={true} />
        <Header isOpen={isOpen} setIsOpen={setIsOpen} isMobile={isMobile} />

        <main className="flex-1 min-w-0 p-3 sm:p-4 overflow-y-auto scrollbar-hover">
          <Suspense fallback={<div className="p-8 text-center text-sm text-text-secondary">{t("common_loading")}</div>}>
            <Routes>
              {/* Default and Dashboard routes directly open Solar Combo Kit */}
              <Route path="/" element={<PreconfiguredComboKit />} />
              <Route path="/dashboard" element={<PreconfiguredComboKit />} />
              <Route path="/dashboard/*" element={<PreconfiguredComboKit />} />

              {/* Direct EPC Store Kit Routes */}
              <Route path="/shop" element={<PreconfiguredComboKit />} />
              <Route path="/compare" element={<CompareKitsPage />} />
              <Route path="/preconfigured-combo-kit" element={<PreconfiguredComboKit />} />
              <Route path="/custom-combo-kit" element={<ProtectedRoute><CustomComboKit /></ProtectedRoute>} />
              {/* <Route path="/solar-bos-kit" element={<ProtectedRoute><SolarBosKit /></ProtectedRoute>} /> */}

              {/* Know My Margin Calculator Module */}
              <Route
                path="/know-my-margin/*"
                element={enableKnowMyMargin ? <KnowMyMargin /> : <Navigate to="/preconfigured-combo-kit" replace />}
              />
              <Route
                path="/know-my-margin"
                element={enableKnowMyMargin ? <KnowMyMargin /> : <Navigate to="/preconfigured-combo-kit" replace />}
              />

              {/* Trial Kit Module Redirect: Connected directly via Combokit Display */}
              <Route path="/trial-kits" element={<Navigate to="/preconfigured-combo-kit" replace />} />

              {/* Franchisee Product Catalogue & PO Lifecycle */}
              <Route path="/epc-catalogue" element={<ProtectedRoute><EpcCatalogue /></ProtectedRoute>} />
              <Route path="/po-orders" element={<ProtectedRoute><EpcPoAllocations /></ProtectedRoute>} />
              <Route path="/po-allocations" element={<ProtectedRoute><EpcPoAllocations /></ProtectedRoute>} />
              <Route path="/my-quotes" element={<ProtectedRoute><EpcQuotations /></ProtectedRoute>} />
              <Route path="/my-quotes/:id" element={<ProtectedRoute><EpcQuoteDetail /></ProtectedRoute>} />
              <Route path="/epc-quotes" element={<ProtectedRoute><EpcQuotations /></ProtectedRoute>} />
              <Route path="/epc-quotes/:id" element={<ProtectedRoute><EpcQuoteDetail /></ProtectedRoute>} />
              <Route path="/quotations" element={<Navigate to="/my-quotes?tab=po_quotes" replace />} />

              <Route path="/bulk-buy" element={<ProtectedRoute><BulkBuy /></ProtectedRoute>} />
              <Route path="/request-order" element={<ProtectedRoute><BulkOrderCart /></ProtectedRoute>} />
              <Route path="/cart" element={<ProtectedRoute><Cart /></ProtectedRoute>} />
              <Route path="/knowledge-center" element={<ProtectedRoute><KnowledgeCenter /></ProtectedRoute>} />
              <Route path="/how-to-use" element={<ProtectedRoute><KnowledgeCenter /></ProtectedRoute>} />
              <Route path="/tutorials" element={<ProtectedRoute><KnowledgeCenter /></ProtectedRoute>} />
              <Route path="/store-locator" element={<StoreLocatorPage />} />
              <Route path="/find-store" element={<StoreLocatorPage />} />
              <Route path="/stores" element={<StoreLocatorPage />} />
              <Route path="/checkout" element={<ProtectedRoute><CheckOut /></ProtectedRoute>} />
              <Route path="/track-status" element={<ProtectedRoute><ProjectOrderStatus /></ProtectedRoute>} />
              <Route path="/track-order" element={<ProtectedRoute><ProjectOrderStatus /></ProtectedRoute>} />
              <Route path="/order-status" element={<ProtectedRoute><ProjectOrderStatus /></ProtectedRoute>} />
              <Route path="/dashboard/order-status" element={<ProtectedRoute><ProjectOrderStatus /></ProtectedRoute>} />

              {/* EPC Profile: Multi-State GST & Home Office Tagging */}
              <Route path="/profile" element={<ProtectedRoute><EpcProfile /></ProtectedRoute>} />
              <Route path="/my-profile" element={<ProtectedRoute><EpcProfile /></ProtectedRoute>} />
              <Route path="/my-offers" element={<ProtectedRoute><MyOffers /></ProtectedRoute>} />

              {/* EPC Team: Create Users with Activated District Scoping */}
              <Route path="/users/create" element={<ProtectedRoute><EpcTeamUsers /></ProtectedRoute>} />
              <Route path="/users" element={<ProtectedRoute><EpcTeamUsers /></ProtectedRoute>} />
              <Route path="/create-users" element={<ProtectedRoute><EpcTeamUsers /></ProtectedRoute>} />

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      {/* Location change warning dialog — rendered at root level */}
      <LocationChangeCartWarning />

      {/* EPC First-time Onboarding Industry & Kit Preference Modal */}
      <EpcBusinessPreferenceModal
        isOpen={showPreferenceModal && !isLanguagePickerOpen}
        onClose={() => setShowPreferenceModal(false)}
        onSubmitted={() => setShowPreferenceModal(false)}
      />

      {/* New Kit Launch Introduction Alert Modal */}
      <NewKitIntroductionModal
        isOpen={showNewKitModal && !isLanguagePickerOpen}
        newKits={newKitsList}
        onClose={() => setShowNewKitModal(false)}
        onAdded={() => {
          // Kit successfully added to preferences
        }}
      />

      {/* Master Welcome Shell Guided Tour (Header + Sidebar) — Priority 3 after Language Picker & Onboarding Modals */}
      {isAuthenticated && (
        <GuidedSpotlightTour
          tourId="welcome_shell"
          steps={EPC_TOUR_REGISTRY.welcome_shell.steps}
          ready={isAuthenticated && !isLanguagePickerOpen && !showPreferenceModal && !showNewKitModal}
          delayMs={1200}
          onEnsureDrawerOpen={() => {
            if (isMobile) setIsOpen(true);
          }}
          onCloseDrawer={() => {
            if (isMobile) setIsOpen(false);
          }}
        />
      )}
    </div>
  );
}
