import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FiFileText,
  FiDownload,
  FiEye,
  FiSearch,
  FiRefreshCw,
  FiClock,
  FiCheckCircle,
  FiAlertCircle,
  FiPhone,
  FiMail,
  FiArrowRight,
  FiDollarSign,
  FiPackage,
  FiLayers,
  FiCalendar,
  FiUser,
  FiShield,
  FiExternalLink,
  FiShoppingCart,
} from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import toast from 'react-hot-toast';
import axiosInstance from '@/utils/axiosInstance';
import useSmartAutoRefresh from '@/hooks/useSmartAutoRefresh';
import EpcPoQuotesSection from './components/EpcPoQuotesSection';
import { useLanguage } from '@/i18n/LanguageContext';

const STATUS_CONFIG = {
  draft: { labelKey: 'qt_st_draft', bg: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700', dot: 'bg-slate-400' },
  generated: { labelKey: 'qt_st_generated', bg: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800/60', dot: 'bg-blue-500' },
  sent: { labelKey: 'qt_st_sent', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-400 dark:border-indigo-800/60', dot: 'bg-indigo-500' },
  viewed: { labelKey: 'qt_st_viewed', bg: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-800/60', dot: 'bg-purple-500' },
  follow_up_pending: { labelKey: 'qt_st_follow_up_pending', bg: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800/60', dot: 'bg-amber-500' },
  interested: { labelKey: 'qt_st_interested', bg: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-400 dark:border-cyan-800/60', dot: 'bg-cyan-500' },
  negotiation: { labelKey: 'qt_st_negotiation', bg: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800/60', dot: 'bg-orange-500' },
  order_expected: { labelKey: 'qt_st_order_expected', bg: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:text-teal-400 dark:border-teal-800/60', dot: 'bg-teal-500' },
  converted: { labelKey: 'qt_st_converted', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800/60', dot: 'bg-emerald-500' },
  expired: { labelKey: 'qt_st_expired', bg: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-800/60', dot: 'bg-rose-500' },
  lost: { labelKey: 'qt_st_lost', bg: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800/60', dot: 'bg-red-500' },
  revised: { labelKey: 'qt_st_revised', bg: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700', dot: 'bg-gray-400' },
};

function formatINR(paise) {
  if (paise == null || isNaN(paise)) return '₹0';
  const rupees = Math.round(paise / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}

export default function EpcQuotations() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [quotes, setQuotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState('all'); // all | drafts | active | converted
  const [sectionTab, setSectionTab] = useState(
    requestedTab === 'po_requests' || requestedTab === 'po_quotes' ? 'po_quotes' : 'proposals'
  ); // proposals | po_quotes
  const [poQuotesCount, setPoQuotesCount] = useState(0);
  const [errorState, setErrorState] = useState(null);

  // Fetch Quotes with auto-retry on transient network restart
  const fetchQuotes = useCallback(async (retryCount = 0, silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setErrorState(null);
    try {
      const res = await axiosInstance.get('/india/v1/shop/quotes', {
        params: { limit: 100, sort_by: 'created_at', sort_dir: -1 }
      });
      if (res.data?.status === 'success' && res.data.data?.quotes) {
        setQuotes(res.data.data.quotes);
      } else {
        setQuotes([]);
      }
      if (silent) setErrorState(null);
    } catch (err) {
      console.error('Failed to load EPC quotes:', err);
      // If backend was restarting (ERR_CONNECTION_REFUSED / Network Error), retry once after 1.5s
      if (!silent && retryCount === 0 && (err.message === 'Network Error' || err.code === 'ERR_NETWORK')) {
        setTimeout(() => fetchQuotes(1, false), 1500);
        return;
      }
      if (!silent) {
        setErrorState(err.message === 'Network Error' ? t('qt_err_network') : (err.response?.data?.message || t('qt_err_fetch')));
        setQuotes([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [t]);

  const fetchPoQuotesCount = useCallback(() => {
    axiosInstance
      .get('/india/v1/shop/po-quotes/my-requests', { params: { limit: 1 } })
      .then((res) => setPoQuotesCount(res.data?.data?.pagination?.total || 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchQuotes();
    fetchPoQuotesCount();
  }, [fetchQuotes, fetchPoQuotesCount]);

  useSmartAutoRefresh(
    ['quotes', 'orders', 'accounts', 'kits', 'cluster_pricing', 'notifications'],
    () => {
      fetchQuotes(0, true);
      fetchPoQuotesCount();
    }
  );

  useEffect(() => {
    if (requestedTab === 'po_requests' || requestedTab === 'po_quotes') {
      setSectionTab('po_quotes');
    } else if (!loading && !requestedTab && quotes.length === 0 && poQuotesCount > 0) {
      setSectionTab('po_quotes');
    }
  }, [requestedTab, loading, quotes.length, poQuotesCount]);
  // Handle PDF Download
  const handleDownloadPdf = async (e, quote) => {
    e.stopPropagation();
    const quoteId = quote._id;
    const refNumber = quote.quote_number || `DRAFT-${quoteId.slice(-6).toUpperCase()}`;

    setDownloadingId(quoteId);
    const toastId = toast.loading(t('qt_pdf_loading', { ref: refNumber }));

    try {
      const response = await axiosInstance.get(`/india/v1/shop/quotes/${quoteId}/pdf`, {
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
      setDownloadingId(null);
    }
  };

  // KPI Calculations
  const stats = useMemo(() => {
    const total = quotes.length;
    const drafts = quotes.filter(q => q.status === 'draft');
    const active = quotes.filter(q => !['converted', 'expired', 'lost', 'revised', 'draft'].includes(q.status));
    const converted = quotes.filter(q => q.status === 'converted');
    const trialKitsCount = quotes.filter(q => q.is_trial_kit || q.quote_type === 'trial_kit').length;

    const totalPipelineValue = quotes
      .filter(q => !['expired', 'lost', 'revised'].includes(q.status))
      .reduce((sum, q) => sum + (q.total_amount_paise || 0), 0);

    return {
      total,
      draftCount: drafts.length,
      activeCount: active.length,
      convertedCount: converted.length,
      trialKitsCount,
      totalPipelineValue,
    };
  }, [quotes]);

  // Filtered list
  const filteredQuotes = useMemo(() => {
    return quotes.filter(q => {
      // Tab filter
      if (statusTab === 'drafts' && q.status !== 'draft') return false;
      if (statusTab === 'active' && ['converted', 'expired', 'lost', 'revised', 'draft'].includes(q.status)) return false;
      if (statusTab === 'converted' && q.status !== 'converted') return false;
      if (statusTab === 'trial' && !q.is_trial_kit && q.quote_type !== 'trial_kit') return false;

      // Text search
      if (search.trim()) {
        const query = search.toLowerCase();
        const refNo = (q.quote_number || `DRAFT-${q._id.slice(-6)}`).toLowerCase();
        const kitName = (q.combo_kit_snapshot?.name || '').toLowerCase();
        const bdeName = (q.bde_snapshot?.full_name || '').toLowerCase();
        const franchiseeName = (q.franchisee_snapshot?.business_name || '').toLowerCase();
        const isTrialMatch = (q.is_trial_kit || q.quote_type === 'trial_kit') && 'trial'.includes(query);
        return refNo.includes(query) || kitName.includes(query) || bdeName.includes(query) || franchiseeName.includes(query) || isTrialMatch;
      }
      return true;
    });
  }, [quotes, statusTab, search]);

  return (
    <div className="space-y-6 pb-12 max-w-7xl mx-auto px-2 sm:px-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-primary via-primary-end to-primary rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 opacity-10 pointer-events-none flex items-center pr-8">
          <FiFileText size={180} />
        </div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-sm text-xs font-semibold text-white/90 mb-2">
              <FiShield className="text-accent" /> {t('qt_header_badge')}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {t('qt_header_title')}
            </h1>
            <p className="text-sm text-white/80 max-w-2xl mt-1">
              {t('qt_header_sub')}
            </p>
          </div>
          <button
            onClick={() => fetchQuotes(0, false)}
            disabled={loading}
            className="self-start md:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-sm transition font-semibold text-sm border border-white/20 shrink-0 cursor-pointer"
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} />
            <span>{t('qt_refresh')}</span>
          </button>
        </div>
      </div>

      {/* Section Switcher: Project Proposals vs Bulk PO Quote Requests */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSectionTab('proposals')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
            sectionTab === 'proposals'
              ? 'bg-primary text-white shadow-sm'
              : 'bg-surface border border-border text-text-secondary hover:text-text-primary'
          }`}
        >
          {t('qt_tab_proposals', { count: quotes.length })}
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('po_quotes')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
            sectionTab === 'po_quotes'
              ? 'bg-amber-500 text-white shadow-sm'
              : 'bg-surface border border-border text-text-secondary hover:text-text-primary'
          }`}
        >
          {t('qt_tab_po_quotes', { count: poQuotesCount })}
        </button>
      </div>

      {sectionTab === 'po_quotes' ? (
        <EpcPoQuotesSection />
      ) : (
      <>
      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-text-secondary uppercase tracking-wider">{t('qt_kpi_total_lbl')}</span>
            <div className="w-8 h-8 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary flex items-center justify-center shrink-0">
              <FiFileText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-text-primary tabular-nums">{stats.total}</span>
            <span className="text-xs text-text-muted">{t('qt_kpi_total_unit')}</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-text-secondary uppercase tracking-wider">{t('qt_kpi_draft_lbl')}</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center shrink-0">
              <FiAlertCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-amber-600 tabular-nums">{stats.draftCount}</span>
            <span className="text-xs text-amber-600/80 font-medium">{t('qt_kpi_draft_unit')}</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-text-secondary uppercase tracking-wider">{t('qt_kpi_active_lbl')}</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center shrink-0">
              <FiClock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-2xl font-black text-blue-600 tabular-nums">{stats.activeCount}</span>
            <span className="text-xs text-blue-600/80 font-medium">{t('qt_kpi_active_unit')}</span>
          </div>
        </div>

        <div className="bg-surface p-4 rounded-xl border border-border shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-text-secondary uppercase tracking-wider">{t('qt_kpi_value_lbl')}</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 flex items-center justify-center shrink-0">
              <FiDollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-lg sm:text-xl font-black text-emerald-600 tabular-nums break-all">{formatINR(stats.totalPipelineValue)}</span>
            <span className="text-xs text-emerald-600/80 font-medium">{t('qt_kpi_value_unit')}</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search Controls */}
      <div className="bg-surface p-4 rounded-xl border border-border shadow-xs flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-bg rounded-xl border border-border w-full md:w-auto overflow-x-auto">
          {[
            { id: 'all', label: t('qt_filter_all', { count: stats.total }) },
            { id: 'drafts', label: t('qt_filter_drafts', { count: stats.draftCount }) },
            { id: 'active', label: t('qt_filter_active', { count: stats.activeCount }) },
            { id: 'trial', label: t('qt_filter_trial', { count: stats.trialKitsCount }) },
            { id: 'converted', label: t('qt_filter_converted', { count: stats.convertedCount }) },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setStatusTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${statusTab === tab.id
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Bar */}
        <div className="relative w-full md:w-80">
          <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('qt_search_ph')}
            className="w-full pl-9 pr-4 py-2 bg-bg border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-text-primary placeholder:text-text-muted"
          />
        </div>
      </div>

      {/* Quotations List */}
      {loading ? (
        <div className="bg-surface rounded-2xl border border-border p-12 text-center">
          <FiRefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
          <p className="text-text-secondary font-medium">{t('qt_loading')}</p>
        </div>
      ) : errorState ? (
        <div className="bg-surface rounded-2xl border border-border p-12 text-center max-w-lg mx-auto">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <FiAlertCircle size={32} />
          </div>
          <h3 className="text-lg font-bold text-text-primary">{t('qt_server_err_title')}</h3>
          <p className="text-sm text-text-secondary mt-1 mb-6">{errorState}</p>
          <button
            onClick={() => fetchQuotes(0)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition shadow-sm"
          >
            <FiRefreshCw className="w-4 h-4" />
            <span>{t('qt_retry_btn')}</span>
          </button>
        </div>
      ) : filteredQuotes.length === 0 ? (
        <div className="bg-surface rounded-2xl border border-border p-12 text-center max-w-lg mx-auto">
          <div className="w-16 h-16 rounded-2xl bg-primary-50 dark:bg-primary-900/30 text-primary flex items-center justify-center mx-auto mb-4">
            <FiFileText size={32} />
          </div>
          <h3 className="text-lg font-bold text-text-primary">{t('qt_empty_title')}</h3>
          <p className="text-sm text-text-secondary mt-1 mb-6">
            {search.trim()
              ? t('qt_empty_search')
              : statusTab !== 'all'
                ? t('qt_empty_tab', { tab: statusTab })
                : t('qt_empty_default')}
          </p>
          <button
            onClick={() => { setSearch(''); setStatusTab('all'); }}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition"
          >
            {t('qt_clear_filters')}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredQuotes.map((q) => {
            const stCfg = STATUS_CONFIG[q.status] || STATUS_CONFIG.draft;
            const refNumber = q.quote_number || `DRAFT-${q._id.slice(-6).toUpperCase()}`;
            const isDraft = q.status === 'draft';
            const bdeName = q.bde_snapshot?.full_name || t('qt_assigned_bde');
            const bdeMobile = q.bde_snapshot?.mobile || '';
            const kitSnap = q.combo_kit_snapshot || {};
            const kitName = kitSnap.name || t('qt_combo_fallback', { kw: q.kit_capacity_kw || 0 });
            const totalKw = q.total_kw || ((q.kit_capacity_kw || 0) * (q.quantity || 1));

            return (
              <motion.div
                key={q._id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-surface rounded-2xl border border-border hover:border-primary/40 hover:shadow-md transition-all duration-200 overflow-hidden"
              >
                <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  {/* Left: Quote Reference, Badges & Combo Kit */}
                  <div className="space-y-3 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm sm:text-base font-extrabold text-text-primary tracking-wide">
                        {refNumber}
                      </span>
                      {q.revision_number > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {t('qt_rev_short', { rev: q.revision_number })}
                        </span>
                      )}
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${stCfg.bg}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${stCfg.dot}`} />
                        {t(stCfg.labelKey)}
                      </span>
                      {(q.is_trial_kit || q.quote_type === 'trial_kit') && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-purple-100 text-purple-900 border border-purple-300 dark:bg-purple-900/40 dark:text-purple-300 dark:border-purple-800">
                          <FiPackage className="w-3.5 h-3.5 text-purple-700 dark:text-purple-300" />
                          {t('qt_trial_badge', { qty: q.trial_kit_quantity || q.quantity })}
                        </span>
                      )}
                      {isDraft && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-400">
                          {t('qt_draft_preview')}
                        </span>
                      )}
                    </div>

                    {/* Kit Details */}
                    <div>
                      <h4 className="text-base font-bold text-text-primary line-clamp-1 flex items-center gap-2">
                        <FiPackage className="text-primary shrink-0" />
                        <span>{kitName}</span>
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-text-secondary">
                        <span className="flex items-center gap-1">
                          <FiLayers className="text-text-muted" />
                          <span>{t('qt_units_kw_total', { qty: q.quantity || 1, kw: totalKw })}</span>
                        </span>
                        {q.delivery_address_snapshot?.district_name && (
                          <span>
                            {t('qt_delivery_loc', { dist: q.delivery_address_snapshot.district_name, state: q.delivery_address_snapshot.state_name })}
                          </span>
                        )}
                        <span className="flex items-center gap-1 text-text-muted">
                          <FiCalendar />
                          <span>{t('qt_issued_date', { date: new Date(q.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) })}</span>
                        </span>
                      </div>
                    </div>

                    {/* BDE Contact info strip */}
                    <div className="inline-flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-bg border border-border text-xs text-text-secondary">
                      <span className="font-semibold text-text-primary flex items-center gap-1.5">
                        <FiUser className="text-accent" />
                        {bdeName}
                      </span>
                      {bdeMobile && (
                        <>
                          <span className="text-border">|</span>
                          <a
                            href={`tel:${bdeMobile}`}
                            onClick={(e) => e.stopPropagation()}
                            className="hover:text-primary transition flex items-center gap-1"
                          >
                            <FiPhone className="w-3 h-3 text-text-muted" />
                            <span>{bdeMobile}</span>
                          </a>
                          <a
                            href={`https://wa.me/91${bdeMobile.replace(/\D/g, '')}?text=Hi%20${encodeURIComponent(bdeName)},%20I%20am%20reviewing%20Quotation%20${encodeURIComponent(refNumber)}.`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-emerald-600 hover:text-emerald-700 transition flex items-center gap-1 font-semibold"
                            title="Chat on WhatsApp"
                          >
                            <FaWhatsapp className="w-3.5 h-3.5" />
                            <span>{t('qt_whatsapp')}</span>
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Commercials & Action Buttons */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-4 shrink-0 pt-4 lg:pt-0 border-t lg:border-t-0 border-border">
                    <div className="text-left lg:text-right">
                      <div className="text-xs text-text-muted font-medium">{t('qt_total_val')}</div>
                      <div className="text-2xl font-black text-text-primary">
                        {formatINR(q.total_amount_paise)}
                      </div>
                      <div className="text-[11px] text-text-secondary">
                        {t('qt_incl_gst_del', { rate: q.gst_rate != null ? q.gst_rate : 5 })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      {/* Download PDF button */}
                      <button
                        onClick={(e) => handleDownloadPdf(e, q)}
                        disabled={downloadingId === q._id}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-primary-50 text-primary hover:bg-primary-100 dark:bg-primary-900/30 dark:hover:bg-primary-900/50 transition border border-primary/20 shadow-2xs"
                        title={t('qt_pdf_title')}
                      >
                        {downloadingId === q._id ? (
                          <FiRefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />
                        ) : (
                          <FiDownload className="w-3.5 h-3.5 text-primary" />
                        )}
                        <span>{t('qt_pdf_btn')}</span>
                      </button>

                      {/* View Details */}
                      <button
                        onClick={() => navigate(`/my-quotes/${q._id}`)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-surface text-text-primary hover:bg-bg border border-border transition shadow-2xs"
                        title={t('qt_details_title')}
                      >
                        <FiEye className="w-3.5 h-3.5 text-text-muted" />
                        <span>{t('qt_details_btn')}</span>
                      </button>

                      {/* Checkout Quotation Button */}
                      {q.status === 'converted' ? (
                        <span className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
                          <FiCheckCircle className="w-3.5 h-3.5" />
                          <span>{t('qt_ordered')}</span>
                        </span>
                      ) : q.status === 'expired' ? (
                        <span className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-50 text-rose-600 border border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800/60">
                          <FiClock className="w-3.5 h-3.5" />
                          <span>{t('qt_expired')}</span>
                        </span>
                      ) : isDraft ? (
                        <span className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                          <span>{t('qt_bde_review')}</span>
                        </span>
                      ) : (
                        <button
                          onClick={() => navigate(`/checkout?quote_id=${q._id}`)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-primary hover:bg-primary-hover text-white transition shadow-sm hover:shadow active:scale-95"
                          title={t('qt_checkout_title')}
                        >
                          <FiShoppingCart className="w-3.5 h-3.5" />
                          <span>{t('qt_checkout')}</span>
                          <FiArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      </>
      )}
    </div>
  );
}

