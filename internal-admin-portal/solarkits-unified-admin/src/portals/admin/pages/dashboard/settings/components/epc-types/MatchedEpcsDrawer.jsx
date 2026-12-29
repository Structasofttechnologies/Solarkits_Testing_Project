import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { FaTimes, FaSearch, FaSyncAlt } from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import { SOURCE_BADGE, AREA_BADGE, getEpcTypeBadgeClass } from "./epcTypeUiHelpers";

const API_URL = import.meta.env.VITE_API_URL;

export default function MatchedEpcsDrawer({ target, onClose }) {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const loadRecords = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    try {
      const idPath = target.bucket ? "bucket" : (target.typeId || "all");
      const params = {
        page,
        limit: 20,
        ...(target.bucket ? { bucket: target.bucket } : {}),
        ...(target.source && target.source !== "all" ? { source: target.source } : {}),
        ...(target.state_name ? { state_name: target.state_name } : {}),
        ...(target.district_name ? { district_name: target.district_name } : {}),
        ...(target.area_type ? { area_type: target.area_type } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      };
      const res = await axios.get(`${API_URL}/epc-types/${idPath}/records`, {
        params,
        headers: { ...authHeaderObj() },
      });
      if (res.data?.status === "success") {
        setRows(res.data.data || []);
        setPagination(res.data.pagination || { page: 1, pages: 1, total: 0 });
      }
    } catch (err) {
      console.error("Failed to fetch matched EPC records:", err);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [target, page, search]);

  useEffect(() => {
    setPage(1);
    setSearch("");
  }, [target?.typeId, target?.bucket, target?.district_name]);

  useEffect(() => {
    if (target) loadRecords();
  }, [target, loadRecords]);

  if (!target) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-4xl h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">{target.title || "Matched EPCs"}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {pagination.total} real database record(s)
              {target.ruleSummary ? ` • Rule: ${target.ruleSummary}` : ""}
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

        <div className="px-6 py-3 border-b border-slate-100 flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, GSTIN, email, district, tag..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={loadRecords}
            className="p-2 border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-50 cursor-pointer"
            title="Refresh"
          >
            <FaSyncAlt className={loading ? "animate-spin" : ""} size={12} />
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] sticky top-0 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">EPC & Sources</th>
                <th className="py-2.5 px-3">GST & Age</th>
                <th className="py-2.5 px-3">Area</th>
                <th className="py-2.5 px-3">Matched Types</th>
                <th className="py-2.5 px-3 text-center">Orders</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <FaSyncAlt className="animate-spin mx-auto mb-2 text-blue-600" />
                    Loading EPC records...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    No matching EPC records found.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const areaBadge = AREA_BADGE[r.gst_area_type] || AREA_BADGE.unclassified;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{r.company_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.phone || r.email || "No contact"}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(r.entity_sources || []).map((src) => {
                            const sb = SOURCE_BADGE[src] || { label: src, cls: "bg-slate-100 text-slate-600 border-slate-200" };
                            return (
                              <span key={src} className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${sb.cls}`}>
                                {sb.label}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {r.gstin ? (
                          <div>
                            <div className="font-mono font-semibold text-slate-800">{r.gstin}</div>
                            <div className="text-[10px] text-slate-500">
                              {r.gst_verification_status}
                              {r.gst_age_known ? ` • ${r.gst_age_days} days` : " • date pending"}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">No GSTIN</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-800 font-semibold">
                          {r.district_name || "—"}{r.state_name ? `, ${r.state_name}` : ""}
                        </div>
                        <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${areaBadge.cls}`}>
                          {areaBadge.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          {(r.matched_type_names || []).map((mt) => (
                            <span key={mt.code} className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${getEpcTypeBadgeClass(mt.badge_color)}`}>
                              {mt.name}
                            </span>
                          ))}
                        </div>
                        {r.matched_reasons?.length > 0 && (
                          <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                            {r.matched_reasons.join(" • ")}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-slate-800">
                        {r.lifetime_orders_count || 0}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="text-slate-500">
            Page <b>{pagination.page}</b> of <b>{pagination.pages}</b> ({pagination.total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
