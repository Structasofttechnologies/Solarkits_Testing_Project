import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import logoImg from "./assets/logo.png";
import {
  ShieldCheck,
  Warehouse,
  IndianRupee,
  Package,
  CreditCard,
  LogOut,
  RefreshCw,
  Lock,
  Plus,
  Mail,
  Phone,
  Building2,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  UserPlus,
  LogIn,
  Bell,
  Users,
  Trash2,
  CheckCheck
} from "lucide-react";

const BASE_API = (import.meta.env.VITE_SUPPLIER_API_URL || "http://localhost:5000/supplier-api").replace(/\/+$/, "");
const AUTH_API = `${BASE_API}/auth`;
const PORTAL_API = `${BASE_API}/supplier/portal`;
const TOKEN_KEY = "solarkits_supplier_token";

const fmtINR = (val) =>
  val === null || val === undefined
    ? "—"
    : `₹${Number(val).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const partnerLabel = (pt) => {
  if (pt === "oem_partner") return "OEM Partner (SOLARKITS Brand)";
  if (pt === "both") return "OEM + Regular Supplier";
  return "Regular Supplier (Own Brand)";
};

const TABS = [
  { id: "warehouses", label: "Assigned Warehouses & Kits", icon: Warehouse },
  { id: "rates", label: "My Product Rates", icon: IndianRupee },
  { id: "orders", label: "Supply Orders", icon: Package },
  { id: "payments", label: "Payment Terms", icon: CreditCard },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "profile", label: "Profile & Staff", icon: Users }
];

const EMPTY_REG = {
  company_name: "",
  brand_name: "",
  email: "",
  phone: "",
  gst_number: "",
  pan_number: "",
  passcode: "",
  email_otp: "",
  phone_otp: "",
  email_otp_sent: false,
  phone_otp_sent: false,
  email_otp_token: "",
  phone_otp_token: "",
  email_verification_token: "",
  phone_verification_token: ""
};

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [authMode, setAuthMode] = useState("login"); // 'login' | 'apply'
  const [loginForm, setLoginForm] = useState({ identifier: "", passcode: "" });
  const [showPin, setShowPin] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  // Admin-controlled dynamic auth & OTP toggles (Email ON / Phone OFF by default)
  const [authCfg, setAuthCfg] = useState({
    apply_email_otp_enabled: true,
    apply_phone_otp_enabled: false,
    login_email_enabled: true,
    login_phone_enabled: false
  });

  // Partner registration / apply state (real OTP flow against existing backend)
  const [reg, setReg] = useState(EMPTY_REG);

  const [activeTab, setActiveTab] = useState("warehouses");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const [dashboard, setDashboard] = useState({ supplier: null, kpis: {}, warehouses: [], regional_kit_products: [] });
  const [orders, setOrders] = useState([]);
  const [rates, setRates] = useState([]);
  const [paymentTerms, setPaymentTerms] = useState(null);
  const [staff, setStaff] = useState([]);
  const [staffForm, setStaffForm] = useState({ name: "", phone: "", email: "", role: "dispatch_manager", warehouse_id: "" });
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [catalog, setCatalog] = useState({
    templates: [], subtypes: [], products: [], skus: [],
    industry_types: [], project_categories: [], subcategories: [], system_types: [], capacity_ranges: []
  });

  const [rateForm, setRateForm] = useState({
    warehouse_id: "",
    industry_type_id: "",
    category_id: "",
    subcategory_id: "",
    system_type_id: "",
    template_id: "",
    subtype_id: "",
    product_id: "",
    sku_id: "",
    project_type: "",
    product_type: "",
    capacity_kw: "",
    product_name: "",
    asking_rate: "",
    gst_percent: "",
    freight_charge: 0,
    rate_mode: "fixed"
  });

  const notify = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const authHeaders = useCallback(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken("");
    setDashboard({ supplier: null, kpis: {}, warehouses: [], regional_kit_products: [] });
    setOrders([]);
    setRates([]);
    setPaymentTerms(null);
  }, []);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    try {
      const headers = authHeaders();
      const [dRes, oRes, rRes, pRes, sRes, nRes, cRes] = await Promise.all([
        axios.get(`${PORTAL_API}/dashboard`, { headers }),
        axios.get(`${PORTAL_API}/orders`, { headers }),
        axios.get(`${PORTAL_API}/rates`, { headers }),
        axios.get(`${PORTAL_API}/payment-terms`, { headers }),
        axios.get(`${PORTAL_API}/staff`, { headers }),
        axios.get(`${PORTAL_API}/notifications`, { headers }),
        axios.get(`${PORTAL_API}/product-catalog`, { headers })
      ]);
      setDashboard(dRes.data?.data || { supplier: null, kpis: {}, warehouses: [], regional_kit_products: [] });
      setOrders(oRes.data?.data || []);
      setRates(rRes.data?.data || []);
      setPaymentTerms(pRes.data?.data || null);
      setStaff(sRes.data?.data || []);
      setNotifications(nRes.data?.data || []);
      setUnreadCount(nRes.data?.unread || 0);
      if (cRes.data?.data) setCatalog(cRes.data.data);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
      } else {
        notify(err?.response?.data?.message || "Failed to load portal data", "error");
      }
    } finally {
      setBusy(false);
    }
  }, [token, authHeaders, handleLogout]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadAuthSettings = useCallback(async () => {
    try {
      const res = await axios.get(`${AUTH_API}/settings`);
      if (res.data?.data) setAuthCfg(res.data.data);
    } catch {
      // keep safe defaults (Email ON, Phone OFF)
    }
  }, []);

  useEffect(() => {
    loadAuthSettings();
  }, [loadAuthSettings]);

  // Real-time SSE auto-refresh (updates BOTH login settings AND logged-in dashboard!)
  useEffect(() => {
    const syncRoot = BASE_API.replace(/\/supplier-api\/?$/, "");
    let es;
    try {
      es = new EventSource(`${syncRoot}/api/india/v1/sync-stream`);
      es.addEventListener("sync", (e) => {
        try {
          const parsed = JSON.parse(e.data || "{}");
          const scopes = Array.isArray(parsed.scopes) ? parsed.scopes : [];
          if (scopes.some((s) => ["suppliers", "orders", "warehouses", "feature_flags"].includes(s))) {
            loadAuthSettings();
            if (token) loadAll();
          }
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
    return () => {
      if (es) es.close();
    };
  }, [token, loadAll, loadAuthSettings]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthSuccess("");

    const cleanPin = loginForm.passcode.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setAuthError("Please enter a valid 4-digit numeric PIN.");
      return;
    }

    setAuthBusy(true);
    try {
      const identifier = loginForm.identifier.trim();
      const payload = identifier.includes("@")
        ? { email: identifier, passcode: cleanPin }
        : { phone: identifier, passcode: cleanPin };

      const res = await axios.post(`${AUTH_API}/login`, payload);
      const accessToken =
        res.data?.access_token ||
        res.data?.token ||
        res.data?.data?.access_token ||
        res.data?.data?.token;

      if (!accessToken) {
        setAuthError(res.data?.message || "Account pending approval or no token returned.");
        return;
      }
      localStorage.setItem(TOKEN_KEY, accessToken);
      setToken(accessToken);
      setLoginForm({ identifier: "", passcode: "" });
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Login failed. Check credentials or Admin approval status.");
    } finally {
      setAuthBusy(false);
    }
  };

  const sendEmailOtp = async () => {
    setAuthError(""); setAuthSuccess("");
    if (!reg.email.trim()) return setAuthError("Enter your business email first.");
    try {
      const res = await axios.post(`${AUTH_API}/send-register-email-otp`, { email: reg.email.trim() });
      const otpToken = res.data?.token || "";
      setReg((p) => ({ ...p, email_otp_sent: true, email_otp_token: otpToken }));
      setAuthSuccess(res.data?.message || "Email OTP sent. Check your inbox (or backend console in mock mode).");
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Failed to send email OTP.");
    }
  };

  const verifyEmailOtp = async () => {
    setAuthError(""); setAuthSuccess("");
    try {
      const res = await axios.post(`${AUTH_API}/verify-register-email-otp`, {
        email: reg.email.trim(),
        otp: reg.email_otp.trim(),
        token: reg.email_otp_token
      });
      const tok = res.data?.verify_token || res.data?.email_verification_token || res.data?.token;
      if (!tok) return setAuthError(res.data?.message || "OTP verification failed.");
      setReg((p) => ({ ...p, email_verification_token: tok }));
      setAuthSuccess("Email verified successfully.");
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Invalid email OTP.");
    }
  };

  const sendPhoneOtp = async () => {
    setAuthError(""); setAuthSuccess("");
    if (!reg.phone.trim()) return setAuthError("Enter your mobile number first.");
    try {
      const res = await axios.post(`${AUTH_API}/send-register-phone-otp`, { phone: reg.phone.trim(), phone_code: "+91" });
      const otpToken = res.data?.token || "";
      setReg((p) => ({ ...p, phone_otp_sent: true, phone_otp_token: otpToken }));
      setAuthSuccess(res.data?.message || "Phone OTP sent (or check backend console in mock mode).");
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Failed to send phone OTP.");
    }
  };

  const verifyPhoneOtp = async () => {
    setAuthError(""); setAuthSuccess("");
    try {
      const res = await axios.post(`${AUTH_API}/verify-register-phone-otp`, {
        phone: reg.phone.trim(),
        phone_code: "+91",
        otp: reg.phone_otp.trim(),
        token: reg.phone_otp_token
      });
      const tok = res.data?.verify_token || res.data?.phone_verification_token || res.data?.token;
      if (!tok) return setAuthError(res.data?.message || "Phone OTP verification failed.");
      setReg((p) => ({ ...p, phone_verification_token: tok }));
      setAuthSuccess("Phone verified successfully.");
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Invalid phone OTP.");
    }
  };

  const handleApply = async (e) => {
    e.preventDefault();
    setAuthError(""); setAuthSuccess("");
    if (authCfg.apply_email_otp_enabled && !reg.email_verification_token) {
      return setAuthError("Please verify your business Email OTP before submitting.");
    }
    if (authCfg.apply_phone_otp_enabled && !reg.phone_verification_token) {
      return setAuthError("Please verify your Mobile OTP before submitting.");
    }
    setAuthBusy(true);
    try {
      await axios.post(`${AUTH_API}/register`, {
        company_name: reg.company_name.trim(),
        brand_name: reg.brand_name.trim(),
        email: reg.email.trim(),
        phone: reg.phone.trim(),
        phone_code: "+91",
        gst_number: reg.gst_number.trim() || undefined,
        pan_number: reg.pan_number.trim() || undefined,
        passcode: reg.passcode.trim() || undefined,
        email_verification_token: reg.email_verification_token || undefined,
        phone_verification_token: reg.phone_verification_token || undefined
      });
      setReg(EMPTY_REG);
      setAuthSuccess("Supplier application submitted! Once SOLARKITS Admin approves your account, you can sign in here.");
      setAuthMode("login");
    } catch (err) {
      setAuthError(err?.response?.data?.message || "Registration failed. Please check all fields.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitRate = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${PORTAL_API}/rates`, rateForm, { headers: authHeaders() });
      notify("Rate submitted for SOLARKITS Admin approval");
      setRateForm((p) => ({ ...p, product_name: "", capacity_kw: "", asking_rate: "", gst_percent: "", freight_charge: 0 }));
      await loadAll();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to submit rate", "error");
    }
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${PORTAL_API}/staff`, staffForm, { headers: authHeaders() });
      notify("Staff member added (SOLARKITS Admin notified)");
      setStaffForm({ name: "", phone: "", email: "", role: "dispatch_manager", warehouse_id: "" });
      await loadAll();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to add staff member", "error");
    }
  };

  const handleDeleteStaff = async (id) => {
    try {
      await axios.delete(`${PORTAL_API}/staff/${id}`, { headers: authHeaders() });
      notify("Staff member removed");
      await loadAll();
    } catch {
      notify("Failed to remove staff member", "error");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await axios.post(`${PORTAL_API}/notifications/mark-read`, {}, { headers: authHeaders() });
      await loadAll();
    } catch {
      notify("Failed to update notifications", "error");
    }
  };

  // ── BDE-MATCHED CLEAN LIGHT LOGIN / APPLY SCREEN ──────────────────────────
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-slate-100 flex flex-col justify-center items-center p-4 relative overflow-hidden text-slate-900 font-sans">
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-blue-400/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-7 sm:p-8 shadow-xl space-y-5 relative z-10">
          {/* Brand Header with REAL SolarKits Logo */}
          <div className="text-center space-y-3">
            <div className="flex justify-center">
              <img src={logoImg} alt="SolarKits" className="h-12 w-auto object-contain" />
            </div>
            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-amber-50 text-amber-800 text-[10px] font-black tracking-widest uppercase border border-amber-200 shadow-xs">
                Supplier &amp; OEM Portal
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {authMode === "login"
                ? "Sign in with your registered Email or Mobile number"
                : "Verify your business email — login activates after SOLARKITS Admin approval"}
            </p>
          </div>

          {/* Mode Toggle: Login vs Apply / Register */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl text-xs font-bold">
            <button
              type="button"
              onClick={() => { setAuthMode("login"); setAuthError(""); setAuthSuccess(""); }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition cursor-pointer ${
                authMode === "login" ? "bg-white text-[#0575B8] shadow-xs" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <LogIn className="w-3.5 h-3.5" /> Supplier Login
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode("apply"); setAuthError(""); setAuthSuccess(""); }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition cursor-pointer ${
                authMode === "apply" ? "bg-white text-[#0575B8] shadow-xs" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Apply as Supplier
            </button>
          </div>

          {authError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-semibold">{authError}</span>
            </div>
          )}
          {authSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span className="font-semibold">{authSuccess}</span>
            </div>
          )}

          {authMode === "login" ? (
            <form onSubmit={handleLogin} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 uppercase tracking-wider block text-[11px]">
                  {authCfg.login_email_enabled && authCfg.login_phone_enabled
                    ? "Registered Email / Mobile *"
                    : authCfg.login_phone_enabled
                    ? "Registered Mobile Number *"
                    : "Registered Email *"}
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                  <input
                    type={authCfg.login_email_enabled && !authCfg.login_phone_enabled ? "email" : "text"}
                    required
                    value={loginForm.identifier}
                    onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })}
                    placeholder={
                      authCfg.login_email_enabled && authCfg.login_phone_enabled
                        ? "e.g. supplier@company.com or 9876543210"
                        : authCfg.login_phone_enabled
                        ? "e.g. 9876543210"
                        : "e.g. supplier@company.com"
                    }
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-xs font-semibold placeholder-slate-400 focus:outline-none focus:border-[#0575B8] focus:bg-white transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 uppercase tracking-wider block text-[11px]">
                    4-Digit Security PIN *
                  </label>
                  <span className="text-[10px] font-semibold text-slate-400">4 numbers (0-9)</span>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                  <input
                    type={showPin ? "text" : "password"}
                    required
                    value={loginForm.passcode}
                    onChange={(e) => setLoginForm({ ...loginForm, passcode: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                    placeholder="••••"
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-xs font-semibold tracking-widest placeholder-slate-400 focus:outline-none focus:border-[#0575B8] focus:bg-white transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-[#0575B8] hover:bg-[#046099] text-white text-xs font-black uppercase tracking-wider shadow-md transition disabled:opacity-60 cursor-pointer"
              >
                {authBusy ? "Signing in..." : "Sign In to Supplier Portal"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleApply} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="relative">
                  <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
                  <input required placeholder="Company Name *" className="w-full pl-8 pr-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-[#0575B8]" value={reg.company_name} onChange={(e) => setReg({ ...reg, company_name: e.target.value })} />
                </div>
                <input required placeholder="Brand Name *" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-[#0575B8]" value={reg.brand_name} onChange={(e) => setReg({ ...reg, brand_name: e.target.value })} />
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
                  <input required type="email" placeholder="Business Email *" className="w-full pl-8 pr-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-[#0575B8]" value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} />
                </div>
                <button type="button" onClick={sendEmailOtp} className={`px-3 py-2 rounded-xl font-bold whitespace-nowrap cursor-pointer ${reg.email_verification_token ? "bg-emerald-600 text-white" : "bg-slate-900 text-white"}`}>
                  {reg.email_verification_token ? "Verified" : "Send OTP"}
                </button>
              </div>
              {reg.email_otp_sent && !reg.email_verification_token && (
                <div className="flex gap-2">
                  <input placeholder="Enter Email OTP" className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold" value={reg.email_otp} onChange={(e) => setReg({ ...reg, email_otp: e.target.value })} />
                  <button type="button" onClick={verifyEmailOtp} className="px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">Verify</button>
                </div>
              )}

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
                  <input required placeholder="Contact Mobile Number * (WhatsApp / Sub-user)" className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-[#0575B8]" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} />
                </div>
                {authCfg.apply_phone_otp_enabled && (
                  <button type="button" onClick={sendPhoneOtp} className={`px-3 py-2 rounded-xl font-bold whitespace-nowrap cursor-pointer ${reg.phone_verification_token ? "bg-emerald-600 text-white" : "bg-slate-900 text-white"}`}>
                    {reg.phone_verification_token ? "Verified" : "Send OTP"}
                  </button>
                )}
              </div>
              {authCfg.apply_phone_otp_enabled && reg.phone_otp_sent && !reg.phone_verification_token && (
                <div className="flex gap-2">
                  <input placeholder="Enter Phone OTP" className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold" value={reg.phone_otp} onChange={(e) => setReg({ ...reg, phone_otp: e.target.value })} />
                  <button type="button" onClick={verifyPhoneOtp} className="px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">Verify</button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <input placeholder="GSTIN (Optional)" className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold uppercase" value={reg.gst_number} onChange={(e) => setReg({ ...reg, gst_number: e.target.value })} />
                <input placeholder="PAN (Optional)" className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold uppercase" value={reg.pan_number} onChange={(e) => setReg({ ...reg, pan_number: e.target.value })} />
              </div>

              <input placeholder="Set 4-Digit Login PIN *" maxLength={4} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold tracking-widest" value={reg.passcode} onChange={(e) => setReg({ ...reg, passcode: e.target.value.replace(/\D/g, "").slice(0, 4) })} />

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-[#0575B8] hover:bg-[#046099] text-white text-xs font-black uppercase tracking-wider shadow-md transition disabled:opacity-60 cursor-pointer"
              >
                {authBusy ? "Submitting..." : "Submit Supplier Application"}
              </button>
            </form>
          )}

          <p className="text-[11px] text-center text-slate-400 pt-1 border-t border-slate-100">
            Supplier type (OEM / Supplier) &amp; assigned warehouses are controlled exclusively by <strong className="text-slate-600">SOLARKITS Admin</strong>.
          </p>
        </div>
      </div>
    );
  }

  // ── AUTHENTICATED SUPPLIER DASHBOARD (SOLARKITS PLATFORM SIDEBAR LAYOUT) ──
  const sup = dashboard.supplier || {};
  const kpis = dashboard.kpis || {};
  const tabCounts = {
    warehouses: dashboard.warehouses.length,
    rates: rates.length,
    orders: orders.length,
    payments: paymentTerms ? 1 : 0,
    notifications: unreadCount,
    profile: staff.length
  };
  const activeTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Left Sidebar — Matching SolarKits Admin / BDE Platform Style */}
      <aside className="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col sticky top-0 h-screen">
        {/* Brand Header */}
        <div className="px-5 py-4 border-b border-slate-100 space-y-2">
          <img src={logoImg} alt="SolarKits" className="h-9 w-auto object-contain" />
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-black tracking-wider uppercase border border-amber-200">
            Supplier &amp; OEM Portal
          </span>
        </div>

        {/* Navigation Links with Live Count Badges */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">
            Workspace
          </p>
          {TABS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            const count = tabCounts[id] ?? 0;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  isActive
                    ? "bg-[#263880] text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                    isActive
                      ? "bg-white/20 text-white"
                      : count > 0
                      ? "bg-[#F49222]/15 text-[#b45309]"
                      : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Supplier Profile + Logout */}
        <div className="p-3 border-t border-slate-100 space-y-2.5">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-xs font-bold text-slate-900 truncate">{sup.company_name || "Supplier"}</p>
            <p className="text-[11px] text-slate-500 truncate">{sup.brand_name || "—"}</p>
            <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
              <Lock className="w-2.5 h-2.5" /> {partnerLabel(sup.partner_type)}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
          <div>
            <h1 className="text-base font-black text-slate-900">{activeTabMeta.label}</h1>
            <p className="text-[11px] text-slate-500">
              {sup.company_name || "Supplier Portal"} · Real-time synced with SOLARKITS Admin
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Live Auto-Refresh
            </span>
            <button
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </header>

        <main className="p-5 md:p-6 space-y-5 flex-1">
          {toast && (
            <div className={`px-4 py-2.5 rounded-xl text-sm font-semibold border ${toast.type === "error" ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-emerald-50 text-emerald-800 border-emerald-200"}`}>
              {toast.msg}
            </div>
          )}

          {/* KPI Strip — Neutral grey when 0, highlighted when > 0 */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {[
              { label: "Total POs", val: kpis.total_orders ?? 0 },
              { label: "Pending Accept", val: kpis.pending_acceptance ?? 0, alert: true },
              { label: "In Progress", val: kpis.in_progress ?? 0 },
              { label: "Delivered", val: kpis.delivered_orders ?? 0 },
              { label: "TAT Overdue", val: kpis.tat_overdue ?? 0, alert: true },
              { label: "Assigned WH", val: kpis.assigned_warehouses ?? 0 }
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs">
                <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{k.label}</p>
                <p className={`text-2xl font-black mt-1 ${k.val === 0 ? "text-slate-400" : k.alert ? "text-[#F49222]" : "text-[#263880]"}`}>
                  {k.val}
                </p>
              </div>
            ))}
          </div>

        {activeTab === "warehouses" && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
              <h2 className="text-sm font-bold text-slate-800 mb-3">Assigned Warehouses (Admin-Managed)</h2>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase">
                    <th className="p-2.5">Warehouse</th>
                    <th className="p-2.5">State</th>
                    <th className="p-2.5">Role (Read-Only)</th>
                    <th className="p-2.5">Priority</th>
                    <th className="p-2.5">Capacity</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.warehouses.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-400">No warehouses assigned by SOLARKITS Admin yet.</td></tr>
                  ) : dashboard.warehouses.map((w) => (
                    <tr key={w._id} className="border-t border-slate-100">
                      <td className="p-2.5 font-medium">{w.warehouse?.name || w.warehouse_id}</td>
                      <td className="p-2.5">{w.warehouse?.state_name || "—"}</td>
                      <td className="p-2.5 uppercase font-semibold">{w.role_in_warehouse}</td>
                      <td className="p-2.5 uppercase">{w.priority}</td>
                      <td className="p-2.5">{w.supply_capacity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
              <h2 className="text-sm font-bold text-slate-800 mb-3">Regional Kit Products in Assigned Warehouses</h2>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase">
                    <th className="p-2.5">Warehouse</th>
                    <th className="p-2.5">Component Type</th>
                    <th className="p-2.5">Product</th>
                    <th className="p-2.5">Brand</th>
                    <th className="p-2.5">Qty / Kit</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.regional_kit_products.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-400">No regional kit products found for your assigned warehouses.</td></tr>
                  ) : dashboard.regional_kit_products.map((p, i) => (
                    <tr key={`${p.warehouse_id}-${p.component_key}-${i}`} className="border-t border-slate-100">
                      <td className="p-2.5">{p.warehouse_name || p.warehouse_id}</td>
                      <td className="p-2.5 uppercase">{p.component_type}</td>
                      <td className="p-2.5 font-medium">{p.product_name}</td>
                      <td className="p-2.5">{p.brand_name || "—"}</td>
                      <td className="p-2.5">{p.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "rates" && (
          <div className="space-y-4">
            <form onSubmit={handleSubmitRate} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-800">Submit Rate Proposal (Active Industries &amp; Product Configurations)</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.industry_type_id}
                  onChange={(e) => {
                    const ind = (catalog.industry_types || []).find((x) => String(x._id) === e.target.value);
                    setRateForm({ ...rateForm, industry_type_id: e.target.value, category_id: "", subcategory_id: "", project_type: ind?.name || rateForm.project_type });
                  }}
                >
                  <option value="">Active Industry Type</option>
                  {(catalog.industry_types || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.category_id}
                  onChange={(e) => {
                    const cat = (catalog.project_categories || []).find((x) => String(x._id) === e.target.value);
                    setRateForm({ ...rateForm, category_id: e.target.value, subcategory_id: "", project_type: cat?.name || rateForm.project_type });
                  }}
                >
                  <option value="">Active Project Category</option>
                  {(catalog.project_categories || [])
                    .filter((x) => !rateForm.industry_type_id || !x.industry_type_id || String(x.industry_type_id) === String(rateForm.industry_type_id))
                    .map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.subcategory_id}
                  onChange={(e) => setRateForm({ ...rateForm, subcategory_id: e.target.value })}
                >
                  <option value="">Active Sub-Category</option>
                  {(catalog.subcategories || [])
                    .filter((x) => !rateForm.category_id || String(x.category) === String(rateForm.category_id))
                    .map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.system_type_id}
                  onChange={(e) => setRateForm({ ...rateForm, system_type_id: e.target.value })}
                >
                  <option value="">Active System Type</option>
                  {(catalog.system_types || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <select required className="px-2.5 py-1.5 border rounded-lg text-xs" value={rateForm.warehouse_id} onChange={(e) => setRateForm({ ...rateForm, warehouse_id: e.target.value })}>
                  <option value="">Assigned Warehouse</option>
                  {dashboard.warehouses.map((w) => <option key={w._id} value={w.warehouse_id}>{w.warehouse?.name || w.warehouse_id}</option>)}
                </select>
                <select
                  required
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.template_id}
                  onChange={(e) => {
                    const tpl = catalog.templates.find((t) => t._id === e.target.value);
                    setRateForm({ ...rateForm, template_id: e.target.value, project_type: tpl?.name || "", subtype_id: "", product_type: "", product_id: "", sku_id: "", product_name: "" });
                  }}
                >
                  <option value="">Select Product Template</option>
                  {catalog.templates.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
                <select
                  required
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.subtype_id}
                  onChange={(e) => {
                    const st = catalog.subtypes.find((x) => x._id === e.target.value);
                    setRateForm({ ...rateForm, subtype_id: e.target.value, product_type: st?.name || "", product_id: "", sku_id: "", product_name: "" });
                  }}
                >
                  <option value="">Select Product Type</option>
                  {catalog.subtypes.filter((x) => !rateForm.template_id || x.template_id === rateForm.template_id).map((x) => (
                    <option key={x._id} value={x._id}>{x.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.product_id}
                  onChange={(e) => {
                    const pr = catalog.products.find((x) => x._id === e.target.value);
                    setRateForm({ ...rateForm, product_id: e.target.value, product_name: pr?.name || "", sku_id: "" });
                  }}
                >
                  <option value="">Select Product (Optional)</option>
                  {catalog.products.filter((x) => (!rateForm.template_id || x.template_id === rateForm.template_id) && (!rateForm.subtype_id || x.subtype_id === rateForm.subtype_id)).map((x) => (
                    <option key={x._id} value={x._id}>{x.name}</option>
                  ))}
                </select>
                <select
                  className="px-2.5 py-1.5 border rounded-lg text-xs"
                  value={rateForm.sku_id}
                  onChange={(e) => setRateForm({ ...rateForm, sku_id: e.target.value })}
                >
                  <option value="">Select SKU (Optional)</option>
                  {catalog.skus.filter((x) => !rateForm.product_id || x.product_id === rateForm.product_id).map((x) => (
                    <option key={x._id} value={x._id}>{x.sku_code}</option>
                  ))}
                </select>
                <input required type="number" step="0.01" className="px-2.5 py-1.5 border rounded-lg text-xs" placeholder="Rate per Unit (₹)" value={rateForm.asking_rate} onChange={(e) => setRateForm({ ...rateForm, asking_rate: e.target.value })} />
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#263880] text-white hover:bg-[#1e2d66] cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Submit Rate
                </button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase">
                    <th className="p-2.5">Warehouse</th>
                    <th className="p-2.5">Project / Product</th>
                    <th className="p-2.5">Product Name</th>
                    <th className="p-2.5 text-right">Submitted Rate</th>
                    <th className="p-2.5 text-right">Agreed Rate</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rates.length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400">No rates submitted yet.</td></tr>
                  ) : rates.map((r) => (
                    <tr key={r._id} className="border-t border-slate-100">
                      <td className="p-2.5">{r.warehouse_name || r.warehouse_id}</td>
                      <td className="p-2.5">{r.project_type} / {r.product_type}</td>
                      <td className="p-2.5">{r.product_name || "—"}</td>
                      <td className="p-2.5 text-right">{fmtINR(r.asking_rate)}</td>
                      <td className="p-2.5 text-right">{fmtINR(r.agreed_rate)}</td>
                      <td className="p-2.5 uppercase font-semibold">{r.approval_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "orders" && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <h2 className="text-sm font-bold text-slate-800 mb-3">My Supply Orders</h2>
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-600 uppercase">
                  <th className="p-2.5">PO Number</th>
                  <th className="p-2.5">Order Type</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">TAT Status</th>
                  <th className="p-2.5">Items</th>
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 ? (
                  <tr><td colSpan={5} className="p-6 text-center text-slate-400">No supply orders assigned yet.</td></tr>
                ) : orders.map((o) => (
                  <tr key={o._id} className="border-t border-slate-100">
                    <td className="p-2.5 font-medium">{o.po_number}</td>
                    <td className="p-2.5 uppercase">{o.order_type || "regular"}</td>
                    <td className="p-2.5 uppercase font-semibold">{o.status}</td>
                    <td className="p-2.5 uppercase">{o.tat_status || "on_track"}</td>
                    <td className="p-2.5">{(o.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0)} units</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "payments" && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-800">Effective Payment Terms</h2>
            {!paymentTerms ? (
              <p className="text-xs text-slate-400">No payment terms configured yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border">
                  <p className="text-slate-500 uppercase font-semibold">Source</p>
                  <p className="text-sm font-bold mt-1 uppercase">{paymentTerms.source === "supplier_override" ? "Custom Terms" : "Standard Terms"}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border">
                  <p className="text-slate-500 uppercase font-semibold">Credit Period</p>
                  <p className="text-sm font-bold mt-1">{paymentTerms.credit_period_days} days</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border">
                  <p className="text-slate-500 uppercase font-semibold">Advance %</p>
                  <p className="text-sm font-bold mt-1">{paymentTerms.advance_percent}%</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border">
                  <p className="text-slate-500 uppercase font-semibold">TDS %</p>
                  <p className="text-sm font-bold mt-1">{paymentTerms.tds_percent}%</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: LIVE NOTIFICATIONS */}
        {activeTab === "notifications" && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-800">
                Notifications ({unreadCount} unread)
              </h2>
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#263880] text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Mark All Read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No notifications yet.</p>
            ) : (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`p-3.5 rounded-xl border text-xs ${
                      n.is_read ? "bg-slate-50 border-slate-200" : "bg-amber-50/70 border-amber-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-900">{n.title}</p>
                      <span className="text-[10px] text-slate-400">
                        {new Date(n.created_at).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: SUPPLIER PROFILE & PER-WAREHOUSE STAFF */}
        {activeTab === "profile" && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-800">Supplier Profile (Read-Only Role Controlled by Admin)</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Company</p><p className="font-bold mt-1">{sup.company_name || "—"}</p></div>
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Brand</p><p className="font-bold mt-1">{sup.brand_name || "—"}</p></div>
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Partner Type (Admin-Only)</p><p className="font-bold mt-1">{partnerLabel(sup.partner_type)}</p></div>
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Email</p><p className="font-bold mt-1">{sup.email || "—"}</p></div>
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Contact Mobile</p><p className="font-bold mt-1">{sup.phone || "—"}</p></div>
                <div className="p-3 rounded-xl bg-slate-50 border"><p className="text-slate-500 uppercase font-semibold">Status</p><p className="font-bold mt-1 uppercase">{sup.lifecycle_status || sup.status || "—"}</p></div>
              </div>
            </div>

            <form onSubmit={handleAddStaff} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-800">Add Warehouse Staff / Sub-User</h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs">
                <input required placeholder="Staff Name *" className="px-3 py-2 border rounded-xl" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} />
                <input required placeholder="Mobile Number *" className="px-3 py-2 border rounded-xl" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} />
                <select className="px-3 py-2 border rounded-xl" value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}>
                  <option value="supplier_admin">Supplier Admin</option>
                  <option value="accounts_manager">Accounts Manager</option>
                  <option value="dispatch_manager">Dispatch Manager</option>
                  <option value="service_manager">Service Manager</option>
                  <option value="director">Director</option>
                </select>
                <select className="px-3 py-2 border rounded-xl" value={staffForm.warehouse_id} onChange={(e) => setStaffForm({ ...staffForm, warehouse_id: e.target.value })}>
                  <option value="">All Assigned Warehouses</option>
                  {dashboard.warehouses.map((w) => <option key={w._id} value={w.warehouse_id}>{w.warehouse?.name || w.warehouse_id}</option>)}
                </select>
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#263880] text-white font-bold cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Add Staff
                </button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 overflow-x-auto">
              <h2 className="text-sm font-bold text-slate-800 mb-3">My Staff Directory ({staff.length})</h2>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase">
                    <th className="p-2.5">Name</th>
                    <th className="p-2.5">Mobile</th>
                    <th className="p-2.5">Role</th>
                    <th className="p-2.5">Warehouse</th>
                    <th className="p-2.5">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-400">No staff members added yet.</td></tr>
                  ) : staff.map((st) => (
                    <tr key={st._id} className="border-t border-slate-100">
                      <td className="p-2.5 font-medium">{st.name}</td>
                      <td className="p-2.5">{st.phone}</td>
                      <td className="p-2.5 uppercase font-semibold">{st.role.replace("_", " ")}</td>
                      <td className="p-2.5">{st.warehouse_name || "All Warehouses"}</td>
                      <td className="p-2.5">
                        <button onClick={() => handleDeleteStaff(st._id)} className="text-rose-600 hover:text-rose-800 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </main>
      </div>
    </div>
  );
}
