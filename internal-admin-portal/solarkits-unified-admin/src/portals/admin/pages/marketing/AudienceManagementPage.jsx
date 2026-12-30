import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaUsers,
  FaSearch,
  FaFileImport,
  FaWhatsapp,
  FaEnvelope,
  FaCheckCircle,
  FaExclamationTriangle,
  FaShieldAlt,
  FaMapMarkerAlt,
  FaDownload,
  FaTimes,
  FaSyncAlt,
  FaLayerGroup,
  FaBullhorn
} from 'react-icons/fa';
import { FiRefreshCw, FiMapPin } from 'react-icons/fi';
import { marketingHttp, extractApiError, ADMIN_API_BASE } from './services/marketingApi';
import {
  fetchLiveActiveStates,
  fetchLiveClusters,
  fetchLiveWarehouses
} from './services/marketingDataService';
import DynamicBulkUploadModal from '../../components/bulk-upload/DynamicBulkUploadModal';
import { EPC_LEAD_FIELD_OPTIONS, EPC_LEAD_PRESETS } from '../../components/bulk-upload/bulkUploadSchemas';
import IndiaChoroplethMap from '../solar-shop/franchisee-clusters/components/IndiaChoroplethMap';
import { normalizeDistrictGeoKey } from '../../../../utils/mapColorPalettes';

const clean = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanDist = (s) => normalizeDistrictGeoKey(s);

const IGNORED_STATES = new Set(['notspecified', 'unspecified', 'all', 'unassigned', 'unknown', '']);
const IGNORED_CLUSTERS = new Set(['unmapped', 'othercluster', 'unassigned', 'unknown', 'all', '']);

// EPC Type Classification Function (Boss Rule):
// 1. Buyer EPC: Placed >= 1 order (lifetimeOrders > 0)
// 2. Verified EPC: Admin-approved / verified GSTIN, 0 orders
// 3. Registered EPC: No verified GSTIN yet
const classifyEpc = (item) => {
  const orders = Number(item.lifetimeOrders || item.lifetime_orders || item.orders || 0);
  if (orders > 0) return 'Buyer EPC';
  if (item.is_verified === true || item.isVerifiedFlag === true) return 'Verified EPC';
  return 'Registered EPC';
};

export default function AudienceManagementPage() {
  const navigate = useNavigate();
  const contactsTableRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [actionBanner, setActionBanner] = useState(null);
  const [activeTab, setActiveTab] = useState('contacts'); // 'contacts' | 'unsubscribed'
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL'); // ALL | Buyer EPC | Verified EPC | Registered EPC
  const [selectedEpcSubtype, setSelectedEpcSubtype] = useState('ALL');
  const [epcTypesCatalog, setEpcTypesCatalog] = useState([]);
  const [selectedKitGroup, setSelectedKitGroup] = useState('ALL');
  const [groupsCatalog, setGroupsCatalog] = useState([]);
  const [selectedState, setSelectedState] = useState('ALL');
  const [selectedCluster, setSelectedCluster] = useState('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState('ALL');
  const [selectedWarehouse, setSelectedWarehouse] = useState('ALL');
  const [mapTerritoryTab, setMapTerritoryTab] = useState('states'); // 'states' | 'clusters' | 'districts'

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [detailsModal, setDetailsModal] = useState({
    open: false,
    title: 'All India',
    stateName: 'ALL',
    clusterName: 'ALL',
    districtName: 'ALL',
    search: ''
  });

  // Audience Data (Strictly live from MongoDB)
  const [audiences, setAudiences] = useState([]);
  const [unsubscribedList, setUnsubscribedList] = useState([]);
  const [liveStates, setLiveStates] = useState([]);
  const [liveClusters, setLiveClusters] = useState([]);
  const [liveWarehouses, setLiveWarehouses] = useState([]);
  const [stats, setStats] = useState({
    total_epc_database: 0,
    unique_eligible_epcs: 0,
    buyer_epcs: 0,
    verified_epcs: 0,
    registered_epcs: 0,
    lifetime_kits_ordered: 0,
    active_clusters_count: 0,
    active_states_count: 0
  });

  // Manual Suppression Form State
  const [suppressForm, setSuppressForm] = useState({
    email: '',
    phone: '',
    channel: 'all',
    reason: 'Admin manual suppression'
  });
  const [suppressSubmitting, setSuppressSubmitting] = useState(false);
  const [importFeedback, setImportFeedback] = useState(null);

  // Fetch live active states, clusters, warehouses & kit/custom groups from central services
  useEffect(() => {
    let isMounted = true;
    Promise.all([
      fetchLiveActiveStates(),
      fetchLiveClusters(),
      fetchLiveWarehouses(),
      marketingHttp.get('/groups').then((r) => r.data?.data || []).catch(() => []),
      marketingHttp.get(`${ADMIN_API_BASE}/epc-types/active`).then((r) => r.data?.data || r.data?.types || []).catch(() => [])
    ])
      .then(([sList, cList, wList, gList, etList]) => {
        if (!isMounted) return;
        if (Array.isArray(sList) && sList.length > 0) setLiveStates(sList);
        if (Array.isArray(cList) && cList.length > 0) setLiveClusters(cList);
        if (Array.isArray(wList) && wList.length > 0) setLiveWarehouses(wList);
        if (Array.isArray(gList)) setGroupsCatalog(gList);
        if (Array.isArray(etList)) setEpcTypesCatalog(etList);
      })
      .catch((err) => {
        console.warn('Live filter metadata notice:', err.message);
      });
    return () => { isMounted = false; };
  }, []);

  // Pagination & debounced search to prevent main-thread freeze on 20k+ rows
  const PAGE_SIZE = 50;
  const [currentPage, setCurrentPage] = useState(1);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const audienceAbortRef = useRef(null);

  // Fetch Audience list & stats from Backend
  const fetchAudience = useCallback(async () => {
    if (audienceAbortRef.current) {
      audienceAbortRef.current.abort();
    }
    const controller = new AbortController();
    audienceAbortRef.current = controller;

    setLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
      if (selectedGroup !== 'ALL') params.append('epc_type', selectedGroup);
      if (selectedEpcSubtype !== 'ALL') params.append('epc_subtype', selectedEpcSubtype);
      if (selectedKitGroup !== 'ALL') params.append('group', selectedKitGroup);
      if (selectedState !== 'ALL') params.append('state', selectedState);
      if (selectedCluster !== 'ALL') params.append('cluster', selectedCluster);
      if (selectedWarehouse !== 'ALL') params.append('warehouse', selectedWarehouse);

      const res = await marketingHttp.get(`/audience/list?${params.toString()}`, {
        signal: controller.signal
      });

      if (res.data?.success && Array.isArray(res.data.audiences)) {
        setAudiences(res.data.audiences);
        if (res.data.stats) setStats(res.data.stats);
        if (Array.isArray(res.data.warehouses)) setLiveWarehouses(res.data.warehouses);
      } else {
        setAudiences([]);
      }
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
      setErrorMessage(extractApiError(err, 'Failed to load EPC audience database'));
    } finally {
      if (audienceAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, selectedGroup, selectedEpcSubtype, selectedKitGroup, selectedState, selectedCluster, selectedWarehouse]);

  const fetchSegmentsAndSuppression = useCallback(async () => {
    try {
      const unsubRes = await marketingHttp.get('/audience/unsubscribed').catch(() => null);
      if (unsubRes?.data?.success && Array.isArray(unsubRes.data.unsubscribes)) {
        setUnsubscribedList(unsubRes.data.unsubscribes);
      }
    } catch (err) {
      console.warn('Suppression fetch error:', err.message);
    }
  }, []);

  useEffect(() => {
    fetchAudience();
  }, [fetchAudience]);

  useEffect(() => {
    fetchSegmentsAndSuppression();
  }, [fetchSegmentsAndSuppression]);

  const handleSuppressContact = async ({ email, phone, channel = 'all', reason = 'Admin suppression' }) => {
    if (!email && !phone) {
      setErrorMessage('Provide an email address or phone number to suppress.');
      return;
    }
    setSuppressSubmitting(true);
    setErrorMessage(null);
    try {
      await marketingHttp.post('/audience/unsubscribed/suppress', { email, phone, channel, reason });
      setActionBanner(`Suppressed ${email || phone} from future ${channel} broadcasts.`);
      setSuppressForm({ email: '', phone: '', channel: 'all', reason: 'Admin manual suppression' });
      fetchSegmentsAndSuppression();
      fetchAudience();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Failed to suppress contact'));
    } finally {
      setSuppressSubmitting(false);
    }
  };

  const handleResubscribeContact = async (record) => {
    try {
      await marketingHttp.post('/audience/unsubscribed/resubscribe', {
        id: record._id,
        email: record.email,
        phone: record.phone
      });
      setActionBanner(`Restored ${record.email || record.phone} to active audience eligibility.`);
      fetchSegmentsAndSuppression();
      fetchAudience();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Failed to resubscribe contact'));
    }
  };

  // Non-geo filter helper so drill-down counts remain consistent with active category/search/group/warehouse filters
  const matchesNonGeoFilters = useCallback((item) => {
    const computedType = item.type || classifyEpc(item);
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (item.name || '').toLowerCase().includes(q) ||
      (item.contactPerson || '').toLowerCase().includes(q) ||
      (item.phone || '').includes(q) ||
      (item.email || '').toLowerCase().includes(q) ||
      (item.gstin || '').toLowerCase().includes(q);

    const matchesCategory =
      selectedGroup === 'ALL' || computedType === selectedGroup;

    const matchesSubtype =
      selectedEpcSubtype === 'ALL' ||
      (item.epc_subtype || '').toLowerCase().trim() === selectedEpcSubtype.toLowerCase().trim();

    let matchesKitGroup = true;
    if (selectedKitGroup !== 'ALL') {
      const target = String(selectedKitGroup).trim().toLowerCase();
      const ids = (item.group_ids || []).map((id) => String(id).trim().toLowerCase());
      const names = (item.group_names || []).map((n) => String(n).trim().toLowerCase());
      const grpObj = groupsCatalog.find((g) => String(g._id || g.id).toLowerCase() === target || String(g.name || '').toLowerCase() === target);
      const grpName = grpObj ? String(grpObj.name || '').trim().toLowerCase() : '';
      matchesKitGroup = ids.includes(target) || names.includes(target) || (grpName && names.includes(grpName));
    }

    const matchesWarehouse = (() => {
      if (selectedWarehouse === 'ALL') return true;
      const whTarget = String(selectedWarehouse).toLowerCase().trim();
      const wName = (item.warehouse_name || item.warehouse || '').toLowerCase();
      const wCode = (item.warehouse_code || '').toLowerCase();
      const wId = (item.warehouse_id || '').toLowerCase();
      return wId === whTarget || wCode === whTarget || wName === whTarget || wName.includes(whTarget);
    })();

    return matchesSearch && matchesCategory && matchesSubtype && matchesKitGroup && matchesWarehouse;
  }, [search, selectedGroup, selectedEpcSubtype, selectedKitGroup, selectedWarehouse, groupsCatalog]);

  const nonGeoAudiences = useMemo(
    () => audiences.filter(matchesNonGeoFilters),
    [audiences, matchesNonGeoFilters]
  );

  // Distinct Filter Dropdown Lists (Dynamic from Live Masters & Loaded Audiences)
  const availableStates = useMemo(() => {
    const set = new Set();
    liveStates.forEach((s) => { if (s.name) set.add(s.name); });
    audiences.forEach((a) => { if (a.state && !IGNORED_STATES.has(clean(a.state))) set.add(a.state); });
    return Array.from(set).sort();
  }, [liveStates, audiences]);

  const availableClusters = useMemo(() => {
    const set = new Set();
    const stTarget = selectedState !== 'ALL' ? clean(selectedState) : '';
    liveClusters.forEach((c) => {
      if (stTarget && clean(c.state_name) !== stTarget) return;
      const name = c.cluster_name || c.name;
      if (name) set.add(name);
    });
    audiences.forEach((a) => {
      if (stTarget && clean(a.state) !== stTarget) return;
      if (a.cluster && !IGNORED_CLUSTERS.has(clean(a.cluster))) set.add(a.cluster);
    });
    return Array.from(set).sort();
  }, [liveClusters, audiences, selectedState]);

  const availableDistricts = useMemo(() => {
    const set = new Set();
    const stTarget = selectedState !== 'ALL' ? clean(selectedState) : '';
    const clTarget = selectedCluster !== 'ALL' ? clean(selectedCluster) : '';
    audiences.forEach((a) => {
      if (stTarget && clean(a.state) !== stTarget) return;
      if (clTarget && clean(a.cluster) !== clTarget) return;
      if (a.district) set.add(a.district);
    });
    return Array.from(set).sort();
  }, [audiences, selectedState, selectedCluster]);

  const availableWarehouses = useMemo(() => {
    const map = new Map();
    (liveWarehouses || []).forEach((w) => {
      if (!w || w.is_active === false || w.is_active === 0) return;
      const code = String(w.warehouse_code || w.code || '').trim();
      const name = String(w.warehouse_name || w.name || code).trim();
      const value = code || name;
      if (!value || map.has(value.toLowerCase())) return;
      const label = code && name && name !== code ? `${name} (${code})` : (name || code);
      map.set(value.toLowerCase(), { value, name, code, label });
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [liveWarehouses]);

  // Exact geo filter matcher (also supports synthetic Unassigned / Unspecified buckets)
  const matchesTerritory = useCallback((item, stFilter, clFilter, distFilter) => {
    if (stFilter && stFilter !== 'ALL') {
      const itemSt = clean(item.state);
      const targetSt = clean(stFilter);
      if (itemSt !== targetSt && !itemSt.includes(targetSt) && !targetSt.includes(itemSt)) return false;
    }
    if (clFilter && clFilter !== 'ALL') {
      const isUnmappedFilter = clFilter === 'Unassigned / Missing District' || IGNORED_CLUSTERS.has(clean(clFilter));
      if (isUnmappedFilter) {
        if (!IGNORED_CLUSTERS.has(clean(item.cluster))) return false;
      } else {
        const itemCl = clean(item.cluster);
        const targetCl = clean(clFilter);
        if (itemCl !== targetCl && !itemCl.includes(targetCl) && !targetCl.includes(itemCl)) return false;
      }
    }
    if (distFilter && distFilter !== 'ALL') {
      if (distFilter === 'Unspecified / Missing District') {
        if (String(item.district || '').trim()) return false;
      } else {
        const itemDist = cleanDist(item.district);
        const targetDist = cleanDist(distFilter);
        if (itemDist !== targetDist) return false;
      }
    }
    return true;
  }, []);

  // Filtered audience table data (full-width contacts table below map)
  const filteredAudiences = useMemo(
    () => nonGeoAudiences.filter((item) => matchesTerritory(item, selectedState, selectedCluster, selectedDistrict)),
    [nonGeoAudiences, matchesTerritory, selectedState, selectedCluster, selectedDistrict]
  );

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedGroup, selectedEpcSubtype, selectedKitGroup, selectedState, selectedCluster, selectedDistrict, selectedWarehouse]);

  const totalPages = Math.max(1, Math.ceil(filteredAudiences.length / PAGE_SIZE));
  const paginatedAudiences = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredAudiences.slice(start, start + PAGE_SIZE);
  }, [filteredAudiences, currentPage]);

  // State-wise, Cluster-wise, and District-wise drill-down counts & map polygons
  const { audienceStateCounts, audienceClusterCounts, audienceDistrictCounts, audienceMapDistrictsData } = useMemo(() => {
    const sMap = new Map();
    const cMap = new Map();
    const dCountMap = new Map();
    const dPolyMap = new Map();
    const clusterByName = new Map();

    // Seed active clusters' member districts so territory polygons render accurately
    (liveClusters || []).forEach((cl) => {
      const cName = String(cl.cluster_name || cl.name || '').trim();
      const stName = String(cl.state_name || '').trim();
      if (cName) clusterByName.set(clean(cName), cl);
      if (cl.cluster_code) clusterByName.set(clean(cl.cluster_code), cl);
      (cl.district_names || []).forEach((dnRaw) => {
        const dn = String(dnRaw || '').trim();
        if (!dn) return;
        const key = `${clean(stName)}__${clean(dn)}`;
        if (!dPolyMap.has(key)) {
          dPolyMap.set(key, {
            name: dn,
            district_name: dn,
            state_name: stName,
            cluster_id: cl._id || cName,
            cluster_name: cName,
            cluster_code: cl.cluster_code || '',
            cluster_color: cl.color_code || '',
            status: 'available',
            epc_count: 0
          });
        }
      });
    });

    for (const item of nonGeoAudiences) {
      const stName = String(item.state || '').trim();
      const cName = String(item.cluster || '').trim();
      const dName = String(item.district || '').trim();
      const computedType = item.type || classifyEpc(item);
      const isIgnoredState = IGNORED_STATES.has(clean(stName));
      const isIgnoredCluster = IGNORED_CLUSTERS.has(clean(cName));

      if (!isIgnoredState) {
        const sKey = clean(stName);
        if (!sMap.has(sKey)) {
          sMap.set(sKey, { name: stName, unique_leads: 0, count: 0, buyer_epcs: 0, verified_epcs: 0, registered_epcs: 0 });
        }
        const stRow = sMap.get(sKey);
        stRow.unique_leads += 1;
        stRow.count += 1;
        if (computedType === 'Buyer EPC') stRow.buyer_epcs += 1;
        else if (computedType === 'Verified EPC') stRow.verified_epcs += 1;
        else stRow.registered_epcs += 1;
      }

      if (!isIgnoredCluster) {
        const cKey = `${clean(stName)}__${clean(cName)}`;
        if (!cMap.has(cKey)) {
          cMap.set(cKey, {
            name: cName,
            cluster_name: cName,
            cluster_code: item.cluster_code || clusterByName.get(clean(cName))?.cluster_code || '',
            state_name: isIgnoredState ? '' : stName,
            is_unmapped: false,
            unique_leads: 0,
            count: 0
          });
        }
        const cRow = cMap.get(cKey);
        cRow.unique_leads += 1;
        cRow.count += 1;
      } else if (!isIgnoredState) {
        // Track unmapped / missing-district EPCs transparently so SUM(clusters) === State Total
        const cKey = `${clean(stName)}__unmapped`;
        if (!cMap.has(cKey)) {
          cMap.set(cKey, {
            name: 'Unassigned / Missing District',
            cluster_name: 'Unassigned / Missing District',
            cluster_code: 'UNMAPPED',
            state_name: stName,
            is_unmapped: true,
            unique_leads: 0,
            count: 0
          });
        }
        const cRow = cMap.get(cKey);
        cRow.unique_leads += 1;
        cRow.count += 1;
      }

      if (!isIgnoredState) {
        const effDist = dName || 'Unspecified / Missing District';
        const dk = `${clean(stName)}__${dName ? cleanDist(dName) : 'unspecified'}`;
        if (!dCountMap.has(dk)) {
          dCountMap.set(dk, {
            name: effDist,
            district_name: effDist,
            state_name: stName,
            cluster_name: isIgnoredCluster ? 'Unassigned / Missing District' : cName,
            is_unspecified: !dName,
            unique_leads: 0,
            count: 0
          });
        }
        const dRow = dCountMap.get(dk);
        dRow.unique_leads += 1;
        dRow.count += 1;

        if (dName) {
          const existingPoly = dPolyMap.get(`${clean(stName)}__${cleanDist(dName)}`) || dPolyMap.get(`${clean(stName)}__${clean(dName)}`);
          const clMeta = !isIgnoredCluster ? clusterByName.get(clean(cName)) : null;
          if (existingPoly) {
            existingPoly.epc_count = Number(existingPoly.epc_count || 0) + 1;
            if (!existingPoly.cluster_name && !isIgnoredCluster) existingPoly.cluster_name = cName;
          } else {
            dPolyMap.set(`${clean(stName)}__${cleanDist(dName)}`, {
              name: dName,
              district_name: dName,
              state_name: stName,
              cluster_id: clMeta?._id || (!isIgnoredCluster ? cName : ''),
              cluster_name: !isIgnoredCluster ? cName : (clMeta?.cluster_name || ''),
              cluster_code: item.cluster_code || clMeta?.cluster_code || '',
              cluster_color: clMeta?.color_code || '',
              status: 'available',
              epc_count: 1
            });
          }
        }
      }
    }

    return {
      // Keep map & drill-down counts sorted so real clusters/districts appear first
      audienceStateCounts: Array.from(sMap.values()).sort((a, b) => b.count - a.count),
      audienceClusterCounts: Array.from(cMap.values()).sort((a, b) => {
        if (Boolean(a.is_unmapped) !== Boolean(b.is_unmapped)) return a.is_unmapped ? 1 : -1;
        return b.count - a.count;
      }),
      audienceDistrictCounts: Array.from(dCountMap.values()).sort((a, b) => {
        if (Boolean(a.is_unspecified) !== Boolean(b.is_unspecified)) return a.is_unspecified ? 1 : -1;
        return b.count - a.count;
      }),
      audienceMapDistrictsData: Array.from(dPolyMap.values())
    };
  }, [nonGeoAudiences, liveClusters]);

  // Visible Clusters & Districts inside Drill-Down Table
  const visibleClusters = useMemo(() => {
    if (selectedState === 'ALL') return audienceClusterCounts;
    const stTok = clean(selectedState);
    return audienceClusterCounts.filter((c) => clean(c.state_name) === stTok);
  }, [audienceClusterCounts, selectedState]);

  const visibleDistricts = useMemo(() => {
    const stTok = selectedState !== 'ALL' ? clean(selectedState) : '';
    const clTok = selectedCluster !== 'ALL' ? clean(selectedCluster) : '';
    return audienceDistrictCounts.filter((d) => {
      const okSt = !stTok || clean(d.state_name) === stTok;
      const okCl = !clTok || clean(d.cluster_name) === clTok;
      return okSt && okCl;
    });
  }, [audienceDistrictCounts, selectedState, selectedCluster]);

  // Open Territory EPC Details Modal
  const openTerritoryDetailsModal = ({ stateName = 'ALL', clusterName = 'ALL', districtName = 'ALL', label = 'All India' } = {}) => {
    setDetailsModal({
      open: true,
      title: label || [stateName !== 'ALL' ? stateName : null, clusterName !== 'ALL' ? clusterName : null, districtName !== 'ALL' ? districtName : null].filter(Boolean).join(' / ') || 'All India',
      stateName,
      clusterName,
      districtName,
      search: ''
    });
  };

  // Filtered rows inside Details Modal
  const modalMatchingRows = useMemo(() => {
    if (!detailsModal.open) return [];
    const q = detailsModal.search.trim().toLowerCase();
    return nonGeoAudiences.filter((item) => {
      if (!matchesTerritory(item, detailsModal.stateName, detailsModal.clusterName, detailsModal.districtName)) return false;
      if (!q) return true;
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.contactPerson || '').toLowerCase().includes(q) ||
        (item.phone || '').includes(q) ||
        (item.email || '').toLowerCase().includes(q) ||
        (item.gstin || '').toLowerCase().includes(q) ||
        (item.district || '').toLowerCase().includes(q)
      );
    });
  }, [detailsModal, nonGeoAudiences, matchesTerritory]);

  // Jump straight to EPC Marketing Campaign Wizard pre-filled with exact State/Cluster/District & EPC Category/Group
  const handleRunCampaign = ({ stateName = '', clusterName = '', districtName = '' } = {}) => {
    const params = new URLSearchParams({ from_territory: '1' });
    const st = stateName && stateName !== 'ALL' ? stateName : (selectedState !== 'ALL' ? selectedState : '');
    const cl = clusterName && clusterName !== 'ALL' ? clusterName : (selectedCluster !== 'ALL' ? selectedCluster : '');
    const dt = districtName && districtName !== 'ALL' ? districtName : (selectedDistrict !== 'ALL' ? selectedDistrict : '');
    if (st) params.set('state_name', st);
    if (cl) params.set('cluster_name', cl);
    if (dt) params.set('district_name', dt);
    if (selectedGroup !== 'ALL') params.set('epc_type', selectedGroup);
    if (selectedKitGroup !== 'ALL') {
      const grpObj = groupsCatalog.find((g) => String(g._id || g.id) === String(selectedKitGroup) || g.name === selectedKitGroup);
      params.set('group', grpObj?.name || selectedKitGroup);
    }
    navigate(`/marketing-panel/create-campaign?${params.toString()}`);
  };

  // CSV Download for Territory Details Modal
  const handleDownloadModalCsv = () => {
    if (!modalMatchingRows.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Company Name', 'Contact Person', 'Phone', 'Email', 'Category', 'GSTIN', 'Lifetime Orders', 'State', 'Cluster', 'District', 'Warehouse'];
    const lines = [
      headers.join(','),
      ...modalMatchingRows.map((r) => [
        esc(r.name),
        esc(r.contactPerson),
        esc(r.phone),
        esc(r.email),
        esc(r.type || classifyEpc(r)),
        esc(r.gstin || ''),
        esc(r.lifetimeOrders || 0),
        esc(r.state || ''),
        esc(r.cluster || ''),
        esc(r.district || ''),
        esc(r.warehouse || '')
      ].join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `epc_audience_${clean(detailsModal.title) || 'all_india'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetAllFilters = () => {
    setSelectedState('ALL');
    setSelectedCluster('ALL');
    setSelectedDistrict('ALL');
    setSelectedGroup('ALL');
    setSelectedEpcSubtype('ALL');
    setSelectedKitGroup('ALL');
    setSelectedWarehouse('ALL');
    setSearch('');
    setMapTerritoryTab('states');
  };

  // Dynamic BDE-Style Bulk Import Submit Handler
  const handleBulkAudienceImport = async (validRows, { batchDefaults, requiredFields }) => {
    const transformedPayload = validRows.map((row) => ({
      name: row.company_name,
      company_name: row.company_name,
      contact_person: row.contact_person || row.company_name,
      phone: row.mobile_number,
      mobile_number: row.mobile_number,
      email: row.email || null,
      gstin: row.gst_number || null,
      gst_number: row.gst_number || null,
      state_name: row.state_name || batchDefaults?.default_state || '',
      district_name: row.district_name || batchDefaults?.default_district || '',
      cluster_id: row.cluster_id || null,
      cluster_name: row.cluster_name || batchDefaults?.default_cluster || '',
      cluster_code: row.cluster_code || '',
      pincode: row.pincode || '',
      address_line: row.address_line || '',
      epc_type: row.epc_type || batchDefaults?.default_epc_type || '',
      group: row.group || '',
      lead_source: row.lead_source || batchDefaults?.default_lead_source || 'audience_dynamic_import',
      interested_products: row.interested_products || '',
      follow_up_date: row.follow_up_date || '',
      remarks: row.remarks || batchDefaults?.default_remarks || '',
      lifetime_orders: Number(row.lifetime_orders || 0),
      custom_attributes: row._customFields || {},
    }));

    const res = await marketingHttp.post('/audience/import-leads', {
      leads: transformedPayload,
      default_settings: { ...batchDefaults, required_fields: requiredFields }
    });

    if (res.data?.success) {
      setImportFeedback(res.data.message || `Successfully imported ${transformedPayload.length} leads!`);
      await fetchAudience();
    }

    return {
      success: Boolean(res.data?.success),
      message: res.data?.message || `Imported ${transformedPayload.length} leads.`,
      skippedDetails: res.data?.skipped_details || [],
    };
  };

  const hasActiveFilter =
    selectedState !== 'ALL' ||
    selectedCluster !== 'ALL' ||
    selectedDistrict !== 'ALL' ||
    selectedGroup !== 'ALL' ||
    selectedEpcSubtype !== 'ALL' ||
    selectedKitGroup !== 'ALL' ||
    selectedWarehouse !== 'ALL' ||
    Boolean(search.trim());

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full pb-12">

      {/* ── Top Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaUsers className="w-3.5 h-3.5" />
            <span>Audience &amp; Contact Hub • Territory Drill-Down &amp; CRM Sync</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Contact &amp; Audience Management</h1>
          <p className="text-sm text-slate-500">
            Drill down State → Cluster → District across verified, registered &amp; buyer EPC partners, inspect details, and launch targeted campaigns.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => handleRunCampaign()}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
          >
            <FaBullhorn />
            <span>Run Campaign</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
          >
            <FaFileImport />
            <span>Bulk Upload (Excel / CSV)</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{importFeedback}</span>
          <button type="button" onClick={() => setImportFeedback(null)} className="cursor-pointer">
            <FaTimes />
          </button>
        </div>
      )}

      {/* ── Metric Cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total EPC Database</span>
            <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs">
              <FaUsers />
            </div>
          </div>
          <div className="text-2xl font-black">{stats.total_epc_database.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-slate-500">Connected across all panels</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Unique Eligible</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xs">
              <FaShieldAlt />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{stats.unique_eligible_epcs.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-emerald-600 font-semibold">Strict Deduplication Applied</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-emerald-500/30 shadow-xs bg-emerald-50/20 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">Buyer EPCs</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center text-xs font-bold">✓</div>
          </div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">{stats.buyer_epcs.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-emerald-600 font-semibold">Placed at least 1 order</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-blue-500/30 shadow-xs bg-blue-50/20 dark:bg-blue-950/20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider">Verified EPCs</span>
            <div className="w-7 h-7 rounded-lg bg-blue-500 text-white flex items-center justify-center text-xs font-bold">
              <FaCheckCircle />
            </div>
          </div>
          <div className="text-2xl font-black text-blue-700 dark:text-blue-300">{stats.verified_epcs.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-blue-600 font-semibold">GSTIN verified • 0 Orders</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-amber-500/30 shadow-xs bg-amber-50/20 dark:bg-amber-950/20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">Registered EPCs</span>
            <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center text-xs font-bold">!</div>
          </div>
          <div className="text-2xl font-black text-amber-700 dark:text-amber-300">{stats.registered_epcs.toLocaleString('en-IN')}</div>
          <span className="text-[11px] text-amber-600 font-semibold">Awaiting GSTIN verification</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active Clusters</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center text-xs">
              <FaMapMarkerAlt />
            </div>
          </div>
          <div className="text-2xl font-black text-indigo-600">
            {audienceClusterCounts.filter((c) => !c.is_unmapped).length}
          </div>
          <span className="text-[11px] text-slate-500">Across {audienceStateCounts.length} Indian States</span>
        </div>
      </div>

      {/* ── Strict Deduplication & Classification Banner ── */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-blue-900/10 via-indigo-900/10 to-transparent border border-blue-200 dark:border-blue-900/50 flex items-start gap-3">
        <FaShieldAlt className="text-blue-600 dark:text-blue-400 text-lg shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300">
          <strong className="text-blue-600 dark:text-blue-400 font-bold">SolarKits Universal Lead &amp; EPC Sync Active:</strong> All EPCs are connected to the central database and strictly classified:
          <span className="inline-flex items-center gap-1 mx-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 font-bold">🟢 Buyer EPC (Purchased Kits)</span>
          <span className="inline-flex items-center gap-1 mx-1.5 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 font-bold">🔵 Verified EPC (GSTIN OK, 0 Orders)</span>
          <span className="inline-flex items-center gap-1 mx-1.5 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 font-bold">🟠 Registered EPC (No GSTIN)</span>.
        </div>
      </div>

      {/* ── Full-Width Search & Filters Bar (Contact & Audience + District & Kit/Custom Groups) ── */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs space-y-3">
        <div className="relative w-full">
          <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by EPC Company, Contact Name, Mobile, Email or GSTIN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">EPC Category</label>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All Categories</option>
              <option value="Buyer EPC">🟢 Buyer EPCs (Ordered)</option>
              <option value="Verified EPC">🔵 Verified EPCs (GSTIN OK)</option>
              <option value="Registered EPC">🟠 Registered EPCs (No GST)</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">EPC Type (Sub-Filter)</label>
            <select
              value={selectedEpcSubtype}
              onChange={(e) => setSelectedEpcSubtype(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All EPC Types</option>
              {epcTypesCatalog.map((et) => (
                <option key={et._id || et.id || et.name} value={et.name}>{et.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">Kit / Custom Groups</label>
            <select
              value={selectedKitGroup}
              onChange={(e) => setSelectedKitGroup(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-indigo-700 dark:text-indigo-300"
            >
              <option value="ALL">All Kit / Custom Groups</option>
              {groupsCatalog.map((g) => (
                <option key={g._id || g.id || g.name} value={g._id || g.name}>{g.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">State / Territory</label>
            <select
              value={selectedState}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedState(val);
                setSelectedCluster('ALL');
                setSelectedDistrict('ALL');
                setMapTerritoryTab(val !== 'ALL' ? 'clusters' : 'states');
              }}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All States</option>
              {availableStates.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">Cluster / Region</label>
            <select
              value={selectedCluster}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCluster(val);
                setSelectedDistrict('ALL');
                if (val !== 'ALL') setMapTerritoryTab('districts');
              }}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All Clusters</option>
              {availableClusters.map((cl) => (
                <option key={cl} value={cl}>{cl}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">District / City</label>
            <select
              value={selectedDistrict}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDistrict(val);
                if (val !== 'ALL') setMapTerritoryTab('districts');
              }}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All Districts</option>
              {availableDistricts.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 mb-1">Active Warehouse</label>
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
            >
              <option value="ALL">All Warehouses</option>
              {availableWarehouses.map((wh) => (
                <option key={wh.value} value={wh.value}>{wh.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Banners */}
      {errorMessage && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><FaExclamationTriangle /> {errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="cursor-pointer"><FaTimes /></button>
        </div>
      )}
      {actionBanner && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><FaCheckCircle /> {actionBanner}</span>
          <button onClick={() => setActionBanner(null)} className="cursor-pointer"><FaTimes /></button>
        </div>
      )}

      {/* ── TERRITORY DRILL-DOWN TABLE + INDIA MAP (Transferred from Central Lead Database) ── */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs space-y-3">
        {/* Breadcrumb & Tab Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-700 pb-3">
          <div className="flex items-center flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setSelectedState('ALL');
                setSelectedCluster('ALL');
                setSelectedDistrict('ALL');
                setMapTerritoryTab('states');
              }}
              className={`font-bold px-2.5 py-1 rounded-lg cursor-pointer ${
                selectedState === 'ALL'
                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              All India ({nonGeoAudiences.length.toLocaleString('en-IN')})
            </button>
            {selectedState !== 'ALL' && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCluster('ALL');
                    setSelectedDistrict('ALL');
                    setMapTerritoryTab('clusters');
                  }}
                  className="font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer"
                >
                  {selectedState}
                </button>
              </>
            )}
            {selectedCluster !== 'ALL' && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDistrict('ALL');
                    setMapTerritoryTab('districts');
                  }}
                  className="font-bold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                >
                  {selectedCluster}
                </button>
              </>
            )}
            {selectedDistrict !== 'ALL' && (
              <>
                <span className="text-slate-400">/</span>
                <span className="font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {selectedDistrict}
                </span>
              </>
            )}
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="ml-2 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Clear Filters ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                openTerritoryDetailsModal({
                  stateName: selectedState,
                  clusterName: selectedCluster,
                  districtName: selectedDistrict,
                  label:
                    [
                      selectedState !== 'ALL' ? selectedState : null,
                      selectedCluster !== 'ALL' ? selectedCluster : null,
                      selectedDistrict !== 'ALL' ? selectedDistrict : null
                    ]
                      .filter(Boolean)
                      .join(' / ') || 'All India'
                })
              }
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-2xs"
            >
              View All EPC Details ({filteredAudiences.length.toLocaleString('en-IN')})
            </button>
            <button
              type="button"
              onClick={() => handleRunCampaign()}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
            >
              <FaBullhorn className="w-3 h-3" /> Run Campaign
            </button>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setMapTerritoryTab('states')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                  mapTerritoryTab === 'states' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                States ({audienceStateCounts.length})
              </button>
              <button
                type="button"
                onClick={() => setMapTerritoryTab('clusters')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                  mapTerritoryTab === 'clusters' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Clusters ({visibleClusters.length})
              </button>
              <button
                type="button"
                onClick={() => setMapTerritoryTab('districts')}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                  mapTerritoryTab === 'districts' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Districts ({visibleDistricts.length})
              </button>
            </div>
          </div>
        </div>

        {/* 2-Col Drill-Down Table (LEFT) + Interactive India Choropleth Map (RIGHT) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: State -> Cluster -> District Drill-Down List */}
          <div className="lg:col-span-5 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden max-h-[440px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-500 sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2.5">
                    {mapTerritoryTab === 'states'
                      ? 'State (Click for Clusters)'
                      : mapTerritoryTab === 'clusters'
                      ? 'Cluster (Click for Districts)'
                      : 'District (Click to Filter)'}
                  </th>
                  <th className="px-3 py-2.5 text-right">EPCs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {loading && audiences.length === 0 ? (
                  <tr>
                    <td colSpan="2" className="px-3 py-10 text-center text-slate-400">
                      Loading territory EPC counts...
                    </td>
                  </tr>
                ) : mapTerritoryTab === 'states' ? (
                  audienceStateCounts.length === 0 ? (
                    <tr>
                      <td colSpan="2" className="px-3 py-10 text-center text-slate-400">
                        No state EPC data found
                      </td>
                    </tr>
                  ) : (
                    audienceStateCounts.map((st) => (
                      <tr
                        key={st.name}
                        onClick={() => {
                          setSelectedState(st.name);
                          setSelectedCluster('ALL');
                          setSelectedDistrict('ALL');
                          setMapTerritoryTab('clusters');
                        }}
                        className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${
                          clean(selectedState) === clean(st.name) ? 'bg-teal-50 dark:bg-teal-950/30 font-bold' : ''
                        }`}
                      >
                        <td className="px-3 py-2 flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                          <FaMapMarkerAlt className="text-teal-600 shrink-0" />
                          <span className="truncate">{st.name}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-teal-700 dark:text-teal-300">
                          <div className="flex items-center justify-end gap-1.5">
                            <span>{st.count.toLocaleString('en-IN')}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openTerritoryDetailsModal({ stateName: st.name, label: st.name });
                              }}
                              className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold hover:bg-teal-700 cursor-pointer"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              title={`Run campaign in ${st.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRunCampaign({ stateName: st.name });
                              }}
                              className="p-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white cursor-pointer"
                            >
                              <FaBullhorn className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )
                ) : mapTerritoryTab === 'clusters' ? (
                  visibleClusters.length === 0 ? (
                    <tr>
                      <td colSpan="2" className="px-3 py-10 text-center text-slate-400">
                        No clusters found for selection
                      </td>
                    </tr>
                  ) : (
                    visibleClusters.map((cl) => (
                      <tr
                        key={`${cl.state_name}-${cl.name}`}
                        onClick={() => {
                          if (cl.state_name) setSelectedState(cl.state_name);
                          setSelectedCluster(cl.name);
                          setSelectedDistrict('ALL');
                          setMapTerritoryTab('districts');
                        }}
                        className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${
                          clean(selectedCluster) === clean(cl.name) ? 'bg-indigo-50 dark:bg-indigo-950/30 font-bold' : ''
                        }`}
                      >
                        <td className="px-3 py-2">
                          <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                            <FaLayerGroup className="text-indigo-500 shrink-0" />
                            <span className="truncate">{cl.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {cl.state_name || 'Mapped Cluster'}
                            {cl.cluster_code && cl.cluster_code !== cl.name ? ` • ${cl.cluster_code}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-indigo-600 dark:text-indigo-300">
                          <div className="flex items-center justify-end gap-1.5">
                            <span>{cl.count.toLocaleString('en-IN')}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openTerritoryDetailsModal({
                                  stateName: cl.state_name || selectedState,
                                  clusterName: cl.name,
                                  label: [cl.state_name || (selectedState !== 'ALL' ? selectedState : null), cl.name].filter(Boolean).join(' / ')
                                });
                              }}
                              className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              title={`Run campaign in ${cl.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRunCampaign({ stateName: cl.state_name || selectedState, clusterName: cl.name });
                              }}
                              className="p-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white cursor-pointer"
                            >
                              <FaBullhorn className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )
                ) : visibleDistricts.length === 0 ? (
                  <tr>
                    <td colSpan="2" className="px-3 py-10 text-center text-slate-400">
                      No districts found for selection
                    </td>
                  </tr>
                ) : (
                  visibleDistricts.map((dist) => (
                    <tr
                      key={`${dist.state_name}-${dist.name}`}
                      onClick={() => {
                        if (dist.state_name) setSelectedState(dist.state_name);
                        if (dist.cluster_name) setSelectedCluster(dist.cluster_name);
                        setSelectedDistrict(dist.name);
                      }}
                      className={`cursor-pointer hover:bg-teal-50/60 dark:hover:bg-slate-700/50 ${
                        clean(selectedDistrict) === clean(dist.name) ? 'bg-emerald-50 dark:bg-emerald-950/30 font-bold' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{dist.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {dist.cluster_name ? `${dist.cluster_name} • ` : ''}{dist.state_name}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-600 dark:text-emerald-300">
                        <div className="flex items-center justify-end gap-1.5">
                          <span>{dist.count.toLocaleString('en-IN')}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openTerritoryDetailsModal({
                                stateName: dist.state_name || selectedState,
                                clusterName: dist.cluster_name || selectedCluster,
                                districtName: dist.name,
                                label: `${dist.state_name || ''} / ${dist.name}`
                              });
                            }}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            title={`Run campaign in ${dist.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRunCampaign({
                                stateName: dist.state_name || selectedState,
                                clusterName: dist.cluster_name || selectedCluster,
                                districtName: dist.name
                              });
                            }}
                            className="p-1 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white cursor-pointer"
                          >
                            <FaBullhorn className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Right: Interactive India Choropleth Map */}
          <div className="lg:col-span-7 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden h-[440px] bg-slate-50 dark:bg-slate-900">
            <IndiaChoroplethMap
              districtsData={audienceMapDistrictsData}
              clustersList={
                selectedState !== 'ALL'
                  ? (liveClusters || []).filter((c) => clean(c.state_name) === clean(selectedState))
                  : (liveClusters || [])
              }
              mapViewMode="clusters"
              selectedState={selectedState !== 'ALL' ? selectedState : ''}
              selectedCluster={selectedCluster !== 'ALL' ? selectedCluster : ''}
              searchDistrict={selectedDistrict !== 'ALL' ? selectedDistrict : ''}
              showTerritoryCounts={true}
              countLabel="EPCs"
              stateCounts={audienceStateCounts}
              clusterCounts={audienceClusterCounts}
              activeTerritoryTab={mapTerritoryTab}
              onDistrictClick={(distInfo) => {
                const stName = distInfo?.state_name || '';
                const dName = distInfo?.district_name || distInfo?.name || '';
                const clName = distInfo?.cluster_name || '';
                if (dName) {
                  if (stName) setSelectedState(stName);
                  if (clName) setSelectedCluster(clName);
                  setSelectedDistrict(dName);
                  setMapTerritoryTab('districts');
                } else if (clName) {
                  if (stName) setSelectedState(stName);
                  setSelectedCluster(clName);
                  setSelectedDistrict('ALL');
                  setMapTerritoryTab('districts');
                } else if (stName) {
                  setSelectedState(stName);
                  setSelectedCluster('ALL');
                  setSelectedDistrict('ALL');
                  setMapTerritoryTab('clusters');
                }
              }}
            />
          </div>
        </div>
      </div>

      {/* ── BELOW MAP: Full-Width CRM View Tabs & Contact Audience Table (20k+ EPCs) ── */}
      <div ref={contactsTableRef} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-800 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs text-xs font-bold">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('contacts')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'contacts'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <FaUsers />
              <span>Active Contacts ({filteredAudiences.length.toLocaleString('en-IN')})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unsubscribed')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'unsubscribed'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <FaShieldAlt />
              <span>Unsubscribed / Suppressed ({unsubscribedList.length})</span>
            </button>
          </div>

          {hasActiveFilter && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px]">
              <FiMapPin />
              <span>
                {[
                  selectedState !== 'ALL' ? selectedState : 'All India',
                  selectedCluster !== 'ALL' ? selectedCluster : null,
                  selectedDistrict !== 'ALL' ? selectedDistrict : null,
                  selectedGroup !== 'ALL' ? selectedGroup : null
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </span>
              <button type="button" onClick={resetAllFilters} className="font-black underline cursor-pointer ml-1">
                Reset
              </button>
            </div>
          )}
        </div>

        {/* Full-Width Audience Table */}
        {activeTab === 'contacts' && (
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs overflow-hidden">
            <div className="p-3.5 border-b border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Displaying <strong>{filteredAudiences.length.toLocaleString('en-IN')}</strong> matching EPC partners
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={fetchAudience}
                  className="text-xs text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <FaSyncAlt className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh Database
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[560px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase tracking-wider font-bold sticky top-0 z-10 backdrop-blur-xs">
                  <tr>
                    <th className="p-3 pl-4">EPC Company &amp; Contact</th>
                    <th className="p-3">Cluster, District &amp; State</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">GSTIN</th>
                    <th className="p-3">Lifetime Orders</th>
                    <th className="p-3">Channels</th>
                    <th className="p-3">Last Active</th>
                    <th className="p-3 pr-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50 font-medium">
                  {filteredAudiences.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center text-xl">
                            <FiMapPin />
                          </div>
                          <div className="font-bold text-sm text-slate-800 dark:text-slate-200">
                            No EPC Partners matching your current territory / filters
                          </div>
                          <p className="text-xs text-slate-400 max-w-sm">
                            Try adjusting your search query, or clear your filters to view all partners across India.
                          </p>
                          {hasActiveFilter && (
                            <button
                              type="button"
                              onClick={resetAllFilters}
                              className="mt-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                            >
                              <FiRefreshCw className="text-xs" />
                              <span>Show All Areas &amp; Reset Filters</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedAudiences.map((item) => {
                      const computedType = item.type || classifyEpc(item);
                      return (
                        <tr key={item._id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/20 transition-colors">
                          <td className="p-3 pl-4">
                            <div className="font-bold text-slate-800 dark:text-slate-100">{item.name}</div>
                            <div className="text-[11px] text-slate-500">{item.contactPerson} • {item.phone}</div>
                            <div className="text-[10px] text-slate-400">{item.email}</div>
                            {Array.isArray(item.group_names) && item.group_names.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {item.group_names.map((gn) => (
                                  <span key={gn} className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold">
                                    {gn}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-700 dark:text-slate-200">{item.cluster}</div>
                            <div className="text-[11px] text-slate-400">
                              {[item.district, item.state].filter(Boolean).join(', ')}
                            </div>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                                computedType === 'Buyer EPC'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                                  : computedType === 'Verified EPC'
                                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  computedType === 'Buyer EPC' ? 'bg-emerald-500' : computedType === 'Verified EPC' ? 'bg-blue-500' : 'bg-amber-500'
                                }`}
                              />
                              {computedType}
                            </span>
                          </td>
                          <td className="p-3 font-mono text-[11px]">
                            {item.gstin ? (
                              <span className="text-slate-700 dark:text-slate-300 font-semibold">{item.gstin}</span>
                            ) : (
                              <span className="text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded text-[10px] font-bold">
                                Awaiting GSTIN
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <span className="font-extrabold text-slate-900 dark:text-white">
                              {item.lifetimeOrders || 0} Kits
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              <span className={`p-1 rounded-full ${item.whatsappOptIn ? 'bg-emerald-500/10 text-emerald-600' : 'bg-slate-200 text-slate-400'}`} title="WhatsApp Opted In">
                                <FaWhatsapp className="w-3 h-3" />
                              </span>
                              <span className={`p-1 rounded-full ${item.emailVerified ? 'bg-blue-500/10 text-blue-600' : 'bg-slate-200 text-slate-400'}`} title="Email Verified">
                                <FaEnvelope className="w-3 h-3" />
                              </span>
                            </div>
                          </td>
                          <td className="p-3 text-[11px] text-slate-500">
                            {item.lastActive || 'Recent'}
                          </td>
                          <td className="p-3 pr-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSuppressContact({ email: item.email, phone: item.phone, channel: 'all', reason: `Manual suppression for ${item.name}` })}
                              className="px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-[11px] font-bold cursor-pointer transition-colors"
                              title="Add contact to Do-Not-Contact suppression list"
                            >
                              Suppress
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredAudiences.length > PAGE_SIZE && (
              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50/60 dark:bg-slate-900/30">
                <span>
                  Showing <strong>{(currentPage - 1) * PAGE_SIZE + 1}</strong>–
                  <strong>{Math.min(currentPage * PAGE_SIZE, filteredAudiences.length)}</strong> of{' '}
                  <strong>{filteredAudiences.length.toLocaleString('en-IN')}</strong> partners
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-white dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-bold">
                    Page {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-white dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Unsubscribed / Suppressed Tab */}
        {activeTab === 'unsubscribed' && (
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs overflow-hidden p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-xs">
              <input
                type="email"
                value={suppressForm.email}
                onChange={(e) => setSuppressForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="Email to suppress"
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
              <input
                type="text"
                value={suppressForm.phone}
                onChange={(e) => setSuppressForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="Phone / WhatsApp (+91...)"
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
              <select
                value={suppressForm.channel}
                onChange={(e) => setSuppressForm((p) => ({ ...p, channel: e.target.value }))}
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <option value="all">All Channels</option>
                <option value="email">Email Only</option>
                <option value="whatsapp">WhatsApp Only</option>
              </select>
              <input
                type="text"
                value={suppressForm.reason}
                onChange={(e) => setSuppressForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Reason"
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
              <button
                type="button"
                disabled={suppressSubmitting}
                onClick={() => handleSuppressContact(suppressForm)}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {suppressSubmitting ? 'Saving...' : 'Add Suppression'}
              </button>
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase font-bold">
                  <tr>
                    <th className="p-3">Contact</th>
                    <th className="p-3">Channel</th>
                    <th className="p-3">Source</th>
                    <th className="p-3">Reason</th>
                    <th className="p-3">Opted Out At</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {unsubscribedList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        No contacts are currently suppressed or unsubscribed.
                      </td>
                    </tr>
                  ) : (
                    unsubscribedList.map((u) => (
                      <tr key={u._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/20">
                        <td className="p-3">
                          <div className="font-bold">{u.email || '—'}</div>
                          <div className="text-[11px] text-slate-500">{u.phone || '—'}</div>
                        </td>
                        <td className="p-3 uppercase font-bold text-[10px]">{u.channel || 'all'}</td>
                        <td className="p-3 text-[11px] text-slate-500">{u.source || 'link'}</td>
                        <td className="p-3 text-[11px]">{u.reason || 'User opt-out'}</td>
                        <td className="p-3 text-[11px] text-slate-500">
                          {u.unsubscribed_at ? new Date(u.unsubscribed_at).toLocaleString('en-IN') : '—'}
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleResubscribeContact(u)}
                            className="px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                          >
                            Restore / Resubscribe
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Territory EPC Details Modal (View button / View All EPC Details) ── */}
      {detailsModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-5xl max-h-[86vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  EPC Details — {detailsModal.title}
                </h3>
                <p className="text-xs text-slate-500">
                  Showing {Math.min(200, modalMatchingRows.length)} of {modalMatchingRows.length.toLocaleString('en-IN')} matching EPC records (CSV downloads all)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const { stateName, clusterName, districtName } = detailsModal;
                    setDetailsModal((p) => ({ ...p, open: false }));
                    handleRunCampaign({ stateName, clusterName, districtName });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FaBullhorn className="w-3 h-3" /> Run Campaign
                </button>
                <button
                  type="button"
                  onClick={handleDownloadModalCsv}
                  disabled={modalMatchingRows.length === 0}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <FaDownload className="w-3 h-3" /> Download CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (detailsModal.stateName && detailsModal.stateName !== 'ALL') setSelectedState(detailsModal.stateName);
                    if (detailsModal.clusterName && detailsModal.clusterName !== 'ALL') setSelectedCluster(detailsModal.clusterName);
                    if (detailsModal.districtName && detailsModal.districtName !== 'ALL') setSelectedDistrict(detailsModal.districtName);
                    setActiveTab('contacts');
                    setDetailsModal((p) => ({ ...p, open: false }));
                    setTimeout(() => contactsTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  Filter Table Below
                </button>
                <button
                  type="button"
                  onClick={() => setDetailsModal((p) => ({ ...p, open: false }))}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <FaTimes />
                </button>
              </div>
            </div>

            <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
              <input
                type="text"
                value={detailsModal.search}
                onChange={(e) => setDetailsModal((p) => ({ ...p, search: e.target.value }))}
                placeholder="Quick search inside this territory by company, contact, mobile, email, GSTIN, or district..."
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                  <tr>
                    <th className="p-2.5 pl-4">EPC Company / Contact</th>
                    <th className="p-2.5">Mobile / Email</th>
                    <th className="p-2.5">State / Cluster / District</th>
                    <th className="p-2.5">Category</th>
                    <th className="p-2.5">GSTIN</th>
                    <th className="p-2.5 pr-4 text-right">Orders</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {modalMatchingRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        No EPC records found for this selection.
                      </td>
                    </tr>
                  ) : (
                    modalMatchingRows.slice(0, 200).map((row) => {
                      const cType = row.type || classifyEpc(row);
                      return (
                        <tr key={row._id} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                          <td className="p-2.5 pl-4">
                            <div className="font-bold text-slate-900 dark:text-white">{row.name}</div>
                            <div className="text-[10.5px] text-slate-500">{row.contactPerson || '—'}</div>
                          </td>
                          <td className="p-2.5 font-mono text-[11px]">
                            <div>{row.phone || '—'}</div>
                            <div className="text-slate-500">{row.email || '—'}</div>
                          </td>
                          <td className="p-2.5 text-[11px]">
                            <div className="font-semibold">{row.state}</div>
                            <div className="text-slate-500">
                              {[row.cluster, row.district].filter(Boolean).join(' • ') || '—'}
                            </div>
                          </td>
                          <td className="p-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                cType === 'Buyer EPC'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : cType === 'Verified EPC'
                                  ? 'bg-blue-100 text-blue-700'
                                  : 'bg-amber-100 text-amber-700'
                              }`}
                            >
                              {cType}
                            </span>
                          </td>
                          <td className="p-2.5 font-mono text-[11px]">{row.gstin || '—'}</td>
                          <td className="p-2.5 pr-4 text-right font-bold">{row.lifetimeOrders || 0}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <DynamicBulkUploadModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        title="Bulk Upload Audience & EPC Leads"
        subtitle="Import contractor & audience leads via Excel (.xlsx) or CSV with dynamic batch defaults, automatic column renaming, and live inline correction"
        badgeText="Dynamic Fields + Option B Dedupe"
        fieldOptions={EPC_LEAD_FIELD_OPTIONS}
        presets={EPC_LEAD_PRESETS}
        defaultSelectedKeys={['company_name', 'mobile_number', 'gst_number', 'email', 'contact_person', 'district_name', 'state_name']}
        enableDefaultFields={{ state: true, district: true, cluster: true, epcType: true, groups: true, leadSource: true, remarks: true }}
        allowCustomColumns={true}
        customColumnsDefaultOn={true}
        sampleFileName="audience_leads_template.csv"
        submitLabel="Import Leads"
        onSubmitImport={handleBulkAudienceImport}
      />
    </div>
  );
}
