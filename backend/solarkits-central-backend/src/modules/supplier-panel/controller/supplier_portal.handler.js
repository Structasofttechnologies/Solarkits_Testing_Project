const Supplier = require('../models/supplier.schema');
const PurchaseOrder = require('../models/PurchaseOrder.schema');
const CompanyWarehouse = require('../models/CompanyWarehouse.schema');
const SupplierWarehouseMapping = require('../models/management/supplier_warehouse_mapping.schema');
const SupplierRateCard = require('../models/management/supplier_rate_card.schema');
const GeneralPaymentSettings = require('../models/management/general_payment_settings.schema');
const SupplierPaymentSettings = require('../models/management/supplier_payment_settings.schema');
const WarehouseKitPartnerMapping = require('../../admin-panel/models/core_db/warehouse_kit_partner_mapping.schema');
const SupplierStaff = require('../models/management/supplier_staff.schema');
const SupplierNotification = require('../models/management/supplier_notifications.schema');
const ProductTemplate = require('../models/core_db/product_templates.schema');
const ProductSubtype = require('../models/core_db/product_subtypes.schema');
const Product = require('../models/core_db/products.schema');
const ProductSku = require('../models/core_db/product_skus.schema');
const { emitNotification } = require('../services/supplierNotification.service');
const { buildWarehouseMap } = require('../services/warehouseLookup.service');
const { computeBenchmarkVariance, resolveLiveBenchmarkRate } = require('../services/benchmark.service');
const { stripProfitFieldsForSupplier } = require('../services/profitability.service');

const sanitizeRateForSupplier = (card) => {
    const c = { ...card };
    delete c.benchmark_rate;
    delete c.variance_amount;
    delete c.variance_percent;
    delete c.is_above_benchmark;
    return c;
};

/**
 * GET /supplier-api/supplier/portal/dashboard
 * Live operational dashboard for the authenticated Supplier/OEM.
 * Strictly NEVER returns profit %, SOLARKITS selling price, or benchmark variance.
 */
const getDashboard = async (req, res) => {
    try {
        const supplierId = req.supplier.id;
        const [supplier, mappings, orders, rates] = await Promise.all([
            Supplier.findById(supplierId)
                .select('company_name brand_name email phone partner_type supplier_types lifecycle_status status service_responsibility lead_time_days moq supply_capacity')
                .lean(),
            SupplierWarehouseMapping.find({ supplier_id: supplierId, is_active: true }).lean(),
            PurchaseOrder.find({ supplier_id: supplierId }).sort({ created_at: -1 }).lean(),
            SupplierRateCard.find({ supplier_id: supplierId, is_active: true }).lean()
        ]);

        const warehouseIds = mappings.map(m => m.warehouse_id);
        const [whMap, regionalKits] = await Promise.all([
            buildWarehouseMap(warehouseIds),
            warehouseIds.length ? WarehouseKitPartnerMapping.find({ warehouse_id: { $in: warehouseIds } }).select('warehouse_id combo_kit_id total_components product_mappings').lean() : []
        ]);

        const enrichedMappings = mappings.map(m => ({
            ...m,
            warehouse: whMap.get(m.warehouse_id?.toString()) || null
        }));

        const kits = [];
        for (const k of regionalKits) {
            const wh = whMap.get(k.warehouse_id?.toString());
            for (const pm of (k.product_mappings || [])) {
                kits.push({
                    warehouse_id: k.warehouse_id,
                    warehouse_name: wh?.name || null,
                    combo_kit_id: k.combo_kit_id,
                    component_key: pm.component_key,
                    component_type: pm.component_type,
                    product_name: pm.product_name,
                    sku_code: pm.sku_code,
                    brand_name: pm.brand_name,
                    quantity: pm.quantity
                });
            }
        }

        const kpis = {
            total_orders: orders.length,
            pending_acceptance: orders.filter(o => o.status === 'pending').length,
            in_progress: orders.filter(o => ['accepted', 'invoiced', 'paid'].includes(o.status)).length,
            delivered_orders: orders.filter(o => o.status === 'delivered').length,
            tat_overdue: orders.filter(o => ['dispatch_overdue', 'delivery_overdue'].includes(o.tat_status)).length,
            assigned_warehouses: mappings.length,
            submitted_rates: rates.length
        };

        return res.json({
            success: true,
            data: {
                supplier,
                kpis,
                warehouses: enrichedMappings,
                regional_kit_products: kits
            }
        });
    } catch (err) {
        console.error('[supplier_portal] getDashboard:', err);
        return res.status(500).json({ success: false, message: 'Failed to load dashboard' });
    }
};

/**
 * GET /supplier-api/supplier/portal/orders
 */
const getOrders = async (req, res) => {
    try {
        const orders = await PurchaseOrder.find({ supplier_id: req.supplier.id })
            .sort({ created_at: -1 })
            .limit(200)
            .lean();
        return res.json({ success: true, data: stripProfitFieldsForSupplier(orders) });
    } catch (err) {
        console.error('[supplier_portal] getOrders:', err);
        return res.status(500).json({ success: false, message: 'Failed to load orders' });
    }
};

/**
 * GET /supplier-api/supplier/portal/rates
 */
const getRates = async (req, res) => {
    try {
        const [cards, mappings] = await Promise.all([
            SupplierRateCard.find({ supplier_id: req.supplier.id, is_active: true }).sort({ updated_at: -1 }).lean(),
            SupplierWarehouseMapping.find({ supplier_id: req.supplier.id, is_active: true }).select('warehouse_id').lean()
        ]);
        const whIds = [...new Set([...mappings.map(m => m.warehouse_id), ...cards.map(c => c.warehouse_id)].filter(Boolean))];
        const whMap = await buildWarehouseMap(whIds);

        const safe = cards.map(c => ({
            ...sanitizeRateForSupplier(c),
            warehouse_name: whMap.get(c.warehouse_id?.toString())?.name || null
        }));
        return res.json({ success: true, data: safe });
    } catch (err) {
        console.error('[supplier_portal] getRates:', err);
        return res.status(500).json({ success: false, message: 'Failed to load rates' });
    }
};

/**
 * POST /supplier-api/supplier/portal/rates
 * Boss SS 4 (10:03 am): Suppliers can propose rates under project_type & product_type
 * for warehouses assigned to them. Benchmark variance is silently stored for Admin
 * highlight ONLY — never returned to the supplier.
 */
const submitRate = async (req, res) => {
    try {
        const supplierId = req.supplier.id;
        const mongoose = require('mongoose');
        const toOidOrNull = (val) => (val && mongoose.Types.ObjectId.isValid(String(val)) ? val : null);

        const {
            warehouse_id, project_type, product_type, capacity_kw = null, asking_rate,
            product_name = null, sku_id = null,
            industry_type_id = null, category_id = null, subcategory_id = null, system_type_id = null,
            rate_mode = 'fixed', gst_percent = null, freight_charge = 0, delivery_conditions = null
        } = req.body || {};

        if (!warehouse_id || !project_type || !product_type || asking_rate === undefined || asking_rate === '') {
            return res.status(400).json({ success: false, message: 'warehouse_id, project_type, product_type and asking_rate are required' });
        }

        // Verify warehouse is assigned to this supplier by Admin
        const mapping = await SupplierWarehouseMapping.findOne({ supplier_id: supplierId, warehouse_id, is_active: true }).lean();
        if (!mapping) {
            return res.status(403).json({ success: false, message: 'This warehouse is not assigned to your account by Admin.' });
        }

        const cleanSkuId = toOidOrNull(sku_id);
        // Compute benchmark variance silently for Admin view ONLY
        const benchmarkRate = await resolveLiveBenchmarkRate({ skuId: cleanSkuId });
        const variance = computeBenchmarkVariance(Number(asking_rate), benchmarkRate);

        const doc = await SupplierRateCard.create({
            supplier_id: supplierId,
            warehouse_id,
            sku_id: cleanSkuId,
            industry_type_id: toOidOrNull(industry_type_id),
            category_id: toOidOrNull(category_id),
            subcategory_id: toOidOrNull(subcategory_id),
            system_type_id: toOidOrNull(system_type_id),
            product_name: product_name || null,
            project_type,
            product_type,
            capacity_kw: capacity_kw !== null && capacity_kw !== '' ? Number(capacity_kw) : null,
            rate_mode,
            asking_rate: Number(asking_rate),
            gst_percent: gst_percent !== null && gst_percent !== '' ? Number(gst_percent) : null,
            freight_charge: Number(freight_charge || 0),
            delivery_conditions,
            ...variance,
            submitted_by_type: 'supplier',
            submitted_by_id: supplierId,
            approval_status: 'pending_approval',
            approval_history: [{
                action: 'submitted',
                actor_type: 'supplier',
                actor_id: supplierId,
                actor_name: req.supplier.company_name,
                new_rate: Number(asking_rate)
            }]
        });

        await emitNotification({
            recipient_type: 'admin',
            supplier_id: supplierId,
            event_key: 'rate_submitted',
            title: `New Rate Submitted — ${req.supplier.company_name}`,
            message: `${req.supplier.company_name} submitted ₹${Number(asking_rate).toLocaleString('en-IN')} for ${project_type} / ${product_type}.`,
            meta: { rate_card_id: doc._id, is_above_benchmark: doc.is_above_benchmark }
        });

        return res.json({ success: true, data: sanitizeRateForSupplier(doc.toObject()) });
    } catch (err) {
        console.error('[supplier_portal] submitRate:', err);
        return res.status(500).json({ success: false, message: 'Failed to submit rate' });
    }
};

/**
 * GET /supplier-api/supplier/portal/payment-terms
 */
const getPaymentTerms = async (req, res) => {
    try {
        const [override, general] = await Promise.all([
            SupplierPaymentSettings.findOne({ supplier_id: req.supplier.id }).lean(),
            GeneralPaymentSettings.findOne({ config_key: 'GLOBAL' }).lean()
        ]);
        const effective = override && override.use_general_defaults === false
            ? {
                source: 'supplier_override',
                credit_period_days: override.credit_period_days ?? general?.credit_period_days ?? 0,
                advance_percent: override.advance_percent ?? general?.advance_percent ?? 0,
                tds_percent: override.tds_percent ?? general?.tds_percent_default ?? 0,
                special_terms_notes: override.special_terms_notes || null
            }
            : {
                source: 'general',
                credit_period_days: general?.credit_period_days ?? 0,
                advance_percent: general?.advance_percent ?? 0,
                tds_percent: general?.tds_percent_default ?? 0,
                special_terms_notes: general?.notes || null
            };
        return res.json({ success: true, data: effective });
    } catch (err) {
        console.error('[supplier_portal] getPaymentTerms:', err);
        return res.status(500).json({ success: false, message: 'Failed to load payment terms' });
    }
};

/**
 * GET /supplier-api/supplier/portal/staff
 */
const getStaff = async (req, res) => {
    try {
        const staff = await SupplierStaff.find({ supplier_id: req.supplier.id }).sort({ created_at: -1 }).lean();
        const whIds = [...new Set(staff.map(s => s.warehouse_id?.toString()).filter(Boolean))];
        const whMap = await buildWarehouseMap(whIds);
        return res.json({
            success: true,
            data: staff.map(s => ({
                ...s,
                warehouse_name: s.warehouse_id ? (whMap.get(s.warehouse_id.toString())?.name || null) : 'All Warehouses'
            }))
        });
    } catch (err) {
        console.error('[supplier_portal] getStaff:', err);
        return res.status(500).json({ success: false, message: 'Failed to load staff' });
    }
};

/**
 * POST /supplier-api/supplier/portal/staff
 */
const addStaff = async (req, res) => {
    try {
        const { name, phone, email = null, role, warehouse_id = null, notes = null } = req.body || {};
        if (!name || !phone || !role) {
            return res.status(400).json({ success: false, message: 'name, phone and role are required' });
        }
        const doc = await SupplierStaff.create({
            supplier_id: req.supplier.id,
            warehouse_id: warehouse_id || null,
            name: String(name).trim(),
            phone: String(phone).trim(),
            email: email ? String(email).trim().toLowerCase() : null,
            role,
            notes
        });
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'staff_added',
            title: `Staff Added — ${req.supplier.company_name}`,
            message: `${req.supplier.company_name} added "${name}" (${role}) with phone ${phone}.`,
            meta: { staff_id: doc._id, role, warehouse_id: warehouse_id || null }
        });
        return res.json({ success: true, data: doc });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ success: false, message: 'Staff with this mobile number already exists.' });
        }
        console.error('[supplier_portal] addStaff:', err);
        return res.status(500).json({ success: false, message: 'Failed to add staff member' });
    }
};

/**
 * DELETE /supplier-api/supplier/portal/staff/:id
 */
const deleteStaff = async (req, res) => {
    try {
        const doc = await SupplierStaff.findOneAndDelete({ _id: req.params.id, supplier_id: req.supplier.id });
        if (!doc) return res.status(404).json({ success: false, message: 'Staff member not found' });
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'staff_removed',
            title: `Staff Removed — ${req.supplier.company_name}`,
            message: `${req.supplier.company_name} removed "${doc.name}" (${doc.role}).`,
            meta: { role: doc.role }
        });
        return res.json({ success: true });
    } catch (err) {
        console.error('[supplier_portal] deleteStaff:', err);
        return res.status(500).json({ success: false, message: 'Failed to remove staff member' });
    }
};

/**
 * GET /supplier-api/supplier/portal/notifications
 */
const getNotifications = async (req, res) => {
    try {
        const rows = await SupplierNotification.find({
            recipient_type: 'supplier',
            supplier_id: req.supplier.id
        }).sort({ created_at: -1 }).limit(100).lean();
        return res.json({
            success: true,
            unread: rows.filter(n => !n.is_read).length,
            data: rows
        });
    } catch (err) {
        console.error('[supplier_portal] getNotifications:', err);
        return res.status(500).json({ success: false, message: 'Failed to load notifications' });
    }
};

/**
 * POST /supplier-api/supplier/portal/notifications/mark-read
 */
const markNotificationsRead = async (req, res) => {
    try {
        const { id } = req.body || {};
        const query = { recipient_type: 'supplier', supplier_id: req.supplier.id, is_read: false };
        if (id) query._id = id;
        await SupplierNotification.updateMany(query, { $set: { is_read: true, read_at: new Date() } });
        return res.json({ success: true });
    } catch (err) {
        console.error('[supplier_portal] markNotificationsRead:', err);
        return res.status(500).json({ success: false, message: 'Failed to mark notifications read' });
    }
};

/**
 * GET /supplier-api/supplier/portal/product-catalog
 * Live Product Configurations hierarchy for supplier rate submission (NO benchmark prices).
 */
const getProductCatalog = async (_req, res) => {
    try {
        const coreDb = ProductTemplate.db.db;
        const activeFilter = { is_active: true, deleted_at: null };

        const [
            templates, subtypes, products, skus,
            industryTypes, projectCategories, subcategories, systemTypes, capacityRanges
        ] = await Promise.all([
            ProductTemplate.find({ deleted_at: null }).select('name').sort({ name: 1 }).lean(),
            ProductSubtype.find({ deleted_at: null }).select('name template_id').sort({ name: 1 }).lean(),
            Product.find({ deleted_at: null }).select('name template_id subtype_id brand_id').sort({ name: 1 }).lean(),
            ProductSku.find({ deleted_at: null }).select('product_id sku_code').sort({ sku_code: 1 }).lean(),
            // ONLY active & non-deleted records from Admin Product Configurations
            coreDb.collection('sys_industry_types').find(activeFilter).project({ name: 1, sort_order: 1 }).sort({ sort_order: 1, name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_categories').find(activeFilter).project({ name: 1, industry_type_id: 1, sort_order: 1 }).sort({ sort_order: 1, name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_subcategories').find(activeFilter).project({ name: 1, category: 1 }).sort({ name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_types').find(activeFilter).project({ name: 1 }).sort({ name: 1 }).toArray().catch(() => []),
            coreDb.collection('sys_filter_ranges').find(activeFilter).project({ min_value: 1, max_value: 1, subcategory_type: 1 }).sort({ min_value: 1 }).toArray().catch(() => [])
        ]);
        return res.json({
            success: true,
            data: {
                templates,
                subtypes,
                products,
                skus,
                industry_types: industryTypes,
                project_categories: projectCategories,
                subcategories,
                system_types: systemTypes,
                capacity_ranges: capacityRanges
            }
        });
    } catch (err) {
        console.error('[supplier_portal] getProductCatalog:', err);
        return res.status(500).json({ success: false, message: 'Failed to load product catalog' });
    }
};

module.exports = {
    getDashboard,
    getOrders,
    getRates,
    submitRate,
    getPaymentTerms,
    getStaff,
    addStaff,
    deleteStaff,
    getNotifications,
    markNotificationsRead,
    getProductCatalog
};
