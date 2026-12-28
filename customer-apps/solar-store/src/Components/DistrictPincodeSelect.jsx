import React, { useState, useEffect, useMemo, useRef } from "react";
import axios from "axios";
import { FiChevronDown, FiMapPin, FiSearch, FiCheck, FiLoader, FiX } from "react-icons/fi";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

/**
 * Searchable selector that loads all Admin-configured pincodes for the active checkout district.
 * Falls back to a manual 6-digit numeric input if the district has no pincodes configured in Admin.
 */
export default function DistrictPincodeSelect({
  value = "",
  onChange,
  districtId = null,
  districtName = "",
  stateId = null,
  stateName = "",
  warehouseId = null,
  orderType = null,
  onPincodesLoaded,
  error = null,
  disabled = false,
  required = false,
  compact = false,
  placeholder = "Select Delivery PIN Code",
}) {
  const [pincodes, setPincodes] = useState([]);
  const [resolvedDistrictName, setResolvedDistrictName] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(60);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const onPincodesLoadedRef = useRef(onPincodesLoaded);
  onPincodesLoadedRef.current = onPincodesLoaded;

  const cleanDistrictId = districtId && districtId !== "default" ? String(districtId).trim() : "";
  const cleanDistrictName = (districtName || "").trim();
  const cleanStateId = stateId ? String(stateId).trim() : "";
  const cleanStateName = (stateName || "").trim();
  const cleanWarehouseId = warehouseId ? String(warehouseId).trim() : "";

  // Fetch pincodes: strictly scoped to locked Warehouse when warehouseId is supplied (with fallback to district-pincodes)
  useEffect(() => {
    if (!cleanWarehouseId && !cleanDistrictId && !cleanDistrictName) {
      setPincodes([]);
      setResolvedDistrictName("");
      onPincodesLoadedRef.current?.({
        pincodes: [],
        district: null,
        hasConfiguredPincodes: false,
        loading: false,
      });
      return;
    }

    let cancelled = false;
    // Immediate fetch when warehouseId or districtId is known; slight debounce when resolving by typed name
    const delayMs = cleanWarehouseId || cleanDistrictId ? 0 : 300;

    const timer = setTimeout(async () => {
      setLoading(true);
      onPincodesLoadedRef.current?.({
        pincodes: [],
        district: null,
        hasConfiguredPincodes: false,
        loading: true,
      });

      try {
        if (cleanWarehouseId) {
          const whParams = { warehouse_id: cleanWarehouseId };
          if (cleanStateId) whParams.state_id = cleanStateId;
          if (cleanDistrictId) whParams.district_id = cleanDistrictId;
          if (orderType) whParams.order_type = orderType;

          const whRes = await axios.get(`${API_URL}/india/v1/shop/delivery-eligibility/pincodes`, {
            params: whParams,
            withCredentials: true,
          }).catch(() => null);

          if (!cancelled && whRes?.data?.data?.has_strict_pincodes) {
            const whPins = (whRes.data.data.pincodes || []).map((p) => ({
              pincode: p.pincode,
              locality: p.district_name || p.state_name || whRes.data.data.warehouse?.warehouse_name || "",
              district_name: p.district_name || "",
              state_name: p.state_name || "",
            }));
            const whMeta = {
              id: cleanDistrictId || null,
              name: cleanDistrictName || whRes.data.data.warehouse?.warehouse_name || "",
              state_id: cleanStateId || whRes.data.data.warehouse?.state_id || null,
              state_name: cleanStateName || "",
              warehouse_locked: true,
              warehouse_name: whRes.data.data.warehouse?.warehouse_name || "",
            };
            setPincodes(whPins);
            setResolvedDistrictName(whMeta.warehouse_name || cleanDistrictName);
            onPincodesLoadedRef.current?.({
              pincodes: whPins,
              district: whMeta,
              hasConfiguredPincodes: whPins.length > 0,
              warehouseLocked: true,
              loading: false,
            });
            setLoading(false);
            return;
          }
        }

        if (!cleanDistrictId && !cleanDistrictName) {
          if (!cancelled) {
            setPincodes([]);
            setResolvedDistrictName("");
            onPincodesLoadedRef.current?.({
              pincodes: [],
              district: null,
              hasConfiguredPincodes: false,
              loading: false,
            });
          }
          return;
        }

        const params = {};
        if (cleanDistrictId) params.district_id = cleanDistrictId;
        if (cleanDistrictName) params.district_name = cleanDistrictName;
        if (cleanStateId) params.state_id = cleanStateId;
        if (cleanStateName) params.state_name = cleanStateName;

        const res = await axios.get(`${API_URL}/india/v1/geo/district-pincodes`, {
          params,
          withCredentials: true,
          timeout: 15000,
        });

        if (cancelled) return;

        const list = Array.isArray(res.data?.pincodes)
          ? res.data.pincodes
          : Array.isArray(res.data?.district?.pincodes)
            ? res.data.district.pincodes
            : [];

        const distMeta = res.data?.district || null;
        setPincodes(list);
        setResolvedDistrictName(distMeta?.name || cleanDistrictName);

        onPincodesLoadedRef.current?.({
          pincodes: list,
          district: distMeta,
          hasConfiguredPincodes: list.length > 0,
          loading: false,
        });
      } catch (err) {
        if (cancelled) return;
        if (err.response?.status !== 404) {
          console.warn("Failed to load district pincodes:", err.message);
        }
        setPincodes([]);
        setResolvedDistrictName(cleanDistrictName);
        onPincodesLoadedRef.current?.({
          pincodes: [],
          district: null,
          hasConfiguredPincodes: false,
          loading: false,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanDistrictId, cleanDistrictName, cleanStateId, cleanStateName, cleanWarehouseId, orderType]);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Focus search box when opened
  useEffect(() => {
    if (open) {
      setSearchQuery("");
      setVisibleCount(60);
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [open]);

  const filteredPincodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pincodes;
    return pincodes.filter((item) => {
      const pin = (item.pincode || "").toLowerCase();
      const loc = (item.locality || "").toLowerCase();
      return pin.includes(q) || loc.includes(q);
    });
  }, [pincodes, searchQuery]);

  const selectedEntry = useMemo(
    () => pincodes.find((p) => String(p.pincode) === String(value || "").trim()),
    [pincodes, value]
  );

  const visibleOptions = useMemo(
    () => filteredPincodes.slice(0, visibleCount),
    [filteredPincodes, visibleCount]
  );

  const handleListScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.target;
    if (scrollHeight - scrollTop <= clientHeight + 24 && visibleCount < filteredPincodes.length) {
      setVisibleCount((prev) => Math.min(prev + 60, filteredPincodes.length));
    }
  };

  const handleSelectPin = (item) => {
    onChange?.(item.pincode, item);
    setOpen(false);
  };

  const inputBaseClass = compact
    ? "w-full px-3 py-2 rounded-xl border bg-surface text-text-primary text-xs outline-none transition-colors"
    : "w-full px-4 py-2 rounded-lg border bg-surface text-text-primary text-sm outline-none focus:ring-2 focus:ring-ring transition-colors";

  const borderClass = error ? "border-red-500" : "border-border focus:border-primary";

  // Fallback manual 6-digit input when Admin has no pincodes configured for this district
  if (!loading && pincodes.length === 0) {
    return (
      <div className="space-y-1">
        <input
          type="text"
          maxLength={6}
          required={required}
          disabled={disabled}
          placeholder="e.g. 380001"
          value={value}
          onChange={(e) => onChange?.(e.target.value.replace(/\D/g, ""), null)}
          className={`${inputBaseClass} ${borderClass} font-mono font-bold`}
        />
        {(cleanDistrictId || cleanDistrictName) && (
          <p className="text-[10px] text-text-muted">
            No preset PINs found in Admin for {resolvedDistrictName || cleanDistrictName}; enter 6-digit PIN manually.
          </p>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Hidden native input for HTML5 form required validation */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          value={value || ""}
          onChange={() => {}}
          required
          className="sr-only"
        />
      )}

      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => setOpen((prev) => !prev)}
        className={`${inputBaseClass} ${borderClass} flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {loading ? (
            <>
              <FiLoader className="animate-spin text-primary shrink-0" size={14} />
              <span className="text-text-muted truncate font-normal">
                Loading PINs...
              </span>
            </>
          ) : value ? (
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span className="font-mono font-bold text-text-primary">{value}</span>
              {selectedEntry?.locality && (
                <span className="text-[11px] text-text-secondary truncate">
                  — {selectedEntry.locality}
                </span>
              )}
            </div>
          ) : (
            <span className="text-text-muted truncate font-normal">
              {placeholder} ({pincodes.length})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {value && !disabled && !loading && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear PIN Code"
              onClick={(e) => {
                e.stopPropagation();
                onChange?.("", null);
              }}
              className="p-0.5 rounded hover:bg-surface-hover text-text-muted hover:text-text-primary"
            >
              <FiX size={13} />
            </span>
          )}
          <FiChevronDown
            size={15}
            className={`text-text-secondary transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {!loading && pincodes.length > 0 && (
        <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold mt-1 flex items-center gap-1">
          <FiMapPin size={10} /> {pincodes.length} serviceable PIN{pincodes.length === 1 ? "" : "s"} in{" "}
          {resolvedDistrictName || cleanDistrictName}
        </p>
      )}

      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[240px] rounded-xl border border-border bg-surface shadow-xl overflow-hidden">
          {/* Search Input */}
          <div className="p-2 border-b border-border bg-surface-hover/50">
            <div className="relative flex items-center">
              <FiSearch className="absolute left-2.5 text-text-muted pointer-events-none" size={13} />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleCount(60);
                }}
                placeholder="Search PIN code or area..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text-primary outline-none focus:border-primary"
              />
            </div>
            <div className="mt-1 px-0.5 flex items-center justify-between text-[10px] text-text-muted">
              <span>{resolvedDistrictName || cleanDistrictName}</span>
              <span>
                {filteredPincodes.length} of {pincodes.length} PINs
              </span>
            </div>
          </div>

          {/* Options List */}
          <div
            onScroll={handleListScroll}
            className="max-h-56 overflow-y-auto divide-y divide-border/50"
          >
            {visibleOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-text-muted">
                No PIN code matching &ldquo;{searchQuery}&rdquo; in {resolvedDistrictName || cleanDistrictName}.
              </div>
            ) : (
              visibleOptions.map((item, idx) => {
                const isSelected = String(item.pincode) === String(value || "").trim();
                return (
                  <button
                    key={item.pincode || `pin-${idx}`}
                    type="button"
                    onClick={() => handleSelectPin(item)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-primary/10 text-primary font-bold"
                        : "hover:bg-surface-hover text-text-primary"
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold">{item.pincode}</span>
                      {item.locality && (
                        <span className="ml-2 text-[11px] text-text-secondary truncate">
                          {item.locality}
                        </span>
                      )}
                    </div>
                    {isSelected && <FiCheck size={14} className="text-primary shrink-0" />}
                  </button>
                );
              })
            )}
            {visibleCount < filteredPincodes.length && (
              <div className="px-3 py-2 text-center text-[10px] text-text-muted bg-surface-hover/40">
                Scroll down or type to filter {filteredPincodes.length - visibleCount} more PINs...
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
