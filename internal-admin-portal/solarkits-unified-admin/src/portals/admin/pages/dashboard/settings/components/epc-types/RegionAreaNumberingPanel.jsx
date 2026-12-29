import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaMapMarkedAlt, FaChevronDown, FaChevronRight, FaExternalLinkAlt, FaExclamationTriangle } from "react-icons/fa";
import { AREA_BADGE } from "./epcTypeUiHelpers";

export default function RegionAreaNumberingPanel({ regionBreakdown, onOpenBucket, onOpenDistrict }) {
  const navigate = useNavigate();
  const [openStates, setOpenStates] = useState({});

  const summary = regionBreakdown?.summary || {
    urban_total: 0,
    rural_total: 0,
    needs_location_tag_total: 0,
    pending_gst_verification_total: 0,
    total_gst_verified: 0,
  };
  const states = regionBreakdown?.states || [];

  const toggleState = (key) => {
    setOpenStates((prev) => ({ ...prev, [key]: prev[key] === false ? true : false }));
  };

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-teal-50/70 border border-teal-200 rounded-2xl p-4">
          <div className="text-[10px] font-bold uppercase text-teal-700 tracking-wider">Urban EPCs (GST Verified)</div>
          <div className="text-2xl font-black text-teal-900 mt-1">{summary.urban_total}</div>
        </div>
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4">
          <div className="text-[10px] font-bold uppercase text-amber-700 tracking-wider">Rural EPCs (GST Verified)</div>
          <div className="text-2xl font-black text-amber-900 mt-1">{summary.rural_total}</div>
        </div>
        <button
          type="button"
          onClick={() => onOpenBucket("needs_location_tag", "Needs Location Tag (GST Verified)")}
          className="text-left bg-orange-50/70 border border-orange-200 hover:bg-orange-100/70 rounded-2xl p-4 cursor-pointer transition"
        >
          <div className="text-[10px] font-bold uppercase text-orange-700 tracking-wider">Mixed / Untagged Area</div>
          <div className="text-2xl font-black text-orange-900 mt-1">{summary.needs_location_tag_total}</div>
          <div className="text-[10px] text-orange-700 mt-0.5">Click to view EPCs</div>
        </button>
        <button
          type="button"
          onClick={() => onOpenBucket("pending_gst_region", "Pending GST Verification")}
          className="text-left bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-2xl p-4 cursor-pointer transition"
        >
          <div className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Pending GST Confirmation</div>
          <div className="text-2xl font-black text-slate-800 mt-1">{summary.pending_gst_verification_total}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Excluded per strict GST rule</div>
        </button>
      </div>

      {/* Action Banner */}
      {summary.needs_location_tag_total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
          <div className="flex items-center gap-2.5 text-amber-900">
            <FaExclamationTriangle className="text-amber-600 shrink-0" />
            <span>
              <b>{summary.needs_location_tag_total}</b> GST-verified EPC(s) are in districts/pincodes marked <b>Mixed</b> or <b>Unassigned</b>. Tag those districts as Urban or Rural in Location Settings to classify them automatically.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate("/admin-panel/settings/location-setting")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs cursor-pointer"
          >
            Open Setup Location <FaExternalLinkAlt size={10} />
          </button>
        </div>
      )}

      {/* State -> District Area Numbering Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <FaMapMarkedAlt className="text-emerald-600" />
            Area-Wise EPC Numbering (GST State Code → District → Urban / Rural)
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            {summary.total_gst_verified} GST-Verified EPCs mapped across {states.length} state(s)
          </span>
        </div>

        {states.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            No GST-confirmed & Admin-verified EPCs found yet for region numbering.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {states.map((st) => {
              const stKey = `${st.gst_state_code}_${st.state_name}`;
              const isOpen = openStates[stKey] !== false;
              return (
                <div key={stKey}>
                  <button
                    type="button"
                    onClick={() => toggleState(stKey)}
                    className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/80 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      {isOpen ? <FaChevronDown className="text-slate-400 text-[10px]" /> : <FaChevronRight className="text-slate-400 text-[10px]" />}
                      <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[11px] font-bold">
                        {st.gst_state_code}
                      </span>
                      <span className="font-bold text-sm text-slate-800">{st.state_name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                        Urban: {st.urban_count}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                        Rural: {st.rural_count}
                      </span>
                      {st.unclassified_count > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          Untagged: {st.unclassified_count}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        Total: {st.total_verified_epcs}
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-4 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {st.districts.map((d) => {
                          const badge = AREA_BADGE[d.area_type] || AREA_BADGE.unclassified;
                          return (
                            <button
                              key={`${d.area_code}_${d.district_name}`}
                              type="button"
                              onClick={() => onOpenDistrict(st.state_name, d.district_name, d.area_type)}
                              className="p-3 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 text-left transition cursor-pointer flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                    {d.area_code}
                                  </span>
                                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="font-bold text-xs text-slate-800 mt-1 truncate">
                                  {d.district_name}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-lg font-black text-slate-900 leading-none">{d.count}</div>
                                <div className="text-[10px] text-slate-400 mt-0.5">EPCs</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
