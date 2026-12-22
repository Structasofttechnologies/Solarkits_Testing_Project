import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  Eye,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  ArrowLeft,
  Clock,
  FileText,
  Sparkles,
  Link2,
} from "lucide-react";
import {
  getSeoBlogs,
  getSeoBlogById,
  createSeoBlog,
  updateSeoBlog,
  deleteSeoBlog,
  uploadSeoBlogImage,
} from "../../api/seoApi";

const SITE_BASE = "https://solarkits.in";
const getLiveBlogOrigin = () => {
  if (typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname)) {
    const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api";
    return apiBase.replace(/\/(admin-api|api)\/?$/, "");
  }
  return SITE_BASE;
};
const LIVE_BLOG_ORIGIN = getLiveBlogOrigin();
const resolveAssetUrl = (url = "") => {
  const s = String(url || "").trim();
  if (!s) return "";
  return s.startsWith("/") ? `${LIVE_BLOG_ORIGIN}${s}` : s;
};
const CATEGORIES = [
  "Solar Guides",
  "PM Surya Ghar",
  "EPC Procurement",
  "Government Tenders",
  "Product Deep Dives",
  "Case Studies",
];

function slugify(val = "") {
  return String(val)
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function stripTags(html = "") {
  return String(html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function analyzeSeoChecklist(form) {
  const effectiveTitle = (form.metaTitle || form.title || "").trim();
  const desc = (form.metaDescription || "").trim();
  const kw = (form.primaryKeyword || "").trim().toLowerCase();
  const html = form.content || "";
  const plain = stripTags(html);
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const readMins = Math.max(1, Math.ceil(words / 200));

  const pMatch = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  const firstPara = (pMatch ? stripTags(pMatch[1]) : plain.slice(0, 350)).toLowerCase();

  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)];
  const internalLinks = links.filter((m) => {
    const h = (m[1] || "").trim();
    return h.startsWith("/") || /^https?:\/\/([a-z0-9-]+\.)*solarkits\.in(\/|$)/i.test(h);
  }).length;

  const bodyImgs = [...html.matchAll(/<img\b([^>]*)>/gi)];
  const missingBodyAlt = bodyImgs.some((m) => !/\balt\s*=\s*["'][^"']+["']/i.test(m[1]));

  const hasCoverUrl = Boolean((form.coverImage?.url || "").trim());
  const hasCoverAlt = Boolean((form.coverImage?.alt || "").trim());
  const slugValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test((form.slug || "").trim());

  const blockers = [];
  if (!(form.title || "").trim()) blockers.push("Title is required.");
  if (!slugValid) blockers.push("Valid URL slug is required.");
  if (!plain) blockers.push("Article content is empty.");
  if (!hasCoverUrl) blockers.push("Cover image URL/upload is required to publish.");
  if (hasCoverUrl && !hasCoverAlt) blockers.push("Cover image alt text is mandatory to publish.");
  if (missingBodyAlt) blockers.push("Every image inside article content must have alt text.");

  return {
    effectiveTitle,
    titleLen: effectiveTitle.length,
    descLen: desc.length,
    words,
    readMins,
    internalLinks,
    kwInTitle: !kw || effectiveTitle.toLowerCase().includes(kw) || (form.title || "").toLowerCase().includes(kw),
    kwInFirstPara: !kw || firstPara.includes(kw),
    hasCoverUrl,
    hasCoverAlt,
    missingBodyAlt,
    slugValid,
    blockers,
  };
}

const EMPTY_FORM = {
  _id: null,
  title: "",
  slug: "",
  category: "Solar Guides",
  tags: "",
  authorName: "SolarKits Editorial Team",
  excerpt: "",
  content: "<p>Write your solar guide introduction here with your primary keyword and links to <a href=\"https://store.solarkits.in/shop\">SolarKits Store</a>.</p>\n\n<h2>Why This Matters for EPCs</h2>\n<p>Explain technical details, BIS/DCR compliance, and pan-India delivery availability.</p>",
  coverImage: { url: "", alt: "", width: 1200, height: 630 },
  metaTitle: "",
  metaDescription: "",
  primaryKeyword: "",
  canonicalUrl: "",
  status: "draft",
  scheduledAt: "",
  faqs: [],
  relatedProducts: [],
};

export default function SeoBlogsManager() {
  const [blogs, setBlogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [mode, setMode] = useState("list"); // 'list' | 'editor'
  const [form, setForm] = useState(EMPTY_FORM);
  const [slugLocked, setSlugLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverSourceMode, setCoverSourceMode] = useState("upload"); // 'upload' | 'url'
  const [coverDragOver, setCoverDragOver] = useState(false);
  const [uploadingInline, setUploadingInline] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  const contentRef = useRef(null);
  const coverInputRef = useRef(null);
  const inlineImgInputRef = useRef(null);

  const loadBlogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSeoBlogs({ status: statusFilter, search });
      setBlogs(res.data?.items || []);
    } catch (err) {
      console.error("Failed loading blogs:", err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadBlogs();
  }, [loadBlogs]);

  const checklist = useMemo(() => analyzeSeoChecklist(form), [form]);

  const openNewEditor = () => {
    setForm(EMPTY_FORM);
    setSlugLocked(false);
    setCoverSourceMode("upload");
    setErrorMsg("");
    setMode("editor");
  };

  const openEditEditor = async (id) => {
    setErrorMsg("");
    try {
      const res = await getSeoBlogById(id);
      const p = res.data?.post;
      if (!p) return;
      setForm({
        _id: p._id,
        title: p.title || "",
        slug: p.slug || "",
        category: p.category || "Solar Guides",
        tags: Array.isArray(p.tags) ? p.tags.join(", ") : "",
        authorName: p.authorName || "SolarKits Editorial Team",
        excerpt: p.excerpt || "",
        content: p.content || "",
        coverImage: {
          url: p.coverImage?.url || "",
          alt: p.coverImage?.alt || "",
          width: p.coverImage?.width || 1200,
          height: p.coverImage?.height || 630,
        },
        metaTitle: p.metaTitle || "",
        metaDescription: p.metaDescription || "",
        primaryKeyword: p.primaryKeyword || "",
        canonicalUrl: p.canonicalUrl || "",
        status: p.status || "draft",
        scheduledAt: p.scheduledAt ? new Date(p.scheduledAt).toISOString().slice(0, 16) : "",
        faqs: Array.isArray(p.faqs) ? p.faqs : [],
        relatedProducts: Array.isArray(p.relatedProducts) ? p.relatedProducts : [],
      });
      setSlugLocked(true);
      setCoverSourceMode("upload");
      setMode("editor");
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to load blog post");
    }
  };

  const handleTitleChange = (val) => {
    setForm((prev) => ({
      ...prev,
      title: val,
      slug: slugLocked ? prev.slug : slugify(val),
    }));
  };

  const insertAtCursor = (snippet) => {
    const el = contentRef.current;
    if (!el) {
      setForm((prev) => ({ ...prev, content: `${prev.content}\n${snippet}` }));
      return;
    }
    const start = el.selectionStart ?? form.content.length;
    const end = el.selectionEnd ?? form.content.length;
    const before = form.content.slice(0, start);
    const after = form.content.slice(end);
    const next = `${before}${snippet}${after}`;
    setForm((prev) => ({ ...prev, content: next }));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    }, 0);
  };

  const uploadCoverFile = async (file) => {
    if (!file) return;
    setUploadingCover(true);
    setErrorMsg("");
    try {
      const res = await uploadSeoBlogImage(file);
      const url = res.data?.url;
      if (url) {
        setForm((prev) => ({
          ...prev,
          coverImage: { ...prev.coverImage, url },
        }));
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || "Cover upload failed");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0];
    if (file) await uploadCoverFile(file);
    e.target.value = "";
  };

  const handleCoverDrop = async (e) => {
    e.preventDefault();
    setCoverDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      await uploadCoverFile(file);
    }
  };

  const handleInlineImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const altText = window.prompt("Enter descriptive ALT text for this article image (mandatory for SEO):", file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "));
    if (!altText || !altText.trim()) {
      e.target.value = "";
      return;
    }
    setUploadingInline(true);
    try {
      const res = await uploadSeoBlogImage(file);
      const url = res.data?.url;
      if (url) {
        insertAtCursor(`\n<img src="${url}" alt="${altText.trim().replace(/"/g, "&quot;")}" loading="lazy" />\n`);
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || "Image upload failed");
    } finally {
      setUploadingInline(false);
      e.target.value = "";
    }
  };

  const handleSave = async (targetStatus) => {
    setErrorMsg("");
    if ((targetStatus === "published" || targetStatus === "scheduled") && checklist.blockers.length > 0) {
      setErrorMsg(checklist.blockers[0]);
      return;
    }
    if (targetStatus === "scheduled" && !form.scheduledAt) {
      setErrorMsg("Select a scheduled date & time first.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        status: targetStatus,
        scheduledAt: targetStatus === "scheduled" ? form.scheduledAt : null,
        canonicalUrl: form.canonicalUrl || `${SITE_BASE}/blog/${form.slug}`,
      };
      const res = form._id
        ? await updateSeoBlog(form._id, payload)
        : await createSeoBlog(payload);
      const saved = res.data?.post;
      if (saved?._id) {
        setForm((prev) => ({
          ...prev,
          _id: saved._id,
          slug: saved.slug,
          status: saved.status,
          canonicalUrl: saved.canonicalUrl || prev.canonicalUrl,
        }));
      }
      await loadBlogs();
      if (targetStatus === "published") {
        setMode("list");
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || "Failed saving blog post");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (blog) => {
    if (!window.confirm(`Delete blog "${blog.title}"?`)) return;
    try {
      await deleteSeoBlog(blog._id);
      loadBlogs();
    } catch (err) {
      alert(err?.response?.data?.message || "Delete failed");
    }
  };

  const counts = useMemo(() => {
    return {
      total: blogs.length,
      published: blogs.filter((b) => b.status === "published").length,
      draft: blogs.filter((b) => b.status === "draft").length,
      scheduled: blogs.filter((b) => b.status === "scheduled").length,
    };
  }, [blogs]);

  const openRowPreview = async (id) => {
    try {
      const res = await getSeoBlogById(id);
      const p = res.data?.post;
      if (p) {
        setPreviewData({
          ...p,
          tags: Array.isArray(p.tags) ? p.tags.join(", ") : p.tags || "",
          faqs: Array.isArray(p.faqs) ? p.faqs : [],
          relatedProducts: Array.isArray(p.relatedProducts) ? p.relatedProducts : [],
        });
        setPreviewOpen(true);
      }
    } catch (err) {
      alert(err?.response?.data?.message || "Failed to load preview");
    }
  };

  const renderPreviewModal = () => {
    if (!previewOpen) return null;
    const p = previewData || form;
    const pChecklist = analyzeSeoChecklist(p);
    return (
      <div
        className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
        onClick={() => setPreviewOpen(false)}
      >
        <style>{`
          .sk-preview-prose { font-size: 1rem; line-height: 1.75; color: #1e293b; }
          .sk-preview-prose h1 { font-size: 1.75rem; font-weight: 800; margin: 1.2em 0 0.5em; color: #0f172a; line-height: 1.25; }
          .sk-preview-prose h2 { font-size: 1.35rem; font-weight: 800; margin: 1.5em 0 0.55em; color: #0f172a; line-height: 1.3; }
          .sk-preview-prose h3 { font-size: 1.15rem; font-weight: 700; margin: 1.25em 0 0.45em; color: #0f172a; line-height: 1.35; }
          .sk-preview-prose p { margin: 0 0 1em; }
          .sk-preview-prose ul { list-style: disc; margin: 0 0 1.1em 1.5em; padding: 0; }
          .sk-preview-prose ol { list-style: decimal; margin: 0 0 1.1em 1.5em; padding: 0; }
          .sk-preview-prose li { margin-bottom: 0.4em; }
          .sk-preview-prose a { color: #253880; font-weight: 600; text-decoration: underline; }
          .sk-preview-prose blockquote { margin: 1.2em 0; padding: 12px 16px; border-left: 4px solid #f59e0b; background: #fffbeb; border-radius: 0 8px 8px 0; color: #78350f; }
          .sk-preview-prose img { max-width: 100%; height: auto; max-height: 360px; object-fit: cover; border-radius: 12px; margin: 14px 0; border: 1px solid #e2e8f0; }
          .sk-preview-prose table { width: 100%; border-collapse: collapse; margin: 1.2em 0; font-size: 0.9rem; }
          .sk-preview-prose th, .sk-preview-prose td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
          .sk-preview-prose th { background: #f1f5f9; font-weight: 700; }
        `}</style>
        <div
          className="bg-white rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">SSR Article Preview</div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                {LIVE_BLOG_ORIGIN}/blog/{p.slug || "your-post-slug"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              Close ✕
            </button>
          </div>
          <div className="p-6 overflow-y-auto space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-50 text-[#263880] font-bold border border-blue-200">
                {p.category || "Solar Guides"}
              </span>
              <span>By <strong className="text-slate-700">{p.authorName || "SolarKits Editorial Team"}</strong></span>
              <span>• {pChecklist.readMins} min read</span>
            </div>

            <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 leading-tight">
              {p.title || "Untitled Article"}
            </h1>

            {p.excerpt && (
              <p className="text-sm md:text-base text-slate-600 leading-relaxed">{p.excerpt}</p>
            )}

            {p.coverImage?.url && (
              <img
                src={resolveAssetUrl(p.coverImage.url)}
                alt={p.coverImage.alt || p.title}
                className="w-full max-h-80 object-cover rounded-xl border border-slate-200"
              />
            )}

            <div className="sk-preview-prose" dangerouslySetInnerHTML={{ __html: p.content || "" }} />

            {Array.isArray(p.relatedProducts) && p.relatedProducts.length > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-extrabold text-[#1e3a8a] uppercase">Explore Related SolarKits Solutions</div>
                <div className="flex flex-wrap gap-2">
                  {p.relatedProducts.map((rp, idx) => (
                    <a
                      key={idx}
                      href={rp.url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 rounded-full bg-[#263880] text-white text-xs font-bold hover:bg-[#1e2d66]"
                    >
                      {rp.label || "View Product"} →
                    </a>
                  ))}
                </div>
              </div>
            )}

            {Array.isArray(p.faqs) && p.faqs.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <h2 className="text-lg font-bold text-slate-900">Frequently Asked Questions</h2>
                {p.faqs.map((f, idx) => (
                  <details key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <summary className="text-sm font-bold text-slate-900 cursor-pointer">{f.question}</summary>
                    <p className="text-xs text-slate-600 mt-2 leading-relaxed">{f.answer}</p>
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (mode === "editor") {
    return (
      <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMode("list")}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Blogs
            </button>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {form._id ? "Edit SEO Blog Post" : "Write New SEO Blog Post"}
              </h1>
              <p className="text-xs text-slate-500">
                URL: <span className="font-mono text-[#263880]">{SITE_BASE}/blog/{form.slug || "your-post-slug"}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPreviewData(form);
                setPreviewOpen(true);
              }}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-4 h-4" /> Preview
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave("draft")}
              className="h-9 px-4 rounded-lg border border-[#263880] bg-white text-xs font-semibold text-[#263880] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={saving || checklist.blockers.length > 0}
              onClick={() => handleSave("published")}
              title={checklist.blockers[0] || "Publish live to solarkits.in/blog"}
              className="h-9 px-4 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] disabled:opacity-45 cursor-pointer"
            >
              {saving ? "Saving..." : "Publish Now"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-medium text-rose-700">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* Left 2 cols: Editor */}
          <div className="xl:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">Article H1 Title *</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="e.g., On-Grid vs Off-Grid Solar Kits for Indian EPC Projects"
                  className="mt-1 w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">URL Slug *</label>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugLocked(true);
                      setForm((prev) => ({ ...prev, slug: slugify(e.target.value) }));
                    }}
                    placeholder="on-grid-vs-off-grid-solar-kits"
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Primary Target Keyword</label>
                  <input
                    type="text"
                    value={form.primaryKeyword}
                    onChange={(e) => setForm((prev) => ({ ...prev, primaryKeyword: e.target.value }))}
                    placeholder="e.g., pre-engineered solar kits"
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Author Name</label>
                  <input
                    type="text"
                    value={form.authorName}
                    onChange={(e) => setForm((prev) => ({ ...prev, authorName: e.target.value }))}
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Short Excerpt (Shown on Home Slider &amp; Blog Listing)</label>
                <textarea
                  rows={2}
                  value={form.excerpt}
                  onChange={(e) => setForm((prev) => ({ ...prev, excerpt: e.target.value }))}
                  placeholder="2-line summary for readers and slider cards..."
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                />
              </div>
            </div>

            {/* Cover Image + Mandatory Alt Text */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800">Cover Image &amp; Mandatory Alt Text</h3>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setCoverSourceMode("upload")}
                    className={`px-3 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                      coverSourceMode === "upload" ? "bg-[#263880] text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Upload Image
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoverSourceMode("url")}
                    className={`px-3 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                      coverSourceMode === "url" ? "bg-[#263880] text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Image URL
                  </button>
                </div>
              </div>

              <input ref={coverInputRef} type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />

              {coverSourceMode === "upload" ? (
                form.coverImage.url ? (
                  <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
                    <img
                      src={resolveAssetUrl(form.coverImage.url)}
                      alt={form.coverImage.alt || "Cover preview"}
                      className="h-28 w-48 rounded-lg border border-slate-200 object-cover bg-white"
                    />
                    <div className="flex flex-col gap-2">
                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Cover image uploaded
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={uploadingCover}
                          onClick={() => coverInputRef.current?.click()}
                          className="h-8 px-3 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingCover ? "Uploading..." : "Replace Image"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, coverImage: { ...prev.coverImage, url: "" } }))}
                          className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setCoverDragOver(true);
                    }}
                    onDragLeave={() => setCoverDragOver(false)}
                    onDrop={handleCoverDrop}
                    onClick={() => !uploadingCover && coverInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                      coverDragOver
                        ? "border-[#263880] bg-blue-50/70"
                        : "border-slate-300 hover:border-[#263880] bg-slate-50/70"
                    }`}
                  >
                    <Upload className="w-6 h-6 text-[#263880] mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-800">
                      {uploadingCover ? "Uploading cover image..." : "Click to upload or drag & drop cover image"}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      JPG, PNG, WEBP (Recommended 1200×630)
                    </p>
                  </div>
                )
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <label className="text-xs font-semibold text-slate-700">Cover Image URL *</label>
                    <div className="flex gap-2 mt-1">
                      <input
                        type="url"
                        value={form.coverImage.url}
                        onChange={(e) => setForm((prev) => ({ ...prev, coverImage: { ...prev.coverImage, url: e.target.value } }))}
                        placeholder="https://res.cloudinary.com/..."
                        className="flex-1 h-9 rounded-lg border border-slate-300 px-3 text-xs"
                      />
                      {form.coverImage.url && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, coverImage: { ...prev.coverImage, url: "" } }))}
                          className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  {form.coverImage.url && (
                    <img
                      src={resolveAssetUrl(form.coverImage.url)}
                      alt={form.coverImage.alt || "Cover preview"}
                      className="h-28 w-auto rounded-lg border border-slate-200 object-cover"
                    />
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Image Alt Text * <span className="text-rose-600">(Required to Publish)</span>
                </label>
                <input
                  type="text"
                  value={form.coverImage.alt}
                  onChange={(e) => setForm((prev) => ({ ...prev, coverImage: { ...prev.coverImage, alt: e.target.value } }))}
                  placeholder="e.g., Commercial 10kW On-Grid Solar Kit installation by EPC"
                  className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
            </div>

            {/* Article HTML Content Editor */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800">Article Body (Sanitized HTML)</h3>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button type="button" onClick={() => insertAtCursor("\n<h2>Section Heading</h2>\n")} className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 font-semibold cursor-pointer">H2</button>
                  <button type="button" onClick={() => insertAtCursor("\n<h3>Subheading</h3>\n")} className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 font-semibold cursor-pointer">H3</button>
                  <button type="button" onClick={() => insertAtCursor("<strong>bold text</strong>")} className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 font-bold cursor-pointer">B</button>
                  <button type="button" onClick={() => insertAtCursor("\n<ul>\n  <li>Point 1</li>\n  <li>Point 2</li>\n</ul>\n")} className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer">List</button>
                  <button type="button" onClick={() => insertAtCursor('<a href="https://store.solarkits.in/shop">Buy Solar Kits Online</a>')} className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-[#263880] font-semibold inline-flex items-center gap-1 cursor-pointer">
                    <Link2 className="w-3 h-3" /> Store Link
                  </button>
                  <button type="button" onClick={() => insertAtCursor('<a href="https://solarkits.in/industries">Solar Industries</a>')} className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-[#263880] font-semibold inline-flex items-center gap-1 cursor-pointer">
                    <Link2 className="w-3 h-3" /> Industries Link
                  </button>
                  <input ref={inlineImgInputRef} type="file" accept="image/*" onChange={handleInlineImageUpload} className="hidden" />
                  <button
                    type="button"
                    disabled={uploadingInline}
                    onClick={() => inlineImgInputRef.current?.click()}
                    className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" /> {uploadingInline ? "..." : "Image"}
                  </button>
                </div>
              </div>
              <textarea
                ref={contentRef}
                rows={14}
                value={form.content}
                onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 p-3 text-xs font-mono leading-relaxed"
              />
            </div>

            {/* SEO Meta, FAQs & Product Links */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
              <h3 className="text-sm font-bold text-slate-800">SEO Metadata, FAQs &amp; Product Links</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    SEO Meta Title ({checklist.titleLen}/60 chars)
                  </label>
                  <input
                    type="text"
                    value={form.metaTitle}
                    onChange={(e) => setForm((prev) => ({ ...prev, metaTitle: e.target.value }))}
                    placeholder="Ideal: 50–60 chars (defaults to H1 title)"
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Tags (comma separated)</label>
                  <input
                    type="text"
                    value={form.tags}
                    onChange={(e) => setForm((prev) => ({ ...prev, tags: e.target.value }))}
                    placeholder="on-grid, epc, pm surya ghar"
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Meta Description ({checklist.descLen}/160 chars)
                </label>
                <textarea
                  rows={2}
                  value={form.metaDescription}
                  onChange={(e) => setForm((prev) => ({ ...prev, metaDescription: e.target.value }))}
                  placeholder="Ideal: 150–160 characters summarizing value for searchers..."
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                />
              </div>

              {/* FAQs */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Article FAQs (Generates FAQPage Schema)</span>
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, faqs: [...prev.faqs, { question: "", answer: "" }] }))}
                    className="text-xs font-semibold text-[#263880] hover:underline cursor-pointer"
                  >
                    + Add FAQ
                  </button>
                </div>
                {form.faqs.map((f, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start bg-slate-50 p-2.5 rounded-lg">
                    <input
                      type="text"
                      placeholder="Question"
                      value={f.question}
                      onChange={(e) => {
                        const next = [...form.faqs];
                        next[idx] = { ...next[idx], question: e.target.value };
                        setForm((prev) => ({ ...prev, faqs: next }));
                      }}
                      className="md:col-span-5 h-8 rounded border border-slate-300 px-2 text-xs bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Answer"
                      value={f.answer}
                      onChange={(e) => {
                        const next = [...form.faqs];
                        next[idx] = { ...next[idx], answer: e.target.value };
                        setForm((prev) => ({ ...prev, faqs: next }));
                      }}
                      className="md:col-span-6 h-8 rounded border border-slate-300 px-2 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, faqs: prev.faqs.filter((_, i) => i !== idx) }))}
                      className="md:col-span-1 h-8 text-rose-600 text-xs font-bold cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              {/* Related Product CTAs */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Related SolarKits Store Links</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        relatedProducts: [
                          ...prev.relatedProducts,
                          { label: "Shop On-Grid Solar Kits", url: "https://store.solarkits.in/shop" },
                        ],
                      }))
                    }
                    className="text-xs font-semibold text-[#263880] hover:underline cursor-pointer"
                  >
                    + Add Product CTA
                  </button>
                </div>
                {form.relatedProducts.map((p, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-lg">
                    <input
                      type="text"
                      placeholder="CTA Label"
                      value={p.label}
                      onChange={(e) => {
                        const next = [...form.relatedProducts];
                        next[idx] = { ...next[idx], label: e.target.value };
                        setForm((prev) => ({ ...prev, relatedProducts: next }));
                      }}
                      className="md:col-span-5 h-8 rounded border border-slate-300 px-2 text-xs bg-white"
                    />
                    <input
                      type="text"
                      placeholder="https://store.solarkits.in/shop"
                      value={p.url}
                      onChange={(e) => {
                        const next = [...form.relatedProducts];
                        next[idx] = { ...next[idx], url: e.target.value };
                        setForm((prev) => ({ ...prev, relatedProducts: next }));
                      }}
                      className="md:col-span-6 h-8 rounded border border-slate-300 px-2 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          relatedProducts: prev.relatedProducts.filter((_, i) => i !== idx),
                        }))
                      }
                      className="md:col-span-1 h-8 text-rose-600 text-xs font-bold cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Sidebar: Live SEO Checklist & Google Snippet Preview */}
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <h3 className="text-sm font-bold text-slate-800">Google Search Preview</h3>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="text-[11px] text-emerald-700 truncate">
                  {SITE_BASE} › blog › {form.slug || "post-slug"}
                </div>
                <div className="text-sm font-semibold text-blue-700 leading-snug line-clamp-2">
                  {checklist.effectiveTitle || "Your SEO Blog Title Appears Here"}
                </div>
                <div className="text-xs text-slate-600 line-clamp-2">
                  {form.metaDescription || form.excerpt || "Write a compelling 150–160 char meta description..."}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">Live SEO Readiness</h3>
                <span className="text-xs font-semibold text-slate-500">
                  {checklist.words} words • {checklist.readMins}m read
                </span>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  {
                    ok: checklist.hasCoverUrl && checklist.hasCoverAlt,
                    blocking: true,
                    text: checklist.hasCoverUrl
                      ? checklist.hasCoverAlt
                        ? "Cover image & alt text ready"
                        : "Cover image alt text missing (Publish blocked)"
                      : "Cover image required to publish",
                  },
                  {
                    ok: !checklist.missingBodyAlt,
                    blocking: true,
                    text: checklist.missingBodyAlt
                      ? "Body image missing alt attribute (Publish blocked)"
                      : "All article images have alt text",
                  },
                  {
                    ok: checklist.titleLen >= 50 && checklist.titleLen <= 60,
                    text: `SEO Title: ${checklist.titleLen} chars (target 50–60)`,
                  },
                  {
                    ok: checklist.descLen >= 150 && checklist.descLen <= 160,
                    text: `Meta Description: ${checklist.descLen} chars (target 150–160)`,
                  },
                  {
                    ok: checklist.kwInTitle && checklist.kwInFirstPara,
                    text: form.primaryKeyword
                      ? checklist.kwInTitle && checklist.kwInFirstPara
                        ? "Primary keyword in Title & 1st paragraph"
                        : "Add primary keyword in Title & 1st paragraph"
                      : "Set a Primary Keyword for targeting check",
                  },
                  {
                    ok: checklist.internalLinks >= 2,
                    text: `Internal links: ${checklist.internalLinks}/2+ (solarkits.in / store)`,
                  },
                ].map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    {item.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : item.blocking ? (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    )}
                    <span className={item.ok ? "text-slate-700" : item.blocking ? "text-rose-700 font-semibold" : "text-amber-700"}>
                      {item.text}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Schedule Publish Option */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Clock className="w-4 h-4 text-[#263880]" /> Schedule Auto-Publish (Optional)
              </div>
              <input
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm((prev) => ({ ...prev, scheduledAt: e.target.value }))}
                className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
              />
              <button
                type="button"
                disabled={saving || checklist.blockers.length > 0 || !form.scheduledAt}
                onClick={() => handleSave("scheduled")}
                className="w-full h-8 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-xs font-bold hover:bg-amber-100 disabled:opacity-45 cursor-pointer"
              >
                Schedule Publish
              </button>
            </div>
          </div>
        </div>

        {/* Live Article Preview Modal */}
        {renderPreviewModal()}
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 bg-slate-50 min-h-screen">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">SEO Blogs &amp; Content Publishing</h1>
          <p className="text-sm text-slate-600">
            Write SEO-ready solar guides published directly to <span className="font-mono font-medium">solarkits.in/blog</span> &amp; <span className="font-mono font-medium">blog-sitemap.xml</span>
          </p>
        </div>
        <button
          type="button"
          onClick={openNewEditor}
          className="h-9 px-4 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Write New Blog
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Total Posts", val: counts.total },
          { label: "Published Live", val: counts.published },
          { label: "Drafts", val: counts.draft },
          { label: "Scheduled", val: counts.scheduled },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-xl border border-slate-200 p-3.5">
            <p className="text-xs text-slate-500 font-medium">{c.label}</p>
            <p className="text-xl font-bold text-slate-900 mt-0.5">{c.val}</p>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, slug, or keyword..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs"
          />
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
          {["all", "published", "draft", "scheduled"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-md capitalize font-semibold cursor-pointer ${
                statusFilter === st ? "bg-[#263880] text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
              <th className="py-3 px-4">Article</th>
              <th className="py-3 px-3">Category</th>
              <th className="py-3 px-3">Keyword</th>
              <th className="py-3 px-3">Stats</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">Loading blogs...</td>
              </tr>
            ) : blogs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  No blog posts yet. Click &quot;Write New Blog&quot; to publish your first article.
                </td>
              </tr>
            ) : (
              blogs.map((b) => (
                <tr key={b._id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      {b.coverImage?.url ? (
                        <img src={resolveAssetUrl(b.coverImage.url)} alt={b.coverImage.alt || b.title} className="w-12 h-8 rounded object-cover border border-slate-200 shrink-0" />
                      ) : (
                        <div className="w-12 h-8 rounded bg-slate-100 border border-slate-200 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate max-w-[300px]">{b.title}</div>
                        <div className="text-[11px] font-mono text-slate-500 truncate max-w-[300px]">/blog/{b.slug}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-700">{b.category}</td>
                  <td className="py-3 px-3 text-slate-600">{b.primaryKeyword || "—"}</td>
                  <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                    {b.wordCount || 0}w • {b.internalLinksCount || 0} links
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                        b.status === "published"
                          ? "bg-emerald-100 text-emerald-800"
                          : b.status === "scheduled"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openRowPreview(b._id)}
                        title="Preview article"
                        className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-[#263880] hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {b.status === "published" && (
                        <a
                          href={`${LIVE_BLOG_ORIGIN}/blog/${b.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open rendered SSR article"
                          className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-[#263880]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditEditor(b._id)}
                        className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b)}
                        className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {renderPreviewModal()}
    </div>
  );
}
