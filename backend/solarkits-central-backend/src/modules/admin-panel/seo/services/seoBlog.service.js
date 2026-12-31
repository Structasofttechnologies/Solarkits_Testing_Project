const NodeCache = require('node-cache');
const { SeoBlogPost, SeoBlogCategory, SeoPage, SeoWebsite } = require('../models');
const {
  slugifyTitle,
  computeBlogSeoAudit,
} = require('../utils/blogSanitizer.util');

const blogCache = new NodeCache({ stdTTL: 60, checkperiod: 120 });

const DEFAULT_BLOG_CATEGORIES = [
  'Solar Guides',
  'PM Surya Ghar',
  'EPC Procurement',
  'Government Tenders',
  'Product Deep Dives',
  'Case Studies',
];

const SITE_BASE_URL = (process.env.MAIN_SITE_URL || 'https://solarkits.in').replace(/\/+$/, '');

function invalidateBlogCache() {
  blogCache.flushAll();
}

function escapeRegex(s = '') {
  return String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ALLOWED_CATEGORY_COLORS = new Set([
  'blue',
  'rose',
  'amber',
  'orange',
  'emerald',
  'violet',
  'cyan',
  'slate',
]);

function normalizeCategoryColor(c) {
  const clean = String(c || '').trim().toLowerCase();
  if (ALLOWED_CATEGORY_COLORS.has(clean)) return clean;
  if (/^#[0-9a-f]{3,6}$/i.test(clean)) return clean;
  return 'blue';
}

async function ensureCategoryRecord(
  name,
  { isDefault = false, sortOrder = 100, description = '', color = 'blue', badgeLabel = '', userId = null } = {}
) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const slug = slugifyTitle(cleanName);
  if (!slug) return null;

  const existing = await SeoBlogCategory.findOne({
    $or: [{ slug }, { name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, 'i') } }],
  });
  if (existing) {
    if (!existing.isActive) {
      existing.isActive = true;
      await existing.save();
    }
    return { category: existing.toObject(), alreadyExists: true };
  }

  const created = await SeoBlogCategory.create({
    name: cleanName,
    slug,
    description: String(description || '').trim(),
    color: normalizeCategoryColor(color),
    badgeLabel: String(badgeLabel || '').trim().slice(0, 24),
    isDefault: Boolean(isDefault),
    isActive: true,
    sortOrder,
    createdBy: userId || null,
  });
  return { category: created.toObject(), alreadyExists: false };
}

async function ensureBlogCategoriesSynced() {
  const existingCount = await SeoBlogCategory.countDocuments({});
  if (existingCount === 0) {
    for (let i = 0; i < DEFAULT_BLOG_CATEGORIES.length; i += 1) {
      await ensureCategoryRecord(DEFAULT_BLOG_CATEGORIES[i], { isDefault: true, sortOrder: i + 1 }).catch(() => {});
    }
  }
  const postCategories = await SeoBlogPost.distinct('category');
  for (const cat of postCategories) {
    if (cat && String(cat).trim()) {
      await ensureCategoryRecord(cat, {
        isDefault: DEFAULT_BLOG_CATEGORIES.some((d) => d.toLowerCase() === String(cat).trim().toLowerCase()),
        sortOrder: 50,
      }).catch(() => {});
    }
  }
}

async function listBlogCategories() {
  await ensureBlogCategoriesSynced();
  const [cats, countsAgg] = await Promise.all([
    SeoBlogCategory.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    SeoBlogPost.aggregate([
      {
        $group: {
          _id: '$category',
          postCount: { $sum: 1 },
          publishedCount: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const countMap = new Map();
  countsAgg.forEach((row) => {
    const k = String(row._id || '').trim().toLowerCase();
    if (k) {
      countMap.set(k, {
        postCount: row.postCount || 0,
        publishedCount: row.publishedCount || 0,
      });
    }
  });

  return cats.map((c) => {
    const stats = countMap.get(String(c.name || '').trim().toLowerCase()) || { postCount: 0, publishedCount: 0 };
    return {
      ...c,
      postCount: stats.postCount,
      publishedCount: stats.publishedCount,
    };
  });
}

async function createBlogCategory(payload = {}, userId = null) {
  const cleanName = String(payload.name || '').trim();
  if (!cleanName) throw new Error('Category name is required.');
  if (cleanName.length > 80) throw new Error('Category name must be 80 characters or less.');
  await ensureBlogCategoriesSynced();
  const maxDoc = await SeoBlogCategory.findOne({}).sort({ sortOrder: -1 }).select('sortOrder').lean();
  const nextOrder = Number.isFinite(maxDoc?.sortOrder) ? maxDoc.sortOrder + 1 : 100;
  const res = await ensureCategoryRecord(cleanName, {
    isDefault: false,
    sortOrder: payload.sortOrder != null ? Number(payload.sortOrder) : nextOrder,
    description: payload.description || '',
    color: payload.color || 'blue',
    badgeLabel: payload.badgeLabel || '',
    userId,
  });
  if (!res) throw new Error('Enter a valid category name containing letters or numbers.');
  invalidateBlogCache();
  return res;
}

async function updateBlogCategory(id, payload = {}) {
  const cat = await SeoBlogCategory.findById(id);
  if (!cat) throw new Error('Category not found.');

  const oldName = cat.name;
  if (payload.name !== undefined) {
    const cleanName = String(payload.name || '').trim();
    if (!cleanName) throw new Error('Category name cannot be empty.');
    if (cleanName.length > 80) throw new Error('Category name must be 80 characters or less.');
    const nextSlug = slugifyTitle(cleanName);
    if (!nextSlug) throw new Error('Enter a valid category name containing letters or numbers.');
    const conflict = await SeoBlogCategory.findOne({
      _id: { $ne: cat._id },
      $or: [{ slug: nextSlug }, { name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, 'i') } }],
    }).lean();
    if (conflict) {
      throw new Error(`Another category named "${conflict.name}" already exists.`);
    }
    cat.name = cleanName;
    cat.slug = nextSlug;
  }

  if (payload.description !== undefined) {
    cat.description = String(payload.description || '').trim().slice(0, 300);
  }
  if (payload.color !== undefined) {
    cat.color = normalizeCategoryColor(payload.color);
  }
  if (payload.badgeLabel !== undefined) {
    cat.badgeLabel = String(payload.badgeLabel || '').trim().slice(0, 24);
  }
  if (payload.sortOrder !== undefined && Number.isFinite(Number(payload.sortOrder))) {
    cat.sortOrder = Number(payload.sortOrder);
  }

  await cat.save();

  if (oldName !== cat.name) {
    await SeoBlogPost.updateMany(
      { category: { $regex: new RegExp(`^${escapeRegex(oldName)}$`, 'i') } },
      { $set: { category: cat.name } }
    );
  }

  invalidateBlogCache();
  return cat.toObject();
}

async function reorderBlogCategories(orderedIds = []) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error('orderedIds array is required.');
  }
  const ops = orderedIds
    .filter((id) => id && String(id).trim())
    .map((id, idx) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { sortOrder: idx + 1 } },
      },
    }));
  if (ops.length > 0) {
    await SeoBlogCategory.bulkWrite(ops);
  }
  invalidateBlogCache();
  return listBlogCategories();
}

async function deleteBlogCategory(id) {
  const cat = await SeoBlogCategory.findById(id);
  if (!cat) throw new Error('Category not found.');
  const inUseCount = await SeoBlogPost.countDocuments({
    category: { $regex: new RegExp(`^${escapeRegex(cat.name)}$`, 'i') },
  });
  if (inUseCount > 0) {
    throw new Error(`Cannot delete "${cat.name}" because ${inUseCount} blog post(s) use this category.`);
  }
  await SeoBlogCategory.deleteOne({ _id: cat._id });
  invalidateBlogCache();
  return { deleted: true, id };
}

async function resolveMainWebsite() {
  const site =
    (await SeoWebsite.findOne({ websiteType: 'main' }).lean()) ||
    (await SeoWebsite.findOne({ domain: /solarkits\.in/i, isDefault: true }).lean());
  return site || null;
}

async function syncBlogToSeoPage(post, userId = null) {
  if (!post || post.status !== 'published') return;
  try {
    const website = post.websiteId ? { _id: post.websiteId } : await resolveMainWebsite();
    if (!website?._id) return;

    const path = `/blog/${post.slug}`;
    const url = `${SITE_BASE_URL}${path}`;
    await SeoPage.findOneAndUpdate(
      { websiteId: website._id, path, countryCode: 'IN' },
      {
        $set: {
          url,
          title: post.title,
          metaTitle: post.metaTitle || post.title,
          metaDescription: post.metaDescription || post.excerpt || '',
          primaryKeyword: post.primaryKeyword || '',
          pageCategory: 'blog',
          canonicalUrl: post.canonicalUrl || url,
          robotsMeta: post.robots || 'index, follow',
          isActive: true,
        },
        $setOnInsert: {
          websiteId: website._id,
          countryCode: 'IN',
          path,
          createdBy: userId || post.createdBy || null,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[SEO Blog] Failed syncing SeoPage entry:', err.message);
  }
}

async function promoteDueScheduledBlogs() {
  const now = new Date();
  const due = await SeoBlogPost.find({
    status: 'scheduled',
    scheduledAt: { $ne: null, $lte: now },
  }).limit(20);

  if (!due.length) return 0;

  for (const post of due) {
    post.status = 'published';
    post.publishedAt = post.publishedAt || post.scheduledAt || now;
    await post.save();
    await syncBlogToSeoPage(post);
  }
  invalidateBlogCache();
  return due.length;
}

async function ensureUniqueSlug(desiredSlug, excludeId = null) {
  const base = slugifyTitle(desiredSlug);
  if (!base) throw new Error('A valid title or URL slug is required.');
  const filter = { slug: base };
  if (excludeId) filter._id = { $ne: excludeId };
  const exists = await SeoBlogPost.exists(filter);
  if (exists) {
    throw new Error(`Slug "/blog/${base}" already exists. Choose a different URL slug.`);
  }
  return base;
}

async function listAdminBlogs({ status, category, search, page = 1, limit = 30 } = {}) {
  await promoteDueScheduledBlogs();
  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (category && category !== 'all') filter.category = category;
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: rx }, { slug: rx }, { primaryKeyword: rx }, { category: rx }];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 30));
  const [items, total] = await Promise.all([
    SeoBlogPost.find(filter)
      .sort({ updatedAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    SeoBlogPost.countDocuments(filter),
  ]);

  return {
    items,
    pagination: { total, page: pageNum, limit: limitNum, pages: Math.max(1, Math.ceil(total / limitNum)) },
  };
}

async function getAdminBlogById(id) {
  const post = await SeoBlogPost.findById(id).lean();
  if (!post) throw new Error('Blog post not found');
  const audit = computeBlogSeoAudit(post);
  return { post, audit };
}

async function createOrUpdateBlog(id, payload = {}, userId = null) {
  const existing = id ? await SeoBlogPost.findById(id) : null;
  if (id && !existing) throw new Error('Blog post not found');

  const rawTitle = payload.title !== undefined ? String(payload.title).trim() : existing?.title || '';
  const rawSlugInput =
    payload.slug !== undefined && String(payload.slug).trim()
      ? String(payload.slug).trim()
      : existing?.slug || rawTitle;

  const slug = await ensureUniqueSlug(rawSlugInput, existing?._id || null);

  const nextStatus = payload.status || existing?.status || 'draft';
  const coverImage = {
    url: String(payload.coverImage?.url ?? existing?.coverImage?.url ?? '').trim(),
    alt: String(payload.coverImage?.alt ?? existing?.coverImage?.alt ?? '').trim(),
    width: Number(payload.coverImage?.width || existing?.coverImage?.width || 1200),
    height: Number(payload.coverImage?.height || existing?.coverImage?.height || 630),
  };

  const rawContent = payload.content !== undefined ? payload.content : existing?.content || '';
  const metaTitle = String(payload.metaTitle ?? existing?.metaTitle ?? '').trim();
  const metaDescription = String(payload.metaDescription ?? existing?.metaDescription ?? '').trim();
  const primaryKeyword = String(payload.primaryKeyword ?? existing?.primaryKeyword ?? '').trim();

  const audit = computeBlogSeoAudit({
    title: rawTitle,
    slug,
    metaTitle,
    metaDescription,
    primaryKeyword,
    content: rawContent,
    coverImage,
  });

  if (nextStatus === 'published' || nextStatus === 'scheduled') {
    if (audit.blockingErrors.length > 0) {
      throw new Error(audit.blockingErrors[0]);
    }
    if (nextStatus === 'scheduled' && !payload.scheduledAt && !existing?.scheduledAt) {
      throw new Error('Select a scheduled publish date and time.');
    }
  }

  let publishedAt = payload.publishedAt ? new Date(payload.publishedAt) : existing?.publishedAt || null;
  if (nextStatus === 'published' && !publishedAt) {
    publishedAt = new Date();
  }
  const scheduledAt =
    nextStatus === 'scheduled' ? new Date(payload.scheduledAt || existing?.scheduledAt) : null;

  const cleanFaqs = Array.isArray(payload.faqs ?? existing?.faqs)
    ? (payload.faqs ?? existing?.faqs)
        .map((f) => ({
          question: String(f?.question || '').trim(),
          answer: String(f?.answer || '').trim(),
        }))
        .filter((f) => f.question && f.answer)
    : [];

  const cleanRelatedProducts = Array.isArray(payload.relatedProducts ?? existing?.relatedProducts)
    ? (payload.relatedProducts ?? existing?.relatedProducts)
        .map((p) => ({
          label: String(p?.label || '').trim(),
          url: String(p?.url || '').trim(),
        }))
        .filter((p) => p.label && /^https?:\/\/|^\/[^/]/i.test(p.url))
    : [];

  const cleanTags = Array.isArray(payload.tags)
    ? payload.tags.map((t) => String(t).trim()).filter(Boolean)
    : typeof payload.tags === 'string'
    ? payload.tags.split(',').map((t) => t.trim()).filter(Boolean)
    : existing?.tags || [];

  const defaultWebsite = existing?.websiteId ? null : await resolveMainWebsite();

  const updateFields = {
    websiteId: payload.websiteId || existing?.websiteId || defaultWebsite?._id || null,
    title: rawTitle,
    slug,
    excerpt: String(payload.excerpt ?? existing?.excerpt ?? '').trim(),
    content: audit.sanitizedContent,
    coverImage,
    category: String(payload.category ?? existing?.category ?? 'Solar Guides').trim() || 'Solar Guides',
    tags: cleanTags,
    authorName: String(payload.authorName ?? existing?.authorName ?? 'SolarKits Editorial Team').trim() || 'SolarKits Editorial Team',
    metaTitle: metaTitle || rawTitle,
    metaDescription: metaDescription || String(payload.excerpt ?? existing?.excerpt ?? '').trim().slice(0, 160),
    primaryKeyword,
    canonicalUrl: String(payload.canonicalUrl ?? existing?.canonicalUrl ?? `${SITE_BASE_URL}/blog/${slug}`).trim(),
    robots: String(payload.robots ?? existing?.robots ?? 'index, follow').trim(),
    faqs: cleanFaqs,
    relatedProducts: cleanRelatedProducts,
    status: nextStatus,
    publishedAt,
    scheduledAt,
    wordCount: audit.wordCount,
    readTimeMinutes: audit.readTimeMinutes,
    internalLinksCount: audit.internalLinksCount,
    updatedBy: userId || null,
  };

  let saved;
  if (existing) {
    Object.assign(existing, updateFields);
    saved = await existing.save();
  } else {
    saved = await SeoBlogPost.create({
      ...updateFields,
      createdBy: userId || null,
    });
  }

  if (saved.status === 'published') {
    await syncBlogToSeoPage(saved, userId);
  }
  await ensureCategoryRecord(saved.category, { sortOrder: 100, userId }).catch(() => {});

  invalidateBlogCache();
  return { post: saved.toObject(), audit };
}

async function deleteBlog(id) {
  const deleted = await SeoBlogPost.findByIdAndDelete(id);
  if (!deleted) throw new Error('Blog post not found');
  invalidateBlogCache();
  return { deleted: true, id };
}

async function listPublicBlogs({ category, search, page = 1, limit = 12 } = {}) {
  await promoteDueScheduledBlogs();

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(24, Math.max(1, Number(limit) || 12));
  const cleanCat = category && category !== 'all' ? String(category).trim() : '';
  const cleanSearch = search ? String(search).trim() : '';
  const cacheKey = `pub_list|${cleanCat}|${cleanSearch}|${pageNum}|${limitNum}`;

  const cached = blogCache.get(cacheKey);
  if (cached) return cached;

  const filter = { status: 'published' };
  if (cleanCat) filter.category = cleanCat;
  if (cleanSearch) {
    const rx = new RegExp(cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: rx }, { excerpt: rx }, { primaryKeyword: rx }, { tags: rx }];
  }

  const [items, total, rawCategories, dbCats, categoryAgg] = await Promise.all([
    SeoBlogPost.find(filter)
      .select('title slug excerpt coverImage category tags authorName publishedAt readTimeMinutes wordCount')
      .sort({ publishedAt: -1, createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    SeoBlogPost.countDocuments(filter),
    SeoBlogPost.distinct('category', { status: 'published' }),
    SeoBlogCategory.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    SeoBlogPost.aggregate([
      { $match: { status: 'published' } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]),
  ]);

  const categoryCounts = {};
  let totalPublished = 0;
  for (const row of categoryAgg || []) {
    const catName = String(row._id || '').trim();
    const cnt = Number(row.count || 0);
    if (catName) {
      categoryCounts[catName] = cnt;
      totalPublished += cnt;
    }
  }

  const catMetaByName = new Map();
  const categoryMeta = {};
  dbCats.forEach((c, idx) => {
    const key = String(c.name || '').trim().toLowerCase();
    if (key) {
      const info = {
        name: c.name,
        color: c.color || 'blue',
        badgeLabel: c.badgeLabel || '',
        sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
      };
      catMetaByName.set(key, info);
      categoryMeta[c.name] = info;
    }
  });

  const orderedCategories = rawCategories
    .filter(Boolean)
    .sort((a, b) => {
      const ma = catMetaByName.get(String(a).trim().toLowerCase());
      const mb = catMetaByName.get(String(b).trim().toLowerCase());
      const oa = ma ? ma.sortOrder : 9999;
      const ob = mb ? mb.sortOrder : 9999;
      if (oa !== ob) return oa - ob;
      return String(a).localeCompare(String(b));
    });

  const result = {
    items,
    categories: orderedCategories,
    categoryMeta,
    categoryCounts,
    totalPublished,
    pagination: { total, page: pageNum, limit: limitNum, pages: Math.max(1, Math.ceil(total / limitNum)) },
  };
  blogCache.set(cacheKey, result);
  return result;
}

async function getPublicBlogBySlug(slug) {
  await promoteDueScheduledBlogs();
  const cleanSlug = slugifyTitle(slug);
  if (!cleanSlug) return null;

  const cacheKey = `pub_slug|${cleanSlug}`;
  const cached = blogCache.get(cacheKey);
  if (cached) return cached;

  const post = await SeoBlogPost.findOne({ slug: cleanSlug, status: 'published' }).lean();
  if (!post) return null;

  const relatedPosts = await SeoBlogPost.find({
    status: 'published',
    slug: { $ne: cleanSlug },
    ...(post.category ? { category: post.category } : {}),
  })
    .select('title slug excerpt coverImage category publishedAt readTimeMinutes')
    .sort({ publishedAt: -1 })
    .limit(3)
    .lean();

  const data = { post, relatedPosts };
  blogCache.set(cacheKey, data);
  return data;
}

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function generateBlogSitemapXml() {
  await promoteDueScheduledBlogs();
  const cacheKey = 'blog_sitemap_xml';
  const cached = blogCache.get(cacheKey);
  if (cached) return cached;

  const posts = await SeoBlogPost.find({ status: 'published' })
    .select('slug updatedAt publishedAt')
    .sort({ publishedAt: -1 })
    .limit(1000)
    .lean();

  const latestMod = posts[0]?.updatedAt || posts[0]?.publishedAt || new Date();
  const urls = [
    {
      loc: `${SITE_BASE_URL}/blog`,
      lastmod: new Date(latestMod).toISOString().slice(0, 10),
      changefreq: 'daily',
      priority: '0.9',
    },
    ...posts.map((p) => ({
      loc: `${SITE_BASE_URL}/blog/${p.slug}`,
      lastmod: new Date(p.updatedAt || p.publishedAt || Date.now()).toISOString().slice(0, 10),
      changefreq: 'weekly',
      priority: '0.8',
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  blogCache.set(cacheKey, xml);
  return xml;
}

module.exports = {
  invalidateBlogCache,
  promoteDueScheduledBlogs,
  listBlogCategories,
  createBlogCategory,
  updateBlogCategory,
  reorderBlogCategories,
  deleteBlogCategory,
  listAdminBlogs,
  getAdminBlogById,
  createOrUpdateBlog,
  deleteBlog,
  listPublicBlogs,
  getPublicBlogBySlug,
  generateBlogSitemapXml,
};
