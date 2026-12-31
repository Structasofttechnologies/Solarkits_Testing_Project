
// pages/SignUp.jsx
import { useState, useEffect, useMemo, useRef } from "react";
import { trackEvent } from "../utils/ga4";
import { useNavigate, Link } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import { FiEye, FiEyeOff, FiArrowRight, FiArrowLeft, FiPhone, FiMail, FiPackage, FiTrendingUp, FiShield, FiCheckCircle, FiInfo, FiSmartphone, FiMessageSquare, FiClock } from "react-icons/fi";
import Button from "../Components/Button";
import CustomInput from "../Components/CustomInput";
import IconButton from "../Components/IconButton";
import DropdownWithSearchInput from "../Components/DropdownWithSearchInput";
import OTPInput from "../Components/OTPInput";
import { setAlert } from "../features/alert.slice";
import { logout } from "../features/auth.slice";
import { getStorePolicies } from "../services/storeLandingService";
import Seo from "../Components/Seo";
import Dialog from "../Components/Dialog";
import { useLanguage } from "../i18n/LanguageContext";

const DEFAULT_OTP_EXPIRY_SECONDS = 30 * 60;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 30;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;

function normalizeCompanyNameForMatch(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/^\s*m\s*\/?\s*s\.?\s+/i, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\bprivate\b/g, "pvt")
    .replace(/\blimited\b/g, "ltd")
    .replace(/\bcompany\b/g, "co")
    .replace(/\bcorporation\b/g, "corp")
    .replace(/\benterprises\b/g, "enterprise")
    .replace(/\bindustries\b/g, "industry")
    .replace(/\s+/g, " ")
    .trim();
}

function checkCompanyNameMatchesGst(selectedName, legalName, tradeName) {
  const selNorm = normalizeCompanyNameForMatch(selectedName);
  if (!selNorm) return true;
  const targets = [legalName, tradeName].map(normalizeCompanyNameForMatch).filter(Boolean);
  if (targets.length === 0) return true;

  const selTokens = new Set(selNorm.split(" ").filter((t) => t.length > 1));
  for (const tgt of targets) {
    if (selNorm === tgt || selNorm.includes(tgt) || tgt.includes(selNorm)) return true;
    const tgtTokens = new Set(tgt.split(" ").filter((t) => t.length > 1));
    if (selTokens.size === 0 || tgtTokens.size === 0) continue;
    let overlap = 0;
    for (const tok of selTokens) {
      if (tgtTokens.has(tok)) overlap += 1;
    }
    const union = selTokens.size + tgtTokens.size - overlap;
    if (union > 0 && overlap / union >= 0.75) return true;
    if (overlap >= Math.min(selTokens.size, tgtTokens.size) && Math.min(selTokens.size, tgtTokens.size) >= 2) return true;
  }
  return false;
}

// Create axios instance with base URL
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
  timeout: 0,
  headers: {
    'Content-Type': 'application/json',
  },
});



// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

export default function SignUp() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isAuthenticated, user: activeUser } = useSelector((state) => state.auth_slice);
  const [currentStep, setCurrentStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isCustomEpc, setIsCustomEpc] = useState(false);
  const [showEmailDropdown, setShowEmailDropdown] = useState(false);
  const [useSameWhatsapp, setUseSameWhatsapp] = useState(true); // New state for manual EPC

  // API Loading states
  const [loading, setLoading] = useState({
    sendOtp: false,
    verifyOtp: false,
    createAccount: false,
    resendOtp: false
  });

  // Data states
  const [states, setStates] = useState([]);
  const [epcs, setEpcs] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [groupedEpcs, setGroupedEpcs] = useState({});

  // UI states
  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingEpcs, setLoadingEpcs] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);

  // Timer states (resend cooldown + OTP expiry countdown)
  const [emailTimer, setEmailTimer] = useState(0);
  const [whatsappTimer, setWhatsappTimer] = useState(0);
  const [emailExpiryTimer, setEmailExpiryTimer] = useState(0);
  const [whatsappExpiryTimer, setWhatsappExpiryTimer] = useState(0);
  const [otpExpiryMinutes, setOtpExpiryMinutes] = useState(30);
  const emailTimerRef = useRef(null);
  const whatsappTimerRef = useRef(null);
  const emailExpiryRef = useRef(null);
  const whatsappExpiryRef = useRef(null);

  // Enhanced flow states
  const [userType, setUserType] = useState(null); //"predefined" or"manual"
  const [selectedEpcData, setSelectedEpcData] = useState(null);
  const [selectedEpcName, setSelectedEpcName] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [verificationAttempted, setVerificationAttempted] = useState(false);
  const [verifyingGst, setVerifyingGst] = useState(false);
  const [gstVerifyStatus, setGstVerifyStatus] = useState(null);
  const [gstMobileAutofilled, setGstMobileAutofilled] = useState(false);
  const [gstNameAutofilled, setGstNameAutofilled] = useState(false);
  const lastCheckedGstinRef = useRef("");
  const [nameMismatchModal, setNameMismatchModal] = useState({
    open: false,
    selectedName: "",
    legalName: "",
    tradeName: "",
  });
  const [mobileMismatchModal, setMobileMismatchModal] = useState({
    open: false,
    enteredMobile: "",
    last3: null,
    message: "",
  });
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [dynamicTermsPolicy, setDynamicTermsPolicy] = useState(null);

  useEffect(() => {
    getStorePolicies()
      .then((policies) => {
        if (policies?.terms_of_service) {
          setDynamicTermsPolicy(policies.terms_of_service);
        }
      })
      .catch((err) => console.warn("Could not load dynamic terms policy for signup:", err));
  }, []);

  const [formData, setFormData] = useState({
    // Step 1 - Basic Info
    stateId: "",
    stateName: "",
    epcName: "",
    customEpcName: "",
    epcEmail: "",
    epcId: "",
    whatsappNumber: "",
    registeredNumber: "", // New field for manual EPC
    gstin: "", // Mandatory for manual EPC
    districtId: "",
    districtName: "",

    // Step 2 - OTP Verification
    emailOTP: "",
    whatsappOTP: "",

    // Step 3 - Password
    password: "",
    confirmPassword: "",
    agreeToTerms: [],
    emailMarketingConsent: false,
    whatsappMarketingConsent: false,
    agreeToUserPolicy: false,
  });

  const [errors, setErrors] = useState({});

  // Terms checkbox options
  const termsOptions = [
    { value: "agree", label: t("su_terms_label") }
  ];

  // Custom EPC checkbox options
  const customEpcCheckboxOptions = [
    { value: "custom", label: t("su_custom_epc_label") }
  ];

  // WhatsApp same number checkbox options
  const sameWhatsappOptions = [
    { value: "same", label: t("su_same_wa_label") }
  ];

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (emailTimerRef.current) clearInterval(emailTimerRef.current);
      if (whatsappTimerRef.current) clearInterval(whatsappTimerRef.current);
      if (emailExpiryRef.current) clearInterval(emailExpiryRef.current);
      if (whatsappExpiryRef.current) clearInterval(whatsappExpiryRef.current);
    };
  }, []);

  // Fetch states on component mount
  useEffect(() => {
    fetchStates();
  }, []);

  // Auto-fill WhatsApp when checkbox is checked
  useEffect(() => {
    if (useSameWhatsapp && formData.registeredNumber) {
      setFormData(prev => ({
        ...prev,
        whatsappNumber: formData.registeredNumber
      }));
    }
  }, [useSameWhatsapp, formData.registeredNumber]);

  // Fetch states from API (only real states activated in admin panel)
  const fetchStates = async () => {
    setLoadingStates(true);
    try {
      const response = await api.get('/india/v1/geo/states');

      if (response.data?.states && Array.isArray(response.data.states) && response.data.states.length > 0) {
        setStates(response.data.states);
      } else {
        // Backup query to active states endpoint
        const backupRes = await api.get('/geolocation/active-states');
        if (backupRes.data?.states && Array.isArray(backupRes.data.states)) {
          setStates(backupRes.data.states);
        } else {
          setStates([]);
        }
      }
    } catch (error) {
      console.error('Error fetching states:', error);
      try {
        const backupRes = await api.get('/geolocation/active-states');
        if (backupRes.data?.states && Array.isArray(backupRes.data.states)) {
          setStates(backupRes.data.states);
        } else {
          setStates([]);
        }
      } catch (backupErr) {
        console.error('Error in backup fetch states:', backupErr);
        setStates([]);
      }
    } finally {
      setLoadingStates(false);
    }
  };

  // Handle state selection
  const handleStateChange = async (selectedStateId) => {
    const selectedIdStr = String(selectedStateId ?? "");
    const selectedState = states.find(s => String(s?.id ?? s?._id ?? "") === selectedIdStr);
    const selectedStateName = selectedState?.name || "";

    setFormData(prev => ({
      ...prev,
      stateId: selectedStateId,
      stateName: selectedStateName,
      epcName: "",
      epcEmail: "",
      epcId: "",
      customEpcName: "",
      gstin: "",
      registeredNumber: "",
      whatsappNumber: "",
      districtId: "",
      districtName: ""
    }));

    setSelectedEpcName("");
    setSelectedEpcData(null);
    setShowEmailDropdown(false);
    lastCheckedGstinRef.current = "";
    setGstVerifyStatus(null);
    setGstMobileAutofilled(false);
    setGstNameAutofilled(false);
    setGroupedEpcs({});
    setEpcs([]);
    setDistricts([]);

    if (selectedStateId) {
      await Promise.all([
        fetchEpcsByState(selectedStateId),
        fetchDistrictsByState(selectedStateId, selectedStateName)
      ]);
    }

    if (errors.stateId) {
      setErrors(prev => ({ ...prev, stateId: "" }));
    }
  };

  const [epcLoadError, setEpcLoadError] = useState("");

  // Fetch EPCs by state (strictly real DB records — NEVER show fake/default EPC companies)
  const fetchEpcsByState = async (stateId) => {
    if (!stateId) {
      setEpcs([]);
      setGroupedEpcs({});
      setEpcLoadError("");
      setLoadingEpcs(false);
      return;
    }
    // Clear stale list immediately so previous state's EPCs never flash during loading
    setEpcs([]);
    setGroupedEpcs({});
    setEpcLoadError("");
    setLoadingEpcs(true);
    try {
      const response = await api.get(`/india/v1/auth/epcs-by-state?state_id=${stateId}`);
      const epcList = Array.isArray(response.data?.epcs) ? response.data.epcs : [];

      setEpcs(epcList);

      const grouped = epcList.reduce((acc, epc) => {
        if (!epc?.name) return acc;
        if (!acc[epc.name]) {
          acc[epc.name] = [];
        }
        acc[epc.name].push({
          id: epc.id,
          name: epc.name,
          email: epc.email || "",
          has_gstin: Boolean(epc.has_gstin),
          gst_number: epc.gst_number || null
        });
        return acc;
      }, {});

      setGroupedEpcs(grouped);
    } catch (error) {
      console.error('Error fetching EPCs:', error);
      setEpcs([]);
      setGroupedEpcs({});
      setEpcLoadError("Could not load EPC list. Please retry or select \"My EPC is not in the list\".");
    } finally {
      setLoadingEpcs(false);
    }
  };

  // Fetch districts by state (only real districts activated in admin panel)
  const fetchDistrictsByState = async (stateId, stateName = "") => {
    setLoadingDistricts(true);
    try {
      const response = await api.get(`/india/v1/geo/districts?state_id=${stateId}`);

      if (response.data?.districts && Array.isArray(response.data.districts) && response.data.districts.length > 0) {
        setDistricts(response.data.districts);
        setLoadingDistricts(false);
        return;
      }

      // Secondary check against active districts endpoint
      const backupRes = await api.get(`/geolocation/active-districts?state_id=${stateId}`);
      if (backupRes.data?.districts && Array.isArray(backupRes.data.districts) && backupRes.data.districts.length > 0) {
        setDistricts(backupRes.data.districts);
        setLoadingDistricts(false);
        return;
      }
      setDistricts([]);
    } catch (error) {
      console.error('Error fetching districts:', error);
      try {
        const backupRes = await api.get(`/geolocation/active-districts?state_id=${stateId}`);
        if (backupRes.data?.districts && Array.isArray(backupRes.data.districts)) {
          setDistricts(backupRes.data.districts);
        } else {
          setDistricts([]);
        }
      } catch (backupErr) {
        console.error('Error in backup fetch districts:', backupErr);
        setDistricts([]);
      }
    } finally {
      setLoadingDistricts(false);
    }
  };

  // Transform states for dropdown
  const stateOptions = useMemo(() => {
    return states
      .filter(state => state?.id != null || state?._id != null)
      .map(state => ({
        value: String(state.id ?? state._id),
        text: state.name
      }));
  }, [states]);

  // Transform districts for dropdown
  const districtOptions = useMemo(() => {
    return districts
      .filter(district => district?.id != null || district?._id != null)
      .map(district => ({
        value: String(district.id ?? district._id),
        text: district.name
      }));
  }, [districts]);

  // Transform EPC names for dropdown
  const epcNameOptions = useMemo(() => {
    return Object.keys(groupedEpcs).map(name => ({
      value: name,
      text: <span className="capitalize">{name}</span>,
      searchable: name.toLowerCase(),
    }));
  }, [groupedEpcs]);

  // Transform emails for dropdown based on selected EPC name
  const emailOptions = useMemo(() => {
    if (!selectedEpcName || !groupedEpcs[selectedEpcName]) return [];

    return groupedEpcs[selectedEpcName]
      .filter(epc => Boolean(epc?.email && String(epc.email).trim()))
      .map(epc => {
        const email = String(epc.email).trim();
        return {
          value: email,
          text: email,
          data: epc,
          searchable: email.toLowerCase()
        };
      });
  }, [selectedEpcName, groupedEpcs]);

  // Handle EPC name selection
  const handleEpcNameChange = (selectedValue) => {
    setSelectedEpcName(selectedValue);
    lastCheckedGstinRef.current = "";
    setGstVerifyStatus(null);
    setGstMobileAutofilled(false);
    setGstNameAutofilled(false);
    setFormData(prev => ({
      ...prev,
      epcName: selectedValue,
      epcEmail: "",
      epcId: "",
      customEpcName: "",
      gstin: "",
      whatsappNumber: "",
    }));
    setSelectedEpcData(null);

    if (selectedValue && groupedEpcs[selectedValue]) {
      const entries = groupedEpcs[selectedValue];
      const entriesWithEmail = entries.filter(epc => Boolean(epc?.email && String(epc.email).trim()));

      if (entries.length === 1 || entriesWithEmail.length === 0) {
        const epc = entries[0];
        setFormData(prev => ({
          ...prev,
          epcEmail: epc.email || "",
          epcId: epc.id
        }));
        setSelectedEpcData(epc);
        setUserType('predefined');
        setShowEmailDropdown(false);
      } else if (entriesWithEmail.length === 1) {
        const epc = entriesWithEmail[0];
        setFormData(prev => ({
          ...prev,
          epcEmail: epc.email,
          epcId: epc.id
        }));
        setSelectedEpcData(epc);
        setUserType('predefined');
        setShowEmailDropdown(false);
      } else {
        setShowEmailDropdown(true);
        setSelectedEpcData(null);
        setUserType(null);
      }
    }

    if (errors.epcName) {
      setErrors(prev => ({ ...prev, epcName: "" }));
    }
  };

  // Handle email selection
  const handleEmailChange = (selectedEmail) => {
    const cleanEmail = (selectedEmail || '').toLowerCase().replace(/\s+/g, '');
    setFormData(prev => ({
      ...prev,
      epcEmail: cleanEmail
    }));

    if (cleanEmail && selectedEpcName && groupedEpcs[selectedEpcName]) {
      const selectedEpc = groupedEpcs[selectedEpcName].find(epc => (epc.email || '').toLowerCase() === cleanEmail);
      if (selectedEpc) {
        setSelectedEpcData(selectedEpc);
        setFormData(prev => ({
          ...prev,
          epcId: selectedEpc.id
        }));
        setUserType('predefined');
      }
    }

    if (errors.epcEmail) {
      setErrors(prev => ({ ...prev, epcEmail: "" }));
    }
  };

  // Quick eKYC GST Verification handler (auto-triggered on valid 15-char GSTIN)
  const handleVerifyGstin = async (gstinOverride = null, { force = false } = {}) => {
    const cleanGst = (typeof gstinOverride === "string" ? gstinOverride : (formData.gstin || ""))
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");
    if (!cleanGst || cleanGst.length !== 15 || !GSTIN_REGEX.test(cleanGst)) {
      return;
    }
    if (!force && lastCheckedGstinRef.current === cleanGst) {
      return;
    }

    lastCheckedGstinRef.current = cleanGst;
    setVerifyingGst(true);
    setGstVerifyStatus(null);
    setGstMobileAutofilled(false);
    setGstNameAutofilled(false);
    setErrors(prev => (prev.gstin ? { ...prev, gstin: "" } : prev));
    try {
      const response = await api.post('/india/v1/auth/verify-gst', { gstin: cleanGst });
      const resData = response.data?.data || {};
      if (response.data?.is_valid || response.data?.success) {
        const gstLegal = resData.legal_name || "";
        const gstTrade = resData.trade_name || resData.business_name || "";
        const gstAutoName = (gstTrade || gstLegal || "").trim();
        const gstRegMobile = resData.registered_mobile ? String(resData.registered_mobile).replace(/\D/g, '').slice(-10) : "";
        setGstVerifyStatus({
          valid: true,
          trade_name: gstTrade || gstLegal || t("su_gst_verified_active"),
          legal_name: gstLegal || gstTrade || "",
          has_registered_mobile: Boolean(resData.has_registered_mobile),
          date_of_registration: resData.date_of_registration || null,
          gst_age_days: resData.gst_age_days ?? null,
          gst_age_years: resData.gst_age_years ?? null,
          verified_epc_subtype: resData.verified_epc_subtype || null,
          epc_experience_label: resData.epc_experience_label || null,
          message: t("su_gst_ok_msg")
        });

        // For New (not-in-list) EPCs: auto-fill EPC Name from verified GST record
        if (isCustomEpc && gstAutoName) {
          setFormData(prev => ({
            ...prev,
            customEpcName: gstAutoName,
            epcName: gstAutoName,
          }));
          setErrors(prev => ({ ...prev, epcName: "" }));
          setGstNameAutofilled(true);
        }

        // Auto-fill mobile number from verified GST record
        if (gstRegMobile.length === 10) {
          if (isCustomEpc) {
            setFormData(prev => ({
              ...prev,
              registeredNumber: gstRegMobile,
              ...(useSameWhatsapp ? { whatsappNumber: gstRegMobile } : {}),
            }));
            setErrors(prev => ({
              ...prev,
              registeredNumber: "",
              ...(useSameWhatsapp ? { whatsappNumber: "" } : {}),
            }));
          } else {
            setFormData(prev => ({
              ...prev,
              whatsappNumber: gstRegMobile,
            }));
            setErrors(prev => ({ ...prev, whatsappNumber: "" }));
          }
          setGstMobileAutofilled(true);
        }

        // Warn (non-blocking) if selected company name from the list doesn't match GSTIN name
        if (!isCustomEpc && selectedEpcName && (gstLegal || gstTrade)) {
          const matches = checkCompanyNameMatchesGst(selectedEpcName, gstLegal, gstTrade);
          if (!matches) {
            setNameMismatchModal({
              open: true,
              selectedName: selectedEpcName,
              legalName: gstLegal || gstTrade,
              tradeName: gstTrade && gstTrade !== gstLegal ? gstTrade : "",
            });
          }
        }
      } else {
        const errorMsg = resData.error_message || response.data?.message || t("su_gst_err_invalid");
        setGstVerifyStatus({
          valid: false,
          message: errorMsg
        });
        setErrors(prev => ({ ...prev, gstin: errorMsg }));
      }
    } catch (err) {
      const errText = err.response?.data?.message || err.message || t("su_gst_err_req");
      const isNetworkError = !err.response || err.response.status >= 500;
      setGstVerifyStatus({
        valid: false,
        message: errText,
        isNetworkError,
      });
      setErrors(prev => ({ ...prev, gstin: errText }));
      if (err.response?.status === 409 || err.response?.data?.already_registered) {
        dispatch(setAlert({
          type: "warning",
          message: errText
        }));
      }
    } finally {
      setVerifyingGst(false);
    }
  };

  // Automatically validate GSTIN with Quick eKYC as soon as 15 valid chars are entered
  useEffect(() => {
    if (!isCustomEpc && selectedEpcData?.has_gstin) {
      return;
    }
    const cleanGst = (formData.gstin || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!cleanGst || cleanGst.length < 15) {
      lastCheckedGstinRef.current = "";
      return;
    }
    if (!GSTIN_REGEX.test(cleanGst)) {
      lastCheckedGstinRef.current = "";
      setGstVerifyStatus({
        valid: false,
        message: t("su_gst_err_fmt"),
      });
      return;
    }
    if (lastCheckedGstinRef.current === cleanGst) {
      return;
    }
    const timer = setTimeout(() => {
      handleVerifyGstin(cleanGst);
    }, 450);
    return () => clearTimeout(timer);
  }, [formData.gstin, isCustomEpc, selectedEpcData?.has_gstin]);

  // Handle district selection
  const handleDistrictChange = (selectedDistrictId) => {
    const selectedIdStr = String(selectedDistrictId ?? "");
    const selectedDistrict = districts.find(d => String(d?.id ?? d?._id ?? "") === selectedIdStr);

    setFormData(prev => ({
      ...prev,
      districtId: selectedDistrictId,
      districtName: selectedDistrict?.name || ""
    }));

    if (errors.districtId) {
      setErrors(prev => ({ ...prev, districtId: "" }));
    }
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;

    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: "" }));
    }

    if (type === "checkbox") {
      setFormData(prev => ({
        ...prev,
        [name]: checked ? [value] : []
      }));
    } else {
      let cleanedValue = value;
      // Strict Email validation: Always lowercase, strictly remove all spaces/gaps
      if (name === "epcEmail") {
        cleanedValue = value.toLowerCase().replace(/\s+/g, '');
      } else if (name === "gstin") {
        // GSTIN: Always uppercase, strictly remove all spaces/gaps
        cleanedValue = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
        lastCheckedGstinRef.current = "";
        if (gstVerifyStatus) setGstVerifyStatus(null);
        if (gstMobileAutofilled) setGstMobileAutofilled(false);
        if (gstNameAutofilled) setGstNameAutofilled(false);
      } else if (name === "registeredNumber" || name === "whatsappNumber") {
        // Phone numbers: Only digits, max 10 digits
        cleanedValue = value.replace(/\D/g, '').slice(0, 10);
        if (gstMobileAutofilled) setGstMobileAutofilled(false);
      }
      setFormData(prev => ({
        ...prev,
        [name]: cleanedValue
      }));
    }
  };

  const handleCustomEpcNameChange = (e) => {
    const { value } = e.target;
    if (gstNameAutofilled) setGstNameAutofilled(false);
    setFormData(prev => ({
      ...prev,
      customEpcName: value,
      epcName: value,
    }));

    if (errors.epcName) {
      setErrors(prev => ({ ...prev, epcName: "" }));
    }
  };

  const handleEmailOTPChange = (otp) => {
    setFormData(prev => ({ ...prev, emailOTP: otp }));
    if (errors.emailOTP) {
      setErrors(prev => ({ ...prev, emailOTP: "" }));
    }
    if (isVerified) {
      setIsVerified(false);
    }
    setVerificationAttempted(false);
  };

  const handleWhatsappOTPChange = (otp) => {
    setFormData(prev => ({ ...prev, whatsappOTP: otp }));
    if (errors.whatsappOTP) {
      setErrors(prev => ({ ...prev, whatsappOTP: "" }));
    }
    if (isVerified) {
      setIsVerified(false);
    }
    setVerificationAttempted(false);
  };

  const toggleCustomEpc = (e) => {
    const isChecked = e.target.checked;

    setIsCustomEpc(isChecked);
    lastCheckedGstinRef.current = "";
    setGstVerifyStatus(null);
    setGstMobileAutofilled(false);
    setGstNameAutofilled(false);

    if (isChecked) {
      setUserType('manual');
      setSelectedEpcName("");
      setSelectedEpcData(null);
      setShowEmailDropdown(false);
      setUseSameWhatsapp(true); // Reset to default
      setFormData(prev => ({
        ...prev,
        epcName: "",
        epcEmail: "",
        epcId: "",
        customEpcName: "",
        registeredNumber: "",
        whatsappNumber: "",
        gstin: ""
      }));
    } else {
      setUserType(null);
      setFormData(prev => ({
        ...prev,
        epcName: "",
        epcEmail: "",
        epcId: "",
        customEpcName: "",
        registeredNumber: "",
        whatsappNumber: "",
        gstin: ""
      }));
    }
  };

  const handleSameWhatsappToggle = (e) => {
    const isChecked = e.target.checked;
    setUseSameWhatsapp(isChecked);

    if (isChecked && formData.registeredNumber) {
      setFormData(prev => ({
        ...prev,
        whatsappNumber: formData.registeredNumber
      }));
    } else if (!isChecked) {
      setFormData(prev => ({
        ...prev,
        whatsappNumber: ""
      }));
    }
  };

  const startCountdown = (timerRef, setter, seconds) => {
    const duration = Math.max(0, Math.floor(Number(seconds) || 0));
    setter(duration);
    if (timerRef.current) clearInterval(timerRef.current);
    if (duration <= 0) return;

    timerRef.current = setInterval(() => {
      setter(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const formatCountdown = (totalSeconds) => {
    const secs = Math.max(0, Math.floor(totalSeconds || 0));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  // Start email resend cooldown timer
  const startEmailTimer = (seconds = DEFAULT_RESEND_COOLDOWN_SECONDS) => {
    startCountdown(emailTimerRef, setEmailTimer, seconds);
  };

  // Start mobile SMS resend cooldown timer
  const startWhatsappTimer = (seconds = DEFAULT_RESEND_COOLDOWN_SECONDS) => {
    startCountdown(whatsappTimerRef, setWhatsappTimer, seconds);
  };

  // Start email & mobile OTP expiry countdowns
  const startEmailExpiryTimer = (seconds = DEFAULT_OTP_EXPIRY_SECONDS) => {
    startCountdown(emailExpiryRef, setEmailExpiryTimer, seconds);
  };

  const startWhatsappExpiryTimer = (seconds = DEFAULT_OTP_EXPIRY_SECONDS) => {
    startCountdown(whatsappExpiryRef, setWhatsappExpiryTimer, seconds);
  };

  // Send OTP API call
  const sendOTPs = async () => {
    setLoading(prev => ({ ...prev, sendOtp: true }));

    try {
      const cleanGst = formData.gstin ? formData.gstin.trim().toUpperCase() : null;
      const hasPreverifiedDbGst = Boolean(!isCustomEpc && selectedEpcData?.has_gstin);
      const payload = {
        name: isCustomEpc ? (formData.customEpcName || formData.epcName) : formData.epcName,
        company_name: isCustomEpc ? formData.customEpcName : (selectedEpcName || formData.epcName),
        company_id: formData.epcId || null,
        email: formData.epcEmail,
        user_type: userType,
        use_same_whatsapp: useSameWhatsapp,
        state_id: formData.stateId || null,
        state_name: formData.stateName || "",
        district_id: formData.districtId || null,
        district_name: formData.districtName || "",
        gstin: cleanGst,
        gst_verification_status: hasPreverifiedDbGst
          ? "on_file"
          : gstVerifyStatus?.valid
            ? "verified"
            : gstVerifyStatus?.valid === false
              ? "failed"
              : (cleanGst ? "pending" : "unverified"),
        gst_trade_name: gstVerifyStatus?.trade_name || null,
      };

      if (userType === "predefined") {
        payload.whatsapp = formData.whatsappNumber;
      }

      if (userType === "manual") {
        payload.registered_number = formData.registeredNumber;

        if (useSameWhatsapp) {
          payload.whatsapp = formData.registeredNumber;
        } else {
          payload.whatsapp = formData.whatsappNumber;
        }
      }

      const response = await api.post('/india/v1/auth/send-otp', payload);
      const expirySeconds = response.data?.expires_in_seconds || DEFAULT_OTP_EXPIRY_SECONDS;
      const expiryMins = response.data?.expires_in_minutes || Math.round(expirySeconds / 60);
      const cooldownSeconds = response.data?.resend_cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS;

      setOtpSent(true);
      setOtpExpiryMinutes(expiryMins);
      startEmailTimer(cooldownSeconds);
      startWhatsappTimer(cooldownSeconds);
      startEmailExpiryTimer(expirySeconds);
      startWhatsappExpiryTimer(expirySeconds);

      const mobileNumber = payload.whatsapp;
      dispatch(setAlert({
        type: "success",
        title: t("su_otp_sent_title"),
        message: t("su_otp_sent_msg", { email: formData.epcEmail, mobile: mobileNumber, mins: expiryMins }),
        hint: t("login_otp_hint"),
        duration: 8000,
      }));

      setCurrentStep(2);

    } catch (error) {
      console.error('Error sending OTPs:', error);

      let errorMessage = t("su_otp_send_fail");
      if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      } else if (error.message) {
        errorMessage = error.message;
      }

      if (error.response?.data?.error_code === "GST_MOBILE_MISMATCH") {
        const enteredMobile =
          userType === "manual" && useSameWhatsapp
            ? formData.registeredNumber
            : formData.whatsappNumber;
        const last3 = error.response?.data?.registered_mobile_last3 || null;
        setMobileMismatchModal({
          open: true,
          enteredMobile: enteredMobile || "",
          last3,
          message: errorMessage,
        });
        setErrors(prev => ({
          ...prev,
          ...(userType === "manual" && useSameWhatsapp
            ? { registeredNumber: errorMessage }
            : { whatsappNumber: errorMessage }),
        }));
        setCurrentStep(1);
        return;
      }

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
      }

      dispatch(setAlert({
        type: error.response?.status === 409 && /gstin/i.test(errorMessage) ? "warning" : "error",
        message: errorMessage
      }));

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
        setCurrentStep(1);
      }
    } finally {
      setLoading(prev => ({ ...prev, sendOtp: false }));
    }
  };

  // Verify BOTH OTPs together in a single API call
  const verifyBothOTPs = async () => {
    if (!formData.emailOTP || !formData.whatsappOTP) {
      dispatch(setAlert({
        type: "error",
        message: t("su_err_both_otp")
      }));
      return;
    }

    if (!/^[0-9]{6}$/.test(formData.emailOTP) || !/^[0-9]{6}$/.test(formData.whatsappOTP)) {
      dispatch(setAlert({
        type: "error",
        message: t("su_err_6_otp")
      }));
      return;
    }

    setLoading(prev => ({ ...prev, verifyOtp: true }));
    setVerificationAttempted(true);

    try {
      const response = await api.post('/india/v1/auth/verify-otp', {
        email: formData.epcEmail,
        emailOtp: formData.emailOTP,
        whatsapp: formData.whatsappNumber,
        mobile: formData.whatsappNumber,
        registered_whatsapp: formData.registeredNumber || formData.whatsappNumber,
        registered_number: formData.registeredNumber,
        use_same_whatsapp: useSameWhatsapp,
        whatsappOtp: formData.whatsappOTP,
        smsOtp: formData.whatsappOTP,
        mobileOtp: formData.whatsappOTP
      });

      setIsVerified(true);

      dispatch(setAlert({
        type: "success",
        message: t("su_otp_both_ok")
      }));

      setCurrentStep(3);

      if (emailTimerRef.current) clearInterval(emailTimerRef.current);
      if (whatsappTimerRef.current) clearInterval(whatsappTimerRef.current);
      if (emailExpiryRef.current) clearInterval(emailExpiryRef.current);
      if (whatsappExpiryRef.current) clearInterval(whatsappExpiryRef.current);

    } catch (error) {
      console.error('Error verifying OTPs:', error);

      let errorMessage = t("su_otp_ver_fail");
      if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      } else if (error.message) {
        errorMessage = error.message;
      }

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
      }

      dispatch(setAlert({
        type: error.response?.status === 409 && /gstin/i.test(errorMessage) ? "warning" : "error",
        message: errorMessage
      }));

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
        setCurrentStep(1);
      }
    } finally {
      setLoading(prev => ({ ...prev, verifyOtp: false }));
    }
  };

  // Resend OTP API call (channel-specific so the other channel's OTP stays valid)
  const resendOTP = async (type) => {
    setLoading(prev => ({ ...prev, resendOtp: true }));

    try {
      const whatsappTarget = formData.whatsappNumber || formData.registeredNumber;
      const channel = type === 'email' ? 'email' : 'mobile';
      const response = await api.post('/india/v1/auth/resend-otp', {
        channel,
        email: formData.epcEmail,
        whatsapp: whatsappTarget,
        registered_whatsapp: formData.registeredNumber || whatsappTarget,
        registered_number: formData.registeredNumber,
        use_same_whatsapp: useSameWhatsapp,
        use_registered_as_whatsapp: useSameWhatsapp,
        user_type: userType,
        gstin: formData.gstin ? formData.gstin.trim().toUpperCase() : null
      });

      const expirySeconds = response.data?.expires_in_seconds || DEFAULT_OTP_EXPIRY_SECONDS;
      const expiryMins = response.data?.expires_in_minutes || Math.round(expirySeconds / 60);
      const cooldownSeconds = response.data?.resend_cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS;
      setOtpExpiryMinutes(expiryMins);

      if (type === 'email') {
        startEmailTimer(cooldownSeconds);
        startEmailExpiryTimer(expirySeconds);
        setFormData(prev => ({ ...prev, emailOTP: "" }));
        dispatch(setAlert({
          type: "info",
          title: t("su_email_otp_resent"),
          message: t("su_email_otp_resent_msg", { email: formData.epcEmail, mins: expiryMins }),
          hint: t("login_otp_hint"),
          duration: 8000,
        }));
      } else {
        startWhatsappTimer(cooldownSeconds);
        startWhatsappExpiryTimer(expirySeconds);
        setFormData(prev => ({ ...prev, whatsappOTP: "" }));
        dispatch(setAlert({
          type: "info",
          message: t("su_sms_otp_resent_msg", { mobile: whatsappTarget, mins: expiryMins })
        }));
      }

      setIsVerified(false);
      setVerificationAttempted(false);

    } catch (error) {
      console.error('Error resending OTP:', error);

      let errorMessage = t("su_otp_resend_fail");
      if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      } else if (error.message) {
        errorMessage = error.message;
      }
      if (error.response?.data?.error_code === "GST_MOBILE_MISMATCH") {
        setMobileMismatchModal({
          open: true,
          enteredMobile: formData.whatsappNumber || formData.registeredNumber || "",
          last3: error.response?.data?.registered_mobile_last3 || null,
          message: errorMessage,
        });
        setCurrentStep(1);
        return;
      }

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
      }

      dispatch(setAlert({
        type: error.response?.status === 409 && /gstin/i.test(errorMessage) ? "warning" : "error",
        message: errorMessage
      }));

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
        setCurrentStep(1);
      }
    } finally {
      setLoading(prev => ({ ...prev, resendOtp: false }));
    }
  };

  // Create account API call
  const createAccount = async () => {
    setLoading(prev => ({ ...prev, createAccount: true }));

    try {
      const payload = {
        name: formData.epcName,
        email: formData.epcEmail,
        password: formData.password,
        pin: formData.password,
        user_type: userType,
        use_same_whatsapp: useSameWhatsapp,
        state: formData.stateId,
        district: formData.districtId,
        company_id: formData.epcId || null,
        company_name: isCustomEpc ? formData.customEpcName : null,
        gstin: formData.gstin ? formData.gstin.trim().toUpperCase() : null,
        email_marketing_consent: Boolean(formData.emailMarketingConsent),
        whatsapp_marketing_consent: Boolean(formData.whatsappMarketingConsent)
      };

      if (userType === "predefined") {
        payload.whatsapp = formData.whatsappNumber;
      }

      if (userType === "manual") {
        payload.registered_number = formData.registeredNumber;
        payload.whatsapp = useSameWhatsapp
          ? formData.registeredNumber
          : formData.whatsappNumber;
      }

      const response = await api.post('/india/v1/auth/create-account', payload);
      trackEvent('sign_up', { method: 'email_otp' });

      dispatch(setAlert({
        type: "success",
        message: response.data.message || t("su_acct_ok")
      }));

      navigate("/auth/login");

    } catch (error) {
      console.error('Error creating account:', error);

      let errorMessage = t("su_acct_fail");
      if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      } else if (error.message) {
        errorMessage = error.message;
      }

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
      }

      dispatch(setAlert({
        type: error.response?.status === 409 && /gstin/i.test(errorMessage) ? "warning" : "error",
        message: errorMessage
      }));

      if (error.response?.status === 409 && /gstin/i.test(errorMessage)) {
        setErrors(prev => ({ ...prev, gstin: errorMessage }));
        setGstVerifyStatus({ valid: false, message: errorMessage });
        setCurrentStep(1);
      }
    } finally {
      setLoading(prev => ({ ...prev, createAccount: false }));
    }
  };

  const validateStep1 = () => {
    const newErrors = {};
    let isValid = true;

    if (!formData.stateId) {
      newErrors.stateId = t("su_err_state");
      isValid = false;
    }

    if (isCustomEpc) {
      // Manual mode validation
      if (!formData.customEpcName.trim()) {
        newErrors.epcName = t("su_err_epc_name");
        isValid = false;
      }
      if (!formData.epcEmail?.trim()) {
        newErrors.epcEmail = t("su_err_email_man");
        isValid = false;
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.epcEmail)) {
        newErrors.epcEmail = t("su_err_email_val");
        isValid = false;
      }

      // Manual EPC specific validations
      // GSTIN Validation (Required + Auto Quick eKYC Verified)
      const cleanManualGst = (formData.gstin || "").trim().toUpperCase();
      if (!cleanManualGst) {
        newErrors.gstin = t("su_err_gst_req");
        isValid = false;
      } else if (!GSTIN_REGEX.test(cleanManualGst)) {
        newErrors.gstin = t("su_err_gst_15");
        isValid = false;
      } else if (verifyingGst) {
        newErrors.gstin = t("su_err_gst_wait");
        isValid = false;
      } else if (!gstVerifyStatus?.valid) {
        newErrors.gstin = gstVerifyStatus?.message || t("su_err_gst_ekyc");
        isValid = false;
      }

      if (!formData.registeredNumber?.trim()) {
        newErrors.registeredNumber = t("su_err_reg_num");
        isValid = false;
      } else if (!/^[0-9]{10}$/.test(formData.registeredNumber)) {
        newErrors.registeredNumber = t("su_err_10_num");
        isValid = false;
      }

      if (!useSameWhatsapp && !formData.whatsappNumber?.trim()) {
        newErrors.whatsappNumber = t("su_err_wa_req");
        isValid = false;
      } else if (!useSameWhatsapp && !/^[0-9]{10}$/.test(formData.whatsappNumber)) {
        newErrors.whatsappNumber = t("su_err_10_wa");
        isValid = false;
      }
    } else {
      // Predefined mode validation
      if (!selectedEpcName) {
        newErrors.epcName = t("su_err_sel_epc");
        isValid = false;
      }

      if (!formData.epcEmail?.trim()) {
        newErrors.epcEmail = showEmailDropdown
          ? t("su_err_sel_email")
          : t("su_err_email_req");
        isValid = false;
      } else if (!selectedEpcData?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.epcEmail)) {
        newErrors.epcEmail = t("su_err_email_val");
        isValid = false;
      }

      // Predefined EPC validation
      if (!formData.whatsappNumber?.trim()) {
        newErrors.whatsappNumber = t("su_err_wa_req");
        isValid = false;
      } else if (!/^[0-9]{10}$/.test(formData.whatsappNumber)) {
        newErrors.whatsappNumber = t("su_err_10_wa");
        isValid = false;
      }

      if (selectedEpcData && !selectedEpcData.has_gstin) {
        const cleanPredefGst = (formData.gstin || "").trim().toUpperCase();
        if (!cleanPredefGst) {
          newErrors.gstin = t("su_err_gst_req");
          isValid = false;
        } else if (!GSTIN_REGEX.test(cleanPredefGst)) {
          newErrors.gstin = t("su_err_gst_15");
          isValid = false;
        } else if (verifyingGst) {
          newErrors.gstin = t("su_err_gst_wait");
          isValid = false;
        } else if (!gstVerifyStatus?.valid) {
          newErrors.gstin = gstVerifyStatus?.message || t("su_err_gst_ekyc");
          isValid = false;
        }
      }
    }

    if (!formData.districtId) {
      newErrors.districtId = t("su_err_dist");
      isValid = false;
    }

    if (!formData.agreeToUserPolicy) {
      newErrors.agreeToUserPolicy = t("su_err_policy");
      isValid = false;
    }

    setErrors(newErrors);

    if (!isValid) {
      const firstError = Object.values(newErrors)[0];
      dispatch(setAlert({ type: "error", message: firstError }));
    }

    return isValid;
  };

  const validateStep2 = () => {
    const newErrors = {};
    let isValid = true;

    if (!formData.emailOTP) {
      newErrors.emailOTP = t("su_err_email_otp");
      isValid = false;
    } else if (!/^[0-9]{6}$/.test(formData.emailOTP)) {
      newErrors.emailOTP = t("su_err_6_otp");
      isValid = false;
    }

    if (!formData.whatsappOTP) {
      newErrors.whatsappOTP = t("su_err_wa_otp");
      isValid = false;
    } else if (!/^[0-9]{6}$/.test(formData.whatsappOTP)) {
      newErrors.whatsappOTP = t("su_err_6_otp");
      isValid = false;
    }

    setErrors(newErrors);

    if (!isValid) {
      const firstError = Object.values(newErrors)[0];
      dispatch(setAlert({ type: "error", message: firstError }));
    }

    return isValid;
  };

  const validateStep3 = () => {
    const newErrors = {};
    let isValid = true;

    if (!formData.password) {
      newErrors.password = t("su_err_pin_req");
      isValid = false;
    } else if (!/^\d{4}$/.test(formData.password.trim())) {
      newErrors.password = t("su_err_pin_fmt");
      isValid = false;
    }

    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = t("su_err_pin_match");
      isValid = false;
    }

    if (!formData.agreeToTerms || formData.agreeToTerms.length === 0) {
      newErrors.agreeToTerms = t("su_err_terms");
      isValid = false;
    }

    setErrors(newErrors);

    if (!isValid) {
      const firstError = Object.values(newErrors)[0];
      dispatch(setAlert({ type: "error", message: firstError }));
    }

    return isValid;
  };

  const handleStep1Submit = async (e) => {
    e.preventDefault();
    if (!validateStep1()) return;

    setIsVerified(false);
    setOtpSent(false);

    await sendOTPs();
  };

  const handleStep2Submit = async (e) => {
    e.preventDefault();
    if (!validateStep2()) return;

    await verifyBothOTPs();
  };

  const handleStep3Submit = async (e) => {
    e.preventDefault();
    if (!validateStep3()) return;

    if (!isVerified) {
      dispatch(setAlert({
        type: "error",
        message: t("su_err_otp_first")
      }));
      setCurrentStep(2);
      return;
    }

    await createAccount();
  };

  const handleResendEmailOTP = () => {
    if (emailTimer > 0) {
      dispatch(setAlert({
        type: "warning",
        message: t("su_wait_resend", { sec: emailTimer })
      }));
      return;
    }

    resendOTP('email');
  };

  const handleResendWhatsappOTP = () => {
    if (whatsappTimer > 0) {
      dispatch(setAlert({
        type: "warning",
        message: t("su_wait_resend", { sec: whatsappTimer })
      }));
      return;
    }

    resendOTP('whatsapp');
  };

  const goBack = () => {
    if (currentStep > 1) {
      setCurrentStep(prev => prev - 1);
      setErrors({});
    } else {
      navigate("/auth/login");
    }
  };

  const getStepTitle = () => {
    switch (currentStep) {
      case 1: return t("su_t1");
      case 2: return t("su_t2");
      case 3: return t("su_t3");
      default: return t("su_t_def");
    }
  };

  const getStepDescription = () => {
    switch (currentStep) {
      case 1: return t("su_d1");
      case 2: return t("su_d2");
      case 3: return t("su_d3");
      default: return "";
    }
  };

  const getEpcPlaceholder = () => {
    if (!formData.stateId) {
      return t("su_epc_ph_state");
    }
    if (loadingEpcs) {
      return t("su_epc_ph_load");
    }
    return t("su_epc_ph_sel");
  };

  const bothOTPsEntered = formData.emailOTP && formData.whatsappOTP &&
    formData.emailOTP.length === 6 && formData.whatsappOTP.length === 6;

  const getWhatsAppDisplayNumber = () => {
    if (userType === "predefined") {
      return formData.whatsappNumber;
    }
    if (userType === "manual") {
      return useSameWhatsapp ? formData.registeredNumber : formData.whatsappNumber;
    }
    return "";
  };

  if (isAuthenticated) {
    const activeLabel = activeUser?.company_name || activeUser?.name || activeUser?.email || t("su_existing_acct");
    return (
      <div className="min-h-screen bg-gradient-bg-subtle flex items-center justify-center px-4 py-12">
        <Seo
          title="Sign Up | SolarKits"
          description="Create a SolarKits account for your EPC company to buy solar kits online."
          path="/auth/signup"
          noindex
        />
        <div className="max-w-md w-full bg-surface rounded-2xl shadow-lg border border-border p-8 text-center">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
            <FiInfo className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold text-text-primary mb-2">
            {t("su_already_logged")}
          </h1>
          <p className="text-sm text-text-secondary mb-6">
            {t("su_already_desc_pre")}<span className="font-semibold text-text-primary">{activeLabel}</span>{t("su_already_desc_post")}
          </p>
          <div className="flex flex-col gap-3">
            <Button
              type="button"
              onClick={() => dispatch(logout())}
              className="w-full"
            >
              {t("su_logout_continue")}
            </Button>
            <button
              type="button"
              onClick={() => navigate("/preconfigured-combo-kit")}
              className="w-full py-2.5 px-4 rounded-xl border border-border text-sm font-semibold text-text-primary hover:bg-gray-50 transition-colors cursor-pointer"
            >
              {t("su_go_store")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-bg-subtle">
            <Seo
        title="Sign Up | SolarKits"
        description="Create a SolarKits account for your EPC company to buy solar kits online."
        path="/auth/signup"
        noindex
      />
      <div className="bg-gradient-to-r from-primary to-primary-end rounded-b-3xl shadow-lg mb-8">
        <div className="max-w-7xl mx-auto px-4 py-8">
          <div className="text-center">
            <h1 className="text-3xl lg:text-4xl font-bold text-white mb-2">
              {getStepTitle()}
            </h1>
            <p className="text-white/90 text-lg">
              {getStepDescription()}
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 pb-16">
        <div className="flex flex-col lg:flex-row gap-8">
          <div className="lg:w-1/3">
            <div className="bg-surface rounded-2xl shadow-lg border border-border p-6 sticky top-4">
              <h2 className="text-xl font-bold text-text-primary dark:text-info mb-4">
                {t("su_join")}
              </h2>

              <div className="space-y-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm ${currentStep >= 1
                    ? "bg-gradient-to-r from-primary to-primary-end text-white"
                    : "bg-gray-200 text-text-secondary"
                    }`}>
                    {currentStep > 1 ? "✓" : "1"}
                  </div>
                  <div>
                    <p className={`font-medium ${currentStep >= 1 ? "text-text-primary dark:text-info" : "text-text-secondary"}`}>
                      {t("su_s1_lbl")}
                    </p>
                    <p className="text-xs text-text-secondary">{t("su_s1_sub")}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm ${currentStep >= 2
                    ? "bg-gradient-to-r from-primary to-primary-end text-white"
                    : "bg-gray-200 text-text-secondary"
                    }`}>
                    {currentStep > 2 ? "✓" : "2"}
                  </div>
                  <div>
                    <p className={`font-medium ${currentStep >= 2 ? "text-text-primary dark:text-info" : "text-text-secondary"}`}>
                      {t("su_s2_lbl")}
                    </p>
                    <p className="text-xs text-text-secondary">{t("su_s2_sub")}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm ${currentStep >= 3
                    ? "bg-gradient-to-r from-primary to-primary-end text-white"
                    : "bg-gray-200 text-text-secondary"
                    }`}>
                    3
                  </div>
                  <div>
                    <p className={`font-medium ${currentStep >= 3 ? "text-text-primary dark:text-info" : "text-text-secondary"}`}>
                      {t("su_s3_lbl")}
                    </p>
                    <p className="text-xs text-text-secondary">{t("su_s3_sub")}</p>
                  </div>
                </div>
              </div>

              <div className="mt-4 p-4 bg-surface-hover rounded-xl border border-border">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-text-secondary">{t("su_step_of", { step: currentStep })}</span>
                  <span className="text-xs font-medium text-primary dark:text-info">
                    {currentStep === 1 && t("su_s1_tag")}
                    {currentStep === 2 && t("su_s2_tag")}
                    {currentStep === 3 && t("su_s3_tag")}
                  </span>
                </div>
                <div className="w-full bg-border rounded-full h-1.5">
                  <div
                    className="bg-primary h-1.5 rounded-full transition-all duration-300"
                    style={{ width: `${(currentStep / 3) * 100}%` }}
                  ></div>
                </div>
              </div>

              <div className="space-y-4 mt-4">
                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <FiPackage className="text-primary dark:text-info" size={20} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-primary dark:text-info">{t("su_b1_t")}</h3>
                    <p className="text-sm text-text-secondary">{t("su_b1_d")}</p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-success/10 flex items-center justify-center flex-shrink-0">
                    <FiTrendingUp className="text-success" size={20} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-primary dark:text-info">{t("su_b2_t")}</h3>
                    <p className="text-sm text-text-secondary">{t("su_b2_d")}</p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-warning/10 flex items-center justify-center flex-shrink-0">
                    <FiShield className="text-warning" size={20} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-primary dark:text-info">{t("su_b3_t")}</h3>
                    <p className="text-sm text-text-secondary">{t("su_b3_d")}</p>
                  </div>
                </div>
              </div>

              {/* <div className="mt-6 p-4 bg-primary/5 rounded-xl border border-primary/20">
                <p className="text-xs text-text-secondary">
                  Need help? Contact us at{""}
                  <a href="mailto:support@solarkits.in" className="text-primary dark:text-info hover:underline">
                    support@solarkits.in
                  </a>
                </p>
              </div> */}
            </div>
          </div>

          <div className="lg:w-2/3">
            <div className="bg-surface rounded-2xl shadow-lg border border-border">
              <div className="bg-gradient-bg-subtle px-6 py-4 border-b border-border flex items-center gap-3">
                <IconButton
                  type="button"
                  onClick={goBack}
                  variant="ghost"
                  size="sm"
                  className="hover:bg-surface-hover"
                >
                  <FiArrowLeft size={18} />
                </IconButton>
                <div>
                  <h2 className="text-xl font-bold text-text-primary dark:text-info">{getStepTitle()}</h2>
                  <p className="text-sm text-text-secondary">{getStepDescription()}</p>
                </div>
              </div>

              <form onSubmit={
                currentStep === 1 ? handleStep1Submit :
                  currentStep === 2 ? handleStep2Submit :
                    handleStep3Submit
              } className="p-6">
                {currentStep === 1 && (
                  <div className="space-y-4">
                    <div>
                      <DropdownWithSearchInput
                        label={t("su_state_lbl")}
                        name="stateId"
                        value={formData.stateId}
                        onChange={handleStateChange}
                        options={stateOptions}
                        placeholder={t("su_state_ph")}
                        searchPlaceholder={t("su_state_search")}
                        className={errors.stateId ? "border-danger" : ""}
                        disabled={loadingStates}
                      />
                      {loadingStates && (
                        <p className="text-xs text-text-secondary mt-1">{t("su_loading_states")}</p>
                      )}
                    </div>

                    {formData.stateId && (
                      <div>
                        <DropdownWithSearchInput
                          label={t("su_epc_lbl")}
                          name="epcName"
                          value={selectedEpcName}
                          onChange={handleEpcNameChange}
                          options={epcNameOptions}
                          placeholder={getEpcPlaceholder()}
                          searchPlaceholder={t("su_epc_search")}
                          className={errors.epcName ? "border-danger" : ""}
                          disabled={isCustomEpc || loadingEpcs || !formData.stateId}
                        />
                        {loadingEpcs && (
                          <p className="text-xs text-text-secondary mt-1">{t("su_epc_ph_load")}</p>
                        )}
                        {!loadingEpcs && epcLoadError && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                            <span>{epcLoadError}</span>
                            <button
                              type="button"
                              onClick={() => fetchEpcsByState(formData.stateId)}
                              className="shrink-0 font-bold text-primary hover:underline cursor-pointer"
                            >
                              Retry
                            </button>
                          </div>
                        )}

                        {showEmailDropdown && !isCustomEpc && (
                          <div className="mt-3">
                            <DropdownWithSearchInput
                              label={t("su_sel_email_lbl")}
                              name="epcEmail"
                              value={formData.epcEmail}
                              onChange={handleEmailChange}
                              options={emailOptions}
                              placeholder={t("su_sel_email_ph")}
                              searchPlaceholder={t("su_search_emails")}
                              className={errors.epcEmail ? "border-danger" : ""}
                            />
                          </div>
                        )}

                        {selectedEpcData && !isCustomEpc && (
                          <div className={`mt-2 mb-2 p-2.5 rounded-lg border text-xs flex items-center justify-between ${selectedEpcData.has_gstin ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}>
                            <span className="font-semibold">
                              {selectedEpcData.has_gstin
                                ? t("su_prever_gst", { gst: selectedEpcData.gst_number || t("su_on_file") })
                                : t("su_gst_req_note")}
                            </span>
                            <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-white/80 border">
                              {selectedEpcData.has_gstin ? t("su_verified_badge") : t("su_required_badge")}
                            </span>
                          </div>
                        )}

                        {(!selectedEpcName || isCustomEpc) && (
                          <div className="mt-3">
                            <CustomInput
                              name="customEpcToggle"
                              type="checkbox"
                              options={customEpcCheckboxOptions}
                              value={isCustomEpc ? "custom" : ""}
                              checked={isCustomEpc ? ["custom"] : []}
                              onChange={toggleCustomEpc}
                              customCheckbox={true}
                            />
                          </div>
                        )}

                        {isCustomEpc && (
                          <div className="mt-3 space-y-3">
                            {/* 1. Mandatory GSTIN Input FIRST for New EPC (auto-fills EPC Name & Registered Number) */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <label className="text-sm font-medium text-text-primary">
                                  {t("su_gstin_lbl")} <span className="text-danger">*</span>
                                </label>
                                {verifyingGst && (
                                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                    <span className="w-3 h-3 border-2 border-blue-500/30 border-t-blue-600 rounded-full animate-spin inline-block" />
                                    {t("su_verifying_ekyc")}
                                  </span>
                                )}
                                {!verifyingGst && gstVerifyStatus?.isNetworkError && formData.gstin?.trim()?.length === 15 && (
                                  <button
                                    type="button"
                                    onClick={() => handleVerifyGstin(formData.gstin, { force: true })}
                                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                  >
                                    {t("su_retry_check")}
                                  </button>
                                )}
                              </div>
                              <CustomInput
                                name="gstin"
                                placeholder={t("su_gstin_ph")}
                                value={formData.gstin}
                                onChange={handleInputChange}
                                type="text"
                                maxLength={15}
                                className={errors.gstin ? "border-danger" : gstVerifyStatus?.valid ? "border-emerald-500" : ""}
                              />
                              {errors.gstin && !gstVerifyStatus && (
                                <p className="text-xs text-danger mt-0.5">{errors.gstin}</p>
                              )}

                              {/* GSTIN Auto Verification Status Banner */}
                              {gstVerifyStatus && (
                                <div className={`p-2.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${gstVerifyStatus.valid
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
                                  }`}>
                                  <div className="space-y-0.5">
                                    <span className="font-bold block">
                                      {gstVerifyStatus.valid ? t("su_ekyc_verified_lbl") : t("su_ekyc_failed_lbl")}
                                    </span>
                                    <span className="text-[11px] leading-tight block">
                                      {gstVerifyStatus.valid && gstVerifyStatus.trade_name ? t("su_trade_prefix", { name: gstVerifyStatus.trade_name }) : gstVerifyStatus.message}
                                    </span>
                                    {gstVerifyStatus.valid && gstVerifyStatus.epc_experience_label && (
                                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${gstVerifyStatus.verified_epc_subtype === 'experienced'
                                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                            : gstVerifyStatus.verified_epc_subtype === 'new'
                                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                          }`}>
                                          {gstVerifyStatus.epc_experience_label}
                                        </span>
                                        {gstVerifyStatus.date_of_registration && (
                                          <span className="text-[10px] opacity-80">
                                            GST Reg: {new Date(`${gstVerifyStatus.date_of_registration}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <span className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded border shrink-0 ${gstVerifyStatus.valid ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-rose-100 text-rose-800 border-rose-300'
                                    }`}>
                                    {gstVerifyStatus.valid ? t("su_valid_badge") : t("su_invalid_badge")}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* 2. EPC Name (auto-filled from verified GST record) */}
                            <div>
                              <CustomInput
                                label={t("su_epc_lbl")}
                                name="customEpcName"
                                placeholder={t("su_custom_epc_ph")}
                                value={formData.customEpcName}
                                onChange={handleCustomEpcNameChange}
                                type="text"
                              />
                              {gstNameAutofilled && (
                                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                  <FiCheckCircle size={12} /> Auto-filled from verified GST record
                                </p>
                              )}
                            </div>

                            {/* 3. Registered Number (auto-filled from verified GST record) */}
                            <div>
                              <CustomInput
                                label={t("su_reg_num_lbl")}
                                name="registeredNumber"
                                placeholder={t("su_reg_num_ph")}
                                value={formData.registeredNumber}
                                onChange={handleInputChange}
                                type="tel"
                                maxLength={10}
                                className={errors.registeredNumber ? "border-danger" : ""}
                              />
                              {gstMobileAutofilled && (
                                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                  <FiCheckCircle size={12} /> Auto-filled from verified GST record
                                </p>
                              )}
                            </div>

                            <div className="mt-2">
                              <CustomInput
                                type="checkbox"
                                name="useSameWhatsapp"
                                options={sameWhatsappOptions}
                                value={useSameWhatsapp ? "same" : ""}
                                checked={useSameWhatsapp ? ["same"] : []}
                                onChange={handleSameWhatsappToggle}
                                customCheckbox={true}
                              />
                            </div>

                            {!useSameWhatsapp && (
                              <CustomInput
                                label={t("su_wa_lbl")}
                                name="whatsappNumber"
                                placeholder={t("su_wa_ph")}
                                value={formData.whatsappNumber}
                                onChange={handleInputChange}
                                type="tel"
                                maxLength={10}
                                className={errors.whatsappNumber ? "border-danger" : ""}
                              />
                            )}

                            {useSameWhatsapp && formData.registeredNumber && (
                              <div className="text-sm text-text-secondary mt-1">
                                <FiInfo className="inline mr-1" size={14} />
                                {t("su_otp_will_send", { num: formData.registeredNumber })}
                              </div>
                            )}

                            {/* 4. Email Address (entered manually; recommend GSTIN-registered email) */}
                            <div>
                              <p className="text-[11px] font-medium text-blue-700 dark:text-blue-400 mb-1 flex items-center gap-1">
                                <FiInfo size={12} /> Please enter the email address registered with your GSTIN.
                              </p>
                              <CustomInput
                                label={t("su_email_pm_lbl")}
                                name="epcEmail"
                                placeholder={t("su_email_pm_ph")}
                                value={formData.epcEmail}
                                onChange={handleInputChange}
                                type="email"
                                className={errors.epcEmail ? "border-danger" : ""}
                              />
                              {errors.epcEmail && (
                                <p className="text-xs text-danger mt-1">{errors.epcEmail}</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Predefined EPC: GSTIN -> Auto-filled Mobile -> Email */}
                    {!isCustomEpc && formData.stateId && userType === 'predefined' && (
                      <div className="space-y-3">
                        {selectedEpcData && !selectedEpcData.has_gstin && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-sm font-medium text-text-primary">
                                {t("su_gstin_lbl")} <span className="text-danger">*</span>
                              </label>
                              {verifyingGst && (
                                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                  <span className="w-3 h-3 border-2 border-blue-500/30 border-t-blue-600 rounded-full animate-spin inline-block" />
                                  {t("su_verifying_ekyc")}
                                </span>
                              )}
                              {!verifyingGst && gstVerifyStatus?.isNetworkError && formData.gstin?.trim()?.length === 15 && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyGstin(formData.gstin, { force: true })}
                                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {t("su_retry_check")}
                                </button>
                              )}
                            </div>
                            <CustomInput
                              name="gstin"
                              placeholder={t("su_gstin_ph")}
                              value={formData.gstin}
                              onChange={handleInputChange}
                              type="text"
                              maxLength={15}
                              className={errors.gstin ? "border-danger" : gstVerifyStatus?.valid ? "border-emerald-500" : ""}
                            />
                            {errors.gstin && !gstVerifyStatus && (
                              <p className="text-xs text-danger mt-0.5">{errors.gstin}</p>
                            )}
                            {gstVerifyStatus && (
                              <div className={`p-2.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${gstVerifyStatus.valid
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
                                }`}>
                                <div className="space-y-0.5">
                                  <span className="font-bold block">
                                    {gstVerifyStatus.valid ? t("su_ekyc_verified_lbl") : t("su_ekyc_failed_lbl")}
                                  </span>
                                  <span className="text-[11px] leading-tight block">
                                    {gstVerifyStatus.valid && gstVerifyStatus.trade_name ? t("su_trade_prefix", { name: gstVerifyStatus.trade_name }) : gstVerifyStatus.message}
                                  </span>
                                  {gstVerifyStatus.valid && gstVerifyStatus.epc_experience_label && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${gstVerifyStatus.verified_epc_subtype === 'experienced'
                                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                          : gstVerifyStatus.verified_epc_subtype === 'new'
                                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                        }`}>
                                        {gstVerifyStatus.epc_experience_label}
                                      </span>
                                      {gstVerifyStatus.date_of_registration && (
                                        <span className="text-[10px] opacity-80">
                                          GST Reg: {new Date(`${gstVerifyStatus.date_of_registration}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <span className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded border shrink-0 ${gstVerifyStatus.valid ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-rose-100 text-rose-800 border-rose-300'
                                  }`}>
                                  {gstVerifyStatus.valid ? t("su_valid_badge") : t("su_invalid_badge")}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                        <div>
                          <CustomInput
                            label={t("su_mob_sms_lbl")}
                            name="whatsappNumber"
                            placeholder={t("su_mob_sms_ph")}
                            value={formData.whatsappNumber}
                            onChange={handleInputChange}
                            type="tel"
                            maxLength={10}
                            className={errors.whatsappNumber ? "border-danger" : ""}
                          />
                          {gstMobileAutofilled && (
                            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1 flex items-center gap-1">
                              <FiCheckCircle size={12} /> Auto-filled from verified GST record
                            </p>
                          )}
                        </div>
                        {selectedEpcData && !showEmailDropdown && (
                          <div>
                            {!selectedEpcData.email && (
                              <p className="text-[11px] font-medium text-blue-700 dark:text-blue-400 mb-1 flex items-center gap-1">
                                <FiInfo size={12} /> Please enter the email address registered with your GSTIN.
                              </p>
                            )}
                            <CustomInput
                              label={selectedEpcData.email ? t("su_email_lbl") : t("su_email_pm_lbl")}
                              name="epcEmail"
                              placeholder={t("su_email_pm_ph")}
                              value={selectedEpcData.email || formData.epcEmail}
                              onChange={selectedEpcData.email ? undefined : handleInputChange}
                              disabled={Boolean(selectedEpcData.email)}
                              type="email"
                              className={errors.epcEmail ? "border-danger" : ""}
                            />
                            {errors.epcEmail && !selectedEpcData.email && (
                              <p className="text-xs text-danger mt-1">{errors.epcEmail}</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <DropdownWithSearchInput
                        label={t("su_dist_lbl")}
                        name="districtId"
                        value={formData.districtId}
                        onChange={handleDistrictChange}
                        options={districtOptions}
                        placeholder={
                          !formData.stateId
                            ? t("su_epc_ph_state")
                            : loadingDistricts
                              ? t("su_loading_dist")
                              : districts.length === 0
                                ? t("su_no_dist")
                                : t("su_sel_dist")
                        }
                        searchPlaceholder={t("su_search_dist")}
                        disabled={!formData.stateId || loadingDistricts}
                        className={errors.districtId ? "border-danger" : ""}
                      />
                      {loadingDistricts && (
                        <p className="text-xs text-text-secondary mt-1">{t("su_loading_dist")}</p>
                      )}
                    </div>

                    {/* Step 1 Marketing Communication Consent (Optional Unified Checkbox) */}
                    <div className="mt-4 p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/40 bg-blue-50/60 dark:bg-blue-950/20 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <FiMail className="text-blue-600 dark:text-blue-400" size={16} />
                        <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                          {t("su_mkt_pref_title")}
                        </h4>
                      </div>
                      <p className="text-[11px] text-text-secondary leading-relaxed">
                        {t("su_mkt_pref_sub")}
                      </p>

                      <div className="pt-1">
                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 hover:border-blue-400 dark:hover:border-blue-500 transition-colors cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(formData.emailMarketingConsent && formData.whatsappMarketingConsent)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setFormData((prev) => ({
                                ...prev,
                                emailMarketingConsent: checked,
                                whatsappMarketingConsent: checked
                              }));
                            }}
                            className="mt-0.5 w-4 h-4 rounded text-blue-600 border-gray-300 focus:ring-blue-500 cursor-pointer"
                          />
                          <span className="text-xs text-text-primary leading-tight">
                            {t("su_mkt_agree_pre")}<strong>{t("su_mkt_agree_bold")}</strong>{t("su_mkt_agree_post")}
                          </span>
                        </label>
                      </div>
                    </div>

                    {/* Step 1 User Policy & Terms Checkbox */}
                    <div className="mt-3">
                      <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700 hover:border-slate-300 transition-colors cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={formData.agreeToUserPolicy}
                          onChange={(e) => {
                            setFormData((prev) => ({ ...prev, agreeToUserPolicy: e.target.checked }));
                            if (errors.agreeToUserPolicy) setErrors((prev) => ({ ...prev, agreeToUserPolicy: "" }));
                          }}
                          className="mt-0.5 w-4 h-4 rounded text-blue-600 border-gray-300 focus:ring-blue-500 cursor-pointer"
                        />
                        <span className="text-xs text-text-primary leading-tight">
                          {t("su_policy_pre")}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setShowPolicyModal(true);
                            }}
                            className="text-blue-600 dark:text-blue-400 font-bold underline hover:text-blue-700 inline cursor-pointer"
                          >
                            {t("su_policy_link")}
                          </button>
                        </span>
                      </label>
                      {errors.agreeToUserPolicy && (
                        <p className="text-xs text-danger mt-1">{errors.agreeToUserPolicy}</p>
                      )}
                    </div>

                    <div className="mt-6">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        loading={loading.sendOtp || loadingStates || loadingEpcs}
                        fullWidth
                        rightIcon={<FiArrowRight size={18} />}
                        disabled={!formData.stateId || loading.sendOtp}
                      >
                        {t("su_send_codes_btn")}
                      </Button>
                    </div>
                  </div>
                )}

                {currentStep === 2 && (
                  <div className="space-y-6">
                    <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 flex items-start gap-3">
                      <FiInfo className="text-primary dark:text-info flex-shrink-0 mt-0.5" size={20} />
                      <div>
                        <p className="text-sm font-medium text-text-primary dark:text-info">{t("su_verify_both_title")}</p>
                        <p className="text-xs text-text-secondary mt-1">
                          {t("su_verify_both_desc", { email: formData.epcEmail, mobile: getWhatsAppDisplayNumber(), mins: otpExpiryMinutes })}
                        </p>
                      </div>
                    </div>

                    <div className={`p-4 rounded-xl border-2 transition-all ${isVerified
                      ? "border-success bg-success/5"
                      : verificationAttempted && !isVerified
                        ? "border-danger/30 bg-danger/5"
                        : "border-border"
                      }`}>
                      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <FiMail className="text-primary dark:text-info" size={18} />
                          <span className="font-medium text-text-primary dark:text-info">{t("su_email_ver")}</span>
                          {isVerified && (
                            <span className="text-success text-sm flex items-center gap-1">
                              <FiCheckCircle size={14} /> {t("su_verified_badge")}
                            </span>
                          )}
                        </div>
                        {otpSent && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-text-secondary">
                              {t("su_code_sent_to", { target: formData.epcEmail })}
                            </span>
                            {!isVerified && (
                              <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex items-center gap-1 ${
                                emailExpiryTimer > 0
                                  ? "bg-primary/10 text-primary dark:text-info"
                                  : "bg-danger/10 text-danger"
                              }`}>
                                <FiClock size={12} />
                                {emailExpiryTimer > 0 ? t("su_valid_cd", { cd: formatCountdown(emailExpiryTimer) }) : t("su_expired")}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <OTPInput
                        length={6}
                        value={formData.emailOTP}
                        onChange={handleEmailOTPChange}
                        disabled={loading.verifyOtp || isVerified}
                      />

                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-2 font-medium">
                        {t("su_spam_note")}
                      </p>

                      <div className="flex items-center justify-between mt-3">
                        <p className={`text-sm ${otpSent && emailExpiryTimer === 0 && !isVerified ? "text-danger font-medium" : "text-text-secondary"}`}>
                          {otpSent && emailExpiryTimer === 0 && !isVerified
                            ? t("su_email_otp_exp")
                            : t("su_didnt_recv")}
                        </p>
                        {emailTimer === 0 ? (
                          <Button
                            type="button"
                            onClick={handleResendEmailOTP}
                            variant="link"
                            size="sm"
                            className="text-primary dark:text-info font-medium"
                            disabled={loading.resendOtp || isVerified}
                          >
                            {loading.resendOtp ? t("su_resending") : t("su_resend_otp")}
                          </Button>
                        ) : (
                          <span className="text-sm text-text-secondary">
                            {t("su_resend_in", { sec: emailTimer })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className={`p-4 rounded-xl border-2 transition-all ${isVerified
                      ? "border-success bg-success/5"
                      : verificationAttempted && !isVerified
                        ? "border-danger/30 bg-danger/5"
                        : "border-border"
                      }`}>
                      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <FiSmartphone className="text-primary dark:text-info" size={18} />
                          <span className="font-medium text-text-primary dark:text-info">{t("su_sms_ver")}</span>
                          {isVerified && (
                            <span className="text-success text-sm flex items-center gap-1">
                              <FiCheckCircle size={14} /> {t("su_verified_badge")}
                            </span>
                          )}
                        </div>
                        {otpSent && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-text-secondary">
                              {t("su_sms_sent_to", { target: getWhatsAppDisplayNumber() })}
                            </span>
                            {!isVerified && (
                              <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex items-center gap-1 ${
                                whatsappExpiryTimer > 0
                                  ? "bg-primary/10 text-primary dark:text-info"
                                  : "bg-danger/10 text-danger"
                              }`}>
                                <FiClock size={12} />
                                {whatsappExpiryTimer > 0 ? t("su_valid_cd", { cd: formatCountdown(whatsappExpiryTimer) }) : t("su_expired")}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <OTPInput
                        length={6}
                        value={formData.whatsappOTP}
                        onChange={handleWhatsappOTPChange}
                        disabled={loading.verifyOtp || isVerified}
                      />

                      <div className="flex items-center justify-between mt-3">
                        <p className={`text-sm ${otpSent && whatsappExpiryTimer === 0 && !isVerified ? "text-danger font-medium" : "text-text-secondary"}`}>
                          {otpSent && whatsappExpiryTimer === 0 && !isVerified
                            ? t("su_sms_otp_exp")
                            : t("su_didnt_recv")}
                        </p>
                        {whatsappTimer === 0 ? (
                          <Button
                            type="button"
                            onClick={handleResendWhatsappOTP}
                            variant="link"
                            size="sm"
                            className="text-primary dark:text-info font-medium"
                            disabled={loading.resendOtp || isVerified}
                          >
                            {loading.resendOtp ? t("su_resending") : t("su_resend_otp")}
                          </Button>
                        ) : (
                          <span className="text-sm text-text-secondary">
                            {t("su_resend_in", { sec: whatsappTimer })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-6">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        loading={loading.verifyOtp}
                        fullWidth
                        rightIcon={<FiArrowRight size={18} />}
                        disabled={!bothOTPsEntered || loading.verifyOtp || isVerified}
                      >
                        {isVerified
                          ? t("su_verified_ok")
                          : bothOTPsEntered
                            ? t("su_verify_both_btn")
                            : t("su_enter_both_btn")}
                      </Button>
                    </div>
                  </div>
                )}

                {currentStep === 3 && (
                  <div className="space-y-4">
                    <div className="bg-success/10 border border-success/30 rounded-lg p-4 flex items-start gap-3">
                      <FiCheckCircle className="text-success flex-shrink-0 mt-0.5" size={20} />
                      <div>
                        <p className="text-sm font-medium text-text-primary dark:text-info">{t("su_ver_complete")}</p>
                        <p className="text-xs text-text-secondary">
                          {t("su_ver_comp_desc")}
                        </p>
                      </div>
                    </div>

                    {userType === 'manual' && (
                      <div className="bg-warning/10 border border-warning/30 rounded-lg p-3 flex items-start gap-2">
                        <FiInfo className="text-warning flex-shrink-0 mt-0.5" size={18} />
                        <div>
                          <p className="text-sm font-medium text-warning">{t("su_manual_req")}</p>
                          <p className="text-xs text-text-secondary">
                            {t("su_manual_desc", { email: formData.epcEmail, mobile: getWhatsAppDisplayNumber() })}
                          </p>
                        </div>
                      </div>
                    )}

                    {userType === 'predefined' && (
                      <div className="bg-success/10 border border-success/30 rounded-lg p-3 flex items-start gap-2">
                        <FiCheckCircle className="text-success flex-shrink-0 mt-0.5" size={18} />
                        <div>
                          <p className="text-sm font-medium text-success">{t("su_preapproved")}</p>
                          <p className="text-xs text-text-secondary">
                            {t("su_preapproved_desc")}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="relative">
                      <CustomInput
                        name="password"
                        label={t("su_set_pin_lbl")}
                        placeholder={t("su_set_pin_ph")}
                        value={formData.password}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                          handleInputChange({ target: { name: 'password', value: val } });
                        }}
                        type={showPassword ? "text" : "password"}
                        maxLength={4}
                        inputMode="numeric"
                        className={errors.password ? "border-danger" : ""}
                      />
                      <IconButton
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        variant="ghost"
                        size="sm"
                        className="absolute right-3 top-9"
                      >
                        {showPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                      </IconButton>
                    </div>

                    <div className="relative">
                      <CustomInput
                        name="confirmPassword"
                        label={t("su_conf_pin_lbl")}
                        placeholder={t("su_conf_pin_ph")}
                        value={formData.confirmPassword}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                          handleInputChange({ target: { name: 'confirmPassword', value: val } });
                        }}
                        type={showConfirmPassword ? "text" : "password"}
                        maxLength={4}
                        inputMode="numeric"
                        className={errors.confirmPassword ? "border-danger" : ""}
                      />
                      <IconButton
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        variant="ghost"
                        size="sm"
                        className="absolute right-3 top-9"
                      >
                        {showConfirmPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                      </IconButton>
                    </div>

                    <div className="bg-surface-hover p-3 rounded-lg border border-border">
                      <p className="text-xs text-text-secondary mb-2">{t("su_pin_rules")}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center gap-1">
                          <div className={`w-2 h-2 rounded-full ${/^\d{4}$/.test(formData.password) ? "bg-success" : "bg-gray-300"}`}></div>
                          <span className="text-xs text-text-secondary">{t("su_pin_r1")}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <div className={`w-2 h-2 rounded-full ${formData.password && formData.password === formData.confirmPassword ? "bg-success" : "bg-gray-300"}`}></div>
                          <span className="text-xs text-text-secondary">{t("su_pin_r2")}</span>
                        </div>
                      </div>
                    </div>

                    {/* Marketing Communication Preferences Module (Optional) */}
                    <div className="bg-blue-50/60 dark:bg-slate-800/60 border border-blue-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-blue-900 dark:text-blue-300">
                        <FiMail className="text-blue-600" />
                        <span>{t("su_mkt_pref_step3")}</span>
                      </div>
                      <p className="text-xs text-text-secondary leading-relaxed">
                        {t("su_mkt_pref_sub")}
                      </p>

                      <div className="space-y-2 pt-1">
                        <label className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer select-none border border-transparent hover:border-slate-200 dark:hover:border-slate-700">
                          <input
                            type="checkbox"
                            checked={formData.emailMarketingConsent}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, emailMarketingConsent: e.target.checked }))
                            }
                            className="mt-0.5 w-4 h-4 rounded text-blue-600 border-gray-300 focus:ring-blue-500 cursor-pointer"
                          />
                          <span className="text-xs text-text-primary leading-tight">
                            {t("su_mkt_email_pre")}<strong>{t("su_mkt_email_bold")}</strong>{t("su_mkt_email_post")}
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer select-none border border-transparent hover:border-slate-200 dark:hover:border-slate-700">
                          <input
                            type="checkbox"
                            checked={formData.whatsappMarketingConsent}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, whatsappMarketingConsent: e.target.checked }))
                            }
                            className="mt-0.5 w-4 h-4 rounded text-emerald-600 border-gray-300 focus:ring-emerald-500 cursor-pointer"
                          />
                          <span className="text-xs text-text-primary leading-tight">
                            {t("su_mkt_email_pre")}<strong>{t("su_mkt_wa_bold")}</strong>{t("su_mkt_email_post")}
                          </span>
                        </label>
                      </div>

                      <p className="text-[11px] text-text-secondary italic border-t border-blue-100 dark:border-slate-700 pt-2">
                        {t("su_mkt_consent_note")}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <CustomInput
                        name="agreeToTerms"
                        type="checkbox"
                        options={termsOptions}
                        value={formData.agreeToTerms[0]}
                        checked={formData.agreeToTerms}
                        onChange={handleInputChange}
                        className={errors.agreeToTerms ? "border-danger" : ""}
                        customCheckbox={true}
                      />
                    </div>

                    <div className="mt-6">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        loading={loading.createAccount}
                        fullWidth
                        rightIcon={<FiArrowRight size={18} />}
                        disabled={loading.createAccount}
                      >
                        {userType === 'predefined' ? t("su_create_btn") : t("su_submit_ver_btn")}
                      </Button>
                    </div>
                  </div>
                )}

                <p className="mt-6 text-center text-sm text-text-secondary">
                  {t("su_already_acct")}{" "}
                  <Link to="/auth/login" className="text-primary dark:text-info hover:underline font-medium">
                    {t("su_sign_in")}
                  </Link>
                </p>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* User Policy & Operating Terms Modal */}
      {showPolicyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-base text-text-primary">
                {dynamicTermsPolicy?.title || t("su_policy_modal_title")}
              </h3>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer text-lg p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs text-text-secondary leading-relaxed">
              <div className="p-3 rounded-lg bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 text-blue-950 dark:text-blue-200">
                {dynamicTermsPolicy?.notice_box || (
                  <span>
                    <strong>{t("su_policy_welcome_bold")}</strong>{t("su_policy_welcome_rest")}
                  </span>
                )}
              </div>

              {dynamicTermsPolicy?.sections && dynamicTermsPolicy.sections.length > 0 ? (
                dynamicTermsPolicy.sections.map((sec, idx) => (
                  <div key={sec.id || idx}>
                    <h4 className="font-bold text-text-primary text-sm mb-1">{sec.heading}</h4>
                    <p style={{ whiteSpace: "pre-line" }}>{sec.content}</p>
                  </div>
                ))
              ) : (
                <>
                  <div>
                    <h4 className="font-bold text-text-primary text-sm mb-1">{t("su_pol1_h")}</h4>
                    <p>{t("su_pol1_p")}</p>
                  </div>

                  <div>
                    <h4 className="font-bold text-text-primary text-sm mb-1">{t("su_pol2_h")}</h4>
                    <p>{t("su_pol2_p")}</p>
                  </div>

                  <div>
                    <h4 className="font-bold text-text-primary text-sm mb-1">{t("su_pol3_h")}</h4>
                    <p>{t("su_pol3_p")}</p>
                  </div>

                  <div>
                    <h4 className="font-bold text-text-primary text-sm mb-1">{t("su_pol4_h")}</h4>
                    <p>{t("su_pol4_p")}</p>
                  </div>
                </>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t("su_close")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormData(prev => ({ ...prev, agreeToUserPolicy: true }));
                  if (errors.agreeToUserPolicy) setErrors(prev => ({ ...prev, agreeToUserPolicy: "" }));
                  setShowPolicyModal(false);
                }}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs"
              >
                {t("su_accept_policy_btn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GSTIN Company Name Mismatch Warning Popup (Non-blocking — user may verify or continue) */}
      <Dialog
        isOpen={nameMismatchModal.open}
        onClose={() => setNameMismatchModal((prev) => ({ ...prev, open: false }))}
        title="Company Name Mismatch Check"
        size="md"
        footer={
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 w-full justify-end">
            <button
              type="button"
              onClick={() => {
                setNameMismatchModal((prev) => ({ ...prev, open: false }));
                setSelectedEpcName("");
                setSelectedEpcData(null);
                setFormData((prev) => ({ ...prev, epcName: "", epcId: "" }));
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-bold border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer"
            >
              Change Company Name
            </button>
            <button
              type="button"
              onClick={() => setNameMismatchModal((prev) => ({ ...prev, open: false }))}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-primary hover:opacity-90 text-white cursor-pointer"
            >
              Close &amp; Continue Anyway
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-text-secondary">
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
            <FiInfo className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
            <p className="text-xs leading-relaxed">
              The company name you selected from the list does not match the legal/trade name registered for this GSTIN. Please check if you accidentally selected another company. You can still close this popup and continue if it is intentional.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Selected From List</div>
              <div className="text-sm font-bold text-text-primary mt-0.5">{nameMismatchModal.selectedName}</div>
            </div>
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">GSTIN Legal Name (Verified)</div>
              <div className="text-sm font-bold text-emerald-900 dark:text-emerald-100 mt-0.5">{nameMismatchModal.legalName}</div>
              {nameMismatchModal.tradeName && (
                <div className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
                  Trade Name: <strong>{nameMismatchModal.tradeName}</strong>
                </div>
              )}
            </div>
          </div>
        </div>
      </Dialog>

      {/* GSTIN-Registered Mobile Number Mismatch Error Popup (Shows Last 3 Digits Only) */}
      <Dialog
        isOpen={mobileMismatchModal.open}
        onClose={() => setMobileMismatchModal((prev) => ({ ...prev, open: false }))}
        title="Mobile Number Not Registered With GSTIN"
        size="md"
        footer={
          <div className="flex justify-end w-full">
            <button
              type="button"
              onClick={() => {
                setMobileMismatchModal((prev) => ({ ...prev, open: false }));
                setCurrentStep(1);
              }}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
            >
              Update Mobile Number
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-text-secondary">
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs leading-relaxed">
            The mobile number you entered{mobileMismatchModal.enteredMobile ? ` (+91 ${mobileMismatchModal.enteredMobile})` : ''} is <strong>not registered</strong> with this GSTIN. Please enter the mobile number linked to your GSTIN to receive the OTP.
          </div>
          {mobileMismatchModal.last3 && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                GSTIN-Registered Mobile Number Ends With
              </div>
              <div className="text-2xl font-black tracking-[0.18em] text-text-primary mt-1 font-mono">
                XXXX XXX {mobileMismatchModal.last3}
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
