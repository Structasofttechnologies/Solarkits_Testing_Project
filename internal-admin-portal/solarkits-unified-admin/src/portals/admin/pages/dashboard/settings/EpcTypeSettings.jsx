import { useState, useEffect, useCallback, useMemo } from "react";
import { useDispatch } from "react-redux";
import axios from "axios";
import {
  FaUserCheck,
  FaPlus,
  FaSearch,
  FaSyncAlt,
  FaTrash,
  FaLayerGroup,
  FaSlidersH,
  FaMapMarkedAlt,
  FaTable,
  FaThLarge,
  FaExclamationTriangle,
  FaEdit,
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import PageHeader from "@/components/PageHeader";
import { authHeaderObj } from "@/app/authHeader";
import {
  getEpcTypeBadgeClass,
  getCategoryIcon,
  MODE_META,
} from "./components/epc-types/epcTypeUiHelpers";
import CategoryModal from "./components/epc-types/CategoryModal";
import RuleBuilderDrawer from "./components/epc-types/RuleBuilderDrawer";
import EpcTypeTreeTable from "./components/epc-types/EpcTypeTreeTable";
import RegionAreaNumberingPanel from "./components/epc-types/RegionAreaNumberingPanel";
import MatchedEpcsDrawer from "./components/epc-types/MatchedEpcsDrawer";

export { getEpcTypeBadgeClass };

const API_URL = import.meta.env.VITE_API_URL;

export default function EpcTypeSettings() {
  const dispatch = useDispatch();

  const [categories, setCategories] = useState([]);
  const [types, setTypes] = useState([]);
  const [regionBreakdown, setRegionBreakdown] = useState(null);
  const [ruleSchema, setRuleSchema] = useState(null);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [summary, setSummary] = useState({
    total_categories: 0,
    active_categories: 0,
    total_types: 0,
    active_types: 0,
    total_unique_epcs: 0,
    verified_epcs: 0,
    experienced_epcs: 0,
    new_verified_epcs: 0,
    gst_date_pending_epcs: 0,
    buyer_epcs: 0,
    urban_epcs: 0,
    rural_epcs: 0,
    pending_gst_region_epcs: 0,
    needs_location_tag_epcs: 0,
  });

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Filters & Views
  const [activeCategory, setActiveCategory] = useState("all"); // 'all' | 'tagging_source' | 'database_gst' | 'region' | custom
  const [viewMode, setViewMode] = useState("table"); // 'table' | 'cards' | 'region'
  const [countMode, setCountMode] = useState("multi"); // 'multi' | 'exclusive'
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");

  // Modals / Drawers
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [savingCategory, setSavingCategory] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingType, setEditingType] = useState(null);
  const [drawerDefaultCategory, setDrawerDefaultCategory] = useState("tagging_source");
  const [drawerDefaultParentId, setDrawerDefaultParentId] = useState("");
  const [savingType, setSavingType] = useState(false);

  const [drilldownTarget, setDrilldownTarget] = useState(null);
  const [deleteDialog, setDeleteDialog] = useState({ isOpen: false, typeId: null, typeName: "", isCategory: false });

  const fetchAll = useCallback(async ({ force = false } = {}) => {
    setLoading(true);
    try {
      const [listRes, schemaRes] = await Promise.all([
        axios.get(`${API_URL}/epc-types/list`, {
          params: {
            count_mode: countMode,
            ...(force ? { force: "true" } : {}),
          },
          headers: { ...authHeaderObj() },
        }),
        ruleSchema
          ? Promise.resolve({ data: { status: "success", data: ruleSchema } })
          : axios.get(`${API_URL}/epc-types/rule-schema`, { headers: { ...authHeaderObj() } }).catch(() => null),
      ]);

      if (listRes.data?.status === "success") {
        setCategories(listRes.data.categories || []);
        setTypes(listRes.data.data || []);
        setRegionBreakdown(listRes.data.region_breakdown || null);
        setLastSyncedAt(listRes.data.last_synced_at || null);
        if (listRes.data.summary) setSummary(listRes.data.summary);
      }
      if (schemaRes?.data?.status === "success" && schemaRes.data.data) {
        setRuleSchema(schemaRes.data.data);
      }
    } catch (err) {
      console.error("Failed to fetch EPC types:", err);
      dispatch(
        setAlert({
          type: "error",
          message: err.response?.data?.message || "Failed to load EPC classification engine",
        })
      );
    } finally {
      setLoading(false);
    }
  }, [countMode, dispatch, ruleSchema]);

  useEffect(() => {
    fetchAll();
  }, [countMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await axios.post(`${API_URL}/epc-types/sync`, {}, { headers: { ...authHeaderObj() } });
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "EPC classifications synced with real database!" }));
        await fetchAll({ force: true });
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Sync failed" }));
    } finally {
      setSyncing(false);
    }
  };

  // Save Category
  const handleSaveCategory = async (payload) => {
    setSavingCategory(true);
    try {
      if (editingCategory) {
        const res = await axios.put(`${API_URL}/epc-types/categories/${editingCategory.id || editingCategory._id}`, payload, {
          headers: { ...authHeaderObj() },
        });
        if (res.data?.status === "success") {
          dispatch(setAlert({ type: "success", message: "Category updated!" }));
          setCatModalOpen(false);
          fetchAll({ force: true });
        }
      } else {
        const res = await axios.post(`${API_URL}/epc-types/categories`, payload, {
          headers: { ...authHeaderObj() },
        });
        if (res.data?.status === "success") {
          dispatch(setAlert({ type: "success", message: "New category created!" }));
          setCatModalOpen(false);
          setActiveCategory(res.data.data?.code || "all");
          fetchAll({ force: true });
        }
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save category" }));
    } finally {
      setSavingCategory(false);
    }
  };

  // Save Type / Sub-type & Rules
  const handleSaveType = async (payload) => {
    setSavingType(true);
    try {
      if (editingType) {
        const res = await axios.put(`${API_URL}/epc-types/update/${editingType.id || editingType._id}`, payload, {
          headers: { ...authHeaderObj() },
        });
        if (res.data?.status === "success") {
          dispatch(setAlert({ type: "success", message: "EPC type & rules updated!" }));
          setDrawerOpen(false);
          fetchAll({ force: true });
        }
      } else {
        const res = await axios.post(`${API_URL}/epc-types/create`, payload, {
          headers: { ...authHeaderObj() },
        });
        if (res.data?.status === "success") {
          dispatch(setAlert({ type: "success", message: "New EPC type created!" }));
          setDrawerOpen(false);
          fetchAll({ force: true });
        }
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save EPC type" }));
    } finally {
      setSavingType(false);
    }
  };

  // Toggle Status
  const handleToggleStatus = async (typeId) => {
    try {
      const res = await axios.put(`${API_URL}/epc-types/toggle/${typeId}`, {}, { headers: { ...authHeaderObj() } });
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: res.data.message }));
        fetchAll({ force: true });
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to toggle status" }));
    }
  };

  // Confirm Delete
  const handleConfirmDelete = async () => {
    if (!deleteDialog.typeId) return;
    try {
      const url = deleteDialog.isCategory
        ? `${API_URL}/epc-types/categories/${deleteDialog.typeId}`
        : `${API_URL}/epc-types/delete/${deleteDialog.typeId}`;
      const res = await axios.delete(url, { headers: { ...authHeaderObj() } });
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: res.data.message || "Deleted successfully!" }));
        setDeleteDialog({ isOpen: false, typeId: null, typeName: "", isCategory: false });
        if (deleteDialog.isCategory) setActiveCategory("all");
        fetchAll({ force: true });
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Delete failed" }));
    }
  };

  const filteredTypes = useMemo(() => {
    return types.filter((t) => {
      if (activeCategory !== "all" && t.category_code !== activeCategory) return false;
      if (statusFilter === "active" && !t.is_active) return false;
      if (statusFilter === "inactive" && t.is_active) return false;
      if (modeFilter !== "all" && t.classification_mode !== modeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          (t.name || "").toLowerCase().includes(q) ||
          (t.code || "").toLowerCase().includes(q) ||
          (t.description || "").toLowerCase().includes(q) ||
          (t.rule_summary || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [types, activeCategory, statusFilter, modeFilter, search]);

  const activeCategoryObj = activeCategory === "all" ? null : categories.find((c) => c.code === activeCategory);

  return (
    <div className="space-y-5 pb-24 w-full px-4 sm:px-6">
      {/* Header */}
      <PageHeader
        title="EPC Types & Rules Engine"
        subtitle="Single control center for Tagging & Source, Database & GST (Verified → Experienced / New), and GST-Verified Region (Urban / Rural) EPC classifications."
        icon={FaUserCheck}
        stats={[
          { label: "Total DB EPCs", value: summary.total_unique_epcs || 0, description: `${summary.active_types || 0} active rules/tags` },
          { label: "Verified (Exp / New)", value: `${summary.verified_epcs || 0}`, description: `Exp: ${summary.experienced_epcs || 0} • New: ${summary.new_verified_epcs || 0}` },
          { label: "Urban / Rural", value: `${summary.urban_epcs || 0} / ${summary.rural_epcs || 0}`, description: "GST-verified area split" },
        ]}
      />

      {/* GST Date Pending Alert */}
      {summary.gst_date_pending_epcs > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs">
          <div className="flex items-center gap-2 text-indigo-900">
            <FaExclamationTriangle className="text-indigo-600 shrink-0" />
            <span>
              <b>{summary.gst_date_pending_epcs}</b> Admin-verified EPC(s) are missing their GST registration date, so they are held in <b>GST Date Pending</b> instead of being mislabeled as Experienced or New.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDrilldownTarget({ bucket: "gst_date_pending", title: "GST Date Pending (Verified EPCs)" })}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer"
          >
            Inspect Records
          </button>
        </div>
      )}

      {/* Primary 3 Category Filter Tabs (+ Custom Categories + Add Category) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setActiveCategory("all"); if (viewMode === "region") setViewMode("table"); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-2 ${
              activeCategory === "all"
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            <FaLayerGroup size={11} /> All Categories
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${activeCategory === "all" ? "bg-white/20" : "bg-slate-200 text-slate-700"}`}>
              {types.length}
            </span>
          </button>

          {categories.map((cat) => {
            const Icon = getCategoryIcon(cat.icon);
            const active = activeCategory === cat.code;
            return (
              <button
                key={cat.code}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.code);
                  if (cat.code === "region") setViewMode("region");
                  else if (viewMode === "region") setViewMode("table");
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-2 ${
                  active
                    ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                    : "bg-white text-slate-700 border-slate-200 hover:border-blue-300"
                }`}
              >
                <Icon size={11} />
                {cat.name}
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                  {cat.types_count || 0}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => { setEditingCategory(null); setCatModalOpen(true); }}
          className="px-3 py-2 rounded-xl text-xs font-bold border border-dashed border-blue-400 text-blue-700 hover:bg-blue-50 cursor-pointer inline-flex items-center gap-1.5"
        >
          <FaPlus size={10} /> New Category
        </button>
      </div>

      {/* Selected Category Description Bar */}
      {activeCategoryObj && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="font-bold text-slate-800 flex items-center gap-2">
              {activeCategoryObj.name}
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-600">
                {activeCategoryObj.match_mode === "highest_priority" ? "Exclusive Priority" : "Multi-match"}
              </span>
            </div>
            <p className="text-slate-500 mt-0.5">{activeCategoryObj.description}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setEditingCategory(activeCategoryObj); setCatModalOpen(true); }}
              className="px-2.5 py-1.5 bg-white border border-slate-200 hover:border-blue-300 rounded-lg font-bold text-slate-700 cursor-pointer inline-flex items-center gap-1"
            >
              <FaEdit size={11} /> Edit Category
            </button>
            {!activeCategoryObj.is_system && (
              <button
                type="button"
                onClick={() =>
                  setDeleteDialog({
                    isOpen: true,
                    typeId: activeCategoryObj.id || activeCategoryObj._id,
                    typeName: activeCategoryObj.name,
                    isCategory: true,
                  })
                }
                className="px-2.5 py-1.5 bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 rounded-lg font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <FaTrash size={10} /> Delete
              </button>
            )}
          </div>
        </div>
      )}

      {/* Control Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
            <input
              type="text"
              placeholder="Search type, rule, description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
          >
            <option value="all">All Modes</option>
            <option value="rule">Auto Rule</option>
            <option value="manual_tag">Manual Tag</option>
            <option value="hybrid">Hybrid</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>

          <select
            value={countMode}
            onChange={(e) => setCountMode(e.target.value)}
            title="Switch between Funnel (multi-match) and Waterfall (exclusive) counts"
            className="px-3 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-800"
          >
            <option value="multi">Count: Multi-match (Funnel)</option>
            <option value="exclusive">Count: Exclusive Priority</option>
          </select>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              title="Tree Table View"
              className={`p-1.5 rounded-lg cursor-pointer ${viewMode === "table" ? "bg-white text-blue-600 shadow-2xs" : "text-slate-500"}`}
            >
              <FaTable size={12} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              title="Cards View"
              className={`p-1.5 rounded-lg cursor-pointer ${viewMode === "cards" ? "bg-white text-blue-600 shadow-2xs" : "text-slate-500"}`}
            >
              <FaThLarge size={12} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("region")}
              title="Region Area Numbering View"
              className={`p-1.5 rounded-lg cursor-pointer ${viewMode === "region" ? "bg-white text-emerald-600 shadow-2xs" : "text-slate-500"}`}
            >
              <FaMapMarkedAlt size={12} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            title={lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : "Sync now"}
          >
            <FaSyncAlt className={syncing || loading ? "animate-spin" : ""} size={11} />
            {syncing ? "Syncing..." : "Sync DB"}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingType(null);
              setDrawerDefaultCategory(activeCategory === "all" ? "tagging_source" : activeCategory);
              setDrawerDefaultParentId("");
              setDrawerOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
          >
            <FaPlus size={11} /> Add EPC Type
          </button>
        </div>
      </div>

      {/* Main Content View */}
      {viewMode === "region" ? (
        <RegionAreaNumberingPanel
          regionBreakdown={regionBreakdown}
          onOpenBucket={(bucket, title) => setDrilldownTarget({ bucket, title })}
          onOpenDistrict={(stateName, districtName, areaType) =>
            setDrilldownTarget({
              typeId: "all",
              state_name: stateName,
              district_name: districtName,
              area_type: areaType,
              title: `${districtName}, ${stateName} (${areaType.toUpperCase()})`,
            })
          }
        />
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredTypes.map((t) => {
            const mode = MODE_META[t.classification_mode] || MODE_META.manual_tag;
            return (
              <div
                key={t.id || t._id}
                className={`p-4 rounded-2xl border transition ${
                  t.is_active ? "bg-white border-slate-200 hover:shadow-md" : "bg-slate-50 border-slate-200/70 opacity-60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${getEpcTypeBadgeClass(t.badge_color)}`}>
                      {t.name}
                    </span>
                    <div className="text-[10px] text-slate-400 font-semibold mt-1">
                      {t.category_name}{t.parent_type_id ? " • Sub-type" : ""}
                    </div>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${mode.cls}`}>
                    {mode.label}
                  </span>
                </div>

                <div className="text-[11px] text-slate-500 mt-2.5 line-clamp-2 min-h-[32px]">
                  {t.rule_summary || t.description || "Manual tag"}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setDrilldownTarget({ typeId: t.id || t._id, title: t.name, ruleSummary: t.rule_summary })}
                    className="text-left cursor-pointer"
                  >
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Unique EPCs</span>
                    <span className="text-xl font-black text-slate-900">{t.total_unique_epcs || 0}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEditingType(t); setDrawerOpen(true); }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-[11px] cursor-pointer"
                  >
                    <FaSlidersH size={10} /> Edit Rules
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EpcTypeTreeTable
          loading={loading}
          types={filteredTypes}
          onEdit={(t) => { setEditingType(t); setDrawerOpen(true); }}
          onAddSubType={(parent) => {
            setEditingType(null);
            setDrawerDefaultCategory(parent.category_code);
            setDrawerDefaultParentId(String(parent.id || parent._id));
            setDrawerOpen(true);
          }}
          onToggleStatus={handleToggleStatus}
          onDelete={(t) =>
            setDeleteDialog({
              isOpen: true,
              typeId: t.id || t._id,
              typeName: t.name,
              isCategory: false,
            })
          }
          onViewRecords={(t, source) =>
            setDrilldownTarget({
              typeId: t.id || t._id,
              source,
              title: `${t.name}${source && source !== "all" ? ` (${source})` : ""}`,
              ruleSummary: t.rule_summary,
            })
          }
        />
      )}

      {/* Modals & Drawers */}
      <CategoryModal
        isOpen={catModalOpen}
        editingCategory={editingCategory}
        onClose={() => setCatModalOpen(false)}
        onSave={handleSaveCategory}
        saving={savingCategory}
      />

      <RuleBuilderDrawer
        isOpen={drawerOpen}
        editingType={editingType}
        defaultCategoryCode={drawerDefaultCategory}
        defaultParentId={drawerDefaultParentId}
        categories={categories}
        allTypes={types}
        ruleSchema={ruleSchema}
        onClose={() => setDrawerOpen(false)}
        onSave={handleSaveType}
        saving={savingType}
      />

      <MatchedEpcsDrawer
        target={drilldownTarget}
        onClose={() => setDrilldownTarget(null)}
      />

      {deleteDialog.isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto text-lg">
              <FaTrash />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Delete {deleteDialog.isCategory ? "Category" : "EPC Type"}?
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-700">"{deleteDialog.typeName}"</span>? Existing EPC records retain their historical tags.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteDialog({ isOpen: false, typeId: null, typeName: "", isCategory: false })}
                className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold rounded-xl text-xs flex-1 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs flex-1 cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
