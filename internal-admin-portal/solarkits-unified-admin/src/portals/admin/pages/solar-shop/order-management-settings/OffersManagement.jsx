import { useState, useEffect, useRef } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import {
  FaTag, FaPlus, FaTrash, FaEdit, FaCalendarAlt,
  FaCheckCircle, FaRegTimesCircle, FaMapMarkerAlt, FaBell, FaTimes
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import Loader from "@/components/Loader";
import CustomInput from "@/components/CustomInput";
import Dropdown from "@/components/Dropdown";
import ToggleButton from "@/components/ToggleButton";
import MultiSelectDropdownWithSearchInput from "@/components/MultiSelectDropdownWithSearchInput";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";
import ParticularEpcCouponsTab from "./components/ParticularEpcCouponsTab";
import WelcomeProfileCouponsTab from "./components/WelcomeProfileCouponsTab";

const API_URL = import.meta.env.VITE_API_URL;

export default function OffersManagement() {
  const { countryName } = useParams();
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const token = useSelector((state) => state.auth.token);
  const todayStr = new Date().toISOString().split('T')[0];

  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Geolocation & Filter State (Warehouse First -> Multi-Select States -> Franchisee Cluster)
  const [activeCountries, setActiveCountries] = useState([]);
  const [states, setStates] = useState([]);
  const [allWarehouses, setAllWarehouses] = useState([]);
  const [allClusters, setAllClusters] = useState([]);
  const [availableStates, setAvailableStates] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [comboKits, setComboKits] = useState([]);
  const [warehouseFilter, setWarehouseFilter] = useState("ALL");
  const [stateFilters, setStateFilters] = useState([]);
  const [clusterFilter, setClusterFilter] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const moduleUniqueId = "ADM_ORDER_SETTINGS";

  // Tab, SSE Alert & Dashboard State
  const initialTab = searchParams.get("tab") || "master";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [subtabRefreshTrigger, setSubtabRefreshTrigger] = useState(0);
  const [cartAlertPopup, setCartAlertPopup] = useState(null);
  const [personalOfferContext, setPersonalOfferContext] = useState(null);
  const [tabCounts, setTabCounts] = useState({
    master_count: 0,
    particular_epc_carts_count: 0,
    particular_epc_awaiting_count: 0,
    welcome_coupons_count: 0
  });

  // Form modal visibility
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [conflictState, setConflictState] = useState(null);
  const [overrideReason, setOverrideReason] = useState("");

  // Form State
  const [formData, setFormData] = useState({
    offer_name: "",
    banner_title: "",
    banner_description: "",
    reward_range_min: "",
    reward_range_max: "",
    offer_type: "discount",
    discount_type: "flat",
    discount_value: "",
    min_order_value: "",
    max_discount_cap: "",
    start_date: "",
    end_date: "",
    customer_category: "all",
    customer_type: "all",
    coupon_code: "",
    priority: 4,
    stackable: false,
    is_active: true,
    status: "active",
    max_qty: "",
    min_order_qty: "1",
    order_tier: "all",
    total_usage_limit: "",
    per_user_limit: "1",
    applicable_scope: "all_kits",
    products_applicable: [],
    region_scope: "selected_filter",
    applicable_states: [],
    applicable_warehouses: [],
    applicable_clusters: [],
    notification_settings: {
      enabled: false,
      channels: ["platform_profile"],
      repeat_interval_days: 3,
      expiry_alert_days_before: [7, 3, 1],
      custom_message: ""
    }
  });

  // 1. Fetch countries and live State -> Warehouse -> FranchiseeCluster masters
  useEffect(() => {
    const fetchGeoData = async () => {
      try {
        const [countriesRes, filterRes] = await Promise.all([
          axios.get(
            `${API_URL}/geolocation/active-countries?unique_id=${moduleUniqueId}&req_for=view`,
            { headers: authHeaderObj() }
          ),
          axios.get(
            `${API_URL}/solarshop/kit-cluster-auth/filter-options?unique_id=${moduleUniqueId}&req_for=view`,
            { headers: authHeaderObj() }
          )
        ]);
        const countriesList = countriesRes.data?.countries || [];
        setActiveCountries(countriesList);

        const filterData = filterRes.data?.data || {};
        const liveStates = filterData.states || [];
        const liveWarehouses = filterData.warehouses || [];
        const liveClusters = filterData.clusters || liveStates.flatMap((s) => s.clusters || []);
        setStates(liveStates);
        setAllWarehouses(liveWarehouses);
        setAllClusters(liveClusters);
      } catch (err) {
        console.error("Error fetching live geo/warehouse/cluster data in offers:", err);
      }
    };
    if (token) {
      fetchGeoData();
      setWarehouseFilter("ALL");
      setStateFilters([]);
      setClusterFilter("");
      setDistrictFilter("");
    }
  }, [token, countryName]);

  // 2. Cascade Warehouse -> Available States (Multi-Select)
  useEffect(() => {
    if (!warehouseFilter) {
      setAvailableStates([]);
      setClusters([]);
      setStateFilters([]);
      setClusterFilter("");
      return;
    }
    if (warehouseFilter === "ALL") {
      setAvailableStates(states);
      setStateFilters([]);
      setClusterFilter("ALL");
      return;
    }

    const whObj = allWarehouses.find((w) => String(w.id || w.warehouse_id) === String(warehouseFilter));
    const whStateNames = new Set((whObj?.states || []).map((st) => String(st).trim().toLowerCase()));
    const whClusterIds = new Set((whObj?.franchise_cluster_ids || []).map(String));

    const clusterStateIds = new Set(
      allClusters
        .filter((c) => whClusterIds.has(String(c.id || c.cluster_id)) || (c.warehouse_ids || []).map(String).includes(String(warehouseFilter)))
        .map((c) => String(c.state_id))
        .filter(Boolean)
    );

    const matchedStates = states.filter((s) => {
      const sid = String(s.id || s._id);
      const sname = String(s.name || s.state_name || "").trim().toLowerCase();
      return whStateNames.has(sname) || clusterStateIds.has(sid);
    });

    setAvailableStates(matchedStates.length > 0 ? matchedStates : states);
    setStateFilters([]);
    setClusterFilter("");
    setDistrictFilter("");
  }, [warehouseFilter, allWarehouses, states, allClusters]);

  // 3. Cascade Warehouse + Multi-Selected States -> Franchisee Clusters
  useEffect(() => {
    if (!warehouseFilter || warehouseFilter === "ALL") {
      setClusters(warehouseFilter === "ALL" ? allClusters : []);
      if (warehouseFilter !== "ALL") setClusterFilter("");
      return;
    }

    const whObj = allWarehouses.find((w) => String(w.id || w.warehouse_id) === String(warehouseFilter));
    const whClusterSet = new Set((whObj?.franchise_cluster_ids || []).map(String));

    let filtered = allClusters.filter(
      (c) => whClusterSet.has(String(c.id || c.cluster_id)) || (c.warehouse_ids || []).map(String).includes(String(warehouseFilter))
    );
    if (filtered.length === 0) {
      // Fallback by warehouse state names
      const whStateNames = new Set((whObj?.states || []).map((st) => String(st).trim().toLowerCase()));
      filtered = allClusters.filter((c) => whStateNames.has(String(c.state_name || "").trim().toLowerCase()));
    }

    if (stateFilters.length > 0) {
      const selectedStateSet = new Set(stateFilters.map(String));
      const selectedStateNames = new Set(
        states
          .filter((s) => selectedStateSet.has(String(s.id || s._id)))
          .map((s) => String(s.name || s.state_name || "").trim().toLowerCase())
      );
      filtered = filtered.filter(
        (c) => selectedStateSet.has(String(c.state_id)) || selectedStateNames.has(String(c.state_name || "").trim().toLowerCase())
      );
    }

    setClusters(filtered);
    setClusterFilter("");
    setDistrictFilter("");
  }, [warehouseFilter, stateFilters, allWarehouses, states, allClusters]);

  const lastKitsFetchKeyRef = useRef("");

  // 3. Lazy-fetch combo kits ONLY when Create/Edit Offer modal is opened (avoids loading 77k+ kits on page mount)
  useEffect(() => {
    if (!showModal || personalOfferContext) return;
    const fetchKits = async () => {
      const currentCountryObj = activeCountries.find(
        c => c.name.toLowerCase() === (countryName || "india").toLowerCase()
      );
      if (!currentCountryObj) return;
      const cacheKey = `${currentCountryObj.id}|${clusterFilter || "ALL"}|${warehouseFilter || "ALL"}`;
      if (lastKitsFetchKeyRef.current === cacheKey && comboKits.length > 0) return;
      try {
        let kitsList = [];
        if (clusterFilter && clusterFilter !== "ALL") {
          const whParam = warehouseFilter && warehouseFilter !== "ALL" ? `&warehouse_id=${warehouseFilter}` : "";
          const authRes = await axios.get(
            `${API_URL}/solarshop/kit-cluster-auth/cluster-kits?unique_id=${moduleUniqueId}&req_for=view&cluster_id=${clusterFilter}${whParam}`,
            { headers: authHeaderObj() }
          ).catch(() => null);
          const rawAuthKits = authRes?.data?.data?.kits || authRes?.data?.data || [];
          if (Array.isArray(rawAuthKits)) {
            kitsList = rawAuthKits
              .filter((k) => k.is_authorized !== false)
              .filter((k) => !warehouseFilter || warehouseFilter === "ALL" || (k.warehouses || []).some((w) => String(w.id || w._id) === String(warehouseFilter)))
              .map((k) => ({
                _id: k.kit_id || k._id || k.id,
                id: k.kit_id || k.id || k._id,
                name: k.kit_name || k.name,
                capacity: k.capacity_kw || k.capacity || 1,
                order_quantities: k.order_quantities || [],
                loose_moq: k.loose_moq ?? (Array.isArray(k.order_quantities) ? k.order_quantities[0] : null),
                bulk_po_quantities: k.bulk_po_quantities || (Array.isArray(k.order_quantities) ? k.order_quantities.slice(1) : [])
              }))
              .filter((k) => k.id && k.name);
          }
        } else {
          const isIndia = currentCountryObj.iso2?.toLowerCase() === "in";
          const kitEndpoint = isIndia ? "combo-kits/india/get-kits" : "combo-kits/get-kits";
          const res = await axios.get(
            `${API_URL}/${kitEndpoint}?unique_id=${moduleUniqueId}&req_for=view&is_custom=false&country_id=${currentCountryObj.id}`,
            { headers: authHeaderObj() }
          );
          if (res.data?.status === "success") {
            kitsList = (res.data.data || []).map((k) => ({
              ...k,
              id: k.id || k._id,
              capacity: k.capacity_kw || k.capacity || 1,
              order_quantities: k.order_quantities || [],
              loose_moq: k.loose_moq ?? (Array.isArray(k.order_quantities) ? k.order_quantities[0] : null),
              bulk_po_quantities: k.bulk_po_quantities || (Array.isArray(k.order_quantities) ? k.order_quantities.slice(1) : [])
            }));
          }
        }
        setComboKits(kitsList);
        lastKitsFetchKeyRef.current = cacheKey;
      } catch (err) {
        console.error("Error loading combo kits in offers:", err);
      }
    };

    if (activeCountries.length > 0) {
      fetchKits();
    }
  }, [showModal, personalOfferContext, activeCountries, countryName, clusterFilter, warehouseFilter]);

  const fetchOffers = async () => {
    if (!warehouseFilter) {
      setOffers([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({
        req_for: "view",
        unique_id: moduleUniqueId,
        is_personal_epc_offer: "false"
      });
      if (warehouseFilter && warehouseFilter !== "ALL") params.set("warehouse_id", warehouseFilter);
      if (stateFilters.length > 0) params.set("state_ids", stateFilters.join(","));
      if (clusterFilter && clusterFilter !== "ALL") params.set("cluster_id", clusterFilter);

      const res = await axios.get(`${API_URL}/solarshop/offers?${params.toString()}`, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        setOffers(res.data.data || []);
      }
    } catch (error) {
      console.error("Error loading offers:", error);
      dispatch(setAlert({ type: "error", message: "Failed to load offers." }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token && warehouseFilter) {
      fetchOffers();
    } else {
      setOffers([]);
    }
  }, [token, warehouseFilter, stateFilters.join(","), clusterFilter]);

  const fetchDashboardStats = async () => {
    setDashboardLoading(true);
    try {
      const res = await axios.get(`${API_URL}/solarshop/offers/dashboard-stats?unique_id=${moduleUniqueId}&req_for=view`, {
        headers: authHeaderObj()
      });
      if (res.data?.success) {
        setDashboardStats(res.data.data);
      }
    } catch (err) {
      console.error("Error fetching coupon dashboard stats:", err);
    } finally {
      setDashboardLoading(false);
    }
  };

  const fetchTabCounts = async () => {
    try {
      const res = await axios.get(`${API_URL}/solarshop/offers/tab-counts?unique_id=${moduleUniqueId}&req_for=view`, {
        headers: authHeaderObj()
      });
      if (res.data?.data) {
        setTabCounts(res.data.data);
      }
    } catch {
      // silent
    }
  };

  useEffect(() => {
    if (token) {
      fetchTabCounts();
    }
  }, [token]);

  useEffect(() => {
    if (activeTab === "dashboard" && token) {
      fetchDashboardStats();
    }
  }, [activeTab, token]);

  useSmartAutoRefresh(["coupons", "epcs", "orders"], () => {
    fetchTabCounts();
    if (warehouseFilter) fetchOffers();
    if (activeTab === "dashboard") fetchDashboardStats();
    setSubtabRefreshTrigger((n) => n + 1);
  });

  // Real-time SSE listener for new EPC add-to-cart alerts
  useEffect(() => {
    if (!token) return;
    const streamUrl = `${API_URL}/notifications/stream`;
    let es;
    try {
      es = new EventSource(streamUrl);
      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          const alertType = data.notification?.metadata?.alert_type;
          if (
            data?.type === "NEW_NOTIFICATION" &&
            ["EPC_CART_ADDED", "EPC_COUPON_ACCEPTED", "EPC_COUPON_CLAIMED"].includes(alertType)
          ) {
            setCartAlertPopup(data.notification);
            fetchTabCounts();
            setSubtabRefreshTrigger((n) => n + 1);
          }
        } catch {
          // ignore keepalive/non-JSON
        }
      };
    } catch {
      // ignore SSE setup errors
    }
    return () => {
      if (es) es.close();
    };
  }, [token]);

  const handleOpenAdd = () => {
    setEditingId(null);
    setPersonalOfferContext(null);
    setFormData({
      offer_name: "",
      offer_type: "discount",
      discount_type: "flat",
      discount_value: "",
      min_order_value: "",
      max_discount_cap: "",
      start_date: "",
      end_date: "",
      customer_category: "all",
      customer_type: "all",
      coupon_code: "",
      priority: 4,
      stackable: false,
      is_active: true,
      status: "active",
      max_qty: "",
      min_order_qty: "1",
      order_tier: "all",
      total_usage_limit: "",
      per_user_limit: "1",
      applicable_scope: "all_kits",
      products_applicable: [],
      region_scope: (warehouseFilter && warehouseFilter !== "ALL") || stateFilters.length > 0 || (clusterFilter && clusterFilter !== "ALL") ? "selected_filter" : "pan_platform",
      applicable_states: stateFilters || [],
      applicable_warehouses: warehouseFilter && warehouseFilter !== "ALL" ? [warehouseFilter] : [],
      applicable_clusters: clusterFilter && clusterFilter !== "ALL" ? [clusterFilter] : []
    });
    setConflictState(null);
    setOverrideReason("");
    setShowModal(true);
  };

  const handleOpenPersonalOffer = (epcCartRow) => {
    setConflictState(null);
    setOverrideReason("");
    setEditingId(null);
    setPersonalOfferContext(epcCartRow);
    const cartItems = epcCartRow.cart_items || [];
    const cartKitIds = Array.from(
      new Set(cartItems.map((i) => i.kit_id).filter(Boolean).map(String))
    );
    const totalCartQty = epcCartRow.total_qty || cartItems.reduce((s, i) => s + Number(i.qty || 0), 0) || 1;
    const rawTiers = Array.from(new Set(cartItems.map((i) => {
      const t = String(i.order_tier || "").toLowerCase();
      if (t.includes("bulk") || t.includes("po")) return "bulk_po";
      if (t.includes("loose")) return "loose";
      return "all";
    })));
    const detectedTier = rawTiers.length === 1 ? rawTiers[0] : "all";
    const randomCode = `EPC${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const tomorrow = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    setFormData({
      offer_name: `Personal Offer - ${epcCartRow.epc_name || "EPC"}`,
      offer_type: "coupon",
      discount_type: "flat",
      discount_value: "",
      min_order_value: epcCartRow.cart_subtotal > 0 ? String(Math.round(epcCartRow.cart_subtotal)) : "",
      max_discount_cap: "",
      start_date: todayStr,
      end_date: tomorrow,
      customer_category: "all",
      customer_type: "epc",
      coupon_code: randomCode,
      priority: 3,
      stackable: false,
      is_active: true,
      status: "active",
      max_qty: "",
      min_order_qty: String(totalCartQty),
      order_tier: detectedTier,
      total_usage_limit: "1",
      per_user_limit: "1",
      applicable_scope: cartKitIds.length > 0 ? "selected_kits" : "all_kits",
      products_applicable: cartKitIds,
      send_channels: ["email", "whatsapp", "platform_profile"]
    });
    setShowModal(true);
  };

  const handleOpenWelcomeOffer = () => {
    setEditingId(null);
    setPersonalOfferContext(null);
    setFormData({
      offer_name: "Profile Completion Coupon",
      offer_type: "profile_completion_coupon",
      discount_type: "flat",
      discount_value: "",
      min_order_value: "",
      max_discount_cap: "",
      start_date: todayStr,
      end_date: "",
      customer_category: "all",
      customer_type: "new_epc",
      coupon_code: "PROFILE500",
      priority: 3,
      stackable: false,
      is_active: true,
      status: "active",
      max_qty: "",
      min_order_qty: "1",
      order_tier: "all",
      total_usage_limit: "",
      per_user_limit: "1",
      applicable_scope: "all_kits",
      products_applicable: [],
      region_scope: "pan_platform",
      notification_settings: {
        enabled: false,
        channels: ["platform_profile"],
        repeat_interval_days: 3,
        expiry_alert_days_before: [7, 3, 1],
        custom_message: ""
      }
    });
    setShowModal(true);
  };

  const handleOpenEdit = (offer) => {
    setConflictState(null);
    setOverrideReason("");
    setEditingId(offer.id || offer._id);
    setFormData({
      offer_name: offer.offer_name,
      banner_title: offer.banner_title || "",
      banner_description: offer.banner_description || "",
      reward_range_min: offer.reward_range_min ?? "",
      reward_range_max: offer.reward_range_max ?? "",
      offer_type: offer.offer_type,
      discount_type: offer.discount_type || "flat",
      discount_value: offer.discount_value,
      min_order_value: offer.min_order_value ?? "",
      max_discount_cap: offer.max_discount_cap ?? "",
      start_date: offer.start_date ? new Date(offer.start_date).toISOString().split('T')[0] : "",
      end_date: offer.end_date ? new Date(offer.end_date).toISOString().split('T')[0] : "",
      customer_category: offer.customer_category || "all",
      customer_type: offer.customer_type || "all",
      coupon_code: offer.coupon_code || "",
      priority: offer.priority,
      stackable: offer.stackable || false,
      is_active: offer.is_active !== undefined ? offer.is_active : true,
      status: offer.status || "active",
      max_qty: offer.max_qty || "",
      min_order_qty: offer.min_order_qty ?? "1",
      order_tier: offer.order_tier || "all",
      total_usage_limit: offer.total_usage_limit ?? "",
      per_user_limit: offer.per_user_limit ?? "1",
      applicable_scope: offer.applicable_scope || (offer.products_applicable?.length ? "selected_kits" : "all_kits"),
      products_applicable: offer.products_applicable || [],
      region_scope: (!offer.cluster_id && !(offer.applicable_clusters?.length) && !(offer.applicable_warehouses?.length) && !(offer.applicable_states?.length))
        ? "pan_platform"
        : "selected_filter",
      applicable_states: (offer.applicable_states || []).map(String),
      applicable_warehouses: (offer.applicable_warehouses || []).map(String),
      applicable_clusters: offer.applicable_clusters?.length
        ? offer.applicable_clusters.map(String)
        : (offer.cluster_id ? [String(offer.cluster_id)] : []),
      single_use_scope: offer.single_use_scope || "per_order",
      display_settings: {
        display_outside_login: Boolean(offer.display_settings?.display_outside_login),
        display_inside_epc_login: offer.display_settings?.display_inside_epc_login !== false,
        display_as_banner: Boolean(offer.display_settings?.display_as_banner),
        display_in_coupon_listing: offer.display_settings?.display_in_coupon_listing !== false,
        cta_label: offer.display_settings?.cta_label || "",
        cta_destination: offer.display_settings?.cta_destination || "",
        display_priority: offer.display_settings?.display_priority ?? 10,
      },
      notification_settings: {
        enabled: Boolean(offer.notification_settings?.enabled),
        channels: Array.isArray(offer.notification_settings?.channels) ? offer.notification_settings.channels : ["platform_profile"],
        repeat_interval_days: offer.notification_settings?.repeat_interval_days ?? 3,
        expiry_alert_days_before: Array.isArray(offer.notification_settings?.expiry_alert_days_before) ? offer.notification_settings.expiry_alert_days_before : [7, 3, 1],
        custom_message: offer.notification_settings?.custom_message || ""
      }
    });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.offer_name || !formData.discount_value || !formData.start_date || !formData.end_date) {
      dispatch(setAlert({ type: "warning", message: "Please fill in all required fields." }));
      return;
    }
    if (['coupon', 'welcome_offer', 'profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type) && !formData.coupon_code) {
      dispatch(setAlert({ type: "warning", message: "Coupon code is required for Coupon offers." }));
      return;
    }

    const todayStr = new Date().toISOString().split('T')[0];
    if (formData.start_date < todayStr) {
      dispatch(setAlert({ type: "warning", message: "Start date must be today or a future date." }));
      return;
    }
    if (formData.end_date <= formData.start_date) {
      dispatch(setAlert({ type: "warning", message: "End date must be after the start date." }));
      return;
    }

    setSaving(true);
    try {
      const isPanPlatform = formData.region_scope === "pan_platform" && !personalOfferContext;
      const cleanedProducts = (formData.products_applicable || []).filter((v) => String(v) !== "ALL_KITS");
      const isWelcomeAllKits = ['profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type) && cleanedProducts.length === 0;
      const payload = {
        ...formData,
        cluster_id: (!isPanPlatform && (formData.applicable_clusters?.length > 0 ? formData.applicable_clusters[0] : (clusterFilter && clusterFilter !== "ALL" ? clusterFilter : null))) || null,
        applicable_clusters: !isPanPlatform
          ? (formData.applicable_clusters?.length > 0 ? formData.applicable_clusters : (clusterFilter && clusterFilter !== "ALL" ? [clusterFilter] : []))
          : [],
        applicable_warehouses: !isPanPlatform
          ? (formData.applicable_warehouses?.length > 0 ? formData.applicable_warehouses : (warehouseFilter && warehouseFilter !== "ALL" ? [warehouseFilter] : []))
          : [],
        applicable_states: !isPanPlatform
          ? (formData.applicable_states?.length > 0 ? formData.applicable_states : (stateFilters.length > 0 ? stateFilters : []))
          : [],
        is_personal_epc_offer: Boolean(personalOfferContext),
        target_epc_ids: personalOfferContext ? [personalOfferContext.epc_id] : [],
        ...(personalOfferContext
          ? {
              send_channels: Array.isArray(formData.send_channels)
                ? formData.send_channels
                : ["email", "whatsapp", "platform_profile"]
            }
          : {}),
        requires_profile_completion: ['profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type),
        source_cart_snapshot: personalOfferContext
          ? {
              kit_ids: (personalOfferContext.cart_items || []).map((i) => i.kit_id).filter(Boolean),
              variant_ids: (personalOfferContext.cart_items || []).map((i) => i.variant_id).filter(Boolean),
              captured_at: new Date(),
              cart_subtotal: Number(personalOfferContext.cart_subtotal || 0)
            }
          : undefined,
        discount_value: Number(formData.discount_value),
        banner_title: formData.banner_title || "",
        banner_description: formData.banner_description || "",
        reward_range_min: formData.reward_range_min !== "" ? Number(formData.reward_range_min) : null,
        reward_range_max: formData.reward_range_max !== "" ? Number(formData.reward_range_max) : null,
        min_order_value: isWelcomeAllKits ? 0 : (formData.min_order_value ? Number(formData.min_order_value) : 0),
        max_discount_cap: formData.max_discount_cap ? Number(formData.max_discount_cap) : null,
        total_usage_limit: formData.total_usage_limit ? Number(formData.total_usage_limit) : null,
        per_user_limit: formData.per_user_limit ? Number(formData.per_user_limit) : 1,
        products_applicable: cleanedProducts,
        applicable_scope: cleanedProducts.length > 0 ? "selected_kits" : "all_kits",
        priority: Number(formData.priority),
        max_qty: formData.offer_type === 'bundle'
          ? Number(formData.min_order_qty || formData.max_qty || 1)
          : (formData.max_qty ? Number(formData.max_qty) : null),
        min_order_qty: isWelcomeAllKits ? 1 : (formData.min_order_qty ? Number(formData.min_order_qty) : 1),
        order_tier: isWelcomeAllKits ? "all" : (formData.order_tier || "all"),
        ...(conflictState?.override_allowed && overrideReason.trim()
          ? { override_conflict: true, override_reason: overrideReason.trim() }
          : {})
      };

      if (editingId) {
        await axios.put(`${API_URL}/solarshop/offers/${editingId}?req_for=edit&unique_id=ADM_ORDER_SETTINGS`, payload, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Offer updated successfully!" }));
      } else {
        const res = await axios.post(`${API_URL}/solarshop/offers?req_for=add&unique_id=ADM_ORDER_SETTINGS`, payload, { headers: authHeaderObj() });
        const ds = res.data?.delivery_status;
        if (personalOfferContext && ds) {
          const wa = ds.whatsapp?.sent ? "WhatsApp ✓" : `WhatsApp (${ds.whatsapp?.reason || "skipped"})`;
          const em = ds.email?.sent ? "Email ✓" : `Email (${ds.email?.reason || "skipped"})`;
          const pp = ds.platform_profile?.sent ? "Profile ✓" : `Profile (${ds.platform_profile?.reason || "skipped"})`;
          dispatch(setAlert({ type: "success", message: `Personal offer sent! ${wa} • ${em} • ${pp}` }));
        } else {
          dispatch(setAlert({ type: "success", message: "Offer created successfully!" }));
        }
      }
      setConflictState(null);
      setOverrideReason("");
      setShowModal(false);
      setPersonalOfferContext(null);
      fetchOffers();
      fetchTabCounts();
      setSubtabRefreshTrigger((n) => n + 1);
    } catch (error) {
      console.error("Error saving offer:", error);
      if (error.response?.status === 409 && error.response?.data?.code === "COUPON_CONFLICT") {
        setConflictState(error.response.data);
      }
      dispatch(setAlert({ type: "error", message: error.response?.data?.message || "Failed to save offer." }));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this offer?")) return;
    try {
      await axios.delete(`${API_URL}/solarshop/offers/${id}?req_for=delete&unique_id=ADM_ORDER_SETTINGS`, { headers: authHeaderObj() });
      dispatch(setAlert({ type: "success", message: "Offer deleted successfully!" }));
      fetchOffers();
    } catch (error) {
      console.error("Error deleting offer:", error);
      dispatch(setAlert({ type: "error", message: "Failed to delete offer." }));
    }
  };

  const getPriorityLabel = (priority) => {
    switch (Number(priority)) {
      case 1: return "1 - Flash Sale (Highest)";
      case 2: return "2 - Buy Pack Offer";
      case 3: return "3 - Coupon Code";
      case 4: return "4 - Standard Discount (Lowest)";
      default: return `${priority}`;
    }
  };

  const getOfferNameLabel = () => {
    if (formData.offer_type === "sales_day") return "Sale Name *";
    return "Offer Name *";
  };

  const getDiscountValueLabel = () => {
    if (formData.offer_type === "bundle") return "Discount Value (per kW) *";
    return "Discount Value *";
  };

  const getMaxQtyLabel = () => {
    if (formData.offer_type === "sales_day") return "Maximum Quantity";
    return "Sales Day Max Quantity Limit";
  };

  return (
    <div className="space-y-6">
      {/* Real-time EPC Add-to-Cart SSE Popup Alert */}
      {cartAlertPopup && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 shadow-md flex flex-wrap items-center justify-between gap-4 animate-in fade-in">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-500 text-white shrink-0 mt-0.5">
              <FaBell />
            </div>
            <div>
              <div className="font-bold text-amber-950 text-sm">{cartAlertPopup.title}</div>
              <div className="text-xs text-amber-900 mt-0.5">{cartAlertPopup.message}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setActiveTab("particular_epc");
                setSubtabRefreshTrigger((n) => n + 1);
                setCartAlertPopup(null);
              }}
            >
              View EPC & Send Offer
            </Button>
            <button
              type="button"
              onClick={() => setCartAlertPopup(null)}
              className="p-2 text-amber-800 hover:text-amber-950"
              aria-label="Dismiss alert"
            >
              <FaTimes />
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex justify-between items-center bg-surface p-6 rounded-xl border border-border shadow-sm">
        <div>
          <h2 className="text-2xl font-bold text-text-primary flex items-center gap-2">
            <FaTag className="text-primary" /> Offers & Promotions Master
          </h2>
          <p className="text-text-secondary text-sm">
            Manage flash sales, coupon codes, personal EPC cart offers, and welcome profile-completion coupons.
          </p>
        </div>
        <Button
          onClick={handleOpenAdd}
          variant="primary"
          leftIcon={<FaPlus />}
          disabled={activeTab === "master" && !warehouseFilter}
          title={activeTab === "master" && !warehouseFilter ? "Please select All Warehouses or a specific Warehouse first" : ""}
        >
          Create Offer
        </Button>
      </div>

      {/* Tabs: Master | Performance Dashboard | Particular EPC Coupons | Welcome & Profile Coupons */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        {[
          {
            id: "master",
            label: "Coupon & Offer Master",
            count: tabCounts.master_count
          },
          {
            id: "dashboard",
            label: "Coupon Performance Dashboard",
            count: null
          },
          {
            id: "particular_epc",
            label: "Particular EPC Coupons",
            count: tabCounts.particular_epc_carts_count,
            newCount: tabCounts.particular_epc_awaiting_count
          },
          {
            id: "welcome",
            label: "Profile Completion Coupon",
            count: tabCounts.welcome_coupons_count
          }
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer inline-flex items-center gap-2 ${
              activeTab === tab.id
                ? "bg-primary text-white shadow-xs"
                : "bg-surface text-text-secondary hover:bg-surface-hover"
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== null && tab.count !== undefined && (
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                activeTab === tab.id
                  ? "bg-white/20 text-white"
                  : "bg-surface-hover text-text-primary border border-border"
              }`}>
                {tab.count}
              </span>
            )}
            {tab.newCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-white animate-pulse">
                {tab.newCount} New
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab !== "dashboard" && (
        <div className="flex flex-wrap items-center gap-3 bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center gap-2 text-text-secondary text-sm font-semibold">
            <FaMapMarkerAlt /> Filter By Location:
          </div>

          <div className="w-52">
            <Dropdown
              placeholder="Select Warehouse"
              options={[
                { text: "All Warehouses (Pan-Country)", value: "ALL" },
                ...allWarehouses.map(w => ({
                  text: w.warehouse_code ? `${w.warehouse_code} - ${w.warehouse_name}` : w.warehouse_name,
                  value: w.id || w.warehouse_id
                }))
              ]}
              value={warehouseFilter}
              onChange={(val) => setWarehouseFilter(val)}
            />
          </div>

          <div className="w-64">
            <MultiSelectDropdownWithSearchInput
              placeholder={!warehouseFilter ? "Select Warehouse first..." : "Select State(s) (Multi-Select)..."}
              options={availableStates.map(s => ({
                text: s.name || s.state_name,
                value: s.id || s._id
              }))}
              values={stateFilters}
              onChange={(vals) => setStateFilters(vals)}
              disabled={!warehouseFilter}
            />
          </div>

          <div className="w-56">
            <Dropdown
              placeholder="Select Franchisee Cluster"
              options={[
                { text: "All Clusters", value: "ALL" },
                ...clusters.map(c => ({
                  text: `${c.cluster_name || c.name}${c.district_names?.length ? ` (${c.district_names.slice(0, 2).join(', ')}${c.district_names.length > 2 ? ` +${c.district_names.length - 2}` : ''})` : ''}`,
                  value: c.id || c.cluster_id
                }))
              ]}
              value={clusterFilter}
              onChange={(val) => {
                setClusterFilter(val);
                setDistrictFilter("");
              }}
              disabled={!warehouseFilter || warehouseFilter === "ALL"}
            />
          </div>

          <div className="w-52">
            <Dropdown
              placeholder="Select District"
              options={(() => {
                const sourceClusters = clusterFilter && clusterFilter !== "ALL"
                  ? clusters.filter((c) => String(c.id || c.cluster_id) === String(clusterFilter))
                  : (clusters.length > 0 ? clusters : allClusters);
                const distMap = new Map();
                sourceClusters.forEach((c) => {
                  const ids = c.district_ids || [];
                  const names = c.district_names || [];
                  ids.forEach((did, idx) => {
                    if (did && !distMap.has(String(did))) {
                      distMap.set(String(did), {
                        text: names[idx] || String(did),
                        value: String(did)
                      });
                    }
                  });
                });
                return [
                  { text: "All Districts", value: "ALL" },
                  ...Array.from(distMap.values())
                ];
              })()}
              value={districtFilter}
              onChange={(val) => setDistrictFilter(val)}
            />
          </div>

          {(warehouseFilter || stateFilters.length > 0 || clusterFilter || districtFilter) && (
            <button
              type="button"
              onClick={() => {
                setWarehouseFilter("ALL");
                setStateFilters([]);
                setClusterFilter("");
                setDistrictFilter("");
              }}
              className="px-3 py-2 rounded-lg border border-border bg-surface-hover hover:bg-border/60 text-xs font-semibold text-text-secondary transition cursor-pointer"
            >
              Clear Filter
            </button>
          )}
        </div>
      )}

      {activeTab === "particular_epc" ? (
        <ParticularEpcCouponsTab
          stateFilterIds={stateFilters}
          clusterFilter={clusterFilter}
          districtFilter={districtFilter}
          onCreatePersonalOffer={handleOpenPersonalOffer}
          refreshTrigger={subtabRefreshTrigger}
        />
      ) : activeTab === "welcome" ? (
        <WelcomeProfileCouponsTab
          stateFilterIds={stateFilters}
          clusterFilter={clusterFilter}
          districtFilter={districtFilter}
          onCreateWelcomeOffer={handleOpenWelcomeOffer}
          onEditOffer={handleOpenEdit}
          onDeleteOffer={handleDelete}
          refreshTrigger={subtabRefreshTrigger}
        />
      ) : activeTab === "dashboard" ? (
        dashboardLoading ? (
          <Loader text="Loading coupon performance..." />
        ) : dashboardStats ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
              {[
                { label: "Total Coupons", val: dashboardStats.summary?.total_coupons ?? 0 },
                { label: "Active / Scheduled", val: `${dashboardStats.summary?.active_coupons ?? 0} / ${dashboardStats.summary?.scheduled_coupons ?? 0}` },
                { label: "Expired / Disabled", val: `${dashboardStats.summary?.expired_coupons ?? 0} / ${dashboardStats.summary?.disabled_coupons ?? 0}` },
                { label: "Redemptions / Orders", val: `${dashboardStats.summary?.total_redemptions ?? 0} / ${dashboardStats.summary?.orders_generated ?? 0}` },
                { label: "Total Discount Given", val: `₹${Number(dashboardStats.summary?.total_discount_given || 0).toLocaleString("en-IN")}` },
                { label: "Revenue (Conv. Rate)", val: `₹${Number(dashboardStats.summary?.revenue_generated || 0).toLocaleString("en-IN")} (${dashboardStats.summary?.conversion_rate ?? 0}%)` }
              ].map((kpi) => (
                <div key={kpi.label} className="bg-surface p-4 rounded-xl border border-border shadow-xs">
                  <div className="text-xs font-semibold text-text-secondary uppercase">{kpi.label}</div>
                  <div className="text-lg font-bold text-text-primary mt-1">{kpi.val}</div>
                </div>
              ))}
            </div>

            <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-border font-bold text-text-primary">
                All Coupons & Offers Performance ({(dashboardStats.coupons || []).length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase">
                      <th className="px-6 py-3">Offer / Coupon</th>
                      <th className="px-6 py-3">Code</th>
                      <th className="px-6 py-3">Discount</th>
                      <th className="px-6 py-3">Usage</th>
                      <th className="px-6 py-3">Discount Given</th>
                      <th className="px-6 py-3">Revenue</th>
                      <th className="px-6 py-3">Validity</th>
                      <th className="px-6 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(dashboardStats.coupons || []).length === 0 ? (
                      <tr><td colSpan="8" className="text-center py-6 text-text-secondary">No coupons or offers created yet.</td></tr>
                    ) : (
                      dashboardStats.coupons.map((c) => (
                        <tr key={c._id}>
                          <td className="px-6 py-3 font-medium">
                            {c.offer_name}
                            <span className="ml-2 text-[11px] uppercase px-2 py-0.5 rounded-full bg-surface-hover text-text-secondary">{c.offer_type}</span>
                          </td>
                          <td className="px-6 py-3 font-mono font-bold text-primary">{c.coupon_code || "—"}</td>
                          <td className="px-6 py-3">
                            {c.discount_type === "percent" ? `${c.discount_value}%` : `₹${c.discount_value}`}
                          </td>
                          <td className="px-6 py-3">{c.used_count} / {c.total_usage_limit || "∞"}</td>
                          <td className="px-6 py-3">₹{Number(c.total_discount_given || 0).toLocaleString("en-IN")}</td>
                          <td className="px-6 py-3">₹{Number(c.total_revenue_generated || 0).toLocaleString("en-IN")}</td>
                          <td className="px-6 py-3 text-xs text-text-secondary">
                            {c.start_date ? new Date(c.start_date).toLocaleDateString() : "—"} → {c.end_date ? new Date(c.end_date).toLocaleDateString() : "—"}
                          </td>
                          <td className="px-6 py-3">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                              c.effective_status === "active"
                                ? "bg-emerald-100 text-emerald-700"
                                : c.effective_status === "scheduled"
                                ? "bg-blue-100 text-blue-700"
                                : c.effective_status === "expired"
                                ? "bg-amber-100 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                            }`}>
                              {c.effective_status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-border font-bold text-text-primary">
                Campaign-wise Coupon Distribution
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase">
                      <th className="px-6 py-3">Campaign</th>
                      <th className="px-6 py-3">Coupon Code</th>
                      <th className="px-6 py-3">Sent / Delivered</th>
                      <th className="px-6 py-3">Redemptions</th>
                      <th className="px-6 py-3">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(dashboardStats.campaign_distribution || []).length === 0 ? (
                      <tr><td colSpan="5" className="text-center py-6 text-text-secondary">No coupon campaigns found yet.</td></tr>
                    ) : (
                      dashboardStats.campaign_distribution.map((row) => (
                        <tr key={row.campaign_id}>
                          <td className="px-6 py-3 font-medium">{row.campaign_name} <span className="text-xs text-text-secondary">({row.campaign_code})</span></td>
                          <td className="px-6 py-3 font-mono font-bold text-primary">{row.coupon_code}</td>
                          <td className="px-6 py-3">{row.sent} / {row.delivered}</td>
                          <td className="px-6 py-3">{row.redemptions}</td>
                          <td className="px-6 py-3">₹{Number(row.revenue_generated || 0).toLocaleString("en-IN")}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null
      ) : (
        <>

      {/* Master Table */}

      {loading ? (
        <Loader text="Loading offers..." />
      ) : (
        <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase tracking-wider">
                  <th className="px-6 py-4">Offer Name</th>
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Discount</th>
                  <th className="px-6 py-4">Priority</th>
                  <th className="px-6 py-4">Validity</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {!warehouseFilter ? (
                  <tr>
                    <td colSpan="7" className="text-center py-8 text-text-secondary">
                      Please select a Warehouse first to view and manage promotional offers.
                    </td>
                  </tr>
                ) : offers.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center py-8 text-text-secondary">
                      No active offers configured for this cluster. Click "Create Offer" to add one.
                    </td>
                  </tr>
                ) : (
                  offers.map((offer) => (
                    <tr key={offer.id || offer._id} className="hover:bg-surface-hover/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-bold text-text-primary">{offer.offer_name}</div>
                        {offer.coupon_code && (
                          <span className="inline-block mt-1 px-2 py-0.5 text-xs font-mono font-bold bg-primary-soft text-primary rounded border border-primary/20">
                            {offer.coupon_code}
                          </span>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {offer.products_applicable && offer.products_applicable.length > 0 ? (
                            offer.products_applicable.map(pId => {
                              const kit = comboKits.find(k => (k.id || k._id).toString() === pId.toString());
                              return kit ? (
                                <span key={pId} className="px-1.5 py-0.5 text-[10px] font-semibold bg-surface-hover text-text-secondary rounded border border-border">
                                  {kit.name}
                                </span>
                              ) : null;
                            })
                          ) : (
                            <span className="text-[10px] text-text-muted italic">All Kits Eligible</span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="capitalize px-2.5 py-1 text-xs font-semibold rounded-full bg-surface border border-border">
                          {offer.offer_type.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-semibold text-text-primary">
                        {offer.discount_type === 'percent' ? `${offer.discount_value}%` : `₹${offer.discount_value}`} OFF
                      </td>
                      <td className="px-6 py-4 text-xs font-medium text-text-secondary">
                        {getPriorityLabel(offer.priority)}
                      </td>
                      <td className="px-6 py-4 text-xs text-text-muted">
                        <div className="flex items-center gap-1">
                          <FaCalendarAlt />
                          {new Date(offer.start_date).toLocaleDateString()} - {new Date(offer.end_date).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${offer.is_active
                            ? 'bg-success-soft text-success border border-success/20'
                            : 'bg-danger-soft text-danger border border-danger/20'
                          }`}>
                          {offer.is_active ? <FaCheckCircle size={10} /> : <FaRegTimesCircle size={10} />}
                          {offer.is_active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => handleOpenEdit(offer)}
                            className="p-2 text-text-secondary hover:text-primary transition-colors hover:bg-surface rounded-lg border border-transparent hover:border-border"
                          >
                            <FaEdit size={14} />
                          </button>
                          <button
                            onClick={() => handleDelete(offer.id || offer._id)}
                            className="p-2 text-text-secondary hover:text-danger transition-colors hover:bg-surface rounded-lg border border-transparent hover:border-border"
                          >
                            <FaTrash size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Modal Form */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-primary/25 shadow-2xl w-full max-w-4xl overflow-hidden animate-in fade-in zoom-in-95 duration-250 flex flex-col max-h-[92vh]">
            <div className="gradient-primary px-6 py-4 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-lg text-text-inverse">
                {editingId ? "Edit Promotion Offer" : "Create New Promotion Offer"}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="text-text-inverse/80 hover:text-text-inverse text-xl"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {personalOfferContext && (
                <div className="p-3 rounded-xl bg-primary-soft border border-primary/30 text-xs space-y-1">
                  <div className="font-bold text-primary">
                    Personal Offer for: {personalOfferContext.epc_name}
                  </div>
                  <div className="text-text-secondary">
                    Phone: {personalOfferContext.whatsapp || "—"} • Email: {personalOfferContext.email || "—"}
                  </div>
                  <div className="text-text-secondary">
                    Cart: {(personalOfferContext.cart_items || []).map((i) => `${i.kit_name} (Qty: ${i.qty})`).join(", ")} • Total: ₹{Number(personalOfferContext.cart_subtotal || 0).toLocaleString("en-IN")}
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-primary/20 mt-2">
                    <span className="font-semibold text-text-primary">Send Offer Via:</span>
                    {[
                      { key: "whatsapp", label: "WhatsApp" },
                      { key: "email", label: "Email" },
                      { key: "platform_profile", label: "EPC Profile (In-App)" }
                    ].map((ch) => (
                      <label key={ch.key} className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-text-primary">
                        <input
                          type="checkbox"
                          checked={(formData.send_channels || []).includes(ch.key)}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              send_channels: e.target.checked
                                ? [...new Set([...(prev.send_channels || []), ch.key])]
                                : (prev.send_channels || []).filter((c) => c !== ch.key)
                            }))
                          }
                        />
                        <span>{ch.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <CustomInput
                label={getOfferNameLabel()}
                type="text"
                name="offer_name"
                value={formData.offer_name}
                onChange={(e) => setFormData(prev => ({ ...prev, offer_name: e.target.value }))}
                required
              />

              <div className="grid grid-cols-2 gap-4">
                <Dropdown
                  label="Offer Type *"
                  disabled={!!editingId || !!personalOfferContext}
                  options={[
                    { text: "Discount Kit", value: "discount" },
                    { text: "Sales Day Offer", value: "sales_day" },
                    { text: "Buy Pack Offer", value: "bundle" },
                    { text: "Coupon Code", value: "coupon" },
                    { text: "Welcome Offer (Cluster / State)", value: "welcome_offer" },
                    { text: "Profile Completion Coupon", value: "profile_completion_coupon" }
                  ]}
                  value={formData.offer_type === 'welcome_coupon' ? 'profile_completion_coupon' : formData.offer_type}
                  onChange={(val) => {
                    let priority = 4;
                    let discount_type = formData.discount_type;
                    if (val === 'sales_day') priority = 1;
                    else if (val === 'bundle') {
                      priority = 2;
                      discount_type = 'flat';
                    }
                    else if (['coupon', 'welcome_offer', 'profile_completion_coupon'].includes(val)) priority = 3;

                    setFormData(prev => ({
                      ...prev,
                      offer_type: val,
                      priority,
                      discount_type
                    }));
                  }}
                />

                {formData.offer_type !== 'bundle' && (
                  <Dropdown
                    label="Discount Unit *"
                    options={[
                      { text: "Flat Rate (₹)", value: "flat" },
                      { text: "Percentage (%)", value: "percent" }
                    ]}
                    value={formData.discount_type}
                    onChange={(val) => setFormData(prev => ({ ...prev, discount_type: val }))}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <CustomInput
                  label={getDiscountValueLabel()}
                  type="number"
                  name="discount_value"
                  value={formData.discount_value}
                  onChange={(e) => setFormData(prev => ({ ...prev, discount_value: e.target.value }))}
                  required
                />

                {['coupon', 'welcome_offer', 'profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type) && (
                  <CustomInput
                    label="Coupon Code *"
                    type="text"
                    name="coupon_code"
                    value={formData.coupon_code}
                    onChange={(e) => setFormData(prev => ({ ...prev, coupon_code: e.target.value.toUpperCase() }))}
                    placeholder="SOLAR500"
                    required
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <CustomInput
                  label="Dynamic Banner Title (Optional)"
                  type="text"
                  name="banner_title"
                  value={formData.banner_title}
                  onChange={(e) => setFormData(prev => ({ ...prev, banner_title: e.target.value }))}
                  placeholder="e.g. Welcome Bonus up to ₹50,000!"
                />
                <CustomInput
                  label="Dynamic Banner Description (Optional)"
                  type="text"
                  name="banner_description"
                  value={formData.banner_description}
                  onChange={(e) => setFormData(prev => ({ ...prev, banner_description: e.target.value }))}
                  placeholder="e.g. Login & place your first order to unlock!"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <CustomInput
                  label="Suspense Range Min ₹ (Optional)"
                  type="number"
                  name="reward_range_min"
                  value={formData.reward_range_min}
                  onChange={(e) => setFormData(prev => ({ ...prev, reward_range_min: e.target.value }))}
                  placeholder="e.g. 2000"
                />
                <CustomInput
                  label="Suspense Range Max ₹ (Optional)"
                  type="number"
                  name="reward_range_max"
                  value={formData.reward_range_max}
                  onChange={(e) => setFormData(prev => ({ ...prev, reward_range_max: e.target.value }))}
                  placeholder="e.g. 50000"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <CustomInput
                  label="Start Date *"
                  type="date"
                  name="start_date"
                  min={todayStr}
                  value={formData.start_date}
                  onChange={(e) => setFormData(prev => ({ ...prev, start_date: e.target.value }))}
                  required
                />
                <CustomInput
                  label="End Date *"
                  type="date"
                  name="end_date"
                  min={formData.start_date || todayStr}
                  value={formData.end_date}
                  onChange={(e) => setFormData(prev => ({ ...prev, end_date: e.target.value }))}
                  required
                />
              </div>
              {!personalOfferContext && (
                <>
                  <Dropdown
                    label="Region / Platform Applicability"
                    value={formData.region_scope || "pan_platform"}
                    onChange={(val) => setFormData((prev) => ({ ...prev, region_scope: val }))}
                    options={[
                      { text: "All Over Platform (All Regions / Pan-Country)", value: "pan_platform" },
                      { text: "Selected Filter Location Only (Warehouse / States / Cluster)", value: "selected_filter" }
                    ]}
                  />
                  {formData.region_scope === "selected_filter" && (() => {
                    const selWhIds = new Set((formData.applicable_warehouses || []).map(String));
                    const selectedWhObjs = allWarehouses.filter((w) => selWhIds.has(String(w.id || w.warehouse_id || w._id)));

                    // 1. Cascade Warehouses -> States
                    let modalStates = states;
                    if (selectedWhObjs.length > 0) {
                      const whStateNames = new Set();
                      const whClusterIds = new Set();
                      selectedWhObjs.forEach((w) => {
                        (w.states || []).forEach((st) => whStateNames.add(String(st).trim().toLowerCase()));
                        (w.franchise_cluster_ids || []).forEach((cid) => whClusterIds.add(String(cid)));
                      });
                      const clusterStateIds = new Set(
                        allClusters
                          .filter((c) => whClusterIds.has(String(c.id || c.cluster_id || c._id)) || (c.warehouse_ids || []).some((wid) => selWhIds.has(String(wid))))
                          .map((c) => String(c.state_id))
                          .filter(Boolean)
                      );
                      const matched = states.filter((s) => {
                        const sid = String(s.id || s._id);
                        const sname = String(s.name || s.state_name || "").trim().toLowerCase();
                        return whStateNames.has(sname) || clusterStateIds.has(sid);
                      });
                      if (matched.length > 0) modalStates = matched;
                    }

                    // 2. Cascade Warehouses + States -> Franchisee Clusters
                    let modalClusters = allClusters;
                    if (selectedWhObjs.length > 0) {
                      const whClusterIds = new Set();
                      const whStateNames = new Set();
                      selectedWhObjs.forEach((w) => {
                        (w.franchise_cluster_ids || []).forEach((cid) => whClusterIds.add(String(cid)));
                        (w.states || []).forEach((st) => whStateNames.add(String(st).trim().toLowerCase()));
                      });
                      let filtered = allClusters.filter(
                        (c) => whClusterIds.has(String(c.id || c.cluster_id || c._id)) || (c.warehouse_ids || []).some((wid) => selWhIds.has(String(wid)))
                      );
                      if (filtered.length === 0 && whStateNames.size > 0) {
                        filtered = allClusters.filter((c) => whStateNames.has(String(c.state_name || "").trim().toLowerCase()));
                      }
                      modalClusters = filtered;
                    }
                    const selStateIds = new Set((formData.applicable_states || []).map(String));
                    if (selStateIds.size > 0) {
                      const selStateNames = new Set(
                        states
                          .filter((s) => selStateIds.has(String(s.id || s._id)))
                          .map((s) => String(s.name || s.state_name || "").trim().toLowerCase())
                      );
                      modalClusters = modalClusters.filter(
                        (c) => selStateIds.has(String(c.state_id)) || selStateNames.has(String(c.state_name || "").trim().toLowerCase())
                      );
                    }

                    return (
                      <div className="p-4 rounded-xl border border-primary/25 bg-primary/5 space-y-3">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-primary">
                          Target Area Selection (1. Warehouse → 2. States → 3. Franchisee Clusters)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <MultiSelectDropdownWithSearchInput
                            label="1. Applicable Warehouses"
                            placeholder="All Warehouses or pick..."
                            options={allWarehouses.map((w) => ({
                              text: w.warehouse_name || w.name || w.warehouse_code,
                              value: String(w.id || w.warehouse_id || w._id),
                            }))}
                            values={(formData.applicable_warehouses || []).map(String)}
                            onChange={(vals) => setFormData((prev) => ({
                              ...prev,
                              applicable_warehouses: vals,
                              applicable_states: [],
                              applicable_clusters: [],
                            }))}
                          />
                          <MultiSelectDropdownWithSearchInput
                            label="2. Applicable States"
                            placeholder={selectedWhObjs.length > 0 ? "States in selected warehouse..." : "All States or pick..."}
                            options={modalStates.map((s) => ({
                              text: s.name || s.state_name,
                              value: String(s.id || s._id),
                            }))}
                            values={(formData.applicable_states || []).map(String)}
                            onChange={(vals) => setFormData((prev) => ({
                              ...prev,
                              applicable_states: vals,
                              applicable_clusters: [],
                            }))}
                          />
                          <MultiSelectDropdownWithSearchInput
                            label="3. Applicable Clusters"
                            placeholder={modalClusters.length > 0 ? "Pick Franchisee Cluster..." : "No clusters in selection"}
                            options={modalClusters.map((c) => ({
                              text: c.cluster_name || c.name,
                              value: String(c.id || c.cluster_id || c._id),
                            }))}
                            values={(formData.applicable_clusters || []).map(String)}
                            onChange={(vals) => setFormData((prev) => ({ ...prev, applicable_clusters: vals }))}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}

              <div>
                <MultiSelectDropdownWithSearchInput
                  label={
                    personalOfferContext
                      ? "Products Applicable (Locked to EPC's Cart Kit)"
                      : "Products Applicable (Select All Kits or specific kits)"
                  }
                  placeholder="All Kits (Pan-Platform) or select specific kits..."
                  options={(() => {
                    const map = new Map();
                    if (!personalOfferContext) {
                      map.set("ALL_KITS", { text: "All Kits (All Over Platform)", value: "ALL_KITS" });
                    }
                    comboKits.forEach((kit) => {
                      const val = String(kit.id || kit._id);
                      map.set(val, { text: `${kit.name} (${kit.capacity || 1} kW)`, value: val });
                    });
                    (personalOfferContext?.cart_items || []).forEach((ci) => {
                      if (ci.kit_id && !map.has(String(ci.kit_id))) {
                        map.set(String(ci.kit_id), {
                          text: `${ci.kit_name}${ci.capacity_kw ? ` (${ci.capacity_kw} kW)` : ""}`,
                          value: String(ci.kit_id)
                        });
                      }
                    });
                    return Array.from(map.values());
                  })()}
                  values={
                    !personalOfferContext && (formData.products_applicable || []).length === 0
                      ? ["ALL_KITS"]
                      : (formData.products_applicable || []).map(String)
                  }
                  disabled={Boolean(personalOfferContext)}
                  onChange={(selectedValues) => {
                    if (personalOfferContext) return;
                    const hadAll = (formData.products_applicable || []).length === 0;
                    const hasAllNow = selectedValues.includes("ALL_KITS");
                    if (hasAllNow && !hadAll) {
                      setFormData(prev => ({ ...prev, products_applicable: [] }));
                      return;
                    }
                    const specific = selectedValues.filter((v) => v !== "ALL_KITS");
                    setFormData(prev => ({
                      ...prev,
                      products_applicable: specific
                    }));
                  }}
                />
              </div>

              {/* Order Tier (Loose / Bulk PO) + Live kW-wise MOQ Quick-Pick — hidden for Welcome Coupon with All Kits */}
              {!(['profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type) && (formData.products_applicable || []).length === 0) && (
              <div className="p-3 rounded-xl bg-surface-hover/60 border border-border space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Dropdown
                    label="Order Type / Tier"
                    disabled={Boolean(personalOfferContext)}
                    value={formData.order_tier || "all"}
                    onChange={(val) => setFormData(prev => ({ ...prev, order_tier: val }))}
                    options={[
                      { text: "All Orders (Loose & Bulk PO)", value: "all" },
                      { text: "Bulk PO Orders Only", value: "bulk_po" },
                      { text: "Loose Orders Only", value: "loose" }
                    ]}
                  />
                  <CustomInput
                    label="Min Order Qty (Kits) — Optional or pick MOQ"
                    type="number"
                    name="min_order_qty"
                    value={formData.min_order_qty}
                    onChange={(e) => setFormData(prev => ({ ...prev, min_order_qty: e.target.value }))}
                    placeholder="1 (or pick MOQ below)"
                  />
                </div>
                {(() => {
                  const selectedIds = (formData.products_applicable || []).map(String);
                  const targetKits = selectedIds.length > 0
                    ? comboKits.filter((k) => selectedIds.includes(String(k.id || k._id)))
                    : comboKits;
                  const chips = [];
                  const seen = new Set();
                  targetKits.forEach((k) => {
                    const kw = k.capacity || 1;
                    if (k.loose_moq && !seen.has(`${kw}-loose-${k.loose_moq}`)) {
                      seen.add(`${kw}-loose-${k.loose_moq}`);
                      chips.push({ label: `${kw} kW Loose MOQ: ${k.loose_moq}`, qty: k.loose_moq, tier: 'loose' });
                    }
                    (k.bulk_po_quantities || []).forEach((q) => {
                      if (q && !seen.has(`${kw}-bulk-${q}`)) {
                        seen.add(`${kw}-bulk-${q}`);
                        chips.push({ label: `${kw} kW Bulk PO: ${q}`, qty: q, tier: 'bulk_po' });
                      }
                    });
                  });
                  if (chips.length === 0) return null;
                  return (
                    <div>
                      <div className="text-[11px] font-semibold text-text-secondary mb-1.5">
                        Live Kit MOQ & Bulk PO Quantities (click to apply):
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                        {chips.map((c, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setFormData(prev => ({
                              ...prev,
                              min_order_qty: String(c.qty),
                              order_tier: c.tier
                            }))}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                              String(formData.min_order_qty) === String(c.qty)
                                ? "bg-primary text-white border-primary"
                                : "bg-surface text-text-primary border-border hover:border-primary"
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
              )}

              {formData.offer_type === 'sales_day' && (
                <div className="grid grid-cols-1 gap-4">
                  <CustomInput
                    label={getMaxQtyLabel()}
                    type="number"
                    name="max_qty"
                    value={formData.max_qty}
                    onChange={(e) => setFormData(prev => ({ ...prev, max_qty: e.target.value }))}
                    placeholder="No Limit"
                  />
                </div>
              )}

              {!(['profile_completion_coupon', 'welcome_coupon'].includes(formData.offer_type) && (formData.products_applicable || []).length === 0) && (
              <div className="grid grid-cols-2 gap-4">
                <CustomInput
                  label="Min Order Value (₹)"
                  type="number"
                  name="min_order_value"
                  value={formData.min_order_value}
                  onChange={(e) => setFormData(prev => ({ ...prev, min_order_value: e.target.value }))}
                  placeholder="0 (No minimum)"
                />
                <CustomInput
                  label="Max Discount Cap (₹)"
                  type="number"
                  name="max_discount_cap"
                  value={formData.max_discount_cap}
                  onChange={(e) => setFormData(prev => ({ ...prev, max_discount_cap: e.target.value }))}
                  placeholder="Optional cap"
                />
              </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Dropdown
                  label="Customer Eligibility"
                  value={formData.customer_type}
                  onChange={(val) => setFormData(prev => ({ ...prev, customer_type: val }))}
                  options={[
                    { text: "All Customers", value: "all" },
                    { text: "EPC (All EPCs)", value: "epc" },
                    { text: "Verified EPC", value: "verified_epc" },
                    { text: "New EPC", value: "new_epc" },
                    { text: "EPC Buyer", value: "epc_buyer" },
                    { text: "Registered EPC (No GSTIN)", value: "registered_no_gstin" }
                  ]}
                />
                <CustomInput
                  label="Total Usage Limit"
                  type="number"
                  name="total_usage_limit"
                  value={formData.total_usage_limit}
                  onChange={(e) => setFormData(prev => ({ ...prev, total_usage_limit: e.target.value }))}
                  placeholder="Unlimited"
                />
                <CustomInput
                  label="Per-User Limit"
                  type="number"
                  name="per_user_limit"
                  value={formData.per_user_limit}
                  onChange={(e) => setFormData(prev => ({ ...prev, per_user_limit: e.target.value }))}
                  placeholder="1"
                />
              </div>

              {/* Recurring Multi-Channel Offer & Expiry Notifications */}
              <div className="p-4 rounded-xl border border-border bg-surface-hover/40 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">Recurring EPC Notifications & Expiry Alerts</p>
                    <p className="text-xs text-text-secondary">
                      Notify eligible EPCs repeatedly about this coupon and upcoming expiry across selected channels.
                    </p>
                  </div>
                  <ToggleButton
                    checked={Boolean(formData.notification_settings?.enabled)}
                    onChange={(val) =>
                      setFormData((prev) => ({
                        ...prev,
                        notification_settings: {
                          ...(prev.notification_settings || {}),
                          enabled: val
                        }
                      }))
                    }
                  />
                </div>

                {formData.notification_settings?.enabled && (
                  <div className="space-y-3 pt-2 border-t border-border">
                    <div>
                      <label className="block text-xs font-medium text-text-secondary mb-1.5">
                        Notification Channels (Multi-Select)
                      </label>
                      <div className="flex flex-wrap gap-3">
                        {[
                          { key: "whatsapp", label: "WhatsApp" },
                          { key: "email", label: "Email" },
                          { key: "platform_profile", label: "Platform / EPC Profile" }
                        ].map((ch) => {
                          const selected = (formData.notification_settings?.channels || []).includes(ch.key);
                          return (
                            <label
                              key={ch.key}
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                                selected
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-border bg-surface text-text-secondary"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={() => {
                                  setFormData((prev) => {
                                    const current = prev.notification_settings?.channels || [];
                                    const next = current.includes(ch.key)
                                      ? current.filter((c) => c !== ch.key)
                                      : [...current, ch.key];
                                    return {
                                      ...prev,
                                      notification_settings: {
                                        ...(prev.notification_settings || {}),
                                        channels: next
                                      }
                                    };
                                  });
                                }}
                              />
                              <span>{ch.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <CustomInput
                        label="Repeat Reminder Every (Days)"
                        type="number"
                        value={formData.notification_settings?.repeat_interval_days ?? 3}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            notification_settings: {
                              ...(prev.notification_settings || {}),
                              repeat_interval_days: Math.max(1, Number(e.target.value) || 1)
                            }
                          }))
                        }
                      />
                      <CustomInput
                        label="Expiry Alert Days Before (comma-separated)"
                        type="text"
                        value={(formData.notification_settings?.expiry_alert_days_before || [7, 3, 1]).join(", ")}
                        onChange={(e) => {
                          const parsed = e.target.value
                            .split(",")
                            .map((s) => Number(s.trim()))
                            .filter((n) => Number.isFinite(n) && n >= 0);
                          setFormData((prev) => ({
                            ...prev,
                            notification_settings: {
                              ...(prev.notification_settings || {}),
                              expiry_alert_days_before: parsed
                            }
                          }));
                        }}
                        placeholder="7, 3, 1"
                      />
                    </div>

                    <CustomInput
                      label="Custom Reminder Message (Optional)"
                      type="text"
                      value={formData.notification_settings?.custom_message || ""}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          notification_settings: {
                            ...(prev.notification_settings || {}),
                            custom_message: e.target.value
                          }
                        }))
                      }
                      placeholder="Leave blank to auto-include Offer Name, Code & Days Left"
                    />
                  </div>
                )}
              </div>

              {/* Display Settings & Kit-Wise Single-Use Control */}
              <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-4">
                <div className="text-xs font-bold uppercase tracking-wide text-primary">
                  Display Settings &amp; Kit-Wise Usage Rule
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs">
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.display_settings?.display_outside_login)}
                      onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), display_outside_login: e.target.checked } }))}
                    />
                    Outside EPC Login (Public)
                  </label>
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.display_settings?.display_inside_epc_login !== false}
                      onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), display_inside_epc_login: e.target.checked } }))}
                    />
                    Inside EPC Login
                  </label>
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.display_settings?.display_as_banner)}
                      onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), display_as_banner: e.target.checked } }))}
                    />
                    Display as Banner
                  </label>
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.display_settings?.display_in_coupon_listing !== false}
                      onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), display_in_coupon_listing: e.target.checked } }))}
                    />
                    Show in Coupon Listing
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Single-Use Restriction Scope</label>
                    <select
                      value={formData.single_use_scope || "per_order"}
                      onChange={(e) => setFormData((prev) => ({ ...prev, single_use_scope: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-surface text-xs"
                    >
                      <option value="per_order">One use per order</option>
                      <option value="per_epc_per_kit">One use per EPC per kit type</option>
                      <option value="per_epc_per_variant">One use per EPC per variant</option>
                      <option value="per_offer_global">One use across entire offer</option>
                      <option value="multiple_allowed">Multiple uses allowed</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Banner CTA Redirect Preset</label>
                    <select
                      value={
                        [
                          "",
                          "/auth/login",
                          "/auth/signup",
                          "/preconfigured-combo-kit",
                          "/custom-combo-kit",
                          "/solar-bos-kit",
                          "/bulk-buy",
                          "/cart",
                          "/checkout",
                          "/my-offers",
                          "/profile"
                        ].includes(formData.display_settings?.cta_destination || "")
                          ? (formData.display_settings?.cta_destination || "")
                          : "__custom__"
                      }
                      onChange={(e) => {
                        const val = e.target.value === "__custom__" ? (formData.display_settings?.cta_destination || "/preconfigured-combo-kit") : e.target.value;
                        setFormData((prev) => ({
                          ...prev,
                          display_settings: { ...(prev.display_settings || {}), cta_destination: val }
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-surface text-xs"
                    >
                      <option value="">Auto (Guest → /auth/login | Logged-in → /preconfigured-combo-kit)</option>
                      <option value="/preconfigured-combo-kit">Solar Kits / Add to Cart (/preconfigured-combo-kit)</option>
                      <option value="/custom-combo-kit">Custom Combo Kit (/custom-combo-kit)</option>
                      <option value="/solar-bos-kit">Solar BOS Kit (/solar-bos-kit)</option>
                      <option value="/bulk-buy">Bulk Buy (/bulk-buy)</option>
                      <option value="/cart">Cart Page (/cart)</option>
                      <option value="/checkout">Direct Checkout (/checkout)</option>
                      <option value="/my-offers">My Offers &amp; Coupons (/my-offers)</option>
                      <option value="/profile">EPC Profile &amp; KYC (/profile)</option>
                      <option value="/auth/login">Login Page (/auth/login)</option>
                      <option value="/auth/signup">Sign Up / Register (/auth/signup)</option>
                      <option value="__custom__">Custom Link / Path (Edit below)</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <CustomInput
                      label="CTA Destination Link (Editable — where button redirects)"
                      type="text"
                      value={formData.display_settings?.cta_destination || ""}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          display_settings: { ...(prev.display_settings || {}), cta_destination: e.target.value }
                        }))
                      }
                      placeholder="Auto (e.g. /preconfigured-combo-kit, /cart, /checkout, /auth/login)"
                    />
                    {(() => {
                      const rawDest = (formData.display_settings?.cta_destination || "").trim();
                      const normDest = rawDest === "/login" ? "/auth/login" : rawDest === "/signup" ? "/auth/signup" : rawDest;
                      const loggedInTarget =
                        !normDest || ["/auth/login", "/auth/signup"].includes(normDest)
                          ? "/preconfigured-combo-kit"
                          : normDest;
                      const guestTarget =
                        normDest && ["/auth/login", "/auth/signup", "/shop"].includes(normDest)
                          ? normDest
                          : `/auth/login?redirect=${encodeURIComponent(loggedInTarget)}`;
                      return (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
                          <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-mono">
                            Guest (Not Logged In) → {guestTarget}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-mono">
                            Logged In EPC → {loggedInTarget}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                  <CustomInput
                    label="Banner CTA Label"
                    type="text"
                    value={formData.display_settings?.cta_label || ""}
                    onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), cta_label: e.target.value } }))}
                    placeholder="e.g. Apply Coupon / Login to Avail"
                  />
                  <CustomInput
                    label="Banner Priority (1 = Top)"
                    type="number"
                    value={formData.display_settings?.display_priority ?? 10}
                    onChange={(e) => setFormData((prev) => ({ ...prev, display_settings: { ...(prev.display_settings || {}), display_priority: Number(e.target.value) || 10 } }))}
                  />
                </div>
              </div>

              <div className="flex items-center gap-8 pt-2">
                 <div className="flex items-center gap-2">
                   <ToggleButton
                     checked={formData.is_active}
                     onChange={(val) => setFormData(prev => ({ ...prev, is_active: val }))}
                   />
                   <span className="text-sm font-medium text-text-primary">Enable Offer</span>
                 </div>
               </div>

              {conflictState && (
                <div className="p-4 rounded-xl border border-red-300 bg-red-50/80 dark:bg-red-950/30 dark:border-red-800 space-y-2.5 text-xs">
                  <div className="font-bold text-red-700 dark:text-red-300">
                    {conflictState.message}
                  </div>
                  {conflictState.conflicting_offer && (
                    <div className="text-[11px] text-red-700 dark:text-red-300">
                      Conflicting Offer: <span className="font-bold">{conflictState.conflicting_offer.offer_name}</span>
                      {conflictState.conflicting_offer.coupon_code ? ` (${conflictState.conflicting_offer.coupon_code})` : ""}
                    </div>
                  )}
                  {(conflictState.overlap_reasons || conflictState.conflicting_offer?.overlap_reasons || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(conflictState.overlap_reasons || conflictState.conflicting_offer?.overlap_reasons || []).map((reason, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200 border border-red-300 dark:border-red-700 text-[11px] font-semibold"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
                  {conflictState.override_allowed ? (
                    <div className="space-y-1.5 pt-1">
                      <label className="block font-semibold text-text-primary">
                        Super Admin Override Reason (Required to override conflict):
                      </label>
                      <input
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="e.g. Festival special approval"
                        className="w-full px-3 py-2 rounded-lg border border-red-300 bg-surface text-xs"
                      />
                    </div>
                  ) : (
                    <div className="text-[11px] font-semibold text-red-700 dark:text-red-300">
                      Strict Block is enabled in Checkout &amp; Cart Settings — override is not permitted.
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-border mt-6">
                <Button onClick={() => { setConflictState(null); setOverrideReason(""); setShowModal(false); }} variant="secondary">
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={saving}>
                  {conflictState?.override_allowed && overrideReason.trim()
                    ? "Override & Save Offer"
                    : editingId ? "Save Changes" : "Create Offer"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
