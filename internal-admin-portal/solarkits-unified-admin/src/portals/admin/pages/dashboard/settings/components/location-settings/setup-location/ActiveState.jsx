import { useEffect, useState } from "react";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import {
  FaMapMarkerAlt,
  FaSpinner,
  FaCheckCircle,
  FaPlus,
  FaChartLine,
  FaMap,
  FaGlobeAmericas,
  FaBan,
  FaClock,
  FaMapPin,
  FaUpload,
  FaDownload,
  FaFileExcel,
  FaFileCsv,
  FaTimes,
  FaCheck,
  FaEdit,
  FaTrash,
  FaExclamationTriangle,
  FaTable,
  FaThLarge
} from "react-icons/fa";
import DropdownWithSearchInput from "@/components/DropdownWithSearchInput";
import SearchInputWithDropdown from "@/components/SearchInputWithDropdown";
import Dropdown from "@/components/Dropdown";
import ConfirmationPopup from "@/components/ConfirmationPopup";
import { useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { useLocation, useNavigate } from "react-router-dom";
import ReactCountryFlag from "react-country-flag";
import Loader from "@/components/Loader";
import Button from "@/components/Button";
import IconButton from "@/components/IconButton";
import { FiChevronLeft, FiChevronRight, FiChevronsLeft, FiChevronsRight } from "react-icons/fi";
import RenderIfPermission, { useHasPermission } from "@/components/PermissionCheck";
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

export default function ActiveStates({ moduleUniqueId }) {
  const hasEditPermission = useHasPermission({ requiredUniqueId: moduleUniqueId, permission: "edit" });
  const [states, setStates] = useState([]);
  const [stateItem, setStateItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(8);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");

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

  // Bulk Upload Modal state
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [detectedFileHeaders, setDetectedFileHeaders] = useState([]);
  const [rawFileRows, setRawFileRows] = useState([]);
  const [columnMapping, setColumnMapping] = useState({
    state: '',
    district: '',
    pincode: '',
    locality: '',
    lat: '',
    lng: ''
  });
  const [parsedData, setParsedData] = useState([]);
  const [rejectedRows, setRejectedRows] = useState([]);
  const [uploadStats, setUploadStats] = useState({ total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 });
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Add / Edit State Modal
  const [stateModal, setStateModal] = useState({
    isOpen: false,
    mode: "add",
    id: null,
    name: "",
    lat: "",
    lng: "",
    expected_districts_count: "",
    expected_pincodes_count: "",
    pincodesText: "",
  });
  const [savingState, setSavingState] = useState(false);

  // View mode ('cards' | 'table') & State Districts Table Modal
  const [viewMode, setViewMode] = useState("cards");
  const [districtsTableModal, setDistrictsTableModal] = useState({
    isOpen: false,
    stateObj: null,
    districts: [],
    loading: false,
    search: "",
  });

  const API_URL = import.meta.env.VITE_API_URL;
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const location = useLocation();
  const country = location.state?.country;

  useEffect(() => {
    if (!country) {
      navigate(location.pathname.replace("/active-states", ""));
      dispatch(
        setAlert({
          message: "Country not found. Redirected to country list.",
          type: "error",
        })
      );
    }
  }, [country, navigate, dispatch]);

  // ✅ Fetch all states for selected country
  useEffect(() => {
    if (!API_URL || !authHeaderObj()?.Authorization || !country?.id) return;
    let isMounted = true;

    const fetchStates = async () => {
      try {
        setLoading(true);
        const res = await axios.post(
          `${API_URL}/geolocation/states?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
          { country_id: country.id },
          { headers: { ...authHeaderObj() } }
        );

        if (!isMounted) return;

        const formatted = res.data.states.map((s) => ({
          text: s.name,
          value: s.id,
          ...s,
        }));

        setStates(formatted);
        setCurrentPage(1);
      } catch (err) {
        console.error("❌ Error fetching states:", err);
        setError("Failed to load states.");
        dispatch(setAlert({ message: "Failed to load states.", type: "error" }));
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchStates();
    return () => {
      isMounted = false;
    };
  }, [country?.id]);

  const refreshStates = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await axios.post(
        `${API_URL}/geolocation/states?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
        { country_id: country.id },
        { headers: { ...authHeaderObj() } }
      );

      const formatted = res.data.states.map((s) => ({
        text: s.name,
        value: s.id,
        ...s,
      }));

      setStates(formatted);
    } catch (err) {
      console.error("❌ Error refreshing states:", err);
      setError("Failed to reload states.");
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async () => {
    if (!stateItem) {
      dispatch(setAlert({ message: "Please select a state first.", type: "error" }));
      return;
    }

    try {
      setActivating(true);
      const res = await axios.post(
        `${API_URL}/geolocation/activate-state?unique_id=${moduleUniqueId}&req_for=edit`,
        { state_id: stateItem },
        { headers: { ...authHeaderObj() } }
      );

      if (res.data.status === "success") {
        dispatch(setAlert({ message: res.data.message, type: "success" }));
        setStateItem(null);
        await refreshStates();
      } else {
        dispatch(setAlert({ message: res.data.message || "Failed to activate state.", type: "error" }));
      }
    } catch (err) {
      console.error("❌ Activation Error:", err);
      const msg = err.response?.data?.message || "Something went wrong while activating state.";
      dispatch(setAlert({ message: msg, type: "error" }));
    } finally {
      setActivating(false);
    }
  };

  const handleDeactivate = (state) => {
    setConfirmationPopup({
      isOpen: true,
      title: "Deactivate State",
      message: `Are you sure you want to deactivate "${state.name}"? This action will disable all associated districts, zones, and clusters.`,
      mode: "text",
      variant: "danger",
      confirmText: "Send OTP & Proceed",
      onConfirm: async () => {
        try {
          const res = await axios.post(
            `${API_URL}/geolocation/request-deactivation-otp?unique_id=${moduleUniqueId}&req_for=add`,
            {
              type: "state",
              country: country.name,
              state: state.name,
            },
            { headers: { ...authHeaderObj() } }
          );

          if (res.data.status === "success") {
            dispatch(setAlert({ message: "OTP sent successfully to your registered email.", type: "success" }));

            setConfirmationPopup({
              isOpen: true,
              title: "Verify OTP for State Deactivation",
              message: `Please enter the 6-digit OTP sent to your email to confirm the deactivation of "${state.name}".`,
              mode: "otp",
              variant: "danger",
              confirmText: "Verify & Deactivate",
              onConfirm: async (otp) => {
                try {
                  const verifyRes = await axios.post(
                    `${API_URL}/geolocation/deactivate-state?unique_id=${moduleUniqueId}&req_for=edit`,
                    {
                      state_id: state.id,
                      otp: otp,
                    },
                    { headers: { ...authHeaderObj() } }
                  );

                  if (verifyRes.data.status === "success") {
                    dispatch(setAlert({ message: verifyRes.data.message, type: "success" }));
                    setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
                    await refreshStates();
                  } else {
                    dispatch(setAlert({ message: verifyRes.data.message || "Failed to deactivate state.", type: "error" }));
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

  // ✅ Download Sample CSV Template
  const downloadSampleTemplate = () => {
    const csvContent = "data:text/csv;charset=utf-8," + 
      "State,District,Pincode,Latitude,Longitude,Locality\n" +
      "Rajasthan,Jaipur,302022,26.8500,75.8200,Sitapura Industrial Area\n" +
      "Rajasthan,Jaipur,302001,26.9200,75.8100,MI Road\n" +
      "Rajasthan,Jodhpur,342001,26.2900,73.0200,Ratanada\n" +
      "Gujarat,Devbhoomi Dwarka,361305,22.2400,68.9700,Dwarka\n" +
      "Gujarat,Ahmedabad,380001,23.0300,72.5800,Bhadra\n" +
      "Maharashtra,Pune,411001,18.5204,73.8567,Shivajinagar\n";
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "sample_locations_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Handles manual change of column mapping dropdown
  const handleMappingChange = (field, selectedHeader) => {
    const updated = { ...columnMapping, [field]: selectedHeader };
    setColumnMapping(updated);
    if (rawFileRows.length > 0) {
      const { validRows, rejectedRows: rejected, stats } = normalizeAndValidateRows(rawFileRows, updated, {
        iso2: country?.iso2 || "IN",
      });
      setParsedData(validRows);
      setRejectedRows(rejected);
      setUploadStats(stats);
    }
  };

  // ✅ Parse uploaded Excel / CSV using shared RFC-4180 + validation utility
  const handleFileChange = async (e) => {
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
        iso2: country?.iso2 || "IN",
      });

      setParsedData(validRows);
      setRejectedRows(rejected);
      setUploadStats(stats);
    } catch (err) {
      console.error("File parse error:", err);
      setUploadError(err.message || "Failed to parse file.");
      setParsedData([]);
      setRejectedRows([]);
      setDetectedFileHeaders([]);
      setRawFileRows([]);
      setUploadStats({ total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 });
    }
  };

  // ✅ Submit Bulk Upload to Backend
  const handleConfirmUpload = async () => {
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
          locations: parsedData
        },
        { headers: { ...authHeaderObj() } }
      );

      dispatch(setAlert({
        message: res.data?.message || "Locations imported successfully!",
        type: "success"
      }));

      setIsUploadModalOpen(false);
      setUploadFile(null);
      setParsedData([]);
      setRejectedRows([]);
      await refreshStates();
    } catch (err) {
      console.error("Bulk upload submit error:", err);
      const errMsg = err.response?.data?.message || err.message || "Failed to upload locations.";
      dispatch(setAlert({ message: errMsg, type: "error" }));
      setUploadError(errMsg);
    } finally {
      setIsUploading(false);
    }
  };

  // ✅ Add / Edit State Handlers
  const openAddStateModal = () => {
    setStateModal({
      isOpen: true,
      mode: "add",
      id: null,
      name: "",
      lat: "",
      lng: "",
      expected_districts_count: "",
      expected_pincodes_count: "",
      pincodesText: "",
    });
  };

  const openEditStateModal = (e, state) => {
    e.stopPropagation();
    setStateModal({
      isOpen: true,
      mode: "edit",
      id: state.id,
      name: state.name || "",
      lat: state.lat ?? "",
      lng: state.lng ?? "",
      expected_districts_count: state.expected_districts_count || "",
      expected_pincodes_count: state.expected_pincodes_count || "",
      pincodesText: "",
    });
  };

  const openStateDistrictsTable = async (e, state) => {
    e.stopPropagation();
    setDistrictsTableModal({ isOpen: true, stateObj: state, districts: [], loading: true, search: "" });
    try {
      const res = await axios.post(
        `${API_URL}/geolocation/districts?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
        { state_id: state.id },
        { headers: { ...authHeaderObj() } }
      );
      setDistrictsTableModal((prev) => ({ ...prev, districts: res.data?.districts || [], loading: false }));
    } catch (err) {
      setDistrictsTableModal((prev) => ({ ...prev, loading: false }));
      dispatch(setAlert({ message: "Failed to load districts table.", type: "error" }));
    }
  };

  const handleSaveState = async () => {
    const check = validateGeoName(stateModal.name, "State");
    if (!check.valid) {
      dispatch(setAlert({ message: check.message, type: "error" }));
      return;
    }
    const coordCheck = validateCoordinates(stateModal.lat, stateModal.lng);
    if (!coordCheck.valid) {
      dispatch(setAlert({ message: coordCheck.message, type: "error" }));
      return;
    }
    const pincodes = [];
    if (stateModal.pincodesText.trim()) {
      const tokens = stateModal.pincodesText.split(/[\s,;]+/).filter(Boolean);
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
      setSavingState(true);
      const payload = {
        name: check.value,
        lat: coordCheck.lat,
        lng: coordCheck.lng,
        expected_districts_count: Number(stateModal.expected_districts_count) || 0,
        expected_pincodes_count: Number(stateModal.expected_pincodes_count) || 0,
        ...(pincodes.length > 0 ? { pincodes } : {}),
      };
      const res = stateModal.mode === "add"
        ? await axios.post(
            `${API_URL}/geolocation/add-state?unique_id=${moduleUniqueId}&req_for=add`,
            { country_id: country.id, ...payload },
            { headers: { ...authHeaderObj() } }
          )
        : await axios.put(
            `${API_URL}/geolocation/update-state/${stateModal.id}?unique_id=${moduleUniqueId}&req_for=edit`,
            payload,
            { headers: { ...authHeaderObj() } }
          );

      dispatch(setAlert({ message: res.data?.message || "State saved.", type: "success" }));
      setStateModal((prev) => ({ ...prev, isOpen: false }));
      await refreshStates();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to save state.", type: "error" }));
    } finally {
      setSavingState(false);
    }
  };

  const handleDeleteState = (e, state) => {
    e.stopPropagation();
    setConfirmationPopup({
      isOpen: true,
      title: "Delete State",
      message: `Are you sure you want to delete "${state.name}"?`,
      mode: "text",
      variant: "danger",
      confirmText: "Delete State",
      onConfirm: async () => {
        try {
          const res = await axios.delete(
            `${API_URL}/geolocation/delete-state/${state.id}?unique_id=${moduleUniqueId}&req_for=delete`,
            { headers: { ...authHeaderObj() } }
          );
          dispatch(setAlert({ message: res.data?.message || "State deleted.", type: "success" }));
          setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
          await refreshStates();
        } catch (err) {
          setConfirmationPopup((prev) => ({ ...prev, isOpen: false }));
          dispatch(setAlert({ message: err.response?.data?.message || "Cannot delete state.", type: "error" }));
        }
      },
    });
  };

  const activeStates = states.filter((s) => s.is_active);
  const inactiveStates = states.filter((s) => !s.is_active);

  const filteredActiveStates = activeStates.filter((s) =>
    s.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.ceil(filteredActiveStates.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentActiveStates = filteredActiveStates.slice(startIndex, startIndex + itemsPerPage);

  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <PageHeader
          icon={FaMap}
          title={
            <div className="flex items-center gap-3">
              <span className="text-xl font-bold text-text-primary">
                Setup Locations
              </span>
              <span className="text-sm font-semibold text-text-secondary bg-primary/10 px-2 py-0.5 rounded-full">
                Active States
              </span>
            </div>
          }
          description="Manage states, active districts, and pincodes for your selected country."
          backButton={{
            label: "Back to Countries",
            onClick: () => navigate(location.pathname.replace("/active-states", "")),
          }}
        />
      </div>

      <div className="card hover:shadow-xl transition-all duration-300">
        <div className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-linear-to-br from-primary/10 to-primary/20 text-primary shadow-inner">
                {country?.iso2 ? (
                  <ReactCountryFlag
                    countryCode={country.iso2}
                    svg
                    style={{
                      width: "36px",
                      height: "36px",
                      borderRadius: "8px",
                    }}
                    title={country.name}
                  />
                ) : (
                  <FaGlobeAmericas className="text-2xl" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-text-primary">
                    {country?.name || "Country"}
                  </h2>
                  <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-700">
                    Active
                  </span>
                </div>
                <p className="text-text-secondary text-sm">
                  {country?.iso2 && `Code: ${country.iso2} • `}
                  {country?.currency_name && `${country.currency_name} (${country?.currency_code || ""})`}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-text-secondary">Country ID</p>
              <p className="text-sm font-mono text-text-primary">{country?.id}</p>
            </div>
          </div>
        </div>
      </div>

      {/* ✅ Active States Grid */}
      <RenderIfPermission 
        requiredUniqueId={moduleUniqueId}
        permission="view"
      >
        <div className="card hover:shadow-xl transition-all duration-300">
          <div className="p-5">
            <div className="flex justify-end mb-4">
              <span className="text-xs bg-linear-120 from-primary/5 to-primary/15 text-text-secondary px-2 py-1 rounded-full flex items-center gap-1">
                <FaClock size={10} />
                Active states
              </span>
            </div>

            {/* Header + Bulk Upload Buttons */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-linear-to-br from-green-500 to-green-600 text-white">
                  <FaChartLine className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-text-primary">Active States</h3>
                  <p className="text-text-secondary text-sm">Manage your active states, districts, and pincodes</p>
                </div>
              </div>
              
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 ${viewMode === "cards" ? "bg-white text-primary shadow-xs" : "text-slate-600"}`}
                  >
                    <FaThLarge className="text-[11px]" /> Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 ${viewMode === "table" ? "bg-white text-primary shadow-xs" : "text-slate-600"}`}
                  >
                    <FaTable className="text-[11px]" /> Table
                  </button>
                </div>
                {/* Add Single State Button */}
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                  <button
                    type="button"
                    onClick={() => setStatusModal("activate")}
                    className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-blue-200"
                    title="Activate an inactive state"
                  >
                    <FaCheckCircle className="text-xs" />
                    <span>Activate ({inactiveStates.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusModal("deactivate")}
                    className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-red-200"
                    title="Deactivate an active state"
                  >
                    <FaBan className="text-xs" />
                    <span>Deactivate</span>
                  </button>
                </RenderIfPermission>
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="add">
                  <button
                    type="button"
                    onClick={openAddStateModal}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-sm"
                  >
                    <FaPlus className="text-xs" />
                    <span>Add State</span>
                  </button>
                </RenderIfPermission>

                {/* Download Sample CSV */}
                <button
                  type="button"
                  onClick={downloadSampleTemplate}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors border border-slate-300 shadow-sm"
                  title="Download sample CSV template with State, District, Pincode, Lat, Long"
                >
                  <FaDownload className="text-slate-600 text-xs" />
                  <span>Sample CSV Template</span>
                </button>

                {/* Bulk Upload Button */}
                <button
                  type="button"
                  onClick={() => {
                    setUploadError(null);
                    setUploadFile(null);
                    setParsedData([]);
                    setUploadStats({ total: 0, states: 0, districts: 0, pincodes: 0 });
                    setIsUploadModalOpen(true);
                  }}
                  className="px-3.5 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md hover:shadow-lg"
                >
                  <FaUpload className="text-xs" />
                  <span>Bulk Upload (CSV / Excel)</span>
                </button>

                <div className="px-3.5 py-2 bg-green-100 text-green-700 rounded-full text-xs font-bold">
                  {activeStates.length} {activeStates.length === 1 ? "State" : "States"} Active
                </div>
              </div>
            </div>

            <div className="mb-6">
              <SearchInputWithDropdown
                options={currentActiveStates}
                value={null}
                inputValue={searchQuery}
                onInputChange={(val) => {
                  setSearchQuery(val);
                  setCurrentPage(1);
                }}
                onChange={(selectedValue) => {
                  const selected = states.find((s) => s.value === selectedValue);
                  setSearchQuery(selected?.name || "");
                  setCurrentPage(1);
                }}
                placeholder="Search active states by name..."
                className="w-full"
              />
              {searchQuery && (
                <p className="mt-2 text-sm text-text-secondary">
                  Found {filteredActiveStates.length} active states matching "{searchQuery}"
                </p>
              )}
            </div>
          </div>
        </div>

        {activeStates.length === 0 ? (
          <div className="card p-5">
            <div className="bg-primary/5 rounded-xl border-2 border-dashed border-primary/30 p-12 text-center">
              <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg">
                <FaMapMarkerAlt className="text-primary text-3xl" />
              </div>
              <h3 className="text-xl font-semibold text-text-primary mb-2">No Active States</h3>
              <p className="text-text-secondary max-w-md mx-auto text-sm">
                Activate your first state or use Bulk Upload to import states and districts with pincodes.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Active States Grid or Table */}
            {viewMode === "table" ? (
              <div className="card overflow-hidden border border-slate-200">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">#</th>
                        <th className="px-4 py-3">State</th>
                        <th className="px-4 py-3 text-center">Districts (Act / Exp)</th>
                        <th className="px-4 py-3 text-center">Pincodes (Act / Exp)</th>
                        <th className="px-4 py-3">Lat / Lng</th>
                        <th className="px-4 py-3 text-center">Status</th>
                        <th className="px-4 py-3 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {currentActiveStates.map((state, idx) => (
                        <tr key={state.id || idx} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-mono text-slate-400">{startIndex + idx + 1}</td>
                          <td
                            className="px-4 py-2.5 font-bold text-primary cursor-pointer hover:underline"
                            onClick={() => navigate(location.pathname.replace("/active-states", "/active-districts"), { state: { state: { id: state.id, name: state.name }, country } })}
                          >
                            {state.name}
                          </td>
                          <td className="px-4 py-2.5 text-center font-bold text-blue-700">
                            {state.active_districts_count || 0}
                            {state.expected_districts_count ? ` / ${state.expected_districts_count}` : ""}
                          </td>
                          <td className="px-4 py-2.5 text-center font-bold text-emerald-700">
                            {state.total_pincodes_count || 0}
                            {state.expected_pincodes_count ? ` / ${state.expected_pincodes_count}` : ""}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px]">
                            {state.lat || state.lng ? `${Number(state.lat).toFixed(4)}, ${Number(state.lng).toFixed(4)}` : "-"}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <span className="px-2 py-0.5 bg-green-100 text-green-700 font-bold text-[10px] rounded-full">Active</span>
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button type="button" onClick={(e) => openStateDistrictsTable(e, state)} className="p-1 text-emerald-600 hover:bg-emerald-50 rounded" title="View Districts Table">
                                <FaTable className="text-xs" />
                              </button>
                              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                                <button type="button" onClick={(e) => openEditStateModal(e, state)} className="p-1 text-primary hover:bg-primary/10 rounded" title="Edit State">
                                  <FaEdit className="text-xs" />
                                </button>
                              </RenderIfPermission>
                              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                                <button type="button" onClick={(e) => handleDeleteState(e, state)} className="p-1 text-red-600 hover:bg-red-50 rounded" title="Delete State">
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
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {currentActiveStates.map((state, index) => (
                <div
                  key={state.id || index}
                  className="card hover:shadow-lg transition-all duration-300 cursor-pointer transform hover:-translate-y-1 group"
                  onClick={() =>
                    navigate(
                      location.pathname.replace("/active-states", "/active-districts"),
                      {
                        state: {
                          state: {
                            id: state.id,
                            name: state.name,
                          },
                          country
                        },
                      }
                    )
                  }
                >
                  <div className="p-5">
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-linear-to-br from-primary to-primary-end flex items-center justify-center shadow-sm">
                          <FaMapMarkerAlt className="text-white text-lg" />
                        </div>
                        <div>
                          <h3 className="font-bold text-text-primary group-hover:text-primary transition-colors">
                            {state.name}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="text-xs text-text-secondary flex items-center">
                              <FaCheckCircle className="text-success mr-1 w-3 h-3" />
                              Active
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                              {state.urban_districts_count || 0} Urban
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              {state.rural_districts_count || 0} Rural
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => openStateDistrictsTable(e, state)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                          title="View Districts Table"
                        >
                          <FaTable className="text-xs" />
                        </button>
                        <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                          <button
                            type="button"
                            onClick={(e) => openEditStateModal(e, state)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-primary/10 transition-colors"
                            title="Edit / Fix State Details"
                          >
                            <FaEdit className="text-xs" />
                          </button>
                        </RenderIfPermission>
                        <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                          <button
                            type="button"
                            onClick={(e) => handleDeleteState(e, state)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete State"
                          >
                            <FaTrash className="text-xs" />
                          </button>
                        </RenderIfPermission>
                        <FiChevronRight className="text-text-secondary group-hover:text-primary transform group-hover:translate-x-1 transition-all" />
                      </div>
                    </div>

                    {/* ✅ Boss Update: Removed Clusters & Zones. Show Active Districts and Total Pincodes */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-blue-50/80 border border-blue-100 rounded-xl p-2.5 text-center">
                        <div className="flex items-center justify-center gap-1 mb-1">
                          <FaMap className="text-blue-600 text-xs" />
                          <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Districts</span>
                        </div>
                        <p className="text-lg font-black text-blue-950">
                          {state.active_districts_count || 0}
                          {state.expected_districts_count ? <span className="text-xs font-semibold text-blue-600"> / {state.expected_districts_count}</span> : null}
                        </p>
                      </div>
                      <div className="bg-emerald-50/80 border border-emerald-100 rounded-xl p-2.5 text-center">
                        <div className="flex items-center justify-center gap-1 mb-1">
                          <FaMapPin className="text-emerald-600 text-xs" />
                          <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Pincodes</span>
                        </div>
                        <p className="text-lg font-black text-emerald-950">
                          {state.total_pincodes_count || 0}
                          {state.expected_pincodes_count ? <span className="text-xs font-semibold text-emerald-600"> / {state.expected_pincodes_count}</span> : null}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            )}

            {/* Pagination Controls */}
            <div className="mt-6">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={handlePageChange}
                totalItems={filteredActiveStates.length}
                pageSize={itemsPerPage}
                className="mt-6 border-t border-border pt-4"
              />
            </div>
          </>
        )}
      </RenderIfPermission>

      {/* ✅ Bulk Upload Modal with Dynamic Column Header Mapping */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center text-white shadow-sm">
                  <FaUpload className="text-sm" />
                </div>
                <div>
                  <h3 className="font-bold text-base">Bulk Upload Locations & Pincodes</h3>
                  <p className="text-slate-400 text-xs">Dynamic Header Detection • CSV & Excel (.xlsx, .xls) Supported</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-md transition-colors"
              >
                <FaTimes className="text-base" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 overflow-y-auto custom-scrollbar flex-1">
              {/* Instructions banner */}
              <div className="bg-blue-50/90 border border-blue-200 rounded-xl p-3.5 text-xs text-blue-900 flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold mb-1">Flexible Column Matching Supported</p>
                  <p className="text-blue-700 leading-relaxed text-[11px]">
                    Upload any CSV or Excel sheet. System automatically detects your column headers (such as <strong>State</strong>, <strong>District</strong>, <strong>PIN / Pincode</strong>, <strong>Office / Locality</strong>, <strong>Latitude</strong>, <strong>Longitude</strong>). You can also adjust mappings below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadSampleTemplate}
                  className="shrink-0 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[11px] font-semibold flex items-center gap-1 shadow-xs transition-colors"
                >
                  <FaDownload className="text-[10px]" /> Sample Template
                </button>
              </div>

              {/* File Dropzone */}
              <div className="border-2 border-dashed border-slate-300 hover:border-primary rounded-xl p-5 text-center bg-slate-50/50 hover:bg-primary/5 transition-colors cursor-pointer relative">
                <input
                  type="file"
                  accept=".csv, .xlsx, .xls"
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div className="w-11 h-11 bg-white rounded-full flex items-center justify-center mx-auto mb-2 shadow-md border border-slate-200 text-primary">
                  {uploadFile?.name?.endsWith('.csv') ? (
                    <FaFileCsv className="text-2xl text-emerald-600" />
                  ) : uploadFile ? (
                    <FaFileExcel className="text-2xl text-green-600" />
                  ) : (
                    <FaUpload className="text-lg" />
                  )}
                </div>
                <p className="font-bold text-sm text-slate-800">
                  {uploadFile ? uploadFile.name : "Click to select or drag and drop your file here"}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {uploadFile ? `${(uploadFile.size / 1024).toFixed(1)} KB` : "Excel (.xlsx, .xls) or CSV files up to 10MB"}
                </p>
              </div>

              {/* Error Alert */}
              {uploadError && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-xs flex items-center gap-2">
                  <FaBan className="shrink-0 text-red-500" />
                  <span>{uploadError}</span>
                </div>
              )}

              {/* Step 2: Dynamic Column Mapping Review */}
              {detectedFileHeaders.length > 0 && (
                <div className="p-4 bg-slate-50/90 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
                    <div className="flex items-center gap-2">
                      <FaChartLine className="text-primary text-xs" />
                      <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        Dynamic Column Header Mapping
                      </h4>
                    </div>
                    <span className="text-[10px] font-bold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded shadow-2xs">
                      {detectedFileHeaders.length} Columns Detected in File
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-600">
                    Verify or adjust how columns in your uploaded file map to system fields. Required: <strong>State</strong> and <strong>District</strong>.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                    {/* 1. State */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          State Column <span className="text-red-500">*</span>
                        </label>
                        {columnMapping.state && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.state}
                        onChange={(e) => handleMappingChange('state', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- Select State Column --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>

                    {/* 2. District */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          District Column <span className="text-red-500">*</span>
                        </label>
                        {columnMapping.district && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.district}
                        onChange={(e) => handleMappingChange('district', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- Select District Column --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>

                    {/* 3. Pincode / PIN */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          Pincode / PIN Column
                        </label>
                        {columnMapping.pincode && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.pincode}
                        onChange={(e) => handleMappingChange('pincode', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- None / Skip Pincode --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>

                    {/* 4. Locality / Office */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          Office / Locality Column
                        </label>
                        {columnMapping.locality && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.locality}
                        onChange={(e) => handleMappingChange('locality', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- None / Skip Locality --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>

                    {/* 5. Latitude */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          Latitude Column
                        </label>
                        {columnMapping.lat && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.lat}
                        onChange={(e) => handleMappingChange('lat', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- None / Skip Latitude --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>

                    {/* 6. Longitude */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700">
                          Longitude Column
                        </label>
                        {columnMapping.lng && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Mapped
                          </span>
                        )}
                      </div>
                      <select
                        value={columnMapping.lng}
                        onChange={(e) => handleMappingChange('lng', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-primary"
                      >
                        <option value="">-- None / Skip Longitude --</option>
                        {detectedFileHeaders.map((h, idx) => (
                          <option key={idx} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Parsed Stats & Preview */}
              {rejectedRows.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <FaExclamationTriangle className="text-amber-600" />
                    <span>{rejectedRows.length} invalid row(s) skipped (will not be imported):</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 max-h-24 overflow-y-auto">
                    {rejectedRows.slice(0, 5).map((r, i) => (
                      <li key={i}>Row {r.row}: {r.reason}</li>
                    ))}
                  </ul>
                </div>
              )}
              {parsedData.length > 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-2">
                    <div className="bg-slate-100 rounded-lg p-2 text-center">
                      <p className="text-[10px] uppercase font-bold text-slate-500">Valid Rows</p>
                      <p className="text-base font-black text-slate-800">{uploadStats.total}</p>
                    </div>
                    <div className="bg-blue-50 rounded-lg p-2 text-center border border-blue-100">
                      <p className="text-[10px] uppercase font-bold text-blue-600">States</p>
                      <p className="text-base font-black text-blue-900">{uploadStats.states}</p>
                    </div>
                    <div className="bg-purple-50 rounded-lg p-2 text-center border border-purple-100">
                      <p className="text-[10px] uppercase font-bold text-purple-600">Districts</p>
                      <p className="text-base font-black text-purple-900">{uploadStats.districts}</p>
                    </div>
                    <div className="bg-emerald-50 rounded-lg p-2 text-center border border-emerald-100">
                      <p className="text-[10px] uppercase font-bold text-emerald-600">Pincodes</p>
                      <p className="text-base font-black text-emerald-900">{uploadStats.pincodes}</p>
                    </div>
                  </div>

                  {/* Sample rows table */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700 border-b border-slate-200 flex justify-between items-center">
                      <span>Live Data Preview (First 5 Rows with Applied Mapping)</span>
                      <span className="text-[10px] text-slate-500">{parsedData.length} total rows verified</span>
                    </div>
                    <div className="max-h-40 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2">State</th>
                            <th className="px-3 py-2">District</th>
                            <th className="px-3 py-2">Pincode</th>
                            <th className="px-3 py-2">Locality / Office</th>
                            <th className="px-3 py-2">Lat</th>
                            <th className="px-3 py-2">Lng</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {parsedData.slice(0, 5).map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/80">
                              <td className="px-3 py-1.5 font-medium">{row.state}</td>
                              <td className="px-3 py-1.5">{row.district}</td>
                              <td className="px-3 py-1.5 font-mono text-[11px] font-bold text-emerald-700">{row.pincode || "-"}</td>
                              <td className="px-3 py-1.5 text-slate-600">{row.locality || "-"}</td>
                              <td className="px-3 py-1.5 font-mono text-[11px]">{row.lat ? Number(row.lat).toFixed(4) : "-"}</td>
                              <td className="px-3 py-1.5 font-mono text-[11px]">{row.lng ? Number(row.lng).toFixed(4) : "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                disabled={isUploading}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUpload}
                disabled={!columnMapping.state || !columnMapping.district || parsedData.length === 0 || isUploading}
                className="px-5 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg transition-all shadow-md flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <FaSpinner className="animate-spin text-sm" />
                    <span>Importing Locations...</span>
                  </>
                ) : (
                  <>
                    <FaCheck className="text-xs" />
                    <span>Confirm & Import ({parsedData.length} Records)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit State Modal */}
      {stateModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {stateModal.mode === "add" ? `Add State to ${country?.name || "Country"}` : "Edit / Fix State Details"}
              </h3>
              <button
                type="button"
                onClick={() => setStateModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-white"
              >
                <FaTimes />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">State Name *</label>
                <input
                  type="text"
                  value={stateModal.name}
                  onChange={(e) => setStateModal((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Madhya Pradesh"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    value={stateModal.lat}
                    onChange={(e) => setStateModal((prev) => ({ ...prev, lat: e.target.value }))}
                    placeholder="e.g. 22.9734"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    value={stateModal.lng}
                    onChange={(e) => setStateModal((prev) => ({ ...prev, lng: e.target.value }))}
                    placeholder="e.g. 78.6569"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expected Districts Count</label>
                  <input
                    type="number"
                    min="0"
                    value={stateModal.expected_districts_count}
                    onChange={(e) => setStateModal((prev) => ({ ...prev, expected_districts_count: e.target.value }))}
                    placeholder="e.g. 55"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expected Pincodes Count</label>
                  <input
                    type="number"
                    min="0"
                    value={stateModal.expected_pincodes_count}
                    onChange={(e) => setStateModal((prev) => ({ ...prev, expected_pincodes_count: e.target.value }))}
                    placeholder="e.g. 1500"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">State Pincodes (comma-separated, optional)</label>
                <textarea
                  rows={2}
                  value={stateModal.pincodesText}
                  onChange={(e) => setStateModal((prev) => ({ ...prev, pincodesText: e.target.value }))}
                  placeholder="e.g. 462001, 452001"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Extra spaces and casing are automatically normalized to Title Case; duplicates are blocked.
              </p>
            </div>
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setStateModal((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveState}
                disabled={savingState}
                className="px-5 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg disabled:opacity-50"
              >
                {savingState ? "Saving..." : stateModal.mode === "add" ? "Add State" : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* State Districts Table Modal */}
      {districtsTableModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden max-h-[88vh] flex flex-col">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">{districtsTableModal.stateObj?.name} — Districts & Details Table</h3>
                <p className="text-slate-400 text-xs">Click any district to open its pincodes & cities</p>
              </div>
              <button
                type="button"
                onClick={() => setDistrictsTableModal((p) => ({ ...p, isOpen: false }))}
                className="text-slate-400 hover:text-white"
              >
                <FaTimes />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              <input
                type="text"
                value={districtsTableModal.search}
                onChange={(e) => setDistrictsTableModal((p) => ({ ...p, search: e.target.value }))}
                placeholder="Search districts..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-96 overflow-y-auto">
                  {districtsTableModal.loading ? (
                    <div className="p-8 text-center text-xs text-slate-500">Loading districts...</div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">District</th>
                          <th className="px-3 py-2.5 text-center">Pincodes (Act / Exp)</th>
                          <th className="px-3 py-2.5 text-center">Cities (U / R)</th>
                          <th className="px-3 py-2.5">Lat / Lng</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {districtsTableModal.districts
                          .filter((d) => (d.name || "").toLowerCase().includes(districtsTableModal.search.toLowerCase()))
                          .map((d, idx) => (
                            <tr key={d.id || idx} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                              <td
                                className="px-3 py-2 font-bold text-primary cursor-pointer hover:underline"
                                onClick={() => {
                                  const st = districtsTableModal.stateObj;
                                  setDistrictsTableModal((p) => ({ ...p, isOpen: false }));
                                  navigate(location.pathname.replace("/active-states", "/active-districts"), { state: { state: { id: st.id, name: st.name }, country } });
                                }}
                              >
                                {d.name}
                              </td>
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
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Activate / Deactivate State Modal */}
      {statusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className={`px-6 py-4 text-white flex items-center justify-between ${statusModal === "activate" ? "bg-slate-900" : "bg-red-700"}`}>
              <h3 className="font-bold text-base">
                {statusModal === "activate" ? "Activate State" : "Deactivate State"}
              </h3>
              <button type="button" onClick={() => setStatusModal(null)} className="text-white/80 hover:text-white">
                <FaTimes />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {statusModal === "activate" ? (
                inactiveStates.length > 0 ? (
                  <>
                    <p className="text-xs text-slate-600">Select an inactive state to enable it:</p>
                    <DropdownWithSearchInput
                      options={inactiveStates}
                      value={stateItem}
                      onChange={(val) => setStateItem(val)}
                      placeholder="Select state to activate..."
                      className="w-full"
                    />
                  </>
                ) : (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                    All available states for {country?.name} are currently active.
                  </div>
                )
              ) : activeStates.length > 0 ? (
                <>
                  <p className="text-xs text-slate-600">Select an active state to disable it (requires Email OTP):</p>
                  <Dropdown
                    options={activeStates.map((s) => ({ text: s.name, value: s.id, ...s }))}
                    value={deactivateOTP}
                    onChange={(val) => setDeactivateOTP(val)}
                    placeholder="Select active state to deactivate..."
                    className="w-full"
                  />
                </>
              ) : (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  No active states found.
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
              {statusModal === "activate" && inactiveStates.length > 0 && (
                <Button
                  variant="primary"
                  onClick={async () => {
                    await handleActivate();
                    setStatusModal(null);
                  }}
                  disabled={!stateItem || activating}
                  isLoading={activating}
                  loadingText="Activating..."
                >
                  Activate State
                </Button>
              )}
              {statusModal === "deactivate" && activeStates.length > 0 && (
                <Button
                  variant="danger"
                  onClick={() => {
                    const st = activeStates.find((s) => s.id === deactivateOTP);
                    if (st) {
                      setStatusModal(null);
                      handleDeactivate(st);
                    }
                  }}
                  disabled={!deactivateOTP}
                >
                  Deactivate State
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
    </div>
  );
}
