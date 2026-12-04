import { useSelector } from "react-redux";
import { Navigate } from "react-router-dom";
import Seo from "./Seo"

const ProtectedRoute = ({ children }) => {
  const { isAuthenticated } = useSelector((state) => state.auth_slice);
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
    <Navigate to="/auth/login" />
  );
};
export default ProtectedRoute;
