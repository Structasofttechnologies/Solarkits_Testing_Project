import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Building2,
  CheckCircle2,
  AlertCircle,
  RotateCw,
  Search,
  Store,
  MapPin,
  Phone,
  Mail,
  ArrowRight,
  ArrowLeft,
  UserCheck,
  Sparkles,
  Link2,
  Lock,
  FileCheck,
  Check,
  AlertTriangle,
  Copy,
  ExternalLink,
  ShoppingBag,
  Zap,
  X,
  Send,
  MessageCircle,
  Share2,
} from 'lucide-react';
import api from '../services/api';
import { useBdeAuth } from '../context/BdeAuthContext';
import logoImg from '../assets/logo.png';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export default function BdeEpcOnboardingWizard() {
  const { canOnboardEpc } = useBdeAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const initialLead = location.state?.lead || null;

  const [step, setStep] = useState(1); // 1 = GST Verify, 2 = EPC Details, 3 = Store Access, 4 = Success, 5 = Share Credentials

  // Step 1: GST Verification State
  const [gstInput, setGstInput] = useState(initialLead?.gst_number || '');
  const [verifyingGst, setVerifyingGst] = useState(false);
  const [gstError, setGstError] = useState('');
  const [gstResult, setGstResult] = useState(null);

  // Duplicate GSTIN Popup State
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateAccount, setDuplicateAccount] = useState(null);

  // Step 2: EPC Account Details
  const [formData, setFormData] = useState({
    lead_id: initialLead?._id || '',
    company_name: initialLead?.company_name || '',
    contact_person: initialLead?.contact_person || '',
    mobile: initialLead?.mobile_number || '',
    email: initialLead?.email || '',
    password: '',
    address: initialLead?.address_line || '',
    state_name: initialLead?.state_name || '',
    district_name: initialLead?.district_name || '',
    pincode: initialLead?.pincode || '',
    epc_type: initialLead?.epc_type || '',
  });
  const [epcTypes, setEpcTypes] = useState([]);
  const [onboardingLoading, setOnboardingLoading] = useState(false);
  const [createdEpcAccount, setCreatedEpcAccount] = useState(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  // Step 5: Share Credentials State
  const [shareChannel, setShareChannel] = useState('both'); // 'whatsapp' | 'email' | 'both'
  const [shareEmail, setShareEmail] = useState('');
  const [shareMobile, setShareMobile] = useState('');
  const [shareSending, setShareSending] = useState(false);
  const [shareResult, setShareResult] = useState(null);

  // Fetch Dynamic Active EPC Classification Types from Admin Master
  useEffect(() => {
    api.get('/epc-types/active')
      .then((res) => {
        if (res.data?.status === 'success' && Array.isArray(res.data.data)) {
          setEpcTypes(res.data.data);
          if (res.data.data.length > 0) {
            setFormData((prev) => (!prev.epc_type ? { ...prev, epc_type: res.data.data[0].name } : prev));
          }
        }
      })
      .catch((err) => {
        console.error('Failed to load active EPC types:', err);
      });
  }, []);

  // ── Step 1: Verify GSTIN ──
  const handleVerifyGst = async (e) => {
    if (e) e.preventDefault();
    const cleanGst = gstInput.trim().toUpperCase();
    setGstError('');
    setShowDuplicateModal(false);
    setDuplicateAccount(null);

    if (!cleanGst) {
      setGstError('Please enter a valid GST number');
      return;
    }

    if (!GSTIN_REGEX.test(cleanGst)) {
      setGstError('Invalid GSTIN format. Example: 27ABCDE1234F1Z5');
      return;
    }

    setVerifyingGst(true);
    try {
      const res = await api.post('/epc/verify-gst', {
        gstin: cleanGst,
        lead_id: initialLead?._id || undefined,
      });

      if (res.data?.status === 'success') {
        const d = res.data.data;
        setGstResult(d);
        setFormData((prev) => ({
          ...prev,
          company_name: d.legal_name || d.trade_name || prev.company_name,
          state_name: d.state_name || prev.state_name,
          district_name: d.district_name || prev.district_name,
          address: d.address || prev.address,
          pincode: d.pincode || prev.pincode,
        }));
        setStep(2);
      } else {
        setGstError(res.data?.message || 'GST verification failed');
      }
    } catch (err) {
      // Handle Duplicate GSTIN with Popup
      if (err.response?.status === 409 && err.response?.data?.existing_account) {
        setDuplicateAccount(err.response.data.existing_account);
        setShowDuplicateModal(true);
      } else {
        setGstError(err.response?.data?.message || 'Could not verify GSTIN. Please try again.');
      }
    } finally {
      setVerifyingGst(false);
    }
  };

  // ── Step 2: Proceed to Store Access Setup ──
  const handleProceedToStoreAccess = (e) => {
    e.preventDefault();
    setStep(3);
  };

  // ── Step 3: Complete EPC Onboarding & Grant Store Access ──
  const handleCompleteOnboarding = async () => {
    setOnboardingLoading(true);
    try {
      const res = await api.post('/epc/onboard-with-gst', {
        ...formData,
        gstin: gstResult?.gstin || gstInput.trim().toUpperCase(),
      });

      if (res.data?.status === 'success') {
        setCreatedEpcAccount(res.data.data);
        // Pre-fill share fields from onboard response
        setShareEmail(res.data.data?.credentials?.email || formData.email || '');
        setShareMobile(res.data.data?.credentials?.mobile || formData.mobile || '');
        setStep(4);

        // Notify Admin Panel & other listening tabs
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            const channel = new BroadcastChannel('epc_registration_channel');
            channel.postMessage({ type: 'NEW_REGISTRATION', request: res.data.data });
            channel.close();
          }
        } catch (bcErr) { }
      } else {
        alert(res.data?.message || 'Failed to complete EPC onboarding');
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to complete EPC onboarding');
    } finally {
      setOnboardingLoading(false);
    }
  };

  const defaultPassword = formData.password?.trim() || createdEpcAccount?.credentials?.password || 'SolarEPC@2026';
  const storeLoginUrl = createdEpcAccount?.store_login_url || '';

  const handleCopyCredentials = () => {
    const text = `SolarKits Store Access Credentials:\nURL: ${storeLoginUrl || 'https://store.solarkits.in/auth/login'}\nEmail: ${formData.email}\nMobile: ${formData.mobile}\nPassword: ${defaultPassword}\nCompany: ${formData.company_name}\nGSTIN: ${gstResult?.gstin || gstInput}`;
    navigator.clipboard.writeText(text);
    setCopiedCredentials(true);
    setTimeout(() => setCopiedCredentials(false), 2500);
  };

  // ── Step 5: Share Credentials via API ──
  const handleShareCredentials = async () => {
    setShareSending(true);
    setShareResult(null);
    try {
      const res = await api.post('/epc/share-credentials', {
        epc_account_id: createdEpcAccount?.epc_account_id || createdEpcAccount?.epc_id,
        channel: shareChannel,
        email: shareEmail,
        mobile: shareMobile,
        company_name: formData.company_name,
        contact_person: formData.contact_person,
        gstin: gstResult?.gstin || gstInput.trim().toUpperCase(),
        password: defaultPassword,
        login_url: storeLoginUrl,
      });
      setShareResult({ success: true, message: res.data?.message || 'Credentials shared successfully!', results: res.data?.results });
    } catch (err) {
      setShareResult({ success: false, message: err.response?.data?.message || 'Failed to share credentials. Use manual copy instead.' });
    } finally {
      setShareSending(false);
    }
  };

  const handleResetWizard = () => {
    setStep(1);
    setGstInput('');
    setGstResult(null);
    setCreatedEpcAccount(null);
    setShareResult(null);
    setShareChannel('both');
    setShareEmail('');
    setShareMobile('');
    setFormData({
      lead_id: '',
      company_name: '',
      contact_person: '',
      mobile: '',
      email: '',
      password: '',
      address: '',
      state_name: '',
      district_name: '',
      pincode: '',
      epc_type: epcTypes.length > 0 ? epcTypes[0].name : '',
    });
  };

  if (canOnboardEpc === false) {
    return (
      <div className="max-w-xl mx-auto my-16 p-8 bg-white border border-rose-200 rounded-3xl shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-slate-900">EPC Onboarding Restricted</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
          EPC contractor onboarding has been turned <strong className="text-slate-800">OFF</strong> for your BDE account by the Administrator. You are not authorized to register new EPC accounts.
        </p>
        <button
          onClick={() => navigate('/')}
          className="mt-2 px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition cursor-pointer"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  // ── 5-Step Labels ──
  const stepLabels = [
    { num: 1, title: 'GST Verification', sub: 'Validate & Duplicate check' },
    { num: 2, title: 'Company Confirmation', sub: 'Contact & account setup' },
    { num: 3, title: 'Solar Store Access', sub: 'Setup & permissions' },
    { num: 4, title: 'Onboarded', sub: 'Account activated' },
    { num: 5, title: 'Share Credentials', sub: 'Send via WhatsApp/Email' },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* ── DUPLICATE GSTIN MODAL ── */}
      {showDuplicateModal && duplicateAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-rose-200 shadow-2xl max-w-lg w-full p-0 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-rose-50 to-rose-100 p-5 flex items-start justify-between border-b border-rose-200">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-md shadow-rose-600/20">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-rose-900">Duplicate GSTIN Detected</h3>
                  <p className="text-[11px] text-rose-700 mt-0.5">This GSTIN is already registered in the system</p>
                </div>
              </div>
              <button
                onClick={() => { setShowDuplicateModal(false); setDuplicateAccount(null); }}
                className="p-1.5 hover:bg-rose-200 rounded-lg transition"
              >
                <X className="w-4 h-4 text-rose-600" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4">
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 leading-relaxed">
                <strong>You cannot onboard this GSTIN again.</strong> An EPC contractor account with the same GSTIN already exists. Each GSTIN can only be registered once in the SolarKits system.
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 text-xs">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200/80">
                  <strong className="text-slate-800 font-bold flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-slate-600" /> Existing EPC Account
                  </strong>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${duplicateAccount.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                    {duplicateAccount.status || 'Registered'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Company</span>
                    <span className="font-bold text-slate-900">{duplicateAccount.company_name || duplicateAccount.name}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">GSTIN</span>
                    <span className="font-mono font-bold text-slate-900">{duplicateAccount.gstin}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Email</span>
                    <span className="font-mono text-slate-800">{duplicateAccount.email}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Mobile</span>
                    <span className="font-mono text-slate-800">{duplicateAccount.mobile || 'N/A'}</span>
                  </div>
                  {(duplicateAccount.state_name || duplicateAccount.district_name) && (
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Territory</span>
                      <span className="font-semibold text-slate-800">
                        {[duplicateAccount.district_name, duplicateAccount.state_name].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  )}
                  {duplicateAccount.franchisee && (
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Assigned Franchisee</span>
                      <span className="font-semibold text-blue-700">{duplicateAccount.franchisee}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                onClick={() => navigate('/epc-leads')}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-100 transition"
              >
                View EPC Leads
              </button>
              <button
                onClick={() => {
                  setShowDuplicateModal(false);
                  setDuplicateAccount(null);
                  setGstInput('');
                }}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition shadow-md shadow-blue-600/20"
              >
                Enter Another GSTIN
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[11px] font-bold rounded-full uppercase flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> GST Verified Onboarding
            </span>
            <span className="px-2.5 py-0.5 bg-blue-100 text-blue-800 text-[11px] font-bold rounded-full uppercase flex items-center gap-1">
              <Store className="w-3.5 h-3.5" /> Direct Store Access
            </span>
            {initialLead && (
              <span className="text-xs font-semibold text-slate-500 font-mono">
                Lead: {initialLead.lead_id}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 mt-1">
            EPC Contractor Onboarding
          </h1>
          <p className="text-xs text-slate-500">
            Verify contractor GSTIN, set up account credentials, and grant Direct Solar Store procurement access.
          </p>
        </div>

        <button
          onClick={() => navigate('/epc-leads')}
          className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-50 transition self-start sm:self-auto flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Leads
        </button>
      </div>

      {/* 5-Step Progress Indicator */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs">
        <div className="flex items-center justify-between">
          {stepLabels.map((s, i) => (
            <React.Fragment key={s.num}>
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center font-black text-xs transition ${s.num === 5
                      ? step >= 5
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-slate-100 text-slate-400'
                      : s.num === 4
                        ? step >= 4
                          ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                          : 'bg-slate-100 text-slate-400'
                        : step >= s.num
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                >
                  {s.num === 4 ? <Check className="w-4 h-4" /> : s.num === 5 ? <Share2 className="w-4 h-4" /> : s.num}
                </div>
                <div className="hidden sm:block">
                  <span className="text-xs font-bold text-slate-800 block">{s.title}</span>
                  <span className="text-[10px] text-slate-400">{s.sub}</span>
                </div>
              </div>
              {i < stepLabels.length - 1 && (
                <div className={`flex-1 h-0.5 mx-3 ${s.num === 4
                    ? step >= 5
                      ? 'bg-indigo-600'
                      : 'bg-slate-200'
                    : step > s.num
                      ? s.num >= 3
                        ? 'bg-emerald-600'
                        : 'bg-blue-600'
                      : 'bg-slate-200'
                  }`} />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* STEP 1: GST NUMBER ENTRY & VERIFICATION */}
      {step === 1 && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-600" /> Enter EPC Contractor GST Number
              </h2>
              <p className="text-xs text-slate-500">
                The system will perform live Quick eKYC GST validation, fetch verified company trade name and registered address, and ensure duplicate prevention.
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black uppercase tracking-wider self-start sm:self-auto flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Quick eKYC Engine
            </span>
          </div>

          <form onSubmit={handleVerifyGst} className="space-y-4 max-w-xl">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                15-Character GSTIN Number *
              </label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={15}
                  value={gstInput}
                  onChange={(e) => setGstInput(e.target.value.toUpperCase())}
                  placeholder="e.g. 24ABDCS5798J1ZR"
                  className="w-full bg-slate-50 border border-slate-300 rounded-2xl px-4 py-3.5 text-sm font-mono font-bold tracking-wider text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white uppercase"
                />
                <button
                  type="submit"
                  disabled={verifyingGst || !gstInput.trim()}
                  className="absolute right-2 top-2 bottom-2 px-5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition shadow-md shadow-blue-600/20 flex items-center gap-2"
                >
                  {verifyingGst ? (
                    <>
                      <RotateCw className="w-4 h-4 animate-spin" /> Verifying via Quick eKYC...
                    </>
                  ) : (
                    <>
                      Verify GST <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {gstError && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div>
                  <strong className="block font-bold">Verification Notice:</strong>
                  <span>{gstError}</span>
                </div>
              </div>
            )}

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2 text-xs text-slate-600">
              <strong className="block font-bold text-slate-800">Quick eKYC Validation Rules:</strong>
              <ul className="list-disc pl-4 space-y-1">
                <li>Live verification directly with Government Taxpayer Registry via Quick eKYC API.</li>
                <li>Extracts state code, registered territory, and official legal name.</li>
                <li>Guarantees strict single EPC registration — prevents duplicate accounts.</li>
              </ul>
            </div>
          </form>
        </div>
      )}

      {/* STEP 2: CONFIRM FETCHED DETAILS & ACCOUNT SETUP */}
      {step === 2 && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-emerald-600 uppercase flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Verified with Quick eKYC: {gstResult?.gstin}
              </span>
              <h2 className="text-lg font-black text-slate-900">Confirm Company & Contact Details</h2>
            </div>
            <button
              onClick={() => setStep(1)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800"
            >
              Re-enter GST
            </button>
          </div>

          {/* Quick eKYC Verified Details Snapshot Pill Card */}
          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">Verified Trade Name</span>
              <span className="font-bold text-slate-900">{gstResult?.trade_name || gstResult?.company_name || formData.company_name}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">Legal Entity Name</span>
              <span className="font-bold text-slate-900">{gstResult?.legal_name || 'Registered Taxpayer'}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">State & District Jurisdiction</span>
              <span className="font-bold text-slate-900">
                {formData.state_name || 'Not Resolved'} ({formData.district_name || 'Not Resolved'})
              </span>
            </div>
          </div>

          <form onSubmit={handleProceedToStoreAccess} className="space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Company Trade / Legal Name *</label>
                <input
                  type="text"
                  required
                  value={formData.company_name}
                  onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Contact Person Name *</label>
                <input
                  type="text"
                  required
                  value={formData.contact_person}
                  onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Mobile / WhatsApp Number *</label>
                <input
                  type="tel"
                  required
                  value={formData.mobile}
                  onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Registered State *</label>
                <input
                  type="text"
                  required
                  value={formData.state_name}
                  onChange={(e) => setFormData({ ...formData, state_name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Registered District *</label>
                <input
                  type="text"
                  required
                  value={formData.district_name}
                  onChange={(e) => setFormData({ ...formData, district_name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Registered Office Address</label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Set Store Password (Optional)</label>
                <input
                  type="text"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Defaults to: SolarEPC@2026"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500 font-mono"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">Contractor uses this password to log in to the Solar Store.</span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Pincode</label>
                <input
                  type="text"
                  value={formData.pincode}
                  onChange={(e) => setFormData({ ...formData, pincode: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* EPC Classification Tier */}
              <div className="sm:col-span-2 p-4 bg-blue-50/60 border border-blue-200/80 rounded-2xl">
                <label className="block font-black text-slate-800 mb-1 text-xs">
                  EPC Classification Type <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={formData.epc_type}
                  onChange={(e) => setFormData({ ...formData, epc_type: e.target.value })}
                  className="w-full bg-white border border-blue-300 rounded-xl px-3.5 py-2.5 text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs shadow-xs"
                >
                  {!formData.epc_type && <option value="">Select EPC Classification Type</option>}
                  {formData.epc_type && !epcTypes.some(t => t.name === formData.epc_type) && (
                    <option value={formData.epc_type}>{formData.epc_type}</option>
                  )}
                  {epcTypes.map((t) => (
                    <option key={t.id || t._id || t.code || t.name} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1.5 font-medium">
                  Select contractor classification configured in Admin Master Settings.
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md shadow-blue-600/20 flex items-center gap-2"
              >
                Configure Solar Store Access <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STEP 3: DIRECT SOLAR STORE ACCESS PROVISIONING */}
      {step === 3 && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-blue-600 uppercase flex items-center gap-1">
                <Store className="w-3.5 h-3.5 text-blue-600" /> Direct Store Provisioning
              </span>
              <h2 className="text-lg font-black text-slate-900">
                Direct Solar Store Access & Onboarding Confirmation
              </h2>
              <p className="text-xs text-slate-500">
                This EPC will be granted immediate access to browse and purchase solar kits and equipment directly from the SolarKits Store.
              </p>
            </div>
            <button
              onClick={() => setStep(2)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 self-start sm:self-auto"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Edit Details
            </button>
          </div>

          {/* Store Access Configuration Pill */}
          <div className="p-5 bg-gradient-to-r from-blue-50/90 via-indigo-50/80 to-slate-50 rounded-2xl border border-blue-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20 shrink-0">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold uppercase tracking-wider">
                    Direct Solar Store Contractor
                  </span>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                    <Zap className="w-3 h-3 text-emerald-600" /> Active Store Access
                  </span>
                </div>
                <h3 className="text-base font-black text-slate-900 mt-1">
                  {formData.company_name}
                </h3>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Upon completing this onboarding step, the EPC contractor account will be immediately activated with full procurement rights. They can log in to the SolarKits Store to view live contractor pricing, configure combo kits, and place procurement orders.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-blue-200/60 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Territory Jurisdiction</span>
                <span className="font-semibold text-slate-800">{formData.district_name || '—'}, {formData.state_name || '—'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">EPC Tier</span>
                <span className="font-semibold text-slate-800">{formData.epc_type || '—'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Procurement Channel</span>
                <span className="font-semibold text-blue-700">SolarKits Direct Store</span>
              </div>
            </div>
          </div>

          {/* Store Credentials Preview Card */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
              <strong className="text-slate-800 font-bold flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-slate-600" /> Store Login Credentials Preview
              </strong>
              <span className="text-[10px] text-slate-500 font-mono">Role: EPC Contractor</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Login Email / Mobile</span>
                <span className="font-mono font-bold text-slate-800">{formData.email}</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">or {formData.mobile}</span>
              </div>
              <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Initial Password</span>
                <span className="font-mono font-bold text-blue-700">{formData.password?.trim() || 'SolarEPC@2026'}</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">Can be changed after login</span>
              </div>
            </div>
          </div>

          {/* Informational Notice */}
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3 text-xs text-amber-800">
            <Store className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Franchisee Assignment from BDE Leads</p>
              <p className="text-[11px] text-amber-700">
                This onboarding only creates the EPC account and activates their Solar Store access. Once onboarded, this contractor will appear in your <strong>BDE Leads</strong> list, where you can assign them to any local Franchisee Partner whenever you choose.
              </p>
            </div>
          </div>

          {/* Summary Table */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Contractor Trade Name:</span>
              <span className="font-bold text-slate-900">{formData.company_name}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500">GSTIN:</span>
              <span className="font-mono font-bold text-slate-900">{gstResult?.gstin || gstInput}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Contact Person:</span>
              <span className="font-semibold text-slate-800">{formData.contact_person} ({formData.mobile})</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Store Access Status:</span>
              <span className="font-bold text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Active Store Access Provisioned
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button
              onClick={() => setStep(2)}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 text-xs"
            >
              Back
            </button>
            <button
              onClick={handleCompleteOnboarding}
              disabled={onboardingLoading}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs shadow-md shadow-blue-600/20 flex items-center gap-2"
            >
              {onboardingLoading ? (
                <>
                  <RotateCw className="w-4 h-4 animate-spin" /> Onboarding & Activating Store...
                </>
              ) : (
                <>
                  Complete Onboarding & Grant Store Access <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: ONBOARDING SUCCESS */}
      {step === 4 && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center space-y-6">
          <div className="w-16 h-16 rounded-3xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto shadow-md shadow-emerald-600/10">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div className="space-y-2 max-w-lg mx-auto">
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5">
              <Zap className="w-3 h-3 text-emerald-600" /> Solar Store Access Active
            </span>
            <h2 className="text-2xl font-black text-slate-900">
              EPC Contractor Onboarded Successfully!
            </h2>
            <p className="text-xs text-slate-500">
              Contractor <strong className="text-slate-800">{formData.company_name}</strong> (GST:{' '}
              <strong className="font-mono text-slate-800">{gstResult?.gstin || gstInput}</strong>) is now registered and equipped with full Solar Store procurement access.
            </p>
          </div>

          {/* Credentials Card with 1-Click Copy */}
          <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 max-w-lg mx-auto text-xs text-left space-y-3">
            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-blue-600" /> Store Access Credentials
              </span>
              <button
                onClick={handleCopyCredentials}
                className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-lg text-[10px] flex items-center gap-1 transition"
              >
                {copiedCredentials ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" /> Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-slate-500" /> Copy Credentials
                  </>
                )}
              </button>
            </div>

            <div className="flex justify-between items-center py-1 border-b border-slate-200">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Contractor:</span>
              <span className="font-bold text-slate-900">{formData.company_name}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Login Email:</span>
              <span className="font-mono font-bold text-slate-900">{formData.email}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Store Password:</span>
              <span className="font-mono font-bold text-blue-600">{defaultPassword}</span>
            </div>
            {storeLoginUrl && (
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-400 font-bold uppercase text-[10px]">Store Login:</span>
                <a href={storeLoginUrl} target="_blank" rel="noopener noreferrer" className="font-mono font-bold text-blue-600 hover:underline text-[11px] flex items-center gap-1">
                  {storeLoginUrl} <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
            <div className="flex justify-between items-center py-1 border-b border-slate-200">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Territory:</span>
              <span className="font-semibold text-slate-900">{formData.district_name || '—'}, {formData.state_name || '—'}</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Store Access Status:</span>
              <span className="text-emerald-700 font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Active (Direct Store Access)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => setStep(5)}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
            >
              <Share2 className="w-4 h-4" /> Share Credentials with EPC <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => navigate('/epc-leads')}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow-md shadow-blue-600/20"
            >
              <Store className="w-4 h-4" /> View in BDE Leads
            </button>
            <button
              onClick={handleResetWizard}
              className="px-5 py-2.5 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-50 transition"
            >
              Onboard Another EPC
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: SHARE CREDENTIALS TEMPLATE WITH SOLARKITS LOGO */}
      {step === 5 && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-indigo-600 uppercase flex items-center gap-1">
                <Share2 className="w-3.5 h-3.5 text-indigo-600" /> Share Credentials
              </span>
              <h2 className="text-lg font-black text-slate-900">
                Send Login Credentials to EPC
              </h2>
              <p className="text-xs text-slate-500">
                Share the branded SolarKits Welcome Template with login credentials via WhatsApp, Email, or both.
              </p>
            </div>
            <button
              onClick={() => setStep(4)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 self-start sm:self-auto"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Summary
            </button>
          </div>

          {/* ── Branded SolarKits Welcome Template / Pamphlet Preview ── */}
          <div className="max-w-xl mx-auto">
            <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-lg shadow-slate-200/60">
              {/* Template Header with Logo */}
              <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-6 text-center border-b-4 border-orange-500">
                <img
                  src={logoImg}
                  alt="SolarKits"
                  className="h-10 w-auto mx-auto mb-2 object-contain"
                />
                <p className="text-slate-400 text-[11px] font-semibold tracking-wider uppercase">
                  Direct Solar Store • EPC Partner Onboarding
                </p>
              </div>

              {/* Template Body */}
              <div className="p-6 space-y-4 bg-white">
                <div className="text-center space-y-1">
                  <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase tracking-wider">
                    <Zap className="w-3 h-3 inline text-emerald-600 mr-1" /> Welcome to SolarKits
                  </span>
                  <h3 className="text-base font-black text-slate-900">
                    Your EPC Account is Active!
                  </h3>
                  <p className="text-xs text-slate-500">
                    Dear <strong className="text-slate-800">{formData.contact_person || formData.company_name}</strong>, your EPC contractor account is now live.
                  </p>
                </div>

                {/* Company Info */}
                <div className="p-3 bg-blue-50/60 border border-blue-200/80 rounded-xl grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-[9px] uppercase font-bold text-blue-800/70 block">Company</span>
                    <span className="font-bold text-slate-900">{formData.company_name}</span>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase font-bold text-blue-800/70 block">GSTIN</span>
                    <span className="font-mono font-bold text-slate-900">{gstResult?.gstin || gstInput}</span>
                  </div>
                </div>

                {/* Credentials Box */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="text-[10px] font-black text-blue-700 uppercase tracking-wider pb-1 border-b border-slate-200 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" /> Your Solar Store Login Credentials
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {storeLoginUrl && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Login Portal:</span>
                        <span className="font-mono font-bold text-blue-600 text-[11px]">{storeLoginUrl}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Email:</span>
                      <span className="font-mono font-bold text-slate-900">{formData.email}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Mobile:</span>
                      <span className="font-mono font-bold text-slate-900">{formData.mobile}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Password:</span>
                      <span className="font-mono font-black text-blue-700">{defaultPassword}</span>
                    </div>
                  </div>
                </div>

                {/* CTA Button in Template */}
                <div className="text-center pt-1">
                  <div className="inline-block bg-blue-600 text-white font-bold text-xs px-6 py-2.5 rounded-xl">
                    Login to SolarKits Store →
                  </div>
                </div>
              </div>

              {/* Template Footer */}
              <div className="bg-slate-50 border-t border-slate-200 px-6 py-3 text-center text-[10px] text-slate-400">
                © {new Date().getFullYear()} SolarKits Solar Ecosystem • Direct Solar Store
              </div>
            </div>
          </div>

          {/* ── Channel Selection & Recipient ── */}
          <div className="max-w-xl mx-auto space-y-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <Send className="w-4 h-4 text-indigo-600" /> Select Sharing Channel
              </div>

              {/* Channel Toggle */}
              <div className="flex gap-2">
                {[
                  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, color: 'emerald' },
                  { key: 'email', label: 'Email', icon: Mail, color: 'blue' },
                  { key: 'both', label: 'Both', icon: Send, color: 'indigo' },
                ].map((ch) => (
                  <button
                    key={ch.key}
                    onClick={() => setShareChannel(ch.key)}
                    className={`flex-1 px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition border ${shareChannel === ch.key
                        ? ch.color === 'emerald'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                          : ch.color === 'blue'
                            ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20'
                            : 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-600/20'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    <ch.icon className="w-4 h-4" /> {ch.label}
                  </button>
                ))}
              </div>

              {/* Recipient Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(shareChannel === 'whatsapp' || shareChannel === 'both') && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">WhatsApp / Mobile Number</label>
                    <input
                      type="tel"
                      value={shareMobile}
                      onChange={(e) => setShareMobile(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-800 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
                {(shareChannel === 'email' || shareChannel === 'both') && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={shareEmail}
                      onChange={(e) => setShareEmail(e.target.value)}
                      placeholder="contractor@email.com"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-800 font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              {/* Send Button */}
              <button
                onClick={handleShareCredentials}
                disabled={shareSending}
                className="w-full px-5 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition shadow-md shadow-indigo-600/20 flex items-center justify-center gap-2"
              >
                {shareSending ? (
                  <>
                    <RotateCw className="w-4 h-4 animate-spin" /> Sending Credentials...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" /> Send Credentials Now
                  </>
                )}
              </button>

              {/* Share Result */}
              {shareResult && (
                <div className={`p-3.5 rounded-2xl text-xs flex items-start gap-2.5 ${shareResult.success
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border border-rose-200 text-rose-700'
                  }`}>
                  {shareResult.success ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  )}
                  <div>
                    <strong className="block font-bold">{shareResult.success ? 'Sent Successfully!' : 'Delivery Issue'}</strong>
                    <span>{shareResult.message}</span>
                    {shareResult.results && (
                      <div className="mt-1.5 space-y-0.5 text-[10px]">
                        {shareResult.results.email?.attempted && (
                          <div>Email: {shareResult.results.email.sent ? '✅ Delivered' : `❌ Failed${shareResult.results.email.error ? ` — ${shareResult.results.email.error}` : ''}`}</div>
                        )}
                        {shareResult.results.whatsapp?.attempted && (
                          <div>WhatsApp: {shareResult.results.whatsapp.sent ? '✅ Delivered' : `❌ Failed${shareResult.results.whatsapp.error ? ` — ${shareResult.results.whatsapp.error}` : ''}`}</div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Manual Fallback */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={handleCopyCredentials}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-50 transition flex items-center gap-1.5"
              >
                {copiedCredentials ? <><Check className="w-3.5 h-3.5 text-emerald-600" /> Copied!</> : <><Copy className="w-3.5 h-3.5" /> Copy Credentials</>}
              </button>
              <button
                onClick={() => navigate('/epc-leads')}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition shadow-md shadow-blue-600/20 flex items-center gap-1.5"
              >
                <Store className="w-4 h-4" /> View in BDE Leads
              </button>
              <button
                onClick={handleResetWizard}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-50 transition"
              >
                Onboard Another EPC
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
