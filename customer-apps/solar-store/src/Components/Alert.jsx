import { useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { removeAlert } from "@/features/alert.slice";
import { AnimatePresence, motion } from "framer-motion";
import IconButton from "./IconButton";
import { FaTimes } from "react-icons/fa";

// react-icons
import {
  AiFillCloseCircle,
  AiFillCheckCircle,
  AiFillWarning,
  AiFillInfoCircle,
} from "react-icons/ai";

const ALERT_STYLES = {
  error: {
    defaultTitle: "Error",
    gradient:
      "linear-gradient(135deg, var(--color-danger), var(--color-danger-hover))",
    badgeBg: "bg-danger/10",
    hoverBg: "hover:bg-danger/20!",
    iconColor: "text-danger",
    borderColor: "border-danger/25",
    icon: <AiFillCloseCircle className="w-5 h-5" />,
  },
  success: {
    defaultTitle: "Notification",
    gradient:
      "linear-gradient(135deg, var(--color-success), var(--color-success-hover))",
    badgeBg: "bg-success/10",
    hoverBg: "hover:bg-success/20!",
    iconColor: "text-success",
    borderColor: "border-success/25",
    icon: <AiFillCheckCircle className="w-5 h-5" />,
  },
  warning: {
    defaultTitle: "Attention",
    gradient:
      "linear-gradient(135deg, var(--color-warning), var(--color-warning-hover))",
    badgeBg: "bg-warning/10",
    hoverBg: "hover:bg-warning/20!",
    iconColor: "text-warning",
    borderColor: "border-warning/25",
    icon: <AiFillWarning className="w-5 h-5" />,
  },
  info: {
    defaultTitle: "Notification",
    gradient: "var(--gradient-primary)",
    badgeBg: "bg-primary/10",
    hoverBg: "hover:bg-primary/20!",
    iconColor: "text-primary",
    borderColor: "border-primary/25",
    icon: <AiFillInfoCircle className="w-5 h-5" />,
  },
};

export default function Alert() {
  const { alerts } = useSelector((state) => state.alert_slice);
  const dispatch = useDispatch();
  const timers = useRef({});

  useEffect(() => {
    const activeIds = new Set(alerts.map((a) => a.id));

    // Clear timers for alerts that were manually dismissed or shifted out
    Object.keys(timers.current).forEach((id) => {
      if (!activeIds.has(id)) {
        clearTimeout(timers.current[id]);
        delete timers.current[id];
      }
    });

    // Start a timer for any new alert
    alerts.forEach((alert) => {
      if (!timers.current[alert.id]) {
        const timeoutMs = Number(alert.duration) > 0 ? Number(alert.duration) : 5000;
        timers.current[alert.id] = setTimeout(() => {
          dispatch(removeAlert(alert.id));
          delete timers.current[alert.id];
        }, timeoutMs);
      }
    });
  }, [alerts, dispatch]);

  useEffect(() => {
    return () => {
      Object.values(timers.current).forEach(clearTimeout);
      timers.current = {};
    };
  }, []);

  if (!alerts.length) return null;

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] flex flex-col gap-3 w-[calc(100%-2rem)] max-w-md pointer-events-none">
      <AnimatePresence>
        {alerts.slice(0, 3).map((alert) => {
          const style = ALERT_STYLES[alert.type] || ALERT_STYLES.info;
          const title = alert.title || style.defaultTitle;

          return (
            <motion.div
              key={alert.id}
              layout
              initial={{ opacity: 0, y: -32, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -24, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 380, damping: 28 }}
              className={`pointer-events-auto relative w-full bg-surface rounded-2xl shadow-xl border ${style.borderColor} overflow-hidden`}
            >
              {/* Top accent bar */}
              <div
                className="h-1 w-full"
                style={{ background: style.gradient }}
              />

              <div className="px-4 py-3.5 flex items-start gap-3">
                <div
                  className={`${style.badgeBg} ${style.iconColor} w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5`}
                >
                  {style.icon}
                </div>

                <div className="grow min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                      {title}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-text-primary leading-snug mt-0.5 break-words">
                    {alert.message}
                  </p>

                  {alert.hint && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-warning/10 border border-warning/25 text-xs font-medium text-text-primary leading-snug">
                      {alert.hint}
                    </div>
                  )}
                </div>

                <IconButton
                  onClick={() => {
                    clearTimeout(timers.current[alert.id]);
                    delete timers.current[alert.id];
                    dispatch(removeAlert(alert.id));
                  }}
                  variant="ghost"
                  size="sm"
                  className={`shrink-0 rounded-full p-1.5! ${style.hoverBg} cursor-pointer -mr-1 -mt-0.5`}
                >
                  <FaTimes className={`w-3.5 h-3.5 ${style.iconColor}`} />
                </IconButton>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
