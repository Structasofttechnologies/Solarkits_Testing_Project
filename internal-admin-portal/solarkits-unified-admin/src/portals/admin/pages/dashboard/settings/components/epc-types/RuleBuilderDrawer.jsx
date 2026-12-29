import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaTimes,
  FaPlus,
  FaTrash,
  FaPlay,
  FaHistory,
  FaSlidersH,
  FaInfoCircle,
  FaLock,
  FaSyncAlt,
} from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import { BADGE_COLORS, slugifyClient, getEpcTypeBadgeClass } from "./epcTypeUiHelpers";

const API_URL = import.meta.env.VITE_API_URL;

const makeCondition = (field = "has_gstin", fieldMeta = null) => {
  const fType = fieldMeta?.type || "boolean";
  return {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    field,
    operator: fType === "number" ? "gte" : fType === "array" ? "in" : "eq",
    value: fType === "boolean" ? true : fType === "array" ? [] : "",
    enabled: true,
    note: "",
  };
};

function ConditionValueInput({ fieldMeta, operator, value, onChange, dynamicOptions }) {
  if (operator === "exists" || operator === "not_exists") {
    return <span className="text-[11px] text-slate-400 italic px-2">No value needed</span>;
  }

  const fType = fieldMeta?.type || "string";

  if (fType === "boolean") {
    return (
      <select
        value={String(value === true || value === "true")}
        onChange={(e) => onChange(e.target.value === "true")}
        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
      >
        <option value="true">Yes (True)</option>
        <option value="false">No (False)</option>
      </select>
    );
  }

  if (fType === "number" && operator === "between") {
    const [minV, maxV] = Array.isArray(value) ? value : ["", ""];
    return (
      <div className="flex items-center gap-1.5 w-full">
        <input
          type="number"
          value={minV}
          onChange={(e) => onChange([e.target.value === "" ? "" : Number(e.target.value), maxV])}
          placeholder="Min"
          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs"
        />
        <span className="text-slate-400 font-bold">–</span>
        <input
          type="number"
          value={maxV}
          onChange={(e) => onChange([minV, e.target.value === "" ? "" : Number(e.target.value)])}
          placeholder="Max"
          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs"
        />
      </div>
    );
  }

  if (fType === "number") {
    return (
      <input
        type="number"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        placeholder="e.g. 365"
        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
      />
    );
  }

  if (operator === "in" || operator === "not_in" || fType === "array") {
    const arr = Array.isArray(value) ? value : value ? String(value).split(",").map((s) => s.trim()).filter(Boolean) : [];
    const presetOptions = fieldMeta?.options
      || (fieldMeta?.key === "upload_sources" ? (dynamicOptions?.upload_sources || []).map((s) => ({ value: s, label: s })) : null)
      || (fieldMeta?.key === "manual_tags" ? (dynamicOptions?.manual_tags || []).map((t) => ({ value: t.code, label: t.name })) : null);

    if (presetOptions && presetOptions.length > 0 && presetOptions.length <= 20) {
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1">
            {presetOptions.map((opt) => {
              const selected = arr.some((x) => String(x).toLowerCase() === String(opt.value).toLowerCase());
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    const next = selected
                      ? arr.filter((x) => String(x).toLowerCase() !== String(opt.value).toLowerCase())
                      : [...arr, opt.value];
                    onChange(next);
                  }}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer transition ${
                    selected
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-white text-slate-600 border-slate-200 hover:border-blue-300"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={arr.join(", ")}
            onChange={(e) => onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
            placeholder="Comma-separated values..."
            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px]"
          />
        </div>
      );
    }

    return (
      <input
        type="text"
        value={arr.join(", ")}
        onChange={(e) => onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
        placeholder="Comma-separated values..."
        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs"
      />
    );
  }

  if (fieldMeta?.options?.length > 0) {
    return (
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
      >
        <option value="">Select value...</option>
        {fieldMeta.options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    );
  }

  return (
    <input
      type="text"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Enter value..."
      className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs"
    />
  );
}

function RuleGroupEditor({ group, onChange, ruleSchema, isRoot = false, onRemoveGroup }) {
  const fields = ruleSchema?.fields || [];
  const opsByType = ruleSchema?.operators_by_type || {};
  const opLabels = ruleSchema?.operator_labels || {};
  const dynamicOptions = ruleSchema?.dynamic_options || {};

  const fieldGroups = fields.reduce((acc, f) => {
    if (!acc[f.group]) acc[f.group] = [];
    acc[f.group].push(f);
    return acc;
  }, {});

  const updateCond = (idx, patch) => {
    const next = [...(group.conditions || [])];
    next[idx] = { ...next[idx], ...patch };
    onChange({ ...group, conditions: next });
  };

  const removeCond = (idx) => {
    onChange({ ...group, conditions: (group.conditions || []).filter((_, i) => i !== idx) });
  };

  const addCond = () => {
    const defaultField = fields[0];
    onChange({
      ...group,
      conditions: [...(group.conditions || []), makeCondition(defaultField?.key || "has_gstin", defaultField)],
    });
  };

  const addSubGroup = () => {
    onChange({
      ...group,
      groups: [...(group.groups || []), { combinator: "ANY", conditions: [makeCondition()], groups: [] }],
    });
  };

  const updateSubGroup = (idx, nextSub) => {
    const nextGroups = [...(group.groups || [])];
    nextGroups[idx] = nextSub;
    onChange({ ...group, groups: nextGroups });
  };

  const removeSubGroup = (idx) => {
    onChange({ ...group, groups: (group.groups || []).filter((_, i) => i !== idx) });
  };

  return (
    <div className={`rounded-2xl border p-3.5 space-y-3 ${isRoot ? "bg-slate-50/70 border-slate-200" : "bg-white border-indigo-200 shadow-2xs"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-slate-600">Match</span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
            {["ALL", "ANY"].map((comb) => (
              <button
                key={comb}
                type="button"
                onClick={() => onChange({ ...group, combinator: comb })}
                className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                  (group.combinator || "ALL") === comb
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {comb === "ALL" ? "ALL (AND)" : "ANY (OR)"}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">of these conditions</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={addCond}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-bold border border-blue-200 cursor-pointer"
          >
            <FaPlus size={9} /> Add Condition
          </button>
          {isRoot && (
            <button
              type="button"
              onClick={addSubGroup}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-bold border border-indigo-200 cursor-pointer"
            >
              <FaPlus size={9} /> Add Group
            </button>
          )}
          {!isRoot && onRemoveGroup && (
            <button
              type="button"
              onClick={onRemoveGroup}
              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
              title="Remove group"
            >
              <FaTrash size={11} />
            </button>
          )}
        </div>
      </div>

      {(group.conditions || []).length === 0 && (group.groups || []).length === 0 ? (
        <div className="text-center py-5 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl bg-white">
          No conditions defined yet. Click <b>Add Condition</b> to build rules.
        </div>
      ) : (
        <div className="space-y-2">
          {(group.conditions || []).map((cond, idx) => {
            const fieldMeta = fields.find((f) => f.key === cond.field) || fields[0];
            const ops = opsByType[fieldMeta?.type || "string"] || ["eq"];
            return (
              <div
                key={cond.id || idx}
                className={`p-2.5 rounded-xl border bg-white grid grid-cols-1 md:grid-cols-12 gap-2 items-start ${
                  cond.enabled === false ? "opacity-50 border-slate-200" : "border-slate-200"
                }`}
              >
                <div className="md:col-span-4">
                  <select
                    value={cond.field}
                    onChange={(e) => {
                      const nextField = fields.find((f) => f.key === e.target.value);
                      const nextType = nextField?.type || "string";
                      const nextOp = (opsByType[nextType] || ["eq"])[0];
                      updateCond(idx, {
                        field: e.target.value,
                        operator: nextOp,
                        value: nextType === "boolean" ? true : nextType === "array" ? [] : "",
                      });
                    }}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                  >
                    {Object.entries(fieldGroups).map(([grpLabel, grpFields]) => (
                      <optgroup key={grpLabel} label={grpLabel}>
                        {grpFields.map((gf) => (
                          <option key={gf.key} value={gf.key}>{gf.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <select
                    value={cond.operator}
                    onChange={(e) => {
                      const nextOp = e.target.value;
                      updateCond(idx, {
                        operator: nextOp,
                        value: nextOp === "between" ? [0, 365] : cond.value,
                      });
                    }}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                  >
                    {ops.map((op) => (
                      <option key={op} value={op}>{opLabels[op] || op}</option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <ConditionValueInput
                    fieldMeta={fieldMeta}
                    operator={cond.operator}
                    value={cond.value}
                    onChange={(val) => updateCond(idx, { value: val })}
                    dynamicOptions={dynamicOptions}
                  />
                </div>

                <div className="md:col-span-1 flex items-center justify-end gap-1 pt-1">
                  <input
                    type="checkbox"
                    checked={cond.enabled !== false}
                    onChange={(e) => updateCond(idx, { enabled: e.target.checked })}
                    title="Enable / Disable condition"
                    className="rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => removeCond(idx)}
                    title="Remove condition"
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    <FaTrash size={11} />
                  </button>
                </div>
              </div>
            );
          })}

          {(group.groups || []).map((sub, gIdx) => (
            <RuleGroupEditor
              key={gIdx}
              group={sub}
              ruleSchema={ruleSchema}
              isRoot={false}
              onChange={(nextSub) => updateSubGroup(gIdx, nextSub)}
              onRemoveGroup={() => removeSubGroup(gIdx)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function RuleBuilderDrawer({
  isOpen,
  editingType,
  defaultCategoryCode,
  defaultParentId,
  categories,
  allTypes,
  ruleSchema,
  onClose,
  onSave,
  saving,
}) {
  const [activeTab, setActiveTab] = useState("conditions");
  const [form, setForm] = useState({
    name: "",
    code: "",
    description: "",
    category_code: "tagging_source",
    parent_type_id: "",
    classification_mode: "manual_tag",
    priority: 100,
    sub_type_match_mode: "exclusive",
    inherit_parent_rules: true,
    badge_color: "blue",
    allow_manual_assign: true,
    show_in_onboarding: false,
    show_in_filters: true,
    is_active: true,
    rule_group: { combinator: "ALL", conditions: [], groups: [] },
    reason: "",
  });

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!isOpen) return;
    setPreviewResult(null);
    setPreviewError("");
    setHistory([]);

    if (editingType) {
      setActiveTab(editingType.classification_mode === "manual_tag" ? "basic" : "conditions");
      setForm({
        name: editingType.name || "",
        code: editingType.code || "",
        description: editingType.description || "",
        category_code: editingType.category_code || "tagging_source",
        parent_type_id: editingType.parent_type_id ? String(editingType.parent_type_id) : "",
        classification_mode: editingType.classification_mode || "manual_tag",
        priority: editingType.priority ?? 100,
        sub_type_match_mode: editingType.sub_type_match_mode || "exclusive",
        inherit_parent_rules: editingType.inherit_parent_rules !== false,
        badge_color: editingType.badge_color || "blue",
        allow_manual_assign: editingType.allow_manual_assign !== false,
        show_in_onboarding: Boolean(editingType.show_in_onboarding),
        show_in_filters: editingType.show_in_filters !== false,
        is_active: editingType.is_active !== false,
        rule_group: editingType.rule_group || { combinator: "ALL", conditions: [], groups: [] },
        reason: "",
      });
    } else {
      const cat = categories.find((c) => c.code === (defaultCategoryCode || "tagging_source")) || categories[0];
      setActiveTab("basic");
      setForm({
        name: "",
        code: "",
        description: "",
        category_code: cat?.code || "tagging_source",
        parent_type_id: defaultParentId ? String(defaultParentId) : "",
        classification_mode: cat?.default_classification_mode || "manual_tag",
        priority: defaultParentId ? 200 : 100,
        sub_type_match_mode: "exclusive",
        inherit_parent_rules: true,
        badge_color: cat?.badge_color || "blue",
        allow_manual_assign: (cat?.default_classification_mode || "manual_tag") !== "rule",
        show_in_onboarding: Boolean(cat?.show_in_onboarding),
        show_in_filters: true,
        is_active: true,
        rule_group: { combinator: "ALL", conditions: [], groups: [] },
        reason: "",
      });
    }
  }, [isOpen, editingType, defaultCategoryCode, defaultParentId, categories]);

  const loadHistory = useCallback(async () => {
    if (!editingType) return;
    setHistoryLoading(true);
    try {
      const res = await axios.get(`${API_URL}/epc-types/${editingType.id || editingType._id}/audit-history`, {
        headers: { ...authHeaderObj() },
      });
      if (res.data?.status === "success") {
        setHistory(res.data.data || []);
      }
    } catch (_) {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [editingType]);

  useEffect(() => {
    if (isOpen && activeTab === "history" && editingType) {
      loadHistory();
    }
  }, [isOpen, activeTab, editingType, loadHistory]);

  if (!isOpen) return null;

  const selectedParent = form.parent_type_id
    ? allTypes.find((t) => String(t.id || t._id) === String(form.parent_type_id))
    : null;

  const availableParents = allTypes.filter((t) => {
    const tid = String(t.id || t._id);
    if (editingType && tid === String(editingType.id || editingType._id)) return false;
    return t.category_code === form.category_code && (t.depth || 0) < 2;
  });

  const handlePreview = async () => {
    setPreviewLoading(true);
    setPreviewError("");
    setPreviewResult(null);
    try {
      const res = await axios.post(
        `${API_URL}/epc-types/preview-rule`,
        {
          type_id: editingType?.id || editingType?._id || null,
          name: form.name,
          code: form.code,
          classification_mode: form.classification_mode,
          parent_type_id: form.parent_type_id || null,
          inherit_parent_rules: form.inherit_parent_rules,
          rule_group: form.rule_group,
        },
        { headers: { ...authHeaderObj() } }
      );
      if (res.data?.status === "success") {
        setPreviewResult(res.data.data);
      } else {
        setPreviewError(res.data?.message || "Preview failed");
      }
    } catch (err) {
      setPreviewError(err.response?.data?.message || "Failed to evaluate preview");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const catDoc = categories.find((c) => c.code === form.category_code);
    onSave({
      ...form,
      name: form.name.trim(),
      code: form.code.trim() || slugifyClient(form.name),
      category_id: catDoc?.id || catDoc?._id || null,
      parent_type_id: form.parent_type_id || null,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-3xl h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {editingType ? `Configure: ${editingType.name}` : "Add New EPC Type / Sub-type"}
              </h2>
              {editingType?.is_system && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                  <FaLock size={9} /> System Anchor
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Define category, hierarchy, live DB conditions, and onboarding visibility
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl cursor-pointer"
          >
            <FaTimes />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-slate-100 flex items-center gap-4 bg-white">
          {[
            { id: "basic", label: "Details & Hierarchy", icon: FaInfoCircle },
            { id: "conditions", label: "Conditions & Rule Builder", icon: FaSlidersH },
            ...(editingType ? [{ id: "history", label: "Audit History", icon: FaHistory }] : []),
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 text-xs font-bold inline-flex items-center gap-1.5 border-b-2 transition cursor-pointer ${
                  activeTab === tab.id
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon size={12} /> {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-6 space-y-5 flex-1 text-xs">
            {activeTab === "basic" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      EPC Type Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          name: e.target.value,
                          code: editingType?.is_system ? form.code : slugifyClient(e.target.value),
                        })
                      }
                      placeholder="e.g. Experienced EPC, Electrical Contractor"
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-blue-500 focus:bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Code</label>
                    <input
                      type="text"
                      value={form.code}
                      disabled={Boolean(editingType?.is_system)}
                      onChange={(e) => setForm({ ...form, code: slugifyClient(e.target.value) })}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Short business explanation visible to Admin & team..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Category</label>
                    <select
                      value={form.category_code}
                      disabled={Boolean(editingType?.is_system)}
                      onChange={(e) => {
                        const nextCat = categories.find((c) => c.code === e.target.value);
                        setForm({
                          ...form,
                          category_code: e.target.value,
                          parent_type_id: "",
                          classification_mode: editingType ? form.classification_mode : (nextCat?.default_classification_mode || "manual_tag"),
                        });
                      }}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold disabled:opacity-60"
                    >
                      {categories.map((c) => (
                        <option key={c.code} value={c.code}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Parent Type (for Sub-types)</label>
                    <select
                      value={form.parent_type_id}
                      onChange={(e) => setForm({ ...form, parent_type_id: e.target.value })}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
                    >
                      <option value="">None (Root Type in Category)</option>
                      {availableParents.map((p) => (
                        <option key={p.id || p._id} value={String(p.id || p._id)}>
                          {p.depth > 0 ? "↳ " : ""}{p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Classification Mode</label>
                    <select
                      value={form.classification_mode}
                      onChange={(e) => setForm({ ...form, classification_mode: e.target.value })}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
                    >
                      <option value="rule">Auto Rule (DB/GST/Area)</option>
                      <option value="manual_tag">Manual Tag (Onboarding)</option>
                      <option value="hybrid">Hybrid (Rule + Manual Tag)</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Priority (higher wins)</label>
                    <input
                      type="number"
                      value={form.priority}
                      onChange={(e) => setForm({ ...form, priority: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Sub-type Mode</label>
                    <select
                      value={form.sub_type_match_mode}
                      onChange={(e) => setForm({ ...form, sub_type_match_mode: e.target.value })}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
                    >
                      <option value="exclusive">Exclusive (1 child wins)</option>
                      <option value="multi">Multi-match (multiple children)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1.5">Badge Color</label>
                  <div className="flex flex-wrap gap-2">
                    {BADGE_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setForm({ ...form, badge_color: c.value })}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition ${c.bg} ${
                          form.badge_color === c.value ? "ring-2 ring-offset-1 ring-slate-900" : "opacity-75 hover:opacity-100"
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.inherit_parent_rules}
                      onChange={(e) => setForm({ ...form, inherit_parent_rules: e.target.checked })}
                      disabled={!form.parent_type_id}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Inherit parent type rules
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.allow_manual_assign}
                      onChange={(e) => setForm({ ...form, allow_manual_assign: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Allow manual tagging
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.show_in_onboarding}
                      onChange={(e) => setForm({ ...form, show_in_onboarding: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Show in BDE / Admin onboarding
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.show_in_filters}
                      onChange={(e) => setForm({ ...form, show_in_filters: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Show in dashboard filters
                  </label>
                </div>

                {editingType && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Change Reason (optional audit note)</label>
                    <input
                      type="text"
                      value={form.reason}
                      onChange={(e) => setForm({ ...form, reason: e.target.value })}
                      placeholder="e.g. Updated Experienced EPC threshold from 1 yr to 2 yrs per boss"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                )}
              </>
            )}

            {activeTab === "conditions" && (
              <div className="space-y-4">
                {form.classification_mode === "manual_tag" && (
                  <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-800 text-xs">
                    This type is set to <b>Manual Tag</b> mode. Switch to <b>Auto Rule</b> or <b>Hybrid</b> in Details tab if you want live database conditions to auto-match EPCs.
                  </div>
                )}

                {selectedParent && form.inherit_parent_rules && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1">
                    <div className="text-[11px] font-bold text-blue-800 flex items-center gap-1.5">
                      <FaLock size={10} /> Inherited Parent Rules from: {selectedParent.name}
                    </div>
                    <p className="text-[11px] text-blue-700 font-medium">
                      {selectedParent.rule_summary || "No explicit rules on parent."}
                    </p>
                  </div>
                )}

                <RuleGroupEditor
                  group={form.rule_group}
                  onChange={(nextGroup) => setForm({ ...form, rule_group: nextGroup })}
                  ruleSchema={ruleSchema}
                  isRoot={true}
                />

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handlePreview}
                    disabled={previewLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {previewLoading ? <FaSyncAlt className="animate-spin" /> : <FaPlay size={10} />}
                    Preview Live Matches (Dry-Run)
                  </button>
                  <span className="text-[11px] text-slate-400">Tests against real DB without saving</span>
                </div>

                {previewError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                    {previewError}
                  </div>
                )}

                {previewResult && (
                  <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-emerald-900">
                          {previewResult.total_unique} unique EPC(s) match out of {previewResult.total_db_epcs}
                        </div>
                        <div className="text-[11px] text-emerald-700 mt-0.5">
                          {previewResult.rule_summary || "No active rule conditions"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        <span className="px-2 py-1 bg-white rounded-lg border border-emerald-200 text-slate-700">
                          Accounts: {previewResult.matched_accounts}
                        </span>
                        <span className="px-2 py-1 bg-white rounded-lg border border-emerald-200 text-slate-700">
                          DB Co.: {previewResult.matched_companies}
                        </span>
                        <span className="px-2 py-1 bg-white rounded-lg border border-emerald-200 text-slate-700">
                          Leads: {previewResult.matched_leads}
                        </span>
                      </div>
                    </div>

                    {previewResult.sample_records?.length > 0 && (
                      <div className="bg-white rounded-xl border border-emerald-200 overflow-hidden">
                        <table className="w-full text-[11px]">
                          <thead className="bg-emerald-50/70 text-emerald-900 font-bold">
                            <tr>
                              <th className="py-1.5 px-2.5 text-left">EPC Name</th>
                              <th className="py-1.5 px-2.5 text-left">GST / Age</th>
                              <th className="py-1.5 px-2.5 text-left">Area</th>
                              <th className="py-1.5 px-2.5 text-left">Orders</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {previewResult.sample_records.map((rec) => (
                              <tr key={rec.id}>
                                <td className="py-1.5 px-2.5 font-semibold text-slate-800">{rec.company_name}</td>
                                <td className="py-1.5 px-2.5 font-mono text-slate-600">
                                  {rec.gstin ? `${rec.gstin.slice(0, 8)}… (${rec.gst_age_days ?? "?"}d)` : "—"}
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-600">
                                  {rec.district_name || rec.state_name || "—"} ({rec.gst_area_type})
                                </td>
                                <td className="py-1.5 px-2.5 font-bold text-slate-700">{rec.lifetime_orders_count}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === "history" && (
              <div className="space-y-2.5">
                {historyLoading ? (
                  <div className="text-center py-8 text-slate-400">Loading history...</div>
                ) : history.length === 0 ? (
                  <div className="text-center py-8 text-slate-400">No change history logged yet.</div>
                ) : (
                  history.map((h) => (
                    <div key={h._id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">{h.action}</span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(h.created_at).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        By: <b>{h.metadata?.actor_name || "Admin"}</b>
                        {h.reason ? ` • Reason: ${h.reason}` : ""}
                      </div>
                      {h.after_snapshot?.rule_summary && (
                        <div className="text-[11px] font-mono bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700">
                          {h.after_snapshot.rule_summary}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between">
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${getEpcTypeBadgeClass(form.badge_color)}`}>
              Preview: {form.name || "EPC Type"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-white font-bold rounded-xl text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !form.name.trim()}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving..." : editingType ? "Save Changes" : "Create EPC Type"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
