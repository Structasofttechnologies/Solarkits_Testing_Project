import { useEffect, useState, useCallback } from "react";
import { RefreshCw, PlugZap, Unplug, AlertCircle, CheckCircle2, Clock } from "lucide-react";
import {
  getSeoIntegrations,
  upsertSeoIntegration,
  disconnectSeoIntegration,
  triggerSeoSync,
  getSeoSyncLogs,
  getSeoWebsites,
} from "../../api/seoApi";

export default function SeoIntegrationsPage() {
  const [integrations, setIntegrations] = useState([]);
  const [logs, setLogs] = useState([]);
  const [websites, setWebsites] = useState([]);
  const [editing, setEditing] = useState(null);
  const [syncingId, setSyncingId] = useState(null);

  const [form, setForm] = useState({
    websiteId: "",
    syncFrequency: "daily",
    siteUrl: "",
    propertyId: "",
    apiEndpoint: "",
    accessToken: "",
    apiKey: "",
  });

  const loadData = useCallback(async () => {
    try {
      const [iRes, lRes, wRes] = await Promise.all([
        getSeoIntegrations(),
        getSeoSyncLogs(),
        getSeoWebsites(),
      ]);
      setIntegrations(iRes.data || []);
      setLogs(lRes.data || []);
      setWebsites(wRes.data || []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openConfigure = (item) => {
    setEditing(item);
    setForm({
      websiteId: item.websiteId?._id || websites[0]?._id || "",
      syncFrequency: item.syncFrequency || "daily",
      siteUrl: item.config?.siteUrl || "",
      propertyId: item.config?.propertyId || "",
      apiEndpoint: item.config?.apiEndpoint || "",
      accessToken: "",
      apiKey: "",
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const credentials = {};
      if (form.accessToken.trim()) credentials.accessToken = form.accessToken.trim();
      if (form.apiKey.trim()) credentials.apiKey = form.apiKey.trim();

      await upsertSeoIntegration({
        provider: editing.provider,
        displayName: editing.displayName,
        websiteId: form.websiteId || null,
        syncFrequency: form.syncFrequency,
        config: {
          siteUrl: form.siteUrl,
          propertyId: form.propertyId,
          apiEndpoint: form.apiEndpoint,
        },
        ...(Object.keys(credentials).length > 0 ? { credentials, status: "connected" } : {}),
      });
      setEditing(null);
      loadData();
    } catch (err) {
      alert(err?.response?.data?.message || "Failed saving integration");
    }
  };

  const handleSync = async (id) => {
    setSyncingId(id);
    try {
      const res = await triggerSeoSync(id);
      alert(`Sync complete! Records processed: ${res.data.recordsProcessed}`);
      loadData();
    } catch (err) {
      alert(err?.response?.data?.message || "Sync failed");
      loadData();
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">SEO Integrations & API Settings</h1>
        <p className="text-sm text-slate-600">
          Connect Google Search Console, GA4, PageSpeed Insights, Website Crawler & SOLARKITS CRM. All metrics track source & sync time.
        </p>
      </div>

      {/* Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {integrations.map((item) => (
          <div key={item._id} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{item.displayName}</h3>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    item.status === "connected"
                      ? "bg-emerald-100 text-emerald-700"
                      : item.status === "error"
                      ? "bg-rose-100 text-rose-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {item.status === "connected" ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                  {item.status}
                </span>
              </div>

              <div className="mt-2 text-xs text-slate-500 space-y-1">
                <div>Website: {item.websiteId?.domain || "Global / Not linked"}</div>
                <div>Sync: <span className="capitalize">{item.syncFrequency}</span></div>
                <div className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Last sync: {item.lastSyncAt ? new Date(item.lastSyncAt).toLocaleString() : "Never"}
                </div>
                {item.lastError && (
                  <div className="text-rose-600 bg-rose-50 p-1.5 rounded text-[11px] break-words">
                    {item.lastError}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => openConfigure(item)}
                className="flex-1 h-8 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <PlugZap className="w-3.5 h-3.5" /> Configure
              </button>
              <button
                onClick={() => handleSync(item._id)}
                disabled={syncingId === item._id || item.status === "disconnected"}
                className="h-8 px-3 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingId === item._id ? "animate-spin" : ""}`} />
                Sync
              </button>
              {item.status !== "disconnected" && (
                <button
                  onClick={() => disconnectSeoIntegration(item._id).then(loadData)}
                  title="Disconnect"
                  className="h-8 px-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Sync Logs */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 overflow-x-auto">
        <h2 className="text-sm font-bold text-slate-800 mb-3">Synchronization History & Error Logs</h2>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 uppercase">
              <th className="py-2">Provider</th>
              <th className="py-2">Website</th>
              <th className="py-2">Trigger</th>
              <th className="py-2">Status</th>
              <th className="py-2">Records</th>
              <th className="py-2">Timestamp</th>
              <th className="py-2">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-400">No sync runs logged yet.</td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l._id}>
                  <td className="py-2 font-medium">{l.provider}</td>
                  <td className="py-2">{l.websiteId?.domain || "—"}</td>
                  <td className="py-2 capitalize">{l.triggerType}</td>
                  <td className="py-2">
                    <span className={`px-2 py-0.5 rounded-full font-medium ${
                      l.status === "success" ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
                    }`}>
                      {l.status}
                    </span>
                  </td>
                  <td className="py-2">{l.recordsProcessed}</td>
                  <td className="py-2">{new Date(l.startedAt).toLocaleString()}</td>
                  <td className="py-2 text-rose-600 max-w-[240px] truncate">{l.errorMessage || "OK"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Configure Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Configure {editing.displayName}</h3>
            <div>
              <label className="text-xs font-semibold text-slate-600">Target Website</label>
              <select
                value={form.websiteId}
                onChange={(e) => setForm({ ...form, websiteId: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
              >
                <option value="">Global / All Websites</option>
                {websites.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name} ({w.domain})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Sync Frequency</label>
              <select
                value={form.syncFrequency}
                onChange={(e) => setForm({ ...form, syncFrequency: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
              >
                <option value="hourly">Hourly</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="manual">Manual Only</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">GSC Site URL (if GSC)</label>
              <input
                placeholder="sc-domain:solarkits.in"
                value={form.siteUrl}
                onChange={(e) => setForm({ ...form, siteUrl: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">GA4 Property ID (if GA4)</label>
              <input
                placeholder="123456789"
                value={form.propertyId}
                onChange={(e) => setForm({ ...form, propertyId: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">OAuth Access Token (leave blank to keep existing)</label>
              <input
                type="password"
                placeholder="ya29...."
                value={form.accessToken}
                onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">API Key (PageSpeed / Rank Provider)</label>
              <input
                type="password"
                placeholder="AIza..."
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#263880] text-white text-xs font-semibold cursor-pointer"
              >
                Save Connection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
