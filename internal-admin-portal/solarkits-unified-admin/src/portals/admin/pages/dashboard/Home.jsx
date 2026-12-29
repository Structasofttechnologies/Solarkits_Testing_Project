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

  // Fetch all dashboard data (single consolidated request with graceful fallback)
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

    try {
      const summaryRes = await mainDashboardApi.getSummary(requestParams, reqOpts);
      if (summaryRes?.success && summaryRes?.data) {
        const d = summaryRes.data;
        if (d.overview) setOverviewKpis(d.overview);
        if (d.websitePerformance) setWebsiteData(d.websitePerformance);
        if (d.enquiryFunnel) setEnquiryData(d.enquiryFunnel);
        if (d.epcNetwork) setEpcData(d.epcNetwork);
        if (d.salesPipeline) setPipelineData(d.salesPipeline);
        if (d.conversions) setConversionData(d.conversions);
        if (d.kitDemand) setDemandData(d.kitDemand);
        if (d.geography) setGeographyData(d.geography);
        if (d.clusterGeography) setClusterGeographyData(d.clusterGeography);
        if (d.revenueMargin) setRevenueData(d.revenueMargin);
        if (d.campaignPerformance) setCampaignData(d.campaignPerformance);
        if (d.insightsAi) setInsightsAiData(d.insightsAi);
        if (summaryRes?.meta?.activeEpcDays && !filters.activeEpcDays) {
          setSavedActiveEpcDays(Number(summaryRes.meta.activeEpcDays));
        }
        setLastUpdated(new Date().toISOString());
        if (abortControllerRef.current === controller) inFlightRef.current = false;
        return;
      }
    } catch (summaryErr) {
      if (axios.isCancel(summaryErr) || summaryErr?.code === 'ERR_CANCELED' || summaryErr?.name === 'AbortError') {
        if (abortControllerRef.current === controller) inFlightRef.current = false;
        return;
      }
      if (summaryErr?.response?.status === 429 || summaryErr?.message === 'Network Error') {
        cooldownUntilRef.current = Date.now() + 60000;
      }
      // Only fall back to legacy multi-endpoint mode if /summary endpoint is not present (404)
      if (summaryErr?.response?.status !== 404) {
        console.error('[MainDashboard] Load error:', summaryErr);
        setError(summaryErr.message || 'Failed to load dashboard data. Check database connections.');
        if (abortControllerRef.current === controller) {
          setLoading(false);
          inFlightRef.current = false;
        }
        return;
      }
    } finally {
      if (abortControllerRef.current === controller && !controller.signal.aborted) {
        setLoading(false);
      }
    }

    // Legacy 404 fallback: load sections independently with allSettled so fast sections render immediately
    try {
      setLoading(true);
      const applyResult = (settled, setter, useFullPayload = false) => {
        if (settled.status === 'fulfilled' && settled.value?.success) {
          setter(useFullPayload ? settled.value : settled.value.data || {});
        }
      };

      const tasks = [
        mainDashboardApi.getOverviewKpis(requestParams, reqOpts).then((r) => {
          if (r?.success) setOverviewKpis(r.data || []);
        }),
        mainDashboardApi.getWebsitePerformance(requestParams, reqOpts).then((r) => {
          if (r?.success) setWebsiteData(r.data || {});
        }),
        mainDashboardApi.getEnquiryFunnel(requestParams, reqOpts).then((r) => {
          if (r?.success) setEnquiryData(r.data || {});
        }),
        mainDashboardApi.getEpcNetwork(requestParams, reqOpts).then((r) => {
          if (r?.success) setEpcData(r.data || {});
        }),
        mainDashboardApi.getSalesPipeline(requestParams, reqOpts).then((r) => {
          if (r?.success) setPipelineData(r.data || {});
        }),
        mainDashboardApi.getConversionAnalytics(requestParams, reqOpts).then((r) => {
          if (r?.success) setConversionData(r.data || {});
        }),
        mainDashboardApi.getKitDemand(requestParams, reqOpts).then((r) => {
          if (r?.success) setDemandData(r.data || {});
        }),
        mainDashboardApi.getGeographyAnalytics(requestParams, reqOpts).then((r) => {
          if (r?.success) setGeographyData(r.data || []);
        }),
        mainDashboardApi.getClusterGeographyAnalytics(requestParams, reqOpts).then((r) => {
          if (r?.success) setClusterGeographyData(r || {});
        }),
        mainDashboardApi.getRevenueMargin(requestParams, reqOpts).then((r) => {
          if (r?.success) setRevenueData(r.data || {});
        }),
        mainDashboardApi.getCampaignPerformance(requestParams, reqOpts).then((r) => {
          if (r?.success) setCampaignData(r.data || {});
        }),
        mainDashboardApi.getInsightsAi(requestParams, reqOpts).then((r) => {
          if (r?.success) setInsightsAiData(r.data || {});
        }),
      ];

      const results = await Promise.allSettled(tasks);
      if (results.every((r) => r.status === 'fulfilled')) {
        setLastUpdated(new Date().toISOString());
      } else {
        const failedCount = results.filter((r) => r.status === 'rejected').length;
        if (failedCount === results.length) {
          setError('Failed to load dashboard data. Check database connections.');
        } else {
          setLastUpdated(new Date().toISOString());
        }
      }
      void applyResult;
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
        inFlightRef.current = false;
      }
    }
  }, [filters]);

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

  return (
    <div className="w-full max-w-[1700px] mx-auto pb-16">
      {/* Top Welcome & Subtitle */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-text-primary dark:text-text-primary-dark tracking-tight">
            Main Admin Dashboard
          </h1>
          <p className="text-xs text-text-secondary dark:text-text-secondary-dark mt-0.5">
            Consolidated enterprise monitoring: Traffic, enquiries, EPC network, sales pipeline, conversion, kit demand, geography & revenue
          </p>
        </div>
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
