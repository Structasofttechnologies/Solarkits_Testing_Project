const mongoose = require('mongoose');
const Supplier = require('../models/supplier.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const CompanyWarehouse = require('../models/CompanyWarehouse.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const OrderTypeEligibility = require('../models/management/order_type_eligibility.schema');
const DemandAlertRule = require('../models/management/demand_alert_rules.schema');
const DemandAlert = require('../models/management/demand_alerts.schema');
const SupplierRateCard = require('../models/management/supplier_rate_card.schema');
const GeneralPaymentSettings = require('../models/management/general_payment_settings.schema');
const SupplierPaymentSettings = require('../models/management/supplier_payment_settings.schema');
const SupplierTatConfig = require('../models/management/supplier_tat_config.schema');
const SupplierAuthSettings = require('../models/management/supplier_auth_settings.schema');
const SupplierNotification = require('../models/management/supplier_notifications.schema');
const SupplierStaff = require('../models/management/supplier_staff.schema');
const ProductTemplate = require('../models/core_db/product_templates.schema');
const ProductSubtype = require('../models/core_db/product_subtypes.schema');
const Product = require('../models/core_db/products.schema');
const ProductSku = require('../models/core_db/product_skus.schema');
const ProductSkuPrice = require('../models/core_db/product_sku_prices.schema');
const { emitNotification } = require('../services/supplierNotification.service');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');
const WarehouseKitPartnerMapping = require('../../admin-panel/models/core_db/warehouse_kit_partner_mapping.schema');
const { recalculateDemandAlerts } = require('../services/demandSupplyEngine.service');
const { computeBenchmarkVariance, resolveLiveBenchmarkRate, listMasterBenchmarks } = require('../services/benchmark.service');
const { computeOrderProfitability } = require('../services/profitability.service');

const getActor = (req) => ({
    id: req.user?.id || req.user?._id || null,
    name: req.user?.name || req.user?.full_name || req.user?.email || 'Admin'
});

const handleErr = (res, label, err) => {
    console.error(`[supplier_mgmt] ${label}:`, err);
    return res.status(500).json({ success: false, message: err?.message || 'Internal server error' });
};

// ── 1. Demand & Supply Alerts (Phase 0) ──────────────────────────────────────
const listDemandAlerts = async (req, res) => {
    try {
        const { warehouse_id, order_type, alert_type, status } = req.query;
        const query = {};
        if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) query.warehouse_id = warehouse_id;
        if (order_type && order_type !== 'all') query.order_type = order_type;
        if (alert_type && alert_type !== 'all') query.alert_type = alert_type;
        if (status && status !== 'all') query.status = status;

        const alerts = await DemandAlert.find(query)
            .sort({ status: 1, net_shortfall_qty: -1, last_calculated_at: -1 })
            .limit(250)
            .lean();

        const whIds = [...new Set(alerts.map(a => a.warehouse_id?.toString()).filter(Boolean))];
        const whMap = whIds.length ? await buildWarehouseMap(whIds) : new Map();
        const enriched = alerts.map(a => {
            const wh = whMap.get(a.warehouse_id?.toString());
            return {
                ...a,
                warehouse_name: wh?.name || a.warehouse_name || null,
                warehouse_state: wh?.state_name || null
            };
        });

        const summary = {
            total: enriched.length,
            open: enriched.filter(a => a.status === 'open').length,
            repeat_baseline_alert: enriched.filter(a => a.alert_type === 'repeat_baseline_alert').length,
            demand_surge_alert: enriched.filter(a => a.alert_type === 'demand_surge_alert').length,
            no_eligible_supplier_alert: enriched.filter(a => a.alert_type === 'no_eligible_supplier_alert').length
        };
        return res.json({ success: true, summary, data: enriched });
    } catch (err) { return handleErr(res, 'listDemandAlerts', err); }
};

const recalculateAlerts = async (req, res) => {
    try {
        const { warehouse_id = null, order_type = null } = req.body || {};
        const result = await recalculateDemandAlerts({ warehouseId: warehouse_id, orderTypeFilter: order_type });
        return res.json({ success: true, data: result });
    } catch (err) { return handleErr(res, 'recalculateAlerts', err); }
};

const updateAlertStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, dismiss_reason, linked_po_id } = req.body || {};
        const allowed = ['open', 'acknowledged', 'po_drafted', 'resolved', 'dismissed'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ success: false, message: 'Invalid alert status' });
        }
        const actor = getActor(req);
        const update = { status };
        if (dismiss_reason !== undefined) update.dismiss_reason = dismiss_reason;
        if (linked_po_id) update.linked_po_id = linked_po_id;
        if (status === 'acknowledged') {
            update.acknowledged_by = actor.id;
            update.acknowledged_at = new Date();
        }
        const doc = await DemandAlert.findByIdAndUpdate(id, { $set: update }, { new: true }).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Alert not found' });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'updateAlertStatus', err); }
};

const listDemandRules = async (req, res) => {
    try {
        const data = await DemandAlertRule.find({}).sort({ updated_at: -1 }).lean();
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listDemandRules', err); }
};

const upsertDemandRule = async (req, res) => {
    try {
        const actor = getActor(req);
        const { id, rule_name, lookback_window_days, ...rest } = req.body || {};
        if (!rule_name || !lookback_window_days) {
            return res.status(400).json({ success: false, message: 'rule_name and lookback_window_days are required' });
        }
        const payload = { rule_name, lookback_window_days: Number(lookback_window_days), ...rest, updated_by: actor.id };
        const doc = id && mongoose.Types.ObjectId.isValid(id)
            ? await DemandAlertRule.findByIdAndUpdate(id, { $set: payload }, { new: true }).lean()
            : await DemandAlertRule.create(payload);
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertDemandRule', err); }
};

// ── 2. Order-Type Eligibility Matrix (Loose vs Bulk PO) ──────────────────────
const listEligibilityRules = async (req, res) => {
    try {
        const data = await OrderTypeEligibility.find({}).sort({ order_type: 1, warehouse_id: 1 }).lean();
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listEligibilityRules', err); }
};

const upsertEligibilityRule = async (req, res) => {
    try {
        const actor = getActor(req);
        const { order_type, warehouse_id = null, preferred_supplier_type, allowed_supplier_types, allow_multi_brand, is_active = true, notes = null } = req.body || {};
        if (!order_type || !preferred_supplier_type) {
            return res.status(400).json({ success: false, message: 'order_type and preferred_supplier_type are required' });
        }
        const whVal = warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id) ? warehouse_id : null;
        const doc = await OrderTypeEligibility.findOneAndUpdate(
            { order_type, warehouse_id: whVal },
            {
                $set: {
                    preferred_supplier_type,
                    allowed_supplier_types: Array.isArray(allowed_supplier_types) && allowed_supplier_types.length
                        ? allowed_supplier_types
                        : [preferred_supplier_type],
                    allow_multi_brand: Boolean(allow_multi_brand),
                    is_active: Boolean(is_active),
                    notes,
                    updated_by: actor.id
                }
            },
            { upsert: true, new: true }
        ).lean();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertEligibilityRule', err); }
};

// ── 3. Warehouse-First Supplier Mapping & Regional Kit Listing ───────────────
const listWarehouses = async (req, res) => {
    try {
        // Use raw collection read so warehouse_name/state_name/city are never stripped by narrow schemas
        const rows = await CompanyWarehouse.collection
            .find({ deleted_at: null })
            .sort({ created_at: -1 })
            .toArray();

        const GeoLevel1 = require('../models/geolocation_db/geolocation_level_1.schema');
        const stateIds = [...new Set(rows.map(r => r.level_1).filter(Boolean).map(id => id.toString()))];
        let stateMap = {};
        if (stateIds.length > 0) {
            const states = await GeoLevel1.find({ _id: { $in: stateIds } }).select('name').lean().catch(() => []);
            stateMap = Object.fromEntries(states.map(s => [s._id.toString(), s.name]));
        }

        const data = rows.map(w => ({
            _id: w._id,
            name: w.warehouse_name || w.name || w.warehouse_code || w.code || 'Warehouse',
            code: w.warehouse_code || w.code || '',
            state_name: w.state_name || (w.level_1 ? stateMap[w.level_1.toString()] : '') || '',
            city_name: w.city || w.city_name || '',
            is_active: w.is_active !== false
        })).sort((a, b) => a.name.localeCompare(b.name));

        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listWarehouses', err); }
};

/**
 * GET /supplier-api/admin/mgmt/product-catalog
 * Live Product Configurations hierarchy for cascading dropdowns (zero static data).
 */
const getProductCatalog = async (_req, res) => {
    try {
        const coreDb = ProductTemplate.db.db;
        const activeFilter = { is_active: true, deleted_at: null };

        const [
            templates, subtypes, products, skus, prices,
            industryTypes, projectCategories, subcategories, systemTypes, capacityRanges
        ] = await Promise.all([
            ProductTemplate.find({ deleted_at: null, is_active: { $ne: false } }).select('name').sort({ name: 1 }).lean(),
            ProductSubtype.find({ deleted_at: null, is_active: { $ne: false } }).select('name template_id').sort({ name: 1 }).lean(),
            Product.find({ deleted_at: null, is_active: { $ne: false } }).select('name template_id subtype_id brand_id').sort({ name: 1 }).lean(),
            ProductSku.find({ deleted_at: null, is_active: { $ne: false } }).select('product_id sku_code attributes').sort({ sku_code: 1 }).lean(),
            ProductSkuPrice.find({ is_active: { $ne: false } }).select('sku_id benchmark_price base_price price').lean().catch(() => []),
            // ONLY active & non-deleted records from Admin Product Configurations
            coreDb.collection('sys_industry_types').find(activeFilter).project({ name: 1, sort_order: 1 }).sort({ sort_order: 1, name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_categories').find(activeFilter).project({ name: 1, industry_type_id: 1, sort_order: 1 }).sort({ sort_order: 1, name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_subcategories').find(activeFilter).project({ name: 1, category: 1 }).sort({ name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_types').find(activeFilter).project({ name: 1 }).sort({ name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_ranges').find(activeFilter).project({ min_value: 1, max_value: 1, subcategory_type: 1 }).sort({ min_value: 1 }).toArray().catch(() => [])
        ]);

        const priceMap = {};
        for (const p of prices) {
            const sid = p.sku_id?.toString();
            const val = Number(p.benchmark_price || p.base_price || p.price || 0);
            if (sid && val > 0) priceMap[sid] = val;
        }

        return res.json({
            success: true,
            data: {
                templates,
                subtypes,
                products,
                skus: skus.map(s => ({
                    ...s,
                    benchmark_rate: priceMap[s._id.toString()] || null
                })),
                industry_types: industryTypes,
                project_categories: projectCategories,
                subcategories,
                system_types: systemTypes,
                capacity_ranges: capacityRanges
            }
        });
    } catch (err) { return handleErr(res, 'getProductCatalog', err); }
};

/**
 * GET /supplier-api/admin/mgmt/suppliers-lite
 * Ultra-fast lightweight projection for dropdowns (no state/warehouse distinct queries).
 */
const listSuppliersLite = async (req, res) => {
    try {
        const { search = '' } = req.query;
        const filter = { is_deleted: { $ne: true }, is_archived: { $ne: true } };
        if (search.trim()) {
            filter.$or = [
                { company_name: { $regex: search.trim(), $options: 'i' } },
                { brand_name: { $regex: search.trim(), $options: 'i' } }
            ];
        }
        const data = await Supplier.find(filter)
            .select('_id company_name brand_name partner_type supply_capacity status lifecycle_status')
            .sort({ company_name: 1 })
            .limit(200)
            .lean();
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listSuppliersLite', err); }
};

const listWarehouseMappings = async (req, res) => {
    try {
        const { warehouse_id, supplier_id } = req.query;
        const query = {};
        if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) query.warehouse_id = warehouse_id;
        if (supplier_id && mongoose.Types.ObjectId.isValid(supplier_id)) query.supplier_id = supplier_id;

        const mappings = await SupplierWarehouseMapping.find(query).sort({ updated_at: -1 }).limit(200).lean();
        const supIds = [...new Set(mappings.map(m => m.supplier_id?.toString()).filter(Boolean))];
        const whIds = [...new Set(mappings.map(m => m.warehouse_id?.toString()).filter(Boolean))];

        const [suppliers, whMap] = await Promise.all([
            supIds.length
                ? Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name partner_type supplier_types lifecycle_status status').lean()
                : [],
            whIds.length ? buildWarehouseMap(whIds) : new Map()
        ]);
        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));

        const enriched = mappings.map(m => ({
            ...m,
            supplier: supMap.get(m.supplier_id?.toString()) || null,
            warehouse: whMap.get(m.warehouse_id?.toString()) || null
        }));
        return res.json({ success: true, data: enriched });
    } catch (err) { return handleErr(res, 'listWarehouseMappings', err); }
};

const upsertWarehouseMapping = async (req, res) => {
    try {
        const actor = getActor(req);
        const { warehouse_id, supplier_id, role_in_warehouse, allowed_order_types, priority, supply_capacity, lead_time_days, allow_cross_region, district_names = [], is_active = true, notes = null } = req.body || {};
        if (!warehouse_id || !supplier_id || !role_in_warehouse) {
            return res.status(400).json({ success: false, message: 'warehouse_id, supplier_id and role_in_warehouse are required' });
        }
        const cleanDistricts = Array.isArray(district_names)
            ? district_names.map((d) => String(d || '').trim()).filter(Boolean)
            : String(district_names || '').split(',').map((d) => d.trim()).filter(Boolean);
        const doc = await SupplierWarehouseMapping.findOneAndUpdate(
            { warehouse_id, supplier_id },
            {
                $set: {
                    role_in_warehouse,
                    allowed_order_types: Array.isArray(allowed_order_types) ? allowed_order_types : [],
                    priority: priority || 'primary',
                    supply_capacity: Number(supply_capacity || 0),
                    lead_time_days: Number(lead_time_days || 0),
                    allow_cross_region: Boolean(allow_cross_region),
                    district_names: cleanDistricts,
                    is_active: Boolean(is_active),
                    notes,
                    updated_by: actor.id,
                    updated_by_name: actor.name
                }
            },
            { upsert: true, new: true }
        ).lean();
        await emitNotification({
            recipient_type: 'supplier',
            supplier_id,
            event_key: 'warehouse_assigned',
            title: 'Warehouse Assigned / Updated',
            message: `Admin assigned a warehouse with role "${role_in_warehouse}" (${priority || 'primary'}).`,
            meta: { warehouse_id, role_in_warehouse }
        });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertWarehouseMapping', err); }
};

const deleteWarehouseMapping = async (req, res) => {
    try {
        await SupplierWarehouseMapping.findByIdAndDelete(req.params.id);
        return res.json({ success: true, message: 'Mapping removed' });
    } catch (err) { return handleErr(res, 'deleteWarehouseMapping', err); }
};

const getWarehouseRegionalKits = async (req, res) => {
    try {
        const { warehouseId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(warehouseId)) {
            return res.status(400).json({ success: false, message: 'Invalid warehouseId' });
        }
        const kits = await WarehouseKitPartnerMapping.find({ warehouse_id: warehouseId }).lean();
        return res.json({ success: true, data: kits });
    } catch (err) { return handleErr(res, 'getWarehouseRegionalKits', err); }
};

// ── 4. Admin-ONLY Partner Type Control (Boss SS 3) ───────────────────────────
const updateSupplierPartnerType = async (req, res) => {
    try {
        const { id } = req.params;
        const { partner_type, supplier_types, lifecycle_status, service_responsibility, reason = null } = req.body || {};
        const sup = await Supplier.findById(id);
        if (!sup) return res.status(404).json({ success: false, message: 'Supplier not found' });

        const actor = getActor(req);
        sup.partner_type_audit.push({
            old_partner_type: sup.partner_type,
            new_partner_type: partner_type || sup.partner_type,
            old_supplier_types: sup.supplier_types || [],
            new_supplier_types: Array.isArray(supplier_types) ? supplier_types : (sup.supplier_types || []),
            changed_by: actor.id,
            changed_by_name: actor.name,
            reason,
            changed_at: new Date()
        });

        if (partner_type) sup.partner_type = partner_type;
        if (Array.isArray(supplier_types)) sup.supplier_types = supplier_types;
        if (lifecycle_status) sup.lifecycle_status = lifecycle_status;
        if (service_responsibility) sup.service_responsibility = service_responsibility;

        await sup.save();
        await emitNotification({
            recipient_type: 'supplier',
            supplier_id: sup._id,
            event_key: 'partner_type_changed',
            title: 'Supplier Type Updated by Admin',
            message: `Your account type is now set to "${sup.partner_type}".`,
            meta: { partner_type: sup.partner_type, lifecycle_status: sup.lifecycle_status }
        });
        return res.json({ success: true, data: sup });
    } catch (err) { return handleErr(res, 'updateSupplierPartnerType', err); }
};

// ── 5. Rate Cards + Live Benchmark Highlight ─────────────────────────────────
const normalizeQuantitySlabs = (rawSlabs) => {
    if (!Array.isArray(rawSlabs)) return [];
    const cleaned = [];
    for (const s of rawSlabs) {
        const minQty = Number(s?.min_qty);
        const maxQty = s?.max_qty === '' || s?.max_qty === null || s?.max_qty === undefined ? null : Number(s.max_qty);
        const asking = Number(s?.asking_rate);
        const agreed = s?.agreed_rate === '' || s?.agreed_rate === null || s?.agreed_rate === undefined ? null : Number(s.agreed_rate);
        if (!Number.isFinite(minQty) || minQty < 1 || !Number.isFinite(asking) || asking < 0) continue;
        if (maxQty !== null && (!Number.isFinite(maxQty) || maxQty < minQty)) continue;
        cleaned.push({
            min_qty: Math.round(minQty),
            max_qty: maxQty !== null ? Math.round(maxQty) : null,
            asking_rate: asking,
            agreed_rate: agreed !== null && Number.isFinite(agreed) && agreed >= 0 ? agreed : null
        });
    }
    return cleaned.sort((a, b) => a.min_qty - b.min_qty);
};

const listRateCards = async (req, res) => {
    try {
        const { supplier_id, warehouse_id, project_type, product_type, above_benchmark_only, approval_status } = req.query;
        const query = { is_active: true };
        if (supplier_id && mongoose.Types.ObjectId.isValid(supplier_id)) query.supplier_id = supplier_id;
        if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) query.warehouse_id = warehouse_id;
        if (project_type) query.project_type = project_type;
        if (product_type) query.product_type = product_type;
        if (approval_status && approval_status !== 'all') query.approval_status = approval_status;
        if (above_benchmark_only === 'true') query.is_above_benchmark = true;

        const cards = await SupplierRateCard.find(query)
            .sort({ is_above_benchmark: -1, updated_at: -1 })
            .limit(200)
            .lean();
        const supIds = [...new Set(cards.map(c => c.supplier_id?.toString()).filter(Boolean))];
        const whIds = [...new Set(cards.map(c => c.warehouse_id?.toString()).filter(Boolean))];
        const allSkuIds = [...new Set(cards.filter(c => c.sku_id).map(c => c.sku_id.toString()))];
        const missingSkuIds = [...new Set(cards.filter(c => c.sku_id && !c.sku_code).map(c => c.sku_id.toString()))];
        const missingKitIds = [...new Set(cards.filter(c => c.combo_kit_id && !c.kit_name).map(c => c.combo_kit_id.toString()))];

        const [suppliers, whMap, extraSkus, extraKits, recentPos] = await Promise.all([
            supIds.length ? Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name partner_type').lean() : [],
            whIds.length ? buildWarehouseMap(whIds) : new Map(),
            missingSkuIds.length ? ProductSku.find({ _id: { $in: missingSkuIds } }).select('sku_code').lean().catch(() => []) : [],
            missingKitIds.length ? ProductTemplate.db.db.collection('pc_comobo_kit').find({ _id: { $in: missingKitIds.map(id => new mongoose.Types.ObjectId(id)) } }).project({ name: 1 }).toArray().catch(() => []) : [],
            allSkuIds.length ? PurchaseOrder.find({ 'items.sku_id': { $in: allSkuIds }, status: { $ne: 'cancelled' } }).sort({ created_at: -1 }).limit(300).select('items.sku_id items.order_price created_at').lean().catch(() => []) : []
        ]);
        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));
        const skuCodeMap = new Map(extraSkus.map(s => [s._id.toString(), s.sku_code]));
        const kitNameMap = new Map(extraKits.map(k => [k._id.toString(), k.name]));

        // Latest PO purchase rate per SKU
        const lastPoRateMap = new Map();
        for (const po of recentPos) {
            for (const it of (po.items || [])) {
                const sid = it.sku_id?.toString();
                if (sid && !lastPoRateMap.has(sid) && Number(it.order_price) > 0) {
                    lastPoRateMap.set(sid, Number(it.order_price));
                }
            }
        }

        const enriched = await Promise.all(cards.map(async (c) => {
            let bench = c.benchmark_rate;
            if (!bench || Number(bench) <= 0) {
                bench = await resolveLiveBenchmarkRate({
                    skuId: c.sku_id,
                    productId: c.product_id || null,
                    templateId: c.template_id || null
                });
            }
            // Compare agreed_rate (when negotiated/approved) else asking_rate
            const effectiveRate = c.agreed_rate !== null && c.agreed_rate !== undefined && Number(c.agreed_rate) > 0
                ? Number(c.agreed_rate)
                : Number(c.asking_rate);
            const variance = bench ? computeBenchmarkVariance(effectiveRate, bench) : {
                benchmark_rate: c.benchmark_rate ?? null,
                variance_amount: 0,
                variance_percent: 0,
                is_above_benchmark: false
            };
            const lastPoRate = (c.sku_id && lastPoRateMap.get(c.sku_id.toString())) || c.last_purchase_rate || null;
            const savingsVsLastPo = lastPoRate && effectiveRate > 0 ? Math.round((lastPoRate - effectiveRate) * 100) / 100 : null;
            return {
                ...c,
                ...variance,
                effective_rate: effectiveRate,
                last_purchase_rate: lastPoRate,
                savings_vs_last_po: savingsVsLastPo,
                sku_code: c.sku_code || (c.sku_id ? skuCodeMap.get(c.sku_id.toString()) || null : null),
                kit_name: c.kit_name || (c.combo_kit_id ? kitNameMap.get(c.combo_kit_id.toString()) || null : null),
                supplier: supMap.get(c.supplier_id?.toString()) || null,
                warehouse: whMap.get(c.warehouse_id?.toString()) || null
            };
        }));
        return res.json({
            success: true,
            summary: {
                total: enriched.length,
                above_benchmark_count: enriched.filter(x => x.is_above_benchmark).length
            },
            data: enriched
        });
    } catch (err) { return handleErr(res, 'listRateCards', err); }
};

const toOidOrNull = (val) => (val && mongoose.Types.ObjectId.isValid(String(val)) ? val : null);

const createOrUpdateRateCard = async (req, res) => {
    try {
        const actor = getActor(req);
        const {
            id, supplier_id, warehouse_id, sku_id = null,
            industry_type_id = null, category_id = null, subcategory_id = null, system_type_id = null,
            project_type, product_type, capacity_kw = null, asking_rate, agreed_rate = null,
            benchmark_rate = null, target_rate = null, market_reference_rate = null,
            product_name = null, rate_mode = 'fixed', quantity_slabs = [],
            gst_percent = null, freight_charge = 0, other_charges = 0,
            delivery_conditions = null, valid_from = null, valid_to = null, remarks = null
        } = req.body || {};

        if (!supplier_id || !warehouse_id || !project_type || !product_type || asking_rate === undefined || asking_rate === '') {
            return res.status(400).json({ success: false, message: 'supplier_id, warehouse_id, project_type, product_type and asking_rate are required' });
        }

        const cleanSlabs = normalizeQuantitySlabs(quantity_slabs);
        const cleanSkuId = toOidOrNull(sku_id);
        const effectiveBenchmark = await resolveLiveBenchmarkRate({ skuId: cleanSkuId, explicitBenchmarkRate: benchmark_rate });
        const rateToCompare = agreed_rate !== null && agreed_rate !== '' ? Number(agreed_rate) : Number(asking_rate);
        const variance = computeBenchmarkVariance(rateToCompare, effectiveBenchmark);

        const payload = {
            supplier_id,
            warehouse_id,
            sku_id: cleanSkuId,
            industry_type_id: toOidOrNull(industry_type_id),
            category_id: toOidOrNull(category_id),
            subcategory_id: toOidOrNull(subcategory_id),
            system_type_id: toOidOrNull(system_type_id),
            project_type,
            product_type,
            product_name: product_name || null,
            capacity_kw: capacity_kw !== null && capacity_kw !== '' ? Number(capacity_kw) : null,
            rate_mode: rate_mode || (cleanSlabs.length ? 'quantity_slab' : 'fixed'),
            quantity_slabs: cleanSlabs,
            asking_rate: Number(asking_rate),
            agreed_rate: agreed_rate !== null && agreed_rate !== '' ? Number(agreed_rate) : null,
            target_rate: target_rate !== null && target_rate !== '' ? Number(target_rate) : null,
            market_reference_rate: market_reference_rate !== null && market_reference_rate !== '' ? Number(market_reference_rate) : null,
            gst_percent: gst_percent !== null && gst_percent !== '' ? Number(gst_percent) : null,
            freight_charge: Number(freight_charge || 0),
            other_charges: Number(other_charges || 0),
            delivery_conditions: delivery_conditions || null,
            valid_from: valid_from || null,
            valid_to: valid_to || null,
            ...variance,
            submitted_by_type: 'admin',
            submitted_by_id: actor.id
        };

        let doc;
        if (id && mongoose.Types.ObjectId.isValid(id)) {
            const existing = await SupplierRateCard.findById(id);
            if (!existing) return res.status(404).json({ success: false, message: 'Rate card not found' });
            const oldRate = existing.agreed_rate ?? existing.asking_rate;
            Object.assign(existing, payload);
            existing.approval_history.push({
                action: 'revised',
                actor_type: 'admin',
                actor_id: actor.id,
                actor_name: actor.name,
                old_rate: oldRate,
                new_rate: rateToCompare,
                remarks: remarks || 'Updated by Admin'
            });
            await existing.save();
            doc = existing;
        } else {
            doc = await SupplierRateCard.create({
                ...payload,
                approval_history: [{
                    action: 'submitted',
                    actor_type: 'admin',
                    actor_id: actor.id,
                    actor_name: actor.name,
                    new_rate: Number(asking_rate),
                    remarks: remarks || null
                }]
            });
        }

        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'createOrUpdateRateCard', err); }
};

const reviewRateCard = async (req, res) => {
    try {
        const { id } = req.params;
        const { approval_status, agreed_rate = null, remarks = null, send_to_director = false } = req.body || {};
        if (!['approved', 'rejected', 'returned'].includes(approval_status)) {
            return res.status(400).json({ success: false, message: 'approval_status must be approved, rejected, or returned' });
        }
        const card = await SupplierRateCard.findById(id);
        if (!card) return res.status(404).json({ success: false, message: 'Rate card not found' });

        const actor = getActor(req);
        const oldRate = card.agreed_rate ?? card.asking_rate;
        if (agreed_rate !== null && agreed_rate !== '') {
            card.agreed_rate = Number(agreed_rate);
            const variance = computeBenchmarkVariance(card.agreed_rate, card.benchmark_rate);
            card.variance_amount = variance.variance_amount;
            card.variance_percent = variance.variance_percent;
            card.is_above_benchmark = variance.is_above_benchmark;
        }

        if (send_to_director && approval_status === 'approved') {
            const CommercialApproval = require('../models/management/commercial_approval.schema');
            const approvalDoc = await CommercialApproval.create({
                supplier_id: card.supplier_id,
                warehouse_id: card.warehouse_id || null,
                action_type: card.rate_mode === 'quantity_slab' ? 'bulk_rate' : 'rate',
                title: `Rate Approval: ${card.sku_code || card.product_name || card.product_type}`,
                reference_id: card._id,
                old_value: { asking_rate: card.asking_rate, agreed_rate: oldRate, rate_mode: card.rate_mode, slabs: card.quantity_slabs },
                new_value: { agreed_rate: card.agreed_rate ?? card.asking_rate, rate_mode: card.rate_mode, slabs: card.quantity_slabs },
                remarks: remarks || 'Escalated for Director approval',
                proposed_by: actor.id,
                proposed_by_name: actor.name,
                history: [{
                    action: 'proposed',
                    actor_id: actor.id,
                    actor_name: actor.name,
                    actor_role: actor.role,
                    old_value: oldRate,
                    new_value: card.agreed_rate ?? card.asking_rate,
                    remarks: remarks || 'Sent from Rates & Benchmark tab'
                }]
            });
            card.approval_status = 'pending_approval';
            card.approval_history.push({
                action: 'director_escalated',
                actor_type: 'admin',
                actor_id: actor.id,
                actor_name: actor.name,
                old_rate: oldRate,
                new_rate: card.agreed_rate ?? card.asking_rate,
                remarks: remarks || `Escalated to Director (${approvalDoc._id})`
            });
            await card.save();
            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: card.supplier_id,
                event_key: 'director_approval_pending',
                title: `Director Approval Pending: ${card.sku_code || card.product_type}`,
                message: `Commercial rate proposal escalated for Director review.`,
                meta: { rate_card_id: card._id, approval_id: approvalDoc._id }
            });
            return res.json({ success: true, data: card, director_approval_id: approvalDoc._id });
        }

        card.approval_status = approval_status;
        card.approval_history.push({
            action: approval_status,
            actor_type: 'admin',
            actor_id: actor.id,
            actor_name: actor.name,
            old_rate: oldRate,
            new_rate: card.agreed_rate ?? card.asking_rate,
            remarks
        });
        await card.save();
        await emitNotification({
            recipient_type: 'supplier',
            supplier_id: card.supplier_id,
            event_key: 'rate_reviewed',
            title: `Rate Proposal ${approval_status.toUpperCase()}`,
            message: `Your rate for ${card.sku_code || `${card.project_type} / ${card.product_type}`} was ${approval_status}${remarks ? `: ${remarks}` : '.'}`,
            meta: { rate_card_id: card._id, approval_status, agreed_rate: card.agreed_rate }
        });
        return res.json({ success: true, data: card });
    } catch (err) { return handleErr(res, 'reviewRateCard', err); }
};

const negotiateRateCard = async (req, res) => {
    try {
        const { id } = req.params;
        const { message, proposed_rate = null, visibility = 'shared' } = req.body || {};
        if (!message || !String(message).trim()) {
            return res.status(400).json({ success: false, message: 'Negotiation message is required' });
        }
        const card = await SupplierRateCard.findById(id);
        if (!card) return res.status(404).json({ success: false, message: 'Rate card not found' });
        const actor = getActor(req);
        card.negotiation_notes.push({
            sender_role: 'admin',
            sender_name: actor.name,
            proposed_rate: proposed_rate !== null && proposed_rate !== '' ? Number(proposed_rate) : null,
            message: String(message).trim(),
            visibility: visibility === 'admin_only' ? 'admin_only' : 'shared'
        });
        await card.save();
        if (visibility !== 'admin_only') {
            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: card.supplier_id,
                event_key: 'rate_negotiation',
                title: `Rate Message: ${card.sku_code || card.product_type}`,
                message: `Admin sent a note on your rate proposal${proposed_rate ? ` (counter: ₹${Number(proposed_rate).toLocaleString('en-IN')})` : ''}.`,
                meta: { rate_card_id: card._id }
            });
        }
        return res.json({ success: true, data: card });
    } catch (err) { return handleErr(res, 'negotiateRateCard', err); }
};

// ── 6. General + Supplier-Wise Payment Settings ──────────────────────────────
const getGeneralPaymentSettings = async (req, res) => {
    try {
        const doc = await GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean();
        return res.json({ success: true, data: doc || null });
    } catch (err) { return handleErr(res, 'getGeneralPaymentSettings', err); }
};

const saveGeneralPaymentSettings = async (req, res) => {
    try {
        const actor = getActor(req);
        const doc = await GeneralPaymentSettings.findOneAndUpdate(
            { config_key: 'GLOBAL' },
            { $set: { ...req.body, config_key: 'GLOBAL', updated_by: actor.id, updated_by_name: actor.name } },
            { upsert: true, new: true }
        ).lean();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'saveGeneralPaymentSettings', err); }
};

const listSupplierPaymentOverrides = async (_req, res) => {
    try {
        const [overrides, general] = await Promise.all([
            SupplierPaymentSettings.find({}).sort({ updated_at: -1 }).lean(),
            GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean()
        ]);
        const supIds = [...new Set(overrides.map(o => o.supplier_id?.toString()).filter(Boolean))];
        const suppliers = supIds.length
            ? await Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name partner_type').lean()
            : [];
        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));

        const data = overrides.map(o => ({
            ...o,
            supplier: supMap.get(o.supplier_id?.toString()) || null,
            effective_source: o.use_general_defaults ? 'general' : 'supplier_override',
            effective_credit_days: o.use_general_defaults ? (general?.credit_period_days ?? 0) : (o.credit_period_days ?? general?.credit_period_days ?? 0),
            effective_advance_percent: o.use_general_defaults ? (general?.advance_percent ?? 0) : (o.advance_percent ?? general?.advance_percent ?? 0),
            effective_tds_percent: o.use_general_defaults ? (general?.tds_percent_default ?? 0) : (o.tds_percent ?? general?.tds_percent_default ?? 0)
        }));
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listSupplierPaymentOverrides', err); }
};

const getSupplierPaymentSettings = async (req, res) => {
    try {
        const { supplierId } = req.params;
        const [override, general] = await Promise.all([
            SupplierPaymentSettings.findOne({ supplier_id: supplierId }).lean(),
            GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean()
        ]);
        const effective = override && override.use_general_defaults === false
            ? { source: 'supplier_override', ...general, ...override }
            : { source: 'general', ...(general || {}) };
        return res.json({ success: true, data: { override: override || null, general: general || null, effective } });
    } catch (err) { return handleErr(res, 'getSupplierPaymentSettings', err); }
};

const saveSupplierPaymentSettings = async (req, res) => {
    try {
        const { supplierId } = req.params;
        const actor = getActor(req);
        const doc = await SupplierPaymentSettings.findOneAndUpdate(
            { supplier_id: supplierId },
            { $set: { ...req.body, supplier_id: supplierId, updated_by: actor.id, updated_by_name: actor.name } },
            { upsert: true, new: true }
        ).lean();
        await emitNotification({
            recipient_type: 'supplier',
            supplier_id: supplierId,
            event_key: 'payment_terms_updated',
            title: 'Payment Terms Updated',
            message: req.body?.use_general_defaults
                ? 'Your account now follows SOLARKITS standard payment terms.'
                : 'SOLARKITS Admin updated custom payment terms for your account.',
            meta: { use_general_defaults: Boolean(req.body?.use_general_defaults) }
        });
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'saveSupplierPaymentSettings', err); }
};

// ── 7. Dynamic TAT Tracker & Triggers (Boss SS 3) ────────────────────────────
const listTatConfigs = async (req, res) => {
    try {
        const raw = await SupplierTatConfig.find({}).sort({ scope: 1, updated_at: -1 }).lean();
        const whIds = [...new Set(raw.map(c => c.warehouse_id?.toString()).filter(Boolean))];
        const supIds = [...new Set(raw.map(c => c.supplier_id?.toString()).filter(Boolean))];
        const [whMap, suppliers] = await Promise.all([
            whIds.length ? buildWarehouseMap(whIds) : Promise.resolve(new Map()),
            supIds.length ? Supplier.find({ _id: { $in: supIds } }).select('company_name brand_name partner_type').lean() : Promise.resolve([])
        ]);
        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));
        const data = raw.map(c => ({
            ...c,
            warehouse: c.warehouse_id ? (whMap.get(c.warehouse_id.toString()) || null) : null,
            supplier: c.supplier_id ? (supMap.get(c.supplier_id.toString()) || null) : null
        }));
        return res.json({ success: true, data });
    } catch (err) { return handleErr(res, 'listTatConfigs', err); }
};

const upsertTatConfig = async (req, res) => {
    try {
        const actor = getActor(req);
        const { id, expected_tat_days, warehouse_id, supplier_id, ...rest } = req.body || {};
        if (expected_tat_days === undefined) {
            return res.status(400).json({ success: false, message: 'expected_tat_days is required' });
        }
        const safeWhId = warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id) ? warehouse_id : null;
        const safeSupId = supplier_id && mongoose.Types.ObjectId.isValid(supplier_id) ? supplier_id : null;
        const payload = {
            ...rest,
            warehouse_id: rest.scope === 'warehouse' || rest.scope === 'supplier' ? safeWhId : null,
            supplier_id: rest.scope === 'supplier' ? safeSupId : null,
            expected_tat_days: Number(expected_tat_days),
            updated_by: actor.id,
            updated_by_name: actor.name
        };
        const doc = id && mongoose.Types.ObjectId.isValid(id)
            ? await SupplierTatConfig.findByIdAndUpdate(id, { $set: payload }, { new: true }).lean()
            : await SupplierTatConfig.create(payload);
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'upsertTatConfig', err); }
};

// ── 8. ADMIN-ONLY Profitability % (Loose per-order + 3-Mo PO Weighted Avg) ───
const getOrderProfitabilitySummary = async (req, res) => {
    try {
        const { order_type, supplier_id, warehouse_id } = req.query;
        const query = {};
        if (order_type && order_type !== 'all') query.order_type = order_type;
        if (supplier_id && mongoose.Types.ObjectId.isValid(supplier_id)) query.supplier_id = supplier_id;
        if (warehouse_id && mongoose.Types.ObjectId.isValid(warehouse_id)) query.warehouse_id = warehouse_id;

        const pos = await PurchaseOrder.find(query).sort({ created_at: -1 }).limit(200).lean();
        const rows = pos.map(computeOrderProfitability).filter(Boolean);
        return res.json({
            success: true,
            summary: {
                total_orders: rows.length,
                final_count: rows.filter(r => r.profit_status === 'final').length,
                provisional_count: rows.filter(r => r.profit_status === 'provisional').length,
                pending_count: rows.filter(r => r.profit_status === 'pending').length
            },
            data: rows
        });
    } catch (err) { return handleErr(res, 'getOrderProfitabilitySummary', err); }
};

const addPoSupplyBatch = async (req, res) => {
    try {
        const { poId } = req.params;
        const { qty, unit_cost_excl_gst, freight_allocated = 0, other_cost = 0, discount = 0, gst_itc_amount = 0, batch_number = null, sku_id = null, grn_ref = null, notes = null } = req.body || {};
        if (!qty || unit_cost_excl_gst === undefined) {
            return res.status(400).json({ success: false, message: 'qty and unit_cost_excl_gst are required' });
        }
        const po = await PurchaseOrder.findById(poId);
        if (!po) return res.status(404).json({ success: false, message: 'Purchase order not found' });

        po.supply_batches.push({
            batch_number,
            sku_id,
            qty: Number(qty),
            unit_cost_excl_gst: Number(unit_cost_excl_gst),
            freight_allocated: Number(freight_allocated),
            other_cost: Number(other_cost),
            discount: Number(discount),
            gst_itc_amount: Number(gst_itc_amount),
            grn_ref,
            notes,
            inward_date: new Date()
        });

        const profitability = computeOrderProfitability(po);
        po.profit_summary_status = profitability.profit_status;
        await po.save();
        return res.json({ success: true, data: profitability });
    } catch (err) { return handleErr(res, 'addPoSupplyBatch', err); }
};

// ── 9. Dynamic Auth & OTP Settings (Email / Phone Toggles) ───────────────────
const getAuthSettings = async (req, res) => {
    try {
        const doc = await SupplierAuthSettings.findOne({ config_key: 'GLOBAL' }).lean();
        return res.json({
            success: true,
            data: doc || {
                config_key: 'GLOBAL',
                apply_email_otp_enabled: true,
                apply_phone_otp_enabled: false,
                login_email_enabled: true,
                login_phone_enabled: false
            }
        });
    } catch (err) { return handleErr(res, 'getAuthSettings', err); }
};

const saveAuthSettings = async (req, res) => {
    try {
        const actor = getActor(req);
        const {
            apply_email_otp_enabled = true,
            apply_phone_otp_enabled = false,
            login_email_enabled = true,
            login_phone_enabled = false
        } = req.body || {};

        if (!login_email_enabled && !login_phone_enabled) {
            return res.status(400).json({ success: false, message: 'At least one login method (Email or Phone) must stay enabled.' });
        }

        const doc = await SupplierAuthSettings.findOneAndUpdate(
            { config_key: 'GLOBAL' },
            {
                $set: {
                    config_key: 'GLOBAL',
                    apply_email_otp_enabled: Boolean(apply_email_otp_enabled),
                    apply_phone_otp_enabled: Boolean(apply_phone_otp_enabled),
                    login_email_enabled: Boolean(login_email_enabled),
                    login_phone_enabled: Boolean(login_phone_enabled),
                    updated_by: actor.id,
                    updated_by_name: actor.name
                }
            },
            { upsert: true, new: true }
        ).lean();
        return res.json({ success: true, data: doc });
    } catch (err) { return handleErr(res, 'saveAuthSettings', err); }
};

// ── 10. Admin Notifications & Supplier Staff Overview ────────────────────────
const listAdminNotifications = async (req, res) => {
    try {
        const rows = await SupplierNotification.find({ recipient_type: 'admin' })
            .sort({ created_at: -1 })
            .limit(100)
            .lean();
        const unread = rows.filter(n => !n.is_read).length;
        return res.json({ success: true, unread, data: rows });
    } catch (err) { return handleErr(res, 'listAdminNotifications', err); }
};

const markAdminNotificationsRead = async (req, res) => {
    try {
        const { id } = req.body || {};
        const query = { recipient_type: 'admin', is_read: false };
        if (id && mongoose.Types.ObjectId.isValid(id)) query._id = id;
        await SupplierNotification.updateMany(query, { $set: { is_read: true, read_at: new Date() } });
        return res.json({ success: true });
    } catch (err) { return handleErr(res, 'markAdminNotificationsRead', err); }
};

const listAllSupplierStaff = async (req, res) => {
    try {
        const { supplier_id } = req.query;
        const query = {};
        if (supplier_id && mongoose.Types.ObjectId.isValid(supplier_id)) query.supplier_id = supplier_id;

        const [staff, suppliers, whMap] = await Promise.all([
            SupplierStaff.find(query).sort({ created_at: -1 }).lean(),
            Supplier.find({}).select('company_name brand_name partner_type').lean(),
            buildWarehouseMap()
        ]);
        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));

        const enriched = staff.map(st => ({
            ...st,
            supplier: supMap.get(st.supplier_id?.toString()) || null,
            warehouse: st.warehouse_id ? (whMap.get(st.warehouse_id.toString()) || null) : null
        }));

        const countsBySupplier = {};
        for (const st of staff) {
            const k = st.supplier_id?.toString();
            countsBySupplier[k] = (countsBySupplier[k] || 0) + 1;
        }
        return res.json({ success: true, counts_by_supplier: countsBySupplier, total: enriched.length, data: enriched });
    } catch (err) { return handleErr(res, 'listAllSupplierStaff', err); }
};

// ── Stage 1: Alert → Eligible Suppliers → Create Supply PO w/ Snapshot Lock ──
const getEligibleSuppliersForAlert = async (req, res) => {
    try {
        const { id } = req.params;
        const alert = await DemandAlert.findById(id).lean();
        if (!alert) return res.status(404).json({ success: false, message: 'Alert not found' });

        const [mappings, eligRules, generalPay] = await Promise.all([
            SupplierWarehouseMapping.find({ warehouse_id: alert.warehouse_id, is_active: true }).lean(),
            OrderTypeEligibility.find({ is_active: true }).lean(),
            GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean()
        ]);

        const whStr = alert.warehouse_id?.toString();
        const elig = eligRules.find(e => e.order_type === alert.order_type && e.warehouse_id?.toString() === whStr)
            || eligRules.find(e => e.order_type === alert.order_type && !e.warehouse_id)
            || { preferred_supplier_type: alert.order_type === 'bulk_po' ? 'oem_partner' : 'supplier', allowed_supplier_types: ['supplier', 'oem_partner', 'both'] };

        const supIds = [...new Set(mappings.map(m => m.supplier_id?.toString()).filter(Boolean))];
        const [suppliers, rateCards, payOverrides] = await Promise.all([
            supIds.length ? Supplier.find({ _id: { $in: supIds }, is_active: true }).select('company_name brand_name partner_type gst_number').lean() : [],
            supIds.length ? SupplierRateCard.find({ supplier_id: { $in: supIds }, warehouse_id: alert.warehouse_id, approval_status: 'approved' }).sort({ updated_at: -1 }).lean() : [],
            supIds.length ? SupplierPaymentSettings.find({ supplier_id: { $in: supIds } }).lean() : []
        ]);

        const supMap = new Map(suppliers.map(s => [s._id.toString(), s]));
        const payMap = new Map(payOverrides.map(o => [o.supplier_id.toString(), o]));

        const data = mappings.map(m => {
            const sid = m.supplier_id?.toString();
            const sup = supMap.get(sid);
            if (!sup) return null;
            const matchingRate = rateCards.find(rc =>
                rc.supplier_id?.toString() === sid &&
                (!alert.sku_id || !rc.sku_id || rc.sku_id.toString() === alert.sku_id.toString())
            ) || rateCards.find(rc => rc.supplier_id?.toString() === sid) || null;
            const ov = payMap.get(sid);
            const effPay = ov && ov.use_general_defaults === false
                ? { source: 'supplier_override', credit_period_days: ov.credit_period_days ?? 0, advance_percent: ov.advance_percent ?? 0, tds_percent: ov.tds_percent ?? 0 }
                : { source: 'general', credit_period_days: generalPay?.credit_period_days ?? 0, advance_percent: generalPay?.advance_percent ?? 0, tds_percent: generalPay?.tds_percent_default ?? 0 };
            const isPreferred = m.role_in_warehouse === elig.preferred_supplier_type || (m.role_in_warehouse === 'both');
            return {
                supplier_id: sid,
                supplier: sup,
                role_in_warehouse: m.role_in_warehouse,
                priority: m.priority,
                supply_capacity: m.supply_capacity,
                lead_time_days: m.lead_time_days,
                is_preferred: isPreferred,
                approved_rate: matchingRate ? {
                    rate_card_id: matchingRate._id,
                    unit_price: matchingRate.agreed_rate ?? matchingRate.asking_rate,
                    benchmark_rate: matchingRate.benchmark_rate ?? null,
                    is_above_benchmark: Boolean(matchingRate.is_above_benchmark),
                    variance_amount: matchingRate.variance_amount ?? 0,
                    variance_percent: matchingRate.variance_percent ?? 0,
                    rate_mode: matchingRate.rate_mode || 'fixed',
                    project_type: matchingRate.project_type || null,
                    product_type: matchingRate.product_type || null,
                    capacity_kw: matchingRate.capacity_kw ?? null,
                    quantity_slabs: matchingRate.quantity_slabs || []
                } : null,
                effective_payment_terms: effPay
            };
        }).filter(Boolean).sort((a, b) => Number(b.is_preferred) - Number(a.is_preferred));

        return res.json({ success: true, alert, eligibility: elig, data });
    } catch (err) { return handleErr(res, 'getEligibleSuppliersForAlert', err); }
};

const createPoFromAlert = async (req, res) => {
    try {
        const { id } = req.params;
        const actor = getActor(req);
        const { allocations = [], expected_delivery_days = 7, net_sales_value_excl_gst = null, notes = null } = req.body || {};

        const alert = await DemandAlert.findById(id).lean();
        if (!alert) return res.status(404).json({ success: false, message: 'Alert not found' });
        if (!Array.isArray(allocations) || allocations.length === 0) {
            return res.status(400).json({ success: false, message: 'At least one supplier allocation is required' });
        }

        const generalPay = await GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean();
        const year = new Date().getFullYear();
        let seq = await PurchaseOrder.countDocuments();
        const createdPos = [];

        for (const alloc of allocations) {
            const supId = alloc.supplier_id;
            const qty = Number(alloc.qty || 0);
            if (!supId || !mongoose.Types.ObjectId.isValid(supId) || qty <= 0) continue;

            const [sup, ov, rateCard] = await Promise.all([
                Supplier.findById(supId).select('company_name gst_number').lean(),
                SupplierPaymentSettings.findOne({ supplier_id: supId }).lean(),
                alloc.rate_card_id && mongoose.Types.ObjectId.isValid(alloc.rate_card_id)
                    ? SupplierRateCard.findById(alloc.rate_card_id).lean()
                    : SupplierRateCard.findOne({ supplier_id: supId, warehouse_id: alert.warehouse_id, approval_status: 'approved' }).sort({ updated_at: -1 }).lean()
            ]);
            if (!sup) continue;

            // Match quantity slab if configured
            let unitPrice = Number(alloc.unit_price ?? rateCard?.agreed_rate ?? rateCard?.asking_rate ?? 0);
            let rateMode = rateCard?.rate_mode || 'fixed';
            if (rateCard && Array.isArray(rateCard.quantity_slabs) && rateCard.quantity_slabs.length > 0 && alloc.unit_price === undefined) {
                const slab = rateCard.quantity_slabs.find(s => qty >= Number(s.min_qty || 0) && (!s.max_qty || qty <= Number(s.max_qty)));
                if (slab && Number(slab.asking_rate) > 0) {
                    unitPrice = Number(slab.agreed_rate || slab.asking_rate);
                    rateMode = 'quantity_slab';
                }
            }
            const benchmark = Number(rateCard?.benchmark_rate ?? alloc.benchmark_rate ?? unitPrice);
            const variance = computeBenchmarkVariance({ asking_rate: unitPrice, benchmark_rate: benchmark });

            const effPay = ov && ov.use_general_defaults === false
                ? {
                    source: 'supplier_override',
                    credit_period_days: ov.credit_period_days ?? 0,
                    advance_percent: ov.advance_percent ?? 0,
                    tds_percent: ov.tds_percent ?? 0,
                    captured_at: new Date()
                }
                : {
                    source: 'general',
                    credit_period_days: generalPay?.credit_period_days ?? 0,
                    advance_percent: generalPay?.advance_percent ?? 0,
                    tds_percent: generalPay?.tds_percent_default ?? 0,
                    captured_at: new Date()
                };

            seq += 1;
            const poNumber = `APO-${year}-${String(seq).padStart(5, '0')}`;
            const timelineDate = new Date(Date.now() + Math.max(1, Number(expected_delivery_days || 7)) * 86400000);
            const itemSkuId = (alert.sku_id && mongoose.Types.ObjectId.isValid(alert.sku_id))
                ? alert.sku_id
                : (rateCard?.sku_id && mongoose.Types.ObjectId.isValid(rateCard.sku_id))
                    ? rateCard.sku_id
                    : new mongoose.Types.ObjectId();

            const po = await PurchaseOrder.create({
                po_number: poNumber,
                warehouse_id: alert.warehouse_id,
                supplier_id: supId,
                supplier_gst: sup.gst_number || null,
                items: [{
                    sku_id: itemSkuId,
                    sku_code: alert.sku_code || alert.item_name || 'SUPPLY-ITEM',
                    qty,
                    benchmark_price: benchmark,
                    order_price: unitPrice
                }],
                status: 'pending',
                timeline: timelineDate,
                expected_delivery_date: timelineDate,
                created_by: actor.id || new mongoose.Types.ObjectId(),
                order_type: ['loose', 'bulk_po', 'regular', 'project', 'emergency'].includes(alert.order_type) ? alert.order_type : 'regular',
                source_type: 'demand_alert',
                source_alert_id: alert._id,
                total_target_qty: qty,
                net_sales_value_excl_gst: net_sales_value_excl_gst !== null && net_sales_value_excl_gst !== '' ? Number(net_sales_value_excl_gst) : null,
                rate_snapshot: {
                    rate_card_id: rateCard?._id || null,
                    rate_mode: rateMode,
                    project_type: rateCard?.project_type || null,
                    product_type: rateCard?.product_type || null,
                    capacity_kw: rateCard?.capacity_kw ?? null,
                    unit_price: unitPrice,
                    benchmark_rate: benchmark,
                    is_above_benchmark: variance.is_above_benchmark,
                    variance_amount: variance.variance_amount,
                    variance_percent: variance.variance_percent,
                    gst_percent: rateCard?.gst_percent ?? null,
                    freight_charge: Number(alloc.freight_charge ?? rateCard?.freight_charge ?? 0),
                    other_charges: Number(alloc.other_charges ?? 0),
                    discount: Number(alloc.discount ?? 0),
                    captured_at: new Date()
                },
                payment_terms_snapshot: effPay,
                profit_summary_status: net_sales_value_excl_gst ? (alert.order_type === 'bulk_po' ? 'provisional' : 'final') : 'pending'
            });

            createdPos.push(po);

            await emitNotification({
                recipient_type: 'supplier',
                supplier_id: supId,
                event_key: 'po_received',
                title: `New Supply PO: ${poNumber}`,
                message: `You received a new ${alert.order_type} supply PO (${qty} units) for ${alert.item_name}. Please review and accept.`,
                meta: { po_id: po._id, po_number: poNumber, alert_id: alert._id, notes }
            });
        }

        if (createdPos.length === 0) {
            return res.status(400).json({ success: false, message: 'No valid supplier allocations provided' });
        }

        await DemandAlert.findByIdAndUpdate(alert._id, {
            $set: { status: 'po_drafted', linked_po_id: createdPos[0]._id }
        });

        return res.status(201).json({ success: true, count: createdPos.length, data: createdPos });
    } catch (err) { return handleErr(res, 'createPoFromAlert', err); }
};

const updatePoNetSalesValue = async (req, res) => {
    try {
        const { poId } = req.params;
        const { net_sales_value_excl_gst, total_target_qty } = req.body || {};
        if (net_sales_value_excl_gst === undefined || net_sales_value_excl_gst === null || Number(net_sales_value_excl_gst) < 0) {
            return res.status(400).json({ success: false, message: 'Valid net_sales_value_excl_gst is required' });
        }
        const po = await PurchaseOrder.findById(poId);
        if (!po) return res.status(404).json({ success: false, message: 'Purchase order not found' });
        po.net_sales_value_excl_gst = Number(net_sales_value_excl_gst);
        if (total_target_qty !== undefined && total_target_qty !== null && Number(total_target_qty) > 0) {
            po.total_target_qty = Number(total_target_qty);
        }
        const prof = computeOrderProfitability(po.toObject());
        po.profit_summary_status = prof?.profit_status || 'pending';
        await po.save();
        return res.json({ success: true, data: prof });
    } catch (err) { return handleErr(res, 'updatePoNetSalesValue', err); }
};

const getMasterBenchmarks = async (_req, res) => {
    try {
        const data = await listMasterBenchmarks();
        return res.json({ success: true, total: data.length, data });
    } catch (err) { return handleErr(res, 'getMasterBenchmarks', err); }
};

module.exports = {
    getMasterBenchmarks,
    listDemandAlerts,
    recalculateAlerts,
    updateAlertStatus,
    getEligibleSuppliersForAlert,
    createPoFromAlert,
    updatePoNetSalesValue,
    listDemandRules,
    upsertDemandRule,
    listEligibilityRules,
    upsertEligibilityRule,
    listWarehouses,
    listSuppliersLite,
    getProductCatalog,
    listWarehouseMappings,
    upsertWarehouseMapping,
    deleteWarehouseMapping,
    getWarehouseRegionalKits,
    updateSupplierPartnerType,
    listRateCards,
    createOrUpdateRateCard,
    reviewRateCard,
    negotiateRateCard,
    getGeneralPaymentSettings,
    saveGeneralPaymentSettings,
    listSupplierPaymentOverrides,
    getSupplierPaymentSettings,
    saveSupplierPaymentSettings,
    listTatConfigs,
    upsertTatConfig,
    getOrderProfitabilitySummary,
    addPoSupplyBatch,
    getAuthSettings,
    saveAuthSettings,
    listAdminNotifications,
    markAdminNotificationsRead,
    listAllSupplierStaff
};
