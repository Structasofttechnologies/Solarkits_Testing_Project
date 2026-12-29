import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useDispatch } from "react-redux";
import axios from "axios";
import { FaPlus, FaSave, FaUserCheck, FaTrash } from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import Loader from "@/components/Loader";
import ToggleButton from "@/components/ToggleButton";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL;
const MODULE_UNIQUE_ID = "ADM_ORDER_SETTINGS";

export default function ProfileCompletionSettings() {
  const dispatch = useDispatch();
  const [steps, setSteps] = useState([]);
  const [epcStatuses, setEpcStatuses] = useState([]);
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

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [stepsRes, epcRes] = await Promise.all([
        axios.get(`${API_URL}/solarshop/offers/profile-steps?unique_id=${MODULE_UNIQUE_ID}&req_for=view`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/solarshop/offers/welcome-epc-status?unique_id=${MODULE_UNIQUE_ID}&req_for=view`, { headers: authHeaderObj() })
      ]);
      setSteps(stepsRes.data?.data || []);
      setEpcStatuses(epcRes.data?.data || []);
    } catch (err) {
      console.error("Error loading profile completion settings:", err);
      if (!silent) {
        dispatch(setAlert({ type: "error", message: "Failed to load profile completion steps & questions." }));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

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
      dispatch(setAlert({ type: "success", message: "Profile completion question added. Live on EPC Profile!" }));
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
      dispatch(setAlert({ type: "success", message: "Question deleted." }));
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
      dispatch(setAlert({ type: "success", message: "Profile Completion Steps & Questions saved!" }));
      fetchAll(true);
    } catch (err) {
      console.error("Error saving profile steps:", err);
      dispatch(setAlert({ type: "error", message: "Failed to save profile completion steps." }));
    } finally {
      setSavingSteps(false);
    }
  };

  const stepCountsMap = useMemo(() => {
    const map = {};
    (steps || []).forEach((st) => {
      map[st.step_key] = { completed: 0, pending: 0 };
    });
    (epcStatuses || []).forEach((epc) => {
      (epc.steps_status || []).forEach((s) => {
        if (!map[s.step_key]) map[s.step_key] = { completed: 0, pending: 0 };
        if (s.completed) map[s.step_key].completed += 1;
        else map[s.step_key].pending += 1;
      });
    });
    return map;
  }, [steps, epcStatuses]);

  if (loading && steps.length === 0) {
    return <Loader text="Loading profile completion settings..." />;
  }

  return (
    <div className="p-4 sm:p-6 w-full space-y-6">
      <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base text-text-primary flex items-center gap-2">
              <FaUserCheck className="text-primary" />
              Profile Completion Settings ({steps.filter((s) => s.is_required && s.is_active).length} Mandatory / {steps.length} Total)
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Configure profile steps &amp; custom questions. These fetch live on the EPC Store Profile page. Coupons are managed separately in Order Management → Offers Management.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<FaPlus />}
              onClick={() => setShowAddQuestion((v) => !v)}
            >
              Add Question
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FaSave />}
              onClick={handleSaveSteps}
              loading={savingSteps}
            >
              Save Steps
            </Button>
          </div>
        </div>

        {showAddQuestion && (
          <form onSubmit={handleAddQuestion} className="p-4 bg-muted/40 border-b border-border space-y-3">
            <div className="text-xs font-bold text-text-primary">Add Custom Profile Question</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Question title (e.g., Annual Solar Installation Capacity kW?)"
                value={newQuestion.title}
                onChange={(e) => setNewQuestion({ ...newQuestion, title: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                required
              />
              <input
                type="text"
                placeholder="Helper description (optional)"
                value={newQuestion.description}
                onChange={(e) => setNewQuestion({ ...newQuestion, description: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={newQuestion.question_type}
                onChange={(e) => setNewQuestion({ ...newQuestion, question_type: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
              >
                <option value="text">Short Text</option>
                <option value="textarea">Long Text</option>
                <option value="number">Number</option>
                <option value="yes_no">Yes / No</option>
                <option value="single_select">Single Select</option>
                <option value="multi_select">Multi Select</option>
                <option value="date">Date</option>
                <option value="file_upload">Document Upload</option>
                <option value="location">Location / City</option>
              </select>
              <select
                value={newQuestion.field_category}
                onChange={(e) => setNewQuestion({ ...newQuestion, field_category: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
              >
                <option value="business">Business Info</option>
                <option value="epc_profile">EPC Profile</option>
                <option value="capacity">Capacity / Scale</option>
                <option value="location">Location</option>
                <option value="preferences">Preferences</option>
                <option value="compliance">Compliance / KYC</option>
              </select>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-text-secondary whitespace-nowrap">Weight:</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newQuestion.completion_weight}
                  onChange={(e) => setNewQuestion({ ...newQuestion, completion_weight: Number(e.target.value) })}
                  className="w-full px-2 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
                />
              </div>
            </div>
            {["single_select", "multi_select"].includes(newQuestion.question_type) && (
              <input
                type="text"
                placeholder="Comma-separated options (e.g., Residential, Commercial, Industrial)"
                value={newQuestion.optionsText}
                onChange={(e) => setNewQuestion({ ...newQuestion, optionsText: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-text-primary"
              />
            )}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={newQuestion.is_required}
                  onChange={(e) => setNewQuestion({ ...newQuestion, is_required: e.target.checked })}
                />
                Mandatory for Profile Completion
              </label>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddQuestion(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={addingQuestion}>
                  Add Question
                </Button>
              </div>
            </div>
          </form>
        )}

        <div className="divide-y divide-border max-h-[720px] overflow-y-auto">
          {steps.map((step) => (
            <div key={step.step_key} className="p-4 hover:bg-muted/20 transition-colors">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary text-xs font-bold shrink-0">
                      {step.step_number}
                    </span>
                    <span className="font-semibold text-sm text-text-primary">{step.title}</span>
                    {step.is_custom_question && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-indigo-100 text-indigo-700">
                        Custom ({step.question_type})
                      </span>
                    )}
                    <span className={`px-2 py-0.5 text-[10px] font-semibold rounded ${step.is_required && step.is_active ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                      {step.is_active ? (step.is_required ? "Required" : "Optional") : "Disabled"}
                    </span>
                  </div>
                  {step.description && (
                    <p className="text-xs text-text-secondary mt-1 ml-8">{step.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-2 ml-8 text-[11px] font-semibold">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {stepCountsMap[step.step_key]?.completed ?? 0} Completed
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                      {stepCountsMap[step.step_key]?.pending ?? 0} Pending
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 mt-3 ml-8">
                    <div className="flex items-center gap-2">
                      <ToggleButton
                        checked={Boolean(step.is_required)}
                        onChange={(val) => handleStepToggle(step.step_key, "is_required", val)}
                      />
                      <span className="text-xs text-text-secondary">Required</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ToggleButton
                        checked={Boolean(step.is_active)}
                        onChange={(val) => handleStepToggle(step.step_key, "is_active", val)}
                      />
                      <span className="text-xs text-text-secondary">Active</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-text-secondary">Wt:</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={step.completion_weight ?? 1}
                        onChange={(e) => handleStepToggle(step.step_key, "completion_weight", Number(e.target.value))}
                        className="w-14 px-2 py-1 text-xs rounded border border-border bg-surface text-text-primary"
                      />
                    </div>
                    {step.is_custom_question ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(step.step_key)}
                        className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 text-xs font-semibold cursor-pointer border border-red-200"
                        title="Delete question"
                      >
                        <FaTrash size={11} /> Delete Question
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          handleStepToggle(step.step_key, "is_active", false);
                          handleStepToggle(step.step_key, "is_required", false);
                        }}
                        className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 text-xs font-semibold cursor-pointer border border-slate-200"
                        title="Remove / Disable step from EPC profile completion"
                      >
                        <FaTrash size={11} /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
