import React, { useState, useEffect } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import {
  FiMapPin,
  FiPlus,
  FiCheckCircle,
  FiAlertCircle,
  FiClock,
  FiTrash2,
  FiEdit2,
  FiStar,
  FiShield,
} from "react-icons/fi";
import { validateGstStateMatch, getStateNameFromGstCode, getGstStateCodesForState } from "@/utils/gstStateCodes";

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const EMPTY_FORM = {
  warehouse_name: "",
  country: "India",
  state_id: "",
  district_id: "",
  city: "",
  pincode: "",
  full_address: "",
  gstin: "",
  contact_person: "",
  mobile: "",
  email: "",
  is_default: false,
};

export default function EpcWarehouseManagementTab({ statesList = [] }) {
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth_slice);
  const isEpcAdmin = Boolean(user && (!user.parent_account_id || user.role === "admin" || user.role === "owner"));
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [localStates, setLocalStates] = useState(statesList);
  const [districts, setDistricts] = useState([]);
  const [districtPincodes, setDistrictPincodes] = useState([]);
  const [districtCities, setDistrictCities] = useState([]);
  const [teamUsers, setTeamUsers] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [historyModal, setHistoryModal] = useState(null);

  const loadWarehouses = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/epc/warehouses");
      if (res.data?.success) {
        setWarehouses(res.data.warehouses || []);
      }
    } catch (err) {
      if (!silent) {
        setFeedback({ type: "error", text: err.response?.data?.message || "Failed to load warehouses." });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadTeamUsers = () => {
    axiosInstance
      .get("/india/v1/shop/epc/users")
      .then((res) => {
        const list = res.data?.users || res.data?.data || [];
        setTeamUsers(Array.isArray(list) ? list : []);
      })
      .catch(() => setTeamUsers([]));
  };

  useSmartAutoRefresh(["warehouses", "epcs", "kyc", "accounts", "notifications"], () => {
    loadWarehouses(true);
    loadTeamUsers();
  });

  useEffect(() => {
    if (Array.isArray(statesList) && statesList.length > 0) {
      setLocalStates(statesList);
      return;
    }
    axiosInstance
      .get("/india/v1/geo/states?scope=all")
      .then((res) => setLocalStates(res.data?.states || res.data?.data || []))
      .catch(() => setLocalStates([]));
  }, [statesList]);

  useEffect(() => {
    loadWarehouses();
    loadTeamUsers();
  }, []);

  useEffect(() => {
    if (!form.state_id) {
      setDistricts([]);
      setDistrictPincodes([]);
      return;
    }
    axiosInstance
      .get(`/india/v1/geo/districts?state_id=${form.state_id}&scope=all`)
      .then((res) => setDistricts(res.data?.districts || res.data?.data || []))
      .catch(() => setDistricts([]));
  }, [form.state_id]);

  // Auto-fetch system pincodes & localities/cities from Location Settings when district is selected
  useEffect(() => {
    if (!form.district_id) {
      setDistrictPincodes([]);
      setDistrictCities([]);
      return;
    }
    let cancelled = false;
    axiosInstance
      .get(`/india/v1/geo/district-pincodes?district_id=${form.district_id}`)
      .then((res) => {
        if (cancelled) return;
        const rawEntries = (res.data?.pincodes || [])
          .map((p) => (typeof p === "string" ? { pincode: p, locality: "" } : { pincode: p?.pincode, locality: p?.locality || "" }))
          .filter((p) => Boolean(p.pincode));
        const uniquePins = Array.from(new Set(rawEntries.map((p) => p.pincode)));
        const distName = res.data?.district?.name || "";
        const uniqueCities = Array.from(
          new Set([distName, ...rawEntries.map((p) => p.locality).filter(Boolean)].filter(Boolean))
        );
        setDistrictPincodes(rawEntries);
        setDistrictCities(uniqueCities);
        if (uniquePins.length > 0 && !editingId) {
          setForm((prev) => ({
            ...prev,
            pincode: prev.pincode && uniquePins.includes(prev.pincode) ? prev.pincode : uniquePins[0],
          }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDistrictPincodes([]);
          setDistrictCities([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [form.district_id, editingId]);

  const selectedStateObj = localStates.find((s) => String(s._id || s.id) === String(form.state_id));
  const selectedStateName = selectedStateObj?.name || "";

  // Verified GSTIN check for the selected state (required before adding a warehouse)
  const verifiedStateGstin = (() => {
    if (!form.state_id) return "";
    const expectedCodes = getGstStateCodesForState(selectedStateName);
    const verifiedGsts = Array.isArray(user?.gstNumbers) ? user.gstNumbers : [];
    const fromUser = verifiedGsts.find((g) => {
      if (!g?.gstin) return false;
      const isVerified = !g.verification_status || ["verified_automatic", "verified_admin", "verified"].includes(g.verification_status);
      if (!isVerified) return false;
      if (g.state_id && String(g.state_id) === String(form.state_id)) return true;
      if (g.state_name && selectedStateName && g.state_name.trim().toLowerCase() === selectedStateName.trim().toLowerCase()) return true;
      return expectedCodes.includes(String(g.gstin).trim().slice(0, 2));
    });
    if (fromUser?.gstin) return String(fromUser.gstin).trim().toUpperCase();

    if (
      user?.gstin &&
      (user?.is_gstin_active || ["verified_automatic", "verified_admin"].includes(user?.gst_verification_status)) &&
      expectedCodes.includes(String(user.gstin).trim().slice(0, 2))
    ) {
      return String(user.gstin).trim().toUpperCase();
    }
    return "";
  })();

  const existingStateGstin = (() => {
    if (verifiedStateGstin) return verifiedStateGstin;
    if (!form.state_id) return "";
    const fromWh = warehouses.find(
      (w) =>
        w._id !== editingId &&
        String(w.state_id) === String(form.state_id) &&
        w.gst_verification_status !== "rejected" &&
        w.gstin
    );
    if (fromWh?.gstin) return String(fromWh.gstin).trim().toUpperCase();
    return "";
  })();

  const isStateMissingVerifiedGst = Boolean(!editingId && form.state_id && !verifiedStateGstin);

  const gstValidation = (() => {
    const clean = String(form.gstin || "").trim().toUpperCase();
    if (!clean) return { state: "empty", message: "" };
    if (clean.length >= 2 && selectedStateName) {
      const stateCheck = validateGstStateMatch(selectedStateName, clean);
      if (!stateCheck.isValid) {
        return { state: "error", message: stateCheck.message };
      }
    }
    if (existingStateGstin && clean.length === 15 && clean !== existingStateGstin) {
      return {
        state: "error",
        message: `Only 1 GSTIN is allowed per state. ${selectedStateName || "This state"} already uses ${existingStateGstin}.`,
      };
    }
    if (clean.length === 15 && !GSTIN_REGEX.test(clean)) {
      return { state: "error", message: "Invalid 15-character GSTIN format (e.g. 24AANCR4219C1ZL)." };
    }
    if (clean.length >= 2) {
      const detectedState = getStateNameFromGstCode(clean.slice(0, 2));
      if (clean.length < 15) {
        return {
          state: "info",
          message: detectedState ? `Detected GST State: ${detectedState} (${clean.slice(0, 2)}) — ${15 - clean.length} chars left` : `${15 - clean.length} chars left`,
        };
      }
      return {
        state: "valid",
        message: detectedState ? `Valid GSTIN for ${detectedState} (Code ${clean.slice(0, 2)})` : "Valid 15-character GSTIN",
      };
    }
    return { state: "info", message: "" };
  })();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (isStateMissingVerifiedGst) {
      setFeedback({
        type: "error",
        text: `To add a warehouse in ${selectedStateName || "the selected state"}, please add and verify your GSTIN for this state first.`,
      });
      return;
    }
    const cleanGstin = String(form.gstin || "").trim().toUpperCase();
    if (!cleanGstin || !GSTIN_REGEX.test(cleanGstin)) {
      setFeedback({ type: "error", text: "Please enter a valid 15-character GSTIN (e.g. 24AANCR4219C1ZL)." });
      return;
    }
    if (selectedStateName) {
      const stateCheck = validateGstStateMatch(selectedStateName, cleanGstin);
      if (!stateCheck.isValid) {
        setFeedback({ type: "error", text: stateCheck.message });
        return;
      }
    }
    if (existingStateGstin && cleanGstin !== existingStateGstin) {
      setFeedback({
        type: "error",
        text: `Only 1 GSTIN is allowed per state. ${selectedStateName || "This state"} already uses GSTIN ${existingStateGstin}.`,
      });
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, gstin: cleanGstin };
      const res = editingId
        ? await axiosInstance.put(`/india/v1/shop/epc/warehouses/${editingId}`, payload)
        : await axiosInstance.post("/india/v1/shop/epc/warehouses", payload);
      setFeedback({ type: "success", text: res.data?.message || "Warehouse saved." });
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadWarehouses(true);
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to save warehouse." });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (wh) => {
    setEditingId(wh._id);
    setForm({
      warehouse_name: wh.warehouse_name || "",
      country: wh.country || "India",
      state_id: wh.state_id || "",
      district_id: wh.district_id || "",
      city: wh.city || "",
      pincode: wh.pincode || "",
      full_address: wh.full_address || "",
      gstin: wh.gstin || "",
      contact_person: wh.contact_person || "",
      mobile: wh.mobile || "",
      email: wh.email || "",
      is_default: Boolean(wh.is_default),
    });
    setShowForm(true);
  };

  const handleSetDefault = async (id) => {
    try {
      await axiosInstance.patch(`/india/v1/shop/epc/warehouses/${id}/set-default`);
      await loadWarehouses(true);
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to set default." });
    }
  };

  const handleDelete = async (id) => {
    try {
      await axiosInstance.delete(`/india/v1/shop/epc/warehouses/${id}`);
      await loadWarehouses(true);
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to remove warehouse." });
    }
  };

  const gstBadge = (status) => {
    if (status === "verified")
      return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700"><FiCheckCircle size={11} /> Approved</span>;
    if (status === "rejected" || status === "correction_requested")
      return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700"><FiAlertCircle size={11} /> Pending (Rejected — Update &amp; Resubmit)</span>;
    return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700"><FiClock size={11} /> Pending Verification</span>;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface p-5 rounded-2xl border border-border">
        <div>
          <h2 className="text-lg font-black text-text-primary flex items-center gap-2">
            <FiMapPin className="text-primary" /> EPC Multi-State Warehouse Management
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Register warehouses across states with GST verification. Only verified &amp; active warehouses appear during state-wise checkout.
          </p>
        </div>
        {isEpcAdmin && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setForm(EMPTY_FORM);
              setShowForm(!showForm);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
          >
            <FiPlus size={14} /> {showForm ? "Close Form" : "Add Warehouse"}
          </button>
        )}
      </div>

      {feedback && (
        <div className={`p-3 rounded-xl text-xs font-semibold border ${feedback.type === "error" ? "bg-red-50 text-red-700 border-red-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"}`}>
          {feedback.text}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-surface p-5 rounded-2xl border border-border grid grid-cols-1 md:grid-cols-3 gap-3">
          {isStateMissingVerifiedGst && (
            <div className="md:col-span-3 p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <FiAlertCircle className="text-amber-600 shrink-0 mt-0.5" size={16} />
                <div>
                  <p className="font-bold">
                    Verified GSTIN Required for {selectedStateName}
                  </p>
                  <p className="mt-0.5">
                    To add a warehouse in this district/state, please add and verify your GSTIN for <strong>{selectedStateName}</strong> first.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate("/profile?tab=states")}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer shrink-0"
              >
                Add &amp; Verify State GSTIN →
              </button>
            </div>
          )}
          <input required placeholder="Warehouse Name *" value={form.warehouse_name} onChange={(e) => setForm({ ...form, warehouse_name: e.target.value })} className="px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <input placeholder="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <select
            required
            value={form.state_id}
            onChange={(e) => {
              const newStateId = e.target.value;
              const stObj = localStates.find((s) => String(s._id || s.id) === String(newStateId));
              const stName = stObj?.name || "";
              const expectedCodes = getGstStateCodesForState(stName);
              const verifiedGsts = Array.isArray(user?.gstNumbers) ? user.gstNumbers : [];
              const matchedVerifiedGst = verifiedGsts.find((g) => {
                if (!g?.gstin) return false;
                if (g.state_id && String(g.state_id) === String(newStateId)) return true;
                if (g.state_name && stName && g.state_name.trim().toLowerCase() === stName.trim().toLowerCase()) return true;
                return expectedCodes.includes(String(g.gstin).trim().slice(0, 2));
              });
              const fallbackAccGst =
                !matchedVerifiedGst &&
                user?.gstin &&
                (user?.is_gstin_active || ["verified_automatic", "verified_admin"].includes(user?.gst_verification_status)) &&
                expectedCodes.includes(String(user.gstin).trim().slice(0, 2))
                  ? String(user.gstin).trim().toUpperCase()
                  : "";
              const autoGst = matchedVerifiedGst?.gstin ? String(matchedVerifiedGst.gstin).trim().toUpperCase() : fallbackAccGst;

              setForm({
                ...form,
                state_id: newStateId,
                district_id: "",
                city: "",
                pincode: "",
                gstin: autoGst,
              });
            }}
            className="px-3 py-2 rounded-xl border border-border text-xs bg-background"
          >
            <option value="">Select State *</option>
            {localStates.map((s) => (
              <option key={s._id || s.id} value={s._id || s.id}>{s.name}</option>
            ))}
          </select>
          <select
            value={form.district_id}
            onChange={(e) => {
              const distId = e.target.value;
              const matchedDist = districts.find((d) => String(d._id || d.id) === String(distId));
              setForm((prev) => ({
                ...prev,
                district_id: distId,
                city: matchedDist?.name || prev.city,
                pincode: "",
              }));
            }}
            className="px-3 py-2 rounded-xl border border-border text-xs bg-background"
          >
            <option value="">Select District</option>
            {districts.map((d) => (
              <option key={d._id || d.id} value={d._id || d.id}>{d.name}</option>
            ))}
          </select>
          <input
            required
            list="warehouse-district-cities"
            placeholder="City / Town *"
            value={form.city}
            onChange={(e) => {
              const val = e.target.value;
              const valLower = String(val || "").trim().toLowerCase();
              const matchedDist = districts.find(
                (d) => String(d.name || "").trim().toLowerCase() === valLower
              );
              const matchedLocalityPin = districtPincodes.find(
                (p) => p.locality && p.locality.toLowerCase() === valLower
              );
              setForm((prev) => ({
                ...prev,
                city: val,
                ...(matchedDist ? { district_id: matchedDist._id || matchedDist.id } : {}),
                ...(matchedLocalityPin ? { pincode: matchedLocalityPin.pincode } : {}),
              }));
            }}
            className="px-3 py-2 rounded-xl border border-border text-xs bg-background"
          />
          {districtCities.length > 0 && (
            <datalist id="warehouse-district-cities">
              {districtCities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          )}
          <div className="space-y-1">
            <input
              required
              list="warehouse-district-pincodes"
              placeholder="PIN Code *"
              value={form.pincode}
              onChange={(e) => {
                const pinVal = e.target.value.replace(/\D/g, "").slice(0, 6);
                const matchedEntry = districtPincodes.find((p) => p.pincode === pinVal);
                setForm((prev) => ({
                  ...prev,
                  pincode: pinVal,
                  ...(matchedEntry?.locality ? { city: matchedEntry.locality } : {}),
                }));
              }}
              className="w-full px-3 py-2 rounded-xl border border-border text-xs bg-background"
            />
            {districtPincodes.length > 0 && (
              <>
                <datalist id="warehouse-district-pincodes">
                  {districtPincodes.map((entry) => (
                    <option key={entry.pincode} value={entry.pincode}>
                      {entry.locality ? `${entry.pincode} - ${entry.locality}` : entry.pincode}
                    </option>
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1 max-h-14 overflow-y-auto">
                  {districtPincodes.slice(0, 8).map((entry) => (
                    <button
                      key={entry.pincode}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          pincode: entry.pincode,
                          ...(entry.locality ? { city: entry.locality } : {}),
                        }))
                      }
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                        form.pincode === entry.pincode
                          ? "bg-primary text-white border-primary"
                          : "bg-surface text-text-secondary border-border hover:border-primary/50"
                      }`}
                    >
                      {entry.pincode}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <input required placeholder="Full Warehouse Address *" value={form.full_address} onChange={(e) => setForm({ ...form, full_address: e.target.value })} className="md:col-span-2 px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <div className="space-y-1">
            <input
              required
              maxLength={15}
              placeholder="GSTIN (15-digit) *"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15) })}
              className={`w-full px-3 py-2 rounded-xl border text-xs bg-background uppercase ${
                gstValidation.state === "error"
                  ? "border-red-500 focus:outline-red-500"
                  : gstValidation.state === "valid"
                  ? "border-emerald-500"
                  : "border-border"
              }`}
            />
            {gstValidation.message && (
              <p
                className={`text-[10px] font-semibold ${
                  gstValidation.state === "error"
                    ? "text-red-600"
                    : gstValidation.state === "valid"
                    ? "text-emerald-600"
                    : "text-text-secondary"
                }`}
              >
                {gstValidation.message}
              </p>
            )}
          </div>
          {teamUsers.length > 0 && (
            <select
              value={selectedStaffId}
              onChange={(e) => {
                const sid = e.target.value;
                setSelectedStaffId(sid);
                const staff = teamUsers.find((u) => String(u._id || u.id) === String(sid));
                if (staff) {
                  setForm((prev) => ({
                    ...prev,
                    contact_person: staff.name || prev.contact_person,
                    mobile: staff.whatsapp || staff.mobile || prev.mobile,
                    email: staff.email || prev.email,
                  }));
                }
              }}
              className="md:col-span-3 px-3 py-2 rounded-xl border border-primary/30 text-xs bg-primary/5 font-semibold"
            >
              <option value="">Assign Staff from Team (Optional — auto-fills Contact Person)</option>
              {teamUsers.map((u) => (
                <option key={u._id || u.id} value={u._id || u.id}>
                  {u.name} ({u.role || "staff"}) {u.whatsapp ? `— ${u.whatsapp}` : ""}
                </option>
              ))}
            </select>
          )}
          <input required placeholder="Contact Person *" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} className="px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <input required placeholder="Mobile Number *" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <input type="email" placeholder="Warehouse Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-xl border border-border text-xs bg-background" />
          <label className="flex items-center gap-2 text-xs font-semibold text-text-primary md:col-span-2">
            <input type="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
            Mark as Default Preferred Warehouse
          </label>
          <div className="flex justify-end gap-2">
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer">
              {saving ? "Saving..." : editingId ? "Update & Re-verify" : "Submit for Approval"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-6 text-center text-xs text-text-secondary">Loading warehouses...</div>
      ) : warehouses.length === 0 ? (
        <div className="p-6 text-center text-xs text-text-secondary bg-surface rounded-2xl border border-border">
          No warehouses registered yet. Click &ldquo;Add Warehouse&rdquo; to add your first state warehouse.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {warehouses.map((wh) => (
            <div key={wh._id} className="bg-surface p-4 rounded-2xl border border-border space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-text-primary">{wh.warehouse_name}</h3>
                    {wh.is_default && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary">
                        <FiStar size={10} /> Default
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text-secondary">{wh.state_name}{wh.district_name ? `, ${wh.district_name}` : ""} • {wh.city} - {wh.pincode}</p>
                </div>
                {gstBadge(wh.gst_verification_status)}
              </div>
              <p className="text-xs text-text-secondary">{wh.full_address}</p>
              <div className="flex flex-wrap gap-3 text-[11px] text-text-secondary pt-1">
                <span><strong>GSTIN:</strong> {wh.gstin || "Not provided"}</span>
                <span><strong>In-charge:</strong> {wh.contact_person} ({wh.mobile})</span>
                <span><strong>Status:</strong> {wh.status}</span>
              </div>
              {wh.gst_verification_remarks && (
                <p className="text-[11px] text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg">Note: {wh.gst_verification_remarks}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                {isEpcAdmin && !wh.is_default && (
                  <button type="button" onClick={() => handleSetDefault(wh._id)} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-surface-hover text-text-primary cursor-pointer">
                    Set Default
                  </button>
                )}
                {isEpcAdmin && (
                  <button type="button" onClick={() => handleEdit(wh)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-surface-hover text-text-primary cursor-pointer">
                    <FiEdit2 size={11} /> Edit
                  </button>
                )}
                <button type="button" onClick={() => setHistoryModal(wh)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-surface-hover text-primary cursor-pointer">
                  <FiShield size={11} /> GST History
                </button>
                {isEpcAdmin && (
                  <button type="button" onClick={() => handleDelete(wh._id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-red-600 hover:bg-red-50 cursor-pointer ml-auto">
                    <FiTrash2 size={11} /> Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {historyModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-surface rounded-2xl max-w-lg w-full p-5 border border-border space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-black">GST Verification History — {historyModal.warehouse_name}</h3>
              <button type="button" onClick={() => setHistoryModal(null)} className="text-xs font-bold text-text-secondary cursor-pointer">Close</button>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(historyModal.gst_verification_history || []).map((h, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-background border border-border text-xs">
                  <div className="flex justify-between font-bold">
                    <span className="uppercase">{h.status}</span>
                    <span className="text-text-secondary">{new Date(h.verified_at).toLocaleString()}</span>
                  </div>
                  <p className="text-text-secondary mt-0.5">{h.remarks}</p>
                  <p className="text-[11px] text-text-muted mt-0.5">By: {h.verified_by} • GSTIN: {h.gstin_snapshot || "—"}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
