const mongoose = require('mongoose');
const { supplier_db } = require('../../config/databases');

const historySchema = new mongoose.Schema({
  action: {
    type: String,
    enum: ['created', 'updated', 'sent', 'signed', 'approved', 'revision_requested', 'rejected', 'expired'],
    required: true
  },
  actor_type: { type: String, enum: ['admin', 'supplier', 'system'], default: 'admin' },
  actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  actor_name: { type: String, default: null },
  remarks: { type: String, default: null },
  file_url: { type: String, default: null },
  created_at: { type: Date, default: Date.now }
}, { _id: false });

const skuItemSchema = new mongoose.Schema({
  sku_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  sku_code: { type: String, trim: true, default: null },
  product_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  product_name: { type: String, trim: true, default: null },
  template_name: { type: String, trim: true, default: null },
  subtype_name: { type: String, trim: true, default: null },
  agreed_rate: { type: Number, default: null, min: 0 }
}, { _id: false });

const agreementDocSchema = new mongoose.Schema({
  title: { type: String, trim: true, default: 'Agreement PDF' },
  file_url: { type: String, required: true },
  filename: { type: String, default: null },
  uploaded_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  uploaded_by_name: { type: String, default: null },
  uploaded_at: { type: Date, default: Date.now }
}, { _id: false });

const schema = new mongoose.Schema({
  agreement_number: { type: String, required: true, unique: true, trim: true, index: true },
  supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'suppliers', required: true, index: true },
  requested_partner_type: { type: String, enum: ['oem_partner', 'both'], default: 'oem_partner' },
  title: { type: String, required: true, trim: true },
  terms_summary: { type: String, trim: true, default: '' },
  commercial_notes: { type: String, trim: true, default: '' },
  valid_from: { type: Date, default: null },
  valid_to: { type: Date, default: null },

  // Dynamic product & SKU scope covered by this OEM agreement
  warehouse_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  industry_type_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  combo_kit_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  template_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  subtype_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  product_ids: [{ type: mongoose.Schema.Types.ObjectId }],
  sku_items: { type: [skuItemSchema], default: [] },

  // Admin draft PDF upload(s) — supports multiple agreement PDFs
  draft_pdf_url: { type: String, default: null },
  draft_pdf_filename: { type: String, default: null },
  draft_documents: { type: [agreementDocSchema], default: [] },
  draft_uploaded_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  draft_uploaded_by_name: { type: String, default: null },
  draft_uploaded_at: { type: Date, default: null },
  sent_at: { type: Date, default: null },

  // Supplier signed PDF upload(s) — supports multiple signed PDFs
  signed_pdf_url: { type: String, default: null },
  signed_pdf_filename: { type: String, default: null },
  signed_documents: { type: [agreementDocSchema], default: [] },
  supplier_signer_name: { type: String, trim: true, default: null },
  supplier_signer_designation: { type: String, trim: true, default: null },
  supplier_remarks: { type: String, trim: true, default: null },
  terms_accepted: { type: Boolean, default: false },
  signed_at: { type: Date, default: null },

  // Approval workflow status
  status: {
    type: String,
    enum: ['draft', 'sent_to_supplier', 'signed_by_supplier', 'revision_requested', 'approved', 'rejected', 'expired'],
    default: 'draft',
    index: true
  },
  reviewed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  reviewed_by_name: { type: String, default: null },
  reviewed_at: { type: Date, default: null },
  review_remarks: { type: String, default: null },

  history: { type: [historySchema], default: [] }
}, {
  collection: 'oem_partner_agreements',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ supplier_id: 1, status: 1, created_at: -1 });

module.exports = supplier_db.models.oem_partner_agreements
  || supplier_db.model('oem_partner_agreements', schema);
