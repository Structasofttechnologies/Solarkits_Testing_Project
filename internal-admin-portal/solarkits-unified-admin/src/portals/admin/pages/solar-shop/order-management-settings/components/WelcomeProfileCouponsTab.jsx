import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useDispatch } from "react-redux";
import axios from "axios";
import {
  FaCheckCircle, FaPlus, FaSave, FaUserCheck, FaGift, FaEdit, FaTrash, FaSearch
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import Loader from "@/components/Loader";
import ToggleButton from "@/components/ToggleButton";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL;
const MODULE_UNIQUE_ID = "ADM_ORDER_SETTINGS";

export default function WelcomeProfileCouponsTab({
  stateFilterIds = [],
  clusterFilter = "",
  districtFilter = "",
  onCreateWelcomeOffer,
  onEditOffer,
  onDeleteOffer,
  refreshTrigger = 0
}) {
  const dispatch = useDispatch();
  const [steps, setSteps] = useState([]);
  const [welcomeCoupons, setWelcomeCoupons] = useState([]);
  const [epcStatuses, setEpcStatuses] = useState([]);
  const [epcSummary, setEpcSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingSteps, setSavingSteps] = useState(false);
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [addingQuestion, setAddingQuestion] = useState(false);
  const [newQuestion, setNewQuestion] = useState({
    title: "",
    description: "",
    question_type: "text",
    field_category: "business",
    completion_weight: 1,
    optionsText: "",
    is_required: true
  });
  const [epcSearch, setEpcSearch] = useState("");
  const [epcStatusFilter, setEpcStatusFilter] = useState("all");

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const epcParams = new URLSearchParams({ unique_id: MODULE_UNIQUE_ID, req_for: "view" });
      if (stateFilterIds.length > 0) epcParams.set("state_ids", stateFilterIds.join(","));
      if (clusterFilter && clusterFilter !== "ALL") epcParams.set("cluster_id", clusterFilter);
      if (districtFilter && districtFilter !== "ALL") epcParams.set("district_id", districtFilter);

      const [stepsRes, offersRes, epcRes] = await Promise.all([
        axios.get(`${API_URL}/solarshop/offers/profile-steps?unique_id=${MODULE_UNIQUE_ID}&req_for=view`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/solarshop/offers?offer_type=profile_completion_coupon&unique_id=${MODULE_UNIQUE_ID}&req_for=view`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/solarshop/offers/welcome-epc-status?${epcParams.toString()}`, { headers: authHeaderObj() })
      ]);
      setSteps(stepsRes.data?.data || []);
      setWelcomeCoupons(offersRes.data?.data || []);
      setEpcStatuses(epcRes.data?.data || []);
      setEpcSummary(epcRes.data?.summary || null);
    } catch (err) {
      console.error("Error loading profile completion coupon data:", err);
      if (!silent) {
        dispatch(setAlert({ type: "error", message: "Failed to load profile completion coupon & steps." }));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dispatch, stateFilterIds.join(","), clusterFilter, districtFilter]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      fetchAll(true);
    }
  }, [refreshTrigger, fetchAll]);

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    if (!newQuestion.title.trim()) {
      dispatch(setAlert({ type: "warning", message: "Please enter a question title." }));
      return;
    }
    const options = newQuestion.optionsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (["single_select", "multi_select"].includes(newQuestion.question_type) && options.length === 0) {
      dispatch(setAlert({ type: "warning", message: "Please enter comma-separated options for select questions." }));
      return;
    }
    setAddingQuestion(true);
    try {
      const res = await axios.post(
        `${API_URL}/solarshop/offers/profile-steps/question?unique_id=${MODULE_UNIQUE_ID}&req_for=edit`,
        {
          title: newQuestion.title.trim(),
          description: newQuestion.description.trim(),
          question_type: newQuestion.question_type,
          field_category: newQuestion.field_category || "business",
          completion_weight: Math.max(0, Number(newQuestion.completion_weight ?? 1)),
          options,
          is_required: newQuestion.is_required,
          is_active: true
        },
        { headers: authHeaderObj() }
      );
      setSteps(res.data?.data || []);
      setNewQuestion({ title: "", description: "", question_type: "text", field_category: "business", completion_weight: 1, optionsText: "", is_required: true });
      setShowAddQuestion(false);
      dispatch(setAlert({ type: "success", message: "Profile completion question added." }));
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to add question." }));
    } finally {
      setAddingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (stepKey) => {
    try {
      const res = await axios.delete(
        `${API_URL}/solarshop/offers/profile-steps/question/${encodeURIComponent(stepKey)}?unique_id=${MODULE_UNIQUE_ID}&req_for=edit`,
        { headers: authHeaderObj() }
      );
      setSteps(res.data?.data || []);
      dispatch(setAlert({ type: "success", message: "Custom question removed." }));
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to delete question." }));
    }
  };

  const weightSaveTimersRef = useRef({});

  const persistSingleStepField = useCallback(async (stepKey, payload) => {
    try {
      await axios.put(
        `${API_URL}/solarshop/offers/profile-steps/question/${encodeURIComponent(stepKey)}?unique_id=${MODULE_UNIQUE_ID}&req_for=edit`,
        payload,
        { headers: authHeaderObj() }
      );
    } catch (err) {
      console.error("Error auto-saving profile step field:", err);
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save step change." }));
    }
  }, [dispatch]);

  const handleStepToggle = (stepKey, field, value) => {
    setSteps((prev) =>
      prev.map((s) => (s.step_key === stepKey ? { ...s, [field]: value } : s))
    );
    if (field === "completion_weight") {
      if (weightSaveTimersRef.current[stepKey]) {
        clearTimeout(weightSaveTimersRef.current[stepKey]);
      }
      weightSaveTimersRef.current[stepKey] = setTimeout(() => {
        persistSingleStepField(stepKey, { completion_weight: value });
      }, 500);
    } else {
      persistSingleStepField(stepKey, { [field]: value });
    }
  };

  const handleSaveSteps = async () => {
    setSavingSteps(true);
    try {
      const res = await axios.put(
        `${API_URL}/solarshop/offers/profile-steps?unique_id=${MODULE_UNIQUE_ID}&req_for=edit`,
        { steps },
        { headers: authHeaderObj() }
      );
      setSteps(res.data?.data || steps);
      dispatch(setAlert({ type: "success", message: "9-Step Profile Completion rules saved!" }));
      fetchAll(true);
    } catch (err) {
      console.error("Error saving profile steps:", err);
      dispatch(setAlert({ type: "error", message: "Failed to save profile completion steps." }));
    } finally {
      setSavingSteps(false);
    }
  };

  const filteredEpcs = useMemo(() => {
    const q = epcSearch.trim().toLowerCase();
    return (epcStatuses || []).filter((epc) => {
      if (q) {
        const hay = `${epc.name || ""} ${epc.email || ""} ${epc.whatsapp || ""} ${epc.gstin || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (epcStatusFilter === "eligible") {
        return epc.welcome_status === "unlocked";
      }
      if (epcStatusFilter === "applied") {
        return epc.welcome_status === "applied";
      }
      if (epcStatusFilter === "incomplete") {
        return epc.welcome_status === "incomplete";
      }
      if (epcStatusFilter === "claimed") {
        return epc.welcome_status === "claimed";
      }
      return true;
    });
  }, [epcStatuses, epcSearch, epcStatusFilter]);

  const welcomeKpis = useMemo(() => ({
    total: epcStatuses.length,
    incomplete: epcStatuses.filter((e) => e.welcome_status === "incomplete").length,
    unlocked: epcStatuses.filter((e) => e.welcome_status === "unlocked").length,
    applied: epcStatuses.filter((e) => e.welcome_status === "applied").length,
    claimed: epcStatuses.filter((e) => e.welcome_status === "claimed").length
  }), [epcStatuses]);

  const stepCountsMap = useMemo(() => {
    const map = {};
    steps.forEach((s) => {
      map[s.step_key] = { completed: 0, pending: 0 };
    });
    epcStatuses.forEach((epc) => {
      (epc.steps_status || []).forEach((st) => {
        if (!map[st.step_key]) map[st.step_key] = { completed: 0, pending: 0 };
        if (st.completed) map[st.step_key].completed += 1;
        else map[st.step_key].pending += 1;
      });
    });
    return map;
  }, [steps, epcStatuses]);

  if (loading && steps.length === 0) {
    return <Loader text="Loading Welcome Coupons & 9-Step Profile Configuration..." />;
  }

  return (
    <div className="space-y-6">
      {/* Welcome KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: "Total EPCs", val: epcSummary?.total_epcs ?? welcomeKpis.total, tone: "text-primary" },
          { label: "Completed", val: epcSummary?.completed_profiles ?? welcomeKpis.unlocked, tone: "text-emerald-600" },
          { label: "In Progress", val: epcSummary?.in_progress_profiles ?? welcomeKpis.incomplete, tone: "text-amber-600" },
          { label: "Pending Verify", val: epcSummary?.pending_verification_profiles ?? 0, tone: "text-orange-600" },
          { label: "Avg Completion", val: `${epcSummary?.avg_completion_percent ?? 0}%`, tone: "text-indigo-600" },
          { label: "Offer Eligible", val: epcSummary?.eligible_for_offer_count ?? welcomeKpis.unlocked, tone: "text-blue-600" },
          { label: "Coupons Gen", val: epcSummary?.coupons_generated ?? 0, tone: "text-purple-600" },
          { label: "Redeemed", val: epcSummary?.coupons_redeemed ?? welcomeKpis.claimed, tone: "text-emerald-700" }
        ].map((card) => (
          <div key={card.label} className="bg-surface p-3.5 rounded-xl border border-border shadow-xs">
            <div className="text-[10px] font-bold text-text-secondary uppercase truncate">{card.label}</div>
            <div className={`text-xl font-black mt-1 ${card.tone}`}>{card.val}</div>
          </div>
        ))}
      </div>

      {/* Top: Welcome Coupons List */}
      <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-text-primary flex items-center gap-2">
              <FaGift className="text-primary" />
              Profile Completion Coupons ({welcomeCoupons.length})
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              First-order coupons automatically unlocked once an EPC completes all required profile steps &amp; Admin questions.
            </p>
          </div>
          <Button variant="primary" leftIcon={<FaPlus />} onClick={onCreateWelcomeOffer}>
            Create Profile Completion Coupon
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-surface-hover border-b border-border text-xs font-bold text-text-secondary uppercase">
                <th className="px-5 py-3">Offer &amp; Code</th>
                <th className="px-5 py-3">Applicable Kit(s)</th>
                <th className="px-5 py-3">Discount</th>
                <th className="px-5 py-3">Validity</th>
                <th className="px-5 py-3">Used</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {welcomeCoupons.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-5 text-text-secondary text-xs">
                    No Profile Completion Coupons configured yet. Click &quot;Create Profile Completion Coupon&quot; to add one.
                  </td>
                </tr>
              ) : (
                welcomeCoupons.map((o) => (
                  <tr key={o._id} className="hover:bg-surface-hover/50">
                    <td className="px-5 py-3">
                      <div className="font-bold text-text-primary">{o.offer_name}</div>
                      {o.coupon_code && (
                        <span className="inline-block mt-1 px-2 py-0.5 text-xs font-mono font-bold bg-primary-soft text-primary rounded border border-primary/20">
                          {o.coupon_code}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      {(o.target_kits || []).length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {o.target_kits.map((k) => (
                            <span key={k._id} className="px-2 py-0.5 rounded bg-surface-hover border border-border text-[11px] font-medium">
                              {k.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-text-muted italic">All Kits Eligible</span>
                      )}
                    </td>
                    <td className="px-5 py-3 font-semibold">
                      {o.discount_type === "percent" ? `${o.discount_value}%` : `₹${o.discount_value}`} OFF
                    </td>
                    <td className="px-5 py-3 text-xs text-text-secondary">
                      {o.start_date ? new Date(o.start_date).toLocaleDateString() : "—"} → {o.end_date ? new Date(o.end_date).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-5 py-3">{o.total_used_count || 0} / {o.total_usage_limit || "∞"}</td>
                    <td className="px-5 py-3">
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                        o.effective_status === "active"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}>
                        {o.effective_status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => onEditOffer(o)} className="p-2 text-text-secondary hover:text-primary cursor-pointer">
                          <FaEdit size={14} />
                        </button>
                        <button onClick={() => onDeleteOffer(o._id)} className="p-2 text-text-secondary hover:text-danger cursor-pointer">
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

      {/* Main Split Layout: LEFT = 9-Step Checklist | RIGHT = Live EPC Completion List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT (5 cols): Required Profile Completion Steps */}
        <div className="lg:col-span-5 bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-text-primary flex items-center gap-2">
                <FaUserCheck className="text-primary" />
                Required Steps &amp; Questions ({steps.filter((s) => s.is_required && s.is_active).length} Mandatory / {steps.length} Total)
              </h3>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Configure profile steps &amp; add custom questions an EPC must answer to unlock Profile Completion Coupons.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<FaPlus />}
                onClick={() => setShowAddQuestion((p) => !p)}
              >
                {showAddQuestion ? "Close" : "Add Question"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<FaSave />}
                loading={savingSteps}
                onClick={handleSaveSteps}
              >
                Save Steps
              </Button>
            </div>
          </div>

          {showAddQuestion && (
            <form onSubmit={handleAddQuestion} className="p-4 border-b border-border bg-surface-hover/50 space-y-3">
              <div className="text-xs font-bold text-text-primary">Add Custom Profile Question</div>
              <input
                type="text"
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                placeholder="Question title (e.g., How many kW do you install monthly?)"
                value={newQuestion.title}
                onChange={(e) => setNewQuestion((p) => ({ ...p, title: e.target.value }))}
                required
              />
              <input
                type="text"
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                placeholder="Helper description (optional)"
                value={newQuestion.description}
                onChange={(e) => setNewQuestion((p) => ({ ...p, description: e.target.value }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  className="px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                  value={newQuestion.question_type}
                  onChange={(e) => setNewQuestion((p) => ({ ...p, question_type: e.target.value }))}
                >
                  <option value="text">Short Text</option>
                  <option value="textarea">Long Text</option>
                  <option value="number">Number</option>
                  <option value="yes_no">Yes / No</option>
                  <option value="single_select">Single Select (Dropdown)</option>
                  <option value="multi_select">Multi Select (Checkboxes)</option>
                  <option value="date">Date</option>
                  <option value="file_upload">File / Document Upload</option>
                  <option value="location">Location</option>
                </select>
                <div className="flex items-center gap-2">
                  <select
                    className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                    value={newQuestion.field_category}
                    onChange={(e) => setNewQuestion((p) => ({ ...p, field_category: e.target.value }))}
                  >
                    <option value="company">Company</option>
                    <option value="contact">Contact</option>
                    <option value="business">Business</option>
                    <option value="location">Location</option>
                    <option value="documents">Documents</option>
                    <option value="preferences">Preferences</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    className="w-16 px-2 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                    title="Completion Weight"
                    value={newQuestion.completion_weight}
                    onChange={(e) => setNewQuestion((p) => ({ ...p, completion_weight: e.target.value }))}
                  />
                </div>
                <label className="col-span-2 flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newQuestion.is_required}
                    onChange={(e) => setNewQuestion((p) => ({ ...p, is_required: e.target.checked }))}
                  />
                  <span>Mandatory</span>
                </label>
              </div>
              {["single_select", "multi_select"].includes(newQuestion.question_type) && (
                <input
                  type="text"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                  placeholder="Options (comma-separated, e.g. Residential, Commercial, Industrial)"
                  value={newQuestion.optionsText}
                  onChange={(e) => setNewQuestion((p) => ({ ...p, optionsText: e.target.value }))}
                  required
                />
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddQuestion(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={addingQuestion}>
                  Save Question
                </Button>
              </div>
            </form>
          )}

          <div className="divide-y divide-border max-h-[680px] overflow-y-auto">
            {steps.map((step) => (
              <div
                key={step.step_key}
                className={`p-3.5 transition ${
                  step.is_active ? "bg-surface" : "bg-surface-hover/50 opacity-60"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-primary text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {step.step_number}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-xs text-text-primary">{step.title}</h4>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        step.is_required
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                      }`}>
                        {step.is_required ? "Required" : "Optional"}
                      </span>
                    </div>
                    <p className="text-[11px] text-text-secondary mt-1 leading-relaxed">{step.description}</p>
                    {stepCountsMap[step.step_key] && (
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] font-semibold">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {stepCountsMap[step.step_key].completed} Completed
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                          {stepCountsMap[step.step_key].pending} Pending
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-4 mt-2 pt-2 border-t border-border/50">
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-text-primary cursor-pointer">
                        <ToggleButton
                          checked={Boolean(step.is_required)}
                          onChange={(val) => handleStepToggle(step.step_key, "is_required", val)}
                        />
                        Required
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-text-primary cursor-pointer">
                        <ToggleButton
                          checked={Boolean(step.is_active)}
                          onChange={(val) => handleStepToggle(step.step_key, "is_active", val)}
                        />
                        Active
                      </label>
                      <label className="flex items-center gap-1 text-[11px] font-medium text-text-secondary">
                        Wt:
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={step.completion_weight ?? 1}
                          onChange={(e) => handleStepToggle(step.step_key, "completion_weight", Number(e.target.value) || 0)}
                          className="w-12 px-1.5 py-0.5 text-[11px] rounded border border-border bg-surface text-text-primary"
                        />
                      </label>
                      {step.is_custom_question && (
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(step.step_key)}
                          className="ml-auto text-[11px] text-danger hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FaTrash size={11} /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT (7 cols): Live EPC Profile Completion & Eligibility List */}
        <div className="lg:col-span-7 bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-text-primary">
                All EPCs Profile Status ({filteredEpcs.length})
              </h3>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Live progress evaluated from EPC accounts, GSTIN, offices &amp; preferences.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <FaSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted text-[11px]" />
                <input
                  type="text"
                  value={epcSearch}
                  onChange={(e) => setEpcSearch(e.target.value)}
                  placeholder="Search EPC, phone, GSTIN..."
                  className="pl-7 pr-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary focus:outline-none focus:border-primary w-48"
                />
              </div>
              <select
                value={epcStatusFilter}
                onChange={(e) => setEpcStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary focus:outline-none focus:border-primary"
              >
                <option value="all">All EPCs</option>
                <option value="eligible">Unlocked &amp; Eligible</option>
                <option value="applied">Applied by EPC</option>
                <option value="incomplete">Incomplete Profile</option>
                <option value="claimed">Order Placed / Claimed</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[680px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-surface-hover z-10">
                <tr className="border-b border-border font-bold text-text-secondary uppercase">
                  <th className="px-4 py-3">EPC</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Missing Required Steps</th>
                  <th className="px-4 py-3">Welcome Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredEpcs.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="text-center py-8 text-text-secondary">
                      No EPC accounts match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredEpcs.map((epc) => (
                    <tr key={epc.epc_id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-text-primary">{epc.name}</span>
                          {epc.location_category && (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              epc.location_category === "urban"
                                ? "bg-indigo-100 text-indigo-700"
                                : epc.location_category === "rural"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}>
                              {epc.location_category}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-text-muted">{epc.whatsapp} • {epc.email}</div>
                        <div className="text-[10px] font-mono text-text-secondary mt-0.5">
                          GSTIN: {epc.gstin || "Not Entered"}
                        </div>
                      </td>
                      <td className="px-4 py-3 w-36">
                        <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
                          <span>{epc.completed_steps}/{epc.total_steps}</span>
                          <span>{epc.completion_percent}%</span>
                        </div>
                        <div className="w-full h-2 bg-surface-hover rounded-full overflow-hidden border border-border/50">
                          <div
                            className={`h-full transition-all ${epc.is_profile_complete ? "bg-emerald-500" : "bg-primary"}`}
                            style={{ width: `${epc.completion_percent}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {epc.missing_steps?.length === 0 ? (
                          <span className="text-emerald-700 font-semibold flex items-center gap-1">
                            <FaCheckCircle size={11} /> All Complete
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {epc.missing_steps.slice(0, 3).map((ms) => (
                              <span key={ms.step_key} className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">
                                #{ms.step_number} {ms.title}
                              </span>
                            ))}
                            {epc.missing_steps.length > 3 && (
                              <span className="text-[10px] text-text-muted">+{epc.missing_steps.length - 3} more</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {epc.welcome_claimed ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                              <FaCheckCircle size={10} /> Order Placed / Claimed ({epc.claimed_coupon_code})
                            </span>
                            {(epc.claimed_at || epc.claimed_order_number) && (
                              <div className="text-[10px] text-text-muted">
                                {epc.claimed_at ? new Date(epc.claimed_at).toLocaleString() : ""}
                                {epc.claimed_order_number ? ` • #${epc.claimed_order_number}` : ""}
                              </div>
                            )}
                          </div>
                        ) : epc.welcome_applied ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-100 text-purple-700">
                              <FaCheckCircle size={10} /> Applied by EPC ({epc.applied_coupon_code})
                            </span>
                            {epc.applied_at && (
                              <div className="text-[10px] text-text-muted">
                                {new Date(epc.applied_at).toLocaleString()}
                              </div>
                            )}
                          </div>
                        ) : epc.is_profile_complete && epc.orders_count === 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700">
                            Eligible &amp; Unlocked
                          </span>
                        ) : epc.orders_count > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                            Buyer ({epc.orders_count} orders)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                            Incomplete
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
