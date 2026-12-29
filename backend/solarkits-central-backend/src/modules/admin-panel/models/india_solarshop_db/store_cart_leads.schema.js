const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const leadItemSchema = new mongoose.Schema({
  kit_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  kit_name: { type: String, default: '' },
  variant_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  variant_name: { type: String, default: '' },
  qty: { type: Number, default: 1 },
  bos_selection: { type: String, default: '' },
  unit_price: { type: Number, default: 0 },
  line_total: { type: Number, default: 0 }
}, { _id: false });

const schema = new mongoose.Schema({
  lead_code: { type: String, required: true, unique: true, index: true },
  epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
  epc_company: { type: String, default: '' },
  epc_type: { type: String, default: 'Company' },
  contact_person: { type: String, default: '' },
  mobile: { type: String, default: '' },
  email: { type: String, default: '' },
  country: { type: String, default: 'India' },
  state_id: { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1', default: null, index: true },
  state_name: { type: String, default: '' },
  cluster_id: { type: mongoose.Schema.Types.ObjectId, ref: 'franchisee_clusters', default: null },
  cluster_name: { type: String, default: '' },
  district_id: { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_2', default: null },
  district_name: { type: String, default: '' },
  cart_session_id: { type: String, default: 'default', index: true },
  items: { type: [leadItemSchema], default: [] },
  cart_value: { type: Number, default: 0 },
  high_value_flag: { type: Boolean, default: false, index: true },
  last_activity_at: { type: Date, default: Date.now, index: true },
  status: {
    type: String,
    enum: [
      'new_cart_lead',
      'assigned',
      'contact_pending',
      'contacted',
      'offer_created',
      'offer_sent',
      'checkout_initiated',
      'order_converted',
      'abandoned',
      'lost'
    ],
    default: 'new_cart_lead',
    index: true
  },
  assigned_bde_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  assigned_bde_name: { type: String, default: '' },
  activity_history: [{
    event_type: { type: String, default: 'cart_updated' },
    summary: { type: String, default: '' },
    cart_value: { type: Number, default: 0 },
    actor: { type: String, default: 'EPC' },
    timestamp: { type: Date, default: Date.now }
  }],
  followups: [{
    channel: { type: String, enum: ['call', 'email', 'whatsapp', 'remark'], default: 'remark' },
    remarks: { type: String, default: '' },
    next_followup_at: { type: Date, default: null },
    created_by: { type: String, default: 'Admin' },
    created_at: { type: Date, default: Date.now }
  }],
  linked_coupons: [{
    offer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'offer_masters' },
    coupon_code: { type: String, default: '' },
    discount_type: { type: String, default: 'flat' },
    discount_value: { type: Number, default: 0 },
    sent_via: [{ type: String }],
    sent_at: { type: Date, default: Date.now }
  }],
  converted_order_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  converted_at: { type: Date, default: null },
  alert_flags: {
    first_cart_alerted: { type: Boolean, default: false },
    high_value_alerted: { type: Boolean, default: false },
    inactive_alerted: { type: Boolean, default: false }
  },
  deleted_at: { type: Date, default: null, index: true }
}, {
  collection: 'store_cart_leads',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ epc_id: 1, status: 1, deleted_at: 1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('store_cart_leads', schema);
