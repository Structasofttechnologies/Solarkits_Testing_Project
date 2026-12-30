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
  FaWhatsapp,
  FaFileAlt,
  FaComments,
  FaPlus,
  FaTag,
  FaMousePointer,
  FaUsers,
  FaBullhorn,
  FaGift,
  FaChartBar,
  FaBolt,
  FaCalendarAlt,
  FaArchive,
  FaLayerGroup
} from "react-icons/fa";

const LeadOverviewPage = lazy(() => import("../pages/LeadOverviewPage"));
const CentralLeadDatabasePage = lazy(() => import("../pages/CentralLeadDatabasePage"));
const SegmentDashboardPage = lazy(() => import("../pages/SegmentDashboardPage"));
const GeographicalLeadMapPage = lazy(() => import("../pages/GeographicalLeadMapPage"));
const LeadEmailCampaignsPage = lazy(() => import("../pages/LeadEmailCampaignsPage"));
const CampaignsListPage = lazy(() => import("../../admin/pages/marketing/CampaignsListPage"));
const CreateCampaignWizard = lazy(() => import("../../admin/pages/marketing/CreateCampaignWizard"));
const MarketingDashboard = lazy(() => import("../../admin/pages/marketing/MarketingDashboard"));
const SeasonalCouponsPage = lazy(() => import("../../admin/pages/marketing/SeasonalCouponsPage"));
const EmailTemplatesPage = lazy(() => import("../../admin/pages/marketing/EmailTemplatesPage"));
const WhatsAppTemplatesPage = lazy(() => import("../../admin/pages/marketing/WhatsAppTemplatesPage"));
const CampaignAnalyticsAndGeoPage = lazy(() => import("../pages/CampaignAnalyticsAndGeoPage"));
const OverallConversionDashboardPage = lazy(() => import("../pages/OverallConversionDashboardPage"));
const BdeFollowUpTrackingPage = lazy(() => import("../pages/BdeFollowUpTrackingPage"));
const LeadReportsExportPage = lazy(() => import("../pages/LeadReportsExportPage"));
const LeadMarketingSettingsPage = lazy(() => import("../pages/LeadMarketingSettingsPage"));
const EmailQuotaOverviewPage = lazy(() => import("../../admin/pages/email-management/EmailQuotaOverviewPage"));
const WhatsAppQuotaPage = lazy(() => import("../../admin/pages/marketing/WhatsAppQuotaPage"));
const AutomationsPage = lazy(() => import("../../admin/pages/marketing/AutomationsPage"));

/* Complete Lead Marketing Admin Sidebar Menu (Parity with EPC Marketing Panel) */
const menus = [
  [
    {
      name: "Lead Marketing Dashboard",
      icon: <FaChartLine />,
      path: "/lead-marketing-panel/dashboard",
      unique_id: "LM_OVERVIEW",
      subMenu: [
        {
          name: "01 Dashboard Overview",
          icon: <FaChartLine />,
          path: "/lead-marketing-panel/dashboard",
          unique_id: "LM_OVERVIEW"
        },
        {
          name: "02 Territory & Cluster Map",
          icon: <FaGlobeAsia />,
          path: "/lead-marketing-panel/geo-map",
          unique_id: "LM_GEO_MAP"
        },
        {
          name: "03 Single Campaign Funnel",
          icon: <FaBullseye />,
          path: "/lead-marketing-panel/campaign-analytics",
          unique_id: "LM_INDIV_ANALYTICS"
        },
        {
          name: "04 CTA & Click Analytics",
          icon: <FaMousePointer />,
          path: "/lead-marketing-panel/cta-analytics",
          unique_id: "LM_CTA_ANALYTICS"
        },
        {
          name: "05 Campaign Attributed Leads",
          icon: <FaUsers />,
          path: "/lead-marketing-panel/attributed-leads",
          unique_id: "LM_ATTRIBUTED_LEADS"
        },
        {
          name: "06 Coupons & Discounts",
          icon: <FaTag />,
          path: "/lead-marketing-panel/coupons",
          unique_id: "LM_COUPONS"
        },
        {
          name: "07 All-Campaigns Attribution",
          icon: <FaChartBar />,
          path: "/lead-marketing-panel/conversions",
          unique_id: "LM_OVERALL_CONV"
        }
      ]
    },
    {
      name: "Central Lead Database",
      icon: <FaDatabase />,
      path: "/lead-marketing-panel/leads",
      unique_id: "LM_CENTRAL_DB"
    },
    {
      name: "Franchisee Leads",
      icon: <FaStore />,
      path: "/lead-marketing-panel/franchisee-leads",
      unique_id: "LM_FRANCHISEE"
    },
    {
      name: "EPC Signup Leads",
      icon: <FaUserPlus />,
      path: "/lead-marketing-panel/epc-signup-leads",
      unique_id: "LM_EPC_SIGNUP"
    },
    {
      name: "EPC Sales Leads",
      icon: <FaShoppingCart />,
      path: "/lead-marketing-panel/epc-sales-leads",
      unique_id: "LM_EPC_SALES"
    },
    {
      name: "Segment Groups",
      icon: <FaLayerGroup />,
      path: "/lead-marketing-panel/segments",
      unique_id: "LM_LEADS"
    },
    {
      name: "Campaign Management",
      icon: <FaBullhorn />,
      path: "/lead-marketing-panel/campaigns",
      unique_id: "LM_CAMPAIGNS"
    },
    {
      name: "Archived Campaigns",
      icon: <FaArchive />,
      path: "/lead-marketing-panel/archived-campaigns",
      unique_id: "LM_CAMPAIGNS"
    },
    {
      name: "Seasonal Coupons & Offers",
      icon: <FaGift />,
      path: "/lead-marketing-panel/seasonal-coupons",
      unique_id: "LM_SEASONAL_COUPONS"
    },
    {
      name: "Create New Campaign",
      icon: <FaPlus />,
      path: "/lead-marketing-panel/create-campaign",
      unique_id: "LM_CREATE_CAMPAIGN"
    }
  ],
  [
    {
      name: "Email Templates",
      icon: <FaFileAlt />,
      path: "/lead-marketing-panel/email-templates",
      unique_id: "LM_EML_TPL"
    },
    {
      name: "Email Quota & Usage",
      icon: <FaCoins />,
      path: "/lead-marketing-panel/email-quota",
      unique_id: "LM_EMAIL_QUOTA"
    },
    {
      name: "WhatsApp Templates",
      icon: <FaComments />,
      path: "/lead-marketing-panel/whatsapp-templates",
      unique_id: "LM_WA_TPL"
    },
    {
      name: "WhatsApp Quota & Usage",
      icon: <FaWhatsapp />,
      path: "/lead-marketing-panel/whatsapp-quota",
      unique_id: "LM_WA_QUOTA"
    }
  ],
  [
    {
      name: "Automation & Follow-ups",
      icon: <FaBolt />,
      path: "/lead-marketing-panel/automations",
      unique_id: "LM_AUTO"
    },
    {
      name: "BDE Follow-up Tracking",
      icon: <FaUserTie />,
      path: "/lead-marketing-panel/bde-tracking",
      unique_id: "LM_BDE_TRACK"
    },
    {
      name: "Reports & Export",
      icon: <FaFileExport />,
      path: "/lead-marketing-panel/reports",
      unique_id: "LM_REPORTS"
    },
    {
      name: "Marketing Settings",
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
    const applyBadge = (item) => {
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
      if (item.path === "/lead-marketing-panel/segments") {
        return { ...item, badge: leadCounts.bySegment.custom_segment || 0 };
      }
      if (Array.isArray(item.subMenu)) {
        return { ...item, subMenu: item.subMenu.map(applyBadge) };
      }
      return item;
    };
    return menus.map((group) => group.map(applyBadge));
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
                    path="/segments"
                    element={
                      <Suspense fallback={<Loader text="Loading Segment Groups..." />}>
                        <SegmentDashboardPage key="custom_segment" segmentKey="custom_segment" />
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
                    path="/scheduled-campaigns"
                    element={<Suspense fallback={<Loader text="Loading Scheduled Campaigns..." />}><CampaignsListPage panelMode="lead_marketing" initialView="scheduled" /></Suspense>}
                  />
                  <Route
                    path="/archived-campaigns"
                    element={<Suspense fallback={<Loader text="Loading Archived Campaigns..." />}><CampaignsListPage panelMode="lead_marketing" initialView="archived" /></Suspense>}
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
                  <Route
                    path="/cta-analytics"
                    element={<Suspense fallback={<Loader text="Loading CTA & Click Analytics..." />}><MarketingDashboard panelMode="lead_marketing" defaultTab="cta_analytics" /></Suspense>}
                  />
                  <Route
                    path="/attributed-leads"
                    element={<Suspense fallback={<Loader text="Loading Campaign Attributed Leads..." />}><MarketingDashboard panelMode="lead_marketing" defaultTab="attributed_leads" /></Suspense>}
                  />
                  <Route
                    path="/coupons"
                    element={<Suspense fallback={<Loader text="Loading Coupons & Discounts..." />}><MarketingDashboard panelMode="lead_marketing" defaultTab="coupons" /></Suspense>}
                  />
                  <Route
                    path="/seasonal-coupons"
                    element={<Suspense fallback={<Loader text="Loading Seasonal Coupons..." />}><SeasonalCouponsPage panelMode="lead_marketing" /></Suspense>}
                  />
                  <Route
                    path="/email-templates"
                    element={<Suspense fallback={<Loader text="Loading Email Templates..." />}><EmailTemplatesPage /></Suspense>}
                  />
                  <Route
                    path="/whatsapp-templates"
                    element={<Suspense fallback={<Loader text="Loading WhatsApp Templates..." />}><WhatsAppTemplatesPage /></Suspense>}
                  />
                  <Route
                    path="/automations"
                    element={
                      <Suspense fallback={<Loader text="Loading Automation Rules..." />}>
                        <AutomationsPage panelMode="lead_marketing" />
                      </Suspense>
                    }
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
