
import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Navbar from "./landingPage/Navbar";
import Footer from "./landingPage/Footer";
import PreconfiguredComboKit from "./dashboard/PreconfiguredComboKit";
import { fetchShopHierarchy, getAvailableKitData, fetchLiveInventory } from "../features/slice";
import { getStoreLandingContent } from "../services/storeLandingService";
import Seo from "../Components/Seo";

export default function ShopPage() {
  const dispatch = useDispatch();
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const [dynamicContent, setDynamicContent] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    getStoreLandingContent()
      .then((data) => {
        if (data) setDynamicContent(data.sections || data);
      })
      .catch(() => {});
  }, []);

  // Fetch shop hierarchy, admin combo kits, and live inventory
  useEffect(() => {
    dispatch(fetchShopHierarchy());
    const districtId = selectedDistrict?.id || selectedDistrict?._id;
    const stateId = selectedState?.id || selectedState?._id;
    dispatch(getAvailableKitData({ districtId, stateId }));
    if (districtId) {
      dispatch(fetchLiveInventory({ districtId }));
    } else {
      dispatch(fetchLiveInventory({}));
    }
  }, [selectedDistrict?.id, selectedDistrict?._id, selectedState?.id, selectedState?._id, dispatch]);

  const whatsappNumber = dynamicContent?.footer?.floating_whatsapp?.number || "917777939842";

  return (
    <div className="min-h-screen bg-solarbg text-text-primary flex flex-col selection:bg-primary-500 selection:text-white">
      <Seo
        title="Buy Solar Kits Online for EPC Projects | SolarKits"
        description="Shop preconfigured solar kits for your EPC projects. Compare kits by capacity and price, and order online."
        path="/shop"
      />
      {/* Public Website Sticky Navbar */}
      <Navbar headerConfig={dynamicContent?.header} />

      {/* Main Shop Container — Full Width Outside the ERP Dashboard */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5 space-y-10">
        <PreconfiguredComboKit withSeo={false}/>
      </main>

      {/* Public Website Footer */}
      <Footer footerConfig={dynamicContent?.footer} />

      {/* WhatsApp Floating Assistance Button */}
      <a
        href={`https://wa.me/${whatsappNumber}?text=Hello%20SolarKits,%20I%20am%20browsing%20the%20Solar%20Shop%20and%20need%20help%20choosing%20a%20combo%20kit.`}
        target="_blank"
        rel="noopener noreferrer"
        className="whatsapp-float"
        aria-label="Chat on WhatsApp"
        title="Chat with Solar Expert on WhatsApp"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="white">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        </svg>
      </a>
    </div>
  );
}
=======
import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Navbar from "./landingPage/Navbar";
import Footer from "./landingPage/Footer";
import PreconfiguredComboKit from "./dashboard/PreconfiguredComboKit";
import { fetchShopHierarchy, getAvailableKitData, fetchLiveInventory } from "../features/slice";
import { getStoreLandingContent } from "../services/storeLandingService";

export default function ShopPage() {
  const dispatch = useDispatch();
  const selectedDistrict = useSelector((state) => state.slice.selectedDistrict);
  const selectedState = useSelector((state) => state.slice.selectedState);
  const [dynamicContent, setDynamicContent] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = "Solar Shop — Complete Solar Combo Kits | SolarKits";
    getStoreLandingContent()
      .then((data) => {
        if (data) setDynamicContent(data.sections || data);
      })
      .catch(() => {});
  }, []);

  // Fetch shop hierarchy, admin combo kits, and live inventory
  useEffect(() => {
    dispatch(fetchShopHierarchy());
    const districtId = selectedDistrict?.id || selectedDistrict?._id;
    const stateId = selectedState?.id || selectedState?._id;
    dispatch(getAvailableKitData({ districtId, stateId }));
    if (districtId) {
      dispatch(fetchLiveInventory({ districtId }));
    } else {
      dispatch(fetchLiveInventory({}));
    }
  }, [selectedDistrict?.id, selectedDistrict?._id, selectedState?.id, selectedState?._id, dispatch]);

  const whatsappNumber = dynamicContent?.footer?.floating_whatsapp?.number || "917777939842";

  return (
    <div className="min-h-screen bg-solarbg text-text-primary flex flex-col selection:bg-primary-500 selection:text-white">
      {/* Public Website Sticky Navbar */}
      <Navbar headerConfig={dynamicContent?.header} />

      {/* Main Shop Container — Full Width Outside the ERP Dashboard */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5 space-y-10">
        <PreconfiguredComboKit />
      </main>

      {/* Public Website Footer */}
      <Footer footerConfig={dynamicContent?.footer} />

      {/* WhatsApp Floating Assistance Button */}
      <a
        href={`https://wa.me/${whatsappNumber}?text=Hello%20SolarKits,%20I%20am%20browsing%20the%20Solar%20Shop%20and%20need%20help%20choosing%20a%20combo%20kit.`}
        target="_blank"
        rel="noopener noreferrer"
        className="whatsapp-float"
        aria-label="Chat on WhatsApp"
        title="Chat with Solar Expert on WhatsApp"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="white">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        </svg>
      </a>
    </div>
  );
}