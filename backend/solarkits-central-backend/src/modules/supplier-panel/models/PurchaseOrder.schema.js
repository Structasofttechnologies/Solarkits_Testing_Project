const mongoose = require('mongoose');
const { company_warehouse_db: db } = require('../config/databases');

const schema = new mongoose.Schema({
  po_number:       { type: String, required: true, unique: true },
  warehouse_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'company_warehouses', required: true },
  supplier_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true },
  items: [{
    sku_id:           { type: mongoose.Schema.Types.ObjectId, ref: 'pc_product_skus', required: true },
    sku_code:         { type: String, required: true },
    qty:              { type: Number, required: true, min: 1 },
    benchmark_price:  { type: Number, required: true },
    benchmark_price_per_watt: { type: Number, default: 0 },
    order_price:      { type: Number, required: true },
    order_price_per_watt: { type: Number, default: 0 }
  }],
  status: {
    type: String,
    enum: ['pending', 'accepted', 'invoiced', 'paid', 'delivered', 'cancelled'],
    default: 'pending'
  },
  timeline:        { type: Date, required: true },
  delivery_date:   { type: Date, default: null },
  invoice_no:           { type: String, default: null },
  invoice_date:         { type: Date, default: null },
  invoice_pdf:          { type: String, default: null },
  supplier_gst:         { type: String, default: null },
  // Supplier proforma invoice (set when status → 'invoiced' from supplier panel)
  proforma_invoice_no:  { type: String, default: null },
  proforma_invoice_date:{ type: Date, default: null },
  proforma_invoice_pdf: { type: String, default: null },
  purchase_order_pdf:   { type: String, default: null },
  created_by:      { type: mongoose.Schema.Types.ObjectId, required: true },

  // ── Plan A v3: Order Type, Locked Rate & Payment Snapshots, TAT, 3-Mo Batches ──
  order_type: {
    type: String,
    enum: ['loose', 'bulk_po', 'regular', 'project', 'emergency'],
    default: 'regular',
    index: true
  },
  source_type: {
    type: String,
    enum: ['manual', 'demand_alert', 'store_order', 'warehouse_req'],
    default: 'manual'
  },
  source_alert_id: { type: mongoose.Schema.Types.ObjectId, default: null },

  // Immutable commercial snapshot captured at order confirmation
  rate_snapshot: {
    rate_card_id:          { type: mongoose.Schema.Types.ObjectId, default: null },
    rate_mode:             { type: String, enum: ['quantity_slab', 'order_time', 'fixed', null], default: null },
    project_type:          { type: String, default: null },
    product_type:          { type: String, default: null },
    capacity_kw:           { type: Number, default: null },
    unit_price:            { type: Number, default: null },
    benchmark_rate:        { type: Number, default: null },
    is_above_benchmark:    { type: Boolean, default: false },
    variance_amount:       { type: Number, default: 0 },
    variance_percent:      { type: Number, default: 0 },
    gst_percent:           { type: Number, default: null },
    freight_charge:        { type: Number, default: 0 },
    other_charges:         { type: Number, default: 0 },
    discount:              { type: Number, default: 0 },
    captured_at:           { type: Date, default: null }
  },
  payment_terms_snapshot: {
    source:             { type: String, enum: ['general', 'supplier_override', null], default: null },
    credit_period_days: { type: Number, default: null },
    advance_percent:    { type: Number, default: null },
    milestone_splits:   [{ label: String, percent: Number, trigger: String }],
    tds_percent:        { type: Number, default: null },
    captured_at:        { type: Date, default: null }
  },

  // TAT tracking fields
  accepted_at:            { type: Date, default: null },
  ready_to_dispatch_at:   { type: Date, default: null },
  promised_dispatch_date: { type: Date, default: null },
  actual_dispatch_date:   { type: Date, default: null },
  expected_delivery_date: { type: Date, default: null },
  actual_delivery_date:   { type: Date, default: null },
  delay_days:             { type: Number, default: 0 },
  delay_reason:           { type: String, default: null },
  tat_status: {
    type: String,
    enum: ['on_track', 'approaching', 'dispatch_overdue', 'delivery_overdue', 'completed'],
    default: 'on_track',
    index: true
  },
  eway_bill_no:        { type: String, default: null },
  transporter_details: { type: String, default: null },

  // 3-Month Bulk PO staggered supply batches (for Admin-only final weighted avg Profit %)
  net_sales_value_excl_gst: { type: Number, default: null },
  total_target_qty:         { type: Number, default: null },
  supply_batches: [{
    batch_number:       { type: String, default: null },
    sku_id:             { type: mongoose.Schema.Types.ObjectId, ref: 'pc_product_skus', default: null },
    qty:                { type: Number, required: true, min: 0 },
    unit_cost_excl_gst: { type: Number, required: true, min: 0 },
    freight_allocated:  { type: Number, default: 0 },
    other_cost:         { type: Number, default: 0 },
    discount:           { type: Number, default: 0 },
    gst_itc_amount:     { type: Number, default: 0 },
    inward_date:        { type: Date, default: Date.now },
    grn_ref:            { type: String, default: null },
    notes:              { type: String, default: null }
  }],
  profit_summary_status: {
    type: String,
    enum: ['pending', 'provisional', 'final'],
    default: 'pending'
  },
}, {
  collection: 'purchase_orders',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('purchase_orders', schema);
