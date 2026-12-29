import {
  FaTag,
  FaDatabase,
  FaMapMarkedAlt,
  FaLayerGroup,
  FaAward,
  FaFilter,
} from "react-icons/fa";

export const BADGE_COLORS = [
  { value: "purple", label: "Purple", bg: "bg-purple-100 text-purple-800 border-purple-200", dot: "bg-purple-500" },
  { value: "blue", label: "Blue", bg: "bg-blue-100 text-blue-800 border-blue-200", dot: "bg-blue-500" },
  { value: "emerald", label: "Emerald", bg: "bg-emerald-100 text-emerald-800 border-emerald-200", dot: "bg-emerald-500" },
  { value: "amber", label: "Amber", bg: "bg-amber-100 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  { value: "teal", label: "Teal", bg: "bg-teal-100 text-teal-800 border-teal-200", dot: "bg-teal-500" },
  { value: "indigo", label: "Indigo", bg: "bg-indigo-100 text-indigo-800 border-indigo-200", dot: "bg-indigo-500" },
  { value: "rose", label: "Rose", bg: "bg-rose-100 text-rose-800 border-rose-200", dot: "bg-rose-500" },
];

export function getEpcTypeBadgeClass(color) {
  const found = BADGE_COLORS.find((c) => c.value === color);
  return found ? found.bg : "bg-slate-100 text-slate-700 border-slate-200";
}

export function getEpcTypeDotClass(color) {
  const found = BADGE_COLORS.find((c) => c.value === color);
  return found ? found.dot : "bg-slate-400";
}

export function getCategoryIcon(iconKey) {
  switch (iconKey) {
    case "tag": return FaTag;
    case "database": return FaDatabase;
    case "map": return FaMapMarkedAlt;
    case "award": return FaAward;
    case "filter": return FaFilter;
    default: return FaLayerGroup;
  }
}

export const MODE_META = {
  rule: { label: "Auto Rule", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  manual_tag: { label: "Manual Tag", cls: "bg-purple-50 text-purple-700 border-purple-200" },
  hybrid: { label: "Hybrid (Rule + Tag)", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
};

export const SOURCE_BADGE = {
  epc_account: { label: "Account", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  epc_company: { label: "DB Upload", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  epc_lead: { label: "Lead", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  lead_master_epc: { label: "Marketing EPC", cls: "bg-purple-50 text-purple-700 border-purple-200" },
};

export const AREA_BADGE = {
  urban: { label: "Urban", cls: "bg-teal-50 text-teal-700 border-teal-200" },
  rural: { label: "Rural", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  mixed: { label: "Mixed", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  unclassified: { label: "Unclassified", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

export const slugifyClient = (str) =>
  String(str || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
