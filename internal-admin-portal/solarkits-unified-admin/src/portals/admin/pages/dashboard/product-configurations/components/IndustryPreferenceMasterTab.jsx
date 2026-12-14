import { useEffect, useState } from "react";
import axios from "axios";
import { useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { authHeaderObj } from "@/app/authHeader";
import Button from "@/components/Button";
import CustomInput from "@/components/CustomInput";
import Dialog from "@/components/Dialog";
import {
  FaPlus, FaEdit, FaTrash, FaToggleOn, FaToggleOff, FaGlobe, FaCheckCircle, FaExclamationTriangle
} from "react-icons/fa";

const API_URL = import.meta.env.VITE_API_URL;

export default function IndustryPreferenceMasterTab({ moduleUniqueId, onMasterChanged }) {
  const dispatch = useDispatch();
  const [industries, setIndustries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [subIndustryFilter, setSubIndustryFilter] = useState("ALL");
  const [countries, setCountries] = useState([]);
  const [loading, setLoading] = useState(false);

  // Industry Modal
  const [indModalOpen, setIndModalOpen] = useState(false);
  const [editingInd, setEditingInd] = useState(null);
  const [indForm, setIndForm] = useState({
    name: "", code: "", description: "", sort_order: 0, is_mandatory: false, country_ids: []
  });

  // Category Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [catForm, setCatForm] = useState({
    name: "", industry_type_id: "", sort_order: 0, is_mandatory: false, is_active: true, country_ids: []
  });

  const [saving, setSaving] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const q = `?unique_id=${moduleUniqueId}&req_for=view`;
      const [indRes, catRes, subRes, geoRes] = await Promise.all([
        axios.get(`${API_URL}/industry-types/list${q}`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/project-types/get-categories${q}`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/project-types/get-subcategories${q}`, { headers: authHeaderObj() }).catch(() => ({ data: { data: [] } })),
        axios.get(`${API_URL}/geolocation/get-level-0${q}`, { headers: authHeaderObj() }).catch(() => ({ data: { data: [] } })),
      ]);
      setIndustries(indRes.data?.data || []);
      setCategories(catRes.data?.data || []);
      setSubcategories(subRes.data?.data || []);
      setCountries(geoRes.data?.data || []);
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to load master settings" }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (moduleUniqueId) fetchAll();
  }, [moduleUniqueId]);

  const countryNameMap = new Map(countries.map((c) => [String(c._id || c.id), c.name]));

  const toggleCountryInForm = (setter, cid) => {
    setter((prev) => {
      const exists = prev.country_ids.includes(cid);
      return {
        ...prev,
        country_ids: exists ? prev.country_ids.filter((id) => id !== cid) : [...prev.country_ids, cid]
      };
    });
  };

  const handleSaveIndustry = async (e) => {
    e.preventDefault();
    if (!indForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: indForm.name.trim(),
        code: indForm.code.trim().toUpperCase() || undefined,
        description: indForm.description.trim() || null,
        sort_order: Number(indForm.sort_order) || 0,
        is_mandatory: Boolean(indForm.is_mandatory),
        country_ids: indForm.country_ids,
      };
      if (editingInd) {
        await axios.put(`${API_URL}/industry-types/update?unique_id=${moduleUniqueId}&req_for=edit`, { id: editingInd.id, ...payload }, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Industry updated successfully" }));
      } else {
        await axios.post(`${API_URL}/industry-types/add?unique_id=${moduleUniqueId}&req_for=add`, payload, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Industry created with unique code" }));
      }
      setIndModalOpen(false);
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save industry" }));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleIndustry = async (ind) => {
    try {
      await axios.put(
        `${API_URL}/industry-types/toggle-status?unique_id=${moduleUniqueId}&req_for=edit`,
        { id: ind.id, is_active: !ind.is_active },
        { headers: authHeaderObj() }
      );
      dispatch(setAlert({ type: "success", message: `Industry ${!ind.is_active ? "activated" : "deactivated"}` }));
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Toggle failed" }));
    }
  };

  const handleDeleteIndustry = async (ind) => {
    if (!window.confirm(`Delete industry "${ind.name}"? System will block deletion if EPCs or kits depend on it.`)) return;
    try {
      await axios.delete(`${API_URL}/industry-types/delete?unique_id=${moduleUniqueId}&req_for=delete`, {
        headers: authHeaderObj(),
        data: { id: ind.id },
      });
      dispatch(setAlert({ type: "success", message: "Industry deleted" }));
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Cannot delete industry" }));
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!catForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: catForm.name.trim(),
        industry_type_id: catForm.industry_type_id || null,
        sort_order: Number(catForm.sort_order) || 0,
        is_mandatory: Boolean(catForm.is_mandatory),
        is_active: Boolean(catForm.is_active),
        country_ids: catForm.country_ids,
      };
      if (editingCat) {
        await axios.put(`${API_URL}/project-types/update-category?unique_id=${moduleUniqueId}&req_for=edit`, { id: editingCat.id, ...payload }, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Project Category updated" }));
      } else {
        await axios.post(`${API_URL}/project-types/add-category?unique_id=${moduleUniqueId}&req_for=add`, payload, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Project Category created" }));
      }
      setCatModalOpen(false);
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save project category" }));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (cat) => {
    if (!window.confirm(`Delete project category "${cat.name}"?`)) return;
    try {
      await axios.delete(`${API_URL}/project-types/delete-category/${cat.id}?unique_id=${moduleUniqueId}&req_for=delete`, {
        headers: authHeaderObj(),
      });
      dispatch(setAlert({ type: "success", message: "Project Category deleted" }));
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Cannot delete category" }));
    }
  };

  const handleToggleCategoryStatus = async (cat) => {
    const nextActive = !(cat.is_active !== false);
    try {
      await axios.put(
        `${API_URL}/project-types/update-category?unique_id=${moduleUniqueId}&req_for=edit`,
        { id: cat.id, name: cat.name, is_active: nextActive },
        { headers: authHeaderObj() }
      );
      dispatch(setAlert({ type: "success", message: `Category "${cat.name}" marked ${nextActive ? "Active" : "Inactive"}` }));
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to toggle category status" }));
    }
  };

  const handleToggleSubcategoryStatus = async (sub) => {
    const nextActive = !(sub.is_active !== false);
    try {
      await axios.put(
        `${API_URL}/project-types/update-subcategory?unique_id=${moduleUniqueId}&req_for=edit`,
        { id: sub.id, is_active: nextActive },
        { headers: authHeaderObj() }
      );
      dispatch(setAlert({ type: "success", message: `Sub-Category "${sub.name}" marked ${nextActive ? "Active" : "Inactive"}` }));
      await fetchAll();
      onMasterChanged?.();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to toggle sub-category status" }));
    }
  };

  return (
    <div className="space-y-8">
      {/* INDUSTRIES TABLE */}
      <div className="bg-surface rounded-3xl border border-border p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-black text-text-primary">Industry Master Settings</h3>
            <p className="text-xs text-text-secondary">
              Configure Industry Codes, Country Applicability, Display Sequence, Mandatory flags, and Status.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => {
              setEditingInd(null);
              setIndForm({ name: "", code: "", description: "", sort_order: industries.length, is_mandatory: false, country_ids: [] });
              setIndModalOpen(true);
            }}
            className="rounded-xl text-xs"
          >
            <FaPlus className="mr-1.5" /> Add Industry
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[10px] uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="py-3 px-3">Seq</th>
                <th className="py-3 px-3">Industry Name</th>
                <th className="py-3 px-3">Code</th>
                <th className="py-3 px-3">Countries</th>
                <th className="py-3 px-3">Mandatory</th>
                <th className="py-3 px-3">Mapped Kits</th>
                <th className="py-3 px-3">Audit</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr><td colSpan={9} className="py-8 text-center text-text-secondary">Loading industries...</td></tr>
              ) : industries.map((ind) => (
                <tr key={ind.id} className="hover:bg-surface-hover/50">
                  <td className="py-3 px-3 font-bold text-text-secondary">{ind.sort_order ?? 0}</td>
                  <td className="py-3 px-3 font-bold text-text-primary">{ind.name}</td>
                  <td className="py-3 px-3">
                    <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono text-[10px] font-bold">
                      {ind.code || "AUTO"}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    {(!ind.country_ids || ind.country_ids.length === 0) ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 font-semibold">
                        <FaGlobe /> All Countries
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {ind.country_ids.map((cid) => (
                          <span key={cid} className="px-1.5 py-0.5 rounded bg-surface-hover border border-border text-[10px]">
                            {countryNameMap.get(String(cid)) || "Country"}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    {ind.is_mandatory ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 text-[10px] font-bold">Mandatory</span>
                    ) : (
                      <span className="text-text-muted text-[10px]">Optional</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-bold text-text-primary">{ind.mapped_kit_count || 0}</td>
                  <td className="py-3 px-3 text-[10px] text-text-secondary">
                    <div>By: {ind.created_by || "System"}</div>
                    {ind.updated_by && <div className="text-text-muted">Upd: {ind.updated_by}</div>}
                  </td>
                  <td className="py-3 px-3">
                    <button
                      onClick={() => handleToggleIndustry(ind)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold ${
                        ind.is_active ? "bg-emerald-500/10 text-emerald-600" : "bg-rose-500/10 text-rose-600"
                      }`}
                    >
                      {ind.is_active ? <FaToggleOn size={14} /> : <FaToggleOff size={14} />}
                      {ind.is_active ? "Active" : "Inactive"}
                    </button>
                  </td>
                  <td className="py-3 px-3 text-right space-x-2">
                    <button
                      onClick={() => {
                        setEditingInd(ind);
                        setIndForm({
                          name: ind.name || "",
                          code: ind.code || "",
                          description: ind.description || "",
                          sort_order: ind.sort_order ?? 0,
                          is_mandatory: Boolean(ind.is_mandatory),
                          country_ids: (ind.country_ids || []).map(String),
                        });
                        setIndModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg hover:bg-primary/10 text-primary"
                      title="Edit"
                    >
                      <FaEdit />
                    </button>
                    <button
                      onClick={() => handleDeleteIndustry(ind)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500"
                      title="Delete (Dependency Checked)"
                    >
                      <FaTrash />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* PROJECT CATEGORIES TABLE */}
      <div className="bg-surface rounded-3xl border border-border p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-black text-text-primary">Project Type / Category Settings</h3>
            <p className="text-xs text-text-secondary">
              Add, edit, or delete project categories mapped to industries with country & sequence rules.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => {
              setEditingCat(null);
              setCatForm({ name: "", industry_type_id: industries[0]?.id || "", sort_order: categories.length, is_mandatory: false, is_active: true, country_ids: [] });
              setCatModalOpen(true);
            }}
            className="rounded-xl text-xs"
          >
            <FaPlus className="mr-1.5" /> Add Project Category
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[10px] uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="py-3 px-3">Seq</th>
                <th className="py-3 px-3">Project Category</th>
                <th className="py-3 px-3">Industry</th>
                <th className="py-3 px-3">Mandatory</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {categories.map((cat) => {
                const indObj = industries.find((i) => String(i.id) === String(cat.industry_type_id));
                return (
                  <tr key={cat.id} className="hover:bg-surface-hover/50">
                    <td className="py-3 px-3 font-bold text-text-secondary">{cat.sort_order ?? 0}</td>
                    <td className="py-3 px-3 font-bold text-text-primary">{cat.name}</td>
                    <td className="py-3 px-3 text-text-secondary">{indObj?.name || "Unassigned"}</td>
                    <td className="py-3 px-3">{cat.is_mandatory ? "Mandatory" : "Optional"}</td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() => handleToggleCategoryStatus(cat)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer transition-colors ${cat.is_active !== false ? "bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20" : "bg-rose-500/10 text-rose-600 hover:bg-rose-500/20"}`}
                        title="Click to toggle Active / Inactive"
                      >
                        {cat.is_active !== false ? <FaToggleOn size={13} /> : <FaToggleOff size={13} />}
                        {cat.is_active !== false ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-right space-x-2">
                      <button
                        onClick={() => {
                          setEditingCat(cat);
                          setCatForm({
                            name: cat.name || "",
                            industry_type_id: cat.industry_type_id || "",
                            sort_order: cat.sort_order ?? 0,
                            is_mandatory: Boolean(cat.is_mandatory),
                            is_active: cat.is_active !== false,
                            country_ids: (cat.country_ids || []).map(String),
                          });
                          setCatModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg hover:bg-primary/10 text-primary"
                      >
                        <FaEdit />
                      </button>
                      <button
                        onClick={() => handleDeleteCategory(cat)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500"
                      >
                        <FaTrash />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* SUB-CATEGORY SETTINGS TABLE */}
      <div className="bg-surface rounded-3xl border border-border p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-black text-text-primary">Sub-Category Settings</h3>
            <p className="text-xs text-text-secondary">
              Toggle Active / Inactive for sub-categories under any Industry &amp; Category. Inactive sub-categories are hidden from Preferences and Website UI.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSubIndustryFilter("ALL")}
              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-all ${subIndustryFilter === "ALL" ? "bg-primary text-white" : "bg-surface-hover text-text-secondary hover:text-primary"}`}
            >
              All Industries
            </button>
            {industries.map((ind) => (
              <button
                key={ind.id}
                type="button"
                onClick={() => setSubIndustryFilter(String(ind.id))}
                className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-all ${subIndustryFilter === String(ind.id) ? "bg-primary text-white" : "bg-surface-hover text-text-secondary hover:text-primary"}`}
              >
                {ind.name}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[10px] uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="py-3 px-3">Sub-Category</th>
                <th className="py-3 px-3">Project Category</th>
                <th className="py-3 px-3">Industry</th>
                <th className="py-3 px-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {subcategories
                .filter((sub) => {
                  if (subIndustryFilter === "ALL") return true;
                  const catObj = categories.find((c) => String(c.id) === String(sub.category_id));
                  return String(catObj?.industry_type_id || "") === subIndustryFilter;
                })
                .map((sub) => {
                  const catObj = categories.find((c) => String(c.id) === String(sub.category_id));
                  const indObj = industries.find((i) => String(i.id) === String(catObj?.industry_type_id));
                  return (
                    <tr key={sub.id} className="hover:bg-surface-hover/50">
                      <td className="py-3 px-3 font-bold text-text-primary">{sub.name}</td>
                      <td className="py-3 px-3 text-text-secondary">{catObj?.name || "Unassigned"}</td>
                      <td className="py-3 px-3 text-text-secondary">{indObj?.name || "Unassigned"}</td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSubcategoryStatus(sub)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer transition-colors ${sub.is_active !== false ? "bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20" : "bg-rose-500/10 text-rose-600 hover:bg-rose-500/20"}`}
                          title="Click to toggle Active / Inactive"
                        >
                          {sub.is_active !== false ? <FaToggleOn size={13} /> : <FaToggleOff size={13} />}
                          {sub.is_active !== false ? "Active" : "Inactive"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* INDUSTRY DIALOG */}
      <Dialog isOpen={indModalOpen} onClose={() => setIndModalOpen(false)} title={editingInd ? "Edit Industry" : "Add Industry"} size="md">
        <form onSubmit={handleSaveIndustry} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <CustomInput label="Industry Name *" value={indForm.name} onChange={(e) => setIndForm({ ...indForm, name: e.target.value })} placeholder="e.g. Solar PV" />
            <CustomInput label="Industry Code (blank = auto-generate)" value={indForm.code} onChange={(e) => setIndForm({ ...indForm, code: e.target.value })} placeholder="Auto-generated" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <CustomInput label="Display Sequence" type="number" value={indForm.sort_order} onChange={(e) => setIndForm({ ...indForm, sort_order: e.target.value })} />
            <label className="flex items-center gap-2 text-xs font-bold text-text-primary mt-4 cursor-pointer">
              <input type="checkbox" checked={indForm.is_mandatory} onChange={(e) => setIndForm({ ...indForm, is_mandatory: e.target.checked })} />
              Mandatory Selection in EPC Onboarding
            </label>
          </div>
          {countries.length > 0 && (
            <div>
              <label className="block text-[10px] font-bold uppercase text-text-secondary mb-1.5">Country Applicability (leave unchecked for All Countries)</label>
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-2 rounded-xl border border-border">
                {countries.map((c) => {
                  const cid = String(c._id || c.id);
                  const checked = indForm.country_ids.includes(cid);
                  return (
                    <button type="button" key={cid} onClick={() => toggleCountryInForm(setIndForm, cid)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${checked ? "bg-primary text-white border-primary" : "bg-surface-hover text-text-secondary border-border"}`}>
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <CustomInput label="Description" value={indForm.description} onChange={(e) => setIndForm({ ...indForm, description: e.target.value })} placeholder="Optional description" />
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="secondary" onClick={() => setIndModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={saving}>Save Industry</Button>
          </div>
        </form>
      </Dialog>

      {/* CATEGORY DIALOG */}
      <Dialog isOpen={catModalOpen} onClose={() => setCatModalOpen(false)} title={editingCat ? "Edit Project Category" : "Add Project Category"} size="md">
        <form onSubmit={handleSaveCategory} className="space-y-4 pt-2">
          <CustomInput label="Category Name *" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="e.g. Residential Rooftop" />
          <div>
            <label className="block text-[10px] font-bold uppercase text-text-secondary mb-1">Parent Industry</label>
            <select
              value={catForm.industry_type_id}
              onChange={(e) => setCatForm({ ...catForm, industry_type_id: e.target.value })}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text-primary"
            >
              <option value="">-- Select Industry --</option>
              {industries.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <CustomInput label="Display Sequence" type="number" value={catForm.sort_order} onChange={(e) => setCatForm({ ...catForm, sort_order: e.target.value })} />
            <label className="flex items-center gap-2 text-xs font-bold mt-4 cursor-pointer">
              <input type="checkbox" checked={catForm.is_mandatory} onChange={(e) => setCatForm({ ...catForm, is_mandatory: e.target.checked })} />
              Mandatory
            </label>
            <label className="flex items-center gap-2 text-xs font-bold mt-4 cursor-pointer">
              <input type="checkbox" checked={catForm.is_active} onChange={(e) => setCatForm({ ...catForm, is_active: e.target.checked })} />
              Active
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="secondary" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={saving}>Save Category</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
