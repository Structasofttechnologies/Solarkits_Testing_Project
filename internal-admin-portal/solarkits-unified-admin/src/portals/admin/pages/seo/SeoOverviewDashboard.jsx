import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  TrendingUp,
  TrendingDown,
  Target,
  Activity,
  Search,
  CheckCircle2,
  ListTodo,
  FileText,
  Globe,
  Sliders,
  Gauge,
  MapPin,
  X,
} from "lucide-react";
import {
  getSeoCountries,
  getSeoKeywords,
  getSeoOverview,
  getSeoPageSpeed,
  getSeoWebsites,
  updateSeoHealthWeights,
} from "../../api/seoApi";
import { GoalStatusBadge, SeoFilterBar, fmtNum, fmtPct } from "./SeoShared";

const DEVICE_COLORS = ["#263880", "#0ea5e9", "#f59e0b"];

function scoreBadgeClass(score) {
  if (score === null || score === undefined) return "bg-slate-100 text-slate-500";
  if (score >= 90) return "bg-emerald-100 text-emerald-800";
  if (score >= 50) return "bg-amber-100 text-amber-800";
  return "bg-rose-100 text-rose-800";
}

function fmtMs(ms) {
  if (ms === null || ms === undefined) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;
}

function KpiCard({ title, actual, target, achievementPct, deltaPct, subtitle, icon: Icon, onClick, clickHint }) {
  const positive = Number(deltaPct || 0) >= 0;
  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") onClick(); } : undefined}
      className={`bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between ${
        onClick ? "cursor-pointer hover:border-[#263880] hover:shadow-md transition" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{fmtNum(actual)}</span>
            {target > 0 && <span className="text-xs text-slate-500">/ {fmtNum(target)} goal</span>}
          </div>
        </div>
        <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#263880] flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" />
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs">
        <span
          className={`inline-flex items-center gap-1 font-medium px-2 py-0.5 rounded-full ${
            achievementPct === null || achievementPct === undefined
              ? "bg-slate-100 text-slate-600"
              : achievementPct >= 100
              ? "bg-emerald-100 text-emerald-800"
              : achievementPct >= 80
              ? "bg-blue-100 text-blue-800"
              : achievementPct >= 50
              ? "bg-amber-100 text-amber-800"
              : "bg-rose-100 text-rose-800"
          }`}
        >
          {achievementPct !== null && achievementPct !== undefined ? `${fmtPct(achievementPct)} achieved` : subtitle || "No goal set"}
        </span>

        {deltaPct !== undefined && deltaPct !== null && (
          <span className={`inline-flex items-center gap-0.5 font-medium ${positive ? "text-emerald-600" : "text-rose-600"}`}>
            {positive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
          </span>
        )}
      </div>
      {clickHint && (
        <div className="mt-2 pt-1.5 border-t border-slate-100 text-[11px] font-semibold text-[#263880]">
          {clickHint}
        </div>
      )}
    </div>
  );
}

export default function SeoOverviewDashboard() {
  const [websites, setWebsites] = useState([]);
  const [countries, setCountries] = useState([]);
  const [websiteId, setWebsiteId] = useState("all");
  const [countryCode, setCountryCode] = useState("ALL");
  const [stateName, setStateName] = useState("ALL");
  const [period, setPeriod] = useState("30d");
  const [granularity, setGranularity] = useState("daily");

  const [data, setData] = useState(null);
  const [pageSpeed, setPageSpeed] = useState({ summary: {}, items: [] });
  const [psStrategy, setPsStrategy] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [kwModalOpen, setKwModalOpen] = useState(false);
  const [kwMaxPos, setKwMaxPos] = useState(10);
  const [kwSearch, setKwSearch] = useState("");
  const [kwLoading, setKwLoading] = useState(false);
  const [kwData, setKwData] = useState({ items: [], summary: { totalTop3: 0, totalTop10: 0, totalTop20: 0, totalAll: 0 } });
  const [weights, setWeights] = useState({
    technical: 25,
    onPage: 20,
    content: 20,
    performance: 15,
    indexing: 10,
    links: 10,
  });

  const loadMeta = useCallback(async () => {
    try {
      const [wRes, cRes] = await Promise.all([getSeoWebsites(), getSeoCountries()]);
      setWebsites(wRes.data || []);
      setCountries(cRes.data || []);
    } catch (err) {
      console.error("Failed loading SEO meta", err);
    }
  }, []);

  const handleCountryChange = useCallback((nextCode) => {
    setCountryCode(nextCode);
    if (nextCode !== "ALL" && nextCode !== "IN") {
      setStateName("ALL");
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const psParams = { websiteId };
      if (psStrategy !== "all") psParams.strategy = psStrategy;

      const [ovRes, psRes] = await Promise.allSettled([
        getSeoOverview({ websiteId, countryCode, stateName, period, granularity }),
        getSeoPageSpeed(psParams),
      ]);

      if (ovRes.status === "fulfilled") {
        setData(ovRes.value.data);
        if (ovRes.value.data?.healthBreakdown?.weights) {
          setWeights(ovRes.value.data.healthBreakdown.weights);
        }
      } else {
        const err = ovRes.reason;
        setError(err?.response?.data?.message || err?.message || "Failed to load SEO overview");
      }

      if (psRes.status === "fulfilled" && psRes.value?.data) {
        setPageSpeed(psRes.value.data);
      }
    } finally {
      setLoading(false);
    }
  }, [websiteId, countryCode, stateName, period, granularity, psStrategy]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const loadKeywords = useCallback(
    async (maxPos = kwMaxPos, q = kwSearch) => {
      setKwLoading(true);
      try {
        const res = await getSeoKeywords({
          websiteId,
          countryCode,
          maxPosition: maxPos,
          search: q,
          limit: 150,
        });
        if (res?.data) setKwData(res.data);
      } catch (err) {
        console.error("Failed loading SEO keywords", err);
      } finally {
        setKwLoading(false);
      }
    },
    [websiteId, countryCode, kwMaxPos, kwSearch]
  );

  useEffect(() => {
    if (!kwModalOpen) return;
    const t = setTimeout(() => {
      loadKeywords(kwMaxPos, kwSearch);
    }, 180);
    return () => clearTimeout(t);
  }, [kwModalOpen, kwMaxPos, kwSearch, loadKeywords]);

  const handleSaveWeights = async (e) => {
    e.preventDefault();
    const targetSite = websiteId !== "all" ? websiteId : websites[0]?._id;
    if (!targetSite) return;
    try {
      await updateSeoHealthWeights(targetSite, weights);
      setWeightModalOpen(false);
      loadOverview();
    } catch (err) {
      alert(err?.response?.data?.message || "Weights must total 100%");
    }
  };

  const kpis = data?.kpis || {};
  const searchMetrics = data?.searchMetrics || {};
  const connectedCount = (data?.integrations || []).filter((i) => i.status === "connected").length;
  const byState = data?.byState || [];
  const stateVisitorMap = Object.fromEntries(byState.map((s) => [s.stateName, s.visitors]));
  const selectedStateEntry =
    stateName !== "ALL" ? byState.find((s) => s.stateName === stateName) || { stateName, visitors: 0, sessions: 0, conversions: 0 } : null;

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">SOLARKITS SEO Overview Dashboard</h1>
          <p className="text-sm text-slate-600">
            Central control for <span className="font-medium">solarkits.in</span>,{" "}
            <span className="font-medium">store.solarkits.in</span> & country websites ({data?.totalTrackedPages || 0} tracked pages)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/seo-panel/websites"
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Websites & Pages
          </Link>
          <Link
            to="/seo-panel/goals"
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Set SEO Goals
          </Link>
          <Link
            to="/seo-panel/integrations"
            className="px-3 py-2 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66]"
          >
            Integrations ({connectedCount}/{(data?.integrations || []).length})
          </Link>
        </div>
      </div>

      {/* Filters */}
      <SeoFilterBar
        websites={websites}
        countries={countries}
        states={data?.availableStates || []}
        stateVisitorMap={stateVisitorMap}
        websiteId={websiteId}
        setWebsiteId={setWebsiteId}
        countryCode={countryCode}
        setCountryCode={handleCountryChange}
        stateName={stateName}
        setStateName={setStateName}
        period={period}
        setPeriod={setPeriod}
        granularity={granularity}
        setGranularity={setGranularity}
        onRefresh={loadOverview}
        loading={loading}
      />

      {selectedStateEntry && (
        <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-4 h-4 text-[#263880] shrink-0" />
            <span>
              Filtering GA4 Organic Search metrics for <strong>{selectedStateEntry.stateName}</strong>:
              {" "}<strong>{fmtNum(selectedStateEntry.visitors)}</strong> visitors,{" "}
              <strong>{fmtNum(selectedStateEntry.sessions)}</strong> sessions,{" "}
              <strong>{fmtNum(selectedStateEntry.conversions)}</strong> conversions.
            </span>
            <span className="text-blue-700">
              (Search Console impressions &amp; clicks remain Country-level.)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStateName("ALL")}
            className="px-2.5 py-1 rounded-md bg-white border border-blue-300 text-[#263880] font-semibold hover:bg-blue-100 cursor-pointer"
          >
            All States
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{error}</div>
      )}

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <KpiCard
          title="Organic Visitors"
          actual={kpis.organicVisitors?.actual || 0}
          target={kpis.organicVisitors?.target || 0}
          achievementPct={kpis.organicVisitors?.achievementPct}
          deltaPct={kpis.organicVisitors?.deltaPct}
          icon={Activity}
        />
        <KpiCard
          title="SEO Health Score"
          actual={kpis.seoHealthScore?.actual || 0}
          target={kpis.seoHealthScore?.target || 80}
          achievementPct={kpis.seoHealthScore?.achievementPct}
          deltaPct={kpis.seoHealthScore?.delta}
          icon={CheckCircle2}
        />
        <KpiCard
          title="Keywords Top 10"
          actual={kpis.keywordsTop10?.actual || 0}
          target={kpis.keywordsTop10?.target || 0}
          achievementPct={kpis.keywordsTop10?.achievementPct}
          deltaPct={kpis.keywordsTop10?.deltaPct}
          icon={Search}
          onClick={() => { setKwMaxPos(10); setKwModalOpen(true); }}
          clickHint="View ranked keywords →"
        />
        <KpiCard
          title="Organic Conversions"
          actual={kpis.organicConversions?.actual || 0}
          target={kpis.organicConversions?.target || 0}
          achievementPct={kpis.organicConversions?.achievementPct}
          deltaPct={kpis.organicConversions?.deltaPct}
          icon={Target}
        />
        <KpiCard
          title="SEO Tasks Pending"
          actual={kpis.seoTasksPending?.actual || 0}
          target={0}
          achievementPct={null}
          subtitle="Phase 3 Module"
          icon={ListTodo}
        />
        <KpiCard
          title="Content Published"
          actual={kpis.contentPublishing?.published || 0}
          target={kpis.contentPublishing?.planned || 0}
          achievementPct={null}
          subtitle="Phase 4 Module"
          icon={FileText}
        />
      </div>

      {/* Search Console Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-xs text-slate-500 font-medium">Search Impressions</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{fmtNum(searchMetrics.impressions || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-xs text-slate-500 font-medium">Organic Clicks</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{fmtNum(searchMetrics.clicks || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-xs text-slate-500 font-medium">Average CTR</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{fmtPct(searchMetrics.ctr || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-xs text-slate-500 font-medium">Average Position</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{searchMetrics.avgPosition || "—"}</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-800">Organic Visitors & Clicks Trend</h2>
            <span className="text-xs text-slate-500 capitalize">{granularity} view</span>
          </div>
          <div className="h-64">
            {(data?.trend || []).length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-sm">
                <Globe className="w-8 h-8 mb-2 opacity-50" />
                Connect Google Search Console / GA4 in Integrations to stream live trend data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="visitors" stroke="#263880" fill="#dbeafe" name="Organic Visitors" />
                  <Area type="monotone" dataKey="clicks" stroke="#0ea5e9" fill="#e0f2fe" name="Search Clicks" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-bold text-slate-800">SEO Health Score Weights</h2>
              <button
                onClick={() => setWeightModalOpen(true)}
                className="inline-flex items-center gap-1 text-xs text-[#263880] font-medium hover:underline cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" /> Configure
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Internal diagnostic indicator (total 100%).
            </p>
            <div className="space-y-2 text-xs">
              {Object.entries(weights).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between">
                  <span className="capitalize text-slate-600">{k.replace(/([A-Z])/g, " $1")}</span>
                  <span className="font-semibold text-slate-800">{v}%</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-700 mb-2">Visitors by Device</h3>
            <div className="h-28">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data?.byDevice || []} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={45}>
                    {(data?.byDevice || []).map((_, idx) => (
                      <Cell key={idx} fill={DEVICE_COLORS[idx % DEVICE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Country & India State Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#263880]" />
              <h2 className="text-sm font-bold text-slate-800">Organic Visitors by India State (GA4)</h2>
            </div>
            {stateName !== "ALL" && (
              <button
                type="button"
                onClick={() => setStateName("ALL")}
                className="text-xs text-[#263880] font-medium hover:underline cursor-pointer"
              >
                Show All States
              </button>
            )}
          </div>

          {byState.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {byState.slice(0, 8).map((st) => {
                const active = stateName === st.stateName;
                return (
                  <button
                    key={st.stateName}
                    type="button"
                    onClick={() => setStateName(active ? "ALL" : st.stateName)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                      active
                        ? "bg-[#263880] text-white border-[#263880]"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {st.stateName}: <strong>{fmtNum(st.visitors)}</strong>
                  </button>
                );
              })}
            </div>
          )}

          <div className="h-56">
            {byState.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center text-xs text-slate-400 px-4">
                No India state analytics synced yet. Once GA4 records live visits on solarkits.in, click Sync on Google Analytics 4.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byState.slice(0, 12)} margin={{ top: 8, right: 12, left: 0, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="stateName"
                    tick={{ fontSize: 10 }}
                    interval={0}
                    angle={-25}
                    textAnchor="end"
                    height={55}
                  />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val, name) => [fmtNum(val), name]}
                    labelFormatter={(label) => `State: ${label}`}
                  />
                  <Bar
                    dataKey="visitors"
                    name="Visitors"
                    radius={[4, 4, 0, 0]}
                    cursor="pointer"
                    onClick={(barData) => {
                      if (barData?.stateName) {
                        setStateName((prev) => (prev === barData.stateName ? "ALL" : barData.stateName));
                      }
                    }}
                  >
                    {byState.slice(0, 12).map((entry) => (
                      <Cell
                        key={entry.stateName}
                        fill={stateName === entry.stateName ? "#f59e0b" : "#263880"}
                      />
                    ))}
                  </Bar>
                  <Bar dataKey="sessions" name="Sessions" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h2 className="text-sm font-bold text-slate-800 mb-3">Visitors by Country</h2>
          <div className="h-56">
            {(data?.byCountry || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No country analytics synced yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byCountry}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="countryCode" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="visitors" fill="#263880" radius={[4, 4, 0, 0]} name="Visitors" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Page-wise Goal Achievement & Performance */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-800">Page-wise Goal Achievement & Performance</h2>
          <Link to="/seo-panel/goals" className="text-xs text-[#263880] font-medium hover:underline">
            Manage Page Goals →
          </Link>
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 uppercase">
              <th className="py-2 pr-3">Page URL</th>
              <th className="py-2 px-2">Visitors / Goal</th>
              <th className="py-2 px-2">CTR</th>
              <th className="py-2 px-2">Avg Pos</th>
              <th className="py-2 px-2">Achievement</th>
              <th className="py-2 pl-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.pagePerformance || []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  No page analytics recorded yet. Import your sitemap and connect GSC/GA4.
                </td>
              </tr>
            ) : (
              data.pagePerformance.map((row, idx) => (
                <tr key={row.pageId || idx} className="hover:bg-slate-50">
                  <td className="py-2.5 pr-3 max-w-[240px] truncate font-medium text-slate-800" title={row.url}>
                    {row.url}
                  </td>
                  <td className="py-2.5 px-2">
                    {fmtNum(row.visitors)}
                    {row.targetVisitors > 0 && <span className="text-slate-400"> / {fmtNum(row.targetVisitors)}</span>}
                  </td>
                  <td className="py-2.5 px-2">{fmtPct(row.ctr)}</td>
                  <td className="py-2.5 px-2">{row.avgPosition || "—"}</td>
                  <td className="py-2.5 px-2 font-semibold">{fmtPct(row.trafficAchievement)}</td>
                  <td className="py-2.5 pl-2">
                    <GoalStatusBadge status={row.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* PageSpeed Insights & Core Web Vitals */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#263880] flex items-center justify-center shrink-0">
              <Gauge className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800">PageSpeed Insights & Core Web Vitals</h2>
              <p className="text-xs text-slate-500">Latest Lighthouse scores & field vitals per URL</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {["mobile", "desktop"].map((s) => {
              const info = pageSpeed.summary?.[s];
              if (!info || info.pagesTested === 0) return null;
              return (
                <div
                  key={s}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                >
                  <span className="capitalize font-semibold text-slate-700">{s}:</span>
                  <span className={`px-1.5 py-0.5 rounded font-bold ${scoreBadgeClass(info.averageScore)}`}>
                    {info.averageScore ?? "—"}/100
                  </span>
                  <span className="text-slate-400">({info.pagesTested} pages)</span>
                </div>
              );
            })}

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {[
                { value: "all", label: "All" },
                { value: "mobile", label: "Mobile" },
                { value: "desktop", label: "Desktop" },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPsStrategy(opt.value)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    psStrategy === opt.value ? "bg-[#263880] text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Link to="/seo-panel/integrations" className="text-xs text-[#263880] font-medium hover:underline ml-1">
              Sync PageSpeed →
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-2 pr-3">Page URL</th>
                <th className="py-2 px-2">Device</th>
                <th className="py-2 px-2">Performance</th>
                <th className="py-2 px-2">SEO</th>
                <th className="py-2 px-2">Accessibility</th>
                <th className="py-2 px-2">LCP</th>
                <th className="py-2 px-2">CLS</th>
                <th className="py-2 px-2">TBT</th>
                <th className="py-2 pl-2">Last Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(pageSpeed.items || []).length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No PageSpeed results synced yet. Connect & sync Google PageSpeed Insights in{" "}
                    <Link to="/seo-panel/integrations" className="text-[#263880] font-semibold hover:underline">
                      Integrations
                    </Link>
                    .
                  </td>
                </tr>
              ) : (
                pageSpeed.items.map((row, idx) => (
                  <tr key={row._id || `${row.pageUrl}-${row.strategy}-${idx}`} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 max-w-[260px] truncate font-medium text-slate-800" title={row.pageUrl}>
                      {row.pageUrl}
                    </td>
                    <td className="py-2.5 px-2 capitalize text-slate-600">{row.strategy}</td>
                    <td className="py-2.5 px-2">
                      <span className={`px-2 py-0.5 rounded-full font-semibold ${scoreBadgeClass(row.performanceScore)}`}>
                        {row.performanceScore ?? "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className={`px-2 py-0.5 rounded-full font-semibold ${scoreBadgeClass(row.seoScore)}`}>
                        {row.seoScore ?? "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className={`px-2 py-0.5 rounded-full font-semibold ${scoreBadgeClass(row.accessibilityScore)}`}>
                        {row.accessibilityScore ?? "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-700">{fmtMs(row.lcpMs)}</td>
                    <td className="py-2.5 px-2 font-medium text-slate-700">
                      {row.cls !== null && row.cls !== undefined ? row.cls : "—"}
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-700">{fmtMs(row.tbtMs)}</td>
                    <td className="py-2.5 pl-2 text-slate-500 whitespace-nowrap">
                      {row.fetchedAt ? new Date(row.fetchedAt).toLocaleString() : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Keywords Ranking Modal */}
      {kwModalOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Google Search Console — Ranked Keywords</h3>
                <p className="text-xs text-slate-500">
                  Real query data from synced GSC reports (Top 3: {kwData.summary?.totalTop3 || 0} &bull; Top 10:{" "}
                  {kwData.summary?.totalTop10 || 0} &bull; Top 20: {kwData.summary?.totalTop20 || 0} &bull; All:{" "}
                  {kwData.summary?.totalAll || 0})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKwModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Close keywords modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "Top 3", val: 3, cnt: kwData.summary?.totalTop3 || 0 },
                  { label: "Top 10", val: 10, cnt: kwData.summary?.totalTop10 || 0 },
                  { label: "Top 20", val: 20, cnt: kwData.summary?.totalTop20 || 0 },
                  { label: "All", val: 0, cnt: kwData.summary?.totalAll || 0 },
                ].map((tab) => (
                  <button
                    key={tab.label}
                    type="button"
                    onClick={() => setKwMaxPos(tab.val)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${
                      kwMaxPos === tab.val
                        ? "bg-[#263880] text-white border-[#263880]"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {tab.label} ({tab.cnt})
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={kwSearch}
                onChange={(e) => setKwSearch(e.target.value)}
                placeholder="Search keyword..."
                className="h-8 rounded-lg border border-slate-300 px-3 text-xs w-56 bg-white"
              />
            </div>

            <div className="overflow-auto flex-1 px-5 py-3">
              {kwLoading ? (
                <p className="text-center text-sm text-slate-500 py-10">Loading ranked keywords...</p>
              ) : (kwData.items || []).length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <p className="text-sm font-semibold text-slate-800">No ranked keywords found yet</p>
                  <p className="text-xs text-slate-500">
                    Run a manual <strong>GSC Sync</strong> in{" "}
                    <Link to="/seo-panel/integrations" className="text-[#263880] font-semibold underline" onClick={() => setKwModalOpen(false)}>
                      SEO Integrations
                    </Link>{" "}
                    to populate live keyword rankings.
                  </p>
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                      <th className="py-2 pr-3 font-semibold">Keyword</th>
                      <th className="py-2 px-2 font-semibold">Page</th>
                      <th className="py-2 px-2 font-semibold text-right">Pos</th>
                      <th className="py-2 px-2 font-semibold text-right">Clicks</th>
                      <th className="py-2 px-2 font-semibold text-right">Impr.</th>
                      <th className="py-2 pl-2 font-semibold text-right">CTR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kwData.items.map((row) => (
                      <tr key={row._id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-2 pr-3 font-semibold text-slate-900">{row.query}</td>
                        <td className="py-2 px-2 text-slate-600 max-w-[260px] truncate" title={row.pageUrl}>
                          {row.pageUrl || "/"}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              row.position <= 3
                                ? "bg-emerald-100 text-emerald-800"
                                : row.position <= 10
                                ? "bg-blue-100 text-blue-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            #{Number(row.position || 0).toFixed(1)}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-semibold text-slate-900">{fmtNum(row.clicks || 0)}</td>
                        <td className="py-2 px-2 text-right text-slate-600">{fmtNum(row.impressions || 0)}</td>
                        <td className="py-2 pl-2 text-right text-slate-600">{fmtPct(row.ctr || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Health Weight Modal */}
      {weightModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveWeights} className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Configure SEO Health Score Weights</h3>
            <p className="text-xs text-slate-500">All 6 category weights must total 100%.</p>
            <div className="grid grid-cols-2 gap-3">
              {Object.keys(weights).map((key) => (
                <div key={key}>
                  <label className="text-xs font-medium text-slate-700 capitalize">
                    {key.replace(/([A-Z])/g, " $1")} (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={weights[key]}
                    onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWeightModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#263880] text-white text-xs font-semibold cursor-pointer"
              >
                Save Weights
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
