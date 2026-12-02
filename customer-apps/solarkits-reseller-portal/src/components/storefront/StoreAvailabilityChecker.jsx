import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FiMapPin,
  FiSearch,
  FiCheckCircle,
  FiAlertTriangle,
  FiArrowRight,
  FiClock,
  FiX,
  FiCheck,
  FiLayers,
} from "react-icons/fi";
import api from "../../services/api";

export default function StoreAvailabilityChecker({ onOpenLeadModal, storeAvailabilityConfig }) {
  const [statesList, setStatesList] = useState([]);
  const [loadingStates, setLoadingStates] = useState(true);
  const [selectedState, setSelectedState] = useState("");
  const [clustersList, setClustersList] = useState([]);
  const [loadingClusters, setLoadingClusters] = useState(false);
  const [selectedClusterId, setSelectedClusterId] = useState("");
  const [pincode, setPincode] = useState("");
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const [apiError, setApiError] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);

  const badgeText = storeAvailabilityConfig?.badge_text || "Live Territory Availability Checker";
  const heading = storeAvailabilityConfig?.heading || "Check Franchise Availability in Your Cluster or Pincode";
  const subtitle = storeAvailabilityConfig?.subtitle || "We grant protected territorial dealership rights per franchise cluster. Check your cluster status to secure exclusive regional wholesale distribution.";

  const selectedStateObj = useMemo(
    () => statesList.find((s) => s.name === selectedState) || null,
    [statesList, selectedState]
  );

  const selectedCluster = useMemo(
    () => clustersList.find((c) => String(c._id) === String(selectedClusterId)) || null,
    [clustersList, selectedClusterId]
  );

  // Fetch live states from Franchisee Cluster Management
  useEffect(() => {
    let active = true;
    setLoadingStates(true);
    api
      .get("/india/v1/franchise-clusters/states")
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setStatesList(rows);
        if (rows.length > 0) {
          const defaultState = rows.find((s) => s.name?.toLowerCase() === "maharashtra") || rows[0];
          setSelectedState(defaultState.name);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error("[StoreAvailabilityChecker] Failed to load states:", err?.message);
        setApiError("Unable to load states from server. Please refresh and try again.");
      })
      .finally(() => {
        if (active) setLoadingStates(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch live clusters from Admin Panel -> Franchisee Cluster Management when state changes
  useEffect(() => {
    if (!selectedState) {
      setClustersList([]);
      setSelectedClusterId("");
      return;
    }

    let active = true;
    setLoadingClusters(true);
    setResult(null);
    setApiError("");

    const params = selectedStateObj?._id
      ? { state_id: selectedStateObj._id }
      : { state_name: selectedState };

    api
      .get("/india/v1/franchise-clusters/list", { params })
      .then((res) => {
        if (!active) return;
        const raw = Array.isArray(res.data?.data) ? res.data.data : [];
        const activeClusters = raw.filter((c) => c.is_active !== false);
        setClustersList(activeClusters);
        setSelectedClusterId(activeClusters.length > 0 ? activeClusters[0]._id : "");
      })
      .catch((err) => {
        if (!active) return;
        console.error("[StoreAvailabilityChecker] Failed to load clusters:", err?.message);
        setClustersList([]);
        setSelectedClusterId("");
        setApiError("Unable to load clusters for the selected state.");
      })
      .finally(() => {
        if (active) setLoadingClusters(false);
      });

    return () => {
      active = false;
    };
  }, [selectedState, selectedStateObj]);

  const handleCheck = async (e) => {
    if (e) e.preventDefault();
    if (!selectedState || !selectedCluster) return;

    setChecking(true);
    setResult(null);
    setApiError("");

    try {
      const response = await api.get("/india/v1/reseller/territory/availability", {
        params: {
          territory_level: "cluster",
          state: selectedState,
          state_id: selectedStateObj?._id || undefined,
          cluster_id: selectedCluster._id,
          cluster_name: selectedCluster.cluster_name,
          cluster_code: selectedCluster.cluster_code,
          pincode: pincode.trim() || undefined,
        },
      });

      if (response.data && response.data.status === "success" && response.data.data) {
        setResult(response.data.data);
        setIsModalOpen(true);
      } else {
        throw new Error("Invalid response format");
      }
    } catch (err) {
      console.error("[StoreAvailabilityChecker] Availability check failed:", err?.message);
      setApiError("Unable to verify cluster availability right now. Please try again.");
    } finally {
      setChecking(false);
    }
  };

  const buildLeadPayload = (isWaitlist) => {
    const clusterName = result?.cluster_name || selectedCluster?.cluster_name || "";
    const clusterCode = result?.cluster_code || selectedCluster?.cluster_code || "";
    const clusterId = result?.cluster_id || selectedCluster?._id || "";
    const primaryDistrict =
      (Array.isArray(result?.district_names) && result.district_names[0]) ||
      (Array.isArray(selectedCluster?.district_names) && selectedCluster.district_names[0]) ||
      result?.district ||
      "";
    const stateName = result?.state || selectedState;
    const areaLabel = clusterName || primaryDistrict || stateName;

    return {
      state: stateName,
      clusterId,
      clusterName,
      clusterCode,
      district: primaryDistrict,
      pincode: result?.pincode || pincode,
      requiredConfig: isWaitlist
        ? `Priority Waitlist / Adjacent Cluster Request for ${areaLabel}, ${stateName}`
        : `Franchise Application for ${areaLabel}, ${stateName}`,
    };
  };

  const handleApplyFromModal = () => {
    setIsModalOpen(false);
    if (onOpenLeadModal && result) {
      const isWaitlist = result.status === "ALLOCATED" || result.is_available === false;
      onOpenLeadModal(
        buildLeadPayload(isWaitlist),
        isWaitlist ? "territory_review" : "franchise_apply"
      );
    }
  };

  return (
    <section id="store-availability" className="py-16 sm:py-24 bg-slate-50 text-slate-900 border-t border-slate-200/80 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Header */}
        <div className="text-center max-w-3xl mx-auto space-y-3 sm:space-y-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 shadow-xs">
            <FiMapPin className="text-[#253880]" size={14} />
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-[#253880]">
              {badgeText}
            </span>
          </div>

          <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
            {heading}
          </h2>

          <p className="text-xs sm:text-base text-slate-600 font-normal max-w-2xl mx-auto leading-relaxed">
            {subtitle}
          </p>
        </div>

        {/* Checker Card Container */}
        <div className="max-w-4xl mx-auto mt-10 sm:mt-14">
          <div className="rounded-3xl bg-white border border-slate-200 shadow-xl p-6 sm:p-10 space-y-6">

            {/* Input Form */}
            <form onSubmit={handleCheck} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 items-end">

              {/* State Dropdown */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                  Select State
                </label>
                <select
                  value={selectedState}
                  onChange={(e) => setSelectedState(e.target.value)}
                  disabled={loadingStates || statesList.length === 0}
                  className="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#253880] shadow-xs cursor-pointer font-medium disabled:opacity-60"
                >
                  {loadingStates ? (
                    <option value="">Loading states...</option>
                  ) : statesList.length === 0 ? (
                    <option value="">No states available</option>
                  ) : (
                    statesList.map((st) => (
                      <option key={st._id || st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Cluster Dropdown */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                  Select Cluster
                </label>
                <select
                  value={selectedClusterId}
                  onChange={(e) => setSelectedClusterId(e.target.value)}
                  disabled={loadingClusters || clustersList.length === 0}
                  className="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#253880] shadow-xs cursor-pointer font-medium disabled:opacity-60"
                >
                  {loadingClusters ? (
                    <option value="">Loading clusters...</option>
                  ) : clustersList.length === 0 ? (
                    <option value="">No clusters in this state</option>
                  ) : (
                    clustersList.map((clu) => (
                      <option key={clu._id} value={clu._id}>
                        {clu.cluster_name}{clu.cluster_code ? ` (${clu.cluster_code})` : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Pincode (Optional / Exact) */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                  Pincode (Optional)
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                  placeholder="e.g. 411001"
                  className="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#253880] shadow-xs font-medium"
                />
              </div>

              {/* Action Button */}
              <div>
                <button
                  type="submit"
                  disabled={checking || loadingClusters || !selectedCluster}
                  className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#253880] to-[#1d2c66] hover:from-[#1d2c66] hover:to-[#253880] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {checking ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <FiSearch size={14} />
                  )}
                  <span>{checking ? "Verifying..." : "Check Availability"}</span>
                </button>
              </div>
            </form>

            {selectedCluster && Array.isArray(selectedCluster.district_names) && selectedCluster.district_names.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <FiLayers size={13} className="text-[#253880]" />
                <span className="font-semibold text-slate-600">Covered Districts:</span>
                <span>{selectedCluster.district_names.join(", ")}</span>
              </div>
            )}

            {apiError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {apiError}
              </div>
            )}

            {/* Results Display Box on Page */}
            <AnimatePresence>
              {result && (
                <motion.div
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 15 }}
                  className="pt-4 border-t border-slate-100"
                >
                  {/* Status 1: AVAILABLE */}
                  {(result.status === "AVAILABLE" || (result.is_available && result.status !== "LIMITED")) && (
                    <div className="p-5 sm:p-6 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                            <FiCheckCircle size={20} />
                          </div>
                          <div>
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-200/80 text-emerald-900 text-[10px] font-black uppercase tracking-wider">
                              CLUSTER STATUS: 100% AVAILABLE
                            </span>
                            <h3 className="text-base sm:text-lg font-black text-slate-900 mt-1">
                              Franchise Opportunity is Available in {result.cluster_name || result.district}, {result.state}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {result.notes || "Exclusive wholesale & dealership authorization license is open."} Hub: <strong>{result.hub || `Regional ${result.state} Hub`}</strong>.
                            </p>
                            {Array.isArray(result.district_names) && result.district_names.length > 0 && (
                              <p className="text-[11px] text-emerald-800 font-medium mt-1">
                                Covered Districts: {result.district_names.join(", ")}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => setIsModalOpen(true)}
                            className="px-3.5 py-2.5 rounded-xl border border-emerald-300 text-emerald-800 bg-white hover:bg-emerald-100/50 font-bold text-xs transition-all cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            onClick={() => onOpenLeadModal(buildLeadPayload(false), "franchise_apply")}
                            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer"
                          >
                            <span>Apply Now →</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Status 2: LIMITED / UNDER REVIEW */}
                  {result.status === "LIMITED" && (
                    <div className="p-5 sm:p-6 rounded-2xl bg-amber-50 border border-amber-200 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="h-10 w-10 rounded-xl bg-[#F49222] text-white flex items-center justify-center shrink-0 shadow-xs">
                            <FiAlertTriangle size={20} />
                          </div>
                          <div>
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[10px] font-black uppercase tracking-wider">
                              CLUSTER STATUS: LIMITED / FAST-TRACK REVIEW
                            </span>
                            <h3 className="text-base sm:text-lg font-black text-slate-900 mt-1">
                              High Demand in {result.cluster_name || result.district}, {result.state} (1 Slot Remaining)
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {result.notes || "Submissions undergo fast-track director evaluation within 48 hours."}
                            </p>
                            {Array.isArray(result.district_names) && result.district_names.length > 0 && (
                              <p className="text-[11px] text-amber-900 font-medium mt-1">
                                Covered Districts: {result.district_names.join(", ")}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => setIsModalOpen(true)}
                            className="px-3.5 py-2.5 rounded-xl border border-amber-300 text-amber-900 bg-white hover:bg-amber-100/50 font-bold text-xs transition-all cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            onClick={() => onOpenLeadModal(buildLeadPayload(false), "territory_review")}
                            className="px-5 py-2.5 rounded-xl bg-[#F49222] hover:bg-[#D97E15] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 cursor-pointer"
                          >
                            <span>Request Review →</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Status 3: ALLOCATED */}
                  {(result.status === "ALLOCATED" || result.is_available === false) && (
                    <div className="p-5 sm:p-6 rounded-2xl bg-slate-100 border border-slate-200 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="h-10 w-10 rounded-xl bg-slate-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                            <FiClock size={20} />
                          </div>
                          <div>
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[10px] font-black uppercase tracking-wider">
                              CLUSTER STATUS: CURRENTLY ASSIGNED
                            </span>
                            <h3 className="text-base sm:text-lg font-black text-slate-900 mt-1">
                              This cluster is currently assigned to authorized partners
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {result.cluster_name || result.district} is at active capacity. Join our Priority Waitlist or request adjacent cluster expansion.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => setIsModalOpen(true)}
                            className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-700 bg-white hover:bg-slate-200/60 font-bold text-xs transition-all cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            onClick={() => onOpenLeadModal(buildLeadPayload(true), "territory_review")}
                            className="px-5 py-2.5 rounded-xl bg-[#253880] hover:bg-[#1d2c66] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
                          >
                            <span>Join Priority Waitlist →</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

          </div>
        </div>

      </div>

      {/* ─────────────────────────────────────────────────────────────────────────────
          INTERACTIVE AVAILABILITY RESULT POPUP MODAL (AVAILABLE & UNAVAILABLE)
          ───────────────────────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {isModalOpen && result && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-xl w-full overflow-hidden relative"
            >
              {/* Close Button */}
              <button
                onClick={() => setIsModalOpen(false)}
                className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <FiX size={18} />
              </button>

              {/* ── CASE 1: TERRITORY IS AVAILABLE ───────────────────────────── */}
              {(result.status === "AVAILABLE" || (result.is_available && result.status !== "LIMITED")) && (
                <div>
                  {/* Modal Header */}
                  <div className="p-6 sm:p-8 bg-gradient-to-br from-emerald-600 to-teal-700 text-white relative overflow-hidden">
                    <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-15 pointer-events-none">
                      <FiCheckCircle size={160} />
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-white text-[10px] font-black uppercase tracking-wider mb-3">
                      <FiCheck size={12} className="stroke-[3]" />
                      Territory Available for Franchise
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black tracking-tight">
                      🎉 Great News! {result.cluster_name || selectedCluster?.cluster_name || result.district} is Open
                    </h3>
                    <p className="text-xs sm:text-sm text-emerald-100 mt-1 font-medium">
                      Exclusive Cluster Dealership License is available in {result.state || selectedState}.
                    </p>
                  </div>

                  {/* Modal Body */}
                  <div className="p-6 sm:p-8 space-y-6">
                    {/* Location Summary Pill */}
                    <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black">
                          <FiMapPin size={20} />
                        </div>
                        <div>
                          <div className="text-xs text-emerald-800 font-bold uppercase tracking-wider">Requested Cluster</div>
                          <div className="text-base font-black text-slate-900">
                            {result.cluster_name || selectedCluster?.cluster_name || result.district}, {result.state || selectedState} {result.pincode ? `(${result.pincode})` : ""}
                          </div>
                          {Array.isArray(result.district_names) && result.district_names.length > 0 && (
                            <div className="text-[11px] text-emerald-800 font-medium mt-0.5">
                              Districts: {result.district_names.join(", ")}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-emerald-200 text-emerald-900 text-xs font-black">
                        100% Free
                      </span>
                    </div>

                    {/* Highlights List */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Included Dealership Privileges:
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-700">
                        <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                          <div><strong>Exclusive 1-License Protection:</strong> No other franchise partner will be authorized in your assigned territory.</div>
                        </div>
                        <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                          <div><strong>Factory-Direct Wholesale Pricing:</strong> High-margin Solar BOS Combo Kits delivered directly from {result.hub || `Regional ${result.state} Hub`}.</div>
                        </div>
                        <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                          <div><strong>Fast 24-Hr Onboarding:</strong> Dedicated Business Development Executive (BDE) assigned for setup and marketing.</div>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                      <button
                        onClick={handleApplyFromModal}
                        className="w-full sm:flex-1 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <span>Apply for Franchise Dealership Now</span>
                        <FiArrowRight size={15} />
                      </button>
                      <button
                        onClick={() => setIsModalOpen(false)}
                        className="w-full sm:w-auto py-3.5 px-5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer transition-all"
                      >
                        Check Another Area
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── CASE 2: TERRITORY IS ALLOCATED / UNAVAILABLE ────────────── */}
              {(result.status === "ALLOCATED" || result.is_available === false) && (
                <div>
                  {/* Modal Header */}
                  <div className="p-6 sm:p-8 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white relative overflow-hidden">
                    <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-10 pointer-events-none">
                      <FiClock size={160} />
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-[10px] font-black uppercase tracking-wider mb-3">
                      <FiAlertTriangle size={12} />
                      Territory Currently Assigned
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black tracking-tight">
                      📍 {result.cluster_name || selectedCluster?.cluster_name || result.district} is Currently Allocated
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300 mt-1 font-medium">
                      An authorized franchise partner already holds exclusive rights in this cluster.
                    </p>
                  </div>

                  {/* Modal Body */}
                  <div className="p-6 sm:p-8 space-y-6">
                    {/* Location Summary Pill */}
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-700 text-white flex items-center justify-center font-black">
                          <FiMapPin size={20} />
                        </div>
                        <div>
                          <div className="text-xs text-slate-500 font-bold uppercase tracking-wider">Checked Cluster</div>
                          <div className="text-base font-black text-slate-900">
                            {result.cluster_name || selectedCluster?.cluster_name || result.district}, {result.state || selectedState}
                          </div>
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-black">
                        Active License
                      </span>
                    </div>

                    {/* Explanation and Alternative Options */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Next Steps & Alternative Solutions:
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-700">
                        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-100">
                          <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5 font-bold text-[10px]">1</div>
                          <div><strong>Join Priority Waitlist:</strong> Be first in line if the current partner expands, transfers rights, or if secondary quota opens.</div>
                        </div>
                        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                          <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5 font-bold text-[10px]">2</div>
                          <div><strong>Request Adjacent Territory:</strong> Unlocked bordering districts in {result.state || selectedState} are ready for instant reservation.</div>
                        </div>
                        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-purple-50/70 border border-purple-100">
                          <div className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center shrink-0 mt-0.5 font-bold text-[10px]">3</div>
                          <div><strong>State Master Franchise Option:</strong> Apply for state-level supervisory rights covering multiple regional districts.</div>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                      <button
                        onClick={handleApplyFromModal}
                        className="w-full sm:flex-1 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#253880] to-[#1d2c66] hover:from-[#1d2c66] hover:to-[#253880] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <span>Join Priority Waitlist / Request Adjacent Area</span>
                        <FiArrowRight size={15} />
                      </button>
                      <button
                        onClick={() => setIsModalOpen(false)}
                        className="w-full sm:w-auto py-3.5 px-5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer transition-all"
                      >
                        Check Another Cluster
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── CASE 3: TERRITORY IS LIMITED / UNDER EVALUATION ─────────── */}
              {result.status === "LIMITED" && (
                <div>
                  {/* Modal Header */}
                  <div className="p-6 sm:p-8 bg-gradient-to-br from-amber-500 via-orange-500 to-[#F49222] text-white relative overflow-hidden">
                    <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-15 pointer-events-none">
                      <FiAlertTriangle size={160} />
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-white text-[10px] font-black uppercase tracking-wider mb-3">
                      <FiClock size={12} />
                      Fast-Track Evaluation Active
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black tracking-tight">
                      ⚡ High Demand in {result.cluster_name || selectedCluster?.cluster_name || result.district}
                    </h3>
                    <p className="text-xs sm:text-sm text-amber-100 mt-1 font-medium">
                      1 License slot remains under active director evaluation.
                    </p>
                  </div>

                  {/* Modal Body */}
                  <div className="p-6 sm:p-8 space-y-6">
                    {/* Location Summary Pill */}
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center font-black">
                          <FiMapPin size={20} />
                        </div>
                        <div>
                          <div className="text-xs text-amber-800 font-bold uppercase tracking-wider">Cluster</div>
                          <div className="text-base font-black text-slate-900">
                            {result.cluster_name || selectedCluster?.cluster_name || result.district}, {result.state || selectedState}
                          </div>
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-amber-200 text-amber-900 text-xs font-black">
                        1 Slot Left
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      We have received recent inquiries for this revenue territory. Priority is awarded to applicants who complete the online verification and initial consultation earliest.
                    </p>

                    {/* Actions */}
                    <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                      <button
                        onClick={handleApplyFromModal}
                        className="w-full sm:flex-1 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <span>Submit Fast-Track Application</span>
                        <FiArrowRight size={15} />
                      </button>
                      <button
                        onClick={() => setIsModalOpen(false)}
                        className="w-full sm:w-auto py-3.5 px-5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer transition-all"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </div>
              )}

            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </section>
  );
}

