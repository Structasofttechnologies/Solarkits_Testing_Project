import { Route, Routes, useLocation, Navigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
const MotionDiv = motion.div;
import Header from "../../admin/components/Header";
import Drawer from "../../admin/components/Drawer";
import Loader from "../../admin/components/Loader";
import { FaChartLine, FaClipboardCheck, FaGlobe, FaCog, FaNewspaper } from "react-icons/fa";

const SeoOverviewDashboard = lazy(() => import("../../admin/pages/seo/SeoOverviewDashboard"));
const SeoGoalSettings = lazy(() => import("../../admin/pages/seo/SeoGoalSettings"));
const SeoWebsitePageManager = lazy(() => import("../../admin/pages/seo/SeoWebsitePageManager"));
const SeoBlogsManager = lazy(() => import("../../admin/pages/seo/SeoBlogsManager"));
const SeoIntegrationsPage = lazy(() => import("../../admin/pages/seo/SeoIntegrationsPage"));

const menus = [
  [
    {
      name: "1. SEO Overview Dashboard",
      icon: <FaChartLine />,
      path: "/seo-panel/dashboard",
      unique_id: "00000000",
    },
    {
      name: "2. SEO Goal & Target Settings",
      icon: <FaClipboardCheck />,
      path: "/seo-panel/goals",
      unique_id: "00000000",
    },
    {
      name: "3. Website & Page Management",
      icon: <FaGlobe />,
      path: "/seo-panel/websites",
      unique_id: "00000000",
    },
    {
      name: "4. SEO Blogs & Content",
      icon: <FaNewspaper />,
      path: "/seo-panel/blogs",
      unique_id: "00000000",
    },
  ],
  [
    {
      name: "16. SEO Integrations & API",
      icon: <FaCog />,
      path: "/seo-panel/integrations",
      unique_id: "00000000",
    },
  ],
];

export default function SeoDashboardPortal() {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(window.innerWidth >= 1024);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      setIsOpen(!mobile);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div className="flex h-screen bg-bg-primary text-text-primary overflow-hidden font-sans antialiased">
      <Drawer
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        isMobile={isMobile}
        menuItems={menus}
        menus={menus}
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
                  <Route path="/" element={<Navigate to="/seo-panel/dashboard" replace />} />
                  <Route
                    path="/dashboard"
                    element={
                      <Suspense fallback={<Loader text="Loading SEO Overview..." />}>
                        <SeoOverviewDashboard />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/goals"
                    element={
                      <Suspense fallback={<Loader text="Loading SEO Goal Settings..." />}>
                        <SeoGoalSettings />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/websites"
                    element={
                      <Suspense fallback={<Loader text="Loading Website & Page Master..." />}>
                        <SeoWebsitePageManager />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/blogs"
                    element={
                      <Suspense fallback={<Loader text="Loading SEO Blogs Manager..." />}>
                        <SeoBlogsManager />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/integrations"
                    element={
                      <Suspense fallback={<Loader text="Loading SEO Integrations..." />}>
                        <SeoIntegrationsPage />
                      </Suspense>
                    }
                  />
                  <Route path="*" element={<Navigate to="/seo-panel/dashboard" replace />} />
                </Routes>
              </MotionDiv>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}
