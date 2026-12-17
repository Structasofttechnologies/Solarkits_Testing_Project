const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  epc_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'epc_accounts',
    required: true,
    index: true,
  },
  title: { type: String, required: true, trim: true, maxlength: 250 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  type: { type: String, default: 'payment_update', index: true },
  category: {
    type: String,
    enum: ['payment', 'order', 'quote', 'gst', 'general'],
    default: 'payment',
    index: true,
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'high',
  },
  action_label: { type: String, default: 'View Orders' },
  action_path: { type: String, default: '/po-orders' },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  whatsapp_sent: { type: Boolean, default: false },
  whatsapp_phone: { type: String, default: null },
  is_read: { type: Boolean, default: false, index: true },
  read_at: { type: Date, default: null },
  deleted_at: { type: Date, default: null, index: true },
}, {
  collection: 'epc_notifications',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

schema.index({ epc_id: 1, deleted_at: 1, created_at: -1 });

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.model('epc_notifications', schema);
