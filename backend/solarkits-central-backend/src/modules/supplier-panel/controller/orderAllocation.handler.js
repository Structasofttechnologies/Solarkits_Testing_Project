const mongoose = require('mongoose');
const PDFDocument = require('pdfkit');
const Supplier = require('../models/supplier.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const SupplierRateCard = require('../models/management/supplier_rate_card.schema');
const OrderSupplierAllocation = require('../models/management/order_supplier_allocations.schema');
const DemandAlert = require('../models/management/demand_alerts.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');
const { emitNotification } = require('../services/supplierNotification.service');

const toOid = (val) => (val && mongoose.Types.ObjectId.isValid(String(val)) ? new mongoose.Types.ObjectId(String(val)) : null);
const getActor = (req) => ({
    id: toOid(req.user?.id || req.user?._id || req.admin?.id || req.admin?._id) || new mongoose.Types.ObjectId(),
    name: req.user?.name || req.user?.full_name || req.admin?.name || 'SOLARKITS Admin'
});
const handleErr = (res, tag, err) => {
    console.error(`[orderAllocation] ${tag}:`, err);
    return res.status(500).json({ success: false, message: err?.message || `Error in ${tag}` });
};

const getComboKitModel = () => {
    try {
        const { india_solarshop_db } = require('../../solarshop-india/config/databases');
        return india_solarshop_db.models.pc_combo_kits
            || require('../../solarshop-india/models/india_solarshop_db/combo_kits.schema');
    } catch {
        return null;
    }
};

const getEpcOrderModel = () => {
    try {
        const { india_solarshop_db } = require('../../admin-panel/config/databases');
        return india_solarshop_db.models.epc_orders
            || require('../../admin-panel/models/india_solarshop_db/epc_orders.schema');
    } catch {
        return null;
    }
};

const getFpoOrderModel = () => {
    try {
        const { india_solarshop_db } = require('../../admin-panel/config/databases');
        return india_solarshop_db.models.fpo_orders
            || require('../../admin-panel/models/india_solarshop_db/fpo_orders.schema');
    } catch {
        return null;
    }
};

const getBrandMap = async (brandIds = []) => {
    const oids = [...new Set(brandIds.map(String).filter((id) => mongoose.Types.ObjectId.isValid(id)))].map((id) => new mongoose.Types.ObjectId(id));
    if (!oids.length) return new Map();
    try {
        const ProductTemplate = require('../models/core_db/product_templates.schema');
        const rows = await ProductTemplate.db.db.collection('brands').find({ _id: { $in: oids } }).project({ name: 1, brand_name: 1 }).toArray();
        return new Map(rows.map((r) => [r._id.toString(), r.name || r.brand_name || r._id.toString()]));
    } catch {
        return new Map();
    }
};

// ── 1. Multi-Brand Kit Supplier Type & Brand Version History ────────────────
const listMultiBrandKits = async (_req, res) => {
    try {
        const ComboKit = getComboKitModel();
        if (!ComboKit) return res.json({ success: true, data: [] });
        const kits = await ComboKit.find({ deleted_at: null })
            .sort({ created_at: -1 })
            .limit(200)
            .select('name capacity supplier_type datasheet_version brand_version_history base_components bos_kits is_active warehouse_id')
            .lean();

        const allBrandIds = [];
        const whIds = [];
        for (const k of kits) {
            if (k.warehouse_id) whIds.push(k.warehouse_id);
            for (const bc of (k.base_components || [])) {
                if (bc.brand_id) allBrandIds.push(bc.brand_id);
                (bc.brand_ids || []).forEach((id) => allBrandIds.push(id));
            }
            for (const bk of (k.bos_kits || [])) {
                if (bk.brand_id) allBrandIds.push(bk.brand_id);
                (bk.brand_ids || []).forEach((id) => allBrandIds.push(id));
            }
        }
        const [brandMap, whMap] = await Promise.all([getBrandMap(allBrandIds), buildWarehouseMap(whIds)]);
        const enriched = kits.map((k) => {
            const compBrands = [...new Set((k.base_components || []).flatMap((bc) => [...(bc.brand_ids || []), bc.brand_id].filter(Boolean).map((id) => brandMap.get(String(id)) || String(id))))];
            const bosBrands = [...new Set((k.bos_kits || []).flatMap((bk) => [...(bk.brand_ids || []), bk.brand_id].filter(Boolean).map((id) => brandMap.get(String(id)) || String(id))))];
            return {
                _id: k._id,
                name: k.name,
                capacity: k.capacity,
                is_active: k.is_active,
                warehouse_name: k.warehouse_id ? (whMap.get(String(k.warehouse_id))?.name || null) : null,
                supplier_type: k.supplier_type || 'multi_brand',
                datasheet_version: k.datasheet_version || 1,
                component_brands: compBrands,
                bos_brands: bosBrands,
                brand_version_history: k.brand_version_history || []
            };
        });
        return res.json({ success: true, data: enriched });
    } catch (err) { return handleErr(res, 'listMultiBrandKits', err); }
};

const updateKitSupplierConfig = async (req, res) => {
    try {
        const { kitId } = req.params;
        const { supplier_type, note = null } = req.body || {};
        const allowed = ['oem_partner', 'brand_authorized', 'solarkits_own_kit', 'multi_brand', 'kit_assembly', 'component_supplier', 'other'];
        if (!allowed.includes(supplier_type)) {
            return res.status(400).json({ success: false, message: 'Invalid supplier_type' });
        }
        const ComboKit = getComboKitModel();
        const kit = await ComboKit.findById(kitId);
        if (!kit) return res.status(404).json({ success: false, message: 'Combo kit not found' });

        const actor = getActor(req);
        const nextVersion = Number(kit.datasheet_version || 1) + 1;
        kit.supplier_type = supplier_type;
        kit.datasheet_version = nextVersion;
        kit.brand_version_history = Array.isArray(kit.brand_version_history) ? kit.brand_version_history : [];
        kit.brand_version_history.push({
            version: nextVersion,
            supplier_type,
            changed_by_name: actor.name,
            changed_at: new Date(),
            note: note || `Updated supplier type to ${supplier_type}`,
            components_snapshot: {
                base_components: (kit.base_components || []).map((b) => ({ template_id: b.template_id, brand_ids: b.brand_ids, quantity: b.quantity })),
                bos_kits: (kit.bos_kits || []).map((b) => ({ name: b.name, brand_ids: b.brand_ids, quantity: b.quantity }))
            }
        });
        await kit.save();
        return res.json({ success: true, data: kit });
    } catch (err) { return handleErr(res, 'updateKitSupplierConfig', err); }
};

const generateKitDatasheetPdf = async (req, res) => {
    try {
        const { kitId } = req.params;
        const ComboKit = getComboKitModel();
        const kit = await ComboKit.findById(kitId).lean();
        if (!kit) return res.status(404).json({ success: false, message: 'Combo kit not found' });

        const allBrandIds = [];
        (kit.base_components || []).forEach((bc) => {
            if (bc.brand_id) allBrandIds.push(bc.brand_id);
            (bc.brand_ids || []).forEach((id) => allBrandIds.push(id));
        });
        (kit.bos_kits || []).forEach((bk) => {
            if (bk.brand_id) allBrandIds.push(bk.brand_id);
            (bk.brand_ids || []).forEach((id) => allBrandIds.push(id));
        });
        const brandMap = await getBrandMap(allBrandIds);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${String(kit.name || 'kit').replace(/[^a-zA-Z0-9_-]/g, '_')}_datasheet_v${kit.datasheet_version || 1}.pdf"`);

        const doc = new PDFDocument({ margin: 45, size: 'A4' });
        doc.pipe(res);

        // Header banner
        doc.rect(0, 0, doc.page.width, 95).fill('#0b1f3a');
        doc.fillColor('#fbbf24').fontSize(10).font('Helvetica-Bold').text('SOLARKITS • MULTI-BRAND KIT DATASHEET', 45, 24);
        doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text(kit.name || 'Solar Combo Kit', 45, 42);
        doc.fillColor('#cbd5e1').fontSize(10).font('Helvetica').text(
            `Capacity: ${kit.capacity || '—'} kW   |   Supplier Type: ${String(kit.supplier_type || 'multi_brand').replace(/_/g, ' ').toUpperCase()}   |   Version: v${kit.datasheet_version || 1}`,
            45, 70
        );

        doc.y = 115;
        doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text('Approved Component Brand Options', 45);
        doc.moveDown(0.4);
        if ((kit.base_components || []).length === 0) {
            doc.fontSize(10).font('Helvetica').fillColor('#64748b').text('No base components configured yet.');
        } else {
            (kit.base_components || []).forEach((bc, idx) => {
                const names = [...new Set([...(bc.brand_ids || []), bc.brand_id].filter(Boolean).map((id) => brandMap.get(String(id)) || String(id)))];
                doc.fontSize(10).font('Helvetica-Bold').fillColor('#1e3a8a').text(`${idx + 1}. Component (Qty: ${bc.quantity || 1})`);
                doc.fontSize(9.5).font('Helvetica').fillColor('#334155').text(`   Approved Brands: ${names.length ? names.join(', ') : 'Any eligible / pending mapping'}`);
                doc.moveDown(0.25);
            });
        }

        doc.moveDown(0.6);
        doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text('Included BOS Components & Approved Brands');
        doc.moveDown(0.4);
        if ((kit.bos_kits || []).length === 0) {
            doc.fontSize(10).font('Helvetica').fillColor('#64748b').text('No BOS items configured yet.');
        } else {
            (kit.bos_kits || []).forEach((bk, idx) => {
                const names = [...new Set([...(bk.brand_ids || []), bk.brand_id].filter(Boolean).map((id) => brandMap.get(String(id)) || String(id)))];
                doc.fontSize(10).font('Helvetica-Bold').fillColor('#0f172a').text(`${idx + 1}. ${bk.name} (Qty: ${bk.quantity || 1})`);
                doc.fontSize(9.5).font('Helvetica').fillColor('#334155').text(`   Approved Brands: ${names.length ? names.join(', ') : 'Standard SOLARKITS BOS'}`);
                doc.moveDown(0.25);
            });
        }

        doc.moveDown(1);
        doc.rect(45, doc.y, doc.page.width - 90, 48).fillAndStroke('#fef3c7', '#f59e0b');
        doc.fillColor('#92400e').fontSize(8.5).font('Helvetica-Bold').text('IMPORTANT COMMERCIAL NOTE:', 55, doc.y - 40);
        doc.font('Helvetica').text(
            'Multiple approved brands listed above represent eligible kit options only. Actual allocated brand & confirmed supplier are locked on the order-specific fulfilment document at production allocation.',
            55, doc.y + 2, { width: doc.page.width - 110 }
        );

        doc.end();
    } catch (err) { return handleErr(res, 'generateKitDatasheetPdf', err); }
};

// ── 2. Order Production → Supplier Allocation ───────────────────────────────
const listEligibleOrdersAndAllocations = async (_req, res) => {
    try {
        const EpcOrder = getEpcOrderModel();
        const FpoOrder = getFpoOrderModel();
        const [epcOrders, fpoOrders, allocations] = await Promise.all([
            EpcOrder ? EpcOrder.find({ deleted_at: null }).sort({ created_at: -1 }).limit(60).lean().catch(() => []) : [],
            FpoOrder ? FpoOrder.find({ deleted_at: null }).sort({ created_at: -1 }).limit(60).lean().catch(() => []) : [],
            OrderSupplierAllocation.find({}).sort({ created_at: -1 }).limit(100).lean()
        ]);

        const allocByOrderId = new Map(allocations.map((a) => [String(a.order_id), a]));
        const whIds = [...epcOrders, ...fpoOrders].map((o) => o.warehouse_id).filter(Boolean);
        const whMap = await buildWarehouseMap(whIds);

        const combined = [
            ...epcOrders.map((o) => ({
                order_id: o._id,
                order_model: 'EpcOrder',
                order_number: o.order_number || String(o._id),
                po_number: null,
                warehouse_id: o.warehouse_id || null,
                warehouse_name: o.warehouse_id ? (whMap.get(String(o.warehouse_id))?.name || null) : null,
                delivery_state: o.delivery_address?.state || o.shipping_address?.state || null,
                delivery_district: o.delivery_address?.district || o.shipping_address?.district || null,
                order_type: o.is_trial_order ? 'regular' : 'loose',
                order_status: o.order_status || o.status || 'confirmed',
                combo_kit_id: o.items?.[0]?.combo_kit_id || o.combo_kit_id || null,
                kit_name: o.items?.[0]?.name || o.items?.[0]?.kit_name || 'Solar Kit Order',
                qty: (o.items || []).reduce((s, it) => s + Number(it.quantity || it.qty || 1), 0) || 1,
                allocation: allocByOrderId.get(String(o._id)) || null
            })),
            ...fpoOrders.map((o) => ({
                order_id: o._id,
                order_model: 'FpoOrder',
                order_number: o.po_number || o.order_number || String(o._id),
                po_number: o.po_number || null,
                warehouse_id: o.warehouse_id || null,
                warehouse_name: o.warehouse_id ? (whMap.get(String(o.warehouse_id))?.name || null) : null,
                delivery_state: o.delivery_address?.state || null,
                delivery_district: o.delivery_address?.district || null,
                order_type: 'bulk_po',
                order_status: o.status || 'active',
                combo_kit_id: o.combo_kit_id || null,
                kit_name: o.kit_name || o.product_name || 'PO Bulk Order',
                qty: Number(o.total_quantity || o.quantity || 1),
                allocation: allocByOrderId.get(String(o._id)) || null
            }))
        ];
        return res.json({ success: true, data: { orders: combined, allocations } });
    } catch (err) { return handleErr(res, 'listEligibleOrdersAndAllocations', err); }
};

const suggestSuppliersForOrder = async (req, res) => {
    try {
        const { warehouse_id, combo_kit_id = null, order_type = 'regular', qty = 1, delivery_district = null, cross_region_enabled = false } = req.body || {};
        let kitSupplierType = 'multi_brand';
        let kitName = null;
        if (combo_kit_id && mongoose.Types.ObjectId.isValid(String(combo_kit_id))) {
            const ComboKit = getComboKitModel();
            const kit = ComboKit ? await ComboKit.findById(combo_kit_id).select('name supplier_type').lean().catch(() => null) : null;
            if (kit) {
                kitSupplierType = kit.supplier_type || 'multi_brand';
                kitName = kit.name;
            }
        }

        const mappingQuery = { is_active: true };
        if (!cross_region_enabled && warehouse_id && mongoose.Types.ObjectId.isValid(String(warehouse_id))) {
            mappingQuery.warehouse_id = warehouse_id;
        }
        const mappings = await SupplierWarehouseMapping.find(mappingQuery).lean();
        const supIds = [...new Set(mappings.map((m) => String(m.supplier_id)))];
        const [suppliers, rateCards] = await Promise.all([
            supIds.length ? Supplier.find({ _id: { $in: supIds }, is_active: true, is_deleted: { $ne: true } }).select('company_name brand_name partner_type supplier_types supply_capacity lead_time_days oem_partner_status').lean() : [],
            supIds.length ? SupplierRateCard.find({ supplier_id: { $in: supIds }, is_active: true, approval_status: 'approved' }).lean() : []
        ]);
        const supMap = new Map(suppliers.map((s) => [String(s._id), s]));
        const priorityRank = { primary: 1, secondary: 2, backup: 3 };

        const candidates = [];
        for (const m of mappings) {
            const sup = supMap.get(String(m.supplier_id));
            if (!sup) continue;
            // District filter when configured on mapping
            if (delivery_district && Array.isArray(m.district_names) && m.district_names.length > 0) {
                const match = m.district_names.some((d) => String(d).toLowerCase() === String(delivery_district).toLowerCase());
                if (!match && !cross_region_enabled) continue;
            }
            // Order type check
            if (Array.isArray(m.allowed_order_types) && m.allowed_order_types.length > 0 && !m.allowed_order_types.includes(order_type) && !cross_region_enabled) {
                continue;
            }
            // Kit Own-Kit → prefer OEM partners
            const isOemMatch = kitSupplierType === 'solarkits_own_kit'
                ? (m.role_in_warehouse === 'oem_partner' || m.role_in_warehouse === 'both' || sup.partner_type === 'oem_partner' || sup.partner_type === 'both')
                : true;
            const matchingRates = rateCards.filter((r) => String(r.supplier_id) === String(sup._id) && (!combo_kit_id || !r.combo_kit_id || String(r.combo_kit_id) === String(combo_kit_id)));
            const bestRate = matchingRates.sort((a, b) => (a.agreed_rate || a.asking_rate) - (b.agreed_rate || b.asking_rate))[0] || null;
            const score = (isOemMatch ? 0 : 100) + (priorityRank[m.priority] || 3) * 10 + ((Number(m.supply_capacity || sup.supply_capacity || 0) >= Number(qty)) ? 0 : 20);
            candidates.push({
                supplier_id: sup._id,
                supplier_name: sup.company_name,
                partner_type: sup.partner_type,
                role_in_warehouse: m.role_in_warehouse,
                priority: m.priority || 'primary',
                supply_capacity: m.supply_capacity || sup.supply_capacity || 0,
                lead_time_days: m.lead_time_days || sup.lead_time_days || 0,
                oem_partner_status: sup.oem_partner_status,
                is_oem_preferred: isOemMatch,
                best_rate_card_id: bestRate?._id || null,
                agreed_rate: bestRate ? (bestRate.agreed_rate ?? bestRate.asking_rate) : null,
                score
            });
        }
        candidates.sort((a, b) => a.score - b.score);

        // Automatically raise operational alert when no eligible supplier is found
        if (candidates.length === 0) {
            await DemandAlert.create({
                alert_type: 'no_eligible_supplier_alert',
                warehouse_id: toOid(warehouse_id),
                order_type: ['loose', 'bulk_po', 'regular', 'project'].includes(order_type) ? order_type : 'regular',
                recommended_qty: Number(qty) || 1,
                status: 'open',
                reason: `No eligible supplier found during Order Production preselection for ${kitName || combo_kit_id || 'order'} (WH: ${warehouse_id || 'N/A'}).`
            }).catch(() => {});
            await emitNotification({
                recipient_type: 'admin',
                event_key: 'no_eligible_supplier_alert',
                title: 'Urgent: No Eligible Supplier Found',
                message: `No eligible supplier available for ${kitName || 'order'} (qty ${qty}, order type: ${order_type}).`
            });
        }

        return res.json({
            success: true,
            kit_supplier_type: kitSupplierType,
            suggested_supplier: candidates[0] || null,
            candidates
        });
    } catch (err) { return handleErr(res, 'suggestSuppliersForOrder', err); }
};

const confirmOrderAllocation = async (req, res) => {
    try {
        const actor = getActor(req);
        const {
            order_id, order_model = 'EpcOrder', order_number, po_number = null,
            warehouse_id = null, warehouse_name = null, delivery_state = null, delivery_district = null,
            combo_kit_id = null, kit_name = null, kit_supplier_type = 'multi_brand',
            order_type = 'regular', cross_region_enabled = false,
            component_allocations = [], selection_reason = null, create_pos = false,
            is_emergency_reassignment = false
        } = req.body || {};

        if (!order_id || !order_number || !Array.isArray(component_allocations) || component_allocations.length === 0) {
            return res.status(400).json({ success: false, message: 'order_id, order_number and at least one component_allocation are required' });
        }

        const isSplit = component_allocations.length > 1;
        const enrichedAllocs = [];
        for (const a of component_allocations) {
            if (!toOid(a.supplier_id)) continue;
            const sup = await Supplier.findById(a.supplier_id).select('company_name partner_type').lean();
            let createdPoId = a.po_id || null;
            let createdPoNumber = a.po_number || null;

            if (create_pos && !createdPoId && toOid(warehouse_id)) {
                const suffix = `${Date.now().toString().slice(-6)}-${enrichedAllocs.length + 1}`;
                const genPoNum = `ALLOC-${String(order_number).replace(/[^a-zA-Z0-9]/g, '').slice(-8)}-${suffix}`;
                const rc = a.rate_card_id && toOid(a.rate_card_id) ? await SupplierRateCard.findById(a.rate_card_id).lean() : null;
                const unitPrice = Number(a.agreed_rate ?? rc?.agreed_rate ?? rc?.asking_rate ?? 0);
                const poDoc = await PurchaseOrder.create({
                    po_number: genPoNum,
                    warehouse_id: toOid(warehouse_id),
                    supplier_id: toOid(a.supplier_id),
                    items: [{
                        sku_id: toOid(a.sku_id) || new mongoose.Types.ObjectId(),
                        sku_code: a.sku_code || kit_name || 'ALLOC-ITEM',
                        qty: Number(a.qty || 1),
                        benchmark_price: Number(rc?.benchmark_rate || unitPrice),
                        order_price: unitPrice
                    }],
                    status: 'pending',
                    timeline: new Date(Date.now() + 7 * 86400000),
                    created_by: actor.id,
                    order_type: ['loose', 'bulk_po', 'regular', 'project', 'emergency'].includes(order_type) ? order_type : 'regular',
                    source_type: 'store_order',
                    rate_snapshot: rc ? {
                        rate_card_id: rc._id,
                        rate_mode: rc.rate_mode,
                        project_type: rc.project_type,
                        product_type: rc.product_type,
                        capacity_kw: rc.capacity_kw,
                        unit_price: unitPrice,
                        benchmark_rate: rc.benchmark_rate,
                        is_above_benchmark: Boolean(rc.is_above_benchmark),
                        gst_percent: rc.gst_percent,
                        freight_charge: rc.freight_charge,
                        captured_at: new Date()
                    } : { unit_price: unitPrice, captured_at: new Date() }
                });
                createdPoId = poDoc._id;
                createdPoNumber = poDoc.po_number;
                await emitNotification({
                    recipient_type: 'supplier',
                    supplier_id: a.supplier_id,
                    event_key: 'po_received',
                    title: `New Allocated Supply Order: ${genPoNum}`,
                    message: `SOLARKITS allocated ${a.qty} unit(s) of ${kit_name || a.sku_code || 'product'} for order ${order_number}.`,
                    meta: { po_id: poDoc._id, po_number: genPoNum, order_number }
                });
            }

            enrichedAllocs.push({
                component_type: a.component_type || 'kit',
                sku_id: toOid(a.sku_id),
                sku_code: a.sku_code || null,
                brand_name: a.brand_name || null,
                qty: Number(a.qty || 1),
                supplier_id: toOid(a.supplier_id),
                supplier_name: sup?.company_name || a.supplier_name || null,
                supplier_type: sup?.partner_type || null,
                priority: a.priority || 'primary',
                rate_card_id: toOid(a.rate_card_id),
                agreed_rate: Number(a.agreed_rate || 0),
                is_split: isSplit,
                is_override: Boolean(a.is_override),
                is_emergency_reassign: Boolean(is_emergency_reassignment || a.is_emergency_reassign),
                po_id: createdPoId,
                po_number: createdPoNumber
            });
        }

        const existing = await OrderSupplierAllocation.findOne({ order_id: toOid(order_id), order_model });
        const status = create_pos ? 'po_created' : (is_emergency_reassignment ? 'reassigned' : 'confirmed');
        let doc;
        if (existing) {
            existing.component_allocations = enrichedAllocs;
            existing.allocation_status = status;
            existing.cross_region_enabled = Boolean(cross_region_enabled);
            existing.selection_reason = selection_reason || existing.selection_reason;
            existing.audit_history.push({
                action: is_emergency_reassignment ? 'emergency_reassigned' : 'updated',
                actor_id: actor.id,
                actor_name: actor.name,
                reason: selection_reason,
                snapshot: enrichedAllocs
            });
            await existing.save();
            doc = existing;
        } else {
            doc = await OrderSupplierAllocation.create({
                order_id: toOid(order_id),
                order_model,
                order_number,
                po_number,
                warehouse_id: toOid(warehouse_id),
                warehouse_name,
                delivery_state,
                delivery_district,
                combo_kit_id: toOid(combo_kit_id),
                kit_name,
                kit_supplier_type,
                order_type,
                cross_region_enabled: Boolean(cross_region_enabled),
                allocation_status: status,
                component_allocations: enrichedAllocs,
                selection_reason,
                allocated_by: actor.id,
                allocated_by_name: actor.name,
                audit_history: [{
                    action: 'allocated',
                    actor_id: actor.id,
                    actor_name: actor.name,
                    reason: selection_reason,
                    snapshot: enrichedAllocs
                }]
            });
        }
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'confirmOrderAllocation', err); }
};

module.exports = {
    listMultiBrandKits,
    updateKitSupplierConfig,
    generateKitDatasheetPdf,
    listEligibleOrdersAndAllocations,
    suggestSuppliersForOrder,
    confirmOrderAllocation
};
