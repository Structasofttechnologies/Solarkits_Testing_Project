import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  FiArrowLeft,
  FiDownload,
  FiCalendar,
  FiPackage,
  FiLayers,
  FiTruck,
  FiShield,
  FiUser,
  FiPhone,
  FiMail,
  FiCheckCircle,
  FiAlertCircle,
  FiClock,
  FiFileText,
  FiDollarSign,
  FiRefreshCw,
  FiExternalLink,
  FiHelpCircle,
  FiInfo,
  FiCheck,
  FiShoppingCart,
} from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import toast from 'react-hot-toast';
import axiosInstance from '@/utils/axiosInstance';
import useSmartAutoRefresh from '@/hooks/useSmartAutoRefresh';
import { useLanguage } from '@/i18n/LanguageContext';

const STATUS_CONFIG = {
  draft: { labelKey: 'qt_st_draft', bg: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300', dot: 'bg-slate-400' },
  generated: { labelKey: 'qt_st_generated', bg: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400', dot: 'bg-blue-500' },
  sent: { labelKey: 'qt_st_sent', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-400', dot: 'bg-indigo-500' },
  viewed: { labelKey: 'qt_st_viewed', bg: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400', dot: 'bg-purple-500' },
  follow_up_pending: { labelKey: 'qt_st_follow_up_pending', bg: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400', dot: 'bg-amber-500' },
  interested: { labelKey: 'qt_st_interested', bg: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-400', dot: 'bg-cyan-500' },
  negotiation: { labelKey: 'qt_st_negotiation', bg: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400', dot: 'bg-orange-500' },
  order_expected: { labelKey: 'qt_st_order_expected', bg: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:text-teal-400', dot: 'bg-teal-500' },
  converted: { labelKey: 'qt_st_converted', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400', dot: 'bg-emerald-500' },
  expired: { labelKey: 'qt_st_expired', bg: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400', dot: 'bg-rose-500' },
  lost: { labelKey: 'qt_st_lost', bg: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400', dot: 'bg-red-500' },
  revised: { labelKey: 'qt_st_revised', bg: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400', dot: 'bg-gray-400' },
};

function formatINR(paise) {
  if (paise == null || isNaN(paise)) return '₹0';
  const rupees = Math.round(paise / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}

export default function EpcQuoteDetail() {
  const { t } = useLanguage();
  const { id } = useParams();
  const navigate = useNavigate();

  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  // Fetch Quote Detail with auto-retry on transient restart
  const fetchQuote = useCallback(async (retryCount = 0, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await axiosInstance.get(`/india/v1/shop/quotes/${id}`);
      if (res.data?.status === 'success' && res.data.data) {
        setQuote(res.data.data);
        if (silent) setError('');
      } else if (!silent) {
        setError('Quotation details could not be retrieved.');
      }
    } catch (err) {
      console.error('Failed to load quote detail:', err);
      if (!silent && retryCount === 0 && (err.message === 'Network Error' || err.code === 'ERR_NETWORK')) {
        setTimeout(() => fetchQuote(1, false), 1500);
        return;
      }
      if (!silent) {
        setError(err.message === 'Network Error' ? 'Server connection error. Please verify the backend is running.' : (err.response?.data?.message || 'Quotation not found or you do not have permission to view it.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchQuote(0, false);
  }, [fetchQuote]);

  useSmartAutoRefresh(['quotes', 'orders', 'accounts', 'kits', 'cluster_pricing', 'notifications'], () => fetchQuote(0, true));

  // Handle PDF Download
  const handleDownloadPdf = async () => {
    if (!quote) return;
    const refNumber = quote.quote_number || `DRAFT-${quote._id.slice(-6).toUpperCase()}`;
    setDownloading(true);
    const toastId = toast.loading(t('qt_pdf_loading', { ref: refNumber }));

    try {
      const response = await axiosInstance.get(`/india/v1/shop/quotes/${quote._id}/pdf`, {
        responseType: 'blob',
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `SolarKits-Quote-${refNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      window.URL.revokeObjectURL(downloadUrl);
      document.body.removeChild(link);

      toast.success(t('qt_pdf_success', { ref: refNumber }), { id: toastId });
    } catch (err) {
      console.error('PDF download error:', err);
      toast.error(t('qt_pdf_error'), { id: toastId });
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-12 text-center">
        <FiRefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
        <p className="text-text-secondary font-medium">{t('qt_det_loading')}</p>
      </div>
    );
  }

  if (error || !quote) {
    return (
      <div className="max-w-xl mx-auto p-8 bg-surface rounded-2xl border border-border text-center my-12">
        <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-3">
          <FiAlertCircle size={24} />
        </div>
        <h3 className="text-lg font-bold text-text-primary">{t('qt_det_err_title')}</h3>
        <p className="text-sm text-text-secondary mt-1 mb-6">{error || t('qt_det_err_fallback')}</p>
        <button
          onClick={() => navigate('/my-quotes')}
          className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition"
        >
          {t('qt_det_back_btn')}
        </button>
      </div>
    );
  }

  const stCfg = STATUS_CONFIG[quote.status] || STATUS_CONFIG.draft;
  const refNumber = quote.quote_number || `DRAFT-${quote._id.slice(-6).toUpperCase()}`;
  const isDraft = quote.status === 'draft';
  const bdeName = quote.bde_snapshot?.full_name || t('qt_assigned_bde');
  const bdeMobile = quote.bde_snapshot?.mobile || '';
  const bdeEmail = quote.bde_snapshot?.email || '';
  const bdeCode = quote.bde_snapshot?.bde_id_code || '';
  const franchiseeName = quote.franchisee_snapshot?.business_name || null;
  const kitSnap = quote.combo_kit_snapshot || {};
  const kitName = kitSnap.name || t('qt_combo_fallback', { kw: quote.kit_capacity_kw || 0 });
  const totalKw = quote.total_kw || ((quote.kit_capacity_kw || 0) * (quote.quantity || 1));

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16 px-2 sm:px-4">
      {/* Top Navigation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/my-quotes"
          className="inline-flex items-center gap-2 text-sm font-semibold text-text-secondary hover:text-primary transition"
        >
          <FiArrowLeft className="w-4 h-4" />
          <span>{t('qt_det_back_all')}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {bdeMobile && (
            <a
              href={`https://wa.me/91${bdeMobile.replace(/\D/g, '')}?text=Hi%20${encodeURIComponent(bdeName)},%20I%20am%20reviewing%20Quotation%20${encodeURIComponent(refNumber)}.`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition"
            >
              <FaWhatsapp className="w-4 h-4" />
              <span>{t('qt_det_contact_bde')}</span>
            </a>
          )}

          <button
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-surface text-text-primary hover:bg-bg border border-border shadow-xs transition"
          >
            {downloading ? <FiRefreshCw className="w-4 h-4 animate-spin text-primary" /> : <FiDownload className="w-4 h-4 text-primary" />}
            <span>{t('qt_det_download_pdf')}</span>
          </button>

          {/* Accept & Checkout CTA */}
          {quote.status === 'converted' ? (
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
              <FiCheckCircle className="w-4 h-4 text-emerald-600" />
              <span>{t('qt_det_order_converted')}</span>
            </span>
          ) : quote.status === 'expired' ? (
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 text-rose-600 border border-rose-200">
              <FiClock className="w-4 h-4" />
              <span>{t('qt_det_proposal_expired')}</span>
            </span>
          ) : isDraft ? (
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
              <span>{t('qt_det_bde_preparing')}</span>
            </span>
          ) : (
            <button
              onClick={() => navigate(`/checkout?quote_id=${quote._id}`)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black bg-primary hover:bg-primary-hover text-white shadow-sm transition transform active:scale-95"
            >
              <FiShoppingCart className="w-4 h-4" />
              <span>{t('qt_det_accept_checkout')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Trial Kit Proposal Notice Banner if applicable */}
      {(quote.is_trial_kit || quote.quote_type === 'trial_kit') && (
        <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 dark:from-purple-950/40 dark:via-indigo-950/40 dark:to-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-2xl p-4 flex items-start gap-3 shadow-xs">
          <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <FiPackage className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-sm font-bold text-purple-950 dark:text-purple-200">
              {t('qt_det_trial_banner_title')}
            </h4>
            <p className="text-xs text-purple-900/80 dark:text-purple-300/80 mt-0.5 leading-relaxed">
              {t('qt_det_trial_banner_desc', { qty: quote.trial_kit_quantity || quote.quantity })}
            </p>
          </div>
        </div>
      )}

      {/* Main Quote Title Card */}
      <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-border">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="font-mono text-xl sm:text-2xl font-black text-text-primary tracking-wide">
                {refNumber}
              </span>
              {(quote.is_trial_kit || quote.quote_type === 'trial_kit') && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-purple-100 text-purple-900 border border-purple-300 dark:bg-purple-900/40 dark:text-purple-300 dark:border-purple-800">
                  <FiPackage className="w-3.5 h-3.5 text-purple-700" />
                  {t('qt_trial_badge', { qty: quote.trial_kit_quantity || quote.quantity })}
                </span>
              )}
              {quote.revision_number > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {t('qt_det_rev_full', { rev: quote.revision_number })}
                </span>
              )}
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${stCfg.bg}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${stCfg.dot}`} />
                {t(stCfg.labelKey)}
              </span>
              {isDraft && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-400">
                  {t('qt_det_draft_review')}
                </span>
              )}
            </div>
            <p className="text-xs text-text-muted flex items-center gap-2">
              <FiCalendar />
              <span>{t('qt_det_issued_on', { date: new Date(quote.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) })}</span>
              {quote.valid_until && (
                <>
                  <span>•</span>
                  <span>{t('qt_det_valid_until', { date: new Date(quote.valid_until).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) })}</span>
                </>
              )}
            </p>
          </div>

          <div className="text-left md:text-right">
            <span className="text-xs text-text-muted font-medium">{t('qt_det_total_amt')}</span>
            <div className="text-3xl font-black text-text-primary">
              {formatINR(quote.total_amount_paise)}
            </div>
            <span className="text-xs text-emerald-600 font-semibold">
              {t('qt_det_tax_incl', { rate: quote.gst_rate != null ? quote.gst_rate : 5 })}
            </span>
          </div>
        </div>

        {/* Assigned BDE & Channel Partner Strip */}
        <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-bg border border-border flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-50 dark:bg-primary-900/30 text-primary flex items-center justify-center shrink-0">
              <FiUser className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-bold text-text-muted uppercase tracking-wider">
                {t('qt_det_prepared_by')}
              </div>
              <div className="font-bold text-text-primary text-sm truncate">
                {bdeName} {bdeCode && <span className="text-xs text-text-muted font-normal">({bdeCode})</span>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-text-secondary">
                {bdeMobile && (
                  <a href={`tel:${bdeMobile}`} className="hover:text-primary transition flex items-center gap-1">
                    <FiPhone className="w-3 h-3 text-text-muted" />
                    <span>{bdeMobile}</span>
                  </a>
                )}
                {bdeEmail && (
                  <a href={`mailto:${bdeEmail}`} className="hover:text-primary transition flex items-center gap-1 truncate">
                    <FiMail className="w-3 h-3 text-text-muted" />
                    <span className="truncate">{bdeEmail}</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {franchiseeName ? (
            <div className="p-3.5 rounded-xl bg-bg border border-border flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-accent-50 dark:bg-accent-900/30 text-accent flex items-center justify-center shrink-0">
                <FiPackage className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold text-text-muted uppercase tracking-wider">
                  {t('qt_det_franchisee_lbl')}
                </div>
                <div className="font-bold text-text-primary text-sm truncate">
                  {franchiseeName}
                </div>
                <div className="text-xs text-text-secondary mt-1">
                  {quote.franchisee_snapshot?.mobile || t('qt_det_franchisee_sub')}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-bg border border-border flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center shrink-0">
                <FiShield className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold text-text-muted uppercase tracking-wider">
                  {t('qt_det_fulfillment_lbl')}
                </div>
                <div className="font-bold text-text-primary text-sm truncate">
                  {t('qt_det_fulfillment_name')}
                </div>
                <div className="text-xs text-text-secondary mt-1">
                  {t('qt_det_fulfillment_sub')}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Two Column Layout: Commercials & Technical Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols): Combo Kit & BOM Specifications */}
        <div className="lg:col-span-2 space-y-6">
          {/* Combo Kit Overview */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                <FiPackage className="text-primary" />
                <span>{t('qt_det_specs_title')}</span>
              </h3>
              <span className="px-2.5 py-1 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary font-bold text-xs">
                {t('qt_det_kw_system', { kw: quote.kit_capacity_kw || kitSnap.capacity_kw || 0 })}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-bg border border-border">
              <h4 className="font-bold text-base text-text-primary">{kitName}</h4>
              <p className="text-xs text-text-secondary mt-1">
                {kitSnap.description || t('qt_det_specs_desc_default')}
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-border text-center">
                <div className="p-2 rounded-lg bg-surface border border-border/60">
                  <span className="text-[10px] text-text-muted font-bold uppercase">{t('qt_det_sys_size')}</span>
                  <div className="font-black text-sm text-text-primary">{quote.kit_capacity_kw || 0} kW</div>
                </div>
                <div className="p-2 rounded-lg bg-surface border border-border/60">
                  <span className="text-[10px] text-text-muted font-bold uppercase">
                    {(quote.is_trial_kit || quote.quote_type === 'trial_kit') ? t('qt_det_trial_qty') : t('qt_det_qty')}
                  </span>
                  <div className="font-black text-sm text-text-primary">
                    {t('qt_det_units_val', { qty: quote.trial_kit_quantity || quote.quantity || 1 })}
                    {(quote.is_trial_kit || quote.quote_type === 'trial_kit') && (
                      <span className="block text-[10px] text-purple-600 font-bold">{t('qt_det_admin_pack')}</span>
                    )}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-surface border border-border/60">
                  <span className="text-[10px] text-text-muted font-bold uppercase">{t('qt_det_total_cap')}</span>
                  <div className="font-black text-sm text-text-primary">{totalKw} kW</div>
                </div>
                <div className="p-2 rounded-lg bg-surface border border-border/60">
                  <span className="text-[10px] text-text-muted font-bold uppercase">{t('qt_det_rate_kit')}</span>
                  <div className="font-black text-sm text-text-primary">{formatINR(quote.price_per_kit_paise)}</div>
                </div>
              </div>
            </div>

            {/* Bill of Materials (BOM) Sub-Components */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                {t('qt_det_key_comp_title')}
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Solar Panels */}
                <div className="p-3.5 rounded-xl border border-border bg-surface flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                    <FiLayers className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-text-muted uppercase">{t('qt_det_pv_lbl')}</span>
                    <div className="font-bold text-xs text-text-primary">
                      {kitSnap.panel_brand || t('qt_det_pv_default')}
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      {t('qt_det_pv_sub')}
                    </div>
                  </div>
                </div>

                {/* Solar Inverter */}
                <div className="p-3.5 rounded-xl border border-border bg-surface flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <FiPackage className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-text-muted uppercase">{t('qt_det_inv_lbl')}</span>
                    <div className="font-bold text-xs text-text-primary">
                      {kitSnap.inverter_brand || t('qt_det_inv_default')}
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      {t('qt_det_inv_sub')}
                    </div>
                  </div>
                </div>

                {/* BOS & Protection Kit */}
                <div className="p-3.5 rounded-xl border border-border bg-surface flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <FiShield className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-text-muted uppercase">{t('qt_det_bos_lbl')}</span>
                    <div className="font-bold text-xs text-text-primary">
                      {t('qt_det_bos_name')}
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      {kitSnap.bos_details || t('qt_det_bos_default')}
                    </div>
                  </div>
                </div>

                {/* Structure / Mounting */}
                <div className="p-3.5 rounded-xl border border-border bg-surface flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                    <FiCheckCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-text-muted uppercase">{t('qt_det_war_lbl')}</span>
                    <div className="font-bold text-xs text-text-primary">
                      {quote.warranty_snapshot?.name || t('qt_det_war_default')}
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      {t('qt_det_war_sub')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Delivery & Site Information */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs">
            <h3 className="text-base font-bold text-text-primary flex items-center gap-2 mb-4">
              <FiTruck className="text-primary" />
              <span>{t('qt_det_del_title')}</span>
            </h3>

            <div className="p-4 rounded-xl bg-bg border border-border text-sm space-y-2">
              <div className="flex items-start gap-2">
                <span className="font-semibold text-text-primary min-w-28">{t('qt_det_dest_lbl')}</span>
                <span className="text-text-secondary">
                  {quote.delivery_address_snapshot?.shipping_address_line1 || quote.delivery_address_snapshot?.address || t('qt_det_dest_default')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-primary min-w-28">{t('qt_det_dist_state_lbl')}</span>
                <span className="text-text-secondary">
                  {quote.delivery_address_snapshot?.district_name || quote.territory?.district_name || 'N/A'}, {quote.delivery_address_snapshot?.state_name || quote.territory?.state_name || 'N/A'} - {quote.delivery_address_snapshot?.pincode || 'N/A'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-primary min-w-28">{t('qt_det_contact_lbl')}</span>
                <span className="text-text-secondary">
                  {quote.delivery_address_snapshot?.contact_person || quote.epc_snapshot?.contact_person || t('qt_det_client_incharge')} ({quote.delivery_address_snapshot?.mobile || quote.epc_snapshot?.mobile || 'N/A'})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-primary min-w-28">{t('qt_det_dispatch_lbl')}</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-primary-50 text-primary">
                  {quote.delivery_type === 'franchisee_warehouse' ? t('qt_det_dispatch_hub') : t('qt_det_dispatch_direct')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column (1 col): Commercial Breakdown & Terms */}
        <div className="space-y-6">
          {/* Price Breakdown Card */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
              <FiDollarSign className="text-primary" />
              <span>{t('qt_det_comm_title')}</span>
            </h3>

            <div className="space-y-3 text-sm divide-y divide-border">
              <div className="flex justify-between items-center pt-2">
                <span className="text-text-secondary">{t('qt_det_comm_base_rate')}</span>
                <span className="font-semibold text-text-primary">{formatINR(quote.price_per_kit_paise)}</span>
              </div>

              <div className="flex justify-between items-center pt-2">
                <span className="text-text-secondary">{t('qt_det_comm_qty')}</span>
                <span className="font-semibold text-text-primary">{t('qt_det_units_val', { qty: quote.quantity || 1 })}</span>
              </div>

              <div className="flex justify-between items-center pt-2">
                <span className="text-text-secondary">{t('qt_det_comm_subtotal')}</span>
                <span className="font-semibold text-text-primary">{formatINR(quote.product_subtotal_paise)}</span>
              </div>

              <div className="flex justify-between items-center pt-2">
                <span className="text-text-secondary">{t('qt_det_comm_warranty')}</span>
                <span className="font-semibold text-text-primary">{formatINR(quote.warranty_charges_paise || 0)}</span>
              </div>

              <div className="flex justify-between items-center pt-2">
                <span className="text-text-secondary">{t('qt_det_comm_freight')}</span>
                <span className="font-semibold text-text-primary">{formatINR(quote.delivery_charges_paise || 0)}</span>
              </div>

              <div className="flex justify-between items-center pt-2 font-bold">
                <span className="text-text-primary">{t('qt_det_comm_taxable')}</span>
                <span className="text-text-primary">{formatINR(quote.taxable_amount_paise)}</span>
              </div>

              <div className="flex justify-between items-center pt-2 text-text-secondary">
                <span>{t('qt_det_comm_gst', { rate: quote.gst_rate != null ? quote.gst_rate : 5 })}</span>
                <span className="font-semibold text-text-primary">{formatINR(quote.gst_amount_paise)}</span>
              </div>

              <div className="flex justify-between items-center pt-3 font-black text-lg text-primary">
                <span>{t('qt_det_comm_total')}</span>
                <span>{formatINR(quote.total_amount_paise)}</span>
              </div>
            </div>

            {/* Accept & Checkout Proposal Button */}
            {quote.status === 'converted' ? (
              <div className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs mt-4">
                <FiCheckCircle className="w-4 h-4 text-emerald-600" />
                <span>{t('qt_det_converted_box')}</span>
              </div>
            ) : quote.status === 'expired' ? (
              <div className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs mt-4">
                <FiClock className="w-4 h-4" />
                <span>{t('qt_det_expired_box')}</span>
              </div>
            ) : isDraft ? (
              <div className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs mt-4">
                <FiAlertCircle className="w-4 h-4 text-amber-600" />
                <span>{t('qt_det_draft_box')}</span>
              </div>
            ) : (
              <button
                onClick={() => navigate(`/checkout?quote_id=${quote._id}`)}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold text-sm shadow-md transition transform active:scale-95 mt-4"
              >
                <FiShoppingCart className="w-4 h-4" />
                <span>{t('qt_det_accept_proceed')}</span>
              </button>
            )}

            {/* Download PDF Action */}
            <button
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-surface hover:bg-bg border border-border text-text-primary font-bold text-xs shadow-2xs transition mt-2"
            >
              {downloading ? (
                <FiRefreshCw className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <FiDownload className="w-4 h-4 text-primary" />
              )}
              <span>{t('qt_det_download_full')}</span>
            </button>
          </div>

          {/* Terms & Validity Card */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-text-muted flex items-center gap-2">
              <FiInfo className="text-primary" />
              <span>{t('qt_det_terms_title')}</span>
            </h3>

            <div className="space-y-3 text-xs text-text-secondary">
              <div>
                <strong className="text-text-primary block mb-0.5">{t('qt_det_pay_terms_lbl')}</strong>
                <p>{quote.terms_snapshot?.payment_terms || t('qt_det_pay_terms_default')}</p>
              </div>

              <div>
                <strong className="text-text-primary block mb-0.5">{t('qt_det_del_terms_lbl')}</strong>
                <p>{quote.terms_snapshot?.delivery_terms || t('qt_det_del_terms_default')}</p>
              </div>

              <div>
                <strong className="text-text-primary block mb-0.5">{t('qt_det_validity_lbl')}</strong>
                <p>{t('qt_det_validity_text')}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

