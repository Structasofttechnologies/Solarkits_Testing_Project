import { useState, useEffect, useMemo } from "react";
import axios from "axios";
import {
  Building2,
  Users,
  MapPin,
  Plus,
  Trash2,
  Edit3,
  Copy,
  Check,
  ShieldCheck,
  Factory,
  ArrowRight,
  Save,
  X,
  Award,
  CheckCircle2
} from "lucide-react";
import OemAgreementsPanel from "./OemAgreementsPanel";

const OEM_BADGE_MAP = {
  not_oem: { label: "Own Brand Supplier", cls: "bg-white/15 text-white border-white/25" },
  agreement_pending: { label: "OEM Agreement Pending", cls: "bg-amber-400/25 text-amber-100 border-amber-300/40" },
  sent_to_supplier: { label: "Action: Sign OEM Agreement", cls: "bg-sky-400/25 text-sky-100 border-sky-300/40" },
  signed_pending_approval: { label: "Awaiting OEM Badge Approval", cls: "bg-blue-400/25 text-blue-100 border-blue-300/40" },
  confirmed_oem: { label: "Confirmed OEM Partner", cls: "bg-emerald-400/25 text-emerald-100 border-emerald-300/40" },
  rejected: { label: "Agreement Rejected", cls: "bg-rose-400/25 text-rose-100 border-rose-300/40" }
};

export default function ProfileFactoryPanel({
  profile,
  factories,
  setFactories,
  staff,
  agreements,
  rates = [],
  myProducts = {},
  rootApi,
  portalApi,
  authHeaders,
  notify,
  onReload,
  initialSubTab = "overview"
}) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [copiedGst, setCopiedGst] = useState(false);

  // Factory CRUD state
  const [facForm, setFacForm] = useState({ label: "Main Factory", address: "", city: "", state: "", pincode: "", contact_phone: "" });
  const [editingFacIdx, setEditingFacIdx] = useState(null);

  // Staff CRUD state
  const [staffForm, setStaffForm] = useState({ name: "", phone: "", email: "", role: "dispatch_manager", warehouse_id: "", passcode: "" });
  const [editingStaffId, setEditingStaffId] = useState(null);

  useEffect(() => { setSubTab(initialSubTab); }, [initialSubTab]);

  const initials = (profile?.company_name || "SP").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");
  const oemMeta = OEM_BADGE_MAP[profile?.oem_partner_status || "not_oem"] || OEM_BADGE_MAP.not_oem;
  const warehouses = profile?.assigned_warehouses || [];

  // Dynamic Profile Completion % (strictly live data, zero static numbers)
  const completion = useMemo(() => {
    const steps = [
      { key: "gst", label: "GSTIN Verified", done: Boolean(profile?.gst_number), target: "overview" },
      { key: "pan", label: "PAN Added", done: Boolean(profile?.pan_number), target: "overview" },
      { key: "wh", label: "Delivery Warehouse Assigned", done: warehouses.length > 0, target: "warehouses" },
      { key: "fac", label: "Add Factory Address", done: factories.length > 0, target: "factories" },
      { key: "staff", label: "Add Team / Staff Member", done: staff.length > 0, target: "staff" },
      { key: "skus", label: "Select Assigned SKUs", done: (myProducts.skus || []).some((s) => s.is_selected), target: "overview" },
      { key: "rates", label: "Submit SKU Rates", done: rates.length > 0, target: "overview" }
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const pct = Math.round((doneCount / steps.length) * 100);
    return { steps, doneCount, total: steps.length, pct, pending: steps.filter((s) => !s.done) };
  }, [profile, warehouses.length, factories.length, staff.length, myProducts.skus, rates.length]);

  const copyGst = () => {
    if (!profile?.gst_number) return;
    navigator.clipboard?.writeText(profile.gst_number);
    setCopiedGst(true);
    setTimeout(() => setCopiedGst(false), 1800);
  };

  const persistFactories = async (next) => {
    await axios.put(`${portalApi}/v4/profile/factories`, { factory_addresses: next }, { headers: authHeaders() });
    setFactories(next);
    onReload?.({ silent: true });
  };

  const handleSaveFactory = async (e) => {
    e.preventDefault();
    try {
      const next = editingFacIdx !== null
        ? factories.map((f, i) => (i === editingFacIdx ? facForm : f))
        : [...factories, facForm];
      await persistFactories(next);
      setFacForm({ label: "Manufacturing Unit", address: "", city: "", state: "", pincode: "", contact_phone: "" });
      setEditingFacIdx(null);
      notify(editingFacIdx !== null ? "Factory updated" : "Factory address added");
    } catch {
      notify("Failed to save factory address", "error");
    }
  };

  const handleDeleteFactory = async (idx) => {
    try {
      const next = factories.filter((_, i) => i !== idx);
      await persistFactories(next);
      notify("Factory address removed");
    } catch {
      notify("Failed to delete factory", "error");
    }
  };

  const handleSaveStaff = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...staffForm, warehouse_id: staffForm.warehouse_id || null };
      if (editingStaffId) {
        await axios.patch(`${portalApi}/staff/${editingStaffId}`, payload, { headers: authHeaders() });
        notify("Staff member updated");
      } else {
        await axios.post(`${portalApi}/staff`, payload, { headers: authHeaders() });
        notify("Staff member added");
      }
      setStaffForm({ name: "", phone: "", email: "", role: "dispatch_manager", warehouse_id: "", passcode: "" });
      setEditingStaffId(null);
      onReload?.({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save staff member", "error");
    }
  };

  const handleDeleteStaff = async (id) => {
    try {
      await axios.delete(`${portalApi}/staff/${id}`, { headers: authHeaders() });
      notify("Staff member removed");
      onReload?.({ silent: true });
    } catch {
      notify("Failed to remove staff member", "error");
    }
  };

  const pendingSignCount = agreements.filter((a) => ["sent_to_supplier", "revision_requested"].includes(a.status)).length;

  return (
    <div className="space-y-4">
      {/* EPC/BDE-Exact Deep Navy Gradient Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1e3a8a] via-[#172f66] to-[#0f172a] p-6 text-white shadow-lg">
        <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-amber-400/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 space-y-5">
          {/* Top Row: Avatar + Company + Badges + Gold CTA buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center text-xl font-black shadow-md shrink-0">
                {initials}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-black tracking-tight uppercase">{profile?.company_name || "Supplier Account"}</h2>
                  <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold inline-flex items-center gap-1 ${oemMeta.cls}`}>
                    {profile?.oem_partner_status === "confirmed_oem" ? <Award className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                    {oemMeta.label}
                  </span>
                </div>
                <p className="text-xs text-slate-200">
                  {profile?.brand_name ? `${profile.brand_name} · ` : ""}{profile?.email} · {profile?.phone}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setSubTab("factories")}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-sm cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" /> Add Factory Unit
              </button>
              <button
                type="button"
                onClick={() => setSubTab("staff")}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold cursor-pointer transition"
              >
                <Users className="w-3.5 h-3.5" /> Manage Staff
              </button>
            </div>
          </div>

          {/* 4 Frosted-Glass Metric Cards (exact EPC screenshot 4 layout) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button type="button" onClick={() => setSubTab("factories")} className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 transition cursor-pointer">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-200">
                <span>Total Factories</span><Factory className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <p className="text-2xl font-black mt-1">{factories.length}</p>
              <p className="text-[10px] text-slate-300 mt-0.5">Manufacturing units</p>
            </button>
            <button type="button" onClick={() => setSubTab("warehouses")} className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 transition cursor-pointer">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-200">
                <span>Assigned Warehouses</span><MapPin className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <p className="text-2xl font-black mt-1">{warehouses.length}</p>
              <p className="text-[10px] text-slate-300 mt-0.5">Admin-assigned delivery points</p>
            </button>
            <button type="button" onClick={() => setSubTab("agreements")} className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 transition cursor-pointer">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-200">
                <span>OEM Agreements</span><ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <p className="text-2xl font-black mt-1">{agreements.length}</p>
              <p className="text-[10px] text-amber-200 mt-0.5 font-semibold">
                {pendingSignCount > 0 ? `${pendingSignCount} pending sign →` : `${profile?.assigned_sku_count ?? 0} assigned SKUs`}
              </p>
            </button>
            <button type="button" onClick={() => setSubTab("staff")} className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 transition cursor-pointer">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-200">
                <span>Sub-User Logins</span><Users className="w-3.5 h-3.5 text-emerald-300" />
              </div>
              <p className="text-2xl font-black mt-1">{staff.length}</p>
              <p className="text-[10px] font-bold text-emerald-300 mt-0.5 inline-flex items-center gap-0.5">
                Manage Team <ArrowRight className="w-2.5 h-2.5" />
              </p>
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Profile Completion Bar (matches Screenshot 4) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black uppercase">
              Profile Completion: {completion.pct}% ({100 - completion.pct}% Left)
            </span>
            <span className="text-slate-500 font-semibold">({completion.doneCount} / {completion.total} Steps Done)</span>
          </div>
        </div>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-[#1e3a8a] to-emerald-500 transition-all" style={{ width: `${completion.pct}%` }} />
        </div>
        {completion.pending.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="text-slate-400 font-bold">Pending steps:</span>
            {completion.pending.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setSubTab(p.target)}
                className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                {p.label} →
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Numbered Navy Pill Sub-Tabs (matches Screenshot 4) */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        {[
          { id: "overview", num: "1", label: "Overview & GST", count: 1, icon: Building2 },
          { id: "factories", num: "2", label: "Manufacturing Factories", count: factories.length, icon: Factory },
          { id: "staff", num: "3", label: "Team & Staff", count: staff.length, icon: Users },
          { id: "warehouses", num: "4", label: "Assigned Warehouses", count: warehouses.length, icon: MapPin },
          { id: "agreements", num: "5", label: "OEM Agreements", count: agreements.length, icon: ShieldCheck }
        ].map(({ id, num, label, count, icon: Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                active ? "bg-[#1e3a8a] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{num}. {label}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${active ? "bg-white/20 text-white" : "bg-slate-200 text-slate-600"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 1. Overview & GST */}
      {subTab === "overview" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-black text-slate-900">Registered Company &amp; GST Details</h3>
              <p className="text-[11px] text-slate-500">Onboarding identity provisioned by SOLARKITS Admin.</p>
            </div>
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border ${
              profile?.oem_partner_status === "confirmed_oem" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"
            }`}>
              {oemMeta.label}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-slate-400">Primary GSTIN</span>
                <button type="button" onClick={copyGst} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1e3a8a] hover:underline cursor-pointer">
                  {copiedGst ? <><Check className="w-3 h-3 text-emerald-600" /> Copied</> : <><Copy className="w-3 h-3" /> Copy</>}
                </button>
              </div>
              <p className="font-mono text-sm font-black text-slate-900">{profile?.gst_number || "—"}</p>
              <p className="text-[11px] text-slate-500">PAN: <span className="font-mono font-bold text-slate-700">{profile?.pan_number || "—"}</span></p>
            </div>
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-400">Account &amp; Orders</span>
              <p className="font-black text-slate-900 text-sm">{profile?.company_name || "—"}</p>
              <p className="text-[11px] text-slate-600">Allowed Orders: <strong className="uppercase">{(profile?.allowed_order_types || ["loose"]).join(", ")}</strong></p>
            </div>
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-400">Assigned Kits &amp; Products</span>
              <p className="font-bold text-slate-800">{(profile?.assigned_combo_kit_names || []).join(", ") || "—"}</p>
              <p className="text-[11px] text-slate-500">{(profile?.assigned_template_names || []).join(", ") || "No categories assigned"}</p>
            </div>
          </div>
        </div>
      )}

      {/* 2. Manufacturing Factories Full CRUD */}
      {subTab === "factories" && (
        <div className="space-y-4">
          <form onSubmit={handleSaveFactory} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xs text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">{editingFacIdx !== null ? "Edit Factory Unit" : "Add Manufacturing Factory"}</h3>
              {editingFacIdx !== null && (
                <button type="button" onClick={() => { setEditingFacIdx(null); setFacForm({ label: "Main Factory", address: "", city: "", state: "", pincode: "", contact_phone: "" }); }} className="text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer font-bold"><X className="w-3.5 h-3.5" /> Cancel</button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Factory Label (e.g. Unit 1) *" value={facForm.label} onChange={(e) => setFacForm({ ...facForm, label: e.target.value })} />
              <input required className="px-3 py-2 border border-slate-200 rounded-xl lg:col-span-2" placeholder="Full Street / Industrial Area Address *" value={facForm.address} onChange={(e) => setFacForm({ ...facForm, address: e.target.value })} />
              <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="City *" value={facForm.city} onChange={(e) => setFacForm({ ...facForm, city: e.target.value })} />
              <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="State *" value={facForm.state} onChange={(e) => setFacForm({ ...facForm, state: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Pincode *" value={facForm.pincode} onChange={(e) => setFacForm({ ...facForm, pincode: e.target.value })} />
                <input className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Phone" value={facForm.contact_phone} onChange={(e) => setFacForm({ ...facForm, contact_phone: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white font-bold cursor-pointer">
                <Save className="w-3.5 h-3.5" /> {editingFacIdx !== null ? "Update Factory" : "Save Factory"}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {factories.length === 0 ? (
              <div className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-400">No manufacturing units added yet.</div>
            ) : factories.map((f, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-black text-slate-900 flex items-center gap-1.5"><Factory className="w-3.5 h-3.5 text-[#1e3a8a]" /> {f.label}</p>
                  <p className="text-slate-600">{f.address}</p>
                  <p className="text-slate-500 font-semibold">{f.city}{f.state ? `, ${f.state}` : ""}{f.pincode ? ` — ${f.pincode}` : ""}</p>
                  {f.contact_phone && <p className="text-[11px] font-mono text-slate-400">{f.contact_phone}</p>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => { setEditingFacIdx(i); setFacForm({ label: f.label || "", address: f.address || "", city: f.city || "", state: f.state || "", pincode: f.pincode || "", contact_phone: f.contact_phone || "" }); }} className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"><Edit3 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => handleDeleteFactory(i)} className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Team & Staff CRUD */}
      {subTab === "staff" && (
        <div className="space-y-4">
          <form onSubmit={handleSaveStaff} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xs text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">{editingStaffId ? "Edit Staff Member" : "Add Team / Staff Member"}</h3>
              {editingStaffId && (
                <button type="button" onClick={() => { setEditingStaffId(null); setStaffForm({ name: "", phone: "", email: "", role: "dispatch_manager", warehouse_id: "", passcode: "" }); }} className="text-slate-500 font-bold inline-flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Cancel</button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Full Name *" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} />
              <input required className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Mobile *" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} />
              <input type="email" className="px-3 py-2 border border-slate-200 rounded-xl" placeholder="Email (optional)" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
              <select className="px-3 py-2 border border-slate-200 rounded-xl font-semibold" value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}>
                <option value="supplier_admin">Supplier Admin</option>
                <option value="accounts_manager">Accounts Manager</option>
                <option value="dispatch_manager">Dispatch Manager</option>
                <option value="service_manager">Service Manager</option>
                <option value="director">Director</option>
              </select>
              <select className="px-3 py-2 border border-slate-200 rounded-xl font-semibold" value={staffForm.warehouse_id} onChange={(e) => setStaffForm({ ...staffForm, warehouse_id: e.target.value })}>
                <option value="">All Assigned Warehouses</option>
                {warehouses.map((w) => <option key={w.warehouse_id} value={String(w.warehouse_id)}>{w.name}</option>)}
              </select>
              <input type="password" className="px-3 py-2 border border-slate-200 rounded-xl" placeholder={editingStaffId ? "New PIN (optional)" : "Login PIN (4+ chars)"} value={staffForm.passcode || ""} onChange={(e) => setStaffForm({ ...staffForm, passcode: e.target.value })} />
            </div>
            <div className="flex justify-end">
              <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a8a] hover:bg-[#172f66] text-white font-bold cursor-pointer">
                <Save className="w-3.5 h-3.5" /> {editingStaffId ? "Update Staff" : "Add Staff"}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b">
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Mobile / Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Warehouse Scope</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {staff.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No team members added yet.</td></tr>
                ) : staff.map((st) => (
                  <tr key={st._id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-bold text-slate-900">{st.name}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{st.phone}{st.email ? ` · ${st.email}` : ""}</td>
                    <td className="px-4 py-3 uppercase font-bold text-[#1e3a8a] text-[10px]">{String(st.role || "").replace("_", " ")}</td>
                    <td className="px-4 py-3 text-slate-600">{st.warehouse_name || "All Warehouses"}</td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => { setEditingStaffId(st._id); setStaffForm({ name: st.name || "", phone: st.phone || "", email: st.email || "", role: st.role || "dispatch_manager", warehouse_id: st.warehouse_id ? String(st.warehouse_id) : "", passcode: "" }); }} className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleDeleteStaff(st._id)} className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Assigned Warehouses */}
      {subTab === "warehouses" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {warehouses.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-400">No delivery warehouses assigned yet by SOLARKITS Admin.</div>
          ) : warehouses.map((w) => (
            <div key={w.warehouse_id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex items-center gap-3 text-xs">
              <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[#1e3a8a] shrink-0"><MapPin className="w-5 h-5" /></div>
              <div>
                <p className="font-black text-slate-900">{w.name}</p>
                <p className="text-[11px] text-slate-500">{w.state_name || "Assigned Delivery Location"}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5. Full Multi-PDF OEM Agreements inside Profile (NO duplicate sidebar tab!) */}
      {subTab === "agreements" && (
        <OemAgreementsPanel
          agreements={agreements}
          rootApi={rootApi}
          portalApi={portalApi}
          authHeaders={authHeaders}
          notify={notify}
          onReload={onReload}
          profile={profile}
        />
      )}
    </div>
  );
}
