/**
 * Single source of truth for all EPC Guided Tour step definitions.
 * Every label, badge, title, and body is referenced by i18n key (`badgeKey`, `titleKey`, `bodyKey`)
 * so 100% of text updates dynamically across EN / HI / GU / MR / TE.
 */

export const EPC_TOUR_REGISTRY = {
  welcome_shell: {
    tourId: "welcome_shell",
    priority: 3,
    steps: [
      {
        selector: '[data-tour="header-location"]',
        badgeKey: "tour_badge_location",
        titleKey: "tour_ws_loc_title",
        bodyKey: "tour_ws_loc_body",
      },
      {
        selector: '[data-tour="header-language"]',
        badgeKey: "tour_badge_language",
        titleKey: "tour_ws_lang_title",
        bodyKey: "tour_ws_lang_body",
      },
      {
        selector: '[data-tour="header-cart"]',
        badgeKey: "tour_badge_cart",
        titleKey: "tour_ws_cart_title",
        bodyKey: "tour_ws_cart_body",
      },
      {
        selector: '[data-tour="header-profile"]',
        badgeKey: "tour_badge_profile",
        titleKey: "tour_ws_prof_title",
        bodyKey: "tour_ws_prof_body",
      },
      {
        selector: '[data-tour="nav-combo-kit"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_kit_title",
        bodyKey: "tour_ws_nav_kit_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-know-margin"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_margin_title",
        bodyKey: "tour_ws_nav_margin_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-quotations"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_quotes_title",
        bodyKey: "tour_ws_nav_quotes_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-po-orders"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_po_title",
        bodyKey: "tour_ws_nav_po_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-track-status"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_track_title",
        bodyKey: "tour_ws_nav_track_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-offers"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_offers_title",
        bodyKey: "tour_ws_nav_offers_body",
        requiresDrawer: true,
      },
      {
        selector: '[data-tour="nav-knowledge"]',
        badgeKey: "tour_badge_menu",
        titleKey: "tour_ws_nav_kc_title",
        bodyKey: "tour_ws_nav_kc_body",
        requiresDrawer: true,
      },
    ],
  },

  combo_kit_po_trial: {
    tourId: "combo_kit_po_trial",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="kit-tier-switcher"]',
        badgeKey: "tour_badge_order_type",
        titleKey: "tour_kit_1_title",
        bodyKey: "tour_kit_1_body",
      },
      {
        selector: '[data-tour="kit-qty-chips"]',
        badgeKey: "tour_badge_quantity",
        titleKey: "tour_kit_2_title",
        bodyKey: "tour_kit_2_body",
      },
      {
        selector: '[data-tour="kit-primary-cta"]',
        badgeKey: "tour_badge_action",
        titleKey: "tour_kit_3_title",
        bodyKey: "tour_kit_3_body",
      },
    ],
  },

  cart_page: {
    tourId: "cart_page",
    priority: 4,
    nextTab: { path: "/checkout", labelKey: "guide_go_checkout" },
    steps: [
      {
        selector: '[data-tour="cart-timer"]',
        badgeKey: "tour_badge_cart",
        titleKey: "tour_cart_1_title",
        bodyKey: "tour_cart_1_body",
      },
      {
        selector: '[data-tour="cart-items"]',
        badgeKey: "tour_badge_cart",
        titleKey: "tour_cart_2_title",
        bodyKey: "tour_cart_2_body",
      },
      {
        selector: '[data-tour="cart-checkout-btn"]',
        badgeKey: "tour_badge_action",
        titleKey: "tour_cart_3_title",
        bodyKey: "tour_cart_3_body",
      },
    ],
  },

  checkout_page: {
    tourId: "checkout_page",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="checkout-warehouse"]',
        badgeKey: "tour_badge_checkout",
        titleKey: "tour_chk_1_title",
        bodyKey: "tour_chk_1_body",
      },
      {
        selector: '[data-tour="checkout-summary"]',
        badgeKey: "tour_badge_checkout",
        titleKey: "tour_chk_2_title",
        bodyKey: "tour_chk_2_body",
      },
      {
        selector: '[data-tour="checkout-pay-btn"]',
        badgeKey: "tour_badge_action",
        titleKey: "tour_chk_3_title",
        bodyKey: "tour_chk_3_body",
      },
    ],
  },

  my_offers: {
    tourId: "my_offers",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="offers-banner"]',
        badgeKey: "tour_badge_offers",
        titleKey: "tour_off_1_title",
        bodyKey: "tour_off_1_body",
      },
      {
        selector: '[data-tour="offers-filters"]',
        badgeKey: "tour_badge_filters",
        titleKey: "tour_off_2_title",
        bodyKey: "tour_off_2_body",
      },
      {
        selector: '[data-tour="offers-grid"]',
        badgeKey: "tour_badge_offers",
        titleKey: "tour_off_3_title",
        bodyKey: "tour_off_3_body",
      },
    ],
  },

  know_my_margin: {
    tourId: "know_my_margin",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="kmm-kpis"]',
        badgeKey: "tour_badge_overview",
        titleKey: "tour_kmm_1_title",
        bodyKey: "tour_kmm_1_body",
      },
      {
        selector: '[data-tour="kmm-tabs"]',
        badgeKey: "tour_badge_workflow",
        titleKey: "tour_kmm_2_title",
        bodyKey: "tour_kmm_2_body",
      },
    ],
  },

  knowledge_center: {
    tourId: "knowledge_center",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="kc-search"]',
        badgeKey: "tour_badge_filters",
        titleKey: "tour_kc_1_title",
        bodyKey: "tour_kc_1_body",
      },
      {
        selector: '[data-tour="kc-grid"]',
        badgeKey: "tour_badge_training",
        titleKey: "tour_kc_2_title",
        bodyKey: "tour_kc_2_body",
      },
    ],
  },

  profile_overview: {
    tourId: "profile_overview",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="profile-completion"]',
        badgeKey: "tour_badge_profile",
        titleKey: "tour_prof_1_title",
        bodyKey: "tour_prof_1_body",
      },
      {
        selector: '[data-tour="profile-manage-team"]',
        badgeKey: "tour_badge_team",
        titleKey: "tour_prof_2_title",
        bodyKey: "tour_prof_2_body",
      },
      {
        selector: '[data-tour="profile-tabs"]',
        badgeKey: "tour_badge_profile",
        titleKey: "tour_prof_3_title",
        bodyKey: "tour_prof_3_body",
      },
    ],
  },

  team_users: {
    tourId: "team_users",
    priority: 4,
    steps: [
      {
        selector: '[data-tour="team-kpis"]',
        badgeKey: "tour_badge_team",
        titleKey: "tour_team_1_title",
        bodyKey: "tour_team_1_body",
      },
      {
        selector: '[data-tour="team-filters"]',
        badgeKey: "tour_badge_filters",
        titleKey: "tour_team_2_title",
        bodyKey: "tour_team_2_body",
      },
      {
        selector: '[data-tour="team-add-btn"]',
        badgeKey: "tour_badge_action",
        titleKey: "tour_team_3_title",
        bodyKey: "tour_team_3_body",
      },
    ],
  },
};
