import { useState } from "react";
import {
  FaEdit,
  FaTrash,
  FaToggleOn,
  FaToggleOff,
  FaPlus,
  FaSlidersH,
  FaEye,
  FaLock,
  FaChevronDown,
  FaChevronRight,
} from "react-icons/fa";
import { getEpcTypeBadgeClass, MODE_META } from "./epcTypeUiHelpers";

function TypeRow({
  t,
  depth = 0,
  indexLabel,
  hasChildren,
  isExpanded,
  onToggleExpand,
  onEdit,
  onAddSubType,
  onToggleStatus,
  onDelete,
  onViewRecords,
}) {
  const mode = MODE_META[t.classification_mode] || MODE_META.manual_tag;

  return (
    <tr className={`hover:bg-slate-50/70 transition ${depth > 0 ? "bg-indigo-50/20" : ""}`}>
      <td className="py-3 px-4 text-center font-bold text-slate-400 text-[11px]">{indexLabel}</td>
      <td className="py-3 px-4">
        <div className="flex items-start gap-2" style={{ paddingLeft: `${depth * 24}px` }}>
          {hasChildren ? (
            <button
              type="button"
              onClick={() => onToggleExpand(String(t.id || t._id))}
              className="mt-1 p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              {isExpanded ? <FaChevronDown size={10} /> : <FaChevronRight size={10} />}
            </button>
          ) : (
            <span className="w-5 shrink-0 text-center text-slate-300 font-bold">
              {depth > 0 ? "↳" : ""}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${getEpcTypeBadgeClass(t.badge_color)}`}>
                {t.name}
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${mode.cls}`}>
                {mode.label}
              </span>
              {t.is_system && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                  <FaLock size={8} /> Core
                </span>
              )}
              {t.show_in_onboarding && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Onboarding Tag
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 line-clamp-2 max-w-xl">
              {t.rule_summary ? (
                <span className="font-mono text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                  {t.rule_summary}
                </span>
              ) : (
                t.description || "Assigned manually during onboarding or bulk upload"
              )}
            </div>
          </div>
        </div>
      </td>
      <td className="py-3 px-3 text-center">
        <span className="text-[11px] font-semibold text-slate-600">{t.category_name || t.category_code}</span>
      </td>
      <td className="py-3 px-3 text-center">
        <button
          type="button"
          onClick={() => onViewRecords(t, "epc_account")}
          className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg font-mono font-bold text-xs cursor-pointer"
        >
          {t.accounts_count || 0}
        </button>
      </td>
      <td className="py-3 px-3 text-center">
        <button
          type="button"
          onClick={() => onViewRecords(t, "epc_company")}
          className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg font-mono font-bold text-xs cursor-pointer"
        >
          {t.companies_count || 0}
        </button>
      </td>
      <td className="py-3 px-3 text-center">
        <button
          type="button"
          onClick={() => onViewRecords(t, "epc_lead")}
          className="px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-800 rounded-lg font-mono font-bold text-xs cursor-pointer"
        >
          {t.leads_count || 0}
        </button>
      </td>
      <td className="py-3 px-3 text-center">
        <button
          type="button"
          onClick={() => onViewRecords(t, "all")}
          className="px-2.5 py-1 bg-slate-900 hover:bg-blue-600 text-white rounded-lg font-mono font-bold text-xs cursor-pointer transition"
          title="Click to inspect real matching EPCs"
        >
          {t.total_unique_epcs || 0}
        </button>
      </td>
      <td className="py-3 px-3 text-center">
        <button
          type="button"
          onClick={() => onToggleStatus(t.id || t._id)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
            t.is_active
              ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
              : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
          }`}
        >
          {t.is_active ? <FaToggleOn className="text-sm" /> : <FaToggleOff className="text-sm" />}
          {t.is_active ? "Active" : "Inactive"}
        </button>
      </td>
      <td className="py-3 px-4 text-right">
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => onViewRecords(t, "all")}
            title="View matching EPCs"
            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg cursor-pointer"
          >
            <FaEye size={12} />
          </button>
          {(t.depth || 0) < 2 && (
            <button
              type="button"
              onClick={() => onAddSubType(t)}
              title="Add Sub-type inside this type"
              className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg cursor-pointer"
            >
              <FaPlus size={11} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit(t)}
            title="Edit Rules & Definition"
            className="inline-flex items-center gap-1 px-2 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] cursor-pointer"
          >
            <FaSlidersH size={11} /> Rules
          </button>
          {!t.is_system && (
            <button
              type="button"
              onClick={() => onDelete(t)}
              title="Delete EPC Type"
              className="p-1.5 bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded-lg cursor-pointer"
            >
              <FaTrash size={11} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export default function EpcTypeTreeTable({
  loading,
  types,
  onEdit,
  onAddSubType,
  onToggleStatus,
  onDelete,
  onViewRecords,
}) {
  const [expanded, setExpanded] = useState({});

  const toggleExpand = (id) => {
    setExpanded((prev) => ({ ...prev, [id]: prev[id] === false ? true : false }));
  };

  // Build parent -> children map from filtered list
  const byId = new Map(types.map((t) => [String(t.id || t._id), t]));
  const childrenMap = new Map();
  const roots = [];
  types.forEach((t) => {
    const pid = t.parent_type_id ? String(t.parent_type_id) : "";
    if (pid && byId.has(pid)) {
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid).push(t);
    } else {
      roots.push(t);
    }
  });

  const renderRows = (nodes, depth = 0, prefix = "") => {
    const rows = [];
    nodes.forEach((node, idx) => {
      const nid = String(node.id || node._id);
      const children = childrenMap.get(nid) || [];
      const isExpanded = expanded[nid] !== false; // default expanded so hierarchy is immediately visible!
      const label = prefix ? `${prefix}.${idx + 1}` : `${idx + 1}`;
      rows.push(
        <TypeRow
          key={nid}
          t={node}
          depth={depth}
          indexLabel={label}
          hasChildren={children.length > 0}
          isExpanded={isExpanded}
          onToggleExpand={toggleExpand}
          onEdit={onEdit}
          onAddSubType={onAddSubType}
          onToggleStatus={onToggleStatus}
          onDelete={onDelete}
          onViewRecords={onViewRecords}
        />
      );
      if (children.length > 0 && isExpanded) {
        rows.push(...renderRows(children, depth + 1, label));
      }
    });
    return rows;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/90 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
              <th className="py-3.5 px-4 w-12 text-center">#</th>
              <th className="py-3.5 px-4">EPC Type / Sub-type & Active Rule</th>
              <th className="py-3.5 px-3 text-center">Category</th>
              <th className="py-3.5 px-3 text-center">Accounts</th>
              <th className="py-3.5 px-3 text-center">DB Upload</th>
              <th className="py-3.5 px-3 text-center">Leads</th>
              <th className="py-3.5 px-3 text-center">Unique Total</th>
              <th className="py-3.5 px-3 text-center">Status</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-slate-400">
                  Loading live EPC types & database counts...
                </td>
              </tr>
            ) : roots.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-slate-400">
                  No EPC types match your current filter.
                </td>
              </tr>
            ) : (
              renderRows(roots, 0, "")
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
