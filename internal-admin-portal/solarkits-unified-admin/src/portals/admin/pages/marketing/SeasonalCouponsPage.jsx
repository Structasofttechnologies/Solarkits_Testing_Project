import React, { useState, useEffect, useMemo } from 'react';
import {
  FaGift, FaPlus, FaSearch, FaCalendarAlt, FaBoxes, FaCheckCircle,
  FaEdit, FaTrash, FaCopy, FaChartLine, FaStore, FaShoppingCart,
  FaToggleOn, FaToggleOff, FaExclamationTriangle, FaWarehouse,
  FaMapMarkerAlt, FaLayerGroup, FaShieldAlt
} from 'react-icons/fa';
import {
  fetchLiveCoupons,
  createLiveCoupon,
  updateLiveCoupon,
  toggleLiveCoupon,
  deleteLiveCoupon,
  fetchCouponCatalog,
  fetchLiveComboKits,
  fetchLiveClusters
} from './services/marketingDataService';
import { extractApiError } from './services/marketingApi';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';

const EMPTY_COUPON_FORM = {
  offer_name: '',
  coupon_code: '',
  discount_type: 'flat',
  discount_value: 5000,
  min_order_value: '',
  max_discount_cap: '',
  start_date: new Date().toISOString().slice(0, 10),
  end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  region_scope: 'pan_platform',
  applicable_warehouses: [],
  applicable_states: [],
  applicable_clusters: [],
  cluster_id: '',
  applicable_scope: 'all_kits',
  products_applicable: [],
  applicable_variants: [],
  customer_category: 'all',
  customer_type: 'all',
  order_tier: 'all',
  min_order_qty: 1,
  total_usage_limit: '',
  per_user_limit: 1,
  single_use_scope: 'per_order',
  single_use_per_epc: false,
  priority: 3,
  max_qty: '',
  stackable: false,
  is_active: true
};

const SINGLE_USE_LABELS = {
  per_order: '1 use / order',
  per_epc_per_kit: '1 use / EPC / kit',
  per_epc_per_variant: '1 use / EPC / variant',
  per_offer_global: '1 use global',
  multiple_allowed: 'Multiple allowed',
  none: 'No restriction'
};

function toIdList(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => String(item?._id || item?.id || item)).filter(Boolean);
}

function toggleInList(list, value) {
  const s = String(value);
  return list.includes(s) ? list.filter((x) => x !== s) : [...list, s];
}

export default function SeasonalCouponsPage({ panelMode = '' }) {
  const isLeadMarketing =
    panelMode === 'lead_marketing' ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/lead-marketing-panel'));
  const resolvedSourcePanel = isLeadMarketing ? 'lead_marketing' : 'epc_marketing';
  const panelLabel = isLeadMarketing ? 'Lead Marketing' : 'EPC Marketing';

  const [coupons, setCoupons] = useState([]);
  const [states, setStates] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [liveKits, setLiveKits] = useState([]);
  const [liveVariants, setLiveVariants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [kitSearch, setKitSearch] = useState('');
  const [variantSearch, setVariantSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);
  const [banner, setBanner] = useState(null);
  const [formData, setFormData] = useState(EMPTY_COUPON_FORM);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cList, catalog] = await Promise.all([
        fetchLiveCoupons(resolvedSourcePanel),
        fetchCouponCatalog().catch(() => null)
      ]);
      setCoupons(cList || []);

      if (catalog && (catalog.kits?.length || catalog.warehouses?.length || catalog.clusters?.length || catalog.states?.length)) {
        setStates(catalog.states || []);
        setWarehouses(catalog.warehouses || []);
        setClusters(catalog.clusters || []);
        setLiveKits(catalog.kits || []);
        setLiveVariants(catalog.variants || []);
      } else {
        const [kList, clList] = await Promise.all([
          fetchLiveComboKits().catch(() => []),
          fetchLiveClusters().catch(() => [])
        ]);
        setLiveKits(kList || []);
        setClusters(clList || []);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to load coupons from database') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [resolvedSourcePanel]);

  useSmartAutoRefresh(['coupons'], () => {
    loadAll();
  });

  // Lookup maps for card labels
  const warehouseById = useMemo(() => new Map(warehouses.map((w) => [String(w._id || w.id), w])), [warehouses]);
  const stateById = useMemo(() => new Map(states.map((s) => [String(s._id || s.id), s])), [states]);
  const clusterById = useMemo(() => new Map(clusters.map((c) => [String(c._id || c.id), c])), [clusters]);
  const kitById = useMemo(() => new Map(liveKits.map((k) => [String(k._id || k.id), k])), [liveKits]);
  const variantById = useMemo(() => new Map(liveVariants.map((v) => [String(v._id || v.id), v])), [liveVariants]);

  // Cascading Location Options: 1. Warehouses -> 2. States -> 3. Clusters
  const cascadedStates = useMemo(() => {
    if (formData.region_scope !== 'selected_filter' || formData.applicable_warehouses.length === 0) return states;
    const selWhIds = new Set(formData.applicable_warehouses.map(String));
    const whStateIds = new Set();
    const whStateNames = new Set();
    const whClusterIds = new Set();
    warehouses.forEach((w) => {
      if (!selWhIds.has(String(w._id || w.id))) return;
      (w.state_ids || []).forEach((sid) => sid && whStateIds.add(String(sid)));
      if (w.state_id) whStateIds.add(String(w.state_id));
      (w.state_names || []).forEach((sn) => sn && whStateNames.add(String(sn).trim().toLowerCase()));
      (w.cluster_ids || []).forEach((cid) => cid && whClusterIds.add(String(cid)));
    });
    clusters.forEach((c) => {
      if (whClusterIds.has(String(c._id || c.id)) && c.state_id) whStateIds.add(String(c.state_id));
    });
    const matched = states.filter(
      (s) => whStateIds.has(String(s._id || s.id)) || whStateNames.has(String(s.name || '').trim().toLowerCase())
    );
    return matched.length > 0 ? matched : states;
  }, [states, warehouses, clusters, formData.region_scope, formData.applicable_warehouses]);

  const cascadedClusters = useMemo(() => {
    let list = clusters;
    if (formData.region_scope === 'selected_filter' && formData.applicable_warehouses.length > 0) {
      const selWhIds = new Set(formData.applicable_warehouses.map(String));
      const whClusterIds = new Set();
      const whStateIds = new Set();
      const whStateNames = new Set();
      warehouses.forEach((w) => {
        if (!selWhIds.has(String(w._id || w.id))) return;
        (w.cluster_ids || []).forEach((cid) => cid && whClusterIds.add(String(cid)));
        (w.state_ids || []).forEach((sid) => sid && whStateIds.add(String(sid)));
        (w.state_names || []).forEach((sn) => sn && whStateNames.add(String(sn).trim().toLowerCase()));
      });
      let filtered = list.filter((c) => whClusterIds.has(String(c._id || c.id)));
      if (filtered.length === 0 && (whStateIds.size > 0 || whStateNames.size > 0)) {
        filtered = list.filter(
          (c) =>
            (c.state_id && whStateIds.has(String(c.state_id))) ||
            whStateNames.has(String(c.state_name || '').trim().toLowerCase())
        );
      }
      if (filtered.length > 0) list = filtered;
    }
    if (formData.region_scope === 'selected_filter' && formData.applicable_states.length > 0) {
      const selStateIds = new Set(formData.applicable_states.map(String));
      const selStateNames = new Set(
        states
          .filter((s) => selStateIds.has(String(s._id || s.id)))
          .map((s) => String(s.name || '').trim().toLowerCase())
      );
      const filtered = list.filter(
        (c) =>
          (c.state_id && selStateIds.has(String(c.state_id))) ||
          selStateNames.has(String(c.state_name || '').trim().toLowerCase())
      );
      if (filtered.length > 0) list = filtered;
    }
    return list;
  }, [clusters, warehouses, states, formData.region_scope, formData.applicable_warehouses, formData.applicable_states]);

  // Cascading Combo Kits: filter by selected Warehouse / State / Cluster (fallback to all kits if none tagged directly)
  const { visibleKits, kitsFallbackNotice } = useMemo(() => {
    let base = liveKits;
    let usedFallback = false;
    if (formData.region_scope === 'selected_filter') {
      const selWhIds = new Set(formData.applicable_warehouses.map(String));
      const selStIds = new Set(formData.applicable_states.map(String));
      const selClIds = new Set(formData.applicable_clusters.map(String));
      if (selWhIds.size > 0 || selStIds.size > 0 || selClIds.size > 0) {
        const tagged = liveKits.filter((k) => {
          const whMatch = selWhIds.size === 0 || (k.warehouse_id && selWhIds.has(String(k.warehouse_id)));
          const stMatch = selStIds.size === 0 || (k.state_id && selStIds.has(String(k.state_id)));
          const clMatch = selClIds.size === 0 || (k.cluster_id && selClIds.has(String(k.cluster_id)));
          return whMatch && stMatch && clMatch;
        });
        if (tagged.length > 0) {
          base = tagged;
        } else {
          usedFallback = true;
        }
      }
    }
    const q = kitSearch.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (k) =>
            String(k.name || '').toLowerCase().includes(q) ||
            String(k.capacity || '').toLowerCase().includes(q) ||
            String(k.kit_type || '').toLowerCase().includes(q)
        )
      : base;
    return { visibleKits: filtered, kitsFallbackNotice: usedFallback };
  }, [liveKits, formData.region_scope, formData.applicable_warehouses, formData.applicable_states, formData.applicable_clusters, kitSearch]);

  // Cascading Variants: filter by selected Combo Kits & selected Warehouses/Clusters
  const visibleVariants = useMemo(() => {
    const selKitIds = new Set(formData.products_applicable.map(String));
    const selWhIds = new Set(formData.applicable_warehouses.map(String));
    const selClIds = new Set(formData.applicable_clusters.map(String));

    let list = liveVariants;
    if (selKitIds.size > 0) {
      const byKit = list.filter((v) => v.combo_kit_id && selKitIds.has(String(v.combo_kit_id)));
      if (byKit.length > 0) list = byKit;
    }
    if (formData.region_scope === 'selected_filter' && selWhIds.size > 0) {
      const byWh = list.filter((v) => (v.warehouse_ids || []).some((wid) => selWhIds.has(String(wid))));
      if (byWh.length > 0) list = byWh;
    }
    if (formData.region_scope === 'selected_filter' && selClIds.size > 0) {
      const byCl = list.filter((v) => (v.cluster_ids || []).some((cid) => selClIds.has(String(cid))));
      if (byCl.length > 0) list = byCl;
    }
    const q = variantSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (v) =>
          String(v.name || '').toLowerCase().includes(q) ||
          String(v.variant_code || '').toLowerCase().includes(q) ||
          String(v.color || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [liveVariants, formData.products_applicable, formData.region_scope, formData.applicable_warehouses, formData.applicable_clusters, variantSearch]);

  const handleOpenCreate = () => {
    setEditingCoupon(null);
    setKitSearch('');
    setVariantSearch('');
    setFormData(EMPTY_COUPON_FORM);
    setShowModal(true);
  };

  const handleOpenEdit = (coupon) => {
    setEditingCoupon(coupon);
    setKitSearch('');
    setVariantSearch('');
    const whIds = toIdList(coupon.applicable_warehouses);
    const stIds = toIdList(coupon.applicable_states);
    const clIds = toIdList(coupon.applicable_clusters);
    if (clIds.length === 0 && coupon.cluster_id) clIds.push(String(coupon.cluster_id._id || coupon.cluster_id));
    const prodIds = toIdList(coupon.products_applicable);
    const varIds = toIdList(coupon.applicable_variants);
    const derivedScope = ['all_kits', 'selected_kits', 'selected_variants'].includes(coupon.applicable_scope)
      ? coupon.applicable_scope
      : (varIds.length > 0 ? 'selected_variants' : prodIds.length > 0 ? 'selected_kits' : 'all_kits');

    setFormData({
      offer_name: coupon.offer_name || '',
      coupon_code: coupon.coupon_code || '',
      discount_type: coupon.discount_type || 'flat',
      discount_value: coupon.discount_value || 0,
      start_date: coupon.start_date ? String(coupon.start_date).slice(0, 10) : '',
      end_date: coupon.end_date ? String(coupon.end_date).slice(0, 10) : '',
      region_scope: (whIds.length > 0 || stIds.length > 0 || clIds.length > 0) ? 'selected_filter' : 'pan_platform',
      applicable_warehouses: whIds,
      applicable_states: stIds,
      applicable_clusters: clIds,
      cluster_id: clIds[0] || '',
      applicable_scope: derivedScope,
      products_applicable: prodIds,
      applicable_variants: varIds,
      customer_category: coupon.customer_category || 'all',
      customer_type: coupon.customer_type || 'all',
      order_tier: coupon.order_tier || 'all',
      min_order_qty: coupon.min_order_qty ?? 1,
      min_order_value: coupon.min_order_value ?? '',
      max_discount_cap: coupon.max_discount_cap ?? '',
      total_usage_limit: coupon.total_usage_limit ?? '',
      per_user_limit: coupon.per_user_limit ?? 1,
      single_use_scope: coupon.single_use_scope || 'per_order',
      single_use_per_epc: Boolean(coupon.single_use_per_epc),
      priority: coupon.priority ?? 3,
      max_qty: coupon.max_qty || '',
      stackable: Boolean(coupon.stackable),
      is_active: coupon.is_active !== false
    });
    setShowModal(true);
  };

  const handleSaveCoupon = async (e) => {
    e.preventDefault();
    if (!formData.offer_name.trim() || !formData.coupon_code.trim()) return;

    setSaving(true);
    setBanner(null);
    try {
      const isPan = formData.region_scope !== 'selected_filter';
      const cleanWarehouses = isPan ? [] : formData.applicable_warehouses;
      const cleanStates = isPan ? [] : formData.applicable_states;
      const cleanClusters = isPan ? [] : formData.applicable_clusters;
      const cleanProducts = formData.applicable_scope === 'all_kits' ? [] : formData.products_applicable;
      const cleanVariants = formData.applicable_scope === 'selected_variants' ? formData.applicable_variants : [];

      const payload = {
        offer_name: formData.offer_name.trim(),
        offer_type: 'coupon',
        coupon_code: formData.coupon_code.toUpperCase().trim(),
        discount_type: formData.discount_type,
        discount_value: Number(formData.discount_value || 0),
        start_date: formData.start_date,
        end_date: formData.end_date,
        applicable_warehouses: cleanWarehouses,
        applicable_states: cleanStates,
        applicable_clusters: cleanClusters,
        cluster_id: cleanClusters[0] || null,
        applicable_scope: formData.applicable_scope,
        products_applicable: cleanProducts,
        applicable_variants: cleanVariants,
        customer_category: formData.customer_category || 'all',
        customer_type: formData.customer_type || 'all',
        order_tier: formData.order_tier || 'all',
        min_order_qty: formData.min_order_qty ? Number(formData.min_order_qty) : 1,
        min_order_value: formData.min_order_value ? Number(formData.min_order_value) : 0,
        max_discount_cap: formData.max_discount_cap ? Number(formData.max_discount_cap) : null,
        total_usage_limit: formData.total_usage_limit ? Number(formData.total_usage_limit) : null,
        per_user_limit: formData.per_user_limit ? Number(formData.per_user_limit) : 1,
        single_use_scope: formData.single_use_scope || 'per_order',
        single_use_per_epc: Boolean(formData.single_use_per_epc),
        priority: Number(formData.priority || 3),
        max_qty: formData.max_qty ? Number(formData.max_qty) : null,
        stackable: Boolean(formData.stackable),
        is_active: formData.is_active !== false,
        source_panel: resolvedSourcePanel,
        is_campaign_only: true
      };

      if (editingCoupon) {
        await updateLiveCoupon(editingCoupon._id, payload);
        setBanner({ type: 'success', text: `Campaign coupon "${payload.coupon_code}" updated (hidden from main Store).` });
      } else {
        await createLiveCoupon(payload);
        setBanner({ type: 'success', text: `Campaign coupon "${payload.coupon_code}" created for ${panelLabel} campaigns only (hidden from main Store).` });
      }
      setShowModal(false);
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save coupon') });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (coupon) => {
    try {
      const updated = await toggleLiveCoupon(coupon._id);
      const nowActive = updated?.is_active;
      setBanner({
        type: 'success',
        text: nowActive
          ? `Coupon "${coupon.coupon_code}" is now ACTIVE (ON) for ${panelLabel} campaigns.`
          : `Coupon "${coupon.coupon_code}" is now PAUSED (OFF) and cannot be used in campaigns.`
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to toggle coupon') });
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete coupon "${name}" from OfferMaster?`)) return;
    try {
      await deleteLiveCoupon(id);
      setBanner({ type: 'success', text: `Coupon "${name}" deleted.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to delete coupon') });
    }
  };

  const handleCopyCode = (code) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const filteredCoupons = useMemo(() => {
    const now = Date.now();
    return coupons.filter((c) => {
      const q = search.toLowerCase();
      const matchesSearch =
        (c.offer_name || '').toLowerCase().includes(q) ||
        (c.coupon_code || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (statusFilter === 'ALL') return true;
      const expired = c.end_date && new Date(c.end_date).getTime() < now;
      if (statusFilter === 'ACTIVE') return c.is_active && !expired;
      if (statusFilter === 'PAUSED') return !c.is_active;
      if (statusFilter === 'EXPIRED') return expired;
      return true;
    });
  }, [coupons, search, statusFilter]);

  const aggregates = useMemo(() => {
    const activeCount = coupons.filter((c) => c.is_active).length;
    const totalRedemptions = coupons.reduce((sum, c) => sum + (c.redemptions_count || 0), 0);
    const totalRevenue = coupons.reduce((sum, c) => sum + (c.revenue_generated || 0), 0);
    return { activeCount, totalCount: coupons.length, totalRedemptions, totalRevenue };
  }, [coupons]);

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5">
              <FaGift className="w-3 h-3 text-indigo-600" /> Campaign-Only • {panelLabel}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Hidden from Main Store
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <FaGift className="text-amber-500" /> Campaign Coupons &amp; Festive Offers
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Coupons created here use full Offer Management rules (Warehouse, State, Cluster, live Combo Kits &amp; Kit Variants, MOQ, Single-Use Scope, Priority &amp; Stackable), but remain restricted strictly to <strong>{panelLabel} campaigns</strong> and are <strong>hidden from the main Solar Store</strong>.
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-700 hover:to-amber-600 text-white font-bold text-xs shadow-md cursor-pointer shrink-0"
        >
          <FaPlus /> Create Seasonal Coupon
        </button>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-sm font-semibold flex items-center gap-2 ${
            banner.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 text-rose-800'
              : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 text-emerald-800'
          }`}
        >
          {banner.type === 'error' ? <FaExclamationTriangle className="shrink-0" /> : <FaCheckCircle className="shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Offers</span>
            <FaStore className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {aggregates.activeCount} <span className="text-xs font-semibold text-slate-400">/ {aggregates.totalCount} Total</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Attributed Conversions</span>
            <FaShoppingCart className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {aggregates.totalRedemptions.toLocaleString('en-IN')} <span className="text-xs font-semibold text-indigo-600">Orders</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Attributed Revenue</span>
            <FaChartLine className="text-purple-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            ₹{Number(aggregates.totalRevenue || 0).toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <FaSearch className="text-slate-400" />
          <input
            type="text"
            placeholder="Search offer name or coupon code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-transparent border-none outline-hidden text-xs font-medium"
          />
        </div>

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold">
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="PAUSED">Paused</option>
          <option value="EXPIRED">Expired</option>
        </select>
      </div>

      {/* Coupons Grid */}
      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">Loading coupons &amp; live catalog from OfferMaster...</div>
      ) : filteredCoupons.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">No campaign coupons found for {panelLabel}</p>
          <button onClick={handleOpenCreate} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer">
            + Create First Seasonal Coupon
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredCoupons.map((coupon) => {
            const isActive = coupon.is_active;
            const whNames = toIdList(coupon.applicable_warehouses).map((id) => warehouseById.get(id)?.warehouse_name || id).slice(0, 3);
            const stNames = toIdList(coupon.applicable_states).map((id) => stateById.get(id)?.name || id).slice(0, 3);
            const clIds = toIdList(coupon.applicable_clusters);
            if (clIds.length === 0 && coupon.cluster_id) clIds.push(String(coupon.cluster_id._id || coupon.cluster_id));
            const clNames = clIds.map((id) => clusterById.get(id)?.cluster_name || id).slice(0, 3);
            const varIds = toIdList(coupon.applicable_variants);
            const prodIds = toIdList(coupon.products_applicable);
            return (
              <div key={coupon._id} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-700 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-black text-slate-900 dark:text-white truncate">{coupon.offer_name}</h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[10px] text-slate-400 uppercase font-semibold">{coupon.customer_type || coupon.customer_category || 'all'}</span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[9px] font-bold">
                          Campaign-Only
                        </span>
                        {coupon.stackable && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold">Stackable</span>
                        )}
                      </div>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                      {isActive ? 'ACTIVE' : 'PAUSED'}
                    </span>
                  </div>

                  <div className="p-5 space-y-3.5">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Coupon Code</span>
                        <span className="text-base font-black font-mono text-slate-900 dark:text-white">{coupon.coupon_code}</span>
                      </div>
                      <button type="button" onClick={() => handleCopyCode(coupon.coupon_code)} className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer">
                        <FaCopy className="w-3 h-3" /> {copiedCode === coupon.coupon_code ? 'Copied!' : 'Copy'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="p-2.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60">
                        <span className="text-[10px] font-bold uppercase text-amber-700 block">Discount</span>
                        <p className="text-sm font-black">
                          {coupon.discount_type === 'percent'
                            ? `${coupon.discount_value}% OFF`
                            : coupon.discount_type === 'per_kit'
                            ? `₹${Number(coupon.discount_value || 0).toLocaleString('en-IN')} / Kit`
                            : `₹${Number(coupon.discount_value || 0).toLocaleString('en-IN')} Flat`}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Usage Rule</span>
                        <p className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                          {SINGLE_USE_LABELS[coupon.single_use_scope] || '1 use / order'}
                        </p>
                        <p className="text-[9.5px] text-slate-400">Priority {coupon.priority ?? 3} • {coupon.order_tier || 'all'} orders</p>
                      </div>
                    </div>

                    {(whNames.length > 0 || stNames.length > 0 || clNames.length > 0) && (
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        {whNames.map((n, i) => (
                          <span key={`wh-${i}`} className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold inline-flex items-center gap-1">
                            <FaWarehouse className="w-2.5 h-2.5" /> {n}
                          </span>
                        ))}
                        {stNames.map((n, i) => (
                          <span key={`st-${i}`} className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-bold">
                            {n}
                          </span>
                        ))}
                        {clNames.map((n, i) => (
                          <span key={`cl-${i}`} className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold inline-flex items-center gap-1">
                            <FaMapMarkerAlt className="w-2.5 h-2.5" /> {n}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="text-xs space-y-1">
                      <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                        <FaBoxes className="text-amber-600" />
                        {coupon.applicable_scope === 'selected_variants' && varIds.length > 0
                          ? `Selected Variants (${varIds.length}):`
                          : prodIds.length > 0
                          ? `Applicable Kits (${prodIds.length}):`
                          : 'Applicable Scope: All Kits'}
                      </span>
                      {coupon.applicable_scope === 'selected_variants' && varIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {varIds.slice(0, 4).map((vid, idx) => (
                            <span key={vid || idx} className="px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 text-[10px] font-bold">
                              {variantById.get(vid)?.name || variantById.get(vid)?.variant_code || vid}
                            </span>
                          ))}
                          {varIds.length > 4 && <span className="text-[10px] text-slate-400">+{varIds.length - 4} more</span>}
                        </div>
                      ) : prodIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {(coupon.products_applicable || []).slice(0, 4).map((k, idx) => {
                            const kid = String(k?._id || k?.id || k);
                            return (
                              <span key={kid || idx} className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-[10px] font-bold">
                                {k?.name || kitById.get(kid)?.name || kid}
                              </span>
                            );
                          })}
                          {prodIds.length > 4 && <span className="text-[10px] text-slate-400">+{prodIds.length - 4} more</span>}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-700">
                      <span className="flex items-center gap-1">
                        <FaCalendarAlt className="text-slate-400" />
                        {coupon.start_date ? new Date(coupon.start_date).toLocaleDateString('en-IN') : ''} to {coupon.end_date ? new Date(coupon.end_date).toLocaleDateString('en-IN') : ''}
                      </span>
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {coupon.max_qty ? `Max ${coupon.max_qty}` : 'No Qty Cap'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-slate-50/70 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(coupon)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                      isActive
                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    {isActive ? <><FaToggleOn className="w-4 h-4 text-emerald-600" /> Pause (Turn OFF)</> : <><FaToggleOff className="w-4 h-4 text-slate-400" /> Activate (Turn ON)</>}
                  </button>
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleOpenEdit(coupon)} className="p-1.5 text-slate-400 hover:text-indigo-600 cursor-pointer" title="Edit">
                      <FaEdit className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(coupon._id, coupon.offer_name)} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer" title="Delete">
                      <FaTrash className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal — Full Admin Offers Management Parity (Campaign-Only Isolated) */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white dark:bg-slate-800 w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  {editingCoupon ? 'Edit Campaign Coupon' : `Create ${panelLabel} Campaign Coupon`}
                </h3>
                <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5 flex items-center gap-1.5 font-semibold">
                  <FaShieldAlt className="shrink-0" /> Hidden from main Solar Store — usable strictly inside {panelLabel} campaigns.
                </p>
              </div>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleSaveCoupon} className="space-y-4">
              {/* Basic Offer Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Offer Title *</label>
                  <input type="text" required value={formData.offer_name} onChange={(e) => setFormData({ ...formData, offer_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold" placeholder="e.g. Q4 Commercial Solar Offer" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Coupon Code *</label>
                  <input type="text" required value={formData.coupon_code} onChange={(e) => setFormData({ ...formData, coupon_code: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-mono font-bold uppercase" placeholder="e.g. SOLAR5000" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Discount Type *</label>
                  <select value={formData.discount_type} onChange={(e) => setFormData({ ...formData, discount_type: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold">
                    <option value="flat">Flat Discount (₹)</option>
                    <option value="percent">Percentage (%)</option>
                    <option value="per_kit">Per Kit (₹ / Kit)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Discount Value *</label>
                  <input type="number" required min="0" value={formData.discount_value} onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-bold" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Start Date *</label>
                  <input type="date" required value={formData.start_date} onChange={(e) => setFormData({ ...formData, start_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">End Date *</label>
                  <input type="date" required value={formData.end_date} onChange={(e) => setFormData({ ...formData, end_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs" />
                </div>
              </div>

              {/* 1. Region / Warehouse -> States -> Clusters Cascading Selection */}
              <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-black uppercase tracking-wide text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                    <FaWarehouse /> Target Area Applicability (Warehouse → States → Clusters)
                  </div>
                  <select
                    value={formData.region_scope}
                    onChange={(e) => setFormData((prev) => ({ ...prev, region_scope: e.target.value }))}
                    className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="pan_platform">All Over Platform (Pan-India)</option>
                    <option value="selected_filter">Selected Warehouses / States / Clusters Only</option>
                  </select>
                </div>

                {formData.region_scope === 'selected_filter' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* Warehouses */}
                    <div className="space-y-1.5">
                      <label className="text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        1. Warehouses ({formData.applicable_warehouses.length} selected)
                      </label>
                      <div className="max-h-36 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1">
                        {warehouses.length === 0 ? (
                          <p className="text-[11px] text-slate-400 p-1">No warehouses found in DB.</p>
                        ) : (
                          warehouses.map((w) => {
                            const wid = String(w._id || w.id);
                            const checked = formData.applicable_warehouses.includes(wid);
                            return (
                              <label key={wid} className={`flex items-center gap-2 px-2 py-1 rounded-lg text-[11px] cursor-pointer ${checked ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-bold' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      applicable_warehouses: toggleInList(prev.applicable_warehouses, wid),
                                      applicable_states: [],
                                      applicable_clusters: []
                                    }))
                                  }
                                />
                                <span className="truncate">{w.warehouse_name}</span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* States */}
                    <div className="space-y-1.5">
                      <label className="text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        2. States ({formData.applicable_states.length} selected)
                      </label>
                      <div className="max-h-36 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1">
                        {cascadedStates.length === 0 ? (
                          <p className="text-[11px] text-slate-400 p-1">No states found.</p>
                        ) : (
                          cascadedStates.map((s) => {
                            const sid = String(s._id || s.id);
                            const checked = formData.applicable_states.includes(sid);
                            return (
                              <label key={sid} className={`flex items-center gap-2 px-2 py-1 rounded-lg text-[11px] cursor-pointer ${checked ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 font-bold' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      applicable_states: toggleInList(prev.applicable_states, sid),
                                      applicable_clusters: []
                                    }))
                                  }
                                />
                                <span className="truncate">{s.name}</span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Clusters */}
                    <div className="space-y-1.5">
                      <label className="text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        3. Clusters ({formData.applicable_clusters.length} selected)
                      </label>
                      <div className="max-h-36 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1">
                        {cascadedClusters.length === 0 ? (
                          <p className="text-[11px] text-slate-400 p-1">No clusters in selection.</p>
                        ) : (
                          cascadedClusters.map((c) => {
                            const cid = String(c._id || c.id);
                            const checked = formData.applicable_clusters.includes(cid);
                            return (
                              <label key={cid} className={`flex items-center gap-2 px-2 py-1 rounded-lg text-[11px] cursor-pointer ${checked ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 font-bold' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setFormData((prev) => {
                                      const next = toggleInList(prev.applicable_clusters, cid);
                                      return { ...prev, applicable_clusters: next, cluster_id: next[0] || '' };
                                    })
                                  }
                                />
                                <span className="truncate">
                                  {c.cluster_name}
                                  {c.cluster_code && c.cluster_code !== c.cluster_name ? ` (${c.cluster_code})` : ''}
                                </span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Applicable Scope: All Kits / Selected Combo Kits / Selected Kit Variants */}
              <div className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/15 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-black uppercase tracking-wide text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <FaLayerGroup /> Product Scope (All Kits / Specific Kits / Kit Variants)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all_kits', label: 'All Kits' },
                      { id: 'selected_kits', label: 'Selected Kits' },
                      { id: 'selected_variants', label: 'Specific Variants' }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, applicable_scope: opt.id }))}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          formData.applicable_scope === opt.id
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {formData.applicable_scope !== 'all_kits' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        Live Combo Kits from DB ({formData.products_applicable.length} selected / {visibleKits.length} shown)
                      </label>
                      <input
                        type="text"
                        value={kitSearch}
                        onChange={(e) => setKitSearch(e.target.value)}
                        placeholder="Search kit name / kW..."
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] w-48"
                      />
                    </div>
                    {kitsFallbackNotice && (
                      <p className="text-[10.5px] text-amber-700 dark:text-amber-300 font-semibold">
                        Note: No kits are tagged directly to the selected warehouse/state/cluster — showing all active DB kits so you can still pick any kit.
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto p-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl">
                      {visibleKits.length === 0 ? (
                        <div className="text-xs text-slate-400 p-2">No active combo kits returned from DB.</div>
                      ) : (
                        visibleKits.map((k) => {
                          const kid = String(k.id || k._id);
                          const checked = formData.products_applicable.includes(kid);
                          return (
                            <button
                              type="button"
                              key={kid}
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  products_applicable: toggleInList(prev.products_applicable, kid)
                                }))
                              }
                              className={`p-2 rounded-lg border cursor-pointer flex items-center justify-between text-left ${
                                checked
                                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500'
                                  : 'border-slate-200 dark:border-slate-700 hover:border-amber-300'
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <span className="text-xs font-bold block truncate">{k.name}</span>
                                <span className="text-[10px] text-slate-400">
                                  {k.capacity ? `${k.capacity} kW` : ''}{k.kit_type ? ` • ${k.kit_type}` : ''}
                                </span>
                              </div>
                              <span className="text-[10px] font-bold text-emerald-600 shrink-0">
                                ₹{Number(k.base_price || 0).toLocaleString('en-IN')}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {formData.applicable_scope === 'selected_variants' && (
                  <div className="space-y-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/50">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-[10.5px] font-bold uppercase text-violet-700 dark:text-violet-300">
                        Live Kit Variants from DB ({formData.applicable_variants.length} selected / {visibleVariants.length} shown)
                      </label>
                      <input
                        type="text"
                        value={variantSearch}
                        onChange={(e) => setVariantSearch(e.target.value)}
                        placeholder="Search variant / code..."
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] w-48"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 border border-violet-200 dark:border-violet-800 bg-white dark:bg-slate-900 rounded-xl">
                      {visibleVariants.length === 0 ? (
                        <div className="text-xs text-slate-400 p-2">No active kit variants found for current selection.</div>
                      ) : (
                        visibleVariants.map((v) => {
                          const vid = String(v.id || v._id);
                          const checked = formData.applicable_variants.includes(vid);
                          return (
                            <button
                              type="button"
                              key={vid}
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  applicable_variants: toggleInList(prev.applicable_variants, vid)
                                }))
                              }
                              className={`p-2 rounded-lg border cursor-pointer flex items-center justify-between text-left ${
                                checked
                                  ? 'bg-violet-50 dark:bg-violet-950/50 border-violet-500'
                                  : 'border-slate-200 dark:border-slate-700 hover:border-violet-300'
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <span className="text-xs font-bold block truncate">{v.name}</span>
                                <span className="text-[10px] text-slate-400 font-mono">
                                  {v.variant_code || 'Variant'}{v.capacity_kw ? ` • ${v.capacity_kw} kW` : ''}{v.color ? ` • ${v.color}` : ''}
                                </span>
                              </div>
                              <span className="text-[10px] font-bold text-violet-700 dark:text-violet-300 shrink-0">
                                {v.additional_price ? `+₹${Number(v.additional_price).toLocaleString('en-IN')}` : 'Base'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Order Tier / MOQ Quick-Pick */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase mb-1">Order Type / Tier</label>
                    <select value={formData.order_tier || 'all'} onChange={(e) => setFormData({ ...formData, order_tier: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold">
                      <option value="all">All Orders (Loose &amp; Bulk PO)</option>
                      <option value="bulk_po">Bulk PO Orders Only</option>
                      <option value="loose">Loose Orders Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase mb-1">Min Order Qty (Kits)</label>
                    <input type="number" min="1" value={formData.min_order_qty} onChange={(e) => setFormData({ ...formData, min_order_qty: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold" placeholder="1" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase mb-1">Max Qty Limit</label>
                    <input type="number" min="1" value={formData.max_qty} onChange={(e) => setFormData({ ...formData, max_qty: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold" placeholder="Optional" />
                  </div>
                </div>
                {(() => {
                  const selIds = (formData.products_applicable || []).map(String);
                  const targetKits = selIds.length > 0 ? liveKits.filter((k) => selIds.includes(String(k.id || k._id))) : liveKits;
                  const chips = [];
                  const seen = new Set();
                  targetKits.forEach((k) => {
                    const kw = k.capacity_kw || k.capacity || 1;
                    const oq = Array.isArray(k.order_quantities) ? k.order_quantities : [];
                    const looseQty = k.loose_moq ?? oq[0];
                    const bulkQtys = Array.isArray(k.bulk_po_quantities) && k.bulk_po_quantities.length > 0 ? k.bulk_po_quantities : oq.slice(1);
                    if (looseQty && !seen.has(`${kw}-l-${looseQty}`)) {
                      seen.add(`${kw}-l-${looseQty}`);
                      chips.push({ label: `${kw} kW Loose MOQ: ${looseQty}`, qty: looseQty, tier: 'loose' });
                    }
                    bulkQtys.forEach((q) => {
                      if (q && !seen.has(`${kw}-b-${q}`)) {
                        seen.add(`${kw}-b-${q}`);
                        chips.push({ label: `${kw} kW Bulk PO: ${q}`, qty: q, tier: 'bulk_po' });
                      }
                    });
                  });
                  if (chips.length === 0) return null;
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {chips.slice(0, 12).map((c, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, min_order_qty: c.qty, order_tier: c.tier }))}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                            String(formData.min_order_qty) === String(c.qty)
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* 4. Value Caps, Customer Eligibility & Usage Limits */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Min Order Value (₹)</label>
                  <input type="number" min="0" value={formData.min_order_value} onChange={(e) => setFormData({ ...formData, min_order_value: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold" placeholder="0" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Max Discount Cap (₹)</label>
                  <input type="number" min="0" value={formData.max_discount_cap} onChange={(e) => setFormData({ ...formData, max_discount_cap: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold" placeholder="Optional" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Total Usage Limit</label>
                  <input type="number" min="1" value={formData.total_usage_limit} onChange={(e) => setFormData({ ...formData, total_usage_limit: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold" placeholder="Unlimited" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Per-User Limit</label>
                  <input type="number" min="1" value={formData.per_user_limit} onChange={(e) => setFormData({ ...formData, per_user_limit: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold" placeholder="1" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Customer Eligibility</label>
                  <select value={formData.customer_type || 'all'} onChange={(e) => setFormData({ ...formData, customer_type: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold">
                    <option value="all">All Customers</option>
                    <option value="epc">EPC (All EPCs)</option>
                    <option value="verified_epc">Verified EPC</option>
                    <option value="registered_no_gstin">Registered EPC (No GSTIN)</option>
                    <option value="new_epc">New EPC</option>
                    <option value="epc_buyer">EPC Buyer</option>
                    <option value="lead">Lead</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Single-Use Restriction Scope</label>
                  <select value={formData.single_use_scope || 'per_order'} onChange={(e) => setFormData({ ...formData, single_use_scope: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-semibold">
                    <option value="per_order">One use per order</option>
                    <option value="per_epc_per_kit">One use per EPC per kit type</option>
                    <option value="per_epc_per_variant">One use per EPC per variant</option>
                    <option value="per_offer_global">One use across entire offer</option>
                    <option value="multiple_allowed">Multiple uses allowed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase mb-1">Offer Priority (1 = Highest)</label>
                  <input type="number" min="1" max="10" value={formData.priority} onChange={(e) => setFormData({ ...formData, priority: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-bold" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-xs">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={Boolean(formData.single_use_per_epc)} onChange={(e) => setFormData({ ...formData, single_use_per_epc: e.target.checked })} />
                  Single-use per EPC
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={Boolean(formData.stackable)} onChange={(e) => setFormData({ ...formData, stackable: e.target.checked })} />
                  Stackable with other offers
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={formData.is_active !== false} onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })} />
                  Active (ON) immediately
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : editingCoupon ? 'Update Campaign Coupon' : 'Save Campaign Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
