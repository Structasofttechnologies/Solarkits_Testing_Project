import { Suspense, lazy } from "react";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import './App.css';
import WebsiteTelemetryTracker from "./components/WebsiteTelemetryTracker";
import CookieConsentBanner from "./components/CookieConsentBanner";

const LandingPage = lazy(() => import("./pages/LandingPage"));
const HowItWorksPage = lazy(() => import("./pages/HowItWorksPage"));
const IndustriesPage = lazy(() => import("./pages/IndustriesPage"));
const PrivacyPolicy = lazy(() => import("./pages/policies/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/policies/TermsOfService"));
const RefundPolicy = lazy(() => import("./pages/policies/RefundPolicy"));
const ShippingPolicy = lazy(() => import("./pages/policies/ShippingPolicy"));

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading...</div>
);

function App() {
  return (
    <BrowserRouter>
      <WebsiteTelemetryTracker />
      <CookieConsentBanner privacyHref="/privacy-policy" />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public landing page */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />

          {/* Industry Solutions & Media Showcase */}
          <Route path="/industries" element={<IndustriesPage />} />
          <Route path="/industries/:industrySlug" element={<IndustriesPage />} />

          {/* Legal & Policy Pages */}
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/shipping-policy" element={<ShippingPolicy />} />

          {/* Fallback all other routes to home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}


export default App;
