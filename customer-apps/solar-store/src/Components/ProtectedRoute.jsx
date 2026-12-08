import { useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import Seo from "./Seo";

const ProtectedRoute = ({ children }) => {
  const { isAuthenticated, loading, authChecked } = useSelector((state) => state.auth_slice);
  const location = useLocation();

  if (!authChecked || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  return isAuthenticated ? (
    <>
      <Seo
        title="SolarKits | EPC Dashboard"
        description="SolarKits EPC account area."
        noindex
      />
      {children}
    </>
  ) : (
    <Navigate to="/auth/login" state={{ from: location }} replace />
  );
};
export default ProtectedRoute;