import { BrowserRouter, Route, Routes } from "react-router-dom"
import { Provider, useDispatch, useSelector } from "react-redux"
import store from "./app/store"
import Alert from "./Components/Alert"
import AddToCartPopup from "./Components/AddToCartPopup"
import { Toaster } from "react-hot-toast"
import AuthDialog from "./Components/AuthDialog"
import { Suspense, lazy, useEffect } from "react"
import { checkAuth } from "./features/auth.slice"
import { fetchCart, detectLocationByIp } from "./features/slice"
import WebsiteTelemetryTracker from "./Components/WebsiteTelemetryTracker"
import CookieConsentBanner from "./Components/CookieConsentBanner"
import BulkLeadEngagementManager from "./Components/BulkLeadEngagementManager"
import { LanguageProvider } from "./i18n/LanguageContext"
import { EpcTourProvider } from "./context/EpcTourContext"
import FirstLoginLanguageModal from "./Components/FirstLoginLanguageModal"

const LandingPage = lazy(() => import("./Pages/LandingPage.jsx"))
const EpcLeadFormPage = lazy(() => import("./Pages/EpcLeadFormPage.jsx"))
const ShopPage = lazy(() => import("./Pages/ShopPage.jsx"))
const BrowseByIndustry = lazy(() => import("./Pages/browse/BrowseByIndustry.jsx"))
const BrowseByGovtTender = lazy(() => import("./Pages/browse/BrowseByGovtTender.jsx"))
const Login = lazy(() => import("./Pages/Login"))
const SignUp = lazy(() => import("./Pages/SignUp"))
const ForgotPassword = lazy(() => import("./Pages/ForgotPassword"))
const PrivacyPolicy = lazy(() => import("./Pages/policies/PrivacyPolicy"))
const TermsOfService = lazy(() => import("./Pages/policies/TermsOfService"))
const RefundPolicy = lazy(() => import("./Pages/policies/RefundPolicy"))
const ShippingPolicy = lazy(() => import("./Pages/policies/ShippingPolicy"))
const PublicQrServicePage = lazy(() => import("./Pages/PublicQrServicePage"))
const Board = lazy(() => import("./Pages/Board"))

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading...</div>
)

function AppContent() {
  const dispatch = useDispatch();
  const { isAuthenticated } = useSelector(state => state.auth_slice);
  const { locationSource, locationPopupDismissCount, selectedDistrict } = useSelector(state => state.slice);

  useEffect(() => {
    dispatch(checkAuth());
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated) {
      dispatch(fetchCart());
    }
  }, [isAuthenticated, dispatch]);

  useEffect(() => {
    if (
      locationSource !== "manual" &&
      locationSource !== "account" &&
      !selectedDistrict
    ) {
      dispatch(detectLocationByIp());
    }
  }, [locationSource, selectedDistrict, dispatch]);

  return (
    <>
      <WebsiteTelemetryTracker />
      <CookieConsentBanner privacyHref="/privacy-policy" />
      <BulkLeadEngagementManager />
      <Alert />
      <AddToCartPopup />
      <Toaster position="top-right" />
      <AuthDialog />
      <FirstLoginLanguageModal />
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Public landing and shop pages */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/epc-lead-form" element={<EpcLeadFormPage />} />
        <Route path="/shop" element={<ShopPage />} />

        {/* Public Browse pages */}
        <Route path="/browse/industry" element={<BrowseByIndustry />} />
        <Route path="/browse/govt-tender" element={<BrowseByGovtTender />} />
        <Route path="/industry-brochure" element={<BrowseByIndustry />} />

        {/* Legal & Policy pages */}
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/terms-of-service" element={<TermsOfService />} />
        <Route path="/refund-policy" element={<RefundPolicy />} />
        <Route path="/shipping-policy" element={<ShippingPolicy />} />

        {/* Public QR Inverter Service Portal */}
        <Route path="/qr/:qrCode" element={<PublicQrServicePage />} />

        {/* Auth routes */}
        <Route path="/auth/signup" element={<SignUp />} />
        <Route path="/auth/login" element={<Login />} />
        <Route path="/auth/forgot-password" element={<ForgotPassword />} />

        {/* Protected store dashboard (Board handles all store routes) */}
        <Route path="/*" element={<Board />} />
      </Routes>
      </Suspense>
    </>
  );
}

function App() {
  return (
    <Provider store={store}>
      <LanguageProvider>
        <EpcTourProvider>
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </EpcTourProvider>
      </LanguageProvider>
    </Provider>
  )
}

export default App
