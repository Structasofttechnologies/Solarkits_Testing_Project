import React, { useState, useEffect, useMemo, useRef } from "react";
import axiosInstance from "@/utils/axiosInstance";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate, useLocation } from "react-router-dom";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import {
  FiMapPin,
  FiShield,
  FiHome,
  FiBriefcase,
  FiPlus,
  FiCheckCircle,
  FiAlertCircle,
  FiCamera,
  FiCopy,
  FiTrash2,
  FiCheck,
  FiPhone,
  FiMail,
  FiAward,
  FiStar,
  FiUsers,
  FiArrowRight,
  FiUploadCloud,
  FiRefreshCw,
  FiSearch,
  FiX,
  FiTrendingUp,
  FiZap,
} from "react-icons/fi";
// Note: EPC Buying Behavior & Analytics moved to Unified Admin Portal EpcProfileDrawer
import { setAlert } from "@/features/alert.slice";
import { checkAuth } from "@/features/auth.slice";
import { hasPermission } from "@/utils/permissions";
import Button from "@/Components/Button";
import Dialog from "@/Components/Dialog";
import DropdownWithSearchInput from "@/Components/DropdownWithSearchInput";
import Loader from "@/Components/Loader";
import EpcPreferencesProfileTab from "@/Components/EpcPreferencesProfileTab";
import EpcWarehouseManagementTab from "./components/EpcWarehouseManagementTab";
import EpcCartApprovalsTab from "./components/EpcCartApprovalsTab";
import { useLanguage } from "@/i18n/LanguageContext";
import {
  validateGstStateMatch,
  getGstStateCodesForState,
  getStateNameFromGstCode
} from "@/utils/gstStateCodes";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export default function EpcProfile() {
  const { t } = useLanguage();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSelector((state) => state.auth_slice);
  const isEpcAdminOrOwner = Boolean(user && (!user.parent_account_id || user.role === "admin" || user.role === "owner"));
  const canManageOffices = isEpcAdminOrOwner || hasPermission(user, "can_manage_offices");

  const [loading, setLoading] = useState(true);
  const [profileData, setProfileData] = useState(null);
  const [profileCompletion, setProfileCompletion] = useState(null);
  const [availableWarehouses, setAvailableWarehouses] = useState([]);
  const [selectedWarehouses, setSelectedWarehouses] = useState([]);
  const [warehousesCount, setWarehousesCount] = useState(0);
  const [cartApprovalsCount, setCartApprovalsCount] = useState(0);
  const [warehousePickerId, setWarehousePickerId] = useState("");
  const [savingWarehouse, setSavingWarehouse] = useState(false);
  const [allStates, setAllStates] = useState([]);
  const [stateClusters, setStateClusters] = useState([]);
  const [loadingClusters, setLoadingClusters] = useState(false);
  const [stateDistricts, setStateDistricts] = useState([]);
  const [loadingDistricts, setLoadingDistricts] = useState(false);

  // Active Tab: 'states' | 'offices' | 'preferences' | 'verification_form' | 'epc_warehouses' | 'cart_approvals'
  const resolveValidProfileTab = (rawTab) => {
    const normalized = String(rawTab || "").trim().toLowerCase();
    const aliasMap = {
      gst: "states",
      state_gst: "states",
      multi_state: "states",
      states: "states",
      offices: "offices",
      preferences: "preferences",
      verification_form: "verification_form",
      warehouses: "epc_warehouses",
      epc_warehouses: "epc_warehouses",
      approvals: "cart_approvals",
      cart_approvals: "cart_approvals",
    };
    const candidate = aliasMap[normalized] || (canManageOffices ? "states" : "epc_warehouses");
    if ((candidate === "states" || candidate === "offices") && !canManageOffices) {
      return "epc_warehouses";
    }
    if ((candidate === "preferences" || candidate === "verification_form" || candidate === "cart_approvals") && !isEpcAdminOrOwner) {
      return canManageOffices ? "states" : "epc_warehouses";
    }
    return candidate;
  };
  const [activeTab, setActiveTab] = useState(canManageOffices ? "states" : "epc_warehouses");
  const fetchSeqRef = useRef(0);
  const handledFocusSearchRef = useRef("");
  const [selectedStateFilter, setSelectedStateFilter] = useState("all");

  // Modals
  const [showAddStateModal, setShowAddStateModal] = useState(false);
  const [showAddOfficeModal, setShowAddOfficeModal] = useState(false);
  const [copiedGst, setCopiedGst] = useState(null);

  // Add State Form & GST Verification
  const [newStateForm, setNewStateForm] = useState({
    state_id: "",
    gst_number: "",
    legal_name: "",
    trade_name: "",
    phone: "",
    otp: "1234",
  });
  const [isAddingState, setIsAddingState] = useState(false);
  const [isFetchingGst, setIsFetchingGst] = useState(false);
  const [gstFetchSuccess, setGstFetchSuccess] = useState(null);
  const [gstFetchError, setGstFetchError] = useState(null);
  const [stateOtpStep, setStateOtpStep] = useState(1); // 1: details, 2: OTP

  // Add Office Form
  const [newOfficeForm, setNewOfficeForm] = useState({
    state_id: "",
    cluster_id: "",
    district_id: "",
    office_name: "",
    address: "",
    pincode: "",
    is_home_office: false,
    contact_person: "",
    contact_phone: "",
    photo_file: null,
    photo_preview: null,
  });
  const [isAddingOffice, setIsAddingOffice] = useState(false);
  const [questionAnswers, setQuestionAnswers] = useState({});
  const [savingQuestions, setSavingQuestions] = useState(false);
  const [offerNotifications, setOfferNotifications] = useState([]);

  // Fetch full EPC Profile
  const fetchProfile = async (silent = false) => {
    const reqSeq = ++fetchSeqRef.current;
    try {
      if (!silent) setLoading(true);
      const [res, compRes, notifRes, whRes, apprRes] = await Promise.all([
        axiosInstance.get(`${API_URL}/india/v1/shop/epc/profile`, { withCredentials: true }),
        axiosInstance.get(`${API_URL}/india/v1/shop/epc/profile-completion`, { withCredentials: true }).catch(() => null),
        axiosInstance.get(`${API_URL}/india/v1/shop/epc/offer-notifications`, { withCredentials: true }).catch(() => null),
        axiosInstance.get(`${API_URL}/india/v1/shop/epc/warehouses`, { withCredentials: true }).catch(() => null),
        axiosInstance.get(`${API_URL}/india/v1/shop/epc/cart-approvals`, { withCredentials: true }).catch(() => null)
      ]);
      if (reqSeq !== fetchSeqRef.current) return;
      if (whRes?.data?.success && Array.isArray(whRes.data.warehouses)) {
        setWarehousesCount(whRes.data.warehouses.length);
      }
      if (apprRes?.data?.success && Array.isArray(apprRes.data.approvals)) {
        setCartApprovalsCount(apprRes.data.approvals.length);
      }
      if (res.data?.success) {
        setProfileData(res.data);
        const firstStateId = res.data?.onboarded_states?.[0]?.state_id || "";
        const firstDistrictId = res.data?.offices?.[0]?.district_id || "";
        axiosInstance
          .get(`${API_URL}/india/v1/shop/epc/assigned-warehouses?state_id=${firstStateId}&district_id=${firstDistrictId}`, { withCredentials: true })
          .then((stRes) => {
            setAvailableWarehouses(Array.isArray(stRes.data?.available) ? stRes.data.available : []);
            setSelectedWarehouses(Array.isArray(stRes.data?.selected) ? stRes.data.selected : []);
          })
          .catch(() => {});
      }
      if (notifRes?.data?.success && notifRes.data.data) {
        setOfferNotifications(notifRes.data.data.notifications || []);
      }
      if (compRes?.data?.success && compRes.data.data) {
        const comp = compRes.data.data;
        setProfileCompletion(comp);
        window.dispatchEvent(new Event("epc-profile-updated"));
        setQuestionAnswers((prev) => {
          if (!silent || Object.keys(prev).length === 0) {
            const initAns = {};
            (comp.steps_status || []).forEach((st) => {
              if (st.is_custom_question) {
                initAns[st.step_key] = st.answer ?? (st.question_type === "multi_select" ? [] : "");
              }
            });
            return initAns;
          }
          // On silent background refresh, preserve in-progress user inputs and only add new question keys
          const merged = { ...prev };
          (comp.steps_status || []).forEach((st) => {
            if (st.is_custom_question && !(st.step_key in merged)) {
              merged[st.step_key] = st.answer ?? (st.question_type === "multi_select" ? [] : "");
            }
          });
          return merged;
        });
        if (comp.is_profile_complete && (comp.welcome_coupons || []).length > 0) {
          const firstWelcome = comp.welcome_coupons[0];
          const seenKey = `welcome_congrats_shown_${firstWelcome._id}`;
          if (!sessionStorage.getItem(seenKey)) {
            sessionStorage.setItem(seenKey, "1");
            const discLabel = firstWelcome.discount_type === "percent"
              ? `${firstWelcome.discount_value}% OFF`
              : `₹${Number(firstWelcome.discount_value || 0).toLocaleString("en-IN")} OFF`;
            dispatch(setAlert({
              type: "success",
              message: t("prof_welcome_msg", { code: firstWelcome.coupon_code, disc: discLabel })
            }));
          }
        }
      }
    } catch (err) {
      console.error("Failed to fetch EPC profile:", err);
      if (!silent) {
        dispatch(
          setAlert({
            type: "error",
            message: err.response?.data?.message || t("prof_err_load"),
          })
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Fetch all active states for multi-state onboarding dropdown
  const fetchAllStates = async () => {
    try {
      const res = await axiosInstance.get(`${API_URL}/india/v1/geo/states?scope=all`);
      if (res.data?.states) {
        setAllStates(res.data.states);
      }
    } catch (err) {
      console.error("Failed to fetch states:", err);
    }
  };

  // Fetch franchise clusters and districts when state changes in Add Office modal
  const fetchDistrictsForState = async (stateId) => {
    if (!stateId) {
      setStateClusters([]);
      setStateDistricts([]);
      return;
    }
    try {
      setLoadingClusters(true);
      setLoadingDistricts(true);
      const [clustersRes, districtsRes] = await Promise.allSettled([
        axiosInstance.get(`${API_URL}/india/v1/franchise-clusters/list?state_id=${stateId}`),
        axiosInstance.get(`${API_URL}/india/v1/geo/districts?state_id=${stateId}&scope=all`),
      ]);

      if (clustersRes.status === "fulfilled" && Array.isArray(clustersRes.value.data?.data)) {
        setStateClusters(clustersRes.value.data.data);
      } else {
        setStateClusters([]);
      }

      if (districtsRes.status === "fulfilled" && districtsRes.value.data?.districts) {
        setStateDistricts(districtsRes.value.data.districts);
      } else {
        setStateDistricts([]);
      }
    } catch (err) {
      console.error("Failed to fetch clusters/districts:", err);
      setStateClusters([]);
      setStateDistricts([]);
    } finally {
      setLoadingClusters(false);
      setLoadingDistricts(false);
    }
  };

  useEffect(() => {
    fetchProfile();
    fetchAllStates();
  }, []);

  // Event-driven SSE auto-refresh: refreshes profile, auth badges, and notifications whenever Admin updates/approves anything
  useSmartAutoRefresh(
    ["epcs", "kyc", "coupons", "feature_flags", "warehouses", "clusters", "notifications", "accounts", "orders"],
    () => {
      fetchProfile(true);
      dispatch(checkAuth());
      window.dispatchEvent(new Event("epc-notifications-refresh"));
    }
  );

  // Sync URL query params (?tab=, ?onboardState=1) cleanly without letting background refreshes yank the active tab
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get("tab");
    if (tabParam) {
      setActiveTab(resolveValidProfileTab(tabParam));
    }
    if (params.get("onboardState") === "1") {
      setStateOtpStep(1);
      setShowAddStateModal(true);
    }
    if (params.get("focus") !== "completion") {
      handledFocusSearchRef.current = "";
    }
  }, [location.search, canManageOffices, isEpcAdminOrOwner]);

  // One-time jump & scroll for ?focus=completion per navigation (never re-runs on silent auto-refreshes)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("focus") !== "completion") return;
    if (!profileCompletion) return;
    if (handledFocusSearchRef.current === location.search) return;
    handledFocusSearchRef.current = location.search;

    if (profileCompletion?.missing_steps?.length > 0) {
      const firstMissing = profileCompletion.missing_steps[0].step_key;
      if (["home_office_address", "office_geo_photo", "authorized_contacts"].includes(firstMissing)) {
        setActiveTab("offices");
      } else if (firstMissing === "business_preferences") {
        setActiveTab("preferences");
      } else {
        setActiveTab("states");
      }
    }
    setTimeout(() => {
      const el = document.getElementById("epc-profile-completion-section");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 150);
  }, [location.search, profileCompletion]);

  // Filtered offices by state tab
  const filteredOffices = useMemo(() => {
    if (!profileData?.offices) return [];
    if (selectedStateFilter === "all") return profileData.offices;
    return profileData.offices.filter(
      (o) => o.state_id?.toString() === selectedStateFilter.toString()
    );
  }, [profileData?.offices, selectedStateFilter]);

  // Normalize and deduplicate district records dynamically (no static data)
  const normalizeAndDedupeDistricts = (list = []) => {
    const byKey = new Map();
    const isAllCaps = (str) => str === str.toUpperCase() && str !== str.toLowerCase();
    const toTitleCase = (str) =>
      str
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());

    for (const item of list) {
      const id = (item?._id || item?.id || "").toString();
      const rawName = (item?.name || "").trim();
      if (!id || !rawName) continue;

      const key = rawName.toLowerCase().replace(/[^a-z0-9]/g, "");
      const formattedName = isAllCaps(rawName) ? toTitleCase(rawName) : rawName.replace(/\s+/g, " ");
      const existing = byKey.get(key);

      if (!existing || (existing.wasAllCaps && !isAllCaps(rawName))) {
        byKey.set(key, {
          id,
          name: formattedName,
          wasAllCaps: isAllCaps(rawName),
        });
      }
    }

    return Array.from(byKey.values())
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  // Districts filtered by selected Franchise Cluster (or all cluster districts / state districts)
  const filteredOfficeDistricts = useMemo(() => {
    if (newOfficeForm.cluster_id && stateClusters.length > 0) {
      const matchedCluster = stateClusters.find(
        (c) => (c._id || c.id)?.toString() === newOfficeForm.cluster_id.toString()
      );
      if (matchedCluster && Array.isArray(matchedCluster.district_ids)) {
        return normalizeAndDedupeDistricts(
          matchedCluster.district_ids.map((d) => ({
            id: (d._id || d.id || d).toString(),
            name: d.name || "",
          }))
        );
      }
    }
    if (stateClusters.length > 0) {
      const clusterDistricts = [];
      for (const clu of stateClusters) {
        for (const d of clu.district_ids || []) {
          clusterDistricts.push({
            id: (d._id || d.id || d).toString(),
            name: d.name || "",
          });
        }
      }
      if (clusterDistricts.length > 0) {
        return normalizeAndDedupeDistricts(clusterDistricts);
      }
    }
    return normalizeAndDedupeDistricts(stateDistricts);
  }, [stateClusters, newOfficeForm.cluster_id, stateDistricts]);

  // States available for new onboarding (exclude already onboarded & pending admin verification)
  const availableStatesForOnboarding = useMemo(() => {
    const excludedIds = new Set([
      ...(profileData?.onboarded_states || []).map((s) => s.state_id?.toString()),
      ...(profileData?.pending_verification_states || []).map((s) => s.state_id?.toString()),
    ]);
    return allStates.filter((s) => !excludedIds.has(s.id?.toString()));
  }, [allStates, profileData?.onboarded_states, profileData?.pending_verification_states]);

  // Split available states into Govt-Registered (Recommended) vs Other Indian States
  const { recommendedStatesForOnboarding, otherStatesForOnboarding } = useMemo(() => {
    const pendingRegIds = new Set(
      (profileData?.pending_registered_states || []).map((s) => s.state_id?.toString())
    );
    const recommended = [];
    const others = [];
    for (const s of availableStatesForOnboarding) {
      if (pendingRegIds.has(s.id?.toString())) {
        recommended.push(s);
      } else {
        others.push(s);
      }
    }
    return {
      recommendedStatesForOnboarding: recommended,
      otherStatesForOnboarding: others,
    };
  }, [availableStatesForOnboarding, profileData?.pending_registered_states]);

  // Check if entered GSTIN is already used in another onboarded/pending state
  const duplicateGstInOwnAccount = useMemo(() => {
    const cleanGst = (newStateForm.gst_number || "").trim().toUpperCase();
    if (!cleanGst) return null;
    const existingList = [
      ...(profileData?.onboarded_states || []),
      ...(profileData?.pending_verification_states || []),
    ];
    const match = existingList.find(
      (s) => String(s.gst_number || "").trim().toUpperCase() === cleanGst
    );
    return match ? t("prof_dup_gst", { state: match.state_name }) : null;
  }, [newStateForm.gst_number, profileData?.onboarded_states, profileData?.pending_verification_states]);

  // Selected state object for onboarding
  const selectedOnboardState = useMemo(() => {
    return allStates.find((s) => s.id?.toString() === newStateForm.state_id?.toString()) || null;
  }, [allStates, newStateForm.state_id]);

  // Real-time GST State Code cross-check validation (First 2 digits of GSTIN vs State)
  const gstStateValidation = useMemo(() => {
    if (!selectedOnboardState || !newStateForm.gst_number) return null;
    const cleanGst = newStateForm.gst_number.trim().toUpperCase();
    if (cleanGst.length < 2) return null;
    return validateGstStateMatch(selectedOnboardState.name, cleanGst);
  }, [selectedOnboardState, newStateForm.gst_number]);

  // Handle Verify & Auto-fetch GST Details from Backend API
  const handleLookupGst = async () => {
    if (!newStateForm.state_id) {
      dispatch(setAlert({ type: "warning", message: t("prof_err_select_state") }));
      return;
    }
    const cleanGst = newStateForm.gst_number.trim().toUpperCase();
    if (cleanGst.length !== 15) {
      dispatch(setAlert({ type: "warning", message: t("prof_err_gst_15") }));
      return;
    }
    if (gstStateValidation && !gstStateValidation.isValid) {
      dispatch(setAlert({ type: "error", message: gstStateValidation.message }));
      return;
    }

    try {
      setIsFetchingGst(true);
      setGstFetchError(null);
      const res = await axiosInstance.post(
        `${API_URL}/india/v1/shop/epc/gst/lookup`,
        { gst_number: cleanGst, state_id: newStateForm.state_id },
        { withCredentials: true }
      );

      if (res.data?.success && res.data?.verified) {
        setGstFetchSuccess(res.data);
        setNewStateForm((prev) => ({
          ...prev,
          legal_name: res.data.legal_name || prev.legal_name,
          trade_name: res.data.trade_name || prev.trade_name || res.data.legal_name,
        }));
        dispatch(
          setAlert({
            type: "success",
            message: t("prof_ok_gst_verified", { name: res.data.legal_name }),
          })
        );
      }
    } catch (err) {
      console.error("GST lookup error:", err);
      const msg = err.response?.data?.message || t("prof_err_gst_lookup");
      setGstFetchError(msg);
      setGstFetchSuccess(null);
      dispatch(setAlert({ type: "error", message: msg }));
    } finally {
      setIsFetchingGst(false);
    }
  };

  // Copy GST helper
  const handleCopyGst = (gst) => {
    navigator.clipboard.writeText(gst);
    setCopiedGst(gst);
    setTimeout(() => setCopiedGst(null), 2000);
  };

  // Handle Photo File selection for Office
  const handlePhotoSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const previewUrl = URL.createObjectURL(file);
      setNewOfficeForm((prev) => ({
        ...prev,
        photo_file: file,
        photo_preview: previewUrl,
      }));
    }
  };

  // Handle Submit Onboard New State
  const handleOnboardState = async (e) => {
    e.preventDefault();
    if (!newStateForm.state_id) {
      dispatch(setAlert({ type: "warning", message: t("prof_warn_state") }));
      return;
    }
    const cleanGst = newStateForm.gst_number.trim().toUpperCase();
    if (cleanGst.length !== 15) {
      dispatch(
        setAlert({
          type: "warning",
          message: t("prof_err_gst_15"),
        })
      );
      return;
    }

    if (duplicateGstInOwnAccount) {
      dispatch(setAlert({ type: "error", message: duplicateGstInOwnAccount }));
      return;
    }

    // ── REQUIREMENT 1: Cross-check first 2 digits of GST against selected State ──
    if (gstStateValidation && !gstStateValidation.isValid) {
      dispatch(
        setAlert({
          type: "error",
          message: gstStateValidation.message,
        })
      );
      return;
    }

    try {
      setIsAddingState(true);
      const res = await axiosInstance.post(
        `${API_URL}/india/v1/shop/epc/onboard-state`,
        {
          state_id: newStateForm.state_id,
          gst_number: cleanGst,
          legal_name: newStateForm.legal_name || profileData?.company?.legal_name,
          trade_name: newStateForm.trade_name || profileData?.company?.name,
        },
        { withCredentials: true }
      );

      if (res.data?.success) {
        dispatch(
          setAlert({
            type: "success",
            message: res.data.message || t("prof_ok_state_onboarded"),
          })
        );
        setShowAddStateModal(false);
        setNewStateForm({
          state_id: "",
          gst_number: "",
          legal_name: "",
          trade_name: "",
          phone: "",
          otp: "1234",
        });
        setGstFetchSuccess(null);
        setGstFetchError(null);
        setStateOtpStep(1);
        fetchProfile(true);
        dispatch(checkAuth());
        window.dispatchEvent(new Event("epc-notifications-refresh"));
      }
    } catch (err) {
      console.error("Onboard state error:", err);
      dispatch(
        setAlert({
          type: "error",
          message:
            err.response?.data?.message || t("prof_err_onboard"),
        })
      );
    } finally {
      setIsAddingState(false);
    }
  };

  // Handle Submit Add Office
  const handleAddOffice = async (e) => {
    e.preventDefault();
    if (
      !newOfficeForm.state_id ||
      !newOfficeForm.district_id ||
      !newOfficeForm.address ||
      !newOfficeForm.pincode
    ) {
      dispatch(
        setAlert({
          type: "warning",
          message: t("prof_warn_office"),
        })
      );
      return;
    }

    try {
      setIsAddingOffice(true);
      const formData = new FormData();
      formData.append("state_id", newOfficeForm.state_id);
      formData.append("district_id", newOfficeForm.district_id);
      formData.append(
        "office_name",
        newOfficeForm.office_name || t("prof_reg_office")
      );
      formData.append("address", newOfficeForm.address);
      formData.append("pincode", newOfficeForm.pincode);
      formData.append("is_home_office", newOfficeForm.is_home_office);
      formData.append("contact_person", newOfficeForm.contact_person || "");
      formData.append("contact_phone", newOfficeForm.contact_phone || "");

      if (newOfficeForm.photo_file) {
        formData.append("file", newOfficeForm.photo_file);
      }

      const res = await axiosInstance.post(
        `${API_URL}/india/v1/shop/epc/offices`,
        formData,
        {
          withCredentials: true,
          headers: { "Content-Type": "multipart/form-data" },
        }
      );

      if (res.data?.success) {
        dispatch(
          setAlert({
            type: "success",
            message: res.data.message || t("prof_ok_office_added"),
          })
        );
        setShowAddOfficeModal(false);
        setNewOfficeForm({
          state_id: "",
          cluster_id: "",
          district_id: "",
          office_name: "",
          address: "",
          pincode: "",
          is_home_office: false,
          contact_person: "",
          contact_phone: "",
          photo_file: null,
          photo_preview: null,
        });
        fetchProfile(true);
        dispatch(checkAuth());
      }
    } catch (err) {
      console.error("Add office error:", err);
      dispatch(
        setAlert({
          type: "error",
          message: err.response?.data?.message || t("prof_err_add_office"),
        })
      );
    } finally {
      setIsAddingOffice(false);
    }
  };

  // Set as Home Office directly
  const handleSetHomeOffice = async (officeId, officeName) => {
    try {
      const res = await axiosInstance.patch(
        `${API_URL}/india/v1/shop/epc/offices/${officeId}/set-home`,
        {},
        { withCredentials: true }
      );
      if (res.data?.success) {
        dispatch(
          setAlert({
            type: "success",
            message: t("prof_ok_home_office", { name: officeName }),
          })
        );
        fetchProfile(true);
        dispatch(checkAuth());
      }
    } catch (err) {
      console.error("Set home office error:", err);
      dispatch(
        setAlert({
          type: "error",
          message:
            err.response?.data?.message || t("prof_err_home_office"),
        })
      );
    }
  };

  // Delete office
  const handleDeleteOffice = async (officeId, officeName) => {
    if (!window.confirm(t("prof_confirm_del_office", { name: officeName }))) {
      return;
    }
    try {
      const res = await axiosInstance.delete(
        `${API_URL}/india/v1/shop/epc/offices/${officeId}`,
        { withCredentials: true }
      );
      if (res.data?.success) {
        dispatch(
          setAlert({
            type: "success",
            message: t("prof_ok_del_office"),
          })
        );
        fetchProfile(true);
        dispatch(checkAuth());
      }
    } catch (err) {
      console.error("Delete office error:", err);
      dispatch(
        setAlert({
          type: "error",
          message: err.response?.data?.message || t("prof_err_del_office"),
        })
      );
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Loader text={t("prof_loading")} />
      </div>
    );
  }

  const company = profileData?.company || {};
  const account = profileData?.account || {};
  const stats = profileData?.stats || {
    total_states: 0,
    total_offices: 0,
    total_home_offices: 0,
    total_team_users: 0,
  };

  return (
    <div className="w-full px-4 sm:px-6 py-5 space-y-6 animate-in fade-in duration-300">
      {/* ── TOP HERO BANNER: EPC Identity & Stats (Solar Store Theme) ────── */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-primary via-[#1e2f70] to-[#152250] text-white border border-primary-400/20 shadow-xl shadow-primary/15 p-6 sm:p-8">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 bg-accent/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 right-1/4 -mb-16 w-60 h-60 bg-sky-400/15 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-accent to-amber-500 text-white flex items-center justify-center font-black text-2xl shadow-xl ring-4 ring-white/15 shrink-0">
              {account.name ? account.name.substring(0, 2).toUpperCase() : "EP"}
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                  {account.name || t("prof_default_partner")}
                </h1>
                {account.is_gstin_active || ["verified_automatic", "verified_admin"].includes(account.gst_verification_status) ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 backdrop-blur-sm">
                    <FiCheckCircle size={13} /> {t("prof_verified_epc")}
                  </span>
                ) : account.gst_verification_status === "pending_admin" || (profileData?.pending_verification_states?.length > 0) ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/25 text-amber-200 border border-amber-400/40 backdrop-blur-sm">
                    <FiAlertCircle size={13} /> {t("prof_gst_pending")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-500/25 text-slate-200 border border-slate-400/30 backdrop-blur-sm">
                    <FiAlertCircle size={13} /> {t("prof_verif_pending")}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-white/15 text-white border border-white/20 backdrop-blur-sm">
                  {t("prof_role_prefix", { role: account.role ? account.role.toUpperCase() : t("prof_owner_default") })}
                </span>
                {account.epc_type && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-200 border border-amber-300/30 backdrop-blur-sm" title="Admin-Verified EPC Classification Type">
                    <FiAward size={13} className="text-amber-300" />
                    <span>{account.epc_type}</span>
                  </span>
                )}
                {profileData?.is_multi_state_registered && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/30 text-indigo-100 border border-indigo-300/40 backdrop-blur-sm" title={t("prof_multi_state_title")}>
                    <FiMapPin size={13} className="text-indigo-200" />
                    <span>{t("prof_multi_state_badge")}</span>
                  </span>
                )}
              </div>
              <p className="text-white/80 font-medium text-xs sm:text-sm mt-1.5 flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <FiBriefcase className="text-amber-300" />
                  {company.name || t("prof_default_company")}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1.5">
                  <FiMail className="text-sky-300" />
                  {account.email}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1.5">
                  <FiPhone className="text-emerald-300" />
                  +91 {account.whatsapp || t("prof_na")}
                </span>
              </p>
            </div>
          </div>

          {canManageOffices && (
            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  setStateOtpStep(1);
                  setShowAddStateModal(true);
                }}
                className="bg-gradient-to-r from-accent to-amber-500 hover:from-amber-500 hover:to-accent text-white font-extrabold px-4 py-2.5 rounded-xl shadow-lg shadow-accent/25 hover:shadow-accent/40 hover:-translate-y-0.5 transition-all duration-200 border-0 flex items-center justify-center gap-2 cursor-pointer text-xs sm:text-sm whitespace-nowrap"
              >
                <FiPlus size={16} />
                <span>{t("prof_btn_onboard_state")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (profileData?.onboarded_states?.length > 0) {
                    setNewOfficeForm((prev) => ({
                      ...prev,
                      state_id: profileData.onboarded_states[0].state_id,
                    }));
                    fetchDistrictsForState(profileData.onboarded_states[0].state_id);
                  }
                  setShowAddOfficeModal(true);
                }}
                className="border border-white/30 text-white hover:bg-white/15 backdrop-blur-sm font-bold px-4 py-2.5 rounded-xl hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer text-xs sm:text-sm whitespace-nowrap"
              >
                <FiHome size={16} />
                <span>{t("prof_btn_add_office")}</span>
              </button>
            </div>
          )}
        </div>

        {/* ── Metric Badges (Frosted Glass Solar Store Style) ─────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-8 pt-6 border-t border-white/15">
          <div className="bg-white/10 hover:bg-white/15 backdrop-blur-md rounded-2xl p-4 border border-white/15 transition-all duration-200 text-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                {t("prof_stat_states")}
              </span>
              <FiMapPin className="text-amber-300 text-lg" />
            </div>
            <div className="text-2xl font-black text-white mt-1">
              {stats.total_states}
            </div>
            <p className="text-[11px] text-white/70 mt-0.5">
              {t("prof_stat_states_sub")}
            </p>
          </div>

          <div className="bg-white/10 hover:bg-white/15 backdrop-blur-md rounded-2xl p-4 border border-white/15 transition-all duration-200 text-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                {t("prof_stat_offices")}
              </span>
              <FiBriefcase className="text-sky-300 text-lg" />
            </div>
            <div className="text-2xl font-black text-white mt-1">
              {stats.total_offices}
            </div>
            <p className="text-[11px] text-white/70 mt-0.5">
              {t("prof_stat_offices_sub")}
            </p>
          </div>

          <div className="bg-white/10 hover:bg-white/15 backdrop-blur-md rounded-2xl p-4 border border-white/15 transition-all duration-200 text-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                {t("prof_stat_home")}
              </span>
              <FiStar className="text-amber-300 text-lg" />
            </div>
            <div className="text-2xl font-black text-white mt-1">
              {stats.total_home_offices}
            </div>
            <p className="text-[11px] text-white/70 mt-0.5">
              {t("prof_stat_home_sub")}
            </p>
          </div>

          {isEpcAdminOrOwner && (
            <div
              onClick={() => navigate("/users/create")}
              className="bg-white/10 hover:bg-white/20 hover:border-white/30 cursor-pointer backdrop-blur-md rounded-2xl p-4 border border-white/15 transition-all duration-200 text-white group"
              title={t("prof_stat_team_title")}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white/80 uppercase tracking-wider group-hover:text-emerald-300 transition-colors">
                  {t("prof_stat_team")}
                </span>
                <FiUsers className="text-emerald-300 text-lg" />
              </div>
              <div className="text-2xl font-black text-white mt-1">
                {stats.total_team_users}
              </div>
              <p className="text-[11px] text-white/70 mt-0.5 flex items-center justify-between">
                <span>{t("prof_stat_team_sub")}</span>
                <span className="text-emerald-300 font-bold group-hover:underline">{t("prof_manage_team")}</span>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── PROFILE COMPLETION & WELCOME OFFER BANNER ───────────────────── */}
      {isEpcAdminOrOwner && profileCompletion && (
        <div
          id="epc-profile-completion-section"
          className={`rounded-2xl border p-4 sm:p-5 transition-all ${
          profileCompletion.is_profile_complete && (profileCompletion.welcome_coupons || []).length > 0
            ? "bg-gradient-to-r from-emerald-500/10 via-amber-500/10 to-primary/10 border-2 border-amber-500 shadow-md"
            : (profileCompletion.available_welcome_offers || []).length > 0
            ? "bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-primary/5 border-2 border-amber-400/70 shadow-sm"
            : "bg-surface border-border shadow-xs"
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                {profileCompletion.is_profile_complete ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-emerald-600 text-white animate-pulse">
                    {t("prof_comp_100")}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-amber-500/15 text-amber-700 border border-amber-500/30">
                    {t("prof_comp_pct", { pct: profileCompletion.completion_percent, left: 100 - (profileCompletion.completion_percent || 0) })}
                  </span>
                )}
                <span className="text-xs font-bold text-text-secondary">
                  {t("prof_comp_steps", { done: profileCompletion.completed_required_steps, total: profileCompletion.total_required_steps })}
                </span>
              </div>
              {profileCompletion.is_profile_complete && (profileCompletion.welcome_coupons || []).length > 0 ? (
                <p className="text-xs sm:text-sm text-text-primary font-semibold">
                  {t("prof_comp_unlocked_pre")}{" "}
                  {profileCompletion.welcome_coupons.map((wc) => (
                    <span key={wc._id} className="inline-flex items-center gap-1 mx-1 px-2.5 py-0.5 rounded bg-amber-500 text-white font-mono font-bold text-xs animate-pulse">
                      {wc.coupon_code} ({wc.discount_type === "percent" ? t("prof_off_suffix", { val: wc.discount_value }) : t("prof_flat_off", { val: wc.discount_value })})
                    </span>
                  ))}{" "}
                  {t("prof_comp_unlocked_post")}
                </p>
              ) : profileCompletion.missing_steps?.length > 0 ? (
                <div className="space-y-1.5 pt-0.5">
                  {(profileCompletion.available_welcome_offers || []).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-bold text-amber-800 dark:text-amber-300">
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500 text-white text-[10px] uppercase tracking-wider animate-pulse">
                        {t("prof_unlock_reward")}
                      </span>
                      <span>
                        {t("prof_comp_get_pre")}{" "}
                        {profileCompletion.available_welcome_offers.map((ao, idx) => (
                          <span key={ao._id || idx} className="underline decoration-amber-500 font-extrabold">
                            {ao.discount_type === "percent"
                              ? t("prof_off_suffix", { val: ao.discount_value })
                              : ao.discount_type === "per_kit"
                              ? t("prof_per_kit_off", { val: ao.discount_value })
                              : t("prof_flat_off_lbl", { val: ao.discount_value })}
                            {ao.order_tier === "loose" ? t("prof_tier_loose") : ao.order_tier === "bulk_po" ? t("prof_tier_bulk") : t("prof_tier_any")}
                            {idx < profileCompletion.available_welcome_offers.length - 1 ? " / " : ""}
                          </span>
                        ))}{" "}
                        {t("prof_comp_get_post")}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-text-secondary font-medium mr-1">{t("prof_pending_steps")}</span>
                    {profileCompletion.missing_steps.map((ms) => (
                      <button
                        key={ms.step_key}
                        type="button"
                        onClick={() => {
                          if (["home_office_address", "office_geo_photo", "authorized_contacts"].includes(ms.step_key)) {
                            setActiveTab("offices");
                          } else if (ms.step_key === "business_preferences") {
                            setActiveTab("preferences");
                          } else {
                            setActiveTab("states");
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-surface-hover hover:bg-primary/10 border border-border text-[11px] text-text-primary cursor-pointer transition"
                      >
                        #{ms.step_number} {ms.title} →
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-text-secondary">{t("prof_all_steps_done")}</p>
              )}
            </div>
            {profileCompletion.is_profile_complete && (profileCompletion.welcome_coupons || []).length > 0 && (
              <Button variant="primary" size="sm" onClick={() => navigate("/dashboard")}>
                {t("prof_shop_checkout")}
              </Button>
            )}
          </div>

          {/* Admin-Configured Custom Profile Questions */}
          {(profileCompletion.steps_status || []).some((s) => s.is_custom_question) && (
            <div className="mt-4 pt-4 border-t border-border space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                  {t("prof_add_questions")}
                </h4>
                <Button
                  variant="primary"
                  size="sm"
                  loading={savingQuestions}
                  onClick={async () => {
                    setSavingQuestions(true);
                    try {
                      const payload = Object.entries(questionAnswers).map(([step_key, answer]) => ({ step_key, answer }));
                      const ansRes = await axiosInstance.post(
                        `${API_URL}/india/v1/shop/epc/profile-completion/answers`,
                        { answers: payload },
                        { withCredentials: true }
                      );
                      if (ansRes.data?.success) {
                        setProfileCompletion((prev) => ({ ...(prev || {}), ...(ansRes.data.data || {}) }));
                        dispatch(setAlert({ type: "success", message: t("prof_ok_answers") }));
                      }
                    } catch (err) {
                      dispatch(setAlert({ type: "error", message: err.response?.data?.message || t("prof_err_answers") }));
                    } finally {
                      setSavingQuestions(false);
                    }
                  }}
                >
                  {t("prof_save_answers")}
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(profileCompletion.steps_status || [])
                  .filter((s) => s.is_custom_question)
                  .map((q) => {
                    const val = questionAnswers[q.step_key];
                    return (
                      <div key={q.step_key} className="p-3 rounded-xl bg-surface-hover/60 border border-border space-y-1.5">
                        <label className="block text-xs font-semibold text-text-primary">
                          {q.title} {q.is_required && <span className="text-rose-500">*</span>}
                        </label>
                        {q.description && <p className="text-[11px] text-text-secondary">{q.description}</p>}
                        {q.question_type === "textarea" ? (
                          <textarea
                            rows={2}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary"
                            value={val || ""}
                            onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                          />
                        ) : q.question_type === "yes_no" ? (
                          <div className="flex gap-3 pt-1">
                            {["Yes", "No"].map((opt) => (
                              <label key={opt} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                                <input
                                  type="radio"
                                  name={`q_${q.step_key}`}
                                  checked={val === opt}
                                  onChange={() => setQuestionAnswers((p) => ({ ...p, [q.step_key]: opt }))}
                                />
                                <span>{opt === "Yes" ? t("prof_yes") : t("prof_no")}</span>
                              </label>
                            ))}
                          </div>
                        ) : q.question_type === "single_select" ? (
                          <select
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary"
                            value={val || ""}
                            onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                          >
                            <option value="">{t("prof_select_opt")}</option>
                            {(q.options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : q.question_type === "multi_select" ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {(q.options || []).map((opt) => {
                              const arr = Array.isArray(val) ? val : [];
                              const checked = arr.includes(opt);
                              return (
                                <label key={opt} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                                      setQuestionAnswers((p) => ({ ...p, [q.step_key]: next }));
                                    }}
                                  />
                                  <span>{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        ) : (
                          <input
                            type={q.question_type === "number" ? "number" : "text"}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary"
                            value={val || ""}
                            onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                          />
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Platform Profile Coupon & Expiry Notifications */}
          {offerNotifications.length > 0 && (
            <div className="mt-4 pt-4 border-t border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-text-primary">
                  {t("prof_alerts_heading", { count: offerNotifications.filter((n) => !n.is_read).length })}
                </span>
                {offerNotifications.some((n) => !n.is_read) && (
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    onClick={async () => {
                      await axiosInstance.put(`${API_URL}/india/v1/shop/epc/offer-notifications/read`, {}, { withCredentials: true }).catch(() => {});
                      setOfferNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                    }}
                  >
                    {t("prof_mark_read")}
                  </button>
                )}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {offerNotifications.slice(0, 5).map((n) => (
                  <div
                    key={n._id}
                    className={`p-2.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                      n.is_read ? "bg-surface border-border text-text-secondary" : "bg-amber-500/10 border-amber-500/30 text-text-primary font-medium"
                    }`}
                  >
                    <div>
                      <div className="font-bold">{n.title}</div>
                      <div className="text-[11px] mt-0.5">{n.message}</div>
                    </div>
                    {n.coupon_code && (
                      <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono font-bold text-[11px] shrink-0">
                        {n.coupon_code}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB SELECTOR (Solar Store Pill Container - Single Row) ───────── */}
      <div className="flex items-center gap-1.5 p-1.5 bg-surface border border-border rounded-2xl shadow-xs w-full overflow-x-auto">
        {canManageOffices && (
          <button
            onClick={() => setActiveTab("states")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "states"
              ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
              : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
          >
            <FiShield size={14} />
            <span>{t("prof_tab_states")}</span>
            <span
              className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "states"
                ? "bg-white/20 text-white"
                : "bg-surface-hover text-text-muted border border-border"
                }`}
            >
              {profileData?.onboarded_states?.length || 0}
            </span>
          </button>
        )}

        {canManageOffices && (
          <button
            onClick={() => setActiveTab("offices")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "offices"
              ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
              : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
          >
            <FiHome size={14} />
            <span>{t("prof_tab_offices")}</span>
            <span
              className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "offices"
                ? "bg-white/20 text-white"
                : "bg-surface-hover text-text-muted border border-border"
                }`}
            >
              {profileData?.offices?.length || 0}
            </span>
          </button>
        )}

        {isEpcAdminOrOwner && (
          <button
            onClick={() => setActiveTab("preferences")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "preferences"
              ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
              : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
          >
            <FiZap size={14} />
            <span>{t("prof_tab_prefs")}</span>
          </button>
        )}

        {isEpcAdminOrOwner && (
          <button
            onClick={() => setActiveTab("verification_form")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "verification_form"
              ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
              : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
          >
            <FiCheckCircle size={14} />
            <span>{t("prof_tab_verif")}</span>
            <span
              className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "verification_form"
                ? "bg-white/20 text-white"
                : "bg-surface-hover text-text-muted border border-border"
                }`}
            >
              {(profileCompletion?.steps_status || []).filter((s) => s.is_custom_question).length}
            </span>
          </button>
        )}

        <button
          onClick={() => setActiveTab("epc_warehouses")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "epc_warehouses"
            ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
            : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
            }`}
        >
          <FiMapPin size={14} />
          <span>{t("prof_tab_wh")}</span>
          <span
            className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "epc_warehouses"
              ? "bg-white/20 text-white"
              : "bg-surface-hover text-text-muted border border-border"
              }`}
          >
            {warehousesCount}
          </span>
        </button>

        {isEpcAdminOrOwner && (
          <button
            onClick={() => setActiveTab("cart_approvals")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${activeTab === "cart_approvals"
              ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-md shadow-primary/25"
              : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              }`}
          >
            <FiCheckCircle size={14} />
            <span>{t("prof_tab_approvals")}</span>
            <span
              className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "cart_approvals"
                ? "bg-white/20 text-white"
                : "bg-surface-hover text-text-muted border border-border"
                }`}
            >
              {cartApprovalsCount}
            </span>
          </button>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: MULTI-STATE ONBOARDING WITH GST                              */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "states" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-5 rounded-2xl border border-border shadow-xs">
            <div>
              <h2 className="text-lg font-black text-text-primary flex items-center gap-2">
                <FiShield className="text-primary" /> {t("prof_s1_title")}
              </h2>
              <p className="text-text-secondary text-xs mt-0.5">
                {t("prof_s1_sub")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setStateOtpStep(1);
                setShowAddStateModal(true);
              }}
              className="bg-gradient-to-r from-primary to-primary-end hover:from-primary-600 hover:to-primary text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-sm shadow-primary/20 transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <FiPlus size={15} />
              <span>{t("prof_s1_cta")}</span>
            </button>
          </div>

          {/* Multi-State Govt-Registered Pending Onboarding Suggestion Banner */}
          {profileData?.pending_registered_states?.length > 0 && (
            <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black uppercase tracking-wider">
                    {t("prof_multi_state_badge")}
                  </span>
                  <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                    {t("prof_more_states", { count: profileData.pending_registered_states.length, word: profileData.pending_registered_states.length > 1 ? t("prof_state_plur") : t("prof_state_sing") })}
                  </span>
                </div>
                <p className="text-xs text-indigo-800 dark:text-indigo-300">
                  {t("prof_govt_rec_pre")}{" "}
                  <strong>{profileData.pending_registered_states.map((s) => s.state_name).join(", ")}</strong>
                  {t("prof_govt_rec_post")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStateOtpStep(1);
                  setShowAddStateModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                {t("prof_verify_onboard")}
              </button>
            </div>
          )}

          {/* Pending Admin Verification States */}
          {profileData?.pending_verification_states?.length > 0 && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p className="text-xs font-black text-amber-900 dark:text-amber-200 uppercase tracking-wider flex items-center gap-1.5">
                  <FiAlertCircle size={14} className="text-amber-600 dark:text-amber-400" />
                  {t("prof_pending_admin_title", { count: profileData.pending_verification_states.length })}
                </p>
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  {t("prof_pending_admin_sub")}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {profileData.pending_verification_states.map((pst) => (
                  <div key={pst.id || pst.state_id} className="bg-surface rounded-xl border border-amber-300 dark:border-amber-600/50 p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-text-primary">{pst.state_name}</p>
                      <p className="text-[11px] font-mono text-text-secondary">{pst.gst_number}</p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-500/40 text-[10px] font-bold shrink-0">
                      {t("prof_pending_admin_chip")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unverified Primary GSTIN Notice (e.g., Legacy / Unverified Account) */}
          {account.gstin && !account.is_gstin_active && account.gst_verification_status === "unverified" && (
            <div className="bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-black text-amber-900 dark:text-amber-200 uppercase tracking-wider">
                  {t("prof_unverified_gst", { gstin: account.gstin })}
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {t("prof_unverified_desc_pre")}<strong className="font-mono">{account.gstin}</strong>{t("prof_unverified_desc_post")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStateOtpStep(1);
                  setShowAddStateModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                {t("prof_verify_gst_now")}
              </button>
            </div>
          )}

          {/* Onboarded States Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {profileData?.onboarded_states?.map((st) => {
              const stateOffices = (profileData?.offices || []).filter(
                (o) => o.state_id?.toString() === st.state_id?.toString()
              );
              const homeOffice = stateOffices.find((o) => o.is_home_office);

              return (
                <div
                  key={st.id || st.state_id}
                  className="bg-surface rounded-2xl border border-border hover:border-primary/40 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col justify-between"
                >
                  <div className="p-5">
                    {/* State Header */}
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 dark:bg-sky-500/15 text-primary dark:text-sky-300 flex items-center justify-center font-black text-sm">
                          {st.state_name.substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <h3 className="font-black text-base text-text-primary leading-tight">
                            {st.state_name}
                          </h3>
                          <span className="text-[11px] text-text-muted">
                            {t("prof_state_id", { id: st.state_id.slice(-6) })}
                          </span>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-success bg-success/10 px-2.5 py-1 rounded-full border border-success/20">
                        <FiCheck size={12} /> {t("prof_active")}
                      </span>
                    </div>

                    {/* GSTIN Box */}
                    <div className="bg-surface-hover rounded-xl p-3 border border-border/80 my-3">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-1">
                        <span className="font-bold uppercase tracking-wider text-[10px]">
                          {t("prof_state_gstin")}
                        </span>
                        <button
                          onClick={() => handleCopyGst(st.gst_number)}
                          className="hover:text-primary transition-colors flex items-center gap-1 text-[11px] font-semibold"
                          title={t("prof_copy_gstin")}
                        >
                          {copiedGst === st.gst_number ? (
                            <span className="text-success flex items-center gap-0.5">
                              <FiCheck size={12} /> {t("prof_copied")}
                            </span>
                          ) : (
                            <span className="flex items-center gap-1">
                              <FiCopy size={12} /> {t("prof_copy")}
                            </span>
                          )}
                        </button>
                      </div>
                      <div className="font-mono font-black text-text-primary text-sm tracking-wider">
                        {st.gst_number}
                      </div>
                    </div>

                    {/* Office Presence Info */}
                    <div className="space-y-1.5 text-xs text-text-secondary pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">{t("prof_dist_offices")}</span>
                        <span className="font-bold text-text-primary">
                          {t("prof_n_locations", { count: stateOffices.length })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">{t("prof_home_office_hq")}</span>
                        <span
                          className={`font-bold ${homeOffice ? "text-accent" : "text-text-muted italic"
                            }`}
                        >
                          {homeOffice ? homeOffice.district_name : t("prof_not_tagged")}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="px-5 py-3 bg-surface-hover/60 border-t border-border flex items-center justify-between text-xs">
                    <button
                      onClick={() => {
                        setSelectedStateFilter(st.state_id);
                        setActiveTab("offices");
                      }}
                      className="text-primary dark:text-sky-300 hover:text-primary-hover dark:hover:text-sky-200 font-bold flex items-center gap-1 group"
                    >
                      {t("prof_view_dist_offices")}{" "}
                      <FiArrowRight className="group-hover:translate-x-0.5 transition-transform" />
                    </button>
                    <button
                      onClick={() => {
                        setNewOfficeForm((prev) => ({
                          ...prev,
                          state_id: st.state_id,
                        }));
                        fetchDistrictsForState(st.state_id);
                        setShowAddOfficeModal(true);
                      }}
                      className="text-text-secondary hover:text-accent font-bold"
                    >
                      {t("prof_add_dist_btn")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: MULTI-DISTRICT OFFICES & HOME OFFICE TAGGING                 */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "offices" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-5 rounded-2xl border border-border shadow-xs">
            <div>
              <h2 className="text-lg font-black text-text-primary flex items-center gap-2">
                <FiHome className="text-primary" /> {t("prof_s2_title")}
              </h2>
              <p className="text-text-secondary text-xs mt-0.5">
                {t("prof_s2_sub_pre")}<strong className="text-text-primary">{t("prof_s2_sub_bold")}</strong>{t("prof_s2_sub_post")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (
                  selectedStateFilter !== "all" &&
                  selectedStateFilter
                ) {
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    state_id: selectedStateFilter,
                  }));
                  fetchDistrictsForState(selectedStateFilter);
                } else if (profileData?.onboarded_states?.length > 0) {
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    state_id: profileData.onboarded_states[0].state_id,
                  }));
                  fetchDistrictsForState(profileData.onboarded_states[0].state_id);
                }
                setShowAddOfficeModal(true);
              }}
              className="bg-gradient-to-r from-primary to-primary-end hover:from-primary-600 hover:to-primary text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-sm shadow-primary/20 transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <FiPlus size={15} />
              <span>{t("prof_add_new_office")}</span>
            </button>
          </div>

          {/* State Filter Buttons */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
            <button
              onClick={() => setSelectedStateFilter("all")}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${selectedStateFilter === "all"
                ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-sm shadow-primary/25"
                : "bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                }`}
            >
              {t("prof_all_states_count", { count: profileData?.offices?.length || 0 })}
            </button>
            {profileData?.onboarded_states?.map((st) => {
              const count = (profileData?.offices || []).filter(
                (o) => o.state_id?.toString() === st.state_id?.toString()
              ).length;
              return (
                <button
                  key={st.state_id}
                  onClick={() => setSelectedStateFilter(st.state_id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${selectedStateFilter === st.state_id
                    ? "bg-gradient-to-r from-primary to-primary-end text-white shadow-sm shadow-primary/25"
                    : "bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                    }`}
                >
                  <span>{st.state_name}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${selectedStateFilter === st.state_id
                      ? "bg-white/20 text-white"
                      : "bg-surface-hover text-text-muted border border-border/80"
                      }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Offices List / Grid */}
          {filteredOffices.length === 0 ? (
            <div className="bg-surface rounded-2xl border border-dashed border-border p-12 text-center shadow-xs">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center mx-auto mb-3">
                <FiHome size={28} />
              </div>
              <h3 className="text-base font-bold text-text-primary">
                {t("prof_no_offices_title")}
              </h3>
              <p className="text-xs text-text-secondary max-w-md mx-auto mt-1 mb-5">
                {t("prof_no_offices_sub")}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (profileData?.onboarded_states?.length > 0) {
                    setNewOfficeForm((prev) => ({
                      ...prev,
                      state_id: profileData.onboarded_states[0].state_id,
                    }));
                    fetchDistrictsForState(profileData.onboarded_states[0].state_id);
                  }
                  setShowAddOfficeModal(true);
                }}
                className="bg-gradient-to-r from-primary to-primary-end hover:from-primary-600 hover:to-primary text-white font-bold text-xs py-2.5 px-6 rounded-xl shadow-md shadow-primary/20 transition-all inline-flex items-center gap-2 cursor-pointer"
              >
                <FiPlus size={15} />
                <span>{t("prof_add_first_office")}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredOffices.map((office) => {
                return (
                  <div
                    key={office.id || office._id}
                    className={`bg-surface rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md ${office.is_home_office
                      ? "border-amber-400/80 ring-2 ring-amber-400/20"
                      : "border-border hover:border-primary/40"
                      }`}
                  >
                    <div>
                      {/* Office Image Banner */}
                      <div className="relative h-40 bg-slate-900 overflow-hidden flex items-center justify-center text-slate-500">
                        {office.photo_url ? (
                          <img
                            src={
                              office.photo_url.startsWith("http")
                                ? office.photo_url
                                : `${API_URL.replace("/api", "")}${office.photo_url.startsWith("/") ? "" : "/"}${office.photo_url}`
                            }
                            alt={office.office_name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                              if (e.currentTarget.nextElementSibling) {
                                e.currentTarget.nextElementSibling.classList.remove("hidden");
                                e.currentTarget.nextElementSibling.classList.add("flex");
                              }
                            }}
                          />
                        ) : null}
                        <div className={`${office.photo_url ? "hidden" : "flex"} flex-col items-center justify-center gap-1`}>
                          <FiCamera size={26} className="text-slate-600" />
                          <span className="text-[11px] text-slate-400 font-medium">
                            {t("prof_photo_proof")}
                          </span>
                        </div>

                        {/* Top Badge: Home Office vs Branch Office */}
                        <div className="absolute top-3 left-3 flex items-center gap-2">
                          {office.is_home_office ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-md">
                              <FiStar size={13} className="fill-current" /> {t("prof_state_hq_badge")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-900/80 backdrop-blur-sm text-sky-300 border border-sky-400/30">
                              <FiBriefcase size={13} /> {t("prof_branch_badge")}
                            </span>
                          )}
                        </div>

                        {/* District Badge */}
                        <div className="absolute bottom-3 left-3 bg-slate-950/80 backdrop-blur-sm px-2.5 py-1 rounded-lg text-xs font-black text-white border border-white/10">
                          📍 {office.district_name}, {office.state_name}
                        </div>
                      </div>

                      {/* Content */}
                      <div className="p-5 space-y-3">
                        <div>
                          <h3 className="font-black text-base text-text-primary leading-snug">
                            {office.office_name}
                          </h3>
                          <p className="text-xs text-text-secondary mt-1 flex items-start gap-1.5 leading-relaxed">
                            <FiMapPin className="text-primary shrink-0 mt-0.5" />
                            <span>
                              {office.address}, {t("prof_pin_prefix", { pin: office.pincode })}
                            </span>
                          </p>
                        </div>

                        {/* Contact details */}
                        <div className="pt-2 border-t border-border/80 flex items-center justify-between text-xs text-text-secondary">
                          <span className="flex items-center gap-1">
                            <FiPhone className="text-emerald-500" />
                            {office.contact_phone || account.whatsapp || t("prof_na")}
                          </span>
                          <span className="font-semibold text-text-muted">
                            {office.contact_person || account.name}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Action Footer */}
                    <div className="px-5 py-3 bg-surface-hover/70 border-t border-border flex items-center justify-between text-xs gap-2">
                      {!office.is_home_office ? (
                        <button
                          onClick={() =>
                            handleSetHomeOffice(
                              office.id || office._id,
                              office.office_name
                            )
                          }
                          className="font-bold text-accent hover:text-amber-600 flex items-center gap-1"
                        >
                          <FiStar size={13} /> {t("prof_tag_home")}
                        </button>
                      ) : (
                        <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                          <FiCheckCircle size={13} /> {t("prof_primary_hq")}
                        </span>
                      )}

                      <button
                        onClick={() =>
                          handleDeleteOffice(
                            office.id || office._id,
                            office.office_name
                          )
                        }
                        className="text-text-muted hover:text-danger p-1 rounded transition-colors"
                        title={t("prof_del_office_title")}
                      >
                        <FiTrash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: BUSINESS & KIT PREFERENCES (ONBOARDING PREFERENCES)          */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "preferences" && (
        <EpcPreferencesProfileTab />
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 4: ADDITIONAL VERIFICATION & SURVEY FORM (ADMIN QUESTIONS)      */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "verification_form" && (
        <div className="bg-surface border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-text-primary">
                {t("prof_vf_title")}
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                {t("prof_vf_sub")}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              loading={savingQuestions}
              onClick={async () => {
                setSavingQuestions(true);
                try {
                  const payload = Object.entries(questionAnswers).map(([step_key, answer]) => ({ step_key, answer }));
                  const ansRes = await axiosInstance.post(
                    `${API_URL}/india/v1/shop/epc/profile-completion/answers`,
                    { answers: payload },
                    { withCredentials: true }
                  );
                  if (ansRes.data?.success) {
                    setProfileCompletion((prev) => ({ ...(prev || {}), ...(ansRes.data.data || {}) }));
                    window.dispatchEvent(new Event("epc-profile-updated"));
                    dispatch(setAlert({ type: "success", message: t("prof_vf_ok") }));
                  }
                } catch (err) {
                  dispatch(setAlert({ type: "error", message: err.response?.data?.message || t("prof_vf_err") }));
                } finally {
                  setSavingQuestions(false);
                }
              }}
            >
              {t("prof_vf_submit")}
            </Button>
          </div>

          {(profileCompletion?.steps_status || []).filter((s) => s.is_custom_question).length === 0 ? (
            <div className="p-8 text-center text-xs text-text-secondary border border-dashed border-border rounded-xl">
              {t("prof_vf_empty")}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(profileCompletion?.steps_status || [])
                .filter((s) => s.is_custom_question)
                .map((q) => {
                  const val = questionAnswers[q.step_key];
                  return (
                    <div key={q.step_key} className="p-4 rounded-xl bg-surface-hover/60 border border-border space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-text-primary">
                          {q.title} {q.is_required && <span className="text-danger">*</span>}
                        </label>
                        {q.completed && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                            {t("prof_saved")}
                          </span>
                        )}
                      </div>
                      {q.description && <p className="text-[11px] text-text-secondary">{q.description}</p>}
                      {q.question_type === "textarea" ? (
                        <textarea
                          rows={2}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                          value={val || ""}
                          onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                        />
                      ) : q.question_type === "yes_no" ? (
                        <select
                          className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                          value={val || ""}
                          onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                        >
                          <option value="">{t("prof_select_dash")}</option>
                          <option value="Yes">{t("prof_yes")}</option>
                          <option value="No">{t("prof_no")}</option>
                        </select>
                      ) : q.question_type === "single_select" ? (
                        <select
                          className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                          value={val || ""}
                          onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                        >
                          <option value="">{t("prof_select_dash")}</option>
                          {(q.options || []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : q.question_type === "multi_select" ? (
                        <div className="flex flex-wrap gap-2">
                          {(q.options || []).map((opt) => {
                            const arr = Array.isArray(val) ? val : [];
                            const checked = arr.includes(opt);
                            return (
                              <label key={opt} className="inline-flex items-center gap-1.5 text-xs bg-surface px-2.5 py-1 rounded-lg border border-border cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                                    setQuestionAnswers((p) => ({ ...p, [q.step_key]: next }));
                                  }}
                                />
                                <span>{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type={q.question_type === "number" ? "number" : q.question_type === "date" ? "date" : "text"}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                          value={val || ""}
                          onChange={(e) => setQuestionAnswers((p) => ({ ...p, [q.step_key]: e.target.value }))}
                        />
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}



      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 5: DELIVERY WAREHOUSES (SELECT FROM STATE/GSTIN WAREHOUSES)     */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "warehouses" && (
        <div className="bg-surface border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="border-b border-border pb-4">
            <h2 className="text-base sm:text-lg font-extrabold text-text-primary">
              {t("prof_wh_title", { count: selectedWarehouses.length })}
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              {t("prof_wh_sub")}
            </p>
          </div>

          {/* Dropdown Picker + Add Warehouse Button */}
          <div className="p-4 rounded-xl bg-surface-hover/50 border border-border space-y-3">
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <select
                value={warehousePickerId}
                onChange={(e) => setWarehousePickerId(e.target.value)}
                className="flex-1 px-3 py-2 text-xs font-bold rounded-xl border border-border bg-surface text-text-primary"
              >
                <option value="">{t("prof_wh_select_ph", { count: availableWarehouses.length })}</option>
                {availableWarehouses.map((wh) => {
                  const alreadyAdded = selectedWarehouses.some((s) => String(s.warehouse_id) === String(wh._id));
                  return (
                    <option key={wh._id} value={wh._id} disabled={alreadyAdded}>
                      {wh.warehouse_code} • {wh.state_name || t("prof_active")}{wh.pincode ? ` (${wh.pincode})` : ""}{alreadyAdded ? t("prof_wh_already") : ""}
                    </option>
                  );
                })}
              </select>
              <Button
                variant="primary"
                size="sm"
                loading={savingWarehouse}
                disabled={!warehousePickerId}
                onClick={async () => {
                  if (!warehousePickerId) return;
                  setSavingWarehouse(true);
                  try {
                    const addRes = await axiosInstance.post(
                      `${API_URL}/india/v1/shop/epc/selected-warehouses`,
                      { warehouse_id: warehousePickerId },
                      { withCredentials: true }
                    );
                    if (addRes.data?.success) {
                      setSelectedWarehouses(addRes.data.data || []);
                      setWarehousePickerId("");
                      dispatch(setAlert({ type: "success", message: t("prof_wh_ok_add") }));
                    }
                  } catch (err) {
                    dispatch(setAlert({ type: "error", message: err.response?.data?.message || t("prof_wh_err_add") }));
                  } finally {
                    setSavingWarehouse(false);
                  }
                }}
              >
                {t("prof_wh_add_btn")}
              </Button>
            </div>

            {/* Live Manager Preview for Selected Dropdown Option */}
            {warehousePickerId && (() => {
              const previewWh = availableWarehouses.find((w) => String(w._id) === String(warehousePickerId));
              if (!previewWh) return null;
              return (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="font-extrabold text-blue-900 dark:text-blue-200">
                      {previewWh.warehouse_code} ({previewWh.state_name})
                    </div>
                    {previewWh.address && <div className="text-[11px] text-slate-600 dark:text-slate-300">{previewWh.address} {previewWh.pincode ? `• ${t("prof_pin_prefix", { pin: previewWh.pincode })}` : ""}</div>}
                  </div>
                  <div className="text-[11px] bg-white dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-700">
                    <span className="font-bold text-slate-700 dark:text-slate-200">{t("prof_wh_mgr")}</span>
                    <span className="font-semibold text-blue-700 dark:text-blue-300">
                      {previewWh.manager_name || t("prof_wh_not_assigned")}
                    </span>
                    {previewWh.manager_phone && <span className="text-slate-500"> • {previewWh.manager_phone}</span>}
                    {previewWh.manager_email && <span className="text-slate-500"> • {previewWh.manager_email}</span>}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Saved Selected Warehouses List */}
          {selectedWarehouses.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-secondary border border-dashed border-border rounded-xl">
              {t("prof_wh_empty")}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {selectedWarehouses.map((wh) => (
                <div
                  key={wh.warehouse_id || wh._id}
                  className="p-4 rounded-xl bg-surface-hover/50 border border-border flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-sm text-text-primary">
                        {wh.warehouse_code || wh.warehouse_name}
                      </span>
                      {wh.state_name && (
                        <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                          {wh.state_name}
                        </span>
                      )}
                    </div>
                    {wh.address && (
                      <div className="text-[11px] text-text-secondary">{wh.address} {wh.pincode ? `(${t("prof_pin_prefix", { pin: wh.pincode })})` : ""}</div>
                    )}
                    <div className="p-2.5 rounded-lg bg-surface border border-border text-[11px] space-y-0.5 mt-2">
                      <div className="font-bold text-text-primary">
                        {t("prof_mgr_prefix", { name: wh.manager_name || t("prof_wh_not_assigned") })}
                      </div>
                      {wh.manager_phone && <div className="text-text-secondary">{t("prof_phone_prefix", { phone: wh.manager_phone })}</div>}
                      {wh.manager_email && <div className="text-text-secondary">{t("prof_email_prefix", { email: wh.manager_email })}</div>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const delRes = await axiosInstance.delete(
                          `${API_URL}/india/v1/shop/epc/selected-warehouses/${wh.warehouse_id || wh._id}`,
                          { withCredentials: true }
                        );
                        if (delRes.data?.success) {
                          setSelectedWarehouses(delRes.data.data || []);
                          dispatch(setAlert({ type: "success", message: t("prof_wh_ok_del") }));
                        }
                      } catch (err) {
                        dispatch(setAlert({ type: "error", message: t("prof_wh_err_del") }));
                      }
                    }}
                    className="w-full py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold cursor-pointer"
                  >
                    {t("prof_wh_remove")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "epc_warehouses" && (
        <EpcWarehouseManagementTab statesList={allStates} />
      )}

      {activeTab === "cart_approvals" && (
        <EpcCartApprovalsTab />
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: ONBOARD NEW STATE WITH GST                                   */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      <Dialog
        isOpen={showAddStateModal}
        onClose={() => setShowAddStateModal(false)}
        title={t("prof_modal_onboard_title")}
        size="md"
      >
        <form onSubmit={handleOnboardState} className="space-y-4 py-2">
          <div className="bg-primary/10 dark:bg-sky-500/15 border border-primary/20 dark:border-sky-400/30 rounded-xl p-3.5 text-xs text-primary dark:text-sky-300 leading-relaxed flex items-start gap-2.5">
            <FiShield size={18} className="shrink-0 mt-0.5 text-primary dark:text-sky-300" />
            <div>
              <p className="font-bold">{t("prof_gst_act_title")}</p>
              <p className="text-text-secondary mt-0.5">
                {t("prof_gst_act_desc")}
              </p>
            </div>
          </div>

          {/* Select State */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider">
                {t("prof_sel_state_lbl")} <span className="text-danger">*</span>
              </label>
              {selectedOnboardState && (
                <span className="text-[11px] font-bold text-primary dark:text-sky-300 bg-primary/10 dark:bg-sky-500/15 border border-primary/20 dark:border-sky-400/30 px-2.5 py-0.5 rounded-full">
                  {t("prof_expected_code", { codes: getGstStateCodesForState(selectedOnboardState.name).join(t("prof_or_sep")) })}
                </span>
              )}
            </div>
            <DropdownWithSearchInput
              value={newStateForm.state_id}
              onChange={(val) => {
                setNewStateForm((prev) => ({
                  ...prev,
                  state_id: val,
                }));
                setGstFetchSuccess(null);
                setGstFetchError(null);
              }}
              options={[
                ...recommendedStatesForOnboarding.map((s) => ({
                  value: s.id?.toString(),
                  text: `⭐ ${s.name}${t("prof_reg_verify_suffix")}`,
                })),
                ...otherStatesForOnboarding.map((s) => ({
                  value: s.id?.toString(),
                  text: s.name,
                })),
              ]}
              placeholder={t("prof_choose_state_ph")}
              searchPlaceholder={t("prof_search_state_ph")}
              className="w-full"
              triggerClassName="py-2.5 text-sm font-bold"
              mobileBottomSheet
              sheetTitle={t("prof_sel_state_lbl")}
            />
          </div>

          {/* GSTIN Field with State-Code Cross-Check & Verification Action */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider">
                {t("prof_gstin_for_state")} <span className="text-danger">*</span>
              </label>
              {newStateForm.gst_number.trim().length === 15 && (
                <button
                  type="button"
                  onClick={handleLookupGst}
                  disabled={isFetchingGst || (gstStateValidation && !gstStateValidation.isValid)}
                  className="text-xs font-bold text-primary dark:text-sky-300 hover:text-primary-hover dark:hover:text-sky-200 flex items-center gap-1 bg-primary/10 dark:bg-sky-500/15 hover:bg-primary/20 dark:hover:bg-sky-500/25 border border-primary/20 dark:border-sky-400/30 px-2.5 py-0.5 rounded-md transition-colors disabled:opacity-50"
                >
                  <FiRefreshCw size={12} className={isFetchingGst ? "animate-spin" : ""} />
                  {isFetchingGst ? t("prof_fetching_details") : t("prof_auto_fetch_info")}
                </button>
              )}
            </div>

            <div className="relative">
              <input
                type="text"
                value={newStateForm.gst_number}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase().trim();
                  setNewStateForm((prev) => ({
                    ...prev,
                    gst_number: val,
                  }));
                  setGstFetchError(null);
                  if (val.length < 15) setGstFetchSuccess(null);
                }}
                placeholder="e.g. 24AAAFB1234A1Z5"
                maxLength={15}
                required
                className={`w-full px-3.5 py-2.5 bg-surface border rounded-xl font-mono text-sm font-bold uppercase tracking-wider text-text-primary focus:outline-none transition-colors ${gstStateValidation
                  ? gstStateValidation.isValid
                    ? "border-success/60 focus:border-success"
                    : "border-danger focus:border-danger bg-danger/5"
                  : "border-border focus:border-primary"
                  }`}
              />
              {gstStateValidation && (
                <div className="absolute right-3 top-1/2 -translate-y-1/2">
                  {gstStateValidation.isValid ? (
                    <FiCheckCircle size={18} className="text-success" />
                  ) : (
                    <FiAlertCircle size={18} className="text-danger" />
                  )}
                </div>
              )}
            </div>

            {/* Duplicate GSTIN in own account warning */}
            {duplicateGstInOwnAccount && (
              <div className="mt-1.5 text-xs p-2 rounded-lg flex items-start gap-1.5 bg-danger/10 text-danger border border-danger/20 font-bold">
                <FiAlertCircle size={14} className="shrink-0 mt-0.5" />
                <span>{duplicateGstInOwnAccount}</span>
              </div>
            )}

            {/* Real-time State Code Match / Mismatch Feedback Banner */}
            {gstStateValidation && (
              <div
                className={`mt-1.5 text-xs p-2 rounded-lg flex items-start gap-1.5 ${gstStateValidation.isValid
                  ? "bg-success/10 text-success border border-success/20 font-bold"
                  : "bg-danger/10 text-danger border border-danger/20 font-bold"
                  }`}
              >
                {gstStateValidation.isValid ? (
                  <FiCheckCircle size={14} className="shrink-0 mt-0.5" />
                ) : (
                  <FiAlertCircle size={14} className="shrink-0 mt-0.5" />
                )}
                <span>{gstStateValidation.message}</span>
              </div>
            )}

            {!gstStateValidation && (
              <p className="text-[10px] text-text-muted mt-1">
                {t("prof_gst_hint_15")}
              </p>
            )}
          </div>

          {/* Quick Auto-fetch button prompt if user entered 15 chars and not fetched yet */}
          {newStateForm.gst_number.trim().length === 15 &&
            gstStateValidation?.isValid &&
            !gstFetchSuccess && (
              <button
                type="button"
                onClick={handleLookupGst}
                disabled={isFetchingGst}
                className="w-full py-2.5 px-3 bg-primary/10 dark:bg-sky-500/15 hover:bg-primary/20 dark:hover:bg-sky-500/25 border border-primary/30 dark:border-sky-400/35 rounded-xl text-xs font-bold text-primary dark:text-sky-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FiRefreshCw size={14} className={isFetchingGst ? "animate-spin" : ""} />
                {isFetchingGst
                  ? t("prof_verifying_gst")
                  : t("prof_click_auto_fetch")}
              </button>
            )}

          {/* Verified GST Preview Box (Auto-fetched Information) */}
          {gstFetchSuccess && (
            <div className="bg-success/10 border border-success/30 rounded-xl p-3 text-xs space-y-1.5 animate-fadeIn">
              <div className="flex items-center justify-between">
                <span className="font-bold text-success flex items-center gap-1.5">
                  <FiCheckCircle size={14} /> {t("prof_gst_auto_fetched")}
                </span>
                <span className="bg-success text-white px-2 py-0.5 rounded-full text-[10px] font-black uppercase">
                  {gstFetchSuccess.status || t("prof_active")}
                </span>
              </div>
              <p className="text-text-primary font-bold text-sm">
                {gstFetchSuccess.legal_name}
              </p>
              {gstFetchSuccess.trade_name && (
                <p className="text-text-secondary text-xs">
                  {t("prof_trade_name_lbl")} <span className="font-bold text-text-primary">{gstFetchSuccess.trade_name}</span>
                </p>
              )}
              {gstFetchSuccess.address && (
                <p className="text-text-muted text-[11px] leading-relaxed">
                  {t("prof_addr_lbl")} {gstFetchSuccess.address}
                </p>
              )}
            </div>
          )}

          {gstFetchError && (
            <div className="bg-danger/10 border border-danger/20 rounded-xl p-2.5 text-xs text-danger font-medium flex items-center gap-2">
              <FiAlertCircle size={14} className="shrink-0" />
              <span>{gstFetchError}</span>
            </div>
          )}

          {/* Business / Legal Name (Auto-filled by GST API) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_legal_entity_lbl")}
              </label>
              <input
                type="text"
                value={newStateForm.legal_name}
                onChange={(e) =>
                  setNewStateForm((prev) => ({
                    ...prev,
                    legal_name: e.target.value,
                  }))
                }
                placeholder={company.legal_name || t("prof_legal_ph")}
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm font-bold text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_trade_brand_lbl")}
              </label>
              <input
                type="text"
                value={newStateForm.trade_name}
                onChange={(e) =>
                  setNewStateForm((prev) => ({
                    ...prev,
                    trade_name: e.target.value,
                  }))
                }
                placeholder={company.name || t("prof_trade_ph")}
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm font-bold text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowAddStateModal(false);
                setGstFetchSuccess(null);
                setGstFetchError(null);
              }}
              className="px-4 py-2.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
            >
              {t("prof_cancel")}
            </button>
            <button
              type="submit"
              disabled={isAddingState || (gstStateValidation && !gstStateValidation.isValid)}
              className="bg-gradient-to-r from-primary to-primary-end hover:from-primary-600 hover:to-primary text-white font-bold text-xs py-2.5 px-6 rounded-xl shadow-md shadow-primary/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              {isAddingState ? t("prof_verifying_onb") : t("prof_verify_onboard")}
            </button>
          </div>
        </form>
      </Dialog>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: ADD DISTRICT OFFICE + HOME OFFICE TAGGING                    */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      <Dialog
        isOpen={showAddOfficeModal}
        onClose={() => setShowAddOfficeModal(false)}
        title={t("prof_modal_office_title")}
        size="lg"
      >
        <form onSubmit={handleAddOffice} className="space-y-4 py-2">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed flex items-start gap-2.5">
            <FiStar size={18} className="shrink-0 mt-0.5 text-amber-500" />
            <div>
              <p className="font-bold">{t("prof_home_vs_branch")}</p>
              <p className="text-text-secondary mt-0.5">
                {t("prof_home_vs_branch_desc")}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* State Selection */}
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_state_onboarded_lbl")} <span className="text-danger">*</span>
              </label>
              <DropdownWithSearchInput
                value={newOfficeForm.state_id}
                onChange={(sId) => {
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    state_id: sId,
                    cluster_id: "",
                    district_id: "",
                  }));
                  fetchDistrictsForState(sId);
                }}
                options={(profileData?.onboarded_states || []).map((st) => ({
                  value: st.state_id?.toString(),
                  text: st.state_name,
                }))}
                placeholder={t("prof_sel_onb_state")}
                searchPlaceholder={t("prof_search_state_ph")}
                className="w-full"
                triggerClassName="py-2.5 text-sm font-bold"
                mobileBottomSheet
                sheetTitle={t("prof_sel_onb_state")}
              />
            </div>

            {/* District Selection */}
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_district_lbl")} <span className="text-danger">*</span>
              </label>
              <DropdownWithSearchInput
                value={newOfficeForm.district_id}
                onChange={(distId) => {
                  const matchingCluster = stateClusters.find((c) =>
                    (c.district_ids || []).some(
                      (d) => (d._id || d.id || d)?.toString() === distId
                    )
                  );
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    district_id: distId,
                    cluster_id: prev.cluster_id || (matchingCluster ? (matchingCluster._id || matchingCluster.id) : ""),
                  }));
                }}
                disabled={!newOfficeForm.state_id || loadingDistricts}
                options={filteredOfficeDistricts.map((d) => ({
                  value: d.id?.toString(),
                  text: d.name,
                }))}
                placeholder={
                  loadingDistricts
                    ? t("prof_loading_dist")
                    : t("prof_choose_dist")
                }
                searchPlaceholder={t("prof_search_dist")}
                className="w-full"
                triggerClassName="py-2.5 text-sm font-bold"
                mobileBottomSheet
                sheetTitle={t("prof_select_dist_sheet")}
              />
            </div>
          </div>

          {/* Office Name */}
          <div>
            <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
              {t("prof_office_name_lbl")}
            </label>
            <input
              type="text"
              value={newOfficeForm.office_name}
              onChange={(e) =>
                setNewOfficeForm((prev) => ({
                  ...prev,
                  office_name: e.target.value,
                }))
              }
              placeholder={t("prof_office_name_ph")}
              className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:border-primary"
            />
          </div>

          {/* Address & Pincode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_office_addr_lbl")} <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={newOfficeForm.address}
                onChange={(e) =>
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    address: e.target.value,
                  }))
                }
                placeholder={t("prof_office_addr_ph")}
                required
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_pincode_lbl")} <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={newOfficeForm.pincode}
                onChange={(e) =>
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    pincode: e.target.value.replace(/\D/g, "").slice(0, 6),
                  }))
                }
                placeholder={t("prof_pincode_ph")}
                maxLength={6}
                required
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm font-mono text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Contact Person & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_contact_name_lbl")}
              </label>
              <input
                type="text"
                value={newOfficeForm.contact_person}
                onChange={(e) =>
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    contact_person: e.target.value,
                  }))
                }
                placeholder={account.name || t("prof_contact_name_ph")}
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
                {t("prof_contact_phone_lbl")}
              </label>
              <input
                type="tel"
                value={newOfficeForm.contact_phone}
                onChange={(e) =>
                  setNewOfficeForm((prev) => ({
                    ...prev,
                    contact_phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                  }))
                }
                placeholder={t("prof_contact_phone_ph")}
                maxLength={10}
                className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Office Photo Upload Proof */}
          <div>
            <label className="text-xs font-black text-text-secondary uppercase tracking-wider block mb-1.5">
              {t("prof_photo_proof_lbl")}
            </label>
            <div className="border-2 border-dashed border-border rounded-2xl p-4 text-center hover:border-primary/50 transition-colors">
              {newOfficeForm.photo_preview ? (
                <div className="relative inline-block">
                  <img
                    src={newOfficeForm.photo_preview}
                    alt="Preview"
                    className="w-48 h-28 object-cover rounded-xl shadow-md border border-border"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setNewOfficeForm((prev) => ({
                        ...prev,
                        photo_file: null,
                        photo_preview: null,
                      }))
                    }
                    className="absolute -top-2 -right-2 bg-danger text-white rounded-full p-1 shadow"
                  >
                    <FiX size={14} />
                  </button>
                </div>
              ) : (
                <label className="cursor-pointer block">
                  <FiUploadCloud size={28} className="text-primary mx-auto mb-1.5" />
                  <span className="text-xs font-bold text-text-primary block">
                    {t("prof_upload_photo")}
                  </span>
                  <span className="text-[10px] text-text-muted">
                    {t("prof_upload_hint")}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* HOME OFFICE TAGGING CHECKBOX */}
          <div className="bg-surface-hover border border-border rounded-2xl p-4 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              id="is_home_office_check"
              checked={newOfficeForm.is_home_office}
              onChange={(e) =>
                setNewOfficeForm((prev) => ({
                  ...prev,
                  is_home_office: e.target.checked,
                }))
              }
              className="w-5 h-5 rounded text-accent focus:ring-accent mt-0.5"
            />
            <label
              htmlFor="is_home_office_check"
              className="cursor-pointer text-xs"
            >
              <span className="font-black text-text-primary block text-sm flex items-center gap-1.5">
                <FiStar className="text-amber-500 fill-amber-500" /> {t("prof_tag_hq_title")}
              </span>
              <span className="text-text-secondary text-xs block mt-0.5">
                {t("prof_tag_hq_desc", { state: profileData?.onboarded_states?.find((s) => s.state_id === newOfficeForm.state_id)?.state_name || t("prof_this_state") })}
              </span>
            </label>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowAddOfficeModal(false)}
              className="px-4 py-2.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
            >
              {t("prof_cancel")}
            </button>
            <button
              type="submit"
              disabled={isAddingOffice}
              className="bg-gradient-to-r from-primary to-primary-end hover:from-primary-600 hover:to-primary text-white font-bold text-xs py-2.5 px-6 rounded-xl shadow-md shadow-primary/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              {isAddingOffice ? t("prof_saving_office") : t("prof_save_office_btn")}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
