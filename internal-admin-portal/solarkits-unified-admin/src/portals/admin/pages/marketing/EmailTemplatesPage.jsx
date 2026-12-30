import React, { useState, useEffect, useMemo } from 'react';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';
import {
  FaFileAlt, FaPlus, FaSearch, FaEye, FaEdit, FaTrash,
  FaTag, FaMobileAlt, FaDesktop, FaTimes, FaPaperPlane, FaExclamationTriangle, FaCheckCircle,
  FaDownload, FaUpload, FaCopy, FaLink, FaExternalLinkAlt
} from 'react-icons/fa';
import EmailStudio from './components/EmailStudio';
import DynamicGroupDataPanel, { DEFAULT_DYNAMIC_DATA_CONFIG } from './components/DynamicGroupDataPanel';
import {
  DEFAULT_EXECUTIVE_CREATIVE,
  generateResponsiveEmailHtml,
  buildCreativeFromPurposeSubHeading
} from './services/emailTemplateGenerator';
import { fetchPurposeConfigs } from './services/marketingDataService';
import { marketingHttp, extractApiError } from './services/marketingApi';
import { cachedGet, invalidateCachedGet } from '../../utils/cachedGet';

const EMPTY_ARRAY = [];

const REGION_LANGUAGES = [
  { code: 'en_US', label: 'English (Pan-India Default)' },
  { code: 'hi', label: 'Hindi (North & Central India)' },
  { code: 'gu', label: 'Gujarati (Gujarat)' },
  { code: 'mr', label: 'Marathi (Maharashtra & Goa)' },
  { code: 'ta', label: 'Tamil (Tamil Nadu)' },
  { code: 'te', label: 'Telugu (Telangana & AP)' },
  { code: 'kn', label: 'Kannada (Karnataka)' },
  { code: 'ml', label: 'Malayalam (Kerala)' },
  { code: 'bn', label: 'Bengali (West Bengal)' },
  { code: 'pa', label: 'Punjabi (Punjab)' }
];

const DEFAULT_MODAL_DATA = {
  templateName: '',
  purpose: 'product_promotion',
  sub_heading: 'Marketing & Promotional',
  language: 'en_US',
  emailSubject: 'SolarKits: Complete Solar Systems, Ready to Dispatch!',
  emailPreviewText: DEFAULT_EXECUTIVE_CREATIVE.subheading,
  ctaText: DEFAULT_EXECUTIVE_CREATIVE.primaryCtaText,
  destinationUrl: DEFAULT_EXECUTIVE_CREATIVE.destinationUrl,
  hasCoupon: false,
  couponCode: '',
  discountType: 'per_kit',
  discountValue: 0,
  minOrderQty: 1,
  includeKitDetailsInCreative: true,
  dynamic_data_config: {
    ...DEFAULT_DYNAMIC_DATA_CONFIG,
    include_in_email: true,
    include_in_whatsapp: false
  },
  customCreative: {
    ...DEFAULT_EXECUTIVE_CREATIVE
  }
};

export default function EmailTemplatesPage() {
  const [templates, setTemplates] = useState([]);
  const [purposeConfigs, setPurposeConfigs] = useState([]);
  const [subHeadingCatalog, setSubHeadingCatalog] = useState([]);
  const [platformProfile, setPlatformProfile] = useState(null);
  const [purposeFilter, setPurposeFilter] = useState('');
  const [subHeadingFilter, setSubHeadingFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [autoFillOnSwitch, setAutoFillOnSwitch] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dynamicEmailPreview, setDynamicEmailPreview] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showBuilderModal, setShowBuilderModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const [modalFormData, setModalFormData] = useState(DEFAULT_MODAL_DATA);

  const [testTargetEmail, setTestTargetEmail] = useState('');
  const [testingId, setTestingId] = useState(null);
  const [copyingId, setCopyingId] = useState(null);
  const [importing, setImporting] = useState(false);
  const [banner, setBanner] = useState(null);

  // Live CTA Inspector & Quick Link Editor state
  const [ctaModalTemplate, setCtaModalTemplate] = useState(null);
  const [ctaDraft, setCtaDraft] = useState(null);
  const [savingCtas, setSavingCtas] = useState(false);

  const extractHtmlCtas = (html = '') => {
    if (!html || typeof DOMParser === 'undefined') return [];
    try {
      const doc = new DOMParser().parseFromString(String(html), 'text/html');
      return Array.from(doc.querySelectorAll('a[href]')).map((a, idx) => ({
        index: idx + 1,
        slot: a.getAttribute('data-cta-slot') || '-',
        label: a.getAttribute('data-cta-label') || '-',
        text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
        href: a.getAttribute('href') || ''
      }));
    } catch {
      return [];
    }
  };

  const slugifyName = (raw = 'template') =>
    String(raw || 'template')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'email-template';

  const triggerFileDownload = (content, filename, mimeType = 'text/html;charset=utf-8') => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadHtml = (tmpl) => {
    const html = tmpl?.html_content || '<p>No HTML content</p>';
    triggerFileDownload(html, `${slugifyName(tmpl?.name)}.html`, 'text/html;charset=utf-8');
    setBanner({ type: 'success', text: `Downloaded "${tmpl?.name}.html".` });
  };

  const handleExportTemplatesJson = () => {
    const list = filtered.length > 0 ? filtered : templates;
    const bundle = list.map((t) => ({
      name: t.name,
      channel: 'email',
      purpose: t.purpose || 'product_promotion',
      sub_heading: t.sub_heading || 'Marketing & Promotional',
      type: t.type || (/transactional/i.test(t.sub_heading || '') ? 'utility' : 'marketing'),
      tags: Array.isArray(t.tags) ? t.tags : [],
      is_active: t.is_active !== false,
      subject: t.subject || '',
      preview_text: t.preview_text || '',
      html_content: t.html_content || '',
      plain_text: t.plain_text || '',
      banner_url: t.banner_url || '',
      brochure_pdf_url: t.brochure_pdf_url || '',
      dynamic_variables: Array.isArray(t.dynamic_variables) ? t.dynamic_variables : [],
      dynamic_data_config: t.dynamic_data_config || { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: true, include_in_whatsapp: false },
      blocks_json: t.blocks_json || null,
      thumbnail_url: t.thumbnail_url || null,
      ctas: extractHtmlCtas(t.html_content)
    }));
    triggerFileDownload(
      JSON.stringify(bundle, null, 2),
      `solarkits-email-templates-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8'
    );
    setBanner({ type: 'success', text: `Exported ${bundle.length} email templates as JSON!` });
  };

  const handleImportTemplatesJson = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setBanner(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      let imported = 0;
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        if (!item.name && !item.subject && !item.html_content) continue;
        const {
          _id, id, __v, created_at, updated_at, createdAt, updatedAt, created_by, ctas,
          ...rest
        } = item;
        const subHeading = rest.sub_heading || rest.blocks_json?.sub_heading || 'Marketing & Promotional';
        await marketingHttp.post('/templates', {
          ...rest,
          name: rest.name || rest.subject || 'Imported Email Template',
          channel: 'email',
          purpose: rest.purpose || rest.blocks_json?.purpose || 'product_promotion',
          sub_heading: subHeading,
          type: rest.type || (/transactional/i.test(subHeading) ? 'utility' : 'marketing'),
          is_active: rest.is_active !== false
        });
        imported += 1;
      }
      if (imported === 0) {
        setBanner({ type: 'error', text: 'No valid email templates found in the uploaded JSON file.' });
      } else {
        setBanner({ type: 'success', text: `Imported ${imported} email template${imported === 1 ? '' : 's'} into MongoDB!` });
        await loadTemplates(true);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Invalid JSON file or import failed') });
    } finally {
      setImporting(false);
    }
  };

  const handleSaveCopyInPlatform = async (tmpl) => {
    setCopyingId(tmpl._id);
    setBanner(null);
    try {
      const blocks = tmpl.blocks_json || {};
      const copyName = `${tmpl.name || 'Email Template'} (Copy)`;
      const payload = {
        name: copyName,
        channel: 'email',
        purpose: tmpl.purpose || blocks.purpose || 'product_promotion',
        sub_heading: tmpl.sub_heading || blocks.sub_heading || 'Marketing & Promotional',
        language: tmpl.language || blocks.language || 'en_US',
        type: tmpl.type || (/transactional/i.test(tmpl.sub_heading || '') ? 'utility' : 'marketing'),
        tags: Array.isArray(tmpl.tags) ? tmpl.tags : [],
        subject: tmpl.subject || copyName,
        preview_text: tmpl.preview_text || '',
        html_content: tmpl.html_content || '',
        banner_url: tmpl.banner_url || blocks?.customCreative?.heroImageUrl || '',
        blocks_json: { ...blocks, templateName: copyName },
        dynamic_data_config: tmpl.dynamic_data_config || { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: true, include_in_whatsapp: false },
        dynamic_variables: tmpl.dynamic_variables || []
      };
      await marketingHttp.post('/templates', payload);
      setBanner({ type: 'success', text: `Saved copy "${copyName}" in platform (MongoDB).` });
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save template copy') });
    } finally {
      setCopyingId(null);
    }
  };

  const openCtaModal = (tmpl) => {
    const blocks = tmpl.blocks_json || {};
    const cr = blocks.customCreative || {};
    const primaryText = blocks.ctaText || cr.primaryCtaText || '';
    const primaryUrl = blocks.destinationUrl || cr.destinationUrl || '';
    const existingButtons = Array.isArray(blocks.ctaButtons) && blocks.ctaButtons.length > 0
      ? blocks.ctaButtons
      : [];
    const extraButtons = existingButtons.length > 1 ? existingButtons.slice(1) : [];

    setCtaModalTemplate(tmpl);
    setCtaDraft({
      primaryText,
      primaryUrl,
      dualLeftText: cr.primaryDualCtaText || '',
      dualLeftUrl: cr.primaryDualCtaUrl || '',
      dualRightText: cr.secondaryCtaText || '',
      dualRightUrl: cr.secondaryCtaUrl || '',
      systemTiers: Array.isArray(cr.systemTiers) ? cr.systemTiers.map((tier) => ({ ...tier })) : [],
      extraButtons: extraButtons.map((b) => ({ text: b.text || '', url: b.url || '', isPdf: Boolean(b.isPdf) }))
    });
  };

  const handleSaveCtaChanges = async () => {
    if (!ctaModalTemplate || !ctaDraft) return;
    setSavingCtas(true);
    setBanner(null);
    try {
      const prevBlocks = ctaModalTemplate.blocks_json || {};
      const prevCr = prevBlocks.customCreative || {};
      const nextCtaButtons = [
        { text: ctaDraft.primaryText, url: ctaDraft.primaryUrl },
        ...ctaDraft.extraButtons.filter((b) => b.text?.trim() || b.url?.trim())
      ];
      const nextBlocks = {
        ...DEFAULT_MODAL_DATA,
        ...prevBlocks,
        templateName: ctaModalTemplate.name || prevBlocks.templateName || '',
        purpose: ctaModalTemplate.purpose || prevBlocks.purpose || 'product_promotion',
        sub_heading: ctaModalTemplate.sub_heading || prevBlocks.sub_heading || 'Marketing & Promotional',
        emailSubject: ctaModalTemplate.subject || prevBlocks.emailSubject || '',
        emailPreviewText: ctaModalTemplate.preview_text || prevBlocks.emailPreviewText || '',
        ctaText: ctaDraft.primaryText,
        destinationUrl: ctaDraft.primaryUrl,
        ctaButtons: nextCtaButtons,
        customCreative: {
          ...DEFAULT_EXECUTIVE_CREATIVE,
          ...prevCr,
          primaryCtaText: ctaDraft.primaryText,
          destinationUrl: ctaDraft.primaryUrl,
          primaryDualCtaText: ctaDraft.dualLeftText,
          primaryDualCtaUrl: ctaDraft.dualLeftUrl,
          secondaryCtaText: ctaDraft.dualRightText,
          secondaryCtaUrl: ctaDraft.dualRightUrl,
          systemTiers: ctaDraft.systemTiers
        }
      };

      const html_content = generateResponsiveEmailHtml({
        ...nextBlocks,
        emailSubject: ctaModalTemplate.subject || ctaModalTemplate.name
      });

      const payload = {
        name: ctaModalTemplate.name,
        channel: 'email',
        purpose: nextBlocks.purpose,
        sub_heading: nextBlocks.sub_heading,
        type: ctaModalTemplate.type || 'marketing',
        tags: ctaModalTemplate.tags || [],
        subject: ctaModalTemplate.subject,
        preview_text: ctaModalTemplate.preview_text || '',
        html_content,
        banner_url: ctaModalTemplate.banner_url || nextBlocks.customCreative.heroImageUrl || '',
        blocks_json: nextBlocks,
        dynamic_variables: ctaModalTemplate.dynamic_variables || []
      };

      await marketingHttp.put(`/templates/${ctaModalTemplate._id}`, payload);
      setBanner({ type: 'success', text: `Updated CTA links for "${ctaModalTemplate.name}".` });
      setCtaModalTemplate(null);
      setCtaDraft(null);
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to update CTA links') });
    } finally {
      setSavingCtas(false);
    }
  };

  const loadTemplates = async (force = false, silent = false) => {
    if (!silent) setLoading(true);
    if (force) invalidateCachedGet('/templates');
    try {
      const [resData, meta] = await Promise.all([
        cachedGet('/templates', { params: { channel: 'email' }, client: marketingHttp, ttlMs: 120000, force }),
        fetchPurposeConfigs(false)
      ]);
      if (resData?.success) {
        setTemplates(resData.data || []);
      }
      if (Array.isArray(meta?.purposes)) setPurposeConfigs(meta.purposes);
      if (Array.isArray(meta?.subHeadings)) setSubHeadingCatalog(meta.subHeadings);
      if (meta?.platformProfile) setPlatformProfile(meta.platformProfile);
    } catch (err) {
      if (!silent) setBanner({ type: 'error', text: extractApiError(err, 'Failed to fetch email templates') });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const ctaCountsById = useMemo(() => {
    const map = {};
    for (const t of templates) {
      map[t._id] = extractHtmlCtas(t.html_content).length;
    }
    return map;
  }, [templates]);

  useEffect(() => {
    loadTemplates();
  }, []);

  useSmartAutoRefresh(['campaigns'], () => {
    loadTemplates(true, true);
  });

  const availablePurposes = useMemo(
    () => (purposeConfigs.length > 0 ? purposeConfigs : [{ purpose_id: 'product_promotion', label: 'Product Promotion' }]),
    [purposeConfigs]
  );

  const purposeLabelMap = useMemo(
    () => Object.fromEntries(availablePurposes.map((p) => [p.purpose_id, p.label])),
    [availablePurposes]
  );

  const subHeadingOptions = useMemo(
    () => Array.from(
      new Set([
        ...subHeadingCatalog.map((s) => s.label),
        ...templates.map((t) => t.sub_heading).filter(Boolean)
      ])
    ),
    [subHeadingCatalog, templates]
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return templates.filter((t) => {
      const matchesSearch =
        (t.name || '').toLowerCase().includes(q) ||
        (t.subject || '').toLowerCase().includes(q) ||
        (t.sub_heading || '').toLowerCase().includes(q);
      const matchesPurpose = !purposeFilter || t.purpose === purposeFilter;
      const matchesSub = !subHeadingFilter || t.sub_heading === subHeadingFilter;
      const rawLang = String(t.language || t.blocks_json?.language || 'en_US').trim();
      const tLang = rawLang === 'en' ? 'en_US' : rawLang;
      const matchesLang = !languageFilter || tLang === languageFilter;
      return matchesSearch && matchesPurpose && matchesSub && matchesLang;
    });
  }, [templates, search, purposeFilter, subHeadingFilter, languageFilter]);

  const applyContextualPreset = (nextPurpose, nextSubHeading, prevState, forceApply = false) => {
    const built = buildCreativeFromPurposeSubHeading(
      nextPurpose,
      nextSubHeading,
      purposeConfigs,
      subHeadingCatalog,
      platformProfile
    );
    if (!forceApply && !autoFillOnSwitch) {
      return {
        ...prevState,
        purpose: nextPurpose,
        sub_heading: built.resolvedSubHeading
      };
    }
    return {
      ...prevState,
      purpose: nextPurpose,
      sub_heading: built.resolvedSubHeading,
      emailSubject: built.emailSubject,
      emailPreviewText: built.emailPreviewText,
      ctaText: built.ctaText,
      destinationUrl: built.destinationUrl,
      customCreative: {
        ...DEFAULT_EXECUTIVE_CREATIVE,
        ...built.customCreative
      }
    };
  };

  const openCreateModal = () => {
    setEditingId(null);
    setAutoFillOnSwitch(true);
    setModalFormData(applyContextualPreset('product_promotion', 'Marketing & Promotional', DEFAULT_MODAL_DATA, true));
    setShowBuilderModal(true);
  };

  const openEditModal = (tmpl) => {
    setEditingId(tmpl._id);
    setAutoFillOnSwitch(false);
    const savedBlocks = tmpl.blocks_json || {};
    setModalFormData({
      ...DEFAULT_MODAL_DATA,
      ...savedBlocks,
      templateName: tmpl.name || '',
      purpose: tmpl.purpose || savedBlocks.purpose || 'product_promotion',
      sub_heading: tmpl.sub_heading || savedBlocks.sub_heading || 'Marketing & Promotional',
      language: tmpl.language || savedBlocks.language || 'en_US',
      emailSubject: tmpl.subject || '',
      emailPreviewText: tmpl.preview_text || '',
      dynamic_data_config: tmpl.dynamic_data_config && typeof tmpl.dynamic_data_config === 'object'
        ? { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: true, include_in_whatsapp: false, ...tmpl.dynamic_data_config }
        : { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: true, include_in_whatsapp: false }
    });
    setShowBuilderModal(true);
  };

  const handleSuggestEmailTranslation = async () => {
    const cr = modalFormData.customCreative || {};
    const targetLang = modalFormData.language || 'en_US';
    if (!targetLang || targetLang.startsWith('en')) {
      setBanner({ type: 'info', text: 'Pehle koi regional language (Hindi, Gujarati, Marathi, etc.) select karein.' });
      return;
    }
    const bodyText = cr.customBodyText || '';
    const subjectText = modalFormData.emailSubject || '';
    const headlineText = cr.headline || cr.h1Title || '';
    const subheadingText = cr.subheading || modalFormData.emailPreviewText || '';
    const closingText = cr.closingPitch || '';

    if (![bodyText, subjectText, headlineText, subheadingText].some((s) => String(s).trim())) {
      setBanner({ type: 'error', text: 'Pehle email subject ya body content likhein, fir translate karein.' });
      return;
    }

    setTranslating(true);
    setBanner(null);
    try {
      const translateField = async (text, buttonTexts = []) => {
        if (!String(text || '').trim() && buttonTexts.length === 0) return null;
        const res = await marketingHttp.post('/templates/suggest-translation', {
          body_text: text || '',
          target_language: targetLang,
          button_texts: buttonTexts
        });
        return res.data || null;
      };

      const btnInputs = [
        modalFormData.ctaText || cr.primaryCtaText || '',
        cr.primaryDualCtaText || '',
        cr.secondaryCtaText || ''
      ];

      const [bodyRes, subjRes, headRes, subRes, closeRes] = await Promise.all([
        translateField(bodyText),
        translateField(subjectText),
        translateField(headlineText),
        translateField(subheadingText),
        translateField(closingText, btnInputs)
      ]);

      const langLabel = bodyRes?.languageLabel || subjRes?.languageLabel || closeRes?.languageLabel || targetLang;
      const tBtns = closeRes?.translatedButtons || [];

      setModalFormData((prev) => {
        const prevCr = prev.customCreative || {};
        const nextPrimaryCta = (btnInputs[0] && tBtns[0]) ? tBtns[0] : (prev.ctaText || prevCr.primaryCtaText);
        const nextDualLeft = (btnInputs[1] && tBtns[1]) ? tBtns[1] : prevCr.primaryDualCtaText;
        const nextDualRight = (btnInputs[2] && tBtns[2]) ? tBtns[2] : prevCr.secondaryCtaText;
        return {
          ...prev,
          emailSubject: subjRes?.translatedBody || prev.emailSubject,
          emailPreviewText: subRes?.translatedBody || prev.emailPreviewText,
          ctaText: nextPrimaryCta,
          customCreative: {
            ...prevCr,
            headline: headRes?.translatedBody || prevCr.headline,
            h1Title: headRes?.translatedBody || prevCr.h1Title,
            subheading: subRes?.translatedBody || prevCr.subheading,
            customBodyText: bodyRes?.translatedBody || prevCr.customBodyText,
            closingPitch: closeRes?.translatedBody || prevCr.closingPitch,
            primaryCtaText: nextPrimaryCta,
            primaryDualCtaText: nextDualLeft,
            secondaryCtaText: nextDualRight
          }
        };
      });

      setBanner({
        type: 'success',
        text: `${langLabel} me email subject, heading, body aur CTA buttons translate ho gaye hain — review karke Save Email Template karein.`
      });
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Email translation suggestion failed') });
    } finally {
      setTranslating(false);
    }
  };

  const handleSaveTemplate = async () => {
    const cr = modalFormData.customCreative || {};
    const name = modalFormData.templateName?.trim() || cr.headline?.trim() || modalFormData.emailSubject?.trim() || 'Untitled Email Template';
    const subject = modalFormData.emailSubject?.trim() || name;
    const html_content = generateResponsiveEmailHtml({
      ...modalFormData,
      emailSubject: subject
    });

    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        name,
        channel: 'email',
        purpose: modalFormData.purpose || 'product_promotion',
        sub_heading: modalFormData.sub_heading || 'Marketing & Promotional',
        language: modalFormData.language || 'en_US',
        type: /transactional/i.test(modalFormData.sub_heading || '') ? 'utility' : 'marketing',
        tags: [
          purposeLabelMap[modalFormData.purpose] || modalFormData.purpose || 'Marketing',
          modalFormData.sub_heading || 'General',
          ...(modalFormData.hasCoupon ? ['Coupon'] : [])
        ],
        subject,
        preview_text: modalFormData.emailPreviewText || '',
        html_content,
        banner_url: cr.heroImageUrl || '',
        blocks_json: modalFormData,
        dynamic_data_config: modalFormData.dynamic_data_config || { ...DEFAULT_DYNAMIC_DATA_CONFIG, include_in_email: true, include_in_whatsapp: false },
        dynamic_variables: Array.from(new Set([
          '{{name}}', '{{company_name}}', '{{group_title}}', '{{group_name}}',
          '{{kit_name}}', '{{campaign_price}}', '{{coupon_code}}', '{{state_name}}',
          '{{warehouse_name}}', '{{tracking_url}}', '{{unsubscribe_url}}',
          ...((modalFormData.dynamic_data_config?.enabled && Array.isArray(modalFormData.dynamic_data_config?.columns))
            ? modalFormData.dynamic_data_config.columns.filter((c) => c?.key && c.selected !== false).map((c) => `{{${c.key}}}`)
            : [])
        ]))
      };

      if (editingId) {
        await marketingHttp.put(`/templates/${editingId}`, payload);
        setBanner({ type: 'success', text: `Template "${name}" updated in MongoDB.` });
      } else {
        await marketingHttp.post('/templates', payload);
        setBanner({ type: 'success', text: `Template "${name}" saved to MongoDB.` });
      }
      setShowBuilderModal(false);
      setEditingId(null);
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save template') });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async (tmpl) => {
    if (!window.confirm(`Delete email template "${tmpl.name}"?`)) return;
    try {
      await marketingHttp.delete(`/templates/${tmpl._id}`);
      setBanner({ type: 'success', text: `Deleted template "${tmpl.name}".` });
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to delete template') });
    }
  };

  const handleTestTemplate = async (tmpl) => {
    const target = testTargetEmail.trim() || window.prompt('Enter recipient email to test this template:');
    if (!target) return;
    setTestTargetEmail(target);
    setTestingId(tmpl._id);
    setBanner({ type: 'info', text: `Dispatching live test of "${tmpl.name}" to ${target}...` });
    try {
      const res = await marketingHttp.post(`/templates/${tmpl._id}/test`, { test_target: target });
      const data = res.data || {};
      if (data.success) {
        setBanner({ type: 'success', text: `Test email sent to ${target} via ${data.provider?.toUpperCase()} (MessageId: ${data.messageId})` });
      } else {
        setBanner({ type: 'error', text: `Template test failed (${data.errorCode || 'ERROR'}): ${data.error}` });
      }
      await loadTemplates();
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Template test failed') });
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold uppercase tracking-wider mb-2">
            <FaFileAlt className="w-3.5 h-3.5" />
            <span>Email Creative Studio</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Email Templates</h1>
          <p className="text-sm text-slate-500">Design, persist, preview, and test live responsive HTML templates in MongoDB.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportTemplatesJson}
            disabled={templates.length === 0}
            className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FaDownload className="w-3.5 h-3.5 text-emerald-600" /> Export JSON ({filtered.length})
          </button>
          <label
            className={`px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 ${importing ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <FaUpload className="w-3.5 h-3.5 text-blue-600" /> {importing ? 'Importing...' : 'Import JSON'}
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportTemplatesJson}
              disabled={importing}
              className="hidden"
            />
          </label>
          <button
            onClick={openCreateModal}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md shadow-blue-500/20"
          >
            <FaPlus /> Design New Email Template
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-sm font-semibold flex items-center gap-2 ${banner.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : banner.type === 'info'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
                : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
        >
          {banner.type === 'error' ? <FaExclamationTriangle className="shrink-0" /> : <FaCheckCircle className="shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Dynamic Token Quick Reference */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-slate-500 uppercase mr-2 flex items-center gap-1">
          <FaTag className="w-3 h-3 text-indigo-500" /> Supported Dynamic Tags:
        </span>
        {['{{name}}', '{{company_name}}', '{{group_title}}', '{{group_name}}', '{{dynamic_data_table}}', '{{kit_name}}', '{{campaign_price}}', '{{coupon_code}}', '{{warehouse_name}}', '{{tracking_url}}', '{{unsubscribe_url}}'].map((tag) => (
          <code key={tag} className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-700 font-mono text-indigo-600 dark:text-indigo-400 font-bold border border-slate-200 dark:border-slate-600">
            {tag}
          </code>
        ))}
      </div>

      {/* Search, Purpose & Sub-Heading Filters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 p-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center gap-3">
          <FaSearch className="text-slate-400 ml-2" />
          <input
            type="text"
            placeholder="Search template title, subject, or sub-heading..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-transparent border-none outline-hidden text-sm"
          />
        </div>
        <select
          value={purposeFilter}
          onChange={(e) => setPurposeFilter(e.target.value)}
          className="px-3 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs text-xs font-semibold cursor-pointer"
        >
          <option value="">All Campaign Purposes ({templates.length})</option>
          {availablePurposes.map((p) => (
            <option key={p.purpose_id} value={p.purpose_id}>{p.label}</option>
          ))}
        </select>
        <select
          value={subHeadingFilter}
          onChange={(e) => setSubHeadingFilter(e.target.value)}
          className="px-3 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs text-xs font-semibold cursor-pointer"
        >
          <option value="">All Sub-Headings</option>
          {subHeadingOptions.map((sh) => (
            <option key={sh} value={sh}>{sh}</option>
          ))}
        </select>
        <select
          value={languageFilter}
          onChange={(e) => setLanguageFilter(e.target.value)}
          className="px-3 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs text-xs font-semibold cursor-pointer"
        >
          <option value="">All Languages</option>
          <option value="en_US">English (en_US)</option>
          <option value="hi">Hindi (hi)</option>
          <option value="gu">Gujarati (gu)</option>
          <option value="mr">Marathi (mr)</option>
          <option value="te">Telugu (te)</option>
        </select>
      </div>
      <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center max-w-md">
        <input
          type="email"
          placeholder="Default test email (for quick Test Send)"
          value={testTargetEmail}
          onChange={(e) => setTestTargetEmail(e.target.value)}
          className="w-full px-2 bg-transparent border-none outline-hidden text-xs"
        />
      </div>

      {loading ? (
        <div className="text-xs text-slate-400 py-10 text-center">Loading templates from MongoDB...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-10 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
          <div className="text-sm font-bold text-slate-600 dark:text-slate-300">No email templates found in MongoDB</div>
          <p className="text-xs text-slate-500">Create your first reusable promotional or transactional template using Email Studio.</p>
          <button onClick={openCreateModal} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer">
            + Create First Email Template
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((t) => (
            <div key={t._id} className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-xs hover:shadow-md transition-all flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                      {purposeLabelMap[t.purpose] || t.purpose || t.type || 'marketing'}
                    </span>
                    {t.sub_heading && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70">
                        {t.sub_heading}
                      </span>
                    )}
                    {(t.language || t.blocks_json?.language) && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70">
                        {t.language || t.blocks_json?.language}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {t.updated_at ? new Date(t.updated_at).toLocaleDateString('en-IN') : ''}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2 line-clamp-2">{t.name}</h3>
                <p className="text-xs text-slate-500 line-clamp-2 mb-4">Subject: <em>"{t.subject}"</em></p>

                <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-center mb-4">
                  <div>
                    <div className="text-[10px] text-slate-400">Dispatched</div>
                    <div className="text-sm font-bold text-emerald-600">{t.sent_count || 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Clicks</div>
                    <div className="text-sm font-bold text-indigo-600">{t.click_count || 0}</div>
                  </div>
                </div>
                {t.last_error && (
                  <p className="text-[11px] text-rose-600 mb-2">Last Test Error: {t.last_error}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-700 gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => { setSelectedTemplate(t); setShowModal(true); }}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FaEye className="text-blue-600" /> Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => openCtaModal(t)}
                    title="Inspect & Edit All CTA Links"
                    className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <FaLink className="w-3 h-3" /> CTAs ({ctaCountsById[t._id] ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadHtml(t)}
                    title="Download HTML Template"
                    className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <FaDownload className="w-3 h-3" /> HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveCopyInPlatform(t)}
                    disabled={copyingId === t._id}
                    title="Save a Copy in Platform (MongoDB)"
                    className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <FaCopy className="w-3 h-3" /> {copyingId === t._id ? '...' : 'Save Copy'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleTestTemplate(t)}
                    disabled={testingId === t._id}
                    title="Send Test Email"
                    className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <FaPaperPlane className="w-3 h-3" /> {testingId === t._id ? '...' : 'Test'}
                  </button>
                  <button onClick={() => openEditModal(t)} title="Edit" className="p-1.5 text-slate-400 hover:text-indigo-600 cursor-pointer"><FaEdit /></button>
                  <button onClick={() => handleDeleteTemplate(t)} title="Delete" className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"><FaTrash /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* HTML Preview Modal */}
      {showModal && selectedTemplate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3 mb-4">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">{selectedTemplate.name}</h3>
                <p className="text-xs text-slate-500">Live preview with sample dynamic tokens interpolated</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex bg-slate-100 dark:bg-slate-700 p-1 rounded-xl">
                  <button type="button" onClick={() => setPreviewDevice('desktop')} className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${previewDevice === 'desktop' ? 'bg-white dark:bg-slate-800 text-blue-600' : 'text-slate-500'}`}>
                    <FaDesktop /> Desktop
                  </button>
                  <button type="button" onClick={() => setPreviewDevice('mobile')} className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${previewDevice === 'mobile' ? 'bg-white dark:bg-slate-800 text-blue-600' : 'text-slate-500'}`}>
                    <FaMobileAlt /> Mobile
                  </button>
                </div>
                <button onClick={() => setShowModal(false)} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 font-bold cursor-pointer">✕</button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 flex justify-center">
              <div className={`transition-all ${previewDevice === 'mobile' ? 'w-[320px] border-4 border-slate-700 rounded-2xl p-2 bg-white' : 'w-full'}`}>
                <div dangerouslySetInnerHTML={{
                  __html: (selectedTemplate.html_content || '<p>No HTML content</p>')
                    .replace(/\{\{\s*name\s*\}\}/gi, 'Aarav Patel (Sample EPC)')
                    .replace(/\{\{\s*company_name\s*\}\}/gi, 'SunVolt Solar Solutions')
                    .replace(/\{\{\s*kit_name\s*\}\}/gi, '3 kW Commercial Solar Kit')
                    .replace(/\{\{\s*(campaign_price|price)\s*\}\}/gi, '₹1,35,000')
                    .replace(/\{\{\s*tracking_url\s*\}\}/gi, 'https://store.solarkits.in')
                    .replace(/\{\{\s*unsubscribe_url\s*\}\}/gi, '#unsubscribe')
                }} />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => handleDownloadHtml(selectedTemplate)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FaDownload className="w-3 h-3" /> Download .html
              </button>
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-bold cursor-pointer">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* EmailStudio Builder Modal */}
      {showBuilderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-5xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <FaFileAlt className="text-blue-600" /> {editingId ? 'Edit Email Template' : 'Email Template Studio & Visual Builder'}
                </h3>
                <p className="text-xs text-slate-500">Design and save template straight into `marketing_templates`.</p>
              </div>
              <button type="button" onClick={() => setShowBuilderModal(false)} className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer">
                <FaTimes />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Internal Template Name *</label>
                <input
                  type="text"
                  placeholder="e.g. PM Surya Ghar DCR Residential Kit"
                  value={modalFormData.templateName}
                  onChange={(e) => setModalFormData({ ...modalFormData, templateName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Campaign Purpose *</label>
                <select
                  value={modalFormData.purpose || 'product_promotion'}
                  onChange={(e) => {
                    const nextP = e.target.value;
                    const pDoc = availablePurposes.find((p) => p.purpose_id === nextP);
                    const nextSub = pDoc?.default_sub_heading || modalFormData.sub_heading;
                    setModalFormData((prev) => applyContextualPreset(nextP, nextSub, prev));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {availablePurposes.map((p) => (
                    <option key={p.purpose_id} value={p.purpose_id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">Sub-Heading / Theme *</label>
                  <button
                    type="button"
                    onClick={() => setModalFormData((prev) => applyContextualPreset(prev.purpose, prev.sub_heading, prev, true))}
                    className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Auto-Fill Content
                  </button>
                </div>
                <select
                  value={modalFormData.sub_heading || 'Marketing & Promotional'}
                  onChange={(e) => setModalFormData((prev) => applyContextualPreset(prev.purpose, e.target.value, prev))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {subHeadingOptions.map((sh) => (
                    <option key={sh} value={sh}>{sh}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">Region / Language *</label>
                  <button
                    type="button"
                    disabled={translating}
                    onClick={handleSuggestEmailTranslation}
                    className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {translating ? 'Translating...' : '✨ Suggest Translation'}
                  </button>
                </div>
                <select
                  value={modalFormData.language || 'en_US'}
                  onChange={(e) => setModalFormData({ ...modalFormData, language: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {REGION_LANGUAGES.map((rl) => (
                    <option key={rl.code} value={rl.code}>{rl.label} ({rl.code})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 text-[11px]">
              <label className="flex items-center gap-2 font-semibold text-indigo-900 dark:text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFillOnSwitch}
                  onChange={(e) => setAutoFillOnSwitch(e.target.checked)}
                  className="accent-indigo-600"
                />
                Auto-load matching banner, heading, CTA &amp; copy whenever Purpose or Sub-Heading changes (all fields stay editable)
              </label>
            </div>

            <DynamicGroupDataPanel
              panelMode={typeof window !== 'undefined' && window.location.pathname.includes('lead-marketing') ? 'lead_marketing' : 'epc_marketing'}
              channel="email"
              value={modalFormData.dynamic_data_config}
              onChange={(nextCfg) => setModalFormData((prev) => ({ ...prev, dynamic_data_config: nextCfg }))}
              onApplyTitle={(titleText) => setModalFormData((prev) => ({
                ...prev,
                emailSubject: titleText,
                customCreative: { ...(prev.customCreative || {}), headline: titleText, h1Title: titleText }
              }))}
              onInsertToken={(tok) => setBanner({ type: 'info', text: `Copied token ${tok} — paste it into Subject or Email body where needed.` })}
              onPreviewChange={setDynamicEmailPreview}
            />

            <EmailStudio
              formData={modalFormData}
              setFormData={setModalFormData}
              selectedKitObjects={EMPTY_ARRAY}
              campaignObjective={modalFormData.purpose}
              subHeading={modalFormData.sub_heading}
              purposeConfigs={purposeConfigs}
              subHeadingCatalog={subHeadingCatalog}
              platformProfile={platformProfile}
              dynamicPreview={dynamicEmailPreview}
            />

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setShowBuilderModal(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveTemplate}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingId ? 'Update Email Template' : 'Save Email Template'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CTA Inspector & Quick Link Editor Modal */}
      {ctaModalTemplate && ctaDraft && (() => {
        const liveCtas = extractHtmlCtas(ctaModalTemplate.html_content);
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <FaLink className="text-indigo-600" /> CTA Links &amp; Destinations ({liveCtas.length})
                  </h3>
                  <p className="text-xs text-slate-500">{ctaModalTemplate.name} — Edit existing CTA URLs or add new CTA buttons</p>
                </div>
                <button type="button" onClick={() => { setCtaModalTemplate(null); setCtaDraft(null); }} className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer">
                  <FaTimes />
                </button>
              </div>

              {/* Editable CTA Controls */}
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">Primary CTA &amp; Dual Action Buttons</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Primary CTA Button Text</label>
                      <input
                        type="text"
                        value={ctaDraft.primaryText}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, primaryText: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Primary CTA Destination URL</label>
                      <input
                        type="url"
                        value={ctaDraft.primaryUrl}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, primaryUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Dual Left Button Text</label>
                      <input
                        type="text"
                        value={ctaDraft.dualLeftText}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, dualLeftText: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Dual Left Destination URL</label>
                      <input
                        type="url"
                        value={ctaDraft.dualLeftUrl}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, dualLeftUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Dual Right Button Text</label>
                      <input
                        type="text"
                        value={ctaDraft.dualRightText}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, dualRightText: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Dual Right Destination URL</label>
                      <input
                        type="url"
                        value={ctaDraft.dualRightUrl}
                        onChange={(e) => setCtaDraft({ ...ctaDraft, dualRightUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Additional Custom CTAs */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">Additional Custom CTAs ({ctaDraft.extraButtons.length})</div>
                    <button
                      type="button"
                      onClick={() => setCtaDraft({ ...ctaDraft, extraButtons: [...ctaDraft.extraButtons, { text: '', url: 'https://store.solarkits.in/' }] })}
                      className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FaPlus className="w-2.5 h-2.5" /> Add CTA Link
                    </button>
                  </div>
                  {ctaDraft.extraButtons.length === 0 ? (
                    <p className="text-xs text-slate-500">No additional CTAs added yet. Click "+ Add CTA Link" to add another action button.</p>
                  ) : (
                    <div className="space-y-2">
                      {ctaDraft.extraButtons.map((btn, idx) => (
                        <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            placeholder="Button Label"
                            value={btn.text}
                            onChange={(e) => {
                              const next = [...ctaDraft.extraButtons];
                              next[idx] = { ...next[idx], text: e.target.value };
                              setCtaDraft({ ...ctaDraft, extraButtons: next });
                            }}
                            className="md:col-span-5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                          <input
                            type="url"
                            placeholder="https://..."
                            value={btn.url}
                            onChange={(e) => {
                              const next = [...ctaDraft.extraButtons];
                              next[idx] = { ...next[idx], url: e.target.value };
                              setCtaDraft({ ...ctaDraft, extraButtons: next });
                            }}
                            className="md:col-span-6 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setCtaDraft({ ...ctaDraft, extraButtons: ctaDraft.extraButtons.filter((_, i) => i !== idx) })}
                            className="md:col-span-1 p-2 text-rose-500 hover:text-rose-700 cursor-pointer flex justify-center"
                            title="Remove CTA"
                          >
                            <FaTrash />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Kit Card Links */}
                {ctaDraft.systemTiers.length > 0 && (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">Kit Showcase Card Links ({ctaDraft.systemTiers.length})</div>
                    {ctaDraft.systemTiers.map((tier, idx) => (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                        <div className="md:col-span-4 text-xs font-semibold truncate">{tier.title || `Kit #${idx + 1}`}</div>
                        <input
                          type="url"
                          value={tier.ctaUrl || ''}
                          onChange={(e) => {
                            const next = [...ctaDraft.systemTiers];
                            next[idx] = { ...next[idx], ctaUrl: e.target.value };
                            setCtaDraft({ ...ctaDraft, systemTiers: next });
                          }}
                          className="md:col-span-8 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Live HTML CTAs Table */}
              <div className="space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">All Live HTML Links in This Template ({liveCtas.length})</div>
                <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-500 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Slot</th>
                        <th className="px-3 py-2">Text / Label</th>
                        <th className="px-3 py-2">Opens At (href)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {liveCtas.map((c) => (
                        <tr key={c.index} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-1.5 text-slate-400">{c.index}</td>
                          <td className="px-3 py-1.5 font-mono text-[11px] text-indigo-600">{c.slot}</td>
                          <td className="px-3 py-1.5">{c.text || c.label}</td>
                          <td className="px-3 py-1.5 font-mono text-[11px] break-all">
                            {/^https?:\/\//i.test(c.href) ? (
                              <a href={c.href} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                                {c.href} <FaExternalLinkAlt className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            ) : c.href}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => { setCtaModalTemplate(null); setCtaDraft(null); }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingCtas}
                  onClick={handleSaveCtaChanges}
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingCtas ? 'Saving CTAs...' : 'Save CTA Changes to MongoDB'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
