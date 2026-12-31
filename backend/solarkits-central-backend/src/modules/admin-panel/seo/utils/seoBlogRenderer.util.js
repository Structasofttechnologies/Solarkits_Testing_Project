const SITE_URL = (process.env.MAIN_SITE_URL || 'https://solarkits.in').replace(/\/+$/, '');
const STORE_URL = (process.env.STORE_SITE_URL || 'https://store.solarkits.in').replace(/\/+$/, '');
const GA4_ID = 'G-MBH5D505VX';

function esc(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(d) {
  if (!d) return '';
  try {
    return new Date(d).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function renderGa4AndConsentHead() {
  return `
  <script>
    if (/(^|\\.)solarkits\\.in$/i.test(location.hostname)) {
      var gaScript = document.createElement('script');
      gaScript.async = true;
      gaScript.src = 'https://www.googletagmanager.com/gtag/js?id=${GA4_ID}';
      document.head.appendChild(gaScript);
    }
    window.dataLayer = window.dataLayer || [];
    function gtag() { dataLayer.push(arguments); }

    var consentState = {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    };
    try {
      var m = document.cookie.match(/(?:^|;\\s*)sk_cookie_consent=([^;]+)/);
      var raw = m ? decodeURIComponent(m[1]) : localStorage.getItem('sk_cookie_consent');
      if (raw) {
        var p = JSON.parse(raw);
        if (p && p.status && p.status !== 'pending') {
          if (p.analytics === true) consentState.analytics_storage = 'granted';
          if (p.marketing === true) {
            consentState.ad_storage = 'granted';
            consentState.ad_user_data = 'granted';
            consentState.ad_personalization = 'granted';
          }
        }
      }
    } catch (e) {}

    gtag('consent', 'default', consentState);
    gtag('js', new Date());
    gtag('config', '${GA4_ID}', { send_page_view: /(^|\\.)solarkits\\.in$/i.test(location.hostname) });
  </script>`;
}

function renderDpdpCookieWidget() {
  return `
  <div id="sk-cookie-widget"></div>
  <script>
    (function() {
      var KEY = 'sk_cookie_consent';
      function readConsent() {
        try {
          var m = document.cookie.match(/(?:^|;\\s*)sk_cookie_consent=([^;]+)/);
          var raw = m ? decodeURIComponent(m[1]) : localStorage.getItem(KEY);
          if (!raw) return null;
          var parsed = JSON.parse(raw);
          return parsed && parsed.status && parsed.status !== 'pending' ? parsed : null;
        } catch (e) { return null; }
      }
      function saveConsent(analytics, marketing) {
        var payload = { status: 'saved', analytics: !!analytics, marketing: !!marketing, updatedAt: new Date().toISOString() };
        var str = JSON.stringify(payload);
        try { localStorage.setItem(KEY, str); } catch (e) {}
        var domain = /(^|\\.)solarkits\\.in$/i.test(location.hostname) ? '; domain=.solarkits.in' : '';
        document.cookie = KEY + '=' + encodeURIComponent(str) + '; path=/; max-age=15552000; SameSite=Lax' + domain;
        if (typeof window.gtag === 'function') {
          window.gtag('consent', 'update', {
            analytics_storage: analytics ? 'granted' : 'denied',
            ad_storage: marketing ? 'granted' : 'denied',
            ad_user_data: marketing ? 'granted' : 'denied',
            ad_personalization: marketing ? 'granted' : 'denied'
          });
        }
        render(false);
      }
      var root = document.getElementById('sk-cookie-widget');
      function render(forceOpen) {
        var existing = readConsent();
        if (existing && !forceOpen) {
          root.innerHTML = '<button type="button" id="sk-open-cookies" style="position:fixed;bottom:16px;left:16px;z-index:50;padding:6px 12px;border-radius:999px;background:#0f172a;color:#fff;font-size:11px;font-weight:600;border:1px solid rgba(255,255,255,0.2);cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,0.2)">🍪 Cookies</button>';
          document.getElementById('sk-open-cookies').onclick = function() { render(true); };
          return;
        }
        root.innerHTML =
          '<div style="position:fixed;bottom:16px;left:16px;right:16px;max-width:460px;z-index:60;background:#ffffff;border:1px solid #cbd5e1;border-radius:16px;padding:16px 18px;box-shadow:0 20px 45px rgba(15,23,42,0.18);font-family:Inter,system-ui,sans-serif">' +
            '<div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:6px">Cookie &amp; Privacy Preferences (DPDP)</div>' +
            '<p style="font-size:12px;color:#475569;line-height:1.5;margin:0 0 12px">We keep analytics &amp; marketing cookies disabled by default. Choose whether to help us improve SolarKits guides. <a href="${SITE_URL}/privacy-policy" style="color:#253880;font-weight:600">Privacy Policy</a></p>' +
            '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px;font-size:12px;color:#334155">' +
              '<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" checked disabled /> Necessary</label>' +
              '<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="sk-ck-an" ' + (existing && existing.analytics ? 'checked' : '') + ' /> Analytics (GA4)</label>' +
              '<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="sk-ck-mk" ' + (existing && existing.marketing ? 'checked' : '') + ' /> Marketing</label>' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              '<button type="button" id="sk-ck-reject" style="flex:1;padding:8px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:12px;font-weight:600;cursor:pointer">Reject Non-Essential</button>' +
              '<button type="button" id="sk-ck-save" style="padding:8px 12px;border-radius:8px;border:1px solid #253880;background:#fff;color:#253880;font-size:12px;font-weight:600;cursor:pointer">Save Choice</button>' +
              '<button type="button" id="sk-ck-accept" style="flex:1;padding:8px 12px;border-radius:8px;border:none;background:#253880;color:#fff;font-size:12px;font-weight:600;cursor:pointer">Accept All</button>' +
            '</div>' +
          '</div>';
        document.getElementById('sk-ck-reject').onclick = function() { saveConsent(false, false); };
        document.getElementById('sk-ck-accept').onclick = function() { saveConsent(true, true); };
        document.getElementById('sk-ck-save').onclick = function() {
          saveConsent(document.getElementById('sk-ck-an').checked, document.getElementById('sk-ck-mk').checked);
        };
      }
      render(false);
    })();
  </script>`;
}

const SHARED_STYLES = `
  *, *::before, *::after { box-sizing: border-box; }
  html { scroll-behavior: smooth; scroll-padding-top: 84px; }
  body { margin: 0; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.65; }
  [id], .sk-prose h2, .sk-prose h3, .sk-prose h4 { scroll-margin-top: 84px; }
  @media (max-width: 640px) {
    html { scroll-padding-top: 120px; }
    [id], .sk-prose h2, .sk-prose h3, .sk-prose h4 { scroll-margin-top: 120px; }
  }
  a { color: #253880; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .sk-header { position: sticky; top: 0; z-index: 40; background: rgba(255,255,255,0.96); backdrop-filter: blur(8px); border-bottom: 1px solid #e2e8f0; }
  .sk-nav { max-width: 1200px; margin: 0 auto; padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .sk-brand { display: inline-flex; align-items: center; gap: 10px; text-decoration: none; }
  .sk-brand:hover { text-decoration: none; opacity: 0.92; }
  .sk-brand-img { height: 36px; width: auto; display: block; object-fit: contain; }
  .sk-nav-links { display: flex; align-items: center; gap: 20px; font-size: 0.9rem; font-weight: 600; flex-wrap: wrap; }
  .sk-nav-links a { color: #334155; }
  .sk-nav-links a.active { color: #253880; }
  .sk-cta-btn { background: #253880; color: #fff !important; padding: 8px 16px; border-radius: 999px; font-size: 0.85rem; font-weight: 700; text-decoration: none !important; }
  .sk-cta-btn:hover { background: #1e2d66; }
  .sk-footer { background: #080d1a; color: #ffffff; padding: 60px 20px 36px; margin-top: 64px; position: relative; overflow: hidden; border-top: 1px solid rgba(255,255,255,0.08); text-align: center; }
  .sk-footer-topline { position: absolute; top: 0; left: 0; right: 0; height: 3px; background: linear-gradient(90deg, #1e40af 0%, #3b82f6 30%, #eab308 70%, #f59e0b 100%); }
  .sk-footer-glow { position: absolute; top: 20%; left: 50%; transform: translateX(-50%); width: 850px; height: 400px; background: radial-gradient(circle, rgba(59,130,246,0.15) 0%, rgba(234,179,8,0.1) 40%, transparent 75%); filter: blur(90px); pointer-events: none; }
  .sk-footer-inner { max-width: 1340px; margin: 0 auto; display: flex; flex-direction: column; align-items: center; text-align: center; position: relative; z-index: 1; }
  .sk-footer-links { display: flex; justify-content: center; gap: 28px; flex-wrap: wrap; align-items: center; margin-bottom: 28px; }
  .sk-footer-links a { color: rgba(255,255,255,0.7); font-size: 0.9rem; font-weight: 600; padding: 4px 8px; transition: all 0.2s ease; text-decoration: none; }
  .sk-footer-links a:hover { color: #fbbf24; transform: translateY(-1px); text-decoration: none; }
  .sk-social-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin-bottom: 32px; }
  .sk-social-btn { width: 44px; height: 44px; border-radius: 12px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); color: rgba(255,255,255,0.7); display: inline-flex; align-items: center; justify-content: center; transition: all 0.3s cubic-bezier(0.4,0,0.2,1); box-shadow: 0 4px 12px rgba(0,0,0,0.2); text-decoration: none !important; }
  .sk-social-btn.linkedin:hover { background: rgba(0,119,181,0.19); border-color: #0077b5; color: #fff; transform: translateY(-3px); box-shadow: 0 8px 20px rgba(0,119,181,0.31); }
  .sk-social-btn.twitter:hover { background: rgba(29,161,242,0.19); border-color: #1da1f2; color: #fff; transform: translateY(-3px); box-shadow: 0 8px 20px rgba(29,161,242,0.31); }
  .sk-social-btn.facebook:hover { background: rgba(66,103,178,0.19); border-color: #4267b2; color: #fff; transform: translateY(-3px); box-shadow: 0 8px 20px rgba(66,103,178,0.31); }
  .sk-social-btn.instagram:hover { background: rgba(225,48,108,0.19); border-color: #e1306c; color: #fff; transform: translateY(-3px); box-shadow: 0 8px 20px rgba(225,48,108,0.31); }
  .sk-footer-copy { width: 100%; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 20px; display: flex; justify-content: center; align-items: center; }
  .sk-footer-copy p { color: rgba(255,255,255,0.45); font-size: 0.85rem; font-weight: 500; letter-spacing: 0.02em; margin: 0; text-align: center; }
  .sk-wrap { max-width: 1200px; margin: 0 auto; padding: 32px 20px; }
  .sk-article-wrap { max-width: 860px; margin: 0 auto; padding: 28px 20px; }
  .sk-prose { font-size: 1.04rem; line-height: 1.8; color: #1e293b; }
  .sk-prose h2 { font-size: 1.5rem; margin: 1.8em 0 0.6em; color: #0f172a; line-height: 1.3; }
  .sk-prose h3 { font-size: 1.22rem; margin: 1.4em 0 0.5em; color: #0f172a; }
  .sk-prose p { margin: 0 0 1.15em; }
  .sk-prose ul, .sk-prose ol { margin: 0 0 1.2em 1.4em; padding: 0; }
  .sk-prose li { margin-bottom: 0.45em; }
  .sk-prose blockquote { margin: 1.4em 0; padding: 14px 18px; border-left: 4px solid #f59e0b; background: #fffbeb; border-radius: 0 8px 8px 0; color: #78350f; }
  .sk-prose img { max-width: 100%; height: auto; border-radius: 12px; margin: 16px 0; }
  .sk-prose table { width: 100%; border-collapse: collapse; margin: 1.4em 0; font-size: 0.92rem; }
  .sk-prose th, .sk-prose td { border: 1px solid #cbd5e1; padding: 10px 12px; text-align: left; }
  .sk-prose th { background: #f1f5f9; font-weight: 700; }
  .sk-chip { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; background: #eff6ff; color: #253880; border: 1px solid #bfdbfe; }
  .sk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 20px; align-items: stretch; }
  .sk-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; width: 100%; max-width: 380px; transition: transform 0.2s, box-shadow 0.2s; }
  .sk-card:hover { transform: translateY(-3px); box-shadow: 0 14px 30px rgba(15,23,42,0.08); }
  .sk-card-img { width: 100%; height: 180px; aspect-ratio: 16/9; object-fit: cover; background: #e2e8f0; display: block; flex-shrink: 0; }
  .sk-line-2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  details.sk-faq { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 18px; margin-bottom: 10px; }
  details.sk-faq summary { font-weight: 700; cursor: pointer; color: #0f172a; }
  details.sk-faq p { margin: 10px 0 0; color: #475569; font-size: 0.95rem; }
`;

function renderHeader(active = 'blog') {
  return `
  <header class="sk-header">
    <nav class="sk-nav" aria-label="Primary Navigation">
      <a class="sk-brand" href="${SITE_URL}/" aria-label="SolarKits India">
        <img class="sk-brand-img" src="/blog/assets/logo.png" alt="SolarKits India" />
      </a>
      <div class="sk-nav-links">
        <a href="${SITE_URL}/">Home</a>
        <a href="${SITE_URL}/industries">Industries</a>
        <a href="${SITE_URL}/how-it-works">How It Works</a>
        <a href="/blog" class="${active === 'blog' ? 'active' : ''}">Blogs</a>
        <a class="sk-cta-btn" href="${STORE_URL}/shop">Visit B2B Store →</a>
      </div>
    </nav>
  </header>`;
}

function renderFooter() {
  const year = new Date().getFullYear();
  return `
  <footer class="sk-footer">
    <div class="sk-footer-topline"></div>
    <div class="sk-footer-glow"></div>
    <div class="sk-footer-inner">
      <div style="margin-bottom:20px;display:flex;flex-direction:column;align-items:center;">
        <img src="/blog/assets/logo.png" alt="SolarKits SolarShop" style="height:56px;object-fit:contain;margin-bottom:12px;filter:drop-shadow(0 4px 16px rgba(234,179,8,0.3));" />
        <p style="font-size:0.88rem;letter-spacing:0.12em;text-transform:uppercase;font-weight:700;color:#fbbf24;margin:0;">INDIA'S PREMIER SOLAR KITS MARKETPLACE</p>
        <p style="max-width:600px;color:rgba(255,255,255,0.65);font-size:0.88rem;line-height:1.6;margin:10px 0 0;">India's premier e-commerce platform supplying certified, pre-engineered solar combo kits, inverters, and BOS hardware.</p>
      </div>

      <div style="width:100%;max-width:1150px;margin:10px 0 24px 0;display:flex;justify-content:center;align-items:center;user-select:none;">
        <svg viewBox="0 0 1100 150" width="100%" style="height:auto;max-height:160px;overflow:visible;filter:drop-shadow(0 10px 25px rgba(234,179,8,0.2));" aria-hidden="true">
          <defs>
            <linearGradient id="solarkitsBrightGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#60a5fa" />
              <stop offset="35%" stop-color="#3b82f6" />
              <stop offset="70%" stop-color="#f59e0b" />
              <stop offset="100%" stop-color="#fbbf24" />
            </linearGradient>
          </defs>
          <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="url(#solarkitsBrightGrad)" style="font-size:122px;font-weight:900;font-family:'Outfit','Inter',system-ui,-apple-system,sans-serif;letter-spacing:-0.03em;text-transform:uppercase;">SOLARKITS</text>
        </svg>
      </div>

      <div class="sk-footer-links">
        <a href="${SITE_URL}/privacy-policy">Privacy Policy</a>
        <a href="${SITE_URL}/terms-of-service">User Policy &amp; Terms</a>
        <a href="${SITE_URL}/refund-policy">Refund &amp; Cancellation</a>
        <a href="${SITE_URL}/shipping-policy">Shipping Policy</a>
        <a href="/blog">Solar Blog &amp; Guides</a>
      </div>

      <div class="sk-social-row">
        <a class="sk-social-btn linkedin" href="https://www.linkedin.com/in/solarkits-energy" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn" title="LinkedIn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"></path><rect x="2" y="9" width="4" height="12"></rect><circle cx="4" cy="4" r="2"></circle></svg>
        </a>
        <a class="sk-social-btn twitter" href="#" aria-label="Twitter" title="Twitter (Coming Soon)" onclick="return false;" style="cursor:default;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"></path></svg>
        </a>
        <a class="sk-social-btn facebook" href="#" aria-label="Facebook" title="Facebook (Coming Soon)" onclick="return false;" style="cursor:default;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"></path></svg>
        </a>
        <a class="sk-social-btn instagram" href="#" aria-label="Instagram" title="Instagram (Coming Soon)" onclick="return false;" style="cursor:default;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
        </a>
      </div>

      <div class="sk-footer-copy">
        <p>© ${year} Solarkits Platform India. All Rights Reserved.</p>
      </div>
    </div>
  </footer>`;
}

const CATEGORY_COLOR_MAP = {
  blue: { bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe', activeBg: '#253880' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3', activeBg: '#be123c' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a', activeBg: '#b45309' },
  orange: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa', activeBg: '#c2410c' },
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0', activeBg: '#047857' },
  violet: { bg: '#f5f3ff', text: '#6d28d9', border: '#ddd6fe', activeBg: '#6d28d9' },
  cyan: { bg: '#ecfeff', text: '#0e7490', border: '#a5f3fc', activeBg: '#0e7490' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1', activeBg: '#334155' },
};

function getCategoryStyle(categoryMeta = {}, catName = '') {
  const meta = categoryMeta[catName] || {};
  const cKey = String(meta.color || 'blue').toLowerCase();
  const palette = CATEGORY_COLOR_MAP[cKey] || CATEGORY_COLOR_MAP.blue;
  return { palette, badgeLabel: meta.badgeLabel || '' };
}

function renderBlogIndexHtml({
  items = [],
  categories = [],
  categoryMeta = {},
  categoryCounts = {},
  totalPublished = 0,
  activeCategory = '',
  search = '',
  pagination = {},
}) {
  const title = activeCategory
    ? `${activeCategory} — SolarKits Blog & EPC Guides`
    : 'SolarKits Blog — Solar EPC Guides, PM Surya Ghar & Kit Insights';
  const description =
    'Read expert guides on On-Grid, Off-Grid, and Hybrid solar kits, PM Surya Ghar subsidy, DISCOM compliance, and B2B solar procurement in India.';
  const canonical = `${SITE_URL}/blog`;

  const schema = [
    {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: 'SolarKits India Blog',
      url: canonical,
      description,
      publisher: { '@type': 'Organization', name: 'Solarkits Platform India', url: SITE_URL },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: canonical },
      ],
    },
  ];

  const cardsHtml = items.length
    ? `<div id="sk-blog-grid" class="sk-grid">${items
        .map((post) => {
          const img = post.coverImage?.url
            ? `<img class="sk-card-img" src="${esc(post.coverImage.url)}" alt="${esc(post.coverImage.alt || post.title)}" width="${Number(post.coverImage.width || 1200)}" height="${Number(post.coverImage.height || 630)}" loading="lazy" />`
            : `<div class="sk-card-img" style="display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#1e3a8a,#f59e0b);color:#fff;font-weight:800;">SOLARKITS</div>`;
          return `
          <article class="sk-card">
            <a href="/blog/${esc(post.slug)}" aria-label="${esc(post.title)}">${img}</a>
            <div style="padding:14px 16px;flex:1;display:flex;flex-direction:column;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:0.74rem;color:#64748b;">
                ${(() => {
                  const { palette, badgeLabel } = getCategoryStyle(categoryMeta, post.category || 'Solar Guides');
                  return `<span class="sk-chip" style="background:${palette.bg};color:${palette.text};border-color:${palette.border};">${esc(post.category || 'Solar Guides')}${badgeLabel ? ` • ${esc(badgeLabel)}` : ''}</span>`;
                })()}
                <span>${fmtDate(post.publishedAt)} • ${Number(post.readTimeMinutes || 1)}m read</span>
              </div>
              <h2 class="sk-line-2" style="font-size:1.02rem;line-height:1.35;margin:0 0 6px;color:#0f172a;">
                <a href="/blog/${esc(post.slug)}" style="color:#0f172a;">${esc(post.title)}</a>
              </h2>
              <p class="sk-line-2" style="font-size:0.84rem;line-height:1.5;color:#475569;margin:0 0 12px;flex:1;">${esc(post.excerpt || '')}</p>
              <a href="/blog/${esc(post.slug)}" style="font-size:0.84rem;font-weight:700;color:#253880;">Read Full Guide →</a>
            </div>
          </article>`;
        })
        .join('')}</div>`
    : `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:48px 20px;text-align:center;color:#64748b;">
         <p style="font-size:1.05rem;font-weight:700;color:#0f172a;margin:0 0 6px;">No published articles found yet.</p>
         <p style="font-size:0.9rem;margin:0;">Check back soon for certified solar kit guides or <a href="${STORE_URL}/shop">explore SolarKits Store</a>.</p>
       </div>`;

  const allCount = Number(totalPublished || Object.values(categoryCounts).reduce((a, b) => a + Number(b || 0), 0));
  const countPill = (cnt, isAct) =>
    `<span style="display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;margin-left:5px;border-radius:999px;font-size:0.68rem;font-weight:800;background:${isAct ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.08)'};color:${isAct ? '#fff' : 'inherit'};">${Number(cnt || 0)}</span>`;

  const catFilters = [
    `<a href="/blog" class="sk-chip" style="${!activeCategory ? 'background:#253880;color:#fff;border-color:#253880;' : ''}">All Articles${allCount > 0 ? countPill(allCount, !activeCategory) : ''}</a>`,
    ...categories.map((cat) => {
      const isAct = activeCategory === cat;
      const { palette, badgeLabel } = getCategoryStyle(categoryMeta, cat);
      const cnt = Number(categoryCounts[cat] || 0);
      const chipStyle = isAct
        ? `background:${palette.activeBg};color:#fff;border-color:${palette.activeBg};`
        : `background:${palette.bg};color:${palette.text};border-color:${palette.border};`;
      return `<a href="/blog?category=${encodeURIComponent(cat)}" class="sk-chip" style="${chipStyle}">${esc(cat)}${badgeLabel ? ` <span style="font-size:0.68rem;opacity:0.9;">(${esc(badgeLabel)})</span>` : ''}${countPill(cnt, isAct)}</a>`;
    }),
  ].join('');

  const page = Number(pagination.page || 1);
  const pages = Number(pagination.pages || 1);
  const limit = Number(pagination.limit || 12);
  const totalItems = Number(pagination.total || items.length);
  const infiniteScrollHtml =
    items.length > 0
      ? `<div id="sk-scroll-sentinel" style="display:flex;justify-content:center;align-items:center;gap:10px;margin-top:36px;min-height:36px;font-size:0.88rem;color:#64748b;font-weight:600;">
           ${pages > page ? '<span id="sk-scroll-status">Scroll for more articles…</span>' : `<span>All ${totalItems} article${totalItems === 1 ? '' : 's'} loaded</span>`}
         </div>
         <noscript>
           ${pages > page ? `<div style="display:flex;justify-content:center;gap:12px;margin-top:16px;"><a class="sk-chip" href="/blog?page=${page + 1}${activeCategory ? `&category=${encodeURIComponent(activeCategory)}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}">Next Page →</a></div>` : ''}
         </noscript>
         ${pages > page ? `<script>
(function(){
  var currentPage = ${page};
  var totalPages = ${pages};
  var totalCount = ${totalItems};
  var limit = ${limit};
  var activeCategory = ${JSON.stringify(activeCategory || '')};
  var searchQuery = ${JSON.stringify(search || '')};
  var colorMap = ${JSON.stringify(CATEGORY_COLOR_MAP)};
  var catMeta = ${JSON.stringify(categoryMeta || {})};
  var loading = false;
  var grid = document.getElementById('sk-blog-grid');
  var sentinel = document.getElementById('sk-scroll-sentinel');
  var statusEl = document.getElementById('sk-scroll-status');
  if (!grid || !sentinel) return;

  function esc(v) {
    return String(v || '').replace(/[&<>"']/g, function(ch){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
    });
  }
  function fmtDate(d) {
    if (!d) return '';
    try {
      return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) { return ''; }
  }
  function getCatStyle(name) {
    var lower = String(name || '').trim().toLowerCase();
    var meta = null;
    for (var k in catMeta) {
      if (Object.prototype.hasOwnProperty.call(catMeta, k) && k.trim().toLowerCase() === lower) {
        meta = catMeta[k]; break;
      }
    }
    var cKey = (meta && meta.color) ? meta.color : 'blue';
    return { palette: colorMap[cKey] || colorMap.blue, badgeLabel: (meta && meta.badgeLabel) || '' };
  }
  function buildCard(post) {
    var href = '/blog/' + encodeURIComponent(post.slug || '');
    var imgUrl = post.coverImage && post.coverImage.url ? post.coverImage.url : '';
    var imgAlt = (post.coverImage && post.coverImage.alt) || post.title || '';
    var imgHtml = imgUrl
      ? '<img class="sk-card-img" src="' + esc(imgUrl) + '" alt="' + esc(imgAlt) + '" width="' + Number((post.coverImage && post.coverImage.width) || 1200) + '" height="' + Number((post.coverImage && post.coverImage.height) || 630) + '" loading="lazy" />'
      : '<div class="sk-card-img" style="display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#1e3a8a,#f59e0b);color:#fff;font-weight:800;">SOLARKITS</div>';
    var catName = post.category || 'Solar Guides';
    var st = getCatStyle(catName);
    var chip = '<span class="sk-chip" style="background:' + st.palette.bg + ';color:' + st.palette.text + ';border-color:' + st.palette.border + ';">' + esc(catName) + (st.badgeLabel ? ' • ' + esc(st.badgeLabel) : '') + '</span>';
    return '<article class="sk-card">' +
      '<a href="' + href + '" aria-label="' + esc(post.title) + '">' + imgHtml + '</a>' +
      '<div style="padding:14px 16px;flex:1;display:flex;flex-direction:column;">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:0.74rem;color:#64748b;">' +
          chip +
          '<span>' + esc(fmtDate(post.publishedAt)) + ' • ' + Number(post.readTimeMinutes || 1) + 'm read</span>' +
        '</div>' +
        '<h2 class="sk-line-2" style="font-size:1.02rem;line-height:1.35;margin:0 0 6px;color:#0f172a;">' +
          '<a href="' + href + '" style="color:#0f172a;">' + esc(post.title) + '</a>' +
        '</h2>' +
        '<p class="sk-line-2" style="font-size:0.84rem;line-height:1.5;color:#475569;margin:0 0 12px;flex:1;">' + esc(post.excerpt || '') + '</p>' +
        '<a href="' + href + '" style="font-size:0.84rem;font-weight:700;color:#253880;">Read Full Guide →</a>' +
      '</div>' +
    '</article>';
  }

  function loadMore() {
    if (loading || currentPage >= totalPages) return;
    loading = true;
    if (statusEl) statusEl.textContent = 'Loading more articles…';
    var nextPage = currentPage + 1;
    var qs = '?page=' + nextPage + '&limit=' + limit;
    if (activeCategory) qs += '&category=' + encodeURIComponent(activeCategory);
    if (searchQuery) qs += '&search=' + encodeURIComponent(searchQuery);

    fetch('/api/public/blogs' + qs)
      .then(function(r){ return r.json(); })
      .then(function(json){
        var data = json && json.data ? json.data : {};
        if (data.categoryMeta) catMeta = data.categoryMeta;
        var list = Array.isArray(data.items) ? data.items : [];
        if (list.length) {
          var frag = document.createElement('div');
          frag.innerHTML = list.map(buildCard).join('');
          while (frag.firstChild) grid.appendChild(frag.firstChild);
        }
        currentPage = Number((data.pagination && data.pagination.page) || nextPage);
        totalPages = Number((data.pagination && data.pagination.pages) || totalPages);
        if (currentPage >= totalPages || !list.length) {
          if (observer) observer.disconnect();
          sentinel.innerHTML = '<span>All ' + Number((data.pagination && data.pagination.total) || totalCount) + ' articles loaded</span>';
        } else if (statusEl) {
          statusEl.textContent = 'Scroll for more articles…';
        }
      })
      .catch(function(){
        if (statusEl) statusEl.textContent = 'Could not load more articles. Scroll again to retry.';
      })
      .finally(function(){ loading = false; });
  }

  var observer = null;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(function(entries){
      if (entries.some(function(e){ return e.isIntersecting; })) loadMore();
    }, { rootMargin: '260px 0px' });
    observer.observe(sentinel);
  }
})();
</script>` : ''}`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${esc(canonical)}" />
  <link rel="icon" type="image/png" href="${SITE_URL}/favicon.png?v=2" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="SolarKits India" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${SITE_URL}/og-image.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${SITE_URL}/og-image.jpg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <script type="application/ld+json">${safeJsonLd(schema)}</script>
  ${renderGa4AndConsentHead()}
  <style>${SHARED_STYLES}</style>
</head>
<body>
  ${renderHeader('blog')}
  <main class="sk-wrap">
    <section style="background:linear-gradient(135deg,#0f172a 0%,#253880 100%);color:#fff;border-radius:20px;padding:36px 28px;margin-bottom:28px;">
      <div style="font-size:0.78rem;font-weight:700;letter-spacing:0.1em;color:#fbbf24;text-transform:uppercase;margin-bottom:8px;">SOLARKITS KNOWLEDGE &amp; SEO BLOG</div>
      <h1 style="margin:0 0 10px;font-size:clamp(1.6rem,3.5vw,2.4rem);line-height:1.2;">Solar EPC Guides, Technical Insights &amp; Market Updates</h1>
      <p style="margin:0 0 18px;color:#cbd5e1;max-width:720px;font-size:0.96rem;">Practical guides for EPC contractors, solar dealers, and project owners across India.</p>
      <form method="GET" action="/blog" style="display:flex;gap:10px;max-width:480px;flex-wrap:wrap;">
        <input type="text" name="search" value="${esc(search)}" placeholder="Search guides (e.g. On-Grid, PM Surya Ghar, DCR)..." style="flex:1;min-width:220px;padding:10px 14px;border-radius:10px;border:none;font-size:0.9rem;" />
        <button type="submit" style="padding:10px 18px;border-radius:10px;border:none;background:#f59e0b;color:#0f172a;font-weight:800;cursor:pointer;">Search</button>
      </form>
    </section>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:24px;">${catFilters}</div>
    ${cardsHtml}
    ${infiniteScrollHtml}
  </main>
  ${renderFooter()}
  ${renderDpdpCookieWidget()}
</body>
</html>`;
}

function renderBlogDetailHtml({ post, relatedPosts = [] }) {
  const canonical = post.canonicalUrl || `${SITE_URL}/blog/${post.slug}`;
  const seoTitle = post.metaTitle || `${post.title} | SolarKits India`;
  const seoDesc = post.metaDescription || post.excerpt || post.title;
  const rawCoverUrl = String(post.coverImage?.url || '').trim();
  const ogImage = rawCoverUrl
    ? rawCoverUrl.startsWith('/') ? `${SITE_URL}${rawCoverUrl}` : rawCoverUrl
    : `${SITE_URL}/og-image.jpg`;

  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: post.title,
      description: seoDesc,
      image: ogImage,
      datePublished: post.publishedAt ? new Date(post.publishedAt).toISOString() : new Date(post.createdAt).toISOString(),
      dateModified: new Date(post.updatedAt || post.publishedAt || Date.now()).toISOString(),
      author: { '@type': 'Person', name: post.authorName || 'SolarKits Editorial Team' },
      publisher: {
        '@type': 'Organization',
        name: 'Solarkits Platform India',
        logo: { '@type': 'ImageObject', url: `${SITE_URL}/favicon.png` },
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      keywords: Array.isArray(post.tags) && post.tags.length ? post.tags.join(', ') : post.primaryKeyword || undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
        { '@type': 'ListItem', position: 3, name: post.title, item: canonical },
      ],
    },
  ];

  if (Array.isArray(post.faqs) && post.faqs.length > 0) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: post.faqs.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    });
  }

  const coverHtml = post.coverImage?.url
    ? `<figure style="margin:20px 0 28px;">
         <img src="${esc(post.coverImage.url)}" alt="${esc(post.coverImage.alt || post.title)}" width="${Number(post.coverImage.width || 1200)}" height="${Number(post.coverImage.height || 630)}" fetchpriority="high" style="width:100%;height:auto;max-height:480px;object-fit:cover;border-radius:16px;border:1px solid #e2e8f0;" />
       </figure>`
    : '';

  const productLinksHtml =
    Array.isArray(post.relatedProducts) && post.relatedProducts.length > 0
      ? `<aside style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:18px 20px;margin:28px 0;">
           <div style="font-weight:800;color:#1e3a8a;margin-bottom:10px;font-size:0.95rem;">Explore Related SolarKits Solutions</div>
           <div style="display:flex;flex-wrap:wrap;gap:10px;">
             ${post.relatedProducts
               .map((p) => `<a class="sk-cta-btn" href="${esc(p.url)}">${esc(p.label)} →</a>`)
               .join('')}
           </div>
         </aside>`
      : `<aside style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:18px 20px;margin:28px 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
           <div>
             <div style="font-weight:800;color:#1e3a8a;">Ready to source pre-engineered Solar Kits?</div>
             <div style="font-size:0.86rem;color:#334155;">Check live Kit Availability &amp; Pan-India PIN Code Serviceability on one platform.</div>
           </div>
           <a class="sk-cta-btn" href="${STORE_URL}/shop">Check Store Pricing →</a>
         </aside>`;

  const faqHtml =
    Array.isArray(post.faqs) && post.faqs.length > 0
      ? `<section style="margin-top:36px;">
           <h2 style="font-size:1.35rem;margin-bottom:14px;color:#0f172a;">Frequently Asked Questions</h2>
           ${post.faqs
             .map(
               (f) => `<details class="sk-faq"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`
             )
             .join('')}
         </section>`
      : '';

  const relatedHtml =
    relatedPosts.length > 0
      ? `<section style="margin-top:44px;padding-top:28px;border-top:1px solid #e2e8f0;">
           <h2 style="font-size:1.25rem;margin:0 0 18px;color:#0f172a;">Related Articles</h2>
           <div class="sk-grid">${relatedPosts
             .map(
               (r) => `<article class="sk-card">
                 <div style="padding:16px 18px;">
                   <span class="sk-chip" style="margin-bottom:8px;">${esc(r.category || 'Solar Guides')}</span>
                   <h3 style="font-size:1rem;margin:6px 0 8px;"><a href="/blog/${esc(r.slug)}" style="color:#0f172a;">${esc(r.title)}</a></h3>
                   <p style="font-size:0.84rem;color:#475569;margin:0 0 10px;">${esc(r.excerpt || '')}</p>
                   <a href="/blog/${esc(r.slug)}" style="font-size:0.82rem;font-weight:700;">Read Article →</a>
                 </div>
               </article>`
             )
             .join('')}</div>
         </section>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(seoTitle)}</title>
  <meta name="description" content="${esc(seoDesc)}" />
  <meta name="robots" content="${esc(post.robots || 'index, follow')}" />
  <link rel="canonical" href="${esc(canonical)}" />
  <link rel="icon" type="image/png" href="${SITE_URL}/favicon.png?v=2" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="SolarKits India" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:title" content="${esc(seoTitle)}" />
  <meta property="og:description" content="${esc(seoDesc)}" />
  <meta property="og:image" content="${esc(ogImage)}" />
  <meta property="article:published_time" content="${post.publishedAt ? new Date(post.publishedAt).toISOString() : ''}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(seoTitle)}" />
  <meta name="twitter:description" content="${esc(seoDesc)}" />
  <meta name="twitter:image" content="${esc(ogImage)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <script type="application/ld+json">${safeJsonLd(schemas)}</script>
  ${renderGa4AndConsentHead()}
  <style>${SHARED_STYLES}</style>
</head>
<body>
  ${renderHeader('blog')}
  <main class="sk-article-wrap">
    <nav aria-label="Breadcrumb" style="font-size:0.82rem;color:#64748b;margin-bottom:14px;">
      <a href="${SITE_URL}/">Home</a> &nbsp;/&nbsp; <a href="/blog">Blog</a> &nbsp;/&nbsp; <span>${esc(post.title)}</span>
    </nav>

    <article style="background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:clamp(20px,4vw,38px);box-shadow:0 8px 25px rgba(15,23,42,0.04);">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <span class="sk-chip">${esc(post.category || 'Solar Guides')}</span>
        <span style="font-size:0.82rem;color:#64748b;">By <strong>${esc(post.authorName || 'SolarKits Editorial Team')}</strong></span>
        <span style="font-size:0.82rem;color:#64748b;">• ${fmtDate(post.publishedAt)}</span>
        <span style="font-size:0.82rem;color:#64748b;">• ${Number(post.readTimeMinutes || 1)} min read</span>
      </div>

      <h1 style="margin:0 0 12px;font-size:clamp(1.65rem,3.6vw,2.45rem);line-height:1.2;color:#0f172a;">${esc(post.title)}</h1>
      ${post.excerpt ? `<p style="font-size:1.05rem;color:#475569;margin:0 0 18px;">${esc(post.excerpt)}</p>` : ''}

      ${coverHtml}
      <div class="sk-prose">${post.content || ''}</div>
      ${productLinksHtml}
      ${faqHtml}
    </article>

    ${relatedHtml}
  </main>
  ${renderFooter()}
  ${renderDpdpCookieWidget()}
</body>
</html>`;
}

function renderBlogNotFoundHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Article Not Found | SolarKits Blog</title>
  <meta name="robots" content="noindex, follow" />
  <style>${SHARED_STYLES}</style>
</head>
<body>
  ${renderHeader('blog')}
  <main class="sk-article-wrap" style="text-align:center;padding:80px 20px;">
    <h1 style="font-size:2rem;margin-bottom:8px;">Blog Article Not Found</h1>
    <p style="color:#475569;margin-bottom:20px;">The article you are looking for may have moved or is not published yet.</p>
    <a class="sk-cta-btn" href="/blog">Browse All Blogs →</a>
  </main>
  ${renderFooter()}
</body>
</html>`;
}

module.exports = {
  renderBlogIndexHtml,
  renderBlogDetailHtml,
  renderBlogNotFoundHtml,
};
