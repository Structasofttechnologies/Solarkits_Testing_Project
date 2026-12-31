/**
 * Home.jsx
 * SOLARKITS Main Admin Dashboard — Consolidated Executive Management Panel
 * Route: /admin-panel/home
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { FiLayers, FiAlertCircle, FiDownload, FiRefreshCw } from 'react-icons/fi';

import DashboardFilters from './main-dashboard/DashboardFilters';
import DashboardKpiCard from './main-dashboard/DashboardKpiCard';
import DashboardSectionNav from './main-dashboard/DashboardSectionNav';
import DashboardWebsiteSection from './main-dashboard/DashboardWebsiteSection';
import DashboardEnquirySection from './main-dashboard/DashboardEnquirySection';
import DashboardEpcSection from './main-dashboard/DashboardEpcSection';
import DashboardPipelineSection from './main-dashboard/DashboardPipelineSection';
import DashboardConversionSection from './main-dashboard/DashboardConversionSection';
import DashboardDemandSection from './main-dashboard/DashboardDemandSection';
import DashboardMapSection from './main-dashboard/DashboardMapSection';
import DashboardClusterMapSection from './main-dashboard/DashboardClusterMapSection';
import DashboardInsightsAiSection from './main-dashboard/DashboardInsightsAiSection';
import DashboardRevenueSection from './main-dashboard/DashboardRevenueSection';
import DashboardCampaignSection from './main-dashboard/DashboardCampaignSection';
import DashboardDrilldownDrawer from './main-dashboard/DashboardDrilldownDrawer';

import { mainDashboardApi } from '../../api/mainDashboardApi';
import { authHeaderObj } from '@/app/authHeader';

const ADMIN_API_URL = import.meta.env.VITE_API_URL || '/admin-api';

export default function Home() {
  const [dashboardPhaseMode, setDashboardPhaseMode] = useState('phase1_core_only');

  useEffect(() => {
    axios
      .get(`${ADMIN_API_URL}/solarshop/checkout-cart-settings?req_for=view&unique_id=ADM_ORDER_SETTINGS`, {
        headers: authHeaderObj(),
      })
      .then((res) => {
        const mode = res.data?.data?.dashboard_phase_mode;
        if (mode === 'all_sections' || mode === 'phase1_core_only') {
          setDashboardPhaseMode(mode);
        }
      })
      .catch(() => {});
  }, []);
  // Global Filter State
  const [filters, setFilters] = useState({
    dateRange: 'last_30_days',
    startDate: '',
    endDate: '',
    website: 'all',
    state: 'all',
    district: 'all',
    epcStatus: 'all',
    activeEpcDays: '',
    kitType: 'all',
    kitCapacity: 'all',
    salesSource: 'all',
    orderStatus: 'all',
    campaignId: 'all',
  });

  // Data States
  const [bootstrapData, setBootstrapData] = useState({});
  const [overviewKpis, setOverviewKpis] = useState([]);
  const [websiteData, setWebsiteData] = useState({});
  const [enquiryData, setEnquiryData] = useState({});
  const [epcData, setEpcData] = useState({});
  const [pipelineData, setPipelineData] = useState({});
  const [conversionData, setConversionData] = useState({});
  const [demandData, setDemandData] = useState({});
  const [geographyData, setGeographyData] = useState([]);
  const [clusterGeographyData, setClusterGeographyData] = useState({});
  const [revenueData, setRevenueData] = useState({});
  const [campaignData, setCampaignData] = useState({});
  const [insightsAiData, setInsightsAiData] = useState({});

  // Loading & Metadata States
  const [loading, setLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 4, failed: 0, currentLabel: '' });
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(0); // 0 = off, 30, 60, 300 seconds
  const [activeSection, setActiveSection] = useState('section-overview');
  const [savedActiveEpcDays, setSavedActiveEpcDays] = useState(30);
  const [savingActiveEpcDays, setSavingActiveEpcDays] = useState(false);

  // In-Page Drill-Down Drawer State
  const [drawerConfig, setDrawerConfig] = useState({
    isOpen: false,
    section: 'enquiries',
    kpiId: null,
    title: 'Detailed Records',
  });

  const timerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const hasMountedRef = useRef(false);

  // Filter change handler
  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  // Reset filters
  const handleResetFilters = () => {
    setFilters({
      dateRange: 'last_30_days',
      startDate: '',
      endDate: '',
      website: 'all',
      state: 'all',
      district: 'all',
      epcStatus: 'all',
      activeEpcDays: savedActiveEpcDays || '',
      kitType: 'all',
      kitCapacity: 'all',
      salesSource: 'all',
      orderStatus: 'all',
      campaignId: 'all',
    });
  };

  // Progressive batch loader: fast sections render immediately, circular ring tracks real completion
  const inFlightRef = useRef(false);
  const cooldownUntilRef = useRef(0);

  const loadDashboardData = useCallback(async ({ forceRefresh = false } = {}) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    inFlightRef.current = true;

    setLoading(true);
    setError(null);

    const requestParams = forceRefresh ? { ...filters, refresh: 'true' } : filters;
    const reqOpts = { signal: controller.signal };

    const coreTasks = [
      {
        label: 'Overview KPIs',
        run: () =>
          mainDashboardApi.getOverviewKpis(requestParams, reqOpts).then((r) => {
            if (r?.success) setOverviewKpis(r.data || []);
            return r;
          }),
      },
      {
        label: 'Website Performance',
        run: () =>
          mainDashboardApi.getWebsitePerformance(requestParams, reqOpts).then((r) => {
            if (r?.success) setWebsiteData(r.data || {});
            return r;
          }),
      },
      {
        label: 'Enquiry Funnel',
        run: () =>
          mainDashboardApi.getEnquiryFunnel(requestParams, reqOpts).then((r) => {
            if (r?.success) setEnquiryData(r.data || {});
            return r;
          }),
      },
      {
        label: 'EPC Network',
        run: () =>
          mainDashboardApi.getEpcNetwork(requestParams, reqOpts).then((r) => {
            if (r?.success) setEpcData(r.data || {});
            return r;
          }),
      },
    ];

    const extendedTasks =
      dashboardPhaseMode === 'all_sections'
        ? [
            {
              label: 'Sales Pipeline',
              run: () =>
                mainDashboardApi.getSalesPipeline(requestParams, reqOpts).then((r) => {
                  if (r?.success) setPipelineData(r.data || {});
                  return r;
                }),
            },
            {
              label: 'Conversion Analytics',
              run: () =>
                mainDashboardApi.getConversionAnalytics(requestParams, reqOpts).then((r) => {
                  if (r?.success) setConversionData(r.data || {});
                  return r;
                }),
            },
            {
              label: 'Revenue & Margin',
              run: () =>
                mainDashboardApi.getRevenueMargin(requestParams, reqOpts).then((r) => {
                  if (r?.success) setRevenueData(r.data || {});
                  return r;
                }),
            },
            {
              label: 'Kit Demand',
              run: () =>
                mainDashboardApi.getKitDemand(requestParams, reqOpts).then((r) => {
                  if (r?.success) setDemandData(r.data || {});
                  return r;
                }),
            },
            {
              label: 'Geography Map',
              run: () =>
                mainDashboardApi.getGeographyAnalytics(requestParams, reqOpts).then((r) => {
                  if (r?.success) setGeographyData(r.data || []);
                  return r;
                }),
            },
            {
              label: 'Cluster Geography',
              run: () =>
                mainDashboardApi.getClusterGeographyAnalytics(requestParams, reqOpts).then((r) => {
                  if (r?.success) setClusterGeographyData(r || {});
                  return r;
                }),
            },
            {
              label: 'Campaign Performance',
              run: () =>
                mainDashboardApi.getCampaignPerformance(requestParams, reqOpts).then((r) => {
                  if (r?.success) setCampaignData(r.data || {});
                  return r;
                }),
            },
            {
              label: 'Insights & AI',
              run: () =>
                mainDashboardApi.getInsightsAi(requestParams, reqOpts).then((r) => {
                  if (r?.success) setInsightsAiData(r.data || {});
                  return r;
                }),
            },
          ]
        : [];

    const allTasks = [...coreTasks, ...extendedTasks];
    const total = allTasks.length;
    let loaded = 0;
    let failed = 0;
    let cancelled = false;
    let hitRateLimit = false;

    setLoadProgress({
      loaded: 0,
      total,
      failed: 0,
      currentLabel: allTasks[0]?.label || '',
    });

    const BATCH_SIZE = 3;
    try {
      for (let i = 0; i < allTasks.length; i += BATCH_SIZE) {
        if (controller.signal.aborted || hitRateLimit) break;
        const batch = allTasks.slice(i, i + BATCH_SIZE);
        setLoadProgress((prev) => ({
          ...prev,
          currentLabel: batch.map((t) => t.label).join(', '),
        }));

        await Promise.allSettled(
          batch.map(async (task) => {
            try {
              const res = await task.run();
              if (controller.signal.aborted) {
                cancelled = true;
                return;
              }
              if (res?.meta?.activeEpcDays && !filters.activeEpcDays) {
                setSavedActiveEpcDays(Number(res.meta.activeEpcDays));
              }
              loaded += 1;
            } catch (err) {
              if (axios.isCancel(err) || err?.code === 'ERR_CANCELED' || err?.name === 'AbortError') {
                cancelled = true;
                return;
              }
              if (err?.response?.status === 429 || err?.message === 'Network Error') {
                cooldownUntilRef.current = Date.now() + 60000;
                hitRateLimit = true;
              }
              failed += 1;
            } finally {
              if (!controller.signal.aborted) {
                setLoadProgress((prev) => ({
                  ...prev,
                  loaded: loaded + failed,
                  failed,
                }));
              }
            }
          })
        );
      }

      if (!cancelled && !controller.signal.aborted) {
        if (failed === total) {
          setError('Failed to load dashboard data. Check database connections.');
        } else {
          setLastUpdated(new Date().toISOString());
          if (hitRateLimit) {
            setError('Some sections paused due to rate limit. Please wait a moment and retry.');
          }
        }
      }
    } finally {
      if (abortControllerRef.current === controller && !controller.signal.aborted) {
        setLoading(false);
        setLoadProgress((prev) => ({ ...prev, currentLabel: '' }));
        inFlightRef.current = false;
      }
    }
  }, [filters, dashboardPhaseMode]);

  // Load bootstrap filter masters on mount
  useEffect(() => {
    mainDashboardApi
      .getBootstrap()
      .then((res) => {
        if (res?.success) {
          setBootstrapData(res.data || {});
          if (res.data?.activeEpcDays) {
            setSavedActiveEpcDays(Number(res.data.activeEpcDays));
          }
        }
      })
      .catch((err) => console.warn('Bootstrap masters error:', err));
  }, []);

  // Save Admin Active EPC Days default to backend settings
  const handleSaveActiveEpcDays = async (daysVal) => {
    const parsed = Math.max(1, Math.min(365, Math.round(Number(daysVal) || 30)));
    setSavingActiveEpcDays(true);
    try {
      const res = await mainDashboardApi.updateEpcSettings({ active_epc_days: parsed });
      if (res?.success) {
        const persisted = Number(res.data?.active_epc_days || parsed);
        setSavedActiveEpcDays(persisted);
        setFilters((prev) => ({ ...prev, activeEpcDays: persisted }));
        await loadDashboardData({ forceRefresh: true });
      }
    } catch (err) {
      console.error('[MainDashboard] Failed to save Active EPC days:', err);
      setError(err?.response?.data?.message || 'Failed to save Active EPC days setting.');
    } finally {
      setSavingActiveEpcDays(false);
    }
  };

  const effectiveActiveEpcDays = Number(filters.activeEpcDays) || epcData?.activeEpcDays || savedActiveEpcDays || 30;

  // Reload data immediately on mount, debounced on subsequent filter changes
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      loadDashboardData();
      return;
    }
    const debounceId = setTimeout(() => {
      loadDashboardData();
    }, 200);
    return () => clearTimeout(debounceId);
  }, [loadDashboardData]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  // Handle auto-refresh interval timer (pauses when hidden, in-flight, or in 429 cooldown)
  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (autoRefresh > 0) {
      timerRef.current = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (inFlightRef.current || Date.now() < cooldownUntilRef.current) return;
        loadDashboardData({ forceRefresh: true });
      }, autoRefresh * 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [autoRefresh, loadDashboardData]);

  // Open drill-down drawer
  const handleOpenDrillDown = (sectionKey, title, kpiId = null) => {
    setDrawerConfig({
      isOpen: true,
      section: sectionKey || 'enquiries',
      kpiId: kpiId || null,
      title: title || 'Detailed Records',
    });
  };

  // Export full dashboard summary to CSV
  const handleExportDashboard = () => {
    if (!overviewKpis || overviewKpis.length === 0) return;
    const csvContent = [
      'KPI Title,Current Value,Previous Value,Change %,Trend',
      ...overviewKpis.map(
        (k) => `"${k.title}","${k.current}","${k.previous}","${k.pct}%","${k.trend}"`
      ),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `SOLARKITS_Main_Admin_Dashboard_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const progressPct = loadProgress.total > 0 ? Math.round((loadProgress.loaded / loadProgress.total) * 100) : 0;
  const remainingCount = Math.max(0, loadProgress.total - loadProgress.loaded);
  const ringRadius = 18;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (progressPct / 100) * ringCircumference;
  const isComplete = !loading && progressPct >= 100;

  return (
    <div className="w-full max-w-[1700px] mx-auto pb-16">
      {/* Top Welcome & Subtitle + Real-Time Circular Load Progress */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-text-primary dark:text-text-primary-dark tracking-tight">
            Main Admin Dashboard
          </h1>
          <p className="text-xs text-text-secondary dark:text-text-secondary-dark mt-0.5">
            Consolidated enterprise monitoring: Traffic, enquiries, EPC network, sales pipeline, conversion, kit demand, geography &amp; revenue
          </p>
        </div>

        {/* Real-time Progressive Loading Ring */}
        {loadProgress.total > 0 && (
          <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xs">
            <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  className="text-slate-200 dark:text-slate-700"
                />
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke={isComplete ? '#10b981' : '#2563eb'}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.3s ease' }}
                />
              </svg>
              <span className={`absolute text-[10px] font-black ${isComplete ? 'text-emerald-600' : 'text-blue-700 dark:text-blue-400'}`}>
                {progressPct}%
              </span>
            </div>
            <div className="leading-tight min-w-[130px]">
              <p className={`text-xs font-bold ${isComplete ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'}`}>
                {isComplete
                  ? loadProgress.failed > 0
                    ? `Loaded (${loadProgress.failed} failed)`
                    : 'All Sections Loaded'
                  : `Loading… ${loadProgress.loaded}/${loadProgress.total}`}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                {isComplete
                  ? `${loadProgress.total} sections ready`
                  : `${remainingCount} remaining${loadProgress.currentLabel ? ` • ${loadProgress.currentLabel}` : ''}`}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Error Alert if any */}
      {error && (
        <div className="mb-5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FiAlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => loadDashboardData({ forceRefresh: true })}
            className="px-3 py-1 font-bold bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. Global Common Filters Bar */}
      <DashboardFilters
        filters={filters}
        onChange={handleFilterChange}
        onReset={handleResetFilters}
        onRefresh={() => loadDashboardData({ forceRefresh: true })}
        loading={loading}
        lastUpdated={lastUpdated}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        bootstrapData={bootstrapData}
        onExport={handleExportDashboard}
        effectiveActiveEpcDays={effectiveActiveEpcDays}
        savedActiveEpcDays={savedActiveEpcDays}
        savingActiveEpcDays={savingActiveEpcDays}
        onSaveActiveEpcDays={handleSaveActiveEpcDays}
      />

      {/* 2. Overview: 16 KPI Cards Grid */}
      <div id="section-overview" className="scroll-mt-20 mb-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-text-secondary dark:text-text-secondary-dark flex items-center gap-1.5">
            <FiLayers className="w-3.5 h-3.5 text-primary" /> Key Performance Indicators (Overview)
          </h2>
          <span className="text-[11px] text-text-secondary">Click any card to drill down</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 gap-3">
          {overviewKpis.map((card) => (
            <DashboardKpiCard
              key={card.id}
              card={card}
              onDrillDown={handleOpenDrillDown}
            />
          ))}
        </div>
      </div>

      {/* Sticky Internal Section Navigation Bar */}
      <DashboardSectionNav
        activeSection={activeSection}
        onSelectSection={setActiveSection}
      />

      {/* 3. Website Performance */}
      <DashboardWebsiteSection
        data={websiteData}
        activeWebsite={filters.website}
        onWebsiteChange={(siteKey) => handleFilterChange('website', siteKey)}
        onDrillDown={handleOpenDrillDown}
      />

      {/* 4. Enquiry Funnel */}
      <DashboardEnquirySection
        data={enquiryData}
        onDrillDown={handleOpenDrillDown}
      />

      {/* 5. EPC Network */}
      <DashboardEpcSection
        data={epcData}
        activeEpcDays={effectiveActiveEpcDays}
        onDrillDown={handleOpenDrillDown}
      />

      {dashboardPhaseMode === 'phase1_core_only' ? (
        <div className="my-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
              Phase 1 Core Dashboard Mode Active
            </p>
            <p className="text-[11px] text-text-secondary">
              Showing Global Filters, KPIs, Website Performance, Enquiry Funnel &amp; Live EPC Status first. Switch to &quot;Show All Dashboard Sections&quot; in Checkout &amp; Cart Settings anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDashboardPhaseMode('all_sections')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold hover:bg-amber-600 cursor-pointer shrink-0"
          >
            Preview All Sections
          </button>
        </div>
      ) : (
        <>
          {/* 6. Sales Pipeline */}
          <DashboardPipelineSection
            data={pipelineData}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 7. Conversion Analytics (with Formula Verification Inspector) */}
          <DashboardConversionSection
            data={conversionData}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 8. Kit Potential & Demand */}
          <DashboardDemandSection
            data={demandData}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 9. Geography Analytics & Interactive India Map */}
          <DashboardMapSection
            data={geographyData}
            epcStatusFilter={filters.epcStatus}
            stateFilter={filters.state}
            onDrillDown={handleOpenDrillDown}
            onExport={handleExportDashboard}
          />

          {/* 9B. Franchise Cluster Geography Analytics & Interactive Map */}
          <DashboardClusterMapSection
            data={clusterGeographyData}
            epcStatusFilter={filters.epcStatus}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 10. Insights & Suggestive AI */}
          <DashboardInsightsAiSection
            data={insightsAiData}
            activeEpcDays={effectiveActiveEpcDays}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 11. Revenue & Margin */}
          <DashboardRevenueSection
            data={revenueData}
            onDrillDown={handleOpenDrillDown}
          />

          {/* 11. Campaign Performance */}
          <DashboardCampaignSection
            data={campaignData}
            onDrillDown={handleOpenDrillDown}
          />
        </>
      )}

      {/* In-Page Drill-Down Drawer */}
      <DashboardDrilldownDrawer
        isOpen={drawerConfig.isOpen}
        onClose={() => setDrawerConfig((prev) => ({ ...prev, isOpen: false, kpiId: null }))}
        section={drawerConfig.section}
        kpiId={drawerConfig.kpiId}
        title={drawerConfig.title}
        filters={filters}
        activeEpcDays={effectiveActiveEpcDays}
        bootstrapData={bootstrapData}
        onArchived={() => loadDashboardData({ forceRefresh: true })}
      />
    </div>
  );
}
