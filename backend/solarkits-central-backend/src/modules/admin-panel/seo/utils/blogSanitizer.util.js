const sanitizeHtml = require('sanitize-html');

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'strong', 'b', 'em', 'i', 'u', 's', 'mark',
  'ul', 'ol', 'li',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'div', 'span',
];

function slugifyTitle(input = '') {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function sanitizeBlogContent(rawHtml = '') {
  return sanitizeHtml(String(rawHtml || ''), {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      '*': ['class', 'id'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      img: ['http', 'https'],
    },
    transformTags: {
      a: (tagName, attribs) => {
        const href = String(attribs.href || '').trim();
        const isExternal = /^https?:\/\//i.test(href) && !/solarkits\.in/i.test(href);
        const out = { ...attribs, href };
        if (attribs.target === '_blank' || isExternal) {
          out.target = '_blank';
          out.rel = 'noopener noreferrer';
        }
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          loading: attribs.loading || 'lazy',
        },
      }),
    },
  });
}

function stripHtmlTags(html = '') {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countInternalLinks(html = '') {
  const matches = [...String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)];
  return matches.filter((m) => {
    const href = (m[1] || '').trim();
    return href.startsWith('/') || /^https?:\/\/([a-z0-9-]+\.)*solarkits\.in(\/|$)/i.test(href);
  }).length;
}

function extractFirstParagraphText(html = '') {
  const pMatch = String(html || '').match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  if (pMatch) return stripHtmlTags(pMatch[1]);
  return stripHtmlTags(html).slice(0, 350);
}

function computeBlogSeoAudit({
  title = '',
  slug = '',
  metaTitle = '',
  metaDescription = '',
  primaryKeyword = '',
  content = '',
  coverImage = {},
} = {}) {
  const cleanContent = sanitizeBlogContent(content);
  const plainText = stripHtmlTags(cleanContent);
  const words = plainText ? plainText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readTimeMinutes = Math.max(1, Math.ceil(wordCount / 200));
  const internalLinksCount = countInternalLinks(cleanContent);

  const effectiveTitle = (metaTitle || title || '').trim();
  const desc = (metaDescription || '').trim();
  const kw = (primaryKeyword || '').trim().toLowerCase();
  const firstParagraph = extractFirstParagraphText(cleanContent).toLowerCase();
  const hasH1OrTitleKw = !kw || effectiveTitle.toLowerCase().includes(kw) || title.toLowerCase().includes(kw);
  const kwInFirstPara = !kw || firstParagraph.includes(kw);

  const coverUrl = String(coverImage?.url || '').trim();
  const coverAlt = String(coverImage?.alt || '').trim();

  // Check images inside body HTML for missing alt attribute
  const bodyImgs = [...cleanContent.matchAll(/<img\b([^>]*)>/gi)];
  const missingBodyAlt = bodyImgs.some((m) => !/\balt\s*=\s*["'][^"']+["']/i.test(m[1]));

  const blockingErrors = [];
  if (!String(title || '').trim()) blockingErrors.push('Blog title is required.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(slug || '').trim())) {
    blockingErrors.push('Valid lowercase URL slug is required (e.g. on-grid-vs-off-grid-solar-kits).');
  }
  if (!plainText) blockingErrors.push('Article content cannot be empty.');
  if (coverUrl && !coverAlt) blockingErrors.push('Cover image alt text is mandatory before publishing.');
  if (!coverUrl) blockingErrors.push('Cover image with descriptive alt text is required to publish.');
  if (missingBodyAlt) blockingErrors.push('Every image inside the article must have a non-empty alt attribute.');

  const warnings = [];
  if (effectiveTitle.length < 50 || effectiveTitle.length > 60) {
    warnings.push(`SEO Title is ${effectiveTitle.length} chars (recommended 50–60).`);
  }
  if (desc.length < 150 || desc.length > 160) {
    warnings.push(`Meta Description is ${desc.length} chars (recommended 150–160).`);
  }
  if (kw && !hasH1OrTitleKw) {
    warnings.push(`Primary keyword "${primaryKeyword}" not found in Title / H1.`);
  }
  if (kw && !kwInFirstPara) {
    warnings.push(`Primary keyword "${primaryKeyword}" not found in first paragraph.`);
  }
  if (internalLinksCount < 2) {
    warnings.push(`Add at least 2 internal links to solarkits.in or store.solarkits.in (found ${internalLinksCount}).`);
  }

  return {
    sanitizedContent: cleanContent,
    wordCount,
    readTimeMinutes,
    internalLinksCount,
    metaTitleLength: effectiveTitle.length,
    metaDescriptionLength: desc.length,
    keywordInTitle: hasH1OrTitleKw,
    keywordInFirstParagraph: kwInFirstPara,
    hasCoverImage: Boolean(coverUrl),
    hasCoverAlt: Boolean(coverAlt),
    missingBodyAlt,
    blockingErrors,
    warnings,
  };
}

module.exports = {
  slugifyTitle,
  sanitizeBlogContent,
  stripHtmlTags,
  countInternalLinks,
  computeBlogSeoAudit,
};
