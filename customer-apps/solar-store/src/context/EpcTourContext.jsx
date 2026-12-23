import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useLanguage } from "../i18n/LanguageContext";
import { isAnyBlockingOverlayOpen, MODAL_CLOSED_EVENT, MODAL_OPENED_EVENT } from "../utils/overlayGuard";

const STORAGE_PREFIX = "epc_guide_state_v1_";
const SESSION_PREFIX = "epc_guide_session_v1_";

const DEFAULT_STATE = {
  globalMuted: false,
  tours: {},
};

function readGuideState(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_STATE, tours: {} };
    const parsed = JSON.parse(raw);
    return {
      globalMuted: Boolean(parsed?.globalMuted),
      tours: parsed?.tours && typeof parsed.tours === "object" ? parsed.tours : {},
    };
  } catch {
    return { ...DEFAULT_STATE, tours: {} };
  }
}

function writeGuideState(storageKey, next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function readSessionDismissed(sessionKey) {
  try {
    const raw = sessionStorage.getItem(sessionKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeSessionDismissed(sessionKey, next) {
  try {
    sessionStorage.setItem(sessionKey, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

const EpcTourContext = createContext({
  guideState: DEFAULT_STATE,
  activeTourId: null,
  isBlockedByOverlay: false,
  isLanguagePickerOpen: false,
  requestTourStart: () => false,
  releaseTour: () => {},
  canAutoShowTour: () => false,
  getTourAttemptInfo: () => ({ dismissCount: 0, attemptNumber: 1, maxAttempts: 2 }),
  markTourCompleted: () => {},
  markTourDismissed: () => {},
  setGlobalMuted: () => {},
  resetAllGuides: () => {},
  manualReplayTourId: null,
  triggerManualReplay: () => {},
  clearManualReplay: () => {},
  registerOnboardingModalActive: () => {},
  hasActiveOnboardingModal: false,
});

/**
 * Global coordinator for all EPC guided tours & onboarding nudges.
 * Priority Order (strictly 1 popup at a time):
 *   0. FirstLoginLanguageModal (user MUST pick language first)
 *   1. Any open modal/dialog (`isAnyBlockingOverlayOpen()`)
 *   2. Board onboarding modals (Business Preferences / New Kit Alert)
 *   3. Welcome Shell tour (`welcome_shell`)
 *   4. Current tab first-visit tour
 *   5. Idle header nudges (`showWarehouseGuidePopup`, `showProfileOfferPopup`)
 */
export function EpcTourProvider({ children }) {
  const { user, isAuthenticated } = useSelector((state) => state.auth_slice || {});
  const { showFirstLoginPicker } = useLanguage();

  const uid = user?._id || user?.id || user?.account_id || "guest";
  const storageKey = `${STORAGE_PREFIX}${uid}`;
  const sessionKey = `${SESSION_PREFIX}${uid}`;

  const [guideState, setGuideState] = useState(() => readGuideState(storageKey));
  const [sessionDismissed, setSessionDismissed] = useState(() => readSessionDismissed(sessionKey));
  const [activeTourId, setActiveTourId] = useState(null);
  const [manualReplayTourId, setManualReplayTourId] = useState(null);
  const [isBlockedByOverlay, setIsBlockedByOverlay] = useState(false);
  const [onboardingModals, setOnboardingModals] = useState({});

  const activeTourRef = useRef(null);
  activeTourRef.current = activeTourId;

  // Reload state when user changes (login/logout/switch account)
  useEffect(() => {
    setGuideState(readGuideState(storageKey));
    setSessionDismissed(readSessionDismissed(sessionKey));
    setActiveTourId(null);
    setManualReplayTourId(null);
  }, [storageKey, sessionKey]);

  const checkOverlays = useCallback(() => {
    const blocked = Boolean(showFirstLoginPicker) || isAnyBlockingOverlayOpen();
    setIsBlockedByOverlay(blocked);
    return blocked;
  }, [showFirstLoginPicker]);

  // Monitor modal events and DOM mutations continuously
  useEffect(() => {
    checkOverlays();
    const onModalChange = () => {
      // Allow DOM to commit before re-evaluating
      requestAnimationFrame(() => checkOverlays());
      setTimeout(checkOverlays, 60);
    };

    window.addEventListener(MODAL_OPENED_EVENT, onModalChange);
    window.addEventListener(MODAL_CLOSED_EVENT, onModalChange);

    let observer = null;
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      let rafPending = false;
      observer = new MutationObserver(() => {
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          checkOverlays();
        });
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "role", "aria-modal", "data-modal"],
      });
    }

    return () => {
      window.removeEventListener(MODAL_OPENED_EVENT, onModalChange);
      window.removeEventListener(MODAL_CLOSED_EVENT, onModalChange);
      if (observer) observer.disconnect();
    };
  }, [checkOverlays]);

  const persistState = useCallback(
    (updater) => {
      setGuideState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        writeGuideState(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const persistSessionDismissed = useCallback(
    (updater) => {
      setSessionDismissed((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        writeSessionDismissed(sessionKey, next);
        return next;
      });
    },
    [sessionKey]
  );

  const hasActiveOnboardingModal = useMemo(
    () => Object.values(onboardingModals).some(Boolean),
    [onboardingModals]
  );

  const registerOnboardingModalActive = useCallback((id, isActive) => {
    setOnboardingModals((prev) => {
      if (Boolean(prev[id]) === Boolean(isActive)) return prev;
      return { ...prev, [id]: Boolean(isActive) };
    });
  }, []);

  const canAutoShowTour = useCallback(
    (tourId, { isManual = false, ignoreWelcomeCheck = false } = {}) => {
      if (!tourId) return false;
      if (isManual) {
        // Even manual replay should respect Priority 0 (Language Picker) and open blocking modals
        return !showFirstLoginPicker && !isAnyBlockingOverlayOpen();
      }

      // Priority 0: Language picker MUST finish first
      if (showFirstLoginPicker) return false;

      // Priority 1: Blocking modal/dialog open
      if (isAnyBlockingOverlayOpen()) return false;

      // Priority 2: Board onboarding modals open
      if (hasActiveOnboardingModal) return false;

      // Global mute check
      if (guideState.globalMuted) return false;

      // Another tour is already running
      if (activeTourRef.current && activeTourRef.current !== tourId) return false;

      // Check per-tour completion / permanent opt-out / max 2 attempts rule
      const entry = guideState.tours?.[tourId] || {};
      if (entry.completed || entry.permanentlyOff) return false;
      if ((entry.dismissCount || 0) >= 2) return false;

      // Same-session cooldown after 1st Cancel/Skip
      if (sessionDismissed?.[tourId]) return false;

      // Priority 3: If welcome_shell is eligible & not yet handled, let welcome_shell go first
      if (!ignoreWelcomeCheck && tourId !== "welcome_shell" && isAuthenticated) {
        const welcomeEntry = guideState.tours?.welcome_shell || {};
        const welcomeDone =
          welcomeEntry.completed ||
          welcomeEntry.permanentlyOff ||
          (welcomeEntry.dismissCount || 0) >= 2 ||
          Boolean(sessionDismissed?.welcome_shell);
        if (!welcomeDone && activeTourRef.current === "welcome_shell") {
          return false;
        }
      }

      return true;
    },
    [showFirstLoginPicker, hasActiveOnboardingModal, guideState, sessionDismissed, isAuthenticated]
  );

  const getTourAttemptInfo = useCallback(
    (tourId) => {
      const entry = guideState.tours?.[tourId] || {};
      const dismissCount = entry.dismissCount || 0;
      const maxAttempts = 2;
      return {
        dismissCount,
        attemptNumber: Math.min(maxAttempts, dismissCount + 1),
        maxAttempts,
        completed: Boolean(entry.completed),
        permanentlyOff: Boolean(entry.permanentlyOff) || dismissCount >= maxAttempts,
      };
    },
    [guideState]
  );

  const requestTourStart = useCallback(
    (tourId, { isManual = false } = {}) => {
      if (!tourId) return false;
      if (!isManual && !canAutoShowTour(tourId)) return false;
      if (activeTourRef.current && activeTourRef.current !== tourId) {
        if (!isManual) return false;
      }
      setActiveTourId(tourId);
      activeTourRef.current = tourId;
      return true;
    },
    [canAutoShowTour]
  );

  const releaseTour = useCallback((tourId) => {
    setActiveTourId((prev) => {
      if (!tourId || prev === tourId) {
        activeTourRef.current = null;
        return null;
      }
      return prev;
    });
  }, []);

  const markTourCompleted = useCallback(
    (tourId) => {
      if (!tourId) return;
      persistState((prev) => ({
        ...prev,
        tours: {
          ...prev.tours,
          [tourId]: {
            ...(prev.tours?.[tourId] || {}),
            completed: true,
            completedAt: Date.now(),
          },
        },
      }));
      // Also clear legacy key if any
      try {
        localStorage.setItem(`epc_tour_${tourId}_done_${uid}`, "1");
      } catch {}
    },
    [persistState, uid]
  );

  const markTourDismissed = useCallback(
    (tourId, { permanent = false } = {}) => {
      if (!tourId) return;
      persistState((prev) => {
        const current = prev.tours?.[tourId] || {};
        const nextCount = (current.dismissCount || 0) + 1;
        return {
          ...prev,
          tours: {
            ...prev.tours,
            [tourId]: {
              ...current,
              dismissCount: nextCount,
              permanentlyOff: Boolean(permanent) || nextCount >= 2,
              lastDismissedAt: Date.now(),
            },
          },
        };
      });
      persistSessionDismissed((prev) => ({ ...prev, [tourId]: true }));
    },
    [persistState, persistSessionDismissed]
  );

  const setGlobalMuted = useCallback(
    (muted) => {
      persistState((prev) => ({
        ...prev,
        globalMuted: Boolean(muted),
      }));
      if (muted) {
        setActiveTourId(null);
        activeTourRef.current = null;
      }
    },
    [persistState]
  );

  const resetAllGuides = useCallback(() => {
    persistState({
      globalMuted: false,
      tours: {},
    });
    persistSessionDismissed({});
    try {
      // Remove any legacy per-tour completion keys for this user
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("epc_tour_") && k.endsWith(`_${uid}`)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}
  }, [persistState, persistSessionDismissed, uid]);

  const triggerManualReplay = useCallback((tourId) => {
    setManualReplayTourId(tourId);
  }, []);

  const clearManualReplay = useCallback(() => {
    setManualReplayTourId(null);
  }, []);

  const value = useMemo(
    () => ({
      guideState,
      activeTourId,
      isBlockedByOverlay,
      isLanguagePickerOpen: Boolean(showFirstLoginPicker),
      requestTourStart,
      releaseTour,
      canAutoShowTour,
      getTourAttemptInfo,
      markTourCompleted,
      markTourDismissed,
      setGlobalMuted,
      resetAllGuides,
      manualReplayTourId,
      triggerManualReplay,
      clearManualReplay,
      registerOnboardingModalActive,
      hasActiveOnboardingModal,
    }),
    [
      guideState,
      activeTourId,
      isBlockedByOverlay,
      showFirstLoginPicker,
      requestTourStart,
      releaseTour,
      canAutoShowTour,
      getTourAttemptInfo,
      markTourCompleted,
      markTourDismissed,
      setGlobalMuted,
      resetAllGuides,
      manualReplayTourId,
      triggerManualReplay,
      clearManualReplay,
      registerOnboardingModalActive,
      hasActiveOnboardingModal,
    ]
  );

  return <EpcTourContext.Provider value={value}>{children}</EpcTourContext.Provider>;
}

export function useEpcTour() {
  return useContext(EpcTourContext);
}
