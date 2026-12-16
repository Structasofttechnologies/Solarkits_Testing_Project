import { useEffect, useState, useMemo } from "react";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { useLoadScript } from "@react-google-maps/api";
import { setAlert } from "@/features/alert.slice";
import ConfirmationPopup from "@/components/ConfirmationPopup";
import UploadCard from "./cities-components/UploadCard";
import MapSection from "./cities-components/MapSection";
import SingleCityForm from "./cities-components/SingleCityForm";
import IncludedCitiesTable from "./cities-components/IncludedCitiesTable";
import OutsideBoundaryPoints from "./cities-components/OutsideBoundaryPoints";
import ExcludedPointsList from "./cities-components/ExcludedPointsList";
import SavedCities from "./cities-components/SavedCities";
import readXlsxFile from "read-excel-file";
import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";
import {
    FaCheckCircle,
    FaUpload,
    FaTrash,
    FaSort,
    FaSortUp,
    FaSortDown,
    FaChartLine,
    FaClock,
    FaBuilding,
    FaMapMarkedAlt,
    FaCity,
    FaBan,
    FaExclamationTriangle
} from "react-icons/fa";
import ReactCountryFlag from "react-country-flag";
import Button from "@/components/Button";
import IconButton from "@/components/IconButton";
import { FiChevronLeft, FiMap, FiLayers } from "react-icons/fi";
import RenderIfPermission, { useHasPermission } from "@/components/PermissionCheck";
import PageHeader from "@/components/PageHeader";


export default function UrbanCities({ moduleUniqueId }) {
    const hasEditPermission = useHasPermission({ requiredUniqueId: moduleUniqueId, permission: "edit" });
    const hasViewPermission = useHasPermission({ requiredUniqueId: moduleUniqueId, permission: "view" });
    const [urbanCities, setUrbanCities] = useState([]);
    const [loading, setLoading] = useState(false);
    const [excelData, setExcelData] = useState([]);
    const [singleCity, setSingleCity] = useState({
        city_name: "",
        lat: "",
        lng: "",
    });
    const [isAdding, setIsAdding] = useState(false);
    const [boundaries, setBoundaries] = useState([]);
    const [mapCenter, setMapCenter] = useState(null);
    const [nearPoints, setNearPoints] = useState([]);
    const [farPoints, setFarPoints] = useState([]);
    const [excludedPoints, setExcludedPoints] = useState([]);
    const [searchQuery, setSearchQuery] = useState("");
    const [savedSearchQuery, setSavedSearchQuery] = useState("");
    const [excludedSearchQuery, setExcludedSearchQuery] = useState("");
    const [activeTab, setActiveTab] = useState("included");
    const [boundaryFetched, setBoundaryFetched] = useState(false);
    const [selectedMarker, setSelectedMarker] = useState(null);
    const [selectedRow, setSelectedRow] = useState(null);

    // Pagination for excluded list
    const [excludedCurrentPage, setExcludedCurrentPage] = useState(1);
    const [excludedItemsPerPage, setExcludedItemsPerPage] = useState(10);
    const excludedItemsPerPageOptions = [
        { value: 5, text: "5 per page" },
        { value: 10, text: "10 per page" },
        { value: 15, text: "15 per page" },
        { value: 20, text: "20 per page" },
    ];

    // Confirmation Popup states
    const [confirmationPopup, setConfirmationPopup] = useState({
        isOpen: false,
        title: "",
        message: "",
        mode: "text",
        variant: "info",
        onConfirm: null,
    });

    // Pagination state
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const itemsPerPageOptions = [
        { value: 5, text: "5 per page" },
        { value: 10, text: "10 per page" },
        { value: 15, text: "15 per page" },
        { value: 20, text: "20 per page" },
        { value: 25, text: "25 per page" },
    ];

    // Pagination for saved cities
    const [savedCurrentPage, setSavedCurrentPage] = useState(1);
    const [savedItemsPerPage, setSavedItemsPerPage] = useState(10);
    const savedItemsPerPageOptions = [
        { value: 5, text: "5 per page" },
        { value: 10, text: "10 per page" },
        { value: 15, text: "15 per page" },
        { value: 20, text: "20 per page" },
    ];
    const [savedSortConfig, setSavedSortConfig] = useState({
        key: null,
        direction: 'ascending'
    });

    const [sortConfig, setSortConfig] = useState({
        key: null,
        direction: 'ascending'
    });
    const [excludedSortConfig, setExcludedSortConfig] = useState({
        key: null,
        direction: 'ascending'
    });

    const API_URL = import.meta.env.VITE_API_URL;
    const dispatch = useDispatch();
    const navigate = useNavigate();

    const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    const { isLoaded } = useLoadScript({
        googleMapsApiKey: GOOGLE_MAPS_API_KEY,
    });

    // helper to geocode a row when latitude/longitude are missing
    const geocodeRow = async (row) => {
        if (row.lat && row.lng) return row;
        if (!row.city_name) return row;
        try {
            const addressString = [
                row.city_name,
                district?.name,
                stateData?.name,
                country?.name
            ]
                .filter(Boolean)
                .join("|");

            const response = await axios.get(`https://maps.googleapis.com/maps/api/geocode/json`, {
                params: {
                    address: addressString,
                    key: GOOGLE_MAPS_API_KEY
                }
            });

            if (response.data.results && response.data.results.length > 0) {
                const { lat, lng } = response.data.results[0].geometry.location;
                return { ...row, lat: lat.toFixed(6), lng: lng.toFixed(6) };
            }
        } catch (error) {
            console.error("Geocoding error during upload:", error);
        }
        return row;
    };

    const location = useLocation();
    const stateData = location.state?.state;
    const country = location.state?.country;
    const district = location.state?.district;

    // Helper function to check if a city is already managed
    const isCityAlreadyManaged = (cityToCheck, currentExcelData, currentExcludedPoints, currentUrbanCities) => {
        const nameToCheck = (cityToCheck.city_name || cityToCheck.name || '').toString().toLowerCase();
        const latToCheck = parseFloat(cityToCheck.lat);
        const lngToCheck = parseFloat(cityToCheck.lng);

        // Check in already saved urban cities
        const inUrbanCities = currentUrbanCities.some(uc =>
            (uc.name || '').toString().toLowerCase() === nameToCheck &&
            parseFloat(uc.lat) === latToCheck &&
            parseFloat(uc.lng) === lngToCheck
        );
        if (inUrbanCities) return true;

        // Check in current staged excel data
        const inExcelData = currentExcelData.some(ed =>
            (ed.city_name || '').toString().toLowerCase() === nameToCheck &&
            parseFloat(ed.lat) === latToCheck &&
            parseFloat(ed.lng) === lngToCheck
        );
        if (inExcelData) return true;

        // Check in excluded points for the current district
        const inExcludedPoints = currentExcludedPoints.some(ep =>
            ep.districtId === district?.id &&
            (ep.city_name || '').toString().toLowerCase() === nameToCheck &&
            parseFloat(ep.lat) === latToCheck &&
            parseFloat(ep.lng) === lngToCheck
        );
        if (inExcludedPoints) return true;

        return false;
    };

    const handleExcludeRow = (index) => {
        const item = currentData[index];
        if (item) {
            setConfirmationPopup({
                isOpen: true,
                title: "Exclude City",
                message: `Are you sure you want to move "${item.city_name}" to the excluded list for this district?`,
                mode: "text",
                variant: "warning",
                confirmText: "Exclude",
                onConfirm: async () => {
                    try {
                        setLoading(true);
                        await axios.post(
                            `${API_URL}/geolocation/exclude-urban-city?unique_id=${moduleUniqueId}&req_for=edit`,
                            { name: item.city_name, lat: item.lat, lng: item.lng },
                            { headers: { ...authHeaderObj() } }
                        );

                        // Remove from the included list (excelData)
                        setExcelData(prev => prev.filter(c => c.city_name !== item.city_name || c.lat !== item.lat || c.lng !== item.lng));

                        // Refetch the excluded cities to update the list
                        await fetchExcludedCities();

                        dispatch(setAlert({ message: `"${item.city_name}" has been moved to the excluded list.`, type: 'success' }));
                    } catch (err) {
                        console.error('Error excluding city:', err);
                        dispatch(setAlert({ message: err.response?.data?.message || 'Failed to exclude city.', type: 'error' }));
                    } finally {
                        setLoading(false);
                        setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                    }
                },
            });
        }
    };

    const handleRemoveRow = (index) => {
        const item = filteredData[index];
        if (item) {
            setConfirmationPopup({
                isOpen: true,
                title: "Remove City",
                message: `Are you sure you want to remove "${item.city_name}" from the list? This will not add it to the excluded list.`,
                mode: "text",
                variant: "danger",
                confirmText: "Remove",
                onConfirm: () => {
                    setExcelData(prev => prev.filter(c => c.city_name !== item.city_name || c.lat !== item.lat || c.lng !== item.lng));
                    dispatch(setAlert({ message: `"${item.city_name}" removed from the list.`, type: 'info' }));
                    if (currentData.length === 1 && currentPage > 1) setCurrentPage(currentPage - 1);
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                },
            });
        }
    };

    const handleIncludeNear = (index) => {
        setNearPoints((prev) => {
            const item = prev[index];
            if (!item) return prev;

            // Check if already managed (saved, staged, or excluded)
            if (isCityAlreadyManaged(item, excelData, excludedPoints, urbanCities)) {
                dispatch(setAlert({
                    message: `${item.city_name || 'Location'} is already managed (saved, staged, or excluded) and was not added again.`,
                    type: 'warning'
                }));
                // Remove from nearPoints if it's already managed elsewhere
                setExcludedPoints(excl => excl.filter(e => (e.city_name || '').toString().toLowerCase() !== (item.city_name || '').toString().toLowerCase()));
                return prev.filter((_, i) => i !== index);
            }

            const name = (item.city_name || '').toString().toLowerCase();
            setExcludedPoints((excl) => excl.filter(e => !((e.city_name || '').toString().toLowerCase() === name && e.districtId === district?.id)));

            setExcelData((ex) => {
                const already = ex.some(e => (e.city_name || '').toString().toLowerCase() === name);
                if (already) return ex;
                return [...ex, { ...item, status: 'included' }];
            });

            dispatch(setAlert({ message: `${item.city_name || 'Location'} included in list`, type: 'success' }));
            return prev.filter((_, i) => i !== index);
        });
    };

    const handleFile = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        readXlsxFile(file).then(async (rows) => {
            if (rows.length === 0) {
                dispatch(setAlert({ message: "Excel file is empty", type: "error" }));
                e.target.value = "";
                return;
            }

            const headers = rows[0];
            const data = rows.slice(1).map(row => {
                const obj = {};
                headers.forEach((header, i) => {
                    obj[header] = row[i] || "";
                });
                return obj;
            });

            // city_name is the only absolutely required column; lat/lng will be
            // looked up via geocoding if missing.
            const requiredColumns = ["city_name"];
            const columns = Object.keys(data[0] || {});

            const missingColumns = requiredColumns.filter(
                (col) => !columns.includes(col)
            );

            if (missingColumns.length > 0) {
                dispatch(
                    setAlert({
                        message: `Missing required column: ${missingColumns.join(", ")}`,
                        type: "error",
                    })
                );
                e.target.value = "";
                return;
            }

            // keep only rows that at least have a city_name
            let candidateData = data.filter((row) =>
                row.city_name && row.city_name.toString().trim() !== ""
            );

            // geocode any rows missing lat/lng
            candidateData = await Promise.all(candidateData.map(geocodeRow));

            const invalidRows = candidateData.filter(
                (row) => !row.lat || !row.lng
            );

            if (invalidRows.length > 0) {
                dispatch(
                    setAlert({
                        message:
                            "Some rows could not be geocoded (missing latitude/longitude) and will be skipped.",
                        type: "warning",
                    })
                );
            }

            // only keep rows where we have coordinates
            const usableData = candidateData.filter(
                (row) => row.lat && row.lng
            );

            const skippedFromUpload = [];

            const boundaryGeometry = boundaries?.[0]?.geometry || null;
            if (!boundaryGeometry) {
                setExcelData([]);
                setNearPoints(usableData.map((r) => ({ ...r, status: 'unknown' })));
                setFarPoints([]);
                setExcludedPoints([]);
                setCurrentPage(1);
                e.target.value = "";
                dispatch(
                    setAlert({
                        message:
                            "District boundary not loaded yet. Points cannot be validated. Please load the district boundary and re-upload, or review the nearby/unknown list.",
                        type: "warning",
                    })
                );
                return;
            }
            const thresholdMeters = 5000;

            const inside = [];
            const near = [];
            const far = [];

            const extractPaths = (geometry) => {
                if (!geometry?.coordinates) return [];
                const { type, coordinates } = geometry;
                if (type === "Polygon") {
                    return [coordinates.map(ring => ring.map(([lng, lat]) => ({ lat: parseFloat(lat), lng: parseFloat(lng) })))];
                } else if (type === "MultiPolygon") {
                    return coordinates.map(polygonCoordinates => polygonCoordinates.map(ring => ring.map(([lng, lat]) => ({ lat: parseFloat(lat), lng: parseFloat(lng) }))));
                }
                return [];
            };

            const pointInRing = (point, ring) => {
                let insideFlag = false;
                for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                    const xi = ring[i].lng, yi = ring[i].lat;
                    const xj = ring[j].lng, yj = ring[j].lat;
                    const intersect = ((yi > point.lat) !== (yj > point.lat)) && (point.lng < (xj - xi) * (point.lat - yi) / (yj - yi + 0.0) + xi);
                    if (intersect) insideFlag = !insideFlag;
                }
                return insideFlag;
            };

            const isPointInPolygon = (point, polygon) => {
                if (!polygon || polygon.length === 0) return false;
                if (!pointInRing(point, polygon[0])) return false;
                return !polygon.slice(1).some(hole => pointInRing(point, hole));
            };


            const pointToSegmentDistance = (p, v, w) => {
                const A = { lat: v.lat, lng: v.lng };
                const B = { lat: w.lat, lng: w.lng };
                const toRad = (x) => (x * Math.PI) / 180;
                const latFactor = 111320;
                const xA = (A.lng - p.lng) * Math.cos(toRad(p.lat)) * latFactor;
                const yA = (A.lat - p.lat) * latFactor;
                const xB = (B.lng - p.lng) * Math.cos(toRad(p.lat)) * latFactor;
                const yB = (B.lat - p.lat) * latFactor;
                const xP = 0, yP = 0;
                const dx = xB - xA, dy = yB - yA;
                const l2 = dx * dx + dy * dy;
                if (l2 === 0) return Math.sqrt((xP - xA) * (xP - xA) + (yP - yA) * (yP - yA));
                let t = ((xP - xA) * dx + (yP - yA) * dy) / l2;
                t = Math.max(0, Math.min(1, t));
                const projX = xA + t * dx;
                const projY = yA + t * dy;
                return Math.sqrt((xP - projX) * (xP - projX) + (yP - projY) * (yP - projY));
            };

            const distanceToGeometryMeters = (pt, geometry) => {
                if (!geometry) return Infinity;
                const paths = extractPaths(geometry);
                let minDist = Infinity;
                for (const polygon of paths) {
                    for (const ring of polygon) {
                        for (let i = 0; i < ring.length - 1; i++) {
                            minDist = Math.min(minDist, pointToSegmentDistance(pt, ring[i], ring[i + 1]));
                        }
                    }
                }
                return minDist;
            };

            for (const row of usableData) {
                if (isCityAlreadyManaged(row, excelData, excludedPoints, urbanCities)) {
                    skippedFromUpload.push(row);
                    continue;
                }

                const pt = { lat: +row.lat, lng: +row.lng };
                if (!boundaryGeometry) {
                    inside.push({ ...row, status: 'unknown' });
                    continue;
                }

                const polygons = extractPaths(boundaryGeometry);
                const isInside = polygons.some(polygon =>
                    isPointInPolygon(pt, polygon)
                );

                if (isInside) inside.push({ ...row, status: 'inside' });
                else {
                    const dist = distanceToGeometryMeters(pt, boundaryGeometry);
                    if (dist <= thresholdMeters) {
                        near.push({ ...row, status: 'near', distanceMeters: Math.round(dist) });
                    } else {
                        far.push({ ...row, status: 'far', distanceMeters: Math.round(dist) });
                    }
                }
            }

            setExcelData((prev) => {
                const names = new Set(prev.map(p => (p.city_name || '').toString().toLowerCase()));
                const toAdd = inside.filter(i => !names.has((i.city_name || '').toString().toLowerCase())).map(i => ({ ...i }));
                return [...prev, ...toAdd];
            });

            const allOutsidePoints = [...near, ...far].map((r) => ({ ...r }));
            setNearPoints(allOutsidePoints);
            setFarPoints(far.map((r) => ({ ...r })));
            setExcludedPoints(prev => prev.filter(ep => !allOutsidePoints.some(op => (op.city_name || '').toString().toLowerCase() === (ep.city_name || '').toString().toLowerCase())));

            if (far.length > 0) {
                dispatch(setAlert({ message: `${far.length} points are outside boundary. Review them in the Outside Boundary section.`, type: 'warning' }));
            }
            setCurrentPage(1);
            setExcludedCurrentPage(1);

            e.target.value = "";

            dispatch(
                setAlert({
                    message: `Successfully loaded ${inside.length} cities from Excel. ${near.length} nearby points require review. ${far.length} points were skipped. ${skippedFromUpload.length > 0
                        ? `${skippedFromUpload.length} cities were skipped because they are already managed (saved, staged, or excluded). `
                        : ''}${invalidRows.length > 0
                        ? `${invalidRows.length} rows could not be geocoded and were ignored.`
                        : ''}`,
                    type: "success",
                })
            );
        }).catch((error) => {
            dispatch(setAlert({ message: "Error reading Excel file: " + error.message, type: "error" }));
            e.target.value = "";
        });
    };

    const handleAddSingleCity = () => {
        const { city_name, lat, lng } = singleCity;

        if (!city_name || !lat || !lng) {
            return dispatch(
                setAlert({
                    message: "Please fill all fields before adding.",
                    type: "error",
                })
            );
        }

        if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return dispatch(
                setAlert({
                    message: "Please enter valid latitude (-90 to 90) and longitude (-180 to 180)",
                    type: "error",
                })
            );
        }

        // Check if already managed (saved, staged, or excluded)
        if (isCityAlreadyManaged(singleCity, excelData, excludedPoints, urbanCities)) {
            if (excludedPoints.some(ep => (ep.city_name || '').toString().toLowerCase() === (city_name || '').toString().toLowerCase() && ep.districtId === district?.id)) {
                return dispatch(setAlert({ message: `City "${city_name}" is already in the excluded list.`, type: 'warning' }));
            }
            return dispatch(setAlert({ message: `City with name "${city_name}" already exists in the list.`, type: 'warning' }));
        }

        setIsAdding(true);

        setTimeout(() => {
            setExcelData((prev) => [...prev, { city_name, lat, lng }]);
            setSingleCity({ city_name: "", lat: "", lng: "", });
            setIsAdding(false);
            dispatch(setAlert({ message: "City added successfully!", type: "success", }));
        }, 500);
    };

    const handleBulkUpload = () => {
        if (excelData.length === 0) {
            dispatch(setAlert({ message: "No cities to upload. Please add cities first.", type: "warning", }));
            return;
        }

        setConfirmationPopup({
            isOpen: true,
            title: "Confirm Bulk Upload",
            message: `You are about to upload ${excelData.length} cities. This action cannot be undone.`,
            mode: "text",
            variant: "warning",
            confirmText: `Upload ${excelData.length} Cities`,
            onConfirm: async () => {
                try {
                    setLoading(true);
                    const payload = {
                        district_id: district.id,
                        cities: excelData.map(city => ({
                            name: city.city_name,
                            lat: city.lat,
                            lng: city.lng,
                        })),
                    };

                    await axios.post(
                        `${API_URL}/geolocation/add-urban-cities?unique_id=${moduleUniqueId}&req_for=add`,
                        payload,
                        { headers: { ...authHeaderObj() } }
                    );

                    dispatch(setAlert({ message: `${excelData.length} cities have been successfully uploaded.`, type: "success" }));

                    // Clear local state after successful upload
                    setExcelData([]);
                    setNearPoints([]);

                    // Refetch dynamic data
                    await fetchSavedUrbanCities();
                    await fetchExcludedCities();
                    setCurrentPage(1);

                } catch (err) {
                    console.error('Error during bulk upload:', err);
                    dispatch(setAlert({ message: err.response?.data?.message || 'Failed to upload cities.', type: 'error' }));
                } finally {
                    setLoading(false);
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                }
            },
        });
    };

    const handleIncludeFromExcluded = (index) => {
        const item = excludedCurrentData[index];
        if (!item) return;
        const name = (item.city_name || '').toString().toLowerCase();

        if (isCityAlreadyManaged(item, excelData, [], urbanCities)) {
            dispatch(setAlert({
                message: `${item.city_name || 'Location'} is already managed (saved or staged) and was not added again.`,
                type: 'warning'
            }));
            setExcludedPoints(prev => prev.filter(e => !(e.districtId === district?.id && (e.city_name || '').toString().toLowerCase() === name)));
            return;
        }

        setExcelData(prev => [...prev, { ...item, status: 'included' }]);
        setExcludedPoints(prev => prev.filter(e => !(e.districtId === district?.id && (e.city_name || '').toString().toLowerCase() === name)));

        if (finalExcludedPoints.length % excludedItemsPerPage === 1 && excludedCurrentPage > 1) {
            setExcludedCurrentPage(excludedCurrentPage - 1);
        }

        dispatch(setAlert({ message: `${item.city_name || 'Location'} included from excluded list.`, type: 'success' }));
    };

    const handleRemoveExcluded = (index, cityId) => {
        const item = excludedCurrentData[index];
        if (!item) return;

        setConfirmationPopup({
            isOpen: true,
            title: "Delete Excluded Point",
            message: `Are you sure you want to permanently delete "${item.city_name}" from the excluded list? This action cannot be undone.`,
            mode: "text",
            variant: "danger",
            confirmText: "Delete",
            onConfirm: async () => {
                if (!cityId) {
                    setExcludedPoints(prev => prev.filter(e => !(e.districtId === district?.id && (e.city_name || '').toString().toLowerCase() === (item.city_name || '').toString().toLowerCase())));
                    if (excludedCurrentData.length === 1 && excludedCurrentPage > 1) {
                        setExcludedCurrentPage(excludedCurrentPage - 1);
                    }
                    dispatch(setAlert({ message: `"${item.city_name}" removed from list.`, type: 'info' }));
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                    return;
                }

                try {
                    setLoading(true);
                    await axios.delete(
                        `${API_URL}/geolocation/excluded-urban-city/${cityId}?unique_id=${moduleUniqueId}&req_for=edit`,
                        { headers: { ...authHeaderObj() } }
                    );

                    setExcludedPoints(prev => prev.filter(p => p.city_id !== cityId));
                    if (excludedCurrentData.length === 1 && excludedCurrentPage > 1) {
                        setExcludedCurrentPage(excludedCurrentPage - 1);
                    }
                    dispatch(setAlert({ message: `"${item.city_name}" has been permanently deleted.`, type: 'success' }));
                } catch (err) {
                    console.error('Error deleting excluded city:', err);
                    dispatch(setAlert({ message: err.response?.data?.message || 'Failed to delete excluded point.', type: 'error' }));
                } finally {
                    setLoading(false);
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                }
            },
        });
    };

    const handleExcludeCity = (cityName, lat, lng) => {
        if (!API_URL || !district?.id) return;

        setConfirmationPopup({
            isOpen: true,
            title: "Exclude City",
            message: `Are you sure you want to exclude "${cityName}" from this district? This action cannot be undone.`,
            mode: "text",
            variant: "warning",
            confirmText: "Exclude",
            onConfirm: async () => {
                try {
                    setLoading(true);
                    const res = await axios.post(
                        `${API_URL}/geolocation/exclude-urban-city?unique_id=${moduleUniqueId}&req_for=edit`,
                        { name: cityName, lat, lng },
                        { headers: { ...authHeaderObj() } }
                    );

                    setNearPoints(prev => prev.filter(p => (p.city_name || '').toString().toLowerCase() !== (cityName || '').toString().toLowerCase()));
                    setExcludedPoints(prev => [
                        ...prev,
                        {
                            city_name: cityName,
                            lat,
                            lng,
                            status: 'excluded',
                            districtId: district?.id || null
                        }
                    ]);

                    dispatch(setAlert({ message: `"${cityName}" successfully excluded from this district.`, type: 'success' }));
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                } catch (err) {
                    console.error('Error excluding city:', err);
                    dispatch(setAlert({ message: err.response?.data?.message || 'Failed to exclude city.', type: 'error' }));
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                } finally {
                    setLoading(false);
                }
            },
        });
    };

    const handleExcludeFromSaved = (cityName, lat, lng) => {
        setConfirmationPopup({
            isOpen: true,
            title: "Exclude Saved City",
            message: `Are you sure you want to move "${cityName}" to the excluded list?`,
            mode: "text",
            variant: "warning",
            confirmText: "Exclude",
            onConfirm: async () => {
                try {
                    setLoading(true);
                    await axios.post(
                        `${API_URL}/geolocation/exclude-urban-city?unique_id=${moduleUniqueId}&req_for=edit`,
                        { name: cityName, lat, lng, district_id: district.id },
                        { headers: { ...authHeaderObj() } }
                    );

                    await fetchSavedUrbanCities();
                    await fetchExcludedCities();

                    dispatch(setAlert({ message: `"${cityName}" has been moved to the excluded list.`, type: 'success' }));
                } catch (err) {
                    console.error('Error excluding saved city:', err);
                    dispatch(setAlert({ message: err.response?.data?.message || 'Failed to exclude city.', type: 'error' }));
                } finally {
                    setLoading(false);
                    setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
                }
            },
        });
    };

    const clearAllCities = () => {
        if (excelData.length === 0) return;

        setConfirmationPopup({
            isOpen: true,
            title: "Clear All Cities",
            message: `You are about to delete ${excelData.length} cities permanently.`,
            mode: "text",
            variant: "danger",
            confirmText: "Clear All",
            onConfirm: (otp) => {
                setExcelData([]);
                setCurrentPage(1);
                dispatch(setAlert({ message: "All cities cleared successfully", type: "success", }));
                setConfirmationPopup(prev => ({ ...prev, isOpen: false }));
            },
        });
    };

    const requestSort = (key) => {
        let direction = 'ascending';
        if (sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    const requestSavedSort = (key) => {
        let direction = 'ascending';
        if (savedSortConfig.key === key && savedSortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSavedSortConfig({ key, direction });
    };

    const requestExcludedSort = (key) => {
        let direction = 'ascending';
        if (excludedSortConfig.key === key && excludedSortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setExcludedSortConfig({ key, direction });
    };

    const getSavedSortIcon = (key) => {
        if (savedSortConfig.key !== key) {
            return <FaSort className="text-text-secondary ml-1" />;
        }
        if (savedSortConfig.direction === 'ascending') {
            return <FaSortUp className="text-primary ml-1" />;
        }
        return <FaSortDown className="text-primary ml-1" />;
    };

    const getExcludedSortIcon = (key) => {
        if (excludedSortConfig.key !== key) {
            return <FaSort className="text-text-secondary ml-1" />;
        }
        if (excludedSortConfig.direction === 'ascending') {
            return <FaSortUp className="text-primary ml-1" />;
        }
        return <FaSortDown className="text-primary ml-1" />;
    };

    const getSortIcon = (key) => {
        if (sortConfig.key !== key) {
            return <FaSort className="text-text-secondary ml-1" />;
        }
        if (sortConfig.direction === 'ascending') {
            return <FaSortUp className="text-primary ml-1" />;
        }
        return <FaSortDown className="text-primary ml-1" />;
    };

    const sortedData = useMemo(() => {
        let sortableData = [...excelData];
        if (sortConfig.key) {
            sortableData.sort((a, b) => {
                const aVal = a[sortConfig.key];
                const bVal = b[sortConfig.key];

                if (sortConfig.key === 'lat' || sortConfig.key === 'lng') {
                    if (parseFloat(aVal) < parseFloat(bVal)) {
                        return sortConfig.direction === 'ascending' ? -1 : 1;
                    }
                    if (parseFloat(aVal) > parseFloat(bVal)) {
                        return sortConfig.direction === 'ascending' ? 1 : -1;
                    }
                    return 0;
                }

                if (aVal < bVal) {
                    return sortConfig.direction === 'ascending' ? -1 : 1;
                }
                if (aVal > bVal) {
                    return sortConfig.direction === 'ascending' ? 1 : -1;
                }
                return 0;
            });
        }
        return sortableData;
    }, [excelData, sortConfig]);

    const filteredData = useMemo(() => {
        if (!searchQuery || searchQuery.trim() === "") return sortedData;
        const q = searchQuery.toString().toLowerCase().trim();
        return sortedData.filter(r => (r.city_name || "").toString().toLowerCase().includes(q));
    }, [sortedData, searchQuery]);

    const totalPages = Math.ceil(filteredData.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const currentData = filteredData.slice(startIndex, endIndex);

    const handlePageChange = (page) => {
        if (page >= 1 && page <= totalPages) {
            setCurrentPage(page);
        }
    };

    const handleItemsPerPageChange = (value) => {
        setItemsPerPage(Number(value));
        setCurrentPage(1);
    };

    useEffect(() => {
        if (!district || !stateData || !country) {
            navigate(location.pathname.replace("/urban-cities", ""));
            dispatch(setAlert({ message: "Missing state or country. Redirected to setup location.", type: "error", }));
        }
    }, [stateData, country, navigate, dispatch, location]);

    useEffect(() => {
        if (!API_URL || !district?.id) return;

        let isMounted = true;

        const fetchUrbanCities = async () => {
            try {
                setLoading(true);
                const res = await axios.get(`${API_URL}/geolocation/urban-cities/${district.id}?unique_id=${moduleUniqueId}&req_for=view`,
                    { headers: { ...authHeaderObj() }, }
                );

                if (!isMounted) return;
                const formatted = res.data.urban_cities.map((c) => ({
                    text: c.name,
                    value: c.id,
                    ...c,
                }));
                setUrbanCities(formatted);
            } catch (err) {
                console.error("❌ Error fetching urban cities:", err);
                dispatch(setAlert({ message: "Failed to load urban cities.", type: "error", }));
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        fetchUrbanCities();
        return () => {
            isMounted = false;
        };
    }, [district?.id]);

    const excludedForDistrict = excludedPoints.filter(e => e.districtId === district?.id);

    const excludedNotInIncluded = excludedForDistrict.filter(ex => {
        const isInExcel = excelData.some(e => (e.city_name || '').toString().toLowerCase() === (ex.city_name || '').toString().toLowerCase());
        const isInNear = nearPoints.some(n => (n.city_name || '').toString().toLowerCase() === (ex.city_name || '').toString().toLowerCase());
        return !isInExcel && !isInNear;
    });

    // Filter out excluded points that are already in urbanCities
    const finalExcludedPoints = excludedNotInIncluded.filter(ex => {
        const isInUrbanCities = urbanCities.some(uc =>
            (uc.name || '').toString().toLowerCase() === (ex.city_name || '').toString().toLowerCase() &&
            parseFloat(uc.lat) === parseFloat(ex.lat) &&
            parseFloat(uc.lng) === parseFloat(ex.lng)
        );
        return !isInUrbanCities;
    });

    const markers = [
        ...excelData.map((c, idx) => ({
            lat: +c.lat,
            lng: +c.lng,
            status: 'included',
            title: c.city_name,
            isSelected: selectedRow?.type === 'included' && selectedRow?.index === idx,
            info: {
                name: c.city_name,
                type: 'Included City',
                lat: c.lat,
                lng: c.lng
            },
            onClick: () => {
                setSelectedMarker({
                    name: c.city_name,
                    type: 'Included City',
                    lat: c.lat,
                    lng: c.lng,
                    status: 'included'
                });
                setSelectedRow({ type: 'included', index: idx, data: c });
            }
        })),
        ...urbanCities.map((c, idx) => ({
            lat: +c.lat,
            lng: +c.lng,
            status: 'saved',
            title: c.name,
            isSelected: selectedRow?.type === 'urban' && selectedRow?.index === idx,
            info: {
                name: c.name,
                type: 'Saved City',
                lat: c.lat,
                lng: c.lng
            },
            onClick: () => {
                setSelectedMarker({
                    name: c.name,
                    type: 'Saved City',
                    lat: c.lat,
                    lng: c.lng,
                    status: 'included'
                });
                setSelectedRow({ type: 'urban', index: idx, data: c });
            }
        })),
        ...nearPoints.map((c, idx) => ({
            lat: +c.lat,
            lng: +c.lng,
            status: 'near',
            title: c.city_name,
            distanceMeters: c.distanceMeters,
            isSelected: selectedRow?.type === 'outside' && selectedRow?.index === idx,
            info: {
                name: c.city_name,
                type: c.status === 'far' ? 'Far Point' : 'Nearby Point',
                lat: c.lat,
                lng: c.lng,
                distance: `~${c.distanceMeters}m from border`
            },
            onClick: () => {
                setSelectedMarker({
                    name: c.city_name,
                    type: c.status === 'far' ? 'Far Point' : 'Nearby Point',
                    lat: c.lat,
                    lng: c.lng,
                    distance: `~${c.distanceMeters}m from border`,
                    status: c.status
                });
                setSelectedRow({ type: 'outside', index: idx, data: c });
            }
        })),
        ...finalExcludedPoints.map((c, idx) => ({
            lat: +c.lat,
            lng: +c.lng,
            status: 'excluded',
            title: c.city_name,
            isSelected: selectedRow?.type === 'excluded' && selectedRow?.index === idx,
            info: {
                name: c.city_name,
                type: 'Excluded',
                lat: c.lat,
                lng: c.lng
            },
            onClick: () => {
                setSelectedMarker({
                    name: c.city_name,
                    type: 'Excluded',
                    lat: c.lat,
                    lng: c.lng,
                    status: 'excluded'
                });
                setSelectedRow({ type: 'excluded', index: idx, data: c });
            }
        }))
    ];

    const excludedFilteredData = useMemo(() => {
        let sortableData = [...finalExcludedPoints];

        if (excludedSortConfig.key) {
            sortableData.sort((a, b) => {
                const aVal = a[excludedSortConfig.key];
                const bVal = b[excludedSortConfig.key];

                if (aVal < bVal) {
                    return excludedSortConfig.direction === 'ascending' ? -1 : 1;
                }
                if (aVal > bVal) {
                    return excludedSortConfig.direction === 'ascending' ? 1 : -1;
                }
                return 0;
            });
        }

        if (!excludedSearchQuery || excludedSearchQuery.trim() === "") {
            return sortableData;
        }
        const q = excludedSearchQuery.toString().toLowerCase().trim();
        return sortableData.filter(r => (r.city_name || "").toString().toLowerCase().includes(q));

    }, [finalExcludedPoints, excludedSearchQuery, excludedSortConfig]);

    const excludedTotalPages = Math.ceil(excludedFilteredData.length / excludedItemsPerPage);
    const excludedStartIndex = (excludedCurrentPage - 1) * excludedItemsPerPage;
    const excludedEndIndex = Math.min(excludedStartIndex + excludedItemsPerPage, excludedFilteredData.length);
    const excludedCurrentData = excludedFilteredData.slice(excludedStartIndex, excludedEndIndex);

    const savedSortedData = useMemo(() => {
        let sortableData = [...urbanCities];
        if (savedSortConfig.key) {
            sortableData.sort((a, b) => {
                const aVal = a[savedSortConfig.key];
                const bVal = b[savedSortConfig.key];

                if (savedSortConfig.key === 'lat' || savedSortConfig.key === 'lng') {
                    if (parseFloat(aVal) < parseFloat(bVal)) return savedSortConfig.direction === 'ascending' ? -1 : 1;
                    if (parseFloat(aVal) > parseFloat(bVal)) return savedSortConfig.direction === 'ascending' ? 1 : -1;
                    return 0;
                }

                if (aVal < bVal) return savedSortConfig.direction === 'ascending' ? -1 : 1;
                if (aVal > bVal) return savedSortConfig.direction === 'ascending' ? 1 : -1;
                return 0;
            });
        }
        return sortableData;
    }, [urbanCities, savedSortConfig]);

    const savedFilteredData = useMemo(() => {
        if (!savedSearchQuery || savedSearchQuery.trim() === "") return savedSortedData;
        const q = savedSearchQuery.toString().toLowerCase().trim();
        return savedSortedData.filter(r => (r.name || "").toString().toLowerCase().includes(q));
    }, [savedSortedData, savedSearchQuery]);

    const savedTotalPages = Math.ceil(savedFilteredData.length / savedItemsPerPage);
    const savedStartIndex = (savedCurrentPage - 1) * savedItemsPerPage;
    const savedEndIndex = savedStartIndex + savedItemsPerPage;
    const savedCurrentData = savedFilteredData.slice(savedStartIndex, savedEndIndex);

    useEffect(() => {
        if (!API_URL || !district?.id) return;
        let isMounted = true;

        const fetchBoundary = async () => {
            try {
                const res = await axios.post(
                    `${API_URL}/geolocation/district?unique_id=${moduleUniqueId}&req_for=view`,
                    { district: district.name, state: stateData?.name, country: country?.name },
                    { headers: { ...authHeaderObj() } }
                );

                if (!isMounted) return;
                const geo = res.data?.district || res.data?.geometry || res.data?.boundary || null;
                if (geo && geo.geometry) {
                    setBoundaries([{ id: district.id, level: 'district', geometry: geo.geometry }]);
                    setBoundaryFetched(true);

                    if (geo.lat && geo.lng) {
                        setMapCenter({ lat: +geo.lat, lng: +geo.lng });
                    } else {
                        const computeCenterFromGeometry = (g) => {
                            if (!g || !g.coordinates) return null;
                            const { type, coordinates } = g;
                            const coords = [];
                            if (type === 'Polygon') {
                                coordinates[0].forEach(([lng, lat]) => coords.push({ lat: +lat, lng: +lng }));
                            } else if (type === 'MultiPolygon') {
                                coordinates.forEach((poly) => poly.forEach((ring) => ring.forEach(([lng, lat]) => coords.push({ lat: +lat, lng: +lng }))));
                            }
                            if (coords.length === 0) return null;
                            const avg = coords.reduce((acc, c) => ({ lat: acc.lat + c.lat, lng: acc.lng + c.lng }), { lat: 0, lng: 0 });
                            return { lat: avg.lat / coords.length, lng: avg.lng / coords.length };
                        };
                        const center = computeCenterFromGeometry(geo.geometry);
                        if (center) setMapCenter(center);
                    }
                } else {
                    setBoundaryFetched(true);
                }
            } catch (err) {
                console.error('Error fetching boundary for district:', err);
                setBoundaryFetched(true);
            }
        };

        fetchBoundary();
        return () => {
            isMounted = false;
        };
    }, [district?.id]);

    const fetchSavedUrbanCities = async () => {
        if (!API_URL || !district?.id) return;
        try {
            const res = await axios.get(`${API_URL}/geolocation/urban-cities/${district.id}?unique_id=${moduleUniqueId}&req_for=view`, { headers: { ...authHeaderObj() } });
            setUrbanCities(res.data.urban_cities || []);
        } catch (err) {
            console.error("❌ Error fetching saved urban cities:", err);
            dispatch(setAlert({ message: "Failed to load saved cities.", type: "error" }));
        }
    };

    const fetchExcludedCities = async () => {
        if (!API_URL) return;
        let isMounted = true;
        try {
            const res = await axios.get(`${API_URL}/geolocation/excluded-urban-cities?unique_id=${moduleUniqueId}&req_for=view`, { headers: { ...authHeaderObj() } });

            if (!isMounted) return;
            const excludedData = res.data?.excluded_cities || [];

            setExcludedPoints(prev => {
                const existing = prev.filter(e => e.districtId !== district?.id || e.fromApi !== true);

                // Add newly fetched data with proper districtId and fromApi flag
                const newData = excludedData.map(city => ({
                    city_id: city.id,
                    city_name: city.name || city.city_name,
                    lat: city.lat,
                    lng: city.lng,
                    status: 'excluded',
                    districtId: district?.id,
                    fromApi: true
                }));

                // Combine existing local exclusions with new API data, avoiding duplicates
                const combined = [...existing];
                newData.forEach(newItem => {
                    const exists = combined.some(item =>
                        (item.city_name || '').toString().toLowerCase() === (newItem.city_name || '').toString().toLowerCase()
                    );
                    if (!exists) combined.push(newItem);
                });
                return combined;
            });
        } catch (err) {
            console.error('Error fetching excluded cities:', err);
        }
    };

    useEffect(() => {
        fetchSavedUrbanCities();
        fetchExcludedCities();
    }, [district?.id]);

    useEffect(() => {
        if (currentPage > totalPages && totalPages > 0) {
            setCurrentPage(totalPages);
        }
    }, [filteredData.length, itemsPerPage]);

    useEffect(() => {
        if (excludedCurrentPage > excludedTotalPages && excludedTotalPages > 0) {
            setExcludedCurrentPage(excludedTotalPages);
        }
    }, [excludedFilteredData.length, excludedItemsPerPage]);

    useEffect(() => {
        if (savedCurrentPage > savedTotalPages && savedTotalPages > 0) {
            setSavedCurrentPage(savedTotalPages);
        }
    }, [district?.id]);

    const renderPagination = (currentPage, totalPages, handlePageChange) => {
        const pages = [];
        const maxVisiblePages = 5;

        let startPage = Math.max(1, currentPage - Math.floor(maxVisiblePages / 2));
        let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);

        if (endPage - startPage + 1 < maxVisiblePages) {
            startPage = Math.max(1, endPage - maxVisiblePages + 1);
        }

        for (let i = startPage; i <= endPage; i++) {
            pages.push(
                <Button
                    key={i}
                    onClick={() => handlePageChange(i)}
                    size="sm"
                    variant={currentPage === i ? "primary" : "ghost"}
                    className="min-w-10"
                >
                    {i}
                </Button>
            );
        }

        return pages;
    };

    return (
        <div className="space-y-6">
            <PageHeader
                title={district?.name || "Urban Cities"}
                subtitle={`Manage urban centers and city boundaries within ${district?.name || 'the selected district'}.`}
                icon={FaCity}
                showBackButton={true}
                onBackClick={() => navigate(location.pathname.replace("/urban-cities", "/active-districts"), {
                    state: { country, state: stateData },
                })}
                stats={[
                    { label: "Saved Cities", value: urbanCities.length, description: "In system" },
                    { label: "To Upload", value: excelData.length, description: "Included" },
                    { label: "Outside", value: nearPoints.length, description: "Review needed" },
                    { label: "Excluded", value: finalExcludedPoints.length, description: "Permanent" }
                ]}
            />

            <RenderIfPermission
                requiredUniqueId={moduleUniqueId}
                permission="edit"
                fallback={
                    <div className="card p-8 text-center">
                        <div className="w-20 h-20 rounded-xl bg-linear-to-br from-primary to-primary-end flex items-center justify-center mx-auto mb-4">
                            <FaBan className="text-white text-3xl" />
                        </div>
                        <h3 className="text-xl font-bold text-text-primary mb-2">Access Restricted</h3>
                        <p className="text-text-secondary mb-4">You don't have permission to manage urban cities.</p>
                    </div>
                }
            >
                <div className="space-y-6">
                    {/* 3-STEP QUICK GUIDE BANNER */}
                    <div className="bg-linear-to-r from-blue-50 via-indigo-50 to-emerald-50 border border-blue-200 rounded-2xl p-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                                <div className="flex items-start gap-2.5 bg-white/80 rounded-xl p-3 border border-blue-100">
                                    <span className="w-6 h-6 rounded-full bg-primary text-white text-xs font-bold flex items-center justify-center shrink-0">1</span>
                                    <div>
                                        <p className="text-xs font-bold text-slate-800">Add or Upload Cities</p>
                                        <p className="text-[11px] text-slate-600">Upload Excel (city_name, lat, lng) or add a single city below.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-2.5 bg-white/80 rounded-xl p-3 border border-indigo-100">
                                    <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">2</span>
                                    <div>
                                        <p className="text-xs font-bold text-slate-800">Verify on Map & Table</p>
                                        <p className="text-[11px] text-slate-600">Check "Included Cities" vs "Outside" points before saving.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-2.5 bg-white/80 rounded-xl p-3 border border-emerald-100">
                                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">3</span>
                                    <div>
                                        <p className="text-xs font-bold text-slate-800">Save to {district?.name || "District"}</p>
                                        <p className="text-[11px] text-slate-600">Click "Save Cities to District" to permanently save them.</p>
                                    </div>
                                </div>
                            </div>
                            {excelData.length > 0 && (
                                <div className="flex items-center gap-2 shrink-0">
                                    <Button
                                        onClick={handleBulkUpload}
                                        variant="success"
                                        leftIcon={<FaUpload className="mr-2" />}
                                    >
                                        Save {excelData.length} {excelData.length === 1 ? "City" : "Cities"} to District
                                    </Button>
                                    <IconButton
                                        onClick={clearAllCities}
                                        variant="danger"
                                        size="md"
                                        title="Clear pending cities"
                                    >
                                        <FaTrash />
                                    </IconButton>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* MAIN CONTENT GRID */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {/* LEFT COLUMN - UPLOAD, SINGLE CITY & MAP */}
                        <div className="md:col-span-2 xl:col-span-2 space-y-6">
                            {/* OPTION A & B SIDE BY SIDE */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <UploadCard
                                    boundaryFetched={boundaryFetched}
                                    handleFile={handleFile}
                                    excelData={excelData}
                                />
                                <SingleCityForm
                                    isAdding={isAdding}
                                    singleCity={singleCity}
                                    setSingleCity={setSingleCity}
                                    onAddCity={handleAddSingleCity}
                                    country={country}
                                    stateData={stateData}
                                    district={district}
                                />
                            </div>

                            {/* MAP SECTION */}
                            <MapSection
                                isLoaded={isLoaded}
                                boundaryFetched={boundaryFetched}
                                markers={markers}
                                boundaries={boundaries}
                                mapCenter={mapCenter}
                                excelData={excelData}
                                nearPoints={nearPoints}
                                excludedForDistrict={excludedForDistrict}
                                selectedMarker={selectedMarker}
                                setSelectedMarker={setSelectedMarker}
                            />
                        </div>

                        {/* RIGHT COLUMN - STATS & OUTSIDE POINTS */}
                        <div className="md:col-span-2 xl:col-span-1 space-y-6">
                            {/* STATISTICS */}
                            {excelData.length > 0 && (
                                <div className="card p-5">
                                    <div className="flex items-center gap-3 mb-4">
                                        <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-linear-to-br from-primary to-primary-end text-white">
                                            <FaChartLine className="w-5 h-5" />
                                        </div>
                                        <h3 className="font-bold text-text-primary">Statistics</h3>
                                    </div>
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between p-2 bg-primary/5 rounded-lg">
                                            <span className="text-sm text-text-secondary">Total Cities</span>
                                            <span className="font-bold text-primary">{excelData.length}</span>
                                        </div>
                                        <div className="flex items-center justify-between p-2 bg-green-50 rounded-lg">
                                            <span className="text-sm text-text-secondary">Unique Names</span>
                                            <span className="font-bold text-success">{new Set(excelData.map(c => c.city_name)).size}</span>
                                        </div>
                                        <div className="p-2 bg-amber-50 rounded-lg">
                                            <span className="text-sm text-text-secondary block mb-1">Latitude Range</span>
                                            <span className="font-bold text-amber-600 text-sm">
                                                {Math.min(...excelData.map(c => parseFloat(c.lat))).toFixed(2)}° - {Math.max(...excelData.map(c => parseFloat(c.lat))).toFixed(2)}°
                                            </span>
                                        </div>
                                        <div className="p-2 bg-red-50 rounded-lg">
                                            <span className="text-sm text-text-secondary block mb-1">Longitude Range</span>
                                            <span className="font-bold text-danger text-sm">
                                                {Math.min(...excelData.map(c => parseFloat(c.lng))).toFixed(2)}° - {Math.max(...excelData.map(c => parseFloat(c.lng))).toFixed(2)}°
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* OUTSIDE BOUNDARY POINTS */}
                            <OutsideBoundaryPoints
                                nearPoints={nearPoints}
                                selectedRow={selectedRow}
                                onPointClick={(p, i) => {
                                    setSelectedMarker({
                                        name: p.city_name,
                                        type: p.status === 'far' ? 'Far Point' : 'Nearby Point',
                                        lat: p.lat,
                                        lng: p.lng,
                                        distance: `~${p.distanceMeters}m from border`,
                                        status: p.status
                                    });
                                    setSelectedRow({ type: 'outside', index: i, data: p });
                                }}
                                onIncludeNear={handleIncludeNear}
                                onExcludeCity={handleExcludeCity}
                            />
                        </div>
                    </div>

                    {/* TAB NAVIGATION FOR DATA VIEWS */}
                    <div className="card overflow-hidden">
                        {/* TABS */}
                        <div className="flex border-b border-border overflow-x-auto">
                            <button
                                className={`px-6 py-3 font-medium text-sm whitespace-nowrap transition-colors ${activeTab === 'included' ? 'text-primary border-b-2 border-primary' : 'text-text-secondary hover:text-text-primary'}`}
                                onClick={() => setActiveTab('included')}
                            >
                                Included Cities ({excelData.length})
                            </button>
                            <button
                                className={`px-6 py-3 font-medium text-sm whitespace-nowrap transition-colors ${activeTab === 'saved' ? 'text-primary border-b-2 border-primary' : 'text-text-secondary hover:text-text-primary'}`}
                                onClick={() => setActiveTab('saved')}
                            >
                                Saved Cities ({urbanCities.length})
                            </button>
                            <button
                                className={`px-6 py-3 font-medium text-sm whitespace-nowrap transition-colors ${activeTab === 'excluded' ? 'text-primary border-b-2 border-primary' : 'text-text-secondary hover:text-text-primary'}`}
                                onClick={() => setActiveTab('excluded')}
                            >
                                Excluded Points ({finalExcludedPoints.length})
                            </button>
                        </div>

                        {/* TAB CONTENT */}
                        <div className="p-5">
                            {activeTab === 'included' ? (
                                <>
                                    <IncludedCitiesTable
                                        currentData={currentData}
                                        sortConfig={sortConfig}
                                        searchQuery={searchQuery}
                                        currentPage={currentPage}
                                        totalPages={totalPages}
                                        itemsPerPage={itemsPerPage}
                                        filteredData={filteredData}
                                        startIndex={startIndex}
                                        selectedRow={selectedRow}
                                        onSort={requestSort}
                                        onSearchChange={(v) => { setSearchQuery(v); setCurrentPage(1); }}
                                        onPageChange={handlePageChange}
                                        onItemsPerPageChange={handleItemsPerPageChange}
                                        onRowClick={(row, idx) => {
                                            setSelectedMarker({
                                                name: row.city_name,
                                                type: 'Included City',
                                                lat: row.lat,
                                                lng: row.lng,
                                                status: 'included'
                                            });
                                            setSelectedRow({ type: 'included', index: idx, data: row });
                                        }}
                                        onExclude={handleExcludeRow}
                                        onDelete={handleRemoveRow}
                                        getSortIcon={getSortIcon}
                                        renderPagination={renderPagination}
                                        itemsPerPageOptions={itemsPerPageOptions}
                                    />

                                    {/* ACTION BUTTONS */}
                                    <div className="mt-6 pt-4 border-t border-border">
                                        <div className="flex gap-3">
                                            <Button
                                                onClick={handleBulkUpload}
                                                disabled={excelData.length === 0}
                                                className="flex-1"
                                                variant="success"
                                                leftIcon={<FaUpload className="mr-2" />}
                                            >
                                                Save {excelData.length} {excelData.length === 1 ? "City" : "Cities"} to District
                                            </Button>
                                            <IconButton
                                                onClick={clearAllCities}
                                                disabled={excelData.length === 0}
                                                variant="danger"
                                                size="md"
                                                title="Clear all cities"
                                            >
                                                <FaTrash />
                                            </IconButton>
                                        </div>
                                    </div>
                                </>
                            ) : activeTab === 'saved' ? (
                                <SavedCities
                                    currentData={savedCurrentData}
                                    sortConfig={savedSortConfig}
                                    searchQuery={savedSearchQuery}
                                    currentPage={savedCurrentPage}
                                    totalPages={savedTotalPages}
                                    itemsPerPage={savedItemsPerPage}
                                    filteredData={savedFilteredData}
                                    startIndex={savedStartIndex}
                                    selectedRow={selectedRow}
                                    onSort={requestSavedSort}
                                    onSearchChange={(v) => { setSavedSearchQuery(v); setSavedCurrentPage(1); }}
                                    onPageChange={setSavedCurrentPage}
                                    onItemsPerPageChange={(val) => { setSavedItemsPerPage(val); setSavedCurrentPage(1); }}
                                    onRowClick={(row, idx) => {
                                        navigate(location.pathname.replace("/urban-cities", "/rural-cities"), {
                                            state: {
                                                country,
                                                state: stateData,
                                                district,
                                                urbanCity: row
                                            }
                                        });
                                    }}
                                    onExclude={handleExcludeFromSaved}
                                    getSortIcon={getSavedSortIcon}
                                    renderPagination={renderPagination}
                                    rowType="urban"
                                    itemsPerPageOptions={savedItemsPerPageOptions}
                                />
                            ) : (
                                <ExcludedPointsList
                                    excludedCurrentData={excludedCurrentData}
                                    excludedFilteredData={excludedFilteredData}
                                    excludedCurrentPage={excludedCurrentPage}
                                    excludedTotalPages={excludedTotalPages}
                                    excludedSearchQuery={excludedSearchQuery}
                                    excludedItemsPerPage={excludedItemsPerPage}
                                    selectedRow={selectedRow}
                                    onSearchChange={(v) => {
                                        setExcludedSearchQuery(v);
                                        setExcludedCurrentPage(1);
                                    }}
                                    onPageChange={setExcludedCurrentPage}
                                    onItemsPerPageChange={(val) => {
                                        setExcludedItemsPerPage(val);
                                        setExcludedCurrentPage(1);
                                    }}
                                    onPointClick={(p, idx) => {
                                        setSelectedMarker({
                                            name: p.city_name,
                                            type: 'Excluded',
                                            lat: p.lat,
                                            lng: p.lng,
                                            status: 'excluded'
                                        });
                                        setSelectedRow({ type: 'excluded', index: idx, data: p });
                                    }}
                                    onIncludeFromExcluded={handleIncludeFromExcluded}
                                    onRemoveExcluded={handleRemoveExcluded}
                                    renderPagination={renderPagination}
                                    excludedItemsPerPageOptions={excludedItemsPerPageOptions}
                                    excludedForDistrict={finalExcludedPoints}
                                    onSort={requestExcludedSort}
                                    getSortIcon={getExcludedSortIcon}
                                />
                            )}
                        </div>
                    </div>

                    {/* Confirmation Popup */}
                    <ConfirmationPopup
                        isOpen={confirmationPopup.isOpen}
                        title={confirmationPopup.title}
                        message={confirmationPopup.message}
                        mode={confirmationPopup.mode}
                        variant={confirmationPopup.variant}
                        confirmText={confirmationPopup.confirmText || "Confirm"}
                        otpMessage={confirmationPopup.otpMessage}
                        onConfirm={confirmationPopup.onConfirm}
                        onCancel={() => setConfirmationPopup(prev => ({ ...prev, isOpen: false }))}
                        isLoading={loading}
                    />
                </div>
            </RenderIfPermission>

            {/* ✅ Saved Urban Cities View (show only when user doesn't have edit but has view) */}
            {!hasEditPermission && hasViewPermission && (
                <div className="space-y-6">
                    {/* Header */}
                    <div className="card p-5">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-linear-to-br from-primary to-primary-end text-white">
                                <FaCity className="w-6 h-6" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-bold text-text-primary">{district?.name}</h2>
                                <p className="text-text-secondary">Viewing saved urban cities</p>
                            </div>
                        </div>
                    </div>

                    {/* SAVED CITIES GRID */}
                    <div className="card p-5">
                        <SavedCities
                            currentData={savedCurrentData}
                            sortConfig={savedSortConfig}
                            searchQuery={savedSearchQuery}
                            currentPage={savedCurrentPage}
                            totalPages={savedTotalPages}
                            itemsPerPage={savedItemsPerPage}
                            filteredData={savedFilteredData}
                            startIndex={savedStartIndex}
                            selectedRow={selectedRow}
                            onSort={requestSavedSort}
                            onSearchChange={(v) => { setSavedSearchQuery(v); setSavedCurrentPage(1); }}
                            onPageChange={setSavedCurrentPage}
                            onItemsPerPageChange={(val) => { setSavedItemsPerPage(val); setSavedCurrentPage(1); }}
                            onRowClick={(row, idx) => {
                                setSelectedRow({ type: 'urban', index: idx, data: row });
                            }}
                            onExclude={() => { }}
                            getSortIcon={getSavedSortIcon}
                            renderPagination={renderPagination}
                            rowType="urban"
                            itemsPerPageOptions={savedItemsPerPageOptions}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}