import React, { useState, useEffect, useMemo } from 'react';
import {
  FaBullhorn,
  FaPlus,
  FaSave,
  FaTrash,
  FaCheckCircle,
  FaExclamationTriangle,
  FaLink,
  FaLayerGroup,
  FaPalette,
  FaArrowUp,
  FaArrowDown,
  FaSlidersH,
  FaEye,
  FaMousePointer,
  FaSyncAlt
} from 'react-icons/fa';
import { marketingHttp, extractApiError } from '../../marketing/services/marketingApi';

const PANEL_OPTIONS = [
  { id: 'epc_marketing', label: 'EPC Marketing Panel' },
  { id: 'lead_marketing', label: 'Lead Marketing Panel' }
];

const LEAD_SEGMENT_OPTIONS = [
  { id: 'franchisee_leads', label: 'Franchisee Leads' },
  { id: 'epc_signup_leads', label: 'EPC Signup Leads' },
  { id: 'epc_sales_leads', label: 'EPC Sales Leads' }
];

const EPC_GROUP_OPTIONS = [
  { id: 'registered', label: 'Registered EPC', desc: 'Completed basic signup' },
  { id: 'verified', label: 'Verified EPC', desc: 'GST & KYC approved' },
  { id: 'buyer', label: 'Buyer EPC', desc: '1+ historical kit purchase' }
];

const CTA_TYPES = [
  { id: 'primary', label: 'Primary CTA Button' },
  { id: 'secondary', label: 'Secondary Button' },
  { id: 'whatsapp', label: 'WhatsApp Desk Action' },
  { id: 'call', label: 'Call Helpline Action' },
  { id: 'brochure', label: 'Brochure / Datasheet' }
];

const STEP3_WIDGET_CATALOG = [
  {
    widget_type: 'kits_selector',
    label: 'Solar Combo Kits Selector',
    defaultTitle: 'Select In-Stock Solar Combo Kits & Volume Slabs',
    defaultBadge: 'Live Kits Catalog',
    allowedSources: [
      { id: 'warehouse_combo_kits', label: 'Warehouse Combo Kits (Serving Warehouse & Cluster Filtered)' },
      { id: 'govt_tender_configs', label: 'Govt & PM Surya Ghar Tender Kits (State Filtered)' },
      { id: 'core_solar_kits', label: 'Master Core Solar Kits' },
      { id: 'all_kits', label: 'All Combo Kits Merged' }
    ],
    defaultSource: 'warehouse_combo_kits'
  },
  {
    widget_type: 'offer_coupon_selector',
    label: 'OfferMaster Coupon Selector',
    defaultTitle: 'OfferMaster Promotional Coupon & Single-Use Rules',
    defaultBadge: 'OfferMaster DB',
    allowedSources: [{ id: 'offer_masters', label: 'OfferMaster Live Coupons DB' }],
    defaultSource: 'offer_masters'
  },
  {
    widget_type: 'incentive_voucher_fields',
    label: 'Voucher / Wallet Incentive Fields',
    defaultTitle: 'Campaign Voucher Code & Incentive Credit',
    defaultBadge: 'Incentive',
    allowedSources: [{ id: 'manual_voucher', label: 'Custom Campaign Voucher Config' }],
    defaultSource: 'manual_voucher'
  },
  {
    widget_type: 'depot_showcase',
    label: 'Warehouses / Franchise Depots Showcase',
    defaultTitle: 'Participating Regional Warehouses & Franchise Depots',
    defaultBadge: 'Company Warehouses DB',
    allowedSources: [{ id: 'serving_warehouses', label: 'Live Serving Company Warehouses DB' }],
    defaultSource: 'serving_warehouses'
  },
  {
    widget_type: 'datasheet_brochure_picker',
    label: 'Brochure / Datasheet & Website Form Link',
    defaultTitle: 'Product Datasheet, Brochure & Lead Form Showcase',
    defaultBadge: 'Assets & Forms',
    allowedSources: [
      { id: 'website_form_mappings', label: 'Website Form Mappings DB' },
      { id: 'marketing_templates_assets', label: 'Marketing Template Assets DB' }
    ],
    defaultSource: 'website_form_mappings'
  },
  {
    widget_type: 'onboarding_checklist',
    label: 'Onboarding Checklist & KYC Bonus',
    defaultTitle: 'EPC Partner Onboarding Checklist & KYC Bonus',
    defaultBadge: 'Onboarding & KYC',
    allowedSources: [
      { id: 'admin_checklist', label: 'Configurable Admin Checklist & KYC Bonus' },
      { id: 'website_form_mappings', label: 'Website Onboarding Form Links' }
    ],
    defaultSource: 'admin_checklist'
  }
];

const CONVERSION_UNITS = [
  { id: 'kits_sold', label: 'Solar Kits Sold / Orders' },
  { id: 'epc_signups', label: 'EPC Sign-ups & KYC Verifications' },
  { id: 'franchisee_applications', label: 'Franchisee Applications' },
  { id: 'store_visits', label: 'Depot / Store Walk-in Visits' },
  { id: 'cart_checkouts', label: 'Cart / Quote Recoveries' },
  { id: 'leads_generated', label: 'Qualified Lead Inquiries' }
];

const EMPTY_NEW_PURPOSE = {
  purpose_id: '',
  label: '',
  description: '',
  applicable_panels: ['epc_marketing', 'lead_marketing'],
  applicable_epc_groups: ['registered', 'verified', 'buyer'],
  applicable_lead_segments: ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'],
  default_cta: 'explore_offer',
  default_sub_heading: 'Marketing & Promotional',
  hero_banner_url: '',
  subject_prefix: 'SolarKits Update:',
  email_heading: '',
  hero_subtitle: '',
  promo_badge: '',
  body_intro: 'Hello {{name}}, discover tailored SolarKits offerings for {{company}} in {{state_name}}.',
  highlight_points: [],
  cta_text: 'Explore SolarKits',
  destination_url: 'https://store.solarkits.in/preconfigured-combo-kit',
  cta_buttons: [
    {
      button_key: 'primary_action',
      label: 'Explore SolarKits',
      button_type: 'primary',
      target_url: 'https://store.solarkits.in/preconfigured-combo-kit',
      link_source: 'platform_link',
      open_in_new_tab: true,
      is_default: true
    }
  ],
  step3_widgets: [],
  step5_goal_config: {
    conversion_unit: 'kits_sold',
    target_label: 'Target Conversion Volume',
    require_kit_target: true
  },
  primary_color: '#1E3A8A',
  accent_color: '#ea580c',
  wa_header_text: '',
  wa_body: '',
  wa_footer: '',
  is_active: true,
  sort_order: 20
};

const slugifyKey = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export default function MarketingPurposeSettingsPage() {
  const [activeTab, setActiveTab] = useState('purposes'); // 'purposes' | 'links' | 'branding'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);

  const [purposes, setPurposes] = useState([]);
  const [sourceCounts, setSourceCounts] = useState({});
  const [platformConfig, setPlatformConfig] = useState(null);
  const [formMappings, setFormMappings] = useState([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [panelFilter, setPanelFilter] = useState('all');
  const [selectedPurposeId, setSelectedPurposeId] = useState('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [editorStep, setEditorStep] = useState(1); // 1: Purpose, 2: CTAs & Links, 3: Step-3 Options
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [draft, setDraft] = useState(EMPTY_NEW_PURPOSE);

  // Links & Branding drafts
  const [linksDraft, setLinksDraft] = useState([]);
  const [brandingDraft, setBrandingDraft] = useState({
    brand_name: '',
    brand_email: '',
    contact_phone: '',
    whatsapp_number: '',
    logo_url: '',
    website_url: '',
    store_url: '',
    franchise_url: '',
    footer_address: '',
    default_intelligence_heading: '',
    default_intelligence_text: '',
    banner_assets: [],
    trust_metrics: []
  });

  const loadAll = async (preservePurposeId = null) => {
    setLoading(true);
    try {
      const [purpRes, platRes, formsRes] = await Promise.all([
        marketingHttp.get('/purposes'),
        marketingHttp.get('/platform-config'),
        marketingHttp.get('/form-mappings').catch(() => ({ data: { data: [] } }))
      ]);

      const purpList = purpRes.data?.data || [];
      const counts = purpRes.data?.step3SourceCounts || platRes.data?.step3SourceCounts || {};
      const pCfg = platRes.data?.data || purpRes.data?.platformConfig || {};

      setPurposes(purpList);
      setSourceCounts(counts);
      setPlatformConfig(pCfg);
      setFormMappings(Array.isArray(formsRes.data?.data) ? formsRes.data.data : []);
      setLinksDraft(Array.isArray(pCfg.platform_links) ? pCfg.platform_links : []);
      setBrandingDraft({
        brand_name: pCfg.brand_name || '',
        brand_email: pCfg.brand_email || '',
        contact_phone: pCfg.contact_phone || '',
        whatsapp_number: pCfg.whatsapp_number || '',
        logo_url: pCfg.logo_url || '',
        website_url: pCfg.website_url || '',
        store_url: pCfg.store_url || '',
        franchise_url: pCfg.franchise_url || '',
        footer_address: pCfg.footer_address || '',
        default_intelligence_heading: pCfg.default_intelligence_heading || '',
        default_intelligence_text: pCfg.default_intelligence_text || '',
        banner_assets: Array.isArray(pCfg.banner_assets) ? pCfg.banner_assets : [],
        trust_metrics: Array.isArray(pCfg.trust_metrics) ? pCfg.trust_metrics : []
      });

      const targetId = preservePurposeId || selectedPurposeId || purpList[0]?.purpose_id || '';
      const found = purpList.find((p) => p.purpose_id === targetId) || purpList[0];
      if (found && !isCreatingNew) {
        selectExistingPurpose(found);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to load Campaign & Marketing configuration') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectExistingPurpose = (p) => {
    setIsCreatingNew(false);
    setSelectedPurposeId(p.purpose_id);
    setDraft({
      ...EMPTY_NEW_PURPOSE,
      ...p,
      applicable_panels:
        Array.isArray(p.applicable_panels) && p.applicable_panels.length > 0
          ? p.applicable_panels
          : ['epc_marketing', 'lead_marketing'],
      applicable_epc_groups:
        Array.isArray(p.applicable_epc_groups) && p.applicable_epc_groups.length > 0
          ? p.applicable_epc_groups
          : ['registered', 'verified', 'buyer'],
      applicable_lead_segments: Array.isArray(p.applicable_lead_segments)
        ? p.applicable_lead_segments
        : ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'],
      cta_buttons: Array.isArray(p.cta_buttons) ? p.cta_buttons : [],
      step3_widgets: Array.isArray(p.step3_widgets) ? p.step3_widgets : [],
      highlight_points: Array.isArray(p.highlight_points) ? p.highlight_points : [],
      step5_goal_config: p.step5_goal_config || {
        conversion_unit: 'kits_sold',
        target_label: 'Target Conversion Volume',
        require_kit_target: true
      }
    });
  };

  const startCreatePurpose = () => {
    setIsCreatingNew(true);
    setSelectedPurposeId('');
    setEditorStep(1);
    const firstLink = linksDraft[0]?.url || brandingDraft.store_url || '';
    const firstBanner = brandingDraft.banner_assets?.[0]?.url || '';
    const scopedPanels =
      panelFilter === 'epc_marketing'
        ? ['epc_marketing']
        : panelFilter === 'lead_marketing'
          ? ['lead_marketing']
          : ['epc_marketing', 'lead_marketing'];
    setDraft({
      ...EMPTY_NEW_PURPOSE,
      applicable_panels: scopedPanels,
      hero_banner_url: firstBanner,
      destination_url: firstLink,
      sort_order: purposes.length + 1,
      cta_buttons: [
        {
          button_key: 'primary_cta',
          label: 'Explore Offer',
          button_type: 'primary',
          target_url: firstLink,
          link_source: 'platform_link',
          open_in_new_tab: true,
          is_default: true
        }
      ]
    });
  };

  const uniqueActiveLinks = useMemo(() => {
    const seen = new Set();
    return (linksDraft || []).filter((l) => {
      if (!l || l.is_active === false || !String(l.url || '').trim()) return false;
      const norm = String(l.url).trim().replace(/\/+$/, '').toLowerCase();
      if (seen.has(norm)) return false;
      seen.add(norm);
      return true;
    });
  }, [linksDraft]);

  const handleSaveCtaLinkToPlatform = async (idx, btn) => {
    const cleanUrl = String(btn?.target_url || '').trim();
    if (!cleanUrl) {
      setBanner({ type: 'error', text: 'Please enter a valid Link URL first.' });
      return;
    }
    const norm = cleanUrl.replace(/\/+$/, '').toLowerCase();
    const alreadyExists = (linksDraft || []).some(
      (l) => String(l.url || '').trim().replace(/\/+$/, '').toLowerCase() === norm
    );
    if (alreadyExists) {
      setBanner({ type: 'success', text: 'This link is already in Saved Links.' });
      return;
    }
    const newEntry = {
      link_key: `cta_link_${Date.now().toString().slice(-6)}`,
      group_name: 'Custom CTA Links',
      label: String(btn?.label || 'Custom CTA Link').trim(),
      url: cleanUrl,
      description: `Added from Purpose CTA (${draft.label || 'Purpose'})`,
      applicable_panels: draft.applicable_panels?.length ? draft.applicable_panels : ['epc_marketing', 'lead_marketing'],
      is_active: true,
      sort_order: (linksDraft || []).length + 1
    };
    const nextLinks = [...(linksDraft || []), newEntry];
    setSaving(true);
    setBanner(null);
    try {
      const res = await marketingHttp.put('/platform-config', { platform_links: nextLinks });
      if (res.data?.success) {
        setLinksDraft(nextLinks);
        updateCtaButton(idx, { target_url: cleanUrl, link_source: 'platform_link' });
        setBanner({ type: 'success', text: `Saved link "${newEntry.label}" (${cleanUrl}) to Saved Links!` });
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save link') });
    } finally {
      setSaving(false);
    }
  };

  const filteredPurposes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return purposes.filter((p) => {
      if (panelFilter !== 'all' && !(p.applicable_panels || []).includes(panelFilter)) return false;
      if (!q) return true;
      return (
        String(p.label || '').toLowerCase().includes(q) ||
        String(p.purpose_id || '').toLowerCase().includes(q)
      );
    });
  }, [purposes, searchTerm, panelFilter]);

  const handleSavePurpose = async () => {
    const cleanId = slugifyKey(draft.purpose_id || draft.label);
    if (!cleanId || !draft.label?.trim()) {
      setBanner({ type: 'error', text: 'Purpose Name and Purpose Key are required.' });
      return;
    }

    const defaultBtn = (draft.cta_buttons || []).find((b) => b.is_default) || draft.cta_buttons?.[0];
    const payload = {
      ...draft,
      purpose_id: cleanId,
      cta_text: defaultBtn?.label || draft.cta_text || 'Explore SolarKits',
      destination_url: defaultBtn?.target_url || draft.destination_url || brandingDraft.store_url || 'https://store.solarkits.in/preconfigured-combo-kit'
    };

    setSaving(true);
    setBanner(null);
    try {
      const res = isCreatingNew
        ? await marketingHttp.post('/purposes', payload)
        : await marketingHttp.put(`/purposes/${cleanId}`, payload);
      if (res.data?.success) {
        setBanner({ type: 'success', text: `Saved Purpose "${payload.label}" — live in EPC Marketing & Lead Marketing!` });
        setIsCreatingNew(false);
        await loadAll(cleanId);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save purpose configuration') });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePurpose = async () => {
    if (!draft.purpose_id || isCreatingNew) return;
    const isScopedPanel = panelFilter === 'epc_marketing' || panelFilter === 'lead_marketing';
    const isShared = isScopedPanel && (draft.applicable_panels || []).length > 1;
    const panelName = panelFilter === 'epc_marketing' ? 'EPC Marketing' : 'Lead Marketing';
    const confirmMsg = isShared
      ? `Remove Purpose "${draft.label}" from ${panelName} only? (It will stay active in the other panel.)`
      : `Delete Purpose "${draft.label}" permanently?`;
    if (!window.confirm(confirmMsg)) return;
    setSaving(true);
    setBanner(null);
    try {
      const qs = isScopedPanel ? `?panel=${encodeURIComponent(panelFilter)}` : '';
      const res = await marketingHttp.delete(`/purposes/${draft.purpose_id}${qs}`);
      setBanner({
        type: 'success',
        text: res.data?.message || (isShared ? `Removed "${draft.label}" from ${panelName}.` : `Deleted purpose "${draft.label}".`)
      });
      await loadAll('');
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to delete purpose') });
    } finally {
      setSaving(false);
    }
  };

  const handleSavePlatformLinks = async () => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await marketingHttp.put('/platform-config', { platform_links: linksDraft });
      if (res.data?.success) {
        setBanner({ type: 'success', text: 'Platform destination links updated in MongoDB!' });
        await loadAll(selectedPurposeId);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save platform links') });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBranding = async () => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await marketingHttp.put('/platform-config', brandingDraft);
      if (res.data?.success) {
        setBanner({ type: 'success', text: 'Brand helpline, banners & metrics saved to MongoDB!' });
        await loadAll(selectedPurposeId);
      }
    } catch (err) {
      setBanner({ type: 'error', text: extractApiError(err, 'Failed to save brand configuration') });
    } finally {
      setSaving(false);
    }
  };

  // Purpose editor mutators
  const addCtaButton = () => {
    const defaultLink = linksDraft[0]?.url || brandingDraft.store_url || '';
    const idx = (draft.cta_buttons || []).length + 1;
    setDraft((prev) => ({
      ...prev,
      cta_buttons: [
        ...(prev.cta_buttons || []),
        {
          button_key: `cta_${idx}`,
          label: `Action Button ${idx}`,
          button_type: idx === 1 ? 'primary' : 'secondary',
          target_url: defaultLink,
          link_source: 'platform_link',
          open_in_new_tab: true,
          is_default: (prev.cta_buttons || []).length === 0
        }
      ]
    }));
  };

  const updateCtaButton = (idx, patch) => {
    setDraft((prev) => {
      const next = (prev.cta_buttons || []).map((btn, i) => {
        if (i === idx) return { ...btn, ...patch };
        if (patch.is_default === true) return { ...btn, is_default: false };
        return btn;
      });
      return { ...prev, cta_buttons: next };
    });
  };

  const removeCtaButton = (idx) => {
    setDraft((prev) => {
      const filtered = (prev.cta_buttons || []).filter((_, i) => i !== idx);
      if (filtered.length > 0 && !filtered.some((b) => b.is_default)) {
        filtered[0] = { ...filtered[0], is_default: true };
      }
      return { ...prev, cta_buttons: filtered };
    });
  };

  const addStep3Widget = (widgetType) => {
    const meta = STEP3_WIDGET_CATALOG.find((w) => w.widget_type === widgetType) || STEP3_WIDGET_CATALOG[0];
    setDraft((prev) => ({
      ...prev,
      step3_widgets: [
        ...(prev.step3_widgets || []),
        {
          widget_key: `${meta.widget_type}_${Date.now().toString().slice(-4)}`,
          widget_type: meta.widget_type,
          title: meta.defaultTitle,
          subtitle: '',
          badge_text: meta.defaultBadge,
          data_source: meta.defaultSource,
          config: meta.widget_type === 'onboarding_checklist' ? { checklist_items: [] } : {},
          is_enabled: true,
          sort_order: (prev.step3_widgets || []).length + 1
        }
      ]
    }));
  };

  const updateStep3Widget = (idx, patch) => {
    setDraft((prev) => ({
      ...prev,
      step3_widgets: (prev.step3_widgets || []).map((w, i) => (i === idx ? { ...w, ...patch } : w))
    }));
  };

  const moveStep3Widget = (idx, dir) => {
    setDraft((prev) => {
      const arr = [...(prev.step3_widgets || [])];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return {
        ...prev,
        step3_widgets: arr.map((w, i) => ({ ...w, sort_order: i + 1 }))
      };
    });
  };

  const removeStep3Widget = (idx) => {
    setDraft((prev) => ({
      ...prev,
      step3_widgets: (prev.step3_widgets || []).filter((_, i) => i !== idx)
    }));
  };

  /** Toggle a Step-3 module card ON or OFF with one click */
  const toggleStep3Widget = (widgetType) => {
    const existingIdx = (draft.step3_widgets || []).findIndex((w) => w.widget_type === widgetType);
    if (existingIdx >= 0) {
      const current = draft.step3_widgets[existingIdx];
      updateStep3Widget(existingIdx, { is_enabled: current.is_enabled === false });
    } else {
      addStep3Widget(widgetType);
    }
  };

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100 max-w-7xl mx-auto pb-16">
      {/* Header Banner */}
      <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center text-white shadow-md">
              <FaBullhorn size={22} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl md:text-2xl font-black text-text-primary">
                  Campaign Purposes, CTA Buttons & Step-3 Engine Settings
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  Admin Single Source of Truth (EPC + Lead Marketing)
                </span>
              </div>
              <p className="text-xs md:text-sm text-text-secondary mt-1">
                Centrally define every campaign purpose/objective, CTA action buttons, opening links, and exactly what dynamic DB sections appear inside Step 3 across both EPC Marketing & Lead Marketing panels.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => loadAll(selectedPurposeId)}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl border border-border hover:bg-surface-hover text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <FaSyncAlt className={loading ? 'animate-spin' : ''} /> Refresh DB
          </button>
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-border">
          {[
            { id: 'purposes', label: `Campaign Purposes & Step-3 Builder (${purposes.length})`, icon: <FaLayerGroup /> },
            { id: 'links', label: `Platform Destination Links (${linksDraft.length})`, icon: <FaLink /> },
            { id: 'branding', label: 'Brand Helpline, Banners & Metrics', icon: <FaPalette /> }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === t.id
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${banner.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
            }`}
        >
          {banner.type === 'success' ? <FaCheckCircle /> : <FaExclamationTriangle />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* TAB 1: PURPOSES, CTAS & STEP-3 WIDGETS */}
      {activeTab === 'purposes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Master Purpose List */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black">Defined Purposes ({filteredPurposes.length})</h2>
              <button
                type="button"
                onClick={startCreatePurpose}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <FaPlus /> New Purpose
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                placeholder="Search purpose name or key..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
              <div className="flex gap-1 text-[11px] font-bold">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'epc_marketing', label: 'EPC Marketing' },
                  { id: 'lead_marketing', label: 'Lead Marketing' }
                ].map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setPanelFilter(pf.id)}
                    className={`flex-1 py-1.5 rounded-lg border cursor-pointer ${panelFilter === pf.id
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                  >
                    {pf.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {filteredPurposes.map((p) => {
                const isSelected = !isCreatingNew && selectedPurposeId === p.purpose_id;
                return (
                  <button
                    key={p.purpose_id}
                    type="button"
                    onClick={() => selectExistingPurpose(p)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${isSelected
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1">
                        {p.label}
                      </span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${p.is_active !== false ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        title={p.is_active !== false ? 'Active' : 'Inactive'}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">{p.purpose_id}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[10px] font-bold">
                      {(p.applicable_panels || []).includes('epc_marketing') && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                          EPC
                        </span>
                      )}
                      {(p.applicable_panels || []).includes('lead_marketing') && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300">
                          Lead
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                        {(p.cta_buttons || []).length} CTAs
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                        {(p.step3_widgets || []).filter((w) => w.is_enabled !== false).length} Step-3 Sections
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Purpose Config Editor — Clean 3-Step Guided Flow */}
          <div className="lg:col-span-8 space-y-4">
            {/* Step-by-Step Progress Header */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {isCreatingNew ? 'Create New Purpose' : `Editing: ${draft.label || 'Purpose'}`}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Simple 3-step setup: 1. Purpose → 2. Step-3 Options Below → 3. CTA Buttons &amp; Links
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={draft.is_active !== false}
                    onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Active in Panels</span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[
                  { step: 1, title: '1. Purpose & Panels', sub: 'Name & where it shows' },
                  {
                    step: 2,
                    title: '2. Step-3 Options Below',
                    sub: `${(draft.step3_widgets || []).filter((w) => w.is_enabled !== false).length} active`
                  },
                  { step: 3, title: '3. CTA Buttons & Links', sub: `${(draft.cta_buttons || []).length} button(s)` }
                ].map((s) => {
                  const active = editorStep === s.step;
                  return (
                    <button
                      key={s.step}
                      type="button"
                      onClick={() => setEditorStep(s.step)}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                        }`}
                    >
                      <div className="text-xs font-black">{s.title}</div>
                      <div className={`text-[10px] mt-0.5 ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                        {s.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* STEP 1: Purpose & Panel Visibility */}
            {editorStep === 1 && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs text-xs">
                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-200">
                    Purpose Name * <span className="font-normal text-slate-400">(User ko dropdown/cards mein ye naam dikhega)</span>
                  </label>
                  <input
                    type="text"
                    value={draft.label}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        label: val,
                        purpose_id: isCreatingNew ? slugifyKey(val) : prev.purpose_id
                      }));
                    }}
                    placeholder="e.g. Discount Coupon & Promotional Offer"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold text-sm"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-200">
                    Short Description <span className="font-normal text-slate-400">(Optional helper line)</span>
                  </label>
                  <input
                    type="text"
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="e.g. Distribute discount coupons for solar combo kits"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-3">
                  <div>
                    <label className="block font-bold mb-1.5">Show This Purpose In Which Panels?</label>
                    <div className="flex flex-wrap gap-2">
                      {PANEL_OPTIONS.map((pnl) => {
                        const checked = (draft.applicable_panels || []).includes(pnl.id);
                        return (
                          <label
                            key={pnl.id}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-bold cursor-pointer ${checked
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 text-indigo-700 dark:text-indigo-300'
                              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                              }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setDraft((prev) => {
                                  const cur = new Set(prev.applicable_panels || []);
                                  if (e.target.checked) cur.add(pnl.id);
                                  else cur.delete(pnl.id);
                                  return { ...prev, applicable_panels: Array.from(cur) };
                                });
                              }}
                            />
                            <span>{pnl.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {(draft.applicable_panels || []).includes('epc_marketing') && (
                    <div>
                      <label className="block font-bold mb-1.5">Eligible EPC Types (EPC Marketing Panel):</label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {EPC_GROUP_OPTIONS.map((grp) => {
                          const checked = (draft.applicable_epc_groups || []).includes(grp.id);
                          return (
                            <label
                              key={grp.id}
                              className={`p-2.5 rounded-xl border text-[11px] cursor-pointer flex flex-col justify-between transition-all ${checked
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 text-indigo-800 dark:text-indigo-200'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                            >
                              <div className="flex items-center justify-between gap-2 font-bold">
                                <span>{grp.label}</span>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setDraft((prev) => {
                                      const cur = new Set(prev.applicable_epc_groups || []);
                                      if (e.target.checked) cur.add(grp.id);
                                      else cur.delete(grp.id);
                                      return { ...prev, applicable_epc_groups: Array.from(cur) };
                                    });
                                  }}
                                />
                              </div>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{grp.desc}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(draft.applicable_panels || []).includes('lead_marketing') && (
                    <div>
                      <label className="block font-bold mb-1.5">Eligible Lead Marketing Segments:</label>
                      <div className="flex flex-wrap gap-2">
                        {LEAD_SEGMENT_OPTIONS.map((seg) => {
                          const checked = (draft.applicable_lead_segments || []).includes(seg.id);
                          return (
                            <label
                              key={seg.id}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${checked
                                ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-400 text-teal-700 dark:text-teal-300'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                                }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setDraft((prev) => {
                                    const cur = new Set(prev.applicable_lead_segments || []);
                                    if (e.target.checked) cur.add(seg.id);
                                    else cur.delete(seg.id);
                                    return { ...prev, applicable_lead_segments: Array.from(cur) };
                                  });
                                }}
                              />
                              <span>{seg.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Collapsible Advanced Settings (keeps main UI super clean) */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {showAdvanced ? '▾ Hide Advanced Settings (ID, Step-5 Goal & Email Defaults)' : '▸ Show Advanced Settings (ID, Step-5 Goal & Email Defaults)'}
                  </button>

                  {showAdvanced && (
                    <div className="mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold mb-1">Purpose Key (ID) *</label>
                          <input
                            type="text"
                            value={draft.purpose_id}
                            disabled={!isCreatingNew}
                            onChange={(e) => setDraft({ ...draft, purpose_id: slugifyKey(e.target.value) })}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono disabled:opacity-70"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">Sort Order</label>
                          <input
                            type="number"
                            value={draft.sort_order}
                            onChange={(e) => setDraft({ ...draft, sort_order: Number(e.target.value || 0) })}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">Step-5 Goal Metric</label>
                          <select
                            value={draft.step5_goal_config?.conversion_unit || 'kits_sold'}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                step5_goal_config: { ...(draft.step5_goal_config || {}), conversion_unit: e.target.value }
                              })
                            }
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                          >
                            {CONVERSION_UNITS.map((cu) => (
                              <option key={cu.id} value={cu.id}>{cu.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-bold mb-1">Step-5 Target Label</label>
                          <input
                            type="text"
                            value={draft.step5_goal_config?.target_label || ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                step5_goal_config: { ...(draft.step5_goal_config || {}), target_label: e.target.value }
                              })
                            }
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div>
                          <label className="block font-bold mb-1">Email Subject Prefix</label>
                          <input
                            type="text"
                            value={draft.subject_prefix || ''}
                            onChange={(e) => setDraft({ ...draft, subject_prefix: e.target.value })}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">Email Headline</label>
                          <input
                            type="text"
                            value={draft.email_heading || ''}
                            onChange={(e) => setDraft({ ...draft, email_heading: e.target.value })}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: CTA Buttons & Links */}
            {editorStep === 3 && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
                  <div>
                    <h3 className="text-sm font-black flex items-center gap-2">
                      <FaMousePointer className="text-emerald-600" />
                      CTA Buttons &amp; Opening Links
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Is Purpose ke liye kaunse CTA buttons dikhenge aur click karne par kaunsi link khulegi.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addCtaButton}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FaPlus /> Add CTA Button
                  </button>
                </div>

                {(draft.cta_buttons || []).length === 0 ? (
                  <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-center text-slate-500">
                    Abhi koi CTA button nahi hai. Upar <strong>+ Add CTA Button</strong> par click karein.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(draft.cta_buttons || []).map((btn, idx) => (
                      <div
                        key={`${btn.button_key}-${idx}`}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                          <div className="md:col-span-5">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Button Text *</label>
                            <input
                              type="text"
                              value={btn.label}
                              onChange={(e) => updateCtaButton(idx, { label: e.target.value })}
                              placeholder="e.g. Apply Coupon & Claim Offer"
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Button Role</label>
                            <select
                              value={btn.button_type || 'primary'}
                              onChange={(e) => updateCtaButton(idx, { button_type: e.target.value })}
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                            >
                              {CTA_TYPES.map((ct) => (
                                <option key={ct.id} value={ct.id}>{ct.label}</option>
                              ))}
                            </select>
                          </div>
                          <div className="md:col-span-3 flex items-center gap-2 pt-4">
                            <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                              <input
                                type="radio"
                                name="default_cta_btn"
                                checked={Boolean(btn.is_default)}
                                onChange={() => updateCtaButton(idx, { is_default: true })}
                              />
                              <span>Default CTA</span>
                            </label>
                          </div>
                          <div className="md:col-span-1 flex justify-end pt-4">
                            <button
                              type="button"
                              onClick={() => removeCtaButton(idx)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Delete CTA Button"
                            >
                              <FaTrash />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Select Link From Saved Links
                            </label>
                            <select
                              value={
                                uniqueActiveLinks.find(
                                  (l) =>
                                    String(l.url).trim().replace(/\/+$/, '').toLowerCase() ===
                                    String(btn.target_url || '').trim().replace(/\/+$/, '').toLowerCase()
                                )?.url || '__custom__'
                              }
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') {
                                  updateCtaButton(idx, { target_url: e.target.value, link_source: 'platform_link' });
                                }
                              }}
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                            >
                              <option value="__custom__">-- Custom URL Below --</option>
                              {uniqueActiveLinks.map((l) => (
                                <option key={l.link_key || l.url} value={l.url}>
                                  [{l.group_name}] {l.label} — {l.url}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Link URL (Jo Click Par Khulega) *
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={btn.target_url || ''}
                                onChange={(e) => updateCtaButton(idx, { target_url: e.target.value, link_source: 'custom' })}
                                placeholder="https://store.solarkits.in/..."
                                className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
                              />
                              {btn.target_url &&
                                !uniqueActiveLinks.some(
                                  (l) =>
                                    String(l.url).trim().replace(/\/+$/, '').toLowerCase() ===
                                    String(btn.target_url).trim().replace(/\/+$/, '').toLowerCase()
                                ) && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleSaveCtaLinkToPlatform(idx, btn)}
                                    className="px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                                    title="Save this custom URL into Saved Links"
                                  >
                                    <FaSave /> Save Link
                                  </button>
                                )}
                              {btn.target_url && (
                                <a
                                  href={btn.target_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-indigo-600 font-bold hover:bg-indigo-50"
                                  title="Test link in new tab"
                                >
                                  ↗
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: Visual 1-Click Toggle Cards for What Appears Below in Step 3 */}
            {editorStep === 2 && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs text-xs">
                <div className="pb-3 border-b border-slate-100 dark:border-slate-700">
                  <h3 className="text-sm font-black flex items-center gap-2">
                    <FaLayerGroup className="text-amber-600" />
                    Step 3 Mein Neeche Kya-Kya Select Karne Ko Aayega?
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Bas neeche diye cards mein se jo cheezein chahiye unhe <strong>ON</strong> karein aur select karein ki data kahan se aayega.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {STEP3_WIDGET_CATALOG.map((cat) => {
                    const widgetIdx = (draft.step3_widgets || []).findIndex((w) => w.widget_type === cat.widget_type);
                    const w = widgetIdx >= 0 ? draft.step3_widgets[widgetIdx] : null;
                    const isOn = Boolean(w && w.is_enabled !== false);
                    const dbCount = sourceCounts?.[w?.data_source || cat.defaultSource];

                    return (
                      <div
                        key={cat.widget_type}
                        className={`p-3.5 rounded-xl border transition-all ${isOn
                          ? 'bg-indigo-50/50 dark:bg-indigo-950/25 border-indigo-400 shadow-xs'
                          : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700'
                          }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{cat.label}</span>
                              {dbCount !== undefined && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-bold">
                                  {dbCount} in DB
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleStep3Widget(cat.widget_type)}
                            className={`px-3 py-1 rounded-full text-[10px] font-black cursor-pointer shrink-0 transition-all ${isOn
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                          >
                            {isOn ? 'ON ✓' : 'OFF'}
                          </button>
                        </div>

                        {isOn && w && (
                          <div className="mt-3 pt-2.5 border-t border-indigo-200/70 dark:border-indigo-800/50 space-y-2">
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Heading (Step 3 mein dikhega)
                              </label>
                              <input
                                type="text"
                                value={w.title || ''}
                                onChange={(e) => updateStep3Widget(widgetIdx, { title: e.target.value })}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                              />
                            </div>
                            {cat.allowedSources.length > 1 && (
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                  Data Source (Kahan se load hoga)
                                </label>
                                <select
                                  value={w.data_source || cat.defaultSource}
                                  onChange={(e) => updateStep3Widget(widgetIdx, { data_source: e.target.value })}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 font-semibold"
                                >
                                  {cat.allowedSources.map((src) => (
                                    <option key={src.id} value={src.id}>{src.label}</option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live Summary Bar */}
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] flex flex-wrap items-center gap-2">
                  <span className="font-black text-slate-700 dark:text-slate-200">Summary:</span>
                  <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 font-bold">{draft.label || 'Untitled'}</span>
                  <span>→</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-bold">
                    {(draft.cta_buttons || []).length} CTA(s)
                  </span>
                  <span>→</span>
                  <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 font-bold">
                    {(draft.step3_widgets || []).filter((w) => w.is_enabled !== false).map((w) => w.title || w.widget_type).join(', ') || 'No Step-3 modules'}
                  </span>
                </div>
              </div>
            )}

            {/* Step Navigation + Save Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 text-white shadow-lg">
              <div className="flex items-center gap-2">
                {editorStep > 1 && (
                  <button
                    type="button"
                    onClick={() => setEditorStep((s) => Math.max(1, s - 1))}
                    className="px-3.5 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer"
                  >
                    ← Back
                  </button>
                )}
                {editorStep < 3 && (
                  <button
                    type="button"
                    onClick={() => setEditorStep((s) => Math.min(3, s + 1))}
                    className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-xs font-bold cursor-pointer"
                  >
                    Next Step →
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isCreatingNew && draft.purpose_id && (
                  <button
                    type="button"
                    onClick={handleDeletePurpose}
                    disabled={saving}
                    className="px-4 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FaTrash /> Delete
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSavePurpose}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer"
                >
                  <FaSave /> {saving ? 'Saving...' : 'Save Purpose'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PLATFORM DESTINATION LINKS */}
      {activeTab === 'links' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
            <div>
              <h2 className="text-sm font-black">Approved Platform Destination Links Directory</h2>
              <p className="text-[11px] text-slate-500">
                Replaces hardcoded link arrays — used inside Purpose CTA pickers, Create Campaign Wizard, Email Studio, and Lead Campaigns.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setLinksDraft((prev) => [
                    ...prev,
                    {
                      link_key: `link_${Date.now().toString().slice(-5)}`,
                      group_name: 'SolarKits B2B Store & Kits',
                      label: 'New Destination Page',
                      url: 'https://store.solarkits.in/',
                      description: '',
                      applicable_panels: ['epc_marketing', 'lead_marketing'],
                      is_active: true,
                      sort_order: prev.length + 1
                    }
                  ])
                }
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <FaPlus /> Add Link
              </button>
              <button
                type="button"
                onClick={handleSavePlatformLinks}
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FaSave /> {saving ? 'Saving...' : 'Save All Links'}
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {linksDraft.map((lnk, idx) => (
              <div
                key={`${lnk.link_key}-${idx}`}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
              >
                <div className="md:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Group Category</label>
                  <input
                    type="text"
                    value={lnk.group_name || ''}
                    onChange={(e) =>
                      setLinksDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, group_name: e.target.value } : x)))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Display Label</label>
                  <input
                    type="text"
                    value={lnk.label || ''}
                    onChange={(e) =>
                      setLinksDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Destination URL</label>
                  <input
                    type="text"
                    value={lnk.url || ''}
                    onChange={(e) =>
                      setLinksDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
                  />
                </div>
                <div className="md:col-span-1 flex items-center justify-end gap-2 pt-4">
                  <input
                    type="checkbox"
                    checked={lnk.is_active !== false}
                    onChange={(e) =>
                      setLinksDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, is_active: e.target.checked } : x)))
                    }
                    title="Active"
                  />
                  <button
                    type="button"
                    onClick={() => setLinksDraft((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <FaTrash />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: BRAND HELPLINE, BANNERS & METRICS */}
      {activeTab === 'branding' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-5 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
            <div>
              <h2 className="text-sm font-black">Central Brand Profile, Helpline & Hero Banners</h2>
              <p className="text-[11px] text-slate-500">
                Single MongoDB source for contact numbers, official email footers, banners, and trust metrics across all templates.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveBranding}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FaSave /> {saving ? 'Saving...' : 'Save Brand Config'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold mb-1">Brand Display Name</label>
              <input
                type="text"
                value={brandingDraft.brand_name}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, brand_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Support / Brand Email</label>
              <input
                type="text"
                value={brandingDraft.brand_email}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, brand_email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Helpline Display Phone</label>
              <input
                type="text"
                value={brandingDraft.contact_phone}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, contact_phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">WhatsApp Digits (wa.me)</label>
              <input
                type="text"
                value={brandingDraft.whatsapp_number}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, whatsapp_number: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Main Website URL</label>
              <input
                type="text"
                value={brandingDraft.website_url}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, website_url: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Storefront URL</label>
              <input
                type="text"
                value={brandingDraft.store_url}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, store_url: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block font-bold mb-1">Header Brand Logo URL</label>
              <input
                type="text"
                value={brandingDraft.logo_url}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, logo_url: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-[11px]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block font-bold mb-1">Footer Legal Line</label>
              <input
                type="text"
                value={brandingDraft.footer_address}
                onChange={(e) => setBrandingDraft({ ...brandingDraft, footer_address: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-700 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-black">Hero Banner Assets Catalog ({(brandingDraft.banner_assets || []).length})</h3>
              <button
                type="button"
                onClick={() =>
                  setBrandingDraft((prev) => ({
                    ...prev,
                    banner_assets: [
                      ...(prev.banner_assets || []),
                      { asset_key: `banner_${Date.now().toString().slice(-4)}`, label: 'New Banner', url: '' }
                    ]
                  }))
                }
                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <FaPlus /> Add Banner
              </button>
            </div>
            {(brandingDraft.banner_assets || []).map((b, idx) => (
              <div key={`${b.asset_key}-${idx}`} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={b.label}
                  onChange={(e) =>
                    setBrandingDraft((prev) => ({
                      ...prev,
                      banner_assets: prev.banner_assets.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                    }))
                  }
                  placeholder="Banner Name"
                  className="md:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
                />
                <input
                  type="text"
                  value={b.url}
                  onChange={(e) =>
                    setBrandingDraft((prev) => ({
                      ...prev,
                      banner_assets: prev.banner_assets.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x))
                    }))
                  }
                  placeholder="https://..."
                  className="md:col-span-7 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setBrandingDraft((prev) => ({
                      ...prev,
                      banner_assets: prev.banner_assets.filter((_, i) => i !== idx)
                    }))
                  }
                  className="md:col-span-1 p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer flex justify-end"
                >
                  <FaTrash />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
