const { MarketingPurposeConfig, MarketingSender } = require('../models');
const {
  EpcAccount,
  WebsiteEpcLead,
  FranchiseeCluster,
  WarehouseComboKit
} = require('../../models/india_solarshop_db');
const { WebsiteContent, WarehouseComboKit: CoreWarehouseComboKit } = require('../../models/core_db');
const CompanyWarehouse = require('../../models/company_warehouse_db/company_warehouses.schema');
const GeoLevel1 = require('../../models/geolocation_db/geolocation_level_1.schema');

const BANNER_ASSETS = {
  pm_surya_ghar: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939040/solarkits/marketing-creatives/hero-banners/pm_surya_ghar.jpg',
  commercial_kits: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939041/solarkits/marketing-creatives/hero-banners/commercial_kits.jpg',
  epc_franchise: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795939042/solarkits/marketing-creatives/hero-banners/epc_franchise.jpg',
  three_systems: 'https://res.cloudinary.com/dggmbagax/image/upload/v1795252068/solarkits/branding/solarkits_hero_three_systems.png'
};

const DEFAULT_PHONE_DISPLAY = '+91 77779 39842';
const DEFAULT_WA_NUMBER = '917777939842';
const DEFAULT_WA_URL = `https://wa.me/${DEFAULT_WA_NUMBER}`;
const DEFAULT_WA_FOOTER = `SolarKits India | WhatsApp: ${DEFAULT_PHONE_DISPLAY}`;

/**
 * Canonical sub-heading profiles used across Purpose presets and Studio auto-fill.
 * Admin users can override any field or add new sub-headings via Purpose Config API.
 */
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
    hero_subtitle: 'MNRE & ALMM-approved 2 kW, 3 kW, 5 kW & 10 kW Made-in-India DCR solar kits engineered for fast residential DISCOM approval.',
    promo_badge: 'PM SURYA GHAR YOJANA • 100% DCR SUBSIDY READY',
    body_intro: 'Help homeowners claim up to ₹78,000 DBT subsidy faster with pre-certified DCR SolarKits containing ALMM modules, smart grid-tie inverters & complete BOS.',
    highlight_points: [
      'Guaranteed DCR cell & module compliance for PM Surya Ghar portal upload',
      'Complete DCR serial number certificates & ALMM datasheets bundled per kit',
      'Pre-wired ACDB/DCDB & earthing kits cut residential install time to 4 hours'
    ],
    cta_text: 'Book DCR Subsidy Solar Kits →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_marketing',
    primary_color: '#1E3A8A',
    accent_color: '#f97316',
    wa_header_text: '🇮🇳 PM Surya Ghar Yojana — Approved DCR Kits',
    wa_body: 'Namaste {{name}},\n\nServe residential subsidy installations in *{{state_name}}* with 100% MNRE DCR-compliant *{{kit_name}}*.\n\n✅ Bundled DCR & ALMM Certificates\n✅ Fast Dispatch for {{company}}\n💬 WhatsApp Desk: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'govt_psu_tender_kits',
    label: 'Govt & PSU Tender Kits',
    hero_banner_url: BANNER_ASSETS.pm_surya_ghar,
    subject_prefix: 'Govt & PSU Tender Compliance:',
    email_heading: 'DCR, ALMM & MNRE-Compliant Tender Solar Kit Assemblies',
    hero_subtitle: 'Built for state nodal agencies, DISCOM tenders, GeM bids & PSU institutional rooftop deployments with full test certification.',
    promo_badge: 'GOVT & PSU TENDER EDITION • ALMM / BIS CERTIFIED',
    body_intro: 'Bid and execute Government & PSU solar contracts confidently with pre-validated BOM kits, IEC test reports, and multi-site warehouse fulfillment.',
    highlight_points: [
      'Complete tender documentation kit (ALMM, BIS, IEC & DCR traceability)',
      'Custom BOM matching for institutional & DISCOM technical specs',
      'Dedicated institutional bid & credit support for Empaneled EPCs'
    ],
    cta_text: 'Request Tender BOM & Quote →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?type=govt-tender&utm_source=solarkits_marketing',
    primary_color: '#0f2942',
    accent_color: '#0284c7',
    wa_header_text: '🏛️ Govt & PSU Tender SolarKits Specifications',
    wa_body: 'Hello {{name}},\n\nExecuting a Govt / PSU tender in *{{state_name}}*? Get tender-ready ALMM + DCR *{{kit_name}}* assemblies with full lab documentation.\n\n📞 Tender Desk: +91 77779 39842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'epc_onboarding_kyc',
    label: 'EPC Onboarding & KYC Verification',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Unlock Verified EPC Benefits:',
    email_heading: 'Complete Your SolarKits EPC KYC to Unlock Depot Partner Rates',
    hero_subtitle: 'Verify your GSTIN in 2 minutes to access wholesale dealer rates, instant GST invoices, coupon privileges, and regional priority dispatch.',
    promo_badge: 'EPC PARTNER ONBOARDING • INSTANT GSTIN VERIFICATION',
    body_intro: 'Hi {{name}}, activate full Verified EPC tier privileges for {{company}} and gain direct online ordering across SolarKits regional depots.',
    highlight_points: [
      'Access exclusive Verified EPC wholesale pricing & volume coupons',
      'Download branded proposals & customer quotes in 1 click',
      'Zero minimum commitment — order single or multi-kit lots online'
    ],
    cta_text: 'Complete KYC Verification Now →',
    destination_url: 'https://store.solarkits.in/?action=kyc&utm_source=solarkits_epc_onboarding',
    primary_color: '#065f46',
    accent_color: '#059669',
    wa_header_text: '🪪 Complete Your SolarKits EPC KYC Verification',
    wa_body: 'Hello {{name}},\n\nUnlock verified wholesale EPC rates for *{{company}}*! Upload your GSTIN & business profile in 2 minutes to start ordering at partner rates.\n\nNeed onboarding help? Reply or WhatsApp +91 77779 39842',
    wa_footer: DEFAULT_WA_FOOTER
  },
  {
    key: 'franchise_store_partner',
    label: 'Franchise Store & Territory Partner',
    hero_banner_url: BANNER_ASSETS.epc_franchise,
    subject_prefix: 'Regional Franchise & Depot Opportunity:',
    email_heading: 'Visit Your Regional SolarKits Franchise Depot & Experience Live Hardware',
    hero_subtitle: 'Inspect Tier-1 modules, hybrid inverters & plug-and-play BOS boxes firsthand, or partner as an authorized SolarKits district distributor.',
    promo_badge: 'TERRITORY DEPOT & FRANCHISE NETWORK',
    body_intro: 'Connect with the SolarKits franchise & territory depot team serving {{state_name}}. Schedule a live technical walkthrough or franchise inquiry today.',
    highlight_points: [
      'Hands-on inspection of complete solar combo kit packaging & BOS quality',
      'Same-day district counter pickup & regional stock reservation',
      'Exclusive territory distributor & franchise growth support'
    ],
    cta_text: 'Explore Franchise & Store Locations →',
    destination_url: 'https://franchise.solarkits.in/?utm_source=solarkits_marketing',
    primary_color: '#1e3a8a',
    accent_color: '#d97706',
    wa_header_text: '📍 SolarKits Regional Store & Franchise Network',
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
    cta_text: 'Apply Coupon & Save Now →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_coupon',
    primary_color: '#7c3aed',
    accent_color: '#ea580c',
    wa_header_text: '🎟️ Exclusive SolarKits Discount Voucher',
    wa_body: 'Hello {{name}},\n\nSave extra on *{{kit_name}}* with your exclusive voucher *{{coupon_code}}* valid for {{company}}!\n\n👉 Redeem online or WhatsApp https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'marketing_promotional',
      'pm_surya_ghar_yojana',
      'commercial_bulk_sales'
    ]),
    sort_order: 1
  },
  {
    purpose_id: 'sales',
    label: 'Kit Sales & Repeat Orders',
    description: 'Direct commercial kit sales, restocking, and repeat EPC orders',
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
    cta_text: 'Order Kits Online →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_sales',
    primary_color: '#1E3A8A',
    accent_color: '#ea580c',
    wa_header_text: '⚡ Ready SolarKits Inventory — Fast Dispatch',
    wa_body: 'Hello {{name}},\n\nFresh stock of *{{kit_name}}* is available at *{{price}}* for immediate dispatch to {{company}}.\n\nBook allocation directly: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'commercial_bulk_sales',
      'transactional_order_dispatch',
      'marketing_promotional'
    ]),
    sort_order: 2
  },
  {
    purpose_id: 'govt_tender_promotion',
    label: 'Government & PSU Tender Kits Promotion',
    description: 'Promote state-specific approved PM Surya Ghar DCR & Govt/PSU tender kits',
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
    cta_text: 'Get PM Surya Ghar DCR Quote →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?scheme=pm-surya-ghar&utm_source=solarkits_govt_scheme',
    primary_color: '#1E3A8A',
    accent_color: '#f97316',
    wa_header_text: '☀️ PM Surya Ghar & Govt Tender DCR SolarKits',
    wa_body: 'Namaste {{name}},\n\nOrder 100% MNRE DCR & ALMM approved *{{kit_name}}* for PM Surya Ghar subsidy & PSU tenders in *{{state_name}}*.\n\n📄 Full DCR Certificates Included\n💬 Quote on WhatsApp: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'pm_surya_ghar_yojana',
      'govt_psu_tender_kits',
      'commercial_bulk_sales'
    ]),
    sort_order: 3
  },
  {
    purpose_id: 'lead_generation',
    label: 'Lead Generation & Bulk Inquiries',
    description: 'Capture new EPC inquiries, bulk BOM requirements & project quotations',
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
    cta_text: 'Request Custom Project Quote →',
    destination_url: `${DEFAULT_WA_URL}?text=Hi%20SolarKits%2C%20I%20want%20a%20custom%20kit%20quote`,
    primary_color: '#0369a1',
    accent_color: '#f59e0b',
    wa_header_text: '📋 Custom Solar BOM & Project Quote Desk',
    wa_body: 'Hello {{name}},\n\nShare your monthly kW demand for *{{company}}* and get an engineered SolarKits bulk quote with warehouse availability.\n\nReply directly or call +91 77779 39842.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'commercial_bulk_sales',
      'govt_psu_tender_kits',
      'pm_surya_ghar_yojana'
    ]),
    sort_order: 4
  },
  {
    purpose_id: 'epc_onboarding',
    label: 'EPC Onboarding & KYC Verification Drive',
    description: 'Accelerate GSTIN KYC verification & onboarding for registered EPC contractors',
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
    cta_text: 'Complete EPC KYC Onboarding →',
    destination_url: 'https://store.solarkits.in/?action=kyc&utm_source=solarkits_onboarding',
    primary_color: '#065f46',
    accent_color: '#10b981',
    wa_header_text: '🤝 SolarKits EPC Onboarding & KYC Desk',
    wa_body: 'Welcome {{name}}!\n\nComplete GSTIN KYC verification for *{{company}}* to unlock Verified EPC pricing, instant quotes & coupon privileges.\n\n💬 Need KYC support? Chat now: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'epc_onboarding_kyc',
      'franchise_store_partner',
      'transactional_order_dispatch'
    ]),
    sort_order: 5
  },
  {
    purpose_id: 'store_visits',
    label: 'Franchisee Store Visits',
    description: 'Drive local EPC & buyer footfall to regional SolarKits franchise stores & depots',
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
    cta_text: 'Find Nearest Store / Franchise Hub →',
    destination_url: 'https://franchise.solarkits.in/?utm_source=solarkits_store_visit',
    primary_color: '#1e40af',
    accent_color: '#d97706',
    wa_header_text: '🏬 Visit Your Regional SolarKits Depot / Store',
    wa_body: 'Hello {{name}},\n\nVisit your nearby SolarKits franchise depot in *{{state_name}}* to inspect live hardware & book stock directly.\n\n📍 Call/WhatsApp +91 77779 39842 for directions & store timings.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'franchise_store_partner',
      'marketing_promotional'
    ]),
    sort_order: 6
  },
  {
    purpose_id: 'product_promotion',
    label: 'Product Promotion & Awareness',
    description: 'Highlight new TOPCon bifacial modules, hybrid inverters, and turnkey combo systems',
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
    cta_text: 'View All Configured Kits →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_product_promo',
    primary_color: '#1E3A8A',
    accent_color: '#ea580c',
    wa_header_text: '🌟 SolarKits Product Spotlight',
    wa_body: 'Hello {{name}},\n\nExplore our latest *{{kit_name}}* — factory-matched Tier-1 modules + inverter + complete BOS for rapid installation.\n\nView specs & pricing 👇\n💬 https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'marketing_promotional',
      'pm_surya_ghar_yojana',
      'commercial_bulk_sales'
    ]),
    sort_order: 7
  },
  {
    purpose_id: 'add_to_cart',
    label: 'Add to Cart & Quotation Push',
    description: 'Follow up with ready buyers to lock cart reservations & confirm quotes',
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
    cta_text: 'Complete Kit Checkout →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_cart_push',
    primary_color: '#0f172a',
    accent_color: '#e11d48',
    wa_header_text: '🛒 Complete Your Pending SolarKits Order',
    wa_body: 'Hi {{name}},\n\nYour selected *{{kit_name}}* is ready for reservation at *{{price}}*.\n\nComplete checkout today or reply on WhatsApp (+91 77779 39842) for fast PO processing.',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'transactional_order_dispatch',
      'commercial_bulk_sales',
      'marketing_promotional'
    ]),
    sort_order: 8
  },
  {
    purpose_id: 'epc_activation',
    label: 'Inactive EPC Reactivation',
    description: 'Re-engage dormant EPC contractors with fresh stock updates & incentive offers',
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
    cta_text: 'Claim Partner Comeback Offer →',
    destination_url: 'https://store.solarkits.in/preconfigured-combo-kit?utm_source=solarkits_reactivation',
    primary_color: '#4338ca',
    accent_color: '#f59e0b',
    wa_header_text: '👋 We Miss Working With {{company}}!',
    wa_body: 'Hello {{name}},\n\nNew DCR & commercial *{{kit_name}}* stock has arrived near {{state_name}}! Enjoy comeback partner support on your next order.\n\n🎟️ Code: *{{coupon_code}}*\n💬 Connect: https://wa.me/917777939842',
    wa_footer: DEFAULT_WA_FOOTER,
    sub_headings: pickSubHeadingsForPurpose([
      'marketing_promotional',
      'pm_surya_ghar_yojana',
      'epc_onboarding_kyc'
    ]),
    sort_order: 9
  }
];

let seededDefaultsOnce = false;

const ensureDefaultPurposeConfigs = async () => {
  if (seededDefaultsOnce) return;
  try {
    const existingIds = new Set(
      (await MarketingPurposeConfig.find({}).select('purpose_id').lean()).map((d) => d.purpose_id)
    );
    const missing = DEFAULT_PURPOSE_CONFIGS.filter((cfg) => !existingIds.has(cfg.purpose_id));
    if (missing.length > 0) {
      await MarketingPurposeConfig.insertMany(missing, { ordered: false }).catch(() => {});
    }
    seededDefaultsOnce = true;
  } catch (err) {
    console.warn('[PurposeConfig] Default ensure warning:', err.message);
  }
};

const getPurposeConfigs = async ({ activeOnly = false } = {}) => {
  await ensureDefaultPurposeConfigs();
  const query = activeOnly ? { is_active: true } : {};
  const docs = await MarketingPurposeConfig.find(query).sort({ sort_order: 1, label: 1 }).lean();
  return docs;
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

  const updateFields = {
    purpose_id: purposeId,
    label: String(payload.label).trim(),
    description: String(payload.description || '').trim(),
    default_cta: String(payload.default_cta || 'view_kit').trim(),
    default_sub_heading: String(payload.default_sub_heading || 'Marketing & Promotional').trim(),
    hero_banner_url: String(payload.hero_banner_url || BANNER_ASSETS.three_systems).trim(),
    subject_prefix: String(payload.subject_prefix || '').trim(),
    email_heading: String(payload.email_heading || '').trim(),
    hero_subtitle: String(payload.hero_subtitle || '').trim(),
    promo_badge: String(payload.promo_badge || '').trim(),
    body_intro: String(payload.body_intro || '').trim(),
    highlight_points: Array.isArray(payload.highlight_points) ? payload.highlight_points.filter(Boolean) : [],
    cta_text: String(payload.cta_text || 'Explore SolarKits').trim(),
    destination_url: String(payload.destination_url || 'https://store.solarkits.in/preconfigured-combo-kit').trim(),
    primary_color: String(payload.primary_color || '#1E3A8A').trim(),
    accent_color: String(payload.accent_color || '#ea580c').trim(),
    wa_header_text: String(payload.wa_header_text || '').trim(),
    wa_body: String(payload.wa_body || '').trim(),
    wa_footer: String(payload.wa_footer || DEFAULT_WA_FOOTER).trim(),
    is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : true,
    sort_order: Number(payload.sort_order) || 10
  };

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
  return doc;
};

/**
 * Fetches dynamic platform KPIs, contact phone, WhatsApp number, and Cloudinary assets
 * straight from MongoDB — eliminating static hardcoded business metrics/numbers in templates.
 */
const getPlatformMarketingProfile = async () => {
  const [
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
    EpcAccount.countDocuments({ deleted_at: null }).catch(() => 0),
    EpcAccount.countDocuments({ deleted_at: null, gst_verification_status: 'verified' }).catch(() => 0),
    WebsiteEpcLead.countDocuments({ deleted_at: null }).catch(() => 0),
    FranchiseeCluster.countDocuments({ deleted_at: null, is_active: true }).catch(() => 0),
    CompanyWarehouse.countDocuments({ deleted_at: null, status_code: { $ne: 'inactive' } }).catch(() => 0),
    WarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(() => 0),
    CoreWarehouseComboKit ? CoreWarehouseComboKit.countDocuments({ deleted_at: null, is_active: true }).catch(() => 0) : 0,
    GeoLevel1.countDocuments({ deleted_at: null, is_active: true }).catch(() => 0),
    MarketingSender.findOne({ channel: 'whatsapp', status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean().catch(() => null),
    MarketingSender.findOne({ channel: 'email', status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean().catch(() => null),
    WebsiteContent ? WebsiteContent.findOne({ website_key: { $in: ['main', 'store'] } }).lean().catch(() => null) : null
  ]);

  const rawWaNumber =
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
    activeWaSender?.wa_number ||
    mainSiteContent?.contact?.phone ||
    formattedWa ||
    DEFAULT_PHONE_DISPLAY;

  const kitsTotal = Math.max(indiaKits || 0, coreKits || 0);
  const combinedPartners = (totalEpcs || 0) + (websiteLeads || 0);

  return {
    brandName: 'SolarKits India',
    brandEmail: activeEmailSender?.sender_email || 'marketing@solarkits.in',
    contactPhone: phoneDisplay,
    whatsappNumber: cleanWaDigits,
    whatsappUrl: `https://wa.me/${cleanWaDigits}`,
    storeUrl: 'https://store.solarkits.in/preconfigured-combo-kit',
    franchiseUrl: 'https://franchise.solarkits.in',
    websiteUrl: 'https://solarkits.in',
    footerAddress: '© 2026 SolarKits (India) Pvt. Ltd. • Pan-India Clean Energy Supply',
    bannerAssets: BANNER_ASSETS,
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
    trustMetrics: [
      { value: `${combinedPartners.toLocaleString('en-IN')}+`, label: 'EPCs & Leads' },
      { value: `${kitsTotal || 0}`, label: 'Active Combo Kits' },
      { value: `${activeWarehouses || 0} Depots`, label: `${activeStatesCount || 0} States Covered` },
      { value: `${activeClusters || 0}`, label: 'Franchise Clusters' }
    ]
  };
};

module.exports = {
  BANNER_ASSETS,
  SUB_HEADING_CATALOG,
  DEFAULT_PURPOSE_CONFIGS,
  DEFAULT_PHONE_DISPLAY,
  DEFAULT_WA_NUMBER,
  DEFAULT_WA_URL,
  ensureDefaultPurposeConfigs,
  getPurposeConfigs,
  getSubHeadingCatalog,
  upsertPurposeConfig,
  getPlatformMarketingProfile
};
