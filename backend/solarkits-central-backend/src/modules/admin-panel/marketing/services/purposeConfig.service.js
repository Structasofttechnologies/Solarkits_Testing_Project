const NodeCache = require('node-cache');
const configCache = new NodeCache({ stdTTL: 600, checkperiod: 120, useClones: false, maxKeys: 50 });
const configInFlight = new Map();
const CONFIG_SWR_TTL_MS = 300_000;

const logConfigWarn = (queryName, fallback = 0) => (err) => {
  console.warn(`[PurposeConfig] ${queryName} failed:`, err?.message || err);
  return fallback;
};

const getWithSwr = async (cacheKey, fetcherFn, ttlMs = CONFIG_SWR_TTL_MS) => {
  const cached = configCache.get(cacheKey);
  const runRefresh = () => {
    if (configInFlight.has(cacheKey)) return configInFlight.get(cacheKey);
    const p = Promise.resolve()
      .then(fetcherFn)
      .then((data) => {
        if (configCache.getStats().keys >= 49) {
          const firstKey = configCache.keys()[0];
          if (firstKey) configCache.del(firstKey);
        }
        configCache.set(cacheKey, { data, fetchedAt: Date.now() });
        return data;
      })
      .finally(() => configInFlight.delete(cacheKey));
    configInFlight.set(cacheKey, p);
    return p;
  };

  if (cached) {
    if (Date.now() - cached.fetchedAt > ttlMs) {
      runRefresh().catch((err) => console.warn(`[PurposeConfig] SWR refresh "${cacheKey}" failed:`, err?.message || err));
    }
    return cached.data;
  }
  return runRefresh();
};

const {
  MarketingPurposeConfig,
  MarketingPlatformConfig,
  MarketingSender,
  MarketingTemplate,
  WebsiteFormMapping
} = require('../models');
const {
  EpcAccount,
  WebsiteEpcLead,
  FranchiseeCluster,
  WarehouseComboKit,
  GovtTenderKit,
  OfferMaster
} = require('../../models/india_solarshop_db');
const { WebsiteContent, WarehouseComboKit: CoreWarehouseComboKit, SolarKit } = require('../../models/core_db');
const CompanyWarehouse = require('../../models/company_warehouse_db/company_warehouses.schema');
const GeoLevel1 = require('../../models/geolocation_db/geolocation_level_1.schema');

const BANNER_ASSETS = {
  pm_surya_ghar: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939040/solarkits/marketing-creatives/hero-banners/pm_surya_ghar.jpg',
  commercial_kits: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939041/solarkits/marketing-creatives/hero-banners/commercial_kits.jpg',
  epc_franchise: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939042/solarkits/marketing-creatives/hero-banners/epc_franchise.jpg',
  three_systems: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939041/solarkits/marketing-creatives/hero-banners/commercial_kits.jpg'
};

const DEFAULT_PHONE_DISPLAY = '+91 77779 39842';
const DEFAULT_WA_NUMBER = '917777939842';
const DEFAULT_WA_URL = `https://wa.me/${DEFAULT_WA_NUMBER}`;
const DEFAULT_WA_FOOTER = `SolarKits India | WhatsApp: ${DEFAULT_PHONE_DISPLAY}`;

const STARTER_PLATFORM_LINKS = [
  {
    link_key: 'store_all_kits',
    group_name: 'SolarKits B2B Store & Kits',
    label: 'All Pre-Configured Solar Combo Kits — Storefront Catalog',
    url: 'https://store.solarkits.in/preconfigured-combo-kit',
    description: 'Browse all ready-to-dispatch On-Grid, Off-Grid & Hybrid Solar Combo Kits',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 1
  },
  {
    link_key: 'store_shop',
    group_name: 'SolarKits B2B Store & Kits',
    label: 'Wholesale Storefront (/shop) — Direct Ordering Portal',
    url: 'https://store.solarkits.in/shop',
    description: 'Direct B2B wholesale store catalog & PO placement',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 2
  },
  {
    link_key: 'store_pm_surya_ghar',
    group_name: 'Govt Schemes & DCR Tenders',
    label: 'PM Surya Ghar DCR Combo Kits (/preconfigured-combo-kit?scheme=pm-surya-ghar)',
    url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar',
    description: '100% MNRE DCR & ALMM residential subsidy compliant kits',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 3
  },
  {
    link_key: 'store_commercial_kits',
    group_name: 'SolarKits B2B Store & Kits',
    label: 'Commercial / C&I Bulk Combo Kits (/preconfigured-combo-kit?category=commercial)',
    url: 'https://store.solarkits.in/preconfigured-combo-kit?category=commercial',
    description: 'High-capacity C&I rooftop combo kits & volume slabs',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 4
  },
  {
    link_key: 'store_cart_checkout',
    group_name: 'Cart & Checkout Recovery',
    label: 'Complete Cart & Checkout Reservation (/cart)',
    url: 'https://store.solarkits.in/cart',
    description: 'Direct checkout link for pending cart & quote push campaigns',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 5
  },
  {
    link_key: 'store_bulk_inquiry',
    group_name: 'Main Website & Lead Magnets',
    label: 'Bulk Order & EPC Inquiry Form (store.solarkits.in/#bulk-inquiry)',
    url: 'https://store.solarkits.in/#bulk-inquiry',
    description: 'Direct B2B Bulk Order & EPC Onboarding Lead Form (100% attributed)',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 6
  },
  {
    link_key: 'store_epc_signup',
    group_name: 'EPC Partner Onboarding & KYC',
    label: 'EPC Partner Sign Up / Create Account (/auth/signup)',
    url: 'https://store.solarkits.in/auth/signup',
    description: 'Direct EPC partner account creation & dual verification signup page',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 6
  },
  {
    link_key: 'store_epc_kyc',
    group_name: 'EPC Partner Onboarding & KYC',
    label: 'EPC Registration & GSTIN KYC Verification Portal',
    url: 'https://store.solarkits.in/?action=kyc',
    description: '2-minute GSTIN KYC verification & partner rate activation',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 6
  },
  {
    link_key: 'solarkits_solar_kits',
    group_name: 'Main Website & Lead Magnets',
    label: 'SolarKits Official Solar Kits Overview (solarkits.in/solar-kits)',
    url: 'https://solarkits.in/solar-kits',
    description: 'Primary educational & commercial lead landing page',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 7
  },
  {
    link_key: 'franchise_portal',
    group_name: 'Franchise & Regional Hubs',
    label: 'SolarKits Franchise Website (franchise.solarkits.in)',
    url: 'https://franchise.solarkits.in',
    description: 'Authorized franchise website, store directory & territory partner portal',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 8
  },
  {
    link_key: 'franchise_lead_form',
    group_name: 'Franchise & Regional Hubs',
    label: 'Franchise Partner Consultation & Lead Form (franchise.solarkits.in/#partner-consultation)',
    url: 'https://franchise.solarkits.in/#partner-consultation',
    description: 'Direct Franchise Lead & Partner Consultation Form on franchise.solarkits.in',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 9
  },
  {
    link_key: 'whatsapp_quote_desk',
    group_name: 'Direct Quote & Engineering Desk',
    label: 'WhatsApp Engineering & Quote Desk',
    url: DEFAULT_WA_URL,
    description: 'Direct WhatsApp chat with B2B solar engineers',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 9
  },
  {
    link_key: 'call_helpline',
    group_name: 'Direct Quote & Engineering Desk',
    label: 'Call SolarKits B2B Helpline',
    url: `tel:+${DEFAULT_WA_NUMBER}`,
    description: 'Direct telephone link to central EPC desk',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 10
  },
  {
    link_key: 'email_support',
    group_name: 'Direct Quote & Engineering Desk',
    label: 'Email Support Desk (support@solarkits.in)',
    url: 'mailto:support@solarkits.in',
    description: 'Open mail composer to support@solarkits.in',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    is_active: true,
    sort_order: 11
  }
];

const STARTER_BANNER_ASSETS = [
  { asset_key: 'pm_surya_ghar', label: 'PM Surya Ghar Rooftop Banner', url: BANNER_ASSETS.pm_surya_ghar },
  { asset_key: 'commercial_kits', label: 'Commercial Bulk Kits Banner', url: BANNER_ASSETS.commercial_kits },
  { asset_key: 'epc_franchise', label: 'EPC & Franchise Partner Banner', url: BANNER_ASSETS.epc_franchise },
  { asset_key: 'three_systems', label: 'Three Systems Lineup Banner', url: BANNER_ASSETS.three_systems }
];

const SUB_HEADING_CATALOG = [
  {
    key: 'marketing_promotional',
    label: 'Marketing & Promotional',
    hero_banner_url: BANNER_ASSETS.three_systems,
    subject_prefix: 'Limited-Period SolarKits Offer:',
    email_heading: 'Pre-Engineered Solar Kits Ready for Same-Week Dispatch',
    hero_subtitle: 'Upgrade every project margin with Tier-1 solar modules, hybrid inverters, and plug-and-play ACDB/DCDB BOS hardware.',
    promo_badge: 'MARKETING CAMPAIGN • READY STOCK DISPATCH',
    body_intro: 'Unlock distributor-direct pricing on verified SolarKits combo packages in {{state_name}}. Order online or lock allocation with your BDE.',
    highlight_points: [
      'ALMM & BIS compliant Tier-1 solar hardware with factory warranty',
      'Pre-wired ACDB / DCDB BOS reduces site installation time by 60%',
      'Direct regional depot dispatch across Gujarat, Rajasthan & Pan-India'
    ],
    cta_text: 'Explore Promotional Solar Kits →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_marketing',
    primary_color: '#1E3A8A',
    accent_color: '#ea580c',
    wa_header_text: '☀️ SolarKits Partner Offer — Ready Stock Alert',
    wa_body: 'Hello {{name}},\n\nUpgrade {{company}} installations with ready-to-dispatch *{{kit_name}}* backed by Tier-1 warranty and regional warehouse support.\n\n🎟️ Use Code: *{{coupon_code}}*\n📞 Helpline: +91 77779 39842\n\nExplore Kits & Book Stock 👇',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'commercial_bulk_sales',
    label: 'Commercial / Bulk Sales',
    hero_banner_url: BANNER_ASSETS.commercial_kits,
    subject_prefix: 'B2B Bulk Pricing:',
    email_heading: 'Wholesale B2B Commercial Solar Kits & Multi-kW Depot Stock',
    hero_subtitle: 'Palletized commercial & industrial combo kits with competitive EPC slab discounts, GST invoicing, and dedicated logistics.',
    promo_badge: 'COMMERCIAL B2B • WHOLESALE SLAB PRICING',
    body_intro: 'Scale commercial rooftop projects in {{state_name}} with bulk allocation from our nearest depot. Full GST tax credit & priority dispatch.',
    highlight_points: [
      'High-efficiency 10 kW to 100+ kW C&I combo configurations in stock',
      'Volume slab rebates and instant B2B proforma invoicing',
      'Priority trailer & LCV delivery to project sites'
    ],
    cta_text: 'View Commercial Slab Rates →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?category=commercial&utm_source=solarkits_marketing',
    primary_color: '#0f172a',
    accent_color: '#0284c7',
    wa_header_text: '🏭 Commercial B2B Bulk Stock & Slab Pricing',
    wa_body: 'Namaste {{name}} ({{company}}),\n\nNeed commercial rooftop volume stock for *{{kit_name}}*? Lock wholesale EPC slab rates directly from our regional depot.\n\n📦 Ready Commercial Pallets\n💬 Direct Quote: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'transactional_order_dispatch',
    label: 'Transactional / Order & Dispatch Update',
    hero_banner_url: BANNER_ASSETS.commercial_kits,
    subject_prefix: 'Action & Dispatch Update:',
    email_heading: 'Important Order, Allocation & Dispatch Coordination',
    hero_subtitle: 'Keep your project schedule on track with transparent allocation status, technical datasheets, and warehouse coordination.',
    promo_badge: 'TRANSACTIONAL NOTICE • DISPATCH COORDINATION',
    body_intro: 'Dear {{name}}, review your active SolarKits allocation details, confirm pending kit requirements, or connect with our dispatch desk.',
    highlight_points: [
      'Real-time dispatch readiness check across active depots',
      'Download complete BOM & single-line electrical diagrams',
      'Direct support from our EPC coordination helpline (+91 77779 39842)'
    ],
    cta_text: 'Review Kits & Order Status →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_transactional',
    primary_color: '#1e293b',
    accent_color: '#0d9488',
    wa_header_text: '📦 SolarKits Order & Dispatch Desk',
    wa_body: 'Hello {{name}},\n\nCheck allocation & dispatch readiness for *{{kit_name}}* with your SolarKits account ({{company}}).\n\nFor priority dispatch assistance call or WhatsApp +91 77779 39842.',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'pm_surya_ghar_yojana',
    label: 'PM Surya Ghar Yojana (Residential Subsidy)',
    hero_banner_url: BANNER_ASSETS.pm_surya_ghar,
    subject_prefix: 'PM Surya Ghar Muft Bijli Yojana:',
    email_heading: 'DCR-Compliant Rooftop Solar Kits Ready for PM Surya Ghar Subsidy',
    hero_subtitle: 'Serve homeowner subsidy installations faster with MNRE DCR cells, ALMM modules, single-phase string inverters & pre-wired BOS.',
    promo_badge: 'PM SURYA GHAR • 100% MNRE DCR & ALMM COMPLIANT',
    body_intro: 'Equip your installation teams across {{state_name}} with factory-certified 2 kW, 3 kW & 5 kW DCR kits backed by serial traceability.',
    highlight_points: [
      '100% DCR cells + ALMM panels eligible for direct portal subsidy claim',
      'Pre-wired ACDB/DCDB + earthing accessories for same-day installation',
      'Complete DCR declaration certificates included per order'
    ],
    cta_text: 'Book PM Surya Ghar DCR Kits →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_govt_scheme',
    primary_color: '#1E3A8A',
    accent_color: '#f97316',
    wa_header_text: '☀️ PM Surya Ghar Approved DCR Kits',
    wa_body: 'Namaste {{name}},\n\nServe residential subsidy installations in *{{state_name}}* with 100% MNRE DCR-compliant *{{kit_name}}*.\n\n✅ Bundled DCR & ALMM Certificates\n✅ Fast Dispatch for {{company}}\n💬 WhatsApp Desk: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'govt_psu_tender_kits',
    label: 'Govt & PSU Tender Kits',
    hero_banner_url: BANNER_ASSETS.pm_surya_ghar,
    subject_prefix: 'Govt & PSU Tender Supply:',
    email_heading: 'State-Approved Govt & PSU Solar Tender Kits With Full Certification',
    hero_subtitle: 'Engineered institutional & KUSUM/PSU tender assemblies complete with IEC lab test reports, ALMM listings & DCR traceability.',
    promo_badge: 'GOVT / PSU TENDER • FULL LAB TRACEABILITY',
    body_intro: 'Executing institutional rooftop, agriculture pump or PSU tender allocations in {{state_name}}? Lock compliant kit inventory with SolarKits.',
    highlight_points: [
      'MNRE, BIS, IEC & ALMM compliance pack included with every batch',
      'Dedicated institutional proforma invoice & inspection coordination',
      'Reliable state-wise regional depot dispatch guarantees'
    ],
    cta_text: 'Request Tender BOM Quote →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_govt_tender',
    primary_color: '#0f172a',
    accent_color: '#0284c7',
    wa_header_text: '🏛️ Govt & PSU Tender DCR Supply',
    wa_body: 'Hello {{name}},\n\nExecuting a Govt / PSU tender in *{{state_name}}*? Get tender-ready ALMM + DCR *{{kit_name}}* assemblies with full lab documentation.\n\n📞 Tender Desk: +91 77779 39842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'epc_onboarding_kyc',
    label: 'EPC Onboarding & KYC Verification',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Activate Partner KYC:',
    email_heading: 'Verify GSTIN & Activate Verified EPC Partner Rates on SolarKits',
    hero_subtitle: 'Unlock distributor pricing slabs, B2B quote generation tools, coupon discounts & instant regional warehouse stock visibility.',
    promo_badge: 'EPC PARTNER PROGRAM • 2-MINUTE GSTIN KYC',
    body_intro: 'Hi {{name}}, your {{company}} profile is invited to join our Verified EPC network in {{state_name}} for instant B2B checkout access.',
    highlight_points: [
      'Direct Verified EPC pricing tiers & volume rebates',
      'Instant branded solar quotation PDF generator for end clients',
      'Priority WhatsApp & BDE account onboarding assistance'
    ],
    cta_text: 'Complete EPC KYC →',
    destination_url: 'https://store.solarkits.in/?action=kyc&utm_source=solarkits_onboarding',
    primary_color: '#065f46',
    accent_color: '#10b981',
    wa_header_text: '🤝 Verify Your SolarKits EPC Profile',
    wa_body: 'Hello {{name}},\n\nUnlock verified wholesale EPC rates for *{{company}}*! Upload your GSTIN & business profile in 2 minutes to start ordering at partner rates.\n\nNeed onboarding help? Reply or WhatsApp +91 77779 39842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'franchise_store_partner',
    label: 'Franchise Store & Territory Partner',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Regional Franchise Hub:',
    email_heading: 'Inspect Live Solar Kits & Grow Your District Franchise Presence',
    hero_subtitle: 'Visit your nearest SolarKits regional franchise depot or apply for authorized district territory partner rights in {{state_name}}.',
    promo_badge: 'FRANCHISE STORE & TERRITORY HUB',
    body_intro: 'Connect with your regional SolarKits depot team in {{state_name}} to inspect hardware firsthand, book counter pickups or explore territory rights.',
    highlight_points: [
      'Hands-on hardware walkthrough across panels, inverters & BOS',
      'Zero-stockout regional inventory support & local delivery',
      'Territory protection & district marketing support for partners'
    ],
    cta_text: 'Explore Franchise & Store Hub →',
    destination_url: 'https://franchise.solarkits.in/?utm_source=solarkits_franchise',
    primary_color: '#1e40af',
    accent_color: '#d97706',
    wa_header_text: '🏬 SolarKits Franchise Store & Hub Desk',
    wa_body: 'Namaste {{name}},\n\nVisit our authorized regional depot or explore franchise partnership opportunities in *{{state_name}}*.\n\n🏢 Inspect Live Kits & BOS\n💬 Franchise Desk: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER
  }
];

const findSubHeadingPreset = (key) =>
  SUB_HEADING_CATALOG.find((s) => s.key === key) || SUB_HEADING_CATALOG[0];

const pickSubHeadingsForPurpose = (keys = []) =>
  keys.map((k) => ({ ...findSubHeadingPreset(k) }));

const DEFAULT_PURPOSE_CONFIGS = [
  {
    purpose_id: 'seasonal_coupon',
    label: 'Discount Coupon & Promotional Offer',
    description: 'Distribute time-bound discount coupon vouchers for eligible solar combo kits',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_sales_leads', 'epc_signup_leads', 'franchisee_leads'],
    default_cta: 'apply_coupon',
    default_sub_heading: 'Marketing & Promotional',
    hero_banner_url: BANNER_ASSETS.three_systems,
    subject_prefix: 'Exclusive Coupon Inside:',
    email_heading: 'Unlock Instant Savings on Verified Solar Combo Kits!',
    hero_subtitle: 'Apply your exclusive SolarKits voucher at checkout to lock special promotional pricing across ready-to-dispatch systems.',
    promo_badge: 'LIMITED-TIME VOUCHER • CLAIM YOUR COUPON',
    body_intro: 'Dear {{name}}, use voucher code {{coupon_code}} on eligible kits in {{state_name}} before the offer expires.',
    highlight_points: [
      'Instant GST-compliant discount applied on eligible combo kits',
      'Valid for single-use EPC partner redemption per verified GSTIN',
      'Same-day stock reservation from regional depots'
    ],
    cta_text: 'Apply Coupon & Claim Kit Offer',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_marketing&utm_campaign=seasonal_coupon',
    cta_buttons: [
      {
        button_key: 'apply_coupon_offer',
        label: 'Apply Coupon & Claim Kit Offer',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_marketing&utm_campaign=seasonal_coupon',
        link_source: 'kit_page',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'whatsapp_coupon',
        label: 'Redeem Coupon on WhatsApp →',
        button_type: 'whatsapp',
        target_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20want%20to%20redeem%20campaign%20coupon`,
        link_source: 'whatsapp_desk',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'area_kits',
        widget_type: 'kits_selector',
        title: 'Live In-Stock Solar Combo Kits (Serving Warehouse & Cluster Filtered)',
        subtitle: 'Select eligible solar combo kits & volume MOQ slabs for this coupon offer',
        badge_text: 'Warehouse Combo Kits',
        data_source: 'warehouse_combo_kits',
        config: { allow_moq_selection: true, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'coupon_offer_master',
        widget_type: 'offer_coupon_selector',
        title: 'OfferMaster Promotional Coupon & Single-Use Rules',
        subtitle: 'Attach an existing OfferMaster coupon or generate a new campaign voucher',
        badge_text: 'OfferMaster DB',
        data_source: 'offer_masters',
        config: {
          allow_single_use_toggle: true,
          allow_custom_voucher_code: true,
          code_label: 'Campaign Coupon Code *',
          discount_label: 'Discount Value (₹) *'
        },
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'kits_sold',
      target_label: 'Target Solar Kits Sold / Coupon Redemptions',
      require_kit_target: true
    },
    primary_color: '#7c3aed',
    accent_color: '#ea580c',
    wa_header_text: '🎟️ Exclusive SolarKits Discount Voucher',
    wa_body: 'Hello {{name}},\n\nSave extra on *{{kit_name}}* with your exclusive voucher *{{coupon_code}}* valid for {{company}}!\n\n👉 Redeem online or WhatsApp https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['marketing_promotional', 'pm_surya_ghar_yojana', 'commercial_bulk_sales']),
    is_system_default: true,
    sort_order: 1
  },
  {
    purpose_id: 'sales',
    label: 'Kit Sales & Repeat Orders',
    description: 'Direct commercial kit sales, restocking, and repeat EPC orders',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_sales_leads', 'epc_signup_leads'],
    default_cta: 'order_now',
    default_sub_heading: 'Commercial / Bulk Sales',
    hero_banner_url: BANNER_ASSETS.commercial_kits,
    subject_prefix: 'Ready Stock & Partner Pricing:',
    email_heading: 'Restock Ready-to-Install SolarKits with Fast Depot Dispatch',
    hero_subtitle: 'Pre-configured 2 kW to 100 kW solar combo kits packed with matched inverters, ALMM panels & BOS hardware.',
    promo_badge: 'DIRECT KIT SALES • IN-STOCK DISPATCH',
    body_intro: 'Keep your installation crews moving this month in {{state_name}} with factory-matched kits stocked near you.',
    highlight_points: [
      'Single invoice & unified logistics for modules, inverters & BOS',
      'Priority dispatch for verified repeat EPC accounts',
      'Dedicated technical support at +91 77779 39842'
    ],
    cta_text: 'Order Wholesale Kits Online',
    destination_url: 'https://store.solarkits.in/shop?utm_source=solarkits_marketing&utm_campaign=kit_sales',
    cta_buttons: [
      {
        button_key: 'order_wholesale_kits',
        label: 'Order Wholesale Kits Online',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/shop?utm_source=solarkits_marketing&utm_campaign=kit_sales',
        link_source: 'kit_page',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'view_commercial_slabs',
        label: 'View Commercial Slab Rates →',
        button_type: 'secondary',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?category=commercial',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'sales_kits',
        widget_type: 'kits_selector',
        title: 'Allocate Commercial & Direct-Sales Combo Kits',
        subtitle: 'Select ready stock solar kits & wholesale MOQ batches from serving warehouses',
        badge_text: 'Direct Wholesale',
        data_source: 'warehouse_combo_kits',
        config: { allow_moq_selection: true, show_wholesale_terms: true },
        is_enabled: true,
        sort_order: 1
      }
    ],
    step5_goal_config: {
      conversion_unit: 'kits_sold',
      target_label: 'Target Solar Kits Sold',
      require_kit_target: true
    },
    primary_color: '#1E3A8A',
    accent_color: '#ea580c',
    wa_header_text: '⚡ Ready SolarKits Inventory — Fast Dispatch',
    wa_body: 'Hello {{name}},\n\nFresh stock of *{{kit_name}}* is available at *{{price}}* for immediate dispatch to {{company}}.\n\nBook allocation directly: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['commercial_bulk_sales', 'transactional_order_dispatch', 'marketing_promotional']),
    is_system_default: true,
    sort_order: 2
  },
  {
    purpose_id: 'govt_tender_promotion',
    label: 'Government & PSU Tender Kits Promotion',
    description: 'Promote state-specific approved PM Surya Ghar DCR & Govt/PSU tender kits',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_sales_leads', 'epc_signup_leads'],
    default_cta: 'get_quote',
    default_sub_heading: 'PM Surya Ghar Yojana (Residential Subsidy)',
    hero_banner_url: BANNER_ASSETS.pm_surya_ghar,
    subject_prefix: 'PM Surya Ghar & DCR Kits:',
    email_heading: 'PM Surya Ghar & Govt Tender DCR Solar Kits — Ready to Dispatch',
    hero_subtitle: 'MNRE, ALMM & 100% DCR compliant residential and institutional solar kits engineered for fast portal verification & subsidy release.',
    promo_badge: 'PM SURYA GHAR YOJANA • 100% DCR & ALMM CERTIFIED',
    body_intro: 'Empower households & PSU tenders across {{state_name}} with pre-tested Made-in-India DCR kits including serial documentation & BOS.',
    highlight_points: [
      '100% DCR cells & ALMM modules compliant with PM Surya Ghar Portal',
      'Complete net-metering ready ACDB/DCDB & earthing balance of system',
      'Fast dispatch across Gujarat, Maharashtra, Rajasthan & regional depots'
    ],
    cta_text: 'Explore Govt & PM Surya Ghar Kits',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_govt_scheme',
    cta_buttons: [
      {
        button_key: 'explore_govt_kits',
        label: 'Explore Govt & PM Surya Ghar Kits',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_govt_scheme',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'request_tender_quote',
        label: 'Get Govt Tender DCR Quote →',
        button_type: 'whatsapp',
        target_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20need%20a%20Govt%20Tender%20DCR%20Quote`,
        link_source: 'whatsapp_desk',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'govt_tender_kits',
        widget_type: 'kits_selector',
        title: 'Government, PSU & PM Surya Ghar Approved DCR Kits',
        subtitle: 'Filtered dynamically from live Govt Tender Configurations by selected States',
        badge_text: 'MNRE DCR / ALMM',
        data_source: 'govt_tender_configs',
        filters: { state_filtered: true },
        config: { allow_moq_selection: true, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 1
      }
    ],
    step5_goal_config: {
      conversion_unit: 'kits_sold',
      target_label: 'Target Tender DCR Kits Allocated',
      require_kit_target: true
    },
    primary_color: '#1E3A8A',
    accent_color: '#f97316',
    wa_header_text: '☀️ PM Surya Ghar & Govt Tender DCR SolarKits',
    wa_body: 'Namaste {{name}},\n\nOrder 100% MNRE DCR & ALMM approved *{{kit_name}}* for PM Surya Ghar subsidy & PSU tenders in *{{state_name}}*.\n\n📄 Full DCR Certificates Included\n💬 Quote on WhatsApp: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['pm_surya_ghar_yojana', 'govt_psu_tender_kits', 'commercial_bulk_sales']),
    is_system_default: true,
    sort_order: 3
  },
  {
    purpose_id: 'lead_generation',
    label: 'Lead Generation & Bulk Inquiries',
    description: 'Capture new EPC inquiries, bulk BOM requirements & project quotations',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'],
    default_cta: 'get_quote',
    default_sub_heading: 'Commercial / Bulk Sales',
    hero_banner_url: BANNER_ASSETS.commercial_kits,
    subject_prefix: 'Request Custom Solar BOM:',
    email_heading: 'Planning a Solar Installation? Get Your Engineered Kit Quote Today',
    hero_subtitle: 'Share your kW requirement or tender BOM and receive a custom SolarKits configuration with live regional depot pricing.',
    promo_badge: 'BULK & PROJECT INQUIRY • FAST BDE QUOTE',
    body_intro: 'Whether you are scoping 3 kW residential lots or 50+ kW industrial projects, our engineering desk builds optimized BOM kits for {{company}}.',
    highlight_points: [
      'Same-day custom BOM & turnkey combo pricing from regional engineers',
      'Zero hidden procurement headaches — single verified dispatch',
      'Direct WhatsApp engineering assistance (+91 77779 39842)'
    ],
    cta_text: 'Fill EPC Bulk & Lead Form',
    destination_url: 'https://store.solarkits.in/#bulk-inquiry',
    cta_buttons: [
      {
        button_key: 'bulk_order_inquiry_form',
        label: 'Fill EPC Bulk & Lead Form',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/#bulk-inquiry',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'request_partner_quote',
        label: 'Visit EPC & SolarKits Store',
        button_type: 'secondary',
        target_url: 'https://store.solarkits.in',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'franchise_lead_form',
        label: 'Fill Franchise Lead Form',
        button_type: 'primary',
        target_url: 'https://franchise.solarkits.in/#partner-consultation',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'franchise_website',
        label: 'Visit Franchise Website',
        button_type: 'secondary',
        target_url: 'https://franchise.solarkits.in',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'whatsapp_bom',
        label: 'Chat With Engineering Desk',
        button_type: 'whatsapp',
        target_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20want%20a%20custom%20kit%20quote`,
        link_source: 'whatsapp_desk',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'lead_capture_form',
        widget_type: 'datasheet_brochure_picker',
        title: 'Lead Generation Capture Form & Custom BOM Spotlight',
        subtitle: 'Attach a brochure / technical datasheet or highlight featured combo kits in inquiry CTA',
        badge_text: 'Lead Capture',
        data_source: 'website_form_mappings',
        config: { show_form_mappings: true },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'lead_highlight_kits',
        widget_type: 'kits_selector',
        title: 'Featured Combo Kits (Optional BOM Showcase)',
        subtitle: 'Highlight sample systems for prospect inquiries',
        badge_text: 'Optional Showcase',
        data_source: 'all_kits',
        config: { allow_moq_selection: false, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'leads_generated',
      target_label: 'Target Qualified Inquiries / Leads',
      require_kit_target: false
    },
    primary_color: '#0369a1',
    accent_color: '#f59e0b',
    wa_header_text: '📋 Custom Solar BOM & Project Quote Desk',
    wa_body: 'Hello {{name}},\n\nShare your monthly kW demand for *{{company}}* and get an engineered SolarKits bulk quote with warehouse availability.\n\nReply directly or call +91 77779 39842.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['commercial_bulk_sales', 'govt_psu_tender_kits', 'pm_surya_ghar_yojana']),
    is_system_default: true,
    sort_order: 4
  },
  {
    purpose_id: 'epc_onboarding',
    label: 'EPC Onboarding & KYC Verification Drive',
    description: 'Accelerate GSTIN KYC verification & onboarding for registered EPC contractors',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_signup_leads', 'franchisee_leads'],
    default_cta: 'whatsapp_chat',
    default_sub_heading: 'EPC Onboarding & KYC Verification',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Activate Your EPC Account:',
    email_heading: 'Verify Your SolarKits EPC Account & Unlock Partner Pricing',
    hero_subtitle: 'Join verified solar EPC contractors sourcing pre-engineered combo kits with GST billing and nationwide warehouse backing.',
    promo_badge: 'EPC PARTNER ONBOARDING • KYC ACTIVATION',
    body_intro: 'Hi {{name}}, your SolarKits portal profile for {{company}} is ready for KYC verification. Activate full B2B checkout & coupon privileges today.',
    highlight_points: [
      'Unlock Verified EPC wholesale price tiers & coupon codes',
      'Generate branded customer solar quotes directly inside your portal',
      'Dedicated relationship manager support (+91 77779 39842)'
    ],
    cta_text: 'Complete EPC KYC',
    destination_url: 'https://store.solarkits.in/?action=kyc&utm_source=solarkits_onboarding',
    cta_buttons: [
      {
        button_key: 'complete_kyc',
        label: 'Complete EPC KYC',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/?action=kyc&utm_source=solarkits_onboarding',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'epc_signup_portal',
        label: 'EPC Partner Sign Up (Create Account)',
        button_type: 'secondary',
        target_url: 'https://store.solarkits.in/auth/signup',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'fill_epc_lead_form',
        label: 'Fill Form',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/#bulk-inquiry',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'kyc_whatsapp',
        label: 'Need KYC Help? Chat on WhatsApp',
        button_type: 'whatsapp',
        target_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20need%20help%20with%20EPC%20KYC%20onboarding`,
        link_source: 'whatsapp_desk',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'onboarding_kyc_incentives',
        widget_type: 'onboarding_checklist',
        title: 'New EPC Contractor Onboarding, KYC Verification & Welcome Bonus',
        subtitle: 'Configure welcome voucher, GST/KYC bonus credit, and onboarding enablement checklist',
        badge_text: 'Partner Acquisition',
        data_source: 'admin_checklist',
        config: {
          code_label: 'Welcome / KYC Incentive Code',
          discount_label: 'First-Order / KYC Wallet Bonus (₹)',
          default_code: 'KYCVERIFIED1000',
          default_bonus: 1000,
          default_kyc_url: 'https://store.solarkits.in/auth/signup',
          checklist_items: [
            'Automated KYC & GST Verification Link Included',
            'Dedicated Regional Cluster BDE Support Assigned'
          ]
        },
        is_enabled: true,
        sort_order: 1
      }
    ],
    step5_goal_config: {
      conversion_unit: 'epc_signups',
      target_label: 'Target EPC Sign-ups / KYC Verifications',
      require_kit_target: false
    },
    primary_color: '#065f46',
    accent_color: '#10b981',
    wa_header_text: '🤝 SolarKits EPC Onboarding & KYC Desk',
    wa_body: 'Welcome {{name}}!\n\nComplete GSTIN KYC verification for *{{company}}* to unlock Verified EPC pricing, instant quotes & coupon privileges.\n\n💬 Need KYC support? Chat now: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['epc_onboarding_kyc', 'franchise_store_partner', 'transactional_order_dispatch']),
    is_system_default: true,
    sort_order: 5
  },
  {
    purpose_id: 'store_visits',
    label: 'Franchisee Store Visits',
    description: 'Drive local EPC & buyer footfall to regional SolarKits franchise stores & depots',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'],
    default_cta: 'get_quote',
    default_sub_heading: 'Franchise Store & Territory Partner',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Visit SolarKits Near You:',
    email_heading: 'Experience Pre-Wired SolarKits Firsthand at Your Regional Hub',
    hero_subtitle: 'Walk into an authorized SolarKits franchise store or regional warehouse to inspect panels, hybrid inverters & BOS kits in person.',
    promo_badge: 'REGIONAL STORE & DEPOT WALK-IN',
    body_intro: 'Meet our regional engineering team serving {{state_name}}, compare kit hardware side by side, and unlock walk-in booking benefits.',
    highlight_points: [
      'Inspect physical ACDB/DCDB enclosures & Tier-1 component quality',
      'Collect instant printed catalogs, datasheets & dealer rate cards',
      'Book same-day pickup or local delivery directly at the counter'
    ],
    cta_text: 'Book Depot / Store Walk-in Visit',
    destination_url: 'https://franchise.solarkits.in',
    cta_buttons: [
      {
        button_key: 'book_store_visit',
        label: 'Visit Franchise Website',
        button_type: 'primary',
        target_url: 'https://franchise.solarkits.in',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'apply_authorized_franchise',
        label: 'Fill Franchise Lead Form',
        button_type: 'secondary',
        target_url: 'https://franchise.solarkits.in/#partner-consultation',
        link_source: 'website_form',
        open_in_new_tab: true,
        is_default: false
      },
      {
        button_key: 'call_store_desk',
        label: 'Call Franchise / Store Desk',
        button_type: 'call',
        target_url: `tel:+${DEFAULT_WA_NUMBER}`,
        link_source: 'platform_link',
        open_in_new_tab: false,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'store_walkin_voucher',
        widget_type: 'incentive_voucher_fields',
        title: 'Franchise Store Footfall & Walk-in Pickup Voucher',
        subtitle: 'Offer a walk-in pickup credit voucher redeemable at regional stores',
        badge_text: 'Depot Pickup Incentive',
        data_source: 'manual_voucher',
        config: {
          code_label: 'Store Walk-in Voucher Code *',
          discount_label: 'Counter Pickup Credit (₹) *',
          show_expiry: true,
          default_code: 'STOREVISIT2000',
          default_discount: 2000
        },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'participating_depots',
        widget_type: 'depot_showcase',
        title: 'Participating Regional Warehouses & Franchise Depots',
        subtitle: 'Auto-resolved from live Company Warehouses serving the selected area',
        badge_text: 'Live Warehouses DB',
        data_source: 'serving_warehouses',
        config: {},
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'store_visits',
      target_label: 'Target Store / Depot Walk-ins',
      require_kit_target: false
    },
    primary_color: '#1e40af',
    accent_color: '#d97706',
    wa_header_text: '🏬 Visit Your Regional SolarKits Depot / Store',
    wa_body: 'Hello {{name}},\n\nVisit your nearby SolarKits franchise depot in *{{state_name}}* to inspect live hardware & book stock directly.\n\n📍 Call/WhatsApp +91 77779 39842 for directions & store timings.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['franchise_store_partner', 'marketing_promotional']),
    is_system_default: true,
    sort_order: 6
  },
  {
    purpose_id: 'product_promotion',
    label: 'Product Promotion & Awareness',
    description: 'Highlight new TOPCon bifacial modules, hybrid inverters, and turnkey combo systems',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_sales_leads', 'epc_signup_leads', 'franchisee_leads'],
    default_cta: 'view_kit',
    default_sub_heading: 'Marketing & Promotional',
    hero_banner_url: BANNER_ASSETS.three_systems,
    subject_prefix: 'New SolarKits Showcase:',
    email_heading: 'Three Systems. One Platform. Built for Every Solar Load.',
    hero_subtitle: 'Explore On-Grid, Hybrid Storage, and Off-Grid Pre-Engineered Combo Kits delivered with complete BOS & warranty traceability.',
    promo_badge: 'PRODUCT SPOTLIGHT • TIER-1 COMBO HARDWARE',
    body_intro: 'Discover why leading solar installers standardize on SolarKits ready-to-wire assemblies for faster commissioning and fewer site callbacks.',
    highlight_points: [
      'Engineered matching across PV modules, inverters & surge protection',
      'Download complete technical datasheets & warranty schedules',
      'Available across multiple kW slabs in {{state_name}}'
    ],
    cta_text: 'Explore SolarKits Innovations & Datasheets',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_product_promo',
    cta_buttons: [
      {
        button_key: 'explore_datasheets',
        label: 'Explore SolarKits Innovations & Datasheets',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_product_promo',
        link_source: 'kit_page',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'download_brochure',
        label: 'Download Technical Brochure PDF',
        button_type: 'brochure',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?view=datasheet',
        link_source: 'brochure',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'tech_datasheet',
        widget_type: 'datasheet_brochure_picker',
        title: 'Product Showcase & Technical Datasheet Attachment',
        subtitle: 'Attach product specs PDF / brochure download URL for promotional campaign CTA',
        badge_text: 'Tech Showcase',
        data_source: 'marketing_templates_assets',
        config: { show_form_mappings: false },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'showcase_kits',
        widget_type: 'kits_selector',
        title: 'Spotlight Solar Kits Lineup',
        subtitle: 'Select featured combo kits to embed inside campaign templates',
        badge_text: 'Catalog Kits',
        data_source: 'all_kits',
        config: { allow_moq_selection: false, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'kits_sold',
      target_label: 'Target Product Inquiries / Orders',
      require_kit_target: true
    },
    primary_color: '#1E3A8A',
    accent_color: '#ea580c',
    wa_header_text: '🌟 SolarKits Product Spotlight',
    wa_body: 'Hello {{name}},\n\nExplore our latest *{{kit_name}}* — factory-matched Tier-1 modules + inverter + complete BOS for rapid installation.\n\nView specs & pricing 👇\n💬 https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['marketing_promotional', 'pm_surya_ghar_yojana', 'commercial_bulk_sales']),
    is_system_default: true,
    sort_order: 7
  },
  {
    purpose_id: 'add_to_cart',
    label: 'Add to Cart & Quotation Push',
    description: 'Follow up with ready buyers to lock cart reservations & confirm quotes',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_sales_leads'],
    default_cta: 'order_now',
    default_sub_heading: 'Transactional / Order & Dispatch Update',
    hero_banner_url: BANNER_ASSETS.commercial_kits,
    subject_prefix: 'Complete Your Kit Order:',
    email_heading: 'Your SolarKits Configuration Is Waiting — Confirm Dispatch Today',
    hero_subtitle: 'Lock current warehouse stock and pricing before regional inventory rotates. Instant online checkout or WhatsApp PO confirmation.',
    promo_badge: 'QUOTE & CART REMINDER • RESERVE STOCK NOW',
    body_intro: 'Hi {{name}}, complete your SolarKits order or quotation for {{company}} to guarantee allocation from our active warehouse.',
    highlight_points: [
      'Hold current kit rates and priority dispatch slot',
      'Apply available EPC discount coupon codes at checkout',
      'Need invoice changes? Speak with +91 77779 39842'
    ],
    cta_text: 'Complete Cart & Checkout',
    destination_url: 'https://store.solarkits.in/cart?utm_source=solarkits_cart_push',
    cta_buttons: [
      {
        button_key: 'complete_cart_checkout',
        label: 'Complete Cart & Checkout',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/cart?utm_source=solarkits_cart_push',
        link_source: 'platform_link',
        open_in_new_tab: true,
        is_default: true
      }
    ],
    step3_widgets: [
      {
        widget_key: 'cart_recovery_incentive',
        widget_type: 'incentive_voucher_fields',
        title: 'Abandoned Cart Recovery & Direct Quotation Push',
        subtitle: 'Offer checkout recovery code & discount to convert pending carts/quotations',
        badge_text: 'Cart Push',
        data_source: 'manual_voucher',
        config: {
          code_label: 'Cart Recovery Code *',
          discount_label: 'Cart Checkout Discount Value (₹) *',
          show_expiry: true,
          default_code: 'CARTBOOST2500',
          default_discount: 2500
        },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'cart_kits',
        widget_type: 'kits_selector',
        title: 'Recommended / Carted Solar Combo Kits',
        subtitle: 'Optionally select combo kits to pre-fill checkout recovery templates',
        badge_text: 'Warehouse Kits',
        data_source: 'warehouse_combo_kits',
        config: { allow_moq_selection: true, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'cart_checkouts',
      target_label: 'Target Cart & Quote Recoveries',
      require_kit_target: true
    },
    primary_color: '#0f172a',
    accent_color: '#e11d48',
    wa_header_text: '🛒 Complete Your Pending SolarKits Order',
    wa_body: 'Hi {{name}},\n\nYour selected *{{kit_name}}* is ready for reservation at *{{price}}*.\n\nComplete checkout today or reply on WhatsApp (+91 77779 39842) for fast PO processing.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['transactional_order_dispatch', 'commercial_bulk_sales', 'marketing_promotional']),
    is_system_default: true,
    sort_order: 8
  },
  {
    purpose_id: 'epc_activation',
    label: 'Inactive EPC Reactivation',
    description: 'Re-engage dormant EPC contractors with fresh stock updates & incentive offers',
    applicable_panels: ['epc_marketing', 'lead_marketing'],
    applicable_lead_segments: ['epc_signup_leads', 'epc_sales_leads'],
    default_cta: 'apply_coupon',
    default_sub_heading: 'Marketing & Promotional',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Welcome Back to SolarKits:',
    email_heading: 'We Upgraded Our Depot Stock — Come Back to Faster Solar Fulfillment!',
    hero_subtitle: 'New Tier-1 DCR & commercial kits, lower MOQ options, and special comeback vouchers are now active for your account.',
    promo_badge: 'EPC PARTNER REACTIVATION • COMEBACK PRIVILEGES',
    body_intro: 'Dear {{name}}, it has been a while since your last order for {{company}}. Explore our newest combo kits and claim a partner comeback offer.',
    highlight_points: [
      'Fresh regional stock with faster dispatch SLAs across {{state_name}}',
      'Updated PM Surya Ghar DCR kits + C&I commercial bundles',
      'Dedicated reactivation support at +91 77779 39842'
    ],
    cta_text: 'Claim Win-Back Wallet Credit',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_reactivation',
    cta_buttons: [
      {
        button_key: 'claim_winback',
        label: 'Claim Win-Back Wallet Credit',
        button_type: 'primary',
        target_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_reactivation',
        link_source: 'kit_page',
        open_in_new_tab: true,
        is_default: true
      },
      {
        button_key: 'whatsapp_reactivate',
        label: 'Connect with Account Manager',
        button_type: 'whatsapp',
        target_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20want%20to%20claim%20our%20EPC%20comeback%20credit`,
        link_source: 'whatsapp_desk',
        open_in_new_tab: true,
        is_default: false
      }
    ],
    step3_widgets: [
      {
        widget_key: 'winback_voucher',
        widget_type: 'incentive_voucher_fields',
        title: 'Inactive EPC Contractor Reactivation & Win-Back Drive',
        subtitle: 'Assign comeback wallet credits / win-back coupon codes to dormant partners',
        badge_text: 'Win-Back',
        data_source: 'manual_voucher',
        config: {
          code_label: 'Win-Back Voucher Code *',
          discount_label: 'Special Comeback Credit (₹) *',
          show_expiry: true,
          default_code: 'COMEBACK5000',
          default_discount: 5000
        },
        is_enabled: true,
        sort_order: 1
      },
      {
        widget_key: 'winback_kits',
        widget_type: 'kits_selector',
        title: 'New Arrivals to Reactivate Orders',
        subtitle: 'Optionally select new stock kits for dormant partners',
        badge_text: 'Optional Kits',
        data_source: 'all_kits',
        config: { allow_moq_selection: true, show_wholesale_terms: false },
        is_enabled: true,
        sort_order: 2
      }
    ],
    step5_goal_config: {
      conversion_unit: 'kits_sold',
      target_label: 'Target Reactivated Orders',
      require_kit_target: true
    },
    primary_color: '#4338ca',
    accent_color: '#f59e0b',
    wa_header_text: '👋 We Miss Working With {{company}}!',
    wa_body: 'Hello {{name}},\n\nNew DCR & commercial *{{kit_name}}* stock has arrived near {{state_name}}! Enjoy comeback partner support on your next order.\n\n🎟️ Code: *{{coupon_code}}*\n💬 Connect: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose(['marketing_promotional', 'pm_surya_ghar_yojana', 'epc_onboarding_kyc']),
    is_system_default: true,
    sort_order: 9
  }
];

let seededDefaultsOnce = false;
let seededPlatformOnce = false;
let ensureDefaultsInFlight = null;
let ensurePlatformInFlight = null;

const DEFAULT_AUTOMATION_RULES = [
  {
    rule_id: 'journey_epc_onboarding',
    title: '1. EPC Onboarding & GSTIN Drive',
    description: 'New EPC lead ko Sign-Up invite bhejein, 48h me incomplete GSTIN reminder aur Day 5 par support desk follow-up.',
    trigger_event: 'Campaign Launch / New EPC Lead',
    channel: 'Email + WhatsApp',
    action: 'Auto-stops as soon as EPC Sign-Up & GSTIN completes',
    delay: 'Day 0 → 48h → Day 5',
    goal_event: 'epc_signup',
    is_active: true,
    steps: [
      { step_order: 2, step_name: 'Incomplete Profile / GSTIN Reminder', required_previous_step_event: 'cta_clicked', channel: 'both', delay_value: 48, delay_unit: 'hours', delay_minutes: 2880, is_enabled: true },
      { step_order: 3, step_name: 'EPC Onboarding Support Desk', required_previous_step_event: 'epc_signup', channel: 'whatsapp', delay_value: 5, delay_unit: 'days', delay_minutes: 7200, is_enabled: true }
    ]
  },
  {
    rule_id: 'journey_welcome_first_order',
    title: '2. Welcome → First-Order Conversion',
    description: 'Registered EPC ko Store welcome, 72h baad 1/2/3kW kit suggestion aur Day 5 par first-order encouragement.',
    trigger_event: 'EPC Registration Completed',
    channel: 'Email + WhatsApp',
    action: 'Auto-stops when first order is placed',
    delay: 'Instant → 72h → Day 5',
    goal_event: 'order_completed',
    is_active: true,
    steps: [
      { step_order: 2, step_name: '1kW / 2kW / 3kW Kit Recommendation', required_previous_step_event: 'store_visit', channel: 'both', delay_value: 72, delay_unit: 'hours', delay_minutes: 4320, is_enabled: true },
      { step_order: 3, step_name: 'First-Order Encouragement Nudge', required_previous_step_event: 'add_to_cart', channel: 'whatsapp', delay_value: 5, delay_unit: 'days', delay_minutes: 7200, is_enabled: true }
    ]
  },
  {
    rule_id: 'journey_cart_recovery',
    title: '3. Kit Sales → Pending Cart Recovery',
    description: '1/2/3kW Kit promo ke baad 24h me cart reminder aur 72h me special coupon offer nudge.',
    trigger_event: 'Cart Abandoned for 24 Hours',
    channel: 'WhatsApp + Email',
    action: 'Auto-stops when checkout completes',
    delay: 'Day 0 → 24h → 72h',
    goal_event: 'order_completed',
    is_active: true,
    steps: [
      { step_order: 2, step_name: 'Pending Cart Reminder (24h)', required_previous_step_event: 'add_to_cart', channel: 'both', delay_value: 24, delay_unit: 'hours', delay_minutes: 1440, is_enabled: true },
      { step_order: 3, step_name: 'Special Coupon Closing Nudge (72h)', required_previous_step_event: 'add_to_cart', channel: 'whatsapp', delay_value: 72, delay_unit: 'hours', delay_minutes: 4320, is_enabled: true }
    ]
  },
  {
    rule_id: 'journey_pm_surya_ghar',
    title: '4. PM Surya Ghar & Govt Tender Follow-Up',
    description: 'MNRE DCR & ALMM kit promo ke baad 48h me BDE call aur regional warehouse stock follow-up.',
    trigger_event: 'PM Surya Ghar / Tender Click',
    channel: 'Email + WhatsApp',
    action: 'Auto-stops on order or tender confirmation',
    delay: 'Day 0 → 48h',
    goal_event: 'order_completed',
    is_active: true,
    steps: [
      { step_order: 2, step_name: 'MNRE DCR Stock & BDE Follow-Up', required_previous_step_event: 'cta_clicked', channel: 'both', delay_value: 48, delay_unit: 'hours', delay_minutes: 2880, is_enabled: true }
    ]
  }
];

const ensureDefaultPlatformConfig = async () => {
  if (seededPlatformOnce) return;
  if (ensurePlatformInFlight) return ensurePlatformInFlight;
  ensurePlatformInFlight = (async () => {
    try {
      const existing = await MarketingPlatformConfig.findOne({ config_key: 'global' }).lean();
      if (!existing) {
        await MarketingPlatformConfig.create({
          config_key: 'global',
          brand_name: 'SolarKits India',
          brand_email: 'marketing@solarkits.in',
          contact_phone: DEFAULT_PHONE_DISPLAY,
          whatsapp_number: DEFAULT_WA_NUMBER,
          website_url: 'https://solarkits.in',
          store_url: 'https://store.solarkits.in/preconfigured-combo-kit',
          franchise_url: 'https://franchise.solarkits.in',
          platform_links: STARTER_PLATFORM_LINKS,
          banner_assets: STARTER_BANNER_ASSETS,
          trust_metrics: [],
          automation_rules: DEFAULT_AUTOMATION_RULES,
          lead_automation_rules: DEFAULT_AUTOMATION_RULES,
          notification_configs: [
            {
              notif_id: 'notif_launch',
              title: 'Campaign Launch & Activation Confirmation',
              description: 'Real-time alert when any marketing campaign is launched or scheduled.',
              severity: 'Info',
              in_app: true,
              email: true,
              whatsapp: false,
              recipients: 'Super Admin, Campaign Manager',
              enabled: true
            },
            {
              notif_id: 'notif_api_health',
              title: 'WhatsApp / Email Sender Disconnect Alert',
              description: 'Critical alert when Meta Cloud API token expires or SMTP delivery fails.',
              severity: 'Critical',
              in_app: true,
              email: true,
              whatsapp: true,
              recipients: 'Super Admin, Tech Ops',
              enabled: true
            },
            {
              notif_id: 'notif_bounce_threshold',
              title: 'High Bounce Rate Warning (>5.0%)',
              description: 'Notifies campaign owners when email or WhatsApp failure exceeds 5%.',
              severity: 'Warning',
              in_app: true,
              email: true,
              whatsapp: false,
              recipients: 'Super Admin, Campaign Manager',
              enabled: true
            }
          ]
        });
      } else {
        // Non-destructively append any newly added starter links missing from existing DB config
        const existingLinks = Array.isArray(existing.platform_links) ? existing.platform_links : [];
        const existingKeys = new Set(existingLinks.map((l) => l.link_key));
        const missingLinks = STARTER_PLATFORM_LINKS.filter((l) => !existingKeys.has(l.link_key));
        const patch = {};
        if (missingLinks.length > 0) {
          patch.platform_links = [...existingLinks, ...missingLinks];
        }
        // Non-destructively seed the 4 Lead Marketing automation series if not yet initialized
        if (!Array.isArray(existing.lead_automation_rules) || existing.lead_automation_rules.length === 0) {
          const sourceRules = Array.isArray(existing.automation_rules) && existing.automation_rules.length > 0
            ? existing.automation_rules
            : DEFAULT_AUTOMATION_RULES;
          patch.lead_automation_rules = sourceRules;
        }
        if (Object.keys(patch).length > 0) {
          await MarketingPlatformConfig.updateOne(
            { _id: existing._id },
            { $set: patch }
          ).catch(() => { });
        }
      }
      seededPlatformOnce = true;
    } catch (err) {
      console.warn('[PlatformConfig] Default ensure warning:', err.message);
    } finally {
      ensurePlatformInFlight = null;
    }
  })();
  return ensurePlatformInFlight;
};

const ensureDefaultPurposeConfigs = async () => {
  if (seededDefaultsOnce) return;
  if (ensureDefaultsInFlight) return ensureDefaultsInFlight;
  ensureDefaultsInFlight = (async () => {
    try {
      const existingDocs = await MarketingPurposeConfig.find({}).lean();
      if (existingDocs.length === 0) {
        await MarketingPurposeConfig.insertMany(DEFAULT_PURPOSE_CONFIGS, { ordered: false }).catch(() => { });
      } else {
        // Non-destructively upgrade legacy DB docs lacking Step-3 widget or multi-CTA config
        const defById = new Map(DEFAULT_PURPOSE_CONFIGS.map((d) => [d.purpose_id, d]));
        const bulkOps = [];
        for (const doc of existingDocs) {
          const def = defById.get(doc.purpose_id);
          if (!def) continue;
          const patch = {};
          if (!Array.isArray(doc.cta_buttons) || doc.cta_buttons.length === 0) {
            patch.cta_buttons = def.cta_buttons;
          }
          if (!Array.isArray(doc.step3_widgets) || doc.step3_widgets.length === 0) {
            patch.step3_widgets = def.step3_widgets;
          }
          if (!doc.step5_goal_config || !doc.step5_goal_config.conversion_unit) {
            patch.step5_goal_config = def.step5_goal_config;
          }
          if (!Array.isArray(doc.applicable_panels) || doc.applicable_panels.length === 0) {
            patch.applicable_panels = def.applicable_panels;
          }
          if (!Array.isArray(doc.applicable_epc_groups) || doc.applicable_epc_groups.length === 0) {
            patch.applicable_epc_groups = def.applicable_epc_groups || ['registered', 'verified', 'buyer'];
          }
          if (!Array.isArray(doc.applicable_lead_segments) || doc.applicable_lead_segments.length === 0) {
            patch.applicable_lead_segments = def.applicable_lead_segments;
          }
          // Non-destructively ensure new screenshot CTAs exist & migrate legacy /epc-lead-form or old franchise URLs
          if (Array.isArray(doc.cta_buttons) && doc.cta_buttons.length > 0 && Array.isArray(def.cta_buttons)) {
            const normUrl = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
            let updatedButtons = doc.cta_buttons.map((b) => {
              const urlStr = String(b.target_url || '');
              if (urlStr.includes('/epc-lead-form')) {
                return { ...b, target_url: 'https://store.solarkits.in/#bulk-inquiry' };
              }
              if (
                doc.purpose_id === 'store_visits' &&
                b.button_key === 'apply_authorized_franchise' &&
                normUrl(urlStr) === 'https://franchise.solarkits.in'
              ) {
                return { ...b, target_url: 'https://franchise.solarkits.in/#partner-consultation' };
              }
              if (doc.purpose_id === 'lead_generation' && b.button_key === 'request_partner_quote' && urlStr.includes('solarkits.in/solar-kits')) {
                return { ...b, label: 'Visit EPC & SolarKits Store', target_url: 'https://store.solarkits.in' };
              }
              if (doc.purpose_id === 'lead_generation' && b.button_key === 'bulk_order_inquiry_form' && normUrl(urlStr) === 'https://store.solarkits.in') {
                return { ...b, label: 'Fill EPC Bulk & Lead Form', target_url: 'https://store.solarkits.in/#bulk-inquiry' };
              }
              return b;
            });

            const existingKeys = new Set(updatedButtons.map((b) => b.button_key));
            const existingUrls = new Set(updatedButtons.map((b) => normUrl(b.target_url)));
            const additions = def.cta_buttons.filter(
              (b) =>
                ['bulk_order_inquiry_form', 'epc_signup_portal', 'apply_authorized_franchise', 'fill_epc_lead_form', 'franchise_lead_form', 'franchise_website'].includes(b.button_key) &&
                !existingKeys.has(b.button_key) &&
                !existingUrls.has(normUrl(b.target_url))
            );
            if (additions.length > 0) {
              updatedButtons = [...updatedButtons, ...additions];
            }
            if (JSON.stringify(updatedButtons) !== JSON.stringify(doc.cta_buttons)) {
              patch.cta_buttons = updatedButtons;
            }
          }
          if (doc.purpose_id === 'lead_generation' && String(doc.destination_url || '').includes('solarkits.in/solar-kits')) {
            patch.destination_url = 'https://store.solarkits.in/#bulk-inquiry';
          }
          // Sync onboarding_kyc_incentives checklist_items to the 2 active items if old 4-item defaults are still stored
          if (Array.isArray(doc.step3_widgets) && doc.step3_widgets.length > 0 && Array.isArray(def.step3_widgets)) {
            const defKycWidget = def.step3_widgets.find((w) => w.widget_key === 'onboarding_kyc_incentives');
            const hasOldRemoved = doc.step3_widgets.some(
              (w) =>
                w.widget_key === 'onboarding_kyc_incentives' &&
                Array.isArray(w.config?.checklist_items) &&
                w.config.checklist_items.some((lbl) =>
                  /Downloadable B2B Product & Pricing Catalog Attached|Physical Welcome Swatch & Solar Cable Sample Kit Dispatched/i.test(String(lbl || ''))
                )
            );
            if (defKycWidget && hasOldRemoved) {
              patch.step3_widgets = doc.step3_widgets.map((w) =>
                w.widget_key === 'onboarding_kyc_incentives'
                  ? {
                    ...w,
                    config: {
                      ...(w.config || {}),
                      default_kyc_url: w.config?.default_kyc_url || defKycWidget.config?.default_kyc_url || 'https://store.solarkits.in/auth/signup',
                      checklist_items: defKycWidget.config.checklist_items
                    }
                  }
                  : w
              );
            }
          }
          if (Object.keys(patch).length > 0) {
            bulkOps.push({
              updateOne: { filter: { _id: doc._id }, update: { $set: patch } }
            });
          }
        }
        if (bulkOps.length > 0) {
          await MarketingPurposeConfig.bulkWrite(bulkOps).catch(() => { });
        }
      }
      seededDefaultsOnce = true;
    } catch (err) {
      console.warn('[PurposeConfig] Default ensure warning:', err.message);
    } finally {
      ensureDefaultsInFlight = null;
    }
  })();
  return ensureDefaultsInFlight;
};

const getPurposeConfigs = async ({ activeOnly = false, panel = '', segment = '', epcGroup = '' } = {}) => {
  const cacheKey = `purposes:${Boolean(activeOnly)}:${panel}:${segment}:${epcGroup}`;
  return getWithSwr(cacheKey, async () => {
    await ensureDefaultPurposeConfigs();
    const query = {};
    if (activeOnly) query.is_active = true;
    if (panel && ['epc_marketing', 'lead_marketing'].includes(panel)) {
      query.applicable_panels = panel;
    }
    if (segment) {
      query.applicable_lead_segments = segment;
    }
    if (epcGroup && ['registered', 'verified', 'buyer'].includes(epcGroup)) {
      query.applicable_epc_groups = epcGroup;
    }
    return MarketingPurposeConfig.find(query).sort({ sort_order: 1, label: 1 }).lean();
  });
};

const getSubHeadingCatalog = async () => {
  const configs = await getPurposeConfigs();
  const byKey = new Map();
  SUB_HEADING_CATALOG.forEach((sh) => byKey.set(sh.key, { ...sh }));
  configs.forEach((cfg) => {
    (cfg.sub_headings || []).forEach((sh) => {
      if (sh?.key && !byKey.has(sh.key)) {
        byKey.set(sh.key, sh);
      }
    });
  });
  return Array.from(byKey.values());
};

const upsertPurposeConfig = async (payload = {}) => {
  const purposeId = String(payload.purpose_id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_');
  if (!purposeId || !payload.label) {
    throw new Error('purpose_id and label are required.');
  }

  const normalizedCtaButtons = Array.isArray(payload.cta_buttons)
    ? payload.cta_buttons
      .filter((b) => b && b.label)
      .map((b, idx) => ({
        button_key:
          String(b.button_key || b.label || `cta_${idx + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '') || `cta_${idx + 1}`,
        label: String(b.label).trim(),
        button_type: ['primary', 'secondary', 'whatsapp', 'call', 'brochure'].includes(b.button_type)
          ? b.button_type
          : 'primary',
        target_url: String(b.target_url || payload.destination_url || '').trim(),
        link_source: ['platform_link', 'website_form', 'kit_page', 'brochure', 'whatsapp_desk', 'custom'].includes(b.link_source)
          ? b.link_source
          : 'custom',
        open_in_new_tab: b.open_in_new_tab !== false,
        is_default: idx === 0 ? (b.is_default !== false) : Boolean(b.is_default)
      }))
    : undefined;

  const primaryBtn =
    normalizedCtaButtons?.find((b) => b.is_default) || normalizedCtaButtons?.[0] || null;

  const updateFields = {
    purpose_id: purposeId,
    label: String(payload.label).trim(),
    description: String(payload.description || '').trim(),
    applicable_panels:
      Array.isArray(payload.applicable_panels) && payload.applicable_panels.length > 0
        ? payload.applicable_panels.filter((p) => ['epc_marketing', 'lead_marketing'].includes(p))
        : ['epc_marketing', 'lead_marketing'],
    applicable_epc_groups:
      Array.isArray(payload.applicable_epc_groups) && payload.applicable_epc_groups.length > 0
        ? payload.applicable_epc_groups.filter((g) => ['registered', 'verified', 'buyer'].includes(g))
        : ['registered', 'verified', 'buyer'],
    applicable_lead_segments: Array.isArray(payload.applicable_lead_segments)
      ? payload.applicable_lead_segments.filter(Boolean)
      : ['franchisee_leads', 'epc_signup_leads', 'epc_sales_leads'],
    default_cta: String(payload.default_cta || primaryBtn?.button_key || 'view_kit').trim(),
    default_sub_heading: String(payload.default_sub_heading || 'Marketing & Promotional').trim(),
    hero_banner_url: String(payload.hero_banner_url || BANNER_ASSETS.three_systems).trim(),
    subject_prefix: String(payload.subject_prefix || '').trim(),
    email_heading: String(payload.email_heading || '').trim(),
    hero_subtitle: String(payload.hero_subtitle || '').trim(),
    promo_badge: String(payload.promo_badge || '').trim(),
    body_intro: String(payload.body_intro || '').trim(),
    highlight_points: Array.isArray(payload.highlight_points) ? payload.highlight_points.filter(Boolean) : [],
    cta_text: String(payload.cta_text || primaryBtn?.label || 'Explore SolarKits').trim(),
    destination_url: String(payload.destination_url || primaryBtn?.target_url || 'https://store.solarkits.in/preconfigured-combo-kit').trim(),
    primary_color: String(payload.primary_color || '#1E3A8A').trim(),
    accent_color: String(payload.accent_color || '#ea580c').trim(),
    wa_header_text: String(payload.wa_header_text || '').trim(),
    wa_body: String(payload.wa_body || '').trim(),
    wa_footer: String(payload.wa_footer || DEFAULT_WA_FOOTER).trim(),
    is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : true,
    sort_order: Number(payload.sort_order) || 10
  };

  if (normalizedCtaButtons) {
    updateFields.cta_buttons = normalizedCtaButtons;
  }

  if (Array.isArray(payload.allowed_links)) {
    updateFields.allowed_links = payload.allowed_links
      .filter((l) => l && l.label && l.url)
      .map((l) => ({
        label: String(l.label).trim(),
        url: String(l.url).trim(),
        category: String(l.category || 'General').trim()
      }));
  }

  if (Array.isArray(payload.step3_widgets)) {
    updateFields.step3_widgets = payload.step3_widgets
      .filter((w) => w && w.widget_type)
      .map((w, idx) => ({
        widget_key:
          String(w.widget_key || `${w.widget_type}_${idx + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_') || `widget_${idx + 1}`,
        widget_type: w.widget_type,
        title: String(w.title || '').trim(),
        subtitle: String(w.subtitle || '').trim(),
        badge_text: String(w.badge_text || '').trim(),
        data_source: String(w.data_source || 'warehouse_combo_kits').trim(),
        filters: w.filters && typeof w.filters === 'object' ? w.filters : {},
        config: w.config && typeof w.config === 'object' ? w.config : {},
        is_enabled: w.is_enabled !== false,
        sort_order: Number(w.sort_order ?? idx + 1)
      }));
  }

  if (payload.step5_goal_config && typeof payload.step5_goal_config === 'object') {
    updateFields.step5_goal_config = {
      conversion_unit: payload.step5_goal_config.conversion_unit || 'kits_sold',
      target_label: String(payload.step5_goal_config.target_label || 'Target Conversion Volume').trim(),
      require_kit_target: payload.step5_goal_config.require_kit_target !== false
    };
  }

  if (Array.isArray(payload.sub_headings)) {
    updateFields.sub_headings = payload.sub_headings
      .filter((s) => s && (s.key || s.label))
      .map((s) => ({
        ...s,
        key:
          s.key ||
          String(s.label)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
      }));
  }

  const doc = await MarketingPurposeConfig.findOneAndUpdate(
    { purpose_id: purposeId },
    { $set: updateFields },
    { upsert: true, new: true, runValidators: true }
  ).lean();

  seededDefaultsOnce = true;
  configCache.flushAll();
  return doc;
};

const deletePurposeConfig = async (purposeId, { panel = '' } = {}) => {
  const cleanId = String(purposeId || '').trim();
  if (!cleanId) throw new Error('purposeId is required.');

  const existing = await MarketingPurposeConfig.findOne({ purpose_id: cleanId });
  if (!existing) throw new Error(`Purpose "${cleanId}" not found.`);

  const panels = Array.isArray(existing.applicable_panels) ? existing.applicable_panels : [];
  if (panel && ['epc_marketing', 'lead_marketing'].includes(panel) && panels.includes(panel) && panels.length > 1) {
    existing.applicable_panels = panels.filter((p) => p !== panel);
    await existing.save();
    configCache.flushAll();
    return { removedPanelOnly: true, doc: existing.toObject() };
  }

  const deleted = await MarketingPurposeConfig.findOneAndDelete({ purpose_id: cleanId }).lean();
  configCache.flushAll();
  return { removedPanelOnly: false, doc: deleted };
};

const getPlatformConfig = async () => {
  return getWithSwr('platform_config', async () => {
    await ensureDefaultPlatformConfig();
    return MarketingPlatformConfig.findOne({ config_key: 'global' }).lean();
  });
};

const upsertPlatformConfig = async (payload = {}, userId = null) => {
  await ensureDefaultPlatformConfig();
  const patch = {};
  const scalarFields = [
    'brand_name',
    'brand_email',
    'contact_phone',
    'whatsapp_number',
    'logo_url',
    'website_url',
    'store_url',
    'franchise_url',
    'footer_address',
    'default_intelligence_heading',
    'default_intelligence_text'
  ];
  for (const field of scalarFields) {
    if (payload[field] !== undefined) patch[field] = String(payload[field] || '').trim();
  }
  if (Array.isArray(payload.platform_links)) {
    patch.platform_links = payload.platform_links
      .filter((l) => l && l.label && l.url)
      .map((l, idx) => ({
        link_key:
          String(l.link_key || l.label || `link_${idx + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '') || `link_${idx + 1}`,
        group_name: String(l.group_name || 'SolarKits Platform').trim(),
        label: String(l.label).trim(),
        url: String(l.url).trim(),
        description: String(l.description || '').trim(),
        applicable_panels:
          Array.isArray(l.applicable_panels) && l.applicable_panels.length > 0
            ? l.applicable_panels
            : ['epc_marketing', 'lead_marketing'],
        is_active: l.is_active !== false,
        sort_order: Number(l.sort_order ?? idx + 1)
      }));
  }
  if (Array.isArray(payload.banner_assets)) {
    patch.banner_assets = payload.banner_assets
      .filter((b) => b && b.label && b.url)
      .map((b, idx) => ({
        asset_key:
          String(b.asset_key || `banner_${idx + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_') || `banner_${idx + 1}`,
        label: String(b.label).trim(),
        url: String(b.url).trim()
      }));
  }
  if (Array.isArray(payload.trust_metrics)) {
    patch.trust_metrics = payload.trust_metrics
      .filter((m) => m && m.value && m.label)
      .map((m) => ({ value: String(m.value).trim(), label: String(m.label).trim() }));
  }
  if (Array.isArray(payload.automation_rules)) {
    patch.automation_rules = payload.automation_rules;
  }
  if (Array.isArray(payload.notification_configs)) {
    patch.notification_configs = payload.notification_configs;
  }
  if (userId) patch.updated_by = userId;

  const updated = await MarketingPlatformConfig.findOneAndUpdate(
    { config_key: 'global' },
    { $set: patch },
    { upsert: true, new: true }
  ).lean();
  configCache.flushAll();
  return updated;
};

const getStep3DataSourceCounts = async () => {
  return getWithSwr('step3_counts', async () => {
    const [
      warehouseComboKits,
      govtTenderKits,
      coreSolarKits,
      offerMasters,
      servingWarehouses,
      websiteFormMappings,
      templates
    ] = await Promise.all([
      WarehouseComboKit ? WarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('step3.WarehouseComboKit', 0)) : 0,
      GovtTenderKit ? GovtTenderKit.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('step3.GovtTenderKit', 0)) : 0,
      CoreWarehouseComboKit
        ? CoreWarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('step3.CoreWarehouseComboKit', 0))
        : SolarKit
          ? SolarKit.countDocuments({ deleted_at: null }).catch(logConfigWarn('step3.SolarKit', 0))
          : 0,
      OfferMaster ? OfferMaster.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('step3.OfferMaster', 0)) : 0,
      CompanyWarehouse ? CompanyWarehouse.countDocuments({ deleted_at: null, status_code: { $ne: 'inactive' } }).catch(logConfigWarn('step3.CompanyWarehouse', 0)) : 0,
      WebsiteFormMapping ? WebsiteFormMapping.estimatedDocumentCount().catch(logConfigWarn('step3.WebsiteFormMapping', 0)) : 0,
      MarketingTemplate ? MarketingTemplate.countDocuments({ is_active: true }).catch(logConfigWarn('step3.MarketingTemplate', 0)) : 0
    ]);

    return {
      warehouse_combo_kits: warehouseComboKits,
      govt_tender_configs: govtTenderKits,
      core_solar_kits: coreSolarKits,
      all_kits: Math.max(warehouseComboKits, coreSolarKits),
      offer_masters: offerMasters,
      serving_warehouses: servingWarehouses,
      website_form_mappings: websiteFormMappings,
      marketing_templates_assets: templates
    };
  });
};

/**
 * Fetches dynamic platform KPIs, contact phone, WhatsApp number, and DB-configured assets.
 */
const getPlatformMarketingProfile = async () => {
  return getWithSwr('platform_profile', async () => {
    await ensureDefaultPlatformConfig();
    const [
      platformDoc,
      totalEpcs,
      verifiedEpcs,
      websiteLeads,
      activeClusters,
      activeWarehouses,
      indiaKits,
      coreKits,
      activeStatesCount,
      activeWaSender,
      activeEmailSender,
      mainSiteContent
    ] = await Promise.all([
      MarketingPlatformConfig.findOne({ config_key: 'global' }).lean().catch(logConfigWarn('profile.MarketingPlatformConfig', null)),
      EpcAccount.estimatedDocumentCount().catch(logConfigWarn('profile.totalEpcs', 0)),
      EpcAccount.countDocuments({ deleted_at: null, gst_verification_status: 'verified' }).catch(logConfigWarn('profile.verifiedEpcs', 0)),
      WebsiteEpcLead.estimatedDocumentCount().catch(logConfigWarn('profile.websiteLeads', 0)),
      FranchiseeCluster.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('profile.activeClusters', 0)),
      CompanyWarehouse.countDocuments({ deleted_at: null, status_code: { $ne: 'inactive' } }).catch(logConfigWarn('profile.activeWarehouses', 0)),
      WarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('profile.indiaKits', 0)),
      CoreWarehouseComboKit ? CoreWarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('profile.coreKits', 0)) : 0,
      GeoLevel1.countDocuments({ deleted_at: null, is_active: true }).catch(logConfigWarn('profile.activeStatesCount', 0)),
      MarketingSender.findOne({ channel: 'whatsapp', status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean().catch(logConfigWarn('profile.activeWaSender', null)),
      MarketingSender.findOne({ channel: 'email', status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean().catch(logConfigWarn('profile.activeEmailSender', null)),
      WebsiteContent ? WebsiteContent.findOne({ website_key: { $in: ['main', 'store'] } }).lean().catch(logConfigWarn('profile.WebsiteContent', null)) : null
    ]);

    const rawWaNumber =
      platformDoc?.whatsapp_number ||
      activeWaSender?.wa_number ||
      mainSiteContent?.floating_whatsapp?.number ||
      mainSiteContent?.contact?.phone ||
      DEFAULT_WA_NUMBER;
    const cleanWaDigits = String(rawWaNumber).replace(/\D/g, '') || DEFAULT_WA_NUMBER;
    const formattedWa =
      cleanWaDigits.length === 12 && cleanWaDigits.startsWith('91')
        ? `+91 ${cleanWaDigits.slice(2, 7)} ${cleanWaDigits.slice(7)}`
        : cleanWaDigits.length === 10
          ? `+91 ${cleanWaDigits.slice(0, 5)} ${cleanWaDigits.slice(5)}`
          : DEFAULT_PHONE_DISPLAY;

    const phoneDisplay =
      platformDoc?.contact_phone ||
      activeWaSender?.wa_number ||
      mainSiteContent?.contact?.phone ||
      formattedWa ||
      DEFAULT_PHONE_DISPLAY;

    const kitsTotal = Math.max(indiaKits || 0, coreKits || 0);
    const combinedPartners = (totalEpcs || 0) + (websiteLeads || 0);

    const bannerMap = { ...BANNER_ASSETS };
    (platformDoc?.banner_assets || []).forEach((b) => {
      if (b.asset_key && b.url) bannerMap[b.asset_key] = b.url;
    });

    const liveMetrics = [
      { value: `${combinedPartners.toLocaleString('en-IN')}+`, label: 'EPCs & Leads' },
      { value: `${kitsTotal || 0}`, label: 'Active Combo Kits' },
      { value: `${activeWarehouses || 0} Depots`, label: `${activeStatesCount || 0} States Covered` },
      { value: `${activeClusters || 0}`, label: 'Franchise Clusters' }
    ];

    return {
      brandName: platformDoc?.brand_name || 'SolarKits India',
      brandEmail: platformDoc?.brand_email || activeEmailSender?.sender_email || 'marketing@solarkits.in',
      contactPhone: phoneDisplay,
      whatsappNumber: cleanWaDigits,
      whatsappUrl: `https://wa.me/${cleanWaDigits}`,
      logoUrl:
        platformDoc?.logo_url ||
        'https://res.cloudinary.com/dggmbagax/image/upload/v1795252066/solarkits/branding/solarkits_official_logo.png',
      storeUrl: platformDoc?.store_url || 'https://store.solarkits.in/preconfigured-combo-kit',
      franchiseUrl: platformDoc?.franchise_url || 'https://franchise.solarkits.in',
      websiteUrl: platformDoc?.website_url || 'https://solarkits.in',
      footerAddress: platformDoc?.footer_address || 'SolarKits (India) Pvt. Ltd. • Pan-India Clean Energy Supply',
      intelligenceHeading: platformDoc?.default_intelligence_heading || 'Smart Solar Procurement. Zero Headaches.',
      intelligenceText:
        platformDoc?.default_intelligence_text ||
        'Generate professional branded client proposals in seconds, verify real-time cluster warehouse inventory, and track GST dispatch status from your phone or EPC portal.',
      bannerAssets: bannerMap,
      liveCounts: {
        totalEpcs,
        verifiedEpcs,
        websiteLeads,
        combinedPartners,
        activeClusters,
        activeWarehouses,
        kitsTotal,
        activeStatesCount
      },
      trustMetrics:
        Array.isArray(platformDoc?.trust_metrics) && platformDoc.trust_metrics.length > 0
          ? platformDoc.trust_metrics
          : liveMetrics
    };
  });
};

module.exports = {
  BANNER_ASSETS,
  SUB_HEADING_CATALOG,
  DEFAULT_PURPOSE_CONFIGS,
  STARTER_PLATFORM_LINKS,
  DEFAULT_PHONE_DISPLAY,
  DEFAULT_WA_NUMBER,
  DEFAULT_WA_URL,
  ensureDefaultPurposeConfigs,
  ensureDefaultPlatformConfig,
  getPurposeConfigs,
  getSubHeadingCatalog,
  upsertPurposeConfig,
  deletePurposeConfig,
  getPlatformConfig,
  upsertPlatformConfig,
  getStep3DataSourceCounts,
  getPlatformMarketingProfile
};
