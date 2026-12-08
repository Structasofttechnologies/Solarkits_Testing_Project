import { useEffect, useState, useCallback } from "react";
import { Globe, Plus, Download, Trash2, MapPin, FileCode2 } from "lucide-react";
import {
  getSeoWebsites,
  createSeoWebsite,
  deleteSeoWebsite,
  importWebsiteSitemap,
  getSeoCountries,
  createSeoCountry,
  getSeoPages,
  createSeoPage,
  deleteSeoPage,
} from "../../api/seoApi";

export default function SeoWebsitePageManager() {
  const [activeTab, setActiveTab] = useState("websites");
  const [websites, setWebsites] = useState([]);
  const [countries, setCountries] = useState([]);
  const [pages, setPages] = useState([]);
  const [selectedWebsite, setSelectedWebsite] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [importingId, setImportingId] = useState(null);

  const [siteForm, setSiteForm] = useState({
    name: "",
    domain: "",
    baseUrl: "",
    websiteType: "country_site",
    defaultCountryCode: "IN",
    sitemapUrl: "",
    gscSiteUrl: "",
    ga4PropertyId: "",
  });

  const [countryForm, setCountryForm] = useState({
    name: "",
    code: "",
    language: "en",
    searchEngine: "google.com",
    currency: "USD",
  });

  const [pageForm, setPageForm] = useState({
    websiteId: "",
    countryCode: "IN",
    url: "",
    title: "",
    pageCategory: "landing_page",
    primaryKeyword: "",
    ownerName: "",
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, cRes, pRes] = await Promise.all([
        getSeoWebsites(),
        getSeoCountries(),
        getSeoPages({ websiteId: selectedWebsite, search }),
      ]);
      setWebsites(wRes.data || []);
      setCountries(cRes.data || []);
      setPages(pRes.data || []);
      if (!pageForm.websiteId && (wRes.data || []).length > 0) {
        setPageForm((prev) => ({ ...prev, websiteId: wRes.data[0]._id }));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [selectedWebsite, search]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddWebsite = async (e) => {
    e.preventDefault();
    try {
      await createSeoWebsite(siteForm);
      setSiteForm({
        name: "",
        domain: "",
        baseUrl: "",
        websiteType: "country_site",
        defaultCountryCode: "IN",
        sitemapUrl: "",
        gscSiteUrl: "",
        ga4PropertyId: "",
      });
      loadAll();
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to add website");
    }
  };

  const handleImportSitemap = async (id) => {
    setImportingId(id);
    try {
      const res = await importWebsiteSitemap(id);
      alert(`Sitemap imported! Found: ${res.data.found}, New pages added: ${res.data.created}`);
      loadAll();
    } catch (err) {
      alert(err?.response?.data?.message || "Sitemap import failed");
    } finally {
      setImportingId(null);
    }
  };

  const handleAddCountry = async (e) => {
    e.preventDefault();
    try {
      await createSeoCountry(countryForm);
      setCountryForm({ name: "", code: "", language: "en", searchEngine: "google.com", currency: "USD" });
      loadAll();
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to add country");
    }
  };

  const handleAddPage = async (e) => {
    e.preventDefault();
    try {
      await createSeoPage(pageForm);
      setPageForm((p) => ({ ...p, url: "", title: "", primaryKeyword: "" }));
      loadAll();
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to add page");
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Website, Country & Page Master</h1>
        <p className="text-sm text-slate-600">
          Link solarkits.in, store.solarkits.in, country websites, and manage tracked URLs.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200">
        {[
          { id: "websites", label: "Websites", icon: Globe },
          { id: "pages", label: "Tracked Pages", icon: FileCode2 },
          { id: "countries", label: "Countries & Regions", icon: MapPin },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 cursor-pointer ${
              activeTab === t.id
                ? "border-[#263880] text-[#263880]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {/* WEBSITES TAB */}
      {activeTab === "websites" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddWebsite} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Add Website / Subdomain
            </h2>
            <input
              required
              placeholder="Website Name (e.g. SOLARKITS Australia)"
              value={siteForm.name}
              onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              required
              placeholder="Domain (e.g. au.solarkits.in)"
              value={siteForm.domain}
              onChange={(e) => setSiteForm({ ...siteForm, domain: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              required
              placeholder="Base URL (https://au.solarkits.in)"
              value={siteForm.baseUrl}
              onChange={(e) => setSiteForm({ ...siteForm, baseUrl: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={siteForm.websiteType}
                onChange={(e) => setSiteForm({ ...siteForm, websiteType: e.target.value })}
                className="h-9 rounded-lg border border-slate-300 px-2 text-sm"
              >
                <option value="main">Main Website</option>
                <option value="store">Store</option>
                <option value="country_site">Country Site</option>
                <option value="landing_page">Landing Page</option>
                <option value="subdomain">Subdomain</option>
              </select>
              <input
                placeholder="Country Code (IN, AU)"
                value={siteForm.defaultCountryCode}
                onChange={(e) => setSiteForm({ ...siteForm, defaultCountryCode: e.target.value.toUpperCase() })}
                className="h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <input
              placeholder="Sitemap URL (https://.../sitemap.xml)"
              value={siteForm.sitemapUrl}
              onChange={(e) => setSiteForm({ ...siteForm, sitemapUrl: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              placeholder="GSC Site URL (sc-domain:solarkits.in)"
              value={siteForm.gscSiteUrl}
              onChange={(e) => setSiteForm({ ...siteForm, gscSiteUrl: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              placeholder="GA4 Property ID"
              value={siteForm.ga4PropertyId}
              onChange={(e) => setSiteForm({ ...siteForm, ga4PropertyId: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-[#263880] text-white text-sm font-semibold hover:bg-[#1e2d66] cursor-pointer"
            >
              Add Website
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 overflow-x-auto">
            <h2 className="text-sm font-bold text-slate-800 mb-3">Connected Websites ({websites.length})</h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2">Name / Domain</th>
                  <th className="py-2">Type</th>
                  <th className="py-2">Country</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {websites.map((w) => (
                  <tr key={w._id}>
                    <td className="py-3">
                      <div className="font-semibold text-slate-900">{w.name}</div>
                      <div className="text-slate-500">{w.baseUrl}</div>
                    </td>
                    <td className="py-3 capitalize">{w.websiteType.replace("_", " ")}</td>
                    <td className="py-3">{w.defaultCountryCode}</td>
                    <td className="py-3 flex items-center gap-2">
                      <button
                        onClick={() => handleImportSitemap(w._id)}
                        disabled={importingId === w._id}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#263880] font-medium hover:bg-blue-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {importingId === w._id ? "Importing..." : "Import Sitemap"}
                      </button>
                      {!w.isDefault && (
                        <button
                          onClick={() => deleteSeoWebsite(w._id).then(loadAll)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAGES TAB */}
      {activeTab === "pages" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddPage} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
            <h2 className="text-sm font-bold text-slate-800">Add Individual Page URL</h2>
            <select
              required
              value={pageForm.websiteId}
              onChange={(e) => setPageForm({ ...pageForm, websiteId: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
            >
              {websites.map((w) => (
                <option key={w._id} value={w._id}>
                  {w.name} ({w.domain})
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Full Page URL (https://www.solarkits.in/...)"
              value={pageForm.url}
              onChange={(e) => setPageForm({ ...pageForm, url: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              placeholder="Page Title"
              value={pageForm.title}
              onChange={(e) => setPageForm({ ...pageForm, title: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={pageForm.pageCategory}
                onChange={(e) => setPageForm({ ...pageForm, pageCategory: e.target.value })}
                className="h-9 rounded-lg border border-slate-300 px-2 text-sm"
              >
                <option value="home">Home</option>
                <option value="product">Product</option>
                <option value="kit">Kit</option>
                <option value="industry">Industry</option>
                <option value="blog">Blog</option>
                <option value="landing_page">Landing Page</option>
                <option value="category">Category</option>
              </select>
              <input
                placeholder="Country (IN)"
                value={pageForm.countryCode}
                onChange={(e) => setPageForm({ ...pageForm, countryCode: e.target.value.toUpperCase() })}
                className="h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <input
              placeholder="Primary Target Keyword"
              value={pageForm.primaryKeyword}
              onChange={(e) => setPageForm({ ...pageForm, primaryKeyword: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              placeholder="Assigned Owner Name"
              value={pageForm.ownerName}
              onChange={(e) => setPageForm({ ...pageForm, ownerName: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-[#263880] text-white text-sm font-semibold hover:bg-[#1e2d66] cursor-pointer"
            >
              Add Page
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 space-y-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-800">Tracked Pages ({pages.length})</h2>
              <div className="flex gap-2">
                <select
                  value={selectedWebsite}
                  onChange={(e) => setSelectedWebsite(e.target.value)}
                  className="h-8 rounded-lg border border-slate-300 px-2 text-xs"
                >
                  <option value="all">All Websites</option>
                  {websites.map((w) => (
                    <option key={w._id} value={w._id}>
                      {w.domain}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Search URL or keyword..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-8 rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2">URL & Title</th>
                  <th className="py-2">Category</th>
                  <th className="py-2">Primary Keyword</th>
                  <th className="py-2">Country</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">Loading pages...</td>
                  </tr>
                ) : pages.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No pages found. Add a URL or click &quot;Import Sitemap&quot; under Websites.
                    </td>
                  </tr>
                ) : (
                  pages.map((p) => (
                    <tr key={p._id}>
                      <td className="py-2.5 max-w-[260px]">
                        <div className="font-medium text-slate-800 truncate">{p.url}</div>
                        <div className="text-slate-400 truncate">{p.title || "No title"}</div>
                      </td>
                      <td className="py-2.5 capitalize">{p.pageCategory.replace("_", " ")}</td>
                      <td className="py-2.5">{p.primaryKeyword || "—"}</td>
                      <td className="py-2.5">{p.countryCode}</td>
                      <td className="py-2.5">
                        <button
                          onClick={() => deleteSeoPage(p._id).then(loadAll)}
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
      )}

      {/* COUNTRIES TAB */}
      {activeTab === "countries" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddCountry} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
            <h2 className="text-sm font-bold text-slate-800">Add Target Country</h2>
            <input
              required
              placeholder="Country Name (e.g. United Arab Emirates)"
              value={countryForm.name}
              onChange={(e) => setCountryForm({ ...countryForm, name: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Code (AE)"
                value={countryForm.code}
                onChange={(e) => setCountryForm({ ...countryForm, code: e.target.value.toUpperCase() })}
                className="h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
              <input
                placeholder="Currency (AED)"
                value={countryForm.currency}
                onChange={(e) => setCountryForm({ ...countryForm, currency: e.target.value.toUpperCase() })}
                className="h-9 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <input
              placeholder="Search Engine (google.ae)"
              value={countryForm.searchEngine}
              onChange={(e) => setCountryForm({ ...countryForm, searchEngine: e.target.value })}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-[#263880] text-white text-sm font-semibold hover:bg-[#1e2d66] cursor-pointer"
            >
              Add Country
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4">
            <h2 className="text-sm font-bold text-slate-800 mb-3">Configured Countries ({countries.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {countries.map((c) => (
                <div key={c._id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {c.name} ({c.code})
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.searchEngine} • {c.language.toUpperCase()} • {c.currency}
                    </div>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">
                    Active
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
