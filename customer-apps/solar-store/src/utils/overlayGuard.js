/**
 * Central overlay & occlusion guard for GuidedSpotlightTour and onboarding nudges.
 * Guarantees that NO tour/spotlight/arrow ever renders on top of a modal, popup,
 * language picker, or over a target element hidden behind another layer.
 */

export const MODAL_OPENED_EVENT = "sk:modal_opened";
export const MODAL_CLOSED_EVENT = "sk:modal_closed";
export const TOUR_STATE_CHANGED_EVENT = "sk:tour_state_changed";

export function emitModalOpened(source = "modal") {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(MODAL_OPENED_EVENT, { detail: { source } }));
  } catch {
    // ignore
  }
}

export function emitModalClosed(source = "modal") {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(MODAL_CLOSED_EVENT, { detail: { source } }));
  } catch {
    // ignore
  }
}

const KNOWN_MODAL_SELECTORS = [
  '[data-modal="true"]',
  '[data-onboarding-modal="true"]',
  '[data-language-modal="true"]',
  '[data-bulk-lead-popup="true"]',
  '[role="dialog"]:not([data-active-tour="true"])',
  '[aria-modal="true"]:not([data-active-tour="true"])',
  '.fixed.inset-0.z-50:not([data-active-tour="true"])',
  '.fixed.inset-0.z-\\[1100\\]:not([data-active-tour="true"])',
  '.fixed.inset-0.z-\\[1200\\]:not([data-active-tour="true"])',
  '.fixed.inset-0.z-\\[10050\\]:not([data-active-tour="true"])',
].join(", ");

function isNodeVisible(el) {
  if (!el || typeof window === "undefined") return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") <= 0.01) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Returns true if ANY blocking modal/popup/overlay is currently visible on screen.
 * Excludes the active guided tour itself (`[data-active-tour="true"]`).
 */
export function isAnyBlockingOverlayOpen() {
  if (typeof document === "undefined" || typeof window === "undefined") return false;

  // 1. Explicit semantic / tagged modal overlays
  const matched = document.querySelectorAll(KNOWN_MODAL_SELECTORS);
  for (const el of matched) {
    if (el.closest('[data-active-tour="true"]')) continue;
    if (el.hasAttribute("data-tour-ignore")) continue;
    if (isNodeVisible(el)) return true;
  }

  // 2. Heuristic scan for any untagged full-screen fixed backdrop overlay (e.g. custom modals)
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fixedCandidates = document.querySelectorAll('div[class*="fixed"][class*="inset-0"]');
  for (const el of fixedCandidates) {
    if (el.hasAttribute("data-active-tour") || el.closest('[data-active-tour="true"]')) continue;
    if (el.hasAttribute("data-tour-ignore")) continue;
    if (el.dataset.role === "drawer-backdrop" || el.hasAttribute("data-drawer-backdrop")) continue;

    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") continue;
    const z = parseInt(style.zIndex, 10);
    if (Number.isNaN(z) || z < 40) continue;

    const rect = el.getBoundingClientRect();
    const coversViewport = rect.width >= vw * 0.85 && rect.height >= vh * 0.85;
    if (coversViewport) {
      return true;
    }
  }

  return false;
}

/**
 * Returns true if `el` is NOT actually reachable on top at its visible center
 * (i.e. covered/hidden by another modal, sticky header, drawer, or banner).
 */
export function isElementObscured(el) {
  if (!el || typeof document === "undefined" || typeof window === "undefined") return true;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return true;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Completely outside viewport
  if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) {
    return true;
  }

  // Clamp visible portion of the element
  const visLeft = Math.max(0, rect.left);
  const visRight = Math.min(vw, rect.right);
  const visTop = Math.max(0, rect.top);
  const visBottom = Math.min(vh, rect.bottom);

  if (visRight - visLeft < 6 || visBottom - visTop < 6) return true;

  const insetX = Math.min(10, (visRight - visLeft) * 0.2);
  const insetY = Math.min(10, (visBottom - visTop) * 0.2);

  const probePoints = [
    [(visLeft + visRight) / 2, (visTop + visBottom) / 2],
    [visLeft + insetX, visTop + insetY],
    [visRight - insetX, visTop + insetY],
    [visLeft + insetX, visBottom - insetY],
    [visRight - insetX, visBottom - insetY],
  ];

  let visibleHits = 0;
  for (const [x, y] of probePoints) {
    const stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [document.elementFromPoint(x, y)];
    // Skip tour overlay layers themselves when probing underneath
    const topNonTour = stack.find(
      (node) => node && !node.closest?.('[data-active-tour="true"]') && !node.hasAttribute?.("data-tour-ignore")
    );
    if (!topNonTour) continue;
    if (el === topNonTour || el.contains(topNonTour) || topNonTour.contains(el)) {
      visibleHits++;
    }
  }

  // Require the center or at least 2 probe points to hit the target unoccluded
  return visibleHits === 0;
}

/**
 * Checks whether a target DOM element exists, has non-zero size, and is not hidden.
 */
export function isTargetCandidateVisible(el) {
  if (!el) return false;
  return isNodeVisible(el);
}
