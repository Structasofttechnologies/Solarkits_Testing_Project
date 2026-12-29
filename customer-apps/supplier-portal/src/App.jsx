import { useState, useEffect, useCallback, useRef } from "react";
import axios from "axios";
import logoImg from "./assets/logo.png";
import { MyProductsPanel, RatesPanel } from "./components/MyProductsAndRates";
import ProfileFactoryPanel from "./components/ProfileFactoryPanel";
import {
  ServiceTicketsPanel,
  ReplacementStockPanel,
  InvoicesBillingPanel,
  DirectorApprovalsPanel
} from "./components/PortalOpsPanels";
import {
  LayoutDashboard,
  CheckSquare,
  IndianRupee,
  Package,
  CreditCard,
  Bell,
  User,
  LogOut,
  RefreshCw,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  LogIn,
  CheckCheck,
  Truck,
  ChevronDown,
  X,
  Award,
  Wrench,
  Boxes,
  FileText,
  ClipboardCheck
} from "lucide-react";

const BASE_API = (
  import.meta.env.VITE_SUPPLIER_API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/supplier-api"
).replace(/\/+$/, "");
const ROOT_API = BASE_API.replace(/\/supplier-api\/?$/, "");
const AUTH_API = `${BASE_API}/auth`;
const PORTAL_API = `${BASE_API}/supplier/portal`;
const TOKEN_KEY = "solarkits_supplier_token";

// Operational tabs in Sidebar — gated dynamically by ROLE_PERMISSIONS from /portal/permissions
const SIDEBAR_TABS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, perm: null },
  { id: "my_products", label: "My Products", icon: CheckSquare, perm: "rates" },
  { id: "rates", label: "Rates & Capacity", icon: IndianRupee, perm: "rates" },
  { id: "orders", label: "Supply Orders", icon: Package, perm: "orders" },
  { id: "invoices", label: "Billing & Invoices", icon: FileText, perm: "billing" },
  { id: "service_tickets", label: "Service Tickets", icon: Wrench, perm: "service" },
  { id: "replacement_stock", label: "Replacement Stock", icon: Boxes, perm: "service" },
  { id: "approvals", label: "Director Approvals", icon: ClipboardCheck, perm: "approvals" },
  { id: "payments", label: "Payment Terms", icon: CreditCard, perm: "payments" }
];

const EMPTY_MY_PRODUCTS = {
  warehouses: [],
  industry_types: [],
  project_categories: [],
  subcategories: [],
  system_types: [],
  capacity_ranges: [],
  combo_kits: [],
  templates: [],
  subtypes: [],
  products: [],
  skus: []
};

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [loginForm, setLoginForm] = useState({ identifier: "", passcode: "" });
  const [showPin, setShowPin] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState("dashboard");
  const [profileSubTab, setProfileSubTab] = useState("overview");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const notifMenuRef = useRef(null);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const [v4Dash, setV4Dash] = useState({});
  const [profile, setProfile] = useState(null);
  const [factories, setFactories] = useState([]);
  const [myProducts, setMyProducts] = useState(EMPTY_MY_PRODUCTS);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [agreements, setAgreements] = useState([]);
  const [orders, setOrders] = useState([]);
  const [rates, setRates] = useState([]);
  const [paymentTerms, setPaymentTerms] = useState(null);
  const [staff, setStaff] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [roleInfo, setRoleInfo] = useState({ role: "supplier_admin", permissions: null });
  const [serviceTickets, setServiceTickets] = useState([]);
  const [replacementStock, setReplacementStock] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [approvals, setApprovals] = useState([]);

  const inFlightRef = useRef(false);
  const sseTimerRef = useRef(null);

  const notify = useCallback((msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const authHeaders = useCallback(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const handleLogout = useCallback(() => {
    setProfileMenuOpen(false);
    setNotifMenuOpen(false);
    localStorage.removeItem(TOKEN_KEY);
    setToken("");
    setProfile(null);
  }, []);

  // Close dropdowns on outside click or Escape
  useEffect(() => {
    if (!profileMenuOpen && !notifMenuOpen) return undefined;
    const onDocClick = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) setProfileMenuOpen(false);
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target)) setNotifMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { setProfileMenuOpen(false); setNotifMenuOpen(false); }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [profileMenuOpen, notifMenuOpen]);

  const loadAll = useCallback(async ({ silent = false } = {}) => {
    if (!token || inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setBusy(true);
    const headers = authHeaders();
    const safeGet = async (url, onSuccess) => {
      try {
        const res = await axios.get(url, { headers });
        onSuccess(res);
      } catch (err) {
        if (err?.response?.status === 401) handleLogout();
      }
    };
    try {
      await Promise.allSettled([
        safeGet(`${PORTAL_API}/v4/dashboard`, (r) => setV4Dash(r.data?.data || {})),
        safeGet(`${PORTAL_API}/v4/profile`, (r) => {
          const prof = r.data?.data || null;
          setProfile(prof);
          setFactories(prof?.factory_addresses || []);
        }),
        safeGet(`${PORTAL_API}/v4/my-products`, (r) => {
          const d = r.data?.data || {};
          setMyProducts({ ...EMPTY_MY_PRODUCTS, ...d });
          setProductsLoaded(true);
        }),
        safeGet(`${PORTAL_API}/oem-agreements`, (r) => setAgreements(r.data?.data || [])),
        safeGet(`${PORTAL_API}/orders`, (r) => setOrders(r.data?.data || [])),
        safeGet(`${PORTAL_API}/rates`, (r) => setRates(r.data?.data || [])),
        safeGet(`${PORTAL_API}/payment-terms`, (r) => setPaymentTerms(r.data?.data || null)),
        safeGet(`${PORTAL_API}/staff`, (r) => setStaff(r.data?.data || [])),
        safeGet(`${PORTAL_API}/permissions`, (r) => setRoleInfo({
          role: r.data?.role || "supplier_admin",
          permissions: r.data?.permissions || null
        })),
        safeGet(`${PORTAL_API}/service-tickets`, (r) => setServiceTickets(r.data?.data || [])),
        safeGet(`${PORTAL_API}/replacement-stock`, (r) => setReplacementStock(r.data?.data || [])),
        safeGet(`${PORTAL_API}/invoices`, (r) => setInvoices(r.data?.data || [])),
        safeGet(`${PORTAL_API}/approvals`, (r) => setApprovals(r.data?.data || [])),
        safeGet(`${PORTAL_API}/notifications`, (r) => {
          setNotifications(r.data?.data || []);
          setUnreadCount(r.data?.unread || 0);
        })
      ]);
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }, [token, authHeaders, handleLogout]);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    if (!token) return undefined;
    const streamUrl = `${ROOT_API}/api/india/v1/sync-stream`;
    const es = new EventSource(streamUrl);
    const onSync = (e) => {
      try {
        const parsed = JSON.parse(e.data || "{}");
        const scopes = Array.isArray(parsed.scopes) ? parsed.scopes : [];
        if (!scopes.includes("suppliers")) return;
      } catch {
        return;
      }
      if (sseTimerRef.current) clearTimeout(sseTimerRef.current);
      sseTimerRef.current = setTimeout(() => { loadAll({ silent: true }); }, 2000);
    };
    es.addEventListener("sync", onSync);
    return () => {
      if (sseTimerRef.current) clearTimeout(sseTimerRef.current);
      es.removeEventListener("sync", onSync);
      es.close();
    };
  }, [token, loadAll]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      const idVal = loginForm.identifier.trim();
      const payload = idVal.includes("@")
        ? { email: idVal, passcode: loginForm.passcode.trim() }
        : { phone: idVal, passcode: loginForm.passcode.trim() };
      const res = await axios.post(`${AUTH_API}/login`, payload);
      const jwt = res.data?.access_token || res.data?.token || res.data?.data?.access_token || res.data?.data?.token;
      if (!jwt) throw new Error("Token not received from server");
      localStorage.setItem(TOKEN_KEY, jwt);
      setToken(jwt);
      notify(res.data?.supplier?.staff_role ? `Signed in as ${res.data.supplier.staff_name || ""} (${res.data.supplier.staff_role.replace(/_/g, " ")})` : "Instant PIN login successful.");
    } catch (err) {
      setAuthError(err?.response?.data?.message || err?.message || "Invalid email or passcode");
    } finally {
      setAuthBusy(false);
    }
  };

  const saveSelectedProducts = async () => {
    try {
      await axios.put(
        `${PORTAL_API}/v4/my-products`,
        {
          selected_combo_kit_ids: (myProducts.combo_kits || []).filter((k) => k.is_selected).map((k) => k._id),
          selected_template_ids: (myProducts.templates || []).filter((t) => t.is_selected).map((t) => t._id),
          selected_subtype_ids: (myProducts.subtypes || []).filter((s) => s.is_selected).map((s) => s._id),
          selected_product_ids: (myProducts.products || []).filter((p) => p.is_selected).map((p) => p._id),
          selected_sku_ids: (myProducts.skus || []).filter((k) => k.is_selected).map((k) => k._id)
        },
        { headers: authHeaders() }
      );
      notify("Selected kits, products & SKUs saved!");
      loadAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save products", "error");
    }
  };

  const handleAcceptOrder = async (po) => {
    try {
      await axios.post(`${PORTAL_API}/v4/orders/${po._id}/accept`, {}, { headers: authHeaders() });
      notify(`Order ${po.po_number} accepted & locked to your account!`);
      loadAll();
    } catch (err) {
      notify(err?.response?.data?.message || "Already accepted by another supplier.", "error");
    }
  };

  const handleReadyToDispatch = async (po) => {
    try {
      await axios.post(`${PORTAL_API}/v4/orders/${po._id}/ready-to-dispatch`, {}, { headers: authHeaders() });
      notify(`Order ${po.po_number} marked Ready to Dispatch — 70% balance unlocked!`);
      loadAll();
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update status", "error");
    }
  };

  const handleMarkNotifsRead = async () => {
    try {
      await axios.post(`${PORTAL_API}/notifications/mark-read`, {}, { headers: authHeaders() });
      loadAll({ silent: true });
    } catch { /* ignore */ }
  };

  // ── LOGIN SCREEN (EPC Navy + Amber Theme) ──────────────────────────────────
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-100 via-white to-blue-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-xl p-8 space-y-6">
          <div className="text-center space-y-2">
            <img src={logoImg} alt="SOLARKITS" className="h-12 mx-auto object-contain" />
            <div className="inline-block px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold tracking-widest uppercase">
              Supplier &amp; OEM Portal
            </div>
            <h1 className="text-xl font-black text-slate-900">Supplier Sign In</h1>
            <p className="text-xs text-slate-500">Access is provisioned exclusively by SOLARKITS Admin onboarding.</p>
          </div>
          {authError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /> {authError}
            </div>
          )}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Registered Email or Staff Mobile *</label>
              <input required type="text" placeholder="name@company.com or 9876543210" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:border-[#1e3a8a] outline-none" value={loginForm.identifier} onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })} />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">4-Digit PIN *</label>
              <div className="relative">
                <input required type={showPin ? "text" : "password"} placeholder="Enter passcode" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:border-[#1e3a8a] outline-none pr-10" value={loginForm.passcode} onChange={(e) => setLoginForm({ ...loginForm, passcode: e.target.value })} />
                <button type="button" onClick={() => setShowPin((v) => !v)} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={authBusy} className="w-full py-3 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-sm font-bold shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
              <LogIn className="w-4 h-4" /> {authBusy ? "Signing In..." : "Sign In to Portal"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pendingSignCount = agreements.filter((a) => ["sent_to_supplier", "revision_requested"].includes(a.status)).length;
  const selectedSkuCount = (myProducts.skus || []).filter((s) => s.is_selected).length;
  const initials = (profile?.company_name || "SP").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");
  const isConfirmedOem = profile?.oem_partner_status === "confirmed_oem";

  // Dynamic completion % for tiny pill above top-right profile chip (exact EPC screenshot 3!)
  const completionChecks = [
    Boolean(profile?.gst_number),
    Boolean(profile?.pan_number),
    (profile?.assigned_warehouses || []).length > 0,
    factories.length > 0,
    staff.length > 0,
    selectedSkuCount > 0,
    rates.length > 0
  ];
  const completionPct = Math.round((completionChecks.filter(Boolean).length / completionChecks.length) * 100);

  const openProfile = (sub = "overview") => {
    setProfileSubTab(sub);
    setActiveTab("profile");
    setProfileMenuOpen(false);
    setNotifMenuOpen(false);
  };

  const perms = roleInfo.permissions;
  const visibleTabs = SIDEBAR_TABS.filter((t) => {
    if (!t.perm || !perms) return true;
    const v = perms[t.perm];
    return v !== false && v !== "none";
  });

  const pageTitle = activeTab === "profile" ? "Profile" : (visibleTabs.find((t) => t.id === activeTab)?.label || SIDEBAR_TABS.find((t) => t.id === activeTab)?.label || "Dashboard");

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Top-Center Notification Toast (exact EPC Screenshot 3!) */}
      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] bg-white border border-slate-200 rounded-2xl shadow-xl px-4 py-3 flex items-center gap-3 min-w-[290px] max-w-md border-l-4 border-l-emerald-500">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${toast.type === "error" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>
            {toast.type === "error" ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Notification</p>
            <p className="text-xs font-bold text-slate-800">{toast.msg}</p>
          </div>
          <button type="button" onClick={() => setToast(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Clean Left Sidebar — Operational Tabs ONLY (matches EPC Screenshot 3!) */}
      <aside className="w-60 bg-white border-r border-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-4 border-b border-slate-100">
          <img src={logoImg} alt="SOLARKITS" className="h-9 object-contain" />
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {visibleTabs.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            const badge = id === "my_products" ? selectedSkuCount
              : id === "rates" ? rates.length
              : id === "orders" ? orders.length
              : id === "invoices" ? invoices.length
              : id === "service_tickets" ? serviceTickets.filter((t) => !["resolved", "closed"].includes(t.ticket_status)).length
              : id === "approvals" ? approvals.filter((a) => a.status === "pending").length
              : null;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  isActive ? "bg-[#1e3a8a] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate"><Icon className="w-4 h-4 shrink-0" /> {label}</span>
                {badge !== null && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                    isActive ? "bg-white/20 text-white" : (badge > 0 ? "bg-blue-50 text-[#1e3a8a]" : "bg-slate-100 text-slate-400")
                  }`}>{badge}</span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right Main Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Top Header Bar with Bell Dropdown + 2-Item Profile Dropdown (exact EPC Screenshot 3!) */}
        <header className="bg-white border-b border-slate-200 px-6 py-2.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-black text-slate-900 truncate">{pageTitle}</h1>
              {roleInfo.role && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold uppercase whitespace-nowrap">
                  {roleInfo.role.replace(/_/g, " ")}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate">{profile?.company_name || "SOLARKITS"} · Real-time synced</p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button onClick={() => loadAll()} title="Refresh live data" className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-[#1e3a8a] transition cursor-pointer">
              <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />
            </button>

            {/* Bell Icon — Notifications Dropdown */}
            <div className="relative" ref={notifMenuRef}>
              <button
                type="button"
                onClick={() => { setNotifMenuOpen((v) => !v); setProfileMenuOpen(false); }}
                className="relative p-2 rounded-xl hover:bg-slate-100 text-slate-600 transition cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#1e3a8a] text-white text-[9px] font-black flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifMenuOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-2">
                      <Bell className="w-3.5 h-3.5 text-[#1e3a8a]" />
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">Suggestions &amp; Notifications</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1e3a8a] text-[10px] font-black">{notifications.length} Total</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {pendingSignCount > 0 && (
                      <button type="button" onClick={() => openProfile("agreements")} className="w-full text-left p-3.5 bg-amber-50/70 hover:bg-amber-50 transition cursor-pointer">
                        <p className="text-xs font-bold text-amber-900">Sign {pendingSignCount} Pending OEM Agreement(s)</p>
                        <p className="text-[11px] text-amber-700 mt-0.5">Download PDF, sign &amp; upload to receive your Confirmed OEM Badge.</p>
                        <span className="inline-block text-[10px] font-black text-[#1e3a8a] mt-1">Open Agreements →</span>
                      </button>
                    )}
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-400">No notifications yet.</p>
                    ) : notifications.map((n) => (
                      <div key={n._id} className={`p-3.5 text-xs ${n.is_read ? "bg-white" : "bg-blue-50/50"}`}>
                        <p className="font-bold text-slate-900">{n.title}</p>
                        <p className="text-[11px] text-slate-600 mt-0.5">{n.message}</p>
                      </div>
                    ))}
                  </div>
                  {unreadCount > 0 && (
                    <div className="px-4 py-2 border-t border-slate-100 bg-slate-50 flex justify-end">
                      <button type="button" onClick={handleMarkNotifsRead} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1e3a8a] hover:underline cursor-pointer">
                        <CheckCheck className="w-3.5 h-3.5" /> Mark All Read
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Profile Trigger + Strict 2-Item Dropdown (Profile & Logout ONLY!) */}
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => { setProfileMenuOpen((v) => !v); setNotifMenuOpen(false); }}
                className="flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-xl hover:bg-slate-100 transition cursor-pointer"
              >
                <span className="w-9 h-9 rounded-full bg-[#1e3a8a] text-white text-xs font-black flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <div className="hidden md:block text-left leading-tight max-w-[160px]">
                  {completionPct < 100 && (
                    <span className="inline-block px-1.5 py-0.5 mb-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-black">
                      Profile {completionPct}% ({100 - completionPct}% left)
                    </span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-slate-900 truncate">{profile?.company_name || "Account"}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase shrink-0 ${isConfirmedOem ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                      {isConfirmedOem ? "OEM" : "SUPPLIER"}
                    </span>
                  </div>
                  <span className="block text-[10px] text-slate-500 truncate">{profile?.email}</span>
                </div>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition ${profileMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => openProfile("overview")}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    <User className="w-4 h-4 text-[#1e3a8a]" /> Profile
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" /> Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-6 space-y-5 overflow-x-hidden">
          {/* TAB 1: DASHBOARD (Navy + Gold Hero matching Screenshot 3) */}
          {activeTab === "dashboard" && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-gradient-to-r from-[#1e3a8a] via-[#172f66] to-[#0f172a] p-6 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
                      {isConfirmedOem ? "Confirmed OEM Partner" : "Supplier Workspace"}
                    </span>
                    {isConfirmedOem && <Award className="w-4 h-4 text-amber-300" />}
                  </div>
                  <h2 className="text-xl font-black">{profile?.company_name || "Welcome to SOLARKITS"}</h2>
                  <p className="text-xs text-slate-200 mt-0.5">
                    Manage your assigned SKUs, submit rates, accept POs &amp; fulfill dispatches in real time.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setActiveTab("my_products")} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer">My Products</button>
                  <button onClick={() => setActiveTab("rates")} className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold cursor-pointer">Set SKU Rates</button>
                </div>
              </div>

              {pendingSignCount > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <p className="font-black text-amber-900">{pendingSignCount} OEM Partner Agreement(s) Waiting for Signature</p>
                    <p className="text-amber-800 mt-0.5">Open Profile → OEM Agreements to download, sign &amp; upload your PDF(s).</p>
                  </div>
                  <button type="button" onClick={() => openProfile("agreements")} className="px-4 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white text-xs font-bold cursor-pointer">Open Agreements</button>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { l: "Assigned SKUs", v: v4Dash.assigned_skus_count ?? 0, c: "text-slate-900" },
                  { l: "Selected SKUs", v: v4Dash.selected_skus_count ?? 0, c: "text-[#1e3a8a]" },
                  { l: "Pending Accept", v: v4Dash.pending_acceptance ?? 0, c: "text-amber-700" },
                  { l: "Ready Dispatch", v: v4Dash.ready_to_dispatch ?? 0, c: "text-blue-800" },
                  { l: "On-Time Orders", v: v4Dash.on_time_orders ?? 0, c: "text-emerald-700" },
                  { l: "Delayed Orders", v: v4Dash.delayed_orders ?? 0, c: "text-rose-700" }
                ].map((k) => (
                  <div key={k.l} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                    <p className="text-[10px] font-bold uppercase text-slate-500">{k.l}</p>
                    <p className={`text-2xl font-black mt-1 ${k.c}`}>{k.v}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: MY PRODUCTS */}
          {activeTab === "my_products" && (
            <MyProductsPanel
              myProducts={myProducts}
              setMyProducts={setMyProducts}
              productsLoaded={productsLoaded}
              busy={busy}
              onSave={saveSelectedProducts}
            />
          )}

          {/* TAB 3: RATES & CAPACITY */}
          {activeTab === "rates" && (
            <RatesPanel
              myProducts={myProducts}
              profile={profile}
              rates={rates}
              portalApi={PORTAL_API}
              authHeaders={authHeaders}
              notify={notify}
              onReload={loadAll}
            />
          )}

          {/* TAB 4: SUPPLY ORDERS */}
          {activeTab === "orders" && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <table className="w-full text-xs text-left">
                <thead><tr className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b"><th className="px-4 py-3">PO Number</th><th className="px-4 py-3">Order Type</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">TAT</th><th className="px-4 py-3">Items</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                <tbody>
                  {orders.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No supply orders sent from Procurement yet.</td></tr> : orders.map((po) => (
                    <tr key={po._id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-bold text-slate-900">{po.po_number}</td>
                      <td className="px-4 py-3 uppercase">{po.order_type || "regular"}</td>
                      <td className="px-4 py-3 uppercase font-bold">{po.ready_to_dispatch_at ? "READY TO DISPATCH" : po.status}</td>
                      <td className="px-4 py-3 uppercase">{po.tat_status || "on_track"}</td>
                      <td className="px-4 py-3">{(po.items || []).map((i) => `${i.sku_code} ×${i.qty}`).join(", ")}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {po.status === "pending" && (
                          <button onClick={() => handleAcceptOrder(po)} className="px-3 py-1 rounded-lg bg-[#1e3a8a] text-white text-[10px] font-bold cursor-pointer">Accept Order</button>
                        )}
                        {po.status === "accepted" && !po.ready_to_dispatch_at && (
                          <button onClick={() => handleReadyToDispatch(po)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"><Truck className="w-3 h-3" /> Mark Ready to Dispatch</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB: BILLING & INVOICES */}
          {activeTab === "invoices" && (
            <InvoicesBillingPanel
              invoices={invoices}
              orders={orders}
              portalApi={PORTAL_API}
              rootApi={ROOT_API}
              authHeaders={authHeaders}
              canManage={roleInfo.role === "supplier_admin" || perms?.billing === "manage"}
              notify={notify}
              onReload={loadAll}
            />
          )}

          {/* TAB: SERVICE TICKETS */}
          {activeTab === "service_tickets" && (
            <ServiceTicketsPanel
              tickets={serviceTickets}
              portalApi={PORTAL_API}
              authHeaders={authHeaders}
              canManage={roleInfo.role === "supplier_admin" || perms?.service === "manage"}
              notify={notify}
              onReload={loadAll}
            />
          )}

          {/* TAB: OEM REPLACEMENT STOCK */}
          {activeTab === "replacement_stock" && (
            <ReplacementStockPanel stocks={replacementStock} />
          )}

          {/* TAB: DIRECTOR COMMERCIAL APPROVALS */}
          {activeTab === "approvals" && (
            <DirectorApprovalsPanel
              approvals={approvals}
              portalApi={PORTAL_API}
              authHeaders={authHeaders}
              notify={notify}
              onReload={loadAll}
            />
          )}

          {/* TAB 5: PAYMENT TERMS */}
          {activeTab === "payments" && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
              <h2 className="text-sm font-black text-slate-900">Production &amp; Dispatch Payment Terms</h2>
              <p className="text-xs text-slate-500">Advance &amp; dispatch balance percentages are defined dynamically per order during Procurement.</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 border">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Default Advance Split</p>
                  <p className="text-xl font-black text-slate-900 mt-1">{paymentTerms?.advance_percent ?? 30}%</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Before Dispatch Balance</p>
                  <p className="text-xl font-black text-[#1e3a8a] mt-1">{100 - (paymentTerms?.advance_percent ?? 30)}%</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Rule Source</p>
                  <p className="text-sm font-bold text-slate-800 mt-2 uppercase">{paymentTerms?.source === "supplier_override" ? "Custom Order Terms" : "Standard Terms"}</p>
                </div>
              </div>
            </div>
          )}

          {/* PROFILE PAGE (Factories, Staff, Warehouses & Multi-PDF OEM Agreements — all live inside Profile ONLY!) */}
          {activeTab === "profile" && (
            <ProfileFactoryPanel
              profile={profile}
              factories={factories}
              setFactories={setFactories}
              staff={staff}
              agreements={agreements}
              rates={rates}
              myProducts={myProducts}
              rootApi={ROOT_API}
              portalApi={PORTAL_API}
              authHeaders={authHeaders}
              notify={notify}
              onReload={loadAll}
              initialSubTab={profileSubTab}
            />
          )}
        </main>
      </div>
    </div>
  );
}
