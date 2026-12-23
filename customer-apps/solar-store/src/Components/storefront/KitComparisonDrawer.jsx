import React, { useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  FiX,
  FiCheck,
  FiTrash2,
  FiShoppingCart,
  FiLayers,
  FiAlertCircle,
  FiFileText,
} from "react-icons/fi";
import { addToCart, setShowAuthDialog } from "@/features/slice";
import Button from "../Button";
import IconButton from "../IconButton";
import { useLanguage } from "@/i18n/LanguageContext";

export default function KitComparisonDrawer({
  comparedKits = [],
  isOpen,
  onClose,
  onRemoveKit,
  onClearAll,
}) {
  const { t } = useLanguage();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isAuthenticated } = useSelector((state) => state.auth_slice);
  // Track selected optional/extra-charge BOS item indices per column key
  const [selectedOptionalBos, setSelectedOptionalBos] = useState({});

  // Build comparison columns:
  // - If 1 kit is selected and it has multiple variants, compare all its variants side-by-side!
  // - Otherwise compare each selected kit (using its primary/selected variant).
  const comparisonColumns = useMemo(() => {
    if (!Array.isArray(comparedKits) || comparedKits.length === 0) return [];
    if (comparedKits.length === 1 && Array.isArray(comparedKits[0]?.variants) && comparedKits[0].variants.length > 0) {
      const parentKit = comparedKits[0];
      return parentKit.variants.slice(0, 4).map((variant, vIdx) => ({
        colKey: `${parentKit.id}-v-${variant.variantId || vIdx}`,
        kit: parentKit,
        variant,
        variantIndex: vIdx,
        isVariantMode: true,
      }));
    }
    return comparedKits.map((kit) => {
      const vIdx = Number(kit._selectedVariantIndex || 0);
      const variant = kit.variants?.[vIdx] || kit.variants?.[0] || {};
      return {
        colKey: `${kit.id}-v-${vIdx}`,
        kit,
        variant,
        variantIndex: vIdx,
        isVariantMode: false,
      };
    });
  }, [comparedKits]);

  const isSingleKitVariantMode =
    comparedKits.length === 1 && Array.isArray(comparedKits[0]?.variants) && comparedKits[0].variants.length > 0;

  if (!isOpen) return null;

  const toggleOptionalBos = (colKey, itemIdx) => {
    setSelectedOptionalBos((prev) => {
      const current = prev[colKey] || [];
      const exists = current.includes(itemIdx);
      return {
        ...prev,
        [colKey]: exists ? current.filter((i) => i !== itemIdx) : [...current, itemIdx],
      };
    });
  };

  const getOptionalBosExtra = (colKey, bosItems = []) => {
    const selectedIndices = selectedOptionalBos[colKey] || [];
    return selectedIndices.reduce((sum, idx) => {
      const item = bosItems[idx];
      return sum + Number(item?.price || 0);
    }, 0);
  };

  const getNormalizedBos = (kit, variant) => {
    if (Array.isArray(variant?.bosItems) && variant.bosItems.length > 0) {
      return variant.bosItems;
    }
    const fallback = kit?.BOSKit?.components || kit?.bosComponents || [];
    return fallback.map((b) =>
      typeof b === "string"
        ? { name: b, quantity: 1, description: "", chargeType: "included", price: 0, isAvailable: true }
        : {
            name: b.name || "BOS Component",
            quantity: b.quantity || 1,
            description: b.description || "",
            chargeType: b.chargeType || "included",
            price: Number(b.price || 0),
            isAvailable: b.isAvailable !== false,
          }
    );
  };

  const handleAddToCart = (col) => {
    if (!isAuthenticated) {
      dispatch(setShowAuthDialog(true));
      return;
    }
    dispatch(addToCart({ id: col.kit.id, variantIndex: col.variantIndex }));
  };

  const handleRequestQuote = (col) => {
    onClose?.();
    navigate("/dashboard/epc-quotations", {
      state: {
        kitId: col.kit.id,
        kitName: col.kit.kitName,
        variantName: col.variant?.productTier,
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative bg-surface rounded-2xl sm:rounded-3xl border border-border shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-border bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-sm shrink-0">
              <FiLayers size={16} />
            </div>
            <div>
              <h3 className="text-sm sm:text-lg font-black text-text-primary">
                {isSingleKitVariantMode
                  ? t("kcd_variant_title", { name: comparedKits[0].kitName, count: comparisonColumns.length })
                  : t("kcd_kit_title", { count: comparisonColumns.length })}
              </h3>
              <p className="text-[11px] sm:text-xs text-text-secondary">
                {isSingleKitVariantMode
                  ? t("kcd_variant_sub")
                  : t("kcd_kit_sub")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {comparedKits.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClearAll}
                className="text-text-muted hover:text-danger text-xs"
              >
                {t("kcd_clear_all")}
              </Button>
            )}
            <IconButton
              variant="ghost"
              size="md"
              onClick={onClose}
              className="text-text-muted hover:text-text-primary rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
              aria-label={t("kcd_close_aria")}
            >
              <FiX size={20} />
            </IconButton>
          </div>
        </div>

        {/* Comparison Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 scrollbar-hover">
          {comparisonColumns.length === 0 ? (
            <div className="p-10 sm:p-12 text-center">
              <FiLayers className="text-text-muted mx-auto mb-3 opacity-30" size={48} />
              <h4 className="text-base font-bold text-text-primary">{t("kcd_empty_title")}</h4>
              <p className="text-xs text-text-secondary mt-1 max-w-md mx-auto">
                {t("kcd_empty_desc")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <tbody>
                  {/* Overview & Pricing Header Row */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-extrabold text-text-secondary uppercase text-[10px] w-40 sm:w-48 shrink-0 bg-slate-50 dark:bg-slate-900/30 sticky left-0 z-10">
                      {t("kcd_col_variant_kit")}
                    </td>
                    {comparisonColumns.map((col) => {
                      const bosItems = getNormalizedBos(col.kit, col.variant);
                      const extraBos = getOptionalBosExtra(col.colKey, bosItems);
                      const basePrice = Number(col.variant?.ourPrice || 0);
                      const finalPrice = basePrice + extraBos;
                      const marketPrice = Number(col.variant?.marketPrice || 0);

                      return (
                        <td key={col.colKey} className="p-3.5 min-w-[220px] max-w-[260px] align-top">
                          <div className="space-y-2 relative">
                            {!isSingleKitVariantMode && (
                              <button
                                onClick={() => onRemoveKit(col.kit.id)}
                                className="absolute -top-1 right-0 text-text-muted hover:text-danger p-1 cursor-pointer"
                                title={t("kcd_remove_title")}
                              >
                                <FiTrash2 size={13} />
                              </button>
                            )}
                            <div className="h-24 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2 border border-border flex items-center justify-center overflow-hidden">
                              {col.kit.kitImage ? (
                                <img
                                  src={col.kit.kitImage}
                                  alt={col.kit.kitName}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <FiLayers size={28} className="text-text-muted opacity-40" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-black text-white"
                                style={{ backgroundColor: col.variant?.tierColor || "#2f4cbd" }}
                              >
                                {col.variant?.productTier || t("kcd_standard_tier")}
                              </span>
                              {col.variant?.variantCode && (
                                <span className="text-[10px] font-mono text-text-muted">
                                  {col.variant.variantCode}
                                </span>
                              )}
                            </div>
                            <h4 className="font-bold text-text-primary line-clamp-2 leading-snug">
                              {col.kit.kitName}
                            </h4>
                            <div>
                              {col.variant?.priceMissingForCluster ? (
                                <p className="text-xs font-bold text-danger">
                                  {t("kcd_price_missing")}
                                </p>
                              ) : (
                                <>
                                  <p className="text-base font-black text-text-primary">
                                    {finalPrice > 0 ? `₹${finalPrice.toLocaleString("en-IN")}` : t("kcd_request_quote")}
                                  </p>
                                  {marketPrice > basePrice && (
                                    <p className="text-[11px] text-text-muted line-through">
                                      ₹{marketPrice.toLocaleString("en-IN")}
                                    </p>
                                  )}
                                  {extraBos > 0 && (
                                    <p className="text-[10px] font-semibold text-amber-600">
                                      {t("kcd_extra_bos_note", { amt: extraBos.toLocaleString("en-IN") })}
                                    </p>
                                  )}
                                </>
                              )}
                            </div>
                            <div className="flex flex-col gap-1.5 pt-1">
                              <Button
                                variant="primary"
                                size="sm"
                                fullWidth
                                disabled={col.variant?.inStock === false || col.variant?.priceMissingForCluster}
                                onClick={() => handleAddToCart(col)}
                                leftIcon={<FiShoppingCart size={13} />}
                                className="font-bold rounded-lg shadow-xs"
                              >
                                {col.variant?.priceMissingForCluster
                                  ? t("kcd_unavail_cluster")
                                  : col.variant?.inStock === false
                                    ? t("kcd_out_of_stock")
                                    : t("kcd_add_to_cart")}
                              </Button>
                              <button
                                type="button"
                                onClick={() => handleRequestQuote(col)}
                                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border border-border text-[11px] font-bold text-text-secondary hover:text-primary hover:border-primary transition cursor-pointer"
                              >
                                <FiFileText size={12} /> {t("kcd_request_quotation")}
                              </button>
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>

                  {/* Kit Capacity */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0">
                      {t("kcd_col_capacity")}
                    </td>
                    {comparisonColumns.map((col) => (
                      <td key={col.colKey} className="p-3.5 font-extrabold text-primary text-sm">
                        {col.variant?.capacityKw || col.kit.capacityKW || t("kcd_custom_kw")} kW
                      </td>
                    ))}
                  </tr>

                  {/* BOS Group & Included BOS Items */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0 align-top">
                      {t("kcd_col_bos_included")}
                    </td>
                    {comparisonColumns.map((col) => {
                      const bosItems = getNormalizedBos(col.kit, col.variant);
                      const included = bosItems.filter((b) => b.chargeType === "included");
                      return (
                        <td key={col.colKey} className="p-3.5 text-text-secondary align-top">
                          {col.variant?.bosGroupName && (
                            <p className="font-extrabold text-text-primary text-[11px] mb-1.5">
                              {t("kcd_bos_group_prefix", { group: col.variant.bosGroupName })}
                            </p>
                          )}
                          {included.length > 0 ? (
                            <ul className="space-y-1 text-[11px]">
                              {included.map((item, idx) => (
                                <li key={idx} className="flex items-start gap-1.5">
                                  <FiCheck className="text-emerald-500 mt-0.5 shrink-0" />
                                  <span>
                                    <strong>{item.quantity}x</strong> {item.name}
                                    {item.description ? ` — ${item.description}` : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-[11px] text-text-muted">{t("kcd_standard_bos")}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Optional / Extra Charge BOS Components */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0 align-top">
                      {t("kcd_col_extra_bos")}
                    </td>
                    {comparisonColumns.map((col) => {
                      const bosItems = getNormalizedBos(col.kit, col.variant);
                      const optionalItems = bosItems
                        .map((item, idx) => ({ item, idx }))
                        .filter(({ item }) => item.chargeType !== "included");
                      const selectedIndices = selectedOptionalBos[col.colKey] || [];
                      return (
                        <td key={col.colKey} className="p-3.5 text-text-secondary align-top">
                          {optionalItems.length > 0 ? (
                            <div className="space-y-1.5">
                              {optionalItems.map(({ item, idx }) => {
                                const checked = selectedIndices.includes(idx);
                                return (
                                  <label
                                    key={idx}
                                    className="flex items-start gap-1.5 text-[11px] p-1.5 rounded-lg bg-surface-hover/50 border border-border cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={!item.isAvailable}
                                      onChange={() => toggleOptionalBos(col.colKey, idx)}
                                      className="mt-0.5 accent-primary"
                                    />
                                    <div className="flex-1">
                                      <span className="font-semibold text-text-primary">
                                        {item.quantity}x {item.name}
                                      </span>
                                      <span className="ml-1 font-bold text-amber-600">
                                        (+₹{Number(item.price || 0).toLocaleString("en-IN")})
                                      </span>
                                      {!item.isAvailable && (
                                        <span className="block text-[10px] text-danger">{t("kcd_currently_unavail")}</span>
                                      )}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-[11px] text-text-muted">{t("kcd_no_optional_bos")}</span>
                          )}
                          {Array.isArray(col.variant?.bosExclusions) && col.variant.bosExclusions.length > 0 && (
                            <div className="mt-2 text-[10px] text-amber-700 dark:text-amber-400 flex items-start gap-1">
                              <FiAlertCircle className="mt-0.5 shrink-0" />
                              <span>{t("kcd_exclusions_prefix", { list: col.variant.bosExclusions.join(", ") })}</span>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Variant Benefits / Extra Features */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0 align-top">
                      {t("kcd_col_benefits")}
                    </td>
                    {comparisonColumns.map((col) => (
                      <td key={col.colKey} className="p-3.5 text-text-secondary align-top">
                        {Array.isArray(col.variant?.tierBenefits) && col.variant.tierBenefits.length > 0 ? (
                          <ul className="space-y-1 text-[11px]">
                            {col.variant.tierBenefits.map((b, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <FiCheck className="text-primary mt-0.5 shrink-0" />
                                <span>{b}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-[11px] text-text-muted">{t("kcd_base_kit_config")}</span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Warranty */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0">
                      {t("kcd_col_warranty")}
                    </td>
                    {comparisonColumns.map((col) => (
                      <td key={col.colKey} className="p-3.5 font-bold text-emerald-600">
                        {col.variant?.warranty || (col.kit.warrantyYears ? t("kcd_perf_warranty", { years: col.kit.warrantyYears }) : t("kcd_std_warranty"))}
                      </td>
                    ))}
                  </tr>

                  {/* Availability */}
                  <tr className="border-b border-border">
                    <td className="p-3.5 font-bold text-text-secondary bg-slate-50 dark:bg-slate-900/30 sticky left-0">
                      {t("kcd_col_availability")}
                    </td>
                    {comparisonColumns.map((col) => (
                      <td key={col.colKey} className="p-3.5">
                        {col.variant?.inStock === false ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700">
                            {t("kcd_out_of_stock")}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                            {t("kcd_in_stock", { qty: col.variant?.availableStock ?? t("kcd_ready") })}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
