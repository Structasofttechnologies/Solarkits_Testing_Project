// components/ApproveNewEPC.jsx
import React, { useState, useEffect, useCallback, lazy, Suspense } from "react";
import axios from "axios";
import { FaUserCheck, FaGlobe, FaSpinner, FaShieldAlt, FaExclamationTriangle, FaUserClock } from "react-icons/fa";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../hooks/useSmartAutoRefresh";

// Lazy load heavy sub-modules on demand to eliminate initial bundle & execution lag
const ApproveNewEPCIndia = lazy(() => import("./ApproveNewEPCIndia"));
const WebsiteEpcLeads = lazy(() => import("../../dashboard/website-configuration/WebsiteEpcLeads"));
const SignupLeads = lazy(() => import("../../dashboard/website-configuration/SignupLeads"));
const PendingGstVerifications = lazy(() => import("./PendingGstVerifications"));

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function TabLoader() {
  return (
    <div className="flex flex-col items-center justify-center p-16 space-y-4 min-h-[320px] bg-surface rounded-2xl border border-border/60">
      <FaSpinner className="w-8 h-8 text-primary animate-spin" />
      <span className="text-sm font-bold text-text-muted tracking-wide">Loading module records...</span>
    </div>
  );
}

export default function ApproveNewEPC({ moduleUniqueId = "ADM_APPROVE_EPC", initialTab = "self_registered" }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [gstSummary, setGstSummary] = useState({ total_pending: 0, checkout_urgent_count: 0 });
  const [signupLeadsCount, setSignupLeadsCount] = useState(0);
  const [showCheckoutPopup, setShowCheckoutPopup] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const checkUrgentGst = useCallback(async () => {
    try {
      const res = await axios.get(
        `${API_URL}/solarshop/india/epcs/gst-verifications?unique_id=${moduleUniqueId}&req_for=view`,
        { headers: { ...authHeaderObj() } }
      );
      if (res.data?.status === "success" && res.data?.summary) {
        setGstSummary(res.data.summary);
        if (res.data.summary.checkout_urgent_count > 0) {
          setShowCheckoutPopup(true);
        }
      }
    } catch {
      // Silent fallback
    }
  }, [moduleUniqueId]);

  const fetchSignupLeadsCount = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/website-leads/signup-leads?page=1&limit=1`, {
        headers: { ...authHeaderObj() },
      });
      if (res.data?.success && res.data?.stats) {
        setSignupLeadsCount(Number(res.data.stats.total_incomplete || 0));
      }
    } catch {
      // Silent fallback
    }
  }, []);

  useEffect(() => {
    checkUrgentGst();
    fetchSignupLeadsCount();
  }, [checkUrgentGst, fetchSignupLeadsCount]);

  useSmartAutoRefresh(["epcs", "kyc", "warehouses", "accounts", "leads"], () => {
    checkUrgentGst();
    fetchSignupLeadsCount();
  });

  return (
    <div className="space-y-6">
      {/* Top Tab Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border/80 bg-surface rounded-2xl p-2 shadow-sm">
        <button
          onClick={() => setActiveTab("self_registered")}
          className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
            activeTab === "self_registered"
              ? "bg-primary text-white shadow-md shadow-primary/25"
              : "text-text-muted hover:text-text-primary hover:bg-surface-hover"
          }`}
        >
          <FaUserCheck className="text-sm" />
          <span>Self-Registered EPCs</span>
        </button>

        <button
          onClick={() => setActiveTab("gst_verifications")}
          className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
            activeTab === "gst_verifications"
              ? "bg-primary text-white shadow-md shadow-primary/25"
              : "text-text-muted hover:text-text-primary hover:bg-surface-hover"
          }`}
        >
          <FaShieldAlt className="text-sm" />
          <span>GST Verifications</span>
          {gstSummary.total_pending > 0 && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
              gstSummary.checkout_urgent_count > 0 ? "bg-red-500 text-white animate-pulse" : "bg-amber-400 text-slate-900"
            }`}>
              {gstSummary.total_pending}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("website_leads")}
          className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
            activeTab === "website_leads"
              ? "bg-primary text-white shadow-md shadow-primary/25"
              : "text-text-muted hover:text-text-primary hover:bg-surface-hover"
          }`}
        >
          <FaGlobe className="text-sm" />
          <span>Website EPC Leads & Inquiries</span>
        </button>

        <button
          onClick={() => setActiveTab("signup_leads")}
          className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
            activeTab === "signup_leads"
              ? "bg-primary text-white shadow-md shadow-primary/25"
              : "text-text-muted hover:text-text-primary hover:bg-surface-hover"
          }`}
        >
          <FaUserClock className="text-sm" />
          <span>Sign Up Leads</span>
          {signupLeadsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-slate-900">
              {signupLeadsCount}
            </span>
          )}
        </button>
      </div>

      {/* Lazy Loaded Sub-module View */}
      <Suspense fallback={<TabLoader />}>
        {activeTab === "self_registered" ? (
          <ApproveNewEPCIndia moduleUniqueId={moduleUniqueId} countryId="in" />
        ) : activeTab === "gst_verifications" ? (
          <PendingGstVerifications
            moduleUniqueId={moduleUniqueId}
            onSummaryChange={setGstSummary}
          />
        ) : activeTab === "signup_leads" ? (
          <SignupLeads />
        ) : (
          <WebsiteEpcLeads />
        )}
      </Suspense>

      {/* Urgent Checkout-Waiting EPC Popup */}
      {showCheckoutPopup && gstSummary.checkout_urgent_count > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="bg-surface border-2 border-red-400 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <FaExclamationTriangle className="text-xl animate-pulse" />
              </div>
              <div>
                <h3 className="text-base font-black text-text-primary">
                  Checkout EPCs Waiting for GST Verification!
                </h3>
                <p className="text-xs text-red-600 font-bold">
                  {gstSummary.checkout_urgent_count} urgent checkout request
                  {gstSummary.checkout_urgent_count > 1 ? "s" : ""} pending
                </p>
              </div>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">
              These EPCs entered their GSTIN while trying to place an order at Checkout. Please verify them first so their orders can proceed.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCheckoutPopup(false)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-surface-hover cursor-pointer"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCheckoutPopup(false);
                  setActiveTab("gst_verifications");
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Verify Checkout EPCs Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
