import Navbar from "./landingPage/Navbar";
import EpcBulkLeadForm from "../Components/EpcBulkLeadForm";
import Seo from "../Components/Seo";
import { FiLayers, FiShield, FiTruck, FiPhoneCall } from "react-icons/fi";
import { useLanguage } from "../i18n/LanguageContext";

export default function EpcLeadFormPage() {
  const { t } = useLanguage();
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Seo
        title="EPC Onboarding & Bulk Solar Kit Inquiry | SolarKits"
        description="Submit your EPC company details and bulk solar kit requirement for B2B wholesale pricing and pan-India dispatch."
        path="/epc-lead-form"
      />
      <Navbar />
      <main className="flex-1 py-10 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
        <div className="w-full max-w-5xl rounded-3xl bg-gradient-to-r from-primary-600 via-primary-500 to-navy-800 px-6 py-8 md:p-10 shadow-2xl text-white">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 backdrop-blur-sm">
                <FiLayers className="text-accent text-xs" />
                <span className="text-[11px] font-extrabold uppercase tracking-[0.2em]">
                  {t("elfp_badge")}
                </span>
              </div>
              <h1 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight">
                {t("elfp_title")}
              </h1>
              <p className="text-sm text-white/80 leading-relaxed">
                {t("elfp_desc")}
              </p>
              <div className="space-y-2 pt-2 text-xs text-white/85">
                <div className="flex items-center gap-2">
                  <FiShield className="text-accent shrink-0" />
                  <span>{t("elfp_feat_1")}</span>
                </div>
                <div className="flex items-center gap-2">
                  <FiTruck className="text-accent shrink-0" />
                  <span>{t("elfp_feat_2")}</span>
                </div>
                <div className="flex items-center gap-2">
                  <FiPhoneCall className="text-accent shrink-0" />
                  <span>{t("elfp_feat_3")}</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <EpcBulkLeadForm
                formKey="campaign_fill_form"
                source="marketing-campaign-lead-form"
                buttonText={t("elfp_btn")}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
