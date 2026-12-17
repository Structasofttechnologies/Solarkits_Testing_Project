import { useEffect, useState, useMemo } from "react";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import {
  FaMapMarkerAlt,
  FaCheckCircle,
  FaPlus,
  FaSpinner,
  FaBuilding,
  FaHome,
  FaGlobeAmericas,
  FaBan,
  FaChartLine,
  FaMapPin,
  FaTimes,
  FaSearch,
  FaCompass,
  FaCity,
  FaLayerGroup,
  FaSitemap,
  FaBoxes,
  FaWarehouse,
  FaChevronDown,
  FaChevronUp,
  FaUpload,
  FaDownload,
  FaEdit,
  FaTrash,
  FaCheck,
  FaExclamationTriangle,
  FaTable,
} from "react-icons/fa";
import DropdownWithSearchInput from "@/components/DropdownWithSearchInput";
import SearchInputWithDropdown from "@/components/SearchInputWithDropdown";
import Dropdown from "@/components/Dropdown";
import ConfirmationPopup from "@/components/ConfirmationPopup";
import { useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { useLocation, useNavigate } from "react-router-dom";
import Loader from "@/components/Loader";
import Button from "@/components/Button";
import { FiChevronRight, FiClock } from "react-icons/fi";
import RenderIfPermission from "@/components/PermissionCheck";
import PageHeader from "@/components/PageHeader";
import Pagination from "@/components/Pagination";
import {
  parseLocationFile,
  autoDetectColumnMapping,
  normalizeAndValidateRows,
  validateGeoName,
  validateCoordinates,
  validatePincode,
} from "./geoBulkUtils";

export default function ActiveDistricts({ moduleUniqueId }) {
  const [districts, setDistricts] = useState([]);
  const [districtItem, setDistrictItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState(null);

  // Clusters state for Clustered vs Unclustered grouping
  const [clusters, setClusters] = useState([]);
  const [clustersLoading, setClustersLoading] = useState(false);
  const [activeViewTab, setActiveViewTab] = useState("clustered"); // 'clustered' | 'unclustered'
  const [expandedClusterIds, setExpandedClusterIds] = useState(new Set());

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(8);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");

  // Pincode View Modal state
  const [selectedDistrictForPincodes, setSelectedDistrictForPincodes] = useState(null);
  const [pincodeSearchQuery, setPincodeSearchQuery] = useState("");
  const [districtPincodesLoading, setDistrictPincodesLoading] = useState(false);
  const [activeDistrictPincodes, setActiveDistrictPincodes] = useState([]);

  // Confirmation Popup state
  const [confirmationPopup, setConfirmationPopup] = useState({
    isOpen: false,
    title: "",
    message: "",
    mode: "text",
    variant: "danger",
    onConfirm: null,
  });
  const [deactivateOTP, setDeactivateOTP] = useState(null);
  const [statusModal, setStatusModal] = useState(null); // 'activate' | 'deactivate' | null

  // Add / Edit District Modal state
  const [districtModal, setDistrictModal] = useState({
    isOpen: false,
    mode: "add",
    id: null,
    name: "",
    lat: "",
    lng: "",
    expected_pincodes_count: "",
    pincodesText: "",
  });
  const [savingDistrict, setSavingDistrict] = useState(false);

  // Districts Table Modal & Inline Pincode Edit state
  const [districtsTableOpen, setDistrictsTableOpen] = useState(false);
  const [tableSearch, setTableSearch] = useState("");
  const [editingPin, setEditingPin] = useState(null); // { originalPincode, pincode, locality, lat, lng }
  const [savingPinEdit, setSavingPinEdit] = useState(false);

  // State-level Bulk Upload Modal state
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [detectedFileHeaders, setDetectedFileHeaders] = useState([]);
  const [rawFileRows, setRawFileRows] = useState([]);
  const [columnMapping, setColumnMapping] = useState({
    state: "",
    district: "",
    pincode: "",
    locality: "",
    lat: "",
    lng: "",
  });
  const [parsedData, setParsedData] = useState([]);
  const [rejectedRows, setRejectedRows] = useState([]);
  const [uploadStats, setUploadStats] = useState({ total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 });
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Cluster-blocked delete alert modal state
  const [clusterBlockPopup, setClusterBlockPopup] = useState({
    isOpen: false,
    districtName: "",
    message: "",
    clusters: [],
  });

  // Add Pincode inside Pincodes Modal
  const [newPinForm, setNewPinForm] = useState({ pincode: "", locality: "", lat: "", lng: "" });
  const [addingPin, setAddingPin] = useState(false);

  const API_URL = import.meta.env.VITE_API_URL;
  const dispatch = useDispatch();
  const navigate = useNavigate();

  // Get state & country from route state
  const location = useLocation();
  const stateData = location.state?.state;
  const country = location.state?.country;

  // Redirect if missing
  useEffect(() => {
    if (!stateData || !country) {
      navigate(location.pathname.replace("/active-districts", ""));
      dispatch(
        setAlert({
          message: "Missing state or country. Redirected to setup location.",
          type: "error",
        })
      );
    }
  }, [stateData, country, navigate, dispatch]);

  // Fetch clusters for state
  const fetchClusters = async () => {
    if (!API_URL || !stateData?.id) return;
    try {
      setClustersLoading(true);
      let list = [];
      const res1 = await axios
        .get(`${API_URL}/franchise-clusters/list?state_id=${stateData.id}`, authHeaderObj())
        .catch(() => null);

      if (res1?.data?.data && Array.isArray(res1.data.data) && res1.data.data.length > 0) {
        list = res1.data.data;
      } else if (stateData.name) {
        const res2 = await axios
          .get(`${API_URL}/franchise-clusters/list?state_name=${encodeURIComponent(stateData.name)}`, authHeaderObj())
          .catch(() => null);
        if (res2?.data?.data && Array.isArray(res2.data.data) && res2.data.data.length > 0) {
          list = res2.data.data;
        }
      }

      if (list.length === 0) {
        const geoRes = await axios
          .get(`${API_URL}/geolocation/clusters/${stateData.id}?unique_id=ADM_CLUSTER_SETUP&req_for=view`, {
            headers: { ...authHeaderObj() },
          })
          .catch(() => null);
        if (geoRes?.data?.clusters && Array.isArray(geoRes.data.clusters)) {
          list = geoRes.data.clusters.map((gc) => ({
            _id: gc.id || gc._id,
            cluster_name: gc.name || gc.cluster_name,
            cluster_code: gc.code || `CLU-${(gc.name || "").substring(0, 3).toUpperCase()}`,
            district_ids: gc.districts || gc.district_ids || [],
            district_names: gc.district_names || [],
            status: "active",
          }));
        }
      }

      setClusters(list);
      const expSet = new Set(list.map((c) => (c._id || c.id || "").toString()));
      setExpandedClusterIds(expSet);
      if (list.length > 0) {
        setActiveViewTab("clustered");
      } else {
        setActiveViewTab("unclustered");
      }
    } catch (err) {
      console.warn("Could not load clusters for state:", err);
    } finally {
      setClustersLoading(false);
    }
  };

  // Fetch districts for state
  useEffect(() => {
    if (!API_URL || !stateData?.id) return;
    let isMounted = true;

    const fetchDistricts = async () => {
      try {
        setLoading(true);
        const res = await axios.post(
          `${API_URL}/geolocation/districts?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
          { state_id: stateData.id },
          { headers: { ...authHeaderObj() } }
        );

        if (!isMounted) return;

        const formatted = res.data.districts.map((d) => ({
          text: d.name,
          value: d.id,
          ...d,
        }));

        setDistricts(formatted);
        setCurrentPage(1);
      } catch (err) {
        console.error("❌ Error fetching districts:", err);
        setError("Failed to load districts.");
        dispatch(setAlert({ message: "Failed to load districts.", type: "error" }));
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchDistricts();
    fetchClusters();
    return () => {
      isMounted = false;
    };
  }, [stateData?.id]);

  // Refresh districts
  const refreshDistricts = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await axios.post(
        `${API_URL}/geolocation/districts?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
        { state_id: stateData.id },
        { headers: { ...authHeaderObj() } }
      );

      const formatted = res.data.districts.map((d) => ({
        text: d.name,
        value: d.id,
        ...d,
      }));

      setDistricts(formatted);
      await fetchClusters();
    } catch (err) {
      console.error("❌ Error refreshing districts:", err);
      setError("Failed to reload districts.");
    } finally {
      setLoading(false);
    }
  };

  // Open Pincodes Viewer Modal
  const handleOpenPincodesModal = async (district) => {
    setSelectedDistrictForPincodes(district);
    setPincodeSearchQuery("");

    // If district already has pincodes, use them immediately
    if (district.pincodes && district.pincodes.length > 0) {
      setActiveDistrictPincodes(district.pincodes);
      return;
    }

    // Otherwise fetch from endpoint
    try {
      setDistrictPincodesLoading(true);
      const res = await axios.get(
        `${API_URL}/geolocation/district-pincodes/${district.id}`,
        { headers: { ...authHeaderObj() } }
      );
      if (res.data?.district?.pincodes) {
        setActiveDistrictPincodes(res.data.district.pincodes);
      } else {
        setActiveDistrictPincodes([]);
      }
    } catch (err) {
      console.warn("Could not fetch remote pincodes, fallback to local:", err);
      setActiveDistrictPincodes(district.pincodes || []);
    } finally {
      setDistrictPincodesLoading(false);
    }
  };

  // Activate selected district
  const handleActivate = async () => {
    if (!districtItem) {
      dispatch(setAlert({ message: "Please select a district first.", type: "error" }));
      return;
    }

    try {
      setActivating(true);
      const res = await axios.post(
        `${API_URL}/geolocation/activate-district?unique_id=${moduleUniqueId}&req_for=edit`,
        { district_id: districtItem },
        { headers: { ...authHeaderObj() } }
      );

      if (res.data.status === "success") {
        dispatch(setAlert({ message: res.data.message, type: "success" }));
        setDistrictItem(null);
        await refreshDistricts();
      } else {
        dispatch(setAlert({ message: res.data.message || "Failed to activate district.", type: "error" }));
      }
    } catch (err) {
      console.error("❌ Activation Error:", err);
      const msg = err.response?.data?.message || "Something went wrong while activating district.";
      dispatch(setAlert({ message: msg, type: "error" }));
    } finally {
      setActivating(false);
    }
  };

  // District Add / Edit / Delete Handlers
  const handleSaveDistrict = async () => {
    const nameCheck = validateGeoName(districtModal.name, "District");
    if (!nameCheck.valid) {
      dispatch(setAlert({ message: nameCheck.message, type: "error" }));
      return;
    }
    const coordCheck = validateCoordinates(districtModal.lat, districtModal.lng);
    if (!coordCheck.valid) {
      dispatch(setAlert({ message: coordCheck.message, type: "error" }));
      return;
    }

    let pincodes = [];
    if (districtModal.pincodesText.trim()) {
      const tokens = districtModal.pincodesText.split(/[\s,;]+/).filter(Boolean);
      for (const tok of tokens) {
        const pinCheck = validatePincode(tok, country?.iso2 || "IN");
        if (!pinCheck.valid) {
          dispatch(setAlert({ message: pinCheck.message, type: "error" }));
          return;
        }
        if (pinCheck.pincode) pincodes.push(pinCheck.pincode);
      }
    }

    try {
      setSavingDistrict(true);
      const res = districtModal.mode === "add"
        ? await axios.post(
            `${API_URL}/geolocation/add-district?unique_id=${moduleUniqueId}&req_for=add`,
            {
              state_id: stateData.id,
              name: nameCheck.value,
              lat: coordCheck.lat,
              lng: coordCheck.lng,
              expected_pincodes_count: Number(districtModal.expected_pincodes_count) || 0,
              pincodes,
            },
            { headers: { ...authHeaderObj() } }
          )
        : await axios.put(
            `${API_URL}/geolocation/update-district/${districtModal.id}?unique_id=${moduleUniqueId}&req_for=edit`,
            {
              name: nameCheck.value,
              lat: coordCheck.lat,
              lng: coordCheck.lng,
              expected_pincodes_count: Number(districtModal.expected_pincodes_count) || 0,
              ...(pincodes.length > 0 ? { pincodes } : {}),
            },
            { headers: { ...authHeaderObj() } }
          );

      dispatch(setAlert({ message: res.data?.message || "District saved.", type: "success" }));
      setDistrictModal({ isOpen: false, mode: "add", id: null, name: "", lat: "", lng: "", expected_pincodes_count: "", pincodesText: "" });
      await refreshDistricts();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to save district.", type: "error" }));
    } finally {
      setSavingDistrict(false);
    }
  };

  const handleDeleteDistrict = (d) => {
    const distId = d.id || d._id;
    setConfirmationPopup({
      isOpen: true,
      title: "Delete District",
      message: `Are you sure you want to delete "${d.name}"?`,
      mode: "text",
      variant: "danger",
      confirmText: "Delete District",
      onConfirm: async () => {
        try {
          const res = await axios.delete(
            `${API_URL}/geolocation/delete-district/${distId}?unique_id=${moduleUniqueId}&req_for=delete`,
            { headers: { ...authHeaderObj() } }
          );
          dispatch(setAlert({ message: res.data?.message || "District deleted.", type: "success" }));
          setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
          await refreshDistricts();
        } catch (err) {
          setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
          const errData = err.response?.data;
          if (err.response?.status === 409 && errData?.code === "DISTRICT_ASSIGNED_TO_CLUSTER") {
            setClusterBlockPopup({
              isOpen: true,
              districtName: d.name,
              message: errData.message,
              clusters: errData.assigned_clusters || [],
            });
          } else {
            dispatch(setAlert({ message: errData?.message || "Cannot delete district.", type: "error" }));
          }
        }
      },
    });
  };

  // State-Level Bulk Upload Handlers
  const downloadStateSampleTemplate = () => {
    const csvContent =
      "data:text/csv;charset=utf-8," +
      "District,Pincode,Latitude,Longitude,Locality\n" +
      "Jaipur,302022,26.8500,75.8200,Sitapura\n" +
      "Jodhpur,342001,26.2900,73.0200,Ratanada\n";
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csvContent));
    link.setAttribute("download", `${(stateData?.name || "state").toLowerCase().replace(/\s+/g, "_")}_districts_template.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleStateFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadError(null);
      setUploadFile(file);
      const { headers, rawRows } = await parseLocationFile(file);
      setDetectedFileHeaders(headers);
      setRawFileRows(rawRows);
      const initialMapping = autoDetectColumnMapping(headers);
      setColumnMapping(initialMapping);

      const { validRows, rejectedRows: rejected, stats } = normalizeAndValidateRows(rawRows, initialMapping, {
        fixedStateName: stateData?.name || "",
        iso2: country?.iso2 || "IN",
      });
      setParsedData(validRows);
      setRejectedRows(rejected);
      setUploadStats(stats);
    } catch (err) {
      setUploadError(err.message || "Failed to parse file.");
      setParsedData([]);
      setRejectedRows([]);
      setDetectedFileHeaders([]);
      setRawFileRows([]);
      setUploadStats({ total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 });
    }
  };

  const handleStateMappingChange = (field, selectedHeader) => {
    const updated = { ...columnMapping, [field]: selectedHeader };
    setColumnMapping(updated);
    if (rawFileRows.length > 0) {
      const { validRows, rejectedRows: rejected, stats } = normalizeAndValidateRows(rawFileRows, updated, {
        fixedStateName: stateData?.name || "",
        iso2: country?.iso2 || "IN",
      });
      setParsedData(validRows);
      setRejectedRows(rejected);
      setUploadStats(stats);
    }
  };

  const handleConfirmStateUpload = async () => {
    if (!parsedData || parsedData.length === 0) {
      dispatch(setAlert({ message: "No valid parsed data to import.", type: "error" }));
      return;
    }
    try {
      setIsUploading(true);
      const res = await axios.post(
        `${API_URL}/geolocation/bulk-upload-locations?unique_id=${moduleUniqueId}&req_for=edit`,
        {
          country_id: country?.id,
          country_name: country?.name || "India",
          state_id: stateData?.id,
          locations: parsedData,
        },
        { headers: { ...authHeaderObj() } }
      );
      dispatch(setAlert({ message: res.data?.message || "Districts imported successfully!", type: "success" }));
      setIsUploadModalOpen(false);
      setUploadFile(null);
      setParsedData([]);
      setRejectedRows([]);
      await refreshDistricts();
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message || "Failed to upload districts.";
      dispatch(setAlert({ message: errMsg, type: "error" }));
      setUploadError(errMsg);
    } finally {
      setIsUploading(false);
    }
  };

  // Pincode Add / Delete inside Modal
  const handleAddPincode = async () => {
    if (!selectedDistrictForPincodes) return;
    const pinCheck = validatePincode(newPinForm.pincode, country?.iso2 || "IN");
    if (!pinCheck.valid || !pinCheck.pincode) {
      dispatch(setAlert({ message: pinCheck.message || "Valid pincode is required.", type: "error" }));
      return;
    }
    const coordCheck = validateCoordinates(
      newPinForm.lat !== "" ? newPinForm.lat : selectedDistrictForPincodes.lat,
      newPinForm.lng !== "" ? newPinForm.lng : selectedDistrictForPincodes.lng
    );
    if (!coordCheck.valid) {
      dispatch(setAlert({ message: coordCheck.message, type: "error" }));
      return;
    }
    try {
      setAddingPin(true);
      const distId = selectedDistrictForPincodes.id || selectedDistrictForPincodes._id;
      const res = await axios.post(
        `${API_URL}/geolocation/district-pincode/${distId}?unique_id=${moduleUniqueId}&req_for=edit`,
        {
          pincode: pinCheck.pincode,
          locality: newPinForm.locality.trim(),
          lat: coordCheck.lat,
          lng: coordCheck.lng,
        },
        { headers: { ...authHeaderObj() } }
      );
      setActiveDistrictPincodes(res.data?.pincodes || []);
      setNewPinForm({ pincode: "", locality: "", lat: "", lng: "" });
      dispatch(setAlert({ message: res.data?.message || "Pincode added.", type: "success" }));
      await refreshDistricts();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to add pincode.", type: "error" }));
    } finally {
      setAddingPin(false);
    }
  };

  const handleSavePinEdit = async () => {
    if (!selectedDistrictForPincodes || !editingPin) return;
    const pinCheck = validatePincode(editingPin.pincode, country?.iso2 || "IN");
    if (!pinCheck.valid || !pinCheck.pincode) {
      dispatch(setAlert({ message: pinCheck.message || "Valid pincode is required.", type: "error" }));
      return;
    }
    const coordCheck = validateCoordinates(editingPin.lat, editingPin.lng);
    if (!coordCheck.valid) {
      dispatch(setAlert({ message: coordCheck.message, type: "error" }));
      return;
    }
    try {
      setSavingPinEdit(true);
      const distId = selectedDistrictForPincodes.id || selectedDistrictForPincodes._id;
      const res = await axios.put(
        `${API_URL}/geolocation/district-pincode/${distId}/${encodeURIComponent(editingPin.originalPincode)}?unique_id=${moduleUniqueId}&req_for=edit`,
        {
          new_pincode: pinCheck.pincode,
          locality: editingPin.locality,
          lat: coordCheck.lat,
          lng: coordCheck.lng,
        },
        { headers: { ...authHeaderObj() } }
      );
      setActiveDistrictPincodes(res.data?.pincodes || []);
      setEditingPin(null);
      dispatch(setAlert({ message: res.data?.message || "Pincode updated.", type: "success" }));
      await refreshDistricts();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to update pincode.", type: "error" }));
    } finally {
      setSavingPinEdit(false);
    }
  };

  const handleDeletePincode = async (pinCodeStr) => {
    if (!selectedDistrictForPincodes) return;
    try {
      const distId = selectedDistrictForPincodes.id || selectedDistrictForPincodes._id;
      const res = await axios.delete(
        `${API_URL}/geolocation/district-pincode/${distId}/${encodeURIComponent(pinCodeStr)}?unique_id=${moduleUniqueId}&req_for=delete`,
        { headers: { ...authHeaderObj() } }
      );
      setActiveDistrictPincodes(res.data?.pincodes || []);
      dispatch(setAlert({ message: res.data?.message || "Pincode deleted.", type: "success" }));
      await refreshDistricts();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to delete pincode.", type: "error" }));
    }
  };

  // Deactivate district with OTP
  const handleDeactivate = (district) => {
    setConfirmationPopup({
      isOpen: true,
      title: "Deactivate District",
      message: `Are you sure you want to deactivate "${district.name}"? This action will disable all associated cities and zones.`,
      mode: "text",
      variant: "danger",
      confirmText: "Send OTP & Proceed",
      onConfirm: async () => {
        try {
          const res = await axios.post(
            `${API_URL}/geolocation/request-deactivation-otp?unique_id=${moduleUniqueId}&req_for=add`,
            {
              type: "district",
              country: country.name,
              state: stateData.name,
              district: district.name,
            },
            { headers: { ...authHeaderObj() } }
          );

          if (res.data.status === "success") {
            dispatch(setAlert({ message: "OTP sent successfully to your registered email.", type: "success" }));

            setConfirmationPopup({
              isOpen: true,
              title: "Verify OTP for District Deactivation",
              message: `Please enter the 6-digit OTP sent to your email to confirm the deactivation of "${district.name}".`,
              mode: "otp",
              variant: "danger",
              confirmText: "Verify & Deactivate",
              onConfirm: async (otp) => {
                try {
                  const verifyRes = await axios.post(
                    `${API_URL}/geolocation/deactivate-district?unique_id=${moduleUniqueId}&req_for=edit`,
                    {
                      district_id: district.id,
                      otp: otp,
                    },
                    { headers: { ...authHeaderObj() } }
                  );

                  if (verifyRes.data.status === "success") {
                    dispatch(setAlert({ message: verifyRes.data.message, type: "success" }));
                    setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
                    await refreshDistricts();
                  } else {
                    dispatch(setAlert({ message: verifyRes.data.message || "Failed to deactivate district.", type: "error" }));
                  }
                } catch (verifyErr) {
                  console.error("❌ OTP Verification Error:", verifyErr);
                  const msg = verifyErr.response?.data?.message || "Invalid or expired OTP.";
                  dispatch(setAlert({ message: msg, type: "error" }));
                }
              },
            });
          } else {
            dispatch(setAlert({ message: res.data.message || "Failed to send OTP.", type: "error" }));
          }
        } catch (otpErr) {
          console.error("❌ Send OTP Error:", otpErr);
          const msg = otpErr.response?.data?.message || "Failed to send OTP. Try again.";
          dispatch(setAlert({ message: msg, type: "error" }));
        }
      },
    });
  };

  const activeDistricts = districts.filter((d) => d.is_active);
  const inactiveDistricts = districts.filter((d) => !d.is_active);

  // Map clusters to their corresponding districts
  const { clusterDistrictMap, clusteredDistricts, unclusteredDistricts } = useMemo(() => {
    const map = new Map();
    const clusteredIdSet = new Set();
    const clusteredNameSet = new Set();

    const activeList = districts.filter((d) => d.is_active);

    for (const clu of clusters) {
      const cluId = (clu._id || clu.id || "").toString();
      const rawDistIds = (clu.district_ids || []).map((d) =>
        (typeof d === "object" && d !== null ? (d._id || d.id || "") : d).toString()
      );
      const rawDistNames = (clu.district_names || []).map((n) =>
        (n || "").toString().toLowerCase().trim()
      );

      const matched = activeList.filter((d) => {
        const dId = (d.id || d._id || "").toString();
        const dName = (d.name || "").toLowerCase().trim();
        return rawDistIds.includes(dId) || rawDistNames.includes(dName);
      });

      map.set(cluId, matched);
      matched.forEach((d) => {
        clusteredIdSet.add((d.id || d._id).toString());
        clusteredNameSet.add((d.name || "").toLowerCase().trim());
      });
    }

    const clustered = activeList.filter((d) => {
      const dId = (d.id || d._id || "").toString();
      const dName = (d.name || "").toLowerCase().trim();
      return clusteredIdSet.has(dId) || clusteredNameSet.has(dName);
    });

    const unclustered = activeList.filter((d) => {
      const dId = (d.id || d._id || "").toString();
      const dName = (d.name || "").toLowerCase().trim();
      return !clusteredIdSet.has(dId) && !clusteredNameSet.has(dName);
    });

    return {
      clusterDistrictMap: map,
      clusteredDistricts: clustered,
      unclusteredDistricts: unclustered,
    };
  }, [clusters, districts]);

  // Toggle cluster accordion expansion
  const toggleClusterExpand = (clusterId) => {
    setExpandedClusterIds((prev) => {
      const next = new Set(prev);
      const strId = clusterId.toString();
      if (next.has(strId)) {
        next.delete(strId);
      } else {
        next.add(strId);
      }
      return next;
    });
  };

  // Filtered clusters for search
  const filteredClusters = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return clusters;

    return clusters.filter((clu) => {
      const nameMatch = (clu.cluster_name || "").toLowerCase().includes(q);
      const codeMatch = (clu.cluster_code || "").toLowerCase().includes(q);
      const dists = clusterDistrictMap.get((clu._id || clu.id || "").toString()) || [];
      const distMatch = dists.some((d) => (d.name || "").toLowerCase().includes(q));
      return nameMatch || codeMatch || distMatch;
    });
  }, [clusters, searchQuery, clusterDistrictMap]);

  // Filtered unclustered districts for search
  const filteredUnclusteredDistricts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return unclusteredDistricts;
    return unclusteredDistricts.filter((d) => (d.name || "").toLowerCase().includes(q));
  }, [unclusteredDistricts, searchQuery]);

  const totalPages = Math.ceil(filteredUnclusteredDistricts.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentUnclusteredDistricts = filteredUnclusteredDistricts.slice(
    startIndex,
    startIndex + itemsPerPage
  );

  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  // Filter pincodes inside modal
  const filteredModalPincodes = activeDistrictPincodes.filter((p) => {
    if (!pincodeSearchQuery) return true;
    const query = pincodeSearchQuery.toLowerCase();
    const pinStr = (p.pincode || "").toString().toLowerCase();
    const locStr = (p.locality || "").toLowerCase();
    return pinStr.includes(query) || locStr.includes(query);
  });

  // Reusable district card renderer
  const [areaTypeFilter, setAreaTypeFilter] = useState("all"); // 'all' | 'urban' | 'rural' | 'unassigned'
  const [selectedAreaDistrictIds, setSelectedAreaDistrictIds] = useState([]);
  const [updatingAreaType, setUpdatingAreaType] = useState(false);

  const handleSetSingleDistrictAreaType = async (district, nextType) => {
    const id = (district.id || district._id || "").toString();
    if (!id) return;
    try {
      setUpdatingAreaType(true);
      await axios.put(
        `${API_URL}/geolocation/update-district/${id}?unique_id=${moduleUniqueId}&req_for=edit`,
        { area_type: nextType },
        { headers: { ...authHeaderObj() } }
      );
      setDistricts((prev) => prev.map((item) => ((item.id || item._id || "").toString() === id ? { ...item, area_type: nextType } : item)));
      dispatch(setAlert({ type: "success", message: `${district.name} marked as ${nextType.toUpperCase()}` }));
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err?.response?.data?.message || "Failed to update district area type." }));
    } finally {
      setUpdatingAreaType(false);
    }
  };

  const handleBulkSetAreaType = async (nextType) => {
    if (selectedAreaDistrictIds.length === 0) return;
    try {
      setUpdatingAreaType(true);
      await axios.patch(
        `${API_URL}/geolocation/bulk-district-area-type?unique_id=${moduleUniqueId}&req_for=edit`,
        { district_ids: selectedAreaDistrictIds, area_type: nextType },
        { headers: { ...authHeaderObj() } }
      );
      const idSet = new Set(selectedAreaDistrictIds.map(String));
      setDistricts((prev) => prev.map((item) => (idSet.has((item.id || item._id || "").toString()) ? { ...item, area_type: nextType } : item)));
      setSelectedAreaDistrictIds([]);
      dispatch(setAlert({ type: "success", message: `Marked ${idSet.size} district(s) as ${nextType.toUpperCase()}` }));
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err?.response?.data?.message || "Failed to bulk update district area types." }));
    } finally {
      setUpdatingAreaType(false);
    }
  };

  const toggleAreaSelectDistrict = (id) => {
    const strId = String(id);
    setSelectedAreaDistrictIds((prev) => (prev.includes(strId) ? prev.filter((x) => x !== strId) : [...prev, strId]));
  };

  const renderDistrictCard = (d, isClustered = false, clusterName = "") => {
    const pincodesCount = d.pincodes_count || (d.pincodes ? d.pincodes.length : 0);
    const hasCoords = (d.lat && Number(d.lat) !== 0) || (d.lng && Number(d.lng) !== 0);

    return (
      <div
        key={d.id || d._id}
        className="card hover:shadow-lg transition-all duration-300 transform hover:-translate-y-1 group border border-slate-200/80 hover:border-primary/40 flex flex-col justify-between bg-white"
      >
        <div className="p-4 sm:p-5 flex flex-col h-full justify-between">
          <div>
            {/* Header */}
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shadow-xs ${
                    isClustered
                      ? "bg-linear-to-br from-primary to-primary-end text-white"
                      : "bg-linear-to-br from-amber-500 to-amber-600 text-white"
                  }`}
                >
                  <FaMapMarkerAlt className="text-base" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-text-primary group-hover:text-primary transition-colors line-clamp-1">
                    {d.name}
                  </h4>
                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                    <span className="text-[11px] text-text-secondary flex items-center">
                      <FaCheckCircle className="text-success mr-1 w-2.5 h-2.5" />
                      Active
                    </span>
                    {isClustered ? (
                      <span className="text-[10px] bg-primary/10 text-primary font-semibold px-1.5 py-0.5 rounded-sm">
                        {clusterName || "Clustered"}
                      </span>
                    ) : (
                      <span className="text-[10px] bg-amber-100 text-amber-800 font-semibold px-1.5 py-0.5 rounded-sm">
                        Standalone
                      </span>
                    )}
                    <select
                      value={d.area_type || "unassigned"}
                      disabled={updatingAreaType}
                      onChange={(e) => handleSetSingleDistrictAreaType(d, e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-sm border cursor-pointer ${
                        d.area_type === "urban"
                          ? "bg-indigo-100 text-indigo-800 border-indigo-200"
                          : d.area_type === "rural"
                          ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                          : d.area_type === "mixed"
                          ? "bg-amber-100 text-amber-800 border-amber-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                      title="Mark District as Urban, Rural or Mixed"
                    >
                      <option value="unassigned">Unmarked</option>
                      <option value="urban">Urban</option>
                      <option value="rural">Rural</option>
                      <option value="mixed">Mixed</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={selectedAreaDistrictIds.includes((d.id || d._id || "").toString())}
                  onChange={() => toggleAreaSelectDistrict(d.id || d._id)}
                  className="w-3.5 h-3.5 accent-indigo-600 cursor-pointer mr-1"
                  title="Select for bulk Urban/Rural marking"
                />
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                  <button
                    type="button"
                    onClick={() =>
                      setDistrictModal({
                        isOpen: true,
                        mode: "edit",
                        id: d.id || d._id,
                        name: d.name || "",
                        lat: d.lat ?? "",
                        lng: d.lng ?? "",
                        expected_pincodes_count: d.expected_pincodes_count || "",
                        pincodesText: "",
                      })
                    }
                    className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-primary/10 transition-colors"
                    title="Edit / Fix District"
                  >
                    <FaEdit className="text-xs" />
                  </button>
                </RenderIfPermission>
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                  <button
                    type="button"
                    onClick={() => handleDeleteDistrict(d)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    title="Delete District"
                  >
                    <FaTrash className="text-xs" />
                  </button>
                </RenderIfPermission>
              </div>
            </div>

            {/* Coordinates Pill */}
            <div className="mb-3 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 font-medium flex items-center gap-1">
                <FaCompass className="text-primary text-xs" /> Coords
              </span>
              <span className="font-mono text-slate-800 font-semibold text-[10px]">
                {hasCoords ? `${Number(d.lat).toFixed(4)}, ${Number(d.lng).toFixed(4)}` : "Lat/Lng not set"}
              </span>
            </div>

            {/* Stats Grid: Pincodes & Urban/Rural */}
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className="bg-emerald-50/80 border border-emerald-100 rounded-lg p-2 text-center">
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  <FaMapPin className="text-emerald-600 text-[10px]" />
                  <span className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider">Pincodes</span>
                </div>
                <p className="text-sm font-black text-emerald-950">
                  {pincodesCount}
                  {d.expected_pincodes_count ? <span className="text-[10px] font-semibold text-emerald-600"> / {d.expected_pincodes_count}</span> : null}
                </p>
              </div>
              <div className="bg-blue-50/80 border border-blue-100 rounded-lg p-2 text-center">
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  <FaBuilding className="text-blue-600 text-[10px]" />
                  <span className="text-[9px] font-bold text-blue-700 uppercase tracking-wider">Cities</span>
                </div>
                <p className="text-[11px] font-bold text-blue-900 mt-0.5">
                  {d.urban_cities_count || 0}U • {d.rural_cities_count || 0}R
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100 mt-2">
            <button
              type="button"
              onClick={() => handleOpenPincodesModal(d)}
              className="w-full py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 hover:text-emerald-800 text-xs font-bold rounded-lg border border-emerald-200 transition-colors flex items-center justify-center gap-1"
            >
              <FaMapPin className="text-[11px]" />
              <span>View Pincodes & Coords</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigate(location.pathname.replace("/active-districts", "/urban-cities"), {
                  state: {
                    district: {
                      id: d.id || d._id,
                      name: d.name,
                    },
                    state: stateData,
                    country,
                  },
                })
              }
              className="w-full py-1 px-2.5 text-slate-500 hover:text-primary text-[11px] font-medium transition-colors flex items-center justify-center gap-1"
            >
              <span>Explore Cities</span>
              <FiChevronRight className="text-[11px]" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <PageHeader
          icon={FaMapMarkerAlt}
          title={
            <div className="flex items-center gap-3">
              <span className="text-xl font-bold text-text-primary">
                Setup Locations
              </span>
              <span className="text-sm font-semibold text-text-secondary bg-primary/10 px-2 py-0.5 rounded-full">
                Active Districts
              </span>
            </div>
          }
          description="Manage districts, pincodes coverage, and geographical coordinates for your selected state."
          backButton={{
            label: "Back to States",
            onClick: () => navigate(location.pathname.replace("/active-districts", "/active-states"), {
              state: { country }
            }),
          }}
        />
      </div>

      <div className="card hover:shadow-xl transition-all duration-300">
        <div className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-linear-to-br from-primary/10 to-primary/20 text-primary shadow-inner">
                <FaGlobeAmericas className="text-2xl" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-text-primary">
                    {stateData?.name || "State"}
                  </h2>
                  <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-700">
                    Active
                  </span>
                </div>
                <p className="text-text-secondary text-sm">
                  {country?.name} • State ID: {stateData?.id}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => { setTableSearch(""); setDistrictsTableOpen(true); }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-slate-300"
              >
                <FaTable className="text-xs" />
                <span>Districts Table</span>
              </button>
              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="add">
                <button
                  type="button"
                  onClick={() =>
                    setDistrictModal({
                      isOpen: true,
                      mode: "add",
                      id: null,
                      name: "",
                      lat: "",
                      lng: "",
                      expected_pincodes_count: "",
                      pincodesText: "",
                    })
                  }
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-sm"
                >
                  <FaPlus className="text-xs" />
                  <span>Add District</span>
                </button>
              </RenderIfPermission>
              <button
                type="button"
                onClick={downloadStateSampleTemplate}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-slate-300"
              >
                <FaDownload className="text-xs" />
                <span>Sample CSV</span>
              </button>
              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                <button
                  type="button"
                  onClick={() => {
                    setUploadError(null);
                    setUploadFile(null);
                    setParsedData([]);
                    setRejectedRows([]);
                    setUploadStats({ total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 });
                    setIsUploadModalOpen(true);
                  }}
                  className="px-3.5 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-sm"
                >
                  <FaUpload className="text-xs" />
                  <span>Bulk Upload Districts</span>
                </button>
              </RenderIfPermission>
              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                <button
                  type="button"
                  onClick={() => setStatusModal("activate")}
                  className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-blue-200"
                  title="Activate an inactive district"
                >
                  <FaCheckCircle className="text-xs" />
                  <span>Activate ({inactiveDistricts.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusModal("deactivate")}
                  className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-red-200"
                  title="Deactivate an active district"
                >
                  <FaBan className="text-xs" />
                  <span>Deactivate</span>
                </button>
              </RenderIfPermission>
              <div className="text-right ml-2">
                <p className="text-xs text-text-secondary">Districts Active</p>
                <p className="text-sm font-bold text-primary">{activeDistricts.length} Districts</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ✅ Clustered vs Unclustered Section */}
      <RenderIfPermission 
        requiredUniqueId={moduleUniqueId}
        permission="view"
      >
        {/* ✅ Two High-Level Selector Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card A: Clustered Districts */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              setActiveViewTab("clustered");
              setCurrentPage(1);
              setSearchQuery("");
            }}
            className={`p-5 rounded-2xl border-2 cursor-pointer transition-all duration-300 text-left relative overflow-hidden flex flex-col justify-between ${
              activeViewTab === "clustered"
                ? "bg-linear-to-br from-primary/10 via-white to-primary/5 border-primary shadow-lg ring-2 ring-primary/20"
                : "bg-white border-slate-200 hover:border-slate-300 hover:shadow-md"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                      activeViewTab === "clustered"
                        ? "bg-primary text-white shadow-md"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <FaLayerGroup className="text-xl" />
                  </div>
                  <div>
                    <h3 className="font-black text-lg text-text-primary">Clustered Districts</h3>
                    <p className="text-xs text-text-secondary">Districts organized under formed franchisee clusters</p>
                  </div>
                </div>
                {activeViewTab === "clustered" && (
                  <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-primary text-white shadow-xs">
                    Viewing Active
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 mt-2">
                <div className="bg-white/80 border border-slate-200/80 rounded-xl p-2.5 text-center shadow-xs">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Formed Clusters</p>
                  <p className="text-xl font-black text-primary mt-0.5">{clusters.length}</p>
                </div>
                <div className="bg-white/80 border border-slate-200/80 rounded-xl p-2.5 text-center shadow-xs">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Assigned Districts</p>
                  <p className="text-xl font-black text-emerald-600 mt-0.5">{clusteredDistricts.length}</p>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-text-secondary font-medium">Click to view cluster cards & mapped districts</span>
              <span
                className={`font-bold flex items-center gap-1 ${
                  activeViewTab === "clustered" ? "text-primary" : "text-slate-400"
                }`}
              >
                Explore Clusters <FiChevronRight />
              </span>
            </div>
          </div>

          {/* Card B: Unclustered Districts */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              setActiveViewTab("unclustered");
              setCurrentPage(1);
              setSearchQuery("");
            }}
            className={`p-5 rounded-2xl border-2 cursor-pointer transition-all duration-300 text-left relative overflow-hidden flex flex-col justify-between ${
              activeViewTab === "unclustered"
                ? "bg-linear-to-br from-amber-500/10 via-white to-amber-500/5 border-amber-500 shadow-lg ring-2 ring-amber-500/20"
                : "bg-white border-slate-200 hover:border-slate-300 hover:shadow-md"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                      activeViewTab === "unclustered"
                        ? "bg-amber-500 text-white shadow-md"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <FaCity className="text-xl" />
                  </div>
                  <div>
                    <h3 className="font-black text-lg text-text-primary">Unclustered Districts</h3>
                    <p className="text-xs text-text-secondary">Standalone districts awaiting cluster assignment</p>
                  </div>
                </div>
                {activeViewTab === "unclustered" && (
                  <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-amber-500 text-white shadow-xs">
                    Viewing Active
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 mt-2">
                <div className="bg-white/80 border border-slate-200/80 rounded-xl p-2.5 text-center shadow-xs">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Standalone Districts</p>
                  <p className="text-xl font-black text-amber-600 mt-0.5">{unclusteredDistricts.length}</p>
                </div>
                <div className="bg-white/80 border border-slate-200/80 rounded-xl p-2.5 text-center shadow-xs">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Pincodes</p>
                  <p className="text-xl font-black text-slate-800 mt-0.5">
                    {unclusteredDistricts.reduce((acc, d) => acc + (d.pincodes_count || (d.pincodes?.length || 0)), 0)}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-text-secondary font-medium">Click to view direct district cards & coordinates</span>
              <span
                className={`font-bold flex items-center gap-1 ${
                  activeViewTab === "unclustered" ? "text-amber-600" : "text-slate-400"
                }`}
              >
                Explore Districts <FiChevronRight />
              </span>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* VIEW 1: CLUSTERED DISTRICTS VIEW */}
        {/* ============================================================== */}
        {activeViewTab === "clustered" && (
          <div className="space-y-4">
            {/* Search and Header bar */}
            <div className="card hover:shadow-xl transition-all duration-300">
              <div className="p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-linear-to-br from-primary to-primary-end text-white shadow-sm">
                      <FaLayerGroup className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-text-primary">Formed Franchisee Clusters</h3>
                      <p className="text-text-secondary text-sm">
                        Cluster cards for {stateData?.name}. Expand a cluster to inspect its associated districts.
                      </p>
                    </div>
                  </div>
                  <div className="px-3.5 py-1.5 bg-primary/10 text-primary rounded-full text-xs font-bold">
                    {clusters.length} {clusters.length === 1 ? "Cluster" : "Clusters"} Active
                  </div>
                </div>

                <div className="relative">
                  <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by cluster name, cluster code, or district name..."
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                    >
                      <FaTimes />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Clusters List */}
            {clustersLoading ? (
              <div className="card p-12 text-center text-slate-500 text-sm flex items-center justify-center gap-3">
                <FaSpinner className="animate-spin text-primary text-xl" />
                <span>Loading formed franchisee clusters...</span>
              </div>
            ) : filteredClusters.length === 0 ? (
              <div className="card p-12 text-center border-2 border-dashed border-slate-200 rounded-2xl">
                <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-3 text-primary">
                  <FaBoxes className="text-2xl" />
                </div>
                <h4 className="text-base font-bold text-slate-800">
                  {clusters.length === 0
                    ? `No Franchisee Clusters Formed in ${stateData?.name} Yet`
                    : `No clusters matching "${searchQuery}"`}
                </h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  {clusters.length === 0
                    ? "Districts in this state have not been assigned to a cluster yet. You can view all standalone districts in the 'Unclustered Districts' tab."
                    : "Try adjusting your search terms or view unclustered districts."}
                </p>
                <div className="mt-4 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveViewTab("unclustered");
                      setSearchQuery("");
                    }}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs transition-colors"
                  >
                    View Unclustered Districts ({unclusteredDistricts.length})
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredClusters.map((clu) => {
                  const cluId = (clu._id || clu.id || "").toString();
                  const isExpanded = expandedClusterIds.has(cluId);
                  const distList = clusterDistrictMap.get(cluId) || [];
                  const totalPinsInCluster = distList.reduce(
                    (acc, d) => acc + (d.pincodes_count || (d.pincodes?.length || 0)),
                    0
                  );

                  return (
                    <div
                      key={cluId}
                      className="card border border-slate-200/90 hover:border-primary/50 transition-all duration-200 shadow-xs hover:shadow-md rounded-2xl overflow-hidden bg-white"
                    >
                      {/* Cluster Card Header */}
                      <div className="p-4 sm:p-5 bg-linear-to-r from-slate-50/90 via-white to-primary/5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-xl bg-linear-to-br from-primary to-primary-end flex items-center justify-center text-white shadow-sm shrink-0">
                            <FaSitemap className="text-lg" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-extrabold text-base text-slate-900">
                                {clu.cluster_name || "Franchisee Cluster"}
                              </h4>
                              {clu.cluster_code && (
                                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-800">
                                  {clu.cluster_code}
                                </span>
                              )}
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                                {clu.status || "Active"}
                              </span>
                            </div>

                            <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                              <span>State: <strong className="text-slate-700">{stateData?.name}</strong></span>
                              {(clu.serviced_warehouse_name || clu.warehouse_name) && (
                                <>
                                  <span>•</span>
                                  <span className="flex items-center gap-1 text-primary font-medium">
                                    <FaWarehouse className="text-[10px]" />
                                    {clu.serviced_warehouse_name || clu.warehouse_name}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* Cluster Metrics & Accordion Toggle */}
                        <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="px-3 py-1 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold shadow-2xs">
                              <strong className="text-primary font-bold">{distList.length}</strong> Districts
                            </span>
                            <span className="px-3 py-1 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold shadow-2xs">
                              <strong className="text-emerald-600 font-bold">{totalPinsInCluster}</strong> Pincodes
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleClusterExpand(cluId)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:border-primary text-xs font-bold text-slate-700 hover:text-primary bg-white transition-colors flex items-center gap-1.5 shadow-2xs"
                          >
                            <span>{isExpanded ? "Collapse" : "View Districts"}</span>
                            {isExpanded ? <FaChevronUp className="text-[10px]" /> : <FaChevronDown className="text-[10px]" />}
                          </button>
                        </div>
                      </div>

                      {/* Expanded Districts Grid */}
                      {isExpanded && (
                        <div className="p-4 sm:p-5 bg-slate-50/50">
                          {distList.length === 0 ? (
                            <div className="p-6 text-center text-slate-500 text-xs bg-white rounded-xl border border-dashed border-slate-200">
                              <FaMapMarkerAlt className="text-slate-300 text-2xl mx-auto mb-1.5" />
                              <p className="font-semibold text-slate-700">No Districts Mapped</p>
                              <p className="text-slate-400 mt-0.5">
                                This cluster does not currently have active districts mapped in the system.
                              </p>
                            </div>
                          ) : (
                            <div>
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                                  Districts in {clu.cluster_name} ({distList.filter((d) => areaTypeFilter === "all" || (d.area_type || "unassigned") === areaTypeFilter).length} / {distList.length})
                                </p>
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 text-[11px] font-bold">
                                      {[
                                        { k: "all", label: "All" },
                                        { k: "urban", label: "Urban" },
                                        { k: "rural", label: "Rural" },
                                        { k: "mixed", label: "Mixed" },
                                        { k: "unassigned", label: "Unmarked" }
                                      ].map((tab) => (
                                      <button
                                        key={tab.k}
                                        type="button"
                                        onClick={() => setAreaTypeFilter(tab.k)}
                                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                                          areaTypeFilter === tab.k
                                            ? "bg-indigo-600 text-white"
                                            : "text-slate-600 hover:bg-slate-100"
                                        }`}
                                      >
                                        {tab.label}
                                      </button>
                                    ))}
                                  </div>
                                  {selectedAreaDistrictIds.length > 0 && (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={updatingAreaType}
                                        onClick={() => handleBulkSetAreaType("urban")}
                                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Mark Urban ({selectedAreaDistrictIds.length})
                                      </button>
                                      <button
                                        type="button"
                                        disabled={updatingAreaType}
                                        onClick={() => handleBulkSetAreaType("rural")}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Mark Rural ({selectedAreaDistrictIds.length})
                                      </button>
                                      <button
                                        type="button"
                                        disabled={updatingAreaType}
                                        onClick={() => handleBulkSetAreaType("mixed")}
                                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Mark Mixed ({selectedAreaDistrictIds.length})
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                {distList
                                  .filter((d) => areaTypeFilter === "all" || (d.area_type || "unassigned") === areaTypeFilter)
                                  .map((d) => renderDistrictCard(d, true, clu.cluster_name))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW 2: UNCLUSTERED DISTRICTS VIEW */}
        {/* ============================================================== */}
        {activeViewTab === "unclustered" && (
          <div className="space-y-4">
            {/* Search and Header bar */}
            <div className="card hover:shadow-xl transition-all duration-300">
              <div className="p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-linear-to-br from-amber-500 to-amber-600 text-white shadow-sm">
                      <FaCity className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-text-primary">Standalone / Unclustered Districts</h3>
                      <p className="text-text-secondary text-sm">
                        Active districts in {stateData?.name} that do not belong to any cluster yet.
                      </p>
                    </div>
                  </div>
                  <div className="px-3.5 py-1.5 bg-amber-100 text-amber-800 rounded-full text-xs font-bold">
                    {unclusteredDistricts.length} {unclusteredDistricts.length === 1 ? "District" : "Districts"} Available
                  </div>
                </div>

                <div className="relative">
                  <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Search standalone districts by name..."
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                    >
                      <FaTimes />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Unclustered Grid */}
            {unclusteredDistricts.length === 0 ? (
              <div className="card p-12 text-center border-2 border-dashed border-slate-200 rounded-2xl">
                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-3 text-emerald-600">
                  <FaCheckCircle className="text-2xl" />
                </div>
                <h4 className="text-base font-bold text-slate-800">
                  All Active Districts Are Clustered!
                </h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  Every active district in {stateData?.name} has already been assigned to a franchisee cluster.
                </p>
                <div className="mt-4 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveViewTab("clustered");
                      setSearchQuery("");
                    }}
                    className="px-4 py-2 bg-primary hover:bg-primary-end text-white text-xs font-bold rounded-xl shadow-xs transition-colors"
                  >
                    View Clustered Districts ({clusteredDistricts.length})
                  </button>
                </div>
              </div>
            ) : filteredUnclusteredDistricts.length === 0 ? (
              <div className="card p-12 text-center text-slate-500">
                <FaSearch className="text-2xl text-slate-300 mx-auto mb-2" />
                <p className="font-semibold text-sm text-slate-700">No Standalone Districts Match Your Search</p>
                <p className="text-xs text-slate-400 mt-1">
                  No unclustered district found matching "{searchQuery}".
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {currentUnclusteredDistricts.map((d) => renderDistrictCard(d, false))}
                </div>

                <div className="mt-6">
                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    onPageChange={handlePageChange}
                    totalItems={filteredUnclusteredDistricts.length}
                    pageSize={itemsPerPage}
                    className="mt-6 border-t border-border pt-4"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* ✅ Pincodes & Coordinates Viewer Modal */}
        {selectedDistrictForPincodes && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              {/* Modal Header */}
              <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500 flex items-center justify-center text-white shadow-md">
                    <FaMapPin className="text-base" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base flex items-center gap-2">
                      <span>{selectedDistrictForPincodes.name}</span>
                      <span className="text-xs font-normal text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-800">
                        {stateData?.name}
                      </span>
                    </h3>
                    <p className="text-slate-400 text-xs mt-0.5">
                      Pincodes List & Geographic Coordinates (Latitude / Longitude)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDistrictForPincodes(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-md transition-colors"
                >
                  <FaTimes className="text-base" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4">
                {/* District Overview Card */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-500">District Center Coordinates</p>
                      <p className="font-mono font-bold text-sm text-slate-800 mt-0.5">
                        {selectedDistrictForPincodes.lat || selectedDistrictForPincodes.lng
                          ? `Lat: ${Number(selectedDistrictForPincodes.lat).toFixed(4)} • Lng: ${Number(selectedDistrictForPincodes.lng).toFixed(4)}`
                          : "Not calibrated"}
                      </p>
                    </div>
                  </div>
                  <div className="px-3.5 py-1.5 bg-emerald-100 text-emerald-800 rounded-full font-bold text-xs">
                    {activeDistrictPincodes.length} Pincodes Covered
                  </div>
                </div>

                {/* Search Bar & Add Pincode */}
                <div className="space-y-2.5">
                  <div className="relative">
                    <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                    <input
                      type="text"
                      value={pincodeSearchQuery}
                      onChange={(e) => setPincodeSearchQuery(e.target.value)}
                      placeholder="Search by 6-digit pincode, locality, or area name..."
                      className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                    <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <input
                        type="text"
                        value={newPinForm.pincode}
                        onChange={(e) => setNewPinForm((p) => ({ ...p, pincode: e.target.value }))}
                        placeholder="Pincode*"
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                      />
                      <input
                        type="text"
                        value={newPinForm.locality}
                        onChange={(e) => setNewPinForm((p) => ({ ...p, locality: e.target.value }))}
                        placeholder="Locality / Area"
                        className="flex-1 min-w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                      <input
                        type="number"
                        step="any"
                        value={newPinForm.lat}
                        onChange={(e) => setNewPinForm((p) => ({ ...p, lat: e.target.value }))}
                        placeholder="Lat"
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                      />
                      <input
                        type="number"
                        step="any"
                        value={newPinForm.lng}
                        onChange={(e) => setNewPinForm((p) => ({ ...p, lng: e.target.value }))}
                        placeholder="Lng"
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddPincode}
                        disabled={addingPin}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg whitespace-nowrap disabled:opacity-50"
                      >
                        {addingPin ? "..." : "+ Add Pin"}
                      </button>
                    </div>
                  </RenderIfPermission>
                </div>

                {/* Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    {districtPincodesLoading ? (
                      <div className="p-8 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
                        <FaSpinner className="animate-spin text-primary" />
                        <span>Loading district pincodes...</span>
                      </div>
                    ) : filteredModalPincodes.length === 0 ? (
                      <div className="p-10 text-center text-slate-500">
                        <FaMapPin className="text-3xl text-slate-300 mx-auto mb-2" />
                        <p className="font-semibold text-sm text-slate-700">No Pincodes Found</p>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                          {pincodeSearchQuery
                            ? `No pincode matching "${pincodeSearchQuery}".`
                            : "No pincodes have been uploaded for this district yet. You can upload pincodes using the Bulk Upload feature in Active States."}
                        </p>
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5">#</th>
                            <th className="px-4 py-2.5">Pincode</th>
                            <th className="px-4 py-2.5">Locality / Area</th>
                            <th className="px-4 py-2.5">Latitude</th>
                            <th className="px-4 py-2.5">Longitude</th>
                            <th className="px-4 py-2.5 text-center">Status</th>
                            <th className="px-4 py-2.5 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {filteredModalPincodes.map((pin, idx) => {
                            const isEditingThis = editingPin && editingPin.originalPincode === pin.pincode;
                            return (
                            <tr key={idx} className="hover:bg-slate-50/80">
                              <td className="px-4 py-2 text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                              <td className="px-4 py-2 font-mono font-bold text-primary text-xs">
                                {isEditingThis ? (
                                  <input
                                    type="text"
                                    value={editingPin.pincode}
                                    onChange={(e) => setEditingPin((p) => ({ ...p, pincode: e.target.value }))}
                                    className="w-24 px-2 py-1 border border-slate-300 rounded text-xs font-mono"
                                  />
                                ) : (
                                  pin.pincode
                                )}
                              </td>
                              <td className="px-4 py-2 font-medium">
                                {isEditingThis ? (
                                  <input
                                    type="text"
                                    value={editingPin.locality}
                                    onChange={(e) => setEditingPin((p) => ({ ...p, locality: e.target.value }))}
                                    className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                                  />
                                ) : (
                                  pin.locality || selectedDistrictForPincodes.name
                                )}
                              </td>
                              <td className="px-4 py-2 font-mono text-slate-600 text-[11px]">
                                {isEditingThis ? (
                                  <input
                                    type="number"
                                    step="any"
                                    value={editingPin.lat}
                                    onChange={(e) => setEditingPin((p) => ({ ...p, lat: e.target.value }))}
                                    className="w-20 px-1.5 py-1 border border-slate-300 rounded text-xs font-mono"
                                  />
                                ) : (
                                  pin.lat ? Number(pin.lat).toFixed(4) : "-"
                                )}
                              </td>
                              <td className="px-4 py-2 font-mono text-slate-600 text-[11px]">
                                {isEditingThis ? (
                                  <input
                                    type="number"
                                    step="any"
                                    value={editingPin.lng}
                                    onChange={(e) => setEditingPin((p) => ({ ...p, lng: e.target.value }))}
                                    className="w-20 px-1.5 py-1 border border-slate-300 rounded text-xs font-mono"
                                  />
                                ) : (
                                  pin.lng ? Number(pin.lng).toFixed(4) : "-"
                                )}
                              </td>
                              <td className="px-4 py-2 text-center">
                                <span className="px-2 py-0.5 bg-green-100 text-green-700 font-bold text-[10px] rounded-full">
                                  Active
                                </span>
                              </td>
                              <td className="px-4 py-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  {isEditingThis ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={handleSavePinEdit}
                                        disabled={savingPinEdit}
                                        className="px-2 py-1 bg-primary text-white rounded text-[10px] font-bold"
                                      >
                                        {savingPinEdit ? "..." : "Save"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingPin(null)}
                                        className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[10px] font-bold"
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingPin({
                                            originalPincode: pin.pincode,
                                            pincode: pin.pincode || "",
                                            locality: pin.locality || "",
                                            lat: pin.lat ?? "",
                                            lng: pin.lng ?? "",
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-primary"
                                        title="Edit Pincode"
                                      >
                                        <FaEdit className="text-[11px]" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeletePincode(pin.pincode)}
                                        className="p-1 text-slate-400 hover:text-red-600"
                                        title="Delete Pincode"
                                      >
                                        <FaTrash className="text-[11px]" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 px-6 py-3.5 border-t border-slate-200 flex items-center justify-between">
                <p className="text-xs text-slate-500">
                  Showing {filteredModalPincodes.length} of {activeDistrictPincodes.length} pincodes
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedDistrictForPincodes(null)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Activate / Deactivate District Modal */}
        {statusModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
              <div className={`px-6 py-4 text-white flex items-center justify-between ${statusModal === "activate" ? "bg-slate-900" : "bg-red-700"}`}>
                <h3 className="font-bold text-base">
                  {statusModal === "activate" ? "Activate District" : "Deactivate District"}
                </h3>
                <button type="button" onClick={() => setStatusModal(null)} className="text-white/80 hover:text-white">
                  <FaTimes />
                </button>
              </div>
              <div className="p-6 space-y-4">
                {statusModal === "activate" ? (
                  inactiveDistricts.length > 0 ? (
                    <>
                      <p className="text-xs text-slate-600">Select an inactive district to enable it:</p>
                      <DropdownWithSearchInput
                        options={inactiveDistricts}
                        value={districtItem}
                        onChange={(val) => setDistrictItem(val)}
                        placeholder="Select district to activate..."
                        className="w-full"
                      />
                    </>
                  ) : (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                      All available districts for {stateData?.name} are currently active.
                    </div>
                  )
                ) : activeDistricts.length > 0 ? (
                  <>
                    <p className="text-xs text-slate-600">Select an active district to disable it (requires Email OTP):</p>
                    <Dropdown
                      options={activeDistricts.map((d) => ({ text: d.name, value: d.id, ...d }))}
                      value={deactivateOTP}
                      onChange={(val) => setDeactivateOTP(val)}
                      placeholder="Select active district to deactivate..."
                      className="w-full"
                    />
                  </>
                ) : (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                    No active districts found.
                  </div>
                )}
              </div>
              <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStatusModal(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  Close
                </button>
                {statusModal === "activate" && inactiveDistricts.length > 0 && (
                  <Button
                    variant="primary"
                    onClick={async () => {
                      await handleActivate();
                      setStatusModal(null);
                    }}
                    disabled={!districtItem || activating}
                    isLoading={activating}
                    loadingText="Activating..."
                  >
                    Activate District
                  </Button>
                )}
                {statusModal === "deactivate" && activeDistricts.length > 0 && (
                  <Button
                    variant="danger"
                    onClick={() => {
                      const dist = activeDistricts.find((d) => d.id === deactivateOTP);
                      if (dist) {
                        setStatusModal(null);
                        handleDeactivate(dist);
                      }
                    }}
                    disabled={!deactivateOTP}
                  >
                    Deactivate District
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Confirmation Popup */}
        <ConfirmationPopup
          isOpen={confirmationPopup.isOpen}
          title={confirmationPopup.title}
          message={confirmationPopup.message}
          mode={confirmationPopup.mode}
          variant={confirmationPopup.variant}
          confirmText={confirmationPopup.confirmText}
          onConfirm={confirmationPopup.onConfirm}
          onCancel={() => setConfirmationPopup((prev) => ({ ...prev, isOpen: false }))}
          isLoading={loading}
        />

        {/* Add / Edit District Modal */}
        {districtModal.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
              <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <h3 className="font-bold text-base">
                  {districtModal.mode === "add" ? `Add District to ${stateData?.name}` : "Edit / Fix District"}
                </h3>
                <button
                  type="button"
                  onClick={() => setDistrictModal((prev) => ({ ...prev, isOpen: false }))}
                  className="text-slate-400 hover:text-white"
                >
                  <FaTimes />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">District Name *</label>
                  <input
                    type="text"
                    value={districtModal.name}
                    onChange={(e) => setDistrictModal((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Jaipur"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      value={districtModal.lat}
                      onChange={(e) => setDistrictModal((p) => ({ ...p, lat: e.target.value }))}
                      placeholder="26.9124"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      value={districtModal.lng}
                      onChange={(e) => setDistrictModal((p) => ({ ...p, lng: e.target.value }))}
                      placeholder="75.7873"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expected Pincodes Count</label>
                  <input
                    type="number"
                    min="0"
                    value={districtModal.expected_pincodes_count}
                    onChange={(e) => setDistrictModal((p) => ({ ...p, expected_pincodes_count: e.target.value }))}
                    placeholder="e.g. 120"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {districtModal.mode === "add" ? "Pincodes (comma-separated, optional)" : "Add More Pincodes (comma-separated, optional)"}
                  </label>
                  <textarea
                    rows={2}
                    value={districtModal.pincodesText}
                    onChange={(e) => setDistrictModal((p) => ({ ...p, pincodesText: e.target.value }))}
                    placeholder="302001, 302022"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDistrictModal((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveDistrict}
                  disabled={savingDistrict}
                  className="px-5 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg disabled:opacity-50"
                >
                  {savingDistrict ? "Saving..." : districtModal.mode === "add" ? "Add District" : "Save Changes"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* State-Level Bulk Upload Modal */}
        {isUploadModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
              <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-base">Bulk Upload Districts & Pincodes ({stateData?.name})</h3>
                  <p className="text-slate-400 text-xs">CSV / Excel (.xlsx, .xls) • Deduplicated & Validated</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <FaTimes />
                </button>
              </div>
              <div className="p-6 space-y-4 overflow-y-auto flex-1">
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls,.txt"
                  onChange={handleStateFileChange}
                  className="block w-full text-xs text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-primary/10 file:text-primary hover:file:bg-primary/20"
                />
                {uploadError && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                    {uploadError}
                  </div>
                )}
                {detectedFileHeaders.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    {["district", "pincode", "lat", "lng", "locality"].map((field) => (
                      <div key={field}>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          {field}{field === "district" ? " *" : ""}
                        </label>
                        <select
                          value={columnMapping[field]}
                          onChange={(e) => handleStateMappingChange(field, e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">-- Skip --</option>
                          {detectedFileHeaders.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
                {rejectedRows.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <FaExclamationTriangle className="text-amber-600" />
                      <span>{rejectedRows.length} invalid row(s) skipped:</span>
                    </div>
                    <ul className="list-disc pl-5 max-h-20 overflow-y-auto">
                      {rejectedRows.slice(0, 5).map((r, i) => (
                        <li key={i}>Row {r.row}: {r.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {parsedData.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-slate-100 rounded-lg p-2 text-center">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Valid Rows</p>
                      <p className="text-base font-black text-slate-800">{uploadStats.total}</p>
                    </div>
                    <div className="bg-purple-50 rounded-lg p-2 text-center border border-purple-100">
                      <p className="text-[10px] font-bold text-purple-600 uppercase">Districts</p>
                      <p className="text-base font-black text-purple-900">{uploadStats.districts}</p>
                    </div>
                    <div className="bg-emerald-50 rounded-lg p-2 text-center border border-emerald-100">
                      <p className="text-[10px] font-bold text-emerald-600 uppercase">Pincodes</p>
                      <p className="text-base font-black text-emerald-900">{uploadStats.pincodes}</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmStateUpload}
                  disabled={!columnMapping.district || parsedData.length === 0 || isUploading}
                  className="px-5 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg flex items-center gap-2 disabled:opacity-50"
                >
                  <FaCheck className="text-xs" />
                  <span>{isUploading ? "Importing..." : `Confirm & Import (${parsedData.length})`}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* All Districts Interactive Table Modal */}
        {districtsTableOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
              <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-base">{stateData?.name} — All Districts Details Table</h3>
                  <p className="text-slate-400 text-xs">View pincodes, cities, coordinates, and add/edit/delete districts</p>
                </div>
                <button type="button" onClick={() => setDistrictsTableOpen(false)} className="text-slate-400 hover:text-white">
                  <FaTimes />
                </button>
              </div>
              <div className="p-5 space-y-3 overflow-y-auto flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Search districts..."
                    className="flex-1 min-w-52 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="add">
                    <button
                      type="button"
                      onClick={() => {
                        setDistrictsTableOpen(false);
                        setDistrictModal({ isOpen: true, mode: "add", id: null, name: "", lat: "", lng: "", expected_pincodes_count: "", pincodesText: "" });
                      }}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5"
                    >
                      <FaPlus className="text-xs" /> Add District
                    </button>
                  </RenderIfPermission>
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">District</th>
                          <th className="px-3 py-2.5 text-center">Pincodes (Act / Exp)</th>
                          <th className="px-3 py-2.5 text-center">Cities (U / R)</th>
                          <th className="px-3 py-2.5">Lat / Lng</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                          <th className="px-3 py-2.5 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {districts
                          .filter((d) => (d.name || "").toLowerCase().includes(tableSearch.toLowerCase()))
                          .map((d, idx) => (
                            <tr key={d.id || idx} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                              <td className="px-3 py-2 font-bold text-slate-800">{d.name}</td>
                              <td className="px-3 py-2 text-center font-semibold text-emerald-700">
                                {d.pincodes_count ?? (d.pincodes?.length || 0)}
                                {d.expected_pincodes_count ? ` / ${d.expected_pincodes_count}` : ""}
                              </td>
                              <td className="px-3 py-2 text-center text-blue-700 font-semibold">
                                {d.urban_cities_count || 0}U • {d.rural_cities_count || 0}R
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                {d.lat || d.lng ? `${Number(d.lat).toFixed(4)}, ${Number(d.lng).toFixed(4)}` : "-"}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${d.is_active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                                  {d.is_active ? "Active" : "Inactive"}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => { setDistrictsTableOpen(false); handleOpenPincodesModal(d); }}
                                    className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded text-[10px] font-bold"
                                  >
                                    Pincodes
                                  </button>
                                  <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDistrictsTableOpen(false);
                                        setDistrictModal({ isOpen: true, mode: "edit", id: d.id || d._id, name: d.name || "", lat: d.lat ?? "", lng: d.lng ?? "", expected_pincodes_count: d.expected_pincodes_count || "", pincodesText: "" });
                                      }}
                                      className="p-1 text-primary hover:bg-primary/10 rounded"
                                      title="Edit"
                                    >
                                      <FaEdit className="text-xs" />
                                    </button>
                                  </RenderIfPermission>
                                  <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteDistrict(d)}
                                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                                      title="Delete"
                                    >
                                      <FaTrash className="text-xs" />
                                    </button>
                                  </RenderIfPermission>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cluster Guard Popup when deleting a cluster-assigned district */}
        {clusterBlockPopup.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-red-200 overflow-hidden">
              <div className="bg-red-600 text-white px-6 py-4 flex items-center gap-3">
                <FaExclamationTriangle className="text-xl shrink-0" />
                <h3 className="font-bold text-base">District Assigned to Cluster</h3>
              </div>
              <div className="p-6 space-y-3">
                <p className="text-sm text-slate-700">
                  <strong>{clusterBlockPopup.districtName}</strong> cannot be deleted because it is currently assigned to the following cluster(s):
                </p>
                {clusterBlockPopup.clusters.length > 0 && (
                  <ul className="bg-red-50 border border-red-100 rounded-lg p-3 space-y-1 text-xs font-semibold text-red-800">
                    {clusterBlockPopup.clusters.map((c, idx) => (
                      <li key={idx}>• {c.name}{c.code ? ` (${c.code})` : ""}</li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-slate-500">
                  Please delete or unassign the cluster first. Once unassigned, you will be able to delete this district.
                </p>
              </div>
              <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setClusterBlockPopup({ isOpen: false, districtName: "", message: "", clusters: [] })}
                  className="px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Understood
                </button>
              </div>
            </div>
          </div>
        )}
      </RenderIfPermission>
    </div>
  );
}
