const path = require('path');
const fs = require('fs');
const multer = require('multer');
const mongoose = require('mongoose');
const Supplier = require('../models/supplier.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const OemPartnerAgreement = require('../models/management/oem_partner_agreements.schema');
const { emitNotification } = require('../services/supplierNotification.service');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');

const UPLOADS_DIR = path.join(__dirname, '../../../../public/uploads/oem_agreements');

const pdfStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '.pdf').toLowerCase() === '.pdf' ? '.pdf' : '.pdf';
    cb(null, `oem_agr_${Date.now()}_${Math.round(Math.random() * 1e9)}${safeExt}`);
  }
});

const uploadAgreementPdf = multer({
  storage: pdfStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
    if (!isPdf) return cb(new Error('Only PDF files are allowed for OEM agreements.'));
    cb(null, true);
  }
});

const toPublicUploadUrl = (file) => (file ? `/uploads/oem_agreements/${file.filename}` : null);
const collectUploadedFiles = (req, fieldNames = []) => {
  const out = [];
  if (req.file) out.push(req.file);
  if (Array.isArray(req.files)) {
    out.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const fn of fieldNames) {
      if (Array.isArray(req.files[fn])) out.push(...req.files[fn]);
    }
  }
  return out;
};
const buildDocEntries = (files, titlesRaw, actor) => {
  const titles = parseJsonField(titlesRaw, []);
  return files.map((file, idx) => ({
    title: (Array.isArray(titles) && titles[idx] ? String(titles[idx]).trim() : '') || file.originalname || `Agreement PDF ${idx + 1}`,
    file_url: toPublicUploadUrl(file),
    filename: file.originalname || null,
    uploaded_by: actor?.id || null,
    uploaded_by_name: actor?.name || null,
    uploaded_at: new Date()
  }));
};
const toOidArray = (arr) => {
  let list = arr;
  if (typeof arr === 'string') {
    try { list = JSON.parse(arr); } catch { list = arr.split(',').map((s) => s.trim()).filter(Boolean); }
  }
  return (Array.isArray(list) ? list : [])
    .filter((v) => v && mongoose.Types.ObjectId.isValid(String(v)))
    .map((v) => new mongoose.Types.ObjectId(String(v)));
};
const parseJsonField = (val, fallback) => {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return fallback; }
};
const getActor = (req) => ({
  id: req.user?.id || req.user?._id || null,
  name: req.user?.name || req.user?.full_name || req.user?.email || 'Admin'
});
const generateAgreementNumber = async () => {
  const year = new Date().getFullYear();
  const count = await OemPartnerAgreement.countDocuments({});
  let seq = count + 1;
  while (true) {
    const candidate = `OEM-AGR-${year}-${String(seq).padStart(4, '0')}`;
    const exists = await OemPartnerAgreement.exists({ agreement_number: candidate });
    if (!exists) return candidate;
    seq += 1;
  }
};

const handleErr = (res, label, err) => {
  console.error(`[oem_agreement] ${label}:`, err);
  return res.status(500).json({ success: false, message: err?.message || 'Internal server error' });
};

// ── ADMIN: List all OEM Partner Agreements ──────────────────────────────────
const listOemAgreements = async (req, res) => {
  try {
    const { status = 'all', supplier_id, search = '' } = req.query;
    const filter = {};
    if (status && status !== 'all') filter.status = status;
    if (supplier_id && mongoose.Types.ObjectId.isValid(supplier_id)) {
      filter.supplier_id = new mongoose.Types.ObjectId(supplier_id);
    }

    const rows = await OemPartnerAgreement.find(filter).sort({ updated_at: -1 }).limit(300).lean();
    const supIds = [...new Set(rows.map((r) => r.supplier_id?.toString()).filter(Boolean))];
    const whIds = [...new Set(rows.flatMap((r) => (r.warehouse_ids || []).map(String)))];
    const [suppliers, whMap] = await Promise.all([
      supIds.length ? Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name email phone gst_number partner_type oem_partner_status').lean() : [],
      whIds.length ? buildWarehouseMap(whIds) : new Map()
    ]);
    const supMap = new Map(suppliers.map((s) => [s._id.toString(), s]));

    let enriched = rows.map((r) => ({
      ...r,
      supplier: supMap.get(r.supplier_id?.toString()) || null,
      warehouses: (r.warehouse_ids || []).map((id) => ({
        warehouse_id: id,
        name: whMap.get(String(id))?.name || String(id)
      }))
    }));

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      enriched = enriched.filter((r) =>
        `${r.agreement_number} ${r.title} ${r.supplier?.company_name || ''} ${r.supplier?.brand_name || ''} ${r.supplier?.gst_number || ''}`.toLowerCase().includes(q)
      );
    }

    const allCounts = await OemPartnerAgreement.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    const summary = { total: 0, draft: 0, sent_to_supplier: 0, signed_by_supplier: 0, revision_requested: 0, approved: 0, rejected: 0 };
    for (const c of allCounts) {
      if (summary[c._id] !== undefined) summary[c._id] = c.count;
      summary.total += c.count;
    }

    return res.json({ success: true, summary, data: enriched });
  } catch (err) { return handleErr(res, 'listOemAgreements', err); }
};

// ── ADMIN: Get agreements for one supplier ──────────────────────────────────
const getSupplierOemAgreements = async (req, res) => {
  try {
    const { supplierId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(supplierId)) {
      return res.status(400).json({ success: false, message: 'Invalid supplierId' });
    }
    const data = await OemPartnerAgreement.find({ supplier_id: supplierId }).sort({ created_at: -1 }).lean();
    return res.json({ success: true, data });
  } catch (err) { return handleErr(res, 'getSupplierOemAgreements', err); }
};

// ── ADMIN: Create (and optionally send) OEM Partner Agreement ───────────────
const createOemAgreement = async (req, res) => {
  try {
    const actor = getActor(req);
    const b = req.body || {};
    const { supplier_id, title } = b;
    if (!supplier_id || !mongoose.Types.ObjectId.isValid(String(supplier_id))) {
      return res.status(400).json({ success: false, message: 'Valid supplier_id is required' });
    }
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, message: 'Agreement title is required' });
    }
    const sup = await Supplier.findById(supplier_id);
    if (!sup || sup.is_deleted) return res.status(404).json({ success: false, message: 'Supplier not found' });

    const sendNow = String(b.send_now) === 'true' || b.send_now === true;
    const uploadedFiles = collectUploadedFiles(req, ['agreement_pdfs', 'agreement_pdf']);
    const draftDocs = buildDocEntries(uploadedFiles, b.draft_doc_titles, actor);
    const draftPdfUrl = draftDocs[0]?.file_url || b.draft_pdf_url || null;
    if (sendNow && draftDocs.length === 0 && !draftPdfUrl) {
      return res.status(400).json({ success: false, message: 'Please upload at least one Agreement PDF before sending to the supplier.' });
    }

    const reqType = ['oem_partner', 'both'].includes(b.requested_partner_type) ? b.requested_partner_type : 'oem_partner';
    const skuItems = parseJsonField(b.sku_items, []);
    const agreementNumber = await generateAgreementNumber();
    const status = sendNow ? 'sent_to_supplier' : 'draft';

    const doc = await OemPartnerAgreement.create({
      agreement_number: agreementNumber,
      supplier_id: sup._id,
      requested_partner_type: reqType,
      title: String(title).trim(),
      terms_summary: String(b.terms_summary || '').trim(),
      commercial_notes: String(b.commercial_notes || '').trim(),
      valid_from: b.valid_from ? new Date(b.valid_from) : null,
      valid_to: b.valid_to ? new Date(b.valid_to) : null,
      warehouse_ids: toOidArray(b.warehouse_ids),
      industry_type_ids: toOidArray(b.industry_type_ids),
      combo_kit_ids: toOidArray(b.combo_kit_ids),
      template_ids: toOidArray(b.template_ids),
      subtype_ids: toOidArray(b.subtype_ids),
      product_ids: toOidArray(b.product_ids),
      sku_items: Array.isArray(skuItems) ? skuItems : [],
      draft_pdf_url: draftPdfUrl,
      draft_pdf_filename: draftDocs[0]?.filename || null,
      draft_documents: draftDocs,
      draft_uploaded_by: actor.id,
      draft_uploaded_by_name: actor.name,
      draft_uploaded_at: draftPdfUrl ? new Date() : null,
      sent_at: sendNow ? new Date() : null,
      status,
      history: [
        { action: 'created', actor_type: 'admin', actor_id: actor.id, actor_name: actor.name, remarks: `Created ${agreementNumber} (${draftDocs.length} PDF${draftDocs.length === 1 ? '' : 's'})`, file_url: draftPdfUrl },
        ...(sendNow ? [{ action: 'sent', actor_type: 'admin', actor_id: actor.id, actor_name: actor.name, remarks: `Sent ${draftDocs.length} PDF document(s) to supplier for signature`, file_url: draftPdfUrl }] : [])
      ]
    });

    sup.requested_partner_type = reqType;
    sup.oem_partner_status = sendNow ? 'sent_to_supplier' : 'agreement_pending';
    sup.active_oem_agreement_id = doc._id;
    await sup.save();

    if (sendNow) {
      await emitNotification({
        recipient_type: 'supplier',
        supplier_id: sup._id,
        event_key: 'oem_agreement_sent',
        title: `OEM Partner Agreement Received (${agreementNumber})`,
        message: `SOLARKITS Admin sent "${doc.title}". Please review the PDF, sign it, and upload the signed copy in OEM Agreements.`,
        meta: { agreement_id: doc._id, agreement_number: agreementNumber }
      });
    }

    return res.status(201).json({ success: true, data: doc });
  } catch (err) { return handleErr(res, 'createOemAgreement', err); }
};

// ── ADMIN: Update draft / revision_requested agreement ──────────────────────
const updateOemAgreement = async (req, res) => {
  try {
    const actor = getActor(req);
    const { id } = req.params;
    const doc = await OemPartnerAgreement.findById(id);
    if (!doc) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (doc.status === 'approved') {
      return res.status(400).json({ success: false, message: 'Approved agreements cannot be edited.' });
    }

    const b = req.body || {};
    if (b.title) doc.title = String(b.title).trim();
    if (b.terms_summary !== undefined) doc.terms_summary = String(b.terms_summary).trim();
    if (b.commercial_notes !== undefined) doc.commercial_notes = String(b.commercial_notes).trim();
    if (b.valid_from !== undefined) doc.valid_from = b.valid_from ? new Date(b.valid_from) : null;
    if (b.valid_to !== undefined) doc.valid_to = b.valid_to ? new Date(b.valid_to) : null;
    if (['oem_partner', 'both'].includes(b.requested_partner_type)) doc.requested_partner_type = b.requested_partner_type;
    if (b.warehouse_ids !== undefined) doc.warehouse_ids = toOidArray(b.warehouse_ids);
    if (b.industry_type_ids !== undefined) doc.industry_type_ids = toOidArray(b.industry_type_ids);
    if (b.combo_kit_ids !== undefined) doc.combo_kit_ids = toOidArray(b.combo_kit_ids);
    if (b.template_ids !== undefined) doc.template_ids = toOidArray(b.template_ids);
    if (b.subtype_ids !== undefined) doc.subtype_ids = toOidArray(b.subtype_ids);
    if (b.product_ids !== undefined) doc.product_ids = toOidArray(b.product_ids);
    if (b.sku_items !== undefined) {
      const parsed = parseJsonField(b.sku_items, []);
      if (Array.isArray(parsed)) doc.sku_items = parsed;
    }

    // Preserve existing documents selected to keep, and append any newly uploaded PDFs
    const existingDocs = Array.isArray(doc.draft_documents) && doc.draft_documents.length > 0
      ? doc.draft_documents
      : (doc.draft_pdf_url ? [{ title: doc.title, file_url: doc.draft_pdf_url, filename: doc.draft_pdf_filename }] : []);
    const keptRaw = b.keep_draft_documents !== undefined ? parseJsonField(b.keep_draft_documents, existingDocs) : existingDocs;
    const keptDocs = Array.isArray(keptRaw)
      ? keptRaw.filter((d) => d && d.file_url).map((d) => ({
        title: String(d.title || 'Agreement PDF').trim(),
        file_url: d.file_url,
        filename: d.filename || null,
        uploaded_by: d.uploaded_by || actor.id,
        uploaded_by_name: d.uploaded_by_name || actor.name,
        uploaded_at: d.uploaded_at ? new Date(d.uploaded_at) : new Date()
      }))
      : existingDocs;
    const newFiles = collectUploadedFiles(req, ['agreement_pdfs', 'agreement_pdf']);
    const addedDocs = buildDocEntries(newFiles, b.draft_doc_titles, actor);
    const mergedDraftDocs = [...keptDocs, ...addedDocs];

    doc.draft_documents = mergedDraftDocs;
    doc.draft_pdf_url = mergedDraftDocs[0]?.file_url || null;
    doc.draft_pdf_filename = mergedDraftDocs[0]?.filename || null;
    if (addedDocs.length > 0) {
      doc.draft_uploaded_by = actor.id;
      doc.draft_uploaded_by_name = actor.name;
      doc.draft_uploaded_at = new Date();
    }

    const sendNow = String(b.send_now) === 'true' || b.send_now === true;
    const resetSignature = String(b.reset_signature) === 'true' || b.reset_signature === true;
    const alreadySigned = Boolean(doc.signed_pdf_url || (Array.isArray(doc.signed_documents) && doc.signed_documents.length > 0));
    if (sendNow) {
      if (mergedDraftDocs.length === 0 && !doc.draft_pdf_url) {
        return res.status(400).json({ success: false, message: 'Upload at least one Agreement PDF before sending.' });
      }
      if (!alreadySigned || resetSignature) {
        doc.status = 'sent_to_supplier';
        doc.sent_at = new Date();
      }
    }

    doc.history.push({
      action: sendNow && (!alreadySigned || resetSignature) ? 'sent' : 'updated',
      actor_type: 'admin',
      actor_id: actor.id,
      actor_name: actor.name,
      remarks: sendNow && alreadySigned && !resetSignature
        ? 'Updated documents while preserving supplier signature'
        : (sendNow ? 'Revised PDF sent to supplier for signature' : 'Agreement updated'),
      file_url: doc.draft_pdf_url
    });
    await doc.save();

    if (sendNow && (!alreadySigned || resetSignature)) {
      await Supplier.findByIdAndUpdate(doc.supplier_id, {
        $set: { oem_partner_status: 'sent_to_supplier', requested_partner_type: doc.requested_partner_type, active_oem_agreement_id: doc._id }
      });
      await emitNotification({
        recipient_type: 'supplier',
        supplier_id: doc.supplier_id,
        event_key: 'oem_agreement_sent',
        title: `OEM Agreement Updated (${doc.agreement_number})`,
        message: `Admin sent an updated PDF for "${doc.title}". Please review, sign, and resubmit.`,
        meta: { agreement_id: doc._id, agreement_number: doc.agreement_number }
      });
    }

    return res.json({ success: true, data: doc });
  } catch (err) { return handleErr(res, 'updateOemAgreement', err); }
};

// ── ADMIN: Send an existing draft agreement ─────────────────────────────────
const sendOemAgreement = async (req, res) => {
  try {
    const actor = getActor(req);
    const doc = await OemPartnerAgreement.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (!doc.draft_pdf_url) {
      return res.status(400).json({ success: false, message: 'Agreement PDF is required before sending.' });
    }
    if (doc.status === 'approved') {
      return res.status(400).json({ success: false, message: 'Agreement is already approved.' });
    }

    doc.status = 'sent_to_supplier';
    doc.sent_at = new Date();
    doc.history.push({
      action: 'sent',
      actor_type: 'admin',
      actor_id: actor.id,
      actor_name: actor.name,
      remarks: req.body?.remarks || 'Sent to supplier for signature',
      file_url: doc.draft_pdf_url
    });
    await doc.save();

    await Supplier.findByIdAndUpdate(doc.supplier_id, {
      $set: { oem_partner_status: 'sent_to_supplier', requested_partner_type: doc.requested_partner_type, active_oem_agreement_id: doc._id }
    });

    await emitNotification({
      recipient_type: 'supplier',
      supplier_id: doc.supplier_id,
      event_key: 'oem_agreement_sent',
      title: `OEM Partner Agreement Received (${doc.agreement_number})`,
      message: `Please review, sign, and upload the signed PDF for "${doc.title}".`,
      meta: { agreement_id: doc._id, agreement_number: doc.agreement_number }
    });

    return res.json({ success: true, data: doc });
  } catch (err) { return handleErr(res, 'sendOemAgreement', err); }
};

// ── ADMIN: Approve / Request Revision / Reject signed agreement ─────────────
const reviewOemAgreement = async (req, res) => {
  try {
    const actor = getActor(req);
    const { action, remarks = '' } = req.body || {};
    if (!['approve', 'request_revision', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'action must be approve, request_revision, or reject' });
    }

    const doc = await OemPartnerAgreement.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Agreement not found' });

    const sup = await Supplier.findById(doc.supplier_id);
    if (!sup) return res.status(404).json({ success: false, message: 'Supplier not found' });

    if (action === 'approve') {
      if (!doc.signed_pdf_url) {
        return res.status(400).json({ success: false, message: 'Supplier must upload the signed agreement PDF before approval.' });
      }
      doc.status = 'approved';
      doc.reviewed_by = actor.id;
      doc.reviewed_by_name = actor.name;
      doc.reviewed_at = new Date();
      doc.review_remarks = String(remarks || '').trim();
      doc.history.push({
        action: 'approved',
        actor_type: 'admin',
        actor_id: actor.id,
        actor_name: actor.name,
        remarks: doc.review_remarks || 'OEM Partner agreement approved & activated',
        file_url: doc.signed_pdf_url
      });
      await doc.save();

      const oldPartnerType = sup.partner_type;
      const oldSupplierTypes = sup.supplier_types || [];
      const newPartnerType = doc.requested_partner_type || 'oem_partner';
      const nextAllowed = Array.from(new Set([...(sup.allowed_order_types || ['loose']), 'loose', 'bulk_po']));

      sup.partner_type = newPartnerType;
      sup.requested_partner_type = newPartnerType;
      sup.oem_partner_status = 'confirmed_oem';
      sup.active_oem_agreement_id = doc._id;
      sup.allowed_order_types = nextAllowed;
      sup.commercial_approval_status = 'approved';
      sup.agreements = Array.isArray(sup.agreements) ? sup.agreements : [];
      const approvedDocs = Array.isArray(doc.signed_documents) && doc.signed_documents.length > 0
        ? doc.signed_documents
        : [{ title: `${doc.title} (${doc.agreement_number})`, file_url: doc.signed_pdf_url }];
      for (const sdoc of approvedDocs) {
        if (!sdoc?.file_url) continue;
        sup.agreements.push({
          title: `${sdoc.title || doc.title} (${doc.agreement_number})`,
          file_url: sdoc.file_url,
          valid_from: doc.valid_from,
          valid_to: doc.valid_to,
          uploaded_by: actor.id,
          uploaded_at: new Date()
        });
      }
      sup.partner_type_audit.push({
        old_partner_type: oldPartnerType,
        new_partner_type: newPartnerType,
        old_supplier_types: oldSupplierTypes,
        new_supplier_types: oldSupplierTypes,
        changed_by: actor.id,
        changed_by_name: actor.name,
        reason: `OEM Agreement ${doc.agreement_number} approved`,
        changed_at: new Date()
      });
      await sup.save();

      await SupplierWarehouseMapping.updateMany(
        { supplier_id: sup._id, is_active: true },
        {
          $set: {
            role_in_warehouse: newPartnerType,
            allowed_order_types: nextAllowed,
            updated_by: actor.id,
            updated_by_name: actor.name
          }
        }
      );

      await emitNotification({
        recipient_type: 'supplier',
        supplier_id: sup._id,
        event_key: 'oem_agreement_approved',
        title: `OEM Partnership Confirmed (${doc.agreement_number})`,
        message: `Congratulations! Your signed agreement "${doc.title}" has been approved. You are now a confirmed ${newPartnerType === 'both' ? 'OEM + Own Brand Partner' : 'OEM Partner'} with Bulk PO access unlocked.`,
        meta: { agreement_id: doc._id, agreement_number: doc.agreement_number }
      });

      return res.json({ success: true, message: 'OEM Partner Agreement approved & supplier promoted!', data: doc });
    }

    if (action === 'request_revision') {
      doc.status = 'revision_requested';
      doc.reviewed_by = actor.id;
      doc.reviewed_by_name = actor.name;
      doc.reviewed_at = new Date();
      doc.review_remarks = String(remarks || '').trim();
      doc.history.push({
        action: 'revision_requested',
        actor_type: 'admin',
        actor_id: actor.id,
        actor_name: actor.name,
        remarks: doc.review_remarks || 'Revision requested by Admin'
      });
      await doc.save();

      sup.oem_partner_status = 'agreement_pending';
      await sup.save();

      await emitNotification({
        recipient_type: 'supplier',
        supplier_id: sup._id,
        event_key: 'oem_agreement_revision',
        title: `Agreement Revision Requested (${doc.agreement_number})`,
        message: `Admin requested changes on "${doc.title}": ${doc.review_remarks || 'Please review and resubmit.'}`,
        meta: { agreement_id: doc._id }
      });
      return res.json({ success: true, message: 'Revision requested.', data: doc });
    }

    // reject
    doc.status = 'rejected';
    doc.reviewed_by = actor.id;
    doc.reviewed_by_name = actor.name;
    doc.reviewed_at = new Date();
    doc.review_remarks = String(remarks || '').trim();
    doc.history.push({
      action: 'rejected',
      actor_type: 'admin',
      actor_id: actor.id,
      actor_name: actor.name,
      remarks: doc.review_remarks || 'Rejected by Admin'
    });
    await doc.save();

    if (sup.oem_partner_status !== 'confirmed_oem') {
      sup.oem_partner_status = 'rejected';
      await sup.save();
    }

    await emitNotification({
      recipient_type: 'supplier',
      supplier_id: sup._id,
      event_key: 'oem_agreement_rejected',
      title: `OEM Agreement Rejected (${doc.agreement_number})`,
      message: `Admin rejected "${doc.title}". ${doc.review_remarks || ''}`.trim(),
      meta: { agreement_id: doc._id }
    });

    return res.json({ success: true, message: 'Agreement rejected.', data: doc });
  } catch (err) { return handleErr(res, 'reviewOemAgreement', err); }
};

// ── SUPPLIER: List own OEM agreements (excludes drafts) ─────────────────────
const listMyOemAgreements = async (req, res) => {
  try {
    const data = await OemPartnerAgreement.find({
      supplier_id: req.supplier.id,
      status: { $ne: 'draft' }
    }).sort({ updated_at: -1 }).lean();
    return res.json({ success: true, data });
  } catch (err) { return handleErr(res, 'listMyOemAgreements', err); }
};

// ── SUPPLIER: Upload signed PDF & accept agreement ──────────────────────────
const signOemAgreement = async (req, res) => {
  try {
    const doc = await OemPartnerAgreement.findOne({
      _id: req.params.id,
      supplier_id: req.supplier.id
    });
    if (!doc) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (!['sent_to_supplier', 'revision_requested'].includes(doc.status)) {
      return res.status(400).json({ success: false, message: `Cannot sign agreement in "${doc.status}" status.` });
    }
    const { supplier_signer_name, supplier_signer_designation = '', supplier_remarks = '', terms_accepted, signed_doc_titles } = req.body || {};
    const accepted = terms_accepted === true || String(terms_accepted) === 'true';
    if (!accepted) {
      return res.status(400).json({ success: false, message: 'Please confirm that you accept all terms and covered products/SKUs.' });
    }
    if (!supplier_signer_name || !String(supplier_signer_name).trim()) {
      return res.status(400).json({ success: false, message: 'Authorized signer name is required.' });
    }
    const uploadedSignedFiles = collectUploadedFiles(req, ['signed_pdfs', 'signed_pdf']);
    if (uploadedSignedFiles.length === 0) {
      return res.status(400).json({ success: false, message: 'Please upload at least one signed Agreement PDF file.' });
    }

    const signedDocs = buildDocEntries(uploadedSignedFiles, signed_doc_titles, {
      id: req.supplier.id,
      name: String(supplier_signer_name).trim()
    });
    doc.signed_documents = signedDocs;
    doc.signed_pdf_url = signedDocs[0]?.file_url || null;
    doc.signed_pdf_filename = signedDocs[0]?.filename || null;
    doc.supplier_signer_name = String(supplier_signer_name).trim();
    doc.supplier_signer_designation = String(supplier_signer_designation || '').trim();
    doc.supplier_remarks = String(supplier_remarks || '').trim();
    doc.terms_accepted = true;
    doc.signed_at = new Date();
    doc.status = 'signed_by_supplier';
    doc.history.push({
      action: 'signed',
      actor_type: 'supplier',
      actor_id: req.supplier.id,
      actor_name: doc.supplier_signer_name,
      remarks: doc.supplier_remarks || `Uploaded ${signedDocs.length} signed PDF document(s)`,
      file_url: doc.signed_pdf_url
    });
    await doc.save();

    await Supplier.findByIdAndUpdate(req.supplier.id, {
      $set: { oem_partner_status: 'signed_pending_approval', active_oem_agreement_id: doc._id }
    });

    await emitNotification({
      recipient_type: 'admin',
      supplier_id: req.supplier.id,
      event_key: 'oem_agreement_signed',
      title: `Signed OEM Agreement Ready (${doc.agreement_number})`,
      message: `${req.supplier.company_name} signed & uploaded "${doc.title}". Please review & approve to confirm OEM status.`,
      meta: { agreement_id: doc._id, agreement_number: doc.agreement_number }
    });

    return res.json({ success: true, message: 'Signed agreement submitted for Admin approval.', data: doc });
  } catch (err) { return handleErr(res, 'signOemAgreement', err); }
};

module.exports = {
  uploadAgreementPdf,
  listOemAgreements,
  getSupplierOemAgreements,
  createOemAgreement,
  updateOemAgreement,
  sendOemAgreement,
  reviewOemAgreement,
  listMyOemAgreements,
  signOemAgreement
};
