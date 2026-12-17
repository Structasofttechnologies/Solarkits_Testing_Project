const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  offer_name:          { type: String, required: true, trim: true },
  offer_type:          { type: String, enum: ['discount', 'sales_day', 'bundle', 'coupon', 'welcome_offer', 'profile_completion_coupon', 'welcome_coupon'], required: true },
  discount_type:       { type: String, enum: ['flat', 'percent', 'per_kit'], default: 'flat' },
  discount_value:      { type: Number, required: true },
  min_order_value:     { type: Number, default: 0 },
  max_discount_cap:    { type: Number, default: null },
  start_date:          { type: Date, required: true },
  end_date:            { type: Date, required: true },
  applicable_scope:    { type: String, enum: ['all_kits', 'selected_kits', 'selected_variants'], default: 'all_kits' },
  products_applicable: [{ type: mongoose.Schema.Types.ObjectId, ref: 'pc_combo_kits' }],
  applicable_variants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'combo_kit_variants' }],
  applicable_bos_offers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'bos_kit_groups' }],
  applicable_clusters: [{ type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_clusters' }],
  applicable_warehouses: [{ type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses' }],
  applicable_states:   [{ type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1' }],
  customer_type:       { type: String, enum: ['all', 'epc', 'verified_epc', 'new_epc', 'epc_buyer', 'registered_no_gstin', 'lead'], default: 'all' },
  customer_category:   { type: String, default: 'all' },
  coupon_code:         { type: String, default: null, trim: true, uppercase: true },
  cluster_id:          { type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_clusters', default: null },
  priority:            { type: Number, default: 3 }, // 1: Flash Sale, 2: Bundle Offer, 3: Coupon, 4: Standard Discount
  stackable:           { type: Boolean, default: false },
  is_active:           { type: Boolean, default: true },
  status:              { type: String, enum: ['draft', 'scheduled', 'active', 'expired', 'disabled'], default: 'active' },
  max_qty:             { type: Number, default: null },
  min_order_qty:       { type: Number, default: 1 },
  order_tier:          { type: String, enum: ['all', 'loose', 'bulk_po'], default: 'all' },
  total_usage_limit:   { type: Number, default: null },
  total_used_count:    { type: Number, default: 0 },
  per_user_limit:      { type: Number, default: 1 },
  single_use_per_epc:  { type: Boolean, default: false },
  redeemed_epc_ids:    [{ type: mongoose.Schema.Types.ObjectId }],
  user_redemptions:    [{
    user_id:      { type: mongoose.Schema.Types.ObjectId, default: null },
    email:        { type: String, default: null },
    count:        { type: Number, default: 1 },
    last_used_at: { type: Date, default: Date.now }
  }],
  campaign_id:         { type: mongoose.Schema.Types.ObjectId, default: null },
  total_discount_given:    { type: Number, default: 0 },
  total_revenue_generated: { type: Number, default: 0 },
  orders_count:            { type: Number, default: 0 },
  target_epc_ids:          [{ type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts' }],
  is_personal_epc_offer:   { type: Boolean, default: false },
  requires_profile_completion: { type: Boolean, default: false },
  min_completion_percent:      { type: Number, default: 100, min: 0, max: 100 },
  auto_generate_unique_code:   { type: Boolean, default: false },
  issued_epc_coupons: [{
    epc_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true },
    coupon_code: { type: String, required: true, trim: true, uppercase: true },
    issued_at:   { type: Date, default: Date.now },
    redeemed_at: { type: Date, default: null }
  }],
  notification_settings: {
    enabled:                  { type: Boolean, default: false },
    channels:                 [{ type: String, enum: ['whatsapp', 'email', 'platform_profile'] }],
    repeat_interval_days:     { type: Number, default: 3, min: 1 },
    expiry_alert_days_before: [{ type: Number }],
    custom_message:           { type: String, default: '', trim: true }
  },
  source_cart_snapshot: {
    kit_ids:       [{ type: mongoose.Schema.Types.ObjectId }],
    variant_ids:   [{ type: mongoose.Schema.Types.ObjectId }],
    captured_at:   { type: Date, default: null },
    cart_subtotal: { type: Number, default: 0 }
  },
  claim_history: [{
    epc_id:         { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts' },
    order_id:       { type: mongoose.Schema.Types.ObjectId, default: null },
    order_number:   { type: String, default: null },
    discount_given: { type: Number, default: 0 },
    claimed_at:     { type: Date, default: Date.now }
  }],
  accepted_history: [{
    epc_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts' },
    accepted_at: { type: Date, default: Date.now }
  }],
  deleted_at:          { type: Date, default: null },
  created_at:          { type: Date, default: Date.now }
}, { collection: 'offer_masters', timestamps: false, toJSON: { virtuals: true }, toObject: { virtuals: true } });

schema.index({ deleted_at: 1, is_active: 1, offer_type: 1 });
schema.index({ coupon_code: 1 }, { sparse: true });
schema.index({ start_date: 1, end_date: 1 });
schema.index({ target_epc_ids: 1, is_personal_epc_offer: 1 });

schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('offer_masters', schema);
