import React, { useState, useMemo } from 'react';
import {
  FaBoxes,
  FaCheckCircle,
  FaClock,
  FaCog,
  FaExclamationTriangle,
  FaExternalLinkAlt,
  FaFilePdf,
  FaGift,
  FaLandmark,
  FaPlus,
  FaTag,
  FaTrash,
  FaWarehouse
} from 'react-icons/fa';

const resolveKitId = (k) => String(k?.id || k?._id || k?.combo_kit_id || '');
const resolveKitName = (k) => k?.tender_name || k?.name || k?.display_name || k?.kit_name || 'Solar Combo Kit';
const resolveKitPrice = (k) => Number(k?.base_price || k?.selling_price_cached || k?.defaultPrice || k?.price || 0);
const resolveKitStock = (k) => Number(k?.stockQty ?? k?.stock_in_selected_warehouses ?? k?.total_stock ?? 0);

function KitsSelectorWidget({
  widget,
  kits = [],
  tenderKits = [],
  selectedKitIds = [],
  onToggleKit,
  kitMoqs = {},
  onChangeKitMoq,
  servingWarehouses = [],
  selectedStates = [],
  mode = 'epc'
}) {
  const isTenderSource =
    widget.data_source === 'govt_tender_configs' ||
    widget.config?.kit_source === 'govt_tender_configs' ||
    widget.widget_key === 'govt_tender_kits';
  const maxSelect = Number(widget?.config?.max_select || widget?.max_select || 0);

  const [kitSearch, setKitSearch] = useState('');
  const [industryFilter, setIndustryFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [systemTypeFilter, setSystemTypeFilter] = useState('all');
  const [capacityFilter, setCapacityFilter] = useState('all');
  const [govtTenderFilter, setGovtTenderFilter] = useState(isTenderSource ? 'govt' : 'all');

  const isKitGovtTender = (k) => Boolean(k?.is_govt_tender || k?.tender_name || k?.govt_tender_id || k?.target_state);

  const mergedSourceList = useMemo(() => {
    if (isTenderSource) return tenderKits || [];
    const seen = new Set();
    const combined = [];
    const addList = (arr, forceGovt = false) => {
      (arr || []).forEach((item) => {
        const id = resolveKitId(item);
        const key = `${id}-${forceGovt ? 'govt' : 'comm'}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(forceGovt ? { ...item, is_govt_tender: true } : item);
        }
      });
    };
    addList(kits, false);
    addList(tenderKits, true);
    return combined;
  }, [isTenderSource, kits, tenderKits]);

  const sourceList = useMemo(() => {
    if (govtTenderFilter === 'govt') {
      if (Array.isArray(tenderKits) && tenderKits.length > 0) {
        return tenderKits.map((k) => ({ ...k, is_govt_tender: true }));
      }
      return mergedSourceList.filter(isKitGovtTender);
    }
    if (govtTenderFilter === 'commercial') {
      return (kits || []).filter((k) => !isKitGovtTender(k));
    }
    return mergedSourceList;
  }, [govtTenderFilter, tenderKits, kits, mergedSourceList]);

  const getKitIndustry = (k) => {
    const raw = k?.industry_type_name || k?.industry_name || k?.industry_type || k?.industry;
    if (raw) return String(raw);
    if (Array.isArray(k?.industry_types) && k.industry_types.length > 0) {
      const first = k.industry_types[0];
      return typeof first === 'object' ? String(first.name || first.title || '') : String(first);
    }
    return '';
  };
  const getKitCategory = (k) => String(k?.category_name || k?.category || k?.project_category || '');
  const getKitSystemType = (k) => String(k?.system_type || k?.kit_type || k?.inverter_type || '');
  const getKitCapacity = (k) => {
    const cap = k?.capacity ?? k?.kw ?? k?.system_capacity ?? k?.capacityKW;
    return cap !== undefined && cap !== null && cap !== '' ? String(cap) : '';
  };

  const filterOptions = useMemo(() => {
    const indCounts = new Map();
    const catCounts = new Map();
    const sysCounts = new Map();
    const capCounts = new Map();
    (sourceList || []).forEach((k) => {
      const ind = getKitIndustry(k);
      if (ind) indCounts.set(ind, (indCounts.get(ind) || 0) + 1);
      const cat = getKitCategory(k);
      if (cat) catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
      const sys = getKitSystemType(k);
      if (sys) sysCounts.set(sys, (sysCounts.get(sys) || 0) + 1);
      const cap = getKitCapacity(k);
      if (cap) capCounts.set(cap, (capCounts.get(cap) || 0) + 1);
    });
    return {
      totalCount: (sourceList || []).length,
      govtCount: (tenderKits || []).length || mergedSourceList.filter(isKitGovtTender).length,
      commercialCount: (kits || []).filter((k) => !isKitGovtTender(k)).length,
      industries: Array.from(indCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      categories: Array.from(catCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      systemTypes: Array.from(sysCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      capacities: Array.from(capCounts.entries()).sort((a, b) => Number(a[0]) - Number(b[0]))
    };
  }, [sourceList, tenderKits, kits, mergedSourceList]);

  const filteredKits = useMemo(() => {
    const q = kitSearch.trim().toLowerCase();
    return (sourceList || []).filter((k) => {
      if (q) {
        const hay = `${resolveKitName(k)} ${getKitCapacity(k)} ${getKitSystemType(k)} ${getKitIndustry(k)} ${k.target_state || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (industryFilter !== 'all' && getKitIndustry(k) !== industryFilter) return false;
      if (categoryFilter !== 'all' && getKitCategory(k) !== categoryFilter) return false;
      if (systemTypeFilter !== 'all' && getKitSystemType(k) !== systemTypeFilter) return false;
      if (capacityFilter !== 'all' && getKitCapacity(k) !== capacityFilter) return false;
      return true;
    });
  }, [sourceList, kitSearch, industryFilter, categoryFilter, systemTypeFilter, capacityFilter]);

  return (
    <div className="space-y-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
            {isTenderSource ? <FaLandmark className="text-blue-600" /> : <FaBoxes className="text-indigo-600" />}
            <span>{widget.title || 'Select Live Solar Kits'}</span>
            {widget.badge_text && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 normal-case">
                {widget.badge_text}
              </span>
            )}
          </h4>
          {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
        </div>

        <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 font-medium">
          {selectedStates.length > 0 && isTenderSource && (
            <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold">
              States: {selectedStates.join(', ')}
            </span>
          )}
          {servingWarehouses.length > 0 && (
            <span>Warehouses: {servingWarehouses.join(', ')}</span>
          )}
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200">
            {selectedKitIds.length} Selected
          </span>
        </div>
      </div>

      {/* Live Kit Filters (Industry, Category, System Type, Capacity, Govt Tender) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
        <input
          type="text"
          value={kitSearch}
          onChange={(e) => setKitSearch(e.target.value)}
          placeholder="Search kit / kW..."
          className="px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        />
        <select
          value={industryFilter}
          onChange={(e) => setIndustryFilter(e.target.value)}
          className="px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        >
          <option value="all">All Industry Types ({filterOptions.totalCount})</option>
          {filterOptions.industries.map(([ind, cnt]) => (
            <option key={ind} value={ind}>{ind} ({cnt})</option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        >
          <option value="all">All Categories ({filterOptions.totalCount})</option>
          {filterOptions.categories.map(([cat, cnt]) => (
            <option key={cat} value={cat}>{cat} ({cnt})</option>
          ))}
        </select>
        <select
          value={systemTypeFilter}
          onChange={(e) => setSystemTypeFilter(e.target.value)}
          className="px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        >
          <option value="all">All System Types ({filterOptions.totalCount})</option>
          {filterOptions.systemTypes.map(([sys, cnt]) => (
            <option key={sys} value={sys}>{sys} ({cnt})</option>
          ))}
        </select>
        <select
          value={capacityFilter}
          onChange={(e) => setCapacityFilter(e.target.value)}
          className="px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        >
          <option value="all">All Capacities ({filterOptions.totalCount})</option>
          {filterOptions.capacities.map(([cap, cnt]) => (
            <option key={cap} value={cap}>{cap} kW ({cnt})</option>
          ))}
        </select>
        <select
          value={govtTenderFilter}
          onChange={(e) => setGovtTenderFilter(e.target.value)}
          className="px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        >
          <option value="all">All (Commercial &amp; Govt) ({mergedSourceList.length})</option>
          <option value="govt">Govt Tender Only ({filterOptions.govtCount})</option>
          <option value="commercial">Commercial Only ({filterOptions.commercialCount})</option>
        </select>
      </div>

      {filteredKits.length === 0 ? (
        <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center text-xs text-slate-500">
          No matching {isTenderSource ? 'Government Tender' : 'Combo'} kits found in the live catalog for current filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
          {filteredKits.map((kit) => {
            const kitId = resolveKitId(kit);
            const isSelected = selectedKitIds.includes(kitId);
            const price = resolveKitPrice(kit);
            const stock = resolveKitStock(kit);
            const kitMoqVal = kitMoqs?.[kitId] ?? kit.moq ?? 1;
            const disabledAdd = !isSelected && maxSelect > 0 && selectedKitIds.length >= maxSelect;

            return (
              <div
                key={`${kitId}-${kit.target_state || 'all'}`}
                onClick={() => !disabledAdd && onToggleKit?.(kitId, kit)}
                className={`p-3.5 rounded-xl border-2 transition-all flex flex-col justify-between ${disabledAdd
                    ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-700'
                    : isSelected
                      ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30 shadow-xs cursor-pointer'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 cursor-pointer'
                  }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {resolveKitName(kit)}
                        </span>
                        {kit.target_state && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                            {kit.target_state}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap my-1">
                        {kit.capacity ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                            {kit.capacity} kW
                          </span>
                        ) : null}
                        {(kit.warehouse_code || kit.warehouse_name || servingWarehouses[0]) && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 inline-flex items-center gap-1">
                            <FaWarehouse className="text-[9px]" />
                            {kit.warehouse_code || kit.warehouse_name || servingWarehouses[0]}
                          </span>
                        )}
                        {kit.primary_badge && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                            {kit.primary_badge}
                          </span>
                        )}
                        {kit.dcr_module_available && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            DCR Eligible
                          </span>
                        )}
                      </div>

                      {(kit.components_summary || kit.sub_title || kit.tender_description) && (
                        <p className="text-[11px] text-slate-500 line-clamp-1">
                          {kit.components_summary || kit.sub_title || kit.tender_description}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                    >
                      {isSelected ? '✓ Included' : '+ Add'}
                    </button>
                  </div>

                  <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                    <span className="text-sm font-black text-slate-900 dark:text-white">
                      {price > 0 ? `₹${price.toLocaleString('en-IN')}` : 'Quote Based'}
                    </span>
                    {price > 0 && <span className="text-[10px] text-slate-400 font-semibold">/ kit</span>}
                    {mode === 'epc' && stock > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        • {stock} in stock
                      </span>
                    )}
                  </div>
                </div>

                {mode === 'epc' && onChangeKitMoq && (
                  <div
                    className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-[10px] font-bold text-slate-500">Min Batch Qty:</span>
                    <div className="flex items-center gap-1">
                      {Array.isArray(kit.loose_order_quantities) &&
                        kit.loose_order_quantities.slice(0, 3).map((qty) => (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => onChangeKitMoq(kitId, qty)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${kitMoqVal === qty
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                          >
                            {qty}
                          </button>
                        ))}
                      <input
                        type="number"
                        min="1"
                        value={kitMoqVal}
                        onChange={(e) => onChangeKitMoq(kitId, Math.max(1, parseInt(e.target.value, 10) || 1))}
                        className="w-12 px-1.5 py-0.5 text-center font-bold text-[11px] rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function OfferCouponSelectorWidget({
  widget,
  coupons = [],
  selectedClusterIds = [],
  couponOfferId = '',
  couponCode = '',
  discountType = 'per_kit',
  discountValue = 0,
  minOrderQty = 1,
  couponExpiry = '',
  singleUsePerEpc = true,
  deactivateOnCampaignEnd = true,
  selectedKitObjects = [],
  kitMoqs = {},
  isMoqInvalid = false,
  minimumRequiredMoq = 1,
  onAutoFixAllMoqs,
  onUpdateCouponFields,
  onChangeKitMoq
}) {
  return (
    <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50/50 via-white to-amber-50/20 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900 border-2 border-amber-200 dark:border-amber-800/60 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <FaGift className="text-amber-600 w-4 h-4" />
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              {widget.title || 'Coupon Voucher & OfferMaster Configuration'}
              {widget.badge_text && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 normal-case">
                  {widget.badge_text}
                </span>
              )}
            </h4>
            {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
          </div>
        </div>

        <select
          value={couponOfferId}
          onChange={(e) => {
            const sel = coupons.find((c) => String(c._id) === e.target.value);
            if (sel) {
              const dType =
                sel.discount_type === 'percentage' || sel.discount_type === 'percent'
                  ? 'percent'
                  : sel.discount_type === 'per_kit'
                    ? 'per_kit'
                    : 'flat';
              const expStr = sel.end_date
                ? new Date(sel.end_date).toISOString().slice(0, 16)
                : couponExpiry;
              onUpdateCouponFields({
                hasCoupon: true,
                coupon_offer_id: String(sel._id),
                couponCode: sel.coupon_code || couponCode,
                discountType: dType,
                discountValue: sel.discount_value ?? discountValue,
                minOrderQty: sel.min_order_qty ?? minOrderQty ?? 1,
                couponExpiry: expStr,
                singleUsePerEpc: sel.single_use_per_epc ?? (Number(sel.per_user_limit || 1) === 1),
                productsApplicable: (sel.products_applicable || []).map((id) => String(id._id || id))
              });
            } else {
              onUpdateCouponFields({ coupon_offer_id: '' });
            }
          }}
          className="px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-xs font-bold"
        >
          <option value="">-- Custom / New Coupon Code --</option>
          {coupons
            .filter((c) => {
              if (!c.coupon_code) return false;
              if (c.is_active === false || c.status === 'disabled' || c.status === 'expired') return false;
              if (c.end_date && new Date(c.end_date) < new Date()) return false;
              if (!Array.isArray(selectedClusterIds) || selectedClusterIds.length === 0) return true;
              const couponClusters = [
                ...(Array.isArray(c.applicable_clusters) ? c.applicable_clusters : []),
                ...(c.cluster_id ? [c.cluster_id] : [])
              ].map(String);
              // Show Pan-Country coupons (no cluster restriction) OR coupons matching selected audience clusters
              return couponClusters.length === 0 || couponClusters.some((cid) => selectedClusterIds.includes(cid));
            })
            .map((c) => (
              <option key={c._id} value={String(c._id)}>
                {c.coupon_code} — {c.offer_name} ({c.discount_value}
                {c.discount_type === 'percentage' ? '%' : '₹'})
              </option>
            ))}
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Voucher Code
          </label>
          <input
            type="text"
            value={couponCode}
            onChange={(e) =>
              onUpdateCouponFields({ couponCode: e.target.value.toUpperCase(), hasCoupon: Boolean(e.target.value.trim()) })
            }
            placeholder="e.g. SOLAR5000"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold uppercase"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Discount Type
          </label>
          <select
            value={discountType}
            onChange={(e) => onUpdateCouponFields({ discountType: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
          >
            <option value="per_kit">Per Kit (₹ / Kit)</option>
            <option value="flat">Flat Order Discount (₹)</option>
            <option value="percent">Percentage (%)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Discount Value
          </label>
          <input
            type="number"
            min="0"
            value={discountValue}
            onChange={(e) => onUpdateCouponFields({ discountValue: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase flex items-center justify-between">
            <span>Min Order Qty</span>
            {selectedKitObjects.length > 0 && (
              <span className={`text-[10px] ${isMoqInvalid ? 'text-red-600' : 'text-emerald-600'}`}>
                Store ≥ {minimumRequiredMoq}
              </span>
            )}
          </label>
          <input
            type="number"
            min="1"
            value={minOrderQty}
            onChange={(e) => {
              const val = Math.max(1, parseInt(e.target.value, 10) || 1);
              const kId = selectedKitObjects[0]?.id;
              if (kId && onChangeKitMoq) onChangeKitMoq(kId, val);
              onUpdateCouponFields({ minOrderQty: val });
            }}
            className={`w-full px-3 py-2 rounded-xl border text-xs font-bold ${isMoqInvalid
                ? 'border-red-500 bg-red-50/50 dark:bg-red-950/20 text-red-900 dark:text-red-200'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
              }`}
          />
        </div>
      </div>

      {isMoqInvalid && onAutoFixAllMoqs && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
            <FaExclamationTriangle className="mt-0.5 shrink-0 text-red-600" />
            <span>
              Minimum Order Qty for one or more selected kits ({Object.values(kitMoqs || {}).join(', ') || minOrderQty}) is below store requirement.
            </span>
          </div>
          <button
            type="button"
            onClick={onAutoFixAllMoqs}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 cursor-pointer"
          >
            Auto-Fix MOQs
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-amber-100 dark:border-slate-700/60">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Expiry Date & Time
          </label>
          <input
            type="datetime-local"
            value={couponExpiry}
            onChange={(e) => onUpdateCouponFields({ couponExpiry: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          />
        </div>
        <div className="space-y-1.5 pt-2">
          <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={singleUsePerEpc}
              onChange={(e) => onUpdateCouponFields({ singleUsePerEpc: e.target.checked })}
              className="rounded-sm text-amber-600"
            />
            Single use per EPC (1 redemption / GSTIN)
          </label>
          <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={deactivateOnCampaignEnd}
              onChange={(e) => onUpdateCouponFields({ deactivateOnCampaignEnd: e.target.checked })}
              className="rounded-sm text-amber-600"
            />
            Auto-deactivate coupon when campaign ends
          </label>
        </div>
      </div>
    </div>
  );
}

function IncentiveVoucherWidget({
  widget,
  couponCode = '',
  discountValue = 0,
  couponExpiry = '',
  step3Payload = {},
  onUpdateStep3Field,
  onUpdateCouponFields
}) {
  const wState = step3Payload?.[widget.widget_key] || {};
  const codeVal = wState.voucher_code ?? widget.config?.default_voucher_code ?? couponCode ?? '';
  const amountVal = wState.reward_amount ?? widget.config?.default_reward_amount ?? discountValue ?? '';
  const expiryVal = wState.expiry ?? couponExpiry ?? '';

  const updateVoucher = (patch) => {
    onUpdateStep3Field?.(widget.widget_key, { ...wState, ...patch });
    if (patch.voucher_code !== undefined || patch.reward_amount !== undefined || patch.expiry !== undefined) {
      onUpdateCouponFields?.({
        ...(patch.voucher_code !== undefined ? { couponCode: patch.voucher_code, hasCoupon: Boolean(patch.voucher_code) } : {}),
        ...(patch.reward_amount !== undefined ? { discountValue: Number(patch.reward_amount || 0) } : {}),
        ...(patch.expiry !== undefined ? { couponExpiry: patch.expiry } : {})
      });
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-indigo-50/40 dark:bg-slate-900 border-2 border-indigo-200 dark:border-indigo-800 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FaClock className="text-indigo-600 w-4 h-4" />
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {widget.title || 'Incentive / Welcome Voucher'}
            </h4>
            {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
          </div>
        </div>
        {widget.badge_text && (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            {widget.badge_text}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            {widget.config?.code_label || 'Incentive Voucher Code'}
          </label>
          <input
            type="text"
            value={codeVal}
            onChange={(e) => updateVoucher({ voucher_code: e.target.value.toUpperCase() })}
            placeholder="VOUCHER CODE"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold uppercase"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            {widget.config?.amount_label || 'Credit / Incentive Value (₹)'}
          </label>
          <input
            type="number"
            min="0"
            value={amountVal}
            onChange={(e) => updateVoucher({ reward_amount: e.target.value })}
            placeholder="0"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Offer Validity Window
          </label>
          <input
            type="datetime-local"
            value={expiryVal}
            onChange={(e) => updateVoucher({ expiry: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          />
        </div>
      </div>
    </div>
  );
}

function DepotShowcaseWidget({ widget, warehouses = [], step3Payload = {}, onUpdateStep3Field }) {
  const selectedIds = Array.isArray(step3Payload?.[widget.widget_key]?.warehouse_ids)
    ? step3Payload[widget.widget_key].warehouse_ids
    : warehouses.map((w) => String(w._id || w.id || w.warehouse_code));

  const toggleWh = (wId) => {
    const next = selectedIds.includes(wId) ? selectedIds.filter((id) => id !== wId) : [...selectedIds, wId];
    onUpdateStep3Field?.(widget.widget_key, { ...(step3Payload?.[widget.widget_key] || {}), warehouse_ids: next });
  };

  return (
    <div className="p-4 rounded-2xl bg-emerald-50/40 dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FaWarehouse className="text-emerald-600 w-4 h-4" />
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {widget.title || 'Regional Depots & Store Visit Locations'}
            </h4>
            {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
          </div>
        </div>
        {widget.badge_text && (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 border border-emerald-200">
            {widget.badge_text}
          </span>
        )}
      </div>

      {warehouses.length === 0 ? (
        <p className="text-xs text-slate-500">No active warehouses matched current state/cluster filters.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {warehouses.map((wh) => {
            const wId = String(wh._id || wh.id || wh.warehouse_code);
            const checked = selectedIds.includes(wId);
            return (
              <button
                key={wId}
                type="button"
                onClick={() => toggleWh(wId)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${checked
                    ? 'border-emerald-500 bg-white dark:bg-slate-800 shadow-2xs'
                    : 'border-slate-200 dark:border-slate-700 bg-white/50 dark:bg-slate-800/50 opacity-70'
                  }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {wh.warehouse_name || wh.name || wh.warehouse_code}
                  </span>
                  <span className={`text-[10px] font-bold ${checked ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {checked ? '✓ Active' : 'Excluded'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                  {[wh.warehouse_code || wh.code, wh.city, wh.state_name || wh.state].filter(Boolean).join(' • ') || 'Regional Depot'}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DatasheetBrochureWidget({
  widget,
  kits = [],
  selectedKitIds = [],
  platformLinks = [],
  step3Payload = {},
  onUpdateStep3Field
}) {
  const wState = step3Payload?.[widget.widget_key] || {};
  const brochureTitle = wState.title || '';
  const brochureUrl = wState.url || '';

  const selectedKitDocs = kits
    .filter((k) => selectedKitIds.includes(resolveKitId(k)) && (k.datasheet_url || k.brochure_url))
    .map((k) => ({ title: `${resolveKitName(k)} Datasheet`, url: k.datasheet_url || k.brochure_url }));

  const knowledgeLinks = (Array.isArray(platformLinks) ? platformLinks : []).filter((l) =>
    /datasheet|knowledge|catalogue|brochure|\.pdf/i.test(`${l.label || ''} ${l.url || ''}`)
  );

  const updateDoc = (patch) => onUpdateStep3Field?.(widget.widget_key, { ...wState, ...patch });

  return (
    <div className="p-4 rounded-2xl bg-blue-50/40 dark:bg-slate-900 border border-blue-200 dark:border-blue-800 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FaFilePdf className="text-blue-600 w-4 h-4" />
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {widget.title || 'Datasheet & Brochure Attachment'}
            </h4>
            {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
          </div>
        </div>
        {widget.badge_text && (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 border border-blue-200">
            {widget.badge_text}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Brochure / Datasheet Title
          </label>
          <input
            type="text"
            value={brochureTitle}
            onChange={(e) => updateDoc({ title: e.target.value })}
            placeholder="e.g. Tier-1 ALMM Solar Kit Datasheet Pack"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
            Document / Page URL
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={brochureUrl}
              onChange={(e) => updateDoc({ url: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
            />
            {brochureUrl && (
              <a
                href={brochureUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-blue-600 flex items-center"
              >
                <FaExternalLinkAlt className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      {(selectedKitDocs.length > 0 || knowledgeLinks.length > 0) && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {[...selectedKitDocs, ...knowledgeLinks].map((doc) => (
            <button
              key={doc.url}
              type="button"
              onClick={() => updateDoc({ title: doc.label || doc.title, url: doc.url })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${brochureUrl === doc.url
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
            >
              {doc.label || doc.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function OnboardingChecklistWidget({ widget, step3Payload = {}, onUpdateStep3Field }) {
  const configuredItems = Array.isArray(widget.config?.checklist_items) ? widget.config.checklist_items : [];
  const widgetState = step3Payload?.[widget.widget_key] || {};
  const resolveItemKey = (label = '', idx = 0) => {
    const s = String(label || '').toLowerCase();
    if (s.includes('kyc') && s.includes('gst')) return 'kyc_gst_verification';
    if (s.includes('bde')) return 'regional_bde_support';
    return `chk_${idx}`;
  };
  const savedItems = Array.isArray(widgetState.items)
    ? widgetState.items
    : configuredItems.map((label, i) => ({
        id: `chk_${i}`,
        key: resolveItemKey(label, i),
        label,
        checked: false
      }));
  const [newItemText, setNewItemText] = React.useState('');

  const defaultKycUrl = widget.config?.default_kyc_url || 'https://store.solarkits.in/auth/signup';
  const kycVerificationUrl =
    typeof widgetState.kyc_verification_url === 'string'
      ? widgetState.kyc_verification_url
      : defaultKycUrl;

  const isKycChecked = savedItems.some(
    (it) => Boolean(it.checked) && (it.key === 'kyc_gst_verification' || /kyc.*gst|gst.*verification/i.test(String(it.label || '')))
  );
  const isBdeChecked = savedItems.some(
    (it) => Boolean(it.checked) && (it.key === 'regional_bde_support' || /bde/i.test(String(it.label || '')))
  );

  const updateWidgetState = (patch) =>
    onUpdateStep3Field?.(widget.widget_key, { ...widgetState, items: savedItems, ...patch });

  const updateItems = (next) => updateWidgetState({ items: next });

  const toggleItem = (id) => {
    updateItems(savedItems.map((it) => (it.id === id ? { ...it, checked: !it.checked } : it)));
  };

  const addItem = () => {
    const clean = newItemText.trim();
    if (!clean) return;
    updateItems([...savedItems, { id: `chk_${Date.now()}`, key: resolveItemKey(clean, savedItems.length), label: clean, checked: false }]);
    setNewItemText('');
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FaCheckCircle className="text-emerald-600 w-4 h-4" />
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {widget.title || 'Verification & Action Checklist'}
            </h4>
            {widget.subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{widget.subtitle}</p>}
          </div>
        </div>
        {widget.badge_text && (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            {widget.badge_text}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {savedItems.map((it) => (
          <div
            key={it.id}
            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
          >
            <label className="flex items-center gap-2 cursor-pointer flex-1">
              <input
                type="checkbox"
                checked={Boolean(it.checked)}
                onChange={() => toggleItem(it.id)}
                className="rounded-sm text-indigo-600"
              />
              <span className="text-slate-700 dark:text-slate-200 font-medium">{it.label}</span>
            </label>
            <button
              type="button"
              onClick={() => updateItems(savedItems.filter((x) => x.id !== it.id))}
              className="text-slate-400 hover:text-red-500 cursor-pointer"
              title="Remove item"
            >
              <FaTrash className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      {isKycChecked && (
        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1.5">
          <label className="block text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            KYC &amp; GSTIN Verification Link (included in Email / WhatsApp when checked ON)
          </label>
          <input
            type="url"
            value={kycVerificationUrl}
            onChange={(e) => updateWidgetState({ kyc_verification_url: e.target.value })}
            placeholder="https://store.solarkits.in/auth/signup"
            className="w-full px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-xs font-mono"
          />
        </div>
      )}

      {isBdeChecked && (
        <div className="px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-300 font-medium">
          Regional Cluster BDE Support is ON — each recipient&apos;s assigned/cluster BDE details will be included in the message &amp; unassigned leads will auto-assign on submission.
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          value={newItemText}
          onChange={(e) => setNewItemText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addItem())}
          placeholder="Add requirement or guarantee item..."
          className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
        />
        <button
          type="button"
          onClick={addItem}
          className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
        >
          <FaPlus className="w-2.5 h-2.5" /> Add
        </button>
      </div>
    </div>
  );
}

/**
 * Shared dynamic Step-3 widget renderer driven purely by Admin Panel's `MarketingPurposeConfig.step3_widgets`
 * and live MongoDB collections (kits, tender kits, coupons, warehouses, platform links).
 */
export default function DynamicStep3PurposeRenderer({
  purposeConfig = null,
  kits = [],
  tenderKits = [],
  coupons = [],
  warehouses = [],
  platformLinks = [],
  selectedStates = [],
  selectedClusterIds = [],
  servingWarehouses = [],
  selectedKitIds = [],
  onToggleKit,
  kitMoqs = {},
  onChangeKitMoq,
  selectedKitObjects = [],
  isMoqInvalid = false,
  minimumRequiredMoq = 1,
  onAutoFixAllMoqs,
  couponOfferId = '',
  couponCode = '',
  discountType = 'per_kit',
  discountValue = 0,
  minOrderQty = 1,
  couponExpiry = '',
  singleUsePerEpc = true,
  deactivateOnCampaignEnd = true,
  onUpdateCouponFields,
  step3Payload = {},
  onUpdateStep3Field,
  adminSettingsHref = '/admin-panel/settings/marketing-purposes',
  mode = 'epc'
}) {
  const widgets = Array.isArray(purposeConfig?.step3_widgets)
    ? [...purposeConfig.step3_widgets]
      .filter((w) => w && w.is_enabled !== false)
      .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
    : [];

  if (!purposeConfig) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 text-xs text-slate-500 flex items-center justify-between gap-3">
        <span>Select a Campaign Purpose above to load its admin-configured Step-3 modules and live database options.</span>
        <a
          href={adminSettingsHref}
          target="_blank"
          rel="noreferrer"
          className="text-indigo-600 hover:underline font-bold flex items-center gap-1 shrink-0"
        >
          <FaCog className="w-3 h-3" /> Admin Purpose Settings
        </a>
      </div>
    );
  }

  if (widgets.length === 0) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 text-xs text-slate-600 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FaTag className="text-indigo-500" />
          <span>
            No Step-3 sub-widgets enabled for <strong>{purposeConfig.label}</strong>. Configure dependent widgets in Admin Panel if needed.
          </span>
        </div>
        <a
          href={adminSettingsHref}
          target="_blank"
          rel="noreferrer"
          className="text-indigo-600 hover:underline font-bold flex items-center gap-1 shrink-0"
        >
          <FaCog className="w-3 h-3" /> Configure Step-3 Widgets
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {widgets.map((widget) => {
        switch (widget.widget_type) {
          case 'kits_selector':
            return (
              <KitsSelectorWidget
                key={widget.widget_key}
                widget={widget}
                kits={kits}
                tenderKits={tenderKits}
                selectedKitIds={selectedKitIds}
                onToggleKit={onToggleKit}
                kitMoqs={kitMoqs}
                onChangeKitMoq={onChangeKitMoq}
                servingWarehouses={servingWarehouses}
                selectedStates={selectedStates}
                mode={mode}
              />
            );
          case 'offer_coupon_selector':
            return (
              <OfferCouponSelectorWidget
                key={widget.widget_key}
                widget={widget}
                coupons={coupons}
                selectedClusterIds={selectedClusterIds}
                couponOfferId={couponOfferId}
                couponCode={couponCode}
                discountType={discountType}
                discountValue={discountValue}
                minOrderQty={minOrderQty}
                couponExpiry={couponExpiry}
                singleUsePerEpc={singleUsePerEpc}
                deactivateOnCampaignEnd={deactivateOnCampaignEnd}
                selectedKitObjects={selectedKitObjects}
                kitMoqs={kitMoqs}
                isMoqInvalid={isMoqInvalid}
                minimumRequiredMoq={minimumRequiredMoq}
                onAutoFixAllMoqs={onAutoFixAllMoqs}
                onUpdateCouponFields={onUpdateCouponFields}
                onChangeKitMoq={onChangeKitMoq}
              />
            );
          case 'incentive_voucher_fields':
            return (
              <IncentiveVoucherWidget
                key={widget.widget_key}
                widget={widget}
                couponCode={couponCode}
                discountValue={discountValue}
                couponExpiry={couponExpiry}
                step3Payload={step3Payload}
                onUpdateStep3Field={onUpdateStep3Field}
                onUpdateCouponFields={onUpdateCouponFields}
              />
            );
          case 'depot_showcase':
            return (
              <DepotShowcaseWidget
                key={widget.widget_key}
                widget={widget}
                warehouses={warehouses}
                step3Payload={step3Payload}
                onUpdateStep3Field={onUpdateStep3Field}
              />
            );
          case 'datasheet_brochure_picker':
            return (
              <DatasheetBrochureWidget
                key={widget.widget_key}
                widget={widget}
                kits={kits}
                selectedKitIds={selectedKitIds}
                platformLinks={platformLinks}
                step3Payload={step3Payload}
                onUpdateStep3Field={onUpdateStep3Field}
              />
            );
          case 'onboarding_checklist':
            return (
              <OnboardingChecklistWidget
                key={widget.widget_key}
                widget={widget}
                step3Payload={step3Payload}
                onUpdateStep3Field={onUpdateStep3Field}
              />
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
