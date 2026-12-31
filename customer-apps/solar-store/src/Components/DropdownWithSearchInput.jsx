import { Fragment, useState, useRef, useLayoutEffect, useMemo, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { Listbox, Transition } from "@headlessui/react";
import { FaChevronDown, FaCheck, FaSearch, FaTimes } from "react-icons/fa";

export default function DropdownWithSearchInput({
  label,
  value,
  onChange,
  options = [],
  className = "w-56",
  triggerClassName = "",
  disabled = false,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  forceDown = false,
  mobileBottomSheet = false,
  sheetTitle,
}) {
  const [query, setQuery] = useState("");
  const [openUp, setOpenUp] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [isMobileView, setIsMobileView] = useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  const [portalStyle, setPortalStyle] = useState({});
  const [visibleCount, setVisibleCount] = useState(30);
  const buttonRef = useRef(null);
  const optionsRef = useRef(null);
  const portalMenuRef = useRef(null);
  const searchInputRef = useRef(null);
  const observerRef = useRef(null);
  const loadingRef = useRef(null);

  const handleQueryChange = useCallback((e) => {
    setQuery(e.target.value);
  }, []);

  const handleSearchKeyDown = useCallback((e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key !== "Escape" && e.key !== "Tab") {
      e.stopPropagation();
    }
  }, []);

  // Recursively get text from JSX/React components
  const getTextFromNode = useCallback((node) => {
    if (typeof node === 'string' || typeof node === 'number') {
      return node.toString();
    }
    if (Array.isArray(node)) {
      return node.map(getTextFromNode).join('');
    }
    if (node && node.props && node.props.children) {
      return getTextFromNode(node.props.children);
    }
    return '';
  }, []);

  // Instant ranked auto-suggest filter (prefix matches first, then word-start, then substring)
  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options;
    const starts = [];
    const wordStarts = [];
    const contains = [];
    for (let i = 0; i < options.length; i++) {
      const opt = options[i];
      const raw = typeof opt.searchable === 'string'
        ? opt.searchable
        : getTextFromNode(opt.text).toLowerCase();
      const idx = raw.indexOf(trimmed);
      if (idx === -1) continue;
      if (idx === 0) starts.push(opt);
      else if (raw[idx - 1] === ' ' || raw[idx - 1] === '-' || raw[idx - 1] === '/') wordStarts.push(opt);
      else contains.push(opt);
    }
    return starts.concat(wordStarts, contains);
  }, [options, query, getTextFromNode]);

  const selectedOption = useMemo(() => 
    options.find((opt) => opt.value === value),
    [options, value]
  );

  // Reset visible count when filtered options change
  useEffect(() => {
    setVisibleCount(30);
    if (optionsRef.current) {
      optionsRef.current.scrollTop = 0;
    }
  }, [query]);

  // Get visible options based on visibleCount
  const visibleOptions = useMemo(() => {
    return filteredOptions.slice(0, visibleCount);
  }, [filteredOptions, visibleCount]);

  const hasMore = visibleCount < filteredOptions.length;

  // Setup intersection observer for infinite scroll
  useEffect(() => {
    if (!optionsRef.current) return;

    if (observerRef.current) {
      observerRef.current.disconnect();
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const firstEntry = entries[0];
        if (firstEntry.isIntersecting && hasMore) {
          setVisibleCount(prev => Math.min(prev + 30, filteredOptions.length));
        }
      },
      { threshold: 0.1, root: optionsRef.current }
    );

    if (loadingRef.current) {
      observer.observe(loadingRef.current);
    }

    observerRef.current = observer;

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [hasMore, filteredOptions.length]);

  // Reset query when dropdown closes
  const handleAfterLeave = useCallback(() => {
    setQuery("");
    setVisibleCount(30);
  }, []);

  // Handle scroll to load more manually as fallback
  const handleScroll = useCallback((e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.target;
    if (scrollHeight - scrollTop <= clientHeight + 10 && hasMore) {
      setVisibleCount(prev => Math.min(prev + 30, filteredOptions.length));
    }
  }, [hasMore, filteredOptions.length]);

  useEffect(() => {
    if (!mobileBottomSheet) return;
    const onResize = () => setIsMobileView(window.innerWidth < 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [mobileBottomSheet]);

  const closePortal = useCallback(() => {
    setPortalOpen(false);
    handleAfterLeave();
  }, [handleAfterLeave]);

  // Position desktop portal menu to match trigger width & fit within viewport
  useLayoutEffect(() => {
    if (!mobileBottomSheet || !portalOpen || isMobileView || !buttonRef.current) return;
    const updatePosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openAbove = !forceDown && spaceBelow < 240 && spaceAbove > spaceBelow;
      const maxH = Math.max(160, Math.min(280, openAbove ? spaceAbove : spaceBelow));
      const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8));
      setPortalStyle({
        position: "fixed",
        left: `${clampedLeft}px`,
        width: `${Math.min(rect.width, window.innerWidth - 16)}px`,
        maxHeight: `${maxH}px`,
        ...(openAbove
          ? { bottom: `${window.innerHeight - rect.top + 4}px` }
          : { top: `${rect.bottom + 4}px` }),
        zIndex: 1200,
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [mobileBottomSheet, portalOpen, isMobileView, forceDown]);

  // Close portal on outside click or Escape
  useEffect(() => {
    if (!mobileBottomSheet || !portalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") closePortal();
    };
    const onPointerDown = (e) => {
      if (
        buttonRef.current?.contains(e.target) ||
        portalMenuRef.current?.contains(e.target)
      ) {
        return;
      }
      closePortal();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [mobileBottomSheet, portalOpen, closePortal]);

  const searchHeader = (
    <div className="sticky top-0 z-10 bg-surface border-b border-border p-2.5 flex items-center gap-2 shrink-0">
      <FaSearch className="text-text-secondary text-xs shrink-0" />
      <input
        ref={searchInputRef}
        type="text"
        value={query}
        onChange={handleQueryChange}
        onKeyDown={handleSearchKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        placeholder={searchPlaceholder}
        className="w-full text-sm bg-transparent outline-none text-text-primary placeholder-text-secondary"
        onClick={(e) => e.stopPropagation()}
        autoComplete="off"
      />
      {query && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setQuery("");
            searchInputRef.current?.focus();
          }}
          className="text-text-secondary hover:text-text-primary p-0.5 cursor-pointer"
          aria-label="Clear search"
        >
          <FaTimes className="text-xs" />
        </button>
      )}
      {filteredOptions.length > 0 && (
        <span className="text-xs text-text-secondary bg-surface-hover px-2 py-0.5 rounded-full shrink-0 border border-border">
          {filteredOptions.length}
        </span>
      )}
    </div>
  );

  if (mobileBottomSheet) {
    const triggerClasses = `relative w-full border border-border rounded-xl px-3.5 py-2.5 text-sm text-left flex items-center justify-between cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring bg-surface hover:bg-surface-hover transition ${
      disabled ? "opacity-60 cursor-not-allowed" : ""
    } ${triggerClassName}`;

    const portalContent = portalOpen && typeof document !== "undefined"
      ? createPortal(
          isMobileView ? (
            <div
              className="fixed inset-0 z-[1200] bg-black/50 backdrop-blur-[1px] flex items-end justify-center"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) closePortal();
              }}
            >
              <div
                ref={portalMenuRef}
                className="w-full max-w-lg bg-surface border-t border-border rounded-t-2xl shadow-2xl flex flex-col max-h-[75vh] overflow-hidden"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                  <span className="text-sm font-bold text-text-primary truncate">
                    {sheetTitle || label || placeholder}
                  </span>
                  <button
                    type="button"
                    onClick={closePortal}
                    className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface-hover text-text-secondary"
                    aria-label="Close"
                  >
                    <FaTimes size={14} />
                  </button>
                </div>
                {options.length > 6 && searchHeader}
                <div
                  ref={optionsRef}
                  onScroll={handleScroll}
                  className="flex-1 overflow-y-auto scrollbar-hover p-2 pb-6 space-y-1"
                >
                  {visibleOptions.length > 0 ? (
                    <>
                      {visibleOptions.map((opt, idx) => {
                        const isSelected = value === opt.value;
                        const optKey = opt.value !== undefined && opt.value !== null && opt.value !== "" ? opt.value : `${opt.text || "opt"}-${idx}`;
                        return (
                          <button
                            key={optKey}
                            type="button"
                            onClick={() => {
                              onChange?.(opt.value);
                              closePortal();
                            }}
                            className={`w-full text-left cursor-pointer px-3 py-2.5 text-sm flex items-center justify-between rounded-lg transition-all ${
                              isSelected
                                ? "btn-primary shadow-none!"
                                : "text-text-primary hover:bg-surface-hover"
                            }`}
                          >
                            <span className="truncate flex-1">{opt.text}</span>
                            {isSelected && <FaCheck className="text-xs ml-2 shrink-0" />}
                          </button>
                        );
                      })}
                      {hasMore && (
                        <div ref={loadingRef} className="px-3 py-3 text-xs text-text-secondary text-center">
                          Loading more...
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="px-3 py-8 text-sm text-text-secondary text-center">
                      No results found
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={portalMenuRef}
              style={portalStyle}
              className="bg-surface border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {options.length > 6 && searchHeader}
              <div
                ref={optionsRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto scrollbar-hover p-1"
              >
                {visibleOptions.length > 0 ? (
                  <>
                    {visibleOptions.map((opt, idx) => {
                      const isSelected = value === opt.value;
                      const optKey = opt.value !== undefined && opt.value !== null && opt.value !== "" ? opt.value : `${opt.text || "opt"}-${idx}`;
                      return (
                        <button
                          key={optKey}
                          type="button"
                          onClick={() => {
                            onChange?.(opt.value);
                            closePortal();
                          }}
                          className={`w-full text-left cursor-pointer px-3 py-2 text-sm flex items-center justify-between rounded-md transition-all ${
                            isSelected
                              ? "btn-primary shadow-none!"
                              : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                          }`}
                        >
                          <span className="truncate flex-1">{opt.text}</span>
                          {isSelected && <FaCheck className="text-xs ml-2 shrink-0" />}
                        </button>
                      );
                    })}
                    {hasMore && (
                      <div ref={loadingRef} className="px-3 py-2 text-xs text-text-secondary text-center">
                        Loading more...
                      </div>
                    )}
                  </>
                ) : (
                  <div className="px-3 py-6 text-sm text-text-secondary text-center">
                    No results found
                  </div>
                )}
              </div>
            </div>
          ),
          document.body
        )
      : null;

    return (
      <div className={`flex flex-col ${className}`}>
        {label && <label className="text-text-primary mb-1 font-medium">{label}</label>}
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          onClick={() => {
            if (!disabled) setPortalOpen((prev) => !prev);
          }}
          className={triggerClasses}
        >
          <span className={`truncate ${selectedOption ? "text-text-primary" : "text-text-secondary"}`}>
            {selectedOption ? selectedOption.text : placeholder}
          </span>
          <FaChevronDown className={`ml-2 text-text-secondary text-xs shrink-0 transition-transform ${portalOpen ? "rotate-180" : ""}`} />
        </button>
        {portalContent}
      </div>
    );
  }

  return (
    <div className={`flex flex-col ${className}`}>
      {label && <label className="text-text-primary mb-1 font-medium">{label}</label>}

      <Listbox value={value} onChange={onChange} disabled={disabled}>
        {({ open }) => {
          // eslint-disable-next-line react-hooks/rules-of-hooks
          useLayoutEffect(() => {
            if (open && buttonRef.current) {
              if (forceDown) {
                setOpenUp(false);
              } else {
                const rect = buttonRef.current.getBoundingClientRect();
                const spaceBelow = window.innerHeight - rect.bottom;
                setOpenUp(spaceBelow < 300);
              }
            }
          }, [open]);

          // eslint-disable-next-line react-hooks/rules-of-hooks
          useEffect(() => {
            if (open && typeof window !== "undefined" && window.innerWidth >= 640) {
              const raf = requestAnimationFrame(() => searchInputRef.current?.focus());
              return () => cancelAnimationFrame(raf);
            }
          }, [open]);

          return (
            <div className="relative">
              <Listbox.Button
                ref={buttonRef}
                className={`relative w-full border border-border rounded-md px-3 py-2 text-sm 
                text-left flex items-center justify-between cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring
                bg-surface hover:bg-surface-hover transition ${
                  disabled ? "opacity-60 cursor-not-allowed" : ""
                }`}
              >
                <span className="truncate text-text-primary">
                  {selectedOption ? selectedOption.text : placeholder}
                </span>
                <FaChevronDown className="ml-2 text-text-secondary text-xs" />
              </Listbox.Button>

              <Transition 
                as={Fragment} 
                leave="transition ease-in duration-100" 
                leaveFrom="opacity-100" 
                leaveTo="opacity-0"
                afterLeave={handleAfterLeave}
                show={open}
              >
                <Listbox.Options
                  ref={optionsRef}
                  onScroll={handleScroll}
                  className={`absolute z-20 w-full bg-surface border border-border rounded-md shadow-lg 
                  max-h-64 overflow-auto scrollbar-hover ${openUp ? "bottom-full mb-1" : "mt-1"}`}
                  static
                >
                  {/* Search box - sticky at top (stop keydown so Listbox typeahead does not steal typing/space) */}
                  <div className="sticky top-0 z-10 bg-surface border-b border-border p-2 flex items-center gap-2">
                    <FaSearch className="text-text-secondary text-xs shrink-0" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={handleQueryChange}
                      onKeyDown={handleSearchKeyDown}
                      onMouseDown={(e) => e.stopPropagation()}
                      placeholder={searchPlaceholder}
                      className="w-full text-sm bg-transparent outline-none text-text-primary placeholder-text-secondary"
                      onClick={(e) => e.stopPropagation()}
                      autoComplete="off"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQuery("");
                          searchInputRef.current?.focus();
                        }}
                        className="text-text-secondary hover:text-text-primary p-0.5 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <FaTimes className="text-xs" />
                      </button>
                    )}
                    {filteredOptions.length > 0 && (
                      <span className="text-xs text-text-secondary bg-gray-100 px-2 py-1 rounded-full shrink-0">
                        {filteredOptions.length}
                      </span>
                    )}
                  </div>

                  {/* Options */}
                  {visibleOptions.length > 0 ? (
                    <div className="py-1">
                      {visibleOptions.map((opt, idx) => (
                        <Listbox.Option
                          key={opt.value !== undefined && opt.value !== null && opt.value !== "" ? opt.value : `${opt.text || "opt"}-${idx}`}
                          value={opt.value}
                        >
                          {({ active }) => {
                            const isSelected = value === opt.value;
                            return (
                              <div
                                className={`cursor-pointer px-3 py-2 text-sm flex items-center justify-between rounded-md transition-all
                                  ${isSelected ? "btn-primary shadow-none!"
                                    : active ? "bg-surface-hover text-text-primary"
                                    : "text-text-secondary hover:text-text-primary"
                                  }`}
                              >
                                <span className="truncate flex-1">{opt.text}</span>
                                {isSelected && <FaCheck className="text-xs ml-2 shrink-0" />}
                              </div>
                            );
                          }}
                        </Listbox.Option>
                      ))}
                      
                      {/* Loading indicator for infinite scroll */}
                      {hasMore && (
                        <div
                          ref={loadingRef}
                          className="px-3 py-3 text-sm text-text-secondary text-center border-t border-border"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                            <span>Loading more...</span>
                          </div>
                        </div>
                      )}
                      
                      {/* Show count */}
                      {filteredOptions.length > 30 && (
                        <div className="sticky bottom-0 bg-surface/90 backdrop-blur-sm border-t border-border px-3 py-1 text-xs text-text-secondary text-center">
                          Showing {visibleOptions.length} of {filteredOptions.length} items
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="px-3 py-8 text-sm text-text-secondary text-center">
                      No results found
                    </div>
                  )}
                </Listbox.Options>
              </Transition>
            </div>
          );
        }}
      </Listbox>
    </div>
  );
}