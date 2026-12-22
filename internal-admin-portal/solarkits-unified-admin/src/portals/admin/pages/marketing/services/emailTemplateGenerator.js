/**
 * SolarKits Executive Email Template Generator
 * Clean Architectural 590px Responsive Table Layout
 * Modeled on modern B2B hardware showcase emails for Desktop, Mobile, Gmail & Outlook
 */

export const OFFICIAL_SOLARKITS_LOGO_URL =
  'https://res.cloudinary.com/dggmbagax/image/upload/v1795252066/solarkits/branding/solarkits_official_logo.png';

export const DEFAULT_HERO_BANNER_URL =
  'https://res.cloudinary.com/dggmbagax/image/upload/v1795868944/solarkits/marketing-creatives/hero-banners/solarkits_default_hero_banner_1_2_3kw.jpg';

export const SOLARKITS_MEDIA_ASSETS = {
  defaultHeroBanner: DEFAULT_HERO_BANNER_URL,
  socialIcons: {
    linkedin:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859042/solarkits/marketing-creatives/boss-suite/social_linkedin.png',
    instagram:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859043/solarkits/marketing-creatives/boss-suite/social_instagram.png',
    youtube:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859044/solarkits/marketing-creatives/boss-suite/social_youtube.png',
    facebook:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859045/solarkits/marketing-creatives/boss-suite/social_facebook.png',
    whatsapp:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859046/solarkits/marketing-creatives/boss-suite/social_whatsapp.png',
    website:
      'https://res.cloudinary.com/dggmbagax/image/upload/v1795859046/solarkits/marketing-creatives/boss-suite/social_website.png'
  },
  socialUrls: {
    linkedin: 'https://www.linkedin.com/in/solarkits-energy'
  }
};

export function groupPlatformLinks(platformLinks = []) {
  const list = Array.isArray(platformLinks) ? platformLinks : [];
  const groupsMap = new Map();
  list.forEach((item) => {
    if (!item || !item.url || item.is_active === false) return;
    const grpName = item.category || 'Platform Links';
    if (!groupsMap.has(grpName)) groupsMap.set(grpName, []);
    groupsMap.get(grpName).push({
      key: item.key || item.url,
      url: item.url,
      label: item.label || item.url,
      category: grpName,
      open_in_new_tab: item.open_in_new_tab !== false
    });
  });
  return Array.from(groupsMap.entries()).map(([group, items]) => ({ group, items }));
}

export const COLOR_PALETTES = [
  {
    id: 'royal_navy',
    name: 'SolarKits Royal Navy + Orange',
    themeColor: '#1E3A8A',
    accentColor: '#F59E0B',
    stripColor: '#EA580C',
    softBg: '#EFF6FF'
  },
  {
    id: 'eco_teal',
    name: 'Architectural Teal + Coral',
    themeColor: '#006272',
    accentColor: '#0D9488',
    stripColor: '#F97316',
    softBg: '#F0FDFA'
  },
  {
    id: 'slate_gold',
    name: 'Executive Slate + Solar Gold',
    themeColor: '#0F172A',
    accentColor: '#F59E0B',
    stripColor: '#D97706',
    softBg: '#FFFBEB'
  }
];

export const DEFAULT_EMAIL_SECTIONS = [
  { id: 'banner', label: 'Hero Title & Visual Animation', desc: 'Clean editorial headline + animated hero illustration or video' },
  { id: 'pitch', label: 'Intro Narrative & Tagline', desc: 'Centered value statement, sign-off line & copy' },
  { id: 'primary_cta', label: 'Primary Action CTA', desc: 'Centered clean rounded action button' },
  { id: 'system_showcase', label: 'Zigzag System Lineup', desc: '3 alternating left/right solar kit showcase cards' },
  { id: 'products', label: 'Selected Catalog Solar Kits', desc: 'Live campaign kits with pricing & MOQ specs' },
  { id: 'coupon', label: 'Promo Coupon Voucher', desc: 'Minimalist discount voucher badge' },
  { id: 'intelligence', label: 'Portal & Phone Animation', desc: 'Smart SolarKits portal + mobile showcase GIF' },
  { id: 'benefit_cards', label: 'Trust Metrics & Highlights', desc: '3-column impact metric cards & partner benefits' },
  { id: 'closing_pitch', label: 'Dual Action Buttons', desc: 'Side-by-side Datasheet & Store CTA buttons' },
  { id: 'custom_ctas', label: 'Additional Action Links', desc: 'Extra contact or brochure buttons' }
];

export const DEFAULT_SECTIONS_ORDER = [
  'banner',
  'pitch',
  'primary_cta',
  'system_showcase',
  'products',
  'coupon',
  'intelligence',
  'benefit_cards',
  'closing_pitch',
  'custom_ctas'
];

export const CLOUDINARY_PURPOSE_BANNERS = {
  pm_surya_ghar: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939040/solarkits/marketing-creatives/hero-banners/pm_surya_ghar.jpg',
  commercial_kits: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939041/solarkits/marketing-creatives/hero-banners/commercial_kits.jpg',
  epc_franchise: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939042/solarkits/marketing-creatives/hero-banners/epc_franchise.jpg',
  three_systems: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795252068/solarkits/branding/solarkits_hero_three_systems.png'
};

/**
 * Convert live MongoDB combo kits into zigzag system showcase tier cards.
 */
export function buildSystemTiersFromKits(kits = [], fallbackDestUrl = '') {
  const list = Array.isArray(kits) ? kits : [];
  return list.slice(0, 3).map((k) => {
    const cap = k.capacity ? `${k.capacity} kW` : '';
    const sysType = k.system_type || k.category_name || 'SOLAR KIT';
    return {
      kitId: String(k.id || k._id || ''),
      eyebrow: [cap, sysType].filter(Boolean).join(' • ').toUpperCase(),
      title: k.tender_name || k.name || 'Solar Combo Kit',
      desc: k.tender_description || k.description || k.sub_title || '',
      badge: cap || k.project_range || 'Explore Kit',
      imageUrl: k.tender_image_url || k.kit_image || k.image || '',
      ctaUrl: fallbackDestUrl || ''
    };
  });
}

export const DEFAULT_EXECUTIVE_CREATIVE = {
  logoUrl: OFFICIAL_SOLARKITS_LOGO_URL,
  headerTagline: '',
  headline: '',
  subheading: '',
  themeColor: '#1E3A8A',
  accentColor: '#F59E0B',
  stripColor: '#EA580C',
  contactPhone: '',
  contactEmail: '',
  contactWebsite: 'solarkits.in',
  categoryTag: '',
  h1Title: '',
  customBodyText: '',
  primaryCtaText: '',
  destinationUrl: '',
  mediaType: 'image', // 'banner' | 'image' | 'video'
  heroImageUrl: DEFAULT_HERO_BANNER_URL,
  videoUrl: '',
  videoPosterUrl: '',
  sectionsOrder: DEFAULT_SECTIONS_ORDER,
  showcaseHeading: 'Featured Solar Systems',
  showcaseSubheading: '',
  systemTiers: [],
  intelligenceHeading: '',
  intelligenceText: '',
  intelligenceImageUrl: '',
  trustMetrics: [],
  valuePills: [],
  bulletPoints: [],
  closingPitch: '',
  secondaryCtaText: '',
  secondaryCtaUrl: '',
  secondaryCtaIsPdf: false,
  primaryDualCtaText: '',
  primaryDualCtaUrl: '',
  primaryDualCtaIsPdf: false,
  footerTitle: 'SOLARKITS INDIA',
  footerTagline: '',
  footerAddress: '© 2026 SolarKits (India) Pvt. Ltd.',
  unsubscribeBtnText: 'Unsubscribe',
  footerDisclaimer: ''
};

/**
 * Resolves a contextual email & WhatsApp creative payload purely from live MongoDB Purpose, Sub-Heading, Platform Profile & Kits.
 */
export function buildCreativeFromPurposeSubHeading(
  purposeId,
  subHeadingLabelOrKey,
  purposeConfigs = [],
  subHeadingCatalog = [],
  platformProfile = null,
  liveKits = []
) {
  const purposeDoc =
    (Array.isArray(purposeConfigs) ? purposeConfigs : []).find(
      (p) => p.purpose_id === purposeId || p.id === purposeId
    ) || null;

  const targetSub = String(subHeadingLabelOrKey || '').trim();
  const findSubMatch = (list = []) =>
    list.find(
      (s) =>
        s &&
        (s.key === targetSub ||
          String(s.label || '').toLowerCase() === targetSub.toLowerCase())
    );

  const subDoc =
    findSubMatch(purposeDoc?.sub_headings || []) ||
    findSubMatch(Array.isArray(subHeadingCatalog) ? subHeadingCatalog : []) ||
    null;

  const bannerUrl =
    subDoc?.hero_banner_url ||
    purposeDoc?.hero_banner_url ||
    platformProfile?.defaultBannerUrl ||
    DEFAULT_HERO_BANNER_URL;

  const contactPhone = platformProfile?.contactPhone || '';
  const brandEmail = platformProfile?.brandEmail || '';
  const brandWebsite = platformProfile?.websiteUrl || 'https://solarkits.in/';
  const waUrl = platformProfile?.whatsappUrl || '';
  const trustMetrics = Array.isArray(platformProfile?.trustMetrics) ? platformProfile.trustMetrics.slice(0, 3) : [];

  const configuredCtas = Array.isArray(purposeDoc?.cta_buttons) ? purposeDoc.cta_buttons : [];
  const defaultCtaItem = configuredCtas.find((b) => b?.is_default) || configuredCtas[0] || null;

  const headline =
    subDoc?.email_heading ||
    purposeDoc?.email_heading ||
    purposeDoc?.label ||
    '';
  const subheading =
    subDoc?.hero_subtitle ||
    purposeDoc?.hero_subtitle ||
    purposeDoc?.description ||
    '';
  const promoBadge = subDoc?.promo_badge || purposeDoc?.promo_badge || '';
  const bodyText =
    subDoc?.body_intro ||
    purposeDoc?.body_intro ||
    '';
  const highlightPoints =
    (Array.isArray(subDoc?.highlight_points) && subDoc.highlight_points.length > 0
      ? subDoc.highlight_points
      : purposeDoc?.highlight_points) || [];
  const ctaText =
    defaultCtaItem?.label ||
    subDoc?.cta_text ||
    purposeDoc?.cta_text ||
    purposeDoc?.default_cta ||
    '';
  const destinationUrl =
    defaultCtaItem?.target_url ||
    subDoc?.destination_url ||
    purposeDoc?.destination_url ||
    waUrl ||
    brandWebsite;
  const themeColor = subDoc?.primary_color || purposeDoc?.primary_color || '#1E3A8A';
  const accentColor = subDoc?.accent_color || purposeDoc?.accent_color || '#F59E0B';

  const subjectPrefix = subDoc?.subject_prefix || purposeDoc?.subject_prefix || 'SolarKits:';
  const emailSubject = `${subjectPrefix} ${headline}`.trim();

  const waBody =
    subDoc?.wa_body ||
    purposeDoc?.wa_body ||
    (headline ? `*${headline}*\n\nHello {{name}},\n\n${bodyText || ''}\n\nVisit: ${destinationUrl}` : '');

  const normalizedCtaButtons = configuredCtas
    .filter((b) => b && (b.label || b.target_url))
    .map((b) => ({
      id: b.button_key || b.label,
      text: b.label,
      url: b.target_url,
      isPdf: /\.pdf(\?|$)/i.test(String(b.target_url || ''))
    }));

  const dynamicTiers = buildSystemTiersFromKits(liveKits, destinationUrl);

  const waButtons = [];
  if (ctaText && destinationUrl) {
    waButtons.push({ id: 'btn_1', type: 'url', text: ctaText.replace(/\s*→$/, '').slice(0, 25), url: destinationUrl });
  }
  if (platformProfile?.whatsappNumber || contactPhone) {
    waButtons.push({
      id: 'btn_2',
      type: 'call',
      text: 'Call SolarKits Desk',
      phone: platformProfile?.whatsappNumber ? `+${String(platformProfile.whatsappNumber).replace(/^\+/, '')}` : contactPhone
    });
  }

  return {
    resolvedSubHeading: subDoc?.label || purposeDoc?.default_sub_heading || targetSub || '',
    emailSubject,
    emailPreviewText: subheading,
    ctaText,
    destinationUrl,
    customCreative: {
      ...DEFAULT_EXECUTIVE_CREATIVE,
      logoUrl: platformProfile?.logoUrl || OFFICIAL_SOLARKITS_LOGO_URL,
      contactPhone,
      contactEmail: brandEmail,
      contactWebsite: brandWebsite,
      footerAddress: platformProfile?.footerAddress || DEFAULT_EXECUTIVE_CREATIVE.footerAddress,
      intelligenceHeading: platformProfile?.defaultIntelligenceHeading || '',
      intelligenceText: platformProfile?.defaultIntelligenceText || '',
      themeColor,
      accentColor,
      stripColor: accentColor,
      headerTagline: promoBadge,
      categoryTag: promoBadge,
      headline,
      subheading,
      h1Title: promoBadge || subDoc?.label || purposeDoc?.label || '',
      customBodyText: bodyText,
      bulletPoints: highlightPoints,
      primaryCtaText: ctaText,
      destinationUrl,
      ctaButtons: normalizedCtaButtons,
      systemTiers: dynamicTiers,
      mediaType: 'image',
      heroImageUrl: bannerUrl,
      heroImageCleared: false,
      trustMetrics
    },
    whatsappCreative: {
      body: waBody,
      mediaType: bannerUrl ? 'image' : 'none',
      mediaDetails: bannerUrl
        ? { url: bannerUrl, name: `${subDoc?.key || purposeId || 'solar'}_banner.jpg`, size: 'CDN Banner' }
        : null,
      footerText: subDoc?.wa_footer || purposeDoc?.wa_footer || (contactPhone ? `${platformProfile?.brandName || 'SolarKits'} | ${contactPhone}` : platformProfile?.brandName || 'SolarKits'),
      buttons: waButtons
    }
  };
}

const normalizeActionUrl = (rawUrl, fallback = 'https://solarkits.in/') => {
  const val = String(rawUrl || '').trim();
  if (!val) return fallback;
  if (/^({{.*}}|https?:\/\/|mailto:|tel:|#)/i.test(val)) return val;
  return `https://${val}`;
};

const escapeHtmlAttr = (str = '') =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const isPdfDownloadUrl = (rawUrl = '') => /\.pdf(\?|$)/i.test(String(rawUrl || '').trim());

export const findPlatformLinkMeta = (rawUrl = '', platformLinks = []) => {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;
  const list = Array.isArray(platformLinks) ? platformLinks : [];
  for (const item of list) {
    if (!item) continue;
    if (Array.isArray(item.items)) {
      const found = item.items.find((sub) => sub?.url === clean);
      if (found) return { group: item.group || item.category || 'Platform Links', ...found };
    } else if (item.url === clean) {
      return { group: item.category || 'Platform Links', ...item };
    }
  }
  return null;
};

const extractYoutubeVideoId = (rawUrl) => {
  const str = String(rawUrl || '').trim();
  if (!str) return null;
  const match = str.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
};

const formatMultilineHtml = (text) =>
  String(text || '')
    .trim()
    .replace(/\r?\n/g, '<br />');

/**
 * Generates clean, breathable 590px responsive HTML modeled after the boss's reference email.
 */
export function generateResponsiveEmailHtml(formData = {}) {
  const cr = { ...DEFAULT_EXECUTIVE_CREATIVE, ...(formData.customCreative || {}) };
  if (typeof cr.heroImageUrl === 'string' && cr.heroImageUrl.includes('solarkits_default_hero_banner.jpg')) {
    cr.heroImageUrl = DEFAULT_HERO_BANNER_URL;
  } else if (!cr.heroImageUrl && !cr.heroImageCleared) {
    cr.heroImageUrl = DEFAULT_HERO_BANNER_URL;
  }
  const primaryCol = cr.themeColor || '#1E3A8A';
  const accentCol = cr.stripColor || '#EA580C';
  const subject = formData.emailSubject || cr.headline || formData.campaignName || 'SolarKits Campaign Update';
  const preheader =
    formData.emailPreviewText ||
    cr.subheading ||
    '';
  const ctaButtons =
    Array.isArray(cr.ctaButtons) && cr.ctaButtons.length > 0 ? cr.ctaButtons : formData.ctaButtons || [];
  const firstCtaBtn = Array.isArray(ctaButtons) && ctaButtons.length > 0 ? ctaButtons[0] : null;
  const primaryCta = firstCtaBtn?.text || formData.ctaText || cr.primaryCtaText || '';
  const destUrl = normalizeActionUrl(
    firstCtaBtn?.url || formData.destinationUrl || cr.destinationUrl,
    'https://solarkits.in/'
  );
  const primaryIsPdf = Boolean(firstCtaBtn?.isPdf || isPdfDownloadUrl(destUrl));
  const couponCode = String(formData.couponCode || '').trim();
  const hasCoupon = Boolean(formData.hasCoupon && couponCode);

  const numericDiscount = Number(formData.discountValue || 0);
  const discountStr =
    numericDiscount > 0
      ? formData.discountType === 'percent'
        ? `${numericDiscount}% OFF`
        : `₹${numericDiscount.toLocaleString('en-IN')} OFF`
      : 'Special Partner Discount';

  const safeLogoUrl = normalizeActionUrl(cr.logoUrl || OFFICIAL_SOLARKITS_LOGO_URL, OFFICIAL_SOLARKITS_LOGO_URL);
  const safeWebsiteHref = normalizeActionUrl(cr.contactWebsite, 'https://solarkits.in/');
  const safeLinkedinHref = normalizeActionUrl(cr.contactLinkedin, SOLARKITS_MEDIA_ASSETS.socialUrls.linkedin);
  const safeEmail = cr.contactEmail || '';
  const safePhone = cr.contactPhone || '';

  const systemTiers =
    Array.isArray(cr.systemTiers) && cr.systemTiers.length > 0
      ? cr.systemTiers
      : (formData.previewProducts || formData.selectedKitObjects || []).slice(0, 3).map((k) => ({
        kitId: k.id || k._id || '',
        eyebrow: k.is_govt_tender
          ? `${k.primary_badge || 'GOVT. TENDER'}${k.target_state ? ` • ${k.target_state}` : ''}`
          : [k.system_type || k.category_name || 'SOLAR KIT', k.brand_name].filter(Boolean).join(' • ').toUpperCase(),
        title: k.tender_name || k.name || 'Solar Combo Kit',
        desc: k.tender_description || k.description || k.sub_title || 'Pre-engineered Tier-1 solar kit ready for regional dispatch.',
        badge: k.capacity ? `${k.capacity} kW` : k.project_range || 'Explore Kit',
        imageUrl: k.tender_image_url || k.kit_image || k.image || '',
        ctaUrl: destUrl
      }));
  const trustMetrics = Array.isArray(cr.trustMetrics) ? cr.trustMetrics : [];
  const previewProducts = formData.previewProducts || formData.selectedKitObjects || [];

  const sectionsOrder =
    Array.isArray(cr.sectionsOrder) && cr.sectionsOrder.length > 0 ? cr.sectionsOrder : DEFAULT_SECTIONS_ORDER;

  // Render hero visual: Clean centered headline + manually uploaded photo / GIF / video poster
  const renderHeroVisualHtml = () => {
    if (cr.mediaType === 'video' && cr.videoUrl) {
      const videoHref = normalizeActionUrl(cr.videoUrl, destUrl);
      const ytId = extractYoutubeVideoId(videoHref);
      const posterSrc = ytId
        ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
        : normalizeActionUrl(cr.videoPosterUrl, '');
      return `
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
          ${posterSrc
          ? `
          <tr>
            <td align="center" style="padding: 8px 16px 4px;">
              <a href="${videoHref}" data-cta-slot="hero_video" data-cta-label="Hero Video Poster" target="_blank" style="display: block; text-decoration: none; border-radius: 10px; overflow: hidden; border: 1px solid #e2e8f0;">
                <img src="${posterSrc}" alt="Watch SolarKits Explainer Video" width="558" style="width: 100%; max-width: 558px; height: auto; display: block; border: 0;" />
              </a>
            </td>
          </tr>
          `
          : ''
        }
          <tr>
            <td align="center" style="padding: 10px 16px 6px;">
              <a href="${videoHref}" data-cta-slot="hero_video_btn" data-cta-label="Watch Full Explainer Video" target="_blank" style="display: inline-block; padding: 8px 18px; border-radius: 20px; background-color: #f1f5f9; border: 1px solid #cbd5e1; color: ${primaryCol}; font-size: 12px; font-weight: 800; text-decoration: none; font-family: Arial, Helvetica, sans-serif;">
                ▶ Watch Full Explainer Video
              </a>
            </td>
          </tr>
        </table>
      `;
    }

    const mediaSrc = normalizeActionUrl(cr.heroImageUrl, '');

    if (mediaSrc) {
      return `
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
          <tr>
            <td align="center" style="padding: 6px 0 4px;">
              <a href="${destUrl}" data-cta-slot="hero_banner" data-cta-label="Hero Banner Visual" target="_blank" style="display: block; text-decoration: none;">
                <img src="${mediaSrc}" alt="${cr.headline || 'SolarKits Systems Showcase'}" width="590" style="width: 100%; max-width: 590px; height: auto; display: block; border: 0; border-radius: 6px; margin: 0 auto;" />
              </a>
            </td>
          </tr>
        </table>
      `;
    }

    return '';
  };

  // Render alternating zigzag system showcase cards
  const renderZigzagTiersHtml = () => {
    if (!systemTiers || systemTiers.length === 0) return '';
    const rowsHtml = systemTiers
      .map((tier, idx) => {
        const isImageRight = idx % 2 === 0;
        const imgUrl = normalizeActionUrl(tier.imageUrl, '');
        const tierHref = normalizeActionUrl(tier.ctaUrl || destUrl, destUrl);
        const tierLabel = escapeHtmlAttr(tier.title || `Kit #${idx + 1}`);
        const tierDlAttr = tier.isPdf || isPdfDownloadUrl(tierHref) ? ' data-cta-dl="1"' : '';

        const textCell = `
          <td width="${imgUrl ? '50%' : '100%'}" valign="middle" class="stack-col" style="width: ${imgUrl ? '50%' : '100%'}; padding: 14px 16px; text-align: left; vertical-align: middle;">
            <p style="margin: 0 0 4px; font-size: 11px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif;">
              ${tier.eyebrow || 'SOLAR SERIES'}
            </p>
            <h3 style="margin: 0 0 8px; font-size: 20px; line-height: 26px; font-weight: 700; color: #1f2937; font-family: Arial, Helvetica, sans-serif;">
              ${tier.title}
            </h3>
            <p style="margin: 0 0 14px; font-size: 13px; line-height: 20px; color: #4b5563; font-family: Arial, Helvetica, sans-serif;">
              ${tier.desc}
            </p>
            <table role="presentation" cellspacing="0" cellpadding="0" border="0">
              <tr>
                <td align="center" bgcolor="${primaryCol}" style="background-color: ${primaryCol}; border-radius: 6px; padding: 7px 18px;">
                  <a href="${tierHref}" data-cta-slot="kit_card_${idx + 1}" data-cta-label="${tierLabel} (${escapeHtmlAttr(tier.badge || 'Explore')})"${tierDlAttr} target="_blank" style="font-size: 12px; font-weight: 700; color: #ffffff !important; text-decoration: none; font-family: Arial, Helvetica, sans-serif; display: inline-block;">
                    ${tier.badge || 'Explore Series'}
                  </a>
                </td>
                <td style="padding-left: 10px;">
                  <a href="${tierHref}" data-cta-slot="kit_card_specs_${idx + 1}" data-cta-label="${tierLabel} — View Specs"${tierDlAttr} target="_blank" style="font-size: 11.5px; font-weight: 700; color: ${primaryCol}; text-decoration: underline; font-family: Arial, Helvetica, sans-serif;">
                    ${tier.ctaText || creative.showcaseCtaText || 'View Components &amp; Specs'} →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        `;

        const imageCell = imgUrl
          ? `
          <td width="50%" valign="middle" align="center" class="stack-col" style="width: 50%; padding: 10px 8px; text-align: center; vertical-align: middle;">
            <a href="${tierHref}" data-cta-slot="kit_card_img_${idx + 1}" data-cta-label="${tierLabel} Photo"${tierDlAttr} target="_blank" style="display: block; text-decoration: none;">
              <img src="${imgUrl}" alt="${tier.title}" width="260" style="width: 100%; max-width: 260px; height: auto; display: block; border: 0; border-radius: 6px; margin: 0 auto;" />
            </a>
          </td>
        `
          : '';

        return `
          <tr>
            <td style="padding: 6px 8px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" dir="${isImageRight || !imgUrl ? 'ltr' : 'rtl'}" style="border-bottom: 1px solid #e2e8f0;">
                <tr dir="ltr">
                  ${!imgUrl ? textCell : isImageRight ? `${textCell}${imageCell}` : `${imageCell}${textCell}`}
                </tr>
              </table>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <tr>
        <td class="pad-mob" style="padding: 18px 20px 10px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
            <tr>
              <td align="center" style="padding: 8px 12px 6px; text-align: center;">
                <h2 style="margin: 0 0 6px; font-size: 20px; line-height: 26px; font-weight: 700; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif;">
                  ${cr.showcaseHeading || 'Find your kit.'}
                </h2>
                <p style="margin: 0 0 12px; font-size: 14px; line-height: 21px; color: #666666; font-family: Arial, Helvetica, sans-serif;">
                  ${cr.showcaseSubheading || 'From residential rooftops to commercial &amp; industrial plants.'}
                </p>
              </td>
            </tr>
            ${rowsHtml}
          </table>
        </td>
      </tr>
    `;
  };

  // Optional bullet highlights if user explicitly added custom points
  const points = (cr.bulletPoints || []).map((pt, idx) => {
    if (typeof pt === 'object' && pt.title) return pt;
    const str = String(pt);
    if (str.includes(':')) {
      const parts = str.split(':');
      return { title: parts[0].trim(), desc: parts.slice(1).join(':').trim() };
    }
    return { title: `Highlight ${idx + 1}`, desc: str.trim() };
  });

  const renderSectionHtml = (sectionId) => {
    switch (sectionId) {
      case 'banner':
        return `
          <!-- HERO TITLE & VISUAL -->
          ${cr.headline || cr.subheading
            ? `<tr>
            <td align="center" style="padding: 10px 24px 6px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              ${cr.headline
              ? `<h2 class="mobile-h2" style="margin: 0 0 6px; font-size: 20px; line-height: 27px; font-weight: 700; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif; text-align: center;">${cr.headline}</h2>`
              : ''
            }
              ${cr.subheading
              ? `<p style="margin: 0 auto 8px; max-width: 490px; font-size: 13px; line-height: 19px; color: #64748b; font-family: Arial, Helvetica, sans-serif; text-align: center;">${cr.subheading}</p>`
              : ''
            }
            </td>
          </tr>`
            : ''
          }
          <tr>
            <td align="center" style="background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              ${renderHeroVisualHtml()}
            </td>
          </tr>
        `;

      case 'pitch':
        if (!cr.categoryTag && !cr.customBodyText && !cr.h1Title) return '';
        return `
          <!-- INTRO NARRATIVE & TAGLINE -->
          <tr>
            <td class="pad-mob" align="center" style="padding: 16px 32px 8px; text-align: center; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
              ${cr.categoryTag
            ? `<p style="margin: 0 0 8px; font-size: 11px; letter-spacing: 1.8px; font-weight: 700; color: ${accentCol}; text-transform: uppercase; font-family: Arial, Helvetica, sans-serif;">${cr.categoryTag}</p>`
            : ''
          }
              ${cr.customBodyText
            ? `<p style="margin: 0 auto; max-width: 510px; font-size: 14px; line-height: 24px; color: #666666 !important; font-family: Arial, Helvetica, sans-serif; text-align: center;">${formatMultilineHtml(cr.customBodyText)}</p>`
            : ''
          }
              ${cr.h1Title
            ? `<p style="margin: 14px 0 0; font-size: 14px; line-height: 22px; font-weight: 600; color: ${primaryCol} !important; font-family: Arial, Helvetica, sans-serif; text-align: center;">${cr.h1Title}</p>`
            : ''
          }
            </td>
          </tr>
        `;

      case 'primary_cta':
        if (!primaryCta) return '';
        return `
          <!-- PRIMARY CTA BUTTON -->
          <tr>
            <td class="pad-mob" align="center" style="padding: 14px 20px 18px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin: 0 auto;">
                <tr>
                  <td align="center" bgcolor="${primaryCol}" style="border-radius: 5px; background-color: ${primaryCol}; text-align: center;">
                    <a href="${destUrl}" data-cta-slot="primary_cta" data-cta-label="${escapeHtmlAttr(primaryCta)}"${primaryIsPdf ? ' data-cta-dl="1"' : ''} target="_blank" style="font-size: 14px; line-height: 18px; font-weight: 700; color: #ffffff !important; text-decoration: none; padding: 12px 30px; border-radius: 5px; display: inline-block; background-color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif; text-align: center;">
                      ${primaryCta}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        `;

      case 'system_showcase':
        return renderZigzagTiersHtml();

      case 'products':
        if (!previewProducts || previewProducts.length === 0) return '';
        return `
          <!-- SELECTED LIVE SOLAR KITS -->
          <tr>
            <td class="pad-mob" style="padding: 14px 28px 10px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  <td align="center" style="padding-bottom: 12px; font-size: 12px; font-weight: 700; text-transform: uppercase; color: ${primaryCol}; letter-spacing: 1.4px; font-family: Arial, Helvetica, sans-serif;">
                    Featured Wholesale Kits (${previewProducts.length})
                  </td>
                </tr>
                ${previewProducts
            .map((k) => {
              const livePrice = Number(k.base_price || k.selling_price_cached || k.defaultPrice || k.price || 0);
              const priceLabel = livePrice > 0 ? `₹${livePrice.toLocaleString('en-IN')}` : 'Quote on Request';
              return `
                    <tr>
                      <td style="padding: 14px 18px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                          <tr>
                            <td style="font-size: 15px; font-weight: 700; color: #1f2937; font-family: Arial, Helvetica, sans-serif;">${k.name || 'Solar Combo Kit'}</td>
                            <td align="right" style="font-size: 14px; font-weight: 800; color: ${primaryCol}; white-space: nowrap; font-family: Arial, Helvetica, sans-serif;">${priceLabel}</td>
                          </tr>
                          <tr>
                            <td colspan="2" style="padding-top: 5px; font-size: 12px; line-height: 18px; color: #64748b; font-family: Arial, Helvetica, sans-serif;">
                              ${k.components_summary || k.sub_title || 'Tier-1 ALMM Certified Kit • 24-Hr Regional Depot Dispatch'}
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                    <tr><td height="10"></td></tr>
                  `;
            })
            .join('')}
              </table>
            </td>
          </tr>
        `;

      case 'coupon':
        if (!hasCoupon) return '';
        return `
          <!-- MINIMALIST PROMO VOUCHER -->
          <tr>
            <td class="pad-mob" style="padding: 12px 32px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #fffbeb; border: 1px dashed ${accentCol}; border-radius: 8px;">
                <tr>
                  <td align="center" style="padding: 14px 18px; text-align: center;">
                    <span style="font-size: 11px; font-weight: 700; color: ${accentCol}; text-transform: uppercase; letter-spacing: 1.2px; font-family: Arial, Helvetica, sans-serif;">Partner Wholesale Voucher</span>
                    <div style="font-size: 20px; font-weight: 900; color: #0f172a; font-family: monospace; margin: 4px 0;">${couponCode}</div>
                    <span style="font-size: 12px; color: #475569; font-weight: 600; font-family: Arial, Helvetica, sans-serif;">Save ${discountStr} at SolarKits Checkout</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        `;

      case 'intelligence': {
        const intelSrc = normalizeActionUrl(cr.intelligenceImageUrl, '');
        if (!cr.intelligenceHeading && !cr.intelligenceText && !intelSrc) return '';
        return `
          <!-- INTELLIGENCE & PORTAL SHOWCASE -->
          <tr>
            <td class="pad-mob" align="center" style="padding: 22px 26px 8px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              ${cr.intelligenceHeading
            ? `<h3 style="margin: 0 0 10px; font-size: 18px; line-height: 24px; font-weight: 700; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif; text-align: center;">${cr.intelligenceHeading}</h3>`
            : ''
          }
              ${cr.intelligenceText
            ? `<p style="margin: 0 auto ${intelSrc ? '14px' : '4px'}; max-width: 510px; font-size: 14px; line-height: 23px; color: #666666; font-family: Arial, Helvetica, sans-serif; text-align: center;">${formatMultilineHtml(cr.intelligenceText)}</p>`
            : ''
          }
              ${intelSrc
            ? `
              <a href="${destUrl}" data-cta-slot="portal_banner" data-cta-label="Portal & Phone Animation" target="_blank" style="display: block; text-decoration: none;">
                <img src="${intelSrc}" alt="SolarKits Portal & Mobile App Live Telemetry" width="560" style="width: 100%; max-width: 560px; height: auto; display: block; border: 0; margin: 0 auto;" />
              </a>
              `
            : ''
          }
            </td>
          </tr>
        `;
      }

      case 'benefit_cards': {
        const metricsHtml =
          trustMetrics.length > 0
            ? `
          <tr>
            <td class="pad-mob" style="padding: 16px 12px 10px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  ${trustMetrics
              .slice(0, 3)
              .map(
                (m) => `
                    <td width="33.33%" valign="top" class="stack-col" style="width: 33.33%; padding: 5px;">
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" bgcolor="${primaryCol}" style="background-color: ${primaryCol}; border-radius: 10px;">
                        <tr>
                          <td style="padding: 16px 14px; text-align: left; color: #ffffff;">
                            <div style="font-size: 19px; line-height: 24px; font-weight: 800; color: #ffffff; font-family: Arial, Helvetica, sans-serif; margin-bottom: 6px;">
                              ${m.value}
                            </div>
                            <div style="font-size: 11.5px; line-height: 16px; color: #e2e8f0; font-family: Arial, Helvetica, sans-serif;">
                              ${m.label}
                            </div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  `
              )
              .join('')}
                </tr>
              </table>
            </td>
          </tr>
        `
            : '';

        const extraPointsHtml =
          points.length > 0
            ? `
          <tr>
            <td class="pad-mob" style="padding: 8px 28px 6px; background-color: #ffffff;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                ${points
              .map(
                (p, i) => `
                  <tr>
                    <td style="padding: 12px 16px; background-color: #f8fafc; border-left: 3px solid ${i % 2 === 0 ? primaryCol : accentCol}; border-radius: 6px; border-top: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0;">
                      <p style="margin: 0; font-size: 14px; font-weight: 700; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif;">${p.title}</p>
                      <p style="margin: 4px 0 0; font-size: 12.5px; line-height: 19px; color: #475569; font-family: Arial, Helvetica, sans-serif;">${p.desc}</p>
                    </td>
                  </tr>
                  ${i < points.length - 1 ? '<tr><td height="8"></td></tr>' : ''}
                `
              )
              .join('')}
              </table>
            </td>
          </tr>
        `
            : '';

        return metricsHtml + extraPointsHtml;
      }

      case 'closing_pitch': {
        const rawLeftLabel = cr.primaryDualCtaText || '';
        const hasPrimaryCtaBlock = (Array.isArray(cr.sectionOrder) ? cr.sectionOrder : DEFAULT_SECTIONS_ORDER).includes('primary_cta');
        const isDupPrimary =
          hasPrimaryCtaBlock &&
          primaryCta &&
          rawLeftLabel.trim().toLowerCase() === primaryCta.trim().toLowerCase();
        const leftLabel = isDupPrimary ? '' : rawLeftLabel;
        const leftUrl = normalizeActionUrl(cr.primaryDualCtaUrl || destUrl, destUrl);
        const leftDlAttr = cr.primaryDualCtaIsPdf || isPdfDownloadUrl(leftUrl) ? ' data-cta-dl="1"' : '';
        const rightLabel = cr.secondaryCtaText || '';
        const rightUrl = normalizeActionUrl(cr.secondaryCtaUrl || safeWebsiteHref, safeWebsiteHref);
        const rightDlAttr = cr.secondaryCtaIsPdf || isPdfDownloadUrl(rightUrl) ? ' data-cta-dl="1"' : '';
        if (!cr.closingPitch && !leftLabel && !rightLabel) return '';

        return `
          <!-- SIDE-BY-SIDE DUAL ACTION BUTTONS -->
          ${cr.closingPitch
            ? `
          <tr>
            <td class="pad-mob" align="center" style="padding: 16px 32px 4px; text-align: center; background-color: #ffffff;">
              <p style="margin: 0; font-size: 16px; font-weight: 700; color: ${primaryCol}; font-family: Arial, Helvetica, sans-serif;">
                ${cr.closingPitch}
              </p>
            </td>
          </tr>`
            : ''
          }
          ${(leftLabel || rightLabel)
            ? `
          <tr>
            <td class="pad-mob" align="center" style="padding: 14px 20px 18px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 420px; margin: 0 auto;">
                <tr>
                  ${leftLabel ? `
                  <td width="${rightLabel ? '50%' : '100%'}" align="center" class="stack-col" style="padding: 6px 8px; text-align: center;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="180" style="width: 180px; margin: 0 auto;">
                      <tr>
                        <td align="center" bgcolor="${primaryCol}" style="border-radius: 5px; background-color: ${primaryCol};">
                          <a href="${leftUrl}" data-cta-slot="dual_left_cta" data-cta-label="${escapeHtmlAttr(leftLabel)}"${leftDlAttr} target="_blank" style="display: block; padding: 12px 14px; font-size: 13.5px; font-weight: 700; color: #ffffff !important; text-decoration: none; font-family: Arial, Helvetica, sans-serif; text-align: center;">
                            ${leftLabel}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>` : ''}
                  ${rightLabel ? `
                  <td width="${leftLabel ? '50%' : '100%'}" align="center" class="stack-col" style="padding: 6px 8px; text-align: center;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="180" style="width: 180px; margin: 0 auto;">
                      <tr>
                        <td align="center" bgcolor="${accentCol}" style="border-radius: 5px; background-color: ${accentCol};">
                          <a href="${rightUrl}" data-cta-slot="dual_right_cta" data-cta-label="${escapeHtmlAttr(rightLabel)}"${rightDlAttr} target="_blank" style="display: block; padding: 12px 14px; font-size: 13.5px; font-weight: 700; color: #ffffff !important; text-decoration: none; font-family: Arial, Helvetica, sans-serif; text-align: center;">
                            ${rightLabel}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>` : ''}
                </tr>
              </table>
            </td>
          </tr>`
            : ''}
        `;
      }

      case 'custom_ctas': {
        const extraCtaButtons = (ctaButtons || [])
          .slice(1)
          .filter((btn) => String(btn?.text || btn?.label || btn?.title || '').trim().length > 0);
        if (extraCtaButtons.length === 0) return '';
        return `
          <!-- ADDITIONAL CUSTOM CTAS -->
          <tr>
            <td class="pad-mob" align="center" style="padding: 6px 36px 14px; background-color: #ffffff; text-align: center;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 420px; margin: 0 auto;">
                ${extraCtaButtons
            .map(
              (btn, bIdx) => {
                const btnLabel = String(btn?.text || btn?.label || btn?.title || '').trim();
                const btnHref = normalizeActionUrl(btn.url, destUrl);
                const btnDlAttr = btn.isPdf || isPdfDownloadUrl(btnHref) ? ' data-cta-dl="1"' : '';
                return `
                  <tr>
                    <td align="center" style="padding: 5px 0;">
                      <a href="${btnHref}" data-cta-slot="custom_cta_${bIdx + 2}" data-cta-label="${escapeHtmlAttr(btnLabel)}"${btnDlAttr} target="_blank" style="display: block; width: 100%; box-sizing: border-box; padding: 10px 18px; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; font-weight: 700; color: #334155; text-decoration: none; text-align: center; font-family: Arial, Helvetica, sans-serif;">
                        ${btnLabel}
                      </a>
                    </td>
                  </tr>
                `;
              }
            )
            .join('')}
              </table>
            </td>
          </tr>
        `;
      }

      default:
        return '';
    }
  };

  const icons = SOLARKITS_MEDIA_ASSETS.socialIcons;
  const phoneDigits = String(safePhone || '').replace(/\D/g, '');
  const waHref = phoneDigits ? `https://wa.me/${phoneDigits}` : safeWebsiteHref;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${subject}</title>
  <style>
    html, body { margin: 0 auto !important; padding: 0 !important; background-color: #f9fafc; font-family: Arial, Helvetica, sans-serif; color: #3b3f44; }
    table, td { border-collapse: collapse !important; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { border: 0; outline: none; text-decoration: none; }
    @media screen and (max-width: 620px) {
      .email-wrap { width: 100% !important; max-width: 100% !important; border-radius: 0 !important; }
      .pad-mob { padding-left: 16px !important; padding-right: 16px !important; }
      .stack-col { display: block !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }
      .mobile-h2 { font-size: 19px !important; line-height: 25px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f9fafc;">

  <!-- Preheader -->
  <div style="display: none; font-size: 1px; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${preheader} &zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>

  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f9fafc;">
    <tr>
      <td align="center" style="padding: 24px 10px 10px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="590" class="email-wrap" style="width: 590px; max-width: 590px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; margin: 0 auto;">

          <!-- 1. CLEAN CENTERED HEADER (PINNED TOP) -->
          <tr>
            <td align="center" style="padding: 24px 20px 10px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important; text-align: center;">
              <a href="${safeWebsiteHref}" data-cta-slot="header_logo" data-cta-label="SolarKits Header Logo" target="_blank" style="text-decoration: none; display: inline-block;">
                <img src="${safeLogoUrl}" alt="SolarKits Official Logo" width="175" style="width: 175px; max-width: 175px; height: auto; display: block; border: 0; margin: 0 auto;" />
              </a>
              ${cr.headerTagline
      ? `<div style="font-size: 10px; font-weight: 700; color: #64748b; letter-spacing: 1.8px; text-transform: uppercase; margin-top: 6px; font-family: Arial, Helvetica, sans-serif; text-align: center;">${cr.headerTagline}</div>`
      : ''
    }
            </td>
          </tr>

          <!-- DYNAMIC REORDERABLE BODY SECTIONS -->
          ${sectionsOrder.map(renderSectionHtml).join('')}

          <!-- CLEAN HORIZONTAL DIVIDER -->
          <tr>
            <td style="padding: 12px 20px; background-color: #ffffff;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  <td height="1" style="border-top: 1px solid #94a3b8; font-size: 1px; line-height: 1px;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CLEAN 2-COLUMN FOOTER (PINNED BOTTOM) -->
          <tr>
            <td style="padding: 6px 20px 22px; background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff) !important;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  <td width="52%" valign="middle" class="stack-col" style="padding: 10px 6px; font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 20px; color: #58595b; text-align: left;">
                    ${safeEmail ? `<div><strong>Email address: <a href="mailto:${safeEmail}" style="color: ${primaryCol}; text-decoration: none;">${safeEmail}</a></strong></div>` : ''}
                    ${safePhone ? `<div><strong>Telephone: ${safePhone}</strong></div>` : ''}
                    <div><strong>${cr.footerAddress || '© 2026 SolarKits (India) Pvt. Ltd.'}</strong></div>
                  </td>
                  <td width="48%" valign="middle" align="right" class="stack-col" style="padding: 10px 6px; text-align: right;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="right" style="margin-left: auto;">
                      <tr>
                        <td style="padding: 0 3px;"><a href="${safeLinkedinHref}" data-cta-slot="social_linkedin" data-cta-label="Social: LinkedIn" target="_blank"><img src="${icons.linkedin}" width="30" height="30" alt="LinkedIn" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                        <td style="padding: 0 3px;"><a href="${safeWebsiteHref}" data-cta-slot="social_instagram" data-cta-label="Social: Instagram" target="_blank"><img src="${icons.instagram}" width="30" height="30" alt="Instagram" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                        <td style="padding: 0 3px;"><a href="${safeWebsiteHref}" data-cta-slot="social_youtube" data-cta-label="Social: YouTube" target="_blank"><img src="${icons.youtube}" width="30" height="30" alt="YouTube" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                        <td style="padding: 0 3px;"><a href="${safeWebsiteHref}" data-cta-slot="social_facebook" data-cta-label="Social: Facebook" target="_blank"><img src="${icons.facebook}" width="30" height="30" alt="Facebook" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                        <td style="padding: 0 3px;"><a href="${waHref}" data-cta-slot="social_whatsapp" data-cta-label="Social: WhatsApp" target="_blank"><img src="${icons.whatsapp}" width="30" height="30" alt="WhatsApp" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                        <td style="padding: 0 3px;"><a href="${safeWebsiteHref}" data-cta-slot="social_website" data-cta-label="Social: Website" target="_blank"><img src="${icons.website}" width="30" height="30" alt="Website" style="display: block; border: 0; border-radius: 50%;" /></a></td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              ${cr.footerDisclaimer
      ? `<p style="margin: 8px 0 0; font-size: 11px; color: #94a3b8; text-align: left; font-family: Arial, Helvetica, sans-serif;">${cr.footerDisclaimer}</p>`
      : ''
    }
            </td>
          </tr>

        </table>

        <!-- CLEAN MICRO UNSUBSCRIBE LINE OUTSIDE CARD -->
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="590" class="email-wrap" style="width: 590px; max-width: 590px; margin: 0 auto;">
          <tr>
            <td align="center" style="padding: 12px 16px 20px; font-size: 11px; color: #727272; font-family: Arial, Helvetica, sans-serif; text-align: center;">
              If you wish to unsubscribe from our updates, click <a href="{{unsubscribe_url}}" target="_blank" style="color: ${primaryCol}; text-decoration: underline;">here</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>

</body>
</html>`;
}
