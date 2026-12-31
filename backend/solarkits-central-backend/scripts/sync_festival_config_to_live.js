/**
 * Safe one-shot script to copy the current Staging `global-festival-config`
 * (festival banners + full-width animation layers) into a target Live/Production DB.
 *
 * Usage (run on server or locally with your Live MongoDB URI):
 *   set LIVE_MONGODB_URI=mongodb+srv://<user>:<pass>@<cluster>/solarkits_production_db?retryWrites=true&w=majority
 *   node scripts/sync_festival_config_to_live.js
 *
 * Safety:
 * - Only upserts `{ website_key: 'global-festival-config' }` in `website_contents`.
 * - Does NOT touch orders, payments, users, coupons, or ICICI collections.
 */
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4', '1.0.0.1']);

const mongoose = require('mongoose');

const TARGET_URI = (process.env.LIVE_MONGODB_URI || '').trim();
if (!TARGET_URI) {
  console.error('ERROR: Please set LIVE_MONGODB_URI env variable before running this script.');
  process.exit(1);
}

const FESTIVAL_SECTIONS = {
  enabled: true,
  campaigns: [
    {
      id: 'fest_1798708811300',
      name: 'Happy New Year 2027 Solar Sale',
      festival_theme: 'new_year',
      enabled: true,
      targets: ['solar-kits', 'solar-store', 'franchise'],
      start_at: '2026-12-31T09:20:11.300Z',
      end_at: '2027-01-07T09:20:11.301Z',
      priority: 1,
      strip: {
        enabled: true,
        dismissible: true,
        show_validity_date: true,
        scroll_mode: 'marquee',
        messages: [
          'Happy New Year 2027! Extra savings on 1kW–10kW Solar Combo Kits',
          'Limited-time festive coupons live — click any code to copy & apply at checkout',
        ],
        // NOTE: Staging offer _ids may differ in Live DB — select live coupons in Admin Panel if needed.
        linked_offer_ids: [],
        auto_append_active_coupons: true,
        cta_label: 'Explore Offers',
        cta_url: 'https://store.solarkits.in/shop',
        bg_style: 'linear-gradient(90deg, #090d16, #1e3a8a, #312e81)',
        text_color: '#ffffff',
        accent_color: '#fbbf24',
      },
      animation: {
        enabled: true,
        preset: 'sparkles_confetti',
        intensity: 'subtle',
        target_surfaces: ['strip', 'coupon_card'],
        disable_on_low_end: true,
        cartoon_enabled: true,
        source_type: 'preset',
        cartoon_preset: 'full_width_solar_xmas_crew',
        custom_asset_url: '',
        custom_asset_type: 'image',
        motion_mode: 'full_loop',
        size_px: 72,
        speed_sec: 20,
        pos_x_pct: 50,
        pos_y_mode: 'bottom',
        pos_y_offset_px: 0,
        flip_x: false,
        placements: ['strip', 'hero_overlay', 'footer_top'],
        layers: [
          {
            id: 'layer_1798719550976_469',
            label: 'Full-Width Rocket Fireworks (Over Banner)',
            enabled: true,
            source_type: 'preset',
            preset: 'full_width_rocket_fireworks_ny',
            festival_theme: 'new_year',
            headline_text: 'HAPPY NEW YEAR 2027!',
            banner_text: 'New Offers Are Waiting — Login & Unlock!',
            custom_asset_url: '',
            custom_asset_type: 'image',
            placement: 'hero_overlay',
            motion_mode: 'full_loop',
            size_px: 80,
            speed_sec: 8,
            pos_x_pct: 50,
            pos_y_mode: 'bottom',
            pos_y_offset_px: 0,
            flip_x: false,
            cta_url: '/auth/login',
          },
          {
            id: 'layer_1798719591044_119',
            label: 'Solar Tech Walking (Hero)',
            enabled: true,
            source_type: 'preset',
            preset: 'solar_tech_walk',
            festival_theme: 'new_year',
            headline_text: '',
            banner_text: '',
            custom_asset_url: '',
            custom_asset_type: 'image',
            placement: 'hero_overlay',
            motion_mode: 'walk_across',
            size_px: 64,
            speed_sec: 14,
            pos_x_pct: 50,
            pos_y_mode: 'bottom',
            pos_y_offset_px: 0,
            flip_x: true,
            cta_url: '',
          },
          {
            id: 'layer_1798719666522_193',
            label: 'Full-Width Crew Fitting (Footer Top)',
            enabled: true,
            source_type: 'preset',
            preset: 'full_width_solar_xmas_crew',
            festival_theme: 'new_year',
            headline_text: '',
            banner_text: '',
            custom_asset_url: '',
            custom_asset_type: 'image',
            placement: 'footer_top',
            motion_mode: 'full_loop',
            size_px: 86,
            speed_sec: 18,
            pos_x_pct: 50,
            pos_y_mode: 'bottom',
            pos_y_offset_px: 0,
            flip_x: false,
            cta_url: '',
          },
          {
            id: 'layer_1798719676280_902',
            label: 'Full-Width Strip Crew + Lights',
            enabled: true,
            source_type: 'preset',
            preset: 'full_width_solar_xmas_crew',
            festival_theme: 'new_year',
            headline_text: '',
            banner_text: '',
            custom_asset_url: '',
            custom_asset_type: 'image',
            placement: 'strip',
            motion_mode: 'full_loop',
            size_px: 32,
            speed_sec: 14,
            pos_x_pct: 50,
            pos_y_mode: 'bottom',
            pos_y_offset_px: 0,
            flip_x: false,
            cta_url: '',
          },
        ],
        cartoon_position: 'both',
      },
      banners: {
        enabled: true,
        display_mode: 'replace_hero',
        sites: {
          'solar-kits': {
            image_url: 'https://res.cloudinary.com/dggmbagax/image/upload/v1798714304/solarkits/solarkits-admin-panel-backend/public/uploads/website_content/FILE_1798714299625_345378871.jpg',
            cta_url: '',
            alt: 'Happy New Year 2027 Solar Sale',
          },
          'solar-store': { image_url: '', cta_url: '', alt: '' },
          franchise: { image_url: '', cta_url: '', alt: '' },
        },
      },
      hero_ribbon: {
        enabled: true,
        badge_text: '',
        headline: '',
        subtext: '',
      },
    },
  ],
};

(async () => {
  await mongoose.connect(TARGET_URI, { serverSelectionTimeoutMS: 10000 });
  const dbName = mongoose.connection.name;
  await mongoose.connection.db.collection('website_contents').updateOne(
    { website_key: 'global-festival-config' },
    {
      $set: {
        website_key: 'global-festival-config',
        sections: FESTIVAL_SECTIONS,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );
  console.log('SYNCED global-festival-config TO DB:', dbName);
  console.log('REMINDER: Open Admin -> Website Configuration -> Festival & Sale Banners to pick Live Offer Master coupons if needed.');
  await mongoose.disconnect();
})().catch((err) => {
  console.error('SYNC_FAILED:', err.message);
  process.exit(1);
});
