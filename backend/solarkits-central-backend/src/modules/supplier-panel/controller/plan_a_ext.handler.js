const crypto = require('crypto');
const mongoose = require('mongoose');
const Supplier = require('../models/supplier.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const ServiceResponsibilityConfig = require('../models/management/service_responsibility_config.schema');
const OemReplacementStock = require('../models/management/oem_replacement_stock.schema');
const ProductQrCode = require('../models/management/product_qr_codes.schema');
const CommercialApproval = require('../models/management/commercial_approval.schema');
const SupplierInvoice = require('../models/management/supplier_invoice.schema');
const SupplierRateCard = require('../models/management/supplier_rate_card.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const SupplierPaymentSettings = require('../models/management/supplier_payment_settings.schema');
const ServiceTicket = require('../../solarshop-india/models/india_solarshop_db/solarkits_service_tickets.schema');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');
const { emitNotification } = require('../services/supplierNotification.service');
const { computeOrderProfitability } = require('../services/profitability.service');
const { runTatChecks } = require('../services/tatAlertRunner.service');

const getActor = (req) => ({
    id: req.user?.id || req.user?._id || null,
    name: req.user?.name || req.user?.full_name || req.user?.email || req.user?.company_name || 'Admin',
    role: req.user?.role || 'admin'
});
const toOidOrNull = (val) => (val && mongoose.Types.ObjectId.isValid(val) ? val : null);
const handleErr = (res, label, err) => {
    console.error(`[plan_a_ext] ${label}:`, err);
    return res.status(500).json({ success: false, message: err?.message || 'Internal server error' });
};

// ── STAGE 2A: Service Responsibility Config ──────────────────────────────────
const listServiceConfigs = async (_req, res) => {
    try {
        const raw = await ServiceResponsibilityConfig.find({}).sort({ updated_at: -1 }).lean();
        const supIds = [...new Set(raw.map(r => r.supplier_id?.toString()).filter(Boolean))];
        const sups = supIds.length ? await Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name partner_type').lean() : [];
        const supMap = new Map(sups.map(s => [s._id.toString(), s]));
        return res.json({ success: true, data: raw.map(r => ({ ...r, supplier: supMap.get(r.supplier_id?.toString()) || null })) });
    } catch (err) { return handleErr(res, 'listServiceConfigs', err); }
};

const upsertServiceConfig = async (req, res) => {
    try {
        const actor = getActor(req);
        const { id, supplier_id, template_id, ...rest } = req.body || {};
        const payload = {
            ...rest,
            supplier_id: toOidOrNull(supplier_id),
            template_id: toOidOrNull(template_id),
            updated_by: actor.id,
            updated_by_name: actor.name
        };
        const doc = id && mongoose.Types.ObjectId.isValid(id)
            ? await ServiceResponsibilityConfig.findByIdAndUpdate(id, { $set: payload }, { new: true }).lean()
            : await ServiceResponsibilityConfig.create(payload);
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertServiceConfig', err); }
};

// ── STAGE 2B: Dedicated OEM Replacement Inverter Stock ───────────────────────
const listReplacementStocks = async (req, res) => {
    try {
        const { supplier_id, warehouse_id } = req.query;
        const query = {};
        if (toOidOrNull(supplier_id)) query.supplier_id = supplier_id;
        if (toOidOrNull(warehouse_id)) query.warehouse_id = warehouse_id;
        const raw = await OemReplacementStock.find(query).sort({ needs_replenishment: -1, updated_at: -1 }).lean();
        const supIds = [...new Set(raw.map(r => r.supplier_id?.toString()).filter(Boolean))];
        const whIds = [...new Set(raw.map(r => r.warehouse_id?.toString()).filter(Boolean))];
        const [sups, whMap] = await Promise.all([
            supIds.length ? Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name').lean() : [],
            whIds.length ? buildWarehouseMap(whIds) : Promise.resolve(new Map())
        ]);
        const supMap = new Map(sups.map(s => [s._id.toString(), s]));
        return res.json({
            success: true,
            data: raw.map(r => ({
                ...r,
                supplier: supMap.get(r.supplier_id?.toString()) || null,
                warehouse: whMap.get(r.warehouse_id?.toString()) || null
            }))
        });
    } catch (err) { return handleErr(res, 'listReplacementStocks', err); }
};

const upsertReplacementStock = async (req, res) => {
    try {
        const actor = getActor(req);
        const { supplier_id, warehouse_id, brand_name, model_name, inverter_type = 'On-grid', capacity_kw, opening_stock = 0, received_stock = 0, min_stock_level = 2 } = req.body || {};
        if (!toOidOrNull(supplier_id) || !toOidOrNull(warehouse_id) || !brand_name || !model_name) {
            return res.status(400).json({ success: false, message: 'supplier_id, warehouse_id, brand_name, and model_name are required' });
        }
        let doc = await OemReplacementStock.findOne({ supplier_id, warehouse_id, model_name });
        if (!doc) {
            const avail = Number(opening_stock) + Number(received_stock);
            doc = await OemReplacementStock.create({
                supplier_id, warehouse_id, brand_name, model_name, inverter_type,
                capacity_kw: Number(capacity_kw || 0),
                opening_stock: Number(opening_stock),
                received_stock: Number(received_stock),
                available_stock: avail,
                min_stock_level: Number(min_stock_level),
                needs_replenishment: avail <= Number(min_stock_level),
                ledger: avail > 0 ? [{ action: 'opening', qty: avail, actor_id: actor.id, actor_name: actor.name, remarks: 'Initial dedicated replacement stock' }] : [],
                updated_by: actor.id, updated_by_name: actor.name
            });
        } else {
            const addQty = Number(received_stock || 0);
            if (addQty > 0) {
                doc.received_stock += addQty;
                doc.available_stock += addQty;
                doc.ledger.push({ action: 'received', qty: addQty, actor_id: actor.id, actor_name: actor.name, remarks: 'Replacement stock received' });
            }
            doc.min_stock_level = Number(min_stock_level ?? doc.min_stock_level);
            doc.needs_replenishment = doc.available_stock <= doc.min_stock_level;
            doc.updated_by = actor.id;
            doc.updated_by_name = actor.name;
            await doc.save();
        }
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertReplacementStock', err); }
};

const issueReplacementFromStock = async (req, res) => {
    try {
        const { id } = req.params;
        const actor = getActor(req);
        const { ticket_id, old_serial_number, replacement_serial_number, qty = 1, warranty_verified = true, defective_condition = null, oem_reimbursement_status = 'pending', remarks = null } = req.body || {};
        // Strict Business Rule: Cannot issue replacement stock without an approved service ticket
        if (!ticket_id) {
            return res.status(400).json({ success: false, message: 'Approved service ticket_id is mandatory before issuing replacement stock.' });
        }
        const doc = await OemReplacementStock.findById(id);
        if (!doc) return res.status(404).json({ success: false, message: 'Replacement stock record not found' });
        const issueQty = Math.max(1, Number(qty));
        if (doc.available_stock < issueQty) {
            return res.status(400).json({ success: false, message: `Insufficient dedicated replacement stock (${doc.available_stock} available). Raise OEM replacement request.` });
        }
        doc.available_stock -= issueQty;
        doc.issued_stock += issueQty;
        doc.needs_replenishment = doc.available_stock <= doc.min_stock_level;
        doc.ledger.push({
            action: 'issued', qty: issueQty, ticket_id,
            old_serial_number: old_serial_number || null,
            replacement_serial_number: replacement_serial_number || null,
            warranty_verified: Boolean(warranty_verified),
            defective_condition, oem_reimbursement_status, remarks,
            actor_id: actor.id, actor_name: actor.name
        });
        await doc.save();

        // Update linked service ticket if valid ObjectId or ticket_number
        const tFilter = mongoose.Types.ObjectId.isValid(ticket_id) ? { _id: ticket_id } : { ticket_number: String(ticket_id).toUpperCase() };
        await ServiceTicket.findOneAndUpdate(tFilter, {
            $set: {
                old_inverter_serial: old_serial_number || null,
                replacement_inverter_serial: replacement_serial_number || null,
                defective_return_status: 'pending',
                replacement_stock_id: doc._id,
                ticket_status: 'replacement_processing'
            }
        }).catch(() => {});

        if (doc.needs_replenishment) {
            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: doc.supplier_id,
                event_key: 'replacement_stock_low',
                title: `Low Replacement Stock: ${doc.model_name}`,
                message: `Dedicated OEM replacement stock for ${doc.brand_name} ${doc.model_name} dropped to ${doc.available_stock} (min ${doc.min_stock_level}).`,
                meta: { stock_id: doc._id, available: doc.available_stock }
            });
        }
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'issueReplacementFromStock', err); }
};

// ── STAGE 2C: Product QR Codes & Public Scan Service Ticket ──────────────────
const listQrCodes = async (req, res) => {
    try {
        const { supplier_id, warehouse_id } = req.query;
        const query = {};
        if (toOidOrNull(supplier_id)) query.supplier_id = supplier_id;
        if (toOidOrNull(warehouse_id)) query.warehouse_id = warehouse_id;
        const raw = await ProductQrCode.find(query).sort({ created_at: -1 }).limit(300).lean();
        const supIds = [...new Set(raw.map(r => r.supplier_id?.toString()).filter(Boolean))];
        const sups = supIds.length ? await Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name').lean() : [];
        const supMap = new Map(sups.map(s => [s._id.toString(), s]));
        return res.json({ success: true, data: raw.map(r => ({ ...r, supplier: supMap.get(r.supplier_id?.toString()) || null })) });
    } catch (err) { return handleErr(res, 'listQrCodes', err); }
};

const createQrCode = async (req, res) => {
    try {
        const actor = getActor(req);
        const { serial_number, supplier_id, warehouse_id, brand_name, model_name, capacity_kw, ...rest } = req.body || {};
        if (!serial_number || !toOidOrNull(supplier_id) || !brand_name || !model_name) {
            return res.status(400).json({ success: false, message: 'serial_number, supplier_id, brand_name, and model_name are required' });
        }
        const qrToken = `SKQR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const doc = await ProductQrCode.create({
            ...rest,
            qr_code: qrToken,
            serial_number: String(serial_number).trim(),
            supplier_id,
            warehouse_id: toOidOrNull(warehouse_id),
            brand_name: String(brand_name).trim(),
            model_name: String(model_name).trim(),
            capacity_kw: Number(capacity_kw || 0),
            created_by: actor.id
        });
        return res.status(201).json({ success: true, data: doc });
    } catch (err) {
        if (err?.code === 11000) return res.status(409).json({ success: false, message: 'Serial number already registered with a QR code.' });
        return handleErr(res, 'createQrCode', err);
    }
};

const publicLookupQr = async (req, res) => {
    try {
        const { qrCode } = req.params;
        const qr = await ProductQrCode.findOne({ qr_code: String(qrCode).trim().toUpperCase() }).lean();
        if (!qr) return res.status(404).json({ success: false, message: 'QR code not found' });
        const sup = await Supplier.findById(qr.supplier_id).select('company_name brand_name').lean();
        const inWarranty = qr.warranty_end_date ? new Date(qr.warranty_end_date) >= new Date() : null;
        return res.json({
            success: true,
            data: {
                ...qr,
                supplier_name: sup?.company_name || null,
                warranty_status: inWarranty === null ? 'unknown' : (inWarranty ? 'in_warranty' : 'out_of_warranty')
            }
        });
    } catch (err) { return handleErr(res, 'publicLookupQr', err); }
};

const publicRaiseQrTicket = async (req, res) => {
    try {
        const { qrCode } = req.params;
        const { customer_name, customer_phone, issue_description, problem_category = 'product', priority = 'medium', installation_location = null } = req.body || {};
        if (!customer_name || !issue_description) {
            return res.status(400).json({ success: false, message: 'customer_name and issue_description are required' });
        }
        const qr = await ProductQrCode.findOne({ qr_code: String(qrCode).trim().toUpperCase() }).lean();
        if (!qr) return res.status(404).json({ success: false, message: 'QR code not found' });
        const sup = await Supplier.findById(qr.supplier_id).select('company_name').lean();
        const inWarranty = qr.warranty_end_date ? new Date(qr.warranty_end_date) >= new Date() : null;

        const year = new Date().getFullYear();
        const count = await ServiceTicket.countDocuments();
        const ticketNumber = `SKT-${year}-${String(count + 1).padStart(6, '0')}`;
        const deadline = new Date(Date.now() + 48 * 3600000);

        const ticket = await ServiceTicket.create({
            ticket_number: ticketNumber,
            raised_by_type: 'qr_customer',
            raised_by_id: qr._id,
            raised_by_name: customer_name,
            ticket_type: problem_category === 'replacement' ? 'replacement' : 'product',
            priority,
            assigned_department: 'support',
            resolution_tat_hours: 48,
            tat_deadline: deadline,
            order_number: qr.po_number || null,
            invoice_number: qr.invoice_no || null,
            item_name: `${qr.brand_name} ${qr.model_name} (${qr.capacity_kw} kW)`,
            issue_description: `${issue_description}${installation_location ? ` | Location: ${installation_location}` : ''}`,
            ticket_status: 'open',
            service_owner_type: qr.service_responsibility || 'front_end',
            assigned_supplier_id: qr.supplier_id,
            assigned_supplier_name: sup?.company_name || null,
            qr_code: qr.qr_code,
            serial_number: qr.serial_number,
            product_brand: qr.brand_name,
            product_model: qr.model_name,
            warranty_status: inWarranty === null ? 'unknown' : (inWarranty ? 'in_warranty' : 'out_of_warranty'),
            status_history: [{
                status: 'open', actor_type: 'qr_customer', actor_name: customer_name,
                comment: `Raised via QR Scan (${qr.qr_code} / Serial: ${qr.serial_number})`
            }]
        });

        await emitNotification({
            recipient_type: 'supplier',
            supplier_id: qr.supplier_id,
            event_key: 'service_ticket_new',
            title: `New QR Service Ticket: ${ticketNumber}`,
            message: `${qr.brand_name} ${qr.model_name} (${qr.serial_number}) — ${issue_description}`,
            meta: { ticket_id: ticket._id, ticket_number: ticketNumber, qr_code: qr.qr_code }
        });

        return res.status(201).json({ success: true, data: ticket });
    } catch (err) { return handleErr(res, 'publicRaiseQrTicket', err); }
};

const listAdminServiceTickets = async (req, res) => {
    try {
        const { supplier_id, service_owner_type } = req.query;
        const query = { deleted_at: null };
        if (toOidOrNull(supplier_id)) query.assigned_supplier_id = supplier_id;
        if (service_owner_type && service_owner_type !== 'all') query.service_owner_type = service_owner_type;
        const data = await ServiceTicket.find(query).sort({ created_at: -1 }).limit(200).lean();
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listAdminServiceTickets', err); }
};

const assignTicketToSupplier = async (req, res) => {
    try {
        const { ticketId } = req.params;
        const actor = getActor(req);
        const { supplier_id, service_owner_type = 'front_end', assigned_engineer_name = null, assigned_engineer_phone = null, comment = null } = req.body || {};
        if (!toOidOrNull(supplier_id)) return res.status(400).json({ success: false, message: 'Valid supplier_id is required' });
        const sup = await Supplier.findById(supplier_id).select('company_name').lean();
        const doc = await ServiceTicket.findByIdAndUpdate(ticketId, {
            $set: {
                assigned_supplier_id: supplier_id,
                assigned_supplier_name: sup?.company_name || null,
                service_owner_type,
                assigned_engineer_name,
                assigned_engineer_phone
            },
            $push: {
                status_history: {
                    status: 'under_review', actor_type: 'admin', actor_id: actor.id, actor_name: actor.name,
                    comment: comment || `Routed to ${sup?.company_name || supplier_id} (${service_owner_type})`
                }
            }
        }, { new: true }).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Ticket not found' });
        await emitNotification({
            recipient_type: 'supplier',
            supplier_id,
            event_key: 'service_ticket_assigned',
            title: `Service Ticket Assigned: ${doc.ticket_number}`,
            message: `Ticket ${doc.ticket_number} assigned to your team (${service_owner_type}).`,
            meta: { ticket_id: doc._id, ticket_number: doc.ticket_number }
        });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'assignTicketToSupplier', err); }
};

// ── STAGE 3A: Director Commercial Approvals ──────────────────────────────────
const listApprovals = async (req, res) => {
    try {
        const { status, action_type, supplier_id } = req.query;
        const query = {};
        if (status && status !== 'all') query.status = status;
        if (action_type && action_type !== 'all') query.action_type = action_type;
        if (toOidOrNull(supplier_id)) query.supplier_id = supplier_id;
        const raw = await CommercialApproval.find(query).sort({ created_at: -1 }).lean();
        const supIds = [...new Set(raw.map(r => r.supplier_id?.toString()).filter(Boolean))];
        const sups = supIds.length ? await Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name').lean() : [];
        const supMap = new Map(sups.map(s => [s._id.toString(), s]));
        return res.json({ success: true, data: raw.map(r => ({ ...r, supplier: supMap.get(r.supplier_id?.toString()) || null })) });
    } catch (err) { return handleErr(res, 'listApprovals', err); }
};

const createApproval = async (req, res) => {
    try {
        const actor = getActor(req);
        const { supplier_id, warehouse_id, action_type, title, old_value, new_value, remarks } = req.body || {};
        if (!toOidOrNull(supplier_id) || !action_type || !title) {
            return res.status(400).json({ success: false, message: 'supplier_id, action_type, and title are required' });
        }
        const doc = await CommercialApproval.create({
            supplier_id, warehouse_id: toOidOrNull(warehouse_id),
            action_type, title, old_value, new_value, remarks,
            proposed_by: actor.id, proposed_by_name: actor.name,
            history: [{ action: 'proposed', actor_id: actor.id, actor_name: actor.name, actor_role: actor.role, old_value, new_value, remarks }]
        });
        await emitNotification({
            recipient_type: 'supplier', supplier_id,
            event_key: 'director_approval_pending',
            title: `Approval Pending: ${title}`,
            message: `New ${action_type.replace('_', ' ')} proposal awaiting Director review.`,
            meta: { approval_id: doc._id }
        });
        return res.status(201).json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'createApproval', err); }
};

const reviewApproval = async (req, res) => {
    try {
        const { id } = req.params;
        const actor = getActor(req);
        const { status, remarks = null } = req.body || {};
        if (!['approved', 'rejected', 'returned'].includes(status)) {
            return res.status(400).json({ success: false, message: 'status must be approved, rejected, or returned' });
        }
        const doc = await CommercialApproval.findByIdAndUpdate(id, {
            $set: { status, reviewed_by: actor.id, reviewed_by_name: actor.name, reviewed_at: new Date(), review_remarks: remarks },
            $push: { history: { action: status, actor_id: actor.id, actor_name: actor.name, actor_role: actor.role, remarks } }
        }, { new: true }).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Approval record not found' });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'reviewApproval', err); }
};

// ── STAGE 3B: Full Billing / Accounts & Separate Payment Release ─────────────
const listInvoices = async (req, res) => {
    try {
        const { supplier_id, invoice_status, payment_status } = req.query;
        const query = {};
        if (toOidOrNull(supplier_id)) query.supplier_id = supplier_id;
        if (invoice_status && invoice_status !== 'all') query.invoice_status = invoice_status;
        if (payment_status && payment_status !== 'all') query.payment_status = payment_status;
        const raw = await SupplierInvoice.find(query).sort({ created_at: -1 }).lean();
        const supIds = [...new Set(raw.map(r => r.supplier_id?.toString()).filter(Boolean))];
        const sups = supIds.length ? await Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name').lean() : [];
        const supMap = new Map(sups.map(s => [s._id.toString(), s]));
        const summary = {
            total_billed: raw.reduce((s, x) => s + (Number(x.total_invoice_value) || 0), 0),
            pending_verification: raw.filter(x => x.invoice_status === 'submitted').length,
            approved_count: raw.filter(x => x.invoice_status === 'approved').length,
            payments_released: raw.filter(x => x.payment_status === 'released').reduce((s, x) => s + (Number(x.paid_amount || x.total_invoice_value) || 0), 0),
            outstanding_payable: raw.filter(x => x.payment_status !== 'released' && x.invoice_status !== 'returned').reduce((s, x) => s + (Number(x.total_invoice_value) || 0), 0)
        };
        return res.json({ success: true, summary, data: raw.map(r => ({ ...r, supplier: supMap.get(r.supplier_id?.toString()) || null })) });
    } catch (err) { return handleErr(res, 'listInvoices', err); }
};

const createInvoice = async (req, res) => {
    try {
        const b = req.body || {};
        const supplierId = req.user?.supplier_id || req.user?.id || b.supplier_id;
        if (!toOidOrNull(supplierId) || !b.po_number || !b.invoice_number) {
            return res.status(400).json({ success: false, message: 'supplier_id, po_number, and invoice_number are required' });
        }
        const qty = Number(b.qty_supplied || 0);
        const rate = Number(b.rate_per_unit || 0);
        const disc = Number(b.discount || 0);
        const taxable = Math.max(0, (qty * rate) - disc);
        const gstPct = Number(b.gst_percent ?? 18);
        const gstAmt = Math.round(taxable * gstPct) / 100;
        const freight = Number(b.freight_charges || 0);
        const total = Math.round((taxable + gstAmt + freight) * 100) / 100;
        const creditDays = Number(b.credit_period_days || 0);
        const dueDate = new Date(Date.now() + creditDays * 86400000);

        const doc = await SupplierInvoice.create({
            supplier_id: supplierId,
            warehouse_id: toOidOrNull(b.warehouse_id),
            po_id: toOidOrNull(b.po_id),
            po_number: b.po_number,
            invoice_number: b.invoice_number,
            invoice_date: b.invoice_date || new Date(),
            product_details: b.product_details || null,
            inverter_type: b.inverter_type || null,
            capacity_kw: b.capacity_kw ? Number(b.capacity_kw) : null,
            qty_supplied: qty,
            rate_per_unit: rate,
            discount: disc,
            taxable_amount: taxable,
            gst_percent: gstPct,
            gst_amount: gstAmt,
            freight_charges: freight,
            total_invoice_value: total,
            eway_bill_no: b.eway_bill_no || null,
            transporter_details: b.transporter_details || null,
            credit_period_days: creditDays,
            due_date: dueDate
        });
        await emitNotification({
            recipient_type: 'admin',
            event_key: 'invoice_uploaded',
            title: `New Invoice: ${doc.invoice_number}`,
            message: `Invoice ${doc.invoice_number} for PO ${doc.po_number} (₹${total.toLocaleString('en-IN')}) submitted for verification.`,
            meta: { invoice_id: doc._id, po_number: doc.po_number }
        });
        return res.status(201).json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'createInvoice', err); }
};

const verifyOrApproveInvoice = async (req, res) => {
    try {
        const { id } = req.params;
        const actor = getActor(req);
        const { invoice_status, grn_verified_qty = null, verification_remarks = null } = req.body || {};
        if (!['verified', 'approved', 'returned'].includes(invoice_status)) {
            return res.status(400).json({ success: false, message: 'Invalid invoice_status' });
        }
        const update = { invoice_status, verification_remarks };
        if (grn_verified_qty !== null && grn_verified_qty !== undefined) update.grn_verified_qty = Number(grn_verified_qty);
        if (invoice_status === 'approved') {
            update.approved_by = actor.id;
            update.approved_by_name = actor.name;
            update.approved_at = new Date();
        }
        const doc = await SupplierInvoice.findByIdAndUpdate(id, { $set: update }, { new: true }).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Invoice not found' });
        if (invoice_status === 'returned') {
            await emitNotification({
                recipient_type: 'supplier', supplier_id: doc.supplier_id,
                event_key: 'invoice_rejected',
                title: `Invoice Returned: ${doc.invoice_number}`,
                message: verification_remarks || `Invoice ${doc.invoice_number} returned for correction.`,
                meta: { invoice_id: doc._id }
            });
        }
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'verifyOrApproveInvoice', err); }
};

const releaseInvoicePayment = async (req, res) => {
    try {
        const { id } = req.params;
        const actor = getActor(req);
        const { payment_reference, paid_amount = null } = req.body || {};
        const doc = await SupplierInvoice.findById(id);
        if (!doc) return res.status(404).json({ success: false, message: 'Invoice not found' });
        if (doc.invoice_status !== 'approved') {
            return res.status(400).json({ success: false, message: 'Invoice must be APPROVED before payment release (separate permission rule).' });
        }
        doc.payment_status = 'released';
        doc.payment_reference = payment_reference || `PAY-${Date.now()}`;
        doc.paid_amount = paid_amount !== null ? Number(paid_amount) : doc.total_invoice_value;
        doc.payment_released_by = actor.id;
        doc.payment_released_by_name = actor.name;
        doc.payment_released_at = new Date();
        await doc.save();

        await emitNotification({
            recipient_type: 'supplier', supplier_id: doc.supplier_id,
            event_key: 'payment_processed',
            title: `Payment Released: ${doc.invoice_number}`,
            message: `₹${doc.paid_amount.toLocaleString('en-IN')} released for ${doc.invoice_number} (Ref: ${doc.payment_reference}).`,
            meta: { invoice_id: doc._id, ref: doc.payment_reference }
        });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'releaseInvoicePayment', err); }
};

// ── STAGE 3C: Manual Trigger for Automated TAT Check Runner ──────────────────
const executeTatCheckNow = async (_req, res) => {
    try {
        const result = await runTatChecks();
        return res.json({ success: true, data: result });
    } catch (err) { return handleErr(res, 'executeTatCheckNow', err); }
};

// ── STAGE 3D: Live Admin Reports (Zero Static Data) ──────────────────────────
const getReport = async (req, res) => {
    try {
        const { reportKey } = req.params;
        if (reportKey === 'supply_performance' || reportKey === 'overdue_orders' || reportKey === 'tat_performance') {
            const pos = await PurchaseOrder.find({}).sort({ created_at: -1 }).limit(300).lean();
            const filtered = reportKey === 'overdue_orders' ? pos.filter(p => (p.delay_days || 0) > 0 || ['dispatch_overdue', 'delivery_overdue'].includes(p.tat_status)) : pos;
            return res.json({
                success: true,
                report: reportKey,
                columns: ['po_number', 'order_type', 'status', 'tat_status', 'delay_days', 'expected_delivery_date', 'total_target_qty'],
                data: filtered.map(p => ({
                    po_number: p.po_number, order_type: p.order_type, status: p.status,
                    tat_status: p.tat_status, delay_days: p.delay_days || 0,
                    expected_delivery_date: p.expected_delivery_date ? new Date(p.expected_delivery_date).toISOString().slice(0, 10) : '',
                    total_target_qty: p.total_target_qty || (p.items || []).reduce((s, i) => s + (i.qty || 0), 0)
                }))
            });
        }
        if (reportKey === 'rate_comparison' || reportKey === 'qty_slab_rates') {
            const rates = await SupplierRateCard.find({}).sort({ is_above_benchmark: -1, updated_at: -1 }).lean();
            return res.json({
                success: true,
                report: reportKey,
                columns: ['project_type', 'product_type', 'rate_mode', 'asking_rate', 'agreed_rate', 'benchmark_rate', 'variance_percent', 'approval_status'],
                data: rates.map(r => ({
                    project_type: r.project_type, product_type: r.product_type, rate_mode: r.rate_mode,
                    asking_rate: r.asking_rate, agreed_rate: r.agreed_rate ?? '', benchmark_rate: r.benchmark_rate ?? '',
                    variance_percent: r.variance_percent ?? 0, approval_status: r.approval_status
                }))
            });
        }
        if (reportKey === 'profitability_by_po') {
            const pos = await PurchaseOrder.find({}).sort({ created_at: -1 }).limit(300).lean();
            const rows = pos.map(computeOrderProfitability).filter(Boolean);
            return res.json({
                success: true,
                report: reportKey,
                columns: ['po_number', 'order_type', 'profit_status', 'net_sales_value_excl_gst', 'total_landed_cost_excl_gst', 'weighted_avg_landed_unit_cost', 'profit_percent'],
                data: rows
            });
        }
        if (reportKey === 'outstanding_billing' || reportKey === 'payment_history') {
            const invs = await SupplierInvoice.find({}).sort({ created_at: -1 }).lean();
            const rows = reportKey === 'outstanding_billing' ? invs.filter(i => i.payment_status !== 'released') : invs;
            return res.json({
                success: true,
                report: reportKey,
                columns: ['invoice_number', 'po_number', 'qty_supplied', 'total_invoice_value', 'invoice_status', 'payment_status', 'payment_reference'],
                data: rows.map(i => ({
                    invoice_number: i.invoice_number, po_number: i.po_number, qty_supplied: i.qty_supplied,
                    total_invoice_value: i.total_invoice_value, invoice_status: i.invoice_status,
                    payment_status: i.payment_status, payment_reference: i.payment_reference || ''
                }))
            });
        }
        if (reportKey === 'oem_replacement_inventory') {
            const stocks = await OemReplacementStock.find({}).lean();
            return res.json({
                success: true,
                report: reportKey,
                columns: ['brand_name', 'model_name', 'inverter_type', 'capacity_kw', 'available_stock', 'issued_stock', 'min_stock_level', 'needs_replenishment'],
                data: stocks
            });
        }
        if (reportKey === 'service_tickets' || reportKey === 'qr_service_history') {
            const tks = await ServiceTicket.find({ deleted_at: null }).sort({ created_at: -1 }).limit(300).lean();
            const rows = reportKey === 'qr_service_history' ? tks.filter(t => Boolean(t.qr_code)) : tks;
            return res.json({
                success: true,
                report: reportKey,
                columns: ['ticket_number', 'service_owner_type', 'qr_code', 'serial_number', 'warranty_status', 'ticket_status', 'is_overdue'],
                data: rows
            });
        }
        if (reportKey === 'supplier_scorecard' || reportKey === 'allocation') {
            const mappings = await SupplierWarehouseMapping.find({ is_active: true }).lean();
            const sups = await Supplier.find({}).select('company_name brand_name partner_type').lean();
            const supMap = new Map(sups.map(s => [s._id.toString(), s]));
            return res.json({
                success: true,
                report: reportKey,
                columns: ['company_name', 'partner_type', 'role_in_warehouse', 'priority', 'supply_capacity', 'lead_time_days'],
                data: mappings.map(m => {
                    const s = supMap.get(m.supplier_id?.toString());
                    return {
                        company_name: s?.company_name || m.supplier_id,
                        partner_type: s?.partner_type || '',
                        role_in_warehouse: m.role_in_warehouse,
                        priority: m.priority,
                        supply_capacity: m.supply_capacity,
                        lead_time_days: m.lead_time_days
                    };
                })
            });
        }
        if (reportKey === 'oem_procurement') {
            const [pos, sups] = await Promise.all([
                PurchaseOrder.find({ status: { $ne: 'cancelled' } }).lean(),
                Supplier.find({ partner_type: { $in: ['oem_partner', 'both'] } }).select('company_name brand_name partner_type').lean()
            ]);
            const supMap = new Map(sups.map(s => [String(s._id), s]));
            const agg = new Map();
            for (const po of pos) {
                const sid = String(po.supplier_id);
                if (!supMap.has(sid)) continue;
                const sup = supMap.get(sid);
                const qty = (po.items || []).reduce((s, it) => s + Number(it.qty || 0), 0);
                const val = (po.items || []).reduce((s, it) => s + (Number(it.qty || 0) * Number(it.order_price || 0)), 0);
                if (!agg.has(sid)) agg.set(sid, { company_name: sup.company_name, brand_name: sup.brand_name || '—', partner_type: sup.partner_type, po_count: 0, total_qty: 0, total_value: 0 });
                const entry = agg.get(sid);
                entry.po_count += 1;
                entry.total_qty += qty;
                entry.total_value += val;
            }
            return res.json({
                success: true,
                report: reportKey,
                columns: ['company_name', 'brand_name', 'partner_type', 'po_count', 'total_qty', 'total_value'],
                data: [...agg.values()].map(r => ({ ...r, total_value: Math.round(r.total_value * 100) / 100 }))
            });
        }
        if (reportKey === 'state_cluster_allocation') {
            const mappings = await SupplierWarehouseMapping.find({ is_active: true }).lean();
            const [sups, whMap] = await Promise.all([
                Supplier.find({}).select('company_name partner_type').lean(),
                buildWarehouseMap(mappings.map(m => m.warehouse_id))
            ]);
            const supMap = new Map(sups.map(s => [String(s._id), s]));
            return res.json({
                success: true,
                report: reportKey,
                columns: ['warehouse_name', 'state_name', 'districts', 'company_name', 'role_in_warehouse', 'priority', 'allowed_order_types', 'supply_capacity'],
                data: mappings.map(m => {
                    const wh = whMap.get(String(m.warehouse_id));
                    const s = supMap.get(String(m.supplier_id));
                    return {
                        warehouse_name: wh?.name || m.warehouse_id,
                        state_name: wh?.state_name || '—',
                        districts: (m.district_names || []).join(', ') || 'All',
                        company_name: s?.company_name || m.supplier_id,
                        role_in_warehouse: m.role_in_warehouse,
                        priority: m.priority,
                        allowed_order_types: (m.allowed_order_types || []).join(', '),
                        supply_capacity: m.supply_capacity || 0
                    };
                })
            });
        }
        if (reportKey === 'kit_order_type_supply') {
            const pos = await PurchaseOrder.find({ status: { $ne: 'cancelled' } }).lean();
            const agg = new Map();
            for (const po of pos) {
                const key = `${po.order_type || 'regular'}::${po.rate_snapshot?.project_type || 'General'}`;
                const qty = (po.items || []).reduce((s, it) => s + Number(it.qty || 0), 0);
                const val = (po.items || []).reduce((s, it) => s + (Number(it.qty || 0) * Number(it.order_price || 0)), 0);
                if (!agg.has(key)) agg.set(key, { order_type: po.order_type || 'regular', kit_or_project: po.rate_snapshot?.project_type || 'General', po_count: 0, total_qty: 0, total_value: 0 });
                const entry = agg.get(key);
                entry.po_count += 1;
                entry.total_qty += qty;
                entry.total_value += val;
            }
            return res.json({
                success: true,
                report: reportKey,
                columns: ['order_type', 'kit_or_project', 'po_count', 'total_qty', 'total_value'],
                data: [...agg.values()].map(r => ({ ...r, total_value: Math.round(r.total_value * 100) / 100 }))
            });
        }
        if (reportKey === 'inverter_profitability') {
            const pos = await PurchaseOrder.find({ status: { $ne: 'cancelled' } }).lean();
            const agg = new Map();
            for (const po of pos) {
                const invType = po.rate_snapshot?.product_type || 'Inverter';
                const cap = po.rate_snapshot?.capacity_kw ?? 'N/A';
                const key = `${invType}::${cap}`;
                const cost = (po.items || []).reduce((s, it) => s + (Number(it.qty || 0) * Number(it.order_price || 0)), 0) + Number(po.rate_snapshot?.freight_charge || 0);
                const rev = Number(po.net_sales_value_excl_gst || 0);
                if (!agg.has(key)) agg.set(key, { product_type: invType, capacity_kw: cap, po_count: 0, revenue_excl_gst: 0, landed_cost: 0 });
                const entry = agg.get(key);
                entry.po_count += 1;
                entry.revenue_excl_gst += rev;
                entry.landed_cost += cost;
            }
            return res.json({
                success: true,
                report: reportKey,
                columns: ['product_type', 'capacity_kw', 'po_count', 'revenue_excl_gst', 'landed_cost', 'gross_margin', 'margin_percent'],
                data: [...agg.values()].map(r => {
                    const margin = Math.round((r.revenue_excl_gst - r.landed_cost) * 100) / 100;
                    const pct = r.revenue_excl_gst > 0 ? Math.round((margin / r.revenue_excl_gst) * 10000) / 100 : 0;
                    return { ...r, revenue_excl_gst: Math.round(r.revenue_excl_gst * 100) / 100, landed_cost: Math.round(r.landed_cost * 100) / 100, gross_margin: margin, margin_percent: pct };
                })
            });
        }
        if (reportKey === 'service_resolution_tat') {
            const tks = await ServiceTicket.find({ deleted_at: null }).sort({ created_at: -1 }).limit(400).lean();
            return res.json({
                success: true,
                report: reportKey,
                columns: ['ticket_number', 'assigned_supplier_name', 'service_owner_type', 'resolution_tat_hours', 'actual_hours', 'is_overdue', 'ticket_status'],
                data: tks.map(t => {
                    const start = new Date(t.created_at || Date.now()).getTime();
                    const end = t.resolved_at || t.closed_at ? new Date(t.resolved_at || t.closed_at).getTime() : Date.now();
                    return {
                        ticket_number: t.ticket_number,
                        assigned_supplier_name: t.assigned_supplier_name || 'Internal',
                        service_owner_type: t.service_owner_type || 'internal',
                        resolution_tat_hours: t.resolution_tat_hours || 48,
                        actual_hours: Math.round(((end - start) / 3600000) * 10) / 10,
                        is_overdue: Boolean(t.is_overdue),
                        ticket_status: t.ticket_status
                    };
                })
            });
        }
        return res.status(400).json({ success: false, message: `Unknown report key: ${reportKey}` });
    } catch (err) { return handleErr(res, 'getReport', err); }
};

// ── Unified Overall Settings (Plan A — Section 12) ───────────────────────────
const getOverallSettings = async (_req, res) => {
    try {
        const SupplierOverallSettings = require('../models/management/supplier_overall_settings.schema');
        let doc = await SupplierOverallSettings.findOne({ config_key: 'GLOBAL' }).lean();
        if (!doc) doc = (await SupplierOverallSettings.create({ config_key: 'GLOBAL' })).toObject();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'getOverallSettings', err); }
};

const saveOverallSettings = async (req, res) => {
    try {
        const SupplierOverallSettings = require('../models/management/supplier_overall_settings.schema');
        const actor = getActor(req);
        const body = { ...(req.body || {}) };
        delete body._id;
        delete body.config_key;
        const doc = await SupplierOverallSettings.findOneAndUpdate(
            { config_key: 'GLOBAL' },
            { $set: { ...body, updated_by_name: actor.name } },
            { upsert: true, new: true }
        ).lean();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'saveOverallSettings', err); }
};

module.exports = {
    listServiceConfigs, upsertServiceConfig,
    listReplacementStocks, upsertReplacementStock, issueReplacementFromStock,
    listQrCodes, createQrCode, publicLookupQr, publicRaiseQrTicket,
    listAdminServiceTickets, assignTicketToSupplier,
    listApprovals, createApproval, reviewApproval,
    listInvoices, createInvoice, verifyOrApproveInvoice, releaseInvoicePayment,
    executeTatCheckNow,
    getReport,
    getOverallSettings,
    saveOverallSettings
};
