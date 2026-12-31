import React, { useState, useEffect, useMemo, useRef } from 'react';
import WhatsAppRegionLanguagePanel from './components/WhatsAppRegionLanguagePanel';
import useSmartAutoRefresh from '../../../../hooks/useSmartAutoRefresh';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  FaBullhorn,
  FaArrowLeft,
  FaArrowRight,
  FaCheck,
  FaCheckCircle,
  FaEnvelope,
  FaWhatsapp,
  FaUsers,
  FaMapMarkerAlt,
  FaCogs,
  FaCalendarAlt,
  FaEye,
  FaExclamationTriangle,
  FaPaperPlane,
  FaInfoCircle,
  FaTag,
  FaWarehouse,
  FaChartLine,
  FaClock,
  FaEdit,
  FaRocket,
  FaShieldAlt,
  FaBoxes,
  FaCoins,
  FaPlus,
  FaTimes,
  FaGift,
  FaExternalLinkAlt,
  FaFilter,
  FaLayerGroup,
  FaMapPin,
  FaUserPlus,
  FaStore,
  FaVideo,
  FaImage,
  FaPlay,
  FaListUl,
  FaBan,
  FaLandmark,
  FaCog
} from 'react-icons/fa';
import IndiaTargetingMap from './components/IndiaTargetingMap';
import WhatsAppStudio from './components/WhatsAppStudio';
import EmailStudio from './components/EmailStudio';
import DynamicGroupDataPanel, { DEFAULT_DYNAMIC_DATA_CONFIG } from './components/DynamicGroupDataPanel';
import DynamicStep3PurposeRenderer from './components/DynamicStep3PurposeRenderer';
import { marketingHttp, extractApiError, ADMIN_API_BASE } from './services/marketingApi';
import { cachedGet } from '../../utils/cachedGet';
import { leadMarketingHttp } from '../../../lead-marketing/services/leadMarketingApi';
import {
  DEFAULT_EXECUTIVE_CREATIVE,
  groupPlatformLinks,
  findPlatformLinkMeta,
  generateResponsiveEmailHtml,
  buildCreativeFromPurposeSubHeading
} from './services/emailTemplateGenerator';
import {
  fetchAreaKits,
  fetchMarketingMasterResources,
  fetchLiveQueueStatus,
  fetchLiveGovtTenderConfigs,
  fetchMarketingStates,
  fetchMarketingLeadSources,
  fetchMarketingAutomations
} from './services/marketingDataService';

const WIZARD_STEPS = [
  { id: 1, label: 'Details & Senders', icon: FaBullhorn, desc: 'Identity, channel, owner & senders' },
  { id: 2, label: 'Area & Audience', icon: FaMapMarkerAlt, desc: 'States, clusters, lead sources & consent' },
  { id: 3, label: 'Purpose, Kits & Coupon', icon: FaGift, desc: 'Objective, area kits & OfferMaster' },
  { id: 4, label: 'Creative Studio', icon: FaCogs, desc: 'WhatsApp & Email template studio' },
  { id: 5, label: 'MIS Targets', icon: FaChartLine, desc: 'Pipeline goals & conversion targets' },
  { id: 6, label: 'Schedule & Suppression', icon: FaCalendarAlt, desc: 'Timing, frequency & smart stop rules' },
  { id: 7, label: 'Review & Launch', icon: FaRocket, desc: 'Live test send & database dispatch' }
];

export default function CreateCampaignWizard({ panelMode = '' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const editCampaignId = searchParams.get('edit') || '';
  const [editingOriginalStatus, setEditingOriginalStatus] = useState('');
  const isLeadMarketingPanel =
    panelMode === 'lead_marketing' ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/lead-marketing-panel'));
  const appliedTerritoryPrefillRef = useRef(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [creativeChannelTab, setCreativeChannelTab] = useState('WHATSAPP');

  // Live master resources, lead sources & govt tender configs from MongoDB
  const [clustersList, setClustersList] = useState([]);
  const [warehousesList, setWarehousesList] = useState([]);
  const [activeStatesList, setActiveStatesList] = useState([]);
  const [liveKitsCatalog, setLiveKitsCatalog] = useState([]);
  const [ownersList, setOwnersList] = useState([]);
  const [industriesList, setIndustriesList] = useState([]);
  const [couponsList, setCouponsList] = useState([]);
  const [sendersList, setSendersList] = useState([]);
  const [dbTemplates, setDbTemplates] = useState([]);
  const [purposeConfigs, setPurposeConfigs] = useState([]);
  const [subHeadingCatalog, setSubHeadingCatalog] = useState([]);
  const [platformProfile, setPlatformProfile] = useState(null);
  const [platformLinks, setPlatformLinks] = useState([]);
  const [showAllPurposeTemplates, setShowAllPurposeTemplates] = useState(false);
  const [emailLangFilter, setEmailLangFilter] = useState('');
  const [marketingStates, setMarketingStates] = useState([]);
  const [leadSourcesList, setLeadSourcesList] = useState([]);
  const [savedJourneys, setSavedJourneys] = useState([]);
  const [selectedJourneyId, setSelectedJourneyId] = useState('');
  const [showNumericLeadSources, setShowNumericLeadSources] = useState(false);
  const [groupsCatalogList, setGroupsCatalogList] = useState([]);
  const [epcTypesCatalogList, setEpcTypesCatalogList] = useState([]);
  const [govtTenderConfigsList, setGovtTenderConfigsList] = useState([]);
  const [queueStatus, setQueueStatus] = useState(null);
  const [loadingData, setLoadingData] = useState(true);

  // Live audience preview & submission state
  const [audiencePreview, setAudiencePreview] = useState({
    total_eligible: 0,
    total_excluded: 0,
    unsubscribed_skipped: 0,
    consent_skipped: 0,
    sample_preview: [],
    consent_breakdown: { email_consented: 0, whatsapp_consented: 0, total_accounts: 0, imported_leads: 0 }
  });
  const [previewLoading, setPreviewLoading] = useState(false);
  const [audienceChannelFilter, setAudienceChannelFilter] = useState('all');
  const [audienceVerifiedExpFilter, setAudienceVerifiedExpFilter] = useState('all'); // 'all' | 'experienced' | 'new'
  const [expandedClusterDistrictId, setExpandedClusterDistrictId] = useState(null);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  // Real test send state
  const [testEmail, setTestEmail] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [dynamicEmailPreview, setDynamicEmailPreview] = useState(null);
  const [quotaExhaustedModal, setQuotaExhaustedModal] = useState({ open: false, message: '', channel: 'email' });

  // Form State
  const [formData, setFormData] = useState({
    // Step 1: Details, Owner, Budget & Senders
    campaignName: '',
    assigned_manager: '',
    owner: 'Ravi Harsoda',
    owner_email: 'ravi.s@sunnovative.com',
    budget: 0,
    channel: 'BOTH', // EMAIL | WHATSAPP | BOTH
    status: 'draft',
    email_sender_id: '',
    sender_email: 'marketing@solarkits.in',
    whatsapp_sender_id: '',

    // Step 2: Multi-Area, Lead Sources & Audience
    selectedStates: [],
    selectedClusterIds: [],
    selectedDistricts: [],
    locationCategories: [],
    selectedPincodesText: '',
    servingWarehouses: [],
    locationBasis: 'registered',
    inactivityWindow: 'all',
    industryPreference: 'ALL',
    selectedIndustryIds: [],
    preferenceStatus: 'all',
    selectedCountryNames: [],
    require_consent: false,
    include_imported_leads: true,
    selectedLeadSources: [],
    selectedGroupNames: [],
    selectedEpcTypes: [],
    audienceGroups: {
      registered: true,
      verified: true,
      buyer: true
    },

    // Step 3: Purpose, Dependent Modules & CTA Engine (Admin-Driven)
    objective: '',
    subHeading: '',
    destinationUrl: '',
    ctaText: '',
    ctaButtons: [],
    step3Payload: {},
    selectedKitIds: [],
    kitMoqs: {},
    hasCoupon: false,
    coupon_offer_id: '',
    couponCode: '',
    discountType: 'per_kit', // 'flat' | 'per_kit' | 'percent'
    discountValue: 0,
    minOrderQty: 1,
    includeKitDetailsInCreative: true,
    couponExpiry: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 16),
    singleUsePerEpc: true,
    deactivateOnCampaignEnd: true,

    // Step 4: Creative & Message Template Studio
    templateMode: 'custom', // 'preset' | 'custom'
    selectedWhatsAppTemplateId: '',
    wa_language_mode: 'fixed',
    wa_state_language_map: {},
    selectedEmailTemplateId: '',
    emailSubject: '',
    emailPreviewText: '',
    dynamicDataConfig: {
      ...DEFAULT_DYNAMIC_DATA_CONFIG,
      source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing'
    },
    customCreative: {
      ...DEFAULT_EXECUTIVE_CREATIVE
    },

    // Step 5: MIS Target Reference (Connected directly to Step 3 kits)
    targetKitCount: 25,
    targetLeads: 50,
    quarterlyKitGoal: 50,
    achievedBaseline: 0,
    kitTargets: {},
    targetEpcSignups: 50,

    // Step 6: Schedule & Smart Suppression Guard
    launchMode: 'immediate', // 'immediate' | 'scheduled'
    scheduledDate: '',
    scheduledTime: '',
    enableRecurringSchedule: false,
    repeatFrequency: 'once', // 'once' | 'daily' | 'weekly' | 'monthly'
    repeatDay: 'Monday',
    repeatTime: '10:30',
    stopOnGoalAchievement: true, // Smart suppression
    isMultiStepAutomation: false,
    automationStepCount: 2,
    activePipelineStep: 1,
    step1Snapshot: null,
    step1PurposeSnapshot: null,
    goalEvent: 'none',
    automationSteps: [],
    enableAutoFollowUp: false,
    followUpTrigger: 'clicked_no_cart',
    followUpDelayValue: 2,
    followUpDelayUnit: 'days', // 'hours' | 'days'
    recipientLimit: '',
    selectedRecipientEmails: [],
    audienceSearch: '',
  });

  // Load all live master resources, senders, templates, lead sources, tenders & queue status
  useEffect(() => {
    let mounted = true;
    async function loadResources() {
      setLoadingData(true);
      try {
        // Fire secondary resources non-blocking so the wizard renders as soon as core master resources resolve
        fetchMarketingStates()
          .then((list) => {
            const safeList = Array.isArray(list) ? list : [];
            if (mounted && safeList.length > 0) {
              setMarketingStates(safeList);
              setActiveStatesList((prev) =>
                prev.length > 0 ? prev : safeList.map((s) => ({ ...s, id: String(s._id || s.id) }))
              );
            }
          })
          .catch(() => {});

        cachedGet('/senders', { client: marketingHttp, ttlMs: 120000 })
          .then((sendersData) => {
            if (!mounted) return;
            const allSenders = sendersData?.data || sendersData?.senders || [];
            setSendersList(allSenders);
            const defaultEmailSender = allSenders.find((s) => s.type === 'email' && s.is_active && s.is_default) || allSenders.find((s) => s.type === 'email' && s.is_active) || allSenders.find((s) => s.type === 'email');
            const defaultWaSender = allSenders.find((s) => s.type === 'whatsapp' && s.is_active && s.is_default) || allSenders.find((s) => s.type === 'whatsapp' && s.is_active) || allSenders.find((s) => s.type === 'whatsapp');
            setFormData((prev) => ({
              ...prev,
              email_sender_id: prev.email_sender_id || (defaultEmailSender ? String(defaultEmailSender._id) : ''),
              whatsapp_sender_id: prev.whatsapp_sender_id || (defaultWaSender ? String(defaultWaSender._id) : '')
            }));
          })
          .catch(() => {});

        cachedGet('/templates', { params: { summary: 'true' }, client: marketingHttp, ttlMs: 0, force: true })
          .then((templatesData) => {
            if (!mounted) return;
            const allTemplates = templatesData?.data || templatesData?.templates || [];
            setDbTemplates(allTemplates);
          })
          .catch(() => {});

        fetchMarketingLeadSources()
          .then((leadSrcRes) => {
            if (mounted) setLeadSourcesList(Array.isArray(leadSrcRes) ? leadSrcRes : []);
          })
          .catch(() => {});

        fetchLiveQueueStatus()
          .then((qStatus) => {
            if (mounted) setQueueStatus(qStatus);
          })
          .catch(() => {});

        fetchMarketingAutomations(isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing')
          .then((autoRes) => {
            if (!mounted) return;
            const rules = Array.isArray(autoRes) ? autoRes : (autoRes?.rules || autoRes?.data || []);
            setSavedJourneys(rules.filter((r) => (r.is_active !== false && r.isActive !== false) && Array.isArray(r.steps) && r.steps.length > 0));
          })
          .catch(() => {});

        let loadedCatalogGroups = [];
        let loadedCatalogEpcTypes = [];
        Promise.all([
          marketingHttp.get('/groups').catch(() => null),
          marketingHttp.get(`${ADMIN_API_BASE}/epc-types/active`).catch(() => null),
          isLeadMarketingPanel ? leadMarketingHttp.get('/meta?scope=lead_marketing').catch(() => null) : Promise.resolve(null)
        ]).then(([groupsRes, epcTypesRes, lmMetaRes]) => {
          if (!mounted) return;
          const baseGroups = Array.isArray(groupsRes?.data?.data) ? groupsRes.data.data : [];
          if (isLeadMarketingPanel) {
            const lmGroups = Array.isArray(lmMetaRes?.data?.data?.groups) ? lmMetaRes.data.data.groups : [];
            const mergedMap = new Map();
            [...lmGroups, ...baseGroups].forEach((g) => {
              const name = String(g?.name || g || '').trim();
              if (!name) return;
              const key = name.toLowerCase();
              if (!mergedMap.has(key)) {
                mergedMap.set(key, typeof g === 'object' ? g : { _id: name, name });
              }
            });
            loadedCatalogGroups = Array.from(mergedMap.values());
            setGroupsCatalogList(loadedCatalogGroups);
          } else {
            loadedCatalogGroups = baseGroups;
            setGroupsCatalogList(baseGroups);
          }
          const lmEpcTypes = isLeadMarketingPanel ? lmMetaRes?.data?.data?.epc_types : null;
          const rawEpcTypes = (Array.isArray(lmEpcTypes) && lmEpcTypes.length > 0)
            ? lmEpcTypes
            : (epcTypesRes?.data?.data || epcTypesRes?.data?.types || []);
          loadedCatalogEpcTypes = Array.isArray(rawEpcTypes) ? rawEpcTypes : [];
          setEpcTypesCatalogList(loadedCatalogEpcTypes);
        });

        const resourcesRaw = await fetchMarketingMasterResources(false).catch((err) => {
          console.warn('[CreateCampaignWizard] Master resources unavailable:', err?.message || err);
          return null;
        });
        const tList = [];
        if (!mounted) return;
        const resources = resourcesRaw || {};

        const distAreaByName = new Map();
        (resources.districts || []).forEach((d) => {
          const nm = String(d?.name || '').trim().toLowerCase();
          if (nm) distAreaByName.set(nm, { id: String(d._id || d.id), name: d.name, area_type: d.area_type || 'unassigned' });
        });

        const normClusters = (resources.clusters || []).map((c) => {
          const rawDists = Array.isArray(c.districts) && c.districts.length > 0
            ? c.districts
            : (c.district_names || []);
          const normalizedDists = rawDists.map((d) => {
            if (d && typeof d === 'object') {
              const nm = String(d.name || '').trim();
              const matched = distAreaByName.get(nm.toLowerCase());
              return {
                id: String(d.id || d._id || matched?.id || nm),
                name: nm || matched?.name || '',
                area_type: d.area_type || matched?.area_type || 'unassigned'
              };
            }
            const nm = String(d || '').trim();
            const matched = distAreaByName.get(nm.toLowerCase());
            return {
              id: matched?.id || nm,
              name: matched?.name || nm,
              area_type: matched?.area_type || 'unassigned'
            };
          }).filter((d) => d.name);

          return {
            ...c,
            id: String(c._id || c.id),
            name: c.cluster_name || c.name,
            state: c.state_name || '',
            district_names: c.district_names || normalizedDists.map((d) => d.name),
            districts: normalizedDists
          };
        });
        const normWarehouses = (resources.warehouses || []).map((w) => ({
          ...w,
          id: String(w._id || w.id),
          name: w.warehouse_name || w.warehouse_code,
          code: w.warehouse_code,
          state: w.state_name || ''
        }));
        const normKits = (resources.kits || []).map((k) => {
          const id = String(k._id || k.id);
          const loose = Array.isArray(k.loose_order_quantities) ? k.loose_order_quantities : [];
          const ord = Array.isArray(k.order_quantities) ? k.order_quantities : [];
          const moq = Number(loose[0] || ord[0] || 1);
          const price = Number(k.selling_price_cached || k.base_price_cached || 0);
          return {
            ...k,
            id,
            _id: id,
            name: k.name || 'Solar Combo Kit',
            sub_title: k.description || `${k.capacity || ''} kW Solar Kit`.trim(),
            base_price: price,
            defaultPrice: price,
            price,
            moq,
            loose_order_quantities: loose,
            kit_image: k.kit_image || '',
            image: k.kit_image || '',
            available_photos: Array.isArray(k.available_photos) ? k.available_photos : [],
            base_components_details: Array.isArray(k.base_components_details) ? k.base_components_details : [],
            bos_kits_details: Array.isArray(k.bos_kits_details) ? k.bos_kits_details : []
          };
        });

        setClustersList(normClusters);
        setWarehousesList(normWarehouses);
        setActiveStatesList((prev) => prev.length > 0 ? prev : (resources.states || []).map((s) => ({ ...s, id: String(s._id || s.id) })));
        setLiveKitsCatalog(normKits);
        setOwnersList(resources.owners || []);
        setIndustriesList(resources.industries || []);
        const expectedCouponPanel = isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing';
        const scopedCoupons = (resources.coupons || []).filter((c) => !c.source_panel || c.source_panel === expectedCouponPanel);
        setCouponsList(scopedCoupons);
        if (Array.isArray(tList)) setGovtTenderConfigsList(tList);
        const loadedPurposes = Array.isArray(resources.purposes) ? resources.purposes : [];
        const loadedSubHeadings = Array.isArray(resources.subHeadings) ? resources.subHeadings : [];
        const loadedProfile = resources.platformProfile || null;
        const loadedLinks = Array.isArray(resources.platformLinks)
          ? resources.platformLinks
          : Array.isArray(loadedProfile?.platformLinks)
            ? loadedProfile.platformLinks
            : [];

        setPurposeConfigs(loadedPurposes);
        setSubHeadingCatalog(loadedSubHeadings);
        setPlatformProfile(loadedProfile);
        setPlatformLinks(loadedLinks);

        if (loadedProfile) {
          setFormData((prev) => ({
            ...prev,
            customCreative: {
              ...prev.customCreative,
              contactPhone: loadedProfile.contactPhone || prev.customCreative?.contactPhone,
              contactEmail: loadedProfile.brandEmail || prev.customCreative?.contactEmail,
              trustMetrics:
                Array.isArray(loadedProfile.trustMetrics) && loadedProfile.trustMetrics.length
                  ? loadedProfile.trustMetrics
                  : prev.customCreative?.trustMetrics
            }
          }));
        }

        const firstOwner = (resources.owners || [])[0];

        const firstEpcPurpose =
          (isLeadMarketingPanel
            ? loadedPurposes.find((p) => ['store_visits', 'epc_onboarding', 'sales'].includes(p.purpose_id))
            : loadedPurposes.find((p) => !Array.isArray(p.applicable_panels) || p.applicable_panels.length === 0 || p.applicable_panels.includes('epc_marketing'))) ||
          loadedPurposes[0] ||
          null;

        setFormData((prev) => {
          const initialObjective = prev.objective || firstEpcPurpose?.purpose_id || '';
          const initialSub = prev.subHeading || firstEpcPurpose?.default_sub_heading || '';
          const built = !editCampaignId && initialObjective
            ? buildCreativeFromPurposeSubHeading(
              initialObjective,
              initialSub,
              loadedPurposes,
              loadedSubHeadings,
              loadedProfile,
              normKits
            )
            : null;
          const pBtns = Array.isArray(firstEpcPurpose?.cta_buttons) ? firstEpcPurpose.cta_buttons : [];
          const defBtn = pBtns.find((b) => b?.is_default) || pBtns[0] || null;
          const nextHasOffer = (firstEpcPurpose?.step3_widgets || []).some(
            (w) => w.is_enabled !== false && (w.widget_type === 'offer_coupon_selector' || w.widget_type === 'incentive_voucher_fields')
          );

          return {
            ...prev,
            assigned_manager: prev.assigned_manager || (firstOwner ? String(firstOwner._id) : ''),
            owner: prev.owner || 'Ravi Harsoda',
            owner_email: prev.owner_email || 'ravi.s@sunnovative.com',
            email_sender_id: prev.email_sender_id || '',
            sender_email: prev.sender_email || 'marketing@solarkits.in',
            whatsapp_sender_id: prev.whatsapp_sender_id || '',
            ...(built
              ? {
                objective: initialObjective,
                subHeading: built.resolvedSubHeading || initialSub,
                ctaText: prev.ctaText || defBtn?.label || built.ctaText || '',
                destinationUrl: prev.destinationUrl || defBtn?.target_url || built.destinationUrl || '',
                ctaButtons: prev.ctaButtons?.length ? prev.ctaButtons : pBtns,
                hasCoupon: prev.hasCoupon || nextHasOffer,
                emailSubject: prev.emailSubject || built.emailSubject || '',
                emailPreviewText: prev.emailPreviewText || built.emailPreviewText || '',
                customCreative: {
                  ...built.customCreative,
                  ...prev.customCreative,
                  contactPhone: loadedProfile?.contactPhone || prev.customCreative?.contactPhone || '',
                  contactEmail: loadedProfile?.brandEmail || prev.customCreative?.contactEmail || '',
                  headline: prev.customCreative?.headline || built.customCreative.headline,
                  subheading: prev.customCreative?.subheading || built.customCreative.subheading,
                  customBodyText: prev.customCreative?.customBodyText || built.customCreative.customBodyText,
                  primaryCtaText: prev.ctaText || defBtn?.label || built.ctaText || '',
                  destinationUrl: prev.destinationUrl || defBtn?.target_url || built.destinationUrl || '',
                  ctaButtons: built.customCreative.ctaButtons,
                  systemTiers: built.customCreative.systemTiers,
                  whatsapp: built.whatsappCreative
                }
              }
              : {})
          };
        });

        if (!editCampaignId && !appliedTerritoryPrefillRef.current) {
          const tPrefill = location.state?.territoryPrefill;
          const fromTerritory = searchParams.get('from_territory') === '1' || Boolean(tPrefill);
          if (fromTerritory) {
            appliedTerritoryPrefillRef.current = true;
            const splitCsvParam = (val) =>
              String(val || '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);

            const stName = tPrefill?.state_name || searchParams.get('state_name') || '';
            const stNamesRaw = stName ? [stName] : splitCsvParam(searchParams.get('state_names'));
            const clName = tPrefill?.cluster_name || searchParams.get('cluster_name') || '';
            const clNamesRaw = clName ? [clName] : splitCsvParam(searchParams.get('cluster_names'));
            const distName = tPrefill?.district_name || searchParams.get('district_name') || '';
            const distNamesRaw = distName ? [distName] : splitCsvParam(searchParams.get('district_names'));
            const epcTypeVal = tPrefill?.epc_type || searchParams.get('epc_type') || '';
            const grpVal = tPrefill?.group_name || tPrefill?.group || searchParams.get('group') || '';
            const recEmails = Array.isArray(tPrefill?.recipient_emails) ? tPrefill.recipient_emails : [];

            const matchedGroupNames = grpVal
              ? Array.from(new Set(
                  loadedCatalogGroups
                    .filter((g) => String(g.name || '').trim().toLowerCase() === grpVal.trim().toLowerCase())
                    .map((g) => g.name)
                ))
              : [];
            const finalGroupNames = matchedGroupNames.length > 0 ? matchedGroupNames : (grpVal ? [grpVal] : []);

            // If no explicit geo was passed but group(s) are prefilled in Lead Marketing, derive area from group metadata
            let effectiveStatesRaw = stNamesRaw;
            let effectiveClustersRaw = clNamesRaw;
            let effectiveDistsRaw = distNamesRaw;
            if (
              isLeadMarketingPanel &&
              effectiveStatesRaw.length === 0 &&
              effectiveClustersRaw.length === 0 &&
              effectiveDistsRaw.length === 0 &&
              finalGroupNames.length > 0
            ) {
              const gLowerSet = new Set(finalGroupNames.map((g) => String(g).trim().toLowerCase()));
              const matchedObjs = loadedCatalogGroups.filter((g) => gLowerSet.has(String(g.name || '').trim().toLowerCase()));
              effectiveStatesRaw = Array.from(new Set(matchedObjs.flatMap((g) => g.state_names || [])));
              effectiveClustersRaw = Array.from(new Set(matchedObjs.flatMap((g) => g.cluster_names || [])));
              effectiveDistsRaw = Array.from(new Set(matchedObjs.flatMap((g) => g.district_names || [])));
            }

            const allStatesPool = Array.isArray(resources.states) ? resources.states : [];
            const finalStates = effectiveStatesRaw.map((rawSt) => {
              const hit = allStatesPool.find((s) => String(s.name || '').trim().toLowerCase() === rawSt.trim().toLowerCase());
              return hit ? hit.name : rawSt;
            });

            const matchedClusterIds = normClusters
              .filter((c) => {
                if (effectiveClustersRaw.some((cl) => String(c.name || c.cluster_name || '').trim().toLowerCase() === cl.trim().toLowerCase())) {
                  return true;
                }
                if (effectiveClustersRaw.length === 0 && effectiveDistsRaw.length > 0 && Array.isArray(c.districts)) {
                  return c.districts.some((d) => {
                    const dName = typeof d === 'string' ? d : d?.name;
                    return effectiveDistsRaw.some((dn) => String(dName || '').trim().toLowerCase() === dn.trim().toLowerCase());
                  });
                }
                return false;
              })
              .map((c) => String(c.cluster_code || c.id || c._id));

            const matchedEpcTypes = epcTypeVal
              ? loadedCatalogEpcTypes
                .filter((t) =>
                  String(t._id) === String(epcTypeVal) ||
                  String(t.name || '').trim().toLowerCase() === epcTypeVal.trim().toLowerCase() ||
                  String(t.code || '').trim().toLowerCase() === epcTypeVal.trim().toLowerCase()
                )
                .map((t) => String(t._id))
              : [];

            const segMap = {
              registered: ['registered_epc'],
              verified: ['verified_epc'],
              buyer: ['buyer_epc'],
            };
            const prefillIndIds = Array.isArray(tPrefill?.selected_industry_ids)
              ? tPrefill.selected_industry_ids.map(String).filter(Boolean)
              : [];
            const prefillAudienceGroups = (tPrefill?.epc_segment && segMap[tPrefill.epc_segment])
              ? segMap[tPrefill.epc_segment]
              : null;

            setFormData((prev) => ({
              ...prev,
              campaignName: prev.campaignName || (tPrefill?.label ? `${tPrefill.label} ${isLeadMarketingPanel ? 'Lead Campaign' : 'EPC Campaign'}` : ''),
              selectedStates: finalStates.length > 0 ? finalStates : prev.selectedStates,
              selectedClusterIds: matchedClusterIds.length > 0 ? matchedClusterIds : prev.selectedClusterIds,
              selectedDistricts: effectiveDistsRaw.length > 0 ? effectiveDistsRaw : prev.selectedDistricts,
              selectedEpcTypes: matchedEpcTypes.length > 0 ? matchedEpcTypes : prev.selectedEpcTypes,
              selectedGroupNames: finalGroupNames.length > 0 ? finalGroupNames : prev.selectedGroupNames,
              selectedIndustryIds: prefillIndIds.length > 0 ? prefillIndIds : prev.selectedIndustryIds,
              industryPreference: prefillIndIds.length === 1 ? prefillIndIds[0] : prev.industryPreference,
              preferenceStatus: tPrefill?.preference_status || prev.preferenceStatus,
              selectedCountryNames: tPrefill?.country_name ? [tPrefill.country_name] : prev.selectedCountryNames,
              audienceGroups: prefillAudienceGroups || prev.audienceGroups,
              selectedKitIds: Array.isArray(tPrefill?.selected_kit_ids) && tPrefill.selected_kit_ids.length > 0
                ? tPrefill.selected_kit_ids.map(String)
                : prev.selectedKitIds,
              selectedRecipientEmails: recEmails.length > 0 ? recEmails : prev.selectedRecipientEmails,
              include_imported_leads: true,
            }));
          }
        }

        if (editCampaignId) {
          try {
            const cmpRes = await marketingHttp.get(`/campaigns/${editCampaignId}`);
            const cmp = cmpRes?.data?.data;
            if (mounted && cmp) {
              setEditingOriginalStatus(String(cmp.status || 'draft').toLowerCase());
              const matchedClusterIds = normClusters
                .filter(
                  (c) =>
                    (cmp.cluster_ids || []).map(String).includes(String(c.id)) ||
                    (cmp.cluster_codes || []).includes(c.cluster_code) ||
                    (cmp.cluster_names || []).includes(c.name)
                )
                .map((c) => c.id);
              const managerId = cmp.assigned_manager?._id || cmp.assigned_manager || '';
              const emailSenderId = cmp.email_sender_id?._id || cmp.email_sender_id || '';
              const waSenderId = cmp.whatsapp_sender_id?._id || cmp.whatsapp_sender_id || '';
              const emailTmplId = cmp.email_template_id?._id || cmp.email_template_id || '';
              const waTmplId = cmp.whatsapp_template_id?._id || cmp.whatsapp_template_id || '';
              const cmpPurposeDoc = loadedPurposes.find((p) => p.purpose_id === (cmp.campaign_objective || cmp.purpose));
              setFormData((prev) => ({
                ...prev,
                campaignName: cmp.campaign_name || '',
                assigned_manager: managerId ? String(managerId) : prev.assigned_manager,
                owner: cmp.owner_name || cmp.assigned_manager?.name || prev.owner,
                owner_email: cmp.owner_email || cmp.assigned_manager?.email || prev.owner_email,
                budget: Number(cmp.budget || 0),
                channel: String(cmp.campaign_type || 'both').toUpperCase(),
                status: cmp.status || 'draft',
                email_sender_id: emailSenderId ? String(emailSenderId) : prev.email_sender_id,
                sender_email: cmp.sender_email || cmp.email_sender_id?.sender_email || prev.sender_email,
                whatsapp_sender_id: waSenderId ? String(waSenderId) : prev.whatsapp_sender_id,
                selectedStates: Array.isArray(cmp.state_names) ? cmp.state_names : [],
                selectedClusterIds: matchedClusterIds,
                servingWarehouses: Array.isArray(cmp.warehouse_names) ? cmp.warehouse_names : [],
                locationBasis: cmp.location_basis || 'registered',
                inactivityWindow: cmp.purchase_activity || 'all',
                industryPreference: cmp.industry_ids?.[0] ? String(cmp.industry_ids[0]) : 'ALL',
                require_consent: Boolean(cmp.require_consent),
                include_imported_leads: cmp.include_imported_leads !== false,
                selectedLeadSources: Array.isArray(cmp.lead_sources) ? cmp.lead_sources : [],
                selectedGroupNames: Array.isArray(cmp.group_names) ? cmp.group_names : [],
                selectedEpcTypes: Array.isArray(cmp.epc_types) ? cmp.epc_types.map(String) : [],
                audienceGroups: {
                  registered: cmp.epc_groups?.registered_epc ?? true,
                  verified: cmp.epc_groups?.verified_epc ?? false,
                  buyer: cmp.epc_groups?.buyer_epc ?? false
                },
                objective: cmp.campaign_objective || cmp.purpose || prev.objective,
                subHeading: cmp.sub_heading || cmpPurposeDoc?.default_sub_heading || prev.subHeading,
                ctaText: cmp.call_to_action || cmp.cta_text || cmpPurposeDoc?.cta_text || prev.ctaText,
                destinationUrl: cmp.destination_url || cmpPurposeDoc?.destination_url || prev.destinationUrl,
                ctaButtons: Array.isArray(cmp.cta_buttons) && cmp.cta_buttons.length > 0 ? cmp.cta_buttons : (cmpPurposeDoc?.cta_buttons || prev.ctaButtons),
                step3Payload: cmp.step3_payload || {},
                selectedKitIds: Array.isArray(cmp.kit_ids) ? cmp.kit_ids.map(String) : [],
                hasCoupon: Boolean(cmp.coupon_code || cmp.coupon_offer_id),
                coupon_offer_id: cmp.coupon_offer_id ? String(cmp.coupon_offer_id) : '',
                couponCode: cmp.coupon_code || '',
                selectedWhatsAppTemplateId: waTmplId ? String(waTmplId) : '',
                selectedEmailTemplateId: emailTmplId ? String(emailTmplId) : '',
                emailSubject: cmp.email_subject_override || cmp.email_subject || prev.emailSubject,
                dynamicDataConfig: cmp.dynamic_data_config && typeof cmp.dynamic_data_config === 'object'
                  ? {
                      ...DEFAULT_DYNAMIC_DATA_CONFIG,
                      source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
                      ...cmp.dynamic_data_config
                    }
                  : prev.dynamicDataConfig,
                customCreative: cmp.whatsapp_body_override
                  ? { ...prev.customCreative, whatsapp: { ...(prev.customCreative?.whatsapp || {}), body: cmp.whatsapp_body_override } }
                  : prev.customCreative,
                targetKitCount: Number(cmp.target_conversions ?? prev.targetKitCount),
                targetLeads: Number(cmp.target_leads ?? prev.targetLeads),
                launchMode: cmp.status === 'scheduled' || cmp.send_mode === 'recurring' ? 'scheduled' : prev.launchMode,
                scheduledDate: (cmp.next_run_at || cmp.scheduled_at || cmp.start_date)
                  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(cmp.next_run_at || cmp.scheduled_at || cmp.start_date))
                  : prev.scheduledDate,
                scheduledTime: cmp.send_time || ((cmp.next_run_at || cmp.scheduled_at || cmp.start_date)
                  ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(cmp.next_run_at || cmp.scheduled_at || cmp.start_date))
                  : prev.scheduledTime),
                enableRecurringSchedule: cmp.send_mode === 'recurring',
                repeatFrequency: cmp.send_mode === 'one_time' ? 'once' : cmp.repeat_frequency || 'daily',
                repeatDay: cmp.repeat_day || prev.repeatDay,
                repeatTime: cmp.send_time || prev.repeatTime,
                stopOnGoalAchievement: cmp.stop_on_purchase ?? prev.stopOnGoalAchievement,
                isMultiStepAutomation: Array.isArray(cmp.automation_steps) && cmp.automation_steps.length > 0,
                automationStepCount: Array.isArray(cmp.automation_steps) && cmp.automation_steps.length > 0 ? cmp.automation_steps.length + 1 : 2,
                activePipelineStep: 1,
                goalEvent: cmp.goal_event || 'none',
                automationSteps: Array.isArray(cmp.automation_steps) ? cmp.automation_steps : [],
                enableAutoFollowUp: Array.isArray(cmp.followup_rules) && cmp.followup_rules.some((r) => r.is_active !== false),
                followUpDelayValue: cmp.followup_rules?.[0]?.delay_days ?? prev.followUpDelayValue
              }));
            }
          } catch (editErr) {
            if (mounted) {
              setSubmitError(extractApiError(editErr, 'Failed to load campaign for editing'));
            }
          }
        }
      } catch (err) {
        if (mounted) {
          setSubmitError(extractApiError(err, 'Failed to load campaign master resources'));
        }
      } finally {
        if (mounted) setLoadingData(false);
      }
    }
    loadResources();
    return () => { mounted = false; };
  }, [editCampaignId]);

  // Lazy-load govt tender configs only when user reaches Step 3
  useEffect(() => {
    if (currentStep !== 3 || govtTenderConfigsList.length > 0) return;
    let active = true;
    fetchLiveGovtTenderConfigs()
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setGovtTenderConfigsList(list);
        }
      })
      .catch(() => { });
    return () => { active = false; };
  }, [currentStep, govtTenderConfigsList.length]);

  // Distinct available states strictly from MongoDB active states or clusters
  const availableStates = useMemo(() => {
    if (activeStatesList.length > 0) {
      return activeStatesList.map(s => s.name || s);
    }
    const s = new Set();
    clustersList.forEach(c => {
      const st = c.state_name || c.state;
      if (st) s.add(st);
    });
    return Array.from(s).sort();
  }, [activeStatesList, clustersList]);

  // Available clusters filtered by selected states
  const filteredClusters = useMemo(() => {
    if (!formData.selectedStates.length) return clustersList;
    return clustersList.filter(c => {
      const cState = (c.state_name || c.state || '').trim().toLowerCase();
      return formData.selectedStates.some(st => (st || '').trim().toLowerCase() === cState);
    });
  }, [clustersList, formData.selectedStates]);

  // Sync serving warehouses when selected clusters change
  useEffect(() => {
    if (clustersList.length === 0) return;
    const selectedClusterNames = formData.selectedClusterIds
      .map((cid) => clustersList.find((c) => c.cluster_code === cid || c.id === cid || String(c._id) === cid))
      .filter(Boolean)
      .map((c) => (c.cluster_name || c.name || '').toLowerCase());

    const matchedWarehouses = warehousesList
      .filter((w) => {
        const whClusters = (w.clusters || []).map((cn) => String(cn).toLowerCase());
        const byCluster = selectedClusterNames.some((cn) => whClusters.includes(cn));
        const byState = formData.selectedStates.some((st) => String(w.state_name || '').toLowerCase() === st.toLowerCase());
        return selectedClusterNames.length > 0 ? byCluster : byState;
      })
      .map((w) => w.warehouse_code || w.code || w.id);

    setFormData(prev => ({ ...prev, servingWarehouses: matchedWarehouses }));
  }, [formData.selectedClusterIds, formData.selectedStates, clustersList, warehousesList]);

  // Detailed serving warehouses objects from live master
  const servingWarehousesDetailed = useMemo(() => {
    return formData.servingWarehouses.map(whCode => {
      const found = warehousesList.find(w =>
        (w.warehouse_code === whCode) || (w.code === whCode) || (w.id === whCode) || (String(w._id) === whCode)
      );
      if (found) return found;
      return {
        id: whCode,
        warehouse_code: whCode,
        name: whCode,
        warehouse_name: whCode,
        city: 'Depot',
        address: whCode
      };
    });
  }, [formData.servingWarehouses, warehousesList]);

  // Covered territory districts aggregated from selected clusters
  const coveredDistricts = useMemo(() => {
    const dSet = new Set();
    formData.selectedClusterIds.forEach(cid => {
      const found = clustersList.find(c => (c.cluster_code || c.id || c._id) === cid);
      if (found && Array.isArray(found.districts)) {
        found.districts.forEach(d => {
          const dName = typeof d === 'string' ? d : d?.name;
          if (dName) dSet.add(dName);
        });
      }
    });
    return Array.from(dSet);
  }, [formData.selectedClusterIds, clustersList]);

  // Dynamically fetched Area Kits according to serving warehouses and live catalog
  const dynamicAreaKits = useMemo(() => {
    return fetchAreaKits(formData.servingWarehouses, liveKitsCatalog, warehousesList);
  }, [formData.servingWarehouses, liveKitsCatalog, warehousesList]);

  // Detect if any EPC tier checkbox is selected
  const hasAnyEpcGroup = useMemo(() => {
    return Boolean(formData.audienceGroups.registered || formData.audienceGroups.verified || formData.audienceGroups.buyer);
  }, [formData.audienceGroups]);

  // Dynamically fetched and state-filtered Government Tender Kits
  const govtTenderFilteredKits = useMemo(() => {
    if (!govtTenderConfigsList || govtTenderConfigsList.length === 0) return [];

    const activeSelectedStates = formData.selectedStates || [];
    const matchingConfigs = govtTenderConfigsList.filter(cfg => {
      if (cfg.is_active === false) return false;
      if (activeSelectedStates.length === 0) return true;
      const cfgState = (cfg.target_state_name || cfg.state_name || cfg.state || '').trim().toLowerCase();
      return activeSelectedStates.some(st => (st || '').trim().toLowerCase() === cfgState);
    });

    const result = [];
    const seenMap = new Set();

    matchingConfigs.forEach(cfg => {
      const cfgKitId = (cfg.combo_kit_id?._id || cfg.combo_kit_id || '').toString();
      const baseKit = dynamicAreaKits.find(k => (k.id === cfgKitId || k._id === cfgKitId)) ||
        liveKitsCatalog.find(k => (k.id === cfgKitId || k._id === cfgKitId)) ||
      {
        id: cfgKitId || String(cfg._id || cfg.id),
        _id: cfgKitId || String(cfg._id || cfg.id),
        name: cfg.combo_kit_details?.kit_title || cfg.combo_kit_name || cfg.display_name || cfg.store_display_name || 'Govt Tender Kit',
        capacity: cfg.capacity || 0,
        base_price: cfg.combo_kit_details?.price_with_tax || 0,
        defaultPrice: cfg.combo_kit_details?.price_with_tax || 0,
        price: cfg.combo_kit_details?.price_with_tax || 0,
        stockQty: 50,
        moq: 25,
        warranty: '12 Years',
        kit_image: cfg.product_image || cfg.product_image_url || '',
        image: cfg.product_image || cfg.product_image_url || '',
        available_photos: (cfg.product_image || cfg.product_image_url)
          ? [{ label: 'Govt Tender Image', url: cfg.product_image || cfg.product_image_url }]
          : [],
        base_components_details: [],
        bos_kits_details: [],
        components_summary: cfg.tagline || 'State-approved Govt Tender Solar Kit'
      };

      const targetStateLabel = cfg.target_state_name || cfg.state_name || 'All India';
      const uniqueKey = `${cfgKitId || cfg._id}-${targetStateLabel}`;
      if (seenMap.has(uniqueKey)) return;
      seenMap.add(uniqueKey);

      const resolvedImg = cfg.product_image || cfg.product_image_url || baseKit.kit_image || baseKit.image || baseKit.display_image || '';
      const mergedPhotos = Array.from(
        new Map(
          [
            ...(resolvedImg ? [{ label: 'Govt Tender Photo', url: resolvedImg }] : []),
            ...(Array.isArray(baseKit.available_photos) ? baseKit.available_photos : [])
          ]
            .filter((p) => p?.url)
            .map((p) => [p.url, p])
        ).values()
      );

      result.push({
        ...baseKit,
        id: baseKit.id || cfgKitId,
        combo_kit_id: cfgKitId,
        tender_config_id: cfg._id || cfg.id,
        target_state: targetStateLabel,
        tender_name: cfg.display_name || cfg.store_display_name || baseKit.name,
        tender_tagline: cfg.tagline || 'Specially Configured for Government Projects',
        tender_description: cfg.tender_description || baseKit.description || 'State-specific tender configuration with bulk procurement support and DCR compliant solar modules.',
        primary_badge: cfg.display_tag || cfg.primary_badge_text || 'GOVT. TENDER',
        secondary_badge: cfg.secondary_tag || cfg.secondary_badge_text || 'Bulk Supply',
        dcr_module_available: cfg.has_dcr_option ?? (cfg.dcr_module_available !== false),
        tender_image_url: resolvedImg,
        kit_image: resolvedImg,
        image: resolvedImg,
        available_photos: mergedPhotos,
        explainer_video_url: cfg.product_video || cfg.explainer_video_url || '',
        is_govt_tender: true
      });
    });

    return result;
  }, [govtTenderConfigsList, formData.selectedStates, dynamicAreaKits, liveKitsCatalog]);

  const epcPurposes = useMemo(() => {
    const LEAD_MARKETING_MAIN_PURPOSES = ['store_visits', 'epc_onboarding', 'sales'];
    const selectedEpcTiers = ['registered', 'verified', 'buyer'].filter((k) => Boolean(formData.audienceGroups?.[k]));
    const filtered = purposeConfigs.filter((p) => {
      if (isLeadMarketingPanel) {
        return LEAD_MARKETING_MAIN_PURPOSES.includes(p.purpose_id);
      }
      const panelOk =
        !Array.isArray(p.applicable_panels) ||
        p.applicable_panels.length === 0 ||
        p.applicable_panels.includes('epc_marketing');
      if (!panelOk) return false;
      if (selectedEpcTiers.length === 0) return true;
      const epcGroups = Array.isArray(p.applicable_epc_groups) ? p.applicable_epc_groups : [];
      return epcGroups.length === 0 || epcGroups.some((g) => selectedEpcTiers.includes(g));
    });
    if (formData.objective && !filtered.some((p) => p.purpose_id === formData.objective) && !isLeadMarketingPanel) {
      const curr = purposeConfigs.find((p) => p.purpose_id === formData.objective);
      if (curr) return [curr, ...filtered];
    }
    return filtered;
  }, [purposeConfigs, formData.objective, formData.audienceGroups, isLeadMarketingPanel]);

  const activePurposeConfig = useMemo(() => {
    return purposeConfigs.find((p) => p.purpose_id === formData.objective) || null;
  }, [purposeConfigs, formData.objective]);

  const isEpcSignupGoal = useMemo(() => {
    const goalCfg = activePurposeConfig?.step5_goal_config;
    if (goalCfg && (goalCfg.conversion_unit || goalCfg.require_kit_target === false)) {
      return goalCfg.conversion_unit === 'epc_signup' || goalCfg.require_kit_target === false;
    }
    return formData.objective === 'epc_onboarding';
  }, [activePurposeConfig, formData.objective]);

  const displayedStep3Kits = useMemo(() => {
    const usesTenderWidget = (activePurposeConfig?.step3_widgets || []).some(
      (w) => w.is_enabled !== false && (w.data_source === 'govt_tender_configs' || w.widget_key === 'govt_tender_kits')
    );
    return usesTenderWidget || formData.objective === 'govt_tender_promotion' ? govtTenderFilteredKits : dynamicAreaKits;
  }, [activePurposeConfig, formData.objective, govtTenderFilteredKits, dynamicAreaKits]);

  // Detect if ONLY Registered EPC is selected (Registered EPCs haven't logged in yet and have no preferences)
  const isOnlyRegistered = useMemo(() => {
    return Boolean(formData.audienceGroups.registered && !formData.audienceGroups.verified && !formData.audienceGroups.buyer);
  }, [formData.audienceGroups]);

  // Resolve selected ObjectIds & names cleanly for API requests
  const resolvedTargeting = useMemo(() => {
    const combinedStates = [...marketingStates, ...activeStatesList];
    const stateIds = Array.from(
      new Set(
        formData.selectedStates
          .map((stName) => {
            const match = combinedStates.find((s) => String(s?.name || s || '').trim().toLowerCase() === String(stName || '').trim().toLowerCase());
            return match ? String(match._id || match.id) : null;
          })
          .filter((id) => id && /^[a-f\d]{24}$/i.test(id))
      )
    );

    const matchedClusters = clustersList.filter((c) =>
      formData.selectedClusterIds.includes(c.cluster_code) ||
      formData.selectedClusterIds.includes(c.id) ||
      formData.selectedClusterIds.includes(String(c._id))
    );
    const stateClustersTotal = clustersList.filter((c) =>
      formData.selectedStates.some((st) => (c.state_name || c.state || '').toLowerCase() === st.toLowerCase())
    );
    const isAllStateClustersSelected =
      formData.selectedStates.length > 0 &&
      stateClustersTotal.length > 0 &&
      matchedClusters.length >= stateClustersTotal.length;

    const useStateLevel =
      formData.selectedStates.length > 0 &&
      (matchedClusters.length === 0 || isAllStateClustersSelected);

    const clusterIds = useStateLevel
      ? []
      : matchedClusters.map((c) => String(c._id || c.id)).filter((id) => /^[a-f\d]{24}$/i.test(id));
    const clusterNames = useStateLevel
      ? []
      : matchedClusters.map((c) => c.cluster_name || c.name).filter(Boolean);
    const clusterCodes = useStateLevel
      ? []
      : matchedClusters.map((c) => c.cluster_code).filter(Boolean);

    const matchedWhs = warehousesList.filter((w) =>
      formData.servingWarehouses.includes(w.warehouse_code) ||
      formData.servingWarehouses.includes(w.code) ||
      formData.servingWarehouses.includes(String(w._id))
    );
    const warehouseIds = matchedWhs.map((w) => String(w._id || w.id)).filter((id) => /^[a-f\d]{24}$/i.test(id));

    const areaType = useStateLevel
      ? 'state'
      : clusterIds.length > 0 || clusterNames.length > 0 || clusterCodes.length > 0
        ? 'cluster'
        : formData.selectedStates.length > 0
          ? 'state'
          : 'all_india';

    return {
      epc_groups: {
        registered_epc: Boolean(formData.audienceGroups.registered),
        verified_epc: Boolean(formData.audienceGroups.verified),
        buyer_epc: Boolean(formData.audienceGroups.buyer)
      },
      area_type: areaType,
      state_ids: stateIds,
      state_names: formData.selectedStates,
      cluster_ids: clusterIds,
      cluster_names: clusterNames,
      cluster_codes: clusterCodes,
      district_names: Array.isArray(formData.selectedDistricts) ? formData.selectedDistricts : [],
      location_categories: Array.isArray(formData.locationCategories) ? formData.locationCategories : [],
      selected_pincodes: String(formData.selectedPincodesText || '').split(',').map((s) => s.trim()).filter(Boolean),
      warehouse_ids: warehouseIds,
      warehouse_names: formData.servingWarehouses,
      location_basis: formData.locationBasis || 'registered',
      purchase_activity: formData.inactivityWindow || 'all',
      industry_ids: (Array.isArray(formData.selectedIndustryIds) && formData.selectedIndustryIds.length > 0)
        ? formData.selectedIndustryIds
        : (formData.industryPreference && formData.industryPreference !== 'ALL' && /^[a-f\d]{24}$/i.test(formData.industryPreference)
          ? [formData.industryPreference]
          : []),
      preference_status: formData.preferenceStatus || 'all',
      country_names: Array.isArray(formData.selectedCountryNames) ? formData.selectedCountryNames : [],
      channel: String(formData.channel || 'both').toLowerCase(),
      include_imported_leads: Boolean(formData.include_imported_leads),
      verified_experience: formData.verifiedExperience || audienceVerifiedExpFilter || 'all',
      lead_sources: formData.include_imported_leads ? (formData.selectedLeadSources || []) : [],
      group_names: Array.isArray(formData.selectedGroupNames) ? formData.selectedGroupNames : [],
      group_ids: groupsCatalogList
        .filter((g) => (formData.selectedGroupNames || []).includes(g.name) && /^[a-f\d]{24}$/i.test(String(g._id || '')))
        .map((g) => g._id),
      epc_types: Array.isArray(formData.selectedEpcTypes) ? formData.selectedEpcTypes : [],
      require_consent: Boolean(formData.require_consent),
      recipient_limit: formData.recipientLimit && Number(formData.recipientLimit) > 0 ? Number(formData.recipientLimit) : null,
      selected_recipient_emails: Array.isArray(formData.selectedRecipientEmails) ? formData.selectedRecipientEmails : [],
      audience_search: formData.audienceSearch || '',
      scope: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
      panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing'
    };
  }, [
    marketingStates,
    activeStatesList,
    clustersList,
    warehousesList,
    groupsCatalogList,
    formData.selectedStates,
    formData.selectedClusterIds,
    formData.selectedDistricts,
    formData.locationCategories,
    formData.selectedPincodesText,
    formData.servingWarehouses,
    formData.locationBasis,
    formData.inactivityWindow,
    formData.audienceGroups,
    formData.industryPreference,
    formData.selectedIndustryIds,
    formData.preferenceStatus,
    formData.selectedCountryNames,
    formData.channel,
    formData.include_imported_leads,
    formData.verifiedExperience,
    audienceVerifiedExpFilter,
    formData.selectedLeadSources,
    formData.selectedGroupNames,
    formData.selectedEpcTypes,
    formData.require_consent,
    formData.recipientLimit,
    formData.selectedRecipientEmails,
    formData.audienceSearch,
    isLeadMarketingPanel
  ]);

  const handleToggleEpcType = (typeId) => {
    if (!typeId) return;
    const idStr = String(typeId);
    setFormData((prev) => {
      const current = prev.selectedEpcTypes || [];
      const exists = current.includes(idStr);
      return {
        ...prev,
        selectedEpcTypes: exists ? current.filter((id) => id !== idStr) : [...current, idStr]
      };
    });
  };

  const resolveAreasForGroups = (groupNamesList) => {
    const gSet = new Set((groupNamesList || []).map((g) => String(g || '').trim().toLowerCase()));
    const matchedGroups = groupsCatalogList.filter((g) => gSet.has(String(g.name || '').trim().toLowerCase()));
    const rawStates = Array.from(new Set(matchedGroups.flatMap((g) => g.state_names || [])));
    const rawClusters = Array.from(new Set(matchedGroups.flatMap((g) => g.cluster_names || [])));
    const rawDistricts = Array.from(new Set(matchedGroups.flatMap((g) => g.district_names || [])));

    const matchedClusters = clustersList.filter((c) => {
      const cName = String(c.name || c.cluster_name || '').trim().toLowerCase();
      const cCode = String(c.cluster_code || '').trim().toLowerCase();
      if (rawClusters.some((rc) => {
        const t = rc.trim().toLowerCase();
        return (cName && t === cName) || (cCode && t === cCode);
      })) return true;
      if (rawDistricts.length > 0 && Array.isArray(c.districts)) {
        return c.districts.some((d) => {
          const dName = typeof d === 'string' ? d : d?.name;
          return rawDistricts.some((rd) => String(dName || '').trim().toLowerCase() === rd.trim().toLowerCase());
        });
      }
      return false;
    });

    const nextClusterIds = matchedClusters.map((c) => String(c.cluster_code || c.id || c._id));
    const derivedStatesFromClusters = matchedClusters
      .map((c) => String(c.state || c.state_name || '').trim())
      .filter(Boolean);

    const combinedRawStates = Array.from(new Set([...rawStates, ...derivedStatesFromClusters]));
    const statesPool = activeStatesList.length > 0 ? activeStatesList : marketingStates;
    const nextStates = combinedRawStates.map((st) => {
      const hit = statesPool.find((s) => String(s?.name || s || '').trim().toLowerCase() === st.trim().toLowerCase());
      return hit ? (hit.name || hit) : st;
    });

    return { nextStates, nextClusterIds, nextDistricts: rawDistricts };
  };

  const handleToggleGroupName = (groupName) => {
    if (!groupName) return;
    setFormData((prev) => {
      const current = prev.selectedGroupNames || [];
      const exists = current.includes(groupName);
      const nextGroups = exists ? current.filter((g) => g !== groupName) : [...current, groupName];
      if (nextGroups.length === 0) {
        return {
          ...prev,
          selectedGroupNames: [],
          selectedStates: [],
          selectedClusterIds: [],
          selectedDistricts: []
        };
      }
      const { nextStates, nextClusterIds, nextDistricts } = resolveAreasForGroups(nextGroups);
      return {
        ...prev,
        selectedGroupNames: nextGroups,
        selectedStates: nextStates,
        selectedClusterIds: nextClusterIds,
        selectedDistricts: nextDistricts
      };
    });
  };

  const handleClearGroupNames = () => {
    setFormData((prev) => ({
      ...prev,
      selectedGroupNames: [],
      selectedStates: [],
      selectedClusterIds: [],
      selectedDistricts: []
    }));
  };

  // Toggle uploaded/website Lead Source selection
  const handleToggleLeadSource = (sourceVal) => {
    if (!sourceVal) return;
    setFormData((prev) => {
      const current = prev.selectedLeadSources || [];
      const exists = current.includes(sourceVal);
      const next = exists ? current.filter((s) => s !== sourceVal) : [...current, sourceVal];
      return { ...prev, selectedLeadSources: next };
    });
  };

  // Live MongoDB Audience Preview (waits for initial load & cancels superseded requests)
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
  useSmartAutoRefresh(['epcs', 'leads', 'clusters', 'warehouses', 'coupons'], () => {
    setPreviewRefreshNonce((n) => n + 1);
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const previewUrl = previewRefreshNonce > 0 ? '/audience/preview?refresh=true' : '/audience/preview';
        const res = await marketingHttp.post(previewUrl, resolvedTargeting, {
          signal: controller.signal
        });
        if (active && res.data?.success && res.data?.data) {
          setAudiencePreview(res.data.data);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        if (active) console.warn('Live audience preview notice:', err.message);
      } finally {
        if (active) setPreviewLoading(false);
      }
    }, 120);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [resolvedTargeting, previewRefreshNonce]);

  const audienceCalculation = useMemo(() => {
    const eligible = Number(audiencePreview?.total_eligible ?? audiencePreview?.deduplicatedTotal ?? 0);
    const epcCount = Number(audiencePreview?.epcCount ?? audiencePreview?.source_breakdown?.epc_accounts ?? eligible);
    const leadsCount = Number(audiencePreview?.source_breakdown?.leads_and_imports ?? 0);
    return {
      rawTotal: eligible + Number(audiencePreview?.total_excluded || 0),
      deduplicatedTotal: eligible,
      epcCount,
      leadsCount
    };
  }, [audiencePreview]);

  // Allow industry preference filtering across all EPC groups (including registered_epc)

  // Projected campaign revenue based on selected kits and individual kit targets
  const selectedKitsRevenue = useMemo(() => {
    return formData.selectedKitIds.reduce((sum, kid) => {
      const kit = (displayedStep3Kits || dynamicAreaKits).find(k => k.id === kid) || liveKitsCatalog.find(k => k.id === kid) || { base_price: 0 };
      const price = Number(kit.base_price || kit.defaultPrice || kit.price || 0);
      const qty = Number(formData.kitTargets?.[kid] ?? 20);
      return sum + (price * qty);
    }, 0);
  }, [formData.selectedKitIds, formData.kitTargets, displayedStep3Kits, dynamicAreaKits, liveKitsCatalog]);

  // Helper to toggle state selection
  const handleToggleState = (stateName) => {
    if (!stateName) return;
    setFormData(prev => {
      const exists = prev.selectedStates.some(s => s.toLowerCase() === stateName.toLowerCase());
      let nextStates;
      if (exists) {
        nextStates = prev.selectedStates.filter(s => s.toLowerCase() !== stateName.toLowerCase());
      } else {
        nextStates = [...prev.selectedStates, stateName];
      }

      const matchingClusters = clustersList
        .filter(c => nextStates.some(st => (c.state_name || c.state || '').toLowerCase() === st.toLowerCase()))
        .map(c => c.cluster_code || c.id || c._id);

      return {
        ...prev,
        selectedStates: nextStates,
        selectedClusterIds: matchingClusters
      };
    });
  };

  // Helper to toggle cluster selection
  const handleToggleCluster = (clusterId) => {
    setFormData(prev => {
      const exists = prev.selectedClusterIds.includes(clusterId);
      let nextIds;
      if (exists) {
        nextIds = prev.selectedClusterIds.filter(id => id !== clusterId);
      } else {
        nextIds = [...prev.selectedClusterIds, clusterId];
      }
      return { ...prev, selectedClusterIds: nextIds };
    });
  };

  // Objective & Sub-Heading change handlers - aligned with Admin MarketingPurposeConfig
  const applyPurposeSubHeadingToDraft = (nextObjective, nextSubHeading, prev) => {
    const built = buildCreativeFromPurposeSubHeading(
      nextObjective,
      nextSubHeading,
      purposeConfigs,
      subHeadingCatalog,
      platformProfile,
      liveKitsCatalog
    );
    const prevCr = prev.customCreative || {};
    return {
      subHeading: built.resolvedSubHeading,
      emailSubject: built.emailSubject,
      emailPreviewText: built.emailPreviewText,
      customCreative: {
        ...prevCr,
        ...built.customCreative,
        systemTiers: prevCr.systemTiers?.length ? prevCr.systemTiers : built.customCreative.systemTiers,
        whatsapp: built.whatsappCreative
      }
    };
  };

  const handleObjectiveChange = (newObjective) => {
    const pDoc = purposeConfigs.find((p) => p.purpose_id === newObjective) || null;
    const pButtons = Array.isArray(pDoc?.cta_buttons) ? pDoc.cta_buttons : [];
    const defaultBtn = pButtons.find((b) => b?.is_default) || pButtons[0] || null;
    const nextCta = defaultBtn?.label || pDoc?.cta_text || pDoc?.default_cta || '';
    const nextUrl = defaultBtn?.target_url || pDoc?.destination_url || '';
    const hasOfferWidget = (pDoc?.step3_widgets || []).some(
      (w) => w.is_enabled !== false && (w.widget_type === 'offer_coupon_selector' || w.widget_type === 'incentive_voucher_fields')
    );
    const nextSub = pDoc?.default_sub_heading || formData.subHeading || '';

    setFormData((prev) => {
      const contextual = !prev.selectedEmailTemplateId && !prev.selectedWhatsAppTemplateId
        ? applyPurposeSubHeadingToDraft(newObjective, nextSub, prev)
        : { subHeading: nextSub };
      const prevCr = contextual.customCreative || prev.customCreative || {};
      const nextBtns =
        pButtons.length > 0
          ? pButtons.map((b) => ({
            id: b.button_key || b.label,
            text: b.label,
            url: b.target_url,
            isPdf: /\.pdf(\?|$)/i.test(String(b.target_url || ''))
          }))
          : prevCr.ctaButtons;

      return {
        ...prev,
        ...contextual,
        objective: newObjective,
        hasCoupon: hasOfferWidget,
        ctaText: nextCta,
        destinationUrl: nextUrl,
        ctaButtons: pButtons,
        customCreative: {
          ...prevCr,
          primaryCtaText: nextCta,
          destinationUrl: nextUrl,
          ...(nextBtns ? { ctaButtons: nextBtns } : {})
        }
      };
    });
  };

  const switchPipelineStep = (stepNum) => {
    const prevStep = formData.activePipelineStep || 1;
    if (prevStep === stepNum) return;
    setFormData((prev) => {
      const updatedSteps = [...(prev.automationSteps || [])];
      let nextPSnap = prev.step1PurposeSnapshot;
      let nextCSnap = prev.step1Snapshot;

      const curPurposePack = {
        objective: prev.objective || '',
        subHeading: prev.subHeading || '',
        ctaText: prev.ctaText || '',
        destinationUrl: prev.destinationUrl || '',
        ctaButtons: prev.ctaButtons || [],
        hasCoupon: Boolean(prev.hasCoupon),
        step3Payload: prev.step3Payload || {}
      };
      const curCreativePack = {
        selectedEmailTemplateId: prev.selectedEmailTemplateId || '',
        selectedWhatsAppTemplateId: prev.selectedWhatsAppTemplateId || '',
        emailSubject: prev.emailSubject || '',
        emailPreviewText: prev.emailPreviewText || '',
        emailHtml: generatedEmailHtml || '',
        customCreative: prev.customCreative || { ...DEFAULT_EXECUTIVE_CREATIVE },
        templateMode: prev.templateMode || 'custom'
      };

      if (prevStep === 1) {
        nextPSnap = curPurposePack;
        nextCSnap = curCreativePack;
      } else {
        const pIdx = prevStep - 2;
        updatedSteps[pIdx] = {
          ...(updatedSteps[pIdx] || { step_order: prevStep }),
          purpose: curPurposePack.objective,
          sub_heading: curPurposePack.subHeading,
          cta_text: curPurposePack.ctaText,
          destination_url: curPurposePack.destinationUrl,
          cta_buttons: curPurposePack.ctaButtons,
          has_coupon: curPurposePack.hasCoupon,
          step3_payload: curPurposePack.step3Payload,
          email_template_id: curCreativePack.selectedEmailTemplateId || null,
          whatsapp_template_id: curCreativePack.selectedWhatsAppTemplateId || null,
          email_subject: curCreativePack.emailSubject,
          email_preview_text: curCreativePack.emailPreviewText,
          email_html_content: curCreativePack.emailHtml,
          custom_creative: curCreativePack.customCreative,
          template_mode: curCreativePack.templateMode
        };
      }

      if (stepNum === 1) {
        const s1P = nextPSnap || curPurposePack;
        const s1C = nextCSnap || curCreativePack;
        return {
          ...prev,
          activePipelineStep: 1,
          step1PurposeSnapshot: nextPSnap,
          step1Snapshot: nextCSnap,
          automationSteps: updatedSteps,
          objective: s1P.objective || prev.objective,
          subHeading: s1P.subHeading || '',
          ctaText: s1P.ctaText || '',
          destinationUrl: s1P.destinationUrl || '',
          ctaButtons: s1P.ctaButtons || [],
          hasCoupon: Boolean(s1P.hasCoupon),
          step3Payload: s1P.step3Payload || {},
          selectedEmailTemplateId: s1C.selectedEmailTemplateId || '',
          selectedWhatsAppTemplateId: s1C.selectedWhatsAppTemplateId || '',
          emailSubject: s1C.emailSubject || '',
          emailPreviewText: s1C.emailPreviewText || '',
          customCreative: s1C.customCreative || { ...DEFAULT_EXECUTIVE_CREATIVE },
          templateMode: s1C.templateMode || 'custom'
        };
      }

      const tIdx = stepNum - 2;
      const targetObj = updatedSteps[tIdx] || {};
      const targetPurpose = targetObj.purpose || '';
      const pDoc = targetPurpose ? (purposeConfigs.find((p) => p.purpose_id === targetPurpose) || null) : null;
      const targetSub = targetObj.sub_heading !== undefined ? targetObj.sub_heading : (pDoc?.default_sub_heading || '');
      const cleanDraft = targetObj.custom_creative
        ? null
        : applyPurposeSubHeadingToDraft(targetPurpose, targetSub, { customCreative: { ...DEFAULT_EXECUTIVE_CREATIVE } });

      return {
        ...prev,
        activePipelineStep: stepNum,
        step1PurposeSnapshot: nextPSnap,
        step1Snapshot: nextCSnap,
        automationSteps: updatedSteps,
        objective: targetPurpose,
        subHeading: targetSub,
        ctaText: targetObj.cta_text !== undefined ? targetObj.cta_text : (pDoc?.default_cta || ''),
        destinationUrl: targetObj.destination_url !== undefined ? targetObj.destination_url : (pDoc?.destination_url || ''),
        ctaButtons: targetObj.cta_buttons !== undefined ? targetObj.cta_buttons : (pDoc?.cta_buttons || []),
        hasCoupon: targetObj.has_coupon !== undefined ? Boolean(targetObj.has_coupon) : false,
        step3Payload: targetObj.step3_payload || {},
        selectedEmailTemplateId: targetObj.email_template_id ? String(targetObj.email_template_id) : '',
        selectedWhatsAppTemplateId: targetObj.whatsapp_template_id ? String(targetObj.whatsapp_template_id) : '',
        emailSubject: targetObj.email_subject !== undefined ? targetObj.email_subject : (cleanDraft?.emailSubject || ''),
        emailPreviewText: targetObj.email_preview_text || '',
        customCreative: targetObj.custom_creative || cleanDraft?.customCreative || { ...DEFAULT_EXECUTIVE_CREATIVE },
        templateMode: targetObj.template_mode || (targetObj.email_template_id || targetObj.whatsapp_template_id ? 'preset' : 'custom')
      };
    });
  };

  const handleSubHeadingChange = (nextSub) => {
    setFormData((prev) => {
      const contextual = applyPurposeSubHeadingToDraft(prev.objective, nextSub, prev);
      return {
        ...prev,
        ...contextual,
        ctaText: contextual.customCreative?.primaryCtaText || prev.ctaText,
        destinationUrl: contextual.customCreative?.destinationUrl || prev.destinationUrl
      };
    });
  };

  // Helper to toggle kit selection with target synchronization & automatic MOQ sync
  const handleToggleKit = (kitId) => {
    setFormData(prev => {
      const exists = prev.selectedKitIds.includes(kitId);
      let nextKits;
      if (exists) {
        nextKits = prev.selectedKitIds.filter(id => id !== kitId);
      } else {
        nextKits = [...prev.selectedKitIds, kitId];
      }
      const updatedTargets = { ...prev.kitTargets };
      if (!updatedTargets[kitId]) {
        updatedTargets[kitId] = 25;
      }
      const newTotal = nextKits.reduce((acc, id) => acc + (updatedTargets[id] || 0), 0);

      const selKits = displayedStep3Kits.filter(k => nextKits.includes(k.id));
      const autoMoq = selKits.length > 0
        ? Math.min(...selKits.map(k => prev.kitMoqs?.[k.id] ?? k.moq ?? 1))
        : 1;

      return {
        ...prev,
        selectedKitIds: nextKits,
        kitTargets: updatedTargets,
        targetKitCount: newTotal > 0 ? newTotal : prev.targetKitCount,
        minOrderQty: autoMoq > 0 ? autoMoq : prev.minOrderQty
      };
    });
  };

  // Selected kit objects from live catalog (or tender filtered kits when objective is govt_tender_promotion)
  const selectedKitObjects = useMemo(() => {
    return displayedStep3Kits.filter(k => formData.selectedKitIds.includes(k.id));
  }, [displayedStep3Kits, formData.selectedKitIds]);

  // Minimum required store loose batch MOQ among selected kits
  const minimumRequiredMoq = useMemo(() => {
    if (selectedKitObjects.length === 0) return 25;
    return Math.min(...selectedKitObjects.map(k => k.moq ?? 25));
  }, [selectedKitObjects]);

  // Invalid kits where user-configured MOQ is strictly less than store loose batch MOQ
  const invalidMoqKits = useMemo(() => {
    return selectedKitObjects.filter(k => {
      const currentVal = formData.kitMoqs?.[k.id] ?? k.moq ?? 25;
      const storeReq = k.moq ?? 25;
      return currentVal < storeReq;
    });
  }, [selectedKitObjects, formData.kitMoqs]);

  // If ANY selected kit is below store MOQ, or overall minOrderQty is below minimumRequiredMoq
  const isMoqInvalid = invalidMoqKits.length > 0 || Number(formData.minOrderQty) < minimumRequiredMoq;

  const handleAutoFixAllMoqs = () => {
    setFormData(prev => {
      const updatedKitMoqs = { ...prev.kitMoqs };
      selectedKitObjects.forEach(k => {
        updatedKitMoqs[k.id] = k.moq ?? 25;
      });
      const lowest = Math.min(...selectedKitObjects.map(k => k.moq ?? 25));
      return {
        ...prev,
        kitMoqs: updatedKitMoqs,
        minOrderQty: lowest
      };
    });
  };

  // Helper to adjust per-kit targets in Step 5
  const handleKitTargetChange = (kitId, value) => {
    const val = Math.max(0, parseInt(value, 10) || 0);
    setFormData(prev => {
      const updatedTargets = {
        ...prev.kitTargets,
        [kitId]: val
      };
      const total = prev.selectedKitIds.reduce((sum, id) => sum + (updatedTargets[id] || 0), 0);
      return {
        ...prev,
        kitTargets: updatedTargets,
        targetKitCount: total
      };
    });
  };

  // Resolve products included in the email HTML (respecting EmailStudio product picker overrides)
  const emailPreviewKits = useMemo(() => {
    const customIds = formData.customCreative?.selectedProductIds;
    if (Array.isArray(customIds) && customIds.length > 0) {
      const pool = dynamicAreaKits.length > 0 ? dynamicAreaKits : liveKitsCatalog;
      return pool.filter((k) => customIds.includes(k.id));
    }
    return selectedKitObjects;
  }, [formData.customCreative?.selectedProductIds, dynamicAreaKits, liveKitsCatalog, selectedKitObjects]);

  // Build final email HTML dynamically from full campaign & EmailStudio designer state
  const generatedEmailHtml = useMemo(() => {
    try {
      return generateResponsiveEmailHtml({
        ...formData,
        previewProducts: emailPreviewKits
      });
    } catch {
      return `<p>${formData.customCreative?.customBodyText || formData.campaignName}</p>`;
    }
  }, [formData, emailPreviewKits]);

  // Real test send via backend SMTP/Resend/SES and Meta WhatsApp Cloud API
  const handleTestSend = async () => {
    const ch = String(formData.channel || 'BOTH').toLowerCase();
    if ((ch === 'email' || ch === 'both') && !testEmail.trim()) {
      setSubmitError('Enter a test email address before sending a test.');
      return;
    }
    if ((ch === 'whatsapp' || ch === 'both') && !testPhone.trim()) {
      setSubmitError('Enter a test WhatsApp phone number before sending a test.');
      return;
    }
    setTestSending(true);
    setTestResult(null);
    setSubmitError(null);
    try {
      const res = await marketingHttp.post('/campaigns/test-send', {
        channel: ch,
        email_sender_id: formData.email_sender_id || null,
        sender_email: formData.sender_email?.trim() || null,
        whatsapp_sender_id: formData.whatsapp_sender_id || null,
        email_template_id: formData.selectedEmailTemplateId || null,
        whatsapp_template_id: formData.selectedWhatsAppTemplateId || null,
        test_email: testEmail.trim() || undefined,
        test_phone: testPhone.trim() || undefined,
        subject: formData.emailSubject || formData.customCreative?.headline || formData.campaignName || 'SolarKits Test Dispatch',
        html_content: formData.selectedEmailTemplateId ? undefined : generatedEmailHtml,
        whatsapp_body: formData.selectedWhatsAppTemplateId ? undefined : (formData.customCreative?.whatsapp?.body || ''),
        variables: {
          coupon_code: formData.couponCode || '',
          discount_value: String(formData.discountValue || '')
        }
      });
      setTestResult(res.data);
    } catch (err) {
      if (err?.response?.data) {
        setTestResult(err.response.data);
      }
      setSubmitError(extractApiError(err, 'Test message dispatch failed'));
    } finally {
      setTestSending(false);
    }
  };

  // Create / Schedule / Launch real MongoDB campaign
  const handleLaunchCampaign = async (mode = 'launch') => {
    if (!formData.campaignName.trim()) {
      setSubmitError('Campaign name is required.');
      setCurrentStep(1);
      return;
    }
    const ch = String(formData.channel || 'BOTH').toLowerCase();
    if (mode === 'launch' && audienceCalculation.deduplicatedTotal === 0) {
      setSubmitError('0 eligible recipients matched your current filters. Adjust targeting or save as Draft.');
      return;
    }

    setSavingCampaign(true);
    setSubmitError(null);
    const offeredKitIds = formData.selectedKitIds.filter((id) => /^[a-f\d]{24}$/i.test(String(id)));
    try {
      // If custom coupon configured and not yet saved as OfferMaster, persist it to OfferMaster first
      let couponOfferId = formData.coupon_offer_id || null;
      if (formData.hasCoupon && formData.couponCode.trim() && !couponOfferId) {
        try {
          const cRes = await marketingHttp.post('/coupons', {
            offer_name: `${formData.campaignName.trim()} Coupon`,
            coupon_code: formData.couponCode.trim().toUpperCase(),
            discount_type: formData.discountType === 'percent' ? 'percentage' : 'flat',
            discount_value: Number(formData.discountValue || 0),
            end_date: formData.couponExpiry || null,
            products_applicable: offeredKitIds,
            source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
            is_campaign_only: true,
            is_active: true
          });
          couponOfferId = cRes.data?.data?._id || null;
        } catch (couponErr) {
          console.warn('Coupon creation note:', couponErr.message);
        }
      }

      const isRecurring = Boolean(formData.enableRecurringSchedule && formData.repeatFrequency !== 'once');
      const effectiveSchedTime = isRecurring
        ? (formData.repeatTime || formData.scheduledTime || '10:00')
        : (formData.scheduledTime || formData.repeatTime || '10:00');
      const todayIstStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const effectiveSchedDate = formData.scheduledDate || todayIstStr;
      let startDateIso =
        mode === 'scheduled'
          ? new Date(`${effectiveSchedDate}T${effectiveSchedTime}:00+05:30`).toISOString()
          : new Date().toISOString();

      if (mode === 'scheduled') {
        const scheduledMs = new Date(startDateIso).getTime();
        if (Number.isNaN(scheduledMs)) {
          setErrorMessage('Please enter a valid scheduled date and time (IST).');
          setSavingCampaign(false);
          return;
        }
        if (scheduledMs <= Date.now() && !isRecurring) {
          setErrorMessage('Selected scheduled date/time (IST) is in the past. Please choose a future time or click "Run Now Instead".');
          setSavingCampaign(false);
          return;
        }
      }

      const resolvedEmailSubject = formData.emailSubject || formData.customCreative?.headline || null;
      const resolvedEmailHtml = formData.selectedEmailTemplateId ? null : generatedEmailHtml;

      const resolvedCtaBtns = Array.isArray(formData.ctaButtons) && formData.ctaButtons.length > 0
        ? formData.ctaButtons
        : formData.ctaText
          ? [{ button_key: 'primary', label: formData.ctaText, button_type: 'primary', target_url: formData.destinationUrl || '', is_default: true }]
          : [];

      const payload = {
        campaign_name: formData.campaignName.trim(),
        campaign_type: ch,
        campaign_objective: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? formData.step1PurposeSnapshot.objective
          : formData.objective,
        sub_heading: ((formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? formData.step1PurposeSnapshot.subHeading
          : formData.subHeading) || null,
        call_to_action: ((formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? formData.step1PurposeSnapshot.ctaText
          : formData.ctaText) || null,
        cta_buttons: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot?.ctaButtons?.length)
          ? formData.step1PurposeSnapshot.ctaButtons
          : resolvedCtaBtns,
        step3_payload: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? (formData.step1PurposeSnapshot.step3Payload || {})
          : (formData.step3Payload || {}),
        assigned_manager: /^[a-f\d]{24}$/i.test(String(formData.assigned_manager)) ? formData.assigned_manager : null,
        owner_name: formData.owner?.trim() || 'Ravi Harsoda',
        owner_email: formData.owner_email?.trim() || 'ravi.s@sunnovative.com',
        sender_email: formData.sender_email?.trim() || 'marketing@solarkits.in',
        budget: Number(formData.budget || 0),
        status: mode === 'scheduled'
          ? 'scheduled'
          : (['paused', 'running'].includes(editingOriginalStatus) ? 'paused' : 'draft'),
        launch_immediately: mode === 'launch' && !['paused', 'running'].includes(editingOriginalStatus),
        resume_after_save: mode === 'resume' || (mode === 'launch' && ['paused', 'running'].includes(editingOriginalStatus)),
        start_date: startDateIso,
        scheduled_at: mode === 'scheduled' ? startDateIso : null,
        scheduled_date: mode === 'scheduled' ? effectiveSchedDate : null,
        timezone: 'Asia/Kolkata',
        send_mode: isRecurring ? 'recurring' : 'one_time',
        repeat_frequency: ['daily', 'weekly', 'monthly'].includes(formData.repeatFrequency) ? formData.repeatFrequency : 'weekly',
        repeat_day: formData.repeatDay || 'Monday',
        send_time: effectiveSchedTime,
        followup_rules: formData.enableAutoFollowUp
          ? [{
              condition: ['epc_onboarding', 'lead_generation', 'store_visits'].includes(formData.objective)
                ? 'form_not_submitted'
                : 'clicked_no_cart',
              delay_days: formData.followUpDelayUnit === 'hours'
                ? Math.max(0.1, Number(formData.followUpDelayValue || 24) / 24)
                : Number(formData.followUpDelayValue || 2),
              channel: ch === 'whatsapp' ? 'whatsapp' : 'email',
              is_active: true
            }]
          : [],
        stop_on_purchase: Boolean(formData.stopOnGoalAchievement),
        stop_on_target_reached: Boolean(formData.stopOnGoalAchievement),
        suppress_if_goal_completed: Boolean(formData.stopOnGoalAchievement),
        goal_event: formData.goalEvent || 'none',
        automation_steps: (() => {
          const steps = Array.isArray(formData.automationSteps) ? [...formData.automationSteps] : [];
          if (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2) {
            const curIdx = (formData.activePipelineStep || 2) - 2;
            const curObj = steps[curIdx] || { step_order: curIdx + 2 };
            steps[curIdx] = {
              ...curObj,
              purpose: formData.objective || curObj.purpose || '',
              sub_heading: formData.subHeading || '',
              cta_text: formData.ctaText || '',
              destination_url: formData.destinationUrl || '',
              step3_payload: formData.step3Payload || {},
              email_template_id: /^[a-f\d]{24}$/i.test(String(formData.selectedEmailTemplateId)) ? formData.selectedEmailTemplateId : null,
              whatsapp_template_id: /^[a-f\d]{24}$/i.test(String(formData.selectedWhatsAppTemplateId)) ? formData.selectedWhatsAppTemplateId : null,
              email_subject: resolvedEmailSubject,
              email_html_content: resolvedEmailHtml
            };
          }
          return steps;
        })(),
        purpose: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? formData.step1PurposeSnapshot.objective
          : (formData.objective || 'epc_onboarding'),
        destination_url: ((formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1PurposeSnapshot)
          ? formData.step1PurposeSnapshot.destinationUrl
          : formData.destinationUrl) || 'https://solarkits.in',
        email_sender_id: /^[a-f\d]{24}$/i.test(String(formData.email_sender_id)) ? formData.email_sender_id : null,
        whatsapp_sender_id: /^[a-f\d]{24}$/i.test(String(formData.whatsapp_sender_id)) ? formData.whatsapp_sender_id : null,
        email_template_id: (() => {
          const id = (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
            ? formData.step1Snapshot.selectedEmailTemplateId
            : formData.selectedEmailTemplateId;
          return /^[a-f\d]{24}$/i.test(String(id)) ? id : null;
        })(),
        whatsapp_template_id: (() => {
          const id = (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
            ? formData.step1Snapshot.selectedWhatsAppTemplateId
            : formData.selectedWhatsAppTemplateId;
          return /^[a-f\d]{24}$/i.test(String(id)) ? id : null;
        })(),
        wa_language_mode: formData.wa_language_mode || 'fixed',
        wa_state_language_map: formData.wa_state_language_map || {},
        email_subject: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
          ? formData.step1Snapshot.emailSubject
          : resolvedEmailSubject,
        email_html_content: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
          ? formData.step1Snapshot.emailHtml
          : resolvedEmailHtml,
        email_subject_override: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
          ? formData.step1Snapshot.emailSubject
          : resolvedEmailSubject,
        email_html_override: (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot)
          ? formData.step1Snapshot.emailHtml
          : resolvedEmailHtml,
        whatsapp_body_override: (() => {
          if (formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2 && formData.step1Snapshot) {
            return formData.step1Snapshot.selectedWhatsAppTemplateId
              ? null
              : (formData.step1Snapshot.customCreative?.whatsapp?.body || null);
          }
          return formData.selectedWhatsAppTemplateId ? null : (formData.customCreative?.whatsapp?.body || null);
        })(),
        coupon_offer_id: couponOfferId,
        target_cluster_ids: (clustersList || [])
          .filter((c) => formData.selectedClusterIds.includes(c.cluster_code) || formData.selectedClusterIds.includes(c.id) || formData.selectedClusterIds.includes(String(c._id)))
          .map((c) => String(c._id || c.id)),
        coupon_code: formData.hasCoupon && formData.couponCode ? formData.couponCode.trim().toUpperCase() : null,
        target_leads: Number(formData.targetLeads || 0),
        target_conversions: isEpcSignupGoal ? Number(formData.targetEpcSignups || 0) : Number(formData.targetKitCount || 0),
        target_revenue: Number(selectedKitsRevenue || 0),
        target_messages: audienceCalculation.deduplicatedTotal,
        kit_ids: offeredKitIds,
        panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
        dynamic_data_config: (() => {
          const base = formData.dynamicDataConfig || DEFAULT_DYNAMIC_DATA_CONFIG;
          const mergedGroupIds = Array.isArray(resolvedTargeting.group_ids) && resolvedTargeting.group_ids.length > 0
            ? resolvedTargeting.group_ids
            : (base.group_ids || []);
          const mergedGroupNames = Array.isArray(resolvedTargeting.group_names) && resolvedTargeting.group_names.length > 0
            ? resolvedTargeting.group_names
            : (base.group_names || []);
          return {
            ...DEFAULT_DYNAMIC_DATA_CONFIG,
            ...base,
            source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
            group_ids: mergedGroupIds,
            group_names: mergedGroupNames
          };
        })(),
        ...resolvedTargeting
      };

      const res = editCampaignId
        ? await marketingHttp.put(`/campaigns/${editCampaignId}`, payload)
        : await marketingHttp.post('/campaigns', payload);
      if (res.data?.success) {
        const prefix = isLeadMarketingPanel
          ? '/lead-marketing-panel'
          : window.location.pathname.startsWith('/admin-panel')
            ? '/admin-panel/marketing'
            : '/marketing-panel';
        navigate(`${prefix}/campaigns`);
      } else {
        setSubmitError(res.data?.message || 'Failed to save campaign.');
      }
    } catch (err) {
      const apiCode = err?.response?.data?.code;
      const errMsg = extractApiError(err, 'Failed to save/launch campaign');
      if (apiCode === 'PANEL_QUOTA_EXHAUSTED') {
        const quotaChannel = err?.response?.data?.quota?.channel || err?.response?.data?.channel || 'email';
        setQuotaExhaustedModal({ open: true, message: errMsg, channel: quotaChannel });
      }
      setSubmitError(errMsg);
    } finally {
      setSavingCampaign(false);
    }
  };

  // Step-by-step validation guard: blocks advancing until previous/current steps are valid
  const validateStep = (stepNum) => {
    const ch = String(formData.channel || '').toUpperCase();
    if (stepNum === 1) {
      if (!String(formData.campaignName || '').trim()) {
        return 'Step 1 incomplete: Campaign Name is required.';
      }
      if (!['EMAIL', 'WHATSAPP', 'BOTH'].includes(ch)) {
        return 'Step 1 incomplete: Please select a Communication Channel.';
      }
      if (!String(formData.owner_email || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.owner_email.trim())) {
        return 'Step 1 incomplete: Valid Campaign Owner Email is required.';
      }
      if ((ch === 'EMAIL' || ch === 'BOTH') && !String(formData.sender_email || '').trim() && !formData.email_sender_id) {
        return 'Step 1 incomplete: Sender Email Address is required for Email campaigns.';
      }
    } else if (stepNum === 2) {
      if (previewLoading) {
        return 'Step 2: Please wait while live audience count finishes loading.';
      }
      if (audienceCalculation.deduplicatedTotal === 0) {
        return 'Step 2 incomplete: 0 eligible recipients matched. Adjust your area, group/segment, or audience filters.';
      }
    } else if (stepNum === 3) {
      if (!String(formData.objective || '').trim()) {
        return 'Step 3 incomplete: Please select a Campaign Purpose.';
      }
      const hasPrimaryCta = String(formData.ctaText || '').trim() && String(formData.destinationUrl || '').trim();
      const hasBtnList = Array.isArray(formData.ctaButtons) && formData.ctaButtons.some((b) => b?.label && b?.target_url);
      if (!hasPrimaryCta && !hasBtnList) {
        return 'Step 3 incomplete: Primary CTA text and destination URL are required.';
      }
      if (formData.selectedKitIds.length > 0 && isMoqInvalid) {
        return 'Step 3 incomplete: One or more selected kits have an invalid MOQ below store minimum.';
      }
      if (formData.hasCoupon && !String(formData.couponCode || '').trim()) {
        return 'Step 3 incomplete: Coupon code is required when coupon offer is enabled.';
      }
    } else if (stepNum === 4) {
      const hasEmailContent = Boolean(formData.selectedEmailTemplateId) || (
        Boolean(String(formData.emailSubject || '').trim()) &&
        Boolean(String(formData.customCreative?.headline || formData.customCreative?.customBodyText || '').trim())
      );
      const hasWaContent = Boolean(formData.selectedWhatsAppTemplateId) || Boolean(String(formData.customCreative?.whatsapp?.body || '').trim());
      if ((ch === 'EMAIL' || ch === 'BOTH') && !hasEmailContent) {
        return 'Step 4 incomplete: Email Subject and creative content (or preset template) are required.';
      }
      if ((ch === 'WHATSAPP' || ch === 'BOTH') && !hasWaContent) {
        return 'Step 4 incomplete: WhatsApp message body (or preset template) is required.';
      }
    } else if (stepNum === 5) {
      if (Number(formData.targetLeads || 0) < 0 || Number(formData.targetKitCount || 0) < 0 || Number(formData.targetEpcSignups || 0) < 0) {
        return 'Step 5 incomplete: MIS target values cannot be negative.';
      }
    } else if (stepNum === 6) {
      if (formData.launchMode === 'scheduled' && (!formData.scheduledDate || !formData.scheduledTime)) {
        return 'Step 6 incomplete: Scheduled Date and Time are required for scheduled campaigns.';
      }
    }
    return null;
  };

  const handleGoToStep = (targetStep) => {
    if (targetStep <= currentStep) {
      setSubmitError(null);
      setCurrentStep(targetStep);
      return;
    }
    for (let s = currentStep; s < targetStep; s++) {
      const err = validateStep(s);
      if (err) {
        setSubmitError(err);
        setCurrentStep(s);
        return;
      }
    }
    setSubmitError(null);
    setCurrentStep(targetStep);
  };

  // Selected WhatsApp and Email template objects from DB templates
  const activeWATemplate = useMemo(() => {
    return (
      dbTemplates.find((t) => String(t._id) === String(formData.selectedWhatsAppTemplateId) && t.channel === 'whatsapp') || {
        name: 'Custom WhatsApp Studio Message',
        body_text: formData.customCreative?.whatsapp?.body || ''
      }
    );
  }, [dbTemplates, formData.selectedWhatsAppTemplateId, formData.customCreative?.whatsapp?.body]);

  const activeEmailTemplate = useMemo(() => {
    return (
      dbTemplates.find((t) => String(t._id) === String(formData.selectedEmailTemplateId) && t.channel === 'email') || {
        name: formData.customCreative?.headline || 'Custom Email Studio Design',
        subject: formData.emailSubject
      }
    );
  }, [dbTemplates, formData.selectedEmailTemplateId, formData.customCreative?.headline, formData.emailSubject]);

  return (
    <div className="space-y-6 pb-20">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
              Enterprise Campaign Builder
            </span>
            <span className="text-xs text-slate-400">Step {currentStep} of 7</span>
            {loadingData && <span className="text-[11px] font-bold text-amber-600">Loading campaign data...</span>}
          </div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <FaRocket className="text-indigo-600" /> {editCampaignId ? (['paused', 'running'].includes(editingOriginalStatus) ? 'Edit Paused / Running Campaign' : 'Edit Draft Campaign') : 'Create Multi-Territory Campaign'}
          </h1>
          {editCampaignId && ['paused', 'running'].includes(editingOriginalStatus) && (
            <div className="mt-2 px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] font-semibold text-sky-900 dark:text-sky-200">
              Live Safe Edit Mode: Jin logon ko message pehle ja chuka hai wo bilkul safe rahenge (double msg nahi jaayega). Save karke <strong>Save &amp; Resume</strong> dabayein — naya content sirf bache hue queued logon ko jaayega, aur har edit <strong>Run &amp; Edit Trail</strong> me record hoga.
            </div>
          )}
          <p className="text-xs text-slate-500 mt-0.5">
            Target verified EPC contractors, allocate real warehouse stock, auto-sync coupon voucher & studio creatives.
          </p>
        </div>

        {/* Live Dispatch Engine & Eligible Audience Pill */}
        <div className="flex items-center gap-3">
          <div className="bg-slate-50 dark:bg-slate-700/50 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <FaUsers className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Live Eligible Audience</p>
              <p className="text-sm font-black text-slate-900 dark:text-white">
                {previewLoading ? 'Calculating...' : `${audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')} ${isLeadMarketingPanel ? 'Leads' : 'EPCs'}`}
              </p>
            </div>
          </div>
          <div className="bg-slate-50 dark:bg-slate-700/50 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Dispatch Queue</p>
            <p className="font-black text-indigo-600 dark:text-indigo-400">
              {queueStatus ? `${queueStatus.pending ?? 0} Pending` : 'Ready'}
            </p>
          </div>
        </div>
      </div>

      {submitError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><FaExclamationTriangle /> {submitError}</span>
          <button type="button" onClick={() => setSubmitError(null)} className="cursor-pointer"><FaTimes /></button>
        </div>
      )}

      {/* 7-Step Navigation Bar */}
      <div className="bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs overflow-x-auto">
        <div className="flex items-center min-w-[750px] justify-between">
          {WIZARD_STEPS.map((step) => {
            const Icon = step.icon;
            const isActive = currentStep === step.id;
            const isDone = currentStep > step.id;
            return (
              <button
                key={step.id}
                onClick={() => handleGoToStep(step.id)}
                className={`flex-1 py-2.5 px-2 rounded-xl text-left transition-all flex items-center gap-2.5 cursor-pointer ${isActive
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : isDone
                    ? 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/50'
                    : 'text-slate-400 opacity-60 hover:opacity-100'
                  }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black ${isActive
                    ? 'bg-white text-indigo-600'
                    : isDone
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-500'
                    }`}
                >
                  {isDone ? <FaCheck className="w-3 h-3" /> : step.id}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate leading-tight">{step.label}</p>
                  <p className={`text-[10px] truncate ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}>
                    {step.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: Details & Message Wallet Setup */}
      {currentStep === 1 && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-700/60 pb-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FaBullhorn className="text-indigo-600" /> 1. Campaign Identity & Message Wallet Setup
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure campaign name, channel, and review live credit wallet. No manual quota limit is required — credits are auto-deducted on launch.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                Campaign Name *
              </label>
              <input
                type="text"
                value={formData.campaignName}
                onChange={(e) => setFormData({ ...formData, campaignName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500"
                placeholder="e.g. Maharashtra Cluster — 3 kW Repeat Orders"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                Campaign Owner Email (Editable)
              </label>
              <input
                type="email"
                list="campaign-owners-email-list"
                value={formData.owner_email}
                onChange={(e) => {
                  const val = e.target.value;
                  const matchedOwner = ownersList.find((o) => String(o.email || '').toLowerCase() === val.trim().toLowerCase());
                  setFormData({
                    ...formData,
                    owner_email: val,
                    assigned_manager: matchedOwner ? String(matchedOwner._id) : formData.assigned_manager,
                    owner: matchedOwner ? matchedOwner.name : (val.trim().toLowerCase() === 'ravi.s@sunnovative.com' ? 'Ravi Harsoda' : formData.owner)
                  });
                }}
                placeholder="ravi.s@sunnovative.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500"
              />
              <datalist id="campaign-owners-email-list">
                <option value="ravi.s@sunnovative.com">Ravi Harsoda (Default)</option>
                {ownersList.filter((o) => o.email).map((o) => (
                  <option key={o._id} value={o.email}>
                    {o.name} {o.department_name ? `(${o.department_name})` : ''}
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 uppercase tracking-wider">
              Communication Channel *
            </label>
            <div className="grid grid-cols-3 gap-4">
              {[
                { id: 'EMAIL', label: 'Email Only', icon: FaEnvelope, color: 'text-blue-600', desc: 'HTML newsletters, quotes & proposals' },
                { id: 'WHATSAPP', label: 'WhatsApp Only', icon: FaWhatsapp, color: 'text-emerald-600', desc: 'Meta Business API high-open alerts' },
                { id: 'BOTH', label: 'Omnichannel (Both)', icon: FaBullhorn, color: 'text-indigo-600', desc: 'Simultaneous Email & WhatsApp blast' }
              ].map((ch) => (
                <div
                  key={ch.id}
                  onClick={() => setFormData({ ...formData, channel: ch.id })}
                  className={`p-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between ${formData.channel === ch.id
                    ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <ch.icon className={`w-5 h-5 ${ch.color}`} />
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{ch.label}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{ch.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Sender Accounts & Live Queue Engine Card */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-50/60 via-slate-50 to-emerald-50/40 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900 border border-indigo-100 dark:border-indigo-900/40 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                  <FaPaperPlane className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">Verified Dispatch Senders & Queue Status</h4>
                  <p className="text-xs text-slate-500">
                    Select active SMTP / Resend / AWS SES email senders and Meta WhatsApp Business numbers
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold">
                Queue: {queueStatus ? `${queueStatus.pending ?? 0} pending • ${queueStatus.sent ?? 0} sent` : 'Idle'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(formData.channel === 'EMAIL' || formData.channel === 'BOTH') && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Sender Email Address (Editable)
                  </label>
                  <input
                    type="email"
                    list="campaign-senders-email-list"
                    value={formData.sender_email}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matchedSender = sendersList.find(
                        (s) => s.type === 'email' && String(s.sender_email || s.from_email || '').toLowerCase() === val.trim().toLowerCase()
                      );
                      setFormData({
                        ...formData,
                        sender_email: val,
                        email_sender_id: matchedSender ? String(matchedSender._id) : formData.email_sender_id
                      });
                    }}
                    placeholder="marketing@solarkits.in"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                  <datalist id="campaign-senders-email-list">
                    <option value="marketing@solarkits.in">SolarKits Marketing (Default)</option>
                    {sendersList.filter((s) => s.type === 'email' && (s.sender_email || s.from_email)).map((s) => (
                      <option key={s._id} value={s.sender_email || s.from_email}>
                        {s.sender_name || s.name} ({s.email_provider?.toUpperCase()}) [{s.status}]
                      </option>
                    ))}
                  </datalist>
                </div>
              )}

              {(formData.channel === 'WHATSAPP' || formData.channel === 'BOTH') && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">WhatsApp Business Sender</label>
                  <select
                    value={formData.whatsapp_sender_id}
                    onChange={(e) => setFormData({ ...formData, whatsapp_sender_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                  >
                    <option value="">-- Auto (Default Active / .env Meta Cloud) --</option>
                    {sendersList.filter((s) => s.type === 'whatsapp').map((s) => (
                      <option key={s._id} value={String(s._id)}>
                        {s.name} ({s.whatsapp_phone_number || s.whatsapp_phone_number_id}) [{s.status}]
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Step 1: Automation Mode Selection (Single vs Multi-Step Pipeline) */}
          <div className="bg-gradient-to-r from-emerald-50/70 to-teal-50/50 dark:from-slate-800 dark:to-slate-800 p-5 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Campaign Mode: Single Blast vs Multi-Step Automation
                </h3>
                <p className="text-xs text-slate-500">
                  Decide here if this campaign runs once or as a linked Multi-Step Automation Pipeline (Step 3 &amp; Step 4 will adapt per step).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedJourneyId('');
                    setFormData((prev) => ({ ...prev, isMultiStepAutomation: false, activePipelineStep: 1 }));
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                    !formData.isMultiStepAutomation
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Single Campaign
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormData((prev) => {
                      const count = prev.automationStepCount || 2;
                      const needed = count - 1;
                      const nextSteps = Array.from({ length: needed }, (_, i) => {
                        const ord = i + 2;
                        return prev.automationSteps?.[i] || {
                          step_order: ord,
                          step_name: `Step ${ord} Follow-up`,
                          purpose: '',
                          channel: prev.channel === 'WHATSAPP' ? 'whatsapp' : 'email',
                          required_previous_step_event: ord === 2 ? 'cta_clicked' : 'add_to_cart',
                          delay_minutes: 60,
                          email_template_id: null,
                          whatsapp_template_id: null,
                          email_subject: '',
                          email_html_content: '',
                          is_active: true
                        };
                      });
                      return { ...prev, isMultiStepAutomation: true, automationStepCount: count, automationSteps: nextSteps, activePipelineStep: 1 };
                    });
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                    formData.isMultiStepAutomation
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Multi-Step Automation Pipeline
                </button>
                {savedJourneys.length > 0 && (
                  <select
                    value={selectedJourneyId}
                    onChange={(e) => {
                      const jId = e.target.value;
                      setSelectedJourneyId(jId);
                      const j = savedJourneys.find((x) => (x.rule_id || x._id || x.id) === jId);
                      if (!j) return;
                      const enabledSteps = (j.steps || []).filter((st) => st.is_enabled !== false);
                      if (enabledSteps.length === 0) return;

                      const findBestPurpose = (textHint, fallbackGoal) => {
                        const hay = `${textHint || ''} ${j.title || ''} ${j.description || ''}`.toLowerCase();
                        const keywordMap = [
                          { keys: ['cart', 'abandonment', 'pending cart'], ids: ['add_to_cart', 'add_to_cart_push'] },
                          { keys: ['coupon', 'discount', 'offer', 'voucher'], ids: ['seasonal_coupon', 'discount_coupon'] },
                          { keys: ['surya', 'tender', 'govt', 'psu', 'mnre'], ids: ['govt_tender_promotion', 'govt_tender_kits'] },
                          { keys: ['first-order', 'first order', 'inactive', 'reactivation'], ids: ['epc_activation', 'inactive_epc_reactivation'] },
                          { keys: ['gstin', 'kyc', 'onboarding', 'signup', 'sign-up', 'support desk', 'profile', 'welcome'], ids: ['epc_onboarding'] },
                          { keys: ['1kw', '2kw', '3kw', 'recommendation'], ids: ['product_promotion', 'sales', 'kit_sales'] },
                          { keys: ['kit', 'sales', 'combo', 'bulk'], ids: ['sales', 'product_promotion', 'kit_sales'] },
                        ];
                        for (const entry of keywordMap) {
                          if (entry.keys.some((k) => hay.includes(k))) {
                            for (const candidateId of entry.ids) {
                              const found = purposeConfigs.find((p) => p.purpose_id === candidateId);
                              if (found) return found;
                            }
                          }
                        }
                        if (fallbackGoal === 'kyc_completed') {
                          const f = purposeConfigs.find((p) => p.purpose_id === 'epc_onboarding');
                          if (f) return f;
                        }
                        if (fallbackGoal === 'cart_recovered') {
                          const f = purposeConfigs.find((p) => p.purpose_id === 'add_to_cart' || p.purpose_id === 'add_to_cart_push');
                          if (f) return f;
                        }
                        return purposeConfigs.find((p) => p.purpose_id === 'sales' || p.purpose_id === 'product_promotion') || purposeConfigs[0] || null;
                      };

                      const pickBestTemplate = (channelType, hintText, targetPurposeId) => {
                        let pool = (dbTemplates || []).filter((t) => (t.channel || '').toLowerCase() === channelType);
                        if (pool.length === 0) return null;
                        if (channelType === 'whatsapp') {
                          const approvedPool = pool.filter((t) => t.wa_status === 'APPROVED' && t.meta_template_id);
                          if (approvedPool.length > 0) pool = approvedPool;
                        }
                        const words = String(hintText || '')
                          .toLowerCase()
                          .replace(/[^a-z0-9\s]/g, ' ')
                          .split(/\s+/)
                          .filter((w) => w.length >= 3 && !['step', 'and', 'for', 'the', 'with', 'from', 'drive', 'epc', 'new', 'lead'].includes(w));
                        let best = null;
                        let bestScore = -1;
                        for (const t of pool) {
                          let score = 0;
                          if (targetPurposeId && t.purpose === targetPurposeId) score += 8;
                          const tSub = String(t.sub_heading || '').toLowerCase();
                          const tName = String(t.name || '').toLowerCase();
                          const tWa = String(t.wa_template_name || '').toLowerCase();
                          for (const w of words) {
                            if (tSub.includes(w)) score += 12;
                            if (tName.includes(w) || tWa.includes(w)) score += 10;
                          }
                          if (String(t.language || 'en_US').startsWith('en')) score += 3;
                          if (score > bestScore) {
                            bestScore = score;
                            best = t;
                          }
                        }
                        return best;
                      };

                      const hydrateWaFromTemplate = (sel) => {
                        if (!sel) return null;
                        return {
                          body: sel.body_text || '',
                          mediaType: sel.header_type === 'IMAGE' ? 'image' : sel.header_type === 'DOCUMENT' ? 'document' : 'none',
                          mediaDetails: sel.header_media_url ? { url: sel.header_media_url, name: sel.name } : null,
                          footerText: sel.footer_text || '',
                          buttons: Array.isArray(sel.buttons)
                            ? sel.buttons.map((b, i) => ({
                              id: `btn_${i}`,
                              type: b.type === 'PHONE_NUMBER' ? 'call' : b.type === 'QUICK_REPLY' ? 'quick_reply' : 'url',
                              text: b.text,
                              url: b.url,
                              phone: b.phone_number
                            }))
                            : []
                        };
                      };

                      // Step 1 (Initial) auto-match
                      const step1Hint = (j.rule_id === 'epc_onboarding_gstin_drive' || j.rule_id === 'journey_epc_onboarding')
                        ? '1. EPC Sign Up GSTIN Invitation'
                        : (j.title || '');
                      const step1PurposeDoc = findBestPurpose(step1Hint, j.goal_event);
                      const step1PurposeId = step1PurposeDoc?.purpose_id || formData.objective;
                      const step1HasOfferWidget = (step1PurposeDoc?.step3_widgets || []).some(
                        (w) => w.is_enabled !== false && (w.widget_type === 'offer_coupon_selector' || w.widget_type === 'incentive_voucher_fields')
                      );
                      const step1Email = pickBestTemplate('email', step1Hint, step1PurposeId);
                      const step1Wa = pickBestTemplate('whatsapp', step1Hint, step1PurposeId);
                      const step1WaApproved = Boolean(step1Wa && step1Wa.wa_status === 'APPROVED' && step1Wa.meta_template_id);
                      const step1Sub = step1Email?.sub_heading || step1Wa?.sub_heading || step1PurposeDoc?.default_sub_heading || '';
                      const step1Btns = Array.isArray(step1PurposeDoc?.cta_buttons) ? step1PurposeDoc.cta_buttons : [];
                      const step1PrimaryBtn = step1Btns.find((b) => b.is_primary) || step1Btns[0] || null;
                      const step1Cta = step1PrimaryBtn?.label || formData.ctaText;
                      const step1Url = step1PrimaryBtn?.target_url || formData.destinationUrl;

                      // Follow-Up Steps (Step 2+) auto-match
                      const mapped = enabledSteps.map((st, idx) => {
                        const stPurposeDoc = findBestPurpose(st.step_name, j.goal_event);
                        const stPurposeId = stPurposeDoc?.purpose_id || step1PurposeId;
                        const stHasOfferWidget = (stPurposeDoc?.step3_widgets || []).some(
                          (w) => w.is_enabled !== false && (w.widget_type === 'offer_coupon_selector' || w.widget_type === 'incentive_voucher_fields')
                        );
                        const stEmail = pickBestTemplate('email', st.step_name, stPurposeId);
                        const stWa = pickBestTemplate('whatsapp', st.step_name, stPurposeId);
                        const stWaApproved = Boolean(stWa && stWa.wa_status === 'APPROVED' && stWa.meta_template_id);
                        const stSub = stEmail?.sub_heading || stWa?.sub_heading || stPurposeDoc?.default_sub_heading || step1Sub;
                        const stBtns = Array.isArray(stPurposeDoc?.cta_buttons) ? stPurposeDoc.cta_buttons : step1Btns;
                        const stPrimaryBtn = stBtns.find((b) => b.is_primary) || stBtns[0] || null;
                        const stWaHydrated = hydrateWaFromTemplate(stWa);
                        const stEmailBlocks = stEmail?.blocks_json || {};
                        const stEmailCreative = stEmailBlocks.customCreative
                          ? { ...DEFAULT_EXECUTIVE_CREATIVE, ...stEmailBlocks.customCreative }
                          : null;
                        return {
                          step_order: idx + 2,
                          step_name: st.step_name || `Step ${idx + 2} Follow-up`,
                          purpose: stPurposeId,
                          sub_heading: stSub,
                          cta_text: stPrimaryBtn?.label || step1Cta,
                          destination_url: stPrimaryBtn?.target_url || step1Url,
                          cta_buttons: stBtns,
                          has_coupon: stHasOfferWidget,
                          channel: st.channel || 'both',
                          required_previous_step_event: st.required_previous_step_event || 'cta_clicked',
                          delay_value: st.delay_value ?? 24,
                          delay_unit: st.delay_unit || 'hours',
                          delay_minutes: st.delay_minutes ?? 1440,
                          trigger_time_mode: 'any',
                          email_template_id: stEmail?._id ? String(stEmail._id) : null,
                          whatsapp_template_id: stWaApproved ? String(stWa._id) : null,
                          email_subject: stEmail?.subject || stEmailBlocks.emailSubject || stEmail?.name || '',
                          email_preview_text: stEmail?.preview_text || stEmailBlocks.emailPreviewText || '',
                          email_html_content: stEmail?.html_content || '',
                          custom_creative: (stEmailCreative || stWaHydrated)
                            ? { ...(stEmailCreative || {}), ...(stWaHydrated ? { whatsapp: stWaHydrated } : {}) }
                            : undefined,
                          template_mode: (stEmail || stWaApproved) ? 'preset' : 'custom',
                          is_active: true
                        };
                      });

                      setFormData((prev) => {
                        const contextual = applyPurposeSubHeadingToDraft(step1PurposeId, step1Sub, prev);
                        const step1WaHydrated = hydrateWaFromTemplate(step1Wa);
                        const step1EmailBlocks = step1Email?.blocks_json || {};
                        const step1EmailCreative = step1EmailBlocks.customCreative
                          ? { ...DEFAULT_EXECUTIVE_CREATIVE, ...step1EmailBlocks.customCreative }
                          : null;
                        const mergedCustomCreative = {
                          ...(step1EmailCreative || contextual.customCreative || prev.customCreative || {}),
                          ...(step1WaHydrated ? { whatsapp: step1WaHydrated } : {})
                        };
                        return {
                          ...prev,
                          ...contextual,
                          isMultiStepAutomation: true,
                          automationStepCount: mapped.length + 1,
                          activePipelineStep: 1,
                          step1PurposeSnapshot: null,
                          step1Snapshot: null,
                          objective: step1PurposeId,
                          subHeading: step1Sub,
                          hasCoupon: step1HasOfferWidget,
                          ctaText: step1Cta,
                          destinationUrl: step1Url,
                          ctaButtons: step1Btns.length > 0 ? step1Btns : prev.ctaButtons,
                          selectedEmailTemplateId: step1Email?._id ? String(step1Email._id) : '',
                          selectedWhatsAppTemplateId: step1WaApproved ? String(step1Wa._id) : '',
                          emailSubject: step1Email?.subject || step1EmailBlocks.emailSubject || step1Email?.name || prev.emailSubject,
                          emailPreviewText: step1Email?.preview_text || step1EmailBlocks.emailPreviewText || prev.emailPreviewText,
                          emailHtmlContent: step1Email?.html_content || prev.emailHtmlContent,
                          waTemplateName: step1Wa?.wa_template_name || prev.waTemplateName,
                          waTemplateLanguage: step1Wa?.language || prev.waTemplateLanguage,
                          customCreative: mergedCustomCreative,
                          templateMode: (step1Email || step1WaApproved) ? 'preset' : 'custom',
                          goalEvent: j.goal_event || 'order_completed',
                          stopOnGoalAchievement: true,
                          automationSteps: mapped
                        };
                      });
                    }}
                    className="px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  >
                    <option value="">⚡ Attach Saved Automation Journey...</option>
                    {savedJourneys.map((j) => {
                      const id = j.rule_id || j._id || j.id;
                      const activeCount = (j.steps || []).filter((s) => s.is_enabled !== false).length;
                      return (
                        <option key={id} value={id}>
                          {j.title} ({activeCount} follow-up {activeCount === 1 ? 'step' : 'steps'})
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
            </div>

            {formData.isMultiStepAutomation && (() => {
              const updateStepCount = (rawCnt) => {
                const cnt = Math.max(2, Number(rawCnt) || 2);
                setFormData((prev) => {
                  const needed = cnt - 1;
                  const nextSteps = Array.from({ length: needed }, (_, i) => {
                    const ord = i + 2;
                    return prev.automationSteps?.[i] || {
                      step_order: ord,
                      step_name: `Step ${ord} Follow-up`,
                      purpose: '',
                      channel: prev.channel === 'WHATSAPP' ? 'whatsapp' : 'email',
                      required_previous_step_event: ord === 2 ? 'cta_clicked' : 'add_to_cart',
                      delay_value: 60,
                      delay_unit: 'minutes',
                      delay_minutes: 60,
                      trigger_time_mode: 'any',
                      trigger_time_hhmm: '10:00',
                      email_template_id: null,
                      whatsapp_template_id: null,
                      email_subject: '',
                      email_html_content: '',
                      is_active: true
                    };
                  });
                  return {
                    ...prev,
                    automationStepCount: cnt,
                    automationSteps: nextSteps,
                    activePipelineStep: Math.min(prev.activePipelineStep || 1, cnt)
                  };
                });
              };
              return (
              <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/50 flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Total Automation Steps:</span>
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
                  <button
                    type="button"
                    onClick={() => updateStepCount((formData.automationStepCount || 2) - 1)}
                    className="w-6 h-6 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-200 cursor-pointer"
                    title="Decrease Steps"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="2"
                    value={formData.automationStepCount || 2}
                    onChange={(e) => updateStepCount(e.target.value)}
                    className="w-14 text-center text-xs font-bold bg-transparent text-slate-800 dark:text-white focus:outline-hidden"
                    title="Enter any number of automation steps (minimum 2)"
                  />
                  <button
                    type="button"
                    onClick={() => updateStepCount((formData.automationStepCount || 2) + 1)}
                    className="w-6 h-6 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-bold text-xs hover:bg-emerald-200 cursor-pointer"
                    title="Add Step"
                  >
                    +
                  </button>
                </div>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  Enter any step count (e.g. 2, 5, 10) — Step 3 &amp; Step 4 will let you configure Purpose, Trigger, Timer &amp; Templates for each step.
                </span>
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* STEP 2: Multi-Area & Audience Targeting (Map + Clusters + Serving Warehouses) */}
      {currentStep === 2 && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FaMapMarkerAlt className="text-indigo-600" /> 2. Area & EPC Audience Targeting
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Select State first or click directly on the India territory map. Target dynamic clusters from Admin Panel, auto-linking the real Serving Warehouses and covered districts.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 5 Cols: Interactive India Territory Map */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col items-center">
              <div className="w-full flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <FaMapMarkerAlt className="text-indigo-600" /> Interactive India Territory Map
                </span>
                <span className="text-[11px] font-semibold text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
                  {formData.selectedStates.length} Selected
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mb-3 text-center">
                Click state to select or toggle multiple territories
              </p>

              <div className="w-full flex justify-center overflow-hidden border border-slate-100 dark:border-slate-700/60 rounded-xl bg-slate-50/50 dark:bg-slate-900/30 p-2">
                <IndiaTargetingMap
                  selectedStates={formData.selectedStates}
            selectedClusterIds={(clustersList || [])
              .filter((c) => formData.selectedClusterIds.includes(c.cluster_code) || formData.selectedClusterIds.includes(c.id) || formData.selectedClusterIds.includes(String(c._id)))
              .map((c) => String(c._id || c.id))}
                  onToggleState={handleToggleState}
                />
              </div>

              {/* State badges below map */}
              <div className="w-full mt-4 flex flex-wrap gap-1.5">
                {availableStates.map(st => {
                  const isSel = formData.selectedStates.some(s => s.toLowerCase() === st.toLowerCase());
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleToggleState(st)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${isSel
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                    >
                      {isSel && '✓ '} {st}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right 7 Cols: Form Fields (State -> Cluster -> Warehouse -> Districts -> Audience) */}
            <div className="lg:col-span-7 space-y-5">
              {/* 1. SELECT TARGET STATE(S) */}
              <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <FaMapMarkerAlt className="text-indigo-600" /> 1. Select Target State *
                  </label>
                  <span className="text-[11px] text-slate-400">Multiple States Supported</span>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleToggleState(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500 cursor-pointer"
                  >
                    <option value="">+ Add or Toggle State ({availableStates.length} Available)...</option>
                    {availableStates.map(st => (
                      <option key={st} value={st}>
                        {formData.selectedStates.includes(st) ? `✓ ${st} (Already Selected)` : st}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selected states chip list */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {formData.selectedStates.map(st => (
                    <span
                      key={st}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                    >
                      <FaCheck className="w-2.5 h-2.5" /> {st}
                      <button
                        type="button"
                        onClick={() => handleToggleState(st)}
                        className="ml-1 text-indigo-400 hover:text-indigo-800 cursor-pointer"
                        title="Remove state"
                      >
                        <FaTimes className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* 1B. LOCATION CATEGORY (URBAN / RURAL) & PIN CODE FILTERS */}
              <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      EPC Location Category &amp; PIN Code Filter
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Filter audience by Urban / Rural / Mixed / Unclassified classification or specific PIN codes (marketing consent still applies).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(() => {
                      const allKeys = ['urban', 'rural', 'mixed', 'unclassified'];
                      const curr = formData.locationCategories || [];
                      const isAll = allKeys.every((k) => curr.includes(k));
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setFormData((p) => ({
                              ...p,
                              locationCategories: isAll ? [] : allKeys
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                            isAll
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          All
                        </button>
                      );
                    })()}
                    {[
                      { k: 'urban', label: 'Urban EPCs' },
                      { k: 'rural', label: 'Rural EPCs' },
                      { k: 'mixed', label: 'Mixed' },
                      { k: 'unclassified', label: 'Unclassified' }
                    ].map((opt) => {
                      const active = (formData.locationCategories || []).includes(opt.k);
                      return (
                        <button
                          key={opt.k}
                          type="button"
                          onClick={() =>
                            setFormData((p) => {
                              const curr = p.locationCategories || [];
                              const next = curr.includes(opt.k) ? curr.filter((x) => x !== opt.k) : [...curr, opt.k];
                              return { ...p, locationCategories: next };
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  type="text"
                  value={formData.selectedPincodesText || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, selectedPincodesText: e.target.value }))}
                  placeholder="Optional PIN codes (comma-separated, e.g. 302001, 411001, 560001)"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                />
              </div>

              {/* 2. TARGET CLUSTERS IN SELECTED STATES */}
              <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
                {Array.isArray(formData.selectedDistricts) && formData.selectedDistricts.length > 0 && (
                  <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-1.5 text-xs">
                      <span className="font-bold text-teal-800 dark:text-teal-200 uppercase text-[10px]">
                        Targeted District(s):
                      </span>
                      {formData.selectedDistricts.map((dist) => (
                        <span
                          key={dist}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-teal-600 text-white font-bold text-[11px]"
                        >
                          {dist}
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((p) => ({
                                ...p,
                                selectedDistricts: (p.selectedDistricts || []).filter((d) => d !== dist),
                              }))
                            }
                            className="hover:text-rose-200 cursor-pointer ml-0.5"
                            title="Remove district filter"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, selectedDistricts: [] }))}
                      className="text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      Clear District Filter
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <FaLayerGroup className="text-indigo-600" /> 2. Target Clusters in {formData.selectedStates.join(', ') || 'Selected States'} *
                  </label>
                  <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-md border border-indigo-200">
                    {filteredClusters.length} Clusters Found ({formData.selectedClusterIds.length} Selected)
                  </span>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-2 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 bg-slate-50/50 dark:bg-slate-900/20">
                  {filteredClusters.length === 0 ? (
                    <p className="text-xs text-slate-400 p-3 text-center">
                      No clusters found. Please click or select a state above or on the map.
                    </p>
                  ) : (
                    filteredClusters.map(c => {
                      const cid = c.cluster_code || c.id || c._id;
                      const cname = c.cluster_name || c.name;
                      const cstate = c.state_name || c.state;
                      const cwh = c.warehouse_name || c.warehouseName || c.warehouse_code || c.warehouseCode;
                      const checked = formData.selectedClusterIds.includes(cid);
                      const clusterDists = Array.isArray(c.districts) ? c.districts : [];
                      const isDistExpanded = expandedClusterDistrictId === cid;
                      const selectedInCluster = clusterDists.filter((d) => (formData.selectedDistricts || []).includes(d.name));

                      const applyClusterAreaMode = (mode) => {
                        const targetNames = clusterDists
                          .filter((d) => mode === 'all' || (d.area_type || 'unassigned') === mode)
                          .map((d) => d.name);
                        const allClusterNames = new Set(clusterDists.map((d) => d.name));
                        setFormData((prev) => {
                          const nextClusterIds = prev.selectedClusterIds.includes(cid)
                            ? prev.selectedClusterIds
                            : [...prev.selectedClusterIds, cid];
                          const otherDists = (prev.selectedDistricts || []).filter((nm) => !allClusterNames.has(nm));
                          return {
                            ...prev,
                            selectedClusterIds: nextClusterIds,
                            selectedDistricts: Array.from(new Set([...otherDists, ...targetNames]))
                          };
                        });
                      };

                      return (
                        <div
                          key={cid}
                          className={`rounded-xl border transition-all ${checked
                            ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-500 text-indigo-900 dark:text-indigo-100 shadow-2xs'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                            }`}
                        >
                          <div
                            onClick={() => handleToggleCluster(cid)}
                            className="p-3 cursor-pointer flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => { }}
                                className="rounded-sm text-indigo-600 cursor-pointer"
                              />
                              <div>
                                <p className="text-xs font-bold">{cname}</p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  State: <strong className="text-slate-700 dark:text-slate-300">{cstate}</strong> • Depot: {cwh} • Districts: <strong>{clusterDists.length}</strong>
                                  {selectedInCluster.length > 0 && (
                                    <span className="ml-1 text-teal-600 font-bold">({selectedInCluster.length} targeted)</span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {clusterDists.length > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedClusterDistrictId(isDistExpanded ? null : cid);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-indigo-100 text-[10px] font-bold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 cursor-pointer"
                                >
                                  {isDistExpanded ? 'Hide Districts ▲' : `Select Districts (${clusterDists.length}) ▼`}
                                </button>
                              )}
                              <span className="text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-600">
                                {cid}
                              </span>
                            </div>
                          </div>

                          {isDistExpanded && clusterDists.length > 0 && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="px-3 pb-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2 bg-white/70 dark:bg-slate-900/40 rounded-b-xl"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[10px] font-bold uppercase text-slate-500">
                                  Filter / Target Districts in {cname}:
                                </span>
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => applyClusterAreaMode('rural')}
                                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    Rural Only ({clusterDists.filter((d) => d.area_type === 'rural').length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => applyClusterAreaMode('urban')}
                                    className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    Urban Only ({clusterDists.filter((d) => d.area_type === 'urban').length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => applyClusterAreaMode('all')}
                                    className="px-2 py-0.5 rounded bg-slate-600 hover:bg-slate-700 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    All ({clusterDists.length})
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                                {clusterDists.map((d) => {
                                  const isDistSelected = (formData.selectedDistricts || []).includes(d.name);
                                  return (
                                    <label
                                      key={d.id || d.name}
                                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                                        isDistSelected
                                          ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-900 dark:text-teal-100 font-bold'
                                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <div className="flex items-center gap-1.5 truncate">
                                        <input
                                          type="checkbox"
                                          checked={isDistSelected}
                                          onChange={() => {
                                            setFormData((prev) => {
                                              const curr = prev.selectedDistricts || [];
                                              const nextDists = curr.includes(d.name)
                                                ? curr.filter((nm) => nm !== d.name)
                                                : [...curr, d.name];
                                              const nextClusters = prev.selectedClusterIds.includes(cid)
                                                ? prev.selectedClusterIds
                                                : [...prev.selectedClusterIds, cid];
                                              return { ...prev, selectedClusterIds: nextClusters, selectedDistricts: nextDists };
                                            });
                                          }}
                                          className="accent-teal-600"
                                        />
                                        <span className="truncate">{d.name}</span>
                                      </div>
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                                          d.area_type === 'urban'
                                            ? 'bg-indigo-100 text-indigo-800'
                                            : d.area_type === 'rural'
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-slate-100 text-slate-500'
                                        }`}
                                      >
                                        {d.area_type === 'urban' ? 'Urban' : d.area_type === 'rural' ? 'Rural' : 'Unmarked'}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* 3. SERVING WAREHOUSE (AUTO-LINKED REAL MASTER) */}
              <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <FaWarehouse className="text-emerald-600" /> 3. Serving Warehouse (Auto-Linked Real Master) *
                  </label>
                  <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200">
                    Auto-Linked
                  </span>
                </div>

                <div className="space-y-2">
                  {servingWarehousesDetailed.map(wh => (
                    <div
                      key={wh.id || wh.warehouse_code}
                      className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-start gap-3"
                    >
                      <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300 flex items-center justify-center font-bold shrink-0 mt-0.5">
                        <FaWarehouse className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {wh.warehouse_name || wh.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          📍 {wh.address || 'Certified Regional Warehouse Hub'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* COVERED DISTRICTS & PIN TERRITORY */}
              {coveredDistricts.length > 0 && (
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                    Covered Territory Districts for Selected Clusters:
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {coveredDistricts.map(dist => (
                      <span
                        key={dist}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600"
                      >
                        <FaMapPin className="text-rose-500 w-2.5 h-2.5" /> {dist}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* TARGET EPC AUDIENCE GROUPS & UPLOADED LEAD SOURCES */}
              <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
                {!isLeadMarketingPanel && (
                  <>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                        Target EPC Audience Groups (Deduplicated)
                      </label>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Active EPCs:{' '}
                        <strong className="text-indigo-600 dark:text-indigo-400">{audienceCalculation.epcCount.toLocaleString('en-IN')}</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      {[
                        { key: 'registered', title: 'Registered EPC', desc: 'Completed basic signup' },
                        { key: 'verified', title: 'Verified EPC', desc: 'GST & KYC approved' },
                        { key: 'buyer', title: 'Buyer EPC', desc: '1+ historical kit purchase' }
                      ].map(grp => (
                        <label
                          key={grp.key}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${formData.audienceGroups[grp.key]
                            ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30'
                            : 'border-slate-200 dark:border-slate-700'
                            }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">{grp.title}</span>
                            <input
                              type="checkbox"
                              checked={formData.audienceGroups[grp.key]}
                              onChange={(e) => setFormData({
                                ...formData,
                                audienceGroups: {
                                  ...formData.audienceGroups,
                                  [grp.key]: e.target.checked
                                }
                              })}
                              className="rounded-sm text-indigo-600"
                            />
                          </div>
                          <p className="text-[10px] text-slate-500">{grp.desc}</p>
                        </label>
                      ))}
                    </div>
                  </>
                )}

                {/* EPC Type Sub-Filter (from Settings -> EPC Types) */}
                {!isLeadMarketingPanel && epcTypesCatalogList.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                          Filter by EPC Type (Sub-Type)
                        </label>
                        <p className="text-[11px] text-slate-500">
                          Optional: Narrow down Registered / Verified / Buyer EPCs by their specific EPC Type.
                        </p>
                      </div>
                      {(formData.selectedEpcTypes || []).length > 0 && (
                        <button
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, selectedEpcTypes: [] }))}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer shrink-0"
                        >
                          All EPC Types
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {epcTypesCatalogList.map((et) => {
                        const etId = String(et._id || et.id);
                        const isSelected = (formData.selectedEpcTypes || []).includes(etId);
                        return (
                          <button
                            key={etId}
                            type="button"
                            onClick={() => handleToggleEpcType(etId)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-900/40 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                              }`}
                          >
                            <span>{et.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Consent & Uploaded / Website EPC Lead Source Inclusion */}
                {!isLeadMarketingPanel && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={formData.require_consent}
                            onChange={(e) => setFormData({ ...formData, require_consent: e.target.checked })}
                            className="rounded-sm text-indigo-600"
                          />
                          <span>Enforce explicit opt-in channel consent</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={formData.include_imported_leads}
                            onChange={(e) => setFormData({ ...formData, include_imported_leads: e.target.checked })}
                            className="rounded-sm text-indigo-600"
                          />
                          <span>Include CSV / Website EPC Leads</span>
                        </label>
                      </div>
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        Uploaded EPCs / Web Leads / Converted EPCs: {audienceCalculation.leadsCount.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/50 rounded-lg px-2.5 py-1.5">
                      All EPCs (Admin, BDE &amp; Website EPCs — registered, with or without GSTIN) are included automatically. From Lead Marketing, ONLY leads who submit GSTIN or sign up / log in from the EPC Portal are included here; normal non-EPC leads stay out.
                    </p>

                    {formData.include_imported_leads && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                              Select Lead / EPC Upload Origins to Include in Audience
                            </span>
                            <p className="text-[11px] text-slate-500">
                              Choose where uploaded leads or website EPC inquiries should be pulled from (from live database).
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setFormData((prev) => ({ ...prev, selectedLeadSources: [] }))}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all shrink-0 ${(formData.selectedLeadSources || []).length === 0
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                          >
                            All Sources Included
                          </button>
                        </div>

                        {leadSourcesList.length === 0 ? (
                          <p className="text-[11px] text-slate-400">
                            No uploaded CSV/Excel batches or website inquiry lead sources recorded yet. Upload EPC leads under Contact &amp; Audience Management.
                          </p>
                        ) : (() => {
                          const cleanSources = leadSourcesList.filter((src) => !/^\d+$/.test(String(src.label || src.value || '').trim()));
                          const numericSources = leadSourcesList.filter((src) => /^\d+$/.test(String(src.label || src.value || '').trim()));
                          const displayedSources = showNumericLeadSources ? leadSourcesList : cleanSources;
                          return (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                                {displayedSources.map((src) => {
                                  const isChecked = (formData.selectedLeadSources || []).includes(src.value);
                                  return (
                                    <label
                                      key={src.value}
                                      className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${isChecked
                                        ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                                        }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-800 dark:text-white truncate">{src.label}</div>
                                        <div className="text-[10px] text-slate-500">
                                          {Number(src.count || 0).toLocaleString('en-IN')} leads • {Number(src.email_count || 0).toLocaleString('en-IN')} email
                                        </div>
                                      </div>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => handleToggleLeadSource(src.value)}
                                        className="rounded-sm text-indigo-600 shrink-0"
                                      />
                                    </label>
                                  );
                                })}
                              </div>
                              {numericSources.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowNumericLeadSources((p) => !p)}
                                  className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                                >
                                  {showNumericLeadSources
                                    ? `Hide ${numericSources.length} Numeric Import Batch Codes`
                                    : `Show ${numericSources.length} Numeric Import Batch Codes (17, 18, 970...)`}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {/* Kit-wise & Custom Group Filter (shared with Lead Marketing & Bulk Upload) */}
                <div className={`${isLeadMarketingPanel ? '' : 'pt-2 border-t border-slate-100 dark:border-slate-700/60'} space-y-2`}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                        {isLeadMarketingPanel ? 'Filter by Uploaded Group / Segment(s)' : 'Filter by Kit-wise / Custom Group(s)'}
                      </label>
                      <p className="text-[11px] text-slate-500">
                        {isLeadMarketingPanel
                          ? 'Target only uploaded/manual leads belonging to the selected group(s).'
                          : 'Optional: Target EPCs / Uploaded Leads tagged with specific Kit or Custom Groups.'}
                      </p>
                    </div>
                    {(formData.selectedGroupNames || []).length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearGroupNames}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer shrink-0"
                      >
                        Clear Groups ({formData.selectedGroupNames.length})
                      </button>
                    )}
                  </div>
                  {groupsCatalogList.length === 0 ? (
                    <p className="text-[11px] text-slate-400">No groups created yet. Create groups during Bulk Upload or in Lead Marketing.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {groupsCatalogList.map((grp) => {
                        const isSelected = (formData.selectedGroupNames || []).includes(grp.name);
                        return (
                          <button
                            key={grp._id || grp.name}
                            type="button"
                            onClick={() => handleToggleGroupName(grp.name)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-900/40 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                              }`}
                          >
                            <span>{grp.name}</span>
                            {grp.group_type === 'kit' && (
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${isSelected ? 'bg-white/20 text-white' : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'}`}>
                                KIT
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Industry Preference Filter (DB Industries) */}
                {!isLeadMarketingPanel && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                        Filter by EPC Industry Interest (Buyer Preferences)
                      </label>
                      {!hasAnyEpcGroup ? (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                          Uploaded Leads Only Mode
                        </span>
                      ) : isOnlyRegistered ? (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                          Disabled for Registered-Only EPCs
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">
                          Live EPC audience filter
                        </span>
                      )}
                    </div>

                    {!hasAnyEpcGroup ? (
                      <div className="p-3 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs text-amber-800 dark:text-amber-300">
                        Targeting uploaded CSV / Website EPC lead sources only (all 3 EPC checkboxes unchecked).
                      </div>
                    ) : isOnlyRegistered ? (
                      <div className="p-3.5 bg-amber-50/90 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                        <FaInfoCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Industry filter is disabled for newly registered EPCs</p>
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5 leading-relaxed">
                            Eligible count: <strong>{audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')} contractors</strong>.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, industryPreference: 'ALL', selectedIndustryIds: [] })}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${(!formData.selectedIndustryIds?.length && (formData.industryPreference || 'ALL') === 'ALL')
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                              }`}
                          >
                            All Industries
                          </button>
                          {industriesList.map((ind) => {
                            const indId = String(ind._id);
                            const currentIds = formData.selectedIndustryIds || [];
                            const isSelected = currentIds.includes(indId) || formData.industryPreference === indId;
                            return (
                              <button
                                key={indId}
                                type="button"
                                onClick={() => {
                                  const next = currentIds.includes(indId)
                                    ? currentIds.filter((id) => id !== indId)
                                    : [...currentIds, indId];
                                  setFormData({
                                    ...formData,
                                    selectedIndustryIds: next,
                                    industryPreference: next.length === 1 ? next[0] : 'ALL',
                                  });
                                }}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isSelected
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                                  }`}
                              >
                                {ind.name}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                          <span className="font-bold text-slate-500">Preference Status:</span>
                          {[
                            { id: 'all', label: 'All EPCs' },
                            { id: 'submitted', label: 'Submitted' },
                            { id: 'pending', label: 'Pending / Skipped' },
                          ].map((ps) => (
                            <button
                              key={ps.id}
                              type="button"
                              onClick={() => setFormData({ ...formData, preferenceStatus: ps.id })}
                              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                                (formData.preferenceStatus || 'all') === ps.id
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {ps.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Location Basis & Purchase Activity Filters */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block mb-1">
                      Location Address Basis
                    </label>
                    <select
                      value={formData.locationBasis || 'registered'}
                      onChange={(e) => setFormData({ ...formData, locationBasis: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 font-semibold"
                    >
                      <option value="registered">Registered Office State / District</option>
                      <option value="delivery">Order Delivery Address (With Registered Fallback)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block mb-1">
                      Purchase Activity Window
                    </label>
                    <select
                      value={formData.inactivityWindow || 'all'}
                      onChange={(e) => setFormData({ ...formData, inactivityWindow: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 font-semibold"
                    >
                      <option value="all">All Purchase Histories</option>
                      <option value="never_purchased">Never Purchased Yet (0 Orders)</option>
                      <option value="active_buyer">Active Buyers (Ordered Within 90 Days)</option>
                      <option value="inactive_buyer">Inactive Buyers (No Order in 90+ Days)</option>
                    </select>
                  </div>
                </div>

                {/* Recipient Send Limit & Specific Email/Name Search Controls */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block mb-1">
                        Recipient Send Limit (Optional)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {['', '1', '2', '5', '10', '20', '50'].map((val) => (
                          <button
                            key={val || 'all'}
                            type="button"
                            onClick={() => setFormData((p) => ({ ...p, recipientLimit: val }))}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${String(formData.recipientLimit || '') === val
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                          >
                            {val ? val : 'All'}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="1"
                          placeholder="Custom"
                          value={formData.recipientLimit || ''}
                          onChange={(e) => setFormData((p) => ({ ...p, recipientLimit: e.target.value ? String(Math.max(1, parseInt(e.target.value, 10) || 1)) : '' }))}
                          className="w-20 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block mb-1">
                        Search / Pick by Phone, Email, Name or Group
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={formData.audienceSearch || ''}
                          onChange={(e) => setFormData((p) => ({ ...p, audienceSearch: e.target.value }))}
                          placeholder="Type name, email, or 10-digit phone..."
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        />
                        {(() => {
                          const rawQ = String(formData.audienceSearch || '').trim();
                          const digits10 = rawQ.replace(/\D/g, '').slice(-10);
                          const isEmailQ = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawQ);
                          const isPhoneQ = !isEmailQ && digits10.length === 10;
                          if (!isEmailQ && !isPhoneQ) return null;
                          const addVal = isEmailQ ? rawQ.toLowerCase() : digits10;
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                setFormData((p) => ({
                                  ...p,
                                  selectedRecipientEmails: (p.selectedRecipientEmails || []).includes(addVal)
                                    ? p.selectedRecipientEmails
                                    : [...(p.selectedRecipientEmails || []), addVal]
                                }))
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
                            >
                              + Select {isPhoneQ ? 'Phone' : 'Email'}
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {Array.isArray(formData.selectedRecipientEmails) && formData.selectedRecipientEmails.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                        Selected ({formData.selectedRecipientEmails.length}):
                      </span>
                      {formData.selectedRecipientEmails.map((em) => (
                        <span
                          key={em}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold"
                        >
                          {em}
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((p) => ({
                                ...p,
                                selectedRecipientEmails: (p.selectedRecipientEmails || []).filter((x) => x !== em)
                              }))
                            }
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => setFormData((p) => ({ ...p, selectedRecipientEmails: [] }))}
                        className="text-[10px] font-bold text-rose-600 hover:underline ml-auto cursor-pointer"
                      >
                        Clear Selection
                      </button>
                    </div>
                  )}
                </div>

                {/* Live Audience Resolution Summary from MongoDB */}
                <div className="p-4 rounded-xl bg-slate-900 text-white space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                        Live MongoDB Eligible Audience Count
                      </span>
                      <p className="text-xl font-black text-white">
                        {previewLoading ? 'Calculating...' : audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')}{' '}
                        <span className="text-xs font-normal text-slate-300">Target Recipients</span>
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Excluded: {audiencePreview?.total_excluded ?? 0} • Unsubscribed skipped: {audiencePreview?.unsubscribed_skipped ?? 0} • Consent skipped: {audiencePreview?.consent_skipped ?? 0}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-500/25 border border-indigo-400/40 text-[11px] font-bold text-indigo-200">
                          Registered: {(audiencePreview?.tier_breakdown?.registered_epc ?? 0).toLocaleString('en-IN')}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/25 border border-emerald-400/40 text-[11px] font-bold text-emerald-200">
                          Verified: {(audiencePreview?.tier_breakdown?.verified_epc ?? 0).toLocaleString('en-IN')}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-cyan-500/25 border border-cyan-400/40 text-[11px] font-bold text-cyan-200">
                          Buyer: {(audiencePreview?.tier_breakdown?.buyer_epc ?? 0).toLocaleString('en-IN')}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/25 border border-amber-400/40 text-[11px] font-bold text-amber-200">
                          Uploaded / Web Leads: {audienceCalculation.leadsCount.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    <div className="text-left sm:text-right text-[11px]">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                        Database Breakdown
                      </span>
                      <p className="font-bold text-emerald-400">
                        {audiencePreview?.consent_breakdown?.email_consented ?? 0} Email • {audiencePreview?.consent_breakdown?.whatsapp_consented ?? 0} WhatsApp
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {formData.selectedStates.length || 'All'} States • {formData.selectedClusterIds.length || 'All'} Clusters • Leads: {audiencePreview?.source_breakdown?.leads_and_imports ?? 0}
                      </p>
                    </div>
                  </div>

                  {/* Live Matching EPCs Preview Table */}
                  <div className="rounded-lg bg-slate-800/80 border border-slate-700 overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-slate-200">
                        Live Matching EPCs &amp; Leads Preview (Showing {(audiencePreview?.sample_preview || []).length.toLocaleString('en-IN')} of {audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')})
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {[
                            { id: 'all', label: 'All Tiers' },
                            { id: 'experienced', label: 'Verified: Experienced (>1 Yr)' },
                            { id: 'new', label: 'Verified: New (<1 Yr)' }
                          ].map((ef) => (
                            <button
                              key={ef.id}
                              type="button"
                              onClick={() => {
                                setAudienceVerifiedExpFilter(ef.id);
                                setFormData((prev) => ({
                                  ...prev,
                                  verifiedExperience: ef.id,
                                  ...(ef.id !== 'all' ? { audienceGroups: { ...prev.audienceGroups, verified: true } } : {})
                                }));
                              }}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                (formData.verifiedExperience || audienceVerifiedExpFilter) === ef.id
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                              }`}
                            >
                              {ef.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {[
                            { id: 'all', label: 'All' },
                            { id: 'whatsapp', label: 'Has Phone (WA)' },
                            { id: 'email', label: 'Has Email' },
                            { id: 'both', label: 'Both' }
                          ].map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setAudienceChannelFilter(f.id)}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                audienceChannelFilter === f.id
                                  ? 'bg-emerald-500 text-slate-950'
                                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {previewLoading ? (
                      <div className="p-3 text-center text-[11px] text-slate-400">Querying live MongoDB audience...</div>
                    ) : (audiencePreview?.sample_preview || []).length === 0 ? (
                      <div className="p-3 text-center text-[11px] text-amber-300">
                        No EPCs or leads matched the current filter combination.
                      </div>
                    ) : (
                      <div className="max-h-52 overflow-y-auto">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-900/70 text-slate-400 uppercase text-[10px] sticky top-0">
                            <tr>
                              <th className="py-1.5 px-2.5">Select</th>
                              <th className="py-1.5 px-2.5">#</th>
                              <th className="py-1.5 px-2.5">Name</th>
                              <th className="py-1.5 px-2.5">Email</th>
                              <th className="py-1.5 px-2.5">Phone</th>
                              <th className="py-1.5 px-2.5">Channel</th>
                              <th className="py-1.5 px-2.5">Tier</th>
                              <th className="py-1.5 px-2.5">State / District</th>
                              <th className="py-1.5 px-2.5">Source</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-700/70 text-slate-200">
                            {(audiencePreview?.sample_preview || [])
                              .filter((rec) => {
                                if (audienceVerifiedExpFilter !== 'all' && rec.verified_experience !== audienceVerifiedExpFilter) {
                                  return false;
                                }
                                const hasE = Boolean(rec.email && String(rec.email).includes('@'));
                                const hasP = String(rec.phone || '').replace(/\D/g, '').length >= 10;
                                if (audienceChannelFilter === 'whatsapp') return hasP;
                                if (audienceChannelFilter === 'email') return hasE;
                                if (audienceChannelFilter === 'both') return hasE && hasP;
                                return true;
                              })
                              .map((rec, idx) => {
                              const recEmail = String(rec.email || '').trim().toLowerCase();
                              const recPhone10 = String(rec.phone || '').replace(/\D/g, '').slice(-10);
                              const recKey = recEmail || (recPhone10.length === 10 ? recPhone10 : '');
                              const hasE = Boolean(recEmail && recEmail.includes('@'));
                              const hasP = recPhone10.length === 10;
                              const isPicked = recKey && (formData.selectedRecipientEmails || []).includes(recKey);
                              return (
                                <tr key={`${rec.epc_id || rec.lead_id || rec.segment_contact_id || recKey || idx}`} className="hover:bg-slate-700/40">
                                  <td className="py-1.5 px-2.5">
                                    {recKey ? (
                                      <input
                                        type="checkbox"
                                        checked={Boolean(isPicked)}
                                        onChange={() =>
                                          setFormData((p) => {
                                            const curr = p.selectedRecipientEmails || [];
                                            return {
                                              ...p,
                                              selectedRecipientEmails: curr.includes(recKey)
                                                ? curr.filter((e) => e !== recKey)
                                                : [...curr, recKey]
                                            };
                                          })
                                        }
                                        className="rounded cursor-pointer"
                                      />
                                    ) : '—'}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-slate-400">{idx + 1}</td>
                                  <td className="py-1.5 px-2.5 font-semibold truncate max-w-[140px]">{rec.name || 'Solar Partner'}</td>
                                  <td className="py-1.5 px-2.5 font-mono text-[10px] truncate max-w-[150px]">{rec.email || '—'}</td>
                                  <td className="py-1.5 px-2.5 font-mono text-[10px]">{rec.phone || '—'}</td>
                                  <td className="py-1.5 px-2.5">
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                      hasE && hasP
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : hasP
                                          ? 'bg-cyan-500/20 text-cyan-300'
                                          : 'bg-blue-500/20 text-blue-300'
                                    }`}>
                                      {hasE && hasP ? 'Email + WA' : hasP ? 'WA Only' : 'Email Only'}
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-2.5">
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 text-[10px] font-semibold">
                                      {rec.epc_tier || (rec.is_buyer ? 'Buyer EPC' : rec.is_verified ? 'Verified EPC' : 'Registered EPC')}
                                    </span>
                                    {rec.verified_experience && (
                                      <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                        rec.verified_experience === 'experienced'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : 'bg-amber-500/20 text-amber-300'
                                      }`}>
                                        {rec.verified_experience === 'experienced' ? 'Exp (>1Yr)' : 'New (<1Yr)'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2.5 truncate max-w-[130px]">
                                    {[rec.district_name, rec.state_name].filter(Boolean).join(', ') || '—'}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-slate-300 text-[10px] truncate max-w-[140px]" title={rec.custom_fields?.upload_source || rec.source_type || 'epc_account'}>
                                    {rec.custom_fields?.upload_source || rec.source_type || 'epc_account'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Admin-Controlled Campaign Purpose, Dependent Modules & CTA Action */}
      {currentStep === 3 && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-700/60 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FaGift className="text-indigo-600" /> 3. Campaign Purpose, CTA Action & Dynamic Modules
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Purposes, CTAs, target links, and Step-3 dependent widgets are controlled centrally from Admin Panel Marketing Settings.
              </p>
            </div>
            <a
              href="/admin-panel/settings/marketing-purposes"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-100 shrink-0"
            >
              <FaCog className="w-3.5 h-3.5" /> Manage Purposes &amp; Step-3 in Admin
            </a>
          </div>

          {formData.isMultiStepAutomation && (
            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {Array.from({ length: formData.automationStepCount || 2 }, (_, idx) => idx + 1).map((stepNum) => (
                    <button
                      key={stepNum}
                      type="button"
                      onClick={() => switchPipelineStep(stepNum)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                        (formData.activePipelineStep || 1) === stepNum
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Pipeline Step {stepNum} {stepNum === 1 ? '(Initial)' : ''}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-300">Goal Event:</span>
                  <select
                    value={formData.goalEvent || 'none'}
                    onChange={(e) => setFormData((prev) => ({ ...prev, goalEvent: e.target.value }))}
                    className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="none">None (Standard Purchase Stop)</option>
                    <option value="epc_signup">EPC Signup Completed</option>
                    <option value="store_visit">Store Visited</option>
                    <option value="add_to_cart">Added Kit to Cart</option>
                    <option value="order_completed">Order Completed</option>
                    <option value="form_submitted">Lead Form Submitted</option>
                    <option value="cta_clicked">Any CTA Clicked</option>
                  </select>
                </div>
              </div>

              {(formData.activePipelineStep || 1) >= 2 && (() => {
                const idx = (formData.activePipelineStep || 2) - 2;
                const stepObj = formData.automationSteps?.[idx] || {};
                const updateStep = (patch) => {
                  const updated = [...(formData.automationSteps || [])];
                  updated[idx] = { ...stepObj, step_order: idx + 2, ...patch };
                  setFormData((prev) => ({ ...prev, automationSteps: updated }));
                };
                const delayUnit = stepObj.delay_unit || 'minutes';
                const delayValue = stepObj.delay_value ?? (
                  delayUnit === 'days'
                    ? Math.round((stepObj.delay_minutes ?? 60) / 1440)
                    : delayUnit === 'hours'
                    ? Math.round((stepObj.delay_minutes ?? 60) / 60)
                    : (stepObj.delay_minutes ?? 60)
                );
                const computeDelayMinutes = (val, unit) => {
                  const num = Math.max(0, Number(val || 0));
                  if (unit === 'days') return num * 1440;
                  if (unit === 'hours') return num * 60;
                  return num;
                };
                const timeMode = stepObj.trigger_time_mode || 'any';
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-emerald-200 dark:border-emerald-800/50 text-xs">
                    <div>
                      <label className="block font-bold mb-1 uppercase text-[10px]">Trigger Condition</label>
                      <select
                        value={stepObj.required_previous_step_event || 'cta_clicked'}
                        onChange={(e) => updateStep({ required_previous_step_event: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      >
                        <option value="cta_clicked">After: CTA Clicked</option>
                        <option value="store_visit">After: Store Visit</option>
                        <option value="add_to_cart">After: Add to Cart</option>
                        <option value="epc_signup">After: EPC Signup</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1 uppercase text-[10px]">Step Channel</label>
                      <select
                        value={stepObj.channel || 'email'}
                        onChange={(e) => updateStep({ channel: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      >
                        <option value="email">Email</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="both">Both (Email + WhatsApp)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1 uppercase text-[10px]">Delay Timer (Min / Hrs / Days)</label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min="0"
                          value={delayValue}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value || 0));
                            updateStep({
                              delay_value: val,
                              delay_unit: delayUnit,
                              delay_minutes: computeDelayMinutes(val, delayUnit)
                            });
                          }}
                          className="w-20 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                        <select
                          value={delayUnit}
                          onChange={(e) => {
                            const nextUnit = e.target.value;
                            updateStep({
                              delay_value: delayValue,
                              delay_unit: nextUnit,
                              delay_minutes: computeDelayMinutes(delayValue, nextUnit)
                            });
                          }}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        >
                          <option value="minutes">Minutes</option>
                          <option value="hours">Hours</option>
                          <option value="days">Days</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold mb-1 uppercase text-[10px]">Day / Night / Time Trigger (IST)</label>
                      <div className="flex gap-1.5">
                        <select
                          value={timeMode}
                          onChange={(e) => {
                            const nextMode = e.target.value;
                            const defaultTime = nextMode === 'day' ? '10:00' : nextMode === 'night' ? '20:30' : (stepObj.trigger_time_hhmm || '10:00');
                            updateStep({ trigger_time_mode: nextMode, trigger_time_hhmm: defaultTime });
                          }}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        >
                          <option value="any">Anytime (After Delay)</option>
                          <option value="day">Day Time (10:00 AM)</option>
                          <option value="night">Night Time (08:30 PM)</option>
                          <option value="specific_time">Specific Time</option>
                        </select>
                        {timeMode !== 'any' && (
                          <input
                            type="time"
                            value={stepObj.trigger_time_hhmm || (timeMode === 'night' ? '20:30' : '10:00')}
                            onChange={(e) => updateStep({ trigger_time_hhmm: e.target.value })}
                            className="w-26 px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                Campaign Purpose / Objective *
              </label>
              <select
                value={formData.objective}
                onChange={(e) => handleObjectiveChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500 cursor-pointer"
              >
                {epcPurposes.length === 0 && (
                  <option value="">No EPC purposes loaded — check Admin Settings</option>
                )}
                {(formData.activePipelineStep || 1) >= 2 && (
                  <option value="">-- Select Purpose for Step {formData.activePipelineStep} --</option>
                )}
                {epcPurposes.map((obj) => (
                  <option key={obj.purpose_id} value={obj.purpose_id}>
                    {obj.label} {obj.description ? `— ${obj.description}` : ''}
                  </option>
                ))}
              </select>
              {activePurposeConfig?.description && (
                <p className="text-[11px] text-slate-500 mt-1">{activePurposeConfig.description}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                Template Sub-Heading / Theme *
              </label>
              {(() => {
                const subOptions = Array.from(
                  new Map(
                    [...(activePurposeConfig?.sub_headings || []), ...subHeadingCatalog]
                      .filter((s) => s?.label)
                      .map((s) => [s.label, s])
                  ).values()
                );
                return (
                  <select
                    value={formData.subHeading}
                    onChange={(e) => handleSubHeadingChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500 cursor-pointer"
                  >
                    {subOptions.length === 0 && <option value="">Default Theme</option>}
                    {subOptions.map((sh) => (
                      <option key={sh.label} value={sh.label}>
                        {sh.label}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                Call to Action (CTA Action Button) *
              </label>
              {(() => {
                const configuredBtns = Array.isArray(activePurposeConfig?.cta_buttons) ? activePurposeConfig.cta_buttons : [];
                const matchedBtn = configuredBtns.find((b) => b.label === formData.ctaText);
                return (
                  <div className="space-y-1.5">
                    <select
                      value={matchedBtn ? matchedBtn.label : '__CUSTOM_CTA__'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__CUSTOM_CTA__') return;
                        const btn = configuredBtns.find((b) => b.label === val);
                        const nextUrl = btn?.target_url || formData.destinationUrl;
                        setFormData((prev) => ({
                          ...prev,
                          ctaText: val,
                          destinationUrl: nextUrl,
                          customCreative: {
                            ...(prev.customCreative || {}),
                            primaryCtaText: val,
                            destinationUrl: nextUrl
                          }
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-sm font-semibold focus:outline-hidden focus:border-indigo-500 cursor-pointer"
                    >
                      {configuredBtns.map((btn) => (
                        <option key={btn.button_key || btn.label} value={btn.label}>
                          {btn.label} ({btn.button_type || 'primary'})
                        </option>
                      ))}
                      <option value="__CUSTOM_CTA__">Custom CTA Text (edit below)</option>
                    </select>
                    <input
                      type="text"
                      value={formData.ctaText}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          ctaText: e.target.value,
                          customCreative: { ...(prev.customCreative || {}), primaryCtaText: e.target.value }
                        }))
                      }
                      placeholder="CTA button label..."
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    />
                  </div>
                );
              })()}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
              Destination Opening URL (When CTA Button Is Clicked)
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <select
                value={(() => {
                  try {
                    const u = new URL(formData.destinationUrl || '');
                    const clean = `${u.origin}${u.pathname}`;
                    return findPlatformLinkMeta(clean, platformLinks)?.url || findPlatformLinkMeta(formData.destinationUrl, platformLinks)?.url || '__CUSTOM__';
                  } catch {
                    return '__CUSTOM__';
                  }
                })()}
                onChange={(e) => {
                  if (e.target.value !== '__CUSTOM__') {
                    setFormData((prev) => ({
                      ...prev,
                      destinationUrl: e.target.value,
                      customCreative: {
                        ...(prev.customCreative || {}),
                        destinationUrl: e.target.value
                      }
                    }));
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-xs font-semibold cursor-pointer"
              >
                {groupPlatformLinks(platformLinks).map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.items.map((item) => (
                      <option key={item.url} value={item.url}>
                        {item.label} — {item.url}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="__CUSTOM__">Custom Opening URL (edit below)</option>
              </select>
              <div className="relative">
                <input
                  type="text"
                  value={formData.destinationUrl}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      destinationUrl: e.target.value,
                      customCreative: { ...(prev.customCreative || {}), destinationUrl: e.target.value }
                    }))
                  }
                  placeholder="https://..."
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-900 dark:text-white text-xs font-mono focus:outline-hidden focus:border-indigo-500"
                />
                {formData.destinationUrl && (
                  <a
                    href={formData.destinationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="absolute right-3 top-3 text-slate-400 hover:text-indigo-600"
                  >
                    <FaExternalLinkAlt className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            {Array.isArray(activePurposeConfig?.cta_buttons) && activePurposeConfig.cta_buttons.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Configured CTA Presets:</span>
                {activePurposeConfig.cta_buttons.map((btn) => {
                  const active = formData.ctaText === btn.label && formData.destinationUrl === btn.target_url;
                  return (
                    <button
                      key={btn.button_key || btn.label}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          ctaText: btn.label,
                          destinationUrl: btn.target_url || prev.destinationUrl,
                          customCreative: {
                            ...(prev.customCreative || {}),
                            primaryCtaText: btn.label,
                            destinationUrl: btn.target_url || prev.destinationUrl
                          }
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick Toggle: Include "Fill Form" Lead Capture Button (Website Bulk/EPC or Franchise Form) */}
            {(() => {
              const isFranchiseContext =
                formData.objective === 'store_visits' ||
                /franchise/i.test(String(formData.subHeading || ''));
              const fillFormUrl = isFranchiseContext
                ? 'https://franchise.solarkits.in/#partner-consultation'
                : 'https://store.solarkits.in/#bulk-inquiry';
              const isFillFormBtn = (b) =>
                b.button_key === 'fill_epc_lead_form' ||
                String(b.target_url || '').includes('#bulk-inquiry') ||
                String(b.target_url || '').includes('#partner-consultation') ||
                String(b.target_url || '').includes('/epc-lead-form');
              const hasFillFormBtn = (formData.ctaButtons || []).some(isFillFormBtn);
              return (
                <div className="mt-3 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <span>Include &quot;Fill Form&quot; Lead Capture Button in Template</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold uppercase">Live Lead Attribution</span>
                    </div>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                      {isFranchiseContext
                        ? 'Franchise prospects clicking "Fill Form" open the Partner Consultation Form on franchise.solarkits.in directly.'
                        : 'EPCs clicking "Fill Form" open the Bulk Order & EPC Inquiry Form on store.solarkits.in directly; submitted leads follow the Admin BDE flow & report back to this campaign.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => {
                        const existing = Array.isArray(prev.ctaButtons) ? prev.ctaButtons : [];
                        const already = existing.some(isFillFormBtn);
                        const nextButtons = already
                          ? existing.filter((b) => !isFillFormBtn(b))
                          : [
                            ...existing,
                            {
                              button_key: 'fill_epc_lead_form',
                              label: isFranchiseContext ? 'Fill Franchise Lead Form' : 'Fill Form',
                              button_type: 'primary',
                              target_url: fillFormUrl,
                              link_source: 'website_form',
                              open_in_new_tab: true,
                              is_default: false
                            }
                          ];
                        return {
                          ...prev,
                          ctaButtons: nextButtons,
                          ...(already ? {} : { ctaText: isFranchiseContext ? 'Fill Franchise Lead Form' : 'Fill Form', destinationUrl: fillFormUrl }),
                          customCreative: {
                            ...(prev.customCreative || {}),
                            ctaButtons: nextButtons,
                            ...(already ? {} : { primaryCtaText: isFranchiseContext ? 'Fill Franchise Lead Form' : 'Fill Form', destinationUrl: fillFormUrl })
                          }
                        };
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 cursor-pointer transition-all ${hasFillFormBtn
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100'
                      }`}
                  >
                    {hasFillFormBtn ? '✓ "Fill Form" Added' : '+ Add "Fill Form" Button'}
                  </button>
                </div>
              );
            })()}
          </div>

          {(formData.activePipelineStep || 1) >= 2 && !formData.objective ? (
            <div className="p-6 rounded-2xl border border-dashed border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-900/10 text-center text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              Select a <strong>Campaign Purpose / Objective</strong> above for <strong>Pipeline Step {formData.activePipelineStep}</strong> to configure its Sub-Heading, CTA, Kits, Coupons &amp; Dynamic Modules.
            </div>
          ) : (
          <DynamicStep3PurposeRenderer
            purposeConfig={activePurposeConfig}
            kits={dynamicAreaKits}
            tenderKits={govtTenderFilteredKits}
            coupons={couponsList}
            warehouses={servingWarehousesDetailed}
            platformLinks={platformLinks}
            selectedStates={formData.selectedStates}
            selectedClusterIds={(clustersList || [])
              .filter((c) => formData.selectedClusterIds.includes(c.cluster_code) || formData.selectedClusterIds.includes(c.id) || formData.selectedClusterIds.includes(String(c._id)))
              .map((c) => String(c._id || c.id))}
            servingWarehouses={formData.servingWarehouses}
            selectedKitIds={formData.selectedKitIds}
            onToggleKit={handleToggleKit}
            kitMoqs={formData.kitMoqs}
            onChangeKitMoq={(kitId, val) =>
              setFormData((prev) => {
                const updatedKitMoqs = { ...prev.kitMoqs, [kitId]: val };
                const lowest =
                  selectedKitObjects.length > 0
                    ? Math.min(...selectedKitObjects.map((k) => (k.id === kitId ? val : (updatedKitMoqs[k.id] ?? k.moq ?? 1))))
                    : val;
                return { ...prev, kitMoqs: updatedKitMoqs, minOrderQty: lowest };
              })
            }
            selectedKitObjects={selectedKitObjects}
            isMoqInvalid={isMoqInvalid}
            minimumRequiredMoq={minimumRequiredMoq}
            onAutoFixAllMoqs={handleAutoFixAllMoqs}
            couponOfferId={formData.coupon_offer_id}
            couponCode={formData.couponCode}
            discountType={formData.discountType}
            discountValue={formData.discountValue}
            minOrderQty={formData.minOrderQty}
            couponExpiry={formData.couponExpiry}
            singleUsePerEpc={formData.singleUsePerEpc}
            deactivateOnCampaignEnd={formData.deactivateOnCampaignEnd}
            onUpdateCouponFields={(patch) =>
              setFormData((prev) => {
                const { productsApplicable, ...rest } = patch || {};
                const next = { ...prev, ...rest };
                let targetKitIds = prev.selectedKitIds || [];
                if (Array.isArray(productsApplicable) && productsApplicable.length > 0) {
                  const availableIds = new Set((dynamicAreaKits || []).map((k) => String(k.id || k._id)));
                  const matchedIds = productsApplicable.filter((id) => availableIds.has(String(id)));
                  if (matchedIds.length > 0) {
                    next.selectedKitIds = matchedIds;
                    targetKitIds = matchedIds;
                  }
                }
                if (rest.coupon_offer_id) {
                  const targetKits = (dynamicAreaKits || []).filter((k) => targetKitIds.includes(String(k.id || k._id)));
                  const maxStoreMoq = targetKits.length > 0
                    ? Math.max(...targetKits.map((k) => Number(k.moq || 1)))
                    : 1;
                  const effectiveMoq = Math.max(Number(rest.minOrderQty || 1), maxStoreMoq);
                  next.minOrderQty = effectiveMoq;
                  const updatedMoqs = { ...(prev.kitMoqs || {}) };
                  targetKits.forEach((kitObj) => {
                    const kid = String(kitObj.id || kitObj._id);
                    updatedMoqs[kid] = Math.max(effectiveMoq, Number(kitObj?.moq || 1));
                  });
                  next.kitMoqs = updatedMoqs;
                }
                return next;
              })
            }
            step3Payload={formData.step3Payload}
            onUpdateStep3Field={(key, val) =>
              setFormData((prev) => ({
                ...prev,
                step3Payload: { ...(prev.step3Payload || {}), [key]: val }
              }))
            }
            mode="epc"
          />
          )}

        </div>
      )}

      {/* STEP 4: Creative & Message Template Studio (WhatsApp & Email) */}
      {currentStep === 4 && (() => {
        const activeStepObj =
          formData.isMultiStepAutomation && (formData.activePipelineStep || 1) >= 2
            ? formData.automationSteps?.[(formData.activePipelineStep || 2) - 2] || {}
            : null;
        const activeStepChannel = activeStepObj
          ? String(activeStepObj.channel || 'email').toUpperCase()
          : formData.channel;
        return (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FaCogs className="text-indigo-600" /> 4. Creative & Message Template Studio
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Choose Meta-approved WhatsApp message templates and responsive HTML email designs, or design custom dynamic creatives.
              </p>
            </div>

            {/* If active step channel is BOTH, allow switching between WhatsApp and Email studios */}
            {activeStepChannel === 'BOTH' && (
              <div className="flex bg-slate-100 dark:bg-slate-700/60 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCreativeChannelTab('WHATSAPP')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${creativeChannelTab === 'WHATSAPP'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                >
                  <FaWhatsapp className="w-3.5 h-3.5" /> WhatsApp Studio
                </button>
                <button
                  type="button"
                  onClick={() => setCreativeChannelTab('EMAIL')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${creativeChannelTab === 'EMAIL'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                >
                  <FaEnvelope className="w-3.5 h-3.5" /> Email Studio
                </button>
              </div>
            )}
          </div>

          {/* MongoDB Saved Templates & Subject Quick Binding */}
          {formData.isMultiStepAutomation && (
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {Array.from({ length: formData.automationStepCount || 2 }, (_, idx) => idx + 1).map((stepNum) => (
                    <button
                      key={stepNum}
                      type="button"
                      onClick={() => switchPipelineStep(stepNum)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                        (formData.activePipelineStep || 1) === stepNum
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Step {stepNum} Template {stepNum === 1 ? '(Initial)' : ''}
                    </button>
                  ))}
                </div>
                {(formData.activePipelineStep || 1) >= 2 && (() => {
                  const st = formData.automationSteps?.[(formData.activePipelineStep || 2) - 2] || {};
                  const delayLabel = `${st.delay_value ?? st.delay_minutes ?? 60} ${st.delay_unit || 'min'}`;
                  const timeLabel = st.trigger_time_mode && st.trigger_time_mode !== 'any'
                    ? ` @ ${st.trigger_time_mode === 'night' ? 'Night' : st.trigger_time_mode === 'day' ? 'Day' : 'Time'} (${st.trigger_time_hhmm || '10:00'})`
                    : '';
                  return (
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      Editing Step {formData.activePipelineStep} (Trigger: {st.required_previous_step_event || 'cta_clicked'} | Channel: {(st.channel || 'email').toUpperCase()} | Delay: {delayLabel}{timeLabel})
                    </span>
                  );
                })()}
              </div>
            </div>
          )}
          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700/60">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px]">
                  Purpose: {purposeConfigs.find((p) => p.purpose_id === formData.objective)?.label || formData.objective}
                </span>
                {formData.subHeading && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold text-[10px]">
                    Sub-Heading: {formData.subHeading}
                  </span>
                )}
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAllPurposeTemplates}
                  onChange={(e) => setShowAllPurposeTemplates(e.target.checked)}
                  className="accent-indigo-600"
                />
                Show templates from all purposes ({dbTemplates.length})
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(activeStepChannel === 'EMAIL' || activeStepChannel === 'BOTH') && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email Subject Line *</label>
                    <input
                      type="text"
                      value={formData.emailSubject}
                      onChange={(e) => setFormData({ ...formData, emailSubject: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
                      placeholder="Subject line..."
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-400">
                        Saved DB Email Template ({showAllPurposeTemplates ? 'All Purposes' : 'Filtered by Purpose'})
                      </label>
                      <select
                        value={emailLangFilter}
                        onChange={(e) => setEmailLangFilter(e.target.value)}
                        className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        title="Filter Email templates by language"
                      >
                        <option value="">All Languages</option>
                        <option value="en_US">English (en_US)</option>
                        <option value="hi">Hindi (hi)</option>
                        <option value="gu">Gujarati (gu)</option>
                        <option value="mr">Marathi (mr)</option>
                        <option value="te">Telugu (te)</option>
                      </select>
                    </div>
                    <select
                      value={formData.selectedEmailTemplateId}
                      onChange={(e) => {
                        const sel = dbTemplates.find((t) => String(t._id) === e.target.value);
                        if (!sel) {
                          setFormData((p) => ({
                            ...p,
                            selectedEmailTemplateId: '',
                            templateMode: 'custom'
                          }));
                          return;
                        }
                        const savedBlocks = sel.blocks_json || {};
                        const hydratedCreative = savedBlocks.customCreative
                          ? { ...DEFAULT_EXECUTIVE_CREATIVE, ...savedBlocks.customCreative }
                          : null;
                        setFormData((p) => ({
                          ...p,
                          selectedEmailTemplateId: e.target.value,
                          subHeading: sel.sub_heading || savedBlocks.sub_heading || p.subHeading,
                          emailSubject: sel.subject || savedBlocks.emailSubject || p.emailSubject,
                          emailPreviewText: sel.preview_text || savedBlocks.emailPreviewText || p.emailPreviewText,
                          ctaText: savedBlocks.ctaText || hydratedCreative?.primaryCtaText || p.ctaText,
                          destinationUrl: savedBlocks.destinationUrl || hydratedCreative?.destinationUrl || p.destinationUrl,
                          templateMode: 'preset',
                          ...(hydratedCreative ? { customCreative: { ...hydratedCreative, whatsapp: p.customCreative?.whatsapp } } : {}),
                          ...(!p.dynamicDataConfig?.user_configured && sel.dynamic_data_config?.enabled
                            ? {
                                dynamicDataConfig: {
                                  ...DEFAULT_DYNAMIC_DATA_CONFIG,
                                  source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
                                  ...sel.dynamic_data_config
                                }
                              }
                            : {})
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
                    >
                      <option value="">-- Use Custom Email Studio Design Below --</option>
                      {dbTemplates
                        .filter((t) => {
                          const okChan = t.channel === 'email';
                          const okPurp = showAllPurposeTemplates || !t.purpose || t.purpose === formData.objective;
                          const okLang = !emailLangFilter || (t.language || 'en_US') === emailLangFilter || (emailLangFilter === 'en_US' && t.language === 'en');
                          return okChan && okPurp && okLang;
                        })
                        .map((t) => (
                          <option key={t._id} value={String(t._id)}>
                            {t.name}{t.sub_heading ? ` — [${t.sub_heading}]` : ''}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}
              {(activeStepChannel === 'WHATSAPP' || activeStepChannel === 'BOTH') && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Saved DB WhatsApp Template ({showAllPurposeTemplates ? 'All Purposes' : 'Filtered by Purpose'})
                  </label>
                  <select
                    value={formData.selectedWhatsAppTemplateId}
                    onChange={(e) => {
                      const sel = dbTemplates.find((t) => String(t._id) === e.target.value);
                      if (!sel) {
                        setFormData((p) => ({ ...p, selectedWhatsAppTemplateId: '', templateMode: 'custom' }));
                        return;
                      }
                      const waHydrated = {
                        body: sel.body_text || '',
                        mediaType: sel.header_type === 'IMAGE' ? 'image' : sel.header_type === 'DOCUMENT' ? 'document' : 'none',
                        mediaDetails: sel.header_media_url ? { url: sel.header_media_url, name: sel.name } : null,
                        footerText: sel.footer_text || '',
                        buttons: Array.isArray(sel.buttons)
                          ? sel.buttons.map((b, i) => ({
                            id: `btn_${i}`,
                            type: b.type === 'PHONE_NUMBER' ? 'call' : b.type === 'QUICK_REPLY' ? 'quick_reply' : 'url',
                            text: b.text,
                            url: b.url,
                            phone: b.phone_number
                          }))
                          : []
                      };
                      setFormData((p) => ({
                        ...p,
                        selectedWhatsAppTemplateId: e.target.value,
                        subHeading: sel.sub_heading || p.subHeading,
                        templateMode: 'preset',
                        customCreative: {
                          ...(p.customCreative || {}),
                          whatsapp: waHydrated
                        },
                        ...(!p.dynamicDataConfig?.user_configured && sel.dynamic_data_config?.enabled
                          ? {
                              dynamicDataConfig: {
                                ...DEFAULT_DYNAMIC_DATA_CONFIG,
                                source_panel: isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing',
                                ...sel.dynamic_data_config
                              }
                            }
                          : {})
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer"
                  >
                    <option value="">-- Use Custom WhatsApp Studio Message Below --</option>
                    {dbTemplates
                      .filter((t) => t.channel === 'whatsapp' && t.wa_status === 'APPROVED' && t.meta_template_id && (showAllPurposeTemplates || !t.purpose || t.purpose === formData.objective))
                      .map((t) => (
                        <option key={t._id} value={String(t._id)}>
                          {t.name} ({t.language || 'en_US'}){t.sub_heading ? ` — [${t.sub_heading}]` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Optional Dynamic Group Title & Uploaded Columns Configurator */}
          <DynamicGroupDataPanel
            panelMode={isLeadMarketingPanel ? 'lead_marketing' : 'epc_marketing'}
            channel={String(activeStepChannel || 'BOTH').toLowerCase()}
            value={formData.dynamicDataConfig}
            onChange={(nextCfg) => setFormData((p) => ({ ...p, dynamicDataConfig: nextCfg }))}
            selectedGroupIds={resolvedTargeting.group_ids || []}
            selectedGroupNames={resolvedTargeting.group_names || []}
            selectedSegmentIds={formData.selectedSegmentIds || []}
            waTemplateBody={formData.customCreative?.whatsapp?.body || ''}
            onApplyTitle={(titleText) => setFormData((p) => ({
              ...p,
              emailSubject: titleText,
              customCreative: {
                ...(p.customCreative || {}),
                headline: titleText,
                h1Title: titleText
              }
            }))}
            onPreviewChange={setDynamicEmailPreview}
          />

          {/* Render Active Studio */}
          {(activeStepChannel === 'WHATSAPP' || (activeStepChannel === 'BOTH' && creativeChannelTab === 'WHATSAPP')) && (
            <div className="space-y-4">
              {formData.selectedWhatsAppTemplateId && (() => {
                const chosenWa = dbTemplates.find((t) => String(t._id) === String(formData.selectedWhatsAppTemplateId));
                const approvedLangs = dbTemplates
                  .filter((t) => t.channel === 'whatsapp' && t.wa_template_name === chosenWa?.wa_template_name && t.wa_status === 'APPROVED')
                  .map((t) => t.language);
                return (
                  <WhatsAppRegionLanguagePanel
                    waLanguageMode={formData.wa_language_mode || 'fixed'}
                    onChangeMode={(mode) => setFormData((p) => ({ ...p, wa_language_mode: mode }))}
                    stateLanguageMap={formData.wa_state_language_map || {}}
                    onChangeStateMap={(m) => setFormData((p) => ({ ...p, wa_state_language_map: m }))}
                    targetStates={(formData.selectedStates || []).map((s) => s?.name || s).filter(Boolean)}
                    approvedLanguages={approvedLangs.length > 0 ? approvedLangs : [chosenWa?.language || 'en_US']}
                    defaultLanguage={chosenWa?.language || 'en_US'}
                  />
                );
              })()}
              <WhatsAppStudio
                formData={formData}
                setFormData={setFormData}
                dbTemplates={dbTemplates}
                selectedKitObjects={selectedKitObjects}
                allKitsCatalog={dynamicAreaKits}
                warehousesList={warehousesList}
                purpose={formData.objective}
                subHeading={formData.subHeading}
                purposeConfigs={purposeConfigs}
                subHeadingCatalog={subHeadingCatalog}
                platformProfile={platformProfile}
                platformLinks={platformLinks}
              />
            </div>
          )}

          {(activeStepChannel === 'EMAIL' || (activeStepChannel === 'BOTH' && creativeChannelTab === 'EMAIL')) && (
            <EmailStudio
              formData={formData}
              setFormData={setFormData}
              selectedKitObjects={selectedKitObjects}
              allKitsCatalog={displayedStep3Kits}
              campaignObjective={formData.objective}
              subHeading={formData.subHeading}
              purposeConfigs={purposeConfigs}
              subHeadingCatalog={subHeadingCatalog}
              platformProfile={platformProfile}
              platformLinks={platformLinks}
              warehousesList={warehousesList}
              dynamicPreview={dynamicEmailPreview}
            />
          )}
        </div>
        );
      })()}

      {/* STEP 5: MIS Target Reference */}
      {currentStep === 5 && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-700/60 pb-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FaChartLine className="text-indigo-600" /> 5. Territory MIS Sales Targets & Conversion Goals
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Cluster sales goals set in Master Admin. Review target kits, current gap, and required conversion rate for this campaign.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] uppercase font-bold text-slate-400">Target Area EPCs</span>
              <p className="text-xl font-black text-slate-900 dark:text-white mt-1">
                {audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">Live eligible recipients</p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700">
              <label className="text-[10px] uppercase font-bold text-slate-400 block">Target Leads Expected</label>
              <input
                type="number"
                min={0}
                value={formData.targetLeads}
                onChange={(e) => setFormData({ ...formData, targetLeads: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full mt-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-black text-indigo-600"
              />
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700">
              <label className="text-[10px] uppercase font-bold text-slate-400 block">Quarterly Kit Goal</label>
              <input
                type="number"
                min={0}
                value={formData.quarterlyKitGoal}
                onChange={(e) => setFormData({ ...formData, quarterlyKitGoal: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full mt-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-black text-emerald-600"
              />
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-amber-200 dark:border-amber-800">
              <span className="text-[10px] uppercase font-bold text-amber-600">
                {activePurposeConfig?.step5_goal_config?.target_label || 'Target Conversion Needed'}
              </span>
              <p className="text-xl font-black text-amber-600 mt-1">
                {isEpcSignupGoal ? formData.targetEpcSignups : formData.targetKitCount}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Est. {audienceCalculation.deduplicatedTotal > 0 ? (((isEpcSignupGoal ? formData.targetEpcSignups : formData.targetKitCount) / audienceCalculation.deduplicatedTotal) * 100).toFixed(2) : '0.00'}% conversion
              </p>
            </div>
          </div>

          {/* CONNECTED TARGETS: KIT-RELATED OR SIGN-UP OBJECTIVES */}
          {!isEpcSignupGoal ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <FaBoxes className="text-indigo-600" /> Target Breakdown by Selected Solar Kits (Connected to Step 3) *
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Set specific closing targets for each kit selected in Step 3. Units are dynamically summed into your campaign goal.
                  </p>
                </div>
                <span className="text-xs font-bold text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800">
                  {formData.selectedKitIds.length} Kit Model(s) Selected
                </span>
              </div>

              {formData.selectedKitIds.length === 0 ? (
                <div className="p-6 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-center space-y-2">
                  <p className="text-xs font-bold text-slate-500">No kits are currently selected in Step 3.</p>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(3)}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Go to Step 3 & Select Kits
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {formData.selectedKitIds.map(kitId => {
                    const kit = dynamicAreaKits.find(k => k.id === kitId) || liveKitsCatalog.find(k => k.id === kitId) || {
                      id: kitId,
                      name: kitId,
                      sku: 'SLR-CK',
                      base_price: 0,
                      stockQty: 0
                    };
                    const kitPrice = Number(kit.base_price || kit.defaultPrice || kit.price || 135000);
                    const stock = Number(kit.stockQty ?? kit.stock_in_selected_warehouses ?? 30);
                    const currentTarget = formData.kitTargets?.[kitId] ?? 20;
                    const estRevenue = currentTarget * kitPrice;

                    return (
                      <div
                        key={kitId}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3">
                          {kit.image ? (
                            <img
                              src={kit.image}
                              alt={kit.name}
                              className="w-14 h-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 flex items-center justify-center text-slate-400">
                              <FaBoxes className="w-5 h-5" />
                            </div>
                          )}
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-white">{kit.name}</p>
                            <p className="text-[10px] text-slate-400 font-mono mt-0.5">SKU: {kit.sku || 'SLR-CK-AUTO'}</p>
                            <div className="flex items-center gap-3 mt-1">
                              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Base: <strong>₹{kitPrice.toLocaleString('en-IN')}</strong>
                              </span>
                              <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200">
                                ✓ {stock} Units in Depots
                                {formData.servingWarehouses.length > 1 && (
                                  <span className="text-[9px] text-slate-500 font-normal ml-1">
                                    ({formData.servingWarehouses.map(w => `${w}: ${kit.warehouse_stock?.[w] || 0}`).join(' • ')})
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200 dark:border-slate-700/60">
                          <div>
                            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                              Target Kits to Close *
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="0"
                                value={currentTarget}
                                onChange={(e) => handleKitTargetChange(kitId, e.target.value)}
                                className="w-24 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-black text-center text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                              />
                              <span className="text-xs font-bold text-slate-500">Kits</span>
                            </div>
                          </div>

                          <div className="min-w-[130px] text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">
                              Projected Revenue
                            </span>
                            <p className="text-sm font-black text-indigo-600 dark:text-indigo-400 mt-1">
                              ₹{estRevenue.toLocaleString('en-IN')}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Summary Totals Card */}
                  <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                        Total Campaign Target Goal
                      </span>
                      <p className="text-2xl font-black text-white mt-0.5">
                        {formData.targetKitCount} <span className="text-xs font-normal text-slate-300">Total Kits to Close</span>
                      </p>
                      <p className="text-[11px] text-amber-400 font-semibold mt-0.5">
                        Goal covers {formData.quarterlyKitGoal > 0 ? ((formData.targetKitCount / formData.quarterlyKitGoal) * 100).toFixed(1) : '0.0'}% of configured quarterly target ({formData.quarterlyKitGoal} Kits)
                      </p>
                    </div>

                    <div className="flex items-center gap-6">
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                          Required Conversion Rate
                        </span>
                        <p className="text-lg font-black text-emerald-400 mt-0.5">
                          ~{audienceCalculation.deduplicatedTotal > 0 ? ((formData.targetKitCount / audienceCalculation.deduplicatedTotal) * 100).toFixed(2) : '0.00'}%
                        </p>
                        <p className="text-[10px] text-slate-400">of {audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')} Target EPCs</p>
                      </div>

                      <div className="text-right border-l border-slate-700 pl-6">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                          Total Projected Revenue
                        </span>
                        <p className="text-lg font-black text-indigo-300 mt-0.5">
                          ₹{selectedKitsRevenue.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-slate-400">across {formData.selectedKitIds.length} kit models</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* NON-KIT OBJECTIVE: EPC SIGN-UP GOAL */
            <div className="p-5 rounded-2xl bg-indigo-50/50 dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <FaUserPlus className="text-indigo-600" /> Target EPC Contractor Sign-ups Goal *
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Target number of verified contractors to acquire in this campaign drive.
                  </p>
                </div>
                <span className="text-xs font-bold text-indigo-600 bg-indigo-100 dark:bg-indigo-950 px-2.5 py-1 rounded-lg">
                  Contractor Growth
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                    Target Verified EPC Sign-ups *
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formData.targetEpcSignups || 150}
                    onChange={(e) => setFormData({ ...formData, targetEpcSignups: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-black text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                    Required Conversion Rate
                  </span>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                      ~{audienceCalculation.deduplicatedTotal > 0 ? (((formData.targetEpcSignups || 50) / audienceCalculation.deduplicatedTotal) * 100).toFixed(2) : '0.00'}%
                    </p>
                    <p className="text-[10px] text-slate-400">of {audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')} contractors</p>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                    Projected First-Order Pipeline
                  </span>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                      ₹{(((formData.targetEpcSignups || 150) * 180000)).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] text-slate-400">Est. ₹1.80L / new contractor</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 6: Schedule & Smart Suppression Guard */}
      {currentStep === 6 && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-700/60 pb-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FaCalendarAlt className="text-indigo-600" /> 6. Dispatch Schedule & Smart Goal Suppression Guard
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure broadcast timing, recurring schedule, and automatic suppression of converted EPC contractors.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                  Launch Execution Mode
                </label>
                <select
                  value={formData.launchMode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setFormData({
                      ...formData,
                      launchMode: nextMode,
                      ...(nextMode === 'immediate' ? { enableRecurringSchedule: false, repeatFrequency: 'once' } : {})
                    });
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  <option value="immediate">Immediate Dispatch on Launch</option>
                  <option value="scheduled">Scheduled Date & Time</option>
                </select>
              </div>

              {/* Recurring Schedule Toggle */}
              <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                    Repeat This Campaign Automatically (Recurring Blast)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {formData.enableRecurringSchedule
                      ? 'ON: Step 1 will repeat automatically on your chosen schedule (Goal-completed EPCs stay excluded)'
                      : 'OFF: Sends once only (Recommended for one-time blasts & Multi-Step Pipelines)'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formData.enableRecurringSchedule}
                  onClick={() =>
                    setFormData((prev) => {
                      const nextOn = !prev.enableRecurringSchedule;
                      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                      const syncedTime = prev.repeatTime || prev.scheduledTime || '09:30';
                      return {
                        ...prev,
                        enableRecurringSchedule: nextOn,
                        ...(nextOn ? {
                          launchMode: 'scheduled',
                          repeatFrequency: prev.repeatFrequency === 'once' ? 'daily' : prev.repeatFrequency,
                          scheduledDate: prev.scheduledDate || todayIst,
                          scheduledTime: syncedTime,
                          repeatTime: syncedTime
                        } : { repeatFrequency: 'once' })
                      };
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                    formData.enableRecurringSchedule ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                      formData.enableRecurringSchedule ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {formData.enableRecurringSchedule && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                    Repeat Frequency
                  </label>
                  <select
                    value={formData.repeatFrequency}
                    onChange={(e) => setFormData({ ...formData, repeatFrequency: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="daily">Daily Repeat Blast</option>
                    <option value="weekly">Weekly Repeat Blast</option>
                    <option value="monthly">Monthly Repeat Blast</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 uppercase tracking-wider">
                    Preferred Blast Day & Time
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={formData.repeatDay}
                      disabled={formData.repeatFrequency === 'daily'}
                      onChange={(e) => setFormData({ ...formData, repeatDay: e.target.value })}
                      className="w-1/2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <input
                      type="time"
                      value={formData.repeatTime}
                      onChange={(e) => setFormData({ ...formData, repeatTime: e.target.value, scheduledTime: e.target.value })}
                      className="w-1/2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {formData.launchMode === 'scheduled' && (
            <div className="space-y-3 p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-200 mb-1 uppercase tracking-wider">
                    {formData.enableRecurringSchedule ? 'First Run Date (IST) *' : 'Scheduled Launch Date (IST) *'}
                  </label>
                  <input
                    type="date"
                    value={formData.scheduledDate || ''}
                    onChange={(e) => setFormData({ ...formData, scheduledDate: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-200 mb-1 uppercase tracking-wider">
                    Scheduled Launch Time (IST)
                  </label>
                  <input
                    type="time"
                    value={formData.scheduledTime || formData.repeatTime || '10:00'}
                    onChange={(e) => setFormData({ ...formData, scheduledTime: e.target.value, ...(formData.enableRecurringSchedule ? { repeatTime: e.target.value } : {}) })}
                    className="w-full px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  />
                </div>
              </div>
              {formData.scheduledDate && (
                <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-900/40 px-3 py-1.5 rounded-lg">
                  Scheduled Slot: {formData.scheduledDate} at {formData.scheduledTime || formData.repeatTime || '10:00'} IST
                  {formData.enableRecurringSchedule && formData.repeatFrequency !== 'once'
                    ? ` (Repeats ${formData.repeatFrequency}${formData.repeatFrequency === 'weekly' ? ` on ${formData.repeatDay}` : ''})`
                    : ' (One-time run)'}
                </div>
              )}
            </div>
          )}

          {/* Smart Goal Suppression Guard Box (Boss Requirement) */}
          <div className="p-5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border-2 border-emerald-300 dark:border-emerald-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FaShieldAlt className="text-emerald-600 w-5 h-5" />
                <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  Smart Goal Fulfillment Suppression Guard
                </h4>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                Recommended & Active
              </span>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.stopOnGoalAchievement}
                onChange={(e) => setFormData({ ...formData, stopOnGoalAchievement: e.target.checked })}
                className="mt-1 rounded-sm text-emerald-600 cursor-pointer"
              />
              <div className="text-xs text-slate-700 dark:text-slate-200">
                <strong className="text-slate-900 dark:text-white block">
                  Stop Future Messages Once EPC Completes Goal (No Repeat / No Spam):
                </strong>
                Works for both <strong>Single Campaign (1-step)</strong> and <strong>Multi-Step Pipeline</strong>. As soon as an EPC completes the selected Goal Event below (e.g. signs up or places an order), they are immediately excluded from any repeat blasts, reminders, or next pipeline steps.
              </div>
            </label>

            <div className="mt-3 pt-3 border-t border-emerald-200 dark:border-emerald-800/50 space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 uppercase">
                  Final Goal Event (Stop Trigger — Goal Poora Hote Hi Ruk Jaayega)
                </label>
                <select
                  value={formData.goalEvent || 'none'}
                  onChange={(e) => setFormData({ ...formData, goalEvent: e.target.value })}
                  className="w-full md:w-1/2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                >
                  <option value="none">None (Standard Purchase Stop Only)</option>
                  <option value="epc_signup">EPC Signup Completed</option>
                  <option value="store_visit">Store Visited</option>
                  <option value="add_to_cart">Added Kit to Cart</option>
                  <option value="order_completed">Order Completed</option>
                  <option value="form_submitted">Lead Form Submitted</option>
                  <option value="cta_clicked">Any CTA Clicked</option>
                </select>
              </div>

              {formData.isMultiStepAutomation && Array.isArray(formData.automationSteps) && formData.automationSteps.length > 0 && (
                <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-emerald-200 dark:border-emerald-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800 dark:text-emerald-300 uppercase">
                    <span>Linked Pipeline Summary ({formData.automationSteps.length + 1} Steps)</span>
                    <span className="text-[10px] font-semibold normal-case text-slate-500">Configured in Step 1, Step 3 &amp; Step 4</span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 font-semibold">
                      Step 1 (Initial): {formData.channel}
                    </span>
                    {formData.automationSteps.map((step, sIdx) => (
                      <span key={sIdx} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                        Step {step.step_order}: After {step.required_previous_step_event || 'cta_clicked'} • {(step.channel || 'email').toUpperCase()} • Delay {step.delay_value ?? step.delay_minutes ?? 60} {step.delay_unit || 'min'}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Follow-up triggers (Objective-relevant + Toggle) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/30 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                  {formData.isMultiStepAutomation
                    ? 'Extra Fallback Reminder (Optional — Multi-Step Pipeline Already Active)'
                    : 'Auto-Reminder for Non-Converted Clickers (Single Campaign)'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {formData.enableAutoFollowUp
                    ? 'ON: If EPC clicks CTA but does not complete Goal, sends 1 automatic reminder after delay'
                    : formData.isMultiStepAutomation
                      ? 'OFF (Recommended when Multi-Step Automation Pipeline is already configured)'
                      : 'OFF: No automatic follow-up reminder if EPC does not convert'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={formData.enableAutoFollowUp}
                onClick={() => setFormData((prev) => ({ ...prev, enableAutoFollowUp: !prev.enableAutoFollowUp }))}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  formData.enableAutoFollowUp ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                    formData.enableAutoFollowUp ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {formData.enableAutoFollowUp && (
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {['epc_onboarding', 'lead_generation', 'store_visits'].includes(formData.objective)
                    ? 'If clicked CTA but did not complete signup / form, re-trigger after:'
                    : 'If clicked but cart abandoned, re-trigger after:'}
                </span>
                <input
                  type="number"
                  min={1}
                  value={formData.followUpDelayValue}
                  onChange={(e) => setFormData({ ...formData, followUpDelayValue: e.target.value })}
                  className="w-20 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                />
                <select
                  value={formData.followUpDelayUnit}
                  onChange={(e) => setFormData({ ...formData, followUpDelayUnit: e.target.value })}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 7: Comprehensive Review & Launch — All 6 Configuration Steps Audited */}
      {currentStep === 7 && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-700/60 pb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FaRocket className="text-indigo-600" /> 7. Final Audit & Launch Activation
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Review all 6 configured campaign modules before activation. Click "Edit" on any section to jump directly back to that step.
              </p>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              All 6 Steps Audited
            </span>
          </div>

          {/* 6 Comprehensive Summary Audit Cards (One for each previous step) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">

            {/* Card 1: 1. Campaign Identity & Wallet */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaBullhorn className="text-indigo-600" /> 1. Identity & Channel
                </span>
                <button
                  onClick={() => setCurrentStep(1)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white">{formData.campaignName || 'Untitled Campaign'}</p>
              <p className="text-xs text-slate-500">
                Channel: <strong>{formData.channel}</strong> • Owner: {formData.owner || 'Admin'}
              </p>
            </div>

            {/* Card 2: 2. Territory Area, Lead Sources & Audience Breakdown */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaMapMarkerAlt className="text-indigo-600" /> 2. Area, Sources & Audience
                </span>
                <button
                  onClick={() => setCurrentStep(2)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white">
                {formData.selectedStates.length > 0 ? formData.selectedStates.join(', ') : 'All India'} ({formData.selectedClusterIds.length || 'All'} Clusters)
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Total Sending Count: <strong>{audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')}</strong>
              </p>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-800">
                  Target EPCs: {audienceCalculation.epcCount.toLocaleString('en-IN')}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800">
                  Uploaded / Web Leads: {audienceCalculation.leadsCount.toLocaleString('en-IN')}
                </span>
              </div>
              {formData.include_imported_leads && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {(formData.selectedLeadSources || []).length === 0 ? (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Sources: All Uploaded &amp; Website EPCs
                    </span>
                  ) : (
                    formData.selectedLeadSources.map((srcVal) => {
                      const srcObj = leadSourcesList.find((s) => s.value === srcVal);
                      return (
                        <span key={srcVal} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                          {srcObj?.label || srcVal}
                        </span>
                      );
                    })
                  )}
                </div>
              )}
              {(formData.selectedGroupNames || []).length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {formData.selectedGroupNames.map((gName) => (
                    <span key={gName} className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-[10px] font-bold text-indigo-700 dark:text-indigo-200">
                      Group: {gName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Card 3: 3. Strategic Purpose, Kits & Coupon Voucher */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaGift className="text-amber-500" /> 3. Purpose & Voucher
                </span>
                <button
                  onClick={() => setCurrentStep(3)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-amber-600">
                {formData.couponCode} (
                {formData.discountType === 'percent'
                  ? `${formData.discountValue}%`
                  : `₹${Number(formData.discountValue).toLocaleString('en-IN')} ${formData.discountType === 'per_kit' ? '/ Kit' : 'Flat'}`}
                )
              </p>
              <p className="text-xs text-slate-500">
                Objective: <strong>{formData.objective}</strong> • Single Use: {formData.singleUsePerEpc ? '1 per GSTIN' : 'No'}
              </p>
              <div className="pt-1 border-t border-slate-200 dark:border-slate-700/60 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Included Kits & Store MOQs:</span>
                <div className="flex items-center gap-1 flex-wrap">
                  {selectedKitObjects.map(k => (
                    <span key={k.id} className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-900">
                      {k.name.split(' ')[0]} {k.name.split(' ')[1]}: {formData.kitMoqs?.[k.id] ?? k.moq ?? 25} Kits
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Card 4: 4. Creative Studio & Message Templates */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaCogs className="text-indigo-600" /> 4. Creative Studio
                </span>
                <button
                  onClick={() => setCurrentStep(4)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white">
                {formData.templateMode === 'preset' ? 'Pre-Approved Meta & Standard' : 'Custom Designer'}
              </p>
              <p className="text-xs text-emerald-600 font-semibold truncate">
                WA: {activeWATemplate.name}
              </p>
              <p className="text-xs text-blue-600 font-semibold truncate">
                Email: {activeEmailTemplate.name}
              </p>
            </div>

            {/* Card 5: 5. Territory MIS Sales Targets */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaChartLine className="text-indigo-600" /> 5. MIS Sales Targets
                </span>
                <button
                  onClick={() => setCurrentStep(5)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white">
                {isEpcSignupGoal
                  ? `Campaign Goal: ${formData.targetEpcSignups || 50} Verified EPC Sign-ups`
                  : `Campaign Goal: ${formData.targetKitCount} Kits to Close`}
              </p>
              <p className="text-xs text-slate-500">
                {isEpcSignupGoal
                  ? `Target Leads: ${formData.targetLeads}`
                  : `Quarterly Target: ${formData.quarterlyKitGoal} Kits • Proj. Revenue: ₹${selectedKitsRevenue.toLocaleString('en-IN')}`}
              </p>
              <p className="text-[11px] text-amber-600 font-semibold">
                Required Conversion: ~{audienceCalculation.deduplicatedTotal > 0 ? (isEpcSignupGoal
                  ? (((formData.targetEpcSignups || 50) / audienceCalculation.deduplicatedTotal) * 100).toFixed(2)
                  : ((formData.targetKitCount / audienceCalculation.deduplicatedTotal) * 100).toFixed(2)) : '0.00'}%
              </p>
            </div>

            {/* Card 6: 6. Dispatch Schedule & Smart Suppression */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 bg-slate-50/50 dark:bg-slate-900/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5">
                  <FaCalendarAlt className="text-indigo-600" /> 6. Schedule & Suppression
                </span>
                <button
                  onClick={() => setCurrentStep(6)}
                  className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white">
                {formData.repeatFrequency} ({formData.repeatDay} at {formData.repeatTime})
              </p>
              <p className="text-xs text-emerald-600 font-semibold">
                ✓ Smart Converted EPC Suppression: {formData.stopOnGoalAchievement ? 'Enabled' : 'Disabled'}
              </p>
              <p className="text-[11px] text-slate-500">
                Follow-up: {formData.followUpDelayValue} {formData.followUpDelayUnit} delay
              </p>
            </div>

          </div>

          {/* Real Provider Test Send Panel */}
          <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <FaPaperPlane className="w-4 h-4 text-indigo-600" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Real Provider Test Dispatch (No Simulation)</p>
                  <p className="text-[11px] text-slate-500">
                    Dispatch a live test via your selected SMTP/Resend/SES and Meta WhatsApp sender before blasting {audienceCalculation.deduplicatedTotal.toLocaleString('en-IN')} EPCs.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testSending}
                onClick={handleTestSend}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0"
              >
                <FaPaperPlane /> {testSending ? 'Sending...' : 'Send Live Test'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(formData.channel === 'EMAIL' || formData.channel === 'BOTH') && (
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="Test recipient email (e.g. yourname@domain.com)"
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              )}
              {(formData.channel === 'WHATSAPP' || formData.channel === 'BOTH') && (
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="Test WhatsApp phone (e.g. +9198XXXXXXXX)"
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              )}
            </div>

            {testResult && (
              <div className={`p-3 rounded-xl text-xs font-semibold ${testResult.success ? 'bg-emerald-100/70 text-emerald-900 border border-emerald-300' : 'bg-rose-100/70 text-rose-900 border border-rose-300'}`}>
                <div>{testResult.message}</div>
                {testResult.results?.email && (
                  <div className="mt-1">
                    Email ({testResult.results.email.provider}): {testResult.results.email.success ? `Sent (ID: ${testResult.results.email.messageId})` : `Failed — ${testResult.results.email.error}`}
                  </div>
                )}
                {testResult.results?.whatsapp && (
                  <div className="mt-1">
                    WhatsApp ({testResult.results.whatsapp.provider}): {testResult.results.whatsapp.success ? `Sent (ID: ${testResult.results.whatsapp.messageId})` : `Failed — ${testResult.results.whatsapp.error}`}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-700/60">
            {editCampaignId && ['paused', 'running'].includes(editingOriginalStatus) ? (
              <>
                <button
                  type="button"
                  disabled={savingCampaign}
                  onClick={() => handleLaunchCampaign('save_paused')}
                  className="px-4 py-2.5 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 text-xs font-bold hover:bg-sky-100 cursor-pointer disabled:opacity-50"
                >
                  Save Changes (Stay Paused)
                </button>
                <button
                  type="button"
                  disabled={savingCampaign || previewLoading}
                  onClick={() => handleLaunchCampaign('resume')}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
                >
                  <FaRocket className="w-4 h-4" /> {savingCampaign ? 'Saving & Resuming...' : 'Save & Resume Remaining Leads'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={savingCampaign}
                  onClick={() => handleLaunchCampaign('draft')}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                >
                  Save as Draft
                </button>

                {(formData.launchMode === 'scheduled' || formData.enableRecurringSchedule) ? (
                  <>
                    <button
                      type="button"
                      disabled={savingCampaign}
                      onClick={() => handleLaunchCampaign('launch')}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 font-semibold text-xs cursor-pointer"
                      title="Skip schedule and start dispatching right now"
                    >
                      Run Now Instead
                    </button>
                    <button
                      type="button"
                      disabled={savingCampaign || previewLoading}
                      onClick={() => handleLaunchCampaign('scheduled')}
                      className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/25 transition-all cursor-pointer"
                    >
                      <FaCalendarAlt className="w-4 h-4" />
                      {savingCampaign
                        ? 'Scheduling...'
                        : `Save & Schedule (${formData.scheduledTime || formData.repeatTime || '10:00'} IST${formData.enableRecurringSchedule ? ` • ${formData.repeatFrequency}` : ''})`}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={savingCampaign || previewLoading}
                    onClick={() => handleLaunchCampaign('launch')}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
                  >
                    <FaRocket className="w-4 h-4" /> {previewLoading ? 'Resolving Audience...' : savingCampaign ? 'Saving & Queuing...' : 'Launch & Dispatch Immediately'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Wizard Bottom Controls (Previous / Next) */}
      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={() => setCurrentStep(prev => Math.max(prev - 1, 1))}
          disabled={currentStep === 1}
          className={`px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-2 transition-all ${currentStep === 1
            ? 'opacity-40 cursor-not-allowed'
            : 'hover:bg-slate-100 dark:hover:bg-slate-700/50 cursor-pointer'
            }`}
        >
          <FaArrowLeft className="w-3 h-3" /> Previous Step
        </button>

        {currentStep < 7 ? (
          <button
            type="button"
            onClick={() => handleGoToStep(Math.min(currentStep + 1, 7))}
            className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 shadow-xs cursor-pointer transition-all"
          >
            Next Step <FaArrowRight className="w-3 h-3" />
          </button>
        ) : (() => {
          const isScheduleSelected = formData.launchMode === 'scheduled' || (formData.enableRecurringSchedule && formData.repeatFrequency !== 'once');
          const nextMode = (editCampaignId && ['paused', 'running'].includes(editingOriginalStatus) && !isScheduleSelected)
            ? 'resume'
            : (isScheduleSelected ? 'scheduled' : 'launch');
          return (
            <button
              type="button"
              disabled={savingCampaign || previewLoading}
              onClick={() => handleLaunchCampaign(nextMode)}
              className={`px-6 py-2.5 rounded-xl disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 shadow-xs cursor-pointer transition-all ${
                isScheduleSelected
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {previewLoading
                ? 'Resolving Audience...'
                : savingCampaign
                  ? (isScheduleSelected ? 'Scheduling...' : 'Saving...')
                  : isScheduleSelected
                    ? `Save & Schedule (${formData.enableRecurringSchedule ? (formData.repeatTime || formData.scheduledTime || '10:00') : (formData.scheduledTime || formData.repeatTime || '10:00')} IST)`
                    : (editCampaignId && ['paused', 'running'].includes(editingOriginalStatus) ? 'Save & Resume Campaign' : 'Launch Campaign')}
              {isScheduleSelected ? <FaCalendarAlt className="w-3 h-3" /> : <FaCheck className="w-3 h-3" />}
            </button>
          );
        })()}
      </div>
      {/* Quota Exhausted Pop-up Modal */}
      {quotaExhaustedModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-rose-200 dark:border-rose-800 max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <FaExclamationTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {quotaExhaustedModal.channel === 'whatsapp' ? 'WhatsApp (Meta) Quota Khatam Ho Gaya Hai' : 'Email Quota Khatam Ho Gaya Hai'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isLeadMarketingPanel ? 'Lead Marketing Panel' : 'EPC Marketing Panel'}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-xl p-3">
              {quotaExhaustedModal.message || 'Aapka Quota khatam ho gaya hai. Kripya Quota & Usage me jakar Admin se credits request karein.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuotaExhaustedModal({ open: false, message: '', channel: 'email' })}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const ch = quotaExhaustedModal.channel === 'whatsapp' ? 'whatsapp-quota' : 'email-quota';
                  setQuotaExhaustedModal({ open: false, message: '', channel: 'email' });
                  navigate(isLeadMarketingPanel ? `/lead-marketing-panel/${ch}` : `/marketing-panel/${ch}`);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {quotaExhaustedModal.channel === 'whatsapp' ? 'Request WhatsApp Credits' : 'Request Email Credits'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
