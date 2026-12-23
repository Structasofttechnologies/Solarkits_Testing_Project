import React, { useState, useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import axios from "axios";
import { setSelectedLocation, setAlert, getAvailableKitData, fetchLiveInventory, incrementLocationPopupDismiss, detectLocationByIp } from "../features/slice";
import Dialog from "./Dialog";
import Button from "./Button";
import DropdownWithSearchInput from "./DropdownWithSearchInput";
import { useLanguage } from "../i18n/LanguageContext";
import {
  FiMapPin,
  FiSearch,
  FiCheckCircle,
  FiAlertCircle,
  FiNavigation,
  FiChevronRight,
  FiClock,
  FiTruck,
  FiAward
} from "react-icons/fi";

const GEO_COMPACT_ALIASES = {
  ahmadabad: "ahmedabad",
  arvalli: "aravalli",
  chhotaudepur: "chhotaudaipur",
  devbhoomidwarka: "devbhumidwarka",
  dohad: "dahod",
  mahesana: "mehsana",
  panchmahal: "panchmahals",
};

const dedupeGeoItems = (items = []) => {
  const seen = new Map();
  for (const item of items) {
    const rawName = String(item?.name || item?.label || "").trim();
    if (!rawName) continue;
    const compact = rawName.toLowerCase().replace(/[\s\-_]+/g, "");
    const normKey = GEO_COMPACT_ALIASES[compact] || compact;
    if (!seen.has(normKey)) {
      seen.set(normKey, item);
    }
  }
  return Array.from(seen.values());
};

export default function PincodeLocationModal({ isOpen, onClose }) {
  const dispatch = useDispatch();
  const { t } = useLanguage();
  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const { selectedState, selectedDistrict, selectedPincode, locationSource } = useSelector(
    (state) => state.slice
  );
  const { user } = useSelector((state) => state.auth_slice);
  const isEpcUser = Boolean(
    user && (
      user.gstin ||
      user.primaryLocation ||
      (user.registeredStates && user.registeredStates.length > 0) ||
      (user.gstNumbers && user.gstNumbers.length > 0)
    )
  );

  const [pincodeInput, setPincodeInput] = useState(selectedPincode || "");
  const [checkingPin, setCheckingPin] = useState(false);
  const [pincodeResult, setPincodeResult] = useState(null);
  const [pincodeError, setPincodeError] = useState("");

  // Manual Dropdown States
  const [activeTab, setActiveTab] = useState("pincode"); // 'pincode' | 'state_district'
  const [statesList, setStatesList] = useState([]);
  const [districtsList, setDistrictsList] = useState([]);
  const [manualState, setManualState] = useState(selectedState?.id || selectedState?._id || "");
  const [manualDistrict, setManualDistrict] = useState(selectedDistrict?.id || selectedDistrict?._id || "");
  const [districtPincodes, setDistrictPincodes] = useState([]);
  const [loadingDistrictPincodes, setLoadingDistrictPincodes] = useState(false);
  const [detectingIp, setDetectingIp] = useState(false);

  // Keep modal inputs synced with Redux location (especially after IP auto-detect)
  useEffect(() => {
    if (!isOpen) return;
    const stId = selectedState?.id || selectedState?._id || "";
    const dtId = selectedDistrict?.id || selectedDistrict?._id || "";
    if (stId) setManualState(stId);
    if (dtId) setManualDistrict(dtId);
    if (selectedPincode) {
      setPincodeInput(selectedPincode);
      handleCheckPincode(selectedPincode, { silentIfMissing: true });
    }
  }, [isOpen, selectedState?.id, selectedState?._id, selectedDistrict?.id, selectedDistrict?._id, selectedPincode]);

  // Fetch pincodes scoped strictly to the active/selected district (e.g., only Rajkot pincodes for Rajkot)
  const activeDistrictIdForPins =
    (activeTab === "state_district" ? manualDistrict : "") ||
    pincodeResult?.district?.id ||
    pincodeResult?.district?._id ||
    selectedDistrict?.id ||
    selectedDistrict?._id ||
    "";
  const activeDistrictNameForPins =
    (activeTab === "state_district"
      ? districtsList.find((d) => (d.id || d._id) === manualDistrict)?.name
      : "") ||
    pincodeResult?.district?.name ||
    selectedDistrict?.name ||
    "";

  useEffect(() => {
    if (!isOpen || !activeDistrictIdForPins) {
      setDistrictPincodes([]);
      return;
    }
    let cancelled = false;
    setLoadingDistrictPincodes(true);
    axios
      .get(`${apiBase}/india/v1/geo/district-pincodes`, {
        params: { district_id: activeDistrictIdForPins },
        withCredentials: true,
      })
      .then((res) => {
        if (cancelled) return;
        const pins = (res.data?.pincodes || [])
          .map((p) => (typeof p === "string" ? p : p?.pincode))
          .filter(Boolean);
        setDistrictPincodes(Array.from(new Set(pins)));
      })
      .catch(() => {
        if (!cancelled) setDistrictPincodes([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDistrictPincodes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeDistrictIdForPins, apiBase]);

  // Explicit Auto-Fetch Location from IP Address
  const handleAutoDetectIp = async () => {
    setDetectingIp(true);
    setPincodeError("");
    try {
      const res = await axios.get(`${apiBase}/india/v1/geo/ip-location`, { withCredentials: true });
      const data = res.data;
      if (data?.success && data?.state && data?.district) {
        const stObj = {
          id: data.state.id || data.state._id,
          _id: data.state.id || data.state._id,
          name: data.state.name,
        };
        const dtObj = {
          id: data.district.id || data.district._id,
          _id: data.district.id || data.district._id,
          name: data.district.name,
          state_id: stObj.id,
        };
        const pin = data.pincode || "";
        setManualState(stObj.id);
        setManualDistrict(dtObj.id);
        if (pin) {
          setPincodeInput(pin);
          setPincodeResult({
            success: true,
            pincode: pin,
            state: stObj,
            district: dtObj,
          });
        }
        dispatch(
          setSelectedLocation({
            selectedState: stObj,
            selectedDistrict: dtObj,
            selectedPincode: pin || null,
            source: "ip",
          })
        );
        if (dtObj.id) {
          dispatch(getAvailableKitData({ districtId: dtObj.id, stateId: stObj.id }));
          dispatch(fetchLiveInventory({ districtId: dtObj.id }));
        }
        dispatch(
          setAlert({
            type: "success",
            message: t("pincode_alert_ip_detected", {
              location: `${pin ? `${pin} - ` : ""}${dtObj.name}, ${stObj.name}`,
            }),
          })
        );
      } else {
        setPincodeError(t("pincode_err_ip_detect"));
      }
    } catch {
      setPincodeError(t("pincode_err_ip_failed"));
    } finally {
      setDetectingIp(false);
    }
  };

  // Load States for manual tab (scoped to GST-registered states for EPC users)
  useEffect(() => {
    if (!isOpen) return;
    if (isEpcUser) {
      const epcStates = (user?.registeredStates && user.registeredStates.length > 0)
        ? user.registeredStates
        : (user?.primaryLocation?.state ? [user.primaryLocation.state] : []);
      if (epcStates.length > 0) {
        setStatesList(epcStates);
        return;
      }
    }
    const fetchStates = async () => {
      try {
        const res = await axios.get(`${apiBase}/india/v1/geo/states`, { withCredentials: true });
        if (res.data?.states) {
          setStatesList(dedupeGeoItems(res.data.states));
        }
      } catch (err) {
        console.error("Error fetching states:", err);
      }
    };
    fetchStates();
  }, [isOpen, apiBase, isEpcUser, user]);

  // Load Districts when manualState changes
  useEffect(() => {
    if (!manualState) {
      setDistrictsList([]);
      return;
    }
    const fetchDistricts = async () => {
      try {
        const res = await axios.get(`${apiBase}/india/v1/geo/districts?state_id=${manualState}&scope=all`, { withCredentials: true });
        if (res.data?.districts) {
          setDistrictsList(dedupeGeoItems(res.data.districts));
        }
      } catch (err) {
        console.error("Error fetching districts:", err);
      }
    };
    fetchDistricts();
  }, [manualState, apiBase]);

  // Fast Pincode Lookup Handler
  const handleCheckPincode = async (pinToTest, opts = {}) => {
    const pin = (pinToTest || pincodeInput || "").trim();
    if (!pin || pin.length < 3) {
      if (!opts.silentIfMissing) {
        setPincodeError(t("pincode_err_min_digits"));
      }
      return;
    }

    setCheckingPin(true);
    setPincodeError("");
    if (!opts.silentIfMissing) setPincodeResult(null);

    try {
      const res = await axios.get(`${apiBase}/india/v1/geo/pincode-lookup`, {
        params: { pincode: pin },
      });

      if (res.data?.success && res.data?.district) {
        if (isEpcUser) {
          const epcStates = (user?.registeredStates && user.registeredStates.length > 0)
            ? user.registeredStates
            : (user?.primaryLocation?.state ? [user.primaryLocation.state] : []);
          const resStateId = (res.data.state?.id || res.data.state?._id || "").toString();
          const resStateName = (res.data.state?.name || "").toLowerCase();
          const isAllowedState = epcStates.length === 0 || epcStates.some(
            (s) => (s.id || s._id || "").toString() === resStateId || (s.name || "").toLowerCase() === resStateName
          );
          if (!isAllowedState) {
            const allowedNames = epcStates.map((s) => s.name).filter(Boolean).join(", ");
            setPincodeError(
              t("pincode_err_state_restricted", {
                pin,
                state: res.data.state?.name || t("pincode_another_state"),
                allowed: allowedNames || t("pincode_registered_state"),
              })
            );
            return;
          }
        }
        setPincodeResult(res.data);
        // Auto-sync State & District dropdowns to the matched pincode's State & District
        const stId = res.data.state?.id || res.data.state?._id;
        const dtId = res.data.district?.id || res.data.district?._id;
        if (stId) setManualState(stId);
        if (dtId) setManualDistrict(dtId);
      } else if (!opts.silentIfMissing) {
        setPincodeError(res.data?.message || t("pincode_err_not_found", { pin }));
      }
    } catch (err) {
      console.warn("Pincode lookup failed:", err);
      if (!opts.silentIfMissing) {
        setPincodeError(
          err.response?.data?.message || t("pincode_err_lookup_failed", { pin })
        );
      }
    } finally {
      setCheckingPin(false);
    }
  };

  // Auto-trigger lookup when 6 digits are typed
  const handlePincodeChange = (e) => {
    const val = e.target.value.replace(/\D/g, "").slice(0, 6);
    setPincodeInput(val);
    setPincodeError("");
    if (val.length === 6) {
      handleCheckPincode(val);
    } else {
      setPincodeResult(null);
    }
  };

  // Apply Pincode Selection
  const handleApplyPincodeResult = (resultObj) => {
    const r = resultObj || pincodeResult;
    if (!r || !r.district) return;

    const stateObj = {
      id: r.state?.id || r.state?._id,
      _id: r.state?.id || r.state?._id,
      name: r.state?.name,
    };
    const distObj = {
      id: r.district?.id || r.district?._id,
      _id: r.district?.id || r.district?._id,
      name: r.district?.name,
      state_id: stateObj.id,
    };

    localStorage.setItem("userLocationConfigured", "true");
    dispatch(
      setSelectedLocation({
        selectedState: stateObj,
        selectedDistrict: distObj,
        selectedPincode: r.pincode || pincodeInput,
        source: "manual",
      })
    );

    // Refresh kits & inventory for new district & state
    if (distObj.id) {
      dispatch(getAvailableKitData({ districtId: distObj.id, stateId: stateObj.id }));
      dispatch(fetchLiveInventory({ districtId: distObj.id }));
    }

    dispatch(
      setAlert({
        type: "success",
        message: t("pincode_alert_set_pin", {
          location: `${r.pincode ? `${r.pincode} - ` : ""}${distObj.name}, ${stateObj.name}`,
        }),
      })
    );

    if (onClose) onClose();
  };

  // Apply Manual State/District
  const handleApplyManual = () => {
    const foundState = statesList.find(
      (s) => (s.id || s._id) === manualState
    );
    const foundDist = districtsList.find(
      (d) => (d.id || d._id) === manualDistrict
    );

    if (!foundState || !foundDist) {
      setPincodeError(t("pincode_err_select_both"));
      return;
    }

    const matchedPinForDistrict =
      pincodeInput && districtPincodes.includes(pincodeInput)
        ? pincodeInput
        : districtPincodes[0] || null;

    localStorage.setItem("userLocationConfigured", "true");
    dispatch(
      setSelectedLocation({
        selectedState: foundState,
        selectedDistrict: foundDist,
        selectedPincode: matchedPinForDistrict,
        source: "manual",
      })
    );

    if (foundDist.id || foundDist._id) {
      const distId = foundDist.id || foundDist._id;
      const stId = foundState.id || foundState._id;
      dispatch(getAvailableKitData({ districtId: distId, stateId: stId }));
      dispatch(fetchLiveInventory({ districtId: distId }));
    }

    dispatch(
      setAlert({
        type: "success",
        message: t("pincode_alert_set_manual", {
          district: foundDist.name,
          state: foundState.name,
        }),
      })
    );

    if (onClose) onClose();
  };

  const handleDismiss = () => {
    if (locationSource !== "manual" && locationSource !== "account") {
      dispatch(incrementLocationPopupDismiss());
      dispatch(detectLocationByIp());
    }
    if (onClose) onClose();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleDismiss}
      title={t("pincode_modal_title")}
      size="md"
    >
      <div className="space-y-5">
        {/* Notice Info + Auto-Detect IP Button */}
        <div className="p-3 bg-primary-50 dark:bg-primary-950/40 border border-primary-200 dark:border-primary-800 rounded-xl flex items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <FiMapPin className="text-primary-600 dark:text-primary-400 mt-0.5 shrink-0 text-base" />
            <p className="text-xs text-text-secondary leading-relaxed">
              {t("pincode_intro_notice")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleAutoDetectIp}
            disabled={detectingIp}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary text-white text-[11px] font-bold hover:bg-primary-600 disabled:opacity-60 cursor-pointer"
          >
            <FiNavigation size={12} />
            {detectingIp ? t("pincode_detecting") : t("pincode_auto_fetch")}
          </button>
        </div>

        {/* Tab Toggle */}
        <div className="flex rounded-xl bg-surface-hover p-1 border border-border">
          <button
            type="button"
            onClick={() => setActiveTab("pincode")}
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
              activeTab === "pincode"
                ? "bg-white dark:bg-surface text-primary shadow-xs"
                : "text-text-muted hover:text-text-primary"
            }`}
          >
            {t("pincode_tab_pin")}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("state_district")}
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
              activeTab === "state_district"
                ? "bg-white dark:bg-surface text-primary shadow-xs"
                : "text-text-muted hover:text-text-primary"
            }`}
          >
            {t("pincode_tab_manual")}
          </button>
        </div>

        {/* TAB 1: PINCODE INPUT */}
        {activeTab === "pincode" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-text-primary block">
                {t("pincode_label")}
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <FiNavigation className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted text-sm" />
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder={t("pincode_placeholder")}
                    value={pincodeInput}
                    onChange={handlePincodeChange}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleCheckPincode();
                      }
                    }}
                    className="w-full h-11 pl-10 pr-4 bg-surface border border-border focus:border-primary-500 rounded-xl text-sm font-bold tracking-widest text-text-primary outline-none transition-colors"
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => handleCheckPincode()}
                  disabled={checkingPin || !pincodeInput}
                  className="font-bold shrink-0 px-5"
                >
                  {checkingPin ? t("pincode_checking") : t("pincode_verify_btn")}
                </Button>
              </div>
            </div>

            {/* Error Message */}
            {pincodeError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
                <FiAlertCircle className="shrink-0 text-sm" />
                <span>{pincodeError}</span>
              </div>
            )}

            {/* Pincode Match Result Card */}
            {pincodeResult && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500/40 rounded-2xl space-y-3 animate-fadeIn">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center font-black">
                      <FiCheckCircle size={18} />
                    </div>
                    <div>
                      <h4 className="font-black text-sm text-text-primary">
                        {t("pincode_serviceable_title", { pin: pincodeResult.pincode })}
                      </h4>
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 font-bold mt-0.5">
                        {pincodeResult.district?.name}, {pincodeResult.state?.name}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    {t("pincode_active_hub")}
                  </span>
                </div>

                <div className="flex items-center gap-4 text-[11px] text-text-secondary pt-1 border-t border-emerald-200 dark:border-emerald-800/50">
                  <span className="flex items-center gap-1">
                    <FiTruck className="text-emerald-600 dark:text-emerald-400" /> {t("pincode_direct_delivery")}
                  </span>
                  <span className="flex items-center gap-1">
                    <FiAward className="text-amber-500" /> {t("pincode_regional_bestsellers")}
                  </span>
                </div>

                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => handleApplyPincodeResult(pincodeResult)}
                  className="w-full font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer"
                >
                  {t("pincode_deliver_to", { district: pincodeResult.district?.name })} &rarr;
                </Button>
              </div>
            )}

            {/* District-Scoped Pincodes (e.g., only Rajkot pincodes when Rajkot is detected/selected) */}
            {activeDistrictNameForPins && (loadingDistrictPincodes || districtPincodes.length > 0) && (
              <div className="p-3 rounded-xl bg-surface-hover/60 border border-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-text-primary">
                    {t("pincode_in_district", { district: activeDistrictNameForPins, count: districtPincodes.length })}
                  </span>
                  {loadingDistrictPincodes && (
                    <span className="text-[10px] text-text-muted">{t("pincode_loading")}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {districtPincodes.slice(0, 20).map((pin) => (
                    <button
                      key={pin}
                      type="button"
                      onClick={() => {
                        setPincodeInput(pin);
                        handleCheckPincode(pin);
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        pincodeInput === pin
                          ? "bg-primary text-white border-primary"
                          : "bg-surface text-text-secondary border-border hover:border-primary/50 hover:text-text-primary"
                      }`}
                    >
                      {pin} — {activeDistrictNameForPins}
                    </button>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

        {/* TAB 2: MANUAL STATE & DISTRICT */}
        {activeTab === "state_district" && (
          <div className="space-y-4">
            {/* State Select */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-text-primary block">
                {t("pincode_select_state")}
              </label>
              <DropdownWithSearchInput
                value={manualState}
                onChange={(val) => {
                  if (isEpcUser && statesList.length <= 1) return;
                  setManualState(val);
                  setManualDistrict("");
                }}
                disabled={isEpcUser && statesList.length <= 1}
                options={statesList.map((s) => ({
                  value: (s.id || s._id).toString(),
                  text: s.name,
                }))}
                placeholder={t("pincode_choose_state")}
                searchPlaceholder={t("pincode_search_state")}
                className="w-full"
                triggerClassName="h-11 text-xs font-semibold"
                mobileBottomSheet
                sheetTitle={t("pincode_select_state")}
              />
            </div>

            {/* District Select */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-text-primary block">
                {t("pincode_select_district")}
              </label>
              <DropdownWithSearchInput
                value={manualDistrict}
                onChange={(val) => setManualDistrict(val)}
                disabled={!manualState}
                options={districtsList.map((d) => ({
                  value: (d.id || d._id).toString(),
                  text: d.name,
                }))}
                placeholder={t("pincode_choose_district")}
                searchPlaceholder={t("pincode_search_district")}
                className="w-full"
                triggerClassName="h-11 text-xs font-semibold"
                mobileBottomSheet
                sheetTitle={t("pincode_select_district")}
              />
            </div>

            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={handleApplyManual}
              disabled={!manualState || !manualDistrict}
              className="w-full font-bold mt-2"
            >
              {t("pincode_apply_manual_btn")}
            </Button>
            {/* District-Scoped Pincodes (e.g., only Rajkot pincodes when Rajkot is detected/selected) */}
            {activeDistrictNameForPins && (loadingDistrictPincodes || districtPincodes.length > 0) && (
              <div className="p-3 rounded-xl bg-surface-hover/60 border border-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-text-primary">
                    {t("pincode_in_district", { district: activeDistrictNameForPins, count: districtPincodes.length })}
                  </span>
                  {loadingDistrictPincodes && (
                    <span className="text-[10px] text-text-muted">{t("pincode_loading")}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {districtPincodes.slice(0, 20).map((pin) => (
                    <button
                      key={pin}
                      type="button"
                      onClick={() => {
                        setPincodeInput(pin);
                        handleCheckPincode(pin);
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        pincodeInput === pin
                          ? "bg-primary text-white border-primary"
                          : "bg-surface text-text-secondary border-border hover:border-primary/50 hover:text-text-primary"
                      }`}
                    >
                      {pin} — {activeDistrictNameForPins}
                    </button>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

        {/* Current Active Location Display */}
        <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-text-secondary">
          <span>{t("pincode_current_label")}</span>
          <span className="font-bold text-text-primary flex items-center gap-1">
            <FiMapPin className="text-primary-500" />
            {selectedDistrict?.name
              ? `${selectedPincode ? `${selectedPincode} - ` : ""}${selectedDistrict.name}, ${selectedState?.name || t("pincode_india_fallback")}`
              : t("pincode_all_india")}
          </span>
        </div>
      </div>
    </Dialog>
  );
}

