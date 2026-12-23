import { useState, useEffect, useMemo } from "react";
import { useSelector, useDispatch } from "react-redux";
import { motion } from "framer-motion";
import { Swiper, SwiperSlide } from "swiper/react";
import { Autoplay } from "swiper/modules";
import { Link } from "react-router-dom";
import { setSelectedLocation } from "../../features/slice";
import axiosInstance from "../../utils/axiosInstance";
import { useLanguage } from "../../i18n/LanguageContext";

import "swiper/css";

import {
  FiShoppingCart,
  FiHeart,
  FiStar,
  FiEye,
  FiTag,
  FiMapPin,
  FiSearch,
  FiCheckCircle,
  FiRefreshCw,
  FiArrowRight,
} from "react-icons/fi";

import imgKit from "../../assets/images/product_solar_kit.jpg";

const PRODUCTS = [
  {
    id: 1,
    name: "SolarKits 1kW Smart On-Grid Home Kit",
    category: "On-Grid Solar Kit",
    badge: "Subsidy Eligible",
    badgeColor: "bg-green-500 text-white",
    rating: 4.8,
    reviews: 234,
    price: 48000,
    mrp: 65000,
    discount: 26,
    watt: "1kW Kit",
    brand: "SolarKits Prime",
    img: imgKit,
  },
  {
    id: 2,
    name: "SolarKits 2kW Rooftop Solar Combo Kit",
    category: "On-Grid Solar Kit",
    badge: "PM Surya Ghar Ready",
    badgeColor: "bg-sky-500 text-white",
    rating: 4.9,
    reviews: 189,
    price: 95000,
    mrp: 125000,
    discount: 24,
    watt: "2kW Kit",
    brand: "SolarKits Prime",
    img: imgKit,
  },
  {
    id: 3,
    name: "SolarKits 3kW Complete Home Combo Kit",
    category: "On-Grid Solar Kit",
    badge: "🔥 Bestseller",
    badgeColor: "bg-red-500 text-white",
    rating: 4.9,
    reviews: 312,
    price: 145000,
    mrp: 195000,
    discount: 26,
    watt: "3kW Kit",
    brand: "SolarKits Prime",
    img: imgKit,
  },
  {
    id: 4,
    name: "SolarKits 5kW Heavy Duty Hybrid Solar Kit",
    category: "Hybrid Solar Kit",
    badge: "Battery Backup",
    badgeColor: "bg-orange-500 text-white",
    rating: 4.8,
    reviews: 156,
    price: 265000,
    mrp: 340000,
    discount: 22,
    watt: "5kW Kit",
    brand: "SolarKits Ultra",
    img: imgKit,
  },
  {
    id: 5,
    name: "SolarKits 10kW Commercial 3-Phase Kit",
    category: "Commercial Solar Kit",
    badge: "High ROI",
    badgeColor: "bg-blue-600 text-white",
    rating: 4.8,
    reviews: 98,
    price: 490000,
    mrp: 620000,
    discount: 21,
    watt: "10kW Kit",
    brand: "SolarKits Pro",
    img: imgKit,
  },

];

function ProductCard({ product, fieldVisibility = {}, onCtaClick, ctaTo = "/auth/login" }) {
  const { t } = useLanguage();
  const price = Number(product.price) || 0;
  const mrp = Number(product.mrp) || price;
  const savings = mrp > price ? mrp - price : 0;

  // Field visibility checks (per-product setting takes priority over global settings, fallback to true)
  const showBadge = product.show_badge ?? fieldVisibility.show_badge ?? true;
  const showWatt = product.show_watt ?? fieldVisibility.show_watt ?? true;
  const showBrandCategory = product.show_brand_category ?? fieldVisibility.show_brand_category ?? true;
  const showPrice = product.show_price ?? fieldVisibility.show_price ?? true;
  const showMrp = product.show_mrp ?? fieldVisibility.show_mrp ?? true;
  const showCta = product.show_cta ?? fieldVisibility.show_cta ?? true;
  const showQuickView = product.show_quick_view ?? fieldVisibility.show_quick_view ?? true;

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-md transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl">
      {/* Product image */}
      <div className="relative h-[300px] overflow-hidden bg-gradient-to-b from-gray-50 to-white sm:h-[330px]">
        {showBadge && product.badge && (
          <span
            className={`absolute left-4 top-4 z-20 rounded-full px-3 py-1.5 text-xs font-bold shadow-sm ${product.badgeColor || "bg-orange-500 text-white"}`}
          >
            {product.badge}
          </span>
        )}

        <img
          src={product.img || imgKit}
          alt={product.name}
          loading="lazy"
          className="h-full w-full object-contain p-7 transition-transform duration-500 group-hover:scale-110"
        />

        {showQuickView && (
          <div className="absolute inset-0 flex items-end justify-center bg-black/0 pb-5 opacity-0 transition-all duration-300 group-hover:bg-black/5 group-hover:opacity-100">
            <button
              type="button"
              className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-primary-600 shadow-lg transition hover:bg-primary-50"
            >
              <FiEye />
              {t("lp_fp_quick_view")}
            </button>
          </div>
        )}
      </div>

      {/* Product information */}
      <div className="flex flex-1 flex-col p-6">
        {showBrandCategory && (
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-primary-500">
            {product.brand ? `${product.brand} • ` : ""}{product.category || t("lp_fp_cat_default")}
          </p>
        )}

        <h3 className="mb-3 min-h-[56px] text-lg font-bold leading-snug text-gray-900">
          {product.name}
        </h3>

        {showWatt && (
          <div className="mb-4 flex items-center justify-between">
            <span className="rounded-full bg-primary-50 px-3 py-1 text-xs font-bold text-primary-600">
              {product.watt || t("lp_fp_complete_kit")}
            </span>
          </div>
        )}

        {(showPrice || showMrp) && (
          <div className="mb-5 border-t border-gray-100 pt-4">
            <div className="flex flex-wrap items-baseline gap-2">
              {showPrice && (
                <span className="text-2xl font-extrabold text-navy">
                  ₹{price.toLocaleString("en-IN")}
                </span>
              )}

              {showMrp && mrp > price && (
                <span className="text-sm text-gray-400 line-through">
                  ₹{mrp.toLocaleString("en-IN")}
                </span>
              )}
            </div>

            {showMrp && savings > 0 && (
              <p className="mt-1 text-xs font-medium text-green-600">
                {t("lp_fp_you_save", { amount: savings.toLocaleString("en-IN") })}
              </p>
            )}
          </div>
        )}

        {showCta && (
          onCtaClick ? (
            <button
              type="button"
              onClick={() => onCtaClick(product)}
              className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-primary-500 py-3.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-primary-600 hover:shadow-lg active:scale-[0.98] cursor-pointer"
            >
              <FiShoppingCart className="text-lg" />
              {product.cta_label || t("lp_fp_cta_default")}
            </button>
          ) : (
            <Link
              to={ctaTo}
              className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-primary-500 py-3.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-primary-600 hover:shadow-lg active:scale-[0.98] cursor-pointer"
            >
              <FiShoppingCart className="text-lg" />
              {product.cta_label || t("lp_fp_cta_default")}
            </Link>
          )
        )}
      </div>
    </article>
  );
}

export default function FeaturedProducts({ productsConfig }) {
  const { t } = useLanguage();
  const dispatch = useDispatch();

  const selectedState = useSelector((state) => state.slice?.selectedState);
  const selectedDistrict = useSelector((state) => state.slice?.selectedDistrict);
  const selectedPincode = useSelector((state) => state.slice?.selectedPincode);

  const [pincodeInput, setPincodeInput] = useState("");
  const [isResolving, setIsResolving] = useState(false);
  const [pincodeError, setPincodeError] = useState("");
  const [resolvedLoc, setResolvedLoc] = useState(null);
  const [areaKits, setAreaKits] = useState([]);
  const [isAreaSearchActive, setIsAreaSearchActive] = useState(false);
  const [loadingAreaKits, setLoadingAreaKits] = useState(false);
  const [areaEmptyReason, setAreaEmptyReason] = useState(null);
  const [areaSearchQuery, setAreaSearchQuery] = useState({ pincode: "", districtId: "", stateId: "" });

  // Regional Dropdown Selector States
  const [filterMode, setFilterMode] = useState("pincode"); // "pincode" | "dropdown"
  const [statesList, setStatesList] = useState([]);
  const [districtsList, setDistrictsList] = useState([]);
  const [pincodesList, setPincodesList] = useState([]);
  const [selectedDropdownState, setSelectedDropdownState] = useState("");
  const [selectedDropdownDistrict, setSelectedDropdownDistrict] = useState("");
  const [selectedDropdownPincode, setSelectedDropdownPincode] = useState("");
  const [isLoadingDistricts, setIsLoadingDistricts] = useState(false);
  const [isLoadingPincodes, setIsLoadingPincodes] = useState(false);

  // Fetch Active States on mount
  useEffect(() => {
    const fetchStates = async () => {
      try {
        const res = await axiosInstance.get("/india/v1/geo/states");
        const list = res.data?.states || res.data?.data || [];
        setStatesList(list);
      } catch (err) {
        console.warn("Failed to load states for store dropdown:", err);
      }
    };
    fetchStates();
  }, []);

  // When selectedDropdownState changes, load districts
  useEffect(() => {
    if (!selectedDropdownState) {
      setDistrictsList([]);
      setSelectedDropdownDistrict("");
      setPincodesList([]);
      setSelectedDropdownPincode("");
      return;
    }
    const fetchDistricts = async () => {
      setIsLoadingDistricts(true);
      try {
        const matchedState = statesList.find(s => s.name === selectedDropdownState || s.id === selectedDropdownState);
        const stId = matchedState?.id || matchedState?._id || selectedDropdownState;
        const res = await axiosInstance.get("/india/v1/geo/districts", { params: { state_id: stId } });
        const list = res.data?.districts || res.data?.data || [];
        setDistrictsList(list);
      } catch (err) {
        console.warn("Failed to load districts:", err);
      } finally {
        setIsLoadingDistricts(false);
      }
    };
    fetchDistricts();
  }, [selectedDropdownState, statesList]);

  // When selectedDropdownDistrict changes, load pincodes
  useEffect(() => {
    if (!selectedDropdownDistrict) {
      setPincodesList([]);
      setSelectedDropdownPincode("");
      return;
    }
    const fetchPincodes = async () => {
      setIsLoadingPincodes(true);
      try {
        const matchedDist = districtsList.find(d => d.name === selectedDropdownDistrict || d.id === selectedDropdownDistrict);
        const distId = matchedDist?.id || matchedDist?._id;
        if (distId) {
          const res = await axiosInstance.get(`/india/v1/geo/district-pincodes/${distId}`);
          const list = res.data?.district?.pincodes || res.data?.pincodes || [];
          setPincodesList(list);
        }
      } catch (err) {
        console.warn("Failed to load district pincodes:", err);
      } finally {
        setIsLoadingPincodes(false);
      }
    };
    fetchPincodes();
  }, [selectedDropdownDistrict, districtsList]);

  // Load area kits whenever user explicitly activates area search in this section
  useEffect(() => {
    let isMounted = true;
    const fetchAreaBestSellers = async () => {
      if (!isAreaSearchActive) {
        return;
      }
      const { pincode: pin, districtId: distId, stateId: stId } = areaSearchQuery;
      if (!pin && !distId && !stId) {
        setAreaKits([]);
        setAreaEmptyReason(null);
        return;
      }
      setLoadingAreaKits(true);
      setAreaEmptyReason(null);
      try {
        const params = {};
        if (pin) params.pincode = pin;
        if (distId) params.district_id = distId;
        if (stId) params.state_id = stId;

        const res = await axiosInstance.get("/india/v1/shop/best-sellers", { params });
        if (isMounted && res.data?.success) {
          const kits = res.data.data || [];
          setAreaKits(kits);
          setAreaEmptyReason(kits.length === 0 ? (res.data.empty_reason || "no_kits_activated") : null);
          if (res.data.location) {
            setResolvedLoc((prev) => ({ ...prev, ...res.data.location }));
          }
        }
      } catch (err) {
        console.warn("Could not load area best sellers:", err.message);
        if (isMounted) {
          setAreaKits([]);
          setAreaEmptyReason("no_kits_activated");
        }
      } finally {
        if (isMounted) setLoadingAreaKits(false);
      }
    };

    fetchAreaBestSellers();
    return () => { isMounted = false; };
  }, [isAreaSearchActive, areaSearchQuery]);

  // Handle direct pincode submit
  const handlePincodeSubmit = async (e, directPin) => {
    if (e) e.preventDefault();
    const pin = (directPin || pincodeInput || "").trim();
    if (!pin || pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      setPincodeError(t("lp_fp_err_valid_pin"));
      return;
    }

    setPincodeError("");
    setIsResolving(true);
    try {
      const res = await axiosInstance.get("/india/v1/geo/pincode-lookup", {
        params: { pincode: pin }
      });
      const loc = res.data?.data || res.data;
      if (res.data?.success && loc && (loc.district_name || loc.district?.name)) {
        const distName = loc.district_name || loc.district?.name || "";
        const stName = loc.state_name || loc.state?.name || "";
        const distId = loc.district_id || loc.district?.id || loc.district?._id || "";
        const stId = loc.state_id || loc.state?.id || loc.state?._id || "";

        const newLoc = {
          selectedState: { id: stId, name: stName },
          selectedDistrict: { id: distId, name: distName },
          selectedPincode: pin
        };
        dispatch(setSelectedLocation(newLoc));
        setResolvedLoc({
          ...loc,
          pincode: pin,
          district_name: distName,
          state_name: stName
        });
        setPincodeInput(pin);
        setSelectedDropdownState(stName);
        setSelectedDropdownDistrict(distName);
        setSelectedDropdownPincode(pin);
        setAreaSearchQuery({ pincode: pin, districtId: distId, stateId: stId });
        setIsAreaSearchActive(true);
      } else {
        setPincodeError(t("lp_fp_err_no_district", { pin }));
      }
    } catch (err) {
      console.error("Pincode lookup error:", err);
      setPincodeError(t("lp_fp_err_lookup"));
    } finally {
      setIsResolving(false);
    }
  };

  const handleResetToAllIndia = () => {
    setPincodeInput("");
    setSelectedDropdownState("");
    setSelectedDropdownDistrict("");
    setSelectedDropdownPincode("");
    setResolvedLoc(null);
    setAreaKits([]);
    setAreaEmptyReason(null);
    setAreaSearchQuery({ pincode: "", districtId: "", stateId: "" });
    setIsAreaSearchActive(false);
    setPincodeError("");
  };

  const handleCheckGujaratBestSellers = async () => {
    setIsResolving(true);
    setPincodeError("");
    try {
      let currentStates = statesList;
      if (!currentStates || currentStates.length === 0) {
        const stRes = await axiosInstance.get("/india/v1/geo/states");
        currentStates = stRes.data?.states || stRes.data?.data || [];
        setStatesList(currentStates);
      }
      const guj = currentStates.find((s) => (s.name || "").toLowerCase().includes("gujarat"));
      if (!guj) {
        setPincodeError(t("lp_fp_err_gujarat_unavail"));
        return;
      }
      const stId = guj.id || guj._id;
      const dRes = await axiosInstance.get("/india/v1/geo/districts", { params: { state_id: stId } });
      const dList = dRes.data?.districts || dRes.data?.data || [];
      const rajkot = dList.find((d) => (d.name || "").toLowerCase().includes("rajkot")) || dList[0];
      const distId = rajkot?.id || rajkot?._id || "";
      const distName = rajkot?.name || "All Districts";

      setSelectedDropdownState(guj.name);
      setSelectedDropdownDistrict(distName);
      setSelectedDropdownPincode("");
      setPincodeInput("");
      setResolvedLoc({
        state_name: guj.name,
        district_name: distName,
        pincode: null,
        locality: ""
      });
      setAreaSearchQuery({ pincode: "", districtId: distId, stateId: stId });
      setIsAreaSearchActive(true);
    } catch (err) {
      console.warn("Failed to load Gujarat best sellers:", err);
      setPincodeError(t("lp_fp_err_gujarat_load"));
    } finally {
      setIsResolving(false);
    }
  };

  const handleDropdownSelectDistrict = (distName) => {
    setSelectedDropdownDistrict(distName);
    setSelectedDropdownPincode("");
    if (!distName) return;

    const matchedDist = districtsList.find(d => d.name === distName || d.id === distName);
    const matchedState = statesList.find(s => s.name === selectedDropdownState);
    if (matchedDist) {
      const newLoc = {
        selectedState: { id: matchedState?.id || "", name: selectedDropdownState },
        selectedDistrict: { id: matchedDist.id || matchedDist._id, name: distName },
        selectedPincode: null
      };
      dispatch(setSelectedLocation(newLoc));
      setResolvedLoc({
        district_name: distName,
        state_name: selectedDropdownState,
        locality: ""
      });
      setAreaSearchQuery({
        pincode: "",
        districtId: matchedDist.id || matchedDist._id,
        stateId: matchedState?.id || matchedState?._id || ""
      });
      setIsAreaSearchActive(true);
    }
  };

  const handleDropdownSelectPincode = (pinVal) => {
    setSelectedDropdownPincode(pinVal);
    if (!pinVal) return;
    setPincodeInput(pinVal);
    handlePincodeSubmit(null, pinVal);
  };

  const badgeText = productsConfig?.badge_text || t("lp_fp_badge_default");
  const heading = productsConfig?.heading || t("lp_fp_title_default");
  const subtitle = productsConfig?.subtitle || t("lp_fp_sub_default");
  const viewAllText = productsConfig?.view_all_text || t("lp_fp_view_all_default");
  const viewAllHref = productsConfig?.view_all_href || "/shop";
  const configuredItems = productsConfig?.items && productsConfig.items.length > 0 ? productsConfig.items : PRODUCTS;
  const fieldVisibility = productsConfig?.field_visibility || {};

  // Compute final items to show in Swiper
  const displayItems = useMemo(() => {
    // If user explicitly searched by pincode / district in the area finder, never fall back silently to national cards
    if (isAreaSearchActive) {
      const locLabel = resolvedLoc?.district_name || t("lp_fp_your_area");
      return areaKits.map((k, idx) => {
        const v = k.variants?.[0] || {};
        const price = Number(v.ourPrice || k.base_price_cached || k.price || 48000);
        const rawMrp = Number(v.marketPrice || k.marketPrice || 0);
        const mrp = rawMrp > price ? rawMrp : Math.round(price * 1.25);
        const discount = v.discountPercent > 0 ? v.discountPercent : (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);

        return {
          id: k.id || k._id,
          name: k.kitName || k.name || `SolarKits ${k.capacityKW || 3}kW Combo Kit`,
          category: k.category || k.category_name || "On-Grid Solar Kit",
          badge: k.best_seller_badge || (idx === 0 ? `🔥 ${t("lp_fp_bestseller_loc", { loc: locLabel })}` : idx === 1 ? `⚡ ${t("lp_fp_high_demand_loc", { loc: locLabel })}` : `⭐ ${t("lp_fp_top_rated")}`),
          badgeColor: idx === 0 ? "bg-red-500 text-white" : "bg-amber-500 text-white",
          rating: 4.9,
          reviews: 180 + (idx * 24),
          price,
          mrp,
          discount,
          watt: k.capacityKW ? `${k.capacityKW}kW Kit` : (k.capacity ? `${k.capacity}kW Kit` : t("lp_fp_complete_kit")),
          brand: k.brand || "SolarKits Prime",
          img: k.kitImage || imgKit,
          stock_status: t("lp_fp_in_stock"),
          cta_label: t("lp_fp_cta_default")
        };
      });
    }

    // Default National scope: use configured products from Admin
    return configuredItems;
  }, [isAreaSearchActive, areaKits, resolvedLoc, configuredItems]);

  if (productsConfig && productsConfig.enabled === false) return null;

  return (
    <section
      id="products"
      className="overflow-hidden bg-solarbg py-14 md:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.5 }}
          className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end"
        >
          <div>
            <span className="mb-3 inline-block rounded-full bg-primary-50 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-primary-600">
              {badgeText}
            </span>

            <h2 className="font-heading text-3xl font-bold text-navy md:text-4xl">
              {heading}
            </h2>

            <p className="mt-3 max-w-xl text-sm leading-relaxed text-gray-500 md:text-base">
              {subtitle}
            </p>
          </div>

          {viewAllHref.startsWith("/") ? (
            <Link
              to={viewAllHref}
              className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-primary-500 transition-colors hover:text-primary-700 cursor-pointer"
            >
              {viewAllText}
              <FiTag className="text-base" />
            </Link>
          ) : (
            <a
              href={viewAllHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-primary-500 transition-colors hover:text-primary-700 cursor-pointer"
            >
              {viewAllText}
              <FiTag className="text-base" />
            </a>
          )}
        </motion.div>

        {/* FIND BEST SELLING KITS IN YOUR AREA (PINCODE BOX) */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-10 overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 p-6 md:p-8 text-white shadow-xl border border-blue-800/60"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-black uppercase tracking-wider border border-amber-400/30">
                <FiMapPin className="text-amber-400 animate-pulse text-sm" />
                <span>{t("lp_fp_finder_badge")}</span>
              </div>
              <h3 className="text-xl md:text-2xl font-black text-white tracking-tight">
                {t("lp_fp_finder_title")}
              </h3>
              <p className="text-xs md:text-sm text-blue-200/80 leading-relaxed">
                {t("lp_fp_finder_desc")}
              </p>
            </div>

            {/* Form / Resolved Location Pill */}
            <div className="shrink-0 w-full lg:w-auto">
              {isAreaSearchActive && resolvedLoc ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-white/10 backdrop-blur-md p-4 rounded-2xl border border-white/15">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-400/30">
                      <FiCheckCircle size={20} />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                        {t("lp_fp_area_active")}
                      </span>
                      <p className="text-sm font-extrabold text-white">
                        {resolvedLoc?.locality ? `${resolvedLoc.locality}, ` : ''}
                        {resolvedLoc?.district_name || 'Area'},{" "}
                        <span className="text-amber-400">{resolvedLoc?.state_name || 'India'}</span>
                      </p>
                      {areaSearchQuery.pincode && (
                        <span className="text-[11px] font-bold text-blue-200">
                          PIN: {areaSearchQuery.pincode}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 mt-2 sm:mt-0 sm:ml-4 border-t sm:border-t-0 sm:border-l border-white/15 pt-2 sm:pt-0 sm:pl-4">
                    <button
                      type="button"
                      onClick={() => {
                        setPincodeInput("");
                        handleResetToAllIndia();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-all cursor-pointer"
                    >
                      {t("lp_fp_change_pin")}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetToAllIndia}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all cursor-pointer"
                    >
                      {t("lp_fp_all_india")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Mode Selector Tabs: By Pincode vs By State & District */}
                  <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl w-fit">
                    <button
                      type="button"
                      onClick={() => setFilterMode("pincode")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${filterMode === "pincode" ? "bg-amber-500 text-slate-950 shadow-xs" : "text-blue-200 hover:text-white"
                        }`}
                    >
                      📍 {t("lp_fp_tab_pin")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode("dropdown")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${filterMode === "dropdown" ? "bg-amber-500 text-slate-950 shadow-xs" : "text-blue-200 hover:text-white"
                        }`}
                    >
                      🏛️ {t("lp_fp_tab_state")}
                    </button>
                  </div>

                  {filterMode === "pincode" ? (
                    /* DIRECT PINCODE ENTRY */
                    <form onSubmit={handlePincodeSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="relative flex-1 sm:w-64">
                        <FiMapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none" />
                        <input
                          type="text"
                          maxLength={6}
                          placeholder={t("lp_fp_enter_pin")}
                          value={pincodeInput}
                          onChange={(e) => {
                            setPincodeInput(e.target.value.replace(/\D/g, ""));
                            if (pincodeError) setPincodeError("");
                          }}
                          className="w-full h-11 pl-10 pr-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder:text-white/50 text-xs font-bold tracking-wider outline-none focus:border-amber-400 focus:bg-white/15 transition-all"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isResolving || pincodeInput.length !== 6}
                        className="h-11 px-5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-50 text-slate-950 font-black text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {isResolving ? (
                          <>
                            <FiRefreshCw className="animate-spin text-sm" />
                            <span>{t("lp_fp_checking")}</span>
                          </>
                        ) : (
                          <>
                            <span>{t("lp_fp_find_kits")}</span>
                            <FiArrowRight className="text-sm" />
                          </>
                        )}
                      </button>
                    </form>
                  ) : (
                    /* DROPDOWN SELECTORS FOR STATE, DISTRICT & PINCODE */
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      {/* State Dropdown */}
                      <select
                        value={selectedDropdownState}
                        onChange={(e) => setSelectedDropdownState(e.target.value)}
                        className="h-11 px-3 rounded-xl bg-slate-900 border border-white/20 text-white text-xs font-bold outline-none focus:border-amber-400 shadow-xs"
                      >
                        <option value="">{t("lp_fp_select_state")}</option>
                        {statesList.map(s => (
                          <option key={s.id || s._id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </select>

                      {/* District Dropdown */}
                      <select
                        value={selectedDropdownDistrict}
                        onChange={(e) => handleDropdownSelectDistrict(e.target.value)}
                        disabled={!selectedDropdownState}
                        className="h-11 px-3 rounded-xl bg-slate-900 border border-white/20 text-white text-xs font-bold outline-none focus:border-amber-400 disabled:opacity-50 shadow-xs"
                      >
                        <option value="">
                          {selectedDropdownState ? (isLoadingDistricts ? t("lp_fp_loading_districts") : t("lp_fp_select_district")) : t("lp_fp_select_state_first")}
                        </option>
                        {districtsList.map(d => (
                          <option key={d.id || d._id} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </select>

                      {/* Pincode Dropdown */}
                      <select
                        value={selectedDropdownPincode}
                        onChange={(e) => handleDropdownSelectPincode(e.target.value)}
                        disabled={!selectedDropdownDistrict}
                        className="h-11 px-3 rounded-xl bg-slate-900 border border-white/20 text-white text-xs font-bold outline-none focus:border-amber-400 disabled:opacity-50 shadow-xs"
                      >
                        <option value="">
                          {selectedDropdownDistrict ? (isLoadingPincodes ? t("lp_fp_loading_pins") : t("lp_fp_select_pin", { count: pincodesList.length })) : t("lp_fp_select_district_first")}
                        </option>
                        {pincodesList.map(p => (
                          <option key={p.pincode} value={p.pincode}>
                            {p.pincode} {p.locality ? `- ${p.locality}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {pincodeError && (
                    <p className="text-[11px] text-red-400 font-bold ml-1 animate-pulse">
                      {pincodeError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {isAreaSearchActive && loadingAreaKits ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pb-8">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-3xl border border-gray-100 bg-white p-6 shadow-md animate-pulse space-y-4">
                <div className="h-[240px] rounded-2xl bg-gray-100" />
                <div className="h-4 w-2/3 bg-gray-100 rounded" />
                <div className="h-6 w-1/2 bg-gray-100 rounded" />
              </div>
            ))}
          </div>
        ) : isAreaSearchActive && displayItems.length === 0 ? (
          <div className="rounded-3xl border border-gray-200 bg-white p-8 md:p-12 text-center shadow-sm max-w-2xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-4 border border-amber-200">
              <FiMapPin size={26} />
            </div>
            <h3 className="text-xl font-extrabold text-navy mb-2">
              {areaEmptyReason === "no_warehouse_mapped" || areaEmptyReason === "pincode_not_mapped"
                ? t("lp_fp_empty_wh_title")
                : t("lp_fp_empty_kits_title")}
            </h3>
            <p className="text-sm text-gray-600 leading-relaxed mb-6">
              {areaEmptyReason === "no_warehouse_mapped" || areaEmptyReason === "pincode_not_mapped"
                ? t("lp_fp_empty_wh_desc", {
                  location: `${resolvedLoc?.district_name || t("lp_fp_your_area")}${resolvedLoc?.state_name ? `, ${resolvedLoc.state_name}` : ""}${areaSearchQuery.pincode ? ` (PIN: ${areaSearchQuery.pincode})` : ""}`,
                })
                : `${resolvedLoc?.district_name || t("lp_fp_your_area")}${resolvedLoc?.state_name ? `, ${resolvedLoc.state_name}` : ""}${areaSearchQuery.pincode ? ` (PIN: ${areaSearchQuery.pincode})` : ""} — ${t("lp_fp_empty_kits_title")}.`}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleCheckGujaratBestSellers}
                disabled={isResolving}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-sm transition-all cursor-pointer"
              >
                {t("lp_fp_check_gujarat")}
              </button>
              <button
                type="button"
                onClick={handleResetToAllIndia}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-all cursor-pointer"
              >
                {t("lp_fp_change_pin")}
              </button>
              <button
                type="button"
                onClick={handleResetToAllIndia}
                className="px-5 py-2.5 rounded-xl bg-primary-500 hover:bg-primary-600 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
              >
                {t("lp_fp_show_all_india")}
              </button>
            </div>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.6 }}
          >
            <Swiper
              key={displayItems.map((p, i) => `${p.id || i}-${p.name}-${p.price}`).join('_')}
              modules={[Autoplay]}
              autoplay={{
                delay: 3500,
                disableOnInteraction: false,
                pauseOnMouseEnter: true,
              }}
              navigation={false}
              loop={displayItems.length >= 6}
              grabCursor
              spaceBetween={24}
              slidesPerView={1}
              breakpoints={{
                640: {
                  slidesPerView: 2,
                  spaceBetween: 22,
                },
                1024: {
                  slidesPerView: 3,
                  spaceBetween: 28,
                },
              }}
              className="!overflow-visible pb-8"
            >
              {displayItems.map((product, idx) => (
                <SwiperSlide key={product.id || idx} className="h-auto">
                  <ProductCard
                    product={product}
                    fieldVisibility={fieldVisibility}
                    ctaTo="/auth/login"
                  />
                </SwiperSlide>
              ))}
            </Swiper>
          </motion.div>
        )}
      </div>
    </section>
  );
}