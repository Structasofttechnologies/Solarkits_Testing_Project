export const GOAL_STATUS_CONFIG = {
  achieved: { label: "Achieved", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  on_track: { label: "On Track", cls: "bg-blue-100 text-blue-800 border-blue-200" },
  at_risk: { label: "At Risk", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  behind_target: { label: "Behind Target", cls: "bg-rose-100 text-rose-800 border-rose-200" },
  untracked: { label: "Untracked", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

export function GoalStatusBadge({ status }) {
  const cfg = GOAL_STATUS_CONFIG[status] || GOAL_STATUS_CONFIG.untracked;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function fmtNum(n) {
  if (n === null || n === undefined) return "—";
  return Number(n).toLocaleString("en-IN");
}

export function fmtPct(n) {
  if (n === null || n === undefined) return "—";
  return `${Number(n).toFixed(1)}%`;
}

export function SeoFilterBar({
  websites = [],
  countries = [],
  states = [],
  stateVisitorMap = {},
  websiteId,
  setWebsiteId,
  countryCode,
  setCountryCode,
  stateName,
  setStateName,
  period,
  setPeriod,
  granularity,
  setGranularity,
  onRefresh,
  loading,
}) {
  const isIndiaScope = countryCode === "ALL" || countryCode === "IN";

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-3 shadow-xs">
      <div className="flex flex-col min-w-[200px]">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Website</label>
        <select
          value={websiteId}
          onChange={(e) => setWebsiteId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="all">All Websites (Combined)</option>
          {websites.map((w) => (
            <option key={w._id} value={w._id}>
              {w.name} ({w.domain})
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col min-w-[150px]">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Country</label>
        <select
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="ALL">All Countries</option>
          {countries.map((c) => (
            <option key={c._id} value={c.code}>
              {c.name} ({c.code})
            </option>
          ))}
        </select>
      </div>

      {setStateName && (
        <div className="flex flex-col min-w-[180px]">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">India State</label>
          <select
            value={isIndiaScope ? stateName : "ALL"}
            onChange={(e) => setStateName(e.target.value)}
            disabled={!isIndiaScope}
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">{isIndiaScope ? "All States (India)" : "India Only"}</option>
            {states.map((st) => {
              const count = stateVisitorMap[st];
              return (
                <option key={st} value={st}>
                  {count > 0 ? `${st} (${fmtNum(count)})` : st}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {setPeriod && (
        <div className="flex flex-col min-w-[130px]">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Period</label>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            <option value="1y">Last 1 Year</option>
          </select>
        </div>
      )}

      {setGranularity && (
        <div className="flex flex-col min-w-[120px]">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Trend</label>
          <select
            value={granularity}
            onChange={(e) => setGranularity(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="daily">Daily</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </div>
      )}

      {onRefresh && (
        <div className="ml-auto self-end">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="h-9 px-4 rounded-lg bg-[#263880] text-white text-sm font-medium hover:bg-[#1e2d66] disabled:opacity-60 cursor-pointer"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      )}
    </div>
  );
}
