const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  offer_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'offer_masters', required: true, index: true },
  epc_id:         { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
  channel:        { type: String, enum: ['whatsapp', 'email', 'platform_profile'], required: true },
  coupon_code:    { type: String, default: null, trim: true },
  offer_name:     { type: String, default: '', trim: true },
  title:          { type: String, required: true, trim: true },
  message:        { type: String, required: true, trim: true },
  days_remaining: { type: Number, default: null },
  offer_end_date: { type: Date, default: null },
  is_read:        { type: Boolean, default: false },
  read_at:        { type: Date, default: null },
  delivery_status:{ type: String, enum: ['sent', 'failed', 'skipped'], default: 'sent' },
  error_message:  { type: String, default: null },
  sent_at:        { type: Date, default: Date.now, index: true }
}, {
  collection: 'epc_offer_notifications',
  timestamps: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ epc_id: 1, channel: 1, is_read: 1, sent_at: -1 });
schema.index({ offer_id: 1, epc_id: 1, channel: 1, sent_at: -1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('epc_offer_notifications', schema);
