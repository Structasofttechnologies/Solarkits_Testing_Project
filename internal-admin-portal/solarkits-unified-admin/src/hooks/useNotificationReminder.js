import { useEffect, useRef } from "react";

const TWENTY_MINUTES_MS = 20 * 60 * 1000;

/**
 * Automatically opens the bell notification dropdown:
 * 1) On login / fresh session / returning to the tab when unreadCount > 0.
 * 2) Every 20 minutes while logged in if unread notifications remain pending.
 */
export default function useNotificationReminder(unreadCount, onOpenBell, storageKey = "notif_reminder") {
  const onOpenRef = useRef(onOpenBell);
  onOpenRef.current = onOpenBell;
  const sessionTriggeredRef = useRef(false);

  useEffect(() => {
    if (!unreadCount || unreadCount <= 0) {
      sessionTriggeredRef.current = false;
      return;
    }

    const lsKey = `bell_reminder_ts_${storageKey}`;

    const maybeTrigger = (isInitial = false) => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const lastShown = Number(localStorage.getItem(lsKey) || 0);
      const elapsed = Date.now() - lastShown;

      if ((isInitial && !sessionTriggeredRef.current) || elapsed >= TWENTY_MINUTES_MS) {
        sessionTriggeredRef.current = true;
        localStorage.setItem(lsKey, String(Date.now()));
        if (typeof onOpenRef.current === "function") {
          onOpenRef.current();
        }
      }
    };

    maybeTrigger(true);

    const intervalId = setInterval(() => maybeTrigger(false), 60 * 1000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        maybeTrigger(false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [unreadCount, storageKey]);
}
