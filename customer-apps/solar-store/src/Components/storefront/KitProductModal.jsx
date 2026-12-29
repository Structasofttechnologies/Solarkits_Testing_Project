import React, { useState, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  FiX,
  FiCheck,
  FiZap,
  FiShield,
  FiTruck,
  FiMapPin,
  FiShoppingCart,
  FiPhoneCall,
  FiFileText,
  FiHelpCircle,
  FiCheckCircle,
  FiClock,
  FiInfo,
  FiAward,
  FiChevronDown,
  FiChevronUp,
  FiArrowRight,
  FiDownload,
  FiExternalLink
} from "react-icons/fi";
import { FaSolarPanel, FaBolt, FaShieldAlt, FaWarehouse, FaLeaf, FaBoxOpen } from "react-icons/fa";
import { addToCart, setShowAuthDialog, selectLiveStock } from "@/features/slice";
import Button from "../Button";
import IconButton from "../IconButton";
import { useLanguage } from "@/i18n/LanguageContext";

const DEFAULT_KIT_IMAGE = null;

const resolveImageUrl = (url) => {
  if (!url) return DEFAULT_KIT_IMAGE;
  if (url.includes("localhost:3001")) {
    return url.replace("localhost:3001", "localhost:5000");
  }
  if (url.startsWith("/")) {
    return `http://localhost:5000${url}`;
  }
  return url;
};

export default function KitProductModal({
  kit,
  initialVariantIndex = 0,
  isOpen,
  onClose,
  onOpenExpertHelp
}) {
  const dispatch = useDispatch();
  const { t } = useLanguage();
  const liveStock = useSelector(selectLiveStock);
  const { isAuthenticated } = useSelector((state) => state.auth_slice);
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const districtName = selectedDistrict?.name || t("kpm_local_dc");

  const [selectedVariantIndex, setSelectedVariantIndex] = useState(initialVariantIndex);
  const [activeTab, setActiveTab] = useState("included");
  const [pincodeCheck, setPincodeCheck] = useState("");
  const [pincodeResult, setPincodeResult] = useState(null);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);

  if (!isOpen || !kit) return null;

  const variants = kit.variants || [];
  const currentVariant = variants[selectedVariantIndex] || variants[0] || {};

  const availableStock = liveStock[kit.id] !== undefined
    ? liveStock[kit.id]
    : (currentVariant.availableStock ?? 99);
  const inStock = availableStock > 0 && currentVariant.inStock !== false;

  const discountPercent = currentVariant.marketPrice && currentVariant.ourPrice
    ? Math.max(0, Math.round(((currentVariant.marketPrice - currentVariant.ourPrice) / currentVariant.marketPrice) * 100))
    : 0;

  const gstRate = Number(
    currentVariant.gstRate ??
    currentVariant.gst_rate ??
    kit?.gstRate ??
    kit?.gst_rate ??
    kit?.pricing?.gstRate ??
    kit?.pricing?.gst_rate ??
    13.8
  );
  const gstAmount = currentVariant.ourPrice
    ? currentVariant.ourPrice - Math.round(currentVariant.ourPrice / (1 + (gstRate / 100)))
    : 0;

  const [quantity, setQuantity] = useState(1);
  const [checkingStock, setCheckingStock] = useState(false);

  const handleAddToCart = () => {
    if (!isAuthenticated) {
      dispatch(setShowAuthDialog(true));
      return;
    }
    dispatch(addToCart({ id: kit.id, variantIndex: selectedVariantIndex, qty: quantity }));
    if (onClose) onClose();
  };

  const handleCheckPincode = async (e) => {
    if (e) e.preventDefault();
    if (!/^\d{6}$/.test(pincodeCheck.trim())) {
      setPincodeResult({
        available: false,
        message: t("kpm_err_pin"),
      });
      return;
    }

    setCheckingStock(true);
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL || "http://localhost:5000/api"}/india/v1/shop/check-warehouse-stock?pincode=${pincodeCheck}&kit_id=${kit.id}&quantity=${quantity}`,
        { withCredentials: true }
      );
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setPincodeResult({
          available: d.available,
          warehouse_name: d.warehouse_name,
          fulfillment_source: d.fulfillment_source,
          message: d.message || t("kpm_pin_avail_msg", { pin: pincodeCheck, days: d.estimated_delivery_days }),
        });
      } else {
        setPincodeResult({
          available: true,
          message: t("kpm_pin_del_fallback", { pin: pincodeCheck }),
        });
      }
    } catch (err) {
      setPincodeResult({
        available: true,
        message: t("kpm_pin_serv_fallback", { pin: pincodeCheck }),
      });
    } finally {
      setCheckingStock(false);
    }
  };

  // Extract included components
  const includedComponentsList = useMemo(() => {
    const list = [];
    if (kit.panel) {
      list.push({
        title: t("kpm_incl1_t"),
        desc: t("kpm_incl1_d", {
          count: kit.panel.panelCount || Math.ceil((kit.capacityKW * 1000) / (kit.panel.wattPerPanel || 550)),
          brand: kit.panel.brandName || "Tier-1",
          watt: kit.panel.wattPerPanel || 550,
          tech: kit.panel.technologyType || "Mono PERC / TopCon",
        }),
        icon: FaSolarPanel,
        warranty: t("kpm_incl1_w", { years: kit.panel.warrantyYears || 25 })
      });
    }
    if (kit.inverter) {
      list.push({
        title: t("kpm_incl2_t"),
        desc: t("kpm_incl2_d", {
          brand: kit.inverter.brandName || "Certified",
          cap: kit.inverter.capacityKW || kit.capacityKW,
          type: kit.inverter.type || "On-Grid",
          phase: kit.inverter.phase || "Single",
        }),
        icon: FaBolt,
        warranty: t("kpm_incl2_w", { years: kit.inverter.warrantyYears || 5 })
      });
    }
    list.push({
      title: t("kpm_incl3_t"),
      desc: t("kpm_incl3_d"),
      icon: FaWarehouse,
      warranty: t("kpm_incl3_w")
    });
    list.push({
      title: t("kpm_incl4_t"),
      desc: t("kpm_incl4_d"),
      icon: FiShield,
      warranty: t("kpm_incl4_w")
    });
    list.push({
      title: t("kpm_incl5_t"),
      desc: t("kpm_incl5_d"),
      icon: FiCheckCircle,
      warranty: t("kpm_incl5_w")
    });
    list.push({
      title: t("kpm_incl6_t"),
      desc: t("kpm_incl6_d"),
      icon: FiCheck,
      warranty: t("kpm_incl6_w")
    });
    return list;
  }, [kit, t]);

  // Extract manufacturer datasheets for Tab 5
  const modalDatasheetList = useMemo(() => {
    if (kit.datasheets && Array.isArray(kit.datasheets) && kit.datasheets.length > 0) {
      return kit.datasheets.map(d => ({
        id: d.id,
        name: d.productName,
        brand: d.brandName,
        type: d.componentType,
        datasheetUrl: d.datasheetUrl,
        specSummary: d.skuCode ? `Model / SKU: ${d.skuCode}` : "Manufacturer Component",
        icon: d.componentType?.toLowerCase().includes("panel") ? FaSolarPanel : d.componentType?.toLowerCase().includes("inverter") ? FaBolt : FaBoxOpen
      }));
    }

    const list = [];
    if (kit.panel) {
      list.push({
        id: "panel",
        name: `${kit.panel.brandName || "Tier-1"} ${kit.panel.wattPerPanel || 550}W Solar Panel`,
        brand: kit.panel.brandName || "Tier-1",
        type: "Solar Panel",
        datasheetUrl: kit.panel.datasheet || null,
        specSummary: `${kit.panel.technologyType || "Mono PERC / TopCon"} • ${kit.panel.wattPerPanel || 550}W`,
        icon: FaSolarPanel
      });
    }
    if (kit.inverter) {
      list.push({
        id: "inverter",
        name: `${kit.inverter.brandName || "Solar"} ${kit.inverter.capacityKW || kit.capacityKW}kW Inverter`,
        brand: kit.inverter.brandName || "Tier-1",
        type: "Solar Inverter",
        datasheetUrl: kit.inverter.datasheet || null,
        specSummary: `${kit.inverter.type || "On-Grid String"} (${kit.inverter.phase || "Single"} Phase)`,
        icon: FaBolt
      });
    }
    if (kit.includedComponents && Array.isArray(kit.includedComponents)) {
      kit.includedComponents.forEach((comp, idx) => {
        if (!comp) return;
        const isPanel = comp.actualType === "panel" || comp.name?.toLowerCase().includes("panel");
        const isInverter = comp.actualType === "inverter" || comp.name?.toLowerCase().includes("inverter");
        if ((isPanel && kit.panel) || (isInverter && kit.inverter)) return;

        list.push({
          id: comp.id || idx,
          name: comp.name || "Balance of System Component",
          brand: comp.brandName || "Standard",
          type: comp.actualType === "panel" ? "Solar Panel" : comp.actualType === "inverter" ? "Inverter" : (comp.technologyType || "BOS Equipment"),
          datasheetUrl: comp.datasheet || null,
          specSummary: comp.skuCode ? `SKU: ${comp.skuCode}` : "Hardware & Protection",
          icon: isPanel ? FaSolarPanel : isInverter ? FaBolt : FaBoxOpen
        });
      });
    }
    return list;
  }, [kit]);

  const faqs = [
    {
      q: t("kpm_faq1_q"),
      a: t("kpm_faq1_a")
    },
    {
      q: t("kpm_faq2_q"),
      a: t("kpm_faq2_a")
    },
    {
      q: t("kpm_faq3_q"),
      a: t("kpm_faq3_a")
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      {/* Dark backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative bg-surface rounded-3xl border border-border shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">

        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <span className="bg-primary text-white text-xs font-black px-2.5 py-1 rounded-full shadow-xs">
              {t("kpm_kw_sys", { kw: kit.capacityKW })}
            </span>
            <span className="text-xs font-bold text-text-secondary">
              {kit.brand ? `${kit.brand} • ` : ""}{t("kpm_comp_kit")}
            </span>
          </div>
          <IconButton
            variant="ghost"
            size="md"
            onClick={onClose}
            className="text-text-muted hover:text-text-primary rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
            aria-label={t("kpm_close_aria")}
          >
            <FiX size={20} />
          </IconButton>
        </div>

        {/* Modal Body Scrollable */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hover">

          {/* Top Section: Gallery + Purchase Column */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* Left: Product Image & Badges */}
            <div className="space-y-4">
              <div className="relative bg-gradient-to-tr from-slate-50 to-slate-100 dark:from-slate-800/40 dark:to-slate-900/60 rounded-2xl p-6 border border-border flex items-center justify-center h-64 sm:h-80 overflow-hidden">
                <img
                  src={resolveImageUrl(kit.govt_tender_image || kit.kitImage)}
                  alt={kit.kitName}
                  className="w-full h-full object-contain drop-shadow-md"
                />
                {discountPercent > 0 && (
                  <span className="absolute top-3 left-3 bg-secondary text-white text-xs font-black px-3 py-1 rounded-xl shadow-md">
                    {t("kpc_save_pct", { pct: discountPercent })}
                  </span>
                )}
                <div className="absolute bottom-3 right-3 flex items-center gap-1 bg-surface/90 backdrop-blur-xs text-text-primary px-2.5 py-1 rounded-lg text-xs font-semibold border border-border shadow-xs">
                  <FiMapPin className="text-primary" size={12} />
                  <span>{t("kpm_ships_to", { district: districtName })}</span>
                </div>
              </div>

              {/* Inclusions summary strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-border">
                  <FaSolarPanel className="text-primary mx-auto mb-1" size={16} />
                  <p className="font-bold text-text-primary">{t("kpm_watt_panels", { watt: kit.panel?.wattPerPanel || 550 })}</p>
                  <p className="text-[10px] text-text-muted">{t("kpm_tier1_mods")}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-border">
                  <FaBolt className="text-amber-500 mx-auto mb-1" size={16} />
                  <p className="font-bold text-text-primary">{t("kpm_kw_inv", { kw: kit.capacityKW })}</p>
                  <p className="text-[10px] text-text-muted">{kit.inverter?.type || "On-Grid"}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-border">
                  <FiAward className="text-emerald-500 mx-auto mb-1" size={16} />
                  <p className="font-bold text-text-primary">{t("kpm_yrs_war", { yrs: kit.warrantyYears || 25 })}</p>
                  <p className="text-[10px] text-text-muted">{t("kpm_full_assur")}</p>
                </div>
              </div>
            </div>

            {/* Right: Title, Pricing, Variant selection, Buy Actions */}
            <div className="space-y-4 flex flex-col justify-between">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-primary">
                  {kit.usageType || kit.category || t("kpm_res_sys_def")}
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-text-primary mt-1 leading-snug">
                  {kit.kitName}
                </h2>
                {kit.is_govt_tender && kit.govt_tender_tagline && (
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 italic mt-1 flex items-center gap-1.5">
                    <span>🏛️</span> {kit.govt_tender_tagline}
                  </p>
                )}
                <p className="text-xs text-text-secondary mt-2 leading-relaxed">
                  {kit.description || t("kpm_desc_def")}
                </p>
                {kit.is_govt_tender && kit.govt_tender_description && (
                  <div className="mt-3 p-3 rounded-xl bg-blue-50/80 dark:bg-slate-800/80 border border-blue-200 dark:border-blue-700/60 text-xs">
                    <p className="font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5 mb-1">
                      <span>🏛️</span> {t("kpm_tender_specs")}
                    </p>
                    <p className="text-text-secondary text-[11px] leading-relaxed">
                      {kit.govt_tender_description}
                    </p>
                  </div>
                )}

                {/* Price block */}
                <div className="mt-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-border">
                  <span className="text-[10px] text-text-muted uppercase font-bold tracking-wider block mb-0.5">
                    {t("kpm_wh_price_lbl")}
                  </span>
                  <div className="flex items-baseline gap-3">
                    <span className="text-2xl sm:text-3xl font-black text-text-primary">
                      ₹{currentVariant.ourPrice ? currentVariant.ourPrice.toLocaleString("en-IN") : "N/A"}
                    </span>
                    {currentVariant.marketPrice && currentVariant.marketPrice > currentVariant.ourPrice && (
                      <del className="text-sm text-text-muted font-medium">
                        ₹{currentVariant.marketPrice.toLocaleString("en-IN")}
                      </del>
                    )}
                  </div>
                  {gstAmount > 0 && (
                    <p className="text-xs text-emerald-600 font-semibold mt-1 flex items-center gap-1">
                      <FiCheckCircle size={13} />
                      {t("kpm_incl_gst_inv", { amt: gstAmount.toLocaleString("en-IN"), rate: gstRate })}
                    </p>
                  )}
                </div>

                {/* Variant Tier Picker */}
                {variants.length > 1 && (
                  <div className="mt-4">
                    <label className="block text-xs font-bold text-text-secondary uppercase mb-1.5">
                      {t("kpm_choose_tier")}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {variants.map((v, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedVariantIndex(idx)}
                          className={`p-2.5 rounded-xl border text-center transition-all ${selectedVariantIndex === idx
                            ? "bg-primary text-white border-primary shadow-md font-bold"
                            : "bg-surface hover:bg-slate-100 dark:hover:bg-slate-800 border-border text-text-secondary"
                            }`}
                        >
                          <p className="text-xs font-bold">{v.productTier}</p>
                          <p className={`text-[10px] ${selectedVariantIndex === idx ? "text-white/80" : "text-primary font-bold"}`}>
                            ₹{v.ourPrice ? v.ourPrice.toLocaleString("en-IN") : ""}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bulk Quantity Presets Selector (25, 50, 75, 100 Kits) */}
                <div className="mt-4 pt-3 border-t border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-text-primary dark:text-white">
                      {t("kpm_sel_qty")}
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQuantity(Math.max(1, quantity - 1))}
                        className="w-7 h-7 rounded-lg border border-border bg-surface-hover flex items-center justify-center font-bold text-sm"
                      >
                        -
                      </button>
                      <span className="font-mono font-black text-sm w-8 text-center">{quantity}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity(quantity + 1)}
                        className="w-7 h-7 rounded-lg border border-border bg-surface-hover flex items-center justify-center font-bold text-sm"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                    {[25, 50, 75, 100].map((qtyPreset) => (
                      <button
                        key={qtyPreset}
                        type="button"
                        onClick={() => setQuantity(qtyPreset)}
                        className={`py-1.5 px-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${quantity === qtyPreset
                          ? "bg-primary text-white shadow-sm"
                          : "bg-surface-hover hover:bg-border text-text-primary border border-border"
                          }`}
                      >
                        {t("kpm_qty_kits", { qty: qtyPreset })}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Delivery PIN Code & Warehouse Stock Checker */}
                <form onSubmit={handleCheckPincode} className="mt-4 space-y-1.5">
                  <label className="text-[11px] font-bold text-text-secondary block">
                    {t("kpm_chk_del_lbl")}
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <FiMapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                      <input
                        type="text"
                        maxLength={6}
                        placeholder={t("kpm_pin_ph")}
                        value={pincodeCheck}
                        onChange={(e) => setPincodeCheck(e.target.value.replace(/\D/g, ""))}
                        className="w-full pl-8 pr-3 py-2 text-xs bg-surface border border-border rounded-xl focus:outline-none focus:border-primary"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={checkingStock}
                      className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      {checkingStock ? t("kpm_checking") : t("kpm_check")}
                    </button>
                  </div>
                  {pincodeResult && (
                    <div className={`p-2.5 rounded-xl border text-xs font-medium mt-2 space-y-1 ${pincodeResult.available
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400"
                      }`}>
                      <p className="font-bold flex items-center gap-1">
                        {pincodeResult.available ? t("kpm_stk_avail") : t("kpm_stk_out")}
                        {pincodeResult.warehouse_name && ` — ${pincodeResult.warehouse_name}`}
                      </p>
                      <p className="text-[11px] opacity-90">{pincodeResult.message}</p>
                    </div>
                  )}
                </form>
              </div>

              {/* Add to Cart & Buy CTAs */}
              <div className="pt-4 border-t border-border flex flex-col sm:flex-row items-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  disabled={!inStock}
                  onClick={handleAddToCart}
                  leftIcon={<FiShoppingCart size={17} />}
                  className="flex-1 w-full font-bold py-3.5 px-4 rounded-xl shadow-md whitespace-nowrap justify-center"
                >
                  {inStock ? t("kpc_add_cart") : t("kpc_out_stock")}
                </Button>

                {onOpenExpertHelp && (
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={() => {
                      if (onClose) onClose();
                      onOpenExpertHelp(kit);
                    }}
                    leftIcon={<FiPhoneCall size={16} />}
                    className="flex-1 w-full font-bold py-3.5 px-4 rounded-xl shadow-xs whitespace-nowrap justify-center"
                  >
                    {t("kpm_req_quote")}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Tabbed In-Depth Sections */}
          <div className="border-t border-border pt-6">
            <div className="flex border-b border-border gap-2 overflow-x-auto scrollbar-none pb-1">
              {[
                { id: "included", label: t("kpm_tab_incl"), icon: FiCheckCircle },
                { id: "specs", label: t("kpm_tab_specs"), icon: FiFileText },
                { id: "generation", label: t("kpm_tab_gen"), icon: FaLeaf },
                { id: "faqs", label: t("kpm_tab_faqs"), icon: FiHelpCircle },
                { id: "datasheets", label: t("kpm_tab_ds"), icon: FiDownload },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl whitespace-nowrap transition-all cursor-pointer ${activeTab === tab.id
                      ? "bg-primary text-white shadow-xs"
                      : "text-text-secondary hover:text-text-primary hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                  >
                    <Icon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: What's Included */}
            {activeTab === "included" && (
              <div className="py-4 space-y-3">
                <p className="text-xs text-text-secondary mb-2">
                  {t("kpm_incl_intro")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {includedComponentsList.map((comp, idx) => {
                    const CompIcon = comp.icon;
                    return (
                      <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-border flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0 mt-0.5">
                          <CompIcon size={17} />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-text-primary">{comp.title}</h4>
                          <p className="text-[11px] text-text-secondary mt-0.5">{comp.desc}</p>
                          <span className="inline-block text-[10px] font-bold text-emerald-600 mt-1">
                            ✓ {comp.warranty}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 2: Technical Specifications */}
            {activeTab === "specs" && (
              <div className="py-4">
                <div className="rounded-2xl border border-border overflow-hidden divide-y divide-border text-xs">
                  <div className="grid grid-cols-2 p-3 bg-slate-50 dark:bg-slate-800/50 font-bold text-text-primary">
                    <span>{t("kpm_spec_attr")}</span>
                    <span>{t("kpm_spec_val")}</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_cap")}</span>
                    <span className="font-bold text-text-primary">{kit.capacityKW} kW DC</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_ptech")}</span>
                    <span className="font-bold text-text-primary">{kit.panel?.technologyType || "Mono PERC / TopCon Half-Cut"}</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_watt")}</span>
                    <span className="font-bold text-text-primary">{kit.panel?.wattPerPanel || 550} Watts</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_invtype")}</span>
                    <span className="font-bold text-text-primary">{kit.inverter?.type || "On-Grid String Inverter"} ({kit.inverter?.phase || "Single"} Phase)</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_inveff")}</span>
                    <span className="font-bold text-text-primary">{kit.inverter?.efficiencyPercent || "98.4"}%</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_roof")}</span>
                    <span className="font-bold text-text-primary">~{(kit.capacityKW * 80).toFixed(0)} to {(kit.capacityKW * 100).toFixed(0)} sq.ft</span>
                  </div>
                  <div className="grid grid-cols-2 p-3">
                    <span className="text-text-secondary">{t("kpm_spec_surge")}</span>
                    <span className="font-bold text-text-primary">{t("kpm_spec_surge_val")}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Estimated Generation & Impact */}
            {activeTab === "generation" && (
              <div className="py-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-2xl bg-primary-soft border border-primary/20 text-center">
                    <FiZap className="text-primary mx-auto mb-1" size={24} />
                    <p className="text-xs text-text-secondary">{t("kpm_gen_est")}</p>
                    <p className="text-lg font-black text-primary mt-1">
                      {t("kpm_gen_kwh_yr", { val: kit.generationEstimateKWhPerYear ? kit.generationEstimateKWhPerYear.toLocaleString("en-IN") : (kit.capacityKW * 1450).toLocaleString("en-IN") })}
                    </p>
                    <p className="text-[10px] text-text-muted mt-0.5">{t("kpm_gen_daily")}</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-secondary-soft border border-secondary/20 text-center">
                    <FiAward className="text-secondary mx-auto mb-1" size={24} />
                    <p className="text-xs text-text-secondary">{t("kpm_gen_sav")}</p>
                    <p className="text-lg font-black text-amber-700 mt-1">
                      {t("kpm_gen_yr_amt", { amt: ((kit.generationEstimateKWhPerYear || kit.capacityKW * 1450) * 8.5).toLocaleString("en-IN", { maximumFractionDigits: 0 }) })}
                    </p>
                    <p className="text-[10px] text-text-muted mt-0.5">{t("kpm_gen_tariff")}</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-500/20 text-center">
                    <FaLeaf className="text-emerald-500 mx-auto mb-1" size={24} />
                    <p className="text-xs text-text-secondary">{t("kpm_gen_co2")}</p>
                    <p className="text-lg font-black text-emerald-600 mt-1">
                      {t("kpm_gen_tons", { val: (kit.capacityKW * 1.2).toFixed(1) })}
                    </p>
                    <p className="text-[10px] text-text-muted mt-0.5">{t("kpm_gen_trees")}</p>
                  </div>
                </div>

                <p className="text-[11px] text-text-muted italic text-center">
                  {t("kpm_gen_note")}
                </p>
              </div>
            )}

            {/* Tab 4: FAQs */}
            {activeTab === "faqs" && (
              <div className="py-4 space-y-2">
                {faqs.map((faq, idx) => (
                  <div key={idx} className="rounded-xl border border-border overflow-hidden">
                    <button
                      onClick={() => setOpenFaqIndex(openFaqIndex === idx ? null : idx)}
                      className="w-full flex items-center justify-between p-3.5 text-left text-xs font-bold text-text-primary hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <span>{faq.q}</span>
                      {openFaqIndex === idx ? <FiChevronUp size={16} /> : <FiChevronDown size={16} />}
                    </button>
                    {openFaqIndex === idx && (
                      <div className="p-3.5 pt-0 text-xs text-text-secondary leading-relaxed bg-slate-50/50 dark:bg-slate-800/30">
                        {faq.a}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Tab 5: Technical Datasheets */}
            {activeTab === "datasheets" && (
              <div className="py-4 space-y-4 animate-in fade-in duration-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-border">
                  <p className="text-xs text-text-secondary">
                    {t("kpm_ds_intro")}
                  </p>
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 shrink-0">
                    {t("kpm_ds_almm")}
                  </span>
                </div>

                <div className="divide-y divide-border rounded-2xl border border-border overflow-hidden bg-surface">
                  {modalDatasheetList.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <FiFileText size={28} className="mx-auto text-text-muted opacity-40" />
                      <p className="text-xs text-text-muted">
                        {t("kpm_ds_empty")}
                      </p>
                    </div>
                  ) : (
                    modalDatasheetList.map((item, idx) => {
                      const CompIcon = item.icon || FiFileText;
                      return (
                        <div key={item.id || idx} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                          <div className="flex items-start gap-3.5">
                            <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0 mt-0.5">
                              <CompIcon size={18} />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-text-secondary border border-border">
                                  {item.type}
                                </span>
                                {item.brand && (
                                  <span className="text-[10px] font-bold text-text-primary">
                                    {item.brand}
                                  </span>
                                )}
                              </div>
                              <h5 className="text-xs sm:text-sm font-bold text-text-primary">
                                {item.name}
                              </h5>
                              <p className="text-[11px] text-text-secondary">
                                {item.specSummary || t("kpm_ds_cert_def")}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                            {item.datasheetUrl ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => window.open(item.datasheetUrl, "_blank")}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-slate-100 dark:hover:bg-slate-800 text-text-primary text-xs font-bold transition-all cursor-pointer shadow-xs"
                                  title={t("kpm_ds_view")}
                                >
                                  <FiExternalLink size={13} /> {t("kpm_ds_view")}
                                </button>
                                <a
                                  href={item.datasheetUrl}
                                  download={`${item.name.replace(/[^a-zA-Z0-9_-]/g, "_")}_Datasheet.pdf`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-xs"
                                  title={t("kpm_ds_download")}
                                >
                                  <FiDownload size={13} /> {t("kpm_ds_download")}
                                </a>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-text-muted text-[11px] font-medium border border-border">
                                {t("kpm_ds_on_req")}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
