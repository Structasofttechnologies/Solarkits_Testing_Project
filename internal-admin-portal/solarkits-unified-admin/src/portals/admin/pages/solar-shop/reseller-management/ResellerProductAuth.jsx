import { useState, useEffect, useCallback, useMemo } from "react";
import { useDispatch } from "react-redux";
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from "framer-motion";
import axios from "axios";
import {
  FiPackage,
  FiSearch,
  FiLoader,
  FiCheckCircle,
  FiXCircle,
  FiShield,
  FiGrid,
  FiList,
  FiFilter,
  FiRefreshCw,
  FiMapPin,
  FiInfo,
  FiCheck,
  FiAlertCircle,
  FiLayers,
  FiEye,
  FiEyeOff,
  FiSliders,
} from "react-icons/fi";
import { FaWarehouse, FaSolarPanel } from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import { getAdminApiBaseUrl } from "@/utils/resolveApiUrl";
import { setAlert } from "../../../features/alert.slice";
import ToggleButton from "@/components/ToggleButton";
import IndiaChoroplethMap from "../franchisee-clusters/components/IndiaChoroplethMap";

const API_BASE = getAdminApiBaseUrl();

export default function ResellerProductAuth() {
  const dispatch = useDispatch();

  // ── 1. Filter States ────────────────────────────────────────────────────────
  const [warehouseOptions, setWarehouseOptions] = useState([]);
  const [states, setStates] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [mapCoverage, setMapCoverage] = useState([]);

  const [selectedWarehouse, setSelectedWarehouse] = useState("");
  const [selectedState, setSelectedState] = useState("");
  const [selectedCluster, setSelectedCluster] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // 'all' | 'authorized' | 'restricted'
  const [viewMode, setViewMode] = useState("table"); // 'table' (default) | 'grid'

  // ── 2. Kit Data States ──────────────────────────────────────────────────────
  const [kits, setKits] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loadingFilters, setLoadingFilters] = useState(true);
  const [loadingKits, setLoadingKits] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  // Cluster Pricing & Variant/BOS Authorization Modal State
  const [pricingModalKit, setPricingModalKit] = useState(null);
  const [pricingRules, setPricingRules] = useState([]);
  const [modalVariants, setModalVariants] = useState([]);
  const [modalBosGroups, setModalBosGroups] = useState([]);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingForm, setPricingForm] = useState({
    warehouse_id: "",
    routing_priority: 1,
    variant_id: "",
    bos_group_id: "",
    is_authorized: true,
    is_variant_authorized: true,
    is_bos_authorized: true,
    standard_price: "",
    cluster_selling_price: "",
    special_price: "",
    valid_from: "",
    valid_to: "",
    is_price_mandatory: false,
    notes: ""
  });

  const openClusterPricingModal = async (kit) => {
    setPricingModalKit(kit);
    setPricingForm({
      warehouse_id: selectedWarehouse || kit.warehouse_id || "",
      routing_priority: 1,
      variant_id: "",
      bos_group_id: "",
      is_authorized: kit.is_authorized !== false,
      is_variant_authorized: true,
      is_bos_authorized: true,
      standard_price: kit.selling_price_cached || "",
      cluster_selling_price: kit.selling_price_cached || "",
      special_price: "",
      valid_from: "",
      valid_to: "",
      is_price_mandatory: false,
      notes: ""
    });
    try {
      const res = await axios.get(
        `${API_BASE}/solarshop/kit-cluster-auth/cluster-pricing?combo_kit_id=${kit.id || kit._id}${selectedCluster ? `&cluster_id=${selectedCluster}` : ""}`,
        { headers: authHeaderObj() }
      );
      setPricingRules(res.data?.data || []);
      setModalVariants(res.data?.meta?.available_variants || []);
      setModalBosGroups(res.data?.meta?.available_bos_groups || []);
    } catch {
      setPricingRules([]);
      setModalVariants([]);
      setModalBosGroups([]);
    }
  };

  const handleSaveClusterPricing = async (e) => {
    e.preventDefault();
    const isAllClusters = !selectedCluster;
    if (!selectedState || !pricingModalKit || (isAllClusters && availableClusters.length === 0)) {
      dispatch(setAlert({ type: "error", message: "Please select a State with active clusters first." }));
      return;
    }
    try {
      setPricingSaving(true);
      const stateObj = states.find((s) => (s.name || "").toLowerCase() === selectedState.toLowerCase());
      const clusterObj = isAllClusters
        ? null
        : clusters.find((c) => String(c._id || c.id) === String(selectedCluster));
      await axios.post(
        `${API_BASE}/solarshop/kit-cluster-auth/upsert-cluster-pricing`,
        {
          state_id: stateObj?.id || stateObj?._id || selectedState,
          state_name: stateObj?.name || selectedState || "State",
          cluster_id: isAllClusters ? "all" : selectedCluster,
          apply_to_all_clusters: isAllClusters,
          cluster_ids: isAllClusters ? availableClusters.map((c) => c.id || c.cluster_id) : undefined,
          cluster_code: clusterObj?.cluster_code || "ALL",
          cluster_name: clusterObj?.cluster_name || "All Clusters",
          district_id: isAllClusters ? null : (selectedDistrict || null),
          warehouse_id: pricingForm.warehouse_id || null,
          routing_priority: Number(pricingForm.routing_priority || 1),
          combo_kit_id: pricingModalKit.id || pricingModalKit._id,
          variant_id: pricingForm.variant_id || null,
          bos_group_id: pricingForm.bos_group_id || null,
          is_authorized: Boolean(pricingForm.is_authorized),
          is_variant_authorized: Boolean(pricingForm.is_variant_authorized),
          is_bos_authorized: Boolean(pricingForm.is_bos_authorized),
          standard_price: pricingForm.standard_price !== "" ? Number(pricingForm.standard_price) : null,
          cluster_selling_price: pricingForm.cluster_selling_price !== "" ? Number(pricingForm.cluster_selling_price) : null,
          special_price: pricingForm.special_price !== "" ? Number(pricingForm.special_price) : null,
          valid_from: pricingForm.valid_from || null,
          valid_to: pricingForm.valid_to || null,
          is_price_mandatory: Boolean(pricingForm.is_price_mandatory),
          notes: pricingForm.notes || ""
        },
        { headers: authHeaderObj() }
      );
      dispatch(
        setAlert({
          type: "success",
          message: isAllClusters
            ? `Cluster pricing & authorization saved across all ${availableClusters.length} clusters!`
            : "Cluster pricing & authorization saved!"
        })
      );
      const res = await axios.get(
        `${API_BASE}/solarshop/kit-cluster-auth/cluster-pricing?combo_kit_id=${pricingModalKit.id || pricingModalKit._id}${selectedCluster ? `&cluster_id=${selectedCluster}` : ""}`,
        { headers: authHeaderObj() }
      );
      setPricingRules(res.data?.data || []);
      fetchClusterKits();
      refreshMapCoverage();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save cluster pricing." }));
    } finally {
      setPricingSaving(false);
    }
  };

  // ── 3. Fetch Initial Masters (States, Clusters, Districts, Map Summary) ─────
  const fetchFilterMasters = useCallback(async () => {
    setLoadingFilters(true);
    try {
      const headers = authHeaderObj();
      const [filterRes, mapRes] = await Promise.allSettled([
        axios.get(`${API_BASE}/reseller-mgmt/product-auth/filter-options`, { headers }),
        axios.get(`${API_BASE}/reseller-mgmt/product-auth/map-coverage-summary`, { headers })
      ]);

      let initialStates = [];
      let initialClusters = [];

      if (filterRes.status === "fulfilled" && filterRes.value.data?.status === "success") {
        const d = filterRes.value.data.data;
        initialStates = d.states || [];
        initialClusters = d.clusters || [];
        setWarehouseOptions(d.warehouses || []);
        setStates(initialStates);
        setClusters(initialClusters);
        setDistricts(d.districts || []);

        if (initialStates.length > 0 && !selectedState) {
          const firstState = initialStates[0];
          setSelectedState(firstState.name);

          // Find first cluster in first state
          const firstCluster = (firstState.clusters && firstState.clusters[0]) ||
            initialClusters.find(c => c.state_name?.toLowerCase() === firstState.name.toLowerCase());
          if (firstCluster) {
            setSelectedCluster(firstCluster.id || firstCluster.cluster_id);
          }
        }
      }

      if (mapRes.status === "fulfilled" && mapRes.value.data?.status === "success") {
        setMapCoverage(mapRes.value.data.data || []);
      }
    } catch (err) {
      console.error("[KitClusterAuth] Error loading filter masters:", err);
      dispatch(setAlert({ type: "error", message: "Failed to load state & cluster masters" }));
    } finally {
      setLoadingFilters(false);
    }
  }, [dispatch, selectedState]);

  useEffect(() => {
    fetchFilterMasters();
  }, []);

  // Cascaded states based on selected warehouse (only states with active clusters mapped to that warehouse)
  const availableStates = useMemo(() => {
    if (!selectedWarehouse) return states;

    const matchingClusters = clusters.filter(c =>
      Array.isArray(c.warehouse_ids) && c.warehouse_ids.includes(selectedWarehouse)
    );

    return states
      .map(s => {
        const stateKey = (s.name || "").trim().toLowerCase();
        const stateClusters = matchingClusters.filter(
          c =>
            (c.state_name || "").trim().toLowerCase() === stateKey ||
            (c.state_id && c.state_id === s.id)
        );
        return {
          ...s,
          cluster_count: stateClusters.length
        };
      })
      .filter(s => s.cluster_count > 0);
  }, [states, clusters, selectedWarehouse]);

  // Cascaded clusters based on selected warehouse & selected state with sequential numbering and active kit counters
  const availableClusters = useMemo(() => {
    let list = clusters;
    if (selectedWarehouse) {
      list = list.filter(
        c => Array.isArray(c.warehouse_ids) && c.warehouse_ids.includes(selectedWarehouse)
      );
    }
    if (selectedState) {
      list = list.filter(
        c => (c.state_name || "").toLowerCase() === selectedState.toLowerCase()
      );
    }

    return list.map((c, index) => {
      const covObj = mapCoverage.find(
        mc => mc.cluster_id?.toString() === (c.id || c.cluster_id)?.toString()
      );
      const totalKits = covObj?.total_kits ?? 0;
      const authorizedKits = covObj?.authorized_kits ?? 0;
      const restrictedKits = covObj?.restricted_kits ?? 0;
      const coverageStatus = covObj?.coverage_status || "unconfigured";

      return {
        ...c,
        cluster_number: index + 1,
        total_kits: totalKits,
        authorized_kits: authorizedKits,
        restricted_kits: restrictedKits,
        coverage_status: coverageStatus,
      };
    });
  }, [clusters, selectedWarehouse, selectedState, mapCoverage]);

  // When selected warehouse changes, cascade state -> active cluster -> reset district
  const handleWarehouseChange = (newWarehouseId) => {
    setSelectedWarehouse(newWarehouseId);
    setSelectedDistrict("");

    const matchingClusters = newWarehouseId
      ? clusters.filter(c => Array.isArray(c.warehouse_ids) && c.warehouse_ids.includes(newWarehouseId))
      : clusters;

    if (matchingClusters.length === 0) {
      setSelectedState("");
      setSelectedCluster("");
      return;
    }

    const validStateNames = new Set(
      matchingClusters.map(c => (c.state_name || "").trim().toLowerCase()).filter(Boolean)
    );
    const keepCurrentState = selectedState && validStateNames.has(selectedState.trim().toLowerCase());
    const nextState = keepCurrentState ? selectedState : (matchingClusters[0].state_name || "");
    setSelectedState(nextState);

    const stateClusters = matchingClusters.filter(
      c => (c.state_name || "").trim().toLowerCase() === nextState.trim().toLowerCase()
    );
    if (stateClusters.length > 0) {
      setSelectedCluster(stateClusters[0].id || stateClusters[0].cluster_id);
    } else {
      setSelectedCluster("");
    }
  };

  // When selected state changes, auto-select first active cluster (respecting selectedWarehouse)
  const handleStateChange = (newStateName) => {
    setSelectedState(newStateName);
    setSelectedDistrict("");
    const matchedClusters = clusters.filter(c => {
      const stateMatch = (c.state_name || "").toLowerCase() === newStateName.toLowerCase();
      if (!stateMatch) return false;
      if (selectedWarehouse) {
        return Array.isArray(c.warehouse_ids) && c.warehouse_ids.includes(selectedWarehouse);
      }
      return true;
    });
    if (matchedClusters.length > 0) {
      setSelectedCluster(matchedClusters[0].id || matchedClusters[0].cluster_id);
    } else {
      setSelectedCluster("");
    }
  };

  // Selected cluster object
  const currentClusterObj = useMemo(() => {
    return (
      availableClusters.find(
        c => (c.id || c.cluster_id)?.toString() === selectedCluster?.toString()
      ) ||
      clusters.find(
        c => (c.id || c.cluster_id)?.toString() === selectedCluster?.toString()
      )
    );
  }, [availableClusters, clusters, selectedCluster]);

  // Cascaded districts for selected cluster (resolved to real GeoLevel2 IDs)
  const availableDistricts = useMemo(() => {
    if (!currentClusterObj) return [];
    const clusterDistrictIds = new Set((currentClusterObj.district_ids || []).map(String));
    if (clusterDistrictIds.size > 0) {
      const byId = districts.filter(d => clusterDistrictIds.has(d.id?.toString()));
      if (byId.length > 0) return byId;
    }

    const clusterDistrictNames = (currentClusterObj.district_names || []).map(n => n.trim().toLowerCase());
    if (clusterDistrictNames.length > 0) {
      const nameSet = new Set(clusterDistrictNames);
      const stateId = currentClusterObj.state_id?.toString();
      const matched = districts.filter(
        d => nameSet.has((d.name || "").trim().toLowerCase()) && (!stateId || d.state_id === stateId)
      );
      if (matched.length > 0) return matched;
    }

    return districts.filter(
      d => d.cluster_id?.toString() === selectedCluster?.toString()
    );
  }, [currentClusterObj, districts, selectedCluster]);

  // ── 4. Fetch Kits for Selected Cluster / State / District / Warehouse ───────
  const fetchClusterKits = useCallback(async () => {
    if (!selectedCluster && !selectedState) return;

    setLoadingKits(true);
    try {
      const headers = authHeaderObj();
      const params = {
        state_name: selectedState,
        cluster_id: selectedCluster
      };
      if (selectedDistrict) {
        params.district_id = selectedDistrict;
      }
      if (selectedWarehouse) {
        params.warehouse_id = selectedWarehouse;
      }

      const res = await axios.get(`${API_BASE}/reseller-mgmt/product-auth/cluster-kits`, {
        headers,
        params
      });

      if (res.data?.status === "success") {
        setKits(res.data.data.kits || []);
        setWarehouses(res.data.data.warehouses || []);
      }
    } catch (err) {
      console.error("[KitClusterAuth] Error fetching cluster kits:", err);
      dispatch(setAlert({ type: "error", message: "Failed to load kits for selected cluster" }));
    } finally {
      setLoadingKits(false);
    }
  }, [selectedCluster, selectedState, selectedDistrict, selectedWarehouse, dispatch]);

  useEffect(() => {
    fetchClusterKits();
  }, [fetchClusterKits]);

  const refreshMapCoverage = useCallback(async () => {
    try {
      const mapRes = await axios.get(`${API_BASE}/reseller-mgmt/product-auth/map-coverage-summary`, {
        headers: authHeaderObj()
      });
      if (mapRes.data?.status === "success") {
        setMapCoverage(mapRes.data.data || []);
      }
    } catch {}
  }, []);

  // ── 5. Toggle Individual Kit Authorization ──────────────────────────────────
  const handleToggleKit = async (kit, newAuthorizedState) => {
    const isAllClusters = !selectedCluster;
    if (!isAllClusters && !currentClusterObj) return;
    if (isAllClusters && availableClusters.length === 0) return;

    setActionLoadingId(kit.id);

    // Optimistic UI Update
    setKits(prev =>
      prev.map(k => (k.id === kit.id ? {
        ...k,
        is_authorized: newAuthorizedState,
        cluster_scope_summary: isAllClusters && k.cluster_scope_summary
          ? {
              ...k.cluster_scope_summary,
              authorized_clusters: newAuthorizedState ? k.cluster_scope_summary.total_clusters : 0,
              restricted_clusters: newAuthorizedState ? 0 : k.cluster_scope_summary.total_clusters,
              all_authorized: newAuthorizedState,
              all_restricted: !newAuthorizedState
            }
          : k.cluster_scope_summary
      } : k))
    );

    try {
      const headers = authHeaderObj();
      const payload = isAllClusters
        ? {
            state_name: selectedState,
            warehouse_id: selectedWarehouse || null,
            cluster_id: "all",
            apply_to_all_clusters: true,
            cluster_ids: availableClusters.map(c => c.id || c.cluster_id),
            combo_kit_id: kit.combo_kit_id || kit.id,
            is_authorized: newAuthorizedState
          }
        : {
            state_id: currentClusterObj.state_id,
            state_name: currentClusterObj.state_name || selectedState,
            cluster_id: currentClusterObj.id || currentClusterObj.cluster_id,
            cluster_code: currentClusterObj.cluster_code,
            cluster_name: currentClusterObj.cluster_name,
            combo_kit_id: kit.combo_kit_id || kit.id,
            is_authorized: newAuthorizedState,
            district_id: selectedDistrict || null,
            district_name: selectedDistrict || null
          };

      const res = await axios.post(
        `${API_BASE}/reseller-mgmt/product-auth/toggle-auth`,
        payload,
        { headers }
      );

      if (res.data?.status === "success") {
        dispatch(
          setAlert({
            type: newAuthorizedState ? "success" : "info",
            message: isAllClusters
              ? `${kit.kit_name} is now ${newAuthorizedState ? "Active (Visible)" : "Hidden (Suppressed)"} across all ${availableClusters.length} clusters in ${selectedState}`
              : `${kit.kit_name} is now ${newAuthorizedState ? "Active (Visible)" : "Hidden (Suppressed)"} in Solar Store for ${currentClusterObj.cluster_name}`
          })
        );
        refreshMapCoverage();
      }
    } catch (err) {
      console.error("[KitClusterAuth] Error toggling kit:", err);
      fetchClusterKits();
      dispatch(
        setAlert({
          type: "error",
          message: err.response?.data?.message || "Failed to update kit authorization"
        })
      );
    } finally {
      setActionLoadingId(null);
    }
  };

  // ── 6. Bulk Toggle Authorization for All Kits in Cluster (or All Clusters) ──
  const handleBulkToggle = async (authorizeAll) => {
    const isAllClusters = !selectedCluster;
    if (kits.length === 0) return;
    if (!isAllClusters && !currentClusterObj) return;
    if (isAllClusters && availableClusters.length === 0) return;

    setBulkLoading(true);

    // Optimistic UI Update
    setKits(prev => prev.map(k => ({
      ...k,
      is_authorized: authorizeAll,
      cluster_scope_summary: isAllClusters && k.cluster_scope_summary
        ? {
            ...k.cluster_scope_summary,
            authorized_clusters: authorizeAll ? k.cluster_scope_summary.total_clusters : 0,
            restricted_clusters: authorizeAll ? 0 : k.cluster_scope_summary.total_clusters,
            all_authorized: authorizeAll,
            all_restricted: !authorizeAll
          }
        : k.cluster_scope_summary
    })));

    try {
      const headers = authHeaderObj();
      const payload = isAllClusters
        ? {
            state_name: selectedState,
            warehouse_id: selectedWarehouse || null,
            cluster_id: "all",
            apply_to_all_clusters: true,
            cluster_ids: availableClusters.map(c => c.id || c.cluster_id),
            is_authorized: authorizeAll,
            combo_kit_ids: kits.map(k => k.combo_kit_id || k.id)
          }
        : {
            state_id: currentClusterObj.state_id,
            state_name: currentClusterObj.state_name || selectedState,
            cluster_id: currentClusterObj.id || currentClusterObj.cluster_id,
            cluster_code: currentClusterObj.cluster_code,
            cluster_name: currentClusterObj.cluster_name,
            district_id: selectedDistrict || null,
            is_authorized: authorizeAll,
            combo_kit_ids: kits.map(k => k.combo_kit_id || k.id)
          };

      const res = await axios.post(
        `${API_BASE}/reseller-mgmt/product-auth/bulk-toggle-auth`,
        payload,
        { headers }
      );

      if (res.data?.status === "success") {
        dispatch(
          setAlert({
            type: authorizeAll ? "success" : "warning",
            message: isAllClusters
              ? `All ${kits.length} kits across all ${availableClusters.length} clusters in ${selectedState} set to ${authorizeAll ? "Active in Solar Store" : "Hidden in Solar Store"}`
              : `All ${kits.length} kits in ${currentClusterObj.cluster_name} set to ${authorizeAll ? "Active in Solar Store" : "Hidden in Solar Store"}`
          })
        );
        refreshMapCoverage();
      }
    } catch (err) {
      console.error("[KitClusterAuth] Error in bulk toggle:", err);
      fetchClusterKits(); // Rollback to actual state
      dispatch(
        setAlert({
          type: "error",
          message: err.response?.data?.message || "Failed to bulk update authorizations"
        })
      );
    } finally {
      setBulkLoading(false);
    }
  };

  // ── 7. Filtered Kits List ───────────────────────────────────────────────────
  const filteredKits = useMemo(() => {
    return kits.filter(k => {
      // Status Filter
      if (statusFilter === "authorized" && !k.is_authorized) return false;
      if (statusFilter === "restricted" && k.is_authorized) return false;

      // Search Query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = (k.kit_name || "").toLowerCase().includes(query);
        const matchesCode = (k.kit_code || "").toLowerCase().includes(query);
        const matchesCap = String(k.capacity || "").includes(query);
        const matchesType = (k.system_type || "").toLowerCase().includes(query);
        if (!matchesName && !matchesCode && !matchesCap && !matchesType) return false;
      }

      return true;
    });
  }, [kits, statusFilter, searchQuery]);

  // Counts
  const totalCount = kits.length;
  const authorizedCount = kits.filter(k => k.is_authorized).length;
  const restrictedCount = kits.filter(k => !k.is_authorized).length;

  // Prepare districts data for IndiaChoroplethMap with numbered clusters and kit metrics
  const mapDistrictsData = useMemo(() => {
    const list = [];
    (availableClusters || []).forEach(ac => {
      (ac.district_names || []).forEach(dName => {
        list.push({
          district_name: dName,
          state_name: ac.state_name,
          cluster_code: ac.cluster_code,
          cluster_name: ac.cluster_name,
          cluster_id: ac.id || ac.cluster_id,
          cluster_number: ac.cluster_number,
          coverage_status: ac.coverage_status,
          total_kits: ac.total_kits,
          authorized_kits: ac.authorized_kits,
          restricted_kits: ac.restricted_kits,
          status: ac.coverage_status === "full" ? "allotted" : "available"
        });
      });
    });
    return list;
  }, [availableClusters]);

  return (
    <div className="space-y-6">
      {/* ───────────────────────────────────────────────────────────── */}
      {/* 1. Page Header */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-surface p-6 rounded-2xl border border-border shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <FiShield className="text-xl" />
            </span>
            <h1 className="text-xl font-bold text-text-primary">
              Kit Cluster Authorizations
            </h1>
          </div>
          <p className="text-xs text-text-secondary max-w-2xl">
            Manage state & franchise cluster kit authorizations, toggle live Solar Store visibility (ON / OFF), and inspect regional fulfillment coverage on the map.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => {
              fetchFilterMasters();
              fetchClusterKits();
            }}
            disabled={loadingKits || loadingFilters}
            className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-border-hover transition-all flex items-center gap-2 shadow-xs cursor-pointer"
          >
            <FiRefreshCw className={loadingKits ? "animate-spin text-primary" : ""} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => handleBulkToggle(true)}
            disabled={bulkLoading || kits.length === 0}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-all flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <FiEye />
            <span>{selectedCluster ? "Authorize All in Cluster" : `Authorize All (${availableClusters.length} Clusters)`}</span>
          </button>

          <button
            onClick={() => handleBulkToggle(false)}
            disabled={bulkLoading || kits.length === 0}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition-all flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <FiEyeOff />
            <span>{selectedCluster ? "Hide All in Cluster" : `Hide All (${availableClusters.length} Clusters)`}</span>
          </button>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* 2. Top Summary KPI Cards */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {/* Total Kits in Cluster */}
        <div className="p-4 bg-surface rounded-xl border border-border shadow-xs flex items-center gap-3.5">
          <div className="p-3 rounded-xl bg-blue-500/10 text-blue-600 border border-blue-500/20">
            <FiPackage className="text-xl" />
          </div>
          <div>
            <div className="text-[11px] text-text-secondary font-medium">Cluster Activated Kits</div>
            <div className="text-2xl font-black text-text-primary">{totalCount}</div>
            <div className="text-[10px] text-text-secondary">From mapped warehouses</div>
          </div>
        </div>

        {/* Active in Store */}
        <div className="p-4 bg-surface rounded-xl border border-border shadow-xs flex items-center gap-3.5">
          <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
            <FiCheckCircle className="text-xl" />
          </div>
          <div>
            <div className="text-[11px] text-text-secondary font-medium">Active in Solar Store</div>
            <div className="text-2xl font-black text-emerald-600">{authorizedCount}</div>
            <div className="text-[10px] text-text-secondary">
              {totalCount > 0 ? `${Math.round((authorizedCount / totalCount) * 100)}% visible` : "0% visible"}
            </div>
          </div>
        </div>

        {/* Hidden in Store */}
        <div className="p-4 bg-surface rounded-xl border border-border shadow-xs flex items-center gap-3.5">
          <div className="p-3 rounded-xl bg-rose-500/10 text-rose-600 border border-rose-500/20">
            <FiXCircle className="text-xl" />
          </div>
          <div>
            <div className="text-[11px] text-text-secondary font-medium">Hidden in Solar Store</div>
            <div className="text-2xl font-black text-rose-600">{restrictedCount}</div>
            <div className="text-[10px] text-text-secondary">Suppressed from buyers</div>
          </div>
        </div>

        {/* Fulfilling Warehouses */}
        <div className="p-4 bg-surface rounded-xl border border-border shadow-xs flex items-center gap-3.5">
          <div className="p-3 rounded-xl bg-primary/10 text-primary border border-primary/20">
            <FaWarehouse className="text-xl" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-text-secondary font-medium">Fulfilling Hubs</div>
            <div className="text-lg font-bold text-text-primary truncate">
              {warehouses.length > 0 ? warehouses.map(w => w.code).join(", ") : "None"}
            </div>
            <div className="text-[10px] text-text-secondary truncate">
              {warehouses.length > 0 ? warehouses[0].name : "No warehouse mapped"}
            </div>
          </div>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* 3. Cascading Filters Bar */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-surface p-4 rounded-xl border border-border shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Warehouse Filter */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-text-secondary mb-1">
              1. Warehouse Filter
            </label>
            <select
              value={selectedWarehouse}
              onChange={(e) => handleWarehouseChange(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary font-medium"
            >
              <option value="">All Mapped Warehouses ({warehouseOptions.length})</option>
              {warehouseOptions.map(w => (
                <option key={w.id} value={w.id}>
                  {w.warehouse_code ? `${w.warehouse_code} — ${w.warehouse_name}` : w.warehouse_name}
                </option>
              ))}
            </select>
          </div>

          {/* State Filter */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-text-secondary mb-1">
              2. State Filter *
            </label>
            <select
              value={selectedState}
              onChange={(e) => handleStateChange(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary font-medium"
            >
              {availableStates.length === 0 && (
                <option value="">No mapped states</option>
              )}
              {availableStates.map(s => (
                <option key={s.id || s.name} value={s.name}>
                  {s.name} ({s.cluster_count} {s.cluster_count === 1 ? "cluster" : "clusters"})
                </option>
              ))}
            </select>
          </div>

          {/* Franchise Cluster Filter */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-text-secondary mb-1">
              3. Franchise Cluster
            </label>
            <select
              value={selectedCluster}
              onChange={(e) => {
                setSelectedCluster(e.target.value);
                setSelectedDistrict("");
              }}
              className="w-full px-3 py-2 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary font-medium"
            >
              {availableClusters.length === 0 ? (
                <option value="">No active clusters</option>
              ) : (
                <option value="">All Clusters ({availableClusters.length})</option>
              )}
              {availableClusters.map(c => (
                <option key={c.id || c.cluster_id} value={c.id || c.cluster_id}>
                  {c.cluster_code}: {c.cluster_name} ({c.district_count} dists)
                </option>
              ))}
            </select>
          </div>

          {/* District Filter (Optional Drilldown) */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-text-secondary mb-1">
              4. District Filter (Optional)
            </label>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              disabled={!selectedCluster}
              className="w-full px-3 py-2 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary disabled:opacity-60"
            >
              <option value="">
                {selectedCluster ? "All Districts in Cluster" : "All Districts (Select 1 cluster to filter)"}
              </option>
              {availableDistricts.map(d => (
                <option key={d.id || d.name} value={d.id || d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-text-secondary mb-1">
              5. Store Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
            >
              <option value="all">All Activated Kits ({totalCount})</option>
              <option value="authorized">Visible in Store Only ({authorizedCount})</option>
              <option value="restricted">Hidden in Store Only ({restrictedCount})</option>
            </select>
          </div>
        </div>

        {/* Search & View Mode Switch */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-border/60">
          <div className="relative w-full sm:w-80">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary text-xs" />
            <input
              type="text"
              placeholder="Search kits by name, capacity, SKU..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-bg border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-text-secondary">
              Showing <span className="font-bold text-text-primary">{filteredKits.length}</span> of {totalCount} kits
            </span>
            <div className="flex items-center bg-bg p-1 rounded-lg border border-border">
              <button
                onClick={() => setViewMode("grid")}
                className={`p-1.5 rounded text-xs transition-colors ${viewMode === "grid" ? "bg-surface text-primary shadow-xs font-bold" : "text-text-secondary hover:text-text-primary"
                  }`}
                title="Grid Card View"
              >
                <FiGrid />
              </button>
              <button
                onClick={() => setViewMode("table")}
                className={`p-1.5 rounded text-xs transition-colors ${viewMode === "table" ? "bg-surface text-primary shadow-xs font-bold" : "text-text-secondary hover:text-text-primary"
                  }`}
                title="Table View"
              >
                <FiList />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* 4. Dual-Pane Content Layout: Left Kits Activation (50%) + Right Regional Map (50%) */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT PANE: Kits Activation & Store Visibility Table (50% screen) */}
        <div className="space-y-4">
          {/* Left Pane Header: Cluster Info & Visibility Counters */}
          <div className="p-4 bg-surface rounded-xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {currentClusterObj?.cluster_number && (
                  <span className="text-xs font-mono font-black px-2 py-0.5 rounded bg-primary text-white shadow-xs">
                    #{currentClusterObj.cluster_number}
                  </span>
                )}
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  {currentClusterObj?.cluster_code || "ALL CLUSTERS"}
                </span>
                <h2 className="text-sm font-bold text-text-primary truncate" title={currentClusterObj?.cluster_name || `All ${availableClusters.length} Clusters in ${selectedState}`}>
                  {currentClusterObj?.cluster_name || `${selectedState || "All States"} (${availableClusters.length} clusters)`}
                </h2>
              </div>
              <p className="text-[11px] text-text-secondary mt-1">
                {currentClusterObj
                  ? "Toggle kits ON to display in Solar Store for buyers in this cluster, or OFF to hide them."
                  : `Toggle kits ON or OFF across all ${availableClusters.length} clusters in ${selectedState || "this state"} at once, or click a cluster to edit individually.`}
              </p>
            </div>

            <div className="flex items-center gap-2 sm:text-right shrink-0">
              <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-center">
                <span className="text-xs font-black text-emerald-600 block leading-tight">
                  {authorizedCount} Active
                </span>
                <span className="text-[10px] text-emerald-700/80">Store Visible</span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-center">
                <span className="text-xs font-black text-rose-600 block leading-tight">
                  {restrictedCount} Hidden
                </span>
                <span className="text-[10px] text-rose-700/80">Suppressed</span>
              </div>
            </div>
          </div>

          {/* Loading Indicator */}
          {loadingKits ? (
            <div className="p-16 bg-surface rounded-2xl border border-border text-center space-y-3">
              <FiLoader className="mx-auto text-3xl text-primary animate-spin" />
              <div className="text-xs font-semibold text-text-primary">
                Loading activated kits for {currentClusterObj?.cluster_name || `all clusters in ${selectedState}`}...
              </div>
            </div>
          ) : filteredKits.length === 0 ? (
            <div className="p-12 bg-surface rounded-2xl border border-dashed border-border text-center space-y-3">
              <FaSolarPanel className="mx-auto text-4xl text-text-secondary/40" />
              <div className="text-sm font-bold text-text-primary">
                No Activated Kits Found for this Selection
              </div>
              <p className="text-xs text-text-secondary max-w-md mx-auto">
                No kits are active in the fulfilling warehouses mapped to {currentClusterObj?.cluster_name || `all clusters in ${selectedState}`}. Please activate kits under{" "}
                <span className="font-semibold text-primary">Solar Shop ➔ Warehouse Kit Activations</span> first.
              </p>
            </div>
          ) : viewMode === "table" ? (
            /* ───────────────────────────────────────────────────────── */
            /* TABLE VIEW (DEFAULT COMPACT VIEW) */
            /* ───────────────────────────────────────────────────────── */
            <div className="bg-surface rounded-xl border border-border overflow-hidden shadow-xs">
              <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-bg shadow-xs">
                    <tr className="border-b border-border text-[11px] uppercase font-bold text-text-secondary tracking-wider">
                      <th className="py-3 px-3 w-10 text-center">#</th>
                      <th className="py-3 px-3">Kit Details</th>
                      <th className="py-3 px-3">Capacity</th>
                      <th className="py-3 px-3">Fulfilling Hub</th>
                      <th className="py-3 px-3">Selling Price</th>
                      <th className="py-3 px-3 text-center">Status</th>
                      <th className="py-3 px-3 text-right">Visibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs">
                    {filteredKits.map((kit, idx) => {
                      const isToggling = actionLoadingId === kit.id;
                      return (
                        <tr
                          key={kit.id}
                          className={`hover:bg-bg/60 transition-colors ${kit.is_authorized ? "bg-surface" : "bg-bg/20 opacity-90"
                            }`}
                        >
                          {/* S.No */}
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] font-semibold text-text-secondary">
                            {idx + 1}
                          </td>

                          {/* Kit Details */}
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-text-primary text-xs leading-snug truncate max-w-[190px]" title={kit.kit_name}>
                              {kit.kit_name}
                            </div>
                            <div className="text-[10px] font-mono text-text-secondary flex items-center gap-1.5 mt-0.5">
                              <span>SKU: {kit.kit_code}</span>
                              <span className="text-[10px] text-text-secondary/60">•</span>
                              <span className="text-[10px] text-text-secondary">{kit.system_type}</span>
                            </div>
                          </td>

                          {/* Capacity Badge */}
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-primary/10 border border-primary/20 text-primary">
                              {kit.capacity} kW
                            </span>
                          </td>

                          {/* Fulfilling Hub */}
                          <td className="py-2.5 px-3">
                            <div
                              className="flex items-center gap-1.5 text-text-secondary text-[11px] truncate max-w-[130px]"
                              title={kit.warehouses && kit.warehouses.length > 0 ? kit.warehouses[0].name : "Ahmedabad Central"}
                            >
                              <FaWarehouse className="text-[10px] text-primary shrink-0" />
                              <span className="truncate">
                                {kit.warehouses && kit.warehouses.length > 0
                                  ? kit.warehouses[0].name
                                  : "Ahmedabad Central"}
                              </span>
                            </div>
                          </td>

                          {/* Selling Price */}
                          <td className="py-2.5 px-3 whitespace-nowrap font-bold text-text-primary text-xs">
                            ₹{Number(kit.selling_price || 0).toLocaleString("en-IN")}
                          </td>

                          {/* Store Status Pill */}
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {kit.cluster_scope_summary && !selectedCluster ? (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                                  kit.cluster_scope_summary.all_authorized
                                    ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                                    : kit.cluster_scope_summary.all_restricted
                                      ? "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                                      : "bg-amber-500/10 text-amber-700 border border-amber-500/30"
                                }`}
                              >
                                {kit.cluster_scope_summary.all_authorized ? (
                                  <>
                                    <FiCheckCircle className="text-[10px]" />
                                    <span>Visible ({kit.cluster_scope_summary.authorized_clusters}/{kit.cluster_scope_summary.total_clusters})</span>
                                  </>
                                ) : kit.cluster_scope_summary.all_restricted ? (
                                  <>
                                    <FiXCircle className="text-[10px]" />
                                    <span>Hidden (0/{kit.cluster_scope_summary.total_clusters})</span>
                                  </>
                                ) : (
                                  <>
                                    <FiAlertCircle className="text-[10px]" />
                                    <span>Mixed ({kit.cluster_scope_summary.authorized_clusters}/{kit.cluster_scope_summary.total_clusters})</span>
                                  </>
                                )}
                              </span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${kit.is_authorized
                                    ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                                    : "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                                  }`}
                              >
                                {kit.is_authorized ? (
                                  <>
                                    <FiCheckCircle className="text-[10px]" />
                                    <span>Visible</span>
                                  </>
                                ) : (
                                  <>
                                    <FiXCircle className="text-[10px]" />
                                    <span>Hidden</span>
                                  </>
                                )}
                              </span>
                            )}
                          </td>

                          {/* Action Toggle */}
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => openClusterPricingModal(kit)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-primary/10 text-primary hover:bg-primary/20 transition cursor-pointer"
                                title="Configure Cluster Price, Variant & BOS Authorization"
                              >
                                Price & Auth
                              </button>
                              {isToggling && <FiLoader className="animate-spin text-primary text-xs" />}
                              <ToggleButton
                                checked={kit.is_authorized}
                                isChecked={kit.is_authorized}
                                disabled={isToggling}
                                onChange={(newVal) => handleToggleKit(kit, newVal)}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* ───────────────────────────────────────────────────────── */
            /* GRID VIEW (COMPACT CARD VIEW) */
            /* ───────────────────────────────────────────────────────── */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {filteredKits.map(kit => {
                const isToggling = actionLoadingId === kit.id;
                return (
                  <div
                    key={kit.id}
                    className={`p-3.5 rounded-xl border transition-all space-y-3 bg-surface ${kit.is_authorized
                        ? "border-emerald-500/40 shadow-xs"
                        : "border-border opacity-85 bg-bg/40"
                      }`}
                  >
                    {/* Top Row: Kit Name + Store Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-bg border border-border text-text-primary">
                            {kit.capacity} kW
                          </span>
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-bg border border-border text-text-secondary">
                            {kit.system_type}
                          </span>
                        </div>
                        <h4 className="font-bold text-xs text-text-primary mt-1 truncate" title={kit.kit_name}>
                          {kit.kit_name}
                        </h4>
                        <div className="text-[10px] font-mono text-text-secondary">
                          SKU: {kit.kit_code}
                        </div>
                      </div>

                      {kit.cluster_scope_summary && !selectedCluster ? (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap ${
                            kit.cluster_scope_summary.all_authorized
                              ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                              : kit.cluster_scope_summary.all_restricted
                                ? "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                                : "bg-amber-500/10 text-amber-700 border border-amber-500/30"
                          }`}
                        >
                          {kit.cluster_scope_summary.all_authorized
                            ? `Visible (${kit.cluster_scope_summary.authorized_clusters}/${kit.cluster_scope_summary.total_clusters})`
                            : kit.cluster_scope_summary.all_restricted
                              ? `Hidden (0/${kit.cluster_scope_summary.total_clusters})`
                              : `Mixed (${kit.cluster_scope_summary.authorized_clusters}/${kit.cluster_scope_summary.total_clusters})`}
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap ${kit.is_authorized
                              ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                              : "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                            }`}
                        >
                          {kit.is_authorized ? (
                            <>
                              <FiCheckCircle className="text-[10px]" />
                              <span>Store Visible</span>
                            </>
                          ) : (
                            <>
                              <FiXCircle className="text-[10px]" />
                              <span>Hidden</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>

                    {/* Middle: Fulfilling Warehouse & Pricing */}
                    <div className="p-2.5 bg-bg/70 rounded-lg border border-border text-xs space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-text-secondary flex items-center gap-1">
                          <FaWarehouse className="text-[10px] text-primary" /> Fulfilling Hub:
                        </span>
                        <span className="font-semibold text-text-primary truncate max-w-[130px]">
                          {kit.warehouses && kit.warehouses.length > 0
                            ? kit.warehouses[0].name
                            : "Ahmedabad Central"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/50">
                        <span className="text-text-secondary">Selling Price:</span>
                        <span className="font-bold text-text-primary">
                          ₹{Number(kit.selling_price || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    {/* Bottom: Toggle Action Bar */}
                    <div className="flex items-center justify-between pt-1 border-t border-border/60">
                      <div>
                        <span className="text-xs font-semibold text-text-primary block">
                          Solar Store Visibility
                        </span>
                        <span className="text-[10px] text-text-secondary">
                          {kit.is_authorized ? "Buyers can view & order" : "Hidden from search"}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isToggling && <FiLoader className="animate-spin text-primary text-xs" />}
                        <ToggleButton
                          checked={kit.is_authorized}
                          isChecked={kit.is_authorized}
                          disabled={isToggling}
                          onChange={(newVal) => handleToggleKit(kit, newVal)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANE: Map View & Regional Coverage (50% screen width) */}
        <div className="bg-surface rounded-2xl border border-border shadow-xs overflow-hidden flex flex-col space-y-4 p-4 lg:sticky lg:top-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                <FiMapPin className="text-sm" />
              </span>
              <div>
                <h3 className="text-xs font-bold text-text-primary uppercase tracking-wide">
                  Regional Cluster Coverage
                </h3>
                <span className="text-[11px] text-text-secondary">
                  Showing {selectedState || "India"} clusters with active kit counters
                </span>
              </div>
            </div>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-bg border border-border text-text-primary">
              {availableClusters.length} Clusters
            </span>
          </div>

          {/* Map Container */}
          <div className="h-96 w-full rounded-xl border border-border overflow-hidden bg-bg relative">
            <IndiaChoroplethMap
              districtsData={mapDistrictsData}
              clustersList={availableClusters}
              selectedState={selectedState}
              selectedCluster={currentClusterObj?.cluster_name || ""}
              showClusterNumbering={true}
              showKitCounts={true}
              onDistrictClick={(distOrId, matchObj) => {
                const targetId = matchObj?.cluster_id || distOrId?.cluster_id || distOrId;
                if (targetId) {
                  setSelectedCluster(targetId);
                  setSelectedDistrict("");
                }
              }}
            />
          </div>

          {/* Quick Cluster Selector List with Numbering and Active Kit Counters */}
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-text-secondary pb-1 border-b border-border/50">
              <span>Clusters in {selectedState || "Selected State"}</span>
              <span>Active Kits / Total</span>
            </div>
            {availableClusters.map(c => {
              const isSelected = (c.id || c.cluster_id)?.toString() === selectedCluster?.toString();
              const covObj = mapCoverage.find(mc => mc.cluster_id?.toString() === (c.id || c.cluster_id)?.toString());
              const status = covObj?.coverage_status || c.coverage_status || "unconfigured";
              const totalKits = c.total_kits ?? covObj?.total_kits ?? 0;
              const authKits = c.authorized_kits ?? covObj?.authorized_kits ?? 0;

              return (
                <div
                  key={c.id || c.cluster_id}
                  onClick={() => {
                    setSelectedCluster(c.id || c.cluster_id);
                    setSelectedDistrict("");
                  }}
                  className={`p-2.5 rounded-xl border text-xs cursor-pointer transition-all flex items-center justify-between gap-3 ${isSelected
                      ? "bg-primary/10 border-primary text-text-primary shadow-xs ring-1 ring-primary/30"
                      : "bg-bg/60 border-border hover:border-border-hover text-text-secondary hover:text-text-primary"
                    }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Number Badge */}
                    <span
                      className={`w-5 h-5 rounded-md font-mono text-[10px] font-black flex items-center justify-center shrink-0 border ${isSelected
                          ? "bg-primary text-white border-primary"
                          : "bg-surface text-text-primary border-border"
                        }`}
                    >
                      {c.cluster_number}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-surface border border-border text-text-primary">
                          {c.cluster_code}
                        </span>
                        <span className={`font-semibold truncate ${isSelected ? "text-primary" : "text-text-primary"}`}>
                          {c.cluster_name}
                        </span>
                      </div>
                      <div className="text-[11px] text-text-secondary mt-0.5 truncate">
                        {c.district_count} Districts: {(c.district_names || []).slice(0, 3).join(", ")}
                        {(c.district_names || []).length > 3 ? "..." : ""}
                      </div>
                    </div>
                  </div>

                  {/* Active Kits Badge */}
                  <div className="shrink-0 text-right">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap inline-flex items-center gap-1 ${status === "full"
                          ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                          : status === "partial"
                            ? "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                            : status === "restricted"
                              ? "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                              : "bg-slate-500/10 text-slate-500 border border-slate-500/20"
                        }`}
                    >
                      {totalKits > 0 ? (
                        <>
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${status === "full"
                                ? "bg-emerald-500"
                                : status === "partial"
                                  ? "bg-amber-500"
                                  : "bg-rose-500"
                              }`}
                          />
                          <span>
                            {authKits}/{totalKits} Active
                          </span>
                        </>
                      ) : (
                        "0 Kits"
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cluster Pricing & Separate Variant/BOS Authorization Modal */}
      {pricingModalKit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-black text-text-primary">
                  Cluster Pricing & Authorization — {pricingModalKit.name}
                </h3>
                <p className="text-xs text-text-secondary">
                  Configure cluster selling price, warehouse priority, and separate Kit / Variant / BOS authorization.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPricingModalKit(null)}
                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-surface-hover hover:bg-border cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveClusterPricing} className="space-y-4 text-xs">
              {!selectedCluster && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                  All Clusters mode active: Saving here will apply this price &amp; authorization rule to all {availableClusters.length} clusters in {selectedState}.
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Kit Variant (Optional — All or Specific)</label>
                  <select
                    value={pricingForm.variant_id}
                    onChange={(e) => setPricingForm({ ...pricingForm, variant_id: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  >
                    <option value="">-- All Variants of this Kit --</option>
                    {modalVariants.map((mv) => (
                      <option key={mv._id} value={mv._id}>
                        {mv.name}{mv.capacity_kw ? ` (${mv.capacity_kw} kW)` : ""}{mv.variant_code ? ` [${mv.variant_code}]` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">BOS Kit Group (Optional — All or Specific)</label>
                  <select
                    value={pricingForm.bos_group_id}
                    onChange={(e) => setPricingForm({ ...pricingForm, bos_group_id: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  >
                    <option value="">-- All BOS Groups --</option>
                    {modalBosGroups.map((bg) => (
                      <option key={bg._id} value={bg._id}>
                        {bg.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Authorized Warehouse</label>
                  <select
                    value={pricingForm.warehouse_id}
                    onChange={(e) => setPricingForm({ ...pricingForm, warehouse_id: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  >
                    <option value="">-- Any Cluster Warehouse --</option>
                    {warehouseOptions.map((w) => (
                      <option key={w._id || w.id} value={w._id || w.id}>
                        {w.warehouse_name || w.name} ({w.warehouse_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Warehouse Routing Priority</label>
                  <input
                    type="number"
                    min={1}
                    value={pricingForm.routing_priority}
                    onChange={(e) => setPricingForm({ ...pricingForm, routing_priority: Number(e.target.value || 1) })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Standard Price (₹)</label>
                  <input
                    type="number"
                    value={pricingForm.standard_price}
                    onChange={(e) => setPricingForm({ ...pricingForm, standard_price: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Cluster Selling Price (₹)</label>
                  <input
                    type="number"
                    value={pricingForm.cluster_selling_price}
                    onChange={(e) => setPricingForm({ ...pricingForm, cluster_selling_price: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-text-secondary block mb-1">Special Price (₹, Optional)</label>
                  <input
                    type="number"
                    value={pricingForm.special_price}
                    onChange={(e) => setPricingForm({ ...pricingForm, special_price: e.target.value })}
                    className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-text-secondary block mb-1">Valid From</label>
                    <input
                      type="date"
                      value={pricingForm.valid_from}
                      onChange={(e) => setPricingForm({ ...pricingForm, valid_from: e.target.value })}
                      className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-text-secondary block mb-1">Valid To</label>
                    <input
                      type="date"
                      value={pricingForm.valid_to}
                      onChange={(e) => setPricingForm({ ...pricingForm, valid_to: e.target.value })}
                      className="w-full p-2 rounded-xl border border-border bg-surface text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-surface-hover/40 border border-border">
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={pricingForm.is_authorized}
                    onChange={(e) => setPricingForm({ ...pricingForm, is_authorized: e.target.checked })}
                  />
                  Main Kit ON
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={pricingForm.is_variant_authorized}
                    onChange={(e) => setPricingForm({ ...pricingForm, is_variant_authorized: e.target.checked })}
                  />
                  Variants ON
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={pricingForm.is_bos_authorized}
                    onChange={(e) => setPricingForm({ ...pricingForm, is_bos_authorized: e.target.checked })}
                  />
                  BOS Group ON
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={pricingForm.is_price_mandatory}
                    onChange={(e) => setPricingForm({ ...pricingForm, is_price_mandatory: e.target.checked })}
                  />
                  Mandatory Price
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={pricingSaving}
                  className="px-4 py-2 rounded-xl bg-primary text-white font-bold text-xs hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  {pricingSaving ? "Saving..." : "Save Cluster Pricing & Auth"}
                </button>
              </div>
            </form>

            {pricingRules.length > 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <h4 className="text-xs font-black uppercase text-text-secondary">
                  Active Rules & Change History ({pricingRules.length})
                </h4>
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {pricingRules.map((rule) => (
                    <div key={rule._id} className="p-2.5 rounded-xl bg-surface-hover/40 border border-border text-[11px] space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span>
                          {rule.cluster_name} • {rule.warehouse_id?.warehouse_name || "All Warehouses"} (P{rule.routing_priority || 1})
                        </span>
                        <span className="text-primary">
                          Cluster: ₹{rule.cluster_selling_price ?? "—"} {rule.special_price ? `| Special: ₹${rule.special_price}` : ""} (v{rule.pricing_version || 1})
                        </span>
                      </div>
                      {Array.isArray(rule.history) && rule.history.length > 0 && (
                        <p className="text-[10px] text-text-muted">
                          Last change: {rule.history[rule.history.length - 1].field} by {rule.history[rule.history.length - 1].changed_by_name}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
