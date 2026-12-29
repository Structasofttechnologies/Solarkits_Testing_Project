const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const approvalHistorySchema = new mongoose.Schema({
  action: {
    type: String,
    enum: ['submitted', 'approved', 'rejected', 'expired', 'revalidated', 'converted'],
    required: true
  },
  actor_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
  actor_name: { type: String, default: '' },
  remarks: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now }
}, { _id: false });

const schema = new mongoose.Schema({
  company_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_companies', default: null, index: true },
  parent_epc_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
  requested_by_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', required: true, index: true },
  requested_by_name: { type: String, default: '' },
  state_id: { type: mongoose.Schema.Types.ObjectId, ref: 'geolocation_level_1', required: true, index: true },
  state_name: { type: String, required: true },
  warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_warehouses', required: true },
  warehouse_name: { type: String, default: '' },
  gst_snapshot: {
    gstin: { type: String, default: '' },
    legal_name: { type: String, default: '' },
    registered_state: { type: String, default: '' },
    verification_status: { type: String, default: '' }
  },
  cart_snapshot: { type: Array, default: [] },
  pricing_snapshot: {
    subtotal: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    gst_amount: { type: Number, default: 0 },
    delivery_charge: { type: Number, default: 0 },
    grand_total: { type: Number, default: 0 },
    coupon_code: { type: String, default: null }
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'expired', 'converted'],
    default: 'pending',
    index: true
  },
  validity_hours: { type: Number, default: 48 },
  expires_at: { type: Date, default: null },
  admin_remarks: { type: String, default: '' },
  reviewed_by_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
  reviewed_by_name: { type: String, default: '' },
  reviewed_at: { type: Date, default: null },
  approval_history: { type: [approvalHistorySchema], default: [] },
  converted_order_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  converted_order_number: { type: String, default: '' },
  converted_by_id: { type: mongoose.Schema.Types.ObjectId, ref: 'epc_accounts', default: null },
  converted_by_name: { type: String, default: '' },
  converted_by_role: { type: String, enum: ['', 'epc_admin', 'staff'], default: '' },
  converted_at: { type: Date, default: null },
  deleted_at: { type: Date, default: null }
}, {
  collection: 'epc_cart_approvals',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ parent_epc_id: 1, status: 1, created_at: -1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('epc_cart_approvals', schema);
