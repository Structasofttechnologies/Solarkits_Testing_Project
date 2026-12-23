import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiCheckCircle,
  FiShoppingCart,
  FiArrowRight,
  FiX,
  FiPackage,
} from "react-icons/fi";
import {
  closeCartPopup,
  selectCartPopup,
  selectCartTotalItems,
  selectBulkCartTotalItems,
} from "@/features/slice";
import { useLanguage } from "@/i18n/LanguageContext";

const MotionDiv = motion.div;
const AUTO_DISMISS_MS = 4000;

const isImageUrl = (val) =>
  typeof val === "string" &&
  (val.startsWith("http") || val.startsWith("/") || val.startsWith("data:"));

export default function AddToCartPopup() {
  const { t } = useLanguage();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const cartPopup = useSelector(selectCartPopup);
  const totalCartItems = useSelector(selectCartTotalItems);
  const totalBulkItems = useSelector(selectBulkCartTotalItems);
  const [imgError, setImgError] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const isOpen = Boolean(cartPopup?.isOpen && cartPopup?.item);
  const item = cartPopup?.item;
  const isBulk = Boolean(item?.isBulk);
  const activeCartCount = isBulk ? totalBulkItems : totalCartItems;
  const cartRoute = cartPopup?.cartRoute || "/cart";

  useEffect(() => {
    setImgError(false);
    setIsHovered(false);
  }, [cartPopup?.timestamp]);

  // Auto-dismiss after 4 seconds (pauses on hover)
  useEffect(() => {
    if (!isOpen || isHovered) return undefined;
    const timer = setTimeout(() => {
      dispatch(closeCartPopup());
    }, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [isOpen, isHovered, cartPopup?.timestamp, dispatch]);

  // Close popup on ESC
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        dispatch(closeCartPopup());
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, dispatch]);

  // Close popup when navigating to cart or checkout
  useEffect(() => {
    if (
      isOpen &&
      (location.pathname === "/cart" ||
        location.pathname === "/checkout" ||
        location.pathname === "/request-order")
    ) {
      dispatch(closeCartPopup());
    }
  }, [location.pathname, isOpen, dispatch]);

  const handleClose = () => {
    dispatch(closeCartPopup());
  };

  const handleViewCart = () => {
    dispatch(closeCartPopup());
    navigate(cartRoute);
  };

  const showRealImage = isImageUrl(item?.image) && !imgError;

  const popupContent = (
    <div className="fixed top-20 right-4 z-[1200] pointer-events-none">
      <AnimatePresence>
        {isOpen && (
          <MotionDiv
            key={cartPopup.timestamp}
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            role="status"
            aria-live="polite"
            className="pointer-events-auto w-[310px] sm:w-[340px] max-w-[calc(100vw-2rem)] bg-surface border border-emerald-500/30 rounded-xl shadow-xl overflow-hidden"
          >
            {/* Compact Header Strip */}
            <div className="flex items-center justify-between px-3.5 py-2 bg-emerald-600 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <FiCheckCircle size={15} className="shrink-0" />
                <span className="text-xs font-bold tracking-wide truncate">
                  {item.isTrial
                    ? t("atc_trial_added")
                    : isBulk
                      ? t("atc_bulk_added")
                      : t("atc_product_added")}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="w-6 h-6 -mr-1 rounded-full flex items-center justify-center hover:bg-white/20 transition-colors cursor-pointer shrink-0"
                aria-label={t("header_wh_close_aria")}
              >
                <FiX size={14} />
              </button>
            </div>

            {/* Compact Product Info */}
            <div className="p-3 flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg overflow-hidden bg-primary/10 border border-border flex items-center justify-center shrink-0">
                {showRealImage ? (
                  <img
                    src={item.image}
                    alt={item.name}
                    onError={() => setImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <FiPackage size={18} className="text-primary dark:text-info" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-text-primary truncate">
                  {item.name}
                </p>
                <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-text-secondary">
                  <span>
                    {t("atc_qty_label")} <strong className="text-text-primary">{item.qtyAdded}</strong>
                    {item.productTier ? ` · ${item.productTier}` : ""}
                  </span>
                  {Number(item.lineTotal) > 0 && (
                    <span className="font-bold text-primary dark:text-info shrink-0">
                      ₹{Number(item.lineTotal).toLocaleString("en-IN")}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Compact Footer */}
            <div className="px-3 py-2 bg-surface-hover/50 border-t border-border flex items-center justify-between">
              <span className="text-[11px] text-text-secondary flex items-center gap-1.5 font-medium">
                <FiShoppingCart size={12} className="text-primary dark:text-info" />
                {t("atc_cart_label")} <strong className="text-text-primary">{activeCartCount}</strong>{" "}
                {activeCartCount === 1 ? t("atc_item_one") : t("atc_item_other")}
              </span>
              <button
                type="button"
                onClick={handleViewCart}
                className="text-xs font-bold text-primary dark:text-info hover:underline flex items-center gap-1 cursor-pointer"
              >
                {t("atc_view_cart")} <FiArrowRight size={12} />
              </button>
            </div>
          </MotionDiv>
        )}
      </AnimatePresence>
    </div>
  );

  if (typeof document === "undefined") return popupContent;
  return createPortal(popupContent, document.body);
}
