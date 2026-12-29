import { useState, useEffect } from "react";
import { FaTimes, FaLayerGroup } from "react-icons/fa";
import { BADGE_COLORS, slugifyClient } from "./epcTypeUiHelpers";

const ICON_OPTIONS = [
  { value: "tag", label: "Tag / Source" },
  { value: "database", label: "Database / GST" },
  { value: "map", label: "Region / Map" },
  { value: "layers", label: "Layers / Custom" },
  { value: "award", label: "Award / Tier" },
  { value: "filter", label: "Filter / Segment" },
];

export default function CategoryModal({ isOpen, editingCategory, onClose, onSave, saving }) {
  const [form, setForm] = useState({
    name: "",
    code: "",
    description: "",
    icon: "layers",
    badge_color: "blue",
    match_mode: "multi_match",
    default_classification_mode: "manual_tag",
    show_as_filter: true,
    show_in_onboarding: false,
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingCategory) {
      setForm({
        name: editingCategory.name || "",
        code: editingCategory.code || "",
        description: editingCategory.description || "",
        icon: editingCategory.icon || "layers",
        badge_color: editingCategory.badge_color || "blue",
        match_mode: editingCategory.match_mode || "multi_match",
        default_classification_mode: editingCategory.default_classification_mode || "manual_tag",
        show_as_filter: editingCategory.show_as_filter !== false,
        show_in_onboarding: Boolean(editingCategory.show_in_onboarding),
      });
    } else {
      setForm({
        name: "",
        code: "",
        description: "",
        icon: "layers",
        badge_color: "blue",
        match_mode: "multi_match",
        default_classification_mode: "manual_tag",
        show_as_filter: true,
        show_in_onboarding: false,
      });
    }
  }, [isOpen, editingCategory]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    onSave({
      ...form,
      name: form.name.trim(),
      code: form.code.trim() || slugifyClient(form.name),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <FaLayerGroup size={15} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {editingCategory ? "Edit EPC Category" : "Create New EPC Category"}
              </h3>
              <p className="text-xs text-slate-500">
                Group related EPC types & rules under a top-level filter category
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition cursor-pointer"
          >
            <FaTimes />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Category Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value, code: editingCategory ? form.code : slugifyClient(e.target.value) })}
                placeholder="e.g. Project Scale, Credit Tier"
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:outline-none focus:border-blue-500 focus:bg-white"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Code</label>
              <input
                type="text"
                value={form.code}
                disabled={Boolean(editingCategory)}
                onChange={(e) => setForm({ ...form, code: slugifyClient(e.target.value) })}
                placeholder="project_scale"
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Explain what types belong in this category..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">Match Mode</label>
              <select
                value={form.match_mode}
                onChange={(e) => setForm({ ...form, match_mode: e.target.value })}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
              >
                <option value="multi_match">Multi-match (EPC can match multiple types)</option>
                <option value="highest_priority">Exclusive (Highest priority type wins)</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Default Type Mode</label>
              <select
                value={form.default_classification_mode}
                onChange={(e) => setForm({ ...form, default_classification_mode: e.target.value })}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
              >
                <option value="manual_tag">Manual Tag</option>
                <option value="rule">Auto Rule</option>
                <option value="hybrid">Hybrid (Rule + Tag)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">Icon</label>
              <select
                value={form.icon}
                onChange={(e) => setForm({ ...form, icon: e.target.value })}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
              >
                {ICON_OPTIONS.map((i) => (
                  <option key={i.value} value={i.value}>{i.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Badge Color</label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {BADGE_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setForm({ ...form, badge_color: c.value })}
                    title={c.label}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer transition ${c.dot} ${
                      form.badge_color === c.value ? "border-slate-900 scale-110" : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_as_filter}
                onChange={(e) => setForm({ ...form, show_as_filter: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              Show as top filter tab
            </label>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_in_onboarding}
                onChange={(e) => setForm({ ...form, show_in_onboarding: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              Include in onboarding dropdowns
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !form.name.trim()}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving..." : editingCategory ? "Update Category" : "Create Category"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
