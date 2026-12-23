import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiArrowLeft, FiArrowRight, FiCheck, FiCompass, FiHelpCircle, FiSlash, FiX } from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../i18n/LanguageContext";
import { useEpcTour } from "../context/EpcTourContext";
import {
  isAnyBlockingOverlayOpen,
  isElementObscured,
  isTargetCandidateVisible,
  MODAL_OPENED_EVENT,
} from "../utils/overlayGuard";

export function TourTriggerButton({ onClick, label, className = "", variant = "default" }) {
  const { t } = useLanguage();
  const resolvedLabel = label || t("guide_btn");
  const styles =
    variant === "banner"
      ? "bg-white/15 hover:bg-white/25 text-white border border-white/25"
      : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-300 dark:border-amber-700/60";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer shrink-0 ${styles} ${className}`}
      title={t("guide_btn_title")}
    >
      <FiHelpCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{resolvedLabel}</span>
    </button>
  );
}

/**
 * Reusable razor-sharp 4-panel spotlight walkthrough with exact dynamic arrow & callout card.
 * - Strictly obeys Priority 0 (Language Picker), blocking modal detection, and target occlusion checks.
 * - Renders below modals (`z-[900..904]`) so it can never visually punch over any modal/dialog.
 * - 100% translated via LanguageContext (`badgeKey`, `titleKey`, `bodyKey`, controls, counters).
 * - Uses EpcTourContext for 1st/2nd attempt cancel logic, global mute, and single-queue locking.
 */
export default function GuidedSpotlightTour({
  tourId,
  steps = [],
  open = false,
  onOpenChange,
  autoStart = true,
  delayMs = 1000,
  ready = true,
  nextTab = null,
  onEnsureDrawerOpen,
  onCloseDrawer,
}) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const {
    canAutoShowTour,
    getTourAttemptInfo,
    isBlockedByOverlay,
    isLanguagePickerOpen,
    requestTourStart,
    releaseTour,
    markTourCompleted,
    markTourDismissed,
    setGlobalMuted,
    manualReplayTourId,
    clearManualReplay,
  } = useEpcTour();

  const [internalOpen, setInternalOpen] = useState(false);
  const [activeSteps, setActiveSteps] = useState([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [targetHiddenByOverlay, setTargetHiddenByOverlay] = useState(false);
  const [viewport, setViewport] = useState({
    vw: typeof window !== "undefined" ? window.innerWidth : 1280,
    vh: typeof window !== "undefined" ? window.innerHeight : 720,
  });

  const isOpen = open || internalOpen;
  const isManualRef = useRef(false);
  const autoAttemptedRef = useRef(false);

  const attemptInfo = getTourAttemptInfo(tourId);

  const resolveVisibleSteps = useCallback(() => {
    if (typeof document === "undefined") return [];
    const visible = [];
    for (const step of steps) {
      if (!step?.selector) continue;
      // Include drawer-gated steps on mobile if caller can auto-open the drawer
      if (step.requiresDrawer && typeof onEnsureDrawerOpen === "function") {
        visible.push(step);
        continue;
      }
      const el = document.querySelector(step.selector);
      if (!el || !isTargetCandidateVisible(el)) continue;
      if (isElementObscured(el)) continue;
      visible.push(step);
    }
    return visible;
  }, [steps, onEnsureDrawerOpen]);

  const setTourVisible = useCallback(
    (next) => {
      setInternalOpen(next);
      if (typeof onOpenChange === "function") {
        onOpenChange(next);
      }
    },
    [onOpenChange]
  );

  /**
   * Close the tour cleanly.
   * outcome: 'completed' | 'dismissed' | 'pause' | 'mute_all'
   */
  const closeTour = useCallback(
    (outcome = "dismissed") => {
      if (outcome === "completed") {
        markTourCompleted(tourId);
      } else if (outcome === "dismissed") {
        markTourDismissed(tourId, { permanent: dontShowAgain });
      } else if (outcome === "mute_all") {
        setGlobalMuted(true);
      }
      // 'pause' leaves completion/dismiss counts untouched (used when a modal opens over the tour)
      releaseTour(tourId);
      setTourVisible(false);
      setStepIndex(0);
      setRect(null);
      setDontShowAgain(false);
      setTargetHiddenByOverlay(false);
      isManualRef.current = false;
      if (typeof onCloseDrawer === "function") {
        onCloseDrawer();
      }
    },
    [tourId, dontShowAgain, markTourCompleted, markTourDismissed, setGlobalMuted, releaseTour, setTourVisible, onCloseDrawer]
  );

  // Allow global replay trigger from Profile / Header settings
  useEffect(() => {
    if (manualReplayTourId !== tourId) return;
    clearManualReplay();
    if (isLanguagePickerOpen || isAnyBlockingOverlayOpen()) return;
    const visible = resolveVisibleSteps();
    if (visible.length === 0) return;
    isManualRef.current = true;
    requestTourStart(tourId, { isManual: true });
    setActiveSteps(visible);
    setStepIndex(0);
    setDontShowAgain(false);
    setTourVisible(true);
  }, [manualReplayTourId, tourId, clearManualReplay, isLanguagePickerOpen, resolveVisibleSteps, requestTourStart, setTourVisible]);

  // Manual open via controlled `open` prop (e.g., Guide button)
  useEffect(() => {
    if (!open) return;
    if (isLanguagePickerOpen || isAnyBlockingOverlayOpen()) {
      setTourVisible(false);
      return;
    }
    const visible = resolveVisibleSteps();
    if (visible.length === 0) {
      setTourVisible(false);
      return;
    }
    isManualRef.current = true;
    requestTourStart(tourId, { isManual: true });
    setActiveSteps(visible);
    setStepIndex(0);
    setDontShowAgain(false);
  }, [open, tourId, isLanguagePickerOpen, resolveVisibleSteps, requestTourStart, setTourVisible]);

  // Automatic first/second visit trigger — strictly obeys Language Picker & overlay priority
  useEffect(() => {
    if (!autoStart || !ready || isOpen || autoAttemptedRef.current) return;
    if (isLanguagePickerOpen || isBlockedByOverlay) return;
    if (!canAutoShowTour(tourId)) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      if (!canAutoShowTour(tourId)) return;
      const visible = resolveVisibleSteps();
      if (visible.length === 0) return;
      const acquired = requestTourStart(tourId, { isManual: false });
      if (!acquired) return;
      autoAttemptedRef.current = true;
      isManualRef.current = false;
      setActiveSteps(visible);
      setStepIndex(0);
      setDontShowAgain(false);
      setTourVisible(true);
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    autoStart,
    ready,
    isOpen,
    tourId,
    delayMs,
    isLanguagePickerOpen,
    isBlockedByOverlay,
    canAutoShowTour,
    resolveVisibleSteps,
    requestTourStart,
    setTourVisible,
  ]);

  // Immediately PAUSE (without marking dismissed/done) if ANY modal/language picker opens while tour is active
  useEffect(() => {
    if (!isOpen) return;
    if (isLanguagePickerOpen || isBlockedByOverlay) {
      closeTour("pause");
      autoAttemptedRef.current = false; // Allow clean re-evaluation once overlay closes
    }
  }, [isOpen, isLanguagePickerOpen, isBlockedByOverlay, closeTour]);

  useEffect(() => {
    if (!isOpen) return;
    const onModalOpened = () => {
      closeTour("pause");
      autoAttemptedRef.current = false;
    };
    window.addEventListener(MODAL_OPENED_EVENT, onModalOpened);
    return () => window.removeEventListener(MODAL_OPENED_EVENT, onModalOpened);
  }, [isOpen, closeTour]);

  const currentStep = useMemo(() => activeSteps[stepIndex] || null, [activeSteps, stepIndex]);

  // Ensure mobile drawer opens when step requires a sidebar item
  useEffect(() => {
    if (!isOpen || !currentStep) return;
    if (currentStep.requiresDrawer && typeof onEnsureDrawerOpen === "function") {
      onEnsureDrawerOpen();
    }
  }, [isOpen, currentStep, onEnsureDrawerOpen]);

  // Scroll target into view, measure bounding rect, and verify it is NOT obscured behind another layer
  useEffect(() => {
    if (!isOpen || !currentStep?.selector) {
      setRect(null);
      return;
    }

    const measure = () => {
      if (isLanguagePickerOpen || isAnyBlockingOverlayOpen()) {
        closeTour("pause");
        autoAttemptedRef.current = false;
        return;
      }
      const el = document.querySelector(currentStep.selector);
      if (!el || !isTargetCandidateVisible(el)) {
        setRect(null);
        setTargetHiddenByOverlay(false);
        return;
      }
      const obscured = isElementObscured(el);
      setTargetHiddenByOverlay(obscured);
      if (obscured) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setRect({
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      });
      setViewport({ vw: window.innerWidth, vh: window.innerHeight });
    };

    const targetEl = document.querySelector(currentStep.selector);
    if (targetEl) {
      try {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      } catch {
        targetEl.scrollIntoView();
      }
    }

    measure();
    const rafId = requestAnimationFrame(measure);
    const t1 = setTimeout(measure, 220);
    const t2 = setTimeout(measure, 500);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [isOpen, currentStep, isLanguagePickerOpen, closeTour]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        closeTour("dismissed");
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        if (stepIndex < activeSteps.length - 1) setStepIndex((i) => i + 1);
        else closeTour("completed");
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, stepIndex, activeSteps.length, closeTour]);

  // Never render while language picker or another blocking overlay is open, or if target is hidden behind something
  if (!isOpen || !currentStep || isLanguagePickerOpen || isBlockedByOverlay) return null;
  if (targetHiddenByOverlay && !currentStep.requiresDrawer) return null;

  const { vw, vh } = viewport;
  const pad = 6;
  const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);
  const spotTop = hasRect ? Math.max(0, rect.top - pad) : 0;
  const spotLeft = hasRect ? Math.max(0, rect.left - pad) : 0;
  const spotRight = hasRect ? Math.min(vw, rect.right + pad) : 0;
  const spotBottom = hasRect ? Math.min(vh, rect.bottom + pad) : 0;
  const spotWidth = Math.max(0, spotRight - spotLeft);
  const spotHeight = Math.max(0, spotBottom - spotTop);
  const centerX = spotLeft + spotWidth / 2;

  const cardWidth = Math.min(352, vw - 24);
  const cardLeft = Math.min(Math.max(12, centerX - cardWidth / 2), vw - cardWidth - 12);
  const estimatedCardHeight = 235;
  const spaceBelow = vh - spotBottom;
  const spaceAbove = spotTop;

  let placement = "bottom"; // 'bottom' | 'top' | 'floating'
  if (hasRect) {
    if (spaceBelow >= estimatedCardHeight + 40) placement = "bottom";
    else if (spaceAbove >= estimatedCardHeight + 40) placement = "top";
    else placement = "floating";
  } else {
    placement = "floating";
  }

  const arrowLeft = Math.min(Math.max(16, centerX - 15), vw - 46);
  const arrowTop = placement === "bottom" ? spotBottom + 4 : spotTop - 34;
  const cardTop =
    placement === "bottom"
      ? Math.min(vh - estimatedCardHeight - 12, spotBottom + 36)
      : placement === "top"
      ? Math.max(12, spotTop - estimatedCardHeight - 36)
      : undefined;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === activeSteps.length - 1;

  const badgeLabel = currentStep.badgeKey
    ? t(currentStep.badgeKey)
    : t("guide_step_of", { current: stepIndex + 1, total: activeSteps.length });
  const titleText = currentStep.titleKey ? t(currentStep.titleKey) : currentStep.title || "";
  const bodyText = currentStep.bodyKey ? t(currentStep.bodyKey) : currentStep.body || "";

  return createPortal(
    <div
      data-active-tour="true"
      role="dialog"
      aria-modal="true"
      aria-label={titleText}
      className="fixed inset-0 z-[900] pointer-events-none"
    >
      {/* 4-Panel Razor-Sharp Spotlight Cutout */}
      {hasRect ? (
        <>
          <div
            onClick={() => closeTour("dismissed")}
            style={{ top: 0, left: 0, width: "100%", height: `${spotTop}px` }}
            className="fixed bg-black/55 backdrop-blur-[2px] pointer-events-auto"
          />
          <div
            onClick={() => closeTour("dismissed")}
            style={{ top: `${spotBottom}px`, left: 0, width: "100%", bottom: 0 }}
            className="fixed bg-black/55 backdrop-blur-[2px] pointer-events-auto"
          />
          <div
            onClick={() => closeTour("dismissed")}
            style={{ top: `${spotTop}px`, left: 0, width: `${spotLeft}px`, height: `${spotHeight}px` }}
            className="fixed bg-black/55 backdrop-blur-[2px] pointer-events-auto"
          />
          <div
            onClick={() => closeTour("dismissed")}
            style={{ top: `${spotTop}px`, left: `${spotRight}px`, right: 0, height: `${spotHeight}px` }}
            className="fixed bg-black/55 backdrop-blur-[2px] pointer-events-auto"
          />
          {/* Glowing Amber Highlight Ring (passes clicks straight through) */}
          <div
            style={{
              top: `${spotTop}px`,
              left: `${spotLeft}px`,
              width: `${spotWidth}px`,
              height: `${spotHeight}px`,
            }}
            className="fixed z-[902] rounded-xl border-2 border-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.28),0_0_24px_rgba(251,191,36,0.45)] pointer-events-none transition-all duration-200"
          />
          {/* Directional Arrow */}
          {placement !== "floating" && (
            <div
              style={{ top: `${arrowTop}px`, left: `${arrowLeft}px` }}
              className="fixed z-[903] pointer-events-none text-amber-400 drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)] animate-bounce"
            >
              {placement === "bottom" ? (
                <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
                  <path d="M16 28V6" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
                  <path d="M8 14L16 5.5L24 14" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
                  <path d="M16 4V26" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
                  <path d="M8 18L16 26.5L24 18" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>
          )}
        </>
      ) : (
        <div
          onClick={() => closeTour("dismissed")}
          className="fixed inset-0 bg-black/55 backdrop-blur-[2px] pointer-events-auto"
        />
      )}

      {/* Callout Step Card */}
      <div
        style={
          placement === "floating"
            ? { bottom: "16px", left: "50%", transform: "translateX(-50%)", width: `${cardWidth}px` }
            : { top: `${cardTop}px`, left: `${cardLeft}px`, width: `${cardWidth}px` }
        }
        className="fixed z-[904] pointer-events-auto bg-surface border-2 border-amber-400 rounded-2xl shadow-2xl p-4 space-y-2.5 text-text-primary"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black uppercase tracking-wider">
              <FiCompass className="w-3 h-3" />
              {badgeLabel}
            </span>
            <span className="text-[10px] font-bold text-text-muted">
              {t("guide_step_of", { current: stepIndex + 1, total: activeSteps.length })}
            </span>
            {!isManualRef.current && (
              <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                • {t("guide_attempt_of", { current: attemptInfo.attemptNumber, max: attemptInfo.maxAttempts })}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => closeTour("dismissed")}
            className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover cursor-pointer shrink-0"
            aria-label={t("guide_close_aria")}
          >
            <FiX className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1">
          <h4 className="text-sm font-black text-text-primary leading-snug">{titleText}</h4>
          <p className="text-xs text-text-secondary leading-relaxed">{bodyText}</p>
        </div>

        {/* Optional Next Tab shortcut on final step */}
        {isLast && nextTab?.path && (
          <button
            type="button"
            onClick={() => {
              closeTour("completed");
              navigate(nextTab.path);
            }}
            className="w-full py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-extrabold transition cursor-pointer"
          >
            {nextTab.labelKey ? t(nextTab.labelKey) : nextTab.label}
          </button>
        )}

        {/* Dots + Controls */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
          <div className="flex items-center gap-1">
            {activeSteps.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex ? "w-4 bg-amber-500" : idx < stepIndex ? "w-1.5 bg-emerald-500" : "w-1.5 bg-border"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {isFirst ? (
              <button
                type="button"
                onClick={() => closeTour("dismissed")}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-text-secondary hover:bg-surface-hover cursor-pointer"
              >
                {t("guide_skip")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-bg hover:bg-surface-hover text-[11px] font-bold text-text-primary cursor-pointer"
              >
                <FiArrowLeft className="w-3 h-3" /> {t("guide_back")}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) closeTour("completed");
                else setStepIndex((i) => i + 1);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black cursor-pointer shadow-xs"
            >
              {isLast ? (
                <>
                  <FiCheck className="w-3 h-3" /> {t("guide_got_it")}
                </>
              ) : (
                <>
                  {t("guide_next")} <FiArrowRight className="w-3 h-3" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer opt-out controls */}
        <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-text-muted">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded border-border accent-amber-500 cursor-pointer"
            />
            <span>{t("guide_dont_show_again")}</span>
          </label>
          <button
            type="button"
            onClick={() => closeTour("mute_all")}
            className="inline-flex items-center gap-1 text-text-muted hover:text-rose-500 font-semibold cursor-pointer"
          >
            <FiSlash className="w-3 h-3" />
            <span>{t("guide_skip_all")}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
