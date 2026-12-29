import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { FaGift, FaTicketAlt, FaLock, FaCheckCircle, FaCopy, FaSearch, FaBolt } from "react-icons/fa";
import axiosInstance from "../../utils/axiosInstance";
import useSmartAutoRefresh from "../../hooks/useSmartAutoRefresh";
import { useLanguage } from "../../i18n/LanguageContext";

export default function MyOffers() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    is_profile_complete: false,
    completion_percent: 0,
    prior_orders: 0,
    special_one_time: [],
    company_coupons: []
  });
  const [copiedCode, setCopiedCode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Filters
  const [offerTypeFilter, setOfferTypeFilter] = useState("all");
  const [kitNameFilter, setKitNameFilter] = useState("");
  const [kitTypeFilter, setKitTypeFilter] = useState("all");
  const [capacityFilter, setCapacityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const fetchMyOffers = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axiosInstance.get("/india/v1/shop/epc/my-offers");
      if (res.data?.success && res.data?.data) {
        setData(res.data.data);
        if (silent) setErrorMsg("");
      }
    } catch (err) {
      console.error("Failed to fetch My Offers:", err);
      if (!silent) setErrorMsg("Unable to load offers right now.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyOffers(false);
  }, [fetchMyOffers]);

  useSmartAutoRefresh(["coupons", "epcs"], () => {
    fetchMyOffers(true);
  });

  const handleCopy = (code) => {
    if (!code) return;
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(""), 2000);
  };

  const allOffers = useMemo(
    () => [...(data.special_one_time || []), ...(data.company_coupons || [])],
    [data]
  );

  const filterMeta = useMemo(() => {
    const kitTypeCounts = new Map();
    const capacityCounts = new Map();
    let specialCount = 0;
    let companyCount = 0;
    let schemeCount = 0;
    let availableCount = 0;
    let scratchedCount = 0;
    let usedCount = 0;

    allOffers.forEach((o) => {
      if (o.is_special_one_time) specialCount += 1;
      else {
        companyCount += 1;
        if (["bundle", "discount", "sales_day"].includes(o.offer_type)) schemeCount += 1;
      }

      if (o.already_used_by_me) usedCount += 1;
      else if (o.is_eligible) availableCount += 1;
      if (o.is_scratched) scratchedCount += 1;

      (o.applicable_kit_types || []).forEach((t) => {
        if (t) kitTypeCounts.set(t, (kitTypeCounts.get(t) || 0) + 1);
      });
      (o.applicable_capacities || []).forEach((c) => {
        if (c) {
          const cs = String(c);
          capacityCounts.set(cs, (capacityCounts.get(cs) || 0) + 1);
        }
      });
    });

    return {
      total: allOffers.length,
      specialCount,
      companyCount,
      schemeCount,
      availableCount,
      scratchedCount,
      usedCount,
      kitTypes: Array.from(kitTypeCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      capacities: Array.from(capacityCounts.entries()).sort((a, b) => Number(a[0]) - Number(b[0]))
    };
  }, [allOffers]);

  const matchesFilters = useCallback(
    (o) => {
      if (statusFilter === "available" && (o.already_used_by_me || !o.is_eligible)) return false;
      if (statusFilter === "scratched" && !o.is_scratched) return false;
      if (statusFilter === "used" && !o.already_used_by_me) return false;

      if (kitTypeFilter !== "all") {
        const types = o.applicable_kit_types || [];
        if (types.length > 0 && !types.includes(kitTypeFilter)) return false;
      }
      if (capacityFilter !== "all") {
        const caps = (o.applicable_capacities || []).map(String);
        if (caps.length > 0 && !caps.includes(capacityFilter)) return false;
      }
      if (kitNameFilter.trim()) {
        const q = kitNameFilter.trim().toLowerCase();
        const kitNames = (o.applicable_kits || []).map((k) => k.name || "").join(" ").toLowerCase();
        const hay = `${o.offer_name || ""} ${o.banner_title || ""} ${o.coupon_code || ""} ${kitNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    },
    [statusFilter, kitTypeFilter, capacityFilter, kitNameFilter]
  );

  const filteredSpecial = useMemo(() => {
    if (offerTypeFilter === "company" || offerTypeFilter === "schemes") return [];
    return (data.special_one_time || []).filter(matchesFilters);
  }, [data.special_one_time, offerTypeFilter, matchesFilters]);

  const filteredCompany = useMemo(() => {
    if (offerTypeFilter === "special") return [];
    return (data.company_coupons || []).filter((o) => {
      if (offerTypeFilter === "schemes" && !["bundle", "discount", "sales_day"].includes(o.offer_type)) {
        return false;
      }
      return matchesFilters(o);
    });
  }, [data.company_coupons, offerTypeFilter, matchesFilters]);

  // Group normal/company coupons by Kit Type
  const groupedByKitType = useMemo(() => {
    const groups = {};
    filteredCompany.forEach((o) => {
      const types = Array.isArray(o.applicable_kit_types) && o.applicable_kit_types.length > 0
        ? o.applicable_kit_types
        : ["All Solar Kits"];
      types.forEach((kt) => {
        if (!groups[kt]) groups[kt] = [];
        groups[kt].push(o);
      });
    });
    return Object.entries(groups);
  }, [filteredCompany]);

  const renderValueLabel = (o) => {
    // Only Special One-Time Offers (Welcome / Profile Completion) hide their flat amount behind suspense until scratched at Checkout
    if (o.is_special_one_time && !o.is_scratched && !o.already_used_by_me) {
      if (o.reward_range_min !== null && o.reward_range_max) {
        return `₹${Number(o.reward_range_min).toLocaleString("en-IN")} – ₹${Number(o.reward_range_max).toLocaleString("en-IN")}`;
      }
      return "Mystery Reward (Reveals at Checkout)";
    }
    const val = o.revealed_amount ?? o.discount_value ?? 0;
    return o.discount_type === "percent"
      ? `${val}% OFF`
      : `₹${Number(val).toLocaleString("en-IN")} OFF`;
  };

  const renderOfferCard = (o) => {
    const isSpecialMystery = o.is_special_one_time && !o.is_scratched && !o.already_used_by_me;
    return (
      <div
        key={o._id}
        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition shadow-xs ${
          o.already_used_by_me
            ? "bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-75"
            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700"
        }`}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
              {o.offer_type?.replace(/_/g, " ")}
            </span>
            {o.already_used_by_me ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                Used
              </span>
            ) : !o.is_unlocked ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 inline-flex items-center gap-1">
                <FaLock /> Locked ({data.completion_percent}%)
              </span>
            ) : isSpecialMystery ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-700">
                Scratch at Checkout
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 inline-flex items-center gap-1">
                <FaCheckCircle /> Available
              </span>
            )}
          </div>

          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {o.banner_title || o.offer_name}
          </h3>
          {o.banner_description && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{o.banner_description}</p>
          )}

          {/* Value / Suspense Box */}
          <div
            className={`rounded-xl p-4 text-center border transition ${
              isSpecialMystery
                ? "bg-gradient-to-r from-blue-900 via-indigo-900 to-orange-600 text-white border-orange-400/50"
                : "bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700"
            }`}
          >
            <div className={`text-lg font-black ${isSpecialMystery ? "text-white" : "text-blue-700 dark:text-orange-400"}`}>
              {renderValueLabel(o)}
            </div>
            {isSpecialMystery ? (
              <div className="mt-1.5 text-[11px] text-orange-200 font-semibold">
                {!o.is_unlocked
                  ? `Complete your profile (${data.completion_percent}%) to unlock at Checkout`
                  : "Apply at Checkout to scratch & reveal your flat off!"}
              </div>
            ) : (
              o.coupon_code && (
                <div className="mt-2 flex items-center justify-center gap-2">
                  <code className="px-2.5 py-1 rounded bg-white dark:bg-slate-800 border border-dashed border-blue-400 text-xs font-black text-blue-700 dark:text-blue-300">
                    {o.coupon_code}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(o.coupon_code)}
                    className="text-xs text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Copy Code"
                  >
                    {copiedCode === o.coupon_code ? "Copied!" : <FaCopy />}
                  </button>
                </div>
              )
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-500">
            {o.min_order_value > 0 && (
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700">
                Min Order: ₹{Number(o.min_order_value).toLocaleString("en-IN")}
              </span>
            )}
            {(o.applicable_capacities || []).length > 0 && (
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700">
                Capacity: {o.applicable_capacities.join(", ")} kW
              </span>
            )}
            <span>Valid till {new Date(o.end_date).toLocaleDateString("en-IN")}</span>
          </div>
        </div>

        {!o.already_used_by_me && !o.is_unlocked ? (
          <button
            type="button"
            onClick={() => navigate("/profile")}
            className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 text-xs font-bold cursor-pointer transition"
          >
            Complete Profile ({data.completion_percent}%) →
          </button>
        ) : !o.already_used_by_me && o.coupon_code ? (
          <button
            type="button"
            onClick={() => navigate(`/checkout?coupon=${encodeURIComponent(o.coupon_code)}`)}
            className="w-full py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer transition"
          >
            {isSpecialMystery ? "Apply & Scratch at Checkout →" : t("offers_apply_checkout")}
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 w-full space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-blue-900 to-orange-600 text-white p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500 text-xs font-black uppercase tracking-wider mb-2">
            <FaGift /> My Offers ({filterMeta.total})
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Exclusive EPC Coupons &amp; Schemes</h1>
          <p className="text-xs sm:text-sm text-blue-100 mt-1">
            Special one-time offers (Welcome &amp; Profile Completion) scratch &amp; reveal at Checkout. Max 1 coupon per kit type &amp; capacity per purchase.
          </p>
        </div>
        <div className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-right">
          <div className="text-[11px] text-blue-200 uppercase font-bold">Profile Completion</div>
          <div className="text-xl font-black">{data.completion_percent}%</div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Filters Bar with Live Counts */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
          <input
            type="text"
            value={kitNameFilter}
            onChange={(e) => setKitNameFilter(e.target.value)}
            placeholder={`Search (${filterMeta.total} offers)...`}
            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
        </div>
        <select
          value={offerTypeFilter}
          onChange={(e) => setOfferTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="all">All Offer Types ({filterMeta.total})</option>
          <option value="special">Special One-Time Offers ({filterMeta.specialCount})</option>
          <option value="company">Company Coupons ({filterMeta.companyCount})</option>
          <option value="schemes">Add-to-Cart &amp; Bulk Schemes ({filterMeta.schemeCount})</option>
        </select>
        <select
          value={kitTypeFilter}
          onChange={(e) => setKitTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="all">All Kit Types ({filterMeta.total})</option>
          {filterMeta.kitTypes.map(([t, cnt]) => (
            <option key={t} value={t}>{t} ({cnt})</option>
          ))}
        </select>
        <select
          value={capacityFilter}
          onChange={(e) => setCapacityFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="all">All Capacities ({filterMeta.total})</option>
          {filterMeta.capacities.map(([c, cnt]) => (
            <option key={c} value={c}>{c} kW ({cnt})</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
        >
          <option value="all">All Statuses ({filterMeta.total})</option>
          <option value="available">Available ({filterMeta.availableCount})</option>
          <option value="scratched">Scratched ({filterMeta.scratchedCount})</option>
          <option value="used">Used ({filterMeta.usedCount})</option>
        </select>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading your offers...</div>
      ) : (
        <div className="space-y-8">
          {/* Special One-Time Offers */}
          {filteredSpecial.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <FaBolt className="text-orange-500" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Special One-Time EPC Offers ({filteredSpecial.length})
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredSpecial.map(renderOfferCard)}
              </div>
            </section>
          )}

          {/* Company Coupons & Schemes Grouped by Kit Type */}
          <section className="space-y-5">
            <div className="flex items-center gap-2">
              <FaTicketAlt className="text-blue-600" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {t("offers_title")} ({filteredCompany.length})
              </h2>
            </div>
            {groupedByKitType.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                No matching coupons or schemes found.
              </div>
            ) : (
              groupedByKitType.map(([kitTypeName, list]) => (
                <div
                  key={kitTypeName}
                  className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-blue-900 dark:text-blue-300">
                      {kitTypeName} ({list.length})
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Max 1 coupon per {kitTypeName} purchase
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {list.map(renderOfferCard)}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
