import { useEffect, useState, useCallback } from "react";
import { Target, Plus, Trash2 } from "lucide-react";
import {
  getSeoGoals,
  createSeoGoal,
  deleteSeoGoal,
  getSeoWebsites,
  getSeoCountries,
  getSeoPages,
} from "../../api/seoApi";
import { GoalStatusBadge, fmtNum, fmtPct } from "./SeoShared";

export default function SeoGoalSettings() {
  const [goalScope, setGoalScope] = useState("website");
  const [goals, setGoals] = useState([]);
  const [websites, setWebsites] = useState([]);
  const [countries, setCountries] = useState([]);
  const [pages, setPages] = useState([]);
  const [loading, setLoading] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const [form, setForm] = useState({
    websiteId: "",
    pageId: "",
    countryCode: "IN",
    periodType: "monthly",
    startDate: today,
    endDate: nextMonth,
    organicTrafficTarget: 5000,
    searchImpressionsTarget: 50000,
    clickTarget: 2500,
    ctrTarget: 5,
    keywordsTop3Target: 10,
    keywordsTop10Target: 35,
    keywordsTop20Target: 75,
    organicLeadTarget: 100,
    conversionTarget: 50,
    conversionType: "all",
    seoHealthTarget: 85,
    primaryKeyword: "",
    targetRanking: 3,
    assignedOwnerName: "",
    reviewFrequency: "weekly",
    statusThresholds: { achievedMin: 100, onTrackMin: 80, atRiskMin: 50 },
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [gRes, wRes, cRes, pRes] = await Promise.all([
        getSeoGoals({ goalScope }),
        getSeoWebsites(),
        getSeoCountries(),
        getSeoPages({ limit: 300 }),
      ]);
      setGoals(gRes.data || []);
      setWebsites(wRes.data || []);
      setCountries(cRes.data || []);
      setPages(pRes.data || []);
      if (!form.websiteId && (wRes.data || []).length > 0) {
        setForm((prev) => ({ ...prev, websiteId: wRes.data[0]._id }));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [goalScope]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...form, goalScope };
      if (goalScope === "website") delete payload.pageId;
      await createSeoGoal(payload);
      loadData();
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to save SEO goal");
    }
  };

  const filteredPages = pages.filter(
    (p) => !form.websiteId || (p.websiteId?._id || p.websiteId) === form.websiteId
  );

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">SEO Goal & Target Settings</h1>
        <p className="text-sm text-slate-600">
          Set measurable website-level & page-level targets with configurable status thresholds.
        </p>
      </div>

      {/* Scope Tabs */}
      <div className="flex gap-2 border-b border-slate-200">
        {[
          { id: "website", label: "Website-Level Goals" },
          { id: "page", label: "Page-Wise Goals" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setGoalScope(t.id)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 cursor-pointer ${
              goalScope === t.id
                ? "border-[#263880] text-[#263880]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Goal Form */}
        <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
          <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Create {goalScope === "website" ? "Website" : "Page"} Goal
          </h2>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Website</label>
              <select
                required
                value={form.websiteId}
                onChange={(e) => setForm({ ...form, websiteId: e.target.value, pageId: "" })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              >
                {websites.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name} ({w.domain})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Country</label>
              <select
                value={form.countryCode}
                onChange={(e) => setForm({ ...form, countryCode: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              >
                {countries.map((c) => (
                  <option key={c._id} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {goalScope === "page" && (
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Select Page URL</label>
              <select
                required
                value={form.pageId}
                onChange={(e) => setForm({ ...form, pageId: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              >
                <option value="">-- Choose Page --</option>
                {filteredPages.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.url}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Period</label>
              <select
                value={form.periodType}
                onChange={(e) => setForm({ ...form, periodType: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Start Date</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Deadline</label>
              <input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Organic Traffic Target</label>
              <input
                type="number"
                min="0"
                value={form.organicTrafficTarget}
                onChange={(e) => setForm({ ...form, organicTrafficTarget: Number(e.target.value) })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Conversion Target</label>
              <input
                type="number"
                min="0"
                value={form.conversionTarget}
                onChange={(e) => setForm({ ...form, conversionTarget: Number(e.target.value) })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Impressions Target</label>
              <input
                type="number"
                min="0"
                value={form.searchImpressionsTarget}
                onChange={(e) => setForm({ ...form, searchImpressionsTarget: Number(e.target.value) })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Click Target</label>
              <input
                type="number"
                min="0"
                value={form.clickTarget}
                onChange={(e) => setForm({ ...form, clickTarget: Number(e.target.value) })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
          </div>

          {goalScope === "website" ? (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Top 3 KWs</label>
                <input
                  type="number"
                  min="0"
                  value={form.keywordsTop3Target}
                  onChange={(e) => setForm({ ...form, keywordsTop3Target: Number(e.target.value) })}
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Top 10 KWs</label>
                <input
                  type="number"
                  min="0"
                  value={form.keywordsTop10Target}
                  onChange={(e) => setForm({ ...form, keywordsTop10Target: Number(e.target.value) })}
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Health Target</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.seoHealthTarget}
                  onChange={(e) => setForm({ ...form, seoHealthTarget: Number(e.target.value) })}
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Primary Keyword</label>
                <input
                  placeholder="e.g. solar kits for home"
                  value={form.primaryKeyword}
                  onChange={(e) => setForm({ ...form, primaryKeyword: e.target.value })}
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Target Rank (Top N)</label>
                <input
                  type="number"
                  min="1"
                  value={form.targetRanking}
                  onChange={(e) => setForm({ ...form, targetRanking: Number(e.target.value) })}
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Assigned Owner</label>
              <input
                placeholder="SEO Manager / Name"
                value={form.assignedOwnerName}
                onChange={(e) => setForm({ ...form, assignedOwnerName: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Review Freq.</label>
              <select
                value={form.reviewFrequency}
                onChange={(e) => setForm({ ...form, reviewFrequency: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100">
            <label className="text-[11px] font-semibold text-slate-500">
              Status Thresholds (% Achievement)
            </label>
            <div className="grid grid-cols-3 gap-2 mt-1">
              <input
                type="number"
                title="Achieved Min %"
                placeholder="Achieved >= 100"
                value={form.statusThresholds.achievedMin}
                onChange={(e) =>
                  setForm({
                    ...form,
                    statusThresholds: { ...form.statusThresholds, achievedMin: Number(e.target.value) },
                  })
                }
                className="h-8 rounded border border-slate-300 px-2 text-xs"
              />
              <input
                type="number"
                title="On Track Min %"
                placeholder="On Track >= 80"
                value={form.statusThresholds.onTrackMin}
                onChange={(e) =>
                  setForm({
                    ...form,
                    statusThresholds: { ...form.statusThresholds, onTrackMin: Number(e.target.value) },
                  })
                }
                className="h-8 rounded border border-slate-300 px-2 text-xs"
              />
              <input
                type="number"
                title="At Risk Min %"
                placeholder="At Risk >= 50"
                value={form.statusThresholds.atRiskMin}
                onChange={(e) =>
                  setForm({
                    ...form,
                    statusThresholds: { ...form.statusThresholds, atRiskMin: Number(e.target.value) },
                  })
                }
                className="h-8 rounded border border-slate-300 px-2 text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full h-9 rounded-lg bg-[#263880] text-white text-sm font-semibold hover:bg-[#1e2d66] cursor-pointer"
          >
            Save SEO Goal
          </button>
        </form>

        {/* Goals List */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 p-4 overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <Target className="w-4 h-4 text-[#263880]" /> Active {goalScope === "website" ? "Website" : "Page"} Goals ({goals.length})
            </h2>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-2">Target</th>
                <th className="py-2">Period</th>
                <th className="py-2">Traffic (Actual/Goal)</th>
                <th className="py-2">Conv. (Actual/Goal)</th>
                <th className="py-2">Achievement</th>
                <th className="py-2">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">Loading goals...</td>
                </tr>
              ) : goals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No {goalScope} goals configured yet.
                  </td>
                </tr>
              ) : (
                goals.map((g) => (
                  <tr key={g._id}>
                    <td className="py-2.5 max-w-[220px]">
                      <div className="font-semibold text-slate-900 truncate">
                        {goalScope === "page" ? g.pageId?.url || "Page" : g.websiteId?.domain || "Website"}
                      </div>
                      <div className="text-slate-400">
                        {g.countryCode} • {g.assignedOwnerName || "Unassigned"}
                      </div>
                    </td>
                    <td className="py-2.5 capitalize">
                      <div>{g.periodType}</div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(g.endDate).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="py-2.5">
                      {fmtNum(g.actuals?.organicVisitors || 0)} / {fmtNum(g.organicTrafficTarget)}
                    </td>
                    <td className="py-2.5">
                      {fmtNum(g.actuals?.conversions || 0)} / {fmtNum(g.conversionTarget)}
                    </td>
                    <td className="py-2.5 font-semibold">{fmtPct(g.progress?.overallAchievement)}</td>
                    <td className="py-2.5">
                      <GoalStatusBadge status={g.progress?.status} />
                    </td>
                    <td className="py-2.5">
                      <button
                        onClick={() => deleteSeoGoal(g._id).then(loadData)}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
