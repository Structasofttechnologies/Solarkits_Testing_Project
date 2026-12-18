import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@/utils/axiosInstance";
import { FiTag, FiArrowRight } from "react-icons/fi";

export default function CouponBannerStrip() {
  const [banners, setBanners] = useState([]);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    axiosInstance
      .get("/india/v1/shop/banners/coupons")
      .then((res) => {
        if (res.data?.success) {
          setBanners(res.data.banners || []);
          setIsLoggedIn(Boolean(res.data.is_logged_in));
        }
      })
      .catch(() => {});
  }, []);

  if (!banners.length) return null;

  return (
    <div className="space-y-2 my-3">
      {banners.map((b) => {
        const ctaLabel =
          b.display_settings?.cta_label ||
          (isLoggedIn ? "Apply Coupon / Shop Now" : "View Offer / Login to Avail");
        const dest = b.display_settings?.cta_destination || (isLoggedIn ? "/shop" : "/login");
        return (
          <div
            key={b._id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-700 text-white shadow-sm"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-white/15">
                <FiTag size={18} />
              </div>
              <div>
                <div className="text-sm font-black">
                  {b.banner_title || b.offer_name}
                  {b.coupon_code && (
                    <span className="ml-2 px-2 py-0.5 rounded-md bg-white/20 text-[11px] font-mono">
                      {b.coupon_code}
                    </span>
                  )}
                </div>
                {b.banner_description && (
                  <div className="text-xs text-white/90">{b.banner_description}</div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate(dest)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white text-blue-700 text-xs font-extrabold cursor-pointer"
            >
              {ctaLabel} <FiArrowRight size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
