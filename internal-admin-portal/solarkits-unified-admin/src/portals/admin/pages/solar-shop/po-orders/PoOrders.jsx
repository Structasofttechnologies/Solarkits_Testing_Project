import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import ReactCountryFlag from "react-country-flag";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";
import {
  FaFileInvoiceDollar,
  FaGlobe,
  FaMapMarkerAlt,
  FaClipboardList,
  FaEdit,
  FaUsers,
  FaCheckCircle,
  FaClock,
  FaTimesCircle,
  FaSearch,
  FaEye,
  FaTruck,
  FaMoneyBillWave,
  FaTimes,
  FaTruckMoving,
  FaExclamationTriangle,
  FaUniversity,
  FaUndoAlt,
  FaBan,
  FaShoppingCart,
  FaExternalLinkAlt,
  FaRoute
} from "react-icons/fa";
import { loadGoogleMaps } from "../../../components/LoadGoogleMaps";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import CustomTable from "@/components/CustomTable";
import Loader from "@/components/Loader";
import { authHeaderObj } from "@/app/authHeader";
import Product8StageJourneyModal from "../../../../accounts/components/Product8StageJourneyModal";

const API_URL = import.meta.env.VITE_API_URL;

const STATUS_BADGES = {
  DRAFT: { label: "Draft", bg: "#f1f5f9", text: "#475569", border: "#cbd5e1" },
  SUBMITTED: { label: "Submitted", bg: "#eff6ff", text: "#1d4ed8", border: "#93c5fd" },
  PENDING_APPROVAL: { label: "Pending Approval", bg: "#fffbeb", text: "#b45309", border: "#fde68a" },
  CHANGES_REQUESTED: { label: "Changes Requested", bg: "#fff7ed", text: "#c2410c", border: "#fdba74" },
  APPROVED: { label: "Approved (Awaiting Payment)", bg: "#f0fdf4", text: "#15803d", border: "#86efac" },
  REJECTED: { label: "Rejected", bg: "#fef2f2", text: "#b91c1c", border: "#fca5a5" },
  AWAITING_PAYMENT: { label: "Awaiting Payment", bg: "#eef2ff", text: "#4338ca", border: "#c7d2fe" },
  PARTIALLY_PAID: { label: "Partially Paid", bg: "#f0fdfa", text: "#0f766e", border: "#99f6e4" },
  PAID: { label: "1. Confirmed (Paid)", bg: "#ecfdf5", text: "#047857", border: "#a7f3d0" },
  CONFIRMED: { label: "1. Confirmed", bg: "#ecfdf5", text: "#047857", border: "#a7f3d0" },
  STOCK_ALLOCATED: { label: "2. Processing", bg: "#ecfeff", text: "#0e7490", border: "#a5f3fc" },
  PROCESSING: { label: "2. Processing", bg: "#ecfeff", text: "#0e7490", border: "#a5f3fc" },
  VEHICLE_ASSIGNED: { label: "3. Vehicle Assigned", bg: "#eef2ff", text: "#4338ca", border: "#c7d2fe" },
  READY_FOR_DISPATCH: { label: "4. Ready for Dispatch", bg: "#fffbeb", text: "#b45309", border: "#fde68a" },
  PARTIALLY_DISPATCHED: { label: "5. Dispatched", bg: "#f3e8ff", text: "#7e22ce", border: "#d8b4fe" },
  DISPATCHED: { label: "5. Dispatched", bg: "#f3e8ff", text: "#7e22ce", border: "#d8b4fe" },
  IN_TRANSIT: { label: "6. In Transit", bg: "#fff7ed", text: "#c2410c", border: "#fdba74" },
  REACHED_DESTINATION: { label: "7. Reached Dest.", bg: "#f0fdfa", text: "#0f766e", border: "#99f6e4" },
  DELIVERED: { label: "8. Delivered", bg: "#f0fdf4", text: "#15803d", border: "#86efac" },
  COMPLETED: { label: "8. Settled & Completed", bg: "#f0fdf4", text: "#15803d", border: "#86efac" },
  CANCELLED: { label: "Cancelled", bg: "#fff1f2", text: "#be123c", border: "#fecdd3" },
};

function getStageBadgeText(status) {
  const norm = String(status || "SUBMITTED").toUpperCase();
  const map = {
    CONFIRMED: "Stage 1/8",
    PAID: "Stage 1/8",
    APPROVED: "Stage 1/8",
    SUBMITTED: "Stage 1/8",
    PROCESSING: "Stage 2/8",
    STOCK_ALLOCATED: "Stage 2/8",
    VEHICLE_ASSIGNED: "Stage 3/8",
    READY_FOR_DISPATCH: "Stage 4/8",
    PARTIALLY_DISPATCHED: "Stage 5/8",
    DISPATCHED: "Stage 5/8",
    IN_TRANSIT: "Stage 6/8",
    REACHED_DESTINATION: "Stage 7/8",
    DELIVERED: "Stage 8/8 ✓",
    COMPLETED: "Stage 8/8 ✓",
  };
  return map[norm] || "Stage 1/8";
}

function formatAmendLocSummary(loc = {}) {
  return [
    loc?.address,
    loc?.district_name || loc?.city,
    loc?.state_name,
    loc?.pincode,
  ]
    .filter(Boolean)
    .join(", ");
}

function formatSiteTypeLabel(siteType) {
  if (siteType === "epc_warehouse") return "EPC Warehouse";
  if (siteType === "other") return "Other Site";
  return "Project Site";
}

function AmendmentLocationMapModal({ amendment, initialFocus = "both", onClose }) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const overlaysRef = useRef([]);
  const [focusMode, setFocusMode] = useState(initialFocus || "both"); // 'both' | 'original' | 'proposed'
  const [loading, setLoading] = useState(true);
  const [fallbackEmbed, setFallbackEmbed] = useState(false);
  const [distanceKm, setDistanceKm] = useState(null);
  const [geoCoords, setGeoCoords] = useState({ orig: null, prop: null });

  const orig = amendment?.original_location_snapshot || {};
  const prop = amendment?.proposed_location || {};

  const origSummary = formatAmendLocSummary(orig) || orig.state_name || "India";
  const propSummary = formatAmendLocSummary(prop) || prop.state_name || "India";

  const origGeoPrimary = [orig.address, orig.district_name || orig.city, orig.state_name, orig.pincode, "India"].filter(Boolean).join(", ");
  const origGeoFallback = [orig.district_name || orig.city, orig.state_name, orig.pincode, "India"].filter(Boolean).join(", ");
  const propGeoPrimary = [prop.address, prop.district_name || prop.city, prop.state_name, prop.pincode, "India"].filter(Boolean).join(", ");
  const propGeoFallback = [prop.district_name || prop.city, prop.state_name, prop.pincode, "India"].filter(Boolean).join(", ");

  useEffect(() => {
    setFocusMode(initialFocus || "both");
  }, [initialFocus, amendment?._id]);

  useEffect(() => {
    if (!amendment) return;
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      setFallbackEmbed(true);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setFallbackEmbed(false);

    const geocodeAddr = (geocoder, primary, fallback) =>
      new Promise((resolve) => {
        const tryQuery = (q, nextFallback) => {
          if (!q) {
            resolve(null);
            return;
          }
          geocoder.geocode({ address: q, componentRestrictions: { country: "IN" } }, (results, status) => {
            if (status === "OK" && results?.[0]?.geometry?.location) {
              const loc = results[0].geometry.location;
              resolve({ lat: loc.lat(), lng: loc.lng(), formatted: results[0].formatted_address });
            } else if (nextFallback && nextFallback !== q) {
              tryQuery(nextFallback, null);
            } else {
              resolve(null);
            }
          });
        };
        tryQuery(primary, fallback);
      });

    loadGoogleMaps(apiKey)
      .then(async (gmaps) => {
        if (cancelled) return;
        const geocoder = new gmaps.Geocoder();
        const [origPt, propPt] = await Promise.all([
          orig.lat && orig.lng
            ? Promise.resolve({ lat: Number(orig.lat), lng: Number(orig.lng) })
            : geocodeAddr(geocoder, origGeoPrimary, origGeoFallback),
          prop.lat && prop.lng
            ? Promise.resolve({ lat: Number(prop.lat), lng: Number(prop.lng) })
            : geocodeAddr(geocoder, propGeoPrimary, propGeoFallback),
        ]);
        if (cancelled) return;

        if (!origPt && !propPt) {
          setFallbackEmbed(true);
          setLoading(false);
          return;
        }

        setGeoCoords({ orig: origPt, prop: propPt });
        if (origPt && propPt && gmaps.geometry?.spherical?.computeDistanceBetween) {
          const meters = gmaps.geometry.spherical.computeDistanceBetween(
            new gmaps.LatLng(origPt.lat, origPt.lng),
            new gmaps.LatLng(propPt.lat, propPt.lng)
          );
          setDistanceKm(Math.round((meters / 1000) * 10) / 10);
        } else {
          setDistanceKm(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackEmbed(true);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [amendment?._id, origGeoPrimary, origGeoFallback, propGeoPrimary, propGeoFallback]);

  useEffect(() => {
    if (loading || fallbackEmbed || !mapRef.current || !window.google?.maps) return;
    const gmaps = window.google.maps;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapRef.current, {
        center: { lat: 22.3072, lng: 73.1812 },
        zoom: 5,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
      });
    }
    const map = mapInstanceRef.current;

    overlaysRef.current.forEach((o) => o.setMap?.(null));
    overlaysRef.current = [];

    const makePinIcon = (bg, label) => {
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='36' height='48' viewBox='0 0 36 48'><path d='M18 0C8.1 0 0 8.1 0 18c0 13.5 18 30 18 30s18-16.5 18-30C36 8.1 27.9 0 18 0z' fill='${bg}' stroke='#fff' stroke-width='2'/><circle cx='18' cy='17' r='10' fill='#fff'/><text x='18' y='21' font-size='11' font-family='sans-serif' font-weight='900' fill='${bg}' text-anchor='middle'>${label}</text></svg>`;
      return {
        url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
        scaledSize: new gmaps.Size(34, 45),
        anchor: new gmaps.Point(17, 45),
      };
    };

    const bounds = new gmaps.LatLngBounds();
    const showOrig = (focusMode === "both" || focusMode === "original") && geoCoords.orig;
    const showProp = (focusMode === "both" || focusMode === "proposed") && geoCoords.prop;

    if (showOrig) {
      const markerA = new gmaps.Marker({
        position: geoCoords.orig,
        map,
        icon: makePinIcon("#334155", "A"),
        title: `Original: ${origSummary}`,
      });
      const infoA = new gmaps.InfoWindow({
        content: `<div style="font-size:12px;color:#0f172a;max-width:220px;"><strong>A • Original Locked Location</strong><br/><span style="color:#475569">${origSummary}</span></div>`,
      });
      markerA.addListener("click", () => infoA.open(map, markerA));
      if (focusMode === "original") infoA.open(map, markerA);
      overlaysRef.current.push(markerA);
      bounds.extend(geoCoords.orig);
    }

    if (showProp) {
      const markerB = new gmaps.Marker({
        position: geoCoords.prop,
        map,
        icon: makePinIcon("#d97706", "B"),
        title: `Proposed: ${propSummary}`,
      });
      const infoB = new gmaps.InfoWindow({
        content: `<div style="font-size:12px;color:#0f172a;max-width:220px;"><strong>B • Proposed New Location</strong><br/><span style="color:#b45309">${propSummary}</span></div>`,
      });
      markerB.addListener("click", () => infoB.open(map, markerB));
      if (focusMode === "proposed") infoB.open(map, markerB);
      overlaysRef.current.push(markerB);
      bounds.extend(geoCoords.prop);
    }

    if (showOrig && showProp) {
      const routeLine = new gmaps.Polyline({
        path: [geoCoords.orig, geoCoords.prop],
        geodesic: true,
        strokeColor: "#d97706",
        strokeOpacity: 0.85,
        strokeWeight: 3,
        map,
      });
      overlaysRef.current.push(routeLine);
    }

    if (!bounds.isEmpty()) {
      if (showOrig && showProp) {
        map.fitBounds(bounds, 60);
      } else {
        map.setCenter(showOrig ? geoCoords.orig : geoCoords.prop);
        map.setZoom(11);
      }
    }
  }, [loading, fallbackEmbed, focusMode, geoCoords, origSummary, propSummary]);

  if (!amendment) return null;

  const googleDirectionsUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origGeoPrimary || origSummary)}&destination=${encodeURIComponent(propGeoPrimary || propSummary)}`;
  const activeEmbedQuery = focusMode === "original" ? (origGeoPrimary || origSummary) : (propGeoPrimary || propSummary);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-text-primary flex items-center gap-2">
              <FaMapMarkerAlt className="text-amber-500" />
              Location Comparison Map — {amendment.amendment_number || amendment.po_number}
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Compare Original Locked Location (Pin A) vs Proposed New Location (Pin B)
              {distanceKm != null ? ` • Straight-line shift: ~${distanceKm} km` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <a
              href={googleDirectionsUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <FaRoute size={11} />
              <span>Directions in Google Maps</span>
              <FaExternalLinkAlt size={10} />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary cursor-pointer"
            >
              <FaTimes size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-border bg-bg p-1 gap-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setFocusMode("both")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${focusMode === "both" ? "bg-primary text-white" : "text-text-secondary hover:bg-surface-hover"}`}
              >
                Compare Both (A → B)
              </button>
              <button
                type="button"
                onClick={() => setFocusMode("original")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${focusMode === "original" ? "bg-slate-700 text-white" : "text-text-secondary hover:bg-surface-hover"}`}
              >
                Pin A: Original
              </button>
              <button
                type="button"
                onClick={() => setFocusMode("proposed")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${focusMode === "proposed" ? "bg-amber-600 text-white" : "text-text-secondary hover:bg-surface-hover"}`}
              >
                Pin B: Proposed
              </button>
            </div>
            {distanceKm != null && (
              <span className="px-2.5 py-1 rounded-full text-xs font-black bg-amber-500/15 text-amber-700 border border-amber-500/30">
                Approx. Distance: {distanceKm} km
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-bg border border-border">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase text-slate-600">Pin A • Original Locked Location</div>
                {orig.site_type && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold">
                    {formatSiteTypeLabel(orig.site_type)}
                  </span>
                )}
              </div>
              <div className="font-bold text-text-primary mt-0.5">
                {[orig.district_name || orig.city, orig.state_name, orig.pincode].filter(Boolean).join(", ") || "—"}
              </div>
              {orig.address && <div className="text-[11px] text-text-secondary">{orig.address}</div>}
            </div>
            <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-300">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase text-amber-700">Pin B • Proposed Location</div>
                {prop.site_type && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                    {formatSiteTypeLabel(prop.site_type)}
                  </span>
                )}
              </div>
              <div className="font-bold text-text-primary mt-0.5">
                {[prop.district_name || prop.city, prop.state_name, prop.pincode].filter(Boolean).join(", ") || "—"}
              </div>
              {prop.address && <div className="text-[11px] text-text-secondary">{prop.address}</div>}
            </div>
          </div>

          <div className="w-full h-[360px] rounded-2xl border border-border overflow-hidden bg-bg relative">
            {loading ? (
              <div className="w-full h-full flex items-center justify-center text-xs font-bold text-text-muted">
                Loading map view...
              </div>
            ) : fallbackEmbed ? (
              focusMode === "both" ? (
                <div className="grid grid-cols-1 md:grid-cols-2 w-full h-full divide-y md:divide-y-0 md:divide-x divide-border">
                  <div className="relative h-full">
                    <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded bg-slate-800/90 text-white text-[10px] font-bold">
                      Pin A: Original
                    </span>
                    <iframe
                      title="Original Location Map"
                      className="w-full h-full border-0"
                      loading="lazy"
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(origGeoPrimary || origSummary)}&output=embed`}
                    />
                  </div>
                  <div className="relative h-full">
                    <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded bg-amber-600/90 text-white text-[10px] font-bold">
                      Pin B: Proposed
                    </span>
                    <iframe
                      title="Proposed Location Map"
                      className="w-full h-full border-0"
                      loading="lazy"
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(propGeoPrimary || propSummary)}&output=embed`}
                    />
                  </div>
                </div>
              ) : (
                <iframe
                  title="Amendment Location Map"
                  className="w-full h-full border-0"
                  loading="lazy"
                  src={`https://maps.google.com/maps?q=${encodeURIComponent(activeEmbedQuery)}&output=embed`}
                />
              )
            ) : (
              <div ref={mapRef} className="w-full h-full" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const norm = String(status || "SUBMITTED").toUpperCase();
  const cfg = STATUS_BADGES[norm] || { label: norm, bg: "#eff6ff", text: "#1d4ed8", border: "#93c5fd" };
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black whitespace-nowrap shadow-2xs"
      style={{ backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: cfg.text }} />
      {cfg.label}
    </span>
  );
}

export default function PoOrders({ moduleUniqueId }) {
  const { countryName } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const token = useSelector((state) => state.auth.token);

  // Tab State ("franchisee_po" | "refund_requests")
  const [activeTab, setActiveTab] = useState("franchisee_po");

  // Franchisee PO Orders State
  const [fpoOrders, setFpoOrders] = useState([]);
  const [fpoLoading, setFpoLoading] = useState(false);
  const [fpoSearch, setFpoSearch] = useState("");
  const [fpoStatusFilter, setFpoStatusFilter] = useState("");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [verifyingEpcReceipt, setVerifyingEpcReceipt] = useState(null); // { poId, epcBuyerId, action }
  const [journeyOrder, setJourneyOrder] = useState(null);
  const [journeyProduct, setJourneyProduct] = useState(null);

  // Payment Confirmation Modal State
  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  // PO Token Refund Requests State
  const [refundRequests, setRefundRequests] = useState([]);

  // Plan B v2: PO Delivery Amendments & Loose Address Changes State
  const [amendmentsList, setAmendmentsList] = useState([]);
  const [addressChangesList, setAddressChangesList] = useState([]);
  const [amendLoading, setAmendLoading] = useState(false);
  const [amendFreightDraft, setAmendFreightDraft] = useState({});
  const [amendNotesDraft, setAmendNotesDraft] = useState({});
  const [amendReviewingId, setAmendReviewingId] = useState(null);
  const [inlineAmendPo, setInlineAmendPo] = useState(null);
  const [amendmentMapModal, setAmendmentMapModal] = useState(null);
  const [refundLoading, setRefundLoading] = useState(false);
  const [refundSearch, setRefundSearch] = useState("");
  const [refundStatusFilter, setRefundStatusFilter] = useState("");
  const [selectedRefundApprove, setSelectedRefundApprove] = useState(null);
  const [selectedRefundReject, setSelectedRefundReject] = useState(null);
  const [viewingRefund, setViewingRefund] = useState(null);
  const [approveForm, setApproveForm] = useState({
    payment_method: "RTGS",
    payment_reference: "",
    approval_notes: "",
  });
  const [rejectReasonInput, setRejectReasonInput] = useState("");

  // Active Countries State
  const [activeCountries, setActiveCountries] = useState([]);

  // ── Fetch Franchisee PO Orders ─────────────────────────────────────────────
  const fetchFpoOrders = useCallback(async () => {
    setFpoLoading(true);
    try {
      const res = await axios.get(
        `${API_URL}/franchisee/po/list?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=view`,
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        setFpoOrders(res.data.data || []);
      }
    } catch (err) {
      console.error("Error fetching Franchisee PO orders:", err);
    } finally {
      setFpoLoading(false);
    }
  }, [moduleUniqueId]);

  // ── Fetch PO Refund Requests ──────────────────────────────────────────────
  const fetchRefundRequests = useCallback(async () => {
    setRefundLoading(true);
    try {
      const res = await axios.get(
        `${API_URL}/franchisee/po/refund-requests?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=view`,
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        const payload = res.data.data;
        const list = Array.isArray(payload) ? payload : (payload?.requests || []);
        setRefundRequests(list);
      }
    } catch (err) {
      console.error("Error fetching PO refund requests:", err);
    } finally {
      setRefundLoading(false);
    }
  }, [moduleUniqueId]);

  const fetchDeliveryAmendments = useCallback(async () => {
    setAmendLoading(true);
    try {
      const [amdRes, addrRes] = await Promise.all([
        axios.get(`${API_URL}/quote-settings/delivery-amendments?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=view`, { headers: authHeaderObj() }).catch(() => null),
        axios.get(`${API_URL}/quote-settings/address-change-requests?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=view`, { headers: authHeaderObj() }).catch(() => null),
      ]);
      if (amdRes?.data?.success) setAmendmentsList(amdRes.data.data || []);
      if (addrRes?.data?.success) setAddressChangesList(addrRes.data.data || []);
    } finally {
      setAmendLoading(false);
    }
  }, [moduleUniqueId]);

  // ── Fetch Active Countries ────────────────────────────────────────────────
  const fetchActiveCountries = useCallback(async () => {
    try {
      const countriesRes = await axios.get(
        `${API_URL}/geolocation/active-countries?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=view`,
        { headers: authHeaderObj() }
      );
      const activeCountriesList = countriesRes.data?.countries || [];
      setActiveCountries(activeCountriesList);

      if (activeCountriesList.length > 0) {
        const activeCountriesNames = activeCountriesList.map((c) => c.name.toLowerCase());
        if (!countryName) {
          const storedCountry = localStorage.getItem("selected_country_solar-shop");
          const defaultCountry = (storedCountry && activeCountriesNames.includes(storedCountry.toLowerCase()))
            ? storedCountry.toLowerCase()
            : activeCountriesList[0].name.toLowerCase();

          navigate(`/admin-panel/solar-shop/${defaultCountry}/po-orders`, { replace: true });
        }
      }
    } catch (error) {
      console.error("Error fetching active countries:", error);
    }
  }, [moduleUniqueId, countryName, navigate]);

  useEffect(() => {
    if (token) {
      fetchFpoOrders();
      fetchActiveCountries();
      fetchRefundRequests();
      fetchDeliveryAmendments();
    }
  }, [token, countryName, fetchFpoOrders, fetchActiveCountries, fetchRefundRequests, fetchDeliveryAmendments]);

  useSmartAutoRefresh(["orders", "quotes", "accounts", "warehouses", "notifications"], () => {
    if (token) {
      fetchFpoOrders();
      fetchRefundRequests();
      fetchDeliveryAmendments();
    }
  });

  // Current Country
  const currentCountry = activeCountries.find(
    (c) => c.name.toLowerCase() === countryName?.toLowerCase()
  );

  // ── Refund Action Handlers ─────────────────────────────────────────────────
  const handleApproveRefund = async (e) => {
    e.preventDefault();
    if (!selectedRefundApprove) return;
    if (!approveForm.payment_reference) {
      dispatch(setAlert({ type: "warning", message: "Please enter Bank UTR / Payment Reference" }));
      return;
    }
    setActionLoading(true);
    try {
      const res = await axios.post(
        `${API_URL}/franchisee/po/refund-requests/${selectedRefundApprove._id}/approve?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        {
          payment_method: approveForm.payment_method,
          payment_reference: approveForm.payment_reference,
          approval_notes: approveForm.approval_notes,
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: res.data.message || "Refund request approved & settled successfully!" }));
        setSelectedRefundApprove(null);
        setApproveForm({ payment_method: "RTGS", payment_reference: "", approval_notes: "" });
        fetchRefundRequests();
        fetchFpoOrders();
        window.dispatchEvent(new Event('sidebar-counts-refresh'));
        window.dispatchEvent(new Event('pipeline-status-refresh'));
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to approve refund." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectRefund = async (e) => {
    e.preventDefault();
    if (!selectedRefundReject) return;
    if (!rejectReasonInput.trim()) {
      dispatch(setAlert({ type: "warning", message: "Please enter a mandatory rejection reason" }));
      return;
    }
    setActionLoading(true);
    try {
      const res = await axios.post(
        `${API_URL}/franchisee/po/refund-requests/${selectedRefundReject._id}/reject?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { rejection_reason: rejectReasonInput.trim() },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Refund request rejected successfully." }));
        setSelectedRefundReject(null);
        setRejectReasonInput("");
        fetchRefundRequests();
        fetchFpoOrders();
        window.dispatchEvent(new Event('sidebar-counts-refresh'));
        window.dispatchEvent(new Event('pipeline-status-refresh'));
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to reject refund." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleSettlePoExpiry = async (orderId) => {
    const note = window.prompt("Enter optional expiry settlement note for this PO:", "Settled & Expired by Admin");
    if (note === null) return;
    setActionLoading(true);
    try {
      const res = await axios.post(
        `${API_URL}/franchisee/po/${orderId}/settle-expiry?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { note },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "PO marked as expired and token penalty settled successfully!" }));
        setSelectedOrder(null);
        fetchFpoOrders();
        fetchRefundRequests();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to settle PO expiry." }));
    } finally {
      setActionLoading(false);
    }
  };

  // ── Workflow Action Handlers ───────────────────────────────────────────────
  const handleApprovePo = async (orderId) => {
    setActionLoading(true);
    try {
      const res = await axios.put(
        `${API_URL}/franchisee/po/approve?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { po_id: orderId, auto_advance: true },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Purchase Order approved successfully!" }));
        setSelectedOrder(null);
        fetchFpoOrders();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to approve PO." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectPo = async (orderId) => {
    const reason = prompt("Enter reason for rejection:");
    if (!reason) return;
    setActionLoading(true);
    try {
      const res = await axios.put(
        `${API_URL}/franchisee/po/reject?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { po_id: orderId, reason },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Purchase Order rejected." }));
        setSelectedOrder(null);
        fetchFpoOrders();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to reject PO." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmPayment = async (e) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setActionLoading(true);
    try {
      const res = await axios.post(
        `${API_URL}/franchisee/po/confirm-payment?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        {
          po_id: selectedOrder._id,
          payment_reference: paymentRefInput || `PAY-${Date.now()}`,
          payment_mode: "BANK_TRANSFER",
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Payment confirmed successfully!" }));
        setShowPaymentModal(false);
        setPaymentRefInput("");
        setSelectedOrder(null);
        fetchFpoOrders();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Payment confirmation failed." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDispatchPo = async (orderId) => {
    const tracking = prompt("Enter dispatch courier / tracking number:", "TRK-" + Math.floor(100000 + Math.random() * 900000));
    if (!tracking) return;
    setActionLoading(true);
    try {
      const res = await axios.put(
        `${API_URL}/franchisee/po/dispatch?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { po_id: orderId, tracking_number: tracking },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "PO Order marked as Dispatched!" }));
        setSelectedOrder(null);
        fetchFpoOrders();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to dispatch PO." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeliverPo = async (orderId) => {
    if (!confirm("Are you sure you want to mark this order as Delivered?")) return;
    setActionLoading(true);
    try {
      const res = await axios.put(
        `${API_URL}/franchisee/po/deliver?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        { po_id: orderId },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "PO Order marked as Delivered!" }));
        setSelectedOrder(null);
        fetchFpoOrders();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to mark delivered." }));
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyEpcReceipt = async (poId, epcBuyerId, action, rejectionNote = "") => {
    setVerifyingEpcReceipt({ poId, epcBuyerId, action });
    try {
      const res = await axios.post(
        `${API_URL}/franchisee/po/verify-epc-receipt?unique_id=${moduleUniqueId || "ADM_PO_ORDERS"}&req_for=edit`,
        {
          po_id: poId,
          epc_buyer_id: epcBuyerId,
          action,
          rejection_note: rejectionNote || undefined,
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({
          type: "success",
          message: res.data.message || (action === "reject" ? "EPC Receipt rejected." : "EPC Payment verified successfully!"),
        }));
        setSelectedOrder((prev) => {
          if (!prev) return prev;
          const updatedItems = (prev.items || []).map((item) => ({
            ...item,
            epc_allocations: (item.epc_allocations || []).map((a) => {
              const bId = a.epc_buyer_id?._id || a.epc_buyer_id;
              if (bId?.toString() === epcBuyerId?.toString()) {
                return {
                  ...a,
                  payment_status: action === "reject" ? "PENDING" : "VERIFIED",
                  payment_receipt_url: action === "reject" ? null : a.payment_receipt_url,
                  payment_notes: action === "reject" ? (rejectionNote || "Receipt rejected by Admin.") : null,
                };
              }
              return a;
            }),
          }));
          return {
            ...prev,
            items: updatedItems,
            status: res.data.all_verified ? "PAID" : prev.status,
          };
        });
        fetchFpoOrders();
      } else {
        dispatch(setAlert({ type: "error", message: res.data?.message || "Failed to process receipt." }));
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Action failed." }));
    } finally {
      setVerifyingEpcReceipt(null);
    }
  };

  const resolvePoPartnerMeta = (order) => {
    const firstAlloc = order?.items?.[0]?.epc_allocations?.[0] || null;
    const epcDoc = order?.epc_id || order?.on_behalf_of_epc_id || order?.po_origin?.epc_id || null;
    const epcName =
      epcDoc?.gstin_trade_name ||
      epcDoc?.name ||
      epcDoc?.gstin_legal_name ||
      order?.customer_details?.company_name ||
      order?.customer_details?.name ||
      order?.po_origin?.epc_company ||
      order?.po_origin?.epc_name ||
      firstAlloc?.company_name ||
      firstAlloc?.buyer_name ||
      (!order?.franchisee_id ? order?.creator_name : null) ||
      null;
    const district =
      order?.delivery_location?.district_name ||
      order?.delivery_address?.district_name ||
      order?.customer_details?.district ||
      epcDoc?.district_name ||
      order?.district_id?.name ||
      order?.franchisee_id?.district_name ||
      "";
    const state =
      order?.delivery_location?.state_name ||
      order?.delivery_address?.state_name ||
      order?.customer_details?.state ||
      epcDoc?.state_name ||
      order?.state_id?.name ||
      order?.franchisee_id?.state_name ||
      "";
    const epcLocation = [district, state].filter(Boolean).join(", ");
    const epcContact =
      epcDoc?.whatsapp ||
      epcDoc?.registered_whatsapp ||
      order?.customer_details?.phone ||
      order?.delivery_location?.contact_phone ||
      order?.delivery_address?.contact_phone ||
      epcDoc?.email ||
      order?.customer_details?.email ||
      "";
    const isDirectEpc =
      !order?.franchisee_id ||
      order?.created_by_role === "SOLAR_EPC" ||
      order?.customer_type === "SOLAR_EPC" ||
      order?.acted_by_type === "epc";
    const isBde = order?.created_by_role === "BDE" || order?.acted_by_type === "bde";
    return { epcDoc, epcName, district, state, epcLocation, epcContact, isDirectEpc, isBde };
  };

  // Filtered Franchisee PO Orders
  const filteredFpoOrders = useMemo(() => {
    return fpoOrders.filter((o) => {
      if (fpoStatusFilter === "RECEIPT_PENDING") {
        return (o.items || []).some((item) =>
          (item.epc_allocations || []).some((a) => a.payment_status === "RECEIPT_SUBMITTED")
        );
      }
      if (fpoStatusFilter && o.status !== fpoStatusFilter) return false;
      if (fpoSearch) {
        const q = fpoSearch.toLowerCase();
        const meta = resolvePoPartnerMeta(o);
        const num = (o.po_number || "").toLowerCase();
        const fName = (o.franchisee_id?.business_name || "").toLowerCase();
        const eName = (meta.epcName || "").toLowerCase();
        const loc = (meta.epcLocation || "").toLowerCase();
        const kitName = (o.items?.[0]?.item_name || "").toLowerCase();
        return num.includes(q) || fName.includes(q) || eName.includes(q) || loc.includes(q) || kitName.includes(q);
      }
      return true;
    });
  }, [fpoOrders, fpoStatusFilter, fpoSearch]);

  // Metrics for FPO
  const totalFpoCount = fpoOrders.length;
  const pendingApprovalCount = fpoOrders.filter((o) => ["SUBMITTED", "PENDING_APPROVAL"].includes(o.status)).length;
  const awaitingPaymentCount = fpoOrders.filter((o) => o.status === "AWAITING_PAYMENT").length;
  const pendingReceiptCount = fpoOrders.filter((o) =>
    (o.items || []).some((item) => (item.epc_allocations || []).some((a) => a.payment_status === "RECEIPT_SUBMITTED"))
  ).length;
  const completedFpoCount = fpoOrders.filter((o) => ["DELIVERED", "COMPLETED"].includes(o.status)).length;

  // Metrics & Filtering for Refund Requests
  const filteredRefundRequests = useMemo(() => {
    return refundRequests.filter((r) => {
      if (refundStatusFilter && refundStatusFilter !== "ALL" && r.status !== refundStatusFilter) return false;
      if (refundSearch) {
        const q = refundSearch.toLowerCase();
        const poNum = (r.po_number || r.po_id?.po_number || "").toLowerCase();
        const name = (r.requester_name || "").toLowerCase();
        const phone = (r.requester_phone || "").toLowerCase();
        const acc = (r.bank_details?.account_number || "").toLowerCase();
        return poNum.includes(q) || name.includes(q) || phone.includes(q) || acc.includes(q);
      }
      return true;
    });
  }, [refundRequests, refundStatusFilter, refundSearch]);

  const totalRefundRequestsCount = refundRequests.length;
  const pendingRefundsCount = refundRequests.filter((r) => r.status === "PENDING").length;
  const pendingAmendmentsCount =
    amendmentsList.filter((a) => a.status === "pending").length +
    addressChangesList.filter((r) => r.status === "pending").length;

  const getPendingAmendmentsForOrder = useCallback(
    (order) => {
      const ordId = order?._id ? String(order._id) : "";
      const poNum = order?.po_number ? String(order.po_number).toUpperCase() : "";
      return amendmentsList.filter(
        (a) =>
          a.status === "pending" &&
          ((ordId && String(a.fpo_order_id?._id || a.fpo_order_id || "") === ordId) ||
            (poNum && String(a.po_number || "").toUpperCase() === poNum))
      );
    },
    [amendmentsList]
  );

  const renderAmendmentCard = (a, parentOrder = null) => {
    const reqEpc =
      (a.epc_id && typeof a.epc_id === "object" ? a.epc_id : null) ||
      (a.on_behalf_of_epc_id && typeof a.on_behalf_of_epc_id === "object" ? a.on_behalf_of_epc_id : null) ||
      (parentOrder?.epc_id && typeof parentOrder.epc_id === "object" ? parentOrder.epc_id : null);
    const reqEpcName =
      reqEpc?.gstin_trade_name ||
      reqEpc?.name ||
      reqEpc?.company_name ||
      reqEpc?.gstin_legal_name ||
      parentOrder?.customer_details?.company_name ||
      parentOrder?.customer_details?.name ||
      a.acted_by_name ||
      "—";
    const reqPhone =
      reqEpc?.whatsapp ||
      reqEpc?.registered_whatsapp ||
      parentOrder?.customer_details?.phone ||
      a.proposed_location?.contact_phone ||
      "—";
    const reqEmail = reqEpc?.email || parentOrder?.customer_details?.email || "—";
    const reqLoc = [
      reqEpc?.district_name || parentOrder?.customer_details?.district,
      reqEpc?.state_name || a.epc_profile_gst_state_snapshot?.primary_state_name || parentOrder?.customer_details?.state,
    ]
      .filter(Boolean)
      .join(", ");
    const reqGstin = reqEpc?.gstin || a.epc_profile_gst_state_snapshot?.primary_gstin || parentOrder?.customer_details?.gstin || null;
    const actorTypeLabel =
      a.acted_by_type === "bde"
        ? "BDE"
        : a.acted_by_type === "reseller"
          ? "Franchisee"
          : a.acted_by_type === "admin"
            ? "Admin"
            : "Direct EPC";

    const poSummary = a.po_summary || (parentOrder ? {
      po_number: parentOrder.po_number,
      status: parentOrder.status,
      total_booked_quantity: parentOrder.total_booked_quantity || 0,
      fulfilled_quantity: parentOrder.fulfilled_quantity || 0,
      remaining_quantity: parentOrder.remaining_quantity ?? parentOrder.total_booked_quantity ?? 0,
      grand_total_inr: Math.round((parentOrder.grand_total_paise || 0) / 100),
      item_name: parentOrder.items?.[0]?.item_name || "Solar Kit",
      created_at: parentOrder.created_at,
    } : null);

    const historyItems =
      Array.isArray(a.previous_orders) && a.previous_orders.length > 0
        ? a.previous_orders
        : (parentOrder?.linked_repeat_orders || []).map((c) => ({
            number: c.po_number,
            type_label: "PO Drawdown",
            status: c.status,
            qty: c.total_quantity || (c.items || []).reduce((s, it) => s + (it.quantity || 0), 0),
            amount_inr: Math.round((c.grand_total_paise || 0) / 100),
            location: [c.delivery_location?.district_name || c.delivery_address?.district_name, c.delivery_location?.state_name || c.delivery_address?.state_name].filter(Boolean).join(", "),
            item_name: c.items?.[0]?.item_name || "Solar Kit",
            created_at: c.created_at,
          }));

    return (
      <div key={a._id} className="p-4 rounded-2xl border border-border bg-bg space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-black text-sm text-text-primary">{a.amendment_number}</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-700">PO: {a.po_number}</span>
            {a.is_cross_state_after && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-600 text-white">
                Cross-State ({a.tax_type || "IGST"})
              </span>
            )}
          </div>
          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${a.status === "approved" ? "bg-emerald-500/15 text-emerald-700" : a.status === "rejected" ? "bg-rose-500/15 text-rose-700" : "bg-amber-500/15 text-amber-700"}`}>
            {a.status}
          </span>
        </div>

        {/* Requester & EPC Details */}
        <div className="p-3 rounded-xl bg-surface border border-border space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase text-text-muted">Requested By:</span>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-cyan-50 text-cyan-800 border border-cyan-200">
                {actorTypeLabel}
              </span>
              <span className="font-bold text-text-primary">{a.acted_by_name || reqEpcName}</span>
            </div>
            {a.created_at && (
              <span className="text-[10px] text-text-muted">
                {new Date(a.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-text-secondary">
            <div><strong>EPC:</strong> <span className="text-text-primary font-semibold">{reqEpcName}</span></div>
            <div><strong>Location:</strong> <span className="text-primary font-semibold">{reqLoc || "—"}</span></div>
            <div><strong>Phone / Email:</strong> {reqPhone} {reqEmail !== "—" ? `• ${reqEmail}` : ""}</div>
            <div><strong>GSTIN:</strong> <span className="font-mono">{reqGstin || "—"}</span></div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase text-text-muted">
              Location Comparison (Original vs Proposed)
            </span>
            <button
              type="button"
              onClick={() => setAmendmentMapModal({ amendment: a, initialFocus: "both" })}
              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <FaMapMarkerAlt size={11} />
              <span>View in Map</span>
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-surface border border-border space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase text-text-muted">Original Locked Location</div>
                <button
                  type="button"
                  onClick={() => setAmendmentMapModal({ amendment: a, initialFocus: "original" })}
                  className="text-[10px] font-bold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <FaMapMarkerAlt size={9} /> View in Map
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span className="font-bold text-text-primary">
                  {[a.original_location_snapshot?.district_name, a.original_location_snapshot?.state_name, a.original_location_snapshot?.pincode].filter(Boolean).join(", ") || "—"}
                </span>
                {a.original_location_snapshot?.site_type && (
                  <span className="px-1.5 py-0.5 rounded bg-surface-hover border border-border text-[9px] font-bold text-text-secondary">
                    {formatSiteTypeLabel(a.original_location_snapshot.site_type)}
                  </span>
                )}
              </div>
              {a.original_location_snapshot?.address && (
                <div className="text-[11px] text-text-secondary">{a.original_location_snapshot.address}</div>
              )}
              {(a.original_location_snapshot?.contact_person || a.original_location_snapshot?.contact_phone) && (
                <div className="text-[10px] text-text-muted">
                  Contact: {[a.original_location_snapshot?.contact_person, a.original_location_snapshot?.contact_phone].filter(Boolean).join(" • ")}
                </div>
              )}
            </div>
            <div className="p-3 rounded-xl bg-surface border border-amber-300 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase text-amber-700">Proposed Location</div>
                <button
                  type="button"
                  onClick={() => setAmendmentMapModal({ amendment: a, initialFocus: "proposed" })}
                  className="text-[10px] font-bold text-amber-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <FaMapMarkerAlt size={9} /> View in Map
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span className="font-bold text-text-primary">
                  {[a.proposed_location?.district_name, a.proposed_location?.state_name, a.proposed_location?.pincode].filter(Boolean).join(", ") || "—"}
                </span>
                {a.proposed_location?.site_type && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[9px] font-bold text-amber-800">
                    {formatSiteTypeLabel(a.proposed_location.site_type)}
                  </span>
                )}
              </div>
              {a.proposed_location?.address && (
                <div className="text-[11px] text-text-primary">{a.proposed_location.address}</div>
              )}
              {(a.proposed_location?.contact_person || a.proposed_location?.contact_phone) && (
                <div className="text-[10px] text-text-muted">
                  Contact: {[a.proposed_location?.contact_person, a.proposed_location?.contact_phone].filter(Boolean).join(" • ")}
                </div>
              )}
              {(a.proposed_location?.delivery_instructions || a.proposed_location?.map_link) && (
                <div className="text-[10px] text-text-muted flex flex-wrap items-center gap-2 pt-0.5">
                  {a.proposed_location?.delivery_instructions && (
                    <span>Note: {a.proposed_location.delivery_instructions}</span>
                  )}
                  {a.proposed_location?.map_link && (
                    <a href={a.proposed_location.map_link} target="_blank" rel="noreferrer" className="text-blue-600 underline font-bold">
                      Open Map Link
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-text-secondary flex flex-wrap items-center gap-2">
          <span><strong>Reason:</strong> {a.reason}</span>
          {a.supporting_doc_url && (
            <a href={a.supporting_doc_url} target="_blank" rel="noreferrer" className="text-primary font-bold underline">
              View Supporting Doc
            </a>
          )}
        </div>

        {/* Previous Order & Drawdown History */}
        <div className="p-3 rounded-xl bg-surface border border-border space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase text-text-muted">
              PO Summary &amp; Previous Order History ({historyItems.length})
            </span>
            {poSummary && (
              <span className="text-[10px] font-bold text-text-secondary">
                {poSummary.item_name} • Quota: <strong className="text-text-primary">{poSummary.fulfilled_quantity}/{poSummary.total_booked_quantity} Kits</strong> ({poSummary.remaining_quantity} left)
              </span>
            )}
          </div>
          {historyItems.length > 0 ? (
            <div className="max-h-36 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border/70 bg-bg/60">
              {historyItems.map((h, idx) => (
                <div key={`${h.number}-${idx}`} className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span className="font-mono font-bold text-text-primary">{h.number}</span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {h.type_label}
                    </span>
                    <span className="text-text-secondary truncate max-w-[170px]" title={h.item_name}>
                      {h.qty ? `${h.qty} Kits • ` : ""}{h.item_name}
                    </span>
                    {h.location && <span className="text-[10px] text-text-muted">({h.location})</span>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-text-primary">₹{Number(h.amount_inr || 0).toLocaleString("en-IN")}</span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-surface-hover border border-border text-text-secondary uppercase">
                      {h.status}
                    </span>
                    {h.created_at && (
                      <span className="text-[10px] text-text-muted">
                        {new Date(h.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-text-muted italic">
              No prior drawdowns or past orders recorded yet for this EPC.
            </div>
          )}
        </div>

        {a.status === "pending" && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
            <input
              type="number"
              placeholder={`Revised Freight ₹ (Orig: ₹${Math.round((a.original_freight_paise || 0) / 100)})`}
              value={amendFreightDraft[a._id] ?? ""}
              onChange={(e) => setAmendFreightDraft((p) => ({ ...p, [a._id]: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs w-52"
            />
            <input
              type="text"
              placeholder="Tax review & approval notes..."
              value={amendNotesDraft[a._id] ?? ""}
              onChange={(e) => setAmendNotesDraft((p) => ({ ...p, [a._id]: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs flex-1 min-w-[180px]"
            />
            <button
              type="button"
              disabled={amendReviewingId === a._id}
              onClick={() => handleReviewPoAmendment(a._id, "approved", a.is_cross_state_after ? "IGST" : "CGST_SGST")}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
            >
              Approve Amendment
            </button>
            <button
              type="button"
              disabled={amendReviewingId === a._id}
              onClick={() => handleReviewPoAmendment(a._id, "rejected", a.tax_type)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
            >
              Reject
            </button>
          </div>
        )}
      </div>
    );
  };

  const handleReviewPoAmendment = async (amendmentId, decision, taxType) => {
    setAmendReviewingId(amendmentId);
    try {
      const freightRupees = amendFreightDraft[amendmentId];
      const revised_freight_paise =
        freightRupees !== undefined && freightRupees !== "" ? Math.round(Number(freightRupees) * 100) : null;
      const res = await axios.post(
        `${API_URL}/quote-settings/delivery-amendments/${amendmentId}/review`,
        {
          decision,
          revised_freight_paise,
          tax_type: taxType,
          tax_review_status: decision === "approved" ? "verified" : "pending",
          tax_review_notes: amendNotesDraft[amendmentId] || "",
          review_remarks: amendNotesDraft[amendmentId] || `Amendment ${decision} by Admin`,
        },
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        dispatch(setAlert({ type: "success", message: res.data.message || `Amendment ${decision}` }));
        await fetchDeliveryAmendments();
        fetchFpoOrders();
        if (inlineAmendPo) {
          const remainingForPo = amendmentsList.filter(
            (a) =>
              a._id !== amendmentId &&
              a.status === "pending" &&
              ((inlineAmendPo._id && String(a.fpo_order_id?._id || a.fpo_order_id || "") === String(inlineAmendPo._id)) ||
                (inlineAmendPo.po_number && String(a.po_number || "").toUpperCase() === String(inlineAmendPo.po_number).toUpperCase()))
          );
          if (remainingForPo.length === 0) {
            setInlineAmendPo(null);
          }
        }
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to review amendment" }));
    } finally {
      setAmendReviewingId(null);
    }
  };

  const handleReviewAddressChange = async (requestId, decision) => {
    setAmendReviewingId(requestId);
    try {
      const res = await axios.post(
        `${API_URL}/quote-settings/address-change-requests/${requestId}/review`,
        { decision, review_remarks: amendNotesDraft[requestId] || `Address change ${decision}` },
        { headers: authHeaderObj() }
      );
      if (res.data?.success) {
        dispatch(setAlert({ type: "success", message: res.data.message || `Request ${decision}` }));
        fetchDeliveryAmendments();
      }
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to review address change" }));
    } finally {
      setAmendReviewingId(null);
    }
  };
  const approvedRefundsCount = refundRequests.filter((r) => ["APPROVED", "PROCESSED"].includes(r.status)).length;
  const totalSettledRefundPaise = refundRequests
    .filter((r) => ["APPROVED", "PROCESSED"].includes(r.status))
    .reduce((sum, r) => sum + (r.refundable_amount_paise || 0), 0);



  return (
    <div className="space-y-6 pb-24">
      {/* ── Top Header Banner ─────────────────────────────────────────────────── */}
      <div className="relative rounded-2xl bg-gradient-to-r from-primary to-primary-end p-6 lg:p-8 text-white shadow-xl overflow-hidden">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-white/20 backdrop-blur-sm rounded-2xl flex items-center justify-center border border-white/30">
              <FaFileInvoiceDollar className="text-white text-3xl" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight">
                  Purchase Orders Workspace
                </h1>
                {currentCountry && (
                  <span className="bg-white/20 rounded-full px-3 py-0.5 text-xs font-bold uppercase border border-white/30">
                    {currentCountry.name}
                  </span>
                )}
              </div>
              <p className="text-white/90 text-xs sm:text-sm mt-1">
                Manage Franchisee & EPC Purchase Orders, repeat allocations, token escrow, and refund settlements.
              </p>
            </div>
          </div>

          {/* Top Primary Tabs */}
          <div className="flex items-center p-1.5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20">
            <button
              onClick={() => setActiveTab("franchisee_po")}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === "franchisee_po"
                  ? "bg-white text-primary shadow-lg"
                  : "text-white/80 hover:text-white"
                }`}
            >
              <FaUsers size={14} />
              <span>Franchisee & EPC PO Orders ({fpoOrders.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("refund_requests")}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer relative ${activeTab === "refund_requests"
                  ? "bg-white text-primary shadow-lg"
                  : "text-white/80 hover:text-white"
                }`}
            >
              <FaUndoAlt size={13} />
              <span>PO Token Refund Requests ({refundRequests.length})</span>
              {pendingRefundsCount > 0 && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.2 text-[9px] font-black rounded-full bg-amber-400 text-amber-950 ml-0.5">
                  {pendingRefundsCount} new
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab("delivery_amendments")}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer relative ${activeTab === "delivery_amendments"
                  ? "bg-white text-primary shadow-lg"
                  : "text-white/80 hover:text-white"
                }`}
            >
              <FaTruckMoving size={13} />
              <span>Delivery Amendments ({amendmentsList.length + addressChangesList.length})</span>
              {pendingAmendmentsCount > 0 && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.2 text-[9px] font-black rounded-full bg-amber-400 text-amber-950 ml-0.5">
                  {pendingAmendmentsCount} pending
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: FRANCHISEE PURCHASE ORDERS (FPO)                                   */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === "franchisee_po" && (
        <div className="space-y-6">
          {/* Top FPO Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-primary/10 rounded-2xl text-primary border border-primary/20">
                <FaFileInvoiceDollar size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Total Franchisee POs</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{totalFpoCount} Orders</div>
                <div className="text-[10px] text-text-muted">All active plans</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-amber-500/10 rounded-2xl text-amber-600 border border-amber-500/20">
                <FaClock size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Pending Approval</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{pendingApprovalCount} Orders</div>
                <div className="text-[10px] text-amber-600 font-bold">Needs admin review</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-indigo-500/10 rounded-2xl text-indigo-600 border border-indigo-500/20">
                <FaMoneyBillWave size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Awaiting Payment</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{awaitingPaymentCount} Orders</div>
                <div className="text-[10px] text-indigo-600 font-bold">Accounts settlement</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-success/10 rounded-2xl text-success border border-success/20">
                <FaCheckCircle size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Completed / Delivered</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{completedFpoCount} Orders</div>
                <div className="text-[10px] text-success font-bold">Fully fulfilled</div>
              </div>
            </div>
          </div>

          {/* Search & Status Filters */}
          <div className="card p-4 border-2 border-border shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
              <input
                type="text"
                value={fpoSearch}
                onChange={(e) => setFpoSearch(e.target.value)}
                placeholder="Search by PO number, Franchisee, or Kit..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-xs font-semibold border border-border bg-surface text-text-primary"
              />
            </div>

            <div className="flex items-center gap-3">
              <select
                value={fpoStatusFilter}
                onChange={(e) => setFpoStatusFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold border border-border bg-surface text-text-primary cursor-pointer"
              >
                <option value="">All Workflow Statuses</option>
                <option value="RECEIPT_PENDING">⚡ Pending EPC Receipts ({pendingReceiptCount})</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="PENDING_APPROVAL">Pending Approval</option>
                <option value="APPROVED">Approved</option>
                <option value="AWAITING_PAYMENT">Awaiting Payment</option>
                <option value="PAID">Paid</option>
                <option value="PROCESSING">Processing</option>
                <option value="DISPATCHED">Dispatched</option>
                <option value="DELIVERED">Delivered</option>
              </select>

              {(fpoSearch || fpoStatusFilter) && (
                <button
                  onClick={() => {
                    setFpoSearch("");
                    setFpoStatusFilter("");
                  }}
                  className="px-3 py-2.5 rounded-xl text-xs font-bold text-text-muted hover:text-text-primary hover:bg-surface-hover border border-border transition-all cursor-pointer"
                >
                  Clear
                </button>
              )}

              <button
                onClick={fetchFpoOrders}
                className="px-4 py-2.5 rounded-xl bg-surface-hover hover:bg-border text-text-primary text-xs font-bold border border-border transition-all cursor-pointer"
              >
                Refresh
              </button>
            </div>
          </div>

          {/* FPO Orders Table */}
          <CustomTable
            headers={[
              { key: "po_number", label: "PO Number & Date" },
              { key: "franchisee", label: "Partner / Initiated By" },
              { key: "po_type_quota", label: "PO Type & Quota" },
              { key: "token_deposit", label: "Token Deposit" },
              { key: "product", label: "Product & Kit" },
              { key: "epc_allocations", label: "EPC Allocations" },
              { key: "total_quantity", label: "Total Quantity", align: "center" },
              { key: "grand_total", label: "Grand Total" },
              { key: "payment_confirmed", label: "Payment Date" },
              { key: "days_elapsed", label: "Days Elapsed" },
              { key: "days_remaining", label: "SLA / Overdue" },
              { key: "status", label: "Workflow Status", align: "center" },
              { key: "actions", label: "Actions", align: "right" },
            ]}
            data={filteredFpoOrders}
            loading={fpoLoading}
            emptyMessage="No Franchisee Purchase Orders Found"
            renderRow={(order, index) => {
              const item = order.items?.[0] || {};
              const allocationsList = item.epc_allocations || [];
              const grandTotal = (order.grand_total_paise || 0) / 100;
              const hasPendingReceipt = allocationsList.some((a) => a.payment_status === "RECEIPT_SUBMITTED");
              const partnerMeta = resolvePoPartnerMeta(order);

              return (
                <tr
                  key={order._id || order.id || order.po_number || index}
                  className="group hover:bg-primary/[0.03] transition-colors border-b border-border/60"
                >
                  {/* PO Number & Date */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 group-hover:scale-105 transition-transform">
                        <FaFileInvoiceDollar size={18} />
                      </div>
                      <div>
                        <div className="font-mono font-black text-text-primary text-xs tracking-tight">
                          {order.po_number}
                        </div>
                        <div className="text-[11px] font-medium text-text-muted mt-0.5 flex items-center gap-1">
                          <FaClock size={10} className="opacity-60" />
                          {new Date(order.created_at || order.createdAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Partner / Initiated By */}
                  <td className="px-5 py-4">
                    {partnerMeta.isDirectEpc ? (
                      <div className="space-y-0.5 max-w-[200px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-text-primary text-xs truncate" title={partnerMeta.epcName || "Solar EPC"}>
                            {partnerMeta.epcName || "Solar EPC"}
                          </span>
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-cyan-50 text-cyan-700 border border-cyan-200 shrink-0">
                            Direct EPC
                          </span>
                        </div>
                        {partnerMeta.epcLocation && (
                          <div className="text-[11px] font-semibold text-primary truncate" title={partnerMeta.epcLocation}>
                            {partnerMeta.epcLocation}
                          </div>
                        )}
                        {partnerMeta.epcContact && (
                          <div className="text-[10px] text-text-muted truncate" title={partnerMeta.epcContact}>
                            {partnerMeta.epcContact}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5 max-w-[200px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-text-primary text-xs truncate" title={partnerMeta.isBde ? (order.acted_by_name || order.creator_name) : order.franchisee_id?.business_name}>
                            {partnerMeta.isBde
                              ? (order.acted_by_name || order.creator_name || "BDE")
                              : (order.franchisee_id?.business_name || order.creator_name || "Franchisee Account")}
                          </span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase shrink-0 ${partnerMeta.isBde ? "bg-blue-50 text-blue-700 border border-blue-200" : "bg-purple-50 text-purple-700 border border-purple-200"}`}>
                            {partnerMeta.isBde ? "BDE" : "Franchisee"}
                          </span>
                        </div>
                        {partnerMeta.epcName && (
                          <div className="text-[11px] font-semibold text-text-secondary truncate" title={partnerMeta.epcName}>
                            EPC: {partnerMeta.epcName}
                          </div>
                        )}
                        {(partnerMeta.epcLocation || order.franchisee_id?.mobile || order.franchisee_id?.email) && (
                          <div className="text-[10px] text-text-muted truncate">
                            {partnerMeta.epcLocation || order.franchisee_id?.mobile || order.franchisee_id?.email}
                          </div>
                        )}
                      </div>
                    )}
                  </td>

                  {/* PO Type & Quota */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="space-y-1">
                      {order.po_category === "COMBINE_PO" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 border border-purple-200">
                          Combine PO ({(order.items?.[0]?.epc_allocations || []).length} EPCs)
                        </span>
                      ) : (order.items?.[0]?.epc_allocations || []).length > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200">
                          Single PO ({order.items[0].epc_allocations[0].company_name || order.items[0].epc_allocations[0].buyer_name || "1 EPC"})
                        </span>
                      ) : partnerMeta.epcName ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-cyan-50 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300 border border-cyan-200 max-w-[180px] truncate" title={`Single PO (${partnerMeta.epcName})`}>
                          Single PO ({partnerMeta.epcName})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200">
                          Single PO (Warehouse)
                        </span>
                      )}
                      {order.total_booked_quantity ? (
                        <div className="text-[10px] font-bold text-text-primary">
                          {order.fulfilled_quantity || 0} / {order.total_booked_quantity} Kits
                          <span className="text-emerald-600 ml-1">
                            ({order.remaining_quantity != null ? order.remaining_quantity : order.total_booked_quantity} left)
                          </span>
                        </div>
                      ) : order.parent_po_id ? (
                        <div className="text-[10px] text-text-muted">
                          Drawn from {order.parent_po_id.po_number || "Parent PO"}
                        </div>
                      ) : null}
                    </div>
                  </td>

                  {/* Token Deposit */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {order.token_amount_paise > 0 ? (() => {
                      const tokenINR = Math.round(order.token_amount_paise / 100);
                      const bookedQty = Number(order.total_booked_quantity || order.total_quantity || order.items?.[0]?.quantity || 0);
                      const fulfilledQty = Number(order.fulfilled_quantity || 0);
                      const remainingQty = order.remaining_quantity != null ? Number(order.remaining_quantity) : Math.max(0, bookedQty - fulfilledQty);
                      const perKitINR = bookedQty > 0 ? Math.round(tokenINR / bookedQty) : 0;
                      const appliedPenINR = Math.round((order.applicable_penalty_paise || 0) / 100);
                      const livePenINR = appliedPenINR > 0 ? appliedPenINR : Math.min(tokenINR, remainingQty * perKitINR);
                      return (
                        <div className="space-y-0.5">
                          <div className="font-black text-emerald-600 dark:text-emerald-400 text-xs">
                            ₹{tokenINR.toLocaleString("en-IN")}
                          </div>
                          {perKitINR > 0 && (
                            <div className="text-[10px] font-semibold text-text-muted">
                              ₹{perKitINR.toLocaleString("en-IN")}/kit •{" "}
                              {remainingQty === 0 ? (
                                <span className="text-emerald-600 font-bold">₹0 Pen</span>
                              ) : (
                                <span className="text-rose-600 font-bold">
                                  {appliedPenINR > 0 ? "Pen:" : "Risk:"} ₹{livePenINR.toLocaleString("en-IN")}
                                </span>
                              )}
                            </div>
                          )}
                          <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-black ${order.token_payment_status === "ADJUSTED"
                              ? "bg-blue-100 text-blue-800"
                              : order.token_payment_status === "PAID"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}>
                            {order.token_payment_status || "PENDING"}
                          </span>
                        </div>
                      );
                    })() : order.token_adjusted_paise > 0 ? (
                      <div>
                        <div className="font-black text-emerald-600 text-xs">
                          -₹{Math.round(order.token_adjusted_paise / 100).toLocaleString("en-IN")}
                        </div>
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-1 rounded">
                          Token Adjusted ✓
                        </span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-text-muted">—</span>
                    )}
                  </td>

                  {/* Product & Kit */}
                  <td className="px-5 py-4">
                    <div className="font-bold text-text-primary text-xs max-w-[190px] truncate" title={item.item_name}>
                      {item.item_name || "Solar Kit"}
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5">
                      {item.variant_name || "Kit Package"}
                    </div>
                  </td>

                  {/* EPC Allocations */}
                  <td className="px-5 py-4">
                    {allocationsList.length > 0 ? (
                      <div className="space-y-1.5 max-w-[240px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black bg-surface-hover text-text-primary border border-border">
                            <FaUsers size={11} className="text-primary" /> {allocationsList.length} {allocationsList.length === 1 ? "Buyer" : "Buyers"}
                          </span>
                          {hasPendingReceipt && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-300 animate-pulse">
                              ⚡ Receipt Verification
                            </span>
                          )}
                          {allocationsList.every((a) => ["VERIFIED", "PAID"].includes(a.payment_status)) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                              ✓ Verified
                            </span>
                          )}
                        </div>
                        <div
                          className="text-[11px] text-text-secondary truncate font-medium"
                          title={allocationsList.map((a) => `${a.company_name || a.buyer_name} (${a.allocated_quantity} Kits)`).join(", ")}
                        >
                          {allocationsList.map((a) => `${a.company_name || a.buyer_name} (${a.allocated_quantity})`).join(", ")}
                        </div>
                      </div>
                    ) : partnerMeta.epcName ? (
                      <div className="space-y-0.5 max-w-[200px]">
                        <div className="text-xs font-bold text-text-primary truncate" title={partnerMeta.epcName}>
                          {partnerMeta.epcName}
                        </div>
                        {partnerMeta.epcLocation && (
                          <div className="text-[10px] text-text-muted truncate" title={partnerMeta.epcLocation}>
                            {partnerMeta.epcLocation}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-text-muted italic">Direct Purchase</span>
                    )}
                  </td>

                  {/* Total Quantity */}
                  <td className="px-5 py-4 text-center whitespace-nowrap">
                    <span className="inline-flex items-center justify-center px-3 py-1 rounded-xl text-xs font-black bg-primary/10 text-primary border border-primary/20">
                      {order.total_quantity || item.quantity || 0} Kits
                    </span>
                  </td>

                  {/* Grand Total */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="font-black text-text-primary text-xs">
                      ₹{grandTotal.toLocaleString("en-IN")}
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5 font-medium">
                      Landed Cost Incl. GST
                    </div>
                  </td>

                  {/* Payment Confirmed Date */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {order.payment_confirmed_at || order.paid_at || (order.payment_status === "PAID" || order.status === "PAID" ? order.updated_at || order.created_at : null) ? (
                      <div>
                        <div className="text-xs font-mono font-medium text-text-primary">
                          {new Date(order.payment_confirmed_at || order.paid_at || order.updated_at || order.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                        </div>
                        <div className="text-[10px] text-text-muted font-mono">
                          {new Date(order.payment_confirmed_at || order.paid_at || order.updated_at || order.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-text-muted font-mono">—</span>
                    )}
                  </td>

                  {/* Days Elapsed */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {(() => {
                      const payDate = order.payment_confirmed_at || order.paid_at || (order.payment_status === "PAID" || order.status === "PAID" ? order.updated_at || order.created_at : null);
                      if (!payDate) return <span className="text-xs text-text-muted font-mono">—</span>;
                      const elapsed = Math.max(0, Math.floor((Date.now() - new Date(payDate).getTime()) / (1000 * 60 * 60 * 24)));
                      let badgeColor = "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
                      if (elapsed > 30) badgeColor = "bg-red-500/10 text-red-600 border-red-500/20 font-black";
                      else if (elapsed > 15) badgeColor = "bg-amber-500/10 text-amber-600 border-amber-500/20 font-bold";
                      return (
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${badgeColor}`}>
                          {elapsed}d elapsed
                        </span>
                      );
                    })()}
                  </td>

                  {/* SLA / Overdue */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {(() => {
                      const isDelivered = order.status === "DELIVERED" || order.status === "COMPLETED";
                      if (isDelivered) {
                        return (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                            <FaCheckCircle size={10} /> Delivered
                          </span>
                        );
                      }
                      const payDate = order.payment_confirmed_at || order.paid_at || (order.payment_status === "PAID" || order.status === "PAID" ? order.updated_at || order.created_at : null);
                      if (!payDate) return <span className="text-xs text-text-muted">—</span>;
                      const elapsed = Math.max(0, Math.floor((Date.now() - new Date(payDate).getTime()) / (1000 * 60 * 60 * 24)));
                      const targetDays = 20;
                      const remaining = targetDays - elapsed;
                      if (remaining < 0) {
                        return (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-red-500/10 text-red-600 border border-red-500/20">
                            <FaExclamationTriangle size={10} /> Overdue {Math.abs(remaining)}d
                          </span>
                        );
                      }
                      return (
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${remaining <= 3 ? "text-amber-600 bg-amber-500/10" : "text-text-secondary"}`}>
                          {remaining}d left
                        </span>
                      );
                    })()}
                  </td>

                  {/* Status */}
                  <td className="px-5 py-4 text-center whitespace-nowrap">
                    <StatusBadge status={order.status} />
                  </td>

                  {/* Actions */}
                  <td className="px-5 py-4 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-2">
                      {(() => {
                        const rowPendingAmends = getPendingAmendmentsForOrder(order);
                        if (rowPendingAmends.length === 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => setInlineAmendPo(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-white shadow-xs hover:shadow-md transition-all cursor-pointer whitespace-nowrap animate-pulse"
                            title="Review Pending Warehouse / Delivery Amendment Request"
                          >
                            <FaExclamationTriangle size={11} />
                            <span>WH Change Req ({rowPendingAmends.length})</span>
                          </button>
                        );
                      })()}
                      <button
                        onClick={() => {
                          setJourneyOrder(order);
                          setJourneyProduct(item);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-gradient-to-r from-blue-600 via-indigo-600 to-primary hover:opacity-95 text-white shadow-xs hover:shadow-md transition-all cursor-pointer whitespace-nowrap"
                        title="View 8-Step Product Journey Lifecycle"
                      >
                        <FaTruckMoving size={12} />
                        <span>8-Step Journey</span>
                        <span className="ml-1 px-1.5 py-0.2 rounded-md bg-white/20 text-[10px] font-extrabold">
                          {getStageBadgeText(order.status)}
                        </span>
                      </button>
                      <Button
                        onClick={() => setSelectedOrder(order)}
                        size="sm"
                        leftIcon={<FaEye size={12} />}
                        className="rounded-xl text-xs font-black py-2 px-3.5 shadow-xs hover:shadow-md transition-all cursor-pointer"
                      >
                        Review & Actions
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            }}
          />
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: PO TOKEN REFUND REQUESTS & ACCOUNTS SETTLEMENT                    */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === "refund_requests" && (
        <div className="space-y-6">
          {/* Top Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-primary/10 rounded-2xl text-primary border border-primary/20">
                <FaUndoAlt size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Total Refund Claims</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{totalRefundRequestsCount} Claims</div>
                <div className="text-[10px] text-text-muted">EPC & Franchisee POs</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-amber-500/10 rounded-2xl text-amber-600 border border-amber-500/20">
                <FaClock size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Pending Accounts Review</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{pendingRefundsCount} Pending</div>
                <div className="text-[10px] text-amber-600 font-bold">Needs payout approval</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-emerald-500/10 rounded-2xl text-emerald-600 border border-emerald-500/20">
                <FaCheckCircle size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Approved & Settled</div>
                <div className="text-2xl font-black text-text-primary mt-0.5">{approvedRefundsCount} Settled</div>
                <div className="text-[10px] text-emerald-600 font-bold">UTR logged & verified</div>
              </div>
            </div>

            <div className="card p-5 border-2 border-border shadow-xs flex items-center gap-4">
              <div className="p-3.5 bg-indigo-500/10 rounded-2xl text-indigo-600 border border-indigo-500/20">
                <FaMoneyBillWave size={22} />
              </div>
              <div>
                <div className="text-[10px] font-black text-text-muted uppercase tracking-wider">Net Settled Payouts</div>
                <div className="text-2xl font-black text-emerald-600 mt-0.5">
                  ₹{Math.round(totalSettledRefundPaise / 100).toLocaleString("en-IN")}
                </div>
                <div className="text-[10px] text-indigo-600 font-bold">Disbursed to partners</div>
              </div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="card p-4 border-2 border-border shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
              <input
                type="text"
                value={refundSearch}
                onChange={(e) => setRefundSearch(e.target.value)}
                placeholder="Search by PO number, partner name, phone, or bank account..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-xs font-semibold border border-border bg-surface text-text-primary focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex items-center gap-3">
              <select
                value={refundStatusFilter}
                onChange={(e) => setRefundStatusFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold border border-border bg-surface text-text-primary cursor-pointer focus:outline-none focus:border-primary"
              >
                <option value="">All Settlement Statuses</option>
                <option value="PENDING">⚡ Pending Review ({pendingRefundsCount})</option>
                <option value="APPROVED">Approved (Awaiting Payout)</option>
                <option value="PROCESSED">✓ Settled & Paid</option>
                <option value="REJECTED">✕ Rejected</option>
              </select>

              {(refundSearch || refundStatusFilter) && (
                <button
                  onClick={() => {
                    setRefundSearch("");
                    setRefundStatusFilter("");
                  }}
                  className="px-3 py-2.5 rounded-xl text-xs font-bold text-text-muted hover:text-text-primary hover:bg-surface-hover border border-border transition-all cursor-pointer"
                >
                  Clear
                </button>
              )}

              <button
                onClick={fetchRefundRequests}
                className="px-4 py-2.5 rounded-xl bg-surface-hover hover:bg-border text-text-primary text-xs font-bold border border-border transition-all cursor-pointer"
              >
                Refresh
              </button>
            </div>
          </div>

          {/* Refund Requests Table */}
          <CustomTable
            headers={[
              { key: "po_number", label: "PO Details & Date" },
              { key: "requester", label: "Requester Account" },
              { key: "quota", label: "Quota Commitment" },
              { key: "token_accounting", label: "Token Breakdown" },
              { key: "penalty", label: "Penalty Deducted" },
              { key: "net_refund", label: "Net Refund Amount" },
              { key: "bank", label: "Payout Bank Details" },
              { key: "status", label: "Status", align: "center" },
              { key: "actions", label: "Actions", align: "right" },
            ]}
            data={filteredRefundRequests}
            loading={refundLoading}
            emptyMessage="No PO Token Refund Requests Found"
            renderRow={(req, index) => {
              const statusCfg = {
                PENDING: { label: "Pending Review", bg: "#fffbeb", text: "#b45309", border: "#fde68a" },
                APPROVED: { label: "Approved (Pending UTR)", bg: "#eff6ff", text: "#1d4ed8", border: "#93c5fd" },
                PROCESSED: { label: "Settled & Paid ✓", bg: "#ecfdf5", text: "#047857", border: "#a7f3d0" },
                REJECTED: { label: "Rejected ✕", bg: "#fef2f2", text: "#b91c1c", border: "#fca5a5" },
              }[req.status] || { label: req.status, bg: "#f1f5f9", text: "#475569", border: "#cbd5e1" };

              const netRefund = (req.refundable_amount_paise || 0) / 100;
              const penaltyAmt = (req.penalty_paise || 0) / 100;

              return (
                <tr
                  key={req._id || req.id || index}
                  className="group hover:bg-primary/[0.03] transition-colors border-b border-border/60"
                >
                  {/* PO Details */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 shrink-0">
                        <FaUndoAlt size={16} />
                      </div>
                      <div>
                        <div className="font-mono font-black text-text-primary text-xs tracking-tight">
                          {req.po_number || req.po_id?.po_number || "PO Order"}
                        </div>
                        <div className="text-[11px] font-medium text-text-muted mt-0.5 flex items-center gap-1">
                          <FaClock size={10} className="opacity-60" />
                          {new Date(req.created_at || req.createdAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Requester */}
                  <td className="px-5 py-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.2 rounded-md text-[9px] font-black uppercase ${req.requester_role === "EPC"
                            ? "bg-blue-100 text-blue-800 border border-blue-200"
                            : "bg-purple-100 text-purple-800 border border-purple-200"
                          }`}>
                          {req.requester_role || "Partner"}
                        </span>
                        <span className="font-bold text-text-primary text-xs truncate max-w-[150px]" title={req.requester_name}>
                          {req.requester_name || "Applicant"}
                        </span>
                      </div>
                      <div className="text-[11px] text-text-muted font-medium truncate max-w-[170px]">
                        {req.requester_phone || req.requester_email || "—"}
                      </div>
                    </div>
                  </td>

                  {/* Quota */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="space-y-0.5 text-xs">
                      <div className="font-bold text-text-primary">
                        {req.committed_quantity || req.po_id?.total_booked_quantity || 0} Kits Committed
                      </div>
                      <div className="text-[10px] text-text-muted">
                        Fulfilled: <strong className="text-text-primary">{req.purchased_quantity || req.po_id?.fulfilled_quantity || 0}</strong> • Unpurchased: <strong className="text-amber-600">{req.unpurchased_quantity || 0}</strong>
                      </div>
                    </div>
                  </td>

                  {/* Token Breakdown */}
                  <td className="px-5 py-4 whitespace-nowrap text-xs">
                    <div className="space-y-0.5">
                      <div className="text-text-muted text-[11px]">
                        Deposit: <strong className="text-text-primary">₹{Math.round((req.token_paid_paise || 0) / 100).toLocaleString("en-IN")}</strong>
                      </div>
                      {req.token_adjusted_paise > 0 && (
                        <div className="text-text-muted text-[11px]">
                          Adjusted: <strong className="text-blue-600">-₹{Math.round(req.token_adjusted_paise / 100).toLocaleString("en-IN")}</strong>
                        </div>
                      )}
                      <div className="text-[11px] font-bold text-text-primary">
                        Escrow: ₹{Math.round((req.token_escrow_balance_paise || 0) / 100).toLocaleString("en-IN")}
                      </div>
                    </div>
                  </td>

                  {/* Penalty */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {penaltyAmt > 0 ? (
                      <div>
                        <div className="font-black text-red-600 text-xs">
                          -₹{Math.round(penaltyAmt).toLocaleString("en-IN")}
                        </div>
                        <span className="text-[9px] font-bold text-red-700 bg-red-100 dark:bg-red-950/40 px-1.5 py-0.2 rounded">
                          {req.penalty_type} {req.penalty_rate ? `(${req.penalty_rate}%)` : ""}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs font-bold text-emerald-600">₹0 (Zero Penalty)</span>
                    )}
                  </td>

                  {/* Net Refund Amount */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                      ₹{Math.round(netRefund).toLocaleString("en-IN")}
                    </div>
                    <span className="text-[9px] font-bold text-text-muted">Net Payout Amount</span>
                  </td>

                  {/* Bank Details */}
                  <td className="px-5 py-4">
                    {req.bank_details ? (
                      <div className="text-xs space-y-0.5 max-w-[190px]">
                        <div className="font-bold text-text-primary truncate" title={req.bank_details.bank_name}>
                          {req.bank_details.bank_name || "Bank Account"}
                        </div>
                        <div className="font-mono text-[11px] text-text-secondary truncate">
                          A/C: ••••{String(req.bank_details.account_number || "").slice(-4)}
                        </div>
                        <div className="text-[10px] text-text-muted truncate">
                          IFSC: {req.bank_details.ifsc_code || "—"} • {req.bank_details.account_holder_name}
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] text-text-muted italic">Bank details pending</span>
                    )}
                  </td>

                  {/* Status Badge */}
                  <td className="px-5 py-4 text-center whitespace-nowrap">
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black shadow-2xs"
                      style={{ backgroundColor: statusCfg.bg, color: statusCfg.text, border: `1px solid ${statusCfg.border}` }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: statusCfg.text }} />
                      {statusCfg.label}
                    </span>
                    {req.payout_details?.payment_reference && (
                      <div className="font-mono text-[10px] text-text-muted mt-1 truncate max-w-[130px] mx-auto">
                        UTR: {req.payout_details.payment_reference}
                      </div>
                    )}
                  </td>

                  {/* Action Buttons */}
                  <td className="px-5 py-4 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      {req.status === "PENDING" && (
                        <>
                          <button
                            onClick={() => {
                              setSelectedRefundApprove(req);
                              setApproveForm({
                                payment_method: "RTGS",
                                payment_reference: "",
                                approval_notes: `Refund approved for PO ${req.po_number || ""}`,
                              });
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs"
                          >
                            ✓ Approve & Settle
                          </button>
                          <button
                            onClick={() => {
                              setSelectedRefundReject(req);
                              setRejectReasonInput("");
                            }}
                            className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-xs"
                          >
                            ✕ Reject
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => setViewingRefund(req)}
                        className="px-3 py-1.5 rounded-xl bg-surface-hover hover:bg-border text-text-primary font-bold text-xs border border-border cursor-pointer shadow-2xs"
                      >
                        Details
                      </button>
                    </div>
                  </td>
                </tr>
              );
            }}
          />
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: PO DELIVERY AMENDMENTS & LOOSE ADDRESS CHANGE REVIEWS              */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === "delivery_amendments" && (
        <div className="space-y-6">
          <div className="card p-5 border border-border space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-text-primary">
                  Bulk PO Delivery Amendments (Freight Re-Costing &amp; Tax Review)
                </h2>
                <p className="text-xs text-text-secondary">
                  Review requested changes to locked PO warehouses/addresses. Historical dispatches remain preserved.
                </p>
              </div>
              <Button size="sm" onClick={fetchDeliveryAmendments} disabled={amendLoading}>
                {amendLoading ? "Refreshing..." : "Refresh"}
              </Button>
            </div>

            {amendmentsList.length === 0 ? (
              <p className="text-xs text-text-muted py-6 text-center">No PO delivery amendment requests found.</p>
            ) : (
              <div className="space-y-3">
                {amendmentsList.map((a) => renderAmendmentCard(a))}
              </div>
            )}
          </div>

          <div className="card p-5 border border-border space-y-4">
            <h2 className="text-base font-black text-text-primary">
              Loose Order Post-Confirmation Address Change Requests ({addressChangesList.length})
            </h2>
            {addressChangesList.length === 0 ? (
              <p className="text-xs text-text-muted py-4 text-center">No loose address change requests found.</p>
            ) : (
              <div className="space-y-2.5">
                {addressChangesList.map((r) => (
                  <div key={r._id} className="p-3.5 rounded-xl border border-border bg-bg flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-text-primary">
                        {r.request_number} • Order: {r.order_number || r.order_id}
                      </div>
                      <div className="text-[11px] text-text-secondary">
                        Proposed PIN: <strong>{r.proposed_address?.pincode || "—"}</strong> • Address: {r.proposed_address?.line || r.proposed_address?.address || "—"}
                      </div>
                      <div className="text-[11px] text-text-muted">Reason: {r.reason}</div>
                    </div>
                    {r.status === "pending" ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={amendReviewingId === r._id}
                          onClick={() => handleReviewAddressChange(r._id, "approved")}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={amendReviewingId === r._id}
                          onClick={() => handleReviewAddressChange(r._id, "rejected")}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-200 text-slate-700">{r.status}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ADMIN / ACCOUNTS ORDER REVIEW & ACTION MODAL ────────────────────── */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden z-10">
            <div className="p-6 border-b border-border flex items-center justify-between">
            {(() => {
              const modalPartner = resolvePoPartnerMeta(selectedOrder);
              return (
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-black text-text-primary">
                      {modalPartner.isDirectEpc ? "EPC PO Order" : "Franchisee PO Order"}: {selectedOrder.po_number}
                    </h2>
                    <StatusBadge status={selectedOrder.status} />
                  </div>
                  <p className="text-xs text-text-muted mt-0.5">
                    {modalPartner.isDirectEpc ? (
                      <>
                        EPC: <strong className="text-text-primary">{modalPartner.epcName || "Solar EPC"}</strong>
                        {modalPartner.epcLocation && <> • <strong className="text-primary">{modalPartner.epcLocation}</strong></>}
                      </>
                    ) : (
                      <>
                        Partner: <strong className="text-text-primary">{selectedOrder.franchisee_id?.business_name || "Franchisee"}</strong>
                        {modalPartner.epcName && <> • EPC: <strong className="text-text-primary">{modalPartner.epcName}</strong></>}
                        {modalPartner.epcLocation && <> ({modalPartner.epcLocation})</>}
                      </>
                    )} • Plan: <strong className="text-primary">{selectedOrder.plan_id?.name || "Standard Plan"}</strong>
                  </p>
                  {/* Creator Attribution */}
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] text-text-muted font-bold">Initiated By:</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                      modalPartner.isDirectEpc
                        ? "bg-cyan-100 text-cyan-800 border border-cyan-200"
                        : modalPartner.isBde
                          ? "bg-blue-100 text-blue-800 border border-blue-200"
                          : "bg-purple-100 text-purple-800 border border-purple-200"
                    }`}>
                      {modalPartner.isDirectEpc ? "Direct EPC" : modalPartner.isBde ? "BDE" : "Franchisee Partner"}
                    </span>
                    {(modalPartner.epcName || selectedOrder.creator_name || selectedOrder.creator_code) && (
                      <span className="text-[11px] font-bold text-text-secondary">
                        ({modalPartner.isDirectEpc ? (modalPartner.epcName || selectedOrder.creator_name) : (selectedOrder.creator_name || selectedOrder.creator_code)})
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}
              <button
                onClick={() => setSelectedOrder(null)}
                className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors cursor-pointer"
              >
                <FaTimes size={16} />
              </button>
            </div>c

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* PO Type, Quota & Token Deposit Summary */}
              <div className="p-4 rounded-2xl bg-surface-hover/80 border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-text-primary uppercase tracking-wider text-[11px]">
                      PO Category:
                    </span>
                    {selectedOrder.po_category === "COMBINE_PO" || (selectedOrder.items?.[0]?.epc_allocations || []).length > 0 ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-800">
                        Combine PO (Multi-EPC)
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                        Single PO (Hub Stock)
                      </span>
                    )}
                  </div>

                  {selectedOrder.token_amount_paise > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-text-muted font-bold">Escrow Token:</span>
                      <span className="font-black text-emerald-600 text-xs">
                        ₹{Math.round(selectedOrder.token_amount_paise / 100).toLocaleString("en-IN")}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${selectedOrder.token_payment_status === "ADJUSTED"
                          ? "bg-blue-100 text-blue-800"
                          : selectedOrder.token_payment_status === "PAID"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}>
                        {selectedOrder.token_payment_status || "PENDING"}
                      </span>
                    </div>
                  )}
                </div>

                {selectedOrder.total_booked_quantity ? (
                  <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-border/50">
                    <div className="p-2 bg-surface rounded-xl border border-border">
                      <div className="text-[10px] text-text-muted">Total Booked</div>
                      <div className="font-black text-text-primary text-xs">{selectedOrder.total_booked_quantity} Kits</div>
                    </div>
                    <div className="p-2 bg-surface rounded-xl border border-border">
                      <div className="text-[10px] text-text-muted">Fulfilled (Loose)</div>
                      <div className="font-black text-blue-600 text-xs">{selectedOrder.fulfilled_quantity || 0} Kits</div>
                    </div>
                    <div className="p-2 bg-surface rounded-xl border border-border">
                      <div className="text-[10px] text-text-muted">Remaining Quota</div>
                      <div className="font-black text-emerald-600 text-xs">
                        {selectedOrder.remaining_quantity != null ? selectedOrder.remaining_quantity : selectedOrder.total_booked_quantity} Kits
                      </div>
                    </div>
                  </div>
                ) : selectedOrder.parent_po_id ? (
                  <div className="p-2.5 bg-surface rounded-xl border border-border flex items-center justify-between">
                    <span className="text-text-muted">Linked Parent PO:</span>
                    <span className="font-mono font-bold text-primary">{selectedOrder.parent_po_id.po_number || "Parent PO"}</span>
                    {selectedOrder.is_final_po_settlement && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                        Token -₹{Math.round((selectedOrder.token_adjusted_paise || 0) / 100).toLocaleString("en-IN")} Adjusted ✓
                      </span>
                    )}
                  </div>
                ) : null}
              </div>

              {/* PO Validity, Escrow Accounting & Expiry Penalty Snapshot */}
              {(() => {
                const expiryDate = selectedOrder.lock_expires_at || selectedOrder.expires_at;
                const daysLeft = expiryDate
                  ? Math.ceil((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
                  : null;
                const createdMs = new Date(selectedOrder.created_at || selectedOrder.createdAt || Date.now()).getTime();
                const daysElapsed = Math.max(0, Math.floor((Date.now() - createdMs) / (1000 * 60 * 60 * 24)));
                const tokenPaid = (selectedOrder.token_amount_paise || 0) / 100;
                const tokenAdjusted = (selectedOrder.token_adjusted_total_paise || selectedOrder.token_adjusted_paise || 0) / 100;
                const escrowBal = Math.max(0, (selectedOrder.token_balance_paise || (selectedOrder.token_amount_paise - (selectedOrder.token_adjusted_total_paise || selectedOrder.token_adjusted_paise || 0))) / 100);
                const bookedQty = Number(selectedOrder.total_booked_quantity || selectedOrder.total_quantity || selectedOrder.items?.[0]?.quantity || 0);
                const fulfilledQty = Number(selectedOrder.fulfilled_quantity || 0);
                const remainingQty = selectedOrder.remaining_quantity != null ? Number(selectedOrder.remaining_quantity) : Math.max(0, bookedQty - fulfilledQty);
                const perKitToken = bookedQty > 0 ? Math.round(tokenPaid / bookedQty) : 0;
                const liveProRataPenalty = remainingQty * perKitToken;
                const penaltyAmt = (selectedOrder.applicable_penalty_paise || 0) > 0
                  ? (selectedOrder.applicable_penalty_paise || 0) / 100
                  : Math.min(escrowBal, liveProRataPenalty);
                const refundableToken = (selectedOrder.refundable_token_paise || 0) > 0
                  ? (selectedOrder.refundable_token_paise || 0) / 100
                  : Math.max(0, escrowBal - penaltyAmt);

                return (
                  <div className="p-4 rounded-2xl bg-surface-hover/50 border-2 border-border/80 space-y-3">
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <span className="font-black text-text-primary uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                        <FaClock className="text-primary" /> PO Validity, Escrow &amp; Pro-Rata Penalty Lifecycle
                      </span>
                      <span className={`px-2 py-0.2 rounded text-[9px] font-black uppercase ${selectedOrder.settlement_status === "REFUNDED"
                          ? "bg-emerald-100 text-emerald-800"
                          : selectedOrder.settlement_status === "EXPIRED"
                            ? "bg-red-100 text-red-800"
                            : "bg-blue-100 text-blue-800"
                        }`}>
                        Settlement: {selectedOrder.settlement_status || "ACTIVE"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                      <div className="p-2.5 rounded-xl bg-surface border border-border">
                        <span className="text-[10px] text-text-muted block">Expiry &amp; Days</span>
                        <strong className="text-text-primary text-[11px] block">
                          {expiryDate ? new Date(expiryDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "30 Days SLA"}
                        </strong>
                        <span className="text-[9px] font-semibold text-text-muted">Day {daysElapsed} elapsed</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-surface border border-border">
                        <span className="text-[10px] text-text-muted block">Days to Expiry</span>
                        <strong className={`text-[11px] ${daysLeft != null && daysLeft <= 0
                            ? "text-red-600 font-black"
                            : daysLeft != null && daysLeft <= 7
                              ? "text-amber-600 font-black"
                              : "text-emerald-600 font-black"
                          }`}>
                          {daysLeft != null ? (daysLeft <= 0 ? "EXPIRED" : `${daysLeft} Days Left`) : "Active"}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-surface border border-border">
                        <span className="text-[10px] text-text-muted block">Per-Kit Token (Pro-Rata)</span>
                        <strong className="text-indigo-600 dark:text-indigo-400 text-[11px] block">
                          ₹{perKitToken.toLocaleString("en-IN")} / kit
                        </strong>
                        <span className="text-[9px] text-text-muted">
                          ₹{Math.round(tokenPaid).toLocaleString("en-IN")} ÷ {bookedQty} kits
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-surface border border-border">
                        <span className="text-[10px] text-text-muted block">
                          {(selectedOrder.applicable_penalty_paise || 0) > 0 ? "Applied Penalty" : "Live At-Risk Penalty"}
                        </span>
                        <strong className={`text-[11px] block ${penaltyAmt > 0 ? "text-red-600" : "text-emerald-600"}`}>
                          {penaltyAmt > 0 ? `-₹${Math.round(penaltyAmt).toLocaleString("en-IN")}` : "₹0"}
                        </strong>
                        <span className="text-[9px] text-text-muted">
                          {remainingQty === 0
                            ? "100% Fulfilled ✓"
                            : `${remainingQty} unpurchased × ₹${perKitToken.toLocaleString("en-IN")}`}
                        </span>
                      </div>
                    </div>

                    {tokenPaid > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface border border-border text-[11px]">
                        <span className="text-text-muted">
                          Escrow Balance: <strong className="text-text-primary">₹{Math.round(escrowBal).toLocaleString("en-IN")}</strong>
                          {fulfilledQty > 0 && remainingQty > 0 && (
                            <span className="ml-2 text-emerald-600 font-semibold">
                              (Penalty reduced by ₹{(fulfilledQty * perKitToken).toLocaleString("en-IN")} for {fulfilledQty} lifted kits)
                            </span>
                          )}
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          Est. Refundable Token: ₹{Math.round(refundableToken).toLocaleString("en-IN")}
                        </span>
                      </div>
                    )}

                    <div className="p-2.5 rounded-xl bg-surface border border-border/80 flex items-center justify-between text-[11px]">
                      <div>
                        <span className="text-text-muted">Token Accounting: </span>
                        <span>Paid <strong>₹{Math.round(tokenPaid).toLocaleString("en-IN")}</strong> • Adjusted <strong>₹{Math.round(tokenAdjusted).toLocaleString("en-IN")}</strong></span>
                      </div>
                      {refundableToken > 0 && (
                        <div className="font-black text-emerald-600">
                          Refundable Escrow: ₹{Math.round(refundableToken).toLocaleString("en-IN")}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Product Info */}
              <div className="space-y-2">
                <h4 className="font-bold text-text-primary uppercase tracking-wider text-[11px]">
                  Ordered Solar Kit
                </h4>
                <div className="p-3.5 rounded-xl bg-surface-hover border border-border flex items-center justify-between">
                  <div>
                    <div className="font-bold text-sm text-text-primary">
                      {selectedOrder.items?.[0]?.item_name || "Solar Kit"}
                    </div>
                    <div className="text-[10px] text-text-muted">
                      Total Units: <strong className="text-text-primary">{selectedOrder.total_quantity || selectedOrder.items?.[0]?.quantity || 0} Kits</strong>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-text-muted">Grand Total Payable</div>
                    <div className="text-base font-black text-primary">
                      ₹{((selectedOrder.grand_total_paise || 0) / 100).toLocaleString("en-IN")}
                    </div>
                  </div>
                </div>
              </div>

              {/* EPC Allocations Table */}
              <div className="space-y-2">
                <h4 className="font-bold text-text-primary uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <FaUsers size={12} className="text-primary" /> EPC Buyer Quantity & Payment Receipt Verification
                </h4>
                <div className="border border-border rounded-xl overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-surface-hover border-b border-border text-[10px] font-black uppercase text-text-muted">
                      <tr>
                        <th className="py-2.5 px-3">EPC Buyer Company</th>
                        <th className="py-2.5 px-3">GSTIN</th>
                        <th className="py-2.5 px-3 text-center">Allocated Kits</th>
                        <th className="py-2.5 px-3 text-center">Payment Status</th>
                        <th className="py-2.5 px-3 text-right">Verification Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(selectedOrder.items?.[0]?.epc_allocations || []).map((alloc, aIdx) => {
                        const buyerId = alloc.epc_buyer_id?._id || alloc.epc_buyer_id;
                        const isVerifying = verifyingEpcReceipt?.epcBuyerId === buyerId?.toString();
                        const payStatus = alloc.payment_status || "PENDING";
                        const statusBadge = {
                          PENDING: { label: "Pending", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
                          RECEIPT_SUBMITTED: { label: "Receipt Submitted", cls: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300" },
                          VERIFIED: { label: "Verified ✓", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
                          PAID: { label: "Paid ✓", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
                        }[payStatus] || { label: payStatus, cls: "bg-gray-100 text-gray-800" };

                        return (
                          <tr key={aIdx} className="hover:bg-surface-hover/50 transition-colors">
                            <td className="py-2.5 px-3 font-bold text-text-primary text-xs">
                              {alloc.company_name || alloc.buyer_name}
                              {alloc.payment_notes && (
                                <div className="text-[10px] text-danger font-medium mt-0.5">{alloc.payment_notes}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-text-muted text-[11px]">{alloc.gstin || "N/A"}</td>
                            <td className="py-2.5 px-3 text-center font-black text-primary text-xs">
                              {alloc.allocated_quantity} Kits
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {alloc.payment_receipt_url && (
                                  <a
                                    href={
                                      alloc.payment_receipt_url.startsWith("http")
                                        ? alloc.payment_receipt_url
                                        : `${(import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/api\/?$/, "")}${alloc.payment_receipt_url.startsWith("/") ? "" : "/"}${alloc.payment_receipt_url}`
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-primary/10 text-primary border border-primary/20 hover:bg-primary hover:text-white transition-all inline-flex items-center gap-1"
                                  >
                                    View Receipt
                                  </a>
                                )}
                                {payStatus === "RECEIPT_SUBMITTED" && (
                                  <>
                                    <button
                                      disabled={isVerifying}
                                      onClick={() => handleVerifyEpcReceipt(selectedOrder._id, buyerId?.toString(), "verify")}
                                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      {isVerifying && verifyingEpcReceipt?.action === "verify" ? "..." : "✓ Verify"}
                                    </button>
                                    <button
                                      disabled={isVerifying}
                                      onClick={() => {
                                        const note = window.prompt("Rejection reason (shown to EPC buyer):");
                                        if (note !== null) handleVerifyEpcReceipt(selectedOrder._id, buyerId?.toString(), "reject", note);
                                      }}
                                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-red-100 text-red-700 border border-red-200 hover:bg-red-600 hover:text-white transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      {isVerifying && verifyingEpcReceipt?.action === "reject" ? "..." : "✕ Reject"}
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
                </div>
              </div>

              {/* Linked Drawdown Repeat Orders Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-text-primary uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <FaShoppingCart size={12} className="text-primary" /> Linked Drawdown Repeat Orders
                  </h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                    {(selectedOrder.linked_repeat_orders || []).length} Drawdown(s) Placed
                  </span>
                </div>

                {(selectedOrder.linked_repeat_orders || []).length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-surface-hover/50 border border-border text-center text-text-muted text-[11px]">
                    No drawdown repeat orders have been placed against this PO yet.
                  </div>
                ) : (
                  <div className="border border-border rounded-xl overflow-hidden shadow-2xs">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-hover border-b border-border text-[10px] font-black uppercase text-text-muted">
                        <tr>
                          <th className="py-2.5 px-3">Order Number & Date</th>
                          <th className="py-2.5 px-3">Buyer Partner</th>
                          <th className="py-2.5 px-3 text-center">Kits Drawn</th>
                          <th className="py-2.5 px-3">Net Payable (₹)</th>
                          <th className="py-2.5 px-3">Bank UTR</th>
                          <th className="py-2.5 px-3 text-right">Payment Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {selectedOrder.linked_repeat_orders.map((child, cIdx) => {
                          const isChildPaid = ["PAID", "CONFIRMED", "PROCESSING", "DISPATCHED", "DELIVERED", "COMPLETED"].includes(child.status);
                          const childTotal = (child.net_payable_paise || child.grand_total_paise || 0) / 100;
                          const buyerName = child.created_by_role === "SOLAR_EPC" || child.epc_id
                            ? (child.epc_id?.name || child.epc_id?.company_name || "Solar EPC")
                            : (child.franchisee_id?.business_name || "Franchisee Partner");

                          return (
                            <tr key={cIdx} className="hover:bg-surface-hover/50 transition-colors">
                              <td className="py-2.5 px-3 font-mono font-bold text-xs text-text-primary">
                                {child.order_number || child.po_number}
                                <div className="text-[9px] text-text-muted font-sans font-normal">
                                  {new Date(child.created_at || child.createdAt).toLocaleDateString("en-IN", {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric"
                                  })}
                                </div>
                              </td>

                              <td className="py-2.5 px-3 font-bold text-text-primary text-xs">
                                {buyerName}
                                <span className="block text-[9px] text-text-muted font-normal">
                                  {child.created_by_role === "SOLAR_EPC" ? "Onboarded EPC" : "Franchisee"}
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-center font-black text-primary text-xs">
                                {child.total_quantity || child.items?.[0]?.quantity || 1} Kits
                              </td>

                              <td className="py-2.5 px-3 font-mono font-black text-text-primary text-xs">
                                ₹{childTotal.toLocaleString("en-IN")}
                              </td>

                              <td className="py-2.5 px-3 font-mono text-[11px] text-text-muted">
                                {child.payment_reference || child.offline_payment?.utr_number || "—"}
                              </td>

                              <td className="py-2.5 px-3 text-right">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  isChildPaid
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                                }`}>
                                  {isChildPaid ? "✓ Paid & Cleared" : "⏳ Pending Clearance"}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Workflow Action Buttons */}
              <div className="pt-4 border-t border-border space-y-3">
                <h4 className="font-bold text-text-primary uppercase tracking-wider text-[11px]">
                  Workflow Actions
                </h4>
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Approve / Reject */}
                  {["SUBMITTED", "PENDING_APPROVAL"].includes(selectedOrder.status) && (
                    <>
                      <button
                        onClick={() => handleApprovePo(selectedOrder._id)}
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs"
                      >
                        ✓ Approve Purchase Order
                      </button>
                      <button
                        onClick={() => handleRejectPo(selectedOrder._id)}
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-xs"
                      >
                        ✕ Reject PO
                      </button>
                    </>
                  )}

                  {/* Payment Confirmation */}
                  {["APPROVED", "AWAITING_PAYMENT"].includes(selectedOrder.status) && (
                    <button
                      onClick={() => setShowPaymentModal(true)}
                      disabled={actionLoading}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                      <FaMoneyBillWave size={12} /> Confirm Accounts Payment
                    </button>
                  )}

                  {/* Dispatch */}
                  {["PAID", "STOCK_ALLOCATED", "PROCESSING"].includes(selectedOrder.status) && (
                    <button
                      onClick={() => handleDispatchPo(selectedOrder._id)}
                      disabled={actionLoading}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                      <FaTruck size={12} /> Mark as Dispatched
                    </button>
                  )}

                  {/* Deliver */}
                  {selectedOrder.status === "DISPATCHED" && (
                    <button
                      onClick={() => handleDeliverPo(selectedOrder._id)}
                      disabled={actionLoading}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                      <FaCheckCircle size={12} /> Mark Delivered
                    </button>
                  )}

                  {/* 8-Step Journey Direct Action */}
                  <button
                    onClick={() => {
                      setJourneyOrder(selectedOrder);
                      setJourneyProduct(selectedOrder.items?.[0]);
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-primary hover:opacity-95 text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5"
                  >
                    <FaTruckMoving size={12} /> 8-Step Journey ({getStageBadgeText(selectedOrder.status)})
                  </button>

                  {/* Manual Settle & Expire PO Action */}
                  {!["EXPIRED", "CANCELLED", "COMPLETED"].includes(selectedOrder.status) && (
                    <button
                      onClick={() => handleSettlePoExpiry(selectedOrder._id)}
                      disabled={actionLoading}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                      <FaExclamationTriangle size={12} /> Settle & Expire PO
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PAYMENT CONFIRMATION SUB-MODAL ──────────────────────────────────── */}
      {showPaymentModal && selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="relative w-full max-w-md rounded-2xl bg-surface border border-border shadow-2xl p-6 space-y-4">
            <h3 className="text-base font-black text-text-primary flex items-center gap-2">
              <FaMoneyBillWave className="text-emerald-600" /> Confirm Accounts Payment
            </h3>
            <p className="text-xs text-text-muted">
              Verify receipt of payment for PO <strong>{selectedOrder.po_number}</strong> (Amount: <strong>₹{((selectedOrder.grand_total_paise || 0) / 100).toLocaleString("en-IN")}</strong>).
            </p>

            <form onSubmit={handleConfirmPayment} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-muted uppercase mb-1">
                  Bank / UTR Reference Number
                </label>
                <input
                  type="text"
                  required
                  value={paymentRefInput}
                  onChange={(e) => setPaymentRefInput(e.target.value)}
                  placeholder="e.g. UTR-2026-998811"
                  className="w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border border-border bg-surface text-text-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-border text-text-muted hover:bg-surface-hover cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-primary text-white hover:opacity-90 cursor-pointer"
                >
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── APPROVE & SETTLE PO REFUND MODAL ─────────────────────────────── */}
      {selectedRefundApprove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="relative w-full max-w-lg rounded-3xl bg-surface border border-border shadow-2xl p-6 space-y-5 animate-in fade-in duration-300">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2.5 bg-emerald-500/10 rounded-xl text-emerald-600 border border-emerald-500/20">
                  <FaCheckCircle size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-text-primary">
                    Approve & Settle Token Refund
                  </h3>
                  <div className="text-xs text-text-muted mt-0.5">
                    PO Order: <strong className="font-mono text-text-primary">{selectedRefundApprove.po_number || selectedRefundApprove.po_id?.po_number}</strong>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedRefundApprove(null)}
                className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors cursor-pointer"
              >
                <FaTimes size={16} />
              </button>
            </div>

            {/* Payout Summary Banner */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-transparent border border-emerald-500/20 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black text-text-muted uppercase tracking-wider block">Net Approved Payout</span>
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  ₹{Math.round((selectedRefundApprove.refundable_amount_paise || 0) / 100).toLocaleString("en-IN")}
                </span>
                <div className="text-[10px] text-text-muted mt-0.5">
                  Token: ₹{Math.round((selectedRefundApprove.token_paid_paise || 0) / 100).toLocaleString("en-IN")} • Penalty: -₹{Math.round((selectedRefundApprove.penalty_paise || 0) / 100).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-text-muted font-bold block">Requester Role</span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-surface text-text-primary border border-border shadow-2xs">
                  {selectedRefundApprove.requester_role || "PARTNER"}
                </span>
                <div className="text-xs font-bold text-text-primary mt-1 truncate max-w-[140px]">
                  {selectedRefundApprove.requester_name}
                </div>
              </div>
            </div>

            {/* Beneficiary Bank Details Card */}
            {selectedRefundApprove.bank_details ? (
              <div className="p-3.5 rounded-2xl bg-surface-hover border border-border space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 text-text-secondary font-black uppercase text-[10px] tracking-wider">
                  <FaUniversity className="text-primary" /> Verified Beneficiary Bank Account
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div>
                    <span className="text-text-muted block text-[10px]">Bank Name</span>
                    <strong className="text-text-primary">{selectedRefundApprove.bank_details.bank_name || "N/A"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[10px]">Account Holder</span>
                    <strong className="text-text-primary">{selectedRefundApprove.bank_details.account_holder_name || "N/A"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[10px]">Account Number</span>
                    <strong className="font-mono text-text-primary">{selectedRefundApprove.bank_details.account_number || "N/A"}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[10px]">IFSC Code</span>
                    <strong className="font-mono text-text-primary">{selectedRefundApprove.bank_details.ifsc_code || "N/A"}</strong>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 font-medium">
                Warning: No bank details attached. Payout will be tracked manually.
              </div>
            )}

            {/* Settlement Payout Form */}
            <form onSubmit={handleApproveRefund} className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-text-secondary uppercase tracking-wider mb-1">
                    Disbursement Mode *
                  </label>
                  <select
                    value={approveForm.payment_method}
                    onChange={(e) => setApproveForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border border-border bg-surface text-text-primary cursor-pointer focus:outline-none focus:border-primary"
                  >
                    <option value="RTGS">RTGS Transfer</option>
                    <option value="NEFT">NEFT Transfer</option>
                    <option value="IMPS">IMPS Immediate</option>
                    <option value="UPI">UPI Direct</option>
                    <option value="BANK_TRANSFER">Bank Wire / Transfer</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-text-secondary uppercase tracking-wider mb-1">
                    Bank Transaction UTR / Ref *
                  </label>
                  <input
                    type="text"
                    required
                    value={approveForm.payment_reference}
                    onChange={(e) => setApproveForm(prev => ({ ...prev, payment_reference: e.target.value }))}
                    placeholder="e.g. UTR-2026-998811"
                    className="w-full px-3.5 py-2 rounded-xl text-xs font-bold border border-border bg-surface text-text-primary focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-text-secondary uppercase tracking-wider mb-1">
                  Settlement & Payout Notes (Optional)
                </label>
                <input
                  type="text"
                  value={approveForm.approval_notes}
                  onChange={(e) => setApproveForm(prev => ({ ...prev, approval_notes: e.target.value }))}
                  placeholder="e.g. Disbursed post SLA audit and 10% penalty deduction"
                  className="w-full px-3.5 py-2 rounded-xl text-xs font-semibold border border-border bg-surface text-text-primary focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setSelectedRefundApprove(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold border border-border text-text-muted hover:bg-surface-hover cursor-pointer transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer transition-all"
                >
                  {actionLoading ? "Processing..." : "Confirm & Settle Payout"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── REJECT PO REFUND MODAL ────────────────────────────────────────── */}
      {selectedRefundReject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="relative w-full max-w-md rounded-3xl bg-surface border border-border shadow-2xl p-6 space-y-4 animate-in fade-in duration-300">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2.5 bg-red-500/10 rounded-xl text-red-600 border border-red-500/20">
                  <FaBan size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-text-primary">
                    Reject Refund Request
                  </h3>
                  <div className="text-xs text-text-muted mt-0.5">
                    PO Order: <strong className="font-mono text-text-primary">{selectedRefundReject.po_number || selectedRefundReject.po_id?.po_number}</strong>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedRefundReject(null)}
                className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors cursor-pointer"
              >
                <FaTimes size={16} />
              </button>
            </div>

            <p className="text-xs text-text-secondary">
              Please enter the mandatory reason for declining this refund request. This explanation will be logged and visible to the applicant.
            </p>

            <form onSubmit={handleRejectRefund} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-text-secondary uppercase tracking-wider mb-1">
                  Rejection Reason *
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder="e.g. Committed kits quota not eligible for refund; PO was cancelled due to partner breach."
                  className="w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-border bg-surface text-text-primary focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setSelectedRefundReject(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold border border-border text-text-muted hover:bg-surface-hover cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-xl text-xs font-black bg-red-600 hover:bg-red-700 text-white shadow-md cursor-pointer"
                >
                  {actionLoading ? "Rejecting..." : "Confirm Rejection"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── VIEW REFUND DETAILS MODAL ─────────────────────────────────────── */}
      {viewingRefund && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden animate-in fade-in duration-300">
            <div className="p-6 border-b border-border flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black text-text-primary">
                    Refund Claim Details: {viewingRefund.po_number || viewingRefund.po_id?.po_number}
                  </h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${viewingRefund.status === "PROCESSED"
                      ? "bg-emerald-100 text-emerald-800"
                      : viewingRefund.status === "APPROVED"
                        ? "bg-blue-100 text-blue-800"
                        : viewingRefund.status === "REJECTED"
                          ? "bg-red-100 text-red-800"
                          : "bg-amber-100 text-amber-800"
                    }`}>
                    {viewingRefund.status}
                  </span>
                </div>
                <p className="text-xs text-text-muted mt-0.5">
                  Requested on {new Date(viewingRefund.created_at || viewingRefund.createdAt).toLocaleString("en-IN")}
                </p>
              </div>
              <button
                onClick={() => setViewingRefund(null)}
                className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors cursor-pointer"
              >
                <FaTimes size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Requester & Quota Information */}
              <div className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-surface-hover/60 border border-border">
                <div>
                  <span className="text-[10px] text-text-muted uppercase font-bold block">Applicant</span>
                  <div className="font-bold text-text-primary mt-0.5">{viewingRefund.requester_name}</div>
                  <div className="text-[11px] text-text-muted">{viewingRefund.requester_phone || viewingRefund.requester_email || "—"}</div>
                  <span className="inline-block mt-1 px-2 py-0.2 rounded text-[9px] font-black uppercase bg-surface text-text-primary border border-border">
                    Role: {viewingRefund.requester_role}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-text-muted uppercase font-bold block">Kit Fulfillment</span>
                  <div className="font-bold text-text-primary mt-0.5">
                    {viewingRefund.committed_quantity || viewingRefund.po_id?.total_booked_quantity || 0} Total Kits Committed
                  </div>
                  <div className="text-[11px] text-emerald-600 font-bold">
                    ✓ {viewingRefund.purchased_quantity || viewingRefund.po_id?.fulfilled_quantity || 0} Kits Fulfilled
                  </div>
                  <div className="text-[11px] text-amber-600 font-bold">
                    ⚡ {viewingRefund.unpurchased_quantity || 0} Kits Unpurchased
                  </div>
                </div>
              </div>

              {/* Financial Breakdown Table */}
              <div className="space-y-2">
                <h4 className="font-black text-text-primary uppercase tracking-wider text-[11px]">
                  Token Accounting & Penalty Calculation
                </h4>
                <div className="p-4 rounded-2xl bg-surface-hover/40 border border-border space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-muted">Initial Commitment Token Paid:</span>
                    <strong className="text-text-primary">₹{Math.round((viewingRefund.token_paid_paise || 0) / 100).toLocaleString("en-IN")}</strong>
                  </div>
                  {viewingRefund.token_adjusted_paise > 0 && (
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-text-muted">Adjusted Against Previous Kits:</span>
                      <strong className="text-blue-600">-₹{Math.round(viewingRefund.token_adjusted_paise / 100).toLocaleString("en-IN")}</strong>
                    </div>
                  )}
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-muted">Available Escrow Balance:</span>
                    <strong className="text-text-primary">₹{Math.round((viewingRefund.token_escrow_balance_paise || 0) / 100).toLocaleString("en-IN")}</strong>
                  </div>
                  <div className="flex justify-between items-center text-xs pt-1 border-t border-border">
                    <span className="text-red-600 font-semibold">
                      Applicable Expiry Penalty ({viewingRefund.penalty_type} {viewingRefund.penalty_rate ? `@ ${viewingRefund.penalty_rate}%` : ""}):
                    </span>
                    <strong className="text-red-600">-₹{Math.round((viewingRefund.penalty_paise || 0) / 100).toLocaleString("en-IN")}</strong>
                  </div>
                  <div className="flex justify-between items-center text-sm pt-2 border-t-2 border-border font-black">
                    <span className="text-text-primary">Net Refundable Balance:</span>
                    <span className="text-emerald-600 text-base">
                      ₹{Math.round((viewingRefund.refundable_amount_paise || 0) / 100).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bank Details */}
              {viewingRefund.bank_details && (
                <div className="space-y-2">
                  <h4 className="font-black text-text-primary uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <FaUniversity className="text-primary" /> Payout Bank Beneficiary
                  </h4>
                  <div className="p-3.5 rounded-2xl bg-surface-hover/80 border border-border grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-text-muted block text-[10px]">Bank Name</span>
                      <strong className="text-text-primary">{viewingRefund.bank_details.bank_name || "N/A"}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">Account Holder</span>
                      <strong className="text-text-primary">{viewingRefund.bank_details.account_holder_name || "N/A"}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">Account Number</span>
                      <strong className="font-mono text-text-primary">{viewingRefund.bank_details.account_number || "N/A"}</strong>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">IFSC Code</span>
                      <strong className="font-mono text-text-primary">{viewingRefund.bank_details.ifsc_code || "N/A"}</strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Payout Details (if approved / processed) */}
              {viewingRefund.payout_details && viewingRefund.payout_details.payment_reference && (
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-1.5">
                  <span className="text-[10px] font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-wider block">
                    ✓ Accounts Settlement Record
                  </span>
                  <div className="text-xs">
                    UTR / Reference: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{viewingRefund.payout_details.payment_reference}</strong>
                  </div>
                  <div className="text-[11px] text-text-muted">
                    Mode: <strong>{viewingRefund.payout_details.payment_method || "RTGS"}</strong> • Disbursed: {viewingRefund.payout_details.processed_at ? new Date(viewingRefund.payout_details.processed_at).toLocaleString("en-IN") : "Recorded"}
                  </div>
                </div>
              )}

              {/* Rejection Note (if rejected) */}
              {viewingRefund.rejection_reason && (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 space-y-1">
                  <span className="text-[10px] font-black text-red-800 dark:text-red-300 uppercase tracking-wider block">
                    ✕ Decline / Rejection Reason
                  </span>
                  <p className="text-xs text-red-700 dark:text-red-300 font-medium">
                    {viewingRefund.rejection_reason}
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-border flex justify-end">
              <button
                onClick={() => setViewingRefund(null)}
                className="px-5 py-2 rounded-xl text-xs font-black bg-primary text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── INLINE WAREHOUSE / DELIVERY AMENDMENT REVIEW MODAL ─────────────────── */}
      {inlineAmendPo && (() => {
        const modalAmends = getPendingAmendmentsForOrder(inlineAmendPo);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden z-10">
              <div className="p-5 border-b border-border flex items-center justify-between">
                <div>
                  <h2 className="text-base font-black text-text-primary flex items-center gap-2">
                    <FaExclamationTriangle className="text-amber-500" />
                    Warehouse / Delivery Change Request — {inlineAmendPo.po_number}
                  </h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Review requested warehouse/location change &amp; freight/tax impact before approving dispatch.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInlineAmendPo(null)}
                  className="p-2 rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <FaTimes size={16} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {modalAmends.length > 0 ? (
                  modalAmends.map((a) => renderAmendmentCard(a, inlineAmendPo))
                ) : (
                  <p className="text-xs text-text-muted text-center py-6">
                    No pending warehouse amendment requests remain for this PO.
                  </p>
                )}
              </div>
              <div className="p-4 border-t border-border flex justify-end">
                <button
                  type="button"
                  onClick={() => setInlineAmendPo(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-border hover:bg-surface-hover text-text-primary cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {amendmentMapModal && (
        <AmendmentLocationMapModal
          amendment={amendmentMapModal.amendment}
          initialFocus={amendmentMapModal.initialFocus}
          onClose={() => setAmendmentMapModal(null)}
        />
      )}
    </div>
  );
}
