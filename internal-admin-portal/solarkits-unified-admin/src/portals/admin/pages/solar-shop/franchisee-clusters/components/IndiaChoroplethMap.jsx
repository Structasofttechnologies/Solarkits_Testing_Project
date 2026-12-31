import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import * as d3Geo from 'd3-geo';
import {
  FiZoomIn,
  FiZoomOut,
  FiRefreshCw,
  FiMapPin,
  FiAlertCircle,
  FiLayers,
  FiShield,
  FiUser,
  FiX,
} from 'react-icons/fi';

// Module-level singleton promise so the 3.9MB India districts GeoJSON is downloaded & parsed only once per browser session
let cachedIndiaGeoData = null;
let inflightIndiaGeoPromise = null;

function loadIndiaDistrictsGeo() {
  if (cachedIndiaGeoData) return Promise.resolve(cachedIndiaGeoData);
  if (inflightIndiaGeoPromise) return inflightIndiaGeoPromise;
  inflightIndiaGeoPromise = fetch('/geojson/india_districts.json', { cache: 'force-cache' })
    .then((res) => {
      if (!res.ok) throw new Error('Failed to load India district GeoJSON');
      return res.json();
    })
    .then((data) => {
      cachedIndiaGeoData = data;
      return data;
    })
    .catch((err) => {
      inflightIndiaGeoPromise = null;
      throw err;
    });
  return inflightIndiaGeoPromise;
}

// ── State Code & Center Mapping for All 36 States/UTs of India ─────────────
const STATE_INFO = {
  'Gujarat': { code: 'GJ', center: [71.577, 22.7] },
  'Maharashtra': { code: 'MH', center: [76.094, 19.455] },
  'Madhya Pradesh': { code: 'MP', center: [78.284, 23.541] },
  'Rajasthan': { code: 'RJ', center: [73.852, 26.578] },
  'Uttar Pradesh': { code: 'UP', center: [80.591, 26.922] },
  'Karnataka': { code: 'KA', center: [76.168, 14.7] },
  'Tamil Nadu': { code: 'TN', center: [78.406, 11.011] },
  'Kerala': { code: 'KL', center: [76.412, 10.449] },
  'Telangana': { code: 'TG', center: [79.007, 17.798] },
  'Andhra Pradesh': { code: 'AP', center: [79.942, 15.753] },
  'Odisha': { code: 'OD', center: [84.42, 20.511] },
  'Chhattisgarh': { code: 'CG', center: [82.029, 21.254] },
  'West Bengal': { code: 'WB', center: [87.961, 23.82] },
  'Bihar': { code: 'BR', center: [85.607, 25.68] },
  'Jharkhand': { code: 'JH', center: [85.552, 23.655] },
  'Punjab': { code: 'PB', center: [75.416, 30.841] },
  'Haryana': { code: 'HR', center: [76.346, 29.196] },
  'Himachal Pradesh': { code: 'HP', center: [77.249, 31.924] },
  'Uttarakhand': { code: 'UK', center: [79.214, 30.156] },
  'Jammu and Kashmir': { code: 'JK', center: [74.86, 33.643] },
  'Ladakh': { code: 'LA', center: [76.807, 34.946] },
  'Assam': { code: 'AS', center: [92.82, 26.359] },
  'Arunachal Pradesh': { code: 'AR', center: [94.668, 28.043] },
  'Meghalaya': { code: 'ML', center: [91.277, 25.54] },
  'Manipur': { code: 'MN', center: [93.872, 24.73] },
  'Mizoram': { code: 'MZ', center: [92.832, 23.31] },
  'Nagaland': { code: 'NL', center: [94.464, 26.06] },
  'Tripura': { code: 'TR', center: [91.747, 23.754] },
  'Sikkim': { code: 'SK', center: [88.474, 27.565] },
  'Goa': { code: 'GA', center: [74.058, 15.364] },
  'Delhi': { code: 'DL', center: [77.114, 28.645] },
  'Chandigarh': { code: 'CH', center: [76.779, 30.725] },
  'Andaman and Nicobar Islands': { code: 'AN', center: [92.954, 11.289] },
  'Lakshadweep': { code: 'LD', center: [73.038, 8.271] },
  'Puducherry': { code: 'PY', center: [79.877, 11.643] },
  'Dadra and Nagar Haveli and Daman and Diu': { code: 'DN', center: [72.982, 20.235] },
};

// Clean name string with spelling normalizations for fuzzy matching
const clean = (s) =>
  (s || '')
    .toLowerCase()
    .replace(/bhoomi/g, 'bhumi')
    .replace(/[^a-z0-9]/g, '');

// GeoJSON district name -> DB GeoLevel2 cleaned name aliases
const GEOJSON_DISTRICT_ALIASES = {
  ahmadabad: 'ahmedabad',
  amd: 'ahmedabad',
  arvalli: 'aravalli',
  baroda: 'vadodara',
  broach: 'bharuch',
  dohad: 'dahod',
  thedangs: 'dang',
  dangs: 'dang',
  panchmahals: 'panchmahal',
  kutch: 'kachchh',
  mahesana: 'mehsana',
  chhotaudepur: 'chhotaudaipur',
  bangalore: 'bengaluru',
  bengaluru: 'bengaluruurban',
  gurgaon: 'gurugram',
  mysore: 'mysuru',
  belgaum: 'belagavi',
  gulbarga: 'kalaburagi',
  shimoga: 'shivamogga',
  allahabad: 'prayagraj',
  faizabad: 'ayodhya',
  calicut: 'kozhikode',
  trivandrum: 'thiruvananthapuram',
  pondicherry: 'puducherry',
  tuticorin: 'thoothukudi',
  thoothukkudi: 'thoothukudi',
  subarnapur: 'sonepur',
  uttarbastarkanker: 'kanker',
  nabarangapur: 'nabarangpur',
  spsnellore: 'sripottisriramulunellore',
  dakshinbastardantewada: 'dantewada',
  komarambheem: 'kumurambheem',
  kabeerdham: 'kabirdham',
  bametara: 'bemetara',
  unokoti: 'unakoti',
  lakhimpurkheri: 'kheri',
  shrawasti: 'shravasti',
  koriya: 'korea',
  punch: 'poonch',
  shopiyan: 'shopian',
  delhi: 'newdelhi',
};

const canonicalDistrict = (s) => {
  const c = clean(
    String(s || '').replace(/\b(district|dist|city|urban|rural|division|taluka|tehsil)\b/gi, ' ')
  );
  return GEOJSON_DISTRICT_ALIASES[c] || c;
};

// ── Vibrant High-Contrast Cluster Territory Color Palette ───────────────────
// Used for Map 1: Created Clusters View (Colors each cluster across all its member districts)
export const CLUSTER_PALETTE = [
  { fill: '#2563eb', border: '#1d4ed8', text: '#1e3a8a', bg: '#dbeafe', name: 'Sapphire Blue' },
  { fill: '#059669', border: '#047857', text: '#064e3b', bg: '#d1fae5', name: 'Emerald Green' },
  { fill: '#7c3aed', border: '#6d28d9', text: '#4c1d95', bg: '#ede9fe', name: 'Royal Purple' },
  { fill: '#ea580c', border: '#c2410c', text: '#7c2d12', bg: '#ffedd5', name: 'Sunburst Orange' },
  { fill: '#0891b2', border: '#0e7490', text: '#164e63', bg: '#cffafe', name: 'Electric Cyan' },
  { fill: '#db2777', border: '#be185d', text: '#831843', bg: '#fce7f3', name: 'Ruby Pink' },
  { fill: '#0d9488', border: '#0f766e', text: '#134e4a', bg: '#ccfbf1', name: 'Deep Teal' },
  { fill: '#d97706', border: '#b45309', text: '#78350f', bg: '#fef3c7', name: 'Amber Gold' },
  { fill: '#4f46e5', border: '#4338ca', text: '#312e81', bg: '#e0e7ff', name: 'Classic Indigo' },
  { fill: '#65a30d', border: '#4d7c0f', text: '#365314', bg: '#ecfccb', name: 'Lime Green' },
  { fill: '#e11d48', border: '#be123c', text: '#881337', bg: '#ffe4e6', name: 'Crimson Rose' },
  { fill: '#0284c7', border: '#0369a1', text: '#0c4a6e', bg: '#e0f2fe', name: 'Sky Cerulean' },
];

export const getClusterTheme = (identifier) => {
  if (!identifier) return CLUSTER_PALETTE[0];
  const str = String(identifier);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % CLUSTER_PALETTE.length;
  return CLUSTER_PALETTE[index];
};

export default function IndiaChoroplethMap({
  districtsData = [],
  activeFranchiseeLegends = [],
  clustersList = [],
  mapViewMode = 'clusters', // 'clusters' (Map 1) | 'franchisees' (Map 2)
  selectedState = '',
  selectedCluster = '',
  selectedStatus = 'all',
  selectedBde = '',
  searchDistrict = '',
  onDistrictClick,
  showClusterNumbering = false,
  showKitCounts = false,
  showTerritoryCounts = false,
  countLabel = 'EPCs',
  stateCounts = [],
  clusterCounts = [],
  activeTerritoryTab = 'states',
}) {
  const [geoData, setGeoData] = useState(null);
  const [loadingGeo, setLoadingGeo] = useState(true);
  const [errorGeo, setErrorGeo] = useState(null);

  // Zoom & Pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Hover Tooltip state
  const [hoveredDistrict, setHoveredDistrict] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [isLegendOpen, setIsLegendOpen] = useState(false);

  const svgRef = useRef(null);
  const containerRef = useRef(null);

  // Base dimensions of the SVG projection
  const width = 800;
  const height = 900;

  // Load GeoJSON on mount (cached across tab switches)
  useEffect(() => {
    let isMounted = true;
    if (cachedIndiaGeoData) {
      setGeoData(cachedIndiaGeoData);
      setLoadingGeo(false);
      return;
    }
    setLoadingGeo(true);
    loadIndiaDistrictsGeo()
      .then((data) => {
        if (isMounted) {
          setGeoData(data);
          setLoadingGeo(false);
        }
      })
      .catch((err) => {
        console.error('Error loading GeoJSON:', err);
        if (isMounted) {
          setErrorGeo(err.message);
          setLoadingGeo(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Separate genuine 726 district features from the 34 state-level boundary overlays in GeoJSON
  const { districtFeatures, stateBoundaries } = useMemo(() => {
    if (!geoData?.features) return { districtFeatures: [], stateBoundaries: [] };
    const dFeatures = [];
    const sBoundaries = [];
    for (const f of geoData.features) {
      if (f.properties?.district && f.properties.district.trim()) {
        dFeatures.push(f);
      } else {
        sBoundaries.push(f);
      }
    }
    return { districtFeatures: dFeatures, stateBoundaries: sBoundaries };
  }, [geoData]);

  // Projection setup for India
  const { projection, pathGenerator } = useMemo(() => {
    if (!geoData) return { projection: null, pathGenerator: null };

    // Standard India Mercator Projection centered around [82.5, 22.5]
    const proj = d3Geo
      .geoMercator()
      .center([82.5, 22.5])
      .scale(1200)
      .translate([width / 2, height / 2]);

    const pathGen = d3Geo.geoPath().projection(proj);
    return { projection: proj, pathGenerator: pathGen };
  }, [geoData]);

  // Index districts data by cleaned + aliased name and state (merging counts instead of overwriting with 0)
  const districtLookup = useMemo(() => {
    const map = new Map();
    const upsertEntry = (key, incoming) => {
      if (!key) return;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, incoming);
        return;
      }
      const existingCnt = Number(existing.epc_count ?? 0);
      const incomingCnt = Number(incoming.epc_count ?? 0);
      const bestCnt = Math.max(existingCnt, incomingCnt);
      map.set(key, {
        ...existing,
        ...incoming,
        cluster_id: existing.cluster_id || incoming.cluster_id,
        cluster_name: existing.cluster_name || incoming.cluster_name,
        cluster_code: existing.cluster_code || incoming.cluster_code,
        cluster_color: existing.cluster_color || incoming.cluster_color,
        epc_count: existing.epc_count !== undefined || incoming.epc_count !== undefined ? bestCnt : undefined,
      });
    };

    for (const d of districtsData) {
      const dClean = clean(d.district_name);
      const dCanon = canonicalDistrict(d.district_name);
      const sClean = clean(d.state_name);
      upsertEntry(`${sClean}__${dClean}`, d);
      if (dCanon && dCanon !== dClean) {
        upsertEntry(`${sClean}__${dCanon}`, d);
      }
      // Secondary fallback key by district alone
      if (!map.has(dClean)) {
        map.set(dClean, d);
      } else if (Number(d.epc_count || 0) > Number(map.get(dClean)?.epc_count || 0)) {
        map.set(dClean, d);
      }
      if (dCanon && dCanon !== dClean && !map.has(dCanon)) {
        map.set(dCanon, d);
      }
      // Handle Mumbai city/suburban variants
      if (dClean.includes('mumbai')) {
        upsertEntry(`${sClean}__mumbai`, d);
        if (!map.has('mumbai')) map.set('mumbai', d);
        upsertEntry(`${sClean}__mumbaicity`, d);
        if (!map.has('mumbaicity')) map.set('mumbaicity', d);
        upsertEntry(`${sClean}__mumbaisuburban`, d);
        if (!map.has('mumbaisuburban')) map.set('mumbaisuburban', d);
      }
      // Handle Banaskantha / Vav-Tharad
      if (dClean.includes('banaskantha')) {
        upsertEntry(`${sClean}__vavtharad`, d);
        if (!map.has('vavtharad')) map.set('vavtharad', d);
      }
    }
    return map;
  }, [districtsData]);

  // Precompute legend entries for Map 1: Created Clusters View
  const createdClustersLegends = useMemo(() => {
    const map = new Map();
    // 1. From clustersList if provided
    if (clustersList && clustersList.length > 0) {
      clustersList.forEach((c) => {
        const theme = getClusterTheme(c._id);
        const distCount = (c.district_ids || c.district_names || []).length;
        const assignedColor = c.color_code || theme.fill;
        map.set(String(c._id), {
          cluster_id: c._id,
          cluster_name: c.cluster_name,
          cluster_code: c.cluster_code,
          state_name: c.state_name || c.state_id?.name || '',
          color: assignedColor,
          stroke: c.color_code || theme.border,
          bg: theme.bg,
          text: theme.text,
          districts_count: distCount,
          franchisee_name: c.assigned_franchisee_id?.business_name || null,
          status: c.status || 'available',
        });
      });
    }
    // 2. Also ensure districtsData clusters are captured if clustersList was empty
    districtsData.forEach((d) => {
      if (d.cluster_id && !map.has(String(d.cluster_id))) {
        const theme = getClusterTheme(d.cluster_id);
        const assignedColor = d.cluster_color || theme.fill;
        map.set(String(d.cluster_id), {
          cluster_id: d.cluster_id,
          cluster_name: d.cluster_name || 'Cluster',
          cluster_code: d.cluster_code || 'CLU',
          state_name: d.state_name || '',
          color: assignedColor,
          stroke: d.cluster_color || theme.border,
          bg: theme.bg,
          text: theme.text,
          districts_count: districtsData.filter((x) => String(x.cluster_id) === String(d.cluster_id)).length,
          franchisee_name: d.franchisee_name || null,
          status: d.status_key || 'available',
        });
      }
    });
    return Array.from(map.values());
  }, [clustersList, districtsData]);

  // Find district data for a GeoJSON feature
  const getDistrictMatch = useCallback(
    (feature) => {
      if (!feature || !feature.properties) return null;
      const dName = feature.properties.district || '';
      const sName = feature.properties.st_nm || '';
      const dClean = clean(dName);
      const dCanon = canonicalDistrict(dName);
      const sClean = clean(sName);
      const alias = GEOJSON_DISTRICT_ALIASES[dClean];

      return (
        districtLookup.get(`${sClean}__${dClean}`) ||
        (dCanon && districtLookup.get(`${sClean}__${dCanon}`)) ||
        (alias && districtLookup.get(`${sClean}__${alias}`)) ||
        districtLookup.get(dClean) ||
        (dCanon && districtLookup.get(dCanon)) ||
        (alias && districtLookup.get(alias)) ||
        null
      );
    },
    [districtLookup]
  );

  // ── Precompute Cluster Centroids for Map Labels & Numbered Badges ──────────
  const clusterCentroids = useMemo(() => {
    if (!geoData || !projection || !pathGenerator) return [];
    if (!showClusterNumbering && !showKitCounts) return [];

    const clusterMap = new Map();

    // 1. Initialize from clustersList
    (clustersList || []).forEach((c, index) => {
      const cId = String(c._id || c.id || c.cluster_id);
      clusterMap.set(cId, {
        cluster_id: cId,
        cluster_number: c.cluster_number || (index + 1),
        cluster_code: c.cluster_code || 'CLU',
        cluster_name: c.cluster_name || 'Cluster',
        color: c.color_code || getClusterTheme(cId).fill,
        total_kits: c.total_kits,
        authorized_kits: c.authorized_kits,
        restricted_kits: c.restricted_kits,
        coverage_status: c.coverage_status,
        points: []
      });
    });

    // 2. Map district features to their cluster centroids
    districtFeatures.forEach((feat) => {
      const match = getDistrictMatch(feat);
      if (match?.cluster_id) {
        const cId = String(match.cluster_id);
        let entry = clusterMap.get(cId);
        if (!entry) {
          entry = {
            cluster_id: cId,
            cluster_number: match.cluster_number || (clusterMap.size + 1),
            cluster_code: match.cluster_code || 'CLU',
            cluster_name: match.cluster_name || 'Cluster',
            color: match.cluster_color || getClusterTheme(cId).fill,
            total_kits: match.total_kits,
            authorized_kits: match.authorized_kits,
            restricted_kits: match.restricted_kits,
            coverage_status: match.coverage_status,
            points: []
          };
          clusterMap.set(cId, entry);
        }

        if (entry.total_kits === undefined && match.total_kits !== undefined) {
          entry.total_kits = match.total_kits;
          entry.authorized_kits = match.authorized_kits;
          entry.restricted_kits = match.restricted_kits;
        }
        if (match.cluster_number && !entry.cluster_number) {
          entry.cluster_number = match.cluster_number;
        }

        try {
          const pt = pathGenerator.centroid(feat);
          if (pt && !isNaN(pt[0]) && !isNaN(pt[1])) {
            entry.points.push(pt);
          }
        } catch (e) {}
      }
    });

    const result = [];
    clusterMap.forEach((entry) => {
      if (entry.points.length > 0) {
        const sumX = entry.points.reduce((acc, p) => acc + p[0], 0);
        const sumY = entry.points.reduce((acc, p) => acc + p[1], 0);
        const cx = sumX / entry.points.length;
        const cy = sumY / entry.points.length;
        result.push({
          ...entry,
          cx,
          cy
        });
      }
    });

    return result;
  }, [geoData, projection, pathGenerator, showClusterNumbering, showKitCounts, clustersList, districtFeatures, getDistrictMatch]);

  // Helper: check if a GeoJSON feature belongs to selectedState
  const isFeatureInSelectedState = useCallback(
    (feature) => {
      if (!selectedState) return true;
      const st = feature?.properties?.st_nm || '';
      return clean(st) === clean(selectedState) || (STATE_INFO[st] && clean(STATE_INFO[st].code) === clean(selectedState));
    },
    [selectedState]
  );

  // Helper: check if a district match belongs to selectedCluster (supports ID, name, or code)
  const isMatchInSelectedCluster = useCallback(
    (match) => {
      if (!selectedCluster || !match) return false;
      const sel = String(selectedCluster).trim().toLowerCase();
      return (
        (match.cluster_id && String(match.cluster_id).trim().toLowerCase() === sel) ||
        (match.cluster_name && String(match.cluster_name).trim().toLowerCase() === sel) ||
        (match.cluster_code && String(match.cluster_code).trim().toLowerCase() === sel)
      );
    },
    [selectedCluster]
  );

  // Helper: check if a GeoJSON feature matches searchDistrict
  const isFeatureSearchedDistrict = useCallback(
    (feature) => {
      if (!searchDistrict) return false;
      if (selectedState && !isFeatureInSelectedState(feature)) return false;
      const dClean = clean(feature?.properties?.district);
      const sClean = clean(searchDistrict);
      return dClean === sClean || (sClean.length >= 3 && dClean.includes(sClean));
    },
    [searchDistrict, selectedState, isFeatureInSelectedState]
  );

  // Auto-focus / zoom when selectedState, selectedCluster, or searchDistrict changes
  useEffect(() => {
    if (!geoData || !projection) return;

    let targetFeatures = [];
    let minScale = 1.8;
    let maxScale = 6;

    if (searchDistrict) {
      targetFeatures = districtFeatures.filter((f) => isFeatureSearchedDistrict(f));
      minScale = 3.5;
      maxScale = 9.5;
    } else if (selectedCluster) {
      targetFeatures = districtFeatures.filter((f) => {
        if (selectedState && !isFeatureInSelectedState(f)) return false;
        return isMatchInSelectedCluster(getDistrictMatch(f));
      });
      minScale = 2.5;
      maxScale = 7.5;
    } else if (selectedState) {
      targetFeatures = districtFeatures.filter((f) => isFeatureInSelectedState(f));
      minScale = 1.8;
      maxScale = 6;
    } else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }

    if (targetFeatures.length > 0) {
      const bounds = d3Geo.geoBounds({ type: 'FeatureCollection', features: targetFeatures });
      const [[x0, y0], [x1, y1]] = [projection(bounds[0]), projection(bounds[1])];

      const dx = Math.abs(x1 - x0) || 10;
      const dy = Math.abs(y1 - y0) || 10;
      const midX = (x0 + x1) / 2;
      const midY = (y0 + y1) / 2;

      const targetScale = Math.min(maxScale, Math.max(minScale, 0.78 / Math.max(dx / width, dy / height)));
      const targetPanX = width / 2 - targetScale * midX;
      const targetPanY = height / 2 - targetScale * midY;

      setZoom(targetScale);
      setPan({ x: targetPanX, y: targetPanY });
    }
  }, [
    selectedState,
    selectedCluster,
    searchDistrict,
    geoData,
    projection,
    districtFeatures,
    getDistrictMatch,
    isFeatureInSelectedState,
    isMatchInSelectedCluster,
    isFeatureSearchedDistrict,
  ]);

  // Handle Pan & Zoom Controls
  const handleZoomIn = () => setZoom((prev) => Math.min(prev * 1.35, 12));
  const handleZoomOut = () => setZoom((prev) => Math.max(prev / 1.35, 0.8));
  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Mouse drag handlers for panning
  const handleMouseDown = (e) => {
    if (e.button !== 0) return; // Only left click
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e) => {
    if (isDragging) {
      setPan({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }

    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setTooltipPos({
        x: e.clientX - rect.left + 15,
        y: e.clientY - rect.top + 15,
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Wheel zoom
  const handleWheel = (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom((prev) => Math.min(Math.max(prev * zoomFactor, 0.8), 12));
  };

  // Render District Path Fill Color:
  // Map 1 ('clusters'): Each created cluster gets its own distinct, vibrant color across ALL its member districts!
  // Map 2 ('franchisees'): Only clusters with an ONBOARDED FRANCHISEE get distinct color theme!
  const getDistrictFill = useCallback(
    (feature) => {
      const match = getDistrictMatch(feature);

      // Search / selected district match highlight
      if (isFeatureSearchedDistrict(feature)) {
        return '#f97316'; // Vibrant orange for selected/searched district highlight
      }

      // Selected Cluster highlight
      if (isMatchInSelectedCluster(match)) {
        if (mapViewMode === 'clusters') {
          return match.cluster_color || match.color || getClusterTheme(match.cluster_id || match.cluster_name).fill;
        }
        return match.color || '#ea580c';
      }

      // ── MODE 1: Created Clusters Map ───────────────────────────
      // Every district belonging to ANY created cluster gets filled with that cluster's distinct color!
      // Priority 1: Admin's chosen custom color (cluster_color)
      // Priority 2: Fallback deterministic theme
      if (mapViewMode === 'clusters') {
        if (match?.cluster_id) {
          return match.cluster_color || match.color || getClusterTheme(match.cluster_id).fill;
        }
        if (showTerritoryCounts && selectedState && isFeatureInSelectedState(feature)) {
          return (match?.epc_count || 0) > 0 ? '#99f6e4' : '#e2e8f0';
        }
        // Unassigned districts stay neutral white/slate
        return '#f8fafc';
      }

      // ── MODE 2: Onboarded Franchisees Map ──────────────────────
      // 1. Franchisee is onboarded/allotted -> distinct vibrant franchisee color
      if (match?.is_allotted && match.color) {
        return match.color;
      }

      // 2. Cluster created but available / unallotted -> light red pending tint
      if (match?.status_key === 'available') {
        return '#fee2e2';
      }

      // 3. Cluster reserved or company store
      if (match?.status_key === 'reserved') {
        return '#fef3c7';
      }
      if (match?.status_key === 'company_store') {
        return match.color || '#2563eb';
      }

      // 4. Default: Black & White / Grayscale unassigned district
      return '#f8fafc';
    },
    [getDistrictMatch, isFeatureSearchedDistrict, isMatchInSelectedCluster, isFeatureInSelectedState, showTerritoryCounts, selectedState, mapViewMode]
  );

  // Render District Boundary Stroke Color:
  const getDistrictStroke = useCallback(
    (feature, isHovered) => {
      if (isHovered) return '#0f172a';
      if (isFeatureSearchedDistrict(feature)) return '#0f172a';
      const match = getDistrictMatch(feature);
      const isSelectedClusterMatch = isMatchInSelectedCluster(match);

      if (isSelectedClusterMatch) {
        return '#0f172a'; // Bold dark border for active selection
      }

      if (mapViewMode === 'clusters') {
        if (match?.cluster_id) {
          return match.cluster_color || getClusterTheme(match.cluster_id).border;
        }
        if (showTerritoryCounts && selectedState && isFeatureInSelectedState(feature)) {
          return '#0f766e';
        }
        return '#cbd5e1';
      }

      // Mode 2: Onboarded Franchisees
      if (match?.is_allotted && match.stroke) {
        return match.stroke;
      }
      if (match?.status_key === 'available') {
        return '#f87171';
      }
      if (match?.status_key === 'reserved') {
        return '#d97706';
      }
      return '#cbd5e1'; // Crisp monochrome boundary
    },
    [getDistrictMatch, isFeatureSearchedDistrict, isMatchInSelectedCluster, isFeatureInSelectedState, showTerritoryCounts, selectedState, mapViewMode]
  );

  // ── Precompute Territory Count Badges (State, Cluster, District) ──────────
  const stateCountLookup = useMemo(() => {
    const map = new Map();
    (stateCounts || []).forEach((s) => {
      if (s?.name) map.set(clean(s.name), Number(s.unique_leads ?? s.count ?? 0));
    });
    return map;
  }, [stateCounts]);

  const territoryClusterBadges = useMemo(() => {
    if (!showTerritoryCounts || !geoData || !projection || !pathGenerator) return [];
    const countMap = new Map();
    (clusterCounts || []).forEach((c) => {
      const k = clean(c.name || c.cluster_name);
      if (k) countMap.set(k, Number(c.unique_leads ?? c.count ?? 0));
    });

    const grouped = new Map();
    districtFeatures.forEach((feat) => {
      if (selectedState && !isFeatureInSelectedState(feat)) return;
      const match = getDistrictMatch(feat);
      if (!match?.cluster_name && !match?.cluster_id) return;
      const key = String(match.cluster_id || clean(match.cluster_name));
      let entry = grouped.get(key);
      if (!entry) {
        const cCount = countMap.get(clean(match.cluster_name)) ?? 0;
        entry = {
          key,
          cluster_id: match.cluster_id,
          cluster_name: match.cluster_name,
          cluster_code: match.cluster_code,
          state_name: match.state_name || feat.properties?.st_nm || '',
          color: match.cluster_color || getClusterTheme(match.cluster_id || match.cluster_name).fill,
          count: cCount,
          points: [],
        };
        grouped.set(key, entry);
      }
      try {
        const pt = pathGenerator.centroid(feat);
        if (pt && !isNaN(pt[0]) && !isNaN(pt[1])) entry.points.push(pt);
      } catch {
        // ignore invalid geometry centroid
      }
    });

    const res = [];
    grouped.forEach((entry) => {
      if (entry.points.length === 0) return;
      const cx = entry.points.reduce((a, p) => a + p[0], 0) / entry.points.length;
      const cy = entry.points.reduce((a, p) => a + p[1], 0) / entry.points.length;
      res.push({ ...entry, cx, cy });
    });
    return res;
  }, [showTerritoryCounts, geoData, projection, pathGenerator, clusterCounts, districtFeatures, selectedState, isFeatureInSelectedState, getDistrictMatch]);

  const territoryDistrictBadges = useMemo(() => {
    if (!showTerritoryCounts || !geoData || !projection || !pathGenerator) return [];
    if (!selectedState && !selectedCluster && !searchDistrict && activeTerritoryTab !== 'districts') return [];
    const list = [];
    districtFeatures.forEach((feat, idx) => {
      if (selectedState && !isFeatureInSelectedState(feat)) return;
      const match = getDistrictMatch(feat);
      if (selectedCluster && !isMatchInSelectedCluster(match)) return;
      if (searchDistrict && !isFeatureSearchedDistrict(feat)) return;
      const cnt = Number(match?.epc_count ?? 0);
      if (cnt <= 0 && !isFeatureSearchedDistrict(feat)) return;
      try {
        const pt = pathGenerator.centroid(feat);
        if (pt && !isNaN(pt[0]) && !isNaN(pt[1])) {
          list.push({
            key: `dist-cnt-${idx}-${feat.properties?.district}`,
            cx: pt[0],
            cy: pt[1],
            count: cnt,
            district_name: feat.properties?.district || '',
            state_name: feat.properties?.st_nm || '',
            cluster_name: match?.cluster_name || '',
            isSelected: isFeatureSearchedDistrict(feat),
          });
        }
      } catch {
        // ignore invalid geometry centroid
      }
    });
    return list;
  }, [
    showTerritoryCounts,
    geoData,
    projection,
    pathGenerator,
    selectedState,
    selectedCluster,
    searchDistrict,
    activeTerritoryTab,
    districtFeatures,
    isFeatureInSelectedState,
    getDistrictMatch,
    isMatchInSelectedCluster,
    isFeatureSearchedDistrict,
  ]);

  if (loadingGeo) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-slate-50/60 p-8">
        <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-700">Rendering High-Precision India Vector Map...</p>
        <p className="text-xs text-slate-400">Loading 726 district boundaries across 36 States & UTs</p>
      </div>
    );
  }

  if (errorGeo) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-red-50/40 p-8 text-center">
        <FiAlertCircle size={36} className="text-red-500" />
        <p className="text-sm font-bold text-slate-800">Failed to render India Vector Map</p>
        <p className="text-xs text-slate-500">{errorGeo}</p>
        <button
          onClick={() => window.location.reload()}
          className="px-4 py-1.5 text-xs font-bold text-white bg-slate-800 rounded-lg hover:bg-slate-900 transition-all"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-[#f8fafc] overflow-hidden select-none cursor-grab active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={() => {
        setIsDragging(false);
        setHoveredDistrict(null);
      }}
      onWheel={handleWheel}
    >
      {/* ── Floating Controls Toolbar (Top Left) ───────────────────────────── */}
      <div className="absolute top-12 sm:top-4 left-2.5 sm:left-4 z-20 flex flex-col gap-2">
        <div className="flex items-center gap-1 bg-white/95 backdrop-blur-md p-1.5 rounded-xl border border-slate-200/90 shadow-md">
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom In"
            className="p-2 rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <FiZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom Out"
            className="p-2 rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <FiZoomOut size={16} />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Reset India View"
            className="p-2 rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <FiRefreshCw size={15} />
          </button>
        </div>

        {/* Mode-Specific Status Pill & Summary */}
        {mapViewMode === 'clusters' ? (
          <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-orange-200/90 shadow-md text-[11px] font-bold">
            <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
            <span className="text-slate-800">
              Created Clusters: <span className="font-black text-orange-600">{createdClustersLegends.length}</span>
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-emerald-200/90 shadow-md text-[11px] font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-slate-800">
              Active Franchisees: <span className="font-black text-emerald-600">{activeFranchiseeLegends.length}</span>
            </span>
          </div>
        )}
      </div>

      {/* ── Status Indicator Pill (Top Right) ─────────────────────────────── */}
      <div className="absolute top-2 left-2.5 right-2.5 sm:left-auto sm:top-4 sm:right-4 z-20 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-200/90 shadow-md flex items-center gap-2 text-[11px] sm:text-xs font-bold text-slate-700 truncate">
        {mapViewMode === 'clusters' ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-pulse" />
            <span>Map 1: Created Clusters • {createdClustersLegends.length} Clustered Territories</span>
          </>
        ) : (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>Map 2: Onboarded Franchisees • {activeFranchiseeLegends.length} Active Stores</span>
          </>
        )}
      </div>

      {/* ── Main SVG Map Canvas ────────────────────────────────────────────── */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full block"
        style={{ touchAction: 'none' }}
      >
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* 1. Genuine District Polygons (726 districts) */}
          {districtFeatures.map((feature, idx) => {
            const dName = feature.properties?.district || `District-${idx}`;
            const sName = feature.properties?.st_nm || '';
            const match = getDistrictMatch(feature);
            const fill = getDistrictFill(feature);
            const isHovered = hoveredDistrict?.feature === feature;
            const strokeColor = getDistrictStroke(feature, isHovered);
            const isSelectedDist = isFeatureSearchedDistrict(feature);
            const isSelectedClu = isMatchInSelectedCluster(match);
            const inSelState = isFeatureInSelectedState(feature);

            const isDimmed =
              (selectedState && !inSelState) ||
              (selectedCluster && !isSelectedClu && inSelState) ||
              (searchDistrict && !isSelectedDist && inSelState);

            return (
              <path
                key={`district-${idx}-${dName}`}
                d={pathGenerator(feature)}
                fill={fill}
                fillOpacity={isDimmed ? 0.22 : 1}
                stroke={strokeColor}
                strokeWidth={
                  isHovered || isSelectedDist
                    ? 2.5 / zoom
                    : isSelectedClu
                      ? 2.2 / zoom
                      : mapViewMode === 'clusters' && match?.cluster_id
                        ? 1.2 / zoom
                        : match?.is_allotted
                          ? 1.4 / zoom
                          : 0.55 / zoom
                }
                strokeDasharray={
                  mapViewMode === 'franchisees' && match?.status_key === 'available' && !match?.is_allotted
                    ? `${3 / zoom},${2 / zoom}`
                    : undefined
                }
                strokeOpacity={isDimmed ? 0.25 : 1}
                className="transition-colors duration-150 cursor-pointer outline-none"
                onMouseEnter={() => {
                  setHoveredDistrict({
                    feature,
                    match,
                    districtName: dName,
                    stateName: sName,
                  });
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!onDistrictClick) return;
                  if (match && match.id) {
                    onDistrictClick(match.id, match);
                  } else {
                    onDistrictClick({
                      state_name: match?.state_name || sName,
                      district_name: match?.district_name || dName,
                      cluster_name: match?.cluster_name || '',
                      cluster_id: match?.cluster_id || '',
                      epc_count: match?.epc_count ?? 0,
                    });
                  }
                }}
              />
            );
          })}

          {/* 2. Outer State Boundaries Overlay (fill="none" so they never obscure district colors!) */}
          {stateBoundaries.map((feature, idx) => {
            const isSelSt = selectedState && isFeatureInSelectedState(feature);
            return (
              <path
                key={`state-outline-${idx}-${feature.properties?.st_nm || idx}`}
                d={pathGenerator(feature)}
                fill="none"
                stroke={isSelSt ? '#0f766e' : '#64748b'}
                strokeWidth={(isSelSt ? 2.6 : 1.2) / zoom}
                strokeOpacity={isSelSt ? 0.95 : 0.35}
                className="pointer-events-none"
              />
            );
          })}

          {/* 3. State 2-Letter Code Badges (GJ, MH, MP, RJ, etc.) + Optional State EPC/Lead Count */}
          {Object.entries(STATE_INFO).map(([stateName, info]) => {
            if (!projection) return null;
            const [cx, cy] = projection(info.center) || [];
            if (cx === undefined || cy === undefined) return null;
            if (selectedState && clean(stateName) !== clean(selectedState) && clean(info.code) !== clean(selectedState)) {
              if (showTerritoryCounts) return null;
            }
            if (showTerritoryCounts && (selectedCluster || searchDistrict)) return null;

            const stCount = stateCountLookup.get(clean(stateName));
            const showCount = showTerritoryCounts && stCount !== undefined && stCount > 0 && (!selectedState || activeTerritoryTab === 'states');

            const scaleF = Math.max(0.85, zoom * 0.65);
            const labelText = showCount ? `${info.code} • ${stCount.toLocaleString('en-IN')}` : info.code;
            const badgeW = (showCount ? Math.max(48, labelText.length * 6.5 + 10) : 24) / Math.max(0.9, zoom * 0.7);
            const badgeH = (showCount ? 17 : 15) / Math.max(0.9, zoom * 0.7);
            const fontSize = Math.max(7.5, (showCount ? 10 : 11) / scaleF);

            return (
              <g
                key={`badge-${stateName}`}
                transform={`translate(${cx}, ${cy})`}
                className="pointer-events-none select-none"
              >
                <rect
                  x={-badgeW / 2}
                  y={-badgeH / 2}
                  width={badgeW}
                  height={badgeH}
                  rx={4 / zoom}
                  fill={showCount ? '#0f766e' : '#ffffff'}
                  stroke={showCount ? '#ffffff' : '#0f172a'}
                  strokeWidth={0.9 / zoom}
                  opacity={0.96}
                />
                <text
                  x={0}
                  y={fontSize * 0.35}
                  textAnchor="middle"
                  fill={showCount ? '#ffffff' : '#0f172a'}
                  fontSize={fontSize}
                  fontWeight="900"
                  letterSpacing="0.03em"
                  className="font-mono"
                >
                  {labelText}
                </text>
              </g>
            );
          })}

          {/* 3b. Territory Cluster Count Badges (Marketing Panels) */}
          {showTerritoryCounts &&
            !searchDistrict &&
            (activeTerritoryTab === 'clusters' || (selectedCluster && activeTerritoryTab !== 'districts')) &&
            territoryClusterBadges.map((cb) => {
              const isSel = isMatchInSelectedCluster(cb);
              const s = 1 / Math.max(0.75, zoom * 0.68);
              const label = `${cb.cluster_code || cb.cluster_name.slice(0, 10)}: ${cb.count.toLocaleString('en-IN')}`;
              const pillW = Math.max(66, label.length * 5.8 + 18) * s;
              const pillH = 20 * s;

              return (
                <g
                  key={`terr-clu-${cb.key}`}
                  transform={`translate(${cb.cx}, ${cb.cy})`}
                  className="cursor-pointer select-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDistrictClick) {
                      onDistrictClick({
                        state_name: cb.state_name,
                        cluster_name: cb.cluster_name,
                        cluster_id: cb.cluster_id,
                        district_name: '',
                        epc_count: cb.count,
                      });
                    }
                  }}
                  onMouseEnter={() => {
                    setHoveredDistrict({
                      feature: null,
                      match: {
                        cluster_id: cb.cluster_id,
                        cluster_name: cb.cluster_name,
                        cluster_code: cb.cluster_code,
                        epc_count: cb.count,
                      },
                      districtName: cb.cluster_name,
                      stateName: cb.state_name,
                    });
                  }}
                >
                  <rect
                    x={-pillW / 2}
                    y={-pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={10 * s}
                    fill={isSel ? '#0f172a' : '#ffffff'}
                    stroke={isSel ? '#f97316' : cb.color || '#334155'}
                    strokeWidth={(isSel ? 2 : 1.2) * s}
                    filter="drop-shadow(0 2px 4px rgba(0,0,0,0.22))"
                  />
                  <circle cx={-pillW / 2 + 9 * s} cy={0} r={4 * s} fill={cb.color || '#0f766e'} />
                  <text
                    x={4 * s}
                    y={3.2 * s}
                    textAnchor="middle"
                    fill={isSel ? '#ffffff' : '#0f172a'}
                    fontSize={8.8 * s}
                    fontWeight="800"
                    fontFamily="monospace"
                  >
                    {label}
                  </text>
                </g>
              );
            })}

          {/* 3c. Territory District Count Badges (Marketing Panels) */}
          {showTerritoryCounts &&
            (activeTerritoryTab === 'districts' || selectedCluster || searchDistrict) &&
            territoryDistrictBadges.map((db) => {
              const s = 1 / Math.max(0.8, zoom * 0.72);
              const txt = db.count.toLocaleString('en-IN');
              const pillW = Math.max(24, txt.length * 6.5 + 10) * s;
              const pillH = 16 * s;

              return (
                <g
                  key={db.key}
                  transform={`translate(${db.cx}, ${db.cy})`}
                  className="cursor-pointer select-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDistrictClick) {
                      onDistrictClick({
                        state_name: db.state_name,
                        cluster_name: db.cluster_name,
                        district_name: db.district_name,
                        epc_count: db.count,
                      });
                    }
                  }}
                  onMouseEnter={() => {
                    setHoveredDistrict({
                      feature: null,
                      match: {
                        cluster_name: db.cluster_name,
                        epc_count: db.count,
                      },
                      districtName: db.district_name,
                      stateName: db.state_name,
                    });
                  }}
                >
                  <rect
                    x={-pillW / 2}
                    y={-pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={8 * s}
                    fill={db.isSelected ? '#0f172a' : '#0f766e'}
                    stroke="#ffffff"
                    strokeWidth={1.1 * s}
                    filter="drop-shadow(0 1px 3px rgba(0,0,0,0.25))"
                  />
                  <text
                    x={0}
                    y={3 * s}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={8.5 * s}
                    fontWeight="900"
                    fontFamily="monospace"
                  >
                    {txt}
                  </text>
                </g>
              );
            })}

          {/* 4. Cluster Numbering & Active Kits Badges Overlay */}
          {(showClusterNumbering || showKitCounts) &&
            clusterCentroids.map((c) => {
              const isSelected =
                selectedCluster &&
                (String(c.cluster_id) === String(selectedCluster) ||
                  String(c.cluster_name).toLowerCase() === String(selectedCluster).toLowerCase());
              // Scale dynamically with zoom so badge stays readable and sharp
              const s = 1 / Math.max(0.65, zoom * 0.65);
              const hasKits = c.total_kits !== undefined;
              const pillW = (hasKits ? 104 : 64) * s;
              const pillH = 24 * s;
              const numRadius = 9 * s;

              const statusDotColor =
                c.total_kits > 0
                  ? c.authorized_kits === c.total_kits
                    ? '#10b981'
                    : c.authorized_kits > 0
                    ? '#f59e0b'
                    : '#f43f5e'
                  : '#94a3b8';

              return (
                <g
                  key={`cluster-badge-${c.cluster_id}`}
                  transform={`translate(${c.cx}, ${c.cy})`}
                  className="cursor-pointer select-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDistrictClick) {
                      onDistrictClick({ cluster_id: c.cluster_id, id: c.cluster_id }, c);
                    }
                  }}
                  onMouseEnter={() => {
                    setHoveredDistrict({
                      feature: null,
                      match: {
                        cluster_id: c.cluster_id,
                        cluster_number: c.cluster_number,
                        cluster_code: c.cluster_code,
                        cluster_name: c.cluster_name,
                        total_kits: c.total_kits,
                        authorized_kits: c.authorized_kits,
                        restricted_kits: c.restricted_kits,
                        coverage_status: c.coverage_status,
                      },
                      districtName: c.cluster_name,
                      stateName: selectedState || 'Territory',
                    });
                  }}
                >
                  {/* Outer selection ring */}
                  {isSelected && (
                    <rect
                      x={-pillW / 2 - 3.5 * s}
                      y={-pillH / 2 - 3.5 * s}
                      width={pillW + 7 * s}
                      height={pillH + 7 * s}
                      rx={15 * s}
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth={2.5 * s}
                      strokeDasharray={`${4 * s},${2 * s}`}
                      opacity={0.9}
                    />
                  )}

                  {/* Pill Background Card */}
                  <rect
                    x={-pillW / 2}
                    y={-pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={12 * s}
                    fill="#ffffff"
                    stroke={isSelected ? '#2563eb' : '#334155'}
                    strokeWidth={(isSelected ? 1.6 : 1) * s}
                    filter="drop-shadow(0 2px 4px rgba(0,0,0,0.22))"
                  />

                  {/* Number Badge Circle */}
                  <circle
                    cx={-pillW / 2 + 12 * s}
                    cy={0}
                    r={numRadius}
                    fill={c.color || '#2563eb'}
                  />
                  <text
                    x={-pillW / 2 + 12 * s}
                    y={3.5 * s}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={9.5 * s}
                    fontWeight="900"
                    fontFamily="monospace"
                  >
                    {c.cluster_number}
                  </text>

                  {/* Active Kits Badge or Cluster Code */}
                  {hasKits ? (
                    <g transform={`translate(${-pillW / 2 + 25 * s}, 0)`}>
                      <circle cx={4 * s} cy={-0.5 * s} r={2.8 * s} fill={statusDotColor} />
                      <text
                        x={10 * s}
                        y={3.5 * s}
                        fill="#0f172a"
                        fontSize={9.5 * s}
                        fontWeight="800"
                        fontFamily="sans-serif"
                      >
                        {c.authorized_kits ?? 0}/{c.total_kits} Active
                      </text>
                    </g>
                  ) : (
                    <text
                      x={-pillW / 2 + 25 * s}
                      y={3.5 * s}
                      fill="#0f172a"
                      fontSize={9 * s}
                      fontWeight="800"
                      fontFamily="monospace"
                    >
                      {c.cluster_code}
                    </text>
                  )}
                </g>
              );
            })}
        </g>
      </svg>

      {/* ── Mode 1 / Mode 2 Dynamic Legend (Bottom Left, Collapsible) ────── */}
      {!isLegendOpen ? (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => setIsLegendOpen(true)}
          title={mapViewMode === 'clusters' ? 'Open Created Clusters Territory Key' : 'Open Franchisee Territory Key'}
          className={`absolute bottom-3 left-3 z-20 flex items-center gap-2 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-xl border shadow-md text-xs font-extrabold text-slate-800 hover:bg-white transition-all cursor-pointer ${
            mapViewMode === 'clusters' ? 'border-orange-200/90 hover:border-orange-300' : 'border-emerald-200/90 hover:border-emerald-300'
          }`}
        >
          {mapViewMode === 'clusters' ? (
            <>
              <FiLayers size={13} className="text-orange-500 shrink-0" />
              <span>Territory Key</span>
              <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 font-mono">
                {createdClustersLegends.length}
              </span>
            </>
          ) : (
            <>
              <FiShield size={13} className="text-emerald-600 shrink-0" />
              <span>Territory Key</span>
              <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-mono">
                {activeFranchiseeLegends.length}
              </span>
            </>
          )}
        </button>
      ) : mapViewMode === 'clusters' ? (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur-md p-3 rounded-2xl border border-orange-200/90 shadow-lg max-w-[275px] text-xs"
        >
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
            <div className="flex items-center gap-1.5 font-black text-slate-800 min-w-0">
              <FiLayers size={14} className="text-orange-500 shrink-0" />
              <span className="truncate">Created Clusters Territory Key</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 font-mono">
                {createdClustersLegends.length}
              </span>
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                title="Close Territory Key"
                aria-label="Close Territory Key"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <FiX size={14} />
              </button>
            </div>
          </div>

          {/* Monochrome vs Colored Baseline Key */}
          <div className="space-y-1 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-gradient-to-r from-blue-500 via-emerald-500 to-purple-500 border border-slate-300 shrink-0" />
              <span className="truncate">Colored Zones: Configured Clusters</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-[#f8fafc] border border-[#cbd5e1] shrink-0" />
              <span className="truncate">White / Grey: Unassigned Districts</span>
            </div>
          </div>

          {/* Dynamic Created Clusters */}
          {createdClustersLegends.length > 0 ? (
            <div className="pt-2 max-h-[130px] overflow-y-auto space-y-1.5 pr-1">
              <div className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                Configured Clusters
              </div>
              {createdClustersLegends.map((item) => (
                <div
                  key={item.cluster_id || item.cluster_code}
                  onClick={() => {
                    if (onDistrictClick) {
                      const firstDist = districtsData.find((d) => String(d.cluster_id) === String(item.cluster_id));
                      if (firstDist) onDistrictClick(firstDist.id);
                    }
                  }}
                  className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-orange-50/60 transition-colors cursor-pointer"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0 shadow-xs"
                    style={{ backgroundColor: item.color, border: `1px solid ${item.stroke}` }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-[11px] text-slate-800 truncate" title={item.cluster_name}>
                      {item.cluster_name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {item.cluster_code} • {item.districts_count} Dist. • {item.state_name}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-2 text-[10px] italic text-slate-400">
              No clusters created yet. Use Cluster Hub to create clusters.
            </div>
          )}
        </div>
      ) : (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur-md p-3 rounded-2xl border border-emerald-200/90 shadow-lg max-w-[275px] text-xs"
        >
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
            <div className="flex items-center gap-1.5 font-black text-slate-800 min-w-0">
              <FiShield size={14} className="text-emerald-600 shrink-0" />
              <span className="truncate">Franchisee Territory Key</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-mono">
                {activeFranchiseeLegends.length}
              </span>
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                title="Close Territory Key"
                aria-label="Close Territory Key"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <FiX size={14} />
              </button>
            </div>
          </div>

          {/* Operational Baseline Key */}
          <div className="space-y-1 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-[#10b981] border border-[#059669] shrink-0" />
              <span className="truncate">Green: Franchisee Allotted & Active</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-[#fef3c7] border border-[#d97706] shrink-0" />
              <span className="truncate">Yellow: In Progress / Reserved</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-[#fee2e2] border border-[#ef4444] shrink-0" />
              <span className="truncate">Red: Available (Franchisee Pending)</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
              <div className="w-3.5 h-3.5 rounded-sm bg-[#f8fafc] border border-[#cbd5e1] shrink-0" />
              <span className="truncate">Black & White: Unassigned Districts</span>
            </div>
          </div>

          {/* Dynamic Active Franchisees */}
          {activeFranchiseeLegends.length > 0 ? (
            <div className="pt-2 max-h-[130px] overflow-y-auto space-y-1.5 pr-1">
              <div className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                Live Franchisee Stores
              </div>
              {activeFranchiseeLegends.map((item) => (
                <div
                  key={item.franchisee_id || item.cluster_code}
                  className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-emerald-50/60 transition-colors"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0 shadow-xs"
                    style={{ backgroundColor: item.color, border: `1px solid ${item.stroke || item.color}` }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-[11px] text-slate-800 truncate" title={item.franchisee_name}>
                      {item.franchisee_name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {item.cluster_name} ({item.cluster_code}) • {item.districts_count} Dist.
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-2 text-[10px] italic text-slate-400">
              No franchise onboarded yet. Available clusters are marked red/yellow.
            </div>
          )}
        </div>
      )}

      {/* ── Hover Tooltip Micro-Card ───────────────────────────────────────── */}
      {hoveredDistrict && (
        <div
          className="absolute z-30 pointer-events-none bg-slate-900/95 backdrop-blur-md text-white p-3 rounded-xl shadow-xl border border-slate-700/80 min-w-[220px] max-w-[280px] text-xs transition-opacity duration-75"
          style={{
            left: `${tooltipPos.x}px`,
            top: `${tooltipPos.y}px`,
            transform: tooltipPos.x > 500 ? 'translateX(-105%)' : 'none',
          }}
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-700">
            <span className="font-black text-slate-100 text-sm">{hoveredDistrict.districtName}</span>
            <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-black uppercase bg-slate-800 text-slate-300">
              {STATE_INFO[hoveredDistrict.stateName]?.code || hoveredDistrict.stateName.slice(0, 2)}
            </span>
          </div>

          <p className="text-[11px] text-slate-400 font-medium mt-1">{hoveredDistrict.stateName}</p>

          {hoveredDistrict.match ? (
            <div className="mt-2 space-y-1.5">
              {mapViewMode === 'clusters' ? (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {hoveredDistrict.match.cluster_number && (
                      <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-orange-500/20 text-orange-400 border border-orange-500/40 font-black">
                        #{hoveredDistrict.match.cluster_number}
                      </span>
                    )}
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: hoveredDistrict.match.cluster_id
                          ? getClusterTheme(hoveredDistrict.match.cluster_id).fill
                          : '#94a3b8',
                      }}
                    />
                    <span className="font-bold text-white text-[11px]">
                      {hoveredDistrict.match.cluster_name || 'Unassigned District'}
                    </span>
                  </div>

                  {hoveredDistrict.match.epc_count !== undefined && (
                    <div className="text-[11px] text-slate-300 font-medium flex items-center justify-between bg-teal-500/15 border border-teal-500/30 rounded-lg px-2 py-1">
                      <span className="text-teal-300 font-semibold">Total {countLabel}:</span>
                      <span className="font-mono text-teal-300 font-black text-xs">
                        {Number(hoveredDistrict.match.epc_count || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}

                  {hoveredDistrict.match.cluster_code && (
                    <div className="text-[11px] text-slate-300 font-medium flex items-center justify-between">
                      <span className="text-slate-400">Cluster Code:</span>
                      <span className="font-mono text-orange-400 font-bold">{hoveredDistrict.match.cluster_code}</span>
                    </div>
                  )}

                  {hoveredDistrict.match.total_kits !== undefined && (
                    <div className="pt-1.5 mt-1 border-t border-slate-700/70 space-y-1">
                      <div className="text-[11px] flex items-center justify-between">
                        <span className="text-slate-400">Store Active Kits:</span>
                        <span className="font-bold text-emerald-400">
                          {hoveredDistrict.match.authorized_kits || 0} / {hoveredDistrict.match.total_kits} Active
                        </span>
                      </div>
                      <div className="text-[10px] flex items-center justify-between text-slate-400">
                        <span>Hidden in Store:</span>
                        <span className="font-semibold text-rose-400">
                          {hoveredDistrict.match.restricted_kits || 0} Hidden
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-slate-300 font-medium flex items-center justify-between">
                    <span className="text-slate-400">Franchisee:</span>
                    <span className="font-bold text-slate-200 truncate max-w-[140px]">
                      {hoveredDistrict.match.franchisee_name || 'Pending Allocation'}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: hoveredDistrict.match.color || '#94a3b8' }}
                    />
                    <span className="font-bold text-white text-[11px]">
                      {hoveredDistrict.match.status_label || 'Configured District'}
                    </span>
                  </div>

                  {hoveredDistrict.match.franchisee_name && (
                    <div className="text-[11px] text-slate-300 font-medium flex items-center gap-1">
                      <FiShield className="text-emerald-400" size={12} />
                      <span className="truncate">{hoveredDistrict.match.franchisee_name}</span>
                    </div>
                  )}

                  {hoveredDistrict.match.cluster_name && (
                    <div className="text-[11px] text-slate-300 font-medium">
                      <span className="text-slate-400">Cluster: </span>
                      <span className="text-orange-300 font-bold">{hoveredDistrict.match.cluster_name}</span>
                    </div>
                  )}
                </>
              )}

              {hoveredDistrict.match.primary_bde_name && (
                <div className="text-[11px] text-slate-300 font-medium flex items-center gap-1">
                  <FiUser className="text-sky-400" size={12} />
                  <span>BDE: {hoveredDistrict.match.primary_bde_name}</span>
                </div>
              )}

              <p className="text-[10px] text-orange-400 font-semibold pt-1 border-t border-slate-800 flex items-center gap-1">
                <FiMapPin size={10} /> Click to inspect complete territory data
              </p>
            </div>
          ) : (
            <div className="mt-2 text-[11px] text-slate-400">
              <span className="inline-block w-2 h-2 rounded-full bg-slate-500 mr-1.5" />
              Available for cluster onboarding
            </div>
          )}
        </div>
      )}
    </div>
  );
}
