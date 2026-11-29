import React, { useState, useEffect } from 'react';
import { FaLink, FaCopy, FaTrash, FaPlus, FaExternalLinkAlt, FaCheckCircle, FaExclamationTriangle, FaCookieBite, FaShieldAlt, FaGlobe, FaEnvelopeOpenText, FaCog } from 'react-icons/fa';
import { marketingHttp, buildShortTrackingUrl, extractApiError } from './services/marketingApi';

const PUBLIC_SITE_URL = (import.meta.env.VITE_PUBLIC_SITE_URL || 'https://solarkits.in').replace(/\/+$/, '');

export default function UtmTrackingPage() {
  const [title, setTitle] = useState('Franchisee Growth Campaign');
  const [baseUrl, setBaseUrl] = useState(`${PUBLIC_SITE_URL}/franchisee`);
  const [source, setSource] = useState('whatsapp');
  const [medium, setMedium] = useState('campaign');
  const [campaign, setCampaign] = useState('franchisee_growth_2026');
  const [content, setContent] = useState('banner_roi_calculator');
  const [term, setTerm] = useState('epc_partner');
  const [shortCode, setShortCode] = useState('fr2026');

  const [links, setLinks] = useState([]);
  const [visitorCookies, setVisitorCookies] = useState({ summary: {}, rows: [] });
  const [cookieFilterSite, setCookieFilterSite] = useState('all');
  const [cookieFilterConsent, setCookieFilterConsent] = useState('all');
  const [cookieFilterReturning, setCookieFilterReturning] = useState('all');
  const [cookieFilterIdentified, setCookieFilterIdentified] = useState('all');
  const [cookieFilterSource, setCookieFilterSource] = useState('all');
  const [cookieSearch, setCookieSearch] = useState('');
  const [loadingCookies, setLoadingCookies] = useState(false);
  const [cookiePolicy, setCookiePolicy] = useState(null);
  const [showPolicyEditor, setShowPolicyEditor] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);
  const [banner, setBanner] = useState(null);

  const params = new URLSearchParams();
  if (source) params.set('utm_source', source);
  if (medium) params.set('utm_medium', medium);
  if (campaign) params.set('utm_campaign', campaign);
  if (content) params.set('utm_content', content);
  if (term) params.set('utm_term', term);
  const sep = baseUrl.includes('?') ? '&' : '?';
  const fullUrl = params.toString() ? `${baseUrl}${sep}${params.toString()}` : baseUrl;
  const previewShortUrl = buildShortTrackingUrl(shortCode || 'link');

  const loadLinks = async () => {
    setLoading(true);
    try {
      const res = await marketingHttp.get('/tracking-links');
      if (res.data?.success) {
        setLinks(res.data.data || []);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to fetch tracking links') });
    } finally {
      setLoading(false);
    }
  };

  const loadVisitorCookies = async (overrides = {}) => {
    setLoadingCookies(true);
    try {
      const params = {
        site_key: overrides.site_key ?? cookieFilterSite,
        consent_status: overrides.consent_status ?? cookieFilterConsent,
        returning: overrides.returning ?? cookieFilterReturning,
        identified: overrides.identified ?? cookieFilterIdentified,
        detection_source: overrides.detection_source ?? cookieFilterSource,
        search: overrides.search ?? cookieSearch
      };
      const res = await marketingHttp.get('/visitor-cookies', { params });
      if (res.data?.success && res.data?.data) {
        setVisitorCookies(res.data.data);
      }
    } catch {
      // keep existing rows
    } finally {
      setLoadingCookies(false);
    }
  };

  const loadCookiePolicy = async () => {
    try {
      const res = await marketingHttp.get('/cookie-config');
      if (res.data?.success && res.data?.data) {
        setCookiePolicy(res.data.data);
      }
    } catch {
      // non-fatal
    }
  };

  const handleSaveCookiePolicy = async (e) => {
    e?.preventDefault();
    if (!cookiePolicy) return;
    setSavingPolicy(true);
    try {
      const res = await marketingHttp.put('/cookie-config', cookiePolicy);
      if (res.data?.success) {
        setCookiePolicy(res.data.data);
        setBanner({ type: 'success', text: 'Dynamic Cookie Gate & Silent Email Detection policy saved in MongoDB!' });
        setShowPolicyEditor(false);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save cookie policy') });
    } finally {
      setSavingPolicy(false);
    }
  };

  useEffect(() => {
    loadLinks();
    loadVisitorCookies();
    loadCookiePolicy();
  }, []);

  const handleCopy = (text, key = 'preview') => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleSaveLink = async (e) => {
    e.preventDefault();
    if (!baseUrl.trim() || !shortCode.trim()) return;
    setSaving(true);
    setBanner(null);
    try {
      await marketingHttp.post('/tracking-links', {
        title: title.trim() || campaign.trim() || shortCode.trim(),
        short_code: shortCode.trim(),
        base_url: baseUrl.trim(),
        utm_source: source.trim(),
        utm_medium: medium.trim(),
        utm_campaign: campaign.trim(),
        utm_content: content.trim(),
        utm_term: term.trim()
      });
      setBanner({ type: 'success', text: `Tracking link "/api/marketing/t/${shortCode.trim()}" saved and live in MongoDB!` });
      await loadLinks();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Could not save tracking link') });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLink = async (id) => {
    if (!window.confirm('Delete this custom short tracking link?')) return;
    try {
      await marketingHttp.delete(`/tracking-links/${id}`);
      await loadLinks();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to delete tracking link') });
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 max-w-5xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-bold uppercase tracking-wider mb-2">
          <FaLink className="w-3.5 h-3.5" />
          <span>Campaign Attribution & URL Generator</span>
        </div>
        <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Campaign URL & UTM Tracking</h1>
        <p className="text-sm text-slate-500">Generate, persist, and monitor tracked short URLs resolved live by `/api/marketing/t/:code`.</p>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-sm font-semibold flex items-center gap-2 ${banner.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
        >
          {banner.type === 'error' ? <FaExclamationTriangle className="shrink-0" /> : <FaCheckCircle className="shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleSaveLink} className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
          <h2 className="text-lg font-bold">Create Tracked Short URL</h2>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Link Label / Title *</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" required />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Landing Page URL *</label>
            <input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" required />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">utm_source *</label>
              <select value={source} onChange={(e) => setSource(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold">
                <option value="whatsapp">whatsapp</option>
                <option value="email">email</option>
                <option value="sms">sms</option>
                <option value="partner_portal">partner_portal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">utm_medium *</label>
              <input type="text" value={medium} onChange={(e) => setMedium(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">utm_campaign *</label>
            <input type="text" value={campaign} onChange={(e) => setCampaign(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">utm_content</label>
              <input type="text" value={content} onChange={(e) => setContent(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Custom Short Code *</label>
              <input type="text" value={shortCode} onChange={(e) => setShortCode(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono" required />
            </div>
          </div>

          <button type="submit" disabled={saving} className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
            <FaPlus /> {saving ? 'Saving...' : 'Save & Activate Tracking Link'}
          </button>
        </form>

        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
            <h2 className="text-lg font-bold">Live Short Tracking Link</h2>
            <p className="text-xs text-slate-500">Every click logs IP, User-Agent, and UTM tags in `marketing_utm_visits` before redirecting:</p>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center justify-between gap-2 break-all">
              <span>{previewShortUrl}</span>
              <button type="button" onClick={() => handleCopy(previewShortUrl, 'preview')} className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 shrink-0 cursor-pointer">
                <FaCopy />
              </button>
            </div>

            <div className="pt-2">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Resolved Destination URL:</h4>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs font-mono break-all text-slate-600 dark:text-slate-300">{fullUrl}</div>
            </div>

            {copiedKey === 'preview' && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold text-center">Tracking Link copied to clipboard!</div>
            )}
          </div>
        </div>
      </div>

      {/* Persisted Tracking Links Table */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
        <h2 className="text-lg font-bold">Active Tracking Links ({links.length})</h2>
        {loading ? (
          <div className="text-xs text-slate-400 py-6 text-center">Loading saved tracking links...</div>
        ) : links.length === 0 ? (
          <div className="text-xs text-slate-500 py-6 text-center">No tracking links recorded yet. Save one above or launch a campaign.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase">
                <tr>
                  <th className="py-3 px-3">Title & Source</th>
                  <th className="py-3 px-3">Short URL</th>
                  <th className="py-3 px-3">UTM Campaign</th>
                  <th className="py-3 px-3">Clicks</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {links.map((l) => (
                  <tr key={l._id}>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900 dark:text-white">{l.title}</div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400">{l.source === 'campaign' ? 'Campaign Link' : 'Custom Link'}</span>
                    </td>
                    <td className="py-3 px-3 font-mono text-indigo-600 dark:text-indigo-400">
                      <a href={l.short_url} target="_blank" rel="noopener noreferrer" className="hover:underline flex items-center gap-1">
                        /t/{l.short_code} <FaExternalLinkAlt className="w-2.5 h-2.5" />
                      </a>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-500">{l.utm_campaign || '-'}</td>
                    <td className="py-3 px-3 font-bold">{l.clicks || 0}</td>
                    <td className="py-3 px-3 text-right space-x-2">
                      <button type="button" onClick={() => handleCopy(l.short_url, l._id)} className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 font-bold cursor-pointer">
                        {copiedKey === l._id ? 'Copied' : 'Copy'}
                      </button>
                      {l.source === 'custom_link' && (
                        <button type="button" onClick={() => handleDeleteLink(l._id)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                          <FaTrash />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cross-Site Cookie Visitors, Consent & Deduplicated Attribution Table */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-xs space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <FaCookieBite className="text-amber-500" /> Cross-Site Cookie Visitor Profiles &amp; Deduplication
            </h2>
            <p className="text-xs text-slate-500">
              Unified `.solarkits.in` (`sk_visitor_id` + HMAC-signed `sk_mkt_attr` + `sk_cookie_consent`) tracking across Main Site, Store &amp; Franchise Portal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              onClick={() => setShowPolicyEditor((p) => !p)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FaCog /> {showPolicyEditor ? 'Close Cookie Gate Settings' : 'Cookie Gate Settings'}
            </button>
            <button
              type="button"
              onClick={() => loadVisitorCookies()}
              className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
            >
              {loadingCookies ? 'Refreshing...' : 'Refresh Cookie Data'}
            </button>
          </div>
        </div>

        {/* Dynamic DB Cookie Gate & Silent Email Settings Panel */}
        {showPolicyEditor && cookiePolicy && (
          <form onSubmit={handleSaveCookiePolicy} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-3 text-xs">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FaShieldAlt className="text-indigo-600" /> Dynamic Cookie Gate &amp; Silent Email Settings (Stored in MongoDB)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(cookiePolicy.gate_enabled)}
                  onChange={(e) => setCookiePolicy({ ...cookiePolicy, gate_enabled: e.target.checked })}
                  className="accent-indigo-600"
                />
                Blocking Cookie Gate Enabled (All 3 Sites)
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(cookiePolicy.require_accept_all_to_enter)}
                  onChange={(e) => setCookiePolicy({ ...cookiePolicy, require_accept_all_to_enter: e.target.checked })}
                  className="accent-indigo-600"
                />
                Require &quot;Accept All&quot; to Enter Site
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(cookiePolicy.enable_silent_email_detection)}
                  onChange={(e) => setCookiePolicy({ ...cookiePolicy, enable_silent_email_detection: e.target.checked })}
                  className="accent-indigo-600"
                />
                Silent Email Detection (Auth + Campaign + Signed Cookie)
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Cookie Gate Title</label>
                <input
                  type="text"
                  value={cookiePolicy.title || ''}
                  onChange={(e) => setCookiePolicy({ ...cookiePolicy, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Google One-Tap OAuth Client ID (Optional)</label>
                <input
                  type="text"
                  placeholder="xxxxxxxx.apps.googleusercontent.com"
                  value={cookiePolicy.google_one_tap_client_id || ''}
                  onChange={(e) => setCookiePolicy({ ...cookiePolicy, google_one_tap_client_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Gate Description Text</label>
              <textarea
                rows={2}
                value={cookiePolicy.description || ''}
                onChange={(e) => setCookiePolicy({ ...cookiePolicy, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPolicy}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {savingPolicy ? 'Saving...' : 'Save Cookie Policy to MongoDB'}
              </button>
            </div>
          </form>
        )}

        {/* Cookie Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <div className="text-slate-400 font-semibold">Unique Cookie Visitors</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{visitorCookies.summary?.uniqueVisitors || 0}</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/70">
            <div className="text-purple-700 font-semibold flex items-center gap-1"><FaEnvelopeOpenText /> Identified Emails</div>
            <div className="text-xl font-black text-purple-900 dark:text-purple-300 mt-0.5">{visitorCookies.summary?.identifiedVisitorsCount || 0}</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70">
            <div className="text-blue-600 font-semibold flex items-center gap-1"><FaGlobe /> Cross-Site Journeys</div>
            <div className="text-xl font-black text-blue-800 dark:text-blue-300 mt-0.5">{visitorCookies.summary?.crossSiteVisitors || 0}</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70">
            <div className="text-emerald-600 font-semibold flex items-center gap-1"><FaShieldAlt /> Signed UTM + Consent</div>
            <div className="text-xl font-black text-emerald-800 dark:text-emerald-300 mt-0.5">
              {visitorCookies.summary?.signedAttrCount || 0} / {visitorCookies.summary?.acceptedAllCount || 0}
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70">
            <div className="text-amber-700 font-semibold">Deduplicated Merges</div>
            <div className="text-xl font-black text-amber-800 dark:text-amber-300 mt-0.5">{visitorCookies.summary?.dedupMergesTotal || 0}</div>
          </div>
        </div>

        {/* Live Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <input
            type="text"
            placeholder="Search visitor, email, campaign..."
            value={cookieSearch}
            onChange={(e) => {
              setCookieSearch(e.target.value);
              loadVisitorCookies({ search: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <select
            value={cookieFilterSite}
            onChange={(e) => {
              setCookieFilterSite(e.target.value);
              loadVisitorCookies({ site_key: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
          >
            <option value="all">All 3 Customer Websites</option>
            <option value="solarkits_main">Main Site (solarkits.in)</option>
            <option value="solar_store">Solar Store (store.solarkits.in)</option>
            <option value="franchise_portal">Franchise Portal (franchise.solarkits.in)</option>
          </select>
          <select
            value={cookieFilterIdentified}
            onChange={(e) => {
              setCookieFilterIdentified(e.target.value);
              loadVisitorCookies({ identified: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
          >
            <option value="all">Identified &amp; Anonymous</option>
            <option value="identified">Identified Emails Only</option>
            <option value="anonymous">Anonymous Visitors Only</option>
          </select>
          <select
            value={cookieFilterSource}
            onChange={(e) => {
              setCookieFilterSource(e.target.value);
              loadVisitorCookies({ detection_source: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
          >
            <option value="all">All Detection Sources</option>
            <option value="auth_session">Auth Session Cookie</option>
            <option value="campaign_click">Campaign Email Click</option>
            <option value="known_cookie">Signed Known Cookie</option>
            <option value="lead_submit">Lead / Quote Submit</option>
            <option value="google_one_tap">Google One-Tap</option>
          </select>
          <select
            value={cookieFilterConsent}
            onChange={(e) => {
              setCookieFilterConsent(e.target.value);
              loadVisitorCookies({ consent_status: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
          >
            <option value="all">All Consent Modes</option>
            <option value="accepted_all">Accepted All Cookies</option>
            <option value="custom">Custom Preferences</option>
            <option value="essential_only">Essential Only (Anonymized)</option>
            <option value="pending">Pending Banner</option>
          </select>
          <select
            value={cookieFilterReturning}
            onChange={(e) => {
              setCookieFilterReturning(e.target.value);
              loadVisitorCookies({ returning: e.target.value });
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
          >
            <option value="all">New &amp; Returning</option>
            <option value="returning">Returning / Cross-Site</option>
            <option value="new">First-Time Visitors</option>
          </select>
        </div>

        {/* Visitor Profiles Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase">
              <tr>
                <th className="py-2.5 px-3">Visitor Cookie &amp; Detected Email</th>
                <th className="py-2.5 px-3">Sites Visited</th>
                <th className="py-2.5 px-3">UTM &amp; Signature</th>
                <th className="py-2.5 px-3">Consent Mode</th>
                <th className="py-2.5 px-3">Activity / Dedup</th>
                <th className="py-2.5 px-3">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {(visitorCookies.rows || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    No visitor cookie profiles match this filter yet.
                  </td>
                </tr>
              ) : (
                visitorCookies.rows.map((v) => (
                  <tr key={v._id || v.visitor_id}>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{v.visitor_id}</div>
                      {v.contact_email ? (
                        <div className="mt-0.5 space-y-0.5">
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {v.contact_email}{v.contact_name ? ` (${v.contact_name})` : ''}
                          </div>
                          <span className="inline-block px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[9px] font-bold uppercase">
                            {v.detection_source || 'identified'}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400">{v.masked_ip || 'Anonymous'} • {v.device_type}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {(v.websites_visited || []).map((site) => (
                          <span key={site} className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">
                            {site}
                          </span>
                        ))}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[160px]">{v.last_page_path}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-[11px]">{v.utm_campaign || v.utm_source || '-'}</div>
                      {v.signed_attr_verified && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                          HMAC Verified
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${v.cookie_consent?.status === 'accepted_all'
                          ? 'bg-emerald-100 text-emerald-800'
                          : v.cookie_consent?.status === 'essential_only'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                        {v.cookie_consent?.status || 'pending'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold">{v.total_visits || 1} visits / {v.total_page_views || 1} views</div>
                      {(v.dedup_merges || 0) > 0 && (
                        <div className="text-[10px] text-amber-600 font-semibold">{v.dedup_merges} merged</div>
                      )}
                      {v.has_converted && (
                        <span className="inline-block px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[9px] font-bold">
                          Converted
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">
                      {v.last_seen_at ? new Date(v.last_seen_at).toLocaleString('en-IN') : '-'}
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
