import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { BdeAuthProvider } from './context/BdeAuthContext';
import BdeProtectedRoute from './components/BdeProtectedRoute';
import BdeLayout from './components/BdeLayout';

const BdeLogin = lazy(() => import('./pages/BdeLogin'));
const BdeDashboard = lazy(() => import('./pages/BdeDashboard'));
const BdeLeads = lazy(() => import('./pages/BdeLeads'));
const BdeEpcLeads = lazy(() => import('./pages/BdeEpcLeads'));
const BdeEpcOnboardingWizard = lazy(() => import('./pages/BdeEpcOnboardingWizard'));
const BdeOrderHistoryAndKits = lazy(() => import('./pages/BdeOrderHistoryAndKits'));
const BdePerformanceRanking = lazy(() => import('./pages/BdePerformanceRanking'));
const BdeGoals = lazy(() => import('./pages/BdeGoals'));
const BdeStoreSetup = lazy(() => import('./pages/BdeStoreSetup'));
const BdeNotifications = lazy(() => import('./pages/BdeNotifications'));
const BdeProfile = lazy(() => import('./pages/BdeProfile'));
const BdeEpcQuotes = lazy(() => import('./pages/BdeEpcQuotes'));
const BdeCreateEpcQuote = lazy(() => import('./pages/BdeCreateEpcQuote'));
const BdeCreateTrialKitQuote = lazy(() => import('./pages/BdeCreateTrialKitQuote'));
const BdeEpcQuoteDetail = lazy(() => import('./pages/BdeEpcQuoteDetail'));
const BdeEpcQuoteFollowupList = lazy(() => import('./pages/BdeEpcQuoteFollowupList'));
const BdePoOrders = lazy(() => import('./pages/BdePoOrders'));
const BdeEpcAnalytics = lazy(() => import('./pages/BdeEpcAnalytics'));
const BdeCartLeads = lazy(() => import('./pages/BdeCartLeads'));
const BdeTrialKitFunnel = lazy(() => import('./pages/BdeTrialKitFunnel'));

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading...</div>
);

export default function App() {
  return (
    <BrowserRouter>
      <BdeAuthProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/login" element={<BdeLogin />} />

            <Route element={<BdeProtectedRoute />}>
              <Route element={<BdeLayout />}>
                <Route path="/" element={<BdeDashboard />} />
                <Route path="/trial-kit-funnel" element={<BdeTrialKitFunnel />} />
                <Route path="/leads" element={<BdeLeads />} />
                <Route path="/franchisee-leads" element={<BdeLeads />} />
                <Route path="/epc-leads" element={<BdeEpcLeads />} />
                <Route path="/epc-onboarding" element={<BdeEpcOnboardingWizard />} />
                <Route path="/epc-management" element={<BdeEpcOnboardingWizard />} />
                <Route path="/purchase-orders" element={<BdePoOrders />} />
                <Route path="/po-orders" element={<BdePoOrders />} />
                <Route path="/epc-analytics" element={<BdeEpcAnalytics />} />
                <Route path="/cart-leads" element={<BdeCartLeads />} />
                <Route path="/epc-quotes" element={<BdeEpcQuotes />} />
                <Route path="/epc-quotes/create" element={<BdeCreateEpcQuote />} />
                <Route path="/trial-kit-quotes/create" element={<BdeCreateTrialKitQuote />} />
                <Route path="/trial-kit-funnel/create-quote" element={<BdeCreateTrialKitQuote />} />
                <Route path="/epc-quotes/:id" element={<BdeEpcQuoteDetail />} />
                <Route path="/epc-quote-followups" element={<BdeEpcQuoteFollowupList />} />
                <Route path="/franchisees" element={<Navigate to="/#franchisee-goals-section" replace />} />
                <Route path="/order-history" element={<BdeOrderHistoryAndKits />} />
                <Route path="/ranking" element={<BdePerformanceRanking />} />
                <Route path="/goals" element={<BdeGoals />} />
                <Route path="/store-setup" element={<BdeStoreSetup />} />
                <Route path="/notifications" element={<BdeNotifications />} />
                <Route path="/profile" element={<BdeProfile />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BdeAuthProvider>
    </BrowserRouter>
  );
}