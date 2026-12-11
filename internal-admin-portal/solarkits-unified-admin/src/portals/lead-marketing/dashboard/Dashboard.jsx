import { Route, Routes, useLocation, useNavigate, Navigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useState, useMemo } from "react";
import { leadMarketingHttp } from "../services/leadMarketingApi";
import { motion, AnimatePresence } from "framer-motion";
const MotionDiv = motion.div;
import Header from "../../admin/components/Header";
import Drawer from "../../admin/components/Drawer";
import Loader from "../../admin/components/Loader";
import {
  FaChartLine,
  FaDatabase,
  FaStore,
  FaUserPlus,
  FaShoppingCart,
  FaFileUpload,
  FaGlobeAsia,
  FaEnvelopeOpenText,
  FaBullseye,
  FaMapMarkedAlt,
  FaTrophy,
  FaUserTie,
  FaFileExport,
  FaCog,
  FaCoins,
  FaWhatsapp
} from "react-icons/fa";

const LeadOverviewPage = lazy(() => import("../pages/LeadOverviewPage"));
const CentralLeadDatabasePage = lazy(() => import("../pages/CentralLeadDatabasePage"));
const SegmentDashboardPage = lazy(() => import("../pages/SegmentDashboardPage"));
const GeographicalLeadMapPage = lazy(() => import("../pages/GeographicalLeadMapPage"));
const LeadEmailCampaignsPage = lazy(() => import("../pages/LeadEmailCampaignsPage"));
const CampaignsListPage = lazy(() => import("../../admin/pages/marketing/CampaignsListPage"));
const CreateCampaignWizard = lazy(() => import("../../admin/pages/marketing/CreateCampaignWizard"));
const CampaignAnalyticsAndGeoPage = lazy(() => import("../pages/CampaignAnalyticsAndGeoPage"));
const OverallConversionDashboardPage = lazy(() => import("../pages/OverallConversionDashboardPage"));
const BdeFollowUpTrackingPage = lazy(() => import("../pages/BdeFollowUpTrackingPage"));
const LeadReportsExportPage = lazy(() => import("../pages/LeadReportsExportPage"));
const LeadMarketingSettingsPage = lazy(() => import("../pages/LeadMarketingSettingsPage"));
const EmailQuotaOverviewPage = lazy(() => import("../../admin/pages/email-management/EmailQuotaOverviewPage"));
const WhatsAppQuotaPage = lazy(() => import("../../admin/pages/marketing/WhatsAppQuotaPage"));

/* Complete 14-Module Admin Sidebar Menu (FRD Section 3) */
const menus = [
  [
    {
      name: "01 Marketing Overview",
      icon: <FaChartLine />,
      path: "/lead-marketing-panel/dashboard",
      unique_id: "LM_OVERVIEW"
    },
    {
      name: "02 Central Lead Database",
      icon: <FaDatabase />,
      path: "/lead-marketing-panel/leads",
      unique_id: "LM_CENTRAL_DB"
    },
    {
      name: "03 Franchisee Leads",
      icon: <FaStore />,
      path: "/lead-marketing-panel/franchisee-leads",
      unique_id: "LM_FRANCHISEE"
    },
    {
      name: "04 EPC Signup Leads",
      icon: <FaUserPlus />,
      path: "/lead-marketing-panel/epc-signup-leads",
      unique_id: "LM_EPC_SIGNUP"
    },
    {
      name: "05 EPC Sales Leads",
      icon: <FaShoppingCart />,
      path: "/lead-marketing-panel/epc-sales-leads",
      unique_id: "LM_EPC_SALES"
    },
    {
      name: "07 Geographical Lead Map",
      icon: <FaGlobeAsia />,
      path: "/lead-marketing-panel/geo-map",
      unique_id: "LM_GEO_MAP"
    }
  ],
  [
    {
      name: "08 Email Campaigns",
      icon: <FaEnvelopeOpenText />,
      path: "/lead-marketing-panel/campaigns",
      unique_id: "LM_CAMPAIGNS"
    },
    {
      name: "09 Individual Campaign Analytics",
      icon: <FaBullseye />,
      path: "/lead-marketing-panel/campaign-analytics",
      unique_id: "LM_INDIV_ANALYTICS"
    },
    {
      name: "10 Campaign Geo Analytics",
      icon: <FaMapMarkedAlt />,
      path: "/lead-marketing-panel/geo-analytics",
      unique_id: "LM_GEO_ANALYTICS"
    },
    {
      name: "11 Overall Conversion Dashboard",
      icon: <FaTrophy />,
      path: "/lead-marketing-panel/conversions",
      unique_id: "LM_OVERALL_CONV"
    }
  ],
  [
    {
      name: "12 BDE Follow-up Tracking",
      icon: <FaUserTie />,
      path: "/lead-marketing-panel/bde-tracking",
      unique_id: "LM_BDE_TRACK"
    },
    {
      name: "13 Reports & Export",
      icon: <FaFileExport />,
      path: "/lead-marketing-panel/reports",
      unique_id: "LM_REPORTS"
    },
    {
      name: "14 Email Quota & Usage",
      icon: <FaCoins />,
      path: "/lead-marketing-panel/email-quota",
      unique_id: "LM_EMAIL_QUOTA"
    },
    {
      name: "15 WhatsApp Quota & Credits",
      icon: <FaWhatsapp />,
      path: "/lead-marketing-panel/whatsapp-quota",
      unique_id: "LM_WA_QUOTA"
    },
    {
      name: "15 Marketing Settings",
      icon: <FaCog />,
      path: "/lead-marketing-panel/settings",
      unique_id: "LM_SETTINGS"
    }
  ]
];

export default function LeadMarketingDashboardPortal() {
  const location = useLocation();
  const navigate = useNavigate();

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth <= 1024 : false
  );
  const [isOpen, setIsOpen] = useState(
    typeof window !== "undefined" ? window.innerWidth > 1024 : true
  );

  useEffect(() => {
    const normalized = location.pathname.replace(/\/+$/, "");
    if (normalized === "/lead-marketing-panel" || normalized === "") {
      navigate("/lead-marketing-panel/dashboard", { replace: true });
    }
  }, [location.pathname, navigate]);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
      if (mobile) setIsOpen(false);
      else setIsOpen(true);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const [leadCounts, setLeadCounts] = useState({ total: 0, bySegment: {} });

  useEffect(() => {
    let cancelled = false;
    const loadCounts = async () => {
      try {
        const res = await leadMarketingHttp.get('/leads?limit=1&scope=lead_marketing');
        if (!cancelled && res.data?.success) {
          const segMap = {};
          (res.data.data?.segment_summary || []).forEach((s) => {
            segMap[s._id] = s.count || 0;
          });
          setLeadCounts({
            total: res.data.data?.pagination?.total || 0,
            bySegment: segMap,
          });
        }
      } catch {
        // ignore
      }
    };
    loadCounts();
    window.addEventListener('lead-marketing-counts-refresh', loadCounts);
    const interval = setInterval(loadCounts, 30000);
    return () => {
      cancelled = true;
      window.removeEventListener('lead-marketing-counts-refresh', loadCounts);
      clearInterval(interval);
    };
  }, [location.pathname]);

  const enrichedMenus = useMemo(() => {
    return menus.map((group) =>
      group.map((item) => {
        if (item.path === "/lead-marketing-panel/leads") {
          return { ...item, badge: leadCounts.total };
        }
        if (item.path === "/lead-marketing-panel/franchisee-leads") {
          return { ...item, badge: leadCounts.bySegment.franchisee_leads || 0 };
        }
        if (item.path === "/lead-marketing-panel/epc-signup-leads") {
          return { ...item, badge: leadCounts.bySegment.epc_signup_leads || 0 };
        }
        if (item.path === "/lead-marketing-panel/epc-sales-leads") {
          return { ...item, badge: leadCounts.bySegment.epc_sales_leads || 0 };
        }
        return item;
      })
    );
  }, [leadCounts]);

  return (
    <div className="flex h-screen bg-bg-primary text-text-primary overflow-hidden font-sans antialiased">
      <Drawer
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        isMobile={isMobile}
        menuItems={enrichedMenus}
        menus={enrichedMenus}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header isOpen={isOpen} setIsOpen={setIsOpen} isMobile={isMobile} />

        <main className="flex-1 overflow-y-auto bg-surface-subtle p-3 md:p-6 transition-all duration-200">
          <div className="w-full">
            <AnimatePresence mode="wait">
              <MotionDiv
                key={location.pathname}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="w-full"
              >
                <Routes>
                  <Route path="/" element={<Navigate to="/lead-marketing-panel/dashboard" replace />} />
                  <Route
                    path="/dashboard"
                    element={<Suspense fallback={<Loader text="Loading Overview..." />}><LeadOverviewPage /></Suspense>}
                  />
                  <Route
                    path="/leads"
                    element={<Suspense fallback={<Loader text="Loading Central Lead DB..." />}><CentralLeadDatabasePage /></Suspense>}
                  />
                  <Route
                    path="/franchisee-leads"
                    element={
                      <Suspense fallback={<Loader text="Loading Franchisee Leads..." />}>
                        <SegmentDashboardPage key="franchisee_leads" segmentKey="franchisee_leads" />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/epc-signup-leads"
                    element={
                      <Suspense fallback={<Loader text="Loading EPC Signup Leads..." />}>
                        <SegmentDashboardPage key="epc_signup_leads" segmentKey="epc_signup_leads" />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/epc-sales-leads"
                    element={
                      <Suspense fallback={<Loader text="Loading EPC Sales Leads..." />}>
                        <SegmentDashboardPage key="epc_sales_leads" segmentKey="epc_sales_leads" />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/geo-map"
                    element={<Suspense fallback={<Loader text="Loading Geo Lead Map..." />}><GeographicalLeadMapPage /></Suspense>}
                  />
                  <Route
                    path="/campaigns"
                    element={<Suspense fallback={<Loader text="Loading Campaigns..." />}><CampaignsListPage panelMode="lead_marketing" /></Suspense>}
                  />
                  <Route
                    path="/create-campaign"
                    element={<Suspense fallback={<Loader text="Loading Campaign Wizard..." />}><CreateCampaignWizard panelMode="lead_marketing" /></Suspense>}
                  />
                  <Route
                    path="/campaign-analytics"
                    element={
                      <Suspense fallback={<Loader text="Loading Campaign Analytics..." />}>
                        <CampaignAnalyticsAndGeoPage defaultMode="individual" />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/geo-analytics"
                    element={
                      <Suspense fallback={<Loader text="Loading Geo Analytics..." />}>
                        <CampaignAnalyticsAndGeoPage defaultMode="geo_compare" />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/conversions"
                    element={<Suspense fallback={<Loader text="Loading Overall Conversion..." />}><OverallConversionDashboardPage /></Suspense>}
                  />
                  <Route
                    path="/bde-tracking"
                    element={<Suspense fallback={<Loader text="Loading BDE Follow-ups..." />}><BdeFollowUpTrackingPage /></Suspense>}
                  />
                  <Route
                    path="/reports"
                    element={<Suspense fallback={<Loader text="Loading Reports & Export..." />}><LeadReportsExportPage /></Suspense>}
                  />
                  <Route
                    path="/settings"
                    element={<Suspense fallback={<Loader text="Loading Settings..." />}><LeadMarketingSettingsPage /></Suspense>}
                  />
                  <Route
                    path="/email-quota"
                    element={<Suspense fallback={<Loader text="Loading Email Quota Overview..." />}><EmailQuotaOverviewPage panelLabel="Lead Marketing" /></Suspense>}
                  />
                  <Route
                    path="/whatsapp-quota"
                    element={<Suspense fallback={<Loader text="Loading WhatsApp Quota..." />}><WhatsAppQuotaPage panelLabel="Lead Marketing" /></Suspense>}
                  />
                  <Route path="*" element={<Navigate to="/lead-marketing-panel/dashboard" replace />} />
                </Routes>
              </MotionDiv>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}
