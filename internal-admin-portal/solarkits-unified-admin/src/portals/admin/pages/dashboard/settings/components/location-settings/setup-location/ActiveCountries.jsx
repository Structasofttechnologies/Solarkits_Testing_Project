import { useEffect, useState, useCallback } from "react";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import {
  FaGlobeAmericas,
  FaMapMarkerAlt,
  FaMap,
  FaMapPin,
  FaLayerGroup,
  FaDrawPolygon,
  FaSpinner,
  FaCheckCircle,
  FaPlus,
  FaChartLine,
  FaBan,
  FaClock,
  FaEdit,
  FaTrash,
  FaTimes,
  FaTable,
  FaThLarge
} from "react-icons/fa";
import ConfirmationPopup from "@/components/ConfirmationPopup";
import { validateGeoName, validateCoordinates } from "./geoBulkUtils";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import DropdownWithSearchInput from "@/components/DropdownWithSearchInput";
import SearchInputWithDropdown from "@/components/SearchInputWithDropdown";
import ReactCountryFlag from "react-country-flag";
import Loader from "@/components/Loader";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import {FiChevronRight} from "react-icons/fi";
import RenderIfPermission from "@/components/PermissionCheck";
import PageHeader from "@/components/PageHeader";
import Pagination from "@/components/Pagination";


export default function ActiveCountries({ moduleUniqueId }) {
  const [countries, setCountries] = useState([]);
  const [country, setCountry] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(8);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");

  // Add/Edit Country Modal state
  const [countryModal, setCountryModal] = useState({
    isOpen: false,
    mode: "add", // 'add' | 'edit'
    id: null,
    name: "",
    iso2: "",
    phone_code: "",
    currency_name: "",
    currency_code: "",
    lat: "",
    lng: "",
  });
  const [savingCountry, setSavingCountry] = useState(false);

  // View mode ('cards' | 'table') & Country States Table Modal
  const [viewMode, setViewMode] = useState("cards");
  const [activateModalOpen, setActivateModalOpen] = useState(false);
  const [statesTableModal, setStatesTableModal] = useState({
    isOpen: false,
    country: null,
    states: [],
    loading: false,
    search: "",
  });

  // Delete Confirmation state
  const [deletePopup, setDeletePopup] = useState({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: null,
  });

  const API_URL = import.meta.env.VITE_API_URL;
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const refreshCountries = useCallback(async () => {
    if (!API_URL || !authHeaderObj()?.Authorization) return;
    try {
      setLoading(true);
      const res = await axios.get(`${API_URL}/geolocation/countries?unique_id=${moduleUniqueId}&req_for=view&refresh=true`, {
        headers: { ...authHeaderObj() },
      });

      const formatted = res.data.countries.map((c) => ({
        text: (
          <span className="flex items-center gap-2">
            <ReactCountryFlag countryCode={c.iso2} svg className="text-lg" />
            {c.name}
          </span>
        ),
        value: c.id,
        ...c,
      }));

      setCountries(formatted);
      setCurrentPage(1);
    } catch (err) {
      console.error("❌ Error fetching countries:", err);
      setError("Failed to load countries.");
      dispatch(setAlert({ message: "Failed to load countries.", type: "error" }));
    } finally {
      setLoading(false);
    }
  }, [API_URL, dispatch]);

  useEffect(() => {
    refreshCountries();
  }, [refreshCountries]);

  // ✅ Activate country and refresh list (no page reload)
  const handleActivate = async () => {
    if (!country) {
      dispatch(setAlert({ message: "Please select a country first.", type: "error" }));
      return;
    }

    try {
      setActivating(true);
      await axios.post(
        `${API_URL}/geolocation/activate-country/?unique_id=${moduleUniqueId}&req_for=edit`,
        { country_id: country },
        { headers: { ...authHeaderObj() } }
      );

      dispatch(
        setAlert({
          message: `${countries.find((c) => c.id == country).name} activated successfully!`,
          type: "success",
        })
      );

      await refreshCountries(); // ✅ refresh after activation
      setCountry(null);
    } catch (err) {
      console.error("❌ Activation failed:", err);
      dispatch(
        setAlert({
          message: err.response?.data?.message || "Failed to activate country.",
          type: "error",
        })
      );
    } finally {
      setActivating(false);
    }
  };

  const openAddCountryModal = () => {
    setCountryModal({
      isOpen: true,
      mode: "add",
      id: null,
      name: "",
      iso2: "",
      phone_code: "",
      currency_name: "",
      currency_code: "",
      lat: "",
      lng: "",
    });
  };

  const openEditCountryModal = (e, c) => {
    e.stopPropagation();
    setCountryModal({
      isOpen: true,
      mode: "edit",
      id: c.id,
      name: c.name || "",
      iso2: c.iso2 || "",
      phone_code: c.phone_code || "",
      currency_name: c.currency_name || "",
      currency_code: c.currency_code || "",
      lat: c.lat ?? "",
      lng: c.lng ?? "",
    });
  };

  const handleSaveCountry = async () => {
    const nameCheck = validateGeoName(countryModal.name, "Country");
    if (!nameCheck.valid) {
      dispatch(setAlert({ message: nameCheck.message, type: "error" }));
      return;
    }
    if (!/^[a-zA-Z]{2}$/.test((countryModal.iso2 || "").trim())) {
      dispatch(setAlert({ message: "Valid 2-letter ISO2 code is required.", type: "error" }));
      return;
    }
    if (!(countryModal.phone_code || "").trim()) {
      dispatch(setAlert({ message: "Phone code is required (e.g. +91).", type: "error" }));
      return;
    }
    const coordCheck = validateCoordinates(countryModal.lat, countryModal.lng);
    if (!coordCheck.valid) {
      dispatch(setAlert({ message: coordCheck.message, type: "error" }));
      return;
    }

    try {
      setSavingCountry(true);
      const payload = {
        name: nameCheck.value,
        iso2: countryModal.iso2.trim().toUpperCase(),
        phone_code: countryModal.phone_code.trim(),
        currency_name: countryModal.currency_name.trim(),
        currency_code: countryModal.currency_code.trim().toUpperCase(),
        lat: coordCheck.lat,
        lng: coordCheck.lng,
      };
      const res = countryModal.mode === "add"
        ? await axios.post(`${API_URL}/geolocation/add-country?unique_id=${moduleUniqueId}&req_for=add`, payload, { headers: { ...authHeaderObj() } })
        : await axios.put(`${API_URL}/geolocation/update-country/${countryModal.id}?unique_id=${moduleUniqueId}&req_for=edit`, payload, { headers: { ...authHeaderObj() } });

      dispatch(setAlert({ message: res.data?.message || "Country saved.", type: "success" }));
      setCountryModal((prev) => ({ ...prev, isOpen: false }));
      await refreshCountries();
    } catch (err) {
      dispatch(setAlert({ message: err.response?.data?.message || "Failed to save country.", type: "error" }));
    } finally {
      setSavingCountry(false);
    }
  };

  const handleDeleteCountry = (e, c) => {
    e.stopPropagation();
    setDeletePopup({
      isOpen: true,
      title: "Delete Country",
      message: `Are you sure you want to delete "${c.name}"?`,
      onConfirm: async () => {
        try {
          const res = await axios.delete(
            `${API_URL}/geolocation/delete-country/${c.id}?unique_id=${moduleUniqueId}&req_for=delete`,
            { headers: { ...authHeaderObj() } }
          );
          dispatch(setAlert({ message: res.data?.message || "Country deleted.", type: "success" }));
          setDeletePopup((prev) => ({ ...prev, isOpen: false }));
          await refreshCountries();
        } catch (err) {
          setDeletePopup((prev) => ({ ...prev, isOpen: false }));
          dispatch(setAlert({ message: err.response?.data?.message || "Cannot delete country.", type: "error" }));
        }
      },
    });
  };

  const openCountryStatesTable = async (e, c) => {
    e.stopPropagation();
    setStatesTableModal({ isOpen: true, country: c, states: [], loading: true, search: "" });
    try {
      const res = await axios.post(
        `${API_URL}/geolocation/states?unique_id=${moduleUniqueId}&req_for=view&refresh=true`,
        { country_id: c.id },
        { headers: { ...authHeaderObj() } }
      );
      setStatesTableModal((prev) => ({ ...prev, states: res.data?.states || [], loading: false }));
    } catch (err) {
      setStatesTableModal((prev) => ({ ...prev, loading: false }));
      dispatch(setAlert({ message: "Failed to load states table.", type: "error" }));
    }
  };

  const activeCountries = countries.filter((c) => c.is_active);
  const inactiveCountries = countries.filter((c) => !c.is_active);

  // Filter active countries based on search query
  const filteredActiveCountries = activeCountries.filter(country =>
    country.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Pagination logic
  const totalPages = Math.ceil(filteredActiveCountries.length / itemsPerPage);
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentActiveCountries = filteredActiveCountries.slice(indexOfFirstItem, indexOfLastItem);

  const handlePageChange = (pageNumber) => {
    if (pageNumber < 1 || pageNumber > totalPages) return;
    setCurrentPage(pageNumber);
  };

  const handleItemsPerPageChange = (value) => {
    setItemsPerPage(value);
    setCurrentPage(1);
  };

  // Generate page numbers to display
  const getPageNumbers = () => {
    const pageNumbers = [];
    const maxVisiblePages = 5;

    if (totalPages <= maxVisiblePages) {
      for (let i = 1; i <= totalPages; i++) {
        pageNumbers.push(i);
      }
    } else {
      if (currentPage <= 3) {
        for (let i = 1; i <= 4; i++) {
          pageNumbers.push(i);
        }
        pageNumbers.push('...');
        pageNumbers.push(totalPages);
      } else if (currentPage >= totalPages - 2) {
        pageNumbers.push(1);
        pageNumbers.push('...');
        for (let i = totalPages - 3; i <= totalPages; i++) {
          pageNumbers.push(i);
        }
      } else {
        pageNumbers.push(1);
        pageNumbers.push('...');
        pageNumbers.push(currentPage - 1);
        pageNumbers.push(currentPage);
        pageNumbers.push(currentPage + 1);
        pageNumbers.push('...');
        pageNumbers.push(totalPages);
      }
    }

    return pageNumbers;
  };

  // Items per page options for dropdown
  const itemsPerPageOptions = [
    { text: "4 per page", value: 4 },
    { text: "8 per page", value: 8 },
    { text: "12 per page", value: 12 },
    { text: "16 per page", value: 16 },
    { text: "20 per page", value: 20 },
  ];

  if (loading) {
    return (
      <Loader text="Loading countries..." />
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-start justify-center">
        <div className="card border-danger p-8 text-center w-full">
          <div className="w-20 h-20 rounded-xl bg-linear-to-br from-red-500 to-red-600 flex items-center justify-center mx-auto mb-4">
            <FaGlobeAmericas className="text-white text-3xl" />
          </div>
          <h3 className="text-xl font-bold text-danger mb-2">Failed to load countries</h3>
          <p className="text-text-secondary mb-4">{error}</p>
          <Button
            onClick={refreshCountries}
            variant="danger"
            className="bg-linear-to-r from-red-500 to-red-600"
          >
            Try Again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Active Countries"
        subtitle="Manage active countries and their geographical regions within the SolarKits ecosystem."
        icon={FaGlobeAmericas}
        stats={[
          { label: "Total Countries", value: countries.length, description: "In system" },
          { label: "Active", value: activeCountries.length, description: "Managed" },
          { label: "Inactive", value: inactiveCountries.length, description: "Available" }
        ]}
      />

      {/* ✅ Active Countries Grid */}
      <RenderIfPermission
        requiredUniqueId={moduleUniqueId}
        permission="view"
      >
        <div className="card hover:shadow-xl transition-all duration-300">
          <div className="p-5">
            <div className="flex justify-end mb-4">
              <span className="text-xs bg-linear-120 from-primary/5 to-primary/15 text-text-secondary px-2 py-1 rounded-full flex items-center gap-1">
                <FaClock size={10} />
                Active countries
              </span>
            </div>

            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-linear-to-br from-green-500 to-green-600 text-white">
                  <FaChartLine className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-text-primary">Active Countries</h3>
                  <p className="text-text-secondary text-sm">Manage your active countries and their regions</p>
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
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                  <button
                    type="button"
                    onClick={() => setActivateModalOpen(true)}
                    className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 border border-blue-200"
                    title="Activate an inactive country"
                  >
                    <FaCheckCircle className="text-xs" />
                    <span>Activate ({inactiveCountries.length})</span>
                  </button>
                </RenderIfPermission>
                <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="add">
                  <button
                    type="button"
                    onClick={openAddCountryModal}
                    className="px-3.5 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-sm"
                  >
                    <FaPlus className="text-xs" />
                    <span>Add Country</span>
                  </button>
                </RenderIfPermission>
                <div className="px-4 py-2 bg-green-100 text-green-700 rounded-full text-sm font-semibold">
                  {activeCountries.length} Active
                </div>
              </div>
            </div>

            <div className="mb-6">
              <SearchInputWithDropdown
                options={currentActiveCountries}
                value={null}
                inputValue={searchQuery}
                onInputChange={(val) => {
                  setSearchQuery(val);
                  setCurrentPage(1);
                }}
                onChange={(selectedValue) => {
                  const selected = countries.find((c) => c.value === selectedValue);
                  setSearchQuery(selected?.name || "");
                  setCurrentPage(1);
                }}
                placeholder="Search active countries by name..."
                className="w-full"
              />
              {searchQuery && (
                <p className="mt-2 text-sm text-text-secondary">
                  Found {filteredActiveCountries.length} active countries matching "{searchQuery}"
                </p>
              )}
            </div>
          </div>
        </div>

        {activeCountries.length === 0 ? (
          <div className="card p-5">
            <div className="bg-primary/5 rounded-xl border-2 border-dashed border-primary/30 p-12 text-center">
              <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg">
                <FaGlobeAmericas className="text-primary text-3xl" />
              </div>
              <h3 className="text-xl font-semibold text-text-primary mb-2">No Active Countries</h3>
              <p className="text-text-secondary max-w-md mx-auto text-sm">
                Activate your first country to start managing states, districts, and regions.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Active Countries Grid or Table */}
            {viewMode === "table" ? (
              <div className="card overflow-hidden border border-slate-200">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">#</th>
                        <th className="px-4 py-3">Country</th>
                        <th className="px-4 py-3">ISO2</th>
                        <th className="px-4 py-3 text-center">States</th>
                        <th className="px-4 py-3 text-center">Districts</th>
                        <th className="px-4 py-3 text-center">Pincodes</th>
                        <th className="px-4 py-3">Lat / Lng</th>
                        <th className="px-4 py-3 text-center">Status</th>
                        <th className="px-4 py-3 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {currentActiveCountries.map((c, idx) => (
                        <tr key={c.id || idx} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-mono text-slate-400">{indexOfFirstItem + idx + 1}</td>
                          <td
                            className="px-4 py-2.5 font-bold text-primary cursor-pointer hover:underline"
                            onClick={() => navigate("active-states", { state: { country: { id: c.id, name: c.name, iso2: c.iso2 } } })}
                          >
                            <span className="flex items-center gap-2">
                              <ReactCountryFlag countryCode={c.iso2} svg className="text-base" />
                              {c.name}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono">{c.iso2}</td>
                          <td className="px-4 py-2.5 text-center font-bold text-blue-700">{c.active_states_count || 0}</td>
                          <td className="px-4 py-2.5 text-center font-bold text-purple-700">{c.active_districts_count || 0}</td>
                          <td className="px-4 py-2.5 text-center font-bold text-emerald-700">{c.total_pincodes_count || 0}</td>
                          <td className="px-4 py-2.5 font-mono text-[11px]">{c.lat || c.lng ? `${Number(c.lat).toFixed(2)}, ${Number(c.lng).toFixed(2)}` : "-"}</td>
                          <td className="px-4 py-2.5 text-center">
                            <span className="px-2 py-0.5 bg-green-100 text-green-700 font-bold text-[10px] rounded-full">Active</span>
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button type="button" onClick={(e) => openCountryStatesTable(e, c)} className="p-1 text-emerald-600 hover:bg-emerald-50 rounded" title="View States Table">
                                <FaTable className="text-xs" />
                              </button>
                              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                                <button type="button" onClick={(e) => openEditCountryModal(e, c)} className="p-1 text-primary hover:bg-primary/10 rounded" title="Edit">
                                  <FaEdit className="text-xs" />
                                </button>
                              </RenderIfPermission>
                              <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                                <button type="button" onClick={(e) => handleDeleteCountry(e, c)} className="p-1 text-red-600 hover:bg-red-50 rounded" title="Delete">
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
              {currentActiveCountries.map((country, index) => (
                <div
                  key={country.id || index}
                  className="card hover:shadow-lg transition-all duration-300 cursor-pointer transform hover:-translate-y-1 group"
                  onClick={() =>
                    navigate(
                      "active-states",
                      {
                        state: {
                          country: {
                            id: country.id,
                            name: country.name,
                            iso2: country.iso2,
                          },
                        },
                      }
                    )
                  }
                >
                  <div className="p-5">
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <ReactCountryFlag
                          countryCode={country.iso2}
                          svg
                          className="text-2xl"
                        />
                        <div>
                          <h3 className="font-bold text-text-primary group-hover:text-primary transition-colors">
                            {country.name}
                          </h3>
                          <p className="text-xs text-text-secondary flex items-center mt-1">
                            <FaCheckCircle className="text-success mr-1 w-3 h-3" />
                            Active
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => openCountryStatesTable(e, country)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                          title="View States Table"
                        >
                          <FaTable className="text-xs" />
                        </button>
                        <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="edit">
                          <button
                            type="button"
                            onClick={(e) => openEditCountryModal(e, country)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-primary/10 transition-colors"
                            title="Edit Country"
                          >
                            <FaEdit className="text-xs" />
                          </button>
                        </RenderIfPermission>
                        <RenderIfPermission requiredUniqueId={moduleUniqueId} permission="delete">
                          <button
                            type="button"
                            onClick={(e) => handleDeleteCountry(e, country)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete Country"
                          >
                            <FaTrash className="text-xs" />
                          </button>
                        </RenderIfPermission>
                        <FiChevronRight className="text-text-secondary group-hover:text-primary transform group-hover:translate-x-1 transition-all" />
                      </div>
                    </div>

                    {/* Stats: States, Districts & Total Pincodes */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-blue-50/80 border border-blue-100 rounded-xl p-2 text-center">
                        <div className="flex items-center justify-center gap-1 mb-1">
                          <FaMap className="text-blue-600 text-xs" />
                          <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">States</span>
                        </div>
                        <p className="text-base font-black text-blue-950">{country.active_states_count || 0}</p>
                      </div>
                      <div className="bg-purple-50/80 border border-purple-100 rounded-xl p-2 text-center">
                        <div className="flex items-center justify-center gap-1 mb-1">
                          <FaMapMarkerAlt className="text-purple-600 text-xs" />
                          <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">Districts</span>
                        </div>
                        <p className="text-base font-black text-purple-950">{country.active_districts_count || 0}</p>
                      </div>
                      <div className="bg-emerald-50/80 border border-emerald-100 rounded-xl p-2 text-center">
                        <div className="flex items-center justify-center gap-1 mb-1">
                          <FaMapPin className="text-emerald-600 text-xs" />
                          <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Pincodes</span>
                        </div>
                        <p className="text-base font-black text-emerald-950">{country.total_pincodes_count || 0}</p>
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
                totalItems={filteredActiveCountries.length}
                pageSize={itemsPerPage}
                className="mt-6 border-t border-border pt-4"
              />
            </div>
          </>
        )}
      </RenderIfPermission>

      {/* Add / Edit Country Modal */}
      {countryModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {countryModal.mode === "add" ? "Add Country" : "Edit / Fix Country"}
              </h3>
              <button
                type="button"
                onClick={() => setCountryModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-white"
              >
                <FaTimes />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Country Name *</label>
                  <input
                    type="text"
                    value={countryModal.name}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. India"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ISO2 Code *</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={countryModal.iso2}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, iso2: e.target.value.toUpperCase() }))}
                    placeholder="e.g. IN"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Code *</label>
                  <input
                    type="text"
                    value={countryModal.phone_code}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, phone_code: e.target.value }))}
                    placeholder="e.g. +91"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Currency Code</label>
                  <input
                    type="text"
                    maxLength={3}
                    value={countryModal.currency_code}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, currency_code: e.target.value.toUpperCase() }))}
                    placeholder="e.g. INR"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Currency Name</label>
                  <input
                    type="text"
                    value={countryModal.currency_name}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, currency_name: e.target.value }))}
                    placeholder="e.g. Indian Rupee"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    value={countryModal.lat}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, lat: e.target.value }))}
                    placeholder="e.g. 20.5937"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    value={countryModal.lng}
                    onChange={(e) => setCountryModal((prev) => ({ ...prev, lng: e.target.value }))}
                    placeholder="e.g. 78.9629"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
              </div>
            </div>
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCountryModal((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveCountry}
                disabled={savingCountry}
                className="px-5 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg disabled:opacity-50"
              >
                {savingCountry ? "Saving..." : countryModal.mode === "add" ? "Add Country" : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmationPopup
        isOpen={deletePopup.isOpen}
        title={deletePopup.title}
        message={deletePopup.message}
        mode="text"
        variant="danger"
        confirmText="Delete"
        onConfirm={deletePopup.onConfirm}
        onCancel={() => setDeletePopup((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Activate Country Modal */}
      {activateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">Activate Country</h3>
              <button type="button" onClick={() => setActivateModalOpen(false)} className="text-white/80 hover:text-white">
                <FaTimes />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {inactiveCountries.length > 0 ? (
                <>
                  <p className="text-xs text-slate-600">Select an inactive country to enable it:</p>
                  <DropdownWithSearchInput
                    value={country}
                    onChange={setCountry}
                    options={inactiveCountries}
                    className="w-full"
                    placeholder="Choose a country to activate..."
                  />
                </>
              ) : (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                  All countries are already active!
                </div>
              )}
            </div>
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setActivateModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Close
              </button>
              {inactiveCountries.length > 0 && (
                <Button
                  onClick={async () => {
                    await handleActivate();
                    setActivateModalOpen(false);
                  }}
                  disabled={!country || activating}
                  loading={activating}
                >
                  {activating ? "Activating..." : "Activate Country"}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Country States Table Modal */}
      {statesTableModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden max-h-[88vh] flex flex-col">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">{statesTableModal.country?.name} — States & Details Table</h3>
                <p className="text-slate-400 text-xs">Click any state name to open its districts & pincodes</p>
              </div>
              <button
                type="button"
                onClick={() => setStatesTableModal((p) => ({ ...p, isOpen: false }))}
                className="text-slate-400 hover:text-white"
              >
                <FaTimes />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              <input
                type="text"
                value={statesTableModal.search}
                onChange={(e) => setStatesTableModal((p) => ({ ...p, search: e.target.value }))}
                placeholder="Search states..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-96 overflow-y-auto">
                  {statesTableModal.loading ? (
                    <div className="p-8 text-center text-xs text-slate-500">Loading states...</div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">State</th>
                          <th className="px-3 py-2.5 text-center">Districts (Act / Exp)</th>
                          <th className="px-3 py-2.5 text-center">Pincodes (Act / Exp)</th>
                          <th className="px-3 py-2.5">Lat / Lng</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {statesTableModal.states
                          .filter((s) => (s.name || "").toLowerCase().includes(statesTableModal.search.toLowerCase()))
                          .map((s, idx) => (
                            <tr key={s.id || idx} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                              <td
                                className="px-3 py-2 font-bold text-primary cursor-pointer hover:underline"
                                onClick={() => {
                                  setStatesTableModal((p) => ({ ...p, isOpen: false }));
                                  navigate("active-states", { state: { country: statesTableModal.country } });
                                }}
                              >
                                {s.name}
                              </td>
                              <td className="px-3 py-2 text-center font-semibold">
                                {s.active_districts_count || 0}
                                {s.expected_districts_count ? ` / ${s.expected_districts_count}` : ""}
                              </td>
                              <td className="px-3 py-2 text-center font-semibold text-emerald-700">
                                {s.total_pincodes_count || 0}
                                {s.expected_pincodes_count ? ` / ${s.expected_pincodes_count}` : ""}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                {s.lat || s.lng ? `${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}` : "-"}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${s.is_active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                                  {s.is_active ? "Active" : "Inactive"}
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
    </div>
  );
}