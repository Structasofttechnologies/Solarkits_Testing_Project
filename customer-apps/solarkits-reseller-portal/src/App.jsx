import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import WebsiteTelemetryTracker from "./components/WebsiteTelemetryTracker";
import CookieConsentBanner from "./components/CookieConsentBanner";
import FranchiseConsultationPopupManager from "./components/storefront/FranchiseConsultationPopupManager";
import DashboardLayout from "./components/DashboardLayout";
import ProtectedRoute from "./components/ProtectedRoute";

const FranchiseLanding = lazy(() => import("./pages/FranchiseLanding"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const DashboardHome = lazy(() => import("./pages/DashboardHome"));
const KycWorkspace = lazy(() => import("./pages/KycWorkspace"));
const MyTerritories = lazy(() => import("./pages/MyTerritories"));
const AuthorizedCatalog = lazy(() => import("./pages/AuthorizedCatalog"));
const MyOrders = lazy(() => import("./pages/MyOrders"));
const WalletPortal = lazy(() => import("./pages/WalletPortal"));
const MyCommission = lazy(() => import("./pages/MyCommission"));
const ProcurementInventory = lazy(() => import("./pages/ProcurementInventory"));
const StorefrontListings = lazy(() => import("./pages/StorefrontListings"));
const MyEpcBuyers = lazy(() => import("./pages/MyEpcBuyers"));
const EligibilityChecker = lazy(() => import("./pages/EligibilityChecker"));
const PoOrder = lazy(() => import("./pages/PoOrder"));
const LooseOrder = lazy(() => import("./pages/LooseOrder"));
const OnboardingPortal = lazy(() => import("./pages/OnboardingPortal"));
const ServiceTickets = lazy(() => import("./pages/ServiceTickets"));
const EpcQuotes = lazy(() => import("./pages/EpcQuotes"));
const CreateEpcQuote = lazy(() => import("./pages/CreateEpcQuote"));
const EpcQuoteDetail = lazy(() => import("./pages/EpcQuoteDetail"));
const EpcQuoteFollowupList = lazy(() => import("./pages/EpcQuoteFollowupList"));
const TrialKitQuotes = lazy(() => import("./pages/TrialKitQuotes"));
const CreateTrialKitQuote = lazy(() => import("./pages/CreateTrialKitQuote"));
const TrialKitQuoteDetail = lazy(() => import("./pages/TrialKitQuoteDetail"));
const TrialKitQuoteFollowupList = lazy(() => import("./pages/TrialKitQuoteFollowupList"));
const KnowledgeCenter = lazy(() => import("./pages/KnowledgeCenter"));

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading...</div>
);

export default function App() {
  return (
    <BrowserRouter>
      <WebsiteTelemetryTracker />
      <FranchiseConsultationPopupManager />
      <CookieConsentBanner privacyHref="https://solarkits.in/privacy-policy" />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Solarkits B2B Platform & Franchisee Storefront Routes */}
          <Route path="/" element={<FranchiseLanding />} />
          <Route path="/solarkits" element={<FranchiseLanding />} />
          <Route path="/store" element={<FranchiseLanding />} />
          <Route path="/products" element={<FranchiseLanding />} />
          <Route path="/franchise" element={<FranchiseLanding />} />
          <Route path="/franchise-plans" element={<FranchiseLanding />} />
          <Route path="/store-availability" element={<FranchiseLanding />} />
          <Route path="/eligibility" element={<EligibilityChecker />} />
          <Route path="/revenue-potential" element={<FranchiseLanding />} />

          {/* Partner Auth & Onboarding Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Protected Partner Routes */}
          <Route element={<ProtectedRoute />}>
            <Route path="/onboarding" element={<OnboardingPortal />} />

            {/* Dashboard Layout & Protected Pages */}
            <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardHome />} />
            <Route path="/kyc" element={<KycWorkspace />} />
            {/* <Route path="/plans" element={<PlansPortal />} /> */}
            <Route path="/territories" element={<MyTerritories />} />
            <Route path="/catalog" element={<AuthorizedCatalog />} />
            <Route path="/procurement-inventory" element={<ProcurementInventory />} />
            <Route path="/storefront-listings" element={<StorefrontListings />} />
            <Route path="/epc-buyers" element={<MyEpcBuyers />} />
            <Route path="/orders" element={<MyOrders />} />
            <Route path="/my-commission" element={<MyCommission />} />
            <Route path="/commission-rates" element={<Navigate to="/my-commission" replace />} />
            <Route path="/wallet" element={<WalletPortal />} />
            <Route path='/po-order' element={<PoOrder />} />
            <Route path='/loose-order' element={<LooseOrder />} />
            <Route path='/service-tickets' element={<ServiceTickets />} />
            <Route path='/epc-quotes' element={<EpcQuotes />} />
            <Route path='/epc-quotes/create' element={<CreateEpcQuote />} />
            <Route path='/epc-quotes/:id' element={<EpcQuoteDetail />} />
            <Route path='/epc-quote-followups' element={<EpcQuoteFollowupList />} />
            <Route path='/trial-kit-quotes' element={<TrialKitQuotes />} />
            <Route path='/trial-kit-quotes/create' element={<CreateTrialKitQuote />} />
            <Route path='/trial-kit-quotes/:id' element={<TrialKitQuoteDetail />} />
            <Route path='/trial-kit-quote-followups' element={<TrialKitQuoteFollowupList />} />
            <Route path='/knowledge-center' element={<KnowledgeCenter />} />
            <Route path='/how-to-use' element={<KnowledgeCenter />} />
          </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
