import { useMemo } from "react";
import { FiTag, FiClock, FiGift, FiArrowRight } from "react-icons/fi";
import { useLanguage } from "@/i18n/LanguageContext";

export default function CartCouponsPanel({
  activeOffers = [],
  cart = []
}) {
  const { t } = useLanguage();
  const cartKitIds = useMemo(
    () => new Set(cart.map((it) => String(it.kit_id || it.id || "")).filter(Boolean)),
    [cart]
  );
  const totalQty = useMemo(
    () => cart.reduce((sum, it) => sum + Number(it.qty || 1), 0),
    [cart]
  );

  const { personalCoupons, normalCoupons } = useMemo(() => {
    const eligible = (activeOffers || []).filter((o) => {
      if (!["coupon", "welcome_offer", "profile_completion_coupon", "welcome_coupon"].includes(o.offer_type)) return false;
      if (!o.coupon_code || o.already_used_by_me) return false;
      if (Array.isArray(o.products_applicable) && o.products_applicable.length > 0) {
        const allowed = new Set(o.products_applicable.map((id) => String(id._id || id)));
        const hasMatch = Array.from(cartKitIds).some((kid) => allowed.has(kid));
        if (!hasMatch) return false;
      }
      if (o.min_order_qty && totalQty < Number(o.min_order_qty)) {
        return false;
      }
      return true;
    });

    return {
      personalCoupons: eligible.filter((o) => o.is_personal_epc_offer || ["profile_completion_coupon", "welcome_coupon"].includes(o.offer_type)),
      normalCoupons: eligible.filter((o) => !o.is_personal_epc_offer && !["profile_completion_coupon", "welcome_coupon"].includes(o.offer_type))
    };
  }, [activeOffers, cartKitIds, totalQty]);

  if (cart.length === 0) return null;

  const renderCouponCard = (coupon, isPersonal) => {
    const savingsText =
      coupon.discount_type === "percent"
        ? `${coupon.discount_value}%`
        : `₹${Number(coupon.discount_value || 0).toLocaleString("en-IN")}`;

    return (
      <div
        key={coupon._id}
        className={`rounded-xl p-4 border transition-all ${
          isPersonal
            ? "bg-gradient-to-br from-amber-500/10 via-primary/5 to-surface border-2 border-amber-500 shadow-md ring-2 ring-amber-400/30"
            : "bg-surface border-border hover:border-primary/40"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            {isPersonal && !["profile_completion_coupon", "welcome_coupon"].includes(coupon.offer_type) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500 text-white animate-pulse">
                <FiGift size={10} /> {t("cpn_special_solarkits")}
              </span>
            )}
            {["profile_completion_coupon", "welcome_coupon"].includes(coupon.offer_type) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-600 text-white animate-pulse">
                <FiGift size={10} /> {t("cpn_profile_congrats")}
              </span>
            )}
            {coupon.offer_type === "welcome_offer" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-600 text-white">
                <FiGift size={10} /> {t("cpn_welcome_offer")}
              </span>
            )}
            <h4 className="font-bold text-sm text-text-primary">{coupon.offer_name}</h4>
          </div>
          <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-primary/10 text-primary border border-primary/20 shrink-0">
            {t("cpn_save_badge", { val: savingsText })}
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="px-2.5 py-1 rounded bg-surface-hover font-mono font-bold text-text-primary border border-dashed border-primary/40">
            {coupon.coupon_code}
          </span>
          {coupon.end_date && (
            <span className="text-text-muted flex items-center gap-1 text-[11px]">
              <FiClock size={11} />
              {t("cpn_valid_till", { date: new Date(coupon.end_date).toLocaleDateString() })}
            </span>
          )}
        </div>

        <div className="mt-3 p-2.5 rounded-lg bg-surface-hover/70 border border-border/70 text-[11px] text-text-secondary flex items-center gap-1.5">
          <FiArrowRight className="text-primary shrink-0" size={12} />
          <span>
            {isPersonal
              ? t("cpn_apply_personal", { code: coupon.coupon_code, savings: savingsText })
              : t("cpn_apply_normal", { code: coupon.coupon_code, savings: savingsText })}
          </span>
        </div>
      </div>
    );
  };

  return (
    <aside className="w-full lg:w-[370px] xl:w-[410px] shrink-0">
      <div className="bg-surface rounded-2xl border border-border shadow-sm p-4 sm:p-5 space-y-4 lg:sticky lg:top-24">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <div className={`p-2 rounded-lg ${personalCoupons.length > 0 ? "bg-amber-500 text-white animate-bounce" : "bg-primary/10 text-primary"}`}>
              <FiTag size={16} />
            </div>
            <div>
              <h3 className="font-bold text-sm text-text-primary">{t("cpn_panel_title")}</h3>
              <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                {t("cpn_one_per_kit_note")}
              </p>
              <p className="text-[11px] text-text-muted">
                {personalCoupons.length > 0
                  ? t("cpn_personal_sent_sub", { count: personalCoupons.length })
                  : t("cpn_default_sub")}
              </p>
            </div>
          </div>
          {(personalCoupons.length + normalCoupons.length) > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-primary text-white">
              {personalCoupons.length + normalCoupons.length}
            </span>
          )}
        </div>

        {personalCoupons.length === 0 && normalCoupons.length === 0 ? (
          <div className="py-6 text-center text-xs text-text-secondary bg-surface-hover/50 rounded-xl border border-dashed border-border">
            {t("cpn_empty")}
          </div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-0.5">
            {personalCoupons.map((c) => renderCouponCard(c, true))}
            {normalCoupons.map((c) => renderCouponCard(c, false))}
          </div>
        )}
      </div>
    </aside>
  );
}
