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
  FolderPlus,
  X,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from "lucide-react";
import {
  getSeoBlogs,
  getSeoBlogById,
  createSeoBlog,
  updateSeoBlog,
  deleteSeoBlog,
  uploadSeoBlogImage,
  getSeoBlogCategories,
  createSeoBlogCategory,
  updateSeoBlogCategory,
  reorderSeoBlogCategories,
  deleteSeoBlogCategory,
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
const DEFAULT_CATEGORY_NAMES = [
  "Solar Guides",
  "PM Surya Ghar",
  "EPC Procurement",
  "Government Tenders",
  "Product Deep Dives",
  "Case Studies",
];

const CATEGORY_COLORS = {
  blue: {
    label: "Blue",
    swatch: "bg-blue-600",
    pill: "bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100",
    active: "bg-[#263880] text-white border-[#263880]",
    badge: "bg-blue-600 text-white",
    count: "bg-blue-200/80 text-blue-900",
  },
  rose: {
    label: "Red (Hot)",
    swatch: "bg-rose-600",
    pill: "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100",
    active: "bg-rose-600 text-white border-rose-600",
    badge: "bg-rose-600 text-white",
    count: "bg-rose-200/80 text-rose-900",
  },
  amber: {
    label: "Amber (Imp)",
    swatch: "bg-amber-500",
    pill: "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100",
    active: "bg-amber-600 text-white border-amber-600",
    badge: "bg-amber-500 text-white",
    count: "bg-amber-200/80 text-amber-900",
  },
  orange: {
    label: "Orange",
    swatch: "bg-orange-500",
    pill: "bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100",
    active: "bg-orange-600 text-white border-orange-600",
    badge: "bg-orange-600 text-white",
    count: "bg-orange-200/80 text-orange-900",
  },
  emerald: {
    label: "Green",
    swatch: "bg-emerald-600",
    pill: "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100",
    active: "bg-emerald-600 text-white border-emerald-600",
    badge: "bg-emerald-600 text-white",
    count: "bg-emerald-200/80 text-emerald-900",
  },
  violet: {
    label: "Purple",
    swatch: "bg-violet-600",
    pill: "bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100",
    active: "bg-violet-600 text-white border-violet-600",
    badge: "bg-violet-600 text-white",
    count: "bg-violet-200/80 text-violet-900",
  },
  cyan: {
    label: "Teal",
    swatch: "bg-cyan-600",
    pill: "bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100",
    active: "bg-cyan-600 text-white border-cyan-600",
    badge: "bg-cyan-600 text-white",
    count: "bg-cyan-200/80 text-cyan-900",
  },
  slate: {
    label: "Slate",
    swatch: "bg-slate-600",
    pill: "bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200",
    active: "bg-slate-700 text-white border-slate-700",
    badge: "bg-slate-700 text-white",
    count: "bg-slate-200 text-slate-800",
  },
};

const BADGE_PRESETS = ["", "Hot", "Important", "Trending", "New", "Featured"];

function getCategoryTheme(colorKey = "blue") {
  return CATEGORY_COLORS[String(colorKey || "blue").toLowerCase()] || CATEGORY_COLORS.blue;
}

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
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [showAddCategoryBar, setShowAddCategoryBar] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("blue");
  const [newCategoryBadge, setNewCategoryBadge] = useState("");
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderDraft, setReorderDraft] = useState([]);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryFeedback, setCategoryFeedback] = useState(null);
  const [showEditorNewCategory, setShowEditorNewCategory] = useState(false);
  const [editorNewCategoryName, setEditorNewCategoryName] = useState("");
  const [editorNewCategoryColor, setEditorNewCategoryColor] = useState("blue");
  const [editorNewCategoryBadge, setEditorNewCategoryBadge] = useState("");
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

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const res = await getSeoBlogCategories();
      const list = res?.data?.categories || [];
      setCategories(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error("Failed loading blog categories:", err);
      setCategories(
        DEFAULT_CATEGORY_NAMES.map((name) => ({ _id: name, name, isDefault: true, postCount: 0 }))
      );
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  const loadBlogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSeoBlogs({ status: statusFilter, category: categoryFilter, search });
      setBlogs(res.data?.items || []);
    } catch (err) {
      console.error("Failed loading blogs:", err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, search]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadBlogs();
  }, [loadBlogs]);

  const categoryNames = useMemo(() => {
    const names = categories.map((c) => c.name).filter(Boolean);
    const base = names.length > 0 ? names : DEFAULT_CATEGORY_NAMES;
    if (form.category && !base.some((n) => n.toLowerCase() === String(form.category).trim().toLowerCase())) {
      return [...base, form.category];
    }
    return base;
  }, [categories, form.category]);

  const checklist = useMemo(() => analyzeSeoChecklist(form), [form]);

  const openNewEditor = (presetCategory = null) => {
    const chosenCat =
      (typeof presetCategory === "string" && presetCategory.trim()) ||
      (categoryFilter !== "all" ? categoryFilter : categoryNames[0] || "Solar Guides");
    setForm({ ...EMPTY_FORM, category: chosenCat });
    setSlugLocked(false);
    setCoverSourceMode("upload");
    setShowEditorNewCategory(false);
    setEditorNewCategoryName("");
    setErrorMsg("");
    setMode("editor");
  };

  const handleCreateCategory = async ({
    name,
    color = "blue",
    badgeLabel = "",
    selectInFilter = false,
    selectInEditor = false,
  }) => {
    const clean = String(name || "").trim();
    if (!clean) return;
    setCategorySaving(true);
    setCategoryFeedback(null);
    try {
      const res = editingCategoryId && selectInFilter
        ? await updateSeoBlogCategory(editingCategoryId, { name: clean, color, badgeLabel })
        : await createSeoBlogCategory({ name: clean, color, badgeLabel });
      const createdCat = res?.data?.category;
      const alreadyExists = Boolean(res?.data?.alreadyExists);
      await loadCategories();
      if (editingCategoryId && selectInFilter) {
        await loadBlogs();
      }
      const finalName = createdCat?.name || clean;
      if (selectInFilter) {
        setCategoryFilter(finalName);
        setEditingCategoryId(null);
        setNewCategoryName("");
        setNewCategoryColor("blue");
        setNewCategoryBadge("");
        setShowAddCategoryBar(false);
      }
      if (selectInEditor) {
        setForm((prev) => ({ ...prev, category: finalName }));
        setEditorNewCategoryName("");
        setEditorNewCategoryColor("blue");
        setEditorNewCategoryBadge("");
        setShowEditorNewCategory(false);
      }
      setCategoryFeedback({
        type: "success",
        text: editingCategoryId && selectInFilter
          ? `Category "${finalName}" updated successfully!`
          : alreadyExists
            ? `"${finalName}" already exists — selected!`
            : `Category "${finalName}" added successfully!`,
      });
    } catch (err) {
      setCategoryFeedback({
        type: "error",
        text: err?.response?.data?.message || "Failed to save category",
      });
    } finally {
      setCategorySaving(false);
    }
  };

  const openCategoryFormForAdd = () => {
    setEditingCategoryId(null);
    setNewCategoryName("");
    setNewCategoryColor("blue");
    setNewCategoryBadge("");
    setCategoryFeedback(null);
    setShowAddCategoryBar((v) => !v);
  };

  const openCategoryFormForEdit = (cat) => {
    if (!cat?._id) return;
    setEditingCategoryId(cat._id);
    setNewCategoryName(cat.name || "");
    setNewCategoryColor(cat.color || "blue");
    setNewCategoryBadge(cat.badgeLabel || "");
    setCategoryFeedback(null);
    setReorderMode(false);
    setShowAddCategoryBar(true);
  };

  const handleToggleReorder = () => {
    if (!reorderMode) {
      setReorderDraft([...categories]);
      setShowAddCategoryBar(false);
      setCategoryFeedback(null);
      setReorderMode(true);
    } else {
      setReorderMode(false);
    }
  };

  const moveReorderItem = (idx, dir) => {
    setReorderDraft((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSaveCategoryOrder = async () => {
    const orderedIds = reorderDraft.map((c) => c._id).filter(Boolean);
    if (orderedIds.length === 0) return;
    setCategorySaving(true);
    setCategoryFeedback(null);
    try {
      await reorderSeoBlogCategories(orderedIds);
      await loadCategories();
      setReorderMode(false);
      setCategoryFeedback({ type: "success", text: "Category display order saved!" });
    } catch (err) {
      setCategoryFeedback({
        type: "error",
        text: err?.response?.data?.message || "Failed to save category order",
      });
    } finally {
      setCategorySaving(false);
    }
  };

  const handleDeleteCategory = async (cat) => {
    if (!cat?._id) return;
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    setCategoryFeedback(null);
    try {
      await deleteSeoBlogCategory(cat._id);
      if (categoryFilter === cat.name) setCategoryFilter("all");
      await loadCategories();
      setCategoryFeedback({ type: "success", text: `Category "${cat.name}" deleted.` });
    } catch (err) {
      setCategoryFeedback({
        type: "error",
        text: err?.response?.data?.message || "Failed to delete category",
      });
    }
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
      await Promise.all([loadBlogs(), loadCategories()]);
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
      await Promise.all([loadBlogs(), loadCategories()]);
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
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">Category</label>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEditorNewCategory((v) => !v);
                        setCategoryFeedback(null);
                      }}
                      className="text-[11px] font-bold text-[#263880] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FolderPlus className="w-3 h-3" /> {showEditorNewCategory ? "Cancel" : "+ New Category"}
                    </button>
                  </div>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="mt-1 w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
                  >
                    {categoryNames.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  {showEditorNewCategory && (
                    <div className="mt-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editorNewCategoryName}
                          onChange={(e) => setEditorNewCategoryName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleCreateCategory({
                                name: editorNewCategoryName,
                                color: editorNewCategoryColor,
                                badgeLabel: editorNewCategoryBadge,
                                selectInEditor: true,
                              });
                            }
                          }}
                          placeholder="Enter new category name..."
                          className="flex-1 h-8 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
                        />
                        <button
                          type="button"
                          disabled={categorySaving || !editorNewCategoryName.trim()}
                          onClick={() =>
                            handleCreateCategory({
                              name: editorNewCategoryName,
                              color: editorNewCategoryColor,
                              badgeLabel: editorNewCategoryBadge,
                              selectInEditor: true,
                            })
                          }
                          className="h-8 px-3 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {categorySaving ? "..." : "Add & Use"}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-slate-600">Color:</span>
                        <div className="flex items-center gap-1">
                          {Object.entries(CATEGORY_COLORS).map(([key, cfg]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setEditorNewCategoryColor(key)}
                              title={cfg.label}
                              className={`w-5 h-5 rounded-full ${cfg.swatch} cursor-pointer transition ${
                                editorNewCategoryColor === key ? "ring-2 ring-offset-1 ring-slate-900 scale-110" : "opacity-75 hover:opacity-100"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-semibold text-slate-600 ml-2">Tag:</span>
                        <select
                          value={editorNewCategoryBadge}
                          onChange={(e) => setEditorNewCategoryBadge(e.target.value)}
                          className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px]"
                        >
                          {BADGE_PRESETS.map((bp) => (
                            <option key={bp || "none"} value={bp}>{bp ? bp : "No Tag"}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {categoryFeedback && (
                    <p className={`text-[11px] mt-1 font-semibold ${categoryFeedback.type === "error" ? "text-rose-600" : "text-emerald-700"}`}>
                      {categoryFeedback.text}
                    </p>
                  )}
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCategoryFormForAdd}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4 text-[#263880]" /> Add Category
          </button>
          <button
            type="button"
            onClick={() => openNewEditor()}
            className="h-9 px-4 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />{" "}
            {categoryFilter !== "all" ? `Write Blog in ${categoryFilter}` : "Write New Blog"}
          </button>
        </div>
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

      {/* Dynamic Category Filter, Color/Tag & Ordering Manager */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
            <span>Blog Categories ({categories.length})</span>
            {categoriesLoading && <span className="text-[11px] font-normal text-slate-400">Syncing...</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {categoryFilter !== "all" && !reorderMode && (
              <button
                type="button"
                onClick={() => openNewEditor(categoryFilter)}
                className="h-7 px-3 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Blog to &quot;{categoryFilter}&quot;
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleReorder}
              className={`h-7 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                reorderMode
                  ? "bg-amber-50 border-amber-300 text-amber-800"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" /> {reorderMode ? "Cancel Reorder" : "Arrange Order"}
            </button>
          </div>
        </div>

        {showAddCategoryBar && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                {editingCategoryId ? "Edit Category Color, Highlight Tag & Name" : "Create New Blog Category"}
              </span>
              {newCategoryName.trim() && (() => {
                const previewTheme = getCategoryTheme(newCategoryColor);
                return (
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${previewTheme.pill}`}>
                    <span>{newCategoryName.trim()}</span>
                    {newCategoryBadge.trim() && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-extrabold uppercase ${previewTheme.badge}`}>
                        {newCategoryBadge.trim()}
                      </span>
                    )}
                  </span>
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleCreateCategory({
                      name: newCategoryName,
                      color: newCategoryColor,
                      badgeLabel: newCategoryBadge,
                      selectInFilter: true,
                    });
                  }
                }}
                placeholder="Category name (e.g. Commercial Rooftops, Inverter Guides)..."
                className="flex-1 min-w-[220px] h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs"
              />
              <button
                type="button"
                disabled={categorySaving || !newCategoryName.trim()}
                onClick={() =>
                  handleCreateCategory({
                    name: newCategoryName,
                    color: newCategoryColor,
                    badgeLabel: newCategoryBadge,
                    selectInFilter: true,
                  })
                }
                className="h-8 px-3.5 rounded-lg bg-[#263880] text-white text-xs font-semibold hover:bg-[#1e2d66] disabled:opacity-50 cursor-pointer"
              >
                {categorySaving ? "Saving..." : editingCategoryId ? "Update Category" : "Save Category"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddCategoryBar(false);
                  setEditingCategoryId(null);
                }}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-slate-600">Color:</span>
                {Object.entries(CATEGORY_COLORS).map(([key, cfg]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setNewCategoryColor(key)}
                    title={cfg.label}
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                      newCategoryColor === key
                        ? "border-slate-900 bg-white shadow-xs text-slate-900"
                        : "border-slate-200 bg-white/70 text-slate-600 hover:bg-white"
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${cfg.swatch}`} />
                    <span>{cfg.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-slate-600">Highlight Tag:</span>
                {BADGE_PRESETS.map((bp) => (
                  <button
                    key={bp || "none"}
                    type="button"
                    onClick={() => setNewCategoryBadge(bp)}
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold cursor-pointer ${
                      newCategoryBadge === bp
                        ? "bg-[#263880] text-white border-[#263880]"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {bp || "None"}
                  </button>
                ))}
                <input
                  type="text"
                  maxLength={20}
                  value={newCategoryBadge}
                  onChange={(e) => setNewCategoryBadge(e.target.value)}
                  placeholder="Custom tag..."
                  className="w-24 h-6 px-2 rounded border border-slate-300 bg-white text-[11px]"
                />
              </div>
            </div>
          </div>
        )}

        {categoryFeedback && (
          <div
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              categoryFeedback.type === "error"
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
            }`}
          >
            {categoryFeedback.text}
          </div>
        )}

        {reorderMode ? (
          <div className="space-y-2 p-3 rounded-xl bg-amber-50/50 border border-amber-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-900">
                Set Category Display Sequence (applies to Admin Portal &amp; Public Blog)
              </span>
              <button
                type="button"
                disabled={categorySaving}
                onClick={handleSaveCategoryOrder}
                className="h-8 px-4 rounded-lg bg-[#263880] text-white text-xs font-bold hover:bg-[#1e2d66] disabled:opacity-50 cursor-pointer"
              >
                {categorySaving ? "Saving Order..." : "Save Order"}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {reorderDraft.map((cat, idx) => {
                const theme = getCategoryTheme(cat.color);
                return (
                  <div
                    key={cat._id || cat.name}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.swatch}`} />
                      <span className="font-semibold text-slate-800 truncate">{cat.name}</span>
                      {cat.badgeLabel && (
                        <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold uppercase shrink-0 ${theme.badge}`}>
                          {cat.badgeLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveReorderItem(idx, -1)}
                        title="Move Up"
                        className="p-1 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === reorderDraft.length - 1}
                        onClick={() => moveReorderItem(idx, 1)}
                        title="Move Down"
                        className="p-1 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                categoryFilter === "all"
                  ? "bg-[#263880] text-white border-[#263880]"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
              }`}
            >
              All Categories
            </button>

            {categories.map((cat) => {
              const active = categoryFilter === cat.name;
              const theme = getCategoryTheme(cat.color);
              return (
                <div
                  key={cat._id || cat.name}
                  className={`inline-flex items-center rounded-full border text-xs transition ${
                    active ? theme.active : theme.pill
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setCategoryFilter(cat.name)}
                    className="px-3 py-1 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{cat.name}</span>
                    {cat.badgeLabel && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9px] font-extrabold uppercase ${
                          active ? "bg-white/25 text-white" : theme.badge
                        }`}
                      >
                        {cat.badgeLabel}
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        active ? "bg-white/20 text-white" : theme.count
                      }`}
                    >
                      {cat.postCount ?? 0}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewEditor(cat.name)}
                    title={`Write new blog in ${cat.name}`}
                    className={`px-1 py-1 cursor-pointer ${active ? "text-white/90 hover:text-white" : "opacity-80 hover:opacity-100"}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  {cat._id && (
                    <button
                      type="button"
                      onClick={() => openCategoryFormForEdit(cat)}
                      title={`Edit color/tag/name for "${cat.name}"`}
                      className={`pr-2 pl-0.5 py-1 cursor-pointer ${active ? "text-white/90 hover:text-white" : "opacity-75 hover:opacity-100"}`}
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                  )}
                  {!cat.isDefault && (cat.postCount ?? 0) === 0 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat)}
                      title={`Delete empty category "${cat.name}"`}
                      className={`pr-2 py-1 cursor-pointer ${
                        active ? "text-rose-200 hover:text-white" : "text-rose-600 hover:text-rose-800"
                      }`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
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
                  <td className="py-3 px-3">
                    {(() => {
                      const matchedCat = categories.find(
                        (c) => String(c.name || "").trim().toLowerCase() === String(b.category || "").trim().toLowerCase()
                      );
                      const theme = getCategoryTheme(matchedCat?.color);
                      return (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${theme.pill}`}>
                          <span>{b.category}</span>
                          {matchedCat?.badgeLabel && (
                            <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-extrabold uppercase ${theme.badge}`}>
                              {matchedCat.badgeLabel}
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </td>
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
