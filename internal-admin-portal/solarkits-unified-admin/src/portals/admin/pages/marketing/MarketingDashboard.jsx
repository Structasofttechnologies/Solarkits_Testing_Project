import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';
import {
  FaChartLine,
  FaEnvelope,
  FaWhatsapp,
  FaUsers,
  FaFunnelDollar,
  FaBullhorn,
  FaMousePointer,
  FaCheckCircle,
  FaArrowRight,
  FaPlus,
  FaCog,
  FaFilter,
  FaSyncAlt,
  FaMapMarkedAlt,
  FaCoins,
  FaGift,
  FaCopy,
  FaCheck,
  FaTimes,
  FaTag,
  FaWarehouse,
  FaClock,
  FaShieldAlt,
  FaTrophy,
  FaMedal,
  FaPercentage,
  FaBuilding,
  FaChartBar,
  FaSlidersH,
  FaFilePdf,
  FaExternalLinkAlt
} from 'react-icons/fa';
import { MdTrendingUp, MdVisibility } from 'react-icons/md';
import IndiaCampaignMap from './IndiaCampaignMap';
import KitIndustryDemandSection from './KitIndustryDemandSection';
import CampaignLifecycleButtons from './CampaignLifecycleButtons';
import CampaignFullDetailModal from './components/CampaignFullDetailModal';
import {
  fetchLiveActiveStates,
  fetchLiveClusters,
  fetchLiveQueueStatus,
  toggleLiveCoupon
} from './services/marketingDataService';
import { marketingHttp, extractApiError, ADMIN_API_BASE } from './services/marketingApi';

const EMPTY_DASHBOARD_DATA = {
  summary: {
    totalCampaigns: 0,
    activeCampaigns: 0,
    successfulCampaignsCount: 0,
    totalSent: 0,
    totalDelivered: 0,
    totalFailed: 0,
    totalRead: 0,
    totalClicks: 0,
    totalVisits: 0,
    totalLeads: 0,
    totalQualified: 0,
    totalConversions: 0,
    totalRevenue: 0,
    totalCost: 0,
    deliveryRate: '0.0',
    clickRate: '0.0',
    leadConversionRate: '0.0',
    qualifiedLeadRate: '0.0',
    salesConversionRate: '0.0',
    roi: '0.0',
    totalEpcs: 0,
    buyerEpcs: 0,
    verifiedEpcs: 0,
    registeredEpcs: 0,
    activeCouponsCount: 0,
    totalCouponsCount: 0,
    activeClustersCount: 0,
    activeStatesCount: 0,
    segmentGroupsCount: 0,
    segmentLeadsUploaded: 0,
    segmentRegistered: 0,
    segmentVerified: 0,
    segmentBuyers: 0,
    segmentRevenueInr: 0
  },
  channels: {
    email: { sent: 0, delivered: 0, read: 0, clicks: 0, visits: 0, leads: 0, conversions: 0, failed: 0 },
    whatsapp: { sent: 0, delivered: 0, read: 0, clicks: 0, visits: 0, leads: 0, conversions: 0, failed: 0 }
  },
  funnel: [],
  campaignsRanking: [],
  couponsList: [],
  epcTerritoryPerformance: [],
  ctaAnalytics: {
    totalCtaClicks: 0,
    uniqueClickers: 0,
    pdfDownloadsCount: 0,
    topCtasGlobal: [],
    recentClicks: []
  },
  uniqueLinksReport: [],
  campaignAttributedLeads: []
};

export default function MarketingDashboard({ panelMode = '', defaultTab = 'overview' }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isLeadMarketing =
    panelMode === 'lead_marketing' ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/lead-marketing-panel'));
  const activeSubTab = searchParams.get('tab') || defaultTab || 'overview';
  const [loading, setLoading] = useState(true);
  const [dashboardTab, setDashboardTab] = useState('analytics'); // 'analytics' | 'map'
  const [kitDemandSummary, setKitDemandSummary] = useState(null);
  const [queueStatus, setQueueStatus] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);

  // Live dynamic states & clusters from MongoDB
  const [liveStates, setLiveStates] = useState([]);
  const [liveClusters, setLiveClusters] = useState([]);
  const [epcTypesCatalog, setEpcTypesCatalog] = useState([]);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      fetchLiveActiveStates(),
      fetchLiveClusters(),
      fetchLiveQueueStatus(),
      marketingHttp.get(`${ADMIN_API_BASE}/epc-types/active`).then((r) => r.data?.data || r.data?.types || []).catch(() => [])
    ]).then(([sList, cList, qStat, etList]) => {
      if (!isMounted) return;
      if (Array.isArray(sList)) setLiveStates(sList);
      if (Array.isArray(cList)) setLiveClusters(cList);
      if (qStat) setQueueStatus(qStat);
      if (Array.isArray(etList)) setEpcTypesCatalog(etList);
    }).catch((err) => console.warn('Dashboard metadata notice:', err.message));
    return () => { isMounted = false; };
  }, []);

  // Global Dashboard Filters & Campaign Controls
  const [filterState, setFilterState] = useState('ALL');
  const [filterCluster, setFilterCluster] = useState('ALL');
  const [filterEpcType, setFilterEpcType] = useState('ALL');
  const [filterEpcSubtype, setFilterEpcSubtype] = useState('ALL');
  const [filterChannel, setFilterChannel] = useState('ALL');
  const [filterCampStatus, setFilterCampStatus] = useState('ALL');
  const [campBanner, setCampBanner] = useState(null);
  const [actingCampId, setActingCampId] = useState('');
  const [ctaModal, setCtaModal] = useState(null);
  const [ctaCampaignCatalog, setCtaCampaignCatalog] = useState([]);
  const [ctaFilters, setCtaFilters] = useState({
    channel: 'ALL',
    campaignId: 'ALL',
    datePreset: 'all',
    startDate: '',
    endDate: '',
    clickType: 'all',
    search: ''
  });
  const [ctaSearchInput, setCtaSearchInput] = useState('');

  const openCampaignCtaModal = async (campaignId, campaignMeta = null, initialTab = 'journey') => {
    setCtaModal({ loading: true, campaign: campaignMeta, ctaAnalytics: null, initialTab });
    try {
      const res = await marketingHttp.get(`/campaigns/${campaignId}/logs`);
      if (res.data?.success && res.data?.data) {
        setCtaModal({
          loading: false,
          initialTab,
          ...res.data.data,
          campaign: res.data.data.campaign || campaignMeta
        });
      } else {
        setCtaModal(null);
      }
    } catch (err) {
      setCampBanner({ type: 'error', text: extractApiError(err, 'Failed to load campaign details') });
      setCtaModal(null);
    }
  };

  const [data, setData] = useState(EMPTY_DASHBOARD_DATA);

  const fetchAnalytics = async (silent = false, overrideCtaFilters = null) => {
    if (!silent) setLoading(true);
    try {
      const activeCta = overrideCtaFilters || ctaFilters;
      const qs = new URLSearchParams();
      if (isLeadMarketing) {
        qs.set('panel', 'lead_marketing');
        qs.set('scope', 'lead_marketing');
      } else {
        qs.set('panel', 'epc_marketing');
      }
      if (activeCta.campaignId && activeCta.campaignId !== 'ALL') qs.set('cta_campaign_id', activeCta.campaignId);
      if (activeCta.channel && activeCta.channel !== 'ALL') qs.set('cta_channel', activeCta.channel);
      if (activeCta.clickType && activeCta.clickType !== 'all') qs.set('cta_click_type', activeCta.clickType);
      if (activeCta.datePreset && activeCta.datePreset !== 'all') qs.set('cta_date_preset', activeCta.datePreset);
      if (activeCta.datePreset === 'custom' && activeCta.startDate) qs.set('cta_start_date', activeCta.startDate);
      if (activeCta.datePreset === 'custom' && activeCta.endDate) qs.set('cta_end_date', activeCta.endDate);
      if (activeCta.search && activeCta.search.trim()) qs.set('cta_search', activeCta.search.trim());

      const [res, qStat] = await Promise.all([
        marketingHttp.get(`/analytics?${qs.toString()}`),
        fetchLiveQueueStatus()
      ]);
      if (res.data?.success && res.data?.data) {
        setData(res.data.data);
      }
      if (qStat) setQueueStatus(qStat);
    } catch (err) {
      console.warn('Analytics load error:', err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(false);
    marketingHttp
      .get('/kit-demand-geo')
      .then((res) => {
        if (res.data?.success) setKitDemandSummary(res.data.data);
      })
      .catch(() => { });
    marketingHttp
      .get(isLeadMarketing ? '/campaigns?panel=lead_marketing' : '/campaigns?panel=epc_marketing')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setCtaCampaignCatalog(res.data.data);
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setCtaFilters((prev) => (prev.search === ctaSearchInput ? prev : { ...prev, search: ctaSearchInput }));
    }, 300);
    return () => clearTimeout(t);
  }, [ctaSearchInput]);

  useEffect(() => {
    if (activeSubTab !== 'cta_analytics') return;
    fetchAnalytics(false, ctaFilters);
  }, [ctaFilters.channel, ctaFilters.campaignId, ctaFilters.datePreset, ctaFilters.startDate, ctaFilters.endDate, ctaFilters.clickType, ctaFilters.search, activeSubTab]);

  const ctaCampaignOptions = useMemo(() => {
    const source = ctaCampaignCatalog.length > 0 ? ctaCampaignCatalog : (data.campaignsRanking || []);
    return source.filter((c) => {
      if (ctaFilters.channel === 'ALL') return true;
      const t = String(c.campaign_type || c.channel || c.type || '').toLowerCase();
      if (ctaFilters.channel === 'email') return t === 'email' || t === 'both';
      if (ctaFilters.channel === 'whatsapp') return t === 'whatsapp' || t === 'both';
      return t === ctaFilters.channel;
    });
  }, [ctaCampaignCatalog, data.campaignsRanking, ctaFilters.channel]);

  const hasActiveCtaFilters =
    ctaFilters.channel !== 'ALL' ||
    ctaFilters.campaignId !== 'ALL' ||
    ctaFilters.datePreset !== 'all' ||
    ctaFilters.clickType !== 'all' ||
    Boolean(ctaFilters.search.trim());

  const resetCtaFilters = () => {
    setCtaSearchInput('');
    setCtaFilters({
      channel: 'ALL',
      campaignId: 'ALL',
      datePreset: 'all',
      startDate: '',
      endDate: '',
      clickType: 'all',
      search: ''
    });
  };

  useSmartAutoRefresh(['campaigns', 'leads', 'epcs', 'orders', 'coupons'], () => {
    fetchAnalytics(true);
  });

  const handleCampaignAction = async (id, action) => {
    const prefix = isLeadMarketing
      ? '/lead-marketing-panel'
      : window.location.pathname.startsWith('/admin-panel')
        ? '/admin-panel/marketing'
        : '/marketing-panel';
    if (action === 'edit') {
      navigate(`${prefix}/create-campaign?edit=${id}`);
      return;
    }
    if (action === 'rerun' && !window.confirm('⚠️ WARNING: Rerun karne se ALL recipients (jinko pehle msg ja chuka hai unko bhi!) reset hokar DOBARA msg jaayega aur stats 0 ho jaayenge.\n\nAgar sirf bache hue (queued) logon ko bhejna hai to Cancel karke Pause → Resume use karein.\n\nKya aap sach me sabko DOBARA bhejna chahte hain?')) return;
    setActingCampId(id);
    setCampBanner(null);
    try {
      const res = await marketingHttp.post(`/campaigns/${id}/${action}`);
      if (action === 'draft') {
        navigate(`${prefix}/create-campaign?edit=${id}`);
        return;
      }
      setCampBanner({ type: 'success', text: res?.data?.message || `Campaign ${action} executed.` });
      await fetchAnalytics();
    } catch (err) {
      setCampBanner({ type: 'error', text: extractApiError(err, `Failed to ${action} campaign`) });
    } finally {
      setActingCampId('');
    }
  };

  const handleRequestArchiveFromHub = async (camp) => {
    const reason = window.prompt(
      `Request archive for "${camp.name}" (${camp.code})?\nApproval is required in Admin Login → Archived Users → Archive Requests.\n\nReason:`,
      'Completed campaign — archive from main dashboard'
    );
    if (reason === null) return;
    setActingCampId(camp._id);
    setCampBanner(null);
    try {
      const res = await marketingHttp.post(`/campaigns/${camp._id}/request-archive`, {
        reason: reason.trim() || 'Completed campaign — archive from main dashboard'
      });
      setCampBanner({
        type: 'success',
        text: res?.data?.message || 'Archive request submitted for Admin approval in Admin Login.'
      });
      await fetchAnalytics();
    } catch (err) {
      setCampBanner({ type: 'error', text: extractApiError(err, 'Failed to request archive') });
    } finally {
      setActingCampId('');
    }
  };

  const s = data.summary || {};
  const campStatusCounts = s.campaignStatusCounts || {};

  // Rank Sorted Campaigns
  const rankedCampaigns = useMemo(() => {
    const list = [...(data.campaignsRanking || [])];
    list.sort((a, b) => (b.revenue || b.sent || 0) - (a.revenue || a.sent || 0));

    return list.filter((item) => {
      const statesArr = Array.isArray(item.state_names) ? item.state_names : (item.state ? [item.state] : []);
      const clustersArr = Array.isArray(item.cluster_names) ? item.cluster_names : (item.cluster ? [item.cluster] : []);
      const matchesState = filterState === 'ALL' || statesArr.some((st) => String(st || '').toLowerCase() === filterState.toLowerCase());
      const matchesCluster = filterCluster === 'ALL' || clustersArr.some((cl) => String(cl || '').toLowerCase().includes(filterCluster.toLowerCase()));
      const matchesChannel = filterChannel === 'ALL' || item.channel === filterChannel;
      const matchesStatus = filterCampStatus === 'ALL' || item.status === filterCampStatus;
      return matchesState && matchesCluster && matchesChannel && matchesStatus;
    });
  }, [data.campaignsRanking, filterState, filterCluster, filterChannel, filterCampStatus]);

  // Filtered Territory Performance
  const filteredTerritories = useMemo(() => {
    const list = [...(data.epcTerritoryPerformance || [])];
    return list.filter((item) => {
      const matchesState = filterState === 'ALL' || (item.state || '').toLowerCase() === filterState.toLowerCase();
      const matchesCluster = filterCluster === 'ALL' || (item.cluster || '').toLowerCase().includes(filterCluster.toLowerCase());
      const matchesType = filterEpcType === 'ALL' || item.dominantType === filterEpcType;
      const matchesSubtype =
        filterEpcSubtype === 'ALL' ||
        (filterEpcSubtype === 'REGISTERED' && (item.registeredCount || 0) > 0) ||
        (filterEpcSubtype === 'VERIFIED' && (item.verifiedCount || 0) > 0) ||
        (filterEpcSubtype === 'BUYER' && (item.buyerCount || 0) > 0);
      return matchesState && matchesCluster && matchesType && matchesSubtype;
    });
  }, [data.epcTerritoryPerformance, filterState, filterCluster, filterEpcType, filterEpcSubtype]);

  // Filtered Coupons
  const displayCoupons = useMemo(() => {
    return data.couponsList || [];
  }, [data.couponsList]);

  const handleCopyCode = (code) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleCouponToggle = async (coupon) => {
    if (!coupon?._id) return;
    setCampBanner(null);
    try {
      const updated = await toggleLiveCoupon(coupon._id);
      const nowActive = updated?.is_active;
      setCampBanner({
        type: 'success',
        text: nowActive
          ? `Coupon "${coupon.code}" is now ACTIVE (ON) for campaigns only.`
          : `Coupon "${coupon.code}" is now PAUSED (OFF) and disabled in campaigns.`
      });
      await fetchAnalytics(true);
    } catch (err) {
      setCampBanner({ type: 'error', text: extractApiError(err, 'Failed to toggle coupon') });
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100">

      {/* ── Top Header & Fast Actions ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaBullhorn className="w-3.5 h-3.5" />
            <span>SOLARKITS Marketing & Conversion Center</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
            {activeSubTab === 'cta_analytics' ? 'CTA & Click Analytics' : 'Marketing Dashboard'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeSubTab === 'cta_analytics'
              ? 'Filter live button clicks, PDF downloads, and per-user click attribution by campaign, channel, and date.'
              : 'Monitor real-time omnichannel campaigns, EPC lead generation, website UTM attribution, and territory sales targets.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Live Queue Pill */}
          {activeSubTab !== 'cta_analytics' && (
            <div className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs flex items-center gap-2 border border-slate-700 shadow-xs">
              <FaCoins className="text-amber-400" />
              <span>Dispatch Queue:</span>
              <strong className="text-emerald-400">{queueStatus?.stats?.totalSent || 0} Sent</strong>
              <span className="text-slate-400">
                • {queueStatus?.pendingInQueue || 0} Pending • {queueStatus?.stats?.totalFailed || 0} Failed
              </span>
            </div>
          )}

          {/* Dashboard View Switcher */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap">
            <button
              onClick={() => setDashboardTab('analytics')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${dashboardTab === 'analytics'
                ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
            >
              <FaChartLine />
              <span>Performance Analytics</span>
            </button>
            <button
              onClick={() => setDashboardTab('map')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${dashboardTab === 'map'
                ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
            >
              <FaMapMarkedAlt />
              <span>Live India Campaign Map</span>
            </button>
          </div>

          <button
            onClick={fetchAnalytics}
            disabled={loading}
            className="p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-slate-600 dark:text-slate-300 shadow-xs"
            title="Refresh Data"
          >
            <FaSyncAlt className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => navigate('/marketing-panel/create-campaign')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-sm font-bold shadow-md shadow-indigo-500/20 transition-all cursor-pointer flex items-center gap-2"
          >
            <FaPlus className="w-4 h-4" />
            <span>Create Campaign</span>
          </button>
        </div>
      </div>

      {dashboardTab === 'map' || activeSubTab === 'territory_map' ? (
        <IndiaCampaignMap />
      ) : activeSubTab === 'preferences' ? (
        <KitIndustryDemandSection onOpenTerritoryMap={() => setSearchParams({ tab: 'territory_map' })} />
      ) : (
        <>
          {activeSubTab === 'overview' && (
            <>
              {/* ── Executive Numbers Cards (100% Dynamic Live DB Metrics) ── */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">

                {/* 1. Active Campaigns */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 shadow-xs hover:border-indigo-500/50 transition-all">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider">Active Campaigns</span>
                    <FaBullhorn className="text-indigo-500" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                    {s.activeCampaigns ?? 0} <span className="text-xs font-normal text-slate-400">/ {s.totalCampaigns ?? 0} Total</span>
                  </div>
                  <div className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold mt-1 flex items-center gap-1">
                    <MdTrendingUp /> {s.totalSent ?? 0} Messages Dispatched
                  </div>
                </div>

                {/* 2. Total EPC Database + Breakdown */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 shadow-xs hover:border-blue-500/50 transition-all">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider">Total EPC Database</span>
                    <FaUsers className="text-blue-500" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                    {(s.totalEpcs ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                    <span className="text-emerald-600 font-bold">{(s.buyerEpcs ?? 0).toLocaleString('en-IN')} B</span> •
                    <span className="text-blue-600 font-bold">{(s.verifiedEpcs ?? 0).toLocaleString('en-IN')} V</span> •
                    <span className="text-amber-500 font-bold">{(s.registeredEpcs ?? 0).toLocaleString('en-IN')} R</span>
                  </div>
                </div>

                {/* 3. Active Coupons */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 shadow-xs hover:border-amber-500/50 transition-all">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider">Active Coupons</span>
                    <FaGift className="text-amber-500" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                    {s.activeCouponsCount ?? 0} <span className="text-xs font-normal text-slate-400">/ {s.totalCouponsCount ?? 0}</span>
                  </div>
                  <div className="text-xs text-amber-600 dark:text-amber-400 font-medium mt-1">
                    {displayCoupons.reduce((acc, c) => acc + (c.redemptionsCount || 0), 0).toLocaleString('en-IN')} Redemptions
                  </div>
                </div>

                {/* 4. Completed Campaigns */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 shadow-xs hover:border-emerald-500/50 transition-all">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider">Completed Campaigns</span>
                    <FaTrophy className="text-emerald-500" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-emerald-600 dark:text-emerald-400">
                    {s.successfulCampaignsCount ?? 0} <span className="text-xs font-normal text-slate-400">Finished</span>
                  </div>
                  <div className="text-xs text-emerald-600 font-semibold mt-1">
                    {s.deliveryRate ?? '0.0'}% Delivery • {s.totalFailed ?? 0} Failed
                  </div>
                </div>

                {/* 5. Active States & Clusters */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 shadow-xs hover:border-violet-500/50 transition-all">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider">Active Clusters</span>
                    <FaMapMarkedAlt className="text-violet-500" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                    {liveClusters.length || s.activeClustersCount || 0} <span className="text-xs font-normal text-slate-400">Clusters</span>
                  </div>
                  <div className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold mt-1">
                    Across {liveStates.length || s.activeStatesCount || 0} States
                  </div>
                </div>

                {/* 7. Total Sales Booked */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-emerald-500/40 dark:border-emerald-600/40 shadow-xs bg-gradient-to-br from-emerald-50/30 to-white dark:from-emerald-950/20 dark:to-slate-800">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Attributed Revenue</span>
                    <FaFunnelDollar className="text-emerald-600" />
                  </div>
                  <div className="text-2xl font-black tracking-tight text-emerald-700 dark:text-emerald-300">
                    ₹{((s.totalRevenue ?? 0) / 100000).toFixed(2)}L
                  </div>
                  <div className="text-xs text-emerald-700 dark:text-emerald-400 font-bold mt-1">
                    {s.totalConversions ?? 0} Conversions • {s.totalClicks ?? 0} Clicks
                  </div>
                </div>

              </div>

              {/* ── Global Filter Bar ── */}
              <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <FaSlidersH className="text-indigo-600" />
                  <span>Dashboard Filters:</span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Dynamic State Filter */}
                  <select
                    value={filterState}
                    onChange={(e) => setFilterState(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-hidden"
                  >
                    <option value="ALL">All States ({liveStates.length})</option>
                    {liveStates.map(st => (
                      <option key={st._id || st.name || st} value={st.name || st}>
                        {st.name || st}
                      </option>
                    ))}
                  </select>

                  {/* Dynamic Cluster Filter */}
                  <select
                    value={filterCluster}
                    onChange={(e) => setFilterCluster(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-hidden"
                  >
                    <option value="ALL">All Clusters ({liveClusters.length})</option>
                    {liveClusters.map(cl => {
                      const name = cl.cluster_name || cl.name;
                      return (
                        <option key={cl._id || cl.id || name} value={name}>
                          {name}
                        </option>
                      );
                    })}
                  </select>

                  {/* EPC Category Filter */}
                  <select
                    value={filterEpcType}
                    onChange={(e) => setFilterEpcType(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-hidden"
                  >
                    <option value="ALL">All EPC Categories</option>
                    <option value="Buyer EPC">🟢 Buyer EPCs (Ordered)</option>
                    <option value="Verified EPC">🔵 Verified EPCs (GSTIN OK)</option>
                    <option value="Registered EPC">🟠 Registered EPCs (Awaiting GST)</option>
                  </select>

                  {/* EPC Type Sub-Filter */}
                  <select
                    value={filterEpcSubtype}
                    onChange={(e) => setFilterEpcSubtype(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-hidden"
                  >
                    <option value="ALL">All EPC Types (Sub-Filter)</option>
                    {epcTypesCatalog.map((et) => (
                      <option key={et._id || et.id || et.name} value={et.name}>
                        {et.name}
                      </option>
                    ))}
                  </select>

                  {/* Channel Filter */}
                  <select
                    value={filterChannel}
                    onChange={(e) => setFilterChannel(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-hidden"
                  >
                    <option value="ALL">All Channels</option>
                    <option value="whatsapp">WhatsApp Only</option>
                    <option value="email">Email Only</option>
                    <option value="both">Omnichannel (Both)</option>
                    <option value="ai_voice">AI Voice</option>
                  </select>

                  {(filterState !== 'ALL' || filterCluster !== 'ALL' || filterEpcType !== 'ALL' || filterEpcSubtype !== 'ALL' || filterChannel !== 'ALL') && (
                    <button
                      onClick={() => {
                        setFilterState('ALL');
                        setFilterCluster('ALL');
                        setFilterEpcType('ALL');
                        setFilterEpcSubtype('ALL');
                        setFilterChannel('ALL');
                      }}
                      className="text-xs text-red-500 hover:text-red-700 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FaTimes /> Reset Filters
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ===================== LIVE PLATFORM EPC & CLUSTER TERRITORY MAP (LEFT TABLES / RIGHT MAP) ===================== */}
          {activeSubTab === 'territory_map' && (
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
                    <FaMapMarkedAlt />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">
                      Live EPC Platform Map &amp; Cluster Intelligence
                    </h3>
                    <p className="text-xs text-slate-500">
                      State → Franchise Cluster Management → District tables (Left) &amp; interactive state-colored India Map (Right) showing live Registered, Verified &amp; Buyer EPC counts.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setDashboardTab('map')}
                  className="px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer"
                >
                  Full Screen Map View →
                </button>
              </div>
              <IndiaCampaignMap embedded />
            </div>
          )}

          {/* ===================== SECTION 1: CAMPAIGNS PERFORMANCE RANKING HUB ===================== */}
          {activeSubTab === 'campaigns' && (
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-lg">
                    <FaTrophy />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                      Campaigns Performance Hub &amp; Live Controls
                    </h3>
                    <p className="text-xs text-slate-500">
                      Start, pause, resume, stop/cancel, draft, or rerun any campaign directly and inspect all live campaign statuses.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => navigate(isLeadMarketing ? '/lead-marketing-panel/campaigns' : '/marketing-panel/campaigns')}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <span>View All Campaigns</span>
                  <FaArrowRight className="w-3 h-3" />
                </button>
              </div>

              {campBanner && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold border ${campBanner.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                >
                  {campBanner.text}
                </div>
              )}

              {/* Dynamic All-Status Breakdown Pills */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                {[
                  { id: 'ALL', label: `All (${s.totalCampaigns ?? rankedCampaigns.length})` },
                  { id: 'running', label: `Running (${campStatusCounts.running ?? (data.campaignsRanking || []).filter((c) => c.status === 'running').length})` },
                  { id: 'scheduled', label: `Scheduled (${campStatusCounts.scheduled ?? (data.campaignsRanking || []).filter((c) => c.status === 'scheduled').length})` },
                  { id: 'paused', label: `Paused (${campStatusCounts.paused ?? (data.campaignsRanking || []).filter((c) => c.status === 'paused').length})` },
                  { id: 'draft', label: `Draft (${campStatusCounts.draft ?? (data.campaignsRanking || []).filter((c) => c.status === 'draft').length})` },
                  { id: 'completed', label: `Completed (${campStatusCounts.completed ?? (data.campaignsRanking || []).filter((c) => c.status === 'completed').length})` },
                  { id: 'cancelled', label: `Stopped / Cancelled (${campStatusCounts.cancelled ?? (data.campaignsRanking || []).filter((c) => c.status === 'cancelled').length})` }
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setFilterCampStatus(st.id)}
                    className={`px-3 py-1.5 rounded-full border cursor-pointer transition ${filterCampStatus === st.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-400 uppercase">
                      <th className="py-3 px-3 pl-4">Rank</th>
                      <th className="py-3 px-3">Campaign & Objective</th>
                      <th className="py-3 px-3">Channel</th>
                      <th className="py-3 px-3">Messages Delivered</th>
                      <th className="py-3 px-3">Link Clicks</th>
                      <th className="py-3 px-3">Qualified Leads</th>
                      <th className="py-3 px-3">Kit Orders Converted</th>
                      <th className="py-3 px-3">Revenue Booked</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 pr-4 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                    {rankedCampaigns.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400 font-semibold">
                          No live campaigns found matching the active filters. Create your first campaign to see real-time ranking.
                        </td>
                      </tr>
                    ) : rankedCampaigns.map((camp, index) => {
                      const rankNum = index + 1;
                      return (
                        <tr key={camp._id || index} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/20 transition-colors">
                          <td className="py-3 px-3 pl-4">
                            <div className="flex items-center gap-1.5 font-black text-sm">
                              {rankNum === 1 ? (
                                <span className="w-7 h-7 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center font-bold text-xs border border-amber-500/30">
                                  🥇 #1
                                </span>
                              ) : rankNum === 2 ? (
                                <span className="w-7 h-7 rounded-xl bg-slate-400/20 text-slate-600 dark:text-slate-300 flex items-center justify-center font-bold text-xs border border-slate-400/30">
                                  🥈 #2
                                </span>
                              ) : rankNum === 3 ? (
                                <span className="w-7 h-7 rounded-xl bg-amber-700/20 text-amber-700 dark:text-amber-500 flex items-center justify-center font-bold text-xs border border-amber-700/30">
                                  🥉 #3
                                </span>
                              ) : (
                                <span className="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center font-bold text-xs">
                                  #{rankNum}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => openCampaignCtaModal(camp._id, { campaign_name: camp.name, campaign_code: camp.code }, 'journey')}
                              className="text-left group cursor-pointer"
                              title="Click to view full campaign details, user clicks & purchases"
                            >
                              <div className="font-extrabold text-slate-900 dark:text-white text-xs group-hover:text-indigo-600 group-hover:underline">
                                {camp.name}
                              </div>
                              <div className="text-[10px] text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                                <span>{camp.code} • {camp.objective}</span>
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-bold">
                                  Ran {camp.run_count || 0}×
                                </span>
                              </div>
                            </button>
                          </td>

                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${camp.channel === 'whatsapp'
                              ? 'bg-emerald-500/10 text-emerald-600'
                              : camp.channel === 'email'
                                ? 'bg-blue-500/10 text-blue-600'
                                : 'bg-purple-500/10 text-purple-600'
                              }`}>
                              {camp.channel === 'whatsapp' ? <FaWhatsapp /> : camp.channel === 'email' ? <FaEnvelope /> : <FaBullhorn />}
                              {camp.channel === 'whatsapp' ? 'WhatsApp' : camp.channel === 'email' ? 'Email' : 'Omnichannel'}
                            </span>
                          </td>

                          <td className="py-3 px-3 font-semibold">
                            {(camp.delivered || 0).toLocaleString('en-IN')}
                          </td>

                          <td className="py-3 px-3">
                            <div className="space-y-0.5">
                              <div className="font-bold text-indigo-600">
                                {(camp.clicks || 0).toLocaleString('en-IN')} clicks
                                {camp.uniqueClickers > 0 && (
                                  <span className="text-[10px] text-slate-500 font-semibold ml-1">
                                    ({camp.uniqueClickers} users)
                                  </span>
                                )}
                              </div>
                              {(Number(camp.conversion_ratios?.read_count || 0) > 0 || camp.uniqueClickers > 0) && (
                                <div className="text-[10px] font-bold text-violet-700 dark:text-violet-300">
                                  Read → CTA: {camp.conversion_ratios?.read_to_cta_unique_pct ?? 0}%
                                  <span className="text-slate-400 font-normal ml-1">
                                    ({camp.uniqueClickers || 0}/{camp.conversion_ratios?.read_count || 0})
                                  </span>
                                </div>
                              )}
                              {camp.topCta && (
                                <button
                                  type="button"
                                  onClick={() => openCampaignCtaModal(camp._id, { campaign_name: camp.name, campaign_code: camp.code })}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer max-w-[160px]"
                                  title={`Top clicked CTA: ${camp.topCta}`}
                                >
                                  <span className="truncate">{camp.topCta}</span>
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <span className="font-bold text-blue-600">{(camp.leads || 0).toLocaleString('en-IN')}</span>
                          </td>

                          <td className="py-3 px-3">
                            <span className="font-black text-emerald-600 text-xs">
                              {camp.conversions || 0} Kits
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            <strong className="text-emerald-700 dark:text-emerald-400 font-extrabold">
                              ₹{((camp.revenue || 0) / 100000).toFixed(2)}L
                            </strong>
                          </td>

                          <td className="py-3 px-3">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${camp.status === 'running'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : camp.status === 'completed'
                                ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30'
                                : camp.status === 'paused'
                                  ? 'bg-amber-500/15 text-amber-700 border border-amber-500/30'
                                  : camp.status === 'cancelled'
                                    ? 'bg-rose-500/15 text-rose-700 border border-rose-500/30'
                                    : camp.status === 'draft'
                                      ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                      : 'bg-sky-500/15 text-sky-700 border border-sky-500/30'
                              }`}>
                              {camp.status === 'cancelled' ? 'Stopped / Cancelled' : camp.status}
                            </span>
                          </td>

                          <td className="py-3 px-3 pr-4 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCampaignCtaModal(camp._id, { campaign_name: camp.name, campaign_code: camp.code })}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
                                title="Inspect Button & User Click Analytics"
                              >
                                <FaMousePointer className="w-2.5 h-2.5" />
                                <span>CTAs</span>
                              </button>
                              <CampaignLifecycleButtons
                                campaignId={camp._id}
                                status={camp.status}
                                disabled={actingCampId === camp._id}
                                onAction={handleCampaignAction}
                              />
                              {['completed', 'cancelled', 'paused', 'draft'].includes(camp.status) && (
                                <button
                                  type="button"
                                  disabled={actingCampId === camp._id}
                                  onClick={() => handleRequestArchiveFromHub(camp)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                  title="Request archive (requires Admin approval in Admin Login)"
                                >
                                  <span>Archive</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ===================== SECTION 1B: LIVE CTA BUTTON & USER CLICK ANALYTICS ===================== */}
          {activeSubTab === 'cta_analytics' && (
            <>
              <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-lg">
                      <FaMousePointer />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-slate-900 dark:text-white">
                        CTA Button &amp; User Click Analytics (Live Attribution)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Exact visibility into which CTA buttons EPCs pressed, PDF datasheet downloads, and individual user click history per campaign.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-800">
                      {data.ctaAnalytics?.totalCtaClicks || 0} Tracked Clicks
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                      {data.ctaAnalytics?.uniqueClickers || 0} Unique EPCs Clicked
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800 flex items-center gap-1">
                      <FaFilePdf className="w-3 h-3" /> {data.ctaAnalytics?.pdfDownloadsCount || 0} PDF Downloads
                    </span>
                  </div>
                </div>

                {/* Campaign & Attribution Filters Bar */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      <FaFilter className="w-3 h-3" /> Campaign &amp; Click Filters
                    </div>
                    {hasActiveCtaFilters && (
                      <button
                        type="button"
                        onClick={resetCtaFilters}
                        className="text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                      >
                        <FaTimes className="w-3 h-3" /> Reset Filters
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 text-xs">
                    <select
                      value={ctaFilters.channel}
                      onChange={(e) => setCtaFilters((p) => ({ ...p, channel: e.target.value, campaignId: 'ALL' }))}
                      className="lg:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    >
                      <option value="ALL">All Types</option>
                      <option value="email">Email</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="both">Both (Omnichannel)</option>
                      <option value="ai_voice">AI Voice</option>
                    </select>

                    <select
                      value={ctaFilters.campaignId}
                      onChange={(e) => setCtaFilters((p) => ({ ...p, campaignId: e.target.value }))}
                      className="lg:col-span-4 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-800 font-bold"
                    >
                      <option value="ALL">All Campaigns ({ctaCampaignOptions.length})</option>
                      {ctaCampaignOptions.map((c) => {
                        const cid = c._id || c.id;
                        const code = c.campaign_code || c.code || '';
                        const name = c.campaign_name || c.name || 'Campaign';
                        const ch = String(c.campaign_type || c.channel || c.type || '').toUpperCase();
                        return (
                          <option key={cid} value={cid}>
                            {ch ? `[${ch}] ` : ''}{code ? `${code} — ` : ''}{name}
                          </option>
                        );
                      })}
                    </select>

                    <select
                      value={ctaFilters.datePreset}
                      onChange={(e) => setCtaFilters((p) => ({ ...p, datePreset: e.target.value }))}
                      className="lg:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    >
                      <option value="all">All Time</option>
                      <option value="today">Today</option>
                      <option value="7d">Last 7 Days</option>
                      <option value="30d">Last 30 Days</option>
                      <option value="custom">Custom Range</option>
                    </select>

                    <select
                      value={ctaFilters.clickType}
                      onChange={(e) => setCtaFilters((p) => ({ ...p, clickType: e.target.value }))}
                      className="lg:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    >
                      <option value="all">All Clicks</option>
                      <option value="cta">CTA Buttons Only</option>
                      <option value="pdf">PDF Downloads Only</option>
                    </select>

                    <input
                      type="text"
                      value={ctaSearchInput}
                      onChange={(e) => setCtaSearchInput(e.target.value)}
                      placeholder="Search user, phone, CTA..."
                      className="lg:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  {ctaFilters.datePreset === 'custom' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <span className="text-slate-500 font-semibold">From:</span>
                      <input
                        type="date"
                        value={ctaFilters.startDate}
                        onChange={(e) => setCtaFilters((p) => ({ ...p, startDate: e.target.value }))}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <span className="text-slate-500 font-semibold">To:</span>
                      <input
                        type="date"
                        value={ctaFilters.endDate}
                        onChange={(e) => setCtaFilters((p) => ({ ...p, endDate: e.target.value }))}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                  )}
                </div>

                {(data.ctaAnalytics?.topCtasGlobal || []).length === 0 && (data.ctaAnalytics?.recentClicks || []).length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                    No per-CTA click events logged yet. Every click on any button, kit card, or PDF download link in sent campaigns will appear here live.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Clicks by CTA Button */}
                    <div className="lg:col-span-5 space-y-2.5">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Top Clicked CTA Buttons
                      </h4>
                      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                        {(() => {
                          const list = data.ctaAnalytics?.topCtasGlobal || [];
                          const maxClicks = Math.max(1, ...list.map((x) => Number(x.clicks || 0)));
                          return list.map((cta, idx) => (
                            <div
                              key={`${cta.cta_label}_${idx}`}
                              className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-bold text-xs text-slate-900 dark:text-white truncate">{cta.cta_label}</span>
                                  {cta.is_pdf && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9.5px] font-bold shrink-0">PDF</span>
                                  )}
                                </div>
                                <span className="text-xs font-black text-indigo-600 shrink-0">
                                  {cta.clicks} clicks ({cta.unique_users} users)
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-indigo-600 rounded-full"
                                  style={{ width: `${Math.max(8, Math.round((Number(cta.clicks || 0) / maxClicks) * 100))}%` }}
                                />
                              </div>
                              {cta.target_url && (
                                <div className="text-[10px] font-mono text-slate-500 truncate" title={cta.target_url}>
                                  {cta.target_url}
                                </div>
                              )}
                            </div>
                          ));
                        })()}
                      </div>
                    </div>

                    {/* Right: Recent User CTA Activity */}
                    <div className="lg:col-span-7 space-y-2.5">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Recent EPC / User CTA Clicks (Campaign → User → Button)
                      </h4>
                      <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden max-h-80 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold sticky top-0">
                            <tr>
                              <th className="py-2.5 px-3">User / EPC</th>
                              <th className="py-2.5 px-3">Campaign</th>
                              <th className="py-2.5 px-3">CTA Pressed</th>
                              <th className="py-2.5 px-3">When</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(data.ctaAnalytics?.recentClicks || []).map((ev, i) => (
                              <tr key={ev._id || i} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                <td className="py-2 px-3">
                                  <div className="font-bold text-slate-900 dark:text-white">{ev.recipient_name}</div>
                                  <div className="text-[10.5px] text-slate-500 font-mono">{ev.recipient_email || ev.recipient_phone || '-'}</div>
                                </td>
                                <td className="py-2 px-3">
                                  <button
                                    type="button"
                                    onClick={() => ev.campaign_id && openCampaignCtaModal(ev.campaign_id, { campaign_name: ev.campaign_name, campaign_code: ev.campaign_code })}
                                    className="text-left hover:underline cursor-pointer"
                                  >
                                    <div className="font-semibold text-indigo-700 dark:text-indigo-300 truncate max-w-[150px]">{ev.campaign_name}</div>
                                    <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                                      <span>{ev.campaign_code}</span>
                                      {(ev.channel || ev.campaign_type) && (
                                        <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-sans font-bold uppercase text-[8.5px]">
                                          {ev.channel || ev.campaign_type}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                </td>
                                <td className="py-2 px-3">
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${ev.is_pdf
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                    }`}>
                                    {ev.is_pdf && <FaFilePdf className="w-2.5 h-2.5" />}
                                    <span>{ev.cta_label}</span>
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-[10.5px] text-slate-500 whitespace-nowrap">
                                  {ev.clicked_at ? new Date(ev.clicked_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ===================== SECTION 1B: UNIQUE CAMPAIGN LINKS & CLICK-TO-LEAD REPORT ===================== */}
              <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">
                      Unique Campaign Links &amp; Lead Attribution Report
                    </h3>
                    <p className="text-xs text-slate-500">
                      Live performance of every campaign&apos;s unique tracking link (/api/marketing/t/:code) — clicks, unique users, and leads submitted.
                    </p>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-bold border border-blue-200 dark:border-blue-800">
                    {(data.uniqueLinksReport || []).length} Unique Campaign Links
                  </span>
                </div>

                {(data.uniqueLinksReport || []).length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                    No campaign tracking links generated yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-2xl max-h-80 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Campaign</th>
                          <th className="py-2.5 px-3">Unique Short Link</th>
                          <th className="py-2.5 px-3">Clicks</th>
                          <th className="py-2.5 px-3">Unique Users</th>
                          <th className="py-2.5 px-3">Visits</th>
                          <th className="py-2.5 px-3">Leads</th>
                          <th className="py-2.5 px-3">Click → Lead</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(data.uniqueLinksReport || []).map((row) => (
                          <tr key={row.campaign_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-white">{row.campaign_name}</div>
                              <div className="text-[10px] font-mono text-slate-400">{row.campaign_code} • {row.objective}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              {row.short_url ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 truncate max-w-[220px]" title={row.short_url}>
                                    {row.short_url}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(row.short_url);
                                      setCopiedCode(row.short_code);
                                      setTimeout(() => setCopiedCode(null), 2000);
                                    }}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                                    title="Copy Unique Link"
                                  >
                                    {copiedCode === row.short_code ? <FaCheck className="text-emerald-600 w-3 h-3" /> : <FaCopy className="w-3 h-3" />}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-indigo-600">{row.clicks}</td>
                            <td className="py-2.5 px-3 font-semibold">{row.unique_clickers}</td>
                            <td className="py-2.5 px-3 font-semibold">{row.website_visits}</td>
                            <td className="py-2.5 px-3 font-bold text-emerald-600">{row.leads_generated}</td>
                            <td className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-200">{row.click_to_lead_rate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ===================== SECTION 1C: CAMPAIGN-ATTRIBUTED EPC LEADS (FROM FILL FORM / LINKS) ===================== */}
          {activeSubTab === 'attributed_leads' && (
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">
                    Campaign-Attributed EPC Leads (Fill Form &amp; Link Conversions)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Every EPC contractor who clicked a campaign link or &quot;Fill Form&quot; button and submitted the Website Lead Form.
                  </p>
                </div>
                <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-800">
                  {(data.campaignAttributedLeads || []).length} Attributed Leads
                </span>
              </div>

              {(data.campaignAttributedLeads || []).length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                  No campaign-attributed EPC leads submitted yet. Leads submitted via campaign &quot;Fill Form&quot; links will appear here live.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-2xl max-h-80 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold sticky top-0">
                      <tr>
                        <th className="py-2.5 px-3">Lead ID &amp; EPC</th>
                        <th className="py-2.5 px-3">Contact &amp; State</th>
                        <th className="py-2.5 px-3">Campaign</th>
                        <th className="py-2.5 px-3">Link / CTA Clicked</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(data.campaignAttributedLeads || []).map((lead) => (
                        <tr key={lead._id || lead.lead_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 dark:text-white">{lead.company_name || lead.name}</div>
                            <div className="text-[10px] font-mono text-indigo-600">{lead.lead_id}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-[11px]">{lead.phone}</div>
                            <div className="text-[10px] text-slate-500">{lead.state_name}{lead.gst_number ? ` • ${lead.gst_number}` : ''}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">{lead.campaign_name}</div>
                            {lead.campaign_code && <div className="text-[10px] font-mono text-slate-400">{lead.campaign_code}</div>}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold">
                              {lead.clicked_cta_label || 'Fill Form'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                              {lead.lead_status || 'New'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[10.5px] text-slate-500 whitespace-nowrap">
                            {lead.created_at ? new Date(lead.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ===================== SECTION 2: ACTIVE COUPONS & DISCOUNT CODING HUB ===================== */}
          {activeSubTab === 'coupons' && (
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-lg">
                    <FaGift />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      Active Coupons & Promotional Voucher Coding Hub
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800">
                        Campaign-Only • Hidden from Store
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isLeadMarketing ? 'Lead Marketing' : 'EPC Marketing'} campaign-restricted promo codes only (never shown publicly on the Solar Store). Pause or Activate anytime.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => navigate(isLeadMarketing ? '/lead-marketing-panel/seasonal-coupons' : '/marketing-panel/seasonal-coupons')}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                >
                  <FaPlus className="w-3 h-3" /> Create New Coupon Code
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {displayCoupons.length === 0 ? (
                  <div className="col-span-full py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                    No coupon offers in OfferMaster yet. Click "Create New Coupon Code" to add one.
                  </div>
                ) : (
                  displayCoupons.map((coupon) => {
                    const isCopied = copiedCode === coupon.code;
                    return (
                      <div
                        key={coupon._id || coupon.code}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/80 hover:border-amber-500/50 transition-all flex flex-col justify-between space-y-3"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 font-mono font-black text-xs border border-amber-300 dark:border-amber-800">
                                {coupon.code}
                              </span>
                              <button
                                onClick={() => handleCopyCode(coupon.code)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
                                title="Copy Promo Code"
                              >
                                {isCopied ? <FaCheck className="text-emerald-500 w-3 h-3" /> : <FaCopy className="w-3 h-3" />}
                              </button>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${coupon.status === 'Active'
                                ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                                : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                                }`}
                            >
                              {coupon.status}
                            </span>
                          </div>

                          <h4 className="font-extrabold text-sm text-slate-900 dark:text-white mb-0.5">{coupon.title}</h4>
                          <p className="text-[11px] text-slate-500 mb-2">{coupon.applicableKits}</p>

                          <div className="flex items-center justify-between text-xs py-1.5 border-t border-slate-200 dark:border-slate-800">
                            <span className="text-slate-500">Discount Benefit:</span>
                            <strong className="text-indigo-600 dark:text-indigo-400 font-bold">{coupon.discount}</strong>
                          </div>
                          <div className="flex items-center justify-between text-xs py-1.5 border-t border-slate-200 dark:border-slate-800">
                            <span className="text-slate-500">Attributed Redemptions:</span>
                            <strong className="text-slate-900 dark:text-white font-bold">{coupon.redemptionsCount || 0} Orders</strong>
                          </div>
                          <div className="flex items-center justify-between text-xs py-1.5 border-t border-slate-200 dark:border-slate-800">
                            <span className="text-slate-500">Revenue Attributed:</span>
                            <strong className="text-emerald-600 font-extrabold">₹{((coupon.revenueGenerated || 0) / 100000).toFixed(2)}L</strong>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            Campaign Restricted
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCouponToggle(coupon)}
                            className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                              coupon.status === 'Active'
                                ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            }`}
                          >
                            {coupon.status === 'Active' ? 'Pause (OFF)' : 'Activate (ON)'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ===================== SECTION 3: EPC LEADS & AREA-WISE ORDER CONVERSION SECTION ===================== */}
          {activeSubTab === 'conversions' && (
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-lg">
                    <FaBuilding />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                      Territory EPC Leads & Area-wise Order Conversion Overview
                    </h3>
                    <p className="text-xs text-slate-500">
                      Cluster-wise intelligence showing where registered EPCs reside, their order conversions, and success ratios.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => navigate('/marketing-panel/audience')}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                >
                  <FaUsers className="w-3 h-3" /> Go to Audience Hub & Map
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-400 uppercase">
                      <th className="py-3 px-3 pl-4">Cluster / Territory</th>
                      <th className="py-3 px-3">State</th>
                      <th className="py-3 px-3">Assigned Super Depot</th>
                      <th className="py-3 px-3">Total EPCs</th>
                      <th className="py-3 px-3 text-emerald-600">Buyer EPCs</th>
                      <th className="py-3 px-3 text-blue-600">Verified EPCs</th>
                      <th className="py-3 px-3 text-amber-600">Registered EPCs</th>
                      <th className="py-3 px-3">Orders Placed</th>
                      <th className="py-3 px-3">Conversion Ratio</th>
                      <th className="py-3 px-3 pr-4 text-right">Dispatch Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                    {filteredTerritories.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400 font-semibold">
                          No live cluster/territory EPC metrics match the selected filters.
                        </td>
                      </tr>
                    ) : filteredTerritories.map((item, idx) => {
                      const convNum = parseFloat(item.conversionRatio) || 0;
                      return (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/20 transition-colors">
                          <td className="py-3 px-3 pl-4">
                            <div className="font-extrabold text-slate-900 dark:text-white text-xs flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${item.dominantType === 'Buyer EPC' ? 'bg-emerald-500' : (item.dominantType === 'Verified EPC' ? 'bg-blue-500' : 'bg-amber-500')
                                }`}></span>
                              <span>{item.cluster}</span>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                            {item.state}
                          </td>

                          <td className="py-3 px-3 text-slate-500 text-[11px]">
                            {item.warehouse}
                          </td>

                          <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                            {(item.totalEpcs || 0).toLocaleString('en-IN')}
                          </td>

                          <td className="py-3 px-3 font-black text-emerald-600">
                            {(item.buyerEpcs || 0).toLocaleString('en-IN')}
                          </td>

                          <td className="py-3 px-3 font-semibold text-blue-600">
                            {(item.verifiedEpcs || 0).toLocaleString('en-IN')}
                          </td>

                          <td className="py-3 px-3 font-semibold text-amber-600">
                            {(item.registeredEpcs || 0).toLocaleString('en-IN')}
                          </td>

                          <td className="py-3 px-3">
                            <strong className="text-slate-900 dark:text-white">{item.ordersPlaced} Kits</strong>
                          </td>

                          <td className="py-3 px-3">
                            <div className="w-28 space-y-1">
                              <div className="flex items-center justify-between text-[10px] font-bold">
                                <span className="text-indigo-600">{item.conversionRatio}</span>
                                <span className="text-slate-400">Target 25%</span>
                              </div>
                              <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${convNum >= 20 ? 'bg-emerald-500' : (convNum >= 15 ? 'bg-indigo-500' : 'bg-amber-500')}`}
                                  style={{ width: `${Math.min(convNum * 4, 100)}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 pr-4 text-right">
                            <button
                              onClick={() => navigate('/marketing-panel/create-campaign')}
                              className="px-3 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Target Area
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ===================== OVERVIEW: KIT & INDUSTRY PREFERENCES ANALYTICS SUMMARY + TERRITORY MAP BUTTON ===================== */}
          {activeSubTab === 'overview' && (
            <>
              <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <FaBuilding className="text-indigo-600" />
                      <span>EPC Marketing Preferences · Kit &amp; Industry Demand Overview</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Live summary of customer/EPC industry &amp; kit preferences across states and clusters.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSearchParams({ tab: 'preferences' })}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                    >
                      <FaMapMarkedAlt /> Open Kit &amp; Territory Demand Map →
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/marketing-panel/campaign-map')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                    >
                      <FaMapMarkedAlt /> Live Territory Map
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700">
                    <div className="text-[11px] font-bold uppercase text-slate-500">EPCs with Preferences</div>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                      {kitDemandSummary?.kpis?.total_epcs_with_prefs ?? 0}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-800/40">
                    <div className="text-[11px] font-bold uppercase text-indigo-600 dark:text-indigo-300">Kits Demanded</div>
                    <div className="text-2xl font-black text-indigo-700 dark:text-indigo-200 mt-1">
                      {kitDemandSummary?.kpis?.total_kits_demanded ?? 0}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-800/40">
                    <div className="text-[11px] font-bold uppercase text-emerald-600 dark:text-emerald-300">Industries Covered</div>
                    <div className="text-2xl font-black text-emerald-700 dark:text-emerald-200 mt-1">
                      {kitDemandSummary?.kpis?.total_industries ?? 0}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-800/40">
                    <div className="text-[11px] font-bold uppercase text-amber-600 dark:text-amber-300">States / Clusters</div>
                    <div className="text-2xl font-black text-amber-700 dark:text-amber-200 mt-1">
                      {kitDemandSummary?.kpis?.states_covered ?? 0} / {kitDemandSummary?.kpis?.clusters_covered ?? 0}
                    </div>
                  </div>
                </div>

                {(kitDemandSummary?.by_kit?.length > 0 || kitDemandSummary?.by_industry?.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-700/60">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">Top Demanded Kits</div>
                      <div className="space-y-1.5">
                        {(kitDemandSummary.by_kit || []).slice(0, 4).map((k) => (
                          <div key={k.id} className="flex items-center justify-between text-xs">
                            <span className="font-semibold truncate pr-2">{k.name}</span>
                            <span className="font-black text-indigo-600 shrink-0">{k.epc_count} EPCs</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-700/60">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">Top Industry Preferences</div>
                      <div className="space-y-1.5">
                        {(kitDemandSummary.by_industry || []).slice(0, 4).map((ind) => (
                          <div key={ind.id} className="flex items-center justify-between text-xs">
                            <span className="font-semibold truncate pr-2">{ind.name}</span>
                            <span className="font-black text-emerald-600 shrink-0">{ind.epc_count} EPCs</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Access Marketing Navigation Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div
                  onClick={() => navigate(isLeadMarketing ? '/lead-marketing-panel/campaigns' : '/marketing-panel/campaigns')}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 transition-all cursor-pointer shadow-xs group"
                >
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <FaBullhorn />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Campaign Management</h4>
                  <p className="text-xs text-slate-500">Listing, tracking & live campaign execution</p>
                </div>

                <div
                  onClick={() => navigate('/marketing-panel/email-quota')}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 transition-all cursor-pointer shadow-xs group"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <FaEnvelope />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Email Quota &amp; Usage</h4>
                  <p className="text-xs text-slate-500">Live Resend, AWS SES &amp; SMTP quota + plan top-up</p>
                </div>

                <div
                  onClick={() => navigate('/marketing-panel/whatsapp-templates')}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 transition-all cursor-pointer shadow-xs group"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <FaWhatsapp />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">WhatsApp Templates</h4>
                  <p className="text-xs text-slate-500">Manage approved promotional &amp; alert templates</p>
                </div>

                <div
                  onClick={() => navigate('/marketing-panel/form-mapping')}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 transition-all cursor-pointer shadow-xs group"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <FaMousePointer />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Website Form Tracking</h4>
                  <p className="text-xs text-slate-500">UTM generation, forms mapping & CRM leads</p>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Full Campaign Detail, User Journey, CTA & Purchase Analytics Modal */}
      {ctaModal && (
        <CampaignFullDetailModal
          modalState={ctaModal}
          onClose={() => setCtaModal(null)}
          initialTab={ctaModal.initialTab || 'journey'}
        />
      )}

    </div>
  );
}
