const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const Supplier = require('../models/supplier.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const SupplierRateCard = require('../models/management/supplier_rate_card.schema');
const SupplierStaff = require('../models/management/supplier_staff.schema');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');
const { emitNotification } = require('../services/supplierNotification.service');
const ProductTemplate = require('../models/core_db/product_templates.schema');

const getCoreDb = () => ProductTemplate.db.db;
const getCwDb = () => PurchaseOrder.db.db;

const getActor = (req) => ({
    id: req.user?.id || req.user?._id || null,
    name: req.user?.name || req.user?.full_name || req.user?.email || 'Admin'
});
const toOidArray = (arr) => (Array.isArray(arr) ? arr : []).filter(v => v && mongoose.Types.ObjectId.isValid(v)).map(v => new mongoose.Types.ObjectId(v));
const handleErr = (res, label, err) => {
    console.error(`[plan_v4] ${label}:`, err);
    return res.status(500).json({ success: false, message: err?.message || 'Internal server error' });
};

// ── PHASE 1A: Filterable Supplier Analytics Dashboard ────────────────────────
const getSupplierDashboardAnalytics = async (req, res) => {
    try {
        const { warehouse_id, template_id, order_type, partner_type } = req.query;
        const [suppliers, mappings, rates, pos, whMap] = await Promise.all([
            Supplier.find({ is_deleted: { $ne: true } })
                .select('company_name brand_name gst_number partner_type allowed_order_types assigned_template_ids lifecycle_status status onboarded_by_admin')
                .lean(),
            SupplierWarehouseMapping.find({ is_active: true }).lean(),
            SupplierRateCard.find({ is_active: true }).select('supplier_id approval_status is_above_benchmark').lean(),
            PurchaseOrder.find({}).select('supplier_id status tat_status delay_days order_type').lean(),
            buildWarehouseMap()
        ]);

        const templates = await getCoreDb().collection('pc_product_templates')
            .find({ deleted_at: null }).project({ name: 1 }).toArray().catch(() => []);
        const tplNameMap = new Map(templates.map(t => [t._id.toString(), t.name]));

        const supWhMap = new Map();
        for (const m of mappings) {
            const sid = m.supplier_id?.toString();
            if (!sid) continue;
            if (!supWhMap.has(sid)) supWhMap.set(sid, new Set());
            supWhMap.get(sid).add(m.warehouse_id?.toString());
        }

        const filteredSuppliers = suppliers.filter(s => {
            const sid = s._id.toString();
            if (partner_type && partner_type !== 'all' && s.partner_type !== partner_type) return false;
            if (warehouse_id && warehouse_id !== 'all' && !supWhMap.get(sid)?.has(warehouse_id)) return false;
            if (order_type && order_type !== 'all') {
                const allowed = s.allowed_order_types?.length ? s.allowed_order_types : (s.partner_type === 'oem_partner' ? ['loose', 'bulk_po'] : ['loose']);
                if (!allowed.includes(order_type)) return false;
            }
            if (template_id && template_id !== 'all') {
                const hasTpl = (s.assigned_template_ids || []).some(id => id.toString() === template_id);
                if (!hasTpl) return false;
            }
            return true;
        });

        const supIdSet = new Set(filteredSuppliers.map(s => s._id.toString()));
        const scopedPos = pos.filter(p => supIdSet.has(p.supplier_id?.toString()));
        const scopedRates = rates.filter(r => supIdSet.has(r.supplier_id?.toString()));

        // Breakdown: Warehouse-wise
        const whCounts = new Map();
        for (const m of mappings) {
            if (!supIdSet.has(m.supplier_id?.toString())) continue;
            const wid = m.warehouse_id?.toString();
            if (!wid) continue;
            if (!whCounts.has(wid)) whCounts.set(wid, new Set());
            whCounts.get(wid).add(m.supplier_id.toString());
        }
        const byWarehouse = [...whCounts.entries()].map(([wid, set]) => ({
            warehouse_id: wid,
            warehouse_name: whMap.get(wid)?.name || wid,
            state_name: whMap.get(wid)?.state_name || null,
            supplier_count: set.size
        })).sort((a, b) => b.supplier_count - a.supplier_count);

        // Breakdown: Product Template-wise
        const tplCounts = new Map();
        for (const s of filteredSuppliers) {
            for (const tid of (s.assigned_template_ids || [])) {
                const k = tid.toString();
                tplCounts.set(k, (tplCounts.get(k) || 0) + 1);
            }
        }
        const byProductType = [...tplCounts.entries()].map(([tid, count]) => ({
            template_id: tid,
            template_name: tplNameMap.get(tid) || tid,
            supplier_count: count
        })).sort((a, b) => b.supplier_count - a.supplier_count);

        return res.json({
            success: true,
            kpis: {
                total_suppliers: filteredSuppliers.length,
                oem_count: filteredSuppliers.filter(s => s.partner_type === 'oem_partner').length,
                own_brand_count: filteredSuppliers.filter(s => s.partner_type === 'supplier').length,
                both_count: filteredSuppliers.filter(s => s.partner_type === 'both').length,
                onboarded_count: filteredSuppliers.filter(s => s.onboarded_by_admin).length,
                pending_rates: scopedRates.filter(r => r.approval_status === 'pending_approval').length,
                above_benchmark_rates: scopedRates.filter(r => r.is_above_benchmark).length,
                total_pos: scopedPos.length,
                on_time_pos: scopedPos.filter(p => (p.delay_days || 0) === 0 && p.status !== 'cancelled').length,
                delayed_pos: scopedPos.filter(p => (p.delay_days || 0) > 0 || ['dispatch_overdue', 'delivery_overdue'].includes(p.tat_status)).length
            },
            by_warehouse: byWarehouse,
            by_product_type: byProductType
        });
    } catch (err) { return handleErr(res, 'getSupplierDashboardAnalytics', err); }
};

// ── PHASE 1B: Admin-Only Supplier Onboarding (No Self-Apply) ─────────────────
const listOnboardedSuppliers = async (_req, res) => {
    try {
        const OemPartnerAgreement = require('../models/management/oem_partner_agreements.schema');
        const [suppliers, mappings, whMap, templates, agreements] = await Promise.all([
            Supplier.find({ is_deleted: { $ne: true } }).sort({ created_at: -1 }).lean(),
            SupplierWarehouseMapping.find({ is_active: true }).lean(),
            buildWarehouseMap(),
            getCoreDb().collection('pc_product_templates').find({ deleted_at: null }).project({ name: 1 }).toArray().catch(() => []),
            OemPartnerAgreement.find({}).sort({ updated_at: -1 }).lean().catch(() => [])
        ]);
        const tplNameMap = new Map(templates.map(t => [t._id.toString(), t.name]));
        const latestAgrBySup = new Map();
        const approvedAgrBySup = new Map();
        for (const a of agreements) {
            const k = a.supplier_id?.toString();
            if (!k) continue;
            if (!latestAgrBySup.has(k)) latestAgrBySup.set(k, a);
            if (a.status === 'approved' && !approvedAgrBySup.has(k)) approvedAgrBySup.set(k, a);
        }

        const data = suppliers.map(s => {
            const sid = s._id.toString();
            const whs = mappings.filter(m => m.supplier_id?.toString() === sid).map(m => {
                const w = whMap.get(m.warehouse_id?.toString());
                return { warehouse_id: m.warehouse_id, name: w?.name || String(m.warehouse_id), state_name: w?.state_name || null, role_in_warehouse: m.role_in_warehouse };
            });
            const effectiveType = s.partner_type || 'supplier';
            const latestAgr = latestAgrBySup.get(sid) || null;
            const approvedAgr = approvedAgrBySup.get(sid) || null;
            // Approval gate: even legacy OEM suppliers without an approved PDF agreement show 'agreement_pending'
            let oemStatus = s.oem_partner_status || 'not_oem';
            if (approvedAgr) {
                oemStatus = 'confirmed_oem';
            } else if (latestAgr?.status === 'signed_by_supplier') {
                oemStatus = 'signed_pending_approval';
            } else if (latestAgr?.status === 'sent_to_supplier') {
                oemStatus = 'sent_to_supplier';
            } else if (latestAgr?.status === 'revision_requested') {
                oemStatus = 'agreement_pending';
            } else if (latestAgr?.status === 'rejected') {
                oemStatus = 'rejected';
            } else if (['oem_partner', 'both'].includes(effectiveType) || ['oem_partner', 'both'].includes(s.requested_partner_type)) {
                oemStatus = 'agreement_pending';
            }

            return {
                _id: s._id,
                company_name: s.company_name,
                brand_name: s.brand_name,
                email: s.email,
                phone: s.phone,
                gst_number: s.gst_number || s.gst_list?.[0]?.gst_number || null,
                pan_number: s.pan_number || null,
                partner_type: effectiveType,
                requested_partner_type: s.requested_partner_type || (['oem_partner', 'both'].includes(effectiveType) ? effectiveType : null),
                oem_partner_status: oemStatus,
                active_oem_agreement_id: s.active_oem_agreement_id || approvedAgr?._id || latestAgr?._id || null,
                latest_oem_agreement: latestAgr ? {
                    _id: latestAgr._id,
                    agreement_number: latestAgr.agreement_number,
                    title: latestAgr.title,
                    status: latestAgr.status,
                    draft_pdf_url: latestAgr.draft_pdf_url,
                    signed_pdf_url: latestAgr.signed_pdf_url,
                    valid_from: latestAgr.valid_from,
                    valid_to: latestAgr.valid_to,
                    updated_at: latestAgr.updated_at
                } : null,
                allowed_order_types: s.allowed_order_types?.length ? s.allowed_order_types : (oemStatus === 'confirmed_oem' ? ['loose', 'bulk_po'] : ['loose']),
                industry_type_ids: s.industry_type_ids || [],
                project_category_ids: s.project_category_ids || [],
                subcategory_ids: s.subcategory_ids || [],
                system_type_ids: s.system_type_ids || [],
                capacity_range_ids: s.capacity_range_ids || [],
                assigned_combo_kit_ids: s.assigned_combo_kit_ids || [],
                warehouse_kit_assignments: s.warehouse_kit_assignments || [],
                assigned_template_ids: s.assigned_template_ids || [],
                assigned_template_names: (s.assigned_template_ids || []).map(id => tplNameMap.get(id.toString()) || String(id)),
                assigned_subtype_ids: s.assigned_subtype_ids || [],
                assigned_product_ids: s.assigned_product_ids || [],
                assigned_sku_ids: s.assigned_sku_ids || [],
                agreements: s.agreements || [],
                factory_addresses: s.factory_addresses || [],
                assigned_warehouses: whs,
                onboarded_by_admin: Boolean(s.onboarded_by_admin),
                status: s.status,
                lifecycle_status: s.lifecycle_status,
                created_at: s.created_at
            };
        });
        return res.json({ success: true, total: data.length, data });
    } catch (err) { return handleErr(res, 'listOnboardedSuppliers', err); }
};

const upsertOnboardingSupplier = async (req, res) => {
    try {
        const actor = getActor(req);
        const editId = req.params?.id || null;
        const b = req.body || {};
        if (!b.company_name || !b.email || !b.phone || !b.gst_number) {
            return res.status(400).json({ success: false, message: 'company_name, email, phone, and full gst_number are required' });
        }

        const requestedType = ['oem_partner', 'supplier', 'both'].includes(b.partner_type) ? b.partner_type : 'supplier';
        const existingSup = editId && mongoose.Types.ObjectId.isValid(editId)
            ? await Supplier.findById(editId).select('oem_partner_status partner_type active_oem_agreement_id allowed_order_types').lean()
            : null;
        const isConfirmedOem = existingSup?.oem_partner_status === 'confirmed_oem' && Boolean(existingSup?.active_oem_agreement_id);

        // Strict OEM Agreement Gate: NO supplier becomes confirmed OEM until agreement PDF is signed & Admin-approved.
        const wantsOem = ['oem_partner', 'both'].includes(requestedType);
        let effectivePartnerType = 'supplier';
        let oemPartnerStatus = existingSup?.oem_partner_status || 'not_oem';
        let allowedOrders = ['loose'];
        let needsOemAgreement = false;

        if (wantsOem && isConfirmedOem) {
            effectivePartnerType = requestedType;
            oemPartnerStatus = 'confirmed_oem';
            allowedOrders = Array.isArray(b.allowed_order_types) && b.allowed_order_types.length > 0
                ? b.allowed_order_types.filter(t => ['loose', 'bulk_po'].includes(t))
                : ['loose', 'bulk_po'];
        } else if (wantsOem && !isConfirmedOem) {
            // Keep unconfirmed in agreement_pending until OEM Agreement is signed & approved
            effectivePartnerType = existingSup?.partner_type && ['oem_partner', 'both'].includes(existingSup.partner_type)
                ? existingSup.partner_type
                : 'supplier';
            oemPartnerStatus = ['sent_to_supplier', 'signed_pending_approval'].includes(existingSup?.oem_partner_status)
                ? existingSup.oem_partner_status
                : 'agreement_pending';
            allowedOrders = existingSup?.allowed_order_types?.length
                ? existingSup.allowed_order_types.filter(t => ['loose', 'bulk_po'].includes(t))
                : ['loose'];
            if (effectivePartnerType === 'supplier') allowedOrders = ['loose'];
            needsOemAgreement = true;
        } else {
            effectivePartnerType = 'supplier';
            oemPartnerStatus = isConfirmedOem ? 'confirmed_oem' : 'not_oem';
            allowedOrders = ['loose'];
        }

        const whKitAssignments = Array.isArray(b.warehouse_kit_assignments)
            ? b.warehouse_kit_assignments
                .filter((w) => w?.warehouse_id && mongoose.Types.ObjectId.isValid(w.warehouse_id))
                .map((w) => ({
                    warehouse_id: new mongoose.Types.ObjectId(w.warehouse_id),
                    combo_kit_ids: toOidArray(w.combo_kit_ids),
                    industry_type_ids: toOidArray(w.industry_type_ids)
                }))
            : [];

        const gstClean = String(b.gst_number).trim().toUpperCase();
        const payload = {
            company_name: String(b.company_name).trim(),
            brand_name: String(b.brand_name || b.company_name).trim(),
            email: String(b.email).trim().toLowerCase(),
            phone: String(b.phone).trim(),
            gst_number: gstClean,
            pan_number: b.pan_number ? String(b.pan_number).trim().toUpperCase() : null,
            partner_type: effectivePartnerType,
            requested_partner_type: wantsOem ? requestedType : null,
            oem_partner_status: oemPartnerStatus,
            allowed_order_types: allowedOrders,
            industry_type_ids: toOidArray((b.industry_type_ids || []).filter((x) => x !== 'unmapped')),
            project_category_ids: toOidArray(b.project_category_ids),
            subcategory_ids: toOidArray(b.subcategory_ids),
            system_type_ids: toOidArray(b.system_type_ids),
            capacity_range_ids: toOidArray(b.capacity_range_ids),
            assigned_combo_kit_ids: toOidArray(b.assigned_combo_kit_ids),
            warehouse_kit_assignments: whKitAssignments,
            assigned_template_ids: toOidArray(b.assigned_template_ids),
            assigned_subtype_ids: toOidArray(b.assigned_subtype_ids),
            assigned_product_ids: toOidArray(b.assigned_product_ids),
            assigned_sku_ids: toOidArray(b.assigned_sku_ids),
            // Inline agreements removed from onboarding — managed exclusively via OEM Partner Agreements module
            onboarded_by_admin: true,
            status: 'approved',
            lifecycle_status: 'active',
            is_verified: true,
            is_active: true
        };

        if (!editId && b.passcode) {
            payload.passcode = await bcrypt.hash(String(b.passcode).trim(), 10);
        } else if (editId && b.passcode && String(b.passcode).trim().length >= 4) {
            payload.passcode = await bcrypt.hash(String(b.passcode).trim(), 10);
        }

        let sup;
        if (editId && mongoose.Types.ObjectId.isValid(editId)) {
            sup = await Supplier.findByIdAndUpdate(editId, {
                $set: payload
            }, { new: true }).lean();
            if (!sup) return res.status(404).json({ success: false, message: 'Supplier not found' });
        } else {
            if (!payload.passcode) {
                payload.passcode = await bcrypt.hash('1234', 10);
            }
            payload.gst_list = [{ gst_number: gstClean, pan_number: payload.pan_number || '', state: b.state || '', is_verified: true }];
            sup = (await Supplier.create(payload)).toObject();
        }

        // Sync Admin-assigned delivery warehouses (hidden everywhere except Supplier Profile)
        if (Array.isArray(b.assigned_warehouse_ids)) {
            const whIds = toOidArray(b.assigned_warehouse_ids);
            await SupplierWarehouseMapping.deleteMany({ supplier_id: sup._id, warehouse_id: { $nin: whIds } });
            for (const wid of whIds) {
                await SupplierWarehouseMapping.findOneAndUpdate(
                    { supplier_id: sup._id, warehouse_id: wid },
                    {
                        $set: {
                            role_in_warehouse: effectivePartnerType,
                            allowed_order_types: allowedOrders,
                            is_active: true,
                            updated_by: actor.id,
                            updated_by_name: actor.name
                        }
                    },
                    { upsert: true }
                );
            }
        }

        await emitNotification({
            recipient_type: 'supplier',
            supplier_id: sup._id,
            event_key: 'onboarding_updated',
            title: editId ? 'Profile & Onboarding Updated' : 'Welcome to SOLARKITS',
            message: `Your supplier profile, products, and delivery assignments were updated by SOLARKITS Admin.`,
            meta: { supplier_id: sup._id }
        });

        return res.json({ success: true, needs_oem_agreement: needsOemAgreement, data: sup });
    } catch (err) {
        if (err?.code === 11000) return res.status(409).json({ success: false, message: 'Supplier with this email already exists.' });
        return handleErr(res, 'upsertOnboardingSupplier', err);
    }
};

// ── PHASE 2A: Account Panel Product-Filtered Suppliers + Full GSTIN ──────────
const getSuppliersByProduct = async (req, res) => {
    try {
        const { template_id, product_category, order_type } = req.query;
        const query = { is_deleted: { $ne: true }, is_active: true };
        if (template_id && mongoose.Types.ObjectId.isValid(template_id)) {
            query.assigned_template_ids = new mongoose.Types.ObjectId(template_id);
        }
        if (product_category && product_category !== 'all') {
            query.product_categories = product_category;
        }
        if (order_type === 'bulk_po') {
            query.partner_type = { $in: ['oem_partner', 'both'] };
        }
        const sups = await Supplier.find(query)
            .select('company_name brand_name gst_number gst_list pan_number partner_type allowed_order_types assigned_template_ids office_location')
            .sort({ company_name: 1 }).lean();
        return res.json({
            success: true,
            total: sups.length,
            data: sups.map(s => ({
                ...s,
                gst_number: s.gst_number || s.gst_list?.[0]?.gst_number || ''
            }))
        });
    } catch (err) { return handleErr(res, 'getSuppliersByProduct', err); }
};

// ── PHASE 5: Admin-Only Kit-Level Blended Profit % & Rate-Change Impact ──────
const getKitLevelProfitability = async (_req, res) => {
    try {
        const [pos, groups, pis] = await Promise.all([
            PurchaseOrder.find({}).sort({ created_at: -1 }).limit(200).lean(),
            getCwDb().collection('procurement_groups').find({}).sort({ created_at: -1 }).limit(50).toArray().catch(() => []),
            getCwDb().collection('purchase_indents').find({}).sort({ created_at: -1 }).limit(200).toArray().catch(() => [])
        ]);

        const piByPoId = new Map();
        for (const pi of pis) {
            if (pi.po_id) piByPoId.set(pi.po_id.toString(), pi);
            if (pi.procurement_group_id) {
                const k = `grp::${pi.procurement_group_id.toString()}`;
                if (!piByPoId.has(k)) piByPoId.set(k, []);
                piByPoId.get(k).push(pi);
            }
        }

        // Per-PO kit/line profitability with benchmark vs actual rate impact
        const rows = pos.map(po => {
            const items = po.items || [];
            let benchmarkTotal = 0;
            let actualCostTotal = 0;
            for (const it of items) {
                const qty = Number(it.qty) || 0;
                const bench = Number(it.benchmark_price) || Number(it.order_price) || 0;
                const actual = Number(it.order_price) || 0;
                benchmarkTotal += qty * bench;
                actualCostTotal += qty * actual;
            }
            const netSales = Number(po.net_sales_value_excl_gst || 0);
            const rateVariance = Math.round((actualCostTotal - benchmarkTotal) * 100) / 100; // + means cost rose (margin eroded)
            const variancePct = benchmarkTotal > 0 ? Math.round((rateVariance / benchmarkTotal) * 10000) / 100 : 0;
            const profitAmt = netSales > 0 ? Math.round((netSales - actualCostTotal) * 100) / 100 : null;
            const profitPct = netSales > 0 ? Math.round(((netSales - actualCostTotal) / netSales) * 10000) / 100 : null;
            const targetProfitPct = netSales > 0 ? Math.round(((netSales - benchmarkTotal) / netSales) * 10000) / 100 : null;

            return {
                po_id: po._id,
                po_number: po.po_number,
                order_type: po.order_type || 'regular',
                status: po.status,
                benchmark_cost: Math.round(benchmarkTotal * 100) / 100,
                actual_cost: Math.round(actualCostTotal * 100) / 100,
                rate_variance_amount: rateVariance,
                rate_variance_percent: variancePct,
                impact_label: rateVariance > 0 ? 'eroded' : (rateVariance < 0 ? 'gained' : 'on_target'),
                net_sales_excl_gst: Math.round(netSales * 100) / 100,
                target_profit_percent: targetProfitPct,
                actual_profit_amount: profitAmt,
                actual_profit_percent: profitPct
            };
        });

        const totalBench = rows.reduce((s, r) => s + r.benchmark_cost, 0);
        const totalActual = rows.reduce((s, r) => s + r.actual_cost, 0);
        const totalSales = rows.reduce((s, r) => s + r.net_sales_excl_gst, 0);
        const blendedVariance = Math.round((totalActual - totalBench) * 100) / 100;
        const blendedProfitPct = totalSales > 0 ? Math.round(((totalSales - totalActual) / totalSales) * 10000) / 100 : null;

        return res.json({
            success: true,
            summary: {
                total_pos: rows.length,
                total_groups: groups.length,
                total_benchmark_cost: Math.round(totalBench * 100) / 100,
                total_actual_cost: Math.round(totalActual * 100) / 100,
                total_rate_variance: blendedVariance,
                total_net_sales_excl_gst: Math.round(totalSales * 100) / 100,
                blended_profit_amount: totalSales > 0 ? Math.round((totalSales - totalActual) * 100) / 100 : null,
                blended_profit_percent: blendedProfitPct
            },
            data: rows
        });
    } catch (err) { return handleErr(res, 'getKitLevelProfitability', err); }
};

// ── PHASE 4: Standalone Supplier Portal v4 Endpoints ─────────────────────────
const getMyV4Dashboard = async (req, res) => {
    try {
        const sid = req.supplier.id;
        const OemPartnerAgreement = require('../models/management/oem_partner_agreements.schema');
        const [sup, pos, staffCount, pendingAgrCount] = await Promise.all([
            Supplier.findById(sid).select('company_name brand_name partner_type requested_partner_type oem_partner_status active_oem_agreement_id allowed_order_types assigned_template_ids selected_template_ids assigned_product_ids selected_product_ids assigned_sku_ids selected_sku_ids factory_addresses').lean(),
            PurchaseOrder.find({ supplier_id: sid }).select('status tat_status delay_days ready_to_dispatch_at').lean(),
            SupplierStaff.countDocuments({ supplier_id: sid }),
            OemPartnerAgreement.countDocuments({ supplier_id: sid, status: { $in: ['sent_to_supplier', 'revision_requested'] } }).catch(() => 0)
        ]);
        return res.json({
            success: true,
            data: {
                partner_type: sup?.partner_type || 'supplier',
                requested_partner_type: sup?.requested_partner_type || null,
                oem_partner_status: sup?.oem_partner_status || (['oem_partner', 'both'].includes(sup?.partner_type) && !sup?.active_oem_agreement_id ? 'agreement_pending' : 'not_oem'),
                allowed_order_types: sup?.allowed_order_types || ['loose'],
                assigned_products_count: (sup?.assigned_product_ids?.length || 0) || (sup?.assigned_template_ids?.length || 0),
                selected_products_count: (sup?.selected_product_ids?.length || 0) || (sup?.selected_template_ids?.length || 0),
                assigned_skus_count: sup?.assigned_sku_ids?.length || 0,
                selected_skus_count: sup?.selected_sku_ids?.length || 0,
                factories_count: Array.isArray(sup?.factory_addresses) ? sup.factory_addresses.length : 0,
                pending_oem_agreements_count: pendingAgrCount,
                total_orders: pos.length,
                pending_acceptance: pos.filter(p => p.status === 'pending').length,
                ready_to_dispatch: pos.filter(p => Boolean(p.ready_to_dispatch_at)).length,
                on_time_orders: pos.filter(p => (p.delay_days || 0) === 0 && p.status !== 'cancelled').length,
                delayed_orders: pos.filter(p => (p.delay_days || 0) > 0 || ['dispatch_overdue', 'delivery_overdue'].includes(p.tat_status)).length,
                staff_count: staffCount
            }
        });
    } catch (err) { return handleErr(res, 'getMyV4Dashboard', err); }
};

const getMyAssignedProducts = async (req, res) => {
    try {
        const sid = req.supplier.id;
        const [sup, mappings] = await Promise.all([
            Supplier.findById(sid)
                .select('industry_type_ids project_category_ids subcategory_ids system_type_ids capacity_range_ids assigned_combo_kit_ids warehouse_kit_assignments assigned_template_ids assigned_subtype_ids assigned_product_ids assigned_sku_ids selected_combo_kit_ids selected_template_ids selected_subtype_ids selected_product_ids selected_sku_ids')
                .lean(),
            SupplierWarehouseMapping.find({ supplier_id: sid, is_active: true }).lean()
        ]);
        const coreDb = getCoreDb();

        const whIds = [...new Set(mappings.map(m => m.warehouse_id?.toString()).filter(Boolean))];
        const kitIds = toOidArray(sup?.assigned_combo_kit_ids || []);
        const indIds = toOidArray(sup?.industry_type_ids || []);
        const catIds = toOidArray(sup?.project_category_ids || []);
        const subCatIds = toOidArray(sup?.subcategory_ids || []);
        const sysTypeIds = toOidArray(sup?.system_type_ids || []);
        const rangeIds = toOidArray(sup?.capacity_range_ids || []);
        const tplIds = toOidArray(sup?.assigned_template_ids || []);
        const subIds = toOidArray(sup?.assigned_subtype_ids || []);
        const prIds = toOidArray(sup?.assigned_product_ids || []);
        const skuIds = toOidArray(sup?.assigned_sku_ids || []);

        const [whMap, kits, industries, categories, subcategories, sysTypes, ranges, templates, subtypes, products, skus] = await Promise.all([
            whIds.length ? buildWarehouseMap(whIds) : Promise.resolve(new Map()),
            kitIds.length ? coreDb.collection('pc_comobo_kit').find({ _id: { $in: kitIds }, deleted_at: null }).project({ name: 1, capacity: 1, base_components: 1, bos_kits: 1 }).toArray().catch(() => []) : [],
            indIds.length ? coreDb.collection('sys_industry_types').find({ _id: { $in: indIds }, deleted_at: null }).project({ name: 1 }).toArray().catch(() => []) : [],
            catIds.length ? coreDb.collection('sys_filter_categories').find({ _id: { $in: catIds }, deleted_at: null }).project({ name: 1, industry_type_id: 1 }).toArray().catch(() => []) : [],
            subCatIds.length ? coreDb.collection('sys_filter_subcategories').find({ _id: { $in: subCatIds }, deleted_at: null }).project({ name: 1, category: 1 }).toArray().catch(() => []) : [],
            sysTypeIds.length ? coreDb.collection('sys_filter_types').find({ _id: { $in: sysTypeIds }, deleted_at: null }).project({ name: 1 }).toArray().catch(() => []) : [],
            rangeIds.length ? coreDb.collection('sys_filter_ranges').find({ _id: { $in: rangeIds }, deleted_at: null }).project({ name: 1, min_value: 1, max_value: 1 }).toArray().catch(() => []) : [],
            tplIds.length ? coreDb.collection('pc_product_templates').find({ _id: { $in: tplIds }, deleted_at: null }).project({ name: 1 }).sort({ name: 1 }).toArray().catch(() => []) : [],
            subIds.length ? coreDb.collection('pc_product_subtypes').find({ _id: { $in: subIds }, deleted_at: null }).project({ name: 1, template_id: 1 }).sort({ name: 1 }).toArray().catch(() => []) : [],
            prIds.length ? coreDb.collection('products').find({ _id: { $in: prIds }, deleted_at: null }).project({ name: 1, template_id: 1, subtype_id: 1, brand_id: 1 }).sort({ name: 1 }).toArray().catch(() => []) : [],
            skuIds.length ? coreDb.collection('pc_product_skus').find({ _id: { $in: skuIds }, deleted_at: null }).project({ sku_code: 1, product_id: 1, attributes: 1 }).sort({ sku_code: 1 }).toArray().catch(() => []) : []
        ]);

        // Map SKU -> Kit(s) and Kit -> Warehouse(s)
        const skuToKits = new Map();
        const kitToWhs = new Map();
        for (const wa of (sup?.warehouse_kit_assignments || [])) {
            const wid = wa.warehouse_id?.toString();
            for (const kid of (wa.combo_kit_ids || [])) {
                const ks = kid.toString();
                if (!kitToWhs.has(ks)) kitToWhs.set(ks, new Set());
                if (wid) kitToWhs.get(ks).add(wid);
            }
        }
        for (const k of kits) {
            const kid = k._id.toString();
            for (const bc of (k.base_components || [])) {
                if (bc?.sku_id) {
                    const s = String(bc.sku_id);
                    if (!skuToKits.has(s)) skuToKits.set(s, new Map());
                    skuToKits.get(s).set(kid, k.name);
                }
            }
            for (const bos of (k.bos_kits || [])) {
                if (bos?.sku_id) {
                    const s = String(bos.sku_id);
                    if (!skuToKits.has(s)) skuToKits.set(s, new Map());
                    skuToKits.get(s).set(kid, k.name);
                }
            }
        }

        const tplMap = new Map(templates.map(t => [t._id.toString(), t.name]));
        const subMap = new Map(subtypes.map(s => [s._id.toString(), s]));
        const prMap = new Map(products.map(p => [p._id.toString(), p]));

        const selKitSet = new Set((sup?.selected_combo_kit_ids || []).map(x => x.toString()));
        const selTplSet = new Set((sup?.selected_template_ids || []).map(x => x.toString()));
        const selSubSet = new Set((sup?.selected_subtype_ids || []).map(x => x.toString()));
        const selPrSet = new Set((sup?.selected_product_ids || []).map(x => x.toString()));
        const selSkuSet = new Set((sup?.selected_sku_ids || []).map(x => x.toString()));

        return res.json({
            success: true,
            data: {
                warehouses: whIds.map(wid => ({
                    warehouse_id: wid,
                    name: whMap.get(wid)?.name || wid,
                    state_name: whMap.get(wid)?.state_name || null
                })),
                industry_types: industries.map(i => ({ _id: i._id, name: i.name })),
                project_categories: categories.map(c => ({ _id: c._id, name: c.name, industry_type_id: c.industry_type_id || null })),
                subcategories: subcategories.map(sc => ({ _id: sc._id, name: sc.name, category: sc.category || null })),
                system_types: sysTypes.map(st => ({ _id: st._id, name: st.name })),
                capacity_ranges: ranges.map(r => ({ _id: r._id, name: r.name || `${r.min_value}–${r.max_value}` })),
                combo_kits: kits.map(k => ({
                    _id: k._id,
                    name: k.name,
                    capacity: k.capacity || 0,
                    warehouse_ids: kitToWhs.has(k._id.toString()) ? [...kitToWhs.get(k._id.toString())] : whIds,
                    is_selected: selKitSet.has(k._id.toString())
                })),
                templates: templates.map(t => ({ _id: t._id, name: t.name, is_selected: selTplSet.has(t._id.toString()) })),
                subtypes: subtypes.map(st => ({
                    _id: st._id,
                    name: st.name,
                    template_id: st.template_id,
                    template_name: tplMap.get(st.template_id?.toString()) || null,
                    is_selected: selSubSet.has(st._id.toString())
                })),
                products: products.map(p => {
                    const st = subMap.get(p.subtype_id?.toString());
                    return {
                        _id: p._id,
                        name: p.name,
                        template_id: p.template_id,
                        subtype_id: p.subtype_id,
                        template_name: tplMap.get(p.template_id?.toString()) || null,
                        subtype_name: st?.name || null,
                        is_selected: selPrSet.has(p._id.toString())
                    };
                }),
                skus: skus.map(sk => {
                    const sKey = sk._id.toString();
                    const pr = prMap.get(sk.product_id?.toString());
                    const st = pr ? subMap.get(pr.subtype_id?.toString()) : null;
                    const km = skuToKits.get(sKey);
                    const kitIdsForSku = km ? [...km.keys()] : [];
                    const whSet = new Set();
                    kitIdsForSku.forEach(kid => (kitToWhs.get(kid) || []).forEach(w => whSet.add(w)));
                    return {
                        _id: sk._id,
                        sku_code: sk.sku_code,
                        attributes: sk.attributes || [],
                        product_id: sk.product_id,
                        product_name: pr?.name || null,
                        template_id: pr?.template_id || null,
                        subtype_id: pr?.subtype_id || null,
                        subtype_name: st?.name || null,
                        template_name: pr ? (tplMap.get(pr.template_id?.toString()) || null) : null,
                        kit_ids: kitIdsForSku,
                        kit_names: km ? [...km.values()] : [],
                        warehouse_ids: whSet.size > 0 ? [...whSet] : whIds,
                        is_selected: selSkuSet.has(sKey)
                    };
                })
            }
        });
    } catch (err) { return handleErr(res, 'getMyAssignedProducts', err); }
};

const saveMySelectedProducts = async (req, res) => {
    try {
        const sup = await Supplier.findById(req.supplier.id)
            .select('assigned_combo_kit_ids assigned_template_ids assigned_subtype_ids assigned_product_ids assigned_sku_ids')
            .lean();
        if (!sup) return res.status(404).json({ success: false, message: 'Supplier not found' });

        // Strictly intersect with Admin-assigned IDs so suppliers cannot self-assign unauthorized items
        const intersectAssigned = (incoming, assigned) => {
            const allowed = new Set((assigned || []).map(String));
            return toOidArray((Array.isArray(incoming) ? incoming : []).filter((id) => allowed.has(String(id))));
        };

        const { selected_combo_kit_ids = [], selected_template_ids = [], selected_subtype_ids = [], selected_product_ids = [], selected_sku_ids = [] } = req.body || {};
        await Supplier.findByIdAndUpdate(req.supplier.id, {
            $set: {
                selected_combo_kit_ids: intersectAssigned(selected_combo_kit_ids, sup.assigned_combo_kit_ids),
                selected_template_ids: intersectAssigned(selected_template_ids, sup.assigned_template_ids),
                selected_subtype_ids: intersectAssigned(selected_subtype_ids, sup.assigned_subtype_ids),
                selected_product_ids: intersectAssigned(selected_product_ids, sup.assigned_product_ids),
                selected_sku_ids: intersectAssigned(selected_sku_ids, sup.assigned_sku_ids)
            }
        });
        return res.json({ success: true, message: 'Selected products, kits & SKUs updated' });
    } catch (err) { return handleErr(res, 'saveMySelectedProducts', err); }
};

const getMyProfileAndFactory = async (req, res) => {
    try {
        const sid = req.supplier.id;
        const OemPartnerAgreement = require('../models/management/oem_partner_agreements.schema');
        const [sup, mappings, agrCount] = await Promise.all([
            Supplier.findById(sid).select('company_name brand_name email phone gst_number pan_number partner_type requested_partner_type oem_partner_status active_oem_agreement_id allowed_order_types assigned_template_ids assigned_combo_kit_ids assigned_sku_ids agreements factory_addresses').lean(),
            SupplierWarehouseMapping.find({ supplier_id: sid, is_active: true }).lean(),
            OemPartnerAgreement.countDocuments({ supplier_id: sid, status: { $ne: 'draft' } }).catch(() => 0)
        ]);
        const whIds = [...new Set(mappings.map(m => m.warehouse_id?.toString()).filter(Boolean))];
        const tplIds = toOidArray(sup?.assigned_template_ids || []);
        const kitIds = toOidArray(sup?.assigned_combo_kit_ids || []);
        const [whMap, templates, kits] = await Promise.all([
            whIds.length ? buildWarehouseMap(whIds) : Promise.resolve(new Map()),
            tplIds.length ? getCoreDb().collection('pc_product_templates').find({ _id: { $in: tplIds } }).project({ name: 1 }).toArray().catch(() => []) : Promise.resolve([]),
            kitIds.length ? getCoreDb().collection('pc_comobo_kit').find({ _id: { $in: kitIds } }).project({ name: 1 }).toArray().catch(() => []) : Promise.resolve([])
        ]);
        const oemStatus = sup?.oem_partner_status || (['oem_partner', 'both'].includes(sup?.partner_type) && !sup?.active_oem_agreement_id ? 'agreement_pending' : 'not_oem');
        return res.json({
            success: true,
            data: {
                ...sup,
                partner_type: sup?.partner_type || 'supplier',
                oem_partner_status: oemStatus,
                oem_agreements_count: agrCount,
                assigned_sku_count: sup?.assigned_sku_ids?.length || 0,
                assigned_combo_kit_names: kits.map(k => k.name),
                assigned_template_names: templates.map(t => t.name),
                // Warehouse delivery locations shown STRICTLY inside Profile only
                assigned_warehouses: mappings.map(m => {
                    const w = whMap.get(m.warehouse_id?.toString());
                    return { warehouse_id: m.warehouse_id, name: w?.name || String(m.warehouse_id), state_name: w?.state_name || null };
                })
            }
        });
    } catch (err) { return handleErr(res, 'getMyProfileAndFactory', err); }
};

const saveMyFactoryAddresses = async (req, res) => {
    try {
        const { factory_addresses = [] } = req.body || {};
        const doc = await Supplier.findByIdAndUpdate(
            req.supplier.id,
            { $set: { factory_addresses: Array.isArray(factory_addresses) ? factory_addresses : [] } },
            { new: true }
        ).select('factory_addresses').lean();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'saveMyFactoryAddresses', err); }
};

const acceptOrderFirstLock = async (req, res) => {
    try {
        const { poId } = req.params;
        // Atomic first-to-accept lock
        const locked = await PurchaseOrder.findOneAndUpdate(
            { _id: poId, status: 'pending' },
            {
                $set: {
                    status: 'accepted',
                    accepted_at: new Date(),
                    supplier_id: req.supplier.id
                }
            },
            { new: true }
        ).lean();
        if (!locked) {
            return res.status(409).json({
                success: false,
                message: 'Already accepted by another supplier or no longer pending.'
            });
        }
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'po_accepted',
            title: `Order Accepted: ${locked.po_number}`,
            message: `${req.supplier.company_name} accepted ${locked.po_number} and started production.`,
            meta: { po_id: locked._id, po_number: locked.po_number }
        });
        return res.json({ success: true, data: locked });
    } catch (err) { return handleErr(res, 'acceptOrderFirstLock', err); }
};

const markOrderReadyToDispatch = async (req, res) => {
    try {
        const { poId } = req.params;
        const po = await PurchaseOrder.findOneAndUpdate(
            { _id: poId, supplier_id: req.supplier.id },
            { $set: { ready_to_dispatch_at: new Date(), tat_status: 'on_track' } },
            { new: true }
        ).lean();
        if (!po) return res.status(404).json({ success: false, message: 'Order not found' });

        // Sync to matching PurchaseIndent so Account Panel unlocks 70% Balance Request
        await getCwDb().collection('purchase_indents').updateMany(
            { $or: [{ po_id: po._id }, { po_number: po.po_number }, { pi_number: po.po_number }] },
            { $set: { ready_to_dispatch: true, ready_to_dispatch_at: new Date() } }
        ).catch(() => {});

        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'ready_to_dispatch',
            title: `Ready to Dispatch: ${po.po_number}`,
            message: `${req.supplier.company_name} marked ${po.po_number} ready to dispatch. 70% balance payment is now unlocked.`,
            meta: { po_id: po._id, po_number: po.po_number }
        });
        return res.json({ success: true, data: po });
    } catch (err) { return handleErr(res, 'markOrderReadyToDispatch', err); }
};

module.exports = {
    getSupplierDashboardAnalytics,
    listOnboardedSuppliers,
    upsertOnboardingSupplier,
    getSuppliersByProduct,
    getKitLevelProfitability,
    getMyV4Dashboard,
    getMyAssignedProducts,
    saveMySelectedProducts,
    getMyProfileAndFactory,
    saveMyFactoryAddresses,
    acceptOrderFirstLock,
    markOrderReadyToDispatch
};
