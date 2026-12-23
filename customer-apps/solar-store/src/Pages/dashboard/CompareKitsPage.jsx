import { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { FiLayers, FiPlus, FiX, FiShoppingBag, FiArrowLeft, FiCheck } from "react-icons/fi";
import Seo from "../../Components/Seo";
import { useLanguage } from "../../i18n/LanguageContext";

export default function CompareKitsPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { availableKits = [], loading } = useSelector((state) => state.solar_slice || {});
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState("");

  const kits = useMemo(() => (Array.isArray(availableKits) ? availableKits : []), [availableKits]);

  const effectiveSelected = useMemo(() => {
    if (selectedIds.length > 0) {
      return selectedIds
        .map((id) => kits.find((k) => String(k._id || k.id) === String(id)))
        .filter(Boolean);
    }
    return kits.slice(0, Math.min(3, kits.length));
  }, [selectedIds, kits]);

  const toggleKit = (kitId) => {
    const sid = String(kitId);
    setSelectedIds((prev) => {
      const base = prev.length > 0 ? prev : effectiveSelected.map((k) => String(k._id || k.id));
      if (base.includes(sid)) return base.filter((id) => id !== sid);
      if (base.length >= 4) return [...base.slice(1), sid];
      return [...base, sid];
    });
  };

  const filteredPicker = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? kits.filter((k) => String(k.name || "").toLowerCase().includes(q)) : kits;
  }, [kits, search]);

  const formatINR = (val) =>
    Number(val || 0) > 0 ? `₹${Math.round(Number(val)).toLocaleString("en-IN")}` : t("cmp_request_quote");

  return (
    <div className="space-y-6 pb-16">
      <Seo
        title="Compare Solar Kits Side-by-Side | SolarKits"
        description="Compare pre-engineered On-Grid, Off-Grid, and Hybrid solar kits side-by-side by kW capacity, pricing, MOQ, and specifications."
        path="/compare"
      />
      <div className="flex flex-wrap items-center justify-between gap-4 bg-surface border border-border rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-black text-text-primary flex items-center gap-2.5">
            <FiLayers className="text-primary" /> {t("cmp_title")}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t("cmp_subtitle")}
          </p>
        </div>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90 cursor-pointer"
        >
          <FiArrowLeft /> {t("cmp_back_store")}
        </Link>
      </div>

      {/* Kit Picker */}
      <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            {t("cmp_select_count", { count: effectiveSelected.length })}
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("cmp_search_placeholder")}
            className="px-3 py-1.5 rounded-xl border border-border bg-surface-hover text-xs text-text-primary outline-none w-full sm:w-64"
          />
        </div>
        <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
          {filteredPicker.map((k) => {
            const kid = String(k._id || k.id);
            const active = effectiveSelected.some((s) => String(s._id || s.id) === kid);
            return (
              <button
                key={kid}
                type="button"
                onClick={() => toggleKit(kid)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${active
                    ? "bg-primary text-white border-primary"
                    : "bg-surface-hover text-text-primary border-border hover:border-primary/50"
                  }`}
              >
                {active ? <FiCheck /> : <FiPlus />}
                <span>{k.name}</span>
              </button>
            );
          })}
          {!loading && filteredPicker.length === 0 && (
            <span className="text-xs text-text-muted py-2">{t("cmp_no_kits")}</span>
          )}
        </div>
      </div>

      {/* Comparison Matrix */}
      {effectiveSelected.length > 0 ? (
        <div className="bg-surface border border-border rounded-2xl overflow-x-auto shadow-sm">
          <table className="w-full text-xs text-left">
            <thead className="bg-surface-hover border-b border-border">
              <tr>
                <th className="p-4 text-text-secondary uppercase text-[11px] w-44">{t("cmp_col_spec")}</th>
                {effectiveSelected.map((kit) => {
                  const kid = String(kit._id || kit.id);
                  return (
                    <th key={kid} className="p-4 min-w-[200px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-black text-sm text-text-primary">{kit.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleKit(kid)}
                          className="p-1 rounded-lg hover:bg-danger-soft text-text-muted hover:text-danger cursor-pointer"
                          title={t("kc_compare_remove_title")}
                        >
                          <FiX />
                        </button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_capacity")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4 font-bold text-text-primary">
                    {k.capacity ? `${k.capacity} kW` : t("cmp_custom")}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_system_type")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4 text-text-primary">
                    {k.system_type || k.type_name || "On-Grid / Solar"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_category")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4 text-text-primary">
                    {k.category_name || k.project_category_name || "Solar Kit"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_price")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4 font-black text-primary text-sm">
                    {formatINR(k.selling_price || k.selling_price_cached || k.our_price)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_moq")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4 text-text-primary">
                    {(k.order_quantities && k.order_quantities[0]) || k.moq || t("cmp_as_configured")}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_trial")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4">
                    {k.allow_trial_kit ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold text-[11px]">{t("cmp_yes")}</span>
                    ) : (
                      <span className="text-text-muted">{t("cmp_no")}</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-bold text-text-secondary">{t("cmp_row_action")}</td>
                {effectiveSelected.map((k) => (
                  <td key={String(k._id || k.id)} className="p-4">
                    <button
                      type="button"
                      onClick={() => navigate("/shop")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-white font-bold text-xs hover:opacity-90 cursor-pointer"
                    >
                      <FiShoppingBag /> {t("cmp_view_store")}
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-2xl p-10 text-center text-xs text-text-secondary">
          {loading ? t("cmp_loading") : t("cmp_empty_prompt")}
        </div>
      )}
    </div>
  );
}