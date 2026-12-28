import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import axiosInstance from "@/utils/axiosInstance";
import useSmartAutoRefresh from "@/hooks/useSmartAutoRefresh";
import CartCouponsPanel from "./CartCouponsPanel";
import {
    FiGrid, FiList, FiSearch, FiX, FiShoppingCart,
    FiDollarSign, FiTag, FiPackage, FiPercent, FiTruck,
    FiShield, FiAward, FiStar, FiHome, FiZap,
    FiTrendingUp, FiPieChart, FiLock, FiLayers, FiChevronRight,
    FiChevronUp, FiChevronDown
} from 'react-icons/fi';
import { FaGem, FaSolarPanel } from "react-icons/fa";
import { useSelector, useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { selectCartGroupedByMilestones, getCartItemOrderType } from "@/features/slice";
import { hasPermission } from "@/utils/permissions";
import SelectedKitCard from "@/Pages/dashboard/components/SelectedKitCard";
import KitCard from "@/Pages/dashboard/components/KitCard";
import Dialog from "@/Components/Dialog";
import GstVerificationDialog from "@/Components/GstVerificationDialog";
import Button from "@/Components/Button";
import IconButton from "@/Components/IconButton";
import Dropdown from "@/Components/Dropdown";
import CustomInput from "@/Components/CustomInput";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/i18n/LanguageContext";

const resolveImageUrl = (url) => {
    if (!url) return null;
    if (url.includes("localhost:3001")) {
        return url.replace("localhost:3001", "localhost:5000");
    }
    if (url.startsWith("/")) {
        return `http://localhost:5000${url}`;
    }
    return url;
};

export default function PreConfiguredKitOrderCart() {
    const { t } = useLanguage();
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const cart = useSelector((state) => state.slice.cart);
    const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
    const selectedState = useSelector((state) => state.slice.selectedState);
    const { user } = useSelector((state) => state.auth_slice);
    const [selected, setSelected] = useState(null);
    const [activeOffers, setActiveOffers] = useState([]);

    // Sub-account permissions check
    const canCheckout = hasPermission(user, 'can_checkout');
    const [submittingApproval, setSubmittingApproval] = useState(false);
    const [latestApproval, setLatestApproval] = useState(null);
    const approvalFetchSeqRef = useRef(0);

    const buildCartSig = (items = []) =>
        (Array.isArray(items) ? items : [])
            .map((it) => {
                const id = String(it.id || it._id || it.kitName || "").trim();
                const qty = Number(it.qty || it.quantity || 1);
                const variant = String(it.variant_id ?? it.variantIndex ?? "").trim();
                const tier = String(it.productTier || it.orderTier || "").trim().toLowerCase();
                return `${id}:${qty}:${variant}:${tier}`;
            })
            .sort()
            .join("|");

    const activeApprovalStateId = String(
        selectedState?.id || selectedState?._id || user?.registeredStates?.[0]?.id || user?.registeredStates?.[0]?._id || ""
    );
    const currentCartSig = useMemo(() => buildCartSig(cart), [cart]);
    const currentUserId = String(user?.id || user?._id || "");

    const matchedApproval = useMemo(() => {
        if (!latestApproval || !currentCartSig) return null;
        if (buildCartSig(latestApproval.cart_snapshot) !== currentCartSig) return null;
        if (activeApprovalStateId && latestApproval.state_id && String(latestApproval.state_id) !== activeApprovalStateId) {
            return null;
        }
        return latestApproval;
    }, [latestApproval, currentCartSig, activeApprovalStateId]);

    const fetchCartApprovalStatus = async () => {
        const reqSeq = ++approvalFetchSeqRef.current;
        if (canCheckout || !user || !currentCartSig) {
            setLatestApproval(null);
            return;
        }
        try {
            const res = await axiosInstance.get("/india/v1/shop/epc/cart-approvals");
            if (reqSeq !== approvalFetchSeqRef.current) return;
            if (res.data?.success) {
                const list = res.data.approvals || [];
                const matching = list.find((a) => {
                    if (buildCartSig(a.cart_snapshot) !== currentCartSig) return false;
                    if (activeApprovalStateId && a.state_id && String(a.state_id) !== activeApprovalStateId) {
                        return false;
                    }
                    return true;
                }) || null;
                setLatestApproval(matching);
            }
        } catch {
            // silent fail
        }
    };

    useEffect(() => {
        fetchCartApprovalStatus();
    }, [canCheckout, currentUserId, currentCartSig, activeApprovalStateId]);

    useSmartAutoRefresh(["epcs", "orders", "notifications", "warehouses"], () => {
        fetchCartApprovalStatus();
    });

    const handleSubmitCartForApproval = async () => {
        const stateId = activeApprovalStateId;
        if (!stateId) {
            dispatch(setAlert({ type: "error", message: t("pkc_err_select_state_first") }));
            return;
        }
        setSubmittingApproval(true);
        try {
            const eligRes = await axiosInstance.get(`/india/v1/shop/checkout/eligible-warehouses?state_id=${stateId}`);
            const whList = eligRes.data?.warehouses || [];
            const targetWh = whList.find((w) => w.is_default) || whList[0];
            if (!targetWh?._id) {
                dispatch(setAlert({ type: "error", message: t("pkc_err_no_wh_state") }));
                return;
            }
            const grandTotal = Number(cartTotals?.total || 0) || cart.reduce((acc, item) => {
                const qty = Number(item.qty || item.quantity || 1);
                const price = Number(item.ourPrice || item.finalPrice || item.price || item.unitPrice || item.selling_price_inr || 0);
                const delivery = Number(item.delivery_cost || 0);
                return acc + price * qty + delivery;
            }, 0);
            const res = await axiosInstance.post("/india/v1/shop/epc/cart-approvals", {
                state_id: stateId,
                warehouse_id: targetWh._id,
                cart_snapshot: cart,
                pricing_snapshot: {
                    grand_total: grandTotal,
                    subtotal_excl_gst: Number(cartTotals?.subtotalExcludingGst || 0),
                    gst_rate: Number(cartTotals?.gstRate || 5),
                    gst_amount: Number(cartTotals?.gstAmount || 0),
                    delivery_freight: Number(cartTotals?.totalDeliveryFreight || 0),
                    total_market_price: Number(cartTotals?.totalMarketPrice || 0),
                    total_savings: Number(cartTotals?.totalSavings || 0),
                    avg_discount: Number(cartTotals?.avgDiscount || 0),
                    total_kits: Number(cartTotals?.totalKits || cart.length),
                    total_items: Number(cartTotals?.totalItems || 0),
                },
            });
            if (res.data?.success) {
                setLatestApproval(res.data.approval || null);
                dispatch(setAlert({ type: "success", message: t("pkc_alert_approval_sent") }));
            }
        } catch (err) {
            if (err.response?.status === 409 && err.response?.data?.existing_approval) {
                setLatestApproval(err.response.data.existing_approval);
            }
            dispatch(setAlert({ type: "error", message: err.response?.data?.message || t("pkc_err_approval_fail") }));
        } finally {
            setSubmittingApproval(false);
        }
    };

    // Grouped milestone policies
    const milestoneGroups = useSelector(selectCartGroupedByMilestones);
    const hasMultipleMilestones = milestoneGroups.length > 1;
    const hasMixedOrderTypes = useMemo(
        () => Array.from(new Set((cart || []).map(getCartItemOrderType))).length > 1,
        [cart]
    );
    const [pendingTargetGroupKey, setPendingTargetGroupKey] = useState(null);

    // GST State Verification
    const [showGstDialog, setShowGstDialog] = useState(false);
    const [gstStateId, setGstStateId] = useState("");
    const [mobileFooterExpanded, setMobileFooterExpanded] = useState(false);
    const knownPersonalIdsRef = useRef(new Set());

    const buildCheckoutUrl = (targetGroupKey = null) => {
        return targetGroupKey
            ? `/checkout?milestone_group=${encodeURIComponent(targetGroupKey)}`
            : "/checkout";
    };

    const handleProceedToCheckout = async (targetGroupKey = null) => {
        if (!canCheckout) {
            dispatch(setAlert({
                type: 'error',
                message: t("pkc_err_no_checkout_perm")
            }));
            return;
        }
        if (hasMixedOrderTypes) {
            dispatch(setAlert({
                type: 'error',
                message: "Loose Order, Bulk Order, and Trial Kit orders cannot be checked out together. Please keep only one order type in your cart before proceeding.",
            }));
            return;
        }

        const stateId = selectedState?.id || selectedState?._id;
        if (stateId) {
            try {
                const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
                const res = await axios.get(`${apiBase}/india/v1/shop/gst/status?state_id=${stateId}`, { withCredentials: true });
                if (res.data?.success && !res.data.verified) {
                    setGstStateId(stateId);
                    setPendingTargetGroupKey(targetGroupKey);
                    setShowGstDialog(true);
                    return;
                }
            } catch (err) {
                console.error("GST checkout check failed:", err);
            }
        }
        navigate(buildCheckoutUrl(targetGroupKey));
    };

    const handleGstVerified = () => {
        setShowGstDialog(false);
        navigate(buildCheckoutUrl(pendingTargetGroupKey));
    };

    const [checkoutSettings, setCheckoutSettings] = useState({
        enable_checkout_timer: true,
        checkout_timer_duration: 20,
        gst_rate: 12
    });

    const fetchSettings = useCallback(async () => {
        try {
            const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
            const res = await axios.get(`${apiBase}/india/v1/shop/checkout-settings`);
            if (res.data?.success && res.data.data) {
                setCheckoutSettings(res.data.data);
            }
        } catch (err) {
            console.error("Failed to load checkout settings", err);
        }
    }, []);

    useEffect(() => {
        fetchSettings();
    }, [fetchSettings]);

    useSmartAutoRefresh(
        ["kits", "variants", "cluster_pricing", "coupons", "feature_flags", "warehouses", "orders", "epcs", "kyc"],
        () => {
            fetchSettings();
        }
    );

    useEffect(() => {
        const fetchActiveOffers = async () => {
            try {
                const distId = selectedDistrict?._id || selectedDistrict?.id || "";
                const epcId = user?._id || user?.id || user?.account_id || "";
                const res = await axiosInstance.get(
                    `/india/v1/shop/active-offers?district_id=${distId}&epc_id=${epcId}`
                );
                if (res.data?.success) {
                    const list = res.data.data || [];
                    setActiveOffers(list);

                    // Notify EPC immediately if a new Personal EPC Coupon arrives
                    const personalList = list.filter((o) => o.is_personal_epc_offer && !o.already_used_by_me);
                    const newPersonal = personalList.find((o) => !knownPersonalIdsRef.current.has(String(o._id)));
                    if (newPersonal && knownPersonalIdsRef.current.size >= 0) {
                        if (knownPersonalIdsRef.current.size > 0 || personalList.length > 0) {
                            dispatch(setAlert({
                                type: "success",
                                message: t("pkc_alert_personal_offer", { code: newPersonal.coupon_code })
                            }));
                        }
                    }
                    personalList.forEach((o) => knownPersonalIdsRef.current.add(String(o._id)));
                }
            } catch (error) {
                console.error("Error loading offers in cart:", error);
            }
        };
        fetchActiveOffers();
        const id = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState === "visible") {
                fetchActiveOffers();
            }
        }, 5000);
        return () => clearInterval(id);
    }, [selectedDistrict, user?._id, user?.id, dispatch]);

    const bundleOffer = useMemo(() => {
        return activeOffers.find(o => o.offer_type === 'bundle');
    }, [activeOffers]);
    const [selectedKit, setSelectedKit] = useState(null);
    const [searchTerm, setSearchTerm] = useState("");
    const [viewMode, setViewMode] = useState("grid");
    const [sortBy, setSortBy] = useState("default");
    const [showSummary, setShowSummary] = useState(true);

    // Sort options for dropdown
    const sortOptions = useMemo(() => [
        { value: "default", text: t("pkc_sort_default") },
        { value: "price-low", text: t("pkc_sort_price_low") },
        { value: "price-high", text: t("pkc_sort_price_high") },
        { value: "capacity", text: t("pkc_sort_capacity") },
        { value: "discount", text: t("pkc_sort_discount") },
        { value: "savings", text: t("pkc_sort_savings") },
        { value: "name-asc", text: t("pkc_sort_name_asc") },
        { value: "name-desc", text: "Name: Z to A" },
    ], [t]);

    const finalKits = useMemo(() => {
        let result = [...cart];

        // Apply search filter
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            result = result.filter(
                (k) =>
                    k.kitName?.toLowerCase().includes(term) ||
                    k.usageType?.toLowerCase().includes(term) ||
                    k.productTier?.toLowerCase().includes(term) ||
                    k.description?.toLowerCase().includes(term) ||
                    k.capacityKW?.toString().includes(term)
            );
        }

        // Apply sorting
        if (sortBy === "price-low") {
            result.sort((a, b) => a.ourPrice - b.ourPrice);
        } else if (sortBy === "price-high") {
            result.sort((a, b) => b.ourPrice - a.ourPrice);
        } else if (sortBy === "capacity") {
            result.sort((a, b) => b.capacityKW - a.capacityKW);
        } else if (sortBy === "discount") {
            result.sort((a, b) => {
                const discountA = ((a.marketPrice - a.ourPrice) / a.marketPrice) * 100;
                const discountB = ((b.marketPrice - b.ourPrice) / b.marketPrice) * 100;
                return discountB - discountA;
            });
        } else if (sortBy === "savings") {
            result.sort((a, b) => {
                const savingsA = (a.marketPrice - a.ourPrice) * a.qty;
                const savingsB = (b.marketPrice - b.ourPrice) * b.qty;
                return savingsB - savingsA;
            });
        } else if (sortBy === "name-asc") {
            result.sort((a, b) => a.kitName.localeCompare(b.kitName));
        } else if (sortBy === "name-desc") {
            result.sort((a, b) => b.kitName.localeCompare(a.kitName));
        }

        return result;
    }, [cart, searchTerm, sortBy]);

    const getTaxBreakdown = (amount) => {
        const fallbackRate = Number(checkoutSettings.gst_rate ?? 12);
        let taxable = 0;
        let gstAmount = 0;

        cart.forEach((kit) => {
            const itemValue = (kit.qty * kit.ourPrice);
            const itemGstRate = Number(kit.gstRate ?? kit.gst_rate ?? kit.pricing?.gstRate ?? kit.pricing?.gst_rate ?? kit.tax_pct ?? fallbackRate);
            const itemTaxable = Math.round(itemValue / (1 + (itemGstRate / 100)));
            const itemGst = Math.max(0, itemValue - itemTaxable);
            taxable += itemTaxable;
            gstAmount += itemGst;
        });

        const effectiveRate = taxable > 0
            ? Number(((gstAmount / taxable) * 100).toFixed(2))
            : fallbackRate;

        return {
            taxable: Math.round(amount > 0 ? (amount / (1 + (effectiveRate / 100))) : taxable),
            gstAmount: Math.max(0, amount - (amount > 0 ? (amount / (1 + (effectiveRate / 100))) : taxable)),
            gstRate: effectiveRate
        };
    };

    // Calculate cart totals with detailed breakdown
    const cartTotals = useMemo(() => {
        const totalDeliveryFreight = cart.reduce(
            (sum, kit) => sum + (Number(kit.delivery_cost) || 0),
            0
        );
        const itemsTotal = cart.reduce((sum, kit) => sum + (kit.qty * kit.ourPrice), 0);
        const total = itemsTotal + totalDeliveryFreight;
        const totalMarketPrice = cart.reduce((sum, kit) => sum + (kit.qty * kit.marketPrice), 0) + totalDeliveryFreight;
        const savings = totalMarketPrice - total;
        const totalItems = cart.reduce((sum, kit) => sum + kit.qty, 0);
        const totalKits = cart.length;

        // Calculate by specific Solar Kit
        const kitBreakdown = cart.reduce((acc, kit) => {
            const key = kit.cartItemId || kit.id || kit.kitName;
            const kitName = kit.kitName || kit.name || kit.title || "Solar Kit";
            const cap = kit.capacityKW || kit.capacity_kw || null;
            const unitPrice = Number(kit.ourPrice || kit.selling_price_inr || 0);
            const mPrice = Number(kit.marketPrice || unitPrice);
            const qty = Number(kit.qty || 1);
            const tier = kit.productTier || 'Basic';
            const img = kit.kitImage || kit.image_url || kit.image || (kit.variants?.[kit.variantIndex]?.image) || null;

            if (!acc[key]) {
                acc[key] = {
                    id: kit.id,
                    name: kitName,
                    capacityKW: cap,
                    tier: tier,
                    tierColor: kit.tierColor || null,
                    systemType: kit.systemType || kit.system_type || "",
                    image: img,
                    unitPrice: unitPrice,
                    count: 0,
                    total: 0,
                    savings: 0,
                };
            }
            acc[key].count += qty;
            acc[key].total += qty * unitPrice;
            acc[key].savings += Math.max(0, qty * (mPrice - unitPrice));
            return acc;
        }, {});

        // Calculate by tier
        const tierBreakdown = cart.reduce((acc, kit) => {
            const tier = kit.productTier?.toLowerCase() || 'basic';
            if (!acc[tier]) {
                acc[tier] = {
                    count: 0,
                    total: 0,
                    items: 0,
                    savings: 0,
                    tierColor: kit.tierColor || null
                };
            }
            acc[tier].count += kit.qty;
            acc[tier].items += 1;
            acc[tier].total += kit.qty * kit.ourPrice;
            acc[tier].savings += kit.qty * (kit.marketPrice - kit.ourPrice);
            return acc;
        }, {});

        // Calculate total delivery savings
        const totalDeliverySavings = cart.reduce(
            (sum, kit) => sum + (kit.includedDeliveryCharge || 0) * kit.qty,
            0
        );

        // Calculate by usage type
        const usageBreakdown = cart.reduce((acc, kit) => {
            const type = kit.usageType?.toLowerCase() || 'other';
            if (!acc[type]) {
                acc[type] = { count: 0, total: 0, savings: 0 };
            }
            acc[type].count += kit.qty;
            acc[type].total += kit.qty * kit.ourPrice;
            acc[type].savings += kit.qty * (kit.marketPrice - kit.ourPrice);
            return acc;
        }, {});

        const totalSavings = savings + totalDeliverySavings;
        // Calculate average discount
        const avgDiscount = totalMarketPrice > 0
            ? ((totalSavings / totalMarketPrice) * 100).toFixed(1)
            : 0;
        const { taxable: subtotalExcludingGst, gstAmount, gstRate } = getTaxBreakdown(itemsTotal);

        return {
            total,
            itemsTotal,
            totalMarketPrice,
            savings,
            totalSavings,
            totalItems,
            totalKits,
            avgDiscount,
            kitBreakdown,
            tierBreakdown,
            usageBreakdown,
            totalDeliverySavings,
            totalDeliveryFreight,
            gstRate,
            subtotalExcludingGst,
            gstAmount
        };
    }, [cart, checkoutSettings.gst_rate]);

    const totalKitsQuantity = useMemo(() => {
        return cart.reduce((sum, kit) => sum + kit.qty, 0);
    }, [cart]);

    useEffect(() => {
        setSelectedKit(selected ? cart.find((k) => k.cartItemId === selected) : null);
    }, [selected, cart]);

    const clearAllFilters = () => {
        setSearchTerm("");
        setSortBy("default");
    };

    // Tier badge colors using theme
    const getTierColor = (tier) => {
        switch (tier?.toLowerCase()) {
            case 'premium':
                return 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30';
            case 'standard':
                return 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30';
            default:
                return 'text-text-secondary bg-gray-50 dark:bg-surface border-border';
        }
    };

    // Usage type badge colors
    const getUsageTypeColor = (type) => {
        switch (type?.toLowerCase()) {
            case 'residential':
                return 'bg-success/10 text-success border border-success/30';
            case 'commercial':
                return 'bg-warning/10 text-warning border border-warning/30';
            case 'industrial':
                return 'bg-primary/10 text-primary dark:text-info border border-primary/30';
            default:
                return 'bg-primary/10 dark:bg-primary/15 text-primary dark:text-info border border-primary/30 dark:border-info/30';
        }
    };

    return (
        <div className="min-h-screen">
            {/* Enhanced Header with Theme Gradient and Stats */}
            <div className="gradient-primary rounded-2xl shadow-xl mb-6">
                <div className="mx-auto px-6 py-6 lg:py-7">
                    <div className="flex flex-col gap-6">
                        <div>
                            <div className="flex items-center gap-3 mb-2">
                                <div className="bg-white/20 backdrop-blur-sm p-3 rounded-2xl border border-white/20 shadow-xs">
                                    <FaSolarPanel className="text-white text-2xl" />
                                </div>
                                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">
                                    {t("pkc_hero_title")}
                                </h1>
                            </div>
                            <p className="text-white/85 text-sm sm:text-base max-w-2xl font-normal leading-relaxed">
                                {t("pkc_hero_subtitle")}
                            </p>

                            {/* Quick Stats Cards */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mt-6">
                                <div className="bg-white/15 backdrop-blur-md px-4 py-3.5 rounded-2xl border border-white/25 shadow-xs flex flex-col justify-center min-h-[76px] transition-all hover:bg-white/20">
                                    <div className="flex items-center gap-2 mb-1.5">
                                        <div className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                                            <FiPackage className="text-white text-xs" />
                                        </div>
                                        <span className="text-white/80 text-[11px] font-semibold uppercase tracking-wider">{t("pkc_stat_total_kits")}</span>
                                    </div>
                                    <p className="text-white font-black text-xl sm:text-2xl tracking-tight leading-tight pl-0.5">
                                        {cartTotals.totalKits}
                                    </p>
                                </div>

                                <div className="bg-white/15 backdrop-blur-md px-4 py-3.5 rounded-2xl border border-white/25 shadow-xs flex flex-col justify-center min-h-[76px] transition-all hover:bg-white/20">
                                    <div className="flex items-center gap-2 mb-1.5">
                                        <div className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                                            <FiShoppingCart className="text-white text-xs" />
                                        </div>
                                        <span className="text-white/80 text-[11px] font-semibold uppercase tracking-wider">{t("pkc_stat_total_items")}</span>
                                    </div>
                                    <p className="text-white font-black text-xl sm:text-2xl tracking-tight leading-tight pl-0.5">
                                        {cartTotals.totalItems}
                                    </p>
                                </div>

                                <div className="bg-white/15 backdrop-blur-md px-4 py-3.5 rounded-2xl border border-white/25 shadow-xs flex flex-col justify-center min-h-[76px] transition-all hover:bg-white/20">
                                    <div className="flex items-center gap-2 mb-1.5">
                                        <div className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                                            <FiDollarSign className="text-white text-xs" />
                                        </div>
                                        <span className="text-white/80 text-[11px] font-semibold uppercase tracking-wider">{t("pkc_stat_cart_value")}</span>
                                    </div>
                                    <p className="text-white font-black text-lg sm:text-xl xl:text-2xl tracking-tight leading-tight truncate pl-0.5" title={`₹${cartTotals.total.toLocaleString("en-IN")}`}>
                                        ₹{cartTotals.total.toLocaleString("en-IN")}
                                    </p>
                                </div>

                                {cartTotals.totalSavings > 0 ? (
                                    <div className="bg-emerald-500/30 backdrop-blur-md px-4 py-3.5 rounded-2xl border border-emerald-400/40 shadow-xs flex flex-col justify-center min-h-[76px] transition-all hover:bg-emerald-500/35">
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <div className="w-6 h-6 rounded-lg bg-emerald-400/25 flex items-center justify-center shrink-0">
                                                <FiPercent className="text-emerald-200 text-xs" />
                                            </div>
                                            <span className="text-emerald-100 text-[11px] font-semibold uppercase tracking-wider">{t("pkc_stat_you_save")}</span>
                                        </div>
                                        <p className="text-white font-black text-lg sm:text-xl xl:text-2xl tracking-tight leading-tight truncate pl-0.5" title={`₹${cartTotals.totalSavings.toLocaleString("en-IN")}`}>
                                            ₹{cartTotals.totalSavings.toLocaleString("en-IN")}
                                        </p>
                                    </div>
                                ) : (
                                    <div className="bg-white/10 backdrop-blur-md px-4 py-3.5 rounded-2xl border border-white/15 shadow-xs flex flex-col justify-center min-h-[76px]">
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <div className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                                                <FiPercent className="text-white/60 text-xs" />
                                            </div>
                                            <span className="text-white/60 text-[11px] font-semibold uppercase tracking-wider">{t("pkc_stat_savings")}</span>
                                        </div>
                                        <p className="text-white/80 font-bold text-sm sm:text-base tracking-tight leading-tight pl-0.5">
                                            {t("pkc_standard_pricing")}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Enhanced Search + Controls */}
            <div className="bg-surface rounded-xl shadow-sm border border-border p-6 mb-6">
                {/* Results Count and Quick Summary */}
                <div className="mb-4 flex items-center justify-between">
                    <p className="text-text-secondary">
                        {t("pkc_showing_count", { shown: finalKits.length, total: cart.length })}
                    </p>

                    {/* Quick Summary Badge */}
                    {cartTotals.totalSavings > 0 && (
                        <div className="bg-success-soft text-success px-4 py-2 rounded-full text-sm font-semibold border border-success/30 flex items-center gap-2">
                            <FiTag size={14} />
                            <span>{t("pkc_quick_save_badge", { amt: cartTotals.totalSavings.toLocaleString("en-IN"), pct: cartTotals.avgDiscount })}</span>
                        </div>
                    )}
                </div>
                <div className="flex flex-col lg:flex-row gap-4 items-start lg:items-center">
                    {/* Search Bar using CustomInput */}
                    <div className="relative flex-1 w-full">
                        <CustomInput
                            type="text"
                            name="search"
                            placeholder={t("pkc_search_placeholder")}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full"
                            leftIcon={<FiSearch size={20} />}
                            rightIcon={searchTerm && (
                                <IconButton
                                    onClick={() => setSearchTerm("")}
                                    variant="ghost"
                                    size="sm"
                                    className="bg-surface hover:bg-surface-hover"
                                >
                                    <FiX size={18} className="text-text-primary dark:text-info" />
                                </IconButton>
                            )}
                        />
                    </div>

                    {/* View Toggle */}
                    <div className="flex bg-surface-hover rounded-xl p-1 border border-border">
                        <IconButton
                            onClick={() => setViewMode("grid")}
                            variant={viewMode === "grid" ? "primary" : "ghost"}
                            size="sm"
                            className={`rounded-lg ${viewMode === "grid" ? "bg-surface shadow-sm text-primary dark:text-info" : "text-text-secondary"}`}
                            title={t("store_grid_view")}
                        >
                            <FiGrid size={20} />
                        </IconButton>
                        <IconButton
                            onClick={() => setViewMode("list")}
                            variant={viewMode === "list" ? "primary" : "ghost"}
                            size="sm"
                            className={`rounded-lg ${viewMode === "list" ? "bg-surface shadow-sm text-primary dark:text-info" : "text-text-secondary"}`}
                            title={t("store_list_view")}
                        >
                            <FiList size={20} />
                        </IconButton>
                    </div>

                    {/* Sort Dropdown using Dropdown component */}
                    <div className="w-full lg:w-64">
                        <Dropdown
                            value={sortBy}
                            onChange={setSortBy}
                            options={sortOptions}
                            placeholder={t("pkc_sort_placeholder")}
                            className="w-full"
                        />
                    </div>

                    {/* Toggle Summary Button */}
                    <Button
                        onClick={() => setShowSummary(!showSummary)}
                        variant="ghost"
                        size="md"
                        leftIcon={<FiPieChart size={18} />}
                        className="text-text-secondary hover:text-text-primary dark:text-info"
                    >
                        {showSummary ? t("pkc_hide_summary") : t("pkc_show_summary")}
                    </Button>
                </div>

                {/* Active Filters */}
                {(searchTerm || sortBy !== "default") && (
                    <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-border">
                        <span className="text-sm text-text-muted">{t("pkc_active_filters")}</span>
                        {searchTerm && (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-primary/10 text-primary dark:text-info rounded-full text-sm border border-primary/20">
                                <FiSearch size={14} />"{searchTerm}"
                                <button onClick={() => setSearchTerm("")} className="ml-1 hover:text-primary-hover">
                                    <FiX size={14} />
                                </button>
                            </span>
                        )}
                        {sortBy !== "default" && (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-surface-hover text-text-primary dark:text-info rounded-full text-sm border border-border">
                                {t("pkc_sort_chip", { label: sortOptions.find(opt => opt.value === sortBy)?.text })}
                                <button onClick={() => setSortBy("default")} className="ml-1 hover:text-text-secondary">
                                    <FiX size={14} />
                                </button>
                            </span>
                        )}
                        <Button
                            onClick={clearAllFilters}
                            variant="ghost"
                            size="sm"
                            className="text-text-secondary hover:text-text-primary dark:text-info"
                        >
                            {t("pkc_clear_all")}
                        </Button>
                    </div>
                )}
            </div>

            {/* Summary Section */}
            {showSummary && cart.length > 0 && (
                <div className="bg-surface rounded-xl shadow-sm border border-border p-6 mb-6">
                    <h3 className="text-lg font-bold text-text-primary dark:text-info mb-4 flex items-center gap-2">
                        <FiTrendingUp className="text-primary dark:text-info" size={20} />
                        {t("pkc_order_summary")}
                    </h3>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Kit Breakdown */}
                        <div className="bg-surface-hover rounded-xl p-4 border border-border">
                            <h4 className="font-semibold text-text-primary dark:text-info mb-3 flex items-center gap-2">
                                <FiPackage className="text-primary dark:text-info" size={16} />
                                {t("pkc_by_solar_kit")}
                            </h4>
                            <div className="space-y-3">
                                {Object.entries(cartTotals.kitBreakdown || {}).map(([key, data]) => {
                                    const hasCustomColor = !!data.tierColor;
                                    return (
                                        <div
                                            key={key}
                                            className={`p-3 rounded-lg border bg-surface ${hasCustomColor ? '' : getTierColor(data.tier?.toLowerCase())}`}
                                            style={hasCustomColor ? {
                                                borderColor: `${data.tierColor}40`,
                                                backgroundColor: `${data.tierColor}06`
                                            } : undefined}
                                        >
                                            <div className="flex items-start justify-between gap-2 mb-2">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {data.image ? (
                                                        <img
                                                            src={resolveImageUrl(data.image)}
                                                            alt={data.name}
                                                            className="w-10 h-10 object-contain rounded-lg border border-border/60 bg-white dark:bg-slate-800 shrink-0 p-1"
                                                            onError={(e) => { e.target.style.display = 'none'; }}
                                                        />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                                                            <FiPackage className="text-primary" size={18} />
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <h5 className="font-bold text-xs sm:text-sm text-text-primary dark:text-info truncate" title={data.name}>
                                                            {data.name}
                                                        </h5>
                                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-secondary mt-0.5">
                                                            {data.capacityKW && (
                                                                <span className="font-bold text-primary dark:text-info bg-primary/10 px-1.5 py-0.5 rounded text-[10px]">
                                                                    {data.capacityKW} KW
                                                                </span>
                                                            )}
                                                            {data.tier && (
                                                                <span className="capitalize px-1.5 py-0.5 bg-surface rounded text-[10px] border border-border/70 font-semibold">
                                                                    {t("pkc_tier_badge", { tier: data.tier })}
                                                                </span>
                                                            )}
                                                            {data.unitPrice > 0 && (
                                                                <span className="text-text-muted">{t("pkc_per_unit", { price: data.unitPrice.toLocaleString("en-IN") })}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span
                                                    className="text-xs font-bold bg-surface px-2.5 py-1 rounded-full shrink-0 border border-border text-text-primary dark:text-info"
                                                    style={hasCustomColor ? { color: data.tierColor, borderColor: `${data.tierColor}30`, borderWidth: '1px' } : undefined}
                                                >
                                                    {data.count === 1 ? t("kc_kit_singular", { count: data.count }) : t("kc_kit_plural", { count: data.count })}
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border/40">
                                                <div>
                                                    <span className="text-text-secondary">{t("pkc_value_label")}</span>
                                                    <span className="font-bold ml-1 text-text-primary dark:text-info">₹{data.total.toLocaleString("en-IN")}</span>
                                                </div>
                                                {data.savings > 0 ? (
                                                    <div>
                                                        <span className="text-text-secondary">{t("pkc_save_label")}</span>
                                                        <span className="font-bold ml-1 text-success">₹{data.savings.toLocaleString("en-IN")}</span>
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <span className="text-text-secondary">{t("pkc_pricing_label")}</span>
                                                        <span className="font-medium ml-1 text-text-muted">{t("pkc_special_price")}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Usage Type Breakdown */}
                        {Object.keys(cartTotals.usageBreakdown).length > 0 && (
                            <div className="bg-surface-hover rounded-xl p-4 border border-border">
                                <h4 className="font-semibold text-text-primary dark:text-info mb-3 flex items-center gap-2">
                                    <FiZap className="text-primary dark:text-info" size={16} />
                                    {t("pkc_by_category")}
                                </h4>
                                <div className="space-y-3">
                                    {Object.entries(cartTotals.usageBreakdown).map(([type, data]) => (
                                        <div key={type} className={`p-3 rounded-lg border bg-surface ${getUsageTypeColor(type)}`}>
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="font-semibold capitalize">{type}</span>
                                                <span className="text-sm font-bold bg-surface px-2 py-1 rounded-full">
                                                    {t("pkc_items_count", { count: data.count })}
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 text-sm">
                                                <div>
                                                    <span className="text-text-secondary">{t("pkc_value_label")}</span>
                                                    <span className="font-medium ml-1 text-text-primary dark:text-info">₹{data.total.toLocaleString("en-IN")}</span>
                                                </div>
                                                {data.savings > 0 && (
                                                    <div>
                                                        <span className="text-text-secondary">{t("pkc_save_label")}</span>
                                                        <span className="font-medium ml-1 text-success">₹{data.savings.toLocaleString("en-IN")}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Order Value & Financial Breakdown */}
                        <div className="bg-surface-hover rounded-xl p-4 border border-border flex flex-col justify-between">
                            <div>
                                <h4 className="font-semibold text-text-primary dark:text-info mb-3 flex items-center gap-2">
                                    <FiAward className="text-primary dark:text-info" size={16} />
                                    {t("pkc_breakdown_title")}
                                </h4>
                                <div className="space-y-2.5 text-xs sm:text-sm">
                                    {cartTotals.totalMarketPrice > cartTotals.total && (
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-text-secondary">{t("pkc_market_val")}</span>
                                            <span className="font-medium line-through text-text-muted">₹{cartTotals.totalMarketPrice.toLocaleString("en-IN")}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center">
                                        <span className="text-text-secondary">{t("pkc_subtotal_excl_gst")}</span>
                                        <span className="font-semibold text-text-primary dark:text-info">₹{cartTotals.subtotalExcludingGst.toLocaleString("en-IN")}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-text-secondary">{t("pkc_gst_row", { rate: cartTotals.gstRate })}</span>
                                        <span className="font-semibold text-text-primary dark:text-info">₹{cartTotals.gstAmount.toLocaleString("en-IN")}</span>
                                    </div>
                                    {cartTotals.totalDeliveryFreight > 0 && (
                                        <div className="flex justify-between items-center border-t border-border/50 pt-1.5">
                                            <span className="text-text-secondary flex items-center gap-1.5">
                                                <FiTruck className="text-primary dark:text-info" size={14} />
                                                <span>{t("pkc_delivery_charge")} {cart.find(k => k.delivery_pincode)?.delivery_pincode ? `(PIN ${cart.find(k => k.delivery_pincode).delivery_pincode})` : ''}:</span>
                                            </span>
                                            <span className="font-semibold text-primary dark:text-info">₹{cartTotals.totalDeliveryFreight.toLocaleString("en-IN")}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center border-t border-border pt-2 text-sm font-bold">
                                        <span className="text-text-primary dark:text-info">{t("pkc_total_payable")}</span>
                                        <span className="font-black text-primary dark:text-info text-base sm:text-lg">₹{cartTotals.total.toLocaleString("en-IN")}</span>
                                    </div>
                                </div>
                            </div>

                            {cartTotals.totalSavings > 0 ? (
                                <div className="mt-3 pt-2.5 border-t border-success/30 bg-emerald-500/10 p-2.5 rounded-lg flex items-center justify-between text-xs">
                                    <span className="font-bold text-success flex items-center gap-1">
                                        <FiPercent size={14} /> {t("pkc_direct_savings")}
                                    </span>
                                    <span className="font-black text-success text-sm">₹{cartTotals.totalSavings.toLocaleString("en-IN")}</span>
                                </div>
                            ) : (
                                <div className="mt-3 pt-2 border-t border-border/50 text-[11px] text-text-muted flex items-center gap-1.5">
                                    <FiShield className="text-primary" size={13} />
                                    <span>{t("pkc_warranty_note")}</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Mixed Order-Type Conflict Warning */}
            {hasMixedOrderTypes && (
                <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-rose-500/10 border-2 border-rose-500/40 flex items-start gap-4 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-rose-600 text-white shrink-0 mt-0.5 shadow-xs">
                        <FiLock size={20} />
                    </div>
                    <div className="flex-1">
                        <h4 className="font-black text-sm sm:text-base text-rose-700 dark:text-rose-300">
                            Separate Checkout Required for Different Order Types
                        </h4>
                        <p className="text-xs sm:text-sm text-rose-700/90 dark:text-rose-200 mt-1 leading-relaxed">
                            Loose Order, Bulk Order, and Trial Kit items cannot be checked out together in a single order. Please remove conflicting items so only one order type remains in your cart.
                        </p>
                    </div>
                </div>
            )}

            {/* Multiple Milestone Policy Notice */}
            {hasMultipleMilestones && (
                <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-primary/10 border border-amber-500/30 flex items-start gap-4 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0 mt-0.5 shadow-xs">
                        <FiLayers size={22} />
                    </div>
                    <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-black text-sm sm:text-base text-gray-900 dark:text-gray-100">
                                {t("pkc_multi_milestone_title")}
                            </h4>
                            <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-500 text-white uppercase tracking-wider">
                                {t("pkc_separate_cards_badge", { count: milestoneGroups.length })}
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-text-secondary mt-1.5 leading-relaxed">
                            {t("pkc_multi_milestone_desc")}
                        </p>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <div className="">
                {hasMultipleMilestones ? (
                    /* ── Multiple Milestone Policies: Separate Checkout Cards ── */
                    <div className="space-y-8">
                        {milestoneGroups.map((grp, gIndex) => {
                            const grpKits = finalKits.filter(k => (k.milestone_group_key || `adv_${k.payment_milestones?.advance_percentage || 30}_rem_${k.payment_milestones?.remaining_percentage || 70}`) === grp.groupKey);
                            if (grpKits.length === 0) return null;

                            return (
                                <div key={grp.groupKey} className="bg-surface rounded-2xl border-2 border-primary/25 dark:border-info/25 shadow-lg overflow-hidden transition-all hover:border-primary/40">
                                    {/* Card Master Header */}
                                    <div className="p-5 sm:p-6 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-5">
                                        <div className="space-y-2">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-primary text-white shadow-xs">
                                                    {t("pkc_checkout_card_num", { idx: gIndex + 1, total: milestoneGroups.length })}
                                                </span>
                                                <span className="text-xs font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 px-2.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700/60">
                                                    {grp.is_trial_order ? t("pkc_trial_100_upfront") : t("pkc_adv_rem_policy", { adv: grp.advance_percentage, rem: grp.remaining_percentage })}
                                                </span>
                                                {grp.is_trial_order && grp.items?.some(it => it.trial_source_order_type === "po_order") && (
                                                    <span className="text-[10px] font-black uppercase bg-amber-500 text-white px-2.5 py-0.5 rounded-full">
                                                        {t("kc_for_po_order")}
                                                    </span>
                                                )}
                                                {grp.is_trial_order && grp.items?.some(it => it.trial_source_order_type === "loose_order") && (
                                                    <span className="text-[10px] font-black uppercase bg-blue-600 text-white px-2.5 py-0.5 rounded-full">
                                                        {t("kc_for_loose_order")}
                                                    </span>
                                                )}
                                            </div>
                                            <h3 className="text-lg sm:text-xl font-black text-text-primary tracking-tight">
                                                {grp.policy_name}
                                            </h3>
                                            <p className="text-xs text-text-secondary max-w-xl leading-relaxed">
                                                {grp.is_trial_order
                                                    ? t("pkc_trial_pay_desc")
                                                    : t("pkc_milestone_pay_desc", { adv: grp.advance_percentage, rem: grp.remaining_percentage })
                                                }
                                            </p>
                                        </div>

                                        {/* Visual Progress Bar */}
                                        <div className="w-full md:w-72 bg-surface p-3.5 rounded-xl border border-border shadow-xs shrink-0">
                                            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                                                <span className="text-amber-600 dark:text-amber-400">{t("pkc_advance_short", { pct: grp.advance_percentage })}</span>
                                                <span className="text-primary dark:text-info">{t("pkc_balance_short", { pct: grp.remaining_percentage })}</span>
                                            </div>
                                            <div className="w-full bg-slate-200 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden flex">
                                                <div className="bg-amber-500 h-full transition-all duration-300" style={{ width: `${grp.advance_percentage}%` }} />
                                                <div className="bg-primary dark:bg-info h-full transition-all duration-300" style={{ width: `${grp.remaining_percentage}%` }} />
                                            </div>
                                            <div className="flex items-center justify-between text-[10px] text-text-muted mt-1">
                                                <span>{t("pkc_at_placement")}</span>
                                                <span>{t("kc_before_dispatch")}</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Kits in this Card */}
                                    <div className="p-5 sm:p-6">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                                            {grpKits.map((kit) => (
                                                <KitCard
                                                    key={kit.cartItemId || kit.id}
                                                    kit={kit}
                                                    selected={selectedKit?.cartItemId === kit.cartItemId}
                                                    setSelected={() => setSelected(kit.cartItemId || kit.id)}
                                                    viewMode="grid"
                                                    isCart={true}
                                                />
                                            ))}
                                        </div>
                                    </div>

                                    {/* Card Bottom Financial Summary & Direct Checkout Button */}
                                    <div className="p-5 sm:p-6 bg-surface-hover/80 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                                        <div className="flex items-center gap-6 sm:gap-8 flex-wrap">
                                            <div>
                                                <span className="text-xs text-text-muted font-medium">{t("pkc_card_value")}</span>
                                                <p className="text-xl sm:text-2xl font-black text-text-primary">
                                                    ₹{grp.grandTotal.toLocaleString("en-IN")}
                                                </p>
                                                <span className="text-[11px] text-text-secondary">
                                                    {t("pkc_kits_in_card", {
                                                        count: grp.totalItems,
                                                        unit: grp.totalItems === 1 ? t("kc_kit_singular", { count: grp.totalItems }) : t("kc_kit_plural", { count: grp.totalItems }),
                                                    })}
                                                </span>
                                            </div>
                                            <div className="h-10 w-px bg-border hidden sm:block" />
                                            <div>
                                                <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                                                    {t("pkc_adv_due_today", { pct: grp.advance_percentage })}
                                                </span>
                                                <p className="text-xl sm:text-2xl font-black text-amber-600 dark:text-amber-400">
                                                    ₹{grp.advanceAmount.toLocaleString("en-IN")}
                                                </p>
                                                <span className="text-[11px] text-text-muted">{t("pkc_payable_at_checkout")}</span>
                                            </div>
                                            <div className="h-10 w-px bg-border hidden sm:block" />
                                            <div>
                                                <span className="text-xs text-text-secondary font-medium">
                                                    {t("pkc_rem_on_dispatch", { pct: grp.remaining_percentage })}
                                                </span>
                                                <p className="text-lg sm:text-xl font-bold text-text-primary">
                                                    ₹{grp.remainingAmount.toLocaleString("en-IN")}
                                                </p>
                                                <span className="text-[11px] text-text-muted">{t("pkc_before_wh_dispatch")}</span>
                                            </div>
                                        </div>

                                        <div className="flex flex-col items-center lg:items-end gap-1.5 shrink-0">
                                            <Button
                                                onClick={() => handleProceedToCheckout(grp.groupKey)}
                                                variant="primary"
                                                size="lg"
                                                disabled={!canCheckout}
                                                rightIcon={<FiChevronRight size={20} />}
                                                className="shadow-lg px-8 py-3.5 shrink-0 text-sm font-bold"
                                            >
                                                {canCheckout ? t("pkc_proceed_card_n", { n: gIndex + 1 }) : t("pkc_checkout_restricted")}
                                            </Button>
                                            {!canCheckout && (
                                                matchedApproval?.status === "converted" ? (
                                                    <button
                                                        type="button"
                                                        disabled
                                                        className="px-4 py-2 rounded-xl text-xs font-extrabold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-not-allowed"
                                                    >
                                                        {t("pkc_payment_done_by", {
                                                            role: matchedApproval.converted_by_role === "epc_admin" ? t("pkc_epc_admin") : t("pkc_staff"),
                                                            name: matchedApproval.converted_by_name ? ` (${matchedApproval.converted_by_name})` : "",
                                                        })}
                                                    </button>
                                                ) : matchedApproval?.status === "approved" && (!matchedApproval.expires_at || new Date(matchedApproval.expires_at) > new Date()) ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/checkout?approval_id=${matchedApproval._id}`)}
                                                        className="px-4 py-2 rounded-xl text-xs font-extrabold shadow-md bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                                                    >
                                                        {t("pkc_approved_proceed")}
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={submittingApproval || matchedApproval?.status === "pending"}
                                                        onClick={handleSubmitCartForApproval}
                                                        className={`px-4 py-2 rounded-xl text-xs font-extrabold shadow-md transition ${matchedApproval?.status === "pending"
                                                            ? "bg-amber-600/80 text-white cursor-not-allowed"
                                                            : "bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white cursor-pointer"
                                                            }`}
                                                    >
                                                        {submittingApproval
                                                            ? t("pq_submitting")
                                                            : matchedApproval?.status === "pending"
                                                                ? t("pkc_pending_approval")
                                                                : matchedApproval?.status === "rejected"
                                                                    ? t("pkc_resubmit_approval")
                                                                    : t("pkc_submit_approval")}
                                                    </button>
                                                )
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    /* ── Normal View (Single Milestone Policy) ── */
                    <div className="flex flex-col lg:flex-row gap-6 items-start">
                        {/* Desktop Results */}
                        <main className="flex-1 hidden lg:block">
                            {finalKits.length === 0 ? (
                                <div className="bg-surface rounded-xl p-16 text-center border border-border shadow-sm">
                                    <div className="w-24 h-24 gradient-primary-soft rounded-full flex items-center justify-center mx-auto mb-6">
                                        <FiSearch size={40} className="text-primary dark:text-info" />
                                    </div>
                                    <h3 className="text-2xl font-semibold text-text-primary dark:text-info mb-3">{t("store_empty_not_found_title")}</h3>
                                    <p className="text-text-secondary mb-8 max-w-md mx-auto text-lg">
                                        {searchTerm || sortBy !== "default"
                                            ? t("pkc_empty_filter_desc")
                                            : t("pkc_empty_cart_desc")
                                        }
                                    </p>
                                    {(searchTerm || sortBy !== "default") && (
                                        <Button
                                            onClick={clearAllFilters}
                                            variant="primary"
                                            size="lg"
                                            className="px-8"
                                        >
                                            {t("pkc_clear_filters")}
                                        </Button>
                                    )}
                                </div>
                            ) : viewMode === "grid" ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5">
                                    {finalKits.map((kit) => (
                                        <KitCard
                                            key={kit.cartItemId || kit.id}
                                            kit={kit}
                                            selected={selectedKit?.cartItemId === kit.cartItemId}
                                            setSelected={() => setSelected(kit.cartItemId || kit.id)}
                                            viewMode={viewMode}
                                            isCart={true}
                                        />
                                    ))}
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {finalKits.map((kit) => (
                                        <KitCard
                                            key={kit.cartItemId || kit.id}
                                            kit={kit}
                                            selected={selectedKit?.cartItemId === kit.cartItemId}
                                            setSelected={() => setSelected(kit.cartItemId || kit.id)}
                                            viewMode={viewMode}
                                            isCart={true}
                                        />
                                    ))}
                                </div>
                            )}
                        </main>

                        {/* Mobile Results */}
                        <div className="lg:hidden w-full">
                            {finalKits.length === 0 ? (
                                <div className="bg-surface rounded-xl p-8 text-center border border-border">
                                    <div className="w-16 h-16 gradient-primary-soft rounded-full flex items-center justify-center mx-auto mb-4">
                                        <FiSearch size={24} className="text-primary dark:text-info" />
                                    </div>
                                    <h3 className="text-xl font-semibold text-text-primary dark:text-info mb-2">{t("store_empty_not_found_title")}</h3>
                                    <p className="text-text-secondary text-sm mb-6">
                                        {searchTerm || sortBy !== "default"
                                            ? t("pkc_empty_filter_short")
                                            : t("pkc_empty_cart_short")
                                        }
                                    </p>
                                    {(searchTerm || sortBy !== "default") && (
                                        <Button
                                            onClick={clearAllFilters}
                                            variant="primary"
                                            size="md"
                                            fullWidth
                                        >
                                            {t("pkc_clear_filters")}
                                        </Button>
                                    )}
                                </div>
                            ) : viewMode === "grid" ? (
                                <div className="grid grid-cols-1 gap-4">
                                    {finalKits.map((kit) => (
                                        <KitCard
                                            key={kit.cartItemId || kit.id}
                                            kit={kit}
                                            selected={selectedKit?.cartItemId === kit.cartItemId}
                                            setSelected={() => setSelected(kit.cartItemId || kit.id)}
                                            viewMode={viewMode}
                                            compact={true}
                                            isCart={true}
                                        />
                                    ))}
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {finalKits.map((kit) => (
                                        <KitCard
                                            key={kit.cartItemId || kit.id}
                                            kit={kit}
                                            selected={selectedKit?.cartItemId === kit.cartItemId}
                                            setSelected={() => setSelected(kit.cartItemId || kit.id)}
                                            viewMode={viewMode}
                                            compact={true}
                                            isCart={true}
                                        />
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Offers & Personal Coupons Panel (disabled when cart contains only Trial Kits) */}
                        {cart.length > 0 && cart.every((it) => Boolean(it?.is_trial_kit)) ? (
                            <div className="mt-4 px-4 py-3 rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-bold text-amber-800 dark:text-amber-300">
                                {t("pkc_coupons_trial_na")}
                            </div>
                        ) : (
                            <CartCouponsPanel
                                activeOffers={activeOffers}
                                cart={cart}
                            />
                        )}
                    </div>
                )}
            </div>

            {/* Enhanced Sticky Footer with Detailed Summary */}
            {cart.length > 0 && (
                <div className="sticky -bottom-3 sm:-bottom-4 mt-6 md:mt-8 z-30 bg-surface shadow-lg border-t border-border rounded-t-2xl">
                    {/* Mobile Compact Sticky Checkout Bar (< md) */}
                    <div className="md:hidden">
                        {/* Collapsible Summary Details */}
                        {mobileFooterExpanded && (
                            <div className="px-3.5 pt-3 pb-2.5 border-b border-border space-y-2.5 max-h-[45vh] overflow-y-auto">
                                {bundleOffer && (
                                    <div className="pb-2 border-b border-border">
                                        <div className="flex justify-between items-center text-[11px] font-semibold mb-1">
                                            <span className="text-text-primary dark:text-info">{t("pkc_bundle_short", { cur: totalKitsQuantity, target: bundleOffer.max_qty || 5 })}</span>
                                            <span className={totalKitsQuantity >= (bundleOffer.max_qty || 5) ? "text-success" : "text-primary dark:text-info"}>
                                                {totalKitsQuantity >= (bundleOffer.max_qty || 5)
                                                    ? t("pkc_bundle_active_short", { val: bundleOffer.discount_value || 500 })
                                                    : t("pkc_bundle_more_short", { rem: (bundleOffer.max_qty || 5) - totalKitsQuantity })}
                                            </span>
                                        </div>
                                        <div className="w-full bg-border rounded-full h-1.5 overflow-hidden">
                                            <div
                                                className={`h-full transition-all duration-500 ${totalKitsQuantity >= (bundleOffer.max_qty || 5) ? "bg-success" : "bg-primary"}`}
                                                style={{ width: `${Math.min(100, (totalKitsQuantity / (bundleOffer.max_qty || 5)) * 100)}%` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="flex items-center justify-between text-xs bg-surface-hover px-3 py-2 rounded-xl">
                                    <span className="text-text-muted">{t("pkc_cart_summary")}</span>
                                    <span className="font-semibold text-text-primary dark:text-info">
                                        {t("pkc_summary_stats", { kits: cartTotals.totalKits, items: cartTotals.totalItems })}
                                    </span>
                                </div>

                                {cartTotals.totalSavings > 0 && (
                                    <div className="flex items-center justify-between text-xs bg-success-soft px-3 py-2 rounded-xl border border-success/20">
                                        <span className="text-success font-medium">{t("pkc_total_savings_pct", { pct: cartTotals.avgDiscount })}</span>
                                        <span className="font-bold text-success">
                                            ₹{cartTotals.totalSavings.toLocaleString("en-IN")}
                                        </span>
                                    </div>
                                )}

                                {!canCheckout && (
                                    <p className="text-[11px] text-amber-500 font-bold text-center">
                                        {t("pkc_admin_auth_required")}
                                    </p>
                                )}
                            </div>
                        )}

                        {/* Compact Single-Row Bar (~64-72px) */}
                        <div className="px-3 py-2.5 flex items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setMobileFooterExpanded((prev) => !prev)}
                                className="flex flex-col items-start text-left min-w-0 shrink-0"
                                aria-expanded={mobileFooterExpanded}
                            >
                                <span className="text-[11px] text-text-muted flex items-center gap-1 leading-tight">
                                    <span>{t("pkc_summary_stats", { kits: cartTotals.totalKits, items: cartTotals.totalItems })}</span>
                                    {mobileFooterExpanded ? <FiChevronDown size={13} /> : <FiChevronUp size={13} />}
                                </span>
                                <span className="text-lg font-extrabold gradient-text-primary dark:text-info leading-tight truncate">
                                    ₹{cartTotals.total.toLocaleString("en-IN")}
                                </span>
                            </button>

                            <Button
                                onClick={() => handleProceedToCheckout(hasMultipleMilestones ? milestoneGroups[0]?.groupKey : null)}
                                variant="primary"
                                size="md"
                                disabled={!canCheckout}
                                leftIcon={canCheckout ? <FiShoppingCart size={16} /> : <FiLock size={16} />}
                                className={`flex-1 h-11 text-sm font-bold shadow-md justify-center ${canCheckout
                                    ? "btn-primary"
                                    : "opacity-60 cursor-not-allowed bg-slate-700 text-slate-300 border-slate-600"
                                    }`}
                            >
                                {canCheckout
                                    ? (hasMultipleMilestones ? t("pkc_checkout_adv_short", { pct: milestoneGroups[0]?.advance_percentage }) : t("proceed_to_checkout"))
                                    : t("pkc_restricted_short")}
                            </Button>
                        </div>
                    </div>

                    {/* Desktop Sticky Footer (>= md) */}
                    <div className="hidden md:block mx-auto px-4 py-5">
                        {/* Bundle Progress & Panels Limit Block */}
                        {bundleOffer && (
                            <div className="mb-4 border-b border-border pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                {/* Progress Bar */}
                                <div className="flex-1">
                                    <div className="flex justify-between items-center text-xs font-semibold mb-1">
                                        <span className="text-text-primary dark:text-info">{t("pkc_bundle_progress", { cur: totalKitsQuantity, target: bundleOffer.max_qty || 5 })}</span>
                                        <span className={totalKitsQuantity >= (bundleOffer.max_qty || 5) ? "text-success" : "text-primary dark:text-info"}>
                                            {totalKitsQuantity >= (bundleOffer.max_qty || 5)
                                                ? t("pkc_bundle_active_long", { val: bundleOffer.discount_value || 500 })
                                                : t("pkc_bundle_more_long", { rem: (bundleOffer.max_qty || 5) - totalKitsQuantity })}
                                        </span>
                                    </div>
                                    <div className="w-full bg-border rounded-full h-2 overflow-hidden">
                                        <div
                                            className={`h-full transition-all duration-500 ${totalKitsQuantity >= (bundleOffer.max_qty || 5) ? "bg-success" : "bg-primary"}`}
                                            style={{ width: `${Math.min(100, (totalKitsQuantity / (bundleOffer.max_qty || 5)) * 100)}%` }}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Main Footer Content */}
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                            {/* Left Section - Totals */}
                            <div className="flex flex-col lg:flex-row lg:items-center gap-6">
                                {/* Total Amount */}
                                <div className="flex items-center gap-4">
                                    <div className="gradient-primary p-3 rounded-xl shadow-md">
                                        <FiDollarSign className="text-text-inverse" size={24} />
                                    </div>
                                    <div>
                                        <p className="text-text-muted text-sm">{t("pkc_total_amount_incl")}</p>
                                        <div className="flex items-baseline gap-3">
                                            {cartTotals.totalSavings > 0 && (
                                                <del className="text-text-secondary text-lg font-medium">
                                                    ₹{cartTotals.totalMarketPrice.toLocaleString("en-IN")}
                                                </del>
                                            )}
                                            <span className="text-3xl font-bold gradient-text-primary dark:text-info">
                                                ₹{cartTotals.total.toLocaleString("en-IN")}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Savings */}
                                {cartTotals.totalSavings > 0 && (
                                    <div className="flex items-center gap-4">
                                        <div className="gradient-success p-3 rounded-xl shadow-md">
                                            <FiTag className="text-text-inverse" size={24} />
                                        </div>
                                        <div>
                                            <p className="text-text-muted text-sm">{t("pkc_total_savings")}</p>
                                            <p className="text-2xl font-bold text-success">
                                                ₹{cartTotals.totalSavings.toLocaleString("en-IN")}
                                            </p>
                                            <p className="text-xs text-success/70">
                                                {t("pkc_incl_delivery_savings", { amt: cartTotals.totalDeliverySavings.toLocaleString("en-IN") })}
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Right Section - Actions */}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                                {/* Cart Stats */}
                                <div className="text-center sm:text-right bg-surface-hover p-3 rounded-xl">
                                    <p className="text-text-muted text-sm">{t("pkc_cart_summary")}</p>
                                    <div className="flex items-center gap-3 justify-center sm:justify-end">
                                        <span className="text-text-primary dark:text-info font-semibold">
                                            {cartTotals.totalKits === 1 ? t("kc_kit_singular", { count: cartTotals.totalKits }) : t("kc_kit_plural", { count: cartTotals.totalKits })}
                                        </span>
                                        <span className="text-border">•</span>
                                        <span className="text-text-primary dark:text-info font-semibold">
                                            {t("pkc_items_count", { count: cartTotals.totalItems })}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex flex-col items-center sm:items-end gap-1">
                                    <Button
                                        onClick={() => handleProceedToCheckout(hasMultipleMilestones ? milestoneGroups[0]?.groupKey : null)}
                                        variant="primary"
                                        size="lg"
                                        disabled={!canCheckout}
                                        leftIcon={canCheckout ? <FiShoppingCart size={20} /> : <FiLock size={20} />}
                                        className={`shadow-lg px-8 py-4 ${canCheckout
                                            ? "btn-primary"
                                            : "opacity-60 cursor-not-allowed bg-slate-700 text-slate-300 border-slate-600"
                                            }`}
                                    >
                                        {canCheckout
                                            ? (hasMultipleMilestones ? t("pkc_checkout_card1_adv", { pct: milestoneGroups[0]?.advance_percentage }) : t("proceed_to_checkout"))
                                            : t("pkc_checkout_restricted")}
                                    </Button>
                                    {!canCheckout && (
                                        <div className="flex flex-col items-center sm:items-end gap-1.5 mt-1">
                                            {matchedApproval?.status === "converted" ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled
                                                        className="px-5 py-2.5 rounded-xl text-xs font-extrabold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-not-allowed"
                                                    >
                                                        {t("pkc_payment_done_by", {
                                                            role: matchedApproval.converted_by_role === "epc_admin" ? t("pkc_epc_admin") : t("pkc_staff"),
                                                            name: matchedApproval.converted_by_name ? ` (${matchedApproval.converted_by_name})` : "",
                                                        })}
                                                    </button>
                                                    {matchedApproval.converted_order_number && (
                                                        <span className="text-[11px] text-indigo-600 dark:text-indigo-300 font-bold">
                                                            {t("pkc_order_num_chip", { num: matchedApproval.converted_order_number })}
                                                        </span>
                                                    )}
                                                </>
                                            ) : matchedApproval?.status === "approved" && (!matchedApproval.expires_at || new Date(matchedApproval.expires_at) > new Date()) ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/checkout?approval_id=${matchedApproval._id}`)}
                                                        className="px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                                                    >
                                                        {t("pkc_approved_by_admin")}
                                                    </button>
                                                    <span className="text-[11px] text-emerald-500 font-bold">
                                                        {t("pkc_valid_until_dt", { dt: matchedApproval.expires_at ? new Date(matchedApproval.expires_at).toLocaleString("en-IN") : t("pkc_hrs_48") })}
                                                    </span>
                                                </>
                                            ) : (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={submittingApproval || matchedApproval?.status === "pending"}
                                                        onClick={handleSubmitCartForApproval}
                                                        className={`px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md transition ${matchedApproval?.status === "pending"
                                                            ? "bg-amber-600/80 text-white cursor-not-allowed"
                                                            : "bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white cursor-pointer"
                                                            }`}
                                                    >
                                                        {submittingApproval
                                                            ? t("pq_submitting")
                                                            : matchedApproval?.status === "pending"
                                                                ? t("pkc_pending_approval")
                                                                : matchedApproval?.status === "rejected"
                                                                    ? t("pkc_resubmit_approval")
                                                                    : t("pkc_submit_approval")}
                                                    </button>
                                                    {matchedApproval?.status === "rejected" ? (
                                                        <span className="text-[11px] text-red-500 font-bold">
                                                            {t("pkc_rejected_reason", { reason: matchedApproval.admin_remarks || t("pkc_review_resubmit") })}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[11px] text-amber-500 font-bold">
                                                            {matchedApproval?.status === "pending"
                                                                ? t("pkc_waiting_admin_review")
                                                                : t("pkc_admin_auth_required")}
                                                        </span>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Savings Badges */}
                        {cartTotals.totalSavings > 0 && (
                            <div className="mt-4 pt-4 border-t border-border flex flex-wrap items-center justify-center gap-3">
                                <div className="bg-success-soft text-success text-sm font-semibold px-4 py-2 rounded-full border border-success/30 flex items-center gap-2">
                                    <FiPercent className="text-success" size={16} />
                                    {t("pkc_save_pct_entire", { pct: cartTotals.avgDiscount })}
                                </div>
                                <div className="bg-primary/10 text-primary dark:text-info text-sm font-semibold px-4 py-2 rounded-full border border-primary/30 flex items-center gap-2">
                                    <FiTruck className="text-primary dark:text-info" size={16} />
                                    {t("pkc_free_del_kits", { count: cart.filter(k => k.includedDeliveryCharge > 0).length })}
                                </div>
                                <div className="bg-amber-50 text-amber-500 text-sm font-semibold px-4 py-2 rounded-full border border-amber-200 flex items-center gap-2">
                                    <FiShield className="text-amber-500" size={16} />
                                    {t("pkc_warranty_kits", { count: cartTotals.totalKits })}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Selected Kit Dialog */}
            {selectedKit && (
                <Dialog
                    isOpen={!!selectedKit}
                    title={selectedKit?.kitName}
                    onClose={() => setSelected(null)}
                    size="xl"
                >
                    <SelectedKitCard kit={selectedKit} initialVariantIndex={selectedKit.variantIndex} isCart={true} activeOffers={activeOffers} />
                </Dialog>
            )}

            <GstVerificationDialog
                isOpen={showGstDialog}
                onClose={() => setShowGstDialog(false)}
                stateId={gstStateId}
                onVerified={handleGstVerified}
            />
        </div>
    );
}